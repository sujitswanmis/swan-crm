import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireAdminUser, authErrorResponse, AuthGuardError } from '@/lib/serverAuthGuard';
import { resolveAiTenantContext } from '@/lib/aiChatContext';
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

    const { data: campaign } = await adminClient
      .from('ai_campaigns')
      .select('id, tenant_id')
      .eq('id', campaign_id)
      .maybeSingle();

    if (!campaign) {
      return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });
    }

    const tenant = await resolveAiTenantContext(adminClient, actor.tenantId || actor.company || 'TNT00002');
    if (!actor.isMaster && campaign.tenant_id && campaign.tenant_id !== tenant.dbTenantId) {
      return NextResponse.json({ error: 'Unauthorized campaign scope' }, { status: 403 });
    }

    await adminClient
      .from('ai_campaigns')
      .update({ status: 'stopped' })
      .eq('id', campaign_id);

    await logAuditAction({
      userId: actor.user.id,
      userEmail: actor.user.email,
      action: 'STOP_AI_CAMPAIGN',
      module: 'aicallcenter',
      details: { campaignId: campaign_id },
    }).catch(() => {});

    return NextResponse.json({ success: true, message: 'Campaign stopped' }, { status: 200 });
  } catch (error) {
    if (error instanceof AuthGuardError) return authErrorResponse(error);
    console.error('Stop Campaign Error:', error);
    return NextResponse.json({ error: 'Failed to stop campaign' }, { status: 500 });
  }
}
