import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import plivo from 'plivo';
import { requireAdminUser, authErrorResponse, AuthGuardError } from '@/lib/serverAuthGuard';
import { resolveAiTenantContext } from '@/lib/aiChatContext';
import { getWorkspaceTelephonyConfig } from '@/utils/telephonyConfig';
import { logAuditAction } from '@/app/actions/audit';
import { isMissingSchemaError } from '@/lib/aiKnowledgeEngine';
import { normalizeVoiceCostBreakdown } from '@/lib/aiVoiceHelpers';

const AI_CALL_MODULES = ['aicallcenter', 'aiadmin', 'calladmin'];

function getAdmin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

export async function GET(req) {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: AI_CALL_MODULES });
    const supabase = getAdmin();
    const { searchParams } = new URL(req.url);
    const mode = searchParams.get('mode') === 'live' ? 'live' : 'history';
    const tenant = await resolveAiTenantContext(
      supabase,
      actor.isMaster ? (searchParams.get('tenantId') || searchParams.get('company') || 'TNT00002') : (actor.tenantId || actor.company || 'TNT00002')
    );

    let query = supabase
      .from('ai_call_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(mode === 'live' ? 50 : 100);

    if (mode === 'live') {
      query = query.in('call_status', ['dialing', 'in-progress', 'ringing']);
    }

    let { data: calls, error } = await query;
    if (error) throw error;

    // Tenant scoping (include legacy rows without tenant_id only for primary Swan workspace)
    calls = (calls || []).filter((c) => {
      if (!c.tenant_id) return tenant.isSwanWorkspace || actor.isMaster;
      return actor.isMaster && searchParams.get('all') === '1' ? true : c.tenant_id === tenant.dbTenantId;
    });

    // Attach source audits, AI agent names & aggregated usage breakdown when available
    const callIds = calls.map((c) => String(c.id)).filter(Boolean);
    const agentIds = [...new Set(calls.map((c) => c.agent_id).filter(Boolean).map(String))];
    const auditMap = new Map();
    const usageMap = new Map();
    const agentMap = new Map();

    const [auditRes, usageRes, agentRes] = await Promise.all([
      callIds.length > 0
        ? supabase
            .from('ai_call_knowledge_audits')
            .select('*')
            .in('call_log_id', callIds)
            .order('turn_index', { ascending: true })
        : Promise.resolve({ data: [] }),
      callIds.length > 0
        ? supabase
            .from('ai_voice_usage_logs')
            .select('call_log_id, llm_provider, llm_model, llm_tokens, stt_provider, tts_provider, tts_chars, plivo_seconds, estimated_cost_usd')
            .in('call_log_id', callIds)
        : Promise.resolve({ data: [] }),
      agentIds.length > 0
        ? supabase.from('ai_agents').select('id, name').in('id', agentIds)
        : Promise.resolve({ data: [] }),
    ]);

    if (!auditRes.error && Array.isArray(auditRes.data)) {
      for (const row of auditRes.data) {
        const k = String(row.call_log_id);
        if (!auditMap.has(k)) auditMap.set(k, []);
        auditMap.get(k).push(row);
      }
    } else if (auditRes.error && !isMissingSchemaError(auditRes.error)) {
      console.warn('Call audit fetch warning:', auditRes.error.message);
    }

    if (!usageRes.error && Array.isArray(usageRes.data)) {
      for (const row of usageRes.data) {
        const k = String(row.call_log_id);
        if (!usageMap.has(k)) usageMap.set(k, []);
        usageMap.get(k).push(row);
      }
    }

    if (!agentRes.error && Array.isArray(agentRes.data)) {
      for (const a of agentRes.data) {
        agentMap.set(String(a.id), a.name || '');
      }
    }

    const enriched = calls.map((c) => {
      const k = String(c.id);
      const callUsageRows = usageMap.get(k) || [];
      const bd = normalizeVoiceCostBreakdown({ callRow: c, usageRows: callUsageRows });
      const rawBd = c?.raw_payload?.cost_breakdown;
      const sumTokens = callUsageRows.reduce((s, r) => s + (Number(r.llm_tokens) || 0), 0);
      const sumChars = callUsageRows.reduce((s, r) => s + (Number(r.tts_chars) || 0), 0);
      const llmTokens = sumTokens || Number(rawBd?.total_tokens || (Number(rawBd?.input_tokens || 0) + Number(rawBd?.output_tokens || 0))) || 0;
      const ttsChars = sumChars || Number(rawBd?.tts_chars || 0) || 0;
      return {
        ...c,
        agent_name: c.agent_id ? agentMap.get(String(c.agent_id)) || null : null,
        cost_breakdown: bd,
        usage_summary: {
          llm_tokens: llmTokens,
          tts_chars: ttsChars,
          turn_count: callUsageRows.length || (auditMap.get(k) || []).length,
          llm_model: callUsageRows[0]?.llm_model || rawBd?.model || null,
        },
        knowledge_audits: auditMap.get(k) || [],
      };
    });

    return NextResponse.json({ calls: enriched });
  } catch (error) {
    if (error instanceof AuthGuardError) return authErrorResponse(error);
    console.error('GET /api/ai/calls Error:', error);
    return NextResponse.json({ error: 'Failed to load AI calls' }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: AI_CALL_MODULES, requireWrite: true });
    const body = await req.json().catch(() => null);
    const callLogId = body?.callLogId;
    const action = body?.action;
    if (!callLogId || !['hangup', 'transfer'].includes(action)) {
      return NextResponse.json({ error: 'callLogId and valid action (hangup|transfer) required' }, { status: 400 });
    }

    const supabase = getAdmin();
    const { data: callRow } = await supabase.from('ai_call_logs').select('*').eq('id', callLogId).maybeSingle();
    if (!callRow) return NextResponse.json({ error: 'Call not found' }, { status: 404 });

    const tenant = await resolveAiTenantContext(supabase, actor.tenantId || actor.company || callRow.tenant_id || 'TNT00002');
    if (!actor.isMaster && callRow.tenant_id && callRow.tenant_id !== tenant.dbTenantId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    const tel = await getWorkspaceTelephonyConfig(tenant.companyName, tenant.dbTenantId);

    if (action === 'hangup' && callRow.plivo_call_uuid && tel.authId && tel.authToken) {
      const client = new plivo.Client(tel.authId, tel.authToken);
      await client.calls.hangup(callRow.plivo_call_uuid).catch(() => {});
    }

    await supabase
      .from('ai_call_logs')
      .update({
        call_status: action === 'hangup' ? 'completed' : 'transferred',
        ...(action === 'transfer' ? { transfer_required: true } : {}),
      })
      .eq('id', callLogId);

    await logAuditAction({
      userId: actor.user.id,
      userEmail: actor.user.email,
      action: action === 'hangup' ? 'HANGUP_AI_LIVE_CALL' : 'TRANSFER_AI_LIVE_CALL',
      module: 'aicallcenter',
      details: { callLogId, receiver: callRow.receiver_number, action },
    }).catch(() => {});

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof AuthGuardError) return authErrorResponse(error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
