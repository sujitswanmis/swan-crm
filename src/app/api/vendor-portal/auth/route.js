import { NextResponse } from 'next/server';
import { getGuardAdminClient } from '@/lib/serverAuthGuard';
import {
  VENDOR_PORTAL_COOKIE,
  computeNextLockoutState,
  getVendorCookieOptions,
  isVendorCurrentlyLocked,
  parseCookiesHeader,
  sanitizeVendorForPortal,
  signVendorSessionToken,
  verifyVendorSecret,
  verifyVendorSessionToken,
} from '@/lib/vendorPortalAuth';

export async function GET(request) {
  try {
    const cookiesMap = parseCookiesHeader(request.headers.get('cookie') || '');
    const token = cookiesMap[VENDOR_PORTAL_COOKIE] || '';
    const check = verifyVendorSessionToken(token);
    if (!check.valid) {
      return NextResponse.json({ authenticated: false }, { status: 200 });
    }
    const db = getGuardAdminClient();
    const { data: vendor } = await db
      .from('vm_vendors')
      .select('*')
      .eq('tenant_id', check.payload.tenantId)
      .eq('id', check.payload.vendorId)
      .maybeSingle();

    if (
      !vendor ||
      !vendor.portal_enabled ||
      vendor.onboarding_stage === 'BLACKLISTED' ||
      Number(vendor.portal_session_version || 1) !== check.payload.sessionVersion
    ) {
      return NextResponse.json({ authenticated: false }, { status: 200 });
    }
    return NextResponse.json({
      authenticated: true,
      vendor: sanitizeVendorForPortal(vendor),
    });
  } catch {
    return NextResponse.json({ authenticated: false }, { status: 200 });
  }
}

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const identifier = String(body?.username || body?.identifier || '').trim().toLowerCase();
    const secret = String(body?.secret || body?.password || body?.pin || '').trim();
    const tenantCode = String(body?.tenantCode || '').trim().toUpperCase();

    if (!identifier || !secret) {
      return NextResponse.json(
        { success: false, error: 'Please enter your Username / Email / Phone and Password/PIN.' },
        { status: 400 }
      );
    }

    const db = getGuardAdminClient();
    let tenantFilterId = null;
    if (tenantCode) {
      const { data: tRow } = await db
        .from('tenants')
        .select('id')
        .eq('tenant_code', tenantCode)
        .maybeSingle();
      if (!tRow?.id) {
        return NextResponse.json({ success: false, error: 'Invalid Workspace / Company Code.' }, { status: 401 });
      }
      tenantFilterId = tRow.id;
    }

    // Search matching vendor(s) scoped safely
    let q = db.from('vm_vendors').select('*').eq('portal_enabled', true);
    if (tenantFilterId) q = q.eq('tenant_id', tenantFilterId);
    const { data: candidates, error } = await q.limit(500);

    if (error) {
      if (['42P01', 'PGRST205'].includes(error.code)) {
        return NextResponse.json(
          { success: false, error: 'Vendor Portal database setup is pending. Contact the company admin.' },
          { status: 503 }
        );
      }
      return NextResponse.json({ success: false, error: 'Login failed.' }, { status: 500 });
    }

    const cleanDigits = identifier.replace(/\D/g, '');
    const matched = (candidates || []).filter((v) => {
      const u = String(v.portal_username || '').trim().toLowerCase();
      const c = String(v.vendor_code || '').trim().toLowerCase();
      const e = String(v.email || '').trim().toLowerCase();
      const pDigits = String(v.phone || '').replace(/\D/g, '');
      return u === identifier || c === identifier || (e && e === identifier) || (cleanDigits.length >= 10 && pDigits.endsWith(cleanDigits.slice(-10)));
    });

    if (matched.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Invalid credentials or Vendor Portal access is not enabled.' },
        { status: 401 }
      );
    }
    if (matched.length > 1) {
      return NextResponse.json(
        { success: false, error: 'Multiple accounts found. Please enter your Company Code (e.g. TNT00001).' },
        { status: 409 }
      );
    }

    const vendor = matched[0];
    if (vendor.onboarding_stage === 'BLACKLISTED') {
      return NextResponse.json(
        { success: false, error: 'Your vendor account has been deactivated. Contact procurement team.' },
        { status: 403 }
      );
    }

    const lock = isVendorCurrentlyLocked(vendor);
    if (lock.locked) {
      return NextResponse.json(
        { success: false, error: `Account temporarily locked due to failed attempts. Try again in ${lock.remainingMinutes} min.` },
        { status: 429 }
      );
    }

    const validSecret = verifyVendorSecret(secret, vendor.portal_secret_hash);
    if (!validSecret) {
      const nextLock = computeNextLockoutState(vendor.portal_failed_attempts);
      await db
        .from('vm_vendors')
        .update({
          portal_failed_attempts: nextLock.portal_failed_attempts,
          portal_locked_until: nextLock.portal_locked_until,
        })
        .eq('id', vendor.id)
        .eq('tenant_id', vendor.tenant_id);
      return NextResponse.json(
        {
          success: false,
          error: nextLock.lockedNow
            ? 'Too many wrong attempts. Account locked for 15 minutes.'
            : 'Invalid Password / PIN. Please try again.',
        },
        { status: 401 }
      );
    }

    await db
      .from('vm_vendors')
      .update({
        portal_failed_attempts: 0,
        portal_locked_until: null,
        portal_last_login_at: new Date().toISOString(),
      })
      .eq('id', vendor.id)
      .eq('tenant_id', vendor.tenant_id);

    await db.from('vm_audit_logs').insert({
      tenant_id: vendor.tenant_id,
      actor_type: 'VENDOR',
      actor_id: vendor.id,
      actor_name: vendor.company_name,
      actor_email: vendor.email || '',
      action: 'VENDOR_PORTAL_LOGIN',
      entity_type: 'VENDOR',
      entity_id: vendor.id,
      summary: `Vendor ${vendor.vendor_code} logged into portal`,
    });

    const token = signVendorSessionToken({
      tenantId: vendor.tenant_id,
      vendorId: vendor.id,
      sessionVersion: Number(vendor.portal_session_version) || 1,
    });

    const res = NextResponse.json({
      success: true,
      vendor: sanitizeVendorForPortal(vendor),
    });
    res.cookies.set(VENDOR_PORTAL_COOKIE, token, getVendorCookieOptions());
    return res;
  } catch (err) {
    return NextResponse.json({ success: false, error: err?.message || 'Portal login failed.' }, { status: 500 });
  }
}

export async function DELETE() {
  const res = NextResponse.json({ success: true });
  res.cookies.set(VENDOR_PORTAL_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  });
  return res;
}
