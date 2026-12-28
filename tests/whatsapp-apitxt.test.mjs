import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import crypto from 'node:crypto';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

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
    document: { addEventListener() {}, removeEventListener() {}, visibilityState: 'visible' },
    setInterval: () => ({ unref() {} }), clearInterval() {},
    exports, Buffer, AbortSignal, URL, ...globals,
    require(name) {
      if (!Object.hasOwn(imports, name)) throw Error('Unexpected import ' + name);
      return imports[name];
    }
  }, { filename: path });
  return exports;
}

const provider = 'custom_api_txt_test';
const template = {
  id: '42', company: 'Example [' + provider + ']', campaign_name: 'order_ready',
  template_name: 'Order ready', message_body: 'Hi {{1}}, order {{2}} for {{1}}'
};
const legacy = {
  id: provider, name: 'API TXT', endpoint_url: 'https://apitxt.com/api/sendWA',
  auth_token: 'old-token', payload_format: '{"authkey":"legacy-key"}'
};
const target = 'TNT00123';
const phone = '9876543210';
const project = 'PROJ_sample';
const key = 'test-key-only';
const input = { project, key };
const testRequest = {
  provider, testPhone: phone, config: {},
  apiTxt: { target, name: template.campaign_name, templateId: template.id,
    confirmed: true, language: 'hi', values: ['Sam "S"', 'A-2'] }
};

function fixture() {
  const state = {
    calls: [], actor: { tenantId: 'own-tenant', isAdmin: true }, env: { WHATSAPP_APITXT_ENCRYPTION_KEY: '17'.repeat(32) },
    response: { status: 200, message: 'success', request_id: 'WA_sample', total_contacts: 1,
      total_credits: '2.00', template_type: 'UTILITY' },
    http: 200, template: { ...template },
    config: { custom_bsps: [legacy], enabled_providers: [provider], client_allocations: {
      [target]: { allowed_bsps: [provider], default_bsp: provider },
      TNT00456: { allowed_bsps: ['wati'], default_bsp: 'wati' }
    } }
  };
  const globals = {
    process: { env: state.env },
    fetch: async (url, options) => {
      state.calls.push({ url, ...options, body: options.body === undefined ? undefined : JSON.parse(options.body) });
      if (state.offline) throw Error('Network unavailable');
      return { ok: state.http === 200, status: state.http, json: async () => state.response };
    }
  };
  const db = {
    rpc: async () => ({ data: !state.blocked }),
    from(table) {
      const filters = {};
      return {
        select() {
          if (table === 'whatsapp_templates') this.data = [state.template];
          if (table === 'tenants') this.data = [
            { id: 'own-tenant', tenant_code: target, name: 'Example' },
            { id: 'other', tenant_code: 'TNT00456', name: 'Other' }
          ];
          if (table === 'tenant_branches') this.data = [
            { tenant_id: 'own-tenant', branch_code: target + '-B0001', branch_name: 'Plant' }
          ];
          return this;
        }, limit() { return this; },
        eq(k, value) { filters[k] = value; return this; },
        single() {
          if (table === 'whatsapp_settings') return { data: { id: 's', api_key: JSON.stringify(state.config) } };
          if (table === 'whatsapp_templates') return { data: filters.id === state.template.id ? state.template : null };
          if (table === 'tenants') return { data: { name: 'Example', id: filters.tenant_code === 'TNT00456' ? 'other' : 'own-tenant', tenant_code: filters.tenant_code || target } };
          if (table === 'tenant_branches') return { data: { tenant_id: 'own-tenant', branch_code: filters.branch_code } };
          throw Error('Unexpected query ' + table);
        },
        insert(rows) { state.log = rows[0]; return {}; },
        match() { return this; }, in() { return this; }, order() { return this; },
        maybeSingle() { return {data:table === 'wa_official_hooks' ? state.hook : state.inbound}; },
        update(values) {
          return { eq(k, id) {
            assert.equal(table, 'whatsapp_settings');
            assert.equal(id, 's');
            state.config = JSON.parse(values.api_key);
            return {};
          } };
        }
      };
    }
  };
  state.actor.adminClient = db;
  const helper = load('src/lib/whatsappApiTxt.js', { 'node:crypto': crypto, 'server-only': {} }, globals);
  const actions = load('src/app/actions/whatsapp.js', {
    '@/lib/whatsappApiTxt': helper,
    '@/lib/whatsappBspEngine': load('src/lib/whatsappBspEngine.js', {}, globals),
    '@/lib/whatsappWebhookEngine': load('src/lib/whatsappWebhookEngine.js', {'node:crypto':crypto}, globals),
    '@/utils/permissionUtils': { getSubItemPermissions: (access,role,moduleId,tab) =>
      tab === 'campaign_costs' ? {view:state.costsView === true} : {} },
    '@/lib/serverAuthGuard': {
      requireAuthenticatedOrTrustedJob: () => state.actor,
      requireAdminOrTrustedJob: opts => {
        if (opts.requireWrite && state.readOnly) throw Error('Unauthorized');
        return state.actor;
      }
    },
    '@/utils/supabase/server': { createClient: () => db }, '@supabase/supabase-js': {},
    '@/config/whatsappBspCatalog.json': { default: JSON.parse(readFileSync(new URL('../src/config/whatsappBspCatalog.json', import.meta.url), 'utf8')) },
    'next/cache': { revalidatePath() {} }
  }, globals);
  const save = (entry = input) => actions.saveWhatsappSettings({
    target_client: target, custom_bsps: state.config.custom_bsps, default_provider: provider,
    enabled_providers: [provider], apitxt_inputs: entry ? { [provider]: entry } : {}
  });
  const send = (request = testRequest) => actions.testWhatsappProviderConnection(request);
  return { actions, helper, state, save, send };
}

