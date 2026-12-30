import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import React from 'react';
import ExcelJS from 'exceljs';
import { renderToStaticMarkup } from 'react-dom/server';
import * as gps from '../src/utils/gpsDisciplinePolicy.js';

const swc = createRequire(import.meta.url)('next/dist/build/swc');
await swc.loadBindings();
async function compile(filename, extra = '') {
  const src = readFileSync(new URL('../' + filename, import.meta.url), 'utf8');
  return (await swc.transform(src + extra, {
    filename, jsc: { target: 'es2022', parser: { syntax: 'ecmascript', jsx: true },
      transform: { react: { runtime: 'classic' } } }, module: { type: 'commonjs' }
  })).code;
}
const day = '2026-12-30';
const base = Date.parse(day + 'T09:00:00+05:30');
const time = minute => new Date(base + minute * 60000).toISOString();
class Clock extends Date {
  constructor(...args) { super(...(args.length ? args : [Clock.now()])); }
  static now() { return base + 60 * 60000; }
}
function load(code, deps = {}, globals = {}) {
  const exports = {};
  vm.runInNewContext(code, { ...globals, exports, process: { env: {} }, Date: Clock, console, AbortController, setTimeout, clearTimeout,
    fetch: async () => { throw Error('offline fixture'); },
    require(key) {
      assert.ok(Object.hasOwn(deps, key), 'Unexpected dependency ' + key);
      return deps[key];
    } });
  return exports;
}
const matcher = load(await compile('src/utils/routeGeometryMatcher.js'));
const action = await compile('src/app/actions/fieldComplianceReport.js');
const ui = await compile('src/components/FieldForce/FieldComplianceReportTab.jsx',
  '\nexport { buildCsvRows, TrackingStatusCell, WarningDetails, matchesAdvanced, validRule, normalizeLayout };');
const id = n => '10000000-0000-4000-8000-' + String(n).padStart(12, '0');
const staff = { user_id: id(1), tenant_id: id(2), company: 'A', branch_code: 'N', emp_name: 'Field One',
  is_approved: true, tracking_policy: 'LIVE_TRACKING', role: 'employee' };
const owner = { user_id: staff.user_id, tenant_id: staff.tenant_id, attendance_id: id(3) };
const ping = (m, extra = {}) => ({ user_id: staff.user_id, latitude: 30.9, longitude: 75.9,
  accuracy_meters: 10, company: staff.company, created_at: time(m), recorded_at: time(m), network_type: 'wifi', ...extra });
function setup() {
  const caller = { ...staff, user_id: id(9), role: 'manager', tracking_policy: 'PUNCH_ONLY' };
  const tables = {
    user_roles: [caller, staff, { ...staff, user_id: id(4), emp_name: 'No punch' },
      { ...staff, user_id: id(5), tenant_id: id(6) }, { ...staff, user_id: id(7), branch_code: 'S' }],
    attendance_records: [{ ...owner, id: id(3), attendance_date: day, in_time: time(0), out_time: null }],
    employee_live_locations: [], daily_travel_summaries: [], field_tasks: [], field_form_submissions: [],
    employee_device_health: [{ ...owner, last_checked_at: time(60), company: 'A', gps_provider_enabled: true,
      internet_validated: true, network_type: 'wifi' }],
    employee_telemetry_events: [], attendance_tracking_events: [], attendance_gps_samples: [], notification_dispatch_logs: []
  };
  const db = { from(name) {
    assert.ok(Object.hasOwn(tables, name), name);
    let data = [...tables[name]];
    return {
      select() { return this; },
      eq(k, v) { data = data.filter(r => r[k] === v); return this; },
      in(k, ids) { data = data.filter(r => ids.includes(r[k])); return this; },
      like(k, v) { data = data.filter(r => r[k].startsWith(v.slice(0, -1))); return this; },
      gte(k, v) { data = data.filter(r => Date.parse(r[k]) >= Date.parse(v)); return this; },
      lte(k, v) { data = data.filter(r => Date.parse(r[k]) <= Date.parse(v)); return this; },
      order() { return this; },
      limit(n) { return { data: data.slice(0, n) }; },
      range(a, b) { return { data: data.slice(a, b + 1) }; }
    };
  }};
  const api = load(action, {
    '@supabase/supabase-js': { createClient: () => db },
    '@/utils/supabase/server': { createClient: () => ({ auth: { getUser: () => ({ data: { user: { id: caller.user_id } } }) } }) },
    '@/app/actions/tenantBranches': { resolveKnownTenant: () => ({ tenantId: staff.tenant_id }) },
    '@/utils/branchAccess': { getUserBranchAccess: () => ({ allowedBranchCodes: ['N'], allowedBranchNames: [] }) },
    '@/utils/routeGeometryMatcher': matcher, '@/utils/gpsDisciplinePolicy': gps
  });
  return { tables, run: async (args = {}) => {
    const res = await api.getFieldComplianceReport({ startDate: day, endDate: day, ...args });
    assert.ok(res.success, res.error);
    return res;
  }};
}

