import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { normalizeIndianPhoneNumber } from '../src/app/api/plivo/phone-number.js';

const require = createRequire(import.meta.url);
const swc = require('next/dist/build/swc');
await swc.loadBindings();
const compiled = await swc.transform(fs.readFileSync(new URL('../src/app/api/plivo/start-call/route.js', import.meta.url), 'utf8'), {
  filename: 'start-call/route.js',
  jsc: { parser: { syntax: 'ecmascript' } },
  module: { type: 'commonjs' },
});
const BASE = 'https://working-webhook.example.com';
const USER = 'agent-user';
const ROOM = 'room_tenant_test';
const copy = value => JSON.parse(JSON.stringify(value));

function setup(options = {}) {
  const log = { queries: [], config: [], provider: [], calls: [], contacts: [] };
  let session;
  class CallContactsError extends Error {
    constructor(message, status) { super(message); this.status = status; }
  }
  const db = { from(table) {
    let columns, operation = 'select', payload;
    const filters = [];
    return {
      select(value) { columns = value; return this; },
      eq(key, value) { filters.push([key, value]); return this; },
      is(key, value) { filters.push([key, value]); return this; },
      insert(value) { operation = 'insert'; payload = value; return this; },
      update(value) { operation = 'update'; payload = value; return this; },
      single() { return this; }, maybeSingle() { return this; },
      then(resolve, reject) {
        return Promise.resolve().then(() => {
          log.queries.push({ table, columns, operation, filters: copy(filters) });
          if (table === 'user_roles') {
            assert.ok(filters.some(([key, value]) => key === 'user_id' && value === USER));
            if (columns.includes('tenant_id') && options.roleError) return { data: null, error: options.roleError };
            if (columns === 'company' && options.fallbackError) return { data: null, error: options.fallbackError };
            return { data: options.missingRole ? null : { company: 'Tenant A', tenant_id: 'tenant-a', ...options.role }, error: null };
          }
          if (table === 'call_agents') return { data: { id: 'agent-id', plivo_sip_uri: 'sip:agent@example.com',
            agent_code: options.agentCallerId || '', is_active: options.agentActive }, error: null };
          assert.equal(table, 'call_sessions');
          if (operation === 'insert') {
            if (options.missingDirectionColumn && payload.call_direction) return { data: null, error: { code: '42703', message: 'column call_direction does not exist' } };
            session = { id: 'session-id', ...copy(payload) };
            return { data: copy(session), error: null };
          }
          if (operation === 'update') {
            Object.assign(session, copy(payload));
            return { data: [copy(session)], error: null };
          }
          return { data: copy(session), error: null };
        }).then(resolve, reject);
      },
    };
  } };
  class PlivoClient {
    constructor(authId, authToken) {
      log.provider.push([authId, authToken]);
      this.calls = { async create(...args) {
        log.calls.push(copy(args));
        if (options.providerError) throw new Error('Provider rejected call');
        return { requestUuid: 'provider-agent-request' };
      } };
    }
  }
  const dependencies = {
    'next/server': require('next/server'),
    '@/utils/supabase/server': { createClient: async () => ({ auth: { getUser: async () => ({ data: { user: options.unauthorized ? null : { id: USER } } }) } }) },
    '@supabase/supabase-js': { createClient: () => db },
    plivo: { Client: PlivoClient },
    '@/app/api/plivo/utils': { getPlivoWebhookBaseUrl: () => BASE },
    '@/app/api/plivo/phone-number': { normalizeIndianPhoneNumber },
    '@/app/api/plivo/outbound-intent': { outboundRoomToken: () => 'room-marker' },
    '@/lib/callCenterContacts': { CallContactsError, resolveOutboundContact: async (client, viewer, room, contactRef) => {
      assert.equal(client, db);
      log.contacts.push([viewer, room, contactRef]);
      if (options.deniedContact) throw new CallContactsError('Saved contact is no longer available.', 403);
      return '+919876543212';
    } },
    '@/utils/telephonyConfig': { getWorkspaceTelephonyConfig: async (...args) => {
      log.config.push(copy(args));
      return { authId: options.authId || 'tenant-auth', authToken: 'tenant-token', fromNumber: '+918035340622' };
    } },
  };
  const loaded = { exports: {} };
  vm.runInNewContext(compiled.code, {
    module: loaded, exports: loaded.exports,
    process: { env: { NEXT_PUBLIC_SUPABASE_URL: 'https://db.example.com', SUPABASE_SERVICE_ROLE_KEY: 'test-key' } },
    console: { error() {} },
    fetch: () => { throw new Error('Tests must never contact live services'); },
    require(name) {
      assert.ok(name in dependencies, `Unexpected dependency ${name}`);
      return dependencies[name];
    },
  });
  return { log, getSession: () => session, request: (overrides = {}) => loaded.exports.POST({
    json: async () => ({ customerNumber: '9876543210', callingMode: 'browser_webrtc', roomName: ROOM, ...overrides }),
  }) };
}

test('tenant-aware schema passes the caller company and tenant ID to the credential resolver', async () => {
  const { request, log, getSession } = setup();
  const response = await request();
  assert.equal(response.status, 200);
  assert.deepEqual(log.config, [['Tenant A', 'tenant-a']]);
  assert.deepEqual(log.provider, [['tenant-auth', 'tenant-token']]);
  assert.equal(log.queries.filter(q => q.table === 'user_roles').length, 1);
  assert.equal(getSession().conference_name, null);
  assert.equal(getSession().agent_call_uuid, 'provider-agent-request');
});

