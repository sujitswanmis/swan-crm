'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  ShieldCheck, AlertTriangle, Download, RefreshCw, Search, X,
  BatteryCharging, Wifi, MapPin, Navigation, Clock, CheckCircle2, Copy, Check, FileSpreadsheet
} from 'lucide-react';
import { getFieldComplianceReport } from '@/app/actions/fieldComplianceReport';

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

function statusPillStyle(status) {
  if (status === 'GOOD') return { background: 'var(--spc-view-success-bg, rgba(16,185,129,0.12))', color: 'var(--spc-view-success-text, #047857)', borderColor: 'var(--spc-view-success-border, rgba(16,185,129,0.3))' };
  if (status === 'WATCH') return { background: 'var(--spc-view-warning-bg, rgba(245,158,11,0.12))', color: 'var(--spc-view-warning-text, #b45309)', borderColor: 'var(--spc-view-warning-border, rgba(245,158,11,0.32))' };
  return { background: 'var(--spc-view-danger-bg, rgba(239,68,68,0.12))', color: 'var(--spc-view-danger-text, #b91c1c)', borderColor: 'var(--spc-view-danger-border, rgba(239,68,68,0.32))' };
}

function buildCsvRows(rows) {
  const headers = [
    'Employee', 'Code', 'Phone', 'Branch', 'Score %', 'Status',
    'Days', 'Duty Hrs', 'Punch In', 'Punch Out', 'Idle After In (m)', 'Idle Before Out (m)',
    'Distance (km)', 'Avg Speed (km/h)', 'Top Speed (km/h)', 'Moving (m)', 'Stoppage (m)', 'Unvisited Stops', 'TA/DA (INR)', 'Voucher Status',
    'Tasks Assigned', 'Tasks Completed', 'Completion %',
    'Total Visits', 'Physical', 'Telephonic', 'Visit Time (m)', 'Avg Visit (m)', 'Geofence Verified', 'Geofence Flagged', 'Photos', 'Signatures', 'km/Visit', 'INR/Visit',
    'Orders Count', 'Order Value (INR)', 'Payment Collected (INR)', 'Complaints Resolved', 'Complaints Pending', 'Value/km (INR)',
    'GPS OFF (m)', 'GPS OFF Count', 'Data OFF Buffered (m)', 'Offline Pings', 'Unconfirmed Gap (m)',
    'Batt Start %', 'Batt Min %', 'Batt End %', 'Charging (m)', 'Power Saver (m)',
    'Wi-Fi %', 'Mobile %', 'Avg Signal Bars', 'Weak Signal (m)', 'Mock GPS', 'APK Code', 'Permission Mode', 'Alerts'
  ];
  const data = rows.map((r) => [
    r.name, r.empCode || '', r.phone || '', r.branchCode || '', r.score, r.status,
    r.daysPresent, (r.dutyMins / 60).toFixed(2), fmtTime(r.firstPunchIn), fmtTime(r.lastPunchOut), r.idleAfterPunchMins, r.idleBeforePunchOutMins,
    r.distanceKm, r.avgSpeedKmh, r.topSpeedKmh, r.movingMins, r.stationaryMins, r.unvisitedStopsCount, r.conveyanceAmount, r.voucherStatus,
    r.tasksAssigned, r.tasksCompleted, r.taskCompletionPct ?? '',
    r.totalVisits, r.physicalVisits, r.telephonicVisits, r.totalVisitMins, r.avgVisitMins, r.geofenceVerifiedCount, r.geofenceFlaggedCount, r.photosCount, r.signaturesCount, r.kmPerVisit ?? '', r.costPerVisit ?? '',
    r.ordersCount, r.orderValue, r.paymentCollected, r.complaintsResolved, r.complaintsPending, r.valuePerKm ?? '',
    r.gpsOffMins, r.gpsOffCount, r.dataOffMins, r.offlineBufferedPings, r.unconfirmedGapMins,
    r.batteryStartPct ?? '', r.batteryMinPct ?? '', r.batteryEndPct ?? '', r.chargingMins, r.powerSaverMins,
    r.wifiPct ?? '', r.mobilePct ?? '', r.avgSignalBars ?? '', r.weakSignalMins, r.mockGpsCount, r.apkVersionCode ?? '', r.locationMode, r.alertFlags.join(' | ')
  ]);
  return { headers, data };
}

