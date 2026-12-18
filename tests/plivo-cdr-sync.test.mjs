import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import crypto from 'node:crypto';

const require = createRequire(import.meta.url);
const swc = require('next/dist/build/swc');
await swc.loadBindings();
const source = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const config = { authId: 'fake', authToken: 'test', isSwan: true };
function load(file, globals = {}, dependencies = {}) {
  const exports = {};
  const modules = {
    'server-only': {}, 'node:crypto': crypto, 'next/server': { NextResponse: Response },
    '@/utils/telephonyConfig': { getWorkspaceTelephonyConfig: async () => config },
    ...dependencies
  };
  const { code } = swc.transformSync(source(file), {
    filename: file, jsc: { target: 'es2022' }, module: { type: 'commonjs' }
  });
  vm.runInNewContext(code, { exports, require(name) {
    assert.ok(name in modules, name);
    return modules[name];
  }, process: { env: {} }, URL, URLSearchParams, AbortSignal, Buffer, setTimeout, ...globals });
  return exports;
}
const lib = 'src/lib/plivoCdrSync.js';
const sync = load(lib);
const now = Date.parse('2026-12-18T00:05:00+05:30');
const leg = { call_uuid: 'a', end_time: '2026-12-17 18:30:01+00:00', total_amount: '0.045', call_duration: 0 };
const context = { user: { id: 'actor' }, company: 'New Swan Group', tenantId: 'tenant', role: { role: 'admin' } };

test('IST midnight, rolling overlap, daily repair and finite history', () => {
  const start = Date.parse('2026-12-18T00:00:00+05:30');
  assert.equal(sync.nextWindow({}, now, 'history').start, start);
  assert.equal(sync.nextWindow({ before: start }, now, 'history').start, start - 86400000);
  assert.equal(sync.nextWindow({ before: start - 89 * 86400000 }, now, 'history'), null);
  assert.equal(sync.nextWindow({}, now, 'daily').end, start);
  assert.equal(sync.nextWindow({ checkedDay: start }, now, 'daily'), null);
  assert.equal(sync.nextWindow({ through: now }, now, 'recent').start, now - 900000);
});

test('unique legs, exact zero values, no guessed currency or ambiguous times', () => {
  const rows = sync.normalizeRows([leg, leg]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].currency, null);
  assert.equal(rows[0].call_duration, 0);
  assert.equal(rows[0].total_amount, '0.045');
  assert.throws(() => sync.normalizeRows([{ ...leg, end_time: '2026-12-18 00:00:01' }]), /invalid_provider/);
});

test('provider timeout preserves saved cursor and retry resumes without count probes', async () => {
  let progress = {}, finished, retry = false;
  const offsets = [];
  const db = { async rpc(name, args) {
    if (name === 'claim_plivo_cdr_sync') return { data: progress };
    if (name === 'save_plivo_cdr_batch') progress = args.p_progress;
    if (name === 'finish_plivo_cdr_sync') finished = args.p_error;
    return { data: 1 };
  } };
  const api = load(lib, { fetch: async url => {
    const offset = Number(url.searchParams.get('offset'));
    offsets.push(offset);
    assert.equal(url.searchParams.get('limit'), '20');
    assert.ok(url.searchParams.has('end_time__lt'));
    if (!retry && offset) throw new DOMException('Timeout', 'TimeoutError');
    return Response.json({ objects: [leg], meta: { next: retry ? null : '/next' } });
  } });
  await assert.rejects(api.syncPlivoCdr(db), /provider_timeout/);
  assert.equal(finished, 'provider_timeout');
  assert.equal(progress.recent.offset, 1);
  assert.equal(progress.through, undefined);
  retry = true;
  const result = await api.syncPlivoCdr(db, { manual: true });
  assert.equal(result.batches, 5);
  assert.deepEqual(offsets.slice(0, 3), [0, 1, 1]);
  assert.ok(progress.through);
  assert.equal(finished, null);
  assert.equal((await api.syncPlivoCdr({ rpc: async () => ({ data: null }) })).status, 'running');
});

