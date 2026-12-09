import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { aiReadiness } from '@/lib/aiCallCenter';
import { requireAdminUser, authErrorResponse, AuthGuardError } from '@/lib/serverAuthGuard';
import { resolveAiTenantContext } from '@/lib/aiChatContext';
import { getWorkspaceTelephonyConfig } from '@/utils/telephonyConfig';
import { getRawTenantAiConfig } from '@/lib/aiConfigInternal';
import { isMissingSchemaError } from '@/lib/aiKnowledgeEngine';
import { VOICE_LANGUAGE_CATALOG, resolveVoiceLanguageMeta } from '@/lib/aiVoiceHelpers';

const AI_CALL_MODULES = ['aicallcenter', 'aiadmin', 'calladmin'];

export async function GET(req) {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: AI_CALL_MODULES });
    const adminClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );
    const { searchParams } = new URL(req.url);
    const tenant = await resolveAiTenantContext(
      adminClient,
      actor.isMaster ? (searchParams.get('tenantId') || searchParams.get('company') || 'TNT00002') : (actor.tenantId || actor.company || 'TNT00002')
    );

    let res = await adminClient.from('ai_settings').select('*').eq('tenant_id', tenant.dbTenantId).limit(1).maybeSingle();
    if (res.error && isMissingSchemaError(res.error)) {
      res = await adminClient.from('ai_settings').select('*').limit(1).maybeSingle();
    }
    let settings = res.data;
    if (!settings) {
      res = await adminClient.from('ai_settings').select('*').limit(1).maybeSingle();
      settings = res.data;
    }

    if (!settings) {
      let ins = await adminClient.from('ai_settings').insert({
        is_incoming_ai_enabled: false,
        tenant_id: tenant.dbTenantId,
      }).select('*').maybeSingle();
      if (ins.error && isMissingSchemaError(ins.error)) {
        ins = await adminClient.from('ai_settings').insert({ is_incoming_ai_enabled: false }).select('*').maybeSingle();
      }
      settings = ins.data || { is_incoming_ai_enabled: false };
    }

    const [tel, aiCfg] = await Promise.all([
      getWorkspaceTelephonyConfig(tenant.companyName, tenant.dbTenantId),
      getRawTenantAiConfig(tenant.tenantCode || tenant.dbTenantId),
    ]);

    return NextResponse.json({
      settings,
      readiness: aiReadiness(process.env, { telephony: tel, aiConfig: aiCfg }),
    }, { status: 200 });
  } catch (error) {
    if (error instanceof AuthGuardError) return authErrorResponse(error);
    console.error('AI settings GET error:', error);
    return NextResponse.json({ error: 'Failed to load AI settings' }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: AI_CALL_MODULES });
    const submitted = await req.json().catch(() => null);
    if (!submitted || typeof submitted !== 'object') {
      return NextResponse.json({ error: 'Invalid settings payload' }, { status: 400 });
    }

    const adminClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );
    const tenant = await resolveAiTenantContext(
      adminClient,
      actor.isMaster ? (submitted.tenantId || submitted.company || 'TNT00002') : (actor.tenantId || actor.company || 'TNT00002')
    );

    const requestedLang = String(submitted.default_language || '').trim();
    const resolvedLanguage = requestedLang
      ? resolveVoiceLanguageMeta(requestedLang).id
      : 'Hindi';
    const baseUpdates = {
      is_incoming_ai_enabled: submitted.is_incoming_ai_enabled === true,
      incoming_agent_prompt: String(submitted.incoming_agent_prompt || '').slice(0, 12000),
      default_language: VOICE_LANGUAGE_CATALOG.some((item) => item.id === resolvedLanguage) ? resolvedLanguage : 'Hindi',
      human_transfer_number: submitted.human_transfer_number || null,
    };
    if (baseUpdates.human_transfer_number && !/^\+?[1-9]\d{9,14}$/.test(baseUpdates.human_transfer_number)) {
      return NextResponse.json({ error: 'Enter a valid transfer number' }, { status: 400 });
    }

    const fullUpdates = {
      ...baseUpdates,
      tenant_id: tenant.dbTenantId,
      branch_code: String(submitted.branch_code || 'all').trim() || 'all',
      inbound_did: submitted.inbound_did ? String(submitted.inbound_did).trim() : null,
      default_agent_id: submitted.default_agent_id || null,
      voice_mode: ['stream_ws', 'xml_turn', 'plivo_agent'].includes(submitted.voice_mode) ? submitted.voice_mode : 'xml_turn',
    };

    let existingRes = await adminClient.from('ai_settings').select('id').eq('tenant_id', tenant.dbTenantId).limit(1).maybeSingle();
    if (existingRes.error && isMissingSchemaError(existingRes.error)) {
      existingRes = await adminClient.from('ai_settings').select('id').limit(1).maybeSingle();
    } else if (!existingRes.data) {
      existingRes = await adminClient.from('ai_settings').select('id').limit(1).maybeSingle();
    }

    const existingId = existingRes.data?.id;
    let saveRes = existingId
      ? await adminClient.from('ai_settings').update(fullUpdates).eq('id', existingId)
      : await adminClient.from('ai_settings').insert(fullUpdates);

    if (saveRes.error && isMissingSchemaError(saveRes.error)) {
      saveRes = existingId
        ? await adminClient.from('ai_settings').update(baseUpdates).eq('id', existingId)
        : await adminClient.from('ai_settings').insert(baseUpdates);
    }
    if (saveRes.error) throw saveRes.error;

    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error) {
    if (error instanceof AuthGuardError) return authErrorResponse(error);
    console.error('AI settings POST error:', error);
    return NextResponse.json({ error: 'Failed to save AI settings' }, { status: 500 });
  }
}
