// ============================================================================
import { isMobileLeadDevice, readLeadCacheInPages } from './leadPerformance.js';
import {
  encryptLocalRecord,
  decryptLocalRecord,
  encryptLocalRecordsBatch,
  decryptLocalRecordsBatch,
  readSessionFastCache,
  writeSessionFastCache,
  removeSessionFastCache
} from './localDbCrypto.js';
// SuPuja Creations CRM - Robust IndexedDB Offline Storage & Auto-Sync Engine
// ============================================================================

export const MAX_OFFLINE_SECONDS_PER_DAY = 5 * 60 * 60; // Maximum 5 Hours Offline Limit Per Day (18,000 Seconds)

const DB_NAME = 'supuja_crm_offline_db';
const DB_VERSION = 3;
const LEAD_CACHE_SCOPE_KEY = 'supuja_leads_cache_scope';
const STORES = {
  LEADS_CACHE: 'leads_cache',
  CHECKLIST_CACHE: 'checklist_cache',
  DELEGATION_CACHE: 'delegation_cache',
  SYNC_QUEUE: 'sync_queue',
  SYNC_HISTORY: 'sync_history'
};

export const DEFAULT_OFFLINE_RULES = {
  isOfflineEnabled: true,
  dailyQuotaHours: 5,
  monthlyQuotaHours: 50,
  features: {
    // 📋 Smart Checklist Operations
    checklistSubmit: true,
    checklistTemplateEdit: false,

    // 👥 Task & Delegation Operations
    delegationStatusUpdate: true,
    delegationCreate: true,
    delegationApproval: false,

    // ⏰ Smart Attendance Operations
    attendancePunch: true,
    attendanceRegularization: true,

    fieldForce: false,

    // 🎯 Sales & CRM Operations
    leadStatusUpdate: true,
    leadNotes: true,
    leadFollowUp: true,
    clientRegistration: true,
    profileEdit: true,
    leadAssign: false,
    partyMasterEdit: true,
    locationMaster: false,
    salesTargetLocations: false,
    orders: false,
    channelOperations: false,
    clientReport: false,

    // 📊 General & Analytics
    homeWorkspace: true,
    taskPlanner: false,
    analytics: false,

    // 📦 Purchase & Production
    mrp: false,
    mrpAgainst: false,

    // 👔 Human Resource
    recruiter: false,
    joining: false,

    // 🏢 System & Workplace WMS
    userManagement: false,
    teamManagement: false,
    workplaceWms: false,
    publicUsers: false,

    // 📞 Communication & AI
    callCenter: false,
    callAdmin: false,
    aiCallCenter: false,
    whatsappOfficial: false,
    whatsappUnofficial: false,
    aiAssistant: false,
    aiAdmin: false,
    aiKnowledgeBase: false,
    adminMessageConfig: false,

    // ⚙️ System Settings
    settings: true
  },
  autoSyncOnReconnect: true,
  maxQueueItemsPerDevice: 500,
  mobilePullToRefresh: {
    enabled: true,
    deadZonePx: 78,
    pullThresholdPx: 195,
    minDurationMs: 450,
    minHoldMs: 150
  }
};

export function getOfflineRules() {
  if (typeof window === 'undefined') return DEFAULT_OFFLINE_RULES;
  try {
    const raw = localStorage.getItem('supuja_offline_rules');
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        ...DEFAULT_OFFLINE_RULES,
        ...parsed,
        features: {
          ...DEFAULT_OFFLINE_RULES.features,
          ...(parsed.features || {})
        },
        mobilePullToRefresh: {
          ...DEFAULT_OFFLINE_RULES.mobilePullToRefresh,
          ...(parsed.mobilePullToRefresh || {})
        }
      };
    }
  } catch (e) {}
  return DEFAULT_OFFLINE_RULES;
}

export function saveOfflineRulesToLocal(rules) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem('supuja_offline_rules', JSON.stringify(rules));
    window.dispatchEvent(new CustomEvent('supuja_offline_rules_changed', { detail: rules }));
  } catch (e) {}
}

function getTodayQuotaKey() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date());
  const value = (type) => parts.find((part) => part.type === type)?.value;
  return `supuja_offline_sec_${value('year')}-${value('month')}-${value('day')}`;
}

function getMonthQuotaKey() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit'
  }).formatToParts(new Date());
  const value = (type) => parts.find((part) => part.type === type)?.value;
  return `supuja_offline_month_${value('year')}-${value('month')}`;
}

/**
 * Returns current day's cumulative offline usage and remaining quota
 */
export function getDailyOfflineUsage() {
  const rules = getOfflineRules();
  const dailyCapHours = rules.dailyQuotaHours !== undefined ? Number(rules.dailyQuotaHours) : 5;
  const maxSec = dailyCapHours * 3600;

  if (typeof window === 'undefined') {
    return { 
      secondsUsed: 0, 
      secondsRemaining: maxSec, 
      isExceeded: false, 
      percentUsed: 0, 
      formattedUsed: '0m', 
      formattedRemaining: `${dailyCapHours}h 0m`,
      dailyCapHours,
      formattedMax: `${dailyCapHours}h 0m`
    };
  }
  try {
    const key = getTodayQuotaKey();
    const raw = localStorage.getItem(key);
    const secondsUsed = raw ? parseInt(raw, 10) || 0 : 0;
    const secondsRemaining = Math.max(0, maxSec - secondsUsed);
    const isExceeded = maxSec > 0 ? secondsUsed >= maxSec : false;
    const percentUsed = maxSec > 0 ? Math.min(100, Math.round((secondsUsed / maxSec) * 100)) : 0;

    const usedHours = Math.floor(secondsUsed / 3600);
    const usedMins = Math.floor((secondsUsed % 3600) / 60);
    const remHours = Math.floor(secondsRemaining / 3600);
    const remMins = Math.floor((secondsRemaining % 3600) / 60);

    return {
      secondsUsed,
      secondsRemaining,
      isExceeded,
      percentUsed,
      formattedUsed: usedHours > 0 ? `${usedHours}h ${usedMins}m` : `${usedMins}m`,
      formattedRemaining: remHours > 0 ? `${remHours}h ${remMins}m` : `${remMins}m`,
      dailyCapHours,
      formattedMax: `${dailyCapHours}h 0m`
    };
  } catch (e) {
    return { 
      secondsUsed: 0, 
      secondsRemaining: maxSec, 
      isExceeded: false, 
      percentUsed: 0, 
      formattedUsed: '0m', 
      formattedRemaining: `${dailyCapHours}h 0m`,
      dailyCapHours,
      formattedMax: `${dailyCapHours}h 0m`
    };
  }
}

/**
 * Returns current month's cumulative offline usage and remaining quota
 */
export function getMonthlyOfflineUsage() {
  const rules = getOfflineRules();
  const monthlyCapHours = rules.monthlyQuotaHours || 50;
  const maxSec = monthlyCapHours * 3600;

  if (typeof window === 'undefined') {
    return { secUsed: 0, hoursUsed: '0.0', hoursRemaining: String(monthlyCapHours), isExceeded: false, percentUsed: 0, maxHours: monthlyCapHours };
  }
  try {
    const key = getMonthQuotaKey();
    const secUsed = parseInt(localStorage.getItem(key) || '0', 10) || 0;
    const isExceeded = secUsed >= maxSec;
    const hoursUsed = (secUsed / 3600).toFixed(1);
    const hoursRemaining = Math.max(0, (maxSec - secUsed) / 3600).toFixed(1);
    const percentUsed = Math.min(100, Math.round((secUsed / maxSec) * 100));
    return { secUsed, hoursUsed, hoursRemaining, isExceeded, percentUsed, maxHours: monthlyCapHours };
  } catch {
    return { secUsed: 0, hoursUsed: '0.0', hoursRemaining: String(monthlyCapHours), isExceeded: false, percentUsed: 0, maxHours: monthlyCapHours };
  }
}

/**
 * Increments cumulative offline seconds for today and current month
 */
export function incrementDailyOfflineSeconds(incSec = 1) {
  if (typeof window === 'undefined') return 0;
  try {
    const dayKey = getTodayQuotaKey();
    const currentDay = parseInt(localStorage.getItem(dayKey) || '0', 10) || 0;
    const updatedDay = currentDay + incSec;
    localStorage.setItem(dayKey, String(updatedDay));

    const monthKey = getMonthQuotaKey();
    const currentMonth = parseInt(localStorage.getItem(monthKey) || '0', 10) || 0;
    localStorage.setItem(monthKey, String(currentMonth + incSec));

    return updatedDay;
  } catch (e) {
    return 0;
  }
}

/**
 * Validates if an offline update is permitted based on admin-defined rules, quotas, and feature flags
 */
export function canPerformOfflineAction(featureKey = '') {
  if (typeof navigator !== 'undefined' && navigator.onLine) {
    return { allowed: true };
  }

  const rules = getOfflineRules();

  // 1. Master Switch: Kya offline kaam karega ya nahi
  if (!rules.isOfflineEnabled) {
    return {
      allowed: false,
      reason: `🛑 Offline Mode Disabled!\n\nAdmin ne company policy ke tahat offline kaam band kar rakha hai.\n\nKripya naye records add karne ya badlav save karne ke liye active Internet connect karein.`
    };
  }

  // 2. Process-Level Feature Permission: Kaun sa process offline kaam karega
  if (featureKey && rules.features && rules.features[featureKey] === false) {
    const featureLabels = {
      checklistSubmit: 'Smart Checklist Submission',
      checklistTemplateEdit: 'Checklist Template Builder',
      delegationStatusUpdate: 'Delegation Task Status Update',
      delegationCreate: 'Assign Delegation Task',
      delegationApproval: 'Delegation Task Approval',
      leadStatusUpdate: 'Lead Status Update',
      leadNotes: 'Lead Notes & Remarks',
      leadFollowUp: 'Follow-up Scheduling',
      attendancePunch: 'Smart Attendance Punch Station',
      attendanceRegularization: 'Attendance Regularization Request',
      clientRegistration: 'New Lead Registration',
      leadAssign: 'Lead Assignment',
      profileEdit: 'Lead Profile Editing',
      partyMasterEdit: 'Party Master Editing'
    };
    const name = featureLabels[featureKey] || featureKey;
    return {
      allowed: false,
      reason: `🛑 Process Restricted Offline!\n\nAdmin policy ke mutabiq '${name}' offline allowed nahi hai.\n\nKripya is action ko perform karne ke liye active Internet connect karein.`
    };
  }

  // 3. Daily Quota Check
  const usage = getDailyOfflineUsage();
  if (usage.isExceeded) {
    return {
      allowed: false,
      reason: `🛑 Daily Offline Limit Exceeded (${rules.dailyQuotaHours || 5} Hours Max Reached)!\n\nAap aaj ke din ka maximum ${rules.dailyQuotaHours || 5} ghante ka offline work quota pura kar chuke hain.\n\nData security aur company policy ke mutabiq, naye records add karne ya update karne ke liye kripya abhee Internet connect karein.`
    };
  }

  // 4. Monthly Quota Check
  const monthUsage = getMonthlyOfflineUsage();
  if (monthUsage.isExceeded) {
    return {
      allowed: false,
      reason: `🛑 Monthly Offline Limit Exceeded (${rules.monthlyQuotaHours || 50} Hours Max Reached)!\n\nAap is mahine ka maximum ${rules.monthlyQuotaHours || 50} ghante ka offline work quota pura kar chuke hain.\n\nKripya naye updates save karne ke liye active Internet connect karein.`
    };
  }

  return { allowed: true, usage, monthUsage };
}

/**
 * Initializes and returns a reference to the browser's IndexedDB
 */
let cachedDbInstance = null;
let dbOpenPromise = null;

/**
 * Requests persistent storage from the browser (crucial for mobile Chrome/Safari so IndexedDB is not evicted)
 */
export async function requestPersistentStorage() {
  if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.persist) {
    try {
      const isPersisted = await navigator.storage.persist();
      return isPersisted;
    } catch (e) {
      console.warn('[Storage] Error requesting persistence:', e);
    }
  }
  return false;
}

/**
 * Initializes and returns a singleton reference to the browser's IndexedDB
 */
