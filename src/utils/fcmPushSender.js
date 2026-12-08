import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { getAdminClient } from '@/utils/supabase/adminClient';
import { sendSingleWebPush, isWebPushConfigured } from '@/utils/webPushSender';

const TOKEN_STORE_PRIMARY = path.join(process.cwd(), 'src', 'config', 'push_tokens_store.json');
const TOKEN_STORE_TMP = '/tmp/spc_push_tokens_store.json';
const DISPATCH_LOG_TMP = '/tmp/spc_notification_dispatch_logs.json';
const DESKTOP_INBOX_TMP = path.join(os.tmpdir(), 'spc_desktop_push_inbox.json');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INACTIVE_STATUSES = new Set(['resigned', 'inactive', 'trash', 'draft', 'deleted', 'terminated', 'hold', 'suspended']);
const desktopPushInboxMemory = new Map();
const DESKTOP_INBOX_MAX_PER_USER = 25;
const DESKTOP_INBOX_TTL_MS = 24 * 60 * 60 * 1000;

let cachedAccessToken = null;
let cachedTokenExpiresAt = 0;

export function parseServiceAccount(rawOverride = null) {
  const raw = rawOverride !== null ? rawOverride : process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw || !String(raw).trim()) return null;
  let trimmed = String(raw).trim();
  if ((trimmed.startsWith("'") && trimmed.endsWith("'")) || (trimmed.startsWith('"') && trimmed.endsWith('"'))) {
    trimmed = trimmed.slice(1, -1).trim();
  }
  try {
    let parsed = null;
    if (trimmed.startsWith('{')) {
      parsed = JSON.parse(trimmed);
    } else {
      const decoded = Buffer.from(trimmed, 'base64').toString('utf8').trim();
      parsed = JSON.parse(decoded);
    }
    if (parsed && typeof parsed.private_key === 'string') {
      parsed.private_key = parsed.private_key.replace(/\\n/g, '\n');
    }
    return parsed;
  } catch {
    return null;
  }
}

export function serializePushTokenOrSubscription({ fcmToken = '', subscription = null }) {
  if (subscription && typeof subscription === 'object' && subscription.endpoint && subscription.keys?.p256dh && subscription.keys?.auth) {
    return JSON.stringify({
      kind: 'webpush',
      subscription: {
        endpoint: String(subscription.endpoint).trim(),
        expirationTime: subscription.expirationTime ?? null,
        keys: {
          p256dh: String(subscription.keys.p256dh).trim(),
          auth: String(subscription.keys.auth).trim()
        }
      }
    });
  }
  return String(fcmToken || '').trim();
}

export function parseStoredToken(tokenValue) {
  const raw = String(tokenValue || '').trim();
  if (!raw) return { kind: 'invalid' };
  if (raw.startsWith('{')) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed?.kind === 'webpush' && parsed?.subscription?.endpoint && parsed?.subscription?.keys?.p256dh) {
        return { kind: 'webpush', subscription: parsed.subscription, raw };
      }
      if (parsed?.endpoint && parsed?.keys?.p256dh) {
        return { kind: 'webpush', subscription: parsed, raw };
      }
    } catch {}
  }
  return { kind: 'fcm', token: raw, raw };
}

async function readLocalTokenStore() {
  for (const p of [TOKEN_STORE_PRIMARY, TOKEN_STORE_TMP]) {
    try {
      const txt = await fs.readFile(/*turbopackIgnore: true*/ p, 'utf8');
      const parsed = JSON.parse(txt || '{}');
      if (parsed && typeof parsed === 'object') return parsed;
    } catch {}
  }
  return {};
}

async function writeLocalTokenStore(store) {
  const payload = JSON.stringify(store, null, 2);
  for (const p of [TOKEN_STORE_PRIMARY, TOKEN_STORE_TMP]) {
    try {
      await fs.writeFile(/*turbopackIgnore: true*/ p, payload, 'utf8');
      return true;
    } catch {}
  }
  return false;
}

function isMissingRelationError(err) {
  const code = String(err?.code || '');
  const msg = String(err?.message || '').toLowerCase();
  return ['PGRST205', '42P01', 'PGRST202'].includes(code) || msg.includes('user_push_tokens');
}

