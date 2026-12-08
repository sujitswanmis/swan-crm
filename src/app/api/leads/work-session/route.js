import { NextResponse } from 'next/server';
import {
  startLeadWorkSession,
  heartbeatLeadWorkSession,
  endLeadWorkSession,
  getLeadWorkSessions,
  getLeadWorkSessionSummary,
  getLeadWorkSessionSummariesForLeads,
  getAllLeadWorkSessionSummaries,
  getDeltaLeadWorkSessionSummaries,
  getDeltaLeadFieldAssignmentSummaries,
} from '@/app/actions/leadWorkSession';
import {
  requireAuthenticatedUser,
  isSwanTenantOrCompany,
  authErrorResponse,
} from '@/lib/serverAuthGuard';

function isSessionOwnedByActor(sessionRow, actor) {
  if (!sessionRow) return false;
  if (actor.isMaster) return true;
  if (sessionRow.user_id && String(sessionRow.user_id) === String(actor.user.id)) {
    return true;
  }
  const actorName = String(actor.roleRow?.emp_name || '').trim().toLowerCase();
  if (actorName && sessionRow.user_name && String(sessionRow.user_name).trim().toLowerCase() === actorName) {
    return true;
  }
  if (actor.isAdmin) {
    const rowTenant = String(sessionRow.tenant_id || '').trim();
    if (!rowTenant || rowTenant === actor.tenantId) return true;
    if (isSwanTenantOrCompany(actor.tenantId, actor.company) && isSwanTenantOrCompany(rowTenant, rowTenant)) {
      return true;
    }
  }
  return false;
}

export async function GET(request) {
  try {
    const actor = await requireAuthenticatedUser();
    const { searchParams } = new URL(request.url);
    const mode = searchParams.get('mode') || 'lead';
    const tenantId = actor.isMaster
      ? (searchParams.get('tenantId') || actor.tenantId || 'TNT00001')
      : (actor.tenantId || 'TNT00001');

    if (mode === 'summary') {
      const dateFromIST = searchParams.get('dateFromIST') || undefined;
      const dateToIST = searchParams.get('dateToIST') || undefined;
      const userName = searchParams.get('userName') || undefined;
      const res = await getLeadWorkSessionSummary({ tenantId, dateFromIST, dateToIST, userName });
      return NextResponse.json(res, { status: 200 });
    }

    if (mode === 'all_summaries') {
      const res = await getAllLeadWorkSessionSummaries({ tenantId });
      return NextResponse.json(res, { status: 200 });
    }

    if (mode === 'delta_meta') {
      const workSince = searchParams.get('workSince') || undefined;
      const fieldSince = searchParams.get('fieldSince') || undefined;
      const [work, field] = await Promise.all([
        getDeltaLeadWorkSessionSummaries({ tenantId, sinceIso: workSince }),
        getDeltaLeadFieldAssignmentSummaries({ tenantId, sinceIso: fieldSince }),
      ]);
      return NextResponse.json({ success: true, work, field }, { status: 200 });
    }

    const leadId = searchParams.get('leadId');
    const limit = Number(searchParams.get('limit') || 50);
    const res = await getLeadWorkSessions({ leadId, tenantId, limit });
    return NextResponse.json(res, { status: 200 });
  } catch (err) {
    if (err?.status) return authErrorResponse(err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load work sessions' },
      { status: 200 }
    );
  }
}

export async function POST(request) {
  try {
    const actor = await requireAuthenticatedUser();
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ success: false, error: 'Invalid JSON body' }, { status: 400 });
    }

    const scopedTenantId = actor.isMaster
      ? (body.tenantId || actor.tenantId)
      : actor.tenantId;

    const action = body.action;
    if (action === 'start') {
      const res = await startLeadWorkSession({
        ...body,
        tenantId: scopedTenantId,
        userId: actor.user.id,
        userName: actor.roleRow?.emp_name || actor.user.email || body.userName,
      });
      return NextResponse.json(res, { status: 200 });
    }
    if (action === 'heartbeat' || action === 'checkout') {
      if (!body.sessionId) {
        return NextResponse.json({ success: false, error: 'Missing sessionId' }, { status: 400 });
      }
      const { data: sessionRow } = await actor.adminClient
        .from('lead_work_sessions')
        .select('id, user_id, user_name, tenant_id')
        .eq('id', body.sessionId)
        .maybeSingle();

      if (sessionRow && !isSessionOwnedByActor(sessionRow, actor)) {
        return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
      }

      const res =
        action === 'heartbeat'
          ? await heartbeatLeadWorkSession(body)
          : await endLeadWorkSession(body);
      return NextResponse.json(res, { status: 200 });
    }
    if (action === 'batch') {
      const res = await getLeadWorkSessionSummariesForLeads({
        leadIds: body.leadIds,
        tenantId: scopedTenantId,
      });
      return NextResponse.json(res, { status: 200 });
    }

    return NextResponse.json({ success: false, error: 'Unsupported action' }, { status: 400 });
  } catch (err) {
    if (err?.status) return authErrorResponse(err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Work session API error' },
      { status: 200 }
    );
  }
}
