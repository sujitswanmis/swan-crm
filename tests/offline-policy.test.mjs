import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const actionSource = fs.readFileSync(new URL('../src/app/actions/offlineRules.js', import.meta.url), 'utf8');
const actionCode = actionSource.slice(actionSource.indexOf('const DEFAULT_OFFLINE_RULES'))
  .replaceAll('export async function', 'async function');

function policyHarness({ savedFeatures = {}, readError = null } = {}) {
  let saved;
  const admin = {
    from(table) {
      return {
        select() { return this; },
        eq() { return this; },
        async maybeSingle() {
          if (table === 'user_roles') return { data: { role: 'admin', emp_name: 'Admin' }, error: null };
          return { data: savedFeatures ? { permissions: { features: savedFeatures } } : null, error: readError };
        },
        async upsert(row) { saved = row.permissions; return { error: null }; }
      };
    }
  };
  const context = {
    getAdminClient: () => admin,
    createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'admin-id', email: 'admin@example.com' } } }) } }),
    logAuditAction: async () => {},
    console: { warn() {}, error() {} }
  };
  const actions = vm.runInNewContext(`${actionCode}\n({ getOfflineRuleSettings, saveOfflineRuleSettings, DEFAULT_OFFLINE_RULES })`, context);
  return { ...actions, get saved() { return saved; } };
}

test('every policy toggle survives cloud save and reload', async () => {
  const harness = policyHarness({ savedFeatures: { leadNotes: true } });
  const requested = Object.fromEntries(Object.keys(harness.DEFAULT_OFFLINE_RULES.features).map((key) => [key, true]));
  requested.leadNotes = false;
  const result = await harness.saveOfflineRuleSettings({
    isOfflineEnabled: true, dailyQuotaHours: 5, monthlyQuotaHours: 50,
    features: requested, autoSyncOnReconnect: true, maxQueueItemsPerDevice: 500
  });
  assert.equal(result.success, true);
  assert.deepEqual(Object.keys(harness.saved.features).sort(), Object.keys(requested).sort());
  assert.equal(harness.saved.features.leadNotes, false);
  assert.equal(harness.saved.features.workplaceWms, true);
});

test('old partial policy submissions preserve stored feature values', async () => {
  const harness = policyHarness({ savedFeatures: { delegationCreate: false, checklistSubmit: true } });
  const result = await harness.saveOfflineRuleSettings({
    isOfflineEnabled: true, features: { leadNotes: false }
  });
  assert.equal(result.success, true);
  assert.equal(harness.saved.features.delegationCreate, false);
  assert.equal(harness.saved.features.checklistSubmit, true);
  assert.equal(harness.saved.features.leadNotes, false);
});

test('policy read failure is reported instead of replacing device rules with defaults', async () => {
  const harness = policyHarness({ readError: { message: 'network error' } });
  const result = await harness.getOfflineRuleSettings();
  assert.equal(result.success, false);
  assert.equal(result.settings, undefined);
});

function serviceWorkerHarness() {
  const handlers = {};
  const cacheMaps = new Map();
  let online = true;
  const cacheKey = (request) => typeof request === 'string' ? request : request.url;
  const caches = {
    async open(name) {
      if (!cacheMaps.has(name)) cacheMaps.set(name, new Map());
      const entries = cacheMaps.get(name);
      return {
        async keys() { return Array.from(entries.keys(), url => new Request(url)); },
        async match(request) { return entries.get(cacheKey(request))?.clone(); },
        async put(request, response) { entries.set(cacheKey(request), response.clone()); }
      };
    }
  };
  const self = {
    location: { origin: 'https://crm.test' },
    addEventListener(name, handler) { handlers[name] = handler; },
    skipWaiting() {},
    clients: { async claim() {} }
  };
  const fetch = async (request) => {
    if (!online) throw new Error('offline');
    const url = new URL(typeof request === 'string' ? request : request.url);
    const response = new Response(`<html>${url.pathname}</html>`, {
      status: 200, headers: { 'content-type': 'text/html' }
    });
    Object.defineProperty(response, 'url', { value: url.href });
    return response;
  };
  vm.runInNewContext(fs.readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), {
    self, caches, Request, Response, URL, fetch, console, Promise, encodeURIComponent
  });
  const message = async (data) => {
    const work = [];
    handlers.message({ data, waitUntil(promise) { work.push(promise); } });
    await Promise.all(work);
  };
  const navigate = async (path) => {
    let responsePromise;
    const work = [];
    handlers.fetch({
      request: { method: 'GET', mode: 'navigate', url: `https://crm.test${path}` },
      respondWith(promise) { responsePromise = promise; },
      waitUntil(promise) { work.push(promise); }
    });
    await Promise.all(work);
    return responsePromise ? responsePromise : null;
  };
  return { message, navigate, setOnline(value) { online = value; } };
}

