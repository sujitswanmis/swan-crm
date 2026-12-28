'use client';

/**
 * Dedicated LocalDB (IndexedDB) + `updated_at` Delta Sync cache for `tenant_products`.
 * Pattern matches existing *LocalDb.js helpers (strictly isolated from `offlineSync.js` leads cache).
 *
 * - L1: In-memory Map (0ms reads during Prev/Next lead navigation)
 * - L2: IndexedDB `crm_tenant_products_cache` v1 (0-spinner instant paint on F5 / reopen)
 * - Delta sync: `updated_at > cursor - 5 min` (handles clock skew & `is_active = false` updates)
 * - Hard-delete reconciliation: HEAD count check -> ID-only diff when remote count drops
 */

import { decryptLocalRecord, encryptLocalRecord } from './localDbCrypto.js';

const DB_NAME = 'crm_tenant_products_cache';
const DB_VERSION = 1;
const STORE_NAME = 'snapshots';
const PRODUCTS_KEEP_KEYS = ['savedAt', 'syncedAt', 'updatedAt', 'lastSyncedAt'];
const CLOCK_SKEW_TOLERANCE_MS = 5 * 60 * 1000;
const DEFAULT_SYNC_COOLDOWN_MS = 60 * 1000;
const PRODUCT_SELECT_COLS = 'id, name, sku, category, sub_category, is_active, company, tenant_id, updated_at';
const PAGE_SIZE = 1000;
const MAX_PAGES = 10;

const memoryCache = new Map();
const inFlightSyncs = new Map();

export function resolveCanonicalProductTenant(rawInput) {
  const raw = String(rawInput || '').trim();
  const lower = raw.toLowerCase();
  const swanAliases = new Set([
    '00000000-0000-0000-0000-000000000001',
    'new_swan_group', 'new swan', 'new swan group', 'nsg',
    'nstl', 'nstlp', 'nsmlr', 'swan agro', 'tnt00002',
    'nse-1', 'nse-2', 'nse-6', 'nscpl', 'nsacpl'
  ]);
  const supujaAliases = new Set([
    '0a37b8e8-1c28-4e19-8891-951fc3f8f8af',
    'e7d483b2-3fcb-4eb2-9d39-e932b7bb5ff4',
    'supuja_creations', 'supuja creations', 'supuja creation', 'tnt00001'
  ]);
  const testingAliases = new Set([
    '922d3e72-6588-457f-a562-4f1bdbf10d98',
    'testing_new_swan_group', 'testing new swan group', 'tnt00003'
  ]);

  if (swanAliases.has(lower) || lower.includes('new swan') || lower.includes('swan agro')) {
    return { key: 'New Swan Group', tenantId: '00000000-0000-0000-0000-000000000001' };
  }
  if (supujaAliases.has(lower) || lower.includes('supuja')) {
    return { key: 'SuPuja Creations', tenantId: '0a37b8e8-1c28-4e19-8891-951fc3f8f8af' };
  }
  if (testingAliases.has(lower) || lower.includes('testing new swan')) {
    return { key: 'Testing New Swan Group', tenantId: '922d3e72-6588-457f-a562-4f1bdbf10d98' };
  }
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw);
  return { key: raw, tenantId: isUuid ? raw : null };
}

export function isProductActiveFlag(product) {
  if (!product || typeof product !== 'object') return false;
  const val = product.is_active;
  if (val === true || val === 1) return true;
  if (typeof val === 'string') {
    const lower = val.trim().toLowerCase();
    return lower === 'true' || lower === '1' || lower === 'active';
  }
  return false;
}

function getCacheKey(tenantMeta) {
  return String(tenantMeta?.key || '').trim().toLowerCase();
}

function getProductRowKey(row) {
  if (row?.id !== undefined && row?.id !== null && String(row.id).trim() !== '') {
    return String(row.id);
  }
  const sku = String(row?.sku || '').trim().toUpperCase();
  if (sku) return `SKU:${sku}`;
  return `NAME:${String(row?.name || '').trim().toLowerCase()}`;
}

function computeMaxCursor(products = [], fallbackCursor = null) {
  let bestMs = fallbackCursor ? (Date.parse(fallbackCursor) || 0) : 0;
  let bestIso = fallbackCursor || null;
  for (const row of products) {
    const raw = row?.updated_at;
    if (!raw) continue;
    const ms = Date.parse(raw);
    if (Number.isFinite(ms) && ms > bestMs) {
      bestMs = ms;
      bestIso = raw;
    }
  }
  return bestIso;
}

function applyTenantScope(query, tenantMeta) {
  if (tenantMeta.tenantId) {
    return query.or(`company.ilike.${tenantMeta.key},tenant_id.eq.${tenantMeta.tenantId}`);
  }
  return query.ilike('company', tenantMeta.key);
}

function openDb() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readFromIdb(cacheKey) {
  const db = await openDb();
  if (!db) return null;
  const raw = await new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(cacheKey);
      req.onsuccess = () => {
        const val = req.result;
        db.close();
        resolve(val || null);
      };
      req.onerror = () => { db.close(); resolve(null); };
      tx.onabort = () => { db.close(); resolve(null); };
    } catch {
      try { db.close(); } catch {}
      resolve(null);
    }
  });
  if (!raw) return null;
  const decrypted = await decryptLocalRecord(raw, DB_NAME);
  return decrypted && Array.isArray(decrypted.products) ? decrypted : null;
}

