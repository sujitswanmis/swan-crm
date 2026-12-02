import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as crypto from 'node:crypto';
import { createRequire } from 'node:module';
import React from 'react';
import { normalizeIndianPhoneNumber } from '../src/app/api/plivo/phone-number.js';
import * as branchAccess from '../src/utils/branchAccess.js';
import { getCallContactsPermissions } from '../src/utils/permissionUtils.js';
import { isFeatureEntitled } from '../src/utils/saasEntitlements.js';
import { sealContactsDraft } from '../src/utils/callContactsLocalDb.js';

const require = createRequire(import.meta.url);
const swc = require('next/dist/build/swc');
await swc.loadBindings();

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const tenant = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const agent = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const contact = '11111111-1111-4111-8111-111111111111';
const group = '22222222-2222-4222-8222-222222222222';
const branch = 'TNT00004-B0001';
const room = 'room_demo123';
const phone = '+919876543210';
const confirmedS08 = (fields = {}) => 'SWAN_PARTY_META:' + JSON.stringify({
  our_company: branch, stages: { s08: true }, stage_audit: { s08: { completed: true, status: 'CONFIRM' } }, ...fields,
});

function load(file, deps, extra = {}) {
  const source = fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
  const code = swc.transformSync(source, { filename: file, jsc: { parser: { syntax: 'ecmascript', jsx: file.endsWith('.jsx') },
    target: 'es2022', transform: { react: { runtime: 'classic' } } }, module: { type: 'commonjs' } }).code;
  const loaded = { exports: {} };
  vm.runInNewContext(code, {
    module: loaded, exports: loaded.exports, Buffer, URL, URLSearchParams, AbortSignal, AbortController,
    process: { env: { SUPABASE_SERVICE_ROLE_KEY: 'fixture-only-key-with-enough-length-for-cryptographic-protocol' } },
    require(name) { assert.ok(name in deps, name); return deps[name]; },
    ...extra,
  });
  return loaded.exports;
}

