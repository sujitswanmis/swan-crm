'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Building2, ChartNoAxesColumnIncreasing, ChevronDown, Clock, Database, IndianRupee, Package, Phone, RefreshCw, Search, ShieldAlert, Truck, User, Users, X } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { getMemoryChannelAnalytics, readChannelAnalyticsCache, touchChannelAnalyticsCache, writeChannelAnalyticsCache } from '@/utils/channelAnalyticsCache';

async function fetchChannelAnalyticsReport(payload, signal) {
  const res = await fetch('/api/analytics/report', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind: 'channel', payload }),
    signal,
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json) {
    return { success: false, error: json?.error || 'The report could not be loaded. Try refreshing.' };
  }
  return json;
}
import WorkspaceSkeleton from '@/components/WorkspaceSkeleton';
import DateRangePicker from '@/components/common/DateRangePicker';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import { COMPLAINT_DATE_PRESETS, getComplaintDateRange } from '@/utils/complaintFilters';
import { ColumnResizer, useTableColumnResize } from '@/utils/tableColumnResize';
import styles from './ChannelAnalyticsDashboard.module.css';

const PICKER_PRESETS = COMPLAINT_DATE_PRESETS
  .filter(([id]) => !['last_7_days', 'last_30_days', 'custom'].includes(id))
  .map(([id, label]) => ({ id, label }));
const DB_STATUS_LABELS = { active: 'Local DB', syncing: 'Syncing…', live: 'Live', unavailable: 'DB Offline' };

const REPORTS = {
  party_master: {
    title: 'Party Master Dashboard',
    description: 'Track partner registrations, current activation and onboarding by branch.',
    chart: 'Daily partner registrations',
    primary: 'Party entries',
    metrics: [
      ['total', 'Party entries', Building2, 'count', '#4f46e5'],
      ['activePartners', 'Active partners', ChartNoAxesColumnIncreasing, 'count', '#059669'],
      ['onboarding', 'In onboarding', Clock, 'count', '#7c3aed'],
      ['distributors', 'Distributors', Truck, 'count', '#0284c7'],
      ['dealers', 'Dealers', Package, 'count', '#d97706'],
      ['subDealers', 'Sub-dealers', Users, 'count', '#0d9488'],
      ['inactiveOrHold', 'Hold / Inactive', ShieldAlert, 'count', '#e11d48'],
    ],
    note: 'Totals cover party records created in the selected period. Activation and onboarding reflect their current status.',
  },
  order_followup: {
    title: 'Order Desk Calling',
    description: 'Track partner follow-up activity and conversion from logged calls.',
    chart: 'Daily calling activity',
    primary: 'Calls logged',
    metrics: [
      ['total', 'Calls logged', Phone, 'count', '#4f46e5'],
      ['orders', 'Orders placed', Package, 'count', '#059669'],
      ['conversion', 'Conversion rate', ChartNoAxesColumnIncreasing, 'percent', '#7c3aed'],
      ['callbacks', 'Callbacks logged', Clock, 'count', '#d97706'],
      ['unreachable', 'Unreachable', ShieldAlert, 'count', '#e11d48'],
    ],
  },
  order_pipeline: {
    title: 'Order Pipeline',
    description: 'Track sales bookings and the current delivery stages of orders created in the selected period.',
    chart: 'Daily order bookings',
    primary: 'Orders booked',
    metrics: [
      ['orders', 'Orders booked', Package, 'count', '#4f46e5'],
      ['value', 'Booked value', IndianRupee, 'currency', '#059669'],
      ['open', 'Open pipeline records', Clock, 'count', '#d97706'],
      ['delivered', 'Delivered records', Truck, 'count', '#0d9488'],
    ],
    note: 'Booking totals exclude draft and cancelled orders and split lots. The stage breakdown includes split lots.',
  },
  complaints: {
    title: 'Complaint Dashboard',
    description: 'Track complaint volume, current resolution status and SLA breaches for tickets created in the selected period.',
    chart: 'Daily complaints logged',
    primary: 'Complaints logged',
    secondary: 'Now closed',
    metrics: [
      ['total', 'Total complaints', ChartNoAxesColumnIncreasing, 'count', '#4f46e5'],
      ['open', 'Open complaints', Clock, 'count', '#d97706'],
      ['closed', 'Closed complaints', Package, 'count', '#059669'],
      ['rejected', 'Rejected', X, 'count', '#64748b'],
      ['breached', 'Active SLA breaches', ShieldAlert, 'count', '#e11d48'],
      ['avgResolutionHours', 'Avg resolution', Clock, 'hours', '#0284c7'],
    ],
  },
};

const valueFormats = {
  count: new Intl.NumberFormat('en-IN'),
  percent: new Intl.NumberFormat('en-IN', { style: 'percent', maximumFractionDigits: 1 }),
  currency: new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }),
  difference: new Intl.NumberFormat('en-IN', { maximumFractionDigits: 1, signDisplay: 'exceptZero' }),
  hours: {
    format(value) {
      const h = Number(value);
      if (!Number.isFinite(h) || h < 0) return '—';
      if (h < 24) return `${h.toFixed(h < 10 ? 1 : 0)}h`;
      return `${(h / 24).toFixed(1)}d`;
    },
  },
};
const shortDate = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
const fullDate = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
const dateTime = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata',
});
const ordersChart = { chart: 'Daily orders placed', primary: 'Orders placed' };
const outcomeKeys = { total: 'all', orders: 'ORDER_PLACED', callbacks: 'RESCHEDULED', unreachable: 'UNREACHABLE' };
const callbackLabels = { overdue: 'Overdue', today: 'Due Today', upcoming: 'Upcoming' };
const columnWidths = { time: 178, party: 228, caller: 148, branch: 235, outcome: 145, reference: 150 };

function formatDate(day, formatter = shortDate) {
  return formatter.format(new Date(day + 'T12:00:00+05:30'));
}

