import { createHash } from 'node:crypto';
import { getRawTenantAiConfig, DEFAULT_VOICE_CONFIG } from './aiConfigInternal.js';
import { retrieveAuthorizedKnowledge, prewarmVoiceKnowledgeCache, isMissingSchemaError } from './aiKnowledgeEngine.js';
import { runVoiceConversationalReply } from './aiChatProviders.js';
import { getWorkspaceTelephonyConfig } from '../utils/telephonyConfig.js';
import { normalizeAiOutcome, normalizeIstDeadline, syncAiCallOutcomeToCrmLead, dialCampaignBatch } from './aiCallCenter.js';
import {
  escapeXml,
  signVoiceSessionToken,
  verifyVoiceSessionToken,
  classifyVoiceIntent,
  buildVoiceSystemPrompt,
  resolvePlivoSpeakVoice,
  resolvePlivoGetInputLanguage,
  resolveKoyalVoiceId,
  resolveKoyalLanguage,
  resolveSarvamLanguageCode,
  resolveOpenAiRealtimeLanguage,
  buildVoiceTtsAudioUrl,
  buildPlivoStreamAnswerXml,
  buildPlivoTurnXml,
  saveInterimVoiceSpeech,
  consumeInterimVoiceSpeech,
  boostPcm16ToLoudWav,
  boostMulawBase64,
} from './aiVoiceHelpers.js';

const hostedAudioUrlCache = new Map();
const MAX_HOSTED_AUDIO_CACHE = 250;
const voiceRuntimeCache = new Map();
const VOICE_RUNTIME_TTL_MS = 60_000;

export {
  escapeXml,
  signVoiceSessionToken,
  verifyVoiceSessionToken,
  classifyVoiceIntent,
  buildVoiceSystemPrompt,
  resolvePlivoSpeakVoice,
  resolvePlivoGetInputLanguage,
  resolveKoyalVoiceId,
  resolveKoyalLanguage,
  buildVoiceTtsAudioUrl,
  buildPlivoStreamAnswerXml,
  buildPlivoTurnXml,
  saveInterimVoiceSpeech,
  consumeInterimVoiceSpeech,
  prewarmVoiceKnowledgeCache,
  boostPcm16ToLoudWav,
  boostMulawBase64,
};

export async function getCachedVoiceRuntimeContext({
  supabase,
  tenant,
  agentId = null,
}) {
  const tenantKey = tenant?.tenantCode || tenant?.dbTenantId || 'TNT00002';
  const cacheKey = `${tenantKey}|${agentId || 'none'}`;
  const cached = voiceRuntimeCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const [aiConfig, tel, agentResult, settingsResult] = await Promise.all([
    getRawTenantAiConfig(tenantKey),
    getWorkspaceTelephonyConfig(tenant?.companyName || '', tenant?.dbTenantId || null),
    agentId
      ? supabase.from('ai_agents').select('*').eq('id', agentId).maybeSingle()
      : Promise.resolve({ data: null }),
    supabase.from('ai_settings').select('*').eq('tenant_id', tenant?.dbTenantId).limit(1).maybeSingle(),
  ]);

  let settings = settingsResult?.data || null;
  if (!settings) {
    const fb = await supabase.from('ai_settings').select('*').limit(1).maybeSingle();
    settings = fb?.data || null;
  }

  const value = {
    aiConfig,
    tel,
    agent: agentResult?.data || {},
    settings,
  };
  if (voiceRuntimeCache.size >= 100) {
    const firstKey = voiceRuntimeCache.keys().next().value;
    if (firstKey !== undefined) voiceRuntimeCache.delete(firstKey);
  }
  voiceRuntimeCache.set(cacheKey, { value, expiresAt: Date.now() + VOICE_RUNTIME_TTL_MS });
  return value;
}

export async function resolveVoiceLlmCredentials({ tenantWorkspace, agent = {}, aiConfig = null }) {
  const cfg = aiConfig || (await getRawTenantAiConfig(tenantWorkspace));
  const vc = { ...DEFAULT_VOICE_CONFIG, ...(cfg?.voice_config || {}) };
  const provider = agent.llm_provider || vc.default_voice_llm_provider || cfg?.active_provider || 'openai';
  const model = agent.llm_model || vc.default_voice_llm_model || cfg?.[provider]?.default_model || 'gpt-4o-mini';

  let apiKey = '';
  if (provider === 'gemini') {
    apiKey = cfg?.gemini?.api_key || process.env.GEMINI_API_KEY || process.env.GOOGLE_AI_API_KEY || '';
  } else if (provider === 'claude') {
    apiKey = cfg?.claude?.api_key || process.env.ANTHROPIC_API_KEY || process.env.CLAUDE_API_KEY || '';
  } else {
    apiKey = cfg?.openai?.api_key || process.env.OPENAI_API_KEY || '';
  }
  const openAiEmbeddingKey = cfg?.openai?.api_key || process.env.OPENAI_API_KEY || '';

  return {
    provider,
    model,
    apiKey,
    openAiEmbeddingKey,
    voiceConfig: vc,
    indiaEndpoint: vc.india_llm_endpoint || '',
  };
}