function fixture() {
  const role = { user_id: A, tenant_id: tenant, role: 'telecaller', is_approved: true,
    module_access: { assigned_branch_codes: [branch], call_contacts: { view: true, add: true } } };
  const row = { id: contact, owner_user_id: A, group_id: group, name: 'Service contact', mobile: phone, branch_code: branch,
    details: { personalEmail: 'private@example.test', officialEmail: 'office@example.test', note: 'Private note' }, revision: 1 };
  const tables = {
    user_roles: [role], tenants: [{ id: tenant, tenant_code: 'TNT00004' }],
    tenant_entitlements: [{ tenant_id: tenant, module_key: 'CALLING_STANDALONE', is_enabled: true }],
    tenant_branches: [{ tenant_id: tenant, branch_code: branch, branch_name: 'Branch One', custom_code: 'BR1', is_active: true },
      { tenant_id: tenant, branch_code: 'TNT00004-B0002', branch_name: 'Branch Two', custom_code: 'BR2', is_active: true }],
    call_agents: [{ user_id: A, id: agent, is_active: true }],
    call_sessions: [{ room_name: room, agent_id: agent, status: 'connected', customer_number: '+919999999999' }],
    employees: [],
    party_master: [{
      id: contact, tenant_id: tenant, firm_name: 'Example firm', party_universal_code: 'PTY001',
      party_status: 'Active', onboarding_stage: 'S08_Party_Activation', primary_mobile: phone,
      party_type: 'Dealer', official_email: 'private@example.test',
      business_nature: confirmedS08({
        biz_alt_no_1: '2737093', contact_mobile_1_2: '9876543211', contact_alt_mobile_2_2: '+919876543212',
        contact_mobile_2_1: 'invalid number', billing_route_type: 'DEALER_BILLED', parent_distributor_name: 'Example hub',
        state_name: 'Punjab', contact_person_name_1: 'First Contact', contact_person_name_2: 'Second Contact',
        territory: { market_coverage_area: 'First Market, Second Market, First Market' },
      }),
    }],
    party_contacts: [],
    party_addresses: [{ id: 'address', party_id: contact, is_primary: true, district_name: 'Ludhiana', status: 'active' }],
    party_territory_allocations: [],
  };
  const partyRow = { id: contact, name: 'Example firm', code: 'PTY001', branch,
    phones: { biz_contact_no_1: phone, biz_alt_no_1: '2737093', contact_mobile_1_2: '9876543211',
      contact_alt_mobile_2_2: '+919876543212', contact_mobile_2_1: 'invalid number' },
    cp1_name: 'First Contact', cp2_name: 'Second Contact',
    billing_route: 'DEALER_BILLED', party_hub: 'Example hub', state: 'Punjab', district: 'Ludhiana',
    market_coverage_areas: 'First Market, Second Market, First Market',
    email: 'private@example.test', team: [{ name: 'Sales agent', user_id: B }] };
  const state = { signedIn: true, viewer: A, revoked: false, callWrites: 0, authReads: 0, rpc: [], reads: [], partyRows: [partyRow], staffPartyRows: [] };
  const db = {
    from(name) {
      assert.ok(name in tables, name);
      const filters = [];
      const equal = {};
      let single = false, range;
      const chain = {
        select() { return this; }, eq(key, value) { equal[key] = value; filters.push(row => row[key] === value); return this; },
        ilike(key, value) { filters.push(row => String(row[key]).toLowerCase() === value.toLowerCase()); return this; },
        in(key, values) { filters.push(row => values.includes(row[key])); return this; },
        range(start, end) { range = [start, end + 1]; return this; },
        order() { return this; }, limit() { return this; }, maybeSingle() { single = true; return this; },
        async abortSignal() {
          state.reads.push({ name, equal: { ...equal } });
          const matches = tables[name].filter(item => filters.every(filter => filter(item)));
          const rows = range ? matches.slice(...range) : matches;
          return { data: single ? rows[0] || null : rows, error: null }; },
      };
      return chain;
    },
    rpc(name, args) {
      state.rpc.push({ name, args });
      if (name === 'call_contact_party_directory_details' || name === 'call_contact_party_directory_filtered') {
        const items = args.p_admin === false && Array.isArray(state.staffDirectoryRows) ? state.staffDirectoryRows : state.partyRows;
        const error = state.directoryError || (name.endsWith('_filtered') && state.filterError);
        return { async abortSignal() { return error ? { error: { code: error } } : { data: { items, total: items.length } }; } };
      }
      if (name === 'call_contact_party_list') {
        assert.ok(!Object.hasOwn(args, 'p_admin'));
        const items = state.staffPartyRows;
        return { async abortSignal() { return { data: { items, total: items.length } }; } };
      }
      assert.ok(['call_contacts_read', 'call_contacts_read_filtered'].includes(name));
      assert.equal(args.p_actor, state.viewer);
      assert.equal(args.p_tenant, tenant);
      assert.deepEqual(Array.from(args.p_codes), [branch]);
      const items = state.revoked || (args.p_contact && args.p_contact !== row.id) ||
        (args.p_scope === 'private' && row.owner_user_id !== args.p_actor) ? [] : [row];
      return { async abortSignal() { return { data: { items, total: items.length, groups: [] } }; } };
    },
  };
  const service = load('src/lib/callCenterContacts.js', {
    'node:crypto': crypto, '@/app/api/plivo/phone-number': { normalizeIndianPhoneNumber },
    '@/utils/permissionUtils': { getCallContactsPermissions }, '@/utils/branchAccess': branchAccess,
    '@/utils/saasEntitlements': { isFeatureEntitled }, '@/utils/telephonyConfig': { SWAN_COMPANIES: [] },
    './callContactAdminParties': load('src/lib/callContactAdminParties.js', { '@/utils/branchAccess': branchAccess }),
  });
  const route = load('src/app/api/plivo/call-contacts/route.js', {
    'next/server': { NextResponse: { json: (body, options) => ({ status: options.status || 200, body, headers: options.headers }) } },
    '@/utils/supabase/server': { createClient: async () => ({ auth: { getUser: async () => {
      state.authReads++;
      return { data: { user: state.signedIn ? { id: state.viewer } : null } };
    } } }) },
    '@supabase/supabase-js': { createClient: () => db }, '@/lib/callCenterContacts': service,
  });
  const get = (params = {}) => route.GET({
    method: 'GET', url: 'https://crm.test/api/plivo/call-contacts?' + new URLSearchParams({ viewer: state.viewer, tenant_id: tenant, ...params }),
  });
  const filter = (body, params = {}) => route.POST({
    method: 'POST', url: 'https://crm.test/api/plivo/call-contacts?' +
      new URLSearchParams({ viewer: A, tenant_id: tenant, mode: 'filter', ...params }),
    headers: new Headers({ 'content-type': 'application/json' }),
    text: async () => JSON.stringify(body),
  });
  return { service, get, filter, state, role, row, tables, db };
}

