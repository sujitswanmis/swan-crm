/**
 * Impersonation token utilities.
 * - Legacy in-memory store (kept intact for backward compatibility with src/app/actions/team.js)
 * - Serverless-safe HMAC-SHA256 signed 1-time launch tokens (imp_token, 5 min TTL, DB-enforced single-use)
 * - Serverless-safe HMAC-SHA256 signed tab-isolated session tokens (imp_session, 8 hour TTL)
 */

import crypto from 'crypto';

const globalKey = '__crm_impersonate_store__';
if (!global[globalKey]) {
  global[globalKey] = new Map();
}
const store = global[globalKey];

const consumedJtiGlobalKey = '__crm_impersonate_consumed_jti__';
if (!global[consumedJtiGlobalKey]) {
  global[consumedJtiGlobalKey] = new Map();
}
const consumedJtiMirror = global[consumedJtiGlobalKey];

const TTL_MS = 5 * 60 * 1000; // 5 minutes
export const LAUNCH_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours

/**
 * Legacy: Save a one-time token entry in memory. Returns the UUID key.
 */
export function saveImpersonateToken({ tokenHash, adminRestoreToken, name, role }) {
  const key = crypto.randomUUID();
  const expiresAt = Date.now() + TTL_MS;
  store.set(key, { tokenHash, adminRestoreToken, name, role, expiresAt });
  setTimeout(() => store.delete(key), TTL_MS + 1000);
  return key;
}

/**
 * Legacy: Consume a one-time token from memory. Returns entry or null if expired/already used.
 */
export function consumeImpersonateToken(key) {
  if (!key) return null;
  const entry = store.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    store.delete(key);
    return null;
  }
  store.delete(key); // one-time use
  return entry;
}

function getImpersonateSigningSecret() {
  const raw =
    process.env.IMPERSONATE_SIGN_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.CRON_SECRET ||
    '';
  if (!raw) {
    throw new Error('Impersonation signing secret is not configured.');
  }
  return crypto.createHash('sha256').update(`spc_impersonate_v2:${raw}`).digest();
}

function encodeBase64Url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function decodeBase64Url(str) {
  const clean = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (clean.length % 4)) % 4;
  return Buffer.from(clean + '='.repeat(padLen), 'base64');
}

function signPayload(payload) {
  const encodedPayload = encodeBase64Url(JSON.stringify(payload));
  const sig = crypto
    .createHmac('sha256', getImpersonateSigningSecret())
    .update(encodedPayload)
    .digest();
  return `${encodedPayload}.${encodeBase64Url(sig)}`;
}

function verifySignedPayload(token) {
  const parts = String(token || '').trim().split('.');
  if (parts.length !== 2) {
    return { valid: false, reason: 'invalid' };
  }
  const [encodedPayload, encodedSig] = parts;
  if (!encodedPayload || !encodedSig) {
    return { valid: false, reason: 'invalid' };
  }
  try {
    const expectedSig = crypto
      .createHmac('sha256', getImpersonateSigningSecret())
      .update(encodedPayload)
      .digest();
    const providedSig = decodeBase64Url(encodedSig);
    if (
      expectedSig.length !== providedSig.length ||
      !crypto.timingSafeEqual(expectedSig, providedSig)
    ) {
      return { valid: false, reason: 'invalid' };
    }
    const payload = JSON.parse(decodeBase64Url(encodedPayload).toString('utf8'));
    if (!payload || typeof payload !== 'object' || payload.v !== 2) {
      return { valid: false, reason: 'invalid' };
    }
    return { valid: true, payload };
  } catch {
    return { valid: false, reason: 'invalid' };
  }
}

function pruneConsumedMirror(now = Date.now()) {
  if (consumedJtiMirror.size < 500) return;
  for (const [k, exp] of consumedJtiMirror.entries()) {
    if (!exp || now > exp) {
      consumedJtiMirror.delete(k);
    }
  }
}

/**
 * Create a signed one-time launch token (imp_token) bound to adminId and targetUserId.
 */
export function createImpersonateLaunchToken({
  adminId,
  targetUserId,
  targetName = '',
  targetRole = 'agent',
  ttlMs = LAUNCH_TTL_MS,
} = {}) {
  if (!adminId || !targetUserId) {
    throw new Error('adminId and targetUserId are required to create impersonation launch token.');
  }
  const now = Date.now();
  const safeTtl = Math.max(10_000, Math.min(30 * 60 * 1000, Number(ttlMs) || LAUNCH_TTL_MS));
  const exp = now + safeTtl;
  const jti = crypto.randomUUID();
  const payload = {
    v: 2,
    type: 'launch',
    jti,
    aid: String(adminId),
    tid: String(targetUserId),
    iat: now,
    exp,
  };
  const token = signPayload(payload);
  return {
    token,
    jti,
    expiresAt: new Date(exp).toISOString(),
    ttlSeconds: Math.round(safeTtl / 1000),
  };
}

