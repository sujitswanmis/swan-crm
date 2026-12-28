'use client';

/**
 * SuPuja Creations CRM - Task Planner LocalDB & Delta Sync Cache Engine
 * High-speed IndexedDB client-side cache and offline persistence for Task Planner
 */

import {
  encryptLocalRecord,
  decryptLocalRecord,
  encryptLocalRecordsBatch,
  decryptLocalRecordsBatch
} from './localDbCrypto.js';

const DB_NAME = 'supuja_task_planner_cache';
const DB_VERSION = 1;
const TASK_ITEMS_AAD = 'supuja_task_planner_cache:items';
const SYNC_META_AAD = 'supuja_task_planner_cache:meta';
// Intentionally omits `employee_email` so no PII email is stored plaintext in IndexedDB.
const TASK_ITEM_KEEP_KEYS = ['id', 'tenant_id', 'planned_date', 'status', 'updated_at', 'is_deleted'];
const SYNC_META_KEEP_KEYS = ['scope', 'lastSyncedAt', 'updatedAt'];

async function readDecryptedTaskItem(db, id) {
  const raw = await new Promise((resolve) => {
    try {
      const tx = db.transaction('task_items', 'readonly');
      const req = tx.objectStore('task_items').get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
      tx.onabort = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  if (!raw) return null;
  return decryptLocalRecord(raw, TASK_ITEMS_AAD);
}

async function writeEncryptedTaskItem(db, updated) {
  const encrypted = await encryptLocalRecord(updated, TASK_ITEM_KEEP_KEYS, TASK_ITEMS_AAD);
  if (!encrypted) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction('task_items', 'readwrite');
      tx.objectStore('task_items').put(encrypted);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

let cachedDbInstance = null;
let dbOpenPromise = null;

/**
 * Initializes and returns a singleton reference to the Task Planner IndexedDB
 */
export function openTaskPlannerDB() {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }

  if (cachedDbInstance) {
    return Promise.resolve(cachedDbInstance);
  }

  if (dbOpenPromise) {
    return dbOpenPromise;
  }

  dbOpenPromise = new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = event.target.result;

        // Store 1: Task Items Store
        if (!db.objectStoreNames.contains('task_items')) {
          const store = db.createObjectStore('task_items', { keyPath: 'id' });
          store.createIndex('tenant_id', 'tenant_id', { unique: false });
          store.createIndex('employee_email', 'employee_email', { unique: false });
          store.createIndex('planned_date', 'planned_date', { unique: false });
          store.createIndex('status', 'status', { unique: false });
          store.createIndex('updated_at', 'updated_at', { unique: false });
        }

        // Store 2: Sync Metadata Store (tracks lastSyncedAt timestamp per user scope)
        if (!db.objectStoreNames.contains('sync_meta')) {
          db.createObjectStore('sync_meta', { keyPath: 'scope' });
        }
      };

      request.onsuccess = (event) => {
        cachedDbInstance = event.target.result;
        cachedDbInstance.onversionchange = () => {
          if (cachedDbInstance) {
            cachedDbInstance.close();
            cachedDbInstance = null;
            dbOpenPromise = null;
          }
        };
        resolve(cachedDbInstance);
      };

      request.onerror = (err) => {
        console.warn('Failed to open Task Planner LocalDB:', err);
        dbOpenPromise = null;
        resolve(null);
      };

      request.onblocked = () => {
        console.warn('Task Planner LocalDB open blocked.');
        dbOpenPromise = null;
        resolve(null);
      };
    } catch (e) {
      console.warn('Task Planner IndexedDB initialization exception:', e);
      dbOpenPromise = null;
      resolve(null);
    }
  });

  return dbOpenPromise;
}

/**
 * Helper to generate a consistent scope key per tenant and employee
 */
export function getTaskPlannerScopeKey(tenantId = '', employeeEmail = '') {
  const t = String(tenantId || 'default').trim().toLowerCase();
  const e = String(employeeEmail || 'all').trim().toLowerCase();
  return `${t}::${e}`;
}

