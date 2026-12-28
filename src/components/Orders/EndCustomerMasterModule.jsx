'use client';

import styles from '@/components/Sales/SalesWorkspace.module.css';
import MobileTableView, { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import MobileCopyId from '@/components/common/MobileCopyId';
import UniversalFilterBar, { UFB_SELECT_CLASS, UFB_BTN_CLASS } from '@/components/common/UniversalFilterBar';
import { usePathname, useSearchParams } from 'next/navigation';
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Users, Search, Plus, RefreshCw, Filter, ShieldCheck, AlertCircle,
  Clock, Download, Eye, Phone, MapPin, Building2, Package, FileText,
  ExternalLink, Calendar, CheckCircle2, AlertTriangle, X, Wrench,
  ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Copy, Check, ChevronDown, Upload,
  Pencil, Trash2, Link2, ClipboardCheck, TrendingUp
} from 'lucide-react';
import { getEndCustomers, getEndCustomerTransferContext, deleteEndCustomer } from '@/app/actions/endCustomers';
import {
  getPartySalePortalOverview,
  approvePartySubmission,
  bulkApprovePartySubmissions,
  rejectPartySubmission
} from '@/app/actions/partySalePortal';
import { getPartyList } from '@/app/actions/partyMaster';
import { getComplaintsTickets } from '@/app/actions/orderFulfillment';
import { getStatesCentral } from '@/app/actions/centralLocationMaster';
import RegisterEndCustomerModal from './modals/RegisterEndCustomerModal';
import PartySaleLinksPanel from './PartySaleLinksPanel';
import PartyDailyTrackerPanel from './PartyDailyTrackerPanel';
import useTableColumnResize, { ColumnResizer } from '@/utils/tableColumnResize';
import MaskedPhoneDisplay from '@/components/common/MaskedPhoneDisplay';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import ImportEndCustomersModal from './modals/ImportEndCustomersModal';
import { downloadEndCustomerFile, exportEndCustomerRows, partyCode } from '@/utils/endCustomerTransfer';
import { getSubItemPermissions } from '@/utils/permissionUtils';
import { matchesEntityBranchScope } from '@/utils/branchAccess';

function TransferDropdown({ label, icon: Icon, disabled, items }) {
  return <details name="end-customer-transfer" className="relative"
    onKeyDown={event => { if (event.key === 'Escape') event.currentTarget.open = false; }}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false; }}>
    <summary aria-disabled={disabled} onClick={event => { if (disabled) event.preventDefault(); }}
      className={`list-none flex items-center gap-1.5 px-3.5 py-2 bg-canvas border border-solid border-line rounded-lg text-muted hover:text-ink text-[0.82rem] font-semibold transition ${disabled ? 'cursor-not-allowed opacity-55' : 'cursor-pointer'}`}>
      <Icon size={14} />{label}<ChevronDown size={14} />
    </summary>
    <div className="absolute top-[calc(100%+5px)] right-0 min-w-[235px] z-40 bg-surface border border-solid border-line rounded-lg p-1 shadow-[0_8px_24px_rgba(0,0,0,0.15)]">
      {items.map(item => <button key={item.label} type="button" disabled={disabled} onClick={event => {
        event.currentTarget.closest('details').open = false;
        item.onClick();
      }} className="block w-full p-2.5 border-0 rounded-[5px] bg-surface hover:bg-raised text-ink text-left text-[0.82rem] cursor-pointer disabled:cursor-not-allowed transition-colors">{item.label}</button>)}
    </div>
  </details>;
}

function formatSlaAge(iso) {
  if (!iso) return { text: '—', overdue: false };
  const ms = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(ms) || ms < 0) return { text: 'Just now', overdue: false };
  const mins = Math.floor(ms / 60000);
  if (mins < 60) return { text: `${mins}m ago`, overdue: false };
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return { text: `${hrs}h ago`, overdue: false };
  const days = Math.floor(hrs / 24);
  return { text: `${days}d overdue`, overdue: true };
}

function formatISTDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value).slice(0, 16);
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    }).format(date);
  } catch {
    return String(value).slice(0, 16);
  }
}

const DEFAULT_COL_WIDTHS = {
  select: 44,
  customer_profile: 210,
  contact_territory: 205,
  dealer_machine: 235,
  purchase_warranty: 195,
  complaints_count: 95,
  updated_by: 165,
  actions: 145
};

const MIN_COL_WIDTHS = {
  select: 38,
  customer_profile: 165,
  contact_territory: 160,
  dealer_machine: 175,
  purchase_warranty: 155,
  complaints_count: 80,
  updated_by: 135,
  actions: 125
};

