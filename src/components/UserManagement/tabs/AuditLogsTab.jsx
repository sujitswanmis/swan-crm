'use client';

import MobileTableView, { useTableViewPreference } from '@/components/common/MobileTableView';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import DateRangePicker from '@/components/common/DateRangePicker';
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Clock, Search, ShieldCheck, Globe, Monitor, Smartphone, Cpu, AlertCircle, X, CheckCircle2, RotateCcw } from 'lucide-react';
import { getAuditLogs } from '@/app/actions/audit';
import { formatISTDateTime } from '../utils/userManagementUtils';
import { useTableColumnResize, ColumnResizer } from '@/utils/tableColumnResize';

const DEFAULT_AUDIT_LOGS_COL_WIDTHS = {
  user: 210,
  module: 140,
  action: 150,
  target: 330,
  status: 100,
  ip_address: 140,
  platform: 138,
  timestamp: 180
};

const MIN_AUDIT_LOGS_COL_WIDTHS = {
  user: 150,
  module: 110,
  action: 120,
  target: 200,
  status: 80,
  ip_address: 110,
  platform: 115,
  timestamp: 150
};

const PLATFORM_STYLES = {
  'Windows App': { label: 'Windows App', icon: Monitor, color: '#4f46e5', bg: 'rgba(79, 70, 229, 0.11)', border: 'rgba(79, 70, 229, 0.28)' },
  'macOS App': { label: 'macOS App', icon: Monitor, color: '#4f46e5', bg: 'rgba(79, 70, 229, 0.11)', border: 'rgba(79, 70, 229, 0.28)' },
  'Android App': { label: 'Android App', icon: Smartphone, color: '#059669', bg: 'rgba(16, 185, 129, 0.12)', border: 'rgba(16, 185, 129, 0.28)' },
  'iOS App': { label: 'iOS App', icon: Smartphone, color: '#0284c7', bg: 'rgba(2, 132, 199, 0.11)', border: 'rgba(2, 132, 199, 0.28)' },
  'Web App': { label: 'Web App', icon: Globe, color: '#2563eb', bg: 'rgba(37, 99, 235, 0.11)', border: 'rgba(37, 99, 235, 0.28)' },
  'System': { label: 'System', icon: Cpu, color: '#d97706', bg: 'rgba(245, 158, 11, 0.12)', border: 'rgba(245, 158, 11, 0.30)' },
  'Legacy / N/A': { label: 'Legacy / N/A', icon: Clock, color: '#64748b', bg: 'rgba(100, 116, 139, 0.11)', border: 'rgba(100, 116, 139, 0.25)' }
};

function getPlatformBadge(platform = '') {
  return PLATFORM_STYLES[platform] || PLATFORM_STYLES['Legacy / N/A'];
}

const AUDIT_MODULE_OPTIONS = [
  { value: 'all', label: 'All Modules' },
  { value: 'auth', label: 'Auth & Session' },
  { value: 'user_access', label: 'User & Access' },
  { value: 'leads', label: 'Leads & CRM' },
  { value: 'attendance', label: 'Attendance & Leave' },
  { value: 'checklist', label: 'Smart Checklist' },
  { value: 'delegation', label: 'Task Delegation' },
  { value: 'task_planner', label: 'Task Planner' },
  { value: 'field_force', label: 'Field Force' },
  { value: 'party_orders', label: 'Party & Orders' },
  { value: 'workflow', label: 'Workflow Builder' },
  { value: 'call_center', label: 'Call Center' },
  { value: 'messaging', label: 'Messaging & Email' },
  { value: 'recruitment', label: 'Recruitment & HR' },
  { value: 'settings', label: 'Settings & Config' },
  { value: 'reports', label: 'Reports & Data' },
  { value: 'system', label: 'System / Audit' }
];

