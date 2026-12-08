import { NextResponse } from 'next/server';
import { getRawTenantAiConfig } from '@/lib/aiConfigInternal';
import { getWorkspaceTelephonyConfig } from '@/utils/telephonyConfig';
import {
  verifyVoiceSessionToken,
  resolveKoyalVoiceId,
  resolveKoyalLanguage,
} from '@/lib/aiVoiceHelpers';

export const runtime = 'nodejs';
export const preferredRegion = ['bom1'];
export const maxDuration = 30;

async function synthesizePlivoKoyalMp3({ authId, authToken, text, voiceId, language, pace = 1.0 }) {
  const basic = Buffer.from(`${authId}:${authToken}`).toString('base64');
  const res = await fetch(`https://api.plivo.com/v1/Account/${authId}/TTS/`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basic}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      voice_id: resolveKoyalVoiceId(voiceId, language),
      model_id: 'koyal-v1',
      language: resolveKoyalLanguage(language),
      text,
      pace: Math.min(1.2, Math.max(0.7, Number(pace) || 1.0)),
      output_format: { container: 'mp3', encoding: 'mp3', sample_rate: 24000 },
    }),
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Plivo Koyal TTS failed (${res.status}): ${errText.slice(0, 160)}`);
  }
  const arr = await res.arrayBuffer();
  return { buffer: Buffer.from(arr), contentType: 'audio/mpeg' };
}

export async function GET(req) {
  try {
    const url = new URL(req.url);
    const token = url.searchParams.get('token') || '';
    const session = verifyVoiceSessionToken(token);
    if (!session || session.kind !== 'tts' || !session.text) {
      return NextResponse.json({ error: 'Invalid or expired audio token' }, { status: 403 });
    }

    const { text, ttsProvider = 'plivo_koyal', voiceId = '', language = 'Hindi', tenantId = '', company = '' } = session;
    const [aiConfig, tel] = await Promise.all([
      getRawTenantAiConfig(tenantId || company || 'TNT00002').catch(() => null),
      getWorkspaceTelephonyConfig(company || '', tenantId || null),
    ]);
    const vc = aiConfig?.voice_config || {};

    let audio = null;

    if (ttsProvider === 'sarvam') {
      const sarvamKey = vc.tts_api_key || process.env.SARVAM_API_KEY || '';
      if (sarvamKey) {
        const res = await fetch('https://api.sarvam.ai/text-to-speech', {
          method: 'POST',
          headers: { 'api-subscription-key': sarvamKey, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            inputs: [text.slice(0, 500)],
            target_language_code: resolveKoyalLanguage(language) === 'en-IN' ? 'en-IN' : 'hi-IN',
            speaker: voiceId || 'meera',
            model: 'bulbul:v1',
          }),
          signal: AbortSignal.timeout(10000),
        });
        if (res.ok) {
          const json = await res.json().catch(() => null);
          const b64 = json?.audios?.[0];
          if (b64) audio = { buffer: Buffer.from(b64, 'base64'), contentType: 'audio/wav' };
        }
      }
    } else if (ttsProvider === 'elevenlabs') {
      const elKey = vc.tts_api_key || process.env.ELEVENLABS_API_KEY || '';
      if (elKey) {
        const elVoice = voiceId && voiceId.length >= 10 ? voiceId : 'EXAVITQu4vr4xnSDxMaL';
        const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(elVoice)}?output_format=mp3_22050_32`, {
          method: 'POST',
          headers: { 'xi-api-key': elKey, 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, model_id: 'eleven_flash_v2_5' }),
          signal: AbortSignal.timeout(10000),
        });
        if (res.ok) {
          audio = { buffer: Buffer.from(await res.arrayBuffer()), contentType: 'audio/mpeg' };
        }
      }
    } else if (ttsProvider === 'openai_tts') {
      const openAiKey = aiConfig?.openai?.api_key || process.env.OPENAI_API_KEY || '';
      if (openAiKey) {
        const res = await fetch('https://api.openai.com/v1/audio/speech', {
          method: 'POST',
          headers: { Authorization: `Bearer ${openAiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: 'tts-1',
            voice: ['alloy', 'nova', 'shimmer', 'echo', 'onyx'].includes(voiceId) ? voiceId : 'nova',
            input: text,
            response_format: 'mp3',
          }),
          signal: AbortSignal.timeout(10000),
        });
        if (res.ok) {
          audio = { buffer: Buffer.from(await res.arrayBuffer()), contentType: 'audio/mpeg' };
        }
      }
    }

    // Primary / default / automatic fallback: Plivo native Koyal neural human TTS (bom1/Mumbai low latency)
    if (!audio) {
      if (!tel.authId || !tel.authToken) {
        return NextResponse.json({ error: 'Plivo credentials missing for Koyal TTS' }, { status: 503 });
      }
      audio = await synthesizePlivoKoyalMp3({
        authId: tel.authId,
        authToken: tel.authToken,
        text,
        voiceId,
        language,
        pace: vc.tts_pace || 1.0,
      });
    }

    return new NextResponse(audio.buffer, {
      status: 200,
      headers: {
        'Content-Type': audio.contentType,
        'Content-Length': String(audio.buffer.length),
        'Cache-Control': 'private, max-age=300',
      },
    });
  } catch (error) {
    console.error('AI Voice TTS Audio Error:', error);
    return NextResponse.json({ error: error.message || 'TTS failed' }, { status: 502 });
  }
}