function employeeSelectionLabel(employees, fallback) {
  if (employees.length === 1) return employees[0].name;
  return employees.length ? employees.length + ' team members' : fallback;
}

function ActivityChart({ report, rows, compact = false }) {
  const tickFormat = rows[0]?.day.slice(0, 4) === rows.at(-1)?.day.slice(0, 4) ? shortDate : fullDate;
  return (
    <section className={compact ? styles.panel + ' ' + styles.compactPanel : styles.panel} aria-label={report.chart}>
      <h2>{report.chart}</h2>
      <div className={styles.legend}>
        <span><i />{report.primary}</span>
        {report.secondary && <span><i />{report.secondary}</span>}
      </div>
      <div className={compact ? styles.compactChart : styles.chart}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} margin={{ top: 10, right: 10, bottom: 0, left: 0 }} accessibilityLayer>
            <CartesianGrid vertical={false} stroke="var(--report-line)" strokeDasharray="4 5" />
            <XAxis dataKey="day" tickFormatter={day => formatDate(day, tickFormat)} tick={{ fill: 'var(--report-muted)', fontSize: 12 }} minTickGap={24} tickLine={false} axisLine={false} />
            <YAxis allowDecimals={false} width={35} tick={{ fill: 'var(--report-muted)', fontSize: 12 }} tickLine={false} axisLine={false} />
            <Tooltip
              labelFormatter={day => formatDate(day, fullDate)}
              cursor={{ fill: 'var(--report-raised)' }}
              contentStyle={{ background: 'color-mix(in srgb, var(--report-surface) 88%, transparent)', borderColor: 'var(--report-line)', borderRadius: 10, color: 'var(--report-text)', backdropFilter: 'blur(12px)' }}
            />
            <Bar dataKey={compact ? 'secondary' : 'value'} name={report.primary} radius={[5, 5, 0, 0]} maxBarSize={34} fill={compact ? 'var(--report-series-secondary)' : 'var(--report-series-primary)'} isAnimationActive animationDuration={360} />
            {report.secondary && <Bar dataKey="secondary" name={report.secondary} radius={[5, 5, 0, 0]} maxBarSize={34} fill="var(--report-series-secondary)" isAnimationActive animationDuration={360} />}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}

const DONUT_PALETTE = ['#06b6d4', '#7850e8', '#059669', '#f59e0b', '#4655e5', '#e11d48', '#0d9488', '#64748b'];

