'use client';
import MobileTableView from '@/components/common/MobileTableView';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { 
  Clock, Search, Calendar, RefreshCw, Download, Filter, 
  Activity, Users, AlertTriangle, ShieldCheck, Layers, Eye, 
  ChevronLeft, ChevronRight, X, User, ArrowUpDown, ChevronDown, Check, UserCheck,
  Moon, Sun
} from 'lucide-react';
import { getAuditLogs, getAuditLogFilters } from '@/app/actions/audit';
import DateRangePicker, { computeDateRange } from '@/components/common/DateRangePicker';

const DEFAULT_COLUMNS = [
  { key: 'user', label: 'USER / EMPLOYEE', defaultWidth: 230, minWidth: 160 },
  { key: 'module', label: 'MODULE', defaultWidth: 140, minWidth: 100 },
  { key: 'action', label: 'ACTION', defaultWidth: 150, minWidth: 110 },
  { key: 'target', label: 'TARGET / ACTIVITY DETAILS', defaultWidth: 360, minWidth: 220 },
  { key: 'source', label: 'SOURCE / IP', defaultWidth: 140, minWidth: 100 },
  { key: 'timestamp', label: 'TIMESTAMP', defaultWidth: 210, minWidth: 160 },
  { key: 'view', label: 'VIEW', defaultWidth: 70, minWidth: 60, align: 'center' }
];

