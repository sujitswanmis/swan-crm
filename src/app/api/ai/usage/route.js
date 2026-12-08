import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireAdminUser, authErrorResponse, AuthGuardError } from '@/lib/serverAuthGuard';
import { resolveAiTenantContext } from '@/lib/aiChatContext';
import { isMissingSchemaError } from '@/lib/aiKnowledgeEngine';

const AI_CALL_MODULES = ['aicallcenter', 'aiadmin', 'calladmin'];

export async function GET(req) {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: AI_CALL_MODULES });
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );
    const { searchParams } = new URL(req.url);
    const tenant = await resolveAiTenantContext(
      supabase,
      actor.isMaster ? (searchParams.get('tenantId') || searchParams.get('company') || 'TNT00002') : (actor.tenantId || actor.company || 'TNT00002')
    );

    const { data: rows, error } = await supabase
      .from('ai_voice_usage_logs')
      .select('*')
      .eq('tenant_id', tenant.dbTenantId)
      .order('created_at', { ascending: false })
      .limit(500);

    if (error) {
      if (isMissingSchemaError(error)) {
        return NextResponse.json({
          summary: { totalCalls: 0, totalTokens: 0, totalSttSeconds: 0, totalTtsChars: 0, totalPlivoSeconds: 0, estimatedCostUsd: 0 },
          logs: [],
          migrationPending: true,
        });
      }
      throw error;
    }

    const list = rows || [];
    const summary = list.reduce(
      (acc, r) => ({
        totalCalls: acc.totalCalls + 1,
        totalTokens: acc.totalTokens + (Number(r.llm_tokens) || 0),
        totalSttSeconds: acc.totalSttSeconds + (Number(r.stt_seconds) || 0),
        totalTtsChars: acc.totalTtsChars + (Number(r.tts_chars) || 0),
        totalPlivoSeconds: acc.totalPlivoSeconds + (Number(r.plivo_seconds) || 0),
        estimatedCostUsd: Number((acc.estimatedCostUsd + (Number(r.estimated_cost_usd) || 0)).toFixed(4)),
      }),
      { totalCalls: 0, totalTokens: 0, totalSttSeconds: 0, totalTtsChars: 0, totalPlivoSeconds: 0, estimatedCostUsd: 0 }
    );

    return NextResponse.json({ summary, logs: list.slice(0, 100), migrationPending: false });
  } catch (error) {
    if (error instanceof AuthGuardError) return authErrorResponse(error);
    return NextResponse.json({ error: 'Failed to load usage metrics' }, { status: 500 });
  }
}