test('tenant and branch filters, duty breaks, no punch and buffered Wi-Fi are independent', async () => {
  const { tables, run } = setup();
  tables.attendance_records[0].gps_duty_sessions = { completed: [[base, base + 600000]], start: base + 3000000 };
  tables.employee_live_locations = Array.from({ length: 61 }, (_, m) =>
    ping(m, { is_offline_synced: true, latitude: m >= 50 ? 31 : 30.9 }));
  tables.employee_live_locations.push(ping(60));
  tables.employee_telemetry_events = [{ ...owner, event_type: 'GPS_OFF', recorded_at: time(20) }];
  const { rows, summary } = await run();
  assert.equal(rows.length, 2);
  assert.equal(summary.onDutyCount, 1);
  assert.equal(summary.notPunchedInCount, 1);
  assert.equal(rows[1].status, 'IDLE');
  const r = rows[0];
  assert.equal(r.dutyMins, 20);
  assert.equal(r.distanceKm, 0);
  assert.equal(r.offlineBufferedPings, 22);
  assert.equal(r.dataOffSeconds, 0);
  assert.equal(r.coveragePct, 100);
  assert.equal(r.status, 'GOOD');
  assert.equal((await run({ branchCode: 'S' })).rows.length, 0);
});

test('tracked travel agrees with playback, excluding mock fixes and idle drift', async () => {
  const { tables, run } = setup();
  const fixes = Array.from({ length: 10 }, (_, i) => ping(i, { latitude: 30.9 + i * 0.002, speed_kmh: 14 }));
  tables.employee_live_locations = [...fixes, ping(10, { is_mock_gps: true, latitude: 32 })];
  const playback = await matcher.snapRouteSegmentsToRoad(fixes.map(p => ({
    lat: p.latitude, lng: p.longitude, time: p.recorded_at, speed: p.speed_kmh, accuracy_meters: 10
  })), { rejectUnsupportedDetours: true, trackedOnly: true });
  const r = (await run()).rows[0];
  assert.ok(playback.trackedRoadMeters > 1000);
  assert.equal(r.distanceKm, Number((playback.trackedRoadMeters / 1000).toFixed(2)));
  assert.equal(r.lastPingAt, time(9));
  assert.equal(r.status, 'ALERT');
});

test('GPS policy, confirmed network intervals, unknown gaps and stale health do not overlap or imply travel', async () => {
  const { tables, run } = setup();
  tables.employee_live_locations = [ping(0)];
  tables.employee_device_health[0].last_checked_at = time(55);
  tables.attendance_gps_samples = [5, 6, 20, 21].map(m => ({ ...owner, recorded_at: time(m), gps_enabled: false }));
  tables.attendance_tracking_events = ['OFFLINE', 'ONLINE', 'OFFLINE'].map((kind, i) =>
    ({ ...owner, kind, occurred_at: time(30 + i) }));
  const r = (await run()).rows[0];
  assert.equal(r.gpsOffSeconds, 120);
  assert.equal(r.gpsOffCount, 1);
  assert.equal(r.dataOffSeconds, 60);
  assert.equal(r.unconfirmedGapMins, 57);
  assert.equal(r.coveragePct, 0);
  assert.equal(r.distanceKm, null);
  assert.equal(r.score, null);
  assert.equal(r.status, 'ALERT');
  assert.equal(r.latestGpsEnabled, null);
  assert.equal(r.latestInternetOnline, null);
  const gaps = r.incidents.filter(e => e.type === 'UNCONFIRMED_GAP');
  assert.equal(gaps[0].endTime, time(5));
  assert.equal(gaps[1].startTime, time(6));
});

