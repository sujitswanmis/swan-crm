import { createClient } from '@supabase/supabase-js';
import WebSocket from 'ws';
import { getRawTenantAiConfig } from './aiConfigInternal.js';
import { retrieveAuthorizedKnowledge, prewarmVoiceKnowledgeCache } from './aiKnowledgeEngine.js';
import { getWorkspaceTelephonyConfig } from '../utils/telephonyConfig.js';
import {
  processVoiceTurn,
  synthesizeVoiceAudio,
  finalizeVoiceCallOutcome,
  buildVoiceSystemPrompt,
  resolveKoyalVoiceId,
  resolveKoyalLanguage,
} from './aiVoicePipeline.js';
import {
  resolveRealtimeVoiceName,
  resolveOpenAiRealtimeLanguage,
  mulawByteToLinear,
  boostMulawBase64,
  calculateRealtimeUsageCostUsd,
  calculateVoiceTurnCostParts,
} from './aiVoiceHelpers.js';

export { resolveRealtimeVoiceName, boostMulawBase64 };

function getAdmin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
}

const STREAM_TENANT_UUID_MAP = {
  TNT00001: '0a37b8e8-1c28-4e19-8891-951fc3f8f8af',
  TNT00002: '00000000-0000-0000-0000-000000000001',
  TNT00003: '922d3e72-6588-457f-a562-4f1bdbf10d98',
};
const STREAM_UUID_TO_TENANT_CODE = {
  '0a37b8e8-1c28-4e19-8891-951fc3f8f8af': 'TNT00001',
  '00000000-0000-0000-0000-000000000001': 'TNT00002',
  '922d3e72-6588-457f-a562-4f1bdbf10d98': 'TNT00003',
};

async function resolveStreamTenantContext(supabase, rawTenantId, rawCompany = '') {
  const candidates = [rawTenantId, rawCompany].map((v) => String(v || '').trim()).filter(Boolean);
  for (const raw of candidates) {
    const upper = raw.toUpperCase();
    const lower = raw.toLowerCase();
    if (STREAM_TENANT_UUID_MAP[upper]) {
      const dbTenantId = STREAM_TENANT_UUID_MAP[upper];
      return {
        dbTenantId,
        tenantCode: upper,
        companyName: rawCompany || (upper === 'TNT00001' ? 'SuPuja Creations' : upper === 'TNT00003' ? 'Testing New Swan Group' : 'New Swan Group'),
        isSwanWorkspace: upper === 'TNT00002',
      };
    }
    if (STREAM_UUID_TO_TENANT_CODE[lower]) {
      const code = STREAM_UUID_TO_TENANT_CODE[lower];
      return {
        dbTenantId: lower,
        tenantCode: code,
        companyName: rawCompany || (code === 'TNT00001' ? 'SuPuja Creations' : code === 'TNT00003' ? 'Testing New Swan Group' : 'New Swan Group'),
        isSwanWorkspace: code === 'TNT00002',
      };
    }
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw)) {
      let tenantCode = '';
      let companyName = rawCompany || raw;
      try {
        const { data } = await supabase.from('tenants').select('id, tenant_code, name').eq('id', raw).maybeSingle();
        if (data) {
          tenantCode = data.tenant_code || '';
          companyName = data.name || companyName;
        }
      } catch {}
      return { dbTenantId: raw, tenantCode, companyName, isSwanWorkspace: tenantCode === 'TNT00002' };
    }
  }
  return {
    dbTenantId: STREAM_TENANT_UUID_MAP.TNT00002,
    tenantCode: 'TNT00002',
    companyName: rawCompany || 'New Swan Group',
    isSwanWorkspace: true,
  };
}

