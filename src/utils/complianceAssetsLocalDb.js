'use client';

/**
 * SPC Workspace — Compliance & Assets LocalDB (IndexedDB) + Incremental Delta Sync Engine
 * Dedicated isolated DB (`supuja_compliance_assets_localdb_v1`), tenant+scope isolated, 0ms instant hydration.
 */

import { decryptLocalRecord, encryptLocalRecord } from './localDbCrypto.js';

const DB_NAME = 'supuja_compliance_assets_localdb_v1';
const DB_VERSION = 1;
const STORE_SNAPSHOTS = 'workspace_snapshots';
const META_LS_PREFIX = 'spc_compliance_assets_meta_v1_';
const COMPLIANCE_KEEP_KEYS = ['scopeKey', 'tenantId', 'serverSyncedAt', 'savedAt'];

let cachedDb = null;
let openPromise = null;

function openComplianceLocalDb() {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  if (cachedDb) return Promise.resolve(cachedDb);
  if (openPromise) return openPromise;

  openPromise = new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(val);
    };
    const timer = setTimeout(() => {
      openPromise = null;
      finish(null);
    }, 800);
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
          db.createObjectStore(STORE_SNAPSHOTS, { keyPath: 'scopeKey' });
        }
      };
      req.onsuccess = (event) => {
        cachedDb = event.target.result;
        cachedDb.onversionchange = () => {
          if (cachedDb) {
            cachedDb.close();
            cachedDb = null;
            openPromise = null;
          }
        };
        finish(cachedDb);
      };
      req.onerror = () => {
        openPromise = null;
        finish(null);
      };
      req.onblocked = () => {
        openPromise = null;
        finish(null);
      };
    } catch {
      openPromise = null;
      finish(null);
    }
  });

  return openPromise;
}

const SCOPE_PTR_PREFIX = 'spc_compliance_scope_ptr_v1_';

export function buildComplianceScopeKey(tenantId = 'default', userEmail = '') {
  const t = String(tenantId || 'default').trim().toLowerCase();
  const u = String(userEmail || 'anon').trim().toLowerCase();
  return `compliance_assets_v3::${t}::${u}`;
}

export async function readComplianceLocalSnapshot(tenantId = 'default', userEmail = '') {
  const isDev = typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production';
  const cleanEmail = String(userEmail || '').trim().toLowerCase();
  if (!cleanEmail || !tenantId || tenantId === 'default') {
    if (isDev) console.debug('[ComplianceLocalDB] miss: missing-scope', { tenantId, hasEmail: Boolean(cleanEmail) });
    return null;
  }
  const primaryKey = buildComplianceScopeKey(tenantId, cleanEmail);
  let pointerKey = '';
  if (typeof window !== 'undefined') {
    try {
      const rawPtr = window.localStorage.getItem(`${SCOPE_PTR_PREFIX}${cleanEmail}`);
      const ptr = rawPtr ? JSON.parse(rawPtr) : null;
      if (ptr?.scopeKey && ptr.tenantId === tenantId && String(ptr.email || '').trim().toLowerCase() === cleanEmail) {
        pointerKey = ptr.scopeKey;
      }
    } catch {}
  }
  const candidateKeys = Array.from(new Set([primaryKey, pointerKey].filter(Boolean)));
  const db = await openComplianceLocalDb();
  if (!db) {
    if (isDev) console.debug('[ComplianceLocalDB] miss: db-unavailable-or-timeout');
    return null;
  }

  const readByKey = (key) =>
    new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_SNAPSHOTS, 'readonly');
        const req = tx.objectStore(STORE_SNAPSHOTS).get(key);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });

  let sawRecord = false;
  for (const key of candidateKeys) {
    const raw = await readByKey(key);
    if (!raw) continue;
    const rec = await decryptLocalRecord(raw, DB_NAME);
    if (!rec?.data) continue;
    sawRecord = true;
    const savedEmail = String(rec.data?.actor?.email || '').trim().toLowerCase();
    const savedHintEmail = String(rec.hintEmail || '').trim().toLowerCase();
    const emailMatches = savedEmail === cleanEmail || (savedHintEmail && savedHintEmail === cleanEmail);
    if (!emailMatches || rec.data.tenantId !== tenantId) {
      if (isDev) {
        console.debug('[ComplianceLocalDB] miss: identity-mismatch', {
          key,
          tenantMatch: rec.data.tenantId === tenantId,
          emailMatches,
        });
      }
      continue;
    }
    return rec;
  }
  if (isDev && !sawRecord) console.debug('[ComplianceLocalDB] miss: no-record', { candidateKeys });
  return null;
}

