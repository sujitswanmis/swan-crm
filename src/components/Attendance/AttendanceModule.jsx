'use client';

import MobileTableView, { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import { ExportSplitButton, useDataPowers } from '@/components/common/TableDataActions';
import { downloadExcelRows } from '@/utils/excelTemplateBuilder';
import { ExecutiveKpiCard } from '@/components/common/ExecutiveKpiCard';
import attendanceStyles from './AttendanceWorkspace.module.css';
import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  Clock, Calendar, CheckCircle2, XCircle, AlertCircle, RefreshCw, Send,
  UserCheck, ShieldCheck, FileSpreadsheet, Filter, Search, ChevronLeft, ChevronDown,
  ChevronRight, ChevronsLeft, ChevronsRight, ArrowRight, Check, X, Building, MapPin, Laptop, Smartphone,
  Info, AlertTriangle, FileText, User, Users, Download, Volume2, VolumeX, Play, Sparkles, BookOpen,
  Award, Sliders, Settings, Plus, Edit2, Trash2, Navigation, ShieldAlert, Database, Satellite, Target, Copy, ExternalLink
} from 'lucide-react';
import DateRangePicker from '@/components/common/DateRangePicker';
import UniversalBranchSelect from '@/components/common/UniversalBranchSelect';
import UniversalFilterBar, { UFB_SELECT_CLASS } from '@/components/common/UniversalFilterBar';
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
  getAttendanceTrackingReport,
  reviewTrackingIncident,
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
  saveTenantAttendancePolicy, attendanceWorkspaces, getOfficeFence, saveOfficeFence,
  saveGpsDisciplinePolicy,
  getGpsDisciplineSettings,
  enforceMyGpsDisciplineAutoPunchOut,
  directCorrectAttendanceRecord,
  getAttendanceDeltaDigest
} from '@/app/actions/attendance';
import {
  DEFAULT_GPS_DISCIPLINE_POLICY,
  normalizeGpsDisciplinePolicy,
  gpsCountdownSeconds,
  formatCountdownMMSS
} from '@/utils/gpsDisciplinePolicy';
import { 
  formatMinutesToHours, 
  getTodayDateString,
  evaluateMorningInPunch,
  evaluateEveningOutPunch,
  calculateMonthlyShortLeaveUsage,
  SHIFT_RULES
} from '@/utils/attendanceUtils';
import { getTenantBranches } from '@/app/actions/tenantBranches';
import { getCurrentGPSLocation, getFastPreWarmGPS, prepareAttendancePunch, checkAttendancePlatformAccess } from '@/utils/geoAttendance';
import PunchGpsDiagnosticModal from '@/components/common/PunchGpsDiagnosticModal';
import { enqueueOfflineAction, canPerformOfflineAction } from '@/utils/offlineSync';
import { useTableColumnResize, ColumnResizer } from '@/utils/tableColumnResize';
import { filterVisibleSubTabs, getSubItemPermissions } from '@/utils/permissionUtils';
import { evaluateFence, geofenceDefaults, resolveSite } from '@/utils/attendanceGeofence';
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
import { crmConfirm } from '@/components/common/GlobalAlertDialog';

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
  emp_code: 120,
  emp_name: 155,
  date: 112,
  email: 162,
  department: 122,
  in_time: 132,
  out_time: 132,
  duration: 100,
  status: 132,
  gps: 122,
  regularization: 112,
  actions: 118
};

function renderPunchLocation(rawLocation) {
  const loc = String(rawLocation || '').trim();
  if (!loc) return null;
  const coordMatch = loc.match(/(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})/);
  if (coordMatch) {
    const lat = Number(coordMatch[1]);
    const lng = Number(coordMatch[2]);
    if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
      const label = `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
      const extraText = loc
        .replace(/GPS\s*\([^)]*\)\s*/i, '')
        .replace(/^[-–•·:\s]+/, '')
        .trim();
      return (
        <a
          href={`https://www.google.com/maps?q=${encodeURIComponent(`${lat},${lng}`)}`}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          title={`Open in Google Maps: ${loc}`}
          className="inline-flex items-center gap-0.5 text-[10.5px] font-medium text-accent hover:underline leading-tight mt-0.5 break-words whitespace-normal"
        >
          <MapPin size={10} className="shrink-0" />
          <span>{extraText ? `${extraText} (${label})` : label}</span>
        </a>
      );
    }
  }
  return (
    <span
      title={loc}
      className="block text-[10.5px] font-normal text-muted leading-tight mt-0.5 break-words whitespace-normal"
    >
      {loc}
    </span>
  );
}

const ATTENDANCE_TEAM_MIN_COL_WIDTHS = {
  emp_code: 100,
  emp_name: 108,
  date: 88,
  email: 115,
  department: 88,
  in_time: 78,
  out_time: 78,
  duration: 78,
  status: 96,
  gps: 96,
  regularization: 86,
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
  const [internalLeaveViewMode, setInternalLeaveViewMode, mobileLeaves] = useTableViewPreference(tableId);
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
    if (key === 'employee') return <><strong>{record.emp_name || 'Employee'}</strong><div className="text-xs text-muted">{record.email || record.emp_email}</div></>;
    if (key === 'type') return <>{record.leave_type === 'HALF_DAY' ? 'Half Day' : record.leave_type}{record.half_day_session && <div className="text-xs text-muted">{record.half_day_session === 'FIRST_HALF' ? 'First Half' : 'Second Half'}</div>}</>;
    if (key === 'dates') return <span className="tabular-nums">{dateLabel(record.from_date)}{record.to_date !== record.from_date && <> — {dateLabel(record.to_date)}</>}</span>;
    if (key === 'days') return <span className="tabular-nums font-semibold">{Number(record.total_days ?? record.days_count ?? 0)}</span>;
    if (key === 'reason') return record.reason || '—';
    if (key === 'applied') return <span className="tabular-nums">{formatDateIST(record.applied_at, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })}</span>;
    if (key === 'status') return (
      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold border border-solid ${
        record.status === 'APPROVED'
          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
          : record.status === 'REJECTED'
            ? 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30'
            : record.status === 'CANCELLED'
              ? 'bg-view-raised text-muted border-view-border'
              : 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30'
      }`}>
        {record.status || 'PENDING'}
      </span>
    );
    if (key === 'decision') return record.status === 'PENDING' ? <span className="text-muted">Awaiting HOD approval</span> : <>
      <strong className="text-ink">{record.approver_name || (record.status === 'CANCELLED' ? 'Employee' : 'HOD')}</strong>
      {record.action_at && <div className="text-xs text-muted tabular-nums">{formatDateIST(record.action_at, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })} IST</div>}
      <div className="text-xs text-muted">{record.approver_remarks || record.remarks || '—'}</div>
    </>;
    if (key === 'actions') {
      if (!teamView && onCancel) {
        return record.status === 'PENDING' ? (
          <button type="button" className="btn-action-danger px-2.5 py-1 rounded-md text-xs font-semibold border border-solid border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300 cursor-pointer disabled:opacity-60" disabled={processing} onClick={() => onCancel(record)}>
            Cancel
          </button>
        ) : '—';
      }
      return record.status === 'PENDING' ? <div className="flex gap-1.5 flex-wrap">
        <button type="button" className="btn-action-success px-2.5 py-1 rounded-md text-xs font-semibold border-0 bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer disabled:opacity-60" disabled={processing} onClick={() => onDecision('APPROVE', record)}>Approve</button>
        <button type="button" className="btn-action-danger px-2.5 py-1 rounded-md text-xs font-semibold border border-solid border-red-500/30 bg-red-500/10 hover:bg-red-500/20 text-red-700 dark:text-red-300 cursor-pointer disabled:opacity-60" disabled={processing} onClick={() => onDecision('REJECT', record)}>Reject</button>
      </div> : record.status === 'APPROVED' ? <button type="button" className="crm-saas-btn-secondary btn-action-secondary px-2.5 py-1 rounded-md text-xs font-semibold border border-solid border-line cursor-pointer disabled:opacity-60" disabled={processing} onClick={() => onDecision('APPROVE', record)} title="Retry attendance sync without changing the saved approval">Sync Attendance</button> : '—';
    }
    return '—';
  };
  const pagedRecords = filtered.slice((page - 1) * pageSize, page * pageSize);
  const plainMobileLeaves = (teamView || mobileLeaves) && leaveViewMode !== 'table';
  return <div className={plainMobileLeaves
    ? 'md:crm-saas-card md:p-3 md:border md:border-solid md:border-line md:rounded-2xl md:bg-view-surface'
    : 'crm-saas-card card p-2.5 sm:p-3 border border-solid border-line rounded-2xl bg-view-surface'}>
    {(!hideRefresh || !hideViewToggle) && (
      <div className="flex items-center justify-between flex-wrap gap-3 mb-3">
        <div>
          <h3 className="m-0 text-base font-bold text-ink">{teamView ? 'Team Leave Applications' : 'My Leave Applications'}</h3>
          <p className="hidden md:block m-0 mt-1 text-xs text-muted">Track and manage submitted leave applications and approval statuses</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap ml-auto">
          {!hideRefresh && onRefresh && (
            <button type="button" className="crm-saas-btn-secondary btn-action-secondary inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-solid border-line cursor-pointer text-[13px] font-semibold" onClick={onRefresh} disabled={loading || processing}>
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Refresh History
            </button>
          )}
          {!hideViewToggle && (
            <TableViewToggle view={leaveViewMode} onChange={setLeaveViewMode} style={{ marginLeft: 0 }} />
          )}
        </div>
      </div>
    )}
    {!teamView && (
      <UniversalFilterBar
        variant="embedded"
        className="mb-2.5"
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search type, dates, reason or HOD remarks…"
        searchAriaLabel="Search my leave applications"
        filterSheetTitle="Leave Application Filters"
        activeFilterCount={status !== 'ALL' ? 1 : 0}
        onReset={() => { setSearch(''); setStatus('ALL'); }}
        filters={
          <select
            aria-label="Leave application status"
            value={status}
            onChange={event => setStatus(event.target.value)}
            className={UFB_SELECT_CLASS}
          >
            <option value="ALL">All Statuses</option>
            <option value="PENDING">Pending</option>
            <option value="APPROVED">Approved</option>
            <option value="REJECTED">Rejected</option>
            <option value="CANCELLED">Cancelled</option>
          </select>
        }
      />
    )}
    {error && <div role="alert" className="p-3 mb-3 text-amber-800 dark:text-amber-300 bg-amber-500/12 border border-solid border-amber-500/25 rounded-lg text-xs font-medium">{error}</div>}
    <div className={`${attendanceStyles.viewport}${plainMobileLeaves ? ` ${attendanceStyles.viewportPlainMobile}` : ''}`}>
      {plainMobileLeaves && (
        <div className="md:hidden flex flex-col gap-2">
          {pagedRecords.length === 0 ? (
            <div className="crm-saas-card p-6 text-center text-xs text-muted bg-view-surface rounded-xl border border-solid border-line">
              {loading ? 'Loading leave applications…' : error ? 'Leave history could not be fully loaded. Please retry.' : 'No leave applications found.'}
            </div>
          ) : (
            pagedRecords.map(record => {
              const rawName = String(record.emp_name || record.email || record.emp_email || 'Employee').trim();
              const codeMatch = rawName.match(/\s*[-–]\s*([A-Za-z0-9]+)$/);
              const cleanCode = String(record.emp_code || codeMatch?.[1] || '').trim();
              const displayName = cleanCode
                ? rawName.replace(new RegExp(`\\s*[-–]\\s*${cleanCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`), '').trim() || rawName
                : rawName;
              const leaveDays = Number(record.total_days ?? record.days_count ?? 0);
              const typeLabel = record.leave_type === 'HALF_DAY' ? 'Half Day' : (record.leave_type || 'Leave');
              return (
                <article key={record.id} className={`crm-saas-card bg-view-surface border border-solid border-line ${attendanceStyles.approvalCard}`}>
                  {/* Row 1: Name + ID + Status */}
                  <div className="flex items-start justify-between gap-2 min-w-0">
                    <div className="min-w-0 flex-1">
                      <div className={attendanceStyles.approvalName}>
                        <span className="text-sm font-bold text-ink">{teamView ? displayName : typeLabel}</span>
                        {teamView && cleanCode && (
                          <span className="shrink-0 px-1.5 py-0.5 rounded bg-accent/10 text-accent font-mono text-[10px] font-bold tabular-nums">
                            {cleanCode}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-muted mt-0.5 tabular-nums">
                        Applied {renderCell(record, 'applied')}
                      </div>
                    </div>
                    <div className="shrink-0">{renderCell(record, 'status')}</div>
                  </div>

                  {/* Row 2: Type + Dates + Days strip */}
                  <div className={attendanceStyles.approvalFacts}>
                    <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                      {(teamView || record.half_day_session) && (
                        <span className="font-semibold text-accent">
                          {teamView && typeLabel}
                          {teamView && record.half_day_session && ' · '}
                          {record.half_day_session && (record.half_day_session === 'FIRST_HALF' ? 'First half' : 'Second half')}
                        </span>
                      )}
                      <span className="font-semibold text-ink">
                        {dateLabel(record.from_date)}{record.to_date !== record.from_date ? ` – ${dateLabel(record.to_date)}` : ''}
                      </span>
                    </div>
                    <span className="shrink-0 font-extrabold text-accent whitespace-nowrap">{leaveDays}d</span>
                  </div>

                  {/* Row 3: Reason upfront */}
                  {record.reason && (
                    <div className={attendanceStyles.approvalReason}>
                      {record.reason}
                    </div>
                  )}

                  {/* Row 4: Actions or Decision Summary */}
                  {!teamView ? (
                    <div className={attendanceStyles.leaveDecision}>
                      <div>{renderCell(record, 'decision')}</div>
                      {record.status === 'PENDING' && onCancel && renderCell(record, 'actions')}
                    </div>
                  ) : record.status === 'PENDING' && onDecision ? (
                    <div className={attendanceStyles.approvalActions}>
                      <button
                        type="button"
                        disabled={processing}
                        onClick={() => onDecision('REJECT', record)}
                        className="btn-action-danger inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11.5px] font-bold border border-solid border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300 cursor-pointer disabled:opacity-60"
                      >
                        <X size={13} /> Reject
                      </button>
                      <button
                        type="button"
                        disabled={processing}
                        onClick={() => onDecision('APPROVE', record)}
                        className="btn-action-success inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11.5px] font-bold border-0 bg-emerald-600 text-white cursor-pointer disabled:opacity-60"
                      >
                        <Check size={13} /> Approve
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-dashed border-line text-[10.5px] text-muted">
                      <div className="min-w-0 break-words">
                        <strong className="text-ink">{record.approver_name || (record.status === 'CANCELLED' ? 'Employee' : 'HOD')}</strong>
                        {record.approver_remarks || record.remarks ? ` · "${record.approver_remarks || record.remarks}"` : ''}
                      </div>
                      {record.status === 'APPROVED' && onDecision && (
                        <button
                          type="button"
                          disabled={processing}
                          onClick={() => onDecision('APPROVE', record)}
                          className="crm-saas-btn-secondary shrink-0 px-2 py-1 rounded-md text-[10.5px] font-semibold border border-solid border-line cursor-pointer disabled:opacity-60"
                        >
                          Sync Attendance
                        </button>
                      )}
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      )}
      <div className={plainMobileLeaves ? 'hidden md:block' : ''}>
      <MobileTableView tableId={tableId} view={leaveViewMode} hideToggle={true}>
        <table data-column-resize-managed="true" aria-label={teamView ? 'Team Leave Applications' : 'My Leave Applications'} className="w-full table-fixed border-collapse text-[13px]" style={{ minWidth: columns.reduce((sum, column) => sum + colWidths[column.key], 0) }}>
          <thead style={LEAVE_STICKY_HEADER}><tr>{columns.map((column, index) => <th key={column.key} className="p-3.5 text-left box-border font-semibold" style={{ ...LEAVE_STICKY_HEADER, width: index === columns.length - 1 ? undefined : colWidths[column.key], minWidth: LEAVE_TABLE_MIN_WIDTHS[column.key] }}>
            {column.label}{index < columns.length - 1 && <ColumnResizer colKey={column.key} isResizing={resizingCol === column.key} onResizeStart={handleResizeStart} onReset={resetColWidth} />}
          </th>)}</tr></thead>
          <tbody>{filtered.length === 0 ? <tr><td colSpan={columns.length} className="p-8 text-center text-muted">{loading ? 'Loading leave applications…' : error ? 'Leave history could not be fully loaded. Please retry.' : 'No leave applications found.'}</td></tr>
            : pagedRecords.map(record => <tr key={record.id} className="hover:bg-view-raised/60 transition-colors">{columns.map(column => <td key={column.key} className="p-3.5 align-top break-words border-b border-solid border-line">{renderCell(record, column.key)}</td>)}</tr>)}</tbody>
        </table>
      </MobileTableView>
      </div>
    </div>
    <StandardTablePagination
      compactMobile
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

const trackingTime = value => value ? new Date(value).toLocaleTimeString('en-IN',
  { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true }) : '—';
const trackingFlag = value => value == null ? 'Unknown' : value ? 'On' : 'Off';

function TrackingDetails({ row, onClose }) {
  const dialog = useRef(null);
  const [result, setResult] = useState(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    dialog.current?.showModal();
    getAttendanceTrackingReport([row.id]).then(data => {
      if (active) setResult(data?.records?.[0] || false);
    }).catch(() => { if (active) setResult(false); });
    return () => { active = false; };
  }, [row.id]);
  const submit = async decision => {
    if (!note.trim() || busy) return;
    setBusy(true);
    try {
      const res = await reviewTrackingIncident(row.id, result.incident, decision, note);
      if (!res?.success) throw new Error();
      onClose();
    } catch { setError('Could not save. Check access or refresh the review.'); }
    finally { setBusy(false); }
  };
  return (
    <dialog ref={dialog} onCancel={onClose} aria-label="Tracking history"
      className="m-auto w-[94vw] max-w-xl max-h-[86dvh] overflow-auto rounded-2xl border border-solid border-line bg-view-surface text-ink p-5 backdrop:bg-black/50">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-bold text-base">Tracking • {row.emp_name || 'My attendance'}</h3>
        <button type="button" className="text-accent font-bold cursor-pointer" onClick={onClose}>Close</button>
      </div>
      <p className="text-xs text-muted my-2">{row.attendance_date} · IST · Missing updates do not prove GPS was switched off.</p>
      {!result ? <p role="status">{result === null ? 'Loading…' : 'Tracking details unavailable. Check access or database setup.'}</p> : (
        <>
          <dl className="grid grid-cols-2 gap-3 text-sm py-3">
            {Object.entries({
              'Last live location': trackingTime(result.lastFix), 'Location gap': result.gap == null ? '—' : result.gap + ' min',
              'Last device update': trackingTime(result.phoneAt), 'Desktop activity': trackingTime(result.desktop),
              'GPS switch': trackingFlag(result.gps), 'Internet': result.network || 'Unknown',
              'Tracking service': trackingFlag(result.service), 'Notifications': trackingFlag(result.notifications),
              'Location permission': result.permission || 'Unknown', 'Battery': result.battery == null ? 'Unknown' : result.battery + '%',
              'Mock location flag': trackingTime(result.mock), 'Review': result.review ?
                result.review + ' · ' + result.reviewReason.replaceAll('_', ' ') + ' · ' + trackingTime(result.reviewAt) : '—'
            }).map(([label,value]) => <div key={label}><dt className="text-xs text-muted">{label}</dt><dd className="font-semibold m-0">{value}</dd></div>)}
          </dl>
          {result.review === 'PENDING' && (result.canApprove || result.self) && (
            <div className="my-3">
              <textarea aria-label="Review note" className="crm-saas-input w-full p-2" maxLength={500} value={note}
                placeholder={result.self ? 'Explain what happened' : 'Reason for review decision'} onChange={e => setNote(e.target.value)} />
              <div className="flex gap-2">{(result.self ? ['EXPLANATION'] : ['APPROVED','REJECTED']).map(choice => (
                <button key={choice} type="button" disabled={busy || !note.trim()} onClick={() => submit(choice)}
                  className="rounded-lg bg-accent text-white px-3 py-2 text-xs disabled:opacity-50">
                  {choice === 'APPROVED' ? 'Approve' : choice === 'REJECTED' ? 'Reject' : 'Send explanation'}
                </button>))}</div>
              <p className="text-xs text-muted">Review only. Working hours and pay stay unchanged.</p>
              {error && <p role="alert">{error}</p>}
            </div>
          )}
          <h4 className="text-sm font-bold my-2">Activity and warnings</h4>
          {result.timeline.length === 0 && <p className="text-xs text-muted">No events recorded.</p>}
          <ol className="p-0 m-0 list-none text-xs">
            {result.timeline.map((event,i) => (
              <li key={i} className="border-t border-line py-2 flex gap-3">
                <time className="tabular-nums text-muted whitespace-nowrap">{trackingTime(event.at)}</time>
                <div className="break-words min-w-0">{event.kind.replaceAll('_',' ')}
                  {event.stage > 0 && (event.stage === 5 ? ' · Review' : ' · ' + event.stage + '/4')}
                  {event.reason && ' · ' + event.reason}{event.recipient && ' · ' + event.recipient}
                  {event.sent != null && ' · Push accepted ' + event.sent + ', failed ' + event.failed}
                  {event.note && <p className="my-1">{event.note}</p>}
                </div>
              </li>
            ))}
          </ol>
        </>
      )}
    </dialog>
  );
}

// Preserve absolute row indexes for edit, delete and selection handlers after paging.
function AttendancePage({ rows = [], filters = [], plainMobile = false, children }) {
  const filterKey = JSON.stringify(filters);
  const [position, setPosition] = useState({ filterKey, page: 1 });
  const [size, setSize] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}').defaultPageSize;
      return saved === 'All' ? 100000 : Math.max(1, parseInt(saved, 10) || 25);
    } catch { return 25; }
  });
  const page = position.filterKey === filterKey
    ? Math.min(position.page, Math.max(1, Math.ceil(rows.length / size))) : 1;
  if (position.filterKey !== filterKey || position.page !== page) setPosition({ filterKey, page });
  const start = (page - 1) * size;
  const mapRows = render => rows.slice(start, start + size).map((row, index) => render(row, start + index));
  return (
    <div className="min-w-0 w-full">
      <div className={`${attendanceStyles.viewport}${plainMobile ? ` ${attendanceStyles.viewportPlainMobile}` : ''}`}>{children(mapRows)}</div>
      {rows.length > 0 && <StandardTablePagination
        compactMobile
        currentPage={page} pageSize={size} totalRecords={rows.length}
        onPageChange={next => setPosition({ filterKey, page: next })}
        onPageSizeChange={next => { setSize(next); setPosition({ filterKey, page: 1 }); }}
      />}
    </div>
  );
}

function AttendanceGrid({ id, widths, children, ...pageProps }) {
  const keys = Object.keys(widths);
  const minimums = Object.fromEntries(keys.map(key => [key, Math.min(90, widths[key])]));
  const resize = useTableColumnResize('attendance_' + id + '_widths_v1', widths, minimums);
  const width = key => resize.colWidths[key] ?? widths[key];
  const last = keys[keys.length - 1];
  const grid = {
    width,
    minWidth: keys.reduce((total, key) => total + width(key), 0),
    column: key => ({ width: key === last ? undefined : width(key), minWidth: minimums[key] }),
    handle: key => key === last ? null : (
      <ColumnResizer colKey={key} isResizing={resize.resizingCol === key}
        onResizeStart={resize.handleResizeStart} onReset={resize.resetColWidth} />
    )
  };
  return <AttendancePage {...pageProps}>{mapRows => children(grid, mapRows)}</AttendancePage>;
}

function FenceCard({ icon: Icon, title, hint, children }) {
  return (
    <section className="crm-saas-card min-w-0 flex flex-col gap-2.5 px-4 py-3.5">
      <h3 className="m-0 flex items-center gap-2 text-sm font-bold text-ink">
        <span className="inline-flex shrink-0 items-center justify-center w-7 h-7 rounded-lg bg-sky-500/10 text-sky-700 dark:text-sky-300">
          <Icon size={16} aria-hidden="true" />
        </span>
        {title}
      </h3>
      {children}
      <p className="m-0 text-xs leading-relaxed text-muted">{hint}</p>
    </section>
  );
}

function GeofenceControls({ settings, onChange, disabled }) {
  const update = (key, value) => onChange(prev => ({ ...prev, [key]: value }));
  const selectClass = 'crm-saas-input box-border w-full min-w-0 h-11 px-3 text-[13px] font-semibold text-ink disabled:cursor-not-allowed';
  const enabled = settings.enable_geofence;
  const gpsHint = {
    OFF: 'Employee GPS rules and active boundaries still apply.',
    AUTO: 'Try GPS automatically. Required location checks still apply.',
    ON: 'GPS users need a valid location to punch, even away from a campus.'
  };
  return (
    <fieldset disabled={disabled} aria-label="Geofence policy" className="@container m-0 min-w-0 border-0 p-0">
      <div className="grid grid-cols-1 @min-[580px]:grid-cols-2 @min-[900px]:grid-cols-3 auto-rows-fr gap-3">
        <FenceCard icon={ShieldCheck} title="Geofence enforcement"
          hint="Check office and hybrid punches against their assigned work plant.">
          <button type="button" role="switch" aria-label="Geofence enforcement" aria-checked={enabled}
            onClick={() => update('enable_geofence', !enabled)}
            className={`box-border flex items-center justify-between px-3 h-11 w-full rounded-xl border border-solid text-[13px] font-semibold cursor-pointer disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-accent ${enabled
              ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
              : 'bg-canvas border-line text-muted'}`}>
            {enabled ? 'Enabled' : 'Disabled'}
            <span aria-hidden="true" className={`flex items-center w-10 h-6 rounded-full transition-colors ${enabled ? 'bg-emerald-600' : 'bg-slate-400'}`}>
              <span className={`block h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${enabled ? 'translate-x-5' : 'translate-x-1'}`} />
            </span>
          </button>
        </FenceCard>
        <FenceCard icon={Satellite} title="Device GPS" hint={gpsHint[settings.require_gps]}>
          <select aria-label="Device GPS capture mode" className={selectClass} value={settings.require_gps}
            onChange={e => update('require_gps', e.target.value)}>
            <option value="OFF">Off · No extra requirement</option>
            <option value="AUTO">Auto · Capture if available</option>
            <option value="ON">On · GPS required</option>
          </select>
        </FenceCard>
        <FenceCard icon={ShieldAlert} title="Office outside punch"
          hint={settings.geofence_mode === 'STRICT_BLOCK' ? 'Block office staff outside the allowed radius.' : 'Allow the punch and flag it as outside in attendance logs.'}>
          <select aria-label="Office outside punch" className={selectClass} value={settings.geofence_mode}
            onChange={e => update('geofence_mode', e.target.value)}>
            <option value="STRICT_BLOCK">Strict block</option>
            <option value="FLAG_OUTSIDE">Allow with flag</option>
          </select>
        </FenceCard>
        <FenceCard icon={Clock} title="Apply radius to" hint="Choose when to check the campus boundary.">
          <select aria-label="Apply radius to" className={selectClass} value={settings.applies_to}
            onChange={e => update('applies_to', e.target.value)}>
            <option value="BOTH">Punch In &amp; Out</option>
            <option value="IN">Punch In only</option>
            <option value="OUT">Punch Out only</option>
          </select>
        </FenceCard>
        <FenceCard icon={Users} title="Hybrid outside punch"
          hint={settings.hybrid_action === 'REASON' ? 'Hybrid staff must give a reason when outside the radius.' : 'Flag outside punches without asking for a reason.'}>
          <select aria-label="Hybrid outside punch" className={selectClass} value={settings.hybrid_action}
            onChange={e => update('hybrid_action', e.target.value)}>
            <option value="REASON">Reason required</option>
            <option value="FLAG">Allow with flag</option>
          </select>
        </FenceCard>
        <FenceCard icon={Target} title="GPS accuracy & freshness" hint="Maximum location error in meters and reading age in seconds.">
          <div className="grid grid-cols-2 gap-2">
            {[['accuracy_m', 'Error', 'm', 1000], ['freshness_s', 'Age', 's', 300]].map(([key, label, unit, max]) => (
              <label key={key} className="crm-saas-input box-border flex items-center min-w-0 h-11 px-2 gap-1 text-xs text-muted focus-within:ring-2 focus-within:ring-accent">
                {label}
                <input type="number" min="1" max={max} aria-label={key === 'accuracy_m' ? 'Maximum GPS error in meters' : 'Maximum GPS age in seconds'}
                  className="min-w-0 w-full p-0 border-0 bg-transparent text-ink font-semibold tabular-nums text-[13px] outline-none"
                  value={settings[key]} onChange={e => update(key, e.target.value === '' ? '' : Number(e.target.value))} />
                {unit}
              </label>
            ))}
          </div>
        </FenceCard>
      </div>
    </fieldset>
  );
}

// Reuse the workspace's Leaflet assets if another view already loaded them.
function loadFenceAsset(id, file, integrity) {
  const existing = document.getElementById(id);
  const style = file.endsWith('.css');
  if (style ? existing?.sheet : window.L) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const tag = existing || document.createElement(style ? 'link' : 'script');
    const done = event => {
      clearTimeout(timer);
      tag.removeEventListener('load', done);
      tag.removeEventListener('error', done);
      if (event?.type === 'load') resolve();
      else {
        if (!existing) tag.remove();
        reject(new Error('Map unavailable. Check your connection and retry.'));
      }
    };
    const timer = setTimeout(done, 12000);
    tag.addEventListener('load', done);
    tag.addEventListener('error', done);
    if (!existing) {
      tag.id = id;
      tag.integrity = integrity;
      tag.crossOrigin = 'anonymous';
      const url = 'https://unpkg.com/leaflet@1.9.4/dist/' + file;
      if (style) { tag.rel = 'stylesheet'; tag.href = url; }
      else tag.src = url;
      document.head.appendChild(tag);
    }
  });
}

function CampusRadiusMap({ campus, device }) {
  const host = useRef(null);
  const [retry, setRetry] = useState(0);
  const [status, setStatus] = useState('loading');
  const lat = Number(campus.latitude);
  const lng = Number(campus.longitude);
  const radius = Number(campus.radius_meters);
  const validCenter = String(campus.latitude ?? '').trim() && String(campus.longitude ?? '').trim()
    && Number.isFinite(lat) && Math.abs(lat) <= 90 && Number.isFinite(lng) && Math.abs(lng) <= 180;
  const validRadius = Number.isInteger(radius) && radius >= 20 && radius <= 10000;
  const hint = !validCenter ? 'Enter latitude and longitude to preview the campus.'
    : !validRadius ? 'Enter a radius from 20 to 10,000 meters.'
    : Math.abs(lat) > 85.0511 ? 'This latitude is outside the map coverage.' : '';
  const deviceLat = device?.latitude;
  const deviceLng = device?.longitude;

  useEffect(() => {
    if (hint) return;
    let disposed = false;
    let map, observer;
    setStatus('loading');
    const timer = setTimeout(async () => {
      try {
        await Promise.all([
          loadFenceAsset('leaflet-css', 'leaflet.css', 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY='),
          loadFenceAsset('leaflet-js', 'leaflet.js', 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=')
        ]);
        if (disposed || !host.current) return;
        const L = window.L;
        const center = [lat, lng];
        map = L.map(host.current, { scrollWheelZoom: false, zoomSnap: 0.25, maxZoom: 19 }).setView(center, 15);
        const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors'
        }).addTo(map);
        tiles.on('tileerror', () => { if (!disposed) setStatus('tiles'); });
        const ring = L.circle(center, { radius, color: '#0369a1', fillColor: '#0ea5e9', fillOpacity: 0.16, weight: 2.5 }).addTo(map);
        const bounds = ring.getBounds();
        L.circleMarker(center, { radius: 6, color: '#fff', weight: 2, fillColor: '#0369a1', fillOpacity: 1 })
          .addTo(map).bindTooltip(radius + ' m radius', { permanent: true, direction: 'top', offset: [0, -8] });
        if (Number.isFinite(deviceLat) && Number.isFinite(deviceLng)) {
          const point = [deviceLat, deviceLng];
          L.circleMarker(point, { radius: 7, color: '#fff', weight: 2, fillColor: '#c2410c', fillOpacity: 1 })
            .addTo(map).bindTooltip('Device location');
          // Keep a distant device from shrinking the campus circle to a single pixel.
          if (map.distance(center, point) <= radius * 3) bounds.extend(point);
        }
        const fit = () => {
          map.invalidateSize({ pan: false });
          map.fitBounds(bounds, { padding: [24, 24], animate: false });
        };
        fit();
        L.control.scale({ imperial: false }).addTo(map);
        if (typeof ResizeObserver !== 'undefined') {
          observer = new ResizeObserver(fit);
          observer.observe(host.current);
        }
        setStatus('ready');
      } catch {
        if (!disposed) setStatus('error');
      }
    }, 300);
    return () => {
      disposed = true;
      clearTimeout(timer);
      observer?.disconnect();
      map?.remove();
    };
  }, [lat, lng, radius, deviceLat, deviceLng, hint, retry]);

  return (
    <div className="flex flex-col min-w-0 gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] font-semibold text-ink">
        <span className="inline-flex items-center gap-2"><Target size={16} className="text-sky-600" />Campus boundary</span>
        {validRadius && <span className="text-sky-700 dark:text-sky-300 tabular-nums">{radius} m radius</span>}
      </div>
      <div className="relative isolate grow min-h-[270px] overflow-hidden rounded-xl border border-solid border-line bg-canvas">
        {!hint && <div className="absolute inset-0" ref={host} aria-label={`Campus map with a radius of ${radius} meters`} />}
        {(hint || status === 'loading' || status === 'error') && (
          <div className="absolute inset-0 z-[1001] flex flex-col items-center justify-center gap-3 px-6 text-center text-sm text-muted bg-canvas">
            <MapPin size={28} className="text-sky-600" />
            {hint || (status === 'loading' ? 'Loading map…' : 'Map unavailable. Check your connection.')}
          </div>
        )}
      </div>
      {!hint && (status === 'tiles' || status === 'error') && (
        <button type="button" onClick={() => setRetry(n => n + 1)} className="cursor-pointer bg-transparent border-0 text-xs text-sky-700 dark:text-sky-300">
          {status === 'tiles' ? 'Some map tiles could not load. ' : ''}Retry map
        </button>
      )}
      {!hint && <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
        <span><span className="text-sky-600">●</span> Campus center</span>
        {device && <span><span className="text-orange-700 dark:text-orange-400">●</span> Device · Zoom out if off map</span>}
        <a className="ml-auto text-sky-700 dark:text-sky-300 hover:underline" target="_blank" rel="noopener noreferrer"
          href={`https://www.google.com/maps?q=${lat},${lng}`}>Open center in Google Maps ↗</a>
      </div>}
    </div>
  );
}

// Show the measured fix even when its quality prevents a boundary decision.
function inspectGpsFix(fix, settings, at) {
  const { accuracy_m, freshness_s, geofence_locations } = settings;
  const campuses = geofence_locations.filter(site => site.is_active !== false);
  const age = Number.isFinite(fix.timestamp) ? (at - fix.timestamp) / 1000 : null;
  const ageOk = age !== null && age >= -5 && age <= freshness_s;
  const accurate = Number.isFinite(fix.accuracy) && fix.accuracy >= 0 && fix.accuracy <= accuracy_m;
  const quality = { age, ageOk, accurate, hasCampus: campuses.length > 0 };
  if (!ageOk || !accurate) {
    const issues = [];
    if (!accurate) issues.push('Accuracy insufficient');
    if (!ageOk) issues.push(age < -5 ? 'Check device clock' : 'Reading too old or undated');
    return { ...quality, retry: true, message: issues.join(' · ') };
  }
  if (!campuses.length) return { ...quality, message: 'No active campus configured' };

  // This preview tests geometry, even if enforcement is off. Only the punch evaluator decides inside/outside.
  const result = evaluateFence({
    policy: { ...settings, enable_geofence: true, applies_to: 'BOTH' },
    tracking: 'PUNCH_ONLY', type: 'IN', mode: 'OFFICE', fix, at
  });
  if (result.status === 'RETRY') return { ...quality, result, retry: true, message: 'GPS uncertainty overlaps the boundary' };
  if (result.status === 'INSIDE') return { ...quality, result, message: 'Inside campus radius' };
  if (result.status === 'BLOCKED' || result.status === 'OUTSIDE') return { ...quality, result, message: 'Outside campus radius' };
  return { ...quality, message: result.error || 'Boundary unavailable' };
}

function GpsBoundaryTester({ settings, branch, ready }) {
  const [sample, setSample] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [showMap, setShowMap] = useState(false);
  const [copyMessage, setCopyMessage] = useState('');
  const run = useRef(0);
  useEffect(() => () => { run.current++; }, []);
  const validLimits = Number.isInteger(settings.accuracy_m) && settings.accuracy_m >= 1 && settings.accuracy_m <= 1000
    && Number.isInteger(settings.freshness_s) && settings.freshness_s >= 1 && settings.freshness_s <= 300;
  const busy = attempt > 0;

  const testGps = async () => {
    const id = ++run.current;
    setShowMap(false);
    setCopyMessage('');
    setSample(null);
    let lastReading;
    try {
      for (let i = 1; i <= 3; i++) {
        setAttempt(i);
        const fix = await getCurrentGPSLocation({ timeout: 5000, enableHighAccuracy: true, maximumAge: 0, precise: true });
        if (run.current !== id) return;
        if (!fix.success || !Number.isFinite(fix.latitude) || !Number.isFinite(fix.longitude)) {
          if (fix.isPermissionDenied) {
            setSample({ error: 'Location access denied. Allow location in your browser or device settings, then retry.' });
            return;
          }
          const error = fix.isTimeout ? 'Location request timed out. Move to an open area and retry.' :
            fix.error || 'Location unavailable. Check your device GPS and retry.';
          setSample(lastReading ? { ...lastReading, error } : { error });
          if (fix.errorCode < 0) return;
          continue;
        }
        const check = inspectGpsFix(fix, settings, Date.now());
        lastReading = { fix, check };
        setSample(lastReading);
        if (!check.retry) return;
      }
    } catch (error) {
      if (run.current === id) setSample({ ...lastReading, error: error.message || 'GPS test failed. Please retry.' });
    } finally {
      if (run.current === id) setAttempt(0);
    }
  };

  const { fix, check, error } = sample || {};
  const coordinates = fix && [fix.latitude, fix.longitude].map(n => n.toFixed(6)).join(', ');
  const copy = async () => {
    const id = run.current;
    try {
      await navigator.clipboard.writeText(coordinates);
      if (run.current === id) setCopyMessage('Coordinates copied');
    } catch {
      if (run.current === id) setCopyMessage('Select the coordinates below to copy manually.');
    }
  };
  const campus = check?.result;
  const sites = settings.geofence_locations.filter(site => site.is_active !== false);
  const mappedSite = sites.find(site => site.id === campus?.campus_id) || (sites.length === 1 ? sites[0] : null);
  const inside = campus?.status === 'INSIDE';
  const colour = inside ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-800 dark:text-amber-300';
  const warn = 'text-amber-800 dark:text-amber-300';
  const action = 'inline-flex items-center justify-center gap-2 rounded-lg border border-solid border-line bg-view-surface text-ink font-semibold text-xs px-3 min-h-10 cursor-pointer hover:bg-canvas no-underline';

  return (
    <section className="crm-saas-card min-w-0 p-4 @container" aria-label="Live GPS boundary tester">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <h3 className="m-0 flex items-center gap-2 text-base font-bold text-ink">
            <Navigation className="text-sky-600 dark:text-sky-400 shrink-0" size={18} />Live GPS &amp; boundary test
          </h3>
          <p className="m-0 mt-1 text-xs text-muted leading-relaxed">
            Check this device against the current settings. Testing never records a punch.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {fix && !busy && <>
            {mappedSite && <button type="button" className={action} onClick={() => setShowMap(open => !open)} aria-expanded={showMap}>
              <Target size={14} /> {showMap ? 'Hide radius' : 'View radius'}
            </button>}
            <a href={`https://www.google.com/maps?q=${fix.latitude},${fix.longitude}`} target="_blank" rel="noopener noreferrer" className={action}>
              <ExternalLink size={14} /> Open GPS pin
            </a>
            <button className={action} type="button" onClick={copy}><Copy size={14} /> Copy coordinates</button>
          </>}
          <button type="button" disabled={!ready || busy || !validLimits} onClick={testGps}
            className="inline-flex items-center justify-center gap-2 px-4 min-h-10 rounded-lg border border-solid border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/20 text-sky-700 dark:text-sky-300 text-[13px] font-bold cursor-pointer disabled:cursor-not-allowed disabled:opacity-60">
            {busy || sample ? <RefreshCw size={15} className={busy ? 'animate-spin' : ''} /> : <MapPin size={15} />}
            {busy ? `Testing ${attempt}/3` : sample ? 'Retry' : 'Test GPS'}
          </button>
        </div>
      </div>
      <div role="status" aria-live="polite">
        {!validLimits && <p className={`mb-0 text-sm ${warn}`}>Enter an error limit of 1–1,000 m and an age limit of 1–300 s.</p>}
        {copyMessage && <p className="text-xs text-muted mb-0">{copyMessage}</p>}
        {error && <p className={`text-sm mb-0 ${warn}`}>{error}{fix ? ' Showing the last available reading.' : ''}</p>}
        {fix && (
          <div className="mt-3 rounded-xl border border-solid border-line bg-canvas p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className={`flex items-center gap-2 text-sm ${colour}`}>
                {inside ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
                {check.message}
              </strong>
              <span className="text-xs text-muted">{branch} · Location access allowed</span>
            </div>
            <dl className="grid grid-cols-1 @min-[440px]:grid-cols-2 @min-[920px]:grid-cols-4 gap-3 mt-3 mb-0 text-xs text-muted">
              <div>
                <dt>Coordinates</dt>
                <dd className="m-0 mt-1 font-mono text-ink select-text break-words">{coordinates}</dd>
              </div>
              <div>
                <dt>Accuracy · limit {settings.accuracy_m} m</dt>
                <dd className={`m-0 mt-1 font-semibold tabular-nums ${check.accurate ? 'text-ink' : warn}`}>
                  {Number.isFinite(fix.accuracy) && fix.accuracy >= 0 ? `±${Math.ceil(fix.accuracy * 10) / 10} m` : 'Unknown'}
                </dd>
              </div>
              <div>
                <dt>Age at test · limit {settings.freshness_s} s</dt>
                <dd className={`m-0 mt-1 font-semibold tabular-nums ${check.ageOk ? 'text-ink' : warn}`}>
                  {check.age === null ? 'Unknown' : check.age < -5 ? 'Clock mismatch' : `${Math.max(0, Math.ceil(check.age * 10) / 10)} s`}
                </dd>
              </div>
              <div>
                <dt>Campus boundary</dt>
                <dd className="m-0 mt-1 font-semibold text-ink break-words">
                  {!check.hasCampus ? 'No active campus configured' : campus?.name
                    ? `${campus.name} · ${campus.branch_code} · ${Math.round(campus.distance)} m away · ${campus.radius} m radius`
                    : mappedSite ? `${mappedSite.name} · ${mappedSite.radius_meters} m · Not evaluated` : 'Not evaluated'}
                </dd>
              </div>
            </dl>
            {check.retry && !busy && <p className="mb-0 mt-3 text-xs text-muted">Move to an open area and retry for a more precise reading.</p>}
          </div>
        )}
      </div>
      {showMap && mappedSite && fix && <div className="mt-3"><CampusRadiusMap campus={mappedSite} device={fix} /></div>}
    </section>
  );
}

function MobileAttendanceHeader({ activeTab, status, lastSync, refreshing, onRefresh, onSync, action, children }) {
  const strip = useRef(null);
  const syncDialog = useRef(null);
  const statusLabel = status === 'offline' ? 'Offline' : status === 'syncing' ? 'Syncing' : 'Synced';
  const syncInfo = lastSync ? `${statusLabel} · Last sync ${formatTimeIST(lastSync)} IST` : statusLabel;

  // Only move the tab strip, never scroll the report or the page.
  useEffect(() => {
    const tabs = strip.current;
    const revealCurrent = () => {
      // A hidden mobile dialog must not leave the desktop view inert after rotation.
      if (!tabs.clientWidth) {
        if (syncDialog.current?.open) syncDialog.current.close();
        return;
      }
      const selected = tabs.querySelector('[aria-pressed="true"]');
      if (!selected) return;
      const left = selected.offsetLeft;
      const right = left + selected.offsetWidth;
      if (left < tabs.scrollLeft || right > tabs.scrollLeft + tabs.clientWidth) {
        tabs.scrollLeft = left - (tabs.clientWidth - selected.offsetWidth) / 2;
      }
    };
    revealCurrent();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(revealCurrent);
    observer?.observe(tabs);
    return () => observer?.disconnect();
  }, [activeTab]);

  const sync = forceFull => {
    syncDialog.current.close();
    void onSync({ forceFull, silent: false });
  };

  return (
    <div className={`crm-saas-card ${attendanceStyles.mobileHeader}`}>
      <div ref={strip} role="group" aria-label="Attendance sections"
        className={`${attendanceStyles.tabs} ${attendanceStyles.mobileStrip}`}>
        {children}
      </div>
      <div className={attendanceStyles.mobileAction}>{action}</div>
      <div className={attendanceStyles.mobileRefresh}>
        <button type="button" data-flat="true" onClick={onRefresh} disabled={refreshing}
          title="Refresh this tab" aria-label={refreshing ? 'Refreshing attendance' : 'Refresh this tab'}>
          <RefreshCw size={17} aria-hidden className={refreshing ? 'animate-spin' : ''} />
          <span aria-hidden data-sync={status} />
        </button>
        <button type="button" data-flat="true" aria-haspopup="dialog"
          title={`Local DB · ${syncInfo}`} aria-label={`Local DB sync options · ${syncInfo}`}
          onClick={event => {
            if (event.shiftKey) void onSync({ forceFull: true, silent: false });
            else syncDialog.current.showModal();
          }}>
          <ChevronDown size={15} aria-hidden />
        </button>
      </div>
      <dialog ref={syncDialog} aria-label="Attendance sync" className={attendanceStyles.mobileSyncDialog}
        onClick={event => { if (event.target === event.currentTarget) syncDialog.current.close(); }}>
        <div>
          <header>
            <strong>Local DB</strong>
            <button type="button" data-flat="true" aria-label="Close sync options" onClick={() => syncDialog.current.close()}>
              <X size={17} aria-hidden />
            </button>
          </header>
          <p role="status">{syncInfo}</p>
          <button type="button" data-flat="true" disabled={status === 'syncing'} onClick={event => sync(event.shiftKey)}>
            <RefreshCw size={16} aria-hidden /> Sync changes
          </button>
          <button type="button" data-flat="true" disabled={status === 'syncing'} onClick={() => sync(true)}>
            <Database size={16} aria-hidden /> Full resync
          </button>
        </div>
      </dialog>
    </div>
  );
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
  const { canExport: canExportDataPower } = useDataPowers({ moduleAccess, userRole });
  const allowMultiPunch = Boolean(
    moduleAccess?.allow_multi_punch || 
    moduleAccess?.attendance?.allow_multi_punch ||
    moduleAccess?.powers?.allow_multi_punch
  );

  const effectiveTenantId = useMemo(() => {
    if (tenantId && tenantId !== 'default') return tenantId;
    if (moduleAccess?._tenantId && moduleAccess._tenantId !== 'default') return moduleAccess._tenantId;
    const comp = (userCompany || '').toLowerCase().trim();
    if (comp.includes('supuja')) return '0a37b8e8-1c28-4e19-8891-951fc3f8f8af';
    if (comp.includes('testing')) return '922d3e72-6588-457f-a562-4f1bdbf10d98';
    return tenantId && tenantId !== 'default' ? tenantId : '00000000-0000-0000-0000-000000000001';
  }, [tenantId, userCompany, moduleAccess?._tenantId]);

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

  const [workspaces, setWorkspaces] = useState([]);
  useEffect(() => {
    let current = true;
    if (['shift_rules','geofencing','leave_policy'].includes(activeTab)) {
      attendanceWorkspaces().then(res => { if (current && res.success) setWorkspaces(res.data); }).catch(() => {});
    }
    return () => { current = false; };
  }, [activeTab, effectiveTenantId]);
  const resolvedTenantCode = workspaces.find(t => t.id === effectiveTenantId)?.tenant_code || '';
  const initialCompany = resolvedWorkspaceCompany;
  const [selectedShiftPolicyCompany, setSelectedShiftPolicyCompany] = useState(initialCompany);
  const [selectedShiftPolicyBranch, setSelectedShiftPolicyBranch] = useState('All Branches');
  const handleSelectGeofenceBranch = branch => setSelectedShiftPolicyBranch(branch);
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
  const [geofenceSettings, setGeofenceSettings] = useState({ ...geofenceDefaults, geofence_locations: [] });
  const [fenceSnapshot, setFenceSnapshot] = useState(null);
  const [fenceRefresh, setFenceRefresh] = useState(0);
  const fenceRequest = useRef(0);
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

  const getCompanyTenantId = comp => {
    if (!isMasterAdmin || comp === initialCompany) return effectiveTenantId;
    return workspaces.find(t => t.tenant_code === comp || t.name === comp)?.id || null;
  };
  const policyTenant = getCompanyTenantId(selectedShiftPolicyCompany);
  const policyCompany = workspaces.find(t => t.id === policyTenant)?.name || selectedShiftPolicyCompany;
  const workspacePicker = (
    <UniversalBranchSelect compact title="SELECT WORKSPACE" placeholder="Workspace"
      value={workspaces.find(t => t.id === policyTenant)?.tenant_code || ''}
      extraTopOptions={workspaces.map(t => ({ value: t.tenant_code, label: t.tenant_code + ' — ' + t.name }))}
      onChange={code => {
        setSelectedShiftPolicyCompany(code);
        setSelectedShiftPolicyBranch('All Branches');
        setActiveShiftIndex(0);
      }} />
  );

  useEffect(() => {
    let current = true;
    setAvailablePolicyBranches([]);
    if (policyTenant) getTenantBranches(policyTenant).then(res => {
      if (current) setAvailablePolicyBranches((Array.isArray(res) ? res : res?.branches || []).filter(b => b?.is_active !== false));
    }).catch(() => {});
    return () => { current = false; };
  }, [policyTenant]);
  const shiftRequest = useRef(0);

  // Fetch dynamic shift policy from backend (LocalDB + Delta Sync aware)
  const fetchTenantShiftPolicy = async (comp = selectedShiftPolicyCompany, branch = selectedShiftPolicyBranch, force = false) => {
    const request = ++shiftRequest.current;
    const cacheKey = `shift_policy|${comp || ''}|${branch || 'All Branches'}`;
    if (!force && !attDirtyKeysRef.current.has('shift_policy')) {
      const cached = await readScopedCacheEntry(cacheKey);
      if (request !== shiftRequest.current) return;
      if (cached?.data) {
        setTenantShiftPolicy(cached.data);
        return;
      }
    }
    if (!tenantShiftPolicy) setLoadingShiftPolicy(true);
    try {
      const targetTenantId = getCompanyTenantId(comp);
      if (!targetTenantId) return;
      const res = await getTenantAttendancePolicy(targetTenantId, comp, branch);
      if (request !== shiftRequest.current) return;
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

  const fenceKey = JSON.stringify([policyTenant, selectedShiftPolicyBranch]);
  const fenceReady = fenceSnapshot?.key === fenceKey;
  const unsavedFence = fenceReady && JSON.stringify(geofenceSettings) !== fenceSnapshot.value;
  useEffect(() => {
    if (activeTab !== 'geofencing' || !policyTenant) return;
    const request = ++fenceRequest.current;
    setFenceSnapshot(null);
    setGeofenceSettings({ ...geofenceDefaults, geofence_locations: [] });
    setGeofenceToast(null);
    setShowLocationModal(false);
    getOfficeFence(policyTenant, selectedShiftPolicyBranch).then(res => {
      if (request !== fenceRequest.current) return;
      if (!res.success) throw new Error(res.error);
      setGeofenceSettings(res.data);
      setFenceSnapshot({ key: fenceKey, value: JSON.stringify(res.data) });
    }).catch(err => {
      if (request === fenceRequest.current) setGeofenceToast({ type: 'error', message: err.message });
    });
    return () => { fenceRequest.current++; };
  }, [activeTab, fenceKey, policyTenant, selectedShiftPolicyBranch, fenceRefresh]);

  // GPS policy has independent persistence and must not be reset by an older shift cache.
  const [gpsDisciplineSettings, setGpsDisciplineSettings] = useState(DEFAULT_GPS_DISCIPLINE_POLICY);
  const [gpsExemptEmailsText, setGpsExemptEmailsText] = useState('');
  const [savingGpsDiscipline, setSavingGpsDiscipline] = useState(false);
  const [gpsDisciplineToast, setGpsDisciplineToast] = useState(null);
  const gpsPolicyRequest = useRef(0);
  const [gpsSettingsScope, setGpsSettingsScope] = useState('');
  const gpsScope = JSON.stringify([selectedShiftPolicyCompany, selectedShiftPolicyBranch]);
  useEffect(() => {
    if (activeTab !== 'shift_rules' || !(isAdmin || isMasterAdmin)) return;
    let cancelled = false;
    gpsPolicyRequest.current++;
    const tenant = getCompanyTenantId(selectedShiftPolicyCompany);
    void getGpsDisciplineSettings(tenant, selectedShiftPolicyBranch).then(res => {
      if (cancelled) return;
      if (!res?.success) throw new Error(res?.error || 'GPS policy unavailable');
      setGpsDisciplineToast(null);
      setGpsDisciplineSettings(res.policy);
      setGpsExemptEmailsText(res.policy.exempt_emails.join(', '));
      setGpsSettingsScope(gpsScope);
    }).catch(() => {
      if (cancelled) return;
      setGpsSettingsScope('');
      setGpsDisciplineToast({ type: 'error', message: 'GPS policy load nahi hui. Database setup aur access check karein.' });
    });
    return () => { cancelled = true; };
  }, [activeTab, gpsScope, selectedShiftPolicyCompany, selectedShiftPolicyBranch, isAdmin, isMasterAdmin]);

  // Save GPS Discipline Policy (Shift Rules tab)
  const handleSaveGpsDisciplinePolicy = async () => {
    if (gpsSettingsScope !== gpsScope || savingGpsDiscipline) return;
    const request = gpsPolicyRequest.current;
    setSavingGpsDiscipline(true);
    setGpsDisciplineToast(null);
    try {
      const targetTenantId = getCompanyTenantId(selectedShiftPolicyCompany);
      const res = await saveGpsDisciplinePolicy(
        targetTenantId,
        selectedShiftPolicyCompany,
        {
          ...gpsDisciplineSettings,
          exempt_emails: gpsDisciplineSettings.exempt_emails
        },
        userName || 'Admin',
        selectedShiftPolicyBranch
      );
      if (request !== gpsPolicyRequest.current) return;
      if (res?.success) {
        if (res.gps_discipline_policy) {
          setGpsDisciplineSettings(normalizeGpsDisciplinePolicy(res.gps_discipline_policy));
        }
        setGpsDisciplineToast({ type: 'success', message: 'GPS discipline settings saved.' });
        setTimeout(() => setGpsDisciplineToast(null), 4000);
      } else {
        setGpsDisciplineToast({ type: 'error', message: res?.error || 'Could not save GPS Discipline Policy' });
      }
    } catch (err) {
      setGpsDisciplineToast({ type: 'error', message: err?.message || 'Error saving GPS Discipline Policy' });
    } finally {
      setSavingGpsDiscipline(false);
    }
  };

  // Save Geofence Policy
  const handleSaveGeofencePolicy = async () => {
    if (!fenceReady || savingGeofence) return;
    const request = ++fenceRequest.current;
    setSavingGeofence(true);
    setGeofenceToast(null);
    try {
      const res = await saveOfficeFence(policyTenant, selectedShiftPolicyBranch, geofenceSettings);
      if (request !== fenceRequest.current) return;
      if (!res.success) throw new Error(res.error);
      setGeofenceSettings(res.data);
      setFenceSnapshot({ key: fenceKey, value: JSON.stringify(res.data) });
      setGeofenceToast({ type: 'success', message: 'Geofence settings saved and verified.' });
    } catch (err) {
      if (request === fenceRequest.current) setGeofenceToast({ type: 'error', message: err.message });
    } finally { setSavingGeofence(false); }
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
      latitude: loc.latitude ?? '',
      longitude: loc.longitude ?? '',
      radius_meters: loc.radius_meters || 200,
      address: loc.address || '',
      is_active: loc.is_active !== false
    });
    setShowLocationModal(true);
  };

  const handleSaveLocationForm = (e) => {
    e.preventDefault();
    if (!locationForm.name.trim() || locationForm.latitude === '' || locationForm.longitude === '') {
      alert('Please provide Campus Name, Latitude, and Longitude');
      return;
    }
    const cleanLocation = {
      id: editingLocationIndex !== null ? (geofenceSettings.geofence_locations[editingLocationIndex]?.id || `loc_${Date.now()}`) : `loc_${Date.now()}`,
      name: locationForm.name.trim(),
      branch_code: resolveSite(scopedPolicyBranches, locationForm.branch_name)?.branch_code || '',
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

  const handleRemoveLocation = async (index) => {
    if (!(await crmConfirm('Are you sure you want to remove this office geofence location?'))) return;
    const updated = (geofenceSettings.geofence_locations || []).filter((_, i) => i !== index);
    setGeofenceSettings({
      ...geofenceSettings,
      geofence_locations: updated
    });
  };

  const handleFetchCurrentCoordsForForm = async () => {
    try {
      const loc = await getCurrentGPSLocation({ timeout: 5000, enableHighAccuracy: true, maximumAge: 0, precise: true });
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
        policyCompany,
        { ...shiftConfigForm, company_name: policyCompany },
        userName || 'Admin',
        selectedShiftPolicyBranch
      );
      if (res?.success) {
        setShiftConfigToast({ type: 'success', message: '🎉 Shift Policy & Timings saved successfully!' });
        await fetchTenantShiftPolicy(selectedShiftPolicyCompany, selectedShiftPolicyBranch, true);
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
  const [monthlyViewMode, setMonthlyViewMode, mobileMonthly] = useTableViewPreference('Attendance/AttendanceModule-1');
  const [regularizationViewMode, setRegularizationViewMode, mobileRequests] = useTableViewPreference('Attendance/AttendanceModule-2');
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
  const [punchStage, setPunchStage] = useState(''); // '' | 'gps' | 'saving'
  const [punchMessage, setPunchMessage] = useState(null);
  const [punchError, setPunchError] = useState(null);

  // Punch Confirm Modal state (prevents accidental punch)
  const [punchConfirm, setPunchConfirm] = useState(null); // null | 'IN' | 'OUT'
  const [showLiveTrackingPermissionModal, setShowLiveTrackingPermissionModal] = useState(false);
  const [gpsDiagnosticModal, setGpsDiagnosticModal] = useState(null);
  const [gpsDisciplineState, setGpsDisciplineState] = useState(null);
  const [gpsTickNowMs, setGpsTickNowMs] = useState(() => Date.now());
  const gpsDisciplineSyncedAtRef = useRef(0);
  const gpsRefreshRef = useRef(null);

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
        const gps = typeof getFastPreWarmGPS === 'function'
          ? await getFastPreWarmGPS(1500)
          : await getCurrentGPSLocation({ timeout: 1500, enableHighAccuracy: false, maximumAge: 300000 });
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
  const [monthlyMatrixExportFormat, setMonthlyMatrixExportFormat] = useState('csv');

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
    if (!canExportDataPower) return;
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

  // Export Leave Balances Roster Excel
  const handleExportLeaveRosterExcel = async () => {
    if (!canExportDataPower) return;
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
      r.empCode || '',
      r.empName || '',
      r.email || '',
      r.department || '',
      r.role || '',
      r.doj || '—',
      r.tenureMonths || 0,
      r.cl?.quota ?? 8,
      r.cl?.availed ?? 0,
      r.cl?.balance ?? 8,
      r.sl?.quota ?? 6,
      r.sl?.availed ?? 0,
      r.sl?.balance ?? 6,
      r.el?.quota ?? 15,
      r.el?.availed ?? 0,
      r.el?.balance ?? 15,
      r.el?.status === 'LOCKED' ? 'LOCKED (1-Yr Probation)' : 'UNLOCKED',
      r.cpl?.earned ?? 0,
      r.cpl?.availed ?? 0,
      r.cpl?.balance ?? 0,
      r.lwp?.availed ?? 0,
      r.totalLeavesAvailed ?? 0
    ]);

    await downloadExcelRows({
      filename: `Leave_Balances_Ledger_Report_${teamLeaveReportData.year || new Date().getFullYear()}.xlsx`,
      sheetName: 'Leave Balances',
      headers,
      rows
    });
  };

  // Export Leave History Audit CSV
  const handleExportLeaveHistoryCSV = () => {
    if (!canExportDataPower) return;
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

  // Export Leave History Audit Excel
  const handleExportLeaveHistoryExcel = async () => {
    if (!canExportDataPower) return;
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
      r.id || '',
      r.emp_name || '',
      r.email || '',
      r.department || '',
      r.leave_type || '',
      r.from_date || '',
      r.to_date || '',
      r.total_days || 1,
      r.reason || '',
      r.status || 'PENDING',
      formatDateIST(r.applied_at, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }),
      r.approver_name || '—',
      r.approver_remarks || '',
      r.action_at ? formatDateIST(r.action_at, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }) : '—'
    ]);

    await downloadExcelRows({
      filename: `Leave_Applications_Audit_Report_${teamLeaveReportData.year || new Date().getFullYear()}.xlsx`,
      sheetName: 'Leave Audit Log',
      headers,
      rows
    });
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
  const [expandedDailyCardKey, setExpandedDailyCardKey] = useState(null);
  const [expandedMatrixCardKey, setExpandedMatrixCardKey] = useState(null);
  const [expandedTimesheetCardKey, setExpandedTimesheetCardKey] = useState(null);

  // Monthly Matrix State (initialized strictly from IST date)
  const [matrixMonth, setMatrixMonth] = useState(() => parseInt(getTodayDateString().split('-')[1], 10) || (new Date().getMonth() + 1));
  const [matrixYear, setMatrixYear] = useState(() => parseInt(getTodayDateString().split('-')[0], 10) || new Date().getFullYear());
  const [matrixPeriodType, setMatrixPeriodType] = useState('FULL_MONTH'); // 'FULL_MONTH' | 'FIRST_HALF' | 'SECOND_HALF' | 'TILL_TODAY' | 'CUSTOM_DAYS'
  const [matrixCustomStartDay, setMatrixCustomStartDay] = useState(1);
  const [matrixCustomEndDay, setMatrixCustomEndDay] = useState(15);
  const [monthlyMatrixData, setMonthlyMatrixData] = useState({ rows: [], monthDates: [], summary: {} });
  const [loadingMonthlyMatrix, setLoadingMonthlyMatrix] = useState(false);
  const [timesheetEmployeeFilter, setTimesheetEmployeeFilter] = useState('ALL');


  // In-flight & cache refs for fast instant loading (< 1s)
  const matrixInFlightRef = useRef(false);
  const matrixInFlightKeyRef = useRef('');
  const matrixRequestIdRef = useRef(0);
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

  // Device changes don't update the attendance digest. Only poll a visible field punch.
  useEffect(() => {
    if (activeTab !== 'my_attendance' || moduleAccess?.tracking_policy !== 'LIVE_TRACKING' ||
        !todayRecord?.id || !todayRecord?.in_time || todayRecord.out_time || todayRecord._offlinePending) return;
    let disposed = false;
    let busy = false;
    let dueTimer;
    const refresh = async () => {
      if (busy || disposed || document.visibilityState === 'hidden') return;
      if (!navigator.onLine) { setGpsDisciplineState(null); return; }
      busy = true;
      clearTimeout(dueTimer);
      try {
        const response = await enforceMyGpsDisciplineAutoPunchOut({ attendanceId: todayRecord.id });
        if (disposed || !navigator.onLine) return;
        const state = response?.success ? response.gpsDiscipline : null;
        const synced = Date.now();
        gpsDisciplineSyncedAtRef.current = synced;
        setGpsTickNowMs(synced);
        setGpsDisciplineState(state ? { ...state, attendanceId: todayRecord.id } : null);
        if (response?.closed) await fetchTodayAttendance(true, true);
        const dueIn = state?.policy?.auto_punch_out_enabled ? gpsCountdownSeconds(state) : null;
        if (dueIn > 0 && dueIn < 25) {
          dueTimer = setTimeout(refresh, dueIn * 1000);
        }
      } catch {
        if (!disposed) setGpsDisciplineState(null);
      } finally { busy = false; }
    };
    const offline = () => setGpsDisciplineState(null);
    gpsRefreshRef.current = refresh;
    void refresh();
    const interval = setInterval(refresh, 25000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('online', refresh);
    window.addEventListener('offline', offline);
    return () => {
      disposed = true;
      setGpsDisciplineState(null);
      gpsRefreshRef.current = null;
      clearTimeout(dueTimer);
      clearInterval(interval);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('online', refresh);
      window.removeEventListener('offline', offline);
    };
  }, [activeTab, attendanceScope, moduleAccess?.tracking_policy, todayRecord?.id, todayRecord?.in_time,
    todayRecord?.out_time, todayRecord?._offlinePending, fetchTodayAttendance]);

  useEffect(() => {
    if (!gpsDisciplineState?.currentlyOff) return;
    const timer = setInterval(() => setGpsTickNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [gpsDisciplineState?.currentlyOff]);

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
      const cacheReqId = ++matrixRequestIdRef.current;
      const cached = await readScopedCacheEntry(cacheKey);
      if (cacheReqId !== matrixRequestIdRef.current) return;
      if (isMatrixFresh(cached)) {
        setMonthlyMatrixData(cached.data);
        lastFetchedParamsRef.current = currentParamsKey;
        const ageMs = Date.now() - (cached.updatedAt || cached.savedAt || 0);
        if (isCurrentOrFutureMonth && ageMs > 45000 && matrixInFlightKeyRef.current !== currentParamsKey) {
          void fetchTeamMonthlyMatrix(true, true);
        }
        return;
      }
    }
    if (matrixInFlightRef.current && matrixInFlightKeyRef.current === currentParamsKey && (!force || background)) return;
    const reqId = ++matrixRequestIdRef.current;
    matrixInFlightRef.current = true;
    matrixInFlightKeyRef.current = currentParamsKey;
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
        persistScopedCache(cacheKey, stamped);
        if (reqId === matrixRequestIdRef.current) {
          setMonthlyMatrixData(stamped);
          lastFetchedParamsRef.current = currentParamsKey;
          attDirtyKeysRef.current.delete('team_matrix');
        }
      }
    } catch (err) {
      if (reqId === matrixRequestIdRef.current) console.error("Fetch Monthly Matrix Error:", err);
    } finally {
      if (reqId === matrixRequestIdRef.current) {
        matrixInFlightRef.current = false;
        matrixInFlightKeyRef.current = '';
        if (!background) setLoadingMonthlyMatrix(false);
      }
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
  const saveOfflinePunch = async (type, record, location, scope, submission) => {
    if (!submission) return false;
    const check = canPerformOfflineAction('attendancePunch');
    if (!check.allowed) {
      if (scope === attendanceScopeRef.current) setPunchError(check.reason);
      return false;
    }
    try {
      const queued = await enqueueOfflineAction('create', 'attendance', {
        ...submission,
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
      if (scope === attendanceScopeRef.current) setPunchMessage('⚡ Punch saved on this device. Pending verification.');
      return true;
    } catch (error) {
      console.error('Attendance offline save failed:', error);
      if (scope === attendanceScopeRef.current) setPunchError('Punch save nahi hua. Network/storage check karke dobara try karein.');
      return false;
    }
  };

  const capturePunch = async (type, overrideCoords) => {
    const platform = checkAttendancePlatformAccess(moduleAccess, userRole, userEmail);
    if (!platform.allowed) return { ok: false, error: platform.error };
    const result = await prepareAttendancePunch({ type, overrideCoords, tenant: effectiveTenantId,
      email: userEmail, tracking: moduleAccess?.tracking_policy });
    return { ...result, clientPlatform: platform.platformKey };
  };

  const handleConfirmedPunchIn = async (overrideCoords = null) => {
    setPunchConfirm(null);
    if (overrideCoords) setGpsDiagnosticModal(null);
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
    let submission;
    try {
      setPunchStage('gps');
      const gps = await capturePunch('IN', overrideCoords);
      if (!isCurrent()) return;
      if (!gps.ok) {
        setPunchError(gps.error);
        if (gps.needsAppSettings || gps.needsLocationSettings || gps.retryGps || gps.diagnostics) {
          setGpsDiagnosticModal({ isOpen: true, punchType: 'IN', issue: gps });
        }
        return;
      }
      punchLocation = gps.location;
      submission = { evidence: gps.evidence, clientPlatform: gps.clientPlatform };
      offlineRecord.in_time = new Date().toISOString();
      if (!navigator.onLine) {
        if (await saveOfflinePunch('IN', offlineRecord, punchLocation, scope, submission)) accepted = offlineRecord;
        return;
      }
      setPunchStage('saving');
      const res = await punchIn({
        ...submission,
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
        && await saveOfflinePunch('IN', offlineRecord, punchLocation, scope, submission)) accepted = offlineRecord;
      else {
        if (isDeploymentError) {
          setPunchError('Naya update aaya hai. Kripya page refresh (Ctrl + Shift + R) karein aur Punch In karein.');
        } else {
          setPunchError(err?.message ? `Punch In error: ${err.message}` : 'Punch In confirm nahi ho saka. Status dobara verify karein.');
        }
      }
    } finally {
      if (punchInFlightRef.current === scope) punchInFlightRef.current = false;
      setPunchStage('');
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

  const handleConfirmedPunchOut = async (overrideCoords = null) => {
    setPunchConfirm(null);
    if (overrideCoords) setGpsDiagnosticModal(null);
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
    let submission;
    try {
      setPunchStage('gps');
      const gps = await capturePunch('OUT', overrideCoords);
      if (!isCurrent()) return;
      if (!gps.ok) {
        setPunchError(gps.error);
        if (gps.needsAppSettings || gps.needsLocationSettings || gps.retryGps || gps.diagnostics) {
          setGpsDiagnosticModal({ isOpen: true, punchType: 'OUT', issue: gps });
        }
        return;
      }
      punchLocation = gps.location;
      submission = { evidence: gps.evidence, clientPlatform: gps.clientPlatform };
      offlineRecord.out_time = new Date().toISOString();
      if (!navigator.onLine) {
        if (await saveOfflinePunch('OUT', offlineRecord, punchLocation, scope, submission)) accepted = true;
        return;
      }
      setPunchStage('saving');
      const res = await punchOut({
        ...submission,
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

      if (isNetworkFailure && isCurrent()) accepted = await saveOfflinePunch('OUT', offlineRecord, punchLocation, scope, submission);
      else {
        if (isDeploymentError) {
          setPunchError('Naya update aaya hai. Kripya page refresh (Ctrl + Shift + R) karein aur Punch Out karein.');
        } else {
          setPunchError(err?.message ? `Punch Out error: ${err.message}` : 'Punch Out confirm nahi ho saka. Status dobara verify karein.');
        }
      }
    } finally {
      if (punchInFlightRef.current === scope) punchInFlightRef.current = false;
      setPunchStage('');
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

  const [trackingRow, setTrackingRow] = useState(null);
  const [trackingSummary, setTrackingSummary] = useState({});
  const [trackingRefresh, setTrackingRefresh] = useState(0);
  const trackingScope = useMemo(() => activeTab === 'team_report' && teamReportView === 'DAILY'
    ? filteredTeamRecords.filter(r => r.id && r.in_time && r.tracking_policy === 'LIVE_TRACKING').map(r => r.id).join(',')
    : '', [activeTab, teamReportView, filteredTeamRecords]);
  useEffect(() => {
    if (!trackingScope) return;
    let disposed = false, running = false;
    const ids = trackingScope.split(',');
    const reload = async () => {
      if (running || document.visibilityState === 'hidden') return;
      running = true;
      const next = {};
      try {
        for (let i = 0; i < ids.length && !disposed; i += 60) {
          const data = await getAttendanceTrackingReport(ids.slice(i, i + 60));
          for (const item of data?.records || []) next[item.id] = item;
        }
      } catch { /* Keep attendance available even if tracking history is unavailable. */ }
      finally {
        if (!disposed) setTrackingSummary(next);
        running = false;
      }
    };
    void reload();
    const timer = teamEndDate >= attendanceDate ? setInterval(reload, 60000) : null;
    document.addEventListener('visibilitychange', reload);
    return () => { disposed = true; clearInterval(timer); document.removeEventListener('visibilitychange', reload); };
  }, [trackingScope, trackingRefresh, attendanceDate, teamEndDate]);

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
      if (r.status === 'LWP' || rem.includes('[lwp]') || rem.includes('leave without pay') || /\blwp\b/.test(rem)) {
        lwp += 1;
      } else if (r.status === 'CPL' || rem.includes('[cpl]') || rem.includes('compensatory') || rem.includes('comp off') || /\bcpl\b/.test(rem)) {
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



  // Export Column-wise Monthly Timesheet to CSV (Option A: 4 rows per employee: Status, In Time, Out Time, Work Duration)
  const handleExportMonthlyTimesheetCSV = () => {
    if (!canExportDataPower) return;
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

  // Export Column-wise Monthly Timesheet to Excel
  const handleExportMonthlyTimesheetExcel = async () => {
    if (!canExportDataPower) return;
    const rowsToExport = timesheetRows || [];
    if (rowsToExport.length === 0) return;

    const datesHeaders = (monthlyMatrixData?.monthDates || []).map(d => `${d.dayNumber} (${d.dayNameShort})`);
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

      const statusDayValues = (r.days || []).map(d => {
        if (!d) return '—';
        return d.code === 'WO' ? 'Week Off' : (d.code === 'H' ? 'Holiday' : (d.code === 'A' ? 'Absent' : (d.code === 'R' ? 'PR' : (d.code || '—'))));
      });
      exportRows.push([
        r.emp_id || '',
        r.emp_name || '',
        r.email || '',
        r.department || '',
        'Status',
        ...statusDayValues,
        r.summary?.totalPresent || 0,
        (r.summary?.totalHalfDays || 0) + (r.summary?.totalShortLeaves || 0),
        r.summary?.totalSundays || 0,
        r.summary?.totalHolidays || 0,
        r.summary?.totalAbsent || 0,
        '—',
        '—'
      ]);

      const inDayValues = (r.days || []).map(d => {
        if (!d) return '—';
        const inStr = d.record?.in_time ? formatPunchTime(d.record.in_time) : '';
        return inStr || '—';
      });
      exportRows.push([
        r.emp_id || '',
        r.emp_name || '',
        r.email || '',
        r.department || '',
        'In Time',
        ...inDayValues,
        '—', '—', '—', '—', '—', '—', '—'
      ]);

      const outDayValues = (r.days || []).map(d => {
        if (!d) return '—';
        const outStr = d.record?.out_time ? formatPunchTime(d.record.out_time) : '';
        if (outStr) return outStr;
        if (d.record?.in_time) return 'Working...';
        return '—';
      });
      exportRows.push([
        r.emp_id || '',
        r.emp_name || '',
        r.email || '',
        r.department || '',
        'Out Time',
        ...outDayValues,
        '—', '—', '—', '—', '—', '—', '—'
      ]);

      const durationDayValues = (r.days || []).map(d => {
        if (!d) return '—';
        const durStr = d.record?.total_working_minutes > 0 ? formatMinutesToHours(d.record.total_working_minutes) : '';
        if (durStr) return durStr;
        if (d.record?.in_time) return '0h 00m';
        return '—';
      });
      exportRows.push([
        r.emp_id || '',
        r.emp_name || '',
        r.email || '',
        r.department || '',
        'Work Duration',
        ...durationDayValues,
        '—', '—', '—', '—', '—',
        r.summary?.totalHoursFormatted || '0h',
        avgHours
      ]);
    });

    const searchSuffix = teamSearchQuery ? `_${teamSearchQuery.replace(/[^a-zA-Z0-9]/g, '_')}` : '';
    const filterSuffix = attendanceFilterMode === 'ACTIVE_PUNCH_ONLY' ? '_PunchedOnly' : (attendanceFilterMode === 'NO_PUNCH_ONLY' ? '_InactiveOnly' : '');
    const monthName = new Date(matrixYear, matrixMonth - 1, 1).toLocaleString('en-US', { month: 'long' });
    const periodSuffix = (monthlyMatrixData?.startDay && monthlyMatrixData?.endDay && (monthlyMatrixData.startDay !== 1 || monthlyMatrixData.endDay !== monthlyMatrixData.daysInMonth))
      ? `_Day${monthlyMatrixData.startDay}to${monthlyMatrixData.endDay}`
      : '';
    const empSuffix = timesheetEmployeeFilter !== 'ALL' ? `_${timesheetEmployeeFilter.replace(/[^a-zA-Z0-9]/g, '_')}` : '';

    await downloadExcelRows({
      filename: `Monthly_Timesheet_${monthName}_${matrixYear}${periodSuffix}${empSuffix}${filterSuffix}${searchSuffix}.xlsx`,
      sheetName: 'Monthly Timesheet',
      headers,
      rows: exportRows
    });
  };

  // Export Daily / Range Team Attendance to CSV (Filter & Search aware)
  const handleExportCSV = () => {
    if (!canExportDataPower) return;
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

  // Export Daily / Range Team Attendance to Excel (Filter & Search aware)
  const handleExportExcel = async () => {
    if (!canExportDataPower) return;
    const recordsToExport = filteredTeamRecords || [];
    if (recordsToExport.length === 0) return;
    const isRange = teamStartDate !== teamEndDate;
    const headers = isRange
      ? ['Emp ID', 'Employee Name', 'Email', 'Department', 'Date', 'In Time', 'Out Time', 'Duration', 'Status', 'Regularized', 'Remarks']
      : ['Emp ID', 'Employee Name', 'Email', 'Department', 'In Time', 'Out Time', 'Duration', 'Status', 'Regularized', 'Remarks'];

    const rows = recordsToExport.map(r => {
      const base = [
        r.emp_code || '',
        r.emp_name || '',
        r.email || '',
        r.department || ''
      ];
      if (isRange) {
        base.push(r.attendance_date || '');
      }
      base.push(
        r.in_time ? formatTimeIST(r.in_time) : '',
        r.out_time ? formatTimeIST(r.out_time) : '',
        formatMinutesToHours(r.total_working_minutes),
        r.status || 'ABSENT',
        r.is_regularized ? 'Yes' : 'No',
        r.remarks || ''
      );
      return base;
    });

    const searchSuffix = teamSearchQuery ? `_${teamSearchQuery.replace(/[^a-zA-Z0-9]/g, '_')}` : '';
    const filterSuffix = attendanceFilterMode === 'ACTIVE_PUNCH_ONLY' ? '_PunchedOnly' : (attendanceFilterMode === 'NO_PUNCH_ONLY' ? '_InactiveOnly' : '');
    const fileName = isRange
      ? `Team_Attendance_Report_${teamStartDate}_to_${teamEndDate}${filterSuffix}${searchSuffix}.xlsx`
      : `Team_Attendance_Report_${teamStartDate}${filterSuffix}${searchSuffix}.xlsx`;

    await downloadExcelRows({
      filename: fileName,
      sheetName: 'Team Attendance',
      headers,
      rows
    });
  };

  // 1-Click Export Monthly Matrix: Opens User Prompt Modal to ask if Leaves should be adjusted
  const handleExportMonthlyMatrixCSV = () => {
    if (!canExportDataPower) return;
    const rowsToExport = filteredMatrixRows || [];
    if (rowsToExport.length === 0) return;
    setMonthlyMatrixExportFormat('csv');
    setShowLeaveAdjustPromptModal(true);
  };

  // 1-Click Export Monthly Matrix Excel: Opens User Prompt Modal to ask if Leaves should be adjusted
  const handleExportMonthlyMatrixExcel = () => {
    if (!canExportDataPower) return;
    const rowsToExport = filteredMatrixRows || [];
    if (rowsToExport.length === 0) return;
    setMonthlyMatrixExportFormat('xlsx');
    setShowLeaveAdjustPromptModal(true);
  };

  // Actual CSV Generator executing user's choice: withLeavesAdjusted (true/false)
  const executeExportMonthlyMatrixCSV = (withLeavesAdjusted) => {
    if (!canExportDataPower) return;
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

  // Actual Excel Generator executing user's choice: withLeavesAdjusted (true/false)
  const executeExportMonthlyMatrixExcel = async (withLeavesAdjusted) => {
    if (!canExportDataPower) return;
    const rowsToExport = filteredMatrixRows || [];
    if (rowsToExport.length === 0) return;

    const datesHeaders = (monthlyMatrixData?.monthDates || []).map(d => `${d.dayNumber} (${d.dayNameShort})`);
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
      const dayCodes = (r.days || []).map(d => d.code === 'R' ? 'PR' : d.code);
      const approvedLeavesCount = r.summary?.totalApprovedLeaves || 0;

      let payableDays = r.summary?.totalPayableDays || 0;
      if (!withLeavesAdjusted && r.summary?.leavesAdjusted) {
        payableDays = Math.max(0, payableDays - (r.summary?.totalLeavePayableDays || 0));
      } else if (withLeavesAdjusted && !r.summary?.leavesAdjusted) {
        payableDays += (r.summary?.totalLeavePayableDays || approvedLeavesCount);
      }

      return [
        r.emp_id || '',
        r.emp_name || '',
        r.email || '',
        r.department || '',
        withLeavesAdjusted ? 'YES (Paid Leaves Included)' : 'NO (Raw Attendance Only)',
        ...dayCodes,
        r.summary?.totalPresent || 0,
        r.summary?.totalAbsent || 0,
        r.summary?.totalHalfDays || 0,
        r.summary?.totalShortLeaves || 0,
        r.summary?.totalHolidays || 0,
        r.summary?.totalSundays || 0,
        approvedLeavesCount,
        payableDays,
        r.summary?.totalHoursFormatted || '0h'
      ];
    });

    const searchSuffix = teamSearchQuery ? `_${teamSearchQuery.replace(/[^a-zA-Z0-9]/g, '_')}` : '';
    const filterSuffix = attendanceFilterMode === 'ACTIVE_PUNCH_ONLY' ? '_PunchedOnly' : (attendanceFilterMode === 'NO_PUNCH_ONLY' ? '_InactiveOnly' : '');
    const monthName = new Date(matrixYear, matrixMonth - 1, 1).toLocaleString('en-US', { month: 'long' });
    const periodSuffix = (monthlyMatrixData?.startDay && monthlyMatrixData?.endDay && (monthlyMatrixData.startDay !== 1 || monthlyMatrixData.endDay !== monthlyMatrixData.daysInMonth))
      ? `_Day${monthlyMatrixData.startDay}to${monthlyMatrixData.endDay}`
      : '';
    const adjustTag = withLeavesAdjusted ? '_LeaveAdjusted' : '_RawAttendance';

    await downloadExcelRows({
      filename: `Monthly_Attendance_Matrix_${monthName}_${matrixYear}${periodSuffix}${adjustTag}${filterSuffix}${searchSuffix}.xlsx`,
      sheetName: 'Monthly Matrix',
      headers,
      rows
    });
  };

  // Helper formatting for status badges
  const renderFenceChecks = (record, type) => (record?.geofence_checks || []).filter(check => !type || check.type === type).map((check, i) => (
    <div key={check.time + i} className="mt-1 whitespace-normal break-words text-[11px] font-medium leading-snug text-muted">
      {[check.type, check.mode, check.status, check.branch_code, check.name,
        check.distance != null && Math.round(check.distance) + ' m / ' + check.radius + ' m',
        check.accuracy != null && '±' + Math.round(check.accuracy) + ' m',
        check.reason?.category, check.reason?.note, check.offline && 'Offline'].filter(Boolean).join(' · ')}
    </div>
  ));

  const renderCompactPunchCell = (timeIso, rawLocation, checks, type, fallbackText) => {
    const typeChecks = (checks || []).filter(check => check && check.type === type);
    const latestCheck = typeChecks.length > 0 ? typeChecks[typeChecks.length - 1] : null;
    const locStr = String(rawLocation || '').trim();
    const coordMatch = locStr.match(/(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})/);
    const lat = Number.isFinite(latestCheck?.latitude) ? latestCheck.latitude : (coordMatch ? Number(coordMatch[1]) : null);
    const lng = Number.isFinite(latestCheck?.longitude) ? latestCheck.longitude : (coordMatch ? Number(coordMatch[2]) : null);
    const hasCoords = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
    const mapsHref = hasCoords ? `https://www.google.com/maps?q=${encodeURIComponent(`${lat},${lng}`)}` : null;

    const timeText = timeIso ? formatTimeIST(timeIso) : fallbackText;
    const tooltipParts = [
      timeIso ? formatTimeIST(timeIso) : '',
      ...(latestCheck
        ? [
            latestCheck.type,
            latestCheck.mode,
            latestCheck.status,
            latestCheck.branch_code,
            latestCheck.name,
            latestCheck.distance != null ? `${Math.round(latestCheck.distance)} m / ${latestCheck.radius} m` : '',
            latestCheck.accuracy != null ? `±${Math.round(latestCheck.accuracy)} m` : '',
            latestCheck.reason?.category,
            latestCheck.reason?.note,
            latestCheck.offline ? 'Offline' : ''
          ]
        : []),
      locStr
    ].filter(Boolean);
    const fullTitle = tooltipParts.join(' · ') || fallbackText;

    let badgeLabel = '';
    let badgeTone = 'text-muted bg-view-raised border-line';
    if (latestCheck) {
      const distLabel = latestCheck.distance != null ? `${Math.round(latestCheck.distance)}m` : '';
      if (latestCheck.status === 'INSIDE') {
        badgeLabel = distLabel ? `✓${distLabel}` : '✓';
        badgeTone = 'text-emerald-700 dark:text-emerald-300 bg-emerald-500/12 border-emerald-500/30';
      } else if (latestCheck.status === 'OUTSIDE') {
        badgeLabel = distLabel ? `⚠${distLabel}` : '⚠';
        badgeTone = 'text-amber-700 dark:text-amber-300 bg-amber-500/12 border-amber-500/30';
      } else if (latestCheck.status === 'FIELD') {
        badgeLabel = 'F';
        badgeTone = 'text-sky-700 dark:text-sky-300 bg-sky-500/12 border-sky-500/30';
      } else if (latestCheck.status === 'GPS') {
        badgeLabel = 'GPS';
        badgeTone = 'text-sky-700 dark:text-sky-300 bg-sky-500/12 border-sky-500/30';
      } else if (latestCheck.status === 'NO_GPS' || latestCheck.status === 'GPS_UNAVAILABLE') {
        badgeLabel = 'NoGPS';
      }
    } else if (timeIso && hasCoords) {
      badgeLabel = 'GPS';
      badgeTone = 'text-sky-700 dark:text-sky-300 bg-sky-500/12 border-sky-500/30';
    }

    const chipClass = `inline-flex items-center px-1.5 py-0.5 rounded-full border border-solid text-[10px] font-bold leading-none whitespace-nowrap shrink-0 ${badgeTone}`;

    return (
      <div className="inline-flex items-center gap-1 whitespace-nowrap min-w-0 max-w-full" title={fullTitle}>
        <span className="whitespace-nowrap">{timeText}</span>
        {badgeLabel && (
          mapsHref ? (
            <a
              href={mapsHref}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              title={`${fullTitle} (Open in Google Maps)`}
              className={`${chipClass} no-underline hover:underline`}
            >
              {badgeLabel}
            </a>
          ) : (
            <span className={chipClass}>{badgeLabel}</span>
          )
        )}
      </div>
    );
  };

  const renderStatusBadge = (status, isRegularized = false, remarks = '') => {
    const rem = (remarks || '').toLowerCase();
    const base = 'inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold border border-solid whitespace-nowrap';
    if (status === 'LWP' || rem.includes('[lwp]') || rem.includes('leave without pay') || /\blwp\b/.test(rem)) {
      return (
        <span className={`${base} bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30`}>
          <AlertCircle size={12} /> LWP (Leave Without Pay)
        </span>
      );
    }
    if (status === 'CPL' || rem.includes('[cpl]') || rem.includes('compensatory') || rem.includes('comp off') || /\bcpl\b/.test(rem)) {
      return (
        <span className={`${base} bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/30`}>
          <Award size={12} /> CPL (Comp Off)
        </span>
      );
    }
    if (status === 'WEEK_OFF' || status === 'WO' || rem.includes('[week_off]') || rem.includes('paid week off') || rem.includes('week off')) {
      return (
        <span className={`${base} bg-purple-500/15 text-purple-800 dark:text-purple-300 border-purple-500/30`}>
          <Calendar size={12} /> Week Off
        </span>
      );
    }
    if (status === 'REGULARIZED' || (isRegularized && status !== 'ABSENT' && status !== 'PRESENT' && status !== 'HALF_DAY')) {
      return (
        <span className={`${base} bg-indigo-500/15 text-indigo-800 dark:text-indigo-300 border-indigo-500/30`}>
          <ShieldCheck size={12} /> Regularized
        </span>
      );
    }
    if (status === 'MISSED_PUNCH' || rem.includes('missed punch')) {
      return (
        <span className={`${base} bg-red-500/15 text-red-800 dark:text-red-300 border-red-500/30`}>
          <AlertCircle size={12} /> Missed Punch
        </span>
      );
    }
    if (status === 'PRESENT') {
      return (
        <span className={`${base} bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/30`}>
          <CheckCircle2 size={12} /> Present
        </span>
      );
    }
    if (status === 'LATE') {
      return (
        <span className={`${base} bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30`}>
          <Clock size={12} /> Late In
        </span>
      );
    }
    if (status === 'HALF_DAY') {
      return (
        <span className={`${base} bg-orange-500/15 text-orange-800 dark:text-orange-300 border-orange-500/30`}>
          <AlertTriangle size={12} /> Half Day
        </span>
      );
    }
    if (status === 'ABSENT') {
      return (
        <span className={`${base} bg-red-500/15 text-red-800 dark:text-red-300 border-red-500/30`}>
          <XCircle size={12} /> Absent
        </span>
      );
    }
    return (
      <span className={`${base} bg-view-raised text-view-muted border-view-border`}>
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

    const slBase = 'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border border-solid whitespace-nowrap';
    if (isGrace) {
      return (
        <span className={`${slBase} bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/25`}>
          <Sparkles size={11} /> On Time (5m Grace)
        </span>
      );
    }
    if (!type || type === 'NONE') return null;
    if (type === '20_MIN_IN') {
      return (
        <span className={`${slBase} bg-sky-500/15 text-sky-800 dark:text-sky-300 border-sky-500/25`}>
          <Sparkles size={11} /> 20m SL (Morning)
        </span>
      );
    }
    if (type === '20_MIN_OUT') {
      return (
        <span className={`${slBase} bg-sky-500/15 text-sky-800 dark:text-sky-300 border-sky-500/25`}>
          <Sparkles size={11} /> 20m SL (Evening)
        </span>
      );
    }
    if (type === '2_HR_IN') {
      return (
        <span className={`${slBase} bg-violet-500/15 text-violet-800 dark:text-violet-300 border-violet-500/25`}>
          <Calendar size={11} /> 2h SL (Morning)
        </span>
      );
    }
    if (type === '2_HR_OUT') {
      return (
        <span className={`${slBase} bg-violet-500/15 text-violet-800 dark:text-violet-300 border-violet-500/25`}>
          <Calendar size={11} /> 2h SL (Evening)
        </span>
      );
    }
    return null;
  };

  const displayedPolicies = !isMasterAdmin && activeTab === 'leave_policy'
    ? allTenantLeavePolicies.filter(pol => (
        pol.company_name === (resolvedWorkspaceCompany || selectedLeaveCompany) ||
        (tenantId && pol.tenant_id === tenantId)
      ))
    : allTenantLeavePolicies;

  return (
    <div data-spc-module-theme className={attendanceStyles.workspace}>

      {/* ===================== Dedicated Live Tracking Mandatory Modal ===================== */}
      {showLiveTrackingPermissionModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[99999] flex items-center justify-center bg-slate-950/90 backdrop-blur-md p-4 font-sans"
        >
          <div className="bg-surface border border-line rounded-2xl shadow-2xl p-6 sm:p-7 w-full max-w-[430px] text-center">
            <div className="w-16 h-16 rounded-full bg-amber-500/15 text-amber-500 flex items-center justify-center mx-auto mb-4">
              <ShieldAlert size={34} />
            </div>

            <h2 className="text-lg font-extrabold text-ink m-0 mb-2">
              Live Tracking (Field Force)
            </h2>

            <div className="bg-red-500/10 border border-red-500/30 rounded-xl px-3.5 py-3 mb-4">
              <p className="m-0 mb-1.5 text-sm font-bold text-red-600 dark:text-red-400 leading-snug">
                Official duty ke liye &quot;Allow all the time&quot; permission anivarya hai.
              </p>
              <p className="m-0 text-xs font-semibold text-red-600/90 dark:text-red-300 leading-snug">
                Aapke account par Live Tracking policy active hai. Punch In/Out aur field tracking ke liye phone settings me jakar Location ko &quot;Allow all the time&quot; (Hamesha allow) karna zaroori hai.
              </p>
            </div>

            <div className="text-left bg-canvas border border-line rounded-xl px-3.5 py-3 mb-5 text-[13px] text-muted leading-relaxed">
              <p className="m-0 mb-1.5 font-bold text-ink">
                Settings allow karne ke 3 asaan steps:
              </p>
              <ol className="m-0 pl-4 space-y-1">
                <li>Neeche <strong className="text-ink">&quot;Open App Settings&quot;</strong> button dabayein</li>
                <li>Settings me <strong className="text-ink">Permissions ➔ Location</strong> kholein</li>
                <li><strong className="text-ink">&quot;Allow all the time&quot;</strong> select karein aur wapas app me aayein</li>
              </ol>
            </div>

            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={handleOpenLocationSettings}
                className="w-full py-3 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-bold shadow-md flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <Settings size={17} /> <span>Open App Settings (Settings Kholein)</span>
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
                className="w-full py-2.5 px-4 rounded-xl bg-canvas border border-line text-ink hover:border-accent/50 text-[13px] font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <RefreshCw size={14} /> <span>Maine &quot;Allow all the time&quot; kar diya — Recheck &amp; Punch</span>
              </button>

              <button
                type="button"
                onClick={() => setShowLiveTrackingPermissionModal(false)}
                className="bg-transparent text-muted hover:text-ink text-xs cursor-pointer mt-1 underline"
              >
                Close (Punch blocked until permission granted)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================== Punch Confirm Modal ===================== */}
      {punchConfirm && (
        <div className="crm-saas-modal-backdrop fixed inset-0 z-[9999] flex items-center justify-center p-4">
          <div className="crm-saas-modal w-full max-w-[390px] rounded-2xl p-7 text-center animate-[fadeInScale_0.18s_ease]">
            {/* Icon */}
            <div
              className={`w-16 h-16 rounded-full mx-auto mb-5 flex items-center justify-center text-white shadow-lg ${
                punchConfirm === 'IN'
                  ? 'bg-gradient-to-br from-emerald-600 to-emerald-700 shadow-emerald-600/35'
                  : 'bg-gradient-to-br from-red-600 to-red-700 shadow-red-600/35'
              }`}
            >
              {punchConfirm === 'IN'
                ? <CheckCircle2 size={30} />
                : <XCircle size={30} />
              }
            </div>

            {/* Title */}
            <h2 className="text-xl font-bold m-0 mb-1.5 text-ink">
              {punchConfirm === 'IN' 
                ? (allowMultiPunch && todayRecord?.out_time ? `Confirm Resume Duty (Start P${todayPunchSessions.length + 1})` : (allowMultiPunch ? 'Confirm Punch In (P1)' : 'Confirm Punch In')) 
                : (allowMultiPunch ? `Confirm Punch Out (End P${todayPunchSessions.length || 1})` : 'Confirm Punch Out')}
            </h2>

            {/* Time display */}
            <p className={`text-[1.75rem] font-extrabold tabular-nums m-0 my-1 ${punchConfirm === 'IN' ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
              {formatTimeIST(new Date(), { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true })}
            </p>
            <p className="text-xs text-muted m-0 mb-5">
              {formatDateIST(new Date(), { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })}
            </p>

            {/* Confirmation message */}
            <div
              className={`rounded-xl px-3.5 py-2.5 mb-5 text-[13px] text-left border border-solid ${
                punchConfirm === 'IN'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-300'
                  : 'bg-red-500/10 border-red-500/30 text-red-800 dark:text-red-300'
              }`}
            >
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
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setPunchConfirm(null)}
                className="crm-saas-btn-secondary flex-1 py-2.5 px-3 rounded-xl text-sm font-semibold border border-solid border-line cursor-pointer"
              >
                ✕ Cancel
              </button>
              <button
                type="button"
                onClick={punchConfirm === 'IN' ? handleConfirmedPunchIn : handleConfirmedPunchOut}
                className={`flex-1 py-2.5 px-3 rounded-xl border-0 text-white text-sm font-bold cursor-pointer shadow-md transition-all ${
                  punchConfirm === 'IN'
                    ? 'bg-gradient-to-br from-emerald-600 to-emerald-700 hover:brightness-110 shadow-emerald-600/30'
                    : 'bg-gradient-to-br from-red-600 to-red-700 hover:brightness-110 shadow-red-600/30'
                }`}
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

      {/* Unified Slim Bar 1 (Desktop) + Compact Mobile Header & 9-Tab Strip */}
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
          } else if (activeTab === 'geofencing') {
            setFenceRefresh(n => n + 1);
          } else if (activeTab === 'shift_rules') {
            void fetchTenantShiftPolicy(selectedShiftPolicyCompany, selectedShiftPolicyBranch, true);
          } else if (activeTab === 'leave_policy') {
            void fetchAllTenantLeavePolicies();
            void fetchLeavePolicyForCompany(selectedLeaveCompany, selectedLeaveBranch);
          }
        };

        const syncStatusButton = (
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
            className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border border-solid cursor-pointer transition-colors whitespace-nowrap ${
              attSyncStatus === 'syncing'
                ? 'bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/25'
                : attSyncStatus === 'offline'
                  ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30'
                  : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
            }`}
          >
            {attSyncStatus === 'syncing' ? (
              <>
                <RefreshCw size={11} className="animate-spin" />
                <span>Syncing…</span>
              </>
            ) : attSyncStatus === 'offline' ? (
              <>
                <Database size={11} />
                <span>Offline</span>
              </>
            ) : (
              <>
                <Database size={11} />
                <span>Local DB</span>
              </>
            )}
          </button>
        );

        const primaryCta = (
          <>
            {activeTab === 'my_leaves' && visibleTabs.some(t => t.id === 'my_leaves') && (
              <button
                type="button"
                onClick={() => setShowApplyLeaveModal(true)}
                className="crm-saas-btn-primary inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border-0 text-white text-xs font-semibold cursor-pointer shadow-xs whitespace-nowrap"
              >
                <Calendar size={13} /> Apply Leave
              </button>
            )}
            {activeTab === 'regularization' && visibleTabs.some(t => t.id === 'regularization') && (
              <button
                type="button"
                onClick={() => handleOpenRegularizeForDate(getTodayDateString())}
                className="crm-saas-btn-primary inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border-0 text-white text-xs font-semibold cursor-pointer shadow-xs whitespace-nowrap"
              >
                <Send size={13} /> Missing Punch
              </button>
            )}
            {activeTab === 'hod_approvals' && hodApprovalSubTab === 'leaves' && visibleTabs.some(t => t.id === 'hod_approvals') && (
              <button
                type="button"
                onClick={() => setCplGrantModal({ show: true, email: '', empName: '', days: 1.0, reason: '', workDate: getTodayDateString(), validityDays: 60 })}
                className="crm-saas-btn-primary inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border-0 text-white text-xs font-semibold cursor-pointer shadow-xs whitespace-nowrap"
              >
                <Award size={13} /> Grant CPL
              </button>
            )}
            {activeTab === 'shift_rules' && (isAdmin || isMasterAdmin) && visibleTabs.some(t => t.id === 'shift_rules') && (
              <button
                type="button"
                onClick={handleOpenShiftConfig}
                className="crm-saas-btn-primary inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border-0 text-white text-xs font-semibold cursor-pointer shadow-xs whitespace-nowrap"
                title="Configure Shift Timings & Quotas"
              >
                <Settings size={13} /> Configure Shifts
              </button>
            )}
            {activeTab === 'leave_policy' && (isAdmin || isMasterAdmin) && visibleTabs.some(t => t.id === 'leave_policy') && (
              <button
                type="button"
                disabled={savingLeavePolicy}
                onClick={handleSaveLeavePolicy}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border-0 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 shadow-xs transition-colors whitespace-nowrap"
                title="Save Company Leave Policy"
              >
                <ShieldCheck size={13} /> {savingLeavePolicy ? 'Saving...' : 'Save Policy'}
              </button>
            )}
            {activeTab === 'geofencing' && (isAdmin || isMasterAdmin) && visibleTabs.some(t => t.id === 'geofencing') && (
              <button
                type="button"
                disabled={!fenceReady || savingGeofence}
                onClick={handleSaveGeofencePolicy}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border-0 bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 shadow-xs transition-colors whitespace-nowrap"
                title="Save Geofence Policy"
              >
                <ShieldCheck size={13} /> {savingGeofence ? 'Saving...' : 'Save Geofence'}
              </button>
            )}
          </>
        );

        const renderRightControls = () => (
          <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
            {syncStatusButton}
            <button
              type="button"
              onClick={handleTopRefresh}
              disabled={isRefreshing}
              title="Refresh active attendance tab with live server data"
              className="crm-saas-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-solid border-line text-xs font-semibold shadow-xs cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap"
            >
              <RefreshCw size={13} className={isRefreshing ? 'animate-spin' : ''} /> Refresh
            </button>
            {layoutConfig && (
              <TableViewToggle view={layoutConfig.view} onChange={layoutConfig.onChange} style={{ marginLeft: 0 }} />
            )}
            {primaryCta}
          </div>
        );

        const hasInlineControlsBar =
          (activeTab === 'monthly_logs' && visibleTabs.some(t => t.id === 'monthly_logs')) ||
          (activeTab === 'hod_approvals' && visibleTabs.some(t => t.id === 'hod_approvals')) ||
          (activeTab === 'team_report' && visibleTabs.some(t => t.id === 'team_report')) ||
          (activeTab === 'shift_rules' && visibleTabs.some(t => t.id === 'shift_rules')) ||
          (activeTab === 'leave_policy' && visibleTabs.some(t => t.id === 'leave_policy')) ||
          (activeTab === 'geofencing' && visibleTabs.some(t => t.id === 'geofencing'));

        return (
          <>
            <MobileAttendanceHeader activeTab={activeTab} status={attSyncStatus} lastSync={attLastSyncedAt}
              refreshing={isRefreshing} onRefresh={handleTopRefresh} onSync={runAttendanceDeltaSync} action={primaryCta}>
                {visibleTabs.some(t => t.id === 'my_attendance') && (
                  <button
                    type="button"
                    onClick={() => handleTabSelect('my_attendance')} aria-pressed={activeTab === 'my_attendance'}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border-0 cursor-pointer text-xs whitespace-nowrap transition-all ${
                      activeTab === 'my_attendance' ? 'font-semibold bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] shadow-xs' : 'font-medium bg-transparent text-muted'
                    }`}
                  >
                    <Clock size={13} /> Punch
                  </button>
                )}

                {visibleTabs.some(t => t.id === 'monthly_logs') && (
                  <button
                    type="button"
                    aria-pressed={activeTab === 'monthly_logs'}
                    onClick={() => {
                      handleTabSelect('monthly_logs');
                      fetchHistory();
                    }}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border-0 cursor-pointer text-xs whitespace-nowrap transition-all ${
                      activeTab === 'monthly_logs' ? 'font-semibold bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] shadow-xs' : 'font-medium bg-transparent text-muted'
                    }`}
                  >
                    <Calendar size={13} /> Monthly
                  </button>
                )}

                {visibleTabs.some(t => t.id === 'regularization') && (
                  <button
                    type="button"
                    onClick={() => handleTabSelect('regularization')} aria-pressed={activeTab === 'regularization'}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border-0 cursor-pointer text-xs whitespace-nowrap transition-all ${
                      activeTab === 'regularization' ? 'font-semibold bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] shadow-xs' : 'font-medium bg-transparent text-muted'
                    }`}
                  >
                    <FileText size={13} /> Missing Punch
                    {myRequests.length > 0 && (
                      <span className={`text-[10.5px] px-1.5 py-0.5 rounded-full tabular-nums leading-none ${
                        activeTab === 'regularization' ? 'bg-white/25 text-white' : 'bg-line text-muted'
                      }`}>
                        {myRequests.length}
                      </span>
                    )}
                  </button>
                )}

                {visibleTabs.some(t => t.id === 'my_leaves') && (
                  <button
                    type="button"
                    aria-pressed={activeTab === 'my_leaves'}
                    onClick={() => {
                      handleTabSelect('my_leaves');
                      fetchMyLeaves();
                      fetchLeaveBalance();
                    }}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border-0 cursor-pointer text-xs whitespace-nowrap transition-all ${
                      activeTab === 'my_leaves' ? 'font-semibold bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] shadow-xs' : 'font-medium bg-transparent text-muted'
                    }`}
                  >
                    <Calendar size={13} /> My Leaves
                    {myLeaves.filter(l => l.status === 'PENDING').length > 0 && (
                      <span className={`text-[10.5px] px-1.5 py-0.5 rounded-full font-bold tabular-nums leading-none ${
                        activeTab === 'my_leaves' ? 'bg-white/25 text-white' : 'bg-amber-500/20 text-amber-800 dark:text-amber-300'
                      }`}>
                        {myLeaves.filter(l => l.status === 'PENDING').length}
                      </span>
                    )}
                  </button>
                )}

                {visibleTabs.some(t => t.id === 'hod_approvals') && (
                  <button
                    type="button"
                    onClick={() => handleTabSelect('hod_approvals')} aria-pressed={activeTab === 'hod_approvals'}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border-0 cursor-pointer text-xs whitespace-nowrap transition-all ${
                      activeTab === 'hod_approvals' ? 'font-semibold bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] shadow-xs' : 'font-medium bg-transparent text-muted'
                    }`}
                  >
                    <ShieldCheck size={13} /> Approvals
                    {hodPendingCount > 0 && (
                      <span className="text-[10.5px] px-1.5 py-0.5 rounded-full bg-red-500 text-white font-bold tabular-nums leading-none">
                        {hodPendingCount}
                      </span>
                    )}
                  </button>
                )}

                {visibleTabs.some(t => t.id === 'team_report') && (
                  <button
                    type="button"
                    onClick={() => handleTabSelect('team_report')} aria-pressed={activeTab === 'team_report'}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border-0 cursor-pointer text-xs whitespace-nowrap transition-all ${
                      activeTab === 'team_report' ? 'font-semibold bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] shadow-xs' : 'font-medium bg-transparent text-muted'
                    }`}
                  >
                    <Users size={13} /> Team Report
                  </button>
                )}

                {visibleTabs.some(t => t.id === 'shift_rules') && (
                  <button
                    type="button"
                    onClick={() => handleTabSelect('shift_rules')} aria-pressed={activeTab === 'shift_rules'}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border-0 cursor-pointer text-xs whitespace-nowrap transition-all ${
                      activeTab === 'shift_rules' ? 'font-semibold bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] shadow-xs' : 'font-medium bg-transparent text-muted'
                    }`}
                  >
                    <BookOpen size={13} /> Shift Rules
                  </button>
                )}

                {visibleTabs.some(t => t.id === 'leave_policy') && (
                  <button
                    type="button"
                    onClick={() => handleTabSelect('leave_policy')} aria-pressed={activeTab === 'leave_policy'}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border-0 cursor-pointer text-xs whitespace-nowrap transition-all ${
                      activeTab === 'leave_policy' ? 'font-semibold bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] shadow-xs' : 'font-medium bg-transparent text-muted'
                    }`}
                  >
                    <Award size={13} /> Leave Policy
                  </button>
                )}

                {visibleTabs.some(t => t.id === 'geofencing') && (
                  <button
                    type="button"
                    onClick={() => handleTabSelect('geofencing')} aria-pressed={activeTab === 'geofencing'}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border-0 cursor-pointer text-xs whitespace-nowrap transition-all ${
                      activeTab === 'geofencing' ? 'font-semibold bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] shadow-xs' : 'font-medium bg-transparent text-muted'
                    }`}
                  >
                    <MapPin size={13} /> Geofencing
                  </button>
                )}
            </MobileAttendanceHeader>

            {/* Unified Slim Bar 1 (Complaint Management 2-bar blueprint) */}
            <div className={`${hasInlineControlsBar ? 'flex' : 'hidden md:flex'} crm-saas-card px-2.5 py-1.5 flex-wrap items-center justify-between gap-2`}>
              <div data-panel-toolbar="" className="flex items-center gap-2 flex-wrap min-w-0 flex-1">
                {/* Team Report: 4 sub-report switcher pills */}
                {activeTab === 'team_report' && visibleTabs.some(t => t.id === 'team_report') && (
                  <div className={`${attendanceStyles.reportTabs} flex md:inline-flex w-full md:w-auto flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar md:flex-wrap max-md:flex-nowrap! max-md:overflow-x-auto! max-md:whitespace-nowrap! bg-canvas p-0.5 rounded-lg border border-solid border-line gap-0.5`}>
                    <button
                      type="button"
                      aria-pressed={teamReportView === 'DAILY'}
                      onClick={() => syncTeamReportViewURL('DAILY')}
                      className={`flex items-center gap-1 px-2.5 py-1 rounded-md border-0 font-semibold text-xs cursor-pointer transition-all whitespace-nowrap ${
                        teamReportView === 'DAILY' ? 'bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] shadow-xs' : 'bg-transparent text-muted hover:text-ink'
                      }`}
                    >
                      <Clock size={13} /> Daily Log
                    </button>
                    <button
                      type="button"
                      aria-pressed={teamReportView === 'MONTHLY_MATRIX'}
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
                      className={`flex items-center gap-1 px-2.5 py-1 rounded-md border-0 font-semibold text-xs cursor-pointer transition-all whitespace-nowrap ${
                        teamReportView === 'MONTHLY_MATRIX' ? 'bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] shadow-xs' : 'bg-transparent text-muted hover:text-ink'
                      }`}
                    >
                      <Calendar size={13} /> Monthly Matrix
                    </button>
                    <button
                      type="button"
                      aria-pressed={teamReportView === 'MONTHLY_TIMESHEET'}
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
                      className={`flex items-center gap-1 px-2.5 py-1 rounded-md border-0 font-semibold text-xs cursor-pointer transition-all whitespace-nowrap ${
                        teamReportView === 'MONTHLY_TIMESHEET' ? 'bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] shadow-xs' : 'bg-transparent text-muted hover:text-ink'
                      }`}
                    >
                      <Clock size={13} /> Timesheet
                    </button>
                    <button
                      type="button"
                      aria-pressed={teamReportView === 'LEAVE_LEDGER'}
                      onClick={() => {
                        syncTeamReportViewURL('LEAVE_LEDGER');
                        fetchTeamLeaveReport();
                      }}
                      className={`flex items-center gap-1 px-2.5 py-1 rounded-md border-0 font-semibold text-xs cursor-pointer transition-all whitespace-nowrap ${
                        teamReportView === 'LEAVE_LEDGER' ? 'bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] shadow-xs' : 'bg-transparent text-muted hover:text-ink'
                      }`}
                    >
                      <Award size={13} /> Leave Ledger
                    </button>
                  </div>
                )}

                {/* Monthly Logs: inline summary pills + Month/Year selects */}
                {activeTab === 'monthly_logs' && visibleTabs.some(t => t.id === 'monthly_logs') && (
                  <div className="flex items-center justify-between md:justify-start flex-wrap gap-1.5 w-full md:w-auto">
                    <div className="flex items-center gap-1 flex-wrap text-[11px] tabular-nums">
                      <span className="px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-semibold whitespace-nowrap">Present: {historySummary.totalPresent || 0}</span>
                      <span className="px-2 py-0.5 rounded-md bg-red-500/10 text-red-700 dark:text-red-300 font-semibold whitespace-nowrap">Absent: {historySummary.totalAbsent || 0}</span>
                      <span className="px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-800 dark:text-amber-300 font-semibold whitespace-nowrap">Late: {historySummary.totalLate || 0}</span>
                      <span className="px-2 py-0.5 rounded-md bg-accent/10 text-accent font-semibold whitespace-nowrap">Hours: {historySummary.totalHoursFormatted || '0h'}</span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <select
                        className="crm-saas-input px-2 py-1 rounded-lg border border-solid border-line bg-canvas text-ink text-xs font-semibold outline-none"
                        value={historyMonth}
                        onChange={(e) => setHistoryMonth(parseInt(e.target.value, 10))}
                      >
                        {Array.from({ length: 12 }, (_, i) => i + 1).map(m => (
                          <option key={m} value={m}>
                            {new Date(2000, m - 1, 1).toLocaleString('en-US', { month: 'long' })}
                          </option>
                        ))}
                      </select>
                      <select
                        className="crm-saas-input px-2 py-1 rounded-lg border border-solid border-line bg-canvas text-ink text-xs font-semibold outline-none"
                        value={historyYear}
                        onChange={(e) => setHistoryYear(parseInt(e.target.value, 10))}
                      >
                        {[historyYear - 1, historyYear, historyYear + 1].map(y => (
                          <option key={y} value={y}>{y}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                {/* HOD Approvals: compact search + sub-switcher + status pills */}
                {activeTab === 'hod_approvals' && visibleTabs.some(t => t.id === 'hod_approvals') && (
                  <div className="flex flex-wrap items-center gap-1.5 w-full md:w-auto">
                    <div className="relative flex items-center flex-1 md:flex-none min-w-[160px] md:w-48 lg:w-56">
                      <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                      <input
                        className="crm-saas-input w-full py-1 pr-2.5 pl-7 rounded-lg border border-solid border-line bg-canvas text-ink text-xs outline-none"
                        type="text"
                        placeholder={hodApprovalSubTab === 'regularization' ? 'Search employee, date, reason...' : 'Search employee, leave type, reason...'}
                        value={hodApprovalSubTab === 'regularization' ? hodSearchQuery : hodLeaveSearch}
                        onChange={(e) => hodApprovalSubTab === 'regularization' ? setHodSearchQuery(e.target.value) : setHodLeaveSearch(e.target.value)}
                      />
                    </div>
                    <div className={`${attendanceStyles.reportTabs} inline-flex flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar md:flex-wrap max-md:flex-nowrap! max-md:overflow-x-auto! max-md:whitespace-nowrap! max-w-full items-center gap-0.5 bg-canvas p-0.5 rounded-lg border border-solid border-line`}>
                      <button
                        type="button"
                        aria-pressed={hodApprovalSubTab === 'regularization'}
                        onClick={() => setHodApprovalSubTab('regularization')}
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border-0 font-semibold text-xs cursor-pointer whitespace-nowrap transition-all ${
                          hodApprovalSubTab === 'regularization' ? 'bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] shadow-xs' : 'bg-transparent text-muted hover:text-ink'
                        }`}
                      >
                        <Clock size={12} />
                        <span>Punch Reg</span>
                        <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums leading-none ${
                          hodApprovalSubTab === 'regularization' ? 'bg-white/25 text-white' : 'bg-line text-muted'
                        }`}>
                          {hodCounts.pending}
                        </span>
                      </button>
                      <button
                        type="button"
                        aria-pressed={hodApprovalSubTab === 'leaves'}
                        onClick={() => setHodApprovalSubTab('leaves')}
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border-0 font-semibold text-xs cursor-pointer whitespace-nowrap transition-all ${
                          hodApprovalSubTab === 'leaves' ? 'bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] shadow-xs' : 'bg-transparent text-muted hover:text-ink'
                        }`}
                      >
                        <Calendar size={12} />
                        <span>Leaves</span>
                        <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums leading-none ${
                          hodApprovalSubTab === 'leaves' ? 'bg-white/25 text-white' : 'bg-line text-muted'
                        }`}>
                          {hodLeaveCounts.pending}
                        </span>
                      </button>
                    </div>
                    {hodApprovalSubTab === 'regularization' ? (
                      <div className="flex items-center bg-canvas p-0.5 rounded-lg border border-solid border-line gap-0.5 flex-wrap">
                        <button type="button" onClick={() => { setHodStatusFilter('PENDING'); setSelectedHodRequests(new Set()); }} className={`px-2 py-1 rounded-md border-0 font-semibold text-[11px] cursor-pointer transition-all tabular-nums whitespace-nowrap ${hodStatusFilter === 'PENDING' ? 'bg-amber-500/20 text-amber-800 dark:text-amber-300' : 'bg-transparent text-muted hover:text-ink'}`}>Pending ({hodCounts.pending})</button>
                        <button type="button" onClick={() => { setHodStatusFilter('APPROVED'); setSelectedHodRequests(new Set()); }} className={`px-2 py-1 rounded-md border-0 font-semibold text-[11px] cursor-pointer transition-all tabular-nums whitespace-nowrap ${hodStatusFilter === 'APPROVED' ? 'bg-emerald-500/20 text-emerald-800 dark:text-emerald-300' : 'bg-transparent text-muted hover:text-ink'}`}>Approved ({hodCounts.approved})</button>
                        <button type="button" onClick={() => { setHodStatusFilter('REJECTED'); setSelectedHodRequests(new Set()); }} className={`px-2 py-1 rounded-md border-0 font-semibold text-[11px] cursor-pointer transition-all tabular-nums whitespace-nowrap ${hodStatusFilter === 'REJECTED' ? 'bg-red-500/20 text-red-800 dark:text-red-300' : 'bg-transparent text-muted hover:text-ink'}`}>Rejected ({hodCounts.rejected})</button>
                        <button type="button" onClick={() => { setHodStatusFilter('ALL'); setSelectedHodRequests(new Set()); }} className={`px-2 py-1 rounded-md border-0 font-semibold text-[11px] cursor-pointer transition-all tabular-nums whitespace-nowrap ${hodStatusFilter === 'ALL' ? 'bg-accent text-white' : 'bg-transparent text-muted hover:text-ink'}`}>All ({hodCounts.all})</button>
                      </div>
                    ) : (
                      <div className="flex items-center bg-canvas p-0.5 rounded-lg border border-solid border-line gap-0.5 flex-wrap">
                        <button type="button" onClick={() => setHodLeaveFilter('PENDING')} className={`px-2 py-1 rounded-md border-0 font-semibold text-[11px] cursor-pointer transition-all tabular-nums whitespace-nowrap ${hodLeaveFilter === 'PENDING' ? 'bg-amber-500/20 text-amber-800 dark:text-amber-300' : 'bg-transparent text-muted hover:text-ink'}`}>Pending ({hodLeaveCounts.pending})</button>
                        <button type="button" onClick={() => setHodLeaveFilter('APPROVED')} className={`px-2 py-1 rounded-md border-0 font-semibold text-[11px] cursor-pointer transition-all tabular-nums whitespace-nowrap ${hodLeaveFilter === 'APPROVED' ? 'bg-emerald-500/20 text-emerald-800 dark:text-emerald-300' : 'bg-transparent text-muted hover:text-ink'}`}>Approved ({hodLeaveCounts.approved})</button>
                        <button type="button" onClick={() => setHodLeaveFilter('REJECTED')} className={`px-2 py-1 rounded-md border-0 font-semibold text-[11px] cursor-pointer transition-all tabular-nums whitespace-nowrap ${hodLeaveFilter === 'REJECTED' ? 'bg-red-500/20 text-red-800 dark:text-red-300' : 'bg-transparent text-muted hover:text-ink'}`}>Rejected ({hodLeaveCounts.rejected})</button>
                        <button type="button" onClick={() => setHodLeaveFilter('ALL')} className={`px-2 py-1 rounded-md border-0 font-semibold text-[11px] cursor-pointer transition-all tabular-nums whitespace-nowrap ${hodLeaveFilter === 'ALL' ? 'bg-accent text-white' : 'bg-transparent text-muted hover:text-ink'}`}>All ({hodLeaveCounts.all})</button>
                      </div>
                    )}
                  </div>
                )}

                {/* Shift Rules: Company + Branch + Active Policy badge */}
                {activeTab === 'shift_rules' && visibleTabs.some(t => t.id === 'shift_rules') && (
                  <div className="flex items-center gap-2 flex-wrap">
                    {isMasterAdmin ? (
                      <div className="flex items-center gap-1.5">
                        <Building size={13} className="text-muted" />
                        {workspacePicker}
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg border border-solid border-line bg-canvas text-xs font-semibold text-ink whitespace-nowrap">
                        <Building size={13} className="text-accent" />
                        <span>{resolvedWorkspaceCompany || selectedShiftPolicyCompany} ({resolvedTenantCode})</span>
                      </div>
                    )}
                    <div className="flex items-center gap-1.5 min-w-[165px]">
                      <MapPin size={13} className="text-muted shrink-0" />
                      <UniversalBranchSelect
                        mode="filter"
                        valueField="name"
                        compact
                        value={selectedShiftPolicyBranch}
                        onChange={(val) => {
                          setSelectedShiftPolicyBranch(val);
                          setActiveShiftIndex(0);
                        }}
                        branches={scopedPolicyBranches}
                        allValue="All Branches"
                        allLabel="All Branches (Default)"
                        hideAllOption={!(effectiveBranchAccess?.isAllBranches || isAdmin || isMasterAdmin || scopedPolicyBranches.length > 1)}
                        title="SELECT BRANCH / PLANT"
                        portalZIndex={110050}
                      />
                    </div>
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-bold border border-solid border-emerald-500/30 whitespace-nowrap">
                      ✅ Active Policy {tenantShiftPolicy?.policy_version || 'v2.4'}
                    </span>
                  </div>
                )}

                {/* Leave Policy: Company + Branch + Active badge */}
                {activeTab === 'leave_policy' && visibleTabs.some(t => t.id === 'leave_policy') && (
                  <div className="flex items-center gap-2 flex-wrap">
                    {isMasterAdmin ? (
                      <div className="flex items-center gap-1.5">
                        <Building size={13} className="text-muted" />
                        <select
                          className="crm-saas-input px-2 py-1 rounded-lg border border-solid border-line bg-canvas text-ink text-xs font-semibold outline-none"
                          value={selectedLeaveCompany}
                          onChange={(e) => {
                            setSelectedLeaveCompany(e.target.value);
                            setSelectedLeaveBranch('All Branches');
                          }}
                          title="Select Company / Tenant"
                        >
                          <option value="New Swan Group">New Swan Group</option>
                          <option value="SuPuja Creations">SuPuja Creations</option>
                          <option value="Testing New Swan Group">Testing New Swan Group</option>
                        </select>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg border border-solid border-line bg-canvas text-xs font-semibold text-ink whitespace-nowrap">
                        <Building size={13} className="text-emerald-500" />
                        <span>{resolvedWorkspaceCompany || selectedLeaveCompany} ({resolvedTenantCode})</span>
                      </div>
                    )}
                    <div className="flex items-center gap-1.5 min-w-[165px]">
                      <MapPin size={13} className="text-muted shrink-0" />
                      <UniversalBranchSelect
                        mode="filter"
                        valueField="name"
                        compact
                        value={selectedLeaveBranch}
                        onChange={(val) => setSelectedLeaveBranch(val)}
                        branches={availableLeaveBranches}
                        allValue="All Branches"
                        allLabel="All Branches (Default)"
                        title="SELECT BRANCH / PLANT"
                        portalZIndex={110050}
                      />
                    </div>
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-bold border border-solid border-emerald-500/30 whitespace-nowrap">
                      🌴 Active for {selectedLeaveCompany}
                    </span>
                  </div>
                )}

                {/* Geofencing: Company + Branch + Active badge */}
                {activeTab === 'geofencing' && visibleTabs.some(t => t.id === 'geofencing') && (
                  <div className="flex items-center gap-2 flex-wrap">
                    {isMasterAdmin ? (
                      <div className="flex items-center gap-1.5">
                        <Building size={13} className="text-muted" />
                        {workspacePicker}
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg border border-solid border-line bg-canvas text-xs font-semibold text-ink whitespace-nowrap">
                        <Building size={13} className="text-sky-500" />
                        <span>{resolvedWorkspaceCompany || selectedShiftPolicyCompany} ({resolvedTenantCode})</span>
                      </div>
                    )}
                    <div className="flex items-center gap-1.5 min-w-[165px]">
                      <MapPin size={13} className="text-muted shrink-0" />
                      <UniversalBranchSelect
                        mode="filter"
                        valueField="name"
                        compact
                        value={selectedShiftPolicyBranch}
                        onChange={(val) => handleSelectGeofenceBranch(val)}
                        branches={scopedPolicyBranches}
                        allValue="All Branches"
                        allLabel="All Branches (Default)"
                        hideAllOption={!(effectiveBranchAccess?.isAllBranches || isAdmin || isMasterAdmin || scopedPolicyBranches.length > 1)}
                        title="SELECT BRANCH / PLANT"
                        portalZIndex={110050}
                      />
                    </div>
                    <span className={`text-[11px] px-2 py-0.5 rounded-full font-bold border border-solid whitespace-nowrap ${
                      geofenceSettings.enable_geofence
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                        : 'bg-view-raised text-muted border-view-border'
                    }`}>
                      {geofenceSettings.enable_geofence ? '🟢 Geofencing Active' : '⚪ Geofencing Disabled'}
                    </span>
                  </div>
                )}

                {/* Other tabs (Punch / Missing Punch / My Leaves): compact workspace code pill */}
                {!hasInlineControlsBar && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-solid border-blue-500/25 whitespace-nowrap">
                    🏢 {resolvedWorkspaceCompany || userCompany || 'New Swan Group'} ({resolvedTenantCode})
                  </span>
                )}
              </div>

              <div className="hidden md:flex items-center gap-1.5 ml-auto shrink-0">
                {renderRightControls()}
              </div>
            </div>
          </>
        );
      })()}

      {/* Access Denied Fallback if requested tab is not permitted */}
      {!visibleTabs.some(t => t.id === activeTab) && (
        <div className="crm-saas-card p-10 sm:p-14 text-center rounded-2xl border border-solid border-line bg-view-surface">
          <ShieldCheck size={52} className="text-red-500 mx-auto mb-5" />
          <h3 className="text-xl font-bold text-ink m-0">Access Restricted</h3>
          <p className="text-muted text-sm max-w-[440px] mx-auto mt-2.5 mb-6 leading-relaxed">
            Aapke account ko iss Smart Attendance tab ({activeTab}) ka access nahi diya gaya hai. Kripya apne branch admin ya manager se sampark karein.
          </p>
          {visibleTabs.length > 0 && (
            <button
              type="button"
              onClick={() => handleTabSelect(visibleTabs[0].id)}
              className="crm-saas-btn-primary btn-primary px-5 py-2.5 rounded-lg font-semibold border-0 cursor-pointer"
            >
              Go to {visibleTabs[0].label}
            </button>
          )}
        </div>
      )}

      {/* ========================================================================================= */}
      {/* TAB 1: MY ATTENDANCE & PUNCH STATION */}
      {trackingRow && <TrackingDetails row={trackingRow} onClose={() => {
        setTrackingRow(null);
        setTrackingRefresh(x => x + 1);
      }} />}
      {/* ========================================================================================= */}
      {activeTab === 'my_attendance' && visibleTabs.some(t => t.id === 'my_attendance') && (
        <div className="flex flex-col gap-2.5">
          {/* Live GPS Discipline 4-Alert Ladder Countdown Timer Banner (LIVE_TRACKING active punch only) */}
          {moduleAccess?.tracking_policy === 'LIVE_TRACKING' && todayRecord?.id && todayRecord.in_time &&
            <button type="button" className="text-left text-xs text-accent font-semibold cursor-pointer py-1"
              onClick={() => setTrackingRow(todayRecord)}>View tracking history &amp; explain a gap</button>}
          {(() => {
            if (todayRecord?.out_time && todayRecord.out_method === 'AUTO_GPS_OFF') {
              return (
                <div role="alert" className="crm-saas-card px-3.5 py-2.5 rounded-xl border border-solid border-red-500/40 bg-red-500/10 flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <ShieldAlert size={20} className="text-red-600 dark:text-red-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-extrabold text-red-700 dark:text-red-300">
                        ⛔ Auto Punch-Out Ho Gaya (GPS OFF)
                      </div>
                      <div className="text-[11.5px] text-red-700/90 dark:text-red-300/90">
                        Duty ke dauran GPS band rehne par system ne automatic punch-out kar diya hai. Genuine karan hone par Missing Punch / Regularization submit karein.
                      </div>
                    </div>
                  </div>
                  {visibleTabs.some(t => t.id === 'regularization') && (
                    <button
                      type="button"
                      onClick={() => handleTabSelect('regularization')}
                      className="px-3 py-1.5 rounded-lg border-0 bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                    >
                      Apply Regularization
                    </button>
                  )}
                </div>
              );
            }

            if (moduleAccess?.tracking_policy !== 'LIVE_TRACKING' || !gpsDisciplineState?.currentlyOff || todayRecord?.out_time ||
                gpsDisciplineState.attendanceId !== todayRecord?.id) return null;
            const pol = normalizeGpsDisciplinePolicy(gpsDisciplineState.policy);
            const autoEnabled = pol.auto_punch_out_enabled;

            const liveRemainingSecs = gpsCountdownSeconds(gpsDisciplineState, gpsTickNowMs - gpsDisciplineSyncedAtRef.current);
            if (liveRemainingSecs === null) return null;
            const liveOffMins = gpsDisciplineState.effectiveOffMinutes;
            const isFinal5m = autoEnabled && gpsDisciplineState.stage === 4;
            const liveStageLabel = [
              'GPS OFF Detected', 'Alert 1/4 • First Warning', 'Alert 2/4 • Second Warning',
              'Alert 3/4 • GPS warning', 'Alert 4/4 • Final warning'
            ][gpsDisciplineState.stage];

            return (
              <div
                role="alert"
                className={`crm-saas-card px-3.5 py-2.5 rounded-xl border-2 border-solid flex flex-wrap items-center justify-between gap-3 ${
                  isFinal5m
                    ? 'border-red-600 bg-red-600/15 animate-pulse'
                    : 'border-amber-500/70 bg-amber-500/12'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <ShieldAlert size={22} className={isFinal5m ? 'text-red-600 dark:text-red-400 shrink-0' : 'text-amber-600 dark:text-amber-400 shrink-0'} />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`px-2 py-0.5 rounded-full text-[10.5px] font-extrabold uppercase tracking-wide ${
                        isFinal5m ? 'bg-red-600 text-white' : 'bg-amber-600 text-white'
                      }`}>
                        {liveStageLabel}
                      </span>
                      <span className="text-[11.5px] font-semibold text-ink tabular-nums">
                        GPS OFF: {liveOffMins}m • Count: {gpsDisciplineState.offCount || 1}x
                      </span>
                    </div>
                    <div className="text-xs text-muted mt-0.5">
                      {!autoEnabled ? 'Location ON karein aur app ki permission check karein. Ye sirf reminder hai.'
                        : liveRemainingSecs === 0 ? 'Latest GPS status verify ho raha hai…'
                        : isFinal5m
                        ? 'GPS ON karein. Limit confirm hone par Auto Punch-Out hoga.'
                        : `Auto Punch-Out se bachne ke liye ${pol.auto_punch_out_minutes} min poore hone se pehle GPS ON karein.`}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2.5 shrink-0 ml-auto">
                  {autoEnabled && <div className={`px-3 py-1 rounded-lg font-mono text-lg font-black tabular-nums border border-solid ${
                    isFinal5m
                      ? 'bg-red-600 text-white border-red-700'
                      : 'bg-surface text-amber-700 dark:text-amber-300 border-amber-500/40'
                  }`} title="Remaining time before Auto Punch-Out">
                    {formatCountdownMMSS(liveRemainingSecs)}
                  </div>}
                  <button
                    type="button"
                    onClick={() => {
                      preWarmGPSLocation();
                      void gpsRefreshRef.current?.();
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border-0 bg-accent text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                  >
                    <RefreshCw size={13} /> Recheck GPS
                  </button>
                </div>
              </div>
            );
          })()}
          
          {/* Top Live Punch Terminal Card */}
          <div className={`crm-saas-card ${attendanceStyles.terminal}`}>
            
            {/* Clock & Date Display */}
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-2 text-accent font-semibold text-xs uppercase tracking-wider">
                <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block shadow-[0_0_8px_#22c55e]"></span>
                LIVE ATTENDANCE TERMINAL
              </div>
              
              <div suppressHydrationWarning className={attendanceStyles.clock}>
                {formatTimeIST(currentTime, { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true })}
              </div>

              <div suppressHydrationWarning className="text-sm text-muted font-medium flex items-center gap-1.5">
                <Calendar size={15} />
                {formatDateIST(currentTime, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
              </div>

              <div className={`flex items-center gap-2.5 mt-2 flex-wrap ${attendanceStyles.voiceControls}`}>
                <div className="flex items-center gap-1.5 text-xs text-muted">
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
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-solid text-xs font-semibold cursor-pointer transition-colors ${
                    voiceEnabled
                      ? 'bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/30'
                      : 'bg-transparent text-muted border-line hover:text-ink'
                  }`}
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
                    className="flex items-center gap-1 px-2.5 py-1 rounded-md border border-solid border-blue-400/50 bg-blue-500/10 text-blue-700 dark:text-blue-300 text-xs font-semibold cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 hover:bg-blue-500/15 transition-colors"
                    title="Test Instant Natural Voice"
                  >
                    <Play size={11} /> {playingVoice ? 'Speaking...' : 'Test Voice'}
                  </button>
                )}
              </div>
            </div>

            {/* Daily Punch In & Out Action Buttons */}
            <div className={`crm-saas-card flex flex-col gap-2.5 bg-view-surface p-3.5 rounded-2xl border border-solid border-line ${attendanceStyles.punchPanel}`}>
              <div data-panel-toolbar="" className="flex items-center justify-between flex-wrap gap-1.5">
                <span className="text-[13px] font-semibold text-muted">Today's Punch Status</span>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {renderShortLeaveBadge(todayRecord)}
                  {renderStatusBadge(todayRecord?.status || (todayRecord?.in_time ? 'WORKING' : 'NOT PUNCHED'), todayRecord?.is_regularized)}
                </div>
              </div>

              <div className={`grid grid-cols-2 gap-3 ${attendanceStyles.punchButtons}`}>

                {/* 1. Punch In Button (Strict 1-Time Rule or Multi-Punch Re-entry) */}
                <button
                  type="button"
                  disabled={punchingIn || (allowMultiPunch ? (!!todayRecord?.in_time && !todayRecord?.out_time) : !!todayRecord?.in_time)}
                  onClick={handlePunchIn}
                  className={`flex flex-col items-center justify-center py-3.5 px-3 rounded-xl border-0 text-white transition-all ${
                    (allowMultiPunch ? (!!todayRecord?.in_time && !todayRecord?.out_time) : !!todayRecord?.in_time)
                      ? 'bg-emerald-600 opacity-85 cursor-not-allowed'
                      : 'bg-gradient-to-br from-emerald-600 to-emerald-700 hover:brightness-110 shadow-md shadow-emerald-600/30 cursor-pointer'
                  } ${punchingIn ? 'opacity-70 cursor-not-allowed' : ''}`}
                >
                  <div className="flex items-center gap-1.5 font-bold text-[15px]">
                    <CheckCircle2 size={18} />
                    {punchingIn 
                      ? (punchStage === 'gps' ? 'Punching... (GPS)' : 'Punching... (Saving)') 
                      : (allowMultiPunch && todayRecord?.in_time && todayRecord?.out_time 
                          ? `🔄 Punch In (Start P${todayPunchSessions.length + 1})` 
                          : (todayRecord?.in_time ? `✓ Punched In (P${todayPunchSessions.length || 1})` : 'Punch In (P1)'))}
                  </div>
                  <span className="text-xs mt-0.5 opacity-90 tabular-nums">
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
                  className={`flex flex-col items-center justify-center py-3.5 px-3 rounded-xl border-0 text-white transition-all ${
                    todayRecord?.out_time
                      ? 'bg-slate-500 opacity-75 cursor-not-allowed'
                      : (todayRecord?.in_time
                          ? 'bg-gradient-to-br from-red-600 to-red-700 hover:brightness-110 shadow-md shadow-red-600/30 cursor-pointer'
                          : 'bg-slate-400 opacity-75 cursor-not-allowed')
                  } ${punchingOut ? 'opacity-70 cursor-not-allowed' : ''}`}
                >
                  <div className="flex items-center gap-1.5 font-bold text-[15px]">
                    <XCircle size={18} />
                    {punchingOut 
                      ? (punchStage === 'gps' ? 'Punching... (GPS)' : 'Punching... (Saving)') 
                      : (todayRecord?.out_time 
                          ? (allowMultiPunch ? `⏸️ On Break (P${todayPunchSessions.length} Logged)` : '✓ Shift Completed') 
                          : (allowMultiPunch ? `Punch Out (End P${todayPunchSessions.length || 1})` : 'Punch Out'))}
                  </div>
                  <span className="text-xs mt-0.5 opacity-90 tabular-nums">
                    {todayRecord?.out_time
                      ? `Out: ${formatTimeIST(todayRecord.out_time)}`
                      : (todayRecord?.in_time ? 'Click to Punch Out' : 'Punch In First')}
                  </span>
                </button>
              </div>

              {renderFenceChecks(todayRecord)}
              {allowMultiPunch && todayRecord?.in_time && (
                <div className="p-3 rounded-xl bg-view-raised border border-solid border-view-border text-xs text-muted flex flex-col gap-2">
                  <div data-panel-toolbar="" className="flex items-center justify-between flex-wrap gap-1.5">
                    <span className="font-bold text-ink flex items-center gap-1.5">
                      📋 Today's Punches Trail:
                    </span>
                    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                      todayRecord.out_time
                        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    }`}>
                      {todayRecord.out_time ? `⏸️ On Break (P${todayPunchSessions.length} Logged)` : `🟢 Active (P${todayPunchSessions.length || 1} Running)`}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {todayPunchSessions.map((s) => (
                      <span
                        key={s.num}
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border border-solid text-[11px] font-semibold tabular-nums ${
                          s.isActive
                            ? 'bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-300'
                            : 'bg-surface border-line text-ink'
                        }`}
                      >
                        <strong className={s.isActive ? 'text-emerald-600 dark:text-emerald-400' : 'text-accent'}>{s.label}:</strong>
                        <span>{s.inTime}</span>
                        <span className="opacity-60">➔</span>
                        {s.outTime ? (
                          <>
                            <span>{s.outTime}</span>
                            {s.duration && <span className="opacity-80 text-[10px] text-muted">({s.duration})</span>}
                            <span className="text-emerald-600 dark:text-emerald-400 text-[11px]">✓</span>
                          </>
                        ) : (
                          <span className="text-emerald-600 dark:text-emerald-400 font-bold">● Active</span>
                        )}
                      </span>
                    ))}
                  </div>

                  <div data-panel-toolbar="" className="text-[11px] text-muted flex justify-between flex-wrap gap-2 border-t border-dashed border-view-border pt-1.5 tabular-nums">
                    <span>1st In: <strong className="text-emerald-600 dark:text-emerald-400">{formatTimeIST(todayRecord.in_time)}</strong></span>
                    {todayRecord.out_time && <span>Last Out: <strong className="text-red-600 dark:text-red-400">{formatTimeIST(todayRecord.out_time)}</strong></span>}
                    <span>Total Active: <strong className="text-accent">{Math.floor(effectiveTotalWorkingMinutes / 60)}h {effectiveTotalWorkingMinutes % 60}m</strong></span>
                  </div>
                </div>
              )}

              {/* Feedback messages */}
              {punchMessage && (
                <div className="px-3 py-2 rounded-lg bg-emerald-500/12 border border-solid border-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-xs font-medium flex items-center gap-1.5">
                  <CheckCircle2 size={14} /> {punchMessage}
                </div>
              )}
              {punchError && (
                <div className="px-3.5 py-2.5 rounded-xl bg-red-500/10 text-red-700 dark:text-red-300 text-[13px] flex flex-col gap-2 border border-solid border-red-500/30">
                  <div className="flex items-start gap-2 leading-snug">
                    <AlertCircle size={16} className="shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
                    <span className="font-semibold">{punchError}</span>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap mt-0.5">
                    {(moduleAccess?.tracking_policy === 'LIVE_TRACKING' || punchError.includes('Live Tracking')) && (
                      <button
                        type="button"
                        onClick={handleOpenLocationSettings}
                        className="px-3 py-1.5 rounded-md bg-red-600 hover:bg-red-700 text-white border-0 font-bold text-xs cursor-pointer inline-flex items-center gap-1.5 shadow-xs transition-colors"
                      >
                        <Settings size={13} /> App Settings Me Jayein
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => fetchTodayAttendance(true)}
                      disabled={loadingToday || punchingIn || punchingOut}
                      className="crm-saas-btn-secondary px-3 py-1.5 rounded-md border border-solid border-view-border font-semibold text-xs cursor-pointer disabled:opacity-60"
                    >
                      Retry Status
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Today's Working Hours & Quick Regularize */}
            <div className="crm-saas-card flex flex-col gap-2 bg-view-surface p-3.5 rounded-2xl border border-solid border-line">
              <span className="text-xs font-semibold text-muted">Today's Time Logged</span>
              
              <div className="flex items-center gap-2 flex-wrap">
                {todayRecord?.in_time && !todayRecord?.out_time && (
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shadow-[0_0_10px_#22c55e] inline-block"></span>
                )}
                <span className="text-2xl font-extrabold text-accent font-mono tabular-nums tracking-tight">
                  {liveDuration}
                </span>
                <span className={`text-xs font-semibold ${todayRecord?.in_time && !todayRecord?.out_time ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted'}`}>
                  {todayRecord?.out_time ? (allowMultiPunch ? '(Paused / On Break)' : '(Final Logged)') : (todayRecord?.in_time ? `● LIVE RUNNING${allowMultiPunch ? ` (P${todayPunchSessions.length || 1})` : ''}` : '(Not Started)')}
                  {todayRecord?._offlinePending && ' · Sync Pending'}
                </span>
              </div>

              <div data-panel-toolbar="" className="border-t border-dashed border-line pt-2.5 flex items-center justify-between flex-wrap gap-2">
                <span className="text-xs text-muted">Missed a punch or taking leave?</span>
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => handleOpenRegularizeForDate(getTodayDateString(), todayRecord)}
                    className="crm-saas-btn-secondary px-3 py-1.5 rounded-lg border border-solid border-line text-accent text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <FileText size={13} /> Apply Missing Punch
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowApplyLeaveModal(true)}
                    className="crm-saas-btn-primary px-3 py-1.5 rounded-lg border-0 text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1.5 shadow-xs"
                  >
                    <Calendar size={13} /> 🌴 Apply Leave
                  </button>
                </div>
              </div>
            </div>

          </div>

          {/* Multi-Shift Selector for Tenant (if multiple shifts configured) */}
          {activeShiftsList.length > 1 && (
            <div className="crm-saas-card flex items-center gap-2.5 flex-wrap px-4 py-2.5 rounded-xl border border-solid border-line">
              <span className="text-xs text-muted font-semibold">
                🏢 Active Shift Policy:
              </span>
              {activeShiftsList.map((shift, idx) => {
                const isSelected = activePunchShift.id === shift.id || activePunchShift.shift_code === shift.shift_code;
                return (
                  <button
                    key={shift.id || idx}
                    type="button"
                    onClick={() => setSelectedPunchShiftIndex(idx)}
                    className={`px-3 py-1.5 rounded-full border border-solid text-xs cursor-pointer flex items-center gap-1.5 transition-all ${
                      isSelected
                        ? 'border-accent bg-accent/12 text-accent font-bold'
                        : 'border-line bg-canvas text-muted font-medium hover:text-ink'
                    }`}
                  >
                    <span>{shift.shift_name}</span>
                    <span className="opacity-85 text-[11px] tabular-nums">
                      ({formatTime12h(shift.start_time)} – {formatTime12h(shift.end_time)})
                    </span>
                    {shift.is_default && (
                      <span className="text-[10px] bg-emerald-500 text-white px-1.5 py-0.5 rounded font-bold">
                        Default
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* Shift & Short Leave Policy Quota Card */}
          <div className="crm-saas-card grid grid-cols-[repeat(auto-fit,minmax(min(100%,200px),1fr))] gap-2.5 bg-view-surface px-3.5 py-2.5 rounded-2xl border border-solid border-line">
            {/* Shift Timing */}
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-blue-500/12 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                <Clock size={18} />
              </div>
              <div>
                <div className="text-[11px] text-muted font-semibold uppercase tracking-wide">
                  {activePunchShift.shift_name || 'Regular Shift'}
                </div>
                <div className="text-[15px] font-bold text-ink tabular-nums">
                  {punchShiftGraceInfo.startTime12} – {punchShiftGraceInfo.endTime12}
                </div>
                <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">
                  {punchShiftGraceInfo.graceRange}
                </div>
              </div>
            </div>

            {/* Short Leave 1 */}
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <Sparkles size={18} />
              </div>
              <div>
                <div className="text-[11px] text-muted font-semibold uppercase tracking-wide">
                  {punchShiftGraceInfo.sl1Name}
                </div>
                <div className="text-[15px] font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {shortLeaveUsage.remaining_20_min} / {punchShiftGraceInfo.sl1Quota} Remaining
                </div>
                <div className="text-[11px] text-muted">
                  Allowance: {punchShiftGraceInfo.sl1Mins} Mins Duration
                </div>
              </div>
            </div>

            {/* Short Leave 2 */}
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-violet-500/12 text-violet-600 dark:text-violet-400 flex items-center justify-center shrink-0">
                <Calendar size={18} />
              </div>
              <div>
                <div className="text-[11px] text-muted font-semibold uppercase tracking-wide">
                  {punchShiftGraceInfo.sl2Name}
                </div>
                <div className="text-[15px] font-bold text-violet-600 dark:text-violet-400 tabular-nums">
                  {shortLeaveUsage.remaining_2_hr} / {punchShiftGraceInfo.sl2Quota} Remaining
                </div>
                <div className="text-[11px] text-muted">
                  Allowance: {punchShiftGraceInfo.sl2Mins} Mins Duration
                </div>
              </div>
            </div>

            {/* Monthly Policy & Rules */}
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/12 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <Info size={18} />
              </div>
              <div>
                <div className="text-[11px] text-muted font-semibold uppercase tracking-wide">
                  Monthly Policy
                </div>
                <div className="text-[15px] font-bold text-amber-600 dark:text-amber-400 tabular-nums">
                  {shortLeaveUsage.total_used} / {punchShiftGraceInfo.totalSlQuota} Used
                </div>
                <div className="text-[11px] text-red-600 dark:text-red-400 font-semibold">
                  Mon-Sat: &lt; {punchShiftGraceInfo.minAbsentHours} = Absent
                </div>
              </div>
            </div>
          </div>

          {/* Employee Leave Balance Ledger (CL / SL / EL / Encashment Policy) */}
          <div className="crm-saas-card p-3.5 bg-view-surface rounded-2xl border border-solid border-line flex flex-col gap-2.5">
            <div data-panel-toolbar="" className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <Calendar size={18} className="text-accent" />
                <h3 className="text-[15px] font-bold m-0 text-ink">Leave Quota & Balance Ledger</h3>
                <span className="text-[11px] font-semibold text-muted bg-canvas px-2 py-0.5 rounded-md border border-solid border-line">Annual Quota</span>
              </div>
              <button
                type="button"
                onClick={() => setShowApplyLeaveModal(true)}
                className="bg-accent/10 hover:bg-accent/15 text-accent border border-solid border-accent/25 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer inline-flex items-center gap-1 transition-colors"
              >
                + New Application
              </button>
            </div>

            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,190px),1fr))] gap-4">
              {/* Casual Leave Card */}
              <div className="crm-saas-card bg-view-surface border border-solid border-line border-t-[3px] border-t-blue-600 rounded-2xl p-4">
                <div data-panel-toolbar="" className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-bold text-muted">Casual Leave (CL)</span>
                  <span className="text-[11px] font-bold text-blue-700 dark:text-blue-300 bg-blue-500/12 px-1.5 py-0.5 rounded">Day-1 Unlocked</span>
                </div>
                <div className="text-2xl font-extrabold text-ink tabular-nums">
                  {leaveBalance?.cl?.remaining ?? 8} <span className="text-xs font-medium text-muted">/ {leaveBalance?.cl?.quota ?? 8} days left</span>
                </div>
                <div className="text-[11px] text-muted mt-1.5 tabular-nums">
                  Availed: {leaveBalance?.cl?.availed ?? 0} days
                </div>
              </div>

              {/* Sick Leave Card */}
              <div className="crm-saas-card bg-view-surface border border-solid border-line border-t-[3px] border-t-emerald-600 rounded-2xl p-4">
                <div data-panel-toolbar="" className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-bold text-muted">Sick Leave (SL)</span>
                  <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-500/12 px-1.5 py-0.5 rounded">Medical</span>
                </div>
                <div className="text-2xl font-extrabold text-ink tabular-nums">
                  {leaveBalance?.sl?.remaining ?? 6} <span className="text-xs font-medium text-muted">/ {leaveBalance?.sl?.quota ?? 6} days left</span>
                </div>
                <div className="text-[11px] text-muted mt-1.5 tabular-nums">
                  Availed: {leaveBalance?.sl?.availed ?? 0} days
                </div>
              </div>

              {/* Earned Leave Card (with 1-Yr Lock-in) */}
              <div className="crm-saas-card bg-view-surface border border-solid border-line border-t-[3px] border-t-purple-600 rounded-2xl p-4">
                <div data-panel-toolbar="" className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-bold text-muted">Earned Leave (EL)</span>
                  {leaveBalance?.el?.isLocked ? (
                    <span className="text-[11px] font-bold text-amber-700 dark:text-amber-300 bg-amber-500/15 px-1.5 py-0.5 rounded">🔒 1-Yr Lockin</span>
                  ) : (
                    <span className="text-[11px] font-bold text-violet-700 dark:text-violet-300 bg-violet-500/15 px-1.5 py-0.5 rounded">Unlocked</span>
                  )}
                </div>
                {leaveBalance?.el?.isLocked ? (
                  <div>
                    <div className="text-base font-bold text-amber-600 dark:text-amber-400 mt-1">
                      Locked during probation
                    </div>
                    <div className="text-[11px] text-muted mt-1">
                      Unlocks after 12 months (Accrues {leaveBalance?.el?.quota || 15} days/yr; valid 3 yrs or encashable).
                    </div>
                  </div>
                ) : (
                  <div>
                    <div className="text-2xl font-extrabold text-ink tabular-nums">
                      {leaveBalance?.el?.remaining ?? 15} <span className="text-xs font-medium text-muted">/ {leaveBalance?.el?.quota ?? 15} days left</span>
                    </div>
                    <div className="text-[11px] text-muted mt-1.5 tabular-nums">
                      Availed: {leaveBalance?.el?.availed ?? 0} days • Valid 3 yrs
                    </div>
                  </div>
                )}
              </div>

              {/* Compensatory Off (CPL) Card */}
              <div className="crm-saas-card bg-view-surface border border-solid border-line border-t-[3px] border-t-indigo-600 rounded-2xl p-4">
                <div data-panel-toolbar="" className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-bold text-muted">Compensatory Off (CPL)</span>
                  <span className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-500/12 px-1.5 py-0.5 rounded">Comp-Off</span>
                </div>
                <div className="text-2xl font-extrabold text-ink tabular-nums">
                  {leaveBalance?.cpl?.balance ?? 0} <span className="text-xs font-medium text-muted">/ {leaveBalance?.cpl?.earned ?? 0} days earned</span>
                </div>
                <div className="text-[11px] text-muted mt-1.5 tabular-nums">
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
        <div className="flex flex-col gap-2.5">
          {/* Leave Balance Summary KPI Cards (compact uniform row) */}
          <div className={`grid grid-cols-2 md:grid-cols-4 gap-2 lux-stagger ${attendanceStyles.balanceGrid}`}>
            <ExecutiveKpiCard
              label="Casual Leave (CL)"
              value={leaveBalance?.cl?.remaining ?? 12}
              valueSuffix={`/ ${leaveBalance?.cl?.quota ?? 12} days left`}
              sub={`Paid · Availed: ${leaveBalance?.cl?.availed ?? 0}d`}
              icon={Calendar}
              tone="emerald"
            />

            <ExecutiveKpiCard
              label="Sick Leave (SL)"
              value={leaveBalance?.sl?.remaining ?? 7}
              valueSuffix={`/ ${leaveBalance?.sl?.quota ?? 7} days left`}
              sub={`Paid · Availed: ${leaveBalance?.sl?.availed ?? 0}d`}
              icon={AlertCircle}
              tone="blue"
            />

            {leaveBalance?.el && (
              <ExecutiveKpiCard
                label="Earned Leave (EL)"
                value={leaveBalance?.el?.remaining ?? 15}
                valueSuffix={`/ ${leaveBalance?.el?.quota ?? 15} days left`}
                sub={`Privilege · Availed: ${leaveBalance?.el?.availed ?? 0}d`}
                icon={Award}
                tone="amber"
              />
            )}

            <ExecutiveKpiCard
              label="Compensatory Off (CPL)"
              value={leaveBalance?.cpl?.balance ?? 0}
              valueSuffix={`/ ${leaveBalance?.cpl?.earned ?? 0} days earned`}
              sub={`Comp-Off · Availed: ${leaveBalance?.cpl?.availed ?? 0}d`}
              icon={Clock}
              tone="indigo"
            />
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
        <div className="flex flex-col gap-2.5">
          
          {/* Monthly Attendance KPIs & History Matrix */}
          <div className={`crm-saas-card p-2 sm:p-3 bg-view-surface rounded-2xl border border-solid border-line ${monthlyViewMode !== 'table' ? attendanceStyles.tilePanel : ''}`}>
            {/* KPI Summary Cards */}
            <div className={`grid grid-cols-2 md:grid-cols-[repeat(auto-fit,minmax(min(100%,120px),1fr))] gap-1.5 md:gap-2 mb-2.5 md:mb-3 lux-stagger ${attendanceStyles.metricStrip}`}>
              <ExecutiveKpiCard label="DAYS PRESENT" value={historySummary.totalPresent || 0} icon={CheckCircle2} tone="emerald" compact />
              <ExecutiveKpiCard label="ABSENT" value={historySummary.totalAbsent || 0} icon={XCircle} tone="rose" compact />
              <ExecutiveKpiCard label="HALF DAYS" value={historySummary.totalHalfDay || 0} icon={Clock} tone="orange" compact />
              <ExecutiveKpiCard label="LATE IN" value={historySummary.totalLate || 0} icon={AlertTriangle} tone="amber" compact />
              <ExecutiveKpiCard label="MISSED PUNCH" value={historySummary.totalMissedPunches || 0} icon={AlertCircle} tone="rose" compact />
              <ExecutiveKpiCard label="REGULARIZED" value={historySummary.totalRegularized || 0} icon={ShieldCheck} tone="indigo" compact />
              <ExecutiveKpiCard label="TOTAL HOURS" value={historySummary.totalHoursFormatted || '0h'} icon={Clock} tone="sky" compact className="col-span-2 md:col-span-1" />
            </div>

            {/* Attendance History Table */}
            <AttendanceGrid id="monthly" plainMobile={monthlyViewMode !== 'table'} widths={{ date: 144, day: 98, inTime: 125, outTime: 125, hours: 120, status: 200, remarks: 240, actions: 120 }}
              rows={historyRecords} filters={[historyYear, historyMonth]}>
              {(grid, mapRows) => (
              <MobileTableView id="Attendance/AttendanceModule-1" summaryKeys={mobileMonthly ? ['date', 'status', 'in', 'out'] : undefined} keepSummaryOrder={mobileMonthly} view={monthlyViewMode} hideToggle={true}><table data-column-resize-managed="true" className="w-full table-fixed border-collapse text-left text-[13px]" style={{ minWidth: grid.minWidth }}>
                <thead>
                  <tr className="bg-canvas border-b border-solid border-line text-muted">
                    <th className="py-3 px-4 font-semibold" style={grid.column('date')}>Date{grid.handle('date')}</th>
                    <th className="py-3 px-4 font-semibold" style={grid.column('day')}>Day{grid.handle('day')}</th>
                    <th className="py-3 px-4 font-semibold" style={grid.column('inTime')}>In Time{grid.handle('inTime')}</th>
                    <th className="py-3 px-4 font-semibold" style={grid.column('outTime')}>Out Time{grid.handle('outTime')}</th>
                    <th className="py-3 px-4 font-semibold" style={grid.column('hours')}>Total Hours{grid.handle('hours')}</th>
                    <th className="py-3 px-4 font-semibold" style={grid.column('status')}>Status & Short Leave{grid.handle('status')}</th>
                    <th className="py-3 px-4 font-semibold" style={grid.column('remarks')}>Method / Shift Remarks{grid.handle('remarks')}</th>
                    <th className="py-3 px-4 font-semibold text-right" style={grid.column('actions')}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {historyRecords.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-10 text-center text-muted">
                        No attendance records logged for this month.
                      </td>
                    </tr>
                  ) : (
                    mapRows((r, idx) => {
                      const d = new Date(r.attendance_date + 'T00:00:00');
                      const dayName = d.toLocaleDateString('en-US', { weekday: 'short' });
                      const hasMissingPunch = (!r.in_time || !r.out_time) && r.attendance_date !== getTodayDateString();

                      return (
                        <tr
                          key={r.id || idx}
                          className={`border-b border-solid border-line transition-colors hover:bg-view-raised/60 ${idx % 2 === 1 ? 'bg-view-raised/30' : ''}`}
                        >
                          <td key="date" className="py-3 px-4 font-semibold text-ink tabular-nums">{mobileMonthly ? formatDateIST(r.attendance_date) : r.attendance_date}</td>
                          <td className="py-3 px-4 text-muted">{dayName}</td>
                          <td key="in" className={`py-3 px-4 tabular-nums ${r.in_time ? 'text-ink font-medium' : 'text-red-500 font-semibold'}`}>
                            {r.in_time ? formatTimeIST(r.in_time) : 'Missed In'}
                          </td>
                          <td key="out" className={`py-3 px-4 tabular-nums ${r.out_time ? 'text-ink font-medium' : (r.attendance_date === getTodayDateString() ? 'text-muted font-semibold' : 'text-red-500 font-semibold')}`}>
                            {r.out_time ? formatTimeIST(r.out_time) : (r.attendance_date === getTodayDateString() ? 'Working...' : 'Missed Out')}
                          </td>
                          <td className="py-3 px-4 font-semibold text-accent tabular-nums">
                            {formatMinutesToHours(r.total_working_minutes)}
                          </td>
                          <td key="status" className="py-3 px-4">
                            <div className="flex flex-col gap-1 items-start">
                              {renderStatusBadge(r.status, r.is_regularized, r.remarks)}
                              {renderShortLeaveBadge(r)}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-xs text-muted max-w-[280px]">
                            {(() => {
                              if (r.is_regularized) {
                                return <span title={r.remarks} className="text-indigo-600 dark:text-indigo-400 font-medium">Regularized by HOD</span>;
                              }
                              const cleanRem = (r.remarks || '').replace(/\[SessionStart:[^\]]+\]/gi, '').trim();
                              // Strip internal bracketed session tags from table cell, keeping clean remark for display
                              const mainText = cleanRem.replace(/\[P\d+[^\]]+\]/gi, '').replace(/\s*\|\s*$/, '').trim();
                              const sessionCount = (cleanRem.match(/\[P\d+\s+OUT:/gi) || []).length;

                              return (
                                <span title={cleanRem || r.in_method || 'WEB_PUNCH'} className="leading-snug inline-block">
                                  {mainText || (sessionCount > 0 ? `${sessionCount} Session${sessionCount > 1 ? 's' : ''} Completed` : (r.in_method || 'WEB_PUNCH'))}
                                  {sessionCount > 1 && (
                                    <span className="inline-block ml-1.5 text-[11px] px-1.5 py-0.5 rounded bg-blue-500/12 text-blue-700 dark:text-blue-300 font-semibold">
                                      {sessionCount} Sessions
                                    </span>
                                  )}
                                </span>
                              );
                            })()}
                          </td>
                          <td className="py-3 px-4 text-right">
                            {hasMissingPunch || r.status === 'MISSED_PUNCH' || !r.out_time ? (
                              <button
                                type="button"
                                onClick={() => handleOpenRegularizeForDate(r.attendance_date, r)}
                                className="px-2.5 py-1 rounded-md border border-solid border-indigo-500/30 bg-indigo-500/12 hover:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 text-xs font-semibold cursor-pointer transition-colors"
                              >
                                Regularize
                              </button>
                            ) : (
                              <span className="text-muted text-xs">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table></MobileTableView>
               )}
            </AttendanceGrid>

          </div>

        </div>
      )}

      {/* ========================================================================================= */}
      {/* TAB 2: MISSING PUNCH REGULARIZATION (APPLY & MY REQUESTS) */}
      {/* ========================================================================================= */}
      {activeTab === 'regularization' && visibleTabs.some(t => t.id === 'regularization') && (
        <div className="flex flex-col gap-2.5">
          {/* User's Requests Table */}
          <div className={`crm-saas-card p-3 bg-view-surface rounded-2xl border border-solid border-line ${regularizationViewMode !== 'table' ? attendanceStyles.tilePanel : ''}`}>
            <div data-panel-toolbar="" className="flex items-center justify-between flex-wrap gap-2 mb-2.5">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="m-0 text-sm font-bold text-ink">Application Records</h3>
                <span className="text-[11px] text-muted tabular-nums">({myRequests.length} records)</span>
              </div>
            </div>

            <AttendanceGrid id="requests" plainMobile={regularizationViewMode !== 'table'} widths={{ applied: 155, date: 155, type: 145, requested: 165, reason: 220, hod: 170, status: 130, decision: 210, actions: 138 }}
              rows={myRequests}>
              {(grid, mapRows) => (
              <MobileTableView id="Attendance/AttendanceModule-2" summaryKeys={mobileRequests ? ['date', 'requested', 'type', 'reason'] : undefined} keepSummaryOrder={mobileRequests} view={regularizationViewMode} hideToggle={true}><table data-column-resize-managed="true" className="w-full table-fixed border-collapse text-left text-[13px]" style={{ minWidth: grid.minWidth }}>
                <thead>
                  <tr className="bg-canvas border-b border-solid border-line text-muted">
                    <th className="py-3 px-4 font-semibold" style={grid.column('applied')}>Applied On{grid.handle('applied')}</th>
                    <th className="py-3 px-4 font-semibold" style={grid.column('date')}>Missing Date{grid.handle('date')}</th>
                    <th className="py-3 px-4 font-semibold" style={grid.column('type')}>Missing Type{grid.handle('type')}</th>
                    <th className="py-3 px-4 font-semibold" style={grid.column('requested')}>Requested Punch Times{grid.handle('requested')}</th>
                    <th className="py-3 px-4 font-semibold" style={grid.column('reason')}>Reason & Remarks{grid.handle('reason')}</th>
                    <th className="py-3 px-4 font-semibold" style={grid.column('hod')}>Assigned HOD{grid.handle('hod')}</th>
                    <th className="py-3 px-4 font-semibold" style={grid.column('status')}>Status{grid.handle('status')}</th>
                    <th className="py-3 px-4 font-semibold" style={grid.column('decision')}>HOD Action / Remarks{grid.handle('decision')}</th>
                    <th className="py-3 px-4 font-semibold text-right" style={grid.column('actions')}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {myRequests.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="p-10 text-center text-muted">
                        You have not submitted any regularization requests yet.
                      </td>
                    </tr>
                  ) : (
                    mapRows((r, idx) => {
                      const reqInFormatted = r.requested_in_time ? formatTimeIST(r.requested_in_time) : '—';
                      const reqOutFormatted = r.requested_out_time ? formatTimeIST(r.requested_out_time) : '—';

                      return (
                        <tr key={r.id || idx} className={`border-b border-solid border-line transition-colors hover:bg-view-raised/60 ${idx % 2 === 1 ? 'bg-view-raised/30' : ''}`}>
                          <td className="py-3 px-4 text-muted tabular-nums">
                            <div className="font-semibold text-ink">{formatDateIST(r.created_at)}</div>
                            <div className="text-[11px]">{formatTimeIST(r.created_at)} IST</div>
                          </td>
                          <td key="date" className="py-3 px-4 font-semibold text-ink tabular-nums">{mobileRequests ? formatDateIST(r.attendance_date) : r.attendance_date}</td>
                          <td key="type" className="py-3 px-4">
                            <span className="text-xs px-2 py-0.5 rounded bg-canvas border border-solid border-line font-semibold text-ink">
                              {r.request_type === 'MISSED_IN' ? 'In Time Only' : (r.request_type === 'MISSED_OUT' ? 'Out Time Only' : 'Both In & Out')}
                            </span>
                          </td>
                          <td key="requested" className="py-3 px-4">
                            <div className="text-xs font-medium tabular-nums">
                              {r.request_type !== 'MISSED_OUT' && <span className="text-emerald-600 dark:text-emerald-400">In: {reqInFormatted} </span>}
                              {r.request_type !== 'MISSED_IN' && <span className="text-red-600 dark:text-red-400">Out: {reqOutFormatted}</span>}
                            </div>
                          </td>
                          <td key="reason" className="py-3 px-4 max-w-[200px]">
                            <div className="font-semibold text-xs text-ink">{r.reason_type}</div>
                            <div className="text-muted text-xs truncate">
                              {r.reason_details}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-muted text-xs">
                            {r.assigned_hod_name || r.assigned_hod_email || 'HOD / Manager'}
                          </td>
                          <td className="py-3 px-4">
                            {r.status === 'PENDING' && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-solid border-amber-500/25">
                                <Clock size={12} /> Pending HOD
                              </span>
                            )}
                            {r.status === 'APPROVED' && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border border-solid border-emerald-500/25">
                                <CheckCircle2 size={12} /> Approved
                              </span>
                            )}
                            {r.status === 'REJECTED' && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-red-500/15 text-red-800 dark:text-red-300 border border-solid border-red-500/25">
                                <XCircle size={12} /> Rejected
                              </span>
                            )}
                            {r.status === 'CANCELLED' && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-view-raised text-muted border border-solid border-view-border">
                                <XCircle size={12} /> Cancelled
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-xs text-muted">
                            {r.action_at ? (
                              <div>
                                <span className="font-medium text-ink">{r.action_by_name || (r.status === 'CANCELLED' ? 'You' : 'HOD')}: </span>
                                <span>{r.action_remarks || (r.status === 'APPROVED' ? 'Approved' : (r.status === 'CANCELLED' ? 'Cancelled by employee' : 'Rejected'))}</span>
                              </div>
                            ) : (
                              'Waiting for review'
                            )}
                          </td>
                          <td className="py-3 px-4 text-right">
                            {r.status === 'PENDING' ? (
                              <button
                                type="button"
                                disabled={cancellingRequestId === r.id}
                                onClick={() => handleCancelRegularization(r)}
                                className="px-2.5 py-1 rounded-md border border-solid border-red-500/30 bg-red-500/10 hover:bg-red-500/20 text-red-700 dark:text-red-300 text-xs font-semibold cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 transition-colors"
                              >
                                {cancellingRequestId === r.id ? 'Cancelling...' : 'Cancel'}
                              </button>
                            ) : (
                              <span className="text-muted text-xs">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table></MobileTableView>
               )}
            </AttendanceGrid>
          </div>

        </div>
      )}

      {/* ========================================================================================= */}
      {/* TAB 3: HOD APPROVALS CONSOLE (FOR MANAGERS / HOD / ADMIN) */}
      {/* ========================================================================================= */}
      {activeTab === 'hod_approvals' && visibleTabs.some(t => t.id === 'hod_approvals') && (
        <div className="flex flex-col gap-2.5">
          {/* Conditional Sub-Tab Views (Search, Sub-Switcher & Status Pills are unified in Bar 2 Row 2) */}
          {hodApprovalSubTab === 'regularization' && (
            <>
              {/* Bulk Action Toolbar */}
          {selectedHodRequests.size > 0 && (
            <div data-panel-toolbar="" className="flex items-center justify-between px-5 py-3 mb-1 rounded-xl bg-blue-500/10 border border-solid border-blue-500/40 text-ink flex-wrap gap-3">
              <div className="flex items-center gap-2 font-semibold text-sm">
                <CheckCircle2 size={18} className="text-blue-600 dark:text-blue-400" />
                <span><strong className="tabular-nums">{selectedHodRequests.size}</strong> pending requests selected</span>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => setBulkActionModal({ type: 'APPROVE', count: selectedHodRequests.size })}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg border-0 bg-emerald-600 hover:bg-emerald-700 text-white text-[13px] font-bold cursor-pointer shadow-xs transition-colors"
                >
                  <Check size={15} /> Batch Approve ({selectedHodRequests.size})
                </button>
                <button
                  type="button"
                  onClick={() => setBulkActionModal({ type: 'REJECT', count: selectedHodRequests.size })}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg border-0 bg-red-600 hover:bg-red-700 text-white text-[13px] font-bold cursor-pointer shadow-xs transition-colors"
                >
                  <X size={15} /> Batch Reject ({selectedHodRequests.size})
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedHodRequests(new Set())}
                  className="crm-saas-btn-secondary px-3 py-2 rounded-lg border border-solid border-line text-xs font-semibold cursor-pointer"
                >
                  Deselect All
                </button>
              </div>
            </div>
          )}

          {/* Pending Requests Cards (Mobile) / Table (Desktop) */}
          <div className={hodViewMode !== 'table'
            ? 'md:crm-saas-card md:p-3 md:bg-view-surface md:rounded-2xl md:border md:border-solid md:border-line'
            : 'crm-saas-card p-2.5 sm:p-3 bg-view-surface rounded-2xl border border-solid border-line'}>
            <AttendanceGrid
              id="approvals"
              plainMobile={hodViewMode !== 'table'}
              widths={{ select: 42, applied: 132, employee: 196, date: 118, type: 118, proposed: 134, reason: 205, status: 126, decision: 196 }}
              rows={filteredHodRequests} filters={[hodSearchQuery, hodStatusFilter]}>
              {(grid, mapRows) => {
                const pendingList = filteredHodRequests.filter(r => r.status === 'PENDING');
                const allPendingSelected = pendingList.length > 0 && pendingList.every(r => selectedHodRequests.has(r.id));
                return (
              <>
              {hodViewMode !== 'table' && (
                <div className="md:hidden flex flex-col gap-2">
                  {pendingList.length > 0 && (
                    <label className="flex items-center justify-between gap-2 min-h-11 px-3 rounded-xl bg-view-surface border border-solid border-line text-xs font-semibold text-ink cursor-pointer">
                      <span className="inline-flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={allPendingSelected}
                          onChange={toggleSelectAllPendingRequests}
                          className="cursor-pointer w-[18px] h-[18px] accent-accent"
                        />
                        <span>Select all pending</span>
                      </span>
                      <span className="text-[11px] font-bold text-amber-700 dark:text-amber-300 tabular-nums">
                        {selectedHodRequests.size > 0 ? `${selectedHodRequests.size} / ${pendingList.length}` : pendingList.length}
                      </span>
                    </label>
                  )}

                  {filteredHodRequests.length === 0 ? (
                    <div className="crm-saas-card p-6 text-center text-xs text-muted bg-view-surface rounded-xl border border-solid border-line">
                      No regularization requests found in <strong>{hodStatusFilter === 'ALL' ? 'All Requests' : hodStatusFilter}</strong>.
                    </div>
                  ) : (
                    mapRows((r, idx) => {
                      const reqInFormatted = r.requested_in_time ? formatTimeIST(r.requested_in_time) : '—';
                      const reqOutFormatted = r.requested_out_time ? formatTimeIST(r.requested_out_time) : '—';
                      const rawName = String(r.emp_name || r.email?.split('@')[0] || 'Employee').trim();
                      const codeMatch = rawName.match(/\s*[-–]\s*([A-Za-z0-9]+)$/);
                      const cleanCode = String(r.emp_code || codeMatch?.[1] || '').trim();
                      const displayName = cleanCode
                        ? rawName.replace(new RegExp(`\\s*[-–]\\s*${cleanCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`), '').trim() || rawName
                        : rawName;
                      const isSelected = selectedHodRequests.has(r.id);
                      const typeLabel = r.request_type === 'MISSED_IN' ? 'Missed In' : (r.request_type === 'MISSED_OUT' ? 'Missed Out' : 'Missed Both');

                      return (
                        <article
                          key={r.id || idx}
                          className={`crm-saas-card border border-solid ${attendanceStyles.approvalCard} ${
                            isSelected ? 'bg-accent/5 border-accent ring-1 ring-accent' : 'bg-view-surface border-line'
                          }`}
                        >
                          {/* Row 1: Inline checkbox + Name + ID + Status */}
                          <div className="flex items-start justify-between gap-2 min-w-0">
                            <div className="flex items-start gap-2 min-w-0 flex-1">
                              {r.status === 'PENDING' && (
                                <label className={attendanceStyles.approvalSelect}>
                                  <input type="checkbox" aria-label={`Select ${displayName}`} checked={isSelected}
                                    onChange={() => toggleSelectHodRequest(r.id)} />
                                </label>
                              )}
                              <div className="min-w-0 flex-1">
                                <div className={attendanceStyles.approvalName}>
                                  <span className="text-sm font-bold text-ink">{displayName}</span>
                                  {cleanCode && (
                                    <span className="shrink-0 px-1.5 py-0.5 rounded bg-accent/10 text-accent font-mono text-[10px] font-bold tabular-nums">
                                      {cleanCode}
                                    </span>
                                  )}
                                </div>
                                <div className="text-xs text-muted mt-0.5 tabular-nums">
                                  {r.department || 'General'} · <span className="inline-block">Applied {formatDateIST(r.created_at, { day: '2-digit', month: 'short' })}, {formatTimeIST(r.created_at)}</span>
                                </div>
                              </div>
                            </div>
                            <div className="shrink-0">
                              {r.status === 'PENDING' && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-solid border-amber-500/25">
                                  <Clock size={11} /> Pending
                                </span>
                              )}
                              {r.status === 'APPROVED' && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border border-solid border-emerald-500/25">
                                  <CheckCircle2 size={11} /> Approved
                                </span>
                              )}
                              {r.status === 'REJECTED' && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-red-500/15 text-red-800 dark:text-red-300 border border-solid border-red-500/25">
                                  <XCircle size={11} /> Rejected
                                </span>
                              )}
                            </div>
                          </div>

                          <div className={attendanceStyles.approvalFacts}>
                            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                              <time dateTime={r.attendance_date} className="font-bold text-ink">{formatDateIST(r.attendance_date)}</time>
                              <span className="font-medium text-muted">
                                {typeLabel}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 flex-wrap">
                              {r.request_type !== 'MISSED_OUT' && (
                                <span><strong className="text-emerald-600 dark:text-emerald-400">In:</strong> {reqInFormatted}</span>
                              )}
                              {r.request_type !== 'MISSED_IN' && (
                                <span><strong className="text-red-600 dark:text-red-400">Out:</strong> {reqOutFormatted}</span>
                              )}
                            </div>
                          </div>

                          {/* Row 3: Reason visible upfront */}
                          {(r.reason_type || r.reason_details) && (
                            <div className={attendanceStyles.approvalReason}>
                              {r.reason_type && <span className="font-semibold text-ink">{r.reason_type}</span>}
                              {r.reason_type && r.reason_details && ' · '}
                              {r.reason_details}
                            </div>
                          )}

                          {/* Row 4: Direct Approve / Reject or Decision Summary */}
                          {r.status === 'PENDING' ? (
                            <div className={attendanceStyles.approvalActions}>
                              <button
                                type="button"
                                disabled={processingAction}
                                onClick={() => setActionModal({ type: 'REJECT', request: r })}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-solid border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300 text-[11.5px] font-bold cursor-pointer disabled:opacity-60"
                              >
                                <X size={13} /> Reject
                              </button>
                              <button
                                type="button"
                                disabled={processingAction}
                                onClick={() => handleSingleApprove(r)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border-0 bg-emerald-600 text-white text-[11.5px] font-bold cursor-pointer disabled:opacity-60"
                              >
                                <Check size={13} /> Approve
                              </button>
                            </div>
                          ) : (
                            <div className="pt-1 border-t border-dashed border-line text-[10.5px] text-muted flex flex-col gap-0.5 tabular-nums">
                              <span className={r.status === 'APPROVED' ? 'font-bold text-emerald-700 dark:text-emerald-400' : 'font-bold text-red-700 dark:text-red-400'}>
                                {r.status === 'APPROVED' ? '✓ Approved' : '✕ Rejected'} by {r.action_by_name || 'HOD'} · {formatDateIST(r.action_at || r.updated_at, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true })}
                              </span>
                              {r.action_remarks && (
                                <span className={r.status === 'REJECTED' ? 'text-red-600 dark:text-red-400' : 'italic'}>
                                  {r.status === 'REJECTED' ? `Reason: "${r.action_remarks}"` : `"${r.action_remarks}"`}
                                </span>
                              )}
                            </div>
                          )}
                        </article>
                      );
                    })
                  )}
                </div>
              )}
              <div className={hodViewMode !== 'table' ? 'hidden md:block' : ''}>
              <MobileTableView id="Attendance/AttendanceModule-3" view={hodViewMode} hideToggle={true}><table data-column-resize-managed="true" className="w-full table-fixed border-collapse text-left text-[13px]" style={{ minWidth: grid.minWidth }}>
                <thead>
                  <tr className="bg-canvas border-b border-solid border-line text-muted">
                    <th className="py-2.5 px-2 text-center" style={grid.column('select')}>
                      <input
                        type="checkbox"
                        checked={
                          filteredHodRequests.filter(r => r.status === 'PENDING').length > 0 &&
                          filteredHodRequests.filter(r => r.status === 'PENDING').every(r => selectedHodRequests.has(r.id))
                        }
                        onChange={toggleSelectAllPendingRequests}
                        title="Select / Deselect all pending requests"
                        className="cursor-pointer w-[15px] h-[15px] accent-blue-600"
                      />
                    {grid.handle('select')}</th>
                    <th className="py-2.5 px-2.5 font-semibold" style={grid.column('applied')}>Applied On (IST){grid.handle('applied')}</th>
                    <th className="py-2.5 px-2.5 font-semibold" style={grid.column('employee')}>Employee{grid.handle('employee')}</th>
                    <th className="py-2.5 px-2.5 font-semibold" style={grid.column('date')}>Date of Missing Punch{grid.handle('date')}</th>
                    <th className="py-2.5 px-2.5 font-semibold" style={grid.column('type')}>Missing Type{grid.handle('type')}</th>
                    <th className="py-2.5 px-2.5 font-semibold" style={grid.column('proposed')}>Proposed In / Out Times{grid.handle('proposed')}</th>
                    <th className="py-2.5 px-2.5 font-semibold" style={grid.column('reason')}>Reason & Explanation{grid.handle('reason')}</th>
                    <th className="py-2.5 px-2.5 font-semibold" style={grid.column('status')}>Status{grid.handle('status')}</th>
                    <th className="py-2.5 px-2.5 font-semibold text-right" style={grid.column('decision')}>HOD Action / Decision</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredHodRequests.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="p-10 text-center text-muted">
                        No regularization requests found in <strong>{hodStatusFilter === 'ALL' ? 'All Requests' : hodStatusFilter}</strong>.
                      </td>
                    </tr>
                  ) : (
                    mapRows((r, idx) => {
                      const reqInFormatted = r.requested_in_time ? formatTimeIST(r.requested_in_time) : '—';
                      const reqOutFormatted = r.requested_out_time ? formatTimeIST(r.requested_out_time) : '—';

                      return (
                        <tr key={r.id || idx} className={`border-b border-solid border-line transition-colors hover:bg-view-raised/60 ${selectedHodRequests.has(r.id) ? 'bg-blue-500/8' : (idx % 2 === 1 ? 'bg-view-raised/30' : '')}`}>
                          <td className="py-3 px-2.5 text-center">
                            {r.status === 'PENDING' ? (
                              <input
                                type="checkbox"
                                checked={selectedHodRequests.has(r.id)}
                                onChange={() => toggleSelectHodRequest(r.id)}
                                className="cursor-pointer w-[15px] h-[15px] accent-blue-600"
                              />
                            ) : (
                              <span className="text-muted text-xs">—</span>
                            )}
                          </td>
                          <td className="py-2.5 px-2.5 text-xs text-muted tabular-nums">
                            <div className="font-semibold text-ink">{formatDateIST(r.created_at)}</div>
                            <div className="text-[11px]">{formatTimeIST(r.created_at)} IST</div>
                          </td>
                          <td className="py-2.5 px-2.5 min-w-0">
                            <div className="font-semibold text-ink truncate" title={r.emp_name}>{r.emp_name}</div>
                            <div className="text-xs text-muted truncate" title={`${r.email} • ${r.department || 'General'}`}>{r.email} • {r.department || 'General'}</div>
                          </td>
                          <td className="py-2.5 px-2.5 font-semibold text-ink tabular-nums">
                            {r.attendance_date}
                          </td>
                          <td className="py-2.5 px-2.5">
                            <span className="text-xs px-2 py-0.5 rounded bg-canvas border border-solid border-line font-semibold text-ink">
                              {r.request_type === 'MISSED_IN' ? 'Missed In Time' : (r.request_type === 'MISSED_OUT' ? 'Missed Out Time' : 'Missed Both')}
                            </span>
                          </td>
                          <td className="py-2.5 px-2.5">
                            <div className="flex flex-col gap-0.5 text-xs tabular-nums">
                              {r.request_type !== 'MISSED_OUT' && (
                                <div><strong className="text-emerald-600 dark:text-emerald-400">In:</strong> {reqInFormatted}</div>
                              )}
                              {r.request_type !== 'MISSED_IN' && (
                                <div><strong className="text-red-600 dark:text-red-400">Out:</strong> {reqOutFormatted}</div>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-2.5">
                            <div className="font-semibold text-ink text-xs">{r.reason_type}</div>
                            <div className="text-xs text-muted mt-0.5 leading-snug">
                              "{r.reason_details}"
                            </div>
                          </td>
                          <td className="py-2.5 px-2.5">
                            {r.status === 'PENDING' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-solid border-amber-500/25">
                                <Clock size={12} /> Pending Review
                              </span>
                            )}
                            {r.status === 'APPROVED' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border border-solid border-emerald-500/25">
                                <CheckCircle2 size={12} /> Approved
                              </span>
                            )}
                            {r.status === 'REJECTED' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-red-500/15 text-red-800 dark:text-red-300 border border-solid border-red-500/25">
                                <XCircle size={12} /> Rejected
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-2.5 text-right">
                            {r.status === 'PENDING' ? (
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  disabled={processingAction}
                                  onClick={() => handleSingleApprove(r)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border-0 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 shadow-xs transition-colors whitespace-nowrap"
                                  title="Instant 1-Click Approve & Update Attendance"
                                >
                                  <Check size={13} /> Approve
                                </button>
                                <button
                                  type="button"
                                  disabled={processingAction}
                                  onClick={() => setActionModal({ type: 'REJECT', request: r })}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-solid border-red-500/30 bg-red-500/10 hover:bg-red-500/20 text-red-700 dark:text-red-300 text-xs font-bold cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 transition-colors whitespace-nowrap"
                                  title="Reject request with reason"
                                >
                                  <X size={13} /> Reject
                                </button>
                              </div>
                            ) : r.status === 'APPROVED' ? (
                              <div className="text-right">
                                <div className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                                  ✓ Approved by {r.action_by_name || 'HOD'}
                                </div>
                                <div className="text-[11px] text-muted tabular-nums">
                                  {formatDateIST(r.action_at || r.updated_at, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })}
                                </div>
                                {r.action_remarks && (
                                  <div className="text-[11px] text-muted italic">
                                    "{r.action_remarks}"
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div className="text-right">
                                <div className="text-xs font-bold text-red-700 dark:text-red-400">
                                  ✕ Rejected by {r.action_by_name || 'HOD'}
                                </div>
                                <div className="text-[11px] text-muted tabular-nums">
                                  {formatDateIST(r.action_at || r.updated_at, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })}
                                </div>
                                {r.action_remarks && (
                                  <div className="text-[11px] text-red-600 dark:text-red-400 font-semibold">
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
              </>
                );
              }}
            </AttendanceGrid>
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
        <div className="flex flex-col gap-2">
          
          {/* Bar 2: Single-line UniversalFilterBar (sub-report pills moved to Bar 1) */}
          {teamReportView !== 'LEAVE_LEDGER' && (
            <div className="crm-saas-card p-2 bg-view-surface rounded-xl border border-solid border-line">
              <UniversalFilterBar
                variant="embedded"
                searchValue={teamSearchQuery}
                onSearchChange={setTeamSearchQuery}
                searchPlaceholder="Search Emp ID, name..."
                searchAriaLabel="Search employees"
                filterSheetTitle="Attendance Report Filters"
                moreMenuTitle="Attendance Actions"
                activeFilterCount={
                  (teamMasterDepartment !== 'All' ? 1 : 0) +
                  (attendanceFilterMode !== 'ALL' ? 1 : 0) +
                  (teamReportView === 'DAILY' && teamDatePreset !== 'today' ? 1 : 0) +
                  (teamReportView === 'MONTHLY_TIMESHEET' && timesheetEmployeeFilter !== 'ALL' ? 1 : 0) +
                  (teamReportView !== 'DAILY' && matrixPeriodType !== 'FULL_MONTH' ? 1 : 0) +
                  (teamReportView !== 'DAILY' && adjustLeavesInReport === false ? 1 : 0)
                }
                onReset={() => {
                  setTeamSearchQuery('');
                  setTeamMasterDepartment('All');
                  setAttendanceFilterMode('ALL');
                  if (teamReportView === 'DAILY') {
                    setTeamDatePreset('today');
                  }
                  if (teamReportView === 'MONTHLY_TIMESHEET') setTimesheetEmployeeFilter('ALL');
                  if (teamReportView !== 'DAILY') {
                    setMatrixPeriodType('FULL_MONTH');
                    setAdjustLeavesInReport(true);
                  }
                }}
                filters={
                  <>
                    {teamReportView === 'DAILY' ? (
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
                      <>
                        <select
                          aria-label="Month"
                          className={UFB_SELECT_CLASS}
                          value={matrixMonth}
                          onChange={(e) => setMatrixMonth(parseInt(e.target.value, 10))}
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
                          aria-label="Year"
                          className={UFB_SELECT_CLASS}
                          value={matrixYear}
                          onChange={(e) => setMatrixYear(parseInt(e.target.value, 10))}
                        >
                          {[2024, 2025, 2026, 2027].map(y => (
                            <option key={y} value={y}>{y}</option>
                          ))}
                        </select>
                      </>
                    )}

                    <select
                      aria-label="Department filter"
                      className={UFB_SELECT_CLASS}
                      value={teamMasterDepartment}
                      onChange={(e) => setTeamMasterDepartment(e.target.value)}
                    >
                      {availableDepartments.map(dept => (
                        <option key={dept} value={dept}>
                          {dept === 'All' ? 'All Departments' : dept}
                        </option>
                      ))}
                    </select>

                    <select
                      aria-label="Attendance status filter"
                      value={attendanceFilterMode}
                      onChange={(e) => setAttendanceFilterMode(e.target.value)}
                      className={`${UFB_SELECT_CLASS} ${
                        attendanceFilterMode === 'ACTIVE_PUNCH_ONLY'
                          ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-800 dark:text-emerald-300 font-bold'
                          : attendanceFilterMode === 'NO_PUNCH_ONLY'
                            ? 'border-red-500/40 bg-red-500/12 text-red-800 dark:text-red-300 font-bold'
                            : ''
                      }`}
                      title="Attendance Status (All Employees, Only Punched, or Zero Punch)"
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

                    {teamReportView !== 'DAILY' && (
                      <>
                        <select
                          aria-label="Attendance calculation period"
                          value={matrixPeriodType}
                          onChange={(e) => setMatrixPeriodType(e.target.value)}
                          className={`${UFB_SELECT_CLASS} ${
                            matrixPeriodType !== 'FULL_MONTH'
                              ? 'border-accent bg-accent/10 text-accent font-bold'
                              : ''
                          }`}
                          title="Attendance Calculation Period: 1 to 15th, Full Month, 16th to End, or Custom Day Range"
                        >
                          <option value="FULL_MONTH">📅 Full Month (1st - {new Date(matrixYear, matrixMonth, 0).getDate()}th)</option>
                          <option value="FIRST_HALF">📅 1st to 15th (1-15 Cycle)</option>
                          <option value="SECOND_HALF">📅 16th to End (16 - {new Date(matrixYear, matrixMonth, 0).getDate()}th)</option>
                          <option value="TILL_TODAY">📅 1st to Today (1 - {new Date().getDate()}th)</option>
                          <option value="CUSTOM_DAYS">⚙️ Custom Days (Range)</option>
                        </select>

                        {matrixPeriodType === 'CUSTOM_DAYS' && (
                          <div className="inline-flex items-center gap-1.5 bg-canvas px-2 py-1.5 rounded-lg border border-solid border-line text-xs shrink-0">
                            <span className="text-muted">Day</span>
                            <input
                              className="crm-saas-input w-12 p-1 rounded-md border border-solid border-line bg-surface text-ink text-center text-xs tabular-nums"
                              type="number"
                              min="1"
                              max={new Date(matrixYear, matrixMonth, 0).getDate()}
                              value={matrixCustomStartDay}
                              onChange={(e) => setMatrixCustomStartDay(Math.max(1, parseInt(e.target.value, 10) || 1))}
                            />
                            <span className="text-muted">to</span>
                            <input
                              className="crm-saas-input w-12 p-1 rounded-md border border-solid border-line bg-surface text-ink text-center text-xs tabular-nums"
                              type="number"
                              min="1"
                              max={new Date(matrixYear, matrixMonth, 0).getDate()}
                              value={matrixCustomEndDay}
                              onChange={(e) => setMatrixCustomEndDay(Math.min(new Date(matrixYear, matrixMonth, 0).getDate(), parseInt(e.target.value, 10) || 15))}
                            />
                          </div>
                        )}

                        <button
                          type="button"
                          onClick={() => setAdjustLeavesInReport(!adjustLeavesInReport)}
                          className={`h-9 shrink-0 flex items-center justify-center gap-1.5 px-2.5 rounded-lg border border-solid text-xs font-bold whitespace-nowrap cursor-pointer transition-colors ${
                            adjustLeavesInReport
                              ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-800 dark:text-emerald-300'
                              : 'border-line bg-canvas text-muted hover:text-ink'
                          }`}
                          title="Toggle whether approved employee leaves count as Paid working days in Salary"
                        >
                          <Calendar size={13} />
                          <span>Leaves: <strong>{adjustLeavesInReport ? '🟢 Paid Adjusted' : '⚪ Raw'}</strong></span>
                        </button>

                        {teamReportView === 'MONTHLY_TIMESHEET' && (
                          <select
                            aria-label="Employee filter"
                            value={timesheetEmployeeFilter}
                            onChange={(e) => setTimesheetEmployeeFilter(e.target.value)}
                            className={`${UFB_SELECT_CLASS} ${
                              timesheetEmployeeFilter !== 'ALL' ? 'border-accent bg-accent/10 text-accent font-bold' : ''
                            }`}
                            title="Employee Selection (Choose staff to focus timesheet)"
                          >
                            <option value="ALL">👤 Employee: All Staff ({filteredMatrixRows.length})</option>
                            {filteredMatrixRows.map(emp => (
                              <option key={emp.email || emp.emp_id} value={emp.email || emp.emp_id}>
                                {emp.emp_id ? `${emp.emp_id} - ${emp.emp_name}` : emp.emp_name}
                              </option>
                            ))}
                          </select>
                        )}
                      </>
                    )}
                  </>
                }
                moreFilters={null}
                actions={
                  <ExportSplitButton
                    onExportExcel={
                      teamReportView === 'DAILY'
                        ? handleExportExcel
                        : (teamReportView === 'MONTHLY_TIMESHEET'
                          ? handleExportMonthlyTimesheetExcel
                          : handleExportMonthlyMatrixExcel)
                    }
                    onExportCsv={
                      teamReportView === 'DAILY'
                        ? handleExportCSV
                        : (teamReportView === 'MONTHLY_TIMESHEET'
                          ? handleExportMonthlyTimesheetCSV
                          : handleExportMonthlyMatrixCSV)
                    }
                    label="Export"
                    size="sm"
                  />
                }
                mobileMoreItems={canExportDataPower ? [
                  {
                    key: 'export_attendance_excel',
                    label: teamReportView === 'DAILY'
                      ? (teamStartDate !== teamEndDate ? 'Export Range Excel' : 'Export Daily Excel')
                      : (teamReportView === 'MONTHLY_TIMESHEET' ? 'Export Timesheet Excel' : 'Export Monthly Excel'),
                    icon: FileSpreadsheet,
                    onClick: teamReportView === 'DAILY'
                      ? handleExportExcel
                      : (teamReportView === 'MONTHLY_TIMESHEET' ? handleExportMonthlyTimesheetExcel : handleExportMonthlyMatrixExcel)
                  },
                  {
                    key: 'export_attendance_csv',
                    label: teamReportView === 'DAILY'
                      ? (teamStartDate !== teamEndDate ? 'Export Range CSV' : 'Export Daily CSV')
                      : (teamReportView === 'MONTHLY_TIMESHEET' ? 'Export Timesheet CSV' : 'Export Monthly CSV'),
                    icon: Download,
                    onClick: teamReportView === 'DAILY'
                      ? handleExportCSV
                      : (teamReportView === 'MONTHLY_TIMESHEET' ? handleExportMonthlyTimesheetCSV : handleExportMonthlyMatrixCSV)
                  }
                ] : []}
                primaryAction={(isAdmin || isHodOrManager) ? {
                  label: 'Add Manual Attendance',
                  mobileLabel: 'Manual',
                  onClick: () => handleOpenDirectCorrectionModal(null),
                  title: 'Add Manual Attendance / Direct Correction for Any Employee'
                } : null}
              />
            </div>
          )}

          {/* ========================================================================= */}
          {/* VIEW 1: DAILY / RANGE VIEW */}
          {/* ========================================================================= */}
          {teamReportView === 'DAILY' && (
            <>
              {/* Summary KPIs (Compact 9-card executive strip) */}
              <div className={`flex flex-nowrap overflow-x-auto no-scrollbar md:grid md:grid-cols-9 gap-1.5 lux-stagger ${attendanceStyles.metricStrip}`}>
                <ExecutiveKpiCard
                  label={teamStartDate !== teamEndDate ? 'Records' : 'Total'}
                  value={teamStartDate !== teamEndDate ? teamFilteredSummary.totalRecords : teamFilteredSummary.totalEmployees}
                  icon={Users}
                  tone="indigo"
                  compact
                  className="shrink-0 w-[90px] md:w-auto"
                />
                <ExecutiveKpiCard label="Present" value={teamFilteredSummary.totalPresent} icon={CheckCircle2} tone="emerald" compact className="shrink-0 w-[90px] md:w-auto" />
                <ExecutiveKpiCard label="Late In" value={teamFilteredSummary.totalLate} icon={AlertTriangle} tone="amber" compact className="shrink-0 w-[90px] md:w-auto" />
                <ExecutiveKpiCard label="Half Day" value={teamFilteredSummary.totalHalfDay} icon={Clock} tone="orange" compact className="shrink-0 w-[90px] md:w-auto" />
                <ExecutiveKpiCard label="Absent" value={teamFilteredSummary.totalAbsent} icon={XCircle} tone="rose" compact className="shrink-0 w-[90px] md:w-auto" />
                <ExecutiveKpiCard label="Week Off" value={teamFilteredSummary.totalWeekOff} icon={Calendar} tone="violet" compact className="shrink-0 w-[90px] md:w-auto" />
                <ExecutiveKpiCard label="Reg" value={teamFilteredSummary.totalRegularized} icon={ShieldCheck} tone="indigo" compact className="shrink-0 w-[90px] md:w-auto" />
                <ExecutiveKpiCard label="LWP" value={teamFilteredSummary.totalLwp || 0} icon={AlertCircle} tone="amber" compact className="shrink-0 w-[90px] md:w-auto" />
                <ExecutiveKpiCard label="CPL" value={teamFilteredSummary.totalCpl || 0} icon={Award} tone="teal" compact className="shrink-0 w-[90px] md:w-auto" />
              </div>

              {/* Master Team Attendance Table (Desktop) + Compact Native-Style Cards (Mobile) */}
              <div className="md:crm-saas-card md:p-3 md:bg-view-surface md:rounded-2xl md:border md:border-solid md:border-line">
                <AttendancePage
                  plainMobile={teamViewMode !== 'table'}
                  rows={filteredTeamRecords} filters={[teamSearchQuery, teamMasterDepartment, teamStartDate, teamEndDate, attendanceFilterMode]}>
                  {mapRows => (
                  <>
                  {teamViewMode !== 'table' && (
                    <div className="md:hidden flex flex-col gap-2">
                      {filteredTeamRecords.length === 0 ? (
                        <div className="crm-saas-card p-6 text-center text-xs text-muted bg-view-surface rounded-xl border border-solid border-line">
                          No records found for {teamStartDate === teamEndDate ? teamStartDate : `${teamStartDate} to ${teamEndDate}`}.
                        </div>
                      ) : (
                        mapRows((r, idx) => {
                          const cardKey = r.id || `${r.email}_${r.attendance_date}_${idx}`;
                          const isExpanded = expandedDailyCardKey === cardKey;
                          const cleanCode = String(r.emp_code || '').trim();
                          const rawName = String(r.emp_name || r.email?.split('@')[0] || '—').trim();
                          const displayName = cleanCode
                            ? rawName.replace(new RegExp(`\\s*[-–]\\s*${cleanCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`), '').trim() || rawName
                            : rawName;
                          const outFallback = r.attendance_date === getTodayDateString()
                            ? (r.in_time ? 'Working...' : '—')
                            : (r.in_time ? 'Missed Out' : '—');
                          const gs = r.gps_discipline_status;
                          const offMins = Number(r.gps_off_minutes) || 0;
                          const info = trackingSummary[r.id];
                          let trackChip = null;
                          if (info && gs !== 'EXEMPT' && gs !== 'DISABLED' && gs !== 'AUTO_PUNCHED_OUT') {
                            const warn = info.review === 'PENDING' || info.stage > 0 || offMins > 0;
                            const label = info.review === 'PENDING'
                              ? `Review · GPS ${trackingFlag(info.gps)}`
                              : `${info.gap == null ? (r.out_time ? 'Closed' : 'Live') : `Gap ${info.gap}m`} · GPS ${trackingFlag(info.gps)}`;
                            trackChip = (
                              <span className={`inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-semibold border border-solid ${
                                warn
                                  ? 'bg-amber-500/12 text-amber-800 dark:text-amber-300 border-amber-500/30'
                                  : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
                              }`}>
                                {label}
                              </span>
                            );
                          } else if (gs === 'AUTO_PUNCHED_OUT') {
                            trackChip = <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-red-600 text-white">Auto-Out {offMins}m</span>;
                          } else if (gs === 'FINAL_TIMER' || gs === 'APPROVAL_REQUIRED') {
                            trackChip = <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-red-500/12 text-red-700 dark:text-red-300 border border-solid border-red-500/30">GPS OFF {offMins}m</span>;
                          } else if (gs === 'WARNING') {
                            trackChip = <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/12 text-amber-800 dark:text-amber-300 border border-solid border-amber-500/30">GPS Warn {offMins}m</span>;
                          } else if (gs === 'EXEMPT') {
                            trackChip = <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-canvas text-muted border border-solid border-line">Exempt</span>;
                          }
                          const showHistory = Boolean(r.in_time && r.id && r.tracking_policy === 'LIVE_TRACKING');

                          return (
                            <article key={cardKey} className="crm-saas-card bg-view-surface rounded-xl border border-solid border-line p-2.5 flex flex-col gap-2">
                              {/* Row 1: Name + ID + Status */}
                              <div className="flex items-start justify-between gap-2 min-w-0">
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="text-[13px] font-bold text-ink truncate">{displayName}</span>
                                    {cleanCode && (
                                      <span className="shrink-0 px-1.5 py-0.5 rounded bg-accent/10 text-accent font-mono text-[10px] font-bold tabular-nums">
                                        {cleanCode}
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[10.5px] text-muted truncate mt-0.5">
                                    {r.department || 'General'}{teamStartDate !== teamEndDate && r.attendance_date ? ` · ${r.attendance_date}` : ''}
                                  </div>
                                </div>
                                <div className="shrink-0 flex flex-col items-end gap-1">
                                  {renderStatusBadge(r.status, r.is_regularized, r.remarks)}
                                  {renderShortLeaveBadge(r)}
                                </div>
                              </div>

                              {/* Row 2: Compact 3-col IN / OUT / HRS strip */}
                              <div className="grid grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_auto] gap-2 items-center bg-canvas rounded-lg border border-solid border-line px-2 py-1.5 text-[11.5px] tabular-nums">
                                <div className="min-w-0">
                                  <div className="text-[9.5px] font-bold uppercase tracking-wide text-muted leading-none mb-0.5">In</div>
                                  <div className={`${r.in_time ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-muted'}`}>
                                    {renderCompactPunchCell(r.in_time, r.in_location, r.geofence_checks, 'IN', '—')}
                                  </div>
                                </div>
                                <div className="min-w-0">
                                  <div className="text-[9.5px] font-bold uppercase tracking-wide text-muted leading-none mb-0.5">Out</div>
                                  <div className={`${r.out_time ? 'text-red-600 dark:text-red-400 font-semibold' : 'text-muted'}`}>
                                    {renderCompactPunchCell(r.out_time, r.out_location, r.geofence_checks, 'OUT', outFallback)}
                                  </div>
                                </div>
                                <div className="text-right shrink-0 pl-1 border-l border-solid border-line">
                                  <div className="text-[9.5px] font-bold uppercase tracking-wide text-muted leading-none mb-0.5">Hrs</div>
                                  <div className="font-bold text-accent whitespace-nowrap">{formatMinutesToHours(r.total_working_minutes)}</div>
                                </div>
                              </div>

                              {/* Row 3: Compact Footer (Tracking + History + Details + Sahi Karein) */}
                              <div className="flex items-center justify-between gap-1.5 flex-wrap">
                                <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                                  {trackChip}
                                  {showHistory && (
                                    <button
                                      type="button"
                                      onClick={() => setTrackingRow(r)}
                                      className="inline-flex items-center px-2 py-0.5 rounded-full border-0 bg-accent/10 text-accent text-[10.5px] font-semibold cursor-pointer whitespace-nowrap"
                                    >
                                      History
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => setExpandedDailyCardKey(isExpanded ? null : cardKey)}
                                    className="inline-flex items-center px-1.5 py-0.5 rounded-md border-0 bg-transparent text-muted hover:text-ink text-[10.5px] font-semibold cursor-pointer whitespace-nowrap"
                                  >
                                    {isExpanded ? 'Less ▴' : 'Info ▾'}
                                  </button>
                                </div>
                                {(isAdmin || isHodOrManager) && (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenDirectCorrectionModal(r)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-solid border-accent/40 bg-accent/10 text-accent text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0 ml-auto"
                                  >
                                    <Edit2 size={11} /> Sahi Karein
                                  </button>
                                )}
                              </div>

                              {/* Expandable Secondary Details */}
                              {isExpanded && (
                                <div className="pt-1.5 border-t border-dashed border-line grid grid-cols-1 gap-1 text-[11px] text-muted">
                                  <div className="truncate"><strong className="text-ink">Email:</strong> {r.email || '—'}</div>
                                  <div><strong className="text-ink">Regularized:</strong> {r.is_regularized ? 'Yes (HOD Approved)' : 'No'}</div>
                                  {r.in_location && <div className="break-words"><strong className="text-ink">In Loc:</strong> {r.in_location}</div>}
                                  {r.out_location && <div className="break-words"><strong className="text-ink">Out Loc:</strong> {r.out_location}</div>}
                                </div>
                              )}
                            </article>
                          );
                        })
                      )}
                    </div>
                  )}
                  <div className={teamViewMode !== 'table' ? 'hidden md:block' : ''}>
                  <MobileTableView
                    id="Attendance/AttendanceModule-4"
                    view={teamViewMode}
                    hideToggle={true}
                    summaryKeys={['in_time', 'out_time', 'duration', 'gps']}
                    keepSummaryOrder={true}
                  ><table data-column-resize-managed="true" className="w-full table-fixed border-collapse text-left text-[13px]" style={{ minWidth: Object.keys(ATTENDANCE_TEAM_DEFAULT_COL_WIDTHS).filter(key => (key !== 'date' || teamStartDate !== teamEndDate) && (key !== 'actions' || isAdmin || isHodOrManager)).reduce((sum, key) => sum + teamColWidths[key], 0) }}>
                    <thead>
                      <tr className="bg-canvas border-b border-solid border-line text-muted">
                        <th className="py-2.5 px-3 font-semibold relative box-border align-middle" style={{ width: `${teamColWidths.emp_code}px` }}>
                          <div className="flex items-center justify-between pr-2">
                            <span className="whitespace-nowrap leading-snug text-xs">Emp ID</span>
                          </div>
                          <ColumnResizer colKey="emp_code" isResizing={teamResizingCol === 'emp_code'} onResizeStart={handleTeamResizeStart} onReset={resetTeamColWidth} />
                        </th>
                        <th className="py-2.5 px-3 font-semibold relative box-border align-middle" style={{ width: `${teamColWidths.emp_name}px` }}>
                          <div className="flex items-center justify-between pr-2">
                            <span className="whitespace-normal break-words leading-snug text-xs">Employee Name</span>
                          </div>
                          <ColumnResizer colKey="emp_name" isResizing={teamResizingCol === 'emp_name'} onResizeStart={handleTeamResizeStart} onReset={resetTeamColWidth} />
                        </th>
                        {teamStartDate !== teamEndDate && (
                          <th className="py-2.5 px-3 font-semibold relative box-border align-middle" style={{ width: `${teamColWidths.date}px` }}>
                            <div className="flex items-center justify-between pr-2">
                              <span className="whitespace-normal break-words leading-snug text-xs">Date</span>
                            </div>
                            <ColumnResizer colKey="date" isResizing={teamResizingCol === 'date'} onResizeStart={handleTeamResizeStart} onReset={resetTeamColWidth} />
                          </th>
                        )}
                        <th className="py-2.5 px-3 font-semibold relative box-border align-middle" style={{ width: `${teamColWidths.email}px` }}>
                          <div className="flex items-center justify-between pr-2">
                            <span className="whitespace-normal break-words leading-snug text-xs">Email</span>
                          </div>
                          <ColumnResizer colKey="email" isResizing={teamResizingCol === 'email'} onResizeStart={handleTeamResizeStart} onReset={resetTeamColWidth} />
                        </th>
                        <th className="py-2.5 px-3 font-semibold relative box-border align-middle" style={{ width: `${teamColWidths.department}px` }}>
                          <div className="flex items-center justify-between pr-2">
                            <span className="whitespace-normal break-words leading-snug text-xs">Department</span>
                          </div>
                          <ColumnResizer colKey="department" isResizing={teamResizingCol === 'department'} onResizeStart={handleTeamResizeStart} onReset={resetTeamColWidth} />
                        </th>
                        <th className="py-2.5 px-3 font-semibold relative box-border align-middle" style={{ width: `${teamColWidths.in_time}px` }}>
                          <div className="flex items-center justify-between pr-2">
                            <span className="whitespace-normal break-words leading-snug text-xs">Punch In</span>
                          </div>
                          <ColumnResizer colKey="in_time" isResizing={teamResizingCol === 'in_time'} onResizeStart={handleTeamResizeStart} onReset={resetTeamColWidth} />
                        </th>
                        <th className="py-2.5 px-3 font-semibold relative box-border align-middle" style={{ width: `${teamColWidths.out_time}px` }}>
                          <div className="flex items-center justify-between pr-2">
                            <span className="whitespace-normal break-words leading-snug text-xs">Punch Out</span>
                          </div>
                          <ColumnResizer colKey="out_time" isResizing={teamResizingCol === 'out_time'} onResizeStart={handleTeamResizeStart} onReset={resetTeamColWidth} />
                        </th>
                        <th className="py-2.5 px-3 font-semibold relative box-border align-middle" style={{ width: `${teamColWidths.duration}px` }}>
                          <div className="flex items-center justify-between pr-2">
                            <span className="whitespace-normal break-words leading-snug text-xs">Duration</span>
                          </div>
                          <ColumnResizer colKey="duration" isResizing={teamResizingCol === 'duration'} onResizeStart={handleTeamResizeStart} onReset={resetTeamColWidth} />
                        </th>
                        <th className="py-2.5 px-3 font-semibold relative box-border align-middle" style={{ width: `${teamColWidths.status}px` }}>
                          <div className="flex items-center justify-between pr-2">
                            <span className="whitespace-normal break-words leading-snug text-xs">Status</span>
                          </div>
                          <ColumnResizer colKey="status" isResizing={teamResizingCol === 'status'} onResizeStart={handleTeamResizeStart} onReset={resetTeamColWidth} />
                        </th>
                        <th className="py-2.5 px-3 font-semibold relative box-border align-middle" style={{ width: `${teamColWidths.gps}px` }}>
                          <div className="flex items-center justify-between pr-2">
                            <span className="whitespace-normal leading-snug text-xs">GPS / Tracking</span>
                          </div>
                          <ColumnResizer colKey="gps" isResizing={teamResizingCol === 'gps'} onResizeStart={handleTeamResizeStart} onReset={resetTeamColWidth} />
                        </th>
                        <th className="min-w-[105px] py-2.5 px-3 font-semibold relative box-border align-middle" style={{ width: !(isAdmin || isHodOrManager) ? undefined : `${teamColWidths.regularization}px` }}>
                          <div className="flex items-center justify-between pr-2">
                            <span className="whitespace-normal break-words leading-snug text-xs">Regularization</span>
                          </div>
                          {(isAdmin || isHodOrManager) && <ColumnResizer colKey="regularization" isResizing={teamResizingCol === 'regularization'} onResizeStart={handleTeamResizeStart} onReset={resetTeamColWidth} />}
                        </th>
                        {(isAdmin || isHodOrManager) && (
                          <th className="min-w-[110px] py-2.5 px-3 font-semibold relative box-border align-middle text-center">
                            <div className="flex items-center justify-center pr-2">
                              <span className="whitespace-normal break-words leading-snug text-xs">Action</span>
                            </div>
                          </th>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {filteredTeamRecords.length === 0 ? (
                        <tr>
                          <td colSpan={(teamStartDate !== teamEndDate ? 11 : 10) + ((isAdmin || isHodOrManager) ? 1 : 0)} className="p-10 text-center text-muted">
                            No records found for {teamStartDate === teamEndDate ? teamStartDate : `${teamStartDate} to ${teamEndDate}`}.
                          </td>
                        </tr>
                      ) : (
                        mapRows((r, idx) => (
                          <tr key={r.id || `${r.email}_${r.attendance_date}_${idx}`} className={`border-b border-solid border-line transition-colors hover:bg-view-raised/60 ${idx % 2 === 1 ? 'bg-view-raised/30' : ''}`}>
                            <td key="emp_code" className="py-3 px-4 font-bold text-accent font-mono text-[13px] box-border whitespace-nowrap tabular-nums max-md:overflow-visible max-md:text-clip overflow-hidden text-ellipsis align-top" style={{ width: `${teamColWidths.emp_code}px` }} title={r.emp_code || '—'}>
                              {r.emp_code || '—'}
                            </td>
                            <td key="emp_name" className="py-3 px-4 font-semibold text-ink box-border break-words whitespace-normal leading-snug align-top" style={{ width: `${teamColWidths.emp_name}px` }} title={r.emp_name}>
                              {r.emp_name}
                            </td>
                            {teamStartDate !== teamEndDate && (
                              <td key="date" className="py-3 px-4 font-semibold text-accent whitespace-nowrap box-border align-top tabular-nums" style={{ width: `${teamColWidths.date}px` }} title={r.attendance_date}>
                                {r.attendance_date}
                              </td>
                            )}
                            <td key="email" className="py-3 px-4 text-muted box-border break-words whitespace-normal leading-snug align-top" style={{ width: `${teamColWidths.email}px` }} title={r.email}>
                              {r.email}
                            </td>
                            <td key="department" className="py-3 px-4 text-muted box-border break-words whitespace-normal leading-snug align-top" style={{ width: `${teamColWidths.department}px` }} title={r.department || 'General'}>
                              {r.department || 'General'}
                            </td>
                            <td key="in_time" className={`py-3 px-2.5 box-border align-top tabular-nums whitespace-nowrap ${r.in_time ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-muted font-normal'}`} style={{ width: `${teamColWidths.in_time}px` }}>
                              {renderCompactPunchCell(r.in_time, r.in_location, r.geofence_checks, 'IN', '—')}
                            </td>
                            <td key="out_time" className={`py-3 px-2.5 box-border align-top tabular-nums whitespace-nowrap ${r.out_time ? 'text-red-600 dark:text-red-400 font-semibold' : 'text-muted font-normal'}`} style={{ width: `${teamColWidths.out_time}px` }}>
                              {renderCompactPunchCell(
                                r.out_time,
                                r.out_location,
                                r.geofence_checks,
                                'OUT',
                                r.attendance_date === getTodayDateString() ? (r.in_time ? 'Working...' : '—') : (r.in_time ? 'Missed Out' : '—')
                              )}
                            </td>
                            <td key="duration" className="py-3 px-4 font-semibold text-accent whitespace-nowrap box-border align-top tabular-nums" style={{ width: `${teamColWidths.duration}px` }} title={formatMinutesToHours(r.total_working_minutes)}>
                              {formatMinutesToHours(r.total_working_minutes)}
                            </td>
                            <td key="status" className="py-3 px-4 box-border align-top" style={{ width: `${teamColWidths.status}px` }}>
                              <div className="flex flex-col gap-1 items-start">
                                {renderStatusBadge(r.status, r.is_regularized, r.remarks)}
                                {renderShortLeaveBadge(r)}
                              </div>
                            </td>
                            <td key="gps" className="py-3 px-2.5 box-border align-top whitespace-nowrap" style={{ width: `${teamColWidths.gps}px` }}>
                              {(() => {
                                const gs = r.gps_discipline_status;
                                const offMins = Number(r.gps_off_minutes) || 0;
                                const offCnt = Number(r.gps_off_count) || 0;
                                const info = trackingSummary[r.id];
                                if (info && gs !== 'EXEMPT' && gs !== 'DISABLED' && gs !== 'AUTO_PUNCHED_OUT') {
                                  const review = info.review === 'PENDING';
                                  return (
                                    <div className="text-[11px] whitespace-normal flex flex-col gap-0.5">
                                      <strong className={review || info.stage || offMins ? 'text-amber-600' : 'text-ink'}>
                                        {review ? 'Review pending' : info.review || (info.gap == null ? (r.out_time ? 'Closed' : 'Unknown') : 'Gap ' + info.gap + 'm')}
                                      </strong>
                                      <span>GPS {trackingFlag(info.gps)} · {offMins}m ({offCnt}x)</span>
                                      <span className="text-muted">{info.network || 'Net unknown'} · {trackingTime(info.lastFix)}</span>
                                      {info.stage > 0 && <span>{info.stage === 5 ? 'Review' : 'Alert ' + info.stage + '/4'}</span>}
                                    </div>
                                  );
                                }
                                if (!gs || gs === 'OFFICE' || gs === 'DISABLED') {
                                  return <span className="text-muted text-xs">—</span>;
                                }
                                if (gs === 'EXEMPT') {
                                  return <span className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-canvas text-muted border border-solid border-line">Exempt</span>;
                                }
                                if (gs === 'AUTO_PUNCHED_OUT') {
                                  return (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-red-600 text-white" title={`Auto Punch-Out: GPS OFF ${offMins}m (${offCnt}x)`}>
                                      ⛔ Auto-Out ({offMins}m)
                                    </span>
                                  );
                                }
                                if (gs === 'FINAL_TIMER' || gs === 'APPROVAL_REQUIRED') {
                                  return (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-red-500/15 text-red-700 dark:text-red-300 border border-solid border-red-500/30" title={`GPS Violation: ${offMins}m OFF (${offCnt}x)`}>
                                      🔴 {offMins}m ({offCnt}x)
                                    </span>
                                  );
                                }
                                if (gs === 'WARNING') {
                                  return (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-solid border-amber-500/30" title={`GPS Warning: ${offMins}m OFF (${offCnt}x)`}>
                                      🟡 {offMins}m ({offCnt}x)
                                    </span>
                                  );
                                }
                                return (
                                  <div className="flex flex-col gap-0.5 items-start">
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-solid border-emerald-500/25">
                                      GPS OFF {offMins}m · Net unknown
                                    </span>
                                    {r.gps_has_offline && (
                                      <span className="text-[10px] text-muted">Net Offline</span>
                                    )}
                                  </div>
                                );
                              })()}
                              {r.in_time && r.id && r.tracking_policy === 'LIVE_TRACKING' &&
                                <button type="button" className="inline-flex items-center px-2 py-0.5 rounded-full border-0 bg-accent/10 hover:bg-accent/15 cursor-pointer text-accent text-[11px] font-semibold mt-1"
                                  onClick={() => setTrackingRow(r)}>View history</button>}
                            </td>
                            <td key="regularization" className="py-3 px-4 text-xs text-muted box-border break-words whitespace-normal leading-snug align-top" style={{ width: `${teamColWidths.regularization}px` }} title={r.is_regularized ? 'Yes (HOD Approved)' : 'No'}>
                              {r.is_regularized ? 'Yes (HOD Approved)' : 'No'}
                            </td>
                            {(isAdmin || isHodOrManager) && (
                              <td key="actions" className="py-2.5 px-3 text-center align-middle box-border" style={{ width: `${teamColWidths.actions || 120}px` }}>
                                <button
                                  type="button"
                                  onClick={() => handleOpenDirectCorrectionModal(r)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-solid border-accent bg-accent/10 hover:bg-accent/15 text-accent text-xs font-semibold cursor-pointer transition-colors"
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
                  </>
                   )}
                </AttendancePage>
              </div>
            </>
          )}

          {/* VIEW 3: TEAM LEAVE BALANCES & AUDIT LEDGER REPORT */}
          {teamReportView === 'LEAVE_LEDGER' && (
            <div className="flex flex-col gap-2.5">
              {leaveReportError && <div role="alert" className="p-3 text-amber-800 dark:text-amber-300 bg-amber-500/12 border border-solid border-amber-500/25 rounded-lg text-xs font-medium">{leaveReportError}</div>}

              {/* Bar 2: Global Universal Search & Filter Bar (Leave Ledger) */}
              <div className="crm-saas-card p-2 bg-view-surface rounded-xl border border-solid border-line">
                <UniversalFilterBar
                  variant="embedded"
                  searchValue={leaveReportSearch}
                  onSearchChange={setLeaveReportSearch}
                  searchPlaceholder="Search employee or code..."
                  searchAriaLabel="Search leave ledger"
                  filterSheetTitle="Leave Ledger Filters"
                  moreMenuTitle="Export Leave Reports"
                  activeFilterCount={leaveReportDept !== 'All' ? 1 : 0}
                  onReset={() => { setLeaveReportSearch(''); setLeaveReportDept('All'); }}
                  filters={
                    <select
                      aria-label="Leave ledger department"
                      className={UFB_SELECT_CLASS}
                      value={leaveReportDept}
                      onChange={(e) => setLeaveReportDept(e.target.value)}
                    >
                      <option value="All">All Departments</option>
                      {availableDepartments.map(d => (
                        <option key={d} value={d}>{d}</option>
                      ))}
                    </select>
                  }
                  actions={
                    <>
                      <ExportSplitButton
                        onExportExcel={handleExportLeaveRosterExcel}
                        onExportCsv={handleExportLeaveRosterCSV}
                        label="Export Balances"
                        size="sm"
                      />
                      <ExportSplitButton
                        onExportExcel={handleExportLeaveHistoryExcel}
                        onExportCsv={handleExportLeaveHistoryCSV}
                        label="Export Audit"
                        size="sm"
                      />
                    </>
                  }
                  mobileMoreItems={canExportDataPower ? [
                    { key: 'export_balances_excel', label: 'Export Balances Excel', icon: FileSpreadsheet, onClick: handleExportLeaveRosterExcel },
                    { key: 'export_balances_csv', label: 'Export Balances CSV', icon: Download, onClick: handleExportLeaveRosterCSV },
                    { key: 'export_audit_excel', label: 'Export Audit Excel', icon: FileSpreadsheet, onClick: handleExportLeaveHistoryExcel },
                    { key: 'export_audit_csv', label: 'Export Audit CSV', icon: Download, onClick: handleExportLeaveHistoryCSV }
                  ] : []}
                />
              </div>

              {/* KPI Summary Strip */}
              <div className={`grid grid-cols-2 md:grid-cols-4 gap-1.5 lux-stagger ${attendanceStyles.metricStrip}`}>
                <ExecutiveKpiCard label="Total Employees" value={teamLeaveReportData?.kpis?.totalEmployees ?? 0} icon={Users} tone="indigo" compact />
                <ExecutiveKpiCard label="Leaves Availed" value={teamLeaveReportData?.kpis?.totalLeavesTaken ?? 0} valueSuffix="d" icon={Calendar} tone="emerald" compact />
                <ExecutiveKpiCard label="Pending Approvals" value={teamLeaveReportData?.kpis?.pendingApprovals ?? 0} icon={Clock} tone="amber" compact />
                <ExecutiveKpiCard label="Active CPL Pool" value={teamLeaveReportData?.kpis?.activeCplPool ?? 0} valueSuffix="d" icon={Award} tone="violet" compact />
              </div>

              {/* Table 1: All-Employee Leave Balance Ledger */}
              <div className="crm-saas-card p-2.5 sm:p-3 bg-view-surface rounded-2xl border border-solid border-line">
                <div data-panel-toolbar="" className="flex items-center justify-between flex-wrap gap-2 mb-4">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Users size={18} className="text-accent" />
                    <h3 className="text-base font-bold m-0 text-ink">All-Employee Leave Balances Ledger</h3>
                    <span className="text-[11px] text-muted bg-canvas px-2 py-0.5 rounded-md border border-solid border-line">Annual Quota vs Balance</span>
                  </div>
                  <div className="flex items-center gap-3 ml-auto shrink-0">
                    <span className="text-xs text-muted tabular-nums">
                      Total: {teamLeaveReportData?.roster?.length || 0} employees
                    </span>
                  </div>
                </div>

                <AttendanceGrid id="balances" widths={{ employee: 220, department: 150, joined: 175, cl: 145, sl: 145, el: 145, cpl: 145, lwp: 95, taken: 145, actions: 135 }}
                  rows={(teamLeaveReportData?.roster || [])
                            .filter(r => {
                              if (!leaveReportSearch.trim()) return true;
                              const q = leaveReportSearch.toLowerCase().trim();
                              return (
                                (r.empName && r.empName.toLowerCase().includes(q)) ||
                                (r.empCode && r.empCode.toLowerCase().includes(q)) ||
                                (r.email && r.email.toLowerCase().includes(q)) ||
                                (r.department && r.department.toLowerCase().includes(q))
                              );
                            })} filters={[leaveReportSearch, leaveReportDept]}>
                  {(grid, mapRows) => (
                  <MobileTableView tableId="team_leave_balances_roster" view={teamViewMode} hideToggle={true}>
                    <table data-column-resize-managed="true" className="w-full table-fixed border-collapse text-left text-[13px]" style={{ minWidth: grid.minWidth }}>
                      <thead>
                        <tr className="bg-canvas border-b border-solid border-line text-muted text-xs">
                          <th className="py-3 px-3.5 font-semibold" style={grid.column('employee')}>Employee{grid.handle('employee')}</th>
                          <th className="py-3 px-3.5 font-semibold" style={grid.column('department')}>Department{grid.handle('department')}</th>
                          <th className="py-3 px-3.5 font-semibold" style={grid.column('joined')}>Joining & Tenure{grid.handle('joined')}</th>
                          <th className="py-3 px-3.5 font-semibold text-blue-600 dark:text-blue-400" style={grid.column('cl')}>CL (Left / Quota){grid.handle('cl')}</th>
                          <th className="py-3 px-3.5 font-semibold text-emerald-600 dark:text-emerald-400" style={grid.column('sl')}>SL (Left / Quota){grid.handle('sl')}</th>
                          <th className="py-3 px-3.5 font-semibold text-purple-600 dark:text-purple-400" style={grid.column('el')}>EL (Left / Quota){grid.handle('el')}</th>
                          <th className="py-3 px-3.5 font-semibold text-indigo-600 dark:text-indigo-400" style={grid.column('cpl')}>CPL (Avail / Earned){grid.handle('cpl')}</th>
                          <th className="py-3 px-3.5 font-semibold text-muted" style={grid.column('lwp')}>LWP{grid.handle('lwp')}</th>
                          <th className="py-3 px-3.5 font-bold" style={grid.column('taken')}>Total Availed{grid.handle('taken')}</th>
                          <th className="py-3 px-3.5 font-semibold text-right" style={grid.column('actions')}>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(!teamLeaveReportData?.roster || teamLeaveReportData.roster.length === 0) ? (
                          <tr>
                            <td colSpan={10} className="py-12 px-4 text-center text-muted">
                              <Users size={32} className="mx-auto mb-2 opacity-35 block" />
                              <div>No employee records found.</div>
                            </td>
                          </tr>
                        ) : (
                          mapRows((r, idx) => (
                              <tr key={r.userId || idx} className="border-b border-solid border-line hover:bg-view-raised/60 transition-colors">
                                <td className="py-3 px-3.5">
                                  <div className="font-bold text-ink">{r.empName}</div>
                                  <div className="text-[11px] text-muted">{r.email} {r.empCode ? `• ${r.empCode}` : ''}</div>
                                </td>
                                <td className="py-3 px-3.5">
                                  <span className="text-xs px-2 py-0.5 rounded-md bg-canvas border border-solid border-line text-ink">
                                    {r.department}
                                  </span>
                                </td>
                                <td className="py-3 px-3.5 text-xs text-muted tabular-nums">
                                  <div>{r.doj ? formatDateIST(r.doj, { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}</div>
                                  <div>{r.tenureMonths} month(s)</div>
                                </td>
                                <td className="py-3 px-3.5 font-bold text-blue-600 dark:text-blue-400 tabular-nums">
                                  {r.cl?.balance ?? 8} <span className="text-[11px] font-medium text-muted">/ {r.cl?.quota ?? 8}</span>
                                </td>
                                <td className="py-3 px-3.5 font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                                  {r.sl?.balance ?? 6} <span className="text-[11px] font-medium text-muted">/ {r.sl?.quota ?? 6}</span>
                                </td>
                                <td className="py-3 px-3.5 tabular-nums">
                                  {r.el?.status === 'LOCKED' ? (
                                    <span className="text-[11px] font-bold text-amber-700 dark:text-amber-300 bg-amber-500/15 px-1.5 py-0.5 rounded">
                                      🔒 1-Yr Lock
                                    </span>
                                  ) : (
                                    <span className="font-bold text-purple-600 dark:text-purple-400">
                                      {r.el?.balance ?? 15} <span className="text-[11px] font-medium text-muted">/ {r.el?.quota ?? 15}</span>
                                    </span>
                                  )}
                                </td>
                                <td className="py-3 px-3.5 font-bold text-indigo-600 dark:text-indigo-400 tabular-nums">
                                  {r.cpl?.balance ?? 0} <span className="text-[11px] font-medium text-muted">/ {r.cpl?.earned ?? 0}</span>
                                </td>
                                <td className="py-3 px-3.5 text-muted tabular-nums">
                                  {r.lwp?.availed ?? 0} d
                                </td>
                                <td className="py-3 px-3.5 font-extrabold text-ink tabular-nums">
                                  {r.totalLeavesAvailed ?? 0} d
                                </td>
                                <td className="py-3 px-3.5 text-right">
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
                                    className="px-2.5 py-1 rounded-md border border-solid border-indigo-500/35 bg-indigo-500/12 hover:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 text-xs font-bold cursor-pointer transition-colors"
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
                   )}
                </AttendanceGrid>
              </div>

              {/* Table 2: Leave Applications Transaction Audit Log */}
              <div className="crm-saas-card p-2.5 sm:p-3 bg-view-surface rounded-2xl border border-solid border-line">
                <div data-panel-toolbar="" className="flex items-center justify-between flex-wrap gap-2 mb-4">
                  <div className="flex items-center gap-2">
                    <Calendar size={18} className="text-purple-600 dark:text-purple-400" />
                    <h3 className="text-base font-bold m-0 text-ink">Leave Applications Audit History Log</h3>
                  </div>
                  <div className="flex items-center gap-3 ml-auto shrink-0">
                    <span className="text-xs text-muted tabular-nums">
                      Total requests: {teamLeaveReportData?.history?.length || 0}
                    </span>
                  </div>
                </div>

                <AttendanceGrid id="history" widths={{ employee: 205, type: 115, duration: 190, days: 95, reason: 230, status: 135, action: 195 }}
                  rows={teamLeaveReportData?.history || []} filters={[leaveReportDept]}>
                  {(grid, mapRows) => (
                  <MobileTableView tableId="team_leave_history_audit" view={teamViewMode} hideToggle={true}>
                    <table data-column-resize-managed="true" className="w-full table-fixed border-collapse text-left text-[13px]" style={{ minWidth: grid.minWidth }}>
                      <thead>
                        <tr className="bg-canvas border-b border-solid border-line text-muted text-xs">
                          <th className="py-3 px-3.5 font-semibold" style={grid.column('employee')}>Employee{grid.handle('employee')}</th>
                          <th className="py-3 px-3.5 font-semibold" style={grid.column('type')}>Type{grid.handle('type')}</th>
                          <th className="py-3 px-3.5 font-semibold" style={grid.column('duration')}>Duration{grid.handle('duration')}</th>
                          <th className="py-3 px-3.5 font-semibold" style={grid.column('days')}>Days{grid.handle('days')}</th>
                          <th className="py-3 px-3.5 font-semibold" style={grid.column('reason')}>Reason{grid.handle('reason')}</th>
                          <th className="py-3 px-3.5 font-semibold" style={grid.column('status')}>Status{grid.handle('status')}</th>
                          <th className="py-3 px-3.5 font-semibold" style={grid.column('action')}>Action Details</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(!teamLeaveReportData?.history || teamLeaveReportData.history.length === 0) ? (
                          <tr>
                            <td colSpan={7} className="py-10 px-4 text-center text-muted">
                              <div>No leave history records logged yet.</div>
                            </td>
                          </tr>
                        ) : (
                          mapRows((h) => (
                            <tr key={h.id} className="border-b border-solid border-line hover:bg-view-raised/60 transition-colors">
                              <td className="py-3 px-3.5">
                                <div className="font-bold text-ink">{h.emp_name}</div>
                                <div className="text-[11px] text-muted">{h.email}</div>
                              </td>
                              <td className="py-3 px-3.5">
                                <span className={`inline-block px-2 py-0.5 rounded-md text-xs font-extrabold border border-solid ${
                                  h.leave_type === 'CL'
                                    ? 'bg-blue-500/12 text-blue-700 dark:text-blue-300 border-blue-500/25'
                                    : h.leave_type === 'SL'
                                      ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
                                      : h.leave_type === 'EL'
                                        ? 'bg-purple-500/12 text-purple-700 dark:text-purple-300 border-purple-500/25'
                                        : h.leave_type === 'CPL'
                                          ? 'bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 border-indigo-500/25'
                                          : 'bg-view-raised text-muted border-view-border'
                                }`}>
                                  {h.leave_type}
                                </span>
                              </td>
                              <td className="py-3 px-3.5 text-xs text-ink tabular-nums">
                                {h.from_date === h.to_date ? h.from_date : `${h.from_date} to ${h.to_date}`}
                              </td>
                              <td className="py-3 px-3.5 font-bold text-ink tabular-nums">
                                {h.total_days} d
                              </td>
                              <td className="py-3 px-3.5 text-xs text-muted max-w-[220px]">
                                {h.reason || '—'}
                              </td>
                              <td className="py-3 px-3.5">
                                <span className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-bold border border-solid ${
                                  h.status === 'APPROVED'
                                    ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/25'
                                    : h.status === 'REJECTED'
                                      ? 'bg-red-500/15 text-red-800 dark:text-red-300 border-red-500/25'
                                      : 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/25'
                                }`}>
                                  {h.status}
                                </span>
                              </td>
                              <td className="py-3 px-3.5 text-xs text-muted">
                                {h.approver_name ? (
                                  <div>
                                    <div className="font-semibold text-ink">{h.approver_name}</div>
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
                   )}
                </AttendanceGrid>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* VIEW 2: MONTHLY MASTER MATRIX VIEW (1-31ST GRID) */}
          {/* ========================================================================= */}
          {teamReportView === 'MONTHLY_MATRIX' && (
            <>
              {/* Monthly Matrix Summary KPIs (Compact 5-card strip) */}
              <div className={`flex flex-nowrap overflow-x-auto no-scrollbar md:grid md:grid-cols-5 gap-1.5 lux-stagger ${attendanceStyles.metricStrip}`}>
                <ExecutiveKpiCard
                  label={attendanceFilterMode === 'ACTIVE_PUNCH_ONLY' ? 'Punched' : (attendanceFilterMode === 'NO_PUNCH_ONLY' ? 'Zero Punch' : 'Employees')}
                  value={filteredMatrixRows.length}
                  valueSuffix={attendanceFilterMode !== 'ALL' ? `/ ${monthlyMatrixData?.summary?.totalEmployees || monthlyMatrixData?.rows?.length || 0}` : undefined}
                  icon={Users}
                  tone={attendanceFilterMode === 'ACTIVE_PUNCH_ONLY' ? 'emerald' : (attendanceFilterMode === 'NO_PUNCH_ONLY' ? 'rose' : 'indigo')}
                  compact
                  className="shrink-0 w-[84px] md:w-auto"
                />
                <ExecutiveKpiCard
                  label={monthlyMatrixData?.periodDays && monthlyMatrixData.periodDays !== monthlyMatrixData.daysInMonth
                    ? `Period (${monthlyMatrixData.startDay || 1}-${monthlyMatrixData.endDay || 15})`
                    : 'Days'}
                  value={monthlyMatrixData?.periodDays || monthlyMatrixData?.daysInMonth || new Date(matrixYear, matrixMonth, 0).getDate()}
                  icon={Calendar}
                  tone="sky"
                  compact
                  className="shrink-0 w-[84px] md:w-auto"
                />
                <ExecutiveKpiCard
                  label="Working"
                  value={(monthlyMatrixData?.monthDates || []).filter(d => !d.isSunday && !d.isHoliday).length}
                  icon={CheckCircle2}
                  tone="emerald"
                  compact
                  className="shrink-0 w-[84px] md:w-auto"
                />
                <ExecutiveKpiCard
                  label="Sundays"
                  value={(monthlyMatrixData?.monthDates || []).filter(d => d.isSunday).length}
                  icon={Calendar}
                  tone="slate"
                  compact
                  className="shrink-0 w-[84px] md:w-auto"
                />
                <ExecutiveKpiCard
                  label="Holidays"
                  value={monthlyMatrixData?.summary?.totalHolidaysCount ?? (monthlyMatrixData?.monthDates || []).filter(d => d.isHoliday).length}
                  icon={Sparkles}
                  tone="blue"
                  compact
                  className="shrink-0 w-[84px] md:w-auto"
                />
              </div>

              {/* Legend Bar & Sunday Policy Explanation */}
              <div className="crm-saas-card flex flex-col gap-1.5 px-2.5 md:px-3 py-1.5 md:py-2 bg-surface rounded-xl border border-solid border-line text-[10.5px] md:text-xs">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 md:gap-3">
                  <span className="font-bold text-muted">Status Key:</span>
                  <span className="inline-flex items-center gap-1">
                    <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-bold">P</span> Present
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="px-1.5 py-0.5 rounded bg-red-500/15 text-red-700 dark:text-red-300 font-bold">A</span> Absent (&lt; 4:30h / Sunday Disallowed)
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-800 dark:text-amber-300 font-bold">HD</span> Half Day
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-700 dark:text-violet-300 font-bold">SL</span> Short Leave
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 font-bold">PR</span> Present Regularized
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="px-1.5 py-0.5 rounded bg-view-raised text-muted font-bold">WO</span> Paid Week Off
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-700 dark:text-sky-300 font-bold">H</span> Paid Holiday
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-bold">H-P</span> Holiday Work
                  </span>
                </div>
                <div className="hidden md:flex flex-wrap items-center gap-4 pt-1.5 border-t border-dashed border-line text-muted text-[11px]">
                  <span className="font-bold text-accent inline-flex items-center gap-1">
                    <span className="material-symbols-outlined text-[15px]">policy</span> Sunday Rules Active:
                  </span>
                  <span>• <strong>Rule 1</strong>: Week me min. 3 days present hona mandatory hai, varna Sunday Absent count hoga.</span>
                  <span>• <strong>Rule 2 (Sandwich)</strong>: Saturday &amp; Monday dono din absent/leave hone par Sunday Absent count hoga.</span>
                </div>
              </div>

              {/* Monthly Master Matrix Grid Table (Desktop) + Compact Calendar Cards (Mobile) */}
              <div className={teamViewMode !== 'table'
                ? 'md:crm-saas-card md:p-3 md:bg-view-surface md:rounded-2xl md:border md:border-solid md:border-line'
                : 'crm-saas-card p-2.5 sm:p-3 bg-view-surface rounded-2xl border border-solid border-line'}>
                <AttendanceGrid
                  id="matrix"
                  plainMobile={teamViewMode !== 'table'}
                  widths={{ employee: 128, name: 195, dept: 140, ...Object.fromEntries((monthlyMatrixData?.monthDates || []).map(d => ['day' + d.dateStr.slice(-2), 56])), p: 65, a: 65, hd: 65, sl: 65, h: 65, wo: 65, l: 65, payable: 115, hours: 100 }}
                  rows={filteredMatrixRows} filters={[teamSearchQuery, teamMasterDepartment, attendanceFilterMode, matrixYear, matrixMonth, matrixPeriodType, matrixCustomStartDay, matrixCustomEndDay]}>
                  {(grid, mapRows) => (
                  <>
                  {teamViewMode !== 'table' && (
                    <div className="md:hidden flex flex-col gap-2">
                      {filteredMatrixRows.length === 0 ? (
                        <div className="crm-saas-card p-6 text-center text-xs text-muted bg-view-surface rounded-xl border border-solid border-line">
                          No employee records found for {matrixMonth}/{matrixYear}.
                        </div>
                      ) : (
                        mapRows((row, idx) => {
                          const cardKey = row.email || row.emp_id || `matrix_${idx}`;
                          const isExpanded = expandedMatrixCardKey === cardKey;
                          const cleanCode = String(row.emp_id || row.emp_code || '').trim();
                          const rawName = String(row.emp_name || row.email?.split('@')[0] || '—').trim();
                          const displayName = cleanCode
                            ? rawName.replace(new RegExp(`\\s*[-–]\\s*${cleanCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`), '').trim() || rawName
                            : rawName;
                          const dayItems = row.days || [];
                          const firstDateStr = dayItems[0]?.dateStr || monthlyMatrixData?.monthDates?.[0]?.dateStr || '';
                          let leadingBlanks = 0;
                          if (/^\d{4}-\d{2}-\d{2}$/.test(firstDateStr)) {
                            const [yy, mm, dd] = firstDateStr.split('-').map(Number);
                            leadingBlanks = new Date(Date.UTC(yy, mm - 1, dd)).getUTCDay();
                          }
                          const summaryStats = [
                            { key: 'P', val: row.summary?.totalPresent || 0, cls: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/20' },
                            { key: 'A', val: row.summary?.totalAbsent || 0, cls: 'bg-red-500/12 text-red-700 dark:text-red-300 border-red-500/20' },
                            { key: 'HD', val: row.summary?.totalHalfDays || 0, cls: 'bg-orange-500/12 text-orange-700 dark:text-orange-300 border-orange-500/20' },
                            { key: 'SL', val: row.summary?.totalShortLeaves || 0, cls: 'bg-purple-500/12 text-purple-700 dark:text-purple-300 border-purple-500/20' },
                            { key: 'H', val: row.summary?.totalHolidays || 0, cls: 'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/20' },
                            { key: 'WO', val: row.summary?.totalSundays || 0, cls: 'bg-canvas text-muted border-line' },
                            { key: 'L', val: row.summary?.totalApprovedLeaves || 0, cls: 'bg-teal-500/12 text-teal-700 dark:text-teal-300 border-teal-500/20' }
                          ];
                          const firstDayNum = monthlyMatrixData?.monthDates?.[0]?.dayNumber ?? 1;
                          const lastDayNum = monthlyMatrixData?.monthDates?.[monthlyMatrixData.monthDates.length - 1]?.dayNumber ?? dayItems.length;

                          return (
                            <article key={cardKey} className="crm-saas-card bg-view-surface rounded-xl border border-solid border-line p-2.5 flex flex-col gap-2">
                              {/* Row 1: Name + ID + Dept | Payable + Hours */}
                              <div className="flex items-start justify-between gap-2 min-w-0">
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="text-[13px] font-bold text-ink truncate">{displayName}</span>
                                    {cleanCode && (
                                      <span className="shrink-0 px-1.5 py-0.5 rounded bg-accent/10 text-accent font-mono text-[10px] font-bold tabular-nums">
                                        {cleanCode}
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[10.5px] text-muted truncate mt-0.5">{row.department || 'General'}</div>
                                </div>
                                <div className="shrink-0 flex flex-col items-end gap-0.5 tabular-nums">
                                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[11.5px] font-extrabold leading-tight">
                                    {row.summary?.totalPayableDays || 0}d
                                  </span>
                                  <span className="text-[10px] font-semibold text-accent">
                                    {row.summary?.totalHoursFormatted || '0h'}
                                  </span>
                                </div>
                              </div>

                              {/* Row 2: Compact 7-stat summary strip */}
                              <div className="grid grid-cols-7 gap-1 tabular-nums">
                                {summaryStats.map(stat => (
                                  <div
                                    key={stat.key}
                                    className={`rounded-lg border border-solid py-1 px-0.5 text-center leading-tight ${stat.cls}`}
                                  >
                                    <div className="text-[9px] font-bold opacity-80">{stat.key}</div>
                                    <div className="text-[11px] font-extrabold">{stat.val}</div>
                                  </div>
                                ))}
                              </div>

                              {/* Row 3: Expandable Calendar Toggle */}
                              <div className="flex items-center justify-between gap-2 pt-0.5">
                                <span className="text-[10px] text-muted tabular-nums">
                                  Days {firstDayNum}–{lastDayNum} ({dayItems.length})
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setExpandedMatrixCardKey(isExpanded ? null : cardKey)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-solid border-accent/35 bg-accent/10 text-accent text-[10.5px] font-semibold cursor-pointer whitespace-nowrap"
                                >
                                  <Calendar size={11} />
                                  {isExpanded ? 'Hide Calendar ▴' : `Calendar (${dayItems.length}) ▾`}
                                </button>
                              </div>

                              {/* Expanded 7-column Interactive Mini Calendar */}
                              {isExpanded && (
                                <div className="pt-2 border-t border-dashed border-line flex flex-col gap-1">
                                  <div className="grid grid-cols-7 gap-1 text-center text-[9.5px] font-bold text-muted">
                                    <span className="text-red-600 dark:text-red-400">S</span>
                                    <span>M</span>
                                    <span>T</span>
                                    <span>W</span>
                                    <span>T</span>
                                    <span>F</span>
                                    <span>S</span>
                                  </div>
                                  <div className="grid grid-cols-7 gap-1">
                                    {Array.from({ length: leadingBlanks }).map((_, bIdx) => (
                                      <div key={`blank_${bIdx}`} className="h-[34px]" />
                                    ))}
                                    {dayItems.map((day, dIdx) => {
                                      const dayMeta = monthlyMatrixData?.monthDates?.[dIdx];
                                      const cellDateStr = day.dateStr || dayMeta?.dateStr || '';
                                      const dayNum = dayMeta?.dayNumber ?? (cellDateStr ? Number(cellDateStr.slice(-2)) : dIdx + 1);
                                      const isClickable = (isAdmin || isHodOrManager) && day.code !== '—' && Boolean(cellDateStr);
                                      let tileCls = 'bg-canvas text-muted border-line';
                                      if (day.code === 'P' || day.code === 'WO-P') tileCls = 'bg-emerald-500/18 text-emerald-800 dark:text-emerald-300 border-emerald-500/30';
                                      else if (day.code === 'A') tileCls = 'bg-red-500/18 text-red-800 dark:text-red-300 border-red-500/30';
                                      else if (day.code === 'HD' || day.code === 'HD-L') tileCls = 'bg-orange-500/18 text-orange-800 dark:text-orange-300 border-orange-500/30';
                                      else if (day.code === 'SL20' || day.code === 'SL2H') tileCls = 'bg-purple-500/18 text-purple-800 dark:text-purple-300 border-purple-500/30';
                                      else if (day.code === 'PR' || day.code === 'R') tileCls = 'bg-indigo-500/18 text-indigo-800 dark:text-indigo-300 border-indigo-500/30';
                                      else if (day.code === 'WO') tileCls = 'bg-view-raised text-muted border-line';
                                      else if (day.code === 'H') tileCls = 'bg-sky-500/18 text-sky-800 dark:text-sky-300 border-sky-500/30';
                                      else if (day.code === 'H-P' || day.code === 'CPL') tileCls = 'bg-teal-500/18 text-teal-800 dark:text-teal-300 border-teal-500/30';
                                      else if (day.code === 'CL') tileCls = 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/25';
                                      else if (day.code === 'SL') tileCls = 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/25';
                                      else if (day.code === 'EL') tileCls = 'bg-fuchsia-500/15 text-fuchsia-700 dark:text-fuchsia-300 border-fuchsia-500/25';
                                      else if (day.code === 'LWP') tileCls = 'bg-amber-500/18 text-amber-800 dark:text-amber-300 border-amber-500/30';

                                      const content = (
                                        <>
                                          <span className={`text-[9px] font-bold leading-none tabular-nums ${dayMeta?.isSunday ? 'text-red-600 dark:text-red-400' : 'opacity-75'}`}>
                                            {dayNum}
                                          </span>
                                          <span className="text-[9.5px] font-extrabold leading-tight truncate max-w-full">
                                            {day.code === '—' ? '·' : day.code}
                                          </span>
                                        </>
                                      );

                                      return isClickable ? (
                                        <button
                                          key={cellDateStr || dIdx}
                                          type="button"
                                          title={`${row.emp_name} - Day ${dayNum}: ${day.label} (Tap to edit)`}
                                          onClick={() => handleOpenDirectCorrectionModal({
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
                                          })}
                                          className={`h-[34px] rounded-md border border-solid px-0.5 flex flex-col items-center justify-center gap-0.5 cursor-pointer active:scale-95 transition-transform ${tileCls}`}
                                        >
                                          {content}
                                        </button>
                                      ) : (
                                        <div
                                          key={cellDateStr || dIdx}
                                          title={`${row.emp_name} - Day ${dayNum}: ${day.label}`}
                                          className={`h-[34px] rounded-md border border-solid px-0.5 flex flex-col items-center justify-center gap-0.5 ${tileCls} ${day.code === '—' ? 'opacity-50' : ''}`}
                                        >
                                          {content}
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>
                              )}
                            </article>
                          );
                        })
                      )}
                    </div>
                  )}
                  <div className={teamViewMode !== 'table' ? 'hidden md:block' : ''}>
                  <MobileTableView id="Attendance/AttendanceModule-5" view={teamViewMode} hideToggle={true}><table data-column-resize-managed="true" className="w-full table-fixed border-collapse text-center text-xs" style={{ minWidth: grid.minWidth }}>
                    <thead className="sticky top-0 z-[3] bg-canvas">
                      <tr className="border-b-2 border-solid border-line text-muted">
                        <th className={`${attendanceStyles.stickyHeadCol} py-2.5 px-3 font-bold text-left sticky left-0 bg-canvas whitespace-nowrap`} style={grid.column('employee')}>Emp ID{grid.handle('employee')}</th>
                        <th className={`${attendanceStyles.stickyHeadCol} py-2.5 px-3 font-bold text-left sticky bg-canvas`} style={{ left: grid.width('employee'), ...grid.column('name') }}>Employee Name{grid.handle('name')}</th>
                        <th className="py-2.5 px-3 font-bold text-left" style={grid.column('dept')}>Dept{grid.handle('dept')}</th>

                        {/* Date Columns 1 to Last Day */}
                        {(monthlyMatrixData?.monthDates || []).map(d => (
                          <th 
                            key={d.dateStr} 
                            className={`py-1.5 px-1 font-bold border-l border-solid border-line ${
                              d.isHoliday
                                ? 'bg-sky-500/12 text-sky-700 dark:text-sky-300'
                                : d.isSunday
                                  ? 'bg-red-500/8 text-red-600 dark:text-red-400'
                                  : 'bg-canvas text-ink'
                            }`}
                            style={grid.column('day' + d.dateStr.slice(-2))}
                            title={d.isHoliday ? `Official Holiday: ${d.holidayName}` : (d.isSunday ? 'Sunday Week Off' : d.dateStr)}
                          >
                            <div className="text-xs tabular-nums">{d.dayNumber}</div>
                            <div className={`text-[10px] font-medium ${d.isHoliday ? 'text-sky-700 dark:text-sky-300' : (d.isSunday ? 'text-red-600 dark:text-red-400' : 'text-muted')}`}>{d.dayNameShort}</div>
                          {grid.handle('day' + d.dateStr.slice(-2))}</th>
                        ))}

                        {/* Summary Column Headers */}
                        <th className="py-2.5 px-2 font-bold text-emerald-600 dark:text-emerald-400 border-l-2 border-solid border-line" style={grid.column('p')}>P{grid.handle('p')}</th>
                        <th className="py-2.5 px-2 font-bold text-red-500 dark:text-red-400" style={grid.column('a')}>A{grid.handle('a')}</th>
                        <th className="py-2.5 px-2 font-bold text-orange-600 dark:text-orange-400" style={grid.column('hd')}>HD{grid.handle('hd')}</th>
                        <th className="py-2.5 px-2 font-bold text-purple-600 dark:text-purple-400" style={grid.column('sl')}>SL{grid.handle('sl')}</th>
                        <th className="py-2.5 px-2 font-bold text-sky-600 dark:text-sky-400" style={grid.column('h')} title="Paid Holidays (Holidays Calendar Config)">H{grid.handle('h')}</th>
                        <th className="py-2.5 px-2 font-bold text-muted" style={grid.column('wo')} title="Paid Week Offs (Sundays / Approved)">WO{grid.handle('wo')}</th>
                        <th className="py-2.5 px-2 font-bold text-emerald-600 dark:text-emerald-400" style={grid.column('l')} title="Approved Paid Leaves (CL/SL/EL)">L{grid.handle('l')}</th>
                        <th className="py-2.5 px-3 font-extrabold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10" style={grid.column('payable')}>Payable{grid.handle('payable')}</th>
                        <th className="py-2.5 px-3 font-bold text-accent" style={grid.column('hours')}>Hours</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredMatrixRows.length === 0 ? (
                        <tr>
                          <td colSpan={(monthlyMatrixData?.monthDates?.length || 31) + 11} className="p-12 text-center text-muted">
                            No employee records found for {matrixMonth}/{matrixYear}.
                          </td>
                        </tr>
                      ) : (
                        mapRows((row, idx) => (
                          <tr 
                            key={row.email || idx} 
                            className={`border-b border-solid border-line transition-colors hover:bg-view-raised/60 ${idx % 2 === 1 ? 'bg-view-raised/30' : ''}`}
                          >
                            <td className="py-2 px-3 font-bold text-accent tracking-wide text-left sticky left-0 bg-surface z-[2] tabular-nums whitespace-nowrap max-md:overflow-visible max-md:text-clip overflow-hidden text-ellipsis" title={row.emp_id || '—'}>
                              {row.emp_id || '—'}
                            </td>
                            <td className="py-2 px-3 font-semibold text-ink text-left sticky bg-surface z-[2] min-w-[175px]" style={{ left: grid.width('employee') }}>
                              <div className="truncate max-w-[170px]" title={row.emp_name}>
                                {row.emp_name}
                              </div>
                            </td>
                            <td className="py-2 px-3 text-muted text-left">
                              {row.department}
                            </td>

                            {/* 1st to Last Day Cells */}
                            {(row.days || []).map((day, dIdx) => {
                              const cellDateStr = day.dateStr || monthlyMatrixData?.monthDates?.[dIdx]?.dateStr || '';
                              const isClickable = (isAdmin || isHodOrManager) && day.code !== '—' && Boolean(cellDateStr);
                              let badgeCls = 'bg-transparent text-inherit font-normal';

                              if (day.code === 'P' || day.code === 'WO-P') {
                                badgeCls = 'bg-emerald-500/18 text-emerald-800 dark:text-emerald-300 font-bold';
                              } else if (day.code === 'A') {
                                badgeCls = 'bg-red-500/18 text-red-800 dark:text-red-300 font-bold';
                              } else if (day.code === 'HD' || day.code === 'HD-L') {
                                badgeCls = 'bg-orange-500/18 text-orange-800 dark:text-orange-300 font-bold';
                              } else if (day.code === 'SL20' || day.code === 'SL2H') {
                                badgeCls = 'bg-purple-500/18 text-purple-800 dark:text-purple-300 font-bold';
                              } else if (day.code === 'PR' || day.code === 'R') {
                                badgeCls = 'bg-indigo-500/18 text-indigo-800 dark:text-indigo-300 font-bold';
                              } else if (day.code === 'WO') {
                                badgeCls = 'bg-view-raised text-muted font-bold';
                              } else if (day.code === 'H') {
                                badgeCls = 'bg-sky-500/18 text-sky-800 dark:text-sky-300 font-bold';
                              } else if (day.code === 'H-P' || day.code === 'CPL') {
                                badgeCls = 'bg-teal-500/18 text-teal-800 dark:text-teal-300 font-bold';
                              } else if (day.code === 'CL') {
                                badgeCls = 'bg-blue-500/15 text-blue-700 dark:text-blue-300 font-bold';
                              } else if (day.code === 'SL') {
                                badgeCls = 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-bold';
                              } else if (day.code === 'EL') {
                                badgeCls = 'bg-fuchsia-500/15 text-fuchsia-700 dark:text-fuchsia-300 font-bold';
                              } else if (day.code === 'LWP') {
                                badgeCls = 'bg-amber-500/18 text-amber-800 dark:text-amber-300 font-bold';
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
                                  className={`py-1.5 px-1 border-l border-solid border-line ${
                                    day.code === 'WO' ? 'bg-view-raised/50' : (day.code === 'H' ? 'bg-sky-500/8' : '')
                                  } ${isClickable ? 'cursor-pointer hover:bg-accent/10' : 'cursor-default'}`}
                                >
                                  {day.code === '—' ? (
                                    <span className="text-muted opacity-40">—</span>
                                  ) : (
                                    <span className={`inline-block min-w-[24px] py-0.5 px-1 rounded text-[11px] ${badgeCls}`}>
                                      {day.code}
                                    </span>
                                  )}
                                </td>
                              );
                            })}

                            {/* Summary Columns */}
                            <td className="py-2 px-2 font-bold text-emerald-600 dark:text-emerald-400 border-l-2 border-solid border-line tabular-nums">
                              {row.summary?.totalPresent || 0}
                            </td>
                            <td className="py-2 px-2 font-bold text-red-500 dark:text-red-400 tabular-nums">
                              {row.summary?.totalAbsent || 0}
                            </td>
                            <td className="py-2 px-2 font-bold text-orange-600 dark:text-orange-400 tabular-nums">
                              {row.summary?.totalHalfDays || 0}
                            </td>
                            <td className="py-2 px-2 font-bold text-purple-600 dark:text-purple-400 tabular-nums">
                              {row.summary?.totalShortLeaves || 0}
                            </td>
                            <td className="py-2 px-2 font-bold text-sky-600 dark:text-sky-400 tabular-nums" title="Paid Holidays">
                              {row.summary?.totalHolidays || 0}
                            </td>
                            <td className="py-2 px-2 font-bold text-muted tabular-nums" title="Paid Week Offs">
                              {row.summary?.totalSundays || 0}
                            </td>
                            <td className="py-2 px-2 font-bold text-emerald-600 dark:text-emerald-400 text-[13px] tabular-nums">
                              {row.summary?.totalApprovedLeaves || 0}
                            </td>
                            <td className="py-2 px-3 font-extrabold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 text-[13px] tabular-nums">
                              {row.summary?.totalPayableDays || 0}
                            </td>
                            <td className="py-2 px-3 font-bold text-accent text-xs tabular-nums">
                              {row.summary?.totalHoursFormatted || '0h'}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table></MobileTableView>
                  </div>
                  </>
                   )}
                </AttendanceGrid>
              </div>
            </>
          )}

          {/* ========================================================================= */}
          {/* VIEW 3: COLUMNAR MONTHLY TIMESHEET (EMPLOYEE ROWS x DAY COLUMNS) */}
          {/* ========================================================================= */}
          {teamReportView === 'MONTHLY_TIMESHEET' && (
            <>
              {/* Summary KPIs (Compact 7-card strip) */}
              <div className={`flex flex-nowrap overflow-x-auto no-scrollbar md:grid md:grid-cols-7 gap-1.5 lux-stagger ${attendanceStyles.metricStrip}`}>
                <ExecutiveKpiCard
                  label="Employees"
                  value={timesheetSummary.totalEmployees}
                  title={`${timesheetSummary.totalEntries} Day Entries`}
                  icon={Users}
                  tone="indigo"
                  compact
                  className="shrink-0 w-[82px] md:w-auto"
                />
                <ExecutiveKpiCard
                  label={monthlyMatrixData?.periodDays ? `Period (${monthlyMatrixData?.startDay || 1}-${monthlyMatrixData?.endDay || 15})` : 'Days'}
                  value={timesheetSummary.periodDays}
                  icon={Calendar}
                  tone="sky"
                  compact
                  className="shrink-0 w-[82px] md:w-auto"
                />
                <ExecutiveKpiCard label="Hours" value={timesheetSummary.totalHoursFormatted} icon={Clock} tone="blue" compact className="shrink-0 w-[82px] md:w-auto" />
                <ExecutiveKpiCard label="Present" value={timesheetSummary.presentCount} icon={CheckCircle2} tone="emerald" compact className="shrink-0 w-[82px] md:w-auto" />
                <ExecutiveKpiCard label="HD / SL" value={timesheetSummary.halfDayCount} icon={AlertTriangle} tone="orange" compact className="shrink-0 w-[82px] md:w-auto" />
                <ExecutiveKpiCard label="WO / H" value={timesheetSummary.weekOffCount + timesheetSummary.holidayCount} icon={Calendar} tone="violet" compact className="shrink-0 w-[82px] md:w-auto" />
                <ExecutiveKpiCard label="Absent" value={timesheetSummary.absentCount} icon={XCircle} tone="rose" compact className="shrink-0 w-[82px] md:w-auto" />
              </div>

              {/* Status Guide & Instructions */}
              <div className="crm-saas-card bg-surface rounded-xl px-2.5 md:px-3 py-1.5 md:py-2 border border-solid border-line flex flex-col gap-1.5 text-[10.5px] md:text-xs">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 md:gap-3.5">
                  <span className="font-bold text-ink">Timesheet Key:</span>
                  <span className="inline-flex items-center gap-1">
                    <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-bold">P</span> Present (Duration + In/Out)
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-800 dark:text-amber-300 font-bold">HD</span> Half Day
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-700 dark:text-violet-300 font-bold">SL</span> Short Leave
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="px-1.5 py-0.5 rounded bg-view-raised text-muted font-bold">WO</span> Week Off
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-700 dark:text-sky-300 font-bold">H</span> Holiday
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="px-1.5 py-0.5 rounded bg-red-500/15 text-red-700 dark:text-red-300 font-bold">A</span> Absent
                  </span>
                </div>
                <div className="hidden md:flex text-muted text-[11px] items-center gap-1.5">
                  <Sparkles size={13} className="text-accent shrink-0" />
                  <span>Har date column mein <strong>In &amp; Out Punch Timestamps</strong> aur <strong>Daily Duration</strong> display ho raha hai. Kisi bhi date cell par click karke direct <strong>Sahi Karein</strong> (Punch Correction) modal open karein.</span>
                </div>
              </div>

              {/* Columnar Monthly Timesheet Grid Table (Desktop) + Compact Cards (Mobile) */}
              <div className={teamViewMode !== 'table'
                ? 'md:crm-saas-card md:p-3 md:bg-view-surface md:rounded-2xl md:border md:border-solid md:border-line'
                : 'crm-saas-card p-2.5 sm:p-3 bg-view-surface rounded-2xl border border-solid border-line'}>
                <div data-panel-toolbar="" className="flex items-center justify-between mb-2 md:mb-3.5 flex-wrap gap-2 px-0.5 md:px-0">
                  <div className="flex items-center gap-1.5 md:gap-2 flex-wrap min-w-0">
                    <Clock size={16} className="text-accent shrink-0 md:w-[18px] md:h-[18px]" />
                    <h3 className="text-[13px] md:text-[15px] font-bold m-0 text-ink">
                      <span className="md:hidden">
                        Timesheet · {new Date(matrixYear, matrixMonth - 1, 1).toLocaleString('en-US', { month: 'short' })} {matrixYear}
                      </span>
                      <span className="hidden md:inline">
                        All-Employee Columnar Monthly Timesheet ({new Date(matrixYear, matrixMonth - 1, 1).toLocaleString('en-US', { month: 'long' })} {matrixYear})
                      </span>
                    </h3>
                    <span className="text-[10.5px] md:text-xs px-2 md:px-2.5 py-0.5 rounded-full bg-accent/10 text-accent font-semibold tabular-nums">
                      Days {monthlyMatrixData?.startDay || 1}–{monthlyMatrixData?.endDay || monthlyMatrixData?.daysInMonth || 15}
                    </span>
                  </div>
                </div>

                <AttendanceGrid
                  id="timesheet"
                  plainMobile={teamViewMode !== 'table'}
                  widths={{ employee: 128, name: 195, dept: 140, ...Object.fromEntries((monthlyMatrixData?.monthDates || []).map(d => ['day' + d.dateStr.slice(-2), 128])), total: 122, present: 115, average: 115 }}
                  rows={timesheetRows} filters={[teamSearchQuery, teamMasterDepartment, attendanceFilterMode, matrixYear, matrixMonth, matrixPeriodType, matrixCustomStartDay, matrixCustomEndDay, timesheetEmployeeFilter]}>
                  {(grid, mapRows) => (
                  <>
                  {teamViewMode !== 'table' && (
                    <div className="md:hidden flex flex-col gap-2">
                      {loadingMonthlyMatrix ? (
                        <div className="crm-saas-card p-6 text-center text-xs text-muted bg-view-surface rounded-xl border border-solid border-line">
                          <div className="inline-flex items-center gap-2">
                            <RefreshCw size={15} className="animate-spin text-accent" />
                            <span>Loading monthly timesheet data...</span>
                          </div>
                        </div>
                      ) : timesheetRows.length === 0 ? (
                        <div className="crm-saas-card p-6 text-center text-xs text-muted bg-view-surface rounded-xl border border-solid border-line">
                          No timesheet records found for {matrixMonth}/{matrixYear}.
                        </div>
                      ) : (
                        mapRows((row, idx) => {
                          const cardKey = row.email || row.emp_id || `ts_${idx}`;
                          const isExpanded = expandedTimesheetCardKey === cardKey;
                          const cleanCode = String(row.emp_id || row.emp_code || '').trim();
                          const rawName = String(row.emp_name || row.email?.split('@')[0] || '—').trim();
                          const displayName = cleanCode
                            ? rawName.replace(new RegExp(`\\s*[-–]\\s*${cleanCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`), '').trim() || rawName
                            : rawName;
                          const avgDailyHours = (row.summary?.totalMinutesWorked && row.summary?.totalPresent)
                            ? formatMinutesToHours(Math.round(row.summary.totalMinutesWorked / row.summary.totalPresent))
                            : '0h';
                          const dayItems = row.days || [];
                          const firstDayNum = monthlyMatrixData?.monthDates?.[0]?.dayNumber ?? 1;
                          const lastDayNum = monthlyMatrixData?.monthDates?.[monthlyMatrixData.monthDates.length - 1]?.dayNumber ?? dayItems.length;

                          return (
                            <article key={cardKey} className="crm-saas-card bg-view-surface rounded-xl border border-solid border-line p-2.5 flex flex-col gap-2">
                              {/* Row 1: Name + ID + Dept | Total Hours + P / Avg */}
                              <div className="flex items-start justify-between gap-2 min-w-0">
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="text-[13px] font-bold text-ink truncate">{displayName}</span>
                                    {cleanCode && (
                                      <span className="shrink-0 px-1.5 py-0.5 rounded bg-accent/10 text-accent font-mono text-[10px] font-bold tabular-nums">
                                        {cleanCode}
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[10.5px] text-muted truncate mt-0.5">{row.department || 'General'}</div>
                                </div>
                                <div className="shrink-0 flex flex-col items-end gap-0.5 tabular-nums">
                                  <span className="px-2 py-0.5 rounded-full bg-blue-500/12 text-blue-700 dark:text-blue-300 text-[11.5px] font-extrabold leading-tight">
                                    {row.summary?.totalHoursFormatted || '0h'}
                                  </span>
                                  <span className="text-[10px] font-semibold text-muted">
                                    <span className="text-emerald-600 dark:text-emerald-400 font-bold">P: {row.summary?.totalPresent || 0}</span> · Ø {avgDailyHours}
                                  </span>
                                </div>
                              </div>

                              {/* Row 2: Range info + Expand toggle */}
                              <div className="flex items-center justify-between gap-2 pt-0.5 border-t border-dashed border-line">
                                <span className="text-[10px] text-muted tabular-nums">
                                  Days {firstDayNum}–{lastDayNum} ({dayItems.length})
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setExpandedTimesheetCardKey(isExpanded ? null : cardKey)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-solid border-accent/35 bg-accent/10 text-accent text-[10.5px] font-semibold cursor-pointer whitespace-nowrap"
                                >
                                  <Clock size={11} />
                                  {isExpanded ? 'Hide Days ▴' : `Timesheet (${dayItems.length}) ▾`}
                                </button>
                              </div>

                              {/* Expanded Full-Width Vertical Day-by-Day List */}
                              {isExpanded && (
                                <div className="flex flex-col gap-1 pt-1">
                                  {dayItems.map((day, dIdx) => {
                                    const dayMeta = monthlyMatrixData?.monthDates?.[dIdx];
                                    const cellDateStr = day.dateStr || dayMeta?.dateStr || '';
                                    const dayNum = String(dayMeta?.dayNumber ?? (cellDateStr ? Number(cellDateStr.slice(-2)) : dIdx + 1)).padStart(2, '0');
                                    const dayShort = dayMeta?.dayNameShort || '';
                                    const minutes = day.record?.total_working_minutes || 0;
                                    const inTimeFormatted = formatPunchTime(day.record?.in_time);
                                    const outTimeFormatted = formatPunchTime(day.record?.out_time);
                                    const isClickable = (isAdmin || isHodOrManager) && day.code !== '—' && Boolean(cellDateStr);

                                    let rowCls = 'bg-canvas border-line';
                                    let tagCls = 'bg-view-raised text-muted';
                                    if (day.code === 'P') {
                                      rowCls = 'bg-emerald-500/8 border-emerald-500/25';
                                      tagCls = 'bg-emerald-500/18 text-emerald-800 dark:text-emerald-300';
                                    } else if (day.code === 'HD') {
                                      rowCls = 'bg-orange-500/8 border-orange-500/25';
                                      tagCls = 'bg-orange-500/18 text-orange-800 dark:text-orange-300';
                                    } else if (typeof day.code === 'string' && day.code.startsWith('SL')) {
                                      rowCls = 'bg-purple-500/8 border-purple-500/25';
                                      tagCls = 'bg-purple-500/18 text-purple-800 dark:text-purple-300';
                                    } else if (day.code === 'PR' || day.code === 'R') {
                                      rowCls = 'bg-indigo-500/8 border-indigo-500/25';
                                      tagCls = 'bg-indigo-500/18 text-indigo-800 dark:text-indigo-300';
                                    } else if (day.code === 'WO' || day.code === 'WO-P') {
                                      rowCls = 'bg-view-raised/50 border-line';
                                      tagCls = 'bg-view-raised text-muted';
                                    } else if (day.code === 'H' || day.code === 'H-P') {
                                      rowCls = 'bg-sky-500/8 border-sky-500/25';
                                      tagCls = 'bg-sky-500/18 text-sky-800 dark:text-sky-300';
                                    } else if (day.code === 'A') {
                                      rowCls = 'bg-red-500/8 border-red-500/25';
                                      tagCls = 'bg-red-500/18 text-red-800 dark:text-red-300';
                                    }

                                    const durationLabel = minutes > 0
                                      ? formatMinutesToHours(minutes)
                                      : (day.code === 'WO' ? 'Week Off' : (day.code === 'H' ? 'Holiday' : (day.code === 'A' ? '0h' : '—')));

                                    const content = (
                                      <>
                                        <span className={`w-[38px] shrink-0 text-[10.5px] font-bold tabular-nums text-left ${dayMeta?.isSunday ? 'text-red-600 dark:text-red-400' : 'text-ink'}`}>
                                          {dayNum} <span className="font-semibold opacity-75">{dayShort}</span>
                                        </span>
                                        <span className={`min-w-[28px] shrink-0 px-1 py-0.5 rounded text-[9.5px] font-extrabold text-center ${tagCls}`}>
                                          {day.code}
                                        </span>
                                        <span className="min-w-0 flex-1 text-[10.5px] text-left truncate tabular-nums">
                                          {inTimeFormatted ? (
                                            <>
                                              <span className="text-emerald-600 dark:text-emerald-400 font-semibold">{inTimeFormatted}</span>
                                              <span className="mx-1 text-muted">–</span>
                                              <span className={`font-semibold ${outTimeFormatted ? 'text-blue-600 dark:text-blue-400' : 'text-orange-600 dark:text-orange-400'}`}>
                                                {outTimeFormatted || 'Working...'}
                                              </span>
                                            </>
                                          ) : (
                                            <span className="text-muted opacity-70">
                                              {day.code === 'WO' ? 'Sunday' : (day.code === 'H' ? (dayMeta?.holidayName || 'Holiday') : 'No Punch')}
                                            </span>
                                          )}
                                        </span>
                                        <span className={`shrink-0 text-[10.5px] font-bold tabular-nums text-right ${minutes > 0 ? (minutes >= 480 ? 'text-emerald-700 dark:text-emerald-400' : 'text-orange-700 dark:text-orange-400') : 'text-muted'}`}>
                                          {durationLabel}
                                        </span>
                                      </>
                                    );

                                    return isClickable ? (
                                      <button
                                        key={cellDateStr || dIdx}
                                        type="button"
                                        onClick={() => handleOpenDirectCorrectionModal({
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
                                        })}
                                        className={`w-full flex items-center gap-1.5 px-2 py-1.5 rounded-lg border border-solid cursor-pointer active:scale-[0.99] transition-transform ${rowCls}`}
                                      >
                                        {content}
                                      </button>
                                    ) : (
                                      <div
                                        key={cellDateStr || dIdx}
                                        className={`w-full flex items-center gap-1.5 px-2 py-1.5 rounded-lg border border-solid ${rowCls}`}
                                      >
                                        {content}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </article>
                          );
                        })
                      )}
                    </div>
                  )}
                  <div className={teamViewMode !== 'table' ? 'hidden md:block' : ''}>
                  <table data-column-resize-managed="true" className="w-full table-fixed border-collapse text-center text-xs" style={{ minWidth: grid.minWidth }}>
                    <thead className="sticky top-0 z-[3] bg-canvas">
                      <tr className="border-b-2 border-solid border-line text-muted">
                        <th className={`${attendanceStyles.stickyHeadCol} py-2.5 px-3 font-bold text-left sticky left-0 bg-canvas whitespace-nowrap`} style={grid.column('employee')}>Emp ID{grid.handle('employee')}</th>
                        <th className={`${attendanceStyles.stickyHeadCol} py-2.5 px-3 font-bold text-left sticky bg-canvas`} style={{ left: grid.width('employee'), ...grid.column('name') }}>Employee Name{grid.handle('name')}</th>
                        <th className="py-2.5 px-3 font-bold text-left" style={grid.column('dept')}>Dept{grid.handle('dept')}</th>

                        {/* Date Columns (1 to 30 or selected period) */}
                        {(monthlyMatrixData?.monthDates || []).map(d => (
                          <th 
                            key={d.dateStr} 
                            className={`py-2 px-1.5 font-bold border-l border-solid border-line ${
                              d.isHoliday
                                ? 'bg-sky-500/12 text-sky-700 dark:text-sky-300'
                                : d.isSunday
                                  ? 'bg-red-500/8 text-red-600 dark:text-red-400'
                                  : 'bg-canvas text-ink'
                            }`}
                            style={grid.column('day' + d.dateStr.slice(-2))}
                            title={d.isHoliday ? `Official Holiday: ${d.holidayName}` : (d.isSunday ? 'Sunday Week Off' : d.dateStr)}
                          >
                            <div className="text-[13px] tabular-nums">Day {d.dayNumber}</div>
                            <div className={`text-[10px] font-semibold tabular-nums ${d.isHoliday ? 'text-sky-700 dark:text-sky-300' : (d.isSunday ? 'text-red-600 dark:text-red-400' : 'text-muted')}`}>
                              {d.dayNameShort} • {d.dateStr?.slice(5)}
                            </div>
                          {grid.handle('day' + d.dateStr.slice(-2))}</th>
                        ))}

                        {/* Summary Column Headers */}
                        <th className="py-2.5 px-3 font-extrabold text-blue-600 dark:text-blue-400 border-l-2 border-solid border-line bg-blue-500/8" style={grid.column('total')}>Total Hours{grid.handle('total')}</th>
                        <th className="py-2.5 px-2 font-bold text-emerald-600 dark:text-emerald-400" style={grid.column('present')}>Present{grid.handle('present')}</th>
                        <th className="py-2.5 px-2 font-bold text-sky-600 dark:text-sky-400" style={grid.column('average')}>Avg/Day</th>
                      </tr>
                    </thead>
                    <tbody>
                      {loadingMonthlyMatrix ? (
                        <tr>
                          <td colSpan={(monthlyMatrixData?.monthDates?.length || 30) + 6} className="p-12 text-center text-muted">
                            <div className="inline-flex items-center gap-2">
                              <RefreshCw size={18} className="animate-spin text-accent" />
                              <span>Loading monthly timesheet data...</span>
                            </div>
                          </td>
                        </tr>
                      ) : timesheetRows.length === 0 ? (
                        <tr>
                          <td colSpan={(monthlyMatrixData?.monthDates?.length || 30) + 6} className="p-12 text-center text-muted">
                            No timesheet records found for {matrixMonth}/{matrixYear}.
                          </td>
                        </tr>
                      ) : (
                        mapRows((row, idx) => {
                          const avgDailyHours = (row.summary?.totalMinutesWorked && row.summary?.totalPresent)
                            ? formatMinutesToHours(Math.round(row.summary.totalMinutesWorked / row.summary.totalPresent))
                            : '0h';

                          return (
                            <tr 
                              key={row.email || idx} 
                              className={`border-b border-solid border-line transition-colors hover:bg-view-raised/60 ${idx % 2 === 1 ? 'bg-view-raised/30' : ''}`}
                            >
                              <td className="py-2 px-3 font-bold text-accent tracking-wide text-left sticky left-0 bg-surface z-[2] tabular-nums whitespace-nowrap max-md:overflow-visible max-md:text-clip overflow-hidden text-ellipsis" title={row.emp_id || '—'}>
                                {row.emp_id || '—'}
                              </td>
                              <td className="py-2 px-3 font-semibold text-ink text-left sticky bg-surface z-[2] min-w-[175px]" style={{ left: grid.width('employee') }}>
                                <div className="truncate max-w-[170px]" title={row.emp_name}>
                                  {row.emp_name}
                                </div>
                                <div className="text-[11px] text-muted truncate max-w-[170px]">
                                  {row.email}
                                </div>
                              </td>
                              <td className="py-2 px-3 text-muted text-left">
                                {row.department}
                              </td>

                              {/* Day Columns (Column-wise In/Out + Duration Cell) */}
                              {(row.days || []).map((day, dIdx) => {
                                const cellDateStr = day.dateStr || monthlyMatrixData?.monthDates?.[dIdx]?.dateStr || '';
                                let boxCls = 'bg-transparent border-line';
                                let tagCls = 'bg-view-raised text-muted';
                                const minutes = day.record?.total_working_minutes || 0;
                                const inTimeFormatted = formatPunchTime(day.record?.in_time);
                                const outTimeFormatted = formatPunchTime(day.record?.out_time);

                                if (day.code === 'P') {
                                  boxCls = 'bg-emerald-500/8 border-emerald-500/25';
                                  tagCls = 'bg-emerald-500/18 text-emerald-800 dark:text-emerald-300';
                                } else if (day.code === 'HD') {
                                  boxCls = 'bg-orange-500/8 border-orange-500/25';
                                  tagCls = 'bg-orange-500/18 text-orange-800 dark:text-orange-300';
                                } else if (typeof day.code === 'string' && day.code.startsWith('SL')) {
                                  boxCls = 'bg-purple-500/8 border-purple-500/25';
                                  tagCls = 'bg-purple-500/18 text-purple-800 dark:text-purple-300';
                                } else if (day.code === 'PR' || day.code === 'R') {
                                  boxCls = 'bg-indigo-500/8 border-indigo-500/25';
                                  tagCls = 'bg-indigo-500/18 text-indigo-800 dark:text-indigo-300';
                                } else if (day.code === 'WO' || day.code === 'WO-P') {
                                  boxCls = 'bg-view-raised/50 border-line';
                                  tagCls = 'bg-view-raised text-muted';
                                } else if (day.code === 'H' || day.code === 'H-P') {
                                  boxCls = 'bg-sky-500/8 border-sky-500/25';
                                  tagCls = 'bg-sky-500/18 text-sky-800 dark:text-sky-300';
                                } else if (day.code === 'A') {
                                  boxCls = 'bg-red-500/8 border-red-500/25';
                                  tagCls = 'bg-red-500/18 text-red-800 dark:text-red-300';
                                }

                                const isClickable = (isAdmin || isHodOrManager) && day.code !== '—' && Boolean(cellDateStr);

                                return (
                                  <td 
                                    key={cellDateStr || dIdx} 
                                    className="py-1.5 px-1 border-l border-solid border-line min-w-[96px] max-w-[120px] align-middle"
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
                                      className={`p-1.5 rounded-lg border border-solid text-center transition-all ${boxCls} ${isClickable ? 'cursor-pointer hover:brightness-95 dark:hover:brightness-110' : 'cursor-default'}`}
                                      title={`Date: ${cellDateStr || '—'}\nIn: ${inTimeFormatted || '—'}\nOut: ${outTimeFormatted || (day.record?.in_time ? 'Working...' : '—')}\nDuration: ${minutes > 0 ? formatMinutesToHours(minutes) : (day.record?.in_time ? '0h' : '0h')}\nStatus: ${day.label || day.code}${isClickable ? '\n(Click to correct punch)' : ''}`}
                                    >
                                      {/* Line 1: Code Tag + Working Hours */}
                                      <div className="flex items-center justify-center gap-1 text-[11px] font-bold tabular-nums">
                                        <span className={`text-[10px] px-1 py-0.5 rounded ${tagCls}`}>
                                          {day.code}
                                        </span>
                                        <span className={minutes > 0 ? (minutes >= 480 ? 'text-emerald-700 dark:text-emerald-400' : 'text-orange-700 dark:text-orange-400') : 'text-inherit'}>
                                          {minutes > 0 
                                            ? formatMinutesToHours(minutes) 
                                            : (day.code === 'WO' ? 'Week Off' : (day.code === 'H' ? 'Holiday' : (day.code === 'A' ? '0h' : '—')))}
                                        </span>
                                      </div>

                                      {/* Line 2: In - Out Timestamps */}
                                      <div className="text-[10px] mt-0.5 truncate tabular-nums">
                                        {inTimeFormatted ? (
                                          <>
                                            <span className="text-emerald-600 dark:text-emerald-400 font-semibold">{inTimeFormatted}</span>
                                            <span className="mx-0.5 text-muted">-</span>
                                            <span className={`font-semibold ${outTimeFormatted ? 'text-blue-600 dark:text-blue-400' : 'text-orange-600 dark:text-orange-400'}`}>
                                              {outTimeFormatted || 'Work...'}
                                            </span>
                                          </>
                                        ) : (
                                          <span className="text-muted opacity-60">
                                            {day.code === 'WO' ? 'Sunday' : (day.code === 'H' ? 'Holiday' : 'No Punch')}
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  </td>
                                );
                              })}

                              {/* Summary Columns */}
                              <td className="py-2 px-3 font-extrabold text-blue-600 dark:text-blue-400 bg-blue-500/8 border-l-2 border-solid border-line text-[13px] whitespace-nowrap tabular-nums">
                                {row.summary?.totalHoursFormatted || '0h'}
                              </td>
                              <td className="py-2 px-2 font-bold text-emerald-600 dark:text-emerald-400 text-[13px] tabular-nums">
                                {row.summary?.totalPresent || 0}
                              </td>
                              <td className="py-2 px-2 font-bold text-sky-600 dark:text-sky-400 text-xs whitespace-nowrap tabular-nums">
                                {avgDailyHours}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                  </div>
                  </>
                   )}
                </AttendanceGrid>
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
        <div className={`flex flex-col gap-2.5 ${attendanceStyles.policyPanel}`}>
          {/* Multi-Shift Selector Navigation Bar (Company/Branch/Configure/Badge are unified in Bar 1 + Bar 2 Row 2) */}
          {activeShiftsList.length > 1 && (
            <div className="crm-saas-card card px-4 py-3 bg-surface rounded-xl border border-solid border-line flex items-center gap-2.5 flex-wrap">
              <span className="text-[13px] font-bold text-muted">
                Configured Shifts ({activeShiftsList.length}):
              </span>
              <div className="flex gap-2 flex-wrap">
                {activeShiftsList.map((shift, idx) => (
                  <button
                    key={shift.id || idx}
                    type="button"
                    onClick={() => setActiveShiftIndex(idx)}
                    className={`px-3.5 py-1.5 rounded-lg border border-solid text-[13px] font-bold cursor-pointer flex items-center gap-1.5 transition-all ${
                      activeShiftIndex === idx
                        ? 'border-accent bg-accent text-white shadow-xs'
                        : 'border-line bg-canvas text-ink hover:border-accent/40'
                    }`}
                  >
                    <span>{shift.shift_name}</span>
                    <span className="opacity-85 text-xs font-medium tabular-nums">
                      ({formatTime12h(shift.start_time)} – {formatTime12h(shift.end_time)})
                    </span>
                    {shift.is_default && (
                      <span className={`text-[11px] px-1.5 py-0.5 rounded font-extrabold ${
                        activeShiftIndex === idx ? 'bg-white/25 text-white' : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      }`}>
                        Default
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Grid Layout: Active Shift Timings & Short Leaves */}
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,320px),1fr))] gap-5">
            
            {/* Card 1: Shift Hours */}
            <div className="crm-saas-card p-6 bg-view-surface border border-solid border-line rounded-2xl">
              <div data-panel-toolbar="" className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2.5">
                  <Clock className="text-accent" size={20} />
                  <h3 className="text-base font-bold m-0 text-ink">
                    {currentShift.shift_name || 'Regular Shift'} Timings
                  </h3>
                </div>
                {currentShift.is_default && (
                  <span className="text-xs px-2.5 py-0.5 rounded-full bg-accent/10 text-accent font-bold">
                    Primary Shift
                  </span>
                )}
              </div>

              <div className="flex flex-col gap-3">
                <div data-panel-toolbar="" className="flex items-center justify-between px-4 py-3 bg-canvas rounded-xl border border-solid border-line">
                  <div>
                    <span className="text-[11px] text-muted uppercase font-semibold tracking-wide">Shift Start Time</span>
                    <div className="text-xl font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">
                      {formatTime12h(currentShift.start_time)}
                    </div>
                  </div>
                  <ArrowRight size={18} className="text-muted" />
                  <div>
                    <span className="text-[11px] text-muted uppercase font-semibold tracking-wide">Shift End Time</span>
                    <div className="text-xl font-extrabold text-blue-600 dark:text-blue-400 tabular-nums">
                      {formatTime12h(currentShift.end_time)}
                    </div>
                  </div>
                </div>

                <div className="px-4 py-3 bg-emerald-500/8 rounded-xl border border-solid border-emerald-500/25">
                  <div className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-bold text-[13px]">
                    <Sparkles size={15} /> {currentShift.grace_minutes ?? 5}-Minute Morning Grace Period
                  </div>
                  <p className="text-xs text-muted m-0 mt-1 leading-relaxed">
                    Punching in within <strong>{currentShift.grace_minutes ?? 5} minutes</strong> of shift start time ({formatTime12h(currentShift.start_time)}) is marked as <strong>Present (0 deduction)</strong>. No short leave is consumed.
                  </p>
                </div>
              </div>
            </div>

            {/* Card 2: Monthly Short Leave Quota */}
            <div className="crm-saas-card p-6 bg-view-surface border border-solid border-line rounded-2xl">
              <div data-panel-toolbar="" className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2.5">
                  <Calendar className="text-amber-600 dark:text-amber-400" size={20} />
                  <h3 className="text-base font-bold m-0 text-ink">Monthly Short Leaves</h3>
                </div>
                <span className="text-xs px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-300 font-extrabold tabular-nums">
                  Total: {Number(currentShift.short_leave_1_quota ?? 2) + Number(currentShift.short_leave_2_quota ?? 2)} / Month
                </span>
              </div>

              <div className="flex flex-col gap-3">
                {/* Short Leave 1 */}
                <div className="px-4 py-3 bg-canvas rounded-xl border border-solid border-line">
                  <div data-panel-toolbar="" className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-ink">
                      {currentShift.short_leave_1_name || '20-Minute Short Leave'}
                    </span>
                    <span className="text-xs font-bold text-blue-700 dark:text-blue-300 bg-blue-500/12 px-2 py-0.5 rounded-md tabular-nums">
                      Quota: {currentShift.short_leave_1_quota ?? 2} Allowed
                    </span>
                  </div>
                  <div className="text-xs text-muted mt-1.5 leading-relaxed">
                    • Duration Allowance: <strong>{currentShift.short_leave_1_minutes ?? 20} Minutes</strong><br />
                    • Permitted for morning late arrivals or evening early departures.
                  </div>
                </div>

                {/* Short Leave 2 */}
                <div className="px-4 py-3 bg-canvas rounded-xl border border-solid border-line">
                  <div data-panel-toolbar="" className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-ink">
                      {currentShift.short_leave_2_name || '2-Hour Short Leave'}
                    </span>
                    <span className="text-xs font-bold text-purple-700 dark:text-purple-300 bg-purple-500/12 px-2 py-0.5 rounded-md tabular-nums">
                      Quota: {currentShift.short_leave_2_quota ?? 2} Allowed
                    </span>
                  </div>
                  <div className="text-xs text-muted mt-1.5 leading-relaxed">
                    • Duration Allowance: <strong>{currentShift.short_leave_2_minutes ?? 120} Minutes</strong><br />
                    • Permitted for emergency doctor visits or official external duties.
                  </div>
                </div>
              </div>
            </div>

          </div>

          {/* Configured Shifts Master Table (Interactive Column Resizing & Multi-Shift Overview) */}
          <div className="crm-saas-card p-6 bg-view-surface border border-solid border-line rounded-2xl">
            <div data-panel-toolbar="" className="flex items-center justify-between mb-4 flex-wrap gap-3">
              <div>
                <div className="flex items-center gap-2.5 flex-wrap">
                  <FileSpreadsheet className="text-accent" size={20} />
                  <h3 className="text-lg font-extrabold m-0 text-ink">
                    Configured Shifts Master Table
                  </h3>
                  <span className="text-xs px-2.5 py-0.5 rounded-full bg-accent/10 text-accent font-bold tabular-nums">
                    {activeShiftsList.length} {activeShiftsList.length === 1 ? 'Shift' : 'Shifts'} Registered
                  </span>
                </div>
                <p className="hidden md:block text-xs text-muted m-0 mt-1">
                  {tenantShiftPolicy?.company_name || selectedShiftPolicyCompany} • Plant: {selectedShiftPolicyBranch}. Click any row to view its penalty matrix or click Edit to modify.
                </p>
              </div>

              <div className="flex items-center gap-2 flex-wrap ml-auto shrink-0 justify-end">
                {(isAdmin || isMasterAdmin) && (
                  <button
                    type="button"
                    onClick={() => handleOpenShiftConfig()}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-solid border-accent bg-accent/10 hover:bg-accent/15 text-accent text-[13px] font-bold cursor-pointer transition-colors"
                    title="Add or Edit Shifts"
                  >
                    <Plus size={15} /> Add / Manage Shifts
                  </button>
                )}
              </div>
            </div>

            <AttendancePage
              rows={activeShiftsList} filters={[selectedShiftPolicyCompany, selectedShiftPolicyBranch]}>
              {mapRows => (
              <MobileTableView id="Attendance/AttendanceModule-ShiftsMaster" view={shiftViewMode} hideToggle={true}>
                <table data-column-resize-managed="true" className="w-full table-fixed border-collapse text-left text-[13px]" style={{ minWidth: `${getShiftTotalWidth()}px` }}>
                  <thead>
                    <tr className="bg-canvas border-b-2 border-solid border-line text-left">
                      <th className="py-3 px-3.5 font-bold relative box-border" style={{ width: `${shiftColWidths.code}px` }}>
                        <span>Shift Code</span>
                        <ColumnResizer colKey="code" isResizing={shiftResizingCol === 'code'} onResizeStart={handleShiftResizeStart} onReset={resetShiftColWidth} />
                      </th>
                      <th className="py-3 px-3.5 font-bold relative box-border" style={{ width: `${shiftColWidths.shift_name}px` }}>
                        <span>Shift Name</span>
                        <ColumnResizer colKey="shift_name" isResizing={shiftResizingCol === 'shift_name'} onResizeStart={handleShiftResizeStart} onReset={resetShiftColWidth} />
                      </th>
                      <th className="py-3 px-3.5 font-bold relative box-border" style={{ width: `${shiftColWidths.timings}px` }}>
                        <span>Timings (Start – End)</span>
                        <ColumnResizer colKey="timings" isResizing={shiftResizingCol === 'timings'} onResizeStart={handleShiftResizeStart} onReset={resetShiftColWidth} />
                      </th>
                      <th className="py-3 px-3.5 font-bold relative box-border" style={{ width: `${shiftColWidths.grace}px` }}>
                        <span>Grace Period</span>
                        <ColumnResizer colKey="grace" isResizing={shiftResizingCol === 'grace'} onResizeStart={handleShiftResizeStart} onReset={resetShiftColWidth} />
                      </th>
                      <th className="py-3 px-3.5 font-bold relative box-border" style={{ width: `${shiftColWidths.short_leave_1}px` }}>
                        <span>Short Leave 1</span>
                        <ColumnResizer colKey="short_leave_1" isResizing={shiftResizingCol === 'short_leave_1'} onResizeStart={handleShiftResizeStart} onReset={resetShiftColWidth} />
                      </th>
                      <th className="py-3 px-3.5 font-bold relative box-border" style={{ width: `${shiftColWidths.short_leave_2}px` }}>
                        <span>Short Leave 2</span>
                        <ColumnResizer colKey="short_leave_2" isResizing={shiftResizingCol === 'short_leave_2'} onResizeStart={handleShiftResizeStart} onReset={resetShiftColWidth} />
                      </th>
                      <th className="py-3 px-3.5 font-bold relative box-border" style={{ width: `${shiftColWidths.min_hours}px` }}>
                        <span>Min Work Mins</span>
                        <ColumnResizer colKey="min_hours" isResizing={shiftResizingCol === 'min_hours'} onResizeStart={handleShiftResizeStart} onReset={resetShiftColWidth} />
                      </th>
                      <th className="py-3 px-3.5 font-bold relative box-border" style={{ width: `${shiftColWidths.status}px` }}>
                        <span>Default Status</span>
                        <ColumnResizer colKey="status" isResizing={shiftResizingCol === 'status'} onResizeStart={handleShiftResizeStart} onReset={resetShiftColWidth} />
                      </th>
                      <th className="min-w-[110px] py-3 px-3.5 font-bold relative box-border">
                        <span>Action</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {mapRows((shift, idx) => {
                      const isSelected = activeShiftIndex === idx;
                      return (
                        <tr
                          key={shift.id || idx}
                          onClick={() => setActiveShiftIndex(idx)}
                          className={`border-b border-solid border-line cursor-pointer transition-colors ${isSelected ? 'bg-blue-500/8' : 'hover:bg-view-raised/60'}`}
                        >
                          <td className="py-3 px-3.5">
                            <span className="font-mono font-bold text-xs px-2 py-0.5 rounded bg-canvas border border-solid border-line text-ink">
                              {shift.shift_code || `SHIFT_${idx + 1}`}
                            </span>
                          </td>
                          <td className="py-3 px-3.5 font-bold text-ink">
                            <div className="flex items-center gap-1.5">
                              <span>{shift.shift_name}</span>
                              {shift.is_default && (
                                <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-extrabold">
                                  Default
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-3.5 tabular-nums">
                            <span className="font-bold text-blue-600 dark:text-blue-400">
                              {formatTime12h(shift.start_time)}
                            </span>
                            <span className="mx-1.5 text-muted">–</span>
                            <span className="font-bold text-emerald-600 dark:text-emerald-400">
                              {formatTime12h(shift.end_time)}
                            </span>
                          </td>
                          <td className="py-3 px-3.5 font-semibold text-ink tabular-nums">
                            {shift.grace_minutes ?? 5} Mins
                          </td>
                          <td className="py-3 px-3.5 text-xs text-muted tabular-nums">
                            <strong className="text-ink">{shift.short_leave_1_minutes ?? 20}m</strong> ({shift.short_leave_1_quota ?? 2}/mo)
                          </td>
                          <td className="py-3 px-3.5 text-xs text-muted tabular-nums">
                            <strong className="text-ink">{shift.short_leave_2_minutes ?? 120}m</strong> ({shift.short_leave_2_quota ?? 2}/mo)
                          </td>
                          <td className="py-3 px-3.5 text-xs text-muted tabular-nums">
                            Half: {shift.min_half_day_minutes ?? 270}m • Full: {shift.min_full_day_minutes ?? 450}m
                          </td>
                          <td className="py-3 px-3.5">
                            {shift.is_default ? (
                              <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">✅ Primary Default</span>
                            ) : (
                              <span className="text-xs text-muted">Alternative</span>
                            )}
                          </td>
                          <td className="py-3 px-3.5">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveShiftIndex(idx);
                                }}
                                className={`px-2.5 py-1 rounded-md border border-solid text-xs font-bold cursor-pointer transition-colors ${
                                  isSelected
                                    ? 'border-accent bg-accent text-white'
                                    : 'border-line bg-canvas text-ink hover:border-accent/40'
                                }`}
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
                                  className="crm-saas-btn-secondary flex items-center gap-1 px-2.5 py-1 rounded-md border border-solid border-line text-xs font-bold cursor-pointer"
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
               )}
            </AttendancePage>
          </div>

          {/* Rules Matrix & Penalties Table */}
          <div className="crm-saas-card p-6 bg-view-surface border border-solid border-line rounded-2xl">
            <div data-panel-toolbar="" className="flex items-center justify-between mb-4 flex-wrap gap-2">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="text-orange-600 dark:text-orange-400" size={20} />
                <h3 className="text-base font-bold m-0 text-ink">
                  Attendance Status & Penalty Evaluation Matrix ({currentShift.shift_name})
                </h3>
              </div>
              <span className="text-xs text-muted italic tabular-nums">
                Evaluated against {formatTime12h(currentShift.start_time)} to {formatTime12h(currentShift.end_time)}
              </span>
            </div>

            <AttendanceGrid id="thresholds" widths={{ condition: 245, threshold: 260, status: 185, credit: 165 }}>
              {grid => (
              <MobileTableView id="Attendance/AttendanceModule-6" view={shiftViewMode} hideToggle={true}><table data-column-resize-managed="true" className="w-full table-fixed border-collapse text-left text-[13px]" style={{ minWidth: grid.minWidth }}>
                <thead>
                  <tr className="bg-canvas border-b-2 border-solid border-line text-left">
                    <th className="py-3 px-4 font-bold" style={grid.column('condition')}>Condition / Scenario{grid.handle('condition')}</th>
                    <th className="py-3 px-4 font-bold" style={grid.column('threshold')}>Time Window / Threshold{grid.handle('threshold')}</th>
                    <th className="py-3 px-4 font-bold" style={grid.column('status')}>Resulting Status{grid.handle('status')}</th>
                    <th className="py-3 px-4 font-bold" style={grid.column('credit')}>Payable Credit</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b border-solid border-line">
                    <td className="py-3 px-4 font-semibold text-ink">On-Time Arrival / Grace Period</td>
                    <td className="py-3 px-4 text-muted">Within {currentShift.grace_minutes ?? 5} mins of {formatTime12h(currentShift.start_time)}</td>
                    <td className="py-3 px-4"><span className="text-emerald-600 dark:text-emerald-400 font-bold">✅ Present</span></td>
                    <td className="py-3 px-4 font-bold text-ink tabular-nums">1.0 Day</td>
                  </tr>
                  <tr className="border-b border-solid border-line">
                    <td className="py-3 px-4 font-semibold text-ink">{currentShift.short_leave_1_name || 'Short Leave 1'}</td>
                    <td className="py-3 px-4 text-muted">Within {currentShift.short_leave_1_minutes ?? 20} mins after grace period</td>
                    <td className="py-3 px-4"><span className="text-blue-600 dark:text-blue-400 font-bold">🔵 Short Leave ({currentShift.short_leave_1_minutes ?? 20}M)</span></td>
                    <td className="py-3 px-4 font-bold text-ink tabular-nums">1.0 Day</td>
                  </tr>
                  <tr className="border-b border-solid border-line">
                    <td className="py-3 px-4 font-semibold text-ink">{currentShift.short_leave_2_name || 'Short Leave 2'}</td>
                    <td className="py-3 px-4 text-muted">Within {currentShift.short_leave_2_minutes ?? 120} mins of shift start</td>
                    <td className="py-3 px-4"><span className="text-purple-600 dark:text-purple-400 font-bold">🟣 Short Leave ({Math.round((currentShift.short_leave_2_minutes ?? 120) / 60)}H)</span></td>
                    <td className="py-3 px-4 font-bold text-ink tabular-nums">1.0 Day</td>
                  </tr>
                  <tr className="border-b border-solid border-line bg-orange-500/5">
                    <td className="py-3 px-4 font-semibold text-ink">Late Arrival after Short Leave Cutoff</td>
                    <td className="py-3 px-4 text-muted">Beyond {currentShift.short_leave_2_minutes ?? 120} minutes</td>
                    <td className="py-3 px-4"><span className="text-orange-600 dark:text-orange-400 font-bold">⚠️ Half Day</span></td>
                    <td className="py-3 px-4 font-bold text-orange-600 dark:text-orange-400 tabular-nums">0.5 Day</td>
                  </tr>
                  <tr className="border-b border-solid border-line bg-orange-500/5">
                    <td className="py-3 px-4 font-semibold text-ink">Early Departure before Shift End</td>
                    <td className="py-3 px-4 text-muted">Before {formatTime12h(currentShift.end_time)} without approved leave</td>
                    <td className="py-3 px-4"><span className="text-orange-600 dark:text-orange-400 font-bold">⚠️ Half Day</span></td>
                    <td className="py-3 px-4 font-bold text-orange-600 dark:text-orange-400 tabular-nums">0.5 Day</td>
                  </tr>
                  <tr className="border-b border-solid border-line bg-red-500/5">
                    <td className="py-3 px-4 font-semibold text-ink">Total Working Hours &lt; {Math.round(((currentShift.min_half_day_minutes ?? 270) / 60) * 10) / 10}h</td>
                    <td className="py-3 px-4 text-muted">Under {currentShift.min_half_day_minutes ?? 270} Total Minutes</td>
                    <td className="py-3 px-4"><span className="text-red-600 dark:text-red-400 font-bold">❌ Absent</span></td>
                    <td className="py-3 px-4 font-bold text-red-600 dark:text-red-400 tabular-nums">0.0 Day</td>
                  </tr>
                </tbody>
              </table></MobileTableView>
               )}
            </AttendanceGrid>
          </div>

          {/* GPS Discipline & Auto Punch-Out Policy (Admin/Master Admin) */}
          {(isAdmin || isMasterAdmin) && (
            <div className="crm-saas-card p-3 sm:p-4 bg-view-surface rounded-2xl border border-solid border-line flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-solid border-line pb-2.5">
                <div className="flex items-center gap-2 min-w-0">
                  <ShieldAlert size={18} className="text-red-500 shrink-0" />
                  <div>
                    <h3 className="text-sm sm:text-[15px] font-bold m-0 text-ink">GPS Discipline &amp; Auto Punch-Out Policy</h3>
                    <p className="text-[11.5px] text-muted m-0">
                      Sirf <strong>Live Tracking (Field Force)</strong> staff par duty hours me lagu hoga. <strong>GPS ON + Internet OFF</strong> par koi alert ya auto punch-out nahi hoga.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink cursor-pointer px-2.5 py-1 rounded-lg border border-solid border-line bg-canvas">
                    <input
                      type="checkbox"
                      checked={Boolean(gpsDisciplineSettings?.enabled)}
                      onChange={(e) => setGpsDisciplineSettings(prev => ({ ...prev, enabled: e.target.checked }))}
                    />
                    Policy {gpsDisciplineSettings?.enabled ? 'ON' : 'OFF'}
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink cursor-pointer px-2.5 py-1 rounded-lg border border-solid border-line bg-canvas">
                    <input
                      type="checkbox"
                      checked={Boolean(gpsDisciplineSettings?.auto_punch_out_enabled)}
                      onChange={(e) => setGpsDisciplineSettings(prev => ({ ...prev, auto_punch_out_enabled: e.target.checked }))}
                    />
                    Auto Punch-Out {gpsDisciplineSettings?.auto_punch_out_enabled ? 'ON' : 'OFF'}
                  </label>
                  <button
                    type="button"
                    disabled={savingGpsDiscipline || gpsSettingsScope !== gpsScope}
                    onClick={handleSaveGpsDisciplinePolicy}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border-0 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60 whitespace-nowrap"
                  >
                    <ShieldCheck size={13} /> {savingGpsDiscipline ? 'Saving...' : 'Save GPS Policy'}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-3 text-xs">
                {Object.entries({ tracking_missing_enabled: 'Missing location & device alerts',
                  local_alerts_enabled: 'Android offline reminders', device_check_enabled: 'Review device changes'
                }).map(([key,label]) => (
                  <label key={key} className="inline-flex items-center gap-1.5">
                    <input type="checkbox" checked={gpsDisciplineSettings[key] === true}
                      disabled={savingGpsDiscipline || gpsSettingsScope !== gpsScope}
                      onChange={e => setGpsDisciplineSettings(prev => ({ ...prev, [key]: e.target.checked }))} />
                    {label}
                  </label>
                ))}
              </div>
              <p className="text-xs text-muted">Missing updates use the same alert times. The final limit opens a review without deducting time.</p>
              {gpsDisciplineToast && (
                <div className={`px-3 py-2 rounded-lg text-xs font-semibold border border-solid ${
                  gpsDisciplineToast.type === 'success'
                    ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                    : 'bg-red-500/12 text-red-700 dark:text-red-300 border-red-500/30'
                }`}>
                  {gpsDisciplineToast.message}
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                {[
                  { key: 'alert_1_minutes', label: 'Alert 1/4 (Min)', min: 1 },
                  { key: 'alert_2_minutes', label: 'Alert 2/4 (Min)', min: 2 },
                  { key: 'alert_3_minutes', label: 'Alert 3/4 + HOD (Min)', min: 3 },
                  { key: 'alert_4_minutes', label: 'Alert 4/4 Final Timer (Min)', min: 4 },
                  { key: 'auto_punch_out_minutes', label: 'Auto Punch-Out (Min)', min: 5 },
                  { key: 'max_off_count', label: 'Max OFF Count (HOD)', min: 1 }
                ].map(field => (
                  <div key={field.key} className="flex flex-col gap-1">
                    <label className="text-[11px] font-semibold text-muted">{field.label}</label>
                    <input
                      type="number"
                      min={field.min}
                      max={field.key === 'max_off_count' ? 50 : 360}
                      className="crm-saas-input w-full px-2.5 py-1.5 rounded-lg border border-solid border-line bg-canvas text-ink text-xs font-bold tabular-nums"
                      value={gpsDisciplineSettings?.[field.key] ?? DEFAULT_GPS_DISCIPLINE_POLICY[field.key]}
                      onChange={(e) => setGpsDisciplineSettings(prev => ({
                        ...prev,
                        [field.key]: Math.max(field.min, Number(e.target.value) || field.min)
                      }))}
                    />
                  </div>
                ))}
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-semibold text-muted">Exempt Employees (comma-separated emails — optional)</label>
                <input
                  type="text"
                  className="crm-saas-input w-full px-2.5 py-1.5 rounded-lg border border-solid border-line bg-canvas text-ink text-xs"
                  placeholder="e.g. director@company.com, specialcase@company.com"
                  value={gpsExemptEmailsText}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setGpsExemptEmailsText(raw);
                    setGpsDisciplineSettings(prev => ({
                      ...prev,
                      exempt_emails: raw.split(/[\n,;]+/).map(s => s.trim().toLowerCase()).filter(Boolean)
                    }));
                  }}
                />
              </div>
            </div>
          )}

          {/* Policy Notes / Guidelines */}
          <div className="hidden md:block crm-saas-card card px-6 py-5 bg-blue-500/6 border border-solid border-blue-500/20 rounded-2xl">
            <div className="flex items-center gap-2 mb-2 text-accent font-bold text-sm">
              <Info size={18} /> Important Policy Notes
            </div>
            <ul className="m-0 pl-5 text-[13px] text-muted leading-relaxed space-y-1">
              <li><strong>Multi-Shift Assignment</strong>: Employees are evaluated against their assigned shift in User Management. Auto-detect assigns the primary default shift.</li>
              <li><strong>Max 1 Short Leave Per Day</strong>: An employee can avail only 1 short leave per calendar day (either arrival or departure).</li>
              <li><strong>Quota Exhaustion</strong>: Once monthly short leaves are consumed, late arrivals automatically trigger a <strong>Half Day</strong> deduction.</li>
              <li><strong>Missing Punch Regularization</strong>: Submit requests under <strong>Missing Punch / Regularize</strong> tab for HOD approval.</li>
              <li><strong>Offline Punching</strong>: GPS pin and timestamp will be saved locally and auto-synced when online.</li>
            </ul>
          </div>

          {/* Configure Shift Policy Modal (Admin/Master Admin) */}
          {showShiftConfigModal && shiftConfigForm && (
            <div className="crm-saas-modal-backdrop fixed inset-0 z-[9999] flex items-center justify-center p-4">
              <div data-panel-dialog="" className="crm-saas-modal w-full max-w-[750px] rounded-2xl p-6 max-h-[90vh] overflow-y-auto">
                <div data-panel-toolbar="" className="flex items-center justify-between mb-5 border-b border-solid border-line pb-3">
                  <div className="flex items-center gap-2.5">
                    <Settings size={22} className="text-accent" />
                    <div>
                      <h3 className="text-lg font-extrabold m-0 text-ink">
                        Configure Shift Policy ({shiftConfigForm.company_name})
                      </h3>
                      <p className="text-xs text-muted m-0 mt-0.5">
                        Plant/Branch: {shiftConfigForm.branch_name} • Add, update or reconfigure shift timings
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowShiftConfigModal(false)}
                    className="bg-transparent border-0 cursor-pointer text-muted hover:text-ink p-1 rounded-lg transition-colors"
                  >
                    <X size={20} />
                  </button>
                </div>

                {shiftConfigToast && (
                  <div className={`px-4 py-3 rounded-lg mb-4 text-[13px] font-semibold border border-solid ${
                    shiftConfigToast.type === 'success'
                      ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                      : 'bg-red-500/10 text-red-700 dark:text-red-300 border-red-500/30'
                  }`}>
                    {shiftConfigToast.message}
                  </div>
                )}

                <form onSubmit={handleSaveShiftConfig} className="flex flex-col gap-5">
                  
                  {/* Shifts List Editor */}
                  <div className="flex flex-col gap-4">
                    {shiftConfigForm.shifts.map((shift, idx) => (
                      <div className="crm-saas-card p-4 rounded-2xl border border-solid border-line bg-view-surface flex flex-col gap-3" key={shift.id || idx}>
                        <div data-panel-toolbar="" className="flex items-center justify-between border-b border-solid border-line pb-2">
                          <span className="text-sm font-extrabold text-accent">
                            Shift #{idx + 1}
                          </span>
                          <div className="flex items-center gap-3">
                            <label className="text-xs font-semibold flex items-center gap-1.5 cursor-pointer text-ink">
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
                                className="bg-transparent border-0 text-red-500 hover:text-red-600 cursor-pointer text-xs font-bold"
                              >
                                Remove
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Name & Code */}
                        <div data-form-grid="" className="grid grid-cols-[2fr_1fr] gap-3">
                          <div>
                            <label className="block text-xs font-semibold text-muted mb-1">
                              Shift Name *
                            </label>
                            <input
                              className="crm-saas-input w-full px-2.5 py-2 rounded-lg border border-solid border-line bg-surface text-ink text-[13px]"
                              type="text"
                              required
                              value={shift.shift_name}
                              onChange={(e) => {
                                const updated = [...shiftConfigForm.shifts];
                                updated[idx].shift_name = e.target.value;
                                setShiftConfigForm({ ...shiftConfigForm, shifts: updated });
                              }}
                            />
                          </div>

                          <div>
                            <label className="block text-xs font-semibold text-muted mb-1">
                              Shift Code *
                            </label>
                            <input
                              className="crm-saas-input w-full px-2.5 py-2 rounded-lg border border-solid border-line bg-surface text-ink text-[13px] font-mono"
                              type="text"
                              required
                              value={shift.shift_code}
                              onChange={(e) => {
                                const updated = [...shiftConfigForm.shifts];
                                updated[idx].shift_code = e.target.value.toUpperCase();
                                setShiftConfigForm({ ...shiftConfigForm, shifts: updated });
                              }}
                            />
                          </div>
                        </div>

                        {/* Start Time, End Time & Grace */}
                        <div data-form-grid="" className="grid grid-cols-3 gap-3">
                          <div>
                            <label className="block text-xs font-semibold text-muted mb-1">
                              Start Time (24h) *
                            </label>
                            <input
                              className="crm-saas-input w-full px-2.5 py-2 rounded-lg border border-solid border-line bg-surface text-ink text-[13px] tabular-nums"
                              type="time"
                              required
                              value={shift.start_time}
                              onChange={(e) => {
                                const updated = [...shiftConfigForm.shifts];
                                updated[idx].start_time = e.target.value;
                                setShiftConfigForm({ ...shiftConfigForm, shifts: updated });
                              }}
                            />
                          </div>

                          <div>
                            <label className="block text-xs font-semibold text-muted mb-1">
                              End Time (24h) *
                            </label>
                            <input
                              className="crm-saas-input w-full px-2.5 py-2 rounded-lg border border-solid border-line bg-surface text-ink text-[13px] tabular-nums"
                              type="time"
                              required
                              value={shift.end_time}
                              onChange={(e) => {
                                const updated = [...shiftConfigForm.shifts];
                                updated[idx].end_time = e.target.value;
                                setShiftConfigForm({ ...shiftConfigForm, shifts: updated });
                              }}
                            />
                          </div>

                          <div>
                            <label className="block text-xs font-semibold text-muted mb-1">
                              Grace Period (Mins) *
                            </label>
                            <input
                              className="crm-saas-input w-full px-2.5 py-2 rounded-lg border border-solid border-line bg-surface text-ink text-[13px] tabular-nums"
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
                            />
                          </div>
                        </div>

                        {/* Short Leaves 1 & 2 */}
                        <div data-form-grid="" className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs font-semibold text-muted mb-1">
                              Short Leave 1 Mins & Quota
                            </label>
                            <div className="flex gap-1.5">
                              <input
                                className="crm-saas-input flex-1 px-2 py-2 rounded-lg border border-solid border-line bg-surface text-ink text-xs tabular-nums"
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
                              />
                              <input
                                className="crm-saas-input w-20 px-2 py-2 rounded-lg border border-solid border-line bg-surface text-ink text-xs tabular-nums"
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
                              />
                            </div>
                          </div>

                          <div>
                            <label className="block text-xs font-semibold text-muted mb-1">
                              Short Leave 2 Mins & Quota
                            </label>
                            <div className="flex gap-1.5">
                              <input
                                className="crm-saas-input flex-1 px-2 py-2 rounded-lg border border-solid border-line bg-surface text-ink text-xs tabular-nums"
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
                              />
                              <input
                                className="crm-saas-input w-20 px-2 py-2 rounded-lg border border-solid border-line bg-surface text-ink text-xs tabular-nums"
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
                      className="py-2.5 px-4 rounded-lg border border-dashed border-accent bg-accent/6 hover:bg-accent/12 text-accent text-[13px] font-bold cursor-pointer flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Plus size={16} /> Add Another Shift
                    </button>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center justify-end gap-3 border-t border-solid border-line pt-4">
                    <button
                      type="button"
                      onClick={() => setShowShiftConfigModal(false)}
                      className="crm-saas-btn-secondary px-4 py-2 rounded-lg border border-solid border-line text-[13px] font-semibold cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingShiftConfig}
                      className="crm-saas-btn-primary px-5 py-2 rounded-lg border-0 text-white text-[13px] font-bold cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 shadow-xs"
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
        <div className={`flex flex-col gap-2.5 ${attendanceStyles.policyPanel}`}>
          {/* Admin/HOD Policy Configurator Card (Company/Branch/Save/Badge are unified in Bar 1 + Bar 2 Row 2) */}
              {isHodOrManager ? (
                <div className="crm-saas-card p-4 bg-view-surface rounded-2xl border border-solid border-line">
                  <div data-panel-toolbar="" className="flex items-center justify-between mb-3 flex-wrap gap-2">
                    <div className="flex items-center gap-2">
                      <Settings size={18} className="text-accent" />
                      <div>
                        <h3 className="text-sm font-bold m-0 text-ink">Leave Policy &amp; Quota Settings ({selectedLeaveCompany} • {selectedLeaveBranch})</h3>
                        <p className="hidden md:block text-[11.5px] text-muted m-0">
                          Annual quotas, EL 1-year lock-in, CPL rules &amp; weekly attendance policy
                        </p>
                      </div>
                    </div>
                  </div>

                  <form onSubmit={handleSaveLeavePolicy} className="flex flex-col gap-5">
                    {/* Section 1: Core Annual Quotas */}
                    <div>
                      <h4 className="text-sm font-bold m-0 mb-3 text-ink">1. Annual Leave Quotas & Entitlements</h4>
                      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-4">
                        <div>
                          <label className="block text-xs font-semibold text-muted mb-1.5">
                            Casual Leave (CL) Quota (Days/Year)
                          </label>
                          <input
                            className="crm-saas-input w-full px-3 py-2 rounded-lg border border-solid border-line bg-canvas text-ink text-sm tabular-nums"
                            type="number"
                            min="0"
                            max="30"
                            value={leavePolicyForm.cl_quota_annual}
                            onChange={(e) => setLeavePolicyForm({ ...leavePolicyForm, cl_quota_annual: e.target.value })}
                          />
                          <span className="text-[11px] text-emerald-600 dark:text-emerald-400">Unlocked from Day-1 of joining</span>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-muted mb-1.5">
                            Sick Leave (SL) Quota (Days/Year)
                          </label>
                          <input
                            className="crm-saas-input w-full px-3 py-2 rounded-lg border border-solid border-line bg-canvas text-ink text-sm tabular-nums"
                            type="number"
                            min="0"
                            max="30"
                            value={leavePolicyForm.sl_quota_annual}
                            onChange={(e) => setLeavePolicyForm({ ...leavePolicyForm, sl_quota_annual: e.target.value })}
                          />
                          <span className="text-[11px] text-emerald-600 dark:text-emerald-400">Medical and health emergencies</span>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-muted mb-1.5">
                            Earned Leave (EL) Quota (Days/Year)
                          </label>
                          <input
                            className="crm-saas-input w-full px-3 py-2 rounded-lg border border-solid border-line bg-canvas text-ink text-sm tabular-nums"
                            type="number"
                            min="0"
                            max="45"
                            value={leavePolicyForm.el_quota_annual}
                            onChange={(e) => setLeavePolicyForm({ ...leavePolicyForm, el_quota_annual: e.target.value })}
                          />
                          <span className="text-[11px] text-purple-600 dark:text-purple-400">Annual privilege leave accumulation</span>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-muted mb-1.5">
                            EL Probation Lock-in (Months)
                          </label>
                          <input
                            className="crm-saas-input w-full px-3 py-2 rounded-lg border border-solid border-line bg-canvas text-ink text-sm tabular-nums"
                            type="number"
                            min="0"
                            max="24"
                            value={leavePolicyForm.el_lockin_months}
                            onChange={(e) => setLeavePolicyForm({ ...leavePolicyForm, el_lockin_months: e.target.value })}
                          />
                          <span className="text-[11px] text-amber-600 dark:text-amber-400">Blocked for first 12 months (probation)</span>
                        </div>
                      </div>
                    </div>

                    {/* Section 2: Compensatory Off (CPL) Policy */}
                    <div className="border-t border-dashed border-line pt-4">
                      <h4 className="text-sm font-bold m-0 mb-3 text-ink">2. Compensatory Off (CPL) Earning & Expiry Rules</h4>
                      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-4">
                        <div>
                          <label className="flex items-center gap-2 text-[13px] font-semibold text-ink cursor-pointer mb-1.5">
                            <input
                              type="checkbox"
                              checked={leavePolicyForm.cpl_enabled}
                              onChange={(e) => setLeavePolicyForm({ ...leavePolicyForm, cpl_enabled: e.target.checked })}
                            />
                            Enable Compensatory Off (CPL)
                          </label>
                          <span className="text-[11px] text-muted">Allows employees to earn and avail comp-off days</span>
                        </div>

                        <div>
                          <label className="flex items-center gap-2 text-[13px] font-semibold text-ink cursor-pointer mb-1.5">
                            <input
                              type="checkbox"
                              checked={leavePolicyForm.cpl_auto_sunday}
                              onChange={(e) => setLeavePolicyForm({ ...leavePolicyForm, cpl_auto_sunday: e.target.checked })}
                            />
                            Auto-credit CPL on Sunday / Holiday Work
                          </label>
                          <span className="text-[11px] text-muted">Automatically awards CPL credit when working on weekly offs</span>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-muted mb-1.5">
                            CPL Validity Window (Days)
                          </label>
                          <input
                            className="crm-saas-input w-full px-3 py-2 rounded-lg border border-solid border-line bg-canvas text-ink text-sm tabular-nums"
                            type="number"
                            min="15"
                            max="365"
                            value={leavePolicyForm.cpl_validity_days}
                            onChange={(e) => setLeavePolicyForm({ ...leavePolicyForm, cpl_validity_days: e.target.value })}
                          />
                          <span className="text-[11px] text-indigo-600 dark:text-indigo-400">CPL expires after 60 days if unavailed</span>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-muted mb-1.5">
                            Min Hours for 1 CPL / 0.5 CPL
                          </label>
                          <div className="flex gap-1.5 items-center">
                            <input
                              className="crm-saas-input w-1/2 px-3 py-2 rounded-lg border border-solid border-line bg-canvas text-ink text-sm tabular-nums"
                              type="number"
                              step="0.5"
                              value={leavePolicyForm.cpl_min_hours_full}
                              onChange={(e) => setLeavePolicyForm({ ...leavePolicyForm, cpl_min_hours_full: e.target.value })}
                              placeholder="Full (8h)"
                            />
                            <input
                              className="crm-saas-input w-1/2 px-3 py-2 rounded-lg border border-solid border-line bg-canvas text-ink text-sm tabular-nums"
                              type="number"
                              step="0.5"
                              value={leavePolicyForm.cpl_min_hours_half}
                              onChange={(e) => setLeavePolicyForm({ ...leavePolicyForm, cpl_min_hours_half: e.target.value })}
                              placeholder="Half (4.5h)"
                            />
                          </div>
                          <span className="text-[11px] text-muted">Full day hours (8h) / Half day hours (4.5h)</span>
                        </div>
                      </div>
                    </div>

                    {/* Section 3: Sunday & Sandwich Rules */}
                    <div className="border-t border-dashed border-line pt-4">
                      <h4 className="text-sm font-bold m-0 mb-3 text-ink">3. Weekly Attendance & Sandwich Rule Enforcement</h4>
                      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-4">
                        <div className="p-3.5 bg-canvas rounded-xl border border-solid border-line">
                          <label className="flex items-center gap-2 text-[13px] font-bold text-ink cursor-pointer mb-1.5">
                            <input
                              type="checkbox"
                              checked={leavePolicyForm.enable_min_weekly_days_for_sunday}
                              onChange={(e) => setLeavePolicyForm({ ...leavePolicyForm, enable_min_weekly_days_for_sunday: e.target.checked })}
                            />
                            Require Min 3 Working Days for Paid Sunday
                          </label>
                          <p className="text-xs text-muted m-0 mb-2 leading-snug">
                            If employee takes &gt; 3 days leave in a week, Sunday weekly off is deducted as unpaid. (Optional policy toggle).
                          </p>
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-muted">Min Days:</span>
                            <input
                              className="crm-saas-input w-[70px] px-2 py-1.5 rounded-lg border border-solid border-line bg-surface text-ink text-[13px] tabular-nums"
                              type="number"
                              min="1"
                              max="6"
                              value={leavePolicyForm.min_weekly_working_days}
                              onChange={(e) => setLeavePolicyForm({ ...leavePolicyForm, min_weekly_working_days: e.target.value })}
                            />
                          </div>
                        </div>

                        <div className="p-3.5 bg-canvas rounded-xl border border-solid border-line">
                          <label className="flex items-center gap-2 text-[13px] font-bold text-ink cursor-pointer mb-1.5">
                            <input
                              type="checkbox"
                              checked={leavePolicyForm.enable_sandwich_rule}
                              onChange={(e) => setLeavePolicyForm({ ...leavePolicyForm, enable_sandwich_rule: e.target.checked })}
                            />
                            Sandwich Rule on Unapproved Leaves
                          </label>
                          <p className="text-xs text-muted m-0 mb-2 leading-snug">
                            Deducts weekend as unpaid if employee is absent without prior approved leave on both Saturday and Monday.
                          </p>
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-muted">Mode:</span>
                            <select
                              className="crm-saas-input px-2.5 py-1.5 rounded-lg border border-solid border-line bg-surface text-ink text-[13px]"
                              value={leavePolicyForm.sandwich_mode}
                              onChange={(e) => setLeavePolicyForm({ ...leavePolicyForm, sandwich_mode: e.target.value })}
                            >
                              <option value="UNAPPROVED_ONLY">Unapproved Leaves Only (Approved CL/SL protected)</option>
                              <option value="STRICT">Strict (All Leaves sandwich weekend)</option>
                            </select>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Submit Button */}
                    <div className="flex justify-end mt-1">
                      <button
                        type="submit"
                        disabled={savingLeavePolicy}
                        className="crm-saas-btn-primary flex items-center gap-1.5 px-5 py-2.5 rounded-lg border-0 text-white font-bold text-sm cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 shadow-sm"
                      >
                        <Check size={16} /> {savingLeavePolicy ? 'Saving Changes...' : 'Save Leave Policy'}
                      </button>
                    </div>
                  </form>
                </div>
              ) : null}

              {/* Employee Handbook & Guidelines Cards */}
              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-4">
                <div className="crm-saas-card p-5 bg-view-surface rounded-2xl border border-solid border-line border-t-[3px] border-t-blue-600">
                  <h4 className="m-0 mb-2 text-[15px] font-bold text-blue-600 dark:text-blue-400">Casual Leave (CL) Guidelines</h4>
                  <p className="m-0 text-xs text-muted leading-relaxed">
                    8 days annual entitlement. Unlocked on Day-1 of joining. Used for urgent personal matters, festivals, or family events with prior intimation to HOD.
                  </p>
                </div>

                <div className="crm-saas-card p-5 bg-view-surface rounded-2xl border border-solid border-line border-t-[3px] border-t-emerald-600">
                  <h4 className="m-0 mb-2 text-[15px] font-bold text-emerald-600 dark:text-emerald-400">Sick Leave (SL) Guidelines</h4>
                  <p className="m-0 text-xs text-muted leading-relaxed">
                    6 days annual entitlement. Unlocked on Day-1 of joining for medical illnesses and unexpected health recovery. HOD may request medical certificate for absences &gt; 2 days.
                  </p>
                </div>

                <div className="crm-saas-card p-5 bg-view-surface rounded-2xl border border-solid border-line border-t-[3px] border-t-purple-600">
                  <h4 className="m-0 mb-2 text-[15px] font-bold text-purple-600 dark:text-purple-400">Earned Leave (EL) & Probation Rules</h4>
                  <p className="m-0 text-xs text-muted leading-relaxed">
                    15 days/year accrual. Locked during the 1st year (12 months probation). Unlocks on the 1st work anniversary and remains valid for 3 years, eligible for encashment as per policy.
                  </p>
                </div>

                <div className="crm-saas-card p-5 bg-view-surface rounded-2xl border border-solid border-line border-t-[3px] border-t-indigo-600">
                  <h4 className="m-0 mb-2 text-[15px] font-bold text-indigo-600 dark:text-indigo-400">Compensatory Off (CPL) Policy</h4>
                  <p className="m-0 text-xs text-muted leading-relaxed">
                    Earned when working on Sundays or Gazetted Holidays (8h = 1 day, 4.5h = 0.5 day) or granted by HOD. Valid for 60 days from work date. 100% paid when availed.
                  </p>
                </div>
              </div>

              {/* ========================================================================================= */}
              {/* CONFIGURED COMPANY LEAVE POLICIES MASTER DIRECTORY TABLE */}
              {/* ========================================================================================= */}
              <div className="crm-saas-card p-5 bg-view-surface rounded-2xl border border-solid border-line flex flex-col gap-4">
                <div data-panel-toolbar="" className="flex items-center justify-between flex-wrap gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                      <Building size={20} />
                    </div>
                    <div>
                      <h3 className="m-0 text-base font-bold text-ink">
                        {isMasterAdmin ? 'Configured Company Leave Policies Directory' : `${resolvedWorkspaceCompany || selectedLeaveCompany} Leave Policy Overview`}
                      </h3>
                      <p className="m-0 mt-0.5 text-xs text-muted">
                        {isMasterAdmin
                          ? 'Live multi-tenant summary of configured annual leave quotas, CPL accrual rules, and sandwich policies across all entities.'
                          : `Configured annual leave quotas, CPL accrual rules, and sandwich policies for ${resolvedWorkspaceCompany || selectedLeaveCompany}.`}
                      </p>
                    </div>
                  </div>
                </div>

                <AttendancePage
                  rows={displayedPolicies} filters={[selectedLeaveCompany, selectedLeaveBranch]}>
                  {mapRows => (
                  <MobileTableView id="Attendance/AttendanceModule-LeavePoliciesMaster" view={leavePolicyViewMode} hideToggle={true}>
                    <table data-column-resize-managed="true" className="w-full table-fixed border-collapse text-left text-[13px]" style={{ minWidth: `${getLeaveTotalWidth()}px` }}>
                      <thead>
                        <tr className="bg-canvas border-b-2 border-solid border-line text-left">
                          <th className="py-3 px-3.5 font-bold relative box-border" style={{ width: `${leaveColWidths.company}px` }}>
                            <span>Company / Tenant</span>
                            <ColumnResizer colKey="company" isResizing={leaveResizingCol === 'company'} onResizeStart={handleLeaveResizeStart} onReset={resetLeaveColWidth} />
                          </th>
                          <th className="py-3 px-3.5 font-bold relative box-border" style={{ width: `${leaveColWidths.cl_sl}px` }}>
                            <span>CL & SL Quotas</span>
                            <ColumnResizer colKey="cl_sl" isResizing={leaveResizingCol === 'cl_sl'} onResizeStart={handleLeaveResizeStart} onReset={resetLeaveColWidth} />
                          </th>
                          <th className="py-3 px-3.5 font-bold relative box-border" style={{ width: `${leaveColWidths.el}px` }}>
                            <span>Earned Leave (EL)</span>
                            <ColumnResizer colKey="el" isResizing={leaveResizingCol === 'el'} onResizeStart={handleLeaveResizeStart} onReset={resetLeaveColWidth} />
                          </th>
                          <th className="py-3 px-3.5 font-bold relative box-border" style={{ width: `${leaveColWidths.cpl}px` }}>
                            <span>Comp-Off (CPL)</span>
                            <ColumnResizer colKey="cpl" isResizing={leaveResizingCol === 'cpl'} onResizeStart={handleLeaveResizeStart} onReset={resetLeaveColWidth} />
                          </th>
                          <th className="py-3 px-3.5 font-bold relative box-border" style={{ width: `${leaveColWidths.rules}px` }}>
                            <span>Attendance Rules</span>
                            <ColumnResizer colKey="rules" isResizing={leaveResizingCol === 'rules'} onResizeStart={handleLeaveResizeStart} onReset={resetLeaveColWidth} />
                          </th>
                          <th className="py-3 px-3.5 font-bold relative box-border" style={{ width: `${leaveColWidths.updated}px` }}>
                            <span>Last Updated</span>
                            <ColumnResizer colKey="updated" isResizing={leaveResizingCol === 'updated'} onResizeStart={handleLeaveResizeStart} onReset={resetLeaveColWidth} />
                          </th>
                          <th className="min-w-[110px] py-3 px-3.5 font-bold relative box-border">
                            <span>Action</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {(() => {
                          if (displayedPolicies.length === 0) {
                            return (
                              <tr>
                                <td colSpan={7} className="p-8 text-center text-muted">
                                  {loadingAllLeavePolicies ? 'Loading configured leave policies...' : 'No leave policies configured yet.'}
                                </td>
                              </tr>
                            );
                          }

                          return mapRows((pol) => {
                            const isSelected = pol.company_name === selectedLeaveCompany;
                            const lp = pol.leave_policy || {};
                            const cp = lp.cpl_policy || {};

                            return (
                              <tr
                                key={pol.tenant_id}
                                className={`border-b border-solid border-line transition-colors ${isSelected ? 'bg-emerald-500/8' : 'hover:bg-view-raised/60'}`}
                              >
                                <td className="py-3 px-3.5">
                                  <div className="flex flex-col gap-0.5">
                                    <div className="flex items-center gap-1.5">
                                      <span className="font-bold text-ink">
                                        {pol.company_name}
                                      </span>
                                      {isSelected && (
                                        <span className="text-[11px] font-bold px-1.5 py-0.5 rounded bg-emerald-500 text-white">
                                          Active
                                        </span>
                                      )}
                                    </div>
                                    <span className="text-xs text-accent font-bold font-mono">
                                      {pol.tenant_code || (pol.company_name?.includes('SuPuja') ? 'TNT00001' : pol.company_name?.includes('Testing') ? 'TNT00003' : 'TNT00002')}
                                    </span>
                                    <span className="text-[11px] text-muted">
                                      Branch: {pol.branch_name || 'All Branches (Default)'}
                                    </span>
                                  </div>
                                </td>

                                <td className="py-3 px-3.5">
                                  <div className="flex gap-1.5 flex-wrap tabular-nums">
                                    <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-blue-500/12 text-blue-700 dark:text-blue-300">
                                      {lp.cl_quota_annual ?? 8} CL/yr
                                    </span>
                                    <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-emerald-500/12 text-emerald-700 dark:text-emerald-300">
                                      {lp.sl_quota_annual ?? 6} SL/yr
                                    </span>
                                  </div>
                                </td>

                                <td className="py-3 px-3.5">
                                  <div className="flex flex-col gap-0.5 tabular-nums">
                                    <span className="font-semibold text-ink">
                                      {lp.el_quota_annual ?? 15} Days/yr
                                    </span>
                                    <span className="text-xs text-muted">
                                      Lock-in: {lp.el_lockin_months ?? 12}m • Valid: {lp.el_validity_years ?? 3}y
                                    </span>
                                  </div>
                                </td>

                                <td className="py-3 px-3.5">
                                  <div className="flex flex-col gap-0.5 tabular-nums">
                                    <div className="flex items-center gap-1.5">
                                      <span className={`inline-block w-2 h-2 rounded-full ${cp.enabled !== false ? 'bg-emerald-500' : 'bg-red-500'}`} />
                                      <span className={`font-semibold ${cp.enabled !== false ? 'text-ink' : 'text-muted'}`}>
                                        {cp.enabled !== false ? `Active (${cp.validity_days ?? 60}d)` : 'Disabled'}
                                      </span>
                                    </div>
                                    <span className="text-xs text-muted">
                                      Full: {cp.min_work_hours_full_cpl ?? 8.0}h • Half: {cp.min_work_hours_half_cpl ?? 4.5}h
                                      {cp.auto_credit_on_sunday_work !== false ? ' • Sunday Auto' : ''}
                                    </span>
                                  </div>
                                </td>

                                <td className="py-3 px-3.5">
                                  <div className="flex flex-col gap-0.5">
                                    <span className="text-xs text-ink">
                                      🥪 Sandwich: <strong>{lp.sandwich_mode === 'STRICT' ? 'Strict' : (lp.enable_sandwich_rule !== false ? 'Unapproved' : 'Off')}</strong>
                                    </span>
                                    <span className="text-xs text-muted">
                                      📅 Sunday: {lp.enable_min_weekly_days_for_sunday ? `Min ${lp.min_weekly_working_days ?? 3}d req` : 'Standard'}
                                    </span>
                                  </div>
                                </td>

                                <td className="py-3 px-3.5">
                                  <div className="flex flex-col gap-0.5">
                                    <span className="text-xs text-ink font-medium tabular-nums">
                                      {pol.updated_at ? new Date(pol.updated_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }) : 'System Default'}
                                    </span>
                                    <span className="text-[11px] text-muted">
                                      By: {pol.updated_by || 'Admin'}
                                    </span>
                                  </div>
                                </td>

                                <td className="py-3 px-3.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedLeaveCompany(pol.company_name);
                                      fetchLeavePolicyForCompany(pol.company_name);
                                      if (typeof window !== 'undefined') {
                                        window.scrollTo({ top: 300, behavior: 'smooth' });
                                      }
                                    }}
                                    className={`px-2.5 py-1.5 rounded-md border border-solid text-xs font-semibold cursor-pointer transition-colors ${
                                      isSelected
                                        ? 'border-accent bg-accent text-white'
                                        : 'border-line bg-canvas text-ink hover:border-accent/40'
                                    }`}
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
                   )}
                </AttendancePage>
              </div>

        </div>
      )}


      {/* ========================================================================================= */}
      {/* TAB 8: OFFICE GEOFENCING & GPS BOUNDARY POLICY */}
      {/* ========================================================================================= */}
      {activeTab === 'geofencing' && visibleTabs.some(t => t.id === 'geofencing') && (
        <div className={`flex flex-col gap-2.5 ${attendanceStyles.policyPanel}`}>
          {/* Toast Notification (Company/Branch/Save/Status are unified in Bar 1 + Bar 2 Row 2) */}
          {geofenceToast && (
            <div className={`px-3 py-2 rounded-lg text-xs font-semibold border border-solid ${
              geofenceToast.type === 'success'
                ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                : 'bg-red-500/10 text-red-700 dark:text-red-300 border-red-500/30'
            }`}>
              {geofenceToast.message}
            </div>
          )}

          <div className="flex flex-wrap gap-2 text-xs font-semibold text-muted" aria-live="polite">
            {unsavedFence && <span className="text-amber-600">Unsaved changes · Click Save Geofence</span>}
            {fenceReady && geofenceSettings.inherited && <span>Using tenant defaults. Saving creates a plant override.</span>}
            {fenceReady && !geofenceSettings.configured && <span>New policy · Review campus assignments before enabling.</span>}
            {fenceReady && geofenceSettings.enable_geofence && !geofenceSettings.geofence_locations.some(l => l.is_active !== false) &&
              <span className="text-red-600">No active campus. Office and Hybrid punches will need a configured campus.</span>}
            {selectedShiftPolicyBranch === 'All Branches' && <span>All Branches sets defaults. Existing plant overrides remain active.</span>}
          </div>
          <GeofenceControls settings={geofenceSettings} onChange={setGeofenceSettings} disabled={!fenceReady || savingGeofence} />
          <GpsBoundaryTester
            key={JSON.stringify([fenceKey, fenceRefresh, geofenceSettings.accuracy_m, geofenceSettings.freshness_s,
              geofenceSettings.geofence_locations.map(l => [l.id, l.latitude, l.longitude, l.radius_meters, l.is_active, l.branch_code, l.name])])}
            settings={geofenceSettings} branch={geofenceSettings.branch_code === '*' ? 'All branches' : geofenceSettings.branch_code || selectedShiftPolicyBranch}
            ready={fenceReady && !savingGeofence}
          />

          {/* Configured Office Geofence Locations Master Table */}
          <div className="crm-saas-card p-6 bg-view-surface border border-solid border-line rounded-2xl">
            <div data-panel-toolbar="" className="flex items-center justify-between mb-4 flex-wrap gap-3">
              <div>
                <div className="flex items-center gap-2.5 flex-wrap">
                  <Building className="text-sky-500" size={20} />
                  <h3 className="text-lg font-extrabold m-0 text-ink">
                    Configured Office Geofence Locations
                  </h3>
                  <span className="text-xs px-2.5 py-0.5 rounded-full bg-sky-500/12 text-sky-600 dark:text-sky-400 font-bold tabular-nums">
                    {geofenceSettings.geofence_locations.length} {geofenceSettings.geofence_locations.length === 1 ? 'Location' : 'Locations'} Registered
                  </span>
                </div>
                <p className="text-xs text-muted m-0 mt-1">
                  Campuses and manufacturing units where employee GPS punches are verified.
                </p>
              </div>

              <div className="flex items-center gap-2 flex-wrap ml-auto shrink-0 justify-end">
                {(isAdmin || isMasterAdmin) && (
                  <button
                    type="button"
                    disabled={!fenceReady || savingGeofence} onClick={handleOpenAddLocation}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-solid border-sky-500/50 bg-sky-500/10 hover:bg-sky-500/18 text-sky-600 dark:text-sky-400 text-[13px] font-bold cursor-pointer transition-colors"
                  >
                    <Plus size={15} /> Add Office Campus
                  </button>
                )}
              </div>
            </div>

            {geofenceSettings.geofence_locations.length === 0 ? (
              <div className="py-10 px-4 text-center bg-canvas rounded-xl border border-dashed border-line">
                <MapPin size={36} className="text-muted mx-auto mb-3 block opacity-60" />
                <h4 className="m-0 mb-1.5 text-base font-bold text-ink">
                  No Office Locations Configured
                </h4>
                <p className="text-[13px] text-muted m-0 mb-4">
                  Add your office or factory coordinates with an allowed boundary radius (e.g. 200m) to enforce attendance geofencing.
                </p>
                {(isAdmin || isMasterAdmin) && (
                  <button
                    type="button"
                    disabled={!fenceReady || savingGeofence} onClick={handleOpenAddLocation}
                    className="px-4 py-2 rounded-lg border-0 bg-sky-500 hover:bg-sky-600 text-white text-[13px] font-bold cursor-pointer transition-colors"
                  >
                    + Add First Office Campus
                  </button>
                )}
              </div>
            ) : (
              <AttendancePage
                rows={geofenceSettings.geofence_locations} filters={[selectedShiftPolicyCompany, selectedShiftPolicyBranch]}>
                {mapRows => (
                <MobileTableView id="Attendance/AttendanceModule-GeofenceMaster" view={geofenceViewMode} hideToggle={true}>
                  <table data-column-resize-managed="true" className="w-full table-fixed border-collapse text-left text-[13px]" style={{ minWidth: `${getGeofenceTotalWidth()}px` }}>
                    <thead>
                      <tr className="bg-canvas border-b-2 border-solid border-line text-left">
                        <th className="py-3 px-3.5 font-bold relative box-border" style={{ width: `${geofenceColWidths.name}px` }}>
                          <span>Campus Name</span>
                          <ColumnResizer colKey="name" isResizing={geofenceResizingCol === 'name'} onResizeStart={handleGeofenceResizeStart} onReset={resetGeofenceColWidth} />
                        </th>
                        <th className="py-3 px-3.5 font-bold relative box-border" style={{ width: `${geofenceColWidths.branch}px` }}>
                          <span>Branch / Plant</span>
                          <ColumnResizer colKey="branch" isResizing={geofenceResizingCol === 'branch'} onResizeStart={handleGeofenceResizeStart} onReset={resetGeofenceColWidth} />
                        </th>
                        <th className="py-3 px-3.5 font-bold relative box-border" style={{ width: `${geofenceColWidths.coordinates}px` }}>
                          <span>GPS Coordinates</span>
                          <ColumnResizer colKey="coordinates" isResizing={geofenceResizingCol === 'coordinates'} onResizeStart={handleGeofenceResizeStart} onReset={resetGeofenceColWidth} />
                        </th>
                        <th className="py-3 px-3.5 font-bold relative box-border" style={{ width: `${geofenceColWidths.radius}px` }}>
                          <span>Allowed Radius</span>
                          <ColumnResizer colKey="radius" isResizing={geofenceResizingCol === 'radius'} onResizeStart={handleGeofenceResizeStart} onReset={resetGeofenceColWidth} />
                        </th>
                        <th className="py-3 px-3.5 font-bold relative box-border" style={{ width: `${geofenceColWidths.address}px` }}>
                          <span>Address / Landmark</span>
                          <ColumnResizer colKey="address" isResizing={geofenceResizingCol === 'address'} onResizeStart={handleGeofenceResizeStart} onReset={resetGeofenceColWidth} />
                        </th>
                        <th className="py-3 px-3.5 font-bold relative box-border" style={{ width: `${geofenceColWidths.status}px` }}>
                          <span>Status</span>
                          <ColumnResizer colKey="status" isResizing={geofenceResizingCol === 'status'} onResizeStart={handleGeofenceResizeStart} onReset={resetGeofenceColWidth} />
                        </th>
                        <th className="min-w-[110px] py-3 px-3.5 font-bold relative box-border">
                          <span>Actions</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {mapRows((loc, idx) => (
                        <tr key={loc.id || idx} className="border-b border-solid border-line hover:bg-view-raised/60 transition-colors">
                          <td className="py-3 px-3.5 font-bold text-ink">
                            <div className="flex items-center gap-1.5">
                              <MapPin size={16} className="text-sky-500 shrink-0" />
                              <span>{loc.name}</span>
                            </div>
                          </td>
                          <td className="py-3 px-3.5">
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-view-raised text-ink text-xs font-semibold border border-solid border-line">
                              <Building size={12} className="text-sky-500" />
                              <span>{loc.branch_code} — {loc.branch_name || (selectedShiftPolicyBranch !== 'All Branches' ? selectedShiftPolicyBranch : 'All Branches')}</span>
                            </span>
                          </td>
                          <td className="py-3 px-3.5">
                            <a
                              href={`https://www.google.com/maps?q=${loc.latitude},${loc.longitude}`}
                              target="_blank"
                              rel="noreferrer"
                              className="font-mono font-semibold text-sky-600 dark:text-sky-400 no-underline hover:underline tabular-nums"
                            >
                              {Number(loc.latitude).toFixed(4)}, {Number(loc.longitude).toFixed(4)} ↗
                            </a>
                          </td>
                          <td className="py-3 px-3.5 font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                            {loc.radius_meters || 200} Meters
                          </td>
                          <td className="py-3 px-3.5 text-muted">
                            {loc.address || '—'}
                          </td>
                          <td className="py-3 px-3.5">
                            {loc.is_active !== false ? (
                              <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">🟢 Active</span>
                            ) : (
                              <span className="text-xs text-muted">⚪ Inactive</span>
                            )}
                          </td>
                          <td className="py-3 px-3.5">
                            <div className="flex items-center gap-1.5">
                              {(isAdmin || isMasterAdmin) && (
                                <>
                                  <button
                                    type="button"
                                    disabled={!fenceReady || savingGeofence} onClick={() => handleEditLocation(idx)}
                                    className="crm-saas-btn-secondary flex items-center gap-1 px-2.5 py-1 rounded-md border border-solid border-line text-xs cursor-pointer"
                                    title="Edit Location"
                                  >
                                    <Edit2 size={12} /> Edit
                                  </button>
                                  <button
                                    type="button"
                                    disabled={!fenceReady || savingGeofence} onClick={() => handleRemoveLocation(idx)}
                                    className="flex items-center px-2 py-1 rounded-md border border-solid border-red-500/30 bg-red-500/10 hover:bg-red-500/20 text-red-600 dark:text-red-400 text-xs cursor-pointer transition-colors"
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
                 )}
              </AttendancePage>
            )}
          </div>

          {/* Add / Edit Office Campus Modal */}
          {showLocationModal && (
            <div className="crm-saas-modal-backdrop fixed inset-0 z-[9999] flex items-center justify-center p-4">
              <div data-panel-dialog="" className="crm-saas-modal box-border w-full rounded-2xl p-4 sm:p-5 max-h-[92dvh] overflow-y-auto" style={{ maxWidth: 1120 }}>
                <div data-panel-toolbar="" className="flex items-center justify-between mb-5 border-b border-solid border-line pb-3">
                  <div className="flex items-center gap-2.5">
                    <MapPin size={22} className="text-sky-500" />
                    <div>
                      <h3 className="text-lg font-extrabold m-0 text-ink">
                        {editingLocationIndex !== null ? 'Edit Office Geofence' : 'Add Office Geofence Campus'}
                      </h3>
                      <p className="text-xs text-muted m-0 mt-0.5">
                        Set campus coordinates and allowed check-in radius
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowLocationModal(false)}
                    className="bg-transparent border-0 cursor-pointer text-muted hover:text-ink p-1 rounded-lg transition-colors"
                  >
                    <X size={20} />
                  </button>
                </div>

                <form onSubmit={handleSaveLocationForm} className="@container flex flex-col gap-4">
                  <div className="grid grid-cols-1 gap-4 @min-[780px]:grid-cols-2">
                    <div className="min-w-0 flex flex-col gap-3">
                      {/* Branch / Plant Selector */}
                      <div>
                        <label className="block text-[13px] font-semibold text-ink mb-1.5">
                          Branch / Manufacturing Plant *
                        </label>
                        <UniversalBranchSelect
                          mode="filter"
                          valueField="name"
                          value={locationForm.branch_name || selectedShiftPolicyBranch}
                          disabled={selectedShiftPolicyBranch !== 'All Branches'}
                          onChange={(val) => setLocationForm({ ...locationForm, branch_name: val })}
                          branches={scopedPolicyBranches}
                          allValue="All Branches"
                          allLabel="All Branches (Company-wide Default)"
                          hideAllOption
                          title="BRANCH / MANUFACTURING PLANT"
                          portalZIndex={110050}
                        />
                      </div>

                      <div>
                        <label className="block text-[13px] font-semibold text-ink mb-1.5">
                          Campus / Unit Name *
                        </label>
                        <input
                          className="crm-saas-input w-full px-3 py-2 rounded-lg border border-solid border-line bg-canvas text-ink text-sm"
                          type="text"
                          required
                          placeholder="e.g. Ludhiana Main Plant (NSMLR)"
                          value={locationForm.name}
                          onChange={(e) => setLocationForm({ ...locationForm, name: e.target.value })}
                        />
                      </div>

                      {/* Coordinates with Auto-Detect */}
                      <div>
                        <div className="flex flex-wrap items-center justify-between mb-1.5 gap-2">
                          <label className="text-[13px] font-semibold text-ink">
                            GPS coordinates *
                          </label>
                          <button
                            type="button"
                            onClick={handleFetchCurrentCoordsForForm}
                            className="flex items-center gap-1 bg-transparent border-0 text-sky-600 dark:text-sky-400 hover:underline cursor-pointer text-xs font-bold"
                          >
                            <Navigation size={13} /> Use device GPS
                          </button>
                        </div>

                        <div data-form-grid="" className="grid grid-cols-2 gap-3">
                          <input
                            className="crm-saas-input w-full px-3 py-2 rounded-lg border border-solid border-line bg-canvas text-ink text-sm tabular-nums"
                            type="number"
                            step="any"
                            required
                            aria-label="Latitude" min="-90" max="90" placeholder="Latitude"
                            value={locationForm.latitude}
                            onChange={(e) => setLocationForm({ ...locationForm, latitude: e.target.value })}
                          />
                          <input
                            className="crm-saas-input w-full px-3 py-2 rounded-lg border border-solid border-line bg-canvas text-ink text-sm tabular-nums"
                            type="number"
                            step="any"
                            required
                            aria-label="Longitude" min="-180" max="180" placeholder="Longitude"
                            value={locationForm.longitude}
                            onChange={(e) => setLocationForm({ ...locationForm, longitude: e.target.value })}
                          />
                        </div>
                      </div>

                      {/* Allowed Radius */}
                      <div>
                        <label className="block text-[13px] font-semibold text-ink mb-1.5">
                          Allowed Check-in Radius (Meters) *
                        </label>
                        <div className="flex items-center gap-2 mb-1.5">
                          <input
                            className="crm-saas-input w-[120px] px-3 py-2 rounded-lg border border-solid border-line bg-canvas text-ink text-sm font-bold tabular-nums"
                            type="number"
                            aria-label="Allowed check-in radius in meters"
                            min="20"
                            max="10000"
                            required
                            value={locationForm.radius_meters}
                            onChange={(e) => setLocationForm({ ...locationForm, radius_meters: e.target.value === '' ? '' : Number(e.target.value) })}
                          />
                          <span className="text-[13px] text-muted">Meters</span>
                        </div>

                        <div className="flex gap-1.5 flex-wrap">
                          {[100, 200, 300, 500, 1000].map((r) => (
                            <button
                              key={r}
                              aria-pressed={locationForm.radius_meters === r}
                              type="button"
                              onClick={() => setLocationForm({ ...locationForm, radius_meters: r })}
                              className={`px-2.5 py-1 rounded-md border border-solid text-xs font-semibold cursor-pointer tabular-nums transition-colors ${
                                locationForm.radius_meters === r
                                  ? 'border-sky-500 bg-sky-500/15 text-sky-600 dark:text-sky-400'
                                  : 'border-line bg-canvas text-muted hover:text-ink'
                              }`}
                            >
                              {r}m {r === 200 ? '(Recommended)' : ''}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Address */}
                      <div>
                        <label className="block text-[13px] font-semibold text-ink mb-1.5">
                          Plant Address / Landmark
                        </label>
                        <input
                          className="crm-saas-input w-full px-3 py-2 rounded-lg border border-solid border-line bg-canvas text-ink text-sm"
                          type="text"
                          placeholder="e.g. Focal Point Phase V, Ludhiana"
                          value={locationForm.address}
                          onChange={(e) => setLocationForm({ ...locationForm, address: e.target.value })}
                        />
                      </div>

                      {/* Active Status */}
                      <label className="flex items-center gap-2 cursor-pointer text-[13px] font-semibold text-ink">
                        <input
                          type="checkbox"
                          checked={locationForm.is_active}
                          onChange={(e) => setLocationForm({ ...locationForm, is_active: e.target.checked })}
                          className="w-4 h-4"
                        />
                        Location is Active
                      </label>
                    </div>
                    <CampusRadiusMap campus={locationForm} />
                  </div>

                  {/* Actions */}
                  <div className="flex items-center justify-end gap-3 border-t border-solid border-line pt-4">
                    <button
                      type="button"
                      onClick={() => setShowLocationModal(false)}
                      className="crm-saas-btn-secondary px-4 py-2 rounded-lg border border-solid border-line text-[13px] font-semibold cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-5 py-2 rounded-lg border-0 bg-sky-500 hover:bg-sky-600 text-white text-[13px] font-bold cursor-pointer transition-colors"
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
        <div className="crm-saas-modal-backdrop fixed inset-0 z-[9999] flex items-center justify-center p-4">
          <div data-panel-dialog="" className="crm-saas-modal w-full max-w-[520px] rounded-2xl p-6 max-h-[90vh] overflow-y-auto">
            
            {/* Modal Header */}
            <div data-panel-toolbar="" className="flex items-center justify-between mb-5 border-b border-solid border-line pb-3">
              <div>
                <h3 className="text-lg font-bold m-0 text-ink">Apply Missing Attendance</h3>
                <p className="text-xs text-muted m-0 mt-0.5">
                  Request HOD approval for missed in/out punches
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowApplyModal(false)}
                className="bg-transparent border-0 cursor-pointer text-muted hover:text-ink p-1 rounded-lg transition-colors"
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSubmitRegularization} className="flex flex-col gap-4">
              
              {/* Date */}
              <div>
                <label className="text-[13px] font-semibold text-muted block mb-1.5">
                  Date of Missing Attendance *
                </label>
                <input
                  className="crm-saas-input w-full px-3 py-2 rounded-lg border border-solid border-line bg-canvas text-ink text-sm outline-none tabular-nums"
                  type="date"
                  required
                  max={getTodayDateString()}
                  value={applyForm.attendanceDate}
                  onChange={(e) => setApplyForm({ ...applyForm, attendanceDate: e.target.value })}
                />
              </div>

              {/* Request Type */}
              <div>
                <label className="text-[13px] font-semibold text-muted block mb-1.5">
                  What punch was missed? *
                </label>
                <div data-form-grid="" className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'MISSED_IN', label: 'Missed In' },
                    { id: 'MISSED_OUT', label: 'Missed Out' },
                    { id: 'BOTH', label: 'Both In & Out' }
                  ].map(t => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setApplyForm({ ...applyForm, requestType: t.id })}
                      className={`p-2 rounded-lg border border-solid font-semibold text-xs cursor-pointer transition-all ${
                        applyForm.requestType === t.id
                          ? 'border-accent bg-accent/12 text-accent ring-1 ring-accent/40'
                          : 'border-line bg-canvas text-ink hover:border-accent/40'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Requested In Time & Out Time */}
              <div data-form-grid="" className="grid grid-cols-2 gap-3">
                {(applyForm.requestType === 'MISSED_IN' || applyForm.requestType === 'BOTH') && (
                  <div>
                    <label className="text-[13px] font-semibold text-emerald-600 dark:text-emerald-400 block mb-1.5">
                      Correct In Time *
                    </label>
                    <input
                      className="crm-saas-input w-full px-3 py-2 rounded-lg border border-solid border-line bg-canvas text-ink text-sm outline-none tabular-nums"
                      type="time"
                      required
                      value={applyForm.requestedInTime}
                      onChange={(e) => setApplyForm({ ...applyForm, requestedInTime: e.target.value })}
                    />
                  </div>
                )}

                {(applyForm.requestType === 'MISSED_OUT' || applyForm.requestType === 'BOTH') && (
                  <div>
                    <label className="text-[13px] font-semibold text-red-600 dark:text-red-400 block mb-1.5">
                      Correct Out Time *
                    </label>
                    <input
                      className="crm-saas-input w-full px-3 py-2 rounded-lg border border-solid border-line bg-canvas text-ink text-sm outline-none tabular-nums"
                      type="time"
                      required
                      value={applyForm.requestedOutTime}
                      onChange={(e) => setApplyForm({ ...applyForm, requestedOutTime: e.target.value })}
                    />
                  </div>
                )}
              </div>

              {/* Reason Category */}
              <div>
                <label className="text-[13px] font-semibold text-muted block mb-1.5">
                  Reason Category *
                </label>
                <select
                  className="crm-saas-input w-full px-3 py-2 rounded-lg border border-solid border-line bg-canvas text-ink text-sm outline-none"
                  value={applyForm.reasonType}
                  onChange={(e) => setApplyForm({ ...applyForm, reasonType: e.target.value })}
                >
                  {REASON_CATEGORIES.map(c => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>

              {/* Explanation Textarea */}
              <div>
                <label className="text-[13px] font-semibold text-muted block mb-1.5">
                  Explanation & Details for HOD *
                </label>
                <textarea
                  className="crm-saas-input w-full px-3 py-2 rounded-lg border border-solid border-line bg-canvas text-ink text-sm outline-none resize-y"
                  rows={3}
                  required
                  placeholder="Explain why you missed punching in/out and provide necessary context..."
                  value={applyForm.reasonDetails}
                  onChange={(e) => setApplyForm({ ...applyForm, reasonDetails: e.target.value })}
                />
              </div>

              {/* Error or Success feedback */}
              {applyError && (
                <div className="p-2.5 rounded-lg bg-red-500/12 border border-solid border-red-500/25 text-red-700 dark:text-red-300 text-[13px] flex items-center gap-1.5">
                  <AlertCircle size={15} /> {applyError}
                </div>
              )}
              {applySuccess && (
                <div className="p-2.5 rounded-lg bg-emerald-500/12 border border-solid border-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-[13px] flex items-center gap-1.5">
                  <CheckCircle2 size={15} /> {applySuccess}
                </div>
              )}

              {/* Submit Buttons */}
              <div className="flex items-center justify-end gap-3 mt-1">
                <button
                  type="button"
                  onClick={() => setShowApplyModal(false)}
                  className="crm-saas-btn-secondary px-4 py-2 rounded-lg border border-solid border-line text-[13px] font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={applying}
                  className="crm-saas-btn-primary flex items-center gap-1.5 px-5 py-2 rounded-lg border-0 text-white text-[13px] font-semibold cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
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
        <div className="crm-saas-modal-backdrop fixed inset-0 z-[9999] flex items-center justify-center p-4">
          <div data-panel-dialog="" className="crm-saas-modal w-full max-w-[460px] rounded-2xl p-6">
            
            <div className="flex items-center gap-2.5 mb-4">
              <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                actionModal.type === 'APPROVE'
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'bg-red-500/15 text-red-700 dark:text-red-300'
              }`}>
                {actionModal.type === 'APPROVE' ? <CheckCircle2 size={20} /> : <XCircle size={20} />}
              </div>
              <div>
                <h3 className="text-lg font-bold m-0 text-ink">
                  {actionModal.type === 'APPROVE' ? 'Approve Regularization' : 'Reject Regularization'}
                </h3>
                <span className="text-xs text-muted">
                  Employee: <strong className="text-ink">{actionModal.request?.emp_name}</strong> • Date: <strong className="text-ink tabular-nums">{actionModal.request?.attendance_date}</strong>
                </span>
              </div>
            </div>

            {actionModal.type === 'APPROVE' ? (
              <p className="text-sm text-ink leading-relaxed m-0 mb-4">
                Approving this request will <strong>immediately update this employee's attendance record</strong> on <strong>{actionModal.request?.attendance_date}</strong> with the requested punch times.
              </p>
            ) : (
              <p className="text-sm text-ink leading-relaxed m-0 mb-4">
                Please specify the reason for rejecting this regularization request.
              </p>
            )}

            <div className="mb-5">
              <label className="text-xs font-semibold text-muted block mb-1.5">
                HOD Remarks {actionModal.type === 'REJECT' ? '*' : '(Optional)'}
              </label>
              <textarea
                className="crm-saas-input w-full px-3 py-2 rounded-lg border border-solid border-line bg-canvas text-ink text-sm outline-none resize-y"
                rows={2}
                placeholder={actionModal.type === 'APPROVE' ? 'e.g., Approved, verified with client schedule.' : 'e.g., Rejected due to unverified attendance.'}
                value={actionRemarks}
                onChange={(e) => setActionRemarks(e.target.value)}
              />
            </div>

            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                disabled={processingAction}
                onClick={() => { setActionModal(null); setActionRemarks(''); }}
                className="crm-saas-btn-secondary px-4 py-2 rounded-lg border border-solid border-line text-[13px] font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={processingAction}
                onClick={handleExecuteHodAction}
                className={`px-5 py-2 rounded-lg border-0 text-white text-[13px] font-semibold cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 transition-colors ${
                  actionModal.type === 'APPROVE' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-red-600 hover:bg-red-700'
                }`}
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
        <div className="crm-saas-modal-backdrop fixed inset-0 z-[9999] flex items-center justify-center p-4">
          <div data-panel-dialog="" className="crm-saas-modal w-full max-w-[480px] rounded-2xl p-6">
            
            <div className="flex items-center gap-2.5 mb-4">
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                bulkActionModal.type === 'APPROVE'
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'bg-red-500/15 text-red-700 dark:text-red-300'
              }`}>
                {bulkActionModal.type === 'APPROVE' ? <CheckCircle2 size={22} /> : <XCircle size={22} />}
              </div>
              <div>
                <h3 className="text-lg font-bold m-0 text-ink">
                  {bulkActionModal.type === 'APPROVE' ? 'Batch Approve Requests' : 'Batch Reject Requests'}
                </h3>
                <span className="text-xs text-muted">
                  Total Selected: <strong className="text-ink tabular-nums">{selectedHodRequests.size} requests</strong>
                </span>
              </div>
            </div>

            {bulkActionModal.type === 'APPROVE' ? (
              <p className="text-sm text-ink leading-relaxed m-0 mb-4">
                Are you sure you want to approve all <strong className="tabular-nums">{selectedHodRequests.size}</strong> selected regularization requests? This will <strong>instantly update all attendance records</strong> for their respective dates.
              </p>
            ) : (
              <p className="text-sm text-ink leading-relaxed m-0 mb-4">
                Please specify a reason for batch rejecting <strong className="tabular-nums">{selectedHodRequests.size}</strong> selected requests.
              </p>
            )}

            <div className="mb-5">
              <label className="text-xs font-semibold text-muted block mb-1.5">
                Batch Remarks {bulkActionModal.type === 'REJECT' ? '*' : '(Optional)'}
              </label>
              <textarea
                className="crm-saas-input w-full px-3 py-2 rounded-lg border border-solid border-line bg-canvas text-ink text-sm outline-none resize-y"
                rows={2}
                placeholder={bulkActionModal.type === 'APPROVE' ? 'e.g., Bulk approved after team verification.' : 'e.g., Rejected due to invalid punch requests.'}
                value={bulkRemarks}
                onChange={(e) => setBulkRemarks(e.target.value)}
              />
            </div>

            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                disabled={bulkActionLoading}
                onClick={() => { setBulkActionModal(null); setBulkRemarks(''); }}
                className="crm-saas-btn-secondary px-4 py-2 rounded-lg border border-solid border-line text-[13px] font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={bulkActionLoading}
                onClick={handleProcessBulkHodAction}
                className={`px-5 py-2 rounded-lg border-0 text-white text-[13px] font-semibold cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 transition-colors ${
                  bulkActionModal.type === 'APPROVE' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                {bulkActionLoading ? 'Processing Batch...' : (bulkActionModal.type === 'APPROVE' ? `Confirm Approve (${selectedHodRequests.size})` : `Confirm Reject (${selectedHodRequests.size})`)}
              </button>
            </div>

          </div>
        </div>
      )}

      {/* Modal 1: Apply Leave Modal */}
      {showApplyLeaveModal && (
        <div className="crm-saas-modal-backdrop fixed inset-0 z-[9999] flex items-center justify-center p-4">
          <div data-panel-dialog="" className="crm-saas-modal w-full max-w-[560px] max-h-[90vh] overflow-y-auto rounded-2xl p-6">
            {/* Header */}
            <div data-panel-toolbar="" className="flex items-center justify-between mb-5">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-accent/12 flex items-center justify-center text-accent shrink-0">
                  <Calendar size={20} />
                </div>
                <div>
                  <h3 className="m-0 text-lg font-bold text-ink">Apply for Leave</h3>
                  <p className="m-0 text-xs text-muted">Submit official leave request to your HOD</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowApplyLeaveModal(false)}
                className="bg-transparent border-0 cursor-pointer text-muted hover:text-ink p-1 rounded-lg transition-colors"
              >
                <X size={20} />
              </button>
            </div>

            {/* Mini Balance Ledger Overview */}
            {leaveBalance && (
              <div data-form-grid="" className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 p-3 bg-canvas rounded-xl border border-solid border-line mb-5">
                <div className="text-center">
                  <div className="text-[11px] text-muted font-semibold">Casual (CL)</div>
                  <div className="text-lg font-extrabold text-blue-600 dark:text-blue-400 tabular-nums">{leaveBalance.cl?.remaining ?? 0} <span className="text-[11px] font-medium text-muted">/ {leaveBalance.cl?.quota ?? 8}</span></div>
                </div>
                <div className="text-center">
                  <div className="text-[11px] text-muted font-semibold">Sick (SL)</div>
                  <div className="text-lg font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">{leaveBalance.sl?.remaining ?? 0} <span className="text-[11px] font-medium text-muted">/ {leaveBalance.sl?.quota ?? 6}</span></div>
                </div>
                <div className="text-center">
                  <div className="text-[11px] text-muted font-semibold">Earned (EL)</div>
                  {leaveBalance.el?.isLocked ? (
                    <div>
                      <span className="text-xs font-bold text-amber-700 dark:text-amber-300 bg-amber-500/15 px-1.5 py-0.5 rounded">🔒 Locked</span>
                      <div className="text-[10px] text-muted mt-0.5">{leaveBalance.el?.lockReason || '1-Yr Lockin'}</div>
                    </div>
                  ) : (
                    <div className="text-lg font-extrabold text-purple-600 dark:text-purple-400 tabular-nums">{leaveBalance.el?.remaining ?? 0} <span className="text-[11px] font-medium text-muted">/ {leaveBalance.el?.quota ?? 15}</span></div>
                  )}
                </div>
                <div className="text-center">
                  <div className="text-[11px] text-muted font-semibold">Comp-Off (CPL)</div>
                  <div className="text-lg font-extrabold text-indigo-600 dark:text-indigo-400 tabular-nums">{leaveBalance.cpl?.balance ?? 0} <span className="text-[11px] font-medium text-muted">/ {leaveBalance.cpl?.earned ?? 0}</span></div>
                </div>
              </div>
            )}

            {/* Form */}
            <form onSubmit={handleApplyLeaveSubmit} className="flex flex-col gap-4">
              <div>
                <label className="block text-[13px] font-semibold text-ink mb-1.5">
                  Leave Type *
                </label>
                <select
                  className="crm-saas-input w-full px-3 py-2 rounded-lg border border-solid border-line bg-canvas text-ink text-sm"
                  value={leaveForm.leave_type}
                  onChange={(e) => setLeaveForm({ ...leaveForm, leave_type: e.target.value })}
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
                  <p className="m-0 mt-1 text-xs text-red-600 dark:text-red-400">
                    ⚠️ EL is locked during your 1-year probation period. It will unlock on {leaveBalance.el.unlocksOn || 'completion of 12 months'}.
                  </p>
                )}
              </div>

              {leaveForm.leave_type === 'HD-L' && (
                <div>
                  <label className="block text-[13px] font-semibold text-ink mb-1.5">
                    Session
                  </label>
                  <select
                    className="crm-saas-input w-full px-3 py-2 rounded-lg border border-solid border-line bg-canvas text-ink text-sm"
                    value={leaveForm.half_day_session}
                    onChange={(e) => setLeaveForm({ ...leaveForm, half_day_session: e.target.value })}
                  >
                    <option value="FIRST_HALF">First Half (Morning to Midday)</option>
                    <option value="SECOND_HALF">Second Half (Post Lunch to Evening)</option>
                  </select>
                </div>
              )}

              <div className={`grid gap-3 ${leaveForm.leave_type === 'HD-L' ? 'grid-cols-1' : 'grid-cols-2'}`}>
                <div>
                  <label className="block text-[13px] font-semibold text-ink mb-1.5">
                    {leaveForm.leave_type === 'HD-L' ? 'Leave Date *' : 'From Date *'}
                  </label>
                  <input
                    className="crm-saas-input w-full px-3 py-2 rounded-lg border border-solid border-line bg-canvas text-ink text-sm tabular-nums"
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
                  />
                </div>
                {leaveForm.leave_type !== 'HD-L' && (
                  <div>
                    <label className="block text-[13px] font-semibold text-ink mb-1.5">
                      To Date *
                    </label>
                    <input
                      className="crm-saas-input w-full px-3 py-2 rounded-lg border border-solid border-line bg-canvas text-ink text-sm tabular-nums"
                      type="date"
                      required
                      min={leaveForm.from_date}
                      value={leaveForm.to_date}
                      onChange={(e) => setLeaveForm({ ...leaveForm, to_date: e.target.value })}
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[13px] font-semibold text-ink mb-1.5">
                  Reason for Leave *
                </label>
                <textarea
                  className="crm-saas-input w-full px-3 py-2 rounded-lg border border-solid border-line bg-canvas text-ink text-sm resize-y"
                  required
                  rows={3}
                  placeholder="Please describe reason for leave application..."
                  value={leaveForm.reason}
                  onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })}
                />
              </div>

              <div className="flex items-center justify-end gap-3 mt-1">
                <button
                  type="button"
                  onClick={() => setShowApplyLeaveModal(false)}
                  className="crm-saas-btn-secondary px-4 py-2 rounded-lg border border-solid border-line text-[13px] font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={applyingLeave || (leaveForm.leave_type === 'EL' && leaveBalance?.el?.isLocked)}
                  className="crm-saas-btn-primary px-5 py-2 rounded-lg border-0 text-white text-[13px] font-bold cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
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
        <div className="crm-saas-modal-backdrop fixed inset-0 z-[9999] flex items-center justify-center p-4">
          <div data-panel-dialog="" className="crm-saas-modal w-full max-w-[480px] rounded-2xl p-6">
            <div className="flex items-center gap-2.5 mb-4">
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                leaveActionModal.type === 'APPROVE'
                  ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
                  : 'bg-red-500/12 text-red-600 dark:text-red-400'
              }`}>
                {leaveActionModal.type === 'APPROVE' ? <CheckCircle2 size={22} /> : <XCircle size={22} />}
              </div>
              <div>
                <h3 className="m-0 text-lg font-bold text-ink">
                  {leaveActionModal.type === 'APPROVE' ? 'Approve Leave Request' : 'Reject Leave Request'}
                </h3>
                <p className="m-0 text-xs text-muted">
                  Employee: <strong className="text-ink">{leaveActionModal.request?.emp_name}</strong> ({leaveActionModal.request?.emp_email})
                </p>
              </div>
            </div>

            <div className="bg-canvas p-3.5 rounded-xl border border-solid border-line mb-4 text-[13px]">
              <div className="flex justify-between mb-1.5">
                <span className="text-muted">Leave Type:</span>
                <strong className="text-ink">{leaveActionModal.request?.leave_type}</strong>
              </div>
              <div className="flex justify-between mb-1.5">
                <span className="text-muted">Duration:</span>
                <strong className="text-ink tabular-nums">{leaveActionModal.request?.from_date} to {leaveActionModal.request?.to_date} ({leaveActionModal.request?.days_count} day(s))</strong>
              </div>
              <div>
                <span className="text-muted">Reason: </span>
                <span className="italic text-ink">"{leaveActionModal.request?.reason}"</span>
              </div>
            </div>

            <div className="mb-5">
              <label className="block text-[13px] font-semibold text-ink mb-1.5">
                HOD Remarks {leaveActionModal.type === 'REJECT' ? '*' : '(Optional)'}
              </label>
              <textarea
                className="crm-saas-input w-full px-3 py-2 rounded-lg border border-solid border-line bg-canvas text-ink text-sm resize-y"
                rows={2}
                placeholder={leaveActionModal.type === 'APPROVE' ? 'e.g., Approved as per discussion.' : 'e.g., Project delivery pending on selected dates.'}
                value={leaveActionModal.remarks || ''}
                onChange={(e) => setLeaveActionModal({ ...leaveActionModal, remarks: e.target.value })}
              />
            </div>

            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                disabled={processingLeaveAction}
                onClick={() => setLeaveActionModal(null)}
                className="crm-saas-btn-secondary px-4 py-2 rounded-lg border border-solid border-line text-[13px] font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={processingLeaveAction || (leaveActionModal.type === 'REJECT' && !leaveActionModal.remarks?.trim())}
                onClick={handleProcessLeaveAction}
                className={`px-5 py-2 rounded-lg border-0 text-white text-[13px] font-bold cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 transition-colors ${
                  leaveActionModal.type === 'APPROVE' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                {processingLeaveAction ? 'Processing...' : (leaveActionModal.type === 'APPROVE' ? 'Confirm Approval' : 'Confirm Rejection')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal 3: Leave Adjustment in Export Prompt Modal (User Requested!) */}
      {showLeaveAdjustPromptModal && (
        <div className="crm-saas-modal-backdrop fixed inset-0 z-[9999] flex items-center justify-center p-4">
          <div data-panel-dialog="" className="crm-saas-modal w-full max-w-[520px] rounded-2xl p-7">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-11 h-11 rounded-xl bg-accent/12 flex items-center justify-center text-accent shrink-0">
                <Download size={22} />
              </div>
              <div>
                <h3 className="m-0 text-lg font-extrabold text-ink">
                  Export Monthly Attendance Report
                </h3>
                <p className="m-0 text-xs text-muted">
                  Choose how approved employee leaves should be processed in this export
                </p>
              </div>
            </div>

            <div className="bg-blue-500/8 border border-solid border-blue-500/20 rounded-xl p-4 mb-5">
              <p className="m-0 text-sm text-ink leading-relaxed">
                <strong>Aapki report me Approved Leaves ko salary me adjust karna chahte hain ya Raw Attendance nikalni hai?</strong>
              </p>
              <p className="m-0 mt-2 text-xs text-muted leading-relaxed">
                • <strong>Adjust Leaves (Paid)</strong>: CL, SL aur EL ko paid days me count karke Net Salary and Payable Days calculate honge.<br />
                • <strong>Raw Attendance Only</strong>: Sirf physical/biometric punch aur present/absent data aayega, bina leaves credit ke.
              </p>
            </div>

            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setShowLeaveAdjustPromptModal(false);
                  if (monthlyMatrixExportFormat === 'xlsx') {
                    executeExportMonthlyMatrixExcel(true);
                  } else {
                    executeExportMonthlyMatrixCSV(true);
                  }
                }}
                className="flex items-center justify-between px-5 py-3.5 rounded-xl border-0 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm cursor-pointer shadow-sm transition-colors"
              >
                <div className="flex items-center gap-2">
                  <CheckCircle2 size={18} />
                  <span>🟢 Adjust Approved Leaves (Paid in Salary)</span>
                </div>
                <ArrowRight size={16} />
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowLeaveAdjustPromptModal(false);
                  if (monthlyMatrixExportFormat === 'xlsx') {
                    executeExportMonthlyMatrixExcel(false);
                  } else {
                    executeExportMonthlyMatrixCSV(false);
                  }
                }}
                className="crm-saas-btn-secondary flex items-center justify-between px-5 py-3.5 rounded-xl border border-solid border-line font-semibold text-sm cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  <FileSpreadsheet size={18} className="text-muted" />
                  <span>⚪ Raw Attendance Only (Without Leaves)</span>
                </div>
                <ArrowRight size={16} className="text-muted" />
              </button>

              <button
                type="button"
                onClick={() => setShowLeaveAdjustPromptModal(false)}
                className="p-2 rounded-lg border-0 bg-transparent text-muted hover:text-ink text-[13px] cursor-pointer text-center mt-1"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notification Alert */}
      {leaveToast && (
        <div className={`fixed bottom-6 right-6 z-[10000] text-white px-5 py-3 rounded-xl shadow-xl flex items-center gap-2.5 text-sm font-semibold ${
          leaveToast.type === 'success' ? 'bg-emerald-600' : leaveToast.type === 'warning' ? 'bg-amber-700' : 'bg-red-600'
        }`}>
          {leaveToast.type === 'success' ? <CheckCircle2 size={18} /> : <AlertTriangle size={18} />}
          <span>{leaveToast.message}</span>
          <button
            type="button"
            onClick={() => setLeaveToast(null)}
            className="bg-transparent border-0 text-white cursor-pointer p-0 ml-2 opacity-80 hover:opacity-100"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* Modal 4: Grant CPL Credit Modal (Admin / HOD) */}
      {cplGrantModal.show && (
        <div className="crm-saas-modal-backdrop fixed inset-0 z-[9999] flex items-center justify-center p-4">
          <div data-panel-dialog="" className="crm-saas-modal w-full max-w-[520px] rounded-2xl p-6">
            <div data-panel-toolbar="" className="flex items-center justify-between mb-5">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-indigo-500/12 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shrink-0">
                  <Award size={20} />
                </div>
                <div>
                  <h3 className="m-0 text-lg font-bold text-ink">Grant Compensatory Off (CPL)</h3>
                  <p className="m-0 text-xs text-muted">Credit CPL to employee for Sunday or Holiday extra work</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCplGrantModal({ show: false, email: '', empName: '', days: 1.0, reason: '', workDate: getTodayDateString(), validityDays: 60 })}
                className="bg-transparent border-0 cursor-pointer text-muted hover:text-ink p-1 rounded-lg transition-colors"
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleGrantCplSubmit} className="flex flex-col gap-4">
              <div>
                <label className="block text-[13px] font-semibold text-ink mb-1.5">
                  Employee Email *
                </label>
                <input
                  className="crm-saas-input w-full px-3 py-2 rounded-lg border border-solid border-line bg-canvas text-ink text-sm"
                  type="email"
                  required
                  placeholder="employee@domain.com"
                  value={cplGrantModal.email}
                  onChange={(e) => setCplGrantModal({ ...cplGrantModal, email: e.target.value })}
                />
              </div>

              <div data-form-grid="" className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[13px] font-semibold text-ink mb-1.5">
                    Credit Days *
                  </label>
                  <select
                    className="crm-saas-input w-full px-3 py-2 rounded-lg border border-solid border-line bg-canvas text-ink text-sm"
                    value={cplGrantModal.days}
                    onChange={(e) => setCplGrantModal({ ...cplGrantModal, days: Number(e.target.value) })}
                  >
                    <option value={1.0}>1.0 Day (Full CPL)</option>
                    <option value={0.5}>0.5 Day (Half CPL)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[13px] font-semibold text-ink mb-1.5">
                    Work Date *
                  </label>
                  <input
                    className="crm-saas-input w-full px-3 py-2 rounded-lg border border-solid border-line bg-canvas text-ink text-sm tabular-nums"
                    type="date"
                    required
                    value={cplGrantModal.workDate}
                    onChange={(e) => setCplGrantModal({ ...cplGrantModal, workDate: e.target.value })}
                  />
                </div>
              </div>

              <div>
                <label className="block text-[13px] font-semibold text-ink mb-1.5">
                  Reason / Assignment Note *
                </label>
                <textarea
                  className="crm-saas-input w-full px-3 py-2 rounded-lg border border-solid border-line bg-canvas text-ink text-sm resize-none"
                  required
                  rows={3}
                  placeholder="e.g. Worked on Sunday for emergency maintenance / inventory audit"
                  value={cplGrantModal.reason}
                  onChange={(e) => setCplGrantModal({ ...cplGrantModal, reason: e.target.value })}
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 mt-1">
                <button
                  type="button"
                  onClick={() => setCplGrantModal({ show: false, email: '', empName: '', days: 1.0, reason: '', workDate: getTodayDateString(), validityDays: 60 })}
                  className="crm-saas-btn-secondary px-4 py-2 rounded-lg border border-solid border-line text-[13px] font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={processingCplGrant}
                  className="crm-saas-btn-primary px-5 py-2 rounded-lg border-0 text-white text-[13px] font-bold cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 shadow-xs"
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
        <div className="crm-saas-modal-backdrop fixed inset-0 z-[9999] flex items-center justify-center p-4">
          <div data-panel-dialog="" className="crm-saas-modal w-full max-w-[560px] max-h-[90vh] overflow-y-auto rounded-2xl p-6 flex flex-col gap-5">
            {/* Modal Header */}
            <div data-panel-toolbar="" className="flex items-start justify-between border-b border-solid border-line pb-3.5">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-accent/12 flex items-center justify-center text-accent shrink-0">
                  <Plus size={22} />
                </div>
                <div>
                  <h3 className="m-0 text-lg font-bold text-ink">
                    + Add Manual Attendance
                  </h3>
                  <p className="m-0 mt-0.5 text-xs text-muted">
                    Admin / HOD Manual Attendance Entry & Override
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCorrectionModalOpen(false)}
                disabled={savingCorrection}
                className="bg-transparent border-0 text-muted hover:text-ink cursor-pointer p-1 rounded-md transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            {/* Error Banner */}
            {correctionError && (
              <div className="px-4 py-3 rounded-lg bg-red-500/10 border border-solid border-red-500/30 text-red-700 dark:text-red-300 text-[13px] flex items-center gap-2">
                <AlertCircle size={15} className="shrink-0" />
                <span>{correctionError}</span>
              </div>
            )}

            {/* Employee Selection / Display with Search & Select Combobox */}
            <div ref={empDropdownRef} className="relative">
              <label className="block text-xs font-semibold text-muted mb-1.5">
                Employee (Search & Select)
              </label>

              {/* Search input field */}
              <div className="relative">
                <Search size={15} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                <input
                  type="text"
                  placeholder="Type name, Emp ID, department, or designation..."
                  value={empSearchQuery}
                  onFocus={() => setEmpDropdownOpen(true)}
                  onChange={(e) => {
                    setEmpSearchQuery(e.target.value);
                    setEmpDropdownOpen(true);
                  }}
                  className={`crm-saas-input w-full py-2 pr-8 pl-8 rounded-lg border border-solid bg-canvas text-ink text-sm outline-none box-border ${
                    empDropdownOpen ? 'border-accent' : 'border-line'
                  }`}
                />
                {empSearchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setEmpSearchQuery('');
                      setCorrectionTarget(prev => ({ ...prev, email: '', emp_name: '', emp_code: '', department: '', designation: '' }));
                      setEmpDropdownOpen(true);
                    }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 bg-transparent border-0 text-muted hover:text-ink cursor-pointer p-0"
                    title="Clear search"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              {/* Selected Employee summary card (Shows Name without duplicate ID, and Department • Designation) */}
              {correctionTarget.email && (
                <div data-panel-toolbar="" className="mt-2 px-3.5 py-2.5 rounded-lg bg-blue-500/8 border border-solid border-blue-500/25 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-sm text-ink">
                      {formatEmpDisplayName(correctionTarget)}
                    </div>
                    <div className="text-xs text-accent font-semibold mt-0.5">
                      {formatEmpSubDetails(correctionTarget)}
                    </div>
                  </div>
                  <span className="text-[11px] px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold inline-flex items-center gap-1">
                    <Check size={12} /> Selected
                  </span>
                </div>
              )}

              {/* Floating filtered results dropdown */}
              {empDropdownOpen && (
                <div className="absolute top-full left-0 right-0 mt-1 bg-surface border border-solid border-line rounded-xl shadow-xl max-h-[220px] overflow-y-auto z-[100]">
                  {filteredEmployeesForModal.length === 0 ? (
                    <div className="p-4 text-center text-muted text-[13px]">
                      Koi employee nahi mila {empSearchQuery ? `("${empSearchQuery}")` : ''}
                    </div>
                  ) : (
                    filteredEmployeesForModal.map(emp => {
                      const isSelected = correctionTarget.email === emp.email;
                      return (
                        <div data-panel-toolbar=""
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
                          className={`px-3.5 py-2.5 border-b border-solid border-line cursor-pointer flex items-center justify-between transition-colors ${
                            isSelected ? 'bg-blue-500/10' : 'hover:bg-canvas'
                          }`}
                        >
                          <div>
                            <div className="font-semibold text-sm text-ink">
                              {formatEmpDisplayName(emp)}
                            </div>
                            <div className="text-xs text-muted mt-0.5">
                              {formatEmpSubDetails(emp)}
                            </div>
                          </div>
                          {isSelected && (
                            <Check size={15} className="text-accent shrink-0" />
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>

            {/* Date & Status Grid */}
            <div data-form-grid="" className="grid grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-muted mb-1.5">
                  Attendance Date
                </label>
                <input
                  className="crm-saas-input w-full px-3 py-2 rounded-lg border border-solid border-line bg-canvas text-ink text-sm outline-none box-border tabular-nums"
                  type="date"
                  value={correctionTarget.attendance_date}
                  onChange={(e) => setCorrectionTarget(prev => ({ ...prev, attendance_date: e.target.value }))}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-muted mb-1.5">
                  Attendance Status
                </label>
                <select
                  className="crm-saas-input w-full px-3 py-2 rounded-lg border border-solid border-line bg-canvas text-ink text-sm outline-none box-border"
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
              <div className="bg-canvas p-3.5 rounded-xl border border-solid border-line flex flex-col gap-3">
                <div data-form-grid="" className="grid grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-emerald-600 dark:text-emerald-400 mb-1.5">
                      Punch In Time (IST)
                    </label>
                    <input
                      className="crm-saas-input w-full px-3 py-2 rounded-lg border border-solid border-line bg-surface text-ink text-sm outline-none box-border tabular-nums"
                      type="time"
                      value={correctionTarget.in_time}
                      onChange={(e) => setCorrectionTarget(prev => ({ ...prev, in_time: e.target.value }))}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-red-600 dark:text-red-400 mb-1.5">
                      Punch Out Time (IST)
                    </label>
                    <input
                      className="crm-saas-input w-full px-3 py-2 rounded-lg border border-solid border-line bg-surface text-ink text-sm outline-none box-border tabular-nums"
                      type="time"
                      value={correctionTarget.out_time}
                      onChange={(e) => setCorrectionTarget(prev => ({ ...prev, out_time: e.target.value }))}
                    />
                  </div>
                </div>

                <div className="text-xs text-muted flex items-center gap-1.5">
                  <Info size={13} />
                  <span>Punch Out समय डालने पर working duration अपने आप कैलकुलेट हो जाएगा।</span>
                </div>
              </div>
            ) : (
              <div className="px-4 py-3 rounded-lg bg-canvas border border-solid border-line text-xs text-muted">
                {correctionTarget.status === 'ABSENT' && '🔴 Absent स्टेटस में Punch In / Out समय खाली रखा जाएगा।'}
                {correctionTarget.status === 'WEEK_OFF' && '🟣 Week Off स्टेटस में Punch In / Out समय खाली रखा जाएगा।'}
                {correctionTarget.status === 'LWP' && '🟡 LWP (Leave Without Pay) स्टेटस में Punch In / Out समय खाली रखा जाएगा।'}
                {correctionTarget.status === 'CPL' && '🌴 CPL (Compensatory Off / Leave) स्टेटस में Punch In / Out समय खाली रखा जाएगा।'}
              </div>
            )}

            {/* Remarks / Reason */}
            <div>
              <label className="block text-xs font-semibold text-muted mb-1.5">
                Correction Reason / Admin Remarks
              </label>
              <input
                className="crm-saas-input w-full px-3 py-2 rounded-lg border border-solid border-line bg-canvas text-ink text-sm outline-none box-border"
                type="text"
                placeholder="e.g. Biometric machine glitch / On-field duty / Admin approval"
                value={correctionTarget.remarks}
                onChange={(e) => setCorrectionTarget(prev => ({ ...prev, remarks: e.target.value }))}
              />
            </div>

            {/* Modal Actions */}
            <div className="flex justify-end gap-3 border-t border-solid border-line pt-4">
              <button
                type="button"
                onClick={() => setCorrectionModalOpen(false)}
                disabled={savingCorrection}
                className="crm-saas-btn-secondary px-4 py-2 rounded-lg border border-solid border-line text-sm font-semibold cursor-pointer"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={handleSaveCorrection}
                disabled={savingCorrection}
                className="crm-saas-btn-primary inline-flex items-center gap-1.5 px-5 py-2 rounded-lg border-0 text-white text-sm font-semibold cursor-pointer disabled:cursor-not-allowed disabled:opacity-70"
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
          className="crm-saas-modal-backdrop fixed inset-0 z-[10000] flex items-center justify-center p-4"
        >
          <div data-panel-dialog="" className="crm-saas-modal w-full max-w-[430px] rounded-2xl p-6 flex flex-col gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3.5">
              <div className="w-11 h-11 rounded-xl bg-red-500/12 border border-solid border-red-500/30 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
                <AlertTriangle size={20} />
              </div>
              <div className="flex-1">
                <h3 className="m-0 text-base font-bold text-ink">
                  {cancelConfirmModal.type === 'LEAVE'
                    ? 'Cancel Leave Application?'
                    : 'Cancel Missing Punch Request?'}
                </h3>
                <p className="m-0 mt-1.5 text-[13px] text-muted leading-relaxed">
                  {cancelConfirmModal.type === 'LEAVE' ? (
                    <>
                      Are you sure you want to cancel your pending{' '}
                      <strong className="text-ink">
                        {cancelConfirmModal.record.leave_type === 'HALF_DAY'
                          ? 'Half Day'
                          : cancelConfirmModal.record.leave_type}
                      </strong>{' '}
                      leave for{' '}
                      <strong className="text-ink tabular-nums">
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
                      <strong className="text-ink tabular-nums">{cancelConfirmModal.record.attendance_date}</strong>?
                    </>
                  )}
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2.5 pt-3 border-t border-solid border-line">
              <button
                type="button"
                disabled={Boolean(cancellingLeaveId || cancellingRequestId)}
                onClick={() => setCancelConfirmModal(null)}
                className="crm-saas-btn-secondary px-4 py-2 rounded-lg border border-solid border-line text-[13px] font-semibold cursor-pointer"
              >
                No, Keep It
              </button>
              <button
                type="button"
                disabled={Boolean(cancellingLeaveId || cancellingRequestId)}
                onClick={handleConfirmCancelAction}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border-0 bg-red-600 hover:bg-red-700 text-white text-[13px] font-semibold cursor-pointer disabled:cursor-not-allowed disabled:opacity-70 transition-colors"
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
      <audio ref={audioPlayerRef} preload="auto" className="hidden" />

      <PunchGpsDiagnosticModal
        isOpen={Boolean(gpsDiagnosticModal?.isOpen)}
        onClose={() => setGpsDiagnosticModal(null)}
        punchType={gpsDiagnosticModal?.punchType || 'IN'}
        issue={gpsDiagnosticModal?.issue || null}
        trackingPolicy={moduleAccess?.tracking_policy || 'PUNCH_ONLY'}
        onPunchWithCoords={async (coords) => {
          if (gpsDiagnosticModal?.punchType === 'OUT') {
            await handleConfirmedPunchOut(coords);
          } else {
            await handleConfirmedPunchIn(coords);
          }
        }}
      />

    </div>
  );
}
