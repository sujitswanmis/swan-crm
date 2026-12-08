'use client';

import MobileTableView, { useTableViewPreference } from '@/components/common/MobileTableView';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import DateRangePicker from '@/components/common/DateRangePicker';
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { 
  Monitor, Smartphone, Laptop, LogOut, Search, ShieldCheck, 
  AlertCircle, CheckCircle2, Clock, Globe, User, ShieldAlert, Wifi, Filter,
  Check, UserCheck, UserX, Coffee, Activity, Zap, Sliders, X,
  Users, AlertTriangle, RotateCcw
} from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import { getEmployeeDailyActivitySummary } from '@/app/actions/sessionSettings';
import { forceLogoutSession, forceLogoutUserSessions } from '@/app/actions/audit';
import useTableColumnResize, { ColumnResizer } from '@/utils/tableColumnResize';
import { parseSessionDeviceSummary } from '@/utils/deviceSessionId';
import { expandCompanyAliases, matchesCompanyToken } from '@/utils/branchAccess';

const DEFAULT_ACTIVE_SESSIONS_COL_WIDTHS = {
  user_employee: 240,
  branch_plant: 110,
  dept_role: 150,
  first_login: 120,
  last_seen: 120,
  shift_span: 120,
  active_time: 125,
  idle_time: 130,
  breaks_taken: 120,
  live_status: 140,
  device_ip: 245,
  session_action: 140
};

function getTodayDateStr() {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date());
  } catch {
    return new Date().toISOString().split('T')[0];
  }
}

function getTodayReadableIST() {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      weekday: 'short'
    }).format(new Date());
  } catch {
    return new Date().toDateString();
  }
}

function parseDeviceInfo(deviceStr = '') {
  const parsed = parseSessionDeviceSummary(deviceStr);
  let icon = Monitor;
  if (parsed.isMobile) icon = Smartphone;
  else if (parsed.os === 'macOS' || parsed.os === 'Linux') icon = Laptop;
  return {
    os: parsed.os,
    browser: parsed.browser,
    runtime: parsed.runtime,
    deviceIdTag: parsed.deviceIdTag,
    isMobile: parsed.isMobile,
    icon
  };
}