/**
 * Consume a one-time launch token (imp_token). Enforces single-use across serverless instances
 * using Supabase audit_logs + an in-memory fast mirror.
 */
export async function consumeImpersonateLaunchToken(
  adminClient,
  token,
  { currentAdminId, adminEmail = '', adminName = '' } = {}
) {
  const verified = verifySignedPayload(token);
  if (!verified.valid) {
    return { valid: false, reason: 'invalid' };
  }
  const { payload } = verified;
  if (payload.type !== 'launch' || !payload.jti || !payload.aid || !payload.tid) {
    return { valid: false, reason: 'invalid' };
  }
  const now = Date.now();
  if (!payload.exp || now > Number(payload.exp)) {
    return { valid: false, reason: 'expired' };
  }
  if (String(payload.aid) !== String(currentAdminId || '')) {
    return { valid: false, reason: 'invalid' };
  }

  pruneConsumedMirror(now);
  if (consumedJtiMirror.has(payload.jti)) {
    return { valid: false, reason: 'expired' };
  }

  const jtiTarget = `jti:${payload.jti}`;
  try {
    if (adminClient) {
      const { data: existingRows } = await adminClient
        .from('audit_logs')
        .select('id')
        .eq('action', 'Impersonate Token Consumed')
        .eq('target', jtiTarget)
        .limit(1);

      if (Array.isArray(existingRows) && existingRows.length > 0) {
        consumedJtiMirror.set(payload.jti, Number(payload.exp));
        return { valid: false, reason: 'expired' };
      }
    }
  } catch (err) {
    console.error('Failed to check impersonate token consumption:', err?.message || err);
  }

  consumedJtiMirror.set(payload.jti, Number(payload.exp));

  try {
    if (adminClient) {
      await adminClient.from('audit_logs').insert([
        {
          user_id: currentAdminId,
          emp_name: String(adminName || adminEmail || 'Admin').slice(0, 120),
          email: String(adminEmail || 'admin').slice(0, 200),
          action: 'Impersonate Token Consumed',
          target: jtiTarget,
          ip_address: 'Server',
          platform: 'Web App',
        },
      ]);
    }
  } catch (err) {
    console.error('Failed to record impersonate token consumption:', err?.message || err);
  }

  return {
    valid: true,
    targetUserId: payload.tid,
    jti: payload.jti,
  };
}

/**
 * Create a signed tab-isolated session token (imp_session) minted only after consuming a valid imp_token.
 */
export function createImpersonateSessionToken({
  adminId,
  targetUserId,
  ttlMs = SESSION_TTL_MS,
} = {}) {
  if (!adminId || !targetUserId) {
    throw new Error('adminId and targetUserId are required to create impersonation session token.');
  }
  const now = Date.now();
  const safeTtl = Math.max(60_000, Math.min(24 * 60 * 60 * 1000, Number(ttlMs) || SESSION_TTL_MS));
  const exp = now + safeTtl;
  const sid = crypto.randomUUID();
  const payload = {
    v: 2,
    type: 'session',
    sid,
    aid: String(adminId),
    tid: String(targetUserId),
    iat: now,
    exp,
  };
  const token = signPayload(payload);
  return {
    token,
    sid,
    expiresAt: new Date(exp).toISOString(),
  };
}

/**
 * Verify a tab-isolated impersonation session token (imp_session).
 */
export function verifyImpersonateSessionToken(token, currentAdminId) {
  const verified = verifySignedPayload(token);
  if (!verified.valid) {
    return { valid: false, reason: 'invalid' };
  }
  const { payload } = verified;
  if (payload.type !== 'session' || !payload.sid || !payload.aid || !payload.tid) {
    return { valid: false, reason: 'invalid' };
  }
  if (!payload.exp || Date.now() > Number(payload.exp)) {
    return { valid: false, reason: 'expired' };
  }
  if (String(payload.aid) !== String(currentAdminId || '')) {
    return { valid: false, reason: 'invalid' };
  }
  return {
    valid: true,
    targetUserId: payload.tid,
    sid: payload.sid,
  };
}
