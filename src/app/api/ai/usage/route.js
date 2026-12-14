import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireAdminUser, authErrorResponse, AuthGuardError } from '@/lib/serverAuthGuard';
import { AiVoiceScopeError, resolveVoiceActorTenant } from '@/lib/aiVoiceTenantScope';
import { isMissingSchemaError } from '@/lib/aiKnowledgeEngine';
import { calculateVoiceTurnCostParts, normalizeVoiceCostBreakdown } from '@/lib/aiVoiceHelpers';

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

    const [usageRes, callsRes] = await Promise.all([
      supabase
        .from('ai_voice_usage_logs')
        .select('*')
        .eq('tenant_id', tenant.dbTenantId)
        .order('created_at', { ascending: false })
        .limit(500),
      supabase
        .from('ai_call_logs')
        .select('id, tenant_id, agent_id, plivo_call_uuid, plivo_request_uuid, call_direction, caller_number, receiver_number, call_status, call_result, duration_seconds, voice_mode, stt_provider, tts_provider, estimated_cost_usd, raw_payload, transcript, created_at')
        .eq('tenant_id', tenant.dbTenantId)
        .order('created_at', { ascending: false })
        .limit(250),
    ]);

    if (usageRes.error) {
      if (isMissingSchemaError(usageRes.error)) {
        return NextResponse.json({
          summary: {
            totalCalls: 0,
            totalTurns: 0,
            totalTokens: 0,
            totalSttSeconds: 0,
            totalTtsChars: 0,
            totalPlivoSeconds: 0,
            llmCostUsd: 0,
            ttsCostUsd: 0,
            plivoCostUsd: 0,
            estimatedCostUsd: 0,
          },
          callSummaries: [],
          logs: [],
          migrationPending: true,
        });
      }
      throw usageRes.error;
    }

    if (callsRes.error) throw callsRes.error;
    const scopedCalls = callsRes.data || [];
    const rawUsageRows = usageRes.data || [];

    const callMap = new Map();
    for (const c of scopedCalls) {
      callMap.set(String(c.id), c);
    }

    // Backfill metadata for usage rows pointing to calls outside the top 250 window
    const missingCallIds = [...new Set(rawUsageRows.map((r) => r.call_log_id).filter((id) => id && !callMap.has(String(id))))];
    if (missingCallIds.length > 0) {
      const { data: extraCalls, error: relatedError } = await supabase
        .from('ai_call_logs')
        .select('id, tenant_id, agent_id, plivo_call_uuid, plivo_request_uuid, call_direction, caller_number, receiver_number, call_status, call_result, duration_seconds, voice_mode, stt_provider, tts_provider, estimated_cost_usd, raw_payload, transcript, created_at')
        .eq('tenant_id', tenant.dbTenantId)
        .in('id', missingCallIds);
      if (relatedError) throw relatedError;
      for (const c of extraCalls || []) {
        callMap.set(String(c.id), c);
      }
    }
    const usageRows = rawUsageRows.filter((row) => !row.call_log_id || callMap.has(String(row.call_log_id)));

    // Resolve AI agent display names
    const agentIds = [
      ...new Set(
        [
          ...usageRows.map((r) => r.agent_id),
          ...Array.from(callMap.values()).map((c) => c.agent_id),
        ]
          .filter(Boolean)
          .map(String)
      ),
    ];
    const agentMap = new Map();
    if (agentIds.length > 0) {
      const { data: agents, error: agentsError } = await supabase.from('ai_agents').select('id, name')
        .eq('tenant_id', tenant.dbTenantId).in('id', agentIds);
      if (agentsError && !isMissingSchemaError(agentsError)) throw agentsError;
      for (const a of agents || []) {
        agentMap.set(String(a.id), a.name || '');
      }
    }

    // Group usage rows by call_log_id
    const usageByCallId = new Map();
    for (const r of usageRows) {
      const k = r.call_log_id ? String(r.call_log_id) : `turn-${r.id}`;
      if (!usageByCallId.has(k)) usageByCallId.set(k, []);
      usageByCallId.get(k).push(r);
    }

    // Build unified Per-Call Summaries combining all calls & usage rows (covers stream_ws calls too!)
    const seenCallKeys = new Set();
    const callSummaries = [];

    const buildSummaryRow = (callKey, callRow, rowsForCall) => {
      const bd = normalizeVoiceCostBreakdown({ callRow: callRow || {}, usageRows: rowsForCall });
      const rawBd = callRow?.raw_payload?.cost_breakdown || null;
      const firstRow = rowsForCall[0] || {};
      const resolvedAgentId = callRow?.agent_id || firstRow.agent_id || null;
      const sumTokens = rowsForCall.reduce((s, r) => s + (Number(r.llm_tokens) || 0), 0);
      const sumStt = rowsForCall.reduce((s, r) => s + (Number(r.stt_seconds) || 0), 0);
      const sumChars = rowsForCall.reduce((s, r) => s + (Number(r.tts_chars) || 0), 0);
      const maxPlivoRowSec = rowsForCall.reduce((m, r) => Math.max(m, Number(r.plivo_seconds) || 0), 0);
      const durationSec = Math.max(Number(callRow?.duration_seconds) || 0, maxPlivoRowSec);
      const transcriptTurns = callRow?.transcript
        ? String(callRow.transcript).split('\n').filter((l) => /^Caller:/i.test(l.trim())).length
        : 0;
      const turnCount = rowsForCall.length > 0 ? rowsForCall.length : Math.max(transcriptTurns, durationSec > 0 ? 1 : 0);
      const customerNumber = callRow
        ? (callRow.call_direction === 'incoming' ? callRow.caller_number : callRow.receiver_number)
        : null;

      return {
        id: callKey,
        call_log_id: callRow?.id || firstRow.call_log_id || null,
        created_at: callRow?.created_at || firstRow.created_at,
        plivo_call_uuid: callRow?.plivo_call_uuid || callRow?.plivo_request_uuid || callRow?.id || firstRow.call_log_id || null,
        call_direction: callRow?.call_direction || null,
        customer_number: customerNumber || null,
        call_result: callRow?.call_result || null,
        call_status: callRow?.call_status || null,
        agent_id: resolvedAgentId,
        agent_name: resolvedAgentId ? (agentMap.get(String(resolvedAgentId)) || null) : null,
        voice_mode: callRow?.voice_mode || (firstRow.stt_provider === 'openai_realtime' ? 'stream_ws' : 'xml_turn'),
        llm_provider: firstRow.llm_provider || 'openai',
        llm_model: firstRow.llm_model || rawBd?.model || (callRow?.voice_mode === 'stream_ws' ? 'gpt-realtime-mini' : 'gpt-4o-mini'),
        stt_provider: firstRow.stt_provider || callRow?.stt_provider || (callRow?.voice_mode === 'stream_ws' ? 'openai_realtime' : 'plivo_speech'),
        tts_provider: firstRow.tts_provider || callRow?.tts_provider || 'plivo_koyal',
        llm_tokens: sumTokens || Number(rawBd?.total_tokens || (Number(rawBd?.input_tokens || 0) + Number(rawBd?.output_tokens || 0))) || 0,
        stt_seconds: sumStt || (callRow?.voice_mode === 'stream_ws' ? durationSec : 0),
        tts_chars: sumChars || Number(rawBd?.tts_chars || 0) || 0,
        plivo_seconds: durationSec,
        turn_count: turnCount,
        cost_breakdown: bd,
        estimated_cost_usd: bd.totalUsd,
      };
    };

    for (const c of scopedCalls) {
      const k = String(c.id);
      const rowsForCall = usageByCallId.get(k) || [];
      const hasAnyActivity = rowsForCall.length > 0 || (Number(c.duration_seconds) || 0) > 0 || (Number(c.estimated_cost_usd) || 0) > 0;
      if (!hasAnyActivity) continue;
      seenCallKeys.add(k);
      callSummaries.push(buildSummaryRow(k, c, rowsForCall));
    }

    for (const [k, rowsForCall] of usageByCallId.entries()) {
      if (seenCallKeys.has(k)) continue;
      const callRow = rowsForCall[0]?.call_log_id ? callMap.get(String(rowsForCall[0].call_log_id)) : null;
      seenCallKeys.add(k);
      callSummaries.push(buildSummaryRow(k, callRow, rowsForCall));
    }

    callSummaries.sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());

    // Build detailed per-turn log rows (plus synthesized session entries for legacy stream_ws calls without turn rows)
    const enrichedTurnLogs = usageRows.map((r) => {
      const linked = r.call_log_id ? callMap.get(String(r.call_log_id)) : null;
      const resolvedAgentId = r.agent_id || linked?.agent_id || null;
      const parts = calculateVoiceTurnCostParts({
        llmTokens: r.llm_tokens,
        ttsChars: r.tts_chars,
        llmModel: r.llm_model,
        ttsProvider: r.tts_provider,
      });
      return {
        ...r,
        plivo_call_uuid: linked?.plivo_call_uuid || linked?.plivo_request_uuid || r.call_log_id || r.id,
        call_direction: linked?.call_direction || null,
        customer_number: linked ? (linked.call_direction === 'incoming' ? linked.caller_number : linked.receiver_number) : null,
        call_result: linked?.call_result || null,
        voice_mode: linked?.voice_mode || (r.stt_provider === 'openai_realtime' ? 'stream_ws' : 'xml_turn'),
        duration_seconds: Number(linked?.duration_seconds) || Number(r.plivo_seconds) || 0,
        agent_name: resolvedAgentId ? (agentMap.get(String(resolvedAgentId)) || null) : null,
        turn_cost_breakdown: parts,
        estimated_cost_usd: parts.totalUsd > 0 ? parts.totalUsd : (Number(r.estimated_cost_usd) || 0),
      };
    });

    for (const cs of callSummaries) {
      if (!cs.call_log_id || usageByCallId.has(String(cs.call_log_id))) continue;
      enrichedTurnLogs.push({
        id: `session-${cs.call_log_id}`,
        call_log_id: cs.call_log_id,
        created_at: cs.created_at,
        plivo_call_uuid: cs.plivo_call_uuid,
        call_direction: cs.call_direction,
        customer_number: cs.customer_number,
        call_result: cs.call_result,
        voice_mode: cs.voice_mode,
        duration_seconds: cs.plivo_seconds,
        agent_name: cs.agent_name,
        llm_provider: cs.llm_provider,
        llm_model: cs.llm_model,
        stt_provider: cs.stt_provider,
        tts_provider: cs.tts_provider,
        llm_tokens: cs.llm_tokens,
        tts_chars: cs.tts_chars,
        plivo_seconds: cs.plivo_seconds,
        estimated_cost_usd: cs.estimated_cost_usd,
        cost_breakdown: cs.cost_breakdown,
      });
    }

    enrichedTurnLogs.sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());

    const rawSummary = callSummaries.reduce(
      (acc, r) => ({
        totalCalls: acc.totalCalls + 1,
        totalTurns: acc.totalTurns + (Number(r.turn_count) || 0),
        totalTokens: acc.totalTokens + (Number(r.llm_tokens) || 0),
        totalSttSeconds: acc.totalSttSeconds + (Number(r.stt_seconds) || 0),
        totalTtsChars: acc.totalTtsChars + (Number(r.tts_chars) || 0),
        totalPlivoSeconds: acc.totalPlivoSeconds + (Number(r.plivo_seconds) || 0),
        llmCostUsd: acc.llmCostUsd + (r.cost_breakdown?.llmUsd || 0),
        ttsCostUsd: acc.ttsCostUsd + (r.cost_breakdown?.ttsUsd || 0),
        plivoCostUsd: acc.plivoCostUsd + (r.cost_breakdown?.plivoUsd || 0),
        estimatedCostUsd: acc.estimatedCostUsd + (Number(r.estimated_cost_usd) || 0),
      }),
      {
        totalCalls: 0,
        totalTurns: 0,
        totalTokens: 0,
        totalSttSeconds: 0,
        totalTtsChars: 0,
        totalPlivoSeconds: 0,
        llmCostUsd: 0,
        ttsCostUsd: 0,
        plivoCostUsd: 0,
        estimatedCostUsd: 0,
      }
    );
    const summary = {
      ...rawSummary,
      llmCostUsd: Number(rawSummary.llmCostUsd.toFixed(6)),
      ttsCostUsd: Number(rawSummary.ttsCostUsd.toFixed(6)),
      plivoCostUsd: Number(rawSummary.plivoCostUsd.toFixed(6)),
      estimatedCostUsd: Number(rawSummary.estimatedCostUsd.toFixed(4)),
    };

    return NextResponse.json({
      summary,
      callSummaries: callSummaries.slice(0, 150),
      logs: enrichedTurnLogs.slice(0, 150),
      migrationPending: false,
    });
  } catch (error) {
    if (error instanceof AuthGuardError) return authErrorResponse(error);
    if (error instanceof AiVoiceScopeError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: 'Failed to load usage metrics' }, { status: 500 });
  }
}
