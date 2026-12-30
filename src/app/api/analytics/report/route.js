import { NextResponse } from 'next/server';
import { getChannelAnalytics } from '@/app/actions/channelAnalytics';
import { getModuleAnalytics } from '@/app/actions/moduleAnalytics';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ success: false, error: 'Invalid request payload.' }, { status: 400 });
    }
    const { kind, payload } = body;
    if (kind === 'channel') {
      const data = await getChannelAnalytics(payload || {});
      return NextResponse.json(data, { headers: { 'Cache-Control': 'private, no-store' } });
    }
    if (kind === 'module') {
      const data = await getModuleAnalytics(payload || {});
      return NextResponse.json(data, { headers: { 'Cache-Control': 'private, no-store' } });
    }
    return NextResponse.json({ success: false, error: 'Unsupported analytics report kind.' }, { status: 400 });
  } catch (err) {
    console.error('POST /api/analytics/report error:', err?.message || err);
    return NextResponse.json(
      { success: false, error: 'Unable to load analytics report. Please retry.' },
      { status: 500, headers: { 'Cache-Control': 'private, no-store' } }
    );
  }
}