export async function recordVoiceAuditAndUsage({
  supabase,
  tenantId,
  callLogId,
  agentId,
  campaignId = null,
  channel,
  turnIndex = 0,
  utterance = '',
  detectedIntent = 'knowledge_query',
  ragTriggered = false,
  citations = [],
  spokenReply = '',
  escalated = false,
  latencyMs = 0,
  llmProvider = 'openai',
  llmModel = 'gpt-4o-mini',
  llmTokens = 0,
  sttProvider = 'plivo_speech',
  ttsProvider = 'plivo_koyal',
}) {
  const estimatedCost = Number(((llmTokens / 1_000_000) * 0.45 + (spokenReply.length / 1_000_000) * 15).toFixed(6));
  const docIds = citations.map((c) => c.documentId).filter(Boolean);

  try {
    const auditRes = await supabase.from('ai_call_knowledge_audits').insert({
      tenant_id: tenantId || null,
      call_log_id: callLogId ? String(callLogId) : null,
      agent_id: agentId || null,
      channel,
      turn_index: turnIndex,
      user_utterance: String(utterance || '').slice(0, 1000),
      detected_intent: detectedIntent,
      rag_triggered: Boolean(ragTriggered),
      retrieved_document_ids: docIds,
      citations,
      response_preview: String(spokenReply || '').slice(0, 600),
      escalated: Boolean(escalated),
      latency_ms: Math.round(latencyMs || 0),
    });
    if (auditRes.error && !isMissingSchemaError(auditRes.error)) {
      console.warn('Voice audit insert warning:', auditRes.error.message);
    }
  } catch (_) {}

  try {
    const usageRes = await supabase.from('ai_voice_usage_logs').insert({
      tenant_id: tenantId || null,
      agent_id: agentId || null,
      campaign_id: campaignId ? String(campaignId) : null,
      call_log_id: callLogId ? String(callLogId) : null,
      llm_provider: llmProvider,
      llm_model: llmModel,
      llm_tokens: Math.round(llmTokens || 0),
      stt_provider: sttProvider,
      stt_seconds: 5,
      tts_provider: ttsProvider,
      tts_chars: spokenReply.length,
      plivo_seconds: 0,
      estimated_cost_usd: estimatedCost,
    });
    if (usageRes.error && !isMissingSchemaError(usageRes.error)) {
      console.warn('Voice usage insert warning:', usageRes.error.message);
    }
  } catch (_) {}

  if (callLogId) {
    try {
      const { data: existing } = await supabase
        .from('ai_call_logs')
        .select('knowledge_sources_used, estimated_cost_usd')
        .eq('id', callLogId)
        .maybeSingle();

      const updateFields = {};
      if (citations.length > 0) {
        const prev = Array.isArray(existing?.knowledge_sources_used) ? existing.knowledge_sources_used : [];
        const merged = [...prev];
        for (const c of citations) {
          if (!merged.some((m) => m.documentId === c.documentId)) {
            merged.push({ documentId: c.documentId, title: c.title, category: c.category });
          }
        }
        updateFields.knowledge_sources_used = merged;
      }
      if (estimatedCost > 0) {
        updateFields.estimated_cost_usd = Number(((Number(existing?.estimated_cost_usd) || 0) + estimatedCost).toFixed(6));
      }
      if (escalated) {
        updateFields.escalated = true;
      }
      if (Object.keys(updateFields).length > 0) {
        await supabase
          .from('ai_call_logs')
          .update(updateFields)
          .eq('id', callLogId);
      }
    } catch (_) {}
  }
}