function getAuditLogModule(log) {
  const act = String(log.action || '').toLowerCase();
  const tgt = String(log.target || '').toLowerCase();
  const combined = `${act} ${tgt}`;

  if (combined.includes('checklist')) {
    return { name: 'Smart Checklist', color: '#0891b2', bg: 'rgba(8, 145, 178, 0.11)', border: 'rgba(8, 145, 178, 0.28)' };
  }
  if (combined.includes('delegat')) {
    return { name: 'Task Delegation', color: '#4f46e5', bg: 'rgba(79, 70, 229, 0.11)', border: 'rgba(79, 70, 229, 0.28)' };
  }
  if (combined.includes('planner') || combined.includes('carry forward task')) {
    return { name: 'Task Planner', color: '#0d9488', bg: 'rgba(13, 148, 136, 0.11)', border: 'rgba(13, 148, 136, 0.28)' };
  }
  if (combined.includes('field task') || combined.includes('field visit') || combined.includes('custom form') || combined.includes('form studio')) {
    return { name: 'Field Force', color: '#0284c7', bg: 'rgba(2, 132, 199, 0.11)', border: 'rgba(2, 132, 199, 0.28)' };
  }
  if (combined.includes('punch') || combined.includes('attendance') || combined.includes('regularization') || combined.includes('leave') || combined.includes('holiday') || combined.includes('geofence')) {
    return { name: 'Attendance & Leave', color: '#059669', bg: 'rgba(16, 185, 129, 0.12)', border: 'rgba(16, 185, 129, 0.28)' };
  }
  if (combined.includes('workflow')) {
    return { name: 'Workflow Builder', color: '#7c3aed', bg: 'rgba(124, 58, 237, 0.11)', border: 'rgba(124, 58, 237, 0.28)' };
  }
  if (combined.includes('recruit') || combined.includes('candidate') || combined.includes('position') || combined.includes('vacancy')) {
    return { name: 'Recruitment & HR', color: '#db2777', bg: 'rgba(219, 39, 119, 0.11)', border: 'rgba(219, 39, 119, 0.28)' };
  }
  if (combined.includes('party') || combined.includes('end customer') || combined.includes('order') || combined.includes('dispatch') || combined.includes('complaint') || combined.includes('ticket')) {
    return { name: 'Party & Orders', color: '#d97706', bg: 'rgba(245, 158, 11, 0.12)', border: 'rgba(245, 158, 11, 0.28)' };
  }
  if (combined.includes('whatsapp') || combined.includes('email') || combined.includes('smtp') || combined.includes('sms') || combined.includes('rcs') || combined.includes('campaign') || combined.includes('message template') || combined.includes('admin message')) {
    return { name: 'Messaging & Email', color: '#16a34a', bg: 'rgba(22, 163, 74, 0.11)', border: 'rgba(22, 163, 74, 0.28)' };
  }
  if (combined.includes('call') || combined.includes('dial') || combined.includes('ivr')) {
    return { name: 'Call Center', color: '#0284c7', bg: 'rgba(2, 132, 199, 0.11)', border: 'rgba(2, 132, 199, 0.28)' };
  }
  if (combined.includes('login') || combined.includes('logout') || combined.includes('session') || combined.includes('impersonat') || combined.includes('restore admin') || combined.includes('break')) {
    return { name: 'Auth & Session', color: '#7c3aed', bg: 'rgba(124, 58, 237, 0.11)', border: 'rgba(124, 58, 237, 0.28)' };
  }
  if (combined.includes('role') || combined.includes('permission') || combined.includes('password') || combined.includes('user') || combined.includes('team') || combined.includes('employee')) {
    return { name: 'User & Access', color: '#ea580c', bg: 'rgba(234, 88, 12, 0.11)', border: 'rgba(234, 88, 12, 0.28)' };
  }
  if (combined.includes('lead') || combined.includes('stage changed') || combined.includes('add note') || combined.includes('follow-up') || combined.includes('claim reporting') || combined.includes('pipeline')) {
    return { name: 'Leads & CRM', color: '#2563eb', bg: 'rgba(37, 99, 235, 0.11)', border: 'rgba(37, 99, 235, 0.28)' };
  }
  if (combined.includes('setting') || combined.includes('profile') || combined.includes('config') || combined.includes('branch') || combined.includes('department') || combined.includes('product') || combined.includes('offline') || combined.includes('custom field') || combined.includes('notification')) {
    return { name: 'Settings & Config', color: '#64748b', bg: 'rgba(100, 116, 139, 0.12)', border: 'rgba(100, 116, 139, 0.28)' };
  }
  if (combined.includes('report') || combined.includes('export') || combined.includes('import') || combined.includes('download')) {
    return { name: 'Reports & Data', color: '#4f46e5', bg: 'rgba(79, 70, 229, 0.11)', border: 'rgba(79, 70, 229, 0.28)' };
  }
  return { name: 'System / Audit', color: '#64748b', bg: 'rgba(100, 116, 139, 0.11)', border: 'rgba(100, 116, 139, 0.25)' };
}