test('offline refresh uses only the active account’s cached workspace', async () => {
  const sw = serviceWorkerHarness();
  await sw.message({ type: 'OFFLINE_SESSION_READY', userId: 'user-a', pageUrl: 'https://crm.test/checklist' });
  sw.setOnline(false);
  assert.match(await (await sw.navigate('/checklist')).text(), /<html>\/checklist<\/html>/);
  await sw.message({ type: 'OFFLINE_SESSION_READY', userId: 'user-b', pageUrl: 'https://crm.test/checklist' });
  const otherAccount = await sw.navigate('/checklist');
  assert.equal(otherAccount.status, 503);
  assert.doesNotMatch(await otherAccount.text(), /<html>\/checklist<\/html>/);
});

test('attendance queue sends verification evidence with the correct tenant and original punch time', async () => {
  const source = fs.readFileSync(new URL('../src/utils/offlineSync.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const start = source.indexOf('function toAttendanceReplay');
  const end = source.indexOf('/**\n * Determines whether an entire module', start);
  assert.ok(start > 0 && end > start);
  let inserted;
  const queue = [{
    queueId: 'queue-1', entityType: 'attendance', actionType: 'create',
    payload: {
      email: 'EMPLOYEE@EXAMPLE.COM', userId: 'c2dba786-d4e4-4c91-b850-5ca5ab37bce0',
      empName: 'Employee', tenantId: 'tenant-123', attendance_date: '2026-10-17',
      in_time: '2026-10-17T03:30:00.000Z', in_location: 'Office', evidence: { fix: { accuracy: 8 } }, clientPlatform: 'web', status: 'PRESENT'
    }
  }];
  const sync = vm.runInNewContext(`${source.slice(start, end).replace("await import('@/app/actions/attendance')", 'attendanceActions').replace('export async function syncPendingQueue', 'async function syncPendingQueue')}\nsyncPendingQueue`, {
    navigator: { onLine: true },
    attendanceActions: { async syncAttendancePunch(payload) { inserted = payload; return { success: true }; } },
    getPendingQueue: async () => queue,
    removeQueueItem: async () => {},
    console: { warn() {}, error() {} }
  });
  const client = {};
  const result = await sync(client);
  assert.equal(result.count, 1);
  assert.equal(inserted.evidence.fix.accuracy, 8);
  assert.equal(inserted.clientPlatform, 'web');
  assert.equal(inserted.tenant_id, 'tenant-123');
  assert.equal(inserted.in_time, '2026-10-17T03:30:00.000Z');
  assert.equal(inserted.email, 'employee@example.com');
  assert.equal('userId' in inserted, false);
  assert.equal('empName' in inserted, false);
});

test('sync processes older offline actions before later actions', async () => {
  const source = fs.readFileSync(new URL('../src/utils/offlineSync.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const start = source.indexOf('function toAttendanceReplay');
  const end = source.indexOf('/**\n * Determines whether an entire module', start);
  const calls = [];
  const sync = vm.runInNewContext(`${source.slice(start, end).replace("await import('@/app/actions/attendance')", 'attendanceActions').replace('export async function syncPendingQueue', 'async function syncPendingQueue')}\nsyncPendingQueue`, {
    navigator: { onLine: true },
    attendanceActions: { async syncAttendancePunch(payload) { calls.push(payload.email); return { success: true }; } },
    getPendingQueue: async () => [
      { queueId: 'later', timestamp: 2, entityType: 'attendance', payload: { email: 'later@example.com', attendance_date: '2026-10-17' } },
      { queueId: 'earlier', timestamp: 1, entityType: 'attendance', payload: { email: 'earlier@example.com', attendance_date: '2026-10-17' } }
    ],
    removeQueueItem: async () => {},
    console: { warn() {}, error() {} }
  });
  const client = {};
  const result = await sync(client);
  assert.equal(result.count, 2);
  assert.deepEqual(calls, ['earlier@example.com', 'later@example.com']);
});

test('a failed punch holds later punches for that employee and day only', async () => {
  const removed = [];
  const base = { tenant_id: 'a', email: 'employee@example.com', attendance_date: '2026-10-17' };
  const queue = [base, { ...base, out_time: '2026-10-17T10:00:00Z' },
    { ...base, email: 'other@example.com' }, { ...base, attendance_date: '2026-10-18' },
    { ...base, tenant_id: 'b' }].map((payload, i) => ({ entityType: 'attendance', payload, timestamp: i, queueId: i }));
  const source = fs.readFileSync(new URL('../src/utils/offlineSync.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const start = source.indexOf('function toAttendanceReplay');
  const end = source.indexOf('/**\n * Determines whether an entire module', start);
  const calls = [];
  const sync = vm.runInNewContext(`${source.slice(start, end).replace("await import('@/app/actions/attendance')", 'attendanceActions').replace('export async function syncPendingQueue', 'async function syncPendingQueue')}\nsyncPendingQueue`, {
    navigator: { onLine: true },
    attendanceActions: { async syncAttendancePunch(payload) { calls.push(payload); return { success: calls.length > 1 }; } },
    getPendingQueue: async () => queue,
    removeQueueItem: async key => removed.push(key),
    openOfflineDB: async () => null,
    console: { warn() {}, error() {} }
  });
  const result = await sync({});
  assert.equal(result.failed, 2);
  assert.equal(calls.length, 4);
  assert.deepEqual(removed, [2, 3, 4]);
});

test('attendance force sync scopes punch-out to its tenant', async () => {
  const source = fs.readFileSync(new URL('../src/app/actions/offlineForceSync.js', import.meta.url), 'utf8');
  const start = source.indexOf('const VALID_LEAD_DB_COLUMNS');
  let updated;
  const action = vm.runInNewContext(`${source.slice(start).replace("await import('./attendance')", 'attendanceActions').replace('export async function forceSyncOfflineItem', 'async function forceSyncOfflineItem')}\nforceSyncOfflineItem`, {
    requireAdminUser: async () => ({ tenantId: 'tenant-a' }),
    resolveScopedTenantId(actor, requested) { assert.equal(requested, actor.tenantId); return actor.tenantId; },
    getAdminClient: () => ({}),
    attendanceActions: { async syncAttendancePunch(payload) { updated = payload; return { success: true }; } },
    console: { error() {} }
  });
  const result = await action({ entityType: 'attendance', payload: {
    tenantId: 'tenant-a', email: 'EMPLOYEE@EXAMPLE.COM', attendance_date: '2026-10-17',
    out_time: '2026-10-17T12:00:00.000Z', out_method: 'WEB_PUNCH'
  } });
  assert.equal(result.success, true);
  assert.equal(updated.out_time, '2026-10-17T12:00:00.000Z');
  assert.equal(updated.tenant_id, 'tenant-a');
  assert.equal(updated.attendance_date, '2026-10-17');
  assert.equal(updated.email, 'EMPLOYEE@EXAMPLE.COM');
});

test('failed delegation sync stays queued when no matching force fallback exists', async () => {
  const source = fs.readFileSync(new URL('../src/utils/offlineSync.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const start = source.indexOf('function toAttendanceReplay');
  const end = source.indexOf('/**\n * Determines whether an entire module', start);
  let removed = false;
  const sync = vm.runInNewContext(`${source.slice(start, end).replace("await import('@/app/actions/attendance')", 'attendanceActions').replace('export async function syncPendingQueue', 'async function syncPendingQueue')}\nsyncPendingQueue`, {
    navigator: { onLine: true },
    getPendingQueue: async () => [{ queueId: 'task-1', timestamp: 1, entityType: 'delegation_task', payload: { title: 'Offline task' } }],
    removeQueueItem: async () => { removed = true; },
    openOfflineDB: async () => null,
    console: { warn() {}, error() {} }
  });
  const result = await sync({});
  assert.equal(result.failed, 1);
  assert.equal(removed, false);
});

test('attendance sync logs employee name instead of undefined in history', async () => {
  const source = fs.readFileSync(new URL('../src/utils/offlineSync.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const start = source.indexOf('function toAttendanceReplay');
  const end = source.indexOf('/**\n * Determines whether an entire module', start);
  const removedItems = [];
  const queue = [{
    queueId: 'queue-att-1', entityType: 'attendance', actionType: 'create',
    payload: {
      email: 'EMPLOYEE@EXAMPLE.COM', empName: 'Sujit Verma', tenantId: 'tenant-123',
      attendance_date: '2026-11-26', in_time: '2026-11-26T03:30:00.000Z', status: 'PRESENT'
    }
  }];
  const sync = vm.runInNewContext(`${source.slice(start, end).replace("await import('@/app/actions/attendance')", 'attendanceActions').replace('export async function syncPendingQueue', 'async function syncPendingQueue')}\nsyncPendingQueue`, {
    navigator: { onLine: true },
    attendanceActions: { async syncAttendancePunch() { return { success: true }; } },
    getPendingQueue: async () => queue,
    removeQueueItem: async (id, data) => { removedItems.push(data); },
    console: { warn() {}, error() {} }
  });
  const client = { from: () => ({ async upsert() { return { error: null }; } }) };
  const result = await sync(client);
  assert.equal(result.count, 1);
  assert.equal(removedItems[0].title, 'Punch-In: Sujit Verma');
});

test('forceSyncOfflineItem rejects unsupported entity types instead of falsely succeeding', async () => {
  const source = fs.readFileSync(new URL('../src/app/actions/offlineForceSync.js', import.meta.url), 'utf8');
  const start = source.indexOf('const VALID_LEAD_DB_COLUMNS');
  const action = vm.runInNewContext(`${source.slice(start).replace('export async function forceSyncOfflineItem', 'async function forceSyncOfflineItem')}\nforceSyncOfflineItem`, {
    requireAdminUser: async () => ({ tenantId: 'tenant-a' }),
    resolveScopedTenantId(actor, requested) { assert.equal(requested, actor.tenantId); return actor.tenantId; },
    getAdminClient: () => ({ from() { return {}; } }),
    console: { error() {} }
  });
  const result = await action({ queueId: 'q-del-1', entityType: 'delegation_task', payload: { title: 'Test' } });
  assert.equal(result.success, false);
  assert.match(result.error, /not supported/i);
});

test('isModuleAllowedOffline respects homeWorkspace, taskPlanner, and userManagement toggles', () => {
  const source = fs.readFileSync(new URL('../src/utils/offlineSync.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const start = source.indexOf('export function isModuleAllowedOffline');
  let mockRules = { isOfflineEnabled: true, features: { homeWorkspace: true, taskPlanner: false, userManagement: false } };
  const fn = vm.runInNewContext(`${source.slice(start).replace('export function isModuleAllowedOffline', 'function isModuleAllowedOffline')}\nisModuleAllowedOffline`, {
    navigator: { onLine: false },
    getOfflineRules: () => mockRules
  });
  assert.equal(fn('home'), true);
  assert.equal(fn('task_planner'), false);
  assert.equal(fn('user_management_new'), false);

  mockRules = { isOfflineEnabled: true, features: { homeWorkspace: false, taskPlanner: true, userManagement: true } };
  assert.equal(fn('home'), false);
  assert.equal(fn('task_planner'), true);
  assert.equal(fn('user_management_new'), true);

  mockRules = { isOfflineEnabled: false, features: { homeWorkspace: true, taskPlanner: true, userManagement: true } };
  assert.equal(fn('home'), false);
  assert.equal(fn('task_planner'), false);
  assert.equal(fn('user_management_new'), false);
});

test('saveOfflineRuleSettings clamps maxQueueItemsPerDevice between 50 and 2000', async () => {
  const harness = policyHarness();
  const lowRes = await harness.saveOfflineRuleSettings({ isOfflineEnabled: true, maxQueueItemsPerDevice: 10 });
  assert.equal(lowRes.success, true);
  assert.equal(harness.saved.maxQueueItemsPerDevice, 50);
  const highRes = await harness.saveOfflineRuleSettings({ isOfflineEnabled: true, maxQueueItemsPerDevice: 9999 });
  assert.equal(highRes.success, true);
  assert.equal(harness.saved.maxQueueItemsPerDevice, 2000);
});
