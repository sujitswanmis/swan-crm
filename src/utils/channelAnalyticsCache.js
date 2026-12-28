// Dedicated IndexedDB snapshot cache for the 4 Channel Analytics pages.
// Isolated from Leads IndexedDB and Party Workspace cache.
import { encryptLocalRecord, decryptLocalRecord } from './localDbCrypto.js';

const DB_NAME = 'crm_channel_analytics_v1';
const DB_VERSION = 1;
const STORE_NAME = 'snapshots';
const KEEP_KEYS = ['savedAt', 'day'];
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 40;
const OPEN_TIMEOUT_MS = 1200;

const memoryCache = new Map();
let databasePromise = null;

function istDay() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

function isUsable(entry, { requireSameDay = false } = {}) {
  return Boolean(
    entry &&
    entry.data?.success &&
    (!requireSameDay || entry.day === istDay()) &&
    Number.isFinite(entry.savedAt) &&
    Date.now() >= entry.savedAt &&
    Date.now() - entry.savedAt <= MAX_AGE_MS
  );
}

function setMemory(cacheKey, entry) {
  memoryCache.delete(cacheKey);
  memoryCache.set(cacheKey, entry);
  if (memoryCache.size > MAX_ENTRIES) {
    memoryCache.delete(memoryCache.keys().next().value);
  }
}

function openDatabase() {
  if (typeof window === 'undefined' || !window.indexedDB) {
    return Promise.resolve(null);
  }
  if (!databasePromise) {
    databasePromise = new Promise(resolve => {
      let settled = false;
      const finish = db => {
        if (settled) {
          db?.close();
          return;
        }
        settled = true;
        window.clearTimeout(timer);
        resolve(db);
      };
      const timer = window.setTimeout(() => finish(null), OPEN_TIMEOUT_MS);
      try {
        const request = window.indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME);
          }
        };
        request.onsuccess = () => {
          const db = request.result;
          db.onversionchange = () => {
            db.close();
            databasePromise = null;
          };
          finish(db);
        };
        request.onerror = () => finish(null);
        request.onblocked = () => finish(null);
      } catch {
        finish(null);
      }
    });
  }
  return databasePromise;
}

export function getMemoryChannelAnalytics(cacheKey, opts = {}) {
  const entry = memoryCache.get(cacheKey);
  if (!isUsable(entry, opts)) {
    if (entry && (!opts.requireSameDay || entry.day !== istDay())) memoryCache.delete(cacheKey);
    return null;
  }
  return entry;
}

export async function readChannelAnalyticsCache(cacheKey, opts = {}) {
  if (!cacheKey) return null;
  const mem = getMemoryChannelAnalytics(cacheKey, opts);
  if (mem) return mem;

  try {
    const db = await openDatabase();
    if (!db) return null;
    const raw = await new Promise(resolve => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(cacheKey);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    if (!raw) return null;
    const entry = await decryptLocalRecord(raw, DB_NAME);
    if (!isUsable(entry, opts)) return null;
    setMemory(cacheKey, entry);
    return entry;
  } catch {
    return null;
  }
}

export async function writeChannelAnalyticsCache(cacheKey, data) {
  if (!cacheKey || !data?.success) return false;
  const entry = {
    savedAt: Date.now(),
    day: istDay(),
    watermark: data.watermark || null,
    data,
  };
  setMemory(cacheKey, entry);

  try {
    const db = await openDatabase();
    if (!db) return false;
    const encrypted = await encryptLocalRecord(entry, KEEP_KEYS, DB_NAME);
    if (!encrypted) return false;
    return await new Promise(resolve => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        store.put(encrypted, cacheKey);

        const keysReq = store.getAllKeys();
        keysReq.onsuccess = () => {
          const keys = keysReq.result || [];
          if (keys.length <= MAX_ENTRIES) return;
          const allReq = store.getAll();
          allReq.onsuccess = () => {
            const values = allReq.result || [];
            const rows = keys.map((key, idx) => ({
              key,
              savedAt: Number(values[idx]?.savedAt) || 0,
            }));
            rows.sort((a, b) => a.savedAt - b.savedAt);
            const excess = rows.length - MAX_ENTRIES;
            for (let i = 0; i < excess; i++) {
              store.delete(rows[i].key);
            }
          };
        };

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

export async function touchChannelAnalyticsCache(cacheKey, watermark = null) {
  if (!cacheKey) return false;
  const nowMs = Date.now();
  const today = istDay();
  const mem = memoryCache.get(cacheKey);
  if (mem) {
    const updated = {
      ...mem,
      savedAt: nowMs,
      day: today,
      watermark: watermark ?? mem.watermark ?? null,
    };
    setMemory(cacheKey, updated);
  }
  try {
    const db = await openDatabase();
    if (!db) return Boolean(mem);
    const rawExisting = await new Promise(resolve => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(cacheKey);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    if (!rawExisting) return Boolean(mem);
    const existing = await decryptLocalRecord(rawExisting, DB_NAME);
    if (!existing) return false;
    const updated = {
      ...existing,
      savedAt: nowMs,
      day: today,
      watermark: watermark ?? existing.watermark ?? null,
    };
    setMemory(cacheKey, updated);
    const encrypted = await encryptLocalRecord(updated, KEEP_KEYS, DB_NAME);
    if (!encrypted) return false;
    return await new Promise(resolve => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(encrypted, cacheKey);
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