export default function AuditLogsConfig() {
  const todayIST = computeDateRange('today').startDate;
  const [logs, setLogs] = useState([]);
  const [stats, setStats] = useState({
    totalEvents: 0,
    todayEvents: 0,
    deleteEvents: 0,
    uniqueUsers: 0,
    offHoursEvents: 0,
    nightEvents: 0
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);

  // Filter options from backend
  const [userOptions, setUserOptions] = useState([]);

  // Active Filter state
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedModule, setSelectedModule] = useState('all');
  const [selectedAction, setSelectedAction] = useState('all');
  const [selectedUser, setSelectedUser] = useState('all');
  const [selectedTimeOfDay, setSelectedTimeOfDay] = useState('all'); // 'all' | 'off_hours' | 'day' | 'night' | 'custom'
  const [customTimeFrom, setCustomTimeFrom] = useState('19:00');
  const [customTimeTo, setCustomTimeTo] = useState('09:00');
  const [dateRangeQuick, setDateRangeQuick] = useState('today');
  const [dateFrom, setDateFrom] = useState(todayIST);
  const [dateTo, setDateTo] = useState(todayIST);

  // Searchable Employee Dropdown state
  const [isEmployeeDropdownOpen, setIsEmployeeDropdownOpen] = useState(false);
  const [employeeSearchInput, setEmployeeSearchInput] = useState('');
  const employeeDropdownRef = useRef(null);

  // Resizable columns state
  const [colWidths, setColWidths] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('audit_table_col_widths');
        if (saved) return JSON.parse(saved);
      } catch (e) {}
    }
    return {
      user: 230,
      module: 140,
      action: 150,
      target: 360,
      source: 140,
      timestamp: 210,
      view: 70
    };
  });
  const [resizingCol, setResizingCol] = useState(null);

  const handleMouseDownResize = (colKey, currentWidth, e) => {
    e.preventDefault();
    e.stopPropagation();
    setResizingCol(colKey);

    const startX = e.clientX;
    const colDef = DEFAULT_COLUMNS.find(c => c.key === colKey);
    const minW = colDef?.minWidth || 80;

    const onMouseMove = (moveEvent) => {
      const deltaX = moveEvent.clientX - startX;
      const newWidth = Math.max(minW, currentWidth + deltaX);
      setColWidths(prev => {
        const updated = { ...prev, [colKey]: newWidth };
        try {
          localStorage.setItem('audit_table_col_widths', JSON.stringify(updated));
        } catch (err) {}
        return updated;
      });
    };

    const onMouseUp = () => {
      setResizingCol(null);
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
    };

    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  };

  const handleTouchStartResize = (colKey, currentWidth, e) => {
    const touch = e.touches[0];
    if (!touch) return;
    setResizingCol(colKey);
    const startX = touch.clientX;
    const colDef = DEFAULT_COLUMNS.find(c => c.key === colKey);
    const minW = colDef?.minWidth || 80;

    const onTouchMove = (moveEvent) => {
      const currentTouch = moveEvent.touches[0];
      if (!currentTouch) return;
      const deltaX = currentTouch.clientX - startX;
      const newWidth = Math.max(minW, currentWidth + deltaX);
      setColWidths(prev => {
        const updated = { ...prev, [colKey]: newWidth };
        try {
          localStorage.setItem('audit_table_col_widths', JSON.stringify(updated));
        } catch (err) {}
        return updated;
      });
    };

    const onTouchEnd = () => {
      setResizingCol(null);
      document.removeEventListener('touchmove', onTouchMove);
      document.removeEventListener('touchend', onTouchEnd);
    };

    document.addEventListener('touchmove', onTouchMove);
    document.addEventListener('touchend', onTouchEnd);
  };

  const handleResetColWidth = (colKey) => {
    const colDef = DEFAULT_COLUMNS.find(c => c.key === colKey);
    if (!colDef) return;
    setColWidths(prev => {
      const updated = { ...prev, [colKey]: colDef.defaultWidth };
      try {
        localStorage.setItem('audit_table_col_widths', JSON.stringify(updated));
      } catch (err) {}
      return updated;
    });
  };

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [totalCount, setTotalCount] = useState(0);

  // Selected Log for detail modal
  const [selectedLogDetail, setSelectedLogDetail] = useState(null);

  // Close employee dropdown on click outside
  useEffect(() => {
    function handleClickOutside(event) {
      if (employeeDropdownRef.current && !employeeDropdownRef.current.contains(event.target)) {
        setIsEmployeeDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Load Filter metadata (Approved Users list)
  useEffect(() => {
    async function loadFilters() {
      const res = await getAuditLogFilters();
      if (res.success && res.users) {
        setUserOptions(res.users);
      }
    }
    loadFilters();
  }, []);

  // Quick Date Range Handler
  const handleQuickDate = (type) => {
    setDateRangeQuick(type);
    const today = new Date();
    const formatDate = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);

    if (type === 'all') {
      setDateFrom('');
      setDateTo('');
    } else if (type === 'today') {
      setDateFrom(formatDate(today));
      setDateTo(formatDate(today));
    } else if (type === 'yesterday') {
      const y = new Date();
      y.setDate(today.getDate() - 1);
      setDateFrom(formatDate(y));
      setDateTo(formatDate(y));
    } else if (type === '7days') {
      const past = new Date();
      past.setDate(today.getDate() - 7);
      setDateFrom(formatDate(past));
      setDateTo(formatDate(today));
    } else if (type === '30days') {
      const past = new Date();
      past.setDate(today.getDate() - 30);
      setDateFrom(formatDate(past));
      setDateTo(formatDate(today));
    }
    setCurrentPage(1);
  };

  // Main Data Fetcher
  const fetchLogs = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);

      const res = await getAuditLogs({
        page: currentPage,
        pageSize,
        search: searchQuery,
        dateFrom,
        dateTo,
        module: selectedModule,
        actionType: selectedAction,
        userId: selectedUser,
        timeOfDay: selectedTimeOfDay,
        customTimeFrom,
        customTimeTo
      });

      if (res.success) {
        setLogs(res.logs || []);
        setTotalCount(res.totalCount || 0);
        if (res.stats) {
          setStats({
            totalEvents: res.stats.totalEvents || 0,
            todayEvents: res.stats.todayEvents || 0,
            deleteEvents: res.stats.deleteEvents || 0,
            uniqueUsers: res.stats.uniqueUsers || 0,
            offHoursEvents: res.stats.offHoursEvents || 0,
            nightEvents: res.stats.nightEvents || 0
          });
        }
      } else {
        throw new Error(res.error || 'Failed to fetch audit logs');
      }
    } catch (err) {
      console.error('Audit Log Fetch Error:', err);
      setError(err.message || String(err));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [currentPage, pageSize, searchQuery, dateFrom, dateTo, selectedModule, selectedAction, selectedUser, selectedTimeOfDay, customTimeFrom, customTimeTo]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  // Reset Filters
  const handleResetFilters = () => {
    setSearchQuery('');
    setSelectedModule('all');
    setSelectedAction('all');
    setSelectedUser('all');
    setSelectedTimeOfDay('all');
    setCustomTimeFrom('19:00');
    setCustomTimeTo('09:00');
    setEmployeeSearchInput('');
    setIsEmployeeDropdownOpen(false);
    const todayRange = computeDateRange('today');
    setDateRangeQuick('today');
    setDateFrom(todayRange.startDate);
    setDateTo(todayRange.endDate);
    setCurrentPage(1);
  };

  // Export to CSV
  const handleExportCSV = () => {
    if (!logs || logs.length === 0) {
      alert('No logs available to export for the current filters.');
      return;
    }

    const headers = ['Timestamp', 'Employee Name', 'Email', 'Module', 'Action', 'Target / Details', 'IP / Source'];
    const rows = logs.map(l => [
      `"${l.time || ''}"`,
      `"${(l.user || '').replace(/"/g, '""')}"`,
      `"${(l.email || '').replace(/"/g, '""')}"`,
      `"${(l.module || '').replace(/"/g, '""')}"`,
      `"${(l.action || '').replace(/"/g, '""')}"`,
      `"${(l.target || '').replace(/"/g, '""')}"`,
      `"${(l.ip || '').replace(/"/g, '""')}"`
    ]);

    const csvContent = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Audit_Logs_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Format action badge classes (theme-safe across light, dark & custom themes)
  const getActionBadgeClass = (action = '') => {
    const act = action.toLowerCase();
    if (act.includes('delete') || act.includes('revoke') || act.includes('terminate')) {
      return 'bg-[var(--spc-view-danger-bg)] text-[var(--spc-view-danger)] border-[var(--spc-view-danger-border)]';
    }
    if (act.includes('create') || act.includes('add') || act.includes('register') || act.includes('insert')) {
      return 'bg-[var(--spc-view-success-bg)] text-[var(--spc-view-success)] border-[var(--spc-view-success-border)]';
    }
    if (act.includes('update') || act.includes('edit') || act.includes('assign') || act.includes('change') || act.includes('stage')) {
      return 'bg-[var(--spc-view-info-bg)] text-[var(--spc-view-info)] border-[var(--spc-view-info-border)]';
    }
    if (act.includes('export') || act.includes('import') || act.includes('download')) {
      return 'bg-[var(--spc-view-violet-bg)] text-[var(--spc-view-violet)] border-[var(--spc-view-violet-border)]';
    }
    if (act.includes('login') || act.includes('logout') || act.includes('auth') || act.includes('password')) {
      return 'bg-[var(--spc-view-warning-bg)] text-[var(--spc-view-warning)] border-[var(--spc-view-warning-border)]';
    }
    return 'bg-view-raised text-view-muted border-view-border';
  };

  // Format module badge classes (theme-safe across light, dark & custom themes)
  const getModuleBadgeClass = (module = '') => {
    const mod = module.toLowerCase();
    if (mod.includes('lead')) return 'bg-indigo-500/10 text-[var(--spc-view-info)] border-indigo-500/25';
    if (mod.includes('team')) return 'bg-pink-500/10 text-[var(--spc-view-danger)] border-pink-500/25';
    if (mod.includes('settings')) return 'bg-[var(--spc-view-warning-bg)] text-[var(--spc-view-warning)] border-[var(--spc-view-warning-border)]';
    if (mod.includes('auth')) return 'bg-amber-500/10 text-[var(--spc-view-warning)] border-amber-500/25';
    if (mod.includes('report') || mod.includes('data')) return 'bg-teal-500/10 text-[var(--spc-view-success)] border-teal-500/25';
    if (mod.includes('messag')) return 'bg-[var(--spc-view-success-bg)] text-[var(--spc-view-success)] border-[var(--spc-view-success-border)]';
    if (mod.includes('call')) return 'bg-[var(--spc-view-info-bg)] text-[var(--spc-view-info)] border-[var(--spc-view-info-border)]';
    return 'bg-view-raised text-view-muted border-view-border';
  };

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  return (
    <div className="p-6 w-full box-border flex flex-col gap-6">
      
      {/* Header Bar */}
      <div className="flex justify-between items-start flex-wrap gap-4">
        <div>
          <h2 className="text-view-text m-0 flex items-center gap-3 text-[1.4rem] font-extrabold tracking-tight">
            <Clock size={26} className="text-accent shrink-0" />
            Activity Audit Logs
          </h2>
          <p className="text-view-muted m-0 mt-1 text-[0.9rem]">
            Track, audit, and monitor all enterprise activities, user modifications, pipeline transitions, and security events.
          </p>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          <button
            type="button"
            onClick={() => fetchLogs(true)}
            disabled={loading || refreshing}
            className="crm-saas-btn-secondary border border-solid border-view-border bg-view-surface hover:bg-view-raised text-view-text flex items-center gap-2 px-4 py-2 text-[0.85rem] font-medium cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
          >
            <RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} />
            {refreshing ? 'Refreshing...' : 'Refresh Logs'}
          </button>

          <button
            type="button"
            onClick={handleExportCSV}
            disabled={logs.length === 0}
            className={`crm-saas-btn-primary border-0 flex items-center gap-2 px-4 py-2 text-[0.85rem] font-semibold ${
              logs.length === 0 ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
            }`}
          >
            <Download size={16} />
            Export CSV
          </button>
        </div>
      </div>

      {/* KPI Metric Summary Cards */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4">
        
        {/* Total System Events */}
        <div
          onClick={handleResetFilters}
          className="crm-saas-card crm-saas-card-interactive bg-view-surface border border-solid border-view-border rounded-2xl px-5 py-4 flex items-center gap-4 cursor-pointer"
          title="Click to view all enterprise system logs (reset filters)"
        >
          <div className="bg-[var(--spc-view-info-bg)] border border-solid border-[var(--spc-view-info-border)] p-3 rounded-xl text-[var(--spc-view-info)] shrink-0">
            <Activity size={22} />
          </div>
          <div className="min-w-0">
            <div className="text-[0.8rem] text-view-muted font-medium">Total System Events</div>
            <div className="text-[1.35rem] font-bold text-view-text tabular-nums">{stats.totalEvents.toLocaleString()}</div>
          </div>
        </div>

        {/* Activities Today */}
        <div
          onClick={() => {
            const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
            if (dateRangeQuick === 'today') {
              setDateRangeQuick('all');
              setDateFrom('');
              setDateTo('');
            } else {
              setDateRangeQuick('today');
              setDateFrom(todayStr);
              setDateTo(todayStr);
            }
            setCurrentPage(1);
          }}
          className={`crm-saas-card crm-saas-card-interactive rounded-2xl px-5 py-4 flex items-center gap-4 cursor-pointer border-solid ${
            dateRangeQuick === 'today'
              ? 'bg-[var(--spc-view-success-bg)] border-2 border-[var(--spc-view-success)] shadow-card-hover'
              : 'bg-view-surface border border-view-border'
          }`}
          title="Click to quickly filter Today's events in IST"
        >
          <div className="bg-[var(--spc-view-success-bg)] border border-solid border-[var(--spc-view-success-border)] p-3 rounded-xl text-[var(--spc-view-success)] shrink-0">
            <Clock size={22} />
          </div>
          <div className="min-w-0">
            <div className="text-[0.8rem] text-view-muted font-medium flex items-center gap-1.5 flex-wrap">
              <span>Activities Today</span>
              {dateRangeQuick === 'today' && (
                <span className="text-[0.65rem] font-bold bg-[var(--spc-view-success-fill)] text-white px-1.5 py-0.5 rounded">FILTERED</span>
              )}
            </div>
            <div className="text-[1.35rem] font-bold text-[var(--spc-view-success)] tabular-nums">{stats.todayEvents.toLocaleString()}</div>
          </div>
        </div>

        {/* 🌙 Off-Hours & Night Shift Events Quick KPI */}
        <div
          onClick={() => {
            setSelectedTimeOfDay(prev => prev === 'off_hours' ? 'all' : 'off_hours');
            setCurrentPage(1);
          }}
          className={`crm-saas-card crm-saas-card-interactive rounded-2xl px-5 py-4 flex items-center gap-4 cursor-pointer border-solid ${
            selectedTimeOfDay === 'off_hours' || selectedTimeOfDay === 'night'
              ? 'bg-[var(--spc-view-violet-bg)] border-2 border-[var(--spc-view-violet)] shadow-card-hover'
              : 'bg-view-surface border border-view-border'
          }`}
          title="Click to quickly filter Off-Hours activities (≥19:00 to ≤09:00)"
        >
          <div className="bg-[var(--spc-view-violet-bg)] border border-solid border-[var(--spc-view-violet-border)] p-3 rounded-xl text-[var(--spc-view-violet)] shrink-0">
            <Moon size={22} />
          </div>
          <div className="min-w-0">
            <div className="text-[0.8rem] text-view-muted font-medium flex items-center gap-1.5 flex-wrap">
              <span>Off-Hours / Night</span>
              {(selectedTimeOfDay === 'off_hours' || selectedTimeOfDay === 'night') && (
                <span className="text-[0.65rem] font-bold bg-violet-600 text-white px-1.5 py-0.5 rounded">FILTERED</span>
              )}
            </div>
            <div className="text-[1.35rem] font-bold text-[var(--spc-view-violet)] tabular-nums">{(stats.offHoursEvents || stats.nightEvents || 0).toLocaleString()}</div>
          </div>
        </div>

        {/* Registered Users */}
        <div className="crm-saas-card bg-view-surface border border-solid border-view-border rounded-2xl px-5 py-4 flex items-center gap-4">
          <div className="bg-sky-500/10 border border-solid border-sky-500/25 p-3 rounded-xl text-[var(--spc-view-info)] shrink-0">
            <Users size={22} />
          </div>
          <div className="min-w-0">
            <div className="text-[0.8rem] text-view-muted font-medium">Registered Users</div>
            <div className="text-[1.35rem] font-bold text-view-text tabular-nums">{stats.uniqueUsers}</div>
          </div>
        </div>

        {/* Delete / Critical Events */}
        <div
          onClick={() => {
            setSelectedAction(prev => prev === 'delete' ? 'all' : 'delete');
            setCurrentPage(1);
          }}
          className={`crm-saas-card crm-saas-card-interactive rounded-2xl px-5 py-4 flex items-center gap-4 cursor-pointer border-solid ${
            selectedAction === 'delete'
              ? 'bg-[var(--spc-view-danger-bg)] border-2 border-[var(--spc-view-danger)] shadow-card-hover'
              : 'bg-view-surface border border-view-border'
          }`}
          title="Click to quickly filter Delete / Critical events"
        >
          <div className="bg-[var(--spc-view-danger-bg)] border border-solid border-[var(--spc-view-danger-border)] p-3 rounded-xl text-[var(--spc-view-danger)] shrink-0">
            <AlertTriangle size={22} />
          </div>
          <div className="min-w-0">
            <div className="text-[0.8rem] text-view-muted font-medium flex items-center gap-1.5 flex-wrap">
              <span>Delete / Critical</span>
              {selectedAction === 'delete' && (
                <span className="text-[0.65rem] font-bold bg-[var(--spc-view-danger-fill)] text-white px-1.5 py-0.5 rounded">FILTERED</span>
              )}
            </div>
            <div className="text-[1.35rem] font-bold text-[var(--spc-view-danger)] tabular-nums">{stats.deleteEvents.toLocaleString()}</div>
          </div>
        </div>

      </div>

      {/* Error Message */}
      {error && (
        <div className="p-4 bg-[var(--spc-view-danger-bg)] border border-solid border-[var(--spc-view-danger-border)] text-[var(--spc-view-danger)] rounded-xl flex items-center gap-2 text-sm font-medium">
          <AlertTriangle size={18} className="shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Filter Toolbar Box */}
      <div className="crm-saas-card bg-view-surface border border-solid border-view-border rounded-2xl p-5 flex flex-col gap-4">
        
        {/* Row 1: Search & Quick Date Presets */}
        <div className="flex gap-4 flex-wrap items-center">
          
          {/* Search Box */}
          <div className="crm-saas-input flex items-center gap-2 bg-canvas px-3.5 py-2 rounded-xl border border-solid border-view-border flex-1 min-w-0 w-full sm:w-auto sm:min-w-[260px]">
            <Search size={18} className="text-view-muted shrink-0" />
            <input
              type="text"
              placeholder="Search action, target description, employee, email or IP..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setCurrentPage(1);
              }}
              className="border-0 outline-none bg-transparent text-view-text w-full text-[0.85rem]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="bg-transparent border-0 cursor-pointer p-0 text-view-muted hover:text-view-text transition-colors inline-flex"
              >
                <X size={16} />
              </button>
            )}
          </div>

          {/* Quick Date Presets & Custom Modal */}
          <DateRangePicker
            preset={dateRangeQuick}
            startDate={dateFrom}
            endDate={dateTo}
            allowAllTime={true}
            title="Filter Audit Logs by Date"
            onChange={({ preset, startDate, endDate }) => {
              setDateRangeQuick(preset);
              setDateFrom(startDate);
              setDateTo(endDate);
              setCurrentPage(1);
            }}
          />

        </div>

        {/* Row 2: Dropdowns (Module, Action, User, Time/Shift) + Reset Button */}
        <div className="flex gap-3 flex-wrap items-center">
          
          {/* Module Filter */}
          <div className="flex items-center gap-1.5">
            <span className="text-[0.8rem] text-view-muted font-medium">Module:</span>
            <select
              value={selectedModule}
              onChange={(e) => {
                setSelectedModule(e.target.value);
                setCurrentPage(1);
              }}
              className="crm-saas-input px-3 py-1.5 bg-canvas border border-solid border-view-border rounded-lg text-view-text text-[0.8rem] outline-none cursor-pointer"
            >
              <option value="all">All Modules</option>
              <option value="Leads & CRM">Leads & CRM</option>
              <option value="Team & Access">Team & Access</option>
              <option value="Enterprise Settings">Enterprise Settings</option>
              <option value="Auth & Security">Auth & Security</option>
              <option value="Data & Reports">Data & Reports</option>
              <option value="Messaging">Messaging</option>
              <option value="Call Center">Call Center</option>
            </select>
          </div>

          {/* Action Type Filter */}
          <div className="flex items-center gap-1.5">
            <span className="text-[0.8rem] text-view-muted font-medium">Action:</span>
            <select
              value={selectedAction}
              onChange={(e) => {
                setSelectedAction(e.target.value);
                setCurrentPage(1);
              }}
              className="crm-saas-input px-3 py-1.5 bg-canvas border border-solid border-view-border rounded-lg text-view-text text-[0.8rem] outline-none cursor-pointer"
            >
              <option value="all">All Actions</option>
              <option value="create">Create Events</option>
              <option value="update">Update Events</option>
              <option value="delete">Delete Events</option>
              <option value="assign">Assign Events</option>
              <option value="stage">Stage / Status Changes</option>
              <option value="export">Export / Download</option>
              <option value="login">Login / Logout</option>
              <option value="password">Password / Role Changes</option>
              <option value="config">Settings / Config</option>
            </select>
          </div>

          {/* Time / Shift Filter (Night & Off-Hours Support) */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[0.8rem] text-view-muted font-medium">Shift / Hours:</span>
            <select
              value={selectedTimeOfDay}
              onChange={(e) => {
                setSelectedTimeOfDay(e.target.value);
                setCurrentPage(1);
              }}
              className={`crm-saas-input px-3 py-1.5 rounded-lg text-[0.8rem] outline-none cursor-pointer border border-solid ${
                selectedTimeOfDay !== 'all'
                  ? 'bg-[var(--spc-view-violet-bg)] border-[var(--spc-view-violet-border)] text-[var(--spc-view-violet)] font-semibold'
                  : 'bg-canvas border-view-border text-view-text font-normal'
              }`}
            >
              <option value="all">⏱️ All Hours 24</option>
              <option value="off_hours">🌙 Off hours (≥19:00 to ≤09:00)</option>
              <option value="day">☀️ Day Shift (≥09:00 to &lt; 19:00)</option>
              <option value="night">🦉 Night shift (≥20:00 to ≤08:00)</option>
              <option value="custom">⚙️ Add Custom Hours</option>
            </select>

            {selectedTimeOfDay === 'custom' && (
              <div className="inline-flex items-center gap-1.5 bg-[var(--spc-view-violet-bg)] px-2.5 py-1 rounded-lg border border-solid border-[var(--spc-view-violet-border)]">
                <span className="text-[0.75rem] font-semibold text-[var(--spc-view-violet)]">From:</span>
                <input
                  type="time"
                  value={customTimeFrom}
                  onChange={(e) => {
                    setCustomTimeFrom(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="px-1.5 py-0.5 border border-solid border-[var(--spc-view-violet-border)] rounded-md text-[0.75rem] bg-view-surface text-view-text font-semibold outline-none cursor-pointer tabular-nums"
                />
                <span className="text-[0.75rem] font-semibold text-[var(--spc-view-violet)]">To:</span>
                <input
                  type="time"
                  value={customTimeTo}
                  onChange={(e) => {
                    setCustomTimeTo(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="px-1.5 py-0.5 border border-solid border-[var(--spc-view-violet-border)] rounded-md text-[0.75rem] bg-view-surface text-view-text font-semibold outline-none cursor-pointer tabular-nums"
                />
              </div>
            )}
          </div>

          {/* User / Employee Searchable Filter */}
          <div ref={employeeDropdownRef} className="relative flex items-center gap-1.5">
            <span className="text-[0.8rem] text-view-muted font-medium">Employee:</span>
            
            <button
              type="button"
              onClick={() => {
                setIsEmployeeDropdownOpen(prev => !prev);
                setEmployeeSearchInput('');
              }}
              className={`crm-saas-input inline-flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg text-[0.8rem] outline-none cursor-pointer w-full sm:w-auto min-w-0 sm:min-w-[180px] sm:max-w-[260px] text-left border border-solid ${
                selectedUser !== 'all'
                  ? 'bg-[var(--spc-view-info-bg)] border-[var(--spc-view-info-border)] text-[var(--spc-view-info)] font-semibold'
                  : 'bg-canvas border-view-border text-view-text font-normal'
              }`}
            >
              <div className="flex items-center gap-1.5 overflow-hidden text-ellipsis whitespace-nowrap">
                <UserCheck size={14} className={selectedUser !== 'all' ? 'text-[var(--spc-view-info)] shrink-0' : 'text-view-muted shrink-0'} />
                <span className="overflow-hidden text-ellipsis whitespace-nowrap">
                  {selectedUser === 'all'
                    ? 'All Approved Staff'
                    : (userOptions.find(u => (u.email === selectedUser || u.id === selectedUser || u.user_id === selectedUser))?.emp_name || selectedUser)}
                </span>
              </div>
              <ChevronDown
                size={14}
                className={`text-view-muted shrink-0 transition-transform duration-200 ${
                  isEmployeeDropdownOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {/* Dropdown Menu */}
            {isEmployeeDropdownOpen && (
              <div className="absolute top-[calc(100%+6px)] left-0 z-50 w-[min(calc(100vw-24px),320px)] sm:w-[320px] bg-view-surface border border-solid border-view-border rounded-xl shadow-modal overflow-hidden flex flex-col">
                {/* Search Header */}
                <div className="px-3 py-2.5 border-0 border-b border-solid border-view-border bg-canvas flex items-center gap-2">
                  <Search size={14} className="text-view-muted shrink-0" />
                  <input
                    type="text"
                    placeholder="Search name, code, department..."
                    value={employeeSearchInput}
                    onChange={(e) => setEmployeeSearchInput(e.target.value)}
                    autoFocus
                    className="border-0 outline-none bg-transparent text-view-text text-[0.8rem] w-full"
                  />
                  {employeeSearchInput && (
                    <button
                      type="button"
                      onClick={() => setEmployeeSearchInput('')}
                      className="bg-transparent border-0 cursor-pointer p-0 text-view-muted hover:text-view-text transition-colors inline-flex"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>

                {/* Staff List */}
                <div className="max-h-[240px] overflow-y-auto py-1">
                  {/* All Option */}
                  <div
                    onClick={() => {
                      setSelectedUser('all');
                      setIsEmployeeDropdownOpen(false);
                      setCurrentPage(1);
                    }}
                    className={`px-3 py-2 flex items-center justify-between cursor-pointer text-[0.8rem] transition-colors ${
                      selectedUser === 'all'
                        ? 'text-accent font-semibold bg-[var(--spc-view-info-bg)]'
                        : 'text-view-text font-normal bg-transparent hover:bg-view-raised'
                    }`}
                  >
                    <span className="tabular-nums">All Approved Employees ({userOptions.length})</span>
                    {selectedUser === 'all' && <Check size={14} className="text-accent shrink-0" />}
                  </div>

                  {/* Filtered Users */}
                  {userOptions
                    .filter(u => {
                      if (!employeeSearchInput) return true;
                      const q = employeeSearchInput.toLowerCase();
                      return (
                        (u.emp_name && u.emp_name.toLowerCase().includes(q)) ||
                        (u.email && u.email.toLowerCase().includes(q)) ||
                        (u.emp_id && u.emp_id.toLowerCase().includes(q)) ||
                        (u.department && u.department.toLowerCase().includes(q))
                      );
                    })
                    .map((u, index) => {
                      const userKey = u.email || u.id || u.user_id || String(index);
                      const isSelected = selectedUser === userKey || selectedUser === u.email || selectedUser === u.user_id;

                      return (
                        <div
                          key={userKey}
                          onClick={() => {
                            setSelectedUser(u.email || u.user_id || u.id);
                            setIsEmployeeDropdownOpen(false);
                            setCurrentPage(1);
                          }}
                          className={`px-3 py-2 flex items-center justify-between cursor-pointer text-[0.8rem] border-0 border-b border-solid border-view-border/40 transition-colors ${
                            isSelected
                              ? 'text-accent font-semibold bg-[var(--spc-view-info-bg)]'
                              : 'text-view-text font-normal bg-transparent hover:bg-view-raised'
                          }`}
                        >
                          <div className="flex flex-col gap-0.5 overflow-hidden">
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold truncate">{u.emp_name}</span>
                              {u.emp_id && (
                                <span className="text-[0.7rem] px-1.5 py-0.5 bg-[var(--spc-view-info-bg)] border border-solid border-[var(--spc-view-info-border)] text-[var(--spc-view-info)] rounded font-bold tabular-nums shrink-0">
                                  {u.emp_id}
                                </span>
                              )}
                            </div>
                            <span className="text-[0.72rem] text-view-muted overflow-hidden text-ellipsis whitespace-nowrap">
                              {u.email} {u.department ? `• ${u.department}` : ''}
                            </span>
                          </div>
                          {isSelected && <Check size={15} className="text-accent shrink-0" />}
                        </div>
                      );
                    })}

                  {userOptions.length > 0 && userOptions.filter(u => {
                    if (!employeeSearchInput) return true;
                    const q = employeeSearchInput.toLowerCase();
                    return (
                      (u.emp_name && u.emp_name.toLowerCase().includes(q)) ||
                      (u.email && u.email.toLowerCase().includes(q)) ||
                      (u.emp_id && u.emp_id.toLowerCase().includes(q)) ||
                      (u.department && u.department.toLowerCase().includes(q))
                    );
                  }).length === 0 && (
                    <div className="p-4 text-center text-[0.78rem] text-view-muted">
                      No approved employee matches &quot;{employeeSearchInput}&quot;
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Reset Filters */}
          {(searchQuery || selectedModule !== 'all' || selectedAction !== 'all' || selectedUser !== 'all' || selectedTimeOfDay !== 'all' || dateRangeQuick !== 'today' || dateFrom !== todayIST || dateTo !== todayIST) && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-[var(--spc-view-danger-bg)] text-[var(--spc-view-danger)] border border-solid border-[var(--spc-view-danger-border)] rounded-lg cursor-pointer text-[0.8rem] font-medium hover:brightness-95 transition-all"
            >
              <X size={14} />
              Reset Filters
            </button>
          )}

        </div>

      </div>

      {/* Audit Logs Data Table Container */}
      <div className="crm-saas-card bg-view-surface rounded-2xl border border-solid border-view-border overflow-hidden">
        
        {loading && !refreshing ? (
          <div className="px-8 py-16 text-center text-view-muted flex flex-col items-center justify-center gap-4">
            <RefreshCw size={28} className="animate-spin text-accent" />
            <div className="text-sm font-medium">Loading audit log records...</div>
          </div>
        ) : logs.length === 0 ? (
          <div className="px-8 py-16 text-center text-view-muted flex flex-col items-center justify-center gap-2">
            <Layers size={36} className="opacity-50 mb-2" />
            <div className="text-[1.05rem] font-semibold text-view-text">No Audit Logs Found</div>
            <div className="text-[0.85rem]">No activity records match your current filter parameters. Try clearing the search or date filter.</div>
          </div>
        ) : (
          <div className="overflow-x-auto overflow-y-auto max-h-[calc(100vh-350px)] relative">
            <MobileTableView id="Settings/AuditLogsConfig-1"><table className="w-max min-w-full border-collapse text-[0.85rem] text-left table-fixed">
              <thead className="sticky top-0 z-20 bg-view-raised">
                <tr className="text-view-muted">
                  {DEFAULT_COLUMNS.map((col, idx) => {
                    const width = colWidths[col.key] || col.defaultWidth;
                    return (
                      <th
                        key={col.key}
                        className={`relative px-4 py-3.5 font-semibold text-xs uppercase tracking-wider box-border align-middle bg-view-raised border-0 border-b border-solid border-view-border shadow-card ${
                          col.align === 'center' ? 'text-center' : 'text-left'
                        }`}
                        style={{
                          width: `${width}px`,
                          minWidth: `${col.minWidth}px`,
                          maxWidth: `${width}px`
                        }}
                      >
                        <div className={`flex items-center pr-2 ${col.align === 'center' ? 'justify-center' : 'justify-between'}`}>
                          <span className="whitespace-normal break-words leading-snug">{col.label}</span>
                        </div>

                        {/* Draggable Resizer between columns */}
                        {idx < DEFAULT_COLUMNS.length - 1 && (
                          <div
                            onMouseDown={(e) => handleMouseDownResize(col.key, width, e)}
                            onTouchStart={(e) => handleTouchStartResize(col.key, width, e)}
                            onClick={(e) => e.stopPropagation()}
                            onDoubleClick={() => handleResetColWidth(col.key)}
                            className={`column-resizer absolute -right-1.5 top-0 h-full w-3.5 cursor-col-resize select-none touch-none z-25 flex items-center justify-center ${resizingCol === col.key ? 'is-resizing' : ''}`}
                            title="Drag to resize column width | Double-click to reset"
                          >
                            <div
                              className={`resizer-bar h-3/4 rounded-sm transition-all duration-150 ${
                                resizingCol === col.key
                                  ? 'w-1 bg-accent shadow-card'
                                  : 'w-[3px] bg-line-strong'
                              }`}
                            />
                          </div>
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {logs.map((log) => {
                  const userName = log.user || log.emp_name || (log.email ? log.email.split('@')[0] : 'System User');
                  const actionClass = getActionBadgeClass(log.action);
                  const moduleName = log.module || 'Leads & Pipeline';
                  const moduleClass = getModuleBadgeClass(moduleName);
                  const initials = userName
                    .split(' ')
                    .filter(Boolean)
                    .slice(0, 2)
                    .map(p => p[0])
                    .join('')
                    .toUpperCase();
                  const timeDisplay = log.time || (log.created_at ? new Date(log.created_at).toLocaleString('en-IN', {
                    timeZone: 'Asia/Kolkata',
                    day: '2-digit', month: '2-digit', year: 'numeric',
                    hour: '2-digit', minute: '2-digit', second: '2-digit',
                    hour12: true
                  }) : '—');
                  const ipDisplay = log.ip || log.ip_address || 'Web App';

                  return (
                    <tr
                      key={log.id}
                      className={`border-0 border-b border-solid border-view-border border-l-4 transition-colors ${
                        log.isLateNight
                          ? 'border-l-pink-600 bg-pink-500/5 hover:bg-pink-500/10'
                          : (log.isNight
                              ? 'border-l-violet-600 bg-violet-500/5 hover:bg-violet-500/10'
                              : 'border-l-transparent bg-transparent hover:bg-view-raised/60')
                      }`}
                    >
                      {/* User Column */}
                      <td
                        className="px-4 py-3.5 overflow-hidden align-middle"
                        style={{ width: `${colWidths.user || 230}px`, minWidth: '160px', maxWidth: `${colWidths.user || 230}px` }}
                      >
                        <div className="flex items-center gap-2.5">
                          <div
                            className={`w-8 h-8 rounded-full text-white flex items-center justify-center text-[0.75rem] font-bold shrink-0 ${
                              log.isLateNight ? 'bg-pink-700' : (log.isNight ? 'bg-violet-700' : 'bg-accent')
                            }`}
                          >
                            {initials || 'U'}
                          </div>
                          <div className="min-w-0 overflow-hidden">
                            <div className="text-view-text font-semibold text-[0.85rem] whitespace-nowrap overflow-hidden text-ellipsis">
                              {userName}
                            </div>
                            <div className="text-view-muted text-[0.75rem] whitespace-nowrap overflow-hidden text-ellipsis">
                              {log.email || '—'}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Module Badge */}
                      <td
                        className="px-4 py-3.5 overflow-hidden align-middle"
                        style={{ width: `${colWidths.module || 140}px`, minWidth: '100px', maxWidth: `${colWidths.module || 140}px` }}
                      >
                        <span className={`inline-block px-2.5 py-1 rounded-md border border-solid text-[0.75rem] font-semibold max-w-full overflow-hidden text-ellipsis whitespace-nowrap ${moduleClass}`}>
                          {moduleName}
                        </span>
                      </td>

                      {/* Action Badge */}
                      <td
                        className="px-4 py-3.5 overflow-hidden align-middle"
                        style={{ width: `${colWidths.action || 150}px`, minWidth: '110px', maxWidth: `${colWidths.action || 150}px` }}
                      >
                        <span className={`inline-block px-2.5 py-1 rounded-md border border-solid text-[0.75rem] font-semibold max-w-full overflow-hidden text-ellipsis whitespace-nowrap ${actionClass}`}>
                          {log.action || 'Activity'}
                        </span>
                      </td>

                      {/* Target / Details */}
                      <td
                        className="px-4 py-3.5 text-view-text leading-snug align-middle"
                        style={{ width: `${colWidths.target || 360}px`, minWidth: '220px', maxWidth: `${colWidths.target || 360}px` }}
                      >
                        <div className="break-words whitespace-normal text-[0.85rem]">
                          {log.target || '—'}
                        </div>
                      </td>

                      {/* IP / Source */}
                      <td
                        className="px-4 py-3.5 text-view-muted text-[0.8rem] whitespace-nowrap overflow-hidden text-ellipsis align-middle"
                        style={{ width: `${colWidths.source || 140}px`, minWidth: '100px', maxWidth: `${colWidths.source || 140}px` }}
                      >
                        <span className="inline-flex items-center gap-1.5 bg-canvas px-2 py-0.5 rounded border border-solid border-view-border text-[0.75rem] font-medium tabular-nums">
                          🌐 {ipDisplay}
                        </span>
                      </td>

                      {/* Timestamp & Shift Indicator */}
                      <td
                        className="px-4 py-3.5 whitespace-nowrap align-middle"
                        style={{ width: `${colWidths.timestamp || 210}px`, minWidth: '160px', maxWidth: `${colWidths.timestamp || 210}px` }}
                      >
                        <div className="font-semibold text-view-text text-[0.82rem] tabular-nums">{timeDisplay}</div>
                        {log.isNightShift ? (
                          <div className="mt-1">
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-pink-500/10 text-pink-600 border border-solid border-pink-500/25 text-[0.7rem] font-bold tabular-nums">
                              🦉 Night shift (≥20:00 to ≤08:00)
                            </span>
                          </div>
                        ) : log.isOffHours ? (
                          <div className="mt-1">
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--spc-view-violet-bg)] text-[var(--spc-view-violet)] border border-solid border-[var(--spc-view-violet-border)] text-[0.7rem] font-semibold tabular-nums">
                              🌙 Off hours (≥19:00 to ≤09:00)
                            </span>
                          </div>
                        ) : (
                          <div className="mt-1">
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--spc-view-success-bg)] text-[var(--spc-view-success)] border border-solid border-[var(--spc-view-success-border)] text-[0.7rem] font-medium tabular-nums">
                              ☀️ Day Shift (≥09:00 to &lt; 19:00)
                            </span>
                          </div>
                        )}
                      </td>

                      {/* Inspect Modal Button */}
                      <td
                        className="px-4 py-3.5 text-center align-middle"
                        style={{ width: `${colWidths.view || 70}px`, minWidth: '60px', maxWidth: `${colWidths.view || 70}px` }}
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedLogDetail(log)}
                          title="Inspect Details"
                          className="bg-canvas hover:bg-view-raised border border-solid border-view-border rounded-md p-1.5 cursor-pointer text-view-muted hover:text-view-text inline-flex items-center justify-center transition-colors"
                        >
                          <Eye size={15} />
                        </button>
                      </td>

                    </tr>
                  );
                })}
              </tbody>
            </table></MobileTableView>
          </div>
        )}

        {/* Pagination Bar */}
        <div className="flex justify-between items-center px-5 py-3.5 border-0 border-t border-solid border-view-border bg-view-surface flex-wrap gap-3">
          <div className="flex items-center gap-3 text-[0.85rem] text-view-muted flex-wrap">
            <span className="tabular-nums">
              Showing {totalCount === 0 ? 0 : (currentPage - 1) * pageSize + 1} to {Math.min(currentPage * pageSize, totalCount)} of {totalCount.toLocaleString()} logs
            </span>
            <div className="flex items-center gap-1.5">
              <span>Per page:</span>
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setCurrentPage(1);
                }}
                className="crm-saas-input px-2 py-1 bg-canvas border border-solid border-view-border rounded-md text-view-text text-[0.8rem] outline-none cursor-pointer tabular-nums"
              >
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
                <option value={250}>250</option>
              </select>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
              disabled={currentPage <= 1 || loading}
              className={`crm-saas-btn-secondary flex items-center gap-1 px-3 py-1.5 bg-canvas border border-solid border-view-border rounded-md text-[0.8rem] ${
                currentPage <= 1
                  ? 'text-view-muted cursor-not-allowed opacity-50'
                  : 'text-view-text cursor-pointer hover:bg-view-raised'
              }`}
            >
              <ChevronLeft size={16} />
              Previous
            </button>

            <span className="text-[0.85rem] text-view-text font-semibold px-2 tabular-nums">
              Page {currentPage} of {totalPages}
            </span>

            <button
              type="button"
              onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
              disabled={currentPage >= totalPages || loading}
              className={`crm-saas-btn-secondary flex items-center gap-1 px-3 py-1.5 bg-canvas border border-solid border-view-border rounded-md text-[0.8rem] ${
                currentPage >= totalPages
                  ? 'text-view-muted cursor-not-allowed opacity-50'
                  : 'text-view-text cursor-pointer hover:bg-view-raised'
              }`}
            >
              Next
              <ChevronRight size={16} />
            </button>
          </div>
        </div>

      </div>

      {/* Row Details Inspector Modal */}
      {selectedLogDetail && (
        <div className="crm-saas-modal-backdrop z-[1000]">
          <div className="crm-saas-modal bg-view-surface rounded-2xl border border-solid border-view-border w-full max-w-[600px] p-6">
            <div className="flex justify-between items-center mb-5 gap-3">
              <h3 className="m-0 text-view-text flex items-center gap-2 text-[1.15rem] font-extrabold">
                <ShieldCheck size={20} className="text-accent shrink-0" />
                Audit Log Event Details
              </h3>
              <button
                type="button"
                onClick={() => setSelectedLogDetail(null)}
                className="bg-transparent border-0 cursor-pointer text-view-muted hover:text-view-text hover:bg-view-raised p-1.5 rounded-lg inline-flex transition-colors"
              >
                <X size={20} />
              </button>
            </div>

            <div className="flex flex-col gap-3.5 text-[0.9rem]">
              
              <div className="grid grid-cols-[130px_1fr] gap-2">
                <span className="text-view-muted font-medium">Event ID:</span>
                <span className="text-view-text font-mono text-[0.8rem] tabular-nums break-all">{selectedLogDetail.id}</span>
              </div>

              <div className="grid grid-cols-[130px_1fr] gap-2">
                <span className="text-view-muted font-medium">Employee:</span>
                <span className="text-view-text font-semibold">{selectedLogDetail.user}</span>
              </div>

              <div className="grid grid-cols-[130px_1fr] gap-2">
                <span className="text-view-muted font-medium">Email Address:</span>
                <span className="text-view-text break-all">{selectedLogDetail.email || '—'}</span>
              </div>

              <div className="grid grid-cols-[130px_1fr] gap-2">
                <span className="text-view-muted font-medium">Module:</span>
                <span className="text-view-text font-semibold">{selectedLogDetail.module}</span>
              </div>

              <div className="grid grid-cols-[130px_1fr] gap-2">
                <span className="text-view-muted font-medium">Action:</span>
                <span className="text-view-text font-semibold">{selectedLogDetail.action}</span>
              </div>

              <div className="grid grid-cols-[130px_1fr] gap-2">
                <span className="text-view-muted font-medium">Timestamp:</span>
                <span className="text-view-text tabular-nums">{selectedLogDetail.time}</span>
              </div>

              <div className="grid grid-cols-[130px_1fr] gap-2 items-center">
                <span className="text-view-muted font-medium">Shift / Hours:</span>
                <div>
                  {selectedLogDetail.isNightShift ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-pink-500/10 text-pink-600 border border-solid border-pink-500/25 text-[0.75rem] font-bold tabular-nums">
                      🦉 Night shift (≥20:00 to ≤08:00)
                    </span>
                  ) : selectedLogDetail.isOffHours ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--spc-view-violet-bg)] text-[var(--spc-view-violet)] border border-solid border-[var(--spc-view-violet-border)] text-[0.75rem] font-semibold tabular-nums">
                      🌙 Off hours (≥19:00 to ≤09:00)
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--spc-view-success-bg)] text-[var(--spc-view-success)] border border-solid border-[var(--spc-view-success-border)] text-[0.75rem] font-medium tabular-nums">
                      ☀️ Day Shift (≥09:00 to &lt; 19:00)
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-[130px_1fr] gap-2">
                <span className="text-view-muted font-medium">Source / IP:</span>
                <span className="text-view-text tabular-nums">{selectedLogDetail.ip}</span>
              </div>

              <div className="mt-2">
                <div className="text-view-muted font-medium mb-1.5">Description / Payload:</div>
                <div className="bg-canvas p-3 rounded-xl border border-solid border-view-border text-view-text text-[0.85rem] leading-relaxed break-words max-h-[180px] overflow-y-auto">
                  {selectedLogDetail.target}
                </div>
              </div>

            </div>

            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedLogDetail(null)}
                className="crm-saas-btn-primary border-0 px-5 py-2 font-semibold cursor-pointer text-[0.85rem]"
              >
                Close
              </button>
            </div>

          </div>
        </div>
      )}

      {/* Styles for Draggable Column Resizer */}
      <style jsx>{`
        .column-resizer {
          opacity: 0.6;
          transition: opacity 0.15s ease;
        }
        .column-resizer:hover,
        .column-resizer.is-resizing {
          opacity: 1 !important;
        }
        .column-resizer:hover .resizer-bar,
        .column-resizer.is-resizing .resizer-bar {
          background-color: var(--accent-color, #2563eb) !important;
          width: 4px !important;
          height: 90% !important;
          box-shadow: 0 0 8px rgba(37, 99, 235, 0.5) !important;
        }
      `}</style>

    </div>
  );
}
