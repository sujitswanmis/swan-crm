// ============================================================================
// Read-Only LocalDB Registry & Scanner for Offline Sync Center
// ----------------------------------------------------------------------------
// NEVER modifies, upgrades, clears, or creates empty IndexedDB databases.
// Uses indexedDB.databases() to inspect ONLY databases that already exist,
// opens them in readonly mode without a version argument, and closes each
// handles immediately after reading counts and timestamps.
// ============================================================================

import {
  decryptLocalRecord,
  decryptLocalRecordsBatch,
  isLocalDbEncryptedEnvelope
} from './localDbCrypto.js';

export const LOCAL_DB_REGISTRY = [
  // Core CRM — each logical module is its own independent row (even when sharing one DB)
  {
    id: 'leads',
    label: 'Leads',
    shortLabel: 'Leads',
    category: 'Core CRM',
    tier: 'cloud',
    accessKeys: ['leads', 'callcenter', 'analytics', 'calladmin', 'aicallcenter'],
    dbName: 'supuja_crm_offline_db',
    recordStores: ['leads_cache'],
    metaStores: [],
    pendingStores: [],
    unitSingular: 'lead',
    unitPlural: 'leads',
    unitLabel: 'leads',
    note: 'Live cloud sync & realtime'
  },
  {
    id: 'delegations',
    label: 'Delegations',
    shortLabel: 'Delegations',
    category: 'Core CRM',
    tier: 'cloud',
    accessKeys: ['delegation'],
    dbName: 'supuja_crm_offline_db',
    recordStores: ['delegation_cache'],
    metaStores: [],
    pendingStores: [],
    unitSingular: 'task',
    unitPlural: 'tasks',
    unitLabel: 'tasks',
    note: 'Uses global upload queue'
  },
  {
    id: 'checklists',
    label: 'Checklists',
    shortLabel: 'Checklists',
    category: 'Core CRM',
    tier: 'slots',
    accessKeys: ['checklist'],
    dbName: 'supuja_crm_offline_db',
    recordStores: ['checklist_cache'],
    metaStores: [],
    pendingStores: [],
    unitSingular: 'slot',
    unitPlural: 'slots',
    unitLabel: 'slots',
    note: 'Assigned slots vs active templates'
  },
  // Sales & Channel Ops
  {
    id: 'party_workspace',
    label: 'Party Master',
    shortLabel: 'Party Master',
    category: 'Sales & Ops',
    tier: 'cloud',
    accessKeys: ['party', 'channel_ops'],
    dbName: 'crm_party_workspace_v1',
    recordStores: ['snapshots'],
    metaStores: ['snapshots'],
    pendingStores: [],
    unitSingular: 'party',
    unitPlural: 'parties',
    unitLabel: 'parties',
    note: '30m TTL + revision cache'
  },
  {
    id: 'task_planner',
    label: 'Task Planner',
    shortLabel: 'Task Planner',
    category: 'HR & Field',
    tier: 'cloud',
    accessKeys: ['task_planner'],
    dbName: 'supuja_task_planner_cache',
    recordStores: ['task_items'],
    metaStores: ['sync_meta'],
    pendingStores: [],
    unitSingular: 'task',
    unitPlural: 'tasks',
    unitLabel: 'tasks',
    note: 'Optimistic CRUD + global queue'
  },
  {
    id: 'recruiter',
    label: 'Recruiter Pipeline',
    shortLabel: 'Recruiter',
    category: 'HR & Field',
    tier: 'cloud',
    accessKeys: ['recruiter'],
    dbName: 'supuja_recruiter_cache',
    recordStores: ['records'],
    metaStores: ['sync'],
    pendingStores: [],
    unitSingular: 'record',
    unitPlural: 'records',
    unitLabel: 'records',
    note: '60s delta sync + global queue'
  },
  {
    id: 'sales_target_locations',
    label: 'Sales Target Locations',
    shortLabel: 'Sales Targets',
    category: 'Sales & Ops',
    tier: 'cache',
    accessKeys: ['sales_target_locations'],
    dbName: 'supuja_sales_target_locations_db',
    recordStores: ['snapshots'],
    metaStores: ['snapshots'],
    pendingStores: [],
    unitSingular: 'saved copy',
    unitPlural: 'saved copies',
    unitLabel: 'saved copies',
    note: 'Delta saved copies + global queue'
  },
  {
    id: 'monthly_health_checks',
    label: 'Monthly Health Checks',
    shortLabel: 'Health Checks',
    category: 'Sales & Ops',
    tier: 'cache',
    accessKeys: ['channel_ops', 'party'],
    dbName: 'spc_monthly_health_checks',
    recordStores: ['snapshots'],
    metaStores: ['snapshots'],
    pendingStores: ['pending_saves'],
    unitSingular: 'saved copy',
    unitPlural: 'saved copies',
    unitLabel: 'saved copies',
    note: 'Separate pending_saves store'
  },
  {
    id: 'tenant_products',
    label: 'Tenant Products Catalog',
    shortLabel: 'Products',
    category: 'Sales & Ops',
    tier: 'cache',
    accessKeys: ['settings', 'leads', 'party', 'channel_ops'],
    dbName: 'crm_tenant_products_cache',
    recordStores: ['snapshots'],
    metaStores: ['snapshots'],
    pendingStores: [],
    unitSingular: 'saved copy',
    unitPlural: 'saved copies',
    unitLabel: 'saved copies',
    note: 'Delta synced catalog'
  },
  {
    id: 'lead_meta',
    label: 'Lead Meta (Work & Field Links)',
    shortLabel: 'Lead Meta',
    category: 'Sales & Ops',
    tier: 'cache',
    accessKeys: ['leads'],
    dbName: 'spc_lead_table_meta_local_db',
    recordStores: ['work_sessions', 'field_assignments'],
    metaStores: ['sync_meta'],
    pendingStores: [],
    unitSingular: 'record',
    unitPlural: 'records',
    unitLabel: 'records',
    note: 'Work sessions & field assignments'
  },
  // HR & Field
  {
    id: 'attendance',
    label: 'Smart Attendance',
    shortLabel: 'Attendance',
    category: 'HR & Field',
    tier: 'cache',
    accessKeys: ['attendance'],
    dbName: 'spc_attendance_local_db',
    recordStores: ['att_caches'],
    metaStores: ['att_sync_meta'],
    pendingStores: [],
    unitSingular: 'saved copy',
    unitPlural: 'saved copies',
    unitLabel: 'saved copies',
    note: 'Punches use global queue'
  },
  {
    id: 'field_tasks',
    label: 'Field Force Tasks',
    shortLabel: 'Field Tasks',
    category: 'HR & Field',
    tier: 'cache',
    accessKeys: ['field_force'],
    dbName: 'spc_field_tasks_local_db',
    recordStores: ['tasks_scopes'],
    metaStores: ['meta_scopes'],
    pendingStores: [],
    unitSingular: 'saved view',
    unitPlural: 'saved views',
    unitLabel: 'saved views',
    note: 'Scope-wise delta merge'
  },
  // Finance & Compliance
  {
    id: 'finance_gst',
    label: 'Finance & GST',
    shortLabel: 'Finance GST',
    category: 'Finance & Legal',
    tier: 'cache',
    accessKeys: ['finance_gst'],
    dbName: 'supuja_finance_gst_localdb_v1',
    recordStores: ['workspace_snapshots'],
    metaStores: ['workspace_snapshots'],
    pendingStores: [],
    unitSingular: 'saved copy',
    unitPlural: 'saved copies',
    unitLabel: 'saved copies',
    note: 'Delta workspace copies'
  },
  {
    id: 'compliance_assets',
    label: 'Compliance & Assets',
    shortLabel: 'Compliance',
    category: 'Finance & Legal',
    tier: 'cache',
    accessKeys: ['compliance_assets'],
    dbName: 'supuja_compliance_assets_localdb_v1',
    recordStores: ['workspace_snapshots'],
    metaStores: ['workspace_snapshots'],
    pendingStores: [],
    localDraftPrefix: 'spc_compliance_drafts_v2_',
    unitSingular: 'saved copy',
    unitPlural: 'saved copies',
    unitLabel: 'saved copies',
    note: 'Separate localStorage drafts'
  },
  {
    id: 'visitor_gate_pass',
    label: 'Visitor & Gate Pass',
    shortLabel: 'Gate Pass',
    category: 'Finance & Legal',
    tier: 'cache',
    accessKeys: ['visitor_gate_pass'],
    dbName: 'supuja_visitor_gate_pass_localdb_v1',
    recordStores: ['workspace_snapshots'],
    metaStores: ['workspace_snapshots'],
    pendingStores: [],
    unitSingular: 'saved copy',
    unitPlural: 'saved copies',
    unitLabel: 'saved copies',
    note: 'Encrypted snapshot + delta sync'
  },
  // Communication & Telephony
  {
    id: 'call_contacts',
    label: 'Call Contacts',
    shortLabel: 'Call Contacts',
    category: 'Comms & AI',
    tier: 'cache',
    accessKeys: ['call_contacts', 'callcenter'],
    dbName: 'crm-call-contacts-v1',
    recordStores: ['private-pages'],
    metaStores: [],
    pendingStores: [],
    unitSingular: 'saved page',
    unitPlural: 'saved pages',
    unitLabel: 'saved pages',
    note: 'Revision pages + global queue'
  },
  {
    id: 'plivo_cdr',
    label: 'Call Admin CDR Cache',
    shortLabel: 'Plivo CDR',
    category: 'Comms & AI',
    tier: 'cache',
    accessKeys: ['calladmin'],
    dbName: 'crm-plivo-cdr-v1',
    recordStores: ['pages'],
    metaStores: [],
    pendingStores: [],
    unitSingular: 'saved page',
    unitPlural: 'saved pages',
    unitLabel: 'saved pages',
    note: '2m TTL encrypted page cache'
  },
  {
    id: 'whatsapp_official',
    label: 'WhatsApp Official Ops',
    shortLabel: 'WA Official',
    category: 'Comms & AI',
    tier: 'cache',
    accessKeys: ['whatsapp_official'],
    dbName: 'spc_wa_official_operations',
    recordStores: ['records'],
    metaStores: ['snapshots'],
    pendingStores: [],
    unitSingular: 'record',
    unitPlural: 'records',
    unitLabel: 'records',
    note: 'Delta record cache'
  },
  {
    id: 'whatsapp_logs',
    label: 'WhatsApp Message Logs',
    shortLabel: 'WA Logs',
    category: 'Comms & AI',
    tier: 'cache',
    accessKeys: ['whatsapp_official'],
    dbName: 'crm_whatsapp_api_logs_v1',
    recordStores: ['rows'],
    metaStores: ['metadata'],
    pendingStores: [],
    unitSingular: 'row',
    unitPlural: 'rows',
    unitLabel: 'rows',
    note: 'Scoped log pages'
  },
  {
    id: 'ai_workspace',
    label: 'AI Workspace & Knowledge',
    shortLabel: 'AI Workspace',
    category: 'Comms & AI',
    tier: 'cache',
    accessKeys: ['new_swan_ai', 'aiadmin', 'aiknowledgebase'],
    dbName: 'crm_ai_workspace_cache',
    recordStores: ['snapshots'],
    metaStores: ['snapshots'],
    pendingStores: [],
    unitSingular: 'saved copy',
    unitPlural: 'saved copies',
    unitLabel: 'saved copies',
    note: 'Delta cursor copies'
  },
  // Analytics
  {
    id: 'channel_analytics',
    label: 'Channel Analytics',
    shortLabel: 'Analytics',
    category: 'Analytics',
    tier: 'cache',
    accessKeys: ['analytics'],
    dbName: 'crm_channel_analytics_v1',
    recordStores: ['snapshots'],
    metaStores: ['snapshots'],
    pendingStores: [],
    unitSingular: 'saved copy',
    unitPlural: 'saved copies',
    unitLabel: 'saved copies',
    note: '24h TTL read cache'
  }
];

