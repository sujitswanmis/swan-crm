'use client';

import MobileTableView, { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  Clock, Calendar, CheckCircle2, XCircle, AlertCircle, RefreshCw, Send,
  UserCheck, ShieldCheck, FileSpreadsheet, Filter, Search, ChevronLeft,
  ChevronRight, ChevronsLeft, ChevronsRight, ArrowRight, Check, X, Building, MapPin, Laptop, Smartphone,
  Info, AlertTriangle, FileText, User, Users, Download, Volume2, VolumeX, Play, Sparkles, BookOpen,
  Award, Sliders, Settings, Plus, Edit2, Trash2, Navigation, ShieldAlert, Database
} from 'lucide-react';
import DateRangePicker from '@/components/common/DateRangePicker';
import {
  getTodayAttendance,
  punchIn,
  punchOut,
  getMyAttendanceHistory,
  applyMissingAttendance,
  getMyRegularizationRequests,
  getHodPendingRequests,
  approveRegularizationRequest,
  rejectRegularizationRequest,
  cancelRegularizationRequest,
  bulkApproveRegularizationRequests,
  bulkRejectRegularizationRequests,
  getTeamAttendanceMaster,
  getTeamMonthlyMatrix,
  getEmployeeLeaveBalance,
  applyEmployeeLeave,
  getMyLeaveRequests,
  getHodPendingLeaveRequests,
  approveLeaveRequest,
  rejectLeaveRequest,
  cancelEmployeeLeave,
  grantEmployeeCPLCredit,
  updateTenantLeavePolicy,
  getAllTenantLeavePolicies,
  getTeamLeaveReport,
  getTenantAttendancePolicy,
  saveTenantAttendancePolicy,
  directCorrectAttendanceRecord,
  getAttendanceDeltaDigest
} from '@/app/actions/attendance';
import { 
  formatMinutesToHours, 
  getTodayDateString,
  evaluateMorningInPunch,
  evaluateEveningOutPunch,
  calculateMonthlyShortLeaveUsage,
  SHIFT_RULES
} from '@/utils/attendanceUtils';
import { getTenantBranches } from '@/app/actions/tenantBranches';
import { getCurrentGPSLocation, calculateDistanceMeters } from '@/utils/geoAttendance';
import { enqueueOfflineAction, canPerformOfflineAction } from '@/utils/offlineSync';
import { useTableColumnResize, ColumnResizer } from '@/utils/tableColumnResize';
import { filterVisibleSubTabs, getSubItemPermissions } from '@/utils/permissionUtils';
import { getUserBranchAccess, matchesCompanyToken } from '@/utils/branchAccess';
import { createClient } from '@/utils/supabase/client';
import {
  buildAttendanceScopeKey,
  getAttendanceFastSnapshot,
  getAttendanceLocalCache,
  saveAttendanceLocalCache,
  getAllAttendanceLocalCachesForScope,
  getAttendanceSyncMeta,
  saveAttendanceSyncMeta,
  invalidateAttendanceCachePrefixes,
  clearAttendanceScopeCaches
} from '@/utils/attendanceLocalCache';
import { subscribeModuleDeepLink } from '@/utils/notificationDeepLink';
import LiveFieldTrackingMap from './LiveFieldTrackingMap';

const ALL_ATTENDANCE_TABS = [
  { id: 'my_attendance', label: 'Daily Punch Station' },
  { id: 'monthly_logs', label: 'My Monthly Attendance' },
  { id: 'regularization', label: 'My Missing Punch' },
  { id: 'my_leaves', label: 'My Leaves' },
  { id: 'hod_approvals', label: 'HOD Approvals' },
  { id: 'team_report', label: 'Team Attendance Report' },
  { id: 'shift_rules', label: 'Shift Rules' },
  { id: 'leave_policy', label: 'Company Leave Policy' },
  { id: 'geofencing', label: 'Office Geofencing Policy' }
];

const ATTENDANCE_TEAM_DEFAULT_COL_WIDTHS = {
  emp_code: 100,
  emp_name: 160,
  date: 120,
  email: 180,
  department: 130,
  in_time: 110,
  out_time: 110,
  duration: 110,
  status: 140,
  regularization: 130,
  actions: 120
};

const ATTENDANCE_TEAM_MIN_COL_WIDTHS = {
  emp_code: 75,
  emp_name: 110,
  date: 90,
  email: 120,
  department: 90,
  in_time: 80,
  out_time: 80,
  duration: 80,
  status: 100,
  regularization: 90,
  actions: 90
};

const ATTENDANCE_SHIFTS_DEFAULT_COL_WIDTHS = {
  code: 110,
  shift_name: 190,
  timings: 170,
  grace: 100,
  short_leave_1: 160,
  short_leave_2: 160,
  min_hours: 150,
  status: 120,
  actions: 140
};

const ATTENDANCE_SHIFTS_MIN_COL_WIDTHS = {
  code: 80,
  shift_name: 130,
  timings: 120,
  grace: 80,
  short_leave_1: 120,
  short_leave_2: 120,
  min_hours: 110,
  status: 90,
  actions: 90
};

const ATTENDANCE_GEOFENCE_DEFAULT_COL_WIDTHS = {
  name: 200,
  branch: 220,
  coordinates: 180,
  radius: 130,
  address: 200,
  status: 110,
  actions: 130
};

const ATTENDANCE_GEOFENCE_MIN_COL_WIDTHS = {
  name: 130,
  branch: 140,
  coordinates: 120,
  radius: 90,
  address: 120,
  status: 80,
  actions: 90
};

const ATTENDANCE_LEAVE_POLICIES_DEFAULT_COL_WIDTHS = {
  company: 210,
  cl_sl: 140,
  el: 200,
  cpl: 240,
  rules: 250,
  updated: 180,
  actions: 130
};

const ATTENDANCE_LEAVE_POLICIES_MIN_COL_WIDTHS = {
  company: 140,
  cl_sl: 100,
  el: 150,
  cpl: 170,
  rules: 180,
  updated: 130,
  actions: 100
};

const REASON_CATEGORIES = [
  'Forgot to Punch In / Out',
  'Client Onsite Visit',
  'Field Work / Official Duty',
  'System / Network / Browser Issue',
  'Biometric / Terminal Hardware Glitch',
  'Work From Home / Remote Approved',
  'Emergency Duty',
  'Other'
];

export const formatTimeIST = (timeInput, options = { hour: '2-digit', minute: '2-digit', hour12: true }) => {
  if (!timeInput) return '—';
  try {
    const d = new Date(timeInput);
    if (isNaN(d.getTime())) return String(timeInput);
    return d.toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', ...options });
  } catch {
    return String(timeInput);
  }
};

export const formatDateIST = (dateInput, options = { day: '2-digit', month: 'short', year: 'numeric' }) => {
  if (!dateInput) return '—';
  try {
    const d = new Date(dateInput);
    if (isNaN(d.getTime())) return String(dateInput);
    return d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', ...options });
  } catch {
    return String(dateInput);
  }
};

const LEAVE_TABLE_COLUMNS = [
  { key: 'applied', label: 'Applied On (IST)', width: 190 },
  { key: 'employee', label: 'Employee', width: 190 },
  { key: 'type', label: 'Leave Type', width: 125 },
  { key: 'dates', label: 'Leave Dates', width: 210 },
  { key: 'days', label: 'Days', width: 80 },
  { key: 'reason', label: 'Reason', width: 250 },
  { key: 'status', label: 'Status', width: 125 },
  { key: 'decision', label: 'HOD Decision / Remarks', width: 260 },
  { key: 'actions', label: 'Actions', width: 190 }
];
const LEAVE_TABLE_WIDTHS = Object.fromEntries(LEAVE_TABLE_COLUMNS.map(column => [column.key, column.width]));
const LEAVE_TABLE_MIN_WIDTHS = Object.fromEntries(LEAVE_TABLE_COLUMNS.map(column => [column.key, column.key === 'days' ? 65 : 110]));
const LEAVE_STICKY_HEADER = { position: 'sticky', top: 0, zIndex: 10, backgroundColor: 'var(--bg-surface)', boxShadow: 'inset 0 -1px 0 var(--border-light)' };

export function LeaveApplicationsTable({ records = [], loading = false, error = null, onRefresh,
  teamView = false, scope = '', filterKey = '', processing = false, onDecision, onCancel = null, hideRefresh = false,
  viewMode = null, onViewModeChange = null, hideViewToggle = false }) {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('ALL');
  const [pageSize, setPageSize] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const s = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}');
        if (s.defaultPageSize) return s.defaultPageSize === 'All' ? 100000 : parseInt(s.defaultPageSize, 10) || 25;
      } catch (e) {}
    }
    return 25;
  });
  const tableId = teamView ? 'hod_leave_applications_table' : 'my_leave_applications_table';
  const [internalLeaveViewMode, setInternalLeaveViewMode] = useTableViewPreference(tableId);
  const leaveViewMode = viewMode || internalLeaveViewMode;
  const setLeaveViewMode = onViewModeChange || setInternalLeaveViewMode;
  const [pageState, setPageState] = useState({ key: '', page: 1 });
  const { colWidths, resizingCol, handleResizeStart, resetColWidth } = useTableColumnResize(
    teamView ? 'hod_leave_application_columns_v1' : 'my_leave_application_columns_v1', LEAVE_TABLE_WIDTHS, LEAVE_TABLE_MIN_WIDTHS
  );
  const columns = LEAVE_TABLE_COLUMNS.filter(column => (teamView || column.key !== 'employee') && (onDecision || onCancel || column.key !== 'actions'));
  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return (Array.isArray(records) ? records : []).filter(record => (teamView || status === 'ALL' || record.status === status)
      && (!query || [record.leave_type, record.from_date, record.to_date, record.reason, record.approver_name, record.approver_remarks]
        .some(value => String(value || '').toLowerCase().includes(query))));
  }, [records, teamView, status, search]);
  const viewKey = `${scope}|${filterKey}|${search}|${status}|${pageSize}`;
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const page = pageState.key === viewKey ? Math.min(pageState.page, totalPages) : 1;
  const from = filtered.length ? (page - 1) * pageSize + 1 : 0;
  const to = Math.min(page * pageSize, filtered.length);
  const setPage = next => setPageState({ key: viewKey, page: Math.max(1, Math.min(totalPages, next)) });
  const dateLabel = value => value ? formatDateIST(`${value}T00:00:00+05:30`) : '—';
  const renderCell = (record, key) => {
    if (key === 'employee') return <><strong>{record.emp_name || 'Employee'}</strong><div>{record.email || record.emp_email}</div></>;
    if (key === 'type') return <>{record.leave_type === 'HALF_DAY' ? 'Half Day' : record.leave_type}{record.half_day_session && <div>{record.half_day_session === 'FIRST_HALF' ? 'First Half' : 'Second Half'}</div>}</>;
    if (key === 'dates') return <>{dateLabel(record.from_date)}{record.to_date !== record.from_date && <> — {dateLabel(record.to_date)}</>}</>;
    if (key === 'days') return Number(record.total_days ?? record.days_count ?? 0);
    if (key === 'reason') return record.reason || '—';
    if (key === 'applied') return formatDateIST(record.applied_at, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true });
    if (key === 'status') return <span style={{ fontWeight: 700, color: record.status === 'APPROVED' ? '#15803d' : record.status === 'REJECTED' ? '#b91c1c' : record.status === 'CANCELLED' ? '#64748b' : '#92400e' }}>{record.status || 'PENDING'}</span>;
    if (key === 'decision') return record.status === 'PENDING' ? 'Awaiting HOD approval' : <>
      <strong>{record.approver_name || (record.status === 'CANCELLED' ? 'Employee' : 'HOD')}</strong>
      {record.action_at && <div>{formatDateIST(record.action_at, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })} IST</div>}
      <div>{record.approver_remarks || record.remarks || '—'}</div>
    </>;
    if (key === 'actions') {
      if (!teamView && onCancel) {
        return record.status === 'PENDING' ? (
          <button type="button" className="btn-action-danger" disabled={processing} onClick={() => onCancel(record)}>
            Cancel
          </button>
        ) : '—';
      }
      return record.status === 'PENDING' ? <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
        <button type="button" className="btn-action-success" disabled={processing} onClick={() => onDecision('APPROVE', record)}>Approve</button>
        <button type="button" className="btn-action-danger" disabled={processing} onClick={() => onDecision('REJECT', record)}>Reject</button>
      </div> : record.status === 'APPROVED' ? <button type="button" className="btn-action-secondary" disabled={processing} onClick={() => onDecision('APPROVE', record)} title="Retry attendance sync without changing the saved approval">Sync Attendance</button> : '—';
    }
    return '—';
  };
  return <div className="card" style={{ padding: '1.25rem', border: '1px solid var(--border-light)', borderRadius: '16px', background: 'var(--bg-surface)' }}>
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
      <div>
        <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-primary)' }}>{teamView ? 'Team Leave Applications' : 'My Leave Applications'}</h3>
        <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>Track and manage submitted leave applications and approval statuses</p>
      </div>
      {((!hideRefresh && onRefresh) || !hideViewToggle) && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginLeft: 'auto' }}>
          {!hideRefresh && onRefresh && (
            <button type="button" className="btn-action-secondary" onClick={onRefresh} disabled={loading || processing} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', padding: '0.45rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-light)', background: 'var(--bg-primary)', color: 'var(--text-primary)', cursor: 'pointer', fontSize: '0.82rem', fontWeight: 600 }}>
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Refresh History
            </button>
          )}
          {!hideViewToggle && (
            <TableViewToggle view={leaveViewMode} onChange={setLeaveViewMode} style={{ marginLeft: 0 }} />
          )}
        </div>
      )}
    </div>
    {!teamView && <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.75rem', marginBottom: '1rem', background: 'var(--bg-primary)', padding: '0.65rem 0.85rem', borderRadius: '10px', border: '1px solid var(--border-light)' }}>
      <div style={{ position: 'relative', flex: 1, minWidth: '240px' }}>
        <Search size={14} style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-secondary)' }} />
        <input aria-label="Search my leave applications" placeholder="Search type, dates, reason or HOD remarks…" value={search} onChange={event => setSearch(event.target.value)} style={{ width: '100%', padding: '0.45rem 0.75rem 0.45rem 2.2rem', border: '1px solid var(--border-light)', borderRadius: '8px', background: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: '0.82rem' }} />
      </div>
      <select aria-label="Leave application status" value={status} onChange={event => setStatus(event.target.value)} style={{ padding: '0.45rem 0.75rem', border: '1px solid var(--border-light)', borderRadius: '8px', background: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: '0.82rem', fontWeight: 600 }}>
        <option value="ALL">All Statuses</option><option value="PENDING">Pending</option><option value="APPROVED">Approved</option><option value="REJECTED">Rejected</option><option value="CANCELLED">Cancelled</option>
      </select>
    </div>}
    {error && <div role="alert" style={{ padding: '0.75rem', marginBottom: '0.75rem', color: '#92400e', background: '#fffbeb', borderRadius: '8px' }}>{error}</div>}
    <div style={{ overflow: 'auto', maxHeight: 'calc(100vh - 310px)', minHeight: '380px', border: '1px solid var(--border-light)', borderRadius: '10px' }}>
      <MobileTableView tableId={tableId} view={leaveViewMode} hideToggle={true}>
        <table aria-label={teamView ? 'Team Leave Applications' : 'My Leave Applications'} style={{ width: '100%', minWidth: '100%', tableLayout: 'fixed', borderCollapse: 'separate', borderSpacing: 0, fontSize: '0.82rem' }}>
          <thead style={LEAVE_STICKY_HEADER}><tr>{columns.map(column => <th key={column.key} style={{ ...LEAVE_STICKY_HEADER, width: colWidths[column.key], padding: '0.85rem', textAlign: 'left', boxSizing: 'border-box' }}>
            {column.label}<ColumnResizer colKey={column.key} isResizing={resizingCol === column.key} onResizeStart={handleResizeStart} onReset={resetColWidth} />
          </th>)}</tr></thead>
          <tbody>{filtered.length === 0 ? <tr><td colSpan={columns.length} style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-secondary)' }}>{loading ? 'Loading leave applications…' : error ? 'Leave history could not be fully loaded. Please retry.' : 'No leave applications found.'}</td></tr>
            : filtered.slice((page - 1) * pageSize, page * pageSize).map(record => <tr key={record.id}>{columns.map(column => <td key={column.key} style={{ padding: '0.85rem', verticalAlign: 'top', overflowWrap: 'anywhere', borderBottom: '1px solid var(--border-light)' }}>{renderCell(record, column.key)}</td>)}</tr>)}</tbody>
        </table>
      </MobileTableView>
    </div>
    <StandardTablePagination
      currentPage={page}
      totalRecords={filtered.length}
      pageSize={pageSize === 'All' ? 100000 : Number(pageSize)}
      onPageChange={setPage}
      onPageSizeChange={(newSize) => {
        setPageSize(newSize);
        setPage(1);
      }}
      style={{ marginTop: '1rem', borderRadius: '10px' }}
    />
  </div>;
}

export default function AttendanceModule({
  userRole = 'agent',
  userId = '',
  userName = 'User',
  userEmail = '',
  moduleAccess = {},
  initialSubTab = 'my_attendance',
  onSubTabChange = null,
  userCompany = '',
  tenantId = null,
  isMasterAdmin = false,
  branchAccess = null,
  adminCompanyFilter = 'All'
}) {
  const isAdmin = userRole === 'admin' || userRole === 'Admin';
  const isHodOrManager = isAdmin || userRole === 'manager' || userRole === 'hod' || moduleAccess?.attendance?.is_manager === true;
  const allowMultiPunch = Boolean(
    moduleAccess?.allow_multi_punch || 
    moduleAccess?.attendance?.allow_multi_punch ||
    moduleAccess?.powers?.allow_multi_punch
  );

  const effectiveTenantId = useMemo(() => {
    if (tenantId && tenantId !== 'default' && tenantId !== '00000000-0000-0000-0000-000000000001') {
      return tenantId;
    }
    const comp = (userCompany || '').toLowerCase().trim();
    if (comp.includes('supuja')) return '0a37b8e8-1c28-4e19-8891-951fc3f8f8af';
    if (comp.includes('testing')) return '922d3e72-6588-457f-a562-4f1bdbf10d98';
    return tenantId && tenantId !== 'default' ? tenantId : '00000000-0000-0000-0000-000000000001';
  }, [tenantId, userCompany]);

  // Active Sub-Tab: 'my_attendance' | 'monthly_logs' | 'regularization' | 'hod_approvals' | 'team_report'
  const visibleTabs = useMemo(() => {
    return filterVisibleSubTabs(moduleAccess, userRole, 'attendance', ALL_ATTENDANCE_TABS);
  }, [moduleAccess, userRole]);

  const [activeTab, setActiveTab] = useState(() => {
    let candidate = initialSubTab;
    if (typeof window !== 'undefined') {
      try {
        const urlParams = new URLSearchParams(window.location.search);
        const urlTab = urlParams.get('tab') || urlParams.get('subtab');
        if (urlTab) candidate = urlTab.toLowerCase().trim();
      } catch (_) {}
    }
    if (candidate && ALL_ATTENDANCE_TABS.some(t => t.id === candidate)) {
      return candidate;
    }
    if (initialSubTab && ALL_ATTENDANCE_TABS.some(t => t.id === initialSubTab)) {
      return initialSubTab;
    }
    return visibleTabs[0]?.id || 'my_attendance';
  });

  // Dynamic Multi-Tenant & Multi-Shift Policy State
  const resolvedWorkspaceCompany = useMemo(() => {
    const comp = (userCompany || '').trim();
    if (comp && comp.toLowerCase() !== 'default') {
      return comp;
    }
    const tId = String(tenantId || effectiveTenantId || '').toLowerCase();
    if (tId === '0a37b8e8-1c28-4e19-8891-951fc3f8f8af' || (userEmail && userEmail.toLowerCase().includes('supuja'))) {
      return 'SuPuja Creations';
    }
    if (tId === '922d3e72-6588-457f-a562-4f1bdbf10d98' || (userEmail && userEmail.toLowerCase().includes('testing'))) {
      return 'Testing New Swan Group';
    }
    return 'New Swan Group';
  }, [userCompany, tenantId, effectiveTenantId, userEmail]);

  const resolvedTenantCode = useMemo(() => {
    const comp = resolvedWorkspaceCompany || '';
    if (comp.includes('SuPuja')) return 'TNT00001';
    if (comp.includes('Testing')) return 'TNT00003';
    return 'TNT00002';
  }, [resolvedWorkspaceCompany]);

  const initialCompany = resolvedWorkspaceCompany;
  const [selectedShiftPolicyCompany, setSelectedShiftPolicyCompany] = useState(initialCompany);
  const [selectedShiftPolicyBranch, setSelectedShiftPolicyBranch] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('crm_selected_geofence_branch');
        if (saved) return saved;
      } catch {}
    }
    return 'All Branches';
  });

  const handleSelectGeofenceBranch = (branch) => {
    setSelectedShiftPolicyBranch(branch);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('crm_selected_geofence_branch', branch);
      } catch {}
    }
  };
  const [availablePolicyBranches, setAvailablePolicyBranches] = useState([]);

  const effectiveBranchAccess = useMemo(() => {
    if (branchAccess && typeof branchAccess === 'object') return branchAccess;
    return getUserBranchAccess({ userCompany, moduleAccess, userRole, isMasterAdmin }, effectiveTenantId);
  }, [branchAccess, userCompany, userRole, moduleAccess, isMasterAdmin, effectiveTenantId]);

  const activeBranchScope = useMemo(() => ({
    scope: effectiveBranchAccess?.scope || 'SINGLE',
    isAllBranches: Boolean(effectiveBranchAccess?.isAllBranches),
    allowedCompanies: effectiveBranchAccess?.allowedCompanies || [],
    allowedBranchNames: effectiveBranchAccess?.allowedBranchNames || [],
    allowedBranchCodes: effectiveBranchAccess?.allowedBranchCodes || [],
    selectedFilter: adminCompanyFilter || 'All'
  }), [effectiveBranchAccess, adminCompanyFilter]);

  const branchScopeKeyStr = useMemo(() => JSON.stringify(activeBranchScope), [activeBranchScope]);
  const attCacheScopeKey = useMemo(() => buildAttendanceScopeKey({
    userId,
    userEmail,
    tenantId: effectiveTenantId,
    userCompany,
    adminCompanyFilter,
    branchScopeKey: branchScopeKeyStr
  }), [userId, userEmail, effectiveTenantId, userCompany, adminCompanyFilter, branchScopeKeyStr]);

  const attCacheMapRef = useRef(new Map());
  const attDirtyKeysRef = useRef(new Set());
  const attDeltaInFlightRef = useRef(false);
  const attPrevScopeRef = useRef('');
  const attDeltaSyncFnRef = useRef(null);
  const [attSyncStatus, setAttSyncStatus] = useState('syncing'); // 'syncing' | 'synced' | 'offline'
  const [attLastSyncedAt, setAttLastSyncedAt] = useState(null);

  const persistScopedCache = useCallback((subKey, data) => {
    if (!attCacheScopeKey || !subKey || data === undefined) return;
    const fullKey = `${attCacheScopeKey}::${subKey}`;
    const nowIso = new Date().toISOString();
    const todayIst = getTodayDateString();
    attCacheMapRef.current.set(fullKey, {
      cacheKey: fullKey,
      scopeKey: attCacheScopeKey,
      data,
      syncedAt: nowIso,
      computedDate: todayIst,
      updatedAt: Date.now()
    });
    void saveAttendanceLocalCache(fullKey, attCacheScopeKey, data, nowIso, todayIst);
  }, [attCacheScopeKey]);

  const evictCacheByPrefixes = useCallback(async (prefixes = []) => {
    if (!attCacheScopeKey || !Array.isArray(prefixes) || prefixes.length === 0) return;
    const fullPrefixes = prefixes.filter(Boolean).map((p) => `${attCacheScopeKey}::${p}`);
    if (fullPrefixes.length === 0) return;
    for (const key of Array.from(attCacheMapRef.current.keys())) {
      if (fullPrefixes.some((fp) => key.startsWith(fp))) {
        attCacheMapRef.current.delete(key);
      }
    }
    if (prefixes.some((p) => p.startsWith('team_master'))) {
      lastTeamMasterParamsRef.current = '';
    }
    if (prefixes.some((p) => p.startsWith('team_matrix'))) {
      lastFetchedParamsRef.current = '';
    }
    await invalidateAttendanceCachePrefixes(attCacheScopeKey, prefixes);
  }, [attCacheScopeKey]);

  const readScopedCacheEntry = useCallback(async (subKey) => {
    if (!attCacheScopeKey || !subKey) return null;
    const fullKey = `${attCacheScopeKey}::${subKey}`;
    const inMem = attCacheMapRef.current.get(fullKey);
    if (inMem && inMem.data !== undefined) return inMem;
    const fast = getAttendanceFastSnapshot(fullKey);
    if (fast && fast.data !== undefined) {
      attCacheMapRef.current.set(fullKey, { cacheKey: fullKey, scopeKey: attCacheScopeKey, data: fast.data, updatedAt: fast.savedAt || Date.now() });
      return fast;
    }
    const idb = await getAttendanceLocalCache(fullKey);
    if (idb && idb.data !== undefined) {
      attCacheMapRef.current.set(fullKey, idb);
      return idb;
    }
    return null;
  }, [attCacheScopeKey]);

  const scopedPolicyBranches = useMemo(() => {
    if (!Array.isArray(availablePolicyBranches)) return [];
    if (effectiveBranchAccess?.isAllBranches || isAdmin || isMasterAdmin) return availablePolicyBranches;
    const allowedTokens = effectiveBranchAccess?.allowedCompanies || [];
    const allowedNames = (effectiveBranchAccess?.allowedBranchNames || []).map(n => n.toLowerCase());
    const allowedCodes = (effectiveBranchAccess?.allowedBranchCodes || []).map(c => c.toLowerCase());
    if (allowedTokens.length === 0 && allowedNames.length === 0 && allowedCodes.length === 0) {
      return availablePolicyBranches;
    }
    return availablePolicyBranches.filter((b) => {
      const bName = typeof b === 'string' ? b : (b?.name || b?.branch_name || b?.code || '');
      const bCode = typeof b === 'string' ? '' : (b?.branch_code || '');
      const bCustom = typeof b === 'string' ? '' : (b?.custom_code || b?.company || '');
      if (bCustom && matchesCompanyToken(bCustom, allowedTokens)) return true;
      if (bName && (allowedNames.includes(bName.toLowerCase()) || matchesCompanyToken(bName, allowedTokens))) return true;
      if (bCode && (allowedCodes.includes(bCode.toLowerCase()) || matchesCompanyToken(bCode, allowedTokens))) return true;
      return false;
    });
  }, [availablePolicyBranches, effectiveBranchAccess, isAdmin, isMasterAdmin]);
  const [tenantShiftPolicy, setTenantShiftPolicy] = useState(null);
  const [loadingShiftPolicy, setLoadingShiftPolicy] = useState(false);
  const [activeShiftIndex, setActiveShiftIndex] = useState(0);
  const [showShiftConfigModal, setShowShiftConfigModal] = useState(false);
  const [shiftConfigForm, setShiftConfigForm] = useState(null);
  const [savingShiftConfig, setSavingShiftConfig] = useState(false);
  const [shiftConfigToast, setShiftConfigToast] = useState(null);

  // Office Geofencing Policy State
  const [geofenceSettings, setGeofenceSettings] = useState({
    enable_geofence: false,
    require_gps: 'OFF',
    geofence_mode: 'STRICT_BLOCK',
    geofence_locations: []
  });
  const [savingGeofence, setSavingGeofence] = useState(false);
  const [geofenceToast, setGeofenceToast] = useState(null);
  const [showLocationModal, setShowLocationModal] = useState(false);
  const [editingLocationIndex, setEditingLocationIndex] = useState(null);
  const [locationForm, setLocationForm] = useState({
    name: '',
    latitude: '',
    longitude: '',
    radius_meters: 200,
    address: '',
    is_active: true
  });
  const [testingGps, setTestingGps] = useState(false);
  const [liveGpsResult, setLiveGpsResult] = useState(null);

  // Time formatter helper
  const formatTime12h = (time24) => {
    if (!time24) return '—';
    const parts = String(time24).split(':');
    const h = parseInt(parts[0], 10);
    const m = parts[1] || '00';
    if (isNaN(h)) return time24;
    const period = h >= 12 ? 'PM' : 'AM';
    const h12 = h % 12 || 12;
    return `${String(h12).padStart(2, '0')}:${m} ${period}`;
  };

  // Helper to resolve specific tenant ID by company name
  const getCompanyTenantId = (comp) => {
    const c = (comp || '').toLowerCase().trim();
    if (c.includes('supuja') || c.includes('tnt00001') || c === '0a37b8e8-1c28-4e19-8891-951fc3f8f8af') return '0a37b8e8-1c28-4e19-8891-951fc3f8f8af';
    if (c.includes('testing') || c.includes('tnt00003') || c === '922d3e72-6588-457f-a562-4f1bdbf10d98') return '922d3e72-6588-457f-a562-4f1bdbf10d98';
    return '00000000-0000-0000-0000-000000000001';
  };

  // Fetch branches for selected company
  useEffect(() => {
    (async () => {
      try {
        const res = await getTenantBranches(selectedShiftPolicyCompany);
        const branchList = Array.isArray(res) ? res : (res?.branches || []);
        setAvailablePolicyBranches(branchList);
      } catch (e) {
        console.warn('Failed to load branches for shift policy:', e);
      }
    })();
  }, [selectedShiftPolicyCompany]);

  // Fetch dynamic shift policy from backend (LocalDB + Delta Sync aware)
  const fetchTenantShiftPolicy = async (comp = selectedShiftPolicyCompany, branch = selectedShiftPolicyBranch, force = false) => {
    const cacheKey = `shift_policy|${comp || ''}|${branch || 'All Branches'}`;
    if (!force && !attDirtyKeysRef.current.has('shift_policy')) {
      const cached = await readScopedCacheEntry(cacheKey);
      if (cached?.data) {
        setTenantShiftPolicy(cached.data);
        return;
      }
    }
    if (!tenantShiftPolicy) setLoadingShiftPolicy(true);
    try {
      const targetTenantId = getCompanyTenantId(comp);
      const res = await getTenantAttendancePolicy(targetTenantId, comp, branch);
      if (res?.success && res.data) {
        setTenantShiftPolicy(res.data);
        attDirtyKeysRef.current.delete('shift_policy');
        persistScopedCache(cacheKey, res.data);
      }
    } catch (e) {
      console.warn('Failed to fetch tenant shift policy:', e);
    } finally {
      setLoadingShiftPolicy(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'shift_rules' || activeTab === 'geofencing') {
      fetchTenantShiftPolicy(selectedShiftPolicyCompany, selectedShiftPolicyBranch, false);
    } else if (activeTab === 'my_attendance') {
      fetchTenantShiftPolicy(initialCompany, 'All Branches', false);
    }
  }, [activeTab, selectedShiftPolicyCompany, selectedShiftPolicyBranch, initialCompany, attCacheScopeKey]);

  // Sync Geofence Settings with Loaded Policy
  useEffect(() => {
    if (tenantShiftPolicy) {
      setGeofenceSettings({
        enable_geofence: Boolean(tenantShiftPolicy.enable_geofence),
        require_gps: tenantShiftPolicy.require_gps || 'OFF',
        geofence_mode: tenantShiftPolicy.geofence_mode || 'STRICT_BLOCK',
        geofence_locations: Array.isArray(tenantShiftPolicy.geofence_locations) ? tenantShiftPolicy.geofence_locations : []
      });
    }
  }, [tenantShiftPolicy]);

  // Save Geofence Policy
  const handleSaveGeofencePolicy = async () => {
    setSavingGeofence(true);
    setGeofenceToast(null);
    try {
      const targetTenantId = getCompanyTenantId(selectedShiftPolicyCompany);
      const updatedPolicyData = {
        ...(tenantShiftPolicy || {}),
        company_name: selectedShiftPolicyCompany,
        branch_name: selectedShiftPolicyBranch,
        enable_geofence: Boolean(geofenceSettings.enable_geofence),
        require_gps: geofenceSettings.require_gps,
        geofence_mode: geofenceSettings.geofence_mode,
        geofence_locations: geofenceSettings.geofence_locations || []
      };

      const res = await saveTenantAttendancePolicy(
        targetTenantId,
        selectedShiftPolicyCompany,
        updatedPolicyData,
        userName || 'Admin',
        selectedShiftPolicyBranch
      );

      if (res?.success) {
        setGeofenceToast({ type: 'success', message: '🎉 Office Geofencing Policy & GPS Rules saved successfully!' });
        await fetchTenantShiftPolicy(selectedShiftPolicyCompany, selectedShiftPolicyBranch);
        setTimeout(() => setGeofenceToast(null), 3000);
      } else {
        setGeofenceToast({ type: 'error', message: res?.error || 'Failed to save geofence policy' });
      }
    } catch (err) {
      setGeofenceToast({ type: 'error', message: err.message });
    } finally {
      setSavingGeofence(false);
    }
  };

  // Test Device Live GPS
  const handleTestLiveGPS = async () => {
    setTestingGps(true);
    setLiveGpsResult(null);
    try {
      const loc = await getCurrentGPSLocation({ timeout: 5000, enableHighAccuracy: true });
      if (!loc.success) {
        setLiveGpsResult({ success: false, error: loc.error || 'Failed to capture GPS coordinates' });
      } else {
        const activeLocations = (geofenceSettings.geofence_locations || []).filter(l => l.is_active !== false && l.latitude && l.longitude);
        let nearestOffice = null;
        let minDistance = Infinity;
        for (const office of activeLocations) {
          const d = calculateDistanceMeters(loc.latitude, loc.longitude, Number(office.latitude), Number(office.longitude));
          if (d < minDistance) {
            minDistance = d;
            nearestOffice = office;
          }
        }
        setLiveGpsResult({
          success: true,
          latitude: loc.latitude,
          longitude: loc.longitude,
          accuracy: loc.accuracy,
          mapsUrl: loc.mapsUrl,
          nearestOffice,
          minDistance: minDistance === Infinity ? null : minDistance,
          isWithin: nearestOffice ? (minDistance <= Number(nearestOffice.radius_meters || 200)) : null
        });
      }
    } catch (err) {
      setLiveGpsResult({ success: false, error: err.message });
    } finally {
      setTestingGps(false);
    }
  };

  // Office Location Handlers
  const handleOpenAddLocation = () => {
    setEditingLocationIndex(null);
    const defaultBranch = selectedShiftPolicyBranch !== 'All Branches'
      ? selectedShiftPolicyBranch
      : (availablePolicyBranches[0] ? (typeof availablePolicyBranches[0] === 'string' ? availablePolicyBranches[0] : (availablePolicyBranches[0].name || availablePolicyBranches[0].branch_name)) : 'All Branches');

    setLocationForm({
      name: '',
      branch_name: defaultBranch || 'All Branches',
      latitude: '',
      longitude: '',
      radius_meters: 200,
      address: '',
      is_active: true
    });
    setShowLocationModal(true);
  };

  const handleEditLocation = (index) => {
    setEditingLocationIndex(index);
    const loc = geofenceSettings.geofence_locations[index];
    setLocationForm({
      name: loc.name || '',
      branch_name: loc.branch_name || (selectedShiftPolicyBranch !== 'All Branches' ? selectedShiftPolicyBranch : 'All Branches'),
      latitude: loc.latitude || '',
      longitude: loc.longitude || '',
      radius_meters: loc.radius_meters || 200,
      address: loc.address || '',
      is_active: loc.is_active !== false
    });
    setShowLocationModal(true);
  };

  const handleSaveLocationForm = (e) => {
    e.preventDefault();
    if (!locationForm.name.trim() || !locationForm.latitude || !locationForm.longitude) {
      alert('Please provide Campus Name, Latitude, and Longitude');
      return;
    }
    const cleanLocation = {
      id: editingLocationIndex !== null ? (geofenceSettings.geofence_locations[editingLocationIndex]?.id || `loc_${Date.now()}`) : `loc_${Date.now()}`,
      name: locationForm.name.trim(),
      branch_name: locationForm.branch_name || (selectedShiftPolicyBranch !== 'All Branches' ? selectedShiftPolicyBranch : 'All Branches'),
      latitude: Number(locationForm.latitude),
      longitude: Number(locationForm.longitude),
      radius_meters: Number(locationForm.radius_meters || 200),
      address: locationForm.address.trim(),
      is_active: Boolean(locationForm.is_active)
    };

    let updatedLocations = [...(geofenceSettings.geofence_locations || [])];
    if (editingLocationIndex !== null) {
      updatedLocations[editingLocationIndex] = cleanLocation;
    } else {
      updatedLocations.push(cleanLocation);
    }

    setGeofenceSettings({
      ...geofenceSettings,
      geofence_locations: updatedLocations
    });
    setShowLocationModal(false);
  };

  const handleRemoveLocation = (index) => {
    if (!confirm('Are you sure you want to remove this office geofence location?')) return;
    const updated = (geofenceSettings.geofence_locations || []).filter((_, i) => i !== index);
    setGeofenceSettings({
      ...geofenceSettings,
      geofence_locations: updated
    });
  };

  const handleFetchCurrentCoordsForForm = async () => {
    try {
      const loc = await getCurrentGPSLocation({ timeout: 5000, enableHighAccuracy: true });
      if (loc.success) {
        setLocationForm(prev => ({
          ...prev,
          latitude: loc.latitude,
          longitude: loc.longitude
        }));
      } else {
        alert(loc.error || 'Failed to get current GPS location');
      }
    } catch (err) {
      alert(err.message);
    }
  };

  // Active shifts list
  const activeShiftsList = useMemo(() => {
    if (tenantShiftPolicy?.shifts && Array.isArray(tenantShiftPolicy.shifts) && tenantShiftPolicy.shifts.length > 0) {
      return tenantShiftPolicy.shifts;
    }
    return [{
      id: 'default_shift',
      shift_code: 'GEN',
      shift_name: tenantShiftPolicy?.shift_name || 'Regular Shift',
      is_default: true,
      start_time: tenantShiftPolicy?.start_time || '09:00',
      end_time: tenantShiftPolicy?.end_time || '18:30',
      grace_minutes: tenantShiftPolicy?.grace_minutes ?? 5,
      short_leave_1_name: tenantShiftPolicy?.short_leave_1_name || '20-Minute Short Leave',
      short_leave_1_minutes: tenantShiftPolicy?.short_leave_1_minutes ?? 20,
      short_leave_1_quota: tenantShiftPolicy?.short_leave_1_quota ?? 2,
      short_leave_2_name: tenantShiftPolicy?.short_leave_2_name || '2-Hour Short Leave',
      short_leave_2_minutes: tenantShiftPolicy?.short_leave_2_minutes ?? 120,
      short_leave_2_quota: tenantShiftPolicy?.short_leave_2_quota ?? 2,
      min_half_day_minutes: tenantShiftPolicy?.min_half_day_minutes ?? 270,
      min_full_day_minutes: tenantShiftPolicy?.min_full_day_minutes ?? 450
    }];
  }, [tenantShiftPolicy]);

  const currentShift = activeShiftsList[activeShiftIndex] || activeShiftsList[0] || {};


  // Open Shift Config Modal
  const handleOpenShiftConfig = (indexToFocus = null) => {
    if (typeof indexToFocus === 'number' && indexToFocus >= 0) {
      setActiveShiftIndex(indexToFocus);
    }
    setShiftConfigForm({
      company_name: selectedShiftPolicyCompany,
      branch_name: selectedShiftPolicyBranch,
      shifts: JSON.parse(JSON.stringify(activeShiftsList))
    });
    setShowShiftConfigModal(true);
  };

  // Save Shift Policy
  const handleSaveShiftConfig = async (e) => {
    e.preventDefault();
    setSavingShiftConfig(true);
    setShiftConfigToast(null);
    try {
      const targetTenantId = getCompanyTenantId(selectedShiftPolicyCompany);
      const res = await saveTenantAttendancePolicy(
        targetTenantId,
        selectedShiftPolicyCompany,
        shiftConfigForm,
        userName || 'Admin',
        selectedShiftPolicyBranch
      );
      if (res?.success) {
        setShiftConfigToast({ type: 'success', message: '🎉 Shift Policy & Timings saved successfully!' });
        await fetchTenantShiftPolicy(selectedShiftPolicyCompany, selectedShiftPolicyBranch);
        setTimeout(() => setShowShiftConfigModal(false), 900);
      } else {
        setShiftConfigToast({ type: 'error', message: res?.error || 'Failed to save shift policy' });
      }
    } catch (err) {
      setShiftConfigToast({ type: 'error', message: err.message });
    } finally {
      setSavingShiftConfig(false);
    }
  };

  useEffect(() => {
    if (initialSubTab && visibleTabs.some(t => t.id === initialSubTab)) {
      if (activeTab !== initialSubTab) {
        setActiveTab(initialSubTab);
      }
    } else if (visibleTabs.length > 0 && !visibleTabs.some(t => t.id === activeTab)) {
      const fallback = visibleTabs[0]?.id || 'my_attendance';
      setActiveTab(fallback);
      if (onSubTabChange) onSubTabChange(fallback);
    }
  }, [initialSubTab, visibleTabs, activeTab, onSubTabChange]);

  // Opt-in notification deep-link filter listener
  useEffect(() => {
    return subscribeModuleDeepLink('attendance', (payload) => {
      if (!payload) return;
      const requested = String(payload.tab || '').toLowerCase();
      let mappedTab = requested;
      if (requested === 'approvals') mappedTab = 'hod_approvals';
      else if (requested === 'leaves') mappedTab = 'my_leaves';

      const targetTab = visibleTabs.some((t) => t.id === mappedTab)
        ? mappedTab
        : (visibleTabs.some((t) => t.id === 'my_attendance') ? 'my_attendance' : (visibleTabs[0]?.id || 'my_attendance'));

      setActiveTab(targetTab);
      if (onSubTabChange && targetTab !== initialSubTab) {
        onSubTabChange(targetTab);
      }

      const f = String(payload.filter || '').toLowerCase();
      if (targetTab === 'hod_approvals') {
        if (f === 'leave' || f === 'leaves') {
          setHodApprovalSubTab('leaves');
          setHodLeaveFilter('PENDING');
          if (payload.q) setHodLeaveSearch(String(payload.q));
        } else if (f === 'regularization' || f === 'missing_punch') {
          setHodApprovalSubTab('regularization');
          setHodStatusFilter('PENDING');
          if (payload.q) setHodSearchQuery(String(payload.q));
        } else if (payload.q) {
          setHodLeaveSearch(String(payload.q));
          setHodSearchQuery(String(payload.q));
        }
      }
    });
  }, [visibleTabs, initialSubTab, onSubTabChange]);

  const handleTabSelect = (tab) => {
    if (!visibleTabs.some(t => t.id === tab)) return;
    setActiveTab(tab);
    if (typeof window !== 'undefined') {
      try {
        const url = new URL(window.location.href);
        url.searchParams.set('tab', tab);
        if (tab !== 'team_report') {
          url.searchParams.delete('view');
        }
        window.history.replaceState(null, '', url.pathname + url.search);
      } catch (_) {}
    }
    if (onSubTabChange) onSubTabChange(tab);
  };

  // Team Attendance Table Column Resizing
  const {
    colWidths: teamColWidths,
    resizingCol: teamResizingCol,
    handleResizeStart: handleTeamResizeStart,
    resetColWidth: resetTeamColWidth,
    getTotalTableWidth: getTeamTotalWidth
  } = useTableColumnResize(
    'attendance_team_master_col_widths',
    ATTENDANCE_TEAM_DEFAULT_COL_WIDTHS,
    ATTENDANCE_TEAM_MIN_COL_WIDTHS
  );

  // Office Geofence Locations Table Column Resizing
  const {
    colWidths: geofenceColWidths,
    resizingCol: geofenceResizingCol,
    handleResizeStart: handleGeofenceResizeStart,
    resetColWidth: resetGeofenceColWidth,
    getTotalTableWidth: getGeofenceTotalWidth
  } = useTableColumnResize(
    'attendance_geofence_col_widths',
    ATTENDANCE_GEOFENCE_DEFAULT_COL_WIDTHS,
    ATTENDANCE_GEOFENCE_MIN_COL_WIDTHS
  );

  // Configured Shifts Master Table Column Resizing
  const {
    colWidths: shiftColWidths,
    resizingCol: shiftResizingCol,
    handleResizeStart: handleShiftResizeStart,
    resetColWidth: resetShiftColWidth,
    getTotalTableWidth: getShiftTotalWidth
  } = useTableColumnResize(
    'attendance_configured_shifts_col_widths',
    ATTENDANCE_SHIFTS_DEFAULT_COL_WIDTHS,
    ATTENDANCE_SHIFTS_MIN_COL_WIDTHS
  );

  // Configured Company Leave Policies Master Table Column Resizing
  const {
    colWidths: leaveColWidths,
    resizingCol: leaveResizingCol,
    handleResizeStart: handleLeaveResizeStart,
    resetColWidth: resetLeaveColWidth,
    getTotalTableWidth: getLeaveTotalWidth
  } = useTableColumnResize(
    'attendance_leave_policies_master_col_widths',
    ATTENDANCE_LEAVE_POLICIES_DEFAULT_COL_WIDTHS,
    ATTENDANCE_LEAVE_POLICIES_MIN_COL_WIDTHS
  );

  // Table vs Tiles responsive view preferences for attendance screens
  const [monthlyViewMode, setMonthlyViewMode] = useTableViewPreference('Attendance/AttendanceModule-1');
  const [regularizationViewMode, setRegularizationViewMode] = useTableViewPreference('Attendance/AttendanceModule-2');
  const [myLeaveViewMode, setMyLeaveViewMode] = useTableViewPreference('my_leave_applications_table');
  const [hodViewMode, setHodViewMode] = useTableViewPreference('Attendance/AttendanceModule-3');
  const [hodLeaveViewMode, setHodLeaveViewMode] = useTableViewPreference('hod_leave_applications_table');
  const [teamViewMode, setTeamViewMode] = useTableViewPreference('Attendance/AttendanceModule-4');
  const [shiftViewMode, setShiftViewMode] = useTableViewPreference('Attendance/AttendanceModule-ShiftsMaster');
  const [leavePolicyViewMode, setLeavePolicyViewMode] = useTableViewPreference('Attendance/AttendanceModule-LeavePoliciesMaster');
  const [geofenceViewMode, setGeofenceViewMode] = useTableViewPreference('Attendance/AttendanceModule-GeofenceMaster');

  // Cache only confirmed cloud punches or committed offline punches.
  const attendanceDate = getTodayDateString();
  const normalizedAttendanceEmail = userEmail.trim().toLowerCase();
  const attendanceScope = `${effectiveTenantId}_${normalizedAttendanceEmail}_${attendanceDate}`;
  const attendanceScopeRef = useRef(attendanceScope);
  const todayRecordRef = useRef(null);
  const todayLoadRef = useRef(0);
  const punchInFlightRef = useRef(false);
  // Restore cached today record synchronously on mount for instant 0ms rendering
  const [todayRecord, setTodayRecord] = useState(() => {
    if (typeof window === 'undefined') return null;
    try {
      const cached = localStorage.getItem(`att_today_record_${attendanceScope}`)
        || localStorage.getItem(`att_today_record_${userEmail}`);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed?.attendance_date === attendanceDate
          && (parsed.email || '').trim().toLowerCase() === normalizedAttendanceEmail
          && parsed.tenant_id === effectiveTenantId) {
          todayRecordRef.current = parsed;
          return parsed;
        }
      }
    } catch {}
    return null;
  });
  const [loadingToday, setLoadingToday] = useState(() => !todayRecordRef.current);
  const [punchingIn, setPunchingIn] = useState(false);
  const [punchingOut, setPunchingOut] = useState(false);
  const [punchMessage, setPunchMessage] = useState(null);
  const [punchError, setPunchError] = useState(null);

  // Punch Confirm Modal state (prevents accidental punch)
  const [punchConfirm, setPunchConfirm] = useState(null); // null | 'IN' | 'OUT'
  const [showLiveTrackingPermissionModal, setShowLiveTrackingPermissionModal] = useState(false);

  const checkFieldTrackerBackgroundPermission = useCallback(async () => {
    try {
      if (typeof window === 'undefined') return { native: false, hasBg: false };
      const plugin = window.Capacitor?.Plugins?.FieldTracker;
      if (!plugin) return { native: false, hasBg: false };
      const statusFn = plugin.getStatus || plugin.getDiagnostics;
      if (typeof statusFn !== 'function') return { native: true, hasBg: false };
      const res = await statusFn.call(plugin);
      const hasBg = res?.hasBackgroundLocation === true || res?.locationMode === 'all_the_time';
      return { native: true, hasBg, locationMode: res?.locationMode || 'unknown', details: res };
    } catch (e) {
      return { native: false, hasBg: false, error: e };
    }
  }, []);

  const handleOpenLocationSettings = useCallback(async () => {
    try {
      const plugin = typeof window !== 'undefined' ? window.Capacitor?.Plugins?.FieldTracker : null;
      if (plugin && typeof plugin.openAppSettings === 'function') {
        await plugin.openAppSettings();
        return;
      }
      if (plugin && typeof plugin.openLocationSettings === 'function') {
        await plugin.openLocationSettings();
        return;
      }
    } catch {}
    alert('Phone Settings ➔ Apps ➔ SPC Workspace ➔ Permissions ➔ Location me jakar "Allow all the time" select karein.');
  }, []);

  // Helper to update todayRecord state + persist to localStorage
  const updateTodayRecord = useCallback((record, scope = attendanceScope) => {
    if (typeof window !== 'undefined' && userEmail) {
      try {
        localStorage.setItem(`att_today_record_${scope}`, JSON.stringify(record));
      } catch {}
    }
    if (scope !== attendanceScopeRef.current) return;
    todayRecordRef.current = record;
    setTodayRecord(record);
  }, [attendanceScope, userEmail]);

  // Active Selected Shift for Daily Punch Station (Tab 1)
  const [selectedPunchShiftIndex, setSelectedPunchShiftIndex] = useState(0);

  const activePunchShift = useMemo(() => {
    if (todayRecord?.shift_name) {
      const match = activeShiftsList.find(s => s.shift_name === todayRecord.shift_name);
      if (match) return match;
    }
    if (activeShiftsList[selectedPunchShiftIndex]) {
      return activeShiftsList[selectedPunchShiftIndex];
    }
    const def = activeShiftsList.find(s => s.is_default);
    return def || activeShiftsList[0] || {};
  }, [todayRecord?.shift_name, activeShiftsList, selectedPunchShiftIndex]);

  const punchShiftGraceInfo = useMemo(() => {
    const s = activePunchShift || {};
    const startStr = s.start_time || '09:00';
    const endStr = s.end_time || '18:30';
    const graceMins = Number(s.grace_minutes ?? 5);

    const parts = startStr.split(':').map(Number);
    const startTotalMins = (parts[0] || 9) * 60 + (parts[1] || 0);
    const graceEndTotalMins = startTotalMins + graceMins;
    const gH = Math.floor(graceEndTotalMins / 60) % 24;
    const gM = graceEndTotalMins % 60;
    const graceEndFormatted = `${String(gH).padStart(2, '0')}:${String(gM).padStart(2, '0')}:59`;

    return {
      startTime12: formatTime12h(startStr),
      endTime12: formatTime12h(endStr),
      graceMins,
      graceRange: `${graceMins}m Grace (${startStr} - ${graceEndFormatted})`,
      sl1Name: s.short_leave_1_name || '20-Minute Short Leave',
      sl1Mins: Number(s.short_leave_1_minutes ?? 20),
      sl1Quota: Number(s.short_leave_1_quota ?? 2),
      sl2Name: s.short_leave_2_name || '2-Hour Short Leave',
      sl2Mins: Number(s.short_leave_2_minutes ?? 120),
      sl2Quota: Number(s.short_leave_2_quota ?? 2),
      minAbsentHours: formatMinutesToHours(s.min_half_day_minutes ?? 270),
      totalSlQuota: Number(tenantShiftPolicy?.short_leave_total_monthly ?? 4)
    };
  }, [activePunchShift, tenantShiftPolicy]);


  // Restore the same employee/workspace/IST day's record after refresh or login.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    attendanceScopeRef.current = attendanceScope;
    let active = true;
    let restored = null;
    try {
      const cached = localStorage.getItem(`att_today_record_${attendanceScope}`)
        || localStorage.getItem(`att_today_record_${userEmail}`);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed?.attendance_date === attendanceDate
          && (parsed.email || '').trim().toLowerCase() === normalizedAttendanceEmail
          && parsed.tenant_id === effectiveTenantId) {
          restored = parsed;
        }
      }
    } catch {}
    queueMicrotask(() => {
      if (!active) return;
      updateTodayRecord(restored);
      setPunchConfirm(null);
      setPunchingIn(false);
      setPunchingOut(false);
      setPunchError(null);
      setPunchMessage(null);
    });
    return () => { active = false; };
  }, [attendanceScope, attendanceDate, normalizedAttendanceEmail, effectiveTenantId, userEmail, updateTodayRecord]);

  const [currentTime, setCurrentTime] = useState(new Date());
  const [liveDuration, setLiveDuration] = useState('0m');
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [playingVoice, setPlayingVoice] = useState(false);
  const audioPlayerRef = useRef(null);
  const gpsCacheRef = useRef({ location: null, timestamp: 0, isFallback: false });
  const gpsPreWarmPromiseRef = useRef(null);

  const checkGeolocationDeniedFast = async () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
        const status = await navigator.permissions.query({ name: 'geolocation' });
        return status?.state === 'denied';
      }
    } catch {}
    return false;
  };

  // Pre-warm GPS location in background (deduplicated Promise) so confirm click has 0ms access
  const preWarmGPSLocation = useCallback(() => {
    if (typeof window === 'undefined' || !navigator?.geolocation) return Promise.resolve(null);
    const policy = moduleAccess?.tracking_policy || 'PUNCH_ONLY';
    if (policy === 'ATTENDANCE_ONLY') return Promise.resolve({ success: true, location: 'Office Web Terminal' });
    const now = Date.now();
    if (gpsCacheRef.current.location && !gpsCacheRef.current.isFallback && (now - gpsCacheRef.current.timestamp) < 120000) {
      return Promise.resolve({ success: true, location: gpsCacheRef.current.location });
    }
    if (gpsPreWarmPromiseRef.current) {
      return gpsPreWarmPromiseRef.current;
    }

    const promise = (async () => {
      try {
        if (await checkGeolocationDeniedFast()) {
          gpsCacheRef.current = { location: null, timestamp: 0, isFallback: false };
          return { success: false, isPermissionDenied: true, errorCode: 1 };
        }
        const gps = await getCurrentGPSLocation({ timeout: 1500, enableHighAccuracy: false, maximumAge: 300000 });
        if (gps && gps.success) {
          const locStr = `GPS (${gps.latitude.toFixed(4)}, ${gps.longitude.toFixed(4)})`;
          gpsCacheRef.current = { location: locStr, timestamp: Date.now(), isFallback: false };
          return { ...gps, location: locStr };
        }
        if (gps?.isPermissionDenied || gps?.errorCode === 1) {
          gpsCacheRef.current = { location: null, timestamp: 0, isFallback: false };
          return gps;
        }
        if (policy !== 'LIVE_TRACKING') {
          gpsCacheRef.current = { location: 'Office/Plant Punch (Indoor GPS)', timestamp: Date.now(), isFallback: true };
        }
        return gps;
      } catch {
        return null;
      } finally {
        gpsPreWarmPromiseRef.current = null;
      }
    })();

    gpsPreWarmPromiseRef.current = promise;
    return promise;
  }, [moduleAccess?.tracking_policy]);

  // Pre-warm GPS location when viewing Daily Punch Station
  useEffect(() => {
    if (activeTab === 'my_attendance') {
      preWarmGPSLocation();
    }
  }, [activeTab, preWarmGPSLocation]);

  // Preload speech synthesis voices on mount for instant 0ms trigger
  useEffect(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
      window.speechSynthesis.onvoiceschanged = () => {
        window.speechSynthesis.getVoices();
      };
    }
  }, []);

  // Instant Web Audio Chime (0.005s synthesized pleasant tone)
  const playInstantChime = (type = 'in') => {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);

      if (type === 'in') {
        osc.frequency.setValueAtTime(587.33, ctx.currentTime); // D5
        osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.12); // A5
      } else {
        osc.frequency.setValueAtTime(880, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(587.33, ctx.currentTime + 0.12);
      }

      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
      osc.start();
      osc.stop(ctx.currentTime + 0.22);
    } catch {}
  };

  // Fast, Non-blocking Biometric Human Female Voice Announcement (Native Web Speech API - 0% Server Load)
  const speakHumanFemaleAnnouncement = (text, customVoiceMessage) => {
    if (!voiceEnabled || typeof window === 'undefined') return;

    const speechMessage = customVoiceMessage || text;
    if (!speechMessage) return;

    setPlayingVoice(true);

    try {
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(speechMessage);
        utterance.rate = 1.05; // Crisp, biometric cadence
        utterance.pitch = 1.05; // Pleasant natural female pitch
        utterance.lang = 'en-US';

        utterance.onend = () => setPlayingVoice(false);
        utterance.onerror = () => setPlayingVoice(false);

        const voices = window.speechSynthesis.getVoices() || [];
        const femaleVoice = voices.find(v => 
          (v.lang.startsWith('en') || v.lang.includes('IN')) && 
          (v.name.toLowerCase().includes('natural') || v.name.toLowerCase().includes('online') || v.name.toLowerCase().includes('zira') || v.name.toLowerCase().includes('samantha') || v.name.toLowerCase().includes('victoria') || v.name.toLowerCase().includes('female') || v.name.toLowerCase().includes('aria'))
        ) || voices.find(v => 
          v.lang.includes('en-IN') || v.lang.includes('en_IN')
        ) || voices.find(v => 
          v.lang.startsWith('en')
        ) || voices[0];

        if (femaleVoice) {
          utterance.voice = femaleVoice;
        }

        window.speechSynthesis.speak(utterance);
      } else {
        setPlayingVoice(false);
      }
    } catch (err) {
      setPlayingVoice(false);
      console.warn('Voice announcement error:', err);
    }
  };

  // Monthly Attendance History & Short Leave Usage
  const [historyYear, setHistoryYear] = useState(new Date().getFullYear());
  const [historyMonth, setHistoryMonth] = useState(new Date().getMonth() + 1);
  const [historyRecords, setHistoryRecords] = useState([]);
  const [historySummary, setHistorySummary] = useState({});
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [shortLeaveUsage, setShortLeaveUsage] = useState({
    used_20_min: 0,
    remaining_20_min: 2,
    used_2_hr: 0,
    remaining_2_hr: 2,
    total_used: 0,
    total_remaining: 4
  });

  // Regularization Applications (User's own requests)
  const [myRequests, setMyRequests] = useState([]);
  const [loadingMyRequests, setLoadingMyRequests] = useState(false);

  // Apply Regularization Modal / Form State
  const [showApplyModal, setShowApplyModal] = useState(false);
  const [applying, setApplying] = useState(false);
  const [applyForm, setApplyForm] = useState({
    attendanceDate: getTodayDateString(),
    requestType: 'BOTH', // 'MISSED_IN' | 'MISSED_OUT' | 'BOTH'
    requestedInTime: '09:30',
    requestedOutTime: '18:30',
    reasonType: 'Forgot to Punch In / Out',
    reasonDetails: '',
    assignedHodEmail: '',
    assignedHodName: ''
  });
  const [applyError, setApplyError] = useState(null);
  const [applySuccess, setApplySuccess] = useState(null);

  // Leave Management State
  const [leaveBalance, setLeaveBalance] = useState(null);
  const [loadingLeaveBalance, setLoadingLeaveBalance] = useState(false);
  const [showApplyLeaveModal, setShowApplyLeaveModal] = useState(false);
  const [leaveForm, setLeaveForm] = useState({
    leave_type: 'CL',
    from_date: getTodayDateString(),
    to_date: getTodayDateString(),
    reason: '',
    half_day_session: 'FIRST_HALF'
  });
  const [applyingLeave, setApplyingLeave] = useState(false);
  const [leaveToast, setLeaveToast] = useState(null);
  const leaveHistoryScope = `${effectiveTenantId}_${userEmail.trim().toLowerCase()}`;
  const [myLeaveState, setMyLeaveState] = useState({ scope: '', records: [], loading: true, error: null });
  const myLeaves = myLeaveState.scope === leaveHistoryScope ? myLeaveState.records : [];
  const myLeaveLoadRef = useRef(0);
  const leaveApplyingRef = useRef(false);
  const leaveDecisionRef = useRef(false);
  const [hodLeaveRequests, setHodLeaveRequests] = useState([]);
  const [loadingHodLeaves, setLoadingHodLeaves] = useState(false);
  const [hodLeavesError, setHodLeavesError] = useState(null);
  const [hodApprovalSubTab, setHodApprovalSubTab] = useState('regularization'); // 'regularization' | 'leaves'
  const [hodLeaveFilter, setHodLeaveFilter] = useState('PENDING'); // 'PENDING' | 'APPROVED' | 'REJECTED' | 'ALL'
  const [hodLeaveSearch, setHodLeaveSearch] = useState('');
  const [leaveActionModal, setLeaveActionModal] = useState(null); // { type: 'APPROVE' | 'REJECT', request: null, remarks: '' }
  const [processingLeaveAction, setProcessingLeaveAction] = useState(false);

  // Leave Adjustment in Monthly Payroll Report (User Requested!)
  const [adjustLeavesInReport, setAdjustLeavesInReport] = useState(true);
  const [showLeaveAdjustPromptModal, setShowLeaveAdjustPromptModal] = useState(false);

  // CPL (Compensatory Off) Grant Modal State
  const [cplGrantModal, setCplGrantModal] = useState({
    show: false,
    email: '',
    empName: '',
    days: 1.0,
    reason: '',
    workDate: getTodayDateString(),
    validityDays: 60
  });
  const [processingCplGrant, setProcessingCplGrant] = useState(false);

  // Leave Report & Ledger State
  const [teamLeaveReportData, setTeamLeaveReportData] = useState(null);
  const [loadingLeaveReport, setLoadingLeaveReport] = useState(false);
  const [leaveReportError, setLeaveReportError] = useState(null);
  const [leaveReportDept, setLeaveReportDept] = useState('All');
  const [leaveReportSearch, setLeaveReportSearch] = useState('');

  // Shift & Leave Policy Tabs State (Tab 6)
  const [policySubTab, setPolicySubTab] = useState('shift_policy'); // 'shift_policy' | 'leave_policy'
  const [leavePolicyForm, setLeavePolicyForm] = useState({
    cl_quota_annual: 8,
    sl_quota_annual: 6,
    el_quota_annual: 15,
    el_lockin_months: 12,
    el_validity_years: 3,
    el_encashable: true,
    enable_min_weekly_days_for_sunday: false,
    min_weekly_working_days: 3,
    enable_sandwich_rule: true,
    sandwich_mode: 'UNAPPROVED_ONLY',
    cpl_enabled: true,
    cpl_validity_days: 60,
    cpl_auto_sunday: true,
    cpl_min_hours_full: 8.0,
    cpl_min_hours_half: 4.5
  });
  const [savingLeavePolicy, setSavingLeavePolicy] = useState(false);
  const [selectedLeaveCompany, setSelectedLeaveCompany] = useState(initialCompany);
  const [selectedLeaveBranch, setSelectedLeaveBranch] = useState('All Branches');
  const [availableLeaveBranches, setAvailableLeaveBranches] = useState([]);
  const [loadingCompanyLeavePolicy, setLoadingCompanyLeavePolicy] = useState(false);
  const [allTenantLeavePolicies, setAllTenantLeavePolicies] = useState([]);
  const [loadingAllLeavePolicies, setLoadingAllLeavePolicies] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const res = await getTenantBranches(selectedLeaveCompany);
        const branchList = Array.isArray(res) ? res : (res?.branches || []);
        setAvailableLeaveBranches(branchList);
      } catch (e) {
        console.warn('Failed to load branches for leave policy:', e);
      }
    })();
  }, [selectedLeaveCompany]);

  useEffect(() => {
    if (!isMasterAdmin) {
      if (selectedShiftPolicyCompany !== resolvedWorkspaceCompany) {
        setSelectedShiftPolicyCompany(resolvedWorkspaceCompany);
      }
      if (selectedLeaveCompany !== resolvedWorkspaceCompany) {
        setSelectedLeaveCompany(resolvedWorkspaceCompany);
      }
    }
  }, [isMasterAdmin, resolvedWorkspaceCompany, selectedShiftPolicyCompany, selectedLeaveCompany]);

  // Fetch Leave Balance for Current Employee
  const fetchLeaveBalance = async (silent = false, force = false) => {
    if (!userEmail) return;
    if (!force && !attDirtyKeysRef.current.has('leave_balance')) {
      const cached = await readScopedCacheEntry('leave_balance');
      if (cached?.data) {
        setLeaveBalance(cached.data);
        return;
      }
    }
    if (!silent && !leaveBalance) setLoadingLeaveBalance(true);
    try {
      const res = await getEmployeeLeaveBalance({ email: userEmail, tenantId: effectiveTenantId, userCompany });
      if (res?.success && res.data) {
        setLeaveBalance(res.data);
        attDirtyKeysRef.current.delete('leave_balance');
        persistScopedCache('leave_balance', res.data);
      }
    } catch (e) {
      console.warn('Failed to fetch leave balance:', e);
    } finally {
      if (!silent) setLoadingLeaveBalance(false);
    }
  };

  // Fetch Employee's own leaves
  const fetchMyLeaves = useCallback(async (silent = false, force = false) => {
    if (!userEmail) return;
    const scope = attendanceScope;
    if (scope !== attendanceScopeRef.current) return;
    if (!force && !attDirtyKeysRef.current.has('my_leaves')) {
      const cached = await readScopedCacheEntry('my_leaves');
      if (cached?.data && Array.isArray(cached.data)) {
        setMyLeaveState({ scope: leaveHistoryScope, records: cached.data, loading: false, error: null });
        return;
      }
    }
    const requestId = ++myLeaveLoadRef.current;
    setMyLeaveState(previous => ({
      scope: leaveHistoryScope,
      records: previous.scope === leaveHistoryScope ? previous.records : [],
      loading: !silent && !(previous.scope === leaveHistoryScope && previous.records.length > 0),
      error: null
    }));
    try {
      const res = await getMyLeaveRequests({ email: userEmail, tenantId: effectiveTenantId, userCompany });
      if (scope !== attendanceScopeRef.current || requestId !== myLeaveLoadRef.current) return;
      const nextRecords = res?.success && Array.isArray(res.data) ? res.data : null;
      if (nextRecords) {
        attDirtyKeysRef.current.delete('my_leaves');
        persistScopedCache('my_leaves', nextRecords);
      }
      setMyLeaveState(previous => ({
        scope: leaveHistoryScope,
        records: nextRecords ?? (previous.scope === leaveHistoryScope ? previous.records : []),
        loading: false,
        error: res?.warning || (!res?.success ? res?.error || 'Leave history is unavailable. Please retry.' : null)
      }));
    } catch (error) {
      if (scope === attendanceScopeRef.current && requestId === myLeaveLoadRef.current) setMyLeaveState(previous => ({ ...previous, loading: false, error: 'Leave history is unavailable. Please retry.' }));
    }
  }, [userEmail, effectiveTenantId, userCompany, attendanceScope, leaveHistoryScope, readScopedCacheEntry, persistScopedCache]);

  // Fetch Pending Leaves for HOD
  const fetchHodLeaves = async (silent = false, force = false) => {
    if (!isHodOrManager) return;
    const scope = attendanceScope;
    if (!force && !attDirtyKeysRef.current.has('hod_leaves')) {
      const cached = await readScopedCacheEntry('hod_leaves');
      if (cached?.data && Array.isArray(cached.data)) {
        setHodLeaveRequests(cached.data);
        setLoadingHodLeaves(false);
        return;
      }
    }
    if (!silent && hodLeaveRequests.length === 0) setLoadingHodLeaves(true);
    setHodLeavesError(null);
    try {
      const res = await getHodPendingLeaveRequests({ tenantId: effectiveTenantId, userCompany, branchScope: activeBranchScope });
      if (scope !== attendanceScopeRef.current) return;
      if (res?.success && res.data) {
        setHodLeaveRequests(res.data);
        attDirtyKeysRef.current.delete('hod_leaves');
        persistScopedCache('hod_leaves', res.data);
      }
      setHodLeavesError(res?.warning || (!res?.success ? res?.error || 'Leave approvals are unavailable.' : null));
    } catch (e) {
      console.warn('Failed to fetch HOD leaves:', e);
      if (scope === attendanceScopeRef.current) setHodLeavesError('Leave approvals are unavailable. Please retry.');
    } finally {
      if (scope === attendanceScopeRef.current) setLoadingHodLeaves(false);
    }
  };

  // Fetch Comprehensive Team Leave Report
  const fetchTeamLeaveReport = async (force = false) => {
    if (!isHodOrManager) return;
    const cacheKey = `team_leave_report|${matrixYear}|${leaveReportDept}`;
    if (!force && !attDirtyKeysRef.current.has('team_leave_report')) {
      const cached = await readScopedCacheEntry(cacheKey);
      if (cached?.data) {
        setTeamLeaveReportData(cached.data);
        setLoadingLeaveReport(false);
        return;
      }
    }
    if (!teamLeaveReportData) setLoadingLeaveReport(true);
    setLeaveReportError(null);
    try {
      const res = await getTeamLeaveReport({
        tenantId: effectiveTenantId,
        userCompany,
        department: leaveReportDept,
        year: matrixYear,
        branchScope: activeBranchScope
      });
      if (res?.success && res.data) {
        setTeamLeaveReportData(res.data);
        attDirtyKeysRef.current.delete('team_leave_report');
        persistScopedCache(cacheKey, res.data);
      }
      setLeaveReportError(res?.warning || (!res?.success ? res?.error || 'Leave report is unavailable.' : null));
    } catch (e) {
      console.warn('Failed to fetch team leave report:', e);
      setLeaveReportError('Leave report is unavailable. Please retry.');
    } finally {
      setLoadingLeaveReport(false);
    }
  };

  // Fetch All Tenant Leave Policies (for Directory Table below Form)
  const fetchAllTenantLeavePolicies = async () => {
    setLoadingAllLeavePolicies(true);
    try {
      const res = await getAllTenantLeavePolicies();
      if (res?.success && Array.isArray(res.data)) {
        setAllTenantLeavePolicies(res.data);
      }
    } catch (e) {
      console.warn('Failed to fetch all tenant leave policies:', e);
    } finally {
      setLoadingAllLeavePolicies(false);
    }
  };

  // leavePolicyForm is now exclusively driven by selected company policy (fetchLeavePolicyForCompany)

  // Fetch leave policy for selected company & branch (Multi-Tenant Master Admin)
  const fetchLeavePolicyForCompany = async (comp = selectedLeaveCompany, branch = selectedLeaveBranch) => {
    setLoadingCompanyLeavePolicy(true);
    try {
      const targetTenantId = getCompanyTenantId(comp);
      const res = await getTenantAttendancePolicy(targetTenantId, comp, branch);
      if (res?.success && res.data?.leave_policy) {
        const lp = res.data.leave_policy;
        const cp = lp.cpl_policy || {};
        setLeavePolicyForm({
          cl_quota_annual: lp.cl_quota_annual ?? 8,
          sl_quota_annual: lp.sl_quota_annual ?? 6,
          el_quota_annual: lp.el_quota_annual ?? 15,
          el_lockin_months: lp.el_lockin_months ?? 12,
          el_validity_years: lp.el_validity_years ?? 3,
          el_encashable: lp.el_encashable !== false,
          enable_min_weekly_days_for_sunday: Boolean(lp.enable_min_weekly_days_for_sunday),
          min_weekly_working_days: lp.min_weekly_working_days ?? 3,
          enable_sandwich_rule: lp.enable_sandwich_rule !== false,
          sandwich_mode: lp.sandwich_mode || 'UNAPPROVED_ONLY',
          cpl_enabled: cp.enabled !== false,
          cpl_validity_days: cp.validity_days ?? 60,
          cpl_auto_sunday: cp.auto_credit_on_sunday_work !== false,
          cpl_min_hours_full: cp.min_work_hours_full_cpl ?? 8.0,
          cpl_min_hours_half: cp.min_work_hours_half_cpl ?? 4.5
        });
      }
    } catch (e) {
      console.warn('Failed to fetch company leave policy:', e);
    } finally {
      setLoadingCompanyLeavePolicy(false);
    }
  };

  // Fetch tenant leave policy when activeTab is 'leave_policy' or selectedLeaveCompany/selectedLeaveBranch changes
  useEffect(() => {
    if (activeTab === 'leave_policy') {
      fetchLeavePolicyForCompany(selectedLeaveCompany, selectedLeaveBranch);
    }
  }, [activeTab, selectedLeaveCompany, selectedLeaveBranch]);

  // Handle Save Leave Policy (Admin/HOD)
  const handleSaveLeavePolicy = async (e) => {
    e.preventDefault();
    setSavingLeavePolicy(true);
    try {
      const payload = {
        cl_quota_annual: Number(leavePolicyForm.cl_quota_annual),
        sl_quota_annual: Number(leavePolicyForm.sl_quota_annual),
        el_quota_annual: Number(leavePolicyForm.el_quota_annual),
        el_lockin_months: Number(leavePolicyForm.el_lockin_months),
        el_validity_years: Number(leavePolicyForm.el_validity_years),
        el_encashable: Boolean(leavePolicyForm.el_encashable),
        enable_min_weekly_days_for_sunday: Boolean(leavePolicyForm.enable_min_weekly_days_for_sunday),
        min_weekly_working_days: Number(leavePolicyForm.min_weekly_working_days),
        enable_sandwich_rule: Boolean(leavePolicyForm.enable_sandwich_rule),
        sandwich_mode: leavePolicyForm.sandwich_mode,
        cpl_policy: {
          enabled: Boolean(leavePolicyForm.cpl_enabled),
          validity_days: Number(leavePolicyForm.cpl_validity_days),
          min_work_hours_full_cpl: Number(leavePolicyForm.cpl_min_hours_full),
          min_work_hours_half_cpl: Number(leavePolicyForm.cpl_min_hours_half),
          auto_credit_on_sunday_work: Boolean(leavePolicyForm.cpl_auto_sunday),
          max_cpl_accumulation: 10
        }
      };

      const targetTenantId = getCompanyTenantId(selectedLeaveCompany);
      const res = await updateTenantLeavePolicy({
        tenantId: targetTenantId,
        userCompany: selectedLeaveCompany,
        branch: selectedLeaveBranch,
        leavePolicy: payload,
        updatedBy: userEmail || userName || 'Admin'
      });

      if (res?.success) {
        setLeaveToast({ type: 'success', message: `✅ ${selectedLeaveCompany} (${selectedLeaveBranch}) Leave & CPL Policy updated successfully!` });
        await fetchLeavePolicyForCompany(selectedLeaveCompany, selectedLeaveBranch);
        await fetchAllTenantLeavePolicies();
        fetchTeamLeaveReport();
        if (getCompanyTenantId(selectedLeaveCompany) === effectiveTenantId) {
          fetchLeaveBalance();
        }
      } else {
        setLeaveToast({ type: 'error', message: res?.error || 'Failed to update leave policy' });
      }
    } catch (err) {
      setLeaveToast({ type: 'error', message: err.message });
    } finally {
      setSavingLeavePolicy(false);
    }
  };

  // Handle Grant CPL Credit Submit
  const handleGrantCplSubmit = async (e) => {
    e.preventDefault();
    if (!cplGrantModal.email) {
      alert('Please select or enter employee email.');
      return;
    }
    setProcessingCplGrant(true);
    try {
      const res = await grantEmployeeCPLCredit({
        tenantId: effectiveTenantId,
        userCompany,
        email: cplGrantModal.email,
        empName: cplGrantModal.empName,
        days: cplGrantModal.days,
        reason: cplGrantModal.reason,
        workDate: cplGrantModal.workDate,
        validityDays: cplGrantModal.validityDays,
        grantedBy: userEmail,
        grantedByName: userName || userEmail
      });

      if (res?.success) {
        setLeaveToast({ type: 'success', message: res.message || 'CPL credited successfully!' });
        setCplGrantModal({ show: false, email: '', empName: '', days: 1.0, reason: '', workDate: getTodayDateString(), validityDays: 60 });
        fetchTeamLeaveReport(true);
        fetchLeaveBalance(true, true);
      } else {
        setLeaveToast({ type: 'error', message: res?.error || 'Failed to grant CPL' });
      }
    } catch (err) {
      setLeaveToast({ type: 'error', message: err.message });
    } finally {
      setProcessingCplGrant(false);
    }
  };

  // Export Leave Balances Roster CSV
  const handleExportLeaveRosterCSV = () => {
    if (!teamLeaveReportData || !teamLeaveReportData.roster || teamLeaveReportData.roster.length === 0) {
      alert('No leave report data available to export.');
      return;
    }

    const headers = [
      'Emp Code',
      'Employee Name',
      'Email',
      'Department',
      'Role',
      'Joining Date',
      'Tenure (Months)',
      'CL Quota',
      'CL Availed',
      'CL Balance',
      'SL Quota',
      'SL Availed',
      'SL Balance',
      'EL Quota',
      'EL Availed',
      'EL Balance',
      'EL Lock Status',
      'CPL Earned',
      'CPL Availed',
      'CPL Balance',
      'LWP Availed (Days)',
      'Total Leaves Taken'
    ];

    const rows = (teamLeaveReportData.roster || []).map(r => [
      `"${r.empCode || ''}"`,
      `"${r.empName || ''}"`,
      `"${r.email || ''}"`,
      `"${r.department || ''}"`,
      `"${r.role || ''}"`,
      `"${r.doj || '—'}"`,
      `"${r.tenureMonths || 0}"`,
      `"${r.cl?.quota ?? 8}"`,
      `"${r.cl?.availed ?? 0}"`,
      `"${r.cl?.balance ?? 8}"`,
      `"${r.sl?.quota ?? 6}"`,
      `"${r.sl?.availed ?? 0}"`,
      `"${r.sl?.balance ?? 6}"`,
      `"${r.el?.quota ?? 15}"`,
      `"${r.el?.availed ?? 0}"`,
      `"${r.el?.balance ?? 15}"`,
      `"${r.el?.status === 'LOCKED' ? 'LOCKED (1-Yr Probation)' : 'UNLOCKED'}"`,
      `"${r.cpl?.earned ?? 0}"`,
      `"${r.cpl?.availed ?? 0}"`,
      `"${r.cpl?.balance ?? 0}"`,
      `"${r.lwp?.availed ?? 0}"`,
      `"${r.totalLeavesAvailed ?? 0}"`
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Leave_Balances_Ledger_Report_${teamLeaveReportData.year || new Date().getFullYear()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Export Leave History Audit CSV
  const handleExportLeaveHistoryCSV = () => {
    if (!teamLeaveReportData || !teamLeaveReportData.history || teamLeaveReportData.history.length === 0) {
      alert('No leave application history found.');
      return;
    }

    const headers = [
      'Request ID',
      'Employee Name',
      'Email',
      'Department',
      'Leave Type',
      'From Date',
      'To Date',
      'Total Days',
      'Reason',
      'Status',
      'Applied At (IST)',
      'Approver Name',
      'Approver Remarks',
      'Action At (IST)'
    ];

    const rows = (teamLeaveReportData.history || []).map(r => [
      `"${r.id || ''}"`,
      `"${r.emp_name || ''}"`,
      `"${r.email || ''}"`,
      `"${r.department || ''}"`,
      `"${r.leave_type || ''}"`,
      `"${r.from_date || ''}"`,
      `"${r.to_date || ''}"`,
      `"${r.total_days || 1}"`,
      `"${(r.reason || '').replace(/"/g, '""')}"`,
      `"${r.status || 'PENDING'}"`,
      `"${formatDateIST(r.applied_at, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })}"`,
      `"${r.approver_name || '—'}"`,
      `"${(r.approver_remarks || '').replace(/"/g, '""')}"`,
      `"${r.action_at ? formatDateIST(r.action_at, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }) : '—'}"`
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Leave_Applications_Audit_Report_${teamLeaveReportData.year || new Date().getFullYear()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Handle Apply Leave submit
  const handleApplyLeaveSubmit = async (e) => {
    e.preventDefault();
    if (leaveApplyingRef.current) return;
    leaveApplyingRef.current = true;
    const scope = attendanceScope;
    setApplyingLeave(true);
    try {
      const res = await applyEmployeeLeave({
        userId,
        email: userEmail,
        empName: userName,
        empCode: '',
        department: '',
        tenantId: effectiveTenantId,
        userCompany,
        leaveType: leaveForm.leave_type,
        fromDate: leaveForm.from_date,
        toDate: leaveForm.to_date,
        reason: leaveForm.reason,
        halfDaySession: leaveForm.half_day_session
      });
      if (scope !== attendanceScopeRef.current) return;
      if (res?.success) {
        setLeaveToast({ type: 'success', message: res.message || 'Leave applied successfully!' });
        setShowApplyLeaveModal(false);
        fetchLeaveBalance(true, true);
        if (isHodOrManager) fetchHodLeaves(true, true);
        emitAttendanceRealtimeSync('LEAVE_APPLIED', { targetEmail: userEmail });
      } else {
        setLeaveToast({ type: 'error', message: res?.error || 'Failed to apply leave' });
      }
    } catch (err) {
      setLeaveToast({ type: 'error', message: err?.message || 'Error submitting leave request' });
    } finally {
      leaveApplyingRef.current = false;
      setApplyingLeave(false);
      if (scope === attendanceScopeRef.current) fetchMyLeaves(true, true);
    }
  };

  const [cancellingLeaveId, setCancellingLeaveId] = useState(null);
  const [cancellingRequestId, setCancellingRequestId] = useState(null);
  const [cancelConfirmModal, setCancelConfirmModal] = useState(null);

  const handleCancelMyLeave = (record) => {
    if (!record?.id || cancellingLeaveId) return;
    setCancelConfirmModal({ type: 'LEAVE', record });
  };

  const handleCancelRegularization = (req) => {
    if (!req?.id || cancellingRequestId) return;
    setCancelConfirmModal({ type: 'REGULARIZATION', record: req });
  };

  const handleConfirmCancelAction = async () => {
    if (!cancelConfirmModal?.record?.id) return;
    const { type, record } = cancelConfirmModal;
    if (type === 'LEAVE') {
      if (cancellingLeaveId) return;
      setCancellingLeaveId(record.id);
      try {
        const res = await cancelEmployeeLeave({
          requestId: record.id,
          email: userEmail,
          tenantId: effectiveTenantId,
          userCompany
        });
        if (res?.success) {
          setCancelConfirmModal(null);
          setLeaveToast({ type: 'success', message: res.message || 'Leave application cancelled.' });
          fetchMyLeaves(true, true);
          fetchLeaveBalance(true, true);
          if (isHodOrManager) fetchHodLeaves(true, true);
          emitAttendanceRealtimeSync('LEAVE_CANCELLED', { targetEmail: userEmail, requestId: record.id });
        } else {
          setLeaveToast({ type: 'error', message: res?.error || 'Could not cancel leave application.' });
        }
      } catch (err) {
        setLeaveToast({ type: 'error', message: err?.message || 'Could not cancel leave application.' });
      } finally {
        setCancellingLeaveId(null);
      }
      return;
    }

    if (cancellingRequestId) return;
    setCancellingRequestId(record.id);
    try {
      const res = await cancelRegularizationRequest({
        requestId: record.id,
        email: userEmail,
        tenantId: effectiveTenantId
      });
      if (res?.success) {
        setCancelConfirmModal(null);
        setLeaveToast({ type: 'success', message: res.message || 'Missing punch application cancelled.' });
        fetchMyRequests(true, true);
        if (isHodOrManager) fetchHodRequests(false, true, true);
        emitAttendanceRealtimeSync('REGULARIZATION_CANCELLED', { targetEmail: userEmail, requestId: record.id });
      } else {
        setLeaveToast({ type: 'error', message: res?.error || 'Could not cancel missing punch application.' });
      }
    } catch (err) {
      setLeaveToast({ type: 'error', message: err?.message || 'Could not cancel missing punch application.' });
    } finally {
      setCancellingRequestId(null);
    }
  };

  // Handle HOD Leave Approve / Reject
  const handleProcessLeaveAction = async () => {
    if (!leaveActionModal?.request || leaveDecisionRef.current) return;
    leaveDecisionRef.current = true;
    setProcessingLeaveAction(true);
    try {
      const { type, request, remarks } = leaveActionModal;
      let res;
      if (type === 'APPROVE') {
        res = await approveLeaveRequest({
          requestId: request.id,
          approverId: userId,
          approverName: userName || 'HOD',
          remarks,
          tenantId: effectiveTenantId,
          userCompany
        });
      } else {
        res = await rejectLeaveRequest({
          requestId: request.id,
          approverId: userId,
          approverName: userName || 'HOD',
          remarks,
          tenantId: effectiveTenantId,
          userCompany
        });
      }

      if (res?.success) {
        setLeaveToast({ type: res.warning ? 'warning' : 'success', message: res.message || `Leave request ${type.toLowerCase()}d successfully!` });
        setLeaveActionModal(null);
        fetchHodLeaves(true, true);
        fetchMyLeaves(true, true);
        fetchLeaveBalance(true, true);
        fetchHistory(true, true);
        fetchTeamLeaveReport(true);
        if (teamReportView === 'MONTHLY_MATRIX') {
          fetchTeamMonthlyMatrix(true);
        } else {
          fetchTeamMaster(true);
        }
        emitAttendanceRealtimeSync(type === 'APPROVE' ? 'LEAVE_APPROVED' : 'LEAVE_REJECTED', {
          targetEmail: request.email,
          requestId: request.id
        });
      } else {
        setLeaveToast({ type: 'error', message: res?.error || `Failed to ${type.toLowerCase()} leave` });
      }
    } catch (err) {
      setLeaveToast({ type: 'error', message: err?.message || 'Action failed' });
    } finally {
      leaveDecisionRef.current = false;
      setProcessingLeaveAction(false);
    }
  };

  // HOD Approvals State
  const [hodRequests, setHodRequests] = useState([]);
  const [hodPendingCount, setHodPendingCount] = useState(0);
  const [loadingHodRequests, setLoadingHodRequests] = useState(false);
  const [hodStatusFilter, setHodStatusFilter] = useState('PENDING'); // 'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED'
  const [hodSearchQuery, setHodSearchQuery] = useState('');

  // Dynamic 0ms in-memory counts for HOD tabs
  const hodCounts = useMemo(() => {
    const all = (hodRequests || []).length;
    let pending = 0;
    let approved = 0;
    let rejected = 0;
    for (const r of (hodRequests || [])) {
      if (r.status === 'PENDING') pending++;
      else if (r.status === 'APPROVED') approved++;
      else if (r.status === 'REJECTED') rejected++;
    }
    return { all, pending, approved, rejected };
  }, [hodRequests]);

  // Dynamic in-memory counts for HOD leave applications
  const hodLeaveCounts = useMemo(() => {
    const all = (hodLeaveRequests || []).length;
    let pending = 0;
    let approved = 0;
    let rejected = 0;
    for (const r of (hodLeaveRequests || [])) {
      if (r.status === 'PENDING') pending++;
      else if (r.status === 'APPROVED') approved++;
      else if (r.status === 'REJECTED') rejected++;
    }
    return { all, pending, approved, rejected };
  }, [hodLeaveRequests]);

  // Filtered HOD leave requests
  const filteredHodLeaveRequests = useMemo(() => {
    let list = hodLeaveRequests || [];
    if (hodLeaveFilter !== 'ALL') {
      list = list.filter(r => r.status === hodLeaveFilter);
    }
    if (hodLeaveSearch.trim()) {
      const q = hodLeaveSearch.toLowerCase().trim();
      list = list.filter(r => 
        (r.emp_name && r.emp_name.toLowerCase().includes(q)) ||
        ((r.email || r.emp_email || '').toLowerCase().includes(q)) ||
        (r.leave_type && r.leave_type.toLowerCase().includes(q)) ||
        (r.reason && r.reason.toLowerCase().includes(q))
      );
    }
    return list;
  }, [hodLeaveRequests, hodLeaveFilter, hodLeaveSearch]);
  const [actionModal, setActionModal] = useState(null); // { type: 'APPROVE' | 'REJECT', request: obj }
  const [actionRemarks, setActionRemarks] = useState('');
  const [processingAction, setProcessingAction] = useState(false);
  const [selectedHodRequests, setSelectedHodRequests] = useState(new Set());
  const [bulkActionLoading, setBulkActionLoading] = useState(false);
  const [bulkActionModal, setBulkActionModal] = useState(null); // { type: 'APPROVE' | 'REJECT', count: number }
  const [bulkRemarks, setBulkRemarks] = useState('');

  // Team Master Attendance State (with Quick Date Presets)
  const [teamReportView, setTeamReportView] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const urlParams = new URLSearchParams(window.location.search);
        const v = (urlParams.get('view') || urlParams.get('reportView') || '').toUpperCase();
        if (v === 'MONTHLY_MATRIX' || v === 'MATRIX' || v === 'MONTHLY') return 'MONTHLY_MATRIX';
        if (v === 'MONTHLY_TIMESHEET' || v === 'TIMESHEET') return 'MONTHLY_TIMESHEET';
        if (v === 'LEAVE_LEDGER' || v === 'LEDGER') return 'LEAVE_LEDGER';
      } catch (_) {}
    }
    return 'DAILY';
  }); // 'DAILY' | 'MONTHLY_MATRIX' | 'MONTHLY_TIMESHEET' | 'LEAVE_LEDGER'

  const syncTeamReportViewURL = (viewKey) => {
    setTeamReportView(viewKey);
    if (typeof window !== 'undefined') {
      try {
        const url = new URL(window.location.href);
        url.searchParams.set('tab', 'team_report');
        if (viewKey === 'MONTHLY_MATRIX') url.searchParams.set('view', 'matrix');
        else if (viewKey === 'MONTHLY_TIMESHEET') url.searchParams.set('view', 'timesheet');
        else if (viewKey === 'LEAVE_LEDGER') url.searchParams.set('view', 'ledger');
        else url.searchParams.delete('view');
        window.history.replaceState(null, '', url.pathname + url.search);
      } catch (_) {}
    }
  };
  const [teamDatePreset, setTeamDatePreset] = useState('today');
  const [teamStartDate, setTeamStartDate] = useState(getTodayDateString());
  const [teamEndDate, setTeamEndDate] = useState(getTodayDateString());
  const [teamMasterDepartment, setTeamMasterDepartment] = useState('All');
  const [teamMasterData, setTeamMasterData] = useState({ records: [], summary: {} });
  const [loadingTeamMaster, setLoadingTeamMaster] = useState(false);
  const [teamSearchQuery, setTeamSearchQuery] = useState('');
  const [attendanceFilterMode, setAttendanceFilterMode] = useState('ALL'); // 'ALL' | 'ACTIVE_PUNCH_ONLY' | 'NO_PUNCH_ONLY'

  // Monthly Matrix State (initialized strictly from IST date)
  const [matrixMonth, setMatrixMonth] = useState(() => parseInt(getTodayDateString().split('-')[1], 10) || (new Date().getMonth() + 1));
  const [matrixYear, setMatrixYear] = useState(() => parseInt(getTodayDateString().split('-')[0], 10) || new Date().getFullYear());
  const [matrixPeriodType, setMatrixPeriodType] = useState('FULL_MONTH'); // 'FULL_MONTH' | 'FIRST_HALF' | 'SECOND_HALF' | 'TILL_TODAY' | 'CUSTOM_DAYS'
  const [matrixCustomStartDay, setMatrixCustomStartDay] = useState(1);
  const [matrixCustomEndDay, setMatrixCustomEndDay] = useState(15);
  const [monthlyMatrixData, setMonthlyMatrixData] = useState({ rows: [], monthDates: [], summary: {} });
  const [loadingMonthlyMatrix, setLoadingMonthlyMatrix] = useState(false);
  const [timesheetEmployeeFilter, setTimesheetEmployeeFilter] = useState('ALL');
  const [timesheetPage, setTimesheetPage] = useState(1);
  const [timesheetPageSize, setTimesheetPageSize] = useState(50);

  // In-flight & cache refs for fast instant loading (< 1s)
  const matrixInFlightRef = useRef(false);
  const lastFetchedParamsRef = useRef('');
  const teamMasterInFlightRef = useRef(false);
  const lastTeamMasterParamsRef = useRef('');

  // Dynamic Departments extracted from active records/matrix
  const availableDepartments = useMemo(() => {
    const deptSet = new Set();
    (teamMasterData.records || []).forEach(r => {
      if (r.department && r.department !== 'General') deptSet.add(r.department);
    });
    (monthlyMatrixData?.rows || []).forEach(r => {
      if (r.department && r.department !== 'General') deptSet.add(r.department);
    });
    const depts = Array.from(deptSet).sort();
    return ['All', ...depts, 'General'];
  }, [teamMasterData.records, monthlyMatrixData?.rows]);

  // 1. Live Clock Timer
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // 2. Dynamic Real-Time Working Stopwatch Timer (Multi-Punch Aware Seconds Ticking)
  useEffect(() => {
    if (todayRecord?.in_time && !todayRecord?.out_time) {
      let sessionStartMs = new Date(todayRecord.in_time).getTime();
      const sessionMatch = (todayRecord.remarks || '').match(/\[SessionStart:\s*([^\]]+)\]/);
      if (sessionMatch && sessionMatch[1]) {
        const parsed = new Date(sessionMatch[1]).getTime();
        if (!isNaN(parsed) && parsed > sessionStartMs) sessionStartMs = parsed;
      }
      const priorSecs = (Number(todayRecord.total_working_minutes) || 0) * 60;
      const currentSessionMs = currentTime.getTime() - sessionStartMs;
      const totalSeconds = priorSecs + Math.max(0, Math.floor(currentSessionMs / 1000));
      const hours = Math.floor(totalSeconds / 3600);
      const mins = Math.floor((totalSeconds % 3600) / 60);
      const secs = totalSeconds % 60;
      const hStr = String(hours).padStart(2, '0');
      const mStr = String(mins).padStart(2, '0');
      const sStr = String(secs).padStart(2, '0');
      setLiveDuration(`${hStr}h ${mStr}m ${sStr}s`);
    } else if (todayRecord?.in_time && todayRecord?.out_time) {
      let mins = Number(todayRecord.total_working_minutes) || 0;
      if (mins <= 1 && todayRecord.in_time && todayRecord.out_time) {
        const fullSpan = Math.max(0, Math.floor((new Date(todayRecord.out_time).getTime() - new Date(todayRecord.in_time).getTime()) / 60000));
        if (fullSpan > 1) mins = fullSpan;
      }
      const hours = Math.floor(mins / 60);
      const remMins = mins % 60;
      const hStr = String(hours).padStart(2, '0');
      const mStr = String(remMins).padStart(2, '0');
      setLiveDuration(`${hStr}h ${mStr}m`);
    } else {
      setLiveDuration('00h 00m 00s');
    }
  }, [currentTime, todayRecord]);

  // Effective total working minutes (with fallback if database has 0/1m but in/out span is real)
  const effectiveTotalWorkingMinutes = useMemo(() => {
    let mins = Number(todayRecord?.total_working_minutes) || 0;
    if (mins <= 1 && todayRecord?.in_time && todayRecord?.out_time) {
      const fullSpan = Math.max(0, Math.floor((new Date(todayRecord.out_time).getTime() - new Date(todayRecord.in_time).getTime()) / 60000));
      if (fullSpan > 1) mins = fullSpan;
    }
    return mins;
  }, [todayRecord]);

  // 2b. Parsed Today's Punch Sessions Trail (P1, P2, P3...)
  const todayPunchSessions = useMemo(() => {
    if (!todayRecord?.in_time) return [];
    const remarks = todayRecord.remarks || '';
    let sessions = [];

    // Parse P1, P2, P3... tags from remarks
    // Examples: [P1 IN: 09:30 AM (Web)] ... [P1 OUT: 01:15 PM (Web) - P1: 3h 45m]
    const pInRegex = /\[P(\d+)\s+IN:\s*([^\]\)]+?)(?:\s*\(([^)]+)\))?\]/gi;
    const inMap = {};
    let m;
    while ((m = pInRegex.exec(remarks)) !== null) {
      inMap[Number(m[1])] = { inTime: m[2].trim(), inMethod: m[3] || 'Web' };
    }

    const pOutRegex = /\[P(\d+)\s+OUT:\s*([^\]\)]+?)(?:\s*\(([^)]+)\))?(?:\s*-\s*P\d+:\s*([^\]]+))?\]/gi;
    const outMap = {};
    while ((m = pOutRegex.exec(remarks)) !== null) {
      outMap[Number(m[1])] = { outTime: m[2].trim(), outMethod: m[3] || 'Web', duration: m[4] ? m[4].trim() : '' };
    }

    // Canonical first punch of the day is ALWAYS todayRecord.in_time
    const canonicalFirstInStr = formatTimeIST(todayRecord.in_time);
    inMap[1] = { inTime: canonicalFirstInStr, inMethod: inMap[1]?.inMethod || todayRecord.in_method || 'Web' };

    const allKeys = Array.from(new Set([...Object.keys(inMap), ...Object.keys(outMap)]))
      .map(Number)
      .sort((a, b) => a - b);

    if (allKeys.length > 0) {
      for (const k of allKeys) {
        const sIn = inMap[k]?.inTime || (k === 1 ? canonicalFirstInStr : '—');
        const sOut = outMap[k]?.outTime || (todayRecord.out_time && k === allKeys[allKeys.length - 1] ? formatTimeIST(todayRecord.out_time) : null);
        let sDuration = outMap[k]?.duration || '';

        // If duration is missing or 0m while sIn and sOut differ, calculate or fallback
        if ((!sDuration || sDuration === '0m') && sIn && sOut && sIn !== sOut) {
          if (k === 1) {
            const mSpan = effectiveTotalWorkingMinutes;
            if (mSpan > 0) {
              const h = Math.floor(mSpan / 60);
              const min = mSpan % 60;
              sDuration = h > 0 ? `${h}h ${min}m` : `${min}m`;
            }
          }
        }

        sessions.push({
          num: k,
          label: `P${k}`,
          inTime: sIn,
          outTime: sOut,
          duration: sDuration,
          isActive: !sOut && !todayRecord.out_time && k === allKeys[allKeys.length - 1]
        });
      }

      // Filter out phantom duplicate sessions created by rapid consecutive clicks (e.g. 0m duplicate of previous session's out time)
      if (sessions.length > 1) {
        sessions = sessions.filter((s, idx) => {
          if (idx > 0 && s.inTime === s.outTime && (!s.duration || s.duration === '0m')) {
            const prev = sessions[idx - 1];
            if (prev.outTime && s.inTime.toLowerCase() === prev.outTime.toLowerCase()) {
              return false;
            }
          }
          return true;
        });
      }

      // Re-index labels sequentially P1, P2...
      sessions.forEach((s, idx) => {
        s.num = idx + 1;
        s.label = `P${idx + 1}`;
      });
    } else {
      const mins = effectiveTotalWorkingMinutes;
      sessions.push({
        num: 1,
        label: 'P1',
        inTime: canonicalFirstInStr,
        outTime: todayRecord.out_time ? formatTimeIST(todayRecord.out_time) : null,
        duration: mins ? `${Math.floor(mins / 60)}h ${mins % 60}m` : '',
        isActive: !todayRecord.out_time
      });
    }

    return sessions;
  }, [todayRecord, effectiveTotalWorkingMinutes]);

  // 3. Load Today's Attendance (Silent on focus/background to prevent button freezing)
  const fetchTodayAttendance = useCallback(async (clearError = false, isSilent = false) => {
    if (!userEmail || punchInFlightRef.current === attendanceScope) return;
    const scope = attendanceScope;
    const requestId = ++todayLoadRef.current;
    const isCurrent = () => scope === attendanceScopeRef.current && requestId === todayLoadRef.current;
    if (!isSilent && !todayRecordRef.current) setLoadingToday(true);
    try {
      const res = await getTodayAttendance(
        userEmail,
        userId,
        effectiveTenantId,
        userCompany,
        effectiveBranchAccess?.primaryBranchName || ''
      );
      if (!isCurrent()) return;
      if (res.success) {
        if (clearError) setPunchError(null);
        const pending = todayRecordRef.current;
        // A cloud read cannot erase a punch still in the durable offline queue.
        const awaitingSync = pending?._offlinePending === 'IN' && !res.data?.in_time
          || pending?._offlinePending === 'OUT' && !res.data?.out_time;
        updateTodayRecord(awaitingSync ? pending : res.data, scope);
        if (res.monthlyUsage) setShortLeaveUsage(res.monthlyUsage);
      } else {
        setPunchError(res.error || 'Attendance status load nahi ho saka. Kripya dobara try karein.');
      }
    } catch (e) {
      console.error(e);
      if (isCurrent()) setPunchError('Attendance status load nahi ho saka. Saved punch safe hai; dobara try karein.');
    } finally {
      if (isCurrent()) setLoadingToday(false);
    }
  }, [userEmail, userId, effectiveTenantId, userCompany, effectiveBranchAccess?.primaryBranchName, attendanceScope, updateTodayRecord]);

  useEffect(() => {
    // Only re-verify pending offline punches on focus/online; normal delta sync handles other changes
    const refreshPunch = () => {
      if (!todayRecordRef.current || todayRecordRef.current._offlinePending) {
        fetchTodayAttendance(true, true);
      }
    };
    window.addEventListener('focus', refreshPunch);
    window.addEventListener('online', refreshPunch);
    return () => {
      window.removeEventListener('focus', refreshPunch);
      window.removeEventListener('online', refreshPunch);
    };
  }, [fetchTodayAttendance]);

  // 4. Load Monthly History (LocalDB + Delta Sync aware)
  const fetchHistory = async (silent = false, force = false) => {
    if (!userEmail) return;
    const cacheKey = `history|${historyYear}|${historyMonth}`;
    const histMonthKey = `${historyYear}-${String(historyMonth).padStart(2, '0')}`;
    const isPastMonth = histMonthKey < attendanceDate.slice(0, 7);
    if (!force && !attDirtyKeysRef.current.has('history')) {
      const cached = await readScopedCacheEntry(cacheKey);
      if (cached?.data && (cached.computedDate === attendanceDate || isPastMonth)) {
        setHistoryRecords(cached.data.records || []);
        setHistorySummary(cached.data.summary || {});
        if (cached.data.summary?.shortLeaveUsage) {
          setShortLeaveUsage(cached.data.summary.shortLeaveUsage);
        }
        return;
      }
    }
    if (!silent && historyRecords.length === 0) setLoadingHistory(true);
    try {
      const res = await getMyAttendanceHistory(userEmail, historyYear, historyMonth, effectiveTenantId, userCompany);
      if (res.success) {
        const recs = res.records || [];
        const sum = res.summary || {};
        setHistoryRecords(recs);
        setHistorySummary(sum);
        if (sum?.shortLeaveUsage) {
          setShortLeaveUsage(sum.shortLeaveUsage);
        }
        attDirtyKeysRef.current.delete('history');
        persistScopedCache(cacheKey, { records: recs, summary: sum, computedDate: attendanceDate });
      }
    } catch (e) {
      console.error(e);
    } finally {
      if (!silent) setLoadingHistory(false);
    }
  };

  // 5. Load User's Regularization Requests (LocalDB + Delta Sync aware)
  const fetchMyRequests = async (silent = false, force = false) => {
    if (!userEmail) return;
    if (!force && !attDirtyKeysRef.current.has('my_requests')) {
      const cached = await readScopedCacheEntry('my_requests');
      if (cached?.data && Array.isArray(cached.data)) {
        setMyRequests(cached.data);
        return;
      }
    }
    if (!silent && myRequests.length === 0) setLoadingMyRequests(true);
    try {
      const res = await getMyRegularizationRequests(userEmail, effectiveTenantId);
      if (res.success) {
        const reqs = res.requests || [];
        setMyRequests(reqs);
        attDirtyKeysRef.current.delete('my_requests');
        persistScopedCache('my_requests', reqs);
      }
    } catch (e) {
      console.error(e);
    } finally {
      if (!silent) setLoadingMyRequests(false);
    }
  };

  // 6. Load HOD Requests (if manager/admin) - Instant 0ms LocalDB Caching
  const fetchHodRequests = async (showLoading = false, silent = false, force = false) => {
    if (!isHodOrManager) return;
    if (!force && !attDirtyKeysRef.current.has('hod_requests')) {
      const cached = await readScopedCacheEntry('hod_requests');
      if (cached?.data && Array.isArray(cached.data.allRequests)) {
        setHodRequests(cached.data.allRequests);
        setHodPendingCount(cached.data.pendingCount || 0);
        return;
      }
    }
    if (showLoading || (!silent && hodRequests.length === 0)) {
      setLoadingHodRequests(true);
    }
    try {
      const res = await getHodPendingRequests({
        hodEmail: userEmail,
        userRole,
        statusFilter: 'ALL',
        tenantId: effectiveTenantId,
        company: userCompany,
        branchScope: activeBranchScope
      });
      if (res.success) {
        const allReqs = res.allRequests || res.requests || [];
        const pCount = res.pendingCount || 0;
        setHodRequests(allReqs);
        setHodPendingCount(pCount);
        attDirtyKeysRef.current.delete('hod_requests');
        persistScopedCache('hod_requests', { allRequests: allReqs, pendingCount: pCount });
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoadingHodRequests(false);
    }
  };

  // 7. Load Team Master Attendance (Single Date or Range via Quick Date Presets) - Fast LocalDB + Same-Day Auto-Revalidation
  const fetchTeamMaster = async (force = false, background = false) => {
    if (!isHodOrManager) return;
    const currentParamsKey = `${effectiveTenantId}_${userCompany}_${teamStartDate}_${teamEndDate}_${teamMasterDepartment}_${adminCompanyFilter}_${attendanceDate}`;
    const cacheKey = `team_master|${teamStartDate}|${teamEndDate}|${teamMasterDepartment}`;
    const isDirty = attDirtyKeysRef.current.has('team_master');
    const includesTodayOrFuture = !teamEndDate || teamEndDate >= attendanceDate;
    const isCacheFresh = (entry) => Boolean(
      entry?.data && Array.isArray(entry.data.records) && (
        (entry.computedDate || entry.data.computedDate) === attendanceDate || !includesTodayOrFuture
      )
    );
    if (!force && !isDirty && lastTeamMasterParamsRef.current === currentParamsKey && teamMasterData?.records?.length > 0 && (!includesTodayOrFuture || teamMasterData?.computedDate === attendanceDate)) {
      return;
    }
    if (!force && !isDirty) {
      const cached = await readScopedCacheEntry(cacheKey);
      if (isCacheFresh(cached)) {
        setTeamMasterData(cached.data);
        lastTeamMasterParamsRef.current = currentParamsKey;
        const ageMs = Date.now() - (cached.updatedAt || cached.savedAt || 0);
        if (includesTodayOrFuture && ageMs > 45000 && !teamMasterInFlightRef.current) {
          void fetchTeamMaster(true, true);
        }
        return;
      }
    }
    if (teamMasterInFlightRef.current) return;
    teamMasterInFlightRef.current = true;
    if (!background && !teamMasterData?.records?.length) setLoadingTeamMaster(true);
    try {
      const res = await getTeamAttendanceMaster({
        date: teamStartDate,
        startDate: teamStartDate,
        endDate: teamEndDate,
        department: teamMasterDepartment,
        tenantId: effectiveTenantId,
        company: userCompany,
        branchScope: activeBranchScope
      });
      if (res.success) {
        const nextData = {
          records: res.records || [],
          roster: res.roster || [],
          summary: res.summary || {},
          isRange: res.isRange,
          computedDate: attendanceDate
        };
        setTeamMasterData(nextData);
        lastTeamMasterParamsRef.current = currentParamsKey;
        attDirtyKeysRef.current.delete('team_master');
        persistScopedCache(cacheKey, nextData);
      }
    } catch (e) {
      console.error(e);
    } finally {
      teamMasterInFlightRef.current = false;
      if (!background) setLoadingTeamMaster(false);
    }
  };

  // Fetch Team Monthly Matrix - Fast LocalDB Cache + Same-Day Integrity & Background Revalidation
  const fetchTeamMonthlyMatrix = async (force = false, background = false) => {
    const currentParamsKey = `${effectiveTenantId}_${userCompany}_${matrixYear}_${matrixMonth}_${teamMasterDepartment}_${matrixPeriodType}_${matrixCustomStartDay}_${matrixCustomEndDay}_${adjustLeavesInReport}_${adminCompanyFilter}_${attendanceDate}`;
    const cacheKey = `team_matrix|${matrixYear}|${matrixMonth}|${teamMasterDepartment}|${matrixPeriodType}|${matrixCustomStartDay}|${matrixCustomEndDay}|${adjustLeavesInReport}`;
    const isDirty = attDirtyKeysRef.current.has('team_matrix');
    const matrixMonthKey = `${matrixYear}-${String(matrixMonth).padStart(2, '0')}`;
    const isCurrentOrFutureMonth = matrixMonthKey >= attendanceDate.slice(0, 7);
    const isMatrixFresh = (entry) => Boolean(
      entry?.data && Array.isArray(entry.data.rows) && (
        (entry.computedDate || entry.data.computedDate) === attendanceDate || !isCurrentOrFutureMonth
      )
    );
    if (!force && !isDirty && lastFetchedParamsRef.current === currentParamsKey && monthlyMatrixData?.rows?.length > 0 && (!isCurrentOrFutureMonth || monthlyMatrixData?.computedDate === attendanceDate)) {
      return;
    }
    if (!force && !isDirty) {
      const cached = await readScopedCacheEntry(cacheKey);
      if (isMatrixFresh(cached)) {
        setMonthlyMatrixData(cached.data);
        lastFetchedParamsRef.current = currentParamsKey;
        const ageMs = Date.now() - (cached.updatedAt || cached.savedAt || 0);
        if (isCurrentOrFutureMonth && ageMs > 45000 && !matrixInFlightRef.current) {
          void fetchTeamMonthlyMatrix(true, true);
        }
        return;
      }
    }
    if (matrixInFlightRef.current) return;
    matrixInFlightRef.current = true;
    if (!background && !monthlyMatrixData?.rows?.length) setLoadingMonthlyMatrix(true);
    try {
      const res = await getTeamMonthlyMatrix({
        year: matrixYear,
        month: matrixMonth,
        department: teamMasterDepartment,
        tenantId: effectiveTenantId,
        company: userCompany,
        periodType: matrixPeriodType,
        customStartDay: matrixCustomStartDay,
        customEndDay: matrixCustomEndDay,
        adjustLeaves: adjustLeavesInReport,
        branchScope: activeBranchScope
      });
      if (res.success) {
        const stamped = res.computedDate ? res : { ...res, computedDate: attendanceDate };
        setMonthlyMatrixData(stamped);
        lastFetchedParamsRef.current = currentParamsKey;
        attDirtyKeysRef.current.delete('team_matrix');
        persistScopedCache(cacheKey, stamped);
      }
    } catch (err) {
      console.error("Fetch Monthly Matrix Error:", err);
    } finally {
      matrixInFlightRef.current = false;
      if (!background) setLoadingMonthlyMatrix(false);
    }
  };

  // Helper to format Employee display name without duplicate Emp ID
  const formatEmpDisplayName = useCallback((emp) => {
    if (!emp) return '';
    const name = (emp.emp_name || emp.email?.split('@')[0] || '').trim();
    const code = (emp.emp_code || emp.emp_id || '').trim();
    if (!code) return name;
    if (name.toLowerCase().includes(code.toLowerCase())) {
      return name;
    }
    return `${name} - ${code}`;
  }, []);

  // Helper to format Employee sub-details (Department • Designation instead of email)
  const formatEmpSubDetails = useCallback((emp) => {
    if (!emp) return '';
    const dept = (emp.department || '').trim();
    const desig = (emp.designation || '').trim();
    if (dept && desig) {
      return `${dept} • ${desig}`;
    }
    if (dept) return dept;
    if (desig) return desig;
    return 'General';
  }, []);

  // Available unique employees for manual attendance correction
  const availableEmployees = useMemo(() => {
    const map = new Map();
    (teamMasterData.roster || []).forEach(u => {
      if (u.email && !map.has(u.email.toLowerCase())) {
        map.set(u.email.toLowerCase(), {
          email: u.email.toLowerCase(),
          emp_name: u.emp_name || u.email.split('@')[0],
          emp_code: u.emp_code || u.emp_id || '',
          department: u.department || 'General',
          designation: u.designation || '',
          user_id: u.user_id || null
        });
      }
    });
    (teamMasterData.records || []).forEach(r => {
      if (r.email) {
        const existing = map.get(r.email.toLowerCase());
        if (!existing) {
          map.set(r.email.toLowerCase(), {
            email: r.email.toLowerCase(),
            emp_name: r.emp_name || r.email.split('@')[0],
            emp_code: r.emp_code || '',
            department: r.department || 'General',
            designation: r.designation || '',
            user_id: r.user_id || null
          });
        } else if (!existing.designation && r.designation) {
          existing.designation = r.designation;
        }
      }
    });
    (monthlyMatrixData?.rows || []).forEach(r => {
      if (r.email) {
        const existing = map.get(r.email.toLowerCase());
        if (!existing) {
          map.set(r.email.toLowerCase(), {
            email: r.email.toLowerCase(),
            emp_name: r.emp_name || r.email.split('@')[0],
            emp_code: r.emp_code || '',
            department: r.department || 'General',
            designation: r.designation || '',
            user_id: r.user_id || null
          });
        } else if (!existing.designation && r.designation) {
          existing.designation = r.designation;
        }
      }
    });
    return Array.from(map.values()).sort((a, b) => (a.emp_name || '').localeCompare(b.emp_name || ''));
  }, [teamMasterData.roster, teamMasterData.records, monthlyMatrixData?.rows]);

  // Direct Attendance Correction Modal State (Admin / HOD)
  const [correctionModalOpen, setCorrectionModalOpen] = useState(false);
  const [correctionTarget, setCorrectionTarget] = useState({
    id: null,
    email: '',
    emp_name: '',
    emp_code: '',
    department: 'General',
    designation: '',
    attendance_date: getTodayDateString(),
    in_time: '09:00',
    out_time: '18:30',
    status: 'PRESENT',
    is_regularized: true,
    remarks: ''
  });
  const [savingCorrection, setSavingCorrection] = useState(false);
  const [correctionError, setCorrectionError] = useState(null);
  const [empSearchQuery, setEmpSearchQuery] = useState('');
  const [empDropdownOpen, setEmpDropdownOpen] = useState(false);
  const empDropdownRef = useRef(null);

  // Close employee search dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (empDropdownRef.current && !empDropdownRef.current.contains(e.target)) {
        setEmpDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Filtered employees list for the Search & Select Combobox
  const filteredEmployeesForModal = useMemo(() => {
    if (!empSearchQuery || !empSearchQuery.trim()) {
      return availableEmployees;
    }
    const q = empSearchQuery.toLowerCase().trim();
    return availableEmployees.filter(emp => {
      const name = (emp.emp_name || '').toLowerCase();
      const code = (emp.emp_code || '').toLowerCase();
      const dept = (emp.department || '').toLowerCase();
      const desig = (emp.designation || '').toLowerCase();
      const em = (emp.email || '').toLowerCase();
      return name.includes(q) || code.includes(q) || dept.includes(q) || desig.includes(q) || em.includes(q);
    });
  }, [availableEmployees, empSearchQuery]);

  const handleOpenDirectCorrectionModal = useCallback((record = null) => {
    setCorrectionError(null);
    setEmpDropdownOpen(false);
    if (record) {
      let inTimeStr = '';
      let outTimeStr = '';
      if (record.in_time) {
        try {
          const d = new Date(record.in_time);
          if (!isNaN(d.getTime())) {
            inTimeStr = d.toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false });
          }
        } catch {}
      }
      if (record.out_time) {
        try {
          const d = new Date(record.out_time);
          if (!isNaN(d.getTime())) {
            outTimeStr = d.toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false });
          }
        } catch {}
      }

      let currentStatus = record.status || 'PRESENT';
      const rem = (record.remarks || '').toLowerCase();
      if (currentStatus === 'ON_LEAVE' || currentStatus === 'WEEK_OFF' || rem.includes('[week_off]') || rem.includes('week off')) {
        currentStatus = 'WEEK_OFF';
      } else if (currentStatus === 'LWP' || rem.includes('[lwp]') || rem.includes('leave without pay')) {
        currentStatus = 'LWP';
      } else if (currentStatus === 'CPL' || rem.includes('[cpl]') || rem.includes('comp off') || rem.includes('compensatory')) {
        currentStatus = 'CPL';
      }

      const isNoPunch = currentStatus === 'ABSENT' || currentStatus === 'WEEK_OFF' || currentStatus === 'LWP' || currentStatus === 'CPL';

      setCorrectionTarget({
        id: record.id || null,
        email: record.email || '',
        emp_name: record.emp_name || '',
        emp_code: record.emp_code || record.emp_id || '',
        department: record.department || 'General',
        designation: record.designation || '',
        attendance_date: record.attendance_date || teamStartDate || getTodayDateString(),
        in_time: isNoPunch ? '' : (inTimeStr || '09:00'),
        out_time: isNoPunch ? '' : (outTimeStr || '18:30'),
        status: currentStatus,
        is_regularized: (currentStatus === 'WEEK_OFF' || currentStatus === 'LWP' || currentStatus === 'ABSENT') ? false : (record.is_regularized ?? true),
        remarks: record.remarks || ''
      });
      setEmpSearchQuery(formatEmpDisplayName({ ...record, emp_code: record.emp_code || record.emp_id || '' }));
    } else {
      setCorrectionTarget({
        id: null,
        email: '',
        emp_name: '',
        emp_code: '',
        department: 'General',
        designation: '',
        attendance_date: teamStartDate || getTodayDateString(),
        in_time: '09:00',
        out_time: '18:30',
        status: 'PRESENT',
        is_regularized: true,
        remarks: 'Direct correction by Admin'
      });
      setEmpSearchQuery('');
    }
    setCorrectionModalOpen(true);
  }, [teamStartDate, formatEmpDisplayName]);

  const handleSaveCorrection = async () => {
    if (!correctionTarget.email) {
      setCorrectionError('Please select or specify an Employee Email.');
      return;
    }
    if (!correctionTarget.attendance_date) {
      setCorrectionError('Attendance Date is required.');
      return;
    }
    setSavingCorrection(true);
    setCorrectionError(null);
    try {
      const res = await directCorrectAttendanceRecord({
        tenantId: effectiveTenantId,
        userCompany,
        email: correctionTarget.email,
        empName: correctionTarget.emp_name,
        empCode: correctionTarget.emp_code,
        department: correctionTarget.department,
        attendanceDate: correctionTarget.attendance_date,
        inTime: correctionTarget.in_time,
        outTime: correctionTarget.out_time,
        status: correctionTarget.status,
        isRegularized: correctionTarget.is_regularized,
        remarks: correctionTarget.remarks,
        correctedByName: userName || 'Admin',
        correctedByEmail: userEmail || ''
      });

      if (res.success) {
        setCorrectionModalOpen(false);
        lastTeamMasterParamsRef.current = '';
        lastFetchedParamsRef.current = '';
        if (teamReportView === 'DAILY') {
          fetchTeamMaster(true);
        } else if (teamReportView === 'MONTHLY_MATRIX') {
          fetchTeamMonthlyMatrix(true);
        } else {
          fetchTeamLeaveReport();
        }
        emitAttendanceRealtimeSync('DIRECT_CORRECTION', {
          targetEmail: correctionTarget.email
        });
        setLeaveToast({ type: 'success', message: res.message || 'Attendance updated successfully!' });
      } else {
        setCorrectionError(res.error || 'Failed to update attendance record.');
      }
    } catch (err) {
      setCorrectionError(err.message || 'An error occurred while saving.');
    } finally {
      setSavingCorrection(false);
    }
  };

  // Realtime Attendance & Missing Punch Synchronizer (Cross-device & Cross-tab without page refresh)
  const attendanceRealtimeChannelRef = useRef(null);
  const attendanceSilentRefreshRef = useRef(null);

  // Hydrate active Smart Attendance tabs synchronously at 0ms from fast localStorage snapshots before IndexedDB opens
  React.useLayoutEffect(() => {
    if (!attCacheScopeKey || !userEmail) return;
    const isScopeSwitch = attPrevScopeRef.current && attPrevScopeRef.current !== attCacheScopeKey;
    attPrevScopeRef.current = attCacheScopeKey;

    if (isScopeSwitch) {
      attCacheMapRef.current = new Map();
      attDirtyKeysRef.current = new Set();
      lastTeamMasterParamsRef.current = '';
      lastFetchedParamsRef.current = '';
    }

    const histRaw = getAttendanceFastSnapshot(`${attCacheScopeKey}::history|${historyYear}|${historyMonth}`);
    const histMonthKey = `${historyYear}-${String(historyMonth).padStart(2, '0')}`;
    const histSnap = (histRaw?.data && ((histRaw.computedDate || histRaw.data?.computedDate) === attendanceDate || histMonthKey < attendanceDate.slice(0, 7))) ? histRaw.data : null;
    if (histSnap) {
      setHistoryRecords(histSnap.records || []);
      setHistorySummary(histSnap.summary || {});
      if (histSnap.summary?.shortLeaveUsage) setShortLeaveUsage(histSnap.summary.shortLeaveUsage);
    } else if (isScopeSwitch) {
      setHistoryRecords([]);
      setHistorySummary({});
    }

    const myReqSnap = getAttendanceFastSnapshot(`${attCacheScopeKey}::my_requests`)?.data;
    if (Array.isArray(myReqSnap)) setMyRequests(myReqSnap);
    else if (isScopeSwitch) setMyRequests([]);

    const myLeavesSnap = getAttendanceFastSnapshot(`${attCacheScopeKey}::my_leaves`)?.data;
    if (Array.isArray(myLeavesSnap)) {
      setMyLeaveState({ scope: leaveHistoryScope, records: myLeavesSnap, loading: false, error: null });
    }

    const leaveBalSnap = getAttendanceFastSnapshot(`${attCacheScopeKey}::leave_balance`)?.data;
    if (leaveBalSnap) setLeaveBalance(leaveBalSnap);

    if (isHodOrManager) {
      const hodReqSnap = getAttendanceFastSnapshot(`${attCacheScopeKey}::hod_requests`)?.data;
      if (hodReqSnap && Array.isArray(hodReqSnap.allRequests)) {
        setHodRequests(hodReqSnap.allRequests);
        setHodPendingCount(hodReqSnap.pendingCount || 0);
      } else if (isScopeSwitch) {
        setHodRequests([]);
        setHodPendingCount(0);
      }

      const hodLeavesSnap = getAttendanceFastSnapshot(`${attCacheScopeKey}::hod_leaves`)?.data;
      if (Array.isArray(hodLeavesSnap)) setHodLeaveRequests(hodLeavesSnap);
      else if (isScopeSwitch) setHodLeaveRequests([]);

      const tmKey = `${attCacheScopeKey}::team_master|${teamStartDate}|${teamEndDate}|${teamMasterDepartment}`;
      const tmRaw = getAttendanceFastSnapshot(tmKey);
      const tmSnap = (tmRaw?.data && Array.isArray(tmRaw.data.records) && ((tmRaw.computedDate || tmRaw.data.computedDate) === attendanceDate || (teamEndDate && teamEndDate < attendanceDate))) ? tmRaw.data : null;
      if (tmSnap) setTeamMasterData(tmSnap);

      const mxKey = `${attCacheScopeKey}::team_matrix|${matrixYear}|${matrixMonth}|${teamMasterDepartment}|${matrixPeriodType}|${matrixCustomStartDay}|${matrixCustomEndDay}|${adjustLeavesInReport}`;
      const mxRaw = getAttendanceFastSnapshot(mxKey);
      const mxMonthKey = `${matrixYear}-${String(matrixMonth).padStart(2, '0')}`;
      const mxSnap = (mxRaw?.data && Array.isArray(mxRaw.data.rows) && ((mxRaw.computedDate || mxRaw.data.computedDate) === attendanceDate || mxMonthKey < attendanceDate.slice(0, 7))) ? mxRaw.data : null;
      if (mxSnap) setMonthlyMatrixData(mxSnap);

      const lrKey = `${attCacheScopeKey}::team_leave_report|${matrixYear}|${leaveReportDept}`;
      const lrSnap = getAttendanceFastSnapshot(lrKey)?.data;
      if (lrSnap) setTeamLeaveReportData(lrSnap);
      else if (isScopeSwitch) setTeamLeaveReportData(null);
    }
  }, [attCacheScopeKey, userEmail, attendanceDate]);

  attendanceSilentRefreshRef.current = () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setAttSyncStatus('offline');
      return;
    }
    attDirtyKeysRef.current.add('history');
    attDirtyKeysRef.current.add('my_requests');
    attDirtyKeysRef.current.add('my_leaves');
    attDirtyKeysRef.current.add('leave_balance');
    attDirtyKeysRef.current.add('hod_requests');
    attDirtyKeysRef.current.add('hod_leaves');
    attDirtyKeysRef.current.add('team_master');
    attDirtyKeysRef.current.add('team_matrix');
    attDirtyKeysRef.current.add('team_leave_report');
    void evictCacheByPrefixes(['history|', 'team_master|', 'team_matrix|', 'team_leave_report|']);

    fetchMyRequests(true, true);
    fetchTodayAttendance(true, true);
    fetchHistory(true, true);
    fetchMyLeaves(true, true);
    fetchLeaveBalance(true, true);
    if (isHodOrManager) {
      fetchHodRequests(false, true, true);
      fetchHodLeaves(true, true);
      lastTeamMasterParamsRef.current = '';
      lastFetchedParamsRef.current = '';
      if (activeTab === 'team_report') {
        if (teamReportView === 'DAILY') {
          fetchTeamMaster(true, true);
        } else if (teamReportView === 'LEAVE_LEDGER') {
          fetchTeamLeaveReport(true);
        } else {
          fetchTeamMonthlyMatrix(true, true);
        }
      }
    }
  };

  // Master LocalDB + Delta Sync Coordinator (0ms refresh + minimal network egress)
  const runAttendanceDeltaSync = useCallback(async ({ forceFull = false, silent = false } = {}) => {
    if (!userEmail || !attCacheScopeKey) return;
    if (attDeltaInFlightRef.current && !forceFull) return;

    attDeltaInFlightRef.current = true;
    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setAttSyncStatus('offline');
        return;
      }

      setAttSyncStatus('syncing');

      if (forceFull) {
        await clearAttendanceScopeCaches(attCacheScopeKey);
        attCacheMapRef.current = new Map();
        lastTeamMasterParamsRef.current = '';
        lastFetchedParamsRef.current = '';
        attDirtyKeysRef.current = new Set([
          'history', 'my_requests', 'my_leaves', 'leave_balance',
          'hod_requests', 'hod_leaves', 'team_master', 'team_matrix',
          'team_leave_report', 'shift_policy'
        ]);
      } else {
        // Hydrate full IndexedDB store for current scope
        const [idbMap, meta] = await Promise.all([
          getAllAttendanceLocalCachesForScope(attCacheScopeKey),
          getAttendanceSyncMeta(attCacheScopeKey)
        ]);

        if (idbMap && idbMap.size > 0) {
          for (const [k, v] of idbMap.entries()) {
            attCacheMapRef.current.set(k, v);
          }

          const isSameDayMeta = meta?.date === attendanceDate;
          const histEntry = idbMap.get(`${attCacheScopeKey}::history|${historyYear}|${historyMonth}`);
          const hMonthKey = `${historyYear}-${String(historyMonth).padStart(2, '0')}`;
          if (histEntry?.data && ((histEntry.computedDate || histEntry.data?.computedDate) === attendanceDate || hMonthKey < attendanceDate.slice(0, 7))) {
            setHistoryRecords(histEntry.data.records || []);
            setHistorySummary(histEntry.data.summary || {});
            if (histEntry.data.summary?.shortLeaveUsage) setShortLeaveUsage(histEntry.data.summary.shortLeaveUsage);
          }

          const myReqEntry = idbMap.get(`${attCacheScopeKey}::my_requests`);
          if (Array.isArray(myReqEntry?.data)) setMyRequests(myReqEntry.data);

          const myLeaveEntry = idbMap.get(`${attCacheScopeKey}::my_leaves`);
          if (Array.isArray(myLeaveEntry?.data)) {
            setMyLeaveState({ scope: leaveHistoryScope, records: myLeaveEntry.data, loading: false, error: null });
          }

          const balEntry = idbMap.get(`${attCacheScopeKey}::leave_balance`);
          if (balEntry?.data) setLeaveBalance(balEntry.data);

          const spEntry = idbMap.get(`${attCacheScopeKey}::shift_policy|${initialCompany}|All Branches`);
          if (spEntry?.data) setTenantShiftPolicy(spEntry.data);

          if (isHodOrManager) {
            const hodReqEntry = idbMap.get(`${attCacheScopeKey}::hod_requests`);
            if (hodReqEntry?.data && Array.isArray(hodReqEntry.data.allRequests)) {
              setHodRequests(hodReqEntry.data.allRequests);
              setHodPendingCount(hodReqEntry.data.pendingCount || 0);
            }

            const hodLeaveEntry = idbMap.get(`${attCacheScopeKey}::hod_leaves`);
            if (Array.isArray(hodLeaveEntry?.data)) setHodLeaveRequests(hodLeaveEntry.data);

            const tmEntry = idbMap.get(`${attCacheScopeKey}::team_master|${teamStartDate}|${teamEndDate}|${teamMasterDepartment}`);
            if (tmEntry?.data && Array.isArray(tmEntry.data.records) && isSameDayMeta && ((tmEntry.computedDate || tmEntry.data.computedDate) === attendanceDate || (teamEndDate && teamEndDate < attendanceDate))) {
              setTeamMasterData(tmEntry.data);
            }

            const mxEntry = idbMap.get(`${attCacheScopeKey}::team_matrix|${matrixYear}|${matrixMonth}|${teamMasterDepartment}|${matrixPeriodType}|${matrixCustomStartDay}|${matrixCustomEndDay}|${adjustLeavesInReport}`);
            const mxMonthKey = `${matrixYear}-${String(matrixMonth).padStart(2, '0')}`;
            if (mxEntry?.data && Array.isArray(mxEntry.data.rows) && isSameDayMeta && ((mxEntry.computedDate || mxEntry.data.computedDate) === attendanceDate || mxMonthKey < attendanceDate.slice(0, 7))) {
              setMonthlyMatrixData(mxEntry.data);
            }

            const lrEntry = idbMap.get(`${attCacheScopeKey}::team_leave_report|${matrixYear}|${leaveReportDept}`);
            if (lrEntry?.data) setTeamLeaveReportData(lrEntry.data);
          }
        }

        const fullSyncAgeMs = meta?.fullSyncedAt && Number.isFinite(Date.parse(meta.fullSyncedAt))
          ? (Date.now() - Date.parse(meta.fullSyncedAt))
          : Infinity;
        const hasCoreCaches = idbMap.has(`${attCacheScopeKey}::my_requests`)
          && idbMap.has(`${attCacheScopeKey}::history|${historyYear}|${historyMonth}`)
          && (!isHodOrManager || idbMap.has(`${attCacheScopeKey}::hod_requests`));

        if (hasCoreCaches && meta?.syncedAt && meta.date === attendanceDate && fullSyncAgeMs < 24 * 60 * 60 * 1000) {
          // DELTA SYNC MODE: Check only lightweight digest since last sync
          const digest = await getAttendanceDeltaDigest({
            tenantId: effectiveTenantId,
            userCompany,
            email: userEmail,
            sinceIso: meta.syncedAt,
            isHodOrManager
          });

          if (digest?.success && !digest.requiresFullSync) {
            if (!digest.hasChanges) {
              const nextMeta = { ...meta, syncedAt: digest.serverNow };
              await saveAttendanceSyncMeta(attCacheScopeKey, nextMeta);
              setAttLastSyncedAt(digest.serverNow);
              if (!todayRecordRef.current) {
                void fetchTodayAttendance(true, true);
              }
              if (isHodOrManager && activeTab === 'team_report') {
                if (teamReportView === 'DAILY' && teamMasterData?.computedDate !== attendanceDate && (!teamEndDate || teamEndDate >= attendanceDate)) {
                  await fetchTeamMaster(true, true);
                } else if (
                  (teamReportView === 'MONTHLY_MATRIX' || teamReportView === 'MONTHLY_TIMESHEET')
                  && `${matrixYear}-${String(matrixMonth).padStart(2, '0')}` >= attendanceDate.slice(0, 7)
                  && monthlyMatrixData?.computedDate !== attendanceDate
                ) {
                  await fetchTeamMonthlyMatrix(true, true);
                }
              }
              setAttSyncStatus('synced');
              return;
            }

            // Permanently evict changed cache prefixes in IndexedDB + localStorage BEFORE advancing syncedAt
            // so inactive tabs (e.g. Monthly Matrix) NEVER serve stale data after tab switch or F5 reload
            const prefixesToEvict = [];
            const tasks = [];
            if (digest.hasRegularizationChanges) {
              prefixesToEvict.push('my_requests', 'hod_requests');
              attDirtyKeysRef.current.add('my_requests');
              attDirtyKeysRef.current.add('hod_requests');
              tasks.push(fetchMyRequests(true, true));
              if (isHodOrManager) tasks.push(fetchHodRequests(false, true, true));
            }
            if (digest.hasAttendanceChanges) {
              prefixesToEvict.push('history|', 'team_master|', 'team_matrix|');
              attDirtyKeysRef.current.add('history');
              attDirtyKeysRef.current.add('team_master');
              attDirtyKeysRef.current.add('team_matrix');
              lastTeamMasterParamsRef.current = '';
              lastFetchedParamsRef.current = '';
              tasks.push(fetchTodayAttendance(true, true));
              tasks.push(fetchHistory(true, true));
              if (isHodOrManager && activeTab === 'team_report') {
                if (teamReportView === 'DAILY') tasks.push(fetchTeamMaster(true, true));
                else if (teamReportView !== 'LEAVE_LEDGER') tasks.push(fetchTeamMonthlyMatrix(true, true));
              }
            }
            if (digest.hasLeaveChanges) {
              prefixesToEvict.push('my_leaves', 'leave_balance', 'hod_leaves', 'team_leave_report|', 'team_matrix|');
              attDirtyKeysRef.current.add('my_leaves');
              attDirtyKeysRef.current.add('leave_balance');
              attDirtyKeysRef.current.add('hod_leaves');
              attDirtyKeysRef.current.add('team_leave_report');
              attDirtyKeysRef.current.add('team_matrix');
              lastFetchedParamsRef.current = '';
              tasks.push(fetchMyLeaves(true, true));
              tasks.push(fetchLeaveBalance(true, true));
              if (isHodOrManager) {
                tasks.push(fetchHodLeaves(true, true));
                if (activeTab === 'team_report' && teamReportView === 'LEAVE_LEDGER') {
                  tasks.push(fetchTeamLeaveReport(true));
                } else if (activeTab === 'team_report' && teamReportView !== 'DAILY') {
                  tasks.push(fetchTeamMonthlyMatrix(true, true));
                }
              }
            }

            if (prefixesToEvict.length > 0) {
              await evictCacheByPrefixes(Array.from(new Set(prefixesToEvict)));
            }
            if (tasks.length > 0) await Promise.all(tasks);

            const nextMeta = { ...meta, syncedAt: digest.serverNow };
            await saveAttendanceSyncMeta(attCacheScopeKey, nextMeta);
            setAttLastSyncedAt(digest.serverNow);
            setAttSyncStatus('synced');
            return;
          }
        }
      }

      // FULL SYNC MODE (Cold Start / Day Rollover / Empty Cache / > 24h Reconcile / Manual Force Resync)
      // Always permanently evict date-sensitive report caches across IndexedDB & localStorage so stale previous-day data never lingers
      await evictCacheByPrefixes(['history|', 'team_master|', 'team_matrix|', 'team_leave_report|']);
      attDirtyKeysRef.current.add('history');
      attDirtyKeysRef.current.add('team_master');
      attDirtyKeysRef.current.add('team_matrix');
      attDirtyKeysRef.current.add('team_leave_report');
      lastTeamMasterParamsRef.current = '';
      lastFetchedParamsRef.current = '';

      // FULL SYNC MODE (Cold Start / Empty Cache / > 24h Reconcile / Manual Force Resync)
      const syncNow = new Date().toISOString();
      const tasks = [
        fetchTodayAttendance(true, Boolean(silent || todayRecordRef.current)),
        fetchHistory(silent, true),
        fetchTenantShiftPolicy(initialCompany, 'All Branches', forceFull),
        fetchMyRequests(silent, true),
        fetchLeaveBalance(silent, true),
        fetchMyLeaves(silent, true)
      ];
      if (isHodOrManager) {
        tasks.push(fetchHodRequests(false, silent, true));
        tasks.push(fetchHodLeaves(silent, true));
        if (activeTab === 'team_report') {
          if (teamReportView === 'DAILY') tasks.push(fetchTeamMaster(true));
          else if (teamReportView === 'LEAVE_LEDGER') tasks.push(fetchTeamLeaveReport(true));
          else tasks.push(fetchTeamMonthlyMatrix(true));
        }
      }
      await Promise.all(tasks);

      const fullMeta = {
        syncedAt: syncNow,
        fullSyncedAt: syncNow,
        date: attendanceDate
      };
      await saveAttendanceSyncMeta(attCacheScopeKey, fullMeta);
      setAttLastSyncedAt(syncNow);
      setAttSyncStatus('synced');
    } catch (e) {
      console.warn('Attendance delta sync fallback:', e);
      setAttSyncStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'synced');
    } finally {
      attDeltaInFlightRef.current = false;
    }
  }, [
    userEmail, attCacheScopeKey, effectiveTenantId, userCompany, isHodOrManager,
    historyYear, historyMonth, initialCompany, leaveHistoryScope, attendanceDate,
    teamStartDate, teamEndDate, teamMasterDepartment, matrixYear, matrixMonth,
    matrixPeriodType, matrixCustomStartDay, matrixCustomEndDay, adjustLeavesInReport,
    leaveReportDept, adminCompanyFilter, activeTab, teamReportView, fetchMyLeaves, fetchTodayAttendance,
    evictCacheByPrefixes
  ]);

  useEffect(() => {
    attDeltaSyncFnRef.current = runAttendanceDeltaSync;
  }, [runAttendanceDeltaSync]);

  // Initial Load & on workspace/user/date change (LocalDB + Delta Sync)
  useEffect(() => {
    if (!userEmail) return;
    void runAttendanceDeltaSync({ forceFull: false, silent: false });
  }, [userEmail, attCacheScopeKey, attendanceDate]);

  // Monthly history year/month selector change -> LocalDB first, network only if not cached
  useEffect(() => {
    if (!userEmail) return;
    void fetchHistory(false, false);
  }, [historyYear, historyMonth, attCacheScopeKey]);

  // Tab & Sub-filter Switch -> 0ms LocalDB restore first; fetch only if uncached or dirty
  useEffect(() => {
    if (activeTab === 'monthly_logs') {
      void fetchHistory(false, false);
    } else if (activeTab === 'regularization') {
      void fetchMyRequests(true, false);
    } else if (activeTab === 'my_leaves') {
      void fetchMyLeaves(true, false);
      void fetchLeaveBalance(true, false);
    } else if (activeTab === 'hod_approvals') {
      void fetchHodRequests(false, true, false);
      void fetchHodLeaves(true, false);
    } else if (activeTab === 'team_report') {
      if (teamReportView === 'DAILY') {
        void fetchTeamMaster(false);
      } else if (teamReportView === 'LEAVE_LEDGER') {
        void fetchTeamLeaveReport(false);
      } else {
        void fetchTeamMonthlyMatrix(false);
      }
    }
  }, [activeTab, teamReportView, teamDatePreset, teamStartDate, teamEndDate, teamMasterDepartment, matrixYear, matrixMonth, matrixPeriodType, matrixCustomStartDay, matrixCustomEndDay, effectiveTenantId, userCompany, adjustLeavesInReport, leaveReportDept, adminCompanyFilter, effectiveBranchAccess?.scope, attendanceDate]);

  const emitAttendanceRealtimeSync = useCallback((actionType, details = {}) => {
    const payload = {
      actionType,
      tenantId: effectiveTenantId,
      senderEmail: (userEmail || '').toLowerCase(),
      timestamp: Date.now(),
      ...details
    };

    try {
      const ch = attendanceRealtimeChannelRef.current;
      if (ch && ch.state === 'joined') {
        void ch.send({
          type: 'broadcast',
          event: 'attendance_regularization_updated',
          payload
        });
      } else {
        const sb = createClient();
        void sb.channel('crm_attendance_realtime_sync').send({
          type: 'broadcast',
          event: 'attendance_regularization_updated',
          payload
        });
      }
    } catch {}

    try {
      if (typeof BroadcastChannel !== 'undefined') {
        const bc = new BroadcastChannel('crm_attendance_sync');
        bc.postMessage(payload);
        bc.close();
      }
    } catch {}

    try {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('attendance_updated', { detail: { ...payload, fromAttendanceModule: true } }));
      }
    } catch {}
  }, [effectiveTenantId, userEmail]);

  useEffect(() => {
    if (!userEmail) return;
    let debounceTimer = null;
    let channel = null;
    let bc = null;

    const shouldProcessForUser = (targetEmail, targetEmails) => {
      if (isHodOrManager) return true;
      const me = (userEmail || '').toLowerCase().trim();
      if (!me) return false;
      if (Array.isArray(targetEmails) && targetEmails.length > 0) {
        return targetEmails.some(em => String(em || '').toLowerCase().trim() === me);
      }
      if (targetEmail) {
        return String(targetEmail).toLowerCase().trim() === me;
      }
      return true;
    };

    const scheduleSilentRefresh = () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        attendanceSilentRefreshRef.current?.();
      }, 250);
    };

    try {
      const sb = createClient();
      channel = sb
        .channel('crm_attendance_realtime_sync', {
          config: { broadcast: { self: false } }
        })
        .on('broadcast', { event: 'attendance_regularization_updated' }, (msg) => {
          const p = msg?.payload || {};
          if (p.tenantId && effectiveTenantId && p.tenantId !== effectiveTenantId) return;
          if (!shouldProcessForUser(p.targetEmail, p.targetEmails)) return;
          scheduleSilentRefresh();
        })
        .on('postgres_changes', {
          event: '*',
          schema: 'public',
          table: 'attendance_regularization_requests'
        }, (payload) => {
          const row = payload?.new || payload?.old || {};
          if (row.tenant_id && effectiveTenantId && row.tenant_id !== effectiveTenantId) return;
          if (!shouldProcessForUser(row.email)) return;
          scheduleSilentRefresh();
        })
        .on('postgres_changes', {
          event: '*',
          schema: 'public',
          table: 'attendance_records'
        }, (payload) => {
          const row = payload?.new || payload?.old || {};
          if (row.tenant_id && effectiveTenantId && row.tenant_id !== effectiveTenantId) return;
          if (!shouldProcessForUser(row.email)) return;
          scheduleSilentRefresh();
        })
        .on('postgres_changes', {
          event: '*',
          schema: 'public',
          table: 'employee_leaves'
        }, (payload) => {
          const row = payload?.new || payload?.old || {};
          if (row.tenant_id && effectiveTenantId && row.tenant_id !== effectiveTenantId) return;
          if (!shouldProcessForUser(row.email)) return;
          scheduleSilentRefresh();
        })
        .subscribe();

      attendanceRealtimeChannelRef.current = channel;
    } catch (err) {
      console.warn('Attendance realtime subscription unavailable:', err);
    }

    try {
      if (typeof BroadcastChannel !== 'undefined') {
        bc = new BroadcastChannel('crm_attendance_sync');
        bc.onmessage = (event) => {
          const p = event?.data || {};
          if (p.tenantId && effectiveTenantId && p.tenantId !== effectiveTenantId) return;
          if (!shouldProcessForUser(p.targetEmail, p.targetEmails)) return;
          scheduleSilentRefresh();
        };
      }
    } catch {}

    const handleExternalAttendanceEvent = (e) => {
      if (e?.detail?.fromAttendanceModule) return;
      scheduleSilentRefresh();
      emitAttendanceRealtimeSync('EXTERNAL_ATTENDANCE_UPDATED', { targetEmail: userEmail });
    };

    const handleVisibilityOrFocus = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setAttSyncStatus('offline');
        return;
      }
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        void attDeltaSyncFnRef.current?.({ forceFull: false, silent: true });
      }, 250);
    };

    const handleOfflineStatus = () => {
      setAttSyncStatus('offline');
    };

    window.addEventListener('attendance_updated', handleExternalAttendanceEvent);
    window.addEventListener('focus', handleVisibilityOrFocus);
    window.addEventListener('online', handleVisibilityOrFocus);
    window.addEventListener('offline', handleOfflineStatus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    const heartbeat = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        void attDeltaSyncFnRef.current?.({ forceFull: false, silent: true });
      }
    }, 25000);

    return () => {
      clearTimeout(debounceTimer);
      clearInterval(heartbeat);
      window.removeEventListener('attendance_updated', handleExternalAttendanceEvent);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('online', handleVisibilityOrFocus);
      window.removeEventListener('offline', handleOfflineStatus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      if (bc) {
        try { bc.close(); } catch {}
      }
      if (channel) {
        if (attendanceRealtimeChannelRef.current === channel) {
          attendanceRealtimeChannelRef.current = null;
        }
        try {
          const sb = createClient();
          void sb.removeChannel(channel);
        } catch {}
      }
    };
  }, [userEmail, effectiveTenantId, isHodOrManager, emitAttendanceRealtimeSync]);

  // Handle Punch In click — instant 1-click reaction, show confirm popup first & pre-warm GPS
  const handlePunchIn = () => {
    if (punchInFlightRef.current === attendanceScope || punchingIn) return;
    if (allowMultiPunch) {
      if (todayRecord?.in_time && !todayRecord?.out_time) return; // already active
    } else {
      if (todayRecord?.in_time) return; // strict 1-time
    }
    preWarmGPSLocation();
    setPunchConfirm('IN');
  };

  // Handle Punch Out click — instant 1-click reaction, show confirm popup first & pre-warm GPS
  const handlePunchOut = () => {
    if (punchInFlightRef.current === attendanceScope || punchingOut || !todayRecord?.in_time || todayRecord?.out_time) return;
    preWarmGPSLocation();
    setPunchConfirm('OUT');
  };

  // A punch is shown as registered only after cloud/offline storage confirms it.
  const saveOfflinePunch = async (type, record, location, scope) => {
    const check = canPerformOfflineAction('attendancePunch');
    if (!check.allowed) {
      if (scope === attendanceScopeRef.current) setPunchError(check.reason);
      return false;
    }
    try {
      const queued = await enqueueOfflineAction('create', 'attendance', {
        email: normalizedAttendanceEmail,
        userId,
        empName: userName,
        tenant_id: effectiveTenantId,
        attendance_date: record.attendance_date,
        ...(type === 'IN' ? { in_time: record.in_time, in_location: location, in_method: location.startsWith('GPS') ? 'GPS_PUNCH' : 'WEB_PUNCH' }
          : { out_time: record.out_time, out_location: location, out_method: location.startsWith('GPS') ? 'GPS_PUNCH' : 'WEB_PUNCH', total_working_minutes: record.total_working_minutes }),
        status: record.status,
        remarks: record.remarks
      });
      if (!queued) throw new Error('Offline storage could not confirm this punch.');
      updateTodayRecord({ ...record, _offlinePending: type }, scope);
      if (scope === attendanceScopeRef.current) setPunchMessage('⚡ Punch saved on this device. Server sync pending.');
      return true;
    } catch (error) {
      console.error('Attendance offline save failed:', error);
      if (scope === attendanceScopeRef.current) setPunchError('Punch save nahi hua. Network/storage check karke dobara try karein.');
      return false;
    }
  };

  /**
   * Shared, fast GPS/location resolver across Punch In & Punch Out.
   * Honors 3-tier policy: ATTENDANCE_ONLY (0ms), LIVE_TRACKING (mandatory real GPS / background),
   * and PUNCH_ONLY (fast cached GPS or non-denied indoor fallback without repeated 5s stalls).
   */
  const resolvePunchGpsLocation = async (userTrackingPolicy) => {
    if (userTrackingPolicy === 'ATTENDANCE_ONLY') {
      return { ok: true, location: 'Office Web Terminal' };
    }

    const denied = await checkGeolocationDeniedFast();
    if (denied) {
      gpsCacheRef.current = { location: null, timestamp: 0, isFallback: false };
      if (userTrackingPolicy === 'LIVE_TRACKING') {
        setShowLiveTrackingPermissionModal(true);
        return {
          ok: false,
          error: '🚗 Live Tracking (Field Force) ke liye Location permission anivarya hai. Kripya Phone Settings me "Allow all the time" allow karein.'
        };
      }
      return {
        ok: false,
        error: 'Office/Plant Punch ke liye Location permission zaroori hai. Kripya location access allow karein ("While using the app" ya "Only this time").'
      };
    }

    const nowTs = Date.now();

    if (userTrackingPolicy === 'LIVE_TRACKING') {
      const isNative = typeof window !== 'undefined' && Boolean(window.Capacitor?.isNativePlatform?.());
      if (isNative) {
        const perm = await checkFieldTrackerBackgroundPermission();
        if (!perm.hasBg) {
          setShowLiveTrackingPermissionModal(true);
          return {
            ok: false,
            error: '🚗 Live Tracking (Field Force) ke liye Phone Settings me Location permission ko "Allow all the time" karna anivarya hai.'
          };
        }
      }

      // Use real GPS cached within last 2 minutes immediately (0ms) — never accept indoor fallback here
      if (
        gpsCacheRef.current.location &&
        !gpsCacheRef.current.isFallback &&
        gpsCacheRef.current.location.startsWith('GPS') &&
        (nowTs - gpsCacheRef.current.timestamp) < 120000
      ) {
        return { ok: true, location: gpsCacheRef.current.location };
      }

      try {
        let gps = gpsPreWarmPromiseRef.current ? await gpsPreWarmPromiseRef.current : null;
        if (!gps?.success && !(gps?.isPermissionDenied || gps?.errorCode === 1)) {
          // Fast fused/network GPS fix (<=1800ms) instead of 5000ms high-accuracy satellite stall
          gps = await getCurrentGPSLocation({ timeout: 1800, enableHighAccuracy: false, maximumAge: 180000 });
        }
        if (gps?.success) {
          const locStr = `GPS (${gps.latitude.toFixed(4)}, ${gps.longitude.toFixed(4)})`;
          gpsCacheRef.current = { location: locStr, timestamp: Date.now(), isFallback: false };
          return { ok: true, location: locStr };
        }
      } catch {}

      setShowLiveTrackingPermissionModal(true);
      return {
        ok: false,
        error: '🚗 Live Tracking (Field Force) ke liye Location permission anivarya hai. Kripya Phone Settings me "Allow all the time" allow karein.'
      };
    }

    // Tier 2: PUNCH_ONLY (Office/Plant) — "dont allow pr kam na kare baki sab pr kam kare"
    if (gpsCacheRef.current.location) {
      const ttl = gpsCacheRef.current.isFallback ? 60000 : 300000;
      if ((nowTs - gpsCacheRef.current.timestamp) < ttl) {
        return { ok: true, location: gpsCacheRef.current.location };
      }
    }

    try {
      let gps = gpsPreWarmPromiseRef.current ? await gpsPreWarmPromiseRef.current : null;
      if (!gps) {
        gps = await getCurrentGPSLocation({ timeout: 1500, enableHighAccuracy: false, maximumAge: 300000 });
      }
      if (gps?.success) {
        const locStr = `GPS (${gps.latitude.toFixed(4)}, ${gps.longitude.toFixed(4)})`;
        gpsCacheRef.current = { location: locStr, timestamp: Date.now(), isFallback: false };
        return { ok: true, location: locStr };
      }
      if (gps?.isPermissionDenied || gps?.errorCode === 1) {
        gpsCacheRef.current = { location: null, timestamp: 0, isFallback: false };
        return {
          ok: false,
          error: 'Office/Plant Punch ke liye Location permission zaroori hai. Kripya location access allow karein ("While using the app" ya "Only this time").'
        };
      }
      const fallbackLoc = 'Office/Plant Punch (Indoor GPS)';
      gpsCacheRef.current = { location: fallbackLoc, timestamp: Date.now(), isFallback: true };
      return { ok: true, location: fallbackLoc };
    } catch {
      const fallbackLoc = 'Office/Plant Punch (Indoor GPS)';
      gpsCacheRef.current = { location: fallbackLoc, timestamp: Date.now(), isFallback: true };
      return { ok: true, location: fallbackLoc };
    }
  };

  const handleConfirmedPunchIn = async () => {
    setPunchConfirm(null);
    if (punchInFlightRef.current === attendanceScope) return;
    if (allowMultiPunch) {
      if (todayRecordRef.current?.in_time && !todayRecordRef.current?.out_time) return;
    } else {
      if (todayRecordRef.current?.in_time) return;
    }
    const scope = attendanceScope;
    const isCurrent = () => scope === attendanceScopeRef.current;
    punchInFlightRef.current = scope;
    ++todayLoadRef.current;
    setLoadingToday(false);
    setPunchingIn(true);
    setPunchError(null);
    setPunchMessage(null);
    playInstantChime('in');

    const inDate = new Date();
    const evaluation = evaluateMorningInPunch(inDate, shortLeaveUsage, userName, activePunchShift || tenantShiftPolicy);
    const offlineRecord = {
      id: `temp-${Date.now()}`,
      tenant_id: effectiveTenantId,
      emp_name: userName,
      email: normalizedAttendanceEmail,
      attendance_date: attendanceDate,
      in_time: inDate.toISOString(),
      out_time: null,
      total_working_minutes: 0,
      status: evaluation.status,
      short_leave_type: evaluation.short_leave_type,
      is_grace_applied: evaluation.is_grace_applied,
      shift_name: activePunchShift.shift_name || null,
      remarks: evaluation.remarks
    };
    let accepted = null;
    let punchLocation = 'Office Web Terminal';
    try {
      if (!navigator.onLine) {
        if (await saveOfflinePunch('IN', offlineRecord, punchLocation, scope)) accepted = offlineRecord;
        return;
      }
      // Resolve Attendance & Field GPS Policy (ATTENDANCE_ONLY | PUNCH_ONLY | LIVE_TRACKING)
      const gpsResult = await resolvePunchGpsLocation(moduleAccess?.tracking_policy || 'PUNCH_ONLY');
      if (!gpsResult.ok) {
        setPunchingIn(false);
        setLoadingToday(false);
        setPunchError(gpsResult.error);
        return;
      }
      punchLocation = gpsResult.location;

      const res = await punchIn({
        email: userEmail,
        userId,
        empName: userName,
        userCompany,
        shiftName: activePunchShift.shift_name || null,
        location: punchLocation,
        method: punchLocation.startsWith('GPS') ? 'GPS_PUNCH' : 'WEB_PUNCH',
        tenantId: effectiveTenantId,
        branchCode: effectiveBranchAccess?.primaryBranchCode || null,
        branchName: effectiveBranchAccess?.primaryBranchName || null
      });
      if (!isCurrent()) return;
      if (res.success) {
        setPunchMessage(res.message);
        if (res.data) {
          updateTodayRecord(res.data, scope);
          accepted = res.data;
        }
        if (res.monthlyUsage) setShortLeaveUsage(res.monthlyUsage);
        fetchHistory(true, true); // Refresh monthly history & update LocalDB
        emitAttendanceRealtimeSync('PUNCH_IN', { targetEmail: userEmail });
        try {
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('crm_attendance_changed', { detail: { type: 'IN', record: res.data } }));
          }
        } catch {}
      } else {
        if (res.alreadyPunched && res.data) {
          updateTodayRecord(res.data, scope);
          setPunchMessage(res.error);
        } else {
          setPunchError(res.error);
        }
      }
    } catch (err) {
      console.warn('Network punch-in failed, queueing offline:', err);
      const msg = String(err?.message || '');
      const isDeploymentError = msg.includes('Failed to find Server Action') || msg.includes('older or newer deployment');
      const isNetworkFailure = (typeof navigator !== 'undefined' && !navigator.onLine) ||
        (!isDeploymentError && (err?.name === 'TypeError' || /failed to fetch|network\s*error|load\s*failed|fetch failed|network request failed/i.test(msg)));

      if (isNetworkFailure && isCurrent()
        && await saveOfflinePunch('IN', offlineRecord, punchLocation, scope)) accepted = offlineRecord;
      else {
        if (isDeploymentError) {
          setPunchError('Naya update aaya hai. Kripya page refresh (Ctrl + Shift + R) karein aur Punch In karein.');
        } else {
          setPunchError(err?.message ? `Punch In error: ${err.message}` : 'Punch In confirm nahi ho saka. Status dobara verify karein.');
        }
      }
    } finally {
      if (punchInFlightRef.current === scope) punchInFlightRef.current = false;
      setPunchingIn(false);
      if (isCurrent()) {
        if (accepted) {
          const voiceMsg = evaluation.voiceMessageEnglish || `Punch In successful. Welcome, ${userName || 'User'}!`;
          speakHumanFemaleAnnouncement(voiceMsg);
        }
        if (!accepted && navigator.onLine) fetchTodayAttendance();
      }
    }
  };

  const handleConfirmedPunchOut = async () => {
    setPunchConfirm(null);
    if (punchInFlightRef.current === attendanceScope || !todayRecordRef.current?.in_time || todayRecordRef.current?.out_time) return;
    const scope = attendanceScope;
    const isCurrent = () => scope === attendanceScopeRef.current;
    punchInFlightRef.current = scope;
    ++todayLoadRef.current;
    setLoadingToday(false);
    setPunchingOut(true);
    setPunchError(null);
    setPunchMessage(null);
    playInstantChime('out');

    const outDate = new Date();
    const evaluation = evaluateEveningOutPunch(outDate, todayRecord?.in_time, todayRecord, shortLeaveUsage, userName, activePunchShift || tenantShiftPolicy);
    const offlineRecord = {
      ...todayRecordRef.current,
      out_time: outDate.toISOString(),
      total_working_minutes: evaluation.total_working_minutes,
      status: evaluation.status,
      short_leave_type: evaluation.short_leave_type,
      remarks: evaluation.remarks
    };
    let accepted = false;
    let punchLocation = 'Office Web Terminal';
    try {
      if (!navigator.onLine) {
        accepted = await saveOfflinePunch('OUT', offlineRecord, punchLocation, scope);
        return;
      }
      // Resolve Attendance & Field GPS Policy (ATTENDANCE_ONLY | PUNCH_ONLY | LIVE_TRACKING)
      const gpsResultOut = await resolvePunchGpsLocation(moduleAccess?.tracking_policy || 'PUNCH_ONLY');
      if (!gpsResultOut.ok) {
        setPunchingOut(false);
        setLoadingToday(false);
        setPunchError(gpsResultOut.error);
        return;
      }
      punchLocation = gpsResultOut.location;
      const res = await punchOut({
        email: userEmail,
        userId,
        empName: userName,
        userCompany,
        location: punchLocation,
        method: punchLocation.startsWith('GPS') ? 'GPS_PUNCH' : 'WEB_PUNCH',
        tenantId: effectiveTenantId,
        branchCode: effectiveBranchAccess?.primaryBranchCode || null,
        branchName: effectiveBranchAccess?.primaryBranchName || null
      });
      if (!isCurrent()) return;
      if (res.success) {
        setPunchMessage(res.message);
        if (res.data) {
          updateTodayRecord(res.data, scope);
          accepted = true;
        }
        if (res.monthlyUsage) setShortLeaveUsage(res.monthlyUsage);
        fetchHistory(true, true); // Refresh monthly history & update LocalDB
        emitAttendanceRealtimeSync('PUNCH_OUT', { targetEmail: userEmail });
        try {
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('crm_attendance_changed', { detail: { type: 'OUT', record: res.data } }));
          }
        } catch {}
      } else {
        if (res.alreadyPunchedOut && res.data) {
          updateTodayRecord(res.data, scope);
          setPunchMessage(res.error);
        } else {
          setPunchError(res.error);
        }
      }
    } catch (err) {
      console.warn('Network punch-out failed, queueing offline:', err);
      const msg = String(err?.message || '');
      const isDeploymentError = msg.includes('Failed to find Server Action') || msg.includes('older or newer deployment');
      const isNetworkFailure = (typeof navigator !== 'undefined' && !navigator.onLine) ||
        (!isDeploymentError && (err?.name === 'TypeError' || /failed to fetch|network\s*error|load\s*failed|fetch failed|network request failed/i.test(msg)));

      if (isNetworkFailure && isCurrent()) accepted = await saveOfflinePunch('OUT', offlineRecord, punchLocation, scope);
      else {
        if (isDeploymentError) {
          setPunchError('Naya update aaya hai. Kripya page refresh (Ctrl + Shift + R) karein aur Punch Out karein.');
        } else {
          setPunchError(err?.message ? `Punch Out error: ${err.message}` : 'Punch Out confirm nahi ho saka. Status dobara verify karein.');
        }
      }
    } finally {
      if (punchInFlightRef.current === scope) punchInFlightRef.current = false;
      setPunchingOut(false);
      if (isCurrent()) {
        if (accepted) {
          const voiceMsg = evaluation.voiceMessageEnglish || `Punch Out successful. Thank you, ${userName || 'User'}!`;
          speakHumanFemaleAnnouncement(voiceMsg);
        }
        if (!accepted && navigator.onLine) fetchTodayAttendance();
      }
    }
  };

  // Open Regularization modal pre-filled for a specific date
  const handleOpenRegularizeForDate = (dateStr, existingRow = null) => {
    setApplyForm({
      attendanceDate: dateStr || getTodayDateString(),
      requestType: existingRow?.in_time && !existingRow?.out_time ? 'MISSED_OUT' : (!existingRow?.in_time && existingRow?.out_time ? 'MISSED_IN' : 'BOTH'),
      requestedInTime: existingRow?.in_time ? formatTimeIST(existingRow.in_time, { hour12: false, hour: '2-digit', minute: '2-digit' }) : '09:00',
      requestedOutTime: existingRow?.out_time ? formatTimeIST(existingRow.out_time, { hour12: false, hour: '2-digit', minute: '2-digit' }) : '18:30',
      reasonType: 'Forgot to Punch In / Out',
      reasonDetails: '',
      assignedHodEmail: '',
      assignedHodName: ''
    });
    setApplyError(null);
    setApplySuccess(null);
    setShowApplyModal(true);
  };

  // Submit Regularization Form
  const handleSubmitRegularization = async (e) => {
    e.preventDefault();
    if (!applyForm.reasonDetails || applyForm.reasonDetails.trim() === '') {
      setApplyError('Please provide explanation / remarks for the missing punch.');
      return;
    }
    setApplying(true);
    setApplyError(null);
    setApplySuccess(null);

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      const check = canPerformOfflineAction('attendanceRegularization');
      if (!check.allowed) {
        setApplyError(check.reason);
        setApplying(false);
        return;
      }
      const regPayload = {
        id: `local_reg_${Date.now()}`,
        email: userEmail,
        userId,
        empName: userName,
        attendanceDate: applyForm.attendanceDate,
        requestType: applyForm.requestType,
        requestedInTime: applyForm.requestedInTime,
        requestedOutTime: applyForm.requestedOutTime,
        reasonType: applyForm.reasonType,
        reasonDetails: applyForm.reasonDetails,
        assignedHodEmail: applyForm.assignedHodEmail,
        assignedHodName: applyForm.assignedHodName,
        status: 'PENDING',
        created_at: new Date().toISOString()
      };
      await enqueueOfflineAction('create', 'attendance_regularize', regPayload);
      setMyRequests(prev => [regPayload, ...prev]);
      setApplySuccess('⚡ Offline Mode: Missing punch request saved to device! Will sync when internet is connected.');
      setTimeout(() => {
        setShowApplyModal(false);
        setApplySuccess(null);
      }, 2000);
      setApplying(false);
      return;
    }

    try {
      const res = await applyMissingAttendance({
        email: userEmail,
        userId,
        empName: userName,
        attendanceDate: applyForm.attendanceDate,
        requestType: applyForm.requestType,
        requestedInTime: applyForm.requestedInTime,
        requestedOutTime: applyForm.requestedOutTime,
        reasonType: applyForm.reasonType,
        reasonDetails: applyForm.reasonDetails,
        assignedHodEmail: applyForm.assignedHodEmail,
        assignedHodName: applyForm.assignedHodName,
        tenantId: effectiveTenantId
      });

      if (res.success) {
        setApplySuccess(res.message);
        fetchMyRequests(true, true);
        if (isHodOrManager) fetchHodRequests(false, true, true);
        emitAttendanceRealtimeSync('REGULARIZATION_APPLIED', {
          targetEmail: userEmail,
          attendanceDate: applyForm.attendanceDate
        });
        setTimeout(() => {
          setShowApplyModal(false);
          setApplySuccess(null);
        }, 1800);
      } else {
        setApplyError(res.error);
      }
    } catch (err) {
      console.warn('Network applyMissingAttendance failed, checking offline fallback:', err);
      const check = canPerformOfflineAction('attendanceRegularization');
      if (check.allowed) {
        const regPayload = {
          id: `local_reg_${Date.now()}`,
          email: userEmail,
          userId,
          empName: userName,
          attendanceDate: applyForm.attendanceDate,
          requestType: applyForm.requestType,
          requestedInTime: applyForm.requestedInTime,
          requestedOutTime: applyForm.requestedOutTime,
          reasonType: applyForm.reasonType,
          reasonDetails: applyForm.reasonDetails,
          assignedHodEmail: applyForm.assignedHodEmail,
          assignedHodName: applyForm.assignedHodName,
          status: 'PENDING',
          created_at: new Date().toISOString()
        };
        await enqueueOfflineAction('create', 'attendance_regularize', regPayload);
        setMyRequests(prev => [regPayload, ...prev]);
        setApplySuccess('⚡ Network Issue: Missing punch request saved to device! Will sync automatically.');
        setTimeout(() => {
          setShowApplyModal(false);
          setApplySuccess(null);
        }, 2000);
      } else {
        setApplyError(err.message);
      }
    } finally {
      setApplying(false);
    }
  };

  // Handle HOD Approve or Reject
  const handleExecuteHodAction = async () => {
    if (!actionModal) return;
    setProcessingAction(true);

    try {
      if (actionModal.type === 'APPROVE') {
        const res = await approveRegularizationRequest({
          requestId: actionModal.request.id,
          actionByName: userName,
          actionByEmail: userEmail,
          actionRemarks: actionRemarks || 'Approved',
          tenantId: effectiveTenantId
        });
        if (res.success) {
          const reqEmail = actionModal.request?.email || '';
          const reqId = actionModal.request?.id;
          setActionModal(null);
          setActionRemarks('');
          fetchHodRequests(false, true, true);
          fetchHistory(true, true);
          fetchTodayAttendance(true, true);
          lastTeamMasterParamsRef.current = '';
          lastFetchedParamsRef.current = '';
          if (activeTab === 'team_report') {
            if (teamReportView === 'DAILY') fetchTeamMaster(true);
            else if (teamReportView !== 'LEAVE_LEDGER') fetchTeamMonthlyMatrix(true);
          }
          emitAttendanceRealtimeSync('REGULARIZATION_APPROVED', {
            targetEmail: reqEmail,
            requestId: reqId
          });
        } else {
          alert('Approval error: ' + res.error);
        }
      } else if (actionModal.type === 'REJECT') {
        if (!actionRemarks || actionRemarks.trim() === '') {
          alert('Please enter reason for rejection.');
          setProcessingAction(false);
          return;
        }
        const res = await rejectRegularizationRequest({
          requestId: actionModal.request.id,
          actionByName: userName,
          actionByEmail: userEmail,
          actionRemarks,
          tenantId: effectiveTenantId
        });
        if (res.success) {
          const reqEmail = actionModal.request?.email || '';
          const reqId = actionModal.request?.id;
          setActionModal(null);
          setActionRemarks('');
          fetchHodRequests(false, true, true);
          emitAttendanceRealtimeSync('REGULARIZATION_REJECTED', {
            targetEmail: reqEmail,
            requestId: reqId
          });
        } else {
          alert('Rejection error: ' + res.error);
        }
      }
    } catch (err) {
      alert('Action error: ' + err.message);
    } finally {
      setProcessingAction(false);
    }
  };

  // Toggle selection for a single request
  const toggleSelectHodRequest = (reqId) => {
    setSelectedHodRequests(prev => {
      const next = new Set(prev);
      if (next.has(reqId)) next.delete(reqId);
      else next.add(reqId);
      return next;
    });
  };

  // Select all or deselect all pending requests
  const toggleSelectAllPendingRequests = () => {
    const pendingIds = filteredHodRequests.filter(r => r.status === 'PENDING').map(r => r.id);
    if (pendingIds.length > 0 && pendingIds.every(id => selectedHodRequests.has(id))) {
      setSelectedHodRequests(new Set());
    } else {
      setSelectedHodRequests(new Set(pendingIds));
    }
  };

  // Instant Single Approve
  const handleSingleApprove = async (request) => {
    try {
      setProcessingAction(true);
      const res = await approveRegularizationRequest({
        requestId: request.id,
        actionByName: userName,
        actionByEmail: userEmail,
        actionRemarks: 'Approved by HOD',
        tenantId: effectiveTenantId
      });
      if (res.success) {
        speakHumanFemaleAnnouncement(`Approved regularization for ${request.emp_name}`);
        fetchHodRequests(false, true, true);
        fetchHistory(true, true);
        fetchTodayAttendance(true, true);
        lastTeamMasterParamsRef.current = '';
        lastFetchedParamsRef.current = '';
        if (activeTab === 'team_report') {
          if (teamReportView === 'DAILY') fetchTeamMaster(true);
          else if (teamReportView !== 'LEAVE_LEDGER') fetchTeamMonthlyMatrix(true);
        }
        emitAttendanceRealtimeSync('REGULARIZATION_APPROVED', {
          targetEmail: request.email,
          requestId: request.id
        });
        if (selectedHodRequests.has(request.id)) {
          setSelectedHodRequests(prev => {
            const next = new Set(prev);
            next.delete(request.id);
            return next;
          });
        }
      } else {
        alert('Approval error: ' + res.error);
      }
    } catch (err) {
      alert('Action error: ' + err.message);
    } finally {
      setProcessingAction(false);
    }
  };

  // Bulk Process Action (Approve / Reject)
  const handleProcessBulkHodAction = async () => {
    const ids = Array.from(selectedHodRequests);
    if (ids.length === 0) return;

    setBulkActionLoading(true);
    try {
      if (bulkActionModal.type === 'APPROVE') {
        const res = await bulkApproveRegularizationRequests({
          requestIds: ids,
          actionByName: userName,
          actionByEmail: userEmail,
          actionRemarks: bulkRemarks || 'Bulk Approved by HOD',
          tenantId: effectiveTenantId
        });
        if (res.success) {
          const targetEmails = ids
            .map(id => hodRequests.find(r => r.id === id)?.email)
            .filter(Boolean);
          speakHumanFemaleAnnouncement(`Batch approved ${res.approvedCount} requests`);
          setBulkActionModal(null);
          setBulkRemarks('');
          setSelectedHodRequests(new Set());
          fetchHodRequests(false, true, true);
          fetchHistory(true, true);
          fetchTodayAttendance(true, true);
          lastTeamMasterParamsRef.current = '';
          lastFetchedParamsRef.current = '';
          if (activeTab === 'team_report') {
            if (teamReportView === 'DAILY') fetchTeamMaster(true);
            else if (teamReportView !== 'LEAVE_LEDGER') fetchTeamMonthlyMatrix(true);
          }
          emitAttendanceRealtimeSync('REGULARIZATION_BULK_APPROVED', {
            targetEmails,
            requestIds: ids
          });
        } else {
          alert('Bulk approval error: ' + (res.error || res.errors?.join('\n')));
        }
      } else if (bulkActionModal.type === 'REJECT') {
        if (!bulkRemarks || bulkRemarks.trim() === '') {
          alert('Please enter reason for batch rejection.');
          setBulkActionLoading(false);
          return;
        }
        const res = await bulkRejectRegularizationRequests({
          requestIds: ids,
          actionByName: userName,
          actionByEmail: userEmail,
          actionRemarks: bulkRemarks,
          tenantId: effectiveTenantId
        });
        if (res.success) {
          const targetEmails = ids
            .map(id => hodRequests.find(r => r.id === id)?.email)
            .filter(Boolean);
          setBulkActionModal(null);
          setBulkRemarks('');
          setSelectedHodRequests(new Set());
          fetchHodRequests(false, true, true);
          emitAttendanceRealtimeSync('REGULARIZATION_BULK_REJECTED', {
            targetEmails,
            requestIds: ids
          });
        } else {
          alert('Bulk rejection error: ' + (res.error || res.errors?.join('\n')));
        }
      }
    } catch (err) {
      alert('Bulk action error: ' + err.message);
    } finally {
      setBulkActionLoading(false);
    }
  };

  // Filter HOD Requests (Instant 0ms in-memory filtering by Status Tab and Search Query)
  const filteredHodRequests = useMemo(() => {
    return (hodRequests || []).filter(r => {
      // 1. Status Tab Filter
      if (hodStatusFilter && hodStatusFilter !== 'ALL' && r.status !== hodStatusFilter) {
        return false;
      }
      // 2. Search Query Filter
      if (!hodSearchQuery) return true;
      const q = hodSearchQuery.toLowerCase();
      return (
        r.emp_name?.toLowerCase().includes(q) ||
        r.email?.toLowerCase().includes(q) ||
        r.department?.toLowerCase().includes(q) ||
        r.reason_type?.toLowerCase().includes(q) ||
        r.attendance_date?.includes(q) ||
        r.action_by_name?.toLowerCase().includes(q) ||
        r.action_remarks?.toLowerCase().includes(q)
      );
    });
  }, [hodRequests, hodStatusFilter, hodSearchQuery]);

  // Dynamic punch count statistics for dropdown labels
  const matrixPunchCounts = useMemo(() => {
    const rows = monthlyMatrixData?.rows || [];
    let active = 0;
    rows.forEach(r => {
      const hasPunch = (r.summary?.totalMinutesWorked || 0) > 0 ||
        (r.summary?.totalPresent || 0) > 0 ||
        (r.summary?.totalHalfDays || 0) > 0 ||
        (r.summary?.totalShortLeaves || 0) > 0 ||
        (r.days || []).some(d => {
          const code = typeof d?.code === 'string' ? d.code : '';
          return code === 'P' || code === 'HD' || code === 'PR' || code === 'R' || code.startsWith('SL') || code === 'WO-P' || code === 'H-P' || (d?.record && (d.record.in_time || d.record.out_time || (d.record.total_working_minutes || 0) > 0));
        });
      if (hasPunch) active++;
    });
    return {
      total: rows.length,
      active,
      inactive: rows.length - active
    };
  }, [monthlyMatrixData?.rows]);

  const dailyPunchCounts = useMemo(() => {
    const records = teamMasterData?.records || [];
    let active = 0;
    records.forEach(r => {
      const hasPunch = Boolean(
        r.in_time ||
        r.out_time ||
        (r.total_working_minutes || 0) > 0 ||
        r.is_regularized ||
        ['PRESENT', 'LATE', 'HALF_DAY', 'REGULARIZED', 'SHORT_LEAVE'].includes((r.status || '').toUpperCase())
      );
      if (hasPunch) active++;
    });
    return {
      total: records.length,
      active,
      inactive: records.length - active
    };
  }, [teamMasterData?.records]);

  // Filter Team Master Records (Daily)
  const filteredTeamRecords = useMemo(() => {
    return (teamMasterData.records || []).filter(r => {
      if (teamSearchQuery) {
        const q = teamSearchQuery.toLowerCase();
        const matches = (
          r.emp_name?.toLowerCase().includes(q) ||
          r.email?.toLowerCase().includes(q) ||
          r.emp_code?.toLowerCase().includes(q) ||
          r.department?.toLowerCase().includes(q) ||
          r.status?.toLowerCase().includes(q)
        );
        if (!matches) return false;
      }

      if (attendanceFilterMode !== 'ALL') {
        const hasPunch = Boolean(
          r.in_time ||
          r.out_time ||
          (r.total_working_minutes || 0) > 0 ||
          r.is_regularized ||
          ['PRESENT', 'LATE', 'HALF_DAY', 'REGULARIZED', 'SHORT_LEAVE'].includes((r.status || '').toUpperCase())
        );
        if (attendanceFilterMode === 'ACTIVE_PUNCH_ONLY' && !hasPunch) return false;
        if (attendanceFilterMode === 'NO_PUNCH_ONLY' && hasPunch) return false;
      }

      return true;
    });
  }, [teamMasterData.records, teamSearchQuery, attendanceFilterMode]);

  // Dynamic KPI Summary for Team Attendance based on search and filters
  const teamFilteredSummary = useMemo(() => {
    const list = filteredTeamRecords || [];
    let present = 0;
    let late = 0;
    let halfDay = 0;
    let absent = 0;
    let regularized = 0;
    let weekOff = 0;
    let lwp = 0;
    let cpl = 0;

    list.forEach(r => {
      const rem = (r.remarks || '').toLowerCase();
      if (r.status === 'LWP' || rem.includes('[lwp]') || rem.includes('leave without pay') || rem.includes('lwp')) {
        lwp += 1;
      } else if (r.status === 'CPL' || rem.includes('[cpl]') || rem.includes('compensatory') || rem.includes('comp off') || rem.includes('cpl')) {
        cpl += 1;
      } else if (r.status === 'WEEK_OFF' || r.status === 'WO' || rem.includes('[week_off]') || rem.includes('paid week off') || rem.includes('week off')) {
        weekOff += 1;
      } else if (r.status === 'PRESENT') {
        present += 1;
      } else if (r.status === 'LATE') {
        late += 1;
      } else if (r.status === 'HALF_DAY') {
        halfDay += 1;
      } else if (r.status === 'ABSENT' || r.status === 'MISSED_PUNCH') {
        absent += 1;
      } else if (r.is_regularized || r.status === 'REGULARIZED') {
        regularized += 1;
      }
    });

    return {
      totalRecords: list.length,
      totalEmployees: new Set(list.map(r => r.email)).size,
      totalPresent: present,
      totalLate: late,
      totalHalfDay: halfDay,
      totalAbsent: absent,
      totalRegularized: regularized,
      totalWeekOff: weekOff,
      totalLwp: lwp,
      totalCpl: cpl
    };
  }, [filteredTeamRecords]);

  // Filter Monthly Matrix Records
  const filteredMatrixRows = useMemo(() => {
    return (monthlyMatrixData?.rows || []).filter(r => {
      if (teamSearchQuery) {
        const q = teamSearchQuery.toLowerCase();
        const matches = (
          r.emp_name?.toLowerCase().includes(q) ||
          r.email?.toLowerCase().includes(q) ||
          r.emp_id?.toLowerCase().includes(q) ||
          r.department?.toLowerCase().includes(q)
        );
        if (!matches) return false;
      }

      if (attendanceFilterMode !== 'ALL') {
        const hasPunch = (r.summary?.totalMinutesWorked || 0) > 0 ||
          (r.summary?.totalPresent || 0) > 0 ||
          (r.summary?.totalHalfDays || 0) > 0 ||
          (r.summary?.totalShortLeaves || 0) > 0 ||
          (r.days || []).some(d => {
            const code = typeof d?.code === 'string' ? d.code : '';
            return code === 'P' || code === 'HD' || code === 'PR' || code === 'R' || code.startsWith('SL') || code === 'WO-P' || code === 'H-P' || (d?.record && (d.record.in_time || d.record.out_time || (d.record.total_working_minutes || 0) > 0));
          });
        if (attendanceFilterMode === 'ACTIVE_PUNCH_ONLY' && !hasPunch) return false;
        if (attendanceFilterMode === 'NO_PUNCH_ONLY' && hasPunch) return false;
      }

      return true;
    });
  }, [monthlyMatrixData?.rows, teamSearchQuery, attendanceFilterMode]);

  // Format Punch Timestamp helper for Timesheet cells (e.g. 09:10 AM, 06:32 PM)
  const formatPunchTime = useCallback((val) => {
    if (!val) return '';
    if (typeof val === 'string' && val.includes('T')) {
      try {
        const d = new Date(val);
        let h = d.getHours();
        const m = String(d.getMinutes()).padStart(2, '0');
        const ampm = h >= 12 ? 'PM' : 'AM';
        h = h % 12 || 12;
        return `${String(h).padStart(2, '0')}:${m} ${ampm}`;
      } catch { return val; }
    }
    const parts = String(val).split(':');
    if (parts.length >= 2) {
      let h = parseInt(parts[0], 10);
      const m = parts[1];
      const ampm = h >= 12 ? 'PM' : 'AM';
      h = h % 12 || 12;
      return `${String(h).padStart(2, '0')}:${m} ${ampm}`;
    }
    return val;
  }, []);

  // Filtered rows for Columnar Monthly Timesheet
  const timesheetRows = useMemo(() => {
    const rows = filteredMatrixRows || [];
    if (timesheetEmployeeFilter === 'ALL') return rows;
    return rows.filter(emp =>
      (emp.email && emp.email.toLowerCase() === timesheetEmployeeFilter.toLowerCase()) ||
      (emp.emp_id && emp.emp_id === timesheetEmployeeFilter)
    );
  }, [filteredMatrixRows, timesheetEmployeeFilter]);

  // Dynamic KPI summary for the Columnar Monthly Timesheet
  const timesheetSummary = useMemo(() => {
    const rows = timesheetRows || [];
    let totalMinutes = 0;
    let presentCount = 0;
    let halfDayCount = 0;
    let absentCount = 0;
    let weekOffCount = 0;
    let holidayCount = 0;

    rows.forEach(r => {
      totalMinutes += (r.summary?.totalMinutesWorked || 0);
      presentCount += (r.summary?.totalPresent || 0);
      halfDayCount += ((r.summary?.totalHalfDays || 0) + (r.summary?.totalShortLeaves || 0));
      absentCount += (r.summary?.totalAbsent || 0);
      weekOffCount += (r.summary?.totalSundays || 0);
      holidayCount += (r.summary?.totalHolidays || 0);
    });

    const periodDays = monthlyMatrixData?.periodDays || monthlyMatrixData?.daysInMonth || 30;

    return {
      totalEmployees: rows.length,
      periodDays,
      totalEntries: rows.length * periodDays,
      totalMinutes,
      totalHoursFormatted: formatMinutesToHours(totalMinutes),
      presentCount,
      halfDayCount,
      absentCount,
      weekOffCount,
      holidayCount
    };
  }, [timesheetRows, monthlyMatrixData?.periodDays, monthlyMatrixData?.daysInMonth]);

  // Paginated rows for Columnar Monthly Timesheet
  const paginatedTimesheetRows = useMemo(() => {
    if (timesheetPageSize === -1) return timesheetRows;
    const start = (timesheetPage - 1) * timesheetPageSize;
    return timesheetRows.slice(start, start + timesheetPageSize);
  }, [timesheetRows, timesheetPage, timesheetPageSize]);

  // Export Column-wise Monthly Timesheet to CSV (Option A: 4 rows per employee: Status, In Time, Out Time, Work Duration)
  const handleExportMonthlyTimesheetCSV = () => {
    const rowsToExport = timesheetRows || [];
    if (rowsToExport.length === 0) return;

    const datesHeaders = (monthlyMatrixData?.monthDates || []).map(d => `"${d.dayNumber} (${d.dayNameShort})"`);
    const headers = [
      'Emp ID',
      'Employee Name',
      'Email',
      'Department',
      'Metric',
      ...datesHeaders,
      'Total Present',
      'Total Half Days',
      'Paid Week Offs',
      'Paid Holidays',
      'Total Absent',
      'Total Working Hours Logged',
      'Average Daily Hours'
    ];

    const exportRows = [];

    rowsToExport.forEach(r => {
      const avgHours = (r.summary?.totalMinutesWorked && r.summary?.totalPresent)
        ? formatMinutesToHours(Math.round(r.summary.totalMinutesWorked / r.summary.totalPresent))
        : '0h';

      // 1. Row 1: STATUS (Date ke turant niche pehli row Status)
      const statusDayValues = (r.days || []).map(d => {
        if (!d) return '"—"';
        const code = d.code === 'WO' ? 'Week Off' : (d.code === 'H' ? 'Holiday' : (d.code === 'A' ? 'Absent' : (d.code === 'R' ? 'PR' : (d.code || '—'))));
        return `"${code}"`;
      });
      exportRows.push([
        `"${r.emp_id || ''}"`,
        `"${r.emp_name || ''}"`,
        `"${r.email || ''}"`,
        `"${r.department || ''}"`,
        `"Status"`,
        ...statusDayValues,
        `"${r.summary?.totalPresent || 0}"`,
        `"${(r.summary?.totalHalfDays || 0) + (r.summary?.totalShortLeaves || 0)}"`,
        `"${r.summary?.totalSundays || 0}"`,
        `"${r.summary?.totalHolidays || 0}"`,
        `"${r.summary?.totalAbsent || 0}"`,
        `"—"`,
        `"—"`
      ]);

      // 2. Row 2: IN TIME
      const inDayValues = (r.days || []).map(d => {
        if (!d) return '"—"';
        const inStr = d.record?.in_time ? formatPunchTime(d.record.in_time) : '';
        return `"${inStr || '—'}"`;
      });
      exportRows.push([
        `"${r.emp_id || ''}"`,
        `"${r.emp_name || ''}"`,
        `"${r.email || ''}"`,
        `"${r.department || ''}"`,
        `"In Time"`,
        ...inDayValues,
        `"—"`,
        `"—"`,
        `"—"`,
        `"—"`,
        `"—"`,
        `"—"`,
        `"—"`
      ]);

      // 3. Row 3: OUT TIME
      const outDayValues = (r.days || []).map(d => {
        if (!d) return '"—"';
        const outStr = d.record?.out_time ? formatPunchTime(d.record.out_time) : '';
        if (outStr) return `"${outStr}"`;
        if (d.record?.in_time) return '"Working..."';
        return '"—"';
      });
      exportRows.push([
        `"${r.emp_id || ''}"`,
        `"${r.emp_name || ''}"`,
        `"${r.email || ''}"`,
        `"${r.department || ''}"`,
        `"Out Time"`,
        ...outDayValues,
        `"—"`,
        `"—"`,
        `"—"`,
        `"—"`,
        `"—"`,
        `"—"`,
        `"—"`
      ]);

      // 4. Row 4: WORK DURATION
      const durationDayValues = (r.days || []).map(d => {
        if (!d) return '"—"';
        const durStr = d.record?.total_working_minutes > 0 ? formatMinutesToHours(d.record.total_working_minutes) : '';
        if (durStr) return `"${durStr}"`;
        if (d.record?.in_time) return '"0h 00m"';
        return '"—"';
      });
      exportRows.push([
        `"${r.emp_id || ''}"`,
        `"${r.emp_name || ''}"`,
        `"${r.email || ''}"`,
        `"${r.department || ''}"`,
        `"Work Duration"`,
        ...durationDayValues,
        `"—"`,
        `"—"`,
        `"—"`,
        `"—"`,
        `"—"`,
        `"${r.summary?.totalHoursFormatted || '0h'}"`,
        `"${avgHours}"`
      ]);
    });

    const csvContent = '\uFEFF' + [headers.join(','), ...exportRows.map(e => e.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    const searchSuffix = teamSearchQuery ? `_${teamSearchQuery.replace(/[^a-zA-Z0-9]/g, '_')}` : '';
    const filterSuffix = attendanceFilterMode === 'ACTIVE_PUNCH_ONLY' ? '_PunchedOnly' : (attendanceFilterMode === 'NO_PUNCH_ONLY' ? '_InactiveOnly' : '');
    const monthName = new Date(matrixYear, matrixMonth - 1, 1).toLocaleString('en-US', { month: 'long' });
    const periodSuffix = (monthlyMatrixData?.startDay && monthlyMatrixData?.endDay && (monthlyMatrixData.startDay !== 1 || monthlyMatrixData.endDay !== monthlyMatrixData.daysInMonth))
      ? `_Day${monthlyMatrixData.startDay}to${monthlyMatrixData.endDay}`
      : '';
    const empSuffix = timesheetEmployeeFilter !== 'ALL' ? `_${timesheetEmployeeFilter.replace(/[^a-zA-Z0-9]/g, '_')}` : '';
    link.setAttribute('download', `Monthly_Timesheet_${monthName}_${matrixYear}${periodSuffix}${empSuffix}${filterSuffix}${searchSuffix}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Export Daily / Range Team Attendance to CSV (Filter & Search aware)
  const handleExportCSV = () => {
    const recordsToExport = filteredTeamRecords || [];
    if (recordsToExport.length === 0) return;
    const isRange = teamStartDate !== teamEndDate;
    const headers = isRange 
      ? ['Emp ID', 'Employee Name', 'Email', 'Department', 'Date', 'In Time', 'Out Time', 'Duration', 'Status', 'Regularized', 'Remarks']
      : ['Emp ID', 'Employee Name', 'Email', 'Department', 'In Time', 'Out Time', 'Duration', 'Status', 'Regularized', 'Remarks'];

    const rows = recordsToExport.map(r => {
      const base = [
        `"${r.emp_code || ''}"`,
        `"${r.emp_name || ''}"`,
        `"${r.email || ''}"`,
        `"${r.department || ''}"`
      ];
      if (isRange) {
        base.push(`"${r.attendance_date || ''}"`);
      }
      base.push(
        `"${r.in_time ? formatTimeIST(r.in_time) : ''}"`,
        `"${r.out_time ? formatTimeIST(r.out_time) : ''}"`,
        `"${formatMinutesToHours(r.total_working_minutes)}"`,
        `"${r.status || 'ABSENT'}"`,
        `"${r.is_regularized ? 'Yes' : 'No'}"`,
        `"${(r.remarks || '').replace(/"/g, '""')}"`
      );
      return base;
    });

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    const searchSuffix = teamSearchQuery ? `_${teamSearchQuery.replace(/[^a-zA-Z0-9]/g, '_')}` : '';
    const filterSuffix = attendanceFilterMode === 'ACTIVE_PUNCH_ONLY' ? '_PunchedOnly' : (attendanceFilterMode === 'NO_PUNCH_ONLY' ? '_InactiveOnly' : '');
    const fileName = isRange 
      ? `Team_Attendance_Report_${teamStartDate}_to_${teamEndDate}${filterSuffix}${searchSuffix}.csv`
      : `Team_Attendance_Report_${teamStartDate}${filterSuffix}${searchSuffix}.csv`;
    link.setAttribute('download', fileName);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // 1-Click Export Monthly Matrix: Opens User Prompt Modal to ask if Leaves should be adjusted
  const handleExportMonthlyMatrixCSV = () => {
    const rowsToExport = filteredMatrixRows || [];
    if (rowsToExport.length === 0) return;
    setShowLeaveAdjustPromptModal(true);
  };

  // Actual CSV Generator executing user's choice: withLeavesAdjusted (true/false)
  const executeExportMonthlyMatrixCSV = (withLeavesAdjusted) => {
    const rowsToExport = filteredMatrixRows || [];
    if (rowsToExport.length === 0) return;
    
    const datesHeaders = (monthlyMatrixData?.monthDates || []).map(d => `"${d.dayNumber} (${d.dayNameShort})"`);
    const headers = [
      'Emp ID',
      'Employee Name',
      'Email',
      'Department',
      'Leave Adjusted in Salary',
      ...datesHeaders,
      'Total Present',
      'Total Absent',
      'Total Half Days',
      'Total Short Leaves',
      'Paid Holidays',
      'Paid Week Offs',
      'Approved Leaves (Days)',
      'Total Payable Days',
      'Total Hours Logged'
    ];

    const rows = rowsToExport.map(r => {
      const dayCodes = (r.days || []).map(d => `"${d.code === 'R' ? 'PR' : d.code}"`);
      const approvedLeavesCount = r.summary?.totalApprovedLeaves || 0;
      
      let payableDays = r.summary?.totalPayableDays || 0;
      if (!withLeavesAdjusted && r.summary?.leavesAdjusted) {
        payableDays = Math.max(0, payableDays - (r.summary?.totalLeavePayableDays || 0));
      } else if (withLeavesAdjusted && !r.summary?.leavesAdjusted) {
        payableDays += (r.summary?.totalLeavePayableDays || approvedLeavesCount);
      }

      return [
        `"${r.emp_id || ''}"`,
        `"${r.emp_name || ''}"`,
        `"${r.email || ''}"`,
        `"${r.department || ''}"`,
        `"${withLeavesAdjusted ? 'YES (Paid Leaves Included)' : 'NO (Raw Attendance Only)'}"`,
        ...dayCodes,
        `"${r.summary?.totalPresent || 0}"`,
        `"${r.summary?.totalAbsent || 0}"`,
        `"${r.summary?.totalHalfDays || 0}"`,
        `"${r.summary?.totalShortLeaves || 0}"`,
        `"${r.summary?.totalHolidays || 0}"`,
        `"${r.summary?.totalSundays || 0}"`,
        `"${approvedLeavesCount}"`,
        `"${payableDays}"`,
        `"${r.summary?.totalHoursFormatted || '0h'}"`
      ];
    });

    const csvContent = '\uFEFF' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    const searchSuffix = teamSearchQuery ? `_${teamSearchQuery.replace(/[^a-zA-Z0-9]/g, '_')}` : '';
    const filterSuffix = attendanceFilterMode === 'ACTIVE_PUNCH_ONLY' ? '_PunchedOnly' : (attendanceFilterMode === 'NO_PUNCH_ONLY' ? '_InactiveOnly' : '');
    const monthName = new Date(matrixYear, matrixMonth - 1, 1).toLocaleString('en-US', { month: 'long' });
    const periodSuffix = (monthlyMatrixData?.startDay && monthlyMatrixData?.endDay && (monthlyMatrixData.startDay !== 1 || monthlyMatrixData.endDay !== monthlyMatrixData.daysInMonth))
      ? `_Day${monthlyMatrixData.startDay}to${monthlyMatrixData.endDay}`
      : '';
    const adjustTag = withLeavesAdjusted ? '_LeaveAdjusted' : '_RawAttendance';
    link.setAttribute('download', `Monthly_Attendance_Matrix_${monthName}_${matrixYear}${periodSuffix}${adjustTag}${filterSuffix}${searchSuffix}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Helper formatting for status badges
  const renderStatusBadge = (status, isRegularized = false, remarks = '') => {
    const rem = (remarks || '').toLowerCase();
    if (status === 'LWP' || rem.includes('[lwp]') || rem.includes('leave without pay') || rem.includes('lwp')) {
      return (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', padding: '0.2rem 0.6rem', borderRadius: '20px', fontSize: '0.75rem', fontWeight: 600, background: '#fef9c3', color: '#854d0e' }}>
          <AlertCircle size={12} /> LWP (Leave Without Pay)
        </span>
      );
    }
    if (status === 'CPL' || rem.includes('[cpl]') || rem.includes('compensatory') || rem.includes('comp off') || rem.includes('cpl')) {
      return (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', padding: '0.2rem 0.6rem', borderRadius: '20px', fontSize: '0.75rem', fontWeight: 600, background: '#ecfdf5', color: '#065f46' }}>
          <Award size={12} /> CPL (Comp Off)
        </span>
      );
    }
    if (status === 'WEEK_OFF' || status === 'WO' || rem.includes('[week_off]') || rem.includes('paid week off') || rem.includes('week off')) {
      return (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', padding: '0.2rem 0.6rem', borderRadius: '20px', fontSize: '0.75rem', fontWeight: 600, background: '#f3e8ff', color: '#6b21a8' }}>
          <Calendar size={12} /> Week Off
        </span>
      );
    }
    if (status === 'REGULARIZED' || (isRegularized && status !== 'ABSENT' && status !== 'PRESENT' && status !== 'HALF_DAY')) {
      return (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', padding: '0.2rem 0.6rem', borderRadius: '20px', fontSize: '0.75rem', fontWeight: 600, background: '#e0e7ff', color: '#3730a3' }}>
          <ShieldCheck size={12} /> Regularized
        </span>
      );
    }
    if (status === 'MISSED_PUNCH' || rem.includes('missed punch')) {
      return (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', padding: '0.2rem 0.6rem', borderRadius: '20px', fontSize: '0.75rem', fontWeight: 600, background: '#fee2e2', color: '#991b1b' }}>
          <AlertCircle size={12} /> Missed Punch
        </span>
      );
    }
    if (status === 'PRESENT') {
      return (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', padding: '0.2rem 0.6rem', borderRadius: '20px', fontSize: '0.75rem', fontWeight: 600, background: '#dcfce7', color: '#166534' }}>
          <CheckCircle2 size={12} /> Present
        </span>
      );
    }
    if (status === 'LATE') {
      return (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', padding: '0.2rem 0.6rem', borderRadius: '20px', fontSize: '0.75rem', fontWeight: 600, background: '#fef3c7', color: '#92400e' }}>
          <Clock size={12} /> Late In
        </span>
      );
    }
    if (status === 'HALF_DAY') {
      return (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', padding: '0.2rem 0.6rem', borderRadius: '20px', fontSize: '0.75rem', fontWeight: 600, background: '#ffedd5', color: '#9a3412' }}>
          <AlertTriangle size={12} /> Half Day
        </span>
      );
    }
    if (status === 'ABSENT') {
      return (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', padding: '0.2rem 0.6rem', borderRadius: '20px', fontSize: '0.75rem', fontWeight: 600, background: '#fee2e2', color: '#991b1b' }}>
          <XCircle size={12} /> Absent
        </span>
      );
    }
    return (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', padding: '0.2rem 0.6rem', borderRadius: '20px', fontSize: '0.75rem', fontWeight: 600, background: '#f1f5f9', color: '#475569' }}>
        {status || 'Unknown'}
      </span>
    );
  };

  // Helper to render Short Leave badges with automatic fallback detection
  const renderShortLeaveBadge = (rOrType, isGraceParam = false) => {
    let type = typeof rOrType === 'string' ? rOrType : rOrType?.short_leave_type;
    let isGrace = typeof rOrType === 'object' ? rOrType?.is_grace_applied : isGraceParam;
    const r = typeof rOrType === 'object' ? rOrType : null;
    const remarks = (r?.remarks || '').toLowerCase();

    // 1. Fallback from remarks if type is missing
    if (!type || type === 'NONE') {
      if (remarks.includes('20-min') || remarks.includes('20m sl') || remarks.includes('20 min')) {
        type = remarks.includes('evening') ? '20_MIN_OUT' : '20_MIN_IN';
      } else if (remarks.includes('2-hour') || remarks.includes('2h sl') || remarks.includes('2 hour')) {
        type = remarks.includes('evening') ? '2_HR_OUT' : '2_HR_IN';
      } else if (remarks.includes('grace')) {
        isGrace = true;
      }
    }

    // 2. Dynamic evaluation from in_time if still missing
    if ((!type || type === 'NONE') && !isGrace && r?.in_time && (r?.status === 'PRESENT' || r?.status === 'LATE')) {
      const inDate = new Date(r.in_time);
      const hours = inDate.getHours();
      const mins = inDate.getMinutes();
      const secs = inDate.getSeconds();
      const totalSecs = hours * 3600 + mins * 60 + secs;

      if (totalSecs > 9 * 3600 && totalSecs <= (9 * 3600 + 5 * 60 + 59)) {
        isGrace = true;
      } else if (totalSecs > (9 * 3600 + 5 * 60 + 59) && totalSecs <= (9 * 3600 + 20 * 60 + 59)) {
        type = '20_MIN_IN';
      } else if (totalSecs > (9 * 3600 + 20 * 60 + 59) && totalSecs <= (11 * 3600 + 59)) {
        type = '2_HR_IN';
      }
    }

    if (isGrace) {
      return (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', padding: '0.18rem 0.5rem', borderRadius: '12px', background: '#dcfce7', color: '#166534', fontSize: '0.72rem', fontWeight: 600 }}>
          <Sparkles size={11} /> On Time (5m Grace)
        </span>
      );
    }
    if (!type || type === 'NONE') return null;
    if (type === '20_MIN_IN') {
      return (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', padding: '0.18rem 0.5rem', borderRadius: '12px', background: '#e0f2fe', color: '#0369a1', fontSize: '0.72rem', fontWeight: 600 }}>
          <Sparkles size={11} /> 20m SL (Morning)
        </span>
      );
    }
    if (type === '20_MIN_OUT') {
      return (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', padding: '0.18rem 0.5rem', borderRadius: '12px', background: '#e0f2fe', color: '#0369a1', fontSize: '0.72rem', fontWeight: 600 }}>
          <Sparkles size={11} /> 20m SL (Evening)
        </span>
      );
    }
    if (type === '2_HR_IN') {
      return (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', padding: '0.18rem 0.5rem', borderRadius: '12px', background: '#ede9fe', color: '#6d28d9', fontSize: '0.72rem', fontWeight: 600 }}>
          <Calendar size={11} /> 2h SL (Morning)
        </span>
      );
    }
    if (type === '2_HR_OUT') {
      return (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', padding: '0.18rem 0.5rem', borderRadius: '12px', background: '#ede9fe', color: '#6d28d9', fontSize: '0.72rem', fontWeight: 600 }}>
          <Calendar size={11} /> 2h SL (Evening)
        </span>
      );
    }
    return null;
  };

  return (
    <div style={{ padding: 0, width: '100%', color: 'var(--text-primary)' }}>

      {/* ===================== Dedicated Live Tracking Mandatory Modal ===================== */}
      {showLiveTrackingPermissionModal && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 99999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'rgba(15, 23, 42, 0.90)',
            backdropFilter: 'blur(8px)',
            padding: '1rem',
            fontFamily: 'system-ui, -apple-system, sans-serif'
          }}
        >
          <div
            style={{
              background: '#ffffff',
              borderRadius: '20px',
              boxShadow: '0 25px 60px -15px rgba(0, 0, 0, 0.45)',
              padding: '1.75rem 1.75rem',
              width: '100%',
              maxWidth: '430px',
              textAlign: 'center',
              border: '1px solid #e2e8f0',
              animation: 'fadeInScale 0.18s ease'
            }}
          >
            <div
              style={{
                width: '64px',
                height: '64px',
                borderRadius: '50%',
                background: '#fef3c7',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                margin: '0 auto 1.15rem auto'
              }}
            >
              <ShieldAlert size={34} color="#d97706" />
            </div>

            <h2 style={{ fontSize: '1.2rem', fontWeight: 800, color: '#0f172a', margin: '0 0 0.5rem 0' }}>
              ⚠️ Live Tracking (Field Force)
            </h2>

            <div
              style={{
                background: '#fef2f2',
                border: '1px solid #fecaca',
                borderRadius: '10px',
                padding: '12px 14px',
                margin: '0 0 1rem 0'
              }}
            >
              <p style={{ margin: '0 0 6px 0', fontSize: '0.92rem', fontWeight: 700, color: '#dc2626', lineHeight: 1.45 }}>
                Official duty ke liye "Allow all the time" permission anivarya hai.
              </p>
              <p style={{ margin: 0, fontSize: '0.82rem', fontWeight: 600, color: '#991b1b', lineHeight: 1.45 }}>
                Aapke account par 🚗 Live Tracking policy active hai. Punch In/Out aur field tracking ke liye phone settings me jakar Location ko "Allow all the time" (Hamesha allow) karna zaroori hai.
              </p>
            </div>

            <div
              style={{
                textAlign: 'left',
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                borderRadius: '10px',
                padding: '12px 14px',
                margin: '0 0 1.25rem 0',
                fontSize: '0.83rem',
                color: '#334155',
                lineHeight: 1.6
              }}
            >
              <p style={{ margin: '0 0 6px 0', fontWeight: 700, color: '#0f172a' }}>
                Settings allow karne ke 3 asaan steps:
              </p>
              <ol style={{ margin: 0, paddingLeft: '18px' }}>
                <li style={{ marginBottom: '4px' }}>Neeche <strong>"Open App Settings"</strong> button dabayein</li>
                <li style={{ marginBottom: '4px' }}>Settings me <strong>Permissions ➔ Location</strong> kholein</li>
                <li><strong>"Allow all the time"</strong> select karein aur wapas app me aayein</li>
              </ol>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <button
                type="button"
                onClick={handleOpenLocationSettings}
                style={{
                  width: '100%',
                  padding: '12px 18px',
                  borderRadius: '10px',
                  background: '#2563eb',
                  color: '#ffffff',
                  fontSize: '0.94rem',
                  fontWeight: 700,
                  border: 'none',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  boxShadow: '0 4px 14px rgba(37, 99, 235, 0.35)'
                }}
              >
                <Settings size={17} /> Open App Settings (Settings Kholein)
              </button>

              <button
                type="button"
                onClick={async () => {
                  const perm = await checkFieldTrackerBackgroundPermission();
                  if (perm.hasBg) {
                    setShowLiveTrackingPermissionModal(false);
                    setPunchError(null);
                    fetchTodayAttendance(true);
                  } else {
                    handleOpenLocationSettings();
                  }
                }}
                style={{
                  width: '100%',
                  padding: '11px 16px',
                  borderRadius: '10px',
                  background: '#f1f5f9',
                  color: '#334155',
                  fontSize: '0.86rem',
                  fontWeight: 600,
                  border: '1px solid #cbd5e1',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px'
                }}
              >
                <RefreshCw size={14} /> Maine "Allow all the time" kar diya — Recheck &amp; Punch
              </button>

              <button
                type="button"
                onClick={() => setShowLiveTrackingPermissionModal(false)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#64748b',
                  fontSize: '0.78rem',
                  cursor: 'pointer',
                  marginTop: '4px',
                  textDecoration: 'underline'
                }}
              >
                Close (Punch blocked until permission granted)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================== Punch Confirm Modal ===================== */}
      {punchConfirm && (
        <div style={{
          position: 'fixed',
          inset: 0,
          zIndex: 9999,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'rgba(0,0,0,0.45)',
          backdropFilter: 'blur(4px)',
          padding: '1rem'
        }}>
          <div style={{
            background: 'var(--bg-primary, #ffffff)',
            borderRadius: '20px',
            boxShadow: '0 24px 60px rgba(0,0,0,0.25)',
            padding: '2rem 2.25rem 1.75rem',
            width: '100%',
            maxWidth: '380px',
            textAlign: 'center',
            animation: 'fadeInScale 0.18s ease'
          }}>
            {/* Icon */}
            <div style={{
              width: '64px',
              height: '64px',
              borderRadius: '50%',
              margin: '0 auto 1.25rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: punchConfirm === 'IN'
                ? 'linear-gradient(135deg, #16a34a 0%, #15803d 100%)'
                : 'linear-gradient(135deg, #dc2626 0%, #b91c1c 100%)',
              boxShadow: punchConfirm === 'IN'
                ? '0 8px 24px rgba(22,163,74,0.35)'
                : '0 8px 24px rgba(220,38,38,0.35)'
            }}>
              {punchConfirm === 'IN'
                ? <CheckCircle2 size={30} color="#fff" />
                : <XCircle size={30} color="#fff" />
              }
            </div>

            {/* Title */}
            <h2 style={{ fontSize: '1.25rem', fontWeight: 700, margin: '0 0 0.4rem', color: 'var(--text-primary)' }}>
              {punchConfirm === 'IN' 
                ? (allowMultiPunch && todayRecord?.out_time ? `Confirm Resume Duty (Start P${todayPunchSessions.length + 1})` : (allowMultiPunch ? 'Confirm Punch In (P1)' : 'Confirm Punch In')) 
                : (allowMultiPunch ? `Confirm Punch Out (End P${todayPunchSessions.length || 1})` : 'Confirm Punch Out')}
            </h2>

            {/* Time display */}
            <p style={{ fontSize: '1.75rem', fontWeight: 800, margin: '0.2rem 0', color: punchConfirm === 'IN' ? '#16a34a' : '#dc2626' }}>
              {formatTimeIST(new Date(), { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true })}
            </p>
            <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: '0 0 1.5rem' }}>
              {formatDateIST(new Date(), { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })}
            </p>

            {/* Confirmation message */}
            <div style={{
              background: punchConfirm === 'IN' ? '#f0fdf4' : '#fef2f2',
              border: `1px solid ${punchConfirm === 'IN' ? '#bbf7d0' : '#fecaca'}`,
              borderRadius: '10px',
              padding: '0.65rem 0.9rem',
              marginBottom: '1.5rem',
              fontSize: '0.84rem',
              color: punchConfirm === 'IN' ? '#166534' : '#991b1b',
              textAlign: 'left'
            }}>
              {punchConfirm === 'IN'
                ? (allowMultiPunch
                    ? (todayRecord?.out_time ? `Kya aap session P${todayPunchSessions.length + 1} ke liye Punch In confirm karte hain?` : 'Kya aap aaj ka Punch In (P1) confirm karte hain?')
                    : '⚠️ Ek din mein sirf 1 baar Punch In allowed hai. Kya aap confirm karte hain?')
                : (allowMultiPunch
                    ? `Kya aap session P${todayPunchSessions.length || 1} ka Punch Out confirm karte hain?`
                    : '⚠️ Ek din mein sirf 1 baar Punch Out allowed hai. Kya aap confirm karte hain?')
              }
            </div>

            {/* Buttons */}
            <div style={{ display: 'flex', gap: '0.75rem' }}>
              <button
                type="button"
                onClick={() => setPunchConfirm(null)}
                style={{
                  flex: 1,
                  padding: '0.7rem',
                  borderRadius: '10px',
                  border: '1.5px solid var(--border-light)',
                  background: 'var(--bg-surface)',
                  color: 'var(--text-secondary)',
                  fontWeight: 600,
                  fontSize: '0.9rem',
                  cursor: 'pointer'
                }}
              >
                ✕ Cancel
              </button>
              <button
                type="button"
                onClick={punchConfirm === 'IN' ? handleConfirmedPunchIn : handleConfirmedPunchOut}
                style={{
                  flex: 1,
                  padding: '0.7rem',
                  borderRadius: '10px',
                  border: 'none',
                  background: punchConfirm === 'IN'
                    ? 'linear-gradient(135deg, #16a34a 0%, #15803d 100%)'
                    : 'linear-gradient(135deg, #dc2626 0%, #b91c1c 100%)',
                  color: '#ffffff',
                  fontWeight: 700,
                  fontSize: '0.9rem',
                  cursor: 'pointer',
                  boxShadow: punchConfirm === 'IN'
                    ? '0 4px 12px rgba(22,163,74,0.35)'
                    : '0 4px 12px rgba(220,38,38,0.35)'
                }}
              >
                {punchConfirm === 'IN' ? '✓ Punch In Confirm' : '✓ Punch Out Confirm'}
              </button>
            </div>
          </div>

          {/* CSS animation */}
          <style>{`
            @keyframes fadeInScale {
              from { opacity: 0; transform: scale(0.92); }
              to { opacity: 1; transform: scale(1); }
            }
          `}</style>
        </div>
      )}

      {/* Top Header & Sub-Navigation */}
      <div style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '0.75rem',
        marginBottom: '1.25rem',
        borderBottom: '1px solid var(--border-light)',
        paddingBottom: '0.85rem'
      }}>
        {/* Row 1: Title + Workspace + Local DB (Left) & Unified Top Refresh + Table/Tiles Layout Toggle (Right) */}
        <div style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.85rem',
          width: '100%'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0 }}>
            <div style={{
              width: '40px',
              height: '40px',
              borderRadius: '11px',
              background: 'linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#fff',
              flexShrink: 0,
              boxShadow: '0 4px 10px rgba(59, 130, 246, 0.3)'
            }}>
              <Clock size={21} />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <h1 style={{ fontSize: '1.3rem', fontWeight: 700, margin: 0, lineHeight: 1.2 }}>Smart Attendance & Regularization</h1>
                <span style={{
                  fontSize: '0.74rem',
                  fontWeight: 600,
                  padding: '2px 8px',
                  borderRadius: '6px',
                  background: 'rgba(59, 130, 246, 0.1)',
                  color: 'var(--primary, #2563eb)',
                  border: '1px solid rgba(59, 130, 246, 0.25)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px'
                }}>
                  🏢 Workspace: {resolvedWorkspaceCompany || userCompany || 'New Swan Group'} ({resolvedTenantCode})
                </span>
                <button
                  type="button"
                  onClick={(e) => void runAttendanceDeltaSync({ forceFull: Boolean(e.shiftKey), silent: false })}
                  title={
                    attSyncStatus === 'offline'
                      ? 'Offline Mode: Serving Attendance from Local DB (IndexedDB)'
                      : attSyncStatus === 'syncing'
                        ? 'Delta Sync in progress: Checking changed attendance records...'
                        : `Local DB (IndexedDB) Active${attLastSyncedAt ? ` • Last synced: ${formatTimeIST(attLastSyncedAt)} IST` : ''}\nClick: Instant Delta Sync • Shift+Click: Full Resync`
                  }
                  style={{
                    fontSize: '0.72rem',
                    fontWeight: 600,
                    padding: '2px 8px',
                    borderRadius: '6px',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    background: attSyncStatus === 'syncing'
                      ? 'rgba(59, 130, 246, 0.08)'
                      : attSyncStatus === 'offline'
                        ? 'rgba(245, 158, 11, 0.12)'
                        : 'rgba(16, 185, 129, 0.08)',
                    color: attSyncStatus === 'syncing'
                      ? '#2563eb'
                      : attSyncStatus === 'offline'
                        ? '#b45309'
                        : '#059669',
                    border: attSyncStatus === 'syncing'
                      ? '1px solid rgba(59, 130, 246, 0.25)'
                      : attSyncStatus === 'offline'
                        ? '1px solid rgba(245, 158, 11, 0.3)'
                        : '1px solid rgba(16, 185, 129, 0.25)'
                  }}
                >
                  {attSyncStatus === 'syncing' ? (
                    <>
                      <RefreshCw size={11} className="animate-spin" />
                      <span>Delta Syncing…</span>
                    </>
                  ) : attSyncStatus === 'offline' ? (
                    <>
                      <Database size={11} />
                      <span>Local DB (Offline)</span>
                    </>
                  ) : (
                    <>
                      <Database size={11} />
                      <span>Local DB Active</span>
                    </>
                  )}
                </button>
              </div>
              <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: '0.15rem 0 0 0' }}>
                Daily 1-Time Punch In & Out • Missing Punch Applications • HOD Approvals & Auto Update
              </p>
            </div>
          </div>

          {/* Unified Top-Right Refresh & Layout Toggle Controls (Consistent across all Attendance tabs) */}
          {(() => {
            let layoutConfig = null;
            if (activeTab === 'monthly_logs') layoutConfig = { view: monthlyViewMode, onChange: setMonthlyViewMode };
            else if (activeTab === 'regularization') layoutConfig = { view: regularizationViewMode, onChange: setRegularizationViewMode };
            else if (activeTab === 'my_leaves') layoutConfig = { view: myLeaveViewMode, onChange: setMyLeaveViewMode };
            else if (activeTab === 'hod_approvals') {
              layoutConfig = hodApprovalSubTab === 'leaves'
                ? { view: hodLeaveViewMode, onChange: setHodLeaveViewMode }
                : { view: hodViewMode, onChange: setHodViewMode };
            }
            else if (activeTab === 'team_report') layoutConfig = { view: teamViewMode, onChange: setTeamViewMode };
            else if (activeTab === 'shift_rules') layoutConfig = { view: shiftViewMode, onChange: setShiftViewMode };
            else if (activeTab === 'leave_policy') layoutConfig = { view: leavePolicyViewMode, onChange: setLeavePolicyViewMode };
            else if (activeTab === 'geofencing' && geofenceSettings.geofence_locations.length > 0) {
              layoutConfig = { view: geofenceViewMode, onChange: setGeofenceViewMode };
            }

            const isRefreshing =
              activeTab === 'my_attendance' ? (loadingToday || attSyncStatus === 'syncing')
              : activeTab === 'monthly_logs' ? loadingHistory
              : activeTab === 'regularization' ? loadingMyRequests
              : activeTab === 'my_leaves' ? (myLeaveState.loading || loadingLeaveBalance)
              : activeTab === 'hod_approvals' ? (hodApprovalSubTab === 'leaves' ? loadingHodLeaves : loadingHodRequests)
              : activeTab === 'team_report' ? (teamReportView === 'DAILY' ? loadingTeamMaster : (teamReportView === 'LEAVE_LEDGER' ? loadingLeaveReport : loadingMonthlyMatrix))
              : activeTab === 'shift_rules' ? loadingShiftPolicy
              : activeTab === 'leave_policy' ? (loadingAllLeavePolicies || loadingCompanyLeavePolicy)
              : loadingShiftPolicy;

            const handleTopRefresh = () => {
              if (activeTab === 'my_attendance') {
                void fetchTodayAttendance(true, false);
                void runAttendanceDeltaSync({ forceFull: false, silent: false });
              } else if (activeTab === 'monthly_logs') {
                void fetchHistory(false, true);
              } else if (activeTab === 'regularization') {
                void fetchMyRequests(false, true);
              } else if (activeTab === 'my_leaves') {
                void fetchMyLeaves(false, true);
                void fetchLeaveBalance(false, true);
              } else if (activeTab === 'hod_approvals') {
                if (hodApprovalSubTab === 'leaves') void fetchHodLeaves(false, true);
                else void fetchHodRequests(true, false, true);
              } else if (activeTab === 'team_report') {
                if (teamReportView === 'DAILY') void fetchTeamMaster(true);
                else if (teamReportView === 'LEAVE_LEDGER') void fetchTeamLeaveReport(true);
                else void fetchTeamMonthlyMatrix(true);
              } else if (activeTab === 'shift_rules' || activeTab === 'geofencing') {
                void fetchTenantShiftPolicy(selectedShiftPolicyCompany, selectedShiftPolicyBranch, true);
              } else if (activeTab === 'leave_policy') {
                void fetchAllTenantLeavePolicies();
                void fetchLeavePolicyForCompany(selectedLeaveCompany, selectedLeaveBranch);
              }
            };

            return (
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginLeft: 'auto', flexShrink: 0 }}>
                <button
                  type="button"
                  onClick={handleTopRefresh}
                  disabled={isRefreshing}
                  title="Refresh active attendance tab with live server data"
                  style={{
                    padding: '0.45rem 0.85rem',
                    borderRadius: '8px',
                    border: '1px solid var(--border-light)',
                    background: 'var(--bg-surface)',
                    color: 'var(--text-primary)',
                    cursor: isRefreshing ? 'not-allowed' : 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.38rem',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    boxShadow: '0 1px 2px rgba(0,0,0,0.03)'
                  }}
                >
                  <RefreshCw size={14} className={isRefreshing ? 'animate-spin' : ''} /> Refresh
                </button>
                {layoutConfig && (
                  <TableViewToggle view={layoutConfig.view} onChange={layoutConfig.onChange} style={{ marginLeft: 0 }} />
                )}
              </div>
            );
          })()}
        </div>

        {/* Row 2: Single-Line Main Module Navigation Bar */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', background: 'var(--bg-surface)', padding: '0.28rem', borderRadius: '10px', border: '1px solid var(--border-light)', flexWrap: 'nowrap', overflowX: 'auto', width: '100%' }}>
          {/* Tab 1: Daily Punch Station */}
          {visibleTabs.some(t => t.id === 'my_attendance') && (
            <button
              type="button"
              onClick={() => handleTabSelect('my_attendance')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.35rem',
                padding: '0.4rem 0.68rem',
                borderRadius: '8px',
                border: 'none',
                cursor: 'pointer',
                fontSize: '0.8rem',
                whiteSpace: 'nowrap',
                flexShrink: 0,
                fontWeight: activeTab === 'my_attendance' ? 600 : 500,
                backgroundColor: activeTab === 'my_attendance' ? 'var(--accent-color)' : 'transparent',
                color: activeTab === 'my_attendance' ? '#ffffff' : 'var(--text-secondary)',
                transition: 'all 0.2s'
              }}
            >
              <Clock size={14} /> Daily Punch Station
            </button>
          )}

          {/* Tab 2: My Monthly Attendance */}
          {visibleTabs.some(t => t.id === 'monthly_logs') && (
            <button
              type="button"
              onClick={() => {
                handleTabSelect('monthly_logs');
                fetchHistory();
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.35rem',
                padding: '0.4rem 0.68rem',
                borderRadius: '8px',
                border: 'none',
                cursor: 'pointer',
                fontSize: '0.8rem',
                whiteSpace: 'nowrap',
                flexShrink: 0,
                fontWeight: activeTab === 'monthly_logs' ? 600 : 500,
                backgroundColor: activeTab === 'monthly_logs' ? 'var(--accent-color)' : 'transparent',
                color: activeTab === 'monthly_logs' ? '#ffffff' : 'var(--text-secondary)',
                transition: 'all 0.2s'
              }}
            >
              <Calendar size={14} /> My Monthly Attendance
            </button>
          )}

          {/* Tab 3: My Missing Punch */}
          {visibleTabs.some(t => t.id === 'regularization') && (
            <button
              type="button"
              onClick={() => handleTabSelect('regularization')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.35rem',
                padding: '0.4rem 0.68rem',
                borderRadius: '8px',
                border: 'none',
                cursor: 'pointer',
                fontSize: '0.8rem',
                whiteSpace: 'nowrap',
                flexShrink: 0,
                fontWeight: activeTab === 'regularization' ? 600 : 500,
                backgroundColor: activeTab === 'regularization' ? 'var(--accent-color)' : 'transparent',
                color: activeTab === 'regularization' ? '#ffffff' : 'var(--text-secondary)',
                transition: 'all 0.2s'
              }}
            >
              <FileText size={14} /> My Missing Punch
              {myRequests.length > 0 && (
                <span style={{ fontSize: '0.68rem', padding: '0.08rem 0.38rem', borderRadius: '10px', background: activeTab === 'regularization' ? 'rgba(255,255,255,0.25)' : 'var(--border-light)', color: activeTab === 'regularization' ? '#fff' : 'var(--text-secondary)' }}>
                  {myRequests.length}
                </span>
              )}
            </button>
          )}

          {/* Tab 4: My Leaves */}
          {visibleTabs.some(t => t.id === 'my_leaves') && (
            <button
              type="button"
              onClick={() => {
                handleTabSelect('my_leaves');
                fetchMyLeaves();
                fetchLeaveBalance();
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.35rem',
                padding: '0.4rem 0.68rem',
                borderRadius: '8px',
                border: 'none',
                cursor: 'pointer',
                fontSize: '0.8rem',
                whiteSpace: 'nowrap',
                flexShrink: 0,
                fontWeight: activeTab === 'my_leaves' ? 600 : 500,
                backgroundColor: activeTab === 'my_leaves' ? 'var(--accent-color)' : 'transparent',
                color: activeTab === 'my_leaves' ? '#ffffff' : 'var(--text-secondary)',
                transition: 'all 0.2s'
              }}
            >
              <Calendar size={14} /> My Leaves
              {myLeaves.filter(l => l.status === 'PENDING').length > 0 && (
                <span style={{ fontSize: '0.68rem', padding: '0.08rem 0.38rem', borderRadius: '10px', background: activeTab === 'my_leaves' ? 'rgba(255,255,255,0.25)' : '#fef3c7', color: activeTab === 'my_leaves' ? '#fff' : '#b45309', fontWeight: 700 }}>
                  {myLeaves.filter(l => l.status === 'PENDING').length}
                </span>
              )}
            </button>
          )}

          {/* Tab 4: HOD Approvals */}
          {visibleTabs.some(t => t.id === 'hod_approvals') && (
            <button
              type="button"
              onClick={() => handleTabSelect('hod_approvals')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.35rem',
                padding: '0.4rem 0.68rem',
                borderRadius: '8px',
                border: 'none',
                cursor: 'pointer',
                fontSize: '0.8rem',
                whiteSpace: 'nowrap',
                flexShrink: 0,
                fontWeight: activeTab === 'hod_approvals' ? 600 : 500,
                backgroundColor: activeTab === 'hod_approvals' ? 'var(--accent-color)' : 'transparent',
                color: activeTab === 'hod_approvals' ? '#ffffff' : 'var(--text-secondary)',
                transition: 'all 0.2s'
              }}
            >
              <ShieldCheck size={14} /> HOD Approvals
              {hodPendingCount > 0 && (
                <span style={{ fontSize: '0.68rem', padding: '0.08rem 0.4rem', borderRadius: '10px', background: '#ef4444', color: '#ffffff', fontWeight: 700 }}>
                  {hodPendingCount}
                </span>
              )}
            </button>
          )}

          {/* Tab 5: Team Attendance Report */}
          {visibleTabs.some(t => t.id === 'team_report') && (
            <button
              type="button"
              onClick={() => handleTabSelect('team_report')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.35rem',
                padding: '0.4rem 0.68rem',
                borderRadius: '8px',
                border: 'none',
                cursor: 'pointer',
                fontSize: '0.8rem',
                whiteSpace: 'nowrap',
                flexShrink: 0,
                fontWeight: activeTab === 'team_report' ? 600 : 500,
                backgroundColor: activeTab === 'team_report' ? 'var(--accent-color)' : 'transparent',
                color: activeTab === 'team_report' ? '#ffffff' : 'var(--text-secondary)',
                transition: 'all 0.2s'
              }}
            >
              <Users size={14} /> Team Attendance Report
            </button>
          )}

          {/* Tab 6: Shift Rules */}
          {visibleTabs.some(t => t.id === 'shift_rules') && (
            <button
              type="button"
              onClick={() => handleTabSelect('shift_rules')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.35rem',
                padding: '0.4rem 0.68rem',
                borderRadius: '8px',
                border: 'none',
                cursor: 'pointer',
                fontSize: '0.8rem',
                whiteSpace: 'nowrap',
                flexShrink: 0,
                fontWeight: activeTab === 'shift_rules' ? 600 : 500,
                backgroundColor: activeTab === 'shift_rules' ? 'var(--accent-color)' : 'transparent',
                color: activeTab === 'shift_rules' ? '#ffffff' : 'var(--text-secondary)',
                transition: 'all 0.2s'
              }}
            >
              <BookOpen size={14} /> Shift Rules
            </button>
          )}

          {/* Tab 7: Company Leave Policy */}
          {visibleTabs.some(t => t.id === 'leave_policy') && (
            <button
              type="button"
              onClick={() => handleTabSelect('leave_policy')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.35rem',
                padding: '0.4rem 0.68rem',
                borderRadius: '8px',
                border: 'none',
                cursor: 'pointer',
                fontSize: '0.8rem',
                whiteSpace: 'nowrap',
                flexShrink: 0,
                fontWeight: activeTab === 'leave_policy' ? 600 : 500,
                backgroundColor: activeTab === 'leave_policy' ? 'var(--accent-color)' : 'transparent',
                color: activeTab === 'leave_policy' ? '#ffffff' : 'var(--text-secondary)',
                transition: 'all 0.2s'
              }}
            >
              <Award size={14} /> Company Leave Policy
            </button>
          )}



          {/* Tab 8: Office Geofencing Policy */}
          {visibleTabs.some(t => t.id === 'geofencing') && (
            <button
              type="button"
              onClick={() => handleTabSelect('geofencing')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.35rem',
                padding: '0.4rem 0.68rem',
                borderRadius: '8px',
                border: 'none',
                cursor: 'pointer',
                fontSize: '0.8rem',
                whiteSpace: 'nowrap',
                flexShrink: 0,
                fontWeight: activeTab === 'geofencing' ? 600 : 500,
                backgroundColor: activeTab === 'geofencing' ? 'var(--accent-color)' : 'transparent',
                color: activeTab === 'geofencing' ? '#ffffff' : 'var(--text-secondary)',
                transition: 'all 0.2s'
              }}
            >
              <MapPin size={14} /> Office Geofencing Policy
            </button>
          )}
        </div>
      </div>

      {/* Access Denied Fallback if requested tab is not permitted */}
      {!visibleTabs.some(t => t.id === activeTab) && (
        <div className="card" style={{ padding: '3.5rem 2rem', textAlign: 'center', background: 'var(--bg-surface)', borderRadius: '16px', border: '1px solid var(--border-light)' }}>
          <ShieldCheck size={52} style={{ color: '#ef4444', margin: '0 auto 1.25rem' }} />
          <h3 style={{ fontSize: '1.3rem', fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>Access Restricted</h3>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', maxWidth: '440px', margin: '0.6rem auto 1.5rem', lineHeight: '1.5' }}>
            Aapke account ko iss Smart Attendance tab ({activeTab}) ka access nahi diya gaya hai. Kripya apne branch admin ya manager se sampark karein.
          </p>
          {visibleTabs.length > 0 && (
            <button
              type="button"
              onClick={() => handleTabSelect(visibleTabs[0].id)}
              className="btn-primary"
              style={{ padding: '0.6rem 1.4rem', borderRadius: '8px', fontWeight: 600 }}
            >
              Go to {visibleTabs[0].label}
            </button>
          )}
        </div>
      )}

      {/* ========================================================================================= */}
      {/* TAB 1: MY ATTENDANCE & PUNCH STATION */}
      {/* ========================================================================================= */}
      {activeTab === 'my_attendance' && visibleTabs.some(t => t.id === 'my_attendance') && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          
          {/* Top Live Punch Terminal Card */}
          <div className="card" style={{
            padding: '1.5rem',
            background: 'var(--bg-surface)',
            borderRadius: '16px',
            border: '1px solid var(--border-light)',
            boxShadow: '0 4px 15px rgba(0,0,0,0.03)',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
            gap: '1.5rem',
            alignItems: 'center'
          }}>
            
            {/* Clock & Date Display */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--accent-color)', fontWeight: 600, fontSize: '0.85rem' }}>
                <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#22c55e', display: 'inline-block', boxShadow: '0 0 8px #22c55e' }}></span>
                LIVE ATTENDANCE TERMINAL
              </div>
              
              <div suppressHydrationWarning style={{ fontSize: '2.4rem', fontWeight: 800, letterSpacing: '-0.02em', color: 'var(--text-primary)', fontFamily: 'monospace' }}>
                {formatTimeIST(currentTime, { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true })}
              </div>

              <div suppressHydrationWarning style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', fontWeight: 500, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <Calendar size={15} />
                {formatDateIST(currentTime, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginTop: '0.5rem', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                  <Laptop size={14} /> Web Terminal
                </div>
                
                {/* Voice On/Off Toggle */}
                <button
                  type="button"
                  onClick={() => {
                    const next = !voiceEnabled;
                    setVoiceEnabled(next);
                    if (next) {
                      playInstantChime('in');
                      speakHumanFemaleAnnouncement(`Voice announcements enabled. Welcome, ${userName || 'User'}!`);
                    }
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    padding: '0.2rem 0.55rem',
                    borderRadius: '6px',
                    border: '1px solid var(--border-light)',
                    background: voiceEnabled ? 'var(--nav-active-bg)' : 'transparent',
                    color: voiceEnabled ? 'var(--accent-color)' : 'var(--text-secondary)',
                    fontSize: '0.75rem',
                    fontWeight: 600,
                    cursor: 'pointer'
                  }}
                  title="Toggle Voice Speech Announcement"
                >
                  {voiceEnabled ? <Volume2 size={13} /> : <VolumeX size={13} />}
                  <span>Voice: {voiceEnabled ? 'ON' : 'OFF'}</span>
                </button>

                {/* Instant Test Female Voice Button */}
                {voiceEnabled && (
                  <button
                    type="button"
                    disabled={playingVoice}
                    onClick={() => {
                      playInstantChime('in');
                      speakHumanFemaleAnnouncement(`Punch In successful. Welcome, ${userName || 'User'}!`);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.3rem',
                      padding: '0.2rem 0.6rem',
                      borderRadius: '6px',
                      border: '1px solid #93c5fd',
                      background: '#eff6ff',
                      color: '#1d4ed8',
                      fontSize: '0.75rem',
                      fontWeight: 600,
                      cursor: playingVoice ? 'not-allowed' : 'pointer'
                    }}
                    title="Test Instant Natural Voice"
                  >
                    <Play size={11} /> {playingVoice ? 'Speaking...' : 'Test Voice'}
                  </button>
                )}
              </div>
            </div>

            {/* Daily Punch In & Out Action Buttons */}
            <div style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '0.85rem',
              background: 'var(--bg-primary)',
              padding: '1.25rem',
              borderRadius: '14px',
              border: '1px solid var(--border-light)'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.4rem' }}>
                <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary)' }}>Today's Punch Status</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  {renderShortLeaveBadge(todayRecord)}
                  {renderStatusBadge(todayRecord?.status || (todayRecord?.in_time ? 'WORKING' : 'NOT PUNCHED'), todayRecord?.is_regularized)}
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                
                {/* 1. Punch In Button (Strict 1-Time Rule or Multi-Punch Re-entry) */}
                <button
                  type="button"
                  disabled={punchingIn || (allowMultiPunch ? (!!todayRecord?.in_time && !todayRecord?.out_time) : !!todayRecord?.in_time)}
                  onClick={handlePunchIn}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '0.9rem 0.75rem',
                    borderRadius: '12px',
                    border: 'none',
                    background: (allowMultiPunch ? (!!todayRecord?.in_time && !todayRecord?.out_time) : !!todayRecord?.in_time)
                      ? '#16a34a' 
                      : 'linear-gradient(135deg, #16a34a 0%, #15803d 100%)',
                    color: '#ffffff',
                    cursor: (punchingIn || (allowMultiPunch ? (!!todayRecord?.in_time && !todayRecord?.out_time) : !!todayRecord?.in_time)) ? 'not-allowed' : 'pointer',
                    boxShadow: (allowMultiPunch ? (!!todayRecord?.in_time && !todayRecord?.out_time) : !!todayRecord?.in_time) ? 'none' : '0 4px 12px rgba(22, 163, 74, 0.3)',
                    transition: 'all 0.2s',
                    opacity: (allowMultiPunch ? (!!todayRecord?.in_time && !todayRecord?.out_time) : !!todayRecord?.in_time) ? 0.85 : (punchingIn ? 0.7 : 1)
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 700, fontSize: '0.95rem' }}>
                    <CheckCircle2 size={18} />
                    {punchingIn 
                      ? 'Punching...' 
                      : (allowMultiPunch && todayRecord?.in_time && todayRecord?.out_time 
                          ? `🔄 Punch In (Start P${todayPunchSessions.length + 1})` 
                          : (todayRecord?.in_time ? `✓ Punched In (P${todayPunchSessions.length || 1})` : 'Punch In (P1)'))}
                  </div>
                  <span style={{ fontSize: '0.75rem', marginTop: '0.2rem', opacity: 0.9 }}>
                    {allowMultiPunch && todayRecord?.in_time && todayRecord?.out_time
                      ? 'Resume Duty'
                      : (todayRecord?.in_time ? `In: ${formatTimeIST(todayRecord.in_time)}` : 'Click to Punch In')}
                  </span>
                </button>

                {/* 2. Punch Out Button (Strict 1-Time Rule, Instant 1-Click Response) */}
                <button
                  type="button"
                  disabled={punchingOut || !todayRecord?.in_time || !!todayRecord?.out_time}
                  onClick={handlePunchOut}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '0.9rem 0.75rem',
                    borderRadius: '12px',
                    border: 'none',
                    background: todayRecord?.out_time
                      ? '#64748b'
                      : (todayRecord?.in_time ? 'linear-gradient(135deg, #dc2626 0%, #b91c1c 100%)' : '#94a3b8'),
                    color: '#ffffff',
                    cursor: (!todayRecord?.in_time || todayRecord?.out_time) ? 'not-allowed' : 'pointer',
                    boxShadow: (!todayRecord?.in_time || todayRecord?.out_time) ? 'none' : '0 4px 12px rgba(220, 38, 38, 0.3)',
                    transition: 'all 0.2s',
                    opacity: (!todayRecord?.in_time || todayRecord?.out_time) ? 0.75 : (punchingOut ? 0.7 : 1)
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 700, fontSize: '0.95rem' }}>
                    <XCircle size={18} />
                    {punchingOut 
                      ? 'Punching...' 
                      : (todayRecord?.out_time 
                          ? (allowMultiPunch ? `⏸️ On Break (P${todayPunchSessions.length} Logged)` : '✓ Shift Completed') 
                          : (allowMultiPunch ? `Punch Out (End P${todayPunchSessions.length || 1})` : 'Punch Out'))}
                  </div>
                  <span style={{ fontSize: '0.75rem', marginTop: '0.2rem', opacity: 0.9 }}>
                    {todayRecord?.out_time
                      ? `Out: ${formatTimeIST(todayRecord.out_time)}`
                      : (todayRecord?.in_time ? 'Click to Punch Out' : 'Punch In First')}
                  </span>
                </button>
              </div>

              {allowMultiPunch && todayRecord?.in_time && (
                <div style={{
                  padding: '0.6rem 0.75rem',
                  borderRadius: '10px',
                  background: 'var(--bg-secondary, #f8fafc)',
                  border: '1px solid var(--border-light, #e2e8f0)',
                  fontSize: '0.75rem',
                  color: 'var(--text-secondary, #64748b)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.45rem'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.35rem' }}>
                    <span style={{ fontWeight: 700, color: 'var(--text-primary, #1e293b)', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                      📋 Today's Punches Trail:
                    </span>
                    <span style={{
                      fontSize: '0.72rem',
                      fontWeight: 700,
                      padding: '0.15rem 0.45rem',
                      borderRadius: '6px',
                      background: todayRecord.out_time ? 'rgba(234, 179, 8, 0.15)' : 'rgba(34, 197, 94, 0.15)',
                      color: todayRecord.out_time ? '#b45309' : '#15803d'
                    }}>
                      {todayRecord.out_time ? `⏸️ On Break (P${todayPunchSessions.length} Logged)` : `🟢 Active (P${todayPunchSessions.length || 1} Running)`}
                    </span>
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                    {todayPunchSessions.map((s) => (
                      <span
                        key={s.num}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.28rem',
                          padding: '0.25rem 0.5rem',
                          borderRadius: '6px',
                          background: s.isActive ? 'rgba(34, 197, 94, 0.12)' : 'var(--bg-surface, #ffffff)',
                          border: s.isActive ? '1px solid #22c55e' : '1px solid var(--border-light, #e2e8f0)',
                          color: s.isActive ? '#15803d' : 'var(--text-primary, #334155)',
                          fontSize: '0.72rem',
                          fontWeight: 600
                        }}
                      >
                        <strong style={{ color: s.isActive ? '#16a34a' : 'var(--accent-color, #2563eb)' }}>{s.label}:</strong>
                        <span>{s.inTime}</span>
                        <span style={{ opacity: 0.6 }}>➔</span>
                        {s.outTime ? (
                          <>
                            <span>{s.outTime}</span>
                            {s.duration && <span style={{ opacity: 0.8, fontSize: '0.67rem', color: 'var(--text-secondary)' }}>({s.duration})</span>}
                            <span style={{ color: '#16a34a', fontSize: '0.68rem' }}>✓</span>
                          </>
                        ) : (
                          <span style={{ color: '#16a34a', fontWeight: 700 }}>● Active</span>
                        )}
                      </span>
                    ))}
                  </div>

                  <div style={{ fontSize: '0.68rem', color: 'var(--text-secondary)', display: 'flex', justifyContent: 'space-between', borderTop: '1px dashed var(--border-light, #e2e8f0)', paddingTop: '0.35rem' }}>
                    <span>1st In: <strong style={{ color: '#16a34a' }}>{formatTimeIST(todayRecord.in_time)}</strong></span>
                    {todayRecord.out_time && <span>Last Out: <strong style={{ color: '#dc2626' }}>{formatTimeIST(todayRecord.out_time)}</strong></span>}
                    <span>Total Active: <strong style={{ color: 'var(--accent-color, #2563eb)' }}>{Math.floor(effectiveTotalWorkingMinutes / 60)}h {effectiveTotalWorkingMinutes % 60}m</strong></span>
                  </div>
                </div>
              )}

              {/* Feedback messages */}
              {punchMessage && (
                <div style={{ padding: '0.5rem', borderRadius: '8px', background: '#dcfce7', color: '#166534', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <CheckCircle2 size={14} /> {punchMessage}
                </div>
              )}
              {punchError && (
                <div style={{ padding: '0.65rem 0.85rem', borderRadius: '10px', background: '#fee2e2', color: '#991b1b', fontSize: '0.82rem', display: 'flex', flexDirection: 'column', gap: '0.45rem', border: '1px solid #fecaca' }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem', lineHeight: 1.45 }}>
                    <AlertCircle size={16} style={{ flexShrink: 0, marginTop: '2px', color: '#dc2626' }} />
                    <span style={{ fontWeight: 600 }}>{punchError}</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.2rem' }}>
                    {(moduleAccess?.tracking_policy === 'LIVE_TRACKING' || punchError.includes('Live Tracking')) && (
                      <button
                        type="button"
                        onClick={handleOpenLocationSettings}
                        style={{
                          padding: '5px 12px',
                          borderRadius: '6px',
                          background: '#dc2626',
                          color: '#ffffff',
                          border: 'none',
                          fontWeight: 700,
                          fontSize: '0.76rem',
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          boxShadow: '0 2px 6px rgba(220, 38, 38, 0.25)'
                        }}
                      >
                        <Settings size={13} /> App Settings Me Jayein
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => fetchTodayAttendance(true)}
                      disabled={loadingToday || punchingIn || punchingOut}
                      style={{
                        padding: '5px 12px',
                        borderRadius: '6px',
                        background: '#ffffff',
                        color: '#334155',
                        border: '1px solid #cbd5e1',
                        fontWeight: 600,
                        fontSize: '0.76rem',
                        cursor: 'pointer'
                      }}
                    >
                      Retry Status
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Today's Working Hours & Quick Regularize */}
            <div style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '0.6rem',
              background: 'var(--bg-primary)',
              padding: '1.25rem',
              borderRadius: '14px',
              border: '1px solid var(--border-light)'
            }}>
              <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary)' }}>Today's Time Logged</span>
              
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                {todayRecord?.in_time && !todayRecord?.out_time && (
                  <span style={{
                    width: '10px',
                    height: '10px',
                    borderRadius: '50%',
                    background: '#22c55e',
                    boxShadow: '0 0 10px #22c55e',
                    display: 'inline-block'
                  }}></span>
                )}
                <span style={{ fontSize: '1.85rem', fontWeight: 800, color: 'var(--accent-color)', fontFamily: 'monospace', letterSpacing: '0.02em' }}>
                  {liveDuration}
                </span>
                <span style={{ fontSize: '0.78rem', color: todayRecord?.in_time && !todayRecord?.out_time ? '#16a34a' : 'var(--text-secondary)', fontWeight: 600 }}>
                  {todayRecord?.out_time ? (allowMultiPunch ? '(Paused / On Break)' : '(Final Logged)') : (todayRecord?.in_time ? `● LIVE RUNNING${allowMultiPunch ? ` (P${todayPunchSessions.length || 1})` : ''}` : '(Not Started)')}
                  {todayRecord?._offlinePending && ' · Sync Pending'}
                </span>
              </div>

              <div style={{ borderTop: '1px dashed var(--border-light)', paddingTop: '0.6rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.4rem' }}>
                <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>Missed a punch or taking leave?</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <button
                    type="button"
                    onClick={() => handleOpenRegularizeForDate(getTodayDateString(), todayRecord)}
                    style={{
                      padding: '0.35rem 0.75rem',
                      borderRadius: '8px',
                      border: '1px solid var(--border-light)',
                      background: 'var(--bg-surface)',
                      color: 'var(--accent-color)',
                      fontSize: '0.78rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.3rem'
                    }}
                  >
                    <FileText size={13} /> Apply Missing Punch
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowApplyLeaveModal(true)}
                    style={{
                      padding: '0.35rem 0.75rem',
                      borderRadius: '8px',
                      border: 'none',
                      background: 'var(--accent-color, #2563eb)',
                      color: '#ffffff',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.3rem',
                      boxShadow: '0 2px 6px rgba(37, 99, 235, 0.25)'
                    }}
                  >
                    <Calendar size={13} /> 🌴 Apply Leave
                  </button>
                </div>
              </div>
            </div>

          </div>

          {/* Multi-Shift Selector for Tenant (if multiple shifts configured) */}
          {activeShiftsList.length > 1 && (
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.6rem',
              flexWrap: 'wrap',
              padding: '0.65rem 1rem',
              background: 'var(--bg-surface)',
              borderRadius: '12px',
              border: '1px solid var(--border-light)'
            }}>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
                🏢 Active Shift Policy:
              </span>
              {activeShiftsList.map((shift, idx) => {
                const isSelected = activePunchShift.id === shift.id || activePunchShift.shift_code === shift.shift_code;
                return (
                  <button
                    key={shift.id || idx}
                    type="button"
                    onClick={() => setSelectedPunchShiftIndex(idx)}
                    style={{
                      padding: '0.3rem 0.75rem',
                      borderRadius: '20px',
                      border: isSelected ? '1px solid var(--accent-color, #2563eb)' : '1px solid var(--border-light)',
                      background: isSelected ? 'rgba(37, 99, 235, 0.12)' : 'var(--bg-primary)',
                      color: isSelected ? 'var(--accent-color, #2563eb)' : 'var(--text-secondary)',
                      fontSize: '0.78rem',
                      fontWeight: isSelected ? 700 : 500,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.4rem',
                      transition: 'all 0.15s'
                    }}
                  >
                    <span>{shift.shift_name}</span>
                    <span style={{ opacity: 0.85, fontSize: '0.72rem' }}>
                      ({formatTime12h(shift.start_time)} – {formatTime12h(shift.end_time)})
                    </span>
                    {shift.is_default && (
                      <span style={{ fontSize: '0.65rem', background: '#10b981', color: '#ffffff', padding: '0.05rem 0.35rem', borderRadius: '4px', fontWeight: 700 }}>
                        Default
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* Shift & Short Leave Policy Quota Card */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
            gap: '0.85rem',
            background: 'var(--bg-surface)',
            padding: '1rem 1.25rem',
            borderRadius: '14px',
            border: '1px solid var(--border-light)',
            boxShadow: '0 2px 8px rgba(0,0,0,0.02)'
          }}>
            {/* Shift Timing */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#eff6ff', color: '#2563eb', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <Clock size={18} />
              </div>
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', fontWeight: 600, textTransform: 'uppercase' }}>
                  {activePunchShift.shift_name || 'Regular Shift'}
                </div>
                <div style={{ fontSize: '0.92rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                  {punchShiftGraceInfo.startTime12} – {punchShiftGraceInfo.endTime12}
                </div>
                <div style={{ fontSize: '0.72rem', color: '#16a34a', fontWeight: 600 }}>
                  {punchShiftGraceInfo.graceRange}
                </div>
              </div>
            </div>

            {/* Short Leave 1 */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#f0fdf4', color: '#16a34a', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <Sparkles size={18} />
              </div>
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', fontWeight: 600, textTransform: 'uppercase' }}>
                  {punchShiftGraceInfo.sl1Name}
                </div>
                <div style={{ fontSize: '0.92rem', fontWeight: 700, color: '#16a34a' }}>
                  {shortLeaveUsage.remaining_20_min} / {punchShiftGraceInfo.sl1Quota} Remaining
                </div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                  Allowance: {punchShiftGraceInfo.sl1Mins} Mins Duration
                </div>
              </div>
            </div>

            {/* Short Leave 2 */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#f5f3ff', color: '#7c3aed', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <Calendar size={18} />
              </div>
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', fontWeight: 600, textTransform: 'uppercase' }}>
                  {punchShiftGraceInfo.sl2Name}
                </div>
                <div style={{ fontSize: '0.92rem', fontWeight: 700, color: '#7c3aed' }}>
                  {shortLeaveUsage.remaining_2_hr} / {punchShiftGraceInfo.sl2Quota} Remaining
                </div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                  Allowance: {punchShiftGraceInfo.sl2Mins} Mins Duration
                </div>
              </div>
            </div>

            {/* Monthly Policy & Rules */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#fffbeb', color: '#d97706', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <Info size={18} />
              </div>
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', fontWeight: 600, textTransform: 'uppercase' }}>
                  Monthly Policy
                </div>
                <div style={{ fontSize: '0.92rem', fontWeight: 700, color: '#d97706' }}>
                  {shortLeaveUsage.total_used} / {punchShiftGraceInfo.totalSlQuota} Used
                </div>
                <div style={{ fontSize: '0.72rem', color: '#ef4444', fontWeight: 600 }}>
                  Mon-Sat: &lt; {punchShiftGraceInfo.minAbsentHours} = Absent
                </div>
              </div>
            </div>
          </div>

          {/* Employee Leave Balance Ledger (CL / SL / EL / Encashment Policy) */}
          <div className="card" style={{
            padding: '1.25rem',
            background: 'var(--bg-surface)',
            borderRadius: '16px',
            border: '1px solid var(--border-light)',
            display: 'flex',
            flexDirection: 'column',
            gap: '1rem'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Calendar size={18} color="var(--accent-color, #2563eb)" />
                <h3 style={{ fontSize: '0.95rem', fontWeight: 700, margin: 0 }}>Leave Quota & Balance Ledger</h3>
                <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', background: 'var(--bg-primary)', padding: '0.15rem 0.5rem', borderRadius: '6px' }}>Annual Quota</span>
              </div>
              <button
                type="button"
                onClick={() => setShowApplyLeaveModal(true)}
                style={{
                  background: 'rgba(37, 99, 235, 0.1)',
                  color: 'var(--accent-color, #2563eb)',
                  border: '1px solid rgba(37, 99, 235, 0.25)',
                  padding: '0.35rem 0.75rem',
                  borderRadius: '7px',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.3rem'
                }}
              >
                + New Application
              </button>
            </div>

            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
              gap: '1rem'
            }}>
              {/* Casual Leave Card */}
              <div style={{
                background: 'var(--bg-primary)',
                border: '1px solid var(--border-light)',
                borderRadius: '12px',
                padding: '1rem',
                borderTop: '3px solid #2563eb'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.35rem' }}>
                  <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-secondary)' }}>Casual Leave (CL)</span>
                  <span style={{ fontSize: '0.68rem', fontWeight: 700, color: '#2563eb', background: '#eff6ff', padding: '0.1rem 0.4rem', borderRadius: '4px' }}>Day-1 Unlocked</span>
                </div>
                <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                  {leaveBalance?.cl?.remaining ?? 8} <span style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-secondary)' }}>/ {leaveBalance?.cl?.quota ?? 8} days left</span>
                </div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '0.35rem' }}>
                  Availed: {leaveBalance?.cl?.availed ?? 0} days
                </div>
              </div>

              {/* Sick Leave Card */}
              <div style={{
                background: 'var(--bg-primary)',
                border: '1px solid var(--border-light)',
                borderRadius: '12px',
                padding: '1rem',
                borderTop: '3px solid #16a34a'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.35rem' }}>
                  <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-secondary)' }}>Sick Leave (SL)</span>
                  <span style={{ fontSize: '0.68rem', fontWeight: 700, color: '#16a34a', background: '#f0fdf4', padding: '0.1rem 0.4rem', borderRadius: '4px' }}>Medical</span>
                </div>
                <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                  {leaveBalance?.sl?.remaining ?? 6} <span style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-secondary)' }}>/ {leaveBalance?.sl?.quota ?? 6} days left</span>
                </div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '0.35rem' }}>
                  Availed: {leaveBalance?.sl?.availed ?? 0} days
                </div>
              </div>

              {/* Earned Leave Card (with 1-Yr Lock-in) */}
              <div style={{
                background: 'var(--bg-primary)',
                border: '1px solid var(--border-light)',
                borderRadius: '12px',
                padding: '1rem',
                borderTop: '3px solid #9333ea'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.35rem' }}>
                  <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-secondary)' }}>Earned Leave (EL)</span>
                  {leaveBalance?.el?.isLocked ? (
                    <span style={{ fontSize: '0.68rem', fontWeight: 700, color: '#d97706', background: '#fef3c7', padding: '0.1rem 0.4rem', borderRadius: '4px' }}>🔒 1-Yr Lockin</span>
                  ) : (
                    <span style={{ fontSize: '0.68rem', fontWeight: 700, color: '#9333ea', background: '#faf5ff', padding: '0.1rem 0.4rem', borderRadius: '4px' }}>Unlocked</span>
                  )}
                </div>
                {leaveBalance?.el?.isLocked ? (
                  <div>
                    <div style={{ fontSize: '1rem', fontWeight: 700, color: '#d97706', marginTop: '0.2rem' }}>
                      Locked during probation
                    </div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '0.3rem' }}>
                      Unlocks after 12 months (Accrues {leaveBalance?.el?.quota || 15} days/yr; valid 3 yrs or encashable).
                    </div>
                  </div>
                ) : (
                  <div>
                    <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                      {leaveBalance?.el?.remaining ?? 15} <span style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-secondary)' }}>/ {leaveBalance?.el?.quota ?? 15} days left</span>
                    </div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '0.35rem' }}>
                      Availed: {leaveBalance?.el?.availed ?? 0} days • Valid 3 yrs
                    </div>
                  </div>
                )}
              </div>

              {/* Compensatory Off (CPL) Card */}
              <div style={{
                background: 'var(--bg-primary)',
                border: '1px solid var(--border-light)',
                borderRadius: '12px',
                padding: '1rem',
                borderTop: '3px solid #4f46e5'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.35rem' }}>
                  <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-secondary)' }}>Compensatory Off (CPL)</span>
                  <span style={{ fontSize: '0.68rem', fontWeight: 700, color: '#4f46e5', background: '#eef2ff', padding: '0.1rem 0.4rem', borderRadius: '4px' }}>Comp-Off</span>
                </div>
                <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                  {leaveBalance?.cpl?.balance ?? 0} <span style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-secondary)' }}>/ {leaveBalance?.cpl?.earned ?? 0} days earned</span>
                </div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '0.35rem' }}>
                  Availed: {leaveBalance?.cpl?.availed ?? 0} days • Valid {leaveBalance?.cpl?.validityDays ?? 60} days
                </div>
              </div>
            </div>
          </div>

        </div>
      )}

      {/* ========================================================================================= */}
      {/* TAB: MY LEAVES (DEDICATED LEAVE APPLICATIONS & BALANCE VIEW)                                */}
      {/* ========================================================================================= */}
      {activeTab === 'my_leaves' && visibleTabs.some(t => t.id === 'my_leaves') && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          
          {/* Header Action Card */}
          <div className="card" style={{
            padding: '1.25rem',
            background: 'var(--bg-surface)',
            borderRadius: '16px',
            border: '1px solid var(--border-light)',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '1rem'
          }}>
            <div>
              <h2 style={{ fontSize: '1.2rem', fontWeight: 700, margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Calendar size={20} style={{ color: 'var(--accent-color)' }} />
                <span>My Leave Applications & Balances</span>
              </h2>
              <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: '0.2rem 0 0 0' }}>
                Apply for leaves and track your approval status from HOD / Manager
              </p>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => setShowApplyLeaveModal(true)}
                className="btn-action-primary"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.45rem',
                  padding: '0.6rem 1.15rem',
                  borderRadius: '10px',
                  background: 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)',
                  color: '#ffffff',
                  fontWeight: 600,
                  fontSize: '0.86rem',
                  border: 'none',
                  cursor: 'pointer',
                  boxShadow: '0 2px 8px rgba(37,99,235,0.25)'
                }}
              >
                <Calendar size={15} /> Apply Leave
              </button>
            </div>
          </div>

          {/* Leave Balance Summary KPI Cards */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            gap: '1rem'
          }}>
            <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-light)', borderRadius: '12px', padding: '1rem', borderTop: '3px solid #059669' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.35rem' }}>
                <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-secondary)' }}>Casual Leave (CL)</span>
                <span style={{ fontSize: '0.68rem', fontWeight: 700, color: '#059669', background: '#ecfdf5', padding: '0.1rem 0.4rem', borderRadius: '4px' }}>Paid</span>
              </div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                {leaveBalance?.cl?.remaining ?? 12} <span style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-secondary)' }}>/ {leaveBalance?.cl?.quota ?? 12} days left</span>
              </div>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '0.35rem' }}>
                Availed: {leaveBalance?.cl?.availed ?? 0} days
              </div>
            </div>

            <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-light)', borderRadius: '12px', padding: '1rem', borderTop: '3px solid #2563eb' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.35rem' }}>
                <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-secondary)' }}>Sick Leave (SL)</span>
                <span style={{ fontSize: '0.68rem', fontWeight: 700, color: '#2563eb', background: '#eff6ff', padding: '0.1rem 0.4rem', borderRadius: '4px' }}>Paid</span>
              </div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                {leaveBalance?.sl?.remaining ?? 7} <span style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-secondary)' }}>/ {leaveBalance?.sl?.quota ?? 7} days left</span>
              </div>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '0.35rem' }}>
                Availed: {leaveBalance?.sl?.availed ?? 0} days
              </div>
            </div>

            {leaveBalance?.el && (
              <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-light)', borderRadius: '12px', padding: '1rem', borderTop: '3px solid #d97706' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.35rem' }}>
                  <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-secondary)' }}>Earned Leave (EL)</span>
                  <span style={{ fontSize: '0.68rem', fontWeight: 700, color: '#d97706', background: '#fffbeb', padding: '0.1rem 0.4rem', borderRadius: '4px' }}>Privilege</span>
                </div>
                <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                  {leaveBalance?.el?.remaining ?? 15} <span style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-secondary)' }}>/ {leaveBalance?.el?.quota ?? 15} days left</span>
                </div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '0.35rem' }}>
                  Availed: {leaveBalance?.el?.availed ?? 0} days
                </div>
              </div>
            )}

            <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-light)', borderRadius: '12px', padding: '1rem', borderTop: '3px solid #4f46e5' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.35rem' }}>
                <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-secondary)' }}>Compensatory Off (CPL)</span>
                <span style={{ fontSize: '0.68rem', fontWeight: 700, color: '#4f46e5', background: '#eef2ff', padding: '0.1rem 0.4rem', borderRadius: '4px' }}>Comp-Off</span>
              </div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                {leaveBalance?.cpl?.balance ?? 0} <span style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-secondary)' }}>/ {leaveBalance?.cpl?.earned ?? 0} days earned</span>
              </div>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '0.35rem' }}>
                Availed: {leaveBalance?.cpl?.availed ?? 0} days
              </div>
            </div>
          </div>

          {/* Leave Applications Table */}
          <LeaveApplicationsTable
            records={myLeaves}
            loading={myLeaveState.scope !== leaveHistoryScope || myLeaveState.loading}
            error={myLeaveState.scope === leaveHistoryScope ? myLeaveState.error : null}
            scope={leaveHistoryScope}
            onRefresh={() => { fetchMyLeaves(false, true); fetchLeaveBalance(false, true); }}
            processing={Boolean(cancellingLeaveId)}
            onCancel={handleCancelMyLeave}
            hideRefresh={true}
            viewMode={myLeaveViewMode}
            onViewModeChange={setMyLeaveViewMode}
            hideViewToggle={true}
          />
        </div>
      )}

      {/* ========================================================================================= */}
      {/* TAB 2: MY MONTHLY ATTENDANCE */}
      {/* ========================================================================================= */}
      {activeTab === 'monthly_logs' && visibleTabs.some(t => t.id === 'monthly_logs') && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          
          {/* Monthly Attendance KPIs & History Matrix */}
          <div className="card" style={{ padding: '1.25rem', background: 'var(--bg-surface)', borderRadius: '16px', border: '1px solid var(--border-light)' }}>
            
            {/* Header with Month/Year picker and View Toggle */}
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', marginBottom: '1.25rem' }}>
              <div>
                <h2 style={{ fontSize: '1.15rem', fontWeight: 700, margin: 0, color: 'var(--text-primary)' }}>My Monthly Attendance</h2>
                <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: '0.15rem 0 0 0' }}>
                  Detailed punch records, shift status, working hours, and regularized days
                </p>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginLeft: 'auto', flexShrink: 0, justifyContent: 'flex-end' }}>
                {/* Month selector */}
                <select
                  value={historyMonth}
                  onChange={(e) => setHistoryMonth(parseInt(e.target.value, 10))}
                  style={{
                    padding: '0.45rem 0.75rem',
                    borderRadius: '8px',
                    border: '1px solid var(--border-light)',
                    background: 'var(--bg-primary)',
                    color: 'var(--text-primary)',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    outline: 'none'
                  }}
                >
                  {Array.from({ length: 12 }, (_, i) => i + 1).map(m => (
                    <option key={m} value={m}>
                      {new Date(2000, m - 1, 1).toLocaleString('en-US', { month: 'long' })}
                    </option>
                  ))}
                </select>

                {/* Year selector */}
                <select
                  value={historyYear}
                  onChange={(e) => setHistoryYear(parseInt(e.target.value, 10))}
                  style={{
                    padding: '0.45rem 0.75rem',
                    borderRadius: '8px',
                    border: '1px solid var(--border-light)',
                    background: 'var(--bg-primary)',
                    color: 'var(--text-primary)',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    outline: 'none'
                  }}
                >
                  {[historyYear - 1, historyYear, historyYear + 1].map(y => (
                    <option key={y} value={y}>{y}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* KPI Summary Cards */}
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
              gap: '0.75rem',
              marginBottom: '1.25rem'
            }}>
              <div style={{ padding: '0.85rem', borderRadius: '12px', background: 'var(--bg-primary)', border: '1px solid var(--border-light)', textAlign: 'center' }}>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', fontWeight: 600 }}>DAYS PRESENT</span>
                <span style={{ fontSize: '1.35rem', fontWeight: 800, color: '#16a34a' }}>{historySummary.totalPresent || 0}</span>
              </div>
              <div style={{ padding: '0.85rem', borderRadius: '12px', background: 'var(--bg-primary)', border: '1px solid var(--border-light)', textAlign: 'center' }}>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', fontWeight: 600 }}>ABSENT</span>
                <span style={{ fontSize: '1.35rem', fontWeight: 800, color: '#dc2626' }}>{historySummary.totalAbsent || 0}</span>
              </div>
              <div style={{ padding: '0.85rem', borderRadius: '12px', background: 'var(--bg-primary)', border: '1px solid var(--border-light)', textAlign: 'center' }}>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', fontWeight: 600 }}>HALF DAYS</span>
                <span style={{ fontSize: '1.35rem', fontWeight: 800, color: '#ea580c' }}>{historySummary.totalHalfDay || 0}</span>
              </div>
              <div style={{ padding: '0.85rem', borderRadius: '12px', background: 'var(--bg-primary)', border: '1px solid var(--border-light)', textAlign: 'center' }}>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', fontWeight: 600 }}>LATE IN</span>
                <span style={{ fontSize: '1.35rem', fontWeight: 800, color: '#d97706' }}>{historySummary.totalLate || 0}</span>
              </div>
              <div style={{ padding: '0.85rem', borderRadius: '12px', background: 'var(--bg-primary)', border: '1px solid var(--border-light)', textAlign: 'center' }}>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', fontWeight: 600 }}>MISSED PUNCH</span>
                <span style={{ fontSize: '1.35rem', fontWeight: 800, color: '#ef4444' }}>{historySummary.totalMissedPunches || 0}</span>
              </div>
              <div style={{ padding: '0.85rem', borderRadius: '12px', background: 'var(--bg-primary)', border: '1px solid var(--border-light)', textAlign: 'center' }}>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', fontWeight: 600 }}>REGULARIZED</span>
                <span style={{ fontSize: '1.35rem', fontWeight: 800, color: '#4f46e5' }}>{historySummary.totalRegularized || 0}</span>
              </div>
              <div style={{ padding: '0.85rem', borderRadius: '12px', background: 'var(--bg-primary)', border: '1px solid var(--border-light)', textAlign: 'center' }}>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', fontWeight: 600 }}>TOTAL HOURS</span>
                <span style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--accent-color)' }}>{historySummary.totalHoursFormatted || '0h'}</span>
              </div>
            </div>

            {/* Attendance History Table */}
            <div style={{ overflowX: 'auto', borderRadius: '10px', border: '1px solid var(--border-light)' }}>
              <MobileTableView id="Attendance/AttendanceModule-1" view={monthlyViewMode} hideToggle={true}><table style={{ width: '100%', minWidth: '100%', tableLayout: 'fixed', borderCollapse: 'separate', borderSpacing: 0, textAlign: 'left', fontSize: '0.84rem' }}>
                <thead>
                  <tr style={{ background: 'var(--bg-primary)', borderBottom: '1px solid var(--border-light)', color: 'var(--text-secondary)' }}>
                    <th style={{ width: '12%', padding: '0.75rem 1rem', fontWeight: 600 }}>Date</th>
                    <th style={{ width: '8%', padding: '0.75rem 1rem', fontWeight: 600 }}>Day</th>
                    <th style={{ width: '11%', padding: '0.75rem 1rem', fontWeight: 600 }}>In Time</th>
                    <th style={{ width: '11%', padding: '0.75rem 1rem', fontWeight: 600 }}>Out Time</th>
                    <th style={{ width: '11%', padding: '0.75rem 1rem', fontWeight: 600 }}>Total Hours</th>
                    <th style={{ width: '17%', padding: '0.75rem 1rem', fontWeight: 600 }}>Status & Short Leave</th>
                    <th style={{ width: '21%', padding: '0.75rem 1rem', fontWeight: 600 }}>Method / Shift Remarks</th>
                    <th style={{ width: '9%', padding: '0.75rem 1rem', fontWeight: 600, textAlign: 'right' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {historyRecords.length === 0 ? (
                    <tr>
                      <td colSpan={8} style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
                        No attendance records logged for this month.
                      </td>
                    </tr>
                  ) : (
                    historyRecords.map((r, idx) => {
                      const d = new Date(r.attendance_date + 'T00:00:00');
                      const dayName = d.toLocaleDateString('en-US', { weekday: 'short' });
                      const hasMissingPunch = (!r.in_time || !r.out_time) && r.attendance_date !== getTodayDateString();

                      return (
                        <tr
                          key={r.id || idx}
                          style={{
                            borderBottom: '1px solid var(--border-light)',
                            backgroundColor: idx % 2 === 0 ? 'transparent' : 'var(--table-alt-row, rgba(0,0,0,0.01))'
                          }}
                        >
                          <td style={{ padding: '0.75rem 1rem', fontWeight: 600 }}>{r.attendance_date}</td>
                          <td style={{ padding: '0.75rem 1rem', color: 'var(--text-secondary)' }}>{dayName}</td>
                          <td style={{ padding: '0.75rem 1rem', color: r.in_time ? 'var(--text-primary)' : '#ef4444', fontWeight: r.in_time ? 500 : 600 }}>
                            {r.in_time ? formatTimeIST(r.in_time) : 'Missed In'}
                          </td>
                          <td style={{ padding: '0.75rem 1rem', color: r.out_time ? 'var(--text-primary)' : (r.attendance_date === getTodayDateString() ? 'var(--text-secondary)' : '#ef4444'), fontWeight: r.out_time ? 500 : 600 }}>
                            {r.out_time ? formatTimeIST(r.out_time) : (r.attendance_date === getTodayDateString() ? 'Working...' : 'Missed Out')}
                          </td>
                          <td style={{ padding: '0.75rem 1rem', fontWeight: 600, color: 'var(--accent-color)' }}>
                            {formatMinutesToHours(r.total_working_minutes)}
                          </td>
                          <td style={{ padding: '0.75rem 1rem' }}>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', alignItems: 'flex-start' }}>
                              {renderStatusBadge(r.status, r.is_regularized, r.remarks)}
                              {renderShortLeaveBadge(r)}
                            </div>
                          </td>
                          <td style={{ padding: '0.75rem 1rem', fontSize: '0.78rem', color: 'var(--text-secondary)', maxWidth: '280px' }}>
                            {(() => {
                              if (r.is_regularized) {
                                return <span title={r.remarks} style={{ color: '#4f46e5', fontWeight: 500 }}>Regularized by HOD</span>;
                              }
                              const cleanRem = (r.remarks || '').replace(/\[SessionStart:[^\]]+\]/gi, '').trim();
                              // Strip internal bracketed session tags from table cell, keeping clean remark for display
                              const mainText = cleanRem.replace(/\[P\d+[^\]]+\]/gi, '').replace(/\s*\|\s*$/, '').trim();
                              const sessionCount = (cleanRem.match(/\[P\d+\s+OUT:/gi) || []).length;

                              return (
                                <span title={cleanRem || r.in_method || 'WEB_PUNCH'} style={{ lineHeight: 1.35, display: 'inline-block' }}>
                                  {mainText || (sessionCount > 0 ? `${sessionCount} Session${sessionCount > 1 ? 's' : ''} Completed` : (r.in_method || 'WEB_PUNCH'))}
                                  {sessionCount > 1 && (
                                    <span style={{ display: 'inline-block', marginLeft: '0.35rem', fontSize: '0.68rem', padding: '1px 5px', borderRadius: '4px', background: '#e0f2fe', color: '#0369a1', fontWeight: 600 }}>
                                      {sessionCount} Sessions
                                    </span>
                                  )}
                                </span>
                              );
                            })()}
                          </td>
                          <td style={{ padding: '0.75rem 1rem', textAlign: 'right' }}>
                            {hasMissingPunch || r.status === 'MISSED_PUNCH' || !r.out_time ? (
                              <button
                                type="button"
                                onClick={() => handleOpenRegularizeForDate(r.attendance_date, r)}
                                style={{
                                  padding: '0.25rem 0.55rem',
                                  borderRadius: '6px',
                                  border: '1px solid #c7d2fe',
                                  background: '#eef2ff',
                                  color: '#4338ca',
                                  fontSize: '0.75rem',
                                  fontWeight: 600,
                                  cursor: 'pointer'
                                }}
                              >
                                Regularize
                              </button>
                            ) : (
                              <span style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table></MobileTableView>
            </div>

          </div>

        </div>
      )}

      {/* ========================================================================================= */}
      {/* TAB 2: MISSING PUNCH REGULARIZATION (APPLY & MY REQUESTS) */}
      {/* ========================================================================================= */}
      {activeTab === 'regularization' && visibleTabs.some(t => t.id === 'regularization') && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          
          {/* Header Action Card */}
          <div className="card" style={{
            padding: '1.25rem',
            background: 'var(--bg-surface)',
            borderRadius: '16px',
            border: '1px solid var(--border-light)',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '1rem'
          }}>
            <div>
              <h2 style={{ fontSize: '1.2rem', fontWeight: 700, margin: 0 }}>My Missing Punch</h2>
              <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: '0.2rem 0 0 0' }}>
                Track the status of your missing attendance applications submitted for HOD approval
              </p>
            </div>

            <button
              type="button"
              onClick={() => handleOpenRegularizeForDate(getTodayDateString())}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.45rem',
                padding: '0.6rem 1.1rem',
                borderRadius: '10px',
                border: 'none',
                background: 'var(--accent-color)',
                color: '#ffffff',
                fontWeight: 600,
                fontSize: '0.88rem',
                cursor: 'pointer',
                boxShadow: '0 4px 12px rgba(59, 130, 246, 0.25)'
              }}
            >
              <Send size={16} /> Apply New Missing Attendance
            </button>
          </div>

          {/* User's Requests Table */}
          <div className="card" style={{ padding: '1.25rem', background: 'var(--bg-surface)', borderRadius: '16px', border: '1px solid var(--border-light)' }}>
            
            {/* Header */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: 'var(--text-primary)' }}>Application Records</h3>
                <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>Track submission history and approval decisions ({myRequests.length} records)</p>
              </div>
            </div>

            <div style={{ overflowX: 'auto', borderRadius: '10px', border: '1px solid var(--border-light)' }}>
              <MobileTableView id="Attendance/AttendanceModule-2" view={regularizationViewMode} hideToggle={true}><table style={{ width: '100%', minWidth: '100%', tableLayout: 'fixed', borderCollapse: 'separate', borderSpacing: 0, textAlign: 'left', fontSize: '0.84rem' }}>
                <thead>
                  <tr style={{ background: 'var(--bg-primary)', borderBottom: '1px solid var(--border-light)', color: 'var(--text-secondary)' }}>
                    <th style={{ width: '11%', padding: '0.75rem 1rem', fontWeight: 600 }}>Applied On</th>
                    <th style={{ width: '10%', padding: '0.75rem 1rem', fontWeight: 600 }}>Missing Date</th>
                    <th style={{ width: '10%', padding: '0.75rem 1rem', fontWeight: 600 }}>Missing Type</th>
                    <th style={{ width: '14%', padding: '0.75rem 1rem', fontWeight: 600 }}>Requested Punch Times</th>
                    <th style={{ width: '16%', padding: '0.75rem 1rem', fontWeight: 600 }}>Reason & Remarks</th>
                    <th style={{ width: '12%', padding: '0.75rem 1rem', fontWeight: 600 }}>Assigned HOD</th>
                    <th style={{ width: '10%', padding: '0.75rem 1rem', fontWeight: 600 }}>Status</th>
                    <th style={{ width: '10%', padding: '0.75rem 1rem', fontWeight: 600 }}>HOD Action / Remarks</th>
                    <th style={{ width: '7%', padding: '0.75rem 1rem', fontWeight: 600, textAlign: 'right' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {myRequests.length === 0 ? (
                    <tr>
                      <td colSpan={9} style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
                        You have not submitted any regularization requests yet.
                      </td>
                    </tr>
                  ) : (
                    myRequests.map((r, idx) => {
                      const reqInFormatted = r.requested_in_time ? formatTimeIST(r.requested_in_time) : '—';
                      const reqOutFormatted = r.requested_out_time ? formatTimeIST(r.requested_out_time) : '—';

                      return (
                        <tr key={r.id || idx} style={{ borderBottom: '1px solid var(--border-light)', backgroundColor: idx % 2 === 0 ? 'transparent' : 'var(--table-alt-row, rgba(0,0,0,0.01))' }}>
                          <td style={{ padding: '0.75rem 1rem', color: 'var(--text-secondary)' }}>
                            <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{formatDateIST(r.created_at)}</div>
                            <div style={{ fontSize: '0.72rem' }}>{formatTimeIST(r.created_at)} IST</div>
                          </td>
                          <td style={{ padding: '0.75rem 1rem', fontWeight: 600 }}>{r.attendance_date}</td>
                          <td style={{ padding: '0.75rem 1rem' }}>
                            <span style={{ fontSize: '0.75rem', padding: '0.15rem 0.5rem', borderRadius: '4px', background: 'var(--bg-primary)', border: '1px solid var(--border-light)', fontWeight: 600 }}>
                              {r.request_type === 'MISSED_IN' ? 'In Time Only' : (r.request_type === 'MISSED_OUT' ? 'Out Time Only' : 'Both In & Out')}
                            </span>
                          </td>
                          <td style={{ padding: '0.75rem 1rem' }}>
                            <div style={{ fontSize: '0.8rem', fontWeight: 500 }}>
                              {r.request_type !== 'MISSED_OUT' && <span style={{ color: '#16a34a' }}>In: {reqInFormatted} </span>}
                              {r.request_type !== 'MISSED_IN' && <span style={{ color: '#dc2626' }}>Out: {reqOutFormatted}</span>}
                            </div>
                          </td>
                          <td style={{ padding: '0.75rem 1rem', maxWidth: '200px' }}>
                            <div style={{ fontWeight: 600, fontSize: '0.8rem' }}>{r.reason_type}</div>
                            <div style={{ color: 'var(--text-secondary)', fontSize: '0.75rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {r.reason_details}
                            </div>
                          </td>
                          <td style={{ padding: '0.75rem 1rem', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>
                            {r.assigned_hod_name || r.assigned_hod_email || 'HOD / Manager'}
                          </td>
                          <td style={{ padding: '0.75rem 1rem' }}>
                            {r.status === 'PENDING' && (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', padding: '0.2rem 0.55rem', borderRadius: '12px', fontSize: '0.75rem', fontWeight: 600, background: '#fef3c7', color: '#92400e' }}>
                                <Clock size={12} /> Pending HOD
                              </span>
                            )}
                            {r.status === 'APPROVED' && (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', padding: '0.2rem 0.55rem', borderRadius: '12px', fontSize: '0.75rem', fontWeight: 600, background: '#dcfce7', color: '#166534' }}>
                                <CheckCircle2 size={12} /> Approved
                              </span>
                            )}
                            {r.status === 'REJECTED' && (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', padding: '0.2rem 0.55rem', borderRadius: '12px', fontSize: '0.75rem', fontWeight: 600, background: '#fee2e2', color: '#991b1b' }}>
                                <XCircle size={12} /> Rejected
                              </span>
                            )}
                            {r.status === 'CANCELLED' && (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', padding: '0.2rem 0.55rem', borderRadius: '12px', fontSize: '0.75rem', fontWeight: 600, background: '#f1f5f9', color: '#475569' }}>
                                <XCircle size={12} /> Cancelled
                              </span>
                            )}
                          </td>
                          <td style={{ padding: '0.75rem 1rem', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                            {r.action_at ? (
                              <div>
                                <span style={{ fontWeight: 500, color: 'var(--text-primary)' }}>{r.action_by_name || (r.status === 'CANCELLED' ? 'You' : 'HOD')}: </span>
                                <span>{r.action_remarks || (r.status === 'APPROVED' ? 'Approved' : (r.status === 'CANCELLED' ? 'Cancelled by employee' : 'Rejected'))}</span>
                              </div>
                            ) : (
                              'Waiting for review'
                            )}
                          </td>
                          <td style={{ padding: '0.75rem 1rem', textAlign: 'right' }}>
                            {r.status === 'PENDING' ? (
                              <button
                                type="button"
                                disabled={cancellingRequestId === r.id}
                                onClick={() => handleCancelRegularization(r)}
                                style={{
                                  padding: '0.28rem 0.65rem',
                                  borderRadius: '6px',
                                  border: '1px solid #fecaca',
                                  background: '#fef2f2',
                                  color: '#dc2626',
                                  fontSize: '0.75rem',
                                  fontWeight: 600,
                                  cursor: cancellingRequestId === r.id ? 'not-allowed' : 'pointer',
                                  opacity: cancellingRequestId === r.id ? 0.65 : 1
                                }}
                              >
                                {cancellingRequestId === r.id ? 'Cancelling...' : 'Cancel'}
                              </button>
                            ) : (
                              <span style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table></MobileTableView>
            </div>
          </div>

        </div>
      )}

      {/* ========================================================================================= */}
      {/* TAB 3: HOD APPROVALS CONSOLE (FOR MANAGERS / HOD / ADMIN) */}
      {/* ========================================================================================= */}
      {activeTab === 'hod_approvals' && visibleTabs.some(t => t.id === 'hod_approvals') && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          
          {/* Top Filter Bar */}
          <div className="card" style={{
            padding: '1.15rem 1.25rem',
            background: 'var(--bg-surface)',
            borderRadius: '16px',
            border: '1px solid var(--border-light)',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.85rem'
          }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.85rem' }}>
              <div>
                <h2 style={{ fontSize: '1.2rem', fontWeight: 700, margin: 0 }}>HOD Approval Console</h2>
                <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: '0.15rem 0 0 0' }}>
                  Review employee regularization requests and leave applications. Approved actions update attendance records automatically.
                </p>
              </div>

              {/* Compact Inline Sub-Tab Switcher: Regularization Requests vs Leave Applications */}
              <div style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                background: 'var(--bg-primary)',
                padding: '0.28rem',
                borderRadius: '10px',
                border: '1px solid var(--border-light)',
                marginLeft: 'auto',
                flexShrink: 0
              }}>
                <button
                  type="button"
                  onClick={() => setHodApprovalSubTab('regularization')}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.4rem',
                    padding: '0.45rem 0.85rem',
                    borderRadius: '8px',
                    border: 'none',
                    background: hodApprovalSubTab === 'regularization' ? 'var(--accent-color, #2563eb)' : 'transparent',
                    color: hodApprovalSubTab === 'regularization' ? '#ffffff' : 'var(--text-secondary)',
                    fontWeight: 700,
                    fontSize: '0.8rem',
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                    transition: 'all 0.15s ease'
                  }}
                >
                  <Clock size={14} />
                  <span>Punch Regularization Requests</span>
                  <span style={{
                    background: hodApprovalSubTab === 'regularization' ? 'rgba(255,255,255,0.25)' : 'var(--border-light)',
                    color: hodApprovalSubTab === 'regularization' ? '#ffffff' : 'var(--text-secondary)',
                    padding: '0.08rem 0.42rem',
                    borderRadius: '8px',
                    fontSize: '0.7rem',
                    fontWeight: 800
                  }}>
                    {hodCounts.pending}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setHodApprovalSubTab('leaves')}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.4rem',
                    padding: '0.45rem 0.85rem',
                    borderRadius: '8px',
                    border: 'none',
                    background: hodApprovalSubTab === 'leaves' ? 'var(--accent-color, #2563eb)' : 'transparent',
                    color: hodApprovalSubTab === 'leaves' ? '#ffffff' : 'var(--text-secondary)',
                    fontWeight: 700,
                    fontSize: '0.8rem',
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                    transition: 'all 0.15s ease'
                  }}
                >
                  <Calendar size={14} />
                  <span>🌴 Leave Applications</span>
                  <span style={{
                    background: hodApprovalSubTab === 'leaves' ? 'rgba(255,255,255,0.25)' : 'var(--border-light)',
                    color: hodApprovalSubTab === 'leaves' ? '#ffffff' : 'var(--text-secondary)',
                    padding: '0.08rem 0.42rem',
                    borderRadius: '8px',
                    fontSize: '0.7rem',
                    fontWeight: 800
                  }}>
                    {hodLeaveCounts.pending}
                  </span>
                </button>
              </div>
            </div>

            {/* 1. Regularization Filters (1 crisp row — Refresh & Layout Toggle are unified at top header) */}
            {hodApprovalSubTab === 'regularization' && (
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.6rem', width: '100%', borderTop: '1px solid var(--border-light)', paddingTop: '0.85rem' }}>
              {/* Search Box (Sabse Aage — matching Team Attendance Report) */}
              <div style={{ position: 'relative' }}>
                <Search size={15} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-secondary)' }} />
                <input
                  type="text"
                  placeholder="Search employee, date, reason..."
                  value={hodSearchQuery}
                  onChange={(e) => setHodSearchQuery(e.target.value)}
                  style={{
                    padding: '0.45rem 0.75rem 0.45rem 2rem',
                    borderRadius: '8px',
                    border: '1px solid var(--border-light)',
                    background: 'var(--bg-primary)',
                    color: 'var(--text-primary)',
                    fontSize: '0.82rem',
                    outline: 'none',
                    width: '240px'
                  }}
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', background: 'var(--bg-primary)', padding: '0.25rem', borderRadius: '10px', border: '1px solid var(--border-light)', gap: '0.25rem', flexWrap: 'wrap' }}>
                {/* 1. Pending Pill */}
                <button
                  type="button"
                  onClick={() => {
                    setHodStatusFilter('PENDING');
                    setSelectedHodRequests(new Set());
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.4rem',
                    padding: '0.4rem 0.85rem',
                    borderRadius: '7px',
                    border: 'none',
                    background: hodStatusFilter === 'PENDING' ? '#fef3c7' : 'transparent',
                    color: hodStatusFilter === 'PENDING' ? '#92400e' : 'var(--text-secondary)',
                    fontWeight: 700,
                    fontSize: '0.82rem',
                    cursor: 'pointer',
                    transition: 'all 0.15s'
                  }}
                >
                  <Clock size={14} />
                  <span>Pending Approval</span>
                  <span style={{
                    background: hodStatusFilter === 'PENDING' ? '#f59e0b' : 'var(--border-light)',
                    color: hodStatusFilter === 'PENDING' ? '#ffffff' : 'var(--text-secondary)',
                    padding: '0.1rem 0.45rem',
                    borderRadius: '10px',
                    fontSize: '0.72rem',
                    fontWeight: 800
                  }}>
                    {hodCounts.pending}
                  </span>
                </button>

                {/* 2. Approved Pill */}
                <button
                  type="button"
                  onClick={() => {
                    setHodStatusFilter('APPROVED');
                    setSelectedHodRequests(new Set());
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.4rem',
                    padding: '0.4rem 0.85rem',
                    borderRadius: '7px',
                    border: 'none',
                    background: hodStatusFilter === 'APPROVED' ? '#dcfce7' : 'transparent',
                    color: hodStatusFilter === 'APPROVED' ? '#166534' : 'var(--text-secondary)',
                    fontWeight: 700,
                    fontSize: '0.82rem',
                    cursor: 'pointer',
                    transition: 'all 0.15s'
                  }}
                >
                  <CheckCircle2 size={14} />
                  <span>Approved History</span>
                  <span style={{
                    background: hodStatusFilter === 'APPROVED' ? '#16a34a' : 'var(--border-light)',
                    color: hodStatusFilter === 'APPROVED' ? '#ffffff' : 'var(--text-secondary)',
                    padding: '0.1rem 0.45rem',
                    borderRadius: '10px',
                    fontSize: '0.72rem',
                    fontWeight: 800
                  }}>
                    {hodCounts.approved}
                  </span>
                </button>

                {/* 3. Rejected Pill */}
                <button
                  type="button"
                  onClick={() => {
                    setHodStatusFilter('REJECTED');
                    setSelectedHodRequests(new Set());
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.4rem',
                    padding: '0.4rem 0.85rem',
                    borderRadius: '7px',
                    border: 'none',
                    background: hodStatusFilter === 'REJECTED' ? '#fee2e2' : 'transparent',
                    color: hodStatusFilter === 'REJECTED' ? '#991b1b' : 'var(--text-secondary)',
                    fontWeight: 700,
                    fontSize: '0.82rem',
                    cursor: 'pointer',
                    transition: 'all 0.15s'
                  }}
                >
                  <XCircle size={14} />
                  <span>Rejected</span>
                  <span style={{
                    background: hodStatusFilter === 'REJECTED' ? '#dc2626' : 'var(--border-light)',
                    color: hodStatusFilter === 'REJECTED' ? '#ffffff' : 'var(--text-secondary)',
                    padding: '0.1rem 0.45rem',
                    borderRadius: '10px',
                    fontSize: '0.72rem',
                    fontWeight: 800
                  }}>
                    {hodCounts.rejected}
                  </span>
                </button>

                {/* 4. All Requests Pill */}
                <button
                  type="button"
                  onClick={() => {
                    setHodStatusFilter('ALL');
                    setSelectedHodRequests(new Set());
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.4rem',
                    padding: '0.4rem 0.85rem',
                    borderRadius: '7px',
                    border: 'none',
                    background: hodStatusFilter === 'ALL' ? 'var(--accent-color, #2563eb)' : 'transparent',
                    color: hodStatusFilter === 'ALL' ? '#ffffff' : 'var(--text-secondary)',
                    fontWeight: 700,
                    fontSize: '0.82rem',
                    cursor: 'pointer',
                    transition: 'all 0.15s'
                  }}
                >
                  <FileSpreadsheet size={14} />
                  <span>All Requests</span>
                  <span style={{
                    background: hodStatusFilter === 'ALL' ? 'rgba(255,255,255,0.3)' : 'var(--border-light)',
                    color: hodStatusFilter === 'ALL' ? '#ffffff' : 'var(--text-secondary)',
                    padding: '0.1rem 0.45rem',
                    borderRadius: '10px',
                    fontSize: '0.72rem',
                    fontWeight: 800
                  }}>
                    {hodCounts.all}
                  </span>
                </button>
              </div>
            </div>
          )}

            {/* 2. Leave Applications Filters */}
            {hodApprovalSubTab === 'leaves' && (
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.6rem', width: '100%', borderTop: '1px solid var(--border-light)', paddingTop: '0.85rem' }}>
                {/* Search Box (Sabse Aage — matching Team Attendance Report) */}
                <div style={{ position: 'relative' }}>
                  <Search size={15} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-secondary)' }} />
                  <input
                    type="text"
                    placeholder="Search employee, leave type, reason..."
                    value={hodLeaveSearch}
                    onChange={(e) => setHodLeaveSearch(e.target.value)}
                    style={{
                      padding: '0.45rem 0.75rem 0.45rem 2rem',
                      borderRadius: '8px',
                      border: '1px solid var(--border-light)',
                      background: 'var(--bg-primary)',
                      color: 'var(--text-primary)',
                      fontSize: '0.82rem',
                      outline: 'none',
                      width: '240px'
                    }}
                  />
                </div>

                <div style={{ display: 'flex', alignItems: 'center', background: 'var(--bg-primary)', padding: '0.25rem', borderRadius: '10px', border: '1px solid var(--border-light)', gap: '0.25rem', flexWrap: 'wrap' }}>
                  {/* 1. Pending Pill */}
                  <button
                    type="button"
                    onClick={() => setHodLeaveFilter('PENDING')}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.4rem',
                      padding: '0.4rem 0.85rem',
                      borderRadius: '7px',
                      border: 'none',
                      background: hodLeaveFilter === 'PENDING' ? '#fef3c7' : 'transparent',
                      color: hodLeaveFilter === 'PENDING' ? '#92400e' : 'var(--text-secondary)',
                      fontWeight: 700,
                      fontSize: '0.82rem',
                      cursor: 'pointer',
                      transition: 'all 0.15s'
                    }}
                  >
                    <Clock size={14} />
                    <span>Pending Leave Approval</span>
                    <span style={{
                      background: hodLeaveFilter === 'PENDING' ? '#f59e0b' : 'var(--border-light)',
                      color: hodLeaveFilter === 'PENDING' ? '#ffffff' : 'var(--text-secondary)',
                      padding: '0.1rem 0.45rem',
                      borderRadius: '10px',
                      fontSize: '0.72rem',
                      fontWeight: 800
                    }}>
                      {hodLeaveCounts.pending}
                    </span>
                  </button>

                  {/* 2. Approved Pill */}
                  <button
                    type="button"
                    onClick={() => setHodLeaveFilter('APPROVED')}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.4rem',
                      padding: '0.4rem 0.85rem',
                      borderRadius: '7px',
                      border: 'none',
                      background: hodLeaveFilter === 'APPROVED' ? '#dcfce7' : 'transparent',
                      color: hodLeaveFilter === 'APPROVED' ? '#166534' : 'var(--text-secondary)',
                      fontWeight: 700,
                      fontSize: '0.82rem',
                      cursor: 'pointer',
                      transition: 'all 0.15s'
                    }}
                  >
                    <CheckCircle2 size={14} />
                    <span>Approved Leaves</span>
                    <span style={{
                      background: hodLeaveFilter === 'APPROVED' ? '#16a34a' : 'var(--border-light)',
                      color: hodLeaveFilter === 'APPROVED' ? '#ffffff' : 'var(--text-secondary)',
                      padding: '0.1rem 0.45rem',
                      borderRadius: '10px',
                      fontSize: '0.72rem',
                      fontWeight: 800
                    }}>
                      {hodLeaveCounts.approved}
                    </span>
                  </button>

                  {/* 3. Rejected Pill */}
                  <button
                    type="button"
                    onClick={() => setHodLeaveFilter('REJECTED')}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.4rem',
                      padding: '0.4rem 0.85rem',
                      borderRadius: '7px',
                      border: 'none',
                      background: hodLeaveFilter === 'REJECTED' ? '#fee2e2' : 'transparent',
                      color: hodLeaveFilter === 'REJECTED' ? '#991b1b' : 'var(--text-secondary)',
                      fontWeight: 700,
                      fontSize: '0.82rem',
                      cursor: 'pointer',
                      transition: 'all 0.15s'
                    }}
                  >
                    <XCircle size={14} />
                    <span>Rejected</span>
                    <span style={{
                      background: hodLeaveFilter === 'REJECTED' ? '#dc2626' : 'var(--border-light)',
                      color: hodLeaveFilter === 'REJECTED' ? '#ffffff' : 'var(--text-secondary)',
                      padding: '0.1rem 0.45rem',
                      borderRadius: '10px',
                      fontSize: '0.72rem',
                      fontWeight: 800
                    }}>
                      {hodLeaveCounts.rejected}
                    </span>
                  </button>

                  {/* 4. All Leaves Pill */}
                  <button
                    type="button"
                    onClick={() => setHodLeaveFilter('ALL')}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.4rem',
                      padding: '0.4rem 0.85rem',
                      borderRadius: '7px',
                      border: 'none',
                      background: hodLeaveFilter === 'ALL' ? 'var(--accent-color, #2563eb)' : 'transparent',
                      color: hodLeaveFilter === 'ALL' ? '#ffffff' : 'var(--text-secondary)',
                      fontWeight: 700,
                      fontSize: '0.82rem',
                      cursor: 'pointer',
                      transition: 'all 0.15s'
                    }}
                  >
                    <FileSpreadsheet size={14} />
                    <span>All Applications</span>
                    <span style={{
                      background: hodLeaveFilter === 'ALL' ? 'rgba(255,255,255,0.3)' : 'var(--border-light)',
                      color: hodLeaveFilter === 'ALL' ? '#ffffff' : 'var(--text-secondary)',
                      padding: '0.1rem 0.45rem',
                      borderRadius: '10px',
                      fontSize: '0.72rem',
                      fontWeight: 800
                    }}>
                      {hodLeaveCounts.all}
                    </span>
                  </button>
                </div>

                {/* Grant CPL Credit CTA (Refresh is unified at top header) */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginLeft: 'auto', flexShrink: 0 }}>
                  <button
                    type="button"
                    onClick={() => setCplGrantModal({ show: true, email: '', empName: '', days: 1.0, reason: '', workDate: getTodayDateString(), validityDays: 60 })}
                    style={{
                      padding: '0.45rem 0.85rem',
                      borderRadius: '8px',
                      border: 'none',
                      background: '#4f46e5',
                      color: '#ffffff',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      fontSize: '0.82rem',
                      fontWeight: 700,
                      boxShadow: '0 2px 6px rgba(79, 70, 229, 0.25)'
                    }}
                  >
                    <Award size={14} /> ➕ Grant CPL Credit
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Conditional Sub-Tab Views */}
          {hodApprovalSubTab === 'regularization' && (
            <>
              {/* Bulk Action Toolbar */}
          {selectedHodRequests.size > 0 && (
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '0.75rem 1.25rem',
              marginBottom: '1rem',
              borderRadius: '12px',
              background: 'rgba(37, 99, 235, 0.08)',
              border: '1px solid #3b82f6',
              color: 'var(--text-primary)',
              flexWrap: 'wrap',
              gap: '0.75rem'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 600, fontSize: '0.88rem' }}>
                <CheckCircle2 size={18} color="#2563eb" />
                <span><strong>{selectedHodRequests.size}</strong> pending requests selected</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <button
                  type="button"
                  onClick={() => setBulkActionModal({ type: 'APPROVE', count: selectedHodRequests.size })}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    padding: '0.45rem 0.9rem',
                    borderRadius: '8px',
                    border: 'none',
                    background: '#16a34a',
                    color: '#ffffff',
                    fontSize: '0.82rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    boxShadow: '0 2px 6px rgba(22, 163, 74, 0.3)'
                  }}
                >
                  <Check size={15} /> Batch Approve ({selectedHodRequests.size})
                </button>
                <button
                  type="button"
                  onClick={() => setBulkActionModal({ type: 'REJECT', count: selectedHodRequests.size })}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    padding: '0.45rem 0.9rem',
                    borderRadius: '8px',
                    border: 'none',
                    background: '#dc2626',
                    color: '#ffffff',
                    fontSize: '0.82rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    boxShadow: '0 2px 6px rgba(220, 38, 38, 0.3)'
                  }}
                >
                  <X size={15} /> Batch Reject ({selectedHodRequests.size})
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedHodRequests(new Set())}
                  style={{
                    padding: '0.45rem 0.8rem',
                    borderRadius: '8px',
                    border: '1px solid var(--border-light)',
                    background: 'var(--bg-primary)',
                    color: 'var(--text-secondary)',
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    cursor: 'pointer'
                  }}
                >
                  Deselect All
                </button>
              </div>
            </div>
          )}

          {/* Pending Requests Cards / Table */}
          <div className="card" style={{ padding: '1.25rem', background: 'var(--bg-surface)', borderRadius: '16px', border: '1px solid var(--border-light)' }}>
            <div style={{ overflowX: 'auto', borderRadius: '10px', border: '1px solid var(--border-light)' }}>
              <MobileTableView id="Attendance/AttendanceModule-3" view={hodViewMode} hideToggle={true}><table style={{ width: '100%', minWidth: '100%', tableLayout: 'fixed', borderCollapse: 'separate', borderSpacing: 0, textAlign: 'left', fontSize: '0.84rem' }}>
                <thead>
                  <tr style={{ background: 'var(--bg-primary)', borderBottom: '1px solid var(--border-light)', color: 'var(--text-secondary)' }}>
                    <th style={{ padding: '0.75rem 0.6rem', width: '40px', textAlign: 'center' }}>
                      <input
                        type="checkbox"
                        checked={
                          filteredHodRequests.filter(r => r.status === 'PENDING').length > 0 &&
                          filteredHodRequests.filter(r => r.status === 'PENDING').every(r => selectedHodRequests.has(r.id))
                        }
                        onChange={toggleSelectAllPendingRequests}
                        title="Select / Deselect all pending requests"
                        style={{ cursor: 'pointer', width: '15px', height: '15px', accentColor: '#2563eb' }}
                      />
                    </th>
                    <th style={{ width: '11%', padding: '0.75rem 1rem', fontWeight: 600 }}>Applied On (IST)</th>
                    <th style={{ width: '18%', padding: '0.75rem 1rem', fontWeight: 600 }}>Employee</th>
                    <th style={{ width: '10%', padding: '0.75rem 1rem', fontWeight: 600 }}>Date of Missing Punch</th>
                    <th style={{ width: '10%', padding: '0.75rem 1rem', fontWeight: 600 }}>Missing Type</th>
                    <th style={{ width: '13%', padding: '0.75rem 1rem', fontWeight: 600 }}>Proposed In / Out Times</th>
                    <th style={{ width: '16%', padding: '0.75rem 1rem', fontWeight: 600 }}>Reason & Explanation</th>
                    <th style={{ width: '10%', padding: '0.75rem 1rem', fontWeight: 600 }}>Status</th>
                    <th style={{ width: '12%', padding: '0.75rem 1rem', fontWeight: 600, textAlign: 'right' }}>HOD Action / Decision</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredHodRequests.length === 0 ? (
                    <tr>
                      <td colSpan={9} style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
                        No regularization requests found in <strong>{hodStatusFilter === 'ALL' ? 'All Requests' : hodStatusFilter}</strong>.
                      </td>
                    </tr>
                  ) : (
                    filteredHodRequests.map((r, idx) => {
                      const reqInFormatted = r.requested_in_time ? formatTimeIST(r.requested_in_time) : '—';
                      const reqOutFormatted = r.requested_out_time ? formatTimeIST(r.requested_out_time) : '—';

                      return (
                        <tr key={r.id || idx} style={{ borderBottom: '1px solid var(--border-light)', backgroundColor: selectedHodRequests.has(r.id) ? 'rgba(37, 99, 235, 0.05)' : (idx % 2 === 0 ? 'transparent' : 'var(--table-alt-row, rgba(0,0,0,0.01))') }}>
                          <td style={{ padding: '0.75rem 0.6rem', textAlign: 'center' }}>
                            {r.status === 'PENDING' ? (
                              <input
                                type="checkbox"
                                checked={selectedHodRequests.has(r.id)}
                                onChange={() => toggleSelectHodRequest(r.id)}
                                style={{ cursor: 'pointer', width: '15px', height: '15px', accentColor: '#2563eb' }}
                              />
                            ) : (
                              <span style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>—</span>
                            )}
                          </td>
                          <td style={{ padding: '0.75rem 1rem', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                            <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{formatDateIST(r.created_at)}</div>
                            <div style={{ fontSize: '0.72rem' }}>{formatTimeIST(r.created_at)} IST</div>
                          </td>
                          <td style={{ padding: '0.75rem 1rem' }}>
                            <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{r.emp_name}</div>
                            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{r.email} • {r.department || 'General'}</div>
                          </td>
                          <td style={{ padding: '0.75rem 1rem', fontWeight: 600 }}>
                            {r.attendance_date}
                          </td>
                          <td style={{ padding: '0.75rem 1rem' }}>
                            <span style={{ fontSize: '0.75rem', padding: '0.15rem 0.5rem', borderRadius: '4px', background: 'var(--bg-primary)', border: '1px solid var(--border-light)', fontWeight: 600 }}>
                              {r.request_type === 'MISSED_IN' ? 'Missed In Time' : (r.request_type === 'MISSED_OUT' ? 'Missed Out Time' : 'Missed Both')}
                            </span>
                          </td>
                          <td style={{ padding: '0.75rem 1rem' }}>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem', fontSize: '0.8rem' }}>
                              {r.request_type !== 'MISSED_OUT' && (
                                <div><strong style={{ color: '#16a34a' }}>In:</strong> {reqInFormatted}</div>
                              )}
                              {r.request_type !== 'MISSED_IN' && (
                                <div><strong style={{ color: '#dc2626' }}>Out:</strong> {reqOutFormatted}</div>
                              )}
                            </div>
                          </td>
                          <td style={{ padding: '0.75rem 1rem', maxWidth: '240px' }}>
                            <div style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: '0.8rem' }}>{r.reason_type}</div>
                            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.15rem', lineHeight: 1.3 }}>
                              "{r.reason_details}"
                            </div>
                          </td>
                          <td style={{ padding: '0.75rem 1rem' }}>
                            {r.status === 'PENDING' && (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', padding: '0.25rem 0.65rem', borderRadius: '12px', fontSize: '0.75rem', fontWeight: 700, background: '#fef3c7', color: '#92400e' }}>
                                <Clock size={12} /> Pending Review
                              </span>
                            )}
                            {r.status === 'APPROVED' && (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', padding: '0.25rem 0.65rem', borderRadius: '12px', fontSize: '0.75rem', fontWeight: 700, background: '#dcfce7', color: '#166534' }}>
                                <CheckCircle2 size={12} /> Approved
                              </span>
                            )}
                            {r.status === 'REJECTED' && (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', padding: '0.25rem 0.65rem', borderRadius: '12px', fontSize: '0.75rem', fontWeight: 700, background: '#fee2e2', color: '#991b1b' }}>
                                <XCircle size={12} /> Rejected
                              </span>
                            )}
                          </td>
                          <td style={{ padding: '0.75rem 1rem', textAlign: 'right' }}>
                            {r.status === 'PENDING' ? (
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '0.4rem' }}>
                                <button
                                  type="button"
                                  disabled={processingAction}
                                  onClick={() => handleSingleApprove(r)}
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '0.25rem',
                                    padding: '0.35rem 0.75rem',
                                    borderRadius: '6px',
                                    border: 'none',
                                    background: '#16a34a',
                                    color: '#ffffff',
                                    fontSize: '0.78rem',
                                    fontWeight: 700,
                                    cursor: processingAction ? 'not-allowed' : 'pointer',
                                    boxShadow: '0 2px 6px rgba(22, 163, 74, 0.25)'
                                  }}
                                  title="Instant 1-Click Approve & Update Attendance"
                                >
                                  <Check size={14} /> Approve
                                </button>
                                <button
                                  type="button"
                                  disabled={processingAction}
                                  onClick={() => setActionModal({ type: 'REJECT', request: r })}
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '0.25rem',
                                    padding: '0.35rem 0.75rem',
                                    borderRadius: '6px',
                                    border: '1px solid #fecaca',
                                    background: '#fef2f2',
                                    color: '#dc2626',
                                    fontSize: '0.78rem',
                                    fontWeight: 700,
                                    cursor: processingAction ? 'not-allowed' : 'pointer'
                                  }}
                                  title="Reject request with reason"
                                >
                                  <X size={14} /> Reject
                                </button>
                              </div>
                            ) : r.status === 'APPROVED' ? (
                              <div style={{ textAlign: 'right' }}>
                                <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#166534' }}>
                                  ✓ Approved by {r.action_by_name || 'HOD'}
                                </div>
                                <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                                  {formatDateIST(r.action_at || r.updated_at, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })}
                                </div>
                                {r.action_remarks && (
                                  <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', fontStyle: 'italic' }}>
                                    "{r.action_remarks}"
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div style={{ textAlign: 'right' }}>
                                <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#991b1b' }}>
                                  ✕ Rejected by {r.action_by_name || 'HOD'}
                                </div>
                                <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                                  {formatDateIST(r.action_at || r.updated_at, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })}
                                </div>
                                {r.action_remarks && (
                                  <div style={{ fontSize: '0.72rem', color: '#dc2626', fontWeight: 600 }}>
                                    Reason: "{r.action_remarks}"
                                  </div>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table></MobileTableView>
            </div>
          </div>
        </>
      )}

      {/* 2. Leave Applications Sub-Tab Content */}
      {hodApprovalSubTab === 'leaves' && (
        <LeaveApplicationsTable teamView records={filteredHodLeaveRequests} loading={loadingHodLeaves}
          error={hodLeavesError} onRefresh={() => fetchHodLeaves(false, true)} scope={leaveHistoryScope}
          filterKey={`${hodLeaveFilter}_${hodLeaveSearch}`} processing={processingLeaveAction}
          onDecision={(type, request) => setLeaveActionModal({ type, request, remarks: '' })} hideRefresh={true}
          viewMode={hodLeaveViewMode} onViewModeChange={setHodLeaveViewMode} hideViewToggle={true} />
      )}

        </div>
      )}

      {/* ========================================================================================= */}
      {/* TAB 4: TEAM MASTER ATTENDANCE REPORT (FOR HOD / ADMIN) */}
      {/* ========================================================================================= */}
      {activeTab === 'team_report' && visibleTabs.some(t => t.id === 'team_report') && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          
          {/* Master Filter & View Selector Bar */}
          <div className="card" style={{
            padding: '1.25rem',
            background: 'var(--bg-surface)',
            borderRadius: '16px',
            border: '1px solid var(--border-light)',
            display: 'flex',
            flexDirection: 'column',
            gap: '1rem'
          }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '1rem' }}>
              <div style={{ flex: '1 1 320px', minWidth: 0 }}>
                <h2 style={{ fontSize: '1.2rem', fontWeight: 700, margin: 0 }}>
                  {teamReportView === 'DAILY' 
                    ? 'Team Daily Attendance Report' 
                    : (teamReportView === 'MONTHLY_MATRIX'
                      ? 'All-Employee Monthly Attendance Matrix'
                      : (teamReportView === 'MONTHLY_TIMESHEET'
                        ? 'All-Employee Monthly Timesheet (In/Out & Hours)'
                        : 'All-Employee Leave Balances & Ledger Report'))}
                </h2>
                <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: '0.2rem 0 0 0' }}>
                  {teamReportView === 'DAILY' 
                    ? 'Live daily punch log and present/absent summary for all team members' 
                    : (teamReportView === 'MONTHLY_MATRIX'
                      ? 'Complete 1st to 31st master monthly attendance sheet with payable days & payroll calculations'
                      : (teamReportView === 'MONTHLY_TIMESHEET'
                        ? 'Detailed monthly punch in/out timestamps, daily working duration, and attendance status log'
                        : 'Annual leave quotas, availed days, locked/unlocked EL, CPL credits, and complete transaction history'))}
                </p>
              </div>

              {/* View Toggle Buttons */}
              <div style={{
                display: 'inline-flex',
                flexShrink: 0,
                marginLeft: 'auto',
                background: 'var(--bg-primary)',
                padding: '0.25rem',
                borderRadius: '10px',
                border: '1px solid var(--border-light)'
              }}>
                <button
                  type="button"
                  onClick={() => syncTeamReportViewURL('DAILY')}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    padding: '0.45rem 0.9rem',
                    borderRadius: '8px',
                    border: 'none',
                    background: teamReportView === 'DAILY' ? 'var(--accent-color)' : 'transparent',
                    color: teamReportView === 'DAILY' ? '#ffffff' : 'var(--text-secondary)',
                    fontWeight: 600,
                    fontSize: '0.8rem',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease'
                  }}
                >
                  <Clock size={14} /> Daily Punch Log
                </button>
                <button
                  type="button"
                  onClick={() => {
                    syncTeamReportViewURL('MONTHLY_MATRIX');
                    if (teamStartDate) {
                      const [y, m] = teamStartDate.split('-').map(Number);
                      if (y && m) {
                        setMatrixYear(y);
                        setMatrixMonth(m);
                      }
                    }
                    fetchTeamMonthlyMatrix();
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    padding: '0.45rem 0.9rem',
                    borderRadius: '8px',
                    border: 'none',
                    background: teamReportView === 'MONTHLY_MATRIX' ? 'var(--accent-color)' : 'transparent',
                    color: teamReportView === 'MONTHLY_MATRIX' ? '#ffffff' : 'var(--text-secondary)',
                    fontWeight: 600,
                    fontSize: '0.8rem',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease'
                  }}
                >
                  <Calendar size={14} /> Monthly Master Matrix (1-31st)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    syncTeamReportViewURL('MONTHLY_TIMESHEET');
                    if (teamStartDate) {
                      const [y, m] = teamStartDate.split('-').map(Number);
                      if (y && m) {
                        setMatrixYear(y);
                        setMatrixMonth(m);
                      }
                    }
                    fetchTeamMonthlyMatrix();
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    padding: '0.45rem 0.9rem',
                    borderRadius: '8px',
                    border: 'none',
                    background: teamReportView === 'MONTHLY_TIMESHEET' ? 'var(--accent-color)' : 'transparent',
                    color: teamReportView === 'MONTHLY_TIMESHEET' ? '#ffffff' : 'var(--text-secondary)',
                    fontWeight: 600,
                    fontSize: '0.8rem',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease'
                  }}
                >
                  <Clock size={14} /> Monthly Timesheet
                </button>
                <button
                  type="button"
                  onClick={() => {
                    syncTeamReportViewURL('LEAVE_LEDGER');
                    fetchTeamLeaveReport();
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    padding: '0.45rem 0.9rem',
                    borderRadius: '8px',
                    border: 'none',
                    background: teamReportView === 'LEAVE_LEDGER' ? 'var(--accent-color)' : 'transparent',
                    color: teamReportView === 'LEAVE_LEDGER' ? '#ffffff' : 'var(--text-secondary)',
                    fontWeight: 600,
                    fontSize: '0.8rem',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease'
                  }}
                >
                  <Award size={14} /> 🌴 Leave Ledger & Reports
                </button>
              </div>
            </div>

            {/* Filter Controls (Daily / Matrix / Timesheet only — Refresh & Layout Toggle are unified at top header) */}
            {teamReportView !== 'LEAVE_LEDGER' && (
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.6rem', borderTop: '1px solid var(--border-light)', paddingTop: '0.85rem' }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.45rem', flex: '1 1 auto', minWidth: 0 }}>
                <div style={{ position: 'relative' }}>
                  <Search size={14} style={{ position: 'absolute', left: '9px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-secondary)' }} />
                  <input
                    type="text"
                    placeholder="Search Emp ID, name..."
                    value={teamSearchQuery}
                    onChange={(e) => setTeamSearchQuery(e.target.value)}
                    style={{
                      padding: '0.42rem 0.65rem 0.42rem 1.85rem',
                      borderRadius: '8px',
                      border: '1px solid var(--border-light)',
                      background: 'var(--bg-primary)',
                      color: 'var(--text-primary)',
                      fontSize: '0.8rem',
                      outline: 'none',
                      width: '165px'
                    }}
                  />
                </div>

                {teamReportView === 'DAILY' ? (
                  /* Quick Date Presets DateRangePicker */
                  <DateRangePicker
                    preset={teamDatePreset}
                    startDate={teamStartDate}
                    endDate={teamEndDate}
                    allowAllTime={true}
                    title="Select Attendance Date Range"
                    onChange={({ preset, startDate, endDate }) => {
                      setTeamDatePreset(preset);
                      setTeamStartDate(startDate);
                      setTeamEndDate(endDate);
                    }}
                  />
                ) : (
                  /* Month & Year pickers for Monthly Matrix View */
                  <>
                    <select
                      value={matrixMonth}
                      onChange={(e) => setMatrixMonth(parseInt(e.target.value, 10))}
                      style={{
                        padding: '0.45rem 0.75rem',
                        borderRadius: '8px',
                        border: '1px solid var(--border-light)',
                        background: 'var(--bg-primary)',
                        color: 'var(--text-primary)',
                        fontSize: '0.82rem',
                        outline: 'none'
                      }}
                    >
                      {[
                        { num: 1, name: 'January' },
                        { num: 2, name: 'February' },
                        { num: 3, name: 'March' },
                        { num: 4, name: 'April' },
                        { num: 5, name: 'May' },
                        { num: 6, name: 'June' },
                        { num: 7, name: 'July' },
                        { num: 8, name: 'August' },
                        { num: 9, name: 'September' },
                        { num: 10, name: 'October' },
                        { num: 11, name: 'November' },
                        { num: 12, name: 'December' }
                      ].map(m => (
                        <option key={m.num} value={m.num}>{m.name}</option>
                      ))}
                    </select>

                    <select
                      value={matrixYear}
                      onChange={(e) => setMatrixYear(parseInt(e.target.value, 10))}
                      style={{
                        padding: '0.45rem 0.75rem',
                        borderRadius: '8px',
                        border: '1px solid var(--border-light)',
                        background: 'var(--bg-primary)',
                        color: 'var(--text-primary)',
                        fontSize: '0.82rem',
                        outline: 'none'
                      }}
                    >
                      {[2024, 2025, 2026, 2027].map(y => (
                        <option key={y} value={y}>{y}</option>
                      ))}
                    </select>

                    {/* Calculation Period Selector: 1-15, Full Month, 16-End, 1-Today, Custom */}
                    <select
                      value={matrixPeriodType}
                      onChange={(e) => setMatrixPeriodType(e.target.value)}
                      style={{
                        padding: '0.45rem 0.75rem',
                        borderRadius: '8px',
                        border: '1px solid ' + (matrixPeriodType !== 'FULL_MONTH' ? 'var(--accent-color, #2563eb)' : 'var(--border-light)'),
                        background: matrixPeriodType !== 'FULL_MONTH' ? 'rgba(37, 99, 235, 0.08)' : 'var(--bg-primary)',
                        color: matrixPeriodType !== 'FULL_MONTH' ? 'var(--accent-color, #2563eb)' : 'var(--text-primary)',
                        fontSize: '0.82rem',
                        fontWeight: matrixPeriodType !== 'FULL_MONTH' ? 700 : 500,
                        outline: 'none',
                        cursor: 'pointer'
                      }}
                      title="Attendance Calculation Period: 1 to 15th, Full Month, 16th to End, or Custom Day Range"
                    >
                      <option value="FULL_MONTH">📅 Full Month (1st - {new Date(matrixYear, matrixMonth, 0).getDate()}th)</option>
                      <option value="FIRST_HALF">📅 1st to 15th (1-15 Cycle)</option>
                      <option value="SECOND_HALF">📅 16th to End (16 - {new Date(matrixYear, matrixMonth, 0).getDate()}th)</option>
                      <option value="TILL_TODAY">📅 1st to Today (1 - {new Date().getDate()}th)</option>
                      <option value="CUSTOM_DAYS">⚙️ Custom Days (Range)</option>
                    </select>

                    {matrixPeriodType === 'CUSTOM_DAYS' && (
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', background: 'var(--bg-primary)', padding: '0.2rem 0.5rem', borderRadius: '8px', border: '1px solid var(--border-light)', fontSize: '0.78rem' }}>
                        <span style={{ color: 'var(--text-secondary)' }}>Day</span>
                        <input
                          type="number"
                          min="1"
                          max={new Date(matrixYear, matrixMonth, 0).getDate()}
                          value={matrixCustomStartDay}
                          onChange={(e) => setMatrixCustomStartDay(Math.max(1, parseInt(e.target.value, 10) || 1))}
                          style={{ width: '40px', padding: '0.2rem', borderRadius: '4px', border: '1px solid var(--border-light)', background: 'var(--bg-surface)', color: 'var(--text-primary)', textAlign: 'center', fontSize: '0.78rem' }}
                        />
                        <span style={{ color: 'var(--text-secondary)' }}>to</span>
                        <input
                          type="number"
                          min="1"
                          max={new Date(matrixYear, matrixMonth, 0).getDate()}
                          value={matrixCustomEndDay}
                          onChange={(e) => setMatrixCustomEndDay(Math.min(new Date(matrixYear, matrixMonth, 0).getDate(), parseInt(e.target.value, 10) || 15))}
                          style={{ width: '40px', padding: '0.2rem', borderRadius: '4px', border: '1px solid var(--border-light)', background: 'var(--bg-surface)', color: 'var(--text-primary)', textAlign: 'center', fontSize: '0.78rem' }}
                        />
                      </div>
                    )}

                    {/* Leave Adjustment in Salary Toggle Button */}
                    <button
                      type="button"
                      onClick={() => setAdjustLeavesInReport(!adjustLeavesInReport)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.35rem',
                        padding: '0.4rem 0.65rem',
                        borderRadius: '8px',
                        border: '1px solid ' + (adjustLeavesInReport ? '#86efac' : 'var(--border-light)'),
                        background: adjustLeavesInReport ? '#f0fdf4' : 'var(--bg-primary)',
                        color: adjustLeavesInReport ? '#166534' : 'var(--text-secondary)',
                        fontSize: '0.76rem',
                        fontWeight: 700,
                        whiteSpace: 'nowrap',
                        cursor: 'pointer'
                      }}
                      title="Toggle whether approved employee leaves count as Paid working days in Salary"
                    >
                      <Calendar size={13} />
                      <span>Leaves: <strong>{adjustLeavesInReport ? '🟢 Paid Adjusted' : '⚪ Raw'}</strong></span>
                    </button>
                  </>
                )}

                {/* Department Filter */}
                <select
                  value={teamMasterDepartment}
                  onChange={(e) => setTeamMasterDepartment(e.target.value)}
                  style={{
                    padding: '0.45rem 0.75rem',
                    borderRadius: '8px',
                    border: '1px solid var(--border-light)',
                    background: 'var(--bg-primary)',
                    color: 'var(--text-primary)',
                    fontSize: '0.82rem',
                    outline: 'none'
                  }}
                >
                  {availableDepartments.map(dept => (
                    <option key={dept} value={dept}>
                      {dept === 'All' ? 'All Departments' : dept}
                    </option>
                  ))}
                </select>

                {/* 1st Filter: Attendance Punch Status */}
                {teamReportView !== 'LEAVE_LEDGER' && (
                  <select
                    value={attendanceFilterMode}
                    onChange={(e) => setAttendanceFilterMode(e.target.value)}
                    style={{
                      padding: '0.45rem 0.75rem',
                      borderRadius: '8px',
                      border: '1px solid ' + (attendanceFilterMode === 'ACTIVE_PUNCH_ONLY' ? '#86efac' : (attendanceFilterMode === 'NO_PUNCH_ONLY' ? '#fca5a5' : 'var(--border-light)')),
                      background: attendanceFilterMode === 'ACTIVE_PUNCH_ONLY' ? '#f0fdf4' : (attendanceFilterMode === 'NO_PUNCH_ONLY' ? '#fef2f2' : 'var(--bg-primary)'),
                      color: attendanceFilterMode === 'ACTIVE_PUNCH_ONLY' ? '#166534' : (attendanceFilterMode === 'NO_PUNCH_ONLY' ? '#991b1b' : 'var(--text-primary)'),
                      fontSize: '0.82rem',
                      fontWeight: attendanceFilterMode !== 'ALL' ? 700 : 500,
                      outline: 'none',
                      cursor: 'pointer'
                    }}
                    title="1st Filter: Attendance Status (All Employees, Only Punched, or Zero Punch)"
                  >
                    <option value="ALL">
                      📊 Attendance: All Status ({(teamReportView === 'MONTHLY_MATRIX' || teamReportView === 'MONTHLY_TIMESHEET') ? (monthlyMatrixData?.rows?.length || 0) : (teamMasterData?.records?.length || 0)})
                    </option>
                    <option value="ACTIVE_PUNCH_ONLY">
                      🟢 Attendance Lagane Wale ({(teamReportView === 'MONTHLY_MATRIX' || teamReportView === 'MONTHLY_TIMESHEET') ? matrixPunchCounts.active : dailyPunchCounts.active})
                    </option>
                    <option value="NO_PUNCH_ONLY">
                      ⚪ Bina Attendance Wale ({(teamReportView === 'MONTHLY_MATRIX' || teamReportView === 'MONTHLY_TIMESHEET') ? matrixPunchCounts.inactive : dailyPunchCounts.inactive})
                    </option>
                  </select>
                )}

                {/* 2nd Filter: Employee Search & Selection */}
                {teamReportView === 'MONTHLY_TIMESHEET' && (
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                    <select
                      value={timesheetEmployeeFilter}
                      onChange={(e) => {
                        setTimesheetEmployeeFilter(e.target.value);
                        setTimesheetPage(1);
                      }}
                      style={{
                        padding: '0.45rem 0.75rem',
                        borderRadius: '8px',
                        border: '1px solid ' + (timesheetEmployeeFilter !== 'ALL' ? 'var(--accent-color, #2563eb)' : 'var(--border-light)'),
                        background: timesheetEmployeeFilter !== 'ALL' ? 'rgba(37, 99, 235, 0.08)' : 'var(--bg-primary)',
                        color: timesheetEmployeeFilter !== 'ALL' ? 'var(--accent-color, #2563eb)' : 'var(--text-primary)',
                        fontSize: '0.82rem',
                        fontWeight: timesheetEmployeeFilter !== 'ALL' ? 700 : 500,
                        outline: 'none',
                        cursor: 'pointer',
                        maxWidth: '220px'
                      }}
                      title="2nd Filter: Specific Employee Selection (Choose staff to focus timesheet)"
                    >
                      <option value="ALL">👤 Employee: All Staff ({filteredMatrixRows.length})</option>
                      {filteredMatrixRows.map(emp => (
                        <option key={emp.email || emp.emp_id} value={emp.email || emp.emp_id}>
                          {emp.emp_id ? `${emp.emp_id} - ${emp.emp_name}` : emp.emp_name}
                        </option>
                      ))}
                    </select>
                    {timesheetEmployeeFilter !== 'ALL' && (
                      <button
                        type="button"
                        onClick={() => {
                          setTimesheetEmployeeFilter('ALL');
                          setTimesheetPage(1);
                        }}
                        style={{
                          padding: '0.35rem 0.55rem',
                          borderRadius: '6px',
                          border: '1px solid var(--border-light)',
                          background: 'var(--bg-surface)',
                          color: 'var(--text-secondary)',
                          fontSize: '0.72rem',
                          fontWeight: 600,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.2rem'
                        }}
                        title="Clear employee filter"
                      >
                        ✕ Clear
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Action Buttons: Always anchored cleanly on the right (Refresh & Layout Toggle are unified at top header) */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginLeft: 'auto', flexShrink: 0, justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  onClick={
                    teamReportView === 'DAILY' 
                      ? handleExportCSV 
                      : (teamReportView === 'MONTHLY_TIMESHEET' 
                        ? handleExportMonthlyTimesheetCSV 
                        : handleExportMonthlyMatrixCSV)
                  }
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    padding: '0.45rem 0.85rem',
                    borderRadius: '8px',
                    border: 'none',
                    background: '#16a34a',
                    color: '#ffffff',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    cursor: 'pointer'
                  }}
                >
                  <Download size={14} /> {
                    teamReportView === 'DAILY' 
                      ? (teamStartDate !== teamEndDate ? 'Export Range CSV' : 'Export Daily CSV') 
                      : (teamReportView === 'MONTHLY_TIMESHEET' 
                        ? 'Export Timesheet CSV' 
                        : 'Export Monthly Excel / CSV')
                  }
                </button>

                {(isAdmin || isHodOrManager) && (
                  <button
                    type="button"
                    onClick={() => handleOpenDirectCorrectionModal(null)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      padding: '0.45rem 0.85rem',
                      borderRadius: '8px',
                      border: '1px solid var(--accent-color, #2563eb)',
                      background: 'rgba(37, 99, 235, 0.08)',
                      color: 'var(--accent-color, #2563eb)',
                      fontSize: '0.82rem',
                      fontWeight: 600,
                      cursor: 'pointer'
                    }}
                    title="Add Manual Attendance / Direct Correction for Any Employee"
                  >
                    <Plus size={14} /> Add Manual Attendance
                  </button>
                )}
              </div>
              </div>
            )}
          </div>

          {/* ========================================================================= */}
          {/* VIEW 1: DAILY / RANGE VIEW */}
          {/* ========================================================================= */}
          {teamReportView === 'DAILY' && (
            <>
              {/* Summary KPIs */}
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
                gap: '0.75rem'
              }}>
                <div style={{ padding: '0.85rem', borderRadius: '12px', background: 'var(--bg-surface)', border: '1px solid var(--border-light)', textAlign: 'center' }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', fontWeight: 600 }}>
                    {teamStartDate !== teamEndDate ? 'TOTAL RECORDS' : 'TOTAL EMPLOYEES'}
                  </span>
                  <span style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                    {teamStartDate !== teamEndDate ? teamFilteredSummary.totalRecords : teamFilteredSummary.totalEmployees}
                  </span>
                </div>
                <div style={{ padding: '0.85rem', borderRadius: '12px', background: 'var(--bg-surface)', border: '1px solid var(--border-light)', textAlign: 'center' }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', fontWeight: 600 }}>PRESENT</span>
                  <span style={{ fontSize: '1.35rem', fontWeight: 800, color: '#16a34a' }}>{teamFilteredSummary.totalPresent}</span>
                </div>
                <div style={{ padding: '0.85rem', borderRadius: '12px', background: 'var(--bg-surface)', border: '1px solid var(--border-light)', textAlign: 'center' }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', fontWeight: 600 }}>LATE IN</span>
                  <span style={{ fontSize: '1.35rem', fontWeight: 800, color: '#d97706' }}>{teamFilteredSummary.totalLate}</span>
                </div>
                <div style={{ padding: '0.85rem', borderRadius: '12px', background: 'var(--bg-surface)', border: '1px solid var(--border-light)', textAlign: 'center' }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', fontWeight: 600 }}>HALF DAY</span>
                  <span style={{ fontSize: '1.35rem', fontWeight: 800, color: '#ea580c' }}>{teamFilteredSummary.totalHalfDay}</span>
                </div>
                <div style={{ padding: '0.85rem', borderRadius: '12px', background: 'var(--bg-surface)', border: '1px solid var(--border-light)', textAlign: 'center' }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', fontWeight: 600 }}>ABSENT</span>
                  <span style={{ fontSize: '1.35rem', fontWeight: 800, color: '#ef4444' }}>{teamFilteredSummary.totalAbsent}</span>
                </div>
                <div style={{ padding: '0.85rem', borderRadius: '12px', background: 'var(--bg-surface)', border: '1px solid var(--border-light)', textAlign: 'center' }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', fontWeight: 600 }}>WEEK OFF</span>
                  <span style={{ fontSize: '1.35rem', fontWeight: 800, color: '#9333ea' }}>{teamFilteredSummary.totalWeekOff}</span>
                </div>
                <div style={{ padding: '0.85rem', borderRadius: '12px', background: 'var(--bg-surface)', border: '1px solid var(--border-light)', textAlign: 'center' }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', fontWeight: 600 }}>REGULARIZED</span>
                  <span style={{ fontSize: '1.35rem', fontWeight: 800, color: '#4f46e5' }}>{teamFilteredSummary.totalRegularized}</span>
                </div>
                <div style={{ padding: '0.85rem', borderRadius: '12px', background: 'var(--bg-surface)', border: '1px solid var(--border-light)', textAlign: 'center' }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', fontWeight: 600 }}>LWP</span>
                  <span style={{ fontSize: '1.35rem', fontWeight: 800, color: '#ca8a04' }}>{teamFilteredSummary.totalLwp || 0}</span>
                </div>
                <div style={{ padding: '0.85rem', borderRadius: '12px', background: 'var(--bg-surface)', border: '1px solid var(--border-light)', textAlign: 'center' }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', fontWeight: 600 }}>CPL</span>
                  <span style={{ fontSize: '1.35rem', fontWeight: 800, color: '#0d9488' }}>{teamFilteredSummary.totalCpl || 0}</span>
                </div>
              </div>

              {/* Master Team Attendance Table */}
              <div className="card" style={{ padding: '1.25rem', background: 'var(--bg-surface)', borderRadius: '16px', border: '1px solid var(--border-light)' }}>
                <div style={{ overflowX: 'auto', borderRadius: '10px', border: '1px solid var(--border-light)' }}>
                  <MobileTableView id="Attendance/AttendanceModule-4" view={teamViewMode} hideToggle={true}><table style={{ width: '100%', minWidth: `${getTeamTotalWidth()}px`, tableLayout: 'fixed', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.84rem' }}>
                    <thead>
                      <tr style={{ background: 'var(--bg-primary)', borderBottom: '1px solid var(--border-light)', color: 'var(--text-secondary)' }}>
                        <th style={{ width: `${teamColWidths.emp_code}px`, padding: '0.65rem 0.75rem', fontWeight: 600, position: 'relative', boxSizing: 'border-box', verticalAlign: 'middle' }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingRight: '8px' }}>
                            <span style={{ whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25, fontSize: '0.78rem' }}>Emp ID</span>
                          </div>
                          <ColumnResizer colKey="emp_code" isResizing={teamResizingCol === 'emp_code'} onResizeStart={handleTeamResizeStart} onReset={resetTeamColWidth} />
                        </th>
                        <th style={{ width: `${teamColWidths.emp_name}px`, padding: '0.65rem 0.75rem', fontWeight: 600, position: 'relative', boxSizing: 'border-box', verticalAlign: 'middle' }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingRight: '8px' }}>
                            <span style={{ whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25, fontSize: '0.78rem' }}>Employee Name</span>
                          </div>
                          <ColumnResizer colKey="emp_name" isResizing={teamResizingCol === 'emp_name'} onResizeStart={handleTeamResizeStart} onReset={resetTeamColWidth} />
                        </th>
                        {teamStartDate !== teamEndDate && (
                          <th style={{ width: `${teamColWidths.date}px`, padding: '0.65rem 0.75rem', fontWeight: 600, position: 'relative', boxSizing: 'border-box', verticalAlign: 'middle' }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingRight: '8px' }}>
                              <span style={{ whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25, fontSize: '0.78rem' }}>Date</span>
                            </div>
                            <ColumnResizer colKey="date" isResizing={teamResizingCol === 'date'} onResizeStart={handleTeamResizeStart} onReset={resetTeamColWidth} />
                          </th>
                        )}
                        <th style={{ width: `${teamColWidths.email}px`, padding: '0.65rem 0.75rem', fontWeight: 600, position: 'relative', boxSizing: 'border-box', verticalAlign: 'middle' }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingRight: '8px' }}>
                            <span style={{ whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25, fontSize: '0.78rem' }}>Email</span>
                          </div>
                          <ColumnResizer colKey="email" isResizing={teamResizingCol === 'email'} onResizeStart={handleTeamResizeStart} onReset={resetTeamColWidth} />
                        </th>
                        <th style={{ width: `${teamColWidths.department}px`, padding: '0.65rem 0.75rem', fontWeight: 600, position: 'relative', boxSizing: 'border-box', verticalAlign: 'middle' }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingRight: '8px' }}>
                            <span style={{ whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25, fontSize: '0.78rem' }}>Department</span>
                          </div>
                          <ColumnResizer colKey="department" isResizing={teamResizingCol === 'department'} onResizeStart={handleTeamResizeStart} onReset={resetTeamColWidth} />
                        </th>
                        <th style={{ width: `${teamColWidths.in_time}px`, padding: '0.65rem 0.75rem', fontWeight: 600, position: 'relative', boxSizing: 'border-box', verticalAlign: 'middle' }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingRight: '8px' }}>
                            <span style={{ whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25, fontSize: '0.78rem' }}>Punch In</span>
                          </div>
                          <ColumnResizer colKey="in_time" isResizing={teamResizingCol === 'in_time'} onResizeStart={handleTeamResizeStart} onReset={resetTeamColWidth} />
                        </th>
                        <th style={{ width: `${teamColWidths.out_time}px`, padding: '0.65rem 0.75rem', fontWeight: 600, position: 'relative', boxSizing: 'border-box', verticalAlign: 'middle' }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingRight: '8px' }}>
                            <span style={{ whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25, fontSize: '0.78rem' }}>Punch Out</span>
                          </div>
                          <ColumnResizer colKey="out_time" isResizing={teamResizingCol === 'out_time'} onResizeStart={handleTeamResizeStart} onReset={resetTeamColWidth} />
                        </th>
                        <th style={{ width: `${teamColWidths.duration}px`, padding: '0.65rem 0.75rem', fontWeight: 600, position: 'relative', boxSizing: 'border-box', verticalAlign: 'middle' }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingRight: '8px' }}>
                            <span style={{ whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25, fontSize: '0.78rem' }}>Duration</span>
                          </div>
                          <ColumnResizer colKey="duration" isResizing={teamResizingCol === 'duration'} onResizeStart={handleTeamResizeStart} onReset={resetTeamColWidth} />
                        </th>
                        <th style={{ width: `${teamColWidths.status}px`, padding: '0.65rem 0.75rem', fontWeight: 600, position: 'relative', boxSizing: 'border-box', verticalAlign: 'middle' }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingRight: '8px' }}>
                            <span style={{ whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25, fontSize: '0.78rem' }}>Status</span>
                          </div>
                          <ColumnResizer colKey="status" isResizing={teamResizingCol === 'status'} onResizeStart={handleTeamResizeStart} onReset={resetTeamColWidth} />
                        </th>
                        <th style={{ width: `${teamColWidths.regularization}px`, padding: '0.65rem 0.75rem', fontWeight: 600, position: 'relative', boxSizing: 'border-box', verticalAlign: 'middle' }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingRight: '8px' }}>
                            <span style={{ whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25, fontSize: '0.78rem' }}>Regularization</span>
                          </div>
                          <ColumnResizer colKey="regularization" isResizing={teamResizingCol === 'regularization'} onResizeStart={handleTeamResizeStart} onReset={resetTeamColWidth} />
                        </th>
                        {(isAdmin || isHodOrManager) && (
                          <th style={{ width: `${teamColWidths.actions || 120}px`, padding: '0.65rem 0.75rem', fontWeight: 600, position: 'relative', boxSizing: 'border-box', verticalAlign: 'middle', textAlign: 'center' }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', paddingRight: '8px' }}>
                              <span style={{ whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25, fontSize: '0.78rem' }}>Action</span>
                            </div>
                            <ColumnResizer colKey="actions" isResizing={teamResizingCol === 'actions'} onResizeStart={handleTeamResizeStart} onReset={resetTeamColWidth} />
                          </th>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {filteredTeamRecords.length === 0 ? (
                        <tr>
                          <td colSpan={(teamStartDate !== teamEndDate ? 10 : 9) + ((isAdmin || isHodOrManager) ? 1 : 0)} style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
                            No records found for {teamStartDate === teamEndDate ? teamStartDate : `${teamStartDate} to ${teamEndDate}`}.
                          </td>
                        </tr>
                      ) : (
                        filteredTeamRecords.map((r, idx) => (
                          <tr key={r.id || `${r.email}_${r.attendance_date}_${idx}`} style={{ borderBottom: '1px solid var(--border-light)', backgroundColor: idx % 2 === 0 ? 'transparent' : 'var(--table-alt-row, rgba(0,0,0,0.01))' }}>
                            <td style={{ width: `${teamColWidths.emp_code}px`, padding: '0.75rem 1rem', fontWeight: 700, color: 'var(--accent-color)', fontFamily: 'monospace', fontSize: '0.82rem', boxSizing: 'border-box', wordBreak: 'break-all', whiteSpace: 'normal', verticalAlign: 'top' }} title={r.emp_code || '—'}>
                              {r.emp_code || '—'}
                            </td>
                            <td style={{ width: `${teamColWidths.emp_name}px`, padding: '0.75rem 1rem', fontWeight: 600, boxSizing: 'border-box', wordBreak: 'break-word', whiteSpace: 'normal', lineHeight: 1.3, verticalAlign: 'top' }} title={r.emp_name}>
                              {r.emp_name}
                            </td>
                            {teamStartDate !== teamEndDate && (
                              <td style={{ width: `${teamColWidths.date}px`, padding: '0.75rem 1rem', fontWeight: 600, color: 'var(--accent-color)', whiteSpace: 'nowrap', boxSizing: 'border-box', verticalAlign: 'top' }} title={r.attendance_date}>
                                {r.attendance_date}
                              </td>
                            )}
                            <td style={{ width: `${teamColWidths.email}px`, padding: '0.75rem 1rem', color: 'var(--text-secondary)', boxSizing: 'border-box', wordBreak: 'break-all', whiteSpace: 'normal', lineHeight: 1.3, verticalAlign: 'top' }} title={r.email}>
                              {r.email}
                            </td>
                            <td style={{ width: `${teamColWidths.department}px`, padding: '0.75rem 1rem', color: 'var(--text-secondary)', boxSizing: 'border-box', wordBreak: 'break-word', whiteSpace: 'normal', lineHeight: 1.3, verticalAlign: 'top' }} title={r.department || 'General'}>
                              {r.department || 'General'}
                            </td>
                            <td style={{ width: `${teamColWidths.in_time}px`, padding: '0.75rem 1rem', color: r.in_time ? '#16a34a' : 'var(--text-secondary)', fontWeight: r.in_time ? 600 : 400, whiteSpace: 'nowrap', boxSizing: 'border-box', verticalAlign: 'top' }} title={r.in_time ? formatTimeIST(r.in_time) : '—'}>
                              {r.in_time ? formatTimeIST(r.in_time) : '—'}
                            </td>
                            <td style={{ width: `${teamColWidths.out_time}px`, padding: '0.75rem 1rem', color: r.out_time ? '#dc2626' : 'var(--text-secondary)', fontWeight: r.out_time ? 600 : 400, whiteSpace: 'nowrap', boxSizing: 'border-box', verticalAlign: 'top' }} title={r.out_time ? formatTimeIST(r.out_time) : '—'}>
                              {r.out_time 
                                ? formatTimeIST(r.out_time) 
                                : (r.attendance_date === getTodayDateString() ? (r.in_time ? 'Working...' : '—') : (r.in_time ? 'Missed Out' : '—'))
                              }
                            </td>
                            <td style={{ width: `${teamColWidths.duration}px`, padding: '0.75rem 1rem', fontWeight: 600, color: 'var(--accent-color)', whiteSpace: 'nowrap', boxSizing: 'border-box', verticalAlign: 'top' }} title={formatMinutesToHours(r.total_working_minutes)}>
                              {formatMinutesToHours(r.total_working_minutes)}
                            </td>
                            <td style={{ width: `${teamColWidths.status}px`, padding: '0.75rem 1rem', boxSizing: 'border-box', verticalAlign: 'top' }}>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', alignItems: 'flex-start' }}>
                                {renderStatusBadge(r.status, r.is_regularized, r.remarks)}
                                {renderShortLeaveBadge(r)}
                              </div>
                            </td>
                            <td style={{ width: `${teamColWidths.regularization}px`, padding: '0.75rem 1rem', fontSize: '0.75rem', color: 'var(--text-secondary)', boxSizing: 'border-box', wordBreak: 'break-word', whiteSpace: 'normal', lineHeight: 1.3, verticalAlign: 'top' }} title={r.is_regularized ? 'Yes (HOD Approved)' : 'No'}>
                              {r.is_regularized ? 'Yes (HOD Approved)' : 'No'}
                            </td>
                            {(isAdmin || isHodOrManager) && (
                              <td style={{ width: `${teamColWidths.actions || 120}px`, padding: '0.65rem 0.75rem', textAlign: 'center', verticalAlign: 'middle', boxSizing: 'border-box' }}>
                                <button
                                  type="button"
                                  onClick={() => handleOpenDirectCorrectionModal(r)}
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.3rem',
                                    padding: '0.35rem 0.65rem',
                                    borderRadius: '6px',
                                    border: '1px solid var(--accent-color, #2563eb)',
                                    background: 'rgba(37, 99, 235, 0.08)',
                                    color: 'var(--accent-color, #2563eb)',
                                    fontSize: '0.76rem',
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                    transition: 'all 0.15s ease'
                                  }}
                                  title="Directly correct this attendance record"
                                >
                                  <Edit2 size={12} /> Sahi Karein
                                </button>
                              </td>
                            )}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table></MobileTableView>
                </div>
              </div>
            </>
          )}

          {/* VIEW 3: TEAM LEAVE BALANCES & AUDIT LEDGER REPORT */}
          {teamReportView === 'LEAVE_LEDGER' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              {leaveReportError && <div role="alert" style={{ padding: '0.75rem', color: '#92400e', background: '#fffbeb', borderRadius: '8px' }}>{leaveReportError}</div>}
              {/* KPI Summary Cards */}
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                gap: '1rem'
              }}>
                <div className="card" style={{ padding: '1rem', background: 'var(--bg-surface)', borderRadius: '12px', border: '1px solid var(--border-light)' }}>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 600, textTransform: 'uppercase' }}>Total Employees</div>
                  <div style={{ fontSize: '1.5rem', fontWeight: 800, color: 'var(--text-primary)', marginTop: '0.2rem' }}>
                    {teamLeaveReportData?.kpis?.totalEmployees ?? 0}
                  </div>
                </div>
                <div className="card" style={{ padding: '1rem', background: 'var(--bg-surface)', borderRadius: '12px', border: '1px solid var(--border-light)', borderLeft: '4px solid #16a34a' }}>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 600, textTransform: 'uppercase' }}>Total Leaves Availed</div>
                  <div style={{ fontSize: '1.5rem', fontWeight: 800, color: '#16a34a', marginTop: '0.2rem' }}>
                    {teamLeaveReportData?.kpis?.totalLeavesTaken ?? 0} <span style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-secondary)' }}>days</span>
                  </div>
                </div>
                <div className="card" style={{ padding: '1rem', background: 'var(--bg-surface)', borderRadius: '12px', border: '1px solid var(--border-light)', borderLeft: '4px solid #f59e0b' }}>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 600, textTransform: 'uppercase' }}>Pending Approvals</div>
                  <div style={{ fontSize: '1.5rem', fontWeight: 800, color: '#d97706', marginTop: '0.2rem' }}>
                    {teamLeaveReportData?.kpis?.pendingApprovals ?? 0}
                  </div>
                </div>
                <div className="card" style={{ padding: '1rem', background: 'var(--bg-surface)', borderRadius: '12px', border: '1px solid var(--border-light)', borderLeft: '4px solid #4f46e5' }}>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 600, textTransform: 'uppercase' }}>Active CPL Pool</div>
                  <div style={{ fontSize: '1.5rem', fontWeight: 800, color: '#4f46e5', marginTop: '0.2rem' }}>
                    {teamLeaveReportData?.kpis?.activeCplPool ?? 0} <span style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-secondary)' }}>days</span>
                  </div>
                </div>
              </div>

              {/* Action & Export Bar */}
              <div className="card" style={{
                padding: '1rem 1.25rem',
                background: 'var(--bg-surface)',
                borderRadius: '12px',
                border: '1px solid var(--border-light)',
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.75rem'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  {/* Department Filter */}
                  <select
                    value={leaveReportDept}
                    onChange={(e) => {
                      setLeaveReportDept(e.target.value);
                    }}
                    style={{
                      padding: '0.45rem 0.75rem',
                      borderRadius: '8px',
                      border: '1px solid var(--border-light)',
                      background: 'var(--bg-primary)',
                      color: 'var(--text-primary)',
                      fontSize: '0.82rem',
                      outline: 'none'
                    }}
                  >
                    <option value="All">All Departments</option>
                    {availableDepartments.map(d => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>

                  {/* Search Input */}
                  <div style={{ position: 'relative' }}>
                    <Search size={14} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-secondary)' }} />
                    <input
                      type="text"
                      placeholder="Search employee or code..."
                      value={leaveReportSearch}
                      onChange={(e) => setLeaveReportSearch(e.target.value)}
                      style={{
                        padding: '0.45rem 0.75rem 0.45rem 2rem',
                        borderRadius: '8px',
                        border: '1px solid var(--border-light)',
                        background: 'var(--bg-primary)',
                        color: 'var(--text-primary)',
                        fontSize: '0.82rem',
                        outline: 'none',
                        width: '200px'
                      }}
                    />
                  </div>
                </div>

                {/* CSV Export Actions (always right-aligned; Refresh & Layout Toggle are unified at top header) */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginLeft: 'auto', flexShrink: 0, justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    onClick={handleExportLeaveRosterCSV}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      padding: '0.45rem 0.85rem',
                      borderRadius: '8px',
                      border: '1px solid #bbf7d0',
                      background: '#f0fdf4',
                      color: '#166534',
                      fontWeight: 700,
                      fontSize: '0.8rem',
                      cursor: 'pointer'
                    }}
                  >
                    <Download size={14} /> 📥 Export Balances CSV
                  </button>
                  <button
                    type="button"
                    onClick={handleExportLeaveHistoryCSV}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      padding: '0.45rem 0.85rem',
                      borderRadius: '8px',
                      border: '1px solid #e9d5ff',
                      background: '#faf5ff',
                      color: '#6b21a8',
                      fontWeight: 700,
                      fontSize: '0.8rem',
                      cursor: 'pointer'
                    }}
                  >
                    <Download size={14} /> 📥 Export Audit Log CSV
                  </button>
                </div>
              </div>

              {/* Table 1: All-Employee Leave Balance Ledger */}
              <div className="card" style={{
                padding: '1.25rem',
                background: 'var(--bg-surface)',
                borderRadius: '16px',
                border: '1px solid var(--border-light)'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <Users size={18} color="var(--accent-color, #2563eb)" />
                    <h3 style={{ fontSize: '1rem', fontWeight: 700, margin: 0 }}>All-Employee Leave Balances Ledger</h3>
                    <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', background: 'var(--bg-primary)', padding: '0.15rem 0.5rem', borderRadius: '6px' }}>Annual Quota vs Balance</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginLeft: 'auto', flexShrink: 0 }}>
                    <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                      Total: {teamLeaveReportData?.roster?.length || 0} employees
                    </span>
                  </div>
                </div>

                <div style={{ overflowX: 'auto', borderRadius: '10px', border: '1px solid var(--border-light)' }}>
                  <MobileTableView tableId="team_leave_balances_roster" view={teamViewMode} hideToggle={true}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.82rem' }}>
                      <thead>
                        <tr style={{ background: 'var(--bg-primary)', borderBottom: '1px solid var(--border-light)', color: 'var(--text-secondary)', fontSize: '0.75rem' }}>
                          <th style={{ padding: '0.75rem 0.85rem', fontWeight: 600 }}>Employee</th>
                          <th style={{ padding: '0.75rem 0.85rem', fontWeight: 600 }}>Department</th>
                          <th style={{ padding: '0.75rem 0.85rem', fontWeight: 600 }}>Joining & Tenure</th>
                          <th style={{ padding: '0.75rem 0.85rem', fontWeight: 600, color: '#2563eb' }}>CL (Left / Quota)</th>
                          <th style={{ padding: '0.75rem 0.85rem', fontWeight: 600, color: '#16a34a' }}>SL (Left / Quota)</th>
                          <th style={{ padding: '0.75rem 0.85rem', fontWeight: 600, color: '#9333ea' }}>EL (Left / Quota)</th>
                          <th style={{ padding: '0.75rem 0.85rem', fontWeight: 600, color: '#4f46e5' }}>CPL (Avail / Earned)</th>
                          <th style={{ padding: '0.75rem 0.85rem', fontWeight: 600, color: '#4b5563' }}>LWP</th>
                          <th style={{ padding: '0.75rem 0.85rem', fontWeight: 700 }}>Total Availed</th>
                          <th style={{ padding: '0.75rem 0.85rem', fontWeight: 600, textAlign: 'right' }}>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(!teamLeaveReportData?.roster || teamLeaveReportData.roster.length === 0) ? (
                          <tr>
                            <td colSpan={10} style={{ padding: '3rem 1rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
                              <Users size={32} style={{ margin: '0 auto 0.5rem auto', opacity: 0.35, display: 'block' }} />
                              <div>No employee records found.</div>
                            </td>
                          </tr>
                        ) : (
                          teamLeaveReportData.roster
                            .filter(r => {
                              if (!leaveReportSearch.trim()) return true;
                              const q = leaveReportSearch.toLowerCase().trim();
                              return (
                                (r.empName && r.empName.toLowerCase().includes(q)) ||
                                (r.empCode && r.empCode.toLowerCase().includes(q)) ||
                                (r.email && r.email.toLowerCase().includes(q)) ||
                                (r.department && r.department.toLowerCase().includes(q))
                              );
                            })
                            .map((r, idx) => (
                              <tr key={r.userId || idx} style={{ borderBottom: '1px solid var(--border-light)' }}>
                                <td style={{ padding: '0.75rem 0.85rem' }}>
                                  <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{r.empName}</div>
                                  <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>{r.email} {r.empCode ? `• ${r.empCode}` : ''}</div>
                                </td>
                                <td style={{ padding: '0.75rem 0.85rem' }}>
                                  <span style={{ fontSize: '0.75rem', padding: '0.15rem 0.5rem', borderRadius: '6px', background: 'var(--bg-primary)', border: '1px solid var(--border-light)' }}>
                                    {r.department}
                                  </span>
                                </td>
                                <td style={{ padding: '0.75rem 0.85rem', fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                                  <div>{r.doj ? formatDateIST(r.doj, { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}</div>
                                  <div>{r.tenureMonths} month(s)</div>
                                </td>
                                <td style={{ padding: '0.75rem 0.85rem', fontWeight: 700, color: '#2563eb' }}>
                                  {r.cl?.balance ?? 8} <span style={{ fontSize: '0.7rem', fontWeight: 500, color: 'var(--text-secondary)' }}>/ {r.cl?.quota ?? 8}</span>
                                </td>
                                <td style={{ padding: '0.75rem 0.85rem', fontWeight: 700, color: '#16a34a' }}>
                                  {r.sl?.balance ?? 6} <span style={{ fontSize: '0.7rem', fontWeight: 500, color: 'var(--text-secondary)' }}>/ {r.sl?.quota ?? 6}</span>
                                </td>
                                <td style={{ padding: '0.75rem 0.85rem' }}>
                                  {r.el?.status === 'LOCKED' ? (
                                    <span style={{ fontSize: '0.7rem', fontWeight: 700, color: '#d97706', background: '#fef3c7', padding: '0.15rem 0.4rem', borderRadius: '4px' }}>
                                      🔒 1-Yr Lock
                                    </span>
                                  ) : (
                                    <span style={{ fontWeight: 700, color: '#9333ea' }}>
                                      {r.el?.balance ?? 15} <span style={{ fontSize: '0.7rem', fontWeight: 500, color: 'var(--text-secondary)' }}>/ {r.el?.quota ?? 15}</span>
                                    </span>
                                  )}
                                </td>
                                <td style={{ padding: '0.75rem 0.85rem', fontWeight: 700, color: '#4f46e5' }}>
                                  {r.cpl?.balance ?? 0} <span style={{ fontSize: '0.7rem', fontWeight: 500, color: 'var(--text-secondary)' }}>/ {r.cpl?.earned ?? 0}</span>
                                </td>
                                <td style={{ padding: '0.75rem 0.85rem', color: '#4b5563' }}>
                                  {r.lwp?.availed ?? 0} d
                                </td>
                                <td style={{ padding: '0.75rem 0.85rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                                  {r.totalLeavesAvailed ?? 0} d
                                </td>
                                <td style={{ padding: '0.75rem 0.85rem', textAlign: 'right' }}>
                                  <button
                                    type="button"
                                    onClick={() => setCplGrantModal({
                                      show: true,
                                      email: r.email,
                                      empName: r.empName,
                                      days: 1.0,
                                      reason: 'Sunday / Holiday extra work credit',
                                      workDate: getTodayDateString(),
                                      validityDays: 60
                                    })}
                                    style={{
                                      padding: '0.25rem 0.55rem',
                                      borderRadius: '6px',
                                      border: '1px solid #c7d2fe',
                                      background: '#eef2ff',
                                      color: '#4338ca',
                                      fontSize: '0.75rem',
                                      fontWeight: 700,
                                      cursor: 'pointer'
                                    }}
                                  >
                                    + Grant CPL
                                  </button>
                                </td>
                              </tr>
                            ))
                        )}
                      </tbody>
                    </table>
                  </MobileTableView>
                </div>
              </div>

              {/* Table 2: Leave Applications Transaction Audit Log */}
              <div className="card" style={{
                padding: '1.25rem',
                background: 'var(--bg-surface)',
                borderRadius: '16px',
                border: '1px solid var(--border-light)'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <Calendar size={18} color="#9333ea" />
                    <h3 style={{ fontSize: '1rem', fontWeight: 700, margin: 0 }}>Leave Applications Audit History Log</h3>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginLeft: 'auto', flexShrink: 0 }}>
                    <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                      Total requests: {teamLeaveReportData?.history?.length || 0}
                    </span>
                  </div>
                </div>

                <div style={{ overflowX: 'auto', borderRadius: '10px', border: '1px solid var(--border-light)' }}>
                  <MobileTableView tableId="team_leave_history_audit" view={teamViewMode} hideToggle={true}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.82rem' }}>
                      <thead>
                        <tr style={{ background: 'var(--bg-primary)', borderBottom: '1px solid var(--border-light)', color: 'var(--text-secondary)', fontSize: '0.75rem' }}>
                          <th style={{ padding: '0.75rem 0.85rem', fontWeight: 600 }}>Employee</th>
                          <th style={{ padding: '0.75rem 0.85rem', fontWeight: 600 }}>Type</th>
                          <th style={{ padding: '0.75rem 0.85rem', fontWeight: 600 }}>Duration</th>
                          <th style={{ padding: '0.75rem 0.85rem', fontWeight: 600 }}>Days</th>
                          <th style={{ padding: '0.75rem 0.85rem', fontWeight: 600 }}>Reason</th>
                          <th style={{ padding: '0.75rem 0.85rem', fontWeight: 600 }}>Status</th>
                          <th style={{ padding: '0.75rem 0.85rem', fontWeight: 600 }}>Action Details</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(!teamLeaveReportData?.history || teamLeaveReportData.history.length === 0) ? (
                          <tr>
                            <td colSpan={7} style={{ padding: '2.5rem 1rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
                              <div>No leave history records logged yet.</div>
                            </td>
                          </tr>
                        ) : (
                          teamLeaveReportData.history.map((h) => (
                            <tr key={h.id} style={{ borderBottom: '1px solid var(--border-light)' }}>
                              <td style={{ padding: '0.75rem 0.85rem' }}>
                                <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{h.emp_name}</div>
                                <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>{h.email}</div>
                              </td>
                              <td style={{ padding: '0.75rem 0.85rem' }}>
                                <span style={{
                                  display: 'inline-block',
                                  padding: '0.15rem 0.5rem',
                                  borderRadius: '5px',
                                  fontSize: '0.75rem',
                                  fontWeight: 800,
                                  background: h.leave_type === 'CL' ? '#eff6ff' : h.leave_type === 'SL' ? '#f0fdf4' : h.leave_type === 'EL' ? '#faf5ff' : h.leave_type === 'CPL' ? '#eef2ff' : '#f3f4f6',
                                  color: h.leave_type === 'CL' ? '#2563eb' : h.leave_type === 'SL' ? '#16a34a' : h.leave_type === 'EL' ? '#9333ea' : h.leave_type === 'CPL' ? '#4f46e5' : '#4b5563'
                                }}>
                                  {h.leave_type}
                                </span>
                              </td>
                              <td style={{ padding: '0.75rem 0.85rem', fontSize: '0.78rem' }}>
                                {h.from_date === h.to_date ? h.from_date : `${h.from_date} to ${h.to_date}`}
                              </td>
                              <td style={{ padding: '0.75rem 0.85rem', fontWeight: 700 }}>
                                {h.total_days} d
                              </td>
                              <td style={{ padding: '0.75rem 0.85rem', fontSize: '0.78rem', color: 'var(--text-secondary)', maxWidth: '220px' }}>
                                {h.reason || '—'}
                              </td>
                              <td style={{ padding: '0.75rem 0.85rem' }}>
                                <span style={{
                                  display: 'inline-block',
                                  padding: '0.15rem 0.5rem',
                                  borderRadius: '5px',
                                  fontSize: '0.72rem',
                                  fontWeight: 700,
                                  background: h.status === 'APPROVED' ? '#dcfce7' : h.status === 'REJECTED' ? '#fee2e2' : '#fef3c7',
                                  color: h.status === 'APPROVED' ? '#166534' : h.status === 'REJECTED' ? '#991b1b' : '#92400e'
                                }}>
                                  {h.status}
                                </span>
                              </td>
                              <td style={{ padding: '0.75rem 0.85rem', fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                                {h.approver_name ? (
                                  <div>
                                    <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{h.approver_name}</div>
                                    <div>{h.approver_remarks || ''}</div>
                                  </div>
                                ) : '—'}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </MobileTableView>
                </div>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* VIEW 2: MONTHLY MASTER MATRIX VIEW (1-31ST GRID) */}
          {/* ========================================================================= */}
          {teamReportView === 'MONTHLY_MATRIX' && (
            <>
              {/* Monthly Matrix Summary KPIs */}
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
                gap: '0.75rem'
              }}>
                <div style={{ padding: '0.85rem', borderRadius: '12px', background: 'var(--bg-surface)', border: '1px solid var(--border-light)', textAlign: 'center' }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', fontWeight: 600 }}>
                    {attendanceFilterMode === 'ACTIVE_PUNCH_ONLY' ? 'ATTENDANCE LAGANE WALE' : (attendanceFilterMode === 'NO_PUNCH_ONLY' ? 'BINA ATTENDANCE WALE' : 'TOTAL EMPLOYEES')}
                  </span>
                  <span style={{ fontSize: '1.35rem', fontWeight: 800, color: attendanceFilterMode === 'ACTIVE_PUNCH_ONLY' ? '#16a34a' : (attendanceFilterMode === 'NO_PUNCH_ONLY' ? '#dc2626' : 'var(--text-primary)') }}>
                    {filteredMatrixRows.length}
                    {attendanceFilterMode !== 'ALL' && (
                      <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)', marginLeft: '0.35rem' }}>
                        / {monthlyMatrixData?.summary?.totalEmployees || monthlyMatrixData?.rows?.length || 0}
                      </span>
                    )}
                  </span>
                </div>
                <div style={{ padding: '0.85rem', borderRadius: '12px', background: 'var(--bg-surface)', border: '1px solid var(--border-light)', textAlign: 'center' }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', fontWeight: 600 }}>
                    {monthlyMatrixData?.periodDays && monthlyMatrixData.periodDays !== monthlyMatrixData.daysInMonth 
                      ? `DAYS IN PERIOD (${monthlyMatrixData.startDay || 1}-${monthlyMatrixData.endDay || 15})`
                      : 'DAYS IN MONTH'}
                  </span>
                  <span style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--accent-color)' }}>
                    {monthlyMatrixData?.periodDays || monthlyMatrixData?.daysInMonth || new Date(matrixYear, matrixMonth, 0).getDate()}
                  </span>
                </div>
                <div style={{ padding: '0.85rem', borderRadius: '12px', background: 'var(--bg-surface)', border: '1px solid var(--border-light)', textAlign: 'center' }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', fontWeight: 600 }}>WORKING DAYS</span>
                  <span style={{ fontSize: '1.35rem', fontWeight: 800, color: '#16a34a' }}>
                    {(monthlyMatrixData?.monthDates || []).filter(d => !d.isSunday && !d.isHoliday).length}
                  </span>
                </div>
                <div style={{ padding: '0.85rem', borderRadius: '12px', background: 'var(--bg-surface)', border: '1px solid var(--border-light)', textAlign: 'center' }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', fontWeight: 600 }}>SUNDAYS / OFF DAYS</span>
                  <span style={{ fontSize: '1.35rem', fontWeight: 800, color: '#64748b' }}>
                    {(monthlyMatrixData?.monthDates || []).filter(d => d.isSunday).length}
                  </span>
                </div>
                <div style={{ padding: '0.85rem', borderRadius: '12px', background: 'var(--bg-surface)', border: '1px solid var(--border-light)', textAlign: 'center' }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', fontWeight: 600 }}>OFFICIAL HOLIDAYS</span>
                  <span style={{ fontSize: '1.35rem', fontWeight: 800, color: '#0284c7' }}>
                    {monthlyMatrixData?.summary?.totalHolidaysCount ?? (monthlyMatrixData?.monthDates || []).filter(d => d.isHoliday).length}
                  </span>
                </div>
              </div>

              {/* Legend Bar & Sunday Policy Explanation */}
              <div style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '0.6rem',
                padding: '0.85rem 1.15rem',
                background: 'var(--bg-surface)',
                borderRadius: '12px',
                border: '1px solid var(--border-light)',
                fontSize: '0.75rem'
              }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.75rem' }}>
                  <span style={{ fontWeight: 700, color: 'var(--text-secondary)' }}>Status Key:</span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                    <span style={{ padding: '0.15rem 0.45rem', borderRadius: '4px', background: '#dcfce7', color: '#166534', fontWeight: 700 }}>P</span> Present
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                    <span style={{ padding: '0.15rem 0.45rem', borderRadius: '4px', background: '#fee2e2', color: '#991b1b', fontWeight: 700 }}>A</span> Absent (&lt; 4:30h / Sunday Disallowed)
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                    <span style={{ padding: '0.15rem 0.45rem', borderRadius: '4px', background: '#ffedd5', color: '#9a3412', fontWeight: 700 }}>HD</span> Half Day
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                    <span style={{ padding: '0.15rem 0.45rem', borderRadius: '4px', background: '#f3e8ff', color: '#7e22ce', fontWeight: 700 }}>SL</span> Short Leave
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                    <span style={{ padding: '0.15rem 0.45rem', borderRadius: '4px', background: '#e0e7ff', color: '#3730a3', fontWeight: 700 }}>PR</span> Present Regularized
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                    <span style={{ padding: '0.15rem 0.45rem', borderRadius: '4px', background: '#f1f5f9', color: '#475569', fontWeight: 700 }}>WO</span> Paid Week Off
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                    <span style={{ padding: '0.15rem 0.45rem', borderRadius: '4px', background: '#e0f2fe', color: '#0369a1', fontWeight: 700 }}>H</span> Paid Holiday
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                    <span style={{ padding: '0.15rem 0.45rem', borderRadius: '4px', background: '#ecfdf5', color: '#047857', fontWeight: 700 }}>H-P</span> Holiday Work
                  </span>
                </div>
                <div style={{ 
                  display: 'flex', 
                  flexWrap: 'wrap', 
                  alignItems: 'center', 
                  gap: '1rem', 
                  paddingTop: '0.4rem', 
                  borderTop: '1px dashed var(--border-light)',
                  color: 'var(--text-secondary)',
                  fontSize: '0.72rem'
                }}>
                  <span style={{ fontWeight: 700, color: 'var(--accent-color)', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                    <span className="material-symbols-outlined" style={{ fontSize: '0.95rem' }}>policy</span> Sunday Rules Active:
                  </span>
                  <span>• <strong>Rule 1</strong>: Week me min. 3 days present hona mandatory hai, varna Sunday Absent count hoga.</span>
                  <span>• <strong>Rule 2 (Sandwich)</strong>: Saturday &amp; Monday dono din absent/leave hone par Sunday Absent count hoga.</span>
                </div>
              </div>

              {/* Monthly Master Matrix Grid Table */}
              <div className="card" style={{ padding: '1.25rem', background: 'var(--bg-surface)', borderRadius: '16px', border: '1px solid var(--border-light)' }}>
                <div style={{ overflowX: 'auto', borderRadius: '10px', border: '1px solid var(--border-light)', maxHeight: '680px', overflowY: 'auto' }}>
                  <MobileTableView id="Attendance/AttendanceModule-5" view={teamViewMode} hideToggle={true}><table style={{ width: '100%', minWidth: '100%', borderCollapse: 'collapse', textAlign: 'center', fontSize: '0.78rem' }}>
                    <thead style={{ position: 'sticky', top: 0, zIndex: 3, background: 'var(--bg-primary)' }}>
                      <tr style={{ borderBottom: '2px solid var(--border-light)', color: 'var(--text-secondary)' }}>
                        <th style={{ padding: '0.65rem 0.75rem', fontWeight: 700, textAlign: 'left', minWidth: '90px', position: 'sticky', left: 0, background: 'var(--bg-primary)', zIndex: 4 }}>Emp ID</th>
                        <th style={{ padding: '0.65rem 0.75rem', fontWeight: 700, textAlign: 'left', minWidth: '175px', position: 'sticky', left: '90px', background: 'var(--bg-primary)', zIndex: 4 }}>Employee Name</th>
                        <th style={{ padding: '0.65rem 0.75rem', fontWeight: 700, textAlign: 'left', minWidth: '100px' }}>Dept</th>

                        {/* Date Columns 1 to Last Day */}
                        {(monthlyMatrixData?.monthDates || []).map(d => (
                          <th 
                            key={d.dateStr} 
                            style={{
                              padding: '0.4rem 0.25rem',
                              fontWeight: 700,
                              minWidth: '34px',
                              background: d.isHoliday ? 'rgba(14, 165, 233, 0.12)' : (d.isSunday ? 'rgba(239, 68, 68, 0.08)' : 'var(--bg-primary)'),
                              color: d.isHoliday ? '#0284c7' : (d.isSunday ? '#dc2626' : 'var(--text-primary)'),
                              borderLeft: '1px solid var(--border-light)'
                            }}
                            title={d.isHoliday ? `Official Holiday: ${d.holidayName}` : (d.isSunday ? 'Sunday Week Off' : d.dateStr)}
                          >
                            <div style={{ fontSize: '0.8rem' }}>{d.dayNumber}</div>
                            <div style={{ fontSize: '0.65rem', fontWeight: 500, color: d.isHoliday ? '#0284c7' : (d.isSunday ? '#dc2626' : 'var(--text-secondary)') }}>{d.dayNameShort}</div>
                          </th>
                        ))}

                        {/* Summary Column Headers */}
                        <th style={{ padding: '0.65rem 0.5rem', fontWeight: 700, color: '#16a34a', borderLeft: '2px solid var(--border-light)', minWidth: '45px' }}>P</th>
                        <th style={{ padding: '0.65rem 0.5rem', fontWeight: 700, color: '#ef4444', minWidth: '45px' }}>A</th>
                        <th style={{ padding: '0.65rem 0.5rem', fontWeight: 700, color: '#ea580c', minWidth: '45px' }}>HD</th>
                        <th style={{ padding: '0.65rem 0.5rem', fontWeight: 700, color: '#7e22ce', minWidth: '45px' }}>SL</th>
                        <th style={{ padding: '0.65rem 0.5rem', fontWeight: 700, color: '#0284c7', minWidth: '45px' }} title="Paid Holidays (Holidays Calendar Config)">H</th>
                        <th style={{ padding: '0.65rem 0.5rem', fontWeight: 700, color: '#475569', minWidth: '45px' }} title="Paid Week Offs (Sundays / Approved)">WO</th>
                        <th style={{ padding: '0.65rem 0.5rem', fontWeight: 700, color: '#059669', minWidth: '45px' }} title="Approved Paid Leaves (CL/SL/EL)">L</th>
                        <th style={{ padding: '0.65rem 0.75rem', fontWeight: 800, color: '#16a34a', background: 'rgba(22, 163, 74, 0.08)', minWidth: '70px' }}>Payable</th>
                        <th style={{ padding: '0.65rem 0.75rem', fontWeight: 700, color: 'var(--accent-color)', minWidth: '75px' }}>Hours</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredMatrixRows.length === 0 ? (
                        <tr>
                          <td colSpan={(monthlyMatrixData?.monthDates?.length || 31) + 11} style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
                            No employee records found for {matrixMonth}/{matrixYear}.
                          </td>
                        </tr>
                      ) : (
                        filteredMatrixRows.map((row, idx) => (
                          <tr 
                            key={row.email || idx} 
                            style={{ 
                              borderBottom: '1px solid var(--border-light)', 
                              backgroundColor: idx % 2 === 0 ? 'transparent' : 'var(--table-alt-row, rgba(0,0,0,0.01))' 
                            }}
                          >
                            <td style={{ padding: '0.55rem 0.75rem', fontWeight: 700, color: 'var(--accent-color)', fontFamily: 'inherit', letterSpacing: '0.02em', textAlign: 'left', position: 'sticky', left: 0, background: 'var(--bg-surface)', zIndex: 2 }}>
                              {row.emp_id || '—'}
                            </td>
                            <td style={{ padding: '0.55rem 0.75rem', fontWeight: 600, textAlign: 'left', position: 'sticky', left: '90px', background: 'var(--bg-surface)', zIndex: 2, minWidth: '175px' }}>
                              <div style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '170px' }} title={row.emp_name}>
                                {row.emp_name}
                              </div>
                            </td>
                            <td style={{ padding: '0.55rem 0.75rem', color: 'var(--text-secondary)', textAlign: 'left' }}>
                              {row.department}
                            </td>

                            {/* 1st to Last Day Cells */}
                            {(row.days || []).map((day, dIdx) => {
                              const cellDateStr = day.dateStr || monthlyMatrixData?.monthDates?.[dIdx]?.dateStr || '';
                              const isClickable = (isAdmin || isHodOrManager) && day.code !== '—' && Boolean(cellDateStr);
                              let cellBg = 'transparent';
                              let cellColor = 'inherit';
                              let cellFontWeight = 400;

                              if (day.code === 'P') {
                                cellBg = '#dcfce7';
                                cellColor = '#166534';
                                cellFontWeight = 700;
                              } else if (day.code === 'A') {
                                cellBg = '#fee2e2';
                                cellColor = '#991b1b';
                                cellFontWeight = 700;
                              } else if (day.code === 'HD') {
                                cellBg = '#ffedd5';
                                cellColor = '#9a3412';
                                cellFontWeight = 700;
                              } else if (day.code === 'SL20' || day.code === 'SL2H') {
                                cellBg = '#f3e8ff';
                                cellColor = '#7e22ce';
                                cellFontWeight = 700;
                              } else if (day.code === 'PR' || day.code === 'R') {
                                cellBg = '#e0e7ff';
                                cellColor = '#3730a3';
                                cellFontWeight = 700;
                              } else if (day.code === 'WO') {
                                cellBg = '#f1f5f9';
                                cellColor = '#475569';
                                cellFontWeight = 700;
                              } else if (day.code === 'WO-P') {
                                cellBg = '#dcfce7';
                                cellColor = '#166534';
                                cellFontWeight = 700;
                              } else if (day.code === 'H') {
                                cellBg = '#e0f2fe';
                                cellColor = '#0369a1';
                                cellFontWeight = 700;
                              } else if (day.code === 'H-P') {
                                cellBg = '#ecfdf5';
                                cellColor = '#047857';
                                cellFontWeight = 700;
                              } else if (day.code === 'CL') {
                                cellBg = '#eff6ff';
                                cellColor = '#2563eb';
                                cellFontWeight = 700;
                              } else if (day.code === 'SL') {
                                cellBg = '#f0fdf4';
                                cellColor = '#16a34a';
                                cellFontWeight = 700;
                              } else if (day.code === 'EL') {
                                cellBg = '#faf5ff';
                                cellColor = '#9333ea';
                                cellFontWeight = 700;
                              } else if (day.code === 'LWP') {
                                cellBg = '#fef9c3';
                                cellColor = '#854d0e';
                                cellFontWeight = 700;
                              } else if (day.code === 'CPL') {
                                cellBg = '#ecfdf5';
                                cellColor = '#065f46';
                                cellFontWeight = 700;
                              } else if (day.code === 'HD-L') {
                                cellBg = '#ffedd5';
                                cellColor = '#d97706';
                                cellFontWeight = 700;
                              }

                              return (
                                <td 
                                  key={dIdx}
                                  onClick={() => {
                                    if (!isClickable) return;
                                    handleOpenDirectCorrectionModal({
                                      id: day.record?.id || null,
                                      emp_id: row.emp_id,
                                      emp_code: row.emp_code || row.emp_id || '',
                                      emp_name: row.emp_name,
                                      email: row.email,
                                      department: row.department,
                                      attendance_date: cellDateStr,
                                      in_time: day.record?.in_time,
                                      out_time: day.record?.out_time,
                                      status: day.code === 'A'
                                        ? 'PRESENT'
                                        : (day.record?.status || (day.code === 'P' ? 'PRESENT' : (day.code === 'HD' ? 'HALF_DAY' : (day.code === 'PR' || day.code === 'R' ? 'REGULARIZED' : (day.code === 'WO' ? 'WEEK_OFF' : day.code))))),
                                      is_regularized: day.code === 'A' ? true : day.record?.is_regularized,
                                      remarks: day.record?.remarks || (day.code === 'A' ? 'Manual Attendance by Admin/HOD' : '')
                                    });
                                  }}
                                  title={`${row.emp_name} - Day ${dIdx + 1}: ${day.label}${isClickable ? ' (Click to Add Manual Attendance)' : ''}`}
                                  style={{
                                    padding: '0.35rem 0.2rem',
                                    borderLeft: '1px solid var(--border-light)',
                                    background: day.code === 'WO' ? 'rgba(0,0,0,0.02)' : (day.code === 'H' ? 'rgba(14, 165, 233, 0.05)' : 'transparent'),
                                    cursor: isClickable ? 'pointer' : 'default'
                                  }}
                                >
                                  {day.code === '—' ? (
                                    <span style={{ color: 'var(--text-secondary)', opacity: 0.4 }}>—</span>
                                  ) : (
                                    <span style={{
                                      display: 'inline-block',
                                      minWidth: '24px',
                                      padding: '0.15rem 0.2rem',
                                      borderRadius: '4px',
                                      background: cellBg,
                                      color: cellColor,
                                      fontWeight: cellFontWeight,
                                      fontSize: '0.72rem'
                                    }}>
                                      {day.code}
                                    </span>
                                  )}
                                </td>
                              );
                            })}

                            {/* Summary Columns */}
                            <td style={{ padding: '0.55rem 0.5rem', fontWeight: 700, color: '#16a34a', borderLeft: '2px solid var(--border-light)' }}>
                              {row.summary?.totalPresent || 0}
                            </td>
                            <td style={{ padding: '0.55rem 0.5rem', fontWeight: 700, color: '#ef4444' }}>
                              {row.summary?.totalAbsent || 0}
                            </td>
                            <td style={{ padding: '0.55rem 0.5rem', fontWeight: 700, color: '#ea580c' }}>
                              {row.summary?.totalHalfDays || 0}
                            </td>
                            <td style={{ padding: '0.55rem 0.5rem', fontWeight: 700, color: '#7e22ce' }}>
                              {row.summary?.totalShortLeaves || 0}
                            </td>
                            <td style={{ padding: '0.55rem 0.5rem', fontWeight: 700, color: '#0284c7' }} title="Paid Holidays">
                              {row.summary?.totalHolidays || 0}
                            </td>
                            <td style={{ padding: '0.55rem 0.5rem', fontWeight: 700, color: '#475569' }} title="Paid Week Offs">
                              {row.summary?.totalSundays || 0}
                            </td>
                            <td style={{ padding: '0.55rem 0.5rem', fontWeight: 700, color: '#059669', fontSize: '0.82rem' }}>
                              {row.summary?.totalApprovedLeaves || 0}
                            </td>
                            <td style={{ padding: '0.55rem 0.75rem', fontWeight: 800, color: '#16a34a', background: 'rgba(22, 163, 74, 0.08)', fontSize: '0.85rem' }}>
                              {row.summary?.totalPayableDays || 0}
                            </td>
                            <td style={{ padding: '0.55rem 0.75rem', fontWeight: 700, color: 'var(--accent-color)', fontSize: '0.78rem' }}>
                              {row.summary?.totalHoursFormatted || '0h'}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table></MobileTableView>
                </div>
              </div>
            </>
          )}

          {/* ========================================================================= */}
          {/* VIEW 3: COLUMNAR MONTHLY TIMESHEET (EMPLOYEE ROWS x DAY COLUMNS) */}
          {/* ========================================================================= */}
          {teamReportView === 'MONTHLY_TIMESHEET' && (
            <>
              {/* Summary KPIs */}
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
                gap: '0.75rem'
              }}>
                <div style={{ padding: '0.85rem', borderRadius: '12px', background: 'var(--bg-surface)', border: '1px solid var(--border-light)', textAlign: 'center' }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', fontWeight: 600 }}>TOTAL EMPLOYEES</span>
                  <span style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                    {timesheetSummary.totalEmployees}
                  </span>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', display: 'block' }}>
                    ({timesheetSummary.totalEntries} Day Entries)
                  </span>
                </div>

                <div style={{ padding: '0.85rem', borderRadius: '12px', background: 'var(--bg-surface)', border: '1px solid var(--border-light)', textAlign: 'center' }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', fontWeight: 600 }}>
                    {monthlyMatrixData?.periodDays ? `DAYS IN PERIOD (${monthlyMatrixData?.startDay || 1}-${monthlyMatrixData?.endDay || 15})` : 'DAYS IN MONTH'}
                  </span>
                  <span style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--accent-color)' }}>
                    {timesheetSummary.periodDays}
                  </span>
                </div>

                <div style={{ padding: '0.85rem', borderRadius: '12px', background: 'var(--bg-surface)', border: '1px solid var(--border-light)', textAlign: 'center' }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', fontWeight: 600 }}>TOTAL WORKING HOURS</span>
                  <span style={{ fontSize: '1.35rem', fontWeight: 800, color: '#2563eb' }}>
                    {timesheetSummary.totalHoursFormatted}
                  </span>
                </div>

                <div style={{ padding: '0.85rem', borderRadius: '12px', background: 'var(--bg-surface)', border: '1px solid var(--border-light)', textAlign: 'center' }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', fontWeight: 600 }}>PRESENT DAYS</span>
                  <span style={{ fontSize: '1.35rem', fontWeight: 800, color: '#16a34a' }}>
                    {timesheetSummary.presentCount}
                  </span>
                </div>

                <div style={{ padding: '0.85rem', borderRadius: '12px', background: 'var(--bg-surface)', border: '1px solid var(--border-light)', textAlign: 'center' }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', fontWeight: 600 }}>HALF DAY / SL</span>
                  <span style={{ fontSize: '1.35rem', fontWeight: 800, color: '#ea580c' }}>
                    {timesheetSummary.halfDayCount}
                  </span>
                </div>

                <div style={{ padding: '0.85rem', borderRadius: '12px', background: 'var(--bg-surface)', border: '1px solid var(--border-light)', textAlign: 'center' }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', fontWeight: 600 }}>WEEK OFF / HOLIDAY</span>
                  <span style={{ fontSize: '1.35rem', fontWeight: 800, color: '#0284c7' }}>
                    {timesheetSummary.weekOffCount + timesheetSummary.holidayCount}
                  </span>
                </div>

                <div style={{ padding: '0.85rem', borderRadius: '12px', background: 'var(--bg-surface)', border: '1px solid var(--border-light)', textAlign: 'center' }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', fontWeight: 600 }}>ABSENT</span>
                  <span style={{ fontSize: '1.35rem', fontWeight: 800, color: '#ef4444' }}>
                    {timesheetSummary.absentCount}
                  </span>
                </div>
              </div>

              {/* Status Guide & Instructions */}
              <div style={{
                background: 'var(--bg-surface)',
                borderRadius: '12px',
                padding: '0.75rem 1rem',
                border: '1px solid var(--border-light)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.5rem',
                fontSize: '0.75rem'
              }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.85rem' }}>
                  <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>Timesheet Key:</span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                    <span style={{ padding: '0.15rem 0.45rem', borderRadius: '4px', background: '#dcfce7', color: '#166534', fontWeight: 700 }}>P</span> Present (Duration + In/Out)
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                    <span style={{ padding: '0.15rem 0.45rem', borderRadius: '4px', background: '#ffedd5', color: '#9a3412', fontWeight: 700 }}>HD</span> Half Day
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                    <span style={{ padding: '0.15rem 0.45rem', borderRadius: '4px', background: '#f3e8ff', color: '#7e22ce', fontWeight: 700 }}>SL</span> Short Leave
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                    <span style={{ padding: '0.15rem 0.45rem', borderRadius: '4px', background: '#f1f5f9', color: '#475569', fontWeight: 700 }}>WO</span> Week Off
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                    <span style={{ padding: '0.15rem 0.45rem', borderRadius: '4px', background: '#e0f2fe', color: '#0369a1', fontWeight: 700 }}>H</span> Holiday
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                    <span style={{ padding: '0.15rem 0.45rem', borderRadius: '4px', background: '#fee2e2', color: '#991b1b', fontWeight: 700 }}>A</span> Absent
                  </span>
                </div>
                <div style={{ color: 'var(--text-secondary)', fontSize: '0.72rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <Sparkles size={13} color="var(--accent-color)" />
                  <span>Har date column mein <strong>In &amp; Out Punch Timestamps</strong> aur <strong>Daily Duration</strong> display ho raha hai. Kisi bhi date cell par click karke direct <strong>Sahi Karein</strong> (Punch Correction) modal open karein.</span>
                </div>
              </div>

              {/* Columnar Monthly Timesheet Grid Table Card */}
              <div className="card" style={{ padding: '1.25rem', background: 'var(--bg-surface)', borderRadius: '16px', border: '1px solid var(--border-light)' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.85rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <Clock size={18} color="var(--accent-color)" />
                    <h3 style={{ fontSize: '0.95rem', fontWeight: 700, margin: 0, color: 'var(--text-primary)' }}>
                      All-Employee Columnar Monthly Timesheet ({new Date(matrixYear, matrixMonth - 1, 1).toLocaleString('en-US', { month: 'long' })} {matrixYear})
                    </h3>
                    <span style={{ fontSize: '0.75rem', padding: '0.15rem 0.5rem', borderRadius: '20px', background: 'rgba(37,99,235,0.08)', color: 'var(--accent-color)', fontWeight: 600 }}>
                      Days {monthlyMatrixData?.startDay || 1} to {monthlyMatrixData?.endDay || monthlyMatrixData?.daysInMonth || 15}
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                      Showing <strong>{timesheetRows.length === 0 ? 0 : (timesheetPage - 1) * (timesheetPageSize === -1 ? timesheetRows.length : timesheetPageSize) + 1}</strong> to <strong>{timesheetPageSize === -1 ? timesheetRows.length : Math.min(timesheetPage * timesheetPageSize, timesheetRows.length)}</strong> of <strong>{timesheetRows.length}</strong> staff
                    </span>
                    <select
                      value={timesheetPageSize}
                      onChange={(e) => {
                        setTimesheetPageSize(parseInt(e.target.value, 10));
                        setTimesheetPage(1);
                      }}
                      style={{
                        padding: '0.3rem 0.5rem',
                        borderRadius: '6px',
                        border: '1px solid var(--border-light)',
                        background: 'var(--bg-primary)',
                        color: 'var(--text-primary)',
                        fontSize: '0.78rem',
                        outline: 'none'
                      }}
                    >
                      <option value={25}>25 / page</option>
                      <option value={50}>50 / page</option>
                      <option value={100}>100 / page</option>
                      <option value={-1}>All staff</option>
                    </select>
                  </div>
                </div>

                <div style={{ overflowX: 'auto', borderRadius: '10px', border: '1px solid var(--border-light)', maxHeight: '680px', overflowY: 'auto' }}>
                  <table style={{ width: '100%', minWidth: '100%', borderCollapse: 'collapse', textAlign: 'center', fontSize: '0.78rem' }}>
                    <thead style={{ position: 'sticky', top: 0, zIndex: 3, background: 'var(--bg-primary)' }}>
                      <tr style={{ borderBottom: '2px solid var(--border-light)', color: 'var(--text-secondary)' }}>
                        <th style={{ padding: '0.65rem 0.75rem', fontWeight: 700, textAlign: 'left', minWidth: '85px', position: 'sticky', left: 0, background: 'var(--bg-primary)', zIndex: 4 }}>Emp ID</th>
                        <th style={{ padding: '0.65rem 0.75rem', fontWeight: 700, textAlign: 'left', minWidth: '175px', position: 'sticky', left: '85px', background: 'var(--bg-primary)', zIndex: 4 }}>Employee Name</th>
                        <th style={{ padding: '0.65rem 0.75rem', fontWeight: 700, textAlign: 'left', minWidth: '95px' }}>Dept</th>

                        {/* Date Columns (1 to 30 or selected period) */}
                        {(monthlyMatrixData?.monthDates || []).map(d => (
                          <th 
                            key={d.dateStr} 
                            style={{
                              padding: '0.45rem 0.35rem',
                              fontWeight: 700,
                              minWidth: '96px',
                              maxWidth: '120px',
                              background: d.isHoliday ? 'rgba(14, 165, 233, 0.12)' : (d.isSunday ? 'rgba(239, 68, 68, 0.08)' : 'var(--bg-primary)'),
                              color: d.isHoliday ? '#0284c7' : (d.isSunday ? '#dc2626' : 'var(--text-primary)'),
                              borderLeft: '1px solid var(--border-light)'
                            }}
                            title={d.isHoliday ? `Official Holiday: ${d.holidayName}` : (d.isSunday ? 'Sunday Week Off' : d.dateStr)}
                          >
                            <div style={{ fontSize: '0.82rem' }}>Day {d.dayNumber}</div>
                            <div style={{ fontSize: '0.68rem', fontWeight: 600, color: d.isHoliday ? '#0284c7' : (d.isSunday ? '#dc2626' : 'var(--text-secondary)') }}>
                              {d.dayNameShort} • {d.dateStr?.slice(5)}
                            </div>
                          </th>
                        ))}

                        {/* Summary Column Headers */}
                        <th style={{ padding: '0.65rem 0.75rem', fontWeight: 800, color: '#2563eb', borderLeft: '2px solid var(--border-light)', minWidth: '85px', background: 'rgba(37, 99, 235, 0.06)' }}>Total Hours</th>
                        <th style={{ padding: '0.65rem 0.5rem', fontWeight: 700, color: '#16a34a', minWidth: '65px' }}>Present</th>
                        <th style={{ padding: '0.65rem 0.5rem', fontWeight: 700, color: '#0284c7', minWidth: '75px' }}>Avg/Day</th>
                      </tr>
                    </thead>
                    <tbody>
                      {loadingMonthlyMatrix ? (
                        <tr>
                          <td colSpan={(monthlyMatrixData?.monthDates?.length || 30) + 6} style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
                              <RefreshCw size={18} className="animate-spin" color="var(--accent-color)" />
                              <span>Loading monthly timesheet data...</span>
                            </div>
                          </td>
                        </tr>
                      ) : paginatedTimesheetRows.length === 0 ? (
                        <tr>
                          <td colSpan={(monthlyMatrixData?.monthDates?.length || 30) + 6} style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
                            No timesheet records found for {matrixMonth}/{matrixYear}.
                          </td>
                        </tr>
                      ) : (
                        paginatedTimesheetRows.map((row, idx) => {
                          const avgDailyHours = (row.summary?.totalMinutesWorked && row.summary?.totalPresent)
                            ? formatMinutesToHours(Math.round(row.summary.totalMinutesWorked / row.summary.totalPresent))
                            : '0h';

                          return (
                            <tr 
                              key={row.email || idx} 
                              style={{ 
                                borderBottom: '1px solid var(--border-light)', 
                                backgroundColor: idx % 2 === 0 ? 'transparent' : 'var(--table-alt-row, rgba(0,0,0,0.01))' 
                              }}
                            >
                              <td style={{ padding: '0.55rem 0.75rem', fontWeight: 700, color: 'var(--accent-color)', fontFamily: 'inherit', letterSpacing: '0.02em', textAlign: 'left', position: 'sticky', left: 0, background: 'var(--bg-surface)', zIndex: 2 }}>
                                {row.emp_id || '—'}
                              </td>
                              <td style={{ padding: '0.55rem 0.75rem', fontWeight: 600, textAlign: 'left', position: 'sticky', left: '85px', background: 'var(--bg-surface)', zIndex: 2, minWidth: '175px' }}>
                                <div style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '170px' }} title={row.emp_name}>
                                  {row.emp_name}
                                </div>
                                <div style={{ fontSize: '0.68rem', color: 'var(--text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '170px' }}>
                                  {row.email}
                                </div>
                              </td>
                              <td style={{ padding: '0.55rem 0.75rem', color: 'var(--text-secondary)', textAlign: 'left' }}>
                                {row.department}
                              </td>

                              {/* Day Columns (Column-wise In/Out + Duration Cell) */}
                              {(row.days || []).map((day, dIdx) => {
                                const cellDateStr = day.dateStr || monthlyMatrixData?.monthDates?.[dIdx]?.dateStr || '';
                                let cellBg = 'transparent';
                                let cellBorder = 'var(--border-light)';
                                let tagBg = '#f1f5f9';
                                let tagColor = '#475569';
                                const minutes = day.record?.total_working_minutes || 0;
                                const inTimeFormatted = formatPunchTime(day.record?.in_time);
                                const outTimeFormatted = formatPunchTime(day.record?.out_time);

                                if (day.code === 'P') {
                                  cellBg = 'rgba(22, 163, 74, 0.06)';
                                  cellBorder = '#bbf7d0';
                                  tagBg = '#dcfce7';
                                  tagColor = '#166534';
                                } else if (day.code === 'HD') {
                                  cellBg = 'rgba(234, 88, 12, 0.06)';
                                  cellBorder = '#fed7aa';
                                  tagBg = '#ffedd5';
                                  tagColor = '#9a3412';
                                } else if (typeof day.code === 'string' && day.code.startsWith('SL')) {
                                  cellBg = 'rgba(126, 34, 206, 0.06)';
                                  cellBorder = '#e9d5ff';
                                  tagBg = '#f3e8ff';
                                  tagColor = '#7e22ce';
                                } else if (day.code === 'PR' || day.code === 'R') {
                                  cellBg = 'rgba(55, 48, 163, 0.06)';
                                  cellBorder = '#c7d2fe';
                                  tagBg = '#e0e7ff';
                                  tagColor = '#3730a3';
                                } else if (day.code === 'WO' || day.code === 'WO-P') {
                                  cellBg = 'rgba(71, 85, 105, 0.04)';
                                  cellBorder = '#e2e8f0';
                                  tagBg = '#f1f5f9';
                                  tagColor = '#475569';
                                } else if (day.code === 'H' || day.code === 'H-P') {
                                  cellBg = 'rgba(2, 132, 199, 0.06)';
                                  cellBorder = '#bae6fd';
                                  tagBg = '#e0f2fe';
                                  tagColor = '#0369a1';
                                } else if (day.code === 'A') {
                                  cellBg = 'rgba(239, 68, 68, 0.05)';
                                  cellBorder = '#fecaca';
                                  tagBg = '#fee2e2';
                                  tagColor = '#991b1b';
                                }

                                const isClickable = (isAdmin || isHodOrManager) && day.code !== '—' && Boolean(cellDateStr);

                                return (
                                  <td 
                                    key={cellDateStr || dIdx} 
                                    style={{
                                      padding: '0.35rem 0.25rem',
                                      borderLeft: '1px solid var(--border-light)',
                                      minWidth: '96px',
                                      maxWidth: '120px',
                                      verticalAlign: 'middle'
                                    }}
                                  >
                                    <div
                                      onClick={() => {
                                        if (!isClickable) return;
                                        handleOpenDirectCorrectionModal({
                                          id: day.record?.id || null,
                                          emp_id: row.emp_id,
                                          emp_code: row.emp_code || row.emp_id || '',
                                          emp_name: row.emp_name,
                                          email: row.email,
                                          department: row.department,
                                          attendance_date: cellDateStr,
                                          in_time: day.record?.in_time,
                                          out_time: day.record?.out_time,
                                          status: day.code === 'A' ? 'PRESENT' : (day.record?.status || (day.code === 'P' ? 'PRESENT' : day.code)),
                                          is_regularized: day.code === 'A' ? true : day.record?.is_regularized,
                                          remarks: day.record?.remarks || (day.code === 'A' ? 'Manual Attendance by Admin/HOD' : '')
                                        });
                                      }}
                                      style={{
                                        padding: '0.35rem 0.3rem',
                                        borderRadius: '8px',
                                        background: cellBg,
                                        border: `1px solid ${cellBorder}`,
                                        textAlign: 'center',
                                        cursor: isClickable ? 'pointer' : 'default',
                                        transition: 'all 0.15s ease'
                                      }}
                                      title={`Date: ${cellDateStr || '—'}\nIn: ${inTimeFormatted || '—'}\nOut: ${outTimeFormatted || (day.record?.in_time ? 'Working...' : '—')}\nDuration: ${minutes > 0 ? formatMinutesToHours(minutes) : (day.record?.in_time ? '0h' : '0h')}\nStatus: ${day.label || day.code}${isClickable ? '\n(Click to correct punch)' : ''}`}
                                    >
                                      {/* Line 1: Code Tag + Working Hours */}
                                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.25rem', fontSize: '0.72rem', fontWeight: 700 }}>
                                        <span style={{ fontSize: '0.65rem', padding: '0.05rem 0.25rem', borderRadius: '4px', background: tagBg, color: tagColor }}>
                                          {day.code}
                                        </span>
                                        <span style={{ color: minutes > 0 ? (minutes >= 480 ? '#166534' : '#9a3412') : 'inherit' }}>
                                          {minutes > 0 
                                            ? formatMinutesToHours(minutes) 
                                            : (day.code === 'WO' ? 'Week Off' : (day.code === 'H' ? 'Holiday' : (day.code === 'A' ? '0h' : '—')))}
                                        </span>
                                      </div>

                                      {/* Line 2: In - Out Timestamps */}
                                      <div style={{ fontSize: '0.65rem', marginTop: '0.15rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                        {inTimeFormatted ? (
                                          <>
                                            <span style={{ color: '#16a34a', fontWeight: 600 }}>{inTimeFormatted}</span>
                                            <span style={{ margin: '0 0.15rem', color: 'var(--text-secondary)' }}>-</span>
                                            <span style={{ color: outTimeFormatted ? '#2563eb' : '#ea580c', fontWeight: 600 }}>
                                              {outTimeFormatted || 'Work...'}
                                            </span>
                                          </>
                                        ) : (
                                          <span style={{ color: 'var(--text-secondary)', opacity: 0.6 }}>
                                            {day.code === 'WO' ? 'Sunday' : (day.code === 'H' ? 'Holiday' : 'No Punch')}
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  </td>
                                );
                              })}

                              {/* Summary Columns */}
                              <td style={{ padding: '0.55rem 0.75rem', fontWeight: 800, color: '#2563eb', background: 'rgba(37, 99, 235, 0.06)', borderLeft: '2px solid var(--border-light)', fontSize: '0.8rem', whiteSpace: 'nowrap' }}>
                                {row.summary?.totalHoursFormatted || '0h'}
                              </td>
                              <td style={{ padding: '0.55rem 0.5rem', fontWeight: 700, color: '#16a34a', fontSize: '0.82rem' }}>
                                {row.summary?.totalPresent || 0}
                              </td>
                              <td style={{ padding: '0.55rem 0.5rem', fontWeight: 700, color: '#0284c7', fontSize: '0.78rem', whiteSpace: 'nowrap' }}>
                                {avgDailyHours}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Columnar Timesheet Pagination Controls */}
                {timesheetRows.length > 0 && timesheetPageSize !== -1 && (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '1rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                    <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                      Page <strong>{timesheetPage}</strong> of <strong>{Math.ceil(timesheetRows.length / timesheetPageSize)}</strong> ({timesheetRows.length} total staff)
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                      <button
                        type="button"
                        disabled={timesheetPage <= 1}
                        onClick={() => setTimesheetPage(p => Math.max(1, p - 1))}
                        style={{
                          padding: '0.35rem 0.75rem',
                          borderRadius: '6px',
                          border: '1px solid var(--border-light)',
                          background: 'var(--bg-primary)',
                          color: timesheetPage <= 1 ? 'var(--text-secondary)' : 'var(--text-primary)',
                          cursor: timesheetPage <= 1 ? 'not-allowed' : 'pointer',
                          fontSize: '0.78rem',
                          opacity: timesheetPage <= 1 ? 0.5 : 1
                        }}
                      >
                        Previous
                      </button>
                      <button
                        type="button"
                        disabled={timesheetPage >= Math.ceil(timesheetRows.length / timesheetPageSize)}
                        onClick={() => setTimesheetPage(p => p + 1)}
                        style={{
                          padding: '0.35rem 0.75rem',
                          borderRadius: '6px',
                          border: '1px solid var(--border-light)',
                          background: 'var(--bg-primary)',
                          color: timesheetPage >= Math.ceil(timesheetRows.length / timesheetPageSize) ? 'var(--text-secondary)' : 'var(--text-primary)',
                          cursor: timesheetPage >= Math.ceil(timesheetRows.length / timesheetPageSize) ? 'not-allowed' : 'pointer',
                          fontSize: '0.78rem',
                          opacity: timesheetPage >= Math.ceil(timesheetRows.length / timesheetPageSize) ? 0.5 : 1
                        }}
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

        </div>
      )}

      {/* ========================================================================================= */}
      {/* ========================================================================================= */}
      {/* TAB 6: SHIFT RULES */}
      {/* ========================================================================================= */}
      {activeTab === 'shift_rules' && visibleTabs.some(t => t.id === 'shift_rules') && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          
          {/* Header Banner with Multi-Tenant & Branch Selectors */}
          <div className="card" style={{
            padding: '1.5rem',
            background: 'linear-gradient(135deg, var(--bg-surface) 0%, rgba(37, 99, 235, 0.08) 100%)',
            border: '1px solid var(--border-light)',
            borderRadius: '16px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '1rem'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
              <div style={{
                width: '48px',
                height: '48px',
                borderRadius: '12px',
                background: 'var(--accent-color)',
                color: '#ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '0 4px 12px rgba(37, 99, 235, 0.3)'
              }}>
                <BookOpen size={26} />
              </div>
              <div>
                <h2 style={{ fontSize: '1.3rem', fontWeight: 800, margin: 0, color: 'var(--text-primary)' }}>
                  Official Shift Policy & Attendance Rules
                </h2>
                <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', margin: '0.2rem 0 0 0' }}>
                  {tenantShiftPolicy?.company_name || selectedShiftPolicyCompany} Enterprise Guidelines • {selectedShiftPolicyBranch}
                </p>
              </div>
            </div>

            {/* Tenant, Branch & Admin Controls */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
              {/* Company Selector for Master Admin / Locked Badge for Tenant Admin */}
              {isMasterAdmin ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <Building size={15} style={{ color: 'var(--text-secondary)' }} />
                  <select
                    value={selectedShiftPolicyCompany}
                    onChange={(e) => {
                      setSelectedShiftPolicyCompany(e.target.value);
                      setSelectedShiftPolicyBranch('All Branches');
                      setActiveShiftIndex(0);
                    }}
                    style={{
                      padding: '0.45rem 0.75rem',
                      borderRadius: '8px',
                      border: '1px solid var(--border-light)',
                      background: 'var(--bg-primary)',
                      color: 'var(--text-primary)',
                      fontSize: '0.82rem',
                      fontWeight: 600,
                      outline: 'none'
                    }}
                    title="Select Company / Tenant"
                  >
                    <option value="New Swan Group">New Swan Group</option>
                    <option value="SuPuja Creations">SuPuja Creations</option>
                    <option value="Testing New Swan Group">Testing New Swan Group</option>
                  </select>
                </div>
              ) : (
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  padding: '0.45rem 0.75rem',
                  borderRadius: '8px',
                  border: '1px solid var(--border-light)',
                  background: 'var(--bg-primary)',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  color: 'var(--text-primary)'
                }} title="Company Workspace">
                  <Building size={15} style={{ color: 'var(--accent-color, #2563eb)' }} />
                  <span>{resolvedWorkspaceCompany || selectedShiftPolicyCompany} ({resolvedTenantCode})</span>
                </div>
              )}

              {/* Branch / Plant Selector */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                <MapPin size={15} style={{ color: 'var(--text-secondary)' }} />
                <select
                  value={selectedShiftPolicyBranch}
                  onChange={(e) => {
                    setSelectedShiftPolicyBranch(e.target.value);
                    setActiveShiftIndex(0);
                  }}
                  style={{
                    padding: '0.45rem 0.75rem',
                    borderRadius: '8px',
                    border: '1px solid var(--border-light)',
                    background: 'var(--bg-primary)',
                    color: 'var(--text-primary)',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    outline: 'none'
                  }}
                  title="Select Branch / Plant"
                >
                  {(effectiveBranchAccess?.isAllBranches || isAdmin || isMasterAdmin || scopedPolicyBranches.length > 1) && (
                    <option value="All Branches">All Branches (Default)</option>
                  )}
                  {scopedPolicyBranches.map((b) => {
                    const bName = typeof b === 'string' ? b : (b.name || b.branch_name || b.code);
                    const bCode = b?.branch_code || b?.id || '';
                    return (
                      <option key={b.id || bName} value={bName}>
                        {bCode ? `${bCode} — ` : ''}{bName}
                      </option>
                    );
                  })}
                </select>
              </div>

              {/* Configure Shifts Button (Admin / Master Admin) */}
              {(isAdmin || isMasterAdmin) && (
                <button
                  type="button"
                  onClick={handleOpenShiftConfig}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.4rem',
                    padding: '0.45rem 0.85rem',
                    borderRadius: '8px',
                    border: 'none',
                    background: 'var(--accent-color)',
                    color: '#ffffff',
                    fontSize: '0.82rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    boxShadow: '0 2px 6px rgba(37,99,235,0.25)'
                  }}
                  title="Configure Shift Timings & Quotas"
                >
                  <Settings size={15} /> Configure Shifts
                </button>
              )}

              <span style={{ fontSize: '0.8rem', padding: '0.35rem 0.85rem', borderRadius: '20px', background: 'rgba(22, 163, 74, 0.15)', color: '#16a34a', fontWeight: 700, border: '1px solid rgba(22, 163, 74, 0.3)' }}>
                ✅ Active Policy {tenantShiftPolicy?.policy_version || 'v2.4'}
              </span>
            </div>
          </div>

          {/* Multi-Shift Selector Navigation Bar */}
          {activeShiftsList.length > 1 && (
            <div className="card" style={{
              padding: '0.75rem 1rem',
              background: 'var(--bg-surface)',
              borderRadius: '12px',
              border: '1px solid var(--border-light)',
              display: 'flex',
              alignItems: 'center',
              gap: '0.6rem',
              flexWrap: 'wrap'
            }}>
              <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
                Configured Shifts ({activeShiftsList.length}):
              </span>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                {activeShiftsList.map((shift, idx) => (
                  <button
                    key={shift.id || idx}
                    type="button"
                    onClick={() => setActiveShiftIndex(idx)}
                    style={{
                      padding: '0.4rem 0.85rem',
                      borderRadius: '8px',
                      border: activeShiftIndex === idx ? '1px solid var(--accent-color)' : '1px solid var(--border-light)',
                      background: activeShiftIndex === idx ? 'var(--accent-color)' : 'var(--bg-primary)',
                      color: activeShiftIndex === idx ? '#ffffff' : 'var(--text-primary)',
                      fontSize: '0.82rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.35rem'
                    }}
                  >
                    <span>{shift.shift_name}</span>
                    <span style={{ opacity: 0.85, fontSize: '0.74rem', fontWeight: 500 }}>
                      ({formatTime12h(shift.start_time)} – {formatTime12h(shift.end_time)})
                    </span>
                    {shift.is_default && (
                      <span style={{ fontSize: '0.68rem', padding: '0.1rem 0.35rem', borderRadius: '4px', background: activeShiftIndex === idx ? 'rgba(255,255,255,0.25)' : 'rgba(22,163,74,0.15)', color: activeShiftIndex === idx ? '#fff' : '#16a34a', fontWeight: 800 }}>
                        Default
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Grid Layout: Active Shift Timings & Short Leaves */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1.25rem' }}>
            
            {/* Card 1: Shift Hours */}
            <div className="card" style={{ padding: '1.5rem', background: 'var(--bg-surface)', border: '1px solid var(--border-light)', borderRadius: '16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                  <Clock style={{ color: 'var(--accent-color)' }} size={20} />
                  <h3 style={{ fontSize: '1.05rem', fontWeight: 700, margin: 0 }}>
                    {currentShift.shift_name || 'Regular Shift'} Timings
                  </h3>
                </div>
                {currentShift.is_default && (
                  <span style={{ fontSize: '0.75rem', padding: '0.2rem 0.55rem', borderRadius: '12px', background: 'rgba(37,99,235,0.1)', color: 'var(--accent-color)', fontWeight: 700 }}>
                    Primary Shift
                  </span>
                )}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.75rem 1rem', background: 'var(--bg-primary)', borderRadius: '10px', border: '1px solid var(--border-light)' }}>
                  <div>
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', textTransform: 'uppercase', fontWeight: 600 }}>Shift Start Time</span>
                    <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#16a34a' }}>
                      {formatTime12h(currentShift.start_time)}
                    </div>
                  </div>
                  <ArrowRight size={18} style={{ color: 'var(--text-secondary)' }} />
                  <div>
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', textTransform: 'uppercase', fontWeight: 600 }}>Shift End Time</span>
                    <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#2563eb' }}>
                      {formatTime12h(currentShift.end_time)}
                    </div>
                  </div>
                </div>

                <div style={{ padding: '0.75rem 1rem', background: 'rgba(22, 163, 74, 0.08)', borderRadius: '10px', border: '1px solid rgba(22, 163, 74, 0.25)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', color: '#16a34a', fontWeight: 700, fontSize: '0.85rem' }}>
                    <Sparkles size={15} /> {currentShift.grace_minutes ?? 5}-Minute Morning Grace Period
                  </div>
                  <p style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', margin: '0.25rem 0 0 0', lineHeight: 1.4 }}>
                    Punching in within <strong>{currentShift.grace_minutes ?? 5} minutes</strong> of shift start time ({formatTime12h(currentShift.start_time)}) is marked as <strong>Present (0 deduction)</strong>. No short leave is consumed.
                  </p>
                </div>
              </div>
            </div>

            {/* Card 2: Monthly Short Leave Quota */}
            <div className="card" style={{ padding: '1.5rem', background: 'var(--bg-surface)', border: '1px solid var(--border-light)', borderRadius: '16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                  <Calendar style={{ color: '#d97706' }} size={20} />
                  <h3 style={{ fontSize: '1.05rem', fontWeight: 700, margin: 0 }}>Monthly Short Leaves</h3>
                </div>
                <span style={{ fontSize: '0.78rem', padding: '0.2rem 0.6rem', borderRadius: '12px', background: '#fef3c7', color: '#b45309', fontWeight: 800 }}>
                  Total: {Number(currentShift.short_leave_1_quota ?? 2) + Number(currentShift.short_leave_2_quota ?? 2)} / Month
                </span>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                {/* Short Leave 1 */}
                <div style={{ padding: '0.75rem 1rem', background: 'var(--bg-primary)', borderRadius: '10px', border: '1px solid var(--border-light)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                      {currentShift.short_leave_1_name || '20-Minute Short Leave'}
                    </span>
                    <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#2563eb', background: 'rgba(37,99,235,0.1)', padding: '0.15rem 0.5rem', borderRadius: '6px' }}>
                      Quota: {currentShift.short_leave_1_quota ?? 2} Allowed
                    </span>
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.35rem', lineHeight: 1.4 }}>
                    • Duration Allowance: <strong>{currentShift.short_leave_1_minutes ?? 20} Minutes</strong><br />
                    • Permitted for morning late arrivals or evening early departures.
                  </div>
                </div>

                {/* Short Leave 2 */}
                <div style={{ padding: '0.75rem 1rem', background: 'var(--bg-primary)', borderRadius: '10px', border: '1px solid var(--border-light)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                      {currentShift.short_leave_2_name || '2-Hour Short Leave'}
                    </span>
                    <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#7e22ce', background: 'rgba(126,34,206,0.1)', padding: '0.15rem 0.5rem', borderRadius: '6px' }}>
                      Quota: {currentShift.short_leave_2_quota ?? 2} Allowed
                    </span>
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.35rem', lineHeight: 1.4 }}>
                    • Duration Allowance: <strong>{currentShift.short_leave_2_minutes ?? 120} Minutes</strong><br />
                    • Permitted for emergency doctor visits or official external duties.
                  </div>
                </div>
              </div>
            </div>

          </div>

          {/* Configured Shifts Master Table (Interactive Column Resizing & Multi-Shift Overview) */}
          <div className="card" style={{ padding: '1.5rem', background: 'var(--bg-surface)', border: '1px solid var(--border-light)', borderRadius: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.75rem' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                  <FileSpreadsheet style={{ color: 'var(--accent-color)' }} size={20} />
                  <h3 style={{ fontSize: '1.1rem', fontWeight: 800, margin: 0, color: 'var(--text-primary)' }}>
                    Configured Shifts Master Table
                  </h3>
                  <span style={{ fontSize: '0.75rem', padding: '0.2rem 0.6rem', borderRadius: '12px', background: 'rgba(37,99,235,0.1)', color: 'var(--accent-color)', fontWeight: 700 }}>
                    {activeShiftsList.length} {activeShiftsList.length === 1 ? 'Shift' : 'Shifts'} Registered
                  </span>
                </div>
                <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: '0.25rem 0 0 0' }}>
                  {tenantShiftPolicy?.company_name || selectedShiftPolicyCompany} • Plant: {selectedShiftPolicyBranch}. Click any row to view its penalty matrix or click Edit to modify.
                </p>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginLeft: 'auto', flexShrink: 0, justifyContent: 'flex-end' }}>
                {(isAdmin || isMasterAdmin) && (
                  <button
                    type="button"
                    onClick={() => handleOpenShiftConfig()}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.4rem',
                      padding: '0.45rem 0.85rem',
                      borderRadius: '8px',
                      border: '1px solid var(--accent-color)',
                      background: 'rgba(37, 99, 235, 0.08)',
                      color: 'var(--accent-color)',
                      fontSize: '0.82rem',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                    title="Add or Edit Shifts"
                  >
                    <Plus size={15} /> Add / Manage Shifts
                  </button>
                )}
              </div>
            </div>

            <div style={{ overflowX: 'auto', border: '1px solid var(--border-light)', borderRadius: '10px' }}>
              <MobileTableView id="Attendance/AttendanceModule-ShiftsMaster" view={shiftViewMode} hideToggle={true}>
                <table style={{ width: '100%', minWidth: `${getShiftTotalWidth()}px`, borderCollapse: 'collapse', fontSize: '0.83rem' }}>
                  <thead>
                    <tr style={{ background: 'var(--bg-primary)', borderBottom: '2px solid var(--border-light)', textAlign: 'left' }}>
                      <th style={{ width: `${shiftColWidths.code}px`, padding: '0.75rem 0.85rem', fontWeight: 700, position: 'relative', boxSizing: 'border-box' }}>
                        <span>Shift Code</span>
                        <ColumnResizer colKey="code" isResizing={shiftResizingCol === 'code'} onResizeStart={handleShiftResizeStart} onReset={resetShiftColWidth} />
                      </th>
                      <th style={{ width: `${shiftColWidths.shift_name}px`, padding: '0.75rem 0.85rem', fontWeight: 700, position: 'relative', boxSizing: 'border-box' }}>
                        <span>Shift Name</span>
                        <ColumnResizer colKey="shift_name" isResizing={shiftResizingCol === 'shift_name'} onResizeStart={handleShiftResizeStart} onReset={resetShiftColWidth} />
                      </th>
                      <th style={{ width: `${shiftColWidths.timings}px`, padding: '0.75rem 0.85rem', fontWeight: 700, position: 'relative', boxSizing: 'border-box' }}>
                        <span>Timings (Start – End)</span>
                        <ColumnResizer colKey="timings" isResizing={shiftResizingCol === 'timings'} onResizeStart={handleShiftResizeStart} onReset={resetShiftColWidth} />
                      </th>
                      <th style={{ width: `${shiftColWidths.grace}px`, padding: '0.75rem 0.85rem', fontWeight: 700, position: 'relative', boxSizing: 'border-box' }}>
                        <span>Grace Period</span>
                        <ColumnResizer colKey="grace" isResizing={shiftResizingCol === 'grace'} onResizeStart={handleShiftResizeStart} onReset={resetShiftColWidth} />
                      </th>
                      <th style={{ width: `${shiftColWidths.short_leave_1}px`, padding: '0.75rem 0.85rem', fontWeight: 700, position: 'relative', boxSizing: 'border-box' }}>
                        <span>Short Leave 1</span>
                        <ColumnResizer colKey="short_leave_1" isResizing={shiftResizingCol === 'short_leave_1'} onResizeStart={handleShiftResizeStart} onReset={resetShiftColWidth} />
                      </th>
                      <th style={{ width: `${shiftColWidths.short_leave_2}px`, padding: '0.75rem 0.85rem', fontWeight: 700, position: 'relative', boxSizing: 'border-box' }}>
                        <span>Short Leave 2</span>
                        <ColumnResizer colKey="short_leave_2" isResizing={shiftResizingCol === 'short_leave_2'} onResizeStart={handleShiftResizeStart} onReset={resetShiftColWidth} />
                      </th>
                      <th style={{ width: `${shiftColWidths.min_hours}px`, padding: '0.75rem 0.85rem', fontWeight: 700, position: 'relative', boxSizing: 'border-box' }}>
                        <span>Min Work Mins</span>
                        <ColumnResizer colKey="min_hours" isResizing={shiftResizingCol === 'min_hours'} onResizeStart={handleShiftResizeStart} onReset={resetShiftColWidth} />
                      </th>
                      <th style={{ width: `${shiftColWidths.status}px`, padding: '0.75rem 0.85rem', fontWeight: 700, position: 'relative', boxSizing: 'border-box' }}>
                        <span>Default Status</span>
                        <ColumnResizer colKey="status" isResizing={shiftResizingCol === 'status'} onResizeStart={handleShiftResizeStart} onReset={resetShiftColWidth} />
                      </th>
                      <th style={{ width: `${shiftColWidths.actions}px`, padding: '0.75rem 0.85rem', fontWeight: 700, position: 'relative', boxSizing: 'border-box' }}>
                        <span>Action</span>
                        <ColumnResizer colKey="actions" isResizing={shiftResizingCol === 'actions'} onResizeStart={handleShiftResizeStart} onReset={resetShiftColWidth} />
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeShiftsList.map((shift, idx) => {
                      const isSelected = activeShiftIndex === idx;
                      return (
                        <tr
                          key={shift.id || idx}
                          onClick={() => setActiveShiftIndex(idx)}
                          style={{
                            borderBottom: '1px solid var(--border-light)',
                            background: isSelected ? 'rgba(37, 99, 235, 0.08)' : 'transparent',
                            cursor: 'pointer',
                            transition: 'background 0.15s'
                          }}
                        >
                          <td style={{ padding: '0.75rem 0.85rem' }}>
                            <span style={{
                              fontFamily: 'monospace',
                              fontWeight: 700,
                              fontSize: '0.78rem',
                              padding: '0.2rem 0.45rem',
                              borderRadius: '4px',
                              background: 'var(--bg-primary)',
                              border: '1px solid var(--border-light)',
                              color: 'var(--text-primary)'
                            }}>
                              {shift.shift_code || `SHIFT_${idx + 1}`}
                            </span>
                          </td>
                          <td style={{ padding: '0.75rem 0.85rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                              <span>{shift.shift_name}</span>
                              {shift.is_default && (
                                <span style={{ fontSize: '0.68rem', padding: '0.1rem 0.4rem', borderRadius: '10px', background: 'rgba(22,163,74,0.15)', color: '#16a34a', fontWeight: 800 }}>
                                  Default
                                </span>
                              )}
                            </div>
                          </td>
                          <td style={{ padding: '0.75rem 0.85rem' }}>
                            <span style={{ fontWeight: 700, color: '#2563eb' }}>
                              {formatTime12h(shift.start_time)}
                            </span>
                            <span style={{ margin: '0 0.35rem', color: 'var(--text-secondary)' }}>–</span>
                            <span style={{ fontWeight: 700, color: '#16a34a' }}>
                              {formatTime12h(shift.end_time)}
                            </span>
                          </td>
                          <td style={{ padding: '0.75rem 0.85rem', fontWeight: 600 }}>
                            {shift.grace_minutes ?? 5} Mins
                          </td>
                          <td style={{ padding: '0.75rem 0.85rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                            <strong style={{ color: 'var(--text-primary)' }}>{shift.short_leave_1_minutes ?? 20}m</strong> ({shift.short_leave_1_quota ?? 2}/mo)
                          </td>
                          <td style={{ padding: '0.75rem 0.85rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                            <strong style={{ color: 'var(--text-primary)' }}>{shift.short_leave_2_minutes ?? 120}m</strong> ({shift.short_leave_2_quota ?? 2}/mo)
                          </td>
                          <td style={{ padding: '0.75rem 0.85rem', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                            Half: {shift.min_half_day_minutes ?? 270}m • Full: {shift.min_full_day_minutes ?? 450}m
                          </td>
                          <td style={{ padding: '0.75rem 0.85rem' }}>
                            {shift.is_default ? (
                              <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#16a34a' }}>✅ Primary Default</span>
                            ) : (
                              <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Alternative</span>
                            )}
                          </td>
                          <td style={{ padding: '0.75rem 0.85rem' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveShiftIndex(idx);
                                }}
                                style={{
                                  padding: '0.3rem 0.6rem',
                                  borderRadius: '6px',
                                  border: isSelected ? '1px solid var(--accent-color)' : '1px solid var(--border-light)',
                                  background: isSelected ? 'var(--accent-color)' : 'var(--bg-primary)',
                                  color: isSelected ? '#ffffff' : 'var(--text-primary)',
                                  fontSize: '0.74rem',
                                  fontWeight: 700,
                                  cursor: 'pointer'
                                }}
                              >
                                {isSelected ? 'Viewing' : 'Select'}
                              </button>
                              {(isAdmin || isMasterAdmin) && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleOpenShiftConfig(idx);
                                  }}
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '0.25rem',
                                    padding: '0.3rem 0.6rem',
                                    borderRadius: '6px',
                                    border: '1px solid var(--border-light)',
                                    background: 'var(--bg-surface)',
                                    color: 'var(--text-primary)',
                                    fontSize: '0.74rem',
                                    fontWeight: 700,
                                    cursor: 'pointer'
                                  }}
                                  title="Edit Shift"
                                >
                                  <Edit2 size={12} /> Edit
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </MobileTableView>
            </div>
          </div>

          {/* Rules Matrix & Penalties Table */}

          <div className="card" style={{ padding: '1.5rem', background: 'var(--bg-surface)', border: '1px solid var(--border-light)', borderRadius: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.5rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                <AlertTriangle style={{ color: '#ea580c' }} size={20} />
                <h3 style={{ fontSize: '1.05rem', fontWeight: 700, margin: 0 }}>
                  Attendance Status & Penalty Evaluation Matrix ({currentShift.shift_name})
                </h3>
              </div>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontStyle: 'italic' }}>
                Evaluated against {formatTime12h(currentShift.start_time)} to {formatTime12h(currentShift.end_time)}
              </span>
            </div>

            <div style={{ overflowX: 'auto' }}>
              <MobileTableView id="Attendance/AttendanceModule-6" hideToggle={true}><table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.84rem' }}>
                <thead>
                  <tr style={{ background: 'var(--bg-primary)', borderBottom: '2px solid var(--border-light)', textAlign: 'left' }}>
                    <th style={{ padding: '0.75rem 1rem', fontWeight: 700 }}>Condition / Scenario</th>
                    <th style={{ padding: '0.75rem 1rem', fontWeight: 700 }}>Time Window / Threshold</th>
                    <th style={{ padding: '0.75rem 1rem', fontWeight: 700 }}>Resulting Status</th>
                    <th style={{ padding: '0.75rem 1rem', fontWeight: 700 }}>Payable Credit</th>
                  </tr>
                </thead>
                <tbody>
                  <tr style={{ borderBottom: '1px solid var(--border-light)' }}>
                    <td style={{ padding: '0.75rem 1rem', fontWeight: 600 }}>On-Time Arrival / Grace Period</td>
                    <td style={{ padding: '0.75rem 1rem', color: 'var(--text-secondary)' }}>Within {currentShift.grace_minutes ?? 5} mins of {formatTime12h(currentShift.start_time)}</td>
                    <td style={{ padding: '0.75rem 1rem' }}><span style={{ color: '#16a34a', fontWeight: 700 }}>✅ Present</span></td>
                    <td style={{ padding: '0.75rem 1rem', fontWeight: 700 }}>1.0 Day</td>
                  </tr>
                  <tr style={{ borderBottom: '1px solid var(--border-light)' }}>
                    <td style={{ padding: '0.75rem 1rem', fontWeight: 600 }}>{currentShift.short_leave_1_name || 'Short Leave 1'}</td>
                    <td style={{ padding: '0.75rem 1rem', color: 'var(--text-secondary)' }}>Within {currentShift.short_leave_1_minutes ?? 20} mins after grace period</td>
                    <td style={{ padding: '0.75rem 1rem' }}><span style={{ color: '#2563eb', fontWeight: 700 }}>🔵 Short Leave ({currentShift.short_leave_1_minutes ?? 20}M)</span></td>
                    <td style={{ padding: '0.75rem 1rem', fontWeight: 700 }}>1.0 Day</td>
                  </tr>
                  <tr style={{ borderBottom: '1px solid var(--border-light)' }}>
                    <td style={{ padding: '0.75rem 1rem', fontWeight: 600 }}>{currentShift.short_leave_2_name || 'Short Leave 2'}</td>
                    <td style={{ padding: '0.75rem 1rem', color: 'var(--text-secondary)' }}>Within {currentShift.short_leave_2_minutes ?? 120} mins of shift start</td>
                    <td style={{ padding: '0.75rem 1rem' }}><span style={{ color: '#7e22ce', fontWeight: 700 }}>🟣 Short Leave ({Math.round((currentShift.short_leave_2_minutes ?? 120) / 60)}H)</span></td>
                    <td style={{ padding: '0.75rem 1rem', fontWeight: 700 }}>1.0 Day</td>
                  </tr>
                  <tr style={{ borderBottom: '1px solid var(--border-light)', background: 'rgba(234, 88, 12, 0.04)' }}>
                    <td style={{ padding: '0.75rem 1rem', fontWeight: 600 }}>Late Arrival after Short Leave Cutoff</td>
                    <td style={{ padding: '0.75rem 1rem', color: 'var(--text-secondary)' }}>Beyond {currentShift.short_leave_2_minutes ?? 120} minutes</td>
                    <td style={{ padding: '0.75rem 1rem' }}><span style={{ color: '#ea580c', fontWeight: 700 }}>⚠️ Half Day</span></td>
                    <td style={{ padding: '0.75rem 1rem', fontWeight: 700, color: '#ea580c' }}>0.5 Day</td>
                  </tr>
                  <tr style={{ borderBottom: '1px solid var(--border-light)', background: 'rgba(234, 88, 12, 0.04)' }}>
                    <td style={{ padding: '0.75rem 1rem', fontWeight: 600 }}>Early Departure before Shift End</td>
                    <td style={{ padding: '0.75rem 1rem', color: 'var(--text-secondary)' }}>Before {formatTime12h(currentShift.end_time)} without approved leave</td>
                    <td style={{ padding: '0.75rem 1rem' }}><span style={{ color: '#ea580c', fontWeight: 700 }}>⚠️ Half Day</span></td>
                    <td style={{ padding: '0.75rem 1rem', fontWeight: 700, color: '#ea580c' }}>0.5 Day</td>
                  </tr>
                  <tr style={{ borderBottom: '1px solid var(--border-light)', background: 'rgba(239, 68, 68, 0.04)' }}>
                    <td style={{ padding: '0.75rem 1rem', fontWeight: 600 }}>Total Working Hours &lt; {Math.round(((currentShift.min_half_day_minutes ?? 270) / 60) * 10) / 10}h</td>
                    <td style={{ padding: '0.75rem 1rem', color: 'var(--text-secondary)' }}>Under {currentShift.min_half_day_minutes ?? 270} Total Minutes</td>
                    <td style={{ padding: '0.75rem 1rem' }}><span style={{ color: '#dc2626', fontWeight: 700 }}>❌ Absent</span></td>
                    <td style={{ padding: '0.75rem 1rem', fontWeight: 700, color: '#dc2626' }}>0.0 Day</td>
                  </tr>
                </tbody>
              </table></MobileTableView>
            </div>
          </div>

          {/* Policy Notes / Guidelines */}
          <div className="card" style={{ padding: '1.25rem 1.5rem', background: 'rgba(37, 99, 235, 0.05)', border: '1px solid rgba(37, 99, 235, 0.2)', borderRadius: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem', color: 'var(--accent-color)', fontWeight: 700, fontSize: '0.92rem' }}>
              <Info size={18} /> Important Policy Notes
            </div>
            <ul style={{ margin: 0, paddingLeft: '1.2rem', fontSize: '0.82rem', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
              <li><strong>Multi-Shift Assignment</strong>: Employees are evaluated against their assigned shift in User Management. Auto-detect assigns the primary default shift.</li>
              <li><strong>Max 1 Short Leave Per Day</strong>: An employee can avail only 1 short leave per calendar day (either arrival or departure).</li>
              <li><strong>Quota Exhaustion</strong>: Once monthly short leaves are consumed, late arrivals automatically trigger a <strong>Half Day</strong> deduction.</li>
              <li><strong>Missing Punch Regularization</strong>: Submit requests under <strong>Missing Punch / Regularize</strong> tab for HOD approval.</li>
              <li><strong>Offline Punching</strong>: GPS pin and timestamp will be saved locally and auto-synced when online.</li>
            </ul>
          </div>

          {/* Configure Shift Policy Modal (Admin/Master Admin) */}
          {showShiftConfigModal && shiftConfigForm && (
            <div style={{
              position: 'fixed',
              inset: 0,
              backgroundColor: 'rgba(0,0,0,0.65)',
              backdropFilter: 'blur(4px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 9999,
              padding: '1rem'
            }}>
              <div className="card" style={{
                width: '100%',
                maxWidth: '750px',
                background: 'var(--bg-surface)',
                borderRadius: '16px',
                border: '1px solid var(--border-light)',
                padding: '1.5rem',
                boxShadow: '0 20px 40px rgba(0,0,0,0.35)',
                maxHeight: '90vh',
                overflowY: 'auto'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1.25rem', borderBottom: '1px solid var(--border-light)', paddingBottom: '0.75rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                    <Settings size={22} color="var(--accent-color)" />
                    <div>
                      <h3 style={{ fontSize: '1.15rem', fontWeight: 800, margin: 0 }}>
                        Configure Shift Policy ({shiftConfigForm.company_name})
                      </h3>
                      <p style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', margin: '0.15rem 0 0 0' }}>
                        Plant/Branch: {shiftConfigForm.branch_name} • Add, update or reconfigure shift timings
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowShiftConfigModal(false)}
                    style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}
                  >
                    <X size={20} />
                  </button>
                </div>

                {shiftConfigToast && (
                  <div style={{
                    padding: '0.75rem 1rem',
                    borderRadius: '8px',
                    marginBottom: '1rem',
                    fontSize: '0.84rem',
                    fontWeight: 600,
                    background: shiftConfigToast.type === 'success' ? 'rgba(22,163,74,0.1)' : 'rgba(239,68,68,0.1)',
                    color: shiftConfigToast.type === 'success' ? '#16a34a' : '#ef4444',
                    border: shiftConfigToast.type === 'success' ? '1px solid rgba(22,163,74,0.3)' : '1px solid rgba(239,68,68,0.3)'
                  }}>
                    {shiftConfigToast.message}
                  </div>
                )}

                <form onSubmit={handleSaveShiftConfig} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                  
                  {/* Shifts List Editor */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                    {shiftConfigForm.shifts.map((shift, idx) => (
                      <div key={shift.id || idx} style={{
                        padding: '1rem',
                        borderRadius: '12px',
                        border: '1px solid var(--border-light)',
                        background: 'var(--bg-primary)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.75rem'
                      }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--border-light)', paddingBottom: '0.4rem' }}>
                          <span style={{ fontSize: '0.88rem', fontWeight: 800, color: 'var(--accent-color)' }}>
                            Shift #{idx + 1}
                          </span>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                            <label style={{ fontSize: '0.78rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.35rem', cursor: 'pointer' }}>
                              <input
                                type="checkbox"
                                checked={!!shift.is_default}
                                onChange={(e) => {
                                  const updated = shiftConfigForm.shifts.map((s, i) => ({
                                    ...s,
                                    is_default: i === idx ? e.target.checked : false
                                  }));
                                  setShiftConfigForm({ ...shiftConfigForm, shifts: updated });
                                }}
                              />
                              Default Shift
                            </label>

                            {shiftConfigForm.shifts.length > 1 && (
                              <button
                                type="button"
                                onClick={() => {
                                  const filtered = shiftConfigForm.shifts.filter((_, i) => i !== idx);
                                  if (filtered.length > 0 && !filtered.some(s => s.is_default)) {
                                    filtered[0].is_default = true;
                                  }
                                  setShiftConfigForm({ ...shiftConfigForm, shifts: filtered });
                                }}
                                style={{ background: 'transparent', border: 'none', color: '#ef4444', cursor: 'pointer', fontSize: '0.75rem', fontWeight: 700 }}
                              >
                                Remove
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Name & Code */}
                        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '0.75rem' }}>
                          <div>
                            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>
                              Shift Name *
                            </label>
                            <input
                              type="text"
                              required
                              value={shift.shift_name}
                              onChange={(e) => {
                                const updated = [...shiftConfigForm.shifts];
                                updated[idx].shift_name = e.target.value;
                                setShiftConfigForm({ ...shiftConfigForm, shifts: updated });
                              }}
                              style={{
                                width: '100%',
                                padding: '0.45rem 0.65rem',
                                borderRadius: '6px',
                                border: '1px solid var(--border-light)',
                                background: 'var(--bg-surface)',
                                color: 'var(--text-primary)',
                                fontSize: '0.82rem'
                              }}
                            />
                          </div>

                          <div>
                            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>
                              Shift Code *
                            </label>
                            <input
                              type="text"
                              required
                              value={shift.shift_code}
                              onChange={(e) => {
                                const updated = [...shiftConfigForm.shifts];
                                updated[idx].shift_code = e.target.value.toUpperCase();
                                setShiftConfigForm({ ...shiftConfigForm, shifts: updated });
                              }}
                              style={{
                                width: '100%',
                                padding: '0.45rem 0.65rem',
                                borderRadius: '6px',
                                border: '1px solid var(--border-light)',
                                background: 'var(--bg-surface)',
                                color: 'var(--text-primary)',
                                fontSize: '0.82rem'
                              }}
                            />
                          </div>
                        </div>

                        {/* Start Time, End Time & Grace */}
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.75rem' }}>
                          <div>
                            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>
                              Start Time (24h) *
                            </label>
                            <input
                              type="time"
                              required
                              value={shift.start_time}
                              onChange={(e) => {
                                const updated = [...shiftConfigForm.shifts];
                                updated[idx].start_time = e.target.value;
                                setShiftConfigForm({ ...shiftConfigForm, shifts: updated });
                              }}
                              style={{
                                width: '100%',
                                padding: '0.45rem 0.65rem',
                                borderRadius: '6px',
                                border: '1px solid var(--border-light)',
                                background: 'var(--bg-surface)',
                                color: 'var(--text-primary)',
                                fontSize: '0.82rem'
                              }}
                            />
                          </div>

                          <div>
                            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>
                              End Time (24h) *
                            </label>
                            <input
                              type="time"
                              required
                              value={shift.end_time}
                              onChange={(e) => {
                                const updated = [...shiftConfigForm.shifts];
                                updated[idx].end_time = e.target.value;
                                setShiftConfigForm({ ...shiftConfigForm, shifts: updated });
                              }}
                              style={{
                                width: '100%',
                                padding: '0.45rem 0.65rem',
                                borderRadius: '6px',
                                border: '1px solid var(--border-light)',
                                background: 'var(--bg-surface)',
                                color: 'var(--text-primary)',
                                fontSize: '0.82rem'
                              }}
                            />
                          </div>

                          <div>
                            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>
                              Grace Period (Mins) *
                            </label>
                            <input
                              type="number"
                              min="0"
                              max="60"
                              required
                              value={shift.grace_minutes}
                              onChange={(e) => {
                                const updated = [...shiftConfigForm.shifts];
                                updated[idx].grace_minutes = Number(e.target.value);
                                setShiftConfigForm({ ...shiftConfigForm, shifts: updated });
                              }}
                              style={{
                                width: '100%',
                                padding: '0.45rem 0.65rem',
                                borderRadius: '6px',
                                border: '1px solid var(--border-light)',
                                background: 'var(--bg-surface)',
                                color: 'var(--text-primary)',
                                fontSize: '0.82rem'
                              }}
                            />
                          </div>
                        </div>

                        {/* Short Leaves 1 & 2 */}
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                          <div>
                            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>
                              Short Leave 1 Mins & Quota
                            </label>
                            <div style={{ display: 'flex', gap: '0.4rem' }}>
                              <input
                                type="number"
                                min="5"
                                max="60"
                                placeholder="Minutes"
                                value={shift.short_leave_1_minutes}
                                onChange={(e) => {
                                  const updated = [...shiftConfigForm.shifts];
                                  updated[idx].short_leave_1_minutes = Number(e.target.value);
                                  setShiftConfigForm({ ...shiftConfigForm, shifts: updated });
                                }}
                                style={{ flex: 1, padding: '0.45rem 0.5rem', borderRadius: '6px', border: '1px solid var(--border-light)', background: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: '0.8rem' }}
                              />
                              <input
                                type="number"
                                min="0"
                                max="10"
                                placeholder="Quota/mo"
                                value={shift.short_leave_1_quota}
                                onChange={(e) => {
                                  const updated = [...shiftConfigForm.shifts];
                                  updated[idx].short_leave_1_quota = Number(e.target.value);
                                  setShiftConfigForm({ ...shiftConfigForm, shifts: updated });
                                }}
                                style={{ width: '80px', padding: '0.45rem 0.5rem', borderRadius: '6px', border: '1px solid var(--border-light)', background: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: '0.8rem' }}
                              />
                            </div>
                          </div>

                          <div>
                            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>
                              Short Leave 2 Mins & Quota
                            </label>
                            <div style={{ display: 'flex', gap: '0.4rem' }}>
                              <input
                                type="number"
                                min="30"
                                max="240"
                                placeholder="Minutes"
                                value={shift.short_leave_2_minutes}
                                onChange={(e) => {
                                  const updated = [...shiftConfigForm.shifts];
                                  updated[idx].short_leave_2_minutes = Number(e.target.value);
                                  setShiftConfigForm({ ...shiftConfigForm, shifts: updated });
                                }}
                                style={{ flex: 1, padding: '0.45rem 0.5rem', borderRadius: '6px', border: '1px solid var(--border-light)', background: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: '0.8rem' }}
                              />
                              <input
                                type="number"
                                min="0"
                                max="10"
                                placeholder="Quota/mo"
                                value={shift.short_leave_2_quota}
                                onChange={(e) => {
                                  const updated = [...shiftConfigForm.shifts];
                                  updated[idx].short_leave_2_quota = Number(e.target.value);
                                  setShiftConfigForm({ ...shiftConfigForm, shifts: updated });
                                }}
                                style={{ width: '80px', padding: '0.45rem 0.5rem', borderRadius: '6px', border: '1px solid var(--border-light)', background: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: '0.8rem' }}
                              />
                            </div>
                          </div>
                        </div>

                      </div>
                    ))}

                    {/* Add Shift Button */}
                    <button
                      type="button"
                      onClick={() => {
                        const newShift = {
                          id: `shift_${Date.now()}`,
                          shift_code: `SHIFT_${shiftConfigForm.shifts.length + 1}`,
                          shift_name: `Shift ${shiftConfigForm.shifts.length + 1}`,
                          is_default: false,
                          start_time: '09:00',
                          end_time: '18:30',
                          grace_minutes: 5,
                          short_leave_1_name: '20-Minute Short Leave',
                          short_leave_1_minutes: 20,
                          short_leave_1_quota: 2,
                          short_leave_2_name: '2-Hour Short Leave',
                          short_leave_2_minutes: 120,
                          short_leave_2_quota: 2,
                          min_half_day_minutes: 270,
                          min_full_day_minutes: 450
                        };
                        setShiftConfigForm({
                          ...shiftConfigForm,
                          shifts: [...shiftConfigForm.shifts, newShift]
                        });
                      }}
                      style={{
                        padding: '0.6rem 1rem',
                        borderRadius: '8px',
                        border: '1px dashed var(--accent-color)',
                        background: 'rgba(37,99,235,0.05)',
                        color: 'var(--accent-color)',
                        fontSize: '0.84rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '0.4rem'
                      }}
                    >
                      <Plus size={16} /> Add Another Shift
                    </button>
                  </div>

                  {/* Actions */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '0.75rem', borderTop: '1px solid var(--border-light)', paddingTop: '1rem' }}>
                    <button
                      type="button"
                      onClick={() => setShowShiftConfigModal(false)}
                      style={{
                        padding: '0.55rem 1rem',
                        borderRadius: '8px',
                        border: '1px solid var(--border-light)',
                        background: 'var(--bg-primary)',
                        color: 'var(--text-primary)',
                        fontSize: '0.85rem',
                        fontWeight: 600,
                        cursor: 'pointer'
                      }}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingShiftConfig}
                      style={{
                        padding: '0.55rem 1.25rem',
                        borderRadius: '8px',
                        border: 'none',
                        background: 'var(--accent-color)',
                        color: '#ffffff',
                        fontSize: '0.85rem',
                        fontWeight: 700,
                        cursor: savingShiftConfig ? 'not-allowed' : 'pointer',
                        boxShadow: '0 2px 8px rgba(37,99,235,0.3)'
                      }}
                    >
                      {savingShiftConfig ? 'Saving Changes...' : 'Save Shift Policy'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

        </div>
      )}

      {/* ========================================================================================= */}
      {/* TAB 7: COMPANY LEAVE POLICY & CPL RULES */}
      {/* ========================================================================================= */}
      {activeTab === 'leave_policy' && visibleTabs.some(t => t.id === 'leave_policy') && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          
          {/* Header Banner */}
          <div className="card" style={{
            padding: '1.5rem',
            background: 'linear-gradient(135deg, var(--bg-surface) 0%, rgba(16, 185, 129, 0.08) 100%)',
            border: '1px solid var(--border-light)',
            borderRadius: '16px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '1rem'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
              <div style={{
                width: '48px',
                height: '48px',
                borderRadius: '12px',
                background: '#10b981',
                color: '#ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '0 4px 12px rgba(16, 185, 129, 0.3)'
              }}>
                <Award size={26} />
              </div>
              <div>
                <h2 style={{ fontSize: '1.3rem', fontWeight: 800, margin: 0, color: 'var(--text-primary)' }}>
                  Official Company Leave & CPL Policy
                </h2>
                <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', margin: '0.2rem 0 0 0' }}>
                  {selectedLeaveCompany} Enterprise Leave Rules • {selectedLeaveBranch} (CL, SL, 1-Year EL Lock, CPL Accrual & Sandwich)
                </p>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
              {isMasterAdmin ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <Building size={15} style={{ color: 'var(--text-secondary)' }} />
                  <select
                    value={selectedLeaveCompany}
                    onChange={(e) => {
                      setSelectedLeaveCompany(e.target.value);
                      setSelectedLeaveBranch('All Branches');
                    }}
                    style={{
                      padding: '0.45rem 0.75rem',
                      borderRadius: '8px',
                      border: '1px solid var(--border-light)',
                      background: 'var(--bg-primary)',
                      color: 'var(--text-primary)',
                      fontSize: '0.82rem',
                      fontWeight: 600,
                      outline: 'none'
                    }}
                    title="Select Company / Tenant"
                  >
                    <option value="New Swan Group">New Swan Group</option>
                    <option value="SuPuja Creations">SuPuja Creations</option>
                    <option value="Testing New Swan Group">Testing New Swan Group</option>
                  </select>
                </div>
              ) : (
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  padding: '0.45rem 0.75rem',
                  borderRadius: '8px',
                  border: '1px solid var(--border-light)',
                  background: 'var(--bg-primary)',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  color: 'var(--text-primary)'
                }} title="Company Workspace">
                  <Building size={15} style={{ color: '#10b981' }} />
                  <span>{resolvedWorkspaceCompany || selectedLeaveCompany} ({resolvedTenantCode})</span>
                </div>
              )}

              {/* Branch / Plant Selector for Leave Policy */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                <MapPin size={15} style={{ color: 'var(--text-secondary)' }} />
                <select
                  value={selectedLeaveBranch}
                  onChange={(e) => setSelectedLeaveBranch(e.target.value)}
                  style={{
                    padding: '0.45rem 0.75rem',
                    borderRadius: '8px',
                    border: '1px solid var(--border-light)',
                    background: 'var(--bg-primary)',
                    color: 'var(--text-primary)',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    outline: 'none'
                  }}
                  title="Select Branch / Plant"
                >
                  <option value="All Branches">All Branches (Default)</option>
                  {availableLeaveBranches.map((b) => {
                    const bName = typeof b === 'string' ? b : (b.name || b.branch_name || b.code);
                    const bCode = b?.branch_code || b?.id || '';
                    return (
                      <option key={b.id || bName} value={bName}>
                        {bCode ? `${bCode} — ` : ''}{bName}
                      </option>
                    );
                  })}
                </select>
              </div>

              {(isAdmin || isMasterAdmin) && (
                <button
                  type="button"
                  disabled={savingLeavePolicy}
                  onClick={handleSaveLeavePolicy}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.4rem',
                    padding: '0.45rem 0.95rem',
                    borderRadius: '8px',
                    border: 'none',
                    background: '#10b981',
                    color: '#ffffff',
                    fontSize: '0.82rem',
                    fontWeight: 700,
                    cursor: savingLeavePolicy ? 'not-allowed' : 'pointer',
                    boxShadow: '0 2px 6px rgba(16, 185, 129, 0.3)'
                  }}
                  title="Save Company Leave Policy"
                >
                  <ShieldCheck size={15} /> {savingLeavePolicy ? 'Saving...' : 'Save Policy'}
                </button>
              )}

              <span style={{ fontSize: '0.8rem', padding: '0.35rem 0.85rem', borderRadius: '20px', background: 'rgba(16, 185, 129, 0.15)', color: '#059669', fontWeight: 700, border: '1px solid rgba(16, 185, 129, 0.3)' }}>
                🌴 Active for {selectedLeaveCompany}
              </span>
            </div>
          </div>

          {/* Admin/HOD Policy Configurator Card */}
              {isHodOrManager ? (
                <div className="card" style={{ padding: '1.5rem', background: 'var(--bg-surface)', borderRadius: '16px', border: '1px solid var(--border-light)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1.25rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                      <Settings size={22} color="var(--accent-color, #2563eb)" />
                      <div>
                        <h3 style={{ fontSize: '1.1rem', fontWeight: 700, margin: 0 }}>Company Leave Policy & Quota Settings ({selectedLeaveCompany} • {selectedLeaveBranch})</h3>
                        <p style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', margin: '0.15rem 0 0 0' }}>
                          Configure annual leave quotas, EL 1-year probation lock-in, CPL earning & validity rules, and weekly attendance rules.
                        </p>
                      </div>
                    </div>
                  </div>

                  <form onSubmit={handleSaveLeavePolicy} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                    {/* Section 1: Core Annual Quotas */}
                    <div>
                      <h4 style={{ fontSize: '0.9rem', fontWeight: 700, margin: '0 0 0.75rem 0', color: 'var(--text-primary)' }}>1. Annual Leave Quotas & Entitlements</h4>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem' }}>
                        <div>
                          <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                            Casual Leave (CL) Quota (Days/Year)
                          </label>
                          <input
                            type="number"
                            min="0"
                            max="30"
                            value={leavePolicyForm.cl_quota_annual}
                            onChange={(e) => setLeavePolicyForm({ ...leavePolicyForm, cl_quota_annual: e.target.value })}
                            style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-light)', background: 'var(--bg-primary)', color: 'var(--text-primary)', fontSize: '0.85rem' }}
                          />
                          <span style={{ fontSize: '0.7rem', color: '#16a34a' }}>Unlocked from Day-1 of joining</span>
                        </div>

                        <div>
                          <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                            Sick Leave (SL) Quota (Days/Year)
                          </label>
                          <input
                            type="number"
                            min="0"
                            max="30"
                            value={leavePolicyForm.sl_quota_annual}
                            onChange={(e) => setLeavePolicyForm({ ...leavePolicyForm, sl_quota_annual: e.target.value })}
                            style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-light)', background: 'var(--bg-primary)', color: 'var(--text-primary)', fontSize: '0.85rem' }}
                          />
                          <span style={{ fontSize: '0.7rem', color: '#16a34a' }}>Medical and health emergencies</span>
                        </div>

                        <div>
                          <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                            Earned Leave (EL) Quota (Days/Year)
                          </label>
                          <input
                            type="number"
                            min="0"
                            max="45"
                            value={leavePolicyForm.el_quota_annual}
                            onChange={(e) => setLeavePolicyForm({ ...leavePolicyForm, el_quota_annual: e.target.value })}
                            style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-light)', background: 'var(--bg-primary)', color: 'var(--text-primary)', fontSize: '0.85rem' }}
                          />
                          <span style={{ fontSize: '0.7rem', color: '#9333ea' }}>Annual privilege leave accumulation</span>
                        </div>

                        <div>
                          <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                            EL Probation Lock-in (Months)
                          </label>
                          <input
                            type="number"
                            min="0"
                            max="24"
                            value={leavePolicyForm.el_lockin_months}
                            onChange={(e) => setLeavePolicyForm({ ...leavePolicyForm, el_lockin_months: e.target.value })}
                            style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-light)', background: 'var(--bg-primary)', color: 'var(--text-primary)', fontSize: '0.85rem' }}
                          />
                          <span style={{ fontSize: '0.7rem', color: '#d97706' }}>Blocked for first 12 months (probation)</span>
                        </div>
                      </div>
                    </div>

                    {/* Section 2: Compensatory Off (CPL) Policy */}
                    <div style={{ borderTop: '1px dashed var(--border-light)', paddingTop: '1rem' }}>
                      <h4 style={{ fontSize: '0.9rem', fontWeight: 700, margin: '0 0 0.75rem 0', color: 'var(--text-primary)' }}>2. Compensatory Off (CPL) Earning & Expiry Rules</h4>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem' }}>
                        <div>
                          <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-primary)', cursor: 'pointer', marginBottom: '0.4rem' }}>
                            <input
                              type="checkbox"
                              checked={leavePolicyForm.cpl_enabled}
                              onChange={(e) => setLeavePolicyForm({ ...leavePolicyForm, cpl_enabled: e.target.checked })}
                            />
                            Enable Compensatory Off (CPL)
                          </label>
                          <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>Allows employees to earn and avail comp-off days</span>
                        </div>

                        <div>
                          <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-primary)', cursor: 'pointer', marginBottom: '0.4rem' }}>
                            <input
                              type="checkbox"
                              checked={leavePolicyForm.cpl_auto_sunday}
                              onChange={(e) => setLeavePolicyForm({ ...leavePolicyForm, cpl_auto_sunday: e.target.checked })}
                            />
                            Auto-credit CPL on Sunday / Holiday Work
                          </label>
                          <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>Automatically awards CPL credit when working on weekly offs</span>
                        </div>

                        <div>
                          <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                            CPL Validity Window (Days)
                          </label>
                          <input
                            type="number"
                            min="15"
                            max="365"
                            value={leavePolicyForm.cpl_validity_days}
                            onChange={(e) => setLeavePolicyForm({ ...leavePolicyForm, cpl_validity_days: e.target.value })}
                            style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-light)', background: 'var(--bg-primary)', color: 'var(--text-primary)', fontSize: '0.85rem' }}
                          />
                          <span style={{ fontSize: '0.7rem', color: '#4f46e5' }}>CPL expires after 60 days if unavailed</span>
                        </div>

                        <div>
                          <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                            Min Hours for 1 CPL / 0.5 CPL
                          </label>
                          <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                            <input
                              type="number"
                              step="0.5"
                              value={leavePolicyForm.cpl_min_hours_full}
                              onChange={(e) => setLeavePolicyForm({ ...leavePolicyForm, cpl_min_hours_full: e.target.value })}
                              style={{ width: '50%', padding: '0.5rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-light)', background: 'var(--bg-primary)', color: 'var(--text-primary)', fontSize: '0.85rem' }}
                              placeholder="Full (8h)"
                            />
                            <input
                              type="number"
                              step="0.5"
                              value={leavePolicyForm.cpl_min_hours_half}
                              onChange={(e) => setLeavePolicyForm({ ...leavePolicyForm, cpl_min_hours_half: e.target.value })}
                              style={{ width: '50%', padding: '0.5rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-light)', background: 'var(--bg-primary)', color: 'var(--text-primary)', fontSize: '0.85rem' }}
                              placeholder="Half (4.5h)"
                            />
                          </div>
                          <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>Full day hours (8h) / Half day hours (4.5h)</span>
                        </div>
                      </div>
                    </div>

                    {/* Section 3: Sunday & Sandwich Rules */}
                    <div style={{ borderTop: '1px dashed var(--border-light)', paddingTop: '1rem' }}>
                      <h4 style={{ fontSize: '0.9rem', fontWeight: 700, margin: '0 0 0.75rem 0', color: 'var(--text-primary)' }}>3. Weekly Attendance & Sandwich Rule Enforcement</h4>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1rem' }}>
                        <div style={{ padding: '0.85rem', background: 'var(--bg-primary)', borderRadius: '10px', border: '1px solid var(--border-light)' }}>
                          <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-primary)', cursor: 'pointer', marginBottom: '0.4rem' }}>
                            <input
                              type="checkbox"
                              checked={leavePolicyForm.enable_min_weekly_days_for_sunday}
                              onChange={(e) => setLeavePolicyForm({ ...leavePolicyForm, enable_min_weekly_days_for_sunday: e.target.checked })}
                            />
                            Require Min 3 Working Days for Paid Sunday
                          </label>
                          <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', margin: '0 0 0.4rem 0', lineHeight: 1.4 }}>
                            If employee takes &gt; 3 days leave in a week, Sunday weekly off is deducted as unpaid. (Optional policy toggle).
                          </p>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>Min Days:</span>
                            <input
                              type="number"
                              min="1"
                              max="6"
                              value={leavePolicyForm.min_weekly_working_days}
                              onChange={(e) => setLeavePolicyForm({ ...leavePolicyForm, min_weekly_working_days: e.target.value })}
                              style={{ width: '70px', padding: '0.35rem 0.5rem', borderRadius: '6px', border: '1px solid var(--border-light)', background: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: '0.82rem' }}
                            />
                          </div>
                        </div>

                        <div style={{ padding: '0.85rem', background: 'var(--bg-primary)', borderRadius: '10px', border: '1px solid var(--border-light)' }}>
                          <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-primary)', cursor: 'pointer', marginBottom: '0.4rem' }}>
                            <input
                              type="checkbox"
                              checked={leavePolicyForm.enable_sandwich_rule}
                              onChange={(e) => setLeavePolicyForm({ ...leavePolicyForm, enable_sandwich_rule: e.target.checked })}
                            />
                            Sandwich Rule on Unapproved Leaves
                          </label>
                          <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', margin: '0 0 0.4rem 0', lineHeight: 1.4 }}>
                            Deducts weekend as unpaid if employee is absent without prior approved leave on both Saturday and Monday.
                          </p>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>Mode:</span>
                            <select
                              value={leavePolicyForm.sandwich_mode}
                              onChange={(e) => setLeavePolicyForm({ ...leavePolicyForm, sandwich_mode: e.target.value })}
                              style={{ padding: '0.35rem 0.5rem', borderRadius: '6px', border: '1px solid var(--border-light)', background: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: '0.82rem' }}
                            >
                              <option value="UNAPPROVED_ONLY">Unapproved Leaves Only (Approved CL/SL protected)</option>
                              <option value="STRICT">Strict (All Leaves sandwich weekend)</option>
                            </select>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Submit Button */}
                    <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '0.5rem' }}>
                      <button
                        type="submit"
                        disabled={savingLeavePolicy}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.4rem',
                          padding: '0.65rem 1.4rem',
                          borderRadius: '8px',
                          border: 'none',
                          background: 'var(--accent-color, #2563eb)',
                          color: '#ffffff',
                          fontWeight: 700,
                          fontSize: '0.88rem',
                          cursor: savingLeavePolicy ? 'not-allowed' : 'pointer',
                          boxShadow: '0 2px 8px rgba(37, 99, 235, 0.3)'
                        }}
                      >
                        <Check size={16} /> {savingLeavePolicy ? 'Saving Changes...' : 'Save Leave Policy'}
                      </button>
                    </div>
                  </form>
                </div>
              ) : null}

              {/* Employee Handbook & Guidelines Cards */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1rem' }}>
                <div className="card" style={{ padding: '1.25rem', background: 'var(--bg-surface)', borderRadius: '14px', border: '1px solid var(--border-light)', borderTop: '3px solid #2563eb' }}>
                  <h4 style={{ margin: '0 0 0.5rem 0', fontSize: '0.95rem', fontWeight: 700, color: '#2563eb' }}>Casual Leave (CL) Guidelines</h4>
                  <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                    8 days annual entitlement. Unlocked on Day-1 of joining. Used for urgent personal matters, festivals, or family events with prior intimation to HOD.
                  </p>
                </div>

                <div className="card" style={{ padding: '1.25rem', background: 'var(--bg-surface)', borderRadius: '14px', border: '1px solid var(--border-light)', borderTop: '3px solid #16a34a' }}>
                  <h4 style={{ margin: '0 0 0.5rem 0', fontSize: '0.95rem', fontWeight: 700, color: '#16a34a' }}>Sick Leave (SL) Guidelines</h4>
                  <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                    6 days annual entitlement. Unlocked on Day-1 of joining for medical illnesses and unexpected health recovery. HOD may request medical certificate for absences &gt; 2 days.
                  </p>
                </div>

                <div className="card" style={{ padding: '1.25rem', background: 'var(--bg-surface)', borderRadius: '14px', border: '1px solid var(--border-light)', borderTop: '3px solid #9333ea' }}>
                  <h4 style={{ margin: '0 0 0.5rem 0', fontSize: '0.95rem', fontWeight: 700, color: '#9333ea' }}>Earned Leave (EL) & Probation Rules</h4>
                  <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                    15 days/year accrual. Locked during the 1st year (12 months probation). Unlocks on the 1st work anniversary and remains valid for 3 years, eligible for encashment as per policy.
                  </p>
                </div>

                <div className="card" style={{ padding: '1.25rem', background: 'var(--bg-surface)', borderRadius: '14px', border: '1px solid var(--border-light)', borderTop: '3px solid #4f46e5' }}>
                  <h4 style={{ margin: '0 0 0.5rem 0', fontSize: '0.95rem', fontWeight: 700, color: '#4f46e5' }}>Compensatory Off (CPL) Policy</h4>
                  <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                    Earned when working on Sundays or Gazetted Holidays (8h = 1 day, 4.5h = 0.5 day) or granted by HOD. Valid for 60 days from work date. 100% paid when availed.
                  </p>
                </div>
              </div>

              {/* ========================================================================================= */}
              {/* CONFIGURED COMPANY LEAVE POLICIES MASTER DIRECTORY TABLE */}
              {/* ========================================================================================= */}
              <div className="card" style={{
                padding: '1.25rem',
                background: 'var(--bg-surface)',
                borderRadius: '14px',
                border: '1px solid var(--border-light)',
                display: 'flex',
                flexDirection: 'column',
                gap: '1rem'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    <div style={{
                      width: '38px',
                      height: '38px',
                      borderRadius: '10px',
                      background: 'rgba(16, 185, 129, 0.12)',
                      color: '#10b981',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}>
                      <Building size={20} />
                    </div>
                    <div>
                      <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                        {isMasterAdmin ? 'Configured Company Leave Policies Directory' : `${resolvedWorkspaceCompany || selectedLeaveCompany} Leave Policy Overview`}
                      </h3>
                      <p style={{ margin: '0.15rem 0 0 0', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                        {isMasterAdmin
                          ? 'Live multi-tenant summary of configured annual leave quotas, CPL accrual rules, and sandwich policies across all entities.'
                          : `Configured annual leave quotas, CPL accrual rules, and sandwich policies for ${resolvedWorkspaceCompany || selectedLeaveCompany}.`}
                      </p>
                    </div>
                  </div>
                </div>

                <div style={{ overflowX: 'auto', border: '1px solid var(--border-light)', borderRadius: '10px' }}>
                  <MobileTableView id="Attendance/AttendanceModule-LeavePoliciesMaster" view={leavePolicyViewMode} hideToggle={true}>
                    <table style={{ width: '100%', minWidth: `${getLeaveTotalWidth()}px`, borderCollapse: 'collapse', fontSize: '0.83rem' }}>
                      <thead>
                        <tr style={{ background: 'var(--bg-primary)', borderBottom: '2px solid var(--border-light)', textAlign: 'left' }}>
                          <th style={{ width: `${leaveColWidths.company}px`, padding: '0.75rem 0.85rem', fontWeight: 700, position: 'relative', boxSizing: 'border-box' }}>
                            <span>Company / Tenant</span>
                            <ColumnResizer colKey="company" isResizing={leaveResizingCol === 'company'} onResizeStart={handleLeaveResizeStart} onReset={resetLeaveColWidth} />
                          </th>
                          <th style={{ width: `${leaveColWidths.cl_sl}px`, padding: '0.75rem 0.85rem', fontWeight: 700, position: 'relative', boxSizing: 'border-box' }}>
                            <span>CL & SL Quotas</span>
                            <ColumnResizer colKey="cl_sl" isResizing={leaveResizingCol === 'cl_sl'} onResizeStart={handleLeaveResizeStart} onReset={resetLeaveColWidth} />
                          </th>
                          <th style={{ width: `${leaveColWidths.el}px`, padding: '0.75rem 0.85rem', fontWeight: 700, position: 'relative', boxSizing: 'border-box' }}>
                            <span>Earned Leave (EL)</span>
                            <ColumnResizer colKey="el" isResizing={leaveResizingCol === 'el'} onResizeStart={handleLeaveResizeStart} onReset={resetLeaveColWidth} />
                          </th>
                          <th style={{ width: `${leaveColWidths.cpl}px`, padding: '0.75rem 0.85rem', fontWeight: 700, position: 'relative', boxSizing: 'border-box' }}>
                            <span>Comp-Off (CPL)</span>
                            <ColumnResizer colKey="cpl" isResizing={leaveResizingCol === 'cpl'} onResizeStart={handleLeaveResizeStart} onReset={resetLeaveColWidth} />
                          </th>
                          <th style={{ width: `${leaveColWidths.rules}px`, padding: '0.75rem 0.85rem', fontWeight: 700, position: 'relative', boxSizing: 'border-box' }}>
                            <span>Attendance Rules</span>
                            <ColumnResizer colKey="rules" isResizing={leaveResizingCol === 'rules'} onResizeStart={handleLeaveResizeStart} onReset={resetLeaveColWidth} />
                          </th>
                          <th style={{ width: `${leaveColWidths.updated}px`, padding: '0.75rem 0.85rem', fontWeight: 700, position: 'relative', boxSizing: 'border-box' }}>
                            <span>Last Updated</span>
                            <ColumnResizer colKey="updated" isResizing={leaveResizingCol === 'updated'} onResizeStart={handleLeaveResizeStart} onReset={resetLeaveColWidth} />
                          </th>
                          <th style={{ width: `${leaveColWidths.actions}px`, padding: '0.75rem 0.85rem', fontWeight: 700, position: 'relative', boxSizing: 'border-box' }}>
                            <span>Action</span>
                            <ColumnResizer colKey="actions" isResizing={leaveResizingCol === 'actions'} onResizeStart={handleLeaveResizeStart} onReset={resetLeaveColWidth} />
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {(() => {
                          const displayedPolicies = isMasterAdmin
                            ? allTenantLeavePolicies
                            : allTenantLeavePolicies.filter(pol => (
                                pol.company_name === (resolvedWorkspaceCompany || selectedLeaveCompany) ||
                                (tenantId && pol.tenant_id === tenantId)
                              ));

                          if (displayedPolicies.length === 0) {
                            return (
                              <tr>
                                <td colSpan={7} style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
                                  {loadingAllLeavePolicies ? 'Loading configured leave policies...' : 'No leave policies configured yet.'}
                                </td>
                              </tr>
                            );
                          }

                          return displayedPolicies.map((pol) => {
                            const isSelected = pol.company_name === selectedLeaveCompany;
                            const lp = pol.leave_policy || {};
                            const cp = lp.cpl_policy || {};

                            return (
                              <tr
                                key={pol.tenant_id}
                                style={{
                                  borderBottom: '1px solid var(--border-light)',
                                  background: isSelected ? 'rgba(16, 185, 129, 0.08)' : 'transparent',
                                  transition: 'background 0.15s'
                                }}
                              >
                                <td style={{ padding: '0.75rem 0.85rem' }}>
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                                      <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                                        {pol.company_name}
                                      </span>
                                      {isSelected && (
                                        <span style={{
                                          fontSize: '0.68rem',
                                          fontWeight: 700,
                                          padding: '0.15rem 0.45rem',
                                          borderRadius: '6px',
                                          background: '#10b981',
                                          color: '#ffffff'
                                        }}>
                                          Active
                                        </span>
                                      )}
                                    </div>
                                    <span style={{ fontSize: '0.74rem', color: 'var(--accent-color, #2563eb)', fontWeight: 700, fontFamily: 'monospace' }}>
                                      {pol.tenant_code || (pol.company_name?.includes('SuPuja') ? 'TNT00001' : pol.company_name?.includes('Testing') ? 'TNT00003' : 'TNT00002')}
                                    </span>
                                    <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                                      Branch: {pol.branch_name || 'All Branches (Default)'}
                                    </span>
                                  </div>
                                </td>

                                <td style={{ padding: '0.75rem 0.85rem' }}>
                                  <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                                    <span style={{
                                      fontSize: '0.75rem',
                                      fontWeight: 700,
                                      padding: '0.15rem 0.45rem',
                                      borderRadius: '6px',
                                      background: 'rgba(37, 99, 235, 0.12)',
                                      color: '#2563eb'
                                    }}>
                                      {lp.cl_quota_annual ?? 8} CL/yr
                                    </span>
                                    <span style={{
                                      fontSize: '0.75rem',
                                      fontWeight: 700,
                                      padding: '0.15rem 0.45rem',
                                      borderRadius: '6px',
                                      background: 'rgba(22, 163, 74, 0.12)',
                                      color: '#16a34a'
                                    }}>
                                      {lp.sl_quota_annual ?? 6} SL/yr
                                    </span>
                                  </div>
                                </td>

                                <td style={{ padding: '0.75rem 0.85rem' }}>
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
                                    <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                                      {lp.el_quota_annual ?? 15} Days/yr
                                    </span>
                                    <span style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                                      Lock-in: {lp.el_lockin_months ?? 12}m • Valid: {lp.el_validity_years ?? 3}y
                                    </span>
                                  </div>
                                </td>

                                <td style={{ padding: '0.75rem 0.85rem' }}>
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                                      <span style={{
                                        display: 'inline-block',
                                        width: '7px',
                                        height: '7px',
                                        borderRadius: '50%',
                                        background: cp.enabled !== false ? '#10b981' : '#ef4444'
                                      }} />
                                      <span style={{ fontWeight: 600, color: cp.enabled !== false ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
                                        {cp.enabled !== false ? `Active (${cp.validity_days ?? 60}d)` : 'Disabled'}
                                      </span>
                                    </div>
                                    <span style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                                      Full: {cp.min_work_hours_full_cpl ?? 8.0}h • Half: {cp.min_work_hours_half_cpl ?? 4.5}h
                                      {cp.auto_credit_on_sunday_work !== false ? ' • Sunday Auto' : ''}
                                    </span>
                                  </div>
                                </td>

                                <td style={{ padding: '0.75rem 0.85rem' }}>
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                                    <span style={{ fontSize: '0.76rem', color: 'var(--text-primary)' }}>
                                      🥪 Sandwich: <strong>{lp.sandwich_mode === 'STRICT' ? 'Strict' : (lp.enable_sandwich_rule !== false ? 'Unapproved' : 'Off')}</strong>
                                    </span>
                                    <span style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                                      📅 Sunday: {lp.enable_min_weekly_days_for_sunday ? `Min ${lp.min_weekly_working_days ?? 3}d req` : 'Standard'}
                                    </span>
                                  </div>
                                </td>

                                <td style={{ padding: '0.75rem 0.85rem' }}>
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
                                    <span style={{ fontSize: '0.78rem', color: 'var(--text-primary)', fontWeight: 500 }}>
                                      {pol.updated_at ? new Date(pol.updated_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }) : 'System Default'}
                                    </span>
                                    <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                                      By: {pol.updated_by || 'Admin'}
                                    </span>
                                  </div>
                                </td>

                                <td style={{ padding: '0.75rem 0.85rem' }}>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedLeaveCompany(pol.company_name);
                                      fetchLeavePolicyForCompany(pol.company_name);
                                      if (typeof window !== 'undefined') {
                                        window.scrollTo({ top: 300, behavior: 'smooth' });
                                      }
                                    }}
                                    style={{
                                      padding: '0.35rem 0.65rem',
                                      borderRadius: '6px',
                                      border: '1px solid var(--border-light)',
                                      background: isSelected ? 'var(--accent-color, #2563eb)' : 'var(--bg-primary)',
                                      color: isSelected ? '#ffffff' : 'var(--text-primary)',
                                      fontSize: '0.75rem',
                                      fontWeight: 600,
                                      cursor: 'pointer',
                                      transition: 'all 0.15s'
                                    }}
                                  >
                                    {isSelected ? 'Editing Now' : 'Select to Edit'}
                                  </button>
                                </td>
                              </tr>
                            );
                          });
                        })()}
                      </tbody>
                    </table>
                  </MobileTableView>
                </div>
              </div>

        </div>
      )}


      {/* ========================================================================================= */}
      {/* TAB 8: OFFICE GEOFENCING & GPS BOUNDARY POLICY */}
      {/* ========================================================================================= */}
      {activeTab === 'geofencing' && visibleTabs.some(t => t.id === 'geofencing') && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          
          {/* Header Banner with Multi-Tenant & Branch Selectors */}
          <div className="card" style={{
            padding: '1.5rem',
            background: 'linear-gradient(135deg, var(--bg-surface) 0%, rgba(14, 165, 233, 0.08) 100%)',
            border: '1px solid var(--border-light)',
            borderRadius: '16px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '1rem'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
              <div style={{
                width: '48px',
                height: '48px',
                borderRadius: '12px',
                background: '#0ea5e9',
                color: '#ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '0 4px 12px rgba(14, 165, 233, 0.3)'
              }}>
                <MapPin size={26} />
              </div>
              <div>
                <h2 style={{ fontSize: '1.3rem', fontWeight: 800, margin: 0, color: 'var(--text-primary)' }}>
                  Office GPS Geofencing & Boundary Rules
                </h2>
                <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', margin: '0.2rem 0 0 0' }}>
                  {tenantShiftPolicy?.company_name || selectedShiftPolicyCompany} Enterprise Guidelines • {selectedShiftPolicyBranch}
                </p>
              </div>
            </div>

            {/* Tenant, Branch & Save Controls */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
              {/* Company Selector for Master Admin / Locked Badge for Tenant Admin */}
              {isMasterAdmin ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <Building size={15} style={{ color: 'var(--text-secondary)' }} />
                  <select
                    value={selectedShiftPolicyCompany}
                    onChange={(e) => {
                      setSelectedShiftPolicyCompany(e.target.value);
                      handleSelectGeofenceBranch('All Branches');
                    }}
                    style={{
                      padding: '0.45rem 0.75rem',
                      borderRadius: '8px',
                      border: '1px solid var(--border-light)',
                      background: 'var(--bg-primary)',
                      color: 'var(--text-primary)',
                      fontSize: '0.82rem',
                      fontWeight: 600,
                      outline: 'none'
                    }}
                    title="Select Company / Tenant"
                  >
                    <option value="New Swan Group">New Swan Group</option>
                    <option value="SuPuja Creations">SuPuja Creations</option>
                    <option value="Testing New Swan Group">Testing New Swan Group</option>
                  </select>
                </div>
              ) : (
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  padding: '0.45rem 0.75rem',
                  borderRadius: '8px',
                  border: '1px solid var(--border-light)',
                  background: 'var(--bg-primary)',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  color: 'var(--text-primary)'
                }} title="Company Workspace">
                  <Building size={15} style={{ color: '#0ea5e9' }} />
                  <span>{resolvedWorkspaceCompany || selectedShiftPolicyCompany} ({resolvedTenantCode})</span>
                </div>
              )}

              {/* Branch / Plant Selector */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                <MapPin size={15} style={{ color: 'var(--text-secondary)' }} />
                <select
                  value={selectedShiftPolicyBranch}
                  onChange={(e) => handleSelectGeofenceBranch(e.target.value)}
                  style={{
                    padding: '0.45rem 0.75rem',
                    borderRadius: '8px',
                    border: '1px solid var(--border-light)',
                    background: 'var(--bg-primary)',
                    color: 'var(--text-primary)',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    outline: 'none'
                  }}
                  title="Select Branch / Plant"
                >
                  {(effectiveBranchAccess?.isAllBranches || isAdmin || isMasterAdmin || scopedPolicyBranches.length > 1) && (
                    <option value="All Branches">All Branches (Default)</option>
                  )}
                  {scopedPolicyBranches.map((b) => {
                    const bName = typeof b === 'string' ? b : (b.name || b.branch_name || b.code);
                    const bCode = b?.branch_code || b?.id || '';
                    return (
                      <option key={b.id || bName} value={bName}>
                        {bCode ? `${bCode} — ` : ''}{bName}
                      </option>
                    );
                  })}
                </select>
              </div>

              {(isAdmin || isMasterAdmin) && (
                <button
                  type="button"
                  disabled={savingGeofence}
                  onClick={handleSaveGeofencePolicy}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.4rem',
                    padding: '0.45rem 0.95rem',
                    borderRadius: '8px',
                    border: 'none',
                    background: '#0ea5e9',
                    color: '#ffffff',
                    fontSize: '0.82rem',
                    fontWeight: 700,
                    cursor: savingGeofence ? 'not-allowed' : 'pointer',
                    boxShadow: '0 2px 6px rgba(14, 165, 233, 0.3)'
                  }}
                  title="Save Geofence Policy"
                >
                  <ShieldCheck size={15} /> {savingGeofence ? 'Saving...' : 'Save Geofence Policy'}
                </button>
              )}

              <span style={{
                fontSize: '0.8rem',
                padding: '0.35rem 0.85rem',
                borderRadius: '20px',
                background: geofenceSettings.enable_geofence ? 'rgba(22, 163, 74, 0.15)' : 'rgba(100, 116, 139, 0.15)',
                color: geofenceSettings.enable_geofence ? '#16a34a' : '#64748b',
                fontWeight: 700,
                border: geofenceSettings.enable_geofence ? '1px solid rgba(22, 163, 74, 0.3)' : '1px solid rgba(100, 116, 139, 0.3)'
              }}>
                {geofenceSettings.enable_geofence ? '🟢 Geofencing Active' : '⚪ Geofencing Disabled'}
              </span>
            </div>
          </div>

          {/* Toast Notification */}
          {geofenceToast && (
            <div style={{
              padding: '0.75rem 1rem',
              borderRadius: '8px',
              fontSize: '0.85rem',
              fontWeight: 600,
              background: geofenceToast.type === 'success' ? 'rgba(22, 163, 74, 0.1)' : 'rgba(239, 68, 68, 0.1)',
              color: geofenceToast.type === 'success' ? '#16a34a' : '#ef4444',
              border: geofenceToast.type === 'success' ? '1px solid rgba(22, 163, 74, 0.3)' : '1px solid rgba(239, 68, 68, 0.3)'
            }}>
              {geofenceToast.message}
            </div>
          )}

          {/* Master Controls & Policy Configuration Cards */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))', gap: '1.25rem' }}>
            
            {/* Card 1: Master Geofencing Enforcement */}
            <div className="card" style={{ padding: '1.25rem 1.5rem', background: 'var(--bg-surface)', border: '1px solid var(--border-light)', borderRadius: '16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.75rem' }}>
                <span style={{ fontSize: '0.92rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                  1. GPS Geofence Enforcement
                </span>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={geofenceSettings.enable_geofence}
                    onChange={(e) => setGeofenceSettings({ ...geofenceSettings, enable_geofence: e.target.checked })}
                    style={{ width: '18px', height: '18px', cursor: 'pointer' }}
                  />
                  <span style={{ fontSize: '0.8rem', fontWeight: 700, color: geofenceSettings.enable_geofence ? '#16a34a' : 'var(--text-secondary)' }}>
                    {geofenceSettings.enable_geofence ? 'ENABLED' : 'DISABLED'}
                  </span>
                </label>
              </div>
              <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: 0, lineHeight: 1.45 }}>
                When enabled, mobile & browser check-ins are verified against the physical GPS perimeter of configured office campuses.
              </p>
            </div>

            {/* Card 2: GPS Hardware Requirement Mode */}
            <div className="card" style={{ padding: '1.25rem 1.5rem', background: 'var(--bg-surface)', border: '1px solid var(--border-light)', borderRadius: '16px' }}>
              <span style={{ display: 'block', fontSize: '0.92rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '0.5rem' }}>
                2. Device GPS Capture Mode
              </span>
              <select
                value={geofenceSettings.require_gps}
                onChange={(e) => setGeofenceSettings({ ...geofenceSettings, require_gps: e.target.value })}
                style={{
                  width: '100%',
                  padding: '0.5rem 0.75rem',
                  borderRadius: '8px',
                  border: '1px solid var(--border-light)',
                  background: 'var(--bg-primary)',
                  color: 'var(--text-primary)',
                  fontSize: '0.84rem',
                  fontWeight: 600,
                  outline: 'none',
                  marginBottom: '0.4rem'
                }}
              >
                <option value="OFF">OFF — GPS Capture Disabled</option>
                <option value="AUTO">AUTO — Auto-capture GPS (Recommended with fallback)</option>
                <option value="ON">ON — Strict Mandatory GPS (Blocks punch without location)</option>
              </select>
              <p style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', margin: 0, lineHeight: 1.4 }}>
                {geofenceSettings.require_gps === 'ON' ? '⚠️ Strict Mode: Punch will fail if employee denies GPS permission.' : 'Graceful Mode: Device GPS captured in background without blocking offline work.'}
              </p>
            </div>

            {/* Card 3: Boundary Violation Action */}
            <div className="card" style={{ padding: '1.25rem 1.5rem', background: 'var(--bg-surface)', border: '1px solid var(--border-light)', borderRadius: '16px' }}>
              <span style={{ display: 'block', fontSize: '0.92rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '0.5rem' }}>
                3. Outside Boundary Violation Rule
              </span>
              <select
                value={geofenceSettings.geofence_mode}
                onChange={(e) => setGeofenceSettings({ ...geofenceSettings, geofence_mode: e.target.value })}
                style={{
                  width: '100%',
                  padding: '0.5rem 0.75rem',
                  borderRadius: '8px',
                  border: '1px solid var(--border-light)',
                  background: 'var(--bg-primary)',
                  color: 'var(--text-primary)',
                  fontSize: '0.84rem',
                  fontWeight: 600,
                  outline: 'none',
                  marginBottom: '0.4rem'
                }}
              >
                <option value="STRICT_BLOCK">STRICT BLOCK — Block punch if outside office radius</option>
                <option value="FLAG_OUTSIDE">FLAG OUTSIDE — Allow punch with [Outside Geofence] flag</option>
              </select>
              <p style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', margin: 0, lineHeight: 1.4 }}>
                {geofenceSettings.geofence_mode === 'STRICT_BLOCK' ? '🚫 Punch is strictly rejected until employee arrives on campus.' : '⚠️ Allows punch for field staff or remote work, but flags distance in attendance logs.'}
              </p>
            </div>

          </div>

          {/* Live Device GPS Tester Card */}
          <div className="card" style={{
            padding: '1.25rem 1.5rem',
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-light)',
            borderRadius: '16px'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <Navigation size={18} color="#0ea5e9" />
                  <h3 style={{ fontSize: '1rem', fontWeight: 800, margin: 0, color: 'var(--text-primary)' }}>
                    Live GPS Terminal & Boundary Tester
                  </h3>
                </div>
                <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: '0.2rem 0 0 0' }}>
                  Test your device GPS receiver right now to verify live coordinates and distance calculation against office campuses.
                </p>
              </div>

              <button
                type="button"
                disabled={testingGps}
                onClick={handleTestLiveGPS}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  padding: '0.45rem 1rem',
                  borderRadius: '8px',
                  border: '1px solid #0ea5e9',
                  background: 'rgba(14, 165, 233, 0.1)',
                  color: '#0ea5e9',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  cursor: testingGps ? 'not-allowed' : 'pointer'
                }}
              >
                <MapPin size={15} /> {testingGps ? 'Capturing GPS...' : '📍 Test My Current GPS Location'}
              </button>
            </div>

            {liveGpsResult && (
              <div style={{
                marginTop: '1rem',
                padding: '1rem',
                borderRadius: '12px',
                border: '1px solid var(--border-light)',
                background: liveGpsResult.success ? 'var(--bg-primary)' : 'rgba(239, 68, 68, 0.08)'
              }}>
                {liveGpsResult.success ? (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.75rem', fontSize: '0.82rem' }}>
                    <div>
                      <span style={{ color: 'var(--text-secondary)', display: 'block', fontSize: '0.74rem' }}>DEVICE GPS COORDINATES</span>
                      <strong style={{ color: 'var(--text-primary)' }}>{Number(liveGpsResult.latitude).toFixed(5)}, {Number(liveGpsResult.longitude).toFixed(5)}</strong>
                      <span style={{ color: 'var(--text-secondary)', marginLeft: '0.4rem', fontSize: '0.74rem' }}>(±{liveGpsResult.accuracy}m)</span>
                    </div>

                    <div>
                      <span style={{ color: 'var(--text-secondary)', display: 'block', fontSize: '0.74rem' }}>NEAREST OFFICE CAMPUS</span>
                      <strong style={{ color: 'var(--text-primary)' }}>
                        {liveGpsResult.nearestOffice ? liveGpsResult.nearestOffice.name : 'No office locations configured yet'}
                      </strong>
                    </div>

                    <div>
                      <span style={{ color: 'var(--text-secondary)', display: 'block', fontSize: '0.74rem' }}>CALCULATED DISTANCE</span>
                      {liveGpsResult.minDistance !== null ? (
                        <strong style={{ color: liveGpsResult.isWithin ? '#16a34a' : '#ea580c' }}>
                          {liveGpsResult.minDistance} Meters Away
                        </strong>
                      ) : (
                        <span style={{ color: 'var(--text-secondary)' }}>N/A</span>
                      )}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                      {liveGpsResult.isWithin !== null && (
                        <span style={{
                          padding: '0.3rem 0.65rem',
                          borderRadius: '8px',
                          fontWeight: 700,
                          fontSize: '0.78rem',
                          background: liveGpsResult.isWithin ? 'rgba(22, 163, 74, 0.15)' : 'rgba(239, 68, 68, 0.15)',
                          color: liveGpsResult.isWithin ? '#16a34a' : '#ef4444'
                        }}>
                          {liveGpsResult.isWithin ? '✅ Inside Allowed Boundary' : '🚫 Outside Boundary Radius'}
                        </span>
                      )}
                      {liveGpsResult.mapsUrl && (
                        <a
                          href={liveGpsResult.mapsUrl}
                          target="_blank"
                          rel="noreferrer"
                          style={{ color: '#0ea5e9', fontWeight: 600, fontSize: '0.78rem', textDecoration: 'none' }}
                        >
                          Google Maps ↗
                        </a>
                      )}
                    </div>
                  </div>
                ) : (
                  <div style={{ color: '#ef4444', fontSize: '0.84rem', fontWeight: 600 }}>
                    ⚠️ {liveGpsResult.error}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Configured Office Geofence Locations Master Table */}
          <div className="card" style={{ padding: '1.5rem', background: 'var(--bg-surface)', border: '1px solid var(--border-light)', borderRadius: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.75rem' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                  <Building style={{ color: '#0ea5e9' }} size={20} />
                  <h3 style={{ fontSize: '1.1rem', fontWeight: 800, margin: 0, color: 'var(--text-primary)' }}>
                    Configured Office Geofence Locations
                  </h3>
                  <span style={{ fontSize: '0.75rem', padding: '0.2rem 0.6rem', borderRadius: '12px', background: 'rgba(14, 165, 233, 0.1)', color: '#0ea5e9', fontWeight: 700 }}>
                    {geofenceSettings.geofence_locations.length} {geofenceSettings.geofence_locations.length === 1 ? 'Location' : 'Locations'} Registered
                  </span>
                </div>
                <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: '0.25rem 0 0 0' }}>
                  Campuses and manufacturing units where employee GPS punches are verified.
                </p>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginLeft: 'auto', flexShrink: 0, justifyContent: 'flex-end' }}>
                {(isAdmin || isMasterAdmin) && (
                  <button
                    type="button"
                    onClick={handleOpenAddLocation}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.4rem',
                      padding: '0.45rem 0.85rem',
                      borderRadius: '8px',
                      border: '1px solid #0ea5e9',
                      background: 'rgba(14, 165, 233, 0.08)',
                      color: '#0ea5e9',
                      fontSize: '0.82rem',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    <Plus size={15} /> Add Office Campus
                  </button>
                )}
              </div>
            </div>

            {geofenceSettings.geofence_locations.length === 0 ? (
              <div style={{
                padding: '2.5rem 1rem',
                textAlign: 'center',
                background: 'var(--bg-primary)',
                borderRadius: '12px',
                border: '1px dashed var(--border-light)'
              }}>
                <MapPin size={36} color="var(--text-secondary)" style={{ margin: '0 auto 0.75rem auto', display: 'block', opacity: 0.6 }} />
                <h4 style={{ margin: '0 0 0.35rem 0', fontSize: '1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                  No Office Locations Configured
                </h4>
                <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: '0 0 1rem 0' }}>
                  Add your office or factory coordinates with an allowed boundary radius (e.g. 200m) to enforce attendance geofencing.
                </p>
                {(isAdmin || isMasterAdmin) && (
                  <button
                    type="button"
                    onClick={handleOpenAddLocation}
                    style={{
                      padding: '0.5rem 1rem',
                      borderRadius: '8px',
                      border: 'none',
                      background: '#0ea5e9',
                      color: '#ffffff',
                      fontSize: '0.84rem',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    + Add First Office Campus
                  </button>
                )}
              </div>
            ) : (
              <div style={{ overflowX: 'auto', border: '1px solid var(--border-light)', borderRadius: '10px' }}>
                <MobileTableView id="Attendance/AttendanceModule-GeofenceMaster" view={geofenceViewMode} hideToggle={true}>
                  <table style={{ width: '100%', minWidth: `${getGeofenceTotalWidth()}px`, borderCollapse: 'collapse', fontSize: '0.83rem' }}>
                    <thead>
                      <tr style={{ background: 'var(--bg-primary)', borderBottom: '2px solid var(--border-light)', textAlign: 'left' }}>
                        <th style={{ width: `${geofenceColWidths.name}px`, padding: '0.75rem 0.85rem', fontWeight: 700, position: 'relative', boxSizing: 'border-box' }}>
                          <span>Campus Name</span>
                          <ColumnResizer colKey="name" isResizing={geofenceResizingCol === 'name'} onResizeStart={handleGeofenceResizeStart} onReset={resetGeofenceColWidth} />
                        </th>
                        <th style={{ width: `${geofenceColWidths.branch}px`, padding: '0.75rem 0.85rem', fontWeight: 700, position: 'relative', boxSizing: 'border-box' }}>
                          <span>Branch / Plant</span>
                          <ColumnResizer colKey="branch" isResizing={geofenceResizingCol === 'branch'} onResizeStart={handleGeofenceResizeStart} onReset={resetGeofenceColWidth} />
                        </th>
                        <th style={{ width: `${geofenceColWidths.coordinates}px`, padding: '0.75rem 0.85rem', fontWeight: 700, position: 'relative', boxSizing: 'border-box' }}>
                          <span>GPS Coordinates</span>
                          <ColumnResizer colKey="coordinates" isResizing={geofenceResizingCol === 'coordinates'} onResizeStart={handleGeofenceResizeStart} onReset={resetGeofenceColWidth} />
                        </th>
                        <th style={{ width: `${geofenceColWidths.radius}px`, padding: '0.75rem 0.85rem', fontWeight: 700, position: 'relative', boxSizing: 'border-box' }}>
                          <span>Allowed Radius</span>
                          <ColumnResizer colKey="radius" isResizing={geofenceResizingCol === 'radius'} onResizeStart={handleGeofenceResizeStart} onReset={resetGeofenceColWidth} />
                        </th>
                        <th style={{ width: `${geofenceColWidths.address}px`, padding: '0.75rem 0.85rem', fontWeight: 700, position: 'relative', boxSizing: 'border-box' }}>
                          <span>Address / Landmark</span>
                          <ColumnResizer colKey="address" isResizing={geofenceResizingCol === 'address'} onResizeStart={handleGeofenceResizeStart} onReset={resetGeofenceColWidth} />
                        </th>
                        <th style={{ width: `${geofenceColWidths.status}px`, padding: '0.75rem 0.85rem', fontWeight: 700, position: 'relative', boxSizing: 'border-box' }}>
                          <span>Status</span>
                          <ColumnResizer colKey="status" isResizing={geofenceResizingCol === 'status'} onResizeStart={handleGeofenceResizeStart} onReset={resetGeofenceColWidth} />
                        </th>
                        <th style={{ width: `${geofenceColWidths.actions}px`, padding: '0.75rem 0.85rem', fontWeight: 700, position: 'relative', boxSizing: 'border-box' }}>
                          <span>Actions</span>
                          <ColumnResizer colKey="actions" isResizing={geofenceResizingCol === 'actions'} onResizeStart={handleGeofenceResizeStart} onReset={resetGeofenceColWidth} />
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {geofenceSettings.geofence_locations.map((loc, idx) => (
                        <tr key={loc.id || idx} style={{ borderBottom: '1px solid var(--border-light)' }}>
                          <td style={{ padding: '0.75rem 0.85rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                              <MapPin size={16} color="#0ea5e9" />
                              <span>{loc.name}</span>
                            </div>
                          </td>
                          <td style={{ padding: '0.75rem 0.85rem' }}>
                            <span style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.35rem',
                              padding: '0.25rem 0.6rem',
                              borderRadius: '6px',
                              background: 'var(--bg-secondary, rgba(14, 165, 233, 0.1))',
                              color: 'var(--text-primary)',
                              fontSize: '0.78rem',
                              fontWeight: 600,
                              border: '1px solid var(--border-light)'
                            }}>
                              <Building size={12} color="#0ea5e9" />
                              <span>{loc.branch_name || (selectedShiftPolicyBranch !== 'All Branches' ? selectedShiftPolicyBranch : 'All Branches')}</span>
                            </span>
                          </td>
                          <td style={{ padding: '0.75rem 0.85rem' }}>
                            <a
                              href={`https://www.google.com/maps?q=${loc.latitude},${loc.longitude}`}
                              target="_blank"
                              rel="noreferrer"
                              style={{ fontFamily: 'monospace', fontWeight: 600, color: '#0ea5e9', textDecoration: 'none' }}
                            >
                              {Number(loc.latitude).toFixed(4)}, {Number(loc.longitude).toFixed(4)} ↗
                            </a>
                          </td>
                          <td style={{ padding: '0.75rem 0.85rem', fontWeight: 700, color: '#16a34a' }}>
                            {loc.radius_meters || 200} Meters
                          </td>
                          <td style={{ padding: '0.75rem 0.85rem', color: 'var(--text-secondary)' }}>
                            {loc.address || '—'}
                          </td>
                          <td style={{ padding: '0.75rem 0.85rem' }}>
                            {loc.is_active !== false ? (
                              <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#16a34a' }}>🟢 Active</span>
                            ) : (
                              <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>⚪ Inactive</span>
                            )}
                          </td>
                          <td style={{ padding: '0.75rem 0.85rem' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                              {(isAdmin || isMasterAdmin) && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleEditLocation(idx)}
                                    style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      gap: '0.2rem',
                                      padding: '0.3rem 0.55rem',
                                      borderRadius: '6px',
                                      border: '1px solid var(--border-light)',
                                      background: 'var(--bg-surface)',
                                      color: 'var(--text-primary)',
                                      fontSize: '0.75rem',
                                      cursor: 'pointer'
                                    }}
                                    title="Edit Location"
                                  >
                                    <Edit2 size={12} /> Edit
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveLocation(idx)}
                                    style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      padding: '0.3rem 0.55rem',
                                      borderRadius: '6px',
                                      border: '1px solid rgba(239, 68, 68, 0.3)',
                                      background: 'rgba(239, 68, 68, 0.08)',
                                      color: '#ef4444',
                                      fontSize: '0.75rem',
                                      cursor: 'pointer'
                                    }}
                                    title="Remove Location"
                                  >
                                    <Trash2 size={12} />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </MobileTableView>
              </div>
            )}
          </div>

          {/* Add / Edit Office Campus Modal */}
          {showLocationModal && (
            <div style={{
              position: 'fixed',
              inset: 0,
              backgroundColor: 'rgba(0,0,0,0.65)',
              backdropFilter: 'blur(4px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 9999,
              padding: '1rem'
            }}>
              <div className="card" style={{
                width: '100%',
                maxWidth: '560px',
                background: 'var(--bg-surface)',
                borderRadius: '16px',
                border: '1px solid var(--border-light)',
                padding: '1.5rem',
                boxShadow: '0 20px 40px rgba(0,0,0,0.35)',
                maxHeight: '90vh',
                overflowY: 'auto'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1.25rem', borderBottom: '1px solid var(--border-light)', paddingBottom: '0.75rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                    <MapPin size={22} color="#0ea5e9" />
                    <div>
                      <h3 style={{ fontSize: '1.15rem', fontWeight: 800, margin: 0, color: 'var(--text-primary)' }}>
                        {editingLocationIndex !== null ? 'Edit Office Geofence' : 'Add Office Geofence Campus'}
                      </h3>
                      <p style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', margin: '0.15rem 0 0 0' }}>
                        Set campus coordinates and allowed check-in radius
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowLocationModal(false)}
                    style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}
                  >
                    <X size={20} />
                  </button>
                </div>

                <form onSubmit={handleSaveLocationForm} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  {/* Branch / Plant Selector */}
                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.35rem' }}>
                      Branch / Manufacturing Plant *
                    </label>
                    <select
                      value={locationForm.branch_name || selectedShiftPolicyBranch}
                      onChange={(e) => setLocationForm({ ...locationForm, branch_name: e.target.value })}
                      style={{
                        width: '100%',
                        padding: '0.55rem 0.75rem',
                        borderRadius: '8px',
                        border: '1px solid var(--border-light)',
                        background: 'var(--bg-primary)',
                        color: 'var(--text-primary)',
                        fontSize: '0.85rem',
                        fontWeight: 600,
                        outline: 'none'
                      }}
                    >
                      {(effectiveBranchAccess?.isAllBranches || isAdmin || isMasterAdmin || scopedPolicyBranches.length > 1) && (
                        <option value="All Branches">All Branches (Company-wide Default)</option>
                      )}
                      {scopedPolicyBranches.map((b) => {
                        const bName = typeof b === 'string' ? b : (b.name || b.branch_name || b.code);
                        const bCode = b?.branch_code || b?.id || '';
                        return (
                          <option key={b.id || bName} value={bName}>
                            {bCode ? `${bCode} — ` : ''}{bName}
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.35rem' }}>
                      Campus / Unit Name *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Ludhiana Main Plant (NSMLR)"
                      value={locationForm.name}
                      onChange={(e) => setLocationForm({ ...locationForm, name: e.target.value })}
                      style={{
                        width: '100%',
                        padding: '0.55rem 0.75rem',
                        borderRadius: '8px',
                        border: '1px solid var(--border-light)',
                        background: 'var(--bg-primary)',
                        color: 'var(--text-primary)',
                        fontSize: '0.85rem'
                      }}
                    />
                  </div>

                  {/* Coordinates with Auto-Detect */}
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.35rem' }}>
                      <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                        GPS Coordinates (Latitude & Longitude) *
                      </label>
                      <button
                        type="button"
                        onClick={handleFetchCurrentCoordsForForm}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.3rem',
                          background: 'transparent',
                          border: 'none',
                          color: '#0ea5e9',
                          cursor: 'pointer',
                          fontSize: '0.78rem',
                          fontWeight: 700
                        }}
                      >
                        <Navigation size={13} /> Auto-Fill Current Device GPS
                      </button>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                      <input
                        type="number"
                        step="any"
                        required
                        placeholder="Latitude (e.g. 30.9010)"
                        value={locationForm.latitude}
                        onChange={(e) => setLocationForm({ ...locationForm, latitude: e.target.value })}
                        style={{
                          width: '100%',
                          padding: '0.55rem 0.75rem',
                          borderRadius: '8px',
                          border: '1px solid var(--border-light)',
                          background: 'var(--bg-primary)',
                          color: 'var(--text-primary)',
                          fontSize: '0.85rem'
                        }}
                      />
                      <input
                        type="number"
                        step="any"
                        required
                        placeholder="Longitude (e.g. 75.8573)"
                        value={locationForm.longitude}
                        onChange={(e) => setLocationForm({ ...locationForm, longitude: e.target.value })}
                        style={{
                          width: '100%',
                          padding: '0.55rem 0.75rem',
                          borderRadius: '8px',
                          border: '1px solid var(--border-light)',
                          background: 'var(--bg-primary)',
                          color: 'var(--text-primary)',
                          fontSize: '0.85rem'
                        }}
                      />
                    </div>
                  </div>

                  {/* Allowed Radius */}
                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.35rem' }}>
                      Allowed Check-in Radius (Meters) *
                    </label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.4rem' }}>
                      <input
                        type="number"
                        min="20"
                        max="10000"
                        required
                        value={locationForm.radius_meters}
                        onChange={(e) => setLocationForm({ ...locationForm, radius_meters: Number(e.target.value) })}
                        style={{
                          width: '120px',
                          padding: '0.55rem 0.75rem',
                          borderRadius: '8px',
                          border: '1px solid var(--border-light)',
                          background: 'var(--bg-primary)',
                          color: 'var(--text-primary)',
                          fontSize: '0.85rem',
                          fontWeight: 700
                        }}
                      />
                      <span style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>Meters</span>
                    </div>

                    <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                      {[100, 200, 300, 500, 1000].map((r) => (
                        <button
                          key={r}
                          type="button"
                          onClick={() => setLocationForm({ ...locationForm, radius_meters: r })}
                          style={{
                            padding: '0.25rem 0.6rem',
                            borderRadius: '6px',
                            border: locationForm.radius_meters === r ? '1px solid #0ea5e9' : '1px solid var(--border-light)',
                            background: locationForm.radius_meters === r ? 'rgba(14, 165, 233, 0.15)' : 'var(--bg-primary)',
                            color: locationForm.radius_meters === r ? '#0ea5e9' : 'var(--text-secondary)',
                            fontSize: '0.76rem',
                            fontWeight: 600,
                            cursor: 'pointer'
                          }}
                        >
                          {r}m {r === 200 ? '(Recommended)' : ''}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Address */}
                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.35rem' }}>
                      Plant Address / Landmark
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Focal Point Phase V, Ludhiana"
                      value={locationForm.address}
                      onChange={(e) => setLocationForm({ ...locationForm, address: e.target.value })}
                      style={{
                        width: '100%',
                        padding: '0.55rem 0.75rem',
                        borderRadius: '8px',
                        border: '1px solid var(--border-light)',
                        background: 'var(--bg-primary)',
                        color: 'var(--text-primary)',
                        fontSize: '0.85rem'
                      }}
                    />
                  </div>

                  {/* Active Status */}
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', cursor: 'pointer', fontSize: '0.84rem', fontWeight: 600 }}>
                    <input
                      type="checkbox"
                      checked={locationForm.is_active}
                      onChange={(e) => setLocationForm({ ...locationForm, is_active: e.target.checked })}
                      style={{ width: '16px', height: '16px' }}
                    />
                    Location is Active
                  </label>

                  {/* Actions */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '0.75rem', borderTop: '1px solid var(--border-light)', paddingTop: '1rem' }}>
                    <button
                      type="button"
                      onClick={() => setShowLocationModal(false)}
                      style={{
                        padding: '0.55rem 1rem',
                        borderRadius: '8px',
                        border: '1px solid var(--border-light)',
                        background: 'var(--bg-primary)',
                        color: 'var(--text-primary)',
                        fontSize: '0.85rem',
                        fontWeight: 600,
                        cursor: 'pointer'
                      }}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      style={{
                        padding: '0.55rem 1.25rem',
                        borderRadius: '8px',
                        border: 'none',
                        background: '#0ea5e9',
                        color: '#ffffff',
                        fontSize: '0.85rem',
                        fontWeight: 700,
                        cursor: 'pointer'
                      }}
                    >
                      {editingLocationIndex !== null ? 'Save Changes' : 'Add Campus'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

        </div>
      )}

      {/* ========================================================================================= */}
      {/* MODAL 1: APPLY MISSING ATTENDANCE / REGULARIZATION */}
      {/* ========================================================================================= */}
      {showApplyModal && (
        <div style={{
          position: 'fixed',
          inset: 0,
          backgroundColor: 'rgba(0,0,0,0.6)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '1rem'
        }}>
          <div className="card" style={{
            width: '100%',
            maxWidth: '520px',
            background: 'var(--bg-surface)',
            borderRadius: '16px',
            border: '1px solid var(--border-light)',
            padding: '1.5rem',
            boxShadow: '0 20px 40px rgba(0,0,0,0.3)',
            maxHeight: '90vh',
            overflowY: 'auto'
          }}>
            
            {/* Modal Header */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1.25rem', borderBottom: '1px solid var(--border-light)', paddingBottom: '0.75rem' }}>
              <div>
                <h3 style={{ fontSize: '1.15rem', fontWeight: 700, margin: 0 }}>Apply Missing Attendance</h3>
                <p style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', margin: '0.15rem 0 0 0' }}>
                  Request HOD approval for missed in/out punches
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowApplyModal(false)}
                style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSubmitRegularization} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              
              {/* Date */}
              <div>
                <label style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginBottom: '0.35rem' }}>
                  Date of Missing Attendance *
                </label>
                <input
                  type="date"
                  required
                  max={getTodayDateString()}
                  value={applyForm.attendanceDate}
                  onChange={(e) => setApplyForm({ ...applyForm, attendanceDate: e.target.value })}
                  style={{
                    width: '100%',
                    padding: '0.55rem 0.75rem',
                    borderRadius: '8px',
                    border: '1px solid var(--border-light)',
                    background: 'var(--bg-primary)',
                    color: 'var(--text-primary)',
                    fontSize: '0.88rem',
                    outline: 'none'
                  }}
                />
              </div>

              {/* Request Type */}
              <div>
                <label style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginBottom: '0.35rem' }}>
                  What punch was missed? *
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.5rem' }}>
                  {[
                    { id: 'MISSED_IN', label: 'Missed In' },
                    { id: 'MISSED_OUT', label: 'Missed Out' },
                    { id: 'BOTH', label: 'Both In & Out' }
                  ].map(t => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setApplyForm({ ...applyForm, requestType: t.id })}
                      style={{
                        padding: '0.5rem',
                        borderRadius: '8px',
                        border: applyForm.requestType === t.id ? '2px solid var(--accent-color)' : '1px solid var(--border-light)',
                        background: applyForm.requestType === t.id ? 'var(--nav-active-bg)' : 'var(--bg-primary)',
                        color: applyForm.requestType === t.id ? 'var(--accent-color)' : 'var(--text-primary)',
                        fontWeight: 600,
                        fontSize: '0.78rem',
                        cursor: 'pointer'
                      }}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Requested In Time & Out Time */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                {(applyForm.requestType === 'MISSED_IN' || applyForm.requestType === 'BOTH') && (
                  <div>
                    <label style={{ fontSize: '0.82rem', fontWeight: 600, color: '#16a34a', display: 'block', marginBottom: '0.35rem' }}>
                      Correct In Time *
                    </label>
                    <input
                      type="time"
                      required
                      value={applyForm.requestedInTime}
                      onChange={(e) => setApplyForm({ ...applyForm, requestedInTime: e.target.value })}
                      style={{
                        width: '100%',
                        padding: '0.55rem 0.75rem',
                        borderRadius: '8px',
                        border: '1px solid var(--border-light)',
                        background: 'var(--bg-primary)',
                        color: 'var(--text-primary)',
                        fontSize: '0.88rem',
                        outline: 'none'
                      }}
                    />
                  </div>
                )}

                {(applyForm.requestType === 'MISSED_OUT' || applyForm.requestType === 'BOTH') && (
                  <div>
                    <label style={{ fontSize: '0.82rem', fontWeight: 600, color: '#dc2626', display: 'block', marginBottom: '0.35rem' }}>
                      Correct Out Time *
                    </label>
                    <input
                      type="time"
                      required
                      value={applyForm.requestedOutTime}
                      onChange={(e) => setApplyForm({ ...applyForm, requestedOutTime: e.target.value })}
                      style={{
                        width: '100%',
                        padding: '0.55rem 0.75rem',
                        borderRadius: '8px',
                        border: '1px solid var(--border-light)',
                        background: 'var(--bg-primary)',
                        color: 'var(--text-primary)',
                        fontSize: '0.88rem',
                        outline: 'none'
                      }}
                    />
                  </div>
                )}
              </div>

              {/* Reason Category */}
              <div>
                <label style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginBottom: '0.35rem' }}>
                  Reason Category *
                </label>
                <select
                  value={applyForm.reasonType}
                  onChange={(e) => setApplyForm({ ...applyForm, reasonType: e.target.value })}
                  style={{
                    width: '100%',
                    padding: '0.55rem 0.75rem',
                    borderRadius: '8px',
                    border: '1px solid var(--border-light)',
                    background: 'var(--bg-primary)',
                    color: 'var(--text-primary)',
                    fontSize: '0.88rem',
                    outline: 'none'
                  }}
                >
                  {REASON_CATEGORIES.map(c => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>

              {/* Explanation Textarea */}
              <div>
                <label style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginBottom: '0.35rem' }}>
                  Explanation & Details for HOD *
                </label>
                <textarea
                  rows={3}
                  required
                  placeholder="Explain why you missed punching in/out and provide necessary context..."
                  value={applyForm.reasonDetails}
                  onChange={(e) => setApplyForm({ ...applyForm, reasonDetails: e.target.value })}
                  style={{
                    width: '100%',
                    padding: '0.55rem 0.75rem',
                    borderRadius: '8px',
                    border: '1px solid var(--border-light)',
                    background: 'var(--bg-primary)',
                    color: 'var(--text-primary)',
                    fontSize: '0.85rem',
                    outline: 'none',
                    resize: 'vertical'
                  }}
                />
              </div>

              {/* Error or Success feedback */}
              {applyError && (
                <div style={{ padding: '0.6rem', borderRadius: '8px', background: '#fee2e2', color: '#991b1b', fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <AlertCircle size={15} /> {applyError}
                </div>
              )}
              {applySuccess && (
                <div style={{ padding: '0.6rem', borderRadius: '8px', background: '#dcfce7', color: '#166534', fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <CheckCircle2 size={15} /> {applySuccess}
                </div>
              )}

              {/* Submit Buttons */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '0.5rem' }}>
                <button
                  type="button"
                  onClick={() => setShowApplyModal(false)}
                  style={{
                    padding: '0.55rem 1rem',
                    borderRadius: '8px',
                    border: '1px solid var(--border-light)',
                    background: 'var(--bg-primary)',
                    color: 'var(--text-secondary)',
                    fontSize: '0.85rem',
                    cursor: 'pointer'
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={applying}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.4rem',
                    padding: '0.55rem 1.25rem',
                    borderRadius: '8px',
                    border: 'none',
                    background: 'var(--accent-color)',
                    color: '#ffffff',
                    fontSize: '0.85rem',
                    fontWeight: 600,
                    cursor: applying ? 'not-allowed' : 'pointer'
                  }}
                >
                  <Send size={15} /> {applying ? 'Submitting...' : 'Submit to HOD'}
                </button>
              </div>

            </form>
          </div>
        </div>
      )}

      {/* ========================================================================================= */}
      {/* MODAL 2: HOD ACTION (APPROVE / REJECT) */}
      {/* ========================================================================================= */}
      {actionModal && (
        <div style={{
          position: 'fixed',
          inset: 0,
          backgroundColor: 'rgba(0,0,0,0.6)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '1rem'
        }}>
          <div className="card" style={{
            width: '100%',
            maxWidth: '460px',
            background: 'var(--bg-surface)',
            borderRadius: '16px',
            border: '1px solid var(--border-light)',
            padding: '1.5rem',
            boxShadow: '0 20px 40px rgba(0,0,0,0.3)'
          }}>
            
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '1rem' }}>
              <div style={{
                width: '36px',
                height: '36px',
                borderRadius: '10px',
                background: actionModal.type === 'APPROVE' ? '#dcfce7' : '#fee2e2',
                color: actionModal.type === 'APPROVE' ? '#166534' : '#991b1b',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}>
                {actionModal.type === 'APPROVE' ? <CheckCircle2 size={20} /> : <XCircle size={20} />}
              </div>
              <div>
                <h3 style={{ fontSize: '1.1rem', fontWeight: 700, margin: 0 }}>
                  {actionModal.type === 'APPROVE' ? 'Approve Regularization' : 'Reject Regularization'}
                </h3>
                <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                  Employee: <strong>{actionModal.request?.emp_name}</strong> • Date: <strong>{actionModal.request?.attendance_date}</strong>
                </span>
              </div>
            </div>

            {actionModal.type === 'APPROVE' ? (
              <p style={{ fontSize: '0.85rem', color: 'var(--text-primary)', lineHeight: 1.5, marginBottom: '1rem' }}>
                Approving this request will <strong>immediately update this employee's attendance record</strong> on <strong>{actionModal.request?.attendance_date}</strong> with the requested punch times.
              </p>
            ) : (
              <p style={{ fontSize: '0.85rem', color: 'var(--text-primary)', lineHeight: 1.5, marginBottom: '1rem' }}>
                Please specify the reason for rejecting this regularization request.
              </p>
            )}

            <div style={{ marginBottom: '1.25rem' }}>
              <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginBottom: '0.35rem' }}>
                HOD Remarks {actionModal.type === 'REJECT' ? '*' : '(Optional)'}
              </label>
              <textarea
                rows={2}
                placeholder={actionModal.type === 'APPROVE' ? 'e.g., Approved, verified with client schedule.' : 'e.g., Rejected due to unverified attendance.'}
                value={actionRemarks}
                onChange={(e) => setActionRemarks(e.target.value)}
                style={{
                  width: '100%',
                  padding: '0.5rem 0.75rem',
                  borderRadius: '8px',
                  border: '1px solid var(--border-light)',
                  background: 'var(--bg-primary)',
                  color: 'var(--text-primary)',
                  fontSize: '0.85rem',
                  outline: 'none',
                  resize: 'vertical'
                }}
              />
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '0.75rem' }}>
              <button
                type="button"
                disabled={processingAction}
                onClick={() => { setActionModal(null); setActionRemarks(''); }}
                style={{
                  padding: '0.5rem 1rem',
                  borderRadius: '8px',
                  border: '1px solid var(--border-light)',
                  background: 'var(--bg-primary)',
                  color: 'var(--text-secondary)',
                  fontSize: '0.85rem',
                  cursor: 'pointer'
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={processingAction}
                onClick={handleExecuteHodAction}
                style={{
                  padding: '0.5rem 1.25rem',
                  borderRadius: '8px',
                  border: 'none',
                  background: actionModal.type === 'APPROVE' ? '#16a34a' : '#dc2626',
                  color: '#ffffff',
                  fontSize: '0.85rem',
                  fontWeight: 600,
                  cursor: processingAction ? 'not-allowed' : 'pointer'
                }}
              >
                {processingAction ? 'Processing...' : (actionModal.type === 'APPROVE' ? 'Confirm Approval' : 'Confirm Rejection')}
              </button>
            </div>

          </div>
        </div>
      )}

      {/* ========================================================================================= */}
      {/* MODAL 3: BULK HOD ACTION (BATCH APPROVE / BATCH REJECT) */}
      {/* ========================================================================================= */}
      {bulkActionModal && (
        <div style={{
          position: 'fixed',
          inset: 0,
          backgroundColor: 'rgba(0,0,0,0.6)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '1rem'
        }}>
          <div className="card" style={{
            width: '100%',
            maxWidth: '480px',
            background: 'var(--bg-surface)',
            borderRadius: '16px',
            border: '1px solid var(--border-light)',
            padding: '1.5rem',
            boxShadow: '0 20px 40px rgba(0,0,0,0.3)'
          }}>
            
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '1rem' }}>
              <div style={{
                width: '38px',
                height: '38px',
                borderRadius: '10px',
                background: bulkActionModal.type === 'APPROVE' ? '#dcfce7' : '#fee2e2',
                color: bulkActionModal.type === 'APPROVE' ? '#166534' : '#991b1b',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}>
                {bulkActionModal.type === 'APPROVE' ? <CheckCircle2 size={22} /> : <XCircle size={22} />}
              </div>
              <div>
                <h3 style={{ fontSize: '1.1rem', fontWeight: 700, margin: 0 }}>
                  {bulkActionModal.type === 'APPROVE' ? 'Batch Approve Requests' : 'Batch Reject Requests'}
                </h3>
                <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                  Total Selected: <strong>{selectedHodRequests.size} requests</strong>
                </span>
              </div>
            </div>

            {bulkActionModal.type === 'APPROVE' ? (
              <p style={{ fontSize: '0.85rem', color: 'var(--text-primary)', lineHeight: 1.5, marginBottom: '1rem' }}>
                Are you sure you want to approve all <strong>{selectedHodRequests.size}</strong> selected regularization requests? This will <strong>instantly update all attendance records</strong> for their respective dates.
              </p>
            ) : (
              <p style={{ fontSize: '0.85rem', color: 'var(--text-primary)', lineHeight: 1.5, marginBottom: '1rem' }}>
                Please specify a reason for batch rejecting <strong>{selectedHodRequests.size}</strong> selected requests.
              </p>
            )}

            <div style={{ marginBottom: '1.25rem' }}>
              <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginBottom: '0.35rem' }}>
                Batch Remarks {bulkActionModal.type === 'REJECT' ? '*' : '(Optional)'}
              </label>
              <textarea
                rows={2}
                placeholder={bulkActionModal.type === 'APPROVE' ? 'e.g., Bulk approved after team verification.' : 'e.g., Rejected due to invalid punch requests.'}
                value={bulkRemarks}
                onChange={(e) => setBulkRemarks(e.target.value)}
                style={{
                  width: '100%',
                  padding: '0.5rem 0.75rem',
                  borderRadius: '8px',
                  border: '1px solid var(--border-light)',
                  background: 'var(--bg-primary)',
                  color: 'var(--text-primary)',
                  fontSize: '0.85rem',
                  outline: 'none',
                  resize: 'vertical'
                }}
              />
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '0.75rem' }}>
              <button
                type="button"
                disabled={bulkActionLoading}
                onClick={() => { setBulkActionModal(null); setBulkRemarks(''); }}
                style={{
                  padding: '0.5rem 1rem',
                  borderRadius: '8px',
                  border: '1px solid var(--border-light)',
                  background: 'var(--bg-primary)',
                  color: 'var(--text-secondary)',
                  fontSize: '0.85rem',
                  cursor: 'pointer'
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={bulkActionLoading}
                onClick={handleProcessBulkHodAction}
                style={{
                  padding: '0.5rem 1.25rem',
                  borderRadius: '8px',
                  border: 'none',
                  background: bulkActionModal.type === 'APPROVE' ? '#16a34a' : '#dc2626',
                  color: '#ffffff',
                  fontSize: '0.85rem',
                  fontWeight: 600,
                  cursor: bulkActionLoading ? 'not-allowed' : 'pointer'
                }}
              >
                {bulkActionLoading ? 'Processing Batch...' : (bulkActionModal.type === 'APPROVE' ? `Confirm Approve (${selectedHodRequests.size})` : `Confirm Reject (${selectedHodRequests.size})`)}
              </button>
            </div>

          </div>
        </div>
      )}

      {/* Modal 1: Apply Leave Modal */}
      {showApplyLeaveModal && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0, 0, 0, 0.65)',
          zIndex: 9999,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '1rem',
          backdropFilter: 'blur(3px)'
        }}>
          <div className="card" style={{
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-light)',
            borderRadius: '16px',
            padding: '1.5rem',
            maxWidth: '560px',
            width: '100%',
            maxHeight: '90vh',
            overflowY: 'auto',
            boxShadow: '0 20px 40px rgba(0,0,0,0.3)'
          }}>
            {/* Header */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1.25rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                <div style={{
                  width: '38px',
                  height: '38px',
                  borderRadius: '10px',
                  background: 'rgba(37, 99, 235, 0.1)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--accent-color, #2563eb)'
                }}>
                  <Calendar size={20} />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700, color: 'var(--text-primary)' }}>Apply for Leave</h3>
                  <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--text-secondary)' }}>Submit official leave request to your HOD</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowApplyLeaveModal(false)}
                style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}
              >
                <X size={20} />
              </button>
            </div>

            {/* Mini Balance Ledger Overview */}
            {leaveBalance && (
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, 1fr)',
                gap: '0.6rem',
                padding: '0.75rem',
                background: 'var(--bg-primary)',
                borderRadius: '10px',
                border: '1px solid var(--border-light)',
                marginBottom: '1.25rem'
              }}>
                <div style={{ textAlign: 'center' }}>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', fontWeight: 600 }}>Casual (CL)</div>
                  <div style={{ fontSize: '1.1rem', fontWeight: 800, color: '#2563eb' }}>{leaveBalance.cl?.remaining ?? 0} <span style={{ fontSize: '0.7rem', fontWeight: 500, color: 'var(--text-secondary)' }}>/ {leaveBalance.cl?.quota ?? 8}</span></div>
                </div>
                <div style={{ textAlign: 'center' }}>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', fontWeight: 600 }}>Sick (SL)</div>
                  <div style={{ fontSize: '1.1rem', fontWeight: 800, color: '#16a34a' }}>{leaveBalance.sl?.remaining ?? 0} <span style={{ fontSize: '0.7rem', fontWeight: 500, color: 'var(--text-secondary)' }}>/ {leaveBalance.sl?.quota ?? 6}</span></div>
                </div>
                <div style={{ textAlign: 'center' }}>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', fontWeight: 600 }}>Earned (EL)</div>
                  {leaveBalance.el?.isLocked ? (
                    <div>
                      <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#d97706', background: '#fef3c7', padding: '0.15rem 0.4rem', borderRadius: '4px' }}>🔒 Locked</span>
                      <div style={{ fontSize: '0.65rem', color: 'var(--text-secondary)', marginTop: '2px' }}>{leaveBalance.el?.lockReason || '1-Yr Lockin'}</div>
                    </div>
                  ) : (
                    <div style={{ fontSize: '1.1rem', fontWeight: 800, color: '#9333ea' }}>{leaveBalance.el?.remaining ?? 0} <span style={{ fontSize: '0.7rem', fontWeight: 500, color: 'var(--text-secondary)' }}>/ {leaveBalance.el?.quota ?? 15}</span></div>
                  )}
                </div>
                <div style={{ textAlign: 'center' }}>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', fontWeight: 600 }}>Comp-Off (CPL)</div>
                  <div style={{ fontSize: '1.1rem', fontWeight: 800, color: '#4f46e5' }}>{leaveBalance.cpl?.balance ?? 0} <span style={{ fontSize: '0.7rem', fontWeight: 500, color: 'var(--text-secondary)' }}>/ {leaveBalance.cpl?.earned ?? 0}</span></div>
                </div>
              </div>
            )}

            {/* Form */}
            <form onSubmit={handleApplyLeaveSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.35rem' }}>
                  Leave Type *
                </label>
                <select
                  value={leaveForm.leave_type}
                  onChange={(e) => setLeaveForm({ ...leaveForm, leave_type: e.target.value })}
                  style={{
                    width: '100%',
                    padding: '0.55rem 0.75rem',
                    borderRadius: '8px',
                    border: '1px solid var(--border-light)',
                    background: 'var(--bg-primary)',
                    color: 'var(--text-primary)',
                    fontSize: '0.85rem'
                  }}
                >
                  <option value="CL">Casual Leave (CL) - Short notice / Personal</option>
                  <option value="SL">Sick Leave (SL) - Health & Medical</option>
                  <option value="EL" disabled={leaveBalance?.el?.isLocked}>Earned / Privilege Leave (EL) {leaveBalance?.el?.isLocked ? '(🔒 Locked - 1 Yr Probation)' : ''}</option>
                  <option value="CPL" disabled={!leaveBalance?.cpl?.balance || leaveBalance.cpl.balance <= 0}>
                    Compensatory Off (CPL) {!leaveBalance?.cpl?.balance || leaveBalance.cpl.balance <= 0 ? '(0 Available - Earned on Sundays/Holidays)' : `(${leaveBalance.cpl.balance} Day(s) Available)`}
                  </option>
                  <option value="HD-L">Half Day Leave (0.5 Day)</option>
                  <option value="LWP">Leave Without Pay (LWP / Loss of Pay)</option>
                </select>
                {leaveForm.leave_type === 'EL' && leaveBalance?.el?.isLocked && (
                  <p style={{ margin: '0.3rem 0 0 0', fontSize: '0.75rem', color: '#dc2626' }}>
                    ⚠️ EL is locked during your 1-year probation period. It will unlock on {leaveBalance.el.unlocksOn || 'completion of 12 months'}.
                  </p>
                )}
              </div>

              {leaveForm.leave_type === 'HD-L' && (
                <div>
                  <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.35rem' }}>
                    Session
                  </label>
                  <select
                    value={leaveForm.half_day_session}
                    onChange={(e) => setLeaveForm({ ...leaveForm, half_day_session: e.target.value })}
                    style={{
                      width: '100%',
                      padding: '0.55rem 0.75rem',
                      borderRadius: '8px',
                      border: '1px solid var(--border-light)',
                      background: 'var(--bg-primary)',
                      color: 'var(--text-primary)',
                      fontSize: '0.85rem'
                    }}
                  >
                    <option value="FIRST_HALF">First Half (Morning to Midday)</option>
                    <option value="SECOND_HALF">Second Half (Post Lunch to Evening)</option>
                  </select>
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: leaveForm.leave_type === 'HD-L' ? '1fr' : '1fr 1fr', gap: '0.75rem' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.35rem' }}>
                    {leaveForm.leave_type === 'HD-L' ? 'Leave Date *' : 'From Date *'}
                  </label>
                  <input
                    type="date"
                    required
                    value={leaveForm.from_date}
                    onChange={(e) => {
                      const val = e.target.value;
                      setLeaveForm(prev => ({
                        ...prev,
                        from_date: val,
                        to_date: prev.leave_type === 'HD-L' ? val : (prev.to_date < val ? val : prev.to_date)
                      }));
                    }}
                    style={{
                      width: '100%',
                      padding: '0.55rem 0.75rem',
                      borderRadius: '8px',
                      border: '1px solid var(--border-light)',
                      background: 'var(--bg-primary)',
                      color: 'var(--text-primary)',
                      fontSize: '0.85rem'
                    }}
                  />
                </div>
                {leaveForm.leave_type !== 'HD-L' && (
                  <div>
                    <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.35rem' }}>
                      To Date *
                    </label>
                    <input
                      type="date"
                      required
                      min={leaveForm.from_date}
                      value={leaveForm.to_date}
                      onChange={(e) => setLeaveForm({ ...leaveForm, to_date: e.target.value })}
                      style={{
                        width: '100%',
                        padding: '0.55rem 0.75rem',
                        borderRadius: '8px',
                        border: '1px solid var(--border-light)',
                        background: 'var(--bg-primary)',
                        color: 'var(--text-primary)',
                        fontSize: '0.85rem'
                      }}
                    />
                  </div>
                )}
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.35rem' }}>
                  Reason for Leave *
                </label>
                <textarea
                  required
                  rows={3}
                  placeholder="Please describe reason for leave application..."
                  value={leaveForm.reason}
                  onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })}
                  style={{
                    width: '100%',
                    padding: '0.55rem 0.75rem',
                    borderRadius: '8px',
                    border: '1px solid var(--border-light)',
                    background: 'var(--bg-primary)',
                    color: 'var(--text-primary)',
                    fontSize: '0.85rem',
                    resize: 'vertical'
                  }}
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '0.5rem' }}>
                <button
                  type="button"
                  onClick={() => setShowApplyLeaveModal(false)}
                  style={{
                    padding: '0.55rem 1rem',
                    borderRadius: '8px',
                    border: '1px solid var(--border-light)',
                    background: 'var(--bg-primary)',
                    color: 'var(--text-secondary)',
                    fontSize: '0.85rem',
                    cursor: 'pointer'
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={applyingLeave || (leaveForm.leave_type === 'EL' && leaveBalance?.el?.isLocked)}
                  style={{
                    padding: '0.55rem 1.25rem',
                    borderRadius: '8px',
                    border: 'none',
                    background: 'var(--accent-color, #2563eb)',
                    color: '#ffffff',
                    fontSize: '0.85rem',
                    fontWeight: 700,
                    cursor: (applyingLeave || (leaveForm.leave_type === 'EL' && leaveBalance?.el?.isLocked)) ? 'not-allowed' : 'pointer',
                    opacity: (applyingLeave || (leaveForm.leave_type === 'EL' && leaveBalance?.el?.isLocked)) ? 0.6 : 1
                  }}
                >
                  {applyingLeave ? 'Submitting...' : 'Submit Application'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 2: HOD Leave Approve / Reject Action Modal */}
      {leaveActionModal && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0, 0, 0, 0.65)',
          zIndex: 9999,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '1rem',
          backdropFilter: 'blur(3px)'
        }}>
          <div className="card" style={{
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-light)',
            borderRadius: '16px',
            padding: '1.5rem',
            maxWidth: '480px',
            width: '100%',
            boxShadow: '0 20px 40px rgba(0,0,0,0.3)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '1rem' }}>
              <div style={{
                width: '38px',
                height: '38px',
                borderRadius: '10px',
                background: leaveActionModal.type === 'APPROVE' ? 'rgba(22, 163, 74, 0.1)' : 'rgba(220, 38, 38, 0.1)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: leaveActionModal.type === 'APPROVE' ? '#16a34a' : '#dc2626'
              }}>
                {leaveActionModal.type === 'APPROVE' ? <CheckCircle2 size={22} /> : <XCircle size={22} />}
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                  {leaveActionModal.type === 'APPROVE' ? 'Approve Leave Request' : 'Reject Leave Request'}
                </h3>
                <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                  Employee: <strong>{leaveActionModal.request?.emp_name}</strong> ({leaveActionModal.request?.emp_email})
                </p>
              </div>
            </div>

            <div style={{
              background: 'var(--bg-primary)',
              padding: '0.85rem',
              borderRadius: '10px',
              border: '1px solid var(--border-light)',
              marginBottom: '1rem',
              fontSize: '0.82rem'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.35rem' }}>
                <span style={{ color: 'var(--text-secondary)' }}>Leave Type:</span>
                <strong>{leaveActionModal.request?.leave_type}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.35rem' }}>
                <span style={{ color: 'var(--text-secondary)' }}>Duration:</span>
                <strong>{leaveActionModal.request?.from_date} to {leaveActionModal.request?.to_date} ({leaveActionModal.request?.days_count} day(s))</strong>
              </div>
              <div>
                <span style={{ color: 'var(--text-secondary)' }}>Reason: </span>
                <span style={{ fontStyle: 'italic' }}>"{leaveActionModal.request?.reason}"</span>
              </div>
            </div>

            <div style={{ marginBottom: '1.25rem' }}>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.35rem' }}>
                HOD Remarks {leaveActionModal.type === 'REJECT' ? '*' : '(Optional)'}
              </label>
              <textarea
                rows={2}
                placeholder={leaveActionModal.type === 'APPROVE' ? 'e.g., Approved as per discussion.' : 'e.g., Project delivery pending on selected dates.'}
                value={leaveActionModal.remarks || ''}
                onChange={(e) => setLeaveActionModal({ ...leaveActionModal, remarks: e.target.value })}
                style={{
                  width: '100%',
                  padding: '0.55rem 0.75rem',
                  borderRadius: '8px',
                  border: '1px solid var(--border-light)',
                  background: 'var(--bg-primary)',
                  color: 'var(--text-primary)',
                  fontSize: '0.85rem',
                  resize: 'vertical'
                }}
              />
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '0.75rem' }}>
              <button
                type="button"
                disabled={processingLeaveAction}
                onClick={() => setLeaveActionModal(null)}
                style={{
                  padding: '0.55rem 1rem',
                  borderRadius: '8px',
                  border: '1px solid var(--border-light)',
                  background: 'var(--bg-primary)',
                  color: 'var(--text-secondary)',
                  fontSize: '0.85rem',
                  cursor: 'pointer'
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={processingLeaveAction || (leaveActionModal.type === 'REJECT' && !leaveActionModal.remarks?.trim())}
                onClick={handleProcessLeaveAction}
                style={{
                  padding: '0.55rem 1.25rem',
                  borderRadius: '8px',
                  border: 'none',
                  background: leaveActionModal.type === 'APPROVE' ? '#16a34a' : '#dc2626',
                  color: '#ffffff',
                  fontSize: '0.85rem',
                  fontWeight: 700,
                  cursor: processingLeaveAction ? 'not-allowed' : 'pointer'
                }}
              >
                {processingLeaveAction ? 'Processing...' : (leaveActionModal.type === 'APPROVE' ? 'Confirm Approval' : 'Confirm Rejection')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal 3: Leave Adjustment in Export Prompt Modal (User Requested!) */}
      {showLeaveAdjustPromptModal && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0, 0, 0, 0.65)',
          zIndex: 9999,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '1rem',
          backdropFilter: 'blur(3px)'
        }}>
          <div className="card" style={{
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-light)',
            borderRadius: '16px',
            padding: '1.75rem',
            maxWidth: '520px',
            width: '100%',
            boxShadow: '0 20px 40px rgba(0,0,0,0.3)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1rem' }}>
              <div style={{
                width: '42px',
                height: '42px',
                borderRadius: '12px',
                background: 'rgba(37, 99, 235, 0.1)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--accent-color, #2563eb)'
              }}>
                <Download size={22} />
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                  Export Monthly Attendance Report
                </h3>
                <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                  Choose how approved employee leaves should be processed in this export
                </p>
              </div>
            </div>

            <div style={{
              background: 'rgba(37, 99, 235, 0.05)',
              border: '1px solid rgba(37, 99, 235, 0.2)',
              borderRadius: '12px',
              padding: '1rem',
              marginBottom: '1.25rem'
            }}>
              <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-primary)', lineHeight: 1.5 }}>
                <strong>Aapki report me Approved Leaves ko salary me adjust karna chahte hain ya Raw Attendance nikalni hai?</strong>
              </p>
              <p style={{ margin: '0.5rem 0 0 0', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                • <strong>Adjust Leaves (Paid)</strong>: CL, SL aur EL ko paid days me count karke Net Salary and Payable Days calculate honge.<br />
                • <strong>Raw Attendance Only</strong>: Sirf physical/biometric punch aur present/absent data aayega, bina leaves credit ke.
              </p>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
              <button
                type="button"
                onClick={() => {
                  setShowLeaveAdjustPromptModal(false);
                  executeExportMonthlyMatrixCSV(true);
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '0.85rem 1.2rem',
                  borderRadius: '10px',
                  border: 'none',
                  background: '#16a34a',
                  color: '#ffffff',
                  fontWeight: 700,
                  fontSize: '0.88rem',
                  cursor: 'pointer',
                  boxShadow: '0 4px 12px rgba(22, 163, 74, 0.25)'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <CheckCircle2 size={18} />
                  <span>🟢 Adjust Approved Leaves (Paid in Salary)</span>
                </div>
                <ArrowRight size={16} />
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowLeaveAdjustPromptModal(false);
                  executeExportMonthlyMatrixCSV(false);
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '0.85rem 1.2rem',
                  borderRadius: '10px',
                  border: '1px solid var(--border-light)',
                  background: 'var(--bg-primary)',
                  color: 'var(--text-primary)',
                  fontWeight: 600,
                  fontSize: '0.88rem',
                  cursor: 'pointer'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <FileSpreadsheet size={18} color="var(--text-secondary)" />
                  <span>⚪ Raw Attendance Only (Without Leaves)</span>
                </div>
                <ArrowRight size={16} color="var(--text-secondary)" />
              </button>

              <button
                type="button"
                onClick={() => setShowLeaveAdjustPromptModal(false)}
                style={{
                  padding: '0.55rem',
                  borderRadius: '8px',
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--text-secondary)',
                  fontSize: '0.82rem',
                  cursor: 'pointer',
                  textAlign: 'center',
                  marginTop: '0.25rem'
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notification Alert */}
      {leaveToast && (
        <div style={{
          position: 'fixed',
          bottom: '24px',
          right: '24px',
          zIndex: 10000,
          background: leaveToast.type === 'success' ? '#16a34a' : leaveToast.type === 'warning' ? '#b45309' : '#dc2626',
          color: '#ffffff',
          padding: '0.75rem 1.25rem',
          borderRadius: '10px',
          boxShadow: '0 8px 24px rgba(0,0,0,0.2)',
          display: 'flex',
          alignItems: 'center',
          gap: '0.6rem',
          fontSize: '0.85rem',
          fontWeight: 600
        }}>
          {leaveToast.type === 'success' ? <CheckCircle2 size={18} /> : <AlertTriangle size={18} />}
          <span>{leaveToast.message}</span>
          <button
            type="button"
            onClick={() => setLeaveToast(null)}
            style={{ background: 'transparent', border: 'none', color: '#ffffff', cursor: 'pointer', padding: 0, marginLeft: '0.5rem' }}
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* Modal 4: Grant CPL Credit Modal (Admin / HOD) */}
      {cplGrantModal.show && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0, 0, 0, 0.65)',
          zIndex: 9999,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '1rem',
          backdropFilter: 'blur(3px)'
        }}>
          <div className="card" style={{
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-light)',
            borderRadius: '16px',
            padding: '1.5rem',
            maxWidth: '520px',
            width: '100%',
            boxShadow: '0 20px 40px rgba(0,0,0,0.3)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1.25rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                <div style={{
                  width: '38px',
                  height: '38px',
                  borderRadius: '10px',
                  background: 'rgba(79, 70, 229, 0.1)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#4f46e5'
                }}>
                  <Award size={20} />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700, color: 'var(--text-primary)' }}>Grant Compensatory Off (CPL)</h3>
                  <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--text-secondary)' }}>Credit CPL to employee for Sunday or Holiday extra work</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCplGrantModal({ show: false, email: '', empName: '', days: 1.0, reason: '', workDate: getTodayDateString(), validityDays: 60 })}
                style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleGrantCplSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.35rem' }}>
                  Employee Email *
                </label>
                <input
                  type="email"
                  required
                  placeholder="employee@domain.com"
                  value={cplGrantModal.email}
                  onChange={(e) => setCplGrantModal({ ...cplGrantModal, email: e.target.value })}
                  style={{
                    width: '100%',
                    padding: '0.55rem 0.75rem',
                    borderRadius: '8px',
                    border: '1px solid var(--border-light)',
                    background: 'var(--bg-primary)',
                    color: 'var(--text-primary)',
                    fontSize: '0.85rem'
                  }}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.35rem' }}>
                    Credit Days *
                  </label>
                  <select
                    value={cplGrantModal.days}
                    onChange={(e) => setCplGrantModal({ ...cplGrantModal, days: Number(e.target.value) })}
                    style={{
                      width: '100%',
                      padding: '0.55rem 0.75rem',
                      borderRadius: '8px',
                      border: '1px solid var(--border-light)',
                      background: 'var(--bg-primary)',
                      color: 'var(--text-primary)',
                      fontSize: '0.85rem'
                    }}
                  >
                    <option value={1.0}>1.0 Day (Full CPL)</option>
                    <option value={0.5}>0.5 Day (Half CPL)</option>
                  </select>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.35rem' }}>
                    Work Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={cplGrantModal.workDate}
                    onChange={(e) => setCplGrantModal({ ...cplGrantModal, workDate: e.target.value })}
                    style={{
                      width: '100%',
                      padding: '0.55rem 0.75rem',
                      borderRadius: '8px',
                      border: '1px solid var(--border-light)',
                      background: 'var(--bg-primary)',
                      color: 'var(--text-primary)',
                      fontSize: '0.85rem'
                    }}
                  />
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.35rem' }}>
                  Reason / Assignment Note *
                </label>
                <textarea
                  required
                  rows={3}
                  placeholder="e.g. Worked on Sunday for emergency maintenance / inventory audit"
                  value={cplGrantModal.reason}
                  onChange={(e) => setCplGrantModal({ ...cplGrantModal, reason: e.target.value })}
                  style={{
                    width: '100%',
                    padding: '0.55rem 0.75rem',
                    borderRadius: '8px',
                    border: '1px solid var(--border-light)',
                    background: 'var(--bg-primary)',
                    color: 'var(--text-primary)',
                    fontSize: '0.85rem',
                    resize: 'none'
                  }}
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '0.6rem', marginTop: '0.5rem' }}>
                <button
                  type="button"
                  onClick={() => setCplGrantModal({ show: false, email: '', empName: '', days: 1.0, reason: '', workDate: getTodayDateString(), validityDays: 60 })}
                  style={{
                    padding: '0.55rem 1rem',
                    borderRadius: '8px',
                    border: '1px solid var(--border-light)',
                    background: 'var(--bg-primary)',
                    color: 'var(--text-primary)',
                    fontSize: '0.85rem',
                    fontWeight: 600,
                    cursor: 'pointer'
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={processingCplGrant}
                  style={{
                    padding: '0.55rem 1.25rem',
                    borderRadius: '8px',
                    border: 'none',
                    background: '#4f46e5',
                    color: '#ffffff',
                    fontSize: '0.85rem',
                    fontWeight: 700,
                    cursor: processingCplGrant ? 'not-allowed' : 'pointer',
                    boxShadow: '0 2px 8px rgba(79, 70, 229, 0.3)'
                  }}
                >
                  {processingCplGrant ? 'Crediting...' : 'Confirm Credit CPL'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 5: Direct Attendance Correction Modal (Admin / HOD) */}
      {correctionModalOpen && (
        <div style={{
          position: 'fixed',
          inset: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.65)',
          zIndex: 9999,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '1rem',
          backdropFilter: 'blur(3px)'
        }}>
          <div style={{
            background: 'var(--bg-surface, #ffffff)',
            borderRadius: '16px',
            border: '1px solid var(--border-light, #e2e8f0)',
            boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.2), 0 10px 10px -5px rgba(0, 0, 0, 0.08)',
            width: '100%',
            maxWidth: '560px',
            maxHeight: '90vh',
            overflowY: 'auto',
            padding: '1.5rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '1.25rem'
          }}>
            {/* Modal Header */}
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', borderBottom: '1px solid var(--border-light, #e2e8f0)', paddingBottom: '0.85rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                <div style={{ width: '40px', height: '40px', borderRadius: '10px', background: 'rgba(37, 99, 235, 0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--accent-color, #2563eb)' }}>
                  <Plus size={22} />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                    + Add Manual Attendance
                  </h3>
                  <p style={{ margin: '0.15rem 0 0 0', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                    Admin / HOD Manual Attendance Entry & Override
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCorrectionModalOpen(false)}
                disabled={savingCorrection}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-secondary)',
                  cursor: 'pointer',
                  padding: '0.25rem',
                  borderRadius: '6px'
                }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Error Banner */}
            {correctionError && (
              <div style={{
                padding: '0.75rem 1rem',
                borderRadius: '8px',
                background: '#fef2f2',
                border: '1px solid #fecaca',
                color: '#b91c1c',
                fontSize: '0.82rem',
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem'
              }}>
                <AlertCircle size={15} />
                <span>{correctionError}</span>
              </div>
            )}

            {/* Employee Selection / Display with Search & Select Combobox */}
            <div ref={empDropdownRef} style={{ position: 'relative' }}>
              <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                Employee (Search & Select)
              </label>

              {/* Search input field */}
              <div style={{ position: 'relative' }}>
                <Search size={15} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-secondary)', pointerEvents: 'none' }} />
                <input
                  type="text"
                  placeholder="Type name, Emp ID, department, or designation..."
                  value={empSearchQuery}
                  onFocus={() => setEmpDropdownOpen(true)}
                  onChange={(e) => {
                    setEmpSearchQuery(e.target.value);
                    setEmpDropdownOpen(true);
                  }}
                  style={{
                    width: '100%',
                    padding: '0.55rem 2rem 0.55rem 2.1rem',
                    borderRadius: '8px',
                    border: '1px solid ' + (empDropdownOpen ? 'var(--accent-color, #2563eb)' : 'var(--border-light, #e2e8f0)'),
                    background: 'var(--bg-primary, #f8fafc)',
                    color: 'var(--text-primary)',
                    fontSize: '0.85rem',
                    outline: 'none',
                    boxSizing: 'border-box'
                  }}
                />
                {empSearchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setEmpSearchQuery('');
                      setCorrectionTarget(prev => ({ ...prev, email: '', emp_name: '', emp_code: '', department: '', designation: '' }));
                      setEmpDropdownOpen(true);
                    }}
                    style={{
                      position: 'absolute',
                      right: '10px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'transparent',
                      border: 'none',
                      color: 'var(--text-secondary)',
                      cursor: 'pointer',
                      padding: 0
                    }}
                    title="Clear search"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              {/* Selected Employee summary card (Shows Name without duplicate ID, and Department • Designation) */}
              {correctionTarget.email && (
                <div style={{
                  marginTop: '0.45rem',
                  padding: '0.65rem 0.85rem',
                  borderRadius: '8px',
                  background: 'rgba(37, 99, 235, 0.08)',
                  border: '1px solid rgba(37, 99, 235, 0.25)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '0.5rem'
                }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--text-primary)' }}>
                      {formatEmpDisplayName(correctionTarget)}
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--accent-color, #2563eb)', fontWeight: 600, marginTop: '0.1rem' }}>
                      {formatEmpSubDetails(correctionTarget)}
                    </div>
                  </div>
                  <span style={{ fontSize: '0.72rem', padding: '0.2rem 0.5rem', borderRadius: '6px', background: '#dcfce7', color: '#166534', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                    <Check size={12} /> Selected
                  </span>
                </div>
              )}

              {/* Floating filtered results dropdown */}
              {empDropdownOpen && (
                <div style={{
                  position: 'absolute',
                  top: '100%',
                  left: 0,
                  right: 0,
                  marginTop: '4px',
                  background: 'var(--bg-surface, #ffffff)',
                  border: '1px solid var(--border-light, #e2e8f0)',
                  borderRadius: '10px',
                  boxShadow: '0 12px 24px -4px rgba(0, 0, 0, 0.15), 0 4px 6px -2px rgba(0, 0, 0, 0.05)',
                  maxHeight: '220px',
                  overflowY: 'auto',
                  zIndex: 100
                }}>
                  {filteredEmployeesForModal.length === 0 ? (
                    <div style={{ padding: '1rem', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.82rem' }}>
                      Koi employee nahi mila {empSearchQuery ? `("${empSearchQuery}")` : ''}
                    </div>
                  ) : (
                    filteredEmployeesForModal.map(emp => {
                      const isSelected = correctionTarget.email === emp.email;
                      return (
                        <div
                          key={emp.email}
                          onClick={() => {
                            setCorrectionTarget(prev => ({
                              ...prev,
                              email: emp.email,
                              emp_name: emp.emp_name,
                              emp_code: emp.emp_code,
                              department: emp.department,
                              designation: emp.designation
                            }));
                            setEmpSearchQuery(formatEmpDisplayName(emp));
                            setEmpDropdownOpen(false);
                          }}
                          style={{
                            padding: '0.65rem 0.85rem',
                            borderBottom: '1px solid var(--border-light, #f1f5f9)',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            backgroundColor: isSelected ? 'rgba(37, 99, 235, 0.08)' : 'transparent',
                            transition: 'background-color 0.15s ease'
                          }}
                          onMouseEnter={(e) => { if (!isSelected) e.currentTarget.style.backgroundColor = 'var(--bg-primary, #f8fafc)'; }}
                          onMouseLeave={(e) => { if (!isSelected) e.currentTarget.style.backgroundColor = 'transparent'; }}
                        >
                          <div>
                            <div style={{ fontWeight: 600, fontSize: '0.85rem', color: 'var(--text-primary)' }}>
                              {formatEmpDisplayName(emp)}
                            </div>
                            <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>
                              {formatEmpSubDetails(emp)}
                            </div>
                          </div>
                          {isSelected && (
                            <Check size={15} color="var(--accent-color, #2563eb)" />
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>

            {/* Date & Status Grid */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.85rem' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                  Attendance Date
                </label>
                <input
                  type="date"
                  value={correctionTarget.attendance_date}
                  onChange={(e) => setCorrectionTarget(prev => ({ ...prev, attendance_date: e.target.value }))}
                  style={{
                    width: '100%',
                    padding: '0.55rem 0.75rem',
                    borderRadius: '8px',
                    border: '1px solid var(--border-light, #e2e8f0)',
                    background: 'var(--bg-primary, #f8fafc)',
                    color: 'var(--text-primary)',
                    fontSize: '0.85rem',
                    outline: 'none',
                    boxSizing: 'border-box'
                  }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                  Attendance Status
                </label>
                <select
                  value={correctionTarget.status}
                  onChange={(e) => {
                    const st = e.target.value;
                    const isNoPunch = st === 'ABSENT' || st === 'WEEK_OFF' || st === 'LWP' || st === 'CPL';
                    setCorrectionTarget(prev => ({
                      ...prev,
                      status: st,
                      in_time: isNoPunch ? '' : (prev.in_time || '09:00'),
                      out_time: isNoPunch ? '' : (prev.out_time || '18:30')
                    }));
                  }}
                  style={{
                    width: '100%',
                    padding: '0.55rem 0.75rem',
                    borderRadius: '8px',
                    border: '1px solid var(--border-light, #e2e8f0)',
                    background: 'var(--bg-primary, #f8fafc)',
                    color: 'var(--text-primary)',
                    fontSize: '0.85rem',
                    outline: 'none',
                    boxSizing: 'border-box'
                  }}
                >
                  <option value="PRESENT">🟢 Present (Full Day)</option>
                  <option value="HALF_DAY">🟠 Half Day</option>
                  <option value="ABSENT">🔴 Absent</option>
                  <option value="REGULARIZED">🔵 Regularized (On Duty / Approved)</option>
                  <option value="WEEK_OFF">🟣 Week Off</option>
                  <option value="LWP">🟡 LWP (Leave Without Pay)</option>
                  <option value="CPL">🌴 CPL (Compensatory Off / Leave)</option>
                </select>
              </div>
            </div>

            {/* Punch In / Out Times (Enabled for Present / Half Day / Regularized) */}
            {correctionTarget.status !== 'ABSENT' && correctionTarget.status !== 'WEEK_OFF' && correctionTarget.status !== 'LWP' && correctionTarget.status !== 'CPL' ? (
              <div style={{
                background: 'var(--bg-primary, #f8fafc)',
                padding: '0.85rem',
                borderRadius: '10px',
                border: '1px solid var(--border-light, #e2e8f0)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.75rem'
              }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.85rem' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: '#16a34a', marginBottom: '0.35rem' }}>
                      Punch In Time (IST)
                    </label>
                    <input
                      type="time"
                      value={correctionTarget.in_time}
                      onChange={(e) => setCorrectionTarget(prev => ({ ...prev, in_time: e.target.value }))}
                      style={{
                        width: '100%',
                        padding: '0.55rem 0.75rem',
                        borderRadius: '8px',
                        border: '1px solid var(--border-light, #e2e8f0)',
                        background: 'var(--bg-surface, #ffffff)',
                        color: 'var(--text-primary)',
                        fontSize: '0.85rem',
                        outline: 'none',
                        boxSizing: 'border-box'
                      }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: '#dc2626', marginBottom: '0.35rem' }}>
                      Punch Out Time (IST)
                    </label>
                    <input
                      type="time"
                      value={correctionTarget.out_time}
                      onChange={(e) => setCorrectionTarget(prev => ({ ...prev, out_time: e.target.value }))}
                      style={{
                        width: '100%',
                        padding: '0.55rem 0.75rem',
                        borderRadius: '8px',
                        border: '1px solid var(--border-light, #e2e8f0)',
                        background: 'var(--bg-surface, #ffffff)',
                        color: 'var(--text-primary)',
                        fontSize: '0.85rem',
                        outline: 'none',
                        boxSizing: 'border-box'
                      }}
                    />
                  </div>
                </div>

                <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <Info size={13} />
                  <span>Punch Out समय डालने पर working duration अपने आप कैलकुलेट हो जाएगा।</span>
                </div>
              </div>
            ) : (
              <div style={{ padding: '0.75rem 1rem', borderRadius: '8px', background: 'var(--bg-primary)', border: '1px solid var(--border-light)', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                {correctionTarget.status === 'ABSENT' && '🔴 Absent स्टेटस में Punch In / Out समय खाली रखा जाएगा।'}
                {correctionTarget.status === 'WEEK_OFF' && '🟣 Week Off स्टेटस में Punch In / Out समय खाली रखा जाएगा।'}
                {correctionTarget.status === 'LWP' && '🟡 LWP (Leave Without Pay) स्टेटस में Punch In / Out समय खाली रखा जाएगा।'}
                {correctionTarget.status === 'CPL' && '🌴 CPL (Compensatory Off / Leave) स्टेटस में Punch In / Out समय खाली रखा जाएगा।'}
              </div>
            )}

            {/* Remarks / Reason */}
            <div>
              <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                Correction Reason / Admin Remarks
              </label>
              <input
                type="text"
                placeholder="e.g. Biometric machine glitch / On-field duty / Admin approval"
                value={correctionTarget.remarks}
                onChange={(e) => setCorrectionTarget(prev => ({ ...prev, remarks: e.target.value }))}
                style={{
                  width: '100%',
                  padding: '0.55rem 0.75rem',
                  borderRadius: '8px',
                  border: '1px solid var(--border-light, #e2e8f0)',
                  background: 'var(--bg-primary, #f8fafc)',
                  color: 'var(--text-primary)',
                  fontSize: '0.85rem',
                  outline: 'none',
                  boxSizing: 'border-box'
                }}
              />
            </div>

            {/* Modal Actions */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', borderTop: '1px solid var(--border-light, #e2e8f0)', paddingTop: '1rem' }}>
              <button
                type="button"
                onClick={() => setCorrectionModalOpen(false)}
                disabled={savingCorrection}
                style={{
                  padding: '0.5rem 1rem',
                  borderRadius: '8px',
                  border: '1px solid var(--border-light, #e2e8f0)',
                  background: 'transparent',
                  color: 'var(--text-primary)',
                  fontSize: '0.85rem',
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={handleSaveCorrection}
                disabled={savingCorrection}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  padding: '0.5rem 1.25rem',
                  borderRadius: '8px',
                  border: 'none',
                  background: 'var(--accent-color, #2563eb)',
                  color: '#ffffff',
                  fontSize: '0.85rem',
                  fontWeight: 600,
                  cursor: savingCorrection ? 'not-allowed' : 'pointer',
                  opacity: savingCorrection ? 0.7 : 1
                }}
              >
                {savingCorrection ? (
                  <>
                    <RefreshCw size={14} className="animate-spin" /> Saving...
                  </>
                ) : (
                  <>
                    <Check size={15} /> Save & Sahi Karein
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Centered Cancel Confirmation Modal (Missing Punch & Leave) */}
      {cancelConfirmModal && (
        <div
          onClick={() => {
            if (!cancellingLeaveId && !cancellingRequestId) setCancelConfirmModal(null);
          }}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.6)',
            zIndex: 10000,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem',
            backdropFilter: 'blur(3px)'
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: 'var(--bg-surface, #ffffff)',
              borderRadius: '16px',
              border: '1px solid var(--border-light, #e2e8f0)',
              boxShadow: '0 24px 48px -12px rgba(15, 23, 42, 0.28)',
              width: '100%',
              maxWidth: '430px',
              padding: '1.5rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '1rem'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.85rem' }}>
              <div style={{
                width: '42px',
                height: '42px',
                borderRadius: '12px',
                background: '#fef2f2',
                border: '1px solid #fecaca',
                color: '#dc2626',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0
              }}>
                <AlertTriangle size={20} />
              </div>
              <div style={{ flex: 1 }}>
                <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                  {cancelConfirmModal.type === 'LEAVE'
                    ? 'Cancel Leave Application?'
                    : 'Cancel Missing Punch Request?'}
                </h3>
                <p style={{ margin: '0.35rem 0 0 0', fontSize: '0.84rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                  {cancelConfirmModal.type === 'LEAVE' ? (
                    <>
                      Are you sure you want to cancel your pending{' '}
                      <strong>
                        {cancelConfirmModal.record.leave_type === 'HALF_DAY'
                          ? 'Half Day'
                          : cancelConfirmModal.record.leave_type}
                      </strong>{' '}
                      leave for{' '}
                      <strong>
                        {cancelConfirmModal.record.from_date}
                        {cancelConfirmModal.record.to_date !== cancelConfirmModal.record.from_date
                          ? ` to ${cancelConfirmModal.record.to_date}`
                          : ''}
                      </strong>
                      ?
                    </>
                  ) : (
                    <>
                      Are you sure you want to cancel your pending missing punch application for{' '}
                      <strong>{cancelConfirmModal.record.attendance_date}</strong>?
                    </>
                  )}
                </p>
              </div>
            </div>

            <div style={{
              display: 'flex',
              justifyContent: 'flex-end',
              gap: '0.65rem',
              paddingTop: '0.75rem',
              borderTop: '1px solid var(--border-light, #e2e8f0)'
            }}>
              <button
                type="button"
                disabled={Boolean(cancellingLeaveId || cancellingRequestId)}
                onClick={() => setCancelConfirmModal(null)}
                style={{
                  padding: '0.5rem 1rem',
                  borderRadius: '8px',
                  border: '1px solid var(--border-light, #e2e8f0)',
                  background: 'var(--bg-primary, #f8fafc)',
                  color: 'var(--text-primary)',
                  fontSize: '0.84rem',
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
              >
                No, Keep It
              </button>
              <button
                type="button"
                disabled={Boolean(cancellingLeaveId || cancellingRequestId)}
                onClick={handleConfirmCancelAction}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  padding: '0.5rem 1.15rem',
                  borderRadius: '8px',
                  border: 'none',
                  background: '#dc2626',
                  color: '#ffffff',
                  fontSize: '0.84rem',
                  fontWeight: 600,
                  cursor: (cancellingLeaveId || cancellingRequestId) ? 'not-allowed' : 'pointer',
                  opacity: (cancellingLeaveId || cancellingRequestId) ? 0.7 : 1
                }}
              >
                {(cancellingLeaveId || cancellingRequestId) ? (
                  <>
                    <RefreshCw size={14} className="animate-spin" /> Cancelling...
                  </>
                ) : (
                  <>
                    <XCircle size={14} /> Yes, Cancel
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Hidden Audio Player for Human Voice Announcements */}
      <audio ref={audioPlayerRef} preload="auto" style={{ display: 'none' }} />

    </div>
  );
}
