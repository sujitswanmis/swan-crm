import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { waitUntil } from '@vercel/functions';
import { getPlivoWebhookBaseUrl } from '@/app/api/plivo/utils';
import { AiVoiceScopeError } from '@/lib/aiVoiceTenantScope';
import { getVoiceCallTraceId, readVoiceSessionCall } from '@/lib/aiVoiceHelpers';
import {
  verifyVoiceSessionToken,
  signVoiceSessionToken,
  getCachedVoiceRuntimeContext,
  consumeInterimVoiceSpeech,
  processVoiceTurn,
  resolvePlivoSpeakVoice,
  synthesizeAndHostVoiceAudio,
  finalizeVoiceCallOutcome,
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
  const startedAt = performance.now();
  const timings = {};
  let turnIndex;
  let traceId = '';
  let inputState = '';

  async function measure(stage, operation) {
    const stageStartedAt = performance.now();
    try {
      return await operation();
    } finally {
      timings[stage] = Math.round(performance.now() - stageStartedAt);
    }
  }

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
    const rawSpeech = String(
      form.Speech || form.SpeechResult || form.speech || form.speech_result || form.Digits || ''
    ).trim();
    turnIndex = Math.max(1, Number.parseInt(url.searchParams.get('turn') || '1', 10) || 1);
    const retryCount = Math.max(0, Number.parseInt(url.searchParams.get('retry') || '0', 10) || 0);
    const forceTransfer = url.searchParams.get('forceTransfer') === '1';
    const noInputRedirect = url.searchParams.get('noinput') === '1';
    traceId = getVoiceCallTraceId(session.callLogId);

    const supabase = getAdmin();
    const { tenant, branchCode, call } = await measure('scopeMs', () =>
      readVoiceSessionCall(supabase, session, form.CallUUID || form.call_uuid)
    );
    const { aiConfig, tel, agent: scopedAgent, settings } = await measure('lookupMs', () =>
      getCachedVoiceRuntimeContext({ supabase, tenant, branchCode, agentId: session.agentId || null })
    );
    const agent = scopedAgent.id ? scopedAgent : {
      language: settings?.default_language,
      system_prompt: settings?.incoming_agent_prompt,
      escalation_number: settings?.human_transfer_number,
    };

    let speech = rawSpeech;
    inputState = forceTransfer ? 'handoff' : speech ? 'speech' : noInputRedirect ? 'no_input_redirect' : 'empty_speech';
    if (!speech && !forceTransfer) {
      speech = await consumeInterimVoiceSpeech({
        supabase,
        tenantId: tenant.dbTenantId,
        callUuid: session.callUuid,
        callLogId: session.callLogId,
        turnIndex,
        rawPayload: call.raw_payload || null,
      });
      if (speech) {
        inputState = 'interim_recovered';
      }
    }

    const transferNumber = agent?.escalation_number || settings?.human_transfer_number || '';
    const language = session?.language || agent?.language || settings?.default_language || 'Hindi';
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
      tenantId: tenant.dbTenantId,
      tel,
      aiConfig,
      ttsProvider: effectiveTtsProvider,
      voiceId: effectiveVoiceId,
      language,
    };
    const synthesizeAudio = (text, skipHeadCheck = true) => useNeuralAudio
      ? measure('audioMs', () => synthesizeAndHostVoiceAudio({ ...hostOpts, text, skipHeadCheck }))
      : '';

    if (forceTransfer) {
      const transferMsg = 'मैं आपकी कॉल हमारे सीनियर एग्जीक्यूटिव को ट्रांसफर कर रही हूँ।';
      const transferAudioUrl = await synthesizeAudio(transferMsg);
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

    if (!speech) {
      if (retryCount >= 2) {
        const endMsg = 'कोई आवाज़ नहीं मिली। धन्यवाद, हम बाद में संपर्क करेंगे।';
        const endAudioUrl = await synthesizeAudio(endMsg, false);
        if (session.callLogId) {
          waitUntil(
            finalizeVoiceCallOutcome({
              supabase,
              tenantId: tenant.dbTenantId,
              callLogId: session.callLogId,
              customerFallback: session.customer || {},
              campaignConcurrency: session?.campaignConcurrency || null,
              baseUrl,
            })
          );
        }
        const xml = buildPlivoTurnXml({
          speakText: endMsg,
          playAudioUrl: endAudioUrl,
          voiceAttr,
          languageCode,
          hangup: true,
        });
        return new NextResponse(xml, { headers: { 'Content-Type': 'application/xml' } });
      }
      const nextToken = signVoiceSessionToken({ ...session, exp: Date.now() + 3600_000 });
      const retryMsg = 'जी, आपकी आवाज़ ठीक से नहीं आई — कृपया फिर से बोलें।';
      const [retryAudioUrl, repromptAudioUrl] = useNeuralAudio
        ? await Promise.all([
            synthesizeAudio(retryMsg, false),
            synthesizeAndHostVoiceAudio({ ...hostOpts, text: 'क्या आप लाइन पर हैं? कृपया बोलें।', skipHeadCheck: false }),
          ])
        : ['', ''];
      const xml = buildPlivoTurnXml({
        speakText: retryMsg,
        playAudioUrl: retryAudioUrl,
        repromptPlayUrl: repromptAudioUrl,
        voiceAttr,
        languageCode,
        inputLanguage,
        speechEndTimeout: '2',
        executionTimeout: 28,
        repromptTimeout: 18,
        actionUrl: `${baseUrl}/api/ai/voice/turn?token=${encodeURIComponent(nextToken)}&turn=${turnIndex}&retry=${retryCount + 1}`,
        interimCallbackUrl: `${baseUrl}/api/ai/voice/interim?token=${encodeURIComponent(nextToken)}&turn=${turnIndex}`,
      });
      return new NextResponse(xml, { headers: { 'Content-Type': 'application/xml' } });
    }

    const existingTranscript = call.transcript || '';
    const history = existingTranscript
      .split('\n')
      .filter(Boolean)
      .slice(-24)
      .map((line) => ({
        role: line.startsWith('AI:') ? 'assistant' : 'user',
        content: line.replace(/^(AI|Caller):\s*/, ''),
      }));

    let prewarmedSentenceText = '';
    let prewarmedSentencePromise = null;

    const [result, cachedRepromptUrl] = await Promise.all([
      measure('aiMs', () => processVoiceTurn({
        supabase,
        tenant,
        agent,
        callLogId: session.callLogId,
        campaignId: session.campaignId,
        channel: session.channel || 'ai_incoming_calls',
        branchCode,
        utterance: speech,
        history,
        turnIndex,
        language,
        customer: session.customer || {},
        aiConfig,
        scheduleBackground: (promise) => waitUntil(promise),
        onSentence: (firstSentence) => {
          if (useNeuralAudio && !prewarmedSentencePromise && firstSentence) {
            prewarmedSentenceText = String(firstSentence).replace(/\s+/g, ' ').trim();
            prewarmedSentencePromise = synthesizeAudio(prewarmedSentenceText, true);
          }
        },
      })),
      useNeuralAudio
        ? synthesizeAndHostVoiceAudio({ ...hostOpts, text: 'क्या आप लाइन पर हैं? कृपया बोलें।', skipHeadCheck: false })
        : Promise.resolve(''),
    ]);

    const nextTranscript = [existingTranscript, `Caller: ${speech}`, `AI: ${result.spokenReply}`]
      .filter(Boolean)
      .join('\n');

    const normalizedReply = String(result.spokenReply || '').replace(/\s+/g, ' ').trim();
    const audioPromise = prewarmedSentencePromise && prewarmedSentenceText === normalizedReply
      ? prewarmedSentencePromise
      : synthesizeAudio(result.spokenReply, true);

    const [replyPlayUrl] = await Promise.all([
      audioPromise,
      session.callLogId
        ? measure('persistMs', async () => {
            await supabase
              .from('ai_call_logs')
              .update({
                transcript: nextTranscript,
                ...(result.outcomeHint ? { call_result: result.outcomeHint } : {}),
                ...(result.escalated ? { transfer_required: true, escalated: true } : {}),
                ...(result.hangup ? { call_status: 'completed' } : {}),
              })
              .eq('id', session.callLogId).eq('tenant_id', tenant.dbTenantId)
              .eq('plivo_call_uuid', session.callUuid);
            if (result.hangup || turnIndex >= 25) {
              waitUntil(
                finalizeVoiceCallOutcome({
                  supabase,
                  tenantId: tenant.dbTenantId,
                  callLogId: session.callLogId,
                  customerFallback: session.customer || {},
                  campaignConcurrency: session?.campaignConcurrency || null,
                  baseUrl,
                })
              );
            }
          })
        : null,
    ]);

    const refreshedToken = signVoiceSessionToken({ ...session, exp: Date.now() + 3600_000 });

    const xml = buildPlivoTurnXml({
      speakText: result.spokenReply,
      playAudioUrl: replyPlayUrl,
      repromptPlayUrl: cachedRepromptUrl,
      voiceAttr,
      languageCode,
      inputLanguage,
      speechEndTimeout: '2',
      executionTimeout: 30,
      repromptTimeout: 20,
      transferNumber: result.escalated ? transferNumber : '',
      callerId: tel.fromNumber,
      hangup: Boolean(result.hangup || turnIndex >= 25),
      actionUrl: `${baseUrl}/api/ai/voice/turn?token=${encodeURIComponent(refreshedToken)}&turn=${turnIndex + 1}&retry=0`,
      interimCallbackUrl: `${baseUrl}/api/ai/voice/interim?token=${encodeURIComponent(refreshedToken)}&turn=${turnIndex + 1}`,
    });

    return new NextResponse(xml, {
      status: 200,
      headers: { 'Content-Type': 'application/xml', 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    const status = error instanceof AiVoiceScopeError ? error.status : 500;
    console.error('AI Voice Turn Error', { status, type: error?.name || 'Error', traceId });
    return new NextResponse('<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>', {
      status,
      headers: { 'Content-Type': 'application/xml' },
    });
  } finally {
    if (turnIndex !== undefined) {
      console.info('AI Voice Turn Timing', {
        traceId,
        input: inputState,
        turn: turnIndex,
        ...timings,
        totalMs: Math.round(performance.now() - startedAt),
      });
    }
  }
}
