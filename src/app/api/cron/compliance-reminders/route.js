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

    const [{ data: itemTenants, error }, { data: assetTenants, error: aErr }] = await Promise.all([
      db.from('compliance_items').select('tenant_id').eq('is_archived', false).not('expiry_date', 'is', null),
      db.from('company_assets').select('tenant_id').eq('is_archived', false),
    ]);

    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }
    if (aErr) {
      return NextResponse.json({ success: false, error: aErr.message }, { status: 500 });
    }

    const tenantIds = Array.from(
      new Set([...(itemTenants || []), ...(assetTenants || [])].map((r) => r.tenant_id).filter(Boolean))
    );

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
