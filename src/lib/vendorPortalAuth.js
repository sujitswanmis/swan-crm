import crypto from 'node:crypto';

export const VENDOR_PORTAL_COOKIE = 'spc_vm_portal_session';
export const VENDOR_SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days
export const VENDOR_MAX_FAILED_ATTEMPTS = 5;
export const VENDOR_LOCK_MINUTES = 15;

function getPortalSigningKey() {
  const raw =
    process.env.VENDOR_PORTAL_SECRET ||
    process.env.PARTY_SALE_SECRET ||
    process.env.HANDOVER_SIGN_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.CRON_SECRET ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    '';
  if (!raw) {
    throw new Error('Vendor portal signing secret is not configured.');
  }
  return crypto.createHash('sha256').update(`spc_vendor_portal_v1:${raw}`).digest();
}

function toBase64Url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function fromBase64Url(str) {
  const clean = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
  const pad = (4 - (clean.length % 4)) % 4;
  return Buffer.from(clean + '='.repeat(pad), 'base64');
}

/**
 * Hashes a vendor Password or PIN using per-vendor random salt + scrypt.
 * Format: scrypt$<saltHex>$<derivedHex>
 */
export function hashVendorSecret(secret) {
  const clean = String(secret || '').trim();
  if (clean.length < 4) {
    throw new Error('Password/PIN must be at least 4 characters.');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(clean, salt, 32).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyVendorSecret(providedSecret, storedHash) {
  const clean = String(providedSecret || '').trim();
  const rawHash = String(storedHash || '').trim();
  if (!clean || !rawHash.startsWith('scrypt$')) return false;
  const parts = rawHash.split('$');
  if (parts.length !== 3) return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(clean, salt, 32);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function generateRandomVendorPin() {
  return String(crypto.randomInt(100000, 1000000));
}

export function signVendorSessionToken({ tenantId, vendorId, sessionVersion = 1, ttlMs = VENDOR_SESSION_TTL_MS }) {
  const now = Date.now();
  const payload = {
    v: 1,
    tid: String(tenantId || '').trim(),
    vid: String(vendorId || '').trim(),
    sv: Number(sessionVersion) || 1,
    iat: now,
    exp: now + Math.max(60000, Number(ttlMs) || VENDOR_SESSION_TTL_MS),
  };
  if (!payload.tid || !payload.vid) {
    throw new Error('Invalid vendor session payload.');
  }
  const encoded = toBase64Url(JSON.stringify(payload));
  const sig = crypto.createHmac('sha256', getPortalSigningKey()).update(encoded).digest();
  return `${encoded}.${toBase64Url(sig)}`;
}

export function verifyVendorSessionToken(token = '') {
  const parts = String(token || '').trim().split('.');
  if (parts.length !== 2) {
    return { valid: false, error: 'Invalid session token.' };
  }
  const [encoded, sig] = parts;
  if (!encoded || !sig) {
    return { valid: false, error: 'Malformed session token.' };
  }
  try {
    const expected = crypto.createHmac('sha256', getPortalSigningKey()).update(encoded).digest();
    const provided = fromBase64Url(sig);
    if (expected.length !== provided.length || !crypto.timingSafeEqual(expected, provided)) {
      return { valid: false, error: 'Session signature mismatch.' };
    }
    const payload = JSON.parse(fromBase64Url(encoded).toString('utf8'));
    if (!payload || payload.v !== 1 || !payload.tid || !payload.vid || !payload.exp) {
      return { valid: false, error: 'Corrupt session payload.' };
    }
    if (Date.now() > Number(payload.exp)) {
      return { valid: false, error: 'Session expired. Please login again.' };
    }
    return {
      valid: true,
      payload: {
        tenantId: String(payload.tid),
        vendorId: String(payload.vid),
        sessionVersion: Number(payload.sv) || 1,
        exp: Number(payload.exp),
      },
    };
  } catch {
    return { valid: false, error: 'Unable to verify session.' };
  }
}

export function getVendorCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: Math.floor(VENDOR_SESSION_TTL_MS / 1000),
  };
}

export function isVendorCurrentlyLocked(vendor) {
  if (!vendor?.portal_locked_until) return { locked: false, remainingMinutes: 0 };
  const until = new Date(vendor.portal_locked_until).getTime();
  if (!Number.isFinite(until) || until <= Date.now()) return { locked: false, remainingMinutes: 0 };
  return { locked: true, remainingMinutes: Math.max(1, Math.ceil((until - Date.now()) / 60000)) };
}

export function computeNextLockoutState(currentFailedAttempts = 0) {
  const nextCount = Math.max(0, Number(currentFailedAttempts) || 0) + 1;
  if (nextCount >= VENDOR_MAX_FAILED_ATTEMPTS) {
    return {
      portal_failed_attempts: nextCount,
      portal_locked_until: new Date(Date.now() + VENDOR_LOCK_MINUTES * 60 * 1000).toISOString(),
      lockedNow: true,
    };
  }
  return {
    portal_failed_attempts: nextCount,
    portal_locked_until: null,
    lockedNow: false,
  };
}

export function parseCookiesHeader(cookieHeader = '') {
  const out = {};
  for (const chunk of String(cookieHeader || '').split(';')) {
    const idx = chunk.indexOf('=');
    if (idx <= 0) continue;
    const key = chunk.slice(0, idx).trim();
    const val = chunk.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function sanitizeVendorForPortal(vendor) {
  if (!vendor) return null;
  return {
    id: vendor.id,
    vendor_code: vendor.vendor_code,
    company_name: vendor.company_name,
    trade_name: vendor.trade_name || '',
    vendor_type: vendor.vendor_type,
    category: vendor.category,
    onboarding_stage: vendor.onboarding_stage,
    gstin: vendor.gstin || '',
    pan: vendor.pan || '',
    is_msme: Boolean(vendor.is_msme),
    msme_udyam_no: vendor.msme_udyam_no || '',
    primary_contact_name: vendor.primary_contact_name || '',
    phone: vendor.phone || '',
    email: vendor.email || '',
    city: vendor.city || '',
    state: vendor.state || '',
    address: vendor.address || '',
    credit_days: vendor.credit_days || 30,
    payment_terms: vendor.payment_terms || '',
    portal_username: vendor.portal_username || vendor.vendor_code,
    portal_secret_type: vendor.portal_secret_type || 'PIN',
    portal_must_change_secret: Boolean(vendor.portal_must_change_secret),
    portal_last_login_at: vendor.portal_last_login_at || null,
  };
}
