'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  ShieldCheck, AlertTriangle, Download, RefreshCw, Search, X,
  BatteryCharging, Battery, Wifi, Signal, MapPin, Navigation, Clock,
  CheckCircle2, Copy, Check, FileSpreadsheet, Users, Route, IndianRupee,
  ShieldAlert, Radio, ChevronRight, Zap, ArrowUpDown, Smartphone, Columns3, ListFilter, Plus
} from 'lucide-react';
import { getFieldComplianceReport } from '@/app/actions/fieldComplianceReport';
import { formatAppVersionTag, DEFAULT_ANDROID_RELEASE_POLICY } from '@/config/appReleaseConfig';
import DateRangePicker from '@/components/common/DateRangePicker';
import { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import useTableColumnResize, { ColumnResizer } from '@/utils/tableColumnResize';
import ColumnSelectorModal from '@/components/TableControls/ColumnSelectorModal';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import { ExportSplitButton, useDataPowers } from '@/components/common/TableDataActions';
import { TRACKING_RANGE_PRESETS, resolveTrackingDateRange } from './trackingDateRanges';

const LATEST_APK_CODE = Number(DEFAULT_ANDROID_RELEASE_POLICY?.latest_version_code || 1303);
const COMPLIANCE_DATE_PRESETS = TRACKING_RANGE_PRESETS.filter((p) => p.id !== 'last_90');

const TRACKING_COLUMNS = [
  ['dataOffSeconds', 'Internet Status', 165, 150, true],
  ['gpsOffSeconds', 'GPS Status', 174, 135, true],
  ['unconfirmedGapMins', 'Tracking Status', 210, 160, true],
  ['warningCount', 'Warnings', 165, 132, true]
];
const REPORT_COLUMNS = [
  ['name', 'Employee', 250, 190, false],
  ['status', 'Score & Status', 178, 158, true],
  ['dutyMins', 'Duty', 164, 144, true],
  ['distanceKm', 'Travel', 140, 120, true],
  ['totalVisits', 'Visits & Orders', 156, 145, true],
  ...TRACKING_COLUMNS,
  ['battery', 'Battery', 178, 156, false],
  ['network', 'Network & APK', 157, 140, false]
];
const DEFAULT_WIDTHS = Object.fromEntries(REPORT_COLUMNS.map(([key, , width]) => [key, width]));
const MIN_WIDTHS = Object.fromEntries(REPORT_COLUMNS.map(([key, , , min]) => [key, min]));
const ACTIONS_MIN = 136;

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
      <div className={`inline-flex flex-col ${compact ? 'items-end' : 'items-start'} gap-1`}>
        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold border border-solid ${theme.pill}`}>
          <Clock size={10} /> {theme.label}
        </span>
        {r.status !== 'IDLE' && <span className="text-[10px] text-muted">{coverageText(r)} coverage</span>}
      </div>
    );
  }
  return (
    <div className={`inline-flex flex-col ${compact ? 'items-end' : 'items-start'} gap-1`}>
      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-extrabold border border-solid tabular-nums whitespace-nowrap ${theme.pill}`}>
        {r.status === 'GOOD' ? <CheckCircle2 size={10} /> : <AlertTriangle size={10} />}
        {r.score}% · {theme.label}
      </span>
      <span className="text-[10px] text-muted">{coverageText(r)} coverage</span>
      <div className="w-[74px] h-1.5 rounded-full bg-raised border border-solid border-line/60 overflow-hidden">
        <div
          className={`h-full rounded-full transition-all ${theme.bar}`}
          style={{ width: `${Math.max(0, Math.min(100, Number(r.score) || 0))}%` }}
        />
      </div>
    </div>
  );
}

function BatteryMeter({ r }) {
  const pct = r.batteryEndPct ?? r.batteryStartPct;
  const isCharging = r.latestIsCharging === true;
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
  const hasPingNet = r.wifiPct > 0 || r.mobilePct > 0;
  const apkOutdated = Boolean(r.apkVersionCode && r.apkVersionCode < LATEST_APK_CODE);

  return (
    <div className="flex flex-col gap-1 tabular-nums">
      {hasPingNet ? (
        <>
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-ink">
            <SignalBarsGraphic bars={r.avgSignalBars ?? r.latestSignalBars ?? 0} />
            <span>{r.wifiPct > r.mobilePct ? `Wi-Fi ${r.wifiPct}%` : `Mobile ${r.mobilePct ?? 0}%`}</span>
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
        <span className="text-[11px] text-muted">Network unknown</span>
      )}
      {apkOutdated && (
        <span className="inline-flex items-center gap-1 w-fit px-1.5 py-0.5 rounded bg-sky-500/12 text-sky-700 dark:text-sky-300 text-[9.5px] font-bold leading-none">
          <Smartphone size={9} /> Update APK
        </span>
      )}
    </div>
  );
}

function fmtSeconds(seconds) {
  if (seconds == null) return '—';
  const mins = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return mins ? fmtMins(mins) + (rest ? ' ' + rest + 's' : '') : rest + 's';
}

const stateText = value => value == null ? 'Unknown' : value ? 'ON' : 'OFF';
const travelText = r => r.distanceKm == null ? '—' : r.distanceKm + ' km';
const coverageText = r => r.coveragePct == null ? '—' : r.coveragePct + '%';
const dispatchText = r => 'GPS ' + r.gpsDispatches + ' · Tracking employee ' + r.employeeDispatches +
  ' · Team ' + r.teamDispatches + (r.failedDispatches ? ' · Failed/partial ' + r.failedDispatches : '');

const internetText = r => r.latestInternetOnline == null && r.recentUpload
  ? 'Recent upload' : stateText(r.latestInternetOnline);
const trackingTone = {
  Live: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  Delayed: 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
  Missing: 'bg-rose-500/10 text-rose-700 dark:text-rose-300'
};

