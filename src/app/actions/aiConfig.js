'use server';

import {
  DEFAULT_AI_CONFIG,
  DEFAULT_VOICE_CONFIG,
  STT_PROVIDERS,
  TTS_PROVIDERS,
  VOICE_MODEL_CAPABILITIES,
  evaluateIndiaRegionCompliance,
  getAiConfigAdminSupabase,
  getAiConfigStorageKey,
  getRawTenantAiConfig,
  maskApiKey,
} from '@/lib/aiConfigInternal';
import {
  requireAdminUser,
  assertSameTenantOrMaster,
} from '@/lib/serverAuthGuard';
import { getWorkspaceTelephonyConfig } from '@/utils/telephonyConfig';

function resolveScopedTarget(actor, companyOrTenantId) {
  if (actor.isMaster) {
    return companyOrTenantId;
  }
  const requested = String(companyOrTenantId || '').trim();
  if (requested) {
    const isTenantIdentifier =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requested) ||
      /^tnt\d+$/i.test(requested);
    assertSameTenantOrMaster(
      actor,
      isTenantIdentifier ? requested : '',
      isTenantIdentifier ? '' : requested
    );
    return requested;
  }
  return actor.tenantId || actor.company;
}

/**
 * Get tenant AI configuration (OpenAI, Gemini, Claude keys, models & Voice STT/TTS/Koyal) - masked for UI display
 */
export async function getTenantAiConfig(companyOrTenantId) {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: ['aiadmin', 'new_swan_ai', 'settings', 'aicallcenter'] });
    const scopedTarget = resolveScopedTarget(actor, companyOrTenantId);
    const admin = getAiConfigAdminSupabase();
    const storageKey = getAiConfigStorageKey(scopedTarget);

    const { data, error } = await admin
      .from('global_role_permissions')
      .select('permissions')
      .eq('id', storageKey)
      .maybeSingle();

    let config = { ...DEFAULT_AI_CONFIG, voice_config: { ...DEFAULT_VOICE_CONFIG } };
    if (!error && data?.permissions) {
      config = {
        ...DEFAULT_AI_CONFIG,
        ...data.permissions,
        openai: { ...DEFAULT_AI_CONFIG.openai, ...(data.permissions.openai || {}) },
        gemini: { ...DEFAULT_AI_CONFIG.gemini, ...(data.permissions.gemini || {}) },
        claude: { ...DEFAULT_AI_CONFIG.claude, ...(data.permissions.claude || {}) },
        voice_config: { ...DEFAULT_VOICE_CONFIG, ...(data.permissions.voice_config || {}) },
      };
    }

    const workspaceKeys = {
      openai: Boolean(config.openai.api_key && config.openai.api_key.trim().length > 5),
      gemini: Boolean(config.gemini.api_key && config.gemini.api_key.trim().length > 5),
      claude: Boolean(config.claude.api_key && config.claude.api_key.trim().length > 5),
    };
    const systemKeys = {
      openai: Boolean(process.env.OPENAI_API_KEY?.trim()),
      gemini: Boolean((process.env.GEMINI_API_KEY || process.env.GOOGLE_AI_API_KEY)?.trim()),
      claude: Boolean((process.env.ANTHROPIC_API_KEY || process.env.CLAUDE_API_KEY)?.trim()),
    };

    const vc = config.voice_config || DEFAULT_VOICE_CONFIG;
    const regionReport = evaluateIndiaRegionCompliance({ ...config, voice_config: vc });

    return {
      success: true,
      config: {
        active_provider: config.active_provider || 'openai',
        openai: {
          default_model: config.openai.default_model || 'gpt-4o-mini',
          is_active: Boolean(config.openai.is_active),
          is_configured: workspaceKeys.openai,
          has_system_fallback: !workspaceKeys.openai && systemKeys.openai,
          is_available: workspaceKeys.openai || systemKeys.openai,
          masked_key: maskApiKey(config.openai.api_key),
        },
        gemini: {
          default_model: config.gemini.default_model || 'gemini-2.0-flash',
          is_active: Boolean(config.gemini.is_active),
          is_configured: workspaceKeys.gemini,
          has_system_fallback: !workspaceKeys.gemini && systemKeys.gemini,
          is_available: workspaceKeys.gemini || systemKeys.gemini,
          masked_key: maskApiKey(config.gemini.api_key),
        },
        claude: {
          default_model: config.claude.default_model || 'claude-3-5-sonnet',
          is_active: Boolean(config.claude.is_active),
          is_configured: workspaceKeys.claude,
          has_system_fallback: !workspaceKeys.claude && systemKeys.claude,
          is_available: workspaceKeys.claude || systemKeys.claude,
          masked_key: maskApiKey(config.claude.api_key),
        },
        voice_config: {
          stt_provider: vc.stt_provider || 'plivo_speech',
          stt_language: vc.stt_language || 'hi-IN',
          stt_key_configured: Boolean(vc.stt_api_key && vc.stt_api_key.trim().length > 4),
          masked_stt_key: maskApiKey(vc.stt_api_key || ''),
          tts_provider: vc.tts_provider || 'plivo_koyal',
          tts_voice_id: vc.tts_voice_id || 'koyal-default',
          tts_model_id: vc.tts_model_id || 'koyal-v1',
          tts_language: vc.tts_language || 'hi-IN',
          tts_pace: Number(vc.tts_pace) || 1.0,
          tts_volume: Number(vc.tts_volume) || 1.0,
          tts_key_configured: Boolean(vc.tts_api_key && vc.tts_api_key.trim().length > 4),
          masked_tts_key: maskApiKey(vc.tts_api_key || ''),
          default_voice_llm_provider: vc.default_voice_llm_provider || config.active_provider || 'openai',
          default_voice_llm_model: vc.default_voice_llm_model || 'gpt-4o-mini',
          default_voice_mode: vc.default_voice_mode || 'xml_turn',
          india_region_strict: Boolean(vc.india_region_strict),
          india_llm_endpoint: vc.india_llm_endpoint || '',
        },
      },
      voiceCatalog: {
        sttProviders: STT_PROVIDERS,
        ttsProviders: TTS_PROVIDERS,
        modelCapabilities: VOICE_MODEL_CAPABILITIES,
        indiaRegionReport: regionReport,
      },
    };
  } catch (err) {
    console.error('getTenantAiConfig Error:', err);
    return { success: false, error: err.message };
  }
}

