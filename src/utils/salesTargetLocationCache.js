'use client';

import { enqueueOfflineAction } from '@/utils/offlineSync';
import {
  decryptLocalRecord,
  encryptLocalRecord,
  readSessionFastCache,
  writeSessionFastCache,
} from './localDbCrypto.js';

const DB_NAME = 'supuja_sales_target_locations_db';
const DB_VERSION = 1;
const STORE_SNAPSHOT = 'snapshots';
const SNAPSHOT_PREFIX = 'crm_sales_target_loc_snap_v1_';
const SNAPSHOT_KEEP_KEYS = ['scopeKey', 'savedAt', 'syncedAt', 'updatedAt'];

export const SALES_TARGET_LOCATIONS_UPDATED_EVENT = 'crm_sales_target_locations_updated';

function openLocalDb() {
  if (typeof window === 'undefined' || !window.indexedDB) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE_SNAPSHOT)) {
          db.createObjectStore(STORE_SNAPSHOT, { keyPath: 'scopeKey' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export function buildSalesTargetScopeKey(tenantId = 'default', branchCode = 'All') {
  return `${String(tenantId || 'default').trim()}:${String(branchCode || 'All').trim()}`;
}

export function getSalesTargetSnapshot(scopeKey = 'default:All') {
  if (typeof window === 'undefined') return null;
  try {
    const raw = readSessionFastCache(`${SNAPSHOT_PREFIX}${scopeKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function saveSalesTargetSnapshot(scopeKey = 'default:All', payload = {}) {
  if (typeof window === 'undefined') return;
  const record = {
    scopeKey,
    locations: Array.isArray(payload.locations) ? payload.locations : [],
    assignments: Array.isArray(payload.assignments) ? payload.assignments : [],
    targets: Array.isArray(payload.targets) ? payload.targets : [],
    lastSyncLocationsAt: payload.lastSyncLocationsAt || null,
    lastSyncAssignmentsAt: payload.lastSyncAssignmentsAt || null,
    lastSyncTargetsAt: payload.lastSyncTargetsAt || null,
    updatedAt: new Date().toISOString()
  };

  try {
    writeSessionFastCache(`${SNAPSHOT_PREFIX}${scopeKey}`, JSON.stringify(record));
  } catch (_) {}

  void (async () => {
    try {
      const encrypted = await encryptLocalRecord(record, SNAPSHOT_KEEP_KEYS, DB_NAME);
      if (!encrypted) return;
      const db = await openLocalDb();
      if (!db) return;
      const tx = db.transaction(STORE_SNAPSHOT, 'readwrite');
      tx.objectStore(STORE_SNAPSHOT).put(encrypted);
    } catch (_) {}
  })();
}

export async function readSalesTargetLocalDB(scopeKey = 'default:All') {
  const snap = getSalesTargetSnapshot(scopeKey);
  if (snap) return snap;

  const db = await openLocalDb();
  if (!db) return null;

  const raw = await new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_SNAPSHOT, 'readonly');
      const req = tx.objectStore(STORE_SNAPSHOT).get(scopeKey);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  if (!raw) return null;
  return (await decryptLocalRecord(raw, DB_NAME)) || null;
}

export function mergeDeltaRows(existing = [], incoming = []) {
  if (!Array.isArray(incoming) || incoming.length === 0) return existing || [];
  const map = new Map();
  (existing || []).forEach(r => {
    if (r?.id) map.set(r.id, r);
  });
  incoming.forEach(r => {
    if (r?.id) map.set(r.id, r);
  });
  return Array.from(map.values());
}

export function emitSalesTargetLocationsUpdated(detail = {}) {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(SALES_TARGET_LOCATIONS_UPDATED_EVENT, { detail }));
  } catch (_) {}
}

export async function queueOfflineSalesTargetAction(actionType, payload) {
  try {
    await enqueueOfflineAction({
      module: 'sales_target_locations',
      actionType,
      payload,
      queuedAt: new Date().toISOString()
    });
    return { queued: true };
  } catch (err) {
    return { queued: false, error: err?.message || 'Queue failed' };
  }
}
