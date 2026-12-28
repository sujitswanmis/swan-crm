'use client';

import styles from '@/components/Sales/SalesWorkspace.module.css';
import MobileTableView, { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import UniversalFilterBar, { UFB_SELECT_CLASS } from '@/components/common/UniversalFilterBar';
import { initialPageSize } from '@/components/Sales/SalesDataTable';
import React, { useState, useMemo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Calendar, Users, AlertTriangle, CheckCircle2, Search, Filter,
  RefreshCw, Star, TrendingUp, ShieldAlert, Edit3,
  ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight,
  Package, Truck, Wrench, Receipt, Headphones, UserCheck, RotateCcw, Sparkles,
  Download, FileSpreadsheet, FileText, ChevronDown
} from 'lucide-react';
import { useTableColumnResize, ColumnResizer } from '@/utils/tableColumnResize';
import { getMonthlyHealthCheckQueue, saveMonthlyHealthCheckAudit, saveMonthlyHealthCheckOutcome, syncMonthlyHealthCheckQueue } from '@/app/actions/orderFulfillment';
import { getISTDateString } from '@/utils/orderFrequency';
import {
  MONTHLY_HEALTH_OFFLINE_AGE_MS, isMonthlyHealthSnapshotFresh, markMonthlyHealthSave, mergeMonthlyHealthDelta, readMonthlyHealthPending,
  readMonthlyHealthSnapshot, stageMonthlyHealthSave, writeMonthlyHealthSnapshot,
} from '@/utils/monthlyHealthCheckLocalDb';
import { createClient as createBrowserClient } from '@/utils/supabase/client';
import MaskedPhoneDisplay from '../common/MaskedPhoneDisplay';
import StandardTablePagination from '../common/StandardTablePagination';
import { B2B_OPERATIONAL_STATUSES } from '@/components/Party/StageConfigModal';

const resolvePartnerOperationalStatus = (party) => {
  if (!party) return { id: 'Draft', label: '📝 Draft', color: '#94a3b8', bg: 'rgba(100, 116, 139, 0.15)', border: '#64748b', substage: '' };
  const rawStatus = party.activation_status || party.operational_status?.status || party.party_status || party.final_status || 'Draft';
  const substage = party.activation_substage || party.operational_status?.substage || '';

  const found = B2B_OPERATIONAL_STATUSES?.find(s => s.id === rawStatus);
  if (found) {
    return {
      id: found.id,
      label: found.label,
      color: found.color,
      bg: found.bg,
      border: found.border,
      substage
    };
  }

  if (rawStatus === 'Active') {
    return { id: 'Active', label: '🟢 Active', color: '#16a34a', bg: 'rgba(22, 163, 74, 0.15)', border: '#16a34a', substage };
  }
  if (rawStatus === 'Draft' || rawStatus === 'Draft_From_Lead') {
    return { id: 'Draft', label: '📝 Draft', color: '#94a3b8', bg: 'rgba(100, 116, 139, 0.15)', border: '#64748b', substage };
  }
  return {
    id: rawStatus,
    label: rawStatus,
    color: '#d97706',
    bg: 'rgba(217, 119, 6, 0.15)',
    border: '#d97706',
    substage
  };
};

const RATING_THEMES = {
  1: {
    color: '#ef4444',
    bg: 'rgba(239, 68, 68, 0.12)',
    border: 'rgba(239, 68, 68, 0.35)',
    tag: '1 ★ Poor'
  },
  2: {
    color: '#f97316',
    bg: 'rgba(249, 115, 22, 0.12)',
    border: 'rgba(249, 115, 22, 0.35)',
    tag: '2 ★ Low'
  },
  3: {
    color: '#eab308',
    bg: 'rgba(234, 179, 8, 0.12)',
    border: 'rgba(234, 179, 8, 0.35)',
    tag: '3 ★ Avg'
  },
  4: {
    color: '#22c55e',
    bg: 'rgba(34, 197, 94, 0.12)',
    border: 'rgba(34, 197, 94, 0.35)',
    tag: '4 ★ Good'
  },
  5: {
    color: '#10b981',
    bg: 'rgba(16, 185, 129, 0.15)',
    border: 'rgba(16, 185, 129, 0.4)',
    tag: '5 ★ Excellent'
  }
};

const CALL_OUTCOMES = {
  FEEDBACKED: 'Feedbacked',
  NOT_FEEDBACKED: 'Not Feedbacked',
  CALLBACK_LATER: 'Callback Later',
  UNREACHABLE: 'Ringing / Unreachable',
};

const CALL_SUB_STATUSES = {
  NOT_FEEDBACKED: {
    FEEDBACK_DECLINED: 'Feedback Declined',
    CONCERNED_PERSON_UNAVAILABLE: 'Concerned Person Unavailable',
    FEEDBACK_DETAILS_UNAVAILABLE: 'Feedback Details Unavailable',
    OTHER: 'Other',
  },
  UNREACHABLE: {
    RINGING_NO_ANSWER: 'Ringing but Not Answering',
    SWITCHED_OFF: 'Switched Off / Out of Coverage',
    BUSY: 'Line Busy / Call Waiting',
    WRONG_NUMBER: 'Invalid / Wrong Number',
  },
};

const CALLBACK_SLOTS = {
  MORNING: '10:00 AM – 12:00 PM',
  AFTERNOON: '12:00 PM – 02:00 PM',
  MID_DAY: '02:00 PM – 04:00 PM',
  EVENING: '04:00 PM – 06:00 PM',
  LATE_EVENING: '06:00 PM – 08:00 PM',
};

const EMPTY_OUTCOME = { outcome: '', sub_status: '', callback_date: '', callback_time_slot: '', notes: '' };
const EMPTY_QUEUE = [];
const MONTHLY_HEALTH_SYNC_CHANNEL = 'spc_monthly_health_sync';
const MONTHLY_HEALTH_UUID_RE = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const browserOnline = () => typeof navigator === 'undefined' || navigator.onLine !== false;
const auditDateTime = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
const callbackDay = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short' });

function notifyMonthlyHealthChanged(tenantId, period) {
  if (typeof window === 'undefined') return;
  const detail = { tenantId: tenantId || null, period: period || null, at: Date.now() };
  window.dispatchEvent(new CustomEvent(MONTHLY_HEALTH_SYNC_CHANNEL, { detail }));
  if (typeof BroadcastChannel === 'function') {
    try {
      const bc = new BroadcastChannel(MONTHLY_HEALTH_SYNC_CHANNEL);
      bc.postMessage(detail);
      bc.close();
    } catch { /* Cross-tab broadcast is optional when BroadcastChannel is restricted. */ }
  }
}

function formatMonthlyCallback(outcome) {
  if (!outcome?.callback_date || !CALLBACK_SLOTS[outcome.callback_time_slot]) return '';
  const date = new Date(`${outcome.callback_date}T12:00:00+05:30`);
  if (!Number.isFinite(date.getTime())) return '';
  const slot = CALLBACK_SLOTS[outcome.callback_time_slot].replace(/:00\b/g, '').replace(/\b(\d{1,2}) (AM|PM) – (\d{1,2}) \2\b/g, '$1–$3 $2').replace(/\b0(\d)\b/g, '$1');
  return `${callbackDay.format(date)} · ${slot} IST`;
}

const BILLING_ROUTE_META = {
  DIRECT_COMPANY_BILLING: { label: '🏢 Direct Company', exportLabel: 'Direct Company', color: '#34d399', bg: 'rgba(16,185,129,0.15)', border: 'rgba(16,185,129,0.35)' },
  DEALER_BILLED: { label: '🏬 Dealer Billed', exportLabel: 'Dealer Billed', color: '#f59e0b', bg: 'rgba(245,158,11,0.15)', border: 'rgba(245,158,11,0.35)' },
  DISTRIBUTOR_BILLED: { label: '👑 Dist Billed', exportLabel: 'Distributor Billed', color: '#60a5fa', bg: 'rgba(59,130,246,0.15)', border: 'rgba(59,130,246,0.35)' },
};

function resolveBillingRouteAndHub(party) {
  const routeKey = BILLING_ROUTE_META[party?.billing_route_type] ? party.billing_route_type : 'DIRECT_COMPANY_BILLING';
  const route = BILLING_ROUTE_META[routeKey];
  const tier = party?.party_type || party?.tier || '';
  const parentDist = party?.parent_distributor?.firm_name || party?.parent_distributor_name || '';
  const parentDealer = party?.parent_dealer?.firm_name || party?.parent_dealer_name || '';

  let primaryHub = 'Direct Swan Territory';
  let secondaryHub = '';
  if (tier === 'Distributor') {
    primaryHub = 'Top Regional Hub';
  } else if (tier === 'Dealer') {
    primaryHub = parentDist || 'Direct Swan Territory';
  } else if (tier === 'Sub-Dealer') {
    primaryHub = parentDealer || parentDist || 'Assigned Dealer';
    if (parentDealer && parentDist && parentDealer !== parentDist) secondaryHub = parentDist;
  } else if (parentDealer || parentDist) {
    primaryHub = parentDealer || parentDist;
  }

  return { routeKey, ...route, primaryHub, secondaryHub };
}

const normalizeFilterVal = (val) => String(val || '').trim().toLowerCase();

const FILTER_SELECT_CLASS = 'px-3 py-2 bg-canvas border border-solid border-line rounded-lg text-ink text-[0.82rem] outline-none focus:border-accent transition';

function uniqueNonEmpty(values) {
  const seen = new Set();
  const out = [];
  for (const val of values) {
    const clean = String(val || '').trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

function buildPartyContactEntries(party) {
  if (!party) return [];
  const entries = [];
  const cp1Phones = uniqueNonEmpty([
    party.contact_mobile_1_1, party.primary_mobile, party.contact_mobile_1_2,
    party.contact_alt_mobile_1_1, party.contact_alt_mobile_1_2,
  ]);
  const cp1Emails = uniqueNonEmpty([party.contact_email_1_2, party.contact_alt_email_1_1]);
  const cp1Name = String(party.contact_person_name_1 || party.owner_name || '').trim() || 'Principal';
  if (cp1Name || cp1Phones.length || cp1Emails.length) {
    entries.push({ tag: 'CP1', name: cp1Name, phones: cp1Phones, emails: cp1Emails, color: '#10b981' });
  }

  const cp2Phones = uniqueNonEmpty([
    party.contact_mobile_2_1, party.contact_mobile_2_2, party.contact_alt_mobile_2_1, party.contact_alt_mobile_2_2,
  ]);
  const cp2Emails = uniqueNonEmpty([party.contact_email_2_2, party.contact_alt_email_2_1]);
  const cp2Name = String(party.contact_person_name_2 || '').trim();
  if (cp2Name || cp2Phones.length || cp2Emails.length) {
    entries.push({ tag: 'CP2', name: cp2Name || 'Partner / Manager', phones: cp2Phones, emails: cp2Emails, color: '#f59e0b' });
  }

  const cp3Phones = uniqueNonEmpty([
    party.contact_mobile_3_1, party.contact_mobile_3_2, party.contact_alt_mobile_3_1, party.contact_alt_mobile_3_2,
  ]);
  const cp3Emails = uniqueNonEmpty([party.contact_email_3_1, party.contact_email_3_2, party.contact_alt_email_3_1]);
  const cp3Name = String(party.contact_person_name_3 || '').trim();
  if (cp3Name || cp3Phones.length || cp3Emails.length) {
    entries.push({ tag: 'CP3', name: cp3Name || 'Accounts / Ops', phones: cp3Phones, emails: cp3Emails, color: '#8b5cf6' });
  }

  const knownPhones = new Set(entries.flatMap(e => e.phones));
  const knownEmails = new Set(entries.flatMap(e => e.emails));
  const bizPhones = uniqueNonEmpty([
    party.biz_contact_no_1, party.biz_contact_no_2, party.biz_alt_no_1, party.biz_alt_no_2,
  ]).filter(phone => !knownPhones.has(phone));
  const bizEmails = uniqueNonEmpty([
    party.biz_email_1, party.biz_email_2, party.official_email,
  ]).filter(email => !knownEmails.has(email));
  if (bizPhones.length || bizEmails.length) {
    entries.push({ tag: 'Biz', name: 'Office', phones: bizPhones, emails: bizEmails, color: '#38bdf8' });
  }

  return entries;
}

const CALL_STATUS_THEMES = {
  FEEDBACKED: { color: '#10b981', bg: 'rgba(16,185,129,0.15)', border: 'rgba(16,185,129,0.35)', icon: '✓' },
  CALLBACK_LATER: { color: '#f59e0b', bg: 'rgba(245,158,11,0.15)', border: 'rgba(245,158,11,0.35)', icon: '📞' },
  UNREACHABLE: { color: '#f97316', bg: 'rgba(249,115,22,0.15)', border: 'rgba(249,115,22,0.35)', icon: '📵' },
  NOT_FEEDBACKED: { color: '#ef4444', bg: 'rgba(239,68,68,0.15)', border: 'rgba(239,68,68,0.35)', icon: '🚫' },
  NOT_CALLED: { color: '#94a3b8', bg: 'rgba(148,163,184,0.12)', border: 'rgba(148,163,184,0.3)', icon: '⏳' },
};

function resolveHealthCallStatus(item) {
  if (item?.audit) {
    return {
      code: 'FEEDBACKED',
      statusLabel: 'Feedbacked',
      subStatusLabel: 'Audit Completed',
      notes: '',
      theme: CALL_STATUS_THEMES.FEEDBACKED,
    };
  }
  const po = item?.pendingOutcome;
  if (po?.outcome) {
    const subStatusLabel = po.outcome === 'CALLBACK_LATER'
      ? (formatMonthlyCallback(po) || 'Callback Scheduled')
      : (CALL_SUB_STATUSES[po.outcome]?.[po.sub_status] || '—');
    return {
      code: po.outcome,
      statusLabel: CALL_OUTCOMES[po.outcome] || po.outcome,
      subStatusLabel,
      notes: String(po.notes || '').trim(),
      theme: CALL_STATUS_THEMES[po.outcome] || CALL_STATUS_THEMES.NOT_CALLED,
    };
  }
  return {
    code: 'NOT_CALLED',
    statusLabel: 'Not Called',
    subStatusLabel: 'Audit Pending',
    notes: '',
    theme: CALL_STATUS_THEMES.NOT_CALLED,
  };
}

function savedOutcomeMatchesDraft(entry, row) {
  if (entry.operation !== 'outcome' || !row?.pendingOutcome || row.period !== entry.payload.evaluation_period) return false;
  const saved = row.pendingOutcome;
  const draft = entry.payload;
  return saved.outcome === draft.outcome &&
    (saved.sub_status || null) === (draft.sub_status || null) &&
    (saved.callback_date || null) === (draft.callback_date || null) &&
    (saved.callback_time_slot || null) === (draft.callback_time_slot || null) &&
    (saved.notes || '').trim() === (draft.notes || '').trim();
}

function MonthlySavePreview({ title, operation, data }) {
  let fields = [];
  if (data && operation === 'audit') {
    fields = [
      ['Order', data.rating_order || data.rating_order_delivery], ['Delivery', data.rating_delivery || data.rating_order_delivery],
      ['Product quality', data.rating_product_quality], ['Billing', data.rating_account_billing],
      ['Services', data.rating_services || data.rating_sales_support], ['Sales person', data.rating_sales_person || data.rating_sales_support],
      ['Overall rating', data.rating_overall], ['Demand plan', data.next_month_demand_plan], ['Party suggestions', data.dealer_suggestions],
    ];
  } else if (data) {
    fields = [['Call outcome', CALL_OUTCOMES[data.outcome]], ['Sub-status', CALL_SUB_STATUSES[data.outcome]?.[data.sub_status]],
      ['Callback', formatMonthlyCallback(data)], ['Notes', data.notes]];
  }
  return (
    <section className="p-3.5 border border-solid border-line rounded-lg min-w-0 break-words">
      <h4 className="m-0 mb-2 text-sm font-bold text-ink">{title}</h4>
      {data ? <dl className="m-0 grid gap-2 text-[0.8rem]">
        {fields.map(([label, value]) => (
          <div key={label}>
            <dt className="text-muted">{label}</dt>
            <dd className="m-0 whitespace-pre-wrap text-ink">{value || '—'}</dd>
          </div>
        ))}
      </dl> : <p className="m-0 text-[0.8rem] text-muted">No saved record</p>}
    </section>
  );
}

function sendMonthlyHealthSave(entry) {
  const save = entry.operation === 'audit' ? saveMonthlyHealthCheckAudit : saveMonthlyHealthCheckOutcome;
  const sync = entry.requestId ? { actorId: entry.viewerId, requestId: entry.requestId, revision: entry.revision } : null;
  return save(entry.payload, entry.tenantId, entry.branchFilter, sync);
}

const OUTCOME_FIELD_CLASS = 'block w-full mt-1.5 p-2 text-ink bg-canvas border border-solid border-line rounded-md text-[inherit] outline-none focus:border-accent transition';

function StarRatingInput({
  label,
  icon: Icon,
  value = 0,
  onChange,
  disabled = false
}) {
  const starLabels = {
    1: '1 Star - Critical / Poor',
    2: '2 Stars - Needs Attention',
    3: '3 Stars - Moderate / Neutral',
    4: '4 Stars - Good / Satisfactory',
    5: '5 Stars - Excellent / Superb'
  };

  const activeValue = value || 0;
  const theme = RATING_THEMES[activeValue] || {
    color: '#94a3b8',
    bg: 'rgba(148, 163, 184, 0.1)',
    border: 'var(--border-light)',
    tag: 'Not Rated'
  };

  return (
    <div
      style={value > 0 ? { borderColor: theme.border } : undefined}
      className={`bg-canvas rounded-[10px] px-3.5 py-2.5 flex flex-col gap-1.5 transition-colors ${
        value === 0 ? 'border-[1.5px] border-dashed border-amber-500/35' : 'border border-solid'
      }`}
    >
      <div className="flex justify-between items-center gap-2">
        <div className="flex items-center gap-1.5">
          {Icon && <Icon size={15} style={value > 0 ? { color: theme.color } : undefined} className={value > 0 ? 'shrink-0' : 'text-muted shrink-0'} />}
          <span className="text-[0.8rem] font-bold text-ink">
            {label}
          </span>
        </div>
        {activeValue === 0 ? (
          <span className="text-[0.7rem] font-bold text-amber-600 dark:text-amber-400 bg-amber-500/12 border border-solid border-amber-500/30 px-2 py-0.5 rounded-[5px]">
            ⏳ Not Rated
          </span>
        ) : (
          <span
            style={{ color: theme.color, background: theme.bg, borderColor: theme.border }}
            className="text-[0.72rem] font-bold border border-solid px-2 py-0.5 rounded-[5px] transition-all tabular-nums"
          >
            {theme.tag}
          </span>
        )}
      </div>

      <div className="flex items-center justify-between flex-wrap gap-1.5 mt-0.5">
        <div className="flex items-center gap-1">
          {[1, 2, 3, 4, 5].map(star => {
            const isFilled = value > 0 && star <= value;
            return (
              <button
                key={star}
                type="button"
                disabled={disabled}
                onClick={() => onChange(star)}
                style={isFilled ? { color: theme.color } : undefined}
                className={`bg-transparent border-0 p-0.5 flex items-center justify-center transition-transform ${
                  disabled ? 'cursor-default' : 'cursor-pointer'
                } ${value === star ? 'scale-120' : 'scale-100'} ${isFilled ? '' : 'text-line-strong'}`}
                title={`Click to rate ${star} Star`}
              >
                <Star
                  size={22}
                  fill={isFilled ? theme.color : 'none'}
                  stroke={isFilled ? theme.color : 'currentColor'}
                  strokeWidth={isFilled ? 1 : 1.5}
                />
              </button>
            );
          })}
        </div>
        <div
          style={activeValue > 0 ? { color: theme.color } : undefined}
          className={`text-[0.7rem] transition-colors ${
            activeValue === 0 ? 'text-muted font-normal italic' : 'font-semibold not-italic'
          }`}
        >
          {activeValue === 0 ? 'Click star to rate (1-5)' : starLabels[activeValue]}
        </div>
      </div>
    </div>
  );
}

export default function MonthlyHealthCheckModule({
  tenantId,
  adminCompanyFilter = 'All',
  viewerId,
  cacheAccessKey = '',
  headerTarget,
  workspaceSyncTick = 0,
}) {
  const currentPeriodDefault = useMemo(() => {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit' }).format(new Date());
  }, []);

  const [period, setPeriod] = useState(currentPeriodDefault);
  const ownerKey = viewerId && tenantId ? JSON.stringify([tenantId, viewerId]) : null;
  const scopeKey = JSON.stringify([tenantId, viewerId, cacheAccessKey, period, adminCompanyFilter]);
  const cacheKey = ownerKey ? scopeKey : null;
  const [queueState, setQueueState] = useState(null);
  const [pendingState, setPendingState] = useState(null);
  const [syncState, setSyncState] = useState(null);
  const [realtimeTenant, setRealtimeTenant] = useState(null);
  const [refreshing, setRefreshing] = useState(true);
  const queue = queueState?.scopeKey === scopeKey ? queueState.rows : EMPTY_QUEUE;
  const pendingSaves = pendingState?.ownerKey === ownerKey ? pendingState.entries : EMPTY_QUEUE;
  const syncInfo = syncState?.scopeKey === scopeKey ? syncState : null;
  const activeRealtimeTenantId = realtimeTenant?.scopeKey === scopeKey && realtimeTenant.tenantId
    ? realtimeTenant.tenantId
    : tenantId;
  const pendingCount = pendingSaves.filter(entry => entry.status === 'pending').length;
  const reviewCount = pendingSaves.filter(entry => entry.status === 'blocked').length;
  const pendingError = pendingSaves.find(entry => entry.status === 'pending' && entry.error)?.error;
  const lastSyncedAt = syncInfo?.status === 'synced' && Number.isFinite(syncInfo.verifiedAt) ? new Date(syncInfo.verifiedAt) : null;
  const loading = refreshing || queueState?.scopeKey !== scopeKey;
  const [searchTerm, setSearchTerm] = useState('');
  const [riskFilter, setRiskFilter] = useState('ALL');
  const [tierFilter, setTierFilter] = useState('ALL');
  const [stateFilter, setStateFilter] = useState('ALL');
  const [districtFilter, setDistrictFilter] = useState('ALL');
  const [billingRouteFilter, setBillingRouteFilter] = useState('ALL');
  const [hubFilter, setHubFilter] = useState('ALL');
  const [selectedPartyForAudit, setSelectedPartyForAudit] = useState(null);
  const [selectedSaveForReview, setSelectedSaveForReview] = useState(null);
  const [reviewError, setReviewError] = useState('');
  const [outcomeForm, setOutcomeForm] = useState(EMPTY_OUTCOME);
  const [outcomeError, setOutcomeError] = useState('');
  const queueRequest = useRef(0);
  const manualInFlight = useRef(false);
  const latestSnapshot = useRef(null);
  const verifiedScopeRef = useRef(null);
  const initialAuthUserIdRef = useRef(null);
  const loadDataRef = useRef(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  useEffect(() => {
    savingRef.current = saving;
  }, [saving]);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(initialPageSize);
  const [isExporting, setIsExporting] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [tableView, setTableView] = useTableViewPreference('Orders/MonthlyHealthCheck-1');

  // 6-Dimension Audit Form + Overall (Default: 0 - Unselected so telecaller must choose)
  const [auditForm, setAuditForm] = useState({
    rating_order: 0,
    rating_delivery: 0,
    rating_product_quality: 0,
    rating_account_billing: 0,
    rating_services: 0,
    rating_sales_person: 0,
    rating_overall: 0,
    is_overall_manual: false,
    next_month_demand_plan: '',
    competitor_schemes: '',
    dealer_suggestions: ''
  });

  // Table Column Resizer
  const defaultCols = {
    partner_tier: 175,
    firm_contacts: 290,
    billing_hub: 200,
    location: 150,
    call_status: 200,
    health_stars: 220,
    demand_plan: 200,
    party_suggestions: 210,
    updated_by: 164,
    actions: 140
  };
  const minimums = {
    partner_tier: 120, firm_contacts: 180, billing_hub: 120, location: 100, call_status: 125,
    health_stars: 155, demand_plan: 120, party_suggestions: 125, updated_by: 105, actions: 130
  };
  const { columnWidths, handleResizeStart, resetColWidth, isResizing } = useTableColumnResize('monthly_health_table_widths_v2', defaultCols, minimums);
  const columnHandle = key => ({ columnKey: key, onResizeStart: handleResizeStart, onReset: resetColWidth, isResizing: isResizing(key) });
  const tableMinWidth = useMemo(
    () => Object.values(columnWidths).reduce((sum, w) => sum + (Number(w) || 140), 0),
    [columnWidths]
  );

  const loadData = async ({ silent = false } = {}) => {
    if (silent && manualInFlight.current) return;
    const requestId = ++queueRequest.current;
    const current = () => requestId === queueRequest.current;
    const showRows = rows => { if (current()) setQueueState({ scopeKey, rows }); };
    const report = (status, message = '', verifiedAt = null) => {
      if (current()) setSyncState({ scopeKey, status, message, verifiedAt, savedAt: snapshot?.savedAt });
    };
    const showPending = async () => {
      const entries = await readMonthlyHealthPending(ownerKey);
      if (current() && entries) setPendingState({ ownerKey, entries });
      return entries || [];
    };
    let snapshot = null;
    let canShowCached = false;
    let syncedTenantId = activeRealtimeTenantId;
    if (!silent) {
      manualInFlight.current = true;
      setRefreshing(true);
    }
    try {
      if (!cacheKey) {
        showRows(await getMonthlyHealthCheckQueue(tenantId, period, adminCompanyFilter) || EMPTY_QUEUE);
        return;
      }

      const [stored, localSession] = await Promise.all([
        readMonthlyHealthSnapshot(cacheKey),
        createBrowserClient().auth.getSession().catch(() => null),
      ]);
      if (!current()) return;
      const sessionUserId = localSession?.data?.session?.user?.id || null;
      if (sessionUserId && !initialAuthUserIdRef.current) {
        initialAuthUserIdRef.current = sessionUserId;
      }
      canShowCached = Boolean(sessionUserId && (sessionUserId === viewerId || verifiedScopeRef.current === scopeKey));
      const memory = latestSnapshot.current?.scopeKey === scopeKey ? latestSnapshot.current.snapshot : null;
      snapshot = memory && (!stored || memory.startedAt >= stored.startedAt) ? memory : stored;
      const usableOffline = () => canShowCached && isMonthlyHealthSnapshotFresh(snapshot);
      const showCached = () => showRows(usableOffline() ? snapshot.entries.map(entry => entry.row) : EMPTY_QUEUE);
      if (!silent || canShowCached) showCached();
      if (!browserOnline()) {
        report('offline', '', usableOffline() ? snapshot.verifiedAt : null);
        if (canShowCached) await showPending();
        return;
      }

      const pull = async () => {
        const usable = canShowCached && snapshot && !snapshot.denied && snapshot.entries.length <= 2000;
        const manifest = usable ? snapshot.entries.map(entry => [entry.row.party_id, entry.hash]) : null;
        const result = await syncMonthlyHealthCheckQueue(tenantId, period, adminCompanyFilter, viewerId, manifest);
        if (!current()) return false;
        if (!result.success) {
          if (result.denied) {
            snapshot = { denied: true, startedAt: result.startedAt || Date.now(), savedAt: Date.now() };
            latestSnapshot.current = { scopeKey, snapshot };
            showRows(EMPTY_QUEUE);
            await writeMonthlyHealthSnapshot(cacheKey, snapshot);
          } else {
            showCached();
          }
          report(result.denied ? 'denied' : 'unavailable', result.error, snapshot?.verifiedAt);
          return false;
        }

        if (result.tenantId && MONTHLY_HEALTH_UUID_RE.test(result.tenantId)) {
          syncedTenantId = result.tenantId;
          setRealtimeTenant(prev => (prev?.scopeKey === scopeKey && prev.tenantId === result.tenantId)
            ? prev
            : { scopeKey, tenantId: result.tenantId });
        }

        snapshot = mergeMonthlyHealthDelta(snapshot, result);
        const written = await writeMonthlyHealthSnapshot(cacheKey, snapshot);
        if (!current()) return false;
        if (written) snapshot = written;
        latestSnapshot.current = { scopeKey, snapshot };
        canShowCached = true;
        if (!snapshot.denied) verifiedScopeRef.current = scopeKey;
        showCached();
        if (snapshot.denied) { verifiedScopeRef.current = null; report('denied'); return false; }
        report('synced', '', snapshot.verifiedAt);
        return true;
      };

      const reconcileSavedOutcomes = async entries => {
        const savedRows = new Map(snapshot.entries.map(({ row }) => [row.party_id, row]));
        const matchedRequests = new Set();
        for (const entry of entries) {
          if (!current()) break;
          if (savedOutcomeMatchesDraft(entry, savedRows.get(entry.payload.party_id))) {
            matchedRequests.add(entry.requestId);
            await markMonthlyHealthSave(entry, 'synced');
          }
        }
        return matchedRequests;
      };

      if (!await pull()) { if (canShowCached) await showPending(); return; }
      const entries = await showPending();
      const matchedRequests = await reconcileSavedOutcomes(entries);
      let needsPull = false;
      for (const entry of entries) {
        if (!current() || !browserOnline()) break;
        if (entry.status !== 'pending' || matchedRequests.has(entry.requestId)) continue;
        try {
          const result = await sendMonthlyHealthSave(entry);
          if (result.success) {
            await markMonthlyHealthSave(entry, 'synced');
            needsPull = true;
          } else if (result.retryable) {
            await markMonthlyHealthSave(entry, 'pending', result.error);
            break;
          } else {
            await markMonthlyHealthSave(entry, 'blocked', result.error || 'Review this pending save.');
            if (result.conflict) needsPull = true;
          }
        } catch { break; }
      }
      if (needsPull && current() && await pull()) {
        await reconcileSavedOutcomes(await readMonthlyHealthPending(ownerKey) || []);
        notifyMonthlyHealthChanged(syncedTenantId, period);
      }
      if (current()) await showPending();
    } catch (err) {
      console.error('Error loading monthly health check data:', err);
      showRows(canShowCached && isMonthlyHealthSnapshotFresh(snapshot) ? snapshot.entries.map(entry => entry.row) : EMPTY_QUEUE);
      report(browserOnline() ? 'unavailable' : 'offline', '', snapshot?.verifiedAt);
      if (canShowCached && current()) await showPending();
    } finally {
      if (!silent) manualInFlight.current = false;
      if (current()) setRefreshing(false);
    }
  };
  useEffect(() => {
    loadDataRef.current = loadData;
  });

  useEffect(() => {
    void loadData();
    setSelectedPartyForAudit(null);
    setSelectedSaveForReview(null);
    const onConnectivityChange = () => { void loadDataRef.current?.(); };
    window.addEventListener('online', onConnectivityChange);
    window.addEventListener('offline', onConnectivityChange);
    let subscription;
    try {
      subscription = viewerId && createBrowserClient().auth.onAuthStateChange((event, session) => {
        const nextUserId = session?.user?.id || null;
        if (event === 'INITIAL_SESSION') {
          if (nextUserId) initialAuthUserIdRef.current = nextUserId;
          return;
        }
        const switchedAccount = Boolean(
          nextUserId && nextUserId !== viewerId && nextUserId !== initialAuthUserIdRef.current
        );
        if (event === 'SIGNED_OUT' || switchedAccount) {
          queueRequest.current += 1;
          manualInFlight.current = false;
          latestSnapshot.current = null;
          verifiedScopeRef.current = null;
          initialAuthUserIdRef.current = null;
          setQueueState({ scopeKey, rows: EMPTY_QUEUE });
          setPendingState(null);
          setSyncState(null);
          setSelectedPartyForAudit(null);
          setSelectedSaveForReview(null);
          setRefreshing(false);
        }
      }).data.subscription;
    } catch { /* Without a browser session, cached data cannot be shown. */ }
    return () => {
      queueRequest.current += 1;
      manualInFlight.current = false;
      window.removeEventListener('online', onConnectivityChange);
      window.removeEventListener('offline', onConnectivityChange);
      subscription?.unsubscribe();
    };
  }, [scopeKey]);

  useEffect(() => {
    if (!cacheKey) return;
    let active = true;
    let syncTimer = null;
    const scheduleBackgroundSync = () => {
      if (!active || !browserOnline() || savingRef.current) return;
      clearTimeout(syncTimer);
      syncTimer = setTimeout(() => {
        if (!active || !browserOnline() || savingRef.current) return;
        void loadDataRef.current?.({ silent: true });
      }, 250);
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') scheduleBackgroundSync();
    };
    const onDeltaSync = () => { scheduleBackgroundSync(); };

    let broadcast = null;
    if (typeof BroadcastChannel === 'function') {
      try {
        broadcast = new BroadcastChannel(MONTHLY_HEALTH_SYNC_CHANNEL);
        broadcast.onmessage = event => {
          const msgPeriod = event?.data?.period;
          if (!msgPeriod || msgPeriod === period) scheduleBackgroundSync();
        };
      } catch { /* Periodic reconciliation works without BroadcastChannel. */ }
    }

    let supabaseClient = null;
    let realtimeChannel = null;
    try {
      supabaseClient = createBrowserClient();
      const normalizedTenant = MONTHLY_HEALTH_UUID_RE.test(String(activeRealtimeTenantId || '').trim())
        ? String(activeRealtimeTenantId).trim().toLowerCase()
        : null;
      const tenantFilter = normalizedTenant ? `tenant_id=eq.${normalizedTenant}` : undefined;
      const channelName = `monthly_health_sync:${normalizedTenant || tenantId || 'default'}`;
      realtimeChannel = supabaseClient
        .channel(channelName)
        .on('broadcast', { event: 'MONTHLY_HEALTH_UPDATED' }, ({ payload }) => {
          if (!payload?.period || payload.period === period) scheduleBackgroundSync();
        })
        .on('postgres_changes', {
          event: '*',
          schema: 'public',
          table: 'party_monthly_feedback',
          ...(tenantFilter ? { filter: tenantFilter } : {}),
        }, payload => {
          const changedPeriod = payload?.new?.evaluation_period || payload?.old?.evaluation_period;
          if (!changedPeriod || changedPeriod === period) scheduleBackgroundSync();
        })
        .on('postgres_changes', {
          event: '*',
          schema: 'public',
          table: 'party_monthly_health_outcomes',
          ...(tenantFilter ? { filter: tenantFilter } : {}),
        }, payload => {
          const changedPeriod = payload?.new?.evaluation_period || payload?.old?.evaluation_period;
          if (!changedPeriod || changedPeriod === period) scheduleBackgroundSync();
        })
        .on('postgres_changes', {
          event: '*',
          schema: 'public',
          table: 'party_master',
          ...(tenantFilter ? { filter: tenantFilter } : {}),
        }, scheduleBackgroundSync)
        .on('postgres_changes', {
          event: '*',
          schema: 'public',
          table: 'sales_orders',
          ...(tenantFilter ? { filter: tenantFilter } : {}),
        }, scheduleBackgroundSync)
        .subscribe();
    } catch { /* Periodic sync and manual Refresh still work if Realtime is unavailable. */ }

    const pollInterval = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        scheduleBackgroundSync();
      }
    }, 30000);

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onDeltaSync);
    window.addEventListener('crm_trigger_delta_sync', onDeltaSync);

    return () => {
      active = false;
      clearTimeout(syncTimer);
      clearInterval(pollInterval);
      broadcast?.close();
      if (supabaseClient && realtimeChannel) {
        supabaseClient.removeChannel(realtimeChannel).catch(() => {});
      }
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onDeltaSync);
      window.removeEventListener('crm_trigger_delta_sync', onDeltaSync);
    };
  }, [cacheKey, activeRealtimeTenantId, tenantId, period]);

  useEffect(() => {
    if (workspaceSyncTick > 0) {
      void loadDataRef.current?.({ silent: true });
    }
  }, [workspaceSyncTick]);

  useEffect(() => {
    if (!['offline', 'unavailable'].includes(syncInfo?.status) || !syncInfo.savedAt) return;
    const timeout = setTimeout(() => {
      setQueueState({ scopeKey, rows: EMPTY_QUEUE });
      setSyncState(current => current?.scopeKey === scopeKey ? { ...current, verifiedAt: null, savedAt: null } : current);
    }, Math.max(0, syncInfo.savedAt + MONTHLY_HEALTH_OFFLINE_AGE_MS - Date.now()));
    return () => clearTimeout(timeout);
  }, [scopeKey, syncInfo]);

  const openAuditModal = (item, draft = null) => {
    setSelectedPartyForAudit({ ...item, scopeKey, draft });
    const outcome = draft?.operation === 'outcome' ? draft.payload : EMPTY_OUTCOME;
    setOutcomeForm(draft?.operation === 'audit' && !item.audit ? { ...EMPTY_OUTCOME, outcome: 'FEEDBACKED' } : {
      outcome: outcome.outcome || '', sub_status: outcome.sub_status || '', callback_date: outcome.callback_date || '',
      callback_time_slot: outcome.callback_time_slot || '', notes: outcome.notes || '',
    });
    setOutcomeError('');
    const a = draft?.operation === 'audit' ? draft.payload : item.audit;
    // If reviewing an already conducted audit, load saved ratings; if fresh audit, default to 0 (unselected)
    setAuditForm({
      rating_order: a ? (a.rating_order || a.rating_order_delivery || 0) : 0,
      rating_delivery: a ? (a.rating_delivery || a.rating_order_delivery || 0) : 0,
      rating_product_quality: a ? (a.rating_product_quality || 0) : 0,
      rating_account_billing: a ? (a.rating_account_billing || 0) : 0,
      rating_services: a ? (a.rating_services || a.rating_sales_support || 0) : 0,
      rating_sales_person: a ? (a.rating_sales_person || a.rating_sales_support || 0) : 0,
      rating_overall: a ? (a.rating_overall || 0) : 0,
      is_overall_manual: !!a?.is_overall_manual,
      next_month_demand_plan: a?.next_month_demand_plan || '',
      competitor_schemes: item.audit?.competitor_schemes ?? a?.competitor_schemes ?? '',
      dealer_suggestions: a?.dealer_suggestions || ''
    });
  };

  const handleRatingChange = (key, val) => {
    setAuditForm(prev => {
      const updated = { ...prev, [key]: val };
      if (!prev.is_overall_manual) {
        const ratings = [
          updated.rating_order,
          updated.rating_delivery,
          updated.rating_product_quality,
          updated.rating_account_billing,
          updated.rating_services,
          updated.rating_sales_person
        ].filter(r => r > 0);

        if (ratings.length > 0) {
          const avg = ratings.reduce((sum, r) => sum + r, 0) / ratings.length;
          updated.rating_overall = Math.max(1, Math.min(5, Math.round(avg)));
        } else {
          updated.rating_overall = 0;
        }
      }
      return updated;
    });
  };

  const handleOverallChange = (val) => {
    setAuditForm(prev => ({
      ...prev,
      rating_overall: val,
      is_overall_manual: true
    }));
  };

  const handleResetOverallToAuto = () => {
    setAuditForm(prev => {
      const ratings = [
        prev.rating_order,
        prev.rating_delivery,
        prev.rating_product_quality,
        prev.rating_account_billing,
        prev.rating_services,
        prev.rating_sales_person
      ].filter(r => r > 0);

      const newOverall = ratings.length > 0
        ? Math.max(1, Math.min(5, Math.round(ratings.reduce((sum, r) => sum + r, 0) / ratings.length)))
        : 0;

      return {
        ...prev,
        rating_overall: newOverall,
        is_overall_manual: false
      };
    });
  };

  const { exactAvg, ratedCount } = useMemo(() => {
    const ratings = [
      auditForm.rating_order,
      auditForm.rating_delivery,
      auditForm.rating_product_quality,
      auditForm.rating_account_billing,
      auditForm.rating_services,
      auditForm.rating_sales_person
    ].filter(r => r > 0);

    const count = ratings.length;
    const avg = count > 0 ? (ratings.reduce((sum, r) => sum + r, 0) / count).toFixed(1) : '0.0';
    return { exactAvg: avg, ratedCount: count };
  }, [auditForm]);

  const auditInScope = selectedPartyForAudit?.scopeKey === scopeKey &&
    queue.some(item => item.party_id === selectedPartyForAudit.party_id);
  const showRatings = Boolean(selectedPartyForAudit?.audit) || outcomeForm.outcome === 'FEEDBACKED';
  const isCallback = outcomeForm.outcome === 'CALLBACK_LATER';
  const subStatusOptions = CALL_SUB_STATUSES[outcomeForm.outcome];

  const saveOrQueue = async (operation, payload) => {
    const item = selectedPartyForAudit;
    const requestId = ownerKey ? globalThis.crypto?.randomUUID?.() : null;
    const entry = {
      ownerKey, viewerId, tenantId, branchFilter: adminCompanyFilter,
      slot: JSON.stringify([item.period, item.party_id]), requestId, operation, payload,
      revision: item.revision || { audit: null, outcome: null }, status: 'pending', error: '',
    };
    if (requestId) {
      const staged = await stageMonthlyHealthSave(entry, item.draft?.requestId);
      if (staged && !staged.accepted) return { success: false, error: 'This partner already has a pending save.' };
      if (staged?.accepted) {
        setPendingState(current => ({ ownerKey, entries: [
          ...(current?.ownerKey === ownerKey ? current.entries.filter(previous => previous.slot !== entry.slot) : []),
          entry,
        ] }));
        return { success: true };
      }
    }
    if (!browserOnline() || item.draft) return { success: false, error: 'Local storage is unavailable. This save is still open.' };
    const result = await sendMonthlyHealthSave(entry);
    if (result?.success) notifyMonthlyHealthChanged(activeRealtimeTenantId, item.period);
    return result;
  };

  const handleSaveOutcome = async (e) => {
    e.preventDefault();
    if (!auditInScope || saving || !outcomeForm.outcome || showRatings) return;

    const { party_id, period: evaluation_period } = selectedPartyForAudit;
    setSaving(true);
    setOutcomeError('');
    try {
      const res = await saveOrQueue('outcome', { party_id, evaluation_period, ...outcomeForm });
      if (!res.success) {
        setOutcomeError(res.error || 'Call outcome could not be saved. Please try again.');
        return;
      }
      setSelectedPartyForAudit(null);
      void loadDataRef.current?.();
    } catch {
      setOutcomeError('Call outcome could not be saved. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAudit = async (e) => {
    e.preventDefault();
    if (!auditInScope || !showRatings || saving) return;

    // Strict validation: Telecaller must select all 6 dimensions
    const pending = [];
    if (!auditForm.rating_order) pending.push('1. Order Related Rating');
    if (!auditForm.rating_delivery) pending.push('2. Delivery Related Rating');
    if (!auditForm.rating_product_quality) pending.push('3. Product Quality Rating');
    if (!auditForm.rating_account_billing) pending.push('4. Billing Related Rating');
    if (!auditForm.rating_services) pending.push('5. Services Related Rating');
    if (!auditForm.rating_sales_person) pending.push('6. Sales Person Rating');

    if (pending.length > 0) {
      alert(`⚠️ Kripya sabhi 6 dimensions me rating select karein!\n\nPending Ratings (${pending.length}/6):\n• ${pending.join('\n• ')}`);
      return;
    }

    if (!auditForm.next_month_demand_plan || !auditForm.next_month_demand_plan.trim()) {
      alert('⚠️ Kripya Next Month Projected Demand Plan bharein.');
      return;
    }

    setSaving(true);
    try {
      const res = await saveOrQueue('audit', {
        party_id: selectedPartyForAudit.party_id,
        evaluation_period: selectedPartyForAudit.period,
        days_inactive: selectedPartyForAudit.daysInactive,
        is_dormant_risk: selectedPartyForAudit.isDormant,
        ...auditForm
      });

      if (res.success) {
        setSelectedPartyForAudit(null);
        void loadDataRef.current?.();
      } else {
        alert('Failed to save audit: ' + (res.error || 'Unknown error'));
      }
    } catch (err) {
      alert('Error saving audit: ' + err.message);
    } finally {
      setSaving(false);
    }
  };

  const pendingByPartner = useMemo(() => new Map(pendingSaves.filter(entry => entry.payload.evaluation_period === period)
    .map(entry => [entry.payload.party_id, entry])), [pendingSaves, period]);
  const reviewItem = selectedSaveForReview?.scopeKey === scopeKey
    ? queue.find(item => item.party_id === selectedSaveForReview.partyId) : null;
  const pendingReview = reviewItem ? pendingByPartner.get(reviewItem.party_id) : null;
  const reviewDraft = pendingReview?.status === 'blocked' && pendingReview.requestId === selectedSaveForReview?.requestId
    ? pendingReview : null;

  const keepSavedRecord = async () => {
    if (!reviewDraft || saving) return;
    setSaving(true);
    try {
      if (await markMonthlyHealthSave(reviewDraft, 'closed')) {
        setSelectedSaveForReview(null);
        void loadData();
      } else {
        setReviewError('This draft could not be closed. Refresh and try again.');
      }
    } finally {
      setSaving(false);
    }
  };

  // Dynamic filter options for Channel Tier, State -> District, Billing Route & Hub
  const availableTiers = useMemo(() => {
    const base = ['Distributor', 'Dealer', 'Sub-Dealer'];
    const extras = uniqueNonEmpty(queue.map(item => item.party?.party_type || item.party?.tier))
      .filter(t => !base.some(b => b.toLowerCase() === t.toLowerCase()))
      .sort((a, b) => a.localeCompare(b));
    return [...base, ...extras];
  }, [queue]);

  const availableStates = useMemo(() => {
    return uniqueNonEmpty(queue.map(item => item.party?.state_name))
      .sort((a, b) => a.localeCompare(b));
  }, [queue]);

  const availableDistricts = useMemo(() => {
    if (stateFilter === 'ALL') return [];
    const targetState = normalizeFilterVal(stateFilter);
    return uniqueNonEmpty(
      queue
        .filter(item => normalizeFilterVal(item.party?.state_name) === targetState)
        .map(item => item.party?.district_name)
    ).sort((a, b) => a.localeCompare(b));
  }, [queue, stateFilter]);

  const availableHubs = useMemo(() => {
    return uniqueNonEmpty(
      queue.flatMap(item => {
        const info = resolveBillingRouteAndHub(item.party || {});
        if (billingRouteFilter !== 'ALL' && info.routeKey !== billingRouteFilter) return [];
        return [info.primaryHub, info.secondaryHub];
      })
    ).sort((a, b) => a.localeCompare(b));
  }, [queue, billingRouteFilter]);

  const handleStateFilterChange = (nextState) => {
    setStateFilter(nextState);
    setDistrictFilter('ALL');
  };

  const handleBillingRouteFilterChange = (nextRoute) => {
    setBillingRouteFilter(nextRoute);
    if (nextRoute !== 'ALL' && hubFilter !== 'ALL') {
      const stillValid = queue.some(item => {
        const info = resolveBillingRouteAndHub(item.party || {});
        return info.routeKey === nextRoute && (info.primaryHub === hubFilter || info.secondaryHub === hubFilter);
      });
      if (!stillValid) setHubFilter('ALL');
    }
  };

  const hasActiveFilters = Boolean(
    searchTerm ||
    riskFilter !== 'ALL' ||
    tierFilter !== 'ALL' ||
    stateFilter !== 'ALL' ||
    districtFilter !== 'ALL' ||
    billingRouteFilter !== 'ALL' ||
    hubFilter !== 'ALL'
  );

  const clearAllFilters = () => {
    setSearchTerm('');
    setRiskFilter('ALL');
    setTierFilter('ALL');
    setStateFilter('ALL');
    setDistrictFilter('ALL');
    setBillingRouteFilter('ALL');
    setHubFilter('ALL');
  };

  // Filtered queue
  const filteredQueue = useMemo(() => {
    const targetTier = normalizeFilterVal(tierFilter);
    const targetState = normalizeFilterVal(stateFilter);
    const targetDistrict = normalizeFilterVal(districtFilter);

    return queue.filter(item => {
      const callStatus = resolveHealthCallStatus(item);
      if (riskFilter === 'AUDITED_ONLY' && !item.isAudited) return false;
      if (riskFilter === 'PENDING_ONLY' && item.isAudited) return false;
      if (riskFilter === 'CALLBACK_LATER' && callStatus.code !== 'CALLBACK_LATER') return false;
      if (riskFilter === 'UNREACHABLE' && callStatus.code !== 'UNREACHABLE') return false;
      if (riskFilter === 'NOT_FEEDBACKED' && callStatus.code !== 'NOT_FEEDBACKED') return false;
      if (riskFilter === 'NOT_CALLED' && callStatus.code !== 'NOT_CALLED') return false;

      const p = item.party || {};
      if (tierFilter !== 'ALL' && normalizeFilterVal(p.party_type || p.tier) !== targetTier) return false;
      if (stateFilter !== 'ALL' && normalizeFilterVal(p.state_name) !== targetState) return false;
      if (stateFilter !== 'ALL' && districtFilter !== 'ALL' && normalizeFilterVal(p.district_name) !== targetDistrict) return false;

      const routeInfo = resolveBillingRouteAndHub(p);
      if (billingRouteFilter !== 'ALL' && routeInfo.routeKey !== billingRouteFilter) return false;
      if (hubFilter !== 'ALL' && routeInfo.primaryHub !== hubFilter && routeInfo.secondaryHub !== hubFilter) return false;

      if (!searchTerm) return true;
      const term = searchTerm.toLowerCase().trim();
      const contacts = buildPartyContactEntries(p);
      const haystack = [
        p.distributor_code, p.dealer_code, p.sub_dealer_code, p.party_universal_code,
        p.our_company, p.branch_code, p.firm_name, p.owner_name,
        p.district_name, p.state_name,
        routeInfo.primaryHub, routeInfo.secondaryHub, routeInfo.exportLabel,
        callStatus.statusLabel, callStatus.subStatusLabel,
        ...contacts.flatMap(c => [c.name, ...c.phones, ...c.emails]),
      ].filter(Boolean).join(' ').toLowerCase();

      return haystack.includes(term);
    });
  }, [queue, riskFilter, tierFilter, stateFilter, districtFilter, billingRouteFilter, hubFilter, searchTerm]);

  // Reset page to 1 when search, filter, period or pageSize changes
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, riskFilter, tierFilter, stateFilter, districtFilter, billingRouteFilter, hubFilter, period, pageSize, adminCompanyFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredQueue.length / pageSize));

  // Auto-adjust page if current page exceeds total pages
  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  // Paginated queue slice
  const paginatedQueue = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredQueue.slice(start, start + pageSize);
  }, [filteredQueue, currentPage, pageSize]);

  // KPI Ribbon counts
  const kpis = useMemo(() => {
    const total = queue.length;
    const audited = queue.filter(q => q.isAudited).length;
    const callbacks = queue.filter(q => !q.isAudited && q.pendingOutcome?.outcome).length;
    const pending = total - audited;
    return { total, audited, callbacks, pending };
  }, [queue]);

  useEffect(() => {
    const handleOutsideClick = () => {
      setShowExportMenu(false);
    };
    if (showExportMenu) {
      window.addEventListener('click', handleOutsideClick);
    }
    return () => {
      window.removeEventListener('click', handleOutsideClick);
    };
  }, [showExportMenu]);

  const getExportData = () => {
    return filteredQueue.map((item, index) => {
      const p = item.party;
      const a = item.audit;
      const routeInfo = resolveBillingRouteAndHub(p);
      const contacts = buildPartyContactEntries(p);
      const callStatus = resolveHealthCallStatus(item);
      const contactSummary = contacts
        .map(c => `${c.tag}: ${c.name}${c.phones.length ? ` (${c.phones.join(', ')})` : ''}${c.emails.length ? ` [${c.emails.join(', ')}]` : ''}`)
        .join(' | ');
      const hubText = routeInfo.secondaryHub ? `${routeInfo.primaryHub} (Dist: ${routeInfo.secondaryHub})` : routeInfo.primaryHub;

      return {
        sr_no: index + 1,
        period: item.period || period,
        partner_code: p?.distributor_code || p?.dealer_code || p?.sub_dealer_code || p?.party_universal_code || '—',
        party_tier: p?.party_type || p?.tier || 'Partner',
        branch: p?.our_company || p?.branch_code || '—',
        firm_name: p?.firm_name || '—',
        contacts_summary: contactSummary || '—',
        billing_route: routeInfo.exportLabel,
        hub: hubText,
        district: p?.district_name || '—',
        state: p?.state_name || '—',
        call_status: callStatus.statusLabel,
        call_sub_status: callStatus.subStatusLabel,
        call_notes: callStatus.notes || '—',
        overall_rating: a?.rating_overall ? `${a.rating_overall} / 5` : '—',
        rating_order: a ? (a.rating_order || a.rating_order_delivery || '—') : '—',
        rating_delivery: a ? (a.rating_delivery || a.rating_order_delivery || '—') : '—',
        rating_product_quality: a ? (a.rating_product_quality || '—') : '—',
        rating_account_billing: a ? (a.rating_account_billing || '—') : '—',
        rating_services: a ? (a.rating_services || a.rating_sales_support || '—') : '—',
        rating_sales_person: a ? (a.rating_sales_person || a.rating_sales_support || '—') : '—',
        is_manual_override: a?.is_overall_manual ? 'Yes (Manual)' : 'No (Auto)',
        demand_plan: a?.next_month_demand_plan || '—',
        dealer_suggestions: a?.dealer_suggestions || '—',
        updated_by: item.updatedBy?.name || '—',
        recorded_at: item.updatedBy?.at
          ? new Intl.DateTimeFormat('en-IN', {
              timeZone: 'Asia/Kolkata',
              dateStyle: 'medium',
              timeStyle: 'short'
            }).format(new Date(item.updatedBy.at))
          : '—'
      };
    });
  };

  const exportToExcel = async () => {
    if (filteredQueue.length === 0) {
      alert('No partner records available to export for the current filters.');
      return;
    }
    setIsExporting(true);
    setShowExportMenu(false);
    try {
      const ExcelJS = (await import('exceljs')).default;
      const { saveAs } = await import('file-saver');

      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet(`Health Checks (${period})`);

      worksheet.columns = [
        { header: 'S.No', key: 'sr_no', width: 8 },
        { header: 'Period', key: 'period', width: 12 },
        { header: 'Partner Code', key: 'partner_code', width: 22 },
        { header: 'Tier', key: 'party_tier', width: 14 },
        { header: 'Branch', key: 'branch', width: 12 },
        { header: 'Firm Name', key: 'firm_name', width: 30 },
        { header: 'Contact Details (CP1/CP2/CP3)', key: 'contacts_summary', width: 48 },
        { header: 'Billing Route', key: 'billing_route', width: 18 },
        { header: 'Hub', key: 'hub', width: 28 },
        { header: 'District', key: 'district', width: 18 },
        { header: 'State', key: 'state', width: 18 },
        { header: 'Status', key: 'call_status', width: 20 },
        { header: 'Sub Status', key: 'call_sub_status', width: 28 },
        { header: 'Call Notes', key: 'call_notes', width: 28 },
        { header: 'Overall Health Rating', key: 'overall_rating', width: 22 },
        { header: '1. Order Rating', key: 'rating_order', width: 16 },
        { header: '2. Delivery Rating', key: 'rating_delivery', width: 16 },
        { header: '3. Product Quality Rating', key: 'rating_product_quality', width: 22 },
        { header: '4. Billing Rating', key: 'rating_account_billing', width: 16 },
        { header: '5. Services Rating', key: 'rating_services', width: 16 },
        { header: '6. Sales Person Rating', key: 'rating_sales_person', width: 20 },
        { header: 'Manual Override', key: 'is_manual_override', width: 16 },
        { header: 'Demand Plan', key: 'demand_plan', width: 36 },
        { header: 'Party Suggestions', key: 'dealer_suggestions', width: 36 },
        { header: 'Updated By', key: 'updated_by', width: 22 },
        { header: 'Updated At (IST)', key: 'recorded_at', width: 24 }
      ];

      const rows = getExportData();
      rows.forEach(r => worksheet.addRow(r));

      // Style Header Row (Dark Navy Blue with White Bold Text)
      const headerRow = worksheet.getRow(1);
      headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      headerRow.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF1E3A8A' }
      };
      headerRow.alignment = { vertical: 'middle', horizontal: 'center' };
      headerRow.height = 26;

      // Auto zebra striping & borders
      worksheet.eachRow((row, rowNumber) => {
        if (rowNumber > 1) {
          row.alignment = { vertical: 'middle' };
          if (rowNumber % 2 === 0) {
            row.fill = {
              type: 'pattern',
              pattern: 'solid',
              fgColor: { argb: 'FFF8FAFC' }
            };
          }
        }
      });

      const buffer = await workbook.xlsx.writeBuffer();
      saveAs(new Blob([buffer]), `Partner_Health_Checks_${period}_${Date.now()}.xlsx`);
    } catch (err) {
      console.error('Export to Excel error:', err);
      alert('Failed to export Excel: ' + err.message);
    } finally {
      setIsExporting(false);
    }
  };

  const exportToCSV = async () => {
    if (filteredQueue.length === 0) {
      alert('No partner records available to export for the current filters.');
      return;
    }
    setIsExporting(true);
    setShowExportMenu(false);
    try {
      const { saveAs } = await import('file-saver');
      const rows = getExportData();

      const headers = [
        'S.No', 'Period', 'Partner Code', 'Tier', 'Branch', 'Firm Name',
        'Contact Details (CP1/CP2/CP3)', 'Billing Route', 'Hub',
        'District', 'State', 'Status', 'Sub Status', 'Call Notes',
        'Overall Health Rating', '1. Order Rating', '2. Delivery Rating', '3. Product Quality Rating',
        '4. Billing Rating', '5. Services Rating', '6. Sales Person Rating', 'Manual Override',
        'Demand Plan', 'Party Suggestions', 'Updated By', 'Updated At (IST)'
      ];

      const esc = value => `"${String(value ?? '').replace(/"/g, '""')}"`;
      const csvContent = [
        headers.join(','),
        ...rows.map(r => [
          r.sr_no,
          esc(r.period),
          esc(r.partner_code),
          esc(r.party_tier),
          esc(r.branch),
          esc(r.firm_name),
          esc(r.contacts_summary),
          esc(r.billing_route),
          esc(r.hub),
          esc(r.district),
          esc(r.state),
          esc(r.call_status),
          esc(r.call_sub_status),
          esc(r.call_notes),
          esc(r.overall_rating),
          esc(r.rating_order),
          esc(r.rating_delivery),
          esc(r.rating_product_quality),
          esc(r.rating_account_billing),
          esc(r.rating_services),
          esc(r.rating_sales_person),
          esc(r.is_manual_override),
          esc(r.demand_plan),
          esc(r.dealer_suggestions),
          esc(r.updated_by),
          esc(r.recorded_at)
        ].join(','))
      ].join('\r\n');

      // Prepend UTF-8 BOM so Excel opens Hindi & English text without character corruption
      const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
      saveAs(blob, `Partner_Health_Checks_${period}_${Date.now()}.csv`);
    } catch (err) {
      console.error('Export to CSV error:', err);
      alert('Failed to export CSV: ' + err.message);
    } finally {
      setIsExporting(false);
    }
  };

  const hasSyncStatus = lastSyncedAt || (syncInfo && syncInfo.status !== 'synced') || pendingCount > 0 || reviewCount > 0;
  const headerActions = hasSyncStatus ? (
    <div data-spc-module-theme className="flex min-w-0 flex-wrap justify-end items-center gap-x-3 gap-y-2">
      <div role="status" className="min-w-0 text-muted text-xs text-end break-words tabular-nums">
        <div className="flex flex-wrap justify-end gap-x-2.5 gap-y-1">
          {lastSyncedAt && (
            <span>
              Last synced <time dateTime={lastSyncedAt.toISOString()}>{new Intl.DateTimeFormat('en-IN', {
                timeZone: 'Asia/Kolkata', dateStyle: 'short', timeStyle: 'short',
              }).format(lastSyncedAt)}</time> IST
            </span>
          )}
          {syncInfo?.status === 'offline' && <span>{syncInfo.verifiedAt ? 'Offline · Showing last verified data' : 'Offline · Connect to load this month and branch'}</span>}
          {syncInfo?.status === 'unavailable' && <span>{syncInfo.message || 'Sync unavailable. Use Refresh to retry.'}</span>}
          {syncInfo?.status === 'denied' && <span>{syncInfo.message || 'This scope is unavailable. Refresh to verify access.'}</span>}
          {pendingCount > 0 && <span>{pendingCount} Pending Sync</span>}
          {reviewCount > 0 && <span>{reviewCount} need review</span>}
        </div>
        {pendingError && <div>{pendingError}</div>}
      </div>
    </div>
  ) : null;

  const activeFilterCount =
    (riskFilter !== 'ALL' ? 1 : 0) +
    (tierFilter !== 'ALL' ? 1 : 0) +
    (stateFilter !== 'ALL' ? 1 : 0) +
    (stateFilter !== 'ALL' && districtFilter !== 'ALL' ? 1 : 0) +
    (billingRouteFilter !== 'ALL' ? 1 : 0) +
    (hubFilter !== 'ALL' ? 1 : 0);
  const moreFilterCount =
    (stateFilter !== 'ALL' ? 1 : 0) +
    (stateFilter !== 'ALL' && districtFilter !== 'ALL' ? 1 : 0) +
    (billingRouteFilter !== 'ALL' ? 1 : 0) +
    (hubFilter !== 'ALL' ? 1 : 0);

  return (
    <div data-spc-module-theme className={`${styles.workspace} flex flex-col gap-2`}>
      {headerTarget && headerActions && createPortal(headerActions, headerTarget)}
      {headerTarget === undefined && headerActions}

      {/* Bar 1: Ultra-compact single-line KPI + Action Bar (matched to Complaint Management) */}
      <div className="crm-saas-card px-2.5 py-1.5 flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center flex-wrap gap-2 min-w-0">
          <div className="hidden md:flex items-center gap-1.5 shrink-0">
            <div className="w-6 h-6 rounded-md bg-sky-500/12 border border-solid border-sky-500/25 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
              <Calendar size={13} />
            </div>
            <span className="text-[13px] font-bold text-ink whitespace-nowrap">Health Checks</span>
          </div>

          <div className="md:pl-2 md:border-0 md:border-l md:border-solid md:border-line flex items-center flex-nowrap overflow-x-auto no-scrollbar max-w-full md:flex-wrap gap-1.5 text-[12px] md:text-[11.5px] tabular-nums w-full md:w-auto">
            <button
              type="button"
              onClick={() => setRiskFilter(riskFilter === 'AUDITED_ONLY' ? 'ALL' : 'AUDITED_ONLY')}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-solid cursor-pointer font-semibold whitespace-nowrap shrink-0 transition ${
                riskFilter === 'AUDITED_ONLY'
                  ? 'bg-sky-500/20 border-sky-500/50 text-sky-700 dark:text-sky-300'
                  : 'bg-sky-500/10 border-sky-500/25 text-sky-700 dark:text-sky-300 hover:bg-sky-500/15'
              }`}
            >
              Audited: <strong className="tabular-nums">{kpis.audited}/{kpis.total}</strong>
            </button>
            <button
              type="button"
              onClick={() => setRiskFilter(riskFilter === 'CALLBACK_LATER' ? 'ALL' : 'CALLBACK_LATER')}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-solid cursor-pointer font-semibold whitespace-nowrap shrink-0 transition ${
                riskFilter === 'CALLBACK_LATER'
                  ? 'bg-amber-500/20 border-amber-500/50 text-amber-700 dark:text-amber-300'
                  : 'bg-amber-500/10 border-amber-500/25 text-amber-700 dark:text-amber-300 hover:bg-amber-500/15'
              }`}
            >
              Follow-ups: <strong className="tabular-nums">{kpis.callbacks}</strong>
            </button>
            <button
              type="button"
              onClick={() => setRiskFilter(riskFilter === 'PENDING_ONLY' ? 'ALL' : 'PENDING_ONLY')}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-solid cursor-pointer font-semibold whitespace-nowrap shrink-0 transition ${
                riskFilter === 'PENDING_ONLY'
                  ? 'bg-red-500/15 border-red-500/45 text-red-600 dark:text-red-400'
                  : 'bg-raised border-line text-muted hover:text-ink'
              }`}
            >
              Pending: <strong className="tabular-nums text-ink">{kpis.pending}</strong>
            </button>
          </div>
        </div>

        <div className="flex items-center flex-wrap gap-1.5 w-full md:w-auto md:ml-auto shrink-0">
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="px-2.5 py-1 bg-surface border border-solid border-line rounded-lg text-ink hover:bg-raised inline-flex items-center gap-1 text-xs font-semibold transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap"
          >
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
            <span>{loading ? 'Refreshing…' : 'Refresh'}</span>
          </button>

          {/* Export Dropdown Menu */}
          <div className="relative" onClick={e => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setShowExportMenu(prev => !prev)}
              disabled={isExporting || filteredQueue.length === 0}
              className="px-2.5 py-1 bg-emerald-500/12 hover:bg-emerald-500/20 border border-solid border-emerald-500/35 rounded-lg text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 text-xs font-semibold transition whitespace-nowrap"
              title="Export partner health checks to Excel or CSV"
            >
              <Download size={12} />
              {isExporting ? 'Exporting…' : 'Export'}
              <ChevronDown size={11} />
            </button>

            {showExportMenu && (
              <div className="absolute right-0 top-[calc(100%+5px)] z-50 bg-surface border border-solid border-line rounded-lg shadow-[0_8px_24px_rgba(0,0,0,0.35)] p-1.5 min-w-[160px] flex flex-col gap-0.5">
                <button
                  type="button"
                  onClick={exportToExcel}
                  className="flex items-center gap-2 px-3 py-2 bg-transparent hover:bg-emerald-500/12 border-0 text-ink text-[0.82rem] font-semibold cursor-pointer rounded-md text-left w-full transition-colors"
                >
                  <FileSpreadsheet size={15} className="text-emerald-500 shrink-0" />
                  <span>Excel (.xlsx)</span>
                </button>

                <button
                  type="button"
                  onClick={exportToCSV}
                  className="flex items-center gap-2 px-3 py-2 bg-transparent hover:bg-sky-500/12 border-0 text-ink text-[0.82rem] font-semibold cursor-pointer rounded-md text-left w-full transition-colors"
                >
                  <FileText size={15} className="text-sky-400 shrink-0" />
                  <span>CSV (.csv)</span>
                </button>
              </div>
            )}
          </div>

          <TableViewToggle view={tableView} onChange={setTableView} style={{ marginLeft: 0 }} />
        </div>
      </div>

      {/* Bar 2: Single-row UniversalFilterBar */}
      <UniversalFilterBar
        className="mb-0"
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Search Partner Code, Firm, CP1/2/3, Hub, District..."
        searchAriaLabel="Search partners and contacts"
        filterSheetTitle="Health Check Filters"
        moreMenuTitle="Health Check Actions"
        activeFilterCount={activeFilterCount}
        moreFilterCount={moreFilterCount}
        onReset={clearAllFilters}
        showResetAlways={hasActiveFilters}
        resetLabel="Reset"
        filters={
          <>
            <input
              type="month"
              aria-label="Audit month"
              value={period}
              onChange={e => setPeriod(e.target.value)}
              className={`${UFB_SELECT_CLASS} font-semibold tabular-nums`}
              title="Audit Month (IST)"
            />

            <select
              aria-label="Audit status"
              value={riskFilter}
              onChange={e => setRiskFilter(e.target.value)}
              className={UFB_SELECT_CLASS}
            >
              <option value="ALL">All Network Partners</option>
              <option value="AUDITED_ONLY">✓ Feedbacked / Audited</option>
              <option value="PENDING_ONLY">⏳ Audit Pending</option>
              <option value="CALLBACK_LATER">📞 Callback Later</option>
              <option value="UNREACHABLE">📵 Ringing / Unreachable</option>
              <option value="NOT_FEEDBACKED">🚫 Not Feedbacked</option>
              <option value="NOT_CALLED">⏳ Not Called Yet</option>
            </select>

            <select
              aria-label="Channel tier"
              value={tierFilter}
              onChange={e => setTierFilter(e.target.value)}
              className={UFB_SELECT_CLASS}
              title="Filter by Channel Tier"
            >
              <option value="ALL">All Channel Tiers</option>
              {availableTiers.map(tier => (
                <option key={tier} value={tier}>{tier}</option>
              ))}
            </select>
          </>
        }
        moreFilters={
          <>
            <select
              aria-label="State"
              value={stateFilter}
              onChange={e => handleStateFilterChange(e.target.value)}
              className={`${UFB_SELECT_CLASS} w-full`}
              title="Filter by State"
            >
              <option value="ALL">All States ({availableStates.length})</option>
              {availableStates.map(st => (
                <option key={st} value={st}>{st}</option>
              ))}
            </select>

            <select
              aria-label="District"
              value={stateFilter === 'ALL' ? 'ALL' : districtFilter}
              onChange={e => setDistrictFilter(e.target.value)}
              disabled={stateFilter === 'ALL'}
              className={`${UFB_SELECT_CLASS} w-full ${stateFilter === 'ALL' ? 'text-muted opacity-65 cursor-not-allowed' : ''}`}
              title={stateFilter === 'ALL' ? 'Select a State first to filter by District' : `Filter by District in ${stateFilter}`}
            >
              <option value="ALL">
                {stateFilter === 'ALL' ? 'Select State for District' : `All Districts (${availableDistricts.length})`}
              </option>
              {availableDistricts.map(dist => (
                <option key={dist} value={dist}>{dist}</option>
              ))}
            </select>

            <select
              aria-label="Billing route"
              value={billingRouteFilter}
              onChange={e => handleBillingRouteFilterChange(e.target.value)}
              className={`${UFB_SELECT_CLASS} w-full`}
              title="Filter by Billing Route"
            >
              <option value="ALL">All Billing Routes</option>
              <option value="DIRECT_COMPANY_BILLING">Direct Company</option>
              <option value="DISTRIBUTOR_BILLED">Distributor Billed</option>
              <option value="DEALER_BILLED">Dealer Billed</option>
            </select>

            <select
              aria-label="Billing hub"
              value={hubFilter}
              onChange={e => setHubFilter(e.target.value)}
              className={`${UFB_SELECT_CLASS} w-full`}
              title="Filter by Billing Hub"
            >
              <option value="ALL">All Hubs ({availableHubs.length})</option>
              {availableHubs.map(hub => (
                <option key={hub} value={hub}>{hub}</option>
              ))}
            </select>
          </>
        }
        mobileMoreItems={[
          { key: 'refresh', label: loading ? 'Refreshing…' : 'Refresh', icon: RefreshCw, disabled: loading, onClick: () => void loadData() },
          { key: 'export_xlsx', label: 'Export Excel (.xlsx)', icon: FileSpreadsheet, disabled: isExporting || filteredQueue.length === 0, onClick: exportToExcel },
          { key: 'export_csv', label: 'Export CSV (.csv)', icon: FileText, disabled: isExporting || filteredQueue.length === 0, onClick: exportToCSV },
        ]}
      />

      {/* Table with Resizable Columns and Sticky Header */}
      <div className="crm-saas-card min-w-0 flex flex-col overflow-hidden">
        <div className={`${styles.viewport} max-h-[max(16rem,calc(100dvh-235px))]`}>
          <MobileTableView id="Orders/MonthlyHealthCheck-1" view={tableView} hideToggle={true}>
          <table
            data-column-resize-managed="true"
            style={{ minWidth: `${tableMinWidth}px` }}
            className="w-full table-fixed border-collapse text-left text-[0.84rem]"
          >
            <thead className="sticky top-0 z-10 bg-surface">
              <tr className="bg-surface border-0 border-b border-solid border-line text-muted">
                <th style={{ width: columnWidths.partner_tier, minWidth: minimums.partner_tier }} className="whitespace-nowrap px-4 py-3.5 sticky top-0 z-10 bg-surface shadow-[inset_0_-1px_0_var(--border-light)] font-semibold">
                  Party Code &amp; Tier
                  <ColumnResizer {...columnHandle('partner_tier')} />
                </th>
                <th style={{ width: columnWidths.firm_contacts, minWidth: minimums.firm_contacts }} className="whitespace-nowrap px-4 py-3.5 sticky top-0 z-10 bg-surface shadow-[inset_0_-1px_0_var(--border-light)] font-semibold">
                  Firm Name &amp; Contact Details
                  <ColumnResizer {...columnHandle('firm_contacts')} />
                </th>
                <th style={{ width: columnWidths.billing_hub, minWidth: minimums.billing_hub }} className="whitespace-nowrap px-4 py-3.5 sticky top-0 z-10 bg-surface shadow-[inset_0_-1px_0_var(--border-light)] font-semibold">
                  Billing Route &amp; Hub
                  <ColumnResizer {...columnHandle('billing_hub')} />
                </th>
                <th style={{ width: columnWidths.location, minWidth: minimums.location }} className="whitespace-nowrap px-4 py-3.5 sticky top-0 z-10 bg-surface shadow-[inset_0_-1px_0_var(--border-light)] font-semibold">
                  Location
                  <ColumnResizer {...columnHandle('location')} />
                </th>
                <th style={{ width: columnWidths.call_status, minWidth: minimums.call_status }} className="whitespace-nowrap px-4 py-3.5 sticky top-0 z-10 bg-surface shadow-[inset_0_-1px_0_var(--border-light)] font-semibold">
                  Status &amp; Sub Status
                  <ColumnResizer {...columnHandle('call_status')} />
                </th>
                <th style={{ width: columnWidths.health_stars, minWidth: minimums.health_stars }} className="whitespace-nowrap px-4 py-3.5 sticky top-0 z-10 bg-surface shadow-[inset_0_-1px_0_var(--border-light)] font-semibold">
                  6-Dim Health Score
                  <ColumnResizer {...columnHandle('health_stars')} />
                </th>
                <th style={{ width: columnWidths.demand_plan, minWidth: minimums.demand_plan }} className="whitespace-nowrap px-4 py-3.5 sticky top-0 z-10 bg-surface shadow-[inset_0_-1px_0_var(--border-light)] font-semibold">
                  Demand Plan
                  <ColumnResizer {...columnHandle('demand_plan')} />
                </th>
                <th style={{ width: columnWidths.party_suggestions, minWidth: minimums.party_suggestions }} className="whitespace-nowrap px-4 py-3.5 sticky top-0 z-10 bg-surface shadow-[inset_0_-1px_0_var(--border-light)] font-semibold">
                  Party Suggestions
                  <ColumnResizer {...columnHandle('party_suggestions')} />
                </th>
                <th style={{ width: columnWidths.updated_by, minWidth: minimums.updated_by }} className="whitespace-nowrap px-4 py-3.5 sticky top-0 z-10 bg-surface shadow-[inset_0_-1px_0_var(--border-light)] font-semibold">
                  Updated By
                  <ColumnResizer {...columnHandle('updated_by')} />
                </th>
                <th style={{ minWidth: minimums.actions }} className="whitespace-nowrap px-4 py-3.5 text-center sticky top-0 z-10 bg-surface shadow-[inset_0_-1px_0_var(--border-light)] font-semibold">
                  Audit Action
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredQueue.length === 0 ? (
                <tr>
                  <td colSpan="10" className="p-12 text-center text-muted">
                    {syncInfo?.status === 'denied' || syncInfo?.status === 'unavailable'
                      ? (syncInfo.message || 'Unable to load Monthly Health Checks for your current workspace scope.')
                      : 'No channel partners found for the selected month and filter.'}
                  </td>
                </tr>
              ) : (
                paginatedQueue.map(item => {
                  const p = item.party;
                  const a = item.audit;
                  const draft = pendingByPartner.get(item.party_id);
                  const updateTime = item.updatedBy?.at ? new Date(item.updatedBy.at) : null;
                  const hasUpdateTime = updateTime && Number.isFinite(updateTime.getTime());
                  const opStatus = resolvePartnerOperationalStatus(p);
                  const partyTier = p?.party_type || p?.tier || 'Partner';
                  const isDist = partyTier === 'Distributor';
                  const isDealer = partyTier === 'Dealer';
                  const partyCode = p?.distributor_code || p?.dealer_code || p?.sub_dealer_code || p?.party_universal_code || '—';
                  const branchTag = p?.our_company || p?.branch_code || '';
                  const contacts = buildPartyContactEntries(p);
                  const routeInfo = resolveBillingRouteAndHub(p);
                  const callStatus = resolveHealthCallStatus(item);

                  return (
                    <tr key={item.party_id} className="border-0 border-b border-solid border-line hover:bg-raised/50 transition-colors">
                      {/* 1. Party Code & Tier */}
                      <td className="px-4 py-3.5 align-top">
                        <div className={`font-extrabold text-[0.88rem] font-mono tabular-nums ${
                          isDist ? 'text-sky-600 dark:text-sky-400' : isDealer ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
                        }`}>
                          {partyCode}
                        </div>
                        <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                          <span className={`inline-block text-[0.68rem] font-bold px-1.5 py-0.5 rounded ${
                            isDist
                              ? 'bg-sky-500/15 text-sky-600 dark:text-sky-400'
                              : isDealer
                              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                              : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                          }`}>
                            {partyTier}
                          </span>
                          {branchTag && (
                            <span className="inline-block text-[0.66rem] font-extrabold px-1.5 py-0.5 rounded bg-slate-500/12 text-muted border border-solid border-line">
                              {branchTag}
                            </span>
                          )}
                        </div>
                        <div className="mt-1">
                          <span
                            style={{ background: opStatus.bg, color: opStatus.color, borderColor: opStatus.border }}
                            className="inline-flex items-center gap-0.5 text-[0.68rem] font-extrabold px-2 py-0.5 rounded border border-solid"
                            title={`S08 Operational Status: ${opStatus.label}${opStatus.substage ? ' (' + opStatus.substage + ')' : ''}`}
                          >
                            {opStatus.label}
                          </span>
                          {opStatus.substage && (
                            <div className="text-[0.68rem] text-muted mt-0.5">
                              {opStatus.substage}
                            </div>
                          )}
                        </div>
                      </td>

                      {/* 2. Firm Name & Contact Details (CP1 + CP2 + CP3 + Biz) */}
                      <td className="px-4 py-3.5 align-top">
                        <div className="font-bold text-ink text-[0.88rem] mb-1.5">
                          {p?.firm_name || '—'}
                        </div>
                        <div className="flex flex-col gap-1">
                          {contacts.length === 0 ? (
                            <span className="text-[0.75rem] text-muted">No contact details</span>
                          ) : (
                            contacts.map(entry => (
                              <div key={entry.tag} className="text-[0.74rem] text-muted flex items-center gap-1.5 flex-wrap leading-snug tabular-nums">
                                <span
                                  style={{ background: `${entry.color}20`, color: entry.color, borderColor: `${entry.color}40` }}
                                  className="text-[0.64rem] font-extrabold px-1.5 py-0.5 rounded border border-solid shrink-0"
                                >
                                  {entry.tag}
                                </span>
                                <span className="font-semibold text-ink">{entry.name}</span>
                                {entry.phones.map(num => (
                                  <MaskedPhoneDisplay key={`${entry.tag}-${num}`} phone={num} size="sm" />
                                ))}
                                {entry.emails.length > 0 && (
                                  <span className="text-[0.7rem] text-blue-600 dark:text-blue-400 break-words">
                                    {entry.emails.join(', ')}
                                  </span>
                                )}
                              </div>
                            ))
                          )}
                        </div>
                      </td>

                      {/* 3. Billing Route & Hub */}
                      <td className="px-4 py-3.5 align-top text-[0.8rem]">
                        <span
                          style={{ background: routeInfo.bg, color: routeInfo.color, borderColor: routeInfo.border }}
                          className="inline-block text-[0.71rem] font-bold px-2 py-0.5 rounded-[5px] border border-solid"
                        >
                          {routeInfo.label}
                        </span>
                        <div className="font-semibold text-ink mt-1.5 text-[0.78rem] break-words">
                          {routeInfo.primaryHub}
                        </div>
                        {routeInfo.secondaryHub && (
                          <div className="text-[0.7rem] text-muted mt-0.5 break-words">
                            Dist: {routeInfo.secondaryHub}
                          </div>
                        )}
                      </td>

                      {/* 4. Location */}
                      <td className="px-4 py-3.5 align-top text-[0.82rem]">
                        <div className="font-semibold text-ink">{p?.district_name || 'District'}</div>
                        <div className="text-muted">{p?.state_name || 'State'}</div>
                      </td>

                      {/* 5. Status & Sub Status */}
                      <td className="px-4 py-3.5 align-top">
                        <span
                          style={{ background: callStatus.theme.bg, color: callStatus.theme.color, borderColor: callStatus.theme.border }}
                          className="inline-flex items-center gap-1 text-[0.72rem] font-bold px-2 py-0.5 rounded-[5px] border border-solid"
                        >
                          <span>{callStatus.theme.icon}</span>
                          <span>{callStatus.statusLabel}</span>
                        </span>
                        <div className="text-[0.74rem] text-muted mt-1 break-words leading-snug tabular-nums">
                          {callStatus.subStatusLabel}
                        </div>
                        {callStatus.notes && (
                          <div className="text-[0.7rem] text-muted mt-0.5 italic break-words">
                            “{callStatus.notes}”
                          </div>
                        )}
                      </td>

                      {/* 6. 6-Dim Health Score */}
                      <td className="px-4 py-3.5 align-top">
                        {a ? (
                          <div>
                            <div
                              style={{ color: RATING_THEMES[a.rating_overall || 5]?.color || '#fbbf24' }}
                              className="flex items-center gap-0.5 tabular-nums"
                            >
                              {'★'.repeat(a.rating_overall || 5)}
                              <span className="text-line-strong opacity-50">{'☆'.repeat(5 - (a.rating_overall || 5))}</span>
                              <span className="font-extrabold text-ink ml-1.5 text-[0.85rem] tabular-nums">
                                {a.rating_overall || 5}/5
                              </span>
                              {a.is_overall_manual && (
                                <span className="text-[0.65rem] text-muted ml-1" title="Manual Override">
                                  ✏️
                                </span>
                              )}
                            </div>
                            <div className="text-[0.71rem] text-muted mt-1 leading-tight tabular-nums">
                              Ord: {a.rating_order || a.rating_order_delivery || 5}★ • Del: {a.rating_delivery || a.rating_order_delivery || 5}★ • QA: {a.rating_product_quality || 5}★
                              <br />
                              Bill: {a.rating_account_billing || 5}★ • Serv: {a.rating_services || a.rating_sales_support || 5}★ • Sales: {a.rating_sales_person || a.rating_sales_support || 5}★
                            </div>
                          </div>
                        ) : (
                          <span className="text-muted italic text-[0.78rem]">
                            Audit Pending
                          </span>
                        )}
                      </td>

                      {/* 7. Demand Plan */}
                      <td className="px-4 py-3.5 align-top text-[0.8rem] break-words">
                        {a?.next_month_demand_plan ? (
                          <div className="font-semibold text-ink whitespace-pre-wrap">
                            📦 {a.next_month_demand_plan}
                          </div>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>

                      {/* 8. Party Suggestions */}
                      <td className="px-4 py-3.5 align-top text-[0.78rem] break-words">
                        {a?.dealer_suggestions ? (
                          <div className="text-ink whitespace-pre-wrap leading-relaxed">
                            💡 {a.dealer_suggestions}
                          </div>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>

                      {/* 9. Updated By */}
                      <td className="px-4 py-3.5 align-top text-[0.8rem]">
                        {hasUpdateTime ? (
                          <div className="break-words">
                            <strong className="text-ink">{item.updatedBy.name || 'Name unavailable'}</strong>
                            <time dateTime={updateTime.toISOString()} className="block mt-0.5 text-muted text-[0.73rem] tabular-nums">
                              {auditDateTime.format(updateTime)} IST
                            </time>
                          </div>
                        ) : <span className="text-muted">—</span>}
                      </td>

                      {/* 10. Audit Action */}
                      <td className="px-4 py-3.5 text-center align-top">
                        {draft?.status === 'pending' && <span className="text-[0.75rem] text-muted">Pending Sync</span>}
                        {draft?.status === 'blocked' && (
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => {
                              setReviewError('');
                              setSelectedSaveForReview({ scopeKey, partyId: item.party_id, requestId: draft.requestId });
                            }}
                            className="px-3 py-1.5 rounded-md border border-solid border-line bg-canvas hover:bg-raised text-ink text-[0.78rem] font-bold cursor-pointer disabled:opacity-60 transition-colors"
                          >
                            Needs Review
                          </button>
                        )}
                        {!draft && (
                          <button
                            type="button"
                            disabled={saving || item.period !== period}
                            onClick={() => openAuditModal(item)}
                            className={`px-3.5 py-1.5 rounded-md text-[0.78rem] font-bold cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed transition ${
                              a
                                ? 'bg-sky-500/12 hover:bg-sky-500/20 border border-solid border-blue-500/50 text-sky-600 dark:text-sky-400'
                                : 'border-0 bg-[var(--spc-view-action)] hover:opacity-95 text-white'
                            }`}
                          >
                            {a ? 'Review Audit' : 'Conduct Audit'}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
          </MobileTableView>
        </div>

        {/* Standard Table Pagination Footer */}
        <StandardTablePagination
          currentPage={currentPage}
          totalRecords={filteredQueue.length}
          pageSize={pageSize}
          onPageChange={setCurrentPage}
          onPageSizeChange={setPageSize}
        />
      </div>

      {reviewDraft && (
        <div className={`${styles.backdrop} crm-saas-modal-backdrop z-[9999]`}>
          <div
            className={`crm-saas-modal ${styles.dialog} w-full max-w-[640px] max-h-[90vh] overflow-y-auto p-5 text-ink`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="monthly-save-review-title"
            onKeyDown={event => { if (event.key === 'Escape' && !saving) setSelectedSaveForReview(null); }}
          >
            <div className="flex justify-between items-center gap-3">
              <div>
                <h3 id="monthly-save-review-title" className="m-0 text-base font-extrabold text-ink">Review pending save</h3>
                <div className="mt-1 text-[0.8rem] text-muted tabular-nums">{reviewItem.party?.firm_name} · {period}</div>
              </div>
              <button
                type="button"
                aria-label="Close pending save review"
                disabled={saving}
                onClick={() => setSelectedSaveForReview(null)}
                className="border-0 bg-transparent text-muted hover:text-ink cursor-pointer p-2 rounded-lg hover:bg-raised transition-colors"
              >
                ✕
              </button>
            </div>
            {reviewDraft.error && <p className="mt-2 mb-0 text-[0.8rem] text-muted">{reviewDraft.error}</p>}
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-2.5 mt-3">
              <MonthlySavePreview title="Saved on server" operation={reviewItem.audit ? 'audit' : 'outcome'} data={reviewItem.audit || reviewItem.pendingOutcome} />
              <MonthlySavePreview title="Pending draft" operation={reviewDraft.operation} data={reviewDraft.payload} />
            </div>
            {reviewError && <p role="alert" className="mt-2 mb-0 text-[0.8rem] text-red-600 dark:text-red-400">{reviewError}</p>}
            <div className="flex justify-end gap-2.5 flex-wrap mt-4">
              <button
                type="button"
                disabled={saving}
                onClick={keepSavedRecord}
                className="px-3.5 py-2 rounded-md border border-solid border-line bg-canvas hover:bg-raised text-ink text-[0.82rem] font-semibold cursor-pointer disabled:opacity-60 transition-colors"
              >
                Keep saved
              </button>
              {(!reviewItem.audit || reviewDraft.operation === 'audit') && (
                <button
                  type="button"
                  disabled={saving || refreshing || syncInfo?.status !== 'synced'}
                  onClick={() => {
                    setSelectedSaveForReview(null);
                    openAuditModal(reviewItem, reviewDraft);
                  }}
                  className="px-3.5 py-2 rounded-md border-0 bg-accent hover:opacity-95 text-white text-[0.82rem] font-bold cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed transition"
                >
                  Apply draft
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Audit Modal */}
      {auditInScope && (
        <div className={`${styles.backdrop} crm-saas-modal-backdrop z-[9999]`}>
          <div
            className={`crm-saas-modal ${styles.dialog} w-full max-w-[680px] max-h-[92vh] flex flex-col overflow-hidden`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="monthly-audit-title"
          >
            <div className="px-6 py-5 border-0 border-b border-solid border-line flex justify-between items-center bg-gradient-to-br from-blue-600/10 to-transparent">
              <div>
                <h3 id="monthly-audit-title" className="m-0 text-[1.15rem] font-extrabold text-ink tabular-nums">
                  Monthly Partner Health Audit ({period})
                </h3>
                <div className="text-[0.78rem] text-muted mt-0.5 tabular-nums">
                  {selectedPartyForAudit.party?.firm_name} ({selectedPartyForAudit.party?.party_universal_code})
                </div>
              </div>
              <button
                type="button"
                aria-label="Close monthly audit"
                disabled={saving}
                onClick={() => setSelectedPartyForAudit(null)}
                className="bg-transparent border-0 text-muted hover:text-ink cursor-pointer text-[1.2rem] p-1 rounded-lg hover:bg-raised transition-colors"
              >
                ✕
              </button>
            </div>

            {selectedPartyForAudit.draft && (
              <p className="mt-3 mb-0 mx-6 text-[0.82rem] text-muted">
                You are reviewing a pending save. Saving again will submit these values against the latest verified record.
              </p>
            )}
            {!showRatings && (
              <form onSubmit={handleSaveOutcome} className="px-6 py-5 overflow-y-auto text-[0.84rem]">
                {selectedPartyForAudit.pendingOutcome?.notes && (
                  <div className="mb-3.5 text-muted">
                    <strong className="text-ink">Previous call note</strong>
                    <div className="break-words whitespace-pre-wrap">{selectedPartyForAudit.pendingOutcome.notes}</div>
                  </div>
                )}
                <fieldset disabled={saving} className="border-0 p-0 m-0 min-w-0">
                  <legend className="font-bold text-ink mb-2">Call Outcome</legend>
                  <div className="grid grid-cols-[repeat(auto-fit,minmax(125px,1fr))] gap-2">
                    {Object.entries(CALL_OUTCOMES).map(([value, label]) => {
                      const active = outcomeForm.outcome === value;
                      return (
                        <button
                          key={value}
                          type="button"
                          aria-pressed={active}
                          onClick={() => {
                            setOutcomeForm(current => current.outcome === value ? current : { ...current, outcome: value, sub_status: '' });
                            setOutcomeError('');
                          }}
                          className={`block w-full p-2 min-h-[2.7rem] rounded-md border border-solid font-bold cursor-pointer text-[inherit] transition ${
                            active
                              ? 'border-accent bg-blue-600/12 text-ink'
                              : 'border-line bg-canvas hover:bg-raised text-ink'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>

                  {subStatusOptions && (
                    <label className="block mt-4 text-ink">
                      Sub-status *
                      <select
                        required
                        value={outcomeForm.sub_status}
                        className={OUTCOME_FIELD_CLASS}
                        onChange={e => {
                          setOutcomeForm({ ...outcomeForm, sub_status: e.target.value });
                          setOutcomeError('');
                        }}
                      >
                        <option value="">Select a sub-status</option>
                        {Object.entries(subStatusOptions).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                      </select>
                    </label>
                  )}

                  {isCallback && (
                    <div className="grid grid-cols-[repeat(auto-fit,minmax(175px,1fr))] gap-3 mt-4">
                      <label className="text-ink">
                        Callback Date (IST)
                        <input
                          type="date"
                          required
                          min={getISTDateString()}
                          value={outcomeForm.callback_date}
                          onChange={e => setOutcomeForm({ ...outcomeForm, callback_date: e.target.value })}
                          className={`${OUTCOME_FIELD_CLASS} tabular-nums`}
                        />
                      </label>
                      <label className="text-ink">
                        Target Time Slot (IST)
                        <select
                          required
                          value={outcomeForm.callback_time_slot}
                          onChange={e => setOutcomeForm({ ...outcomeForm, callback_time_slot: e.target.value })}
                          className={OUTCOME_FIELD_CLASS}
                        >
                          <option value="">Select a time slot</option>
                          {Object.entries(CALLBACK_SLOTS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                        </select>
                      </label>
                    </div>
                  )}
                  {outcomeForm.outcome && (
                    <label className="block mt-4 text-ink">
                      Notes (optional)
                      <textarea
                        rows={2}
                        maxLength={2000}
                        value={outcomeForm.notes}
                        onChange={e => setOutcomeForm({ ...outcomeForm, notes: e.target.value })}
                        className={`${OUTCOME_FIELD_CLASS} resize-y`}
                      />
                    </label>
                  )}
                </fieldset>

                {outcomeError && <p role="alert" className="mt-3 mb-0 text-red-600 dark:text-red-400">{outcomeError}</p>}

                <div className="flex justify-end gap-3 mt-5">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => setSelectedPartyForAudit(null)}
                    className="px-5 py-2.5 bg-canvas hover:bg-raised border border-solid border-line rounded-md text-ink font-semibold cursor-pointer transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={!outcomeForm.outcome || saving}
                    className="px-5 py-2.5 border-0 rounded-lg font-bold bg-blue-600 hover:bg-blue-500 text-white cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed transition-colors"
                  >
                    {saving ? 'Saving...' : 'Save Outcome'}
                  </button>
                </div>
              </form>
            )}

            {showRatings && <form onSubmit={handleSaveAudit} className="px-6 py-5 overflow-y-auto">
              {!selectedPartyForAudit.audit && (
                <div className="flex justify-between items-center gap-2 mb-3.5 text-[0.84rem]">
                  <strong className="text-ink">{CALL_OUTCOMES.FEEDBACKED}</strong>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => setOutcomeForm(EMPTY_OUTCOME)}
                    className="px-3 py-1.5 bg-canvas hover:bg-raised border border-solid border-line rounded-md text-ink text-[0.8rem] font-semibold cursor-pointer transition-colors"
                  >
                    Change outcome
                  </button>
                </div>
              )}
              {/* 6-Dimension Interactive Star Ratings Grid */}
              <div className="grid grid-cols-[repeat(auto-fit,minmax(280px,1fr))] gap-3 mb-4">
                <StarRatingInput
                  icon={Package}
                  label="1. Order Related Rating"
                  value={auditForm.rating_order}
                  onChange={val => handleRatingChange('rating_order', val)}
                />
                <StarRatingInput
                  icon={Truck}
                  label="2. Delivery Related Rating"
                  value={auditForm.rating_delivery}
                  onChange={val => handleRatingChange('rating_delivery', val)}
                />
                <StarRatingInput
                  icon={Wrench}
                  label="3. Product Quality Rating"
                  value={auditForm.rating_product_quality}
                  onChange={val => handleRatingChange('rating_product_quality', val)}
                />
                <StarRatingInput
                  icon={Receipt}
                  label="4. Billing Related Rating"
                  value={auditForm.rating_account_billing}
                  onChange={val => handleRatingChange('rating_account_billing', val)}
                />
                <StarRatingInput
                  icon={Headphones}
                  label="5. Services Related Rating"
                  value={auditForm.rating_services}
                  onChange={val => handleRatingChange('rating_services', val)}
                />
                <StarRatingInput
                  icon={UserCheck}
                  label="6. Sales Person Rating"
                  value={auditForm.rating_sales_person}
                  onChange={val => handleRatingChange('rating_sales_person', val)}
                />
              </div>

              {/* Overall Relationship Rating Card (Auto-Calculated + Manual Selection) */}
              {(() => {
                const overallTheme = RATING_THEMES[auditForm.rating_overall] || {
                  color: '#94a3b8',
                  bg: 'rgba(148, 163, 184, 0.1)',
                  border: 'var(--border-light)'
                };

                return (
                  <div
                    style={auditForm.rating_overall > 0 ? {
                      background: `linear-gradient(135deg, ${overallTheme.bg} 0%, var(--bg-primary) 100%)`,
                      borderColor: overallTheme.border
                    } : undefined}
                    className={`rounded-xl px-4 py-3.5 mb-5 border-[1.5px] border-solid transition-all ${
                      auditForm.rating_overall > 0 ? '' : 'bg-canvas border-accent'
                    }`}
                  >
                    <div className="flex justify-between items-center mb-2 flex-wrap gap-1.5">
                      <div className="flex items-center gap-1.5">
                        <Star size={18} fill={auditForm.rating_overall > 0 ? overallTheme.color : 'none'} stroke={auditForm.rating_overall > 0 ? overallTheme.color : 'var(--text-secondary)'} />
                        <span className="text-[0.88rem] font-extrabold text-ink">
                          Overall Relationship Rating
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        {auditForm.is_overall_manual ? (
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span
                              style={{ color: overallTheme.color, background: overallTheme.bg, borderColor: overallTheme.border }}
                              className="text-[0.72rem] font-bold border border-solid px-2 py-0.5 rounded tabular-nums"
                            >
                              ✏️ Manual Override ({auditForm.rating_overall}★)
                            </span>
                            <button
                              type="button"
                              onClick={handleResetOverallToAuto}
                              className="bg-sky-500/15 hover:bg-sky-500/25 border border-solid border-sky-400 text-sky-600 dark:text-sky-400 rounded px-2 py-0.5 text-[0.72rem] font-bold cursor-pointer flex items-center gap-1 tabular-nums transition-colors"
                              title="Reset to average of selected ratings"
                            >
                              <RotateCcw size={11} /> Reset to Auto ({exactAvg}★)
                            </button>
                          </div>
                        ) : ratedCount === 0 ? (
                          <span className="text-[0.72rem] font-bold text-amber-600 dark:text-amber-400 bg-amber-500/12 border border-solid border-amber-500/30 px-2 py-0.5 rounded tabular-nums">
                            ⏳ Pending Selection (0/6 Rated)
                          </span>
                        ) : ratedCount < 6 ? (
                          <span className="text-[0.72rem] font-bold text-sky-600 dark:text-sky-400 bg-sky-500/15 px-2 py-0.5 rounded flex items-center gap-1 tabular-nums">
                            <Sparkles size={11} /> Live Avg: {exactAvg}★ ({ratedCount}/6 Rated)
                          </span>
                        ) : (
                          <span
                            style={{ color: overallTheme.color, background: overallTheme.bg, borderColor: overallTheme.border }}
                            className="text-[0.72rem] font-bold border border-solid px-2 py-0.5 rounded flex items-center gap-1 tabular-nums"
                          >
                            <Sparkles size={11} /> Auto-Calculated (Avg: {exactAvg}★ - 6/6 Complete)
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div className="flex items-center gap-1.5">
                        {[1, 2, 3, 4, 5].map(star => {
                          const isFilled = auditForm.rating_overall > 0 && star <= auditForm.rating_overall;
                          return (
                            <button
                              key={star}
                              type="button"
                              onClick={() => handleOverallChange(star)}
                              style={isFilled ? { color: overallTheme.color } : undefined}
                              className={`bg-transparent border-0 p-1 cursor-pointer flex items-center justify-center transition-transform ${
                                auditForm.rating_overall === star ? 'scale-120' : 'scale-100'
                              } ${isFilled ? '' : 'text-line-strong'}`}
                              title={`Click to set Overall Rating to ${star} Star manually`}
                            >
                              <Star
                                size={28}
                                fill={isFilled ? overallTheme.color : 'none'}
                                stroke={isFilled ? overallTheme.color : 'currentColor'}
                                strokeWidth={isFilled ? 1 : 1.5}
                              />
                            </button>
                          );
                        })}
                      </div>

                      <div
                        style={auditForm.rating_overall > 0 ? { color: overallTheme.color } : undefined}
                        className={`text-[0.82rem] font-extrabold tabular-nums ${auditForm.rating_overall > 0 ? '' : 'text-muted'}`}
                      >
                        {auditForm.rating_overall === 0 ? (
                          <span className="italic text-muted font-normal">Select all ratings above</span>
                        ) : (
                          <>
                            {auditForm.rating_overall} / 5 Stars
                            {auditForm.rating_overall === 5 && ' — Healthy & Thriving'}
                            {auditForm.rating_overall === 4 && ' — Good Partner'}
                            {auditForm.rating_overall === 3 && ' — Neutral / Steady'}
                            {auditForm.rating_overall === 2 && ' — Strained / At Risk'}
                            {auditForm.rating_overall === 1 && ' — Critical Dormant Risk'}
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Demand Forecasting Input */}
              <div className="mb-4">
                <label className="block text-[0.82rem] font-bold text-muted mb-1.5">
                  📦 Next Month Projected Demand Plan *
                </label>
                <input
                  type="text"
                  required
                  value={auditForm.next_month_demand_plan}
                  onChange={e => setAuditForm({ ...auditForm, next_month_demand_plan: e.target.value })}
                  placeholder="e.g. Planning 5 Rotavator (Super) & 2 MB Ploughs in 1st week"
                  className="w-full px-3 py-2.5 bg-canvas border border-solid border-line rounded-lg text-ink text-[0.88rem] outline-none focus:border-accent transition"
                />
              </div>

              {/* Suggestions */}
              <div className="mb-5">
                <label htmlFor="monthly-audit-party-suggestions" className="block text-[0.82rem] font-bold text-muted mb-1.5">
                  💡 Party Suggestions Feedback
                </label>
                <textarea
                  id="monthly-audit-party-suggestions"
                  rows="2"
                  value={auditForm.dealer_suggestions}
                  onChange={e => setAuditForm({ ...auditForm, dealer_suggestions: e.target.value })}
                  placeholder="Suggestions on packaging, branding, spare parts availability..."
                  className="w-full px-3 py-2.5 bg-canvas border border-solid border-line rounded-lg text-ink text-[0.88rem] outline-none focus:border-accent transition resize-y"
                />
              </div>

              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setSelectedPartyForAudit(null)}
                  className="px-5 py-2.5 bg-transparent hover:bg-raised border border-solid border-line text-muted hover:text-ink rounded-lg cursor-pointer text-[0.84rem] font-semibold transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-6 py-2.5 bg-gradient-to-br from-blue-600 to-blue-700 hover:from-blue-500 hover:to-blue-600 border-0 text-white font-bold rounded-lg text-[0.84rem] cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 transition"
                >
                  {saving ? 'Saving...' : 'Record Health Audit'}
                </button>
              </div>
            </form>}
          </div>
        </div>
      )}
    </div>
  );
}