export function openOfflineDB() {
  if (cachedDbInstance) {
    return Promise.resolve(cachedDbInstance);
  }
  if (dbOpenPromise) {
    return dbOpenPromise;
  }

  dbOpenPromise = new Promise((resolve) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      dbOpenPromise = null;
      resolve(null);
      return;
    }

    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        const leadsStore = db.objectStoreNames.contains(STORES.LEADS_CACHE)
          ? event.target.transaction.objectStore(STORES.LEADS_CACHE)
          : db.createObjectStore(STORES.LEADS_CACHE, { keyPath: 'id' });
        if (!leadsStore.indexNames.contains('scopeGeneration')) {
          leadsStore.createIndex('scopeGeneration', ['__cacheScope', '__cacheGeneration'], { unique: false });
        }
        if (!db.objectStoreNames.contains(STORES.CHECKLIST_CACHE)) {
          db.createObjectStore(STORES.CHECKLIST_CACHE, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORES.DELEGATION_CACHE)) {
          db.createObjectStore(STORES.DELEGATION_CACHE, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORES.SYNC_QUEUE)) {
          const queueStore = db.createObjectStore(STORES.SYNC_QUEUE, { keyPath: 'queueId' });
          queueStore.createIndex('timestamp', 'timestamp', { unique: false });
          queueStore.createIndex('status', 'status', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORES.SYNC_HISTORY)) {
          const historyStore = db.createObjectStore(STORES.SYNC_HISTORY, { keyPath: 'id' });
          historyStore.createIndex('syncedAt', 'syncedAt', { unique: false });
        }
      };

      request.onsuccess = () => {
        cachedDbInstance = request.result;
        dbOpenPromise = null;
        cachedDbInstance.onversionchange = () => {
          if (cachedDbInstance) {
            try { cachedDbInstance.close(); } catch (e) {}
            cachedDbInstance = null;
            dbOpenPromise = null;
          }
        };
        cachedDbInstance.onclose = () => {
          cachedDbInstance = null;
          dbOpenPromise = null;
        };
        // Request storage persistence in background (non-blocking)
        requestPersistentStorage().catch(() => {});
        resolve(cachedDbInstance);
      };

      request.onerror = () => {
        console.warn('IndexedDB open error:', request.error);
        dbOpenPromise = null;
        resolve(null);
      };

      request.onblocked = () => {
        console.warn('IndexedDB open blocked by another tab/connection');
        setTimeout(() => {
          dbOpenPromise = null;
          resolve(cachedDbInstance || null);
        }, 500);
      };
    } catch (err) {
      console.warn('IndexedDB open exception:', err);
      dbOpenPromise = null;
      resolve(null);
    }
  });

  return dbOpenPromise;
}

/**
 * Sanitizes a lead object before storing to IndexedDB:
 * Truncates lead_notes to the latest 15 notes so local storage size drops from 50MB to ~5MB,
 * preventing mobile WebKit IPC limit crashes and transaction timeouts.
 */
function sanitizeLeadForLocalStore(lead, cacheScope, cacheGeneration) {
  if (!lead || typeof lead !== 'object' || lead.id === undefined || lead.id === null) return null;
  let notes = lead.lead_notes;
  if (Array.isArray(notes) && notes.length > 15) {
    notes = notes.slice(0, 15);
  }
  const scope = cacheScope || getLeadCacheScope() || 'default';
  const gen = cacheGeneration || getLeadCacheGeneration(scope) || 'default';
  return {
    ...lead,
    lead_notes: notes || [],
    __cacheScope: scope,
    __cacheGeneration: gen
  };
}

export function setLeadCacheScope(userId) {
  if (typeof window === 'undefined' || !userId) return;
  try { sessionStorage.setItem(LEAD_CACHE_SCOPE_KEY, String(userId)); } catch (e) {}
  try { localStorage.setItem(LEAD_CACHE_SCOPE_KEY, String(userId)); } catch (e) {}
}

function getLeadCacheScope() {
  if (typeof window === 'undefined') return null;
  try { 
    return sessionStorage.getItem(LEAD_CACHE_SCOPE_KEY) || localStorage.getItem(LEAD_CACHE_SCOPE_KEY) || null; 
  } catch (e) { return null; }
}

function getLeadCacheGeneration(cacheScope) {
  if (!cacheScope || typeof window === 'undefined') return null;
  try {
    const meta = JSON.parse(localStorage.getItem(`crm_leads_complete_cache_v1_${cacheScope}`) || 'null');
    return meta?.generation || null;
  } catch (e) { return null; }
}

const normalizePreviewStage = stage => !stage || ['all', 'lead_dashboard', 'dashboard', 'hourly_work'].includes(stage) ? '' : stage;
const stagePreviewSuffix = stage => normalizePreviewStage(stage) ? `__stage_${encodeURIComponent(stage)}` : '';
const LEAD_PREVIEW_LIMIT = 300;
const LEAD_DISPLAY_PREVIEW_FORMAT = 2;
const LEGACY_LEAD_PREVIEW_PREFIX = '__lead_preview_';
const LEAD_DISPLAY_PREVIEW_PREFIX = '__lead_display_preview_';
const leadPreviewKey = (cacheScope, stage, displayFields) =>
  `${displayFields ? LEAD_DISPLAY_PREVIEW_PREFIX : LEGACY_LEAD_PREVIEW_PREFIX}${cacheScope}${stagePreviewSuffix(stage)}`;
const fastSnapshotKey = (userId, stage, displayFields) =>
  `${displayFields ? 'supuja_leads_display_snapshot' : 'supuja_fast_leads_snapshot'}${userId ? `_${userId}` : ''}${stagePreviewSuffix(stage)}`;
const isLeadPreviewRecordId = id => typeof id === 'string' &&
  (id.startsWith(LEGACY_LEAD_PREVIEW_PREFIX) || id.startsWith(LEAD_DISPLAY_PREVIEW_PREFIX));

// Keep the preview predicate identical to the table's stage filter and getLeadStageKey.
const LEGACY_S07_STATUS_PATTERN = /converted|order received|closed|won|lost/i;
export function matchesLeadPreviewStage(lead, stage) {
  if (lead?.status === 'DRAFT') return false;
  if (!normalizePreviewStage(stage)) return true;
  const prefix = stage.split(' - ')[0].replace(/^0/, '') + ';';
  const status = (lead?.status || '').trim();
  const isS08Stage = stage.toLowerCase().includes('transfer to party') || prefix === '8;';
  if (isS08Stage) {
    return status.startsWith('8;') || status.toLowerCase().includes('transfer to party');
  }
  if (prefix === '7;') {
    return status.startsWith('7;') || status === stage ||
      (!/^[1-8];/.test(status) && !status.toLowerCase().includes('transfer to party') && LEGACY_S07_STATUS_PATTERN.test(status));
  }
  return (prefix === '1;' && (!status || status.startsWith('1;') || (!/^[1-9];/.test(status) && !status.toLowerCase().includes('transfer to party') && !LEGACY_S07_STATUS_PATTERN.test(status)))) ||
    status.startsWith(prefix) || status === stage;
}

export function getLeadStagePreview(leads, stage, limit = LEAD_PREVIEW_LIMIT) {
  const selected = [];
  for (const lead of leads) {
    if (matchesLeadPreviewStage(lead, stage)) selected.push(lead);
    if (selected.length >= limit) break;
  }
  return selected;
}

// Development-only timings contain counts/durations, never lead data or tokens.
export function markLeadStartupTiming(phase, details = {}) {
  if (process.env.NODE_ENV === 'production' || typeof window === 'undefined' || !window.performance?.now) return;
  try {
    const report = window.__crmLeadStartupTiming ||= { events: [] };
    const event = { phase, msFromNavigation: Math.round(window.performance.now()), ...details };
    if (phase === 'app-mounted') {
      const navigation = window.performance.getEntriesByType?.('navigation')?.[0];
      if (navigation) event.navigation = {
        responseStartMs: Math.round(navigation.responseStart),
        responseEndMs: Math.round(navigation.responseEnd),
        domInteractiveMs: Math.round(navigation.domInteractive),
        domContentLoadedMs: Math.round(navigation.domContentLoadedEventEnd)
      };
    }
    if (phase === 'table-committed' && !report.events.some(item => item.phase === phase)) {
      event.slowChunks = (window.performance.getEntriesByType?.('resource') || [])
        .filter(item => item.duration > 1000 && ['script', 'link', 'css'].includes(item.initiatorType))
        .sort((a, b) => b.duration - a.duration).slice(0, 8).map(item => ({ file: new URL(item.name).pathname.split('/').pop(),
          durationMs: Math.round(item.duration), completedAtMs: Math.round(item.responseEnd) }));
    }
    report.events.push(event);
    if (report.events.length > 80) report.events.shift();
    console.info('[CRM startup]', JSON.stringify(event));
  } catch (_e) {}
}

function projectFastLeads(leads, stage) {
  return getLeadStagePreview(leads, stage).map(l => ({
    id: l.id,
    lead_ref_id: l.lead_ref_id,
    name: l.name,
    company: l.company,
    business_name: l.business_name,
    phone: l.phone,
    business_contact_1: l.business_contact_1,
    email: l.email,
    status: l.status,
    stage: l.stage,
    source: l.source,
    priority: l.priority,
    remarks: l.remarks,
    our_company: l.our_company,
    assigned_to: l.assigned_to,
    assigned_to_name: l.assigned_to_name,
    created_at: l.created_at,
    updated_at: l.updated_at,
    city: l.city,
    district: l.district,
    state: l.state,
    lead_notes: []
  }));
}

const LEAD_PREVIEW_DISPLAY_FIELDS = [
  'id', 'lead_ref_id', 'lead_date', 'name', 'company', 'business_name', 'business_type',
  'phone', 'email', 'status', 'stage', 'client_status', 'source', 'source_name', 'priority',
  'remarks', 'our_company', 'assigned_to', 'assigned_to_name', 'entry_by', 'created_by', 'created_at', 'updated_at',
  'business_contact_1', 'business_contact_2', 'business_alt_1', 'business_alt_2',
  'business_contact_aio', 'business_contact_in_aio', 'Business Contact in AIO',
  'business_email', 'business_email_1', 'business_email_2', 'business_alt_email_1', 'business_alt_email_2',
  'cp1_name', 'cp2_name', 'cp3_name', 'cp1_mobile_2', 'cp1_alt_1', 'cp1_alt_2',
  'cp2_mobile_1', 'cp2_mobile_2', 'cp2_alt_1', 'cp2_alt_2', 'cp3_mobile_1', 'cp3_mobile_2', 'cp3_alt_1', 'cp3_alt_2',
  'cp_mobile_aio', 'cp_mobile_in_aio', 'CP Mobile in AIO',
  'cp1_email_2', 'cp2_email_1', 'cp2_email_2', 'cp3_email_1', 'cp3_email_2',
  'city', 'district', 'state', 'city_name', 'district_name', 'state_name', 'location_name',
  'business_city', 'business_district', 'business_state', 'pin_code', 'tehsil_name', 'block_name', 'address',
  'requirement', 'investment', 'buying_timeline', 'follow_up_date', 'next_follow_up_date', 'last_timestamp'
];

const LEAD_PREVIEW_EMPLOYEE_FIELDS = ['assigned_to', 'entry_by', 'created_by'];

function projectLeadDisplayRows(leads, stage, employeeNames, previousRows = []) {
  const previousById = new Map(previousRows.map(lead => [lead?.id, lead]));
  const selected = getLeadStagePreview(leads, stage).filter(lead => lead?.id != null && !lead.__legacyLeadPreview);
  return selected.map(lead => {
    const row = { lead_notes: [] };
    const names = new Map();
    for (const field of LEAD_PREVIEW_DISPLAY_FIELDS) {
      const value = lead[field];
      const type = typeof value;
      if (value === null || type === 'string' || type === 'number' || type === 'boolean') row[field] = value;
    }
    const previous = previousById.get(lead.id);
    for (const field of LEAD_PREVIEW_EMPLOYEE_FIELDS) {
      const id = lead[field];
      if (typeof id !== 'string' || !id || names.has(id)) continue;
      const stored = previous?.[field] === id ? previous.__leadPreviewNames : null;
      const current = lead.__leadPreviewNames;
      const name = employeeNames ? employeeNames.get(id) :
        (stored && Object.hasOwn(stored, id) ? stored[id] :
          current && Object.hasOwn(current, id) ? current[id] : undefined);
      if (typeof name === 'string' && name.trim()) names.set(id, name.trim());
    }
    if (names.size > 0) row.__leadPreviewNames = Object.fromEntries(names);
    return row;
  });
}