test('Contacts endpoint denies unauthenticated, spoofed, foreign branch and legacy Team requests', async () => {
  const h = fixture();
  h.state.signedIn = false;
  assert.equal((await h.get()).status, 401);
  h.state.signedIn = true;
  assert.equal((await h.get({ viewer: B })).status, 403);
  assert.equal((await h.get({ tenant_id: B })).status, 403);
  assert.equal((await h.get({ branch: 'TNT00004-B0002' })).status, 403);
  assert.equal((await h.get({ source: 'team' })).status, 410);
  h.role.module_access = { user_management_new: { view: true }, callcenter: { view: true } };
  assert.equal((await h.get({ mode: 'picker', source: 'shared', room })).status, 403);
});

test('only the owner can reveal one My Contacts number through an uncached response', async () => {
  const h = fixture();
  h.role.module_access.call_contacts = { view: true };
  h.row.alternate = '+919876543211';
  h.tables.call_contact_audit = [];
  const params = { mode: 'reveal-number', source: 'private', id: contact, branch, slot: 'mobile' };
  const list = await h.get({ source: 'private', branch });
  assert.equal(list.status, 200);
  assert.equal(list.body.items[0].numbers[0].label, '••••••3210');
  assert.doesNotMatch(JSON.stringify(list.body), /987654321[01]/);
  const mobile = await h.get(params);
  assert.equal(mobile.status, 200);
  assert.deepEqual(Object.keys(mobile.body), ['number']);
  assert.equal(mobile.body.number, phone);
  assert.match(mobile.headers['Cache-Control'], /no-store/);
  assert.equal((await h.get({ ...params, slot: 'alternate' })).body.number, h.row.alternate);
  assert.equal((await h.get({ ...params, slot: 'note' })).status, 400);
  assert.equal((await h.get({ ...params, id: group })).status, 403);
  assert.equal((await h.get({ ...params, source: 'shared' })).status, 403);
  assert.equal((await h.get({ ...params, source: 'party' })).status, 403);
  assert.equal((await h.get({ ...params, branch: 'TNT00004-B0002' })).status, 403);
  h.tables.user_roles.push({ ...h.role, user_id: B, role: 'admin' });
  h.state.viewer = B;
  assert.equal((await h.get(params)).status, 403);
  assert.equal(h.state.rpc.at(-1).args.p_admin, true);
});

test('masked picker returns a user-and-room scoped reference, then rechecks revocation and number changes', async () => {
  const h = fixture();
  const result = await h.get({ mode: 'picker', source: 'shared', room });
  assert.equal(result.status, 200);
  const row = result.body.items[0];
  assert.equal(row.numbers[0].label, '••••••3210');
  assert.ok(row.numbers[0].ref.length > 32);
  const json = JSON.stringify(result.body);
  for (const privateValue of [phone, phone.slice(-10), 'private@example.test', 'office@example.test', 'Private note']) {
    assert.ok(!json.includes(privateValue));
  }
  const { ref } = row.numbers[0];
  assert.equal((await h.service.resolveContactDial(h.db, A, room, ref)).phone, phone);
  await assert.rejects(h.service.resolveContactDial(h.db, B, room, ref), /expired/);
  await assert.rejects(h.service.resolveContactDial(h.db, A, 'room_other', ref), /expired/);
  h.state.revoked = true;
  await assert.rejects(h.service.resolveContactDial(h.db, A, room, ref), /no longer available/);
  h.state.revoked = false;
  h.row.mobile = '+919876540001';
  await assert.rejects(h.service.resolveContactDial(h.db, A, room, ref), /changed/);
  h.tables.call_sessions[0].agent_id = B;
  assert.equal((await h.get({ mode: 'picker', source: 'shared', room })).status, 403);
});