/**
 * Formats an entry count with clean singular/plural wording (e.g. "1 saved copy", "2 saved copies").
 */
export function formatModuleCountLabel(mod, count) {
  const n = Math.max(0, Number(count) || 0);
  const unit = n === 1
    ? (mod?.unitSingular || mod?.unitLabel || 'item')
    : (mod?.unitPlural || mod?.unitLabel || 'items');
  return `${n.toLocaleString('en-IN')} ${unit}`;
}

/**
 * Strict role-based visibility check so users only see modules they have access to.
 * Admins / Master Admins see all modules. Defaults closed when moduleAccess is omitted.
 */
export function isModuleVisibleForUser(entry, {
  moduleAccess = null,
  isAdmin = false,
  isMasterAdmin = false,
  hasLeadsAccess = false
} = {}) {
  if (!entry) return false;
  if (isAdmin || isMasterAdmin) return true;
  if (entry.id === 'leads') return Boolean(hasLeadsAccess || moduleAccess?.leads?.view === true);
  if (!moduleAccess || typeof moduleAccess !== 'object') return false;
  const keys = Array.isArray(entry.accessKeys) ? entry.accessKeys : [];
  return keys.some((key) => moduleAccess[key]?.view === true);
}

const TIMESTAMP_KEYS = [
  'lastSyncedAt',
  'serverSyncedAt',
  'syncedAt',
  'syncedThrough',
  'savedAt',
  'updatedAt',
  'updated_at',
  'timestamp'
];

