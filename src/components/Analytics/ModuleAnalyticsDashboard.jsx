'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity, ArrowUpRight, Bot, Briefcase, CalendarCheck, Database, Headphones,
  IndianRupee, MessageSquare, Navigation, RefreshCw, Search, ShieldCheck,
  Target, X
} from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { getMemoryChannelAnalytics, readChannelAnalyticsCache, touchChannelAnalyticsCache, writeChannelAnalyticsCache } from '@/utils/channelAnalyticsCache';
import WorkspaceSkeleton from '@/components/WorkspaceSkeleton';
import DateRangePicker from '@/components/common/DateRangePicker';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import { COMPLAINT_DATE_PRESETS, getComplaintDateRange } from '@/utils/complaintFilters';
import styles from './ChannelAnalyticsDashboard.module.css';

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
    description: 'Monitor agent call volume, answered vs missed calls, and total talk duration.',
    defaultPreset: 'this_month',
    Icon: Headphones,
    accent: '#0284c7',
  },
  'ai-voice-analytics': {
    title: 'AI Voice Call Center',
    description: 'Track automated AI voice calls, campaign execution, and average conversation duration.',
    defaultPreset: 'this_month',
    Icon: Bot,
    accent: '#7c3aed',
  },
  'field-force-analytics': {
    title: 'Field Force & Visits',
    description: 'Monitor field visits, active assignments, completed tasks, and overdue visits.',
    defaultPreset: 'this_month',
    Icon: Navigation,
    accent: '#0d9488',
  },
  'task-planner-analytics': {
    title: 'Task Planner',
    description: 'Track daily planned tasks, completion rate, and carried-forward backlog.',
    defaultPreset: 'this_month',
    Icon: CalendarCheck,
    accent: '#6366f1',
  },
  'sales-targets-analytics': {
    title: 'Sales Targets & Locations',
    description: 'Review mapped target locations, assignments, and revenue target achievement.',
    defaultPreset: 'all',
    Icon: Target,
    accent: '#d97706',
  },
  'finance-gst-analytics': {
    title: 'Billing & GST Book',
    description: 'Analyze sales invoices, purchases/expenses, receipts collected, and unpaid docs.',
    defaultPreset: 'this_month',
    Icon: IndianRupee,
    accent: '#059669',
  },
  'payroll-analytics': {
    title: 'Payroll & Salary',
    description: 'Track salary profiles, payroll runs, gross/net payouts, and active advances.',
    defaultPreset: 'all',
    Icon: Briefcase,
    accent: '#2563eb',
  },
  'compliance-assets-analytics': {
    title: 'Compliance & Assets',
    description: 'Monitor licenses, upcoming expiries, expired items, and company asset custody.',
    defaultPreset: 'all',
    Icon: ShieldCheck,
    accent: '#0891b2',
  },
  'messaging-analytics': {
    title: 'WhatsApp & Email Campaigns',
    description: 'Track WhatsApp delivery performance, failures, and logged email outreach.',
    defaultPreset: 'this_month',
    Icon: MessageSquare,
    accent: '#16a34a',
  },
};

const TONE_COLORS = {
  info: '#4f46e5',
  success: '#059669',
  warning: '#d97706',
  danger: '#e11d48',
  violet: '#7c3aed',
};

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

const KPI_FALLBACK_COLORS = ['#4f46e5', '#059669', '#e11d48', '#7c3aed', '#d97706'];

const countFmt = new Intl.NumberFormat('en-IN');
const currencyFmt = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const shortDate = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
const fullDate = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
const dateTimeFmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

function fmtVal(value, format = 'count') {
  if (value == null || Number.isNaN(Number(value))) return '—';
  const num = Number(value);
  if (format === 'currency') return currencyFmt.format(num);
  if (format === 'percent') return `${num}%`;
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
  if (['completed', 'done', 'answered', 'paid', 'active', 'sent', 'approved', 'delivered', 'success', 'issued'].some(k => s.includes(k))) return 'success';
  if (['fail', 'miss', 'expired', 'overdue', 'cancel', 'reject', 'busy'].some(k => s.includes(k))) return 'danger';
  if (['pending', 'draft', 'partial', 'warning', 'carried', 'in progress', 'scheduled', 'high', 'urgent'].some(k => s.includes(k))) return 'warning';
  return 'neutral';
}