test('legacy payload is hidden before migration, encrypted on save and preserved across unrelated saves', async () => {
  const { actions, state, save, send } = fixture();
  const before = await actions.getWhatsappSettings('Example');
  assert.equal(before.data.custom_bsps[0].auth_type, 'ApiTxt');
  assert.doesNotMatch(JSON.stringify(before), /legacy-key|old-token/);
  assert.equal((await send()).success, false);
  const saved = await save();
  assert.equal(saved.success, true);
  const after = await actions.getWhatsappSettings(target);
  assert.equal(after.data.apitxt_projects[provider], project);
  assert.doesNotMatch(JSON.stringify([saved, after]), /apitxt_v1|sealed|test-key-only|old-token|legacy-key/);
  assert.doesNotMatch(JSON.stringify(state.config), /test-key-only|old-token|legacy-key/);
  assert.equal(state.config.client_allocations.TNT00456.default_bsp, 'wati');
  assert.equal((await save(null)).success, true);
  assert.equal((await send()).success, true);
});

test('paid test requires explicit confirmation and sends only the saved template and authorized credentials', async () => {
  const { state, save, send } = fixture();
  await save();
  for (const bad of [{ confirmed: false }, { templateId: 'other' }, { name: 'changed' }, { values: ['missing'] }]) {
    assert.equal((await send({ ...testRequest, apiTxt: { ...testRequest.apiTxt, ...bad } })).success, false);
  }
  assert.equal(state.calls.length, 0);
  const result = await send();
  assert.match(result.message, /WA_sample.*UTILITY.*Contacts 1.*Credits 2.00.*Delivery pending/);
  assert.equal(state.calls.length, 1);
  const call = state.calls[0];
  assert.equal(call.url, 'https://apitxt.com/api/sendWA');
  assert.equal(call.method, 'POST');
  assert.equal(call.redirect, 'error');
  assert.deepEqual(call.body, { authkey: key, project_ref_id: project, template_name: 'order_ready',
    mobiles: '91' + phone, language: 'hi', body_params: testRequest.apiTxt.values });
});

test('normal API TXT dispatch omits body_params for static templates and uses exact numbered variables', async () => {
  const { actions, save, state } = fixture();
  await save();
  const dispatch = tpl => actions.dispatchWhatsappTemplateDirect({
    phone, targetCompany: target, settings: { api_key: JSON.stringify(state.config) },
    template: tpl, templateParams: ['Jane', 'B-3', 'unused']
  });
  await dispatch({ ...template, message_body: 'Hello' });
  assert.equal('body_params' in state.calls[0].body, false);
  await dispatch(template);
  assert.deepEqual(state.calls[1].body.body_params, ['Jane', 'B-3']);
  await assert.rejects(dispatch({ ...template, message_body: '{{3}}' }), /numbered/);
  assert.equal(state.calls.length, 2);
});

