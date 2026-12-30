'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  ShieldCheck, AlertTriangle, Download, RefreshCw, Search, X,
  BatteryCharging, Battery, Wifi, Signal, MapPin, Navigation, Clock,
  CheckCircle2, Copy, Check, FileSpreadsheet, Users, Route, IndianRupee,
  ShieldAlert, Radio, ChevronRight, Zap, ArrowUpDown, Smartphone
} from 'lucide-react';
import { getFieldComplianceReport } from '@/app/actions/fieldComplianceReport';
import { formatAppVersionTag, DEFAULT_ANDROID_RELEASE_POLICY } from '@/config/appReleaseConfig';
import DateRangePicker from '@/components/common/DateRangePicker';
import { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import { TRACKING_RANGE_PRESETS, resolveTrackingDateRange } from './trackingDateRanges';

const LATEST_APK_CODE = Number(DEFAULT_ANDROID_RELEASE_POLICY?.latest_version_code || 1303);
const COMPLIANCE_DATE_PRESETS = TRACKING_RANGE_PRESETS.filter((p) => p.id !== 'last_90');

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
  return tag ? `v${tag}` : `v${code}`;
}

function formatNetType(type, validated) {
  if (type === 'wifi') return validated === false ? 'Wi-Fi (No Net)' : 'Wi-Fi';
  if (type === 'mobile') return validated === false ? 'Mobile (No Net)' : 'Mobile';
  if (type === 'ethernet') return 'Ethernet';
  if (type === 'offline') return 'Offline';
  if (type === 'vpn') return 'VPN';
  return null;
}

function getInitials(name) {
  const clean = String(name || 'FE').replace(/\s*-\s*[A-Za-z0-9_-]+$/, '').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return clean.slice(0, 2).toUpperCase() || 'FE';
}

function getStatusTheme(status) {
  if (status === 'GOOD') {
    return {
      label: 'Healthy',
      bar: 'bg-emerald-500',
      stripe: 'border-l-emerald-500',
      avatarBg: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
      pill: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
      dot: 'bg-emerald-500'
    };
  }
  if (status === 'WATCH') {
    return {
      label: 'Watch',
      bar: 'bg-amber-500',
      stripe: 'border-l-amber-500',
      avatarBg: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
      pill: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/30',
      dot: 'bg-amber-500'
    };
  }
  if (status === 'IDLE') {
    return {
      label: 'No Punch',
      bar: 'bg-slate-400',
      stripe: 'border-l-slate-300 dark:border-l-slate-600',
      avatarBg: 'bg-slate-500/12 text-slate-600 dark:text-slate-300 border-slate-400/30',
      pill: 'bg-raised text-muted border-line',
      dot: 'bg-slate-400'
    };
  }
  return {
    label: 'Alert',
    bar: 'bg-rose-500',
    stripe: 'border-l-rose-500',
    avatarBg: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
    pill: 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/30',
    dot: 'bg-rose-500'
  };
}

function statusPillStyle(status) {
  if (status === 'GOOD') return { background: 'rgba(16,185,129,0.12)', color: '#047857', borderColor: 'rgba(16,185,129,0.32)' };
  if (status === 'WATCH') return { background: 'rgba(245,158,11,0.13)', color: '#b45309', borderColor: 'rgba(245,158,11,0.34)' };
  if (status === 'IDLE') return { background: 'var(--spc-raised)', color: 'var(--spc-muted)', borderColor: 'var(--spc-line)' };
  return { background: 'rgba(239,68,68,0.12)', color: '#b91c1c', borderColor: 'rgba(239,68,68,0.32)' };
}

function buildBranchLabel(r) {
  const b = String(r.branchCode || r.company || '').trim();
  if (!b) return '';
  return b.replace('New Swan Multitech Limited ', 'NSML ').replace('All Branches', 'All Br.');
}

