import 'server-only';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export const CASHFREE_API_VERSION = String(process.env.CASHFREE_API_VERSION || '2026-01-01').trim() || '2026-01-01';
export const IST_TIME_ZONE = 'Asia/Kolkata';

export function getCashfreeEnv() {
  const raw = String(process.env.CASHFREE_ENV || '').trim().toUpperCase();
  return raw === 'PRODUCTION' || raw === 'PROD' || raw === 'LIVE' ? 'PRODUCTION' : 'SANDBOX';
}

export function getCashfreeBaseUrl(env = getCashfreeEnv()) {
  return env === 'PRODUCTION' ? 'https://api.cashfree.com/pg' : 'https://sandbox.cashfree.com/pg';
}

export function getCashfreeCheckoutMode(env = getCashfreeEnv()) {
  return env === 'PRODUCTION' ? 'production' : 'sandbox';
}

export function getCashfreeConfigStatus() {
  const env = getCashfreeEnv();
  const appId = String(process.env.CASHFREE_APP_ID || '').trim();
  const secretKey = String(process.env.CASHFREE_SECRET_KEY || '').trim();
  const hasAppId = appId.length > 0;
  const hasSecretKey = secretKey.length > 0;
  return {
    env,
    checkoutMode: getCashfreeCheckoutMode(env),
    apiVersion: CASHFREE_API_VERSION,
    baseUrl: getCashfreeBaseUrl(env),
    hasAppId,
    hasSecretKey,
    configured: hasAppId && hasSecretKey,
    webhookPath: '/api/payments/cashfree/webhook',
  };
}

function getCredentials() {
  const status = getCashfreeConfigStatus();
  if (!status.configured) {
    throw new Error('Cashfree Payment Gateway is not configured yet. Please set CASHFREE_APP_ID and CASHFREE_SECRET_KEY in environment variables.');
  }
  return {
    ...status,
    appId: String(process.env.CASHFREE_APP_ID).trim(),
    secretKey: String(process.env.CASHFREE_SECRET_KEY).trim(),
  };
}

function cashfreeHeaders(creds) {
  return {
    'x-client-id': creds.appId,
    'x-client-secret': creds.secretKey,
    'x-api-version': creds.apiVersion,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
}

export function sanitizeIndianPhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  if (digits.length === 10) {
    return digits;
  }
  if (digits.length > 10) {
    return digits.slice(-10);
  }
  return '';
}

export function isValidIndianMobile(phone) {
  return /^[6-9]\d{9}$/.test(String(phone || '').trim());
}

export function resolvePublicOrigin(request) {
  const explicitCandidates = [
    process.env.NEXT_PUBLIC_APP_URL,
    process.env.NEXT_PUBLIC_SITE_URL,
    process.env.INTEGRATIONS_PUBLIC_ORIGIN,
  ];
  for (const candidate of explicitCandidates) {
    const clean = String(candidate || '').trim().replace(/\/+$/, '');
    if (/^https?:\/\//i.test(clean)) {
      return clean;
    }
  }
  if (request) {
    const forwardedProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
    const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
    const host = forwardedHost || request.headers.get('host')?.trim();
    if (host) {
      const proto = forwardedProto || (host.includes('localhost') || host.startsWith('127.') ? 'http' : 'https');
      return `${proto}://${host}`.replace(/\/+$/, '');
    }
    try {
      return new URL(request.url).origin;
    } catch {
      /* fallback below */
    }
  }
  return 'https://app.supujacreations.com';
}