async function writeToIdb(cacheKey, snapshot) {
  const encrypted = await encryptLocalRecord(snapshot, PRODUCTS_KEEP_KEYS, DB_NAME);
  if (!encrypted) return false;
  const db = await openDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(encrypted, cacheKey);
      tx.oncomplete = () => { db.close(); resolve(true); };
      tx.onerror = () => { db.close(); resolve(false); };
      tx.onabort = () => { db.close(); resolve(false); };
    } catch {
      try { db.close(); } catch {}
      resolve(false);
    }
  });
}

export function getCachedActiveProductsSync(tenantInput) {
  const meta = resolveCanonicalProductTenant(tenantInput);
  const cacheKey = getCacheKey(meta);
  if (!cacheKey) return null;
  const cached = memoryCache.get(cacheKey);
  if (!cached || !Array.isArray(cached.products)) return null;
  return cached.products.filter(isProductActiveFlag);
}

export async function readCachedTenantProductsSnapshot(tenantInput) {
  const meta = resolveCanonicalProductTenant(tenantInput);
  const cacheKey = getCacheKey(meta);
  if (!cacheKey) return null;
  const mem = memoryCache.get(cacheKey);
  if (mem && Array.isArray(mem.products)) return mem;
  const idb = await readFromIdb(cacheKey);
  if (idb) {
    memoryCache.set(cacheKey, idb);
    return idb;
  }
  return null;
}

async function fetchFullTenantProducts(supabase, tenantMeta) {
  const allRows = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    let q = supabase
      .from('tenant_products')
      .select(PRODUCT_SELECT_COLS)
      .order('updated_at', { ascending: true })
      .order('id', { ascending: true })
      .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
    q = applyTenantScope(q, tenantMeta);
    const { data, error } = await q;
    if (error) throw error;
    if (!Array.isArray(data) || data.length === 0) break;
    allRows.push(...data);
    if (data.length < PAGE_SIZE) break;
  }
  return allRows;
}

async function fetchAllTenantProductIds(supabase, tenantMeta) {
  const idSet = new Set();
  for (let page = 0; page < MAX_PAGES; page++) {
    let q = supabase
      .from('tenant_products')
      .select('id')
      .order('id', { ascending: true })
      .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
    q = applyTenantScope(q, tenantMeta);
    const { data, error } = await q;
    if (error) throw error;
    if (!Array.isArray(data) || data.length === 0) break;
    for (const r of data) {
      if (r?.id !== undefined && r?.id !== null) idSet.add(String(r.id));
    }
    if (data.length < PAGE_SIZE) break;
  }
  return idSet;
}

/**
 * Sync active/inactive `tenant_products` using L1 RAM + L2 IndexedDB + `updated_at` delta sync.
 * Returns only `is_active === true` products to callers while retaining inactive rows in cache
 * so deactivations sync accurately without full downloads.
 */