function wrapMulawAsWav(mulawBuffer, sampleRate = 8000) {
  const sampleCount = mulawBuffer.length;
  const pcmDataLen = sampleCount * 2;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcmDataLen, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcmDataLen, 40);

  const pcm = Buffer.allocUnsafe(pcmDataLen);
  for (let i = 0; i < sampleCount; i++) {
    pcm.writeInt16LE(mulawByteToLinear(mulawBuffer[i]), i * 2);
  }
  return Buffer.concat([header, pcm]);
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
    const koyalVoiceId = resolveKoyalVoiceId(voiceId, language);
    const basic = Buffer.from(`${authId}:${authToken}`).toString('base64');
    const res = await fetch(`https://api.plivo.com/v1/Account/${authId}/TTS/`, {
      method: 'POST',
      headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        voice_id: koyalVoiceId,
        model_id: 'koyal-v1',
        language: resolveKoyalLanguage(language, koyalVoiceId),
        text,
        pace: Math.min(1.2, Math.max(0.7, Number(pace) || 1.0)),
        volume: 2.0,
        text_normalization: true,
        output_format: { container: 'raw', encoding: 'pcm_mulaw', sample_rate: 8000 },
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0) return null;
    return { contentType: 'audio/x-mulaw', sampleRate: 8000, base64: boostMulawBase64(buf.toString('base64')) };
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

async function safeDbWrite(queryPromise) {
  try {
    await queryPromise;
  } catch {}
}

function stripVoiceControlTags(text = '') {
  return String(text || '')
    .replace(/\[\[\s*(?:END[\s_]*CALL|OUTCOME:[^\]]*|ESCALATE:[^\]]*)\s*\]\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const STREAM_TRANSCRIPTION_PROMPT =
  'Swan Agro, SuPuja, dealer, dealership, distributor, distributorship, rotavator, mulcher, super seeder, cultivator, digger, tractor, farmer, kisan, haan ji, nahi, Punjab, Haryana, Ludhiana, investment, budget.';

/**
 * Handles bidirectional Plivo `<Stream>` WebSocket connections identically across
 * Vercel Production (`upgradeWebSocket`) and local Node WebSocket dev runners.
 */
export async function handleVoiceStreamConnection(ws, { session, token, urlOrigin, loadContext = null }) {
  const startedAt = Date.now();
  let streamId = '';
  let initialized = false;
  let closed = false;
  let gracefulClose = false;
  let fallbackTriggered = false;
  const preInitEvents = [];
  let dispatchPlivoMessage = null;
  let finalizeOnClose = null;

  // Register WebSocket listeners SYNCHRONOUSLY before any async DB/API awaits
  // so Plivo's immediate `start` (streamId) and initial `media` packets are never dropped.
  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString());
      const incomingStreamId = msg?.start?.streamId || msg?.streamId || '';
      if (incomingStreamId && !streamId) {
        streamId = incomingStreamId;
      }
      if (!initialized || typeof dispatchPlivoMessage !== 'function') {
        preInitEvents.push(msg);
        if (preInitEvents.length > 250) preInitEvents.shift();
        return;
      }
      dispatchPlivoMessage(msg);
    } catch {}
  });

  ws.on('close', async () => {
    closed = true;
    gracefulClose = true;
    if (typeof finalizeOnClose === 'function') {
      await finalizeOnClose();
    }
  });

  const ctx = typeof loadContext === 'function'
    ? await loadContext()
    : await (async () => {
        const sb = getAdmin();
        const tnt = await resolveStreamTenantContext(sb, session.tenantId, session.company);
        const [cfg, telephony, agentRes] = await Promise.all([
          getRawTenantAiConfig(tnt.tenantCode || tnt.dbTenantId),
          getWorkspaceTelephonyConfig(tnt.companyName, tnt.dbTenantId),
          session.agentId
            ? sb.from('ai_agents').select('*').eq('id', session.agentId).maybeSingle()
            : Promise.resolve({ data: null }),
        ]);
        return { supabase: sb, tenant: tnt, aiConfig: cfg, tel: telephony, agent: agentRes?.data || {} };
      })();

  const { supabase, tenant, aiConfig, tel, agent } = ctx;

  const voiceCfg = aiConfig?.voice_config || {};
  const sttProvider = String(agent.stt_provider || voiceCfg.stt_provider || 'openai_realtime').toLowerCase();
  const sttKey = voiceCfg.stt_api_key || process.env.DEEPGRAM_API_KEY || process.env.SARVAM_API_KEY || '';
  const openAiKey = aiConfig?.openai?.api_key || process.env.OPENAI_API_KEY || '';
  const explicitNonOpenAiStt = Boolean((sttProvider === 'deepgram' || sttProvider === 'sarvam') && sttKey);
  const useOpenAiRealtime = Boolean(openAiKey) && !explicitNonOpenAiStt;
  const effectiveTtsProvider = String(session?.ttsProvider || agent?.tts_provider || voiceCfg?.tts_provider || 'plivo_koyal').trim().toLowerCase();
  const effectiveVoiceId = String(session?.voiceId || agent?.voice_id || voiceCfg?.tts_voice_id || '').trim();
  const useOpenAiNativeAudio = effectiveTtsProvider === 'openai_realtime';
  const speakGreetingOnStream = Boolean(useOpenAiNativeAudio && session?.speakGreetingOnStream);

  const initialGreeting = String(session.greeting || agent.greeting_message || '').trim();
  const history = initialGreeting ? [{ role: 'assistant', content: initialGreeting }] : [];
  const transcriptLines = initialGreeting ? [`AI: ${initialGreeting}`] : [];
  const pendingCallerFrames = [];
  let turnIndex = 0;
  let lastSpeechAt = Date.now();
  let ringPreBuffer = [];
  let audioChunks = [];
  let speechActive = false;
  let silenceFrames = 0;
  let speechStartedAt = 0;
  let silenceTimer = null;
  let oaiWatchdogTimer = null;
  let processing = false;
  let oaiWs = null;
  let oaiReady = false;
  let triggerRealtimeGreetingIfReady = () => {};
  let realtimeCostUsd = 0;
  let realtimeLlmCostUsd = 0;
  let realtimeTtsChars = initialGreeting && !speakGreetingOnStream && effectiveTtsProvider !== 'openai_realtime'
    ? initialGreeting.length
    : 0;
  let realtimeTtsCostUsd = realtimeTtsChars > 0
    ? calculateVoiceTurnCostParts({ ttsChars: realtimeTtsChars, ttsProvider: effectiveTtsProvider }).ttsUsd
    : 0;
  let realtimeInputTokens = 0;
  let realtimeOutputTokens = 0;
  let realtimeCachedTokens = 0;
  let activeRtModel = String(voiceCfg.realtime_model || 'gpt-realtime-mini').trim() || 'gpt-realtime-mini';
  realtimeCostUsd = Number((realtimeLlmCostUsd + realtimeTtsCostUsd).toFixed(6));
  let transcriptDirty = false;
  let callResultOverride = '';
  let pendingCallerUtterance = '';
  let greetingTriggerPending = Boolean(speakGreetingOnStream && initialGreeting);
  let skipGreetingTranscriptOnce = Boolean(speakGreetingOnStream && initialGreeting);
  let speechGenerationId = 0;
  let sentenceBuffer = '';
  let koyalEnqueuedForResponse = false;
  let ttsChain = Promise.resolve();

  async function triggerXmlFallback(reason = 'stream_unavailable') {
    if (fallbackTriggered || closed || gracefulClose) return;
    fallbackTriggered = true;
    gracefulClose = true;
    console.warn('AI Voice stream fallback to xml_turn:', { callLogId: session.callLogId, reason });
    try {
      if (tel?.authId && tel?.authToken && session.callUuid && urlOrigin) {
        const b64 = Buffer.from(`${tel.authId}:${tel.authToken}`).toString('base64');
        await fetch(`https://api.plivo.com/v1/Account/${tel.authId}/Call/${session.callUuid}/`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Basic ${b64}` },
          body: JSON.stringify({
            legs: 'aleg',
            aleg_url: `${urlOrigin}/api/ai/voice/turn?token=${encodeURIComponent(token)}&retry=0`,
          }),
          signal: AbortSignal.timeout(4000),
        });
      }
    } catch {}
    try {
      ws.close(1011, reason);
    } catch {}
  }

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
            body: JSON.stringify({ legs: 'aleg', aleg_url: `${urlOrigin}/api/ai/voice/turn?token=${encodeURIComponent(token)}&forceTransfer=1` }),
          });
        }
      } catch (_) {}
      ws.close(1000, 'Approaching maxDuration');
    }
  }, 15_000);

  async function persistTranscriptProgress() {
    if (!session.callLogId || !transcriptDirty || !supabase) return;
    transcriptDirty = false;
    await safeDbWrite(
      supabase
        .from('ai_call_logs')
        .update({
          transcript: transcriptLines.join('\n'),
          duration_seconds: Math.max(1, Math.round((Date.now() - startedAt) / 1000)),
          ...(realtimeCostUsd > 0 ? { estimated_cost_usd: Number(realtimeCostUsd.toFixed(6)) } : {}),
          ...(callResultOverride ? { call_result: callResultOverride } : {}),
        })
        .eq('id', session.callLogId)
    );
  }

  if (useOpenAiRealtime) {
    let agentApprovedDocIds = [];
    if (agent?.id && String(agent?.knowledge_mode || '').toLowerCase() === 'agent_specific') {
      try {
        const { data: links } = await supabase
          .from('ai_agent_knowledge_links')
          .select('document_id')
          .eq('agent_id', agent.id);
        agentApprovedDocIds = (links || []).map((l) => l.document_id);
      } catch (_) {}
    }
    void prewarmVoiceKnowledgeCache({
      supabase,
      tenant,
      channel: session.channel || 'ai_incoming_calls',
      agentConfig: agent,
    }).catch(() => {});
    const rtModel = String(voiceCfg.realtime_model || 'gpt-realtime-mini').trim() || 'gpt-realtime-mini';
    const rtVoice = resolveRealtimeVoiceName(effectiveVoiceId || voiceCfg.realtime_voice || 'marin');
    const effectiveLanguage = session?.language || agent?.language || 'Hindi';
    const rtLang = resolveOpenAiRealtimeLanguage(effectiveLanguage);
    const basePrompt = buildVoiceSystemPrompt({
      agent,
      customer: session?.customer || {},
      company: tenant?.companyName || '',
      campaignScript: '',
      channel: session.channel || 'ai_incoming_calls',
      language: effectiveLanguage,
      knowledgeContext: '',
    });
    const realtimeInstructions = [
      basePrompt,
      initialGreeting && !speakGreetingOnStream
        ? `IMPORTANT CALL OPENING: The telephony platform ALREADY spoke this opening greeting to the caller: "${initialGreeting}". Do NOT repeat the greeting. Wait for caller speech and respond directly.`
        : '',
      `REALTIME TELEPHONY RULES: Respond warmly and naturally in ${rtLang === '' ? 'the exact language the caller uses (Hindi/Hinglish/English/regional Indian)' : effectiveLanguage} (1-2 crisp short sentences, under 30 words). Listen carefully to the caller's live incoming voice tone/pitch, Hindi verb endings ("raha hoon" vs "rahi hoon"), and spoken name to tell Male ("Sir" / "सर") from Female ("Ma'am" / "मैडम") — NEVER assume "Sir" blindly if a female speaks or before gender is clear; use polite neutral "जी" until confirmed, then stick to "Sir" or "Ma'am". NEVER re-ask details the caller already gave earlier in the call. Whenever the caller asks about products, models, pricing, dealership eligibility, policy, or company specs, call search_knowledge_base first. NEVER say bracket control tags like [[END_CALL]], [[END CALL]], [[OUTCOME:...]], or [[ESCALATE:...]] out loud — ALWAYS silently invoke complete_or_transfer_call instead when transferring or ending the call.`,
    ]
      .filter(Boolean)
      .join('\n\n');

    triggerRealtimeGreetingIfReady = () => {
      if (!greetingTriggerPending || !oaiReady || !streamId || closed || oaiWs?.readyState !== WebSocket.OPEN) {
        return;
      }
      greetingTriggerPending = false;
      oaiWs.send(
        JSON.stringify({
          type: 'response.create',
          response: {
            instructions: `Speak this exact warm opening greeting to start the call (nothing else): "${initialGreeting}"`,
          },
        })
      );
    };

    function enqueueKoyalSentence(rawSentence, genId) {
      const text = stripVoiceControlTags(rawSentence);
      if (!text || genId !== speechGenerationId || closed) return;
      realtimeTtsChars += text.length;
      realtimeTtsCostUsd = Number(
        (realtimeTtsCostUsd + calculateVoiceTurnCostParts({ ttsChars: text.length, ttsProvider: effectiveTtsProvider }).ttsUsd).toFixed(6)
      );
      realtimeCostUsd = Number((realtimeLlmCostUsd + realtimeTtsCostUsd).toFixed(6));
      ttsChain = ttsChain
        .then(async () => {
          if (genId !== speechGenerationId || closed || !streamId) return;
          const audio = await synthesizeKoyalMulaw8k({
            authId: tel?.authId,
            authToken: tel?.authToken,
            text,
            voiceId: effectiveVoiceId,
            language: effectiveLanguage,
            pace: voiceCfg?.tts_pace || 1.0,
          });
          if (!audio?.base64 || genId !== speechGenerationId || closed || !streamId) return;
          try {
            ws.send(
              JSON.stringify({
                event: 'playAudio',
                media: {
                  contentType: audio.contentType,
                  sampleRate: audio.sampleRate || 8000,
                  payload: audio.base64,
                },
              })
            );
          } catch {}
        })
        .catch(() => {});
    }

    oaiWs = new WebSocket(`wss://api.openai.com/v1/realtime?model=${encodeURIComponent(rtModel)}`, {
      headers: { Authorization: `Bearer ${openAiKey}` },
    });

    oaiWatchdogTimer = setTimeout(() => {
      if (!oaiReady && !closed) {
        triggerXmlFallback('openai_realtime_timeout');
      }
    }, 5500);

    oaiWs.on('open', () => {
      if (closed) return;
      oaiWs.send(
        JSON.stringify({
          type: 'session.update',
          session: {
            type: 'realtime',
            model: rtModel,
            output_modalities: useOpenAiNativeAudio ? ['audio'] : ['text'],
            instructions: realtimeInstructions,
            audio: {
              input: {
                format: { type: 'audio/pcmu' },
                noise_reduction: { type: 'near_field' },
                transcription: {
                  model: 'gpt-4o-mini-transcribe',
                  ...(rtLang ? { language: rtLang } : {}),
                  prompt: STREAM_TRANSCRIPTION_PROMPT,
                },
                turn_detection: {
                  type: 'server_vad',
                  threshold: 0.62,
                  prefix_padding_ms: 250,
                  silence_duration_ms: 420,
                  create_response: true,
                  interrupt_response: true,
                },
              },
              ...(useOpenAiNativeAudio
                ? {
                    output: {
                      format: { type: 'audio/pcmu' },
                      voice: rtVoice,
                    },
                  }
                : {}),
            },
            tools: [
              {
                type: 'function',
                name: 'search_knowledge_base',
                description:
                  'Search Swan Agro / SuPuja CRM authorized Knowledge Base for product models, dealerships, pricing, specifications, policies, or company information.',
                parameters: {
                  type: 'object',
                  properties: {
                    query: { type: 'string', description: 'Caller question search query' },
                  },
                  required: ['query'],
                },
              },
              {
                type: 'function',
                name: 'complete_or_transfer_call',
                description:
                  'Transfer the call to a human agent when caller requests a human, or close the call once conversation naturally concludes.',
                parameters: {
                  type: 'object',
                  properties: {
                    action: { type: 'string', enum: ['transfer', 'hangup'] },
                    outcome: { type: 'string', enum: ['Interested', 'Callback', 'Not Interested', 'Escalated', 'Completed'] },
                    summary: { type: 'string' },
                  },
                  required: ['action', 'outcome'],
                },
              },
            ],
            tool_choice: 'auto',
          },
        })
      );
    });

    oaiWs.on('message', async (rawEvt) => {
      if (closed) return;
      let evt = null;
      try {
        evt = JSON.parse(rawEvt.toString());
      } catch {
        return;
      }
      if (!evt?.type) return;

      if (evt.type === 'session.updated') {
        oaiReady = true;
        if (oaiWatchdogTimer) {
          clearTimeout(oaiWatchdogTimer);
          oaiWatchdogTimer = null;
        }
        if (initialGreeting && !speakGreetingOnStream && oaiWs.readyState === WebSocket.OPEN) {
          oaiWs.send(
            JSON.stringify({
              type: 'conversation.item.create',
              item: {
                type: 'message',
                role: 'assistant',
                content: [{ type: 'output_text', text: initialGreeting }],
              },
            })
          );
        }
        while (pendingCallerFrames.length > 0 && oaiWs.readyState === WebSocket.OPEN) {
          const b64 = pendingCallerFrames.shift();
          oaiWs.send(JSON.stringify({ type: 'input_audio_buffer.append', audio: b64 }));
        }
        triggerRealtimeGreetingIfReady();
        return;
      }

      if (evt.type === 'input_audio_buffer.speech_started') {
        lastSpeechAt = Date.now();
        speechGenerationId += 1;
        sentenceBuffer = '';
        koyalEnqueuedForResponse = false;
        if (streamId) {
          try {
            ws.send(JSON.stringify({ event: 'clearAudio', streamId }));
          } catch (_) {}
        }
        return;
      }

      if (useOpenAiNativeAudio && (evt.type === 'response.output_audio.delta' || evt.type === 'response.audio.delta') && evt.delta) {
        if (streamId) {
          try {
            ws.send(
              JSON.stringify({
                event: 'playAudio',
                media: {
                  contentType: 'audio/x-mulaw',
                  sampleRate: 8000,
                  payload: evt.delta,
                },
              })
            );
          } catch (_) {}
        }
        return;
      }

      if (!useOpenAiNativeAudio && (evt.type === 'response.output_text.delta' || evt.type === 'response.text.delta') && evt.delta) {
        sentenceBuffer += evt.delta;
        const match = sentenceBuffer.match(/^([\s\S]*?[।.!?](?:\s+|$))([\s\S]*)$/);
        if (match && match[1].trim().length >= 8) {
          const completeSentence = match[1];
          sentenceBuffer = match[2] || '';
          koyalEnqueuedForResponse = true;
          enqueueKoyalSentence(completeSentence, speechGenerationId);
        }
        return;
      }

      if (evt.type === 'conversation.item.input_audio_transcription.completed' && evt.transcript) {
        const spoken = String(evt.transcript).trim();
        if (spoken) {
          pendingCallerUtterance = spoken;
          transcriptLines.push(`Caller: ${spoken}`);
          transcriptDirty = true;
          persistTranscriptProgress();
        }
        return;
      }

      const isOutputTranscriptDone =
        evt.type === 'response.output_audio_transcript.done' ||
        evt.type === 'response.audio_transcript.done' ||
        (!useOpenAiNativeAudio && (evt.type === 'response.output_text.done' || evt.type === 'response.text.done'));

      if (isOutputTranscriptDone && (evt.transcript || evt.text)) {
        if (!useOpenAiNativeAudio) {
          if (sentenceBuffer.trim()) {
            koyalEnqueuedForResponse = true;
            enqueueKoyalSentence(sentenceBuffer, speechGenerationId);
            sentenceBuffer = '';
          } else if (!koyalEnqueuedForResponse && evt.text) {
            enqueueKoyalSentence(evt.text, speechGenerationId);
          }
          koyalEnqueuedForResponse = false;
        }
        const aiText = stripVoiceControlTags(evt.transcript || evt.text);
        if (aiText) {
          if (skipGreetingTranscriptOnce) {
            skipGreetingTranscriptOnce = false;
          } else {
            transcriptLines.push(`AI: ${aiText}`);
            transcriptDirty = true;
            persistTranscriptProgress();
          }
          if (session.callLogId && supabase) {
            const turnLatencyMs = Math.min(5000, Math.max(120, Date.now() - lastSpeechAt));
            safeDbWrite(
              supabase
                .from('ai_call_knowledge_audits')
                .insert({
                  tenant_id: tenant.dbTenantId,
                  call_log_id: session.callLogId,
                  agent_id: agent?.id || null,
                  channel: session.channel || 'ai_incoming_calls',
                  turn_index: ++turnIndex,
                  user_utterance: pendingCallerUtterance || '(voice turn)',
                  detected_intent: useOpenAiNativeAudio ? 'realtime_voice' : 'realtime_koyal_voice',
                  rag_triggered: false,
                  citations: [],
                  response_preview: aiText.slice(0, 600),
                  latency_ms: turnLatencyMs,
                })
            );
            pendingCallerUtterance = '';
          }
        }
        return;
      }

      if (evt.type === 'response.function_call_arguments.done') {
        const callId = evt.call_id;
        const fnName = evt.name;
        let args = {};
        try {
          args = JSON.parse(evt.arguments || '{}');
        } catch {}

        let outputPayload = { ok: true };
        if (fnName === 'search_knowledge_base') {
          const qText = String(args.query || '').trim();
          let rag = await retrieveAuthorizedKnowledge({
            supabase,
            query: qText,
            tenant,
            channel: session.channel || 'ai_incoming_calls',
            openAiEmbeddingKey: openAiKey,
            agentConfig: agent,
            agentApprovedDocIds,
            maxChunks: 4,
            forVoice: true,
            excludeScriptDocs: true,
          }).catch(() => ({ contextPrompt: '', citations: [], totalMatched: 0, latencyMs: 0 }));
          if (!rag?.contextPrompt) {
            rag = await retrieveAuthorizedKnowledge({
              supabase,
              query: qText,
              tenant,
              channel: session.channel || 'ai_incoming_calls',
              openAiEmbeddingKey: openAiKey,
              agentConfig: agent,
              agentApprovedDocIds,
              maxChunks: 4,
              forVoice: true,
              excludeScriptDocs: false,
            }).catch(() => ({ contextPrompt: '', citations: [], totalMatched: 0, latencyMs: 0 }));
          }
          if (session.callLogId && supabase) {
            safeDbWrite(
              supabase
                .from('ai_call_knowledge_audits')
                .insert({
                  tenant_id: tenant.dbTenantId,
                  call_log_id: session.callLogId,
                  agent_id: agent?.id || null,
                  channel: session.channel || 'ai_incoming_calls',
                  turn_index: ++turnIndex,
                  user_utterance: qText,
                  detected_intent: 'kb_tool_lookup',
                  rag_triggered: Boolean(rag?.contextPrompt),
                  citations: rag?.citations || [],
                  latency_ms: rag?.latencyMs || 0,
                })
            );
          }
          outputPayload = {
            found: Boolean(rag?.contextPrompt),
            knowledge: String(rag?.contextPrompt || 'No matching internal record found. Answer politely without inventing facts.').slice(0, 1800),
            sources: (rag?.citations || []).map((d) => d.title || d.documentId).filter(Boolean).slice(0, 4),
          };
        } else if (fnName === 'complete_or_transfer_call') {
          callResultOverride = String(args.outcome || 'Completed');
          transcriptDirty = true;
          await persistTranscriptProgress();
          outputPayload = { status: 'scheduled', action: args.action };

          if (args.action === 'transfer' && agent.escalation_number && tel.authId && tel.authToken && session.callUuid) {
            gracefulClose = true;
            setTimeout(async () => {
              try {
                const b64 = Buffer.from(`${tel.authId}:${tel.authToken}`).toString('base64');
                await fetch(`https://api.plivo.com/v1/Account/${tel.authId}/Call/${session.callUuid}/`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json', Authorization: `Basic ${b64}` },
                  body: JSON.stringify({
                    legs: 'aleg',
                    aleg_url: `${urlOrigin}/api/ai/voice/turn?token=${encodeURIComponent(token)}&forceTransfer=1`,
                  }),
                });
              } catch (_) {}
              ws.close(1000, 'Transferred to human');
            }, 1200);
          } else if (args.action === 'hangup') {
            gracefulClose = true;
            ttsChain.finally(() => {
              setTimeout(() => ws.close(1000, 'Call completed'), 1800);
            });
          }
        }

        if (callId && oaiWs?.readyState === WebSocket.OPEN) {
          oaiWs.send(
            JSON.stringify({
              type: 'conversation.item.create',
              item: {
                type: 'function_call_output',
                call_id: callId,
                output: JSON.stringify(outputPayload),
              },
            })
          );
          oaiWs.send(JSON.stringify({ type: 'response.create' }));
        }
        return;
      }

      if (evt.type === 'response.done') {
        const u = evt.response?.usage || {};
        const calc = calculateRealtimeUsageCostUsd(u, rtModel);
        if (calc.inputTokens > 0 || calc.outputTokens > 0) {
          realtimeInputTokens += calc.inputTokens;
          realtimeOutputTokens += calc.outputTokens;
          realtimeCachedTokens += calc.cachedTokens;
          realtimeLlmCostUsd = Number((realtimeLlmCostUsd + calc.totalUsd).toFixed(6));
          realtimeCostUsd = Number((realtimeLlmCostUsd + realtimeTtsCostUsd).toFixed(6));
          transcriptDirty = true;
          persistTranscriptProgress();
        }
        return;
      }

      if (evt.type === 'error') {
        console.error('OpenAI Realtime API error:', JSON.stringify(evt.error || evt).slice(0, 300));
        if (!oaiReady) {
          triggerXmlFallback('openai_realtime_session_error');
        }
      }
    });

    oaiWs.on('error', (err) => {
      console.error('OpenAI Realtime WebSocket error:', err?.message || err);
      triggerXmlFallback('openai_realtime_ws_error');
    });

    oaiWs.on('close', () => {
      if (!closed && !gracefulClose) {
        triggerXmlFallback('openai_realtime_ws_closed');
      }
    });
  }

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
          .update({
            transcript: transcriptLines.join('\n'),
            duration_seconds: Math.max(1, Math.round((Date.now() - startedAt) / 1000)),
          })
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

  dispatchPlivoMessage = (msg) => {
    try {
      const incomingStreamId = msg?.start?.streamId || msg?.streamId || '';
      if (incomingStreamId && !streamId) {
        streamId = incomingStreamId;
      }
      if (msg.event === 'start') {
        streamId = msg.start?.streamId || msg.streamId || streamId;
        if (useOpenAiRealtime) triggerRealtimeGreetingIfReady();
      } else if (msg.event === 'media' && msg.media?.payload) {
        if (useOpenAiRealtime) {
          triggerRealtimeGreetingIfReady();
          if (oaiReady && oaiWs?.readyState === WebSocket.OPEN) {
            oaiWs.send(JSON.stringify({ type: 'input_audio_buffer.append', audio: msg.media.payload }));
          } else {
            pendingCallerFrames.push(msg.media.payload);
            if (pendingCallerFrames.length > 250) pendingCallerFrames.shift();
          }
          return;
        }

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
        gracefulClose = true;
        if (!useOpenAiRealtime) {
          flushUtterance();
        } else if (oaiWs && oaiWs.readyState === WebSocket.OPEN) {
          oaiWs.close(1000, 'Plivo stream stopped');
        }
      }
    } catch (err) {
      console.error('Plivo stream dispatch error:', err?.message || err);
    }
  };

  finalizeOnClose = async () => {
    clearInterval(durationGuard);
    if (oaiWatchdogTimer) clearTimeout(oaiWatchdogTimer);
    if (silenceTimer) clearTimeout(silenceTimer);
    try {
      if (oaiWs && (oaiWs.readyState === WebSocket.OPEN || oaiWs.readyState === WebSocket.CONNECTING)) {
        oaiWs.close(1000, 'Caller disconnected');
      }
    } catch (_) {}
    if (!fallbackTriggered && session.callLogId && supabase) {
      const durationSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
      let mergedPayload = undefined;
      if (useOpenAiRealtime) {
        const { data: existingCall } = await supabase
          .from('ai_call_logs')
          .select('raw_payload')
          .eq('id', session.callLogId)
          .maybeSingle()
          .catch(() => ({ data: null }));
        const prevRaw = existingCall?.raw_payload && typeof existingCall.raw_payload === 'object' ? existingCall.raw_payload : {};
        mergedPayload = {
          ...prevRaw,
          cost_breakdown: {
            llm_usd: Number(realtimeLlmCostUsd.toFixed(6)),
            tts_usd: Number(realtimeTtsCostUsd.toFixed(6)),
            plivo_usd: Number(prevRaw?.cost_breakdown?.plivo_usd || 0),
            total_usd: Number((realtimeLlmCostUsd + realtimeTtsCostUsd).toFixed(6)),
            model: activeRtModel,
            input_tokens: realtimeInputTokens,
            cached_tokens: realtimeCachedTokens,
            output_tokens: realtimeOutputTokens,
            tts_chars: realtimeTtsChars,
            source: 'stream_ws_realtime',
          },
        };
      }
      await safeDbWrite(
        supabase
          .from('ai_call_logs')
          .update({
            call_status: 'completed',
            duration_seconds: durationSec,
            ...(transcriptLines.length ? { transcript: transcriptLines.join('\n') } : {}),
            ...(realtimeCostUsd > 0 ? { estimated_cost_usd: Number(realtimeCostUsd.toFixed(6)) } : {}),
            ...(mergedPayload ? { raw_payload: mergedPayload } : {}),
            ...(callResultOverride ? { call_result: callResultOverride } : {}),
          })
          .eq('id', session.callLogId)
      );
      if (useOpenAiRealtime) {
        await safeDbWrite(
          supabase.from('ai_voice_usage_logs').insert({
            tenant_id: tenant?.dbTenantId || session.tenantId || null,
            agent_id: agent?.id || session.agentId || null,
            campaign_id: session.campaignId || null,
            call_log_id: session.callLogId,
            llm_provider: 'openai',
            llm_model: activeRtModel,
            llm_tokens: realtimeInputTokens + realtimeOutputTokens,
            stt_provider: 'openai_realtime',
            stt_seconds: durationSec,
            tts_provider: effectiveTtsProvider,
            tts_chars: realtimeTtsChars,
            plivo_seconds: durationSec,
            estimated_cost_usd: Number((realtimeLlmCostUsd + realtimeTtsCostUsd).toFixed(6)),
          })
        );
      }
      await finalizeVoiceCallOutcome({
        supabase,
        callLogId: session.callLogId,
        durationSeconds: durationSec,
        customerFallback: session.customer || {},
        campaignConcurrency: session.campaignConcurrency || null,
        baseUrl: urlOrigin || '',
      }).catch(() => {});
    }
  };

  initialized = true;
  while (preInitEvents.length > 0 && !closed) {
    dispatchPlivoMessage(preInitEvents.shift());
  }
  if (closed) {
    await finalizeOnClose();
  }
}
