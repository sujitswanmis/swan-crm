import { NextResponse } from 'next/server';
import { privateHeaders as headers, requireCallCenterAccess } from '@/lib/callCenterPageData';
import { cdrAccess, cdrError, syncPlivoCdr } from '@/lib/plivoCdrSync';

export const maxDuration = 30;

export async function POST(req) {
  try {
    if (req.headers.get('x-cdr-sync') !== '1' || req.headers.get('sec-fetch-site') === 'cross-site') {
      return NextResponse.json({ error: 'Invalid sync request.' }, { status: 403, headers });
    }
    const context = await requireCallCenterAccess(req, { section: 'calllogs', operation: 'edit' });
    const access = await cdrAccess(context);
    if (!access.canSync) return NextResponse.json({ error: 'Admin access required.' }, { status: 403, headers });
    const result = await syncPlivoCdr(context.db, { manual: true, expectedAccount: access.account });
    return NextResponse.json(result, { headers });
  } catch (error) {
    return NextResponse.json({ error: cdrError(error) }, { status: error.status || 503, headers });
  }
}
