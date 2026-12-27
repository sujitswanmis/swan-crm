'use client';

import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import {
  AlertTriangle, Shield, CheckCircle2, Clock, Search, Filter,
  RefreshCw, Plus, ArrowRight, CheckSquare, Phone, User, ExternalLink,
  LayoutGrid, List, Users, Wrench, ShieldAlert, Sparkles, Building2, MapPin, Eye, FileText, X,
  ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight
} from 'lucide-react';
import WorkspaceDataTable from '@/components/common/WorkspaceDataTable';
import { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import MobileCopyId from '@/components/common/MobileCopyId';
import { COMPLAINT_DATE_PRESETS, COMPLAINT_STATUSES, filterComplaintTickets, getComplaintDateRange, getComplaintISTDay, getComplaintStatus, isComplaintSlaBreached } from '@/utils/complaintFilters';
import {
  getComplaintsTickets,
  createComplaintTicketDirect,
  updateComplaintTicketAction,
  verifyAndCloseComplaintTicket,
  advanceComplaintTicketStage
} from '@/app/actions/orderFulfillment';
import { getComplaintPipelineConfig } from '@/app/actions/complaintPipelineConfig';
import { getEndCustomers } from '@/app/actions/endCustomers';
import { getTeamMembers } from '@/app/actions/team';
import MaskedPhoneDisplay from '../common/MaskedPhoneDisplay';
import { buildPartyContactEntries } from '../Party/partyContactUtils';
import DateRangePicker from '../common/DateRangePicker';
import SearchablePartySelect from '../common/SearchablePartySelect';
import StandardTablePagination from '../common/StandardTablePagination';
import ComplaintStageActionModal from './modals/ComplaintStageActionModal';
import ComplaintStageHistoryModal from './modals/ComplaintStageHistoryModal';
import RegisterEndCustomerModal from './modals/RegisterEndCustomerModal';
import EndCustomerMasterModule from './EndCustomerMasterModule';
import { subscribeModuleDeepLink } from '@/utils/notificationDeepLink';

// Master 8 Categories Baseline
const DEFAULT_CATEGORIES = [
  { id: 'MANUFACTURING_DEFECT', label: 'Manufacturing Defect', dept: 'QUALITY_ASSURANCE', sla: '48h', color: '#ef4444' },
  { id: 'TRANSIT_DAMAGE', label: 'Transit Damage (Logistics)', dept: 'LOGISTICS_DISPATCH', sla: '24h', color: '#f97316' },
  { id: 'SHORTAGE_PRODUCT_SPAREPART', label: 'Shortage Product / Sparepart', dept: 'LOGISTICS_DISPATCH', sla: '24h', color: '#eab308' },
  { id: 'DELIVERY_DELAY', label: 'Delivery Delay', dept: 'LOGISTICS_DISPATCH', sla: '12h', color: '#06b6d4' },
  { id: 'BILLING_ISSUES', label: 'Billing Issues', dept: 'ACCOUNTS_FINANCE', sla: '24h', color: '#6366f1' },
  { id: 'ORDER_RELATED_ISSUES', label: 'Order Related Issues', dept: 'SALES_DESK', sla: '12h', color: '#8b5cf6' },
  { id: 'SERVICE_ISSUES', label: 'Service Issues', dept: 'SERVICE_ENGINEERING', sla: '48h', color: '#ec4899' },
  { id: 'WARRANTY_CLAIM', label: 'Warranty Claim', dept: 'SERVICE_ENGINEERING', sla: '72h', color: '#dc2626' }
];

const DEPARTMENTS = [
  { id: 'QUALITY_ASSURANCE', label: 'Plant Quality Assurance (QA)' },
  { id: 'LOGISTICS_DISPATCH', label: 'Logistics & Dispatch' },
  { id: 'ACCOUNTS_FINANCE', label: 'Accounts & Billing' },
  { id: 'SERVICE_ENGINEERING', label: 'Field Service Engineering' },
  { id: 'SALES_DESK', label: 'Sales Coordination / Order Desk' }
];

const DEFAULT_STAGES = [
  { id: 'C01', step_no: 1, name: 'Ticket Logged & Triaged', short_code: 'LOGGED', color: '#3b82f6', is_enabled: true },
  { id: 'C02', step_no: 2, name: 'Internal Dept RCA', short_code: 'RCA', color: '#6366f1', is_enabled: true },
  { id: 'C03', step_no: 3, name: 'Technician Deputed', short_code: 'DEPUTED', color: '#8b5cf6', is_enabled: true },
  { id: 'C04', step_no: 4, name: 'On-Site Job Card', short_code: 'JOB_CARD', color: '#f59e0b', is_enabled: true },
  { id: 'C05', step_no: 5, name: 'Customer OTP Sign-off', short_code: 'VERIFICATION', color: '#14b8a6', is_enabled: true },
  { id: 'C06', step_no: 6, name: 'Quality Audit & Closed', short_code: 'CLOSED', color: '#10b981', is_enabled: true }
];

const COMPLAINT_PICKER_OPTIONS = COMPLAINT_DATE_PRESETS.map(([id, label]) => ({ id, label }));
function resolveComplaintPickerRange(preset, startDate = '', endDate = '') {
  return { ...getComplaintDateRange(preset, startDate, endDate),
    label: COMPLAINT_PICKER_OPTIONS.find(option => option.id === preset)?.label || 'Custom Date Range' };
}

function formatIST(isoDate) {
  if (!isoDate) return '-';
  try {
    const d = new Date(isoDate);
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    }).format(d);
  } catch (_) {
    return String(isoDate).slice(0, 16);
  }
}