test('provider rate limits and malformed pages do not advance the sync checkpoint', async () => {
  for (const reply of [new Response('', { status: 429 }), Response.json({ objects: [], meta: { next: '/next' } })]) {
    const api = load(lib, { fetch: async () => reply });
    const calls = [];
    await assert.rejects(api.syncPlivoCdr({ rpc: async name => {
      calls.push(name);
      return { data: {} };
    } }), /provider_busy|invalid_provider/);
    assert.deepEqual(calls, ['claim_plivo_cdr_sync', 'finish_plivo_cdr_sync']);
  }
});

test('history and daily repair share one paginated import for yesterday', async () => {
  const seen = new Set();
  const api = load(lib, { Date: class extends Date { static now() { return now; } },
    fetch: async url => {
      const key = url.search;
      assert.equal(seen.has(key), false);
      seen.add(key);
      const firstYesterday = url.searchParams.get('end_time__lt') === '2026-12-17 18:30:00'
        && url.searchParams.get('offset') === '0';
      return Response.json({ objects: [leg], meta: { next: firstYesterday ? '/next' : null } });
    }
  });
  let progress = {};
  await api.syncPlivoCdr({ rpc: async (name, args) => {
    if (args.p_progress) progress = args.p_progress;
    return { data: progress };
  } }, { manual: true });
  assert.equal(seen.size, 5);
  assert.equal(progress.checkedDay, Date.parse('2026-12-18T00:00:00+05:30'));
  assert.equal(progress.before, Date.parse('2026-12-16T00:00:00+05:30'));
});

test('reads use Supabase only, validate scope, filter in IST, and revalidate each cached page', async () => {
  let rpcCount = 0;
  const db = {
    from: () => ({ select() { return this; }, eq() { return this; }, maybeSingle: () => ({ data: { revision: 7, error_code: 'provider_timeout' } }) }),
    rpc: async (name, args) => {
      rpcCount++;
      assert.equal(name, 'read_plivo_cdr');
      assert.equal(args.p_search, 'example');
      assert.equal(args.p_tenant, 'tenant');
      assert.equal(args.p_end, '2026-12-18T18:30:00.000Z');
      assert.equal(args.p_limit, 500);
      return { data: { calls: [leg], total: 2 } };
    }
  };
  const params = new URLSearchParams({ search: 'example', limit: '100000', end_date: '2026-12-18T23:59:59+05:30' });
  const result = await sync.readPlivoCdr({ ...context, db }, params);
  assert.equal(result.sync.status, 'failed');
  assert.equal(result.hasMore, true);
  params.set('revision', result.revision);
  assert.ok((await sync.readPlivoCdr({ ...context, db }, params)).unchanged);
  assert.equal(rpcCount, 1);
  await sync.readPlivoCdr({ ...context, db, user: { id: 'other' } }, params);
  assert.equal(rpcCount, 2);
  await assert.rejects(sync.readPlivoCdr({ ...context, tenantId: null }, params), /scope_required/);
  await assert.rejects(sync.cdrAccess({ ...context, role: { role: 'staff' },
    db: { from: () => ({ select: () => ({ eq: () => ({ data: [] }) }) }) } }), /access_denied/);
  assert.equal(sync.canSyncCdr({ role: { role: 'staff' } }), false);
  const restricted = { role: 'admin', module_access: { calladmin: { sub_items: { calllogs: { edit: false } } } } };
  assert.equal(sync.canSyncCdr({ role: restricted }), false);
});