test('a workspace name resolves the assigned code and a disabled gateway cannot send', async () => {
  const { actions, save, state, send } = fixture();
  await save();
  const settings = await actions.getWhatsappSettings('Example');
  assert.equal(settings.data.apitxt_scope, target);
  assert.equal(settings.data.default_provider, provider);
  await actions.dispatchWhatsappTemplateDirect({
    phone, targetCompany: 'Example', settings: { api_key: JSON.stringify(state.config) },
    template: { ...template, company: 'All', message_body: 'Welcome' }
  });
  assert.equal(state.calls[0].url, legacy.endpoint_url);
  state.config.client_allocations[target].allowed_bsps = ['wati'];
  assert.equal((await send()).success, false);
  assert.equal(state.calls.length, 1);
});

test('no cross-tenant, branch, read-only, missing-key or modified-project fallback', async () => {
  const { state, save, send } = fixture();
  state.env.WHATSAPP_APITXT_ENCRYPTION_KEY = '';
  assert.match((await save()).error, /WHATSAPP_APITXT_ENCRYPTION_KEY/);
  state.env.WHATSAPP_APITXT_ENCRYPTION_KEY = 'ab'.repeat(32);
  state.readOnly = true;
  assert.equal((await save()).success, false);
  state.readOnly = false;
  await save();
  for (const workspace of ['TNT00456', 'TNT00123-B0001']) {
    assert.equal((await send({ ...testRequest, apiTxt: { ...testRequest.apiTxt, target: workspace } })).success, false);
  }
  state.readOnly = true;
  assert.equal((await send()).success, false);
  state.readOnly = false;
  Object.values(state.config.apitxt_v1)[0].project = 'PROJ_modified';
  assert.equal((await send()).success, false);
  assert.equal(state.calls.length, 0);
});

async function renderWhatsAppTab(tab, options = {}) {
  const cells = [], effects = [], requests = [], saves = [];
  let index = 0, confirm = false;
  const react = {
    useState(initial) {
      const slot = index++;
      if (!(slot in cells)) cells[slot] = typeof initial === 'function' ? initial() : initial;
      return [cells[slot], v => { cells[slot] = typeof v === 'function' ? v(cells[slot]) : v; }];
    },
    useRef(value) { return react.useState({ current: value })[0]; },
    useMemo: fn => fn(), useCallback: fn => fn, useEffect: fn => effects.push(fn),
    createElement: (type, props, ...children) => ({ type, props, children })
  };
  const empty = async () => ({ success: true, data: [] });
  const { default: Settings } = load('src/components/WhatsappOfficial.jsx', {
    '@/components/WhatsappGatewayTesting': {},
    '@/components/WhatsappOfficialInbox': {}, '@/components/WhatsappTemplateSync': {}, '@/components/WhatsappCampaignCosts': {},
    '@/utils/whatsappOfficialCache': { cacheScope:()=>'test-scope' }, './WhatsappOfficialOperations.css': {},
    '@/components/WhatsappOfficialDialog': { useWhatsappDialog: () => ({ ask:async () => confirm, notify() {}, dialog:null }) },
    react: { ...react, default: react }, 'lucide-react': {},
    '@/components/common/CRMDesignSystem': {
      crmStyles: {}, useCRMPageSize: () => [15], useCRMPageSizeOptions: () => [15],
      useCRMResizableTable: () => ({ colWidths: {}, getTotalTableWidth: () => 800 })
    },
    '@/components/common/UniversalBranchSelect': { default: 'branch-picker' }, '@/utils/branchAccess': { formatBranchStandard: b => b.branch_code },
    '@/components/common/MobileTableView': { useTableViewPreference: () => ['table'] },
    '@/components/common/UniversalFilterBar': { default: 'universal-filter-bar', UFB_SELECT_CLASS: 'ufb-select', UFB_BTN_CLASS: 'ufb-btn' },
    '@/components/common/StandardTablePagination': {}, '@/utils/tableColumnResize': { useTableColumnResize: () => ({}) },
    '@/components/ErrorBoundary': {}, '@/components/WhatsappCampaignStudio': {}, '@/components/WhatsappOfficialMessageLogs': {},
    '@/utils/supabase/client': { createClient: () => ({}) },
    '@/utils/permissionUtils': { filterVisibleSubTabs: (a, b, c, tabs) => tabs, getSubItemPermissions: () => ({ view: true, edit: true, add: true }) },
    '@/app/actions/tenantBranches': { getAllTenantBranches: empty, getTenantBranches: empty },
    '@/app/actions/whatsapp': {
      getGlobalBspCatalog: empty, getClientBspAllocations: empty,
      getWhatsappAutomations: async () => ({ success: true, data: [
        { id: '1', workspaceCode: target + '-B0001', stage_name: 'Won' },
        { id: '2', workspaceCode: 'TNT00456-B0001', stage_name: 'Pending' }
      ] }),
      getWhatsappTemplates: async () => ({ success: true,
        workspaces: [target, 'TNT00456'].flatMap(tenant => [
          { code: tenant, tenant, name: tenant, preferred: provider, providers: [provider], walletProviders: [provider], writable: true },
          { code: tenant + '-B0001', tenant, branch: true, name: 'Plant', providers: [provider], writable: true }
        ]),
        data: [{ ...template, workspaceCode: target }, { ...template, id: 'other', workspaceCode: 'TNT00456', campaign_name: 'wrong_tenant' },
          { ...template, id: 'legacy', campaign_name: 'unassigned' }]
      }),
      saveWhatsappSettings: async req => { saves.push(req); return { success: true }; },
      getWhatsappSettings: async (value) => {
        const code = value === 'Example' ? target : value;
        const result = { success: true, data: {
        workspace_code: code, workspace_tenant: code.split('-')[0],
        default_provider: 'aisensy', is_client_scoped: true, assigned_bsps: [provider, 'wati'],
        custom_bsps: [{ id: provider, name: 'API TXT', auth_type: 'ApiTxt' }],
        apitxt_scope: code, apitxt_projects: { [provider]: code === target ? project : 'PROJ_' + code }
        } };
        return options.settings ? options.settings(code, result) : result;
      },
      testWhatsappProviderConnection: async req => { requests.push(req); return { success: true, message: 'Accepted' }; }
    }
  }, { window: { location: { pathname: '', search: '' }, confirm: () => confirm, addEventListener() {} },
    alert() {}, URLSearchParams, localStorage: { getItem: () => null, setItem() {} } });

  function render() {
    index = 0;
    const tree = Settings({ initialTab: tab, userCompany: options.company || target, isMasterAdmin: !options.role, userRole: options.role });
    const nodes = [];
    function walk(node) {
      if (Array.isArray(node)) return node.forEach(walk);
      if (!node?.children) return;
      if (node.props) nodes.push(node);
      if (node.type?.name === 'WorkspaceFields') walk(node.type(node.props));
      if (node.props?.scopeControls) walk(node.props.scopeControls);
      if (node.props?.actions) walk(node.props.actions);
      if (node.props?.filters) walk(node.props.filters);
      if (node.props?.moreFilters) walk(node.props.moreFilters);
      if (node.props?.chips) walk(node.props.chips);
      walk(node.children);
    }
    walk(tree);
    return nodes;
  }
  render();
  effects.forEach(fn => fn());
  await new Promise(resolve => setImmediate(resolve));
  return { render, requests, saves, approve: () => { confirm = true; } };
}