test('a closed shift is distinct from no punch and a stale device cannot imply current GPS ON', async () => {
  const { tables, run } = setup();
  tables.attendance_records[0].out_time = time(15);
  tables.employee_live_locations = Array.from({ length: 61 }, (_, m) => ping(m));
  const { rows, summary } = await run();
  assert.equal(summary.notPunchedInCount, 1);
  assert.equal(summary.onDutyCount, 0);
  assert.equal(rows[0].activityState, 'COMPLETED');
  assert.equal(rows[0].lastPingAt, time(15));
  assert.equal(rows[0].latestGpsEnabled, null);
  assert.equal(rows[0].latestInternetOnline, null);
});

test('continuous offline recording retains location coverage and requires review without awarding a perfect score', async () => {
  const { tables, run } = setup();
  tables.employee_live_locations = Array.from({ length: 61 }, (_, m) =>
    ping(m, { network_type: m < 30 ? 'offline' : 'mobile', is_offline_synced: true }));
  const r = (await run()).rows[0];
  assert.equal(r.coveragePct, 100);
  assert.equal(r.dataOffSeconds, 1800);
  assert.equal(r.dataOffCount, 1);
  assert.equal(r.status, 'WATCH');
  assert.equal(r.score, null);
  assert.equal(r.unconfirmedGapMins, 0);
});

test('fresh health cannot replace a live fix, even when recorded locations arrive later', async () => {
  const { tables, run } = setup();
  for (const [seconds, expected] of [[0, 'Live'], [100, 'Live'], [101, 'Delayed'], [179, 'Delayed'], [180, 'Missing']]) {
    tables.employee_live_locations = [ping(0), ping(60 - seconds / 60), ping(60, { is_offline_synced: true })];
    const r = (await run()).rows[0];
    assert.equal(r.trackingStatus, expected);
    assert.equal(r.liveGapSeconds, seconds);
    assert.equal(r.latestGpsEnabled, true);
    assert.equal(r.latestInternetOnline, true);
    if (expected !== 'Live') assert.notEqual(r.status, 'GOOD');
  }
  for (const invalid of [{ accuracy_meters: null }, { is_mock_gps: true }, { company: 'Other' },
    { accuracy_meters: 301 }, { created_at: time(61) }, { is_offline_synced: true }]) {
    tables.employee_live_locations = [ping(60, invalid)];
    assert.equal((await run()).rows[0].trackingStatus, 'Missing');
  }
  tables.employee_live_locations = [ping(55, { created_at: time(60) })];
  const r = (await run()).rows[0];
  assert.equal(r.trackingStatus, 'Missing');
  assert.equal(r.lastLiveFixAt, null);
  assert.equal(r.recentUpload, true);
  assert.equal(r.offlineBufferedPings, 1);
});

test('last session starts a new clock and a recent upload does not assert internet validation', async () => {
  const { tables, run } = setup();
  tables.attendance_records[0].gps_duty_sessions = { completed: [[base, base + 59 * 60000]], start: base + 3590000 };
  tables.employee_live_locations = Array.from({ length: 60 }, (_, m) => ping(m));
  tables.employee_device_health[0].internet_validated = null;
  assert.equal((await run()).rows[0].trackingStatus, 'Waiting');
  tables.employee_live_locations.push(ping(60));
  const r = (await run()).rows[0];
  assert.equal(r.trackingStatus, 'Live');
  assert.equal(r.latestInternetOnline, null);
  assert.equal(r.recentUpload, true);
  assert.equal(r.gapCount, 0);
  tables.employee_device_health[0].internet_validated = false;
  assert.equal((await run()).rows[0].latestInternetOnline, false);
});