function TrackingStatusCell({ r, kind }) {
  if (r.activityState === 'NOT_PUNCHED_IN') return <span className="text-muted">—</span>;
  const onDuty = r.activityState === 'ON_DUTY';
  const stack = 'flex flex-col items-start gap-1 text-[11px] tabular-nums leading-snug';
  if (kind === 'warningCount') {
    if (!r.warningCount) return <span className="text-muted text-[11px]">None recorded</span>;
    const unconfirmed = r.incidents.filter(it => it.result === 'Unconfirmed').length;
    return (
      <div className={stack}>
        {r.gpsDispatches > 0 && <span>GPS sent {r.gpsDispatches}</span>}
        {(r.employeeDispatches > 0 || r.teamDispatches > 0) && (
          <>
            <span className="font-semibold">Tracking sent</span>
            <span>Employee {r.employeeDispatches} · Team {r.teamDispatches}</span>
          </>
        )}
        {r.failedDispatches > 0 && <span className="text-amber-600">Failed/partial {r.failedDispatches}</span>}
        {unconfirmed > 0 && <span className="text-muted">Unconfirmed {unconfirmed}</span>}
      </div>
    );
  }
  if (kind === 'unconfirmedGapMins') {
    return (
      <div className={stack}>
        <span className={`rounded-md px-1.5 py-0.5 font-bold ${trackingTone[r.trackingStatus] || 'bg-raised text-muted'}`}>
          {r.trackingStatus}
        </span>
        {onDuty && <span className="text-muted">Last live fix {r.lastLiveFixAt ? fmtDateTime(r.lastLiveFixAt) : 'not received'}</span>}
        {onDuty && ['Delayed', 'Missing'].includes(r.trackingStatus) && (
          <span className="font-semibold">No live fix for {fmtSeconds(r.liveGapSeconds)}</span>
        )}
        {r.lastPingAt && r.lastPingAt !== r.lastLiveFixAt && (
          <span className="text-muted">Last recorded {fmtDateTime(r.lastPingAt)}</span>
        )}
        {r.gapCount > 0 && <span>Recorded gaps {fmtMins(r.unconfirmedGapMins)} ×{r.gapCount}</span>}
      </div>
    );
  }
  const gps = kind === 'gpsOffSeconds';
  const enabled = gps ? r.latestGpsEnabled : r.latestInternetOnline;
  const seconds = gps ? r.gpsOffSeconds : r.dataOffSeconds;
  const count = gps ? r.gpsOffCount : r.dataOffCount;
  const tone = enabled == null ? 'bg-raised text-muted' : enabled ? trackingTone.Live : trackingTone.Missing;
  return (
    <div className={stack}>
      {onDuty && (
        <span className={`rounded-md px-1.5 py-0.5 font-bold ${tone}`}>
          {gps ? 'GPS ' + stateText(enabled) : enabled == null && r.recentUpload ? 'Recent upload' : 'Net ' + stateText(enabled)}
        </span>
      )}
      {gps && onDuty && <span className="text-muted">Device {fmtDateTime(r.healthLastCheckedAt)}</span>}
      {!gps && onDuty && r.lastUploadAt && <span className="text-muted">Upload {fmtDateTime(r.lastUploadAt)}</span>}
      {count > 0 || seconds > 0 ? (
        <span className="font-semibold text-ink">Period OFF {seconds ? fmtSeconds(seconds) : 'observed'} ×{count}</span>
      ) : !onDuty ? <span className="text-muted">No recorded outage</span> : null}
      {!gps && r.offlineBufferedPings > 0 && <span className="text-muted">{r.offlineBufferedPings} delayed readings</span>}
    </div>
  );
}

function WarningDetails({ events }) {
  if (!events.length) return null;
  const stages = new Map();
  for (const item of events) {
    if (item.result === 'Sent' || item.result === 'Partial') {
      stages.set(item.label, (stages.get(item.label) || 0) + 1);
    }
  }
  return (
    <section className="text-xs">
      <h3 className="font-bold text-ink mb-2">Warning history</h3>
      <div className="flex flex-wrap gap-1.5">
        {[...stages].map(([label, count]) => (
          <span key={label} className="bg-raised text-ink px-2 py-1 rounded-md">{label} ×{count}</span>
        ))}
      </div>
      <p className="text-muted my-2">Warnings use live fixes. Late readings can fill recorded gaps after a warning was sent.</p>
      <details className="rounded-xl border border-solid border-line p-2">
        <summary className="cursor-pointer font-semibold">All dispatch records ({events.length})</summary>
        <div className="max-h-60 overflow-auto divide-y divide-line">
          {events.map((it, i) => (
            <div key={i} className="flex flex-wrap justify-between gap-1 py-2">
              <span>{it.label}</span><time className="text-muted">{fmtDateTime(it.startTime)}</time>
              <span className="font-semibold">{it.result}</span>
            </div>
          ))}
        </div>
      </details>
    </section>
  );
}

function TrackingCards({ r }) {
  return TRACKING_COLUMNS.map(([key, label]) => (
    <div key={key} className="min-w-0 rounded-xl border border-solid border-line bg-raised px-2.5 py-2">
      <div className="text-[9.5px] font-bold uppercase text-muted mb-1">{label}</div>
      <TrackingStatusCell r={r} kind={key} />
    </div>
  ));
}

