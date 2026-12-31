import { NextResponse } from 'next/server';
import { getGuardAdminClient, runAsTrustedServerJob } from '@/lib/serverAuthGuard';
import { runVendorReminderSweepForTenant } from '@/app/actions/vendorPhase234';

export const dynamic = 'force-dynamic';

/**
 * Scheduled Vendor Management Reminder Sweep (Phase 3)
 * Protected by CRON_SECRET. Zero edits to locked vercel.json — wire externally
 * or trigger manually via "Run Reminder Sweep Now" inside Alerts & Audit Logs.
 */
export async function GET(request) {
  try {
    const expectedSecret = process.env.CRON_SECRET || process.env.INTERNAL_CRON_SECRET || '';
    if (!expectedSecret) {
      return NextResponse.json({ success: false, error: 'Cron secret not configured.' }, { status: 500 });
    }
    const authHeader = request.headers.get('authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim() || request.headers.get('x-cron-secret') || '';
    if (token !== expectedSecret) {
      return NextResponse.json({ success: false, error: 'Unauthorized cron trigger.' }, { status: 401 });
    }

    const db = getGuardAdminClient();
    const { data: tenants, error } = await db.from('vm_settings').select('tenant_id');
    if (error) {
      if (['42P01', 'PGRST205'].includes(error.code)) {
        return NextResponse.json({ success: true, skipped: 'vm_settings table not migrated yet.' });
      }
      return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }

    const results = [];
    await runAsTrustedServerJob(async () => {
      for (const row of tenants || []) {
        const res = await runVendorReminderSweepForTenant({
          db,
          tenantId: row.tenant_id,
          triggerSource: 'CRON',
          triggeredBy: 'Scheduled Cron',
        });
        results.push({ tenantId: row.tenant_id, ...res });
      }
    });

    return NextResponse.json({ success: true, tenantsProcessed: results.length, results });
  } catch (err) {
    return NextResponse.json({ success: false, error: err?.message || 'Reminder sweep failed.' }, { status: 500 });
  }
}