test('confirmed outages leave no tiny gap fragments and stops cannot include missing time', async () => {
  const { tables, run } = setup();
  tables.employee_live_locations = [ping(0), ping(60)];
  tables.attendance_gps_samples = [8, 68, 128].map(s => ({
    ...owner, recorded_at: time(s / 60), gps_enabled: false
  }));
  const first = (await run()).rows[0];
  assert.equal(first.gapCount, 1);
  assert.equal(first.incidents.find(it => it.type === 'UNCONFIRMED_GAP').startTime, time(128 / 60));
  tables.attendance_gps_samples = [];
  tables.employee_live_locations = Array.from({ length: 61 }, (_, m) => m)
    .filter(m => m <= 28 || m >= 32).map(m => ping(m));
  const r = (await run()).rows[0];
  const stops = r.incidents.filter(it => it.type === 'UNVISITED_STOP');
  assert.equal(r.unconfirmedGapMins, 4);
  assert.equal(stops.length, 2);
  assert.equal(r.stationaryMins, 56);
  assert.equal(stops[0].endTime, time(28));
  assert.equal(stops[1].startTime, time(32));
});

// ExcelJS uses instanceof Array. Move the VM's row arrays into ExcelJS's realm.
class ReportWorkbook extends ExcelJS.Workbook {
  addWorksheet(...args) {
    const sheet = super.addWorksheet(...args);
    const addRow = sheet.addRow.bind(sheet);
    sheet.addRow = values => addRow(Array.from(values));
    return sheet;
  }
}

function loadReportView(fakeReact, view, actions = {}, globals = {}) {
  const empty = () => null;
  return load(ui, {
    react: fakeReact, exceljs: { Workbook: ReportWorkbook }, 'react-dom': {}, 'lucide-react': new Proxy({}, { get: () => empty }),
    '@/app/actions/fieldComplianceReport': actions, '@/config/appReleaseConfig': { formatAppVersionTag: String },
    './trackingDateRanges': { TRACKING_RANGE_PRESETS: [] }, '@/components/common/DateRangePicker': empty,
    '@/components/TableControls/ColumnSelectorModal': empty,
    '@/components/common/StandardTablePagination': empty,
    '@/utils/tableColumnResize': { __esModule: true, default: () => ({ colWidths: {}, resetAllColWidths: empty }), ColumnResizer: empty },
    '@/components/common/MobileTableView': { useTableViewPreference: () => [view, empty, false], TableViewToggle: empty },
    '@/components/common/TableDataActions': {
      useDataPowers: () => ({ canExport: true, canImport: true }),
      ExportSplitButton: ({ onExportExcel, onExportCsv, disabled }) =>
        React.createElement(
          React.Fragment,
          null,
          onExportExcel ? React.createElement('button', { type: 'button', disabled, onClick: onExportExcel }, 'Excel') : null,
          onExportCsv ? React.createElement('button', { type: 'button', disabled, onClick: onExportCsv }, 'CSV') : null
        )
    }
  }, globals);
}

