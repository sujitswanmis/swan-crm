'use client';

import styles from '@/components/Sales/SalesWorkspace.module.css';
import MobileTableView from '@/components/common/MobileTableView';
import MobileCopyId from '@/components/common/MobileCopyId';
import { usePathname, useSearchParams } from 'next/navigation';
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Users, Search, Plus, RefreshCw, Filter, ShieldCheck, AlertCircle,
  Clock, Download, Eye, Phone, MapPin, Building2, Package, FileText,
  ExternalLink, Calendar, CheckCircle2, AlertTriangle, X, Wrench,
  ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Copy, Check, ChevronDown, Upload
} from 'lucide-react';
import { getEndCustomers, getEndCustomerTransferContext } from '@/app/actions/endCustomers';
import { getPartyList } from '@/app/actions/partyMaster';
import { getComplaintsTickets } from '@/app/actions/orderFulfillment';
import { getStatesCentral } from '@/app/actions/centralLocationMaster';
import RegisterEndCustomerModal from './modals/RegisterEndCustomerModal';
import useTableColumnResize, { ColumnResizer } from '@/utils/tableColumnResize';
import MaskedPhoneDisplay from '@/components/common/MaskedPhoneDisplay';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import ImportEndCustomersModal from './modals/ImportEndCustomersModal';
import { downloadEndCustomerFile, exportEndCustomerRows } from '@/utils/endCustomerTransfer';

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

const DEFAULT_COL_WIDTHS = {
  select: 45,
  customer_code: 160,
  full_name: 200,
  contact: 170,
  location: 200,
  linked_dealer: 220,
  machine_chassis: 220,
  purchase_info: 170,
  warranty: 160,
  complaints_count: 120,
  actions: 110
};

const MIN_COL_WIDTHS = {
  select: 40,
  customer_code: 130,
  full_name: 150,
  contact: 140,
  location: 150,
  linked_dealer: 160,
  machine_chassis: 160,
  purchase_info: 140,
  warranty: 130,
  complaints_count: 100,
  actions: 100
};