test('the settings dropdown, button and request agree when the saved default is unavailable', async () => {
  const { render, requests, approve } = await renderWhatsAppTab('settings');
  const dropdown = () => render().find(n => n.props['aria-label'] === 'Test gateway');
  const button = () => render().find(n => n.type === 'button' && n.children.includes('Send Test via API TXT'));
  const change = (node, value) => node.props.onChange({ target: { value } });
  assert.equal(dropdown().props.value, provider);
  assert.ok(!button());
  await render().find(n => n.children.includes('Check API TXT setup')).props.onClick();
  assert.equal(requests.length,1);
  const check = requests.shift();
  assert.equal(check.mode,'check');
  assert.equal(check.confirmed,false);
  assert.equal(check.testPhone,'');
  render().find(n => n.props.changeMode).props.changeMode('template');
  assert.ok(button());
  assert.equal(render().some(n => n.type === 'option' && ['other', 'legacy'].includes(n.props.value)), false);
  change(render().find(n => n.props.placeholder?.startsWith('Recipient Mobile')), phone);
  change(render().find(n => n.type === 'select' && n.children[0]?.children?.includes('Select a saved template')), template.id);
  for (const value of ['Sam', 'A-2']) {
    change(render().find(n => n.type === 'input' && n.props.value === '' && !n.props.placeholder), value);
  }
  await button().props.onClick();
  assert.equal(requests.length, 0);
  approve();
  await button().props.onClick();
  assert.equal(requests[0].provider, provider);
  assert.equal(requests[0].apiTxt.templateId, template.id);
  change(dropdown(), 'wati');
  assert.equal(dropdown().props.value, 'wati');
  assert.ok(render().some(n => n.type === 'button' && n.children.includes('Check Wati setup')));
  assert.equal(render().some(n => n.props.role === 'status'), false);
});