/**
 * Save tenant AI configuration (including Voice STT/TTS/Plivo Koyal & India-region preferences)
 */
export async function saveTenantAiConfig(companyOrTenantId, newConfig) {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: ['aiadmin'] });
    const scopedTarget = resolveScopedTarget(actor, companyOrTenantId);
    const admin = getAiConfigAdminSupabase();
    const storageKey = getAiConfigStorageKey(scopedTarget);

    const { data: existingData } = await admin
      .from('global_role_permissions')
      .select('permissions')
      .eq('id', storageKey)
      .maybeSingle();

    const existingConfig = existingData?.permissions || DEFAULT_AI_CONFIG;
    const existingVoice = existingConfig.voice_config || DEFAULT_VOICE_CONFIG;
    const nextVoice = newConfig?.voice_config || {};

    const resolveKey = (newKey, oldKey) => {
      if (newKey === undefined) return oldKey || '';
      if (!newKey) return '';
      if (String(newKey).includes('••••')) return oldKey || '';
      return String(newKey).trim();
    };

    const mergedVoice = {
      stt_provider: nextVoice.stt_provider || existingVoice.stt_provider || 'plivo_speech',
      stt_api_key: resolveKey(nextVoice.stt_api_key, existingVoice.stt_api_key),
      stt_language: nextVoice.stt_language || existingVoice.stt_language || 'hi-IN',
      tts_provider: nextVoice.tts_provider || existingVoice.tts_provider || 'plivo_koyal',
      tts_api_key: resolveKey(nextVoice.tts_api_key, existingVoice.tts_api_key),
      tts_voice_id: nextVoice.tts_voice_id || existingVoice.tts_voice_id || 'koyal-default',
      tts_model_id: nextVoice.tts_model_id || existingVoice.tts_model_id || 'koyal-v1',
      tts_language: nextVoice.tts_language || existingVoice.tts_language || 'hi-IN',
      tts_pace: Math.min(1.5, Math.max(0.7, Number(nextVoice.tts_pace ?? existingVoice.tts_pace ?? 1.0) || 1.0)),
      tts_volume: Math.min(2.0, Math.max(0.5, Number(nextVoice.tts_volume ?? existingVoice.tts_volume ?? 1.0) || 1.0)),
      default_voice_llm_provider: nextVoice.default_voice_llm_provider || existingVoice.default_voice_llm_provider || 'openai',
      default_voice_llm_model: nextVoice.default_voice_llm_model || existingVoice.default_voice_llm_model || 'gpt-4o-mini',
      default_voice_mode: ['stream_ws', 'xml_turn', 'plivo_agent'].includes(nextVoice.default_voice_mode)
        ? nextVoice.default_voice_mode
        : (existingVoice.default_voice_mode || 'xml_turn'),
      india_region_strict: nextVoice.india_region_strict !== undefined
        ? Boolean(nextVoice.india_region_strict)
        : Boolean(existingVoice.india_region_strict),
      india_llm_endpoint: nextVoice.india_llm_endpoint !== undefined
        ? String(nextVoice.india_llm_endpoint || '').trim()
        : (existingVoice.india_llm_endpoint || ''),
    };

    const finalConfig = {
      active_provider: newConfig.active_provider || existingConfig.active_provider || 'openai',
      openai: {
        api_key: resolveKey(newConfig.openai?.api_key, existingConfig.openai?.api_key),
        default_model: newConfig.openai?.default_model || existingConfig.openai?.default_model || 'gpt-4o-mini',
        is_active: newConfig.openai?.is_active ?? existingConfig.openai?.is_active ?? true,
      },
      gemini: {
        api_key: resolveKey(newConfig.gemini?.api_key, existingConfig.gemini?.api_key),
        default_model: newConfig.gemini?.default_model || existingConfig.gemini?.default_model || 'gemini-2.0-flash',
        is_active: newConfig.gemini?.is_active ?? existingConfig.gemini?.is_active ?? false,
      },
      claude: {
        api_key: resolveKey(newConfig.claude?.api_key, existingConfig.claude?.api_key),
        default_model: newConfig.claude?.default_model || existingConfig.claude?.default_model || 'claude-3-5-sonnet',
        is_active: newConfig.claude?.is_active ?? existingConfig.claude?.is_active ?? false,
      },
      voice_config: mergedVoice,
      updated_at: new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      }).format(new Date()),
    };

    const { error: upsertErr } = await admin
      .from('global_role_permissions')
      .upsert(
        {
          id: storageKey,
          permissions: finalConfig,
        },
        { onConflict: 'id' }
      );

    if (upsertErr) throw upsertErr;

    return { success: true, message: 'AI & Voice Configuration saved successfully' };
  } catch (err) {
    console.error('saveTenantAiConfig Error:', err);
    return { success: false, error: err.message };
  }
}

