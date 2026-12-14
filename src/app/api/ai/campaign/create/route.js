import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireAdminUser, authErrorResponse, AuthGuardError } from '@/lib/serverAuthGuard';
import { AiVoiceScopeError, readVoiceAgent, resolveVoiceActorTenant, validateVoiceBranch } from '@/lib/aiVoiceTenantScope';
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
      branch_code = null,
      tenantId = null,
    } = body || {};

    if (!campaign_name || (!script && !agent_id)) {
      return NextResponse.json({ error: 'Campaign name and either script or AI Agent are required' }, { status: 400 });
    }

    const adminClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );

    const tenant = await resolveVoiceActorTenant(adminClient, actor, tenantId || body?.company);
    const agent = agent_id ? await readVoiceAgent(adminClient, tenant.dbTenantId, agent_id) : null;
    const branchCode = await validateVoiceBranch(adminClient, tenant, branch_code || agent?.branch_code);

    let effectiveScript = String(script || '').trim();
    let effectiveLang = language || 'Hindi';
    const safeVoiceMode = ALLOWED_VOICE_MODES.includes(voice_mode) ? voice_mode : 'xml_turn';

    if (agent_id) {
      const agentBranch = agent ? await validateVoiceBranch(adminClient, tenant, agent.branch_code) : null;
      if (!agent || (agentBranch !== 'all' && agentBranch !== branchCode)) {
        return NextResponse.json({ error: 'Selected AI Agent is unavailable for this workspace and branch' }, { status: 403 });
      }
      if (!effectiveScript) effectiveScript = agent.greeting_message || agent.system_prompt || `Hello! Calling from ${agent.name}.`;
      if (!language && agent.language) effectiveLang = agent.language;
    }

    const baseRow = {
      campaign_name: String(campaign_name).trim().slice(0, 200),
      language: effectiveLang,
      script: effectiveScript.slice(0, 12000),
      created_by: actor.user.id,
      tenant_id: tenant.dbTenantId,
      branch_code: branchCode,
      agent_id: agent_id || null,
      voice_mode: safeVoiceMode,
    };

    let res = await adminClient
      .from('ai_campaigns')
      .insert({
        ...baseRow,
        max_concurrent_calls: clampCampaignConcurrency(max_concurrent_calls),
      })
      .select()
      .single();

    if (res.error && isMissingSchemaError(res.error) && /max_concurrent_calls/i.test(res.error.message || '')) {
      res = await adminClient
        .from('ai_campaigns')
        .insert(baseRow)
        .select()
        .single();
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
    if (error instanceof AiVoiceScopeError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Create Campaign Error:', error);
    return NextResponse.json({ error: 'Failed to create campaign' }, { status: 500 });
  }
}
