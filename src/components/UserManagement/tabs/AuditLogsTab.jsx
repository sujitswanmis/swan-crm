'use client';

import MobileTableView, { useTableViewPreference } from '@/components/common/MobileTableView';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import DateRangePicker from '@/components/common/DateRangePicker';
import UniversalFilterBar, { UFB_SELECT_CLASS } from '@/components/common/UniversalFilterBar';
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Clock, Search, ShieldCheck, Globe, Monitor, Smartphone, Cpu, AlertCircle, X, CheckCircle2, RotateCcw, Eye, Copy, Check } from 'lucide-react';
import { getAuditLogs } from '@/app/actions/audit';
import { formatISTDateTime } from '../utils/userManagementUtils';
import { useTableColumnResize, ColumnResizer } from '@/utils/tableColumnResize';
import UniversalBranchSelect from '@/components/common/UniversalBranchSelect';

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
  'Windows App': { label: 'Windows App', icon: Monitor, badgeClass: 'bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 border border-solid border-indigo-500/25' },
  'macOS App': { label: 'macOS App', icon: Monitor, badgeClass: 'bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 border border-solid border-indigo-500/25' },
  'Android App': { label: 'Android App', icon: Smartphone, badgeClass: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-solid border-emerald-500/25' },
  'iOS App': { label: 'iOS App', icon: Smartphone, badgeClass: 'bg-sky-500/12 text-sky-700 dark:text-sky-300 border border-solid border-sky-500/25' },
  'Web App': { label: 'Web App', icon: Globe, badgeClass: 'bg-blue-500/12 text-blue-700 dark:text-blue-300 border border-solid border-blue-500/25' },
  'System': { label: 'System', icon: Cpu, badgeClass: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-solid border-amber-500/25' },
  'Legacy / N/A': { label: 'Legacy / N/A', icon: Clock, badgeClass: 'bg-slate-500/12 text-slate-700 dark:text-slate-300 border border-solid border-slate-500/25' }
};

function getPlatformBadge(platform = '') {
  return PLATFORM_STYLES[platform] || PLATFORM_STYLES['Legacy / N/A'];
}

const AUDIT_MODULE_OPTIONS = [
  { value: 'all', label: 'All Modules' },
  { value: 'navigation', label: 'Page Visits' },
  { value: 'auth', label: 'Auth & Session' },
  { value: 'user_access', label: 'User & Access' },
  { value: 'leads', label: 'Leads & CRM' },
  { value: 'attendance', label: 'Attendance & Leave' },
  { value: 'checklist', label: 'Smart Checklist' },
  { value: 'delegation', label: 'Task Delegation' },
  { value: 'task_planner', label: 'Task Planner' },
  { value: 'field_force', label: 'Field Force' },
  { value: 'party_orders', label: 'Party & Orders' },
  { value: 'finance_gst', label: 'Finance GST' },
  { value: 'payroll', label: 'Payroll' },
  { value: 'compliance_assets', label: 'Compliance & Assets' },
  { value: 'integrations', label: 'Integrations' },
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
  const modLabel = String(log.module || '').toLowerCase();
  const combined = `${act} ${tgt}`;

  if (modLabel === 'page visits' || act.includes('page visit') || tgt.includes('[navigation]')) {
    return { name: 'Page Visits', badgeClass: 'bg-cyan-500/12 text-cyan-700 dark:text-cyan-300 border border-solid border-cyan-500/25' };
  }
  if (modLabel === 'finance gst' || tgt.includes('[finance gst]')) {
    return { name: 'Finance GST', badgeClass: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-solid border-emerald-500/25' };
  }
  if (modLabel === 'payroll' || tgt.includes('[payroll]')) {
    return { name: 'Payroll', badgeClass: 'bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 border border-solid border-indigo-500/25' };
  }
  if (modLabel === 'compliance & assets' || tgt.includes('[compliance & assets]')) {
    return { name: 'Compliance & Assets', badgeClass: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-solid border-amber-500/25' };
  }
  if (modLabel === 'integrations' || tgt.includes('[integrations]')) {
    return { name: 'Integrations', badgeClass: 'bg-violet-500/12 text-violet-700 dark:text-violet-300 border border-solid border-violet-500/25' };
  }

  if (combined.includes('checklist')) {
    return { name: 'Smart Checklist', badgeClass: 'bg-teal-500/12 text-teal-700 dark:text-teal-300 border border-solid border-teal-500/25' };
  }
  if (combined.includes('delegat')) {
    return { name: 'Task Delegation', badgeClass: 'bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 border border-solid border-indigo-500/25' };
  }
  if (combined.includes('planner') || combined.includes('carry forward task')) {
    return { name: 'Task Planner', badgeClass: 'bg-teal-500/12 text-teal-700 dark:text-teal-300 border border-solid border-teal-500/25' };
  }
  if (combined.includes('field task') || combined.includes('field visit') || combined.includes('custom form') || combined.includes('form studio')) {
    return { name: 'Field Force', badgeClass: 'bg-sky-500/12 text-sky-700 dark:text-sky-300 border border-solid border-sky-500/25' };
  }
  if (combined.includes('punch') || combined.includes('attendance') || combined.includes('regularization') || combined.includes('leave') || combined.includes('holiday') || combined.includes('geofence')) {
    return { name: 'Attendance & Leave', badgeClass: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-solid border-emerald-500/25' };
  }
  if (combined.includes('workflow')) {
    return { name: 'Workflow Builder', badgeClass: 'bg-violet-500/12 text-violet-700 dark:text-violet-300 border border-solid border-violet-500/25' };
  }
  if (combined.includes('recruit') || combined.includes('candidate') || combined.includes('position') || combined.includes('vacancy')) {
    return { name: 'Recruitment & HR', badgeClass: 'bg-pink-500/12 text-pink-700 dark:text-pink-300 border border-solid border-pink-500/25' };
  }
  if (combined.includes('party') || combined.includes('end customer') || combined.includes('order') || combined.includes('dispatch') || combined.includes('complaint') || combined.includes('ticket')) {
    return { name: 'Party & Orders', badgeClass: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-solid border-amber-500/25' };
  }
  if (combined.includes('whatsapp') || combined.includes('email') || combined.includes('smtp') || combined.includes('sms') || combined.includes('rcs') || combined.includes('campaign') || combined.includes('message template') || combined.includes('admin message')) {
    return { name: 'Messaging & Email', badgeClass: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-solid border-emerald-500/25' };
  }
  if (combined.includes('call') || combined.includes('dial') || combined.includes('ivr')) {
    return { name: 'Call Center', badgeClass: 'bg-sky-500/12 text-sky-700 dark:text-sky-300 border border-solid border-sky-500/25' };
  }
  if (combined.includes('login') || combined.includes('logout') || combined.includes('session') || combined.includes('impersonat') || combined.includes('restore admin') || combined.includes('break')) {
    return { name: 'Auth & Session', badgeClass: 'bg-violet-500/12 text-violet-700 dark:text-violet-300 border border-solid border-violet-500/25' };
  }
  if (combined.includes('role') || combined.includes('permission') || combined.includes('password') || combined.includes('user') || combined.includes('team') || combined.includes('employee')) {
    return { name: 'User & Access', badgeClass: 'bg-orange-500/12 text-orange-700 dark:text-orange-300 border border-solid border-orange-500/25' };
  }
  if (combined.includes('lead') || combined.includes('stage changed') || combined.includes('add note') || combined.includes('follow-up') || combined.includes('claim reporting') || combined.includes('pipeline')) {
    return { name: 'Leads & CRM', badgeClass: 'bg-blue-500/12 text-blue-700 dark:text-blue-300 border border-solid border-blue-500/25' };
  }
  if (combined.includes('setting') || combined.includes('profile') || combined.includes('config') || combined.includes('branch') || combined.includes('department') || combined.includes('product') || combined.includes('offline') || combined.includes('custom field') || combined.includes('notification')) {
    return { name: 'Settings & Config', badgeClass: 'bg-slate-500/12 text-slate-700 dark:text-slate-300 border border-solid border-slate-500/25' };
  }
  if (combined.includes('report') || combined.includes('export') || combined.includes('import') || combined.includes('download')) {
    return { name: 'Reports & Data', badgeClass: 'bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 border border-solid border-indigo-500/25' };
  }
  return { name: 'System / Audit', badgeClass: 'bg-slate-500/12 text-slate-700 dark:text-slate-300 border border-solid border-slate-500/25' };
}

export default function AuditLogsTab({ users = [], currentUserCompany = '', tenantId = null, onRegisterRefresh = null }) {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedBranch, setSelectedBranch] = useState('All');
  const [userFilter, setUserFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [moduleFilter, setModuleFilter] = useState('all');
  const [platformFilter, setPlatformFilter] = useState('all');
  const [selectedLog, setSelectedLog] = useState(null);
  const [copiedKey, setCopiedKey] = useState(null);
  const copyTimerRef = useRef(null);
  const [currentPage, setCurrentPage] = useState(1);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleCopyText = (key, text, e) => {
    if (e) e.stopPropagation();
    if (!text) return;
    try {
      navigator.clipboard?.writeText(String(text))?.catch?.(() => {});
    } catch {}
    setCopiedKey(key);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopiedKey(null), 1400);
  };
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

  const userFilterOptions = useMemo(() => {
    const map = new Map();
    (users || []).forEach(u => {
      if (u.role === 'customer') return;
      const key = String(u.user_id || u.email || '').trim();
      if (!key || map.has(key)) return;
      const name = String(u.emp_name || u.name || u.email || 'User').trim();
      const email = String(u.email || '').trim();
      map.set(key, {
        value: key,
        label: email && !name.toLowerCase().includes(email.toLowerCase()) ? `${name} (${email})` : name
      });
    });
    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label));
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
        userId: userFilter,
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
  }, [currentPage, pageSize, currentUserCompany, selectedBranch, tenantId, dateFrom, dateTo, moduleFilter, platformFilter, userFilter]);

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

  const hasActiveFilters = searchQuery.trim() !== '' || selectedBranch !== 'All' || userFilter !== 'all' || moduleFilter !== 'all' || platformFilter !== 'all' || datePreset !== 'today';

  const handleResetFilters = () => {
    const today = getTodayIST();
    setSearchQuery('');
    setSelectedBranch('All');
    setUserFilter('all');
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
      <div className="crm-saas-card overflow-visible">
        {/* Top Row: Title + Subtitle + Event Count together on Left */}
        <div className="px-3 py-2 md:px-3.5 border-b border-solid border-line flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-accent/12 text-accent ring-1 ring-accent/20 flex items-center justify-center shrink-0">
              <ShieldCheck size={16} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="m-0 text-[15px] md:text-[13.5px] font-bold text-ink">Security &amp; User Activity Audit Trail</h3>
                <span className="inline-flex items-center rounded-full border border-solid border-line bg-canvas px-2 py-0.5 text-[11px] font-bold text-ink tabular-nums">
                  {Number(totalCount || 0).toLocaleString('en-IN')} Events
                </span>
              </div>
              <p className="hidden md:block m-0 text-[11px] text-muted">
                Page visits, user actions, role changes &amp; session events
              </p>
            </div>
          </div>
        </div>

        {/* Global Universal Search & Filter Bar */}
        <UniversalFilterBar
          variant="embedded"
          className="bg-canvas/40 rounded-b-2xl"
          searchValue={searchQuery}
          onSearchChange={setSearchQuery}
          searchPlaceholder="Search user, action, target, IP..."
          searchAriaLabel="Search audit logs"
          filterSheetTitle="Audit Log Filters"
          activeFilterCount={
            (selectedBranch !== 'All' ? 1 : 0) +
            (userFilter !== 'all' ? 1 : 0) +
            (moduleFilter !== 'all' ? 1 : 0) +
            (platformFilter !== 'all' ? 1 : 0)
          }
          onReset={handleResetFilters}
          showResetAlways={hasActiveFilters}
          filters={
            <>
              <button
                type="button"
                data-flat="true"
                onClick={handleSearchSubmit}
                className="crm-saas-btn-primary h-9 px-3 border-0 text-[var(--crm-theme-on-accent,#ffffff)] text-xs cursor-pointer shrink-0 whitespace-nowrap"
              >
                Search
              </button>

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

              <div className="w-full sm:w-[170px] min-w-0">
                <UniversalBranchSelect
                  mode="filter"
                  valueField="name"
                  compact
                  value={selectedBranch}
                  onChange={val => {
                    setSelectedBranch(val);
                    setCurrentPage(1);
                  }}
                  branches={branchOptions.map(b => ({ name: b.name, count: b.count }))}
                  allValue="All"
                  allLabel="All Branches"
                  title="FILTER BY BRANCH"
                  portalZIndex={110050}
                />
              </div>
            </>
          }
          moreFilters={
            <>
              <select
                value={userFilter}
                onChange={e => {
                  setUserFilter(e.target.value);
                  setCurrentPage(1);
                }}
                aria-label="Filter Audit Logs by User"
                title="Filter by User"
                className={`${UFB_SELECT_CLASS} w-full ${userFilter !== 'all' ? 'border-accent bg-accent/12 text-accent font-semibold' : ''}`}
              >
                <option value="all">All Users</option>
                {userFilterOptions.map(opt => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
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
                className={`${UFB_SELECT_CLASS} w-full ${moduleFilter !== 'all' ? 'border-accent bg-accent/12 text-accent font-semibold' : ''}`}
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
                className={`${UFB_SELECT_CLASS} w-full ${platformFilter !== 'all' ? 'border-accent bg-accent/12 text-accent font-semibold' : ''}`}
              >
                <option value="all">All Platforms</option>
                <option value="Web App">Web App</option>
                <option value="Windows App">Windows App</option>
                <option value="Android App">Android App</option>
                <option value="iOS App">iOS App</option>
                <option value="System">System</option>
                <option value="Legacy / N/A">Legacy / N/A</option>
              </select>
            </>
          }
        />
      </div>

      {loadError && (
        <div role="alert" className="px-3.5 py-2.5 rounded-xl border border-solid border-red-500/30 bg-red-500/12 text-red-700 dark:text-red-300 text-[12.5px] font-semibold flex items-center gap-2">
          <AlertCircle size={15} className="shrink-0" />
          <span>Could not load audit logs: {loadError}</span>
        </div>
      )}

      {/* Logs Table (desktop) & Compact Cards (mobile) */}
      <div className="crm-saas-card max-md:overflow-visible overflow-hidden">
        {/* Compact Mobile Audit Cards (< 768px) — zero nested scroll, Platform & IP upfront */}
        <div className="md:hidden divide-y divide-line">
          {logs.length === 0 ? (
            <div className="px-4 py-10 text-center text-muted flex flex-col items-center gap-2">
              <div className="w-10 h-10 rounded-xl bg-canvas border border-solid border-line flex items-center justify-center text-muted">
                <Clock size={20} />
              </div>
              <span className="font-semibold text-[13px] text-ink">{loadError ? 'Audit data unavailable' : 'No audit events found'}</span>
            </div>
          ) : (
            logs.map((log, idx) => {
              const mod = getAuditLogModule(log);
              const rawIp = log.ip || log.ip_address || '';
              const resolvedIp = (!rawIp || rawIp === 'Web App' || rawIp === 'Logged via Web App' || (rawIp.length > 45 && !rawIp.includes('(Local)')))
                ? '127.0.0.1 (Local)'
                : rawIp;
              const platBadge = getPlatformBadge(log.platform);
              const PlatIcon = platBadge.icon;
              const performer = log.emp_name || 'System User';
              const perfWords = performer.replace(/[^a-zA-Z0-9\s]/g, '').trim().split(/\s+/).filter(Boolean);
              const perfIni = (perfWords.length >= 2 ? perfWords[0][0] + perfWords[1][0] : (perfWords[0]?.slice(0, 2) || 'SU')).toUpperCase();
              const actionLower = String(log.action || '').toLowerCase();
              const railColor = /(delete|remove|block|fail|error|deny|denied|logout|revoke|reject)/.test(actionLower)
                ? '#e11d48'
                : /(edit|update|modify|reset|change|override|warn)/.test(actionLower)
                ? '#d97706'
                : /(visit|nav|view|open)/.test(actionLower)
                ? '#4f46e5'
                : '#059669';
              const rawTarget = String(log.target || 'N/A');
              const cleanTarget = rawTarget
                .replace(/^\[[A-Z_]+\]\s*/, '')
                .replace(/\s*\(\/[^)]*\)\s*$/, '')
                .trim() || rawTarget;
              const ipCopyKey = `mob-ip-${log.id ?? idx}`;
              const isCopied = copiedKey === ipCopyKey;

              return (
                <div
                  key={`mob-${log.id || idx}`}
                  className="px-3 py-2.5 bg-surface flex flex-col gap-1"
                  style={{ borderLeft: `3px solid ${railColor}` }}
                >
                  {/* Row 1: Avatar + Performer + Status */}
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="w-6 h-6 rounded-md bg-accent/12 text-accent text-[10px] font-bold flex items-center justify-center shrink-0">
                        {perfIni}
                      </span>
                      <span className="font-bold text-[12.5px] text-ink truncate">{performer}</span>
                    </div>
                    <span className="inline-flex items-center gap-0.5 rounded-full border border-solid border-emerald-500/25 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 shrink-0">
                      <CheckCircle2 size={10} />
                      <span>Recorded</span>
                    </span>
                  </div>

                  {/* Row 2: Timestamp + Action + Module */}
                  <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
                    <span className="text-muted tabular-nums font-medium">
                      {formatISTDateTime(log.created_at || log.timestamp)}
                    </span>
                    <span className="rounded bg-canvas border border-solid border-line px-1.5 py-0.5 text-[10px] font-semibold text-ink">
                      {log.action || 'Action'}
                    </span>
                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap ${mod.badgeClass}`}>
                      {mod.name}
                    </span>
                  </div>

                  {/* Row 3: Clean Target + Details Button */}
                  <div className="flex items-start justify-between gap-2 min-w-0">
                    <span className="text-[12px] text-ink font-medium leading-snug line-clamp-2 min-w-0 flex-1">
                      {cleanTarget}
                    </span>
                    <button
                      type="button"
                      data-flat="true"
                      onClick={() => setSelectedLog(log)}
                      aria-label="View Full Audit Details"
                      className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-solid border-line bg-canvas text-ink hover:border-accent hover:text-accent text-[10.5px] font-semibold cursor-pointer"
                    >
                      <Eye size={11} /> View
                    </button>
                  </div>

                  {/* Row 4: Platform + Copyable IP upfront */}
                  <div className="flex items-center justify-between gap-2 pt-0.5 flex-wrap">
                    <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap ${platBadge.badgeClass}`}>
                      <PlatIcon size={10.5} className="shrink-0" />
                      <span>{platBadge.label}</span>
                    </span>
                    <button
                      type="button"
                      data-flat="true"
                      onClick={(e) => handleCopyText(ipCopyKey, resolvedIp, e)}
                      aria-label={`Copy IP address ${resolvedIp}`}
                      className={`inline-flex items-center gap-1 rounded border border-solid px-1.5 py-0.5 font-mono text-[10px] tabular-nums cursor-pointer transition-colors ${
                        isCopied
                          ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                          : 'border-line bg-canvas text-muted'
                      }`}
                    >
                      <span className="truncate max-w-[160px]">{resolvedIp}</span>
                      {isCopied ? <Check size={10} className="shrink-0" /> : <Copy size={10} className="shrink-0 opacity-70" />}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Desktop Table (unchanged on md+) */}
        <div className="hidden md:block overflow-auto max-h-[calc(100vh-265px)]">
          <MobileTableView id="audit_logs_tab_view" view={tableView} hideToggle={true}>
          <table
            className="w-full border-collapse text-left text-[12.8px] table-fixed"
            style={{ minWidth: logs.length > 0 ? `${getTotalTableWidth()}px` : '100%' }}
          >
            <thead>
              <tr className="sticky top-0 z-10 bg-[var(--table-header-bg,var(--th-bg,#f1f5f9))] border-b border-solid border-line shadow-[inset_0_-1px_0_var(--border-light)] text-muted text-[11.5px] uppercase tracking-wider">
                <th className="sticky top-0 z-10 px-3.5 py-2.5 box-border align-middle bg-[var(--table-header-bg,var(--th-bg,#f1f5f9))] shadow-[inset_0_-1px_0_var(--border-light)]" style={{ width: `${colWidths.timestamp}px` }}>
                  <div className="flex items-center justify-between pr-2">
                    <span className="whitespace-normal break-words leading-tight">Timestamp (IST)</span>
                  </div>
                  <ColumnResizer colKey="timestamp" isResizing={resizingCol === 'timestamp'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                </th>
                <th className="sticky top-0 z-10 px-3.5 py-2.5 box-border align-middle bg-[var(--table-header-bg,var(--th-bg,#f1f5f9))] shadow-[inset_0_-1px_0_var(--border-light)]" style={{ width: `${colWidths.user}px` }}>
                  <div className="flex items-center justify-between pr-2">
                    <span className="whitespace-normal break-words leading-tight">User / Performer</span>
                  </div>
                  <ColumnResizer colKey="user" isResizing={resizingCol === 'user'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                </th>
                <th className="sticky top-0 z-10 px-3.5 py-2.5 box-border align-middle bg-[var(--table-header-bg,var(--th-bg,#f1f5f9))] shadow-[inset_0_-1px_0_var(--border-light)]" style={{ width: `${colWidths.module}px` }}>
                  <div className="flex items-center justify-between pr-2">
                    <span className="whitespace-normal break-words leading-tight">Module</span>
                  </div>
                  <ColumnResizer colKey="module" isResizing={resizingCol === 'module'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                </th>
                <th className="sticky top-0 z-10 px-3.5 py-2.5 box-border align-middle bg-[var(--table-header-bg,var(--th-bg,#f1f5f9))] shadow-[inset_0_-1px_0_var(--border-light)]" style={{ width: `${colWidths.action}px` }}>
                  <div className="flex items-center justify-between pr-2">
                    <span className="whitespace-normal break-words leading-tight">Action</span>
                  </div>
                  <ColumnResizer colKey="action" isResizing={resizingCol === 'action'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                </th>
                <th className="sticky top-0 z-10 px-3.5 py-2.5 box-border align-middle bg-[var(--table-header-bg,var(--th-bg,#f1f5f9))] shadow-[inset_0_-1px_0_var(--border-light)]" style={{ width: `${colWidths.target}px` }}>
                  <div className="flex items-center justify-between pr-2">
                    <span className="whitespace-normal break-words leading-tight">Target &amp; Details</span>
                  </div>
                  <ColumnResizer colKey="target" isResizing={resizingCol === 'target'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                </th>
                <th className="sticky top-0 z-10 px-3.5 py-2.5 box-border align-middle text-center bg-[var(--table-header-bg,var(--th-bg,#f1f5f9))] shadow-[inset_0_-1px_0_var(--border-light)]" style={{ width: `${colWidths.status}px` }}>
                  <div className="flex items-center justify-center pr-2">
                    <span className="whitespace-normal break-words leading-tight">Status</span>
                  </div>
                  <ColumnResizer colKey="status" isResizing={resizingCol === 'status'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                </th>
                <th className="sticky top-0 z-10 px-3.5 py-2.5 box-border align-middle bg-[var(--table-header-bg,var(--th-bg,#f1f5f9))] shadow-[inset_0_-1px_0_var(--border-light)]" style={{ width: `${colWidths.platform}px` }}>
                  <div className="flex items-center justify-between pr-2">
                    <span className="whitespace-normal break-words leading-tight">Platform</span>
                  </div>
                  <ColumnResizer colKey="platform" isResizing={resizingCol === 'platform'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                </th>
                <th className="sticky top-0 z-10 px-3.5 py-2.5 box-border align-middle bg-[var(--table-header-bg,var(--th-bg,#f1f5f9))] shadow-[inset_0_-1px_0_var(--border-light)]" style={{ width: `${colWidths.ip_address}px` }}>
                  <div className="flex items-center justify-between pr-2">
                    <span className="whitespace-normal break-words leading-tight">IP Address</span>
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
                      <div className="w-11 h-11 rounded-xl bg-canvas border border-solid border-line flex items-center justify-center text-muted">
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
                      className={`border-b border-solid border-line transition-colors ${
                        idx % 2 === 0
                          ? 'bg-[var(--table-row-odd,var(--bg-surface))]'
                          : 'bg-[var(--table-row-even,var(--bg-primary))]'
                      }`}
                    >
                      {/* Timestamp (IST) */}
                      <td style={{ width: `${colWidths.timestamp}px` }} className="box-border px-3.5 py-2.5 align-top text-[11.5px] font-medium text-ink tabular-nums whitespace-normal break-words">
                        {formatISTDateTime(log.created_at || log.timestamp)}
                      </td>

                      {/* User / Performer */}
                      <td style={{ width: `${colWidths.user}px` }} className="box-border px-3.5 py-2.5 align-top">
                        <div className="flex items-start gap-2">
                          <div className="w-7 h-7 rounded-lg bg-accent/12 text-accent text-[10.5px] font-bold flex items-center justify-center shrink-0">
                            {perfIni}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="font-semibold text-[12.5px] text-ink whitespace-normal break-words leading-snug" title={performer}>
                              {performer}
                            </div>
                            <div className="text-[12px] md:text-[11px] text-muted break-all md:truncate leading-snug mt-0.5" title={log.email || 'system@internal'}>
                              {log.email || 'system@internal'}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Module */}
                      <td style={{ width: `${colWidths.module}px` }} className="box-border px-3.5 py-2.5 align-top">
                        <span
                          className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-bold whitespace-nowrap ${mod.badgeClass}`}
                        >
                          {mod.name}
                        </span>
                      </td>

                      {/* Action */}
                      <td style={{ width: `${colWidths.action}px` }} className="box-border px-3.5 py-2.5 align-top">
                        <span className="inline-block rounded-md border border-solid border-line bg-canvas px-2 py-0.5 text-[11px] font-semibold text-ink whitespace-normal break-words leading-snug">
                          {log.action || 'Action'}
                        </span>
                      </td>

                      {/* Target & Details */}
                      <td style={{ width: `${colWidths.target}px` }} className="box-border px-3.5 py-2.5 align-top text-ink leading-snug">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="font-medium text-[12.5px] whitespace-normal break-words" title={log.target || 'N/A'}>
                              {log.target || 'N/A'}
                            </div>
                            {log.details && typeof log.details === 'string' && log.details !== log.target && (
                              <div className="text-[11px] text-muted mt-0.5 whitespace-normal break-words" title={log.details}>
                                {log.details}
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            data-flat="true"
                            onClick={() => setSelectedLog(log)}
                            title="View Full Audit Details"
                            aria-label="View Full Audit Details"
                            className="shrink-0 w-6 h-6 rounded-md border border-solid border-line bg-canvas text-muted hover:text-accent hover:border-accent flex items-center justify-center cursor-pointer transition"
                          >
                            <Eye size={12.5} />
                          </button>
                        </div>
                      </td>

                      {/* Status */}
                      <td style={{ width: `${colWidths.status}px` }} className="box-border px-3.5 py-2.5 text-center align-top">
                        <span className="inline-flex items-center gap-1 rounded-full border border-solid border-emerald-500/25 bg-emerald-500/12 px-2 py-0.5 text-[10.5px] font-bold text-emerald-700 dark:text-emerald-300">
                          <CheckCircle2 size={11} />
                          <span>Recorded</span>
                        </span>
                      </td>

                      {/* Platform */}
                      <td style={{ width: `${colWidths.platform}px` }} className="box-border px-3.5 py-2.5 align-top">
                        <span
                          title={platTitle}
                          className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${platBadge.badgeClass}`}
                        >
                          <PlatIcon size={12} className="shrink-0" />
                          <span>{platBadge.label}</span>
                        </span>
                      </td>

                      {/* IP Address */}
                      <td style={{ width: `${colWidths.ip_address}px` }} className="box-border px-3.5 py-2.5 align-top whitespace-normal md:whitespace-nowrap" title={resolvedIp}>
                        {(() => {
                          const ipCopyKey = `ip-${log.id ?? idx}`;
                          const isCopied = copiedKey === ipCopyKey;
                          return (
                            <button
                              type="button"
                              data-flat="true"
                              onClick={(e) => handleCopyText(ipCopyKey, resolvedIp, e)}
                              title={isCopied ? 'Copied!' : `Copy ${resolvedIp}`}
                              aria-label={`Copy IP address ${resolvedIp}`}
                              className={`inline-flex items-center gap-1.5 max-w-full rounded-md border border-solid px-2 py-0.5 font-mono text-[12px] md:text-[11px] tabular-nums cursor-pointer transition-colors ${
                                isCopied
                                  ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                                  : 'border-line bg-canvas text-muted hover:text-ink hover:border-accent/50'
                              }`}
                            >
                              <span className="break-all md:truncate">{resolvedIp}</span>
                              {isCopied ? <Check size={11} className="shrink-0" /> : <Copy size={11} className="shrink-0 opacity-70" />}
                            </button>
                          );
                        })()}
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
          totalRecords={totalCount}
          pageSize={pageSize}
          onPageChange={setCurrentPage}
          onPageSizeChange={setPageSize}
        />
      </div>

      {/* Audit Log Details Modal */}
      {selectedLog && (
        <div
          className="fixed inset-0 z-[120000] bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-3 md:p-4"
          onClick={() => setSelectedLog(null)}
        >
          <div
            className="w-full max-w-[640px] max-h-[85vh] flex flex-col rounded-2xl border border-solid border-line bg-surface shadow-2xl overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-3.5 py-2.5 md:px-4 md:py-3 border-b border-solid border-line flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h4 className="m-0 text-[15px] md:text-[14px] font-bold text-ink truncate">Audit Log Details</h4>
                <p className="m-0 text-[11px] text-muted tabular-nums">{formatISTDateTime(selectedLog.created_at || selectedLog.timestamp)}</p>
              </div>
              <button
                type="button"
                data-flat="true"
                onClick={() => setSelectedLog(null)}
                aria-label="Close audit log details"
                className="w-7 h-7 rounded-lg border border-solid border-line bg-canvas text-muted hover:text-ink flex items-center justify-center cursor-pointer"
              >
                <X size={14} />
              </button>
            </div>
            <div className="p-3 md:p-4 overflow-y-auto flex flex-col gap-3 text-[12.5px]">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="rounded-lg border border-solid border-line bg-canvas/50 p-2.5">
                  <div className="text-[10.5px] font-bold uppercase text-muted">User / Performer</div>
                  <div className="font-semibold text-ink mt-0.5">{selectedLog.emp_name || selectedLog.user || 'System User'}</div>
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-[12px] md:text-[11px] text-muted break-all md:truncate" title={selectedLog.email || 'system@internal'}>{selectedLog.email || 'system@internal'}</span>
                    <button
                      type="button"
                      data-flat="true"
                      onClick={(e) => handleCopyText('modal-email', selectedLog.email || 'system@internal', e)}
                      title={copiedKey === 'modal-email' ? 'Copied' : 'Copy email'}
                      aria-label="Copy email address"
                      className="shrink-0 w-5 h-5 rounded border-0 bg-transparent text-muted hover:text-ink inline-flex items-center justify-center cursor-pointer p-0 transition-colors"
                    >
                      {copiedKey === 'modal-email' ? <Check size={11} className="text-emerald-600 dark:text-emerald-400" /> : <Copy size={11} />}
                    </button>
                  </div>
                </div>
                <div className="rounded-lg border border-solid border-line bg-canvas/50 p-2.5">
                  <div className="text-[10.5px] font-bold uppercase text-muted">Module &amp; Action</div>
                  <div className="font-semibold text-ink mt-0.5">{getAuditLogModule(selectedLog).name}</div>
                  <div className="text-[11px] text-muted">{selectedLog.action || 'Action'}</div>
                </div>
                <div className="rounded-lg border border-solid border-line bg-canvas/50 p-2.5">
                  <div className="text-[10.5px] font-bold uppercase text-muted">Platform</div>
                  <div className="font-semibold text-ink mt-0.5">{selectedLog.platform || 'Legacy / N/A'}</div>
                  {selectedLog.platform_details && (
                    <div className="text-[11px] text-muted break-words">{selectedLog.platform_details}</div>
                  )}
                </div>
                <div className="rounded-lg border border-solid border-line bg-canvas/50 p-2.5">
                  <div className="text-[10.5px] font-bold uppercase text-muted">IP Address</div>
                  <div className="font-mono text-[12px] md:text-[11.5px] text-ink mt-0.5 break-all">{selectedLog.ip || selectedLog.ip_address || '127.0.0.1 (Local)'}</div>
                </div>
              </div>
              <div className="rounded-lg border border-solid border-line bg-canvas/50 p-2.5">
                <div className="text-[10.5px] font-bold uppercase text-muted">Target / Activity</div>
                <div className="text-ink mt-1 whitespace-pre-wrap break-words font-medium">{selectedLog.target || 'N/A'}</div>
              </div>
              {selectedLog.details && (typeof selectedLog.details === 'string' ? selectedLog.details.trim() : Object.keys(selectedLog.details).length > 0) && (
                <div className="rounded-lg border border-solid border-line bg-canvas/50 p-2.5">
                  <div className="text-[10.5px] font-bold uppercase text-muted mb-1">Full Metadata / Before &amp; After</div>
                  <pre className="m-0 text-[11px] font-mono text-ink whitespace-pre-wrap break-words max-h-[260px] overflow-auto">
                    {typeof selectedLog.details === 'string'
                      ? selectedLog.details
                      : JSON.stringify(selectedLog.details, null, 2)}
                  </pre>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