export default function AuditLogsTab({ users = [], currentUserCompany = '', tenantId = null, onRegisterRefresh = null }) {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedBranch, setSelectedBranch] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [moduleFilter, setModuleFilter] = useState('all');
  const [platformFilter, setPlatformFilter] = useState('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [tableView, setTableView] = useTableViewPreference('audit_logs_tab_view');
  const getTodayIST = () => {
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    } catch {
      return new Date().toISOString().split('T')[0];
    }
  };
  const [datePreset, setDatePreset] = useState('today');
  const [dateFrom, setDateFrom] = useState(() => getTodayIST());
  const [dateTo, setDateTo] = useState(() => getTodayIST());

  const branchOptions = useMemo(() => {
    const map = new Map();
    (users || []).forEach(u => {
      if (u.role === 'customer') return;
      const label = String(u.company || u.branch_name || u.work_location_name || '').trim();
      if (!label) return;
      map.set(label, (map.get(label) || 0) + 1);
    });
    return Array.from(map.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [users]);
  const [pageSize, setPageSize] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const settings = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}');
        if (settings.defaultPageSize) {
          if (settings.defaultPageSize === 'All') return 100000;
          return parseInt(settings.defaultPageSize, 10) || 15;
        }
      } catch (e) {}
    }
    return 15;
  });

  // Column Resizing Hook (Lead Data Pattern)
  const {
    colWidths,
    resizingCol,
    handleResizeStart,
    resetColWidth,
    getTotalTableWidth
  } = useTableColumnResize(
    'audit_logs_tab_col_widths_v2',
    DEFAULT_AUDIT_LOGS_COL_WIDTHS,
    MIN_AUDIT_LOGS_COL_WIDTHS
  );

  const fetchLogs = async (page = currentPage, overrideSearch = null) => {
    setLoading(true);
    setLoadError('');
    try {
      const activeSearch = overrideSearch !== null ? overrideSearch : searchQuery;
      const res = await getAuditLogs({
        page,
        pageSize,
        searchQuery: String(activeSearch || '').trim(),
        module: moduleFilter,
        platform: platformFilter,
        company: selectedBranch !== 'All' ? selectedBranch : currentUserCompany,
        tenantId,
        dateFrom,
        dateTo
      });

      if (res?.success && Array.isArray(res.logs)) {
        setLogs(res.logs);
        setTotalCount(res.totalCount ?? res.logs.length);
      } else {
        throw new Error(res?.error || 'Could not load audit logs');
      }
    } catch (err) {
      console.error('Error fetching audit logs:', err);
      setLoadError(err.message || 'Could not load audit logs');
    } finally {
      setLoading(false);
    }
  };

  const fetchLogsRef = useRef(null);
  useEffect(() => {
    fetchLogsRef.current = () => fetchLogs(currentPage);
  });

  useEffect(() => {
    fetchLogs(currentPage);
  }, [currentPage, pageSize, currentUserCompany, selectedBranch, tenantId, dateFrom, dateTo, moduleFilter, platformFilter]);

  useEffect(() => {
    if (!onRegisterRefresh) return;
    onRegisterRefresh(() => fetchLogsRef.current?.());
    return () => onRegisterRefresh(null);
  }, [onRegisterRefresh]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    if (currentPage === 1) fetchLogs(1);
    else setCurrentPage(1);
  };

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  const hasActiveFilters = searchQuery.trim() !== '' || selectedBranch !== 'All' || moduleFilter !== 'all' || platformFilter !== 'all' || datePreset !== 'today';

  const handleResetFilters = () => {
    const today = getTodayIST();
    setSearchQuery('');
    setSelectedBranch('All');
    setModuleFilter('all');
    setPlatformFilter('all');
    setDatePreset('today');
    setDateFrom(today);
    setDateTo(today);
    if (currentPage === 1) fetchLogs(1, '');
    else setCurrentPage(1);
  };

  return (
    <div className="flex flex-col gap-2.5 w-full">
      {/* Compact Security Audit Command Card */}
      <div className="rounded-xl bg-surface border border-line shadow-xs overflow-visible">
        {/* Top Row: Title + Subtitle + Event Count together on Left */}
        <div className="px-3.5 py-2 border-b border-line flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-accent/12 text-accent ring-1 ring-accent/20 flex items-center justify-center shrink-0">
              <ShieldCheck size={16} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="m-0 text-[13.5px] font-bold text-ink">Security &amp; User Activity Audit Trail</h3>
                <span className="inline-flex items-center rounded-full border border-line bg-canvas px-2 py-0.5 text-[11px] font-bold text-ink tabular-nums">
                  {Number(totalCount || 0).toLocaleString('en-IN')} Events
                </span>
              </div>
              <p className="m-0 text-[11px] text-muted">
                Role changes, security permissions &amp; session events
              </p>
            </div>
          </div>
        </div>

        {/* Bottom Filter Bar (Left -> Right): Search -> Date -> Branch -> Module -> Platform | Reset */}
        <div className="px-3 py-2 bg-canvas/40 flex items-center gap-2 flex-wrap rounded-b-xl">
          <form onSubmit={handleSearchSubmit} className="flex items-center gap-1.5 m-0 flex-1 min-w-[200px] sm:max-w-[320px]">
            <div className="relative flex-1 min-w-0">
              <Search size={13.5} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search user, action, target, IP..."
                className="w-full h-8 py-0 rounded-lg border border-line bg-surface pl-8 pr-7 text-[12px] text-ink outline-none focus:border-accent transition"
              />
              {searchQuery && (
                <button
                  type="button"
                  data-flat="true"
                  onClick={() => {
                    setSearchQuery('');
                    if (currentPage === 1) fetchLogs(1, '');
                    else setCurrentPage(1);
                  }}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 bg-transparent border-0 text-muted hover:text-ink cursor-pointer p-0 flex items-center"
                >
                  <X size={13} />
                </button>
              )}
            </div>

            <button
              type="submit"
              data-flat="true"
              style={{ color: 'var(--crm-theme-on-accent, #ffffff)' }}
              className="h-8 px-2.5 rounded-lg border-0 bg-accent hover:opacity-95 text-white font-semibold text-[12px] cursor-pointer shadow-xs transition shrink-0"
            >
              Search
            </button>
          </form>

          <DateRangePicker
            preset={datePreset}
            startDate={dateFrom}
            endDate={dateTo}
            allowAllTime={true}
            title="Filter Audit Logs by Date"
            onChange={({ preset, startDate, endDate }) => {
              setDatePreset(preset);
              setDateFrom(startDate);
              setDateTo(endDate);
              setCurrentPage(1);
            }}
          />

          <select
            value={selectedBranch}
            onChange={e => {
              setSelectedBranch(e.target.value);
              setCurrentPage(1);
            }}
            aria-label="Filter Audit Logs by Branch"
            title="Filter by Branch"
            className={`h-8 py-0 px-2.5 rounded-lg border text-[12px] font-semibold cursor-pointer outline-none transition w-[calc(50%-0.25rem)] sm:w-auto sm:max-w-[165px] ${
              selectedBranch !== 'All'
                ? 'border-accent bg-accent/12 text-accent'
                : 'border-line bg-surface text-ink'
            }`}
          >
            <option value="All">All Branches</option>
            {branchOptions.map(b => (
              <option key={b.name} value={b.name}>{b.name} ({b.count})</option>
            ))}
          </select>

          <select
            value={moduleFilter}
            onChange={e => {
              setModuleFilter(e.target.value);
              setCurrentPage(1);
            }}
            aria-label="Filter Audit Logs by Module"
            title="Filter by Module"
            className={`h-8 py-0 px-2.5 rounded-lg border text-[12px] font-semibold cursor-pointer outline-none transition w-[calc(50%-0.25rem)] sm:w-auto sm:max-w-[165px] ${
              moduleFilter !== 'all'
                ? 'border-accent bg-accent/12 text-accent'
                : 'border-line bg-surface text-ink'
            }`}
          >
            {AUDIT_MODULE_OPTIONS.map(opt => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>

          <select
            value={platformFilter}
            onChange={e => {
              setPlatformFilter(e.target.value);
              setCurrentPage(1);
            }}
            aria-label="Filter Audit Logs by Platform"
            title="Filter by Platform"
            className={`h-8 py-0 px-2.5 rounded-lg border text-[12px] font-semibold cursor-pointer outline-none transition w-[calc(50%-0.25rem)] sm:w-auto sm:max-w-[145px] ${
              platformFilter !== 'all'
                ? 'border-accent bg-accent/12 text-accent'
                : 'border-line bg-surface text-ink'
            }`}
          >
            <option value="all">All Platforms</option>
            <option value="Web App">Web App</option>
            <option value="Windows App">Windows App</option>
            <option value="Android App">Android App</option>
            <option value="iOS App">iOS App</option>
            <option value="Legacy / N/A">Legacy / N/A</option>
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              data-flat="true"
              onClick={handleResetFilters}
              className="h-8 sm:ml-auto inline-flex items-center gap-1 rounded-lg border border-dashed border-rose-500/45 bg-rose-500/10 px-2.5 text-[11.5px] font-semibold text-rose-600 hover:bg-rose-500/15 cursor-pointer transition shrink-0"
            >
              <RotateCcw size={12} />
              <span>Reset</span>
            </button>
          )}
        </div>
      </div>

      {loadError && (
        <div role="alert" className="px-3.5 py-2.5 rounded-xl border border-rose-500/30 bg-rose-500/12 text-rose-600 text-[12.5px] font-semibold flex items-center gap-2">
          <AlertCircle size={15} className="shrink-0" />
          <span>Could not load audit logs: {loadError}</span>
        </div>
      )}

      {/* Logs Table */}
      <div className="border border-line rounded-xl overflow-hidden bg-surface shadow-xs">
        <div className="overflow-auto max-h-[calc(100vh-265px)]">
          <MobileTableView id="audit_logs_tab_view" view={tableView} hideToggle={true}><table style={{ width: '100%', minWidth: logs.length > 0 ? `${getTotalTableWidth()}px` : '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.8rem', tableLayout: 'fixed' }}>
            <thead>
              <tr style={{
                position: 'sticky',
                top: 0,
                backgroundColor: 'var(--table-header-bg, var(--th-bg, #f1f5f9))',
                boxShadow: 'inset 0 -1px 0 var(--border-light)',
                borderBottom: '1px solid var(--border-light)',
                zIndex: 10,
                color: 'var(--text-secondary)',
                fontSize: '0.72rem',
                textTransform: 'uppercase',
                letterSpacing: '0.04em'
              }}>
                <th style={{ width: `${colWidths.timestamp}px`, padding: '0.65rem 0.85rem', position: 'sticky', top: 0, zIndex: 10, backgroundColor: 'var(--table-header-bg, var(--th-bg, #f1f5f9))', boxShadow: 'inset 0 -1px 0 var(--border-light)', boxSizing: 'border-box', verticalAlign: 'middle' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingRight: '8px' }}>
                    <span style={{ whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>Timestamp (IST)</span>
                  </div>
                  <ColumnResizer colKey="timestamp" isResizing={resizingCol === 'timestamp'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                </th>
                <th style={{ width: `${colWidths.user}px`, padding: '0.65rem 0.85rem', position: 'sticky', top: 0, zIndex: 10, backgroundColor: 'var(--table-header-bg, var(--th-bg, #f1f5f9))', boxShadow: 'inset 0 -1px 0 var(--border-light)', boxSizing: 'border-box', verticalAlign: 'middle' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingRight: '8px' }}>
                    <span style={{ whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>User / Performer</span>
                  </div>
                  <ColumnResizer colKey="user" isResizing={resizingCol === 'user'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                </th>
                <th style={{ width: `${colWidths.module}px`, padding: '0.65rem 0.85rem', position: 'sticky', top: 0, zIndex: 10, backgroundColor: 'var(--table-header-bg, var(--th-bg, #f1f5f9))', boxShadow: 'inset 0 -1px 0 var(--border-light)', boxSizing: 'border-box', verticalAlign: 'middle' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingRight: '8px' }}>
                    <span style={{ whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>Module</span>
                  </div>
                  <ColumnResizer colKey="module" isResizing={resizingCol === 'module'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                </th>
                <th style={{ width: `${colWidths.action}px`, padding: '0.65rem 0.85rem', position: 'sticky', top: 0, zIndex: 10, backgroundColor: 'var(--table-header-bg, var(--th-bg, #f1f5f9))', boxShadow: 'inset 0 -1px 0 var(--border-light)', boxSizing: 'border-box', verticalAlign: 'middle' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingRight: '8px' }}>
                    <span style={{ whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>Action</span>
                  </div>
                  <ColumnResizer colKey="action" isResizing={resizingCol === 'action'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                </th>
                <th style={{ width: `${colWidths.target}px`, padding: '0.65rem 0.85rem', position: 'sticky', top: 0, zIndex: 10, backgroundColor: 'var(--table-header-bg, var(--th-bg, #f1f5f9))', boxShadow: 'inset 0 -1px 0 var(--border-light)', boxSizing: 'border-box', verticalAlign: 'middle' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingRight: '8px' }}>
                    <span style={{ whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>Target &amp; Details</span>
                  </div>
                  <ColumnResizer colKey="target" isResizing={resizingCol === 'target'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                </th>
                <th style={{ width: `${colWidths.status}px`, padding: '0.65rem 0.85rem', position: 'sticky', top: 0, zIndex: 10, textAlign: 'center', backgroundColor: 'var(--table-header-bg, var(--th-bg, #f1f5f9))', boxShadow: 'inset 0 -1px 0 var(--border-light)', boxSizing: 'border-box', verticalAlign: 'middle' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', paddingRight: '8px' }}>
                    <span style={{ whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>Status</span>
                  </div>
                  <ColumnResizer colKey="status" isResizing={resizingCol === 'status'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                </th>
                <th style={{ width: `${colWidths.platform}px`, padding: '0.65rem 0.85rem', position: 'sticky', top: 0, zIndex: 10, backgroundColor: 'var(--table-header-bg, var(--th-bg, #f1f5f9))', boxShadow: 'inset 0 -1px 0 var(--border-light)', boxSizing: 'border-box', verticalAlign: 'middle' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingRight: '8px' }}>
                    <span style={{ whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>Platform</span>
                  </div>
                  <ColumnResizer colKey="platform" isResizing={resizingCol === 'platform'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                </th>
                <th style={{ width: `${colWidths.ip_address}px`, padding: '0.65rem 0.85rem', position: 'sticky', top: 0, zIndex: 10, backgroundColor: 'var(--table-header-bg, var(--th-bg, #f1f5f9))', boxShadow: 'inset 0 -1px 0 var(--border-light)', boxSizing: 'border-box', verticalAlign: 'middle' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingRight: '8px' }}>
                    <span style={{ whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>IP Address</span>
                  </div>
                  <ColumnResizer colKey="ip_address" isResizing={resizingCol === 'ip_address'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                </th>
              </tr>
            </thead>
            <tbody>
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center text-muted">
                    <div className="flex flex-col items-center gap-2">
                      <div className="w-11 h-11 rounded-xl bg-canvas border border-line flex items-center justify-center text-muted">
                        <Clock size={22} />
                      </div>
                      <span className="font-semibold text-[13.5px] text-ink">{loadError ? 'Audit data unavailable' : 'No audit events found'}</span>
                    </div>
                  </td>
                </tr>
              ) : (
                logs.map((log, idx) => {
                  const mod = getAuditLogModule(log);
                  const rawIp = log.ip || log.ip_address || '';
                  const resolvedIp = (!rawIp || rawIp === 'Web App' || rawIp === 'Logged via Web App' || (rawIp.length > 45 && !rawIp.includes('(Local)')))
                    ? '127.0.0.1 (Local)'
                    : rawIp;
                  const platBadge = getPlatformBadge(log.platform);
                  const PlatIcon = platBadge.icon;
                  const platTitle = log.platform_details
                    ? `${platBadge.label} — ${log.platform_details}`
                    : platBadge.label;
                  const performer = log.emp_name || 'System User';
                  const perfWords = performer.replace(/[^a-zA-Z0-9\s]/g, '').trim().split(/\s+/).filter(Boolean);
                  const perfIni = (perfWords.length >= 2 ? perfWords[0][0] + perfWords[1][0] : (perfWords[0]?.slice(0, 2) || 'SU')).toUpperCase();

                  return (
                    <tr
                      key={log.id || idx}
                      className="border-b border-line transition-colors"
                      style={{
                        backgroundColor: idx % 2 === 0 ? 'var(--table-row-odd, var(--bg-surface))' : 'var(--table-row-even, var(--bg-primary))'
                      }}
                    >
                      {/* Timestamp (IST) */}
                      <td style={{ width: `${colWidths.timestamp}px`, boxSizing: 'border-box' }} className="px-3.5 py-2.5 align-top text-[11.5px] font-medium text-ink tabular-nums whitespace-normal break-words">
                        {formatISTDateTime(log.created_at || log.timestamp)}
                      </td>

                      {/* User / Performer */}
                      <td style={{ width: `${colWidths.user}px`, boxSizing: 'border-box' }} className="px-3.5 py-2.5 align-top">
                        <div className="flex items-start gap-2">
                          <div className="w-7 h-7 rounded-lg bg-accent/12 text-accent text-[10.5px] font-bold flex items-center justify-center shrink-0">
                            {perfIni}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="font-semibold text-[12.5px] text-ink whitespace-normal break-words leading-snug" title={performer}>
                              {performer}
                            </div>
                            <div className="text-[11px] text-muted whitespace-normal break-all leading-snug mt-0.5" title={log.email || 'system@internal'}>
                              {log.email || 'system@internal'}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Module */}
                      <td style={{ width: `${colWidths.module}px`, boxSizing: 'border-box' }} className="px-3.5 py-2.5 align-top">
                        <span
                          className="inline-block rounded-md px-2 py-0.5 text-[11px] font-bold whitespace-nowrap"
                          style={{
                            backgroundColor: mod.bg,
                            color: mod.color,
                            border: `1px solid ${mod.border}`
                          }}
                        >
                          {mod.name}
                        </span>
                      </td>

                      {/* Action */}
                      <td style={{ width: `${colWidths.action}px`, boxSizing: 'border-box' }} className="px-3.5 py-2.5 align-top">
                        <span className="inline-block rounded-md border border-line bg-canvas px-2 py-0.5 text-[11px] font-semibold text-ink whitespace-normal break-words leading-snug">
                          {log.action || 'Action'}
                        </span>
                      </td>

                      {/* Target & Details */}
                      <td style={{ width: `${colWidths.target}px`, boxSizing: 'border-box' }} className="px-3.5 py-2.5 align-top text-ink leading-snug">
                        <div className="font-medium text-[12.5px] whitespace-normal break-words" title={log.target || 'N/A'}>
                          {log.target || 'N/A'}
                        </div>
                        {log.details && typeof log.details === 'string' && log.details !== log.target && (
                          <div className="text-[11px] text-muted mt-0.5 whitespace-normal break-words" title={log.details}>
                            {log.details}
                          </div>
                        )}
                      </td>

                      {/* Status */}
                      <td style={{ width: `${colWidths.status}px`, boxSizing: 'border-box' }} className="px-3.5 py-2.5 text-center align-top">
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/25 bg-emerald-500/12 px-2 py-0.5 text-[10.5px] font-bold text-emerald-600">
                          <CheckCircle2 size={11} />
                          <span>Recorded</span>
                        </span>
                      </td>

                      {/* Platform */}
                      <td style={{ width: `${colWidths.platform}px`, boxSizing: 'border-box' }} className="px-3.5 py-2.5 align-top">
                        <span
                          title={platTitle}
                          className="inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap"
                          style={{
                            backgroundColor: platBadge.bg,
                            color: platBadge.color,
                            border: `1px solid ${platBadge.border}`
                          }}
                        >
                          <PlatIcon size={12} className="shrink-0" />
                          <span>{platBadge.label}</span>
                        </span>
                      </td>

                      {/* IP Address */}
                      <td style={{ width: `${colWidths.ip_address}px`, boxSizing: 'border-box' }} className="px-3.5 py-2.5 align-top whitespace-normal break-all" title={resolvedIp}>
                        <span className="inline-block rounded-md border border-line bg-canvas px-2 py-0.5 font-mono text-[11px] text-muted tabular-nums">
                          {resolvedIp}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table></MobileTableView>
        </div>

        {/* Unified Standard Bottom Page Navigation */}
        <StandardTablePagination
          currentPage={currentPage}
          totalRecords={totalCount}
          pageSize={pageSize}
          onPageChange={setCurrentPage}
          onPageSizeChange={setPageSize}
        />
      </div>
    </div>
  );
}
