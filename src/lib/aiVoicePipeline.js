import { createHash } from 'node:crypto';
import { getRawTenantAiConfig, DEFAULT_VOICE_CONFIG } from './aiConfigInternal.js';
import { retrieveAuthorizedKnowledge, isMissingSchemaError } from './aiKnowledgeEngine.js';
import { runVoiceConversationalReply } from './aiChatProviders.js';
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
  buildVoiceTtsAudioUrl,
  buildPlivoStreamAnswerXml,
  buildPlivoTurnXml,
} from './aiVoiceHelpers.js';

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
};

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

  if (callLogId && citations.length > 0) {
    try {
      const { data: existing } = await supabase
        .from('ai_call_logs')
        .select('knowledge_sources_used')
        .eq('id', callLogId)
        .maybeSingle();
      const prev = Array.isArray(existing?.knowledge_sources_used) ? existing.knowledge_sources_used : [];
      const merged = [...prev];
      for (const c of citations) {
        if (!merged.some((m) => m.documentId === c.documentId)) {
          merged.push({ documentId: c.documentId, title: c.title, category: c.category });
        }
      }
      await supabase
        .from('ai_call_logs')
        .update({
          knowledge_sources_used: merged,
          ...(escalated ? { escalated: true } : {}),
        })
        .eq('id', callLogId);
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
  customer = {},
  aiConfig = null,
  persistAudit = true,
}) {
  const startedAt = Date.now();
  const intentInfo = classifyVoiceIntent(utterance);

  if (intentInfo.wantsHuman) {
    const reply = 'Zaroor, main aapki call abhi humare senior executive ko transfer kar raha hoon. Kripya line par bane rahein.';
    if (persistAudit) {
      await recordVoiceAuditAndUsage({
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
    }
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
    const reply = 'Dhanyawad! New Swan se baat karne ke liye shukriya. Aapka din shubh ho.';
    return {
      spokenReply: reply,
      detectedIntent: intentInfo.intent,
      ragTriggered: false,
      citations: [],
      escalated: false,
      hangup: true,
      outcomeHint: /not interested|mat call/i.test(utterance) ? 'Not Interested' : null,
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
      spokenReply: 'Maaf kijiye, AI voice engine abhi configured nahi hai. Main aapko humare representative se connect kar raha hoon.',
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
      maxChunks: 3,
      maxCharsPerChunk: 680,
      forVoice: true,
    });
  }

  const systemPrompt = buildVoiceSystemPrompt({
    agent,
    customer,
    language: agent?.language || 'Hindi',
    knowledgeContext: ragResult.contextPrompt,
    hasAuthorizedKnowledge: ragResult.citations.length > 0,
    ragAttempted: intentInfo.needsRag,
  });

  const llmRes = await runVoiceConversationalReply({
    provider: creds.provider,
    resolvedModel: creds.model,
    apiKey: creds.apiKey,
    systemPrompt,
    conversationHistory: history,
    userUtterance: utterance,
    maxTokens: 160,
    indiaEndpoint: creds.indiaEndpoint,
  });

  const totalLatency = Date.now() - startedAt;

  if (persistAudit) {
    await recordVoiceAuditAndUsage({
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
  }

  return {
    spokenReply: llmRes.spokenReply,
    detectedIntent: intentInfo.intent,
    ragTriggered: intentInfo.needsRag,
    citations: ragResult.citations,
    escalated: llmRes.shouldEscalate,
    escalationReason: llmRes.escalationReason,
    hangup: false,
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
          volume: Number(voiceConfig.tts_volume) || 1.0,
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
 * Synthesizes Koyal 16kHz Mono PCM WAV (or Sarvam/ElevenLabs/OpenAI fallback) and
 * hosts it on Supabase Storage public CDN with a clean extension path (`.../v1/<hash>.wav`)
 * and zero query parameters so Plivo `<Play>` fetches and decodes audio reliably.
 * Returns `''` on failure so `<Speak voice="Polly.Kajal">` fallback executes automatically.
 */
export async function synthesizeAndHostVoiceAudio({
  supabase,
  tel,
  aiConfig = null,
  text = '',
  ttsProvider = 'plivo_koyal',
  voiceId = '',
  language = 'Hindi',
} = {}) {
  try {
    const cleanText = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 600);
    if (!cleanText || !supabase) return '';

    const effectiveProvider = ttsProvider || 'plivo_koyal';
    const resolvedVoice =
      effectiveProvider === 'plivo_koyal'
        ? resolveKoyalVoiceId(voiceId, language)
        : String(voiceId || '');
    const resolvedLang = resolveKoyalLanguage(language);
    const pace = Math.min(1.2, Math.max(0.7, Number(aiConfig?.voice_config?.tts_pace) || 1.0));
    const ext = ['elevenlabs', 'openai_tts'].includes(effectiveProvider) ? 'mp3' : 'wav';
    const contentType = ext === 'mp3' ? 'audio/mpeg' : 'audio/wav';

    const hash = createHash('sha256')
      .update(`${effectiveProvider}|${resolvedVoice}|${resolvedLang}|${pace}|${cleanText}`)
      .digest('hex')
      .slice(0, 20);

    const supabaseUrl = String(process.env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/$/, '');
    const objectPath = `v1/${hash}.${ext}`;

    if (supabaseUrl) {
      const candidateUrl = `${supabaseUrl}/storage/v1/object/public/ai_voice_audio/${objectPath}`;
      try {
        const head = await fetch(candidateUrl, { method: 'HEAD', signal: AbortSignal.timeout(1500) });
        if (head.ok) return candidateUrl;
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
            target_language_code: resolvedLang === 'en-IN' ? 'en-IN' : 'hi-IN',
            speaker: resolvedVoice || 'meera',
            model: 'bulbul:v1',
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

    // Default or fallback: Plivo Koyal 16kHz Mono PCM WAV
    if (!buffer && tel?.authId && tel?.authToken) {
      const basic = Buffer.from(`${tel.authId}:${tel.authToken}`).toString('base64');
      const res = await fetch(`https://api.plivo.com/v1/Account/${tel.authId}/TTS/`, {
        method: 'POST',
        headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          voice_id: resolveKoyalVoiceId(voiceId, language),
          model_id: 'koyal-v1',
          language: resolvedLang,
          text: cleanText,
          pace,
          output_format: { container: 'wav', encoding: 'pcm_s16le', sample_rate: 16000 },
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (res.ok) {
        const arr = Buffer.from(await res.arrayBuffer());
        if (arr.length > 0) buffer = arr;
      } else {
        const errTxt = await res.text().catch(() => '');
        console.warn('Plivo Koyal TTS non-200:', res.status, errTxt.slice(0, 120));
      }
    }

    if (!buffer || buffer.length === 0) return '';

    if (!voiceBucketEnsured) {
      await supabase.storage.createBucket('ai_voice_audio', { public: true }).catch(() => {});
      voiceBucketEnsured = true;
    }

    const up = await supabase.storage
      .from('ai_voice_audio')
      .upload(objectPath, buffer, { contentType, upsert: true, cacheControl: '86400' });

    if (!up.error) {
      const { data: pub } = supabase.storage.from('ai_voice_audio').getPublicUrl(objectPath);
      if (pub?.publicUrl) return pub.publicUrl;
    } else {
      console.warn('ai_voice_audio upload fallback to whatsapp_media:', up.error.message);
      const fbPath = `ai-voice/${objectPath}`;
      const fbUp = await supabase.storage
        .from('whatsapp_media')
        .upload(fbPath, buffer, { contentType, upsert: true, cacheControl: '86400' });
      if (!fbUp.error) {
        const { data: fbPub } = supabase.storage.from('whatsapp_media').getPublicUrl(fbPath);
        if (fbPub?.publicUrl) return fbPub.publicUrl;
      }
    }

    return '';
  } catch (err) {
    console.error('synthesizeAndHostVoiceAudio failed:', err?.message || err);
    return '';
  }
}
