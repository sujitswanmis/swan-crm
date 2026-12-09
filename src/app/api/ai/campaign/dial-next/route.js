import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { dialNextAiContact, dialCampaignBatch, clampCampaignConcurrency } from '@/lib/aiCallCenter';
import { requireAdminUser, authErrorResponse, AuthGuardError } from '@/lib/serverAuthGuard';
import { resolveAiTenantContext } from '@/lib/aiChatContext';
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

    const { data: campaign } = await adminClient
      .from('ai_campaigns')
      .select('id, tenant_id')
      .eq('id', campaign_id)
      .maybeSingle();

    if (!campaign) return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });

    const tenant = await resolveAiTenantContext(adminClient, actor.tenantId || actor.company || 'TNT00002');
    if (!actor.isMaster && campaign.tenant_id && campaign.tenant_id !== tenant.dbTenantId) {
      return NextResponse.json({ error: 'Unauthorized campaign scope' }, { status: 403 });
    }

    const baseUrl = getPlivoWebhookBaseUrl(req).replace(/\/$/, '');
    const requestedBatch = count != null || concurrency != null
      ? clampCampaignConcurrency(count ?? concurrency ?? 1)
      : null;

    const result = requestedBatch && requestedBatch > 1
      ? await dialCampaignBatch(adminClient, campaign_id, { baseUrl, concurrency: requestedBatch })
      : await dialNextAiContact(adminClient, campaign_id, { baseUrl });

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
    console.error('Dial Next Error:', error);
    return NextResponse.json({ error: error.message || 'Failed to trigger next contact dial' }, { status: 500 });
  }
}