function extractBestTimestampMs(value, depth = 0) {
  if (!value || depth > 2) return 0;
  let best = 0;
  if (typeof value !== 'object') return 0;
  for (const key of TIMESTAMP_KEYS) {
    const raw = value[key];
    if (typeof raw === 'number' && Number.isFinite(raw) && raw > 1_500_000_000_000) {
      if (raw > best) best = raw;
    } else if (typeof raw === 'string' && raw.length >= 8) {
      const parsed = Date.parse(raw);
      if (Number.isFinite(parsed) && parsed > best) best = parsed;
    }
  }
  if (best === 0 && value.meta && typeof value.meta === 'object') {
    best = Math.max(best, extractBestTimestampMs(value.meta, depth + 1));
  }
  if (best === 0 && value.data && typeof value.data === 'object' && !Array.isArray(value.data)) {
    best = Math.max(best, extractBestTimestampMs(value.data, depth + 1));
  }
  return best;
}

function countLocalStorageDrafts(prefix) {
  if (!prefix || typeof window === 'undefined') return 0;
  let total = 0;
  try {
    const ls = window.localStorage;
    if (!ls) return 0;
    for (let i = 0; i < ls.length; i++) {
      const key = ls.key(i);
      if (!key || !key.startsWith(prefix)) continue;
      try {
        const parsed = JSON.parse(ls.getItem(key) || 'null');
        if (Array.isArray(parsed)) total += parsed.length;
      } catch (_e) {}
    }
  } catch (_e) {}
  return total;
}