for (const tab of ['templates', 'automations']) {
  test(tab + ' master selectors narrow to the chosen tenant and reset the branch on switch', async () => {
    const { render } = await renderWhatsAppTab(tab);
    const pickers = () => render().filter(n => n.type === 'branch-picker');
    const tenant = () => pickers().find(n => n.props.title === 'TENANT');
    const branch = () => pickers().find(n => n.props.title === 'BRANCH / OFFICE');
    assert.equal(tenant().props.branches.length, 2);
    tenant().props.onChange(target);
    assert.equal(branch().props.branches.length, 1);
    assert.equal(branch().props.branches[0].branch_code, target + '-B0001');
    branch().props.onChange(target + '-B0001');
    assert.equal(branch().props.value, target + '-B0001');
    tenant().props.onChange('TNT00456');
    assert.equal(branch().props.value, '');
    assert.equal(branch().props.branches[0].branch_code, 'TNT00456-B0001');
    const create = render().find(n => n.type === 'button' && n.children.some(c => /Create New Template|Add New Rule/.test(String(c))));
    create.props.onClick();
    const form = pickers().filter(n => n.props.title === 'TENANT' && !n.props.allowAll);
    assert.ok(form.some(n => n.props.value === 'TNT00456'));
  });
}

test('settings normalize login name, reset stale fields and save only the chosen tenant and branch', async () => {
  const { render, saves } = await renderWhatsAppTab('settings', { company: 'Example' });
  const picker = label => render().find(n => n.type === 'branch-picker' && n.props.label === label).props;
  const field = prefix => render().find(n => n.props.placeholder?.startsWith(prefix)).props;
  const hq = () => picker('Headquarters');
  const branch = () => picker('Branch / Office');
  const saveButton = () => render().find(n => n.type === 'button' && n.children.some(c => String(c).startsWith('Save Configuration for')));
  assert.equal(hq().value, target);
  assert.equal(field('PROJ_').value, project);
  field('Saved ·').onChange({ target: { value: 'draft-only' } });
  render().find(n => n.props.changeMode).props.changeMode('template');
  field('Recipient Mobile').onChange({ target: { value: phone } });
  const pending = hq().onChange('TNT00456');
  assert.equal(saveButton(), undefined);
  await pending;
  assert.equal(hq().value, 'TNT00456');
  assert.equal(branch().value, '');
  assert.deepEqual(Array.from(branch().branches, b => b.branch_code), ['TNT00456-B0001']);
  assert.equal(render().find(n => n.props.changeMode).props.mode,'check');
  render().find(n => n.props.changeMode).props.changeMode('template');
  assert.equal(field('Recipient Mobile').value, '');
  assert.equal(field('Saved ·').value, '');
  assert.equal(field('PROJ_').value, 'PROJ_TNT00456');
  await branch().onChange('TNT00456-B0001');
  assert.equal(hq().value, 'TNT00456');
  assert.equal(branch().value, 'TNT00456-B0001');
  await saveButton().props.onClick();
  assert.equal(saves[0].workspace_tenant, 'TNT00456');
  assert.equal(saves[0].target_client, 'TNT00456-B0001');
  assert.equal(saves[0].apitxt_inputs, undefined);
  await hq().onChange(target);
  assert.equal(branch().value, '');
  assert.equal(field('PROJ_').value, project);
});

test('late, failed and mismatched settings cannot restore stale credentials', async () => {
  let resume;
  const { render } = await renderWhatsAppTab('settings', { settings(code, result) {
    if (code === 'TNT00456') return new Promise(resolve => { resume = () => resolve(result); });
    if (code === target + '-B0001') result.data.apitxt_scope = 'TNT00456';
    if (code === 'TNT00456-B0001') throw Error('offline');
    return result;
  } });
  const picker = label => render().find(n => n.props.label === label).props;
  const pick = value => picker('Headquarters').onChange(value);
  const saved = () => render().find(n => n.props.placeholder?.startsWith('PROJ_'));
  const late = pick('TNT00456');
  await pick(target);
  resume();
  await late;
  assert.equal(picker('Headquarters').value, target);
  assert.equal(saved().props.value, project);
  await picker('Branch / Office').onChange(target + '-B0001');
  assert.equal(saved(), undefined);
  const retry = pick('TNT00456');
  resume();
  await retry;
  await picker('Branch / Office').onChange('TNT00456-B0001');
  assert.equal(saved(), undefined);
  assert.ok(!render().some(n => n.props['aria-label'] === 'Test gateway'));
});

