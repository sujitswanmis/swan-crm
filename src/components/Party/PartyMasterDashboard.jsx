'use client';

import styles from './PartyMaster.module.css';
import MobileTableView, { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import useTableColumnResize, { ColumnResizer } from '@/utils/tableColumnResize';
import React, { useState, useMemo, useEffect } from 'react';
import { getTenantBranches } from '@/app/actions/tenantBranches';
import { matchesCompanyToken, expandCompanyAliases } from '@/utils/branchAccess';
import UniversalBranchSelect from '@/components/common/UniversalBranchSelect';
import {
  Building2, Users, Plus, ArrowRight, CheckCircle2, Clock,
  AlertTriangle, ShieldCheck, DollarSign, RefreshCw, MapPin,
  TrendingUp, BarChart3, Truck, Star, MessageSquare, AlertCircle,
  ExternalLink, ChevronRight, Shield, Sparkles, Filter, Check,
  UserCheck, Award, Layers, Phone, Eye
} from 'lucide-react';
import MaskedPhoneDisplay from '../common/MaskedPhoneDisplay';
import MobileCopyId from '@/components/common/MobileCopyId';
import { ExecutiveKpiCard } from '@/components/common/ExecutiveKpiCard';
import { PartyMobileCardList } from './PartyMobileCard';

// Column order follows the visible headers, including optional selection and report fields.
export function PartyTable({ id, scope = '', widths, view, mobileCards = null, mobileEmptyState = null, children }) {
  const [preferred, setPreferred, mobile] = useTableViewPreference(id);
  const { colWidths, resizingCol, handleResizeStart, resetColWidth } = useTableColumnResize(
    'crm_widths_' + id + scope, widths, { select: 36, serialNo: 42 }
  );
  const effectiveView = view || preferred;
  const showMobileCards = mobile && effectiveView === 'tiles' && Array.isArray(mobileCards);
  const keys = Object.keys(widths);
  const last = keys[keys.length - 1];
  const flexKey = keys.includes('firm') ? 'firm' : keys.includes('name') ? 'name' : last;
  const width = key => Number(colWidths[key]) > 0 ? Number(colWidths[key]) : widths[key];
  const grid = {
    count: keys.length,
    minWidth: keys.reduce((total, key) => total + width(key), 0),
    columns: (
      <colgroup>
        {keys.map(key => (
          <col
            key={key}
            style={key === flexKey && !(Number(colWidths[key]) > 0 && Number(colWidths[key]) !== widths[key])
              ? undefined
              : { width: width(key) }}
          />
        ))}
      </colgroup>
    ),
    handle: key => key === last ? null : (
      <ColumnResizer colKey={key} isResizing={resizingCol === key}
        onResizeStart={handleResizeStart} onReset={resetColWidth} />
    )
  };
  return (
    <>
      {!view && (
        <div className={styles.viewControls}>
          <TableViewToggle view={preferred} onChange={setPreferred} />
        </div>
      )}
      <div className={`${styles.viewport} ${showMobileCards ? styles.viewportCards : ''}`}>
        {showMobileCards ? (
          <PartyMobileCardList id={id} cards={mobileCards} emptyState={mobileEmptyState} />
        ) : (
          <MobileTableView id={id} view={effectiveView} hideToggle>
            {children(grid)}
          </MobileTableView>
        )}
      </div>
    </>
  );
}

function PartyDashboardTable({ id, widths, view, rows, buildMobileCard = null, mobileEmptyState = null, children }) {
  const [size, setSize] = useState(() => {
    try {
      const value = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}').defaultPageSize;
      return value === 'All' ? 100000 : Math.max(1, parseInt(value, 10) || 5);
    } catch { return 5; }
  });
  const [page, setPage] = useState(1);
  const current = Math.min(page, Math.max(1, Math.ceil(rows.length / size)));
  const start = (current - 1) * size;
  const pageRows = rows.slice(start, start + size);
  const mapRows = render => pageRows.map((row, index) => render(row, start + index));
  const mobileCards = buildMobileCard ? pageRows.map((row, index) => buildMobileCard(row, start + index)) : null;
  const pagination = rows.length > 0 && (
    <StandardTablePagination currentPage={current} pageSize={size} totalRecords={rows.length}
      onPageChange={setPage} onPageSizeChange={next => { setSize(next); setPage(1); }}
      className="px-3 py-2" />
  );
  return (
    <>
      <PartyTable id={id} view={view} widths={widths} mobileCards={mobileCards} mobileEmptyState={mobileEmptyState}>
        {grid => children(grid, mapRows)}
      </PartyTable>
      {pagination}
    </>
  );
}

