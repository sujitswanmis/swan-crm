import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createTable, getCoreRowModel, getFilteredRowModel, getPaginationRowModel } from '@tanstack/react-table';
import { readTableView, writeTableView } from '../src/utils/tableViewPreferences.js';
import { getMobileLeadPage, createLeadRowReader, readLeadCacheInPages } from '../src/utils/leadPerformance.js';
import * as normalization from '../src/utils/dataSanitizer.js';

const require = createRequire(import.meta.url);
const parser = require('@babel/parser');
const swc = require('next/dist/build/swc');
await swc.loadBindings();
const source = fs.readFileSync(new URL('../src/components/common/MobileTableView.jsx', import.meta.url), 'utf8');
const compiled = swc.transformSync(source, { filename: 'MobileTableView.jsx',
  jsc: { parser: { syntax: 'ecmascript', jsx: true }, target: 'es2022', transform: { react: { runtime: 'classic' } } },
  module: { type: 'commonjs' } }).code;

function storage() {
  const entries = new Map();
  return { getItem: key => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, value) };
}

function harness(mobile = true, localStorage = storage()) {
  const state = [];
  let cursor = 0;
  const hooks = { ...React,
    useState(initial) {
      const index = cursor++;
      if (!(index in state)) state[index] = typeof initial === 'function' ? initial() : initial;
      return [state[index], value => { state[index] = typeof value === 'function' ? value(state[index]) : value; }];
    }, useSyncExternalStore: (_subscribe, snapshot) => snapshot() };
  const exports = {};
  vm.runInNewContext(compiled, { exports, Event: class Event {}, window: { localStorage, dispatchEvent() {} },
    require: name => name === 'react' ? hooks : name.includes('ErrorBoundary') ? ({ children }) => children
      : name === 'lucide-react' ? require(name)
      : name.includes('leadPerformance') ? { isMobileLeadDevice: () => mobile }
      : name.endsWith('.module.css') ? { mobileCards: 'mobile-cards', cardHeader: 'card-header' }
      : { readTableView, writeTableView } });
  return { ...exports, render(props) { cursor = 0; return exports.default(props); } };
}

function fixture(count, onClick = () => {}) {
  return React.createElement('table', { 'data-column-resize-managed': true },
    React.createElement('thead', null, React.createElement('tr', null,
      React.createElement('th', null, 'Name'), React.createElement('th', null, 'Action'))),
    React.createElement('tbody', null, Array.from({ length: count }, (_, id) =>
      React.createElement('tr', { key: id, onClick }, React.createElement('td', null, `Synthetic ${id}`),
        React.createElement('td', null, React.createElement('button', { onClick }, 'Open'))))));
}

function nodes(tree, type) {
  if (Array.isArray(tree)) return tree.flatMap(child => nodes(child, type));
  if (!React.isValidElement(tree)) return [];
  if (typeof tree.type === 'function' && ['TableViewToggle', 'TileFields'].includes(tree.type.name)) return nodes(tree.type(tree.props), type);
  return [...(tree.type === type ? [tree] : []), ...React.Children.toArray(tree.props.children).flatMap(child => nodes(child, type))];
}

test('mobile defaults to tiles, bounds mounted records, and keeps original action handlers', () => {
  const view = harness();
  const action = () => {};
  const table = fixture(120, action);
  const tree = view.render({ id: 'attendance-history', children: table });
  assert.equal(nodes(tree, 'article').length, 25);
  assert.equal(nodes(tree, 'table').length, 0, 'no hidden duplicate table DOM');
  assert.equal(nodes(tree, 'article')[0].props.onClick, action);
  assert.equal(nodes(tree, 'button').find(button => button.props.children === 'Open').props.onClick, action);
  const html = renderToStaticMarkup(tree);
  assert.ok(html.includes('Name') && html.includes('Synthetic 0'));
  assert.ok(!html.includes('Synthetic 25'));
  nodes(tree, 'button').find(button => button.props.children === 'Next tiles').props.onClick();
  const next = renderToStaticMarkup(view.render({ id: 'attendance-history', children: table }));
  assert.ok(next.includes('Synthetic 25') && !next.includes('Synthetic 0'));
});

test('desktop and mobile show the icon toggle and Table keeps original resizing/controls', () => {
  const table = fixture(3);
  for (const mobile of [false, true]) {
    const view = harness(mobile);
    const first = view.render({ id: 'users', children: table });
    const buttons = nodes(first, 'button').filter(button => ['Table View', 'Tiles View'].includes(button.props.title));
    assert.equal(buttons.length, 2);
    assert.equal(buttons[0].props['aria-pressed'], !mobile);
    assert.equal(buttons[1].props['aria-pressed'], mobile);
    const html = renderToStaticMarkup(first);
    assert.equal((html.match(/<svg/g) || []).length, 2);
    buttons[0].props.onClick();
    const changed = view.render({ id: 'users', children: table });
    assert.equal(nodes(changed, 'table')[0].props, table.props);
    assert.equal(nodes(changed, 'article').length, 0);
    assert.equal(table.props['data-column-resize-managed'], true);
  }
});