function DonutBreakdown({ group, total, onSelect }) {
  const rows = (group?.rows || []).filter(r => Number(r.count) > 0);
  const sum = total ?? (rows.reduce((acc, r) => acc + (Number(r.count) || 0), 0) || 1);
  let offset = 0;
  const arcs = rows.map((row, idx) => {
    const share = sum > 0 ? (Number(row.count) / sum) * 100 : 0;
    const arc = { ...row, color: DONUT_PALETTE[idx % DONUT_PALETTE.length], share, start: offset };
    offset += share;
    return arc;
  });

  return (
    <section className={styles.panel} aria-label={group.title}>
      <h2>{group.title}</h2>
      {arcs.length === 0 ? (
        <p className={styles.panelCaption}>No breakdown data in this period.</p>
      ) : (
        <div className={styles.donutBody}>
          <div className={styles.donutRing}>
            <svg viewBox="0 0 120 120" aria-hidden="true">
              {arcs.map(arc => (
                <circle
                  key={arc.label}
                  cx="60"
                  cy="60"
                  r="49"
                  fill="none"
                  stroke={arc.color}
                  strokeWidth="15"
                  pathLength="100"
                  strokeDasharray={`${arcs.length === 1 ? 100 : Math.max(0.6, arc.share - Math.min(0.6, arc.share * 0.1))} 100`}
                  strokeDashoffset={-arc.start}
                  transform="rotate(-90 60 60)"
                  style={{ cursor: onSelect ? 'pointer' : 'default' }}
                  onClick={onSelect ? event => onSelect('outcome', arc.key, arc.label, event.currentTarget) : undefined}
                >
                  <title>{`${arc.label}: ${(group.format === 'currency' ? valueFormats.currency : valueFormats.count).format(arc.count)}`}</title>
                </circle>
              ))}
            </svg>
            <span className={styles.donutCenter}>
              <strong>{(group.format === 'currency' ? valueFormats.currency : valueFormats.count).format(total ?? sum)}</strong>
              {group.format === 'currency' ? 'Total' : 'Records'}
            </span>
          </div>
          <div className={styles.donutLegend}>
            {arcs.map(arc => onSelect ? (
              <button
                key={arc.label}
                type="button"
                className={styles.donutLegendRow}
                onClick={event => onSelect('outcome', arc.key, arc.label, event.currentTarget)}
              >
                <i style={{ backgroundColor: arc.color }} aria-hidden="true" />
                <span title={arc.label}>{arc.label}</span>
                <strong>{valueFormats.count.format(arc.count)}</strong>
                <span className={styles.donutLegendPct}>{arc.share < 1 ? '<1' : Math.round(arc.share)}%</span>
              </button>
            ) : (
              <div key={arc.label} className={styles.donutLegendRow}>
                <i style={{ backgroundColor: arc.color }} aria-hidden="true" />
                <span title={arc.label}>{arc.label}</span>
                <strong>{(group.format === 'currency' ? valueFormats.currency : valueFormats.count).format(arc.count)}</strong>
                <span className={styles.donutLegendPct}>{arc.share < 1 ? '<1' : Math.round(arc.share)}%</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

function Breakdown({ group, total, onSelect }) {
  const denominator = (total ?? group.rows[0]?.count) || 1;
  return (
    <section className={styles.panel} aria-label={group.title}>
      <h2>{group.title}</h2>
      <ul className={onSelect ? styles.outcomeList : styles.breakdown}>
        {group.rows.map(row => (
          <li key={row.label}>
            {onSelect ? (
              <button type="button" className={styles.outcomeButton} onClick={event => onSelect('outcome', row.key, row.label, event.currentTarget)}>
                <span>{row.label}</span>
                <strong>{valueFormats.count.format(row.count)} · {valueFormats.percent.format(row.count / denominator)}</strong>
              </button>
            ) : (
              <div><span>{row.label}</span><strong>{(group.format === 'currency' ? valueFormats.currency : valueFormats.count).format(row.count)}</strong></div>
            )}
            <span className={styles.barTrack} aria-hidden="true">
              <span style={{ width: (row.count / denominator * 100) + '%' }} />
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function formatTimestamp(value) {
  const timestamp = value ? Date.parse(value) : NaN;
  return Number.isFinite(timestamp) ? dateTime.format(timestamp) : '—';
}

const LIVE_TABLE_META = {
  party_master: { title: 'Partners in Period', searchPlaceholder: 'Search firm, code, branch...', filterLabel: 'All Stages', getFilter: r => r.stage },
  order_followup: { title: 'Calling Activity Log', searchPlaceholder: 'Search partner, code, caller, order #...', filterLabel: 'All Outcomes', getFilter: r => r.outcome },
  order_pipeline: { title: 'Sales Orders Pipeline', searchPlaceholder: 'Search order #, partner, code...', filterLabel: 'All Stages', getFilter: r => r.stageKey },
  complaints: { title: 'Complaint Tickets', searchPlaceholder: 'Search ticket #, partner, category...', filterLabel: 'All Stages', getFilter: r => r.stage },
};

function LiveAnalyticsRecordsTable({ page, records = [], onOpenOperations }) {
  const meta = LIVE_TABLE_META[page];
  const [query, setQuery] = useState('');
  const [filterVal, setFilterVal] = useState('ALL');
  const [tablePage, setTablePage] = useState(1);
  const [pageSize, setPageSize] = useState(reportPageSize);

  const filterOptions = useMemo(() => {
    if (!meta) return [];
    const seen = new Set();
    for (const r of records) {
      const val = meta.getFilter(r);
      if (val && val !== '—') seen.add(val);
    }
    return [...seen].sort();
  }, [records, meta]);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return records.filter(row => {
      if (filterVal !== 'ALL' && meta.getFilter(row) !== filterVal) return false;
      if (!term) return true;
      return Object.values(row).some(v => v != null && String(v).toLowerCase().includes(term));
    });
  }, [records, query, filterVal, meta]);

  const safePage = Math.min(tablePage, Math.max(1, Math.ceil(filtered.length / (pageSize === 100000 ? (filtered.length || 1) : pageSize))));
  const slice = pageSize === 100000 ? filtered : filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  if (!meta) return null;

  return (
    <section className={styles.liveTableCard} aria-label={meta.title}>
      <div className={styles.liveTableHeader}>
        <div className={styles.liveTableTitle}>
          <h2>{meta.title} <span className={styles.liveTableCount}>({filtered.length})</span></h2>
        </div>
        <div className={styles.liveTableControls}>
          <div className={styles.liveSearchWrap}>
            <Search size={13} aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={e => { setQuery(e.target.value); setTablePage(1); }}
              placeholder={meta.searchPlaceholder}
              aria-label={meta.searchPlaceholder}
            />
            {query && (
              <button type="button" className={styles.liveSearchClear} onClick={() => { setQuery(''); setTablePage(1); }} aria-label="Clear search">
                <X size={12} aria-hidden="true" />
              </button>
            )}
          </div>
          {filterOptions.length > 1 && (
            <select
              value={filterVal}
              onChange={e => { setFilterVal(e.target.value); setTablePage(1); }}
              aria-label={meta.filterLabel}
              className={styles.liveSelect}
            >
              <option value="ALL">{meta.filterLabel} ({records.length})</option>
              {filterOptions.map(opt => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          )}
          <button type="button" className={styles.liveManageBtn} onClick={onOpenOperations}>
            Manage <ArrowUpRight size={13} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className={styles.recordsScroll} role="region" aria-label={meta.title + ' table'} tabIndex={0}>
        <table className={styles.liveTable}>
          <thead>
            {page === 'party_master' && (
              <tr>
                <th>Partner &amp; Code</th>
                <th>Tier</th>
                <th>Stage</th>
                <th>Status</th>
                <th>Branch</th>
                <th>Created (IST)</th>
              </tr>
            )}
            {page === 'order_followup' && (
              <tr>
                <th>Call Time (IST)</th>
                <th>Partner &amp; Code</th>
                <th>Caller</th>
                <th>Outcome</th>
                <th>Order #</th>
                <th>Branch</th>
              </tr>
            )}
            {page === 'order_pipeline' && (
              <tr>
                <th>Order #</th>
                <th>Partner &amp; Code</th>
                <th>Stage</th>
                <th>Value</th>
                <th>Status</th>
                <th>Created (IST)</th>
              </tr>
            )}
            {page === 'complaints' && (
              <tr>
                <th>Ticket #</th>
                <th>Partner / Customer</th>
                <th>Category &amp; Dept</th>
                <th>Stage</th>
                <th>Status &amp; SLA</th>
                <th>Created (IST)</th>
              </tr>
            )}
          </thead>
          <tbody>
            {slice.length === 0 ? (
              <tr>
                <td colSpan={6} className={styles.liveEmpty}>No matching records in selected period.</td>
              </tr>
            ) : slice.map(row => (
              <tr key={row.id}>
                {page === 'party_master' && (
                  <>
                    <td><strong>{row.name}</strong>{row.code && <small>{row.code}</small>}</td>
                    <td><span className={styles.liveBadge}>{row.tier}</span></td>
                    <td><span className={styles.liveBadge}>{row.stage}</span></td>
                    <td><span className={styles.liveBadge} data-tone={String(row.status).toLowerCase() === 'active' ? 'success' : 'neutral'}>{row.status}</span></td>
                    <td>{row.branch}</td>
                    <td className={styles.liveNum}>{formatTimestamp(row.createdAt)}</td>
                  </>
                )}
                {page === 'order_followup' && (
                  <>
                    <td className={styles.liveNum}>{formatTimestamp(row.loggedAt)}</td>
                    <td><strong>{row.party}</strong>{row.partyCode && <small>{row.partyCode}</small>}</td>
                    <td>{row.caller}</td>
                    <td><span className={styles.liveBadge} data-tone={row.outcome === 'Order placed' ? 'success' : row.outcome === 'Unreachable' ? 'danger' : 'neutral'}>{row.outcome}</span></td>
                    <td className={styles.liveNum}>{row.orderNumber || '—'}</td>
                    <td>{row.branch}</td>
                  </>
                )}
                {page === 'order_pipeline' && (
                  <>
                    <td className={styles.liveNum}><strong>{row.orderNumber}</strong></td>
                    <td><strong>{row.party}</strong>{row.partyCode && <small>{row.partyCode}</small>}</td>
                    <td><span className={styles.liveBadge}>{row.stage}</span></td>
                    <td className={styles.liveNum}><strong>{valueFormats.currency.format(row.amount || 0)}</strong></td>
                    <td><span className={styles.liveBadge} data-tone={row.stageKey === 'S13' ? 'success' : row.stageKey === 'CANCELLED' ? 'danger' : 'neutral'}>{row.status}</span></td>
                    <td className={styles.liveNum}>{formatTimestamp(row.createdAt)}</td>
                  </>
                )}
                {page === 'complaints' && (
                  <>
                    <td className={styles.liveNum}><strong>{row.ticketNumber}</strong></td>
                    <td><strong>{row.party}</strong>{row.partyCode && <small>{row.partyCode}</small>}</td>
                    <td><strong>{row.category}</strong><small>{row.department}</small></td>
                    <td><span className={styles.liveBadge}>{row.stage}</span></td>
                    <td>
                      <span className={styles.liveBadge} data-tone={row.status === 'COMPLETED' ? 'success' : row.status === 'REJECTED' ? 'neutral' : row.breached ? 'danger' : 'warning'}>
                        {row.status === 'COMPLETED' ? 'Closed' : row.status === 'REJECTED' ? 'Rejected' : row.breached ? 'SLA Breached' : 'Open'}
                      </span>
                    </td>
                    <td className={styles.liveNum}>{formatTimestamp(row.createdAt)}</td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <StandardTablePagination
        currentPage={safePage}
        totalRecords={filtered.length}
        pageSize={pageSize}
        onPageChange={setTablePage}
        onPageSizeChange={size => { setPageSize(size); setTablePage(1); }}
      />
    </section>
  );
}

function formatCallback(row) {
  return row.dueTime ? formatTimestamp(row.dueTime) : formatDate(row.dueDay, fullDate) + ' · Time not set';
}

function reportPageSize() {
  try {
    const stored = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}').defaultPageSize;
    if (stored === 'All') return 100000;
    const size = Number(stored);
    if (Number.isInteger(size) && size > 0 && size <= 100000) return size;
  } catch {
    // Browser storage may be unavailable.
  }
  return 15;
}

function CallingRecords({ request, filter, onClose }) {
  const region = useRef(null);
  const headingId = useId();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(reportPageSize);
  const [result, setResult] = useState(null);
  const key = page + ':' + pageSize;
  const current = result?.key === key ? result.payload : null;
  const { kind, filterKey, title } = filter;
  const isQueue = kind === 'queue';
  const columns = [
    ['time', isQueue ? 'Callback time (IST)' : 'Call logged (IST)'],
    ['party', 'Partner'], ['caller', 'Caller'], ['branch', 'Branch'], ['outcome', 'Outcome'],
    ['reference', isQueue ? 'Call logged (IST)' : 'Order reference'],
  ];
  const sizing = useTableColumnResize('orderDeskAnalyticsColumnWidths', columnWidths);

  useEffect(() => {
    region.current?.focus();
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    fetchChannelAnalyticsReport({ ...request, detail: { kind, key: filterKey, page, pageSize } }, controller.signal).then(payload => {
      if (active) setResult({ key, payload });
    }).catch(err => {
      if (!active || err?.name === 'AbortError') return;
      setResult({ key, payload: { success: false, error: 'The records could not be loaded.' } });
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [request, kind, filterKey, page, pageSize, key]);

  return (
    <section ref={region} tabIndex={-1} className={styles.recordsPanel} aria-labelledby={headingId} aria-busy={!current}>
      <div className={styles.recordsHeading}>
        <h2 id={headingId}>{title}</h2>
        <button type="button" className={styles.closeRecords} onClick={onClose} aria-label="Close records"><X size={18} aria-hidden="true" /></button>
      </div>
      {!current ? <p role="status">Loading records…</p> : !current.success ? <p role="alert">{current.error}</p> : (
        <>
          <div className={styles.recordsScroll} role="region" aria-label={title + ' table'} tabIndex={0}>
            <table className={styles.recordsTable} style={{ minWidth: sizing.getTotalTableWidth() }}>
              <colgroup>{columns.map(([id]) => <col key={id} style={{ width: sizing.colWidths[id] }} />)}</colgroup>
              <thead>
                <tr>{columns.map(([id, label]) => <th key={id} scope="col">
                  {label}
                  <ColumnResizer colKey={id} isResizing={sizing.isResizing(id)} onResizeStart={sizing.handleResizeStart} onReset={sizing.resetColWidth} />
                </th>)}</tr>
              </thead>
              <tbody>
                {current.detail.rows.map(row => (
                  <tr key={row.id}>
                    <td>{isQueue ? formatCallback(row) : formatTimestamp(row.loggedAt)}</td>
                    <td><strong>{row.party}</strong>{row.partyCode && <small>{row.partyCode}</small>}</td>
                    <td>{row.caller}</td><td>{row.branch}</td><td>{row.outcome}</td>
                    <td>{isQueue ? formatTimestamp(row.loggedAt) : row.orderNumber || '—'}</td>
                  </tr>
                ))}
                {!current.detail.rows.length && <tr><td colSpan={columns.length}>No matching records.</td></tr>}
              </tbody>
            </table>
          </div>
          <StandardTablePagination currentPage={current.detail.page} totalRecords={current.detail.total} pageSize={pageSize}
            onPageChange={setPage} onPageSizeChange={size => { setPageSize(size); setPage(1); }} />
        </>
      )}
    </section>
  );
}

function CallComparison({ comparison, current }) {
  const { range, kpis } = comparison;
  const rows = [
    ['Calls logged', kpis.total, current.total, 'count'],
    ['Unreachable rate', kpis.total ? kpis.unreachable / kpis.total : null, current.total ? current.unreachable / current.total : null, 'percent'],
    ['Conversion', kpis.conversion, current.conversion, 'percent'],
  ];
  return (
    <section className={styles.panel} aria-label="Previous period comparison">
      <h2>Previous period</h2>
      <p className={styles.panelCaption}>{formatDate(range.startDate, fullDate)}{range.startDate !== range.endDate ? ' – ' + formatDate(range.endDate, fullDate) : ''}</p>
      <ul className={styles.compareList}>
        {rows.map(([label, previous, value, format]) => {
          const change = value == null || previous == null ? null : (value - previous) * (format === 'percent' ? 100 : 1);
          const formatted = change == null ? '—' : valueFormats.difference.format(change) + (format === 'percent' ? ' pp' : '');
          return <li key={label}><span>{label}<small>Previous {previous == null ? '—' : valueFormats[format].format(previous)}</small></span><strong>{formatted}</strong></li>;
        })}
      </ul>
    </section>
  );
}

function OrderDeskDashboard({ report, data, request, onOpenOperations }) {
  const [detail, setDetail] = useState(null);
  const activeButton = useRef(null);
  const { kpis, calling, total, trend, breakdowns } = data;
  const unreachableRate = total ? valueFormats.percent.format(kpis.unreachable / total) + ' of calls' : null;
  function showRecords(kind, filterKey, title, button) {
    activeButton.current = button;
    setDetail({ kind, filterKey, title });
  }
  function closeRecords() {
    setDetail(null);
    activeButton.current?.focus();
  }

  return (
    <>
      <div className={styles.kpis} aria-label="Calling metrics">
        {report.metrics.map(([key, label, Icon, format = 'count', accent = '#4655e5']) => {
          const outcome = outcomeKeys[key];
          if (key === 'conversion') {
            const pctVal = kpis[key] == null ? 0 : Math.max(0, Math.min(100, Math.round(Number(kpis[key]) * 100)));
            const gaugeTone = pctVal >= 40 ? '#059669' : pctVal >= 15 ? '#d97706' : '#7850e8';
            return (
              <div key={key} className={styles.metric + ' ' + styles.gaugeMetric} style={{ '--kpi-accent': gaugeTone }}>
                <div className={styles.gaugeWrap}>
                  <svg viewBox="0 0 80 80" aria-hidden="true">
                    <circle cx="40" cy="40" r="34" fill="none" stroke="currentColor" strokeOpacity="0.14" strokeWidth="7" />
                    <circle cx="40" cy="40" r="34" fill="none" stroke="currentColor" strokeWidth="7" strokeLinecap="round"
                      pathLength="100" strokeDasharray={`${pctVal} 100`} transform="rotate(-90 40 40)" />
                  </svg>
                  <strong>{kpis[key] == null ? '—' : `${pctVal}%`}</strong>
                </div>
                <div className={styles.metricBody}>
                  <span className={styles.callMetricLabel}>{label}</span>
                  <span className={styles.metricSub}>Orders ÷ calls</span>
                </div>
              </div>
            );
          }
          const subText = key === 'unreachable'
            ? (unreachableRate || 'No calls in period')
            : outcome ? 'Click to inspect' : 'Orders ÷ calls';
          const contents = <>
            <span className={styles.metricTop}>
              <span className={styles.metricIcon}><Icon size={15} aria-hidden="true" /></span>
              <span className={styles.callMetricLabel}>{label}</span>
            </span>
            <strong className={styles.callMetricValue}>{kpis[key] == null ? '—' : valueFormats[format].format(kpis[key])}</strong>
            <span className={styles.metricSub}>{subText}</span>
          </>;
          return outcome ? (
            <button key={key} type="button" className={styles.callMetricButton} style={{ '--kpi-accent': accent }} data-metric={key}
              aria-pressed={detail?.kind === 'outcome' && detail.filterKey === outcome}
              onClick={event => showRecords('outcome', outcome, label, event.currentTarget)}>{contents}</button>
          ) : <div key={key} className={styles.metric} style={{ '--kpi-accent': accent }}>{contents}</div>;
        })}
      </div>
      {detail && <CallingRecords key={detail.kind + ':' + detail.filterKey} filter={detail} request={request} onClose={closeRecords} />}
      <div className={styles.callOverview}>
        <div className={styles.reports}>
          {total ? <ActivityChart report={report} rows={trend} />
            : <div className={styles.status} role="status">No calls match the selected filters.</div>}
          <section className={styles.panel} aria-label="Callback queue">
            <h2>Callback queue</h2>
            <p className={styles.panelCaption}>Open callbacks as of now (IST)</p>
            {calling.callbacks ? (
              <div className={styles.queueBuckets}>
                {Object.entries(callbackLabels).map(([key, label]) => (
                  <button key={key} type="button" className={styles.queueButton} data-bucket={key}
                    aria-pressed={detail?.kind === 'queue' && detail.filterKey === key}
                    onClick={event => showRecords('queue', key, label + ' callbacks', event.currentTarget)}>
                    <span>{label}</span><strong>{valueFormats.count.format(calling.callbacks[key])}</strong>
                  </button>
                ))}
              </div>
            ) : <p className={styles.panelCaption}>Callback queue unavailable. Refresh to retry.</p>}
            {calling.dueSchedule && (
              <p className={styles.panelCaption}>
                Due / uncalled schedule: <strong>{valueFormats.count.format(calling.dueSchedule.total)}</strong> due ({valueFormats.count.format(calling.dueSchedule.overdue)} overdue · {valueFormats.count.format(calling.dueSchedule.today)} due today)
              </p>
            )}
            {calling.callbackPreview.length > 0 && <ul className={styles.callbackPreview}>
              {calling.callbackPreview.map(row => (
                <li key={row.id}>
                  <span><strong>{row.party}</strong><small>{row.caller}</small></span>
                  <span>{formatCallback(row)}</span>
                </li>
              ))}
            </ul>}
          </section>
          {total > 0 && <>
            <ActivityChart report={ordersChart} rows={trend} compact />
            <DonutBreakdown group={breakdowns[0]} total={total} onSelect={showRecords} />
          </>}
        </div>
        {(calling.comparison || calling.comparisonUnavailable || (total > 0 && calling.groups.length > 0)) && (
          <div className={styles.callGroups}>
            {calling.comparison && <CallComparison comparison={calling.comparison} current={kpis} />}
            {calling.comparisonUnavailable && <div className={styles.status} role="status">Previous-period comparison unavailable.</div>}
            {total > 0 && calling.groups.map(group => <Breakdown key={group.title} group={group} total={total} />)}
          </div>
        )}
      </div>
      <LiveAnalyticsRecordsTable page="order_followup" records={data.records || []} onOpenOperations={onOpenOperations} />
    </>
  );
}

function EmployeeFilter({ employees, selected, onChange, loading, unavailable, placeholder }) {
  const panelId = useId();
  const trigger = useRef(null);
  const search = useRef(null);
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const term = query.trim().toLowerCase();
  const options = [...new Map([...selected, ...employees].map(employee => [employee.id, employee])).values()];
  const visible = options.filter(employee => !term || [employee.name, employee.code]
    .some(value => value.toLowerCase().includes(term)));

  useEffect(() => {
    if (isOpen) search.current?.focus();
  }, [isOpen]);

  return (
    <div
      className={styles.employeeFilter}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setIsOpen(false);
      }}
      onKeyDown={event => {
        if (event.key === 'Escape' && isOpen) {
          event.stopPropagation();
          setIsOpen(false);
          trigger.current?.focus();
        }
      }}
    >
      <button
        type="button"
        className={styles.employeeTrigger}
        ref={trigger}
        aria-expanded={isOpen}
        aria-controls={isOpen ? panelId : undefined}
        onClick={() => {
          setQuery('');
          setIsOpen(!isOpen);
        }}
      >
        <Users size={16} aria-hidden="true" />
        <span>{employeeSelectionLabel(selected, placeholder)}</span>
        <ChevronDown size={15} aria-hidden="true" />
      </button>
      {isOpen && (
        <div className={styles.employeePanel} id={panelId} role="group" aria-label="Team member filter">
          <label className={styles.employeeSearch}>
            <Search size={15} aria-hidden="true" />
            <input ref={search} type="search" aria-label="Search team members" placeholder="Search team members" value={query} onChange={event => setQuery(event.target.value)} />
          </label>
          {selected.length > 0 && (
            <button type="button" className={styles.clearFilter} onClick={() => {
              search.current?.focus();
              onChange([]);
            }}>
              Clear team filter
            </button>
          )}
          <div className={styles.employeeOptions}>
            {visible.map(employee => {
              const checked = selected.some(item => item.id === employee.id);
              return (
                <label key={employee.id}>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => onChange(checked ? selected.filter(item => item.id !== employee.id) : [...selected, employee])}
                  />
                  <span>{employee.name}{employee.code && <small>{employee.code}</small>}</span>
                </label>
              );
            })}
            {!visible.length && <p>{unavailable ? 'Team members unavailable. Refresh to retry.'
              : loading ? 'Loading team members…' : term ? 'No matching team members.' : 'No team members with recorded activity.'}</p>}
          </div>
        </div>
      )}
    </div>
  );
}

export default function ChannelAnalyticsDashboard({ page, tenantId, viewer, branch, localDbStatus = 'unavailable', onOpenOperations }) {
  const report = REPORTS[page];
  const [{ preset, startDate, endDate }, setDateFilter] = useState(() => ({
    preset: page === 'complaints' ? 'all' : 'this_month',
    startDate: '',
    endDate: '',
  }));
  const [selection, setSelection] = useState(null);
  const [refreshCount, setRefreshCount] = useState(0);
  const [result, setResult] = useState(null);
  const [idbSnapshot, setIdbSnapshot] = useState(null);
  const [idbResolvedKey, setIdbResolvedKey] = useState(null);
  const [cacheReady, setCacheReady] = useState(false);
  const [timedOutKey, setTimedOutKey] = useState(null);
  const lastFetchedAtRef = useRef(0);
  const forceFullRef = useRef(false);
  const context = JSON.stringify([page, tenantId, viewer, branch]);
  const { workScope = 'all', employees: selectedEmployees = [] } = selection?.context === context ? selection : {};
  const employeeKey = selectedEmployees.map(employee => employee.id).sort().join(',');
  const periodKey = JSON.stringify([preset, startDate, endDate]);
  const cacheKey = JSON.stringify([context, periodKey, workScope, employeeKey]);
  const requestKey = JSON.stringify([cacheKey, refreshCount]);
  const requireSameDay = preset === 'today' || preset === 'yesterday';
  const request = useMemo(() => ({
    page, tenantId, viewer, branch, preset, startDate, endDate, workScope,
    employeeIds: employeeKey ? employeeKey.split(',') : [],
  }), [page, tenantId, viewer, branch, preset, startDate, endDate, workScope, employeeKey]);
  const freshResult = result?.key === requestKey ? result : null;
  const memEntry = getMemoryChannelAnalytics(cacheKey, { requireSameDay });
  const idbEntry = idbSnapshot?.cacheKey === cacheKey ? idbSnapshot : null;
  const activeEntry = freshResult
    || (memEntry ? { key: requestKey, context, periodKey, data: memEntry.data, watermark: memEntry.watermark || memEntry.data?.watermark || null } : null)
    || (idbEntry ? { key: requestKey, context, periodKey, data: idbEntry.data, watermark: idbEntry.watermark || idbEntry.data?.watermark || null } : null);
  const cacheReadyForKey = Boolean(memEntry) || idbResolvedKey === cacheKey;
  const fallbackEntry = !activeEntry && result?.context === context && result?.data?.success ? result : null;
  const current = activeEntry?.data || fallbackEntry?.data || null;
  const isLoading = !freshResult;
  const isTimedOut = isLoading && timedOutKey === requestKey;
  const effectiveDbStatus = isLoading ? 'syncing' : (cacheReady || memEntry || idbEntry) ? 'active' : (current?.success ? 'live' : localDbStatus);
  const periodEmployees = (activeEntry?.periodKey === periodKey ? activeEntry.data.employees : null)
    || (result?.context === context && result.periodKey === periodKey ? result.data.employees : null)
    || [];
  const range = current?.success ? current.range : getComplaintDateRange(preset, startDate, endDate);
  const viewingLabel = workScope === 'mine' ? 'My Work' : employeeSelectionLabel(selectedEmployees, 'All Team Members');
  const periodLabel = preset === 'custom' ? 'Custom Date Range' : PICKER_PRESETS.find(option => option.id === preset)?.label;
  const displayRange = range.startDate && range.endDate && !range.error
    ? formatDate(range.startDate, fullDate) +
      (range.startDate === range.endDate ? '' : ' – ' + formatDate(range.endDate, fullDate))
    : undefined;
  const scopeTooltip = `${report.title} · ${viewingLabel} · ${periodLabel || ''}${current?.success && current.branchLabel ? ' · ' + current.branchLabel : ''}${displayRange ? ' (' + displayRange + ')' : ''}`;
  const dbTooltip = effectiveDbStatus === 'active'
    ? 'Channel Analytics Local DB (IndexedDB) + Delta Sync active'
    : effectiveDbStatus === 'syncing'
      ? 'Syncing latest channel analytics with server…'
      : effectiveDbStatus === 'live'
        ? 'Loaded live from server (IndexedDB unavailable)'
        : scopeTooltip;

  const activeEntryRef = useRef(activeEntry);
  useEffect(() => {
    activeEntryRef.current = activeEntry;
  }, [activeEntry]);

  function handleRefresh() {
    forceFullRef.current = true;
    setTimedOutKey(null);
    setRefreshCount(count => count + 1);
  }

  useEffect(() => {
    let active = true;
    readChannelAnalyticsCache(cacheKey, { requireSameDay }).then(entry => {
      if (!active) return;
      if (entry) {
        setCacheReady(true);
        setIdbSnapshot({
          cacheKey,
          context,
          periodKey,
          data: entry.data,
          watermark: entry.watermark || entry.data?.watermark || null,
          savedAt: entry.savedAt,
        });
      }
      setIdbResolvedKey(cacheKey);
    });
    return () => { active = false; };
  }, [cacheKey, context, periodKey, requireSameDay]);

  useEffect(() => {
    let debounceTimer = null;
    const scheduleRefresh = () => {
      if (debounceTimer) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => {
        setTimedOutKey(null);
        setRefreshCount(count => count + 1);
      }, 400);
    };
    const onFocus = () => {
      if (Date.now() - lastFetchedAtRef.current > 60_000) {
        scheduleRefresh();
      }
    };
    window.addEventListener('crm_trigger_delta_sync', scheduleRefresh);
    window.addEventListener('party_workspace_updated', scheduleRefresh);
    window.addEventListener('focus', onFocus);
    return () => {
      if (debounceTimer) window.clearTimeout(debounceTimer);
      window.removeEventListener('crm_trigger_delta_sync', scheduleRefresh);
      window.removeEventListener('party_workspace_updated', scheduleRefresh);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  useEffect(() => {
    if (!cacheReadyForKey) return undefined;
    let currentRequest = true;
    const forceFull = forceFullRef.current;
    forceFullRef.current = false;
    const cachedEntry = activeEntryRef.current;
    const cachedWatermark = !forceFull
      ? (cachedEntry?.data?.watermark || cachedEntry?.watermark || null)
      : null;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      if (currentRequest) setTimedOutKey(requestKey);
    }, 25000);
    fetchChannelAnalyticsReport({ ...request, ifNoneMatch: cachedWatermark }, controller.signal).then(data => {
      if (!currentRequest) return;
      window.clearTimeout(timer);
      setTimedOutKey(null);
      if (data?.success && data?.unchanged) {
        const latestCached = activeEntryRef.current?.data;
        if (!latestCached) {
          forceFullRef.current = true;
          setRefreshCount(count => count + 1);
          return;
        }
        const nextWatermark = data.watermark || latestCached.watermark || null;
        lastFetchedAtRef.current = Date.now();
        touchChannelAnalyticsCache(cacheKey, nextWatermark).then(ok => {
          if (currentRequest && ok) setCacheReady(true);
        });
        setResult({ key: requestKey, context, periodKey, data: { ...latestCached, watermark: nextWatermark } });
        return;
      }
      if (data?.success) {
        lastFetchedAtRef.current = Date.now();
        writeChannelAnalyticsCache(cacheKey, data).then(ok => {
          if (currentRequest && ok) setCacheReady(true);
        });
      }
      setResult({ key: requestKey, context, periodKey, data });
    }).catch(err => {
      if (!currentRequest || err?.name === 'AbortError') return;
      window.clearTimeout(timer);
      setTimedOutKey(null);
      setResult({ key: requestKey, context, periodKey, data: { success: false, error: 'The report could not be loaded. Try refreshing.' } });
    });
    return () => {
      currentRequest = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [request, requestKey, cacheKey, context, periodKey, cacheReadyForKey]);

  function changeScope(scope, employees = []) {
    setSelection({ context, workScope: scope, employees });
  }

  return (
    <div data-spc-module-theme className={styles.dashboard} aria-busy={isLoading}>
      <h1 className={styles.srOnly}>{report.title}</h1>
      <header className={styles.header} title={scopeTooltip}>
        <div className={styles.toolbar} role="group" aria-label="Analytics quick tools">
          <div className={styles.toolbarLeft}>
            <div className={styles.workScope + ' no-scrollbar'} role="group" aria-label="Work scope">
              <button type="button" aria-pressed={workScope === 'mine'} onClick={() => changeScope('mine')}>
                <User size={13} aria-hidden="true" /> My Work
              </button>
              <button type="button" aria-pressed={workScope === 'all'} onClick={() => changeScope('all')}>
                <Users size={13} aria-hidden="true" /> All Team
              </button>
            </div>
            <EmployeeFilter
              key={context}
              employees={periodEmployees}
              selected={selectedEmployees}
              onChange={employees => changeScope(employees.length ? 'employees' : 'all', employees)}
              loading={isLoading && !current}
              unavailable={current?.employeeFilterUnavailable || current?.success === false}
              placeholder={workScope === 'mine' ? 'Team member' : 'All Team Members'}
            />
            <div className={styles.datePicker}>
              <DateRangePicker
                preset={preset}
                startDate={range.startDate}
                endDate={range.endDate}
                allowAllTime
                presetOptions={PICKER_PRESETS}
                rangeResolver={getComplaintDateRange}
                title="Select Performance Period (IST)"
                onChange={next => setDateFilter(next.preset === 'custom'
                  ? { preset: next.preset, startDate: next.startDate, endDate: next.endDate }
                  : { preset: next.preset, startDate: '', endDate: '' })}
              />
            </div>
          </div>

          <div className={styles.toolbarRight}>
            <span className={styles.dbStatus} data-status={effectiveDbStatus === 'live' ? 'active' : effectiveDbStatus} role="status" title={dbTooltip}>
              {effectiveDbStatus === 'syncing' ? <RefreshCw size={12} className={styles.spin} aria-hidden="true" /> : <Database size={12} aria-hidden="true" />}
              {DB_STATUS_LABELS[effectiveDbStatus]}
            </span>
            <button type="button" className={styles.refresh} aria-label="Refresh report" title="Refresh report" onClick={handleRefresh}>
              <RefreshCw size={14} className={isLoading ? styles.spin : undefined} aria-hidden="true" />
            </button>
            <button type="button" className={styles.openOperations} onClick={onOpenOperations} title={report.description}>
              Open Operations <ArrowUpRight size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <div className={styles.execBanner}>
        <div className={styles.execBannerMeta}>
          <strong>{report.title}</strong>
          <span>{report.description}</span>
        </div>
        <div className={styles.execBannerPills}>
          <span>{viewingLabel}</span>
          {current?.success && current.branchLabel && <span>{current.branchLabel}</span>}
          {displayRange && <span>{displayRange}</span>}
        </div>
      </div>

      {!current ? (
        isTimedOut ? (
          <div className={styles.status + ' ' + styles.statusRow} role="alert">
            <span>Taking longer than expected to load this dashboard.</span>
            <button type="button" className={styles.retryBtn} onClick={handleRefresh}>Retry</button>
          </div>
        ) : (
          <>
            <dl className={styles.kpis} aria-busy="true">
              {report.metrics.map(([key, label, Icon, , accent = '#4655e5']) => (
                <div className={styles.metric} key={key} style={{ '--kpi-accent': accent }}>
                  <div className={styles.metricTop}>
                    <span className={styles.metricIcon}><Icon size={15} aria-hidden="true" /></span>
                    <dt>{label}</dt>
                  </div>
                  <dd>—</dd>
                  <span className={styles.metricSub}>Loading…</span>
                </div>
              ))}
            </dl>
            <WorkspaceSkeleton variant="analytics" />
          </>
        )
      ) : !current.success ? (
        <div className={styles.status + ' ' + styles.statusRow} role="alert">
          <span>{current.error}</span>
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
          {page === 'order_followup' ? (
            <OrderDeskDashboard key={cacheKey} data={current} report={report} request={request} onOpenOperations={onOpenOperations} />
          ) : (
            <>
              <dl className={styles.kpis}>
                {report.metrics.map(([key, label, Icon, format = 'count', accent = '#4655e5']) => (
                  <div className={styles.metric} key={key} style={{ '--kpi-accent': accent }}>
                    <div className={styles.metricTop}>
                      <span className={styles.metricIcon}><Icon size={15} aria-hidden="true" /></span>
                      <dt>{label}</dt>
                    </div>
                    <dd>{current.kpis[key] == null ? '—' : valueFormats[format].format(current.kpis[key])}</dd>
                    <span className={styles.metricSub}>{displayRange || 'All Time'}</span>
                  </div>
                ))}
              </dl>

              {current.total === 0 ? (
                <div className={styles.status} role="status">No activity matches the current filters.</div>
              ) : (
                <div className={styles.reportCharts}>
                  <ActivityChart report={report} rows={current.trend} />
                  {current.breakdowns[0] && <DonutBreakdown group={current.breakdowns[0]} />}
                  {current.breakdowns.length > 1 && (
                    <div className={styles.reportBreakdowns}>
                      {current.breakdowns.slice(1).map(group => (
                        <Breakdown key={group.title} group={group} />
                      ))}
                    </div>
                  )}
                </div>
              )}
              <LiveAnalyticsRecordsTable page={page} records={current.records || []} onOpenOperations={onOpenOperations} />
              {report.note && <p className={styles.note}>{report.note}</p>}
            </>
          )}
        </div>
      )}
    </div>
  );
}