export default function FieldComplianceReportTab({ company = 'ALL', branchCode = null }) {
  const today = useMemo(() => getTodayIST(), []);
  const [preset, setPreset] = useState('today');
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [report, setReport] = useState({ rows: [], summary: null, eventsTableMissing: false, range: null });
  const [search, setSearch] = useState('');
  const [alertsOnly, setAlertsOnly] = useState(false);
  const [sortBy, setSortBy] = useState('score');
  const [sortDir, setSortDir] = useState('asc');
  const [selectedRow, setSelectedRow] = useState(null);
  const [copiedId, setCopiedId] = useState(null);

  const loadReport = useCallback(async (s = startDate, e = endDate) => {
    setLoading(true);
    setError(null);
    try {
      const res = await getFieldComplianceReport({ company, branchCode, startDate: s, endDate: e });
      if (!res?.success) {
        setError(res?.error || 'Could not load compliance report');
      } else {
        setError(null);
        setReport(res);
      }
    } catch (err) {
      setError(err?.message || 'Report fetch failed');
    } finally {
      setLoading(false);
    }
  }, [company, branchCode, startDate, endDate]);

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
  }, [company, branchCode, startDate, endDate]);

  const applyPreset = (p) => {
    setPreset(p);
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

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = (report.rows || []).filter((r) => {
      if (alertsOnly && r.status === 'GOOD' && r.alertFlags.length === 0) return false;
      if (!q) return true;
      return `${r.name} ${r.empCode || ''} ${r.phone || ''} ${r.branchCode || ''}`.toLowerCase().includes(q);
    });
    const sorted = [...list].sort((a, b) => {
      const av = a[sortBy] ?? -1;
      const bv = b[sortBy] ?? -1;
      const diff = Number(av) - Number(bv);
      return sortDir === 'asc' ? diff : -diff;
    });
    return sorted;
  }, [report.rows, search, alertsOnly, sortBy, sortDir]);

  const toggleSort = (col) => {
    if (sortBy === col) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortBy(col);
      setSortDir(col === 'score' ? 'asc' : 'desc');
    }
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
    const lines = [
      `*Field Compliance Report (${startDate}${endDate !== startDate ? ` to ${endDate}` : ''})*`,
      `Employee: ${r.name}${r.empCode ? ` (${r.empCode})` : ''}`,
      `Score: ${r.score}% (${r.status}) | Duty: ${fmtMins(r.dutyMins)}`,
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
    <div className="flex flex-col gap-3 p-3 text-ink min-h-0 flex-1">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-surface border border-solid border-line rounded-xl p-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {[['today', 'Today'], ['yesterday', 'Yesterday'], ['7d', 'Last 7 Days']].map(([id, lbl]) => (
            <button
              key={id}
              type="button"
              onClick={() => applyPreset(id)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border border-solid cursor-pointer transition-colors ${
                preset === id
                  ? 'bg-raised text-ink border-line shadow-sm'
                  : 'bg-transparent text-muted border-transparent hover:bg-raised'
              }`}
            >
              {lbl}
            </button>
          ))}
          <input
            type="date"
            value={startDate}
            onChange={(e) => { setPreset('custom'); setStartDate(e.target.value); }}
            className="px-2 py-1 rounded-lg text-xs bg-raised text-ink border border-solid border-line"
            aria-label="Start date"
          />
          <span className="text-xs text-muted">to</span>
          <input
            type="date"
            value={endDate}
            onChange={(e) => { setPreset('custom'); setEndDate(e.target.value); }}
            className="px-2 py-1 rounded-lg text-xs bg-raised text-ink border border-solid border-line"
            aria-label="End date"
          />
          <div className="relative flex items-center">
            <Search size={13} className="absolute left-2.5 text-muted pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search employee, code, branch..."
              className="pl-7 pr-2.5 py-1.5 rounded-lg text-xs bg-raised text-ink border border-solid border-line w-52"
            />
          </div>
          <button
            type="button"
            onClick={() => setAlertsOnly((v) => !v)}
            className="px-2.5 py-1.5 rounded-lg text-xs font-bold border border-solid cursor-pointer flex items-center gap-1"
            style={alertsOnly ? statusPillStyle('ALERT') : { background: 'var(--spc-raised)', color: 'var(--spc-text)', borderColor: 'var(--spc-line)' }}
          >
            <AlertTriangle size={13} />
            Alerts Only{sum?.alertsCount ? ` (${sum.alertsCount})` : ''}
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleExportExcel}
            className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-raised text-ink border border-solid border-line cursor-pointer flex items-center gap-1.5"
          >
            <FileSpreadsheet size={13} /> Excel
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-raised text-ink border border-solid border-line cursor-pointer flex items-center gap-1.5"
          >
            <Download size={13} /> CSV
          </button>
          <button
            type="button"
            onClick={() => loadReport(startDate, endDate)}
            disabled={loading}
            className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-raised text-ink border border-solid border-line cursor-pointer flex items-center gap-1.5 disabled:opacity-60"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} /> Refresh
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
            Note: <code>employee_telemetry_events</code> SQL migration abhi run nahi hua hai. Visits, Distance, Orders, Payments, Battery aur Data OFF (Buffered) exact dikh rahe hain; exact <strong>GPS OFF</strong> timestamps ke liye migration run karein.
          </span>
        </div>
      )}

      {/* KPI Strip */}
      {sum && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          {[
            ['Executives / Duty', `${sum.employees} · ${fmtMins(sum.totalDutyMins)}`, 'Active in range'],
            ['Movement', `${sum.totalDistanceKm} km`, 'Cleaned road distance'],
            ['Visits', String(sum.totalVisits), `${sum.geofenceFlagged} geofence flagged`],
            ['Orders & Payments', fmtInr(sum.totalOrderValue), `Collected ${fmtInr(sum.totalPaymentCollected)}`],
            ['GPS OFF / Data OFF', `${fmtMins(sum.totalGpsOffMins)} / ${fmtMins(sum.totalDataOffMins)}`, `Unconfirmed gap ${fmtMins(sum.totalUnconfirmedGapMins)}`],
            ['Alerts / Mock GPS', `${sum.alertsCount} alerts`, `${sum.mockGpsAlerts} mock GPS pings`]
          ].map(([label, val, sub]) => (
            <div key={label} className="bg-surface border border-solid border-line rounded-xl px-3 py-2.5">
              <div className="text-[10.5px] font-semibold uppercase tracking-wide text-muted">{label}</div>
              <div className="text-base font-extrabold text-ink tabular-nums mt-0.5">{val}</div>
              <div className="text-[11px] text-muted truncate mt-0.5">{sub}</div>
            </div>
          ))}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-solid px-3 py-2 text-xs font-semibold" style={statusPillStyle('ALERT')}>
          {error}
        </div>
      )}

      {/* Main High-Density Table */}
      <div className="bg-surface border border-solid border-line rounded-xl overflow-auto flex-1 min-h-[320px]">
        <table className="w-full text-left border-collapse min-w-[1180px]">
          <thead className="sticky top-0 z-10 bg-raised border-b border-solid border-line text-[11px] uppercase tracking-wide text-muted">
            <tr>
              <th className="px-3 py-2.5 font-bold">Employee</th>
              <th className="px-2.5 py-2.5 font-bold cursor-pointer" onClick={() => toggleSort('score')}>Score</th>
              <th className="px-2.5 py-2.5 font-bold cursor-pointer" onClick={() => toggleSort('dutyMins')}>Duty / Idle</th>
              <th className="px-2.5 py-2.5 font-bold cursor-pointer" onClick={() => toggleSort('distanceKm')}>Travel / Stops</th>
              <th className="px-2.5 py-2.5 font-bold cursor-pointer" onClick={() => toggleSort('totalVisits')}>Visits / Proof</th>
              <th className="px-2.5 py-2.5 font-bold cursor-pointer" onClick={() => toggleSort('orderValue')}>Orders / Payment</th>
              <th className="px-2.5 py-2.5 font-bold cursor-pointer" onClick={() => toggleSort('gpsOffMins')}>GPS / Data / Gap</th>
              <th className="px-2.5 py-2.5 font-bold">Battery / Power</th>
              <th className="px-2.5 py-2.5 font-bold">Network / Signal</th>
              <th className="px-2.5 py-2.5 font-bold text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line text-xs">
            {loading && !report.rows.length ? (
              <tr>
                <td colSpan={10} className="px-4 py-12 text-center text-muted">
                  <RefreshCw size={18} className="animate-spin inline mr-2" />
                  Loading 360° compliance report…
                </td>
              </tr>
            ) : filteredRows.length === 0 ? (
              <tr>
                <td colSpan={10} className="px-4 py-12 text-center text-muted">
                  No field records found for this date range and filter.
                </td>
              </tr>
            ) : (
              filteredRows.map((r) => (
                <tr
                  key={r.userId}
                  onClick={() => setSelectedRow(r)}
                  className="hover:bg-raised cursor-pointer transition-colors"
                >
                  <td className="px-3 py-2.5">
                    <div className="font-bold text-ink">{r.name}</div>
                    <div className="text-[11px] text-muted tabular-nums">
                      {[r.empCode, r.branchCode || r.company, r.apkVersionCode ? `APK v${r.apkVersionCode}` : null].filter(Boolean).join(' · ')}
                    </div>
                  </td>

                  <td className="px-2.5 py-2.5">
                    <span
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-extrabold border border-solid tabular-nums"
                      style={statusPillStyle(r.status)}
                    >
                      {r.status === 'GOOD' ? <CheckCircle2 size={11} /> : <AlertTriangle size={11} />}
                      {r.score}%
                    </span>
                    {r.alertFlags.length > 0 && (
                      <div className="text-[10.5px] text-muted mt-1 leading-tight max-w-[140px]">
                        {r.alertFlags.slice(0, 2).join(' · ')}
                      </div>
                    )}
                  </td>

                  <td className="px-2.5 py-2.5 tabular-nums">
                    <div className="font-bold text-ink">{fmtMins(r.dutyMins)}</div>
                    <div className="text-[11px] text-muted">
                      {fmtTime(r.firstPunchIn)} → {fmtTime(r.lastPunchOut)}
                    </div>
                    {(r.idleAfterPunchMins >= 20 || r.idleBeforePunchOutMins >= 30) && (
                      <div className="text-[10.5px] font-semibold" style={{ color: 'var(--spc-view-warning-text, #b45309)' }}>
                        Idle: +{r.idleAfterPunchMins}m / -{r.idleBeforePunchOutMins}m
                      </div>
                    )}
                  </td>

                  <td className="px-2.5 py-2.5 tabular-nums">
                    <div className="font-bold text-ink">{r.distanceKm} km</div>
                    <div className="text-[11px] text-muted">
                      Avg {r.avgSpeedKmh} · Top {r.topSpeedKmh} km/h
                    </div>
                    <div className="text-[10.5px] text-muted">
                      {r.unvisitedStopsCount > 0 ? `${r.unvisitedStopsCount} unvisited stop` : fmtMins(r.movingMins) + ' moving'}
                      {r.conveyanceAmount > 0 ? ` · ${fmtInr(r.conveyanceAmount)}` : ''}
                    </div>
                  </td>

                  <td className="px-2.5 py-2.5 tabular-nums">
                    <div className="font-bold text-ink">
                      {r.totalVisits} <span className="font-normal text-muted">({r.physicalVisits}P/{r.telephonicVisits}C)</span>
                    </div>
                    <div className="text-[11px] text-muted">
                      Tasks: {r.tasksCompleted}/{r.tasksAssigned} · {fmtMins(r.totalVisitMins)}
                    </div>
                    <div className="text-[10.5px]">
                      <span className="text-muted">📸 {r.photosCount} · ✍ {r.signaturesCount}</span>
                      {r.geofenceFlaggedCount > 0 && (
                        <span className="ml-1.5 font-bold" style={{ color: 'var(--spc-view-danger-text, #b91c1c)' }}>
                          ⚠ {r.geofenceFlaggedCount} flagged
                        </span>
                      )}
                    </div>
                  </td>

                  <td className="px-2.5 py-2.5 tabular-nums">
                    <div className="font-bold text-ink">{fmtInr(r.orderValue)}</div>
                    <div className="text-[11px] text-muted">
                      {r.ordersCount} ord · Paid {fmtInr(r.paymentCollected)}
                    </div>
                    <div className="text-[10.5px] text-muted">
                      {r.valuePerKm != null ? `${fmtInr(r.valuePerKm)}/km` : '—'}
                      {r.complaintsResolved + r.complaintsPending > 0 ? ` · Cmpl ${r.complaintsResolved}/${r.complaintsResolved + r.complaintsPending}` : ''}
                    </div>
                  </td>

                  <td className="px-2.5 py-2.5 tabular-nums">
                    <div className="font-bold" style={r.gpsOffMins > 0 ? { color: 'var(--spc-view-danger-text, #b91c1c)' } : undefined}>
                      GPS OFF: {fmtMins(r.gpsOffMins)}{r.gpsOffCount > 0 ? ` (×${r.gpsOffCount})` : ''}
                    </div>
                    <div className="text-[11px]" style={r.dataOffMins > 0 ? { color: 'var(--spc-view-warning-text, #b45309)' } : { color: 'var(--spc-muted)' }}>
                      Data OFF: {fmtMins(r.dataOffMins)} ({r.offlineBufferedPings} buf)
                    </div>
                    <div className="text-[10.5px] text-muted">
                      Gap: {fmtMins(r.unconfirmedGapMins)}
                      {r.mockGpsCount > 0 && (
                        <span className="ml-1 font-bold" style={{ color: 'var(--spc-view-danger-text, #b91c1c)' }}>
                          · MOCK ×{r.mockGpsCount}
                        </span>
                      )}
                    </div>
                  </td>

                  <td className="px-2.5 py-2.5 tabular-nums">
                    <div className="font-bold text-ink flex items-center gap-1">
                      {r.chargingMins > 0 && <BatteryCharging size={12} style={{ color: 'var(--spc-view-success-text, #047857)' }} />}
                      {r.batteryStartPct ?? '—'}% → {r.batteryEndPct ?? '—'}%
                    </div>
                    <div className="text-[11px] text-muted">
                      Min {r.batteryMinPct ?? '—'}% · ⚡ {fmtMins(r.chargingMins)}
                    </div>
                    {r.powerSaverMins > 0 && (
                      <div className="text-[10.5px] font-semibold" style={{ color: 'var(--spc-view-warning-text, #b45309)' }}>
                        Power Saver: {fmtMins(r.powerSaverMins)}
                      </div>
                    )}
                  </td>

                  <td className="px-2.5 py-2.5 tabular-nums">
                    {r.wifiPct != null || r.mobilePct != null ? (
                      <>
                        <div className="font-bold text-ink flex items-center gap-1">
                          <Wifi size={12} className="text-muted" />
                          M {r.mobilePct ?? 0}% · W {r.wifiPct ?? 0}%
                        </div>
                        <div className="text-[11px] text-muted">
                          Avg {r.avgSignalBars ?? '—'}/4 · Weak {fmtMins(r.weakSignalMins)}
                        </div>
                      </>
                    ) : (
                      <span className="text-[11px] text-muted">Legacy APK / No data</span>
                    )}
                  </td>

                  <td className="px-2.5 py-2.5 text-right" onClick={(e) => e.stopPropagation()}>
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => copySummaryForWhatsApp(r)}
                        title="Copy WhatsApp Summary"
                        className="p-1.5 rounded-lg bg-raised text-ink border border-solid border-line cursor-pointer"
                      >
                        {copiedId === r.userId ? <Check size={13} /> : <Copy size={13} />}
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedRow(r)}
                        className="px-2 py-1 rounded-lg bg-raised text-ink border border-solid border-line text-[11px] font-bold cursor-pointer"
                      >
                        Details
                      </button>
                    </div>
                  </td>
                </tr>
              ))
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
                  {startDate}{endDate !== startDate ? ` – ${endDate}` : ''} · Score {selectedRow.score}% · {selectedRow.distanceKm} km · {selectedRow.totalVisits} visits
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
              {/* Alerts */}
              {selectedRow.alertFlags.length > 0 && (
                <div className="rounded-xl border border-solid p-3 text-xs flex flex-wrap gap-1.5" style={statusPillStyle('ALERT')}>
                  {selectedRow.alertFlags.map((flag) => (
                    <span key={flag} className="font-bold px-2 py-0.5 rounded-md bg-surface/70">{flag}</span>
                  ))}
                </div>
              )}

              {/* Incident Timeline */}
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

              {/* Client Visits */}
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

              {/* Quick summary metrics */}
              <div className="rounded-xl border border-solid border-line bg-raised p-3 text-[11px] text-muted flex flex-wrap gap-x-3 gap-y-1 tabular-nums">
                <span className="flex items-center gap-1"><Navigation size={11} /> km/Visit: {selectedRow.kmPerVisit ?? '—'}</span>
                <span>₹/Visit: {selectedRow.costPerVisit != null ? fmtInr(selectedRow.costPerVisit) : '—'}</span>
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