test('desktop Tiles works, preserves record actions, and restores its saved choice on remount', () => {
  const saved = storage();
  const action = () => {};
  const table = fixture(120, action);
  const view = harness(false, saved);
  const first = view.render({ id: 'users', children: table });
  nodes(first, 'button').find(button => button.props.title === 'Tiles View').props.onClick();
  const changed = view.render({ id: 'users', children: table });
  assert.equal(nodes(changed, 'article').length, 25);
  assert.equal(nodes(changed, 'table').length, 0);
  assert.equal(nodes(changed, 'article')[0].props.onClick, action);
  assert.equal(nodes(changed, 'button').find(button => button.props.children === 'Open').props.onClick, action);
  assert.equal(nodes(harness(false, saved).render({ id: 'users', children: table }), 'article').length, 25);
  assert.equal(nodes(harness(false, saved).render({ id: 'other-users', children: table }), 'table').length, 1);
  assert.equal(readTableView('users', true, saved), 'tiles', 'desktop choice does not overwrite the mobile default');
});

test('compact tiles show six summary fields and lazily expand the rest without losing controls', () => {
  const selectAll = () => {}, selectRow = () => {}, filter = () => {}, edit = () => {};
  const keys = ['id', 'created_at', 'source', 'entry_by', 'status', 'phone', 'company', 'notes', 'city'];
  const table = React.createElement('table', null,
    React.createElement('thead', null, React.createElement('tr', null,
      React.createElement('th', null, React.createElement('input', { type: 'checkbox', onChange: selectAll })),
      React.createElement('th', null, 'Actions'),
      ...keys.map(key => React.createElement('th', { key },
        React.createElement('span', null, key), React.createElement('button', { onClick: filter, title: `Filter ${key}` }, 'Filter'),
        React.createElement('div', { style: { cursor: 'col-resize' }, 'data-column-resize-handle': true }))))),
    React.createElement('tbody', null, React.createElement('tr', { key: 'lead-1' },
      React.createElement('td', null, React.createElement('input', { type: 'checkbox', onChange: selectRow })),
      React.createElement('td', null, React.createElement('button', { onClick: edit }, 'Edit')),
      ...keys.map(key => React.createElement('td', { key }, `value-${key}`)))));
  const view = harness();
  const props = { id: 'compact', children: table, summaryKeys: ['company', 'id', 'phone', 'status', 'source', 'city'] };
  let tree = view.render(props);
  const card = nodes(tree, 'article')[0];
  assert.equal(nodes(card, 'div').filter(node => 'data-tile-field' in node.props).length, 6);
  assert.ok(renderToStaticMarkup(card).includes('value-company'));
  assert.ok(!renderToStaticMarkup(card).includes('value-notes'));
  assert.equal(nodes(card, 'input').length, 1, 'select-all checkbox does not repeat in each tile');
  assert.equal(nodes(card, 'input')[0].props.onChange, selectRow);
  assert.equal(nodes(card, 'button').find(button => button.props.children === 'Edit').props.onClick, edit);
  assert.ok(!nodes(card, 'button').some(button => button.props.title?.startsWith('Filter')));
  assert.equal(nodes(tree, 'input').find(node => node.props.onChange === selectAll).props.onChange, selectAll);
  assert.equal(nodes(tree, 'button').find(node => node.props.title === 'Filter company').props.onClick, filter);
  assert.ok(!renderToStaticMarkup(tree).includes('data-column-resize-handle'));
  const expand = nodes(card, 'button').find(button => button.props['aria-expanded'] === false);
  expand.props.onClick({ stopPropagation() {} });
  tree = view.render(props);
  const expanded = nodes(tree, 'article')[0];
  assert.equal(nodes(expanded, 'div').filter(node => 'data-tile-field' in node.props).length, 9);
  assert.ok(renderToStaticMarkup(expanded).includes('value-notes'));
  nodes(expanded, 'button').find(button => button.props['aria-expanded'] === true).props.onClick({ stopPropagation() {} });
  assert.ok(!renderToStaticMarkup(nodes(view.render(props), 'article')[0]).includes('value-notes'));
});

test('a toolbar-controlled view hides the duplicate toggle and follows both modes', () => {
  const view = harness(false);
  const children = fixture(1);
  const tiles = view.render({ id: 'report', children, view: 'tiles', hideToggle: true });
  assert.equal(nodes(tiles, 'article').length, 1);
  assert.equal(nodes(tiles, 'div').filter(node => node.props['aria-label'] === 'Data view').length, 0);
  const table = view.render({ id: 'report', children, view: 'table', hideToggle: true });
  assert.equal(nodes(table, 'table')[0].props, children.props);
  assert.equal(nodes(table, 'article').length, 0);
});