export default function EndCustomerMasterModule({
  tenantId = 'TNT00002',
  userCompany = 'New Swan Group',
  userRole = '',
  userName = '',
  onNavigateToComplaints = null
}) {
  // Party Master and Complaints embed this directory with their own layout.
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [, section, subpage] = (pathname || '').split('/');
  const salesView = ['channel-operations', 'channel_ops'].includes(section)
    && (subpage || searchParams?.get('tab')) === 'end_customers';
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
  const [viewingCustomer, setViewingCustomer] = useState(null);
  const [copiedId, setCopiedId] = useState(null);
  const [importFormat, setImportFormat] = useState(null);
  const [transferBusy, setTransferBusy] = useState(false);
  const [transferError, setTransferError] = useState('');

  // Column Resizing hook
  const { colWidths, resizingCol, handleResizeStart, resetColWidth } = useTableColumnResize(
    'end_customer_master_col_widths',
    DEFAULT_COL_WIDTHS,
    MIN_COL_WIDTHS
  );
  const resetWidth = salesView ? resetColWidth : undefined;
  const minTableWidth = Object.keys(DEFAULT_COL_WIDTHS).reduce((sum, key) => sum + colWidths[key], 0);

  // Load Customers, Parties & Tickets data
  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [custList, partyRes, ticketsRes] = await Promise.all([
        getEndCustomers(tenantId),
        getPartyList(tenantId).catch(() => ({ data: [] })),
        getComplaintsTickets(tenantId).catch(() => ({ tickets: [] }))
      ]);

      setCustomers(Array.isArray(custList) ? custList : []);
      const partyData = Array.isArray(partyRes?.data) ? partyRes.data : (Array.isArray(partyRes) ? partyRes : []);
      setParties(partyData);
      setTickets(Array.isArray(ticketsRes?.tickets) ? ticketsRes.tickets : []);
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

  // Filtered customers
  const filteredCustomers = useMemo(() => {
    let result = [...customers];

    if (searchTerm && searchTerm.trim()) {
      const q = searchTerm.toLowerCase().trim();
      result = result.filter(c => {
        const code = (c.customer_code || '').toLowerCase();
        const name = (c.full_name || '').toLowerCase();
        const m1 = (c.mobile_1 || '').toLowerCase();
        const m2 = (c.mobile_2 || '').toLowerCase();
        const serial = (c.chassis_serial_number || '').toLowerCase();
        const dealer = (c.linked_party_name || '').toLowerCase();
        const district = (c.district_name || '').toLowerCase();
        return code.includes(q) || name.includes(q) || m1.includes(q) || m2.includes(q) || serial.includes(q) || dealer.includes(q) || district.includes(q);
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
  }, [customers, searchTerm, warrantyFilter, dealerFilter, stateFilter]);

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

  // Helper to count customer complaints
  const getCustomerComplaints = useCallback((customer) => {
    return tickets.filter(t => 
      String(t.customer_id) === String(customer.id) ||
      (t.chassis_serial_number && customer.chassis_serial_number && t.chassis_serial_number.toLowerCase() === customer.chassis_serial_number.toLowerCase())
    );
  }, [tickets]);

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
      className={salesView ? `${styles.workspace} flex flex-col gap-4` : 'flex flex-col gap-4 p-3 sm:p-4'}>
      {/* Top Banner Header */}
      <div className={salesView ? `crm-saas-card ${styles.directory}` : "bg-surface border border-line rounded-xl px-5 py-4 flex justify-between items-center flex-wrap gap-4 shadow-xs"}>
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-blue-600/12 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
            <Users size={24} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="m-0 text-[16px] sm:text-xl font-extrabold text-ink">
                End Customer Master Directory
              </h2>
              <span className="text-xs px-2 py-0.5 bg-blue-600/10 text-blue-600 dark:text-blue-400 rounded-md font-bold tabular-nums">
                {customers.length} Registered Owners
              </span>
            </div>
            <p className="hidden md:block mt-1 mb-0 text-xs text-muted">
              Retail consumer registry mapped to authorized channel dealers, chassis numbers, live warranty status, and service history.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="px-3.5 py-2 bg-canvas border border-solid border-line rounded-lg text-muted hover:text-ink text-[13px] font-semibold inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </button>

          <TransferDropdown label={transferBusy ? 'Preparing…' : 'Export'} icon={Download} disabled={transferBusy || !filteredCustomers.length} items={[
            { label: 'Export CSV (.csv)', onClick: () => handleDownload('csv') },
            { label: 'Export Excel (.xlsx)', onClick: () => handleDownload('xlsx') }
          ]} />
          <TransferDropdown label="Import" icon={Upload} disabled={transferBusy} items={[
            { label: 'Import CSV (.csv)', onClick: () => { setTransferError(''); setImportFormat('csv'); } },
            { label: 'Import Excel (.xlsx)', onClick: () => { setTransferError(''); setImportFormat('xlsx'); } },
            { label: 'Download CSV Template', onClick: () => handleDownload('csv', true) },
            { label: 'Download Excel Template', onClick: () => handleDownload('xlsx', true) }
          ]} />

          <button
            type="button"
            onClick={() => setShowRegisterModal(true)}
            className="border-0 px-4 py-2 bg-gradient-to-br from-blue-600 to-blue-700 hover:from-blue-500 hover:to-blue-600 rounded-lg text-white text-[13px] font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-xs transition"
          >
            <Plus size={15} />
            <span>Register End Customer</span>
          </button>
        </div>
      </div>

      {transferBusy && <p role="status" className="m-0 text-muted text-xs">Preparing download…</p>}
      {transferError && <p role="alert" className="m-0 text-red-500 text-xs">{transferError}</p>}

      {/* Search & Filter Toolbar */}
      <div className={salesView ? `crm-saas-card ${styles.filters}` : "crm-saas-card px-4 py-3.5 flex justify-between items-center flex-wrap gap-3"}>
        {/* Search */}
        <div className="flex items-center gap-2 flex-1 min-w-0 w-full sm:w-auto sm:min-w-[260px] sm:max-w-[380px]">
          <div className="relative w-full">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
            <input
              type="text"
              aria-label={salesView ? 'Search end customers' : undefined}
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              placeholder="Search Customer ID, Name, Mobile, Chassis, Dealer..."
              className="w-full py-2 pr-3 pl-9 bg-canvas border border-solid border-line rounded-lg text-ink text-[13px] outline-none focus:border-accent focus:ring-2 focus:ring-accent/20 transition"
            />
          </div>
        </div>

        {/* Filters */}
        <div className="grid grid-cols-1 sm:flex sm:flex-wrap sm:items-center gap-2 sm:gap-2.5 w-full sm:w-auto">
          {/* Warranty Filter */}
          <div className="flex items-center gap-2 sm:gap-1.5 w-full sm:w-auto">
            <span className="text-xs text-muted font-semibold shrink-0 min-w-[60px] sm:min-w-0">Warranty:</span>
            <select
              aria-label={salesView ? 'Warranty status' : undefined}
              value={warrantyFilter}
              onChange={e => setWarrantyFilter(e.target.value)}
              className="flex-1 min-w-0 w-full sm:flex-none sm:w-auto px-2.5 py-2 sm:py-1.5 bg-canvas border border-solid border-line rounded-lg text-ink text-[13px] sm:text-xs outline-none focus:border-accent transition"
            >
              <option value="ALL">All Statuses</option>
              <option value="ACTIVE">Active Warranty</option>
              <option value="EXPIRING_SOON">Expiring Soon (30 Days)</option>
              <option value="EXPIRED">Out of Warranty (Expired)</option>
              <option value="EXTENDED">Extended Warranty</option>
            </select>
          </div>

          {/* Linked Dealer Filter */}
          <div className="flex items-center gap-2 sm:gap-1.5 w-full sm:w-auto">
            <span className="text-xs text-muted font-semibold shrink-0 min-w-[60px] sm:min-w-0">Dealer:</span>
            <select
              aria-label={salesView ? 'Dealer' : undefined}
              value={dealerFilter}
              onChange={e => setDealerFilter(e.target.value)}
              className="flex-1 min-w-0 w-full sm:flex-none sm:w-auto sm:max-w-[190px] px-2.5 py-2 sm:py-1.5 bg-canvas border border-solid border-line rounded-lg text-ink text-[13px] sm:text-xs outline-none focus:border-accent transition"
            >
              <option value="ALL">All Channel Dealers</option>
              {parties.map(p => (
                <option key={p.id || p.party_code} value={p.id || p.party_code}>
                  {p.firm_name || p.name} [{p.party_code || 'DLR'}]
                </option>
              ))}
            </select>
          </div>

          {/* State Filter (Location Master Synced) */}
          {availableStates.length > 0 && (
            <div className="flex items-center gap-2 sm:gap-1.5 w-full sm:w-auto">
              <span className="text-xs text-muted font-semibold shrink-0 min-w-[60px] sm:min-w-0">State:</span>
              <select
                aria-label={salesView ? 'State' : undefined}
                value={stateFilter}
                onChange={e => setStateFilter(e.target.value)}
                className="flex-1 min-w-0 w-full sm:flex-none sm:w-auto px-2.5 py-2 sm:py-1.5 bg-canvas border border-solid border-line rounded-lg text-ink text-[13px] sm:text-xs outline-none focus:border-accent transition"
              >
                <option value="ALL">All States</option>
                {availableStates.map(st => (
                  <option key={st} value={st}>{st}</option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      {/* Grid Container with Sticky Header & Column Resizing */}
      <div className="crm-saas-card min-w-0 overflow-hidden flex flex-col">
        <div className={salesView ? `${styles.viewport} overflow-auto max-h-[calc(100vh-340px)] min-h-[280px] sm:min-h-[380px]` : 'overflow-auto max-h-[calc(100vh-340px)] min-h-[280px] sm:min-h-[380px]'}>
          <MobileTableView id="Orders/EndCustomerMaster-1" hideToggle={false}>
          <table
            data-column-resize-managed={salesView ? "true" : undefined}
            style={salesView ? { minWidth: minTableWidth } : undefined}
            className="w-full border-collapse text-left text-[0.83rem] table-fixed"
          >
            <thead className="sticky top-0 z-10 bg-surface shadow-[inset_0_-1px_0_var(--border-light)]">
              <tr className="bg-canvas text-muted">
                {/* Select / # */}
                <th style={{ width: `${colWidths.select}px`, minWidth: `${MIN_COL_WIDTHS.select}px` }} className="px-2 py-3 text-center relative font-semibold">
                  #
                  <ColumnResizer colKey="select" onResizeStart={handleResizeStart} onReset={resetWidth} isResizing={resizingCol === 'select'} />
                </th>

                {/* Customer Code */}
                <th style={{ width: `${colWidths.customer_code}px`, minWidth: `${MIN_COL_WIDTHS.customer_code}px` }} className="px-3 py-3 relative font-semibold">
                  Customer ID
                  <ColumnResizer colKey="customer_code" onResizeStart={handleResizeStart} onReset={resetWidth} isResizing={resizingCol === 'customer_code'} />
                </th>

                {/* Customer Full Name */}
                <th style={{ width: `${colWidths.full_name}px`, minWidth: `${MIN_COL_WIDTHS.full_name}px` }} className="px-3 py-3 relative font-semibold">
                  Full Name
                  <ColumnResizer colKey="full_name" onResizeStart={handleResizeStart} onReset={resetWidth} isResizing={resizingCol === 'full_name'} />
                </th>

                {/* Contact (Mobile 1 & 2) */}
                <th style={{ width: `${colWidths.contact}px`, minWidth: `${MIN_COL_WIDTHS.contact}px` }} className="px-3 py-3 relative font-semibold">
                  Contact (Primary / Alt)
                  <ColumnResizer colKey="contact" onResizeStart={handleResizeStart} onReset={resetWidth} isResizing={resizingCol === 'contact'} />
                </th>

                {/* State, District & Address */}
                <th style={{ width: `${colWidths.location}px`, minWidth: `${MIN_COL_WIDTHS.location}px` }} className="px-3 py-3 relative font-semibold">
                  Location / Territory
                  <ColumnResizer colKey="location" onResizeStart={handleResizeStart} onReset={resetWidth} isResizing={resizingCol === 'location'} />
                </th>

                {/* Linked Dealer */}
                <th style={{ width: `${colWidths.linked_dealer}px`, minWidth: `${MIN_COL_WIDTHS.linked_dealer}px` }} className="px-3 py-3 relative font-semibold">
                  Linked Dealer (Party)
                  <ColumnResizer colKey="linked_dealer" onResizeStart={handleResizeStart} onReset={resetWidth} isResizing={resizingCol === 'linked_dealer'} />
                </th>

                {/* Machine & Chassis */}
                <th style={{ width: `${colWidths.machine_chassis}px`, minWidth: `${MIN_COL_WIDTHS.machine_chassis}px` }} className="px-3 py-3 relative font-semibold">
                  Machine &amp; Chassis No.
                  <ColumnResizer colKey="machine_chassis" onResizeStart={handleResizeStart} onReset={resetWidth} isResizing={resizingCol === 'machine_chassis'} />
                </th>

                {/* Purchase Info */}
                <th style={{ width: `${colWidths.purchase_info}px`, minWidth: `${MIN_COL_WIDTHS.purchase_info}px` }} className="px-3 py-3 relative font-semibold">
                  Purchase Bill / Date
                  <ColumnResizer colKey="purchase_info" onResizeStart={handleResizeStart} onReset={resetWidth} isResizing={resizingCol === 'purchase_info'} />
                </th>

                {/* Warranty Status */}
                <th style={{ width: `${colWidths.warranty}px`, minWidth: `${MIN_COL_WIDTHS.warranty}px` }} className="px-3 py-3 relative font-semibold">
                  Warranty Status
                  <ColumnResizer colKey="warranty" onResizeStart={handleResizeStart} onReset={resetWidth} isResizing={resizingCol === 'warranty'} />
                </th>

                {/* Complaints Count */}
                <th style={{ width: `${colWidths.complaints_count}px`, minWidth: `${MIN_COL_WIDTHS.complaints_count}px` }} className="px-3 py-3 relative text-center font-semibold">
                  Service Hist.
                  <ColumnResizer colKey="complaints_count" onResizeStart={handleResizeStart} onReset={resetWidth} isResizing={resizingCol === 'complaints_count'} />
                </th>

                {/* Actions */}
                <th style={{ width: salesView ? undefined : `${colWidths.actions}px`, minWidth: `${MIN_COL_WIDTHS.actions}px` }} className="px-3 py-3 relative text-center font-semibold">
                  Action
                  {!salesView && <ColumnResizer colKey="actions" onResizeStart={handleResizeStart} onReset={resetWidth} isResizing={resizingCol === 'actions'} />}
                </th>
              </tr>
            </thead>

            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={11} className="p-14 text-center text-muted">
                    <RefreshCw size={24} className="animate-spin mx-auto mb-2.5 text-blue-600 dark:text-blue-400" />
                    Loading End Customer directory...
                  </td>
                </tr>
              ) : paginatedCustomers.length === 0 ? (
                <tr>
                  <td colSpan={11} className="p-14 text-center text-muted">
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

                  return (
                    <tr
                      key={cust.id || cust.customer_code || idx}
                      className="border-0 border-b border-solid border-line hover:bg-raised/60 transition-colors"
                    >
                      {/* # Sequence */}
                      <td className="px-2 py-3 text-center text-muted text-[0.78rem] tabular-nums">
                        {(currentPage - 1) * pageSize + idx + 1}
                      </td>

                      {/* Customer ID */}
                      <td className="px-3 py-3">
                        <div className="md:hidden">
                          <MobileCopyId value={cust.customer_code} className="text-accent" />
                        </div>
                        <div className="hidden md:flex items-center gap-1.5">
                          <span className="font-bold text-accent font-mono text-[0.82rem] tabular-nums">
                            {cust.customer_code}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopy(cust.customer_code, cust.id)}
                            title="Copy Universal Code"
                            className={`bg-transparent border-0 cursor-pointer p-0.5 flex items-center transition-colors ${copiedId === cust.id ? 'text-emerald-500' : 'text-muted hover:text-ink'}`}
                          >
                            {copiedId === cust.id ? <Check size={12} /> : <Copy size={12} />}
                          </button>
                        </div>
                      </td>

                      {/* Full Name */}
                      <td className="px-3 py-3">
                        <strong className="text-ink block text-[0.84rem]">
                          {cust.full_name}
                        </strong>
                        {cust.email_1 && (
                          <span className="text-[0.72rem] text-muted">
                            {cust.email_1}
                          </span>
                        )}
                      </td>

                      {/* Contact */}
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-1.5 tabular-nums">
                          <Phone size={12} className="text-emerald-500 shrink-0" />
                          <strong className="text-ink text-[0.82rem]">
                            {cust.mobile_1 || 'N/A'}
                          </strong>
                        </div>
                        {cust.mobile_2 && (
                          <span className="text-[0.72rem] text-muted block tabular-nums">
                            Alt: {cust.mobile_2}
                          </span>
                        )}
                      </td>

                      {/* Location */}
                      <td className="px-3 py-3">
                        <div className="text-[0.8rem] text-ink font-semibold">
                          {cust.district_name || '—'}, {cust.state_name || '—'}
                        </div>
                        {cust.block_area_name && (
                          <span className="text-[0.72rem] text-muted">
                            Block: {cust.block_area_name}
                          </span>
                        )}
                      </td>

                      {/* Linked Dealer */}
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-1.5">
                          <Building2 size={13} className="text-orange-600 dark:text-orange-400 shrink-0" />
                          <span className="font-semibold text-ink text-[0.82rem]">
                            {cust.linked_party_name || 'Direct Swan Customer'}
                          </span>
                        </div>
                        {cust.linked_party_code && (
                          <span className="text-[0.72rem] text-muted font-mono tabular-nums">
                            [{cust.linked_party_code}]
                          </span>
                        )}
                      </td>

                      {/* Machine & Chassis */}
                      <td className="px-3 py-3">
                        <strong className="text-ink text-[0.82rem] block">
                          {cust.product_name || 'Rotavator / Ag Machine'}
                        </strong>
                        <span className="inline-block text-[0.72rem] font-mono tabular-nums bg-canvas px-1.5 py-0.5 rounded border border-solid border-line text-sky-600 dark:text-sky-400 font-bold mt-0.5">
                          SN: {cust.chassis_serial_number || 'N/A'}
                        </span>
                      </td>

                      {/* Purchase Info */}
                      <td className="px-3 py-3">
                        <div className="text-[0.8rem] text-ink font-semibold tabular-nums">
                          {cust.purchase_date || '—'}
                        </div>
                        {cust.purchase_invoice_no && (
                          <span className="text-[0.72rem] text-muted tabular-nums">
                            Bill: {cust.purchase_invoice_no}
                          </span>
                        )}
                      </td>

                      {/* Warranty Status */}
                      <td className="px-3 py-3">
                        <span className={`px-2 py-1 rounded-md text-[0.74rem] font-bold inline-flex items-center gap-1 border border-solid ${
                          isAct
                            ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                            : isSoon
                            ? 'bg-amber-500/12 text-amber-600 dark:text-amber-400 border-amber-500/30'
                            : 'bg-red-500/12 text-red-600 dark:text-red-400 border-red-500/30'
                        }`}>
                          {isAct && '🟢 Active'}
                          {isSoon && '🟡 Expiring Soon'}
                          {isExp && '🔴 Expired'}
                          {!isAct && !isSoon && !isExp && (wInfo.status || 'Active')}
                        </span>
                        {wInfo.expiry_date && (
                          <span className="block text-[0.7rem] text-muted mt-0.5 tabular-nums">
                            Exp: {wInfo.expiry_date}
                          </span>
                        )}
                      </td>

                      {/* Complaints History */}
                      <td className="px-3 py-3 text-center">
                        <span className={`px-2 py-0.5 rounded-full text-[0.76rem] font-bold border border-solid tabular-nums ${
                          custComplaints.length > 0
                            ? 'bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/30'
                            : 'bg-canvas text-muted border-line'
                        }`}>
                          {custComplaints.length} Tickets
                        </span>
                      </td>

                      {/* Action */}
                      <td className="px-3 py-3 text-center">
                        <button
                          type="button"
                          onClick={() => setViewingCustomer(cust)}
                          className="px-2.5 py-1.5 bg-canvas hover:bg-raised border border-solid border-line rounded-md text-accent text-[0.78rem] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                        >
                          <Eye size={13} />
                          View 360
                        </button>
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
                  <div className="flex items-center gap-2 mt-0.5 tabular-nums">
                    <span className="text-[0.78rem] text-accent font-mono font-bold">
                      {viewingCustomer.customer_code}
                    </span>
                    <span className="text-muted text-[0.74rem]">•</span>
                    <span className="text-[0.75rem] text-muted">
                      Registered: {viewingCustomer.created_at ? String(viewingCustomer.created_at).slice(0, 10) : '—'}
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
                    <span className="text-muted text-[0.74rem] block">Primary Mobile:</span>
                    <strong className="text-ink tabular-nums">{viewingCustomer.mobile_1 || '—'}</strong>
                  </div>
                  <div>
                    <span className="text-muted text-[0.74rem] block">Secondary Mobile:</span>
                    <strong className="text-ink tabular-nums">{viewingCustomer.mobile_2 || '—'}</strong>
                  </div>
                  <div>
                    <span className="text-muted text-[0.74rem] block">Email ID:</span>
                    <strong className="text-ink">{viewingCustomer.email_1 || '—'}</strong>
                  </div>
                  <div>
                    <span className="text-muted text-[0.74rem] block">State &amp; District:</span>
                    <strong className="text-ink">{viewingCustomer.district_name}, {viewingCustomer.state_name}</strong>
                  </div>
                  <div>
                    <span className="text-muted text-[0.74rem] block">Block / Area:</span>
                    <strong className="text-ink">{viewingCustomer.block_area_name || '—'}</strong>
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
                    <strong className="text-orange-600 dark:text-orange-400">{viewingCustomer.linked_party_name || 'Direct Swan Customer'}</strong>
                    {viewingCustomer.linked_party_code && (
                      <span className="text-[0.72rem] text-muted block font-mono tabular-nums">
                        [{viewingCustomer.linked_party_code}]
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
                    <span className="text-muted text-[0.74rem] block">Warranty Status:</span>
                    <strong className={`tabular-nums ${
                      viewingCustomer.warranty_info?.status === 'ACTIVE'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : viewingCustomer.warranty_info?.status === 'EXPIRING_SOON'
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}>
                      {viewingCustomer.warranty_info?.status || 'Active'} (Expires: {viewingCustomer.warranty_info?.expiry_date || '—'})
                    </strong>
                  </div>
                </div>

                {/* Uploaded Documents / Photos Preview */}
                {(viewingCustomer.invoice_document_url || viewingCustomer.chassis_plate_photo_url) && (
                  <div className="mt-3.5 pt-3 border-0 border-t border-dashed border-line flex gap-4 flex-wrap">
                    {viewingCustomer.invoice_document_url && (
                      <a
                        href={viewingCustomer.invoice_document_url}
                        target="_blank"
                        rel="noreferrer"
                        className="px-3 py-1.5 bg-surface hover:bg-raised border border-solid border-line rounded-md text-blue-600 dark:text-blue-400 text-[0.78rem] font-semibold inline-flex items-center gap-1.5 no-underline transition-colors"
                      >
                        <FileText size={14} />
                        View Purchase Invoice (PDF/Img)
                      </a>
                    )}
                    {viewingCustomer.chassis_plate_photo_url && (
                      <a
                        href={viewingCustomer.chassis_plate_photo_url}
                        target="_blank"
                        rel="noreferrer"
                        className="px-3 py-1.5 bg-surface hover:bg-raised border border-solid border-line rounded-md text-sky-600 dark:text-sky-400 text-[0.78rem] font-semibold inline-flex items-center gap-1.5 no-underline transition-colors"
                      >
                        <ExternalLink size={14} />
                        View Chassis Plate Photo
                      </a>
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
            <div className="px-6 py-4 border-0 border-t border-solid border-line flex justify-end bg-canvas">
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

      {/* Register End Customer Modal */}
      {importFormat && <ImportEndCustomersModal salesView={salesView} key={`${tenantId}:${importFormat}`} format={importFormat} tenantId={tenantId} customers={customers}
        onClose={() => setImportFormat(null)} onImported={loadData} />}
      <RegisterEndCustomerModal
        salesStyles={salesView ? styles : undefined}
        isOpen={showRegisterModal}
        onClose={() => setShowRegisterModal(false)}
        onSuccess={() => {
          setShowRegisterModal(false);
          loadData();
        }}
        parties={parties}
        tenantId={tenantId}
      />
    </div>
  );
}