export async function processVoiceTurn({
  supabase,
  tenant,
  agent = {},
  callLogId = null,
  campaignId = null,
  channel = 'ai_incoming_calls',
  utterance = '',
  history = [],
  turnIndex = 0,
  language = '',
  customer = {},
  aiConfig = null,
  persistAudit = true,
  scheduleBackground = null,
  onSentence = null,
}) {
  const startedAt = Date.now();
  const intentInfo = classifyVoiceIntent(utterance);

  const enqueueAudit = (payload) => {
    if (!persistAudit) return Promise.resolve();
    const job = recordVoiceAuditAndUsage(payload).catch(() => {});
    if (typeof scheduleBackground === 'function') {
      scheduleBackground(job);
      return Promise.resolve();
    }
    return job;
  };

  if (intentInfo.wantsHuman) {
    const reply = 'ज़रूर सर, मैं आपकी कॉल अभी हमारे सीनियर एग्जीक्यूटिव को ट्रांसफर कर रही हूँ। कृपया लाइन पर बने रहें।';
    await enqueueAudit({
      supabase,
      tenantId: tenant?.dbTenantId || tenant?.tenantCode,
      callLogId,
      agentId: agent?.id,
      campaignId,
      channel,
      turnIndex,
      utterance,
      detectedIntent: intentInfo.intent,
      ragTriggered: false,
      citations: [],
      spokenReply: reply,
      escalated: true,
      latencyMs: Date.now() - startedAt,
    });
    return {
      spokenReply: reply,
      detectedIntent: intentInfo.intent,
      ragTriggered: false,
      citations: [],
      escalated: true,
      hangup: false,
      outcomeHint: null,
      latencyMs: Date.now() - startedAt,
    };
  }

  if (intentInfo.wantsHangup) {
    const reply = 'धन्यवाद सर! Swan Agro से बात करने के लिए बहुत शुक्रिया। आपका दिन शुभ हो।';
    const isRejected = /not interested|mat call|phone mat|नहीं चाहिए|बंद करो|फोन मत करो/i.test(utterance);
    await enqueueAudit({
      supabase,
      tenantId: tenant?.dbTenantId || tenant?.tenantCode,
      callLogId,
      agentId: agent?.id,
      campaignId,
      channel,
      turnIndex,
      utterance,
      detectedIntent: intentInfo.intent,
      ragTriggered: false,
      citations: [],
      spokenReply: reply,
      escalated: false,
      latencyMs: Date.now() - startedAt,
    });
    return {
      spokenReply: reply,
      detectedIntent: intentInfo.intent,
      ragTriggered: false,
      citations: [],
      escalated: false,
      hangup: true,
      outcomeHint: isRejected ? 'Not Interested' : null,
      latencyMs: Date.now() - startedAt,
    };
  }

  const creds = await resolveVoiceLlmCredentials({
    tenantWorkspace: tenant?.tenantCode || tenant?.dbTenantId || tenant?.companyName,
    agent,
    aiConfig,
  });

  if (!creds.apiKey) {
    return {
      spokenReply: 'माफ़ कीजिए सर, अभी सिस्टम में तकनीकी दिक्कत है। मैं आपको हमारे एग्जीक्यूटिव से जोड़ रही हूँ।',
      detectedIntent: intentInfo.intent,
      ragTriggered: false,
      citations: [],
      escalated: true,
      hangup: false,
      outcomeHint: null,
      latencyMs: Date.now() - startedAt,
      error: 'AI provider API key missing',
    };
  }

  let ragResult = { contextPrompt: '', citations: [], totalMatched: 0 };
  const hasCustomAgentPrompt = Boolean(agent?.system_prompt && String(agent.system_prompt).trim().length > 40);
  if (intentInfo.needsRag && agent?.knowledge_mode !== 'none') {
    let agentApprovedDocIds = [];
    if (agent?.id && agent.knowledge_mode === 'agent_specific') {
      try {
        const { data: links } = await supabase
          .from('ai_agent_knowledge_links')
          .select('document_id')
          .eq('agent_id', agent.id);
        agentApprovedDocIds = (links || []).map((l) => l.document_id);
      } catch (_) {}
    }

    ragResult = await retrieveAuthorizedKnowledge({
      supabase,
      query: utterance,
      tenant,
      branch: agent?.branch_code || 'all',
      channel,
      openAiEmbeddingKey: creds.openAiEmbeddingKey,
      agentConfig: agent?.id ? agent : null,
      agentApprovedDocIds,
      maxChunks: 2,
      maxCharsPerChunk: 400,
      forVoice: true,
      excludeScriptDocs: hasCustomAgentPrompt,
    });
    if ((!ragResult.citations || ragResult.citations.length === 0) && hasCustomAgentPrompt) {
      ragResult = await retrieveAuthorizedKnowledge({
        supabase,
        query: utterance,
        tenant,
        branch: agent?.branch_code || 'all',
        channel,
        openAiEmbeddingKey: creds.openAiEmbeddingKey,
        agentConfig: agent?.id ? agent : null,
        agentApprovedDocIds,
        maxChunks: 2,
        maxCharsPerChunk: 420,
        forVoice: true,
        excludeScriptDocs: false,
      });
    }
  }

  const systemPrompt = buildVoiceSystemPrompt({
    agent,
    customer,
    company: tenant?.companyName || '',
    language: language || agent?.language || 'Hindi',
    knowledgeContext: ragResult.contextPrompt,
    hasAuthorizedKnowledge: ragResult.citations.length > 0,
    ragAttempted: intentInfo.needsRag,
    needsClarification: Boolean(intentInfo.needsClarification),
  });

  const llmRes = await runVoiceConversationalReply({
    provider: creds.provider,
    resolvedModel: creds.model,
    apiKey: creds.apiKey,
    systemPrompt,
    conversationHistory: history,
    userUtterance: utterance,
    maxTokens: 65,
    indiaEndpoint: creds.indiaEndpoint,
    onSentence,
  });

  const totalLatency = Date.now() - startedAt;

  await enqueueAudit({
    supabase,
    tenantId: tenant?.dbTenantId || tenant?.tenantCode,
    callLogId,
    agentId: agent?.id,
    campaignId,
    channel,
    turnIndex,
    utterance,
    detectedIntent: intentInfo.intent,
    ragTriggered: intentInfo.needsRag,
    citations: ragResult.citations,
    spokenReply: llmRes.spokenReply,
    escalated: llmRes.shouldEscalate,
    latencyMs: totalLatency,
    llmProvider: creds.provider,
    llmModel: creds.model,
    llmTokens: llmRes.totalTokensUsed,
    sttProvider: agent?.stt_provider || creds.voiceConfig.stt_provider,
    ttsProvider: agent?.tts_provider || creds.voiceConfig.tts_provider,
  });

  return {
    spokenReply: llmRes.spokenReply,
    detectedIntent: intentInfo.intent,
    ragTriggered: intentInfo.needsRag,
    citations: ragResult.citations,
    escalated: llmRes.shouldEscalate,
    escalationReason: llmRes.escalationReason,
    hangup: Boolean(llmRes.shouldHangup),
    outcomeHint: llmRes.outcomeHint,
    totalTokensUsed: llmRes.totalTokensUsed,
    latencyMs: totalLatency,
  };
}