test('refresh keeps the previous cards, counts and staff until a matching response replaces them', async () => {
  const report = await setup().run();
  const effects = [], requests = [];
  let snapshot = null, snapshotSeen, tick, selectedDate = day;
  const empty = () => null;
  const fakeReact = { ...React, useEffect: (fn, deps) => effects.push({ fn, deps }), useMemo: fn => fn(),
    useState(initial) {
      if (initial === day) return [selectedDate, empty];
      if (initial === null && !snapshotSeen) {
        snapshotSeen = true;
        return [snapshot, value => { snapshot = typeof value === 'function' ? value(snapshot) : value; }];
      }
      return [typeof initial === 'function' ? initial() : initial, empty];
    }
  };
  const app = loadReportView(fakeReact, 'table', {
    getFieldComplianceReport: () => new Promise((resolve, reject) => requests.push({ resolve, reject }))
  }, {
    window: { setInterval(fn) { tick = fn; return 1; }, clearInterval: empty },
    document: { hidden: false, addEventListener: empty, removeEventListener: empty }
  });
  const render = (refreshKey, props = {}) => {
    effects.length = 0;
    snapshotSeen = false;
    return renderToStaticMarkup(React.createElement(app.default, { refreshKey, ...props }));
  };
  const settle = () => new Promise(resolve => setImmediate(resolve));
  const staffCount = html => html.match(/All Staff<\/span>\s*<span[^>]*>([^<]+)/)?.[1];
  const initial = render(0);
  assert.match(initial, /On Duty \/ Listed/);
  assert.equal(staffCount(initial), '—');
  const first = effects.at(-1);
  const cleanup = first.fn();
  requests.shift().resolve(report);
  await settle();
  const pending = render(1);
  const manual = effects.at(-1);
  assert.notDeepEqual(manual.deps, first.deps);
  assert.match(pending, /Refreshing…/);
  assert.match(pending, /Field One/);
  assert.match(pending, /1h 0m total duty/);
  assert.equal(staffCount(pending), '2');
  assert.doesNotMatch(pending, /Loading 360/);
  cleanup();
  const stop = manual.fn();
  requests.shift().reject(new Error('Network unavailable'));
  await settle();
  const failed = render(1);
  assert.match(failed, /last successful report/);
  assert.match(failed, /Field One/);
  assert.equal(staffCount(failed), '2');
  for (const props of [{ branchCode: 'S' }, { company: 'Other' }]) {
    const changed = render(1, props);
    assert.equal(staffCount(changed), '—');
    assert.doesNotMatch(changed, /Field One|1h 0m total duty/);
  }
  selectedDate = '2026-12-29';
  const differentDay = render(1);
  assert.equal(staffCount(differentDay), '—');
  assert.doesNotMatch(differentDay, /Field One|1h 0m total duty/);
  selectedDate = day;
  const auto = tick();
  assert.equal(staffCount(render(1)), '2');
  requests.shift().resolve({ success: true, rows: [], summary: { totalDutyMins: 0 } });
  await auto;
  const cleared = render(1);
  assert.equal(staffCount(cleared), '0');
  assert.doesNotMatch(cleared, /last successful report|Field One/);
  const recovery = tick();
  requests.shift().resolve(report);
  await recovery;
  assert.equal(staffCount(render(1)), '2');
  const late = tick();
  stop();
  requests.shift().resolve({ success: true, rows: [], summary: {} });
  await late;
  assert.equal(staffCount(render(2)), '2');
  const stopNext = effects.at(-1).fn();
  const denied = requests.shift();
  denied.resolve({ success: false, error: 'Forbidden' });
  await settle();
  assert.doesNotMatch(render(2), /Field One|1h 0m total duty/);
  stopNext();
});

test('visible reports refresh every minute, skip concurrent requests and release timers on unmount', async () => {
  const effects = [], updates = [];
  const fakeReact = { ...React, useEffect: fn => effects.push(fn), useMemo: fn => fn(),
    useState: v => [typeof v === 'function' ? v() : v, update => updates.push(update)] };
  let calls = 0, finish, timer, onVisibility;
  const actions = { getFieldComplianceReport: () => {
    calls++;
    return new Promise(resolve => { finish = resolve; });
  } };
  const window = {
    setInterval(fn, ms) { assert.equal(ms, 60000); timer = fn; return 42; },
    clearInterval(id) { assert.equal(id, 42); timer = null; }
  };
  const document = {
    hidden: false,
    addEventListener(event, fn) { assert.equal(event, 'visibilitychange'); onVisibility = fn; },
    removeEventListener(event, fn) { assert.equal(onVisibility, fn); onVisibility = null; }
  };
  const app = loadReportView(fakeReact, 'table', actions, { window, document });
  renderToStaticMarkup(React.createElement(app.default));
  const cleanups = effects.map(fn => fn()).filter(Boolean);
  assert.equal(calls, 1);
  await timer();
  assert.equal(calls, 1);
  finish({ success: true, rows: [], summary: {} });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(updates.length, 1);
  document.hidden = true;
  await timer();
  assert.equal(calls, 1);
  document.hidden = false;
  const resumed = onVisibility();
  assert.equal(calls, 2);
  finish({ success: true, rows: [], summary: {} });
  await resumed;
  const pending = timer();
  assert.equal(calls, 3);
  cleanups.forEach(fn => fn());
  finish({ success: true, rows: [], summary: {} });
  await pending;
  assert.equal(updates.length, 2);
  assert.equal(timer, null);
  assert.equal(onVisibility, null);
});

