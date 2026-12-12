import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { aiReadiness } from '@/lib/aiCallCenter';
import { requireAdminUser, authErrorResponse, AuthGuardError } from '@/lib/serverAuthGuard';
import { getWorkspaceTelephonyConfig } from '@/utils/telephonyConfig';
import { getRawTenantAiConfig } from '@/lib/aiConfigInternal';
import { VOICE_LANGUAGE_CATALOG, resolveVoiceLanguageMeta } from '@/lib/aiVoiceHelpers';
import {
  AiVoiceScopeError,
  assertVoiceDidAvailable,
  normalizeVoiceDid,
  readVoiceAgent,
  readVoiceSettings,
  resolveVoiceActorTenant,
  validateVoiceBranch,
} from '@/lib/aiVoiceTenantScope';

const AI_CALL_MODULES = ['aicallcenter', 'aiadmin', 'calladmin'];
const DEFAULT_SETTINGS = {
  is_incoming_ai_enabled: false,
  incoming_agent_prompt: '',
  default_language: 'Hindi',
  human_transfer_number: null,
  inbound_did: null,
  default_agent_id: null,
  voice_mode: 'xml_turn',
};

function settingsPayload(settings, branchCode) {
  return { ...DEFAULT_SETTINGS, ...settings, branch_code: branchCode, loaded_branch_code: branchCode };
}

function makeSettingsUpdate(submitted) {
  const updates = {};
  if (Object.hasOwn(submitted, 'is_incoming_ai_enabled')) {
    updates.is_incoming_ai_enabled = submitted.is_incoming_ai_enabled === true;
  }
  if (Object.hasOwn(submitted, 'incoming_agent_prompt')) {
    updates.incoming_agent_prompt = String(submitted.incoming_agent_prompt || '').slice(0, 12000);
  }
  if (Object.hasOwn(submitted, 'default_language')) {
    const language = resolveVoiceLanguageMeta(submitted.default_language || 'Hindi').id;
    updates.default_language = VOICE_LANGUAGE_CATALOG.some((item) => item.id === language) ? language : 'Hindi';
  }
  if (Object.hasOwn(submitted, 'human_transfer_number')) {
    const value = String(submitted.human_transfer_number || '').trim();
    const number = normalizeVoiceDid(value);
    if (value && !number) throw new AiVoiceScopeError(400, 'Enter a valid transfer number.');
    updates.human_transfer_number = number || null;
  }
  if (Object.hasOwn(submitted, 'inbound_did')) {
    const value = String(submitted.inbound_did || '').trim();
    const number = normalizeVoiceDid(value);
    if (value && !number) throw new AiVoiceScopeError(400, 'Enter a valid inbound DID.');
    updates.inbound_did = number || null;
  }
  if (Object.hasOwn(submitted, 'default_agent_id')) {
    updates.default_agent_id = String(submitted.default_agent_id || '').trim() || null;
  }
  if (Object.hasOwn(submitted, 'voice_mode')) {
    updates.voice_mode = ['stream_ws', 'xml_turn', 'plivo_agent'].includes(submitted.voice_mode)
      ? submitted.voice_mode
      : 'xml_turn';
  }
  return updates;
}