/**
 * Synthesize spoken audio buffer (for WebSocket streaming or audio playback).
 * Supports Plivo Koyal (`koyal-v1`), Sarvam AI, ElevenLabs, and OpenAI TTS.
 */
export async function synthesizeVoiceAudio({ text, voiceConfig = {}, plivoConfig = null }) {
  const cleanText = String(text || '').trim();
  if (!cleanText) return null;

  const provider = voiceConfig.tts_provider || 'plivo_koyal';
  if (provider === 'sarvam') {
    const key = voiceConfig.tts_api_key || process.env.SARVAM_API_KEY;
    if (!key) return null;
    const res = await fetch('https://api.sarvam.ai/text-to-speech', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'api-subscription-key': key },
      body: JSON.stringify({
        inputs: [cleanText.slice(0, 500)],
        target_language_code: voiceConfig.tts_language || 'hi-IN',
        speaker: voiceConfig.tts_voice_id || 'meera',
        model: 'bulbul:v2',
        speech_sample_rate: 8000,
      }),
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return null;
    const json = await res.json().catch(() => null);
    const b64 = json?.audios?.[0];
    return b64 ? { contentType: 'audio/wav', base64: b64 } : null;
  }

  if (provider === 'elevenlabs') {
    const key = voiceConfig.tts_api_key || process.env.ELEVENLABS_API_KEY;
    if (!key) return null;
    const vid = voiceConfig.tts_voice_id || 'EXAVITQu4vr4xnSDxMaL';
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(vid)}?output_format=ulaw_8000`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'xi-api-key': key },
      body: JSON.stringify({ text: cleanText, model_id: 'eleven_flash_v2_5' }),
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return { contentType: 'audio/x-mulaw;rate=8000', base64: buf.toString('base64') };
  }

  if (provider === 'openai_tts') {
    const key = voiceConfig.tts_api_key || process.env.OPENAI_API_KEY;
    if (!key) return null;
    const res = await fetch('https://api.openai.com/v1/audio/speech', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: 'tts-1', input: cleanText, voice: voiceConfig.tts_voice_id || 'nova', response_format: 'pcm' }),
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return { contentType: 'audio/x-l16;rate=24000', base64: buf.toString('base64') };
  }

  if (provider === 'plivo_koyal' && plivoConfig?.authId && plivoConfig?.authToken) {
    const b64Auth = Buffer.from(`${plivoConfig.authId}:${plivoConfig.authToken}`).toString('base64');
    try {
      const res = await fetch(`https://api.plivo.com/v1/Account/${plivoConfig.authId}/TTS/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Basic ${b64Auth}` },
        body: JSON.stringify({
          text: cleanText,
          model_id: voiceConfig.tts_model_id || 'koyal-v1',
          voice_id: voiceConfig.tts_voice_id || 'koyal-default',
          language: voiceConfig.tts_language || 'auto',
          pace: Number(voiceConfig.tts_pace) || 1.0,
          volume: Math.min(2.0, Math.max(0.5, Number(voiceConfig.tts_volume) || 2.0)),
          text_normalization: true,
        }),
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) {
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length > 0) {
          return { contentType: 'audio/mpeg', base64: buf.toString('base64') };
        }
      }
    } catch (_) {}
  }

  return null;
}

let voiceBucketEnsured = false;

/**
 * Synthesizes loud telephony audio (Plivo Koyal 16kHz soft-limited WAV or Sarvam/ElevenLabs/OpenAI)
 * and hosts on Supabase Storage CDN (`.../v2/<hash>.wav|mp3`) for reliable Plivo `<Play>`.
 */
