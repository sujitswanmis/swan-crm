import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { getAdminClient } from '@/utils/supabase/adminClient';
import { processScheduledEmailQueue } from '@/app/actions/emailCampaigns';
import { runAsTrustedServerJob } from '@/lib/serverAuthGuard';
import { processDailyWorkDigestQueue } from '@/app/actions/emailDailyDigest';

async function isAuthorizedRequest(request) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = request.headers.get('authorization') || '';
  if (cronSecret && authHeader === `Bearer ${cronSecret}`) {
    return true;
  }

  try {
    const session = await createClient();
    const { data: { user } } = await session.auth.getUser();
    if (!user) return false;
    const db = getAdminClient();
    const { data: role } = await db.from('user_roles').select('role,is_approved,module_access').eq('user_id', user.id).maybeSingle();
    if (!role || role.is_approved === false) return false;
    const r = String(role.role || '').trim().toLowerCase();
    return (
      String(user.email || '').toLowerCase() === 'supujacreations@gmail.com' ||
      role.module_access?.is_master_admin === true ||
      r.includes('admin') ||
      r === 'owner'
    );
  } catch {
    return false;
  }
}

export async function GET(request) {
  if (!(await isAuthorizedRequest(request))) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  const result = await runAsTrustedServerJob(() => processScheduledEmailQueue({ maxPerRun: 40 }));
  let dailyDigest = { success: true, skipped: true };
  try {
    dailyDigest = await runAsTrustedServerJob(() => processDailyWorkDigestQueue({ maxPerRun: 60 }));
  } catch (err) {
    dailyDigest = { success: false, error: err?.message || 'Daily digest failed' };
  }
  return NextResponse.json({ ...result, dailyDigest }, { status: result.success ? 200 : 500 });
}

export async function POST(request) {
  if (!(await isAuthorizedRequest(request))) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  const result = await runAsTrustedServerJob(() => processScheduledEmailQueue({ maxPerRun: 50 }));
  let dailyDigest = { success: true, skipped: true };
  try {
    dailyDigest = await runAsTrustedServerJob(() => processDailyWorkDigestQueue({ maxPerRun: 60 }));
  } catch (err) {
    dailyDigest = { success: false, error: err?.message || 'Daily digest failed' };
  }
  return NextResponse.json({ ...result, dailyDigest }, { status: result.success ? 200 : 500 });
}