export async function saveUserPushToken({
  userId,
  company = 'TNT00001',
  platform = 'android',
  fcmToken = '',
  subscription = null,
  appVersionCode = null,
  deviceModel = null
}) {
  const serializedToken = serializePushTokenOrSubscription({ fcmToken, subscription });
  if (!userId || !serializedToken) return { success: false, error: 'userId and valid token or subscription required' };

  const cleanUserId = String(userId).trim();
  const cleanPlatform = String(platform || (subscription ? 'web' : 'android')).trim().toLowerCase();
  const nowIso = new Date().toISOString();
  const row = {
    user_id: cleanUserId,
    company: String(company || 'TNT00001').trim(),
    platform: cleanPlatform,
    fcm_token: serializedToken,
    app_version_code: Number.isFinite(Number(appVersionCode)) ? Number(appVersionCode) : null,
    device_model: deviceModel ? String(deviceModel).slice(0, 120) : null,
    is_active: true,
    updated_at: nowIso
  };

  let persistedDb = false;
  try {
    const admin = getAdminClient();
    if (admin) {
      // Prevent cross-employee notification leakage on shared devices by deactivating
      // any previous owner's active mapping for this exact physical push token/endpoint.
      await admin
        .from('user_push_tokens')
        .update({ is_active: false, updated_at: nowIso })
        .eq('fcm_token', serializedToken)
        .neq('user_id', cleanUserId);

      const { error } = await admin
        .from('user_push_tokens')
        .upsert(row, { onConflict: 'user_id,fcm_token' });
      if (!error) {
        persistedDb = true;
      } else if (!isMissingRelationError(error)) {
        console.warn('[fcmPushSender] DB upsert warning:', error.message);
      }
    }
  } catch {}

  try {
    const store = await readLocalTokenStore();
    for (const [uid, items] of Object.entries(store)) {
      if (uid !== cleanUserId && Array.isArray(items)) {
        store[uid] = items.filter((item) => item?.fcm_token !== serializedToken);
      }
    }
    const list = Array.isArray(store[cleanUserId]) ? store[cleanUserId] : [];
    const subEndpoint = subscription?.endpoint ? String(subscription.endpoint).trim() : null;
    const filtered = list.filter((item) => {
      if (!item?.fcm_token || item.fcm_token === serializedToken) return false;
      if (subEndpoint && item.fcm_token.includes(subEndpoint)) return false;
      return true;
    });
    filtered.unshift(row);
    store[cleanUserId] = filtered.slice(0, 12);
    await writeLocalTokenStore(store);
  } catch {}

  return { success: true, persistedDb, platform: cleanPlatform };
}

export async function deactivateUserPushToken({ userId, fcmToken = '', endpoint = '' } = {}) {
  const cleanUserId = String(userId || '').trim();
  if (!cleanUserId) return { success: false };
  const nowIso = new Date().toISOString();

  try {
    const admin = getAdminClient();
    if (admin) {
      if (fcmToken) {
        await admin
          .from('user_push_tokens')
          .update({ is_active: false, updated_at: nowIso })
          .eq('user_id', cleanUserId)
          .eq('fcm_token', String(fcmToken).trim());
      } else if (endpoint) {
        await admin
          .from('user_push_tokens')
          .update({ is_active: false, updated_at: nowIso })
          .eq('user_id', cleanUserId)
          .ilike('fcm_token', `%${String(endpoint).trim()}%`);
      }
    }
  } catch {}

  try {
    const store = await readLocalTokenStore();
    if (Array.isArray(store[cleanUserId])) {
      store[cleanUserId] = store[cleanUserId].filter((item) => {
        if (fcmToken && item?.fcm_token === fcmToken) return false;
        if (endpoint && String(item?.fcm_token || '').includes(endpoint)) return false;
        return true;
      });
      await writeLocalTokenStore(store);
    }
  } catch {}

  return { success: true };
}

async function deactivatePushToken(userId, rawToken) {
  try {
    const admin = getAdminClient();
    if (admin) {
      await admin
        .from('user_push_tokens')
        .update({ is_active: false, updated_at: new Date().toISOString() })
        .eq('user_id', userId)
        .eq('fcm_token', rawToken);
    }
  } catch {}

  try {
    const store = await readLocalTokenStore();
    if (Array.isArray(store[userId])) {
      store[userId] = store[userId].filter((item) => item?.fcm_token !== rawToken);
      await writeLocalTokenStore(store);
    }
  } catch {}
}