function isLocalLeadPreview(row, scope, generation, company, role, displayFields) {
  return row?.__cacheScope === scope && row.__cacheGeneration === generation &&
    row.__userCompany === (company || '') && row.__userRole === role && Array.isArray(row.leads) &&
    (!displayFields || row.previewFormat === LEAD_DISPLAY_PREVIEW_FORMAT);
}

export async function getLocalLeadsPreview(userCompany, userRole, stage, { displayFields = false } = {}) {
  const cacheScope = getLeadCacheScope();
  if (!cacheScope) return [];
  try {
    const db = await openOfflineDB();
    if (!db) return [];
    const primaryKey = leadPreviewKey(cacheScope, stage, displayFields);
    const hasFallback = Boolean(normalizePreviewStage(stage));
    const fallbackKey = hasFallback ? leadPreviewKey(cacheScope, undefined, displayFields) : null;
    const rawPair = await new Promise(resolve => {
      const tx = db.transaction(STORES.LEADS_CACHE, 'readonly');
      const store = tx.objectStore(STORES.LEADS_CACHE);
      const out = { primary: null, fallback: null };
      const wantFallback = Boolean(fallbackKey && fallbackKey !== primaryKey);
      let remaining = wantFallback ? 2 : 1;
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve(out);
      };
      const tick = () => {
        remaining -= 1;
        if (remaining <= 0) done();
      };
      const pReq = store.get(primaryKey);
      pReq.onsuccess = () => { out.primary = pReq.result || null; tick(); };
      pReq.onerror = () => { tick(); };
      if (wantFallback) {
        const fReq = store.get(fallbackKey);
        fReq.onsuccess = () => { out.fallback = fReq.result || null; tick(); };
        fReq.onerror = () => { tick(); };
      }
      tx.oncomplete = done;
      tx.onerror = done;
      tx.onabort = done;
    });
    const generation = getLeadCacheGeneration(cacheScope);
    if (rawPair.primary) {
      const row = await decryptLocalRecord(rawPair.primary, 'supuja_crm_offline_db:leads');
      if (isLocalLeadPreview(row, cacheScope, generation, userCompany, userRole, displayFields)) {
        return getLeadStagePreview(row.leads, stage);
      }
    }
    if (rawPair.fallback) {
      const row = await decryptLocalRecord(rawPair.fallback, 'supuja_crm_offline_db:leads');
      if (isLocalLeadPreview(row, cacheScope, generation, userCompany, userRole, displayFields)) {
        return getLeadStagePreview(row.leads, stage);
      }
    }
    return [];
  } catch (e) {
    return [];
  }
}