test('manual and scheduled routes enforce independent authorization', async () => {
  const deps = {
    '@/lib/callCenterPageData': { requireCallCenterAccess: async (_, options) => {
      assert.equal(options.operation, 'edit');
      return { ...context, role: { role: 'staff', module_access: { assigned_branch_scope: 'ALL' } } };
    } },
    '@/lib/plivoCdrSync': sync, '@/lib/serverAuthGuard': { getGuardAdminClient: () => ({ rpc: () => ({ data: null }) }) }
  };
  const url = 'https://crm.example';
  const { POST } = load('src/app/api/plivo/admin/cdr-sync/route.js', {}, deps);
  assert.equal((await POST(new Request(url, { headers: { 'x-cdr-sync': '1' } }))).status, 403);
  const { GET } = load('src/app/api/cron/plivo-cdr-sync/route.js', { process: { env: { CRON_SECRET: 'test' } } }, deps);
  assert.equal((await GET(new Request(url))).status, 401);
  assert.equal((await GET(new Request(url, { headers: { authorization: 'Bearer test' } }))).status, 200);
});

test('DB Records still runs existing readers and CDR access requires authentication', async () => {
  const { GET } = load('src/app/api/plivo/admin/call-logs/route.js', {}, {
    '@/lib/callCenterPageData': {
      requireCallCenterAccess: async req => {
        if (req.url.includes('plivo')) throw Object.assign(new Error('Denied'), { status: 401 });
        return context;
      }, readWorkspaceAdmin: () => ({}), readPageCalls: () => ({ total: 42 })
    }, '@/lib/plivoCdrSync': sync
  });
  assert.equal((await (await GET(new Request('https://crm.example?source=db'))).json()).total, 42);
  assert.equal((await GET(new Request('https://crm.example?source=plivo'))).status, 401);
});

test('progressive pages, complete export, stale responses and interrupted snapshots', async () => {
  const { fetchCdrPage } = load('src/utils/plivoCdrLocalDb.js');
  const query = new URLSearchParams({ search: 'example' });
  const fetchPage = async path => {
    const params = new URL(path, 'https://crm.example').searchParams;
    assert.equal(params.get('search'), 'example');
    const offset = Number(params.get('offset'));
    const limit = Number(params.get('limit'));
    assert.ok(limit <= 500);
    return { calls: Array.from({ length: Math.min(limit, 1211 - offset) }, (_, i) => offset + i),
      total: 1211, snapshot: 'a', hasMore: offset + limit < 1211 };
  };
  assert.equal((await fetchCdrPage({ query, fetchPage, size: Infinity })).calls.length, 1211);
  assert.equal((await fetchCdrPage({ query, fetchPage, size: 1000 })).calls.length, 1000);
  assert.equal((await fetchCdrPage({ query, fetchPage, offset: 1000 })).calls[0], 1000);
  await assert.rejects(fetchCdrPage({ query, fetchPage, expected: 'b' }), /changed/);
  assert.equal(await fetchCdrPage({ query, fetchPage, current: () => false }), null);
});

test('encrypted IndexedDB snapshot is scoped and never bypasses a server denial', async () => {
  let saved;
  const indexedDB = { open() {
    const request = { result: { close() {}, transaction() {
      const tx = { objectStore: () => ({
        get: () => ({ result: saved }),
        put: value => { saved = value; return {}; }
      }) };
      queueMicrotask(() => tx.oncomplete());
      return tx;
    } } };
    queueMicrotask(() => request.onsuccess());
    return request;
  } };
  const { fetchCdrPage } = load('src/utils/plivoCdrLocalDb.js', {
    indexedDB, TextEncoder, TextDecoder, crypto: crypto.webcrypto,
    sessionStorage: { getItem() {}, setItem() {} }
  });
  const params = { scope: 'user1', query: new URLSearchParams() };
  const response = { calls: [leg], revision: 'v1', snapshot: 's1', total: 1 };
  await fetchCdrPage({ ...params, fetchPage: async () => response });
  for (let i = 0; i < 50 && !saved; i++) await new Promise(resolve => setTimeout(resolve, 5));
  assert.ok(saved?.data);
  assert.equal(Buffer.from(saved.data).includes('call_uuid'), false);
  const cached = await fetchCdrPage({ ...params, fetchPage: async url => {
    assert.match(url, /revision=v1/);
    return { unchanged: true, sync: { status: 'failed' } };
  } });
  assert.equal(cached.calls.length, 1);
  assert.equal(cached.sync.status, 'failed');
  await assert.rejects(fetchCdrPage({ ...params, fetchPage: async () => { throw new Error('denied'); } }), /denied/);
  await fetchCdrPage({ ...params, scope: 'user2', fetchPage: async url => {
    assert.doesNotMatch(url, /revision=/);
    return response;
  } });
});