test('approved mobile Tiles promote the name and status and preserve other fields and controls', () => {
  const labelCells = ['Code', 'Date', 'Location', 'Phone', 'Department', 'Manager', 'Name', 'Status', 'Actions'];
  const values = ['E-107', '04/12/2026', 'Office', '555-0100', 'Operations', 'Manager', 'Sample Employee', 'Active'];
  let rowClicks = 0;
  let actionClicks = 0;
  const onRow = () => { rowClicks += 1; };
  const onAction = () => { actionClicks += 1; };
  const table = React.createElement('table', null,
    React.createElement('thead', null, React.createElement('tr', null,
      labelCells.map(label => React.createElement('th', { key: label }, label)))),
    React.createElement('tbody', null, React.createElement('tr', { key: 'employee', onClick: onRow },
      ...values.map((value, index) => React.createElement('td', { key: labelCells[index] }, value)),
      React.createElement('td', null, React.createElement('button', { onClick: onAction }, 'Edit')))));
  const props = { id: 'UserManagement/tabs/UserManageTab-1', children: table, view: 'tiles', hideToggle: true };
  const mobile = harness();
  const view = mobile.render(props);
  const card = nodes(view, 'article')[0];
  const header = nodes(card, 'header')[0];
  assert.ok(renderToStaticMarkup(header).includes('Sample Employee'));
  assert.ok(renderToStaticMarkup(header).includes('Active'));
  assert.equal(nodes(card, 'div').filter(node => 'data-tile-field' in node.props).length, 6);
  assert.equal((renderToStaticMarkup(card).match(/Sample Employee/g) || []).length, 1);
  card.props.onClick();
  nodes(card, 'button').find(button => button.props.children === 'Edit').props.onClick();
  let propagationStopped = false;
  nodes(card, 'button').find(button => button.props['aria-expanded'] === false).props.onClick({
    stopPropagation() { propagationStopped = true; },
  });
  const expanded = nodes(mobile.render(props), 'article')[0];
  assert.equal(nodes(expanded, 'div').filter(node => 'data-tile-field' in node.props).length, values.length);
  assert.ok(renderToStaticMarkup(expanded).includes('Operations'));
  assert.equal(actionClicks, 1);
  assert.equal(rowClicks, 1);
  assert.equal(propagationStopped, true);

  assert.equal(nodes(harness(false).render(props), 'header').length, 0);
  assert.equal(nodes(mobile.render({ ...props, id: 'lead-data' }), 'header').length, 0);
  const tableView = mobile.render({ ...props, view: 'table' });
  assert.equal(nodes(tableView, 'table')[0].props, table.props);
  assert.equal(nodes(tableView, 'article').length, 0);
});

test('preferences are independent by table/device and blocked storage still permits switching', () => {
  const saved = storage();
  writeTableView('users', true, 'table', saved);
  assert.equal(readTableView('users', true, saved), 'table');
  assert.equal(readTableView('users', false, saved), 'table');
  assert.equal(readTableView('leads', true, saved), 'tiles');
  writeTableView('users', false, 'tiles', saved);
  assert.equal(readTableView('users', true, saved), 'table');
  const blocked = { getItem() { throw new Error('Blocked'); }, setItem() { throw new Error('Quota'); } };
  const view = harness(true, blocked);
  const tree = view.render({ id: 'users', children: fixture(1) });
  nodes(tree, 'button').find(button => button.props.title === 'Table View').props.onClick();
  assert.equal(nodes(view.render({ id: 'users', children: fixture(1) }), 'table').length, 1);
});

test('fragments, empty states, nested tables, and Markdown table nodes keep the correct cells', () => {
  const view = harness();
  const nested = fixture(1);
  const table = React.createElement('table', null, React.createElement('tbody', null,
    React.createElement(React.Fragment, null, React.createElement('tr', null,
      React.createElement('td', { colSpan: 2 }, nested)))));
  const tiles = view.getTileRows(table);
  assert.equal(tiles.length, 1, 'nested table rows are not duplicated as parent tiles');
  assert.equal(tiles[0].cells[0].props.children, nested);
  const Tag = props => React.createElement(props.node.tagName, null, props.children);
  const markdown = React.createElement('table', null, React.createElement(Tag, { node: { tagName: 'tbody' } },
    React.createElement(Tag, { node: { tagName: 'tr' } }, React.createElement(Tag, { node: { tagName: 'td' } }, 'Content'))));
  assert.equal(view.getTileRows(markdown)[0].cells[0].props.children, 'Content');
  const custom = () => null;
  assert.equal(view.getTileRows(React.createElement('table', null, React.createElement('tbody', null, React.createElement(custom)))), null);
});

const leadSource = fs.readFileSync(new URL('../src/components/LeadTable.jsx', import.meta.url), 'utf8');
const leadAst = parser.parse(leadSource, { sourceType: 'module', plugins: ['jsx'] });
const leadBody = leadAst.program.body.find(node => node.type === 'ExportDefaultDeclaration').declaration.body.body;
const declaration = name => leadBody.flatMap(node => node.declarations || []).find(node => node.id.name === name);
function leadHelper(name) {
  const init = leadAst.program.body.flatMap(node => node.declarations || []).find(node => node.id?.name === name).init;
  return vm.runInNewContext(leadSource.slice(init.start, init.end));
}
const context = { ...normalization, LEGACY_S07_STATUS_REGEX: leadHelper('LEGACY_S07_STATUS_REGEX'),
  isPhoneColumn: leadHelper('isPhoneColumn'), filterNormalizedSetMap: new WeakMap(), teamMembers: [{ user_id: 'agent', emp_name: 'Test Agent' }],
  workSessionMapRef: { current: new Map() },
  fieldAssignMapRef: { current: new Map() },
  teamMembersRef: { current: [{ user_id: 'agent', emp_name: 'Test Agent' }] },
  teamMemberMapRef: { current: new Map([['agent', 'Test Agent']]) } };
