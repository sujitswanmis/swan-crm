import 'server-only';
import { createClient as createAdminClient } from '@supabase/supabase-js';

export const VOICE_MODEL_CAPABILITIES = [
  { id: 'gpt-4o-mini', provider: 'openai', supportsStreaming: true, voiceReady: true, latencyTier: 'fast', indiaRegionSupported: false, regionNote: 'Global OpenAI endpoint (US/EU); pair with Azure OpenAI India for strict India LLM residency.' },
  { id: 'gpt-4o', provider: 'openai', supportsStreaming: true, voiceReady: true, latencyTier: 'medium', indiaRegionSupported: false, regionNote: 'Global OpenAI endpoint; use gpt-4o-mini or Azure India for lower latency/residency.' },
  { id: 'gpt-4.1-mini', provider: 'openai', supportsStreaming: true, voiceReady: true, latencyTier: 'fast', indiaRegionSupported: false, regionNote: 'Global OpenAI endpoint.' },
  { id: 'gpt-4.1', provider: 'openai', supportsStreaming: true, voiceReady: true, latencyTier: 'medium', indiaRegionSupported: false, regionNote: 'Global OpenAI endpoint.' },
  { id: 'o3-mini', provider: 'openai', supportsStreaming: false, voiceReady: false, latencyTier: 'slow', indiaRegionSupported: false, regionNote: 'Reasoning model — not recommended for real-time phone conversations.' },
  { id: 'o1', provider: 'openai', supportsStreaming: false, voiceReady: false, latencyTier: 'slow', indiaRegionSupported: false, regionNote: 'Deep reasoning model — high latency; unsuitable for live voice calls.' },
  { id: 'gemini-2.0-flash', provider: 'gemini', supportsStreaming: true, voiceReady: true, latencyTier: 'fast', indiaRegionSupported: false, regionNote: 'Standard Gemini API is global; set Vertex AI asia-south1 (Mumbai) endpoint for India-only processing.' },
  { id: 'gemini-2.5-flash', provider: 'gemini', supportsStreaming: true, voiceReady: true, latencyTier: 'fast', indiaRegionSupported: false, regionNote: 'Standard Gemini API is global; Vertex AI asia-south1 supports India processing.' },
  { id: 'gemini-1.5-pro', provider: 'gemini', supportsStreaming: true, voiceReady: false, latencyTier: 'slow', indiaRegionSupported: false, regionNote: 'Higher latency than Flash variants for voice turns.' },
  { id: 'claude-3-5-haiku', provider: 'claude', supportsStreaming: true, voiceReady: true, latencyTier: 'fast', indiaRegionSupported: false, regionNote: 'Anthropic API routes via US/global regions.' },
  { id: 'claude-3-5-sonnet', provider: 'claude', supportsStreaming: true, voiceReady: true, latencyTier: 'medium', indiaRegionSupported: false, regionNote: 'Anthropic API routes via US/global regions.' },
  { id: 'claude-3-7-sonnet', provider: 'claude', supportsStreaming: true, voiceReady: false, latencyTier: 'medium', indiaRegionSupported: false, regionNote: 'Reasoning-heavy; prefer Haiku for voice latency.' },
];

export const STT_PROVIDERS = [
  { id: 'plivo_speech', label: 'Plivo Built-in Speech Recognition', streaming: true, indiaRegion: true, languages: ['hi-IN', 'en-IN', 'pa-IN'], desc: 'Included with Plivo <GetInput>; zero extra key required.' },
  { id: 'sarvam', label: 'Sarvam AI (Saarika / India)', streaming: true, indiaRegion: true, languages: ['hi-IN', 'en-IN', 'pa-IN', 'mr-IN', 'gu-IN', 'ta-IN', 'te-IN'], desc: 'India-hosted streaming STT optimized for Hindi, Hinglish & Indian accents.' },
  { id: 'deepgram', label: 'Deepgram Nova-2 Streaming', streaming: true, indiaRegion: false, languages: ['hi', 'en-IN', 'multi'], desc: 'Ultra-low-latency WebSocket STT (requires Deepgram API key).' },
  { id: 'google_stt', label: 'Google Cloud Speech-to-Text', streaming: true, indiaRegion: true, languages: ['hi-IN', 'en-IN', 'pa-IN'], desc: 'Supports asia-south1 Mumbai regional recognition.' },
  { id: 'openai_whisper', label: 'OpenAI Whisper / Transcribe', streaming: false, indiaRegion: false, languages: ['hi', 'en'], desc: 'Chunked audio transcription using OpenAI key.' },
];

