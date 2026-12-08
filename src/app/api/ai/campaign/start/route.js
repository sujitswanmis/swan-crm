import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { aiReadiness } from '@/lib/aiCallCenter';
import { requireAdminUser, authErrorResponse, AuthGuardError } from '@/lib/serverAuthGuard';
import { resolveAiTenantContext } from '@/lib/aiChatContext';
import { getWorkspaceTelephonyConfig } from '@/utils/telephonyConfig';
import { getRawTenantAiConfig } from '@/lib/aiConfigInternal';
import { logAuditAction } from '@/app/actions/audit';

const AI_CALL_MODULES = ['aicallcenter', 'aiadmin', 'calladmin'];

export async function POST(req) {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: AI_CALL_MODULES, requireWrite: true });

    const body = await req.json().catch(() => null);
    const { campaign_id } = body || {};

    if (!campaign_id) {
      return NextResponse.json({ error: 'Missing campaign_id' }, { status: 400 });
    }

    const adminClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );

    const { data: campaign, error: cErr } = await adminClient
      .from('ai_campaigns')
      .select('*')
      .eq('id', campaign_id)
      .single();
    if (cErr || !campaign) {
      return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });
    }

    const tenant = await resolveAiTenantContext(adminClient, actor.tenantId || actor.company || 'TNT00002');
    if (!actor.isMaster && campaign.tenant_id && campaign.tenant_id !== tenant.dbTenantId) {
      return NextResponse.json({ error: 'Unauthorized campaign scope' }, { status: 403 });
    }

    const [telephony, aiConfig] = await Promise.all([
      getWorkspaceTelephonyConfig(actor.company || '', campaign.tenant_id || tenant.dbTenantId),
      getRawTenantAiConfig(campaign.tenant_id || tenant.dbTenantId).catch(() => null),
    ]);

    const readiness = aiReadiness(process.env, { telephony, aiConfig });
    const isPlivoExternalFlow = campaign.voice_mode === 'plivo_agent';

    if (isPlivoExternalFlow && !readiness.outgoingReady) {
      return NextResponse.json({ error: `Plivo Agent Flow setup incomplete: ${readiness.missing.join(', ')}` }, { status: 503 });
    }
    if (!isPlivoExternalFlow && !readiness.nativeVoiceReady) {
      return NextResponse.json({
        error: `Native AI Voice setup incomplete: ${readiness.nativeMissing.join(', ')}`,
      }, { status: 503 });
    }

    const { error } = await adminClient
      .from('ai_campaigns')
      .update({ status: 'running' })
      .eq('id', campaign_id);
    if (error) throw error;

    await logAuditAction({
      userId: actor.user.id,
      userEmail: actor.user.email,
      action: 'START_AI_CAMPAIGN',
      module: 'aicallcenter',
      details: { campaignId: campaign_id, voiceMode: campaign.voice_mode || 'xml_turn' },
    }).catch(() => {});

    return NextResponse.json({
      success: true,
      voiceMode: campaign.voice_mode || 'xml_turn',
      message: readiness.schedulerReady
        ? 'Campaign active for automatic & manual AI calling'
        : 'Campaign active; use Dial Next Contact or configure CRON_SECRET for background dialing',
    }, { status: 200 });
  } catch (error) {
    if (error instanceof AuthGuardError) return authErrorResponse(error);
    console.error('Start Campaign Error:', error);
    return NextResponse.json({ error: 'Failed to start campaign' }, { status: 500 });
  }
}
