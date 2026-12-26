'use client';

import React, { useState, useEffect, useMemo } from 'react';
import {
  ShieldCheck, AlertTriangle, Download, RefreshCw, Search, X,
  BatteryCharging, Wifi, Signal, MapPin, Navigation, Clock, CheckCircle2, Copy, Check, FileSpreadsheet
} from 'lucide-react';
import { getFieldComplianceReport } from '@/app/actions/fieldComplianceReport';
import { formatAppVersionTag, DEFAULT_ANDROID_RELEASE_POLICY } from '@/config/appReleaseConfig';

const LATEST_APK_CODE = Number(DEFAULT_ANDROID_RELEASE_POLICY?.latest_version_code || 1302);

const IST_TIME = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  hour: '2-digit',
  minute: '2-digit',
  hour12: true
});

const IST_DATE_TIME = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: true
});

function getTodayIST() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
}

function shiftDateIST(dateStr, days) {
  const ms = Date.parse(`${dateStr}T12:00:00.000+05:30`);
  if (!Number.isFinite(ms)) return dateStr;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date(ms + days * 86400000));
}

function fmtMins(mins) {
  const m = Math.max(0, Math.round(Number(mins) || 0));
  if (m === 0) return '0m';
  const h = Math.floor(m / 60);
  const r = m % 60;
  return h > 0 ? `${h}h ${r}m` : `${r}m`;
}

function fmtInr(val) {
  const n = Number(val || 0);
  if (!Number.isFinite(n) || n === 0) return '₹0';
  return `₹${Math.round(n).toLocaleString('en-IN')}`;
}

function fmtTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? IST_TIME.format(d).toUpperCase() : '—';
}

function fmtDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? IST_DATE_TIME.format(d) : '—';
}

function formatApkBadge(code) {
  if (!code) return null;
  const tag = formatAppVersionTag(code);
  return tag ? `APK v${tag}` : `APK v${code}`;
}

function formatNetType(type, validated) {
  if (type === 'wifi') return validated === false ? 'Wi-Fi (No Net)' : 'Wi-Fi';
  if (type === 'mobile') return validated === false ? 'Mobile (No Net)' : 'Mobile';
  if (type === 'ethernet') return 'Ethernet';
  if (type === 'offline') return 'Offline';
  if (type === 'vpn') return 'VPN';
  return null;
}

function statusPillStyle(status) {
  if (status === 'GOOD') return { background: 'var(--spc-view-success-bg, rgba(16,185,129,0.12))', color: 'var(--spc-view-success-text, #047857)', borderColor: 'var(--spc-view-success-border, rgba(16,185,129,0.3))' };
  if (status === 'WATCH') return { background: 'var(--spc-view-warning-bg, rgba(245,158,11,0.12))', color: 'var(--spc-view-warning-text, #b45309)', borderColor: 'var(--spc-view-warning-border, rgba(245,158,11,0.32))' };
  if (status === 'IDLE') return { background: 'var(--spc-raised)', color: 'var(--spc-muted)', borderColor: 'var(--spc-line)' };
  return { background: 'var(--spc-view-danger-bg, rgba(239,68,68,0.12))', color: 'var(--spc-view-danger-text, #b91c1c)', borderColor: 'var(--spc-view-danger-border, rgba(239,68,68,0.32))' };
}

function buildSubtitle(r) {
  const parts = [];
  if (r.empCode && !String(r.name || '').includes(String(r.empCode))) {
    parts.push(r.empCode);
  }
  const branch = r.branchCode || r.company || '';
  if (branch) parts.push(branch);
  const apk = formatApkBadge(r.apkVersionCode);
  if (apk) parts.push(apk);
  return parts.join(' · ');
}

