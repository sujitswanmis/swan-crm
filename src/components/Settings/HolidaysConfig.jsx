'use client';

import React, { useState, useEffect, useMemo } from 'react';
import {
  Calendar, Plus, RefreshCw, Search, Edit3, Trash2, X, Building, MapPin,
  CheckCircle2, AlertCircle, Clock, ShieldCheck, Tag, Info
} from 'lucide-react';
import {
  getCompanyHolidays,
  saveCompanyHoliday,
  deleteCompanyHoliday,
  resetCompanyHolidaysToDefault
} from '@/app/actions/checklist';
import { getTenantBranches } from '@/app/actions/tenantBranches';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import { useTableColumnResize, ColumnResizer } from '@/utils/tableColumnResize';
import UniversalBranchSelect from '@/components/common/UniversalBranchSelect';
import { crmConfirm } from '@/components/common/GlobalAlertDialog';

const KNOWN_TENANTS = [
  { id: '00000000-0000-0000-0000-000000000001', code: 'TNT00002', name: 'New Swan Group' },
  { id: '0a37b8e8-1c28-4e19-8891-951fc3f8f8af', code: 'TNT00001', name: 'SuPuja Creations' },
  { id: '922d3e72-6588-457f-a562-4f1bdbf10d98', code: 'TNT00003', name: 'Testing New Swan Group' }
];

const HOLIDAY_TYPES = [
  { id: 'NATIONAL', label: 'National Holiday', color: '#2563eb', bg: '#eff6ff', border: '#bfdbfe' },
  { id: 'FESTIVAL', label: 'Festival / Religious', color: '#d97706', bg: '#fffbeb', border: '#fde68a' },
  { id: 'COMPANY', label: 'Company Holiday', color: '#059669', bg: '#ecfdf5', border: '#a7f3d0' },
  { id: 'PLANT_SHUTDOWN', label: 'Plant / Branch Shutdown', color: '#dc2626', bg: '#fef2f2', border: '#fecaca' },
  { id: 'OPTIONAL', label: 'Restricted / Optional', color: '#7c3aed', bg: '#f5f3ff', border: '#ddd6fe' }
];

