'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity, AlertTriangle, ArrowUpRight, Bot, Briefcase, CalendarCheck,
  CheckCircle2, Clock, Database, Headphones, IndianRupee, Layers,
  MessageSquare, Navigation, RefreshCw, Search, ShieldCheck, Target,
  TrendingUp, Users, X
} from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  getMemoryChannelAnalytics,
  readChannelAnalyticsCache,
  touchChannelAnalyticsCache,
  writeChannelAnalyticsCache
} from '@/utils/channelAnalyticsCache';
import WorkspaceSkeleton from '@/components/WorkspaceSkeleton';
import DateRangePicker from '@/components/common/DateRangePicker';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import { COMPLAINT_DATE_PRESETS, getComplaintDateRange } from '@/utils/complaintFilters';
import styles from './ModuleAnalyticsDashboard.module.css';

async function fetchModuleAnalyticsReport(payload, signal) {
  const res = await fetch('/api/analytics/report', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind: 'module', payload }),
    signal,
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json) {
    return { success: false, error: json?.error || 'Unable to load this report. Please retry.' };
  }
  return json;
}

const DB_STATUS_LABELS = { active: 'Local DB', syncing: 'Syncing…', live: 'Live' };

const PICKER_PRESETS = COMPLAINT_DATE_PRESETS
  .filter(([id]) => !['last_7_days', 'last_30_days', 'custom'].includes(id))
  .map(([id, label]) => ({ id, label }));

const PAGE_META = {
  'call-center-analytics': {
    title: 'Call Center & Telecalling',
    description: 'Agent call volume, answered vs missed calls, and talk duration.',
    defaultPreset: 'this_month',
    Icon: Headphones,
    accent: '#0284c7',
  },
  'ai-voice-analytics': {
    title: 'AI Voice Call Center',
    description: 'Automated AI voice calls, campaign execution, and call duration.',
    defaultPreset: 'this_month',
    Icon: Bot,
    accent: '#7850e8',
  },
  'field-force-analytics': {
    title: 'Field Force & Visits',
    description: 'Field visits, active assignments, completions, and overdue tasks.',
    defaultPreset: 'this_month',
    Icon: Navigation,
    accent: '#0d9488',
  },
  'task-planner-analytics': {
    title: 'Task Planner',
    description: 'Daily planned tasks, completion rate, and carried-forward backlog.',
    defaultPreset: 'this_month',
    Icon: CalendarCheck,
    accent: '#4f46e5',
  },
  'sales-targets-analytics': {
    title: 'Sales Targets & Locations',
    description: 'Mapped target territories, assignments, and period sales goals.',
    defaultPreset: 'all',
    Icon: Target,
    accent: '#d97706',
  },
  'finance-gst-analytics': {
    title: 'Billing & GST Book',
    description: 'Sales invoices, purchases, receipts collected, and unpaid docs.',
    defaultPreset: 'this_month',
    Icon: IndianRupee,
    accent: '#059669',
  },
  'payroll-analytics': {
    title: 'Payroll & Salary',
    description: 'Salary profiles, payroll runs, gross/net payouts, and advances.',
    defaultPreset: 'all',
    Icon: Briefcase,
    accent: '#4655e5',
  },
  'compliance-assets-analytics': {
    title: 'Compliance & Assets',
    description: 'Licenses, upcoming renewals, expired items, and asset custody.',
    defaultPreset: 'all',
    Icon: ShieldCheck,
    accent: '#0891b2',
  },
  'messaging-analytics': {
    title: 'WhatsApp & Email',
    description: 'WhatsApp delivery rate, failures, and email campaign outreach.',
    defaultPreset: 'this_month',
    Icon: MessageSquare,
    accent: '#059669',
  },
};

const TONE_PALETTE = {
  info: '#4655e5',
  success: '#059669',
  warning: '#d97706',
  danger: '#e11d48',
  violet: '#7850e8',
};

const DONUT_COLORS = [
  '#06b6d4',
  '#7c3aed',
  '#059669',
  '#f59e0b',
  '#4f46e5',
  '#e11d48',
  '#0d9488',
  '#64748b',
];

