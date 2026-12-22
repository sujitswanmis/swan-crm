import 'server-only';
import { headers } from 'next/headers';

// Exact progressive OTP retry cooldown schedule (seconds):
// 0th attempt -> instant (0s), 1st retry -> 60s, 2nd -> 131s, ..., 10th+ -> 47994s.
export const OTP_PROGRESSIVE_COOLDOWNS_SEC = [
  0,
  60,
  131,
  299,
  594,
  1197,
  2991,
  5994,
  11940,
  23997,
  47994,
];

const COOLDOWN_WINDOW_MS = 36 * 60 * 60 * 1000;
const IP_PROBE_WINDOW_MS = 15 * 60 * 1000;
const MIRROR_KEY = '__CRM_OTP_COOLDOWN_MIRROR__';

if (!global[MIRROR_KEY]) {
  global[MIRROR_KEY] = new Map();
}

export function getCooldownForAttemptCount(priorSentCount) {
  const idx = Math.max(0, Math.min(Number(priorSentCount) || 0, OTP_PROGRESSIVE_COOLDOWNS_SEC.length - 1));
  return OTP_PROGRESSIVE_COOLDOWNS_SEC[idx];
}

export function formatOtpWaitDuration(totalSeconds) {
  const sec = Math.max(0, Math.ceil(Number(totalSeconds) || 0));
  if (sec < 60) return `${sec}s`;
  const hours = Math.floor(sec / 3600);
  const minutes = Math.floor((sec % 3600) / 60);
  const remSec = sec % 60;
  if (hours > 0) {
    return remSec > 0 ? `${hours}h ${minutes}m ${remSec}s` : `${hours}h ${minutes}m`;
  }
  return remSec > 0 ? `${minutes}m ${remSec}s` : `${minutes}m`;
}

export async function resolveOtpClientIp() {
  try {
    const h = await headers();
    const cfIp = h.get('cf-connecting-ip');
    if (cfIp && cfIp.trim()) return cfIp.trim().slice(0, 64);

    const directIp = h.get('x-client-ip') || h.get('true-client-ip');
    if (directIp && directIp.trim()) return directIp.trim().slice(0, 64);

    const forwarded = h.get('x-forwarded-for');
    if (forwarded) {
      const first = forwarded.split(',').map(p => p.trim()).find(Boolean);
      if (first) return first.slice(0, 64);
    }

    const realIp = h.get('x-real-ip');
    if (realIp && realIp.trim()) return realIp.trim().slice(0, 64);
  } catch {
    // Ignore outside request lifecycle
  }
  return 'unknown';
}

function getMirrorState(bucketKey, now) {
  const store = global[MIRROR_KEY];
  if (store.size > 2000) {
    for (const [k, entry] of store.entries()) {
      if (!entry || now - entry.lastAtMs > COOLDOWN_WINDOW_MS) {
        store.delete(k);
      }
    }
  }
  const entry = store.get(bucketKey);
  if (!entry || now - entry.lastAtMs > COOLDOWN_WINDOW_MS) {
    return { count: 0, lastAtMs: 0 };
  }
  return entry;
}

function bumpMirrorState(bucketKey, now) {
  const store = global[MIRROR_KEY];
  const prev = getMirrorState(bucketKey, now);
  const next = { count: prev.count + 1, lastAtMs: now };
  store.set(bucketKey, next);
  return next;
}

function evaluateBucket(rows, bucketKey, now) {
  const mem = getMirrorState(bucketKey, now);
  const dbCount = rows.length;
  const dbLastAtMs = rows.reduce((max, row) => {
    const t = Date.parse(row?.created_at || '');
    return Number.isFinite(t) && t > max ? t : max;
  }, 0);

  const count = Math.max(dbCount, mem.count);
  const lastAtMs = Math.max(dbLastAtMs, mem.lastAtMs);
  if (count === 0 || lastAtMs <= 0) {
    return { blocked: false, retryAfterSec: 0, count: 0 };
  }

  const requiredSec = getCooldownForAttemptCount(count);
  const unlockAtMs = lastAtMs + requiredSec * 1000;
  const remainingSec = Math.max(0, Math.ceil((unlockAtMs - now) / 1000));
  return {
    blocked: remainingSec > 0,
    retryAfterSec: remainingSec,
    count,
  };
}

/**
 * Checks persistent audit_logs + in-memory mirror against the progressive OTP cooldown ladder.
 */