export default function HolidaysConfig({ userCompany = '', isMasterAdmin = false, userRole = '' }) {
  const { colWidths, handleResizeStart, resetColWidth, resizingCol, getTotalTableWidth } =
    useTableColumnResize('settings_holiday_widths_v1', {
      seq: 55, date: 175, name: 230, category: 165, status: 150, branch: 175, timeline: 115, actions: 115
    }, { seq: 45 });
  // 1. Dual Scope Selection: Company (Tenant) & Branch (Plant)
  const [selectedCompany, setSelectedCompany] = useState(() => {
    const raw = String(userCompany || '').trim().toLowerCase();
    if (raw.includes('supuja') || raw === 'tnt00001') return 'SuPuja Creations';
    if (raw.includes('testing') || raw === 'tnt00003') return 'Testing New Swan Group';
    return 'New Swan Group';
  });

  const [selectedBranch, setSelectedBranch] = useState('All Branches');
  const [availableBranches, setAvailableBranches] = useState([]);
  const [loadingBranches, setLoadingBranches] = useState(false);

  // 2. Holidays Data
  const [holidaysList, setHolidaysList] = useState([]);
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTypeFilter, setSelectedTypeFilter] = useState('ALL');
  const [timeFilter, setTimeFilter] = useState('ALL'); // 'ALL' | 'UPCOMING' | 'PAST'
  const [statusFilter, setStatusFilter] = useState('ALL'); // 'ALL' | 'YES' | 'NO'

  // 3. Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [editingHoliday, setEditingHoliday] = useState(null);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState(null);

  // Form State
  const [form, setForm] = useState({
    id: null,
    date: '',
    name: '',
    type: 'COMPANY',
    branch_name: 'All Branches',
    description: '',
    is_holiday: true
  });

  // 4. Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}').defaultPageSize;
      return saved === 'All' ? 100000 : Math.max(1, parseInt(saved, 10) || 25);
    } catch { return 25; }
  });

  // Resolved Tenant Metadata
  const currentTenantMeta = useMemo(() => {
    const nameLow = selectedCompany.toLowerCase();
    return KNOWN_TENANTS.find(t => nameLow.includes(t.name.toLowerCase()) || nameLow.includes(t.code.toLowerCase())) || KNOWN_TENANTS[0];
  }, [selectedCompany]);

  // Load Branches when selectedCompany changes
  useEffect(() => {
    let isCancelled = false;
    (async () => {
      setLoadingBranches(true);
      try {
        const res = await getTenantBranches(selectedCompany);
        if (!isCancelled) {
          const list = Array.isArray(res) ? res : (res?.branches || []);
          setAvailableBranches(list);
        }
      } catch (err) {
        console.warn('Failed to load branches:', err);
      } finally {
        if (!isCancelled) setLoadingBranches(false);
      }
    })();
    return () => { isCancelled = true; };
  }, [selectedCompany]);

  // Load Holidays when Company or Branch changes
  const loadHolidays = async () => {
    setLoading(true);
    try {
      const res = await getCompanyHolidays(currentTenantMeta.id, selectedBranch);
      if (res.success) {
        setHolidaysList(res.data || []);
      } else {
        showToast('error', res.error || 'Failed to fetch holidays');
      }
    } catch (e) {
      showToast('error', e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadHolidays();
    setCurrentPage(1);
  }, [currentTenantMeta.id, selectedBranch]);

  const showToast = (type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 3500);
  };

  // Filter & Pagination Calculations
  const filteredHolidays = useMemo(() => {
    const query = searchQuery.toLowerCase().trim();
    const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

    return holidaysList.filter(h => {
      // Type Filter
      if (selectedTypeFilter !== 'ALL' && (h.type || 'COMPANY') !== selectedTypeFilter) {
        return false;
      }
      // Status Filter (YES = Official Holiday Off, NO = Working Day)
      if (statusFilter === 'YES' && h.is_holiday === false) {
        return false;
      }
      if (statusFilter === 'NO' && h.is_holiday !== false) {
        return false;
      }
      // Time Filter
      if (timeFilter === 'UPCOMING' && h.date < todayStr) return false;
      if (timeFilter === 'PAST' && h.date >= todayStr) return false;

      // Search Query
      if (query) {
        const nameMatch = (h.name || '').toLowerCase().includes(query);
        const dateMatch = (h.date || '').includes(query);
        const typeMatch = (h.type || '').toLowerCase().includes(query);
        const branchMatch = (h.branch_name || '').toLowerCase().includes(query);
        const descMatch = (h.description || '').toLowerCase().includes(query);
        return nameMatch || dateMatch || typeMatch || branchMatch || descMatch;
      }
      return true;
    });
  }, [holidaysList, searchQuery, selectedTypeFilter, timeFilter, statusFilter]);

  const totalRecords = filteredHolidays.length;
  const effectivePageSize = pageSize === 'All' ? 100000 : Number(pageSize || 20);
  const totalPages = Math.max(1, Math.ceil(totalRecords / effectivePageSize));
  const activePage = Math.min(currentPage, totalPages);
  const startIndex = (activePage - 1) * effectivePageSize;
  const endIndex = Math.min(startIndex + effectivePageSize, totalRecords);
  const paginatedHolidays = filteredHolidays.slice(startIndex, endIndex);

  // Modal Handlers
  const handleOpenAdd = () => {
    const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    setEditingHoliday(null);
    setForm({
      id: null,
      date: todayStr,
      name: '',
      type: 'COMPANY',
      branch_name: selectedBranch === 'All Branches' ? 'All Branches' : selectedBranch,
      description: '',
      is_holiday: true
    });
    setModalOpen(true);
  };

  const handleOpenEdit = (h) => {
    setEditingHoliday(h);
    setForm({
      id: h.id || h.date,
      date: h.date,
      name: h.name,
      type: h.type || 'COMPANY',
      branch_name: h.branch_name || 'All Branches',
      description: h.description || '',
      is_holiday: h.is_holiday !== false
    });
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    if (e) e.preventDefault();
    if (!form.date || !form.name.trim()) {
      showToast('error', 'Please enter both holiday date and holiday name');
      return;
    }
    setSaving(true);
    try {
      const res = await saveCompanyHoliday(form, currentTenantMeta.id, selectedBranch);
      if (res.success) {
        setHolidaysList(res.data || []);
        setModalOpen(false);
        setCurrentPage(1);
        showToast('success', `🎉 Holiday "${form.name}" saved successfully!`);
      } else {
        showToast('error', res.error || 'Failed to save holiday');
      }
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (h) => {
    if (!(await crmConfirm(`Are you sure you want to delete holiday "${h.name}" on ${h.date}?`))) {
      return;
    }
    setLoading(true);
    try {
      const res = await deleteCompanyHoliday(h.id || h.date, currentTenantMeta.id, selectedBranch);
      if (res.success) {
        setHolidaysList(res.data || []);
        showToast('success', `🗑️ Holiday "${h.name}" deleted.`);
      } else {
        showToast('error', res.error || 'Failed to delete holiday');
      }
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleReset = async () => {
    if (!(await crmConfirm(`Reset holidays calendar for ${selectedCompany} (${currentTenantMeta.code}) back to standard National gazetted holidays? This will restore standard national holidays.`))) {
      return;
    }
    setLoading(true);
    try {
      const res = await resetCompanyHolidaysToDefault(currentTenantMeta.id, selectedBranch);
      if (res.success) {
        setHolidaysList(res.data || []);
        showToast('success', '✅ Restored default national holidays successfully.');
      } else {
        showToast('error', res.error || 'Failed to reset holidays');
      }
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setLoading(false);
    }
  };

  const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

  return (
    <div data-settings-page="" className="min-w-0 w-full flex flex-col gap-3.5 p-0">
      
      {/* Toast Alert */}
      {toast && (
        <div
          className={`px-4 py-2.5 rounded-xl font-semibold text-[13px] flex items-center gap-2 border border-solid shadow-xs ${
            toast.type === 'success'
              ? 'bg-[var(--spc-view-success-bg)] text-[var(--spc-view-success)] border-[var(--spc-view-success-border)]'
              : 'bg-[var(--spc-view-danger-bg)] text-[var(--spc-view-danger)] border-[var(--spc-view-danger-border)]'
          }`}
        >
          {toast.type === 'success' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Header Banner & Dual Scope Selectors (Tenant & Branch) */}
      <div data-panel-toolbar="" className="crm-saas-card bg-view-surface p-3 md:px-5 md:py-4 flex justify-between items-center flex-wrap gap-3 md:gap-3.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xl leading-none">🎉</span>
            <h2 className="m-0 text-base md:text-xl font-bold text-view-text tracking-tight">
              Holidays Calendar Config
            </h2>
            <span className="tabular-nums text-[11px] font-bold px-2 py-0.5 rounded-md bg-[var(--spc-view-info-bg)] text-[var(--spc-view-info)] border border-solid border-[var(--spc-view-info-border)]">
              {currentTenantMeta.code}
            </span>
          </div>
          <p className="hidden md:block m-0 mt-1 text-[13px] text-view-muted">
            Configure organization-wide holidays, regional festivals, and plant shutdown schedules per tenant &amp; branch. Checklists and Attendance policies respect these dates.
          </p>
        </div>

        {/* Dual Selectors: Company & Branch */}
        <div className="flex items-center gap-2 md:gap-2.5 flex-wrap w-full md:w-auto">
          {/* Company Selector (Master Admin only / Locked Badge for Tenant Admin) */}
          {isMasterAdmin ? (
            <div className="flex items-center gap-1.5 w-full sm:w-auto min-w-0">
              <Building size={15} className="text-view-muted shrink-0" />
              <select
                className="crm-saas-input w-full sm:w-auto min-w-0 flex-1 border border-solid border-[var(--spc-view-info-border)] bg-[var(--spc-view-info-bg)] text-[var(--spc-view-info)] px-3 py-2 text-[13px] font-bold cursor-pointer"
                value={selectedCompany}
                onChange={(e) => {
                  setSelectedCompany(e.target.value);
                  setSelectedBranch('All Branches');
                }}
                title="Select Tenant / Company"
              >
                {KNOWN_TENANTS.map(t => (
                  <option key={t.code} value={t.name}>{t.name} ({t.code})</option>
                ))}
              </select>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 w-full sm:w-auto px-3 py-2 rounded-xl border border-solid border-view-border bg-view-raised text-[13px] font-bold text-view-text">
              <Building size={15} className="text-accent shrink-0" />
              <span>{selectedCompany} ({currentTenantMeta.code})</span>
            </div>
          )}

          {/* Branch / Plant Selector */}
          <div className="min-w-0 w-full sm:w-auto sm:min-w-[220px] sm:max-w-[300px]">
            <UniversalBranchSelect
              mode="filter"
              value={selectedBranch}
              onChange={(val) => setSelectedBranch(val || 'All Branches')}
              branches={availableBranches}
              allValue="All Branches"
              allLabel="All Branches"
              title="BRANCH / PLANT SCOPE"
              triggerStyle={{
                minHeight: '36px',
                borderRadius: '8px'
              }}
            />
          </div>

          <button
            type="button"
            onClick={loadHolidays}
            title="Refresh Holidays List"
            className="crm-saas-btn-secondary border border-solid px-3.5 py-2 text-[13px] cursor-pointer flex items-center gap-1.5"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Refresh
          </button>
        </div>
      </div>

      {/* Filter & Action Card */}
      <div className="crm-saas-card bg-view-surface p-3 md:px-4 md:py-3 flex flex-col gap-2.5">
        {/* Row 1: Search Bar, Status Timing & Action Buttons */}
        <div data-panel-toolbar="" className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2 flex-wrap flex-1 min-w-0 w-full sm:w-auto">
            {/* Search Input */}
            <div className="relative w-full sm:w-[280px]">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-view-muted pointer-events-none" />
              <input
                className="crm-saas-input border border-solid w-full pl-8 pr-7 py-1.5 text-[13px]"
                type="text"
                placeholder="Search holiday name / date / branch..."
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setCurrentPage(1);
                }}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 bg-transparent border-0 cursor-pointer text-view-muted hover:text-view-text p-0.5 flex items-center justify-center"
                >
                  <X size={13} />
                </button>
              )}
            </div>

            {/* Time Filter Dropdown (Upcoming vs Past) */}
            <select
              className="crm-saas-input w-full sm:w-auto min-w-0 border border-solid px-3 py-1.5 text-[13px] font-semibold cursor-pointer"
              value={timeFilter}
              onChange={(e) => {
                setTimeFilter(e.target.value);
                setCurrentPage(1);
              }}
            >
              <option value="ALL">All Dates (Calendar Year)</option>
              <option value="UPCOMING">🟢 Upcoming Holidays</option>
              <option value="PAST">📜 Passed Holidays</option>
            </select>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-2 w-full sm:w-auto shrink-0 flex-wrap">
            <button
              type="button"
              onClick={handleOpenAdd}
              className="border-0 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 font-semibold text-[13px] cursor-pointer flex items-center gap-1.5 shadow-xs transition-colors"
            >
              <Plus size={15} /> Add Holiday
            </button>

            <button
              type="button"
              onClick={handleReset}
              title="Restore standard 10 National Gazetted Holidays"
              className="crm-saas-btn-secondary border border-solid px-3.5 py-2 text-[13px] text-view-muted hover:text-view-text cursor-pointer flex items-center gap-1.5"
            >
              <RefreshCw size={13} /> Reset Default
            </button>
          </div>
        </div>

        {/* Row 2: Type Filter Pills & Off Status Filter */}
        <div data-panel-toolbar="" className="flex items-center justify-between gap-2.5 md:gap-3 flex-wrap border-t border-solid border-view-border pt-2.5">
          <div className="flex items-center gap-1.5 flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar max-w-full w-full md:w-auto md:flex-wrap">
            <span className="shrink-0 text-xs font-bold text-view-muted mr-1">
              Category Filter:
            </span>
            <button
              type="button"
              onClick={() => setSelectedTypeFilter('ALL')}
              className={`shrink-0 tabular-nums px-2.5 py-1 rounded-full text-xs cursor-pointer border border-solid transition-colors ${
                selectedTypeFilter === 'ALL'
                  ? 'border-accent bg-accent text-white font-bold'
                  : 'border-view-border bg-view-raised text-view-muted font-medium hover:text-view-text hover:border-line-strong'
              }`}
            >
              All Types ({holidaysList.length})
            </button>

            {HOLIDAY_TYPES.map(t => {
              const count = holidaysList.filter(h => (h.type || 'COMPANY') === t.id).length;
              const isSelected = selectedTypeFilter === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedTypeFilter(t.id)}
                  style={isSelected ? { borderColor: t.color, backgroundColor: t.color } : undefined}
                  className={`shrink-0 tabular-nums px-2.5 py-1 rounded-full text-xs cursor-pointer border border-solid transition-colors ${
                    isSelected
                      ? 'text-white font-bold'
                      : 'border-view-border bg-view-raised text-view-muted font-medium hover:text-view-text hover:border-line-strong'
                  }`}
                >
                  {t.label} ({count})
                </button>
              );
            })}
          </div>

          {/* Quick Status Filter Pills */}
          <div className="flex items-center gap-1.5 flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar max-w-full w-full md:w-auto md:flex-wrap">
            <span className="shrink-0 text-xs font-bold text-view-muted mr-1">
              Status:
            </span>
            <button
              type="button"
              onClick={() => setStatusFilter('ALL')}
              className={`shrink-0 tabular-nums px-2.5 py-1 rounded-full text-xs cursor-pointer border border-solid transition-colors ${
                statusFilter === 'ALL'
                  ? 'border-ink bg-ink text-surface font-bold'
                  : 'border-view-border bg-view-surface text-view-muted font-medium hover:text-view-text hover:border-line-strong'
              }`}
            >
              All ({holidaysList.length})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('YES')}
              className={`shrink-0 tabular-nums px-2.5 py-1 rounded-full text-xs cursor-pointer border border-solid transition-colors ${
                statusFilter === 'YES'
                  ? 'border-emerald-600 bg-emerald-600 text-white font-bold'
                  : 'border-[var(--spc-view-success-border)] bg-[var(--spc-view-success-bg)] text-[var(--spc-view-success)] font-semibold hover:opacity-85'
              }`}
            >
              🟢 Off Days ({holidaysList.filter(h => h.is_holiday !== false).length})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('NO')}
              className={`shrink-0 tabular-nums px-2.5 py-1 rounded-full text-xs cursor-pointer border border-solid transition-colors ${
                statusFilter === 'NO'
                  ? 'border-slate-600 bg-slate-600 text-white font-bold'
                  : 'border-view-border bg-view-raised text-view-muted font-semibold hover:text-view-text hover:border-line-strong'
              }`}
            >
              💼 Working Days ({holidaysList.filter(h => h.is_holiday === false).length})
            </button>
          </div>
        </div>
      </div>

      {/* Holidays Table Container with Sticky Frozen Header */}
      <div className="crm-saas-card overflow-x-auto overflow-y-auto max-h-[clamp(16rem,60dvh,56rem)] bg-view-surface relative">
        <table
          data-column-resize-managed="true"
          style={{ minWidth: getTotalTableWidth() }}
          className="w-full table-fixed border-collapse text-left text-[13.5px]"
        >
          <thead className="sticky top-0 z-10 bg-view-raised">
            <tr className="bg-view-raised border-b border-solid border-view-border text-view-muted">
              <th
                style={{ width: colWidths.seq }}
                className="sticky top-0 z-10 px-2 py-3 text-center text-xs font-semibold uppercase tracking-wider bg-view-raised border-b border-solid border-view-border"
              >
                #
                <ColumnResizer colKey="seq" isResizing={resizingCol === 'seq'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
              </th>
              <th
                style={{ width: colWidths.date }}
                className="sticky top-0 z-10 px-4 py-3 text-xs font-semibold uppercase tracking-wider bg-view-raised border-b border-solid border-view-border"
              >
                Holiday Date &amp; Day
                <ColumnResizer colKey="date" isResizing={resizingCol === 'date'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
              </th>
              <th
                style={{ width: colWidths.name }}
                className="sticky top-0 z-10 px-4 py-3 text-xs font-semibold uppercase tracking-wider bg-view-raised border-b border-solid border-view-border"
              >
                Holiday Name &amp; Notes
                <ColumnResizer colKey="name" isResizing={resizingCol === 'name'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
              </th>
              <th
                style={{ width: colWidths.category }}
                className="sticky top-0 z-10 px-4 py-3 text-xs font-semibold uppercase tracking-wider bg-view-raised border-b border-solid border-view-border"
              >
                Holiday Category
                <ColumnResizer colKey="category" isResizing={resizingCol === 'category'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
              </th>
              <th
                style={{ width: colWidths.status }}
                className="sticky top-0 z-10 px-4 py-3 text-xs font-semibold uppercase tracking-wider bg-view-raised border-b border-solid border-view-border"
              >
                Holiday Status
                <ColumnResizer colKey="status" isResizing={resizingCol === 'status'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
              </th>
              <th
                style={{ width: colWidths.branch }}
                className="sticky top-0 z-10 px-4 py-3 text-xs font-semibold uppercase tracking-wider bg-view-raised border-b border-solid border-view-border"
              >
                Branch / Plant Scope
                <ColumnResizer colKey="branch" isResizing={resizingCol === 'branch'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
              </th>
              <th
                style={{ width: colWidths.timeline }}
                className="sticky top-0 z-10 px-4 py-3 text-xs font-semibold uppercase tracking-wider bg-view-raised border-b border-solid border-view-border"
              >
                Timeline
                <ColumnResizer colKey="timeline" isResizing={resizingCol === 'timeline'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
              </th>
              <th className="sticky top-0 z-10 min-w-[115px] px-4 py-3 text-right text-xs font-semibold uppercase tracking-wider bg-view-raised border-b border-solid border-view-border">
                Actions
              </th>
            </tr>
          </thead>
          <tbody>
            {paginatedHolidays.length === 0 && (
              <tr>
                <td colSpan={8} className="px-4 py-14 text-center text-view-muted">
                  <Calendar size={38} className="opacity-35 mx-auto mb-2 block" />
                  <div className="font-bold text-[15px] text-view-text">No Holidays Found</div>
                  <div className="text-[13px] mt-1">
                    {searchQuery ? `No holidays match "${searchQuery}".` : 'No holidays registered for this branch scope.'}
                  </div>
                  <button
                    type="button"
                    onClick={handleOpenAdd}
                    className="mt-3.5 border-0 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 text-[13px] font-semibold cursor-pointer inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Plus size={14} />
                    Add Holiday
                  </button>
                </td>
              </tr>
            )}

            {paginatedHolidays.map((h, idx) => {
              const isPast = h.date < todayStr;
              const isToday = h.date === todayStr;
              const d = new Date(`${h.date}T12:00:00+05:30`);
              const dayName = d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long' });
              const dateFormatted = d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' });
              const meta = HOLIDAY_TYPES.find(t => t.id === h.type) || HOLIDAY_TYPES[2];
              const isAllBranches = (h.branch_name || 'All Branches') === 'All Branches';

              return (
                <tr
                  key={h.id || `${h.date}_${idx}`}
                  className={`border-b border-solid border-view-border last:border-b-0 transition-colors hover:bg-view-raised/50 ${
                    isToday ? 'bg-[var(--spc-view-success-bg)]/50' : isPast ? 'bg-view-raised/30 opacity-80' : 'bg-transparent'
                  }`}
                >
                  {/* Sr No */}
                  <td className="px-2 py-3.5 text-center font-semibold text-view-muted text-xs tabular-nums">
                    {startIndex + idx + 1}
                  </td>

                  {/* Holiday Date & Day */}
                  <td className="px-4 py-3.5 align-top">
                    <div className="flex items-center gap-1.5 font-bold text-view-text tabular-nums">
                      <Calendar size={14} className="text-amber-500 shrink-0" />
                      <span>{dateFormatted}</span>
                    </div>
                    <div className="text-xs text-view-muted mt-0.5">
                      {dayName}
                    </div>
                  </td>

                  {/* Holiday Name & Notes */}
                  <td className="px-4 py-3.5 align-top">
                    <div className="font-bold text-view-text break-words leading-snug">
                      {h.name}
                    </div>
                    {h.description && (
                      <div className="text-xs text-view-muted mt-1 italic break-words">
                        &quot;{h.description}&quot;
                      </div>
                    )}
                  </td>

                  {/* Category Badge */}
                  <td className="px-4 py-3.5 align-top">
                    <span
                      style={{
                        backgroundColor: meta.bg,
                        color: meta.color,
                        borderColor: meta.border
                      }}
                      className="border border-solid px-2 py-0.5 rounded-md text-xs font-bold inline-flex items-center gap-1"
                    >
                      <Tag size={11} /> {meta.label}
                    </span>
                  </td>

                  {/* Holiday Status Badge (Off vs Working Day) */}
                  <td className="px-4 py-3.5 align-top">
                    {h.is_holiday !== false ? (
                      <span className="bg-[var(--spc-view-success-bg)] text-[var(--spc-view-success)] border border-solid border-[var(--spc-view-success-border)] px-2.5 py-0.5 rounded-full text-xs font-bold inline-flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                        YES (Holiday Off)
                      </span>
                    ) : (
                      <span className="bg-view-raised text-view-muted border border-solid border-view-border px-2.5 py-0.5 rounded-full text-xs font-bold inline-flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-slate-400 shrink-0" />
                        NO (Working Day)
                      </span>
                    )}
                  </td>

                  {/* Branch Scope */}
                  <td className="px-4 py-3.5 align-top">
                    <span
                      className={`border border-solid px-2 py-0.5 rounded-md text-xs font-bold inline-flex items-center gap-1 break-words ${
                        isAllBranches
                          ? 'bg-view-raised text-view-muted border-view-border'
                          : 'bg-[var(--spc-view-info-bg)] text-[var(--spc-view-info)] border-[var(--spc-view-info-border)]'
                      }`}
                    >
                      <MapPin size={11} className="shrink-0" /> {h.branch_name || 'All Branches'}
                    </span>
                  </td>

                  {/* Timeline Badge */}
                  <td className="px-4 py-3.5 align-top">
                    {isToday ? (
                      <span className="bg-[var(--spc-view-success-bg)] text-[var(--spc-view-success)] border border-solid border-[var(--spc-view-success-border)] px-2.5 py-0.5 rounded-full text-xs font-bold inline-block">
                        🟢 Today
                      </span>
                    ) : isPast ? (
                      <span className="bg-view-raised text-view-muted border border-solid border-view-border px-2.5 py-0.5 rounded-full text-xs font-semibold inline-block">
                        Passed
                      </span>
                    ) : (
                      <span className="bg-[var(--spc-view-warning-bg)] text-[var(--spc-view-warning)] border border-solid border-[var(--spc-view-warning-border)] px-2.5 py-0.5 rounded-full text-xs font-bold inline-block">
                        Upcoming
                      </span>
                    )}
                  </td>

                  {/* Actions */}
                  <td className="px-4 py-3.5 text-right align-top">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(h)}
                        title="Edit Holiday"
                        className="bg-[var(--spc-view-info-bg)] text-[var(--spc-view-info)] border border-solid border-[var(--spc-view-info-border)] px-2.5 py-1 rounded-lg cursor-pointer text-xs font-semibold inline-flex items-center gap-1 hover:opacity-85 transition-opacity"
                      >
                        <Edit3 size={12} /> Edit
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDelete(h)}
                        title="Delete Holiday"
                        className="bg-[var(--spc-view-danger-bg)] text-[var(--spc-view-danger)] border border-solid border-[var(--spc-view-danger-border)] px-2.5 py-1 rounded-lg cursor-pointer text-xs font-semibold inline-flex items-center gap-1 hover:opacity-85 transition-opacity"
                      >
                        <Trash2 size={12} /> Delete
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Unified Standard Table Pagination */}
      <StandardTablePagination
        currentPage={activePage}
        totalRecords={totalRecords}
        pageSize={pageSize === 'All' ? 100000 : Number(pageSize || 20)}
        onPageChange={setCurrentPage}
        onPageSizeChange={(newSize) => {
          setPageSize(newSize);
          setCurrentPage(1);
        }}
        style={{ marginTop: '0.35rem', borderRadius: '10px', paddingRight: '7rem' }}
      />

      {/* Modal: Add / Edit Holiday */}
      {modalOpen && (
        <div className="crm-saas-modal-backdrop z-[9999]">
          <div data-panel-dialog="" className="crm-saas-modal max-w-[520px] w-full overflow-hidden">
            {/* Modal Header */}
            <div data-panel-toolbar="" className="bg-gradient-to-br from-slate-800 to-slate-950 text-white p-3.5 md:px-6 md:py-4 flex justify-between items-center">
              <div className="flex items-center gap-2.5">
                <span className="text-xl leading-none">🎉</span>
                <div>
                  <h3 className="m-0 text-base font-bold text-white">
                    {editingHoliday ? 'Edit Holiday' : 'Add New Company Holiday'}
                  </h3>
                  <div className="text-xs text-sky-300 mt-0.5 tabular-nums">
                    🏢 {selectedCompany} ({currentTenantMeta.code})
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="bg-transparent border-0 text-white/80 hover:text-white hover:bg-white/10 cursor-pointer p-1.5 rounded-lg flex items-center justify-center transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Form */}
            <form onSubmit={handleSave} className="p-3.5 md:p-6 flex flex-col gap-3.5 md:gap-4">
              {/* Date & Type Row */}
              <div data-form-grid="" className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-xs text-view-text block mb-1.5">
                    📅 Holiday Date *
                  </label>
                  <input
                    className="crm-saas-input border border-solid w-full px-3 py-2 text-[13px] font-semibold tabular-nums"
                    type="date"
                    required
                    value={form.date}
                    onChange={(e) => setForm(prev => ({ ...prev, date: e.target.value }))}
                  />
                </div>

                <div>
                  <label className="font-bold text-xs text-view-text block mb-1.5">
                    🏷️ Category / Type
                  </label>
                  <select
                    className="crm-saas-input border border-solid w-full px-3 py-2 text-[13px] font-semibold cursor-pointer"
                    value={form.type}
                    onChange={(e) => setForm(prev => ({ ...prev, type: e.target.value }))}
                  >
                    {HOLIDAY_TYPES.map(t => (
                      <option key={t.id} value={t.id}>{t.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Holiday Status (Yes / No) Toggle */}
              <div
                className={`p-3.5 rounded-xl border border-solid flex flex-col gap-2 transition-colors ${
                  form.is_holiday
                    ? 'bg-[var(--spc-view-success-bg)] border-[var(--spc-view-success-border)]'
                    : 'bg-view-raised border-view-border'
                }`}
              >
                <label className="font-bold text-xs text-view-text">
                  🔔 Holiday Status: Is Company Closed / Paid Off?
                </label>
                <div className="flex flex-col sm:flex-row gap-2.5 sm:gap-4 flex-wrap">
                  <label
                    className={`flex items-center gap-2 cursor-pointer text-[13px] font-semibold ${
                      form.is_holiday ? 'text-[var(--spc-view-success)]' : 'text-view-muted'
                    }`}
                  >
                    <input
                      type="radio"
                      name="is_holiday_status"
                      checked={form.is_holiday === true}
                      onChange={() => setForm(prev => ({ ...prev, is_holiday: true }))}
                      className="cursor-pointer accent-emerald-600"
                    />
                    <span>🟢 YES — Official Holiday (Paid Off / Company Closed)</span>
                  </label>
                  <label
                    className={`flex items-center gap-2 cursor-pointer text-[13px] font-semibold ${
                      !form.is_holiday ? 'text-view-text' : 'text-view-muted'
                    }`}
                  >
                    <input
                      type="radio"
                      name="is_holiday_status"
                      checked={form.is_holiday === false}
                      onChange={() => setForm(prev => ({ ...prev, is_holiday: false }))}
                      className="cursor-pointer accent-slate-600"
                    />
                    <span>⚪ NO — Working Day (Festival Only / Company Open)</span>
                  </label>
                </div>
                <div
                  className={`text-xs italic ${
                    form.is_holiday ? 'text-[var(--spc-view-success)]' : 'text-view-muted'
                  }`}
                >
                  {form.is_holiday
                    ? '✓ Company is officially closed. Attendance marks holiday & checklists are deferred.'
                    : '✓ Normal working day. Displayed on calendar for awareness/greetings, but office/plant is open.'}
                </div>
              </div>

              {/* Holiday Name */}
              <div>
                <label className="font-bold text-xs text-view-text block mb-1.5">
                  🎉 Holiday Name *
                </label>
                <input
                  className="crm-saas-input border border-solid w-full px-3 py-2 text-[13px]"
                  type="text"
                  required
                  placeholder="e.g. Diwali, Republic Day, Founder's Day..."
                  value={form.name}
                  onChange={(e) => setForm(prev => ({ ...prev, name: e.target.value }))}
                />
              </div>

              {/* Branch Scope */}
              <div>
                <UniversalBranchSelect
                  mode="filter"
                  label="📍 Branch / Plant Scope"
                  value={form.branch_name || 'All Branches'}
                  onChange={(val) => setForm(prev => ({ ...prev, branch_name: val || 'All Branches' }))}
                  branches={availableBranches}
                  allValue="All Branches"
                  allLabel="All Branches (Tenant-wide Default)"
                  title="TARGET BRANCH"
                  triggerStyle={{
                    borderRadius: '8px',
                    border: '1px solid var(--border-color, #cbd5e1)',
                    minHeight: '38px'
                  }}
                />
                <div className="text-xs text-view-muted mt-1">
                  Choose &quot;All Branches&quot; for company-wide holidays, or target a specific manufacturing unit/plant.
                </div>
              </div>

              {/* Description / Notes */}
              <div>
                <label className="font-bold text-xs text-view-text block mb-1.5">
                  📝 Notes / Description (Optional)
                </label>
                <textarea
                  className="crm-saas-input border border-solid w-full px-3 py-2 text-[13px] resize-y"
                  placeholder="Optional details, shutdown guidelines, or circular notice..."
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm(prev => ({ ...prev, description: e.target.value }))}
                />
              </div>

              {/* Modal Actions */}
              <div className="flex justify-end gap-2.5 mt-1 border-t border-solid border-view-border pt-4">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="crm-saas-btn-secondary border border-solid px-4 py-2 text-[13px] text-view-muted hover:text-view-text cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="border-0 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-2 cursor-pointer disabled:cursor-not-allowed disabled:opacity-65 font-semibold text-[13px] flex items-center gap-1.5 transition-colors"
                >
                  {saving ? <RefreshCw size={14} className="animate-spin" /> : <ShieldCheck size={14} />}
                  {saving ? 'Saving...' : editingHoliday ? 'Update Holiday' : 'Save Holiday'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