test('missing tenant_id retries company lookup and retains the original direct-call URL and SIP marker', async () => {
  const { request, log } = setup({ roleError: { code: '42703' }, role: { tenant_id: undefined } });
  assert.equal((await request()).status, 200);
  assert.deepEqual(log.config, [['Tenant A', null]]);
  assert.deepEqual(log.queries.filter(q => q.table === 'user_roles').map(q => q.columns), ['company, tenant_id', 'company']);
  assert.equal(log.calls.length, 1);
  const [from, to, answer, params] = log.calls[0];
  assert.equal(from, '+918035340622');
  assert.equal(to, 'sip:agent@example.com');
  assert.equal(answer, `${BASE}/api/plivo/outbound-dial?room=${ROOM}`);
  assert.equal(params.answerMethod, 'POST');
  assert.equal(params.sipHeaders, 'X-PH-CrmRoom=room-marker');
  assert.equal(params.hangupUrl, `${BASE}/api/plivo/ring-callback?room=${ROOM}&leg=agent`);
});

test('different legacy companies remain separate inputs to tenant credential selection', async () => {
  for (const company of ['Tenant A', 'Tenant B']) {
    const { request, log } = setup({ roleError: { code: '42703' }, role: { company, tenant_id: undefined }, authId: `${company}-auth` });
    assert.equal((await request()).status, 200);
    assert.deepEqual(log.config, [[company, null]]);
    assert.equal(log.provider[0][0], `${company}-auth`);
  }
});

test('unrelated workspace lookup errors fail before credentials, sessions or provider requests', async () => {
  const { request, log } = setup({ roleError: { code: 'PGRST000' } });
  const response = await request();
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /workspace could not be verified/);
  assert.equal(log.queries.length, 1);
  assert.equal(log.config.length, 0);
  assert.equal(log.calls.length, 0);
});

test('a failed legacy lookup cannot silently dial through platform credentials', async () => {
  const { request, log } = setup({ roleError: { code: '42703' }, fallbackError: { code: 'PGRST000' } });
  assert.equal((await request()).status, 503);
  assert.equal(log.config.length, 0);
  assert.equal(log.queries.filter(q => q.operation === 'insert').length, 0);
  assert.equal(log.calls.length, 0);
});

test('missing profile fails before selecting any calling account', async () => {
  const { request, log } = setup({ missingRole: true });
  assert.equal((await request()).status, 403);
  assert.equal(log.config.length, 0);
  assert.equal(log.calls.length, 0);
});

test('an existing legacy platform profile retains its empty-company default mapping', async () => {
  const { request, log } = setup({ roleError: { code: '42703' }, role: { company: '', tenant_id: undefined } });
  assert.equal((await request()).status, 200);
  assert.deepEqual(log.config, [['', null]]);
});

test('assigned caller ID and provider failure cleanup remain intact', async () => {
  const { request, log, getSession } = setup({ agentCallerId: '+918035340999', providerError: true });
  assert.equal((await request()).status, 500);
  assert.equal(log.calls[0][0], '+918035340999');
  assert.equal(getSession().status, 'failed');
  assert.equal(getSession().hangup_cause, 'agent_dial_error');
});

test('unauthenticated requests cannot resolve credentials or create sessions', async () => {
  const { request, log } = setup({ unauthorized: true });
  assert.equal((await request()).status, 401);
  assert.equal(log.queries.length, 0);
  assert.equal(log.calls.length, 0);
});

test('new outbound sessions record direction without changing the provider call flow', async () => {
  const app = setup();
  assert.equal((await app.request()).status, 200);
  assert.equal(app.getSession().call_direction, 'outbound');
  assert.equal(app.log.calls.length, 1);
});

test('an explicitly missing legacy direction column retries only the failed insert and dials once', async () => {
  const app = setup({ missingDirectionColumn: true });
  assert.equal((await app.request()).status, 200);
  assert.equal(app.getSession().call_direction, undefined);
  assert.equal(app.log.queries.filter(query => query.table === 'call_sessions' && query.operation === 'insert').length, 2);
  assert.equal(app.log.calls.length, 1);
});

test('saved contact calls resolve the selected number on the server and use the normal agent-first starts', async () => {
  for (const [callingMode, endpoint] of [['browser_webrtc', 'sip:agent@example.com'], ['mobile', '+919988776655']]) {
    const app = setup({ agentActive: true });
    const response = await app.request({ customerNumber: undefined, contactRef: 'opaque-reference', callingMode, agentMobile: '9988776655' });
    assert.equal(response.status, 200);
    assert.deepEqual(app.log.contacts, [[USER, ROOM, 'opaque-reference']]);
    assert.equal(app.getSession().customer_number, '+919876543212');
    assert.equal(app.log.calls.length, 1);
    assert.equal(app.log.calls[0][1], endpoint);
  }
});

test('invalid or revoked saved selections do not create sessions or dial', async () => {
  const app = setup({ deniedContact: true, agentActive: true });
  const selection = { customerNumber: undefined, contactRef: 'opaque-reference' };
  assert.equal((await app.request({ ...selection, roomName: undefined })).status, 400);
  assert.equal((await app.request({ contactRef: selection.contactRef })).status, 400);
  assert.equal((await app.request(selection)).status, 403);
  assert.equal(app.log.queries.length, 0);
  assert.equal(app.log.calls.length, 0);
  const revokedAgent = setup({ agentActive: false });
  assert.equal((await revokedAgent.request(selection)).status, 403);
  assert.equal(revokedAgent.log.calls.length, 0);
});