test('Admin Assigned Parties and Add Call read S08 parties without S07 from the same branch-scoped data', async () => {
  const h = fixture();
  h.role.role = 'admin';
  const list = await h.get({ source: 'party', mode: 'list', branch, q: 'PTY001' });
  assert.equal(list.status, 200);
  assert.equal(h.state.rpc.length, 0);
  assert.ok(h.state.reads.some(read => read.name === 'party_master' &&
    read.equal.tenant_id === tenant && read.equal.onboarding_stage === 'S08_Party_Activation'));
  const row = JSON.parse(JSON.stringify(list.body.items[0]));
  assert.deepEqual(row, {
    id: contact, name: 'Example firm', code: 'PTY001', branchLabel: 'TNT00004-B0001 — Branch One', status: 'Active',
    businessNumbers: { biz_contact_no_1: '••••••3210', biz_contact_no_2: '', biz_alt_no_1: '••••••7093', biz_alt_no_2: '' },
    cp1Name: 'First Contact', cp2Name: 'Second Contact',
    cp1Numbers: [{ slot: 'Mobile 2', key: 'contact_mobile_1_2', label: '••••••3211' }],
    cp2Numbers: [{ slot: 'Alt 2', key: 'contact_alt_mobile_2_2', label: '••••••3212' }],
    dialableSlots: ['biz_contact_no_1', 'contact_mobile_1_2', 'contact_alt_mobile_2_2'],
    billingRoute: 'Dealer Billed', partyHub: 'Example hub', state: 'Punjab', district: 'Ludhiana',
    marketCoverageAreas: ['First Market', 'Second Market'],
  });
  assert.doesNotMatch(JSON.stringify(list.body), /987654321[012]|2737093|private@example\.test|Sales agent/);

  assert.equal(h.tables.employees.length, 0);
  const pickerParams = { source: 'party', mode: 'picker', room, branch };
  for (const q of ['Example', 'pty001', 'puNJab', 'Ludhiana', '  PTY001  Punjab ']) {
    const response = await h.get({ ...pickerParams, q });
    assert.equal(response.status, 200);
    assert.equal(response.body.items[0]?.id, contact, q);
  }
  assert.equal((await h.get({ ...pickerParams, q: 'Missing' })).body.items.length, 0);
  const picker = await h.get(pickerParams);
  const [picked] = picker.body.items;
  assert.equal(picked.id, row.id);
  assert.deepEqual([picked.code, picked.state, picked.district], ['PTY001', 'Punjab', 'Ludhiana']);
  assert.deepEqual(Array.from(picked.numbers, number => number.label), ['••••••3210', '••••••3211']);
  assert.doesNotMatch(JSON.stringify(picked), /987654321[012]|2737093|private@example\.test|Sales agent|adminPartyCode/);
  const elsewhere = await h.get({ source: 'party', mode: 'picker', room, branch: 'TNT00004-B0002' });
  assert.equal(elsewhere.status, 200);
  assert.equal(elsewhere.body.items.length, 0);
});

