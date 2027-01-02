import { NextResponse } from 'next/server';
import {
  requireMasterAdmin,
  getGuardAdminClient,
  authErrorResponse,
} from '@/lib/serverAuthGuard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const revalidate = 0;

const HEADERS = { 'Cache-Control': 'private, no-store' };

function getIstTodayMeta() {
  const now = new Date();
  const istDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);
  const startUtc = new Date(`${istDate}T00:00:00+05:30`).toISOString();
  return { istDate, startUtc, checkedAt: now.toISOString() };
}

function isMissingTableError(error) {
  return Boolean(error && ['42P01', 'PGRST205'].includes(String(error.code || '')));
}

async function safeCount(db, table, buildQuery) {
  try {
    let q = db.from(table).select('id', { count: 'exact', head: true });
    if (buildQuery) q = buildQuery(q);
    const { count, error } = await q;
    if (error) {
      if (isMissingTableError(error)) return { value: null, status: 'missing_table' };
      return { value: null, status: 'error', error: error.message };
    }
    return { value: count ?? 0, status: 'ok' };
  } catch (err) {
    return { value: null, status: 'error', error: err?.message || 'Query failed' };
  }
}

async function safeLatestRow(db, table, columns, orderCol = 'created_at') {
  try {
    const { data, error } = await db
      .from(table)
      .select(columns)
      .order(orderCol, { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) {
      if (isMissingTableError(error)) return { row: null, status: 'missing_table' };
      return { row: null, status: 'error', error: error.message };
    }
    return { row: data || null, status: 'ok' };
  } catch (err) {
    return { row: null, status: 'error', error: err?.message || 'Query failed' };
  }
}

export async function GET() {
  try {
    await requireMasterAdmin();
  } catch (err) {
    return authErrorResponse(err);
  }

  try {
    const db = getGuardAdminClient();
    const { istDate, startUtc, checkedAt } = getIstTodayMeta();
    const cronSecretConfigured = Boolean(
      String(process.env.CRON_SECRET || process.env.INTERNAL_CRON_SECRET || '').trim()
    );
    const serviceKeyConfigured = Boolean(
      process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
    );

    const [
      activePunches,
      trackedDevices,
      activeCompliance,
      activeAssets,
      complianceAlertsToday,
      callsToday,
      activeAgents,
      tenantsTotal,
      activeTrials,
      pendingGatewayOrders,
      vmSettingsTenants,
      latestVendorRun,
    ] = await Promise.all([
      safeCount(db, 'attendance_records', (q) =>
        q.eq('attendance_date', istDate).not('in_time', 'is', null).is('out_time', null)
      ),
      safeCount(db, 'employee_device_health'),
      safeCount(db, 'compliance_items', (q) => q.eq('is_archived', false)),
      safeCount(db, 'company_assets', (q) => q.eq('is_archived', false)),
      safeCount(db, 'compliance_alert_logs', (q) => q.eq('sent_date_ist', istDate)),
      safeCount(db, 'call_sessions', (q) => q.gte('created_at', startUtc)),
      safeCount(db, 'call_agents', (q) => q.eq('is_active', true)),
      safeCount(db, 'tenants'),
      safeCount(db, 'saas_trial_records', (q) => q.eq('status', 'active')),
      safeCount(db, 'payment_gateway_orders', (q) => q.eq('status', 'PENDING')),
      safeCount(db, 'vm_settings'),
      safeLatestRow(db, 'vm_reminder_runs', 'id, trigger_source, alerts_sent, run_date, created_at'),
    ]);

    const jobs = [
      {
        id: 'attendance-gps-discipline',
        name: 'Attendance GPS Discipline Sweep',
        endpoint: '/api/cron/attendance-gps-discipline',
        method: 'GET',
        scheduleHint: 'Periodic daytime sweep (field tracking & GPS rules)',
        authMode: 'Bearer CRON_SECRET',
        configured: cronSecretConfigured,
        description:
          'Monitors active punched-in employees, checks mobile GPS/offline telemetry, and applies alert or auto-punch-out policies.',
        metrics: [
          { label: 'Active Punched-In Today', ...activePunches },
          { label: 'Tracked Devices', ...trackedDevices },
        ],
        lastRun: null,
      },
      {
        id: 'compliance-reminders',
        name: 'Compliance & Renewal Reminders',
        endpoint: '/api/cron/compliance-reminders',
        method: 'GET',
        scheduleHint: 'Daily IST morning sweep',
        authMode: 'Bearer CRON_SECRET / x-cron-secret',
        configured: cronSecretConfigured,
        description:
          'Scans active licenses, assets, and monthly bills across tenants and dispatches expiry reminders via IN_APP, Email, and WhatsApp.',
        metrics: [
          { label: 'Active Compliance Items', ...activeCompliance },
          { label: 'Active Company Assets', ...activeAssets },
          { label: 'Alerts Sent Today (IST)', ...complianceAlertsToday },
        ],
        lastRun: null,
      },
      {
        id: 'plivo-cdr-sync',
        name: 'Plivo CDR Sync',
        endpoint: '/api/cron/plivo-cdr-sync',
        method: 'GET',
        scheduleHint: 'Frequent incremental sync',
        authMode: 'Bearer CRON_SECRET',
        configured: cronSecretConfigured && Boolean(process.env.PLIVO_AUTH_ID && process.env.PLIVO_AUTH_TOKEN),
        description:
          'Reconciles Plivo Call Detail Records (durations, hangup causes, recording links) back into CRM call sessions.',
        metrics: [
          { label: 'Calls Today (IST)', ...callsToday },
          { label: 'Active Call Agents', ...activeAgents },
        ],
        lastRun: null,
      },
      {
        id: 'saas-lifecycle',
        name: 'SaaS Lifecycle & Cashfree Recon',
        endpoint: '/api/cron/saas-lifecycle',
        method: 'GET',
        scheduleHint: 'Daily IST sweep',
        authMode: 'Bearer CRON_SECRET / x-cron-secret',
        configured: cronSecretConfigured,
        description:
          'Evaluates trial/subscription lifecycle reminders and reconciles pending Cashfree payment gateway orders and refunds.',
        metrics: [
          { label: 'Total Workspaces', ...tenantsTotal },
          { label: 'Active Trials', ...activeTrials },
          { label: 'Pending Gateway Orders', ...pendingGatewayOrders },
        ],
        lastRun: null,
      },
      {
        id: 'vendor-reminders',
        name: 'Vendor Management Reminders',
        endpoint: '/api/cron/vendor-reminders',
        method: 'GET',
        scheduleHint: 'Daily sweep (external scheduler)',
        authMode: 'Bearer CRON_SECRET / x-cron-secret',
        configured: cronSecretConfigured,
        description:
          'Runs vendor invoice due-date, MSME payment timeline, and PO follow-up reminder sweeps for all configured tenants.',
        metrics: [
          { label: 'Configured Vendor Tenants', ...vmSettingsTenants },
          {
            label: 'Last Sweep Alerts Sent',
            value: latestVendorRun.row ? latestVendorRun.row.alerts_sent ?? 0 : null,
            status: latestVendorRun.status,
          },
        ],
        lastRun: latestVendorRun.row
          ? {
              at: latestVendorRun.row.created_at || latestVendorRun.row.run_date || null,
              source: latestVendorRun.row.trigger_source || 'scheduled',
              alertsSent: latestVendorRun.row.alerts_sent ?? 0,
            }
          : null,
      },
    ];

    return NextResponse.json(
      {
        success: true,
        checkedAt,
        istDate,
        environment: {
          cronSecretConfigured,
          serviceKeyConfigured,
          plivoConfigured: Boolean(process.env.PLIVO_AUTH_ID && process.env.PLIVO_AUTH_TOKEN),
          cashfreeConfigured: Boolean(
            process.env.CASHFREE_APP_ID && process.env.CASHFREE_SECRET_KEY
          ),
        },
        summary: {
          totalJobs: jobs.length,
          readyJobs: jobs.filter((j) => j.configured).length,
          missingSecret: !cronSecretConfigured,
        },
        jobs,
      },
      { headers: HEADERS }
    );
  } catch (err) {
    return authErrorResponse(err);
  }
}