let cachedExistingDbNames = null;
let cachedExistingDbNamesAt = 0;

async function listExistingDbNames({ forceRefresh = false } = {}) {
  if (typeof window === 'undefined' || !('indexedDB' in window) || typeof window.indexedDB.databases !== 'function') {
    return null;
  }
  const now = Date.now();
  if (!forceRefresh && cachedExistingDbNames && (now - cachedExistingDbNamesAt) < 30000) {
    return cachedExistingDbNames;
  }
  const list = await window.indexedDB.databases();
  cachedExistingDbNames = new Set((list || []).map((d) => d?.name).filter(Boolean));
  cachedExistingDbNamesAt = now;
  return cachedExistingDbNames;
}

function inspectExistingDbReadonly(entry, timeoutMs = 5000) {
  return new Promise((resolve) => {
    let settled = false;
    let dbHandle = null;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (dbHandle) {
        try { dbHandle.close(); } catch (_e) {}
        dbHandle = null;
      }
      resolve(result);
    };

    const timer = setTimeout(() => {
      finish({ count: 0, pendingCount: 0, lastSyncedAt: null, error: 'timeout' });
    }, timeoutMs);

    try {
      // Open WITHOUT a version argument so we never trigger an upgrade or schema mutation.
      const req = window.indexedDB.open(entry.dbName);
      req.onupgradeneeded = () => {
        // Safety net: if a DB unexpectedly vanished between databases() and open(), abort cleanly.
        try { req.transaction?.abort(); } catch (_e) {}
      };
      req.onerror = () => {
        finish({ count: 0, pendingCount: 0, lastSyncedAt: null, error: 'unreadable' });
      };
      req.onblocked = () => {
        finish({ count: 0, pendingCount: 0, lastSyncedAt: null, error: 'blocked' });
      };
      req.onsuccess = () => {
        dbHandle = req.result;
        const available = new Set(Array.from(dbHandle.objectStoreNames || []));
        const recordStores = entry.recordStores.filter((s) => available.has(s));
        const pendingStores = entry.pendingStores.filter((s) => available.has(s));
        const metaStores = entry.metaStores.filter((s) => available.has(s));
        const allStores = Array.from(new Set([...recordStores, ...pendingStores, ...metaStores]));

        if (allStores.length === 0) {
          finish({ count: 0, pendingCount: 0, lastSyncedAt: null });
          return;
        }

        let count = 0;
        let pendingCount = 0;
        let bestTs = 0;
        const recordStoreDetails = {};

        try {
          const tx = dbHandle.transaction(allStores, 'readonly');

          for (const storeName of recordStores) {
            try {
              const cReq = tx.objectStore(storeName).count();
              cReq.onsuccess = () => {
                const n = Number(cReq.result) || 0;
                recordStoreDetails[storeName] = n;
                count += n;
              };
            } catch (_e) {}
          }

          for (const storeName of pendingStores) {
            try {
              const pReq = tx.objectStore(storeName).count();
              pReq.onsuccess = () => {
                pendingCount += Number(pReq.result) || 0;
              };
            } catch (_e) {}
          }

          for (const storeName of metaStores) {
            try {
              let inspected = 0;
              const curReq = tx.objectStore(storeName).openCursor();
              curReq.onsuccess = (ev) => {
                const cursor = ev.target.result;
                if (!cursor || inspected >= 40) return;
                inspected++;
                const ts = extractBestTimestampMs(cursor.value);
                if (ts > bestTs) bestTs = ts;
                cursor.continue();
              };
            } catch (_e) {}
          }

          tx.oncomplete = () => {
            finish({
              count,
              pendingCount,
              lastSyncedAt: bestTs > 0 ? new Date(bestTs).toISOString() : null,
              recordStoreDetails
            });
          };
          tx.onerror = () => finish({ count, pendingCount, lastSyncedAt: bestTs > 0 ? new Date(bestTs).toISOString() : null, error: 'tx_error' });
          tx.onabort = () => finish({ count, pendingCount, lastSyncedAt: bestTs > 0 ? new Date(bestTs).toISOString() : null, error: 'tx_abort' });
        } catch (_txErr) {
          finish({ count: 0, pendingCount: 0, lastSyncedAt: null, error: 'tx_exception' });
        }
      };
    } catch (_openErr) {
      finish({ count: 0, pendingCount: 0, lastSyncedAt: null, error: 'open_exception' });
    }
  });
}

