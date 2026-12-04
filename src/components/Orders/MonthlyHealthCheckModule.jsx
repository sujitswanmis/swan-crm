'use client';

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

const FILTER_SELECT_STYLE = {
  padding: '0.5rem 0.75rem',
  background: 'var(--bg-primary)',
  border: '1px solid var(--border-light)',
  borderRadius: '8px',
  color: 'var(--text-primary)',
  fontSize: '0.82rem',
};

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
    <section style={{ padding: '0.85rem', border: '1px solid var(--border-light)', borderRadius: '8px', minWidth: 0, overflowWrap: 'anywhere' }}>
      <h4 style={{ margin: '0 0 0.5rem' }}>{title}</h4>
      {data ? <dl style={{ margin: 0, display: 'grid', gap: '0.45rem', fontSize: '0.8rem' }}>
        {fields.map(([label, value]) => (
          <div key={label}>
            <dt style={{ color: 'var(--text-secondary)' }}>{label}</dt>
            <dd style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{value || '—'}</dd>
          </div>
        ))}
      </dl> : <p style={{ margin: 0, fontSize: '0.8rem' }}>No saved record</p>}
    </section>
  );
}

function sendMonthlyHealthSave(entry) {
  const save = entry.operation === 'audit' ? saveMonthlyHealthCheckAudit : saveMonthlyHealthCheckOutcome;
  const sync = entry.requestId ? { actorId: entry.viewerId, requestId: entry.requestId, revision: entry.revision } : null;
  return save(entry.payload, entry.tenantId, entry.branchFilter, sync);
}

