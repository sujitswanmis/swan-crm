import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import plivo from 'plivo';
import { requireAdminUser, authErrorResponse, AuthGuardError } from '@/lib/serverAuthGuard';
import { resolveAiTenantContext } from '@/lib/aiChatContext';
import { getWorkspaceTelephonyConfig } from '@/utils/telephonyConfig';
import { logAuditAction } from '@/app/actions/audit';
import { isMissingSchemaError } from '@/lib/aiKnowledgeEngine';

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

    // Attach source audits when available
    const callIds = calls.map((c) => String(c.id)).filter(Boolean);
    const auditMap = new Map();
    if (callIds.length > 0) {
      const auditRes = await supabase
        .from('ai_call_knowledge_audits')
        .select('*')
        .in('call_log_id', callIds)
        .order('turn_index', { ascending: true });
      if (!auditRes.error && Array.isArray(auditRes.data)) {
        for (const row of auditRes.data) {
          const k = String(row.call_log_id);
          if (!auditMap.has(k)) auditMap.set(k, []);
          auditMap.get(k).push(row);
        }
      } else if (auditRes.error && !isMissingSchemaError(auditRes.error)) {
        console.warn('Call audit fetch warning:', auditRes.error.message);
      }
    }

    const enriched = calls.map((c) => ({
      ...c,
      knowledge_audits: auditMap.get(String(c.id)) || [],
    }));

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