/**
 * Scans all registered IndexedDB module caches without creating empty databases
 * or mutating any store. Returns a unified snapshot for OfflineSyncCenter.
 */
export async function scanAllLocalDbModules({ coreOverrides = null, filterFn = null } = {}) {
  const entries = typeof filterFn === 'function'
    ? LOCAL_DB_REGISTRY.filter(filterFn)
    : LOCAL_DB_REGISTRY;
  const result = {
    supported: false,
    scannedAt: new Date().toISOString(),
    activeDbCount: 0,
    totalDbCount: entries.length,
    totalPendingItems: 0,
    modules: []
  };

  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return result;
  }

  // Require indexedDB.databases() so we NEVER accidentally create empty ghost DBs.
  if (typeof window.indexedDB.databases !== 'function') {
    result.modules = entries.map((entry) => ({
      ...entry,
      exists: false,
      status: 'unknown',
      count: 0,
      rawCount: 0,
      pendingCount: countLocalStorageDrafts(entry.localDraftPrefix),
      lastSyncedAt: null
    }));
    result.totalPendingItems = result.modules.reduce((acc, m) => acc + (m.pendingCount || 0), 0);
    return result;
  }

  result.supported = true;
  let existingNames = new Set();
  try {
    const listed = await listExistingDbNames();
    if (!listed) throw new Error('unavailable');
    existingNames = listed;
  } catch (_e) {
    result.supported = false;
  }

  const modules = await Promise.all(
    entries.map(async (entry) => {
      const draftPending = countLocalStorageDrafts(entry.localDraftPrefix);
      const override = coreOverrides?.[entry.id] || null;
      // Fast path: when count is already supplied in memory (e.g. leads/delegations/checklists),
      // skip re-opening the 170MB+ IndexedDB!
      if (override && Number.isFinite(override.count) && entry.pendingStores.length === 0) {
        return {
          ...entry,
          exists: existingNames.has(entry.dbName),
          status: draftPending > 0 ? 'pending' : (override.count > 0 ? 'active' : 'empty'),
          count: override.count,
          rawCount: override.count,
          pendingCount: draftPending,
          lastSyncedAt: override.lastSyncedAt || null,
          error: null
        };
      }
      if (!existingNames.has(entry.dbName)) {
        return {
          ...entry,
          exists: false,
          status: draftPending > 0 ? 'pending' : 'not_cached',
          count: 0,
          rawCount: 0,
          pendingCount: draftPending,
          lastSyncedAt: null
        };
      }

      const info = await inspectExistingDbReadonly(entry);
      const effectiveCount = override && Number.isFinite(override.count)
        ? override.count
        : info.count;
      const effectiveLastSync = override?.lastSyncedAt || info.lastSyncedAt;
      const totalPending = (info.pendingCount || 0) + draftPending;
      const status = info.error
        ? 'error'
        : totalPending > 0
          ? 'pending'
          : effectiveCount > 0
            ? 'active'
            : 'empty';

      return {
        ...entry,
        exists: true,
        status,
        count: effectiveCount,
        rawCount: info.count,
        pendingCount: totalPending,
        lastSyncedAt: effectiveLastSync,
        error: info.error || null
      };
    })
  );

  result.modules = modules;
  result.activeDbCount = modules.filter((m) => m.exists && (m.count > 0 || m.pendingCount > 0)).length;
  result.totalPendingItems = modules.reduce((acc, m) => acc + (m.pendingCount || 0), 0);
  return result;
}

function openExistingDbReadonlySafe(dbName, existingNames, work, timeoutMs = 5000) {
  if (!existingNames.has(dbName)) return Promise.resolve({ __missing: true });
  return new Promise((resolve) => {
    let settled = false;
    let dbHandle = null;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (dbHandle) {
        try { dbHandle.close(); } catch (_e) {}
        dbHandle = null;
      }
      resolve(val);
    };
    const timer = setTimeout(() => {
      console.warn(`[LocalDB Registry] Read timeout for ${dbName} (${timeoutMs}ms)`);
      finish({ __error: 'timeout' });
    }, timeoutMs);
    try {
      const req = window.indexedDB.open(dbName);
      req.onupgradeneeded = () => {
        try { req.transaction?.abort(); } catch (_e) {}
      };
      req.onerror = () => {
        console.warn(`[LocalDB Registry] Read error for ${dbName}:`, req.error?.message || req.error);
        finish({ __error: 'open_error' });
      };
      req.onblocked = () => {
        console.warn(`[LocalDB Registry] Open blocked for ${dbName}`);
        finish({ __error: 'blocked' });
      };
      req.onsuccess = () => {
        dbHandle = req.result;
        Promise.resolve(work(dbHandle)).then(finish).catch((err) => {
          console.warn(`[LocalDB Registry] Query failed for ${dbName}:`, err?.message || err);
          finish({ __error: 'query_error' });
        });
      };
    } catch (err) {
      console.warn(`[LocalDB Registry] Open exception for ${dbName}:`, err?.message || err);
      finish({ __error: 'open_exception' });
    }
  });
}