const outcomeFieldStyle = {
  display: 'block', width: '100%', marginTop: '0.35rem', padding: '0.55rem',
  color: 'var(--text-primary)', background: 'var(--bg-primary)',
  border: '1px solid var(--border-light)', borderRadius: '6px', font: 'inherit',
};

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
    <div style={{
      background: 'var(--bg-primary)',
      border: value === 0 ? '1.5px dashed rgba(245,158,11,0.35)' : `1px solid ${theme.border}`,
      borderRadius: '10px',
      padding: '0.7rem 0.85rem',
      display: 'flex',
      flexDirection: 'column',
      gap: '0.35rem',
      transition: 'border-color 0.2s ease, background 0.2s ease'
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
          {Icon && <Icon size={15} style={{ color: value > 0 ? theme.color : 'var(--text-secondary)' }} />}
          <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-primary)' }}>
            {label}
          </span>
        </div>
        {activeValue === 0 ? (
          <span style={{
            fontSize: '0.7rem',
            fontWeight: 700,
            color: '#f59e0b',
            background: 'rgba(245,158,11,0.12)',
            border: '1px solid rgba(245,158,11,0.3)',
            padding: '0.15rem 0.45rem',
            borderRadius: '5px'
          }}>
            ⏳ Not Rated
          </span>
        ) : (
          <span style={{
            fontSize: '0.72rem',
            fontWeight: 700,
            color: theme.color,
            background: theme.bg,
            border: `1px solid ${theme.border}`,
            padding: '0.15rem 0.45rem',
            borderRadius: '5px',
            transition: 'all 0.2s ease'
          }}>
            {theme.tag}
          </span>
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.4rem', marginTop: '0.15rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
          {[1, 2, 3, 4, 5].map(star => {
            const isFilled = value > 0 && star <= value;
            return (
              <button
                key={star}
                type="button"
                disabled={disabled}
                onClick={() => onChange(star)}
                style={{
                  background: 'none',
                  border: 'none',
                  padding: '2px',
                  cursor: disabled ? 'default' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  transform: value === star ? 'scale(1.2)' : 'scale(1)',
                  transition: 'transform 0.15s ease, color 0.15s ease',
                  color: isFilled ? theme.color : 'var(--border-light, #475569)'
                }}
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
        <div style={{
          fontSize: '0.7rem',
          color: activeValue === 0 ? '#94a3b8' : theme.color,
          fontWeight: activeValue === 0 ? 400 : 600,
          fontStyle: activeValue === 0 ? 'italic' : 'normal',
          transition: 'color 0.2s ease'
        }}>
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
  const [pageSize, setPageSize] = useState(25);
  const [isExporting, setIsExporting] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);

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
  const { columnWidths, handleResizeStart, resetColWidth, isResizing } = useTableColumnResize('monthly_health_table_widths_v2', defaultCols);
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
  const headerActions = (
    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', alignItems: 'center', gap: '0.45rem 0.75rem' }}>
      {hasSyncStatus && (
        <div role="status" style={{ minWidth: 0, color: 'var(--text-secondary)', fontSize: '0.75rem', textAlign: 'end', overflowWrap: 'anywhere' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: '0.25rem 0.65rem' }}>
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
      )}
      <button
        type="button"
        onClick={() => void loadData()}
        disabled={loading}
        style={{
          display: 'flex', alignItems: 'center', gap: '0.45rem', flexShrink: 0,
          padding: '0.55rem 1rem', borderRadius: '8px', border: '1px solid var(--border-light)',
          background: 'var(--bg-surface)', color: 'var(--text-primary)', fontWeight: 600, fontSize: '0.84rem',
          cursor: loading ? 'not-allowed' : 'pointer',
        }}
      >
        <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
        {loading ? 'Refreshing...' : 'Refresh'}
      </button>
    </div>
  );

  return (
    <div>
      {headerTarget && createPortal(headerActions, headerTarget)}
      {headerTarget === undefined && headerActions}

      {/* KPI Ribbon */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
        gap: '0.75rem',
        marginBottom: '1rem'
      }}>
        <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-light)', borderRadius: '10px', padding: '0.85rem 1rem', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <div style={{ width: '40px', height: '40px', borderRadius: '8px', background: 'rgba(56,189,248,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#38bdf8' }}>
            <Calendar size={20} />
          </div>
          <div>
            <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', fontWeight: 600, textTransform: 'uppercase' }}>Audits Recorded</div>
            <div style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--text-primary)' }}>{kpis.audited} / {kpis.total}</div>
          </div>
        </div>

        <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-light)', borderRadius: '10px', padding: '0.85rem 1rem', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <div style={{ width: '40px', height: '40px', borderRadius: '8px', background: 'rgba(245,158,11,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#f59e0b' }}>
            <TrendingUp size={20} />
          </div>
          <div>
            <div style={{ fontSize: '0.72rem', color: '#f59e0b', fontWeight: 600, textTransform: 'uppercase' }}>Follow-ups Logged</div>
            <div style={{ fontSize: '1.35rem', fontWeight: 800, color: '#f59e0b' }}>{kpis.callbacks}</div>
          </div>
        </div>

        <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-light)', borderRadius: '10px', padding: '0.85rem 1rem', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <div style={{ width: '40px', height: '40px', borderRadius: '8px', background: 'rgba(148,163,184,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#94a3b8' }}>
            <AlertTriangle size={20} />
          </div>
          <div>
            <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', fontWeight: 600, textTransform: 'uppercase' }}>Audit Pending</div>
            <div style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--text-primary)' }}>{kpis.pending}</div>
          </div>
        </div>
      </div>

      {/* Filter and Period Selection Bar */}
      <div style={{
        background: 'var(--bg-surface)',
        padding: '0.85rem 1rem',
        borderRadius: '10px',
        marginBottom: '1rem',
        border: '1px solid var(--border-light)',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '0.75rem'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flex: '1 1 300px', maxWidth: '460px' }}>
          <div style={{ position: 'relative', width: '100%' }}>
            <Search size={15} style={{ position: 'absolute', left: '10px', top: '10px', color: 'var(--text-secondary)' }} />
            <input
              type="text"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              placeholder="Search Partner Code, Firm, CP1/2/3, Hub, District..."
              style={{
                width: '100%',
                padding: '0.5rem 0.65rem 0.5rem 2.2rem',
                background: 'var(--bg-primary)',
                border: '1px solid var(--border-light)',
                borderRadius: '8px',
                color: 'var(--text-primary)',
                fontSize: '0.84rem'
              }}
            />
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
          {/* Period Selector */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <label style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', fontWeight: 600 }}>Period:</label>
            <input
              type="month"
              value={period}
              onChange={e => setPeriod(e.target.value)}
              style={{
                padding: '0.45rem 0.65rem',
                background: 'var(--bg-primary)',
                border: '1px solid var(--border-light)',
                borderRadius: '8px',
                color: 'var(--text-primary)',
                fontSize: '0.82rem',
                fontWeight: 600
              }}
            />
          </div>

          <select
            value={riskFilter}
            onChange={e => setRiskFilter(e.target.value)}
            style={FILTER_SELECT_STYLE}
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
            value={tierFilter}
            onChange={e => setTierFilter(e.target.value)}
            style={FILTER_SELECT_STYLE}
            title="Filter by Channel Tier"
          >
            <option value="ALL">All Channel Tiers</option>
            {availableTiers.map(tier => (
              <option key={tier} value={tier}>{tier}</option>
            ))}
          </select>

          <select
            value={stateFilter}
            onChange={e => handleStateFilterChange(e.target.value)}
            style={FILTER_SELECT_STYLE}
            title="Filter by State"
          >
            <option value="ALL">All States ({availableStates.length})</option>
            {availableStates.map(st => (
              <option key={st} value={st}>{st}</option>
            ))}
          </select>

          <select
            value={stateFilter === 'ALL' ? 'ALL' : districtFilter}
            onChange={e => setDistrictFilter(e.target.value)}
            disabled={stateFilter === 'ALL'}
            style={{
              ...FILTER_SELECT_STYLE,
              color: stateFilter === 'ALL' ? 'var(--text-secondary)' : 'var(--text-primary)',
              opacity: stateFilter === 'ALL' ? 0.65 : 1,
              cursor: stateFilter === 'ALL' ? 'not-allowed' : 'pointer',
            }}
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
            value={billingRouteFilter}
            onChange={e => handleBillingRouteFilterChange(e.target.value)}
            style={FILTER_SELECT_STYLE}
            title="Filter by Billing Route"
          >
            <option value="ALL">All Billing Routes</option>
            <option value="DIRECT_COMPANY_BILLING">Direct Company</option>
            <option value="DISTRIBUTOR_BILLED">Distributor Billed</option>
            <option value="DEALER_BILLED">Dealer Billed</option>
          </select>

          <select
            value={hubFilter}
            onChange={e => setHubFilter(e.target.value)}
            style={{ ...FILTER_SELECT_STYLE, maxWidth: '210px' }}
            title="Filter by Billing Hub"
          >
            <option value="ALL">All Hubs ({availableHubs.length})</option>
            {availableHubs.map(hub => (
              <option key={hub} value={hub}>{hub}</option>
            ))}
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearAllFilters}
              style={{
                padding: '0.45rem 0.7rem',
                background: 'rgba(239, 68, 68, 0.08)',
                border: '1px solid rgba(239, 68, 68, 0.3)',
                borderRadius: '8px',
                color: '#ef4444',
                display: 'flex',
                alignItems: 'center',
                gap: '0.35rem',
                cursor: 'pointer',
                fontSize: '0.8rem',
                fontWeight: 600
              }}
              title="Clear all active filters"
            >
              <RotateCcw size={12} />
              Clear
            </button>
          )}

          {/* Export Dropdown Menu */}
          <div style={{ position: 'relative' }} onClick={e => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setShowExportMenu(prev => !prev)}
              disabled={isExporting || filteredQueue.length === 0}
              style={{
                padding: '0.5rem 0.85rem',
                background: 'linear-gradient(135deg, rgba(16,185,129,0.15) 0%, rgba(5,150,105,0.2) 100%)',
                border: '1px solid rgba(16,185,129,0.4)',
                borderRadius: '8px',
                color: '#10b981',
                display: 'flex',
                alignItems: 'center',
                gap: '0.45rem',
                cursor: (isExporting || filteredQueue.length === 0) ? 'not-allowed' : 'pointer',
                fontSize: '0.82rem',
                fontWeight: 700
              }}
              title="Export partner health checks to Excel or CSV"
            >
              <Download size={13} />
              {isExporting ? 'Exporting...' : 'Export'}
              <ChevronDown size={12} />
            </button>

            {showExportMenu && (
              <div
                style={{
                  position: 'absolute',
                  right: 0,
                  top: 'calc(100% + 5px)',
                  zIndex: 50,
                  background: 'var(--bg-surface)',
                  border: '1px solid var(--border-light)',
                  borderRadius: '8px',
                  boxShadow: '0 8px 24px rgba(0,0,0,0.35)',
                  padding: '0.35rem',
                  minWidth: '160px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.2rem'
                }}
              >
                <button
                  type="button"
                  onClick={exportToExcel}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    padding: '0.5rem 0.75rem',
                    background: 'none',
                    border: 'none',
                    color: 'var(--text-primary)',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    borderRadius: '6px',
                    textAlign: 'left',
                    width: '100%'
                  }}
                  onMouseEnter={e => e.currentTarget.style.background = 'rgba(16,185,129,0.12)'}
                  onMouseLeave={e => e.currentTarget.style.background = 'none'}
                >
                  <FileSpreadsheet size={15} style={{ color: '#10b981' }} />
                  <span>Excel (.xlsx)</span>
                </button>

                <button
                  type="button"
                  onClick={exportToCSV}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    padding: '0.5rem 0.75rem',
                    background: 'none',
                    border: 'none',
                    color: 'var(--text-primary)',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    borderRadius: '6px',
                    textAlign: 'left',
                    width: '100%'
                  }}
                  onMouseEnter={e => e.currentTarget.style.background = 'rgba(56,189,248,0.12)'}
                  onMouseLeave={e => e.currentTarget.style.background = 'none'}
                >
                  <FileText size={15} style={{ color: '#38bdf8' }} />
                  <span>CSV (.csv)</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Table with Resizable Columns and Sticky Header */}
      <div style={{
        background: 'var(--bg-surface)',
        borderRadius: '12px',
        border: '1px solid var(--border-light)',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column'
      }}>
        <div style={{ overflow: 'auto', maxHeight: 'calc(100vh - 310px)', minHeight: '380px', width: '100%' }}>
          <table style={{ width: '100%', minWidth: `${tableMinWidth}px`, tableLayout: 'fixed', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.84rem' }}>
            <thead style={{ position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-surface)' }}>
              <tr style={{ background: 'var(--bg-surface)', borderBottom: '1px solid var(--border-light)', color: 'var(--text-secondary)' }}>
                <th style={{ width: `${columnWidths.partner_tier}px`, whiteSpace: 'nowrap', padding: '0.85rem 1rem', position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-surface)', boxShadow: 'inset 0 -1px 0 var(--border-light)' }}>
                  Party Code &amp; Tier
                  <ColumnResizer {...columnHandle('partner_tier')} />
                </th>
                <th style={{ width: `${columnWidths.firm_contacts}px`, whiteSpace: 'nowrap', padding: '0.85rem 1rem', position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-surface)', boxShadow: 'inset 0 -1px 0 var(--border-light)' }}>
                  Firm Name &amp; Contact Details
                  <ColumnResizer {...columnHandle('firm_contacts')} />
                </th>
                <th style={{ width: `${columnWidths.billing_hub}px`, whiteSpace: 'nowrap', padding: '0.85rem 1rem', position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-surface)', boxShadow: 'inset 0 -1px 0 var(--border-light)' }}>
                  Billing Route &amp; Hub
                  <ColumnResizer {...columnHandle('billing_hub')} />
                </th>
                <th style={{ width: `${columnWidths.location}px`, whiteSpace: 'nowrap', padding: '0.85rem 1rem', position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-surface)', boxShadow: 'inset 0 -1px 0 var(--border-light)' }}>
                  Location
                  <ColumnResizer {...columnHandle('location')} />
                </th>
                <th style={{ width: `${columnWidths.call_status}px`, whiteSpace: 'nowrap', padding: '0.85rem 1rem', position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-surface)', boxShadow: 'inset 0 -1px 0 var(--border-light)' }}>
                  Status &amp; Sub Status
                  <ColumnResizer {...columnHandle('call_status')} />
                </th>
                <th style={{ width: `${columnWidths.health_stars}px`, whiteSpace: 'nowrap', padding: '0.85rem 1rem', position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-surface)', boxShadow: 'inset 0 -1px 0 var(--border-light)' }}>
                  6-Dim Health Score
                  <ColumnResizer {...columnHandle('health_stars')} />
                </th>
                <th style={{ width: `${columnWidths.demand_plan}px`, whiteSpace: 'nowrap', padding: '0.85rem 1rem', position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-surface)', boxShadow: 'inset 0 -1px 0 var(--border-light)' }}>
                  Demand Plan
                  <ColumnResizer {...columnHandle('demand_plan')} />
                </th>
                <th style={{ width: `${columnWidths.party_suggestions}px`, whiteSpace: 'nowrap', padding: '0.85rem 1rem', position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-surface)', boxShadow: 'inset 0 -1px 0 var(--border-light)' }}>
                  Party Suggestions
                  <ColumnResizer {...columnHandle('party_suggestions')} />
                </th>
                <th style={{ width: `${columnWidths.updated_by}px`, whiteSpace: 'nowrap', padding: '0.85rem 1rem', position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-surface)', boxShadow: 'inset 0 -1px 0 var(--border-light)' }}>
                  Updated By
                  <ColumnResizer {...columnHandle('updated_by')} />
                </th>
                <th style={{ width: `${columnWidths.actions}px`, whiteSpace: 'nowrap', padding: '0.85rem 1rem', textAlign: 'center', position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-surface)', boxShadow: 'inset 0 -1px 0 var(--border-light)' }}>
                  Audit Action
                  <ColumnResizer {...columnHandle('actions')} />
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredQueue.length === 0 ? (
                <tr>
                  <td colSpan="10" style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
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
                    <tr key={item.party_id} style={{ borderBottom: '1px solid var(--border-light)' }}>
                      {/* 1. Party Code & Tier */}
                      <td style={{ padding: '0.85rem 1rem', verticalAlign: 'top' }}>
                        <div style={{ fontWeight: 800, color: isDist ? '#38bdf8' : isDealer ? '#34d399' : '#fbbf24', fontSize: '0.88rem', fontFamily: 'monospace' }}>
                          {partyCode}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', marginTop: '0.3rem', flexWrap: 'wrap' }}>
                          <span style={{
                            display: 'inline-block',
                            fontSize: '0.68rem',
                            fontWeight: 700,
                            padding: '0.1rem 0.4rem',
                            borderRadius: '4px',
                            background: isDist ? 'rgba(56,189,248,0.2)' : isDealer ? 'rgba(16,185,129,0.2)' : 'rgba(245,158,11,0.2)',
                            color: isDist ? '#38bdf8' : isDealer ? '#34d399' : '#fbbf24'
                          }}>
                            {partyTier}
                          </span>
                          {branchTag && (
                            <span style={{
                              display: 'inline-block',
                              fontSize: '0.66rem',
                              fontWeight: 800,
                              padding: '0.1rem 0.38rem',
                              borderRadius: '4px',
                              background: 'rgba(148,163,184,0.14)',
                              color: 'var(--text-secondary)',
                              border: '1px solid var(--border-light)'
                            }}>
                              {branchTag}
                            </span>
                          )}
                        </div>
                        <div style={{ marginTop: '0.3rem' }}>
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.2rem',
                              fontSize: '0.68rem',
                              fontWeight: 800,
                              padding: '0.12rem 0.45rem',
                              borderRadius: '4px',
                              background: opStatus.bg,
                              color: opStatus.color,
                              border: `1px solid ${opStatus.border}`
                            }}
                            title={`S08 Operational Status: ${opStatus.label}${opStatus.substage ? ' (' + opStatus.substage + ')' : ''}`}
                          >
                            {opStatus.label}
                          </span>
                          {opStatus.substage && (
                            <div style={{ fontSize: '0.68rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>
                              {opStatus.substage}
                            </div>
                          )}
                        </div>
                      </td>

                      {/* 2. Firm Name & Contact Details (CP1 + CP2 + CP3 + Biz) */}
                      <td style={{ padding: '0.85rem 1rem', verticalAlign: 'top' }}>
                        <div style={{ fontWeight: 700, color: 'var(--text-primary)', fontSize: '0.88rem', marginBottom: '0.35rem' }}>
                          {p?.firm_name || '—'}
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.28rem' }}>
                          {contacts.length === 0 ? (
                            <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>No contact details</span>
                          ) : (
                            contacts.map(entry => (
                              <div key={entry.tag} style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap', lineHeight: 1.35 }}>
                                <span style={{
                                  fontSize: '0.64rem',
                                  fontWeight: 800,
                                  padding: '0.06rem 0.34rem',
                                  borderRadius: '4px',
                                  background: `${entry.color}20`,
                                  color: entry.color,
                                  border: `1px solid ${entry.color}40`,
                                  flexShrink: 0
                                }}>
                                  {entry.tag}
                                </span>
                                <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{entry.name}</span>
                                {entry.phones.map(num => (
                                  <MaskedPhoneDisplay key={`${entry.tag}-${num}`} phone={num} size="sm" />
                                ))}
                                {entry.emails.length > 0 && (
                                  <span style={{ fontSize: '0.7rem', color: '#60a5fa', overflowWrap: 'anywhere' }}>
                                    {entry.emails.join(', ')}
                                  </span>
                                )}
                              </div>
                            ))
                          )}
                        </div>
                      </td>

                      {/* 3. Billing Route & Hub */}
                      <td style={{ padding: '0.85rem 1rem', verticalAlign: 'top', fontSize: '0.8rem' }}>
                        <span style={{
                          display: 'inline-block',
                          fontSize: '0.71rem',
                          fontWeight: 700,
                          padding: '0.15rem 0.48rem',
                          borderRadius: '5px',
                          background: routeInfo.bg,
                          color: routeInfo.color,
                          border: `1px solid ${routeInfo.border}`
                        }}>
                          {routeInfo.label}
                        </span>
                        <div style={{ fontWeight: 600, color: 'var(--text-primary)', marginTop: '0.35rem', fontSize: '0.78rem', overflowWrap: 'anywhere' }}>
                          {routeInfo.primaryHub}
                        </div>
                        {routeInfo.secondaryHub && (
                          <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', marginTop: '0.15rem', overflowWrap: 'anywhere' }}>
                            Dist: {routeInfo.secondaryHub}
                          </div>
                        )}
                      </td>

                      {/* 4. Location */}
                      <td style={{ padding: '0.85rem 1rem', verticalAlign: 'top', fontSize: '0.82rem' }}>
                        <div style={{ fontWeight: 600 }}>{p?.district_name || 'District'}</div>
                        <div style={{ color: 'var(--text-secondary)' }}>{p?.state_name || 'State'}</div>
                      </td>

                      {/* 5. Status & Sub Status */}
                      <td style={{ padding: '0.85rem 1rem', verticalAlign: 'top' }}>
                        <span style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.28rem',
                          fontSize: '0.72rem',
                          fontWeight: 700,
                          padding: '0.18rem 0.52rem',
                          borderRadius: '5px',
                          background: callStatus.theme.bg,
                          color: callStatus.theme.color,
                          border: `1px solid ${callStatus.theme.border}`
                        }}>
                          <span>{callStatus.theme.icon}</span>
                          <span>{callStatus.statusLabel}</span>
                        </span>
                        <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', marginTop: '0.3rem', overflowWrap: 'anywhere', lineHeight: 1.35 }}>
                          {callStatus.subStatusLabel}
                        </div>
                        {callStatus.notes && (
                          <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', marginTop: '0.2rem', fontStyle: 'italic', overflowWrap: 'anywhere' }}>
                            “{callStatus.notes}”
                          </div>
                        )}
                      </td>

                      {/* 6. 6-Dim Health Score */}
                      <td style={{ padding: '0.85rem 1rem', verticalAlign: 'top' }}>
                        {a ? (
                          <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.2rem', color: RATING_THEMES[a.rating_overall || 5]?.color || '#fbbf24' }}>
                              {'★'.repeat(a.rating_overall || 5)}
                              <span style={{ color: 'var(--border-light, #475569)', opacity: 0.5 }}>{'☆'.repeat(5 - (a.rating_overall || 5))}</span>
                              <span style={{ fontWeight: 800, color: 'var(--text-primary)', marginLeft: '0.3rem', fontSize: '0.85rem' }}>
                                {a.rating_overall || 5}/5
                              </span>
                              {a.is_overall_manual && (
                                <span style={{ fontSize: '0.65rem', color: 'var(--text-secondary)', marginLeft: '0.25rem' }} title="Manual Override">
                                  ✏️
                                </span>
                              )}
                            </div>
                            <div style={{ fontSize: '0.71rem', color: 'var(--text-secondary)', marginTop: '0.25rem', lineHeight: '1.3' }}>
                              Ord: {a.rating_order || a.rating_order_delivery || 5}★ • Del: {a.rating_delivery || a.rating_order_delivery || 5}★ • QA: {a.rating_product_quality || 5}★
                              <br />
                              Bill: {a.rating_account_billing || 5}★ • Serv: {a.rating_services || a.rating_sales_support || 5}★ • Sales: {a.rating_sales_person || a.rating_sales_support || 5}★
                            </div>
                          </div>
                        ) : (
                          <span style={{ color: 'var(--text-secondary)', fontStyle: 'italic', fontSize: '0.78rem' }}>
                            Audit Pending
                          </span>
                        )}
                      </td>

                      {/* 7. Demand Plan */}
                      <td style={{ padding: '0.85rem 1rem', verticalAlign: 'top', fontSize: '0.8rem', overflowWrap: 'anywhere' }}>
                        {a?.next_month_demand_plan ? (
                          <div style={{ fontWeight: 600, color: 'var(--text-primary)', whiteSpace: 'pre-wrap' }}>
                            📦 {a.next_month_demand_plan}
                          </div>
                        ) : (
                          <span style={{ color: 'var(--text-secondary)' }}>—</span>
                        )}
                      </td>

                      {/* 8. Party Suggestions */}
                      <td style={{ padding: '0.85rem 1rem', verticalAlign: 'top', fontSize: '0.78rem', overflowWrap: 'anywhere' }}>
                        {a?.dealer_suggestions ? (
                          <div style={{ color: 'var(--text-primary)', whiteSpace: 'pre-wrap', lineHeight: 1.4 }}>
                            💡 {a.dealer_suggestions}
                          </div>
                        ) : (
                          <span style={{ color: 'var(--text-secondary)' }}>—</span>
                        )}
                      </td>

                      {/* 9. Updated By */}
                      <td style={{ padding: '0.85rem 1rem', verticalAlign: 'top', fontSize: '0.8rem' }}>
                        {hasUpdateTime ? (
                          <div style={{ overflowWrap: 'anywhere' }}>
                            <strong>{item.updatedBy.name || 'Name unavailable'}</strong>
                            <time dateTime={updateTime.toISOString()} style={{ display: 'block', marginTop: '0.2rem', color: 'var(--text-secondary)', fontSize: '0.73rem' }}>
                              {auditDateTime.format(updateTime)} IST
                            </time>
                          </div>
                        ) : <span style={{ color: 'var(--text-secondary)' }}>—</span>}
                      </td>

                      {/* 10. Audit Action */}
                      <td style={{ padding: '0.85rem 1rem', textAlign: 'center', verticalAlign: 'top' }}>
                        {draft?.status === 'pending' && <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Pending Sync</span>}
                        {draft?.status === 'blocked' && (
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => {
                              setReviewError('');
                              setSelectedSaveForReview({ scopeKey, partyId: item.party_id, requestId: draft.requestId });
                            }}
                            style={{ padding: '0.4rem 0.7rem', borderRadius: '6px', border: '1px solid var(--border-light)', background: 'var(--bg-primary)', color: 'var(--text-primary)', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer' }}
                          >
                            Needs Review
                          </button>
                        )}
                        {!draft && (
                          <button
                            type="button"
                            disabled={saving || item.period !== period}
                            onClick={() => openAuditModal(item)}
                            style={{
                              padding: '0.4rem 0.85rem',
                              background: a ? 'rgba(59,130,246,0.15)' : 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)',
                              border: a ? '1px solid #3b82f6' : 'none',
                              color: a ? '#60a5fa' : '#fff',
                              borderRadius: '6px',
                              fontSize: '0.78rem',
                              fontWeight: 700,
                              cursor: 'pointer'
                            }}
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
        <div style={{ position: 'fixed', inset: 0, zIndex: 9999, display: 'grid', placeItems: 'center', padding: '1rem', background: 'rgba(0,0,0,0.65)' }}>
          <div role="dialog" aria-modal="true" aria-labelledby="monthly-save-review-title"
            onKeyDown={event => { if (event.key === 'Escape' && !saving) setSelectedSaveForReview(null); }}
            style={{ width: '100%', maxWidth: '640px', maxHeight: '90vh', overflowY: 'auto', padding: '1.1rem', background: 'var(--bg-surface)', border: '1px solid var(--border-light)', borderRadius: '12px', color: 'var(--text-primary)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem' }}>
              <div>
                <h3 id="monthly-save-review-title" style={{ margin: 0 }}>Review pending save</h3>
                <div style={{ marginTop: '0.25rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{reviewItem.party?.firm_name} · {period}</div>
              </div>
              <button type="button" aria-label="Close pending save review" disabled={saving}
                onClick={() => setSelectedSaveForReview(null)} style={{ border: 0, background: 'none', color: 'inherit', cursor: 'pointer', padding: '0.5rem' }}>✕</button>
            </div>
            {reviewDraft.error && <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{reviewDraft.error}</p>}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: '0.65rem', marginTop: '0.8rem' }}>
              <MonthlySavePreview title="Saved on server" operation={reviewItem.audit ? 'audit' : 'outcome'} data={reviewItem.audit || reviewItem.pendingOutcome} />
              <MonthlySavePreview title="Pending draft" operation={reviewDraft.operation} data={reviewDraft.payload} />
            </div>
            {reviewError && <p role="alert" style={{ fontSize: '0.8rem' }}>{reviewError}</p>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.55rem', flexWrap: 'wrap', marginTop: '1rem' }}>
              <button type="button" disabled={saving} onClick={keepSavedRecord}
                style={{ padding: '0.5rem 0.85rem', borderRadius: '6px', border: '1px solid var(--border-light)', background: 'var(--bg-primary)', color: 'var(--text-primary)', cursor: 'pointer' }}>
                Keep saved
              </button>
              {(!reviewItem.audit || reviewDraft.operation === 'audit') && (
                <button type="button" disabled={saving || refreshing || syncInfo?.status !== 'synced'} onClick={() => {
                  setSelectedSaveForReview(null);
                  openAuditModal(reviewItem, reviewDraft);
                }} style={{ padding: '0.5rem 0.85rem', borderRadius: '6px', border: 0, background: 'var(--accent-color, #2563eb)', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>
                  Apply draft
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Audit Modal */}
      {auditInScope && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(0,0,0,0.7)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '1rem'
        }}>
          <div role="dialog" aria-modal="true" aria-labelledby="monthly-audit-title" style={{
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-light)',
            borderRadius: '16px',
            width: '100%',
            maxWidth: '680px',
            maxHeight: '92vh',
            display: 'flex',
            flexDirection: 'column',
            boxShadow: '0 20px 40px rgba(0,0,0,0.5)',
            overflow: 'hidden'
          }}>
            <div style={{
              padding: '1.2rem 1.5rem',
              borderBottom: '1px solid var(--border-light)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              background: 'linear-gradient(135deg, rgba(37,99,235,0.1) 0%, transparent 100%)'
            }}>
              <div>
                <h3 id="monthly-audit-title" style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                  Monthly Partner Health Audit ({period})
                </h3>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                  {selectedPartyForAudit.party?.firm_name} ({selectedPartyForAudit.party?.party_universal_code})
                </div>
              </div>
              <button
                type="button"
                aria-label="Close monthly audit"
                disabled={saving}
                onClick={() => setSelectedPartyForAudit(null)}
                style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: '1.2rem' }}
              >
                ✕
              </button>
            </div>

            {selectedPartyForAudit.draft && (
              <p style={{ margin: '0.75rem 1.5rem 0', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                You are reviewing a pending save. Saving again will submit these values against the latest verified record.
              </p>
            )}
            {!showRatings && (
              <form onSubmit={handleSaveOutcome} style={{ padding: '1.25rem 1.5rem', overflowY: 'auto', fontSize: '0.84rem' }}>
                {selectedPartyForAudit.pendingOutcome?.notes && (
                  <div style={{ marginBottom: '0.85rem', color: 'var(--text-secondary)' }}>
                    <strong>Previous call note</strong>
                    <div style={{ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>{selectedPartyForAudit.pendingOutcome.notes}</div>
                  </div>
                )}
                <fieldset disabled={saving} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
                  <legend style={{ fontWeight: 700, marginBottom: '0.55rem' }}>Call Outcome</legend>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(125px, 1fr))', gap: '0.5rem' }}>
                    {Object.entries(CALL_OUTCOMES).map(([value, label]) => {
                      const active = outcomeForm.outcome === value;
                      return (
                        <button key={value} type="button" aria-pressed={active} onClick={() => {
                          setOutcomeForm(current => current.outcome === value ? current : { ...current, outcome: value, sub_status: '' });
                          setOutcomeError('');
                        }} style={{
                          ...outcomeFieldStyle, marginTop: 0, minHeight: '2.7rem', cursor: 'pointer', fontWeight: 700,
                          borderColor: active ? 'var(--accent-color, #2563eb)' : 'var(--border-light)',
                          background: active ? 'rgba(37,99,235,0.12)' : 'var(--bg-primary)',
                        }}>
                          {label}
                        </button>
                      );
                    })}
                  </div>

                  {subStatusOptions && (
                    <label style={{ display: 'block', marginTop: '1rem' }}>
                      Sub-status *
                      <select required value={outcomeForm.sub_status} style={outcomeFieldStyle} onChange={e => {
                        setOutcomeForm({ ...outcomeForm, sub_status: e.target.value });
                        setOutcomeError('');
                      }}>
                        <option value="">Select a sub-status</option>
                        {Object.entries(subStatusOptions).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                      </select>
                    </label>
                  )}

                  {isCallback && (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '0.8rem', marginTop: '1rem' }}>
                      <label>
                        Callback Date (IST)
                        <input type="date" required min={getISTDateString()} value={outcomeForm.callback_date}
                          onChange={e => setOutcomeForm({ ...outcomeForm, callback_date: e.target.value })} style={outcomeFieldStyle} />
                      </label>
                      <label>
                        Target Time Slot (IST)
                        <select required value={outcomeForm.callback_time_slot}
                          onChange={e => setOutcomeForm({ ...outcomeForm, callback_time_slot: e.target.value })} style={outcomeFieldStyle}>
                          <option value="">Select a time slot</option>
                          {Object.entries(CALLBACK_SLOTS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                        </select>
                      </label>
                    </div>
                  )}
                  {outcomeForm.outcome && (
                    <label style={{ display: 'block', marginTop: '1rem' }}>
                      Notes (optional)
                      <textarea rows={2} maxLength={2000} value={outcomeForm.notes}
                        onChange={e => setOutcomeForm({ ...outcomeForm, notes: e.target.value })} style={outcomeFieldStyle} />
                    </label>
                  )}
                </fieldset>

                {outcomeError && <p role="alert" style={{ color: 'var(--text-primary)', marginBottom: 0 }}>{outcomeError}</p>}

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '1.25rem' }}>
                  <button type="button" disabled={saving} onClick={() => setSelectedPartyForAudit(null)} style={{
                    ...outcomeFieldStyle, width: 'auto', marginTop: 0, padding: '0.6rem 1.2rem', cursor: 'pointer',
                  }}>Cancel</button>
                  <button type="submit" disabled={!outcomeForm.outcome || saving} style={{
                    padding: '0.6rem 1.2rem', border: 0, borderRadius: '8px', font: 'inherit', fontWeight: 700,
                    background: '#2563eb', color: '#fff', opacity: !outcomeForm.outcome || saving ? 0.55 : 1,
                    cursor: !outcomeForm.outcome || saving ? 'not-allowed' : 'pointer',
                  }}>{saving ? 'Saving...' : 'Save Outcome'}</button>
                </div>
              </form>
            )}

            {showRatings && <form onSubmit={handleSaveAudit} style={{ padding: '1.25rem 1.5rem', overflowY: 'auto' }}>
              {!selectedPartyForAudit.audit && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', marginBottom: '0.85rem', fontSize: '0.84rem' }}>
                  <strong>{CALL_OUTCOMES.FEEDBACKED}</strong>
                  <button type="button" disabled={saving} onClick={() => setOutcomeForm(EMPTY_OUTCOME)} style={{
                    ...outcomeFieldStyle, width: 'auto', marginTop: 0, cursor: 'pointer',
                  }}>Change outcome</button>
                </div>
              )}
              {/* 6-Dimension Interactive Star Ratings Grid */}
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
                gap: '0.75rem',
                marginBottom: '1rem'
              }}>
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
                  <div style={{
                    background: auditForm.rating_overall > 0
                      ? `linear-gradient(135deg, ${overallTheme.bg} 0%, var(--bg-primary) 100%)`
                      : 'var(--bg-primary)',
                    border: `1.5px solid ${auditForm.rating_overall > 0 ? overallTheme.border : 'var(--accent-color, #3b82f6)'}`,
                    borderRadius: '12px',
                    padding: '0.85rem 1.1rem',
                    marginBottom: '1.25rem',
                    transition: 'all 0.25s ease'
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.45rem', flexWrap: 'wrap', gap: '0.4rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                        <Star size={18} fill={auditForm.rating_overall > 0 ? overallTheme.color : 'none'} stroke={auditForm.rating_overall > 0 ? overallTheme.color : 'var(--text-secondary)'} />
                        <span style={{ fontSize: '0.88rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                          Overall Relationship Rating
                        </span>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        {auditForm.is_overall_manual ? (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                            <span style={{ fontSize: '0.72rem', fontWeight: 700, color: overallTheme.color, background: overallTheme.bg, border: `1px solid ${overallTheme.border}`, padding: '0.2rem 0.5rem', borderRadius: '4px' }}>
                              ✏️ Manual Override ({auditForm.rating_overall}★)
                            </span>
                            <button
                              type="button"
                              onClick={handleResetOverallToAuto}
                              style={{
                                background: 'rgba(56,189,248,0.15)',
                                border: '1px solid #38bdf8',
                                color: '#38bdf8',
                                borderRadius: '4px',
                                padding: '0.2rem 0.5rem',
                                fontSize: '0.72rem',
                                fontWeight: 700,
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '0.25rem'
                              }}
                              title="Reset to average of selected ratings"
                            >
                              <RotateCcw size={11} /> Reset to Auto ({exactAvg}★)
                            </button>
                          </div>
                        ) : ratedCount === 0 ? (
                          <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#f59e0b', background: 'rgba(245,158,11,0.12)', border: '1px solid rgba(245,158,11,0.3)', padding: '0.2rem 0.55rem', borderRadius: '4px' }}>
                            ⏳ Pending Selection (0/6 Rated)
                          </span>
                        ) : ratedCount < 6 ? (
                          <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#38bdf8', background: 'rgba(56,189,248,0.15)', padding: '0.2rem 0.55rem', borderRadius: '4px', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                            <Sparkles size={11} /> Live Avg: {exactAvg}★ ({ratedCount}/6 Rated)
                          </span>
                        ) : (
                          <span style={{ fontSize: '0.72rem', fontWeight: 700, color: overallTheme.color, background: overallTheme.bg, border: `1px solid ${overallTheme.border}`, padding: '0.2rem 0.55rem', borderRadius: '4px', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                            <Sparkles size={11} /> Auto-Calculated (Avg: {exactAvg}★ - 6/6 Complete)
                          </span>
                        )}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                        {[1, 2, 3, 4, 5].map(star => {
                          const isFilled = auditForm.rating_overall > 0 && star <= auditForm.rating_overall;
                          return (
                            <button
                              key={star}
                              type="button"
                              onClick={() => handleOverallChange(star)}
                              style={{
                                background: 'none',
                                border: 'none',
                                padding: '3px',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                transform: auditForm.rating_overall === star ? 'scale(1.2)' : 'scale(1)',
                                transition: 'transform 0.15s ease, color 0.15s ease',
                                color: isFilled ? overallTheme.color : 'var(--border-light, #475569)'
                              }}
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

                      <div style={{
                        fontSize: '0.82rem',
                        fontWeight: 800,
                        color: auditForm.rating_overall > 0 ? overallTheme.color : 'var(--text-secondary)'
                      }}>
                        {auditForm.rating_overall === 0 ? (
                          <span style={{ fontStyle: 'italic', color: 'var(--text-secondary)' }}>Select all ratings above</span>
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
              <div style={{ marginBottom: '1rem' }}>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                  📦 Next Month Projected Demand Plan *
                </label>
                <input
                  type="text"
                  required
                  value={auditForm.next_month_demand_plan}
                  onChange={e => setAuditForm({ ...auditForm, next_month_demand_plan: e.target.value })}
                  placeholder="e.g. Planning 5 Rotavator (Super) & 2 MB Ploughs in 1st week"
                  style={{ width: '100%', padding: '0.6rem 0.8rem', background: 'var(--bg-primary)', border: '1px solid var(--border-light)', borderRadius: '8px', color: 'var(--text-primary)', fontSize: '0.88rem' }}
                />
              </div>

              {/* Suggestions */}
              <div style={{ marginBottom: '1.25rem' }}>
                <label htmlFor="monthly-audit-party-suggestions" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                  💡 Party Suggestions Feedback
                </label>
                <textarea
                  id="monthly-audit-party-suggestions"
                  rows="2"
                  value={auditForm.dealer_suggestions}
                  onChange={e => setAuditForm({ ...auditForm, dealer_suggestions: e.target.value })}
                  placeholder="Suggestions on packaging, branding, spare parts availability..."
                  style={{ width: '100%', padding: '0.6rem 0.8rem', background: 'var(--bg-primary)', border: '1px solid var(--border-light)', borderRadius: '8px', color: 'var(--text-primary)', fontSize: '0.88rem' }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setSelectedPartyForAudit(null)}
                  style={{ padding: '0.6rem 1.2rem', background: 'transparent', border: '1px solid var(--border-light)', color: 'var(--text-secondary)', borderRadius: '8px', cursor: 'pointer', fontSize: '0.84rem' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  style={{
                    padding: '0.6rem 1.4rem',
                    background: 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)',
                    border: 'none',
                    color: '#fff',
                    fontWeight: 700,
                    borderRadius: '8px',
                    cursor: saving ? 'not-allowed' : 'pointer',
                    fontSize: '0.84rem'
                  }}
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