function EmployeeAvatar({ r, size = 'md' }) {
  const theme = getStatusTheme(r.status);
  const hasActiveAlert = r.gpsOffMins >= 15 || r.status === 'ALERT';
  const livePulse = r.activityState === 'ON_DUTY' && r.status === 'GOOD';
  const dotColor = hasActiveAlert ? 'bg-rose-500' : theme.dot;
  const dims = size === 'sm' ? 'w-8 h-8 text-[11px]' : 'w-9 h-9 text-xs';
  return (
    <div className={`relative shrink-0 ${dims} rounded-xl border border-solid font-extrabold inline-flex items-center justify-center ${theme.avatarBg}`}>
      {getInitials(r.name)}
      <span
        className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-solid border-surface ${dotColor} ${livePulse ? 'animate-pulse' : ''}`}
        title={livePulse ? 'Live On Duty' : r.status}
      />
    </div>
  );
}

function ScoreGauge({ r, compact = false }) {
  const theme = getStatusTheme(r.status);
  if (r.score == null) {
    return (
      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold border border-solid whitespace-nowrap ${theme.pill}`}>
        <Clock size={10} />
        {r.status === 'IDLE' ? 'No Punch' : 'Issue'}
      </span>
    );
  }
  return (
    <div className={`inline-flex flex-col ${compact ? 'items-end' : 'items-start'} gap-1`}>
      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-extrabold border border-solid tabular-nums whitespace-nowrap ${theme.pill}`}>
        {r.status === 'GOOD' ? <CheckCircle2 size={10} /> : <AlertTriangle size={10} />}
        {r.score}% · {theme.label}
      </span>
      <div className="w-[74px] h-1.5 rounded-full bg-raised border border-solid border-line/60 overflow-hidden">
        <div
          className={`h-full rounded-full transition-all ${theme.bar}`}
          style={{ width: `${Math.max(4, Math.min(100, Number(r.score) || 0))}%` }}
        />
      </div>
    </div>
  );
}

function BatteryMeter({ r }) {
  const pct = r.batteryEndPct ?? r.batteryStartPct;
  const isCharging = Boolean(r.latestIsCharging || r.chargingMins > 0);
  if (pct == null) {
    return <span className="text-muted text-[11px]">—</span>;
  }
  const barColor = pct >= 50 ? 'bg-emerald-500' : pct >= 25 ? 'bg-amber-500' : 'bg-rose-500';
  const textColor = pct < 25 ? 'text-rose-600 dark:text-rose-400' : 'text-ink';
  return (
    <div className="flex flex-col gap-1 tabular-nums">
      <div className="flex items-center gap-1.5">
        <div className="relative w-7 h-3 rounded-[3px] border border-solid border-muted/60 p-[1.5px] flex items-center shrink-0">
          <div className={`h-full rounded-[1.5px] ${barColor}`} style={{ width: `${Math.max(6, Math.min(100, pct))}%` }} />
          <span className="absolute -right-[3px] top-1/2 -translate-y-1/2 w-[2px] h-1.5 rounded-r bg-muted/60" />
        </div>
        <span className={`text-[11.5px] font-extrabold ${textColor}`}>
          {pct}%
        </span>
        {isCharging && <Zap size={11} className="text-emerald-600 dark:text-emerald-400 shrink-0" />}
      </div>
      <div className="flex flex-wrap items-center gap-1 text-[9.5px] text-muted leading-none">
        {r.batteryStartPct != null && r.batteryEndPct != null && r.batteryStartPct !== r.batteryEndPct && (
          <span>{r.batteryStartPct}%→{r.batteryEndPct}%</span>
        )}
        {r.chargingMins > 0 && <span className="text-emerald-600 dark:text-emerald-400 font-semibold">⚡{fmtMins(r.chargingMins)}</span>}
        {(r.powerSaverMins > 0 || r.latestPowerSaveMode) && (
          <span className="px-1.5 py-0.5 rounded bg-amber-500/12 text-amber-700 dark:text-amber-300 font-bold">
            Saver{r.powerSaverMins > 0 ? ` ${fmtMins(r.powerSaverMins)}` : ''}
          </span>
        )}
      </div>
    </div>
  );
}

function SignalBarsGraphic({ bars = 0 }) {
  const filled = Math.max(0, Math.min(4, Math.round(Number(bars) || 0)));
  const activeColor = filled >= 3 ? 'bg-emerald-500' : filled === 2 ? 'bg-amber-500' : 'bg-rose-500';
  return (
    <span className="inline-flex items-end gap-[2px] h-3 shrink-0" aria-label={`Signal ${filled} of 4`}>
      {[1, 2, 3, 4].map((lvl) => (
        <span
          key={lvl}
          className={`w-[3px] rounded-t-[1px] ${lvl <= filled ? activeColor : 'bg-muted/25'}`}
          style={{ height: `${lvl * 25}%` }}
        />
      ))}
    </span>
  );
}

function NetworkCell({ r }) {
  const latestNetLabel = formatNetType(r.latestNetworkType, r.latestInternetValidated);
  const hasPingNet = r.wifiPct != null || r.mobilePct != null;
  const apkOutdated = Boolean(r.apkVersionCode && r.apkVersionCode < LATEST_APK_CODE);

  return (
    <div className="flex flex-col gap-1 tabular-nums">
      {hasPingNet ? (
        <>
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-ink">
            <SignalBarsGraphic bars={r.avgSignalBars ?? r.latestSignalBars ?? 0} />
            <span>{r.wifiPct > r.mobilePct ? `Wi-Fi ${r.wifiPct}%` : `4G/5G ${r.mobilePct ?? 0}%`}</span>
          </div>
          <div className="text-[9.5px] text-muted leading-none">
            Avg {r.avgSignalBars ?? '—'}/4
            {r.weakSignalMins > 0 && <span className="ml-1 text-amber-600 dark:text-amber-400 font-semibold">· Weak {fmtMins(r.weakSignalMins)}</span>}
          </div>
        </>
      ) : latestNetLabel ? (
        <>
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-ink">
            {r.latestNetworkType === 'offline' ? (
              <Radio size={11} className="text-rose-500" />
            ) : (
              <SignalBarsGraphic bars={r.latestSignalBars ?? 0} />
            )}
            <span>{latestNetLabel}</span>
          </div>
          <div className="text-[9.5px] text-muted leading-none">
            {r.healthLastCheckedAt ? `Seen ${fmtTime(r.healthLastCheckedAt)}` : 'Reported'}
          </div>
        </>
      ) : (
        <span className="text-[11px] text-muted">No live signal</span>
      )}
      {apkOutdated && (
        <span className="inline-flex items-center gap-1 w-fit px-1.5 py-0.5 rounded bg-sky-500/12 text-sky-700 dark:text-sky-300 text-[9.5px] font-bold leading-none">
          <Smartphone size={9} /> Update APK
        </span>
      )}
    </div>
  );
}

function TrackingStatusCell({ r, compact = false }) {
  if (
    r.activityState === 'NOT_PUNCHED_IN' &&
    r.gpsOffMins === 0 &&
    r.dataOffMins === 0 &&
    (r.dataOffCount || 0) === 0 &&
    r.unconfirmedGapMins < 3
  ) {
    return <span className="text-muted text-[11px]">—</span>;
  }

  const hasGpsIssue = r.gpsOffMins >= 15;
  const gpsCount = Math.max(1, r.gpsOffCount || 1);
  const netCount = Math.max(1, r.dataOffCount || 1);
  const hasGapIssue = r.unconfirmedGapMins >= 45;
  const textCls = compact ? 'text-[10px]' : 'text-[10.5px]';

  return (
    <div className="flex flex-col gap-1 items-start tabular-nums">
      {r.gpsOffMins > 0 ? (
        <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md ${textCls} font-extrabold ${hasGpsIssue ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300' : 'bg-orange-500/12 text-orange-700 dark:text-orange-300'}`}>
          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${hasGpsIssue ? 'bg-rose-500' : 'bg-orange-500'}`} />
          <span>GPS Off {fmtMins(r.gpsOffMins)} ×{gpsCount}</span>
        </span>
      ) : r.latestGpsEnabled === false ? (
        <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md ${textCls} font-extrabold bg-rose-500/15 text-rose-700 dark:text-rose-300`}>
          <span className="w-1.5 h-1.5 rounded-full shrink-0 bg-rose-500" />
          <span>GPS OFF now</span>
        </span>
      ) : (
        <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md ${textCls} font-bold bg-emerald-500/10 text-emerald-700 dark:text-emerald-300`}>
          <span className="w-1.5 h-1.5 rounded-full shrink-0 bg-emerald-500" />
          <span>GPS ON</span>
        </span>
      )}

      {r.dataOffMins > 0 || (r.dataOffCount || 0) > 0 ? (
        <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md ${textCls} font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300`}>
          <span className="w-1.5 h-1.5 rounded-full shrink-0 bg-amber-500" />
          <span>
            Net Off {fmtMins(r.dataOffMins)} ×{netCount}
            {r.offlineBufferedPings > 0 ? ` (${r.offlineBufferedPings} buf)` : ''}
          </span>
        </span>
      ) : r.latestInternetOnline === false ? (
        <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md ${textCls} font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300`}>
          <span className="w-1.5 h-1.5 rounded-full shrink-0 bg-amber-500" />
          <span>Net OFF now</span>
        </span>
      ) : r.offlineBufferedPings > 0 ? (
        <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md ${textCls} font-bold bg-emerald-500/10 text-emerald-700 dark:text-emerald-300`}>
          <span className="w-1.5 h-1.5 rounded-full shrink-0 bg-emerald-500" />
          <span>Net ON · {r.offlineBufferedPings} buf</span>
        </span>
      ) : (
        <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md ${textCls} font-bold bg-emerald-500/10 text-emerald-700 dark:text-emerald-300`}>
          <span className="w-1.5 h-1.5 rounded-full shrink-0 bg-emerald-500" />
          <span>Net ON</span>
        </span>
      )}

      {r.unconfirmedGapMins >= 3 && (
        <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md ${textCls} font-bold ${hasGapIssue ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300' : 'bg-raised text-muted'}`}>
          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${hasGapIssue ? 'bg-amber-500' : 'bg-slate-400'}`} />
          <span>
            Gap {fmtMins(r.unconfirmedGapMins)}
            {(r.gapCount || 0) > 0 ? ` ×${r.gapCount}` : ''}
          </span>
        </span>
      )}
    </div>
  );
}

function buildCsvRows(rows) {
  const headers = [
    'Employee', 'Code', 'Phone', 'Branch', 'Activity State', 'Score %', 'Status',
    'Days', 'Duty Hrs', 'Punch In', 'Punch Out', 'Idle After In (m)', 'Idle Before Out (m)',
    'Distance (km)', 'Avg Speed (km/h)', 'Top Speed (km/h)', 'Moving (m)', 'Stoppage (m)', 'Unvisited Stops', 'TA/DA (INR)', 'Voucher Status',
    'Tasks Assigned', 'Tasks Completed', 'Completion %',
    'Total Visits', 'Physical', 'Telephonic', 'Visit Time (m)', 'Avg Visit (m)', 'Geofence Verified', 'Geofence Flagged', 'Photos', 'Signatures', 'km/Visit', 'INR/Visit',
    'Orders Count', 'Order Value (INR)', 'Payment Collected (INR)', 'Complaints Resolved', 'Complaints Pending', 'Value/km (INR)',
    'GPS OFF (m)', 'GPS OFF Count', 'Data OFF Buffered (m)', 'Internet OFF Count', 'Offline Pings', 'Unconfirmed Gap (m)', 'Gap Count',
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
    r.gpsOffMins, r.gpsOffCount, r.dataOffMins, r.dataOffCount ?? 0, r.offlineBufferedPings, r.unconfirmedGapMins, r.gapCount ?? 0,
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

  const [viewMode, setViewMode, isMobile] = useTableViewPreference('field_compliance_report');
  const effectiveView = isMobile ? 'tiles' : viewMode;

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [branchFilter, setBranchFilter] = useState('ALL');
  const [deviceFilter, setDeviceFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState('status');
  const [sortDir, setSortDir] = useState('asc');
  const [selectedRow, setSelectedRow] = useState(null);
  const [copiedId, setCopiedId] = useState(null);

  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const s = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}');
        if (s.defaultPageSize === 'All') return 100000;
        const n = parseInt(s.defaultPageSize, 10);
        if (Number.isFinite(n) && n > 0) return n;
      } catch {}
    }
    return 25;
  });

  useEffect(() => {
    if (!selectedRow) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setSelectedRow(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [selectedRow]);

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

  const counts = useMemo(() => {
    const all = report.rows || [];
    return {
      all: all.length,
      good: all.filter((r) => r.status === 'GOOD').length,
      watch: all.filter((r) => r.status === 'WATCH').length,
      alert: all.filter((r) => r.status === 'ALERT').length,
      idle: all.filter((r) => r.status === 'IDLE').length,
      onDuty: all.filter((r) => r.activityState !== 'NOT_PUNCHED_IN').length,
      issues: all.filter((r) => r.status === 'ALERT' || r.status === 'WATCH').length
    };
  }, [report.rows]);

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
      if (statusFilter === 'ALERTS' && r.status !== 'ALERT' && r.status !== 'WATCH') return false;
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
        const scoreDiff = (b.distanceKm || 0) - (a.distanceKm || 0);
        if (scoreDiff !== 0) return scoreDiff;
        return a.name.localeCompare(b.name);
      }
      const av = a[sortBy] ?? -1;
      const bv = b[sortBy] ?? -1;
      const diff = Number(av) - Number(bv);
      return sortDir === 'asc' ? diff : -diff;
    });
  }, [report.rows, search, statusFilter, branchFilter, deviceFilter, sortBy, sortDir]);

  const safePageSize = pageSize > 0 ? pageSize : 25;
  const totalPages = Math.max(1, Math.ceil(filteredRows.length / safePageSize));
  const clampedPage = Math.min(currentPage, totalPages);
  const paginatedRows = useMemo(() => {
    const start = (clampedPage - 1) * safePageSize;
    return filteredRows.slice(start, start + safePageSize);
  }, [filteredRows, clampedPage, safePageSize]);

  const resetPage = () => setCurrentPage(1);

  const toggleSort = (col) => {
    if (sortBy === col) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortBy(col);
      setSortDir(col === 'status' || col === 'score' ? 'asc' : 'desc');
    }
    resetPage();
  };

  const hasActiveFilters = Boolean(
    search.trim() ||
    statusFilter !== 'ALL' ||
    branchFilter !== 'ALL' ||
    deviceFilter !== 'ALL' ||
    preset !== 'today' ||
    startDate !== today ||
    endDate !== today
  );

  const clearFilters = () => {
    setSearch('');
    setStatusFilter('ALL');
    setBranchFilter('ALL');
    setDeviceFilter('ALL');
    resetPage();
    if (preset !== 'today' || startDate !== today || endDate !== today) {
      setPreset('today');
      setStartDate(today);
      setEndDate(today);
      setLoading(true);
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
    const scoreText = r.score != null ? `${r.score}% (${r.status})` : 'Not Punched In';
    const lines = [
      `*Field Compliance Report (${startDate}${endDate !== startDate ? ` to ${endDate}` : ''})*`,
      `Employee: ${r.name}`,
      `Status: ${scoreText} | Duty: ${fmtMins(r.dutyMins)}`,
      `Travel: ${r.distanceKm} km | Avg/Top: ${r.avgSpeedKmh}/${r.topSpeedKmh} km/h`,
      `Visits: ${r.totalVisits} (${r.physicalVisits} Physical, ${r.telephonicVisits} Call) | Flagged: ${r.geofenceFlaggedCount}`,
      `Orders: ${r.ordersCount} (${fmtInr(r.orderValue)}) | Payment: ${fmtInr(r.paymentCollected)}`,
      `GPS OFF: ${fmtMins(r.gpsOffMins)}${r.gpsOffCount > 0 ? ` (×${r.gpsOffCount})` : ''} | Internet OFF: ${fmtMins(r.dataOffMins)}${r.dataOffCount > 0 ? ` (×${r.dataOffCount})` : ''} | Gap: ${fmtMins(r.unconfirmedGapMins)}${r.gapCount > 0 ? ` (×${r.gapCount})` : ''}`,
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
  const avgKm = sum && sum.onDutyCount > 0 ? (Number(sum.totalDistanceKm || 0) / sum.onDutyCount).toFixed(1) : '0.0';
  const activeCount = counts.alert + counts.watch;

  return (
    <div className="flex flex-col gap-3 p-3 text-ink min-h-0 flex-1 w-full">
      {/* 1. Hero Executive KPI Strip (Clickable to filter) */}
      {sum && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {[
            {
              key: 'ON_DUTY',
              clickable: true,
              active: statusFilter === 'ON_DUTY',
              label: 'On Duty / Listed',
              val: `${counts.onDuty}`,
              valSub: `/ ${counts.all}`,
              sub: `${fmtMins(sum.totalDutyMins)} total duty`,
              Icon: Users,
              gradient: 'from-indigo-500/[0.11] via-surface to-surface',
              border: 'border-indigo-500/25',
              iconBox: 'bg-indigo-600 text-white shadow-sm shadow-indigo-500/30',
              valClass: 'text-indigo-700 dark:text-indigo-300'
            },
            {
              key: 'MOVEMENT',
              clickable: false,
              label: 'Cleaned Travel',
              val: `${sum.totalDistanceKm}`,
              valSub: 'km',
              sub: `Avg ${avgKm} km / active`,
              Icon: Route,
              gradient: 'from-emerald-500/[0.11] via-surface to-surface',
              border: 'border-emerald-500/25',
              iconBox: 'bg-emerald-600 text-white shadow-sm shadow-emerald-500/30',
              valClass: 'text-emerald-700 dark:text-emerald-300'
            },
            {
              key: 'VISITS',
              clickable: false,
              label: 'Client Visits',
              val: String(sum.totalVisits),
              valSub: '',
              sub: sum.geofenceFlagged > 0 ? `${sum.geofenceFlagged} geofence flagged` : 'Zero geofence flags',
              Icon: MapPin,
              gradient: 'from-violet-500/[0.11] via-surface to-surface',
              border: 'border-violet-500/25',
              iconBox: 'bg-violet-600 text-white shadow-sm shadow-violet-500/30',
              valClass: 'text-violet-700 dark:text-violet-300'
            },
            {
              key: 'ORDERS',
              clickable: false,
              label: 'Orders & Paid',
              val: fmtInr(sum.totalOrderValue),
              valSub: '',
              sub: `Collected ${fmtInr(sum.totalPaymentCollected)}`,
              Icon: IndianRupee,
              gradient: 'from-amber-500/[0.11] via-surface to-surface',
              border: 'border-amber-500/25',
              iconBox: 'bg-amber-500 text-white shadow-sm shadow-amber-500/30',
              valClass: 'text-amber-700 dark:text-amber-300'
            },
            {
              key: 'GPS_DATA',
              clickable: false,
              label: 'GPS / Data OFF',
              val: fmtMins(sum.totalGpsOffMins),
              valSub: `/ ${fmtMins(sum.totalDataOffMins)}`,
              sub: `Silent gap ${fmtMins(sum.totalUnconfirmedGapMins)}`,
              Icon: Radio,
              gradient: sum.totalGpsOffMins > 0 ? 'from-orange-500/[0.12] via-surface to-surface' : 'from-sky-500/[0.10] via-surface to-surface',
              border: sum.totalGpsOffMins > 0 ? 'border-orange-500/30' : 'border-sky-500/25',
              iconBox: sum.totalGpsOffMins > 0 ? 'bg-orange-500 text-white shadow-sm shadow-orange-500/30' : 'bg-sky-600 text-white shadow-sm shadow-sky-500/30',
              valClass: sum.totalGpsOffMins > 0 ? 'text-orange-700 dark:text-orange-300' : 'text-sky-700 dark:text-sky-300'
            },
            {
              key: 'ALERTS',
              clickable: true,
              active: statusFilter === 'ALERTS',
              label: 'Needs Attention',
              val: activeCount > 0 ? String(activeCount) : '0',
              valSub: activeCount > 0 ? 'staff' : '',
              sub: activeCount > 0 ? `${counts.alert} alert · ${counts.watch} watch` : 'All staff healthy',
              Icon: activeCount > 0 ? ShieldAlert : CheckCircle2,
              gradient: activeCount > 0 ? 'from-rose-500/[0.12] via-surface to-surface' : 'from-emerald-500/[0.10] via-surface to-surface',
              border: activeCount > 0 ? 'border-rose-500/30' : 'border-emerald-500/25',
              iconBox: activeCount > 0 ? 'bg-rose-600 text-white shadow-sm shadow-rose-500/30' : 'bg-emerald-600 text-white shadow-sm shadow-emerald-500/30',
              valClass: activeCount > 0 ? 'text-rose-700 dark:text-rose-300' : 'text-emerald-700 dark:text-emerald-300'
            }
          ].map(({ key, clickable, active, label, val, valSub, sub, Icon, gradient, border, iconBox, valClass }) => {
            const Tag = clickable ? 'button' : 'div';
            return (
              <Tag
                key={key}
                type={clickable ? 'button' : undefined}
                onClick={clickable ? () => {
                  setStatusFilter((prev) => (prev === key ? 'ALL' : key));
                  resetPage();
                } : undefined}
                className={`text-left bg-gradient-to-br ${gradient} border border-solid ${border} ${active ? 'ring-2 ring-indigo-500/60' : ''} rounded-2xl px-3 py-2.5 shadow-sm flex flex-col gap-1.5 min-w-0 transition-all ${clickable ? 'cursor-pointer hover:shadow-md' : ''}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-muted truncate">{label}</span>
                  <span className={`w-7 h-7 rounded-xl inline-flex items-center justify-center shrink-0 ${iconBox}`}>
                    <Icon size={14} />
                  </span>
                </div>
                <div className={`text-xl font-black tabular-nums leading-none tracking-tight ${valClass}`}>
                  {val}
                  {valSub && <span className="text-xs font-bold text-muted ml-1">{valSub}</span>}
                </div>
                <div className="text-[10.5px] font-medium text-muted truncate">{sub}</div>
              </Tag>
            );
          })}
        </div>
      )}

      {/* 2. Quick 1-Click Status Chips + Unified Toolbar */}
      <div className="bg-surface border border-solid border-line rounded-2xl p-2.5 shadow-sm flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'ALL', label: 'All Staff', count: counts.all, dot: 'bg-indigo-500', activeCls: 'bg-indigo-600 text-white border-indigo-600' },
            { id: 'GOOD', label: 'Healthy', count: counts.good, dot: 'bg-emerald-500', activeCls: 'bg-emerald-600 text-white border-emerald-600' },
            { id: 'WATCH', label: 'Watch', count: counts.watch, dot: 'bg-amber-500', activeCls: 'bg-amber-500 text-white border-amber-500' },
            { id: 'ALERT', label: 'Alert', count: counts.alert, dot: 'bg-rose-500', activeCls: 'bg-rose-600 text-white border-rose-600' },
            { id: 'IDLE', label: 'No Punch', count: counts.idle, dot: 'bg-slate-400', activeCls: 'bg-slate-600 text-white border-slate-600' }
          ].map((chip) => {
            const active = statusFilter === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => { setStatusFilter(chip.id); resetPage(); }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border border-solid cursor-pointer transition-all whitespace-nowrap ${
                  active
                    ? `${chip.activeCls} shadow-xs`
                    : 'bg-raised text-ink border-line hover:border-indigo-400/50'
                }`}
              >
                {!active && <span className={`w-2 h-2 rounded-full ${chip.dot}`} />}
                <span>{chip.label}</span>
                <span className={`px-1.5 py-0.2 rounded-full text-[10px] tabular-nums ${active ? 'bg-white/25 text-white' : 'bg-surface text-muted'}`}>
                  {chip.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-col md:flex-row md:flex-wrap md:items-center gap-2">
          <div className="relative flex items-center w-full md:flex-1 md:min-w-[200px] md:max-w-[280px]">
            <Search size={14} className="absolute left-2.5 text-muted pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => { setSearch(e.target.value); resetPage(); }}
              placeholder="Search employee, code, branch…"
              className="w-full pl-8 pr-7 py-2 md:py-1.5 rounded-xl text-xs bg-raised text-ink border border-solid border-line outline-none"
            />
            {search && (
              <button
                type="button"
                onClick={() => { setSearch(''); resetPage(); }}
                className="absolute right-2 text-muted cursor-pointer bg-transparent border-0 p-0"
                aria-label="Clear search"
              >
                <X size={12} />
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2 w-full md:w-auto">
            <select
              value={branchFilter}
              onChange={(e) => { setBranchFilter(e.target.value); resetPage(); }}
              aria-label="Filter by branch"
              className="px-2.5 py-2 md:py-1.5 rounded-xl text-xs font-semibold bg-raised text-ink border border-solid border-line cursor-pointer w-full sm:w-auto md:max-w-[180px]"
            >
              <option value="ALL">All Branches</option>
              {branchOptions.map((br) => (
                <option key={br} value={br}>{br}</option>
              ))}
            </select>

            <select
              value={deviceFilter}
              onChange={(e) => { setDeviceFilter(e.target.value); resetPage(); }}
              aria-label="Filter by device or APK"
              className="px-2.5 py-2 md:py-1.5 rounded-xl text-xs font-semibold bg-raised text-ink border border-solid border-line cursor-pointer w-full sm:w-auto"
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
                className="px-2.5 py-2 md:py-1.5 rounded-xl text-xs font-bold text-rose-600 dark:text-rose-400 bg-rose-500/10 border border-solid border-rose-500/25 cursor-pointer whitespace-nowrap w-full sm:w-auto"
              >
                Reset
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 w-full md:w-auto md:ml-auto flex-wrap">
            <div className="flex-1 sm:flex-initial min-w-[165px]">
              <DateRangePicker
                preset={preset}
                startDate={startDate}
                endDate={endDate}
                presetOptions={COMPLIANCE_DATE_PRESETS}
                rangeResolver={resolveTrackingDateRange}
                title="Compliance Report Date Range (IST · Max 31 Days)"
                onChange={(sel) => {
                  if (!sel?.startDate || !sel?.endDate) return;
                  setPreset(sel.preset || 'custom');
                  setStartDate(sel.startDate);
                  setEndDate(sel.endDate);
                  setLoading(true);
                  resetPage();
                }}
                style={{ height: 34, minHeight: 34, fontSize: 12, width: '100%' }}
              />
            </div>

            <button
              type="button"
              onClick={handleExportExcel}
              className="px-2.5 py-2 md:py-1.5 rounded-xl text-[11px] font-bold bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-solid border-emerald-500/30 cursor-pointer flex items-center gap-1 whitespace-nowrap"
            >
              <FileSpreadsheet size={13} /> Excel
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="px-2.5 py-2 md:py-1.5 rounded-xl text-[11px] font-bold bg-raised text-ink border border-solid border-line cursor-pointer flex items-center gap-1 whitespace-nowrap"
            >
              <Download size={13} /> CSV
            </button>
            <TableViewToggle view={effectiveView} onChange={setViewMode} />
          </div>
        </div>
      </div>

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

      {error && (
        <div className="rounded-xl border border-solid px-3 py-2 text-xs font-semibold" style={statusPillStyle('ALERT')}>
          {error}
        </div>
      )}

      {/* 3A. Rich Visual Cards / Tiles View (Default on Mobile, Switchable on Desktop) */}
      {effectiveView === 'tiles' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {loading && !report.rows.length ? (
            <div className="col-span-full bg-surface border border-solid border-line rounded-2xl p-10 text-center text-xs text-muted">
              <RefreshCw size={16} className="animate-spin inline mr-2" />
              Loading 360° compliance report…
            </div>
          ) : paginatedRows.length === 0 ? (
            <div className="col-span-full bg-surface border border-solid border-line rounded-2xl p-10 text-center text-xs text-muted">
              No field executives match the selected filters.
            </div>
          ) : (
            paginatedRows.map((r) => {
              const theme = getStatusTheme(r.status);
              const branchText = buildBranchLabel(r);
              const apkTag = formatApkBadge(r.apkVersionCode);
              return (
                <div
                  key={r.userId}
                  onClick={() => setSelectedRow(r)}
                  className={`bg-surface border border-solid border-line border-l-4 ${theme.stripe} rounded-2xl p-3.5 shadow-sm hover:shadow-md transition-all flex flex-col gap-3 cursor-pointer`}
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <EmployeeAvatar r={r} />
                      <div className="min-w-0">
                        <div className="text-[13.5px] font-extrabold text-ink truncate" title={r.name}>{r.name}</div>
                        <div className="flex items-center gap-1.5 mt-0.5 text-[10.5px] text-muted truncate">
                          {branchText && <span className="truncate">{branchText}</span>}
                          {apkTag && (
                            <span className="px-1.5 py-0.2 rounded bg-raised border border-solid border-line text-[9.5px] font-bold shrink-0">
                              {apkTag}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <ScoreGauge r={r} compact />
                  </div>

                  {r.alertFlags.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {r.alertFlags.map((flag) => (
                        <span
                          key={flag}
                          className="px-2 py-0.5 rounded-full text-[10px] font-bold border border-solid"
                          style={flag.startsWith('GPS OFF') || flag.startsWith('Mock') ? statusPillStyle('ALERT') : statusPillStyle('WATCH')}
                        >
                          {flag}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2 text-xs tabular-nums">
                    <div className="rounded-xl bg-indigo-500/[0.06] border border-solid border-indigo-500/15 px-2.5 py-2">
                      <div className="text-[9.5px] font-bold uppercase text-indigo-600 dark:text-indigo-300">Duty</div>
                      <div className="font-extrabold text-ink mt-0.5">
                        {r.activityState === 'NOT_PUNCHED_IN' ? <span className="text-muted font-semibold">Not Punched</span> : fmtMins(r.dutyMins)}
                      </div>
                      <div className="text-[10px] text-muted truncate">
                        {r.firstPunchIn ? `${fmtTime(r.firstPunchIn)} → ${fmtTime(r.lastPunchOut)}` : '—'}
                      </div>
                    </div>

                    <div className={`rounded-xl border border-solid px-2.5 py-2 ${r.distanceKm > 0 ? 'bg-emerald-500/[0.07] border-emerald-500/20' : 'bg-raised border-line'}`}>
                      <div className={`text-[9.5px] font-bold uppercase ${r.distanceKm > 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-muted'}`}>Travel</div>
                      <div className={`font-extrabold mt-0.5 ${r.distanceKm > 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-muted'}`}>
                        {r.distanceKm > 0 ? `${r.distanceKm} km` : '—'}
                      </div>
                      <div className="text-[10px] text-muted truncate">
                        {r.distanceKm > 0 ? `${r.avgSpeedKmh}/${r.topSpeedKmh} km/h${r.unvisitedStopsCount > 0 ? ` · ${r.unvisitedStopsCount} stop` : ''}` : 'Stationary'}
                      </div>
                    </div>

                    <div className={`rounded-xl border border-solid px-2.5 py-2 ${(r.totalVisits > 0 || r.orderValue > 0) ? 'bg-violet-500/[0.07] border-violet-500/20' : 'bg-raised border-line'}`}>
                      <div className={`text-[9.5px] font-bold uppercase ${(r.totalVisits > 0 || r.orderValue > 0) ? 'text-violet-700 dark:text-violet-300' : 'text-muted'}`}>Visits & Orders</div>
                      <div className={`font-extrabold mt-0.5 ${(r.totalVisits > 0 || r.orderValue > 0) ? 'text-ink' : 'text-muted'}`}>
                        {r.totalVisits > 0 || r.orderValue > 0 ? `${r.totalVisits} vis · ${fmtInr(r.orderValue)}` : '—'}
                      </div>
                      <div className="text-[10px] text-muted truncate">
                        {r.tasksAssigned > 0 ? `${r.tasksCompleted}/${r.tasksAssigned} tasks` : 'No tasks assigned'}
                      </div>
                    </div>

                    <div className={`rounded-xl border border-solid px-2.5 py-2 ${r.gpsOffMins > 0 ? 'bg-rose-500/[0.08] border-rose-500/25' : (r.unconfirmedGapMins >= 45 || r.dataOffMins >= 20) ? 'bg-amber-500/[0.08] border-amber-500/25' : 'bg-raised border-line'}`}>
                      <div className={`text-[9.5px] font-bold uppercase mb-1 ${r.gpsOffMins > 0 ? 'text-rose-700 dark:text-rose-300' : (r.unconfirmedGapMins >= 45 || r.dataOffMins >= 20) ? 'text-amber-700 dark:text-amber-300' : 'text-muted'}`}>Tracking</div>
                      <TrackingStatusCell r={r} compact />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-solid border-line">
                    <BatteryMeter r={r} />
                    <NetworkCell r={r} />
                  </div>

                  <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => setSelectedRow(r)}
                      className="flex-1 min-h-[36px] px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer border-0"
                    >
                      <span>View 360° Details</span>
                      <ChevronRight size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => copySummaryForWhatsApp(r)}
                      title="Copy WhatsApp Summary"
                      className="min-h-[36px] px-3 py-1.5 rounded-xl bg-raised text-ink border border-solid border-line text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      {copiedId === r.userId ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* 3B. Eye-Catchy Desktop Table View (Sticky Header, Muted Zero-Noise) */}
      {effectiveView === 'table' && (
        <div className="bg-surface border border-solid border-line rounded-2xl overflow-auto shadow-sm w-full max-h-[calc(100vh-340px)] min-h-[340px]">
          <table className="w-full text-left border-collapse min-w-[1060px]">
            <thead className="sticky top-0 z-10 bg-raised border-b border-solid border-line text-[10.5px] uppercase tracking-wider text-muted shadow-[inset_0_-1px_0_var(--spc-line)]">
              <tr>
                {[
                  { key: null, label: 'Employee', cls: 'px-3 py-2.5 min-w-[230px]' },
                  { key: 'status', label: 'Score & Status', cls: 'px-2.5 py-2.5 min-w-[130px]' },
                  { key: 'dutyMins', label: 'Duty', cls: 'px-2.5 py-2.5' },
                  { key: 'distanceKm', label: 'Travel', cls: 'px-2.5 py-2.5' },
                  { key: 'totalVisits', label: 'Visits & Orders', cls: 'px-2.5 py-2.5' },
                  { key: 'gpsOffMins', label: 'GPS / Internet / Gap', cls: 'px-2.5 py-2.5 min-w-[180px]' },
                  { key: null, label: 'Battery', cls: 'px-2.5 py-2.5 min-w-[125px]' },
                  { key: null, label: 'Network & APK', cls: 'px-2.5 py-2.5 min-w-[135px]' }
                ].map((col) => (
                  <th
                    key={col.label}
                    onClick={col.key ? () => toggleSort(col.key) : undefined}
                    className={`${col.cls} font-extrabold whitespace-nowrap ${col.key ? 'cursor-pointer hover:text-ink select-none' : ''}`}
                  >
                    <span className="inline-flex items-center gap-1">
                      {col.label}
                      {col.key && <ArrowUpDown size={11} className={sortBy === col.key ? 'text-indigo-600' : 'opacity-40'} />}
                    </span>
                  </th>
                ))}
                <th className="px-3 py-2.5 font-extrabold text-right sticky right-0 z-20 bg-raised border-l border-solid border-line whitespace-nowrap w-[108px]">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line text-xs">
              {loading && !report.rows.length ? (
                <tr>
                  <td colSpan={9} className="px-4 py-14 text-center text-muted">
                    <RefreshCw size={16} className="animate-spin inline mr-2" />
                    Loading 360° compliance report…
                  </td>
                </tr>
              ) : paginatedRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-14 text-center text-muted">
                    No field executives match the selected search or status filter.
                  </td>
                </tr>
              ) : (
                paginatedRows.map((r) => {
                  const branchText = buildBranchLabel(r);
                  const apkTag = formatApkBadge(r.apkVersionCode);
                  return (
                    <tr
                      key={r.userId}
                      onClick={() => setSelectedRow(r)}
                      className="group hover:bg-indigo-500/[0.035] cursor-pointer transition-colors"
                    >
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <EmployeeAvatar r={r} size="sm" />
                          <div className="min-w-0">
                            <div className="font-extrabold text-ink truncate text-[12.5px]" title={r.name}>{r.name}</div>
                            <div className="flex items-center gap-1.5 mt-0.5 text-[10px] text-muted">
                              {branchText && <span className="truncate max-w-[145px]" title={r.branchCode}>{branchText}</span>}
                              {apkTag && (
                                <span className="px-1.5 py-0.2 rounded bg-raised border border-solid border-line text-[9.5px] font-bold tabular-nums shrink-0">
                                  {apkTag}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="px-2.5 py-2.5 whitespace-nowrap">
                        <ScoreGauge r={r} />
                        {r.alertFlags.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1 max-w-[160px]">
                            {r.alertFlags.slice(0, 2).map((flag) => (
                              <span
                                key={flag}
                                className="px-1.5 py-0.2 rounded text-[9.5px] font-bold truncate max-w-[140px]"
                                style={flag.startsWith('GPS OFF') || flag.startsWith('Mock') ? statusPillStyle('ALERT') : statusPillStyle('WATCH')}
                                title={r.alertFlags.join(' · ')}
                              >
                                {flag}
                              </span>
                            ))}
                            {r.alertFlags.length > 2 && (
                              <span className="text-[9.5px] font-bold text-muted">+{r.alertFlags.length - 2}</span>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="px-2.5 py-2.5 tabular-nums whitespace-nowrap">
                        {r.activityState === 'NOT_PUNCHED_IN' ? (
                          <span className="text-muted text-[11px]">Not Punched</span>
                        ) : (
                          <>
                            <div className="font-extrabold text-ink">{fmtMins(r.dutyMins)}</div>
                            <div className="text-[10px] text-muted">
                              {fmtTime(r.firstPunchIn)} → {fmtTime(r.lastPunchOut)}
                            </div>
                          </>
                        )}
                      </td>

                      <td className="px-2.5 py-2.5 tabular-nums whitespace-nowrap">
                        {r.distanceKm > 0 ? (
                          <>
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 font-extrabold text-[11.5px]">
                              {r.distanceKm} km
                            </span>
                            <div className="text-[10px] text-muted mt-0.5">
                              {r.avgSpeedKmh}/{r.topSpeedKmh} km/h
                              {r.unvisitedStopsCount > 0 ? ` · ${r.unvisitedStopsCount} stop` : ''}
                            </div>
                          </>
                        ) : (
                          <span className="text-muted text-[11px]">—</span>
                        )}
                      </td>

                      <td className="px-2.5 py-2.5 tabular-nums whitespace-nowrap">
                        {r.totalVisits === 0 && r.orderValue === 0 && r.tasksAssigned === 0 ? (
                          <span className="text-muted text-[11px]">—</span>
                        ) : (
                          <>
                            <div className="font-extrabold text-ink">
                              {r.totalVisits} vis {r.orderValue > 0 && <span className="text-amber-600 dark:text-amber-400">· {fmtInr(r.orderValue)}</span>}
                            </div>
                            <div className="text-[10px] text-muted">
                              {r.physicalVisits}P/{r.telephonicVisits}C · {r.tasksCompleted}/{r.tasksAssigned} task
                              {r.geofenceFlaggedCount > 0 && <span className="ml-1 text-rose-600 font-bold">⚠{r.geofenceFlaggedCount}</span>}
                            </div>
                          </>
                        )}
                      </td>

                      <td className="px-2.5 py-2.5 tabular-nums whitespace-nowrap">
                        <TrackingStatusCell r={r} />
                      </td>

                      <td className="px-2.5 py-2.5 whitespace-nowrap">
                        <BatteryMeter r={r} />
                      </td>

                      <td className="px-2.5 py-2.5 whitespace-nowrap">
                        <NetworkCell r={r} />
                      </td>

                      <td
                        className="px-3 py-2.5 text-right sticky right-0 z-10 bg-surface group-hover:bg-raised border-l border-solid border-line whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => copySummaryForWhatsApp(r)}
                            title="Copy WhatsApp Summary"
                            className="p-1.5 rounded-lg bg-raised hover:bg-surface text-ink border border-solid border-line cursor-pointer"
                          >
                            {copiedId === r.userId ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedRow(r)}
                            className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold cursor-pointer border-0"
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
      )}

      {/* 4. Standard CRM Pagination (Outside Scroll Viewport) */}
      <StandardTablePagination
        currentPage={clampedPage}
        totalRecords={filteredRows.length}
        pageSize={safePageSize}
        onPageChange={setCurrentPage}
        onPageSizeChange={(next) => { setPageSize(next); setCurrentPage(1); }}
      />

      {/* 5. 360° Incident & Visit Drilldown Drawer (Portal above Top Navigation) */}
      {selectedRow && typeof document !== 'undefined' && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${selectedRow.name} 360 compliance details`}
          className="fixed inset-0 z-[100000] bg-slate-950/60 backdrop-blur-sm flex justify-end"
          onClick={() => setSelectedRow(null)}
        >
          <div
            className="bg-surface border-l border-solid border-line w-full max-w-lg h-[100dvh] flex flex-col shadow-2xl overflow-hidden"
            style={{
              paddingTop: 'env(safe-area-inset-top, 0px)',
              paddingBottom: 'env(safe-area-inset-bottom, 0px)'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="shrink-0 px-4 py-3 border-b border-solid border-line flex items-center justify-between gap-3 bg-gradient-to-r from-indigo-500/[0.09] via-surface to-violet-500/[0.06]">
              <div className="flex items-center gap-2.5 min-w-0">
                <EmployeeAvatar r={selectedRow} />
                <div className="min-w-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <h2 className="text-sm font-extrabold text-ink m-0 truncate">{selectedRow.name}</h2>
                    <span
                      className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-extrabold border border-solid tabular-nums shrink-0"
                      style={statusPillStyle(selectedRow.status)}
                    >
                      {selectedRow.score != null ? `${selectedRow.score}%` : 'No Punch'}
                    </span>
                  </div>
                  <div className="text-[11px] text-muted mt-0.5 tabular-nums truncate">
                    {startDate}{endDate !== startDate ? ` – ${endDate}` : ''} · {selectedRow.distanceKm} km · {selectedRow.totalVisits} visits
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRow(null)}
                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-surface border border-solid border-line text-ink text-xs font-bold inline-flex items-center gap-1 shadow-sm cursor-pointer shrink-0"
                aria-label="Close drawer"
              >
                <X size={15} />
                <span>Close</span>
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-4 flex flex-col gap-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs tabular-nums">
                <div className="rounded-xl bg-indigo-500/[0.07] border border-solid border-indigo-500/20 px-2.5 py-2">
                  <div className="text-[9.5px] font-bold uppercase text-indigo-600 dark:text-indigo-300">Duty</div>
                  <div className="font-extrabold text-ink mt-0.5">{fmtMins(selectedRow.dutyMins)}</div>
                </div>
                <div className="rounded-xl bg-emerald-500/[0.07] border border-solid border-emerald-500/20 px-2.5 py-2">
                  <div className="text-[9.5px] font-bold uppercase text-emerald-600 dark:text-emerald-300">Travel</div>
                  <div className="font-extrabold text-ink mt-0.5">{selectedRow.distanceKm} km</div>
                </div>
                <div className="rounded-xl bg-violet-500/[0.07] border border-solid border-violet-500/20 px-2.5 py-2">
                  <div className="text-[9.5px] font-bold uppercase text-violet-600 dark:text-violet-300">Visits</div>
                  <div className="font-extrabold text-ink mt-0.5">{selectedRow.totalVisits}</div>
                </div>
                <div className="rounded-xl bg-orange-500/[0.07] border border-solid border-orange-500/20 px-2.5 py-2">
                  <div className="text-[9.5px] font-bold uppercase text-orange-600 dark:text-orange-300">GPS / Data</div>
                  <div className="font-extrabold text-ink mt-0.5">{fmtMins(selectedRow.gpsOffMins)} / {fmtMins(selectedRow.dataOffMins)}</div>
                </div>
              </div>

              {selectedRow.alertFlags.length > 0 && (
                <div className="rounded-xl border border-solid p-3 text-xs flex flex-wrap gap-1.5" style={statusPillStyle('WATCH')}>
                  {selectedRow.alertFlags.map((flag) => (
                    <span key={flag} className="font-bold px-2 py-0.5 rounded-md bg-surface/80">{flag}</span>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs tabular-nums">
                <div className={`rounded-xl border border-solid px-3 py-2 ${selectedRow.gpsOffMins > 0 || selectedRow.latestGpsEnabled === false ? 'bg-rose-500/[0.08] border-rose-500/25' : 'bg-emerald-500/[0.07] border-emerald-500/20'}`}>
                  <div className={`text-[9.5px] font-bold uppercase ${selectedRow.gpsOffMins > 0 || selectedRow.latestGpsEnabled === false ? 'text-rose-700 dark:text-rose-300' : 'text-emerald-700 dark:text-emerald-300'}`}>GPS Status</div>
                  <div className="font-extrabold text-ink mt-0.5">
                    {selectedRow.gpsOffMins > 0
                      ? `GPS Off ${fmtMins(selectedRow.gpsOffMins)} (×${selectedRow.gpsOffCount || 0})`
                      : selectedRow.latestGpsEnabled === false
                        ? 'GPS OFF now'
                        : 'GPS ON · Continuous'}
                  </div>
                </div>
                <div className={`rounded-xl border border-solid px-3 py-2 ${selectedRow.dataOffMins > 0 || (selectedRow.dataOffCount || 0) > 0 || selectedRow.latestInternetOnline === false ? 'bg-amber-500/[0.08] border-amber-500/25' : 'bg-emerald-500/[0.07] border-emerald-500/20'}`}>
                  <div className={`text-[9.5px] font-bold uppercase ${selectedRow.dataOffMins > 0 || (selectedRow.dataOffCount || 0) > 0 || selectedRow.latestInternetOnline === false ? 'text-amber-700 dark:text-amber-300' : 'text-emerald-700 dark:text-emerald-300'}`}>Internet Status</div>
                  <div className="font-extrabold text-ink mt-0.5">
                    {selectedRow.dataOffMins > 0 || (selectedRow.dataOffCount || 0) > 0
                      ? `Net Off ${fmtMins(selectedRow.dataOffMins)} (×${selectedRow.dataOffCount || 0})${selectedRow.offlineBufferedPings > 0 ? ` · ${selectedRow.offlineBufferedPings} buf` : ''}`
                      : selectedRow.latestInternetOnline === false
                        ? 'Net OFF now'
                        : `Net ON · Online${selectedRow.offlineBufferedPings > 0 ? ` · ${selectedRow.offlineBufferedPings} buf` : ''}`}
                  </div>
                </div>
                <div className={`rounded-xl border border-solid px-3 py-2 ${selectedRow.unconfirmedGapMins >= 15 ? 'bg-amber-500/[0.08] border-amber-500/25' : 'bg-raised border-line'}`}>
                  <div className={`text-[9.5px] font-bold uppercase ${selectedRow.unconfirmedGapMins >= 15 ? 'text-amber-700 dark:text-amber-300' : 'text-muted'}`}>Silent Gap</div>
                  <div className={`font-extrabold mt-0.5 ${selectedRow.unconfirmedGapMins >= 15 ? 'text-ink' : 'text-muted'}`}>
                    Gap {fmtMins(selectedRow.unconfirmedGapMins)} (×{selectedRow.gapCount || 0})
                  </div>
                </div>
              </div>

              <section>
                <h3 className="text-xs font-extrabold uppercase tracking-wide text-muted mb-2 flex items-center gap-1.5">
                  <Clock size={13} /> GPS, Internet & Stoppage Timeline ({selectedRow.incidents.length})
                </h3>
                {selectedRow.incidents.length === 0 ? (
                  <div className="text-xs text-muted bg-raised border border-solid border-line rounded-xl p-3">
                    No GPS OFF, Internet OFF, Power Saver, or unvisited long-stop incidents recorded.
                  </div>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    {selectedRow.incidents.map((it, idx) => (
                      <div
                        key={`${it.type}-${idx}`}
                        className="rounded-xl border border-solid px-3 py-2 text-xs flex items-center justify-between gap-2"
                        style={
                          it.tone === 'critical'
                            ? statusPillStyle('ALERT')
                            : it.tone === 'warning'
                              ? statusPillStyle('WATCH')
                              : { background: 'var(--spc-raised)', color: 'var(--spc-text)', borderColor: 'var(--spc-line)' }
                        }
                      >
                        <div className="min-w-0">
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
                            {v.paymentCollected > 0 && <span className="font-bold text-emerald-700 dark:text-emerald-300">Paid: {fmtInr(v.paymentCollected)}</span>}
                            {v.geofenceFlagged && <span className="font-bold text-rose-600 dark:text-rose-400">⚠ Geofence Flagged</span>}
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
                <span>APK {formatApkBadge(selectedRow.apkVersionCode) || 'None'}</span>
                <span>Permission: {selectedRow.locationMode}</span>
                <span>Battery Unrestricted: {selectedRow.batteryUnrestricted === true ? 'Yes' : selectedRow.batteryUnrestricted === false ? 'No' : 'Unknown'}</span>
              </div>
            </div>

            <div className="shrink-0 px-4 py-3 border-t border-solid border-line bg-raised flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => copySummaryForWhatsApp(selectedRow)}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-surface text-ink border border-solid border-line text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {copiedId === selectedRow.userId ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                <span>{copiedId === selectedRow.userId ? 'Copied!' : 'Copy WhatsApp'}</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedRow(null)}
                className="min-h-[40px] px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer border-0"
              >
                Close
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