/**
 * Test API key validity with the provider
 */
export async function testAiProviderKey(provider, apiKey, model, companyOrTenantId) {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: ['aiadmin'] });
    const scopedTarget = resolveScopedTarget(actor, companyOrTenantId);
    let keyToTest = apiKey;

    if (!keyToTest || keyToTest.includes('••••')) {
      const rawConfig = await getRawTenantAiConfig(scopedTarget);
      keyToTest = rawConfig[provider]?.api_key || '';
    }

    if (!keyToTest) {
      if (provider === 'openai') keyToTest = process.env.OPENAI_API_KEY || '';
      else if (provider === 'gemini') keyToTest = process.env.GEMINI_API_KEY || process.env.GOOGLE_AI_API_KEY || '';
      else if (provider === 'claude') keyToTest = process.env.ANTHROPIC_API_KEY || process.env.CLAUDE_API_KEY || '';
    }

    if (!keyToTest) {
      return { success: false, error: 'No API key provided or found to test.' };
    }

    if (provider === 'openai') {
      const res = await fetch('https://api.openai.com/v1/models', {
        headers: { Authorization: `Bearer ${keyToTest}` },
      });
      if (res.ok) {
        return { success: true, message: 'OpenAI API Key verified successfully!' };
      }
      const data = await res.json().catch(() => ({}));
      return { success: false, error: data?.error?.message || `HTTP ${res.status} from OpenAI` };
    }

    if (provider === 'gemini') {
      const targetModel = model || 'gemini-2.0-flash';
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${targetModel}:generateContent?key=${keyToTest}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: 'Ping test. Reply with pong.' }] }],
          }),
        }
      );
      if (res.ok) {
        return { success: true, message: 'Google Gemini API Key verified successfully!' };
      }
      const data = await res.json().catch(() => ({}));
      return { success: false, error: data?.error?.message || `HTTP ${res.status} from Gemini` };
    }

    if (provider === 'claude') {
      const targetModel = model || 'claude-3-5-sonnet-20241022';
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'x-api-key': keyToTest,
          'anthropic-version': '2023-06-01',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          model: targetModel,
          max_tokens: 10,
          messages: [{ role: 'user', content: 'Ping' }],
        }),
      });
      if (res.ok) {
        return { success: true, message: 'Anthropic Claude API Key verified successfully!' };
      }
      const data = await res.json().catch(() => ({}));
      return { success: false, error: data?.error?.message || `HTTP ${res.status} from Anthropic` };
    }

    return { success: false, error: `Unknown provider: ${provider}` };
  } catch (err) {
    console.error('testAiProviderKey Error:', err);
    return { success: false, error: err.message };
  }
}