test('dispatch history is scoped, failed results stay separate and exports match both layouts', async () => {
  const { tables, run } = setup();
  tables.employee_device_health = [];
  tables.attendance_gps_samples = [10, 11].map(m => ({ ...owner, recorded_at: time(m), gps_enabled: false }));
  tables.employee_live_locations = [0, 1, 2].map(m => ping(m, {
    network_type: m < 2 ? 'offline' : 'mobile', is_offline_synced: true
  }));
  tables.attendance_tracking_events = ['Employee', 'Manager/HOD', 'Employee'].map((recipient, i) =>
    ({ ...owner, kind: 'PUSH_RESULT', stage: 3, occurred_at: time(30 + i),
      details: { recipient, sent: i === 2 ? 0 : 2, failed: i === 2 ? 1 : 0 } }));
  tables.notification_dispatch_logs = [3, 99].map(n => ({ ...owner, module: 'attendance',
    event_key: 'gps_discipline:' + id(n) + ':stage3', dispatched_at: time(20), sent_count: 3 }));
  const report = await run();
  const r = report.rows[0];
  assert.equal(r.employeeDispatches, 1);
  assert.equal(r.teamDispatches, 1);
  assert.equal(r.failedDispatches, 1);
  assert.equal(r.gpsDispatches, 1);
  const empty = () => null;
  for (const view of ['table', 'tiles']) {
    const fakeReact = { ...React, useEffect: empty, useMemo: fn => fn(),
      useState: v => [v === null && !loaded ? fixture() : typeof v === 'function' ? v() : v, empty] };
    let loaded = false;
    function fixture() {
      loaded = true;
      return { ...report, key: JSON.stringify(['ALL', null, day, day]), refreshKey: 0 };
    }
    const app = loadReportView(fakeReact, view);
    const { headers, data } = app.buildCsvRows([r]);
    assert.equal(headers.length, data[0].length);
    assert.equal(data[0][headers.indexOf('Tracking employee sent')], 1);
    assert.match(data[0][headers.indexOf('Dispatch history (IST)')], /Failed/);
    const html = renderToStaticMarkup(React.createElement(app.default));
    assert.equal(data[0][headers.indexOf('GPS OFF (s)')], 60);
    assert.equal(data[0][headers.indexOf('Internet OFF (s)')], 120);
    assert.equal(data[0][headers.indexOf('Delayed readings')], 3);
    assert.equal(data[0][headers.indexOf('Tracking Status')], 'Missing');
    const history = renderToStaticMarkup(React.createElement(app.WarningDetails, {
      events: r.incidents.filter(it => it.type === 'DISPATCH')
    }));
    assert.match(history, /Tracking employee · Stage 3 ×1/);
    assert.match(history, /All dispatch records \(4\)/);
    const statusOrder = ['Internet Status', 'GPS Status', 'Tracking Status', 'Warnings'];
    assert.deepEqual(html.match(/Internet Status|GPS Status|Tracking Status|Warnings/g)?.slice(0, 4), statusOrder);
    assert.doesNotMatch(html, /GPS \/ Internet \/ Gap/);
    if (view === 'table') {
      assert.match(html, /data-column-resize-managed="true"/);
      const headings = Array.from(html.matchAll(/<th\b[^>]*>(.*?)<\/th>/gs), m => m[1]);
      const rows = Array.from(html.matchAll(/<tr\b[^>]*>(.*?)<\/tr>/gs), m => m[1]).slice(1);
      assert.equal(headings.length, 12);
      assert.equal(rows.length, 2);
      const cells = row => Array.from(row.matchAll(/<td\b[^>]*>(.*?)<\/td>/gs), m => m[1]);
      assert.equal(cells(rows[0]).length, headings.length);
      const column = label => headings.findIndex(h => h.includes(label));
      const gpsCell = cells(rows[0])[column('GPS Status')];
      const netCell = cells(rows[0])[column('Internet Status')];
      const gapCell = cells(rows[0])[column('Tracking Status')];
      const warningCell = cells(rows[0])[column('Warnings')];
      assert.match(gpsCell, /GPS Unknown.*OFF 1m ×1/s);
      assert.doesNotMatch(gpsCell, /delayed readings|Last fix/);
      assert.match(netCell, /Net Unknown.*OFF 2m ×1.*3 delayed readings/s);
      assert.doesNotMatch(netCell, /GPS|Last fix/);
      assert.match(gapCell, /Missing.*Last live fix.*57m ×2/s);
      assert.match(warningCell, /GPS sent 1.*Employee 1 · Team 1.*Failed\/partial 1/s);
      assert.doesNotMatch(gapCell + gpsCell + netCell, /GPS sent|Tracking sent|Failed\/partial/);
      assert.doesNotMatch(gapCell, /GPS Unknown|Net Unknown|delayed readings/);
      for (const label of statusOrder) {
        assert.match(cells(rows[1])[column(label)], />—</);
      }
    }
    assert.match(html, /GPS Unknown/);
    assert.match(html, /Net Unknown/);
    assert.match(html, /Employee 1 · Team 1/);
    assert.match(html, /No Punch/);
    assert.doesNotMatch(html, /No live signal|GPS ON|100% · Healthy/);
  }
});