async function fetchTokensForUsers(userIds = []) {
  const uniqueIds = [...new Set((userIds || []).map((id) => String(id || '').trim()).filter((id) => UUID_REGEX.test(id)))];
  if (!uniqueIds.length) return [];

  const tokenMap = new Map();
  try {
    const admin = getAdminClient();
    if (admin) {
      const { data, error } = await admin
        .from('user_push_tokens')
        .select('user_id, platform, fcm_token, app_version_code, device_model')
        .in('user_id', uniqueIds)
        .eq('is_active', true);
      if (!error && Array.isArray(data)) {
        for (const r of data) {
          if (r?.fcm_token) {
            tokenMap.set(`${r.user_id}::${r.fcm_token}`, {
              userId: r.user_id,
              platform: r.platform || 'android',
              fcmToken: r.fcm_token,
              deviceModel: r.device_model || ''
            });
          }
        }
      }
    }
  } catch {}

  try {
    const store = await readLocalTokenStore();
    for (const uid of uniqueIds) {
      const list = Array.isArray(store[uid]) ? store[uid] : [];
      for (const item of list) {
        if (item?.fcm_token && item?.is_active !== false) {
          tokenMap.set(`${uid}::${item.fcm_token}`, {
            userId: uid,
            platform: item.platform || 'android',
            fcmToken: item.fcm_token,
            deviceModel: item.device_model || ''
          });
        }
      }
    }
  } catch {}

  return [...tokenMap.values()];
}