/**
 * Pure helper to compute honest sync percentage between LocalDB and Supabase.
 * Returns null if cloudCount is missing or scope is not apples-to-apples.
 */
export function computeSyncPercent(localCount, cloudCount, isExactScope = true) {
  if (!isExactScope || !Number.isSafeInteger(cloudCount) || cloudCount < 0) return null;
  const local = Math.max(0, Number(localCount) || 0);
  if (cloudCount === 0 && local === 0) return 100;
  if (cloudCount > 0 && local === 0) return 0;
  return Math.min(100, Math.round((Math.min(local, cloudCount) / Math.max(local, cloudCount)) * 100));
}

/**
 * Pure helper enforcing the strict skip rule:
 * Returns false whenever a module is already synced (zero wasted Cloud egress)
 * or currently syncing. Returns true ONLY when a resync/reconcile is needed.
 */
export function shouldResyncModule(row) {
  if (!row || row.isSyncing) return false;
  if (row.error) return true;

  if (row.id === 'checklists') {
    if (row.localCount === null || row.localCount === undefined) return true;
    return row.localCount === 0 && Number.isSafeInteger(row.cloudCount) && row.cloudCount > 0;
  }

  if (row.isExactScope) {
    if ((row.localCount === null || row.localCount === undefined) && Number.isSafeInteger(row.cloudCount)) {
      return true;
    }
    if (row.percent === 100 && (row.missing || 0) === 0 && (row.extra || 0) === 0) {
      return false;
    }
    if (row.percent !== null && (row.percent < 100 || (row.missing || 0) > 0 || (row.extra || 0) > 0)) {
      return true;
    }
    return false;
  }

  // Non-exact scope (e.g. non-manager Recruiter): only resync when local cache is missing/empty while cloud has data.
  if (row.localCount === null || row.localCount === undefined) return true;
  return row.localCount === 0 && Number.isSafeInteger(row.cloudCount) && row.cloudCount > 0;
}

/**
 * Reads exact apples-to-apples LocalDB counts for top operational modules
 * (Delegations, Checklists, Task Planner, Recruiter, Party Master) strictly
 * in readonly mode without creating empty DBs or modifying any store.
 */