export async function saveComplianceLocalSnapshot(tenantId = 'default', userEmail = '', workspaceData = {}, serverSyncedAt = null) {
  if (typeof window === 'undefined' || !workspaceData) return false;
  const effectiveTenant = workspaceData.tenantId || tenantId || 'default';
  const cleanHintEmail = String(userEmail || '').trim().toLowerCase();
  const effectiveEmail = String(workspaceData.actor?.email || cleanHintEmail || 'anon').trim().toLowerCase();
  const scopeKey = buildComplianceScopeKey(effectiveTenant, effectiveEmail);
  const syncedCursor = serverSyncedAt || workspaceData.serverSyncedAt || new Date().toISOString();

  const record = {
    scopeKey,
    tenantId: effectiveTenant,
    hintEmail: cleanHintEmail || effectiveEmail,
    serverSyncedAt: syncedCursor,
    savedAt: new Date().toISOString(),
    data: {
      ...workspaceData,
      serverSyncedAt: syncedCursor,
    },
  };

  const encrypted = await encryptLocalRecord(record, COMPLIANCE_KEEP_KEYS, DB_NAME);
  if (!encrypted) return false;

  try {
    localStorage.setItem(
      `${META_LS_PREFIX}${scopeKey}`,
      JSON.stringify({ serverSyncedAt: syncedCursor, savedAt: record.savedAt })
    );
    if (effectiveEmail && effectiveEmail !== 'anon') {
      localStorage.setItem(
        `${SCOPE_PTR_PREFIX}${effectiveEmail}`,
        JSON.stringify({ scopeKey, tenantId: effectiveTenant, email: effectiveEmail, savedAt: record.savedAt })
      );
    }
    if (cleanHintEmail && cleanHintEmail !== 'anon' && cleanHintEmail !== effectiveEmail) {
      localStorage.setItem(
        `${SCOPE_PTR_PREFIX}${cleanHintEmail}`,
        JSON.stringify({ scopeKey, tenantId: effectiveTenant, email: cleanHintEmail, savedAt: record.savedAt })
      );
    }
  } catch {}

  const db = await openComplianceLocalDb();
  if (!db) return false;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_SNAPSHOTS, 'readwrite');
      tx.objectStore(STORE_SNAPSHOTS).put(encrypted);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

function toSortableTimestamp(row, sortKey) {
  if (!row) return null;
  const raw = sortKey === 'updated_at' ? (row.updated_at || row.created_at) : row[sortKey];
  if (raw === null || raw === undefined || raw === '') return null;
  const ms = Date.parse(String(raw));
  return Number.isFinite(ms) ? ms : null;
}

