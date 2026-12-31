'use client';

/**
 * Visitor & Gate Pass — Encrypted LocalDB (IndexedDB) + Incremental Delta Sync Engine
 * Dedicated isolated DB (`supuja_visitor_gate_pass_localdb_v1`), tenant+user scoped, 0ms hydration.
 */

import { decryptLocalRecord, encryptLocalRecord } from './localDbCrypto.js';

export const VGP_LOCAL_DB_NAME = 'supuja_visitor_gate_pass_localdb_v1';
const DB_VERSION = 1;
const STORE_SNAPSHOTS = 'workspace_snapshots';
const META_LS_PREFIX = 'spc_vgp_meta_v1_';
const SCOPE_PTR_PREFIX = 'spc_vgp_scope_ptr_v1_';
const KEEP_KEYS = ['scopeKey', 'tenantId', 'serverSyncedAt', 'savedAt'];

let cachedDb = null;
let openPromise = null;

function openVgpLocalDb() {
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
      const req = window.indexedDB.open(VGP_LOCAL_DB_NAME, DB_VERSION);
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

export function buildVgpScopeKey(tenantId = 'default', userEmail = '') {
  const t = String(tenantId || 'default').trim().toLowerCase();
  const u = String(userEmail || 'anon').trim().toLowerCase();
  return `vgp_v1::${t}::${u}`;
}

export async function readVgpLocalSnapshot(tenantId = 'default', userEmail = '') {
  if (typeof window === 'undefined' || !tenantId || tenantId === 'default') return null;
  const cleanEmail = String(userEmail || '').trim().toLowerCase();
  if (!cleanEmail) return null;
  const primaryKey = buildVgpScopeKey(tenantId, cleanEmail);
  const candidates = [primaryKey];
  try {
    const rawPtr = window.localStorage.getItem(`${SCOPE_PTR_PREFIX}${String(tenantId).toLowerCase()}`);
    const ptr = rawPtr ? JSON.parse(rawPtr) : null;
    if (ptr?.scopeKey && ptr.tenantId === tenantId && String(ptr.email || '').trim().toLowerCase() === cleanEmail) {
      candidates.push(ptr.scopeKey);
    }
  } catch {}

  const uniqueKeys = Array.from(new Set(candidates.filter(Boolean)));
  const db = await openVgpLocalDb();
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

  for (const key of uniqueKeys) {
    const raw = await readByKey(key);
    if (!raw) continue;
    const rec = await decryptLocalRecord(raw, VGP_LOCAL_DB_NAME);
    if (!rec?.data) continue;
    if (rec.data.tenantId !== tenantId) continue;
    const savedEmail = String(rec.data?.actor?.email || rec.hintEmail || '').trim().toLowerCase();
    if (!savedEmail || savedEmail !== cleanEmail) continue;
    return rec;
  }
  return null;
}

export async function saveVgpLocalSnapshot(tenantId = 'default', userEmail = '', workspaceData = {}, serverSyncedAt = null) {
  if (typeof window === 'undefined' || !workspaceData) return false;
  const effectiveTenant = workspaceData.tenantId || tenantId || 'default';
  if (!effectiveTenant || effectiveTenant === 'default') return false;
  const cleanHint = String(userEmail || '').trim().toLowerCase();
  const effectiveEmail = String(workspaceData.actor?.email || cleanHint || 'anon').trim().toLowerCase();
  const scopeKey = buildVgpScopeKey(effectiveTenant, effectiveEmail);
  const syncedCursor = serverSyncedAt || workspaceData.serverSyncedAt || new Date().toISOString();
  const savedAt = new Date().toISOString();

  const record = {
    scopeKey,
    tenantId: effectiveTenant,
    hintEmail: effectiveEmail,
    serverSyncedAt: syncedCursor,
    savedAt,
    data: {
      ...workspaceData,
      tenantId: effectiveTenant,
      serverSyncedAt: syncedCursor,
    },
  };

  const encrypted = await encryptLocalRecord(record, KEEP_KEYS, VGP_LOCAL_DB_NAME);
  if (!encrypted) return false;

  try {
    window.localStorage.setItem(`${META_LS_PREFIX}${scopeKey}`, JSON.stringify({ serverSyncedAt: syncedCursor, savedAt }));
    window.localStorage.setItem(
      `${SCOPE_PTR_PREFIX}${String(effectiveTenant).toLowerCase()}`,
      JSON.stringify({ scopeKey, tenantId: effectiveTenant, email: effectiveEmail, savedAt })
    );
  } catch {}

  const db = await openVgpLocalDb();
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

function toTs(row, key) {
  if (!row) return 0;
  const raw = key === 'updated_at' ? (row.updated_at || row.created_at) : row[key];
  const ms = raw ? Date.parse(String(raw)) : NaN;
  return Number.isFinite(ms) ? ms : 0;
}

export function mergeDeltaRows(existing = [], incoming = [], { sortKey = 'created_at', excludeArchived = false, limit = 500 } = {}) {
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

  const merged = Array.from(map.values()).sort((a, b) => toTs(b, sortKey) - toTs(a, sortKey));
  return limit > 0 && merged.length > limit ? merged.slice(0, limit) : merged;
}

export function applyVgpDelta(current = null, delta = null) {
  if (!current || !delta) return { nextState: current, changedCount: 0 };

  const visIn = Array.isArray(delta.visitorPasses) ? delta.visitorPasses : [];
  const empIn = Array.isArray(delta.employeePasses) ? delta.employeePasses : [];
  const matIn = Array.isArray(delta.materialPasses) ? delta.materialPasses : [];
  const movIn = Array.isArray(delta.movementLogs) ? delta.movementLogs : [];
  const audIn = Array.isArray(delta.auditLogs) ? delta.auditLogs : [];

  const changedCount = visIn.length + empIn.length + matIn.length + movIn.length + audIn.length + (delta.settings ? 1 : 0);

  const nextState = {
    ...current,
    serverSyncedAt: delta.serverSyncedAt || new Date().toISOString(),
    settings: delta.settings || current.settings,
    employees: Array.isArray(delta.employees) && delta.employees.length > 0 ? delta.employees : current.employees,
    visitorPasses: mergeDeltaRows(current.visitorPasses, visIn, { sortKey: 'created_at', excludeArchived: true, limit: 500 }),
    employeePasses: mergeDeltaRows(current.employeePasses, empIn, { sortKey: 'created_at', excludeArchived: true, limit: 500 }),
    materialPasses: mergeDeltaRows(current.materialPasses, matIn, { sortKey: 'created_at', excludeArchived: true, limit: 500 }),
    movementLogs: mergeDeltaRows(current.movementLogs, movIn, { sortKey: 'occurred_at', limit: 600 }),
    auditLogs: mergeDeltaRows(current.auditLogs, audIn, { sortKey: 'created_at', limit: 500 }),
  };

  return { nextState, changedCount };
}