test('server verifies the selected tenant on read, save and test and isolates legacy aliases', async () => {
  const { state, actions, save, send } = fixture();
  await save();
  state.config.client_allocations.Example = { allowed_bsps: ['wati'] };
  const initial = await actions.getWhatsappSettings('Example');
  assert.equal(initial.data.workspace_code, target);
  assert.equal(initial.data.workspace_tenant, target);
  assert.equal(initial.data.assigned_bsps[0], provider);
  assert.equal((await actions.getWhatsappSettings('TNT00456')).success, false);
  state.actor.isAdmin = false;
  assert.equal((await actions.getWhatsappSettings(target + '-B0001')).success, false);
  assert.equal((await save()).success, false);
  state.actor.isMaster = true;
  const original = JSON.stringify(state.config);
  assert.equal((await actions.saveWhatsappSettings({
    target_client: target + '-B0001', workspace_tenant: 'TNT00456', default_provider: 'wati'
  })).success, false);
  assert.equal(JSON.stringify(state.config), original);
  assert.equal((await send({ ...testRequest, workspace: { tenant: 'TNT00456', code: target } })).success, false);
  assert.equal(state.calls.length, 0);
  assert.equal((await actions.getWhatsappSettings('Unknown')).success, false);
  state.config.client_allocations.Plant = { allowed_bsps: ['wati'], default_bsp: 'wati' };
  const branch = await actions.getWhatsappSettings(target + '-B0001');
  assert.equal(branch.data.default_provider, 'wati');
  assert.equal(branch.data.apitxt_projects[provider], undefined);
});

test('API TXT campaign receipts accept TXN references and distinguish acceptance from delivery', async () => {
  const { save, send, state } = fixture();
  await save();
  const txn = 'TXN_1735200000000_a1b2';
  state.response = { status: '200', message: 'Success ', request_id: txn };
  const receipt = await send();
  assert.equal(receipt.requestId, txn);
  assert.match(receipt.message, /Accepted by API TXT.*TXN_.*Delivery pending/);
  assert.equal(state.calls.length, 1);
  const valid = state.response;
  for (const [body, detail] of [
    [null, /No JSON receipt/], [{ ...valid, request_id: '' }, /Missing request ID/],
    [{ ...valid, request_id: 'TXN_../test' }, /Unrecognized request ID/],
    [{ ...valid, message: key }, /No success confirmation/],
    [{ ...valid, error: { code: 131049 } }, /131049/],
    [{ ...valid, success: false }, /reported an error/]
  ]) {
    state.response = body;
    const result = await send();
    assert.equal(result.success, false);
    assert.match(result.error, detail);
    assert.ok(!result.error.includes(key));
  }
  assert.equal(state.calls.length, 7);
});

test('provider errors, invalid receipts and transport failure cannot appear as success', async () => {
  const { save, send, state } = fixture();
  await save();
  for (const status of [101, 203, 204, 205, 301, 304, 311, 403]) {
    state.response = { status, message: key };
    const result = await send();
    assert.equal(result.success, false);
    assert.ok(result.error.includes(String(status)));
    assert.equal(result.error.includes(key), false);
  }
  state.response = { status: 200, message: 'success' };
  assert.equal((await send()).success, false);
  state.response = { status: 200, code: 203, message: 'success', request_id: 'WA_wrong' };
  assert.equal((await send()).success, false);
  state.http = 500;
  state.response = { status: 200, message: 'success', request_id: 'WA_wrong' };
  assert.equal((await send()).success, false);
  state.offline = true;
  assert.match((await send()).error, /history before retrying/);
});

test('master must use a template owned by the selected workspace and matching provider', async () => {
  const { state, save, send } = fixture();
  state.actor.isMaster = true;
  await save();
  for (const company of ['Other [' + provider + ']', 'All [' + provider + ']', 'Plant [' + provider + ']', 'Example [wati]', 'Example']) {
    state.template.company = company;
    assert.equal((await send()).success, false);
  }
  assert.equal(state.calls.length, 0);
  state.template.company = target + ' [' + provider + ']';
  assert.equal((await send()).success, true);
});