function mergeDeltaRows(existing = [], incoming = [], { sortKey = null, sortDir = 'desc', excludeArchived = false, limit = 0 } = {}) {
  const base = Array.isArray(existing) ? existing : [];
  const delta = Array.isArray(incoming) ? incoming : [];
  if (delta.length === 0) return base;

  const map = new Map();
  for (const row of base) {
    if (row?.id) map.set(row.id, row);
  }
  for (const row of delta) {
    if (!row?.id) continue;
    if (excludeArchived && row.is_archived) {
      map.delete(row.id);
    } else {
      map.set(row.id, row);
    }
  }

  let merged = Array.from(map.values());
  if (sortKey) {
    const isDateSort = /(?:_at|_date)$/i.test(sortKey);
    merged.sort((a, b) => {
      if (isDateSort) {
        const ams = toSortableTimestamp(a, sortKey);
        const bms = toSortableTimestamp(b, sortKey);
        if (ams === null && bms === null) return 0;
        if (ams === null) return 1;
        if (bms === null) return -1;
        return sortDir === 'asc' ? ams - bms : bms - ams;
      }
      const av = String(a?.[sortKey] || '');
      const bv = String(b?.[sortKey] || '');
      const cmp = av.localeCompare(bv, undefined, { numeric: true, sensitivity: 'base' });
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }

  if (limit && merged.length > limit) {
    merged = merged.slice(0, limit);
  }
  return merged;
}

function isAssetOwnedByActor(asset, actor = {}) {
  if (!asset) return false;
  if (actor.userId && asset.assigned_user_id) return String(asset.assigned_user_id) === String(actor.userId);
  const actorCode = String(actor.empCode || '').trim().toUpperCase();
  if (actorCode && asset.assigned_emp_code && String(asset.assigned_emp_code).trim().toUpperCase() === actorCode) return true;
  const actorEmail = String(actor.email || '').trim().toLowerCase();
  if (actorEmail && asset.assigned_email && String(asset.assigned_email).trim().toLowerCase() === actorEmail) return true;
  return false;
}

function findInactiveEntry(asset, inactiveDirectory = {}) {
  if (!asset || !inactiveDirectory) return null;
  if (asset.assigned_user_id) {
    return inactiveDirectory[`uid:${asset.assigned_user_id}`] || null;
  }
  const code = String(asset.assigned_emp_code || '').trim().toUpperCase();
  if (code && inactiveDirectory[`code:${code}`]) {
    return inactiveDirectory[`code:${code}`];
  }
  const em = String(asset.assigned_email || '').trim().toLowerCase();
  if (em && (inactiveDirectory[`email:${em}`] || inactiveDirectory[em])) {
    return inactiveDirectory[`email:${em}`] || inactiveDirectory[em];
  }
  return null;
}

export function applyComplianceAssetsDelta(currentState, deltaPayload) {
  if (!currentState || !deltaPayload) return currentState;
  const d = deltaPayload.delta || {};
  const actor = currentState.actor || {};
  const isSelfOnly = Boolean(currentState.perms?.selfOnly);

  const employees = Array.isArray(deltaPayload.employees) ? deltaPayload.employees : (currentState.employees || []);
  const inactiveDirectory = deltaPayload.inactiveDirectory || currentState.inactiveDirectory || {};
  const byUserId = new Map(employees.filter(user => user.user_id).map(user => [user.user_id, user]));
  const rows = isSelfOnly
    ? mergeDeltaRows(currentState.assets, d.assets, { sortKey: 'assigned_at', sortDir: 'desc', excludeArchived: true })
        .filter((a) => a.status === 'ASSIGNED' && isAssetOwnedByActor(a, actor))
    : mergeDeltaRows(currentState.assets, d.assets, { sortKey: 'updated_at', sortDir: 'desc', excludeArchived: true });

  // A profile edit doesn't change company_assets.updated_at. Refresh even on a zero-row delta.
  const mergedAssets = rows.map(row => {
    if (!row.assigned_user_id) return row;
    const holder = byUserId.get(row.assigned_user_id) || inactiveDirectory[`uid:${row.assigned_user_id}`];
    if (!holder) return row;
    const code = holder.emp_code || row.assigned_emp_code;
    const name = holder.emp_name || row.assigned_emp_name;
    if (row.assigned_emp_code === code && row.assigned_emp_name === name) return row;
    return { ...row, assigned_emp_code: code, assigned_emp_name: name };
  });

  const myAssets = mergedAssets.filter(
    (a) => a.status === 'ASSIGNED' && isAssetOwnedByActor(a, actor)
  );

  const exitClearanceAlerts = isSelfOnly
    ? []
    : mergedAssets
        .filter((a) => a.status === 'ASSIGNED' && findInactiveEntry(a, inactiveDirectory))
        .map((a) => ({
          asset: a,
          employeeInfo: findInactiveEntry(a, inactiveDirectory),
        }));

  const uniqCategories = (baseList = [], incomingList = []) => {
    const map = new Map();
    for (const v of [...(baseList || []), ...(incomingList || [])]) {
      const clean = String(v || '').trim();
      if (clean && !map.has(clean.toLowerCase())) map.set(clean.toLowerCase(), clean);
    }
    return Array.from(map.values());
  };

  const prevCats = currentState.customCategories || {};
  const nextCats = deltaPayload.customCategories || {};
  const prevByKind = prevCats.byKind || {};
  const nextByKind = nextCats.byKind || {};
  const allKinds = new Set([...Object.keys(prevByKind), ...Object.keys(nextByKind)]);
  const mergedByKind = {};
  for (const k of allKinds) {
    mergedByKind[k] = uniqCategories(prevByKind[k], nextByKind[k]);
  }

  return {
    ...currentState,
    serverSyncedAt: deltaPayload.serverSyncedAt || currentState.serverSyncedAt,
    items: isSelfOnly
      ? []
      : mergeDeltaRows(currentState.items, d.items, { sortKey: 'expiry_date', sortDir: 'asc', excludeArchived: true }),
    renewals: isSelfOnly
      ? []
      : mergeDeltaRows(currentState.renewals, d.renewals, { sortKey: 'renewed_at', sortDir: 'desc' }),
    alertLogs: isSelfOnly
      ? []
      : mergeDeltaRows(currentState.alertLogs, d.alertLogs, { sortKey: 'sent_at', sortDir: 'desc' }),
    assets: mergedAssets,
    myAssets,
    custodyLogs: isSelfOnly
      ? []
      : mergeDeltaRows(currentState.custodyLogs, d.custodyLogs, { sortKey: 'created_at', sortDir: 'desc' }),
    maintenanceLogs: isSelfOnly
      ? []
      : mergeDeltaRows(currentState.maintenanceLogs, d.maintenanceLogs, { sortKey: 'service_date', sortDir: 'desc' }),
    auditLogs: isSelfOnly
      ? []
      : mergeDeltaRows(currentState.auditLogs, d.auditLogs, { sortKey: 'created_at', sortDir: 'desc' }),
    employees,
    inactiveDirectory,
    exitClearanceAlerts,
    customCategories: {
      licenses: uniqCategories(prevCats.licenses, nextCats.licenses),
      contracts: uniqCategories(prevCats.contracts, nextCats.contracts),
      assets: uniqCategories(prevCats.assets, nextCats.assets),
      byKind: mergedByKind,
    },
  };
}

/* ============================================================================
 * LOCAL SAVED DRAFTS (Instant Partial-Form Save & Resume per Tenant + Tab)
 * ========================================================================== */

const DRAFTS_LS_PREFIX = 'spc_compliance_drafts_v2_';

function getDraftStorageKey(tenantId = 'default', scope = 'contracts') {
  const t = String(tenantId || 'default').trim().toLowerCase();
  const s = String(scope || 'contracts').trim().toLowerCase();
  return `${DRAFTS_LS_PREFIX}${t}::${s}`;
}

export function readComplianceDrafts(tenantId = 'default', scope = 'contracts') {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(getDraftStorageKey(tenantId, scope));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveComplianceDraft(tenantId = 'default', scope = 'contracts', payload = {}, label = '') {
  if (typeof window === 'undefined') return [];
  const list = readComplianceDrafts(tenantId, scope);
  const draftId = payload._draftId || `draft_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const nextEntry = {
    ...payload,
    _draftId: draftId,
    _draftLabel: String(label || payload.title || payload.asset_name || 'Untitled Draft').trim(),
    _savedAt: new Date().toISOString(),
  };
  const filtered = list.filter((d) => d._draftId !== draftId);
  const nextList = [nextEntry, ...filtered].slice(0, 30);
  try {
    window.localStorage.setItem(getDraftStorageKey(tenantId, scope), JSON.stringify(nextList));
  } catch { return null; }
  return nextList;
}

export function deleteComplianceDraft(tenantId = 'default', scope = 'contracts', draftId = '') {
  if (typeof window === 'undefined' || !draftId) return readComplianceDrafts(tenantId, scope);
  const nextList = readComplianceDrafts(tenantId, scope).filter((d) => d._draftId !== draftId);
  try {
    window.localStorage.setItem(getDraftStorageKey(tenantId, scope), JSON.stringify(nextList));
  } catch {}
  return nextList;
}