test('advanced conditions distinguish missing values, current states, seconds and inclusive ranges', () => {
  const { matchesAdvanced, validRule } = loadReportView(React, 'table');
  const row = { activityState: 'ON_DUTY', name: 'Field One', latestGpsEnabled: true, recentUpload: true,
    trackingStatus: 'Missing', liveGapSeconds: 899, unconfirmedGapMins: 15, totalVisits: 0, distanceKm: null };
  const rule = (key, value, op = 'is', end = '') => ({ key, value, op, end });
  const match = (...rules) => matchesAdvanced(row, { rules, mode: 'AND' });
  const gpsOn = rule('gps', 'ON');
  const connected = rule('internet', 'ON');
  assert.equal(match(gpsOn, connected), false);
  assert.equal(matchesAdvanced(row, { rules: [gpsOn, connected], mode: 'OR' }), true);
  assert.ok(match(gpsOn, rule('internet', 'Recent upload'), rule('trackingStatus', 'Missing'),
    rule('unconfirmedGapMins', '15', 'between', '20'), rule('name', '  fIELD ', 'contains')));
  assert.equal(match(rule('liveGapSeconds', '15', 'gte')), false);
  row.liveGapSeconds++;
  assert.ok(match(rule('liveGapSeconds', '15', 'gte')));
  assert.equal(match(rule('distanceKm', '0', 'eq')), false);
  assert.ok(match(rule('totalVisits', '0', 'eq')));
  assert.ok(validRule(rule('distanceKm', '0', 'between', '0.5')));
  assert.equal(validRule(rule('distanceKm', '1', 'between', '0.5')), false);
  assert.equal(validRule(rule('distanceKm', '', 'lt')), false);
  row.activityState = 'COMPLETED';
  assert.equal(match(gpsOn), false);
  assert.ok(matchesAdvanced(row, { rules: [], mode: 'OR' }));
});

function findElement(element, predicate) {
  if (!React.isValidElement(element)) return;
  if (predicate(element)) return element;
  for (const child of React.Children.toArray(element.props.children)) {
    const match = findElement(child, predicate);
    if (match) return match;
  }
}

function interactiveReport(report, view, globals = {}) {
  let cursor, loaded;
  const states = [];
  const fakeReact = { ...React, useEffect() {}, useMemo: fn => fn(),
    useState(initial) {
      const index = cursor++;
      if (initial === null && !loaded) {
        loaded = true;
        return [{ ...report, key: JSON.stringify(['ALL', null, day, day]), refreshKey: 0 }, () => {}];
      }
      if (!(index in states)) states[index] = typeof initial === 'function' ? initial() : initial;
      return [states[index], next => { states[index] = typeof next === 'function' ? next(states[index]) : next; }];
    }
  };
  const app = loadReportView(fakeReact, view, {}, globals);
  const render = () => {
    cursor = 0;
    loaded = false;
    return app.default({ refreshKey: 1 });
  };
  const click = label => {
    const tree = render();
    const direct = findElement(tree, el => el.type === 'button' &&
      React.Children.toArray(el.props.children).some(c => typeof c === 'string' && c.trim() === label));
    if (direct) return direct.props.onClick();
    if (label === 'CSV' || label === 'Excel') {
      const split = findElement(tree, el => el.props && (el.props.onExportCsv || el.props.onExportExcel));
      if (split) return label === 'CSV' ? split.props.onExportCsv() : split.props.onExportExcel();
    }
    throw new Error('Button not found: ' + label);
  };
  return { render, click, html: () => renderToStaticMarkup(render()), app };
}