export async function saveLocalLeadsPreview(leads, generation, userCompany, userRole, stage, { displayFields = false, employeeNames } = {}) {
  if (!Array.isArray(leads) || leads.length === 0) return false;
  const cacheScope = getLeadCacheScope();
  const cacheGeneration = generation || getLeadCacheGeneration(cacheScope);
  if (!cacheScope || !cacheGeneration) return false;
  try {
    const db = await openOfflineDB();
    if (!db) return false;
    const key = leadPreviewKey(cacheScope, stage, displayFields);
    let previousRows = [];
    if (displayFields && !employeeNames) {
      const rawPrev = await new Promise(resolve => {
        try {
          const tx = db.transaction(STORES.LEADS_CACHE, 'readonly');
          const req = tx.objectStore(STORES.LEADS_CACHE).get(key);
          req.onsuccess = () => resolve(req.result || null);
          req.onerror = () => resolve(null);
          tx.onabort = () => resolve(null);
        } catch { resolve(null); }
      });
      if (rawPrev) {
        const previous = await decryptLocalRecord(rawPrev, 'supuja_crm_offline_db:leads');
        if (isLocalLeadPreview(previous, cacheScope, cacheGeneration, userCompany, userRole, true)) {
          previousRows = previous.leads;
        }
      }
    }
    const rows = displayFields ? projectLeadDisplayRows(leads, stage, employeeNames, previousRows) : projectFastLeads(leads, stage);
    if (displayFields && rows.length === 0) return true;
    const record = {
      id: key,
      __cacheScope: cacheScope,
      __cacheGeneration: cacheGeneration,
      __userCompany: userCompany || '',
      __userRole: userRole,
      ...(displayFields ? { previewFormat: LEAD_DISPLAY_PREVIEW_FORMAT } : {}),
      leads: rows
    };
    const encrypted = await encryptLocalRecord(
      record,
      ['id', '__cacheScope', '__cacheGeneration', 'savedAt'],
      'supuja_crm_offline_db:leads'
    );
    if (!encrypted) return false;
    return await new Promise(resolve => {
      try {
        const tx = db.transaction(STORES.LEADS_CACHE, 'readwrite');
        tx.objectStore(STORES.LEADS_CACHE).put(encrypted);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  } catch (e) {
    return false;
  }
}

const FAST_SNAPSHOT_PREFIXES = ['supuja_leads_display_snapshot', 'supuja_fast_leads_snapshot'];
const LOCAL_STORAGE_HEADROOM_PROBE_KEY = '__spc_ls_quota_probe__';
const LOCAL_STORAGE_HEADROOM_BYTES = 2048;
const LOCAL_STORAGE_DISPLAY_MAX_ROWS = 50;

function isFastLeadSnapshotStorageKey(storageKey) {
  return typeof storageKey === 'string' && FAST_SNAPSHOT_PREFIXES.some(prefix => storageKey.startsWith(prefix));
}

function listStorageKeys(storage) {
  if (!storage || typeof storage.length !== 'number' || typeof storage.key !== 'function') return [];
  const keys = [];
  for (let i = 0; i < storage.length; i++) {
    try {
      const k = storage.key(i);
      if (typeof k === 'string') keys.push(k);
    } catch (_e) {}
  }
  return keys;
}

function hasLocalStorageHeadroom(storage) {
  try {
    storage.setItem(LOCAL_STORAGE_HEADROOM_PROBE_KEY, 'x'.repeat(LOCAL_STORAGE_HEADROOM_BYTES));
    storage.removeItem(LOCAL_STORAGE_HEADROOM_PROBE_KEY);
    return true;
  } catch (_e) {
    try { storage.removeItem(LOCAL_STORAGE_HEADROOM_PROBE_KEY); } catch (__e) {}
    return false;
  }
}

/**
 * Evicts stale/other-user/other-stage lead preview snapshots from localStorage so
 * small critical UI keys (e.g. crmActiveStage, crm_config) never hit QuotaExceededError.
 */
export function pruneStaleLeadSnapshotsFromLocalStorage(userId, keepStageKey = null, { preserveKeys = [] } = {}) {
  if (typeof window === 'undefined') return 0;
  const storages = [];
  for (const name of ['localStorage', 'sessionStorage']) {
    try {
      const s = globalThis[name];
      if (s && !storages.includes(s)) storages.push(s);
    } catch (_e) {}
  }
  if (storages.length === 0) return 0;

  const keepSet = new Set(preserveKeys.filter(Boolean));
  if (userId) {
    keepSet.add(fastSnapshotKey(userId, undefined, true));
    if (normalizePreviewStage(keepStageKey)) keepSet.add(fastSnapshotKey(userId, keepStageKey, true));
  }

  const toRemove = new Set();
  for (const storage of storages) {
    for (const k of listStorageKeys(storage)) {
      if (isFastLeadSnapshotStorageKey(k) && !keepSet.has(k)) {
        toRemove.add(k);
      }
    }
  }

  let removed = 0;
  for (const k of toRemove) {
    let deleted = false;
    try {
      removeSessionFastCache(k);
      deleted = true;
    } catch (_e) {}
    for (const storage of storages) {
      try {
        if (typeof storage.removeItem === 'function') {
          storage.removeItem(k);
          deleted = true;
        }
      } catch (_e) {}
    }
    if (deleted) removed++;
  }
  return removed;
}

function readLeadDisplaySnapshot(key, context, generation) {
  try {
    const raw = readSessionFastCache(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (parsed?.previewFormat !== LEAD_DISPLAY_PREVIEW_FORMAT || parsed.userCompany !== (context.userCompany || '') ||
      parsed.userRole !== context.userRole || parsed.generation !== generation || !Array.isArray(parsed.leads)) return [];
    return getLeadStagePreview(parsed.leads, context.stageKey).filter(lead => lead?.id != null);
  } catch (e) {
    return [];
  }
}

/**
 * Small synchronous preview for the first render after page reload/F5.
 * Stored strictly in sessionStorage via readSessionFastCache (never persisted in localStorage).
 */
export function getFastLeadsSnapshot(userId, context) {
  if (typeof window === 'undefined') return [];
  if (context?.displayFields) {
    const generation = getLeadCacheGeneration(userId);
    for (const key of new Set([fastSnapshotKey(userId, context.stageKey, true), fastSnapshotKey(userId, undefined, true)])) {
      const preview = readLeadDisplaySnapshot(key, context, generation);
      if (preview.length > 0) return preview;
    }
    return [];
  }
  const keys = [...new Set([fastSnapshotKey(userId, context?.stageKey), fastSnapshotKey(userId)])];
  for (const key of keys) {
    try {
      const raw = readSessionFastCache(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      const leads = Array.isArray(parsed) ? parsed : parsed?.leads;
      if (Array.isArray(leads) && leads.length > 0 && (!context || (
        !Array.isArray(parsed) &&
        parsed.userCompany === (context.userCompany || '') &&
        parsed.userRole === context.userRole &&
        parsed.generation === getLeadCacheGeneration(userId)
      ))) {
        const selected = getLeadStagePreview(leads, context?.stageKey);
        if (selected.length > 0) return selected;
      }
    } catch (e) {}
  }
  return [];
}

/**
 * Saves bounded previews in sessionStorage via writeSessionFastCache, with smaller fallbacks for quota limits.
 */
export function saveFastLeadsSnapshot(leads, userId, context) {
  if (typeof window === 'undefined' || !Array.isArray(leads) || leads.length === 0) return;
  const key = fastSnapshotKey(userId, context?.stageKey, context?.displayFields);
  try {
    pruneStaleLeadSnapshotsFromLocalStorage(userId, context?.stageKey, {
      preserveKeys: [key, fastSnapshotKey(userId, undefined, Boolean(context?.displayFields))]
    });
    if (context?.displayFields) {
      const generation = getLeadCacheGeneration(userId);
      const previous = context.employeeNames ? [] : readLeadDisplaySnapshot(key, context, generation);
      const rows = projectLeadDisplayRows(leads, context.stageKey, context.employeeNames, previous);
      if (rows.length === 0) return;
      const lengths = [...new Set([rows.length, 100, 25, 10, 1].map(limit => Math.min(limit, rows.length)))];
      for (const length of lengths) {
        try {
          const serialized = JSON.stringify({
            previewFormat: LEAD_DISPLAY_PREVIEW_FORMAT,
            userCompany: context.userCompany || '', userRole: context.userRole, generation, leads: rows.slice(0, length)
          });
          if (writeSessionFastCache(key, serialized)) break;
        } catch (e) {}
      }
      return;
    }
    const subset = projectFastLeads(leads, context?.stageKey);
    if (subset.length === 0) return;
    const compact = subset.slice(0, 100).map(l => ({
      id: l.id,
      lead_ref_id: l.lead_ref_id,
      name: l.name,
      company: l.company,
      phone: l.phone,
      status: l.status,
      our_company: l.our_company,
      assigned_to: l.assigned_to,
      created_at: l.created_at,
      lead_notes: []
    }));
    const candidates = [subset, subset.slice(0, 100), compact, compact.slice(0, 25), compact.slice(0, 10), compact.slice(0, 1)];
    for (const candidate of candidates) {
      try {
        const serialized = JSON.stringify(context ? {
          userCompany: context.userCompany || '',
          userRole: context.userRole,
          generation: getLeadCacheGeneration(userId),
          leads: candidate
        } : candidate);
        if (writeSessionFastCache(key, serialized)) break;
      } catch (e) {}
    }
  } catch (e) {
    // IndexedDB remains the source for the complete cache when storage is unavailable.
  }
}

/**
 * Cache current leads array to IndexedDB using safe mobile-optimized chunked writing
 * Prevents transaction timeouts, IPC buffer limits, and memory crashes on mobile browsers
 */
export async function saveLeadsLocally(leads, generation) {
  if (!Array.isArray(leads) || leads.length === 0) return false;
  try {
    const db = await openOfflineDB();
    if (!db) return false;
    const cacheScope = getLeadCacheScope() || 'default';
    const cacheGeneration = generation || getLeadCacheGeneration(cacheScope) || 'default';

    // Chunk size: 1500 items per transaction to stay well under mobile RAM & transaction timeout limits
    const CHUNK_SIZE = 1500;
    for (let i = 0; i < leads.length; i += CHUNK_SIZE) {
      const chunk = leads.slice(i, i + CHUNK_SIZE);
      const sanitized = chunk
        .map((lead) => sanitizeLeadForLocalStore(lead, cacheScope, cacheGeneration))
        .filter(Boolean);
      if (sanitized.length === 0) continue;
      // Encrypt BEFORE opening readwrite tx (Golden IDB Rule: never await WebCrypto inside a tx)
      const encrypted = await encryptLocalRecordsBatch(
        sanitized,
        ['id', '__cacheScope', '__cacheGeneration'],
        'supuja_crm_offline_db:leads'
      );
      if (encrypted.length === 0) return false;

      const saved = await new Promise((resolve) => {
        try {
          const tx = db.transaction(STORES.LEADS_CACHE, 'readwrite');
          const store = tx.objectStore(STORES.LEADS_CACHE);

          for (const item of encrypted) {
            store.put(item);
          }

          tx.oncomplete = () => resolve(true);
          tx.onerror = (e) => {
            console.warn(`[IndexedDB] Chunk write warning at index ${i}:`, tx.error || e);
            resolve(false);
          };
          tx.onabort = () => {
            console.warn(`[IndexedDB] Chunk write aborted at index ${i}`);
            resolve(false);
          };
        } catch (txErr) {
          console.warn(`[IndexedDB] Transaction error at index ${i}:`, txErr);
          resolve(false);
        }
      });
      if (!saved) return false;

      // Yield briefly to mobile browser main thread to maintain smooth 60fps UI
      if (leads.length > CHUNK_SIZE) {
        await new Promise(r => setTimeout(r, 0));
      }
    }

    return true;
  } catch (err) {
    console.warn('Failed to cache leads locally:', err);
    return false;
  }
}

/**
 * Upsert specific leads into IndexedDB without clearing existing store.
 * Updates existing leads by ID or inserts new ones in safe chunks.
 */
export async function upsertLeadsLocally(leadsToUpsert) {
  const arr = Array.isArray(leadsToUpsert) ? leadsToUpsert : (leadsToUpsert ? [leadsToUpsert] : []);
  if (arr.length === 0) return false;
  try {
    const db = await openOfflineDB();
    if (!db) return false;
    const cacheScope = getLeadCacheScope() || 'default';
    const cacheGeneration = getLeadCacheGeneration(cacheScope) || 'default';

    const CHUNK_SIZE = 1500;
    for (let i = 0; i < arr.length; i += CHUNK_SIZE) {
      const chunk = arr.slice(i, i + CHUNK_SIZE);
      const sanitized = chunk
        .map((lead) => sanitizeLeadForLocalStore(lead, cacheScope, cacheGeneration))
        .filter(Boolean);
      if (sanitized.length === 0) continue;
      // Encrypt BEFORE opening readwrite tx (Golden IDB Rule: never await WebCrypto inside a tx)
      const encrypted = await encryptLocalRecordsBatch(
        sanitized,
        ['id', '__cacheScope', '__cacheGeneration'],
        'supuja_crm_offline_db:leads'
      );
      if (encrypted.length === 0) return false;

      const saved = await new Promise((resolve) => {
        try {
          const tx = db.transaction(STORES.LEADS_CACHE, 'readwrite');
          const store = tx.objectStore(STORES.LEADS_CACHE);

          for (const item of encrypted) {
            store.put(item);
          }

          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
          tx.onabort = () => resolve(false);
        } catch (e) {
          resolve(false);
        }
      });
      if (!saved) return false;

      if (arr.length > CHUNK_SIZE) {
        await new Promise(r => setTimeout(r, 0));
      }
    }

    return true;
  } catch (err) {
    console.warn('Failed to upsert leads locally:', err);
    return false;
  }
}

/**
 * Delete a specific lead from local IndexedDB cache
 */
export async function deleteLeadLocally(leadId) {
  if (!leadId) return false;
  try {
    const db = await openOfflineDB();
    if (!db) return false;
    const tx = db.transaction(STORES.LEADS_CACHE, 'readwrite');
    const store = tx.objectStore(STORES.LEADS_CACHE);
    store.delete(leadId);
    return new Promise((resolve) => {
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    });
  } catch (err) {
    console.warn('Failed to delete lead locally:', err);
    return false;
  }
}

/**
 * Clear leads cache from IndexedDB
 */
export async function clearLocalLeadsCache() {
  try {
    const db = await openOfflineDB();
    if (!db) return false;
    const tx = db.transaction(STORES.LEADS_CACHE, 'readwrite');
    const store = tx.objectStore(STORES.LEADS_CACHE);
    store.clear();
    return new Promise((resolve) => {
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    });
  } catch (err) {
    console.warn('Failed to clear leads cache:', err);
    return false;
  }
}

/**
 * Safely deletes stale lead cache rows from older generations for a single user scope.
 * Always called AFTER the new generation finishes saving so offline cache is never lost.
 * Never touches other users' rows or rows marked is_offline_pending.
 */
export async function pruneOldLeadGenerations(cacheScope, keepGeneration) {
  if (!cacheScope || !keepGeneration) return 0;
  try {
    const db = await openOfflineDB();
    if (!db) return 0;
    // Pass 1: collect candidate stale-generation rows inside a readonly tx
    const candidates = await new Promise((resolve) => {
      const rows = [];
      try {
        const tx = db.transaction(STORES.LEADS_CACHE, 'readonly');
        const store = tx.objectStore(STORES.LEADS_CACHE);
        const cursorReq = store.openCursor();
        cursorReq.onsuccess = (ev) => {
          const cursor = ev.target.result;
          if (!cursor) return;
          const row = cursor.value;
          const belongsToScope = row && row.__cacheScope === cacheScope;
          const isStaleGen = belongsToScope && row.__cacheGeneration !== keepGeneration;
          if (isStaleGen) {
            rows.push(row);
          }
          cursor.continue();
        };
        cursorReq.onerror = () => resolve(rows);
        tx.oncomplete = () => resolve(rows);
        tx.onerror = () => resolve(rows);
        tx.onabort = () => resolve(rows);
      } catch (_txErr) {
        resolve(rows);
      }
    });
    if (candidates.length === 0) return 0;
    // Pass 2: decrypt OUTSIDE tx to protect any is_offline_pending edits
    const idsToDelete = [];
    for (const row of candidates) {
      if (isLeadPreviewRecordId(row?.id)) {
        idsToDelete.push(row.id);
        continue;
      }
      const decrypted = await decryptLocalRecord(row, 'supuja_crm_offline_db:leads');
      if (decrypted && !decrypted.is_offline_pending) {
        idsToDelete.push(row.id);
      }
    }
    if (idsToDelete.length === 0) return 0;
    // Pass 3: delete confirmed stale IDs inside a short readwrite tx
    return await new Promise((resolve) => {
      let deleted = 0;
      try {
        const tx = db.transaction(STORES.LEADS_CACHE, 'readwrite');
        const store = tx.objectStore(STORES.LEADS_CACHE);
        for (const id of idsToDelete) {
          store.delete(id);
          deleted++;
        }
        tx.oncomplete = () => resolve(deleted);
        tx.onerror = () => resolve(0);
        tx.onabort = () => resolve(0);
      } catch (_txErr) {
        resolve(0);
      }
    });
  } catch (err) {
    console.warn('Failed to prune old lead cache generations:', err);
    return 0;
  }
}

/**
 * Read-only summary of local IndexedDB cache counts for the Offline Sync Center.
 * Counts only real lead rows (excluding preview/bucket/meta keys) for the active scope+generation.
 */
export async function getLocalCacheStats(userId = '', userEmail = '') {
  const scope = userId || getLeadCacheScope() || '';
  let meta = null;
  if (scope && typeof window !== 'undefined') {
    try {
      meta = JSON.parse(localStorage.getItem(`crm_leads_complete_cache_v1_${scope}`) || 'null');
    } catch (_e) {}
  }
  const generation = meta?.generation || null;
  const emailScope = String(userEmail || '').trim().toLowerCase();

  const stats = {
    leadsCount: 0,
    offlinePendingLeadsCount: 0,
    checklistsCount: 0,
    delegationsCount: 0,
    meta,
    storageUsageBytes: null,
    storageQuotaBytes: null
  };

  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      if (Number.isFinite(est?.usage)) stats.storageUsageBytes = est.usage;
      if (Number.isFinite(est?.quota)) stats.storageQuotaBytes = est.quota;
    }
  } catch (_e) {}

  try {
    const db = await openOfflineDB();
    if (!db) return stats;

    await new Promise((resolve) => {
      try {
        const tx = db.transaction(
          [STORES.LEADS_CACHE, STORES.CHECKLIST_CACHE, STORES.DELEGATION_CACHE],
          'readonly'
        );
        const leadsStore = tx.objectStore(STORES.LEADS_CACHE);
        const checklistStore = tx.objectStore(STORES.CHECKLIST_CACHE);
        const delegationStore = tx.objectStore(STORES.DELEGATION_CACHE);

        const countLeadsFast = () => {
          const rangeFactory = typeof window !== 'undefined' ? (window.IDBKeyRange || globalThis.IDBKeyRange) : globalThis.IDBKeyRange;
          const scopedIndex = scope && generation && rangeFactory && leadsStore.indexNames?.contains('scopeGeneration')
            ? leadsStore.index('scopeGeneration')
            : null;
          // Use B-tree index count() (<2ms) instead of deserializing 55k+ full lead objects via openCursor().
          const req = scopedIndex
            ? scopedIndex.count(rangeFactory.only([scope, generation]))
            : leadsStore.count();
          req.onsuccess = () => {
            const rawCount = Number(req.result) || 0;
            // Subtract preview metadata row(s) if meta.count already tracks exact real lead count.
            stats.leadsCount = (Number.isSafeInteger(meta?.count) && meta.count >= 0 && rawCount >= meta.count && rawCount - meta.count <= 20)
              ? meta.count
              : rawCount;
          };
          req.onerror = () => {};
        };

        const countByEmail = (store, fieldName, onDone) => {
          const req = store.openCursor();
          let count = 0;
          req.onsuccess = (ev) => {
            const cursor = ev.target.result;
            if (!cursor) {
              onDone(count);
              return;
            }
            const row = cursor.value;
            if (!emailScope || String(row?.[fieldName] || '').trim().toLowerCase() === emailScope) {
              count++;
            }
            cursor.continue();
          };
          req.onerror = () => onDone(count);
        };

        countLeadsFast();
        countByEmail(checklistStore, '__offlineUserEmail', (n) => { stats.checklistsCount = n; });
        countByEmail(delegationStore, '__offlineUserEmail', (n) => { stats.delegationsCount = n; });

        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch (_e) {
        resolve();
      }
    });
  } catch (_err) {}

  return stats;
}

/**
 * Read cached leads from IndexedDB with cursor stream fallback for mobile WebKit IPC limits
 */
export async function getLocalLeads({ onPreview, onTiming, displayFields = false, userCompany, userRole } = {}) {
  // Capture the identity before opening the DB; another tab/user transition
  // must not change the scope of a read that is already in flight.
  const scope = getLeadCacheScope();
  const generation = getLeadCacheGeneration(scope);
  const readStartedAt = globalThis.performance?.now?.() ?? Date.now();
  const reportRead = (count, mode) => {
    const timing = { count, mode, durationMs: Math.round((globalThis.performance?.now?.() ?? Date.now()) - readStartedAt) };
    markLeadStartupTiming('indexeddb-read-complete', timing);
    try { onTiming?.(timing); } catch (_e) {}
  };
  markLeadStartupTiming('indexeddb-read-start');
  try {
    const db = await openOfflineDB();
    if (!db) { reportRead(0, 'unavailable'); return []; }

    return new Promise((resolve) => {
      let isResolved = false;
      let cursorStarted = false;
      let previewDelivered = false;
      let fallbackTimer;
      let hardTimer;
      const filterRows = rows => (rows || []).filter(lead => lead && lead.id &&
        !String(lead.id).startsWith('__') && (!scope || lead.__cacheScope === scope) &&
        (!generation || lead.__cacheGeneration === generation));
      const publishPreview = (rows, limit = 100) => {
        if (isResolved || previewDelivered || typeof onPreview !== 'function') return;
        const preview = filterRows(rows).slice(0, limit);
        if (preview.length === 0) return;
        previewDelivered = true;
        markLeadStartupTiming('indexeddb-preview', { count: preview.length });
        try { onPreview(preview); } catch (e) {}
      };
      const safeResolve = (val, mode = 'cursor') => {
        if (!isResolved) {
          const clean = filterRows(val);
          publishPreview(clean);
          isResolved = true;
          clearTimeout(fallbackTimer);
          clearTimeout(hardTimer);
          reportRead(clean.length, mode);
          resolve(clean);
        }
      };

      const readWithCursor = () => {
        if (cursorStarted || isResolved) return;
        cursorStarted = true;
        try {
          const cursorTx = db.transaction(STORES.LEADS_CACHE, 'readonly');
          const cursorStore = cursorTx.objectStore(STORES.LEADS_CACHE);
          const rangeFactory = window.IDBKeyRange || globalThis.IDBKeyRange;
          const scopedIndex = scope && generation && rangeFactory && cursorStore.indexNames?.contains('scopeGeneration')
            ? cursorStore.index('scopeGeneration')
            : null;
          const cursorReq = scopedIndex
            ? scopedIndex.openCursor(rangeFactory.only([scope, generation]))
            : cursorStore.openCursor();
          const rawItems = [];
          let cursorPreviewQueued = false;
          const collectRaw = (lead) => {
            if (!lead || !lead.id || String(lead.id).startsWith('__')) return;
            if (scope && lead.__cacheScope !== scope) return;
            if (generation && lead.__cacheGeneration !== generation) return;
            rawItems.push(lead);
          };
          cursorReq.onsuccess = (ev) => {
            if (isResolved) return;
            const cursor = ev.target.result;
            if (cursor) {
              if (isLeadPreviewRecordId(cursor.value?.id)) {
                // A preview is a projection of real rows, not another cache page.
              } else if (cursor.value && cursor.value.id && !String(cursor.value.id).startsWith('__bucket_')) {
                collectRaw(cursor.value);
              } else if (cursor.value && Array.isArray(cursor.value.leads)) {
                cursor.value.leads.forEach(collectRaw);
              }
              if (!cursorPreviewQueued && rawItems.length >= 100 && typeof onPreview === 'function') {
                cursorPreviewQueued = true;
                const sample = rawItems.slice(0, 100);
                decryptLocalRecordsBatch(sample, 'supuja_crm_offline_db:leads')
                  .then(decrypted => { if (!isResolved) publishPreview(decrypted); })
                  .catch(() => {});
              }
              cursor.continue();
            } else {
              decryptLocalRecordsBatch(rawItems, 'supuja_crm_offline_db:leads')
                .then(decrypted => safeResolve(decrypted, 'cursor'))
                .catch(() => safeResolve([], 'error'));
            }
          };
          cursorReq.onerror = (e) => {
            console.warn('[IndexedDB] cursor streaming error:', e);
            decryptLocalRecordsBatch(rawItems, 'supuja_crm_offline_db:leads')
              .then(decrypted => safeResolve(decrypted, 'cursor'))
              .catch(() => safeResolve([], 'error'));
          };
        } catch (cursorErr) {
          console.warn('[IndexedDB] cursor fallback exception:', cursorErr);
          safeResolve([]);
        }
      };

      const rangeFactory = window.IDBKeyRange || globalThis.IDBKeyRange;
      if (isMobileLeadDevice() && rangeFactory?.lowerBound) {
        readLeadCacheInPages(db, STORES.LEADS_CACHE, { scope, generation, keyRange: rangeFactory,
          onPreview: publishPreview }).then(rows => safeResolve(rows, 'paged')).catch(error => {
          if (isResolved) return;
          console.warn('[IndexedDB] Mobile page read failed, falling back to cursor:', error);
          hardTimer = setTimeout(() => safeResolve([], 'timeout'), 30000);
          readWithCursor();
        });
        return;
      }

      // Large getAll() results can stall mobile browsers. Try a cursor before
      // treating a slow read as an empty cache and triggering a full download.
      fallbackTimer = setTimeout(readWithCursor, 3000);
      hardTimer = setTimeout(() => {
        console.warn('[IndexedDB] getLocalLeads read timed out');
        safeResolve([], 'timeout');
      }, 30000);

      try {
        const tx = db.transaction(STORES.LEADS_CACHE, 'readonly');
        const store = tx.objectStore(STORES.LEADS_CACHE);
        tx.onabort = readWithCursor;
        // The small stored preview and full bulk read share a transaction.
        // Requesting a preview must not force every lead through a cursor.
        if (scope && typeof onPreview === 'function') {
          const previewRequest = store.get(leadPreviewKey(scope, undefined, displayFields));
          previewRequest.onsuccess = () => {
            const rawPreview = previewRequest.result;
            if (!rawPreview) return;
            decryptLocalRecord(rawPreview, 'supuja_crm_offline_db:leads')
              .then((row) => {
                if (isResolved) return;
                const valid = displayFields ? isLocalLeadPreview(row, scope, generation, userCompany, userRole, true) :
                  row?.__cacheScope === scope && row.__cacheGeneration === generation;
                if (valid) {
                  publishPreview((row.leads || []).map(lead => ({ ...lead,
                    __cacheScope: scope, __cacheGeneration: generation })), displayFields ? LEAD_PREVIEW_LIMIT : 100);
                }
              })
              .catch(() => {});
          };
        }
        let request;
        try {
          const rangeFactory = window.IDBKeyRange || globalThis.IDBKeyRange;
          request = scope && generation && rangeFactory && store.indexNames?.contains('scopeGeneration')
            ? store.index('scopeGeneration').getAll(rangeFactory.only([scope, generation]))
            : store.getAll();
        } catch (syncErr) {
          console.warn('[IndexedDB] store.getAll synchronous throw, falling back to cursor:', syncErr);
          readWithCursor();
          return;
        }

        request.onsuccess = () => {
          clearTimeout(fallbackTimer);
          const res = request.result || [];
          let rawRows = res;
          if (Array.isArray(res) && res.some(r => r && typeof r.id === 'string' && r.id.startsWith('__bucket_'))) {
            let unpacked = [];
            for (const r of res) {
              if (isLeadPreviewRecordId(r?.id)) {
                continue;
              }
              if (Array.isArray(r.leads)) {
                unpacked.push(...r.leads);
              } else if (r && r.id && !String(r.id).startsWith('__bucket_')) {
                unpacked.push(r);
              }
            }
            rawRows = unpacked;
          } else {
            rawRows = res.filter(r => !isLeadPreviewRecordId(r?.id));
          }
          // Decrypt outside the IDB transaction (Golden IDB Rule)
          decryptLocalRecordsBatch(rawRows, 'supuja_crm_offline_db:leads')
            .then(decrypted => safeResolve(decrypted, 'bulk'))
            .catch(() => safeResolve([], 'error'));
        };

        request.onerror = (e) => {
          console.warn('[IndexedDB] store.getAll async error, attempting cursor streaming fallback:', request.error || e);
          readWithCursor();
        };
      } catch (innerErr) {
        console.warn('[IndexedDB] getLocalLeads transaction error, falling back to cursor:', innerErr);
        readWithCursor();
      }
    });
  } catch (err) {
    console.warn('Failed to read local leads:', err);
    reportRead(0, 'error');
    return [];
  }
}

/**
 * Cache current checklists array to IndexedDB for offline browsing
 */
export async function saveChecklistsLocally(checklists, userEmail = '') {
  if (!Array.isArray(checklists) || checklists.length === 0) return;
  try {
    const db = await openOfflineDB();
    if (!db) return;

    const scope = String(userEmail || '').trim().toLowerCase();
    const rawRows = checklists
      .map((item, idx) => {
        if (!item) return null;
        const id = item.id || (item.template?.id ? `${item.template.id}_${item.currentPeriodKey || item.slotInfo?.slot_id || item.slotIndex || idx}` : `chk_${idx}`);
        return { ...item, id, __offlineUserEmail: scope };
      })
      .filter(Boolean);
    const encryptedRows = await encryptLocalRecordsBatch(
      rawRows,
      ['id', '__offlineUserEmail'],
      'supuja_crm_offline_db:checklists'
    );
    if (rawRows.length > 0 && encryptedRows.length === 0) return false;

    const tx = db.transaction(STORES.CHECKLIST_CACHE, 'readwrite');
    const store = tx.objectStore(STORES.CHECKLIST_CACHE);

    const writeRows = () => {
      encryptedRows.forEach((row) => {
        store.put(row);
      });
    };

    if (scope) {
      // Only replace the current user's cached rows so another user on the same browser keeps their cache.
      const cursorReq = store.openCursor();
      cursorReq.onsuccess = (ev) => {
        const cursor = ev.target.result;
        if (cursor) {
          if (String(cursor.value?.__offlineUserEmail || '').trim().toLowerCase() === scope) {
            cursor.delete();
          }
          cursor.continue();
        } else {
          writeRows();
        }
      };
      cursorReq.onerror = () => writeRows();
    } else {
      store.clear();
      writeRows();
    }

    return new Promise((resolve) => {
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  } catch (err) {
    console.warn('Failed to cache checklists locally:', err);
  }
}

/**
 * Read cached checklists from IndexedDB when offline
 */
export async function getLocalChecklists(userEmail = '') {
  try {
    const db = await openOfflineDB();
    if (!db) return [];

    const rawRows = await new Promise((resolve) => {
      const tx = db.transaction(STORES.CHECKLIST_CACHE, 'readonly');
      const store = tx.objectStore(STORES.CHECKLIST_CACHE);
      const request = store.getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => resolve([]);
      tx.onabort = () => resolve([]);
    });
    const rows = await decryptLocalRecordsBatch(rawRows, 'supuja_crm_offline_db:checklists');
    const scope = String(userEmail).trim().toLowerCase();
    return scope ? rows.filter((row) => row.__offlineUserEmail === scope) : rows;
  } catch (e) {
    return [];
  }
}

/**
 * Cache current delegation tasks array to IndexedDB for offline browsing
 */
export async function saveDelegationTasksLocally(tasks, userEmail = '') {
  if (!Array.isArray(tasks) || tasks.length === 0) return;
  try {
    const db = await openOfflineDB();
    if (!db) return;

    const scope = String(userEmail || '').trim().toLowerCase();
    const rawRows = tasks
      .map((t, idx) => {
        if (!t) return null;
        const id = t.id || t.task_id || t.uuid || `del_${idx}`;
        return { ...t, id, __offlineUserEmail: scope };
      })
      .filter(Boolean);
    const encryptedRows = await encryptLocalRecordsBatch(
      rawRows,
      ['id', '__offlineUserEmail'],
      'supuja_crm_offline_db:delegations'
    );
    if (rawRows.length > 0 && encryptedRows.length === 0) return false;

    const tx = db.transaction(STORES.DELEGATION_CACHE, 'readwrite');
    const store = tx.objectStore(STORES.DELEGATION_CACHE);

    const writeRows = () => {
      encryptedRows.forEach((row) => {
        store.put(row);
      });
    };

    if (scope) {
      // Only replace the current user's cached rows so another user on the same browser keeps their cache.
      const cursorReq = store.openCursor();
      cursorReq.onsuccess = (ev) => {
        const cursor = ev.target.result;
        if (cursor) {
          if (String(cursor.value?.__offlineUserEmail || '').trim().toLowerCase() === scope) {
            cursor.delete();
          }
          cursor.continue();
        } else {
          writeRows();
        }
      };
      cursorReq.onerror = () => writeRows();
    } else {
      store.clear();
      writeRows();
    }

    return new Promise((resolve) => {
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  } catch (err) {
    console.warn('Failed to cache delegation tasks locally:', err);
  }
}

/**
 * Read cached delegation tasks from IndexedDB when offline
 */
export async function getLocalDelegationTasks(userEmail = '') {
  try {
    const db = await openOfflineDB();
    if (!db) return [];

    const rawRows = await new Promise((resolve) => {
      const tx = db.transaction(STORES.DELEGATION_CACHE, 'readonly');
      const store = tx.objectStore(STORES.DELEGATION_CACHE);
      const request = store.getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => resolve([]);
      tx.onabort = () => resolve([]);
    });
    const rows = await decryptLocalRecordsBatch(rawRows, 'supuja_crm_offline_db:delegations');
    const scope = String(userEmail).trim().toLowerCase();
    return scope ? rows.filter((row) => row.__offlineUserEmail === scope) : rows;
  } catch (e) {
    return [];
  }
}

/**
 * Queue an offline action (create / update / delete) to disk
 */
export async function enqueueOfflineAction(actionType, entityType, payload) {
  // Enforce Maximum 5-Hour Daily Offline Quota
  const offlineCheck = canPerformOfflineAction();
  if (!offlineCheck.allowed) {
    if (typeof window !== 'undefined') {
      alert(offlineCheck.reason);
    }
    return null;
  }

  try {
    const rules = getOfflineRules();
    const maxItems = Number(rules.maxQueueItemsPerDevice) || 500;
    const existingQueue = await getPendingQueue();
    if (existingQueue.length >= maxItems) {
      showSyncToast(`Offline queue limit (${maxItems} items) reached. Please connect to internet to sync pending changes.`, 'error', 6000);
      return null;
    }

    const db = await openOfflineDB();
    if (!db) return null;

    const resolvedTitle = payload.name || payload.company || payload.title || (
      entityType === 'attendance'
        ? `${payload.out_time ? 'Punch-Out' : 'Punch-In'}: ${payload.empName || payload.emp_name || payload.email || 'Employee'}`
        : `${actionType.toUpperCase()} ${entityType}`
    );

    const queueItem = {
      queueId: `queue_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`,
      actionType, // 'create' | 'update' | 'delete'
      entityType, // 'lead' | 'note' | 'attendance'
      payload,
      title: resolvedTitle,
      timestamp: Date.now(),
      status: 'pending',
      retryCount: 0
    };

    const encryptedQueueItem = await encryptLocalRecord(
      queueItem,
      ['queueId', 'timestamp', 'status'],
      'supuja_crm_offline_db:queue'
    );
    if (!encryptedQueueItem) {
      console.warn('Offline action could not be encrypted (LocalDB locked)');
      return null;
    }

    const tx = db.transaction(STORES.SYNC_QUEUE, 'readwrite');
    const store = tx.objectStore(STORES.SYNC_QUEUE);
    const committed = new Promise((resolve) => {
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    });
    store.put(encryptedQueueItem);

    if (!await committed) {
      console.warn('Offline action could not be committed to IndexedDB');
      return null;
    }

    // Also optimistically save to local leads cache if it's a lead, and wait for commit
    // so supuja_offline_queue_changed listeners always read the updated row.
    if (entityType === 'lead') {
      try {
        const cacheScope = getLeadCacheScope() || 'default';
        const cacheGeneration = getLeadCacheGeneration(cacheScope) || 'default';
        let nextLeadRecord = null;
        if (actionType === 'update' && payload.id) {
          const rawExisting = await new Promise((resolve) => {
            try {
              const rtx = db.transaction(STORES.LEADS_CACHE, 'readonly');
              const getReq = rtx.objectStore(STORES.LEADS_CACHE).get(payload.id);
              getReq.onsuccess = () => resolve(getReq.result || null);
              getReq.onerror = () => resolve(null);
              rtx.onabort = () => resolve(null);
            } catch { resolve(null); }
          });
          const decryptedExisting = rawExisting
            ? await decryptLocalRecord(rawExisting, 'supuja_crm_offline_db:leads')
            : null;
          if (rawExisting && !decryptedExisting) {
            // Existing row is locked or belongs to another key — preserve it untouched.
            nextLeadRecord = null;
          } else {
            const existing = decryptedExisting || {};
            const nowIso = payload.updated_at || new Date().toISOString();
            const existingNotes = Array.isArray(existing.lead_notes) ? [...existing.lead_notes] : [];
            if (payload.noteText || payload.remarks) {
              const noteText = payload.noteText || payload.remarks;
              existingNotes.unshift({
                id: `local_note_${Date.now()}`,
                lead_id: payload.id,
                note_text: noteText,
                created_by: payload.actor || payload.userName || 'System',
                created_at: nowIso
              });
            }
            nextLeadRecord = {
              ...existing,
              ...payload,
              lead_notes: existingNotes,
              is_offline_pending: true,
              updated_at: nowIso,
              last_timestamp: nowIso,
              latest_remark: payload.latest_remark || payload.noteText || payload.remarks || existing.latest_remark || '',
              __cacheScope: cacheScope,
              __cacheGeneration: cacheGeneration
            };
          }
        } else {
          const nowIso = payload.created_at || new Date().toISOString();
          nextLeadRecord = {
            ...payload,
            id: payload.id || queueItem.queueId,
            is_offline_pending: true,
            created_at: nowIso,
            updated_at: nowIso,
            last_timestamp: nowIso,
            __cacheScope: cacheScope,
            __cacheGeneration: cacheGeneration
          };
        }
        if (nextLeadRecord) {
          const encryptedLead = await encryptLocalRecord(
            nextLeadRecord,
            ['id', '__cacheScope', '__cacheGeneration'],
            'supuja_crm_offline_db:leads'
          );
          if (encryptedLead) {
            await new Promise((resolve) => {
              try {
                const cacheTx = db.transaction(STORES.LEADS_CACHE, 'readwrite');
                cacheTx.objectStore(STORES.LEADS_CACHE).put(encryptedLead);
                cacheTx.oncomplete = () => resolve(true);
                cacheTx.onerror = () => resolve(false);
                cacheTx.onabort = () => resolve(false);
              } catch (_txErr) {
                resolve(false);
              }
            });
          }
        }
      } catch (e) {}
    }

    // Trigger local storage event for instant UI reactive sync
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('supuja_offline_queue_changed', { detail: queueItem }));
    }

    return queueItem;
  } catch (err) {
    console.error('Failed to enqueue offline action:', err);
    return null;
  }
}

/**
 * Dispatch a global toast notification event handled by OfflineSyncCenter
 * @param {string} message - Text to display
 * @param {'success' | 'warning' | 'error' | 'info'} type - Toast type ('success' | 'warning' | 'error' | 'info')
 * @param {number} duration - Display time in ms (default 4000)
 */
export function showSyncToast(message, type = 'success', duration = 4000) {
  if (typeof window !== 'undefined' && message) {
    try {
      console.log(`[SyncToast] ${type.toUpperCase()}:`, message);
      window.dispatchEvent(new CustomEvent('supuja_show_sync_toast', {
        detail: { message, type, duration }
      }));
    } catch (e) {
      console.warn('Toast dispatch notice:', e);
    }
  }
}

/**
 * Get all pending actions in the sync queue
 */
export async function getPendingQueue() {
  try {
    const db = await openOfflineDB();
    if (!db) return [];

    const rawItems = await new Promise((resolve) => {
      const tx = db.transaction(STORES.SYNC_QUEUE, 'readonly');
      const store = tx.objectStore(STORES.SYNC_QUEUE);
      const request = store.getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => resolve([]);
      tx.onabort = () => resolve([]);
    });
    const items = await decryptLocalRecordsBatch(rawItems, 'supuja_crm_offline_db:queue');
    items.sort((a, b) => b.timestamp - a.timestamp);
    return items;
  } catch (err) {
    console.warn('Failed to read sync queue:', err);
    return [];
  }
}

/**
 * Get synced history
 */
export async function getSyncHistory() {
  try {
    const db = await openOfflineDB();
    if (!db) return [];

    const rawItems = await new Promise((resolve) => {
      const tx = db.transaction(STORES.SYNC_HISTORY, 'readonly');
      const store = tx.objectStore(STORES.SYNC_HISTORY);
      const request = store.getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => resolve([]);
      tx.onabort = () => resolve([]);
    });
    const items = await decryptLocalRecordsBatch(rawItems, 'supuja_crm_offline_db:history');
    items.sort((a, b) => b.syncedAt - a.syncedAt);
    return items.slice(0, 20);
  } catch (err) {
    return [];
  }
}

/**
 * Clear a specific item from sync queue after successful sync
 */
export async function removeQueueItem(queueId, syncedData = null) {
  try {
    const db = await openOfflineDB();
    if (!db) return;

    let encryptedHistory = null;
    if (syncedData) {
      const historyRecord = {
        id: `hist_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        title: syncedData.title || syncedData.name || 'Synced Item',
        entityType: syncedData.entityType || 'lead',
        actionType: syncedData.actionType || 'create',
        syncedAt: Date.now()
      };
      encryptedHistory = await encryptLocalRecord(
        historyRecord,
        ['id', 'syncedAt'],
        'supuja_crm_offline_db:history'
      );
    }

    await new Promise((resolve) => {
      const tx = db.transaction([STORES.SYNC_QUEUE, STORES.SYNC_HISTORY], 'readwrite');
      const queueStore = tx.objectStore(STORES.SYNC_QUEUE);
      const historyStore = tx.objectStore(STORES.SYNC_HISTORY);

      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);

      queueStore.delete(queueId);

      if (encryptedHistory) {
        historyStore.put(encryptedHistory);
      }
    });

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('supuja_offline_queue_changed'));
    }
  } catch (err) {
    console.warn('Failed to remove queue item:', err);
  }
}

/**
 * Whitelist of verified Supabase Postgres columns for the 'leads' table.
 * All computed, joined, virtual, or non-schema fields are stripped before database communication.
 */
export const VALID_LEAD_DB_COLUMNS = new Set([
  'id', 'lead_ref_id', 'lead_date', 'name', 'company', 'our_company',
  'email', 'phone', 'status', 'client_status', 'priority', 'deal_value', 'source',
  'source_name', 'assigned_to', 'created_by', 'entry_by', 'created_at', 'updated_at',
  'follow_up_date', 'business_type', 'business_gst', 'business_contact_1',
  'business_contact_2', 'business_alt_1', 'business_alt_2', 'business_email_1',
  'business_email_2', 'business_alt_email_1', 'business_alt_email_2',
  'cp1_name', 'cp1_mobile_2', 'cp1_alt_1', 'cp1_alt_2', 'cp1_email_2',
  'cp2_name', 'cp2_mobile_1', 'cp2_mobile_2', 'cp2_alt_1', 'cp2_alt_2',
  'cp2_email_1', 'cp2_email_2', 'cp3_name', 'cp3_mobile_1', 'cp3_mobile_2',
  'cp3_alt_1', 'cp3_alt_2', 'cp3_email_1', 'cp3_email_2', 'state_name',
  'district_name', 'city_name', 'sales_target_location_id', 'tehsil_name', 'block_name', 'pin_code',
  'address', 'requirement', 'investment', 'buying_timeline',
  'calling_status', 'product_category', 'interested_products'
]);

/**
 * Strips all non-database / virtual / computed fields before sending to Supabase
 * Strictly whitelists against real Postgres columns on the 'leads' table
 */
export function sanitizeLeadPayloadForDb(payload, isUpdate = false) {
  if (!payload || typeof payload !== 'object') return {};
  const input = { ...payload };

  if (input.next_follow_up_date && !input.follow_up_date) {
    input.follow_up_date = input.next_follow_up_date;
  }

  const clean = {};
  for (const key of Object.keys(input)) {
    if (VALID_LEAD_DB_COLUMNS.has(key)) {
      clean[key] = input[key];
    }
  }

  if (isUpdate) {
    delete clean.id;
    delete clean.created_at;
  }

  for (const k in clean) {
    if (clean[k] === '' && (k.endsWith('_date') || k.endsWith('_at') || k.endsWith('timestamp') || k === 'assigned_to' || k.endsWith('_id'))) {
      clean[k] = null;
    } else if ((k === 'calling_status' || k === 'product_category') && typeof clean[k] === 'string' && clean[k].trim() === '') {
      clean[k] = null;
    } else if (k === 'interested_products' && (clean[k] === '' || clean[k] === null)) {
      clean[k] = [];
    }
  }

  return clean;
}

/**
 * Synchronizes all pending items with Supabase Postgres database
 */
function toAttendanceDbPayload(payload = {}) {
  const userId = String(payload.userId || payload.user_id || '');
  return {
    tenant_id: payload.tenantId || payload.tenant_id || '00000000-0000-0000-0000-000000000001',
    user_id: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId) ? userId : null,
    emp_code: payload.emp_code || '',
    emp_name: payload.empName || payload.emp_name || '',
    email: String(payload.email || '').trim().toLowerCase(),
    department: payload.department || '',
    attendance_date: payload.attendance_date,
    in_time: payload.in_time || null,
    out_time: payload.out_time || null,
    in_location: payload.in_location || 'Office Web Terminal',
    out_location: payload.out_location || null,
    in_method: payload.in_method || 'WEB_PUNCH',
    out_method: payload.out_method || null,
    total_working_minutes: payload.total_working_minutes || 0,
    status: payload.status || 'PRESENT',
    is_regularized: false,
    remarks: payload.remarks || null
  };
}

export async function syncPendingQueue(supabaseClient, onProgress = null, options = {}) {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { success: false, reason: 'offline', count: 0 };
  }

  const queue = (await getPendingQueue())
    .filter(item => !options.entityType || item.entityType === options.entityType)
    .sort((a, b) => a.timestamp - b.timestamp);
  if (queue.length === 0) {
    return { success: true, count: 0 };
  }

  let successCount = 0;
  let failCount = 0;
  let recruiterUser;
  let contactsQueueUser;

  for (const item of queue) {
    try {
      if (item.entityType === 'saas_tenant_change') {
        const actor = (await supabaseClient.auth.getUser()).data?.user?.id;
        if (!actor || actor !== item.payload?.actor) continue;
        const { replayTenantChange } = await import('./saasTenantLocalDb');
        await replayTenantChange(item.payload);
        await removeQueueItem(item.queueId, item);
        successCount++;
        continue;
      }
      if (item.entityType === 'saas_plan_catalog') {
        const actor = (await supabaseClient.auth.getUser()).data?.user?.id;
        if (!actor || actor !== item.payload?.actor) continue;
        const { replayPlanChange } = await import('./saasPlanLocalDb');
        await replayPlanChange(item.payload);
        await removeQueueItem(item.queueId, item);
        successCount++;
        continue;
      }
      if (item.entityType === 'call_contacts') {
        contactsQueueUser ??= (await supabaseClient.auth.getUser()).data?.user?.id || '';
        if (!contactsQueueUser || contactsQueueUser !== item.payload?.scope?.userId) continue;
      }
      if (item.entityType === 'recruiter') {
        recruiterUser ??= (await supabaseClient.auth.getUser()).data?.user?.id || '';
        if (recruiterUser !== item.payload?.scope?.userId) continue;
      }
      if (onProgress) onProgress(item, 'syncing');

      if (item.entityType === 'lead') {
        if (item.actionType === 'create') {
          const noteText = item.payload.noteText || item.payload.remarks;
          const actor = item.payload.created_by || item.payload.actor || 'System';
          const cleanPayload = sanitizeLeadPayloadForDb(item.payload, false);
          delete cleanPayload.id; // Guarantee fresh UUID and zero leads_pkey collision on insert

          let inserted = null;
          let insertError = null;
          for (let attempt = 0; attempt < 4; attempt++) {
            const { data, error } = await supabaseClient
              .from('leads')
              .insert([cleanPayload])
              .select()
              .single();
            if (!error) {
              inserted = data;
              insertError = null;
              break;
            }

            // If duplicate pkey (23505), strip id and retry with fresh UUID
            if (error.code === '23505' && cleanPayload.id) {
              delete cleanPayload.id;
              insertError = error;
              continue;
            }

            const match = error.message && error.message.match(/Could not find the '([^']+)' column/i);
            if (match && match[1] && cleanPayload[match[1]] !== undefined) {
              delete cleanPayload[match[1]];
              insertError = error;
            } else {
              insertError = error;
              break;
            }
          }
          if (insertError) throw insertError;

          if (inserted && noteText) {
            try {
              await supabaseClient.from('lead_notes').insert([{
                lead_id: inserted.id,
                note_text: noteText,
                created_by: actor
              }]);
            } catch (e) {}
          }

          await removeQueueItem(item.queueId, { ...item, title: cleanPayload.name || cleanPayload.company });
          successCount++;
        } else if (item.actionType === 'update') {
          const targetId = item.payload.id;
          if (!targetId || String(targetId).startsWith('queue_')) {
            await removeQueueItem(item.queueId);
            continue;
          }

          const noteText = item.payload.noteText || item.payload.remarks;
          const actor = item.payload.created_by || item.payload.actor || 'System';
          const cleanPayload = sanitizeLeadPayloadForDb(item.payload, true);
          if (Object.keys(cleanPayload).length > 0 && !cleanPayload.updated_at) {
            cleanPayload.updated_at = item.payload?.updated_at || new Date().toISOString();
          }

          if (Object.keys(cleanPayload).length > 0) {
            let updateError = null;
            for (let attempt = 0; attempt < 4; attempt++) {
              if (Object.keys(cleanPayload).length === 0) break;
              const { error } = await supabaseClient
                .from('leads')
                .update(cleanPayload)
                .eq('id', targetId);
              if (!error) {
                updateError = null;
                break;
              }
              const match = error.message && error.message.match(/Could not find the '([^']+)' column/i);
              if (match && match[1] && cleanPayload[match[1]] !== undefined) {
                delete cleanPayload[match[1]];
                updateError = error;
              } else {
                updateError = error;
                break;
              }
            }
            if (updateError) throw updateError;
          }

          if (noteText) {
            try {
              await supabaseClient.from('lead_notes').insert([{
                lead_id: targetId,
                note_text: noteText,
                created_by: actor
              }]);
            } catch (e) {}
          }

          await removeQueueItem(item.queueId, { ...item, title: item.payload.name || item.payload.company || `Lead #${targetId}` });
          successCount++;
        } else if (item.actionType === 'delete') {
          if (item.payload.id && !String(item.payload.id).startsWith('queue_')) {
            await supabaseClient.from('leads').delete().eq('id', item.payload.id);
          }
          await removeQueueItem(item.queueId, item);
          successCount++;
        }
      } else if (item.entityType === 'attendance') {
        const payload = toAttendanceDbPayload(item.payload);
        const empDisplay = payload.emp_name || item.payload?.empName || item.payload?.emp_name || payload.email || 'Employee';
        if (payload.out_time) {
          const { data, error } = await supabaseClient
            .from('attendance_records')
            .update({
              out_time: payload.out_time,
              out_location: payload.out_location,
              out_method: payload.out_method,
              total_working_minutes: payload.total_working_minutes,
              status: payload.status,
              remarks: payload.remarks
            })
            .match({ email: payload.email, attendance_date: payload.attendance_date, tenant_id: payload.tenant_id })
            .select('id');

          if (error) throw error;
          if (!data?.length) throw new Error('Matching attendance punch-in was not found for punch-out');
          await removeQueueItem(item.queueId, { ...item, title: `Punch-Out: ${empDisplay}` });
          successCount++;
        } else {
          const { error } = await supabaseClient
            .from('attendance_records')
            .upsert([payload], { onConflict: 'email,attendance_date' });

          if (error) throw error;
          await removeQueueItem(item.queueId, { ...item, title: `Punch-In: ${empDisplay}` });
          successCount++;
        }
      } else if (item.entityType === 'lead_note') {
        const payload = item.payload;
        if (payload.lead_id && !String(payload.lead_id).startsWith('queue_')) {
          const { error } = await supabaseClient
            .from('lead_notes')
            .insert([{
              lead_id: payload.lead_id,
              note_text: payload.note_text,
              created_by: payload.created_by
            }]);
          if (error) throw error;
        }
        await removeQueueItem(item.queueId, { ...item, title: `Note: ${payload.note_text?.slice(0, 20)}` });
        successCount++;
      } else if (item.entityType === 'checklist_response') {
        const payload = item.payload || {};
        const templateId = payload.template_id;
        const periodKey = payload.period_key;
        const rawEmail = payload.employee_email || '';
        const emailClean = rawEmail.replace(/^\[([^\]]+)\].*$/, '$1').trim().toLowerCase();

        // 1. Check if submission is already in Supabase database
        let alreadyExists = false;
        if (payload.id) {
          const { data: existById } = await supabaseClient
            .from('checklist_submissions')
            .select('id')
            .eq('id', payload.id)
            .eq('tenant_id', payload.tenant_id || payload.tenantId || '00000000-0000-0000-0000-000000000001')
            .maybeSingle();
          if (existById) alreadyExists = true;
        }

        if (!alreadyExists && templateId && periodKey && emailClean) {
          const { data: existByKey } = await supabaseClient
            .from('checklist_submissions')
            .select('id')
            .eq('template_id', templateId)
            .eq('employee_email', emailClean)
            .eq('period_key', periodKey)
            .eq('tenant_id', payload.tenant_id || payload.tenantId || '00000000-0000-0000-0000-000000000001')
            .maybeSingle();
          if (existByKey) alreadyExists = true;
        }

        if (alreadyExists) {
          await removeQueueItem(item.queueId, { ...item, title: `Checklist: ${payload.template_title || payload.period_key}` });
          successCount++;
          continue;
        }

        // 2. Direct Supabase Upsert (Robust, bypasses server action drops)
        const responses = payload.responses || {};
        const items = Array.isArray(payload.items) ? payload.items : [];
        const completedCount = items.filter(it => {
          const val = responses[it.id];
          return val !== undefined && val !== null && val !== '' && val !== false;
        }).length;
        const isAllDone = items.length > 0 && completedCount >= items.length;
        const status = payload.status || (isAllDone ? 'COMPLETED' : 'PARTIAL');

        const subPayload = {
          id: payload.id || (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `sub_${Date.now()}`),
          tenant_id: payload.tenant_id || '00000000-0000-0000-0000-000000000001',
          template_id: templateId,
          template_title: payload.template_title || 'Checklist',
          frequency: (payload.frequency || 'DAILY').toUpperCase(),
          period_key: periodKey,
          employee_id: payload.employee_id || null,
          employee_name: payload.employee_name || 'Employee',
          employee_email: emailClean,
          department: payload.department || 'General',
          status,
          items_completed_count: payload.items_completed_count !== undefined ? payload.items_completed_count : completedCount,
          items_total_count: payload.items_total_count !== undefined ? payload.items_total_count : items.length,
          responses,
          submitted_at: payload.submitted_at || new Date().toISOString(),
          submission_notes: payload.submission_notes || '',
          verification_status: payload.verification_status || 'PENDING',
          updated_at: new Date().toISOString()
        };

        const { error: upsertErr } = await supabaseClient
          .from('checklist_submissions')
          .upsert([subPayload], { onConflict: 'template_id,employee_email,period_key' });

        if (upsertErr) {
          const { submitChecklistResponse } = await import('@/app/actions/checklist');
          const res = await submitChecklistResponse(
            { ...payload, employee_email: emailClean, isOfflineSync: true },
            payload.tenant_id || payload.tenantId
          );
          if (!res?.success) {
            throw new Error(res?.error || 'Checklist sync was not confirmed');
          }
        }

        await removeQueueItem(item.queueId, { ...item, title: `Checklist: ${payload.template_title || payload.period_key}` });
        successCount++;
      } else if (item.entityType === 'delegation_task') {
        const payload = item.payload;
        const { createDelegationTask } = await import('@/app/actions/delegationTask');
        const res = await createDelegationTask(payload, payload.tenantId || payload.tenant_id);
        if (!res?.success) {
          throw new Error(res?.error || 'Delegation task sync was not confirmed');
        }
        await removeQueueItem(item.queueId, { ...item, title: `Task: ${payload.title}` });
        successCount++;
      } else if (item.entityType === 'delegation_update') {
        const payload = item.payload;
        const { updateTaskStatus } = await import('@/app/actions/delegationTask');
        const res = await updateTaskStatus(payload);
        if (!res?.success) {
          throw new Error(res?.error || 'Delegation update sync was not confirmed');
        }
        await removeQueueItem(item.queueId, { ...item, title: `Task Status: ${payload.status || 'Updated'}` });
        successCount++;
      } else if (item.entityType === 'recruiter') {
        const { applyRecruiterMutation } = await import('@/app/actions/recruitment');
        const result = await applyRecruiterMutation(item.payload);
        if (!result?.success) throw new Error(result?.error || 'Recruiter change could not be synced.');
        await removeQueueItem(item.queueId, item);
        const { notifyRecruiterSync } = await import('./recruiterLocalDb');
        notifyRecruiterSync({
          tenantId: item.payload.scope.tenantId,
          candidateId: item.payload.payload?.candidate_id || null
        });
        successCount++;
      } else if (item.entityType === 'call_contacts') {
        const { scope, sealed } = item.payload;
        const params = new URLSearchParams({ viewer: scope.userId, tenant_id: scope.tenantId, branch: scope.branch });
        const result = await fetch(`/api/plivo/call-contacts?${params}`, {
          method: 'POST', credentials: 'same-origin', cache: 'no-store',
          headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sealed }),
          signal: AbortSignal.timeout(15000),
        });
        const data = await result.json();
        if (!result.ok || !data.changed) throw new Error(data.error || 'Contacts sync could not be confirmed.');
        await removeQueueItem(item.queueId, { ...item, title: 'Contacts change' });
        if (typeof window !== 'undefined') window.dispatchEvent(new Event('crm_call_contacts_changed'));
        successCount++;
      } else if (item.entityType === 'registration_lifecycle') {
        // Isolated opt-in handler. Existing lead/calling/attendance queue paths are unchanged.
        const actions = await import('@/app/actions/clientRegistrationSync');
        const payload = item.payload;
        const result = item.actionType === 'archive'
          ? await actions.deleteClientRegistrationDraft(payload.id, payload.reason)
          : item.actionType === 'save'
            ? await actions.saveClientRegistrationDraft(payload, payload.userCompany || '', payload.actor || '')
            : item.actionType === 'submit'
              ? await actions.submitClientRegistrationAndSync(payload, payload.userCompany || '', payload.actor || '')
              : { success: false, error: 'Unsupported registration operation.' };
        if (!result?.success) throw new Error(result?.error || 'Registration sync was not confirmed.');
        if (result.lead) {
          await upsertLeadsLocally([result.lead]);
          if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('crm_leads_imported', { detail: [result.lead] }));
        }
        const { notifyRegistrationChanged } = await import('./clientRegistrationLifecycle');
        notifyRegistrationChanged(result.lead || result.draft);
        await removeQueueItem(item.queueId, item);
        successCount++;
      } else if (item.entityType === 'attendance_regularize') {
        const payload = item.payload;
        const { applyMissingAttendance } = await import('@/app/actions/attendance');
        const res = await applyMissingAttendance(payload);
        if (!res?.success) {
          throw new Error(res?.error || 'Attendance request sync was not confirmed');
        }
        await removeQueueItem(item.queueId, { ...item, title: `Regularize: ${payload.attendanceDate}` });
        successCount++;
      } else if (item.entityType === 'task_planner_create') {
        const payload = item.payload;
        const { id: tempId, __offline_pending, __scopeKey, ...createPayload } = payload || {};
        const { createTaskPlannerItem } = await import('@/app/actions/taskPlanner');
        const res = await createTaskPlannerItem(createPayload, createPayload.tenant_id || createPayload.tenantId);
        if (!res?.success) throw new Error(res?.error || 'Task planner create sync failed');
        if (res.data) {
          const { replaceLocalTaskId } = await import('./taskPlannerLocalDb');
          await replaceLocalTaskId(tempId, res.data, __scopeKey || '');
        }
        await removeQueueItem(item.queueId, { ...item, title: `Task: ${payload.title}` });
        successCount++;
      } else if (item.entityType === 'task_planner_update') {
        const payload = item.payload;
        const { updateTaskPlannerItem } = await import('@/app/actions/taskPlanner');
        const res = await updateTaskPlannerItem(payload.id, payload.updates, payload.tenant_id || payload.tenantId);
        if (!res?.success) throw new Error(res?.error || 'Task planner update sync failed');
        await removeQueueItem(item.queueId, { ...item, title: `Update: ${payload.updates?.title || payload.id}` });
        successCount++;
      } else if (item.entityType === 'task_planner_status') {
        const payload = item.payload;
        const { updateTaskPlannerStatus } = await import('@/app/actions/taskPlanner');
        const res = await updateTaskPlannerStatus(payload.id, payload.status, payload.notes || '', payload.actualMinutes ?? null, payload.tenant_id || payload.tenantId);
        if (!res?.success) throw new Error(res?.error || 'Task planner status sync failed');
        await removeQueueItem(item.queueId, { ...item, title: `Status: ${payload.status}` });
        successCount++;
      } else if (item.entityType === 'task_planner_carry') {
        const payload = item.payload;
        const { carryForwardTask } = await import('@/app/actions/taskPlanner');
        const res = await carryForwardTask(payload.id, payload.targetDate, payload.tenant_id || payload.tenantId);
        if (!res?.success) throw new Error(res?.error || 'Task planner carry forward sync failed');
        await removeQueueItem(item.queueId, { ...item, title: `Carry: ${payload.targetDate}` });
        successCount++;
      } else if (item.entityType === 'task_planner_delete') {
        const payload = item.payload;
        const { deleteTaskPlannerItem } = await import('@/app/actions/taskPlanner');
        const res = await deleteTaskPlannerItem(payload.id, payload.tenant_id || payload.tenantId);
        if (!res?.success) throw new Error(res?.error || 'Task planner delete sync failed');
        await removeQueueItem(item.queueId, { ...item, title: `Trash: ${payload.id}` });
        successCount++;
      } else if (item.entityType === 'task_planner_restore') {
        const payload = item.payload;
        const { restoreTaskPlannerItem } = await import('@/app/actions/taskPlanner');
        const res = await restoreTaskPlannerItem(payload.id, payload.tenant_id || payload.tenantId);
        if (!res?.success) throw new Error(res?.error || 'Task planner restore sync failed');
        await removeQueueItem(item.queueId, { ...item, title: `Restore: ${payload.id}` });
        successCount++;
      } else if (item.entityType === 'task_planner_permanent_delete') {
        const payload = item.payload;
        const { permanentDeleteTaskPlannerItem } = await import('@/app/actions/taskPlanner');
        const res = await permanentDeleteTaskPlannerItem(payload.id, payload.tenant_id || payload.tenantId);
        if (!res?.success) throw new Error(res?.error || 'Task planner permanent delete sync failed');
        await removeQueueItem(item.queueId, { ...item, title: `Purge: ${payload.id}` });
        successCount++;
      }
    } catch (itemErr) {
      // The force action implements only these entity types. An unsupported
      // item must stay queued if its primary sync failed.
      if (['lead', 'attendance', 'lead_note'].includes(item.entityType)) {
        try {
          const { forceSyncOfflineItem } = await import('@/app/actions/offlineForceSync');
          const fallbackItem = item.entityType === 'attendance'
            ? { ...item, payload: toAttendanceDbPayload(item.payload) }
            : item;
          const fallbackRes = await forceSyncOfflineItem(fallbackItem);
          if (fallbackRes && fallbackRes.success) {
            await removeQueueItem(item.queueId, fallbackRes.item || item);
            successCount++;
            continue;
          }
        } catch (fbErr) {
          console.warn('Layer 2 force-sync fallback notice:', fbErr);
        }
      }

      const errMsg = itemErr?.message || itemErr?.details || String(itemErr);
      console.error('[OFFLINE SYNC FAILED ITEM]', item.queueId, item.actionType, errMsg, itemErr);
      failCount++;
      const currentRetries = (item.retryCount || 0) + 1;
      
      try {
        const db = await openOfflineDB();
        if (db) {
          // Encrypt BEFORE opening readwrite tx (Golden IDB Rule)
          const encryptedRetryItem = await encryptLocalRecord(
            {
              ...item,
              retryCount: currentRetries,
              lastError: errMsg
            },
            ['queueId', 'timestamp', 'status'],
            'supuja_crm_offline_db:queue'
          );
          if (encryptedRetryItem) {
            await new Promise((resolve) => {
              const tx = db.transaction(STORES.SYNC_QUEUE, 'readwrite');
              tx.oncomplete = () => resolve(true);
              tx.onerror = () => resolve(false);
              tx.onabort = () => resolve(false);
              // ZERO DATA LOSS GUARANTEE: Never delete user actions on error. Always keep full payload preserved in IndexedDB.
              tx.objectStore(STORES.SYNC_QUEUE).put(encryptedRetryItem);
            });
          }
        }
      } catch (e) {}
    }
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('supuja_offline_sync_completed', { 
      detail: { successCount, failCount } 
    }));
  }

  return { success: failCount === 0, count: successCount, failed: failCount };
}

