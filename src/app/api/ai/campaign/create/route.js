import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireAdminUser, authErrorResponse, AuthGuardError } from '@/lib/serverAuthGuard';
import { resolveAiTenantContext } from '@/lib/aiChatContext';
import { logAuditAction } from '@/app/actions/audit';
import { isMissingSchemaError } from '@/lib/aiKnowledgeEngine';
import { clampCampaignConcurrency } from '@/lib/aiCallCenter';

const AI_CALL_MODULES = ['aicallcenter', 'aiadmin', 'calladmin'];
const ALLOWED_VOICE_MODES = ['xml_turn', 'stream_ws', 'plivo_agent'];

export async function POST(req) {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: AI_CALL_MODULES, requireWrite: true });

    const body = await req.json().catch(() => null);
    const {
      campaign_name,
      language,
      script,
      agent_id = null,
      voice_mode = 'xml_turn',
      max_concurrent_calls = 1,
      branch_code = 'all',
      tenantId = null,
    } = body || {};

    if (!campaign_name || (!script && !agent_id)) {
      return NextResponse.json({ error: 'Campaign name and either script or AI Agent are required' }, { status: 400 });
    }

    const adminClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );

    const tenant = await resolveAiTenantContext(
      adminClient,
      actor.isMaster ? (tenantId || actor.tenantId || 'TNT00002') : (actor.tenantId || actor.company || 'TNT00002')
    );

    let effectiveScript = String(script || '').trim();
    let effectiveLang = language || 'Hindi';
    const safeVoiceMode = ALLOWED_VOICE_MODES.includes(voice_mode) ? voice_mode : 'xml_turn';

    if (agent_id) {
      const agRes = await adminClient.from('ai_agents').select('*').eq('id', agent_id).maybeSingle();
      if (agRes.data) {
        if (!actor.isMaster && agRes.data.tenant_id && agRes.data.tenant_id !== tenant.dbTenantId) {
          return NextResponse.json({ error: 'Selected AI Agent belongs to another organization' }, { status: 403 });
        }
        if (!effectiveScript) {
          effectiveScript = agRes.data.greeting_message || agRes.data.system_prompt || `Hello! Calling from ${agRes.data.name}.`;
        }
        if (!language && agRes.data.language) effectiveLang = agRes.data.language;
      }
    }

    const baseRow = {
      campaign_name: String(campaign_name).trim().slice(0, 200),
      language: effectiveLang,
      script: effectiveScript.slice(0, 12000),
      created_by: actor.user.id,
    };

    let res = await adminClient
      .from('ai_campaigns')
      .insert({
        ...baseRow,
        tenant_id: tenant.dbTenantId,
        branch_code: branch_code || 'all',
        agent_id: agent_id || null,
        voice_mode: safeVoiceMode,
        max_concurrent_calls: clampCampaignConcurrency(max_concurrent_calls),
      })
      .select()
      .single();

    if (res.error && isMissingSchemaError(res.error)) {
      res = await adminClient
        .from('ai_campaigns')
        .insert({
          ...baseRow,
          tenant_id: tenant.dbTenantId,
          branch_code: branch_code || 'all',
          agent_id: agent_id || null,
          voice_mode: safeVoiceMode,
        })
        .select()
        .single();
      if (res.error && isMissingSchemaError(res.error)) {
        res = await adminClient
          .from('ai_campaigns')
          .insert(baseRow)
          .select()
          .single();
      }
    }

    if (res.error) throw res.error;

    await logAuditAction({
      userId: actor.user.id,
      userEmail: actor.user.email,
      action: 'CREATE_AI_CAMPAIGN',
      module: 'aicallcenter',
      details: { campaignId: res.data?.id, name: res.data?.campaign_name, agentId: agent_id, voiceMode: safeVoiceMode },
    }).catch(() => {});

    return NextResponse.json({ success: true, campaign: res.data }, { status: 200 });
  } catch (error) {
    if (error instanceof AuthGuardError) return authErrorResponse(error);
    console.error('Create Campaign Error:', error);
    return NextResponse.json({ error: 'Failed to create campaign' }, { status: 500 });
  }
}