export default function ModuleAnalyticsDashboard({ page, title, tenantId, userCompany, branch, onOpenOperations }) {
  const meta = PAGE_META[page] || {
    title: title || 'Module Analytics',
    description: 'Live operational analytics report.',
    defaultPreset: 'this_month',
    Icon: Activity,
    accent: '#2563eb',
  };
  const Icon = meta.Icon;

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

  const filteredRecords = useMemo(() => {
    const list = data?.records || [];
    const term = search.trim().toLowerCase();
    if (!term) return list;
    return list.filter(row => Object.values(row).some(v => v != null && String(v).toLowerCase().includes(term)));
  }, [data?.records, search]);

  const safePage = Math.min(tablePage, Math.max(1, Math.ceil(filteredRecords.length / (pageSize === 100000 ? (filteredRecords.length || 1) : pageSize))));
  const pageSlice = pageSize === 100000 ? filteredRecords : filteredRecords.slice((safePage - 1) * pageSize, safePage * pageSize);

  return (
    <div data-spc-module-theme className={styles.dashboard} aria-busy={isLoading}>
      <header className={styles.header}>
        <div className={styles.toolbar} role="group" aria-label="Module analytics toolbar">
          <div className={styles.toolbarLeft}>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', paddingInline: '0.2rem' }}>
              <span style={{ display: 'grid', placeItems: 'center', width: '1.85rem', height: '1.85rem', borderRadius: '0.5rem', background: `color-mix(in srgb, ${meta.accent} 14%, var(--report-surface))`, color: `color-mix(in srgb, ${meta.accent} 70%, var(--report-text))` }}>
                <Icon size={15} aria-hidden="true" />
              </span>
              <span style={{ fontWeight: 750, fontSize: '0.9rem', color: 'var(--report-text)' }}>{meta.title}</span>
            </div>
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
              className={styles.dbStatus}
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
            <button type="button" className={styles.refresh} aria-label="Refresh report" onClick={handleRefresh}>
              <RefreshCw size={14} className={isLoading ? styles.spin : undefined} aria-hidden="true" />
            </button>
            <button type="button" className={styles.openOperations} onClick={onOpenOperations}>
              Open Module <ArrowUpRight size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem', marginBottom: '0.65rem', padding: '0.55rem 0.8rem', borderRadius: '0.65rem', border: '1px solid var(--report-line)', background: 'var(--report-surface)' }}>
        <span style={{ fontSize: '0.78rem', color: 'var(--report-muted)' }}>{meta.description}</span>
        <span style={{ fontSize: '0.72rem', fontWeight: 700, padding: '0.18rem 0.55rem', borderRadius: '999px', background: 'var(--report-raised)', border: '1px solid var(--report-line)', color: 'var(--report-text)' }}>
          {displayRange}
        </span>
      </div>

      {!data ? (
        isTimedOut ? (
          <div className={`${styles.status} ${styles.statusRow}`} role="alert">
            <span>Taking longer than expected to load this dashboard.</span>
            <button type="button" className={styles.retryBtn} onClick={handleRefresh}>Retry</button>
          </div>
        ) : (
          <>
            <dl className={styles.kpis} aria-busy="true">
              {(LOADING_KPI_LABELS[page] || ['Total', 'Active', 'Completed', 'Pending', 'Rate']).map((label, idx) => (
                <div
                  key={label}
                  className={styles.metric}
                  style={{ '--kpi-accent': KPI_FALLBACK_COLORS[idx % KPI_FALLBACK_COLORS.length] }}
                >
                  <div className={styles.metricTop}>
                    <dt>{label}</dt>
                    <span className={styles.metricIcon}><Icon size={14} aria-hidden="true" /></span>
                  </div>
                  <dd>—</dd>
                  <span className={styles.metricSub}>Loading…</span>
                </div>
              ))}
            </dl>
            <WorkspaceSkeleton variant="analytics" />
          </>
        )
      ) : !data.success ? (
        <div className={`${styles.status} ${styles.statusRow}`} role="alert">
          <span>{data.error || 'Report could not be loaded.'}</span>
          <button type="button" className={styles.retryBtn} onClick={handleRefresh}>Retry</button>
        </div>
      ) : (
        <div className={isLoading ? styles.contentRefreshing : undefined}>
          {isTimedOut && (
            <div className={styles.staleNotice} role="status">
              <span>Refresh is taking longer than expected. Showing last loaded data.</span>
              <button type="button" className={styles.retryBtn} onClick={handleRefresh}>Retry</button>
            </div>
          )}
          {/* KPI Hero Strip */}
          <dl className={`${styles.kpis} lux-stagger`}>
            {(data.kpis || []).map((kpi, idx) => {
              const color = TONE_COLORS[kpi.tone] || KPI_FALLBACK_COLORS[idx % KPI_FALLBACK_COLORS.length] || meta.accent;
              return (
                <div
                  key={kpi.key}
                  className={styles.metric}
                  style={{ '--kpi-accent': color }}
                >
                  <div className={styles.metricTop}>
                    <dt>{kpi.label}</dt>
                    <span className={styles.metricIcon}><Icon size={14} aria-hidden="true" /></span>
                  </div>
                  <dd>{fmtVal(kpi.value, kpi.format)}</dd>
                  <span className={styles.metricSub}>{kpi.subtext || displayRange}</span>
                </div>
              );
            })}
          </dl>

          {/* Visual Charts & Breakdowns */}
          <div className={styles.reports}>
            <section className={styles.panel} aria-label={data.chart?.title || 'Activity trend'}>
              <h2>{data.chart?.title || 'Daily trend'}</h2>
              <div className={styles.legend}>
                <span><i />{data.chart?.primary || 'Count'}</span>
                {data.chart?.secondary && <span><i />{data.chart.secondary}</span>}
              </div>
              {(data.trend || []).length === 0 ? (
                <div className={styles.status} role="status" style={{ marginTop: '0.5rem' }}>No activity in selected period.</div>
              ) : (
                <div className={styles.chart}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.trend} margin={{ top: 10, right: 10, bottom: 0, left: 0 }} accessibilityLayer>
                      <CartesianGrid vertical={false} stroke="var(--report-line)" strokeDasharray="4 5" />
                      <XAxis dataKey="day" tickFormatter={d => fmtDay(d, shortDate)} tick={{ fill: 'var(--report-muted)', fontSize: 12 }} minTickGap={24} tickLine={false} axisLine={false} />
                      <YAxis allowDecimals={false} width={36} tick={{ fill: 'var(--report-muted)', fontSize: 12 }} tickLine={false} axisLine={false} />
                      <Tooltip
                        labelFormatter={d => fmtDay(d, fullDate)}
                        cursor={{ fill: 'var(--report-raised)' }}
                        contentStyle={{ background: 'color-mix(in srgb, var(--report-surface) 92%, transparent)', borderColor: 'var(--report-line)', borderRadius: 10, color: 'var(--report-text)' }}
                      />
                      <Bar dataKey="value" name={data.chart?.primary || 'Count'} radius={[5, 5, 0, 0]} maxBarSize={36} fill={meta.accent} isAnimationActive={false} />
                      {data.chart?.secondary && (
                        <Bar dataKey="secondary" name={data.chart.secondary} radius={[5, 5, 0, 0]} maxBarSize={36} fill="var(--report-series-secondary)" isAnimationActive={false} />
                      )}
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>

            <div className={styles.breakdowns}>
              {(data.breakdowns || []).filter(g => (g.rows || []).length > 0).length === 0 ? (
                <section className={styles.panel}>
                  <h2>Breakdowns</h2>
                  <p className={styles.panelCaption}>No breakdown data for the selected period.</p>
                </section>
              ) : (
                (data.breakdowns || []).filter(g => (g.rows || []).length > 0).map(group => {
                  const maxVal = group.rows[0]?.count || 1;
                  return (
                    <section key={group.title} className={styles.panel} aria-label={group.title}>
                      <h2>{group.title}</h2>
                      <ul className={styles.breakdown}>
                        {group.rows.map(row => (
                          <li key={row.label}>
                            <div>
                              <span>{row.label}</span>
                              <strong>{fmtVal(row.count, group.format || 'count')}</strong>
                            </div>
                            <span className={styles.barTrack} aria-hidden="true">
                              <span style={{ width: `${Math.max(2, (row.count / maxVal) * 100)}%`, background: meta.accent }} />
                            </span>
                          </li>
                        ))}
                      </ul>
                    </section>
                  );
                })
              )}
            </div>
          </div>

          {/* Searchable Paginated Live Records Table */}
          <section className={styles.liveTableCard} aria-label={`${meta.title} records`}>
            <div className={styles.liveTableHeader}>
              <div className={styles.liveTableTitle}>
                <h2>Records <span className={styles.liveTableCount}>({filteredRecords.length})</span></h2>
              </div>
              <div className={styles.liveTableControls}>
                <div className={styles.liveSearchWrap}>
                  <Search size={13} aria-hidden="true" />
                  <input
                    type="search"
                    value={search}
                    onChange={e => { setSearch(e.target.value); setTablePage(1); }}
                    placeholder="Search records..."
                    aria-label="Search records"
                  />
                  {search && (
                    <button type="button" className={styles.liveSearchClear} onClick={() => { setSearch(''); setTablePage(1); }} aria-label="Clear search">
                      <X size={12} aria-hidden="true" />
                    </button>
                  )}
                </div>
                <button type="button" className={styles.liveManageBtn} onClick={onOpenOperations}>
                  Manage <ArrowUpRight size={13} aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className={styles.recordsScroll} role="region" aria-label={`${meta.title} table`} tabIndex={0}>
              <table className={styles.liveTable}>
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
                      <td colSpan={Math.max(1, (data.columns || []).length)} className={styles.liveEmpty}>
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
                          <td key={col.key} style={{ textAlign: col.align || 'left' }} className={col.type === 'currency' || col.type === 'number' || col.type === 'date' ? styles.liveNum : undefined}>
                            {col.type === 'badge' ? (
                              <span className={styles.liveBadge} data-tone={badgeTone(raw)}>{content}</span>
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

            <StandardTablePagination
              currentPage={safePage}
              totalRecords={filteredRecords.length}
              pageSize={pageSize}
              onPageChange={setTablePage}
              onPageSizeChange={size => { setPageSize(size); setTablePage(1); }}
            />
          </section>
        </div>
      )}
    </div>
  );
}