function buildCsvRows(rows) {
  const headers = [
    'Employee', 'Code', 'Phone', 'Branch', 'Activity State', 'Score %', 'Status',
    'Days', 'Duty Hrs', 'Punch In', 'Punch Out', 'Idle After In (m)', 'Idle Before Out (m)',
    'Distance (km)', 'Avg Speed (km/h)', 'Top Speed (km/h)', 'Moving (m)', 'Stoppage (m)', 'Unvisited Stops', 'TA/DA (INR)', 'Voucher Status',
    'Tasks Assigned', 'Tasks Completed', 'Completion %',
    'Total Visits', 'Physical', 'Telephonic', 'Visit Time (m)', 'Avg Visit (m)', 'Geofence Verified', 'Geofence Flagged', 'Photos', 'Signatures', 'km/Visit', 'INR/Visit',
    'Orders Count', 'Order Value (INR)', 'Payment Collected (INR)', 'Complaints Resolved', 'Complaints Pending', 'Value/km (INR)',
    'GPS OFF (m)', 'GPS OFF Count', 'Data OFF Buffered (m)', 'Offline Pings', 'Unconfirmed Gap (m)',
    'Batt Start %', 'Batt Min %', 'Batt End %', 'Charging (m)', 'Power Saver (m)',
    'Wi-Fi %', 'Mobile %', 'Avg Signal Bars', 'Weak Signal (m)', 'Latest Network', 'Latest Bars', 'Mock GPS', 'APK Version', 'Permission Mode', 'Alerts'
  ];
  const data = rows.map((r) => [
    r.name, r.empCode || '', r.phone || '', r.branchCode || '', r.activityState || '', r.score ?? '', r.status,
    r.daysPresent, (r.dutyMins / 60).toFixed(2), fmtTime(r.firstPunchIn), fmtTime(r.lastPunchOut), r.idleAfterPunchMins, r.idleBeforePunchOutMins,
    r.distanceKm, r.avgSpeedKmh, r.topSpeedKmh, r.movingMins, r.stationaryMins, r.unvisitedStopsCount, r.conveyanceAmount, r.voucherStatus,
    r.tasksAssigned, r.tasksCompleted, r.taskCompletionPct ?? '',
    r.totalVisits, r.physicalVisits, r.telephonicVisits, r.totalVisitMins, r.avgVisitMins, r.geofenceVerifiedCount, r.geofenceFlaggedCount, r.photosCount, r.signaturesCount, r.kmPerVisit ?? '', r.costPerVisit ?? '',
    r.ordersCount, r.orderValue, r.paymentCollected, r.complaintsResolved, r.complaintsPending, r.valuePerKm ?? '',
    r.gpsOffMins, r.gpsOffCount, r.dataOffMins, r.offlineBufferedPings, r.unconfirmedGapMins,
    r.batteryStartPct ?? '', r.batteryMinPct ?? '', r.batteryEndPct ?? '', r.chargingMins, r.powerSaverMins,
    r.wifiPct ?? '', r.mobilePct ?? '', r.avgSignalBars ?? '', r.weakSignalMins, formatNetType(r.latestNetworkType, r.latestInternetValidated) || '', r.latestSignalBars ?? '', r.mockGpsCount, formatApkBadge(r.apkVersionCode) || '', r.locationMode, r.alertFlags.join(' | ')
  ]);
  return { headers, data };
}

