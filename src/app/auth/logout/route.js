import { NextResponse, after } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { getAdminClient } from '@/utils/supabase/adminClient';
import {
  resolvePlatformFromRequest,
  CLIENT_PLATFORM_COOKIE,
  CLIENT_PLATFORM_DETAILS_COOKIE
} from '@/utils/platformDetection';
import {
  normalizeSidParam,
  selectSessionIdsToCloseOnLogout
} from '@/utils/sessionDevicePolicy';

let logoutAuditPlatformColsMissingUntil = 0;

function isMissingPlatformColumnError(error) {
  const code = String(error?.code || '');
  const msg = String(error?.message || '').toLowerCase();
  return (
    code === 'PGRST204' ||
    code === '42703' ||
    (msg.includes('platform') && (msg.includes('column') || msg.includes('schema cache')))
  );
}

function extractClientIpFromHeaders(headers) {
  try {
    const cfIp = headers.get('cf-connecting-ip');
    if (cfIp && cfIp.trim() && cfIp !== '::1' && cfIp !== '127.0.0.1') {
      return cfIp.trim();
    }
    const clientIp = headers.get('x-client-ip') || headers.get('true-client-ip');
    if (clientIp && clientIp.trim() && clientIp !== '::1' && clientIp !== '127.0.0.1') {
      return clientIp.trim();
    }
    const forwarded = headers.get('x-forwarded-for');
    if (forwarded) {
      const parts = forwarded.split(',').map((p) => p.trim()).filter(Boolean);
      for (const p of parts) {
        if (p && p !== '::1' && p !== '127.0.0.1' && !p.startsWith('10.') && !p.startsWith('192.168.')) {
          return p;
        }
      }
      if (parts[0]) return parts[0];
    }
    const realIp = headers.get('x-real-ip');
    if (realIp) {
      const trimmed = realIp.trim();
      if (trimmed && trimmed !== '::1' && trimmed !== '127.0.0.1') {
        return trimmed;
      }
    }
  } catch (_) {}
  return '127.0.0.1 (Local)';
}

function getLoginRedirectUrl(request, reason = '') {
  const baseUrl = new URL(request.url);
  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const host = forwardedHost || request.headers.get('host')?.trim();
  const forwardedProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();

  if (host) {
    baseUrl.host = host;
  }
  if (forwardedProto) {
    baseUrl.protocol = `${forwardedProto}:`;
  }
  if (baseUrl.hostname === '0.0.0.0') {
    baseUrl.hostname = 'localhost';
  }

  const redirectUrl = new URL('/login', baseUrl.origin);
  if (reason) redirectUrl.searchParams.set('reason', reason);
  return redirectUrl;
}

async function handleLogoutRequest(request, reason = '') {
  const supabase = await createClient();

  // Read local session token with zero remote round-trip
  let accessToken = '';
  try {
    const { data: { session } } = await supabase.auth.getSession();
    accessToken = session?.access_token || '';
  } catch (_) {}

  // Capture all request metadata synchronously before sending the redirect
  const sid = normalizeSidParam(request.nextUrl.searchParams.get('sid') || '');
  const userAgent = request.headers.get('user-agent') || '';
  const xRequestedWith = request.headers.get('x-requested-with') || '';
  const xPlatform = request.headers.get('x-spc-platform') || '';
  const secChUaPlatform = request.headers.get('sec-ch-ua-platform') || '';
  let cookiePlatform = '';
  let cookieDetails = '';
  try {
    cookiePlatform = decodeURIComponent(request.cookies.get(CLIENT_PLATFORM_COOKIE)?.value || '');
    cookieDetails = decodeURIComponent(request.cookies.get(CLIENT_PLATFORM_DETAILS_COOKIE)?.value || '');
  } catch (_) {}
  const clientIp = extractClientIpFromHeaders(request.headers);

  // Clear local auth cookies immediately
  await supabase.auth.signOut({ scope: 'local' }).catch(() => {});

  const response = NextResponse.redirect(getLoginRedirectUrl(request, reason));
  for (const cookie of request.cookies.getAll()) {
    if (cookie?.name && cookie.name.startsWith('sb-')) {
      response.cookies.set(cookie.name, '', { path: '/', maxAge: 0 });
    }
  }

  // Run verified single-device session close + single audit log in background after redirect
  after(async () => {
    if (!accessToken) return;
    try {
      const admin = getAdminClient();
      if (!admin) return;

      const { data: authData } = await admin.auth.getUser(accessToken);
      const user = authData?.user;
      if (!user) return;

      const closeSessionTask = async () => {
        const { data: activeRows } = await admin
          .from('user_sessions')
          .select('id, device, last_active')
          .eq('user_id', user.id)
          .eq('is_active', true);

        const idsToClose = selectSessionIdsToCloseOnLogout(activeRows || [], { sid, userAgent });
        if (idsToClose.length === 0) return;

        // Backdate normal self-logout by 120s so immediate re-login never trips the 90s admin-termination check
        const lastActiveIso =
          reason === 'force_logout'
            ? new Date().toISOString()
            : new Date(Date.now() - 120000).toISOString();

        await admin
          .from('user_sessions')
          .update({ is_active: false, last_active: lastActiveIso })
          .in('id', idsToClose);
      };

      const writeAuditTask = async () => {
        let empName = user.user_metadata?.full_name || user.user_metadata?.emp_name || '';
        if (!empName) {
          const { data: roleData } = await admin
            .from('user_roles')
            .select('emp_name')
            .eq('user_id', user.id)
            .maybeSingle();
          empName = roleData?.emp_name || '';
        }
        if (!empName) {
          empName = user.email ? user.email.split('@')[0] : 'System User';
        }

        const resolvedPlatform = resolvePlatformFromRequest({
          userAgent,
          xRequestedWith,
          xPlatform,
          secChUaPlatform,
          cookiePlatform,
          cookieDetails
        });

        const basePayload = {
          user_id: user.id,
          emp_name: empName,
          email: String(user.email || 'system@internal').trim().toLowerCase(),
          action: 'User Logout',
          target: reason ? `User logged out (${reason})` : 'User logged out',
          ip_address: String(clientIp || '127.0.0.1 (Local)'),
          created_at: new Date().toISOString()
        };

        const fullPayload = {
          ...basePayload,
          platform: resolvedPlatform.platform,
          platform_details: resolvedPlatform.details
        };

        const skipPlatformCols = Date.now() < logoutAuditPlatformColsMissingUntil;
        let { error } = await admin
          .from('audit_logs')
          .insert([skipPlatformCols ? basePayload : fullPayload]);
        if (!skipPlatformCols && error && isMissingPlatformColumnError(error)) {
          logoutAuditPlatformColsMissingUntil = Date.now() + 5 * 60 * 1000;
          await admin.from('audit_logs').insert([basePayload]);
        }
      };

      await Promise.allSettled([closeSessionTask(), writeAuditTask()]);
    } catch (_) {}
  });

  return response;
}

export async function POST(request) {
  return handleLogoutRequest(request, '');
}

export async function GET(request) {
  const reason = request.nextUrl.searchParams.get('reason') || '';
  return handleLogoutRequest(request, reason);
}