export async function synthesizeAndHostVoiceAudio({
  supabase,
  tel,
  aiConfig = null,
  text = '',
  ttsProvider = 'plivo_koyal',
  voiceId = '',
  language = 'Hindi',
  skipHeadCheck = false,
} = {}) {
  try {
    const cleanText = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 600);
    if (!cleanText || !supabase) return '';

    const effectiveProvider = ttsProvider || 'plivo_koyal';
    const resolvedVoice =
      effectiveProvider === 'plivo_koyal'
        ? resolveKoyalVoiceId(voiceId, language)
        : String(voiceId || '');
    const resolvedLang = effectiveProvider === 'sarvam'
      ? resolveSarvamLanguageCode(language)
      : resolveKoyalLanguage(language, resolvedVoice);
    const pace = Math.min(1.2, Math.max(0.7, Number(aiConfig?.voice_config?.tts_pace) || 1.0));
    const volume = Math.min(2.0, Math.max(0.5, Number(aiConfig?.voice_config?.tts_volume) || 2.0));
    let ext = ['elevenlabs', 'openai_tts'].includes(effectiveProvider) ? 'mp3' : 'wav';
    let contentType = ext === 'mp3' ? 'audio/mpeg' : 'audio/wav';

    const hash = createHash('sha256')
      .update(`${effectiveProvider}|${resolvedVoice}|${resolvedLang}|${pace}|v2vol${volume}|${cleanText}`)
      .digest('hex')
      .slice(0, 20);

    const memHit = hostedAudioUrlCache.get(hash);
    if (memHit) return memHit;

    const cacheUrl = (finalUrl) => {
      if (!finalUrl) return '';
      if (hostedAudioUrlCache.size >= MAX_HOSTED_AUDIO_CACHE) {
        const firstKey = hostedAudioUrlCache.keys().next().value;
        if (firstKey !== undefined) hostedAudioUrlCache.delete(firstKey);
      }
      hostedAudioUrlCache.set(hash, finalUrl);
      return finalUrl;
    };

    const supabaseUrl = String(process.env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/$/, '');
    let objectPath = `v2/${hash}.${ext}`;

    if (supabaseUrl && !skipHeadCheck) {
      const candidateUrl = `${supabaseUrl}/storage/v1/object/public/ai_voice_audio/${objectPath}`;
      try {
        const head = await fetch(candidateUrl, { method: 'HEAD', signal: AbortSignal.timeout(1200) });
        if (head.ok) return cacheUrl(candidateUrl);
      } catch (_) {}
    }

    let buffer = null;
    const vc = aiConfig?.voice_config || {};

    if (effectiveProvider === 'sarvam') {
      const key = vc.tts_api_key || process.env.SARVAM_API_KEY || '';
      if (key) {
        const res = await fetch('https://api.sarvam.ai/text-to-speech', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'api-subscription-key': key },
          body: JSON.stringify({
            inputs: [cleanText.slice(0, 500)],
            target_language_code: resolveSarvamLanguageCode(language),
            speaker: resolvedVoice || 'meera',
            model: 'bulbul:v2',
          }),
          signal: AbortSignal.timeout(9000),
        });
        if (res.ok) {
          const json = await res.json().catch(() => null);
          const b64 = json?.audios?.[0];
          if (b64) buffer = Buffer.from(b64, 'base64');
        }
      }
    } else if (effectiveProvider === 'elevenlabs') {
      const key = vc.tts_api_key || process.env.ELEVENLABS_API_KEY || '';
      if (key) {
        const elVoice = resolvedVoice.length >= 10 ? resolvedVoice : 'EXAVITQu4vr4xnSDxMaL';
        const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(elVoice)}?output_format=mp3_22050_32`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'xi-api-key': key },
          body: JSON.stringify({ text: cleanText, model_id: 'eleven_flash_v2_5' }),
          signal: AbortSignal.timeout(9000),
        });
        if (res.ok) buffer = Buffer.from(await res.arrayBuffer());
      }
    } else if (effectiveProvider === 'openai_tts') {
      const key = aiConfig?.openai?.api_key || process.env.OPENAI_API_KEY || '';
      if (key) {
        const res = await fetch('https://api.openai.com/v1/audio/speech', {
          method: 'POST',
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: 'tts-1',
            voice: ['alloy', 'nova', 'shimmer', 'echo', 'onyx'].includes(resolvedVoice) ? resolvedVoice : 'nova',
            input: cleanText,
            response_format: 'mp3',
          }),
          signal: AbortSignal.timeout(9000),
        });
        if (res.ok) buffer = Buffer.from(await res.arrayBuffer());
      }
    }

    // Default or fallback: Plivo Koyal 16kHz PCM -> loud normalized WAV, with MP3 volume=2.0 fallback
    if (!buffer && tel?.authId && tel?.authToken) {
      const basic = Buffer.from(`${tel.authId}:${tel.authToken}`).toString('base64');
      const pcmRes = await fetch(`https://api.plivo.com/v1/Account/${tel.authId}/TTS/`, {
        method: 'POST',
        headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          voice_id: resolveKoyalVoiceId(voiceId, language),
          model_id: 'koyal-v1',
          language: resolvedLang,
          text: cleanText,
          pace,
          volume,
          text_normalization: true,
          output_format: { container: 'raw', encoding: 'pcm_s16le', sample_rate: 16000 },
        }),
        signal: AbortSignal.timeout(7000),
      }).catch(() => null);

      if (pcmRes?.ok) {
        const rawPcm = Buffer.from(await pcmRes.arrayBuffer());
        if (rawPcm.length >= 64) {
          buffer = boostPcm16ToLoudWav(rawPcm, 16000, 1.75);
          ext = 'wav';
          contentType = 'audio/wav';
          objectPath = `v2/${hash}.wav`;
        }
      }

      if (!buffer) {
        const mp3Res = await fetch(`https://api.plivo.com/v1/Account/${tel.authId}/TTS/`, {
          method: 'POST',
          headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            voice_id: resolvedVoice,
            model_id: 'koyal-v1',
            language: resolvedLang,
            text: cleanText,
            pace,
            volume,
            text_normalization: true,
            output_format: { container: 'mp3', encoding: 'mp3', sample_rate: 24000 },
          }),
          signal: AbortSignal.timeout(7000),
        });
        if (mp3Res.ok) {
          const arr = Buffer.from(await mp3Res.arrayBuffer());
          if (arr.length > 0) {
            buffer = arr;
            ext = 'mp3';
            contentType = 'audio/mpeg';
            objectPath = `v2/${hash}.mp3`;
          }
        } else {
          const errTxt = await mp3Res.text().catch(() => '');
          console.warn('Plivo Koyal TTS non-200:', mp3Res.status, errTxt.slice(0, 120));
        }
      }
    }

    if (!buffer || buffer.length === 0) return '';

    let up = await supabase.storage
      .from('ai_voice_audio')
      .upload(objectPath, buffer, { contentType, upsert: true, cacheControl: '86400' });

    if (up.error && !voiceBucketEnsured && /not found/i.test(up.error.message || '')) {
      await supabase.storage.createBucket('ai_voice_audio', { public: true }).catch(() => {});
      voiceBucketEnsured = true;
      up = await supabase.storage
        .from('ai_voice_audio')
        .upload(objectPath, buffer, { contentType, upsert: true, cacheControl: '86400' });
    }

    if (!up.error) {
      voiceBucketEnsured = true;
      const { data: pub } = supabase.storage.from('ai_voice_audio').getPublicUrl(objectPath);
      if (pub?.publicUrl) return cacheUrl(pub.publicUrl);
    } else {
      console.warn('ai_voice_audio upload fallback to whatsapp_media:', up.error.message);
      const fbPath = `ai-voice/${objectPath}`;
      const fbUp = await supabase.storage
        .from('whatsapp_media')
        .upload(fbPath, buffer, { contentType, upsert: true, cacheControl: '86400' });
      if (!fbUp.error) {
        const { data: fbPub } = supabase.storage.from('whatsapp_media').getPublicUrl(fbPath);
        if (fbPub?.publicUrl) return cacheUrl(fbPub.publicUrl);
      }
    }

    return '';
  } catch (err) {
    console.error('synthesizeAndHostVoiceAudio failed:', err?.message || err);
    return '';
  }
}

