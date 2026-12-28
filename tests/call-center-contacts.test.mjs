import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { getCallContactsPermissions } from '../src/utils/permissionUtils.js';
import { ROLE_PRESETS } from '../src/components/UserManagement/utils/rolePresets.js';

const { PGlite } = createRequire(import.meta.url)('@electric-sql/pglite');
const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const migration = read('migrations/20261130_call_center_contacts.sql');
const directoryMigration = read('migrations/20261130_call_contact_party_directory.sql');
const partyDetailsMigration = read('migrations/20261201_call_contact_party_details.sql');
const columnFiltersMigration = read('migrations/20261201_call_contact_column_filters.sql');
const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const tenant = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const otherTenant = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const branch = 'TNT00004-B0001';
const otherBranch = 'TNT00004-B0002';
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const equal = value => ({ condition: 'equal', value });

test('Contacts is registered consistently and never inherits another module grant', () => {
  for (const permissions of [{}, { callcenter: { view: true }, user_management_new: { view: true } }, { call_contacts: { add: true } }]) {
    assert.equal(getCallContactsPermissions(permissions, 'telecaller').view, false);
    assert.equal(getCallContactsPermissions(permissions, 'telecaller').add, false);
  }
  assert.deepEqual(getCallContactsPermissions({ call_contacts: { view: true, add: true } }, 'telecaller'),
    { view: true, add: true, edit: false, delete: false, is_manager: false });
  for (const preset of ROLE_PRESETS) {
    const expected = ['admin', 'master_admin'].includes(preset.key);
    assert.equal(preset.presetData.call_contacts.view, expected, preset.key);
    assert.equal(preset.presetData.call_contacts.add, expected, preset.key);
  }
  assert.match(read('src/config/modulesConfig.jsx'), /id: 'call_contacts', path: 'call_contacts', label: 'Contact List'/);
  assert.match(read('src/components/CRMContainer.jsx'), /canOpenCallContacts && activeTab === 'call_contacts'/);
  assert.match(read('src/components/UserManagement/modals/PermissionMatrixModal.jsx'), /MODULES_CONFIG\.filter/);
  assert.match(read('src/utils/saasEntitlements.js'), /call_contacts: \['CALLING_STANDALONE', 'LEADS_WITH_CALLING'\]/);
  assert.match(read('src/utils/saasEntitlements.js'), /CALLING_STANDALONE: \[[^\]]*'call_contacts'/);
  assert.match(read('src/utils/saasEntitlements.js'), /LEADS_WITH_CALLING: \[[^\]]*'call_contacts'/);
  assert.match(read('src/components/GlobalSearch/GlobalSpotlightModal.jsx'), /id: 'call_contacts'/);
  assert.match(read('src/components/CRMContainer.jsx'), /'callcenter', 'call_contacts'/);
});

