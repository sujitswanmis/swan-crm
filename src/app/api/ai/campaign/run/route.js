import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { aiReadiness, dialNextAiContact } from '@/lib/aiCallCenter';
import { getPlivoWebhookBaseUrl } from '@/app/api/plivo/utils';
import { getWorkspaceTelephonyConfig } from '@/utils/telephonyConfig';
import { getRawTenantAiConfig } from '@/lib/aiConfigInternal';
import { resolveVoiceTenant } from '@/lib/aiVoiceTenantScope';

export async function GET(request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const adminClient = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
    const baseUrl = getPlivoWebhookBaseUrl(request).replace(/\/$/, '');
    const { data: campaigns, error } = await adminClient.from('ai_campaigns')
      .select('id, tenant_id, voice_mode').eq('status', 'running').not('tenant_id', 'is', null)
      .order('created_at', { ascending: true }).limit(5);
    if (error) throw error;

    const results = [];
    // One contact per campaign per invocation caps usage and avoids a blocking worker.
    for (const campaign of campaigns || []) {
      try {
        const tenant = await resolveVoiceTenant(adminClient, campaign.tenant_id);
        const [telephony, aiConfig] = await Promise.all([
          getWorkspaceTelephonyConfig(tenant.companyName, tenant.dbTenantId).catch(() => null),
          getRawTenantAiConfig(tenant.tenantCode || tenant.dbTenantId).catch(() => null),
        ]);
        const readiness = aiReadiness(process.env, { telephony, aiConfig });
        const ready = campaign.voice_mode === 'plivo_agent' ? readiness.outgoingReady : readiness.nativeVoiceReady;
        if (!ready) {
          results.push({ campaign_id: campaign.id, skipped: true, reason: 'Voice/Plivo setup incomplete' });
          continue;
        }
        const result = await dialNextAiContact(adminClient, campaign.id, { baseUrl, tenantId: tenant.dbTenantId });
        results.push({ campaign_id: campaign.id, ...result });
      } catch (cause) {
        results.push({ campaign_id: campaign.id, error: cause.message });
      }
    }
    return NextResponse.json({ results });
  } catch (error) {
    console.error('AI campaign scheduler:', error);
    return NextResponse.json({ error: 'Scheduler failed' }, { status: 500 });
  }
}
