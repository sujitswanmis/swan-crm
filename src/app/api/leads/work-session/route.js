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
  getDeltaLeadFieldAssignmentSummaries
} from '@/app/actions/leadWorkSession';

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const mode = searchParams.get('mode') || 'lead';
    const tenantId = searchParams.get('tenantId') || 'TNT00001';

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
        getDeltaLeadFieldAssignmentSummaries({ tenantId, sinceIso: fieldSince })
      ]);
      return NextResponse.json({ success: true, work, field }, { status: 200 });
    }

    const leadId = searchParams.get('leadId');
    const limit = Number(searchParams.get('limit') || 50);
    const res = await getLeadWorkSessions({ leadId, tenantId, limit });
    return NextResponse.json(res, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load work sessions' },
      { status: 200 }
    );
  }
}

export async function POST(request) {
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ success: false, error: 'Invalid JSON body' }, { status: 400 });
    }

    const action = body.action;
    if (action === 'start') {
      const res = await startLeadWorkSession(body);
      return NextResponse.json(res, { status: 200 });
    }
    if (action === 'heartbeat') {
      const res = await heartbeatLeadWorkSession(body);
      return NextResponse.json(res, { status: 200 });
    }
    if (action === 'checkout') {
      const res = await endLeadWorkSession(body);
      return NextResponse.json(res, { status: 200 });
    }
    if (action === 'batch') {
      const res = await getLeadWorkSessionSummariesForLeads({
        leadIds: body.leadIds,
        tenantId: body.tenantId
      });
      return NextResponse.json(res, { status: 200 });
    }

    return NextResponse.json({ success: false, error: 'Unsupported action' }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Work session API error' },
      { status: 200 }
    );
  }
}
