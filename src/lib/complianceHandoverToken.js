import crypto from 'crypto';

function getSigningSecret() {
  const raw =
    process.env.HANDOVER_SIGN_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.CRON_SECRET ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    '';
  if (!raw) {
    throw new Error('Handover signing secret is not configured.');
  }
  return crypto.createHash('sha256').update(`spc_handover_sign_v1:${raw}`).digest();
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

export function createHandoverSignToken({
  tenantId,
  assetIds = [],
  empCode = '',
  empName = '',
  ttlHours = 24,
  allowIssuerSign = true,
  mode = 'handover',
} = {}) {
  const validTtl = Math.max(1, Math.min(24 * 30, Number(ttlHours) || 24));
  const nowMs = Date.now();
  const exp = nowMs + validTtl * 3600 * 1000;
  const payload = {
    v: 1,
    jti: crypto.randomBytes(8).toString('hex'),
    m: mode === 'return' ? 'return' : 'handover',
    tid: String(tenantId || '').trim(),
    ids: Array.from(new Set((assetIds || []).map((id) => String(id || '').trim()).filter(Boolean))),
    ec: String(empCode || '').trim().slice(0, 60),
    en: String(empName || '').trim().slice(0, 120),
    ais: Boolean(allowIssuerSign),
    iat: nowMs,
    exp,
  };
  if (!payload.tid || payload.ids.length === 0) {
    throw new Error('Invalid handover token payload.');
  }
  const encodedPayload = encodeBase64Url(JSON.stringify(payload));
  const sig = crypto.createHmac('sha256', getSigningSecret()).update(encodedPayload).digest();
  const encodedSig = encodeBase64Url(sig);
  return {
    token: `${encodedPayload}.${encodedSig}`,
    expiresAt: new Date(exp).toISOString(),
  };
}

export function verifyHandoverSignToken(token = '') {
  const parts = String(token || '').trim().split('.');
  if (parts.length !== 2) {
    return { valid: false, error: 'Malformed signing link token.' };
  }
  const [encodedPayload, encodedSig] = parts;
  if (!encodedPayload || !encodedSig) {
    return { valid: false, error: 'Invalid signing link token.' };
  }
  try {
    const expectedSig = crypto.createHmac('sha256', getSigningSecret()).update(encodedPayload).digest();
    const providedSig = decodeBase64Url(encodedSig);
    if (expectedSig.length !== providedSig.length || !crypto.timingSafeEqual(expectedSig, providedSig)) {
      return { valid: false, error: 'Signature verification failed for this link.' };
    }
    const payload = JSON.parse(decodeBase64Url(encodedPayload).toString('utf8'));
    if (!payload || payload.v !== 1 || !payload.tid || !Array.isArray(payload.ids) || payload.ids.length === 0) {
      return { valid: false, error: 'Corrupt handover link payload.' };
    }
    if (!payload.exp || Date.now() > Number(payload.exp)) {
      return { valid: false, expired: true, error: 'This temporary signing link has expired. Ask IT / Admin for a fresh QR link.' };
    }
    return { valid: true, payload };
  } catch {
    return { valid: false, error: 'Could not verify signing link.' };
  }
}