export const KOYAL_VOICES = [
  { id: '6uWzc4xFj31t4jNJUaED', label: 'Meera — Female Hindi/Hinglish (Koyal)', language: 'hi' },
  { id: 'Hiqcy02wuf8a4sCMcdNO', label: 'Ritika — Female Hindi/Hinglish (Koyal)', language: 'hi' },
  { id: 'OmziUEKO4d83QuGMo3bP', label: 'Aman — Male Hindi/Hinglish (Koyal)', language: 'hi' },
  { id: 'nzWUWk5ShuIYGSosxESk', label: 'Ishaan — Male Hindi/Hinglish (Koyal)', language: 'hi' },
  { id: '3gVUACYdS3ibtu8qPruB', label: 'Prerna — Female English-IN (Koyal)', language: 'en-IN' },
  { id: 'H25SvwivznBqsIx1R7hX', label: 'Nisha — Female English-IN (Koyal)', language: 'en-IN' },
  { id: '34AUgJTl9p1TLO99Mc7E', label: 'Karan — Male English-IN (Koyal)', language: 'en-IN' },
  { id: 'vGOW5Fzss7kzS9IxCObo', label: 'Aarav — Male English-IN (Koyal)', language: 'en-IN' },
];

export const KOYAL_VOICE_LABELS = Object.fromEntries(KOYAL_VOICES.map((v) => [v.id, v.label]));

export const TTS_PROVIDERS = [
  {
    id: 'plivo_koyal',
    label: 'Plivo Koyal TTS (koyal-v1)',
    streaming: true,
    indiaRegion: true,
    voices: KOYAL_VOICES.map((v) => v.id),
    voiceLabels: KOYAL_VOICE_LABELS,
    desc: 'Plivo native human-like neural Indian TTS supporting Hindi, Hinglish & English-IN.',
  },
  { id: 'plivo_polly', label: 'Plivo Polly Voices (Fallback)', streaming: true, indiaRegion: true, voices: ['Polly.Kajal', 'Polly.Aditi', 'Polly.Raveena'], desc: 'Native Plivo <Speak> Polly Indian voices.' },
  { id: 'sarvam', label: 'Sarvam AI Bulbul TTS (India)', streaming: true, indiaRegion: true, voices: ['meera', 'pavithra', 'maitreyi', 'arvind', 'amol'], desc: 'India-hosted expressive Hindi/Hinglish/regional TTS.' },
  { id: 'elevenlabs', label: 'ElevenLabs Flash v2.5', streaming: true, indiaRegion: false, voices: ['EXAVITQu4vr4xnSDxMaL', 'pNInz6obpgDQGcFmaJgB'], desc: 'Ultra-low-latency multilingual voice synthesis.' },
  { id: 'openai_tts', label: 'OpenAI TTS (tts-1)', streaming: false, indiaRegion: false, voices: ['nova', 'alloy', 'shimmer', 'echo', 'onyx'], desc: 'Uses configured OpenAI key for <Play> audio synthesis.' },
];

export const DEFAULT_VOICE_CONFIG = {
  stt_provider: 'plivo_speech',
  stt_api_key: '',
  stt_language: 'hi-IN',
  tts_provider: 'plivo_koyal',
  tts_api_key: '',
  tts_voice_id: '6uWzc4xFj31t4jNJUaED',
  tts_model_id: 'koyal-v1',
  tts_language: 'hi-IN',
  tts_pace: 1.0,
  tts_volume: 1.0,
  default_voice_llm_provider: 'openai',
  default_voice_llm_model: 'gpt-4o-mini',
  default_voice_mode: 'xml_turn',
  india_region_strict: false,
  india_llm_endpoint: '',
};

export const DEFAULT_AI_CONFIG = {
  active_provider: 'openai',
  openai: {
    api_key: '',
    default_model: 'gpt-4o-mini',
    is_active: true,
  },
  gemini: {
    api_key: '',
    default_model: 'gemini-2.0-flash',
    is_active: false,
  },
  claude: {
    api_key: '',
    default_model: 'claude-3-5-sonnet',
    is_active: false,
  },
  voice_config: { ...DEFAULT_VOICE_CONFIG },
};