export async function GET(req) {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: AI_CALL_MODULES });
    const adminClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );
    const { searchParams } = new URL(req.url);
    const tenant = await resolveVoiceActorTenant(
      adminClient,
      actor,
      searchParams.get('tenantId') || searchParams.get('company')
    );
    const branch = await validateVoiceBranch(
      adminClient,
      tenant,
      searchParams.get('branchCode') || searchParams.get('branch_code')
    );
    const [settings, tel, aiCfg] = await Promise.all([
      readVoiceSettings(adminClient, tenant.dbTenantId, branch, { fallbackToTenant: false }),
      getWorkspaceTelephonyConfig(tenant.companyName, tenant.dbTenantId),
      getRawTenantAiConfig(tenant.tenantCode || tenant.dbTenantId),
    ]);

    return NextResponse.json({
      settings: settingsPayload(settings, branch),
      readiness: aiReadiness(process.env, { telephony: tel, aiConfig: aiCfg }),
    }, { status: 200 });
  } catch (error) {
    if (error instanceof AuthGuardError) return authErrorResponse(error);
    if (error instanceof AiVoiceScopeError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('AI settings GET error:', error);
    return NextResponse.json({ error: 'Failed to load AI settings' }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: AI_CALL_MODULES });
    const submitted = await req.json().catch(() => null);
    if (!submitted || typeof submitted !== 'object' || Array.isArray(submitted)) {
      return NextResponse.json({ error: 'Invalid settings payload' }, { status: 400 });
    }

    const adminClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );
    const tenant = await resolveVoiceActorTenant(
      adminClient,
      actor,
      submitted.tenantId || submitted.company
    );
    const branch = await validateVoiceBranch(adminClient, tenant, submitted.branch_code);
    const current = await readVoiceSettings(adminClient, tenant.dbTenantId, branch, { fallbackToTenant: false });
    const loadedBranch = String(submitted.loaded_branch_code || '').trim();
    const sourceId = String(submitted.id || '').trim();
    if (current && ((loadedBranch && loadedBranch !== branch) || (sourceId && sourceId !== String(current.id)))) {
      throw new AiVoiceScopeError(409, 'Load the saved settings for this branch before editing them.');
    }

    const updates = makeSettingsUpdate(submitted);
    if (!current && sourceId) {
      const { data: source, error } = await adminClient.from('ai_settings').select('branch_code, inbound_did')
        .eq('tenant_id', tenant.dbTenantId).eq('id', sourceId).maybeSingle();
      if (error) throw error;
      if (!source || (source.branch_code || 'all') === branch) {
        throw new AiVoiceScopeError(409, 'The loaded settings changed. Reload and try again.');
      }
      if (updates.inbound_did && updates.inbound_did === normalizeVoiceDid(source.inbound_did)) {
        // This form carries the source scope's fields. The DID remains with its original scope.
        updates.inbound_did = null;
      }
    }

    const defaultAgentId = Object.hasOwn(updates, 'default_agent_id') ? updates.default_agent_id : current?.default_agent_id;
    if (defaultAgentId && !await readVoiceAgent(adminClient, tenant.dbTenantId, defaultAgentId, branch)) {
      throw new AiVoiceScopeError(400, 'Select an AI agent available to this workspace and branch.');
    }
    if (updates.inbound_did) await assertVoiceDidAvailable(adminClient, updates.inbound_did, current?.id);

    if (current && Object.keys(updates).length === 0) {
      return NextResponse.json({ success: true, settings: settingsPayload(current, branch) });
    }
    let saveQuery;
    if (current) {
      const update = adminClient.from('ai_settings').update(updates)
        .eq('id', current.id).eq('tenant_id', tenant.dbTenantId);
      saveQuery = current.branch_code == null
        ? update.is('branch_code', null)
        : update.eq('branch_code', current.branch_code);
    } else {
      saveQuery = adminClient.from('ai_settings').insert({
        ...DEFAULT_SETTINGS,
        ...updates,
        tenant_id: tenant.dbTenantId,
        branch_code: branch,
      });
    }
    const saveRes = await saveQuery.select('*').maybeSingle();
    if (saveRes.error?.code === '23505' || (!saveRes.error && !saveRes.data)) {
      throw new AiVoiceScopeError(409, 'The DID or settings scope conflicts with saved settings. Refresh and try again.');
    }
    if (saveRes.error) throw saveRes.error;

    return NextResponse.json({ success: true, settings: settingsPayload(saveRes.data, branch) }, { status: 200 });
  } catch (error) {
    if (error instanceof AuthGuardError) return authErrorResponse(error);
    if (error instanceof AiVoiceScopeError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('AI settings POST error:', error);
    return NextResponse.json({ error: 'Failed to save AI settings' }, { status: 500 });
  }
}