test('Admin Party Master reads scope eligibility and apply filters before list pagination', async () => {
  const h = fixture();
  h.role.role = 'admin';
  const first = h.tables.party_master[0];
  const another = { ...first, id: group, firm_name: 'Second visible firm', party_universal_code: 'PTY002',
    business_nature: confirmedS08({ state_name: 'Gujarat', district_name: 'Surat' }) };
  h.tables.party_master.push(another,
    { ...another, id: 'inactive', party_status: 'Inactive' },
    { ...another, id: 'draft', business_nature: 'SWAN_PARTY_META:{}' },
    { ...another, id: 'later-stage', onboarding_stage: 'S07_Team_Assignment' },
    { ...another, id: 'hold', business_nature: confirmedS08({ operational_status: { status: 'hold' } }) },
    { ...another, id: 'other-branch', business_nature: confirmedS08({ our_company: 'TNT00004-B0002' }) },
    { ...another, id: 'other-tenant', tenant_id: B });
  const page = await h.get({ source: 'party', mode: 'list', branch: 'BR1', limit: '1', page: '2' });
  assert.equal(page.body.total, 2);
  assert.equal(page.body.items[0].id, group);
  assert.equal(page.body.selectedBranchCode, branch);
  assert.equal(page.body.branches[0].custom_code, 'BR1');
  const filter = await h.filter({ match: 'AND', rules: { state: { condition: 'equal', value: 'Gujarat' },
    district: { condition: 'contains', value: 'urat' }, branch: { condition: 'equal', value: 'BR1' } } }, { source: 'party', branch, limit: '1' });
  assert.equal(filter.body.total, 1);
  assert.equal(filter.body.items[0].id, group);
});

test('Admin Add Call rechecks matched party, number, permissions and connected room on Hold & Call', async () => {
  const h = fixture();
  h.role.role = 'admin';
  const { body } = await h.get({ source: 'party', mode: 'picker', room, branch });
  const [mobile, alternate] = body.items[0].numbers;
  assert.equal((await h.service.resolveContactDial(h.db, A, room, alternate.ref)).phone, '+919876543211');
  assert.ok(h.state.reads.some(read => read.name === 'party_master' && read.equal.id === contact));
  await assert.rejects(h.service.resolveContactDial(h.db, A, 'room_other', mobile.ref), /expired/);
  h.tables.call_sessions[0].customer_number = phone;
  await assert.rejects(h.service.resolveContactDial(h.db, A, room, mobile.ref), /already in the call/);
  h.tables.call_sessions[0].customer_number = '+919999999999';
  h.tables.party_master[0].primary_mobile = '+919876543299';
  await assert.rejects(h.service.resolveContactDial(h.db, A, room, mobile.ref), /details changed/);
  h.tables.party_master[0].business_nature = confirmedS08({ our_company: 'TNT00004-B0002' });
  await assert.rejects(h.service.resolveContactDial(h.db, A, room, mobile.ref), /party is no longer available/);
  h.tables.party_master = [];
  await assert.rejects(h.service.resolveContactDial(h.db, A, room, mobile.ref), /party is no longer available/);
  h.role.role = 'telecaller';
  await assert.rejects(h.service.resolveContactDial(h.db, A, room, mobile.ref), /do not have access/);
  h.role.role = 'admin';
  h.tables.call_sessions[0].status = 'ended';
  assert.equal((await h.get({ source: 'party', mode: 'picker', room, branch })).status, 403);
  await assert.rejects(h.service.resolveContactDial(h.db, A, room, mobile.ref), /call is no longer available/);
});

test('staff Add Call continues to use employee assignments and supports confirmed S07/S08 assignments while ignoring supplied Admin flags', async () => {
  const h = fixture();
  h.state.staffDirectoryRows = [];
  const params = { source: 'party', mode: 'picker', room, branch, p_admin: 'true' };
  const before = await h.get(params);
  assert.equal(before.body.total, 0);
  assert.equal(h.state.rpc.at(-1).name, 'call_contact_party_directory_filtered');
  assert.equal(h.state.rpc.at(-1).args.p_admin, false);

  h.state.staffDirectoryRows = h.state.partyRows;
  const legacyAssigned = await h.get({ ...params, q: 'Ludhiana' });
  assert.equal(legacyAssigned.status, 200);
  assert.equal(legacyAssigned.body.items[0].district, 'Ludhiana');
  assert.doesNotMatch(JSON.stringify(legacyAssigned.body.items[0]), /staffPartyCode|9876543210/);
  const legacyRef = legacyAssigned.body.items[0].numbers[0].ref;
  assert.equal((await h.service.resolveContactDial(h.db, A, room, legacyRef)).phone, phone);
  assert.equal(h.state.rpc.at(-1).name, 'call_contact_party_directory_filtered');
  assert.equal(h.state.rpc.at(-1).args.p_admin, false);

  h.tables.employees.push({ id: B, tenant_id: tenant, user_id: A });
  h.state.staffPartyRows = [{ id: contact, name: 'Staff firm', code: 'PTY001', branch, mobile: phone }];
  const picker = await h.get({ ...params, q: 'Ludhiana' });
  const pickerRead = h.state.rpc.at(-1);
  assert.equal(pickerRead.name, 'call_contact_party_list');
  assert.deepEqual(Array.from(pickerRead.args.p_employees), [B]);
  assert.equal(picker.body.items[0].district, 'Ludhiana');
  const { ref } = picker.body.items[0].numbers[0];
  assert.equal((await h.service.resolveContactDial(h.db, A, room, ref)).phone, phone);
  assert.equal(h.state.rpc.at(-1).name, 'call_contact_party_list');
  assert.equal(h.state.rpc.at(-1).args.p_party, contact);
});

