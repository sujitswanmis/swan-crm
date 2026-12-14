import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import crypto from 'node:crypto';
import vm from 'node:vm';
import ts from 'typescript';

// Run the real handlers with in-memory data. No Next server or network access.
function load(path, imports, globals) {
  const source = readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  const { outputText, diagnostics } = ts.transpileModule(source, {
    fileName: path, reportDiagnostics: true,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, allowJs: true }
  });
  assert.equal(diagnostics.length, 0);
  const exports = {};
  vm.runInNewContext(outputText, {
    exports, Buffer, AbortSignal, ...globals,
    require(name) {
      if (!Object.hasOwn(imports, name)) throw Error('Unexpected import ' + name);
      return imports[name];
    }
  }, { filename: path });
  return exports;
}

const helper = load('src/lib/whatsappApiTxt.js', { 'node:crypto': crypto, 'server-only': {} });
const a = 'TNT00101', b = 'TNT00102';
const east = a + '-B0001', west = a + '-B0002', other = b + '-B0001';
const tenants = [{ id: 'first', tenant_code: a, name: 'Alpha' }, { id: 'second', tenant_code: b, name: 'Beta' }];
const branches = [
  { tenant_id: 'first', branch_name: 'East', branch_code: east, custom_code: 'E1' },
  { tenant_id: 'first', branch_name: 'Shared name', branch_code: west, custom_code: 'W1' },
  { tenant_id: 'second', branch_name: 'Shared name', branch_code: other, custom_code: 'S1' },
  { tenant_id: 'first', branch_name: 'Closed', branch_code: a + '-B0003', is_active: false }
];
const master = { tenantId: 'first', isMaster: true };
const input = { workspaceCode: east, gateway: 'custom_api_txt', category: 'leads', recipient: 'lead_business',
  template_name: 'Welcome', campaign_name: 'welcome', message_body: 'Hello {{1}}' };

function mock(actor = master) {
  const state = { writes: [], rules: [], permissions: {}, clientWrites: 0, hasTenant: true,
    templates: [{ id: 1, company: 'E1 [custom_api_txt]', tenant_id: 'first' },
      { id: 2, company: other + ' [custom_api_txt]', tenant_id: 'second' },
      { id: 3, company: 'All [custom_api_txt]' }] };
  const config = { enabled_providers: ['custom_api_txt'], client_allocations: {
    [other]: { allowed_bsps: ['wati'] }
  } };
  const db = admin => ({
    from(table) {
      const tables = { tenants, tenant_branches: branches, whatsapp_templates: state.templates,
        whatsapp_automations: state.rules, whatsapp_settings: [{ api_key: JSON.stringify(config) }] };
      assert.ok(Object.hasOwn(tables, table));
      let rows = tables[table], write;
      const response = single => {
        if (write) {
          if (!admin && table === 'whatsapp_templates') {
            state.clientWrites++;
            return { error: { message: 'permission denied' } };
          }
          state.writes.push({ table, ...write });
          return { data: { id: 9 } };
        }
        return { data: single ? rows[0] : rows };
      };
      return {
        select(columns) {
          if (columns === 'tenant_id' && !state.hasTenant) this.error = { code: '42703' };
          return this;
        },
        limit(n) { rows = rows.slice(0, n); return this; },
        order() { return this; },
        eq(k, v) { rows = rows.filter(t => t[k] === v); return this; },
        insert([payload]) { write = { payload, mode: 'insert' }; return this; },
        update(payload) { write = { payload, mode: 'update' }; return this; },
        single() { return response(true); },
        then(resolve) { resolve(this.error ? { error: this.error } : response(false)); }
      };
    }
  });
  const actions = load('src/app/actions/whatsapp.js', {
    '@/lib/whatsappApiTxt': helper, '@/config/whatsappBspCatalog.json': { default: [] },
    '@/utils/supabase/server': { createClient: () => db(false) }, '@supabase/supabase-js': {},
    '@/lib/serverAuthGuard': { requireAuthenticatedOrTrustedJob: () => ({ ...actor, adminClient: db(true) }) },
    '@/utils/permissionUtils': { getSubItemPermissions: () => state.permissions },
    'next/cache': { revalidatePath() {} }
  });
  return { actions, state };
}