function formatTimeAgo(dateString) {
  if (!dateString) return '';
  const date = new Date(dateString);
  const now = Date.now();
  const diffSec = Math.max(0, Math.floor((now - date.getTime()) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays}d ago`;
}

export default function ActiveSessionsTab({ currentUserCompany = '', tenantId = null, onRegisterRefresh = null }) {
  const todayDateStr = useMemo(() => getTodayDateStr(), []);
  const todayReadableStr = useMemo(() => getTodayReadableIST(), []);

  const [datePreset, setDatePreset] = useState('today');
  const [selectedStartDate, setSelectedStartDate] = useState(() => getTodayDateStr());
  const [selectedEndDate, setSelectedEndDate] = useState(() => getTodayDateStr());

  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedBranch, setSelectedBranch] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  // Default filter: 'Present' (Shows only employees who logged in today)
  const [statusFilter, setStatusFilter] = useState('Present'); 
  const [currentPage, setCurrentPage] = useState(1);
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
  const [tableView, setTableView] = useTableViewPreference('active_sessions_tab_view');
  const [revokingId, setRevokingId] = useState(null);
  const [successMsg, setSuccessMsg] = useState('');
  const [currentUserEmail, setCurrentUserEmail] = useState('');

  // Column resizing hook for Active Sessions Table
  const {
    columnWidths: sessionColWidths,
    isResizing: isSessionResizing,
    handleMouseDown: handleSessionResizeStart,
    handleTouchStart: handleSessionTouchStart,
    handleDoubleClickReset: handleSessionReset,
    getTableTotalWidth: getSessionTotalWidth
  } = useTableColumnResize(DEFAULT_ACTIVE_SESSIONS_COL_WIDTHS, 'active_sessions_tab_col_widths_v3');

  // Fetch current user email
  useEffect(() => {
    async function loadUser() {
      try {
        const supabase = createClient();
        const { data: { user } } = await supabase.auth.getUser();
        if (user && user.email) {
          setCurrentUserEmail(user.email.toLowerCase());
        }
      } catch (e) {
        console.warn('Could not load current user:', e);
      }
    }
    loadUser();
  }, []);

  // Fetch employee shift & active session summary across selected date range (1 row per employee)
  const fetchActivitySummary = useCallback(async (showSpinner = true) => {
    if (showSpinner) setLoading(true);
    try {
      const res = await getEmployeeDailyActivitySummary(selectedStartDate, selectedEndDate, currentUserCompany, tenantId);
      if (res && res.success) {
        setEmployees(res.employees || []);
      } else {
        setEmployees([]);
      }
    } catch (err) {
      console.error('Error fetching employee activity summary:', err);
    } finally {
      if (showSpinner) setLoading(false);
    }
  }, [selectedStartDate, selectedEndDate, currentUserCompany, tenantId]);

  // Periodic poll every 25 seconds for live status
  useEffect(() => {
    fetchActivitySummary(true);
    const interval = setInterval(() => {
      fetchActivitySummary(false);
    }, 25000);
    return () => clearInterval(interval);
  }, [fetchActivitySummary]);

  useEffect(() => {
    if (!onRegisterRefresh) return;
    onRegisterRefresh(() => fetchActivitySummary(true));
    return () => onRegisterRefresh(null);
  }, [onRegisterRefresh, fetchActivitySummary]);

  // Evaluate each unique employee
  const evaluatedEmployees = useMemo(() => {
    return (employees || []).map(emp => {
      const isOnline = emp.liveStatus === 'working';
      const isAway = emp.liveStatus === 'away';
      const isOnBreak = emp.liveStatus === 'on_break';
      const isLive = isOnline || isAway || isOnBreak;
      const isCurrent = Boolean(
        currentUserEmail && 
        emp.email && 
        emp.email.toLowerCase() === currentUserEmail
      );

      let statusBadge = {
        label: 'Not Logged In',
        color: '#64748b',
        bg: 'rgba(100, 116, 139, 0.11)',
        border: 'rgba(100, 116, 139, 0.25)',
        dot: '#94a3b8'
      };

      if (isOnline) {
        statusBadge = {
          label: 'Online (Working)',
          color: '#059669',
          bg: 'rgba(16, 185, 129, 0.12)',
          border: 'rgba(16, 185, 129, 0.28)',
          dot: '#10b981'
        };
      } else if (isOnBreak) {
        statusBadge = {
          label: `On ${emp.currentBreak?.type || 'Break'}`,
          color: '#ea580c',
          bg: 'rgba(249, 115, 22, 0.12)',
          border: 'rgba(249, 115, 22, 0.28)',
          dot: '#f97316'
        };
      } else if (isAway) {
        statusBadge = {
          label: 'Away / Idle',
          color: '#d97706',
          bg: 'rgba(245, 158, 11, 0.12)',
          border: 'rgba(245, 158, 11, 0.28)',
          dot: '#f59e0b'
        };
      } else if (emp.isViewingToday !== false && (emp.activeSessionCount || 0) > 0) {
        statusBadge = {
          label: 'Signed In (Idle)',
          color: '#64748b',
          bg: 'rgba(100, 116, 139, 0.12)',
          border: 'rgba(100, 116, 139, 0.28)',
          dot: '#f59e0b'
        };
      } else if (emp.isViewingToday !== false && emp.hasStaleSession) {
        statusBadge = {
          label: 'App/Tab Closed',
          color: '#64748b',
          bg: 'rgba(100, 116, 139, 0.10)',
          border: 'rgba(100, 116, 139, 0.25)',
          dot: '#94a3b8'
        };
      } else if (emp.hasActivityToday) {
        statusBadge = {
          label: 'Logged Out',
          color: '#64748b',
          bg: 'rgba(100, 116, 139, 0.10)',
          border: 'rgba(100, 116, 139, 0.25)',
          dot: '#64748b'
        };
      }

      return {
        ...emp,
        isOnline,
        isAway,
        isOnBreak,
        isLive,
        isCurrent,
        statusBadge,
        lastSeenTimeAgo: formatTimeAgo(emp.lastSeen)
      };
    });
  }, [employees, currentUserEmail]);

  const branchOptions = useMemo(() => {
    const map = new Map();
    evaluatedEmployees.forEach(e => {
      const label = String(e.company || e.branchName || '').trim();
      if (!label) return;
      map.set(label, (map.get(label) || 0) + 1);
    });
    return Array.from(map.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [evaluatedEmployees]);

  const branchScopedEmployees = useMemo(() => {
    if (selectedBranch === 'All') return evaluatedEmployees;
    const aliases = expandCompanyAliases(selectedBranch).map(a => String(a || '').toLowerCase().trim()).filter(Boolean);
    const targetLower = String(selectedBranch).toLowerCase().trim();
    return evaluatedEmployees.filter(e => {
      const tokens = [e.company, e.branchName].map(v => String(v || '').trim()).filter(Boolean);
      return tokens.some(tok => {
        const low = tok.toLowerCase();
        return low === targetLower || aliases.includes(low) || matchesCompanyToken(tok, aliases);
      });
    });
  }, [evaluatedEmployees, selectedBranch]);

  // Status counts
  const counts = useMemo(() => {
    const c = { All: branchScopedEmployees.length, Online: 0, Present: 0, MultiLogin: 0, LoggedOut: 0, Absent: 0 };
    branchScopedEmployees.forEach(e => {
      if (e.isLive) c.Online++;
      if ((e.activeSessionCount || 0) > 1) c.MultiLogin++;
      if (e.hasActivityToday) {
        c.Present++;
        if (!e.isLive) c.LoggedOut++;
      } else {
        c.Absent++;
      }
    });
    return c;
  }, [branchScopedEmployees]);

  // Automatically adjust default filter to 'All' if nobody is logged in yet today
  useEffect(() => {
    if (counts.Present === 0 && counts.All > 0 && statusFilter === 'Present') {
      setStatusFilter('All');
    }
  }, [counts.Present, counts.All]);

  // Filtered list
  const filteredEmployees = useMemo(() => {
    let list = branchScopedEmployees;

    if (statusFilter === 'Online') {
      list = list.filter(e => e.isLive);
    } else if (statusFilter === 'MultiLogin') {
      list = list.filter(e => (e.activeSessionCount || 0) > 1);
    } else if (statusFilter === 'Present') {
      list = list.filter(e => e.hasActivityToday);
    } else if (statusFilter === 'LoggedOut') {
      list = list.filter(e => e.hasActivityToday && !e.isLive);
    } else if (statusFilter === 'Absent') {
      list = list.filter(e => !e.hasActivityToday);
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(e => {
        const name = (e.empName || '').toLowerCase();
        const code = (e.empId || '').toLowerCase();
        const email = (e.email || '').toLowerCase();
        const dept = (e.department || '').toLowerCase();
        const desig = (e.designation || '').toLowerCase();
        return name.includes(q) || code.includes(q) || email.includes(q) || dept.includes(q) || desig.includes(q);
      });
    }

    // Sort: Online users first, then present users, then others
    return [...list].sort((a, b) => {
      if (a.isLive && !b.isLive) return -1;
      if (!a.isLive && b.isLive) return 1;
      if (a.hasActivityToday && !b.hasActivityToday) return -1;
      if (!a.hasActivityToday && b.hasActivityToday) return 1;
      return (a.empName || '').localeCompare(b.empName || '');
    });
  }, [branchScopedEmployees, statusFilter, searchQuery]);

  const paginatedEmployees = useMemo(() => {
    if (pageSize === 100000) return filteredEmployees;
    const start = (currentPage - 1) * pageSize;
    return filteredEmployees.slice(start, start + pageSize);
  }, [filteredEmployees, currentPage, pageSize]);

  // Force single session (specific device) termination
  const handleForceLogout = async (emp, specificSession = null) => {
    const targetName = emp.empName || emp.email || 'this employee';
    const devLabel = specificSession ? parseDeviceInfo(specificSession.device).runtime : null;
    const confirmText = specificSession
      ? `Terminate ONLY the "${devLabel}" session for ${targetName}? Other logged-in devices will remain active.`
      : `Are you sure you want to terminate the active session for ${targetName}? They will be immediately logged out.`;
    if (!window.confirm(confirmText)) {
      return;
    }

    const sessionId = specificSession?.id || emp.sessionId || emp.userId;
    const revokingKey = specificSession?.id || emp.userId;
    setRevokingId(revokingKey);
    try {
      const res = await forceLogoutSession(sessionId);
      if (res && res.success) {
        setSuccessMsg(
          specificSession
            ? `${devLabel} session for ${targetName} terminated.`
            : `Session for ${targetName} terminated.`
        );
        setTimeout(() => setSuccessMsg(''), 3500);
        fetchActivitySummary(false);
      } else {
        alert(res?.error || 'Failed to terminate session');
      }
    } catch (err) {
      alert('Error terminating session: ' + err.message);
    } finally {
      setRevokingId(null);
    }
  };

  // Force terminate ALL active sessions for a multi-device employee
  const handleForceLogoutAllForUser = async (emp) => {
    const targetName = emp.empName || emp.email || 'this employee';
    const count = emp.activeSessionCount || 1;
    if (!window.confirm(`Are you sure you want to force logout ALL ${count} active devices for ${targetName}?`)) {
      return;
    }
    setRevokingId(`all_${emp.userId}`);
    try {
      const res = await forceLogoutUserSessions(emp.userId);
      if (res && res.success) {
        setSuccessMsg(`All ${count} active sessions for ${targetName} terminated.`);
        setTimeout(() => setSuccessMsg(''), 3500);
        fetchActivitySummary(false);
      } else {
        alert(res?.error || 'Failed to terminate all sessions');
      }
    } catch (err) {
      alert('Error terminating sessions: ' + err.message);
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <div className="flex flex-col gap-2.5 w-full">
      {/* 5 Clickable Quick Metric & Filter KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-2">
        <button
          type="button"
          data-flat="true"
          onClick={() => { setStatusFilter(prev => prev === 'Online' ? 'All' : 'Online'); setCurrentPage(1); }}
          className={`rounded-xl border bg-surface px-3 py-2 flex items-center justify-between gap-2 text-left cursor-pointer transition-all hover:shadow-xs ${
            statusFilter === 'Online' ? 'border-accent ring-2 ring-accent/15' : 'border-line hover:border-line-strong'
          }`}
        >
          <div className="min-w-0">
            <div className="text-[10.5px] font-semibold text-muted uppercase tracking-wider">Online Working</div>
            <div className="mt-0.5 text-lg font-extrabold text-emerald-600 tabular-nums leading-tight">{counts.Online}</div>
          </div>
          <div className="w-8 h-8 rounded-lg bg-emerald-500/12 text-emerald-600 ring-1 ring-emerald-500/20 flex items-center justify-center shrink-0">
            <Zap size={16} />
          </div>
        </button>

        <button
          type="button"
          data-flat="true"
          onClick={() => { setStatusFilter(prev => prev === 'Present' ? 'All' : 'Present'); setCurrentPage(1); }}
          className={`rounded-xl border bg-surface px-3 py-2 flex items-center justify-between gap-2 text-left cursor-pointer transition-all hover:shadow-xs ${
            statusFilter === 'Present' ? 'border-accent ring-2 ring-accent/15' : 'border-line hover:border-line-strong'
          }`}
        >
          <div className="min-w-0">
            <div className="text-[10.5px] font-semibold text-muted uppercase tracking-wider">Logged In Today</div>
            <div className="mt-0.5 text-lg font-extrabold text-sky-600 tabular-nums leading-tight">{counts.Present}</div>
          </div>
          <div className="w-8 h-8 rounded-lg bg-sky-500/12 text-sky-600 ring-1 ring-sky-500/20 flex items-center justify-center shrink-0">
            <UserCheck size={16} />
          </div>
        </button>

        <button
          type="button"
          data-flat="true"
          onClick={() => { setStatusFilter(prev => prev === 'MultiLogin' ? 'All' : 'MultiLogin'); setCurrentPage(1); }}
          className={`rounded-xl border bg-surface px-3 py-2 flex items-center justify-between gap-2 text-left cursor-pointer transition-all hover:shadow-xs ${
            statusFilter === 'MultiLogin' ? 'border-accent ring-2 ring-accent/15' : 'border-line hover:border-line-strong'
          }`}
        >
          <div className="min-w-0">
            <div className="text-[10.5px] font-semibold text-muted uppercase tracking-wider">Multi-Login</div>
            <div className="mt-0.5 text-lg font-extrabold text-amber-600 tabular-nums leading-tight">{counts.MultiLogin}</div>
          </div>
          <div className="w-8 h-8 rounded-lg bg-amber-500/12 text-amber-600 ring-1 ring-amber-500/20 flex items-center justify-center shrink-0">
            <AlertTriangle size={16} />
          </div>
        </button>

        <button
          type="button"
          data-flat="true"
          onClick={() => { setStatusFilter(prev => prev === 'LoggedOut' ? 'All' : 'LoggedOut'); setCurrentPage(1); }}
          className={`rounded-xl border bg-surface px-3 py-2 flex items-center justify-between gap-2 text-left cursor-pointer transition-all hover:shadow-xs ${
            statusFilter === 'LoggedOut' ? 'border-accent ring-2 ring-accent/15' : 'border-line hover:border-line-strong'
          }`}
        >
          <div className="min-w-0">
            <div className="text-[10.5px] font-semibold text-muted uppercase tracking-wider">Shift Ended / Out</div>
            <div className="mt-0.5 text-lg font-extrabold text-ink tabular-nums leading-tight">{counts.LoggedOut}</div>
          </div>
          <div className="w-8 h-8 rounded-lg bg-slate-500/12 text-muted ring-1 ring-line flex items-center justify-center shrink-0">
            <Clock size={16} />
          </div>
        </button>

        <button
          type="button"
          data-flat="true"
          onClick={() => { setStatusFilter(prev => prev === 'Absent' ? 'All' : 'Absent'); setCurrentPage(1); }}
          className={`rounded-xl border bg-surface px-3 py-2 flex items-center justify-between gap-2 text-left cursor-pointer transition-all hover:shadow-xs col-span-2 sm:col-span-1 ${
            statusFilter === 'Absent' ? 'border-accent ring-2 ring-accent/15' : 'border-line hover:border-line-strong'
          }`}
        >
          <div className="min-w-0">
            <div className="text-[10.5px] font-semibold text-muted uppercase tracking-wider">Not Logged In</div>
            <div className="mt-0.5 text-lg font-extrabold text-rose-600 tabular-nums leading-tight">{counts.Absent}</div>
          </div>
          <div className="w-8 h-8 rounded-lg bg-rose-500/12 text-rose-600 ring-1 ring-rose-500/20 flex items-center justify-center shrink-0">
            <UserX size={16} />
          </div>
        </button>
      </div>

      {successMsg && (
        <div className="px-3.5 py-2 rounded-xl bg-emerald-500/12 border border-emerald-500/25 text-emerald-600 text-[12.5px] font-semibold flex items-center gap-2">
          <CheckCircle2 size={15} className="shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Unified Left-to-Right Toolbar: Search + Date + Branch + All Toggle (Left) | Session Rules (Right) */}
      <div className="rounded-xl border border-line bg-surface px-3 py-2 shadow-xs flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px] sm:max-w-[300px]">
          <Search size={13.5} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={e => {
              setSearchQuery(e.target.value);
              setCurrentPage(1);
            }}
            placeholder="Search employee, code, dept, role..."
            className="w-full h-8 py-0 rounded-lg border border-line bg-canvas pl-8 pr-7 text-[12px] text-ink outline-none focus:border-accent transition"
          />
          {searchQuery && (
            <button
              type="button"
              data-flat="true"
              onClick={() => {
                setSearchQuery('');
                setCurrentPage(1);
              }}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 bg-transparent border-0 text-muted hover:text-ink cursor-pointer p-0 flex items-center"
            >
              <X size={13} />
            </button>
          )}
        </div>

        <DateRangePicker
          preset={datePreset}
          startDate={selectedStartDate}
          endDate={selectedEndDate}
          allowAllTime={false}
          title="Select Date Preset (IST)"
          onChange={({ preset, startDate, endDate }) => {
            setDatePreset(preset);
            setSelectedStartDate(startDate);
            setSelectedEndDate(endDate);
            setCurrentPage(1);
          }}
        />

        <select
          value={selectedBranch}
          onChange={e => {
            setSelectedBranch(e.target.value);
            setCurrentPage(1);
          }}
          aria-label="Filter Sessions by Branch"
          title="Filter by Branch / Plant"
          className={`h-8 py-0 rounded-lg border px-2 text-[12px] font-semibold cursor-pointer outline-none transition max-w-[170px] ${
            selectedBranch !== 'All'
              ? 'border-accent bg-accent/10 text-accent'
              : 'border-line bg-canvas text-ink'
          }`}
        >
          <option value="All">All Branches ({evaluatedEmployees.length})</option>
          {branchOptions.map(b => (
            <option key={b.name} value={b.name}>{b.name} ({b.count})</option>
          ))}
        </select>

        <button
          type="button"
          data-flat="true"
          onClick={() => {
            setStatusFilter('All');
            setCurrentPage(1);
          }}
          style={statusFilter === 'All' ? { color: 'var(--crm-theme-on-accent, #ffffff)' } : undefined}
          className={`h-8 inline-flex items-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-semibold cursor-pointer transition whitespace-nowrap ${
            statusFilter === 'All'
              ? 'border-accent bg-accent text-white shadow-xs'
              : 'border-line bg-canvas/70 text-ink hover:border-line-strong'
          }`}
          title="Show All Employees"
        >
          <Users size={13} className="shrink-0" />
          <span>All Employees</span>
          <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
            statusFilter === 'All' ? 'bg-white/25 text-white' : 'bg-surface border border-line text-muted'
          }`}>
            {counts.All}
          </span>
        </button>

        {(selectedBranch !== 'All' || searchQuery.trim() !== '') && (
          <button
            type="button"
            data-flat="true"
            onClick={() => {
              setSelectedBranch('All');
              setSearchQuery('');
              setCurrentPage(1);
            }}
            className="h-8 inline-flex items-center gap-1 rounded-lg border border-dashed border-rose-500/45 bg-rose-500/10 px-2.5 text-[11.5px] font-semibold text-rose-600 hover:bg-rose-500/15 cursor-pointer transition"
          >
            <RotateCcw size={12} />
            <span>Reset</span>
          </button>
        )}

        <button
          type="button"
          data-flat="true"
          onClick={() => {
            window.history.pushState(null, '', '/settings/sessions');
            window.dispatchEvent(new CustomEvent('setting_subtab_change', { detail: 'sessions' }));
          }}
          className="h-8 px-2.5 sm:ml-auto rounded-lg border border-accent/30 bg-accent/10 text-accent hover:bg-accent/15 text-[12px] font-semibold cursor-pointer inline-flex items-center gap-1.5 transition shrink-0"
          title="Configure Inactivity Timeout, Auto-Logout &amp; Custom Break Rules"
        >
          <Sliders size={13} />
          <span>Session &amp; Break Rules</span>
        </button>
      </div>

      {/* Main Single-Row Per Employee Table */}
      <div className="border border-line rounded-xl overflow-hidden bg-surface shadow-xs">
        <div className="overflow-auto max-h-[calc(100vh-255px)]">
          <MobileTableView id="active_sessions_tab_view" view={tableView} hideToggle={true}><table style={{ width: '100%', minWidth: paginatedEmployees.length > 0 ? `${getSessionTotalWidth()}px` : '100%', tableLayout: 'fixed', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.8rem' }}>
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
                <th style={{ position: 'sticky', top: 0, zIndex: 10, padding: '0.65rem 0.85rem', width: `${sessionColWidths.user_employee}px`, backgroundColor: 'var(--table-header-bg, var(--th-bg, #f1f5f9))', boxShadow: 'inset 0 -1px 0 var(--border-light)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', width: '100%', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>Employee / User</div>
                  <ColumnResizer columnKey="user_employee" isResizing={isSessionResizing('user_employee')} onMouseDown={(e) => handleSessionResizeStart('user_employee', e)} onTouchStart={(e) => handleSessionTouchStart('user_employee', e)} onDoubleClick={() => handleSessionReset('user_employee')} />
                </th>
                <th style={{ position: 'sticky', top: 0, zIndex: 10, padding: '0.65rem 0.85rem', width: `${sessionColWidths.branch_plant}px`, backgroundColor: 'var(--table-header-bg, var(--th-bg, #f1f5f9))', boxShadow: 'inset 0 -1px 0 var(--border-light)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', width: '100%', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>Branch / Plant</div>
                  <ColumnResizer columnKey="branch_plant" isResizing={isSessionResizing('branch_plant')} onMouseDown={(e) => handleSessionResizeStart('branch_plant', e)} onTouchStart={(e) => handleSessionTouchStart('branch_plant', e)} onDoubleClick={() => handleSessionReset('branch_plant')} />
                </th>
                <th style={{ position: 'sticky', top: 0, zIndex: 10, padding: '0.65rem 0.85rem', width: `${sessionColWidths.dept_role}px`, backgroundColor: 'var(--table-header-bg, var(--th-bg, #f1f5f9))', boxShadow: 'inset 0 -1px 0 var(--border-light)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', width: '100%', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>Department &amp; Role</div>
                  <ColumnResizer columnKey="dept_role" isResizing={isSessionResizing('dept_role')} onMouseDown={(e) => handleSessionResizeStart('dept_role', e)} onTouchStart={(e) => handleSessionTouchStart('dept_role', e)} onDoubleClick={() => handleSessionReset('dept_role')} />
                </th>
                <th style={{ position: 'sticky', top: 0, zIndex: 10, padding: '0.65rem 0.85rem', width: `${sessionColWidths.first_login}px`, backgroundColor: 'var(--table-header-bg, var(--th-bg, #f1f5f9))', boxShadow: 'inset 0 -1px 0 var(--border-light)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', width: '100%', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>First Check-in</div>
                  <ColumnResizer columnKey="first_login" isResizing={isSessionResizing('first_login')} onMouseDown={(e) => handleSessionResizeStart('first_login', e)} onTouchStart={(e) => handleSessionTouchStart('first_login', e)} onDoubleClick={() => handleSessionReset('first_login')} />
                </th>
                <th style={{ position: 'sticky', top: 0, zIndex: 10, padding: '0.65rem 0.85rem', width: `${sessionColWidths.last_seen}px`, backgroundColor: 'var(--table-header-bg, var(--th-bg, #f1f5f9))', boxShadow: 'inset 0 -1px 0 var(--border-light)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', width: '100%', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>Last Seen (Out)</div>
                  <ColumnResizer columnKey="last_seen" isResizing={isSessionResizing('last_seen')} onMouseDown={(e) => handleSessionResizeStart('last_seen', e)} onTouchStart={(e) => handleSessionTouchStart('last_seen', e)} onDoubleClick={() => handleSessionReset('last_seen')} />
                </th>
                <th style={{ position: 'sticky', top: 0, zIndex: 10, padding: '0.65rem 0.85rem', width: `${sessionColWidths.shift_span}px`, backgroundColor: 'var(--table-header-bg, var(--th-bg, #f1f5f9))', boxShadow: 'inset 0 -1px 0 var(--border-light)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', width: '100%', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>Total Shift Span</div>
                  <ColumnResizer columnKey="shift_span" isResizing={isSessionResizing('shift_span')} onMouseDown={(e) => handleSessionResizeStart('shift_span', e)} onTouchStart={(e) => handleSessionTouchStart('shift_span', e)} onDoubleClick={() => handleSessionReset('shift_span')} />
                </th>
                <th style={{ position: 'sticky', top: 0, zIndex: 10, padding: '0.65rem 0.85rem', width: `${sessionColWidths.active_time}px`, backgroundColor: 'var(--table-header-bg, var(--th-bg, #f1f5f9))', boxShadow: 'inset 0 -1px 0 var(--border-light)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', width: '100%', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>Active Work Time</div>
                  <ColumnResizer columnKey="active_time" isResizing={isSessionResizing('active_time')} onMouseDown={(e) => handleSessionResizeStart('active_time', e)} onTouchStart={(e) => handleSessionTouchStart('active_time', e)} onDoubleClick={() => handleSessionReset('active_time')} />
                </th>
                <th style={{ position: 'sticky', top: 0, zIndex: 10, padding: '0.65rem 0.85rem', width: `${sessionColWidths.idle_time}px`, backgroundColor: 'var(--table-header-bg, var(--th-bg, #f1f5f9))', boxShadow: 'inset 0 -1px 0 var(--border-light)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', width: '100%', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>Idle / Away Time</div>
                  <ColumnResizer columnKey="idle_time" isResizing={isSessionResizing('idle_time')} onMouseDown={(e) => handleSessionResizeStart('idle_time', e)} onTouchStart={(e) => handleSessionTouchStart('idle_time', e)} onDoubleClick={() => handleSessionReset('idle_time')} />
                </th>
                <th style={{ position: 'sticky', top: 0, zIndex: 10, padding: '0.65rem 0.85rem', width: `${sessionColWidths.breaks_taken}px`, backgroundColor: 'var(--table-header-bg, var(--th-bg, #f1f5f9))', boxShadow: 'inset 0 -1px 0 var(--border-light)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', width: '100%', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>Breaks Taken</div>
                  <ColumnResizer columnKey="breaks_taken" isResizing={isSessionResizing('breaks_taken')} onMouseDown={(e) => handleSessionResizeStart('breaks_taken', e)} onTouchStart={(e) => handleSessionTouchStart('breaks_taken', e)} onDoubleClick={() => handleSessionReset('breaks_taken')} />
                </th>
                <th style={{ position: 'sticky', top: 0, zIndex: 10, padding: '0.65rem 0.85rem', width: `${sessionColWidths.live_status}px`, textAlign: 'center', backgroundColor: 'var(--table-header-bg, var(--th-bg, #f1f5f9))', boxShadow: 'inset 0 -1px 0 var(--border-light)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>Live Status</div>
                  <ColumnResizer columnKey="live_status" isResizing={isSessionResizing('live_status')} onMouseDown={(e) => handleSessionResizeStart('live_status', e)} onTouchStart={(e) => handleSessionTouchStart('live_status', e)} onDoubleClick={() => handleSessionReset('live_status')} />
                </th>
                <th style={{ position: 'sticky', top: 0, zIndex: 10, padding: '0.65rem 0.85rem', width: `${sessionColWidths.device_ip}px`, backgroundColor: 'var(--table-header-bg, var(--th-bg, #f1f5f9))', boxShadow: 'inset 0 -1px 0 var(--border-light)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', width: '100%', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>Device &amp; IP</div>
                  <ColumnResizer columnKey="device_ip" isResizing={isSessionResizing('device_ip')} onMouseDown={(e) => handleSessionResizeStart('device_ip', e)} onTouchStart={(e) => handleSessionTouchStart('device_ip', e)} onDoubleClick={() => handleSessionReset('device_ip')} />
                </th>
                <th style={{ position: 'sticky', top: 0, zIndex: 10, padding: '0.65rem 0.85rem', width: `${sessionColWidths.session_action}px`, textAlign: 'center', backgroundColor: 'var(--table-header-bg, var(--th-bg, #f1f5f9))', boxShadow: 'inset 0 -1px 0 var(--border-light)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>Session Action</div>
                  <ColumnResizer columnKey="session_action" isResizing={isSessionResizing('session_action')} onMouseDown={(e) => handleSessionResizeStart('session_action', e)} onTouchStart={(e) => handleSessionTouchStart('session_action', e)} onDoubleClick={() => handleSessionReset('session_action')} />
                </th>
              </tr>
            </thead>
            <tbody>
              {paginatedEmployees.length === 0 ? (
                <tr>
                  <td colSpan={12} className="px-4 py-12 text-center text-muted">
                    <div className="flex flex-col items-center gap-2">
                      <div className="w-11 h-11 rounded-xl bg-canvas border border-line flex items-center justify-center text-muted">
                        <Monitor size={22} />
                      </div>
                      <span className="font-semibold text-[13.5px] text-ink">
                        {statusFilter === 'Present'
                          ? 'No employee logins recorded today yet'
                          : statusFilter === 'Online'
                          ? 'No employees are actively online right now'
                          : 'No matching employee records found'}
                      </span>
                      <span className="text-[12px]">
                        {statusFilter !== 'All' ? (
                          <button
                            type="button"
                            data-flat="true"
                            onClick={() => {
                              setStatusFilter('All');
                              setCurrentPage(1);
                            }}
                            className="mt-1.5 px-3 py-1.5 rounded-lg border border-line bg-surface hover:border-accent text-accent font-semibold text-[12px] cursor-pointer transition"
                          >
                            View All {counts.All} Employees
                          </button>
                        ) : 'Try clearing your search query'}
                      </span>
                    </div>
                  </td>
                </tr>
              ) : (
                paginatedEmployees.map((emp, idx) => {
                  const dev = parseDeviceInfo(emp.device);
                  const DevIcon = dev.icon;
                  const cleanName = String(emp.empName || emp.email || 'E').split(' - ')[0].trim();
                  const nameWords = cleanName.split(/\s+/).filter(w => w && w !== '-');
                  const initials = nameWords.length > 1
                    ? (nameWords[0][0] + nameWords[1][0]).toUpperCase()
                    : (cleanName.length >= 2 ? cleanName.slice(0, 2).toUpperCase() : cleanName.toUpperCase() || 'EM');

                  return (
                    <tr
                      key={emp.userId || emp.email || idx}
                      className="border-b border-line transition-colors"
                      style={{
                        backgroundColor: emp.isCurrent
                          ? 'rgba(16, 185, 129, 0.06)'
                          : (idx % 2 === 0 ? 'var(--table-row-odd, var(--bg-surface))' : 'var(--table-row-even, var(--bg-primary))')
                      }}
                    >
                      {/* Employee Column */}
                      <td className="px-3.5 py-2.5 align-top">
                        <div className="flex items-start gap-2.5">
                          <div className={`w-8 h-8 rounded-lg font-bold text-[11.5px] flex items-center justify-center shrink-0 ring-1 ${
                            emp.isLive
                              ? 'bg-emerald-500/12 text-emerald-600 ring-emerald-500/35'
                              : 'bg-accent/10 text-accent ring-line'
                          }`}>
                            {initials}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="font-semibold text-[12.5px] text-ink flex items-center gap-1.5 flex-wrap whitespace-normal break-words leading-snug">
                              <span>{emp.empName}</span>
                              {emp.isCurrent && (
                                <span className="text-[10px] bg-emerald-600 text-white px-1.5 py-0.5 rounded font-bold">
                                  You
                                </span>
                              )}
                              {(emp.activeSessionCount || 0) > 1 && (
                                <span className="text-[10px] bg-amber-500/15 text-amber-600 border border-amber-500/30 px-1.5 py-0.5 rounded-full font-bold tabular-nums">
                                  {emp.activeSessionCount} Logins Active
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-muted mt-0.5 whitespace-normal break-all leading-snug">
                              {emp.empId ? <span className="font-mono font-semibold text-ink tabular-nums">#{emp.empId} • </span> : null}
                              <span>{emp.email}</span>
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Branch / Plant */}
                      <td className="px-3.5 py-2.5 align-top">
                        <span className="inline-block rounded-md border border-line bg-canvas px-2 py-0.5 text-[11px] font-semibold text-ink whitespace-nowrap">
                          {emp.company || 'NSMLR'}
                        </span>
                      </td>

                      {/* Department & Role */}
                      <td className="px-3.5 py-2.5 align-top">
                        <div className="font-semibold text-[12.5px] text-ink whitespace-normal break-words leading-snug">
                          {emp.department || 'General'}
                        </div>
                        <div className="text-[11px] text-muted mt-0.5 whitespace-normal break-words leading-snug">
                          {emp.designation || 'Staff'}
                        </div>
                      </td>

                      {/* First Login (In-Time / Check-In) */}
                      <td className="px-3.5 py-2.5 align-middle">
                        {emp.hasActivityToday && emp.firstSeenFormatted && emp.firstSeenFormatted !== '--:--' ? (
                          <div>
                            <div className="font-bold text-emerald-600 text-[12.5px] font-mono tabular-nums">
                              {emp.firstSeenFormatted}
                            </div>
                            <div className="text-[10.5px] text-emerald-600/80 font-medium mt-0.5">
                              First Check-in
                            </div>
                          </div>
                        ) : (
                          <span className="text-muted italic text-[11.5px]">
                            Not Logged In
                          </span>
                        )}
                      </td>

                      {/* Last Seen (Out-Time / Last Active) */}
                      <td className="px-3.5 py-2.5 align-middle">
                        {emp.hasActivityToday && emp.lastSeenFormatted && emp.lastSeenFormatted !== '--:--' ? (
                          <div>
                            <div className="font-bold text-ink text-[12.5px] font-mono tabular-nums">
                              {emp.lastSeenFormatted}
                            </div>
                            <div className={`text-[10.5px] font-semibold mt-0.5 ${emp.isLive ? 'text-emerald-600' : 'text-muted'}`}>
                              {emp.lastSeenTimeAgo}
                            </div>
                          </div>
                        ) : (
                          <span className="text-muted text-[11.5px] font-mono">--:--</span>
                        )}
                      </td>

                      {/* Total Shift Span */}
                      <td className="px-3.5 py-2.5 align-middle">
                        {emp.hasActivityToday ? (
                          <div className="flex items-center gap-1.5 font-semibold text-ink font-mono text-[12px] tabular-nums">
                            <Clock size={12} className="text-muted shrink-0" />
                            <span>{emp.shiftSpanFormatted || emp.totalDurationFormatted || '--'}</span>
                          </div>
                        ) : (
                          <span className="text-muted text-[11.5px] font-mono">--:--</span>
                        )}
                      </td>

                      {/* Active Work Time */}
                      <td className="px-3.5 py-2.5 align-middle">
                        {emp.hasActivityToday ? (
                          <div>
                            <div className={`font-extrabold font-mono text-[12.5px] tabular-nums ${emp.isTargetMet ? 'text-emerald-600' : 'text-ink'}`}>
                              {emp.activeDurationFormatted}
                            </div>
                            <div className={`text-[10.5px] mt-0.5 inline-flex items-center gap-1 ${emp.isTargetMet ? 'text-emerald-600 font-semibold' : 'text-muted'}`}>
                              {emp.isTargetMet ? (
                                <>
                                  <CheckCircle2 size={10} className="shrink-0" />
                                  <span>9h Target Met</span>
                                </>
                              ) : (emp.isSpanMet ? '9h+ Shift Span' : 'Active working')}
                            </div>
                          </div>
                        ) : (
                          <span className="text-muted text-[11.5px] font-mono tabular-nums">0h 00m</span>
                        )}
                      </td>

                      {/* Idle / Away Time */}
                      <td className="px-3.5 py-2.5 align-middle">
                        {emp.hasActivityToday ? (
                          <div>
                            <div className={`font-extrabold font-mono text-[12.5px] tabular-nums ${
                              (emp.idleSeconds && emp.idleSeconds > 1800) ? 'text-amber-600' : 'text-ink'
                            }`}>
                              {emp.idleDurationFormatted || '0m 00s'}
                            </div>
                            <div className={`text-[10.5px] mt-0.5 font-medium ${
                              (emp.idleSeconds && emp.idleSeconds > 1800) ? 'text-amber-600' : 'text-muted'
                            }`}>
                              {(emp.idleSeconds && emp.idleSeconds > 0) ? 'Away from system' : 'No idle time'}
                            </div>
                          </div>
                        ) : (
                          <span className="text-muted text-[11.5px] font-mono tabular-nums">0m 00s</span>
                        )}
                      </td>

                      {/* Breaks Taken */}
                      <td className="px-3.5 py-2.5 align-middle">
                        {emp.breaks && emp.breaks.length > 0 ? (
                          <div>
                            <div className="font-semibold text-amber-600 text-[12px] inline-flex items-center gap-1 tabular-nums">
                              <Coffee size={12} />
                              <span>{emp.breaks.length} {emp.breaks.length === 1 ? 'Break' : 'Breaks'}</span>
                            </div>
                            <div className="text-[10.5px] text-muted mt-0.5 tabular-nums">
                              {emp.breakDurationFormatted || `${emp.breaks.reduce((acc, b) => acc + (b.durationMins || 0), 0)}m total`}
                            </div>
                          </div>
                        ) : (
                          <span className="text-muted text-[11.5px] tabular-nums">0 breaks</span>
                        )}
                      </td>

                      {/* Live Status */}
                      <td className="px-3.5 py-2.5 text-center align-middle">
                        <span
                          className="text-[11px] font-bold px-2.5 py-1 rounded-full inline-flex items-center gap-1.5 whitespace-nowrap"
                          style={{
                            backgroundColor: emp.statusBadge.bg,
                            color: emp.statusBadge.color,
                            border: `1px solid ${emp.statusBadge.border}`
                          }}
                        >
                          <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: emp.statusBadge.dot }} />
                          <span>{emp.statusBadge.label}</span>
                        </span>
                      </td>

                      {/* Device & IP */}
                      <td className="px-3.5 py-2.5 align-top">
                        {Array.isArray(emp.sessions) && emp.sessions.length > 0 ? (
                          <div className="flex flex-col gap-1.5">
                            {emp.sessions.map((sessItem, sIdx) => {
                              const sDev = parseDeviceInfo(sessItem.device);
                              const SIcon = sDev.icon;
                              const showMultiControls = emp.sessions.length > 1;
                              return (
                                <div
                                  key={sessItem.id || sIdx}
                                  className={`flex items-center justify-between gap-1.5 ${
                                    showMultiControls
                                      ? `px-2 py-1 rounded-lg border ${sessItem.isActive ? 'bg-emerald-500/8 border-emerald-500/25' : 'bg-canvas/70 border-line'}`
                                      : ''
                                  }`}
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-1.5 text-ink font-medium whitespace-normal break-words leading-tight">
                                      <span
                                        title={sessItem.isLive ? 'Online Now' : (sessItem.isActive ? 'Signed In' : 'Logged Out')}
                                        className="w-1.5 h-1.5 rounded-full shrink-0"
                                        style={{
                                          backgroundColor: sessItem.isLive ? '#10b981' : (sessItem.isActive ? '#f59e0b' : '#94a3b8')
                                        }}
                                      />
                                      <SIcon size={13} className="text-muted shrink-0" />
                                      <span className="text-[11.5px] font-semibold">{sDev.runtime}</span>
                                      {sDev.deviceIdTag && (
                                        <span className="text-[10px] text-muted font-mono whitespace-nowrap shrink-0">
                                          #{sDev.deviceIdTag}
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-[10.5px] text-muted mt-0.5 whitespace-normal break-all leading-tight tabular-nums">
                                      {sessItem.ipAddress}
                                      {sessItem.lastActiveFormatted && sessItem.lastActiveFormatted !== '--:--' ? ` • ${sessItem.lastActiveFormatted}` : ''}
                                      {sessItem.isStale ? ' • Closed' : (!sessItem.isRawActive ? ' • Logged Out' : '')}
                                    </div>
                                  </div>
                                  {showMultiControls && sessItem.isActive && emp.isViewingToday !== false && (
                                    <button
                                      type="button"
                                      data-flat="true"
                                      disabled={revokingId === sessItem.id}
                                      onClick={() => handleForceLogout(emp, sessItem)}
                                      title={`Logout ${sDev.runtime}${sDev.deviceIdTag ? ` #${sDev.deviceIdTag}` : ''}`}
                                      className={`px-2 py-0.5 rounded-md border border-rose-500/30 bg-rose-500/10 text-rose-600 hover:bg-rose-500/15 text-[10.5px] font-semibold inline-flex items-center gap-1 shrink-0 whitespace-nowrap transition ${
                                        revokingId === sessItem.id ? 'cursor-not-allowed opacity-55' : 'cursor-pointer'
                                      }`}
                                    >
                                      <LogOut size={10} />
                                      {revokingId === sessItem.id ? '...' : 'Logout'}
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <>
                            <div className="flex items-center gap-1.5 text-ink font-medium whitespace-normal break-words leading-snug">
                              <DevIcon size={14} className="text-muted shrink-0" />
                              <span className="text-[11.5px]">{dev.runtime || `${dev.browser} on ${dev.os}`}</span>
                            </div>
                            <div className="text-[11px] text-muted mt-0.5 whitespace-normal break-all leading-snug font-mono tabular-nums">
                              {(!emp.ipAddress || emp.ipAddress === 'Logged via Web App' || emp.ipAddress === 'Web App') ? '--' : emp.ipAddress}
                            </div>
                          </>
                        )}
                      </td>

                      {/* Session Action */}
                      <td className="px-3.5 py-2.5 text-center align-middle">
                        {emp.isViewingToday === false ? (
                          <span className="text-muted text-[11.5px]">--</span>
                        ) : (emp.activeSessionCount || 0) > 1 ? (
                          <button
                            type="button"
                            data-flat="true"
                            disabled={revokingId === `all_${emp.userId}`}
                            onClick={() => handleForceLogoutAllForUser(emp)}
                            title={`Force Logout all ${emp.activeSessionCount} active devices`}
                            className={`px-2.5 py-1 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-600 hover:bg-rose-500/15 text-[11px] font-semibold inline-flex items-center gap-1 transition ${
                              revokingId === `all_${emp.userId}` ? 'cursor-not-allowed opacity-55' : 'cursor-pointer'
                            }`}
                          >
                            <LogOut size={12} />
                            {revokingId === `all_${emp.userId}` ? 'Revoking...' : `Logout All (${emp.activeSessionCount})`}
                          </button>
                        ) : emp.isCurrent ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/25 bg-emerald-500/12 px-2.5 py-0.5 text-[11px] text-emerald-600 font-semibold">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                            <span>Active (You)</span>
                          </span>
                        ) : (emp.isLive || (emp.activeSessionCount || 0) === 1) ? (
                          <button
                            type="button"
                            data-flat="true"
                            disabled={revokingId === (emp.sessionId || emp.userId)}
                            onClick={() => handleForceLogout(emp)}
                            title="Force Logout Session"
                            className={`px-2.5 py-1 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-600 hover:bg-rose-500/15 text-[11px] font-semibold inline-flex items-center gap-1 transition ${
                              revokingId === (emp.sessionId || emp.userId) ? 'cursor-not-allowed opacity-55' : 'cursor-pointer'
                            }`}
                          >
                            <LogOut size={12} />
                            {revokingId === (emp.sessionId || emp.userId) ? 'Revoking...' : 'Force Logout'}
                          </button>
                        ) : (
                          <span className="text-muted text-[11.5px]">--</span>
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

        {/* Unified Standard Bottom Page Navigation */}
        <StandardTablePagination
          currentPage={currentPage}
          totalRecords={filteredEmployees.length}
          pageSize={pageSize}
          onPageChange={setCurrentPage}
          onPageSizeChange={setPageSize}
        />
      </div>
    </div>
  );
}
