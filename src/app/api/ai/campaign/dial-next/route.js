import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { dialNextAiContact, dialCampaignBatch, clampCampaignConcurrency } from '@/lib/aiCallCenter';
import { requireAdminUser, authErrorResponse, AuthGuardError } from '@/lib/serverAuthGuard';
import { AiVoiceScopeError, resolveVoiceActorTenant } from '@/lib/aiVoiceTenantScope';
import { getPlivoWebhookBaseUrl } from '@/app/api/plivo/utils';
import { logAuditAction } from '@/app/actions/audit';

const AI_CALL_MODULES = ['aicallcenter', 'aiadmin', 'calladmin'];

export async function POST(req) {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: AI_CALL_MODULES, requireWrite: true });

    const body = await req.json().catch(() => null);
    const { campaign_id, count = null, concurrency = null } = body || {};
    if (!campaign_id) return NextResponse.json({ error: 'Missing campaign_id' }, { status: 400 });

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
    if (!campaign) return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });

    const baseUrl = getPlivoWebhookBaseUrl(req).replace(/\/$/, '');
    const requestedBatch = count != null || concurrency != null
      ? clampCampaignConcurrency(count ?? concurrency ?? 1)
      : null;

    const result = requestedBatch && requestedBatch > 1
      ? await dialCampaignBatch(adminClient, campaign_id, { baseUrl, concurrency: requestedBatch, tenantId: tenant.dbTenantId })
      : await dialNextAiContact(adminClient, campaign_id, { baseUrl, tenantId: tenant.dbTenantId });

    await logAuditAction({
      userId: actor.user.id,
      userEmail: actor.user.email,
      action: 'DIAL_NEXT_AI_CONTACT',
      module: 'aicallcenter',
      details: { campaignId: campaign_id, ...result },
    }).catch(() => {});

    return NextResponse.json({ success: true, ...result }, { status: 200 });
  } catch (error) {
    if (error instanceof AuthGuardError) return authErrorResponse(error);
    if (error instanceof AiVoiceScopeError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Dial Next Error:', error);
    return NextResponse.json({ error: error.message || 'Failed to trigger next contact dial' }, { status: 500 });
  }
}