const setNode = leadAst.program.body.find(node => node.type === 'FunctionDeclaration' && node.id.name === 'getNormalizedFilterSet');
context.getNormalizedFilterSet = vm.runInNewContext(`(${leadSource.slice(setNode.start, setNode.end)})`, context);
for (const name of ['customGlobalFilterFn', 'multiSelectFilter']) {
  const init = declaration(name).init;
  const node = init.type === 'CallExpression' ? init.arguments[0] : init;
  context[name] = vm.runInNewContext(`(${leadSource.slice(node.start, node.end)})`, context);
}
const mobileFilterNode = declaration('mobileFilteredData').init.arguments[0];
const filterRows = vm.runInNewContext(`(${leadSource.slice(mobileFilterNode.start, mobileFilterNode.end)})`, context);

test('mobile filters match the real desktop table for search, phones, status, assignment and locations', () => {
  // TanStack detects functions with instanceof Function; wrap VM functions in
  // this realm so the real desktop engine does not silently ignore them.
  const columns = ['id', 'name', 'status', 'assigned_to', 'state_name'].map(accessorKey => ({ accessorKey,
    filterFn: (...args) => context.multiSelectFilter(...args) }));
  const data = [
    { id: 1, name: 'Alpha', status: 'New', state_name: 'Delhi', assigned_to: 'agent', _searchText: 'alpha test agent', _searchDigits: '919876543210' },
    { id: 2, name: 'Beta', status: '2; Contact', state_name: 'Gujarat', assigned_to: null, _searchText: 'beta contact', _searchDigits: '918888777766' }
  ];
  for (const scenario of [
    { query: '', filters: [] }, { query: '9876-5432', filters: [] }, { query: 'alpha', filters: [] },
    { query: '', filters: [{ id: 'status', value: '1;' }] },
    { query: '', filters: [{ id: 'assigned_to', value: ['Test Agent'] }] },
    { query: '', filters: [{ id: 'state_name', value: ['Delhi'] }] },
    { query: 'missing', filters: [] }, { query: 'beta', filters: [{ id: 'status', value: '2;' }] }
  ]) {
    Object.assign(context, { leadProfile: { mobile: true }, stageFilteredData: data, finalColumns: columns,
      readLeadRow: createLeadRowReader(columns), globalFilter: scenario.query, columnFilters: scenario.filters });
    const actual = Array.from(filterRows(), row => row.id);
    const desktop = createTable({ data, columns, state: { globalFilter: scenario.query, columnFilters: scenario.filters },
      onStateChange() {}, renderFallbackValue: null, globalFilterFn: (...args) => context.customGlobalFilterFn(...args),
      getCoreRowModel: getCoreRowModel(), getFilteredRowModel: getFilteredRowModel() });
    assert.deepEqual(actual, desktop.getFilteredRowModel().rows.map(row => row.original.id), JSON.stringify(scenario));
  }
});

test('45,000 mobile leads create only current-page TanStack rows, with accurate full counts', () => {
  const data = Array.from({ length: 45000 }, (_, id) => ({ id }));
  const page = getMobileLeadPage(data, { pageIndex: 2, pageSize: 15 });
  // Evaluate the real component's data/pagination configuration so a future
  // accidental return to passing the full list fails this memory regression.
  const componentOptions = declaration('table').init.arguments[0];
  const keys = ['data', 'manualFiltering', 'manualPagination', 'rowCount', 'getRowId', 'state', 'onPaginationChange'];
  const optionText = componentOptions.properties.filter(property => keys.includes(property.key.name))
    .map(property => leadSource.slice(property.start, property.end)).join(',');
  let nextPagination;
  const options = vm.runInNewContext(`({${optionText}})`, {
    leadProfile: { mobile: true }, mobilePage: page, stageFilteredData: data, mobileFilteredData: data,
    pagination: page.pagination, sorting: [], globalFilter: '', columnFilters: [], columnVisibility: {}, columnOrder: [], columnSizing: {},
    setPagination: updater => { nextPagination = updater(page.pagination); }
  });
  const table = createTable({ ...options, columns: [{ accessorKey: 'id' }],
    onStateChange() {}, renderFallbackValue: null,
    getCoreRowModel: getCoreRowModel(), getPaginationRowModel: getPaginationRowModel() });
  assert.equal(table.getCoreRowModel().rows.length, 15);
  assert.equal(table.getRowModel().rows[0].original.id, 30);
  assert.equal(table.getPageCount(), 3000);
  assert.equal(table.getCanNextPage(), true);
  table.nextPage();
  assert.equal(nextPagination.pageIndex, 3);
  assert.equal(getMobileLeadPage(data, { pageIndex: 0, pageSize: 100000 }).rows.length, 100);
  assert.equal(getMobileLeadPage([], { pageIndex: 500, pageSize: 100000 }).pagination.pageIndex, 0);
});