test('master sees all active tenants and plants. Ambiguous or conflicting legacy identifiers are rejected', () => {
  const dir = helper.whatsappDirectory(tenants, branches, master);
  assert.deepEqual(Array.from(dir.options, x => x.code), [a, b, east, west, other]);
  assert.equal(dir.owner({ company: 'Shared name [wati]' }), null);
  assert.equal(dir.owner({ company: 'Shared name [wati]', tenant_id: 'second' }).code, other);
  assert.equal(dir.owner({ company: 'E1', tenant_id: 'second' }), null);
  assert.equal(dir.owner({ company: 'E1', branch_code: west }), null);
  assert.equal(dir.owner({ company: 'All Branches (Universal)' }), null);
  assert.equal(dir.owner({ company: 'All', tenant_id: 'first' }).code, a);
  const common = { company: a + ' [custom_api_txt]' };
  assert.ok(dir.accepts(common, dir.byCode(east), input.gateway));
  assert.equal(dir.accepts(common, dir.byCode(other), input.gateway), false);
  assert.equal(dir.accepts({ company: 'E1 [custom_api_txt]' }, dir.byCode(west), input.gateway), false);
});

test('server scopes workspace results to the actor and respects assigned branch codes', async () => {
  const { actions } = mock({ tenantId: 'first', roleRow: { module_access: { assigned_branch_codes: [east] } } });
  const result = await actions.getWhatsappTemplates({ workspaceView: true });
  assert.deepEqual(Array.from(result.workspaces, w => w.code), [a, east]);
  assert.deepEqual(Array.from(result.data, t => t.id), [1]);
  assert.equal(result.workspaces[0].writable, false);
  assert.equal(result.data[0].workspaceCode, east);
});

test('Master Admin saves through the verified server client with canonical tenant, branch, provider and whitelisted fields', async () => {
  const { actions, state } = mock();
  const res = await actions.saveWhatsappTemplate({ ...input, tenant_id: 'second', company: 'All', injected: true });
  assert.ok(res.success, res.error);
  const row = state.writes[0].payload;
  assert.equal(row.tenant_id, 'first');
  assert.equal(row.company, east + ' [custom_api_txt] {category:leads,recipient:lead_business}');
  assert.equal('injected' in row, false);
  assert.equal(state.clientWrites, 0);
  state.hasTenant = false;
  assert.ok((await actions.saveWhatsappTemplate({ ...input, workspaceCode: a })).success);
  assert.equal('tenant_id' in state.writes[1].payload, false);
  assert.match(state.writes[1].payload.company, /^TNT00101 /);
});

test('edit is checked against stored ownership, provider assignment and write permission', async () => {
  const { actions, state } = mock();
  for (const extra of [{ id: 2 }, { id: 3 }, { id: 17 }, { workspaceCode: other }, { workspaceCode: 'All' }]) {
    assert.equal((await actions.saveWhatsappTemplate({ ...input, ...extra })).success, false);
  }
  assert.equal(state.writes.length, 0);
  assert.ok((await actions.saveWhatsappTemplate({ ...input, id: 1 })).success);
  assert.equal(state.writes[0].mode, 'update');
  const limited = mock({ tenantId: 'first', roleRow: { module_access: { assigned_branch_codes: [east] } } });
  limited.state.permissions = { view: true };
  assert.equal((await limited.actions.saveWhatsappTemplate(input)).success, false);
  limited.state.permissions.add = true;
  assert.equal((await limited.actions.saveWhatsappTemplate({ ...input, id: 1 })).success, false);
  for (const workspaceCode of [a, west, other]) {
    assert.equal((await limited.actions.saveWhatsappTemplate({ ...input, workspaceCode })).success, false);
  }
  assert.ok((await limited.actions.saveWhatsappTemplate(input)).success);
  assert.equal(limited.state.writes.length, 1);
});

test('automation cannot link another tenant or sibling branch and keeps existing routing tokens', async () => {
  const { actions, state } = mock();
  const rule = { stage_name: 'Won', workspaceCode: east, template_id: 1 };
  for (const patch of [{ workspaceCode: west }, { template_id: 2 }, { template_id: 3 }, { workspaceCode: a }]) {
    assert.equal((await actions.saveWhatsappAutomation({ ...rule, ...patch })).success, false);
  }
  assert.equal(state.writes.length, 0);
  assert.ok((await actions.saveWhatsappAutomation(rule)).success);
  assert.equal(state.writes[0].payload.company, 'E1');
  state.rules.push({ ...rule, company: 'E1', id: 41 }, { ...rule, company: 'S1', id: 42 });
  const view = await actions.getWhatsappAutomations();
  assert.equal(view.data[0].workspaceCode, east);
  assert.ok(view.data[0].whatsapp_templates);
  assert.equal(view.data[1].whatsapp_templates, null);
});