test('workspace view marks only supported, assigned gateways for wallet lookup',async()=>{
  const {actions,state}=fixture();
  state.actor.isMaster=true;
  const result=await actions.getWhatsappTemplates({workspaceView:true});
  assert.equal(result.success,true);
  assert.deepEqual(Array.from(result.workspaces.find(o=>o.code===target).walletProviders),[provider]);
  assert.deepEqual(Array.from(result.workspaces.find(o=>o.code==='TNT00456').walletProviders),[]);
  assert.doesNotMatch(JSON.stringify(result),/legacy-key|old-token/);
  assert.equal(state.calls.length,0);
});

test('branch-limited Admin cannot check headquarters or see wallet controls outside the assigned office',async()=>{
  const {actions,state,save,send}=fixture();
  await save();
  const branch=target+'-B0001';
  state.actor.role='admin';
  state.actor.roleRow={module_access:{assigned_branch_codes:[branch]}};
  const list=async()=> (await actions.getWhatsappTemplates({workspaceView:true})).workspaces;
  assert.ok((await list()).every(office=>!office.walletProviders.length));
  state.costsView=true;
  const offices=await list();
  assert.deepEqual(Array.from(offices.find(o=>o.code===target).walletProviders),[]);
  assert.deepEqual(Array.from(offices.find(o=>o.code===branch).walletProviders),[provider]);
  const result=await send({provider,workspace:{tenant:target,code:target},mode:'check'});
  assert.match(result.error,/assigned office/);
  assert.equal(state.calls.length,0);
});

test('Campaign Costs gates wallet by role and rechecks the selection on branch change',async()=>{
  for (const role of [undefined,'Admin','manager','tenant_admin']) {
    const {render}=await renderWhatsAppTab('campaign_costs',{role});
    const wallet=()=>render().find(n=>Object.hasOwn(n.props,'allowWallet')).props.allowWallet;
    assert.equal(!!wallet(),!role || role==='Admin');
    render().find(n=>n.type==='branch-picker' && n.props.title==='BRANCH / OFFICE').props.onChange(target+'-B0001');
    assert.equal(!!wallet(),false);
  }
});

test('API TXT setup verifies only the saved account key with one read-only request', async () => {
  const { state, save, send, actions } = fixture();
  const req = { provider, workspace:{tenant:target,code:target}, mode:'check', config:{authkey:'browser-key'} };
  assert.equal((await send(req)).success,false);
  await save();
  await actions.configureWhatsappWebhook({...req,action:'inspect'});
  assert.equal((await send({...req,workspace:{code:'TNT00456',tenant:'TNT00456'}})).success,false);
  assert.equal(state.calls.length,0);
  state.response = {status:'success',message:'OK',data:{balance:1284.5,currency:'INR'}};
  const result = await send(req);
  assert.equal(result.success,true);
  assert.match(result.message,/saved account key.*delivery remain unverified.*No message sent/);
  assert.doesNotMatch(JSON.stringify(result),/1284|INR|test-key-only|balance|wallet/);
  assert.equal(state.calls.length,1);
  const [call] = state.calls;
  assert.equal(call.url,'https://apitxt.com/api/balance');
  assert.equal(call.method,'POST');
  assert.equal(call.headers['Content-Type'],'application/json');
  assert.equal(call.headers.authkey,undefined);
  assert.deepEqual(call.body,{authkey:key});
  assert.equal(call.cache,'no-store');
  assert.equal(call.redirect,'error');
  assert.ok(call.signal);
  assert.equal(state.log,undefined);
});

test('API TXT setup fails safely on ambiguous, malformed or rejected account responses', async () => {
  const { state, save, send } = fixture();
  await save();
  const req = { provider, workspace:{tenant:target,code:target}, mode:'check' };
  const valid = {status:'success',data:{balance:0,currency:'USD'}};
  for (const response of [null,{}, {status:'error',message:key}, {...valid,error:key}, {...valid,success:false},
    {status:'success'}, {status:'success',data:{balance:42,currency:'invalid'}},
    ...[null,false,'',' ','1.2x',Infinity,{},[]].map(balance=>({status:'success',data:{balance,currency:'INR'}}))]) {
    state.response=response;
    const result=await send(req);
    assert.equal(result.success,false);
    assert.doesNotMatch(JSON.stringify(result),/test-key-only|USD|INR/);
  }
  state.response=valid;
  state.http=403;
  assert.match((await send(req)).error,/Auth Key/);
  state.http=200;
  state.offline=true;
  const count=state.calls.length;
  assert.match((await send(req)).error,/connection/);
  assert.equal(state.calls.length,count+1);
  assert.ok(state.calls.every(call=>call.method==='POST' && call.url==='https://apitxt.com/api/balance'));
  assert.equal(state.log,undefined);
});