const LOADING_KPI_LABELS = {
  'call-center-analytics': ['Total Calls', 'Answered', 'Missed / Failed', 'Answer Rate', 'Talk Time'],
  'ai-voice-analytics': ['AI Calls', 'Completed', 'Failed / Missed', 'Active Campaigns', 'Avg Duration'],
  'field-force-analytics': ['Total Visits', 'Active / Scheduled', 'Completed', 'Overdue', 'Completion Rate'],
  'task-planner-analytics': ['Total Tasks', 'Open / Planned', 'Completed', 'Carried Forward', 'Completion Rate'],
  'sales-targets-analytics': ['Target Locations', 'Area Assignments', 'Target Sales', 'Target Leads', 'Target Orders'],
  'finance-gst-analytics': ['Sales Value', 'Purchases & Exp.', 'Receipts Collected', 'Documents', 'Pending / Unpaid'],
  'payroll-analytics': ['Salary Profiles', 'Payroll Runs', 'Total Net Payout', 'Total Gross', 'Active Advances'],
  'compliance-assets-analytics': ['Active Compliances', 'Expiring (30d)', 'Expired', 'Company Assets', 'Issued / In Use'],
  'messaging-analytics': ['WhatsApp Sent', 'WhatsApp Failed', 'WA Delivery Rate', 'Emails Sent', 'Total Messages'],
};

const LOADING_TONES = ['#4655e5', '#059669', '#d97706', '#7850e8', '#e11d48'];

const countFmt = new Intl.NumberFormat('en-IN');
const currencyFmt = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const compactCurrencyFmt = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', notation: 'compact', maximumFractionDigits: 1 });
const shortDate = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
const fullDate = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
const dateTimeFmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

function fmtVal(value, format = 'count', { compact = false } = {}) {
  if (value == null || Number.isNaN(Number(value))) return '—';
  const num = Number(value);
  if (format === 'currency') return (compact && Math.abs(num) >= 100000 ? compactCurrencyFmt : currencyFmt).format(num);
  if (format === 'percent') return `${Math.round(num)}%`;
  if (format === 'minutes') return `${countFmt.format(num)}m`;
  return countFmt.format(num);
}

function fmtDay(day, fmt = shortDate) {
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(String(day))) return String(day || '—');
  return fmt.format(new Date(`${day}T12:00:00+05:30`));
}

function fmtTimestamp(val) {
  const ts = val ? Date.parse(val) : NaN;
  return Number.isFinite(ts) ? dateTimeFmt.format(ts) : '—';
}

function badgeTone(val) {
  const s = String(val || '').toLowerCase();
  if (['completed', 'done', 'answered', 'paid', 'active', 'sent', 'approved', 'delivered', 'success', 'issued', 'assigned', 'available'].some(k => s.includes(k))) return 'success';
  if (['fail', 'miss', 'expired', 'overdue', 'cancel', 'reject', 'busy', 'lost'].some(k => s.includes(k))) return 'danger';
  if (['pending', 'draft', 'partial', 'warning', 'carried', 'in progress', 'scheduled', 'high', 'urgent', 'snoozed', 'renewal', 'repair'].some(k => s.includes(k))) return 'warning';
  return 'neutral';
}

function pickKpiIcon(kpi, fallbackIcon) {
  const key = String(kpi?.key || '').toLowerCase();
  const label = String(kpi?.label || '').toLowerCase();
  if (key.includes('fail') || key.includes('expired') || key.includes('overdue') || key.includes('miss')) return AlertTriangle;
  if (label.includes('expir') || label.includes('pending') || label.includes('carried') || label.includes('avg') || label.includes('talk')) return Clock;
  if (key.includes('done') || key.includes('completed') || key.includes('answered') || label.includes('sent') || label.includes('issued')) return CheckCircle2;
  if (label.includes('sales') || label.includes('gross') || label.includes('net') || label.includes('receipt') || label.includes('advance') || label.includes('purchase')) return IndianRupee;
  if (label.includes('profile') || label.includes('assign') || label.includes('staff')) return Users;
  if (label.includes('rate') || label.includes('pct')) return TrendingUp;
  if (label.includes('location')) return Target;
  if (label.includes('asset') || label.includes('doc') || label.includes('run')) return Layers;
  return fallbackIcon;
}