test('page ignores client-supplied Admin flags and identifies a pending migration', async () => {
  const h = fixture();
  await h.get({ source: 'party', mode: 'list', p_admin: 'true', admin: 'true' });
  assert.equal(h.state.rpc[0].args.p_admin, false);
  h.state.filterError = 'PGRST202';
  const older = await h.get({ source: 'party', mode: 'list' });
  assert.equal(older.status, 200);
  assert.equal(h.state.rpc.at(-1).name, 'call_contact_party_directory_details');
  const stillPending = await h.filter({ match: 'AND', rules: { state: { condition: 'equal', value: 'Punjab' } } }, { source: 'party' });
  assert.equal(stillPending.status, 503);
  assert.match(stillPending.body.error, /Column filters need/);
  h.state.directoryError = 'PGRST202';
  const missing = await h.get({ source: 'party', mode: 'list' });
  assert.equal(missing.status, 503);
  assert.match(missing.body.error, /new Contact List database update/);
});

test('filtered reads validate allowed fields and last four digits, and do not alter the Add Call path', async () => {
  const h = fixture();
  h.tables.call_contact_audit = [];
  const validRules = { number: { condition: 'equal', value: '3210' }, branch: { condition: 'contains', value: 'Branch One' } };
  assert.equal((await h.get({ mode: 'filter' })).status, 400);
  assert.equal((await h.filter({ match: 'AND', rules: { number: { condition: 'equal', value: phone } } })).status, 400);
  assert.equal((await h.filter({ match: 'OR', rules: { note: { condition: 'contains', value: 'private' } } })).status, 400);
  const result = await h.filter({ match: 'OR', rules: validRules, p_admin: true }, { page: '2', limit: '15', q: 'Sales' });
  assert.equal(result.status, 200);
  const read = h.state.rpc.at(-1);
  assert.equal(read.name, 'call_contacts_read_filtered');
  assert.equal(read.args.p_search, 'Sales');
  assert.equal(read.args.p_offset, 15);
  assert.equal(read.args.p_match, 'OR');
  assert.equal(read.args.p_admin, false);
  assert.deepEqual(JSON.parse(JSON.stringify(read.args.p_rules)), validRules);
  assert.deepEqual(Object.keys(read.args.p_branch_values), [branch]);
  assert.equal(result.body.items[0].numbers[0].label, '••••••3210');
  assert.doesNotMatch(JSON.stringify(result.body), /9876543210|Private note/);
  await h.get({ source: 'shared', mode: 'picker', room });
  assert.equal(h.state.rpc.at(-1).name, 'call_contacts_read');
});

