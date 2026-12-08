import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { upgradeWebSocket } from '@vercel/functions';
import { resolveAiTenantContext } from '@/lib/aiChatContext';
import { getRawTenantAiConfig } from '@/lib/aiConfigInternal';
import { getWorkspaceTelephonyConfig } from '@/utils/telephonyConfig';
import {
  verifyVoiceSessionToken,
  processVoiceTurn,
  synthesizeVoiceAudio,
  resolveKoyalVoiceId,
  resolveKoyalLanguage,
} from '@/lib/aiVoicePipeline';

export const runtime = 'nodejs';
export const preferredRegion = ['bom1'];
export const maxDuration = 800;

function getAdmin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
}

function wrapMulawAsWav(mulawBuffer, sampleRate = 8000) {
  const dataLen = mulawBuffer.length;
  const header = Buffer.alloc(58);
  header.write('RIFF', 0);
  header.writeUInt32LE(50 + dataLen, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(18, 16); // fmt chunk size (with cbSize=0)
  header.writeUInt16LE(7, 20);  // audio format 7 = ITU G.711 mu-law
  header.writeUInt16LE(1, 22);  // mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate, 28); // byte rate = sampleRate * 1 * 1
  header.writeUInt16LE(1, 32);  // block align
  header.writeUInt16LE(8, 34);  // bits per sample
  header.writeUInt16LE(0, 36);  // cbSize
  header.write('fact', 38);
  header.writeUInt32LE(4, 42);
  header.writeUInt32LE(dataLen, 46);
  header.write('data', 50);
  header.writeUInt32LE(dataLen, 54);
  return Buffer.concat([header, mulawBuffer]);
}

function mulawByteToLinear(uVal) {
  const mu = ~uVal & 0xff;
  const sign = mu & 0x80;
  const exponent = (mu >> 4) & 0x07;
  const mantissa = mu & 0x0f;
  let sample = ((mantissa << 3) + 0x84) << exponent;
  sample -= 0x84;
  return sign ? -sample : sample;
}

function mulawFrameEnergy(buf) {
  if (!buf || buf.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < buf.length; i += 2) {
    sum += Math.abs(mulawByteToLinear(buf[i]));
  }
  return sum / Math.max(1, Math.ceil(buf.length / 2));
}

async function synthesizeKoyalMulaw8k({ authId, authToken, text, voiceId, language = 'Hindi', pace = 1.0 }) {
  if (!authId || !authToken || !text) return null;
  try {
    const basic = Buffer.from(`${authId}:${authToken}`).toString('base64');
    const res = await fetch(`https://api.plivo.com/v1/Account/${authId}/TTS/`, {
      method: 'POST',
      headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        voice_id: resolveKoyalVoiceId(voiceId, language),
        model_id: 'koyal-v1',
        language: resolveKoyalLanguage(language),
        text,
        pace: Math.min(1.2, Math.max(0.7, Number(pace) || 1.0)),
        output_format: { container: 'raw', encoding: 'pcm_mulaw', sample_rate: 8000 },
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0) return null;
    return { contentType: 'audio/x-mulaw', sampleRate: 8000, base64: buf.toString('base64') };
  } catch {
    return null;
  }
}

async function transcribeMulawChunk(mulawBuffer, sttProvider, sttKey, openAiKey, language = 'hi-IN') {
  if (!mulawBuffer || mulawBuffer.length < 1600) return '';
  if (sttProvider === 'deepgram' && sttKey) {
    const res = await fetch(`https://api.deepgram.com/v1/listen?model=nova-2&language=${encodeURIComponent(language.split('-')[0] || 'hi')}&encoding=mulaw&sample_rate=8000`, {
      method: 'POST',
      headers: { Authorization: `Token ${sttKey}`, 'Content-Type': 'audio/mulaw' },
      body: mulawBuffer,
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok) {
      const json = await res.json().catch(() => null);
      return json?.results?.channels?.[0]?.alternatives?.[0]?.transcript?.trim() || '';
    }
  }
  const wavBuffer = wrapMulawAsWav(mulawBuffer, 8000);
  if (sttProvider === 'sarvam' && sttKey) {
    const form = new FormData();
    form.append('file', new Blob([wavBuffer], { type: 'audio/wav' }), 'speech.wav');
    form.append('model', 'saarika:v2');
    form.append('language_code', language || 'hi-IN');
    const res = await fetch('https://api.sarvam.ai/speech-to-text', {
      method: 'POST',
      headers: { 'api-subscription-key': sttKey },
      body: form,
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok) {
      const json = await res.json().catch(() => null);
      return String(json?.transcript || '').trim();
    }
  }
  if (openAiKey) {
    const form = new FormData();
    form.append('file', new Blob([wavBuffer], { type: 'audio/wav' }), 'speech.wav');
    form.append('model', 'whisper-1');
    form.append('language', String(language || 'hi').toLowerCase().startsWith('en') ? 'en' : 'hi');
    form.append('prompt', 'Swan Agro, dealership, distributorship, distributor, dealer, rotavator, chahiye, haan ji, warehouse, Punjab, Haryana.');
    const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${openAiKey}` },
      body: form,
      signal: AbortSignal.timeout(6000),
    });
    if (res.ok) {
      const json = await res.json().catch(() => null);
      return String(json?.text || '').trim();
    }
  }
  return '';
}

export async function GET(req) {
  const url = new URL(req.url);
  const token = url.searchParams.get('token') || '';
  const session = verifyVoiceSessionToken(token);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized voice stream token' }, { status: 401 });
  }

  const upgradeHeader = (req.headers.get('upgrade') || '').toLowerCase();
  if (upgradeHeader !== 'websocket') {
    return NextResponse.json(
      {
        ready: true,
        region: 'bom1',
        maxDuration: 800,
        note: 'Connect via wss:// using Plivo <Stream bidirectional="true">',
      },
      { status: 426, headers: { Upgrade: 'websocket' } }
    );
  }

  return upgradeWebSocket(async (ws) => {
    const supabase = getAdmin();
    const startedAt = Date.now();
    const tenant = await resolveAiTenantContext(supabase, session.tenantId || session.company || 'TNT00002');
    const aiConfig = await getRawTenantAiConfig(tenant.tenantCode || tenant.dbTenantId);
    const tel = await getWorkspaceTelephonyConfig(tenant.companyName, tenant.dbTenantId);

    let agent = {};
    if (session.agentId) {
      const { data } = await supabase.from('ai_agents').select('*').eq('id', session.agentId).maybeSingle();
      if (data) agent = data;
    }

    const voiceCfg = aiConfig?.voice_config || {};
    const sttProvider = agent.stt_provider || voiceCfg.stt_provider || 'deepgram';
    const sttKey = voiceCfg.stt_api_key || process.env.DEEPGRAM_API_KEY || process.env.SARVAM_API_KEY || '';
    const openAiKey = aiConfig?.openai?.api_key || process.env.OPENAI_API_KEY || '';

    const history = session.greeting ? [{ role: 'assistant', content: session.greeting }] : [];
    const transcriptLines = session.greeting ? [`AI: ${session.greeting}`] : [];
    let streamId = '';
    let turnIndex = 0;
    let ringPreBuffer = [];
    let audioChunks = [];
    let speechActive = false;
    let silenceFrames = 0;
    let speechStartedAt = 0;
    let silenceTimer = null;
    let processing = false;
    let closed = false;

    const durationGuard = setInterval(async () => {
      if (closed) return;
      const elapsedSec = (Date.now() - startedAt) / 1000;
      if (elapsedSec >= 740) {
        clearInterval(durationGuard);
        try {
          if (tel.authId && tel.authToken && session.callUuid && agent.escalation_number) {
            const b64 = Buffer.from(`${tel.authId}:${tel.authToken}`).toString('base64');
            await fetch(`https://api.plivo.com/v1/Account/${tel.authId}/Call/${session.callUuid}/`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Authorization: `Basic ${b64}` },
              body: JSON.stringify({ legs: 'aleg', aleg_url: `${url.origin}/api/ai/voice/turn?token=${encodeURIComponent(token)}&forceTransfer=1` }),
            });
          }
        } catch (_) {}
        ws.close(1000, 'Approaching maxDuration');
      }
    }, 15_000);

    async function flushUtterance() {
      if (processing || closed || audioChunks.length === 0) return;
      const combined = Buffer.concat(audioChunks);
      audioChunks = [];
      if (combined.length < 1600) return;

      processing = true;
      try {
        const text = await transcribeMulawChunk(combined, sttProvider, sttKey, openAiKey, voiceCfg.stt_language || 'hi-IN');
        if (!text) {
          processing = false;
          return;
        }
        transcriptLines.push(`Caller: ${text}`);
        const result = await processVoiceTurn({
          supabase,
          tenant,
          agent,
          callLogId: session.callLogId,
          campaignId: session.campaignId,
          channel: session.channel || 'ai_incoming_calls',
          utterance: text,
          history,
          turnIndex: ++turnIndex,
          customer: session.customer || {},
          aiConfig,
        });

        history.push({ role: 'user', content: text });
        history.push({ role: 'assistant', content: result.spokenReply });
        transcriptLines.push(`AI: ${result.spokenReply}`);

        // Interrupt any queued audio on barge-in before speaking next response
        if (streamId) {
          ws.send(JSON.stringify({ event: 'clearAudio', streamId }));
        }

        const ttsProv = agent.tts_provider || voiceCfg.tts_provider || 'plivo_koyal';
        const ttsVoice = agent.voice_id || voiceCfg.tts_voice_id || '';
        const audio = ttsProv === 'plivo_koyal'
          ? await synthesizeKoyalMulaw8k({
              authId: tel.authId,
              authToken: tel.authToken,
              text: result.spokenReply,
              voiceId: ttsVoice,
              language: agent.language || 'Hindi',
              pace: voiceCfg.tts_pace || 1.0,
            })
          : await synthesizeVoiceAudio({
              text: result.spokenReply,
              voiceConfig: {
                ...voiceCfg,
                tts_provider: ttsProv,
                tts_voice_id: ttsVoice,
              },
              plivoConfig: tel,
            });

        if (audio?.base64 && streamId) {
          ws.send(JSON.stringify({
            event: 'playAudio',
            media: {
              contentType: audio.contentType,
              sampleRate: audio.sampleRate || 8000,
              payload: audio.base64,
            },
          }));
        }

        if (session.callLogId) {
          await supabase
            .from('ai_call_logs')
            .update({ transcript: transcriptLines.join('\n') })
            .eq('id', session.callLogId);
        }

        if (result.hangup) {
          setTimeout(() => ws.close(1000, 'Call completed'), 1500);
        }
      } catch (err) {
        console.error('Voice stream turn error:', err);
      } finally {
        processing = false;
      }
    }

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.event === 'start') {
          streamId = msg.start?.streamId || '';
        } else if (msg.event === 'media' && msg.media?.payload) {
          const frame = Buffer.from(msg.media.payload, 'base64');
          const energy = mulawFrameEnergy(frame);
          if (energy > 260) {
            if (!speechActive) {
              speechActive = true;
              speechStartedAt = Date.now();
              audioChunks.push(...ringPreBuffer);
              ringPreBuffer = [];
            }
            silenceFrames = 0;
            audioChunks.push(frame);
          } else if (speechActive) {
            audioChunks.push(frame);
            silenceFrames += 1;
            const elapsedMs = Date.now() - speechStartedAt;
            // Plivo sends ~50 frames/sec (20ms/frame); 45 frames = ~900ms silence
            if (silenceFrames >= 45 || elapsedMs >= 6000) {
              speechActive = false;
              silenceFrames = 0;
              if (silenceTimer) clearTimeout(silenceTimer);
              flushUtterance();
              return;
            }
          } else {
            ringPreBuffer.push(frame);
            if (ringPreBuffer.length > 10) ringPreBuffer.shift();
          }

          if (speechActive) {
            if (silenceTimer) clearTimeout(silenceTimer);
            silenceTimer = setTimeout(() => {
              speechActive = false;
              silenceFrames = 0;
              flushUtterance();
            }, 950);
          }
        } else if (msg.event === 'stop') {
          speechActive = false;
          flushUtterance();
        }
      } catch (_) {}
    });

    ws.on('close', async () => {
      closed = true;
      clearInterval(durationGuard);
      if (silenceTimer) clearTimeout(silenceTimer);
      if (session.callLogId) {
        const durationSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
        await supabase
          .from('ai_call_logs')
          .update({
            call_status: 'completed',
            duration_seconds: durationSec,
            transcript: transcriptLines.join('\n') || undefined,
          })
          .eq('id', session.callLogId)
          .neq('call_status', 'completed');
      }
    });
  });
}