export async function syncTenantProductsDelta({
  supabase,
  tenantInput,
  forceFull = false,
  cooldownMs = DEFAULT_SYNC_COOLDOWN_MS,
  fallbackLoader = null,
  onCached = null
}) {
  const meta = resolveCanonicalProductTenant(tenantInput);
  const cacheKey = getCacheKey(meta);
  if (!cacheKey) {
    return { success: false, products: [], error: 'Tenant key missing.', mode: 'none', deltaCount: 0 };
  }

  const snapshot = await readCachedTenantProductsSnapshot(tenantInput);
  const hasCachedProducts = Boolean(snapshot && Array.isArray(snapshot.products) && snapshot.products.length > 0);
  if (hasCachedProducts && typeof onCached === 'function') {
    onCached(snapshot.products.filter(isProductActiveFlag), snapshot);
  }

  // Skip network call if synced very recently and not forcing full sync
  if (
    !forceFull &&
    hasCachedProducts &&
    snapshot.lastSyncedAt &&
    (Date.now() - snapshot.lastSyncedAt < cooldownMs)
  ) {
    return {
      success: true,
      products: snapshot.products.filter(isProductActiveFlag),
      mode: 'cache',
      deltaCount: 0,
      reconciled: false,
      lastSyncedAt: snapshot.lastSyncedAt
    };
  }

  // Reuse in-flight sync for this tenant to prevent duplicate/canceled calls
  if (!forceFull && inFlightSyncs.has(cacheKey)) {
    return inFlightSyncs.get(cacheKey);
  }

  const syncPromise = (async () => {
    try {
      const canUseRest = Boolean(supabase && typeof supabase.from === 'function');
      let nextProducts = null;
      let mode = 'full';
      let deltaCount = 0;
      let reconciled = false;

      if (canUseRest && !forceFull && hasCachedProducts && snapshot.cursor) {
        try {
          const cursorMs = Date.parse(snapshot.cursor);
          const safeSinceIso = Number.isFinite(cursorMs)
            ? new Date(Math.max(0, cursorMs - CLOCK_SKEW_TOLERANCE_MS)).toISOString()
            : snapshot.cursor;

          let countQuery = supabase
            .from('tenant_products')
            .select('id', { count: 'exact', head: true });
          countQuery = applyTenantScope(countQuery, meta);

          let deltaQuery = supabase
            .from('tenant_products')
            .select(PRODUCT_SELECT_COLS)
            .gt('updated_at', safeSinceIso)
            .order('updated_at', { ascending: true })
            .limit(PAGE_SIZE);
          deltaQuery = applyTenantScope(deltaQuery, meta);

          const [countRes, deltaRes] = await Promise.all([countQuery, deltaQuery]);
          if (countRes.error) throw countRes.error;
          if (deltaRes.error) throw deltaRes.error;

          const remoteCount = typeof countRes.count === 'number' ? countRes.count : null;
          const deltaRows = Array.isArray(deltaRes.data) ? deltaRes.data : [];
          deltaCount = deltaRows.length;

          const mergedMap = new Map();
          for (const existing of snapshot.products) {
            mergedMap.set(getProductRowKey(existing), existing);
          }
          for (const incoming of deltaRows) {
            const k = getProductRowKey(incoming);
            mergedMap.set(k, { ...(mergedMap.get(k) || {}), ...incoming });
          }

          if (remoteCount !== null && remoteCount < mergedMap.size) {
            // Hard delete detected in Settings > Product List -> reconcile IDs cleanly
            const remoteIds = await fetchAllTenantProductIds(supabase, meta);
            for (const [k, row] of mergedMap.entries()) {
              if (row?.id !== undefined && row?.id !== null && !remoteIds.has(String(row.id))) {
                mergedMap.delete(k);
              }
            }
            reconciled = true;
          } else if (remoteCount !== null && remoteCount > mergedMap.size) {
            // Missed inserts (e.g. >1000 delta rows or null updated_at) -> full refresh
            nextProducts = await fetchFullTenantProducts(supabase, meta);
            mode = 'full';
            deltaCount = nextProducts.length;
            reconciled = true;
          }

          if (!nextProducts) {
            nextProducts = Array.from(mergedMap.values());
            mode = 'delta';
          }
        } catch (_deltaErr) {
          nextProducts = null;
        }
      }

      if (!nextProducts && canUseRest) {
        try {
          const rows = await fetchFullTenantProducts(supabase, meta);
          if (Array.isArray(rows) && rows.length > 0) {
            nextProducts = rows;
            mode = 'full';
            deltaCount = rows.length;
          }
        } catch (_restErr) {
          nextProducts = null;
        }
      }

      if (!nextProducts && typeof fallbackLoader === 'function') {
        const fallbackRes = await fallbackLoader(meta);
        if (fallbackRes?.success && Array.isArray(fallbackRes.products)) {
          nextProducts = fallbackRes.products;
          mode = 'fallback';
          deltaCount = nextProducts.length;
        } else if (!hasCachedProducts) {
          return {
            success: false,
            products: [],
            error: fallbackRes?.error || 'Could not load active product list.',
            mode: 'error',
            deltaCount: 0,
            reconciled: false
          };
        }
      }

      if (!nextProducts) {
        if (hasCachedProducts) {
          return {
            success: true,
            products: snapshot.products.filter(isProductActiveFlag),
            mode: 'stale_cache',
            deltaCount: 0,
            reconciled: false,
            lastSyncedAt: snapshot.lastSyncedAt || null
          };
        }
        return {
          success: false,
          products: [],
          error: 'Could not load active product list.',
          mode: 'error',
          deltaCount: 0,
          reconciled: false
        };
      }

      const nextSnapshot = {
        tenantKey: meta.key,
        tenantId: meta.tenantId || null,
        products: nextProducts,
        cursor: computeMaxCursor(nextProducts, snapshot?.cursor || null),
        lastSyncedAt: Date.now()
      };
      memoryCache.set(cacheKey, nextSnapshot);
      await writeToIdb(cacheKey, nextSnapshot);

      return {
        success: true,
        products: nextProducts.filter(isProductActiveFlag),
        mode,
        deltaCount,
        reconciled,
        lastSyncedAt: nextSnapshot.lastSyncedAt
      };
    } finally {
      if (inFlightSyncs.get(cacheKey) === syncPromise) {
        inFlightSyncs.delete(cacheKey);
      }
    }
  })();

  if (!forceFull) {
    inFlightSyncs.set(cacheKey, syncPromise);
  }
  return syncPromise;
}

export async function clearTenantProductsCache(tenantInput) {
  const meta = resolveCanonicalProductTenant(tenantInput);
  const cacheKey = getCacheKey(meta);
  if (!cacheKey) return false;
  memoryCache.delete(cacheKey);
  const db = await openDb();
  if (!db) return true;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(cacheKey);
      tx.oncomplete = () => { db.close(); resolve(true); };
      tx.onerror = () => { db.close(); resolve(false); };
      tx.onabort = () => { db.close(); resolve(false); };
    } catch {
      try { db.close(); } catch {}
      resolve(false);
    }
  });
}