/**
 * Fetches and persists missing Plivo call recording URL onto ai_call_logs using Plivo Recording API.
 */
export async function backfillPlivoRecordingUrl({ supabase, callLog, plivoConfig = null } = {}) {
  try {
    if (callLog?.recording_url) return String(callLog.recording_url).trim();
    const callUuid = String(callLog?.plivo_call_uuid || '').trim();
    if (!callUuid) return '';

    let companyName = '';
    if (supabase && callLog?.tenant_id) {
      const { data: tenantRow } = await supabase
        .from('crm_tenants')
        .select('company_name')
        .or(`id.eq.${callLog.tenant_id},tenant_code.eq.${callLog.tenant_id}`)
        .limit(1)
        .maybeSingle()
        .catch(() => ({ data: null }));
      companyName = tenantRow?.company_name || '';
    }

    const tel = plivoConfig || (await getWorkspaceTelephonyConfig(companyName, callLog?.tenant_id || '00000000-0000-0000-0000-000000000001'));
    if (!tel?.authId || !tel?.authToken) return '';

    const basic = Buffer.from(`${tel.authId}:${tel.authToken}`).toString('base64');
    const res = await fetch(
      `https://api.plivo.com/v1/Account/${tel.authId}/Recording/?call_uuid=${encodeURIComponent(callUuid)}&limit=5`,
      {
        headers: { Authorization: `Basic ${basic}` },
        signal: AbortSignal.timeout(4000),
      }
    );
    if (!res.ok) return '';
    const json = await res.json().catch(() => null);
    const recordings = Array.isArray(json?.objects) ? json.objects : [];
    const best = recordings
      .filter((r) => r?.recording_url)
      .sort((a, b) => (Number(b.recording_duration_ms) || 0) - (Number(a.recording_duration_ms) || 0))[0];
    const recUrl = String(best?.recording_url || '').trim();
    if (!recUrl) return '';

    if (supabase && callLog?.id) {
      await supabase
        .from('ai_call_logs')
        .update({ recording_url: recUrl })
        .eq('id', callLog.id)
        .catch(() => {});
    }
    return recUrl;
  } catch (err) {
    console.warn('backfillPlivoRecordingUrl warning:', err?.message || err);
    return '';
  }
}

