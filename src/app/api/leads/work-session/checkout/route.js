import { NextResponse } from 'next/server';
import { endLeadWorkSession } from '@/app/actions/leadWorkSession';

export async function POST(request) {
  try {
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

    const res = await endLeadWorkSession({
      sessionId,
      checkoutReason: payload?.checkoutReason || 'auto_unload',
      activeSeconds: payload?.activeSeconds || 0,
      idleSeconds: payload?.idleSeconds || 0,
      actionsSummary: payload?.actionsSummary
    });

    return NextResponse.json(res, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Checkout route error' },
      { status: 200 }
    );
  }
}
