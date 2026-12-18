import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { getGuardAdminClient } from '@/lib/serverAuthGuard';
import { cdrError, syncPlivoCdr } from '@/lib/plivoCdrSync';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const headers = { 'Cache-Control': 'private, no-store' };

export async function GET(request) {
  const expected = Buffer.from(`Bearer ${process.env.CRON_SECRET}`);
  const provided = Buffer.from(request.headers.get('authorization') || '');
  if (!process.env.CRON_SECRET || expected.length !== provided.length || !timingSafeEqual(expected, provided)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers });
  }
  try {
    return NextResponse.json(await syncPlivoCdr(getGuardAdminClient()), { headers });
  } catch (error) {
    return NextResponse.json({ error: cdrError(error) }, { status: 503, headers });
  }
}