export default function PartyMasterDashboard({
  parties = [],
  transferredLeads = [],
  loadingTransfers = false,
  onSwitchTab,
  onNewParty,
  getStageApprovalStatus,
  onConfirmHandoffLead,
  resumeWizard,
  setIsStageModalOpen,
  refreshData,
  refreshTransferredLeads,
  orderFollowups = [],
  orderFeedbacks = [],
  monthlyFeedbacks = [],
  complaints = []
}) {
  const [handoffView, setHandoffView] = useTableViewPreference('Party/PartyMasterDashboard-1');
  const [partnerView, setPartnerView] = useTableViewPreference('Party/PartyMasterDashboard-2');
  const [companyFilter, setCompanyFilter] = useState('ALL');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [dynamicBranches, setDynamicBranches] = useState([]);

  useEffect(() => {
    let isMounted = true;
    getTenantBranches('New Swan Group')
      .then(res => {
        if (isMounted && res?.success && Array.isArray(res.branches)) {
          setDynamicBranches(res.branches.filter(b => b.is_active !== false));
        }
      })
      .catch(() => {});
    return () => { isMounted = false; };
  }, []);

  const handleRefreshAll = async () => {
    setIsRefreshing(true);
    try {
      if (typeof refreshData === 'function') await refreshData();
      if (typeof refreshTransferredLeads === 'function') await refreshTransferredLeads();
    } finally {
      setIsRefreshing(false);
    }
  };

  // Filter parties by selected company
  const filteredParties = useMemo(() => {
    if (!Array.isArray(parties)) return [];
    if (companyFilter === 'ALL') return parties;
    const allowed = expandCompanyAliases(companyFilter);
    return parties.filter(p => {
      const codeBranch = (p.party_universal_code || '').split('-')[1];
      const comp = p.our_company || codeBranch || '';
      return matchesCompanyToken(comp, allowed);
    });
  }, [parties, companyFilter]);

  // Filter transferred leads by selected company
  const filteredTransferred = useMemo(() => {
    if (!Array.isArray(transferredLeads)) return [];
    if (companyFilter === 'ALL') return transferredLeads;
    const allowed = expandCompanyAliases(companyFilter);
    return transferredLeads.filter(l => {
      const comp = l.our_company || l.lead?.our_company || '';
      return matchesCompanyToken(comp, allowed);
    });
  }, [transferredLeads, companyFilter]);

  // Non-draft active registered partners
  const activePartners = useMemo(() => {
    return filteredParties.filter(p =>
      p.party_status !== 'Draft_From_Lead' && p.onboarding_stage !== 'S00_Party_Entry'
    );
  }, [filteredParties]);

  // Partner tier breakdown
  const distributors = useMemo(() => activePartners.filter(p => p.party_type === 'Distributor'), [activePartners]);
  const dealers = useMemo(() => activePartners.filter(p => p.party_type === 'Dealer'), [activePartners]);
  const subDealers = useMemo(() => activePartners.filter(p => p.party_type === 'Sub-Dealer'), [activePartners]);

  // Direct vs Distributor billing
  const directBillingPartners = useMemo(() => {
    return activePartners.filter(p => p.billing_route_type === 'DIRECT_COMPANY_BILLING');
  }, [activePartners]);

  const distributorBilledPartners = useMemo(() => {
    return activePartners.filter(p => p.billing_route_type === 'DISTRIBUTOR_BILLED');
  }, [activePartners]);

  const dealerBilledPartners = useMemo(() => {
    return activePartners.filter(p => p.billing_route_type === 'DEALER_BILLED');
  }, [activePartners]);

  // Security deposit & Credit total
  const financialTotals = useMemo(() => {
    let totalDeposit = 0;
    let totalCredit = 0;
    activePartners.forEach(p => {
      const terms = Array.isArray(p.party_commercial_terms) && p.party_commercial_terms[0] ? p.party_commercial_terms[0] : null;
      if (terms) {
        totalDeposit += Number(terms.security_deposit_amount || 0);
        totalCredit += Number(terms.credit_limit || 0);
      } else {
        totalDeposit += Number(p.security_deposit_amount || 0);
        totalCredit += Number(p.credit_limit || 0);
      }
    });
    return { totalDeposit, totalCredit };
  }, [activePartners]);

  // S00 Pending transfers count
  const pendingS00Leads = useMemo(() => {
    return filteredTransferred.filter(l => l.transfer_status === 'PENDING_CONFIRMATION' || l.handoff_status === 'PENDING_CONFIRMATION');
  }, [filteredTransferred]);

  // Sequential Stage Gate Funnel Counts
  const funnelStats = useMemo(() => {
    let s01Count = 0;
    let s02Count = 0;
    let s03Count = 0;
    let s04Count = 0;
    let s05Count = 0;
    let s06Count = 0;
    let s07Count = 0;
    let s08Count = 0;

    filteredParties.forEach(p => {
      const approvals = typeof getStageApprovalStatus === 'function' ? getStageApprovalStatus(p) : {};
      if (approvals.s01) s01Count++;
      if (approvals.s02) s02Count++;
      if (approvals.s03) s03Count++;
      if (approvals.s04) s04Count++;
      if (approvals.s05) s05Count++;
      if (approvals.s06) s06Count++;
      if (approvals.s07) s07Count++;
      if (approvals.s08) s08Count++;
    });

    return {
      s00: pendingS00Leads.length,
      s01: s01Count,
      s02: s02Count,
      s03: s03Count,
      s04: s04Count,
      s05: s05Count,
      s06: s06Count,
      s07: s07Count,
      s08: s08Count
    };
  }, [filteredParties, pendingS00Leads, getStageApprovalStatus]);

  // State distribution
  const stateDistribution = useMemo(() => {
    const map = {};
    activePartners.forEach(p => {
      const st = p.state_name || 'Punjab';
      map[st] = (map[st] || 0) + 1;
    });
    const entries = Object.entries(map).sort((a, b) => b[1] - a[1]);
    const maxVal = entries[0]?.[1] || 1;
    return entries.slice(0, 7).map(([state, count]) => ({
      state,
      count,
      pct: Math.round((count / (activePartners.length || 1)) * 100),
      barWidth: Math.round((count / maxVal) * 100)
    }));
  }, [activePartners]);

  // Operations stats
  const openComplaintsCount = useMemo(() => {
    if (!Array.isArray(complaints)) return 0;
    return complaints.filter(c => c.status !== 'CLOSED' && c.status !== 'RESOLVED').length;
  }, [complaints]);

  const recentFollowupsCount = useMemo(() => {
    return Array.isArray(orderFollowups) ? orderFollowups.length : 0;
  }, [orderFollowups]);

  // Format currency in Indian format
  const formatCurrency = (amount) => {
    if (!amount || isNaN(amount)) return '₹0';
    if (amount >= 10000000) return `₹${(amount / 10000000).toFixed(2)} Cr`;
    if (amount >= 100000) return `₹${(amount / 100000).toFixed(2)} Lakh`;
    return `₹${Number(amount).toLocaleString('en-IN')}`;
  };

  return (
    <div className={styles.dashboard}>
      
      {/* ========================================================= */}
      {/* 1. TOP EXECUTIVE HEADER WITH ACTIONS & COMPANY FILTER */}
      {/* ========================================================= */}
      <div className="crm-saas-card px-3.5 py-3 flex items-center justify-between flex-wrap gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-12 h-12 rounded-xl bg-emerald-500/15 border border-solid border-emerald-500/35 flex items-center justify-center text-emerald-500 shadow-xs shrink-0">
            <Building2 size={26} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-xl sm:text-2xl font-extrabold m-0 text-ink tracking-tight">
                Party Master Dashboard
              </h1>
              <span className="text-xs font-extrabold px-2.5 py-0.5 rounded-md bg-emerald-500/15 text-[var(--spc-view-success)] border border-solid border-emerald-500/30">
                Channel Network Hub
              </span>
            </div>
            <p className="text-muted text-[13px] mt-1 mb-0">
              Sequential 3-tier channel pipeline gating, financial security metrics, and partner performance engines
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {/* Company Filter Selector */}
          <div className="min-w-0 w-full sm:w-auto sm:min-w-[220px] sm:max-w-[320px]">
            <UniversalBranchSelect
              mode="filter"
              value={companyFilter}
              onChange={val => setCompanyFilter(val || 'ALL')}
              branches={dynamicBranches}
              allValue="ALL"
              allLabel="All Branches"
              title="COMPANY / BRANCH"
              triggerStyle={{
                minHeight: '34px',
                padding: '0.25rem 0.6rem',
                borderRadius: '8px'
              }}
            />
          </div>

          {/* S00 Transfers Queue Shortcut */}
          <button
            type="button"
            onClick={() => onSwitchTab('s00')}
            className={`px-3.5 py-2 rounded-xl border border-solid border-red-500/35 text-[var(--spc-view-danger)] font-bold text-[13px] cursor-pointer inline-flex items-center gap-1.5 transition hover:bg-red-500/15 ${
              pendingS00Leads.length > 0 ? 'bg-red-500/12' : 'bg-canvas'
            }`}
            title="Go to S00 Transfered to Party Master"
          >
            <ArrowRight size={14} className="shrink-0" />
            <span>S00 Queue</span>
            {pendingS00Leads.length > 0 && (
              <span className="bg-red-500 text-white text-[11px] font-extrabold px-1.5 py-0.5 rounded-full tabular-nums">
                {pendingS00Leads.length} Pending
              </span>
            )}
          </button>

          {/* Refresh Button */}
          <button
            type="button"
            onClick={handleRefreshAll}
            disabled={isRefreshing}
            className="crm-saas-btn-secondary px-3.5 py-2 rounded-xl border border-solid border-line bg-canvas text-ink hover:border-accent/50 font-semibold text-[13px] cursor-pointer inline-flex items-center gap-1.5 transition disabled:opacity-60"
            title="Refresh All Party Data"
          >
            <RefreshCw size={14} className={isRefreshing ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </button>

          {/* Onboard New Partner Button */}
          <button
            type="button"
            onClick={onNewParty}
            className="border-0 px-4 py-2 rounded-xl bg-gradient-to-br from-emerald-500 to-emerald-600 hover:from-emerald-400 hover:to-emerald-500 text-white font-bold text-[13px] cursor-pointer inline-flex items-center gap-1.5 shadow-sm transition"
          >
            <Plus size={16} /> <span>Onboard Partner (S01)</span>
          </button>
        </div>
      </div>

      {/* ========================================================= */}
      {/* 2. EXECUTIVE KPI CARDS */}
      {/* ========================================================= */}
      <div className={styles.metrics}>
        <ExecutiveKpiCard
          label="Total Partners"
          value={activePartners.length}
          tone="blue"
          icon={Users}
          onClick={() => onSwitchTab('report')}
          sub={
            <span className="inline-flex items-center justify-between gap-1 w-full">
              <span className="truncate">Verified in Network</span>
              <span className="font-bold inline-flex items-center gap-0.5 shrink-0">View Report <ArrowRight size={11} /></span>
            </span>
          }
        />

        <ExecutiveKpiCard
          label="Level 1 Distributors"
          value={distributors.length}
          tone="sky"
          icon={Award}
          onClick={() => onSwitchTab('s02')}
          sub={
            <span className="inline-flex items-center justify-between gap-1 w-full tabular-nums">
              <span className="truncate">{Math.round((distributors.length / (activePartners.length || 1)) * 100)}% of network</span>
              <span className="font-bold inline-flex items-center gap-0.5 shrink-0">Stage S02 <ArrowRight size={11} /></span>
            </span>
          }
        />

        <ExecutiveKpiCard
          label="Level 2 Dealers"
          value={dealers.length}
          tone="emerald"
          icon={Building2}
          onClick={() => onSwitchTab('s03')}
          sub={
            <span className="inline-flex items-center justify-between gap-1 w-full tabular-nums">
              <span className="truncate">{Math.round((dealers.length / (activePartners.length || 1)) * 100)}% of network</span>
              <span className="font-bold inline-flex items-center gap-0.5 shrink-0">Stage S03 <ArrowRight size={11} /></span>
            </span>
          }
        />

        <ExecutiveKpiCard
          label="Level 3 Sub-Dealers"
          value={subDealers.length}
          tone="amber"
          icon={Layers}
          onClick={() => onSwitchTab('s04')}
          sub={
            <span className="inline-flex items-center justify-between gap-1 w-full">
              <span className="truncate">Retail distribution arms</span>
              <span className="font-bold inline-flex items-center gap-0.5 shrink-0">Stage S04 <ArrowRight size={11} /></span>
            </span>
          }
        />

        <ExecutiveKpiCard
          label="Billing Routes"
          value={
            <span className="text-[14px] leading-tight font-black tabular-nums">
              <span className="text-emerald-600 dark:text-emerald-400">{directBillingPartners.length}</span>{' '}
              <span className="text-[10.5px] text-muted font-semibold">Direct</span> /{' '}
              <span className="text-sky-600 dark:text-sky-400">{distributorBilledPartners.length}</span>{' '}
              <span className="text-[10.5px] text-muted font-semibold">Dist</span> /{' '}
              <span className="text-amber-600 dark:text-amber-400">{dealerBilledPartners.length}</span>{' '}
              <span className="text-[10.5px] text-muted font-semibold">Dealer</span>
            </span>
          }
          tone="teal"
          icon={Truck}
          onClick={() => onSwitchTab('s05')}
          sub={
            <span className="inline-flex items-center justify-between gap-1 w-full">
              <span className="truncate">Commercial routes</span>
              <span className="font-bold shrink-0">Stage S05 ➔</span>
            </span>
          }
        />

        <ExecutiveKpiCard
          label="Total Security Deposits"
          value={formatCurrency(financialTotals.totalDeposit)}
          tone="indigo"
          icon={ShieldCheck}
          onClick={() => onSwitchTab('s05')}
          sub={
            <span className="inline-flex items-center justify-between gap-1 w-full tabular-nums">
              <span className="truncate">Credit Line: {formatCurrency(financialTotals.totalCredit)}</span>
              <span className="font-bold shrink-0">Terms ➔</span>
            </span>
          }
        />
      </div>

      {/* ========================================================= */}
      {/* 3. SEQUENTIAL PIPELINE FUNNEL (S00 TO S08 GATES) */}
      {/* ========================================================= */}
      <div className="crm-saas-card px-3.5 py-3">
        <div className="flex justify-between items-center mb-2.5 flex-wrap gap-2">
          <div>
            <h2 className="text-lg font-extrabold m-0 text-ink flex items-center gap-2">
              <TrendingUp size={20} className="text-emerald-500 shrink-0" />
              Channel Partner Sequential Pipeline Funnel
            </h2>
            <p className="text-muted text-[13px] mt-1 mb-0">
              Strict gate progression: Each stage unlocks only when preceding stage is verified and confirmed
            </p>
          </div>
          <div className="text-xs text-muted italic">
            Click any gate to inspect records
          </div>
        </div>

        {/* Funnel Pipeline Flow Bar */}
        <div className={styles.funnelGrid}>
          {/* Gate S00 */}
          <div
            onClick={() => onSwitchTab('s00')}
            className="bg-canvas border-[1.5px] border-solid border-red-500/35 hover:border-red-500 rounded-xl px-3 py-2.5 cursor-pointer transition flex flex-col justify-between hover:-translate-y-0.5"
          >
            <div>
              <div className="flex justify-between items-center gap-1">
                <span className="text-[11px] font-extrabold text-[var(--spc-view-danger)]">GATE S00</span>
                <span className="text-[10px] bg-red-500/15 text-[var(--spc-view-danger)] px-1.5 py-0.5 rounded font-bold">Handoff</span>
              </div>
              <div className="text-[13px] font-bold text-ink mt-1">
                Transferred Leads
              </div>
            </div>
            <div className="mt-2 flex items-end justify-between">
              <div className="text-2xl font-black text-[var(--spc-view-danger)] tabular-nums">
                {funnelStats.s00}
              </div>
              <span className="text-[11px] text-[var(--spc-view-danger)] font-bold">Open S00 ➔</span>
            </div>
          </div>

          {/* Gate S01 */}
          <div
            onClick={() => onSwitchTab('s01')}
            className="bg-canvas border border-solid border-line hover:border-accent rounded-xl px-3 py-2.5 cursor-pointer transition flex flex-col justify-between hover:-translate-y-0.5"
          >
            <div>
              <div className="flex justify-between items-center gap-1">
                <span className="text-[11px] font-extrabold text-[var(--spc-view-info)]">GATE S01</span>
                <span className="text-[10px] bg-sky-500/15 text-[var(--spc-view-info)] px-1.5 py-0.5 rounded font-bold">Draft</span>
              </div>
              <div className="text-[13px] font-bold text-ink mt-1">
                Party Master Creation
              </div>
            </div>
            <div className="mt-2 flex items-end justify-between">
              <div className="text-2xl font-black text-ink tabular-nums">
                {funnelStats.s01}
              </div>
              <span className="text-[11px] text-[var(--spc-view-info)] font-bold">Stage S01 ➔</span>
            </div>
          </div>

          {/* Gate S02-S04 Hierarchy */}
          <div
            onClick={() => onSwitchTab('s02')}
            className="bg-canvas border border-solid border-line hover:border-accent rounded-xl px-3 py-2.5 cursor-pointer transition flex flex-col justify-between hover:-translate-y-0.5"
          >
            <div>
              <div className="flex justify-between items-center gap-1">
                <span className="text-[11px] font-extrabold text-indigo-500">GATES S02-04</span>
                <span className="text-[10px] bg-indigo-500/15 text-indigo-500 px-1.5 py-0.5 rounded font-bold">Hierarchy</span>
              </div>
              <div className="text-[13px] font-bold text-ink mt-1">
                Tier Registrations
              </div>
            </div>
            <div className="mt-2 flex items-end justify-between">
              <div className="text-2xl font-black text-ink tabular-nums">
                {funnelStats.s02 + funnelStats.s03 + funnelStats.s04}
              </div>
              <span className="text-[11px] text-indigo-500 font-bold">Inspect ➔</span>
            </div>
          </div>

          {/* Gate S05 Commercial & Security */}
          <div
            onClick={() => onSwitchTab('s05')}
            className="bg-canvas border border-solid border-line hover:border-accent rounded-xl px-3 py-2.5 cursor-pointer transition flex flex-col justify-between hover:-translate-y-0.5"
          >
            <div>
              <div className="flex justify-between items-center gap-1">
                <span className="text-[11px] font-extrabold text-[var(--spc-view-success)]">GATE S05</span>
                <span className="text-[10px] bg-emerald-500/15 text-[var(--spc-view-success)] px-1.5 py-0.5 rounded font-bold">Security</span>
              </div>
              <div className="text-[13px] font-bold text-ink mt-1">
                Commercial &amp; Deposit
              </div>
            </div>
            <div className="mt-2 flex items-end justify-between">
              <div className="text-2xl font-black text-ink tabular-nums">
                {funnelStats.s05}
              </div>
              <span className="text-[11px] text-[var(--spc-view-success)] font-bold">Stage S05 ➔</span>
            </div>
          </div>

          {/* Gate S06 Product Auth & Territory */}
          <div
            onClick={() => onSwitchTab('s06')}
            className="bg-canvas border border-solid border-line hover:border-accent rounded-xl px-3 py-2.5 cursor-pointer transition flex flex-col justify-between hover:-translate-y-0.5"
          >
            <div>
              <div className="flex justify-between items-center gap-1">
                <span className="text-[11px] font-extrabold text-[var(--spc-view-warning)]">GATE S06</span>
                <span className="text-[10px] bg-amber-500/15 text-[var(--spc-view-warning)] px-1.5 py-0.5 rounded font-bold">Catalog</span>
              </div>
              <div className="text-[13px] font-bold text-ink mt-1">
                Product &amp; Territory
              </div>
            </div>
            <div className="mt-2 flex items-end justify-between">
              <div className="text-2xl font-black text-ink tabular-nums">
                {funnelStats.s06}
              </div>
              <span className="text-[11px] text-[var(--spc-view-warning)] font-bold">Stage S06 ➔</span>
            </div>
          </div>

          {/* Gate S07 Sales Team Assignment */}
          <div
            onClick={() => onSwitchTab('s07')}
            className="bg-canvas border border-solid border-line hover:border-accent rounded-xl px-3 py-2.5 cursor-pointer transition flex flex-col justify-between hover:-translate-y-0.5"
          >
            <div>
              <div className="flex justify-between items-center gap-1">
                <span className="text-[11px] font-extrabold text-pink-500">GATE S07</span>
                <span className="text-[10px] bg-pink-500/15 text-pink-500 px-1.5 py-0.5 rounded font-bold">Team</span>
              </div>
              <div className="text-[13px] font-bold text-ink mt-1">
                Sales Team Assignment
              </div>
            </div>
            <div className="mt-2 flex items-end justify-between">
              <div className="text-2xl font-black text-ink tabular-nums">
                {funnelStats.s07}
              </div>
              <span className="text-[11px] text-pink-500 font-bold">Stage S07 ➔</span>
            </div>
          </div>

          {/* Gate S08 Partner Activation */}
          <div
            onClick={() => onSwitchTab('s08')}
            className="bg-gradient-to-br from-emerald-500/15 to-emerald-600/8 border-[1.5px] border-solid border-emerald-500/40 hover:border-emerald-500 rounded-xl px-3 py-2.5 cursor-pointer transition flex flex-col justify-between hover:-translate-y-0.5"
          >
            <div>
              <div className="flex justify-between items-center gap-1">
                <span className="text-[11px] font-extrabold text-[var(--spc-view-success)]">GATE S08</span>
                <span className="text-[10px] bg-emerald-500 text-white px-1.5 py-0.5 rounded font-extrabold">Active</span>
              </div>
              <div className="text-[13px] font-bold text-ink mt-1">
                Activated Partners
              </div>
            </div>
            <div className="mt-2 flex items-end justify-between">
              <div className="text-2xl font-black text-[var(--spc-view-success)] tabular-nums">
                {funnelStats.s08}
              </div>
              <span className="text-[11px] text-[var(--spc-view-success)] font-bold">Stage S08 ➔</span>
            </div>
          </div>
        </div>
      </div>

      {/* ========================================================= */}
      {/* 4. TWO-COLUMN GRID: OPERATIONS ENGINES & STATE BREAKDOWN */}
      {/* ========================================================= */}
      <div className={styles.splitGrid}>
        {/* Operations Health Engines */}
        <div className="crm-saas-card px-3.5 py-3">
          <div className="flex justify-between items-center mb-2.5 gap-2 flex-wrap">
            <h3 className="text-[1.05rem] font-extrabold m-0 text-ink flex items-center gap-2">
              <Sparkles size={18} className="text-amber-500 shrink-0" />
              Operational Engines Activity
            </h3>
            <span className="text-xs text-accent font-semibold">Channel Operations (Click to Open)</span>
          </div>

          <div className="flex flex-col gap-2">
            {/* Engine 1: Order Followups */}
            <div
              onClick={() => onSwitchTab('order_followup')}
              className="px-3 py-2.5 rounded-[10px] border border-solid border-line hover:border-accent bg-canvas flex justify-between items-center cursor-pointer transition"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-[34px] h-[34px] rounded-lg bg-blue-500/15 text-[var(--spc-view-info)] flex items-center justify-center shrink-0">
                  <Truck size={17} />
                </div>
                <div className="min-w-0">
                  <div className="text-[13.5px] font-bold text-ink">Daily Order Followups</div>
                  <div className="text-xs text-muted">Log orders, advance dispatch planning</div>
                </div>
              </div>
              <div className="text-right shrink-0 whitespace-nowrap tabular-nums">
                <span className="text-[1.1rem] font-extrabold text-[var(--spc-view-info)]">{recentFollowupsCount}</span>
                <ChevronRight size={16} className="text-muted ml-1.5 inline-block align-middle" />
              </div>
            </div>

            {/* Engine 2: Post-Order Feedback */}
            <div
              onClick={() => onSwitchTab('order_feedback')}
              className="px-3 py-2.5 rounded-[10px] border border-solid border-line hover:border-accent bg-canvas flex justify-between items-center cursor-pointer transition"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-[34px] h-[34px] rounded-lg bg-amber-500/15 text-[var(--spc-view-warning)] flex items-center justify-center shrink-0">
                  <Star size={17} />
                </div>
                <div className="min-w-0">
                  <div className="text-[13.5px] font-bold text-ink">Post-Order Feedback</div>
                  <div className="text-xs text-muted">Delivery time, packaging &amp; transit damage scores</div>
                </div>
              </div>
              <div className="text-right shrink-0 whitespace-nowrap tabular-nums">
                <span className="text-[1.1rem] font-extrabold text-[var(--spc-view-warning)]">{Array.isArray(orderFeedbacks) ? orderFeedbacks.length : 0}</span>
                <ChevronRight size={16} className="text-muted ml-1.5 inline-block align-middle" />
              </div>
            </div>

            {/* Engine 3: Monthly Health Checks */}
            <div
              onClick={() => onSwitchTab('monthly_feedback')}
              className="px-3 py-2.5 rounded-[10px] border border-solid border-line hover:border-accent bg-canvas flex justify-between items-center cursor-pointer transition"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-[34px] h-[34px] rounded-lg bg-emerald-500/15 text-[var(--spc-view-success)] flex items-center justify-center shrink-0">
                  <MessageSquare size={17} />
                </div>
                <div className="min-w-0">
                  <div className="text-[13.5px] font-bold text-ink">Monthly Health Checks</div>
                  <div className="text-xs text-muted">Payment discipline, market demand &amp; expansion</div>
                </div>
              </div>
              <div className="text-right shrink-0 whitespace-nowrap tabular-nums">
                <span className="text-[1.1rem] font-extrabold text-[var(--spc-view-success)]">{Array.isArray(monthlyFeedbacks) ? monthlyFeedbacks.length : 0}</span>
                <ChevronRight size={16} className="text-muted ml-1.5 inline-block align-middle" />
              </div>
            </div>

            {/* Engine 4: Complaint Management */}
            <div
              onClick={() => onSwitchTab('complaints')}
              className={`px-3 py-2.5 rounded-[10px] border-[1.5px] border-solid border-red-500/30 hover:border-red-500 flex justify-between items-center cursor-pointer transition ${
                openComplaintsCount > 0 ? 'bg-red-500/6' : 'bg-canvas'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-[34px] h-[34px] rounded-lg bg-red-500/15 text-[var(--spc-view-danger)] flex items-center justify-center shrink-0">
                  <AlertCircle size={17} />
                </div>
                <div className="min-w-0">
                  <div className="text-[13.5px] font-bold text-ink">Complaint Management</div>
                  <div className="text-xs text-muted">Escalation SLA &amp; Quality Assurance closeout</div>
                </div>
              </div>
              <div className="text-right shrink-0 whitespace-nowrap tabular-nums">
                <span className="text-[1.1rem] font-extrabold text-[var(--spc-view-danger)]">
                  {openComplaintsCount} Open
                </span>
                <ChevronRight size={16} className="text-muted ml-1.5 inline-block align-middle" />
              </div>
            </div>
          </div>
        </div>

        {/* Geographic State Distribution */}
        <div className="crm-saas-card px-3.5 py-3">
          <div className="flex justify-between items-center mb-2.5 gap-2">
            <h3 className="text-[1.05rem] font-extrabold m-0 text-ink flex items-center gap-2">
              <MapPin size={18} className="text-emerald-500 shrink-0" />
              State &amp; Territory Distribution
            </h3>
            <span className="text-xs text-muted">Top Geographies</span>
          </div>

          {stateDistribution.length === 0 ? (
            <div className="py-4 px-3 text-center text-muted text-[13.5px]">
              No active partner territories registered yet.
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {stateDistribution.map(item => (
                <div key={item.state} className="flex flex-col gap-1">
                  <div className="flex justify-between items-center text-[13px]">
                    <span className="font-bold text-ink">{item.state}</span>
                    <span className="font-extrabold text-accent tabular-nums">
                      {item.count} <span className="text-[11.5px] text-muted font-medium">({item.pct}%)</span>
                    </span>
                  </div>
                  <div className="w-full h-2 rounded bg-canvas overflow-hidden">
                    <div
                      className="h-full rounded bg-gradient-to-r from-emerald-500 to-emerald-600 transition-all duration-300"
                      style={{ width: `${item.barWidth}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* ========================================================= */}
      {/* 5. INCOMING S00 TRANSFERS QUEUE (WON LEADS AWAITING S01) */}
      {/* ========================================================= */}
      <div className="crm-saas-card overflow-hidden">
        <div className="px-3.5 py-2.5 border-b border-solid border-line flex justify-between items-center flex-wrap gap-2 bg-red-500/4">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11.5px] font-extrabold px-2 py-0.5 rounded bg-red-500/18 text-[var(--spc-view-danger)]">
                STAGE S00 ACTION QUEUE
              </span>
              <h3 className="text-[1.05rem] font-extrabold m-0 text-ink">
                Incoming Leads Ready for Onboarding
              </h3>
            </div>
            <p className="text-muted text-[12.5px] mt-0.5 mb-0">
              Deals marked won in Stage 07 / 08 and transferred here. Confirming unlocks them into <strong>Stage S01</strong>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onSwitchTab('s00')}
              className="crm-saas-btn-secondary px-3.5 py-1.5 rounded-lg border border-solid border-line bg-canvas text-ink font-bold text-[12.5px] cursor-pointer inline-flex items-center gap-1.5 tabular-nums"
            >
              <span>View All S00 Leads ({pendingS00Leads.length})</span>
              <ArrowRight size={14} />
            </button>
            <TableViewToggle view={handoffView} onChange={setHandoffView} />
          </div>
        </div>

        <PartyDashboardTable
          id="Party/PartyMasterDashboard-1"
          view={handoffView}
          widths={{ code: 140, company: 140, firm: 190, contact: 160, location: 148, status: 140, action: 116 }}
          rows={pendingS00Leads}
          key={companyFilter}
          mobileEmptyState={
            loadingTransfers ? (
              <div className="py-4 text-center text-muted">
                <RefreshCw size={20} className="animate-spin mx-auto mb-1.5 block" />
                Loading incoming transfers...
              </div>
            ) : (
              <div>
                <CheckCircle2 size={24} className="text-[var(--spc-view-success)] mx-auto mb-1.5 block" />
                <div className="font-bold text-ink text-[15px]">All Transferred Leads Processed</div>
                <div className="text-[12.5px] mt-1">No pending transfers in S00 queue right now.</div>
              </div>
            )
          }
          buildMobileCard={lead => {
            const comp = (lead.our_company === 'NSTL' || lead.our_company === 'NSTLP') ? 'NSTLP' : (lead.our_company || 'NSMLR');
            const phoneDigits = String(lead.primary_mobile || '').replace(/\D/g, '');
            return {
              key: lead.handoff_id || lead.id,
              title: lead.firm_name || lead.lead_name || 'Transferred Lead',
              badges: (
                <>
                  <MobileCopyId value={lead.lead_universal_id || 'LEAD'} className="text-accent" />
                  <span className={`text-[10.5px] font-extrabold px-1.5 py-0.5 rounded border border-solid ${
                    comp === 'NSTLP'
                      ? 'bg-pink-500/15 text-pink-500 border-pink-500/30'
                      : 'bg-amber-500/15 text-[var(--spc-view-warning)] border-amber-500/30'
                  }`}>{comp}</span>
                </>
              ),
              statusBadge: (
                <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-red-500/15 text-[var(--spc-view-danger)] whitespace-nowrap">
                  Pending
                </span>
              ),
              subtitle: lead.order_category || 'Agro Implements',
              metaLeft: (
                <span className="inline-flex items-center gap-1">
                  <MapPin size={12} className="text-sky-500 shrink-0" />
                  {lead.district_name || 'Amritsar'}, {lead.state_name || 'Punjab'}
                </span>
              ),
              metaRight: lead.contact_person || lead.lead_name || '-',
              details: [
                { label: 'Contact Person', value: lead.contact_person || lead.lead_name || '-' },
                { label: 'Primary Mobile', value: <MaskedPhoneDisplay phone={lead.primary_mobile} size="sm" /> },
                { label: 'State', value: lead.state_name || 'Punjab' },
                { label: 'District', value: lead.district_name || 'Amritsar' },
                { label: 'Category', value: lead.order_category || 'Agro Implements', wide: true },
              ],
              primaryActions: [
                {
                  key: 'confirm',
                  label: 'Confirm & Move to S01',
                  icon: CheckCircle2,
                  primary: true,
                  onClick: () => {
                    if (typeof onConfirmHandoffLead === 'function') {
                      onConfirmHandoffLead(lead);
                    } else {
                      onSwitchTab('s00');
                    }
                  },
                },
                ...(phoneDigits.length >= 10 ? [{
                  key: 'call',
                  label: 'Call',
                  icon: Phone,
                  href: `tel:${phoneDigits.slice(-10)}`,
                }] : []),
              ],
            };
          }}
        >
          {(grid, mapRows) => <table data-column-resize-managed="true" className="w-full border-collapse text-left text-[13.5px]" style={{ minWidth: grid.minWidth }}>
            {grid.columns}
            <thead>
              <tr className="bg-[var(--th-bg)] border-b border-solid border-line text-muted">
                <th className="py-3 px-4 font-bold">Universal ID{grid.handle('code')}</th>
                <th className="py-3 px-4 font-bold">Our Company{grid.handle('company')}</th>
                <th className="py-3 px-4 font-bold">Firm &amp; Lead Name{grid.handle('firm')}</th>
                <th className="py-3 px-4 font-bold">Contact &amp; Phone{grid.handle('contact')}</th>
                <th className="py-3 px-4 font-bold">State / District{grid.handle('location')}</th>
                <th className="py-3 px-4 font-bold">Handoff Status{grid.handle('status')}</th>
                <th className="py-3 px-4 font-bold text-center">Action{grid.handle('action')}</th>
              </tr>
            </thead>
            <tbody>
              {loadingTransfers ? (
                <tr>
                  <td colSpan="7" className="p-8 text-center text-muted">
                    <RefreshCw size={20} className="animate-spin mx-auto mb-1.5 block" />
                    Loading incoming transfers...
                  </td>
                </tr>
              ) : pendingS00Leads.length === 0 ? (
                <tr>
                  <td colSpan="7" className="p-10 text-center text-muted">
                    <CheckCircle2 size={24} className="text-[var(--spc-view-success)] mx-auto mb-1.5 block" />
                    <div className="font-bold text-ink text-[15px]">All Transferred Leads Processed</div>
                    <div className="text-[12.5px] mt-1">No pending transfers in S00 queue right now.</div>
                  </td>
                </tr>
              ) : (
                mapRows(lead => {
                  const comp = (lead.our_company === 'NSTL' || lead.our_company === 'NSTLP') ? 'NSTLP' : (lead.our_company || 'NSMLR');
                  return (
                    <tr key={lead.handoff_id || lead.id} className="border-b border-solid border-line hover:bg-raised/60 transition-colors">
                      <td className="py-3 px-4 font-extrabold text-accent font-mono tabular-nums">
                        {lead.lead_universal_id || 'LEAD'}
                      </td>
                      <td className="py-3 px-4">
                        <span className={`text-[11.5px] font-extrabold px-2 py-0.5 rounded border border-solid ${
                          comp === 'NSTLP'
                            ? 'bg-pink-500/15 text-pink-500 border-pink-500/30'
                            : 'bg-amber-500/15 text-[var(--spc-view-warning)] border-amber-500/30'
                        }`}>
                          {comp}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-ink">{lead.firm_name || lead.lead_name}</div>
                        <div className="text-[11.5px] text-muted">{lead.order_category || 'Agro Implements'}</div>
                      </td>
                      <td className="py-3 px-4 tabular-nums">
                        <div className="font-semibold text-ink mb-0.5">{lead.contact_person || lead.lead_name}</div>
                        <MaskedPhoneDisplay phone={lead.primary_mobile} size="sm" />
                      </td>
                      <td className="py-3 px-4 text-[12.5px]">
                        <div className="text-ink">{lead.state_name || 'Punjab'}</div>
                        <div className="text-muted text-[11.5px]">{lead.district_name || 'Amritsar'}</div>
                      </td>
                      <td className="py-3 px-4">
                        <span className="px-2 py-0.5 rounded text-[11.5px] font-bold bg-red-500/15 text-[var(--spc-view-danger)]">
                          ⏳ Pending Confirmation
                        </span>
                      </td>
                      <td className="py-3 px-4 text-center">
                        <button
                          type="button"
                          onClick={() => {
                            if (typeof onConfirmHandoffLead === 'function') {
                              onConfirmHandoffLead(lead);
                            } else {
                              onSwitchTab('s00');
                            }
                          }}
                          className="border-0 px-3.5 py-1.5 bg-gradient-to-br from-emerald-500 to-emerald-600 hover:from-emerald-400 hover:to-emerald-500 rounded-md text-white font-bold text-[12.5px] cursor-pointer inline-flex items-center gap-1.5 shadow-sm transition"
                        >
                          <CheckCircle2 size={13} /> Confirm &amp; Move to S01 ➔
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>}
        </PartyDashboardTable>
      </div>

      {/* ========================================================= */}
      {/* 6. RECENT ACTIVE CHANNEL PARTNERS TABLE */}
      {/* ========================================================= */}
      <div className="crm-saas-card overflow-hidden">
        <div className="px-3.5 py-2.5 border-b border-solid border-line flex justify-between items-center flex-wrap gap-2">
          <div>
            <h3 className="text-[1.05rem] font-extrabold m-0 text-ink">
              Recent Channel Partners
            </h3>
            <p className="text-muted text-[12.5px] mt-0.5 mb-0">
              Recently active partners across Distributor, Dealer, and Sub-Dealer tiers
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onSwitchTab('report')}
              className="crm-saas-btn-secondary px-3.5 py-1.5 rounded-lg border border-solid border-line bg-canvas text-ink font-bold text-[12.5px] cursor-pointer inline-flex items-center gap-1.5"
            >
              <span>Complete Party Master Report</span>
              <ArrowRight size={14} />
            </button>
            <TableViewToggle view={partnerView} onChange={setPartnerView} />
          </div>
        </div>

        <PartyDashboardTable
          id="Party/PartyMasterDashboard-2"
          view={partnerView}
          widths={{ code: 150, company: 144, firm: 176, contact: 165, location: 148, route: 145, action: 108 }}
          rows={activePartners}
          key={companyFilter}
          mobileEmptyState="No active partners found for the selected company filter."
          buildMobileCard={p => {
            const isDist = p.party_type === 'Distributor';
            const isDealer = p.party_type === 'Dealer';
            const rawBranchFromCode = (p.party_universal_code || '').split('-')[1];
            const comp = (p.our_company === 'NSTL' || p.our_company === 'NSTLP') ? 'NSTLP' : (p.our_company || rawBranchFromCode || 'NSMLR');
            const code = p.distributor_code || p.dealer_code || p.sub_dealer_code || p.party_universal_code;
            const phoneRaw = p.biz_contact_no_1 || p.contact_mobile_1_1 || '';
            const phoneDigits = String(phoneRaw).replace(/\D/g, '');
            const routeLabel = p.billing_route_type === 'DIRECT_COMPANY_BILLING'
              ? 'Direct Billing'
              : p.billing_route_type === 'DEALER_BILLED'
              ? 'Dealer Billed'
              : 'Dist Billed';
            return {
              key: p.id,
              title: p.firm_name || p.legal_name || 'Channel Partner',
              badges: (
                <>
                  <MobileCopyId
                    value={code || 'UNASSIGNED'}
                    className={isDist ? 'text-[var(--spc-view-info)]' : isDealer ? 'text-[var(--spc-view-success)]' : 'text-[var(--spc-view-warning)]'}
                  />
                  <span className={`text-[10.5px] font-extrabold px-1.5 py-0.5 rounded ${
                    comp === 'NSTLP'
                      ? 'bg-pink-500/15 text-pink-500'
                      : 'bg-amber-500/15 text-[var(--spc-view-warning)]'
                  }`}>{comp}</span>
                </>
              ),
              statusBadge: (
                <span className={`text-[10.5px] font-bold px-1.5 py-0.5 rounded whitespace-nowrap ${
                  isDist
                    ? 'bg-sky-500/15 text-[var(--spc-view-info)]'
                    : isDealer
                    ? 'bg-emerald-500/15 text-[var(--spc-view-success)]'
                    : 'bg-amber-500/15 text-[var(--spc-view-warning)]'
                }`}>
                  {p.party_type || 'Dealer'}
                </span>
              ),
              subtitle: p.contact_person_name_1 || p.legal_name || '-',
              metaLeft: (
                <span className="inline-flex items-center gap-1">
                  <MapPin size={12} className="text-emerald-500 shrink-0" />
                  {p.district_name || '-'}, {p.state_name || 'Punjab'}
                </span>
              ),
              metaRight: routeLabel,
              details: [
                { label: 'Contact Person', value: p.contact_person_name_1 || '-' },
                { label: 'Mobile', value: <MaskedPhoneDisplay phone={phoneRaw} size="sm" /> },
                { label: 'Billing Route', value: routeLabel },
                { label: '1st Bill', value: p.billing_first_amount ? `₹${Number(p.billing_first_amount).toLocaleString('en-IN')}` : '-' },
                { label: 'Location', value: `${p.district_name || '-'}, ${p.state_name || 'Punjab'}`, wide: true },
              ],
              primaryActions: [
                {
                  key: 'view',
                  label: 'Open Profile',
                  icon: Eye,
                  primary: true,
                  onClick: () => {
                    if (typeof resumeWizard === 'function') {
                      resumeWizard(p, 's01');
                      if (typeof setIsStageModalOpen === 'function') setIsStageModalOpen(true);
                    } else {
                      onSwitchTab('report');
                    }
                  },
                },
                ...(phoneDigits.length >= 10 ? [{
                  key: 'call',
                  label: 'Call',
                  icon: Phone,
                  href: `tel:${phoneDigits.slice(-10)}`,
                }] : []),
              ],
            };
          }}
        >
          {(grid, mapRows) => <table data-column-resize-managed="true" className="w-full border-collapse text-left text-[13.5px]" style={{ minWidth: grid.minWidth }}>
            {grid.columns}
            <thead>
              <tr className="bg-[var(--th-bg)] border-b border-solid border-line text-muted">
                <th className="py-3 px-4 font-bold">Party Code &amp; Tier{grid.handle('code')}</th>
                <th className="py-3 px-4 font-bold">Our Company{grid.handle('company')}</th>
                <th className="py-3 px-4 font-bold">Firm Name{grid.handle('firm')}</th>
                <th className="py-3 px-4 font-bold">Contact &amp; Mobile{grid.handle('contact')}</th>
                <th className="py-3 px-4 font-bold">State / Territory{grid.handle('location')}</th>
                <th className="py-3 px-4 font-bold">Billing Route{grid.handle('route')}</th>
                <th className="py-3 px-4 font-bold text-center">Action{grid.handle('action')}</th>
              </tr>
            </thead>
            <tbody>
              {activePartners.length === 0 ? (
                <tr>
                  <td colSpan="7" className="p-10 text-center text-muted">
                    No active partners found for the selected company filter.
                  </td>
                </tr>
              ) : (
                mapRows(p => {
                  const isDist = p.party_type === 'Distributor';
                  const isDealer = p.party_type === 'Dealer';
                  const rawBranchFromCode = (p.party_universal_code || '').split('-')[1];
                  const comp = (p.our_company === 'NSTL' || p.our_company === 'NSTLP') ? 'NSTLP' : (p.our_company || rawBranchFromCode || 'NSMLR');
                  const code = p.distributor_code || p.dealer_code || p.sub_dealer_code || p.party_universal_code;

                  return (
                    <tr key={p.id} className="border-b border-solid border-line hover:bg-raised/60 transition-colors">
                      <td className="py-3 px-4 tabular-nums">
                        <div className={`font-extrabold ${
                          isDist
                            ? 'text-[var(--spc-view-info)]'
                            : isDealer
                            ? 'text-[var(--spc-view-success)]'
                            : 'text-[var(--spc-view-warning)]'
                        }`}>
                          {code}
                        </div>
                        <span className={`inline-block text-[11px] font-bold px-1.5 py-0.5 rounded mt-0.5 ${
                          isDist
                            ? 'bg-sky-500/15 text-[var(--spc-view-info)]'
                            : isDealer
                            ? 'bg-emerald-500/15 text-[var(--spc-view-success)]'
                            : 'bg-amber-500/15 text-[var(--spc-view-warning)]'
                        }`}>
                          {isDist ? '👑 Distributor' : isDealer ? '🏪 Dealer' : '🛒 Sub-Dealer'}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <span className={`text-[11.5px] font-extrabold px-2 py-0.5 rounded ${
                          comp === 'NSTLP'
                            ? 'bg-pink-500/15 text-pink-500'
                            : 'bg-amber-500/15 text-[var(--spc-view-warning)]'
                        }`}>
                          {comp}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-bold text-ink">
                        {p.firm_name || p.legal_name}
                      </td>
                      <td className="py-3 px-4 tabular-nums">
                        <div className="font-semibold text-ink mb-0.5">{p.contact_person_name_1 || '-'}</div>
                        <MaskedPhoneDisplay phone={p.biz_contact_no_1 || p.contact_mobile_1_1} size="sm" />
                      </td>
                      <td className="py-3 px-4 text-[12.5px]">
                        <div className="text-ink">{p.state_name || 'Punjab'}</div>
                        <div className="text-muted text-[11.5px]">{p.district_name || '-'}</div>
                      </td>
                      <td className="py-3 px-4">
                        <span className={`text-[11.5px] font-bold px-2 py-0.5 rounded ${
                          p.billing_route_type === 'DIRECT_COMPANY_BILLING'
                            ? 'bg-emerald-500/15 text-[var(--spc-view-success)]'
                            : p.billing_route_type === 'DEALER_BILLED'
                            ? 'bg-amber-500/15 text-[var(--spc-view-warning)]'
                            : 'bg-sky-500/15 text-[var(--spc-view-info)]'
                        }`}>
                          {p.billing_route_type === 'DIRECT_COMPANY_BILLING'
                            ? '⚡ Direct Billing'
                            : p.billing_route_type === 'DEALER_BILLED'
                            ? '🏬 Dealer Billed'
                            : '📦 Dist Billed'}
                        </span>
                        {p.billing_first_amount ? (
                          <div className="text-[11px] text-muted mt-0.5 tabular-nums">
                            1st: ₹{Number(p.billing_first_amount).toLocaleString('en-IN')}
                          </div>
                        ) : null}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <button
                          type="button"
                          onClick={() => {
                            if (typeof resumeWizard === 'function') {
                              resumeWizard(p, 's01');
                              if (typeof setIsStageModalOpen === 'function') setIsStageModalOpen(true);
                            } else {
                              onSwitchTab('report');
                            }
                          }}
                          className="crm-saas-btn-secondary px-3 py-1.5 rounded-md border border-solid border-line bg-canvas text-ink font-bold text-xs cursor-pointer"
                        >
                          View ➔
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>}
        </PartyDashboardTable>
      </div>

    </div>
  );
}