export default function ComplaintManagementModule({
  tenantId = 'TNT00002',
  parties = [],
  userName = 'Operations',
  userId = '',
  userRole = '',
  initialStageFilter = 'ALL',
  onStageFilterChange = null
}) {
  const [viewMode, setViewMode] = useState('table'); // 'table' | 'pipeline' | 'customers'
  const [tickets, setTickets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [stageFilter, setStageFilter] = useState(initialStageFilter || 'ALL');

  useEffect(() => {
    if (initialStageFilter && initialStageFilter !== stageFilter) {
      setStageFilter(initialStageFilter);
    }
  }, [initialStageFilter]);
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [datePreset, setDatePreset] = useState('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const s = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}');
        if (s.defaultPageSize) return s.defaultPageSize === 'All' ? 100000 : parseInt(s.defaultPageSize, 10) || 25;
      } catch (e) {}
    }
    return 25;
  });

  // Dynamic Pipeline Config & Team
  const [stages, setStages] = useState(DEFAULT_STAGES);
  const [teamMembers, setTeamMembers] = useState([]);
  const [endCustomers, setEndCustomers] = useState([]);
  const [loadingCustomers, setLoadingCustomers] = useState(false);

  // Modals State
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showRegisterCustomerModal, setShowRegisterCustomerModal] = useState(false);
  const [stageActionModal, setStageActionModal] = useState({ isOpen: false, ticket: null, targetStage: null });
  const [stageHistoryModal, setStageHistoryModal] = useState({ isOpen: false, ticket: null });
  const pendingTicketOpenRef = useRef(null);

  // Ticket Creation Form State
  const [createForm, setCreateForm] = useState({
    complaint_type: 'CHANNEL_PARTNER', // 'CHANNEL_PARTNER' | 'END_CUSTOMER'
    party_id: '',
    customer_id: '',
    customer_name: '',
    customer_phone: '',
    category: 'MANUFACTURING_DEFECT',
    priority: 'HIGH',
    assigned_department: 'QUALITY_ASSURANCE',
    issue_description: ''
  });
  const [submitting, setSubmitting] = useState(false);

  const [ticketView, setTicketView] = useTableViewPreference('complaints_table_v2');
  const updateFilter = (setter, value) => { setter(value); setCurrentPage(1); };
  const todayIST = getComplaintISTDay(new Date());
  const dateRange = useMemo(() => getComplaintDateRange(datePreset, customStartDate, customEndDate, `${todayIST}T00:00:00+05:30`), [datePreset, customStartDate, customEndDate, todayIST]);
  const handleDateRangeChange = ({ preset, startDate = '', endDate = '' }) => {
    setCustomStartDate(startDate);
    setCustomEndDate(endDate);
    updateFilter(setDatePreset, preset);
  };
  const clearFilters = () => {
    setSearchTerm(''); setStageFilter('ALL'); setDeptFilter('ALL'); setCategoryFilter('ALL');
    setStatusFilter('ALL'); setDatePreset('all'); setCustomStartDate(''); setCustomEndDate(''); setCurrentPage(1);
  };

  // Load Pipeline Config
  const loadConfig = useCallback(async () => {
    try {
      const res = await getComplaintPipelineConfig(tenantId, 'All Branches');
      if (res.success && res.config?.stages?.length > 0) {
        setStages(res.config.stages);
      }
    } catch (_) {
      setStages(DEFAULT_STAGES);
    }
  }, [tenantId]);

  // Load Team Members
  const loadTeam = useCallback(async () => {
    try {
      const members = await getTeamMembers('', tenantId);
      if (Array.isArray(members)) setTeamMembers(members);
    } catch (_) {
      setTeamMembers([]);
    }
  }, [tenantId]);

  // Load End Customers
  const loadCustomers = useCallback(async () => {
    setLoadingCustomers(true);
    try {
      const list = await getEndCustomers(tenantId);
      if (Array.isArray(list)) setEndCustomers(list);
    } catch (_) {
      setEndCustomers([]);
    } finally {
      setLoadingCustomers(false);
    }
  }, [tenantId]);

  // Load Tickets
  const loadTickets = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getComplaintsTickets(tenantId, {
        department: deptFilter
      });
      setTickets(data || []);
    } catch (err) {
      console.error('Error loading complaints tickets:', err);
    } finally {
      setLoading(false);
    }
  }, [tenantId, deptFilter]);

  useEffect(() => {
    loadConfig();
    loadTeam();
    loadCustomers();
  }, [loadConfig, loadTeam, loadCustomers]);

  useEffect(() => {
    loadTickets();
  }, [loadTickets]);

  useEffect(() => {
    return subscribeModuleDeepLink('complaints', (payload) => {
      if (!payload) return;
      setDatePreset('all');
      setCustomStartDate('');
      setCustomEndDate('');
      setStatusFilter('ALL');
      const f = String(payload.filter || '').toLowerCase();
      if (f === 'sla_breached' || f === 'breached') {
        setStageFilter('BREACHED');
      } else if (payload.stage) {
        setStageFilter(String(payload.stage).toUpperCase());
      }
      if (payload.ticket || payload.q) {
        setSearchTerm(String(payload.ticket || payload.q));
      }
      if (payload.complaintId || payload.ticket || payload.q) {
        pendingTicketOpenRef.current = {
          id: payload.complaintId ? String(payload.complaintId) : '',
          ticket: String(payload.ticket || payload.q || '').trim().toLowerCase()
        };
      }
    });
  }, []);

  useEffect(() => {
    const dl = pendingTicketOpenRef.current;
    if (!dl || !Array.isArray(tickets) || tickets.length === 0) return;
    const matched = tickets.find((t) => {
      if (dl.id && String(t.id) === dl.id) return true;
      if (dl.ticket && String(t.ticket_number || '').trim().toLowerCase() === dl.ticket) return true;
      return false;
    });
    if (matched) {
      pendingTicketOpenRef.current = null;
      setStageHistoryModal({ isOpen: true, ticket: matched });
    }
  }, [tickets]);

  // Resolve Stage Helper
  const resolveTicketStage = useCallback((ticket) => {
    if (getComplaintStatus(ticket) === 'COMPLETED') return stages.find(s => s.id === 'C06') || stages[stages.length - 1] || DEFAULT_STAGES[5];
    const rawStage = ticket.stage_id;
    const direct = stages.find(s => s.id === rawStage);
    if (direct) return direct;
    if (ticket.ticket_status === 'RESOLVED_CLOSED') return stages[stages.length - 1] || DEFAULT_STAGES[5];
    if (ticket.ticket_status === 'ACTION_TAKEN') return stages[3] || DEFAULT_STAGES[3];
    return stages[0] || DEFAULT_STAGES[0];
  }, [stages]);

  // Get Next Stage Helper
  const getNextStage = (currentStageId) => {
    const idx = stages.findIndex(s => s.id === currentStageId);
    if (idx !== -1 && idx < stages.length - 1) {
      return stages[idx + 1];
    }
    return null;
  };

  // Open Stage Action Modal
  const handleOpenAdvanceStage = (ticket, targetStage) => {
    if (getComplaintStatus(ticket) !== 'PENDING' || !targetStage) return;
    setStageActionModal({
      isOpen: true,
      ticket,
      targetStage
    });
  };

  // Handle Advance Stage Success
  const handleStageActionSuccess = async (actionPayload) => {
    const res = await advanceComplaintTicketStage(actionPayload.ticketId, actionPayload, tenantId);
    if (res.success) {
      loadTickets();
    } else {
      alert('Failed to advance stage: ' + (res.error || 'Unknown error'));
    }
  };

  // Handle Create Ticket
  const handleCreateTicket = async (e) => {
    e.preventDefault();
    if (createForm.complaint_type === 'CHANNEL_PARTNER' && !createForm.party_id) {
      alert('Please select a Channel Partner.');
      return;
    }
    if (createForm.complaint_type === 'END_CUSTOMER' && !createForm.customer_name) {
      alert('Please select or register an End Customer.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await createComplaintTicketDirect(createForm, tenantId);
      if (res.success) {
        setShowCreateModal(false);
        setCreateForm({
          complaint_type: 'CHANNEL_PARTNER',
          party_id: '',
          customer_id: '',
          customer_name: '',
          customer_phone: '',
          category: 'MANUFACTURING_DEFECT',
          priority: 'HIGH',
          assigned_department: 'QUALITY_ASSURANCE',
          issue_description: ''
        });
        loadTickets();
      } else {
        alert('Failed to create ticket: ' + (res.error || 'Unknown error'));
      }
    } catch (err) {
      alert('Error creating ticket: ' + err.message);
    } finally {
      setSubmitting(false);
    }
  };

  // Apply the same date/status/category/search scope to both views and their counters.
  const scopedTickets = useMemo(() => filterComplaintTickets(tickets, {
    status: statusFilter, category: categoryFilter, search: searchTerm, range: dateRange
  }), [tickets, statusFilter, categoryFilter, searchTerm, dateRange]);
  const filteredTickets = useMemo(() => scopedTickets.filter(t => {
      const st = resolveTicketStage(t);
      return stageFilter === 'BREACHED' ? isComplaintSlaBreached(t) : stageFilter === 'ALL' || st.id === stageFilter;
  }), [scopedTickets, stageFilter, resolveTicketStage]);
  const totalPages = Math.max(1, Math.ceil(filteredTickets.length / pageSize));
  const displayPage = Math.min(currentPage, totalPages);

  const paginatedTickets = useMemo(() => {
    const start = (displayPage - 1) * pageSize;
    return filteredTickets.slice(start, start + pageSize);
  }, [filteredTickets, displayPage, pageSize]);

  // Stage counts for visual progress strip
  const stageCounts = useMemo(() => {
    const map = { ALL: scopedTickets.length, BREACHED: 0 };
    stages.forEach(s => { map[s.id] = 0; });

    scopedTickets.forEach(t => {
      const st = resolveTicketStage(t);
      if (isComplaintSlaBreached(t)) map.BREACHED++;
      if (map[st.id] !== undefined) map[st.id]++;
    });
    return map;
  }, [scopedTickets, stages, resolveTicketStage]);

  // KPI Ribbon stats
  const kpis = useMemo(() => {
    const total = scopedTickets.length;
    const open = scopedTickets.filter(t => getComplaintStatus(t) === 'PENDING').length;
    const underService = scopedTickets.filter(t => getComplaintStatus(t) === 'PENDING' && ['C03', 'C04'].includes(resolveTicketStage(t).id)).length;
    const closed = scopedTickets.filter(t => getComplaintStatus(t) === 'COMPLETED').length;
    const breached = scopedTickets.filter(isComplaintSlaBreached).length;
    return { total, open, underService, closed, breached };
  }, [scopedTickets, resolveTicketStage]);

  const renderStatus = (ticket) => {
    const status = COMPLAINT_STATUSES[getComplaintStatus(ticket)];
    return (
      <span
        style={{
          background: `color-mix(in srgb, ${status.color} 13%, var(--spc-view-surface))`,
          color: `color-mix(in srgb, ${status.color} 30%, var(--spc-view-text))`
        }}
        className="inline-flex items-center whitespace-nowrap text-[0.72rem] font-bold px-2 py-0.5 rounded-[5px]"
      >
        {status.label}
      </span>
    );
  };
  const renderActions = (ticket, nextStage) => (
    <div className="flex items-center flex-nowrap gap-1.5 whitespace-nowrap">
      {nextStage && getComplaintStatus(ticket) === 'PENDING' && (
        <button
          type="button"
          onClick={() => handleOpenAdvanceStage(ticket, nextStage)}
          title={`Advance to ${nextStage.id}: ${nextStage.name}`}
          aria-label={`Advance ${ticket.ticket_number} to ${nextStage.id}`}
          style={{
            background: `color-mix(in srgb, ${nextStage.color} 13%, var(--spc-view-surface))`,
            borderColor: nextStage.color,
            color: `color-mix(in srgb, ${nextStage.color} 30%, var(--spc-view-text))`
          }}
          className="inline-flex items-center gap-1 shrink-0 whitespace-nowrap min-h-[32px] px-2.5 py-1.5 rounded-md border border-solid cursor-pointer text-[0.72rem] font-bold transition hover:opacity-90"
        >
          Advance {nextStage.id}<ArrowRight size={13} />
        </button>
      )}
      <button
        type="button"
        onClick={() => setStageHistoryModal({ isOpen: true, ticket })}
        title="View History"
        aria-label={`View history for ${ticket.ticket_number}`}
        className="inline-flex items-center justify-center shrink-0 w-8 h-8 p-0 bg-surface hover:bg-raised border border-solid border-line rounded-md text-muted hover:text-ink cursor-pointer transition-colors"
      >
        <Clock size={16} />
      </button>
    </div>
  );

  const SHORT_STAGE_LABELS = {
    C01: 'Logged',
    C02: 'RCA',
    C03: 'Tech',
    C04: 'On-Site',
    C05: 'OTP',
    C06: 'Closed',
  };

  return (
    <div className="flex flex-col gap-2">
      {/* Bar 1: Single Unified Command Header (Title + Inline KPIs + Clear View Switcher + Actions) */}
      <div className="crm-saas-card px-3 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center flex-wrap gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-red-500/12 text-red-600 dark:text-red-400 border border-solid border-red-500/25 flex items-center justify-center shrink-0">
            <AlertTriangle size={14} />
          </div>
          <h1 className="m-0 text-[15px] font-bold text-ink leading-tight whitespace-nowrap">
            Complaint Management
          </h1>
          <div className="md:pl-2 md:border-0 md:border-l md:border-solid md:border-line flex items-center flex-nowrap overflow-x-auto no-scrollbar max-w-full md:flex-wrap gap-1.5 text-[12px] md:text-[11.5px] tabular-nums lux-stagger w-full md:w-auto">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-red-500/10 border border-solid border-red-500/25 text-red-600 dark:text-red-400 font-semibold whitespace-nowrap shrink-0">
              Active: <strong className="tabular-nums">{kpis.open}</strong>
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/10 border border-solid border-amber-500/25 text-amber-700 dark:text-amber-300 font-semibold whitespace-nowrap shrink-0">
              Tech: <strong className="tabular-nums">{kpis.underService}</strong>
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 border border-solid border-emerald-500/25 text-emerald-700 dark:text-emerald-300 font-semibold whitespace-nowrap shrink-0">
              Closed: <strong className="tabular-nums">{kpis.closed}</strong>
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-red-500/12 border border-solid border-red-500/30 text-red-600 dark:text-red-400 font-bold whitespace-nowrap shrink-0">
              SLA: <strong className="tabular-nums">{kpis.breached}</strong>
            </span>
          </div>
        </div>

        {/* Right: View Switcher (List | Board | Customers) + Refresh + Table/Tiles + Log Complaint */}
        <div className="flex items-center flex-wrap gap-1.5 w-full md:w-auto md:ml-auto shrink-0">
          <div className="inline-flex items-center gap-0.5 bg-raised p-0.5 rounded-lg border border-solid border-line overflow-x-auto no-scrollbar max-w-full flex-nowrap">
            <button
              type="button"
              aria-pressed={viewMode === 'table'}
              onClick={() => updateFilter(setViewMode, 'table')}
              className={`px-2.5 py-1 rounded-md border-0 cursor-pointer flex items-center gap-1 text-xs font-semibold whitespace-nowrap shrink-0 transition ${
                viewMode === 'table'
                  ? 'bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] shadow-xs'
                  : 'bg-transparent text-muted hover:text-ink'
              }`}
            >
              <List size={12} />
              <span>List</span>
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'pipeline'}
              onClick={() => updateFilter(setViewMode, 'pipeline')}
              className={`px-2.5 py-1 rounded-md border-0 cursor-pointer flex items-center gap-1 text-xs font-semibold whitespace-nowrap shrink-0 transition ${
                viewMode === 'pipeline'
                  ? 'bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] shadow-xs'
                  : 'bg-transparent text-muted hover:text-ink'
              }`}
            >
              <LayoutGrid size={12} />
              <span>Board</span>
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'customers'}
              onClick={() => updateFilter(setViewMode, 'customers')}
              className={`px-2.5 py-1 rounded-md border-0 cursor-pointer flex items-center gap-1 text-xs font-semibold whitespace-nowrap shrink-0 transition tabular-nums ${
                viewMode === 'customers'
                  ? 'bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] shadow-xs'
                  : 'bg-transparent text-muted hover:text-ink'
              }`}
            >
              <Users size={12} />
              <span>Customers ({endCustomers.length})</span>
            </button>
          </div>

          <button
            type="button"
            onClick={loadTickets}
            disabled={loading}
            className="px-2.5 py-1 bg-surface border border-solid border-line rounded-lg text-ink hover:bg-raised inline-flex items-center gap-1 text-xs font-semibold transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
          >
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </button>

          {viewMode === 'table' && (<TableViewToggle view={ticketView} onChange={setTicketView} style={{ marginLeft: 0 }} />)}

          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="border-0 px-3 py-1 rounded-lg bg-[var(--spc-view-danger-fill,#dc2626)] text-white inline-flex items-center gap-1 cursor-pointer text-xs font-semibold shadow-xs hover:opacity-95 transition"
          >
            <Plus size={13} />
            <span>Log Complaint</span>
          </button>
        </div>
      </div>

      {/* Bar 2: Row 1 = Single Crisp Row of 8 Stage Pills, Row 2 = Search FIRST + Filters */}
      {viewMode !== 'customers' && (
        <div className="crm-saas-card px-2.5 py-1.5 flex flex-col gap-1.5">
          {/* Row 1: All + C01–C06 (short labels + full-name hover tooltip) + SLA */}
          <div className="flex flex-nowrap overflow-x-auto no-scrollbar md:flex-wrap items-center gap-1 md:gap-0.5 bg-raised p-[3px] rounded-xl border border-solid border-line">
            <button
              type="button"
              aria-pressed={stageFilter === 'ALL'}
              onClick={() => updateFilter(setStageFilter, 'ALL')}
              className={`shrink-0 md:flex-1 justify-center px-2.5 md:px-2 py-1 rounded-lg border-0 cursor-pointer text-xs font-semibold whitespace-nowrap flex items-center gap-1 transition ${
                stageFilter === 'ALL'
                  ? 'bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] shadow-xs'
                  : 'bg-transparent text-muted hover:text-ink hover:bg-surface'
              }`}
            >
              <span>All</span>
              <span
                className={`text-[12px] md:text-[10.5px] px-1.5 py-0.5 rounded-full tabular-nums leading-none whitespace-nowrap shrink-0 ${
                  stageFilter === 'ALL' ? 'bg-white/25 text-white' : 'bg-surface text-ink'
                }`}
              >
                {stageCounts.ALL}
              </span>
            </button>

            {stages.map(st => {
              const count = stageCounts[st.id] || 0;
              const isSelected = stageFilter === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  title={`${st.id} — ${st.name}`}
                  aria-pressed={isSelected}
                  onClick={() => updateFilter(setStageFilter, isSelected ? 'ALL' : st.id)}
                  style={isSelected ? {
                    background: `color-mix(in srgb, ${st.color || 'var(--spc-view-info)'} 14%, var(--spc-view-surface))`,
                    borderColor: st.color
                  } : undefined}
                  className={`shrink-0 md:flex-1 justify-center px-2.5 md:px-2 py-1 rounded-lg cursor-pointer whitespace-nowrap flex items-center gap-1 transition text-xs ${
                    isSelected ? 'border border-solid font-bold text-ink shadow-xs' : 'border border-solid border-transparent bg-transparent hover:bg-surface font-medium text-muted hover:text-ink'
                  }`}
                >
                  <span
                    style={{
                      color: `color-mix(in srgb, ${st.color || 'var(--spc-view-info)'} 35%, var(--spc-view-text))`,
                      background: `color-mix(in srgb, ${st.color || 'var(--spc-view-info)'} 14%, var(--spc-view-surface))`
                    }}
                    className="text-[12px] md:text-[10.5px] font-bold px-1.5 py-0.5 rounded tabular-nums leading-none whitespace-nowrap shrink-0"
                  >
                    {st.id}
                  </span>
                  <span>{SHORT_STAGE_LABELS[st.id] || st.name}</span>
                  <span
                    style={isSelected ? {
                      background: `color-mix(in srgb, ${st.color || 'var(--spc-view-info)'} 18%, var(--spc-view-surface))`,
                      color: `color-mix(in srgb, ${st.color || 'var(--spc-view-info)'} 35%, var(--spc-view-text))`
                    } : undefined}
                    className={`text-[12px] md:text-[10.5px] font-bold px-1.5 py-0.5 rounded-full tabular-nums leading-none whitespace-nowrap shrink-0 ${isSelected ? '' : 'bg-surface text-ink'}`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}

            <button
              type="button"
              title="SLA Breached"
              aria-pressed={stageFilter === 'BREACHED'}
              onClick={() => updateFilter(setStageFilter, stageFilter === 'BREACHED' ? 'ALL' : 'BREACHED')}
              className={`shrink-0 md:flex-1 justify-center px-2.5 md:px-2 py-1 rounded-lg cursor-pointer whitespace-nowrap flex items-center gap-1 transition text-xs text-red-600 dark:text-red-400 ${
                stageFilter === 'BREACHED'
                  ? 'bg-red-500/12 border border-solid border-red-500/45 font-bold shadow-xs'
                  : 'bg-transparent border border-solid border-transparent hover:bg-surface font-semibold'
              }`}
            >
              <AlertTriangle size={12} className="shrink-0" />
              <span>SLA</span>
              <span className="bg-red-500/15 text-red-600 dark:text-red-400 text-[12px] md:text-[10.5px] font-bold px-1.5 py-0.5 rounded-full tabular-nums leading-none whitespace-nowrap shrink-0">
                {stageCounts.BREACHED}
              </span>
            </button>
          </div>

          {/* Row 2: Search FIRST → Date, Status, Category, Reset */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-0 border-t border-solid border-line">
            <div className="relative flex items-center flex-1 min-w-0 w-full sm:w-auto sm:min-w-[200px] sm:max-w-[340px]">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
              <input
                type="text"
                value={searchTerm}
                onChange={e => updateFilter(setSearchTerm, e.target.value)}
                placeholder="Search Ticket #, Customer, Dealer, Tech..."
                className="crm-saas-input w-full py-1 pr-6 pl-7 bg-canvas border border-solid border-line rounded-lg text-ink text-xs outline-none focus:border-accent transition"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => updateFilter(setSearchTerm, '')}
                  title="Clear search"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 bg-transparent border-0 cursor-pointer p-0.5 flex items-center text-muted hover:text-ink transition"
                >
                  <X size={12} />
                </button>
              )}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center sm:flex-wrap gap-2 sm:gap-1.5 w-full sm:w-auto sm:shrink-0">
              <div className="flex items-center gap-1.5 flex-wrap w-full sm:w-auto sm:contents">
                <DateRangePicker
                  preset={datePreset}
                  startDate={dateRange.startDate}
                  endDate={dateRange.endDate}
                  onChange={handleDateRangeChange}
                  allowAllTime
                  title="Filter Complaints by Date (IST)"
                  presetOptions={COMPLAINT_PICKER_OPTIONS}
                  rangeResolver={resolveComplaintPickerRange}
                  style={{
                    padding: '0.22rem 0.55rem',
                    fontSize: '0.74rem',
                    fontWeight: 600,
                    borderRadius: '6px'
                  }}
                />

                <button
                  type="button"
                  onClick={clearFilters}
                  className="sm:order-4 px-2.5 py-1 rounded-lg bg-surface border border-solid border-line text-muted hover:text-ink hover:bg-raised text-xs font-semibold whitespace-nowrap shrink-0 transition cursor-pointer"
                >
                  Reset
                </button>
              </div>

              <select
                id="complaint-status-filter"
                aria-label="Complaint status"
                value={statusFilter}
                onChange={e => updateFilter(setStatusFilter, e.target.value)}
                className="w-full sm:w-auto sm:order-2 px-2.5 py-1.5 sm:px-2 sm:py-1 bg-canvas text-ink border border-solid border-line rounded-lg text-[13px] sm:text-xs outline-none focus:border-accent transition"
              >
                <option value="ALL">All Statuses</option>
                {Object.entries(COMPLAINT_STATUSES).map(([id, status]) => <option key={id} value={id}>{status.label}</option>)}
              </select>

              <select
                aria-label="Complaint category"
                value={categoryFilter}
                onChange={e => updateFilter(setCategoryFilter, e.target.value)}
                className="w-full sm:w-auto sm:order-3 px-2.5 py-1.5 sm:px-2 sm:py-1 bg-canvas border border-solid border-line rounded-lg text-ink text-[13px] sm:text-xs outline-none focus:border-accent transition"
              >
                <option value="ALL">All 8 Categories</option>
                {DEFAULT_CATEGORIES.map(c => (
                  <option key={c.id} value={c.id}>{c.label}</option>
                ))}
              </select>
            </div>
          </div>

          {dateRange.error && <div role="alert" className="w-full text-xs font-medium text-red-600 dark:text-red-400">{dateRange.error}</div>}
        </div>
      )}

      {/* VIEW 1: KANBAN PIPELINE BOARD */}
      {viewMode === 'pipeline' && (
        <div
          style={{ gridTemplateColumns: `repeat(${stages.length}, minmax(260px, 1fr))` }}
          className="grid gap-2.5 overflow-x-auto no-scrollbar pb-2 min-h-[420px]"
        >
          {stages.map(st => {
            const columnTickets = filteredTickets.filter(t => resolveTicketStage(t).id === st.id);
            const nextSt = getNextStage(st.id);

            return (
              <div
                key={st.id}
                className="crm-saas-card flex flex-col overflow-hidden"
              >
                {/* Column Header */}
                <div
                  style={{ borderBottomColor: st.color }}
                  className="px-3 py-2 border-0 border-b-2 border-solid bg-canvas flex justify-between items-center"
                >
                  <div className="flex items-center gap-1.5">
                    <span
                      style={{
                        color: `color-mix(in srgb, ${st.color || 'var(--spc-view-info)'} 30%, var(--spc-view-text))`,
                        background: `color-mix(in srgb, ${st.color || 'var(--spc-view-info)'} 13%, var(--spc-view-surface))`
                      }}
                      className="text-[0.72rem] font-extrabold px-1.5 py-0.5 rounded tabular-nums whitespace-nowrap shrink-0"
                    >
                      {st.id}
                    </span>
                    <strong className="text-[0.82rem] text-ink">{st.name}</strong>
                  </div>
                  <span
                    style={{
                      background: `color-mix(in srgb, ${st.color || 'var(--spc-view-info)'} 18%, var(--spc-view-surface))`,
                      color: `color-mix(in srgb, ${st.color || 'var(--spc-view-info)'} 30%, var(--spc-view-text))`
                    }}
                    className="text-[0.74rem] font-extrabold px-2 py-0.5 rounded-full tabular-nums"
                  >
                    {columnTickets.length}
                  </span>
                </div>

                {/* Cards List */}
                <div className="p-2 overflow-y-auto max-h-[calc(100vh-240px)] flex flex-col gap-2">
                  {columnTickets.length === 0 ? (
                    <div className="py-6 px-3 text-center text-muted text-[0.76rem]">
                      No tickets in {st.id}
                    </div>
                  ) : (
                    columnTickets.map(ticket => {
                      const catObj = DEFAULT_CATEGORIES.find(c => c.id === ticket.category) || {};
                      const breached = isComplaintSlaBreached(ticket);
                      return (
                        <div
                          key={ticket.id}
                          className={`bg-canvas border border-solid rounded-lg p-2.5 flex flex-col gap-1.5 transition ${
                            breached
                              ? 'border-red-500/50 shadow-[0_0_10px_rgba(239,68,68,0.2)]'
                              : 'border-line'
                          }`}
                        >
                          {/* Ticket Number & Urgency */}
                          <div className="flex justify-between items-center gap-1.5">
                            <MobileCopyId value={ticket.ticket_number} prefix="#" className="md:hidden text-accent" />
                            <span className="hidden md:inline text-[0.78rem] font-extrabold text-accent tabular-nums">
                              #{ticket.ticket_number}
                            </span>

                            {getComplaintStatus(ticket) !== 'PENDING' ? renderStatus(ticket) : breached ? (
                              <span className="text-[0.68rem] font-extrabold bg-red-500/15 text-red-600 dark:text-red-400 px-1.5 py-0.5 rounded">
                                Breached
                              </span>
                            ) : (
                              <span className="text-[0.68rem] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 px-1.5 py-0.5 rounded tabular-nums">
                                {ticket.slaHoursRemaining ? `${ticket.slaHoursRemaining}h left` : 'On Time'}
                              </span>
                            )}
                          </div>

                          {/* Target Person / Party */}
                          {getComplaintStatus(ticket) === 'PENDING' && <div>{renderStatus(ticket)}</div>}
                          <div>
                            <div className="text-[0.84rem] font-bold text-ink">
                              {ticket.customer_name ? (
                                <span className="flex items-center gap-1">
                                  <User size={12} className="text-sky-600 dark:text-sky-400 shrink-0" />
                                  {ticket.customer_name}
                                </span>
                              ) : (
                                <span>{ticket.party?.firm_name || 'Dealer Partner'}</span>
                              )}
                            </div>
                            <div className="text-[0.7rem] text-muted tabular-nums">
                              {ticket.customer_phone ? (
                                <MaskedPhoneDisplay phone={ticket.customer_phone} />
                              ) : ticket.party?.primary_mobile ? (
                                <MaskedPhoneDisplay phone={ticket.party.primary_mobile} />
                              ) : null}
                            </div>
                          </div>

                          {/* Category Badge */}
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span
                              style={{
                                background: `color-mix(in srgb, ${catObj.color || 'var(--spc-view-violet)'} 13%, var(--spc-view-surface))`,
                                color: `color-mix(in srgb, ${catObj.color || 'var(--spc-view-violet)'} 30%, var(--spc-view-text))`
                              }}
                              className="text-[0.68rem] font-bold px-1.5 py-0.5 rounded"
                            >
                              {catObj.label || ticket.category}
                            </span>
                            <span className="text-[0.66rem] text-muted">
                              • {ticket.priority || 'NORMAL'}
                            </span>
                          </div>

                          {/* Issue Description Snippet */}
                          <p className="m-0 text-[0.74rem] text-muted line-clamp-2">
                            {ticket.issue_description || 'No description'}
                          </p>

                          {/* Technician Assigned Badge (if C03+) */}
                          {ticket.technician_name && (
                            <div className="text-[0.7rem] bg-violet-500/12 text-violet-600 dark:text-violet-400 px-1.5 py-0.5 rounded flex items-center gap-1">
                              <Wrench size={11} className="shrink-0" />
                              <span>Tech: <strong>{ticket.technician_name}</strong></span>
                            </div>
                          )}

                          {/* Card Action Footer */}
                          {renderActions(ticket, nextSt)}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* VIEW 2: TABULAR GRID VIEW */}
      {viewMode === 'table' && (
        <div className="crm-saas-card overflow-hidden flex flex-col">
          <WorkspaceDataTable id="complaints_table_v2" label="Complaint tickets" view={ticketView}
            columns={[
              ['ticket_id', 'Ticket # & Priority', 170, 110],
              ['source_target', 'Raised By / Customer / Dealer', 240, 150],
              ['category_dept', 'Category & Department', 220, 140],
              ['stage_sla', 'Current Stage & SLA Status', 200, 160],
              ['technician', 'Assigned Technician', 180, 110],
              ['actions', 'Actions', 260, 250]
            ]}>
              <tbody>
                {paginatedTickets.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-12 text-center text-muted">
                      No complaint tickets found matching criteria.
                    </td>
                  </tr>
                ) : (
                  paginatedTickets.map(ticket => {
                    const st = resolveTicketStage(ticket);
                    const catObj = DEFAULT_CATEGORIES.find(c => c.id === ticket.category) || {};
                    const nextSt = getNextStage(st.id);

                    return (
                      <tr key={ticket.id} className="border-0 border-b border-solid border-line hover:bg-raised/50 transition-colors">
                        <td className="px-3 py-2">
                          <div className="md:hidden mb-0.5">
                            <MobileCopyId value={ticket.ticket_number} prefix="#" className="text-accent" />
                          </div>
                          <strong className="hidden md:inline text-accent tabular-nums">#{ticket.ticket_number}</strong>
                          <div className="text-[0.72rem] text-muted tabular-nums">
                            {formatIST(ticket.created_at)}
                          </div>
                        </td>

                        <td className="px-3 py-2">
                          <div className="font-bold text-ink">
                            {ticket.customer_name ? (
                              <span className="text-sky-600 dark:text-sky-400">👤 {ticket.customer_name}</span>
                            ) : (
                              <span>🏢 {ticket.party?.firm_name || 'Dealer Partner'}</span>
                            )}
                          </div>
                          <div className="text-[0.72rem] text-muted tabular-nums mt-0.5">
                            {ticket.customer_phone ? (
                              <MaskedPhoneDisplay phone={ticket.customer_phone} size="sm" />
                            ) : (() => {
                              const contactEntries = buildPartyContactEntries(ticket.party);
                              if (contactEntries.length === 0) return <span>-</span>;
                              return (
                                <div className="flex flex-col gap-0.5">
                                  {contactEntries.map(entry => (
                                    <div key={entry.tag} className="flex items-center gap-1 flex-wrap tabular-nums">
                                      <span
                                        style={{ background: `${entry.color}20`, color: entry.color, borderColor: `${entry.color}40` }}
                                        className="text-[0.6rem] font-extrabold px-1 py-0.5 rounded border border-solid shrink-0 leading-none"
                                      >
                                        {entry.tag}
                                      </span>
                                      {entry.phones.map(num => (
                                        <MaskedPhoneDisplay key={`${entry.tag}-${num}`} phone={num} size="sm" />
                                      ))}
                                    </div>
                                  ))}
                                </div>
                              );
                            })()}
                          </div>
                        </td>

                        <td className="px-3 py-2">
                          <span
                            style={{
                              background: `color-mix(in srgb, ${catObj.color || 'var(--spc-view-violet)'} 13%, var(--spc-view-surface))`,
                              color: `color-mix(in srgb, ${catObj.color || 'var(--spc-view-violet)'} 30%, var(--spc-view-text))`
                            }}
                            className="inline-block text-[0.72rem] font-bold px-1.5 py-0.5 rounded"
                          >
                            {catObj.label || ticket.category}
                          </span>
                          <div className="text-[0.7rem] text-muted mt-0.5">
                            {ticket.assigned_department}
                          </div>
                        </td>

                        <td className="px-3 py-2">
                          <div className="mb-1.5">{renderStatus(ticket)}</div>
                          <div className="flex items-center gap-1.5">
                            <span
                              style={{
                                color: `color-mix(in srgb, ${st.color || 'var(--spc-view-info)'} 30%, var(--spc-view-text))`,
                                background: `color-mix(in srgb, ${st.color || 'var(--spc-view-info)'} 13%, var(--spc-view-surface))`
                              }}
                              className="text-[0.72rem] font-extrabold px-1.5 py-0.5 rounded tabular-nums whitespace-nowrap shrink-0"
                            >
                              {st.id}
                            </span>
                            <span className="text-[0.78rem] font-semibold text-ink">
                              {st.name}
                            </span>
                          </div>
                          {getComplaintStatus(ticket) === 'PENDING' && (
                            <div className="text-[0.7rem] mt-0.5">
                              {isComplaintSlaBreached(ticket) ? (
                                <span className="text-red-600 dark:text-red-400 font-bold">⚠️ SLA Breached</span>
                              ) : (
                                <span className="text-emerald-600 dark:text-emerald-400">✓ On Time</span>
                              )}
                            </div>
                          )}
                        </td>

                        <td className="px-3 py-2">
                          {ticket.technician_name ? (
                            <div>
                              <strong className="text-[0.78rem] text-violet-600 dark:text-violet-400">{ticket.technician_name}</strong>
                              <div className="text-[0.7rem] text-muted tabular-nums mt-0.5">
                                {ticket.technician_phone ? (
                                  <MaskedPhoneDisplay phone={ticket.technician_phone} size="sm" />
                                ) : (
                                  '-'
                                )}
                              </div>
                            </div>
                          ) : (
                            <span className="text-[0.74rem] text-muted">Not Deputed</span>
                          )}
                        </td>

                        <td className="px-3 py-2">
                          {renderActions(ticket, nextSt)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
          </WorkspaceDataTable>

          {/* Standard Bottom Page Navigation */}
          <StandardTablePagination
            style={{ '--accent-color': 'var(--spc-view-action, var(--accent-color))' }}
            currentPage={displayPage}
            totalRecords={filteredTickets.length}
            pageSize={pageSize === 'All' ? 100000 : Number(pageSize)}
            onPageChange={setCurrentPage}
            onPageSizeChange={(newSize) => {
              setPageSize(newSize);
              setCurrentPage(1);
            }}
          />
        </div>
      )}

      {/* VIEW 3: END CUSTOMERS DIRECTORY */}
      {viewMode === 'customers' && (
        <EndCustomerMasterModule
          tenantId={tenantId}
          userRole={userRole}
          userName={userName}
          onNavigateToComplaints={(cust) => {
            setViewMode('pipeline');
            setCreateForm(prev => ({
              ...prev,
              complaint_type: 'END_CUSTOMER',
              customer_id: cust.id,
              customer_name: cust.full_name,
              customer_phone: cust.mobile_1
            }));
            setShowCreateModal(true);
          }}
        />
      )}

      {/* MODAL 1: Log Complaint Ticket Modal */}
      {showCreateModal && (
        <div className="crm-saas-modal-backdrop z-[9999]">
          <div className="crm-saas-modal w-full max-w-[620px] max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-0 border-b border-solid border-line flex justify-between items-center">
              <div className="flex items-center gap-2">
                <AlertTriangle size={18} className="text-red-600 dark:text-red-400 shrink-0" />
                <h3 className="m-0 text-base font-extrabold text-ink">
                  Log New Complaint Ticket (C01)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="bg-transparent border-0 text-muted hover:text-ink cursor-pointer p-1 rounded-lg hover:bg-raised transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleCreateTicket} className="p-5 overflow-y-auto flex flex-col gap-4">
              {/* Dual Selector: Channel Partner vs End Customer */}
              <div className="bg-canvas p-3 rounded-lg border border-solid border-line">
                <label className="block text-[0.74rem] font-bold text-muted mb-2">
                  Complaint Raised By:
                </label>
                <div className="flex gap-5 flex-wrap">
                  <label className="flex items-center gap-1.5 text-[0.82rem] text-ink cursor-pointer">
                    <input
                      type="radio"
                      name="comp_type"
                      checked={createForm.complaint_type === 'CHANNEL_PARTNER'}
                      onChange={() => setCreateForm({ ...createForm, complaint_type: 'CHANNEL_PARTNER' })}
                      className="border-0"
                    />
                    <span>🏢 Channel Partner (Dealer / Distributor)</span>
                  </label>
                  <label className="flex items-center gap-1.5 text-[0.82rem] text-ink cursor-pointer">
                    <input
                      type="radio"
                      name="comp_type"
                      checked={createForm.complaint_type === 'END_CUSTOMER'}
                      onChange={() => setCreateForm({ ...createForm, complaint_type: 'END_CUSTOMER' })}
                      className="border-0"
                    />
                    <span>👤 End Customer</span>
                  </label>
                </div>
              </div>

              {/* Channel Partner Select */}
              {createForm.complaint_type === 'CHANNEL_PARTNER' ? (
                <div>
                  <SearchablePartySelect
                    parties={parties}
                    selectedId={createForm.party_id}
                    onChange={val => setCreateForm(prev => ({ ...prev, party_id: val }))}
                    label="Select Channel Partner"
                    required
                    placeholder="Search Distributor or Dealer..."
                  />
                </div>
              ) : (
                /* End Customer Select / Register */
                <div>
                  <div className="flex justify-between items-center mb-1">
                    <label className="text-[0.74rem] font-semibold text-muted">
                      Select Registered End Customer <span className="text-red-500">*</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowRegisterCustomerModal(true)}
                      className="bg-transparent border-0 text-accent hover:underline text-[0.75rem] font-bold cursor-pointer p-0"
                    >
                      + Register New Customer
                    </button>
                  </div>
                  <select
                    value={createForm.customer_id}
                    onChange={e => {
                      const cust = endCustomers.find(c => c.id === e.target.value);
                      if (cust) {
                        setCreateForm(prev => ({
                          ...prev,
                          customer_id: cust.id,
                          customer_name: cust.full_name,
                          customer_phone: cust.mobile_1,
                          party_id: cust.linked_party_id || ''
                        }));
                      }
                    }}
                    className="w-full px-2.5 py-2 bg-canvas border border-solid border-line rounded-md text-ink text-[0.82rem] outline-none focus:border-accent transition"
                  >
                    <option value="">-- Choose End Customer --</option>
                    {endCustomers.map(c => (
                      <option key={c.id} value={c.id}>
                        {c.full_name} ({c.mobile_1}) - {c.district_name} [Dealer: {c.linked_party_name || 'Direct'}]
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* 8 Categories */}
              <div>
                <label className="block text-[0.74rem] font-semibold text-muted mb-1">
                  Complaint Category (8 Categories) <span className="text-red-500">*</span>
                </label>
                <select
                  value={createForm.category}
                  onChange={e => {
                    const catObj = DEFAULT_CATEGORIES.find(c => c.id === e.target.value);
                    setCreateForm(prev => ({
                      ...prev,
                      category: e.target.value,
                      assigned_department: catObj?.dept || prev.assigned_department
                    }));
                  }}
                  className="w-full px-2.5 py-2 bg-canvas border border-solid border-line rounded-md text-ink text-[0.82rem] outline-none focus:border-accent transition"
                >
                  {DEFAULT_CATEGORIES.map(c => (
                    <option key={c.id} value={c.id}>{c.label} (SLA: {c.sla})</option>
                  ))}
                </select>
              </div>

              {/* Priority & Assigned Department */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[0.74rem] font-semibold text-muted mb-1">
                    Priority
                  </label>
                  <select
                    value={createForm.priority}
                    onChange={e => setCreateForm({ ...createForm, priority: e.target.value })}
                    className="w-full px-2.5 py-2 bg-canvas border border-solid border-line rounded-md text-ink text-[0.82rem] outline-none focus:border-accent transition"
                  >
                    <option value="CRITICAL">🔴 Critical (P1)</option>
                    <option value="HIGH">🟠 High (P2)</option>
                    <option value="MEDIUM">🟡 Medium (P3)</option>
                    <option value="LOW">🟢 Low (P4)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[0.74rem] font-semibold text-muted mb-1">
                    Assigned Department
                  </label>
                  <select
                    value={createForm.assigned_department}
                    onChange={e => setCreateForm({ ...createForm, assigned_department: e.target.value })}
                    className="w-full px-2.5 py-2 bg-canvas border border-solid border-line rounded-md text-ink text-[0.82rem] outline-none focus:border-accent transition"
                  >
                    {DEPARTMENTS.map(d => (
                      <option key={d.id} value={d.id}>{d.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Issue Description */}
              <div>
                <label className="block text-[0.74rem] font-semibold text-muted mb-1">
                  Issue Description &amp; Problem Details <span className="text-red-500">*</span>
                </label>
                <textarea
                  rows={3}
                  required
                  placeholder="Describe the complaint in detail..."
                  value={createForm.issue_description}
                  onChange={e => setCreateForm({ ...createForm, issue_description: e.target.value })}
                  className="w-full px-2.5 py-2 bg-canvas border border-solid border-line rounded-md text-ink text-[0.82rem] outline-none focus:border-accent transition resize-y"
                />
              </div>

              {/* Footer */}
              <div className="flex justify-end gap-3 pt-3 border-0 border-t border-solid border-line">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded-md bg-canvas hover:bg-raised border border-solid border-line text-ink cursor-pointer text-[0.82rem] font-semibold transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 rounded-md bg-[var(--spc-view-danger-fill)] border-0 text-white font-bold text-[0.84rem] cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 hover:opacity-95 transition"
                >
                  {submitting ? 'Logging...' : 'Create Ticket'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: Register End Customer Modal */}
      <RegisterEndCustomerModal
        isOpen={showRegisterCustomerModal}
        onClose={() => setShowRegisterCustomerModal(false)}
        parties={parties}
        tenantId={tenantId}
        onSuccess={newCustomer => {
          setEndCustomers(prev => [newCustomer, ...prev]);
          setCreateForm(prev => ({
            ...prev,
            complaint_type: 'END_CUSTOMER',
            customer_id: newCustomer.id,
            customer_name: newCustomer.full_name,
            customer_phone: newCustomer.mobile_1,
            party_id: newCustomer.linked_party_id || ''
          }));
        }}
      />

      {/* MODAL 3: Complaint Stage Action Modal */}
      <ComplaintStageActionModal
        isOpen={stageActionModal.isOpen}
        onClose={() => setStageActionModal({ isOpen: false, ticket: null, targetStage: null })}
        ticket={stageActionModal.ticket}
        targetStage={stageActionModal.targetStage}
        teamMembers={teamMembers}
        userName={userName}
        userId={userId}
        onSuccess={handleStageActionSuccess}
      />

      {/* MODAL 4: Complaint Stage History Audit Modal */}
      <ComplaintStageHistoryModal
        isOpen={stageHistoryModal.isOpen}
        onClose={() => setStageHistoryModal({ isOpen: false, ticket: null })}
        ticket={stageHistoryModal.ticket}
      />
    </div>
  );
}