function DonutBreakdownCard({ group, activeFilter, onSelectLabel }) {
  const rows = (group?.rows || []).filter(r => Number(r.count) > 0);
  const total = rows.reduce((sum, r) => sum + (Number(r.count) || 0), 0);

  let offset = 0;
  const segments = rows.map((row, idx) => {
    const share = total > 0 ? (Number(row.count) / total) * 100 : 0;
    const seg = {
      ...row,
      color: DONUT_COLORS[idx % DONUT_COLORS.length],
      share,
      start: offset,
    };
    offset += share;
    return seg;
  });

  return (
    <section className={`${styles.card} ${styles.donutPanel}`} aria-label={group.title}>
      <div className={styles.cardHead}>
        <h2><TrendingUp size={17} aria-hidden="true" /> {group.title}</h2>
        <span className={styles.cardMeta}>{rows.length} {rows.length === 1 ? 'group' : 'groups'}</span>
      </div>

      {rows.length === 0 ? (
        <div className={styles.emptyState}>No breakdown data for the selected period.</div>
      ) : (
        <div className={styles.donutBody}>
          <div className={styles.donutRing}>
            <svg viewBox="0 0 120 120" aria-hidden="true">
              {segments.map(seg => (
                <circle
                  key={seg.label}
                  cx="60"
                  cy="60"
                  r="49"
                  fill="none"
                  stroke={seg.color}
                  strokeWidth={activeFilter && activeFilter === seg.label ? 18 : 15}
                  opacity={activeFilter && activeFilter !== seg.label ? 0.45 : 1}
                  pathLength="100"
                  strokeDasharray={`${segments.length === 1 ? 100 : Math.max(0.5, seg.share - Math.min(0.65, seg.share * 0.12))} 100`}
                  strokeDashoffset={-seg.start}
                  transform="rotate(-90 60 60)"
                  style={{ cursor: onSelectLabel ? 'pointer' : 'default' }}
                  onClick={onSelectLabel ? () => onSelectLabel(seg.label) : undefined}
                >
                  <title>{`${seg.label}: ${fmtVal(seg.count, group.format || 'count')}`}</title>
                </circle>
              ))}
            </svg>
            <span className={styles.donutCenter}>
              <strong>{fmtVal(total, group.format || 'count', { compact: true })}</strong>
              {group.format === 'currency' ? 'Total' : 'Records'}
            </span>
          </div>

          <div className={styles.legendList}>
            {segments.map(seg => {
              const pressed = activeFilter === seg.label;
              return (
                <button
                  key={seg.label}
                  type="button"
                  className={styles.legendRow}
                  aria-pressed={pressed}
                  onClick={onSelectLabel ? () => onSelectLabel(seg.label) : undefined}
                  title={seg.label}
                >
                  <i style={{ backgroundColor: seg.color }} aria-hidden="true" />
                  <span className={styles.legendName}>{seg.label}</span>
                  <strong>{fmtVal(seg.count, group.format || 'count', { compact: true })}</strong>
                  <span className={styles.legendPct}>{seg.share < 1 ? '<1' : Math.round(seg.share)}%</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}

function BreakdownQueueCard({ group, accent }) {
  const rows = (group?.rows || []).filter(r => Number(r.count) > 0);
  const maxVal = rows[0]?.count || 1;
  return (
    <section className={`${styles.card} ${styles.queueCard}`} aria-label={group.title}>
      <div className={styles.cardHead}>
        <h2><Layers size={16} aria-hidden="true" /> {group.title}</h2>
        <span className={styles.cardMeta}>{rows.length} {rows.length === 1 ? 'item' : 'items'}</span>
      </div>
      {rows.length === 0 ? (
        <div className={styles.emptyState}>No breakdown records.</div>
      ) : (
        <div className={styles.queueList}>
          {rows.map((row, idx) => {
            const dotColor = DONUT_COLORS[idx % DONUT_COLORS.length] || accent;
            const pct = Math.max(3, Math.round((Number(row.count) / maxVal) * 100));
            return (
              <div key={row.label} className={styles.queueRow}>
                <div className={styles.queueRowTop}>
                  <span className={styles.queueRowLabel} title={row.label}>
                    <i className={styles.queueDot} style={{ backgroundColor: dotColor }} aria-hidden="true" />
                    <span>{row.label}</span>
                  </span>
                  <span className={styles.queuePill}>{fmtVal(row.count, group.format || 'count')}</span>
                </div>
                <div className={styles.queueTrack} aria-hidden="true">
                  <span style={{ width: `${pct}%`, backgroundColor: dotColor }} />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

export default function ModuleAnalyticsDashboard({ page, title, tenantId, userCompany, branch, onOpenOperations }) {
  const meta = PAGE_META[page] || {
    title: title || 'Module Analytics',
    description: 'Live operational analytics report.',
    defaultPreset: 'this_month',
    Icon: Activity,
    accent: '#4655e5',
  };
  const PageIcon = meta.Icon;

  const [{ preset, startDate, endDate }, setDateFilter] = useState(() => ({
    preset: meta.defaultPreset,
    startDate: '',
    endDate: '',
  }));
  const [refreshCount, setRefreshCount] = useState(0);
  const [result, setResult] = useState(null);
  const [idbSnapshot, setIdbSnapshot] = useState(null);
  const [idbResolvedKey, setIdbResolvedKey] = useState(null);
  const [cacheReady, setCacheReady] = useState(false);
  const [timedOutKey, setTimedOutKey] = useState(null);
  const lastFetchedAtRef = useRef(0);
  const forceFullRef = useRef(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [tablePage, setTablePage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  const cacheKey = useMemo(
    () => JSON.stringify(['module', page, tenantId || '', userCompany || '', branch || 'All', preset, startDate, endDate]),
    [page, tenantId, userCompany, branch, preset, startDate, endDate]
  );
  const requestKey = JSON.stringify([cacheKey, refreshCount]);
  const requireSameDay = preset === 'today' || preset === 'yesterday';
  const freshResult = result?.key === requestKey ? result : null;
  const memEntry = getMemoryChannelAnalytics(cacheKey, { requireSameDay });
  const idbEntry = idbSnapshot?.cacheKey === cacheKey ? idbSnapshot : null;
  const activeEntry = freshResult
    || (memEntry ? { key: requestKey, data: memEntry.data, watermark: memEntry.watermark || memEntry.data?.watermark || null } : null)
    || (idbEntry ? { key: requestKey, data: idbEntry.data, watermark: idbEntry.watermark || idbEntry.data?.watermark || null } : null);
  const cacheReadyForKey = Boolean(memEntry) || idbResolvedKey === cacheKey;
  const data = activeEntry?.data || null;
  const isLoading = !freshResult;
  const isTimedOut = isLoading && timedOutKey === requestKey;
  const effectiveDbStatus = isLoading ? 'syncing' : (cacheReady || memEntry || idbEntry) ? 'active' : 'live';

  const activeEntryRef = useRef(activeEntry);
  useEffect(() => {
    activeEntryRef.current = activeEntry;
  }, [activeEntry]);

  useEffect(() => {
    setStatusFilter('ALL');
    setSearch('');
    setTablePage(1);
  }, [page]);

  function handleRefresh() {
    forceFullRef.current = true;
    setTimedOutKey(null);
    setRefreshCount(c => c + 1);
  }

  useEffect(() => {
    let active = true;
    readChannelAnalyticsCache(cacheKey, { requireSameDay }).then(entry => {
      if (!active) return;
      if (entry) {
        setCacheReady(true);
        setIdbSnapshot({
          cacheKey,
          data: entry.data,
          watermark: entry.watermark || entry.data?.watermark || null,
          savedAt: entry.savedAt,
        });
      }
      setIdbResolvedKey(cacheKey);
    });
    return () => { active = false; };
  }, [cacheKey, requireSameDay]);

  useEffect(() => {
    let debounceTimer = null;
    const scheduleRefresh = () => {
      if (debounceTimer) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => {
        setTimedOutKey(null);
        setRefreshCount(c => c + 1);
      }, 400);
    };
    const onFocus = () => {
      if (Date.now() - lastFetchedAtRef.current > 60_000) {
        scheduleRefresh();
      }
    };
    window.addEventListener('crm_trigger_delta_sync', scheduleRefresh);
    window.addEventListener('focus', onFocus);
    return () => {
      if (debounceTimer) window.clearTimeout(debounceTimer);
      window.removeEventListener('crm_trigger_delta_sync', scheduleRefresh);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  useEffect(() => {
    if (!cacheReadyForKey) return undefined;
    let active = true;
    const controller = new AbortController();
    const forceFull = forceFullRef.current;
    forceFullRef.current = false;
    const cachedEntry = activeEntryRef.current;
    const cachedWatermark = !forceFull
      ? (cachedEntry?.data?.watermark || cachedEntry?.watermark || null)
      : null;
    const timer = window.setTimeout(() => {
      if (active) setTimedOutKey(requestKey);
    }, 25000);
    fetchModuleAnalyticsReport(
      { page, tenantId, userCompany, branch, preset, startDate, endDate, ifNoneMatch: cachedWatermark },
      controller.signal
    )
      .then(resData => {
        if (!active) return;
        window.clearTimeout(timer);
        setTimedOutKey(null);
        if (resData?.success && resData?.unchanged) {
          const latestCached = activeEntryRef.current?.data;
          if (!latestCached) {
            forceFullRef.current = true;
            setRefreshCount(c => c + 1);
            return;
          }
          const nextWatermark = resData.watermark || latestCached.watermark || null;
          lastFetchedAtRef.current = Date.now();
          touchChannelAnalyticsCache(cacheKey, nextWatermark).then(ok => {
            if (active && ok) setCacheReady(true);
          });
          setResult({ key: requestKey, data: { ...latestCached, watermark: nextWatermark } });
          return;
        }
        if (resData?.success) {
          lastFetchedAtRef.current = Date.now();
          writeChannelAnalyticsCache(cacheKey, resData).then(ok => {
            if (active && ok) setCacheReady(true);
          });
        }
        setResult({ key: requestKey, data: resData });
      })
      .catch(err => {
        if (!active || err?.name === 'AbortError') return;
        window.clearTimeout(timer);
        setTimedOutKey(null);
        setResult({ key: requestKey, data: { success: false, error: 'Unable to load this report. Please retry.' } });
      });
    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [page, tenantId, userCompany, branch, preset, startDate, endDate, refreshCount, requestKey, cacheKey, cacheReadyForKey]);

  const range = data?.success ? data.range : getComplaintDateRange(preset, startDate, endDate);
  const displayRange = range?.startDate && range?.endDate && !range?.error
    ? `${fmtDay(range.startDate, fullDate)}${range.startDate === range.endDate ? '' : ` – ${fmtDay(range.endDate, fullDate)}`}`
    : 'All Time';

  // Pick a primary badge column (status/kind/channel/type) for quick filter chips
  const filterColKey = useMemo(() => {
    const cols = data?.columns || [];
    return (
      cols.find(c => c.key === 'status')?.key ||
      cols.find(c => c.type === 'badge')?.key ||
      null
    );
  }, [data?.columns]);

  const filterChips = useMemo(() => {
    if (!filterColKey) return [];
    const counts = new Map();
    for (const row of data?.records || []) {
      const val = String(row?.[filterColKey] || '').trim();
      if (!val || val === '—') continue;
      counts.set(val, (counts.get(val) || 0) + 1);
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 7);
  }, [data?.records, filterColKey]);

  const filteredRecords = useMemo(() => {
    const list = data?.records || [];
    const term = search.trim().toLowerCase();
    return list.filter(row => {
      if (statusFilter !== 'ALL' && filterColKey) {
        const val = String(row?.[filterColKey] || '').trim();
        if (val.toLowerCase() !== statusFilter.toLowerCase()) return false;
      }
      if (!term) return true;
      return Object.values(row).some(v => v != null && String(v).toLowerCase().includes(term));
    });
  }, [data?.records, search, statusFilter, filterColKey]);

  const safePage = Math.min(tablePage, Math.max(1, Math.ceil(filteredRecords.length / (pageSize === 100000 ? (filteredRecords.length || 1) : pageSize))));
  const pageSlice = pageSize === 100000 ? filteredRecords : filteredRecords.slice((safePage - 1) * pageSize, safePage * pageSize);

  // Order KPIs so a percent KPI (when present) sits cleanly on the left as a radial gauge hero card
  const orderedKpis = useMemo(() => {
    const list = data?.kpis || [];
    const pctIdx = list.findIndex(k => k.format === 'percent');
    if (pctIdx > 0) {
      return [list[pctIdx], ...list.slice(0, pctIdx), ...list.slice(pctIdx + 1)];
    }
    return list;
  }, [data?.kpis]);

  const nonEmptyBreakdowns = useMemo(
    () => (data?.breakdowns || []).filter(g => (g?.rows || []).some(r => Number(r.count) > 0)),
    [data?.breakdowns]
  );
  const donutGroup = nonEmptyBreakdowns[0] || null;
  const sideQueueGroup = nonEmptyBreakdowns[1] || null;
  const extraQueueGroups = nonEmptyBreakdowns.slice(2);

  function handleDonutSelect(label) {
    if (!filterColKey) return;
    const match = filterChips.find(([chip]) => chip.toLowerCase() === String(label || '').toLowerCase());
    if (!match) return;
    setStatusFilter(prev => (prev === match[0] ? 'ALL' : match[0]));
    setTablePage(1);
  }

  const branchBadge = branch && String(branch).toLowerCase() !== 'all' ? String(branch) : 'All Branches';
  const trendList = data?.trend || [];

  return (
    <div data-spc-module-theme className={styles.root} aria-busy={isLoading}>
      {/* Compact Toolbar */}
      <header className={styles.toolbar} role="group" aria-label="Module analytics toolbar">
        <div className={styles.toolbarLeft}>
          <div className={styles.brand} style={{ '--ma-accent': meta.accent }}>
            <span className={styles.brandIcon}><PageIcon size={15} aria-hidden="true" /></span>
            <span className={styles.brandTitle}>{meta.title}</span>
          </div>
          <span className={styles.brandSep} aria-hidden="true" />
          <div className={styles.datePicker}>
            <DateRangePicker
              preset={preset}
              startDate={range?.startDate || ''}
              endDate={range?.endDate || ''}
              allowAllTime
              presetOptions={PICKER_PRESETS}
              rangeResolver={getComplaintDateRange}
              title="Select Performance Period (IST)"
              onChange={next => {
                setTablePage(1);
                setDateFilter(next.preset === 'custom'
                  ? { preset: next.preset, startDate: next.startDate, endDate: next.endDate }
                  : { preset: next.preset, startDate: '', endDate: '' });
              }}
            />
          </div>
        </div>

        <div className={styles.toolbarRight}>
          <span
            className={styles.dbPill}
            data-status={effectiveDbStatus === 'live' ? 'active' : effectiveDbStatus}
            role="status"
            title={effectiveDbStatus === 'active'
              ? 'Module Analytics Local DB (IndexedDB) + Delta Sync active'
              : effectiveDbStatus === 'syncing'
                ? 'Syncing latest module analytics with server…'
                : 'Loaded live from server'}
          >
            {effectiveDbStatus === 'syncing' ? <RefreshCw size={12} className={styles.spin} aria-hidden="true" /> : <Database size={12} aria-hidden="true" />}
            {DB_STATUS_LABELS[effectiveDbStatus]}
          </span>
          <button type="button" className={styles.iconBtn} aria-label="Refresh report" title="Refresh report" onClick={handleRefresh}>
            <RefreshCw size={14} className={isLoading ? styles.spin : undefined} aria-hidden="true" />
          </button>
          <button type="button" className={styles.openBtn} onClick={onOpenOperations}>
            Open module <ArrowUpRight size={14} aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Subtle Description & Scope Strip */}
      <div className={styles.metaBar}>
        <span>{meta.description}</span>
        <div className={styles.metaPills}>
          <span className={styles.metaPill}>{branchBadge}</span>
          <span className={styles.metaPill}>{displayRange}</span>
        </div>
      </div>

      {!data ? (
        isTimedOut ? (
          <div className={styles.notice} role="alert">
            <span>Taking longer than expected to load this dashboard.</span>
            <button type="button" className={styles.retryBtn} onClick={handleRefresh}>Retry</button>
          </div>
        ) : (
          <>
            <div className={styles.kpiGrid} aria-busy="true">
              {(LOADING_KPI_LABELS[page] || ['Total', 'Active', 'Completed', 'Pending', 'Rate']).map((label, idx) => (
                <div
                  key={label}
                  className={styles.kpiCard}
                  style={{ '--tone': LOADING_TONES[idx % LOADING_TONES.length] }}
                >
                  <span className={styles.kpiLabel}><PageIcon size={15} aria-hidden="true" /> {label}</span>
                  <strong className={styles.kpiValue}>—</strong>
                  <span className={styles.kpiDetail}>Loading…</span>
                </div>
              ))}
            </div>
            <WorkspaceSkeleton variant="analytics" />
          </>
        )
      ) : !data.success ? (
        <div className={styles.notice} role="alert">
          <span>{data.error || 'Report could not be loaded.'}</span>
          <button type="button" className={styles.retryBtn} onClick={handleRefresh}>Retry</button>
        </div>
      ) : (
        <div className={isLoading ? styles.contentRefreshing : undefined} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--ma-gap)' }}>
          {isTimedOut && (
            <div className={styles.staleNotice} role="status">
              <span>Refresh is taking longer than expected. Showing last loaded data.</span>
              <button type="button" className={styles.retryBtn} onClick={handleRefresh}>Retry</button>
            </div>
          )}

          {/* 1. Pastel Executive KPI Hero Strip */}
          <div className={styles.kpiGrid}>
            {orderedKpis.map((kpi, idx) => {
              const tone = TONE_PALETTE[kpi.tone] || LOADING_TONES[idx % LOADING_TONES.length] || meta.accent;
              const KpiIcon = pickKpiIcon(kpi, PageIcon);
              if (kpi.format === 'percent') {
                const pctVal = Math.max(0, Math.min(100, Math.round(Number(kpi.value) || 0)));
                const gaugeTone = pctVal >= 75 ? '#059669' : pctVal >= 45 ? '#d97706' : '#e11d48';
                return (
                  <div key={kpi.key} className={`${styles.kpiCard} ${styles.kpiGaugeCard}`} style={{ '--tone': gaugeTone }}>
                    <div className={styles.gaugeWrap}>
                      <svg viewBox="0 0 80 80" aria-hidden="true">
                        <circle cx="40" cy="40" r="34" fill="none" stroke="currentColor" strokeOpacity="0.14" strokeWidth="7" />
                        <circle
                          cx="40"
                          cy="40"
                          r="34"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="7"
                          strokeLinecap="round"
                          pathLength="100"
                          strokeDasharray={`${pctVal} 100`}
                          transform="rotate(-90 40 40)"
                        />
                      </svg>
                      <strong>{pctVal}%</strong>
                    </div>
                    <div className={styles.kpiTextStack}>
                      <span className={styles.kpiLabel}>{kpi.label}</span>
                      <span className={styles.kpiDetail}>
                        {pctVal >= 75 ? 'Healthy performance' : pctVal >= 45 ? 'Needs tracking' : 'Needs attention'}
                      </span>
                      {kpi.subtext && <span className={styles.kpiDetail}>{kpi.subtext}</span>}
                    </div>
                  </div>
                );
              }
              return (
                <div key={kpi.key} className={styles.kpiCard} style={{ '--tone': tone }}>
                  <span className={styles.kpiLabel}><KpiIcon size={15} aria-hidden="true" /> {kpi.label}</span>
                  <strong className={styles.kpiValue}>{fmtVal(kpi.value, kpi.format, { compact: true })}</strong>
                  <span className={styles.kpiDetail} title={kpi.subtext || displayRange}>
                    {kpi.subtext || displayRange}
                  </span>
                </div>
              );
            })}
          </div>

          {/* 2. Executive Bento Insight Row (Donut + Trend Bar + Breakdown Queue) */}
          <div className={`${styles.insights} ${!sideQueueGroup ? styles.insightsTwo : ''}`}>
            {donutGroup ? (
              <DonutBreakdownCard
                group={donutGroup}
                activeFilter={statusFilter !== 'ALL' ? statusFilter : null}
                onSelectLabel={filterColKey ? handleDonutSelect : undefined}
              />
            ) : (
              <section className={`${styles.card} ${styles.donutPanel}`}>
                <div className={styles.cardHead}>
                  <h2><TrendingUp size={17} aria-hidden="true" /> Distribution</h2>
                </div>
                <div className={styles.emptyState}>No distribution records in selected period.</div>
              </section>
            )}

            <section className={`${styles.card} ${styles.chartPanel}`} aria-label={data.chart?.title || 'Activity trend'}>
              <div className={styles.cardHead}>
                <h2><Activity size={17} aria-hidden="true" /> {data.chart?.title || 'Daily trend'}</h2>
                <span className={styles.cardMeta}>{trendList.length} {trendList.length === 1 ? 'day' : 'days'}</span>
              </div>
              {trendList.length === 0 ? (
                <div className={styles.emptyState}>No daily activity recorded for this period.</div>
              ) : (
                <>
                  <div className={styles.chartLegend}>
                    <span><i style={{ background: meta.accent }} aria-hidden="true" /> {data.chart?.primary || 'Count'}</span>
                    {data.chart?.secondary && (
                      <span><i style={{ background: '#059669' }} aria-hidden="true" /> {data.chart.secondary}</span>
                    )}
                  </div>
                  <div className={styles.chartBox}>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={trendList} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} accessibilityLayer>
                        <CartesianGrid vertical={false} stroke="var(--ma-line)" strokeDasharray="3 4" />
                        <XAxis
                          dataKey="day"
                          tickFormatter={d => fmtDay(d, shortDate)}
                          tick={{ fill: 'var(--ma-muted)', fontSize: 11.5 }}
                          minTickGap={26}
                          tickLine={false}
                          axisLine={false}
                        />
                        <YAxis
                          allowDecimals={false}
                          width={34}
                          tick={{ fill: 'var(--ma-muted)', fontSize: 11.5 }}
                          tickLine={false}
                          axisLine={false}
                        />
                        <Tooltip
                          labelFormatter={d => fmtDay(d, fullDate)}
                          cursor={{ fill: 'var(--ma-tint)' }}
                          contentStyle={{
                            background: 'var(--ma-surface)',
                            borderColor: 'var(--ma-line)',
                            borderRadius: 10,
                            fontSize: 12.5,
                            color: 'var(--ma-ink)',
                            boxShadow: '0 8px 20px -6px rgba(15, 23, 42, 0.14)',
                          }}
                        />
                        <Bar
                          dataKey="value"
                          name={data.chart?.primary || 'Count'}
                          radius={[5, 5, 0, 0]}
                          maxBarSize={30}
                          fill={meta.accent}
                          isAnimationActive={false}
                        />
                        {data.chart?.secondary && (
                          <Bar
                            dataKey="secondary"
                            name={data.chart.secondary}
                            radius={[5, 5, 0, 0]}
                            maxBarSize={30}
                            fill="#059669"
                            isAnimationActive={false}
                          />
                        )}
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </>
              )}
            </section>

            {sideQueueGroup && (
              <BreakdownQueueCard group={sideQueueGroup} accent={meta.accent} />
            )}
          </div>

          {/* 3. Additional Breakdown Queues (when module has 3+ breakdowns) */}
          {extraQueueGroups.length > 0 && (
            <div className={styles.extraBreakdowns}>
              {extraQueueGroups.map(group => (
                <BreakdownQueueCard key={group.title} group={group} accent={meta.accent} />
              ))}
            </div>
          )}

          {/* 4. Refined Executive Data Table */}
          <section className={`${styles.card} ${styles.tableCard}`} aria-label={`${meta.title} records`}>
            <div className={styles.tableHeader}>
              <div className={styles.tableTitleGroup}>
                <h2>Records</h2>
                <span className={styles.countChip}>{countFmt.format(filteredRecords.length)}</span>
              </div>
              <div className={styles.tableControls}>
                <div className={styles.searchWrap}>
                  <Search size={13} aria-hidden="true" />
                  <input
                    type="search"
                    value={search}
                    onChange={e => { setSearch(e.target.value); setTablePage(1); }}
                    placeholder="Search records…"
                    aria-label="Search records"
                  />
                  {search && (
                    <button type="button" className={styles.clearSearch} onClick={() => { setSearch(''); setTablePage(1); }} aria-label="Clear search">
                      <X size={12} aria-hidden="true" />
                    </button>
                  )}
                </div>
                <button type="button" className={styles.cardLink} onClick={onOpenOperations}>
                  Manage <ArrowUpRight size={14} aria-hidden="true" />
                </button>
              </div>
            </div>

            {filterChips.length > 1 && (
              <div className={styles.chipBar} role="group" aria-label="Quick status filters">
                <button
                  type="button"
                  className={styles.filterChip}
                  aria-pressed={statusFilter === 'ALL'}
                  onClick={() => { setStatusFilter('ALL'); setTablePage(1); }}
                >
                  All ({countFmt.format((data.records || []).length)})
                </button>
                {filterChips.map(([label, cnt]) => (
                  <button
                    key={label}
                    type="button"
                    className={styles.filterChip}
                    aria-pressed={statusFilter === label}
                    onClick={() => { setStatusFilter(prev => (prev === label ? 'ALL' : label)); setTablePage(1); }}
                  >
                    {label} ({countFmt.format(cnt)})
                  </button>
                ))}
              </div>
            )}

            <div className={styles.tableScroll} role="region" aria-label={`${meta.title} table`} tabIndex={0}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    {(data.columns || []).map(col => (
                      <th key={col.key} style={{ textAlign: col.align || 'left' }}>{col.label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {pageSlice.length === 0 ? (
                    <tr>
                      <td colSpan={Math.max(1, (data.columns || []).length)} className={styles.emptyCell}>
                        No matching records found.
                      </td>
                    </tr>
                  ) : pageSlice.map(row => (
                    <tr key={row.id}>
                      {(data.columns || []).map(col => {
                        const raw = row[col.key];
                        let content = raw == null || raw === '' ? '—' : String(raw);
                        if (col.type === 'currency') content = fmtVal(raw, 'currency');
                        else if (col.type === 'number') content = countFmt.format(Number(raw) || 0);
                        else if (col.type === 'date') content = fmtTimestamp(raw);
                        return (
                          <td
                            key={col.key}
                            style={{ textAlign: col.align || 'left' }}
                            className={col.type === 'currency' || col.type === 'number' || col.type === 'date' ? styles.numCell : undefined}
                          >
                            {col.type === 'badge' ? (
                              <span className={styles.badge} data-tone={badgeTone(raw)}>{content}</span>
                            ) : (
                              content
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className={styles.tableFooter}>
              <StandardTablePagination
                currentPage={safePage}
                totalRecords={filteredRecords.length}
                pageSize={pageSize}
                onPageChange={setTablePage}
                onPageSizeChange={size => { setPageSize(size); setTablePage(1); }}
              />
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