test('in-memory PostgreSQL checks scoped write, lookup, party eligibility and privileges', async t => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE ROLE anon;
      CREATE ROLE authenticated;
      CREATE ROLE service_role BYPASSRLS;
      CREATE TABLE party_master (
        id uuid primary key, tenant_id uuid, party_universal_code text, firm_name text,
        primary_mobile text, business_nature text, party_status text, onboarding_stage text,
        biz_contact_no_1 text, party_type text, parent_distributor_id uuid, state_name text
      );
      CREATE TABLE party_contacts (
        id uuid primary key, party_id uuid, alternate_mobile text, primary_mobile text, mobile_no text,
        is_primary boolean, status text, created_at timestamptz default now(), contact_name text
      );
      CREATE TABLE party_addresses (
        id uuid primary key, party_id uuid, state_name text, district_name text, is_primary boolean,
        status text, created_at timestamptz default now()
      );
      CREATE TABLE party_territory_allocations (
        id uuid primary key, party_id uuid, tenant_id uuid, market_coverage_area text, territory_status text,
        effective_date date, created_at timestamptz default now()
      );
      CREATE TABLE party_team_assignments (tenant_id uuid, party_id uuid, employee_id uuid, status text, role_in_party text);
      CREATE TABLE employees (id uuid primary key, tenant_id uuid, user_id uuid);
      CREATE TABLE user_roles (
        user_id uuid primary key, tenant_id uuid, emp_name text, is_approved boolean, emp_status text, status text
      );
    `);
    await db.exec(migration);
    await db.exec(directoryMigration);
    await db.exec(partyDetailsMigration);
    await db.exec(columnFiltersMigration);
    let request = 0;
    const write = async (actor, admin, action, data, workspace = tenant, requestId = id(++request)) => (await db.query(
      'SELECT call_contacts_write($1, $2, $3, $4, $5::text[], $6, $7, $8::jsonb) AS id',
      [workspace, actor, 'Test actor', admin, [branch, otherBranch], requestId, action, JSON.stringify(data)]
    )).rows[0].id;
    const view = async (actor, scope, { admin = false, workspace = tenant, branches = [branch], group = null, archived = false, query = '' } = {}) =>
      (await db.query('SELECT call_contacts_read($1,$2,$3,$4::text[],$5,$6,$7,$8,$9,$10,$11,$12) AS data',
        [workspace, actor, admin, branches, true, scope, group, null, archived, query, 20, 0])).rows[0].data;
    const filtered = async (actor, scope, rules, { admin = false, workspace = tenant, match = 'AND', query = '', offset = 0 } = {}) =>
      (await db.query('SELECT call_contacts_read_filtered($1,$2,$3,$4::text[],$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14,$15::jsonb) AS data',
        [workspace, actor, admin, [branch], true, scope, null, null, false, query, 1, offset,
          JSON.stringify(rules), match, JSON.stringify({ [branch]: [branch, 'Branch One'] })])).rows[0].data;

    await t.test('private owner isolation, distinct group removal, restore and idempotency', async () => {
      const group = await write(A, false, 'save_group', { scope: 'private', name: 'My group' });
      const data = { scope: 'private', name: 'Saved person', mobile: '+919876543210', alternate: '+919123456789',
        branch, details: { department: 'Sales', locations: ['Ludhiana'] }, groupIds: [group] };
      const key = id(100);
      const contact = await write(A, false, 'save_contact', data, tenant, key);
      assert.equal(await write(A, false, 'save_contact', data, tenant, key), contact);
      assert.equal((await view(B, 'private', { admin: true })).total, 0);
      assert.equal((await view(A, 'private', { workspace: otherTenant })).total, 0);
      assert.equal((await view(A, 'private', { branches: [otherBranch] })).total, 0);
      assert.equal((await view(A, 'private', { query: 'Ludhiana', group })).items[0].id, contact);
      await assert.rejects(write(A, false, 'save_contact', { ...data, mobile: data.alternate, alternate: null }), /already saved/);
      await write(A, false, 'unlink_contact', { scope: 'private', id: contact, groupId: group, revision: 1 });
      assert.equal((await view(A, 'private', { group })).total, 0);
      assert.equal((await view(A, 'private')).total, 1);
      await write(A, false, 'archive_contact', { scope: 'private', id: contact, revision: 2 });
      assert.equal((await view(A, 'private')).total, 0);
      assert.equal((await view(A, 'private', { archived: true })).total, 1);
      await write(A, false, 'restore_contact', { scope: 'private', id: contact, revision: 3 });
      await assert.rejects(write(A, false, 'archive_contact', { scope: 'private', id: contact, revision: 3 }), /changed/);
    });

    await t.test('group manager edits one group, while sharing and revocation remain with Admin', async () => {
      const group = await write(A, true, 'save_group', { scope: 'shared', name: 'Accounts', branch, audience: 'members' });
      const second = await write(A, true, 'save_group', { scope: 'shared', name: 'Sales', branch, audience: 'members' });
      await write(A, true, 'set_access', { scope: 'shared', groupId: group, userId: B, userLabel: 'Employee', manage: true });
      const fields = { scope: 'shared', name: 'Work number', mobile: '+919998887776', details: {} };
      const contact = await write(B, false, 'save_contact', { ...fields, groupId: group });
      assert.equal((await view(B, 'shared')).items[0].id, contact);
      assert.equal((await filtered(B, 'shared', { group: equal('Accounts'), number: equal('7776') })).items[0].id, contact);
      assert.equal((await filtered(C, 'shared', { name: equal('Work number'), number: equal('7776') }, { match: 'OR' })).total, 0);
      assert.equal((await view(C, 'shared')).total, 0);
      assert.equal((await view(B, 'shared', { branches: [otherBranch] })).total, 0);
      await assert.rejects(write(B, false, 'set_access', { scope: 'shared', groupId: group, userId: C, manage: true }), /Admin access required/);
      await assert.rejects(write(B, false, 'save_contact', { ...fields, groupId: second }), /Group access denied/);
      await write(A, true, 'link_contact', { scope: 'shared', id: contact, groupId: second });
      const newId = await write(B, false, 'save_contact', { ...fields, groupId: group, id: contact, revision: 1, name: 'Accounts number' });
      assert.notEqual(newId, contact);
      assert.equal((await view(A, 'shared', { admin: true, group: second })).items[0].name, 'Work number');
      assert.equal((await view(B, 'shared')).items[0].name, 'Accounts number');
      await write(A, true, 'revoke_access', { scope: 'shared', groupId: group, userId: B, userLabel: 'Employee' });
      assert.equal((await view(B, 'shared')).total, 0);
      assert.equal((await filtered(B, 'shared', { group: equal('Accounts') })).total, 0);
      await assert.rejects(write(B, false, 'save_contact', { ...fields, groupId: group }), /Group access denied/);
    });

    await t.test('private column filters compose with search and count authorized matches before slicing the page', async () => {
      const first = await write(A, false, 'save_contact', { scope: 'private', name: 'Alpha contact', mobile: '+919876543455',
        branch, details: { department: 'Support', designation: 'Lead' } });
      const second = await write(A, false, 'save_contact', { scope: 'private', name: 'Beta contact', mobile: '+919876544556',
        branch, details: { department: 'Sales', designation: 'Lead' } });
      await write(B, false, 'save_contact', { scope: 'private', name: 'Foreign contact', mobile: '+919876546555',
        branch, details: { department: 'Support' } });
      const rules = { department: equal('support'), number: equal('4556') };
      const page = await filtered(A, 'private', rules, { match: 'OR', offset: 1 });
      assert.equal(page.total, 2);
      assert.equal(page.items[0].id, second);
      assert.equal((await filtered(A, 'private', rules)).total, 0);
      assert.equal((await filtered(A, 'private', rules, { match: 'OR', query: 'ALPHA' })).items[0].id, first);
      assert.equal((await filtered(A, 'private', { branch: equal('Branch One'), number: equal('3455') })).items[0].id, first);
      assert.equal((await filtered(A, 'private', { number: equal('6789') })).total, 1);
      assert.equal((await filtered(C, 'private', rules, { admin: true, match: 'OR' })).total, 0);
      assert.equal((await filtered(A, 'private', rules, { workspace: otherTenant, match: 'OR' })).total, 0);
    });

    await t.test('only confirmed current S07/S08 rows with a verified active assignment are eligible', async () => {
      const party = id(333);
      const metadata = (s07, s08, status = 'Active') => 'SWAN_PARTY_META:' + JSON.stringify({
        our_company: branch, team_assignments: [{ employee_id: B }], stages: { s07: s07 === 'CONFIRM', s08: s08 === 'CONFIRM' },
        stage_audit: { s07: { status: s07, completed: s07 === 'CONFIRM' }, s08: { status: s08, completed: s08 === 'CONFIRM' } },
        activation_status: status,
      });
      await db.query('INSERT INTO party_master VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
        [party, tenant, 'PTY001', 'Assigned party', '+919876543210', metadata('CONFIRM', 'DRAFT'), 'Active', 'S08_Party_Activation']);
      await db.query('INSERT INTO party_team_assignments VALUES ($1,$2,$3,$4)', [tenant, party, B, 'Active']);
      const parties = async (employees = [B], branches = [branch.toLowerCase()]) =>
        (await db.query('SELECT call_contact_party_list($1,$2::uuid[],$3::text[],$4,$5,$6,$7) AS result',
          [tenant, employees, branches, party, '', 20, 0])).rows[0].result;
      assert.equal((await parties()).total, 0);
      await db.query('UPDATE party_master SET business_nature = $1 WHERE id = $2', [metadata('PARTIAL', 'CONFIRM'), party]);
      assert.equal((await parties()).total, 0);
      await db.query('UPDATE party_master SET business_nature = $1 WHERE id = $2', [metadata('CONFIRM', 'CONFIRM'), party]);
      assert.equal((await parties()).total, 1);
      assert.equal((await parties([C])).total, 0);
      assert.equal((await parties([B], [otherBranch.toLowerCase()])).total, 0);
      await db.query('UPDATE party_master SET party_status = $1 WHERE id = $2', ['Hold', party]);
      assert.equal((await parties()).total, 0);
    });

    await t.test('Assigned Parties verifies modern and legacy S07 IDs and scopes Admin and staff to their approved views', async () => {
      const canonical = id(201);
      const foreignEmployee = id(202);
      const otherUser = id(203);
      await db.query(
        'INSERT INTO user_roles VALUES ($1,$2,$3,true,\'Active\',\'Active\'),($4,$2,$5,true,\'Active\',\'Active\'),($6,$7,$8,true,\'Active\',\'Active\')',
        [B, tenant, 'Verified Sales', C, 'Verified Service', otherUser, otherTenant, 'Wrong Workspace']);
      await db.query('INSERT INTO employees VALUES ($1,$2,$3),($4,$5,$6)', [canonical, tenant, C, foreignEmployee, otherTenant, otherUser]);

      async function addParty(party, options = {}) {
        const workspace = options.workspace || tenant;
        const assignmentRole = options.role || 'Sales';
        const storedId = options.storedId || B;
        const s07 = options.s07 || 'CONFIRM';
        const s08 = options.s08 || 'CONFIRM';
        const metadata = {
          our_company: options.branch || branch,
          stages: { s07: s07 === 'CONFIRM', s08: s08 === 'CONFIRM' },
          stage_audit: { s07: { status: s07, completed: s07 === 'CONFIRM' }, s08: { status: s08, completed: s08 === 'CONFIRM' } },
          team_assignments: [{ employee_id: storedId, employee_name: 'Untrusted display value', role_in_party: options.savedRole || assignmentRole }],
          ...options.metadata,
        };
        await db.query('INSERT INTO party_master VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [
          party, workspace, `PTY${party.slice(-3)}`, options.name || 'Confirmed firm', '+919876543210',
          'SWAN_PARTY_META:' + JSON.stringify(metadata), options.status || 'Active', 'S08_Party_Activation',
        ]);
        await db.query('INSERT INTO party_team_assignments VALUES ($1,$2,$3,$4,$5)',
          [workspace, party, options.employee || null, options.linkStatus || 'Active', assignmentRole]);
      }

      const legacy = id(211), modern = id(212), elsewhere = id(213);
      const localHub = id(223);
      const foreignHub = id(224);
      await db.query('INSERT INTO party_master (id, tenant_id, firm_name) VALUES ($1,$2,\'Local Distributor\'),($3,$4,\'Foreign Distributor\')',
        [localHub, tenant, foreignHub, otherTenant]);
      await addParty(legacy, { name: 'Legacy firm', metadata: {
        biz_contact_no_1: '1111111111', biz_contact_no_2: '8765432102', biz_alt_no_1: '0161 2737093', biz_alt_no_2: '8765432104',
        contact_mobile_1_2: '8765432105', contact_person_name_2: 'Second contact', contact_alt_mobile_2_2: '8765432106',
        billing_route_type: 'DISTRIBUTOR_BILLED', district_name: 'Saved district',
        territory: { market_coverage_area: ['Main Market', 'East, Mandi'] },
      } });
      await db.query('UPDATE party_master SET biz_contact_no_1 = $2, party_type = \'Dealer\', parent_distributor_id = $3, state_name = $4 WHERE id = $1',
        [legacy, '8765432101', localHub, 'Saved state']);
      await db.query(`
        INSERT INTO party_contacts (id, party_id, primary_mobile, alternate_mobile, is_primary, status, contact_name)
        VALUES ($1,$4,'9876543100','9876543101',true,'ACTIVE','First contact'),
          ($2,$4,'9876543200',null,false,'ACTIVE','Third contact'),
          ($3,$4,'9876543300',null,false,'ACTIVE','Second contact')
      `, [id(225), id(226), id(227), legacy]);
      await addParty(modern, { name: 'Modern firm', employee: canonical, storedId: canonical, role: 'Service',
        metadata: { parent_distributor_id: foreignHub, parent_distributor_name: 'Foreign Distributor' } });
      await db.query(`
        INSERT INTO party_addresses (id, party_id, state_name, district_name, is_primary, status)
        VALUES ($1,$2,'Address state','Address district',true,'ACTIVE');
      `, [id(228), modern]);
      await db.query(`
        INSERT INTO party_territory_allocations (id, party_id, tenant_id, market_coverage_area, territory_status, effective_date)
        VALUES ($1,$3,$4,'Older area','Active','2026-11-29'),($2,$3,$5,'Foreign area','Active','2026-11-30')
      `, [id(229), id(230), modern, tenant, otherTenant]);
      await addParty(elsewhere, { branch: otherBranch });
      await addParty(id(214), { s07: 'PARTIAL' });
      await addParty(id(215), { s08: 'DRAFT' });
      await addParty(id(216), { status: 'Hold' });
      await addParty(id(217), { storedId: otherUser });
      await addParty(id(218), { storedId: 'same display name' });
      await addParty(id(219), { savedRole: 'Service' });
      await addParty(id(220), { workspace: otherTenant, storedId: otherUser });
      await addParty(id(221), { linkStatus: 'Inactive' });
      await addParty(id(222), { employee: foreignEmployee, storedId: otherUser });
      const list = async ({ viewer = A, admin = false, codes = [branch.toLowerCase()], search = '', limit = 20, offset = 0, old = false } = {}) =>
        (await db.query(`SELECT ${old ? 'call_contact_party_directory' : 'call_contact_party_directory_details'}($1,$2,$3,$4::text[],$5,$6,$7) AS result`,
          [tenant, viewer, admin, codes, search, limit, offset])).rows[0].result;
      const result = await list({ admin: true });
      assert.deepEqual(result.items.map(row => row.id), [legacy, modern]);
      for (const filters of [{ admin: true }, { viewer: B }, { viewer: C }, {}, { admin: true, codes: [otherBranch.toLowerCase()] }]) {
        const prior = await list({ ...filters, old: true });
        assert.deepEqual((await list(filters)).items.map(row => row.id), prior.items.map(row => row.id));
      }
      assert.equal(Object.hasOwn(result.items[0], 'team'), false);
      assert.deepEqual(result.items[0].phones, {
        biz_contact_no_1: '8765432101', biz_contact_no_2: '8765432102', biz_alt_no_1: '0161 2737093', biz_alt_no_2: '8765432104',
        contact_mobile_1_1: '9876543100', contact_mobile_1_2: '8765432105', contact_alt_mobile_1_1: '9876543101',
        contact_mobile_2_1: '9876543300', contact_alt_mobile_2_2: '8765432106',
      });
      assert.equal(result.items[0].billing_route, 'DISTRIBUTOR_BILLED');
      assert.equal(result.items[0].party_hub, 'Local Distributor');
      assert.equal(result.items[0].state, 'Saved state');
      assert.equal(result.items[0].district, 'Saved district');
      assert.deepEqual(result.items[0].market_coverage_areas, ['Main Market', 'East, Mandi']);
      assert.deepEqual(result.items[1].phones, { biz_contact_no_1: '+919876543210' });
      assert.equal(result.items[1].party_hub, null);
      assert.equal(result.items[1].state, 'Address state');
      assert.equal(result.items[1].district, 'Address district');
      assert.equal(result.items[1].market_coverage_areas, 'Older area');
      assert.deepEqual((await list({ viewer: B })).items.map(row => row.id), [legacy]);
      assert.deepEqual((await list({ viewer: C })).items.map(row => row.id), [modern]);
      assert.equal((await list()).total, 0);
      assert.deepEqual((await list({ admin: true, codes: [otherBranch.toLowerCase()] })).items.map(row => row.id), [elsewhere]);
      assert.equal((await list({ viewer: B, search: 'Verified Service' })).total, 0);
      assert.equal((await list({ admin: true, search: 'Verified Sales' })).total, 0);
      assert.deepEqual((await list({ admin: true, search: 'legacy firm' })).items.map(row => row.id), [legacy]);
      assert.deepEqual((await list({ admin: true, search: 'PTY212' })).items.map(row => row.id), [modern]);
      const page = await list({ admin: true, limit: 1, offset: 1 });
      assert.equal(page.total, 2);
      assert.deepEqual(page.items.map(row => row.id), [modern]);
      const filteredParty = async (rules, { viewer = A, admin = true, match = 'AND', limit = 1, offset = 0, search = '' } = {}) =>
        (await db.query('SELECT call_contact_party_directory_filtered($1,$2,$3,$4::text[],$5,$6,$7,$8::jsonb,$9,$10::jsonb) AS result',
          [tenant, viewer, admin, [branch.toLowerCase()], search, limit, offset, JSON.stringify(rules), match, '{}'])).rows[0].result;
      const unfilteredSecondPage = await filteredParty({}, { offset: 1 });
      assert.equal(unfilteredSecondPage.total, 2);
      assert.equal(unfilteredSecondPage.items[0].id, modern);
      const byPerson = await filteredParty({ cp2Name: equal('Second contact'), cp2: equal('2106') });
      assert.equal(byPerson.items[0].cp1_name, 'First contact');
      assert.equal(byPerson.items[0].cp2_name, 'Second contact');
      const byMarketAndRoute = await filteredParty({ marketCoverageAreas: equal('East, Mandi'), billingRoute: equal('Distributor Billed') });
      assert.equal(byMarketAndRoute.items[0].id, legacy);
      const mixed = { state: equal('Saved state'), district: equal('Address district') };
      const filteredPage = await filteredParty(mixed, { match: 'OR', offset: 1 });
      assert.equal(filteredPage.total, 2);
      assert.equal(filteredPage.items[0].id, modern);
      assert.equal((await filteredParty(mixed, { viewer: B, admin: false, match: 'OR' })).total, 1);
      assert.equal((await filteredParty(mixed, { admin: false, match: 'OR' })).total, 0);
      assert.equal((await filteredParty(mixed, { match: 'OR', search: 'Missing' })).total, 0);
      assert.equal((await filteredParty({ cp2: { condition: 'not_equal', value: '2106' } })).items[0].id, modern);
    });

    await t.test('browser roles cannot query directory tables or use the service procedures', async () => {
      await db.exec('SET ROLE authenticated');
      try {
        await assert.rejects(db.query('SELECT mobile FROM call_contacts'), /permission denied/);
        await assert.rejects(db.query("SELECT call_contact_party_meta('')"), /permission denied/);
        await assert.rejects(db.query('SELECT call_contact_party_directory(NULL,NULL,true,ARRAY[]::text[],\'\',1,0)'), /permission denied/);
        await assert.rejects(db.query('SELECT call_contact_party_directory_details(NULL,NULL,true,ARRAY[]::text[],\'\',1,0)'), /permission denied/);
        await assert.rejects(db.query("SELECT call_contact_party_directory_filtered(NULL,NULL,true,ARRAY[]::text[],'',1,0,'{}','AND','{}')"), /permission denied/);
        await assert.rejects(db.query("SELECT call_contacts_read_filtered(NULL,NULL,true,ARRAY[]::text[],true,'private',NULL,NULL,false,'',1,0,'{}','AND','{}')"), /permission denied/);
      } finally { await db.exec('RESET ROLE'); }
    });
  } finally { await db.close(); }
});