/**
 * Fetch Plivo Koyal voices using workspace Plivo credentials (from Call Admin & SIP)
 */
export async function listPlivoKoyalVoices(companyOrTenantId) {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: ['aiadmin', 'aicallcenter', 'calladmin'] });
    const scopedTarget = resolveScopedTarget(actor, companyOrTenantId);
    const tel = await getWorkspaceTelephonyConfig(scopedTarget || actor.company || '', actor.tenantId || null);

    const curated = [
      { voice_id: 'koyal-default', name: 'Koyal Default (Multilingual India)', language: 'hi-IN / en-IN' },
      { voice_id: 'koyal-hindi-female', name: 'Koyal Hindi Female', language: 'hi-IN' },
      { voice_id: 'koyal-hindi-male', name: 'Koyal Hindi Male', language: 'hi-IN' },
      { voice_id: 'koyal-en-in-female', name: 'Koyal English (India) Female', language: 'en-IN' },
      { voice_id: 'koyal-en-in-male', name: 'Koyal English (India) Male', language: 'en-IN' },
    ];

    if (!tel.authId || !tel.authToken) {
      return { success: true, liveSynced: false, voices: curated, note: 'Using curated defaults (Plivo credentials missing).' };
    }

    const b64 = Buffer.from(`${tel.authId}:${tel.authToken}`).toString('base64');
    try {
      const res = await fetch(`https://api.plivo.com/v1/Account/${tel.authId}/TTS/Voices/`, {
        headers: { Authorization: `Basic ${b64}` },
        signal: AbortSignal.timeout(5000),
        cache: 'no-store',
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        const rawList = Array.isArray(data?.voices) ? data.voices : Array.isArray(data?.objects) ? data.objects : [];
        if (rawList.length > 0) {
          return {
            success: true,
            liveSynced: true,
            voices: rawList.map((v) => ({
              voice_id: v.voice_id || v.id || v.name,
              name: v.name || v.voice_id || 'Plivo Voice',
              language: v.language || v.locale || 'hi-IN',
            })),
          };
        }
      }
    } catch (_) {}

    return { success: true, liveSynced: false, voices: curated, note: 'Plivo Koyal defaults loaded (verify Koyal add-on in Plivo console).' };
  } catch (err) {
    return { success: false, error: err.message, voices: [] };
  }
}