/**
 * Determines whether an entire module/tab is permitted to display data when disconnected
 * If Master Offline Switch is disabled, or if the module is restricted to Online-Only, returns false.
 */
export function isModuleAllowedOffline(tabId = '') {
  if (typeof navigator !== 'undefined' && navigator.onLine) {
    return true;
  }

  const rules = getOfflineRules();

  // 1. If Master Offline Mode is disabled, NO data module is allowed offline!
  if (!rules.isOfflineEnabled) {
    return tabId === 'system_offline_rules' || tabId === 'settings';
  }

  const features = rules.features || {};

  switch (tabId) {
    case 'home':
      return features.homeWorkspace !== false;

    case 'task_planner':
      return !!features.taskPlanner;

    case 'leads':
      return !!(features.leadStatusUpdate || features.leadNotes || features.profileEdit || features.leadFollowUp);

    case 'report':
      return !!features.clientReport;

    case 'registration':
      return !!features.clientRegistration;

    case 'checklist':
      return !!features.checklistSubmit;

    case 'delegation':
      return !!(features.delegationStatusUpdate || features.delegationCreate);

    case 'attendance':
      return !!(features.attendancePunch || features.attendanceRegularization);

    case 'field_force':
    case 'field-force':
      return features.fieldForce === true;

    case 'channel_ops':
    case 'channel-operations':
      return features.channelOperations === true;

    case 'party':
      return !!features.partyMasterEdit;

    case 'location_master':
    case 'location_territory':
    case 'location-master':
      return !!features.locationMaster;

    case 'orders':
      return !!features.orders;

    case 'mrp':
      return !!features.mrp;

    case 'mrp_against':
      return !!features.mrpAgainst;

    case 'recruiter':
      return !!features.recruiter;

    case 'joining':
      return !!features.joining;

    case 'dashboard':
    case 'analytics':
      return !!features.analytics;

    case 'team':
      return !!features.teamManagement;

    case 'user_management_new':
      return !!features.userManagement;

    case 'workplace':
      return !!features.workplaceWms;

    case 'public_users':
      return !!features.publicUsers;

    case 'callcenter':
      return !!features.callCenter;

    case 'call_contacts':
      return features.callCenter === true;

    case 'calladmin':
      return !!features.callAdmin;

    case 'aicallcenter':
      return !!features.aiCallCenter;

    case 'whatsapp_official':
      return !!features.whatsappOfficial;

    case 'whatsapp_unofficial':
      return !!features.whatsappUnofficial;

    case 'ai':
    case 'new_swan_ai':
      return !!features.aiAssistant;

    case 'aiadmin':
      return !!features.aiAdmin;

    case 'aiknowledgebase':
      return !!features.aiKnowledgeBase;

    case 'admin_message_config':
    case 'sms_config':
    case 'rcs_config':
    case 'email_config':
      return !!features.adminMessageConfig;

    case 'system_offline_rules':
    case 'offline_rule':
    case 'settings':
      return true;

    default:
      return false;
  }
}

