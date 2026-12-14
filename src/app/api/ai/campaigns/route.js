import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireAdminUser, authErrorResponse, AuthGuardError } from '@/lib/serverAuthGuard';
import { AiVoiceScopeError, resolveVoiceActorTenant } from '@/lib/aiVoiceTenantScope';
import { isMissingSchemaError } from '@/lib/aiKnowledgeEngine';

const AI_CALL_MODULES = ['aicallcenter', 'aiadmin', 'calladmin'];

export async function GET(req) {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: AI_CALL_MODULES });

    const adminClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );

    const { searchParams } = new URL(req.url);
    const tenant = await resolveVoiceActorTenant(
      adminClient,
      actor,
      searchParams.get('tenantId') || searchParams.get('company')
    );

    const { data: campaigns, error } = await adminClient
      .from('ai_campaigns')
      .select('*')
      .eq('tenant_id', tenant.dbTenantId)
      .order('created_at', { ascending: false });

    if (error) throw error;

    // Attach agent summary if agents table is present
    const agentMap = new Map();
    const agentIds = [...new Set((campaigns || []).map((c) => c.agent_id).filter(Boolean))];
    if (agentIds.length > 0) {
      const agRes = await adminClient
        .from('ai_agents')
        .select('id, name, voice_mode, knowledge_mode, tts_provider, stt_provider')
        .eq('tenant_id', tenant.dbTenantId)
        .in('id', agentIds);
      if (!agRes.error && Array.isArray(agRes.data)) {
        for (const a of agRes.data) agentMap.set(a.id, a);
      } else if (agRes.error && !isMissingSchemaError(agRes.error)) {
        console.warn('Campaign agent lookup warning:', agRes.error.message);
      }
    }

    const enriched = (campaigns || []).map((c) => ({
      ...c,
      agent: c.agent_id ? agentMap.get(c.agent_id) || null : null,
    }));

    return NextResponse.json({ campaigns: enriched }, { status: 200 });
  } catch (error) {
    if (error instanceof AuthGuardError) return authErrorResponse(error);
    if (error instanceof AiVoiceScopeError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Fetch Campaigns Error:', error);
    return NextResponse.json({ error: 'Failed to load campaigns' }, { status: 500 });
  }
}
