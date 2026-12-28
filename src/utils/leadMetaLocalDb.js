'use client';

import {
  encryptLocalRecord,
  decryptLocalRecord,
  encryptLocalRecordsBatch,
  decryptLocalRecordsBatch
} from './localDbCrypto.js';

const DB_NAME = 'spc_lead_table_meta_local_db';
const DB_VERSION = 1;
const STORE_WORK = 'work_sessions';
const STORE_FIELD = 'field_assignments';
const STORE_META = 'sync_meta';

let cachedDb = null;
let openPromise = null;

export function buildLeadMetaScope(tenantId) {
  const raw = String(tenantId || '').trim();
  if (!raw) return 'default';
  const lower = raw.toLowerCase();
  if (
    lower.includes('nsmlr') ||
    lower.includes('nstl') ||
    lower.includes('swan') ||
    lower === 'tnt00002' ||
    lower === '00000000-0000-0000-0000-000000000001'
  ) {
    return 'swan';
  }
  if (
    lower.includes('supuja') ||
    lower === 'tnt00001' ||
    lower === '0a37b8e8-1c28-4e19-8891-951fc3f8f8af'
  ) {
    return 'supuja';
  }
  if (
    lower.includes('testing') ||
    lower === 'tnt00003' ||
    lower === '922d3e72-6588-457f-a562-4f1bdbf10d98'
  ) {
    return 'testing';
  }
  return lower;
}

function openLeadMetaDB() {
  if (typeof window === 'undefined' || !window.indexedDB) {
    return Promise.resolve(null);
  }
  if (cachedDb) {
    return Promise.resolve(cachedDb);
  }
  if (openPromise) {
    return openPromise;
  }

  openPromise = new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_WORK)) {
          const s = db.createObjectStore(STORE_WORK, { keyPath: 'key' });
          s.createIndex('scope', 'scope', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_FIELD)) {
          const s = db.createObjectStore(STORE_FIELD, { keyPath: 'key' });
          s.createIndex('scope', 'scope', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META, { keyPath: 'scope' });
        }
      };
      req.onsuccess = () => {
        cachedDb = req.result;
        cachedDb.onversionchange = () => {
          try {
            cachedDb?.close();
          } catch {}
          cachedDb = null;
          openPromise = null;
        };
        resolve(cachedDb);
      };
      req.onerror = () => {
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

function readAllByScope(store, scope) {
  return new Promise((resolve) => {
    try {
      const idx = store.index('scope');
      const req = idx.getAll(IDBKeyRange.only(scope));
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

function readMetaByScope(store, scope) {
  return new Promise((resolve) => {
    try {
      const req = store.get(scope);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function loadCachedLeadMeta(tenantId) {
  const scope = buildLeadMetaScope(tenantId);
  const empty = {
    scope,
    workMap: {},
    fieldMap: {},
    workLastSyncedAt: null,
    fieldLastSyncedAt: null
  };

  try {
    const db = await openLeadMetaDB();
    if (!db) return empty;

    const tx = db.transaction([STORE_WORK, STORE_FIELD, STORE_META], 'readonly');
    const [rawWorkRows, rawFieldRows, rawMeta] = await Promise.all([
      readAllByScope(tx.objectStore(STORE_WORK), scope),
      readAllByScope(tx.objectStore(STORE_FIELD), scope),
      readMetaByScope(tx.objectStore(STORE_META), scope)
    ]);

    // Decrypt outside the IDB transaction (Golden IDB Rule)
    const [workRows, fieldRows, meta] = await Promise.all([
      decryptLocalRecordsBatch(rawWorkRows, 'spc_lead_table_meta_local_db'),
      decryptLocalRecordsBatch(rawFieldRows, 'spc_lead_table_meta_local_db'),
      decryptLocalRecord(rawMeta, 'spc_lead_table_meta_local_db')
    ]);

    const workMap = {};
    for (const r of workRows) {
      if (r?.leadId && r?.data) workMap[r.leadId] = r.data;
    }
    const fieldMap = {};
    for (const r of fieldRows) {
      if (r?.leadId && r?.data) fieldMap[r.leadId] = r.data;
    }

    return {
      scope,
      workMap,
      fieldMap,
      workLastSyncedAt: meta?.workLastSyncedAt || null,
      fieldLastSyncedAt: meta?.fieldLastSyncedAt || null
    };
  } catch {
    return empty;
  }
}

async function upsertStoreMap(storeName, metaField, tenantId, map, syncedAt) {
  const scope = buildLeadMetaScope(tenantId);
  try {
    const db = await openLeadMetaDB();
    if (!db) return false;

    const entries = Object.entries(map || {});
    if (entries.length === 0 && !syncedAt) return true;

    const rawRecords = [];
    for (const [leadId, data] of entries) {
      if (!leadId || !data) continue;
      rawRecords.push({
        key: `${scope}::${leadId}`,
        scope,
        leadId: String(leadId),
        data
      });
    }

    // Encrypt records BEFORE opening readwrite tx (Golden IDB Rule)
    const encryptedRecords = rawRecords.length > 0
      ? await encryptLocalRecordsBatch(
          rawRecords,
          ['key', 'scope', 'leadId', 'updatedAt'],
          'spc_lead_table_meta_local_db'
        )
      : [];

    let encryptedMeta = null;
    if (syncedAt) {
      const rawExisting = await new Promise((resolve) => {
        try {
          const rtx = db.transaction(STORE_META, 'readonly');
          const req = rtx.objectStore(STORE_META).get(scope);
          req.onsuccess = () => resolve(req.result || null);
          req.onerror = () => resolve(null);
          rtx.onabort = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
      const existing = rawExisting
        ? await decryptLocalRecord(rawExisting, 'spc_lead_table_meta_local_db')
        : null;
      const nextMeta = {
        ...(existing || { scope }),
        scope,
        [metaField]: syncedAt,
        updatedAt: new Date().toISOString()
      };
      encryptedMeta = await encryptLocalRecord(
        nextMeta,
        ['scope', 'syncedAt', 'updatedAt'],
        'spc_lead_table_meta_local_db'
      );
    }

    if (encryptedRecords.length === 0 && !encryptedMeta) {
      return false; // Locked — skip writing plaintext
    }

    return await new Promise((resolve) => {
      try {
        const tx = db.transaction([storeName, STORE_META], 'readwrite');
        const store = tx.objectStore(storeName);
        const metaStore = tx.objectStore(STORE_META);

        for (const rec of encryptedRecords) {
          store.put(rec);
        }

        if (encryptedMeta) {
          metaStore.put(encryptedMeta);
        }

        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  } catch {
    return false;
  }
}

export function upsertCachedWorkSessions(tenantId, map, syncedAt) {
  return upsertStoreMap(STORE_WORK, 'workLastSyncedAt', tenantId, map, syncedAt);
}

export function upsertCachedFieldAssignments(tenantId, map, syncedAt) {
  return upsertStoreMap(STORE_FIELD, 'fieldLastSyncedAt', tenantId, map, syncedAt);
}

export function upsertSingleWorkSessionCache(tenantId, leadId, summary) {
  if (!leadId || !summary) return Promise.resolve(false);
  return upsertStoreMap(STORE_WORK, 'workLastSyncedAt', tenantId, { [leadId]: summary }, null);
}

export function upsertSingleFieldAssignmentCache(tenantId, leadId, summary) {
  if (!leadId || !summary) return Promise.resolve(false);
  return upsertStoreMap(STORE_FIELD, 'fieldLastSyncedAt', tenantId, { [leadId]: summary }, null);
}