function buildCsvRows(rows) {
  const headers = [
    'Employee', 'Code', 'Phone', 'Branch', 'Activity State', 'Score %', 'Status',
    'Days', 'Duty Hrs', 'Punch In', 'Punch Out', 'Idle After In (m)', 'Idle Before Out (m)',
    'Distance (km)', 'Avg Speed (km/h)', 'Top Speed (km/h)', 'Moving (m)', 'Stoppage (m)', 'Unvisited Stops', 'TA/DA (INR)', 'Voucher Status',
    'Tasks Assigned', 'Tasks Completed', 'Completion %',
    'Total Visits', 'Physical', 'Telephonic', 'Visit Time (m)', 'Avg Visit (m)', 'Geofence Verified', 'Geofence Flagged', 'Photos', 'Signatures', 'km/Visit', 'INR/Visit',
    'Orders Count', 'Order Value (INR)', 'Payment Collected (INR)', 'Complaints Resolved', 'Complaints Pending', 'Value/km (INR)',
    'GPS OFF (m)', 'GPS OFF Count', 'Internet OFF (m)', 'Internet OFF Count', 'Delayed readings', 'Unconfirmed Gap (m)', 'Gap Count',
    'Coverage %', 'GPS OFF (s)', 'Internet OFF (s)', 'GPS at report time', 'Internet at report time',
    'Tracking Status', 'Last live fix (IST)', 'Last upload (IST)', 'Live fix age or wait (s)', 'Warning records',
    'Last recorded fix (IST)', 'Last device report (IST)', 'GPS sent (combined)', 'Tracking employee sent', 'Tracking team sent', 'Failed or partial',
    'Dispatch history (IST)', 'Batt Start %', 'Batt Min %', 'Batt End %', 'Charging (m)', 'Power Saver (m)',
    'Wi-Fi %', 'Mobile %', 'Avg Signal Bars', 'Weak Signal (m)', 'Latest Network', 'Latest Bars', 'Mock GPS', 'APK Version', 'Permission Mode', 'Alerts'
  ];
  const data = rows.map((r) => [
    r.name, r.empCode || '', r.phone || '', r.branchCode || '', r.activityState || '', r.score ?? '', r.status,
    r.daysPresent, (r.dutyMins / 60).toFixed(2), fmtTime(r.firstPunchIn), fmtTime(r.lastPunchOut), r.idleAfterPunchMins, r.idleBeforePunchOutMins,
    r.distanceKm ?? '', r.distanceKm == null ? '' : r.avgSpeedKmh, r.distanceKm == null ? '' : r.topSpeedKmh, r.movingMins, r.stationaryMins, r.unvisitedStopsCount, r.conveyanceAmount, r.voucherStatus,
    r.tasksAssigned, r.tasksCompleted, r.taskCompletionPct ?? '',
    r.totalVisits, r.physicalVisits, r.telephonicVisits, r.totalVisitMins, r.avgVisitMins, r.geofenceVerifiedCount, r.geofenceFlaggedCount, r.photosCount, r.signaturesCount, r.kmPerVisit ?? '', r.costPerVisit ?? '',
    r.ordersCount, r.orderValue, r.paymentCollected, r.complaintsResolved, r.complaintsPending, r.valuePerKm ?? '',
    r.gpsOffMins, r.gpsOffCount, r.dataOffMins, r.dataOffCount ?? 0, r.offlineBufferedPings, r.unconfirmedGapMins, r.gapCount ?? 0,
    r.coveragePct ?? '', r.gpsOffSeconds, r.dataOffSeconds, stateText(r.latestGpsEnabled), internetText(r),
    r.trackingStatus, fmtDateTime(r.lastLiveFixAt), fmtDateTime(r.lastUploadAt), r.liveGapSeconds ?? '', r.warningCount,
    fmtDateTime(r.lastPingAt), fmtDateTime(r.healthLastCheckedAt), r.gpsDispatches, r.employeeDispatches, r.teamDispatches, r.failedDispatches,
    r.incidents.filter(it => it.type === 'DISPATCH').map(it => [fmtDateTime(it.startTime), it.label, it.result].join(' ')).join(' | '),
    r.batteryStartPct ?? '', r.batteryMinPct ?? '', r.batteryEndPct ?? '', r.chargingMins, r.powerSaverMins,
    r.wifiPct ?? '', r.mobilePct ?? '', r.avgSignalBars ?? '', r.weakSignalMins, formatNetType(r.latestNetworkType, r.latestInternetValidated) || 'Unknown', r.latestSignalBars ?? '', r.mockGpsCount, formatApkBadge(r.apkVersionCode) || '', r.locationMode, r.alertFlags.join(' | ')
  ]);
  return { headers, data };
}

const COLUMN_STORAGE = 'field_compliance_report_columns_v1';
const optionalKeys = REPORT_COLUMNS.slice(1).map(([key]) => key);
const columnByKey = new Map(REPORT_COLUMNS.map(col => [col[0], col]));

function normalizeLayout(saved) {
  if (!Array.isArray(saved?.order) || !Array.isArray(saved.visible)) {
    return { order: optionalKeys, visible: optionalKeys };
  }
  const known = saved.order.filter(key => optionalKeys.includes(key));
  const order = [...new Set([...known, ...optionalKeys])];
  // New report columns start visible even when loading an older layout.
  return { order, visible: order.filter(key => !known.includes(key) || saved.visible.includes(key)) };
}

function readLayout() {
  try {
    return normalizeLayout(JSON.parse(localStorage.getItem(COLUMN_STORAGE)));
  } catch {
    return normalizeLayout();
  }
}

const EMPTY_FILTER = { mode: 'AND', rules: [] };
const fields = {
  internet: { label: 'Internet Status', choices: ['ON', 'OFF', 'Recent upload', 'Unknown'],
    read: r => r.activityState === 'ON_DUTY' ? internetText(r) : null },
  gps: { label: 'GPS Status', choices: ['ON', 'OFF', 'Unknown'],
    read: r => r.activityState === 'ON_DUTY' ? stateText(r.latestGpsEnabled) : null },
  trackingStatus: { label: 'Tracking Status', choices: ['Live', 'Delayed', 'Missing', 'Waiting', 'Unknown', 'Completed', 'No Punch'] },
  liveGapSeconds: { label: 'Live fix age / wait (min)', minutes: true },
  unconfirmedGapMins: { label: 'Recorded gap (min)' },
  dataOffSeconds: { label: 'Internet OFF (min)', minutes: true },
  gpsOffSeconds: { label: 'GPS OFF (min)', minutes: true },
  offlineBufferedPings: { label: 'Delayed readings' },
  warningCount: { label: 'Warning records' },
  gpsDispatches: { label: 'GPS sent' },
  employeeDispatches: { label: 'Tracking sent to employee' },
  teamDispatches: { label: 'Tracking sent to team' },
  failedDispatches: { label: 'Failed / partial sends' },
  status: { label: 'Status', choices: ['Healthy', 'Watch', 'Alert', 'No Punch'], read: r => getStatusTheme(r.status).label },
  score: { label: 'Score (%)' },
  coveragePct: { label: 'Coverage (%)' },
  name: { label: 'Employee', text: true },
  empCode: { label: 'Employee code', text: true },
  branchCode: { label: 'Branch', text: true },
  dutyMins: { label: 'Duty (min)' },
  distanceKm: { label: 'Travel (km)' },
  totalVisits: { label: 'Visits' },
  orderValue: { label: 'Order value (₹)' },
  batteryEndPct: { label: 'Last battery (%)' },
  network: { label: 'Latest network', text: true, read: r => formatNetType(r.latestNetworkType, r.latestInternetValidated) },
  apk: { label: 'APK version', text: true, read: r => formatApkBadge(r.apkVersionCode) }
};

