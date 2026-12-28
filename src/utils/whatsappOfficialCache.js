// Official-only cache. No auth tokens, media URLs or provider credentials.
import {
  encryptLocalRecord,
  decryptLocalRecord,
  encryptLocalRecordsBatch,
  decryptLocalRecordsBatch,
} from './localDbCrypto.js';

const DB_NAME = 'spc_wa_official_operations';
const RECORD_KEEP_KEYS = ['scope', 'key', 'updated_at'];
const SNAPSHOT_KEEP_KEYS = ['savedAt', 'syncedAt', 'updatedAt'];

let opening;
const memory = new Map();
const prefix = 'wa.official.v1/';
function database() {
  if (typeof indexedDB === 'undefined') return Promise.reject(Error('Storage unavailable'));
  if (!opening) opening = new Promise((resolve,reject) => {
    const req = indexedDB.open(DB_NAME,1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('records',{keyPath:['scope','key']}).createIndex('scope','scope');
      req.result.createObjectStore('snapshots');
    };
    req.onblocked = req.onerror = () => reject(Error('Storage unavailable'));
    req.onsuccess = () => resolve(req.result);
  });
  return opening;
}

export function cacheScope(user,office,provider,page) {
  return user && office && provider ? prefix + JSON.stringify([user,office,provider,page]) : '';
}

export function fastSnapshot(scope) {
  if (!scope) return null;
  try { return memory.get(scope) || JSON.parse(sessionStorage.getItem(scope) || 'null'); }
  catch { return null; }
}

export function rememberSnapshot(scope,data) {
  if (!scope) return;
  if (memory.size >= 50) memory.delete(memory.keys().next().value);
  memory.set(scope,data);
  try { sessionStorage.setItem(scope,JSON.stringify(data)); } catch { /* Memory fallback. */ }
}

export async function readSnapshot(scope) {
  if (!scope) return null;
  try {
    const db = await database();
    const raw = await new Promise((resolve,reject) => {
      const tx = db.transaction(['records','snapshots']);
      const meta = tx.objectStore('snapshots').get(scope);
      const records = tx.objectStore('records').index('scope').getAll(scope);
      tx.oncomplete = () => resolve(meta.result ? { rawMeta: meta.result, rawRecords: records.result || [] } : null);
      tx.onerror = tx.onabort = reject;
    });
    if (!raw) return null;
    const decryptedMeta = await decryptLocalRecord(raw.rawMeta, DB_NAME);
    if (!decryptedMeta) return null;
    const decryptedRecords = await decryptLocalRecordsBatch(raw.rawRecords, DB_NAME);
    return { ...decryptedMeta, rows: decryptedRecords.map(r => r.value) };
  } catch { return null; }
}

export async function writeSnapshot(scope,meta,rows,replace = false) {
  if (!scope) return;
  try {
    const rowRecords = rows.map(row => ({ scope, key: row.key, value: row }));
    const encryptedMeta = await encryptLocalRecord(meta, SNAPSHOT_KEEP_KEYS, DB_NAME);
    if (meta !== null && meta !== undefined && !encryptedMeta) return;
    const encryptedRows = await encryptLocalRecordsBatch(rowRecords, RECORD_KEEP_KEYS, DB_NAME);
    if (rowRecords.length > 0 && encryptedRows.length !== rowRecords.length) return;
    const db = await database();
    await new Promise((resolve,reject) => {
      const tx = db.transaction(['records','snapshots'],'readwrite');
      tx.objectStore('snapshots').put(encryptedMeta,scope);
      const store = tx.objectStore('records');
      if (replace) {
        const idx = store.index('scope');
        const req = idx.openKeyCursor(IDBKeyRange.only(scope));
        req.onsuccess = () => {
          const cursor = req.result;
          if (cursor) {
            store.delete(cursor.primaryKey);
            cursor.continue();
          } else {
            for (const record of encryptedRows) store.put(record);
          }
        };
      } else {
        for (const record of encryptedRows) store.put(record);
      }
      tx.oncomplete = resolve;
      tx.onerror = tx.onabort = reject;
    });
  } catch { /* Private browsing or unavailable storage. */ }
}

export function mergeRecords(previous = [], incoming = [], activeIds = null, sortFn = null) {
  const active = Array.isArray(activeIds) ? new Set(activeIds.map(String)) : null;
  const map = new Map();
  for (const row of previous) {
    const id = String(row?.id ?? row?.key ?? '');
    if (id && (!active || active.has(id))) map.set(id, row);
  }
  for (const row of incoming) {
    const id = String(row?.id ?? row?.key ?? '');
    if (id && (!active || active.has(id))) map.set(id, row);
  }
  const merged = [...map.values()];
  return typeof sortFn === 'function' ? merged.sort(sortFn) : merged;
}

export async function applyDeltaSnapshot(scope, meta, deltaRows = [], activeIds = null) {
  if (!scope) return;
  try {
    const rowRecords = deltaRows
      .map(row => {
        const key = String(row?.id ?? row?.key ?? '');
        return key ? { scope, key, value: row } : null;
      })
      .filter(Boolean);
    const encryptedMeta = await encryptLocalRecord(meta, SNAPSHOT_KEEP_KEYS, DB_NAME);
    if (meta !== null && meta !== undefined && !encryptedMeta) return;
    const encryptedRows = await encryptLocalRecordsBatch(rowRecords, RECORD_KEEP_KEYS, DB_NAME);
    if (rowRecords.length > 0 && encryptedRows.length !== rowRecords.length) return;
    const db = await database();
    const active = Array.isArray(activeIds) ? new Set(activeIds.map(String)) : null;
    await new Promise((resolve, reject) => {
      const tx = db.transaction(['records', 'snapshots'], 'readwrite');
      tx.objectStore('snapshots').put(encryptedMeta, scope);
      const store = tx.objectStore('records');
      const writeRows = () => {
        for (const record of encryptedRows) {
          store.put(record);
        }
      };
      if (active) {
        const req = store.index('scope').openKeyCursor(IDBKeyRange.only(scope));
        req.onsuccess = () => {
          const cursor = req.result;
          if (cursor) {
            const key = Array.isArray(cursor.primaryKey) ? String(cursor.primaryKey[1]) : '';
            if (key && !active.has(key)) store.delete(cursor.primaryKey);
            cursor.continue();
          } else {
            writeRows();
          }
        };
      } else {
        writeRows();
      }
      tx.oncomplete = resolve;
      tx.onerror = tx.onabort = reject;
    });
  } catch { /* Private browsing or unavailable storage. */ }
}

export function mergeChat(previous,incoming) {
  const map = new Map(previous.map(row=>[row.key,row]));
  for (const row of incoming) {
    const old = map.get(row.key);
    if (!old || Date.parse(old.changed) <= Date.parse(row.changed)) map.set(row.key,row);
  }
  return [...map.values()].sort((a,b)=> Date.parse(b.at)-Date.parse(a.at) || b.key.localeCompare(a.key));
}

export function signalUpdate(scope) {
  if (!scope) return;
  try { localStorage.setItem(scope, String(Date.now())); } catch { /* Optional cross-tab notification. */ }
}