test('mobile IndexedDB pages preserve all scoped rows, yield between pages, and reject incomplete reads', async () => {
  const data = Array.from({ length: 1201 }, (_, id) => ({ id: id + 1, __cacheScope: id % 2 ? 'other' : 'user', __cacheGeneration: 'g1' }));
  let largestRequest = 0, yields = 0, preview;
  const db = { transaction() { return { objectStore() { return { getAll(range, count) {
    largestRequest = Math.max(largestRequest, count);
    const request = {};
    queueMicrotask(() => { request.result = data.filter(row => !range || row.id > range.after).slice(0, count); request.onsuccess(); });
    return request;
  } }; } }; } };
  const rows = await readLeadCacheInPages(db, 'leads', { scope: 'user', generation: 'g1',
    keyRange: { lowerBound: after => ({ after }) }, onPreview: value => { preview = value; },
    yieldTask: async () => { yields++; } });
  assert.equal(rows.length, 601);
  assert.equal(largestRequest, 250);
  assert.equal(yields, 4);
  assert.equal(preview.length, 100);
  assert.ok(rows.every(row => row.__cacheScope === 'user'));
  await assert.rejects(readLeadCacheInPages({ transaction() { throw new Error('Unavailable'); } }, 'leads',
    { scope: 'user', generation: 'g1', keyRange: {} }), /Unavailable/);
});

const componentsRoot = fileURLToPath(new URL('../src/components/', import.meta.url));

// Validate the forwarding chain before counting a table inside a reusable component.
// A scroll container, a resize handle or a component's name alone is insufficient.
const forwardingTables = {
  MasterDataTable: ['MasterAdmin/MasterDataTable.jsx', /tiles\s*\?\s*<MobileTableView id=\{id\}[^>]*>\{grid\}/],
  SaasDataTable: ['SaaS/SuperAdminSaasPanel.jsx', /<MasterDataTable id=\{'SaaS\/' \+ id\}[^>]*\{\.\.\.options\}>\s*\{children\}/],
  PartyTable: ['Party/PartyMasterDashboard.jsx', /<MobileTableView id=\{id\}[^>]*>\s*\{children\(grid\)\}/],
  PartyDashboardTable: ['Party/PartyMasterDashboard.jsx', /<PartyTable id=\{id\}[^>]*>\s*\{grid => children\(grid, mapRows\)\}/],
  LeadWorkspaceTable: ['LeadDashboard.jsx', /<MobileTableView id=\{id\}[^>]*>\s*\{children\(grid, mapRows\)\}/],
  PublicUsersGrid: ['PublicUserManagement.jsx', /<MasterDataTable id="PublicUserManagement-1"[^>]*>\s*\{children\}/]
};

function mobileBoundary(element, wrappers, viewProps = new Set()) {
  const name = element.name.name;
  const attrs = element.attributes;
  const hasId = attrs.some(attr => ['id', 'tableId'].includes(attr.name?.name) && attr.value);
  if (name === 'MobileTableView') {
    return hasId || attrs.some(attr => attr.type === 'JSXSpreadAttribute' &&
      attr.argument.property?.name === 'props' && viewProps.has(attr.argument.object?.name));
  }
  if (!wrappers.has(name)) return false;
  if (name === 'PublicUsersGrid') return true;
  if (!hasId || attrs.some(attr => attr.type === 'JSXSpreadAttribute')) return false;
  const enabled = key => {
    const prop = attrs.find(attr => attr.name?.name === key);
    return !prop || !prop.value || prop.value.expression?.value === true;
  };
  if (name === 'SaasDataTable' && !enabled('paginate')) return false;
  return enabled('tiles');
}

test('table-only and printable paths do not inherit mobile coverage from the wrapper', () => {
  const check = jsx => mobileBoundary(parser.parseExpression(jsx, { plugins: ['jsx'] }).openingElement,
    new Set(['MasterDataTable', 'SaasDataTable']), new Set(['layout']));
  assert.ok(check('<SaasDataTable id="orders" />'));
  assert.ok(!check('<SaasDataTable id="invoice" paginate={false} />'));
  assert.ok(!check('<MasterDataTable id="orders" tiles={false} />'));
  assert.ok(!check('<MasterDataTable id="orders" tiles={allowTiles} />'));
  assert.ok(!check('<MobileTableView />'));
  assert.ok(check('<MobileTableView {...layout.props} />'));
  assert.ok(!check('<MobileTableView {...other.props} />'));
});

