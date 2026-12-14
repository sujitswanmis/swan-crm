'use client';

/**
 * SPC Workspace — Compliance & Assets LocalDB (IndexedDB) + Incremental Delta Sync Engine
 * Dedicated isolated DB (`supuja_compliance_assets_localdb_v1`), tenant+scope isolated, 0ms instant hydration.
 */

const DB_NAME = 'supuja_compliance_assets_localdb_v1';
const DB_VERSION = 1;
const STORE_SNAPSHOTS = 'workspace_snapshots';
const META_LS_PREFIX = 'spc_compliance_assets_meta_v1_';

let cachedDb = null;
let openPromise = null;

function openComplianceLocalDb() {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  if (cachedDb) return Promise.resolve(cachedDb);
  if (openPromise) return openPromise;

  openPromise = new Promise((resolve) => {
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
        resolve(cachedDb);
      };
      req.onerror = () => {
        openPromise = null;
        resolve(null);
      };
      req.onblocked = () => {
        openPromise = null;
        resolve(null);
      };
    } catch {
      openPromise = null;
      resolve(null);
    }
  });

  return openPromise;
}

const SCOPE_PTR_PREFIX = 'spc_compliance_scope_ptr_v1_';

export function buildComplianceScopeKey(tenantId = 'default', userEmail = '') {
  const t = String(tenantId || 'default').trim().toLowerCase();
  const u = String(userEmail || 'anon').trim().toLowerCase();
  return `compliance_assets::${t}::${u}`;
}

export async function readComplianceLocalSnapshot(tenantId = 'default', userEmail = '') {
  const cleanEmail = String(userEmail || '').trim().toLowerCase();
  const primaryKey = buildComplianceScopeKey(tenantId, cleanEmail);
  let pointerKey = '';
  if (typeof window !== 'undefined' && cleanEmail) {
    try {
      const rawPtr = window.localStorage.getItem(`${SCOPE_PTR_PREFIX}${cleanEmail}`);
      const ptr = rawPtr ? JSON.parse(rawPtr) : null;
      if (ptr?.scopeKey && (!tenantId || tenantId === 'default' || ptr.tenantId === tenantId)) {
        pointerKey = ptr.scopeKey;
      }
    } catch {}
  }

  const candidateKeys = Array.from(new Set([primaryKey, pointerKey].filter(Boolean)));
  const db = await openComplianceLocalDb();
  if (!db) return null;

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

  for (const key of candidateKeys) {
    const rec = await readByKey(key);
    if (!rec?.data) continue;
    const savedEmail = String(rec.data?.actor?.email || '').trim().toLowerCase();
    if (cleanEmail && savedEmail && savedEmail !== cleanEmail) continue;
    return rec;
  }
  return null;
}

export async function saveComplianceLocalSnapshot(tenantId = 'default', userEmail = '', workspaceData = {}, serverSyncedAt = null) {
  if (typeof window === 'undefined' || !workspaceData) return false;
  const effectiveTenant = workspaceData.tenantId || tenantId || 'default';
  const effectiveEmail = String(workspaceData.actor?.email || userEmail || 'anon').trim().toLowerCase();
  const scopeKey = buildComplianceScopeKey(effectiveTenant, effectiveEmail);
  const syncedCursor = serverSyncedAt || workspaceData.serverSyncedAt || new Date().toISOString();

  const record = {
    scopeKey,
    tenantId: effectiveTenant,
    serverSyncedAt: syncedCursor,
    savedAt: new Date().toISOString(),
    data: {
      ...workspaceData,
      serverSyncedAt: syncedCursor,
    },
  };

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
  } catch {}

  const db = await openComplianceLocalDb();
  if (!db) return false;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_SNAPSHOTS, 'readwrite');
      tx.objectStore(STORE_SNAPSHOTS).put(record);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

function mergeDeltaRows(existing = [], incoming = [], { sortKey = null, sortDir = 'desc', excludeArchived = false, limit = 500 } = {}) {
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
    merged.sort((a, b) => {
      const av = String(a?.[sortKey] || '9999-99-99');
      const bv = String(b?.[sortKey] || '9999-99-99');
      const cmp = av.localeCompare(bv);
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
  if (actor.userId && asset.assigned_user_id && String(asset.assigned_user_id) === String(actor.userId)) return true;
  const actorCode = String(actor.empCode || '').trim().toUpperCase();
  if (actorCode && asset.assigned_emp_code && String(asset.assigned_emp_code).trim().toUpperCase() === actorCode) return true;
  const actorEmail = String(actor.email || '').trim().toLowerCase();
  if (actorEmail && asset.assigned_email && String(asset.assigned_email).trim().toLowerCase() === actorEmail) return true;
  return false;
}

function findInactiveEntry(asset, inactiveDirectory = {}) {
  if (!asset || !inactiveDirectory) return null;
  if (asset.assigned_user_id && inactiveDirectory[`uid:${asset.assigned_user_id}`]) {
    return inactiveDirectory[`uid:${asset.assigned_user_id}`];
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

  const mergedAssets = isSelfOnly
    ? mergeDeltaRows(currentState.assets, d.assets, { sortKey: 'assigned_at', sortDir: 'desc', excludeArchived: true, limit: 500 })
        .filter((a) => a.status === 'ASSIGNED' && isAssetOwnedByActor(a, actor))
    : mergeDeltaRows(currentState.assets, d.assets, { sortKey: 'created_at', sortDir: 'desc', excludeArchived: true, limit: 600 });

  const myAssets = mergedAssets.filter(
    (a) => a.status === 'ASSIGNED' && isAssetOwnedByActor(a, actor)
  );

  const inactiveDirectory = deltaPayload.inactiveDirectory || currentState.inactiveDirectory || {};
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
      : mergeDeltaRows(currentState.items, d.items, { sortKey: 'expiry_date', sortDir: 'asc', excludeArchived: true, limit: 600 }),
    renewals: isSelfOnly
      ? []
      : mergeDeltaRows(currentState.renewals, d.renewals, { sortKey: 'renewed_at', sortDir: 'desc', limit: 200 }),
    alertLogs: isSelfOnly
      ? []
      : mergeDeltaRows(currentState.alertLogs, d.alertLogs, { sortKey: 'sent_at', sortDir: 'desc', limit: 150 }),
    assets: mergedAssets,
    myAssets,
    custodyLogs: isSelfOnly
      ? []
      : mergeDeltaRows(currentState.custodyLogs, d.custodyLogs, { sortKey: 'created_at', sortDir: 'desc', limit: 250 }),
    maintenanceLogs: isSelfOnly
      ? []
      : mergeDeltaRows(currentState.maintenanceLogs, d.maintenanceLogs, { sortKey: 'service_date', sortDir: 'desc', limit: 200 }),
    auditLogs: isSelfOnly
      ? []
      : mergeDeltaRows(currentState.auditLogs, d.auditLogs, { sortKey: 'created_at', sortDir: 'desc', limit: 100 }),
    employees: Array.isArray(deltaPayload.employees) && deltaPayload.employees.length > 0
      ? deltaPayload.employees
      : (currentState.employees || []),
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

const DRAFTS_LS_PREFIX = 'spc_compliance_drafts_v1_';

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
  } catch {}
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
