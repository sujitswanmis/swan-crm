'use client';

import { decryptLocalRecord, encryptLocalRecord } from './localDbCrypto.js';

const SNAPSHOTS = 'snapshots';
const SAVES = 'pending_saves';
const SNAPSHOTS_AAD = 'spc_monthly_health_checks:snapshots';
const SAVES_AAD = 'spc_monthly_health_checks:saves';
const SNAPSHOT_KEEP_KEYS = ['savedAt', 'startedAt', 'verifiedAt'];
const SAVE_KEEP_KEYS = ['ownerKey', 'slot', 'status', 'requestId'];
export const MONTHLY_HEALTH_OFFLINE_AGE_MS = 30 * 60 * 1000;
let connection;

function openDatabase() {
  if (typeof window === 'undefined' || !window.indexedDB) return Promise.resolve(null);
  if (!connection) {
    connection = new Promise(resolve => {
      let settled = false;
      const finish = db => {
        if (settled) { db?.close(); return; }
        settled = true;
        clearTimeout(timeout);
        resolve(db);
      };
      const timeout = setTimeout(() => finish(null), 1500);
      try {
        const request = window.indexedDB.open('spc_monthly_health_checks', 1);
        request.onupgradeneeded = () => {
          const db = request.result;
          db.createObjectStore(SNAPSHOTS);
          db.createObjectStore(SAVES, { keyPath: ['ownerKey', 'slot'] }).createIndex('owner', 'ownerKey');
        };
        request.onsuccess = () => {
          const db = request.result;
          db.onversionchange = () => { db.close(); connection = undefined; };
          finish(db);
        };
        request.onerror = () => finish(null);
        request.onblocked = () => finish(null);
      } catch { finish(null); }
    }).then(db => {
      if (!db) connection = undefined;
      return db;
    });
  }
  return connection;
}

async function transact(storeName, mode, work) {
  const db = await openDatabase();
  if (!db) return null;
  try {
    return await new Promise(resolve => {
      const tx = db.transaction(storeName, mode);
      let result;
      tx.oncomplete = () => resolve(result);
      tx.onabort = tx.onerror = () => resolve(null);
      work(tx.objectStore(storeName), value => { result = value; });
    });
  } catch { return null; }
}

export async function readMonthlyHealthSnapshot(key) {
  if (!key) return null;
  const raw = await transact(SNAPSHOTS, 'readonly', (store, finish) => {
    const request = store.get(key);
    request.onsuccess = () => finish(request.result || null);
  });
  if (!raw) return null;
  return (await decryptLocalRecord(raw, SNAPSHOTS_AAD)) || null;
}

export function isMonthlyHealthSnapshotFresh(snapshot, now = Date.now()) {
  return Boolean(snapshot && !snapshot.denied && now >= snapshot.savedAt && now - snapshot.savedAt <= MONTHLY_HEALTH_OFFLINE_AGE_MS);
}

export function mergeMonthlyHealthDelta(previous, response) {
  const entries = new Map(response.reset ? [] : (previous?.entries || []).map(entry => [entry.row.party_id, entry]));
  for (const id of response.removed) entries.delete(id);
  for (const entry of response.changed) entries.set(entry.row.party_id, entry);
  return {
    entries: [...entries.values()].sort((a, b) => {
      const aTime = Date.parse(a.row.partyCreatedAt) || 0;
      const bTime = Date.parse(b.row.partyCreatedAt) || 0;
      return bTime - aTime || a.row.party_id.localeCompare(b.row.party_id);
    }),
    startedAt: response.startedAt,
    verifiedAt: response.verifiedAt,
    savedAt: Date.now(),
  };
}