test('saved-number outbound reference is masked, uses its own room, and rechecks contact access and number at call start', async () => {
  const h = fixture();
  const params = { source: 'shared', mode: 'outbound-contact', branch };
  const body = { id: contact, group, slot: 'mobile' };
  const selection = await h.filter(body, params);
  assert.equal(selection.status, 200);
  const { roomName, contactRef, display } = selection.body;
  assert.match(roomName, /^room_[0-9a-f]{24}$/);
  assert.equal(display, '••••••3210');
  assert.doesNotMatch(JSON.stringify(selection.body), /9876543210|private@example\.test/);
  assert.equal(await h.service.resolveOutboundContact(h.db, A, roomName, contactRef), phone);
  await assert.rejects(h.service.resolveOutboundContact(h.db, B, roomName, contactRef), /expired/);
  await assert.rejects(h.service.resolveOutboundContact(h.db, A, 'room_other', contactRef), /expired/);
  await assert.rejects(h.service.resolveContactDial(h.db, A, roomName, contactRef), /expired/);
  h.row.mobile = '+919876540001';
  await assert.rejects(h.service.resolveOutboundContact(h.db, A, roomName, contactRef), /number changed/);
  h.state.revoked = true;
  await assert.rejects(h.service.resolveOutboundContact(h.db, A, roomName, contactRef), /no longer available/);
  h.state.revoked = false;
  assert.equal((await h.filter({ ...body, slot: 'email' }, params)).status, 400);
  h.tables.call_agents[0].is_active = false;
  assert.equal((await h.filter(body, params)).status, 403);
});

test('Assigned Parties call selection uses the exact visible party and saved slot', async () => {
  const h = fixture();
  const params = { source: 'party', mode: 'outbound-contact', branch };
  const body = { id: contact, code: 'PTY001', slot: 'contact_alt_mobile_2_2' };
  const result = await h.filter(body, params);
  assert.equal(result.status, 200);
  assert.equal(result.body.display, '••••••3212');
  assert.equal(h.state.rpc.at(-1).args.p_rules.code.value, 'PTY001');
  assert.equal(await h.service.resolveOutboundContact(h.db, A, result.body.roomName, result.body.contactRef), '+919876543212');
  assert.equal((await h.filter({ ...body, id: group }, params)).status, 403);
  assert.equal((await h.filter({ ...body, slot: 'biz_alt_no_1' }, params)).status, 400);
});

test('offline draft is encrypted and can only be opened under the original user and workspace', async () => {
  const h = fixture();
  // Private-list bootstrap reads the latest audit cursor. This fixture has no pending events.
  h.tables.call_contact_audit = [];
  const result = await h.get({ source: 'private' });
  assert.equal(result.status, 200);
  const body = { requestId: contact, action: 'save_contact', data: { scope: 'private', name: 'Offline contact', mobile: phone } };
  const ctx = await h.service.contactsContext(h.db, A);
  const sealed = await sealContactsDraft({ userId: A, tenantId: tenant }, result.body.queueKey, body);
  assert.ok(!JSON.stringify(sealed).includes(phone));
  assert.deepEqual(JSON.parse(JSON.stringify(h.service.openContactDraft(ctx, sealed))), body);
  assert.throws(() => h.service.openContactDraft({ ...ctx, userId: B }, sealed), /could not be opened/);
});

test('picker emits only the masked selection and submits no call itself', async () => {
  let index = 0, effect, pending;
  const slots = [];
  const hooks = { ...React, useState(initial) {
    const slot = index++;
    if (!(slot in slots)) slots[slot] = initial;
    return [slots[slot], value => { slots[slot] = typeof value === 'function' ? value(slots[slot]) : value; }];
  }, useEffect(fn) { effect = fn; } };
  const selection = [];
  const requests = [];
  const picker = load('src/components/CallCenter/SoftphoneContactPicker.jsx', {
    react: hooks, 'lucide-react': require('lucide-react'),
    './Softphone.module.css': { __esModule: true, default: new Proxy({}, { get: (_, key) => key }) },
  }, {
    setTimeout: (fn, ms) => { if (ms === 250) pending = fn; return ms; }, clearTimeout() {},
    fetch: async url => { requests.push(url); return { ok: true, json: async () => ({
      items: [{ id: contact, name: 'Service', numbers: [{ ref: 'opaque-123', label: '••••••3210', slot: 'mobile' }] }], groups: [],
    }) }; },
  }).default;
  const flatten = node => !node || typeof node !== 'object' ? [] :
    [node, ...React.Children.toArray(node.props?.children).flatMap(flatten)];
  const render = () => { index = 0; return flatten(picker({ userId: A, tenantId: tenant, roomName: room, onSelect: item => selection.push(item) })); };
  const buttons = render().filter(node => node.type === 'button');
  assert.equal(buttons.length, 4);
  buttons.find(node => node.props.children[1] === 'My Contacts').props.onClick();
  render();
  const cancel = effect();
  await pending();
  render().find(node => node.props?.['aria-label'] === 'Select Service, mobile ending in 3210').props.onClick();
  assert.equal(requests.length, 1);
  assert.match(requests[0], /mode=picker/);
  assert.deepEqual(JSON.parse(JSON.stringify(selection)), [{ ref: 'opaque-123', label: '••••••3210', name: 'Service' }]);
  cancel();
});