export async function checkOtpProgressiveCooldown(
  adminClient,
  {
    action,
    email,
    clientIp = 'unknown',
    enforceIpLadder = false,
    ipBurstGuard = null,
  }
) {
  const now = Date.now();
  const cleanEmail = String(email || '').trim().toLowerCase();
  const hasRealIp = Boolean(clientIp && clientIp !== 'unknown');
  const windowStartIso = new Date(now - COOLDOWN_WINDOW_MS).toISOString();

  let sentRows = [];
  let probeRows = [];
  try {
    const queries = [];
    if (cleanEmail && enforceIpLadder && hasRealIp) {
      queries.push(
        adminClient
          .from('audit_logs')
          .select('email,ip_address,created_at')
          .eq('action', action)
          .gte('created_at', windowStartIso)
          .or(`email.eq.${JSON.stringify(cleanEmail)},ip_address.eq.${JSON.stringify(clientIp)}`)
          .order('created_at', { ascending: false })
          .limit(50)
      );
    } else if (cleanEmail) {
      queries.push(
        adminClient
          .from('audit_logs')
          .select('email,ip_address,created_at')
          .eq('action', action)
          .eq('email', cleanEmail)
          .gte('created_at', windowStartIso)
          .order('created_at', { ascending: false })
          .limit(30)
      );
    } else if (enforceIpLadder && hasRealIp) {
      queries.push(
        adminClient
          .from('audit_logs')
          .select('email,ip_address,created_at')
          .eq('action', action)
          .eq('ip_address', clientIp)
          .gte('created_at', windowStartIso)
          .order('created_at', { ascending: false })
          .limit(30)
      );
    } else {
      queries.push(Promise.resolve({ data: [] }));
    }

    if (ipBurstGuard && hasRealIp) {
      const burstWindowIso = new Date(now - IP_PROBE_WINDOW_MS).toISOString();
      const actions = [action, ipBurstGuard.blockedAction].filter(Boolean);
      queries.push(
        adminClient
          .from('audit_logs')
          .select('action,created_at')
          .in('action', actions)
          .eq('ip_address', clientIp)
          .gte('created_at', burstWindowIso)
          .order('created_at', { ascending: false })
          .limit(60)
      );
    }

    const [sentRes, burstRes] = await Promise.all(queries);
    sentRows = Array.isArray(sentRes?.data) ? sentRes.data : [];
    probeRows = Array.isArray(burstRes?.data) ? burstRes.data : [];
  } catch {
    // Graceful fallback to in-memory mirror if DB query fails
  }

  // Office-safe IP burst guard (blocks rapid invalid-email enumeration without blocking office colleagues)
  if (ipBurstGuard && hasRealIp) {
    const blockedCount = probeRows.filter(r => r.action === ipBurstGuard.blockedAction).length;
    const validCount = probeRows.filter(r => r.action === action).length;
    if (blockedCount >= (ipBurstGuard.maxBlockedPer15m || 8) || validCount >= (ipBurstGuard.maxValidPer15m || 25)) {
      const oldestTs = probeRows.reduce((min, r) => {
        const t = Date.parse(r?.created_at || '');
        return Number.isFinite(t) && t < min ? t : min;
      }, now);
      const retryAfterSec = Math.max(60, Math.ceil((oldestTs + IP_PROBE_WINDOW_MS - now) / 1000));
      return {
        allowed: false,
        reason: 'ip_burst',
        retryAfterSec,
        attemptCount: Math.max(blockedCount, validCount),
        nextCooldownSeconds: retryAfterSec,
      };
    }
  }

  const emailRows = cleanEmail ? sentRows.filter(r => String(r.email || '').toLowerCase() === cleanEmail) : [];
  const emailEval = cleanEmail
    ? evaluateBucket(emailRows, `${action}:em:${cleanEmail}`, now)
    : { blocked: false, retryAfterSec: 0, count: 0 };

  const ipRows = enforceIpLadder && hasRealIp ? sentRows.filter(r => r.ip_address === clientIp) : [];
  const ipEval = enforceIpLadder && hasRealIp
    ? evaluateBucket(ipRows, `${action}:ip:${clientIp}`, now)
    : { blocked: false, retryAfterSec: 0, count: 0 };

  if (emailEval.blocked || ipEval.blocked) {
    const retryAfterSec = Math.max(emailEval.retryAfterSec, ipEval.retryAfterSec);
    const attemptCount = Math.max(emailEval.count, ipEval.count);
    return {
      allowed: false,
      reason: ipEval.retryAfterSec > emailEval.retryAfterSec ? 'ip_cooldown' : 'email_cooldown',
      retryAfterSec,
      attemptCount,
      nextCooldownSeconds: retryAfterSec,
    };
  }

  const priorCount = Math.max(emailEval.count, ipEval.count);
  return {
    allowed: true,
    retryAfterSec: 0,
    attemptCount: priorCount,
    nextCooldownSeconds: getCooldownForAttemptCount(priorCount + 1),
  };
}

/**
 * Records a sent or blocked OTP event in both in-memory mirror and audit_logs.
 */
export async function recordOtpAuditEvent(
  adminClient,
  {
    action,
    email,
    clientIp = 'unknown',
    empName = 'OTP Security',
    target = '',
    recordInLadder = true,
    recordIpMirror = false,
  }
) {
  const now = Date.now();
  const cleanEmail = String(email || '').trim().toLowerCase();

  if (recordInLadder) {
    if (cleanEmail) bumpMirrorState(`${action}:em:${cleanEmail}`, now);
    if (recordIpMirror && clientIp && clientIp !== 'unknown') {
      bumpMirrorState(`${action}:ip:${clientIp}`, now);
    }
  }

  try {
    await adminClient.from('audit_logs').insert([
      {
        user_id: null,
        emp_name: String(empName || 'OTP Security').slice(0, 120),
        email: cleanEmail || 'unknown',
        action,
        target: String(target || action).slice(0, 500),
        ip_address: clientIp || 'unknown',
        platform: 'Web App',
      },
    ]);
  } catch {
    // Non-blocking audit write
  }
}