const comparisons = { is: 'is', not: 'is not' };
const textOps = { contains: 'contains', starts: 'starts with', ...comparisons };
const numberOps = { gte: '≥', lte: '≤', eq: '=', gt: '>', lt: '<', between: 'between' };
const operators = field => field.choices ? comparisons : field.text ? textOps : numberOps;
const newRule = (key = 'internet') => ({ key, op: Object.keys(operators(fields[key]))[0], value: '', end: '' });

function validRule({ key, op, value, end }) {
  const field = fields[key];
  if (!value.trim() || !Object.hasOwn(operators(field), op)) return false;
  if (field.choices) return field.choices.includes(value);
  if (field.text) return true;
  return Number.isFinite(Number(value)) && (op !== 'between' ||
    (end.trim() !== '' && Number.isFinite(Number(end)) && Number(end) >= Number(value)));
}

function matchesRule(row, { key, op, value, end }) {
  const field = fields[key];
  const raw = field.read ? field.read(row) : row[key];
  if (raw == null || String(raw).trim() === '') return false;
  if (field.text || field.choices) {
    const actual = String(raw).trim().toLowerCase();
    const expected = value.trim().toLowerCase();
    if (op === 'contains') return actual.includes(expected);
    if (op === 'starts') return actual.startsWith(expected);
    return op === 'is' ? actual === expected : actual !== expected;
  }
  const actual = Number(raw) / (field.minutes ? 60 : 1);
  const n = Number(value);
  switch (op) {
    case 'gte': return actual >= n;
    case 'lte': return actual <= n;
    case 'gt': return actual > n;
    case 'lt': return actual < n;
    case 'eq': return actual === n;
    case 'between': return actual >= n && actual <= Number(end);
    default: return false;
  }
}

function matchesAdvanced(row, { mode, rules }) {
  if (!rules.length) return true;
  return mode === 'OR' ? rules.some(rule => matchesRule(row, rule)) : rules.every(rule => matchesRule(row, rule));
}

function ReportDialog({ title, onClose, children }) {
  const ref = React.useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={onClose}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
      className="m-auto max-w-[94vw] max-h-[90dvh] p-0 border-0 rounded-2xl bg-surface text-ink shadow-2xl backdrop:bg-black/40">
      {children}
    </dialog>
  );
}

const toolButton = 'inline-flex items-center justify-center gap-1.5 rounded-xl border border-solid border-line bg-raised text-ink px-2.5 py-2 md:py-1.5 text-xs font-semibold cursor-pointer hover:border-indigo-400';
const ruleInput = 'w-full min-w-0 rounded-lg border border-solid border-line bg-raised text-ink p-2 text-xs';

