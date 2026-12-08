import 'server-only';
import { createClient as createAdminClient } from '@supabase/supabase-js';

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
};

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
      return data.permissions;
    }

    return DEFAULT_AI_CONFIG;
  } catch (err) {
    console.error('getRawTenantAiConfig Error:', err);
    return DEFAULT_AI_CONFIG;
  }
}
