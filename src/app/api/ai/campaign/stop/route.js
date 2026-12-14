import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireAdminUser, authErrorResponse, AuthGuardError } from '@/lib/serverAuthGuard';
import { AiVoiceScopeError, resolveVoiceActorTenant } from '@/lib/aiVoiceTenantScope';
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

    const tenant = await resolveVoiceActorTenant(adminClient, actor, body?.tenantId || body?.company);
    const { data: campaign, error: lookupError } = await adminClient
      .from('ai_campaigns')
      .select('id, tenant_id')
      .eq('id', campaign_id).eq('tenant_id', tenant.dbTenantId)
      .maybeSingle();

    if (lookupError) throw lookupError;
    if (!campaign) {
      return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });
    }

    const { error: updateError } = await adminClient
      .from('ai_campaigns')
      .update({ status: 'stopped' })
      .eq('id', campaign_id).eq('tenant_id', tenant.dbTenantId);

    if (updateError) throw updateError;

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
    if (error instanceof AiVoiceScopeError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Stop Campaign Error:', error);
    return NextResponse.json({ error: 'Failed to stop campaign' }, { status: 500 });
  }
}
