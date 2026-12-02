'use client';

const SNAPSHOTS = 'snapshots';
const SAVES = 'pending_saves';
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

export function readMonthlyHealthSnapshot(key) {
  if (!key) return Promise.resolve(null);
  return transact(SNAPSHOTS, 'readonly', (store, finish) => {
    const request = store.get(key);
    request.onsuccess = () => finish(request.result || null);
  });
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

export function writeMonthlyHealthSnapshot(key, snapshot) {
  if (!key) return Promise.resolve(null);
  return transact(SNAPSHOTS, 'readwrite', (store, finish) => {
    const request = store.get(key);
    request.onsuccess = () => {
      const previous = request.result;
      if (previous && previous.startedAt > snapshot.startedAt) {
        finish(previous);
        return;
      }
      store.put(snapshot, key);
      finish(snapshot);
    };
  });
}

export function readMonthlyHealthPending(ownerKey) {
  if (!ownerKey) return Promise.resolve([]);
  return transact(SAVES, 'readonly', (store, finish) => {
    const request = store.index('owner').getAll(ownerKey);
    request.onsuccess = () => finish(request.result.filter(entry => !['synced', 'closed'].includes(entry.status)));
  });
}

export function stageMonthlyHealthSave(entry, replaceRequestId = null) {
  return transact(SAVES, 'readwrite', (store, finish) => {
    const request = store.get([entry.ownerKey, entry.slot]);
    request.onsuccess = () => {
      const previous = request.result;
      if (previous && !['synced', 'closed'].includes(previous.status) &&
          (previous.requestId !== replaceRequestId || previous.status !== 'blocked')) {
        finish({ accepted: false });
        return;
      }
      store.put(entry);
      finish({ accepted: true });
    };
  });
}

export function markMonthlyHealthSave(entry, status, error = '') {
  return transact(SAVES, 'readwrite', (store, finish) => {
    const request = store.get([entry.ownerKey, entry.slot]);
    request.onsuccess = () => {
      const latest = request.result;
      if (latest?.requestId !== entry.requestId || ['synced', 'closed'].includes(latest.status) ||
          (status === 'pending' && latest.status === 'blocked')) {
        finish(false);
        return;
      }
      store.put({ ...latest, status, error });
      finish(true);
    };
  });
}
