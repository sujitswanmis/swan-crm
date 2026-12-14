import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { aiReadiness, dialCampaignBatch, clampCampaignConcurrency } from '@/lib/aiCallCenter';
import { requireAdminUser, authErrorResponse, AuthGuardError } from '@/lib/serverAuthGuard';
import { AiVoiceScopeError, resolveVoiceActorTenant } from '@/lib/aiVoiceTenantScope';
import { getWorkspaceTelephonyConfig } from '@/utils/telephonyConfig';
import { getRawTenantAiConfig } from '@/lib/aiConfigInternal';
import { getPlivoWebhookBaseUrl } from '@/app/api/plivo/utils';
import { logAuditAction } from '@/app/actions/audit';

const AI_CALL_MODULES = ['aicallcenter', 'aiadmin', 'calladmin'];

export async function POST(req) {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: AI_CALL_MODULES, requireWrite: true });

    const body = await req.json().catch(() => null);
    const { campaign_id, concurrency = null, auto_dial = true } = body || {};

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
      .select('*')
      .eq('id', campaign_id).eq('tenant_id', tenant.dbTenantId)
      .maybeSingle();
    if (lookupError) throw lookupError;
    if (!campaign) {
      return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });
    }

    const [telephony, aiConfig] = await Promise.all([
      getWorkspaceTelephonyConfig(tenant.companyName, tenant.dbTenantId),
      getRawTenantAiConfig(tenant.tenantCode || tenant.dbTenantId).catch(() => null),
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

    const targetConcurrency = clampCampaignConcurrency(concurrency ?? campaign.max_concurrent_calls ?? 1);
    let { error } = await adminClient
      .from('ai_campaigns')
      .update({
        status: 'running',
        ...(concurrency != null ? { max_concurrent_calls: targetConcurrency } : {}),
      })
      .eq('id', campaign_id).eq('tenant_id', tenant.dbTenantId);
    if (error && /max_concurrent_calls/i.test(error.message || '')) {
      const retry = await adminClient
        .from('ai_campaigns')
        .update({ status: 'running' })
        .eq('id', campaign_id).eq('tenant_id', tenant.dbTenantId);
      error = retry.error;
    }
    if (error) throw error;

    const baseUrl = getPlivoWebhookBaseUrl(req).replace(/\/$/, '');
    const batchResult = auto_dial !== false
      ? await dialCampaignBatch(adminClient, campaign_id, { baseUrl, concurrency: targetConcurrency, tenantId: tenant.dbTenantId }).catch((e) => ({ dialed: 0, error: e.message }))
      : { dialed: 0, message: 'Auto-dial skipped' };

    await logAuditAction({
      userId: actor.user.id,
      userEmail: actor.user.email,
      action: 'START_AI_CAMPAIGN',
      module: 'aicallcenter',
      details: { campaignId: campaign_id, voiceMode: campaign.voice_mode || 'xml_turn', concurrency: targetConcurrency, dialed: batchResult.dialed || 0 },
    }).catch(() => {});

    return NextResponse.json({
      success: true,
      voiceMode: campaign.voice_mode || 'xml_turn',
      concurrency: targetConcurrency,
      dialed: batchResult.dialed || 0,
      message: batchResult.dialed > 0
        ? `Campaign started! ${batchResult.dialed} parallel call(s) dialed right now (limit: ${targetConcurrency} simultaneous, auto-chaining active).`
        : (batchResult.message || 'Campaign active for automatic & manual AI calling'),
    }, { status: 200 });
  } catch (error) {
    if (error instanceof AuthGuardError) return authErrorResponse(error);
    if (error instanceof AiVoiceScopeError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Start Campaign Error:', error);
    return NextResponse.json({ error: 'Failed to start campaign' }, { status: 500 });
  }
}