test('column settings persist ordered cells, ignore invalid keys and reset pinned table layout', async () => {
  const report = await setup().run();
  const storage = new Map();
  const localStorage = { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) };
  const create = () => interactiveReport(report, 'table', { localStorage });
  const first = create();
  first.click('Column Settings');
  const selector = findElement(first.render(), el => el.props.visibleColumns).props;
  const order = [...selector.columns].reverse();
  selector.onApply(['dutyMins', 'gpsOffSeconds'], order);
  selector.onClose();
  const next = create();
  const html = next.html();
  const headings = Array.from(html.matchAll(/<th\b[^>]*>(.*?)<\/th>/gs), m => m[1].replace(/<[^>]+>/g, '').trim());
  assert.deepEqual(headings, ['Employee', 'GPS Status', 'Duty', 'Actions']);
  const cells = Array.from(html.matchAll(/<td\b[^>]*>(.*?)<\/td>/gs), m => m[1]);
  assert.equal(cells.length, 8);
  assert.match(cells[1], /GPS/);
  assert.match(cells[2], /1h 0m/);
  assert.match(html, /Refreshing/);
  const dirty = next.app.normalizeLayout({ order: ['gpsOffSeconds', 'gpsOffSeconds', 'bogus'], visible: ['gpsOffSeconds'] });
  assert.equal(dirty.visible.length, selector.columns.length);
  assert.equal(dirty.order[0], 'gpsOffSeconds');
  next.click('Column Settings');
  const reset = findElement(next.render(), el => el.props.visibleColumns).props;
  reset.onReset();
  reset.onClose();
  assert.equal(storage.size, 0);
  assert.equal(next.html().match(/<th\b/g).length, 12);
});

test('applied rules survive refresh and filter table, tiles, CSV and Excel, with reset restoring all staff', async () => {
  const report = await setup().run();
  for (const view of ['table', 'tiles']) {
    let download;
    const { render, html, click } = interactiveReport(report, view, {
      Blob, URL: { createObjectURL(blob) { download = blob; return 'fixture'; }, revokeObjectURL() {} },
      document: { createElement: () => ({ click() {} }) }
    });
    click('Advanced Filter');
    const draft = () => {
      const editor = findElement(render(), el => el.props.initial?.rules);
      return editor.type(editor.props);
    };
    const set = (label, value) => findElement(draft(), el => el.props['aria-label'] === label)
      .props.onChange({ target: { value } });
    assert.ok(findElement(draft(), el => el.props.type === 'submit').props.disabled);
    set('Column 1', 'dutyMins');
    set('Value 1', '60');
    findElement(draft(), el => el.type === 'button' && React.Children.toArray(el.props.children).join('').includes('Add condition')).props.onClick();
    set('Column 2', 'name');
    set('Comparison 2', 'starts');
    set('Value 2', 'field');
    assert.equal(findElement(draft(), el => el.props.type === 'submit').props.disabled, false);
    findElement(draft(), el => el.type === 'form').props.onSubmit({ preventDefault() {} });
    const filtered = html();
    assert.match(filtered, /Refreshing/);
    assert.match(filtered, /Field One/);
    assert.doesNotMatch(filtered, /No punch/);
    click('CSV');
    const data = await download.text();
    assert.match(data, /Field One/);
    assert.doesNotMatch(data, /No punch/);
    await click('Excel');
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await download.arrayBuffer());
    const sheet = workbook.getWorksheet('Compliance Report');
    assert.equal(sheet.rowCount, 2);
    assert.equal(sheet.getCell('A2').value, 'Field One');
    click('Reset');
    assert.match(html(), /No punch/);
  }
});