// Only these wide reports and editors use a dedicated scroll surface instead of
// tiles. Identify the content AND check the immediate viewport at each use.
const wideTables = {
  'AiAdmin/AiAdminModule.jsx': /Input Tokens/,
  'AiCallCenter/AiCallCenterModule.jsx': /width: (?:csvTableWidth|tableWidth)\b/,
  'ClientRegistration.jsx': /Duplication Status/,
  'FieldForce/AdminFormStudio.jsx': /aria-label=\{label\}/,
  'FieldForce/FieldComplianceReportTab.jsx': /toggleSort\('dutyMins'\)\}>Duty/,
  'FieldForce/FieldDeviceHealthAudit.jsx': /aria-label="Device health audit"/,
  'FieldForce/FieldTaskManager.jsx': /aria-label="Field tasks"/,
  'FinanceGst/FinanceGstModule.jsx': /Doc No &amp; Date|Receipt \/ Pay No|GSTIN &amp; State|Item \/ Service \*/,
  'Settings/BusinessProfile.jsx': /Object\.keys\(DEFAULT_BRANCH_COL_WIDTHS\)/,
  'Settings/CRMConfig.jsx': /Field Name &amp; K/,
  'Settings/HolidaysConfig.jsx': /Holiday Date/,
  'Settings/Integrations/IntegrationTable.jsx': /\{column.label\}/,
  'Settings/ProductListConfig.jsx': /Product Name/,
  'Settings/RecruiterPipelineConfig.jsx': /Active Positions/,
  'UserManagement/modals/PermissionMatrixModal.jsx': /\{column.label\}/,
  'UserManagement/modals/RoleTemplateModal.jsx': /\{column.label\}/,
  'WhatsappOfficial.jsx': /(?:allocation|template)Resize\.colWidths/,
  'WhatsappUnofficial/GatewaySettings.jsx': /Tenant \/ Company/,
};

const readComponent = file => fs.readFileSync(path.join(componentsRoot, file), 'utf8');
function scrollRule(css, selector) {
  return css.replace(/\/\*[^]*?\*\//g, '').split('}').some(rule => {
    const [head, body] = rule.split('{');
    return head.trim() === selector && /(?:\boverflow(?:-x)?:\s*auto\b|@apply [^;]*location:overflow-auto\b)/.test(body);
  });
}
const hasScroll = (file, selector) => scrollRule(readComponent(file), selector);
const attr = (element, key) => element.attributes.find(a => a.name?.name === key);
const literal = (element, key) => attr(element, key)?.value?.value;

function directScroll(element) {
  if (element.name.name !== 'div') return false;
  const style = attr(element, 'style')?.value?.expression;
  if (style) return style.type === 'ObjectExpression' && style.properties.some(p =>
    ['overflow', 'overflowX'].includes(p.key?.name) && p.value?.value === 'auto');
  return /(?:^|\s)overflow-(?:x-)?auto(?:\s|$)/.test(literal(element, 'className') || '');
}

const cssViewports = {
  'Analytics/ChannelAnalyticsDashboard.jsx': ['styles.recordsScroll', 'Analytics/ChannelAnalyticsDashboard.module.css'],
  'Attendance/LiveFieldTrackingMap.jsx': ['trackingStyles.tableScroll', 'FieldForce/LiveTrackingDashboard.module.css'],
  'Sales/SalesDataTable.jsx': ['styles.viewport', 'Sales/SalesWorkspace.module.css'],
  'SaaS/SaasPlanMatrix.jsx': ['s.tableScroll', 'SaaS/SaasPlanMatrix.module.css'],
};

// The three Orders reports have sticky headers and independently scrollable wide grids.
const orderReports = {
  'Orders/EndCustomerMasterModule.jsx': 'Ref &amp; SLA',
  'Orders/PartyDailyTrackerPanel.jsx': 'Breakdown &amp; Quality',
  'Orders/PartySaleLinksPanel.jsx': '4-Digit History PIN',
};