export default function EndCustomerMasterModule({
  tenantId = 'TNT00002',
  userCompany = 'New Swan Group',
  userRole = '',
  userName = '',
  moduleAccess = null,
  branchAccess = null,
  adminCompanyFilter = 'All',
  activeSectionProp = null,
  onSectionChange = null,
  onNavigateToComplaints = null
}) {
  // Granular RBAC permissions per section (backward-compatible with legacy end_customers)
  const sectionPerms = useMemo(() => {
    const full = { view: true, add: true, edit: true, delete: true };
    if (!moduleAccess) return { directory: full, approvals: full, links: full, tracker: full };
    const roleLower = String(userRole || '').trim().toLowerCase();
    const isAdminOrMaster = ['masteradmin', 'master_admin', 'admin', 'tenant_admin'].includes(roleLower) || moduleAccess?.is_master_admin === true;
    if (isAdminOrMaster) return { directory: full, approvals: full, links: full, tracker: full };
    const ch = getSubItemPermissions(moduleAccess, userRole, 'channel_ops', 'end_customers');
    const pt = getSubItemPermissions(moduleAccess, userRole, 'party', 'end_customers');
    const app = getSubItemPermissions(moduleAccess, userRole, 'channel_ops', 'end_customer_approvals');
    const lnk = getSubItemPermissions(moduleAccess, userRole, 'channel_ops', 'end_customer_party_links');
    const trk = getSubItemPermissions(moduleAccess, userRole, 'channel_ops', 'end_customer_daily_tracker');
    return {
      directory: { view: ch.view || pt.view, add: ch.add || pt.add, edit: ch.edit || pt.edit, delete: ch.delete || pt.delete },
      approvals: app,
      links: lnk,
      tracker: trk
    };
  }, [moduleAccess, userRole]);
  const effectivePerms = sectionPerms.directory;
  // Party Master and Complaints embed this directory with their own layout.
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [, section, subpage] = (pathname || '').split('/');
  const salesView = ['channel-operations', 'channel_ops'].includes(section)
    && ['end_customers', 'end_customer_approvals', 'end_customer_party_links', 'end_customer_daily_tracker'].includes(subpage || searchParams?.get('tab'));
  const permittedSections = useMemo(
    () => ['directory', 'approvals', 'links', 'tracker'].filter(k => sectionPerms[k]?.view),
    [sectionPerms]
  );
  const [activeSection, setActiveSection] = useState(() => {
    if (activeSectionProp && ['directory', 'approvals', 'links', 'tracker'].includes(activeSectionProp)) {
      return activeSectionProp;
    }
    return 'directory';
  });

  useEffect(() => {
    if (activeSectionProp && ['directory', 'approvals', 'links', 'tracker'].includes(activeSectionProp) && sectionPerms[activeSectionProp]?.view) {
      setActiveSection(activeSectionProp);
    } else if (permittedSections.length > 0 && !permittedSections.includes(activeSection)) {
      setActiveSection(permittedSections[0]);
    }
  }, [activeSectionProp, sectionPerms, permittedSections, activeSection]);

  const switchSection = (next) => {
    if (!sectionPerms[next]?.view) return;
    setActiveSection(next);
    if (onSectionChange) onSectionChange(next);
  };
  const [portalLinks, setPortalLinks] = useState([]);
  const [portalSubmissions, setPortalSubmissions] = useState([]);
  const [portalWorkspaceName, setPortalWorkspaceName] = useState('');
  const [approvalStatusFilter, setApprovalStatusFilter] = useState('PENDING');
  const [approvalSearch, setApprovalSearch] = useState('');
  const [selectedPendingIds, setSelectedPendingIds] = useState([]);
  const [approvalBusyId, setApprovalBusyId] = useState('');
  const [bulkApproveBusy, setBulkApproveBusy] = useState(false);
  const [approvingSubmission, setApprovingSubmission] = useState(null);
  const [tableView, setTableView] = useTableViewPreference('Orders/EndCustomerMaster-1');
  const [customers, setCustomers] = useState([]);
  const [parties, setParties] = useState([]);
  const [tickets, setTickets] = useState([]);
  const [loading, setLoading] = useState(true);

  // Search & Filter state
  const [searchTerm, setSearchTerm] = useState('');
  const [warrantyFilter, setWarrantyFilter] = useState('ALL');
  const [dealerFilter, setDealerFilter] = useState('ALL');
  const [stateFilter, setStateFilter] = useState('ALL');

  // Pagination state (Standard Table Pagination Rule)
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

  // Modals state
  const [showRegisterModal, setShowRegisterModal] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState(null);
  const [viewingCustomer, setViewingCustomer] = useState(null);
  const [previewDoc, setPreviewDoc] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [copiedId, setCopiedId] = useState(null);
  const [importFormat, setImportFormat] = useState(null);
  const [transferBusy, setTransferBusy] = useState(false);
  const [transferError, setTransferError] = useState('');

  // Column Resizing hook
  const { colWidths, resizingCol, handleResizeStart, resetColWidth } = useTableColumnResize(
    'end_customer_master_merged_col_widths',
    DEFAULT_COL_WIDTHS,
    MIN_COL_WIDTHS
  );
  const resetWidth = salesView ? resetColWidth : undefined;
  const minTableWidth = Object.keys(DEFAULT_COL_WIDTHS).reduce((sum, key) => sum + colWidths[key], 0);

  // Load Customers, Parties, Tickets & Party Sale Portal data
  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [custList, partyRes, ticketsRes, portalRes] = await Promise.all([
        getEndCustomers(tenantId),
        getPartyList(tenantId).catch(() => ({ data: [] })),
        getComplaintsTickets(tenantId).catch(() => ({ tickets: [] })),
        getPartySalePortalOverview(tenantId).catch(() => ({ success: false }))
      ]);

      setCustomers(Array.isArray(custList) ? custList : []);
      const partyData = Array.isArray(partyRes?.data) ? partyRes.data : (Array.isArray(partyRes) ? partyRes : []);
      setParties(partyData);
      const ticketsList = Array.isArray(ticketsRes) ? ticketsRes : (Array.isArray(ticketsRes?.tickets) ? ticketsRes.tickets : []);
      setTickets(ticketsList);
      if (portalRes?.success) {
        setPortalLinks(Array.isArray(portalRes.links) ? portalRes.links : []);
        setPortalSubmissions(Array.isArray(portalRes.submissions) ? portalRes.submissions : []);
        if (portalRes.workspaceName) setPortalWorkspaceName(portalRes.workspaceName);
      }
    } catch (err) {
      console.error('Failed to load end customers:', err);
    } finally {
      setLoading(false);
    }
  }, [tenantId]);

  const [masterStates, setMasterStates] = useState([]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Load authoritative States from Location Master
  useEffect(() => {
    async function loadMasterStates() {
      try {
        const statesData = await getStatesCentral();
        if (Array.isArray(statesData) && statesData.length > 0) {
          const names = statesData.map(s => s.state_name || s.name).filter(Boolean);
          setMasterStates(names);
        }
      } catch (err) {
        console.warn('Failed to load Location Master states in EndCustomerMasterModule:', err);
      }
    }
    loadMasterStates();
  }, []);

  // Location Master synced available states for filter
  const availableStates = useMemo(() => {
    if (masterStates.length > 0) return masterStates;
    const s = new Set();
    customers.forEach(c => {
      if (c.state_name) s.add(c.state_name);
    });
    return Array.from(s).sort();
  }, [masterStates, customers]);

  // Branch-scoped parties, links & submissions for Party Sale Portal tabs
  const branchScopedParties = useMemo(() => {
    const isFiltering = adminCompanyFilter && adminCompanyFilter !== 'All';
    const hasRestrictedScope = branchAccess && Array.isArray(branchAccess.allowedBranchCodes) && !branchAccess.isAllAccess;
    if (!isFiltering && !hasRestrictedScope) return parties;
    return parties.filter(p => {
      const token = p.our_company || p.meta?.our_company || '';
      if (!token) return !isFiltering;
      return matchesEntityBranchScope(token, branchAccess, adminCompanyFilter);
    });
  }, [parties, branchAccess, adminCompanyFilter]);

  const branchScopedSubmissions = useMemo(() => {
    const isFiltering = adminCompanyFilter && adminCompanyFilter !== 'All';
    const hasRestrictedScope = branchAccess && Array.isArray(branchAccess.allowedBranchCodes) && !branchAccess.isAllAccess;
    if (!isFiltering && !hasRestrictedScope) return portalSubmissions;
    return portalSubmissions.filter(s => {
      const token = s.our_company || '';
      if (!token) return !isFiltering;
      return matchesEntityBranchScope(token, branchAccess, adminCompanyFilter);
    });
  }, [portalSubmissions, branchAccess, adminCompanyFilter]);

  const pendingApprovalsCount = useMemo(
    () => branchScopedSubmissions.filter(s => s.status === 'PENDING').length,
    [branchScopedSubmissions]
  );
  const activeLinksCount = useMemo(
    () => portalLinks.filter(l => l.is_active).length,
    [portalLinks]
  );
  const pinResetAlertsCount = useMemo(
    () => portalLinks.filter(l => Boolean(l.pin_reset_requested_at)).length,
    [portalLinks]
  );

  const filteredSubmissions = useMemo(() => {
    return branchScopedSubmissions.filter(s => {
      if (approvalStatusFilter !== 'ALL' && s.status !== approvalStatusFilter) return false;
      if (approvalSearch.trim()) {
        const q = approvalSearch.toLowerCase().trim();
        return [s.submission_code, s.full_name, s.mobile_1, s.linked_party_name, s.linked_party_code, s.product_name, s.chassis_serial_number, s.purchase_invoice_no]
          .some(v => String(v || '').toLowerCase().includes(q));
      }
      return true;
    });
  }, [branchScopedSubmissions, approvalStatusFilter, approvalSearch]);

  const handleApproveSubmission = async (sub) => {
    if (!sectionPerms.approvals.add && !sectionPerms.approvals.edit) return;
    setApprovalBusyId(sub.id);
    setTransferError('');
    try {
      const res = await approvePartySubmission(sub.id, tenantId);
      if (!res?.success) {
        setTransferError(res?.error || 'Could not approve submission.');
        return;
      }
      setSelectedPendingIds(prev => prev.filter(id => id !== sub.id));
      await loadData();
    } catch (err) {
      setTransferError(err.message || 'Could not approve submission.');
    } finally {
      setApprovalBusyId('');
    }
  };

  const handleRejectSubmission = async (sub) => {
    if (!sectionPerms.approvals.add && !sectionPerms.approvals.edit) return;
    const reason = window.prompt(`Enter rejection reason for "${sub.full_name}" (${sub.linked_party_name}):`, 'Invoice or chassis photo is unclear. Please resubmit.');
    if (!reason || !reason.trim()) return;
    setApprovalBusyId(sub.id);
    setTransferError('');
    try {
      const res = await rejectPartySubmission(sub.id, tenantId, reason.trim());
      if (!res?.success) {
        setTransferError(res?.error || 'Could not reject submission.');
        return;
      }
      setSelectedPendingIds(prev => prev.filter(id => id !== sub.id));
      await loadData();
    } catch (err) {
      setTransferError(err.message || 'Could not reject submission.');
    } finally {
      setApprovalBusyId('');
    }
  };

  const handleBulkApprove = async () => {
    if (!selectedPendingIds.length || bulkApproveBusy) return;
    if (!window.confirm(`Approve ${selectedPendingIds.length} selected pending submissions into End Customer Master?`)) return;
    setBulkApproveBusy(true);
    setTransferError('');
    try {
      const res = await bulkApprovePartySubmissions(selectedPendingIds, tenantId);
      if (!res?.success) setTransferError(res?.error || 'Bulk approve failed.');
      else if (res.failed?.length) {
        setTransferError(`Approved ${res.approvedCount}; ${res.failed.length} failed (${res.failed[0].error}).`);
      }
      setSelectedPendingIds([]);
      await loadData();
    } catch (err) {
      setTransferError(err.message || 'Bulk approve failed.');
    } finally {
      setBulkApproveBusy(false);
    }
  };

  // Branch-scoped customers (synced with top header All Branches filter)
  const scopedCustomers = useMemo(() => {
    const isFiltering = adminCompanyFilter && adminCompanyFilter !== 'All';
    const hasRestrictedScope = branchAccess && Array.isArray(branchAccess.allowedBranchCodes) && !branchAccess.isAllAccess;
    if (!isFiltering && !hasRestrictedScope) return customers;
    return customers.filter(c => {
      const token = c.our_company || '';
      if (!token) return !isFiltering;
      return matchesEntityBranchScope(token, branchAccess, adminCompanyFilter);
    });
  }, [customers, branchAccess, adminCompanyFilter]);

  // Helper to count customer complaints
  const getCustomerComplaints = useCallback((customer) => {
    return tickets.filter(t =>
      String(t.customer_id) === String(customer.id) ||
      (t.chassis_serial_number && customer.chassis_serial_number && t.chassis_serial_number.toLowerCase() === customer.chassis_serial_number.toLowerCase())
    );
  }, [tickets]);

  // KPI summary counts
  const kpiCounts = useMemo(() => {
    let active = 0;
    let expiringSoon = 0;
    let expired = 0;
    let withComplaints = 0;
    scopedCustomers.forEach(c => {
      const st = c.warranty_info?.status;
      if (st === 'ACTIVE') active++;
      else if (st === 'EXPIRING_SOON') expiringSoon++;
      else if (st === 'EXPIRED') expired++;
      if (getCustomerComplaints(c).length > 0) withComplaints++;
    });
    return { total: scopedCustomers.length, active, expiringSoon, expired, withComplaints };
  }, [scopedCustomers, getCustomerComplaints]);

  // Filtered customers
  const filteredCustomers = useMemo(() => {
    let result = [...scopedCustomers];

    if (searchTerm && searchTerm.trim()) {
      const q = searchTerm.toLowerCase().trim();
      result = result.filter(c => {
        const fields = [
          c.customer_code, c.full_name, c.mobile_1, c.mobile_2,
          c.alternate_mobile_1, c.alternate_mobile_2, c.email_1, c.alternate_email_1,
          c.chassis_serial_number, c.linked_party_name, c.linked_party_code,
          c.district_name, c.state_name, c.block_area_name, c.pin_code,
          c.purchase_invoice_no, c.product_name, c.our_company
        ];
        return fields.some(val => String(val || '').toLowerCase().includes(q));
      });
    }

    if (warrantyFilter !== 'ALL') {
      result = result.filter(c => c.warranty_info?.status === warrantyFilter);
    }

    if (dealerFilter !== 'ALL') {
      result = result.filter(c => c.linked_party_id === dealerFilter || c.linked_party_code === dealerFilter);
    }

    if (stateFilter !== 'ALL') {
      result = result.filter(c => c.state_name === stateFilter);
    }

    return result;
  }, [scopedCustomers, searchTerm, warrantyFilter, dealerFilter, stateFilter]);

  const hasActiveFilters = Boolean(searchTerm.trim() || warrantyFilter !== 'ALL' || dealerFilter !== 'ALL' || stateFilter !== 'ALL');

  const clearAllFilters = () => {
    setSearchTerm('');
    setWarrantyFilter('ALL');
    setDealerFilter('ALL');
    setStateFilter('ALL');
  };

  // Reset to page 1 on filter/search change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, warrantyFilter, dealerFilter, stateFilter, pageSize]);

  // Pagination calculation
  const totalRecords = filteredCustomers.length;
  const totalPages = Math.ceil(totalRecords / pageSize) || 1;
  const paginatedCustomers = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredCustomers.slice(start, start + pageSize);
  }, [filteredCustomers, currentPage, pageSize]);

  const fromRecord = totalRecords === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const toRecord = Math.min(currentPage * pageSize, totalRecords);

  // Copy helper
  const handleCopy = (text, id) => {
    if (navigator?.clipboard) {
      navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    }
  };

  // Safe document opener (avoids Chrome/Edge top-level data: URL blocking)
  const openDocumentSafely = (url, title) => {
    if (!url) return;
    if (/^https?:\/\//i.test(url)) {
      window.open(url, '_blank', 'noopener,noreferrer');
      return;
    }
    if (url.startsWith('data:application/pdf')) {
      try {
        const [header, b64] = url.split(',');
        const mime = (header.match(/:(.*?);/) || [])[1] || 'application/pdf';
        const binary = atob(b64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        const blobUrl = URL.createObjectURL(new Blob([bytes], { type: mime }));
        window.open(blobUrl, '_blank', 'noopener,noreferrer');
        setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
        return;
      } catch (_) {}
    }
    setPreviewDoc({ url, title });
  };

  const handleDeleteCustomer = async (cust) => {
    if (!effectivePerms.delete || !cust?.id || deletingId) return;
    const confirmed = window.confirm(`Delete end customer "${cust.full_name || cust.customer_code}"? This cannot be undone.`);
    if (!confirmed) return;
    setDeletingId(cust.id);
    setTransferError('');
    try {
      const res = await deleteEndCustomer(cust.id, tenantId);
      if (!res?.success) {
        setTransferError(res?.error || 'Could not delete customer.');
        return;
      }
      if (viewingCustomer?.id === cust.id) setViewingCustomer(null);
      await loadData();
    } catch (err) {
      setTransferError(err.message || 'Could not delete customer.');
    } finally {
      setDeletingId(null);
    }
  };

  const handleDownload = async (format, template = false) => {
    if (transferBusy || (!template && !filteredCustomers.length)) return;
    setTransferBusy(true);
    setTransferError('');
    try {
      const context = await getEndCustomerTransferContext(tenantId);
      if (!context.success) throw new Error(context.error);
      const exportRows = template ? [] : exportEndCustomerRows(filteredCustomers, customer => getCustomerComplaints(customer).length)
        .map((row, index) => ({ ...row, product_sku: row.product_sku || context.products.find(product => product.id === filteredCustomers[index].product_id)?.sku || '' }));
      await downloadEndCustomerFile(format, exportRows, { ...context, template });
    } catch (err) {
      setTransferError(err.message || 'File could not be downloaded. Please retry.');
    } finally {
      setTransferBusy(false);
    }
  };

  return (
    <div data-spc-module-theme={salesView || undefined}
      className={salesView ? `${styles.workspace} flex flex-col gap-3` : 'flex flex-col gap-3 p-3 sm:p-4'}>
      {activeSection !== 'directory' && (
        <div className="flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="h-9 px-3 bg-surface border border-solid border-line rounded-lg text-muted hover:text-ink text-[13px] font-semibold inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </button>
          {effectivePerms.add && (
            <button
              type="button"
              onClick={() => {
                setEditingCustomer(null);
                setApprovingSubmission(null);
                setShowRegisterModal(true);
              }}
              className="h-9 border-0 px-3.5 bg-blue-600 hover:bg-blue-700 rounded-lg text-white text-[13px] font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-xs transition"
            >
              <Plus size={15} />
              <span>Register End Customer</span>
            </button>
          )}
        </div>
      )}

      {/* 4 Clean Internal Workspace Tabs — mobile only (desktop already lists all 4 in sidebar under End Customer Master) */}
      <div className="md:hidden crm-saas-card p-1">
        <div role="tablist" aria-label="End Customer Master sections" className="flex flex-nowrap overflow-x-auto no-scrollbar items-center gap-1 bg-raised rounded-xl border border-solid border-line p-[3px]">
          {sectionPerms.directory.view && (
            <button
              type="button"
              role="tab"
              aria-selected={activeSection === 'directory'}
              onClick={() => switchSection('directory')}
              className={`flex-1 min-w-[160px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border-0 text-xs font-semibold cursor-pointer transition whitespace-nowrap ${
                activeSection === 'directory' ? 'bg-blue-600 text-white shadow-xs' : 'bg-transparent text-muted hover:text-ink hover:bg-surface'
              }`}
            >
              <Users size={13} />
              <span>Registered End Customers</span>
              <span className={`px-1.5 py-0.5 rounded-full text-[10.5px] font-bold tabular-nums ${activeSection === 'directory' ? 'bg-white/25 text-white' : 'bg-canvas text-muted'}`}>
                {scopedCustomers.length}
              </span>
            </button>
          )}

          {sectionPerms.approvals.view && (
            <button
              type="button"
              role="tab"
              aria-selected={activeSection === 'approvals'}
              onClick={() => switchSection('approvals')}
              className={`flex-1 min-w-[160px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border-0 text-xs font-semibold cursor-pointer transition whitespace-nowrap ${
                activeSection === 'approvals' ? 'bg-amber-600 text-white shadow-xs' : 'bg-transparent text-muted hover:text-ink hover:bg-surface'
              }`}
            >
              <ClipboardCheck size={13} />
              <span>Pending Party Approvals</span>
              <span className={`px-1.5 py-0.5 rounded-full text-[10.5px] font-bold tabular-nums ${
                activeSection === 'approvals' ? 'bg-white/25 text-white' : pendingApprovalsCount > 0 ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300' : 'bg-canvas text-muted'
              }`}>
                {pendingApprovalsCount}
              </span>
            </button>
          )}

          {sectionPerms.links.view && (
            <button
              type="button"
              role="tab"
              aria-selected={activeSection === 'links'}
              onClick={() => switchSection('links')}
              className={`flex-1 min-w-[150px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border-0 text-xs font-semibold cursor-pointer transition whitespace-nowrap ${
                activeSection === 'links' ? 'bg-emerald-600 text-white shadow-xs' : 'bg-transparent text-muted hover:text-ink hover:bg-surface'
              }`}
            >
              <Link2 size={13} />
              <span>Party Sale Links</span>
              <span className={`px-1.5 py-0.5 rounded-full text-[10.5px] font-bold tabular-nums ${activeSection === 'links' ? 'bg-white/25 text-white' : 'bg-canvas text-muted'}`}>
                {activeLinksCount}
              </span>
              {pinResetAlertsCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-extrabold bg-red-600 text-white tabular-nums" title="PIN Reset Requests">
                  {pinResetAlertsCount} PIN!
                </span>
              )}
            </button>
          )}

          {sectionPerms.tracker.view && (
            <button
              type="button"
              role="tab"
              aria-selected={activeSection === 'tracker'}
              onClick={() => switchSection('tracker')}
              className={`flex-1 min-w-[150px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border-0 text-xs font-semibold cursor-pointer transition whitespace-nowrap ${
                activeSection === 'tracker' ? 'bg-violet-600 text-white shadow-xs' : 'bg-transparent text-muted hover:text-ink hover:bg-surface'
              }`}
            >
              <TrendingUp size={13} />
              <span>Daily Party Tracker</span>
            </button>
          )}
        </div>
      </div>

      {transferBusy && <p role="status" className="m-0 text-muted text-xs">Preparing download…</p>}
      {transferError && <p role="alert" className="m-0 text-red-500 text-xs">{transferError}</p>}

      {activeSection === 'approvals' && (
        <div className="flex flex-col gap-3">
          <UniversalFilterBar
            className="mb-0"
            searchValue={approvalSearch}
            onSearchChange={setApprovalSearch}
            searchPlaceholder="Search Sub ID, Customer, Party, Chassis..."
            searchAriaLabel="Search pending party submissions"
            filterSheetTitle="Submission Filters"
            activeFilterCount={approvalStatusFilter !== 'PENDING' ? 1 : 0}
            onReset={() => { setApprovalSearch(''); setApprovalStatusFilter('PENDING'); setSelectedPendingIds([]); }}
            filters={
              <div className="flex items-center gap-1.5 flex-wrap">
                {['PENDING', 'APPROVED', 'REJECTED', 'ALL'].map(st => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => { setApprovalStatusFilter(st); setSelectedPendingIds([]); }}
                    className={`h-9 px-3 rounded-lg text-xs font-semibold border border-solid cursor-pointer whitespace-nowrap transition-colors ${
                      approvalStatusFilter === st ? 'bg-blue-600 text-white border-blue-600' : 'bg-canvas text-ink border-line hover:bg-raised'
                    }`}
                  >
                    {st} ({st === 'ALL' ? branchScopedSubmissions.length : branchScopedSubmissions.filter(s => s.status === st).length})
                  </button>
                ))}
              </div>
            }
            actions={selectedPendingIds.length > 0 && (sectionPerms.approvals.add || sectionPerms.approvals.edit) ? (
              <button
                type="button"
                disabled={bulkApproveBusy}
                onClick={handleBulkApprove}
                className="h-9 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white border-0 text-xs font-bold cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                {bulkApproveBusy ? 'Approving...' : `Bulk Approve (${selectedPendingIds.length})`}
              </button>
            ) : null}
          />

          <div className="crm-saas-card overflow-hidden">
            <div className="overflow-auto max-h-[calc(100vh-340px)]">
              <table className="w-full border-collapse text-left text-[0.8rem] min-w-[1040px]">
                <thead className="sticky top-0 z-10 bg-canvas text-muted border-0 border-b border-solid border-line">
                  <tr>
                    <th className="px-2 py-2.5 w-9 text-center">
                      <input
                        type="checkbox"
                        aria-label="Select all pending submissions"
                        checked={filteredSubmissions.filter(s => s.status === 'PENDING').length > 0 && filteredSubmissions.filter(s => s.status === 'PENDING').every(s => selectedPendingIds.includes(s.id))}
                        onChange={e => {
                          const pendingIds = filteredSubmissions.filter(s => s.status === 'PENDING').map(s => s.id);
                          setSelectedPendingIds(e.target.checked ? pendingIds : []);
                        }}
                      />
                    </th>
                    <th className="px-3 py-2.5 font-semibold">Ref &amp; SLA</th>
                    <th className="px-3 py-2.5 font-semibold">Customer &amp; Contact</th>
                    <th className="px-3 py-2.5 font-semibold">Party &amp; Machine</th>
                    <th className="px-3 py-2.5 font-semibold">Purchase &amp; Proof</th>
                    <th className="px-3 py-2.5 font-semibold">Status</th>
                    <th className="px-3 py-2.5 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSubmissions.length === 0 ? (
                    <tr><td colSpan={7} className="p-12 text-center text-muted">No party submissions found for this filter.</td></tr>
                  ) : filteredSubmissions.map(sub => {
                    const sla = formatSlaAge(sub.created_at);
                    const isBusy = approvalBusyId === sub.id;
                    return (
                      <tr key={sub.id} className="border-0 border-b border-solid border-line hover:bg-raised/60">
                        <td className="px-2 py-2.5 text-center">
                          {sub.status === 'PENDING' && (
                            <input
                              type="checkbox"
                              checked={selectedPendingIds.includes(sub.id)}
                              onChange={e => {
                                setSelectedPendingIds(prev => e.target.checked ? [...prev, sub.id] : prev.filter(id => id !== sub.id));
                              }}
                            />
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          <span className="font-mono font-bold text-accent text-xs block">{sub.submission_code}</span>
                          <span className="text-[11px] text-muted block tabular-nums">{formatISTDateTime(sub.created_at)}</span>
                          {sub.status === 'PENDING' && (
                            <span className={`inline-block mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold ${
                              sla.overdue ? 'bg-red-500/15 text-red-600 dark:text-red-400' : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                            }`}>
                              {sla.text}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          <strong className="text-ink block">{sub.full_name}</strong>
                          <div className="mt-0.5">{sub.mobile_1 ? <MaskedPhoneDisplay phone={sub.mobile_1} size="sm" /> : '—'}</div>
                          <span className="text-[11px] text-muted block">{[sub.district_name, sub.state_name].filter(Boolean).join(', ')}</span>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-1 flex-wrap">
                            <strong className="text-ink text-xs">{sub.linked_party_name}</strong>
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-canvas border border-solid border-line text-muted font-bold">{sub.linked_party_type || 'Party'}</span>
                            {sub.our_company && <span className="text-[10px] font-mono text-muted">[{sub.our_company}]</span>}
                          </div>
                          <span className="text-xs text-ink block mt-0.5">{sub.product_name || '—'}</span>
                          <span className="inline-block text-[10.5px] font-mono bg-canvas border border-solid border-line rounded px-1.5 py-0.5 text-sky-600 dark:text-sky-400 font-bold mt-0.5">
                            SN: {sub.chassis_serial_number || 'N/A'}
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="text-xs text-ink font-semibold tabular-nums">{sub.purchase_date || '—'}</div>
                          {sub.purchase_invoice_no && <span className="text-[11px] text-muted block">Bill: {sub.purchase_invoice_no}</span>}
                          <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                            {sub.invoice_document_url && (
                              <button type="button" onClick={() => openDocumentSafely(sub.invoice_document_url, `Invoice - ${sub.submission_code}`)} className="px-1.5 py-0.5 bg-canvas border border-solid border-line rounded text-[10.5px] text-blue-600 cursor-pointer inline-flex items-center gap-1">
                                <FileText size={11} /> Bill
                              </button>
                            )}
                            {sub.chassis_plate_photo_url && (
                              <button type="button" onClick={() => openDocumentSafely(sub.chassis_plate_photo_url, `Chassis - ${sub.submission_code}`)} className="px-1.5 py-0.5 bg-canvas border border-solid border-line rounded text-[10.5px] text-sky-600 cursor-pointer inline-flex items-center gap-1">
                                <ExternalLink size={11} /> Chassis
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <span className={`px-2 py-0.5 rounded text-[11px] font-bold border border-solid ${
                            sub.status === 'APPROVED' ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                              : sub.status === 'REJECTED' ? 'bg-red-500/12 text-red-600 dark:text-red-400 border-red-500/30'
                              : 'bg-amber-500/12 text-amber-600 dark:text-amber-400 border-amber-500/30'
                          }`}>
                            {sub.status}
                          </span>
                          {sub.approved_customer_code && <span className="block text-[10.5px] font-mono text-emerald-600 font-bold mt-0.5">{sub.approved_customer_code}</span>}
                          {sub.rejection_reason && <span className="block text-[10.5px] text-red-500 mt-0.5 max-w-[180px]">{sub.rejection_reason}</span>}
                          {sub.reviewed_by && <span className="block text-[10px] text-muted mt-0.5">By {sub.reviewed_by}</span>}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          {sub.status === 'PENDING' && (sectionPerms.approvals.add || sectionPerms.approvals.edit) ? (
                            <div className="inline-flex items-center gap-1 flex-wrap justify-end">
                              <button type="button" disabled={isBusy} onClick={() => handleApproveSubmission(sub)} className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white border-0 text-[11px] font-bold cursor-pointer disabled:opacity-50">
                                {isBusy ? '...' : 'Approve'}
                              </button>
                              <button type="button" disabled={isBusy} onClick={() => { setApprovingSubmission(sub); setEditingCustomer(null); setShowRegisterModal(true); }} className="px-2 py-1 rounded-md bg-canvas hover:bg-raised border border-solid border-line text-amber-600 text-[11px] font-bold cursor-pointer">
                                Edit &amp; Approve
                              </button>
                              <button type="button" disabled={isBusy} onClick={() => handleRejectSubmission(sub)} className="px-2 py-1 rounded-md bg-canvas hover:bg-raised border border-solid border-line text-red-600 text-[11px] font-bold cursor-pointer">
                                Reject
                              </button>
                            </div>
                          ) : <span className="text-xs text-muted">—</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {activeSection === 'links' && sectionPerms.links.view && (
        <PartySaleLinksPanel
          tenantId={tenantId}
          workspaceName={portalWorkspaceName || userCompany}
          parties={branchScopedParties}
          links={portalLinks}
          canManage={Boolean(sectionPerms.links.add || sectionPerms.links.edit)}
          onRefresh={loadData}
        />
      )}

      {activeSection === 'tracker' && sectionPerms.tracker.view && (
        <PartyDailyTrackerPanel
          tenantId={tenantId}
          parties={branchScopedParties}
          links={portalLinks}
          submissions={branchScopedSubmissions}
        />
      )}

      {activeSection === 'directory' && (
      <div className="flex flex-col gap-2">
      {/* Unified Bar 1 + Bar 2 (matched to Complaint Management — zero wasted space) */}
      <div className="crm-saas-card px-2.5 py-1.5 flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center flex-wrap gap-2 min-w-0">
          <div className="hidden md:flex items-center gap-1.5 shrink-0">
            <div className="w-6 h-6 rounded-md bg-blue-500/12 border border-solid border-blue-500/25 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
              <Users size={13} />
            </div>
            <span className="text-[13px] font-bold text-ink whitespace-nowrap">End Customers</span>
          </div>

          <div className="md:pl-2 md:border-0 md:border-l md:border-solid md:border-line flex items-center flex-nowrap overflow-x-auto no-scrollbar max-w-full md:flex-wrap gap-1.5 text-[12px] md:text-[11.5px] tabular-nums w-full md:w-auto">
            <button
              type="button"
              onClick={() => setWarrantyFilter('ALL')}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-solid cursor-pointer font-semibold whitespace-nowrap shrink-0 transition ${
                warrantyFilter === 'ALL'
                  ? 'bg-blue-500/15 border-blue-500/45 text-blue-700 dark:text-blue-300'
                  : 'bg-sky-500/10 border-sky-500/25 text-sky-700 dark:text-sky-300 hover:bg-sky-500/15'
              }`}
            >
              Total: <strong className="tabular-nums">{kpiCounts.total}</strong>
            </button>
            <button
              type="button"
              onClick={() => setWarrantyFilter(warrantyFilter === 'ACTIVE' ? 'ALL' : 'ACTIVE')}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-solid cursor-pointer font-semibold whitespace-nowrap shrink-0 transition ${
                warrantyFilter === 'ACTIVE'
                  ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-700 dark:text-emerald-300'
                  : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/15'
              }`}
            >
              Active: <strong className="tabular-nums">{kpiCounts.active}</strong>
            </button>
            <button
              type="button"
              onClick={() => setWarrantyFilter(warrantyFilter === 'EXPIRING_SOON' ? 'ALL' : 'EXPIRING_SOON')}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-solid cursor-pointer font-semibold whitespace-nowrap shrink-0 transition ${
                warrantyFilter === 'EXPIRING_SOON'
                  ? 'bg-amber-500/20 border-amber-500/50 text-amber-700 dark:text-amber-300'
                  : 'bg-amber-500/10 border-amber-500/25 text-amber-700 dark:text-amber-300 hover:bg-amber-500/15'
              }`}
            >
              Expiring ≤30d: <strong className="tabular-nums">{kpiCounts.expiringSoon}</strong>
            </button>
            <button
              type="button"
              onClick={() => setWarrantyFilter(warrantyFilter === 'EXPIRED' ? 'ALL' : 'EXPIRED')}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-solid cursor-pointer font-semibold whitespace-nowrap shrink-0 transition ${
                warrantyFilter === 'EXPIRED'
                  ? 'bg-red-500/20 border-red-500/50 text-red-600 dark:text-red-400'
                  : 'bg-red-500/10 border-red-500/25 text-red-600 dark:text-red-400 hover:bg-red-500/15'
              }`}
            >
              Expired: <strong className="tabular-nums">{kpiCounts.expired}</strong>
            </button>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-raised border border-solid border-line text-muted font-semibold whitespace-nowrap shrink-0">
              Complaints: <strong className="tabular-nums text-ink">{kpiCounts.withComplaints}</strong>
            </span>
          </div>
        </div>

        <div className="flex items-center flex-wrap gap-1.5 w-full md:w-auto md:ml-auto shrink-0">
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="px-2.5 py-1 bg-surface border border-solid border-line rounded-lg text-ink hover:bg-raised inline-flex items-center gap-1 text-xs font-semibold transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap"
          >
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </button>
          <TransferDropdown label={transferBusy ? 'Preparing…' : 'Export'} icon={Download} disabled={transferBusy || !filteredCustomers.length} items={[
            { label: 'Export CSV (.csv)', onClick: () => handleDownload('csv') },
            { label: 'Export Excel (.xlsx)', onClick: () => handleDownload('xlsx') }
          ]} />
          <TransferDropdown label="Import" icon={Upload} disabled={transferBusy} items={[
            ...(effectivePerms.add ? [
              { label: 'Import CSV (.csv)', onClick: () => { setTransferError(''); setImportFormat('csv'); } },
              { label: 'Import Excel (.xlsx)', onClick: () => { setTransferError(''); setImportFormat('xlsx'); } },
            ] : []),
            { label: 'Download CSV Template', onClick: () => handleDownload('csv', true) },
            { label: 'Download Excel Template', onClick: () => handleDownload('xlsx', true) }
          ]} />
          <TableViewToggle view={tableView} onChange={setTableView} style={{ marginLeft: 0 }} />
          {effectivePerms.add && (
            <button
              type="button"
              onClick={() => {
                setEditingCustomer(null);
                setApprovingSubmission(null);
                setShowRegisterModal(true);
              }}
              className="border-0 px-3 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white inline-flex items-center gap-1 cursor-pointer text-xs font-semibold shadow-xs transition whitespace-nowrap"
            >
              <Plus size={13} />
              <span>Register End Customer</span>
            </button>
          )}
        </div>
      </div>

      {/* Embedded Universal Search & Filter Bar */}
      <UniversalFilterBar
        className={salesView ? `${styles.filters} mb-0` : 'mb-0'}
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Search Customer ID, Name, Mobile, Chassis, Dealer..."
        searchAriaLabel="Search end customers"
        filterSheetTitle="End Customer Filters"
        activeFilterCount={
          (warrantyFilter !== 'ALL' ? 1 : 0) +
          (dealerFilter !== 'ALL' ? 1 : 0) +
          (stateFilter !== 'ALL' ? 1 : 0)
        }
        onReset={hasActiveFilters ? clearAllFilters : undefined}
        showResetAlways={true}
        resetLabel="Reset"
        filters={
          <>
            <select
              aria-label="Warranty status"
              value={warrantyFilter}
              onChange={e => setWarrantyFilter(e.target.value)}
              className={UFB_SELECT_CLASS}
            >
              <option value="ALL">All Warranties</option>
              <option value="ACTIVE">Active Warranty</option>
              <option value="EXPIRING_SOON">Expiring Soon (30 Days)</option>
              <option value="EXPIRED">Out of Warranty (Expired)</option>
              <option value="UNKNOWN">Unknown / No Date</option>
            </select>

            <select
              aria-label="Dealer"
              value={dealerFilter}
              onChange={e => setDealerFilter(e.target.value)}
              className={`${UFB_SELECT_CLASS} sm:max-w-[210px] truncate`}
            >
              <option value="ALL">All Channel Dealers</option>
              {parties.map(p => {
                const code = partyCode(p);
                return (
                  <option key={p.id || code} value={p.id || code}>
                    {p.firm_name || p.name}{code ? ` [${code}]` : ''}
                  </option>
                );
              })}
            </select>

            {availableStates.length > 0 && (
              <select
                aria-label="State"
                value={stateFilter}
                onChange={e => setStateFilter(e.target.value)}
                className={UFB_SELECT_CLASS}
              >
                <option value="ALL">All States</option>
                {availableStates.map(st => (
                  <option key={st} value={st}>{st}</option>
                ))}
              </select>
            )}
          </>
        }
        mobileMoreItems={[
          { key: 'refresh', label: 'Refresh', icon: RefreshCw, disabled: loading, onClick: loadData },
          { key: 'export_csv', label: 'Export CSV (.csv)', icon: Download, disabled: transferBusy || !filteredCustomers.length, onClick: () => handleDownload('csv') },
          { key: 'export_xlsx', label: 'Export Excel (.xlsx)', icon: Download, disabled: transferBusy || !filteredCustomers.length, onClick: () => handleDownload('xlsx') },
          ...(effectivePerms.add ? [
            { key: 'import_csv', label: 'Import CSV (.csv)', icon: Upload, disabled: transferBusy, onClick: () => { setTransferError(''); setImportFormat('csv'); } },
            { key: 'import_xlsx', label: 'Import Excel (.xlsx)', icon: Upload, disabled: transferBusy, onClick: () => { setTransferError(''); setImportFormat('xlsx'); } },
          ] : []),
        ]}
      />

      {/* Grid Container with Sticky Header & Column Resizing */}
      <div className="crm-saas-card min-w-0 overflow-hidden flex flex-col">
        <div className={salesView ? `${styles.viewport} overflow-auto max-h-[calc(100vh-260px)]` : 'overflow-auto max-h-[calc(100vh-260px)]'}>
          <MobileTableView id="Orders/EndCustomerMaster-1" view={tableView} hideToggle={true}>
          <table
            data-column-resize-managed={salesView ? "true" : undefined}
            style={salesView ? { minWidth: minTableWidth } : undefined}
            className="w-full border-collapse text-left text-[0.83rem] table-fixed"
          >
            <thead className="sticky top-0 z-10 bg-surface shadow-[inset_0_-1px_0_var(--border-light)]">
              <tr className="bg-canvas text-muted">
                {/* # */}
                <th style={{ width: `${colWidths.select}px`, minWidth: `${MIN_COL_WIDTHS.select}px` }} className="px-2 py-3 text-center relative font-semibold">
                  #
                  <ColumnResizer colKey="select" onResizeStart={handleResizeStart} onReset={resetWidth} isResizing={resizingCol === 'select'} />
                </th>

                {/* Customer Profile (ID + Name + Company + Email) */}
                <th style={{ width: `${colWidths.customer_profile}px`, minWidth: `${MIN_COL_WIDTHS.customer_profile}px` }} className="px-3 py-3 relative font-semibold">
                  Customer Profile
                  <ColumnResizer colKey="customer_profile" onResizeStart={handleResizeStart} onReset={resetWidth} isResizing={resizingCol === 'customer_profile'} />
                </th>

                {/* Contact & Territory */}
                <th style={{ width: `${colWidths.contact_territory}px`, minWidth: `${MIN_COL_WIDTHS.contact_territory}px` }} className="px-3 py-3 relative font-semibold">
                  Contact &amp; Territory
                  <ColumnResizer colKey="contact_territory" onResizeStart={handleResizeStart} onReset={resetWidth} isResizing={resizingCol === 'contact_territory'} />
                </th>

                {/* Dealer & Machine */}
                <th style={{ width: `${colWidths.dealer_machine}px`, minWidth: `${MIN_COL_WIDTHS.dealer_machine}px` }} className="px-3 py-3 relative font-semibold">
                  Dealer &amp; Machine
                  <ColumnResizer colKey="dealer_machine" onResizeStart={handleResizeStart} onReset={resetWidth} isResizing={resizingCol === 'dealer_machine'} />
                </th>

                {/* Purchase & Warranty */}
                <th style={{ width: `${colWidths.purchase_warranty}px`, minWidth: `${MIN_COL_WIDTHS.purchase_warranty}px` }} className="px-3 py-3 relative font-semibold">
                  Purchase &amp; Warranty
                  <ColumnResizer colKey="purchase_warranty" onResizeStart={handleResizeStart} onReset={resetWidth} isResizing={resizingCol === 'purchase_warranty'} />
                </th>

                {/* Service Count */}
                <th style={{ width: `${colWidths.complaints_count}px`, minWidth: `${MIN_COL_WIDTHS.complaints_count}px` }} className="px-3 py-3 relative text-center font-semibold">
                  Service
                  <ColumnResizer colKey="complaints_count" onResizeStart={handleResizeStart} onReset={resetWidth} isResizing={resizingCol === 'complaints_count'} />
                </th>

                {/* Updated By (Employee Name + IST Timestamp) */}
                <th style={{ width: `${colWidths.updated_by}px`, minWidth: `${MIN_COL_WIDTHS.updated_by}px` }} className="px-3 py-3 relative font-semibold">
                  Updated By
                  <ColumnResizer colKey="updated_by" onResizeStart={handleResizeStart} onReset={resetWidth} isResizing={resizingCol === 'updated_by'} />
                </th>

                {/* Actions */}
                <th style={{ width: `${colWidths.actions}px`, minWidth: `${MIN_COL_WIDTHS.actions}px` }} className="px-3 py-3 relative text-center font-semibold">
                  Action
                  <ColumnResizer colKey="actions" onResizeStart={handleResizeStart} onReset={resetWidth} isResizing={resizingCol === 'actions'} />
                </th>
              </tr>
            </thead>

            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={8} className="p-14 text-center text-muted">
                    <RefreshCw size={24} className="animate-spin mx-auto mb-2.5 text-blue-600 dark:text-blue-400" />
                    Loading End Customer directory...
                  </td>
                </tr>
              ) : paginatedCustomers.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-14 text-center text-muted">
                    <Users size={32} className="mx-auto mb-2 opacity-40" />
                    <strong className="block text-[0.95rem] text-ink">No End Customers Found</strong>
                    <span className="text-[0.8rem]">Click "+ Register End Customer" to add your first machine owner.</span>
                  </td>
                </tr>
              ) : (
                paginatedCustomers.map((cust, idx) => {
                  const custComplaints = getCustomerComplaints(cust);
                  const wInfo = cust.warranty_info || {};
                  const isExp = wInfo.status === 'EXPIRED';
                  const isSoon = wInfo.status === 'EXPIRING_SOON';
                  const isAct = wInfo.status === 'ACTIVE';
                  const actorLabel = cust.updated_by || cust.created_by || 'System';
                  const updatedTs = formatISTDateTime(cust.updated_at || cust.created_at);

                  return (
                    <tr
                      key={cust.id || cust.customer_code || idx}
                      className="border-0 border-b border-solid border-line hover:bg-raised/60 transition-colors"
                    >
                      {/* # Sequence */}
                      <td className="px-2 py-2.5 text-center text-muted text-[0.78rem] tabular-nums">
                        {(currentPage - 1) * pageSize + idx + 1}
                      </td>

                      {/* Customer Profile (ID + Company + Name + Email) */}
                      <td className="px-3 py-2.5">
                        <div className="md:hidden mb-0.5">
                          <MobileCopyId value={cust.customer_code} className="text-accent" />
                        </div>
                        <div className="hidden md:flex items-center gap-1 flex-wrap">
                          <span className="font-bold text-accent font-mono text-[0.76rem] tabular-nums">
                            {cust.customer_code}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopy(cust.customer_code, cust.id)}
                            title="Copy Universal Code"
                            className={`bg-transparent border-0 cursor-pointer p-0.5 flex items-center transition-colors ${copiedId === cust.id ? 'text-emerald-500' : 'text-muted hover:text-ink'}`}
                          >
                            {copiedId === cust.id ? <Check size={11} /> : <Copy size={11} />}
                          </button>
                          {cust.our_company && (
                            <span className="text-[0.66rem] font-bold px-1.5 py-0.2 rounded bg-canvas border border-solid border-line text-muted font-mono">
                              {cust.our_company}
                            </span>
                          )}
                        </div>
                        <strong className="text-ink block text-[0.83rem] mt-0.5 leading-snug">
                          {cust.full_name}
                        </strong>
                        {cust.email_1 && (
                          <span className="text-[0.7rem] text-muted block truncate" title={cust.email_1}>
                            {cust.email_1}
                          </span>
                        )}
                      </td>

                      {/* Contact & Territory */}
                      <td className="px-3 py-2.5">
                        {cust.mobile_1 ? (
                          <MaskedPhoneDisplay phone={cust.mobile_1} size="sm" />
                        ) : (
                          <span className="text-muted text-[0.78rem]">N/A</span>
                        )}
                        {cust.mobile_2 && (
                          <div className="mt-0.5">
                            <MaskedPhoneDisplay phone={cust.mobile_2} size="sm" />
                          </div>
                        )}
                        <div className="text-[0.74rem] text-ink font-medium mt-1 leading-snug">
                          {[cust.district_name, cust.state_name].filter(Boolean).join(', ') || '—'}
                        </div>
                        {(cust.block_area_name || cust.pin_code) && (
                          <span className="text-[0.69rem] text-muted block tabular-nums">
                            {[cust.block_area_name ? `Block: ${cust.block_area_name}` : '', cust.pin_code ? `PIN: ${cust.pin_code}` : ''].filter(Boolean).join(' · ')}
                          </span>
                        )}
                      </td>

                      {/* Dealer & Machine */}
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-1 min-w-0">
                          <Building2 size={12} className="text-orange-600 dark:text-orange-400 shrink-0" />
                          <span className="font-semibold text-ink text-[0.78rem] truncate" title={cust.linked_party_name || 'Direct Customer'}>
                            {cust.linked_party_name || 'Direct Customer'}
                          </span>
                          {cust.linked_party_code && (
                            <span className="text-[0.68rem] text-muted font-mono tabular-nums shrink-0">
                              [{cust.linked_party_code}]
                            </span>
                          )}
                        </div>
                        <strong className="text-ink text-[0.79rem] block mt-1 leading-snug">
                          {cust.product_name || '—'}
                        </strong>
                        <span className="inline-block text-[0.69rem] font-mono tabular-nums bg-canvas px-1.5 py-0.5 rounded border border-solid border-line text-sky-600 dark:text-sky-400 font-bold mt-0.5">
                          SN: {cust.chassis_serial_number || 'N/A'}
                        </span>
                      </td>

                      {/* Purchase & Warranty */}
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-1.5 flex-wrap text-[0.76rem] tabular-nums">
                          <span className="text-ink font-semibold">{cust.purchase_date || '—'}</span>
                          {cust.purchase_invoice_no && (
                            <span className="text-[0.69rem] text-muted">Bill: {cust.purchase_invoice_no}</span>
                          )}
                        </div>
                        <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                          <span className={`px-1.5 py-0.5 rounded text-[0.7rem] font-bold inline-flex items-center gap-1 border border-solid ${
                            isAct
                              ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                              : isSoon
                              ? 'bg-amber-500/12 text-amber-600 dark:text-amber-400 border-amber-500/30'
                              : isExp
                              ? 'bg-red-500/12 text-red-600 dark:text-red-400 border-red-500/30'
                              : 'bg-canvas text-muted border-line'
                          }`}>
                            {isAct && '🟢 Active'}
                            {isSoon && '🟡 Expiring'}
                            {isExp && '🔴 Expired'}
                            {!isAct && !isSoon && !isExp && (wInfo.label || 'Unknown')}
                          </span>
                        </div>
                        {(wInfo.expiryDate || wInfo.expiry_date) && (
                          <span className="block text-[0.68rem] text-muted mt-0.5 tabular-nums">
                            Exp: {wInfo.expiryDate || wInfo.expiry_date}
                          </span>
                        )}
                      </td>

                      {/* Complaints History */}
                      <td className="px-2 py-2.5 text-center">
                        <span className={`px-2 py-0.5 rounded-full text-[0.72rem] font-bold border border-solid tabular-nums inline-block ${
                          custComplaints.length > 0
                            ? 'bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/30'
                            : 'bg-canvas text-muted border-line'
                        }`}>
                          {custComplaints.length} Tickets
                        </span>
                      </td>

                      {/* Updated By (Employee Name + IST Timestamp) */}
                      <td className="px-3 py-2.5">
                        <strong className="block text-[0.77rem] text-ink truncate" title={actorLabel}>
                          {actorLabel}
                        </strong>
                        <span className="block text-[0.69rem] text-muted mt-0.5 tabular-nums leading-snug">
                          {updatedTs}
                        </span>
                      </td>

                      {/* Action */}
                      <td className="px-2 py-2.5 text-center">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setViewingCustomer(cust)}
                            title="View 360 Profile"
                            className="px-2 py-1.5 bg-canvas hover:bg-raised border border-solid border-line rounded-md text-accent text-[0.74rem] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            <Eye size={12} />
                            360
                          </button>
                          {effectivePerms.edit && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingCustomer(cust);
                                setShowRegisterModal(true);
                              }}
                              title="Edit Customer"
                              aria-label="Edit Customer"
                              className="p-1.5 bg-canvas hover:bg-raised border border-solid border-line rounded-md text-amber-600 dark:text-amber-400 inline-flex items-center cursor-pointer transition-colors"
                            >
                              <Pencil size={12} />
                            </button>
                          )}
                          {effectivePerms.delete && (
                            <button
                              type="button"
                              disabled={deletingId === cust.id}
                              onClick={() => handleDeleteCustomer(cust)}
                              title="Delete Customer"
                              aria-label="Delete Customer"
                              className="p-1.5 bg-canvas hover:bg-raised border border-solid border-line rounded-md text-red-600 dark:text-red-400 inline-flex items-center cursor-pointer transition-colors disabled:opacity-50"
                            >
                              <Trash2 size={12} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
          </MobileTableView>
        </div>

        {/* Unified Standard Bottom Page Navigation */}
        <StandardTablePagination
          currentPage={currentPage}
          totalRecords={totalRecords}
          pageSize={pageSize === 'All' ? 100000 : Number(pageSize)}
          onPageChange={setCurrentPage}
          onPageSizeChange={setPageSize}
          style={{ borderRadius: '0 0 10px 10px' }}
        />
      </div>
      </div>
      )}

      {/* Customer 360 Detail Modal */}
      {viewingCustomer && (
        <div className={salesView ? `crm-saas-modal-backdrop z-[1100] p-5 ${styles.backdrop}` : 'crm-saas-modal-backdrop z-[1100] p-5'}>
          <div className={salesView ? `crm-saas-modal w-full max-w-[780px] max-h-[90vh] flex flex-col overflow-hidden ${styles.dialog}` : 'crm-saas-modal w-full max-w-[780px] max-h-[90vh] flex flex-col overflow-hidden'}>
            {/* Modal Header */}
            <div className="px-6 py-5 border-0 border-b border-solid border-line flex justify-between items-center bg-canvas">
              <div className="flex items-center gap-2.5">
                <div className="w-[38px] h-[38px] rounded-lg bg-blue-600/12 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0">
                  <Users size={20} />
                </div>
                <div>
                  <h3 className="m-0 text-[1.1rem] font-extrabold text-ink">
                    {viewingCustomer.full_name}
                  </h3>
                  <div className="flex items-center gap-2 mt-0.5 tabular-nums flex-wrap">
                    <span className="text-[0.78rem] text-accent font-mono font-bold">
                      {viewingCustomer.customer_code}
                    </span>
                    <span className="text-muted text-[0.74rem]">•</span>
                    <span className="text-[0.74rem] text-muted">
                      Created: <strong className="text-ink">{viewingCustomer.created_by || 'System'}</strong> ({formatISTDateTime(viewingCustomer.created_at)})
                    </span>
                    <span className="text-muted text-[0.74rem]">•</span>
                    <span className="text-[0.74rem] text-muted">
                      Updated: <strong className="text-ink">{viewingCustomer.updated_by || viewingCustomer.created_by || 'System'}</strong> ({formatISTDateTime(viewingCustomer.updated_at || viewingCustomer.created_at)})
                    </span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setViewingCustomer(null)}
                className="bg-transparent border-0 text-muted hover:text-ink cursor-pointer p-1 rounded-lg hover:bg-raised transition-colors"
              >
                <X size={20} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 overflow-y-auto flex flex-col gap-5">
              {/* Section 1: Contact & Location */}
              <div className="bg-canvas p-4 rounded-[10px] border border-solid border-line">
                <h4 className="m-0 mb-3 text-[0.86rem] font-bold text-ink">
                  👤 Contact &amp; Geographic Details
                </h4>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3 text-[0.82rem]">
                  <div>
                    <span className="text-muted text-[0.74rem] block">Company / Branch:</span>
                    <strong className="text-ink font-mono">{viewingCustomer.our_company || '—'}</strong>
                  </div>
                  <div>
                    <span className="text-muted text-[0.74rem] block">Primary Mobile:</span>
                    {viewingCustomer.mobile_1 ? <MaskedPhoneDisplay phone={viewingCustomer.mobile_1} size="sm" /> : <strong className="text-ink">—</strong>}
                  </div>
                  <div>
                    <span className="text-muted text-[0.74rem] block">Secondary Mobile:</span>
                    {viewingCustomer.mobile_2 ? <MaskedPhoneDisplay phone={viewingCustomer.mobile_2} size="sm" /> : <strong className="text-ink">—</strong>}
                  </div>
                  <div>
                    <span className="text-muted text-[0.74rem] block">Alternate Mobile 1:</span>
                    {viewingCustomer.alternate_mobile_1 ? <MaskedPhoneDisplay phone={viewingCustomer.alternate_mobile_1} size="sm" /> : <strong className="text-ink">—</strong>}
                  </div>
                  <div>
                    <span className="text-muted text-[0.74rem] block">Alternate Mobile 2:</span>
                    {viewingCustomer.alternate_mobile_2 ? <MaskedPhoneDisplay phone={viewingCustomer.alternate_mobile_2} size="sm" /> : <strong className="text-ink">—</strong>}
                  </div>
                  <div>
                    <span className="text-muted text-[0.74rem] block">Email ID:</span>
                    <strong className="text-ink">{viewingCustomer.email_1 || '—'}</strong>
                  </div>
                  <div>
                    <span className="text-muted text-[0.74rem] block">Alternate Email ID:</span>
                    <strong className="text-ink">{viewingCustomer.alternate_email_1 || '—'}</strong>
                  </div>
                  <div>
                    <span className="text-muted text-[0.74rem] block">State &amp; District:</span>
                    <strong className="text-ink">{[viewingCustomer.district_name, viewingCustomer.state_name].filter(Boolean).join(', ') || '—'}</strong>
                  </div>
                  <div>
                    <span className="text-muted text-[0.74rem] block">Block / Area:</span>
                    <strong className="text-ink">{viewingCustomer.block_area_name || '—'}</strong>
                  </div>
                  <div>
                    <span className="text-muted text-[0.74rem] block">Landmark:</span>
                    <strong className="text-ink">{viewingCustomer.landmark || '—'}</strong>
                  </div>
                  <div>
                    <span className="text-muted text-[0.74rem] block">PIN Code:</span>
                    <strong className="text-ink tabular-nums">{viewingCustomer.pin_code || '—'}</strong>
                  </div>
                  <div className="col-span-full">
                    <span className="text-muted text-[0.74rem] block">Full Address:</span>
                    <strong className="text-ink">{viewingCustomer.full_address || '—'}</strong>
                  </div>
                </div>
              </div>

              {/* Section 2: Machine & Warranty Card */}
              <div className="bg-canvas p-4 rounded-[10px] border border-solid border-line">
                <h4 className="m-0 mb-3 text-[0.86rem] font-bold text-ink">
                  🚜 Machine, Dealer &amp; Warranty Information
                </h4>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3 text-[0.82rem]">
                  <div>
                    <span className="text-muted text-[0.74rem] block">Linked Dealer:</span>
                    <strong className="text-orange-600 dark:text-orange-400">{viewingCustomer.linked_party_name || 'Direct Customer'}</strong>
                    {viewingCustomer.linked_party_code && (
                      <span className="text-[0.72rem] text-muted block font-mono tabular-nums">
                        [{viewingCustomer.linked_party_code}]
                      </span>
                    )}
                    {viewingCustomer.dealer_city_district && (
                      <span className="text-[0.72rem] text-muted block">
                        {viewingCustomer.dealer_city_district}
                      </span>
                    )}
                  </div>
                  <div>
                    <span className="text-muted text-[0.74rem] block">Machine Model:</span>
                    <strong className="text-ink">{viewingCustomer.product_name || '—'}</strong>
                  </div>
                  <div>
                    <span className="text-muted text-[0.74rem] block">Chassis Serial No:</span>
                    <strong className="text-sky-600 dark:text-sky-400 font-mono tabular-nums">{viewingCustomer.chassis_serial_number || '—'}</strong>
                  </div>
                  <div>
                    <span className="text-muted text-[0.74rem] block">Purchase Date:</span>
                    <strong className="text-ink tabular-nums">{viewingCustomer.purchase_date || '—'}</strong>
                  </div>
                  <div>
                    <span className="text-muted text-[0.74rem] block">Invoice Bill No:</span>
                    <strong className="text-ink tabular-nums">{viewingCustomer.purchase_invoice_no || '—'}</strong>
                  </div>
                  <div>
                    <span className="text-muted text-[0.74rem] block">Warranty Duration:</span>
                    <strong className="text-ink tabular-nums">{viewingCustomer.warranty_months || 12} Months</strong>
                  </div>
                  <div>
                    <span className="text-muted text-[0.74rem] block">Warranty Status:</span>
                    <strong className={`tabular-nums ${
                      viewingCustomer.warranty_info?.status === 'ACTIVE'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : viewingCustomer.warranty_info?.status === 'EXPIRING_SOON'
                        ? 'text-amber-600 dark:text-amber-400'
                        : viewingCustomer.warranty_info?.status === 'EXPIRED'
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-muted'
                    }`}>
                      {viewingCustomer.warranty_info?.label || viewingCustomer.warranty_info?.status || 'Unknown'}
                      {(viewingCustomer.warranty_info?.expiryDate || viewingCustomer.warranty_info?.expiry_date)
                        ? ` (Expires: ${viewingCustomer.warranty_info?.expiryDate || viewingCustomer.warranty_info?.expiry_date})`
                        : ''}
                    </strong>
                  </div>
                </div>

                {/* Uploaded Documents / Photos Preview */}
                {(viewingCustomer.invoice_document_url || viewingCustomer.chassis_plate_photo_url) && (
                  <div className="mt-3.5 pt-3 border-0 border-t border-dashed border-line flex gap-4 flex-wrap">
                    {viewingCustomer.invoice_document_url && (
                      <button
                        type="button"
                        onClick={() => openDocumentSafely(viewingCustomer.invoice_document_url, 'Purchase Invoice')}
                        className="px-3 py-1.5 bg-surface hover:bg-raised border border-solid border-line rounded-md text-blue-600 dark:text-blue-400 text-[0.78rem] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <FileText size={14} />
                        View Purchase Invoice (PDF/Img)
                      </button>
                    )}
                    {viewingCustomer.chassis_plate_photo_url && (
                      <button
                        type="button"
                        onClick={() => openDocumentSafely(viewingCustomer.chassis_plate_photo_url, 'Chassis Plate Photo')}
                        className="px-3 py-1.5 bg-surface hover:bg-raised border border-solid border-line rounded-md text-sky-600 dark:text-sky-400 text-[0.78rem] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <ExternalLink size={14} />
                        View Chassis Plate Photo
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Section 3: Live Service & Complaint History */}
              <div className="bg-canvas p-4 rounded-[10px] border border-solid border-line">
                <div className="flex justify-between items-center mb-3 gap-2 flex-wrap">
                  <h4 className="m-0 text-[0.86rem] font-bold text-ink tabular-nums">
                    🛠️ Service &amp; Complaint History ({getCustomerComplaints(viewingCustomer).length})
                  </h4>
                  {onNavigateToComplaints && (
                    <button
                      type="button"
                      onClick={() => {
                        setViewingCustomer(null);
                        onNavigateToComplaints(viewingCustomer);
                      }}
                      className="px-3 py-1.5 bg-red-600 hover:bg-red-500 border-0 rounded-md text-white text-[0.78rem] font-bold cursor-pointer transition-colors"
                    >
                      + Log Complaint for Customer
                    </button>
                  )}
                </div>

                {getCustomerComplaints(viewingCustomer).length === 0 ? (
                  <p className="m-0 text-[0.8rem] text-muted">
                    No service complaints logged for this customer or machine chassis.
                  </p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {getCustomerComplaints(viewingCustomer).map((t, idx) => (
                      <div
                        key={t.id || idx}
                        className="bg-surface p-3 rounded-lg border border-solid border-line flex justify-between items-center flex-wrap gap-2"
                      >
                        <div>
                          <strong className="text-ink text-[0.82rem] block tabular-nums">
                            {t.ticket_number || t.id} — {t.category || 'Service Issue'}
                          </strong>
                          <span className="text-[0.75rem] text-muted">
                            {t.issue_description || 'No description entered'}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded text-[0.72rem] font-bold bg-blue-500/12 text-blue-600 dark:text-blue-400 tabular-nums">
                            {t.current_stage || t.stage || 'C01'}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Modal Footer */}
            <div className="px-6 py-4 border-0 border-t border-solid border-line flex justify-between items-center gap-2 bg-canvas flex-wrap">
              <div className="flex items-center gap-2">
                {effectivePerms.edit && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = viewingCustomer;
                      setViewingCustomer(null);
                      setEditingCustomer(target);
                      setShowRegisterModal(true);
                    }}
                    className="px-3.5 py-2 bg-surface hover:bg-raised border border-solid border-line rounded-md text-amber-600 dark:text-amber-400 text-[0.8rem] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Pencil size={14} />
                    Edit Customer
                  </button>
                )}
                {effectivePerms.delete && (
                  <button
                    type="button"
                    disabled={deletingId === viewingCustomer.id}
                    onClick={() => handleDeleteCustomer(viewingCustomer)}
                    className="px-3.5 py-2 bg-surface hover:bg-raised border border-solid border-line rounded-md text-red-600 dark:text-red-400 text-[0.8rem] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
                  >
                    <Trash2 size={14} />
                    Delete
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setViewingCustomer(null)}
                className="crm-saas-btn-secondary px-5 py-2 text-[0.82rem] cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Safe Document / Photo Preview Modal */}
      {previewDoc && (
        <div className="crm-saas-modal-backdrop z-[10050] p-4" onClick={() => setPreviewDoc(null)}>
          <div
            className="crm-saas-modal w-full max-w-[780px] max-h-[90vh] flex flex-col overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-0 border-b border-solid border-line flex justify-between items-center bg-canvas">
              <h4 className="m-0 text-[0.95rem] font-bold text-ink">{previewDoc.title}</h4>
              <button
                type="button"
                onClick={() => setPreviewDoc(null)}
                className="bg-transparent border-0 text-muted hover:text-ink cursor-pointer p-1 rounded-lg hover:bg-raised"
              >
                <X size={18} />
              </button>
            </div>
            <div className="p-4 overflow-auto flex items-center justify-center bg-surface">
              {previewDoc.url.startsWith('data:image/') ? (
                <img src={previewDoc.url} alt={previewDoc.title} className="max-w-full max-h-[70vh] rounded-lg border border-solid border-line" />
              ) : (
                <a href={previewDoc.url} download={`${previewDoc.title.replace(/\s+/g, '_')}`} className="crm-saas-btn-primary px-4 py-2 no-underline text-sm">
                  Download {previewDoc.title}
                </a>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Register / Edit End Customer Modal */}
      {importFormat && <ImportEndCustomersModal salesView={salesView} key={`${tenantId}:${importFormat}`} format={importFormat} tenantId={tenantId} customers={customers}
        onClose={() => setImportFormat(null)} onImported={loadData} />}
      <RegisterEndCustomerModal
        salesStyles={salesView ? styles : undefined}
        isOpen={showRegisterModal}
        initialCustomer={approvingSubmission || editingCustomer}
        onCustomSubmit={approvingSubmission ? (payload => approvePartySubmission(approvingSubmission.id, tenantId, payload)) : null}
        submitLabel={approvingSubmission ? 'Save & Approve Customer' : null}
        onClose={() => {
          setShowRegisterModal(false);
          setEditingCustomer(null);
          setApprovingSubmission(null);
        }}
        onSuccess={() => {
          setShowRegisterModal(false);
          setEditingCustomer(null);
          setApprovingSubmission(null);
          loadData();
        }}
        parties={parties}
        tenantId={tenantId}
        userName={userName}
      />
    </div>
  );
}
