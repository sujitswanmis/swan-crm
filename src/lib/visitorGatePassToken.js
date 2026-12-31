import crypto from 'crypto';

function getSigningSecret() {
  const raw =
    process.env.GATE_PASS_SIGN_SECRET ||
    process.env.HANDOVER_SIGN_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.CRON_SECRET ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    '';
  if (!raw) {
    throw new Error('Gate pass signing secret is not configured.');
  }
  return crypto.createHash('sha256').update(`spc_vgp_qr_v1:${raw}`).digest();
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

const VALID_KINDS = new Set(['VISITOR', 'EMPLOYEE', 'RGP', 'NRGP']);

export function createGatePassQrToken({
  tenantId,
  kind,
  passId,
  passCode = '',
  ttlHours = 72,
  jti = '',
} = {}) {
  const cleanKind = String(kind || '').trim().toUpperCase();
  const cleanTid = String(tenantId || '').trim();
  const cleanPid = String(passId || '').trim();
  if (!cleanTid || !cleanPid || !VALID_KINDS.has(cleanKind)) {
    throw new Error('Invalid gate pass token payload.');
  }
  const validTtl = Math.max(1, Math.min(24 * 180, Number(ttlHours) || 72));
  const nowMs = Date.now();
  const exp = nowMs + validTtl * 3600 * 1000;
  const payload = {
    v: 1,
    jti: String(jti || crypto.randomBytes(8).toString('hex')),
    k: cleanKind,
    tid: cleanTid,
    pid: cleanPid,
    code: String(passCode || '').trim().toUpperCase().slice(0, 48),
    iat: nowMs,
    exp,
  };
  const encodedPayload = encodeBase64Url(JSON.stringify(payload));
  const sig = crypto.createHmac('sha256', getSigningSecret()).update(encodedPayload).digest();
  return {
    token: `${encodedPayload}.${encodeBase64Url(sig)}`,
    jti: payload.jti,
    expiresAt: new Date(exp).toISOString(),
  };
}

export function verifyGatePassQrToken(token = '', { allowExpired = false } = {}) {
  const raw = String(token || '').trim();
  const cleanToken = raw.startsWith('VGP1:') ? raw.slice(5).trim() : raw;
  const parts = cleanToken.split('.');
  if (parts.length !== 2) {
    return { valid: false, error: 'Malformed gate pass QR token.' };
  }
  const [encodedPayload, encodedSig] = parts;
  if (!encodedPayload || !encodedSig) {
    return { valid: false, error: 'Invalid gate pass QR token.' };
  }
  try {
    const expectedSig = crypto.createHmac('sha256', getSigningSecret()).update(encodedPayload).digest();
    const providedSig = decodeBase64Url(encodedSig);
    if (expectedSig.length !== providedSig.length || !crypto.timingSafeEqual(expectedSig, providedSig)) {
      return { valid: false, error: 'QR pass signature verification failed.' };
    }
    const payload = JSON.parse(decodeBase64Url(encodedPayload).toString('utf8'));
    if (
      !payload ||
      payload.v !== 1 ||
      !payload.tid ||
      !payload.pid ||
      !VALID_KINDS.has(String(payload.k || '').toUpperCase())
    ) {
      return { valid: false, error: 'Corrupt gate pass QR payload.' };
    }
    const isExpired = !payload.exp || Date.now() > Number(payload.exp);
    if (isExpired && !allowExpired) {
      return {
        valid: false,
        expired: true,
        payload,
        error: 'This QR gate pass link has expired.',
      };
    }
    return { valid: true, expired: isExpired, payload };
  } catch {
    return { valid: false, error: 'Could not verify gate pass QR token.' };
  }
}