export default function FieldComplianceReportTab({ company = 'ALL', branchCode = null, refreshKey = 0 }) {
  const today = useMemo(() => getTodayIST(), []);
  const [preset, setPreset] = useState('today');
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [report, setReport] = useState({ rows: [], summary: null, eventsTableMissing: false, range: null });

  // Filters: Search FIRST, then Status, Branch, Device/Health
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [branchFilter, setBranchFilter] = useState('ALL');
  const [deviceFilter, setDeviceFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState('status');
  const [sortDir, setSortDir] = useState('asc');
  const [selectedRow, setSelectedRow] = useState(null);
  const [copiedId, setCopiedId] = useState(null);

  useEffect(() => {
    let cancelled = false;
    getFieldComplianceReport({ company, branchCode, startDate, endDate })
      .then((res) => {
        if (cancelled) return;
        if (!res?.success) {
          setError(res?.error || 'Could not load compliance report');
        } else {
          setError(null);
          setReport(res);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err?.message || 'Report fetch failed');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [company, branchCode, startDate, endDate, refreshKey]);

  const applyPreset = (p) => {
    setPreset(p);
    setLoading(true);
    if (p === 'today') {
      setStartDate(today);
      setEndDate(today);
    } else if (p === 'yesterday') {
      const y = shiftDateIST(today, -1);
      setStartDate(y);
      setEndDate(y);
    } else if (p === '7d') {
      setStartDate(shiftDateIST(today, -6));
      setEndDate(today);
    }
  };

  const branchOptions = useMemo(() => {
    const set = new Set();
    for (const r of report.rows || []) {
      const br = String(r.branchCode || '').trim();
      if (br) set.add(br);
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [report.rows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = (report.rows || []).filter((r) => {
      if (statusFilter === 'ALERTS' && r.alertFlags.length === 0 && r.status !== 'ALERT') return false;
      if (statusFilter === 'ON_DUTY' && r.activityState === 'NOT_PUNCHED_IN') return false;
      if (statusFilter === 'NOT_PUNCHED_IN' && r.activityState !== 'NOT_PUNCHED_IN') return false;
      if (['GOOD', 'WATCH', 'ALERT', 'IDLE'].includes(statusFilter) && r.status !== statusFilter) return false;

      if (branchFilter !== 'ALL' && String(r.branchCode || '').trim() !== branchFilter) return false;

      if (deviceFilter === 'LATEST_APK' && r.apkVersionCode !== LATEST_APK_CODE) return false;
      if (deviceFilter === 'OUTDATED_APK' && (!r.apkVersionCode || r.apkVersionCode >= LATEST_APK_CODE)) return false;
      if (deviceFilter === 'BROWSER_ONLY' && r.locationMode !== 'browser') return false;
      if (deviceFilter === 'BATTERY_RESTRICTED' && r.batteryUnrestricted !== false) return false;

      if (!q) return true;
      return `${r.name} ${r.empCode || ''} ${r.phone || ''} ${r.branchCode || ''} ${r.company || ''}`.toLowerCase().includes(q);
    });

    const rank = { ALERT: 0, WATCH: 1, GOOD: 2, IDLE: 3 };
    return [...list].sort((a, b) => {
      if (sortBy === 'status') {
        const diff = (rank[a.status] ?? 9) - (rank[b.status] ?? 9);
        if (diff !== 0) return sortDir === 'asc' ? diff : -diff;
        return a.name.localeCompare(b.name);
      }
      const av = a[sortBy] ?? -1;
      const bv = b[sortBy] ?? -1;
      const diff = Number(av) - Number(bv);
      return sortDir === 'asc' ? diff : -diff;
    });
  }, [report.rows, search, statusFilter, branchFilter, deviceFilter, sortBy, sortDir]);

  const toggleSort = (col) => {
    if (sortBy === col) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortBy(col);
      setSortDir(col === 'status' || col === 'score' ? 'asc' : 'desc');
    }
  };

  const hasActiveFilters = Boolean(search.trim() || statusFilter !== 'ALL' || branchFilter !== 'ALL' || deviceFilter !== 'ALL');

  const clearFilters = () => {
    setSearch('');
    setStatusFilter('ALL');
    setBranchFilter('ALL');
    setDeviceFilter('ALL');
  };

  const handleExportCsv = () => {
    const { headers, data } = buildCsvRows(filteredRows);
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [headers.map(esc).join(','), ...data.map((row) => row.map(esc).join(','))].join('\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `field-compliance-${startDate}_to_${endDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportExcel = async () => {
    try {
      const ExcelJS = (await import('exceljs')).default;
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('Compliance Report');
      const { headers, data } = buildCsvRows(filteredRows);
      ws.addRow(headers);
      ws.getRow(1).font = { bold: true };
      for (const row of data) ws.addRow(row);
      ws.views = [{ state: 'frozen', ySplit: 1 }];
      const buf = await wb.xlsx.writeBuffer();
      const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `field-compliance-${startDate}_to_${endDate}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      handleExportCsv();
    }
  };

  const copySummaryForWhatsApp = async (r) => {
    const scoreText = r.score != null ? `${r.score}% (${r.status})` : 'Not Punched In';
    const lines = [
      `*Field Compliance Report (${startDate}${endDate !== startDate ? ` to ${endDate}` : ''})*`,
      `Employee: ${r.name}`,
      `Status: ${scoreText} | Duty: ${fmtMins(r.dutyMins)}`,
      `Travel: ${r.distanceKm} km | Avg/Top: ${r.avgSpeedKmh}/${r.topSpeedKmh} km/h`,
      `Visits: ${r.totalVisits} (${r.physicalVisits} Physical, ${r.telephonicVisits} Call) | Flagged: ${r.geofenceFlaggedCount}`,
      `Orders: ${r.ordersCount} (${fmtInr(r.orderValue)}) | Payment: ${fmtInr(r.paymentCollected)}`,
      `GPS OFF: ${fmtMins(r.gpsOffMins)} | Data OFF: ${fmtMins(r.dataOffMins)} | Gap: ${fmtMins(r.unconfirmedGapMins)}`,
      `Battery: ${r.batteryStartPct ?? '—'}% → ${r.batteryMinPct ?? '—'}% → ${r.batteryEndPct ?? '—'}% | Charging: ${fmtMins(r.chargingMins)}`,
      ...(r.alertFlags.length ? [`Alerts: ${r.alertFlags.join(', ')}`] : [])
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedId(r.userId);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {}
  };

  const sum = report.summary;

  return (
    <div className="flex flex-col gap-2.5 p-3 text-ink min-h-0 flex-1">
      {/* Unified Toolbar: Search FIRST -> Filters -> Dates -> Exports (NO duplicate Refresh) */}
      <div className="flex flex-wrap items-center gap-2 bg-surface border border-solid border-line rounded-xl px-2.5 py-2">
        {/* 1. Search Bar FIRST */}
        <div className="relative flex items-center flex-1 min-w-[200px] max-w-[300px]">
          <Search size={13} className="absolute left-2.5 text-muted pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, code, branch…"
            className="w-full pl-8 pr-7 py-1.5 rounded-lg text-xs bg-raised text-ink border border-solid border-line outline-none"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="absolute right-2 text-muted cursor-pointer bg-transparent border-0 p-0"
              aria-label="Clear search"
            >
              <X size={12} />
            </button>
          )}
        </div>

        {/* 2. Filters */}
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter by status"
          className="px-2 py-1.5 rounded-lg text-xs font-semibold bg-raised text-ink border border-solid border-line cursor-pointer"
        >
          <option value="ALL">All Status ({report.rows?.length || 0})</option>
          <option value="ALERTS">Issues / Alerts ({sum?.alertsCount || 0})</option>
          <option value="ON_DUTY">Active / On Duty ({sum?.onDutyCount || 0})</option>
          <option value="NOT_PUNCHED_IN">Not Punched In ({sum?.notPunchedInCount || 0})</option>
          <option value="GOOD">Good</option>
          <option value="WATCH">Watch</option>
          <option value="ALERT">Alert</option>
        </select>

        <select
          value={branchFilter}
          onChange={(e) => setBranchFilter(e.target.value)}
          aria-label="Filter by branch"
          className="px-2 py-1.5 rounded-lg text-xs font-semibold bg-raised text-ink border border-solid border-line cursor-pointer max-w-[170px]"
        >
          <option value="ALL">All Branches</option>
          {branchOptions.map((br) => (
            <option key={br} value={br}>{br}</option>
          ))}
        </select>

        <select
          value={deviceFilter}
          onChange={(e) => setDeviceFilter(e.target.value)}
          aria-label="Filter by device or APK"
          className="px-2 py-1.5 rounded-lg text-xs font-semibold bg-raised text-ink border border-solid border-line cursor-pointer"
        >
          <option value="ALL">All Devices</option>
          <option value="LATEST_APK">APK v{formatAppVersionTag(LATEST_APK_CODE)} (Latest)</option>
          <option value="OUTDATED_APK">Outdated APK</option>
          <option value="BROWSER_ONLY">Browser Only</option>
          <option value="BATTERY_RESTRICTED">Battery Restricted</option>
        </select>

        {hasActiveFilters && (
          <button
            type="button"
            onClick={clearFilters}
            className="px-2 py-1.5 rounded-lg text-xs font-semibold text-muted hover:text-ink bg-transparent border border-solid border-line cursor-pointer whitespace-nowrap"
          >
            Reset
          </button>
        )}

        {/* 3. Date Range */}
        <div className="flex items-center gap-1 ml-auto flex-wrap">
          {[['today', 'Today'], ['yesterday', 'Yest'], ['7d', '7d']].map(([id, lbl]) => (
            <button
              key={id}
              type="button"
              onClick={() => applyPreset(id)}
              className={`px-2 py-1.5 rounded-lg text-[11px] font-bold border border-solid cursor-pointer whitespace-nowrap ${
                preset === id
                  ? 'bg-raised text-ink border-line'
                  : 'bg-transparent text-muted border-transparent hover:bg-raised'
              }`}
            >
              {lbl}
            </button>
          ))}
          <input
            type="date"
            value={startDate}
            onChange={(e) => { setPreset('custom'); setLoading(true); setStartDate(e.target.value); }}
            className="px-1.5 py-1 rounded-lg text-[11px] bg-raised text-ink border border-solid border-line"
            aria-label="Start date"
          />
          <span className="text-[11px] text-muted">–</span>
          <input
            type="date"
            value={endDate}
            onChange={(e) => { setPreset('custom'); setLoading(true); setEndDate(e.target.value); }}
            className="px-1.5 py-1 rounded-lg text-[11px] bg-raised text-ink border border-solid border-line"
            aria-label="End date"
          />

          {/* 4. Exports */}
          <button
            type="button"
            onClick={handleExportExcel}
            className="px-2 py-1.5 rounded-lg text-[11px] font-bold bg-raised text-ink border border-solid border-line cursor-pointer flex items-center gap-1 whitespace-nowrap"
          >
            <FileSpreadsheet size={12} /> Excel
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-2 py-1.5 rounded-lg text-[11px] font-bold bg-raised text-ink border border-solid border-line cursor-pointer flex items-center gap-1 whitespace-nowrap"
          >
            <Download size={12} /> CSV
          </button>
        </div>
      </div>

      {/* Schema info banner if optional events table isn't migrated yet */}
      {report.eventsTableMissing && (
        <div
          className="rounded-xl border border-solid px-3 py-2 text-xs font-medium flex items-center gap-2"
          style={statusPillStyle('WATCH')}
        >
          <AlertTriangle size={14} className="shrink-0" />
          <span>
            Note: <code>employee_telemetry_events</code> table nahi mila. Exact <strong>GPS OFF</strong> timestamps ke liye migration run karein.
          </span>
        </div>
      )}

      {/* KPI Strip */}
      {sum && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          {[
            ['Listed / On Duty', `${sum.employees} · ${sum.onDutyCount} active`, `${fmtMins(sum.totalDutyMins)} total duty`],
            ['Movement', `${sum.totalDistanceKm} km`, 'Cleaned road distance'],
            ['Visits', String(sum.totalVisits), `${sum.geofenceFlagged} geofence flagged`],
            ['Orders & Payments', fmtInr(sum.totalOrderValue), `Collected ${fmtInr(sum.totalPaymentCollected)}`],
            ['GPS OFF / Data OFF', `${fmtMins(sum.totalGpsOffMins)} / ${fmtMins(sum.totalDataOffMins)}`, `Unconfirmed gap ${fmtMins(sum.totalUnconfirmedGapMins)}`],
            ['Issues / Mock GPS', `${sum.alertsCount} flagged`, `${sum.mockGpsAlerts} mock GPS pings`]
          ].map(([label, val, sub]) => (
            <div key={label} className="bg-surface border border-solid border-line rounded-xl px-3 py-2">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-muted">{label}</div>
              <div className="text-sm font-extrabold text-ink tabular-nums mt-0.5">{val}</div>
              <div className="text-[10.5px] text-muted truncate mt-0.5">{sub}</div>
            </div>
          ))}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-solid px-3 py-2 text-xs font-semibold" style={statusPillStyle('ALERT')}>
          {error}
        </div>
      )}

      {/* Compact Responsive Table with Sticky Right Actions */}
      <div className="bg-surface border border-solid border-line rounded-xl overflow-x-auto flex-1 min-h-[300px]">
        <table className="w-full text-left border-collapse min-w-[1040px]">
          <thead className="sticky top-0 z-10 bg-raised border-b border-solid border-line text-[10.5px] uppercase tracking-wide text-muted">
            <tr>
              <th className="px-2.5 py-2 font-bold">Employee</th>
              <th className="px-2 py-2 font-bold cursor-pointer whitespace-nowrap" onClick={() => toggleSort('status')}>Status</th>
              <th className="px-2 py-2 font-bold cursor-pointer whitespace-nowrap" onClick={() => toggleSort('dutyMins')}>Duty</th>
              <th className="px-2 py-2 font-bold cursor-pointer whitespace-nowrap" onClick={() => toggleSort('distanceKm')}>Travel</th>
              <th className="px-2 py-2 font-bold cursor-pointer whitespace-nowrap" onClick={() => toggleSort('totalVisits')}>Visits</th>
              <th className="px-2 py-2 font-bold cursor-pointer whitespace-nowrap" onClick={() => toggleSort('orderValue')}>Orders</th>
              <th className="px-2 py-2 font-bold cursor-pointer whitespace-nowrap" onClick={() => toggleSort('gpsOffMins')}>GPS / Data</th>
              <th className="px-2 py-2 font-bold whitespace-nowrap">Battery</th>
              <th className="px-2 py-2 font-bold whitespace-nowrap">Network</th>
              <th className="px-2 py-2 font-bold text-right sticky right-0 z-20 bg-raised border-l border-solid border-line whitespace-nowrap">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line text-[11.5px]">
            {loading && !report.rows.length ? (
              <tr>
                <td colSpan={10} className="px-4 py-12 text-center text-muted">
                  <RefreshCw size={16} className="animate-spin inline mr-2" />
                  Loading 360° compliance report…
                </td>
              </tr>
            ) : filteredRows.length === 0 ? (
              <tr>
                <td colSpan={10} className="px-4 py-12 text-center text-muted">
                  No field records match the selected search/filters.
                </td>
              </tr>
            ) : (
              filteredRows.map((r) => {
                const subLine = buildSubtitle(r);
                const latestNetLabel = formatNetType(r.latestNetworkType, r.latestInternetValidated);
                const hasPingNet = r.wifiPct != null || r.mobilePct != null;
                return (
                  <tr
                    key={r.userId}
                    onClick={() => setSelectedRow(r)}
                    className="group hover:bg-raised cursor-pointer transition-colors"
                  >
                    <td className="px-2.5 py-2 max-w-[200px]">
                      <div className="font-bold text-ink truncate" title={r.name}>{r.name}</div>
                      {subLine && (
                        <div className="text-[10.5px] text-muted tabular-nums truncate" title={subLine}>
                          {subLine}
                        </div>
                      )}
                    </td>

                    <td className="px-2 py-2 whitespace-nowrap">
                      <span
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-extrabold border border-solid tabular-nums"
                        style={statusPillStyle(r.status)}
                      >
                        {r.status === 'GOOD' ? <CheckCircle2 size={10} /> : r.status === 'IDLE' ? <Clock size={10} /> : <AlertTriangle size={10} />}
                        {r.score != null ? `${r.score}%` : r.status === 'IDLE' ? 'No Punch' : 'Issue'}
                      </span>
                      {r.alertFlags.length > 0 && (
                        <div className="text-[10px] text-muted mt-0.5 leading-tight max-w-[130px] truncate" title={r.alertFlags.join(' · ')}>
                          {r.alertFlags[0]}{r.alertFlags.length > 1 ? ` +${r.alertFlags.length - 1}` : ''}
                        </div>
                      )}
                    </td>

                    <td className="px-2 py-2 tabular-nums whitespace-nowrap">
                      <div className="font-bold text-ink">
                        {r.activityState === 'NOT_PUNCHED_IN' ? 'Not Punched' : fmtMins(r.dutyMins)}
                      </div>
                      <div className="text-[10.5px] text-muted">
                        {r.firstPunchIn ? `${fmtTime(r.firstPunchIn)} → ${fmtTime(r.lastPunchOut)}` : '—'}
                      </div>
                    </td>

                    <td className="px-2 py-2 tabular-nums whitespace-nowrap">
                      <div className="font-bold text-ink">{r.distanceKm} km</div>
                      <div className="text-[10.5px] text-muted">
                        {r.avgSpeedKmh}/{r.topSpeedKmh} km/h
                        {r.unvisitedStopsCount > 0 ? ` · ${r.unvisitedStopsCount} stop` : ''}
                      </div>
                    </td>

                    <td className="px-2 py-2 tabular-nums whitespace-nowrap">
                      <div className="font-bold text-ink">
                        {r.totalVisits} <span className="font-normal text-muted">({r.physicalVisits}P/{r.telephonicVisits}C)</span>
                      </div>
                      <div className="text-[10.5px] text-muted">
                        {r.tasksCompleted}/{r.tasksAssigned} task · 📸{r.photosCount}
                        {r.geofenceFlaggedCount > 0 && (
                          <span className="ml-1 font-bold" style={{ color: 'var(--spc-view-danger-text, #b91c1c)' }}>⚠{r.geofenceFlaggedCount}</span>
                        )}
                      </div>
                    </td>

                    <td className="px-2 py-2 tabular-nums whitespace-nowrap">
                      <div className="font-bold text-ink">{fmtInr(r.orderValue)}</div>
                      <div className="text-[10.5px] text-muted">
                        {r.ordersCount} ord · Paid {fmtInr(r.paymentCollected)}
                      </div>
                    </td>

                    <td className="px-2 py-2 tabular-nums whitespace-nowrap">
                      <div className="font-bold" style={r.gpsOffMins > 0 ? { color: 'var(--spc-view-danger-text, #b91c1c)' } : undefined}>
                        GPS Off: {fmtMins(r.gpsOffMins)}{r.gpsOffCount > 0 ? ` (×${r.gpsOffCount})` : ''}
                      </div>
                      <div className="text-[10.5px]" style={r.dataOffMins > 0 ? { color: 'var(--spc-view-warning-text, #b45309)' } : { color: 'var(--spc-muted)' }}>
                        Data Off: {fmtMins(r.dataOffMins)} ({r.offlineBufferedPings} buf)
                      </div>
                      {r.unconfirmedGapMins > 0 && (
                        <div className="text-[10px] text-muted">Gap: {fmtMins(r.unconfirmedGapMins)}</div>
                      )}
                    </td>

                    <td className="px-2 py-2 tabular-nums whitespace-nowrap">
                      <div className="font-bold text-ink flex items-center gap-1">
                        {(r.chargingMins > 0 || r.latestIsCharging) && (
                          <BatteryCharging size={12} style={{ color: 'var(--spc-view-success-text, #047857)' }} />
                        )}
                        {r.batteryStartPct != null
                          ? `${r.batteryStartPct}%${r.batteryEndPct !== r.batteryStartPct ? ` → ${r.batteryEndPct}%` : ''}`
                          : '—'}
                      </div>
                      <div className="text-[10.5px] text-muted">
                        {r.latestIsCharging ? 'Charging' : r.batteryMinPct != null ? `Min ${r.batteryMinPct}%` : '—'}
                        {r.chargingMins > 0 ? ` · ⚡${fmtMins(r.chargingMins)}` : ''}
                      </div>
                      {(r.powerSaverMins > 0 || r.latestPowerSaveMode) && (
                        <div className="text-[10px] font-semibold" style={{ color: 'var(--spc-view-warning-text, #b45309)' }}>
                          Power Saver{r.powerSaverMins > 0 ? ` ${fmtMins(r.powerSaverMins)}` : ' ON'}
                        </div>
                      )}
                    </td>

                    <td className="px-2 py-2 tabular-nums whitespace-nowrap">
                      {hasPingNet ? (
                        <>
                          <div className="font-bold text-ink flex items-center gap-1">
                            <Wifi size={11} className="text-muted" />
                            M {r.mobilePct ?? 0}% · W {r.wifiPct ?? 0}%
                          </div>
                          <div className="text-[10.5px] text-muted">
                            Avg {r.avgSignalBars ?? '—'}/4 · Weak {fmtMins(r.weakSignalMins)}
                          </div>
                        </>
                      ) : latestNetLabel ? (
                        <>
                          <div className="font-bold text-ink flex items-center gap-1">
                            {r.latestNetworkType === 'mobile' ? <Signal size={11} className="text-muted" /> : <Wifi size={11} className="text-muted" />}
                            {latestNetLabel}{r.latestSignalBars != null && r.latestNetworkType !== 'offline' ? ` · ${r.latestSignalBars}/4` : ''}
                          </div>
                          <div className="text-[10px] text-muted">
                            Last: {r.healthLastCheckedAt ? fmtDateTime(r.healthLastCheckedAt) : 'report'}
                          </div>
                        </>
                      ) : (
                        <span className="text-[10.5px] text-muted">
                          {r.apkVersionCode && r.apkVersionCode < LATEST_APK_CODE ? 'Update APK' : 'No report'}
                        </span>
                      )}
                    </td>

                    <td
                      className="px-2 py-2 text-right sticky right-0 z-10 bg-surface group-hover:bg-raised border-l border-solid border-line whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => copySummaryForWhatsApp(r)}
                          title="Copy WhatsApp Summary"
                          className="p-1.5 rounded-lg bg-raised text-ink border border-solid border-line cursor-pointer"
                        >
                          {copiedId === r.userId ? <Check size={12} /> : <Copy size={12} />}
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedRow(r)}
                          className="px-2 py-1 rounded-lg bg-raised text-ink border border-solid border-line text-[10.5px] font-bold cursor-pointer"
                        >
                          Details
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* 360° Incident & Visit Drilldown Drawer */}
      {selectedRow && (
        <div
          role="dialog"
          aria-modal="true"
          className="crm-saas-modal-backdrop fixed inset-0 z-[100000] flex justify-end"
          onClick={() => setSelectedRow(null)}
        >
          <div
            className="bg-surface border-l border-solid border-line w-full max-w-lg h-full flex flex-col shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-solid border-line flex items-center justify-between gap-2 bg-raised">
              <div>
                <h2 className="text-sm font-extrabold text-ink m-0 flex items-center gap-1.5">
                  <ShieldCheck size={16} /> {selectedRow.name}
                </h2>
                <div className="text-[11px] text-muted mt-0.5 tabular-nums">
                  {startDate}{endDate !== startDate ? ` – ${endDate}` : ''} · {selectedRow.score != null ? `Score ${selectedRow.score}%` : 'Not Punched In'} · {selectedRow.distanceKm} km · {selectedRow.totalVisits} visits
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRow(null)}
                className="p-1.5 rounded-lg bg-surface border border-solid border-line text-ink cursor-pointer"
                aria-label="Close drawer"
              >
                <X size={15} />
              </button>
            </div>

            <div className="p-4 overflow-y-auto flex-1 flex flex-col gap-4">
              {selectedRow.alertFlags.length > 0 && (
                <div className="rounded-xl border border-solid p-3 text-xs flex flex-wrap gap-1.5" style={statusPillStyle('WATCH')}>
                  {selectedRow.alertFlags.map((flag) => (
                    <span key={flag} className="font-bold px-2 py-0.5 rounded-md bg-surface/70">{flag}</span>
                  ))}
                </div>
              )}

              <section>
                <h3 className="text-xs font-extrabold uppercase tracking-wide text-muted mb-2 flex items-center gap-1.5">
                  <Clock size={13} /> GPS, Data & Stoppage Incidents ({selectedRow.incidents.length})
                </h3>
                {selectedRow.incidents.length === 0 ? (
                  <div className="text-xs text-muted bg-raised border border-solid border-line rounded-xl p-3">
                    No GPS OFF, Data OFF, Power Saver, or unvisited long-stop incidents recorded.
                  </div>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    {selectedRow.incidents.map((it, idx) => (
                      <div
                        key={`${it.type}-${idx}`}
                        className="rounded-lg border border-solid px-3 py-2 text-xs flex items-center justify-between gap-2"
                        style={
                          it.tone === 'critical'
                            ? statusPillStyle('ALERT')
                            : it.tone === 'warning'
                              ? statusPillStyle('WATCH')
                              : { background: 'var(--spc-raised)', color: 'var(--spc-text)', borderColor: 'var(--spc-line)' }
                        }
                      >
                        <div>
                          <div className="font-bold">{it.label}</div>
                          <div className="text-[11px] opacity-85 tabular-nums">
                            {fmtDateTime(it.startTime)} → {fmtDateTime(it.endTime)}
                          </div>
                        </div>
                        <span className="font-extrabold tabular-nums shrink-0">{fmtMins(it.durationMins)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section>
                <h3 className="text-xs font-extrabold uppercase tracking-wide text-muted mb-2 flex items-center gap-1.5">
                  <MapPin size={13} /> Client Visits & ROI ({selectedRow.visits.length})
                </h3>
                {selectedRow.visits.length === 0 ? (
                  <div className="text-xs text-muted bg-raised border border-solid border-line rounded-xl p-3">
                    No client visit check-ins recorded in this date range.
                  </div>
                ) : (
                  <div className="flex flex-col gap-2">
                    {selectedRow.visits.map((v) => (
                      <div key={v.id} className="rounded-xl border border-solid border-line bg-raised p-3 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <div className="font-bold text-ink">{v.partyName}</div>
                          <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-surface border border-solid border-line text-muted shrink-0">
                            {v.mode === 'PHYSICAL_VISIT' ? 'Physical' : v.mode.replace(/_/g, ' ')}
                          </span>
                        </div>
                        <div className="text-[11px] text-muted mt-1 tabular-nums flex flex-wrap gap-x-2 gap-y-0.5">
                          <span>{fmtDateTime(v.time)}</span>
                          <span>· {fmtMins(v.durationMins)}</span>
                          {v.distanceMeters != null && <span>· {v.distanceMeters}m away</span>}
                          <span>· 📸 {v.photos}</span>
                          {v.hasSignature && <span>· ✍ Signed</span>}
                        </div>
                        {(v.orderValue > 0 || v.paymentCollected > 0 || v.geofenceFlagged) && (
                          <div className="mt-1.5 flex flex-wrap gap-2 text-[11px] tabular-nums">
                            {v.orderValue > 0 && <span className="font-bold text-ink">Order: {fmtInr(v.orderValue)}</span>}
                            {v.paymentCollected > 0 && <span className="font-bold" style={{ color: 'var(--spc-view-success-text, #047857)' }}>Paid: {fmtInr(v.paymentCollected)}</span>}
                            {v.geofenceFlagged && <span className="font-bold" style={{ color: 'var(--spc-view-danger-text, #b91c1c)' }}>⚠ Geofence Flagged</span>}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <div className="rounded-xl border border-solid border-line bg-raised p-3 text-[11px] text-muted flex flex-wrap gap-x-3 gap-y-1 tabular-nums">
                <span className="flex items-center gap-1"><Navigation size={11} /> km/Visit: {selectedRow.kmPerVisit ?? '—'}</span>
                <span>₹/Visit: {selectedRow.costPerVisit != null ? fmtInr(selectedRow.costPerVisit) : '—'}</span>
                <span>{formatApkBadge(selectedRow.apkVersionCode) || 'No APK'}</span>
                <span>Permission: {selectedRow.locationMode}</span>
                <span>Battery Unrestricted: {selectedRow.batteryUnrestricted === true ? 'Yes' : selectedRow.batteryUnrestricted === false ? 'No' : 'Unknown'}</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
