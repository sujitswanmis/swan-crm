'use client';

/**
 * Dedicated LocalDB (IndexedDB) + Delta Sync cache for AI Workspace modules:
 * - AI Assistant Chat (`new_swan_ai`): history sessions + my-models
 * - Knowledge Base (RAG) (`aiknowledgebase`): document metadata + `updated_at` delta sync
 * - AI Admin (`aiadmin`): users, models, and billing summary (NO raw API keys / secrets!)
 *
 * Strictly isolated from `offlineSync.js` (leads cache).
 * - L1: In-memory Map (0ms reads during tab switching)
 * - L2: IndexedDB `crm_ai_workspace_cache` v1 (0-spinner instant paint on reload / reopen)
 */

import { encryptLocalRecord, decryptLocalRecord } from './localDbCrypto.js';

const DB_NAME = 'crm_ai_workspace_cache';
const DB_VERSION = 1;
const STORE_NAME = 'snapshots';
const KEEP_KEYS = ['key', 'updatedAt', 'cursor'];
export const AI_CLOCK_SKEW_MS = 5 * 60 * 1000;

const memoryCache = new Map();
let dbPromise = null;

function openAiCacheDb() {
  if (typeof window === 'undefined' || !window.indexedDB) return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

export function normalizeAiScope(value, fallback = 'default') {
  const clean = String(value || '').trim().toLowerCase().replace(/[^a-z0-9_:@.-]/g, '_');
  return clean || fallback;
}

export function getAiCacheSync(key) {
  return memoryCache.get(key) || null;
}

export async function readAiCache(key) {
  if (!key) return null;
  const mem = memoryCache.get(key);
  if (mem) return mem;
  const db = await openAiCacheDb();
  if (!db) return null;
  const raw = await new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  if (!raw) return null;
  const record = await decryptLocalRecord(raw, DB_NAME);
  if (record) memoryCache.set(key, record);
  return record || null;
}

export async function writeAiCache(key, data, meta = {}) {
  if (!key) return null;
  const record = {
    key,
    data,
    cursor: meta.cursor ?? null,
    updatedAt: Date.now(),
    ...(meta.extra && typeof meta.extra === 'object' ? meta.extra : {}),
  };
  memoryCache.set(key, record);
  const db = await openAiCacheDb();
  if (!db) return record;
  const encrypted = await encryptLocalRecord(record, KEEP_KEYS, DB_NAME);
  if (!encrypted) return record;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(encrypted);
      tx.oncomplete = () => resolve(record);
      tx.onerror = () => resolve(record);
    } catch {
      resolve(record);
    }
  });
}

export async function deleteAiCache(key) {
  if (!key) return;
  memoryCache.delete(key);
  const db = await openAiCacheDb();
  if (!db) return;
  await new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function computeMaxTimestamp(rows = [], field = 'updated_at', fallback = null) {
  let bestMs = fallback ? (Date.parse(fallback) || 0) : 0;
  let bestIso = fallback || null;
  for (const row of rows) {
    const raw = row?.[field] || row?.created_at;
    if (!raw) continue;
    const ms = Date.parse(raw);
    if (Number.isFinite(ms) && ms > bestMs) {
      bestMs = ms;
      bestIso = new Date(ms).toISOString();
    }
  }
  return bestIso;
}

export function buildDeltaSinceCursor(cursorIso, skewMs = AI_CLOCK_SKEW_MS) {
  if (!cursorIso) return null;
  const ms = Date.parse(cursorIso);
  if (!Number.isFinite(ms) || ms <= 0) return null;
  return new Date(Math.max(0, ms - skewMs)).toISOString();
}

export function mergeRecordsById(existing = [], deltas = [], sortField = 'created_at') {
  const map = new Map();
  for (const row of existing) {
    if (row && row.id !== undefined && row.id !== null) map.set(String(row.id), row);
  }
  for (const row of deltas) {
    if (row && row.id !== undefined && row.id !== null) map.set(String(row.id), row);
  }
  const merged = Array.from(map.values());
  if (sortField) {
    merged.sort((a, b) => {
      const ta = Date.parse(a?.[sortField] || a?.updated_at || '') || 0;
      const tb = Date.parse(b?.[sortField] || b?.updated_at || '') || 0;
      return tb - ta;
    });
  }
  return merged;
}

// Defensive sanitizer: ensures no secret key ever enters IndexedDB.
export function sanitizeBillingSnapshotForCache(summary) {
  if (!summary || typeof summary !== 'object') return null;
  const safeWallet = summary.wallet ? { ...summary.wallet } : null;
  if (safeWallet) {
    delete safeWallet.openaiAdminKey;
    delete safeWallet.openai_admin_key;
  }
  return { ...summary, wallet: safeWallet };
}

export function aiCacheKeys() {
  return {
    chatHistory: (userId) => `chat_history:${normalizeAiScope(userId, 'guest')}`,
    chatModels: (userId) => `chat_models:${normalizeAiScope(userId, 'guest')}`,
    knowledgeDocs: (scope) => `knowledge_docs:${normalizeAiScope(scope)}`,
    adminUsers: (scope) => `ai_admin_users:${normalizeAiScope(scope)}`,
    adminModels: (scope) => `ai_admin_models:${normalizeAiScope(scope)}`,
    adminBilling: (scope, rangeKey) => `ai_admin_billing:${normalizeAiScope(scope)}:${normalizeAiScope(rangeKey, 'this_month')}`,
  };
}