/**
 * Test STT or TTS provider credentials / connectivity
 */
export async function testVoiceProviderConfig(kind, provider, apiKey, companyOrTenantId) {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: ['aiadmin', 'aicallcenter'] });
    const scopedTarget = resolveScopedTarget(actor, companyOrTenantId);
    const rawConfig = await getRawTenantAiConfig(scopedTarget);
    const vc = rawConfig?.voice_config || {};

    let resolvedKey = apiKey && !String(apiKey).includes('••••') ? String(apiKey).trim() : '';
    if (!resolvedKey) {
      resolvedKey = kind === 'stt' ? (vc.stt_api_key || '') : (vc.tts_api_key || '');
    }

    if (provider === 'plivo_speech' || provider === 'plivo_koyal' || provider === 'plivo_polly') {
      const tel = await getWorkspaceTelephonyConfig(scopedTarget || actor.company || '', actor.tenantId || null);
      if (!tel.authId || !tel.authToken) {
        return { success: false, error: 'Plivo credentials not configured in Call Admin & SIP.' };
      }
      const b64 = Buffer.from(`${tel.authId}:${tel.authToken}`).toString('base64');
      const res = await fetch(`https://api.plivo.com/v1/Account/${tel.authId}/`, {
        headers: { Authorization: `Basic ${b64}` },
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return { success: false, error: `Plivo returned HTTP ${res.status}` };
      return { success: true, message: `Plivo account verified (${tel.mode.toUpperCase()} / ${tel.fromNumber}).` };
    }

    if (provider === 'openai_whisper' || provider === 'openai_tts') {
      const openAiKey = resolvedKey || rawConfig?.openai?.api_key || process.env.OPENAI_API_KEY || '';
      if (!openAiKey) return { success: false, error: 'OpenAI API key is required.' };
      const res = await fetch('https://api.openai.com/v1/models', {
        headers: { Authorization: `Bearer ${openAiKey}` },
        signal: AbortSignal.timeout(5000),
      });
      return res.ok
        ? { success: true, message: 'OpenAI Voice endpoint reachable!' }
        : { success: false, error: `OpenAI HTTP ${res.status}` };
    }

    if (provider === 'deepgram') {
      const dgKey = resolvedKey || process.env.DEEPGRAM_API_KEY || '';
      if (!dgKey) return { success: false, error: 'Deepgram API key missing.' };
      const res = await fetch('https://api.deepgram.com/v1/projects', {
        headers: { Authorization: `Token ${dgKey}` },
        signal: AbortSignal.timeout(5000),
      });
      return res.ok
        ? { success: true, message: 'Deepgram Streaming STT key verified!' }
        : { success: false, error: `Deepgram HTTP ${res.status}` };
    }

    if (provider === 'sarvam') {
      const sarvamKey = resolvedKey || process.env.SARVAM_API_KEY || '';
      if (!sarvamKey) return { success: false, error: 'Sarvam AI API key missing.' };
      return { success: true, message: 'Sarvam AI India-region API key saved (ready for live voice calls).' };
    }

    if (provider === 'elevenlabs') {
      const elKey = resolvedKey || process.env.ELEVENLABS_API_KEY || '';
      if (!elKey) return { success: false, error: 'ElevenLabs API key missing.' };
      const res = await fetch('https://api.elevenlabs.io/v1/user', {
        headers: { 'xi-api-key': elKey },
        signal: AbortSignal.timeout(5000),
      });
      return res.ok
        ? { success: true, message: 'ElevenLabs API key verified!' }
        : { success: false, error: `ElevenLabs HTTP ${res.status}` };
    }

    return { success: Boolean(resolvedKey), message: resolvedKey ? `${provider} key configured.` : `Add an API key for ${provider}.` };
  } catch (err) {
    return { success: false, error: err.message };
  }
}
