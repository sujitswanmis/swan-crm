import { NextResponse } from 'next/server';
import { getGuardAdminClient, runAsTrustedServerJob } from '@/lib/serverAuthGuard';
import { getISTTodayISO } from '@/lib/complianceAssets';
import { runComplianceAlertSweepForTenant } from '@/app/actions/complianceAssets';

export const dynamic = 'force-dynamic';

/**
 * Scheduled IST Compliance & Renewal Expiry Reminder Dispatcher
 * Triggered daily by Vercel Cron or external scheduler with CRON_SECRET.
 * Dispatches IN_APP logs plus active WhatsApp Official and Email Config automations.
 */
export async function GET(request) {
  try {
    const expectedSecret = process.env.CRON_SECRET || process.env.INTERNAL_CRON_SECRET || '';
    if (!expectedSecret) {
      return NextResponse.json({ success: false, error: 'Cron secret is not configured.' }, { status: 500 });
    }
    const authHeader = request.headers.get('authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim() || request.headers.get('x-cron-secret') || '';

    if (token !== expectedSecret) {
      return NextResponse.json({ success: false, error: 'Unauthorized cron trigger.' }, { status: 401 });
    }

    const db = getGuardAdminClient();
    const todayIso = getISTTodayISO();

    const unique = new Set();
    for (const table of ['compliance_items', 'company_assets', 'compliance_monthly_invoices']) {
      for (let start = 0; ; start += 500) {
        const { data, error } = await db.from(table).select('tenant_id').eq('is_archived', false)
          .order('id').range(start, start + 499);
        if (error) {
          if (table === 'compliance_monthly_invoices' && ['42P01', 'PGRST205'].includes(error.code)) break;
          throw error;
        }
        for (const row of data) unique.add(row.tenant_id);
        if (data.length < 500) break;
      }
    }
    const tenantIds = [...unique];

    const summary = await runAsTrustedServerJob(async () => {
      let evaluated = 0;
      let alertsLogged = 0;
      let emailSent = 0;
      let waSent = 0;

      for (const tenantId of tenantIds) {
        const res = await runComplianceAlertSweepForTenant({
          db,
          tenantId,
          fallbackEmail: null,
          fallbackName: 'System Cron',
          manualTrigger: false,
        });
        evaluated += res.evaluated || 0;
        alertsLogged += res.alertsCreated || 0;
        emailSent += res.emailSent || 0;
        waSent += res.waSent || 0;
      }
      return { evaluated, alertsLogged, emailSent, waSent };
    });

    return NextResponse.json({
      success: true,
      dateIST: todayIso,
      tenantsProcessed: tenantIds.length,
      ...summary,
    });
  } catch (err) {
    return NextResponse.json({ success: false, error: err?.message || 'Cron sweep error' }, { status: 500 });
  }
}
