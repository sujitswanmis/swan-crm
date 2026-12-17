import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve, dirname } from 'node:path';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const require = createRequire(import.meta.url);
const files = new Map();
let workbook;
// Compile JSX in memory. The fixture cannot call a CRM action or download a file.
function fixture(name, dir = process.cwd()) {
  if (name.endsWith('.css')) return {};
  if (name === '@/app/actions/complianceAssets') return {};
  if (name === 'file-saver') return { saveAs: file => { workbook = file; } };
  if (!name.startsWith('.') && !name.startsWith('@/')) return require(name);
  const file = require.resolve(name.startsWith('@/') ? resolve('src', name.slice(2)) : resolve(dir, name));
  if (files.has(file)) return files.get(file);
  const exports = {};
  files.set(file, exports);
  const { outputText, diagnostics } = ts.transpileModule(readFileSync(file, 'utf8'), {
    fileName: 'fixture.jsx', reportDiagnostics: true,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  assert.deepEqual(diagnostics?.map(d => d.messageText), [], file);
  Function('exports', 'require', outputText)(exports, id => fixture(id, dirname(file)));
  return exports;
}
require.extensions['.jsx'] = require.extensions['.js'];
const lib = fixture('@/lib/complianceAssets');
const { applyComplianceAssetsDelta } = fixture('@/utils/complianceAssetsLocalDb');

test('renewal dates and notice periods use calendar days in IST', () => {
  assert.equal(lib.suggestNextExpiryISO('2026-01-31', 'MONTHLY'), '2026-02-28');
  assert.equal(lib.suggestNextExpiryISO('2028-02-29', 'ANNUAL'), '2029-02-28');
  for (const code of ['CUSTOM','ONE_TIME']) assert.equal(lib.suggestNextExpiryISO('2026-12-16', code), '');
  assert.deepEqual(lib.complianceMilestones({ record_kind: 'CONTRACT', expiry_date: '2027-01-10', notice_period_days: 30 }), [['Notice deadline', '2026-12-11']]);
  assert.equal(lib.daysUntilIST('2026-12-24','2026-12-16'), 8);
  assert.equal(lib.resolveAlertTriggerStage('2026-12-24',[7,1],'2026-12-16'), null);
});

test('payment validation keeps every paisa', () => {
  assert.throws(() => lib.invoiceAmounts(100, 120));
  assert.throws(() => lib.invoiceAmounts(100, -1));
  assert.throws(() => lib.invoiceAmounts(100, 1.111));
  assert.equal(lib.invoiceAmounts(100, 99.99).outstanding, 0.01);
  assert.equal(lib.invoiceAmounts(100, 100).outstanding, 0);
});

const account = { id: 'a', provider_name: 'Bharti Airtel', account_name: 'Demo Mobility', billable_id: '101', status: 'ACTIVE' };
const assets = Array.from({ length: 66 }, (_, i) => ({
  id: `sim${i}`, asset_tag: `SIM-${i}`, asset_category: 'Corporate SIM Card', status: 'ASSIGNED', brand_model: 'Airtel',
}));
test('provider aliases, ambiguous accounts, unknown SIMs and billable IDs', () => {
  assert.equal(lib.groupBillingSims(assets,[account]).groups.get('a').length, 66);
  const second = { ...account, id: 'b', billable_id: '102' };
  const restricted = lib.groupBillingSims([{...assets[0], billing_match_id:'b'}, {...assets[1], billing_match_id:null}], [account,second]);
  assert.equal(restricted.groups.get('b').length, 1);
  assert.equal(restricted.unlinked.length, 1);
  const grouped = lib.groupBillingSims([...assets, { ...assets[0], id:'other', custom_fields_json: { 'Billable ID': '102' } }], [account,second]);
  assert.equal(grouped.unlinked.length, 66);
  assert.equal(grouped.groups.get('b').length, 1);
  assert.equal(grouped.groups.get('a').length, 0);
  assert.equal(lib.groupBillingSims([{...assets[0], brand_model: 'Jio'}], [account]).unlinked.length, 1);
});

test('delta retains older records and updates existing logs', () => {
  const rows = Array.from({length: 1205}, (_,i) => ({ id: String(i) }));
  const state = { assets:rows, items:rows, auditLogs:rows, custodyLogs:rows, maintenanceLogs:rows };
  const delta = Object.fromEntries(Object.keys(state).map(key => [key, [{id:'5', status:'COMPLETED'}]]));
  const result = applyComplianceAssetsDelta(state, {delta});
  for (const key of Object.keys(state)) assert.equal(result[key].length, 1205);
  assert.equal(result.maintenanceLogs.find(row => row.id === '5').status, 'COMPLETED');
});

const items = [{ id: 'l', title: 'Example license', record_kind: 'LICENSE', issuing_authority: 'Authority', expiry_date: lib.getISTTodayISO() },
  { id: 'c', title: 'Example contract', record_kind: 'CONTRACT', counterparty_name: 'Vendor' }];
test('master workbook round-trip keeps the two kinds and the authority', async () => {
  const excel = fixture('@/components/ComplianceAssets/ComplianceAssetsExcelExport');
  await excel.exportComplianceAndAssetsExcel({ items });
  const { datasets } = await excel.parseSpreadsheetImportFile({name: 'test.xlsx', arrayBuffer: () => workbook.arrayBuffer()}, 'master');
  assert.equal(datasets.licenses.length, 1);
  assert.equal(datasets.contracts.length, 1);
  assert.equal(datasets.licenses[0].issuing_authority, 'Authority');
});

const props = {
  items, assets, billingAccounts: [account], tenantId: 'example', draftOwner: 'user', canWrite: true, canExport: true,
  monthlyInvoices: [{id: 'i', account_id:'a', invoice_id:'Test', bill_amount:25174.13, outstanding_amount:25174.13,
    status:'OUTSTANDING', due_date:'2026-12-24', cycle_end_date:'2026-12-04'}],
  maintenanceLogs: [{id:'m',asset_id:'sim1',service_type:'REPAIR',status:'COMPLETED'}],
  custodyLogs: [{id:'s',asset_id:'sim1',action_type:'ISSUE'}],
  alertLogs: [{id:'a',delivery_status:'SENT',channel:'IN_APP'}],
};
for (const name of ['ComplianceDashboardTab','ComplianceVaultTab','ContractsRenewalsTab','MonthlyBillingTab',
  'AlertsCalendarTab','AssetsRegisterTab','AssetCustodyTab','MaintenanceLogsTab','ComplianceAssetsModule','AssetCustodyHistoryModal']) {
  test(`renders ${name} with local fixture data`, () => {
    const Component = fixture(`@/components/ComplianceAssets/${name}`).default;
    const html = renderToStaticMarkup(React.createElement(Component, { ...props, asset:assets[1], initialLogs:props.custodyLogs }));
    assert.ok(html.length > 100);
    if (name === 'MonthlyBillingTab') {
      assert.match(html, /66 Linked SIMs/);
      assert.match(html, /Outstanding ₹25,174.13/);
    }
    if (name === 'ComplianceDashboardTab') {
      const empty = renderToStaticMarkup(React.createElement(Component, {}));
      assert.doesNotMatch(empty, />100%<\//);
    }
  });
}

// Exercise the actual server actions with an in-memory query builder, without CRM credentials.
function syncFixture(failingColumn, code = '42703') {
  const rows = {
    company_assets: assets, asset_custody_logs: props.custodyLogs, asset_maintenance_logs: props.maintenanceLogs,
    compliance_billing_accounts: [account], compliance_monthly_invoices: props.monthlyInvoices,
  };
  const db = {
    from(table) {
      let filter;
      return {
        select() { return this; }, eq() { return this; }, order() { return this; },
        gte(column) { filter = `${table}.${column}`; return this; },
        range(start, end) {
          if (filter && filter === failingColumn) {
            const message = code === 'PGRST204'
              ? `Could not find the '${filter.split('.')[1]}' column of '${table}' in the schema cache`
              : `column ${filter} does not exist`;
            return { error: { code, message } };
          }
          return { data: (rows[table] || []).slice(start, end + 1) };
        },
      };
    },
  };
  const imports = {
    '@/lib/serverAuthGuard': {
      DEFAULT_SWAN_TENANT_ID: 'example',
      getOptionalAuthenticatedUser: async () => ({
        adminClient: db, user: { id: 'viewer' }, roleRow: {}, tenantId: 'example', isAdmin: true,
      }),
    },
    '@/lib/complianceAssets': lib,
    '@/utils/branchAccess': { getUserBranchAccess: () => ({ isAllBranches: true }) },
  };
  const actions = {};
  const { outputText } = ts.transpileModule(readFileSync('src/app/actions/complianceAssets.js', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  Function('exports', 'require', outputText)(actions, id => imports[id] || {});
  return actions;
}

const cursor = { since: '2026-12-16T10:00:00+05:30', viewerId: 'viewer' };
for (const [column, code] of [
  ['asset_custody_logs.recorded_at', '42703'],
  ['asset_maintenance_logs.updated_at', '42703'],
  ['asset_custody_logs.recorded_at', 'PGRST204'],
]) {
  test(`legacy ${column} (${code}) requests a full sync and restores billing and both logs`, async () => {
    const actions = syncFixture(column, code);
    const delta = await actions.getComplianceAssetsDelta(cursor);
    assert.equal(delta.requiresFullSync, true, delta.error);
    const workspace = await actions.getComplianceAssetsWorkspace();
    assert.equal(workspace.success, true, workspace.error);
    assert.equal(workspace.monthlyInvoices[0].outstanding_amount, 25174.13);
    assert.equal(workspace.custodyLogs[0].id, 's');
    assert.equal(workspace.maintenanceLogs[0].id, 'm');
  });
}
test('upgraded logs retain delta sync and unrelated failures remain visible', async () => {
  const current = await syncFixture().getComplianceAssetsDelta(cursor);
  assert.equal(current.success, true, current.error);
  assert.equal(current.monthlyInvoices[0].invoice_id, 'Test');
  for (const [column, code] of [['company_assets.updated_at', '42703'], ['asset_custody_logs.recorded_at', '42501']]) {
    const result = await syncFixture(column, code).getComplianceAssetsDelta(cursor);
    assert.equal(result.success, false);
    assert.ok(!result.requiresFullSync);
    assert.ok(result.error.includes(column));
  }
});

// Synthetic profiles only. All writes, links and notifications stay inside the fixture.
const ownerId = '11111111-1111-4111-8111-111111111111';
const assetId = '22222222-2222-4222-8222-222222222222';
const employee = { tenant_id: 'example', user_id: ownerId, emp_id: '00777', emp_code: '00683', emp_name: 'Demo - 00777' };
const issued = { ...assets[0], id: assetId, tenant_id: 'example', assigned_user_id: ownerId,
  assigned_emp_code: '00683', assigned_emp_name: 'Demo - 00777', is_archived: false };
function identityFixture() {
  const tables = {
    company_assets: [{ ...issued }], user_roles: [{ ...employee }],
    asset_custody_logs: [{ id: 'log', tenant_id: 'example', asset_id: assetId, emp_code: '00683', emp_user_id: ownerId }],
  };
  const db = {
    from(table) {
      let rows = tables[table] || [];
      let patch;
      const result = () => {
        if (patch) for (const row of rows) Object.assign(row, patch);
        return rows.map(row => ({ ...row }));
      };
      return {
        select() { return this; }, order() { return this; }, limit() { return this; },
        eq(key, value) { rows = rows.filter(r => r[key] === value); return this; },
        in(key, values) { rows = rows.filter(r => values.includes(r[key])); return this; },
        gte() { rows = []; return this; },
        range(start, end) { return { data: result().slice(start, end + 1) }; },
        maybeSingle() { return { data: result()[0] }; }, single() { return this.maybeSingle(); },
        update(values) { patch = values; return this; }, insert() { return { data: [] }; },
        then(resolveResult) { resolveResult({ data: result() }); },
      };
    },
  };
  const guard = {
    UUID_RE: /^[0-9a-f-]{36}$/, DEFAULT_SWAN_TENANT_ID: 'example', INACTIVE_STATUSES: new Set(['inactive']),
    resolveUserTenantId: user => user.tenant_id,
    getOptionalAuthenticatedUser: async () => ({ adminClient: db, user: { id: ownerId },
      roleRow: tables.user_roles[0], tenantId: 'example', isAdmin: true }),
  };
  const deps = {
    '@/lib/serverAuthGuard': guard, '@/lib/complianceAssets': lib,
    '@/utils/branchAccess': { getUserBranchAccess: () => ({ isAllBranches: true }) },
    '@/utils/permissionUtils': { getSubItemPermissions: () => ({ view: true, edit: true }) },
    '@/lib/complianceHandoverToken': { createHandoverSignToken: data => ({ token: data.empCode }) },
    'next/server': { NextResponse: { json: value => value } },
  };
  const compile = file => {
    const exports = {};
    const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    });
    Function('exports', 'require', outputText)(exports, key => deps[key] || {});
    return exports;
  };
  return { tables, actions: compile('src/app/actions/complianceAssets.js'),
    bundle: compile('src/app/api/compliance-assets/handover-bundle/route.js').POST };
}

test('current holdings, receipt and Excel use the linked employee ID without rewriting issue history', async () => {
  const { tables, actions } = identityFixture();
  const snapshot = await actions.getComplianceAssetsWorkspace();
  assert.equal(snapshot.success, true, snapshot.error);
  assert.equal(snapshot.employees[0].emp_code, '00777');
  assert.equal(snapshot.myAssets[0].assigned_emp_code, '00777');
  assert.equal(snapshot.assets[0].assigned_user_id, ownerId);
  assert.equal(snapshot.custodyLogs[0].emp_code, '00683');
  assert.equal(tables.company_assets[0].assigned_emp_code, '00683');
  const custody = fixture('@/components/ComplianceAssets/AssetCustodyTab').default;
  const modal = fixture('@/components/ComplianceAssets/AssetHandoverModal').default;
  const html = renderToStaticMarkup(React.createElement(custody, { assets: snapshot.assets }));
  assert.match(html, /Demo - 00777/);
  assert.doesNotMatch(html, /00683|Name ID:/);
  const receipt = renderToStaticMarkup(React.createElement(modal, { asset: snapshot.assets[0] }));
  assert.match(receipt, /00777/);
  assert.doesNotMatch(receipt, /00683/);
  const excel = fixture('@/components/ComplianceAssets/ComplianceAssetsExcelExport');
  await excel.exportCompanyAssetsExcel({ assets: snapshot.assets });
  const book = new (require('exceljs').Workbook)();
  await book.xlsx.load(await workbook.arrayBuffer());
  assert.ok(book.worksheets[0].getRow(2).values.includes('00777'));
});

test('a profile-only update refreshes cached assets by user ID, including when a code is reused', async () => {
  const { tables, actions } = identityFixture();
  const snapshot = await actions.getComplianceAssetsWorkspace();
  tables.user_roles[0].emp_id = '00888';
  // The profile's name still contains the previous ID.
  const delta = await actions.getComplianceAssetsDelta({ ...cursor, viewerId: ownerId });
  assert.equal(delta.success, true, delta.error);
  assert.equal(delta.delta.assets.length, 0);
  snapshot.assets.push({ ...issued, id: 'another', assigned_user_id: 'different', assigned_emp_code: '00888' });
  const merged = applyComplianceAssetsDelta(snapshot, delta);
  assert.deepEqual(merged.myAssets.map(a => a.assigned_emp_code), ['00888']);
  assert.equal(merged.myAssets[0].assigned_emp_name, 'Demo');
  assert.equal(merged.custodyLogs[0].emp_code, '00683');
  assert.equal(snapshot.assets[0].assigned_emp_code, '00777');
  const custody = fixture('@/components/ComplianceAssets/AssetCustodyTab').default;
  assert.match(renderToStaticMarkup(React.createElement(custody, { assets: merged.assets })), /2 Employees/);
  tables.user_roles[0].emp_id = ' ';
  assert.equal((await actions.getComplianceAssetsWorkspace()).assets[0].assigned_emp_code, '00683');
});

test('both signing paths override stale caller codes and preserve a returned holder', async () => {
  const { actions, bundle } = identityFixture();
  const input = { assetIds: [assetId], empCode: '00683', includeSignatures: false };
  const link = await actions.createPublicHandoverSignLink(input);
  assert.equal(link.token, '00777', link.error);
  const result = await bundle({ json: async () => input });
  assert.equal(result.tempLink?.token, '00777', result.error);
  assert.equal(result.holder.empCode, '00777');
  const returned = await bundle({ json: async () => ({ ...input, receiptMode: 'return', empCode: '00999' }) });
  assert.equal(returned.tempLink.token, '00999');
});

test('single and bulk issue and return use current employee code even with legacy input', async () => {
  const { tables, actions } = identityFixture();
  const input = { assetId, assetIds: [assetId], empUserId: ownerId, empCode: '00683', empName: 'Demo' };
  const first = await actions.recordAssetCustodyAction({ ...input, actionType: 'RETURN' });
  assert.equal(first.previousHolder?.empCode, '00777', first.error);
  const issue = await actions.recordAssetCustodyAction({ ...input, actionType: 'ISSUE' });
  assert.equal(issue.asset?.assigned_emp_code, '00777', issue.error);
  tables.company_assets[0].assigned_emp_code = '00683';
  const release = await actions.returnMultipleAssets(input);
  assert.equal(release.previousHolder?.empCode, '00777', release.error);
  const bulk = await actions.issueMultipleAssets(input);
  assert.equal(bulk.success, true, bulk.error);
  assert.equal(tables.company_assets[0].assigned_emp_code, '00777');
  assert.equal(tables.company_assets[0].assigned_user_id, ownerId);
});

test('legacy and current Excel codes both resolve to the same tenant account', async () => {
  const { tables, actions } = identityFixture();
  for (const emp_code of ['00683', '00777']) {
    const result = await actions.importAssetCustodyBulk({ rows: [
      { asset_tag: issued.asset_tag, emp_code, action_type: 'ISSUE' },
    ] });
    assert.equal(result.importedCount, 1, result.error);
    assert.equal(tables.company_assets[0].assigned_user_id, ownerId);
    assert.equal(tables.company_assets[0].assigned_emp_code, '00777');
  }
});

test('a foreign tenant profile cannot relabel or receive an asset', async () => {
  const { tables, actions } = identityFixture();
  tables.user_roles[0].tenant_id = 'elsewhere';
  const view = await actions.getComplianceAssetsWorkspace();
  assert.equal(view.assets[0].assigned_emp_code, issued.assigned_emp_code);
  assert.equal(view.employees.length, 0);
  const result = await actions.issueMultipleAssets({ assetIds: [assetId], empUserId: ownerId, empName: 'Demo' });
  assert.equal(result.success, false);
  assert.deepEqual(tables.company_assets[0], issued);
});