test('party picker displays code and location, keeps results while typing, and ignores an aborted search', async () => {
  let index = 0, effect, pending;
  const slots = [], requests = [], selected = [];
  const hooks = { ...React, useState(initial) {
    const slot = index++;
    if (!(slot in slots)) slots[slot] = initial;
    return [slots[slot], value => { slots[slot] = typeof value === 'function' ? value(slots[slot]) : value; }];
  }, useEffect(fn) { effect = fn; } };
  const picker = load('src/components/CallCenter/SoftphoneContactPicker.jsx', {
    react: hooks, 'lucide-react': require('lucide-react'),
    './Softphone.module.css': { __esModule: true, default: new Proxy({}, { get: (_, key) => key }) },
  }, {
    setTimeout: (fn, ms) => { if (ms === 250) pending = fn; return ms; }, clearTimeout() {},
    fetch: (url, { signal }) => new Promise(resolve => { requests.push({ url, signal, resolve }); }),
  }).default;
  const flatten = node => !node || typeof node !== 'object' ? [] :
    [node, ...React.Children.toArray(node.props?.children).flatMap(flatten)];
  const render = (branchFilter = branch) => {
    index = 0;
    return flatten(picker({ userId: A, tenantId: tenant, branch: branchFilter, roomName: room, onSelect: row => selected.push(row) }));
  };
  const respond = (request, data) => request.resolve({ ok: true, json: async () => ({ items: [data], groups: [] }) });
  const result = { id: contact, name: 'Example firm', code: 'PTY001', state: 'Punjab', district: 'Ludhiana',
    numbers: [{ ref: 'opaque-123', label: '••••••3210', slot: 'mobile' }] };
  const numberButton = (tree, name) => tree.find(node => node.props?.['aria-label'] === `Select ${name}, mobile ending in 3210`);
  render().find(node => node.props?.children?.[1] === 'My Active Parties').props.onClick();
  render();
  let cleanup = effect();
  const first = pending();
  respond(requests[0], result);
  await first;
  const initial = render();
  assert.ok(initial.some(node => node.type === 'small' && node.props.children === 'PTY001'));
  assert.ok(initial.some(node => node.type === 'small' && node.props.children === 'Punjab · Ludhiana'));
  const input = initial.find(node => node.type === 'input');
  assert.match(input.props.placeholder, /party code, state or district/);
  input.props.onChange({ target: { value: 'Ludhiana' } });
  assert.equal(numberButton(render(), 'Example firm').props.disabled, true);
  cleanup();
  cleanup = effect();
  const stale = pending();
  render().find(node => node.type === 'input').props.onChange({ target: { value: '  Surat   Gujarat ' } });
  render();
  cleanup();
  assert.equal(requests[1].signal.aborted, true);
  cleanup = effect();
  const latest = pending();
  assert.equal(new URL(requests[2].url, 'http://crm.test').searchParams.get('q'), 'Surat Gujarat');
  respond(requests[2], { ...result, name: 'Latest firm', state: 'Gujarat', district: 'Surat' });
  await latest;
  respond(requests[1], { ...result, name: 'Stale firm' });
  await stale;
  assert.ok(!numberButton(render(), 'Stale firm'));
  const latestButton = numberButton(render(), 'Latest firm');
  assert.equal(latestButton.props.disabled, false);
  latestButton.props.onClick();
  assert.equal(selected.length, 1);
  assert.ok(!numberButton(render('TNT00004-B0002'), 'Latest firm'));
  cleanup();
});
