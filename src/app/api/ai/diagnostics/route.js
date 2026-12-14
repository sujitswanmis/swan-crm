import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireAdminUser, authErrorResponse, AuthGuardError } from '@/lib/serverAuthGuard';
import { AiVoiceScopeError, resolveVoiceActorTenant } from '@/lib/aiVoiceTenantScope';
import { getRawTenantAiConfig, evaluateIndiaRegionCompliance } from '@/lib/aiConfigInternal';
import { getWorkspaceTelephonyConfig } from '@/utils/telephonyConfig';
import { aiReadiness } from '@/lib/aiCallCenter';
import { fetchAuthorizedDocumentsMeta, isMissingSchemaError } from '@/lib/aiKnowledgeEngine';

const AI_CALL_MODULES = ['aicallcenter', 'aiadmin', 'calladmin'];

export async function GET(req) {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: AI_CALL_MODULES });
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );
    const { searchParams } = new URL(req.url);
    const tenant = await resolveVoiceActorTenant(supabase, actor, searchParams.get('tenantId') || searchParams.get('company'));

    const [aiConfig, tel] = await Promise.all([
      getRawTenantAiConfig(tenant.tenantCode || tenant.dbTenantId),
      getWorkspaceTelephonyConfig(tenant.companyName, tenant.dbTenantId),
    ]);

    const indiaReport = evaluateIndiaRegionCompliance(aiConfig);
    const readiness = aiReadiness(process.env, { telephony: tel, aiConfig });

    let migration69Applied = true;
    const probe = await supabase.from('ai_agents').select('id').eq('tenant_id', tenant.dbTenantId).limit(1);
    if (probe.error && isMissingSchemaError(probe.error)) {
      migration69Applied = false;
    }

    let voiceApprovedDocsCount = 0;
    let totalTenantDocsCount = 0;
    try {
      const chatDocs = await fetchAuthorizedDocumentsMeta(supabase, {
        tenant,
        branch: 'all',
        channel: 'ai_assistant_chat',
      });
      const voiceDocs = await fetchAuthorizedDocumentsMeta(supabase, {
        tenant,
        branch: 'all',
        channel: 'ai_incoming_calls',
      });
      totalTenantDocsCount = chatDocs.length;
      voiceApprovedDocsCount = voiceDocs.length;
    } catch (_) {}

    const vercelRegion = req.headers.get('x-vercel-id') || 'local';

    return NextResponse.json({
      readiness,
      telephony: {
        mode: tel.mode,
        fromNumber: tel.fromNumber,
        configured: Boolean(tel.authId && tel.authToken && tel.fromNumber),
      },
      knowledge: {
        totalTenantDocsCount,
        voiceApprovedDocsCount,
      },
      indiaRegion: indiaReport,
      migration69Applied,
      runtime: {
        vercelId: vercelRegion,
        preferredVoiceRegion: 'bom1',
        websocketSupport: true,
        maxStreamSeconds: 800,
      },
    });
  } catch (error) {
    if (error instanceof AuthGuardError) return authErrorResponse(error);
    if (error instanceof AiVoiceScopeError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: 'Diagnostics failed' }, { status: 500 });
  }
}
