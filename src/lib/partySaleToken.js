import crypto from 'crypto';

function getSigningSecret() {
  const raw =
    process.env.PARTY_SALE_SECRET ||
    process.env.HANDOVER_SIGN_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.CRON_SECRET ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    '';
  if (!raw) {
    throw new Error('Party sale signing secret is not configured.');
  }
  return crypto.createHash('sha256').update(`spc_party_sale_v1:${raw}`).digest();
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

export function createPartySaleToken({ tenantId, partyId, tokenVersion = 1 } = {}) {
  const tid = String(tenantId || '').trim();
  const pid = String(partyId || '').trim();
  const tv = Number(tokenVersion) || 1;
  if (!tid || !pid || tv < 1) {
    throw new Error('Invalid party sale token payload.');
  }
  const payload = {
    v: 1,
    tid,
    pid,
    tv,
    iat: Date.now()
  };
  const encodedPayload = encodeBase64Url(JSON.stringify(payload));
  const sig = crypto.createHmac('sha256', getSigningSecret()).update(encodedPayload).digest();
  const encodedSig = encodeBase64Url(sig);
  return `${encodedPayload}.${encodedSig}`;
}

export function verifyPartySaleToken(token = '') {
  const parts = String(token || '').trim().split('.');
  if (parts.length !== 2) {
    return { valid: false, error: 'Malformed Party Sale link.' };
  }
  const [encodedPayload, encodedSig] = parts;
  if (!encodedPayload || !encodedSig) {
    return { valid: false, error: 'Invalid Party Sale link.' };
  }
  try {
    const expectedSig = crypto.createHmac('sha256', getSigningSecret()).update(encodedPayload).digest();
    const providedSig = decodeBase64Url(encodedSig);
    if (expectedSig.length !== providedSig.length || !crypto.timingSafeEqual(expectedSig, providedSig)) {
      return { valid: false, error: 'Signature verification failed for this Party Sale link.' };
    }
    const payload = JSON.parse(decodeBase64Url(encodedPayload).toString('utf8'));
    if (!payload || payload.v !== 1 || !payload.tid || !payload.pid || !Number.isInteger(Number(payload.tv)) || Number(payload.tv) < 1) {
      return { valid: false, error: 'Corrupt Party Sale link payload.' };
    }
    return { valid: true, payload: { ...payload, tv: Number(payload.tv) } };
  } catch {
    return { valid: false, error: 'Could not verify Party Sale link.' };
  }
}

export function generateFourDigitPin() {
  return String(crypto.randomInt(1000, 10000));
}

export function safeComparePin(provided, expected) {
  const a = Buffer.from(String(provided || '').trim(), 'utf8');
  const b = Buffer.from(String(expected || '').trim(), 'utf8');
  if (a.length === 0 || b.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function maskPhoneNumber(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length <= 4) return digits;
  return `xxxxxx${digits.slice(-4)}`;
}

export function maskEmailAddress(email) {
  const raw = String(email || '').trim();
  const at = raw.indexOf('@');
  if (at <= 0) return '';
  const local = raw.slice(0, at);
  const domain = raw.slice(at + 1);
  const visible = local.length <= 2 ? local[0] : local.slice(0, 2);
  return `${visible}***@${domain}`;
}

export function getPartyS08Status(party) {
  if (!party || typeof party !== 'object') return '';
  return String(
    party.meta?.operational_status?.status ||
    party.meta?.activation_status ||
    party.s08_activation_status ||
    party.activation_status ||
    party.party_status ||
    party.status ||
    ''
  ).trim();
}

export function isPartyActiveForPortal(party) {
  if (!party || typeof party !== 'object') return false;
  if (party.is_active === false || party.active === false || party.is_deleted === true) return false;
  const primaryStatus = getPartyS08Status(party).toLowerCase();
  if (primaryStatus !== 'active') return false;
  if (party.party_status && String(party.party_status).trim().toLowerCase() !== 'active') return false;
  return true;
}