function AdvancedFilter({ initial, onApply, onClose }) {
  const [mode, setMode] = useState(initial.mode);
  const [rules, setRules] = useState(() => initial.rules.length ? initial.rules : [newRule()]);
  const update = (index, patch) => setRules(prev => prev.map((rule, i) => i === index ? { ...rule, ...patch } : rule));
  const valid = rules.every(validRule);
  return (
    <ReportDialog title="Advanced Multi-Column Filter" onClose={onClose}>
      <form className="w-[720px] max-w-[94vw] flex flex-col max-h-[90dvh] text-xs"
        onSubmit={e => { e.preventDefault(); if (valid) onApply({ mode, rules }); }}>
        <div className="flex items-center justify-between p-4 border-b border-solid border-line">
          <h3 className="text-sm font-bold flex items-center gap-2"><ListFilter size={16} /> Advanced Multi-Column Filter</h3>
          <button type="button" aria-label="Close filters" onClick={onClose}><X size={17} /></button>
        </div>
        <div className="p-4 space-y-3 overflow-y-auto">
          <label className="flex items-center gap-2 font-semibold">Match
            <select className={toolButton} value={mode} onChange={e => setMode(e.target.value)}>
              <option value="AND">All conditions (AND)</option>
              <option value="OR">Any condition (OR)</option>
            </select>
          </label>
          {rules.map(({ key, op, value, end }, i) => (
            <div key={i} className="grid grid-cols-[1fr_1fr_auto] sm:grid-cols-[2fr_1fr_2fr_auto] items-center gap-2 rounded-xl border border-solid border-line p-2">
              <select aria-label={'Column ' + (i + 1)} className={ruleInput} value={key} onChange={e => update(i, newRule(e.target.value))}>
                {Object.entries(fields).map(([k, field]) => <option key={k} value={k}>{field.label}</option>)}
              </select>
              <select aria-label={'Comparison ' + (i + 1)} className={ruleInput} value={op} onChange={e => update(i, { op: e.target.value })}>
                {Object.entries(operators(fields[key])).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
              </select>
              <div className="flex gap-2 col-span-3 sm:col-span-1">
                {fields[key].choices ? (
                  <select className={ruleInput} aria-label={'Value ' + (i + 1)} value={value} onChange={e => update(i, { value: e.target.value })}>
                    <option value="">Select value</option>
                    {fields[key].choices.map(choice => <option key={choice}>{choice}</option>)}
                  </select>
                ) : (
                  <input className={ruleInput} aria-label={'Value ' + (i + 1)} placeholder={op === 'between' ? 'Min' : 'Value'}
                    type={fields[key].text ? 'text' : 'number'} step="any" value={value} onChange={e => update(i, { value: e.target.value })} />
                )}
                {op === 'between' && <input className={ruleInput} aria-label={'Maximum ' + (i + 1)} type="number" step="any"
                  placeholder="Max" value={end} onChange={e => update(i, { end: e.target.value })} />}
              </div>
              <button type="button" aria-label={'Remove condition ' + (i + 1)} className="row-start-1 col-start-3 sm:col-start-4 p-1 text-muted hover:text-rose-600"
                onClick={() => setRules(rules.filter((_, index) => index !== i))}><X size={15} /></button>
            </div>
          ))}
          <button type="button" className={toolButton} onClick={() => setRules([...rules, newRule()])}><Plus size={14} /> Add condition</button>
          {!valid && <p className="text-muted">Fill in each value. For a range, enter the smaller number first.</p>}
        </div>
        <div className="flex items-center gap-2 p-3 border-t border-solid border-line">
          <button type="button" className="mr-auto text-rose-600 font-semibold" onClick={() => onApply(EMPTY_FILTER)}>Clear filters</button>
          <button type="button" className={toolButton} onClick={onClose}>Cancel</button>
          <button type="submit" disabled={!valid} className="rounded-xl bg-indigo-600 text-white font-bold px-3 py-2 disabled:opacity-40">Apply</button>
        </div>
      </form>
    </ReportDialog>
  );
}

function ReportCell({ column, r }) {
  switch (column) {
    case 'status':
      return (
        <td className="px-2.5 py-2.5">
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
      );
    case 'dutyMins':
      return (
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
      );
    case 'distanceKm':
      return (
        <td className="px-2.5 py-2.5 tabular-nums whitespace-nowrap">
          {r.distanceKm != null ? (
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
      );
    case 'totalVisits':
      return (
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
      );
    case 'battery':
      return (
        <td className="px-2.5 py-2.5">
          <BatteryMeter r={r} />
        </td>
      );
    case 'network':
      return (
        <td className="px-2.5 py-2.5">
          <NetworkCell r={r} />
        </td>
      );
    default:
      return <td className="px-2.5 py-2.5"><TrackingStatusCell r={r} kind={column} /></td>;
  }
}

export default function FieldComplianceReportTab({ company = 'ALL', branchCode = null, refreshKey = 0 }) {
  const { canExport } = useDataPowers();
  const today = getTodayIST();
  const [preset, setPreset] = useState('today');
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  // Refresh changes when we fetch, not which report the user is viewing.
  const requestKey = JSON.stringify([company, branchCode, startDate, endDate]);
  const [snapshot, setSnapshot] = useState(null);
  const report = snapshot?.key === requestKey ? snapshot : { rows: [] };
  const ready = report.success === true;
  const refreshing = ready && report.refreshKey !== refreshKey;
  const error = report.error;

  const [viewMode, setViewMode, isMobile] = useTableViewPreference('field_compliance_report');
  const { colWidths, resizingCol, handleResizeStart, resetColWidth, resetAllColWidths } = useTableColumnResize(
    'field_compliance_report_widths', DEFAULT_WIDTHS, MIN_WIDTHS);
  const widthFor = key => Math.max(MIN_WIDTHS[key], Number(colWidths[key]) || DEFAULT_WIDTHS[key]);
  const [tool, setTool] = useState('');
  const [advanced, setAdvanced] = useState(EMPTY_FILTER);
  const [layout, setLayout] = useState(readLayout);
  const [storageError, setStorageError] = useState(false);
  const visibleColumns = [REPORT_COLUMNS[0], ...layout.visible.map(key => columnByKey.get(key))];
  const saveLayout = (visible, columns) => {
    const next = columns ? normalizeLayout({ visible, order: columns.map(c => c.key) }) : normalizeLayout();
    setLayout(next);
    if (!columns) resetAllColWidths();
    try {
      if (columns) localStorage.setItem(COLUMN_STORAGE, JSON.stringify(next));
      else localStorage.removeItem(COLUMN_STORAGE);
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
  };
  const totalTableMinWidth = visibleColumns.reduce((sum, [key]) => sum + widthFor(key), ACTIONS_MIN);
  const effectiveView = isMobile ? 'tiles' : viewMode;

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [branchFilter, setBranchFilter] = useState('ALL');
  const [deviceFilter, setDeviceFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState('status');
  const [sortDir, setSortDir] = useState('asc');
  const [selection, setSelection] = useState(null);
  const selectedRow = selection?.key === requestKey ? report.rows.find(r => r.userId === selection.userId) : null;
  const setSelectedRow = row => setSelection(row ? { key: requestKey, userId: row.userId } : null);
  const timeline = selectedRow?.incidents.filter(it => it.type !== 'DISPATCH') || [];
  const dispatches = selectedRow?.incidents.filter(it => it.type === 'DISPATCH') || [];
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
      if (e.key === 'Escape') setSelection(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [selectedRow]);

  useEffect(() => {
    let cancelled = false;
    let pending = false;
    const auto = startDate <= today && endDate >= today;
    const load = async () => {
      if (cancelled || pending || (auto && document.hidden)) return;
      const currentDay = getTodayIST();
      if (preset === 'today' && startDate !== currentDay) {
        setStartDate(currentDay);
        setEndDate(currentDay);
        return;
      }
      pending = true;
      try {
        const res = await getFieldComplianceReport({ company, branchCode, startDate, endDate });
        if (cancelled) return;
        if (!res?.success || !Array.isArray(res.rows) || !res.summary) {
          throw new Error(res?.error || 'Could not load compliance report');
        }
        setSnapshot({ ...res, key: requestKey, refreshKey });
      } catch (err) {
        if (cancelled) return;
        const message = err?.message || 'Report fetch failed';
        const accessLost = /unauthorized|forbidden|missing tenant assignment|permission denied|access denied|session expired|\b40[13]\b/i.test(message);
        setSnapshot(previous => {
          if (!accessLost && previous?.key === requestKey && previous.success) {
            return { ...previous, refreshKey, error: message };
          }
          return { key: requestKey, refreshKey, rows: [], error: message };
        });
      } finally {
        pending = false;
      }
    };
    void load();
    const timer = auto ? window.setInterval(load, 60000) : null;
    if (auto) document.addEventListener('visibilitychange', load);
    return () => {
      cancelled = true;
      if (timer != null) window.clearInterval(timer);
      if (auto) document.removeEventListener('visibilitychange', load);
    };
  }, [company, branchCode, startDate, endDate, preset, today, requestKey, refreshKey]);

  const counts = useMemo(() => {
    const all = report.rows || [];
    return {
      all: all.length,
      good: all.filter((r) => r.status === 'GOOD').length,
      watch: all.filter((r) => r.status === 'WATCH').length,
      alert: all.filter((r) => r.status === 'ALERT').length,
      idle: all.filter((r) => r.status === 'IDLE').length,
      onDuty: all.filter((r) => r.activityState === 'ON_DUTY').length,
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
      if (statusFilter === 'ON_DUTY' && r.activityState !== 'ON_DUTY') return false;
      if (statusFilter === 'NOT_PUNCHED_IN' && r.activityState !== 'NOT_PUNCHED_IN') return false;
      if (['GOOD', 'WATCH', 'ALERT', 'IDLE'].includes(statusFilter) && r.status !== statusFilter) return false;

      if (branchFilter !== 'ALL' && String(r.branchCode || '').trim() !== branchFilter) return false;

      if (deviceFilter === 'LATEST_APK' && r.apkVersionCode !== LATEST_APK_CODE) return false;
      if (deviceFilter === 'OUTDATED_APK' && (!r.apkVersionCode || r.apkVersionCode >= LATEST_APK_CODE)) return false;
      if (deviceFilter === 'BROWSER_ONLY' && r.locationMode !== 'browser') return false;
      if (deviceFilter === 'BATTERY_RESTRICTED' && r.batteryUnrestricted !== false) return false;

      if (!matchesAdvanced(r, advanced)) return false;
      if (!q) return true;
      return `${r.name} ${r.empCode || ''} ${r.phone || ''} ${r.branchCode || ''} ${r.company || ''}`.toLowerCase().includes(q);
    });

    const rank = { ALERT: 0, WATCH: 1, GOOD: 2, IDLE: 3 };
    return [...list].sort((a, b) => {
      if (sortBy === 'unconfirmedGapMins') {
        const urgency = { Missing: 5, Delayed: 4, Unknown: 3, Waiting: 2, Live: 1 };
        const diff = (urgency[a.trackingStatus] || 0) - (urgency[b.trackingStatus] || 0);
        if (diff) return sortDir === 'asc' ? diff : -diff;
      }
      if (sortBy === 'status') {
        const diff = (rank[a.status] ?? 9) - (rank[b.status] ?? 9);
        if (diff !== 0) return sortDir === 'asc' ? diff : -diff;
        const scoreDiff = (a.score ?? a.coveragePct ?? 101) - (b.score ?? b.coveragePct ?? 101);
        if (scoreDiff !== 0) return sortDir === 'asc' ? scoreDiff : -scoreDiff;
        return a.name.localeCompare(b.name);
      }
      const av = a[sortBy] ?? -1;
      const bv = b[sortBy] ?? -1;
      const diff = Number(av) - Number(bv);
      return sortDir === 'asc' ? diff : -diff;
    });
  }, [report.rows, search, statusFilter, branchFilter, deviceFilter, advanced, sortBy, sortDir]);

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

  const closeTool = () => setTool('');
  const applyAdvanced = next => {
    setAdvanced(next.rules.length ? next : EMPTY_FILTER);
    resetPage();
    closeTool();
  };

  const hasActiveFilters = Boolean(
    advanced.rules.length ||
    search.trim() ||
    statusFilter !== 'ALL' ||
    branchFilter !== 'ALL' ||
    deviceFilter !== 'ALL' ||
    preset !== 'today' ||
    startDate !== today ||
    endDate !== today
  );

  const clearFilters = () => {
    setAdvanced(EMPTY_FILTER);
    setSearch('');
    setStatusFilter('ALL');
    setBranchFilter('ALL');
    setDeviceFilter('ALL');
    resetPage();
    if (preset !== 'today' || startDate !== today || endDate !== today) {
      setPreset('today');
      setStartDate(today);
      setEndDate(today);
    }
  };

  const handleExportCsv = () => {
    if (!canExport) return;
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
    if (!canExport) return;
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
    const scoreText = r.score != null ? `${r.score}% (${r.status})` : getStatusTheme(r.status).label;
    const lines = [
      `*Field Compliance Report (${startDate}${endDate !== startDate ? ` to ${endDate}` : ''})*`,
      `Employee: ${r.name}`,
      `Status: ${scoreText} | Duty: ${fmtMins(r.dutyMins)}`,
      `Travel: ${travelText(r)} | Coverage: ${coverageText(r)} | Last recorded: ${fmtDateTime(r.lastPingAt)}`,
      `Visits: ${r.totalVisits} (${r.physicalVisits} Physical, ${r.telephonicVisits} Call) | Flagged: ${r.geofenceFlaggedCount}`,
      `Orders: ${r.ordersCount} (${fmtInr(r.orderValue)}) | Payment: ${fmtInr(r.paymentCollected)}`,
      `GPS OFF: ${fmtSeconds(r.gpsOffSeconds)}${r.gpsOffCount > 0 ? ` (×${r.gpsOffCount})` : ''} | Internet OFF: ${fmtSeconds(r.dataOffSeconds)}${r.dataOffCount > 0 ? ` (×${r.dataOffCount})` : ''} | Gap: ${fmtMins(r.unconfirmedGapMins)}${r.gapCount > 0 ? ` (×${r.gapCount})` : ''}`,
      `GPS ${stateText(r.latestGpsEnabled)} · Net ${internetText(r)} · Delayed readings ${r.offlineBufferedPings}`,
      `Tracking ${r.trackingStatus} · Last live fix ${fmtDateTime(r.lastLiveFixAt)}`,
      `Sent · ${dispatchText(r)}`,
      `Battery: ${r.batteryStartPct ?? '—'}% → ${r.batteryMinPct ?? '—'}% → ${r.batteryEndPct ?? '—'}% | Charging: ${fmtMins(r.chargingMins)}`,
      ...(r.alertFlags.length ? [`Alerts: ${r.alertFlags.join(', ')}`] : [])
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedId(r.userId);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {}
  };

  const sum = report.summary ?? {};
  const avgKm = sum.measuredCount > 0 ? (Number(sum.totalDistanceKm || 0) / sum.measuredCount).toFixed(1) : '0.0';
  const activeCount = counts.alert + counts.watch;

  return (
    <div className="flex flex-col gap-3 p-3 text-ink min-h-0 flex-1 w-full">
      {/* 1. Hero Executive KPI Strip (Clickable to filter) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5" aria-busy={!ready && !error || refreshing}>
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
              val: sum.measuredCount ? `${sum.totalDistanceKm}` : '—',
              valSub: 'km',
              sub: sum.measuredCount ? `Avg ${avgKm} km · ${sum.measuredCount} measured` : 'Insufficient fixes',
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
              val: fmtSeconds(sum.totalGpsOffSeconds),
              valSub: `/ ${fmtSeconds(sum.totalDataOffSeconds)}`,
              sub: `Unexplained gap ${fmtMins(sum.totalUnconfirmedGapMins)}`,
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
              sub: activeCount > 0 ? `${counts.alert} alert · ${counts.watch} watch` : 'No flagged staff',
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
                disabled={clickable ? !ready : undefined}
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
                  {ready ? val : '—'}
                  {ready && valSub && <span className="text-xs font-bold text-muted ml-1">{valSub}</span>}
                </div>
                <div className="text-[10.5px] font-medium text-muted truncate">{ready ? sub : error ? 'Unavailable' : 'Loading…'}</div>
              </Tag>
            );
          })}
      </div>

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
                  {ready ? chip.count : '—'}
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
            {effectiveView === 'table' && (
              <button type="button" className={toolButton} aria-haspopup="dialog" onClick={() => setTool('columns')}>
                <Columns3 size={14} /> Column Settings
              </button>
            )}
            <button type="button" className={toolButton} aria-haspopup="dialog" title="Advanced Multi-Column Filter" onClick={() => setTool('filters')}>
              <ListFilter size={14} /> Advanced Filter
              {advanced.rules.length > 0 && <span className="rounded-full bg-indigo-600 px-1.5 text-white">{advanced.rules.length}</span>}
            </button>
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
                  resetPage();
                }}
                style={{ height: 34, minHeight: 34, fontSize: 12, width: '100%' }}
              />
            </div>

            <ExportSplitButton
              size="sm"
              onExportExcel={handleExportExcel}
              onExportCsv={handleExportCsv}
              filteredCount={filteredRows.length}
              totalCount={report.rows.length}
              disabled={!ready || filteredRows.length === 0}
            />
            <TableViewToggle view={effectiveView} onChange={setViewMode} />
          </div>
        </div>
        {storageError && <div role="status" className="text-xs text-amber-600">Column settings could not be saved on this device.</div>}
        {advanced.rules.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-muted">{ready ? filteredRows.length + ' matches' : 'Loading…'} · {advanced.mode}</span>
            {advanced.rules.map(({ key, op, value, end }, i) => (
              <button key={i} type="button" title="Remove condition"
                className="flex items-center gap-1 rounded-lg bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 font-semibold px-2 py-1 max-w-full"
                onClick={() => applyAdvanced({ ...advanced, rules: advanced.rules.filter((_, index) => index !== i) })}>
                <span className="truncate">{fields[key].label} {operators(fields[key])[op]} {value}{op === 'between' && ' – ' + end}</span>
                <X size={12} />
              </button>
            ))}
          </div>
        )}
      </div>

      {tool === 'columns' && (
        <ReportDialog title="Column Settings" onClose={closeTool}>
          <div className="w-[320px] max-w-[90vw] [&>.crm-saas-modal]:!static [&>.crm-saas-modal]:!mt-0">
            <ColumnSelectorModal isOpen onClose={closeTool}
              columns={layout.order.map(key => ({ key, label: columnByKey.get(key)[1] }))}
              visibleColumns={layout.visible} onApply={saveLayout} onReset={() => saveLayout()} />
          </div>
        </ReportDialog>
      )}
      {tool === 'filters' && <AdvancedFilter initial={advanced} onApply={applyAdvanced} onClose={closeTool} />}

      {report.asOf && (
        <div className="text-[11px] text-muted px-1">
          Snapshot {fmtDateTime(report.asOf)} IST {refreshing ? '· Refreshing…' :
            startDate <= today && endDate >= today && '· Refreshes every 60s when visible'}
          <div>Live fixes are up to 100s old. Missing starts at 3 min. Period totals include past events and exclude breaks.
            {' '}Recent upload means the server received data without a current internet reading.</div>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-solid px-3 py-2 text-xs font-semibold" style={statusPillStyle('ALERT')}>
          {ready && 'Refresh failed. Showing the last successful report. '}{error}
        </div>
      )}

      {/* 3A. Rich Visual Cards / Tiles View (Default on Mobile, Switchable on Desktop) */}
      {effectiveView === 'tiles' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {!ready ? (
            <div className="col-span-full bg-surface border border-solid border-line rounded-2xl p-10 text-center text-xs text-muted">
              {!error && <RefreshCw size={16} className="animate-spin inline mr-2" />}
              {error ? 'Report unavailable' : 'Loading 360° compliance report…'}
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
                        {travelText(r)}
                      </div>
                      <div className="text-[10px] text-muted truncate">
                        {r.distanceKm > 0 ? `${r.avgSpeedKmh}/${r.topSpeedKmh} km/h${r.unvisitedStopsCount > 0 ? ` · ${r.unvisitedStopsCount} stop` : ''}` : r.distanceKm == null ? 'Insufficient fixes' : 'No measured travel'}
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

                    <div className="min-w-0 rounded-xl border border-solid border-line bg-raised px-2.5 py-2">
                      <div className="text-[9.5px] font-bold uppercase text-muted mb-1">Coverage</div>
                      <span className="font-bold">{coverageText(r)}</span>
                    </div>
                    <TrackingCards r={r} />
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
          <table className="text-left" data-column-resize-managed="true"
            style={{ tableLayout: 'fixed', width: '100%', minWidth: totalTableMinWidth, borderCollapse: 'collapse' }}>
            <thead className="sticky top-0 z-10 bg-raised border-b border-solid border-line text-[10.5px] uppercase tracking-wider text-muted shadow-[inset_0_-1px_0_var(--spc-line)]">
              <tr>
                {visibleColumns.map(([key, label, , min, sortable]) => (
                  <th
                    key={key}
                    scope="col"
                    style={{ width: widthFor(key), minWidth: min }}
                    onClick={sortable ? () => toggleSort(key) : undefined}
                    className={`relative px-2.5 py-2.5 font-extrabold whitespace-nowrap ${sortable ? 'cursor-pointer hover:text-ink select-none' : ''}`}
                  >
                    <span className="inline-flex items-center gap-1">
                      {label}
                      {sortable && <ArrowUpDown size={11} className={sortBy === key ? 'text-indigo-600' : 'opacity-40'} />}
                    </span>
                    <ColumnResizer colKey={key} onResizeStart={handleResizeStart}
                      onReset={resetColWidth} isResizing={resizingCol === key} />
                  </th>
                ))}
                <th scope="col" style={{ minWidth: ACTIONS_MIN }}
                  className="px-3 py-2.5 font-extrabold text-right sticky right-0 z-20 bg-raised border-l border-solid border-line whitespace-nowrap">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line text-xs">
              {!ready ? (
                <tr>
                  <td colSpan={visibleColumns.length + 1} className="px-4 py-14 text-center text-muted">
                    {!error && <RefreshCw size={16} className="animate-spin inline mr-2" />}
                    {error ? 'Report unavailable' : 'Loading 360° compliance report…'}
                  </td>
                </tr>
              ) : paginatedRows.length === 0 ? (
                <tr>
                  <td colSpan={visibleColumns.length + 1} className="px-4 py-14 text-center text-muted">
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

                      {visibleColumns.slice(1).map(([key]) => <ReportCell key={key} column={key} r={r} />)}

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
      {ready && <StandardTablePagination
        currentPage={clampedPage}
        totalRecords={filteredRows.length}
        pageSize={safePageSize}
        onPageChange={setCurrentPage}
        onPageSizeChange={(next) => { setPageSize(next); setCurrentPage(1); }}
      />}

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
                      {selectedRow.score != null ? `${selectedRow.score}% · ${getStatusTheme(selectedRow.status).label}` : getStatusTheme(selectedRow.status).label}
                    </span>
                  </div>
                  <div className="text-[11px] text-muted mt-0.5 tabular-nums truncate">
                    {startDate}{endDate !== startDate ? ` – ${endDate}` : ''} · {travelText(selectedRow)} · {selectedRow.totalVisits} visits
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
                  <div className="font-extrabold text-ink mt-0.5">{travelText(selectedRow)}</div>
                </div>
                <div className="rounded-xl bg-violet-500/[0.07] border border-solid border-violet-500/20 px-2.5 py-2">
                  <div className="text-[9.5px] font-bold uppercase text-violet-600 dark:text-violet-300">Visits</div>
                  <div className="font-extrabold text-ink mt-0.5">{selectedRow.totalVisits}</div>
                </div>
                <div className="rounded-xl bg-orange-500/[0.07] border border-solid border-orange-500/20 px-2.5 py-2">
                  <div className="text-[9.5px] font-bold uppercase text-orange-600 dark:text-orange-300">Coverage</div>
                  <div className="font-extrabold text-ink mt-0.5">{coverageText(selectedRow)}</div>
                </div>
              </div>

              {selectedRow.alertFlags.length > 0 && (
                <div className="rounded-xl border border-solid p-3 text-xs flex flex-wrap gap-1.5" style={statusPillStyle('WATCH')}>
                  {selectedRow.alertFlags.map((flag) => (
                    <span key={flag} className="font-bold px-2 py-0.5 rounded-md bg-surface/80">{flag}</span>
                  ))}
                </div>
              )}

              <section className="rounded-xl border border-solid border-line px-3 py-2 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <TrackingCards r={selectedRow} />
                </div>
                <div className="mt-2 text-[11px] text-muted">
                  Snapshot {fmtDateTime(report.asOf)} IST · Recorded gaps use all valid readings, including late uploads.
                  {' '}Sent counts successful dispatches, including partial sends. GPS stages 3–5 combine recipients.
                  Team entries combine manager, HOD or admin recipients. Delivery and read status are unknown.
                </div>
              </section>

              <WarningDetails events={dispatches} />
              <section>
                <h3 className="text-xs font-extrabold uppercase tracking-wide text-muted mb-2 flex items-center gap-1.5">
                  <Clock size={13} /> Tracking & stops ({timeline.length})
                </h3>
                {timeline.length === 0 ? (
                  <div className="text-xs text-muted bg-raised border border-solid border-line rounded-xl p-3">
                    No tracking incidents or long stops recorded.
                  </div>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    {timeline.map((it, idx) => (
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
                            {fmtDateTime(it.startTime)}{it.endTime ? ' → ' + fmtDateTime(it.endTime) : ''}
                          </div>
                        </div>
                        <span className="font-extrabold tabular-nums shrink-0">{it.result ?? (it.durationSeconds != null ? fmtSeconds(it.durationSeconds) : fmtMins(it.durationMins))}</span>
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