test('API TXT text requires inbound and duplicate protection', async () => {
  const { state, save, send } = fixture();
  await save();
  const req = {provider,workspace:{tenant:target,code:target},mode:'text',confirmed:true,testPhone:phone,input:{text:'Hi'}};
  assert.match((await send(req)).error, /inbound/);
  state.hook = { id:'h', adapter:'apitxt', enabled:true, account:project };
  state.inbound = { occurred_at:new Date().toISOString() };
  state.blocked = true;
  assert.match((await send(req)).error, /30 seconds/);
  assert.equal(state.calls.length,0);
  state.blocked = false;
  assert.equal((await send(req)).success,true);
  assert.equal(state.calls[0].url,'https://apitxt.com/api/sendWAMessage');
  assert.equal(state.calls[0].body.to,'91'+phone);
  assert.equal(state.log.wa_delivery.workspace,target);
  assert.ok(!JSON.stringify(state.log).includes(key));
});

test('an engagement refusal is recorded against the verified workspace without cross-tenant data', async () => {
  const {state, save, send} = fixture();
  await save();
  state.response = {status:200,error:{code:131049}};
  const result = await send();
  assert.match(result.error,/131049/);
  assert.equal(state.log.wa_delivery.failureCode,'131049');
  assert.equal(state.log.wa_delivery.workspace,target);
  assert.ok(state.log.wa_delivery.failedAt);
  assert.equal(state.calls.length,1);
  assert.ok(!JSON.stringify(state.log).includes(key));
});

test('a second BSP checks its own saved key and ignores browser credentials', async () => {
  const {state,send} = fixture();
  const other = 'TNT00456';
  state.actor.isMaster = true;
  const request = { workspace:{code:other,tenant:other},provider:'wati',mode:'check',
    config:{wati:{endpoint_url:'https://example.org',access_token:'untrusted'}} };
  assert.equal((await send(request)).success,false);
  state.config.client_allocations[other].credentials = { wati:{endpoint_url:'https://example.org',access_token:'saved'} };
  assert.match((await send(request)).message,/locally/);
  assert.equal((await send({...request,mode:'text',confirmed:true,testPhone:phone})).success,false);
  assert.equal(state.calls.length,0);
});

test('centered confirmation has cancel semantics, and no live action is triggered by rendering it', async () => {
  let cursor = 0;
  const values = [];
  const react = {
    default: React,
    useState(initial) {
      const i = cursor++;
      if (!(i in values)) values[i] = initial;
      return [values[i], val => { values[i]=val; }];
    },
    useRef(value) { return react.useState({current:value})[0]; },
    useEffect() {}
  };
  const { useWhatsappDialog } = load('src/components/WhatsappOfficialDialog.jsx',{react});
  const result = useWhatsappDialog().ask('Wallet charges may apply','Send message');
  cursor = 0;
  const {dialog} = useWhatsappDialog();
  const html = renderToStaticMarkup(dialog);
  assert.match(html,/position:fixed;inset:0;margin:auto/);
  assert.match(html,/Cancel/);
  assert.match(html,/Send message/);
  dialog.props.onCancel({preventDefault(){}});
  assert.equal(await result,false);
});

test('test mode controls distinguish local setup from real messages and disable unsupported media', () => {
  const {default:Panel} = load('src/components/WhatsappGatewayTesting.jsx', {
    react:{...React,default:React}, '@/app/actions/whatsapp':{},
    '@/lib/whatsappBspEngine':load('src/lib/whatsappBspEngine.js',{})
  });
  const render = props => renderToStaticMarkup(React.createElement(Panel,{office:{code:target,tenant:target},mode:'check',input:{},...props}));
  assert.match(render({provider:'wati'}),/disabled=""[^>]*>Image/);
  assert.match(render({provider,definition:{auth_type:'ApiTxt'}}),/read-only account check.*does not test WhatsApp delivery/);
  assert.match(render({provider:'wati'}),/configuration locally/);
  assert.match(render({provider,definition:{auth_type:'ApiTxt'},mode:'document'}),/Public HTTPS media URL/);
});

test('existing AiSensy validation stays separate from API TXT', async () => {
  const { state, send } = fixture();
  const request = { provider: 'aisensy', config: {}, testPhone: phone };
  assert.match((await send(request)).error, /AiSensy API Key/);
  request.config.aisensy = { api_key: 'example' };
  assert.equal((await send(request)).success, true);
  assert.equal(state.calls.length, 0);
});