export function evaluateIndiaRegionCompliance(aiConfig = {}) {
  const vc = { ...DEFAULT_VOICE_CONFIG, ...(aiConfig?.voice_config || {}) };
  const sttMeta = STT_PROVIDERS.find((p) => p.id === vc.stt_provider) || STT_PROVIDERS[0];
  const ttsMeta = TTS_PROVIDERS.find((p) => p.id === vc.tts_provider) || TTS_PROVIDERS[0];
  const llmModel = vc.default_voice_llm_model || 'gpt-4o-mini';
  const modelMeta = VOICE_MODEL_CAPABILITIES.find((m) => m.id === llmModel);
  const customIndiaEndpoint = String(vc.india_llm_endpoint || '').trim();
  const llmIndiaOk = Boolean(
    customIndiaEndpoint &&
    /(india|asia-south1|mumbai|pune|hyderabad|chennai)/i.test(customIndiaEndpoint)
  );

  const checks = [
    {
      component: 'Voice Compute & WebSocket',
      provider: 'Vercel Fluid Compute (bom1)',
      region: 'Mumbai, India (bom1)',
      indiaResidency: true,
      note: 'Voice routes pin preferredRegion=["bom1"].',
    },
    {
      component: 'Telephony & PSTN',
      provider: 'Plivo India',
      region: 'India PoP',
      indiaResidency: true,
      note: 'Uses workspace Plivo DID and India carrier routing.',
    },
    {
      component: 'Speech-to-Text (STT)',
      provider: sttMeta.label,
      region: sttMeta.indiaRegion ? 'India' : 'Global / Non-India',
      indiaResidency: sttMeta.indiaRegion,
      note: sttMeta.desc,
    },
    {
      component: 'Text-to-Speech (TTS)',
      provider: ttsMeta.label,
      region: ttsMeta.indiaRegion ? 'India' : 'Global / Non-India',
      indiaResidency: ttsMeta.indiaRegion,
      note: ttsMeta.desc,
    },
    {
      component: 'Conversational AI Model',
      provider: `${vc.default_voice_llm_provider || 'openai'} / ${llmModel}`,
      region: llmIndiaOk ? 'India Regional Endpoint' : 'Global Public API',
      indiaResidency: llmIndiaOk,
      note: llmIndiaOk
        ? 'Custom India regional LLM endpoint configured.'
        : (modelMeta?.regionNote || 'Standard public LLM endpoints route outside India unless an Azure India / Vertex asia-south1 gateway is configured.'),
    },
  ];

  const allIndiaCompliant = checks.every((c) => c.indiaResidency);
  return {
    compliant: allIndiaCompliant,
    voiceReady: modelMeta ? modelMeta.voiceReady : true,
    streamingSupported: modelMeta ? modelMeta.supportsStreaming : true,
    checks,
  };
}

export function getAiConfigAdminSupabase() {
  return createAdminClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
}

export function getAiConfigStorageKey(companyOrTenantId) {
  if (!companyOrTenantId) return 'ai_config_default';
  const clean = String(companyOrTenantId).trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  return `ai_config_${clean}`;
}

export function maskApiKey(key = '') {
  if (!key || typeof key !== 'string') return '';
  const trimmed = key.trim();
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 4)}••••••••${trimmed.slice(-4)}`;
}

/**
 * Server-only raw AI configuration (unmasked API keys for server API routes only).
 */
export async function getRawTenantAiConfig(companyOrTenantId) {
  try {
    const admin = getAiConfigAdminSupabase();
    const storageKey = getAiConfigStorageKey(companyOrTenantId);

    const { data } = await admin
      .from('global_role_permissions')
      .select('permissions')
      .eq('id', storageKey)
      .maybeSingle();

    if (data?.permissions) {
      return {
        ...DEFAULT_AI_CONFIG,
        ...data.permissions,
        openai: { ...DEFAULT_AI_CONFIG.openai, ...(data.permissions.openai || {}) },
        gemini: { ...DEFAULT_AI_CONFIG.gemini, ...(data.permissions.gemini || {}) },
        claude: { ...DEFAULT_AI_CONFIG.claude, ...(data.permissions.claude || {}) },
        voice_config: { ...DEFAULT_VOICE_CONFIG, ...(data.permissions.voice_config || {}) },
      };
    }

    return DEFAULT_AI_CONFIG;
  } catch (err) {
    console.error('getRawTenantAiConfig Error:', err);
    return DEFAULT_AI_CONFIG;
  }
}
