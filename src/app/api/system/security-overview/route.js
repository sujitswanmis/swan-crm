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

function getIstMeta() {
  const now = new Date();
  const istDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);
  const startUtc = new Date(`${istDate}T00:00:00+05:30`).toISOString();
  const staleCutoffUtc = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  return { istDate, startUtc, staleCutoffUtc, checkedAt: now.toISOString() };
}

function redactText(raw) {
  if (!raw) return '';
  return String(raw)
    .replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, 'Bearer [REDACTED]')
    .replace(/(sk_[a-z0-9_]{8,}|eyJ[A-Za-z0-9._\-]{16,})/g, '[REDACTED]')
    .slice(0, 260);
}

export async function GET() {
  try {
    await requireMasterAdmin();
  } catch (err) {
    return authErrorResponse(err);
  }

  try {
    const db = getGuardAdminClient();
    const { istDate, startUtc, staleCutoffUtc, checkedAt } = getIstMeta();

    const [
      activeSessionsRes,
      staleSessionsRes,
      totalUsersRes,
      pendingApprovalsRes,
      adminRolesRes,
      auditTodayRes,
      recentAuditRes,
      tenantsRes,
      sessionsSampleRes,
    ] = await Promise.all([
      db.from('user_sessions').select('id', { count: 'exact', head: true }).eq('is_active', true),
      db
        .from('user_sessions')
        .select('id', { count: 'exact', head: true })
        .eq('is_active', true)
        .lt('last_active', staleCutoffUtc),
      db.from('user_roles').select('id', { count: 'exact', head: true }),
      db.from('user_roles').select('id', { count: 'exact', head: true }).eq('is_approved', false),
      db
        .from('user_roles')
        .select('id', { count: 'exact', head: true })
        .in('role', ['admin', 'superadmin', 'masteradmin', 'master_admin', 'tenant_admin']),
      db.from('audit_logs').select('id', { count: 'exact', head: true }).gte('created_at', startUtc),
      db
        .from('audit_logs')
        .select('id, action, target, details, user_email, user_name, platform, created_at')
        .order('created_at', { ascending: false })
        .limit(30),
      db.from('tenants').select('id', { count: 'exact', head: true }),
      db.from('user_sessions').select('user_id').eq('is_active', true).limit(2000),
    ]);

    const distinctOnlineUsers = new Set(
      (sessionsSampleRes?.data || []).map((r) => r.user_id).filter(Boolean)
    ).size;

    let recentLogs = [];
    if (recentAuditRes?.error) {
      // Fallback if optional columns like user_name/platform are missing in older schemas
      const fallbackAudit = await db
        .from('audit_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(30);
      recentLogs = (fallbackAudit.data || []).map((row) => ({
        id: row.id,
        action: redactText(row.action || 'Event'),
        target: redactText(row.target || ''),
        details: redactText(row.details || ''),
        actor: redactText(row.user_email || row.user_name || row.user_id || 'System'),
        platform: redactText(row.platform || ''),
        createdAt: row.created_at || null,
      }));
    } else {
      recentLogs = (recentAuditRes.data || []).map((row) => ({
        id: row.id,
        action: redactText(row.action || 'Event'),
        target: redactText(row.target || ''),
        details: redactText(row.details || ''),
        actor: redactText(row.user_email || row.user_name || 'System'),
        platform: redactText(row.platform || ''),
        createdAt: row.created_at || null,
      }));
    }

    const envChecks = [
      {
        id: 'supabase_service',
        label: 'Supabase Service Role Key',
        configured: Boolean(
          process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
        ),
      },
      {
        id: 'webhook_key',
        label: 'Inbound Lead Webhook Key (CRM_WEBHOOK_API_KEY)',
        configured: Boolean(String(process.env.CRM_WEBHOOK_API_KEY || '').trim()),
      },
      {
        id: 'cron_secret',
        label: 'Scheduler Cron Secret (CRON_SECRET)',
        configured: Boolean(
          String(process.env.CRON_SECRET || process.env.INTERNAL_CRON_SECRET || '').trim()
        ),
      },
      {
        id: 'plivo',
        label: 'Plivo Voice Telephony Credentials',
        configured: Boolean(process.env.PLIVO_AUTH_ID && process.env.PLIVO_AUTH_TOKEN),
      },
      {
        id: 'cashfree',
        label: 'Cashfree Payment Gateway Credentials',
        configured: Boolean(process.env.CASHFREE_APP_ID && process.env.CASHFREE_SECRET_KEY),
      },
      {
        id: 'meta_app',
        label: 'Meta Lead Ads App Credentials',
        configured: Boolean(process.env.META_APP_ID && process.env.META_APP_SECRET),
      },
    ];

    return NextResponse.json(
      {
        success: true,
        checkedAt,
        istDate,
        metrics: {
          activeSessions: activeSessionsRes?.count ?? 0,
          distinctOnlineUsers,
          staleSessions: staleSessionsRes?.count ?? 0,
          totalUsers: totalUsersRes?.count ?? 0,
          adminAccounts: adminRolesRes?.count ?? 0,
          pendingApprovals: pendingApprovalsRes?.count ?? 0,
          auditEventsToday: auditTodayRes?.count ?? 0,
          totalWorkspaces: tenantsRes?.count ?? 0,
        },
        envChecks,
        recentLogs,
      },
      { headers: HEADERS }
    );
  } catch (err) {
    return authErrorResponse(err);
  }
}