async function readDesktopInboxFile() {
  try {
    const txt = await fs.readFile(/*turbopackIgnore: true*/ DESKTOP_INBOX_TMP, 'utf8');
    const parsed = JSON.parse(txt || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

async function appendDesktopPushInbox(userIds = [], entry = {}) {
  const cleanIds = [...new Set((userIds || []).map((id) => String(id || '').trim()).filter((id) => UUID_REGEX.test(id)))];
  if (!cleanIds.length) return;
  const nowTs = Date.now();
  const cutoff = nowTs - DESKTOP_INBOX_TTL_MS;
  const item = {
    id: `${nowTs}_${Math.random().toString(36).slice(2, 8)}`,
    title: String(entry.title || 'SPC Workspace').slice(0, 120),
    body: String(entry.body || '').slice(0, 500),
    url: String(entry.url || '/home'),
    tag: String(entry.tag || 'spc-alert').slice(0, 64),
    createdAt: nowTs
  };

  for (const uid of cleanIds) {
    const existing = Array.isArray(desktopPushInboxMemory.get(uid)) ? desktopPushInboxMemory.get(uid) : [];
    const pruned = existing.filter((x) => Number(x?.createdAt || 0) >= cutoff);
    pruned.push(item);
    desktopPushInboxMemory.set(uid, pruned.slice(-DESKTOP_INBOX_MAX_PER_USER));
  }

  try {
    const store = await readDesktopInboxFile();
    for (const uid of cleanIds) {
      const existing = Array.isArray(store[uid]) ? store[uid] : [];
      const pruned = existing.filter((x) => Number(x?.createdAt || 0) >= cutoff);
      pruned.push(item);
      store[uid] = pruned.slice(-DESKTOP_INBOX_MAX_PER_USER);
    }
    await fs.writeFile(/*turbopackIgnore: true*/ DESKTOP_INBOX_TMP, JSON.stringify(store), 'utf8');
  } catch {}
}

export async function pullDesktopPushInbox(userId, sinceTs = 0) {
  const cleanUid = String(userId || '').trim();
  const serverTime = Date.now();
  if (!cleanUid || !UUID_REGEX.test(cleanUid)) {
    return { items: [], serverTime };
  }
  const cutoff = serverTime - DESKTOP_INBOX_TTL_MS;
  const minTs = Number.isFinite(Number(sinceTs)) ? Number(sinceTs) : 0;
  const merged = new Map();

  const memItems = Array.isArray(desktopPushInboxMemory.get(cleanUid)) ? desktopPushInboxMemory.get(cleanUid) : [];
  for (const it of memItems) {
    if (it?.id && Number(it.createdAt || 0) >= cutoff && Number(it.createdAt || 0) > minTs) {
      merged.set(it.id, it);
    }
  }

  try {
    const store = await readDesktopInboxFile();
    const diskItems = Array.isArray(store[cleanUid]) ? store[cleanUid] : [];
    for (const it of diskItems) {
      if (it?.id && Number(it.createdAt || 0) >= cutoff && Number(it.createdAt || 0) > minTs) {
        merged.set(it.id, it);
      }
    }
  } catch {}

  const items = [...merged.values()]
    .sort((a, b) => Number(a.createdAt || 0) - Number(b.createdAt || 0))
    .slice(-15);
  return { items, serverTime };
}

export async function getUserRegisteredDevicesSummary(userId) {
  if (!userId || !UUID_REGEX.test(String(userId).trim())) {
    return { total: 0, byPlatform: {} };
  }
  const tokens = await fetchTokensForUsers([userId]);
  const byPlatform = {};
  for (const t of tokens) {
    const p = String(t.platform || 'unknown').toLowerCase();
    byPlatform[p] = (byPlatform[p] || 0) + 1;
  }
  return { total: tokens.length, byPlatform };
}

function getUserTenantId(u) {
  return String(u?.tenant_id || u?.module_access?._tenantId || '').trim();
}

async function resolveCanonicalTenantUuid(admin, { tenantId = '', company = '' } = {}, users = []) {
  const cleanTenant = String(tenantId || '').trim();
  if (UUID_REGEX.test(cleanTenant)) {
    return cleanTenant;
  }

  const cleanCompany = String(company || '').trim().toLowerCase();
  const cleanTenantLower = cleanTenant.toLowerCase();
  if (!cleanTenantLower && !cleanCompany) return null;

  if (admin) {
    try {
      const { data: tenantsList } = await admin.from('tenants').select('id, tenant_code, name');
      for (const t of tenantsList || []) {
        const tId = String(t?.id || '').trim();
        const tCode = String(t?.tenant_code || '').trim().toLowerCase();
        const tName = String(t?.name || '').trim().toLowerCase();
        if (!UUID_REGEX.test(tId)) continue;
        if (cleanTenantLower && (tCode === cleanTenantLower || tName === cleanTenantLower)) {
          return tId;
        }
        if (cleanCompany && (tCode === cleanCompany || tName === cleanCompany)) {
          return tId;
        }
      }
    } catch {}
  }

  if (cleanCompany && Array.isArray(users) && users.length > 0) {
    const counts = new Map();
    for (const u of users) {
      const uComp = String(u?.company || '').trim().toLowerCase();
      const uTid = getUserTenantId(u);
      if (uComp && uComp === cleanCompany && UUID_REGEX.test(uTid)) {
        counts.set(uTid, (counts.get(uTid) || 0) + 1);
      }
    }
    if (counts.size > 0) {
      let bestTid = null;
      let bestCount = -1;
      for (const [tid, cnt] of counts.entries()) {
        if (cnt > bestCount) {
          bestTid = tid;
          bestCount = cnt;
        }
      }
      if (bestTid) return bestTid;
    }
  }

  return null;
}

/**
 * Resolves any combination of UUIDs, emails, employee names, departments, or companies
 * into active `auth.users` / `user_roles.user_id` UUIDs.
 */
export async function resolveTargetUserIds({
  userIds = [],
  emails = [],
  names = [],
  excludeUserIds = [],
  excludeEmails = [],
  tenantId = null,
  company = null
} = {}) {
  const resolved = new Set();
  const extraEmails = [...(emails || [])];
  const extraNames = [...(names || [])];
  const excludedIds = new Set((excludeUserIds || []).map((v) => String(v || '').trim()).filter(Boolean));
  const excludedEmailSet = new Set((excludeEmails || []).map((v) => String(v || '').trim().toLowerCase()).filter(Boolean));

  for (const rawId of userIds || []) {
    const s = String(rawId || '').trim();
    if (UUID_REGEX.test(s) && !excludedIds.has(s)) {
      resolved.add(s);
    } else if (s.includes('@')) {
      extraEmails.push(s);
    } else if (s) {
      extraNames.push(s);
    }
  }

  const cleanEmails = [...new Set(extraEmails.map((e) => String(e || '').trim().toLowerCase()).filter((e) => e && !excludedEmailSet.has(e)))];
  const cleanNames = [...new Set(extraNames.map((n) => String(n || '').trim().toLowerCase()).filter(Boolean))];
  const hasWorkspaceFilter = Boolean(String(tenantId || '').trim() || String(company || '').trim());

  if (cleanEmails.length || cleanNames.length || (hasWorkspaceFilter && resolved.size > 0)) {
    try {
      const admin = getAdminClient();
      if (admin) {
        const { data: users } = await admin
          .from('user_roles')
          .select('user_id, email, emp_name, role, emp_department, department, emp_status, company, tenant_id, module_access');
        const activeList = (users || []).filter((u) => {
          if (!u?.user_id || !UUID_REGEX.test(u.user_id)) return false;
          if (excludedIds.has(u.user_id)) return false;
          const uStatus = String(u.emp_status || u.module_access?.emp_status || 'active').trim().toLowerCase();
          if (INACTIVE_STATUSES.has(uStatus)) return false;
          const uEmail = String(u.email || '').trim().toLowerCase();
          if (excludedEmailSet.has(uEmail)) return false;
          return true;
        });

        const byId = new Map(activeList.map((u) => [u.user_id, u]));
        const effectiveTenantId = await resolveCanonicalTenantUuid(admin, { tenantId, company }, activeList);
        const cleanCompany = String(company || '').trim().toLowerCase();

        const matchesWorkspace = (u) => {
          if (effectiveTenantId) {
            return getUserTenantId(u) === effectiveTenantId;
          }
          if (cleanCompany) {
            const uComp = String(u.company || '').trim().toLowerCase();
            return Boolean(uComp) && uComp === cleanCompany;
          }
          return true;
        };

        if (hasWorkspaceFilter) {
          for (const uid of [...resolved]) {
            const u = byId.get(uid);
            if (!u || !matchesWorkspace(u)) {
              resolved.delete(uid);
            }
          }
        }

        for (const u of activeList) {
          if (!matchesWorkspace(u)) continue;
          const uEmail = String(u.email || '').trim().toLowerCase();
          if (uEmail && cleanEmails.includes(uEmail)) {
            resolved.add(u.user_id);
            continue;
          }
          const uName = String(u.emp_name || '').trim().toLowerCase();
          if (uName && cleanNames.includes(uName)) {
            resolved.add(u.user_id);
          }
        }

        // Smart unambiguous code-stripped / prefix fallback for partial names (e.g. "sujit" -> "sujit kumar gupta - 50479")
        for (const reqName of cleanNames) {
          const cleanReq = reqName.replace(/\s*-\s*\d+$/, '').trim();
          if (cleanReq.length < 3) continue;
          const exactExactMatch = activeList.some((u) => matchesWorkspace(u) && String(u.emp_name || '').trim().toLowerCase() === reqName);
          if (exactExactMatch) continue;

          const codeStrippedMatches = activeList.filter((u) => {
            if (!matchesWorkspace(u)) return false;
            const rawName = String(u.emp_name || '').trim().toLowerCase();
            const stripped = rawName.replace(/\s*-\s*\d+$/, '').trim();
            return stripped === cleanReq;
          });
          if (codeStrippedMatches.length > 0) {
            codeStrippedMatches.forEach((u) => resolved.add(u.user_id));
            continue;
          }

          const prefixMatches = activeList.filter((u) => {
            if (!matchesWorkspace(u)) return false;
            const rawName = String(u.emp_name || '').trim().toLowerCase();
            const stripped = rawName.replace(/\s*-\s*\d+$/, '').trim();
            return stripped.startsWith(`${cleanReq} `) || rawName.startsWith(`${cleanReq} `);
          });
          if (prefixMatches.length === 1) {
            resolved.add(prefixMatches[0].user_id);
          } else if (prefixMatches.length > 1) {
            const hrOrInterviewMatches = prefixMatches.filter((u) => {
              const r = String(u.role || '').toLowerCase();
              const d = String(u.emp_department || u.department || '').toLowerCase();
              return r.includes('hr') || r.includes('recruiter') || r.includes('admin') || d.includes('hr');
            });
            const pick = hrOrInterviewMatches.length > 0 ? hrOrInterviewMatches : prefixMatches;
            pick.forEach((u) => resolved.add(u.user_id));
          }
        }
      }
    } catch (err) {
      console.warn('[fcmPushSender] resolveTargetUserIds lookup warning:', err?.message);
    }
  }

  return [...resolved];
}

async function getFirebaseAccessToken(serviceAccount) {
  const now = Math.floor(Date.now() / 1000);
  if (cachedAccessToken && now < cachedTokenExpiresAt - 300) {
    return cachedAccessToken;
  }

  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const claimSet = Buffer.from(JSON.stringify({
    iss: serviceAccount.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: serviceAccount.token_uri || 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600
  })).toString('base64url');

  const unsignedJwt = `${header}.${claimSet}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsignedJwt);
  signer.end();
  const signature = signer.sign(serviceAccount.private_key, 'base64url');
  const assertion = `${unsignedJwt}.${signature}`;

  const tokenResp = await fetch(serviceAccount.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion
    }),
    cache: 'no-store'
  });

  if (!tokenResp.ok) {
    const errText = await tokenResp.text().catch(() => '');
    throw new Error(`Firebase OAuth failed (${tokenResp.status}): ${errText.slice(0, 200)}`);
  }

  const tokenJson = await tokenResp.json();
  cachedAccessToken = tokenJson.access_token;
  cachedTokenExpiresAt = now + Number(tokenJson.expires_in || 3600);
  return cachedAccessToken;
}

/**
 * Unified Multi-Platform Push Dispatcher
 * Sends simultaneously to:
 *  - Android Native APK v12+ (Firebase Cloud Messaging HTTP v1)
 *  - Web App / Chrome / Edge / Firefox PWA / iOS 16.4+ PWA (RFC 8291 VAPID Web Push)
 */
export async function sendFcmPushToUsers(
  userIds = [],
  {
    title = 'SPC Workspace',
    body = '',
    data = {},
    emails = [],
    names = [],
    excludeUserIds = [],
    excludeEmails = [],
    tenantId = null,
    company = null,
    tag = '',
    url = '/home',
    collapse = false
  } = {}
) {
  try {
    const resolvedIds = await resolveTargetUserIds({
      userIds: Array.isArray(userIds) ? userIds : [userIds],
      emails,
      names,
      excludeUserIds,
      excludeEmails,
      tenantId,
      company
    });

    if (!resolvedIds.length) {
      return { success: true, sent: 0, failed: 0, fcmSent: 0, webPushSent: 0, totalTargets: 0, reason: 'No target users resolved' };
    }

    const cleanTitle = String(title || 'SPC Workspace').slice(0, 120);
    const cleanBody = String(body || '').slice(0, 500);
    const baseTag = String(tag || data?.tag || data?.type || 'spc-alert').slice(0, 48);
    const notifTag = collapse
      ? baseTag
      : `${baseTag}-${Date.now().toString(36).slice(-6)}`.slice(0, 64);
    const targetUrl = String(url || data?.url || data?.route || '/home');

    await appendDesktopPushInbox(resolvedIds, {
      title: cleanTitle,
      body: cleanBody,
      url: targetUrl,
      tag: notifTag
    });

    const targets = await fetchTokensForUsers(resolvedIds);
    if (!targets.length) {
      return { success: true, sent: 0, failed: 0, fcmSent: 0, webPushSent: 0, desktopQueued: resolvedIds.length, totalTargets: 0, reason: 'No registered push tokens (queued for desktop inbox)' };
    }

    const stringData = {};
    for (const [k, v] of Object.entries(data || {})) {
      if (v !== undefined && v !== null) stringData[String(k)] = String(v);
    }
    stringData.title = cleanTitle;
    stringData.body = cleanBody;
    stringData.url = targetUrl;
    stringData.route = targetUrl;
    stringData.tag = notifTag;

    const webPushPayload = {
      title: cleanTitle,
      body: cleanBody,
      tag: notifTag,
      url: targetUrl,
      data: stringData
    };

    const fcmTargets = [];
    const webTargets = [];
    for (const t of targets) {
      const parsed = parseStoredToken(t.fcmToken);
      if (parsed.kind === 'webpush') {
        webTargets.push({ ...t, subscription: parsed.subscription });
      } else if (parsed.kind === 'fcm') {
        fcmTargets.push(t);
      }
    }

    let fcmSent = 0;
    let fcmFailed = 0;
    let webPushSent = 0;
    let webPushFailed = 0;
    let fcmSkippedReason = null;
    let webPushSkippedReason = null;

    // 1. Dispatch Android Native FCM HTTP v1
    if (fcmTargets.length > 0) {
      const serviceAccount = parseServiceAccount();
      if (!serviceAccount?.project_id || !serviceAccount?.client_email || !serviceAccount?.private_key) {
        fcmSkippedReason = 'FIREBASE_SERVICE_ACCOUNT_JSON not configured';
      } else {
        try {
          const accessToken = await getFirebaseAccessToken(serviceAccount);
          const endpoint = `https://fcm.googleapis.com/v1/projects/${serviceAccount.project_id}/messages:send`;

          for (let i = 0; i < fcmTargets.length; i += 15) {
            const slice = fcmTargets.slice(i, i + 15);
            await Promise.all(slice.map(async ({ userId, fcmToken }) => {
              try {
                const res = await fetch(endpoint, {
                  method: 'POST',
                  headers: {
                    Authorization: `Bearer ${accessToken}`,
                    'Content-Type': 'application/json'
                  },
                  body: JSON.stringify({
                    message: {
                      token: fcmToken,
                      notification: {
                        title: cleanTitle,
                        body: cleanBody
                      },
                      data: stringData,
                      android: {
                        priority: 'HIGH',
                        notification: {
                          channel_id: 'spc_workspace_alerts',
                          sound: 'default',
                          tag: notifTag
                        }
                      }
                    }
                  }),
                  cache: 'no-store'
                });

                if (res.ok) {
                  fcmSent += 1;
                } else {
                  fcmFailed += 1;
                  const errJson = await res.json().catch(() => null);
                  const errCode = errJson?.error?.details?.[0]?.errorCode || errJson?.error?.status || '';
                  if (res.status === 404 || errCode === 'UNREGISTERED' || errCode === 'INVALID_ARGUMENT') {
                    await deactivatePushToken(userId, fcmToken);
                  }
                }
              } catch {
                fcmFailed += 1;
              }
            }));
          }
        } catch (fcmAuthErr) {
          fcmFailed += fcmTargets.length;
          fcmSkippedReason = fcmAuthErr?.message || 'Firebase OAuth failed';
        }
      }
    }

    // 2. Dispatch W3C Web Push (Chrome, Edge, Firefox, iOS 16.4+ PWA)
    if (webTargets.length > 0) {
      if (!isWebPushConfigured()) {
        webPushSkippedReason = 'VAPID keys not configured';
      } else {
        for (let i = 0; i < webTargets.length; i += 15) {
          const slice = webTargets.slice(i, i + 15);
          await Promise.all(slice.map(async ({ userId, fcmToken, subscription }) => {
            try {
              const res = await sendSingleWebPush(subscription, webPushPayload);
              if (res.ok) {
                webPushSent += 1;
              } else {
                webPushFailed += 1;
                if (res.expired) {
                  await deactivatePushToken(userId, fcmToken);
                }
              }
            } catch {
              webPushFailed += 1;
            }
          }));
        }
      }
    }

    return {
      success: true,
      sent: fcmSent + webPushSent,
      failed: fcmFailed + webPushFailed,
      fcmSent,
      fcmFailed,
      webPushSent,
      webPushFailed,
      totalTargets: targets.length,
      fcmSkippedReason,
      webPushSkippedReason
    };
  } catch (err) {
    console.warn('[fcmPushSender] Non-blocking dispatch warning:', err?.message || err);
    return { success: false, error: err?.message || 'Push dispatch failed' };
  }
}