export function deterministicUuid(seed) {
  const bytes = createHash('sha256').update(String(seed)).digest();
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export function formatCashfreeOrderId(invoiceNumber = '') {
  const safeInv = String(invoiceNumber || 'SAAS')
    .replace(/[^A-Za-z0-9]/g, '')
    .toUpperCase()
    .slice(0, 22);
  const stamp = Date.now().toString(36).toUpperCase();
  const rnd = Math.floor(Math.random() * 1296).toString(36).toUpperCase().padStart(2, '0');
  return `CF_${safeInv}_${stamp}${rnd}`.slice(0, 45);
}

export function mapCashfreePaymentMode(payment) {
  const grp = String(payment?.payment_group || '').trim().toLowerCase();
  if (grp === 'upi') return 'CASHFREE_UPI';
  if (grp.includes('card')) return 'CASHFREE_CARD';
  if (grp.includes('net_banking') || grp === 'netbanking') return 'CASHFREE_NETBANKING';
  if (grp.includes('app') || grp.includes('wallet')) return 'CASHFREE_WALLET';
  if (grp.includes('bank_transfer')) return 'CASHFREE_BANK';
  return 'CASHFREE_GATEWAY';
}

export function formatISTTimestamp(value = new Date()) {
  try {
    return new Date(value).toLocaleString('en-IN', {
      timeZone: IST_TIME_ZONE,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }) + ' IST';
  } catch {
    return '';
  }
}

export async function createCashfreeOrder({
  orderId,
  idempotencyKey,
  expiresAt,
  orderAmount,
  currency = 'INR',
  customer,
  returnUrl = '',
  notifyUrl = '',
  orderNote = '',
  orderTags = null,
}) {
  const creds = getCredentials();
  const cleanAmount = Math.round(Number(orderAmount) * 100) / 100;
  if (!Number.isFinite(cleanAmount) || cleanAmount < 1) {
    throw new Error('Cashfree online payment requires a payable amount of at least ₹1.00.');
  }

  const orderMeta = {};
  // Cashfree Production requires HTTPS URLs for both return_url and notify_url.
  // On http://localhost, _modal checkout verifies via /api/payments/cashfree/verify directly.
  if (returnUrl && /^https:\/\//i.test(returnUrl)) {
    orderMeta.return_url = returnUrl;
  }
  if (notifyUrl && /^https:\/\//i.test(notifyUrl)) {
    orderMeta.notify_url = notifyUrl;
  }

  const body = {
    order_id: String(orderId).slice(0, 45),
    order_amount: cleanAmount,
    order_currency: currency,
    ...(expiresAt ? { order_expiry_time: new Date(expiresAt).toISOString() } : {}),
    customer_details: {
      customer_id: String(customer?.id || 'tenant_admin').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 50),
      customer_name: String(customer?.name || 'Workspace Admin').trim().slice(0, 100),
      customer_email: String(customer?.email || 'billing@supujacreations.com').trim().slice(0, 100),
      customer_phone: String(customer?.phone || '').trim(),
    },
    ...(Object.keys(orderMeta).length > 0 ? { order_meta: orderMeta } : {}),
    ...(orderNote ? { order_note: String(orderNote).slice(0, 200) } : {}),
    ...(orderTags && typeof orderTags === 'object' ? { order_tags: orderTags } : {}),
  };

  const response = await fetch(`${creds.baseUrl}/orders`, {
    method: 'POST',
    headers: { ...cashfreeHeaders(creds), ...(idempotencyKey ? { 'x-idempotency-key': idempotencyKey } : {}) },
    body: JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data?.payment_session_id) {
    const baseMsg = data?.message || data?.error || `Cashfree order creation failed (HTTP ${response.status}).`;
    const metaParts = [data?.code, data?.type].filter(Boolean).join('/');
    const msg = metaParts ? `${baseMsg} [${metaParts}]` : baseMsg;
    throw new Error(msg);
  }
  return {
    env: creds.env,
    checkoutMode: creds.checkoutMode,
    data,
  };
}

export async function fetchCashfreeOrder(orderId) {
  const creds = getCredentials();
  const safeId = encodeURIComponent(String(orderId || '').trim());
  const response = await fetch(`${creds.baseUrl}/orders/${safeId}`, {
    method: 'GET',
    headers: cashfreeHeaders(creds),
    cache: 'no-store',
    signal: AbortSignal.timeout(12000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const msg = data?.message || data?.error || `Cashfree order fetch failed (HTTP ${response.status}).`;
    throw new Error(msg);
  }
  return data;
}

export async function fetchCashfreePayments(orderId) {
  const creds = getCredentials();
  const safeId = encodeURIComponent(String(orderId || '').trim());
  const response = await fetch(`${creds.baseUrl}/orders/${safeId}/payments`, {
    method: 'GET',
    headers: cashfreeHeaders(creds),
    cache: 'no-store',
    signal: AbortSignal.timeout(12000),
  });
  const data = await response.json().catch(() => []);
  if (!response.ok) {
    const msg = data?.message || data?.error || `Cashfree payments fetch failed (HTTP ${response.status}).`;
    throw new Error(msg);
  }
  return Array.isArray(data) ? data : [];
}

/**
 * Cashfree PG API 2026-01-01 Webhook signature check (matches cashfree-pg PGVerifyWebhookSignature).
 * signedPayload = `${timestamp}${rawBody}` (NO dot separator!)
 * HMAC-SHA256 using CASHFREE_SECRET_KEY, base64 encoded.
 * NEVER parse/re-serialize rawBody before calling this function.
 */
export function verifyCashfreeWebhookSignature({ rawBody, timestamp, signature, maxAgeSeconds = null }) {
  const secretKey = String(process.env.CASHFREE_SECRET_KEY || '').trim();
  if (!secretKey) {
    return { valid: false, reason: 'CASHFREE_SECRET_KEY is not configured.' };
  }
  const ts = String(timestamp || '').trim();
  const sig = String(signature || '').trim();
  if (!ts || !sig || typeof rawBody !== 'string' || rawBody.length === 0) {
    return { valid: false, reason: 'Missing webhook signature headers or body.' };
  }
  // Optional replay-window guard when x-webhook-timestamp is epoch ms/s
  const toleranceSec = maxAgeSeconds ?? Number(process.env.CASHFREE_WEBHOOK_TOLERANCE_SECONDS || 300);
  if (toleranceSec > 0 && /^\d{10,13}$/.test(ts)) {
    const tsMs = ts.length === 13 ? Number(ts) : Number(ts) * 1000;
    if (Math.abs(Date.now() - tsMs) > toleranceSec * 1000) {
      return { valid: false, reason: 'Webhook timestamp outside allowed tolerance window.' };
    }
  }
  const signedPayload = `${ts}${rawBody}`;
  const computed = createHmac('sha256', secretKey).update(signedPayload).digest('base64');
  const bufA = Buffer.from(computed, 'utf8');
  const bufB = Buffer.from(sig, 'utf8');
  if (bufA.length !== bufB.length) {
    return { valid: false, reason: 'Signature mismatch.' };
  }
  const matches = timingSafeEqual(bufA, bufB);
  return { valid: matches, reason: matches ? null : 'Signature mismatch.' };
}

export function verifyCashfreeOrderCurrency(order, expected = 'INR') {
  const actual = String(order?.order_currency || '').trim().toUpperCase();
  return actual === String(expected || 'INR').trim().toUpperCase();
}

export async function createCashfreeRefund({ orderId, refundId, refundAmount, refundNote = '' }) {
  const creds = getCredentials();
  const cleanAmount = Math.round(Number(refundAmount) * 100) / 100;
  if (!Number.isFinite(cleanAmount) || cleanAmount < 1) {
    throw new Error('Refund amount must be at least ₹1.00.');
  }
  const safeOrderId = encodeURIComponent(String(orderId || '').trim());
  const response = await fetch(`${creds.baseUrl}/orders/${safeOrderId}/refunds`, {
    method: 'POST',
    headers: {...cashfreeHeaders(creds),'x-idempotency-key':deterministicUuid('REFUND:'+refundId)},
    body: JSON.stringify({
      refund_id: String(refundId || '').slice(0, 40),
      refund_amount: cleanAmount,
      ...(refundNote ? { refund_note: String(refundNote).slice(0, 200) } : {}),
    }),
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data?.message || data?.error || `Cashfree refund failed (HTTP ${response.status}).`);
  }
  return data;
}

export async function fetchCashfreeRefunds(orderId) {
  const creds = getCredentials();
  const safeOrderId = encodeURIComponent(String(orderId || '').trim());
  const response = await fetch(`${creds.baseUrl}/orders/${safeOrderId}/refunds`, {
    method: 'GET',
    headers: cashfreeHeaders(creds),
    cache: 'no-store',
    signal: AbortSignal.timeout(12000),
  });
  const data = await response.json().catch(() => []);
  if (!response.ok) {
    throw new Error(data?.message || data?.error || `Cashfree refunds fetch failed (HTTP ${response.status}).`);
  }
  return Array.isArray(data) ? data : [];
}

export async function fetchCashfreeSettlements({ startDate = null, endDate = null } = {}) {
  const creds = getCredentials();
  const params = new URLSearchParams();
  if (startDate) params.set('start_date', startDate);
  if (endDate) params.set('end_date', endDate);
  const qs = params.toString();
  const response = await fetch(`${creds.baseUrl}/settlements${qs ? '?' + qs : ''}`, {
    method: 'GET',
    headers: cashfreeHeaders(creds),
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data?.message || data?.error || `Cashfree settlements fetch failed (HTTP ${response.status}).`);
  }
  return data;
}