/**
 * Finalizes AI Voice Call outcome, summary, telephony cost, campaign state, and CRM Leads sync on hangup.
 */
export async function finalizeVoiceCallOutcome({
  supabase,
  callLogId,
  durationSeconds = 0,
  hangupCause = '',
  customerFallback = {},
  campaignConcurrency = null,
  baseUrl = '',
} = {}) {
  if (!supabase || !callLogId) return null;
  try {
    const { data: callLog } = await supabase
      .from('ai_call_logs')
      .select('id, tenant_id, campaign_id, contact_id, call_direction, caller_number, receiver_number, plivo_call_uuid, recording_url, call_result, transcript, ai_summary, estimated_cost_usd, customer_intent, lead_id')
      .eq('id', callLogId)
      .maybeSingle();

    if (!callLog) return null;

    const cleanDuration = Math.max(0, Number(durationSeconds) || 0);
    const telephonyCost = Number((cleanDuration * 0.00018).toFixed(6));
    const currentCost = Number(callLog.estimated_cost_usd) || 0;
    const totalCost = currentCost > 0
      ? Number((currentCost + telephonyCost).toFixed(6))
      : telephonyCost;

    const transcript = String(callLog.transcript || '').trim();
    const callerLines = transcript
      .split('\n')
      .filter((line) => line.startsWith('Caller:'))
      .map((line) => line.replace(/^Caller:\s*/, '').trim());

    let extracted = {
      outcome: callLog.call_result || (callerLines.length > 0 ? 'Completed' : 'No Answer'),
      summary: callLog.ai_summary && !/^Admin Test Call$/i.test(callLog.ai_summary) ? callLog.ai_summary : '',
      customer_intent: callLog.customer_intent || '',
      customer_name: customerFallback?.name && customerFallback.name !== 'Test Caller' ? customerFallback.name : '',
      company_name: customerFallback?.company_name || '',
      state_name: '',
      district_name: '',
      requirement: customerFallback?.product_interest || '',
      callback_datetime: null,
    };

    if (callerLines.length > 0) {
      const joinedCaller = callerLines.join(' ').toLowerCase();
      if (!callLog.call_result) {
        if (/\b(not interested|nahi chahiye|mat call|busy|cancel)\b/i.test(joinedCaller)) {
          extracted.outcome = 'Not Interested';
        } else if (/\b(call back|callback|baad mein|kal|shaam|evening|subah)\b/i.test(joinedCaller)) {
          extracted.outcome = 'Callback';
        } else if (/\b(interested|dealership|distributor|distributorship|chahiye|quotation|price|rate|bhejo|whatsapp)\b/i.test(joinedCaller) && callerLines.length >= 1) {
          extracted.outcome = 'Interested';
        }
      }

      const aiConfig = await getRawTenantAiConfig(callLog.tenant_id || '00000000-0000-0000-0000-000000000001').catch(() => null);
      const openAiKey = aiConfig?.openai?.api_key || process.env.OPENAI_API_KEY || '';
      if (openAiKey) {
        try {
          const sumRes = await fetch('https://api.openai.com/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${openAiKey}`,
            },
            body: JSON.stringify({
              model: 'gpt-4o-mini',
              temperature: 0.1,
              max_tokens: 180,
              response_format: { type: 'json_object' },
              messages: [
                {
                  role: 'system',
                  content: 'Extract CRM summary JSON from this AI phone call transcript: {"outcome":"Interested|Callback|Not Interested|Completed","summary":"concise 1-2 line English summary","customer_intent":"short intent","customer_name":"","company_name":"","state_name":"","district_name":"","requirement":"","callback_datetime":null}. Only fill fields explicitly spoken in transcript.',
                },
                { role: 'user', content: transcript.slice(0, 3500) },
              ],
            }),
            signal: AbortSignal.timeout(4500),
          });
          if (sumRes.ok) {
            const sumData = await sumRes.json();
            const parsed = JSON.parse(sumData.choices?.[0]?.message?.content || '{}');
            if (parsed.outcome) extracted.outcome = callLog.call_result || normalizeAiOutcome(parsed.outcome) || extracted.outcome;
            if (parsed.summary) extracted.summary = String(parsed.summary).slice(0, 500);
            if (parsed.customer_intent) extracted.customer_intent = String(parsed.customer_intent).slice(0, 120);
            if (parsed.customer_name && !extracted.customer_name) extracted.customer_name = String(parsed.customer_name).slice(0, 100);
            if (parsed.company_name && !extracted.company_name) extracted.company_name = String(parsed.company_name).slice(0, 120);
            if (parsed.state_name) extracted.state_name = String(parsed.state_name).slice(0, 80);
            if (parsed.district_name) extracted.district_name = String(parsed.district_name).slice(0, 80);
            if (parsed.requirement && !extracted.requirement) extracted.requirement = String(parsed.requirement).slice(0, 200);
            if (parsed.callback_datetime) extracted.callback_datetime = normalizeIstDeadline(parsed.callback_datetime);
          }
        } catch (_) {}
      }

      if (!extracted.summary) {
        extracted.summary = `AI Call (${callerLines.length} caller turns): ${callerLines.slice(0, 3).join(' | ').slice(0, 260)}`;
      }
    } else if (!extracted.summary) {
      extracted.summary = hangupCause ? `Call ended (${hangupCause})` : 'Call ended before caller spoke';
    }

    const backfilledRecordingUrl =
      !callLog.recording_url && callLog.plivo_call_uuid
        ? await backfillPlivoRecordingUrl({ supabase, callLog })
        : '';

    const callUpdate = {
      call_status: 'completed',
      duration_seconds: cleanDuration,
      estimated_cost_usd: totalCost,
      call_result: extracted.outcome,
      ai_summary: extracted.summary,
      ...(backfilledRecordingUrl ? { recording_url: backfilledRecordingUrl } : {}),
      ...(extracted.customer_intent ? { customer_intent: extracted.customer_intent } : {}),
      ...(extracted.outcome === 'Callback' ? { callback_required: true } : {}),
      ...(extracted.callback_datetime ? { callback_datetime: extracted.callback_datetime } : {}),
    };

    await supabase.from('ai_call_logs').update(callUpdate).eq('id', callLogId);

    if (callLog.contact_id) {
      await supabase
        .from('ai_campaign_contacts')
        .update({
          call_status: 'completed',
          ai_result: extracted.outcome,
          summary: extracted.summary,
          ...(extracted.callback_datetime ? { callback_datetime: extracted.callback_datetime } : {}),
        })
        .eq('id', callLog.contact_id)
        .catch(() => {});
    }

    if (callLog.campaign_id) {
      let campRes = await supabase
        .from('ai_campaigns')
        .select('id, status, max_concurrent_calls, auto_dial')
        .eq('id', callLog.campaign_id)
        .maybeSingle();
      if (campRes.error && /column|schema/i.test(campRes.error.message || '')) {
        campRes = await supabase
          .from('ai_campaigns')
          .select('id, status')
          .eq('id', callLog.campaign_id)
          .maybeSingle();
      }
      const campRow = campRes.data || null;

      const { count } = await supabase
        .from('ai_campaign_contacts')
        .select('id', { count: 'exact', head: true })
        .eq('campaign_id', callLog.campaign_id)
        .in('call_status', ['pending', 'dialing']);
      if (!count) {
        await supabase
          .from('ai_campaigns')
          .update({ status: 'completed' })
          .eq('id', callLog.campaign_id)
          .eq('status', 'running')
          .catch(() => {});
      } else if (campRow?.status === 'running' && campRow?.auto_dial !== false) {
        await dialCampaignBatch(supabase, callLog.campaign_id, {
          baseUrl,
          concurrency: campaignConcurrency ?? campRow?.max_concurrent_calls ?? null,
        }).catch(() => {});
      }
    }

    const customerPhone = callLog.call_direction === 'incoming' ? callLog.caller_number : callLog.receiver_number;
    if (customerPhone && ['Interested', 'Callback'].includes(extracted.outcome)) {
      await syncAiCallOutcomeToCrmLead(supabase, {
        tenantId: callLog.tenant_id || '00000000-0000-0000-0000-000000000001',
        phone: customerPhone,
        name: extracted.customer_name,
        companyName: extracted.company_name,
        stateName: extracted.state_name,
        districtName: extracted.district_name,
        requirement: extracted.requirement,
        outcome: extracted.outcome,
        summary: extracted.summary,
        callbackDatetime: extracted.callback_datetime,
        callLogId,
      });
    }

    return callUpdate;
  } catch (err) {
    console.warn('finalizeVoiceCallOutcome warning:', err?.message || err);
    return null;
  }
}