export const sendUnifiedPushToUsers = sendFcmPushToUsers;

/**
 * Guaranteed non-blocking multi-platform alert dispatcher for Server Actions.
 * Never throws, safe to invoke without slowing primary DB mutations.
 */
export async function triggerPushAlert({
  userIds = [],
  emails = [],
  names = [],
  excludeUserIds = [],
  excludeEmails = [],
  tenantId = null,
  company = null,
  title = 'SPC Workspace',
  body = '',
  url = '/home',
  tag = 'spc-alert',
  data = {},
  collapse = false
} = {}) {
  try {
    return await sendFcmPushToUsers(userIds, {
      emails,
      names,
      excludeUserIds,
      excludeEmails,
      tenantId,
      company,
      title,
      body,
      url,
      tag,
      data,
      collapse
    });
  } catch (err) {
    console.warn('[fcmPushSender] triggerPushAlert warning:', err?.message || err);
    return { success: false, sent: 0, error: err?.message || 'Push alert failed' };
  }
}

/**
 * Resolves HOD / Manager / Admin recipients for tenant-isolated alerts & escalations.
 */
export async function resolveApproverUserIds({
  assignedHodEmail = '',
  tenantId = '',
  company = '',
  department = '',
  excludeEmail = ''
} = {}) {
  try {
    const admin = getAdminClient();
    if (!admin) return [];
    const cleanExclude = String(excludeEmail || '').trim().toLowerCase();
    const cleanAssigned = String(assignedHodEmail || '').trim().toLowerCase();
    const cleanCompany = String(company || '').trim().toLowerCase();
    const cleanDept = String(department || '').trim().toLowerCase();

    const { data: users } = await admin
      .from('user_roles')
      .select('user_id, email, role, company, tenant_id, emp_department, department, emp_status, module_access');

    const effectiveTenantId = await resolveCanonicalTenantUuid(admin, { tenantId, company }, users || []);
    if (!effectiveTenantId && !cleanCompany && !cleanAssigned) {
      return [];
    }

    const picked = new Set();
    for (const u of users || []) {
      if (!u?.user_id || !UUID_REGEX.test(u.user_id)) continue;
      const uStatus = String(u.emp_status || u.module_access?.emp_status || 'active').trim().toLowerCase();
      if (INACTIVE_STATUSES.has(uStatus)) continue;
      const uEmail = String(u.email || '').trim().toLowerCase();
      if (!uEmail || uEmail === cleanExclude) continue;

      const uTenantId = getUserTenantId(u);
      const uComp = String(u.company || '').trim().toLowerCase();
      const sameTenant = effectiveTenantId
        ? (uTenantId === effectiveTenantId)
        : (cleanCompany ? (Boolean(uComp) && uComp === cleanCompany) : true);

      if (!sameTenant) continue;

      if (cleanAssigned && uEmail === cleanAssigned) {
        picked.add(u.user_id);
        continue;
      }

      const uRole = String(u.role || u.module_access?.role || '').trim().toLowerCase();
      const uDept = String(u.emp_department || u.department || '').trim().toLowerCase();
      const isHodOrAdmin = ['admin', 'masteradmin', 'hod', 'manager', 'hr', 'director', 'supervisor', 'owner'].some((r) => uRole.includes(r))
        || u.module_access?.is_master_admin === true
        || Boolean(u.module_access?.attendance?.approve || u.module_access?.attendance?.full);

      if (isHodOrAdmin) {
        if (!cleanDept || !uDept || uDept === cleanDept || uRole.includes('admin') || uRole.includes('masteradmin') || uRole === 'owner' || uRole.includes('hr')) {
          picked.add(u.user_id);
        }
      }
    }
    return [...picked];
  } catch {
    return [];
  }
}