export async function writeMonthlyHealthSnapshot(key, snapshot) {
  if (!key) return null;
  const rawPrev = await transact(SNAPSHOTS, 'readonly', (store, finish) => {
    const request = store.get(key);
    request.onsuccess = () => finish(request.result || null);
  });
  const previous = rawPrev ? await decryptLocalRecord(rawPrev, SNAPSHOTS_AAD) : null;
  if (previous && previous.startedAt > snapshot.startedAt) {
    return previous;
  }
  const encrypted = await encryptLocalRecord(snapshot, SNAPSHOT_KEEP_KEYS, SNAPSHOTS_AAD);
  if (!encrypted) return null;
  const txResult = await transact(SNAPSHOTS, 'readwrite', (store, finish) => {
    const request = store.get(key);
    request.onsuccess = () => {
      const currentRaw = request.result;
      if (currentRaw && currentRaw.startedAt !== undefined && currentRaw.startedAt > snapshot.startedAt) {
        finish({ written: false });
        return;
      }
      store.put(encrypted, key);
      finish({ written: true });
    };
  });
  if (!txResult) return null;
  if (txResult.written) return snapshot;
  return readMonthlyHealthSnapshot(key);
}

export async function readMonthlyHealthPending(ownerKey) {
  if (!ownerKey) return [];
  const rawRows = await transact(SAVES, 'readonly', (store, finish) => {
    const request = store.index('owner').getAll(ownerKey);
    request.onsuccess = () => finish(request.result.filter(entry => !['synced', 'closed'].includes(entry.status)));
  });
  if (!Array.isArray(rawRows)) return rawRows;
  if (rawRows.length === 0) return [];
  const decrypted = await Promise.all(rawRows.map(row => decryptLocalRecord(row, SAVES_AAD)));
  return decrypted.filter(entry => entry && !['synced', 'closed'].includes(entry.status));
}

export async function stageMonthlyHealthSave(entry, replaceRequestId = null) {
  const slotKey = [entry.ownerKey, entry.slot];
  const rawPrev = await transact(SAVES, 'readonly', (store, finish) => {
    const request = store.get(slotKey);
    request.onsuccess = () => finish(request.result || null);
  });
  const previous = rawPrev ? await decryptLocalRecord(rawPrev, SAVES_AAD) : null;
  const guard = previous || rawPrev;
  if (guard && !['synced', 'closed'].includes(guard.status) &&
      (guard.requestId !== replaceRequestId || guard.status !== 'blocked')) {
    return { accepted: false };
  }
  const encrypted = await encryptLocalRecord(entry, SAVE_KEEP_KEYS, SAVES_AAD);
  if (!encrypted) return { accepted: false };
  return transact(SAVES, 'readwrite', (store, finish) => {
    const request = store.get(slotKey);
    request.onsuccess = () => {
      const current = request.result;
      if (current && !['synced', 'closed'].includes(current.status) &&
          (current.requestId !== replaceRequestId || current.status !== 'blocked')) {
        finish({ accepted: false });
        return;
      }
      store.put(encrypted);
      finish({ accepted: true });
    };
  });
}

export async function markMonthlyHealthSave(entry, status, error = '') {
  const slotKey = [entry.ownerKey, entry.slot];
  const rawLatest = await transact(SAVES, 'readonly', (store, finish) => {
    const request = store.get(slotKey);
    request.onsuccess = () => finish(request.result || null);
  });
  const latest = rawLatest ? await decryptLocalRecord(rawLatest, SAVES_AAD) : null;
  if (!latest || latest.requestId !== entry.requestId || ['synced', 'closed'].includes(latest.status) ||
      (status === 'pending' && latest.status === 'blocked')) {
    return false;
  }
  const encrypted = await encryptLocalRecord({ ...latest, status, error }, SAVE_KEEP_KEYS, SAVES_AAD);
  if (!encrypted) return false;
  return transact(SAVES, 'readwrite', (store, finish) => {
    const request = store.get(slotKey);
    request.onsuccess = () => {
      const current = request.result;
      if (current?.requestId !== entry.requestId || ['synced', 'closed'].includes(current.status) ||
          (status === 'pending' && current.status === 'blocked')) {
        finish(false);
        return;
      }
      store.put(encrypted);
      finish(true);
    };
  });
}