/**
 * Get the last delta sync timestamp for a given scope
 */
export async function getLastSyncTimestamp(scopeKey) {
  try {
    const db = await openTaskPlannerDB();
    if (!db) return null;

    const raw = await new Promise((resolve) => {
      try {
        const tx = db.transaction('sync_meta', 'readonly');
        const request = tx.objectStore('sync_meta').get(scopeKey);
        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => resolve(null);
        tx.onabort = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    if (!raw) return null;
    const decrypted = await decryptLocalRecord(raw, SYNC_META_AAD);
    return decrypted?.lastSyncedAt || null;
  } catch (err) {
    console.warn('Error reading last sync timestamp:', err);
    return null;
  }
}

/**
 * Save the last delta sync timestamp for a given scope
 */
export async function setLastSyncTimestamp(scopeKey, timestamp) {
  try {
    const db = await openTaskPlannerDB();
    if (!db) return;

    const metaRecord = {
      scope: scopeKey,
      lastSyncedAt: timestamp,
      updatedAt: new Date().toISOString()
    };
    const encrypted = await encryptLocalRecord(metaRecord, SYNC_META_KEEP_KEYS, SYNC_META_AAD);
    if (!encrypted) return false;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction('sync_meta', 'readwrite');
        tx.objectStore('sync_meta').put(encrypted);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  } catch (err) {
    console.warn('Error saving last sync timestamp:', err);
  }
}

/**
 * Retrieve cached active tasks for current filters (Instant 0ms UI load)
 */
export async function getCachedTaskPlannerItems({
  tenantId = '',
  scopeKey = '',
  employeeEmail = '',
  date = null,
  startDate = null,
  endDate = null,
  status = null,
  requesterFilter = 'ALL',
  branchCode = null
} = {}) {
  try {
    const db = await openTaskPlannerDB();
    if (!db) return [];

    const rawRows = await new Promise((resolve) => {
      try {
        const tx = db.transaction('task_items', 'readonly');
        const request = tx.objectStore('task_items').getAll();
        request.onsuccess = () => resolve(request.result || []);
        request.onerror = () => resolve([]);
        tx.onabort = () => resolve([]);
      } catch {
        resolve([]);
      }
    });

    let rows = await decryptLocalRecordsBatch(rawRows, TASK_ITEMS_AAD);
    const cleanEmail = employeeEmail ? String(employeeEmail).trim().toLowerCase() : null;
    const cleanTenant = tenantId && tenantId !== 'ALL' && tenantId !== 'All' ? String(tenantId).trim().toLowerCase() : null;

    // Scope / Tenant isolation
    if (scopeKey) {
      rows = rows.filter(r => r.__scopeKey ? r.__scopeKey === scopeKey : (!cleanTenant || String(r.tenant_id || '').toLowerCase() === cleanTenant));
    } else if (cleanTenant) {
      rows = rows.filter(r => !r.tenant_id || String(r.tenant_id).toLowerCase() === cleanTenant);
    }

    // Filter by employee email if specified
    if (cleanEmail) {
      rows = rows.filter(r => r.employee_email && String(r.employee_email).trim().toLowerCase() === cleanEmail);
    }

    // Filter out soft-deleted (CANCELLED) unless specifically requested
    if (status && status !== 'ALL') {
      rows = rows.filter(r => r.status === status);
    } else {
      rows = rows.filter(r => r.status !== 'CANCELLED');
    }

    // Date / Range filters
    if (date) {
      rows = rows.filter(r => r.planned_date === date);
    } else if (startDate && endDate) {
      rows = rows.filter(r => r.planned_date >= startDate && r.planned_date <= endDate);
    } else if (startDate) {
      rows = rows.filter(r => r.planned_date >= startDate);
    }

    // Requester filter (Self vs Given by Others)
    if (requesterFilter === 'SELF') {
      rows = rows.filter(r => !r.requested_by_name || r.requested_by_name.trim() === '');
    } else if (requesterFilter === 'OTHERS') {
      rows = rows.filter(r => r.requested_by_name && r.requested_by_name.trim() !== '');
    } else if (requesterFilter && requesterFilter !== 'ALL') {
      const q = requesterFilter.toLowerCase();
      rows = rows.filter(r => (r.requested_by_name || '').toLowerCase().includes(q));
    }

    // Branch filter if not All
    if (branchCode && branchCode !== 'All' && branchCode !== 'ALL') {
      rows = rows.filter(r => !r.branch_code || r.branch_code === 'All' || r.branch_code === branchCode);
    }

    // Sort by planned_date asc, time_slot_start asc, created_at asc
    rows.sort((a, b) => {
      if (a.planned_date !== b.planned_date) {
        return String(a.planned_date || '').localeCompare(String(b.planned_date || ''));
      }
      if (a.time_slot_start !== b.time_slot_start) {
        return String(a.time_slot_start || '').localeCompare(String(b.time_slot_start || ''));
      }
      return String(a.created_at || '').localeCompare(String(b.created_at || ''));
    });

    return rows;
  } catch (err) {
    console.warn('Error reading from Task Planner LocalDB:', err);
    return [];
  }
}

/**
 * Retrieve cached soft-deleted tasks for Trash tab (Instant 0ms UI load)
 */
export async function getCachedDeletedTasks({
  tenantId = '',
  scopeKey = '',
  employeeEmail = '',
  branchCode = null
} = {}) {
  try {
    const db = await openTaskPlannerDB();
    if (!db) return [];

    const rawRows = await new Promise((resolve) => {
      try {
        const tx = db.transaction('task_items', 'readonly');
        const request = tx.objectStore('task_items').getAll();
        request.onsuccess = () => resolve(request.result || []);
        request.onerror = () => resolve([]);
        tx.onabort = () => resolve([]);
      } catch {
        resolve([]);
      }
    });

    const decrypted = await decryptLocalRecordsBatch(rawRows, TASK_ITEMS_AAD);
    let rows = decrypted.filter(r => r.status === 'CANCELLED');
    const cleanEmail = employeeEmail ? String(employeeEmail).trim().toLowerCase() : null;
    const cleanTenant = tenantId && tenantId !== 'ALL' && tenantId !== 'All' ? String(tenantId).trim().toLowerCase() : null;

    if (scopeKey) {
      rows = rows.filter(r => r.__scopeKey ? r.__scopeKey === scopeKey : (!cleanTenant || String(r.tenant_id || '').toLowerCase() === cleanTenant));
    } else if (cleanTenant) {
      rows = rows.filter(r => !r.tenant_id || String(r.tenant_id).toLowerCase() === cleanTenant);
    }

    if (cleanEmail) {
      rows = rows.filter(r => r.employee_email && String(r.employee_email).trim().toLowerCase() === cleanEmail);
    }

    if (branchCode && branchCode !== 'All' && branchCode !== 'ALL') {
      rows = rows.filter(r => !r.branch_code || r.branch_code === 'All' || r.branch_code === branchCode);
    }

    // Sort by updated_at descending
    rows.sort((a, b) => String(b.updated_at || b.created_at || '').localeCompare(String(a.updated_at || a.created_at || '')));
    return rows;
  } catch (err) {
    console.warn('Error reading deleted tasks from Task Planner LocalDB:', err);
    return [];
  }
}

/**
 * Bulk upsert tasks into LocalDB (used during initial load, full refresh, and delta sync)
 */
export async function saveTaskPlannerItemsToCache(items = [], scopeKey = '', lastSyncedAt = null, replaceScope = false) {
  const safeItems = Array.isArray(items) ? items : [];
  if (safeItems.length === 0 && !(scopeKey && (lastSyncedAt || replaceScope))) return true;

  try {
    const db = await openTaskPlannerDB();
    if (!db) return false;

    const preparedItems = safeItems
      .filter(i => i && i.id)
      .map(item => (scopeKey ? { ...item, __scopeKey: scopeKey } : item));
    const incomingIds = new Set(preparedItems.map(i => i.id));

    let idsToDelete = [];
    if (replaceScope && scopeKey) {
      const rawExisting = await new Promise((resolve) => {
        try {
          const tx = db.transaction('task_items', 'readonly');
          const req = tx.objectStore('task_items').getAll();
          req.onsuccess = () => resolve(req.result || []);
          req.onerror = () => resolve([]);
          tx.onabort = () => resolve([]);
        } catch {
          resolve([]);
        }
      });
      const existing = await decryptLocalRecordsBatch(rawExisting, TASK_ITEMS_AAD);
      for (const row of existing) {
        const belongsToScope = row.__scopeKey ? row.__scopeKey === scopeKey : true;
        if (belongsToScope && !row.__offline_pending && !incomingIds.has(row.id)) {
          idsToDelete.push(row.id);
        }
      }
    }

    const encryptedItems = preparedItems.length > 0
      ? await encryptLocalRecordsBatch(preparedItems, TASK_ITEM_KEEP_KEYS, TASK_ITEMS_AAD)
      : [];
    // If locked in real browser mode, refuse to write plaintext or delete existing rows.
    if (preparedItems.length > 0 && encryptedItems.length === 0) return false;

    let encryptedMeta = null;
    if (scopeKey && lastSyncedAt) {
      encryptedMeta = await encryptLocalRecord(
        {
          scope: scopeKey,
          lastSyncedAt,
          updatedAt: new Date().toISOString()
        },
        SYNC_META_KEEP_KEYS,
        SYNC_META_AAD
      );
    }

    return new Promise((resolve) => {
      try {
        const tx = db.transaction(['task_items', 'sync_meta'], 'readwrite');
        const itemStore = tx.objectStore('task_items');
        const metaStore = tx.objectStore('sync_meta');
        for (const id of idsToDelete) {
          itemStore.delete(id);
        }
        for (const encItem of encryptedItems) {
          itemStore.put(encItem);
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
  } catch (err) {
    console.warn('Error saving tasks to LocalDB cache:', err);
    return false;
  }
}

/**
 * Optimistic local save for add/edit operations (Immediate 0ms response)
 */
export async function optimisticSaveTaskLocally(task, scopeKey = '') {
  if (!task || !task.id) return null;

  try {
    const db = await openTaskPlannerDB();
    if (!db) return null;

    const updated = {
      ...task,
      ...(scopeKey ? { __scopeKey: scopeKey } : {}),
      updated_at: task.updated_at || new Date().toISOString()
    };
    const saved = await writeEncryptedTaskItem(db, updated);
    return saved ? updated : null;
  } catch (err) {
    console.warn('Error optimistically saving task locally:', err);
    return null;
  }
}

/**
 * Atomically replace a temporary offline task ID with the persisted server task record
 */
export async function replaceLocalTaskId(tempId, serverTask, scopeKey = '') {
  if (!serverTask || !serverTask.id) return null;

  try {
    const db = await openTaskPlannerDB();
    if (!db) return null;

    const cleanServerTask = {
      ...serverTask,
      ...(scopeKey ? { __scopeKey: scopeKey } : {}),
      __offline_pending: false
    };
    const encrypted = await encryptLocalRecord(cleanServerTask, TASK_ITEM_KEEP_KEYS, TASK_ITEMS_AAD);
    if (!encrypted) return null;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction('task_items', 'readwrite');
        const store = tx.objectStore('task_items');
        if (tempId && tempId !== serverTask.id) {
          store.delete(tempId);
        }
        store.put(encrypted);
        tx.oncomplete = () => resolve(cleanServerTask);
        tx.onerror = () => resolve(null);
        tx.onabort = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  } catch (err) {
    console.warn('Error replacing temporary local task ID:', err);
    return null;
  }
}

/**
 * Optimistic local status update (e.g. toggle Planned -> In Progress -> Completed)
 */
export async function optimisticUpdateStatusLocally(id, newStatus, notes = '', actualMinutes = null) {
  if (!id) return false;

  try {
    const db = await openTaskPlannerDB();
    if (!db) return false;

    const item = await readDecryptedTaskItem(db, id);
    if (!item) return false;

    const nowIso = new Date().toISOString();
    const updated = {
      ...item,
      status: newStatus,
      updated_at: nowIso
    };

    if (notes) updated.notes = notes;
    if (actualMinutes !== null) updated.actual_minutes = parseInt(actualMinutes, 10);
    if (newStatus === 'COMPLETED' && !updated.completed_at) {
      updated.completed_at = nowIso;
    } else if (newStatus !== 'COMPLETED') {
      updated.completed_at = null;
    }

    return writeEncryptedTaskItem(db, updated);
  } catch (err) {
    console.warn('Error updating status locally:', err);
    return false;
  }
}

/**
 * Optimistic local carry forward
 */
export async function optimisticCarryForwardLocally(id, targetDate) {
  if (!id || !targetDate) return false;

  try {
    const db = await openTaskPlannerDB();
    if (!db) return false;

    const item = await readDecryptedTaskItem(db, id);
    if (!item) return false;

    const updated = {
      ...item,
      planned_date: targetDate,
      status: 'CARRIED_FORWARD',
      carry_forward_count: (item.carry_forward_count || 0) + 1,
      updated_at: new Date().toISOString()
    };

    return writeEncryptedTaskItem(db, updated);
  } catch (err) {
    console.warn('Error carrying forward task locally:', err);
    return false;
  }
}

/**
 * Optimistic local soft delete (Move to Trash)
 */
export async function optimisticSoftDeleteLocally(id) {
  if (!id) return false;

  try {
    const db = await openTaskPlannerDB();
    if (!db) return false;

    const item = await readDecryptedTaskItem(db, id);
    if (!item) return false;

    const updated = {
      ...item,
      status: 'CANCELLED',
      updated_at: new Date().toISOString()
    };

    return writeEncryptedTaskItem(db, updated);
  } catch (err) {
    console.warn('Error soft deleting task locally:', err);
    return false;
  }
}

/**
 * Optimistic local restore from Trash
 */
export async function optimisticRestoreLocally(id) {
  if (!id) return false;

  try {
    const db = await openTaskPlannerDB();
    if (!db) return false;

    const item = await readDecryptedTaskItem(db, id);
    if (!item) return false;

    const updated = {
      ...item,
      status: 'PLANNED',
      updated_at: new Date().toISOString()
    };

    return writeEncryptedTaskItem(db, updated);
  } catch (err) {
    console.warn('Error restoring task locally:', err);
    return false;
  }
}

/**
 * Optimistic permanent deletion (Remove key from LocalDB)
 */
export async function optimisticPermanentDeleteLocally(id) {
  if (!id) return false;

  try {
    const db = await openTaskPlannerDB();
    if (!db) return false;

    const tx = db.transaction('task_items', 'readwrite');
    const store = tx.objectStore('task_items');
    store.delete(id);

    return new Promise((resolve) => {
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  } catch (err) {
    console.warn('Error permanently deleting task locally:', err);
    return false;
  }
}

/**
 * Clear all cached items for a reset
 */
export async function clearTaskPlannerCache() {
  try {
    const db = await openTaskPlannerDB();
    if (!db) return false;

    const tx = db.transaction(['task_items', 'sync_meta'], 'readwrite');
    tx.objectStore('task_items').clear();
    tx.objectStore('sync_meta').clear();

    return new Promise((resolve) => {
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  } catch (err) {
    console.warn('Error clearing Task Planner cache:', err);
    return false;
  }
}
