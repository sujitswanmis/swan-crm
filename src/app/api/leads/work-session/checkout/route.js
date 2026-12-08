import { NextResponse } from 'next/server';
import { endLeadWorkSession } from '@/app/actions/leadWorkSession';
import {
  requireAuthenticatedUser,
  isSwanTenantOrCompany,
  authErrorResponse,
} from '@/lib/serverAuthGuard';

export async function POST(request) {
  try {
    const actor = await requireAuthenticatedUser();
    const rawText = await request.text();
    if (!rawText) {
      return NextResponse.json({ success: false, error: 'Empty payload' }, { status: 400 });
    }

    let payload = null;
    try {
      payload = JSON.parse(rawText);
    } catch {
      return NextResponse.json({ success: false, error: 'Invalid JSON' }, { status: 400 });
    }

    const sessionId = payload?.sessionId;
    if (!sessionId) {
      return NextResponse.json({ success: false, error: 'Missing sessionId' }, { status: 400 });
    }

    const { data: sessionRow } = await actor.adminClient
      .from('lead_work_sessions')
      .select('id, user_id, user_name, tenant_id')
      .eq('id', sessionId)
      .maybeSingle();

    if (sessionRow && !actor.isMaster) {
      const isOwnId = sessionRow.user_id && String(sessionRow.user_id) === String(actor.user.id);
      const actorName = String(actor.roleRow?.emp_name || '').trim().toLowerCase();
      const isOwnName = actorName && sessionRow.user_name && String(sessionRow.user_name).trim().toLowerCase() === actorName;
      const isSameTenantAdmin =
        actor.isAdmin &&
        (!sessionRow.tenant_id ||
          sessionRow.tenant_id === actor.tenantId ||
          (isSwanTenantOrCompany(actor.tenantId, actor.company) &&
            isSwanTenantOrCompany(sessionRow.tenant_id, sessionRow.tenant_id)));

      if (!isOwnId && !isOwnName && !isSameTenantAdmin) {
        return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
      }
    }

    const res = await endLeadWorkSession({
      sessionId,
      checkoutReason: payload?.checkoutReason || 'auto_unload',
      activeSeconds: payload?.activeSeconds || 0,
      idleSeconds: payload?.idleSeconds || 0,
      actionsSummary: payload?.actionsSummary,
    });

    return NextResponse.json(res, { status: 200 });
  } catch (err) {
    if (err?.status) return authErrorResponse(err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Checkout route error' },
      { status: 200 }
    );
  }
}