function orderReportViewport(relative, host, node, text) {
  const heading = orderReports[relative];
  if (!heading || !directScroll(host)) return false;
  const header = node.children.find(child => child.openingElement?.name.name === 'thead');
  if (!header || !text.slice(header.start, header.end).includes(heading)) return false;
  const classes = literal(header.openingElement, 'className')?.split(/\s+/) || [];
  return classes.includes('sticky') && classes.includes('top-0') &&
    /\bmax-h-\[/.test(literal(host, 'className')) &&
    /\bmin-w-\[\d+px\]/.test(literal(node.openingElement, 'className'));
}

// Inspect the closest JSX owner, never an unrelated scroll pane higher up the page.
function specializedTable(relative, text, node, ancestors, wrappers) {
  const host = ancestors.at(-1);
  if (!host) return false;
  const name = host.name.name;
  const tag = text.slice(host.start, host.end);
  const id = literal(host, 'id');
  const table = text.slice(node.start, node.end);
  if (orderReports[relative]) return orderReportViewport(relative, host, node, text);
  if (wideTables[relative]?.test(table) && directScroll(host)) return true;
  if (name === 'div' && cssViewports[relative]) {
    const [binding, file] = cssViewports[relative];
    const [alias, key] = binding.split('.');
    return tag.includes('className={' + binding + '}') &&
      text.includes('import ' + alias + ' from ') && text.includes(path.basename(file)) &&
      hasScroll(file, '.' + key);
  }
  if (name === 'div' && relative === 'AiAssistant/GlobalQuickAiCommand.jsx')
    return literal(host, 'className') === 'qai-table-scroll' && /\.qai-table-scroll\s*\{[^}]*overflow:\s*auto/.test(text);
  if (name === 'div' && relative === 'AiCallCenter/AiVoiceOpsTabs.jsx')
    return tag.includes('className={TABLE_VIEWPORT_CLASS}') && /const TABLE_VIEWPORT_CLASS = '[^']* overflow-auto /.test(text);
  if (name === 'div' && relative === 'Location/LocationManagementModule.jsx')
    return literal(host, 'className')?.split(' ').includes('location-master__table-scroll') &&
      text.includes("import './LocationManagementLayout.css'") &&
      hasScroll('Location/LocationManagementLayout.css', '.location-master__table-scroll');
  if (name === 'div' && relative === 'CallCenter/CallAdminModule.jsx')
    return !!attr(host, 'data-admin-scroll') && text.includes('adminClass={styles.admin}') &&
      hasScroll('CallCenter/CallAdminAgents.module.css', '.admin [data-admin-scroll]');

  if (name === 'AttendanceGrid' && id === 'timesheet' && relative === 'Attendance/AttendanceModule.jsx')
    return text.includes('<AttendancePage {...pageProps}>{mapRows => children(grid, mapRows)}') &&
      text.includes('className={attendanceStyles.viewport}>{children(mapRows)}') &&
      hasScroll('Attendance/AttendanceWorkspace.module.css', '.viewport');
  if (name === 'SessionSummaryTable' && id && relative === 'LeadWorkSessionBar.jsx')
    return /const plain = [^]*?<div className="overflow-x-auto [^>]*>\s*\{children\(/.test(text) &&
      text.includes('default: module.LeadWorkspaceTable') && text.includes('rows={rows}>{children}</SessionGrid>');
  if (name === 'SettingsGrid' && ['complaint_categories', 'complaint_stages', 'order_stages', 'product_preview', 'invoice_items'].includes(id)) {
    const grid = readComponent('Settings/Integrations/IntegrationTable.jsx');
    return text.includes("import { SettingsGrid } from './Integrations/IntegrationTable'") &&
      grid.includes('<SettingsPage {...pageProps}>{mapRows => children(grid, mapRows)}') &&
      grid.includes('<div data-settings-viewport="">{children(mapRows)}</div>') &&
      readComponent('Settings/SettingsContainer.jsx').includes('settingsStyles.workspace') &&
      hasScroll('Settings/SettingsWorkspace.module.css', '.workspace [data-settings-viewport]') &&
      (id !== 'invoice_items' || (attr(host, 'printable')?.value === null && grid.includes('printable ? rows.map(render)')));
  }
  if (name === 'MasterDataTable' && wrappers.has(name) && attr(host, 'tiles')?.value?.expression?.value === false &&
      /^ConfigMaster\/(delivery|audience|history|payload)$/.test(id)) {
    const master = readComponent(forwardingTables.MasterDataTable[0]);
    return /<div className=\{styles.viewport\}[^>]*>\s*\{tiles \? <MobileTableView[^]*? : grid\}/.test(master) &&
      hasScroll('MasterAdmin/MasterSystem.module.css', '.viewport');
  }
  if (name === 'SaasDataTable' && wrappers.has(name) && id === 'invoice-v2')
    return attr(host, 'paginate')?.value?.expression?.value === false &&
      text.includes('if (!paginate) return <div data-saas-table={id} className="overflow-x-auto">{children}</div>');

  // Print sheets keep their original rows and a scrollable preview.
  if (['ComplianceAssets/AssetHandoverModal.jsx', 'Payroll/PayslipPrintModal.jsx', 'FinanceGst/TaxInvoicePrintModal.jsx'].includes(relative)) {
    const sheet = ancestors.findLastIndex(el =>
      (attr(el, 'ref')?.value?.expression?.name === 'printRef' && text.includes('printRef.current?.innerHTML')) ||
      (literal(el, 'id') === 'spc-gst-invoice-print-sheet' && text.includes("getElementById('spc-gst-invoice-print-sheet')")));
    return sheet >= 0 && ancestors.slice(0, sheet + 1).some(el =>
      el.name.name === 'div' && /\boverflow-[xy]-auto\b/.test(text.slice(el.start, el.end)));
  }
  return false;
}

test('a generic overflow ancestor, unrelated grid or unbound CSS class cannot satisfy a table contract', () => {
  const check = (jsx, file = 'AiAdmin/AiAdminModule.jsx') => {
    const root = parser.parseExpression(jsx, { plugins: ['jsx'] });
    return specializedTable(file, jsx, root.children[0], [root.openingElement], new Set());
  };
  assert.ok(check('<div className="overflow-x-auto"><table><thead><tr><th>Input Tokens</th></tr></thead></table></div>'));
  assert.ok(!check('<div className="overflow-y-auto"><table>Input Tokens</table></div>'));
  assert.ok(!check('<div className="overflow-x-auto"><table>New records</table></div>'));
  const report = '<div className="overflow-auto max-h-[60vh]"><table className="min-w-[960px]"><thead className="sticky top-0"><tr><th>4-Digit History PIN</th></tr></thead></table></div>';
  const links = 'Orders/PartySaleLinksPanel.jsx';
  assert.ok(check(report, links));
  for (const token of ['overflow-auto', 'max-h-[60vh]', 'min-w-[960px]', 'sticky', 'top-0', '4-Digit History PIN'])
    assert.ok(!check(report.replace(token, ''), links), token);
  assert.ok(!check('<SettingsGrid id="order_stages"><table /></SettingsGrid>'));
  assert.ok(!check('<div className={s.tableScroll}><table /></div>', 'SaaS/SaasPlanMatrix.jsx'));
  assert.ok(!scrollRule('.viewport { overflow: hidden; } .other { overflow: auto; }', '.viewport'));
  assert.ok(!check('<MasterDataTable tiles={false} id="ConfigMaster/delivery"><table /></MasterDataTable>'));
  assert.ok(!check('<div ref={printRef}><table /></div>', 'Payroll/PayslipPrintModal.jsx'));
});