// Optional in-memory PostgreSQL integration. Set CDR_PGLITE to an available
// @electric-sql/pglite module path. No CRM or production connection is used.
test('SQL migration, leases, UUID joins, scoped reads, exact sums and idempotent retries', { skip: !process.env.CDR_PGLITE }, async () => {
  const { PGlite } = require(process.env.CDR_PGLITE);
  const db = new PGlite();
  try {
    const tenant = crypto.randomUUID(), agent = crypto.randomUUID(), user = crypto.randomUUID(), lock = crypto.randomUUID();
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create table call_sessions(id uuid, agent_id uuid, agent_call_uuid text, customer_call_uuid text, user_id text);
      create table call_agents(id uuid, user_id uuid);
      create table user_roles(user_id uuid, tenant_id uuid, branch_code text);
      create table tenant_branches(id text, tenant_id uuid, branch_code text);
      grant select on call_sessions, call_agents, user_roles, tenant_branches to service_role;
      insert into call_agents values ('${agent}', '${user}');
      insert into call_sessions values (gen_random_uuid(), '${agent}', 'a', 'b', null);
      insert into user_roles values ('${user}', '${tenant}', 'branch');
      insert into tenant_branches values ('one', '${tenant}', 'branch');
    `);
    const migration = source('migrations/20261218_plivo_cdr_sync.sql');
    await db.exec(migration);
    await db.exec(migration);
    const scalar = async (sql, args = []) => (await db.query('select ' + sql + ' as value', args)).rows[0].value;
    assert.equal(await scalar("has_table_privilege('authenticated','plivo_cdr_records','SELECT')"), false);
    assert.equal(await scalar("has_function_privilege('anon','claim_plivo_cdr_sync(text,uuid)','EXECUTE')"), false);
    await db.exec('set role service_role');
    const claim = id => scalar("claim_plivo_cdr_sync('account',$1)", [id]);
    assert.deepEqual(await claim(lock), {});
    assert.equal(await claim(crypto.randomUUID()), null);
    const rows = sync.normalizeRows([leg, { ...leg, call_uuid: 'b', total_amount: '0.005', call_duration: 75 }, { ...leg, call_uuid: 'unknown' }]);
    const save = id => scalar("save_plivo_cdr_batch('account',$1,$2,'{}',now())", [id, JSON.stringify(rows)]);
    await assert.rejects(save(crypto.randomUUID()), /lease expired/);
    assert.equal(await save(lock), 3);
    assert.equal(await save(lock), 0);
    const read = (id, branches, search = '') => scalar("read_plivo_cdr('account',$1,$2,null,null,$3,0,1)", [id, branches, search]);
    const summary = await read(tenant, ['one']);
    assert.equal(summary.total, 2);
    assert.equal(summary.calls.length, 1);
    assert.equal(summary.duration, 75);
    assert.equal(Number(summary.costs.unspecified), 0.05);
    assert.equal((await read(tenant, null, 'missing')).total, 0);
    assert.equal((await read(tenant, ['two'])).total, 0);
    assert.equal((await read(crypto.randomUUID(), null)).total, 0);
    await scalar("finish_plivo_cdr_sync('account',$1,'provider_timeout')", [lock]);
    assert.equal(await scalar('(select failed_attempts from plivo_cdr_sync_state)'), 1);
    assert.deepEqual(await claim(crypto.randomUUID()), {});
  } finally { await db.close(); }
});
