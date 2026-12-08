import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { getPlivoWebhookBaseUrl } from '@/app/api/plivo/utils';
import { resolveAiTenantContext } from '@/lib/aiChatContext';
import { getRawTenantAiConfig } from '@/lib/aiConfigInternal';
import { getWorkspaceTelephonyConfig } from '@/utils/telephonyConfig';
import {
  verifyVoiceSessionToken,
  signVoiceSessionToken,
  processVoiceTurn,
  resolvePlivoSpeakVoice,
  synthesizeAndHostVoiceAudio,
  buildPlivoTurnXml,
} from '@/lib/aiVoicePipeline';

export const preferredRegion = ['bom1'];
export const maxDuration = 60;

function getAdmin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
}

export async function POST(req) {
  try {
    const url = new URL(req.url);
    const token = url.searchParams.get('token') || '';
    const session = verifyVoiceSessionToken(token);
    if (!session) {
      return new NextResponse('<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>', {
        status: 403,
        headers: { 'Content-Type': 'application/xml' },
      });
    }

    const rawBody = await req.text().catch(() => '');
    const form = Object.fromEntries(new URLSearchParams(rawBody));
    const speech = String(form.Speech || form.speech || form.Digits || '').trim();
    const turnIndex = Math.max(1, Number.parseInt(url.searchParams.get('turn') || '1', 10) || 1);
    const forceTransfer = url.searchParams.get('forceTransfer') === '1';

    const supabase = getAdmin();
    const tenant = await resolveAiTenantContext(supabase, session.tenantId || session.company || 'TNT00002');
    const aiConfig = await getRawTenantAiConfig(tenant.tenantCode || tenant.dbTenantId);
    const tel = await getWorkspaceTelephonyConfig(tenant.companyName, tenant.dbTenantId);

    let agent = {};
    if (session.agentId) {
      const { data } = await supabase.from('ai_agents').select('*').eq('id', session.agentId).maybeSingle();
      if (data) agent = data;
    }

    const { data: settings } = await supabase.from('ai_settings').select('*').limit(1).maybeSingle();
    const transferNumber = agent?.escalation_number || settings?.human_transfer_number || '';
    const language = agent?.language || settings?.default_language || 'Hindi';
    const effectiveTtsProvider = agent?.tts_provider || aiConfig?.voice_config?.tts_provider || 'plivo_koyal';
    const effectiveVoiceId = agent?.voice_id || aiConfig?.voice_config?.tts_voice_id || '';
    const { voiceAttr, languageCode, inputLanguage, useNeuralAudio } = resolvePlivoSpeakVoice({
      ttsProvider: effectiveTtsProvider,
      voiceId: effectiveVoiceId,
      language,
    });

    const baseUrl = getPlivoWebhookBaseUrl(req).replace(/\/$/, '');
    const hostOpts = {
      supabase,
      tel,
      aiConfig,
      ttsProvider: effectiveTtsProvider,
      voiceId: effectiveVoiceId,
      language,
    };

    if (forceTransfer) {
      const transferMsg = 'मैं आपकी कॉल हमारे सीनियर एग्जीक्यूटिव को ट्रांसफर कर रही हूँ।';
      const transferAudioUrl = useNeuralAudio
        ? await synthesizeAndHostVoiceAudio({ ...hostOpts, text: transferMsg })
        : '';
      const xml = buildPlivoTurnXml({
        speakText: transferMsg,
        playAudioUrl: transferAudioUrl,
        voiceAttr,
        languageCode,
        transferNumber,
        callerId: tel.fromNumber,
        hangup: !transferNumber,
      });
      return new NextResponse(xml, { headers: { 'Content-Type': 'application/xml' } });
    }

    let existingTranscript = '';
    if (session.callLogId) {
      const { data: logRow } = await supabase
        .from('ai_call_logs')
        .select('transcript')
        .eq('id', session.callLogId)
        .maybeSingle();
      existingTranscript = logRow?.transcript || '';
    }

    const history = existingTranscript
      .split('\n')
      .filter(Boolean)
      .slice(-24)
      .map((line) => ({
        role: line.startsWith('AI:') ? 'assistant' : 'user',
        content: line.replace(/^(AI|Caller):\s*/, ''),
      }));

    if (!speech) {
      if (turnIndex >= 4) {
        const endMsg = 'कोई आवाज़ नहीं मिली। धन्यवाद, हम बाद में संपर्क करेंगे।';
        const endAudioUrl = useNeuralAudio
          ? await synthesizeAndHostVoiceAudio({ ...hostOpts, text: endMsg })
          : '';
        const xml = buildPlivoTurnXml({
          speakText: endMsg,
          playAudioUrl: endAudioUrl,
          voiceAttr,
          languageCode,
          hangup: true,
        });
        return new NextResponse(xml, { headers: { 'Content-Type': 'application/xml' } });
      }
      const retryMsg = 'माफ़ कीजिए, आपकी आवाज़ साफ़ नहीं आई। कृपया एक बार फिर बोलें।';
      const [retryAudioUrl, repromptAudioUrl] = useNeuralAudio
        ? await Promise.all([
            synthesizeAndHostVoiceAudio({ ...hostOpts, text: retryMsg }),
            synthesizeAndHostVoiceAudio({ ...hostOpts, text: 'क्या आप लाइन पर हैं? कृपया अपना सवाल बोलें।' }),
          ])
        : ['', ''];
      const xml = buildPlivoTurnXml({
        speakText: retryMsg,
        playAudioUrl: retryAudioUrl,
        repromptPlayUrl: repromptAudioUrl,
        voiceAttr,
        languageCode,
        inputLanguage,
        actionUrl: `${baseUrl}/api/ai/voice/turn?token=${encodeURIComponent(token)}&turn=${turnIndex + 1}`,
      });
      return new NextResponse(xml, { headers: { 'Content-Type': 'application/xml' } });
    }

    const result = await processVoiceTurn({
      supabase,
      tenant,
      agent,
      callLogId: session.callLogId,
      campaignId: session.campaignId,
      channel: session.channel || 'ai_incoming_calls',
      utterance: speech,
      history,
      turnIndex,
      customer: session.customer || {},
      aiConfig,
    });

    const nextTranscript = [existingTranscript, `Caller: ${speech}`, `AI: ${result.spokenReply}`]
      .filter(Boolean)
      .join('\n');

    if (session.callLogId) {
      await supabase
        .from('ai_call_logs')
        .update({
          transcript: nextTranscript,
          ...(result.outcomeHint ? { call_result: result.outcomeHint } : {}),
          ...(result.escalated ? { transfer_required: true, escalated: true } : {}),
          ...(result.hangup ? { call_status: 'completed' } : {}),
        })
        .eq('id', session.callLogId);
    }

    const refreshedToken = signVoiceSessionToken({ ...session, exp: Date.now() + 3600_000 });
    const shouldEnd = Boolean(result.hangup || turnIndex >= 25 || result.escalated);
    const [replyPlayUrl, repromptUrl] = useNeuralAudio
      ? await Promise.all([
          synthesizeAndHostVoiceAudio({ ...hostOpts, text: result.spokenReply }),
          !shouldEnd
            ? synthesizeAndHostVoiceAudio({ ...hostOpts, text: 'क्या आप लाइन पर हैं? कृपया अपना जवाब दें।' })
            : Promise.resolve(''),
        ])
      : ['', ''];

    const xml = buildPlivoTurnXml({
      speakText: result.spokenReply,
      playAudioUrl: replyPlayUrl,
      repromptPlayUrl: repromptUrl,
      voiceAttr,
      languageCode,
      inputLanguage,
      transferNumber: result.escalated ? transferNumber : '',
      callerId: tel.fromNumber,
      hangup: Boolean(result.hangup || turnIndex >= 25),
      actionUrl: `${baseUrl}/api/ai/voice/turn?token=${encodeURIComponent(refreshedToken)}&turn=${turnIndex + 1}`,
    });

    return new NextResponse(xml, {
      status: 200,
      headers: { 'Content-Type': 'application/xml', 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    console.error('AI Voice Turn Error:', error);
    return new NextResponse('<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>', {
      status: 500,
      headers: { 'Content-Type': 'application/xml' },
    });
  }
}