export async function readOperationalModuleLocalCounts({
  userEmail = '',
  tenantId = '',
  isMasterAdmin = false
} = {}) {
  const empty = {
    delegations: { exists: false, localCount: null, lastSyncedAt: null },
    checklists: { exists: false, localCount: null, distinctTemplates: 0, lastSyncedAt: null },
    task_planner: { exists: false, localCount: null, pendingCount: 0, lastSyncedAt: null },
    recruiter: { exists: false, localCount: null, positionsCount: 0, candidatesCount: 0, lastSyncedAt: null },
    party: { exists: false, localCount: null, lastSyncedAt: null }
  };

  if (typeof window === 'undefined' || !('indexedDB' in window) || typeof window.indexedDB.databases !== 'function') {
    return empty;
  }

  let existingNames = new Set();
  try {
    const listed = await listExistingDbNames();
    if (!listed) return empty;
    existingNames = listed;
  } catch (_e) {
    return empty;
  }

  const emailClean = String(userEmail || '').trim().toLowerCase();
  const tenantClean = String(tenantId || '').trim().toLowerCase();

  // Read sequentially (not in parallel) to avoid browser IndexedDB contention alongside the large Leads DB.
  // Collect raw records synchronously inside transactions, then decrypt AFTER transaction completes.
  const coreRaw = await openExistingDbReadonlySafe('supuja_crm_offline_db', existingNames, (db) => new Promise((resolve) => {
    const names = Array.from(db.objectStoreNames || []);
    const wanted = ['delegation_cache', 'checklist_cache'].filter((s) => names.includes(s));
    if (wanted.length === 0) return resolve(null);
    const rawDelegations = [];
    const rawChecklists = [];
    const tx = db.transaction(wanted, 'readonly');
    if (wanted.includes('delegation_cache')) {
      const req = tx.objectStore('delegation_cache').openCursor();
      req.onsuccess = (ev) => {
        const cur = ev.target.result;
        if (!cur) return;
        const row = cur.value;
        if (!emailClean || String(row?.__offlineUserEmail || '').trim().toLowerCase() === emailClean) {
          rawDelegations.push(row);
        }
        cur.continue();
      };
    }
    if (wanted.includes('checklist_cache')) {
      const req = tx.objectStore('checklist_cache').openCursor();
      req.onsuccess = (ev) => {
        const cur = ev.target.result;
        if (!cur) return;
        const row = cur.value;
        if (!emailClean || String(row?.__offlineUserEmail || '').trim().toLowerCase() === emailClean) {
          rawChecklists.push(row);
        }
        cur.continue();
      };
    }
    tx.oncomplete = () => resolve({ rawDelegations, rawChecklists });
    tx.onerror = () => resolve(null);
    tx.onabort = () => resolve(null);
  }));
  let coreInfo = coreRaw;
  if (isOk(coreRaw)) {
    const templateIds = new Set();
    let checklistsForTemplates = coreRaw.rawChecklists || [];
    if (checklistsForTemplates.some((row) => isLocalDbEncryptedEnvelope(row))) {
      try {
        const decrypted = await decryptLocalRecordsBatch(checklistsForTemplates, 'supuja_crm_offline_db:checklists');
        if (Array.isArray(decrypted) && decrypted.length > 0) {
          checklistsForTemplates = decrypted;
        }
      } catch (_e) {}
    }
    for (const row of checklistsForTemplates) {
      const tid = row?.template_id || row?.template?.id;
      if (tid) templateIds.add(tid);
    }
    coreInfo = {
      delegationsCount: (coreRaw.rawDelegations || []).length,
      checklistsCount: (coreRaw.rawChecklists || []).length,
      distinctTemplates: templateIds.size
    };
  }

  const taskRaw = await openExistingDbReadonlySafe('supuja_task_planner_cache', existingNames, (db) => new Promise((resolve) => {
    const names = Array.from(db.objectStoreNames || []);
    if (!names.includes('task_items')) return resolve(null);
    const stores = names.includes('sync_meta') ? ['task_items', 'sync_meta'] : ['task_items'];
    const rawTasks = [];
    let bestMetaTs = 0;
    const tx = db.transaction(stores, 'readonly');
    const curReq = tx.objectStore('task_items').openCursor();
    curReq.onsuccess = (ev) => {
      const cur = ev.target.result;
      if (!cur) return;
      if (cur.value) rawTasks.push(cur.value);
      cur.continue();
    };
    if (stores.includes('sync_meta')) {
      const mReq = tx.objectStore('sync_meta').openCursor();
      mReq.onsuccess = (ev) => {
        const cur = ev.target.result;
        if (!cur) return;
        const ts = extractBestTimestampMs(cur.value);
        if (ts > bestMetaTs) bestMetaTs = ts;
        cur.continue();
      };
    }
    tx.oncomplete = () => resolve({ rawTasks, bestMetaTs });
    tx.onerror = () => resolve(null);
    tx.onabort = () => resolve(null);
  }));
  let taskInfo = taskRaw;
  if (isOk(taskRaw)) {
    let localCount = 0;
    let pendingCount = 0;
    let bestTs = taskRaw.bestMetaTs || 0;
    let rowsToCount = taskRaw.rawTasks || [];
    if (rowsToCount.some((r) => isLocalDbEncryptedEnvelope(r))) {
      try {
        const decrypted = await decryptLocalRecordsBatch(rowsToCount, 'supuja_task_planner_cache:items');
        if (Array.isArray(decrypted) && decrypted.length > 0) {
          rowsToCount = decrypted;
        }
      } catch (_e) {}
    }
    for (const row of rowsToCount) {
      if (!row) continue;
      const tenantMatch = !tenantClean || !row?.tenant_id || String(row.tenant_id).trim().toLowerCase() === tenantClean;
      const emailMatch = isMasterAdmin || !emailClean || !row?.employee_email || String(row.employee_email).trim().toLowerCase() === emailClean;
      if (tenantMatch && emailMatch) {
        if (row?.__offline_pending) pendingCount++;
        else localCount++;
        const ts = extractBestTimestampMs(row);
        if (ts > bestTs) bestTs = ts;
      }
    }
    taskInfo = {
      localCount,
      pendingCount,
      lastSyncedAt: bestTs > 0 ? new Date(bestTs).toISOString() : null
    };
  }
  const recruiterInfo = await openExistingDbReadonlySafe('supuja_recruiter_cache', existingNames, (db) => new Promise((resolve) => {
      const names = Array.from(db.objectStoreNames || []);
      if (!names.includes('records')) return resolve(null);
      const stores = names.includes('sync') ? ['records', 'sync'] : ['records'];
      const scopeCounts = new Map();
      let bestTs = 0;
      let bestScope = null;
      const tx = db.transaction(stores, 'readonly');
      const curReq = tx.objectStore('records').openCursor();
      curReq.onsuccess = (ev) => {
        const cur = ev.target.result;
        if (!cur) return;
        const key = Array.isArray(cur.key) ? cur.key : [];
        const scope = String(key[0] || 'default');
        const entity = String(key[1] || '');
        if (entity === 'positions' || entity === 'candidates') {
          const bucket = scopeCounts.get(scope) || { positionsCount: 0, candidatesCount: 0 };
          if (entity === 'positions') bucket.positionsCount++;
          else bucket.candidatesCount++;
          scopeCounts.set(scope, bucket);
        }
        cur.continue();
      };
      if (stores.includes('sync')) {
        const sReq = tx.objectStore('sync').openCursor();
        sReq.onsuccess = (ev) => {
          const cur = ev.target.result;
          if (!cur) return;
          const ts = extractBestTimestampMs(cur.value);
          if (ts >= bestTs) {
            bestTs = ts;
            bestScope = String(cur.value?.scope || cur.key || '');
          }
          cur.continue();
        };
      }
      tx.oncomplete = () => {
        let picked = bestScope && scopeCounts.has(bestScope) ? scopeCounts.get(bestScope) : null;
        if (!picked && scopeCounts.size > 0) {
          // Pick the scope with the largest record count if sync store lacks a timestamped match.
          let max = -1;
          for (const bucket of scopeCounts.values()) {
            const total = bucket.positionsCount + bucket.candidatesCount;
            if (total > max) {
              max = total;
              picked = bucket;
            }
          }
        }
        const positionsCount = picked?.positionsCount || 0;
        const candidatesCount = picked?.candidatesCount || 0;
        resolve({
          localCount: positionsCount + candidatesCount,
          positionsCount,
          candidatesCount,
          lastSyncedAt: bestTs > 0 ? new Date(bestTs).toISOString() : null
        });
      };
      tx.onerror = () => resolve(null);
      tx.onabort = () => resolve(null);
    }));
  const partyRaw = await openExistingDbReadonlySafe('crm_party_workspace_v1', existingNames, (db) => new Promise((resolve) => {
    const names = Array.from(db.objectStoreNames || []);
    if (!names.includes('snapshots')) return resolve(null);
    let bestCandidate = null;
    const tx = db.transaction('snapshots', 'readonly');
    const curReq = tx.objectStore('snapshots').openCursor();
    curReq.onsuccess = (ev) => {
      const cur = ev.target.result;
      if (!cur) return;
      const keyStr = String(cur.key || '');
      if (keyStr.endsWith(',"parties"]')) {
        const matchesTenant = !tenantClean || keyStr.toLowerCase().includes(tenantClean);
        const entry = cur.value;
        const savedAt = Number(entry?.savedAt) || 0;
        if (matchesTenant && entry && (!bestCandidate || savedAt >= bestCandidate.savedAt)) {
          bestCandidate = { rawEntry: entry, savedAt };
        }
      }
      cur.continue();
    };
    tx.oncomplete = () => resolve({ bestCandidate });
    tx.onerror = () => resolve(null);
    tx.onabort = () => resolve(null);
  }));
  let partyInfo = partyRaw;
  if (isOk(partyRaw)) {
    const candidate = partyRaw.bestCandidate;
    if (!candidate) {
      partyInfo = { localCount: 0, lastSyncedAt: null };
    } else {
      let decoded = candidate.rawEntry;
      if (isLocalDbEncryptedEnvelope(candidate.rawEntry)) {
        try {
          decoded = await decryptLocalRecord(candidate.rawEntry, 'crm_party_workspace_v1');
        } catch (_e) {
          decoded = null;
        }
      }
      const localCount = Array.isArray(decoded?.data) ? decoded.data.length : 0;
      const savedAt = Number(decoded?.savedAt || candidate.savedAt) || 0;
      partyInfo = {
        localCount,
        lastSyncedAt: savedAt > 0 ? new Date(savedAt).toISOString() : null
      };
    }
  }

  const isOk = (res) => Boolean(res && !res.__error && !res.__missing);

  return {
    delegations: isOk(coreInfo)
      ? { exists: true, readOk: true, localCount: coreInfo.delegationsCount, lastSyncedAt: null }
      : { ...empty.delegations, readOk: Boolean(coreInfo?.__missing), error: coreInfo?.__error || null },
    checklists: isOk(coreInfo)
      ? { exists: true, readOk: true, localCount: coreInfo.checklistsCount, distinctTemplates: coreInfo.distinctTemplates, lastSyncedAt: null }
      : { ...empty.checklists, readOk: Boolean(coreInfo?.__missing), error: coreInfo?.__error || null },
    task_planner: isOk(taskInfo)
      ? { exists: true, readOk: true, ...taskInfo }
      : { ...empty.task_planner, readOk: Boolean(taskInfo?.__missing), error: taskInfo?.__error || null },
    recruiter: isOk(recruiterInfo)
      ? { exists: true, readOk: true, ...recruiterInfo }
      : { ...empty.recruiter, readOk: Boolean(recruiterInfo?.__missing), error: recruiterInfo?.__error || null },
    party: isOk(partyInfo)
      ? { exists: true, readOk: true, ...partyInfo }
      : { ...empty.party, readOk: Boolean(partyInfo?.__missing), error: partyInfo?.__error || null }
  };
}