/**
 * Atomic idempotent claim for cron / scheduled notifications so two cron invocations
 * or foreground + cron never spam the same notification twice.
 */
export async function claimNotificationEventKey(eventKey, { module = 'system', userId = null, title = '' } = {}) {
  const cleanKey = String(eventKey || '').trim().slice(0, 240);
  if (!cleanKey) return false;

  try {
    const admin = getAdminClient();
    if (admin) {
      const nowIso = new Date().toISOString();
      const { data: insertedRows, error } = await admin
        .from('notification_dispatch_logs')
        .upsert(
          {
            event_key: cleanKey,
            module,
            user_id: UUID_REGEX.test(String(userId || '')) ? String(userId) : null,
            title: String(title || '').slice(0, 200),
            dispatched_at: nowIso
          },
          { onConflict: 'event_key', ignoreDuplicates: true }
        )
        .select('event_key');
      if (!error && Array.isArray(insertedRows) && insertedRows.length > 0) {
        return true;
      }
      if (!error || error.code === '23505') {
        const { data: existing } = await admin
          .from('notification_dispatch_logs')
          .select('sent_count, failed_count, dispatched_at')
          .eq('event_key', cleanKey)
          .maybeSingle();
        if (
          existing &&
          Number(existing.sent_count || 0) === 0 &&
          Number(existing.failed_count || 0) > 0 &&
          existing.dispatched_at &&
          (Date.now() - new Date(existing.dispatched_at).getTime()) > 10 * 60 * 1000
        ) {
          await admin
            .from('notification_dispatch_logs')
            .update({ dispatched_at: nowIso })
            .eq('event_key', cleanKey);
          return true;
        }
        return false; // Already claimed/dispatched
      }
    }
  } catch {}

  // Graceful fallback for environments where migration 62 hasn't been applied yet
  try {
    let store = {};
    try {
      const txt = await fs.readFile(/*turbopackIgnore: true*/ DISPATCH_LOG_TMP, 'utf8');
      store = JSON.parse(txt || '{}');
    } catch {}
    if (store[cleanKey]) return false;
    store[cleanKey] = Date.now();
    // Prune older entries (> 3 days) to keep file tiny
    const cutoff = Date.now() - 3 * 24 * 60 * 60 * 1000;
    for (const [k, ts] of Object.entries(store)) {
      if (Number(ts) < cutoff) delete store[k];
    }
    await fs.writeFile(/*turbopackIgnore: true*/ DISPATCH_LOG_TMP, JSON.stringify(store), 'utf8');
    return true;
  } catch {
    return true;
  }
}

/**
 * Updates `notification_dispatch_logs` with actual sent_count, failed_count, and platforms
 * right after dispatch so every notification attempt has real delivery telemetry.
 */
export async function finalizeNotificationEventLog(eventKey, dispatchResult = {}) {
  const cleanKey = String(eventKey || '').trim().slice(0, 240);
  if (!cleanKey) return;
  try {
    const admin = getAdminClient();
    if (!admin) return;
    const sentCount = Number(dispatchResult?.sent || 0);
    const failedCount = Number(dispatchResult?.failed || 0);
    const platforms = [
      Number(dispatchResult?.fcmSent || 0) > 0 ? 'android' : null,
      Number(dispatchResult?.webPushSent || 0) > 0 ? 'web' : null,
      Number(dispatchResult?.desktopQueued || 0) > 0 ? 'windows' : null
    ].filter(Boolean);
    await admin
      .from('notification_dispatch_logs')
      .update({
        sent_count: sentCount,
        failed_count: failedCount,
        platforms
      })
      .eq('event_key', cleanKey);
  } catch {}
}