test('every standard CRM table has a stable explicit mobile view boundary', () => {
  let count = 0;
  const unwrapped = [];
  const visitFile = file => {
    const text = fs.readFileSync(file, 'utf8');
    const ast = parser.parse(text, { sourceType: 'module', plugins: ['jsx'] });
    const relative = path.relative(componentsRoot, file).split(path.sep).join('/');
    const wrappers = new Set();
    const viewProps = new Set();
    const complianceHook = relative === 'ComplianceAssets/ComplianceRecordTiles.jsx';
    if (complianceHook) {
      assert.match(text, /function useComplianceView\(name\)[^]*?props:\s*\{ id, view, hideToggle: true \}/);
    }
    const hasComplianceView = complianceHook || ast.program.body.some(node =>
      node.type === 'ImportDeclaration' && node.source.value === './ComplianceRecordTiles' &&
      node.specifiers.some(spec => spec.local.name === 'useComplianceView'));
    for (const [name, [owner, contract]] of Object.entries(forwardingTables)) {
      if (relative === owner) {
        const fn = ast.program.body.map(node => node.declaration || node)
          .find(node => node.type === 'FunctionDeclaration' && node.id?.name === name);
        assert.ok(fn, `Check mobile forwarding in ${owner} for ${name}`);
        const body = text.slice(fn.start, fn.end);
        assert.match(body, contract, name);
        if (name === 'MasterDataTable') {
          assert.match(body, /tiles\s*=\s*true/);
          assert.match(body, /grid = React\.cloneElement\(table,/);
        }
        if (name === 'SaasDataTable') assert.match(body, /paginate\s*=\s*true/);
        wrappers.add(name);
      } else if (ast.program.body.some(node => node.type === 'ImportDeclaration' &&
        path.resolve(path.dirname(file), node.source.value + '.jsx') === path.resolve(componentsRoot, owner) &&
        node.specifiers.some(spec => spec.local.name === name))) {
        wrappers.add(name);
      }
    }
    // Some tables are assigned to JSX variables and rendered in multiple branches.
    // Count those only when every reference has a mobile boundary.
    const variables = new Map();
    const references = new Map();
    const ancestors = [];
    function visit(node, wrapped = false, parent) {
      if (!node?.type) return;
      if (hasComplianceView && node.type === 'VariableDeclarator' &&
          node.init?.callee?.name === 'useComplianceView' && node.init.arguments.length) {
        viewProps.add(node.id.name);
      }
      if (node.type === 'JSXElement') {
        wrapped ||= mobileBoundary(node.openingElement, wrappers, viewProps);
        if (relative === 'common/WorkspaceDataTable.jsx' && node.openingElement.name.name === 'div' &&
            text.slice(node.start, node.openingElement.end).includes('className={styles.viewport}') &&
            hasScroll('common/WorkspaceDataTable.module.css', '.viewport')) {
          assert.match(text.slice(node.start, node.end), /\{view \? <MobileTableView id=\{viewId\}[^>]*>\{table\}<\/MobileTableView> : table\}/);
          wrapped = true;
        }
        if (node.openingElement.name.name === 'table') {
          const covered = wrapped || specializedTable(relative, text, node, ancestors, wrappers);
          count++;
          const location = `${relative}:${node.loc.start.line}`;
          if (!covered && parent?.type === 'VariableDeclarator' && parent.id.type === 'Identifier') {
            variables.set(parent.id.name, location);
          } else if (!covered) unwrapped.push(location);
        }
      }
      // A property like styles.table is not a reference to the local JSX variable table.
      if (node.type === 'Identifier' && parent?.id !== node &&
          !(parent?.type === 'MemberExpression' && parent.property === node && !parent.computed)) {
        references.set(node.name, wrapped && references.get(node.name) !== false);
      }
      if (node.type === 'JSXElement') ancestors.push(node.openingElement);
      for (const value of Object.values(node)) {
        if (Array.isArray(value)) value.forEach(child => visit(child, wrapped, node));
        else if (value?.type) visit(value, wrapped, node);
      }
      if (node.type === 'JSXElement') ancestors.pop();
    }
    visit(ast.program);
    for (const [name, location] of variables) if (!references.get(name)) unwrapped.push(location);
  };
  function scan(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const file = `${directory}/${entry.name}`;
      if (entry.isDirectory()) scan(file);
      else if (/\.jsx?$/.test(entry.name) && entry.name !== 'LeadTable.jsx') visitFile(file);
    }
  }
  scan(componentsRoot);
  assert.equal(unwrapped.length, 0, `Unwrapped standard tables (${unwrapped.length}):\n${unwrapped.join('\n')}`);
  assert.ok(count >= 71);
});
