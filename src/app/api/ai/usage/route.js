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

    const sliced = list.slice(0, 100);
    const callLogIds = [...new Set(sliced.map((r) => r.call_log_id).filter(Boolean))];
    const callUuidMap = new Map();
    if (callLogIds.length > 0) {
      const { data: callRows } = await supabase
        .from('ai_call_logs')
        .select('id, plivo_call_uuid, plivo_request_uuid, call_direction, caller_number, receiver_number')
        .in('id', callLogIds);
      for (const c of callRows || []) {
        callUuidMap.set(String(c.id), c);
      }
    }

    const enrichedLogs = sliced.map((r) => {
      const linked = r.call_log_id ? callUuidMap.get(String(r.call_log_id)) : null;
      return {
        ...r,
        plivo_call_uuid: linked?.plivo_call_uuid || linked?.plivo_request_uuid || null,
        call_direction: linked?.call_direction || null,
        customer_number: linked ? (linked.call_direction === 'incoming' ? linked.caller_number : linked.receiver_number) : null,
      };
    });

    return NextResponse.json({ summary, logs: enrichedLogs, migrationPending: false });
  } catch (error) {
    if (error instanceof AuthGuardError) return authErrorResponse(error);
    return NextResponse.json({ error: 'Failed to load usage metrics' }, { status: 500 });
  }
}
