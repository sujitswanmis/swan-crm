import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import plivo from 'plivo';
import { requireAdminUser, authErrorResponse, AuthGuardError } from '@/lib/serverAuthGuard';
import { AiVoiceScopeError, resolveVoiceActorTenant } from '@/lib/aiVoiceTenantScope';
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
    const callLogId = searchParams.get('callLogId');
    const tenant = await resolveVoiceActorTenant(supabase, actor, searchParams.get('tenantId') || searchParams.get('company'));

    let query = supabase
      .from('ai_call_logs')
      .select('*')
      .eq('tenant_id', tenant.dbTenantId)
      .order('created_at', { ascending: false })
      .limit(callLogId ? 1 : mode === 'live' ? 50 : 100);

    if (callLogId) query = query.eq('id', callLogId);

    if (mode === 'live') {
      query = query.in('call_status', ['dialing', 'in-progress', 'ringing']);
    }

    const { data, error } = await query;
    if (error) throw error;
    const calls = data || [];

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
            .eq('tenant_id', tenant.dbTenantId)
            .in('call_log_id', callIds)
            .order('turn_index', { ascending: true })
        : Promise.resolve({ data: [] }),
      callIds.length > 0
        ? supabase
            .from('ai_voice_usage_logs')
            .select('call_log_id, llm_provider, llm_model, llm_tokens, stt_provider, tts_provider, tts_chars, plivo_seconds, estimated_cost_usd')
            .eq('tenant_id', tenant.dbTenantId)
            .in('call_log_id', callIds)
        : Promise.resolve({ data: [] }),
      agentIds.length > 0
        ? supabase.from('ai_agents').select('id, name').eq('tenant_id', tenant.dbTenantId).in('id', agentIds)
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
    if (error instanceof AiVoiceScopeError) return NextResponse.json({ error: error.message }, { status: error.status });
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
    const tenant = await resolveVoiceActorTenant(supabase, actor, body?.tenantId || body?.company);
    const { data: callRow, error: lookupError } = await supabase.from('ai_call_logs').select('*')
      .eq('tenant_id', tenant.dbTenantId).eq('id', callLogId).maybeSingle();
    if (lookupError) throw lookupError;
    if (!callRow) return NextResponse.json({ error: 'Call not found' }, { status: 404 });
    const tel = await getWorkspaceTelephonyConfig(tenant.companyName, tenant.dbTenantId);

    if (action === 'hangup' && callRow.plivo_call_uuid && tel.authId && tel.authToken) {
      const client = new plivo.Client(tel.authId, tel.authToken);
      await client.calls.hangup(callRow.plivo_call_uuid).catch(() => {});
    }

    const { error: updateError } = await supabase
      .from('ai_call_logs')
      .update({
        call_status: action === 'hangup' ? 'completed' : 'transferred',
        ...(action === 'transfer' ? { transfer_required: true } : {}),
      })
      .eq('tenant_id', tenant.dbTenantId).eq('id', callLogId);
    if (updateError) throw updateError;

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
    if (error instanceof AiVoiceScopeError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('POST /api/ai/calls Error:', error);
    return NextResponse.json({ error: 'Failed to update AI call' }, { status: 500 });
  }
}
