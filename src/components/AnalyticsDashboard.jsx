'use client';

import './AnalyticsDashboard.css';
import MobileTableView, { useTableViewPreference } from '@/components/common/MobileTableView';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import React, { useState, useEffect, useMemo } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, ResponsiveContainer,
  PieChart, Pie, Cell, Legend, LabelList
} from 'recharts';
import { getDashboardMetrics, getUserAssignedWorkSummary, getDashboardSummaries } from '@/app/actions/analytics';
import {
  Activity, Loader2, Users, AlertTriangle, TrendingUp, ArrowRight,
  Target, RefreshCw, User, CheckSquare, CheckCircle2, CalendarClock,
  ClipboardList, UserCheck, Briefcase, Award, Search, Flame,
  ChevronRight, Star, ShieldAlert, PhoneCall, Check, Clock, AlertCircle,
  Filter, Layers, MessageSquare, Zap, ExternalLink, FileText, UserPlus,
  Phone, Mail, Database, Building2, Package, Navigation, CalendarCheck,
  IndianRupee, ShieldCheck, Headphones
} from 'lucide-react';
import DateRangePicker, { computeDateRange } from '@/components/common/DateRangePicker';
import SearchableEmployeeSelect from '@/components/common/SearchableEmployeeSelect';
import { ColumnResizer, useTableColumnResize } from '@/utils/tableColumnResize';
import { isHighDelegationPriority, normalizeDelegationPriority } from '@/config/delegationCategories';

const PHASE31_TABLES = {
  overview: {
    id: 'AnalyticsDashboard-1',
    label: 'Employee activity',
    columns: [
      ['employee', 'Employee', 156],
      ['leads', 'Leads', 75, 'center'],
      ['updates', 'Updates', 82, 'right'],
    ],
  },
  scorecard: {
    id: 'AnalyticsDashboard-2',
    label: 'Performance leaderboard',
    columns: [
      ['rank', 'Rank', 76, 'center'],
      ['executive', 'Executive & Role', 204],
      ['score', 'Overall Score', 112, 'center'],
      ['leads', 'Leads Touched', 132, 'center'],
      ['recruiting', 'Recruiter (30p)', 158],
      ['followup', 'Follow-up Discipline (25p)', 172],
      ['checklists', 'Checklists (20p)', 128],
      ['tasks', 'Tasks (15p)', 126],
      ['attendance', 'Attendance (10p)', 138],
    ],
  },
  delegation: {
    id: 'AnalyticsDashboard-3',
    label: 'Recent delegated tasks',
    columns: [
      ['code', 'Code', 120], ['title', 'Task Title', 240],
      ['priority', 'Priority', 98, 'center'], ['assigned', 'Assigned To', 158],
      ['deadline', 'Deadline', 156], ['status', 'Status', 128, 'center'],
    ],
  },
  leads: {
    id: 'AnalyticsDashboard-7',
    label: 'Lead stages by representative',
    columns: [
      ['representative', 'Representative', 155], ['department', 'Department', 147],
      ['s1', 'S1 New', 72, 'center', '#3b82f6'], ['s2', 'S2 Contact', 86, 'center', '#06b6d4'],
      ['s3', 'S3 Qual', 76, 'center', '#8b5cf6'], ['s4', 'S4 Follow', 80, 'center', '#f59e0b'],
      ['s5', 'S5 Process', 92, 'center', '#ec4899'], ['s6', 'S6 Convert', 91, 'center', '#10b981'],
      ['s7', 'S7 Final', 76, 'center', '#6366f1'], ['s8', 'S8 Party', 78, 'center', '#0d9488'],
      ['assigned', 'Total Assigned', 112, 'right'], ['touched', 'Leads Touched', 112, 'right'],
      ['rate', 'Touch Rate %', 106, 'right'], ['outreach', 'Outreach Score', 114, 'center'],
    ],
  },
};
const TASK_STATUS_TONES = { COMPLETED: 'success', IN_PROGRESS: 'info', SUBMITTED: 'violet', REOPENED: 'warning' };

function phaseInk(color) {
  return `color-mix(in srgb, ${color} 30%, var(--spc-view-text))`;
}

function phaseAvatar(color) {
  return { color: phaseInk(color), backgroundColor: `color-mix(in srgb, ${color} 14%, var(--spc-view-surface))` };
}

function analyticsPageSize() {
  try {
    const stored = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}').defaultPageSize;
    if (stored === 'All') return 100000;
    const size = Number(stored);
    if (Number.isSafeInteger(size) && size > 0) return size;
  } catch {
    // Use the default when browser storage is unavailable.
  }
  return 15;
}

function AnalyticsPhaseTable({ table, rows, resetKey, empty, renderRow }) {
  const [pageSize, setPageSize] = useState(analyticsPageSize);
  const [paging, setPaging] = useState({ resetKey, page: 1 });
  const [view] = useTableViewPreference(table.id);
  const defaultWidths = useMemo(() => Object.fromEntries(table.columns.map(([key, , width]) => [key, width])), [table]);
  const sizing = useTableColumnResize(table.id + '-phase31-widths', defaultWidths);
  if (paging.resetKey !== resetKey) setPaging({ resetKey, page: 1 });
  const page = Math.min(paging.resetKey === resetKey ? paging.page : 1, Math.max(1, Math.ceil(rows.length / pageSize)));
  const tiles = view === 'tiles' && rows.length > 0;
  const start = tiles ? 0 : (page - 1) * pageSize;
  const shownRows = tiles ? rows : rows.slice(start, start + pageSize);

  useEffect(() => {
    let savedDefault = analyticsPageSize();
    const reloadPageSize = () => {
      const nextDefault = analyticsPageSize();
      if (nextDefault === savedDefault) return;
      savedDefault = nextDefault;
      setPageSize(nextDefault);
      setPaging(current => ({ ...current, page: 1 }));
    };
    window.addEventListener('crm_page_nav_updated', reloadPageSize);
    window.addEventListener('crm_config_updated', reloadPageSize);
    return () => {
      window.removeEventListener('crm_page_nav_updated', reloadPageSize);
      window.removeEventListener('crm_config_updated', reloadPageSize);
    };
  }, []);

  return (
    <>
      <div className="an-phase-table-scroll" role="region" aria-label={table.label} tabIndex={0}>
        <MobileTableView key={resetKey} id={table.id} view={view} hideToggle>
          <table aria-label={table.label} className="an-phase-table" style={{ minWidth: sizing.getTotalTableWidth() }}>
            <colgroup>{table.columns.map(([key]) => <col key={key} style={{ width: sizing.colWidths[key] }} />)}</colgroup>
            <thead>
              <tr>{table.columns.map(([key, label, , align, color]) => (
                <th key={key} scope="col" style={{ textAlign: align, color: color ? phaseInk(color) : undefined }}>
                  {label}
                  <ColumnResizer colKey={key} isResizing={sizing.isResizing(key)}
                    onResizeStart={sizing.handleResizeStart} onReset={sizing.resetColWidth} />
                </th>
              ))}</tr>
            </thead>
            <tbody>
              {shownRows.length ? shownRows.map((row, index) => renderRow(row, start + index)) : (
                <tr><td colSpan={table.columns.length} className="an-report-empty">{empty}</td></tr>
              )}
            </tbody>
          </table>
        </MobileTableView>
      </div>
      {!tiles && (
        <StandardTablePagination className="an-phase-pagination" currentPage={page} totalRecords={rows.length} pageSize={pageSize}
          onPageChange={next => setPaging({ resetKey, page: next })}
          onPageSizeChange={size => { setPageSize(size); setPaging({ resetKey, page: 1 }); }} />
      )}
    </>
  );
}

const STAGE_COLORS = {
  'New Stage': '#3b82f6',
  'Contact Stage': '#06b6d4',
  'Qualification Stage': '#8b5cf6',
  'Follow Up Stage': '#f59e0b',
  'Sales Process Stage': '#ec4899',
  'Conversion Stage': '#10b981',
  'Final Stage': '#6366f1',
  'Transfer to Party': '#0d9488',
};

const formatCompactINR = (val) => {
  const num = Number(val) || 0;
  if (num >= 10000000) return `₹${(num / 10000000).toFixed(2)}Cr`;
  if (num >= 100000) return `₹${(num / 100000).toFixed(2)}L`;
  if (num >= 1000) return `₹${(num / 1000).toFixed(1)}K`;
  return `₹${Math.round(num).toLocaleString('en-IN')}`;
};

function AnalyticsStageChart({ data, height, colored = false, onBarClick }) {
  return (
    <div className="an-phase-chart">
      <ResponsiveContainer width="100%" height={height} minWidth={0}>
        <BarChart data={data} margin={{ top: 18, right: 12, left: 0, bottom: 8 }} accessibilityLayer>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--spc-view-border)" />
          <XAxis dataKey="name" axisLine={false} tickLine={false} minTickGap={12}
            tickFormatter={name => name.replace(/\s+Stage$/i, '')} tick={{ fontSize: 11, fill: 'var(--an-report-muted)' }} />
          <YAxis width={42} axisLine={false} tickLine={false} allowDecimals={false} tick={{ fill: 'var(--an-report-muted)', fontSize: 11 }} />
          <RechartsTooltip cursor={{ fill: 'var(--spc-view-raised)' }}
            contentStyle={{ backgroundColor: 'color-mix(in srgb, var(--spc-view-surface) 92%, transparent)', border: '1px solid var(--spc-view-border)', color: 'var(--spc-view-text)', borderRadius: '10px', backdropFilter: 'blur(12px)' }}
            itemStyle={{ color: 'var(--spc-view-text)' }} />
          <Bar
            dataKey="count"
            name="Leads"
            fill="var(--an-report-accent)"
            radius={[6, 6, 0, 0]}
            maxBarSize={56}
            isAnimationActive={false}
            cursor={onBarClick ? 'pointer' : undefined}
            onClick={onBarClick ? (barData) => onBarClick(barData?.payload || barData) : undefined}
          >
            {colored && data.map((entry, idx) => (
              <Cell key={entry.name || idx} fill={STAGE_COLORS[entry.name] || COLORS[idx % COLORS.length]} />
            ))}
            <LabelList dataKey="count" position="top" style={{ fill: 'var(--spc-view-text)', fontSize: 11, fontWeight: 700 }} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

const COLORS = [
  'var(--chart-1, #3b82f6)',
  'var(--chart-2, #10b981)',
  'var(--chart-3, #f59e0b)',
  'var(--chart-4, #8b5cf6)',
  'var(--chart-5, #ec4899)',
  'var(--chart-6, #06b6d4)',
  'var(--chart-7, #f97316)'
];

const getStageBadgeInfo = (stage, status) => {
  switch (stage) {
    case 'S00': return { label: 'S00 Unassigned', bg: 'rgba(245, 158, 11, 0.14)', color: '#d97706' };
    case 'S01': return { label: 'S01 Requisition', bg: 'rgba(59, 130, 246, 0.14)', color: '#2563eb' };
    case 'S02': return { label: 'S02 Screening', bg: 'rgba(100, 116, 139, 0.14)', color: 'var(--text-secondary, #64748b)' };
    case 'S03': return { label: 'S03 Interview', bg: 'rgba(168, 85, 247, 0.14)', color: '#9333ea' };
    case 'S04': return { label: 'S04 Skill Test', bg: 'rgba(168, 85, 247, 0.14)', color: '#7e22ce' };
    case 'S05': return { label: 'S05 ED Approval', bg: 'rgba(6, 182, 212, 0.14)', color: '#0891b2' };
    case 'S06': return { label: 'S06 Salary Neg.', bg: 'rgba(245, 158, 11, 0.14)', color: '#d97706' };
    case 'S07': return { label: 'S07 Shortlisted', bg: 'rgba(16, 185, 129, 0.14)', color: '#16a34a' };
    case 'S08': return { label: 'S08 LOI Offered', bg: 'rgba(99, 102, 241, 0.14)', color: '#4f46e5' };
    case 'S09': return { label: 'S09 Joined/Onboard', bg: 'rgba(16, 185, 129, 0.22)', color: '#15803d' };
    case 'S10': return { label: 'S10 Onboarding/Docs', bg: 'rgba(20, 184, 166, 0.16)', color: '#0f766e' };
    case 'S11': return { label: 'S11 Confirmation', bg: 'rgba(59, 130, 246, 0.16)', color: '#1d4ed8' };
    case 'S12': return { label: 'S12 Closed/Archived', bg: 'rgba(100, 116, 139, 0.16)', color: '#475569' };
    default: return { label: stage || status || 'Applied', bg: 'var(--th-bg, rgba(100,116,139,0.1))', color: 'var(--text-primary)' };
  }
};

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const istDateCache = new Map();

export const fastToISTDate = (dateVal) => {
  if (!dateVal) return '';
  if (typeof dateVal === 'string') {
    const trimmed = dateVal.trim();
    if (!trimmed) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
    const cached = istDateCache.get(trimmed);
    if (cached !== undefined) return cached;

    let res = '';
    const ms = Date.parse(trimmed);
    if (!isNaN(ms)) {
      const ist = new Date(ms + IST_OFFSET_MS);
      const y = ist.getUTCFullYear();
      const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
      const d = String(ist.getUTCDate()).padStart(2, '0');
      res = `${y}-${m}-${d}`;
    }
    if (istDateCache.size < 50000) {
      istDateCache.set(trimmed, res);
    }
    return res;
  }
  const ms = dateVal instanceof Date ? dateVal.getTime() : Date.parse(dateVal);
  if (isNaN(ms)) return '';
  const ist = new Date(ms + IST_OFFSET_MS);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const d = String(ist.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const formatWorkHours = (minutes) => {
  const m = Number(minutes) || 0;
  if (m <= 0) return '—';
  const hrs = Math.floor(m / 60);
  const mins = Math.round(m % 60);
  return hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
};

const formatTimeIST = (timeStr) => {
  if (!timeStr) return '—';
  try {
    if (typeof timeStr === 'string' && (timeStr.includes('T') || timeStr.includes('-'))) {
      const d = new Date(timeStr);
      if (!isNaN(d.getTime())) {
        return d.toLocaleTimeString('en-IN', {
          timeZone: 'Asia/Kolkata',
          hour: '2-digit',
          minute: '2-digit',
          hour12: true
        });
      }
    }
    return timeStr;
  } catch (_e) {
    return timeStr;
  }
};

export default function AnalyticsDashboard({ 
  leads = [], 
  teamMembers = [],
  userEmail = '',
  userName = '',
  userId = '',
  userRole = '',
  moduleAccess = {},
  isSyncing = false,
  syncLoadedCount = 0,
  onNavigateTab,
  onSubTabChange,
  initialSubTab = '',
  tenantId = null,
  userCompany = '',
  adminCompanyFilter = 'All'
}) {
  const [activeTab, setActiveTabState] = useState(() => {
    let initial = initialSubTab;
    if (initial === 'pipeline' || initial === 'leads-data') initial = 'lead-data';
    if (initial && ['overview', 'scorecard', 'delegation', 'checklist', 'attendance', 'recruiter', 'lead-data'].includes(initial)) {
      return initial;
    }
    if (typeof window !== 'undefined') {
      const rawPath = window.location.pathname || '';
      let cleanPath = (typeof rawPath === 'string' ? rawPath : '').replace(/^\/+|\/+$/g, '').toLowerCase();
      if (cleanPath === 'pipeline' || cleanPath === 'leads-data') cleanPath = 'lead-data';
      const params = new URLSearchParams(window.location.search);
      let urlTab = params.get('subtab') || params.get('tab');
      if (urlTab === 'pipeline' || urlTab === 'leads-data') urlTab = 'lead-data';
      if (urlTab && ['overview', 'scorecard', 'delegation', 'checklist', 'attendance', 'recruiter', 'lead-data'].includes(urlTab)) {
        return urlTab;
      }
      if (['scorecard', 'overview', 'lead-data'].includes(cleanPath)) return cleanPath;
      if (cleanPath && cleanPath.startsWith('dashboard/')) {
        let sub = cleanPath.split('/')[1];
        if (sub === 'pipeline' || sub === 'leads-data') sub = 'lead-data';
        if (['overview', 'scorecard', 'delegation', 'checklist', 'attendance', 'recruiter', 'lead-data'].includes(sub)) {
          return sub;
        }
      }
    }
    return 'overview';
  });

  const setActiveTab = (tabId) => {
    const canonical = (tabId === 'pipeline' || tabId === 'leads-data') ? 'lead-data' : tabId;
    setActiveTabState(canonical);
    onSubTabChange?.(canonical);
    if (typeof window !== 'undefined') {
      let routePath = `/dashboard?tab=${canonical}`;
      if (canonical === 'scorecard') routePath = '/scorecard';
      else if (canonical === 'overview') routePath = '/dashboard';
      else if (canonical === 'lead-data') routePath = '/lead-data';
      
      window.history.pushState({ tab: 'dashboard', subTab: canonical }, '', routePath);
    }
  };

  // Sync when initialSubTab changes from parent
  useEffect(() => {
    if (initialSubTab) {
      const canonical = (initialSubTab === 'pipeline' || initialSubTab === 'leads-data') ? 'lead-data' : initialSubTab;
      if (['overview', 'scorecard', 'delegation', 'checklist', 'attendance', 'recruiter', 'lead-data'].includes(canonical)) {
        setActiveTabState(canonical);
      }
    }
  }, [initialSubTab]);

  // Handle browser back/forward navigation
  useEffect(() => {
    const handlePop = () => {
      const rawPath = typeof window !== 'undefined' ? (window.location.pathname || '') : '';
      let cleanPath = (typeof rawPath === 'string' ? rawPath : '').replace(/^\/+|\/+$/g, '').toLowerCase();
      if (cleanPath === 'pipeline' || cleanPath === 'leads-data') cleanPath = 'lead-data';
      const params = new URLSearchParams(window.location.search);
      let urlTab = params.get('subtab') || params.get('tab');
      if (urlTab === 'pipeline' || urlTab === 'leads-data') urlTab = 'lead-data';
      if (urlTab && ['overview', 'scorecard', 'delegation', 'checklist', 'attendance', 'recruiter', 'lead-data'].includes(urlTab)) {
        setActiveTabState(urlTab);
      } else if (cleanPath === 'scorecard') {
        setActiveTabState('scorecard');
      } else if (cleanPath === 'lead-data') {
        setActiveTabState('lead-data');
      } else if (cleanPath && cleanPath.startsWith('dashboard/')) {
        let sub = cleanPath.split('/')[1];
        if (sub === 'pipeline' || sub === 'leads-data') sub = 'lead-data';
        if (['overview', 'scorecard', 'delegation', 'checklist', 'attendance', 'recruiter', 'lead-data'].includes(sub)) {
          setActiveTabState(sub);
        }
      } else if (cleanPath === 'dashboard' && !urlTab) {
        setActiveTabState('overview');
      }
    };
    window.addEventListener('popstate', handlePop);
    return () => window.removeEventListener('popstate', handlePop);
  }, []);

  const [datePreset, setDatePreset] = useState('today');
  const [startDate, setStartDate] = useState(() => computeDateRange('today').startDate);
  const [endDate, setEndDate] = useState(() => computeDateRange('today').endDate);

  // Search/filter state inside sub-tabs
  const [scorecardSearch, setScorecardSearch] = useState('');
  const [scorecardDeptFilter, setScorecardDeptFilter] = useState('ALL'); // 'ALL' | 'SALES' | 'RECRUITER' | 'OPERATIONS'
  const [taskSearch, setTaskSearch] = useState('');
  const [checklistSearch, setChecklistSearch] = useState('');
  const [checklistViewMode, setChecklistViewMode] = useState('BY_EMPLOYEE'); // 'BY_EMPLOYEE' | 'BY_SLOTS'
  const [attendanceFilter, setAttendanceFilter] = useState('ALL'); // 'ALL' | 'PRESENT' | 'CRM_ACTIVE' | 'ABSENT' | 'LATE'
  const [recruiterFilter, setRecruiterFilter] = useState('ALL'); // 'ALL' | 'INTERVIEW' | 'SHORTLISTED' | 'HIRED' | 'REJECTED'
  const [recruiterSearch, setRecruiterSearch] = useState('');
  const [leadBreakdownSearch, setLeadBreakdownSearch] = useState('');
  const [leadBreakdownFilter, setLeadBreakdownFilter] = useState('ALL'); // 'ALL' | 'WITH_LEADS' | 'TOP_PERFORMERS'

  const myTeamMember = useMemo(() => {
    if (!teamMembers || teamMembers.length === 0) return null;
    return teamMembers.find(t =>
      (userEmail && (t.email?.toLowerCase() === userEmail?.toLowerCase() || t.user_id === userEmail)) ||
      (userName && t.emp_name && t.emp_name.toLowerCase() === userName.toLowerCase()) ||
      (userId && t.user_id === userId)
    );
  }, [teamMembers, userEmail, userName, userId]);

  // Only include team members approved in Team Management (is_approved === true, non-customer, active status)
  const formattedEmployees = useMemo(() => {
    if (!Array.isArray(teamMembers)) return [];
    return teamMembers
      .filter(m => {
        // Exclude customers
        if (m.role === 'customer') return false;
        // Check approval in Team Management (Admins are always approved)
        const isApproved = m.is_approved === true || m.is_approved === 'true' || m.role === 'admin' || m.role === 'Admin';
        if (!isApproved) return false;
        // Check active employment status
        const status = m.emp_status || (m.module_access && m.module_access.emp_status) || 'Active';
        if (['InActive', 'Terminated', 'Resigned', 'Trash', 'Draft'].includes(status)) return false;
        return true;
      })
      .map(m => ({
        ...m,
        name: m.emp_name || m.name || m.user_id,
        emp_name: m.emp_name || m.name || m.user_id,
        email: (m.email || m.user_id || '').trim().toLowerCase(),
        user_id: m.user_id || m.email,
        department: m.department || m.emp_department || m.dept || 'Staff',
        designation: m.designation || m.emp_designation || m.role || 'Member'
      }));
  }, [teamMembers]);

  const [selectedEmployeeEmails, setSelectedEmployeeEmails] = useState([]);
  const [metrics, setMetrics] = useState({ employeeActivity: [], whatsappStats: { period: 0, total: 0 } });
  const [loading, setLoading] = useState(true);
  const [loadingAssignedWork, setLoadingAssignedWork] = useState(true);
  const [assignedWork, setAssignedWork] = useState({
    delegation: { total: 0, pending: 0, inProgress: 0, submitted: 0, completed: 0, overdue: 0, priorityBreakdown: { high: 0, medium: 0, low: 0 }, recentTasks: [] },
    checklists: { totalSlots: 0, completed: 0, completedLate: 0, pending: 0, complianceRate: 0, isSunday: false, items: [] },
    effectiveEmail: ''
  });
  const [dashboardSummaries, setDashboardSummaries] = useState({
    attendanceSummary: { totalEmployees: 0, totalPresent: 0, totalAbsent: 0, totalLate: 0, totalHalfDay: 0, presentPercent: 0, records: [] },
    checklistSummary: { totalSlots: 0, completed: 0, pending: 0, onTime: 0, late: 0, complianceRate: 0, items: [] },
    recruitmentSummary: {
      openPositions: 0,
      totalPositions: 0,
      totalApplications: 0,
      totalCandidates: 0,
      newToday: 0,
      inInterview: 0,
      shortlisted: 0,
      hired: 0,
      rejected: 0,
      positions: [],
      candidates: []
    },
    moduleSummaries: {
      partyMaster: { total: 0, active: 0, onboarding: 0, newInPeriod: 0 },
      orderDesk: { callsLogged: 0, ordersPlaced: 0, callbacks: 0, conversionRate: 0, dueSchedule: 0 },
      orderPipeline: { ordersBooked: 0, bookedValue: 0, openOrders: 0, deliveredOrders: 0 },
      complaints: { total: 0, open: 0, closed: 0, breached: 0, newInPeriod: 0 },
      callCenter: { totalCalls: 0, answered: 0, missed: 0, talkMinutes: 0 },
      fieldForce: { total: 0, active: 0, completed: 0, overdue: 0 },
      taskPlanner: { total: 0, open: 0, completed: 0, carriedForward: 0 },
      financeGst: { docsInPeriod: 0, salesValue: 0, pendingCount: 0 },
      complianceAssets: { activeCompliances: 0, expiringSoon: 0, expired: 0, totalAssets: 0 }
    }
  });
  const [loadingSummaries, setLoadingSummaries] = useState(true);

  const toISTDate = fastToISTDate;

  const isAllTime = useMemo(() => {
    return datePreset === 'all' || datePreset === 'all_time' || (!startDate && !endDate);
  }, [datePreset, startDate, endDate]);

  const dateFilterLabel = (() => {
    if (datePreset === 'today') return 'Today';
    if (datePreset === 'yesterday') return 'Yesterday';
    if (datePreset === 'this_week') return 'This Week';
    if (datePreset === 'last_week') return 'Last Week';
    if (datePreset === 'this_month') return 'This Month';
    if (datePreset === 'last_month') return 'Last Month';
    if (datePreset === 'all_time' || datePreset === 'all') return 'All Time';
    if (startDate && endDate) return startDate === endDate ? startDate : `${startDate} to ${endDate}`;
    return 'All Time';
  })();

  const isEmployeeMatch = (identifier, emp) => {
    if (!identifier || !emp) return false;
    const str = String(identifier).trim().toLowerCase();
    const empEmail = (emp.email || '').trim().toLowerCase();
    const empName = (emp.emp_name || emp.name || '').trim().toLowerCase();
    const empId = (emp.user_id || '').trim().toLowerCase();
    const empCode = (emp.emp_code || emp.emp_id || '').trim().toLowerCase();

    if (empEmail && (str === empEmail || str.includes(empEmail))) return true;
    if (empId && str === empId) return true;
    if (empName && (str === empName || str.includes(empName) || empName.includes(str))) return true;
    if (empCode && str.includes(empCode)) return true;
    if (empEmail && str.includes(empEmail.split('@')[0])) return true;
    return false;
  };

  // High-performance O(1) Employee Index & Fuzzy Lookup Cache
  const employeeLookup = useMemo(() => {
    const directMap = new Map();
    const matchCache = new Map();

    formattedEmployees.forEach(emp => {
      const email = (emp.email || '').trim().toLowerCase();
      const name = (emp.emp_name || emp.name || '').trim().toLowerCase();
      const id = (emp.user_id || '').trim().toLowerCase();
      const code = (emp.emp_code || emp.emp_id || '').trim().toLowerCase();

      if (email) directMap.set(email, emp);
      if (name) directMap.set(name, emp);
      if (id) directMap.set(id, emp);
      if (code) directMap.set(code, emp);
      if (email && email.includes('@')) {
        const username = email.split('@')[0];
        if (username) directMap.set(username, emp);
      }
    });

    const matchEmployee = (identifier) => {
      if (!identifier) return null;
      const str = String(identifier).trim().toLowerCase();
      if (!str) return null;
      if (matchCache.has(str)) return matchCache.get(str);

      // 1. Instant O(1) Map match
      let found = directMap.get(str);
      if (found) {
        matchCache.set(str, found);
        return found;
      }

      // 2. Fallback to substring matching across employees (cached on first encounter)
      for (let i = 0; i < formattedEmployees.length; i++) {
        const emp = formattedEmployees[i];
        if (isEmployeeMatch(str, emp)) {
          found = emp;
          break;
        }
      }
      matchCache.set(str, found || null);
      return found || null;
    };

    return { matchEmployee };
  }, [formattedEmployees]);

  const selectedEmployee = useMemo(() => {
    if (selectedEmployeeEmails.length === 0) return 'All';
    if (selectedEmployeeEmails.length === 1) return selectedEmployeeEmails[0];
    return selectedEmployeeEmails.join(',');
  }, [selectedEmployeeEmails]);

  const setSelectedEmployee = (val) => {
    if (!val || val === 'All' || val === 'ALL') {
      setSelectedEmployeeEmails([]);
    } else if (Array.isArray(val)) {
      setSelectedEmployeeEmails(val);
    } else {
      setSelectedEmployeeEmails([val]);
    }
  };

  const selectedEmployeeObjs = useMemo(() => {
    if (selectedEmployeeEmails.length === 0) return [];
    return formattedEmployees.filter(emp => {
      const email = (emp.email || '').toLowerCase().trim();
      const id = (emp.user_id || emp.id || '').toLowerCase().trim();
      const code = (emp.emp_code || emp.emp_id || '').toLowerCase().trim();
      const name = (emp.emp_name || emp.name || '').toLowerCase().trim();
      return selectedEmployeeEmails.some(sel => {
        const s = (sel || '').toLowerCase().trim();
        return s === email || (id && s === id) || (code && s === code) || (name && s === name);
      });
    });
  }, [selectedEmployeeEmails, formattedEmployees]);

  const selectedEmployeeObj = useMemo(() => {
    return selectedEmployeeObjs.length === 1 ? selectedEmployeeObjs[0] : null;
  }, [selectedEmployeeObjs]);

  const effectiveTargetEmail = useMemo(() => {
    if (selectedEmployeeEmails.length === 0) return '';
    return selectedEmployeeEmails.join(',');
  }, [selectedEmployeeEmails]);

  const isMyWorkSelected = useMemo(() => {
    if (selectedEmployeeEmails.length !== 1) return false;
    const sel = selectedEmployeeEmails[0].toLowerCase();
    if (myTeamMember && (sel === (myTeamMember.email || '').toLowerCase() || sel === (myTeamMember.user_id || '').toLowerCase())) return true;
    if (userEmail && sel === userEmail.toLowerCase()) return true;
    return false;
  }, [selectedEmployeeEmails, myTeamMember, userEmail]);

  const viewingLabel = useMemo(() => {
    if (selectedEmployeeEmails.length === 0) return 'All Team Members';
    if (selectedEmployeeEmails.length === 1) {
      const emp = selectedEmployeeObjs[0];
      return emp ? (emp.emp_name || emp.name || emp.email) : selectedEmployeeEmails[0];
    }
    const names = selectedEmployeeObjs.map(e => e.emp_name || e.name || e.email).filter(Boolean);
    if (names.length <= 2) return names.join(' & ');
    return `${names[0]}, ${names[1]} & ${names.length - 2} more (${names.length} Reps)`;
  }, [selectedEmployeeEmails, selectedEmployeeObjs]);

  const getStageFromStatus = (status) => {
    if (!status) return '01 - New Stage';
    const s = String(status || '').trim();
    if (s.startsWith('8;') || s.startsWith('08') || s.startsWith('8 -') || s.toLowerCase().includes('transfer to party')) return '08 - Transfer to Party';
    if (s.startsWith('1;') || s.startsWith('01') || s.startsWith('1 -') || s.toLowerCase().includes('new stage') || s === 'New' || s === 'Pending') return '01 - New Stage';
    if (s.startsWith('2;') || s.startsWith('02') || s.startsWith('2 -') || s.toLowerCase().includes('contact stage') || s.toLowerCase().includes('contacted')) return '02 - Contact Stage';
    if (s.startsWith('3;') || s.startsWith('03') || s.startsWith('3 -') || s.toLowerCase().includes('qualification stage') || s.toLowerCase().includes('qualified')) return '03 - Qualification Stage';
    if (s.startsWith('4;') || s.startsWith('04') || s.startsWith('4 -') || s.toLowerCase().includes('follow up stage') || s.toLowerCase().includes('follow-up') || s.toLowerCase().includes('reschedule')) return '04 - Follow Up Stage';
    if (s.startsWith('5;') || s.startsWith('05') || s.startsWith('5 -') || s.toLowerCase().includes('sales process') || s.toLowerCase().includes('quotation') || s.toLowerCase().includes('proposal')) return '05 - Sales Process Stage';
    if (s.startsWith('6;') || s.startsWith('06') || s.startsWith('6 -') || s.toLowerCase().includes('conversion stage') || s.toLowerCase().includes('negotiation')) return '06 - Conversion Stage';
    if (s.startsWith('7;') || s.startsWith('07') || s.startsWith('7 -') || s.toLowerCase().includes('final stage') || ['Converted', 'Order Received', 'Closed', 'Won', 'Lost'].some(k => s.toLowerCase().includes(k.toLowerCase()))) return '07 - Final Stage';
    const m = s.match(/^0?([1-8])/);
    if (m) {
      const num = parseInt(m[1], 10);
      const stageNames = {
        1: '01 - New Stage',
        2: '02 - Contact Stage',
        3: '03 - Qualification Stage',
        4: '04 - Follow Up Stage',
        5: '05 - Sales Process Stage',
        6: '06 - Conversion Stage',
        7: '07 - Final Stage',
        8: '08 - Transfer to Party'
      };
      if (stageNames[num]) return stageNames[num];
    }
    return '01 - New Stage';
  };

  const getStageNumber = (status) => {
    if (!status) return 1;
    const st = String(status).trim();
    if (st.startsWith('8;') || st.startsWith('08') || st.toLowerCase().includes('transfer to party')) return 8;
    if (st.startsWith('1;') || st.startsWith('01') || st.startsWith('1')) return 1;
    if (st.startsWith('2;') || st.startsWith('02') || st.startsWith('2')) return 2;
    if (st.startsWith('3;') || st.startsWith('03') || st.startsWith('3')) return 3;
    if (st.startsWith('4;') || st.startsWith('04') || st.startsWith('4')) return 4;
    if (st.startsWith('5;') || st.startsWith('05') || st.startsWith('5')) return 5;
    if (st.startsWith('6;') || st.startsWith('06') || st.startsWith('6')) return 6;
    if (st.startsWith('7;') || st.startsWith('07') || st.startsWith('7') || ['Converted', 'Order Received', 'Closed', 'Won', 'Lost'].some(k => st.toLowerCase().includes(k.toLowerCase()))) return 7;
    const m = st.match(/^0?([1-8])/);
    if (m) return parseInt(m[1], 10);
    return 1;
  };

  // Helper: check if a lead was created, followed up, or scheduled in the specified period (fast short-circuiting)
  const isLeadInPeriod = (lead, start, end, touchedLeadIdSet) => {
    if (!lead) return false;
    if (touchedLeadIdSet && touchedLeadIdSet.has(lead.id)) return true;

    if (lead.created_at) {
      const cDate = fastToISTDate(lead.created_at);
      if (cDate && (!start || cDate >= start) && (!end || cDate <= end)) return true;
    }
    if (lead.updated_at) {
      const uDate = fastToISTDate(lead.updated_at);
      if (uDate && (!start || uDate >= start) && (!end || uDate <= end)) return true;
    }
    if (lead.lead_date) {
      const lDate = fastToISTDate(lead.lead_date);
      if (lDate && (!start || lDate >= start) && (!end || lDate <= end)) return true;
    }
    const fStr = lead.follow_up_date || lead.next_follow_up_date;
    if (fStr) {
      const fDate = fastToISTDate(fStr);
      if (fDate && (!start || fDate >= start) && (!end || fDate <= end)) return true;
    }
    return false;
  };

  // High-performance single-pass Leads & Activity Engine (O(N) processing instead of O(N*M))
  const leadAnalyticsEngine = useMemo(() => {
    const leadMapById = new Map();
    const empAssignedLeadsMap = new Map();
    const touchedLeadSet = new Set();
    const actMap = new Map();

    formattedEmployees.forEach(emp => {
      const empEmail = (emp.email || '').toLowerCase();
      empAssignedLeadsMap.set(empEmail, []);
    });

    for (let i = 0; i < leads.length; i++) {
      const lead = leads[i];
      leadMapById.set(lead.id, lead);

      // 1. Group assigned leads to employee in O(1)
      if (lead.assigned_to) {
        const assignedEmp = employeeLookup.matchEmployee(lead.assigned_to);
        if (assignedEmp && assignedEmp.email) {
          const list = empAssignedLeadsMap.get(assignedEmp.email.toLowerCase());
          if (list) list.push(lead);
        }
      }

      // 2. Note activity in period
      const notes = Array.isArray(lead.lead_notes) ? lead.lead_notes : [];
      for (let j = 0; j < notes.length; j++) {
        const note = notes[j];
        let noteInPeriod = false;
        if (isAllTime) {
          noteInPeriod = true;
        } else {
          const nDate = fastToISTDate(note.created_at);
          if (nDate && (!startDate || nDate >= startDate) && (!endDate || nDate <= endDate)) {
            noteInPeriod = true;
          }
        }

        if (noteInPeriod) {
          touchedLeadSet.add(lead.id);

          const empKey = note.created_by || lead.assigned_to || '';
          const tm = employeeLookup.matchEmployee(empKey);
          if (tm) {
            const empName = tm.emp_name || tm.name || tm.email;
            const normKey = empName.toLowerCase();
            let entry = actMap.get(normKey);
            if (!entry) {
              entry = {
                employee: empName,
                empCode: tm.emp_code || tm.emp_id || '',
                email: tm.email || '',
                actions: 0,
                uniqueLeads: 0,
                leadIdSet: new Set()
              };
              actMap.set(normKey, entry);
            }
            entry.actions += 1;
            entry.leadIdSet.add(lead.id);
          }
        }
      }
    }

    const activityList = [];
    const activeMap = new Map();
    actMap.forEach((val, key) => {
      val.uniqueLeads = val.leadIdSet.size;
      activityList.push(val);
      activeMap.set(key, val);
      if (val.email) activeMap.set(val.email.toLowerCase(), val);
    });

    activityList.sort((a, b) => b.uniqueLeads - a.uniqueLeads || b.actions - a.actions);

    return {
      leadMapById,
      empAssignedLeadsMap,
      periodTouchedLeadIds: touchedLeadSet,
      employeeActivityList: activityList,
      crmActiveEmployeesMap: activeMap
    };
  }, [leads, isAllTime, startDate, endDate, formattedEmployees, employeeLookup]);

  const { periodTouchedLeadIds, employeeActivityList, crmActiveEmployeesMap } = leadAnalyticsEngine;

  // Reactive filtered leads responding dynamically to both Employee(s) and Date Range
  const filteredLeadsSync = useMemo(() => {
    // 1. Employee filter (if one or multiple reps are selected)
    let baseLeads;
    if (selectedEmployeeEmails.length > 0) {
      baseLeads = [];
      const seenLeads = new Set();
      for (let i = 0; i < selectedEmployeeObjs.length; i++) {
        const emp = selectedEmployeeObjs[i];
        const assigned = leadAnalyticsEngine.empAssignedLeadsMap.get((emp.email || '').toLowerCase()) || [];
        for (let j = 0; j < assigned.length; j++) {
          const l = assigned[j];
          if (!seenLeads.has(l.id)) {
            seenLeads.add(l.id);
            baseLeads.push(l);
          }
        }
      }
    } else {
      baseLeads = leads;
    }

    // 2. All Time view -> return all base leads
    if (isAllTime) return baseLeads;

    // 3. Period-scoped view -> filter by active leads in [startDate, endDate]
    const filtered = [];
    for (let i = 0; i < baseLeads.length; i++) {
      const l = baseLeads[i];
      if (isLeadInPeriod(l, startDate, endDate, leadAnalyticsEngine.periodTouchedLeadIds)) {
        filtered.push(l);
      }
    }
    return filtered;
  }, [leads, selectedEmployeeEmails, selectedEmployeeObjs, isAllTime, startDate, endDate, leadAnalyticsEngine]);

  // Scoped full CRM portfolio (for accurate CRM-wide Overdue & Due Today follow-ups)
  const scopedAllLeads = useMemo(() => {
    if (selectedEmployeeEmails.length === 0) return leads;
    const base = [];
    const seen = new Set();
    for (let i = 0; i < selectedEmployeeObjs.length; i++) {
      const emp = selectedEmployeeObjs[i];
      const assigned = leadAnalyticsEngine.empAssignedLeadsMap.get((emp.email || '').toLowerCase()) || [];
      for (let j = 0; j < assigned.length; j++) {
        const l = assigned[j];
        if (!seen.has(l.id)) {
          seen.add(l.id);
          base.push(l);
        }
      }
    }
    return base;
  }, [leads, selectedEmployeeEmails, selectedEmployeeObjs, leadAnalyticsEngine]);

  const kpis = useMemo(() => {
    const total = filteredLeadsSync.length;
    const todayIST = fastToISTDate(new Date());
    let overdueFollowups = 0;
    let todayFollowups = 0;
    let newLeads = 0;
    let followUps = 0;
    let inPipeline = 0;
    let won = 0;

    // 1. Overdue & Due Today computed across the FULL scoped CRM portfolio (never hidden by Today filter)
    for (let i = 0; i < scopedAllLeads.length; i++) {
      const l = scopedAllLeads[i];
      const fDateStr = l.follow_up_date || l.next_follow_up_date;
      if (fDateStr) {
        const dateOnly = fastToISTDate(fDateStr);
        if (dateOnly) {
          if (dateOnly < todayIST) overdueFollowups++;
          else if (dateOnly === todayIST) todayFollowups++;
        }
      }
    }

    // 2. Stage counts STRICTLY aligned with Leads by Stage chart (zero mismatch!)
    for (let i = 0; i < filteredLeadsSync.length; i++) {
      const l = filteredLeadsSync[i];
      const st = l.status || '';
      const stage = getStageFromStatus(st);
      if (stage === '01 - New Stage') {
        newLeads++;
      } else if (stage === '04 - Follow Up Stage') {
        followUps++;
      } else if (['02 - Contact Stage', '03 - Qualification Stage', '05 - Sales Process Stage', '06 - Conversion Stage'].includes(stage)) {
        inPipeline++;
      } else if (stage === '07 - Final Stage' && (st.includes('Won') || st.includes('Converted') || st.includes('Closed') || st.includes('Order Received'))) {
        won++;
      }
    }

    const actionNeeded = newLeads + followUps;
    return { total, newLeads, followUps, inPipeline, won, actionNeeded, overdueFollowups, todayFollowups };
  }, [filteredLeadsSync, scopedAllLeads]);

  const stageData = useMemo(() => {
    const stageCounts = {};
    for (let i = 0; i < filteredLeadsSync.length; i++) {
      const stage = getStageFromStatus(filteredLeadsSync[i].status);
      stageCounts[stage] = (stageCounts[stage] || 0) + 1;
    }
    return Object.keys(stageCounts).sort().map(stage => ({
      fullStage: stage,
      name: stage.split('- ')[1] || stage,
      count: stageCounts[stage]
    }));
  }, [filteredLeadsSync]);

  // Comprehensive Pipeline Stage & Sub-stage breakdown data
  const detailedStageBreakdown = useMemo(() => {
    const stageMap = {
      1: { fullStage: '01 - New Stage', shortName: 'New Stage', color: '#3b82f6', count: 0, subMap: {} },
      2: { fullStage: '02 - Contact Stage', shortName: 'Contact Stage', color: '#06b6d4', count: 0, subMap: {} },
      3: { fullStage: '03 - Qualification Stage', shortName: 'Qualification Stage', color: '#8b5cf6', count: 0, subMap: {} },
      4: { fullStage: '04 - Follow Up Stage', shortName: 'Follow Up Stage', color: '#f59e0b', count: 0, subMap: {} },
      5: { fullStage: '05 - Sales Process Stage', shortName: 'Sales Process Stage', color: '#ec4899', count: 0, subMap: {} },
      6: { fullStage: '06 - Conversion Stage', shortName: 'Conversion Stage', color: '#10b981', count: 0, subMap: {} },
      7: { fullStage: '07 - Final Stage', shortName: 'Final Stage', color: '#6366f1', count: 0, subMap: {} },
      8: { fullStage: '08 - Transfer to Party', shortName: 'Transfer to Party', color: '#0d9488', count: 0, subMap: {} }
    };

    for (let i = 0; i < filteredLeadsSync.length; i++) {
      const l = filteredLeadsSync[i];
      const num = getStageNumber(l.status);
      const target = stageMap[num] || stageMap[1];
      target.count++;

      let subName = 'General / Direct';
      const st = l.status || '';
      if (st) {
        if (st.includes('>')) {
          const parts = st.split('>');
          subName = parts[parts.length - 1].trim() || parts[0];
        } else if (st.includes(';')) {
          const parts = st.split(';');
          subName = parts[parts.length - 1].trim();
        } else {
          subName = st;
        }
      }
      target.subMap[subName] = (target.subMap[subName] || 0) + 1;
    }

    return Object.values(stageMap).map(item => {
      const substages = Object.keys(item.subMap).map(subLabel => ({
        label: subLabel,
        count: item.subMap[subLabel]
      })).sort((a, b) => b.count - a.count);

      return {
        ...item,
        substages
      };
    });
  }, [filteredLeadsSync]);

  // Lead Acquisition Source Breakdown (preserve remainder as Others)
  const sourceBreakdown = useMemo(() => {
    const map = {};
    for (let i = 0; i < filteredLeadsSync.length; i++) {
      const l = filteredLeadsSync[i];
      const src = (l.source || l.source_name || 'Direct / Unspecified').trim();
      map[src] = (map[src] || 0) + 1;
    }
    const sorted = Object.keys(map)
      .map(name => ({ name, count: map[name] }))
      .sort((a, b) => b.count - a.count);
    if (sorted.length <= 8) return sorted;
    const top = sorted.slice(0, 8);
    const othersCount = sorted.slice(8).reduce((sum, item) => sum + item.count, 0);
    return othersCount > 0 ? [...top, { name: 'Others', count: othersCount }] : top;
  }, [filteredLeadsSync]);

  const delegation = assignedWork.delegation || { total: 0, pending: 0, inProgress: 0, submitted: 0, completed: 0, overdue: 0, priorityBreakdown: { high: 0, medium: 0, low: 0 }, recentTasks: [] };
  const checklists = assignedWork.checklists || { totalSlots: 0, completed: 0, completedLate: 0, pending: 0, complianceRate: 0, isSunday: false, items: [] };

  const leadActionScore = useMemo(() => (
    kpis.total > 0
      ? Math.max(0, Math.min(100, Math.round(((kpis.total - kpis.actionNeeded) / kpis.total) * 100)))
      : 100
  ), [kpis]);

  // Load server-side metrics (e.g. WhatsApp stats)
  useEffect(() => {
    let isCancelled = false;
    async function loadMetrics() {
      setLoading(true);
      const totalLeadsCount = (filteredLeadsSync || []).length;
      const isGlobalQuery = selectedEmployeeEmails.length === 0 || totalLeadsCount > 500;
      const leadIds = isGlobalQuery ? [] : filteredLeadsSync.map(l => l.id);

      const periodLabel = isAllTime
        ? 'All Time'
        : (datePreset === 'today' ? 'Today' : (datePreset?.includes('week') ? 'Last 7 Days' : 'This Month'));

      try {
        const res = await getDashboardMetrics({
          leadIds,
          isGlobal: isGlobalQuery,
          dateFilter: periodLabel,
          startDate: startDate || null,
          endDate: endDate || null,
          isAllTime,
          tenantId,
          userCompany,
          adminCompanyFilter
        }, periodLabel);
        if (!isCancelled && res?.success && res?.data) {
          setMetrics(prev => ({
            ...prev,
            whatsappStats: res.data.whatsappStats || { period: 0, total: 0 }
          }));
        }
      } catch (err) {
        console.warn('Error loading dashboard metrics:', err);
      } finally {
        if (!isCancelled) setLoading(false);
      }
    }
    loadMetrics();
    return () => { isCancelled = true; };
  }, [filteredLeadsSync.length, isAllTime, datePreset, startDate, endDate, selectedEmployee, tenantId, userCompany, adminCompanyFilter]);

  const fetchAssignedWork = async () => {
    setLoadingAssignedWork(true);
    try {
      const res = await getUserAssignedWorkSummary({
        userEmail,
        targetEmail: effectiveTargetEmail,
        targetEmails: selectedEmployeeEmails,
        isAllSelected: selectedEmployee === 'All',
        targetDate: startDate || new Date(),
        startDate: startDate || null,
        endDate: endDate || null,
        isAllTime,
        tenantId,
        userCompany,
        adminCompanyFilter
      });
      if (res?.success) setAssignedWork(res.data);
    } catch (err) {
      console.warn('Error loading assigned work:', err);
    } finally {
      setLoadingAssignedWork(false);
    }
  };

  useEffect(() => { 
    fetchAssignedWork(); 
  }, [userEmail, effectiveTargetEmail, selectedEmployee, startDate, endDate, isAllTime, tenantId, userCompany, adminCompanyFilter]);

  // Load attendance, checklist compliance, recruitment summaries
  const fetchDashboardSummaries = async () => {
    setLoadingSummaries(true);
    try {
      const res = await getDashboardSummaries({ 
        targetDate: startDate || null,
        startDate: startDate || null,
        endDate: endDate || null,
        isAllTime,
        tenantId,
        userCompany,
        adminCompanyFilter
      });
      if (res?.success) setDashboardSummaries(res.data);
    } catch (e) {
      console.warn('Dashboard summaries error:', e);
    } finally {
      setLoadingSummaries(false);
    }
  };

  useEffect(() => {
    fetchDashboardSummaries();
  }, [startDate, endDate, isAllTime, tenantId, userCompany, adminCompanyFilter]);

  // Working days in current selected period (Mon–Sat, excluding Sundays)
  const attendanceWorkingDays = useMemo(() => {
    if (!startDate || !endDate || startDate === endDate) return 1;
    let count = 0;
    const cur = new Date(`${startDate}T12:00:00+05:30`);
    const end = new Date(`${endDate}T12:00:00+05:30`);
    while (cur <= end) {
      if (cur.getDay() !== 0) count++;
      cur.setDate(cur.getDate() + 1);
    }
    return Math.max(1, count);
  }, [startDate, endDate]);

  const isAttendanceRange = Boolean(startDate && endDate && startDate !== endDate);

  // Combined attendance records with CRM activity intelligence (defined before Scorecard so Scorecard can use attendance)
  const enrichedAttendanceRecords = useMemo(() => {
    const rawRecords = dashboardSummaries.attendanceSummary?.records || [];
    
    // Group records by employee email
    const empRecordsMap = new Map();
    const latestRecordMap = new Map();
    rawRecords.forEach(r => {
      const em = (r.email || '').toLowerCase().trim();
      if (!em) return;
      if (!empRecordsMap.has(em)) empRecordsMap.set(em, []);
      empRecordsMap.get(em).push(r);
      if (!latestRecordMap.has(em)) latestRecordMap.set(em, r);
    });

    return formattedEmployees.map(emp => {
      const email = (emp.email || '').toLowerCase();
      const userRecs = empRecordsMap.get(email) || [];
      const rawRec = latestRecordMap.get(email);
      const crmAct = crmActiveEmployeesMap.get(emp.emp_name?.toLowerCase()) || crmActiveEmployeesMap.get(email);
      const isCrmActive = Boolean(crmAct && crmAct.actions > 0);

      if (isAttendanceRange) {
        // Multi-day date range mode: aggregate period attendance performance
        const presentDays = userRecs.filter(r => ['PRESENT', 'LATE', 'HALF_DAY', 'REGULARIZED'].includes(r.status) || r.in_time).length;
        const lateDays = userRecs.filter(r => r.status === 'LATE').length;
        const halfDays = userRecs.filter(r => r.status === 'HALF_DAY').length;
        const leaveOrOffDays = userRecs.filter(r => ['ON_LEAVE', 'WEEK_OFF', 'CPL', 'LWP'].includes(r.status)).length;
        const absentDays = Math.max(0, attendanceWorkingDays - presentDays - leaveOrOffDays);
        const attendanceRate = attendanceWorkingDays > 0 ? Math.min(100, Math.round((presentDays / attendanceWorkingDays) * 100)) : 0;
        const inTime = rawRec?.in_time || null;
        const outTime = rawRec?.out_time || null;
        const workingMinutes = userRecs.reduce((sum, r) => sum + (Number(r.total_working_minutes) || 0), 0);

        let presenceStatus = 'ABSENT';
        let statusLabel = `No Punches Logged (0%)`;
        let statusColor = '#dc2626';

        if (attendanceRate >= 80) {
          presenceStatus = 'PRESENT';
          statusLabel = `Regular (${presentDays}/${attendanceWorkingDays}d · ${attendanceRate}%)`;
          statusColor = '#16a34a';
        } else if (attendanceRate >= 50) {
          presenceStatus = 'PRESENT';
          statusLabel = `Good (${presentDays}/${attendanceWorkingDays}d · ${attendanceRate}%)`;
          statusColor = '#2563eb';
        } else if (presentDays > 0) {
          presenceStatus = 'HALF_DAY';
          statusLabel = `Needs Attention (${presentDays}/${attendanceWorkingDays}d · ${attendanceRate}%)`;
          statusColor = '#d97706';
        } else if (leaveOrOffDays > 0) {
          presenceStatus = 'ON_LEAVE';
          statusLabel = `On Leave / Week Off (${leaveOrOffDays}d)`;
          statusColor = '#8b5cf6';
        } else if (isCrmActive) {
          presenceStatus = 'CRM_ACTIVE';
          statusLabel = `Active on CRM (${crmAct.actions} actions)`;
          statusColor = '#2563eb';
        }

        return {
          emp,
          empName: emp.emp_name || emp.name,
          empCode: emp.emp_code || emp.emp_id || '—',
          email,
          department: emp.department || 'General',
          designation: emp.designation || 'Staff',
          presenceStatus,
          statusLabel,
          statusColor,
          inTime,
          outTime,
          workingMinutes,
          presentDays,
          lateDays,
          halfDays,
          leaveOrOffDays,
          absentDays,
          attendanceRate,
          workingDays: attendanceWorkingDays,
          crmUpdates: crmAct?.actions || 0,
          crmLeadsTouched: crmAct?.uniqueLeads || 0
        };
      }

      // Single-day mode: punch terminal status for target day
      let presenceStatus = 'ABSENT';
      let statusLabel = 'Absent (No Punch)';
      let statusColor = '#dc2626';
      let inTime = null;
      const outTime = rawRec?.out_time || null;
      const workingMinutes = Number(rawRec?.total_working_minutes) || 0;
      const rawStatus = String(rawRec?.status || '').toUpperCase();

      if (rawStatus === 'ON_LEAVE') {
        presenceStatus = 'ON_LEAVE';
        statusLabel = 'On Leave';
        statusColor = '#8b5cf6';
      } else if (rawStatus === 'WEEK_OFF') {
        presenceStatus = 'WEEK_OFF';
        statusLabel = 'Week Off';
        statusColor = '#64748b';
      } else if (rawStatus === 'CPL') {
        presenceStatus = 'CPL';
        statusLabel = 'Comp Off (CPL)';
        statusColor = '#06b6d4';
      } else if (rawStatus === 'LWP') {
        presenceStatus = 'LWP';
        statusLabel = 'Leave Without Pay';
        statusColor = '#f97316';
      } else if (rawRec && (['PRESENT', 'LATE', 'HALF_DAY', 'REGULARIZED'].includes(rawStatus) || rawRec.in_time)) {
        presenceStatus = rawStatus || 'PRESENT';
        statusLabel = rawStatus === 'LATE' ? 'Late Punch'
                    : rawStatus === 'HALF_DAY' ? 'Half Day'
                    : rawStatus === 'REGULARIZED' ? 'Regularized'
                    : 'Punched Present';
        statusColor = rawStatus === 'LATE' ? '#d97706'
                    : rawStatus === 'HALF_DAY' ? '#f59e0b'
                    : '#16a34a';
        inTime = rawRec.in_time;
      } else if (isCrmActive) {
        presenceStatus = 'CRM_ACTIVE';
        statusLabel = `Active on CRM (${crmAct.actions} updates)`;
        statusColor = '#2563eb';
      }

      const isLeaveOrOff = ['ON_LEAVE', 'WEEK_OFF', 'CPL', 'LWP'].includes(presenceStatus);

      return {
        emp,
        empName: emp.emp_name || emp.name,
        empCode: emp.emp_code || emp.emp_id || '—',
        email,
        department: emp.department || 'General',
        designation: emp.designation || 'Staff',
        presenceStatus,
        statusLabel,
        statusColor,
        inTime,
        outTime,
        workingMinutes,
        presentDays: ['PRESENT', 'LATE', 'HALF_DAY', 'REGULARIZED'].includes(presenceStatus) ? 1 : 0,
        lateDays: presenceStatus === 'LATE' ? 1 : 0,
        halfDays: presenceStatus === 'HALF_DAY' ? 1 : 0,
        leaveOrOffDays: isLeaveOrOff ? 1 : 0,
        absentDays: presenceStatus === 'ABSENT' ? 1 : 0,
        attendanceRate: ['PRESENT', 'LATE', 'HALF_DAY', 'REGULARIZED'].includes(presenceStatus) ? 100 : 0,
        workingDays: 1,
        crmUpdates: crmAct?.actions || 0,
        crmLeadsTouched: crmAct?.uniqueLeads || 0
      };
    });
  }, [formattedEmployees, dashboardSummaries.attendanceSummary, crmActiveEmployeesMap, isAttendanceRange, attendanceWorkingDays]);

  const scopedAttendanceRecords = useMemo(() => {
    if (selectedEmployeeEmails.length === 0) return enrichedAttendanceRecords;
    return enrichedAttendanceRecords.filter(r => selectedEmployeeObjs.some(emp => isEmployeeMatch(r.email, emp) || isEmployeeMatch(r.empName, emp)));
  }, [enrichedAttendanceRecords, selectedEmployeeEmails, selectedEmployeeObjs]);

  const filteredAttendance = useMemo(() => {
    const list = scopedAttendanceRecords;
    if (attendanceFilter === 'PRESENT') return list.filter(r => ['PRESENT', 'LATE', 'HALF_DAY', 'REGULARIZED'].includes(r.presenceStatus) || (r.presentDays && r.presentDays > 0));
    if (attendanceFilter === 'LATE') return list.filter(r => r.presenceStatus === 'LATE' || (r.lateDays && r.lateDays > 0));
    if (attendanceFilter === 'ON_LEAVE') return list.filter(r => ['ON_LEAVE', 'WEEK_OFF', 'CPL', 'LWP'].includes(r.presenceStatus) || (r.leaveOrOffDays && r.leaveOrOffDays > 0));
    if (attendanceFilter === 'CRM_ACTIVE') return list.filter(r => r.presenceStatus === 'CRM_ACTIVE');
    if (attendanceFilter === 'ABSENT') return list.filter(r => r.presenceStatus === 'ABSENT' && (!r.presentDays || r.presentDays === 0));
    return list;
  }, [scopedAttendanceRecords, attendanceFilter]);

  const attendanceStats = useMemo(() => {
    const source = scopedAttendanceRecords;
    const total = source.length;
    const lateCount = source.filter(r => r.presenceStatus === 'LATE' || (r.lateDays && r.lateDays > 0)).length;
    const onLeaveCount = source.filter(r => ['ON_LEAVE', 'WEEK_OFF', 'CPL', 'LWP'].includes(r.presenceStatus) || (r.leaveOrOffDays && r.leaveOrOffDays > 0)).length;
    if (isAttendanceRange) {
      const activeWithPunches = source.filter(r => (r.presentDays || 0) > 0).length;
      const crmActiveOnly = source.filter(r => (r.presentDays || 0) === 0 && r.crmUpdates > 0).length;
      const effectivePresent = activeWithPunches + crmActiveOnly;
      const absent = source.filter(r => r.presenceStatus === 'ABSENT' && (r.presentDays || 0) === 0).length;
      const totalPresentLogs = source.reduce((sum, r) => sum + (r.presentDays || 0), 0);
      const totalExpectedLogs = total * attendanceWorkingDays;
      const effectivePercent = totalExpectedLogs > 0 ? Math.min(100, Math.round((totalPresentLogs / totalExpectedLogs) * 100)) : 0;
      return { total, punched: activeWithPunches, crmActiveOnly, effectivePresent, absent, lateCount, onLeaveCount, effectivePercent, totalPresentLogs, attendanceWorkingDays };
    }
    const punched = source.filter(r => ['PRESENT', 'LATE', 'HALF_DAY', 'REGULARIZED'].includes(r.presenceStatus)).length;
    const crmActiveOnly = source.filter(r => r.presenceStatus === 'CRM_ACTIVE').length;
    const effectivePresent = punched + crmActiveOnly;
    const absent = source.filter(r => r.presenceStatus === 'ABSENT').length;
    const effectivePercent = total > 0 ? Math.round((effectivePresent / total) * 100) : 0;
    return { total, punched, crmActiveOnly, effectivePresent, absent, lateCount, onLeaveCount, effectivePercent, totalPresentLogs: punched, attendanceWorkingDays: 1 };
  }, [scopedAttendanceRecords, isAttendanceRange, attendanceWorkingDays]);

  // Attendance lookup map for fast employee presence checking
  const attendanceRecordMap = useMemo(() => {
    const map = new Map();
    enrichedAttendanceRecords.forEach(att => {
      if (att.email) map.set(att.email.toLowerCase(), att);
      if (att.empName) map.set(att.empName.toLowerCase(), att);
    });
    return map;
  }, [enrichedAttendanceRecords]);

  // Helper: Categorize employee role for dynamic process weighting
  const getEmployeeRoleCategory = (emp, leadsAssignedCount) => {
    const dept = (emp.department || '').toLowerCase();
    const desig = (emp.designation || '').toLowerCase();
    if (dept.includes('human resource') || dept.includes('hr') || desig.includes('recruiter') || desig.includes('talent') || desig.includes('hra')) {
      return 'RECRUITER';
    }
    if (leadsAssignedCount > 0 || dept.includes('sales') || desig.includes('tele') || desig.includes('caller') || desig.includes('crm') || desig.includes('coordinator')) {
      return 'SALES';
    }
    return 'OPERATIONS';
  };

  // Helper: Match recruiter assigned/created_by string to employee
  const isRecruiterMatch = (recruiterField, emp) => {
    if (!recruiterField) return false;
    const f = recruiterField.toLowerCase();
    const name = (emp.emp_name || emp.name || '').toLowerCase();
    const email = (emp.email || '').toLowerCase();
    const code = (emp.emp_code || emp.emp_id || '').toLowerCase();
    if (name && f.includes(name)) return true;
    if (email && f.includes(email)) return true;
    if (code && f.includes(code)) return true;
    return false;
  };

  // Comprehensive Team Scorecard & Leaderboard calculations (Multi-Process Performance Engine)
  const teamScorecardData = useMemo(() => {
    const todayIST = fastToISTDate(new Date());
    const { empAssignedLeadsMap, periodTouchedLeadIds, crmActiveEmployeesMap, leadMapById } = leadAnalyticsEngine;

    return formattedEmployees.map(emp => {
      const empEmail = (emp.email || '').toLowerCase();
      const empName = emp.emp_name || emp.name || empEmail;

      // Activity stats from period metrics
      const act = crmActiveEmployeesMap.get(empName.toLowerCase()) || 
                  crmActiveEmployeesMap.get(empEmail) || 
                  { actions: 0, uniqueLeads: 0, leadIdSet: new Set() };

      // Leads assigned to this rep (All-time full assigned portfolio) - O(1) Instant Lookup
      const empAllLeads = empAssignedLeadsMap.get(empEmail) || [];

      // Total Assigned MUST ALWAYS reflect the representative's full portfolio
      const leadsAssigned = empAllLeads.length;

      // Leads active/touched in the selected period for this rep:
      let periodEmpLeads;
      if (isAllTime) {
        periodEmpLeads = empAllLeads;
      } else {
        const periodLeadIdSet = new Set();
        const activeLeads = [];
        for (let i = 0; i < empAllLeads.length; i++) {
          const l = empAllLeads[i];
          if (isLeadInPeriod(l, startDate, endDate, periodTouchedLeadIds)) {
            periodLeadIdSet.add(l.id);
            activeLeads.push(l);
          }
        }

        // Also add any leads that this rep personally touched/noted in the period (even if not strictly assigned to them)
        // O(1) ID lookup via leadMapById instead of scanning 44,552 leads
        if (act.leadIdSet && act.leadIdSet.size > 0) {
          act.leadIdSet.forEach(id => {
            if (!periodLeadIdSet.has(id)) {
              const l = leadMapById.get(id);
              if (l) {
                periodLeadIdSet.add(id);
                activeLeads.push(l);
              }
            }
          });
        }

        periodEmpLeads = activeLeads;
      }

      // Assigned stage breakdown (S1 to S8): Full distribution of representative's assigned portfolio
      const assignedStageBreakdown = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0 };
      for (let i = 0; i < empAllLeads.length; i++) {
        const num = getStageNumber(empAllLeads[i].status);
        if (assignedStageBreakdown[num] !== undefined) assignedStageBreakdown[num]++;
        else assignedStageBreakdown[1]++;
      }

      // Stage breakdown (S1 to S8): Dynamically reacts to selected date filter
      const stageBreakdown = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0 };
      for (let i = 0; i < periodEmpLeads.length; i++) {
        const num = getStageNumber(periodEmpLeads[i].status);
        if (stageBreakdown[num] !== undefined) stageBreakdown[num]++;
        else stageBreakdown[1]++;
      }

      // Overdue follow-ups for this rep (evaluated strictly in IST)
      let overdueFollowups = 0;
      let todayFollowups = 0;
      for (let i = 0; i < empAllLeads.length; i++) {
        const l = empAllLeads[i];
        const fDate = l.follow_up_date || l.next_follow_up_date;
        if (fDate) {
          const dStr = fastToISTDate(fDate);
          if (dStr) {
            if (dStr < todayIST) overdueFollowups++;
            else if (dStr === todayIST) todayFollowups++;
          }
        }
      }

      // Calculate touched leads for this representative:
      let assignedTouchedCount = 0;
      if (isAllTime) {
        for (let i = 0; i < empAllLeads.length; i++) {
          const l = empAllLeads[i];
          const stNum = getStageNumber(l.status);
          if (stNum > 1 || l.follow_up_date || l.next_follow_up_date || (Array.isArray(l.lead_notes) && l.lead_notes.length > 0) || (act.leadIdSet && act.leadIdSet.has(l.id))) {
            assignedTouchedCount++;
          }
        }
      } else {
        for (let i = 0; i < empAllLeads.length; i++) {
          const l = empAllLeads[i];
          // Strictly within selected period: touched if rep made activity/note on it in period, or lead was updated in period
          if (isLeadInPeriod(l, startDate, endDate, periodTouchedLeadIds) || (act.leadIdSet && act.leadIdSet.has(l.id)) || periodTouchedLeadIds.has(l.id)) {
            assignedTouchedCount++;
          }
        }
      }

      const effectiveTouched = Math.max(assignedTouchedCount, periodEmpLeads.length, act.uniqueLeads || 0);
      const leadsTouched = effectiveTouched;
      const periodTotal = isAllTime ? leadsAssigned : Math.max(periodEmpLeads.length, leadsTouched);
      const contactRate = periodTotal > 0 ? Math.min(100, Math.round((leadsTouched / periodTotal) * 100)) : 0;

      // Outreach Score (Max 30 pts): Directly reflects Touch Rate %
      const outreachScore = periodTotal > 0 
        ? Math.min(30, Math.round((contactRate / 100) * 30))
        : 0;

      // Checklists done vs pending for this employee (accounting for workingDays on DAILY slots)
      const empChecklistSlots = (dashboardSummaries.checklistSummary?.items || []).filter(c => {
        if (String(c.assigned_type || 'ALL').trim().toUpperCase() === 'ALL') return true;
        if (!c.assigned_employee_email) return false;
        const emails = c.assigned_employee_email.toLowerCase().split(',').map(e => e.trim()).filter(Boolean);
        return emails.includes(empEmail);
      });
      const checkWorkingDays = dashboardSummaries.checklistSummary?.workingDays || attendanceWorkingDays || 1;
      const checkTotal = empChecklistSlots.reduce(
        (sum, s) => sum + ((String(s.frequency || 'DAILY').toUpperCase() === 'DAILY') ? checkWorkingDays : 1),
        0
      );
      const checkDone = dashboardSummaries.checklistSummary?.submissionsByEmail?.[empEmail] ?? 0;

      // Delegated tasks
      const empTasks = (assignedWork.delegation?.recentTasks || []).filter(t => {
        return (t.assigned_to_email && t.assigned_to_email.toLowerCase() === empEmail) ||
               (t.assigned_to_name && t.assigned_to_name.toLowerCase() === empName.toLowerCase());
      });
      const tasksDone = empTasks.filter(t => t.status === 'COMPLETED').length;
      const tasksOverdue = empTasks.filter(t => t.is_overdue).length;

      // Attendance record
      const attRecord = attendanceRecordMap.get(empEmail) || attendanceRecordMap.get(empName.toLowerCase());

      // Role categorization
      const roleCategory = getEmployeeRoleCategory(emp, leadsAssigned);
      const roleLabel = roleCategory === 'SALES' ? 'Sales Rep' : roleCategory === 'RECRUITER' ? 'Recruiter / HR' : 'Operations';
      const roleBadgeBg = roleCategory === 'SALES' ? 'rgba(59, 130, 246, 0.12)' : roleCategory === 'RECRUITER' ? 'rgba(168, 85, 247, 0.12)' : 'rgba(100, 116, 139, 0.12)';
      const roleBadgeColor = roleCategory === 'SALES' ? 'var(--accent-color, #2563eb)' : roleCategory === 'RECRUITER' ? '#a855f7' : 'var(--text-secondary, #64748b)';

      // ------------------------------------------------------------------
      // PROCESS 1A: CALLING & OUTREACH (Max 30 pts)
      // ------------------------------------------------------------------
      const isCallerApplicable = leadsAssigned > 0 || effectiveTouched > 0 || act.actions > 0 || roleCategory === 'SALES';
      const callingProcess = {
        name: 'Calling & Outreach',
        score: isCallerApplicable ? outreachScore : 0,
        max: 30,
        metricText: isCallerApplicable ? `${effectiveTouched} touched · ${contactRate}% touch rate` : 'Exempt (No leads)',
        applicable: isCallerApplicable
      };

      // ------------------------------------------------------------------
      // PROCESS 1B: RECRUITER & CANDIDATE PIPELINE (Max 30 pts)
      // ------------------------------------------------------------------
      const myPositions = (dashboardSummaries.recruitmentSummary?.positions || []).filter(p => 
        isRecruiterMatch(p.recruiter_assigned, emp) || 
        isRecruiterMatch(p.created_by, emp) ||
        (p.department && emp.department && p.department.toLowerCase() === emp.department.toLowerCase())
      );
      const myPositionIds = new Set(myPositions.map(p => p.id));
      const myCandidates = (dashboardSummaries.recruitmentSummary?.candidates || []).filter(c => 
        isRecruiterMatch(c.created_by, emp) || 
        myPositionIds.has(c.position_id)
      );
      const inInterview = myCandidates.filter(c => c.current_stage === 'S03' || (c.candidate_status || '').toLowerCase().includes('interview')).length;
      const shortlisted = myCandidates.filter(c => c.current_stage === 'S07' || (c.candidate_status || '').toLowerCase().includes('shortlist')).length;
      const hired = myCandidates.filter(c => c.current_stage === 'S09' || (c.candidate_status || '').toLowerCase().includes('joined') || c.current_stage === 'S08').length;
      const recruiterWorkCount = myCandidates.length;

      const isRecruiterApplicable = roleCategory === 'RECRUITER' || recruiterWorkCount > 0 || myPositions.length > 0;
      const recScore = Math.min(30, Math.round((recruiterWorkCount / 5) * 15 + (inInterview * 5) + (shortlisted * 5) + (hired * 10)));
      const recruiterProcess = {
        name: 'Recruiter Pipeline',
        score: isRecruiterApplicable ? recScore : 0,
        max: 30,
        metricText: isRecruiterApplicable 
          ? (recruiterWorkCount > 0 ? `${recruiterWorkCount} candidates · ${inInterview} in-interview · ${hired} hired` : '0 active candidates')
          : 'Exempt (Not a Recruiter)',
        applicable: isRecruiterApplicable
      };

      const primaryProcess = roleCategory === 'RECRUITER' ? recruiterProcess : callingProcess;

      // ------------------------------------------------------------------
      // PROCESS 2: FOLLOW-UP DISCIPLINE / REQUISITIONS (Max 25 pts)
      // ------------------------------------------------------------------
      let followupProcess = {
        name: roleCategory === 'RECRUITER' ? 'Requisition Mgmt' : 'Follow-up Discipline',
        score: 0,
        max: 25,
        metricText: roleCategory === 'RECRUITER' ? 'Openings tracked' : 'No leads assigned',
        applicable: roleCategory === 'RECRUITER' ? true : leadsAssigned > 0,
        adherenceRate: 100
      };

      if (roleCategory === 'RECRUITER') {
        const myPositions = (dashboardSummaries.recruitmentSummary?.positions || []).filter(p => 
          isRecruiterMatch(p.recruiter_assigned, emp) || 
          isRecruiterMatch(p.created_by, emp) ||
          (p.department && emp.department && p.department.toLowerCase() === emp.department.toLowerCase())
        );
        const activeCount = myPositions.filter(p => p.status !== 'CLOSED').length;
        followupProcess.score = myPositions.length > 0 ? 25 : 15;
        followupProcess.adherenceRate = 100;
        followupProcess.metricText = `${activeCount} active requisitions`;
      } else if (leadsAssigned > 0) {
        if (overdueFollowups === 0) {
          followupProcess.score = 25;
          followupProcess.adherenceRate = 100;
          followupProcess.metricText = '0 overdue (100% on time)';
        } else {
          // Tiered adherence based on overdue count
          if (overdueFollowups <= 2) followupProcess.score = 22;
          else if (overdueFollowups <= 5) followupProcess.score = 18;
          else if (overdueFollowups <= 10) followupProcess.score = 14;
          else if (overdueFollowups <= 20) followupProcess.score = 10;
          else if (overdueFollowups <= 40) followupProcess.score = 5;
          else followupProcess.score = 0;

          followupProcess.adherenceRate = Math.round((followupProcess.score / 25) * 100);
          followupProcess.metricText = `${overdueFollowups} overdue (${followupProcess.adherenceRate}% adherence)`;
        }
      }

      // ------------------------------------------------------------------
      // PROCESS 3: DAILY CHECKLIST COMPLIANCE (Max 20 pts)
      // ------------------------------------------------------------------
      let checklistProcess = {
        name: 'Daily Checklists',
        score: 0,
        max: 20,
        metricText: checkTotal > 0 ? `${checkDone}/${checkTotal} slots (${Math.round((checkDone / checkTotal) * 100)}%)` : 'No slots scheduled',
        applicable: checkTotal > 0,
        complianceRate: checkTotal > 0 ? Math.min(100, Math.round((checkDone / checkTotal) * 100)) : 0
      };
      if (checkTotal > 0) {
        checklistProcess.score = Math.round((checklistProcess.complianceRate / 100) * 20);
      }

      // ------------------------------------------------------------------
      // PROCESS 4: DELEGATION & TASKS (Max 15 pts)
      // ------------------------------------------------------------------
      let taskProcess = {
        name: 'Delegation Tasks',
        score: 0,
        max: 15,
        metricText: empTasks.length > 0 ? `${tasksDone}/${empTasks.length} done` : 'No tasks assigned',
        applicable: empTasks.length > 0,
        taskRate: empTasks.length > 0 ? Math.max(0, Math.min(100, Math.round((tasksDone / empTasks.length) * 100) - (tasksOverdue * 15))) : 0
      };
      if (empTasks.length > 0) {
        taskProcess.score = Math.round((taskProcess.taskRate / 100) * 15);
      }

      // ------------------------------------------------------------------
      // PROCESS 5: ATTENDANCE & PRESENCE (Max 10 pts)
      // ------------------------------------------------------------------
      let attendanceProcess = {
        name: 'Attendance & Presence',
        score: 0,
        max: 10,
        metricText: attRecord?.statusLabel || 'Absent',
        applicable: true,
        presenceStatus: attRecord?.presenceStatus || 'ABSENT'
      };
      if (attRecord?.presenceStatus === 'PRESENT') attendanceProcess.score = 10;
      else if (attRecord?.presenceStatus === 'CRM_ACTIVE') attendanceProcess.score = 8.5;
      else if (attRecord?.presenceStatus === 'LATE') attendanceProcess.score = 7;
      else if (attRecord?.presenceStatus === 'HALF_DAY') attendanceProcess.score = 5;
      else attendanceProcess.score = 0;

      // Ensure backward/forward compatible properties on each process object
      [callingProcess, recruiterProcess, primaryProcess, followupProcess, checklistProcess, taskProcess, attendanceProcess].forEach(p => {
        p.earned = p.score;
        p.weight = p.max;
        p.metric = p.metricText;
      });

      // Dynamic normalization across applicable processes (coreProcess max 30 + followup 25 + checklist 20 + task 15 + attendance 10 = exactly 100 max points)
      const coreProcess = roleCategory === 'RECRUITER' ? recruiterProcess : callingProcess;
      const applicableList = [coreProcess, followupProcess, checklistProcess, taskProcess, attendanceProcess].filter(p => p.applicable);
      const earnedPoints = applicableList.reduce((acc, p) => acc + p.score, 0);
      const maxPoints = applicableList.reduce((acc, p) => acc + p.max, 0);

      const hasActiveWork = act.actions > 0 || act.uniqueLeads > 0 || checkDone > 0 || tasksDone > 0 || recruiterWorkCount > 0 || (attRecord?.presenceStatus && attRecord.presenceStatus !== 'ABSENT');

      let totalScore = 0;
      let tier = 'INACTIVE';
      let tierLabel = 'Shift Not Started';
      let tierColor = '#94a3b8';
      let tierBg = 'rgba(148, 163, 184, 0.12)';

      if (hasActiveWork && maxPoints > 0) {
        totalScore = Math.min(100, Math.round((earnedPoints / maxPoints) * 100));
        if (totalScore >= 80) {
          tier = 'STAR';
          tierLabel = 'Star Performer';
          tierColor = '#10b981';
          tierBg = 'rgba(16, 185, 129, 0.14)';
        } else if (totalScore >= 60) {
          tier = 'ON_TRACK';
          tierLabel = 'On Track';
          tierColor = 'var(--accent-color, #2563eb)';
          tierBg = 'rgba(59, 130, 246, 0.14)';
        } else if (totalScore >= 40) {
          tier = 'NEEDS_ATTENTION';
          tierLabel = 'Needs Attention';
          tierColor = '#f59e0b';
          tierBg = 'rgba(245, 158, 11, 0.14)';
        } else {
          tier = 'CRITICAL';
          tierLabel = 'Critical / Lagging';
          tierColor = '#ef4444';
          tierBg = 'rgba(239, 68, 68, 0.14)';
        }
      }

      return {
        emp,
        empName,
        empEmail,
        department: emp.department || 'General',
        designation: emp.designation || 'Staff',
        roleCategory,
        roleLabel,
        roleBadgeBg,
        leadsAssigned,
        leadsTouched,
        contactRate,
        outreachScore,
        stageBreakdown,
        assignedStageBreakdown,
        updatesCount: act.actions,
        overdueFollowups,
        todayFollowups,
        checkDone,
        checkTotal,
        tasksDone,
        tasksTotal: empTasks.length,
        tasksOverdue,
        attRecord,
        hasActiveWork,
        callingProcess,
        recruiterProcess,
        primaryProcess,
        followupProcess,
        checklistProcess,
        taskProcess,
        attendanceProcess,
        totalScore,
        tier,
        tierLabel,
        tierColor,
        tierBg
      };
    }).sort((a, b) => {
      const aActive = a.hasActiveWork ? 1 : 0;
      const bActive = b.hasActiveWork ? 1 : 0;
      if (bActive !== aActive) return bActive - aActive;
      if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
      const aVol = a.updatesCount + a.checkDone + a.tasksDone;
      const bVol = b.updatesCount + b.checkDone + b.tasksDone;
      if (bVol !== aVol) return bVol - aVol;
      return b.leadsAssigned - a.leadsAssigned;
    });
  }, [formattedEmployees, isAllTime, startDate, endDate, leadAnalyticsEngine, dashboardSummaries.checklistSummary, dashboardSummaries.recruitmentSummary, assignedWork.delegation, attendanceRecordMap]);

  // Filtered leaderboard with Role/Department filter and selected employee(s) filter
  const filteredScorecard = useMemo(() => {
    let list = teamScorecardData;
    if (selectedEmployeeEmails.length > 0) {
      list = list.filter(s => selectedEmployeeObjs.some(emp => isEmployeeMatch(s.empEmail, emp) || isEmployeeMatch(s.empName, emp)));
    }
    if (scorecardDeptFilter !== 'ALL') {
      list = list.filter(s => s.roleCategory === scorecardDeptFilter);
    }
    if (scorecardSearch.trim()) {
      const q = scorecardSearch.toLowerCase();
      list = list.filter(s =>
        s.empName.toLowerCase().includes(q) ||
        s.empEmail.toLowerCase().includes(q) ||
        s.department.toLowerCase().includes(q) ||
        s.designation.toLowerCase().includes(q)
      );
    }
    return list;
  }, [teamScorecardData, selectedEmployeeEmails, selectedEmployeeObjs, scorecardDeptFilter, scorecardSearch]);

  // Active Top 3 Podium Winners (Only reps with real logged performance)
  const activePodiumWinners = useMemo(() => {
    return filteredScorecard
      .filter(r => r.totalScore > 0 && r.hasActiveWork)
      .slice(0, 3);
  }, [filteredScorecard]);

  // Filtered Delegation tasks
  const delegationTasksList = useMemo(() => {
    let list = assignedWork.delegation?.recentTasks || [];
    if (selectedEmployeeEmails.length > 0) {
      list = list.filter(t => {
        const tEmail = (t.assigned_to_email || '').toLowerCase();
        const tName = (t.assigned_to_name || '').toLowerCase();
        return selectedEmployeeObjs.some(emp => {
          const empEmail = (emp.email || '').toLowerCase();
          const empName = (emp.emp_name || emp.name || '').toLowerCase();
          return (tEmail && tEmail === empEmail) || (tName && tName === empName);
        });
      });
    }
    if (!taskSearch.trim()) return list;
    const q = taskSearch.toLowerCase();
    return list.filter(t =>
      t.title?.toLowerCase().includes(q) ||
      t.task_code?.toLowerCase().includes(q) ||
      t.assigned_to_name?.toLowerCase().includes(q) ||
      t.delegated_by_name?.toLowerCase().includes(q)
    );
  }, [assignedWork.delegation, taskSearch, selectedEmployeeEmails, selectedEmployeeObjs]);

  // Filtered Checklists list (scoped by selected employees + accurate per-slot completionMap)
  const checklistItemsList = useMemo(() => {
    const rawList = dashboardSummaries.checklistSummary?.items?.length > 0
      ? dashboardSummaries.checklistSummary.items
      : assignedWork.checklists?.items || [];
    const slotMap = dashboardSummaries.checklistSummary?.slotCompletionMap || {};

    let list = rawList.map(item => {
      const slotKey = item.raw_slot_id ? `${item.template_id}::${item.raw_slot_id}` : null;
      const sc = slotKey ? slotMap[slotKey] : null;
      if (!sc) return item;

      if (selectedEmployeeEmails.length > 0) {
        const selSet = new Set(selectedEmployeeEmails.map(e => String(e || '').trim().toLowerCase()).filter(Boolean));
        const matchedCount = (sc.completedEmails || []).filter(em => selSet.has(em)).length;
        if (matchedCount === 0) return { ...item, status: 'PENDING', isDelayed: false };
        if (item.completion_mode === 'ANY_ONE' || matchedCount >= selSet.size) {
          return { ...item, status: 'COMPLETED', isDelayed: sc.isLateCount > 0 };
        }
        return { ...item, status: 'PARTIAL', isDelayed: sc.isLateCount > 0 };
      }

      const assignedCount = item.completion_mode === 'ANY_ONE'
        ? 1
        : (item.assigned_type === 'SPECIFIC' && item.assigned_employee_email
          ? item.assigned_employee_email.split(',').filter(Boolean).length
          : Math.max(1, formattedEmployees.length));
      const status = sc.completedEmails.length >= assignedCount ? 'COMPLETED' : (sc.count > 0 ? 'PARTIAL' : 'PENDING');
      return { ...item, status, isDelayed: sc.isLateCount > 0 };
    });

    if (selectedEmployeeEmails.length > 0) {
      list = list.filter(item => {
        if (item.assigned_type === 'ALL' || !item.assigned_employee_email) return true;
        const emails = String(item.assigned_employee_email).toLowerCase().split(',').map(e => e.trim()).filter(Boolean);
        return selectedEmployeeObjs.some(emp => emails.includes((emp.email || '').toLowerCase()));
      });
    }

    if (!checklistSearch.trim()) return list;
    const q = checklistSearch.toLowerCase();
    return list.filter(c =>
      c.title?.toLowerCase().includes(q) ||
      c.department?.toLowerCase().includes(q) ||
      c.due_time?.toLowerCase().includes(q)
    );
  }, [dashboardSummaries.checklistSummary, assignedWork.checklists, checklistSearch, selectedEmployeeEmails, selectedEmployeeObjs, formattedEmployees.length]);

  // Employee-wise checklist compliance matrix for approved staff
  const employeeChecklistMatrix = useMemo(() => {
    const allItems = dashboardSummaries.checklistSummary?.items || [];
    const submissionsByEmail = dashboardSummaries.checklistSummary?.submissionsByEmail || {};
    const workingDays = dashboardSummaries.checklistSummary?.workingDays || attendanceWorkingDays || 1;

    return formattedEmployees.map(emp => {
      const email = (emp.email || '').toLowerCase().trim();
      // Slots assigned to this employee (only ALL templates apply to everyone)
      const assignedSlots = allItems.filter(c => {
        if (String(c.assigned_type || 'ALL').trim().toUpperCase() === 'ALL') return true;
        if (!c.assigned_employee_email) return false;
        const emails = c.assigned_employee_email.toLowerCase().split(',').map(e => e.trim()).filter(Boolean);
        return emails.includes(email);
      });

      const totalPerDay = assignedSlots.length;
      const total = assignedSlots.reduce(
        (sum, s) => sum + ((String(s.frequency || 'DAILY').toUpperCase() === 'DAILY') ? workingDays : 1),
        0
      );
      const completed = submissionsByEmail[email] || 0;
      const pending = Math.max(0, total - completed);
      const rate = total > 0 ? Math.min(100, Math.round((completed / total) * 100)) : 0;

      let statusLabel = 'Pending';
      let statusColor = '#b45309';
      let statusBg = '#fef3c7';

      if (total === 0) {
        statusLabel = 'No Slots Scheduled';
        statusColor = 'var(--text-secondary)';
        statusBg = 'var(--th-bg)';
      } else if (completed >= total) {
        statusLabel = `All Done (${completed})`;
        statusColor = '#15803d';
        statusBg = '#dcfce7';
      } else if (completed > 0) {
        statusLabel = `${completed}/${total} Done (${rate}%)`;
        statusColor = '#2563eb';
        statusBg = '#dbeafe';
      }

      return {
        emp,
        empName: emp.emp_name || emp.name,
        empEmail: email,
        department: emp.department || 'General',
        designation: emp.designation || 'Staff',
        totalPerDay,
        workingDays,
        total,
        completed,
        pending,
        rate,
        statusLabel,
        statusColor,
        statusBg
      };
    }).sort((a, b) => b.rate - a.rate || b.completed - a.completed);
  }, [formattedEmployees, dashboardSummaries.checklistSummary, attendanceWorkingDays]);

  const scopedEmployeeChecklist = useMemo(() => {
    if (selectedEmployeeEmails.length === 0) return employeeChecklistMatrix;
    return employeeChecklistMatrix.filter(m => selectedEmployeeObjs.some(emp => isEmployeeMatch(m.empEmail, emp) || isEmployeeMatch(m.empName, emp)));
  }, [employeeChecklistMatrix, selectedEmployeeEmails, selectedEmployeeObjs]);

  const checklistAggregates = useMemo(() => {
    let assignedTotal = 0;
    let completedTotal = 0;
    let pendingTotal = 0;

    scopedEmployeeChecklist.forEach(row => {
      assignedTotal += row.total;
      completedTotal += row.completed;
      pendingTotal += row.pending;
    });

    const compliance = assignedTotal > 0 ? Math.min(100, Math.round((completedTotal / assignedTotal) * 100)) : 0;
    const distinctSlots = selectedEmployeeEmails.length > 0
      ? checklistItemsList.length
      : (dashboardSummaries.checklistSummary?.totalSlots || checklists.totalSlots || 0);
    const completedLate = dashboardSummaries.checklistSummary?.late ?? checklists.completedLate ?? 0;
    const workingDays = dashboardSummaries.checklistSummary?.workingDays || attendanceWorkingDays || 1;

    return {
      distinctSlots,
      assignedTotal,
      completedTotal,
      pendingTotal,
      compliance,
      completedLate,
      workingDays
    };
  }, [scopedEmployeeChecklist, selectedEmployeeEmails.length, checklistItemsList.length, dashboardSummaries.checklistSummary, checklists, attendanceWorkingDays]);

  const filteredEmployeeChecklist = useMemo(() => {
    const list = scopedEmployeeChecklist;
    if (!checklistSearch.trim()) return list;
    const q = checklistSearch.toLowerCase();
    return list.filter(m =>
      m.empName.toLowerCase().includes(q) ||
      m.empEmail.toLowerCase().includes(q) ||
      m.department.toLowerCase().includes(q)
    );
  }, [scopedEmployeeChecklist, checklistSearch]);

  // Scoped Recruitment Summary (respects employee filter & date range consistently across KPIs and tables)
  const scopedRecruitment = useMemo(() => {
    const rawPositions = dashboardSummaries.recruitmentSummary?.positions || [];
    const rawCandidates = dashboardSummaries.recruitmentSummary?.candidates || [];

    const inRange = (dateStr) => {
      if (isAllTime || !startDate || !endDate) return true;
      const d = fastToISTDate(dateStr);
      return Boolean(d && d >= startDate && d <= endDate);
    };

    let candidates = rawCandidates;
    if (selectedEmployeeEmails.length > 0) {
      candidates = candidates.filter(c => selectedEmployeeObjs.some(emp =>
        isRecruiterMatch(c.created_by, emp) || isRecruiterMatch(c.recruiter_assigned, emp)
      ));
    }
    if (!isAllTime && startDate && endDate) {
      candidates = candidates.filter(c => inRange(c.created_at));
    }

    const activePosIdsWithCandidates = new Set(candidates.map(c => c.position_id).filter(Boolean));
    let positions = rawPositions;
    if (selectedEmployeeEmails.length > 0) {
      positions = positions.filter(p => selectedEmployeeObjs.some(emp =>
        isRecruiterMatch(p.recruiter_assigned, emp) || isRecruiterMatch(p.created_by, emp)
      ));
    }
    if (!isAllTime && startDate && endDate) {
      positions = positions.filter(p =>
        (p.status !== 'CLOSED' && p.status !== 'S12') ||
        inRange(p.created_at) ||
        activePosIdsWithCandidates.has(p.id)
      );
    }

    // Live active pipeline (independent of Today filter so open hiring pipeline is never hidden as 0!)
    let employeeScopedCandidates = rawCandidates;
    if (selectedEmployeeEmails.length > 0) {
      employeeScopedCandidates = employeeScopedCandidates.filter(c => selectedEmployeeObjs.some(emp =>
        isRecruiterMatch(c.created_by, emp) || isRecruiterMatch(c.recruiter_assigned, emp)
      ));
    }
    const isRejectedCandidate = (c) =>
      (c.candidate_status || '').toLowerCase().includes('reject') ||
      (c.candidate_status || '').toLowerCase().includes('dropped') ||
      (c.candidate_status || '').toLowerCase().includes('no show');
    const isHiredCandidate = (c) =>
      ['S08', 'S09', 'S10', 'S11'].includes(c.current_stage) ||
      (c.candidate_status || '').toLowerCase().includes('joined') ||
      (c.candidate_status || '').toLowerCase().includes('loi');
    const activePipeline = employeeScopedCandidates.filter(c => !isRejectedCandidate(c) && c.current_stage !== 'S12').length;
    const activeInInterview = employeeScopedCandidates.filter(c => c.current_stage === 'S03' || (c.candidate_status || '').toLowerCase().includes('interview')).length;
    const activeShortlisted = employeeScopedCandidates.filter(c => c.current_stage === 'S07' || (c.candidate_status || '').toLowerCase().includes('shortlist')).length;
    const activeHired = employeeScopedCandidates.filter(isHiredCandidate).length;

    const openPositions = positions.filter(p => p.status !== 'CLOSED' && p.status !== 'S12').length;
    const totalVacancies = positions.reduce((a, b) => a + (Number(b.openings) || 1), 0);
    const inInterview = candidates.filter(c => c.current_stage === 'S03' || (c.candidate_status || '').toLowerCase().includes('interview')).length;
    const shortlisted = candidates.filter(c => c.current_stage === 'S07' || (c.candidate_status || '').toLowerCase().includes('shortlist')).length;
    const hired = candidates.filter(isHiredCandidate).length;
    const rejected = candidates.filter(isRejectedCandidate).length;

    return {
      positions,
      candidates,
      openPositions,
      totalVacancies,
      totalCandidates: candidates.length,
      newInPeriod: candidates.length,
      inInterview,
      shortlisted,
      hired,
      rejected,
      activePipeline,
      activeInInterview,
      activeShortlisted,
      activeHired
    };
  }, [dashboardSummaries.recruitmentSummary, isAllTime, startDate, endDate, selectedEmployeeEmails, selectedEmployeeObjs]);

  // Unified Checklist source & Work Health score (single source of truth across all Overview cards)
  const effectiveChecklistSummary = useMemo(() => {
    if (selectedEmployeeEmails.length > 0) {
      return {
        totalSlots: checklistAggregates.assignedTotal,
        completed: checklistAggregates.completedTotal,
        pending: checklistAggregates.pendingTotal,
        late: checklistAggregates.completedLate,
        complianceRate: checklistAggregates.compliance
      };
    }
    const cs = dashboardSummaries.checklistSummary;
    if (cs && (cs.totalSlots > 0 || cs.expectedSlots > 0 || cs.completed > 0)) {
      return {
        totalSlots: cs.expectedSlots ?? cs.totalSlots ?? 0,
        completed: cs.completed ?? 0,
        pending: cs.pending ?? 0,
        late: cs.late ?? 0,
        complianceRate: cs.complianceRate ?? 0
      };
    }
    return {
      totalSlots: checklists.totalSlots || 0,
      completed: checklists.completed || 0,
      pending: checklists.pending || 0,
      late: checklists.completedLate || 0,
      complianceRate: checklists.complianceRate || 0
    };
  }, [selectedEmployeeEmails.length, checklistAggregates, dashboardSummaries.checklistSummary, checklists]);

  const workHealthScore = useMemo(() => {
    const hasTasks = delegation.total > 0;
    const taskScore = hasTasks ? Math.round((delegation.completed / delegation.total) * 100) : null;
    const hasChecklists = effectiveChecklistSummary.totalSlots > 0;
    const checklistScore = hasChecklists ? effectiveChecklistSummary.complianceRate : null;
    if (hasTasks && hasChecklists) return Math.round((taskScore * 0.4) + (checklistScore * 0.4) + (leadActionScore * 0.2));
    if (hasTasks) return Math.round((taskScore * 0.6) + (leadActionScore * 0.4));
    if (hasChecklists) return Math.round((checklistScore * 0.7) + (leadActionScore * 0.3));
    return leadActionScore;
  }, [delegation, effectiveChecklistSummary, leadActionScore]);

  const moduleSums = dashboardSummaries.moduleSummaries || {
    partyMaster: { total: 0, active: 0, onboarding: 0, newInPeriod: 0 },
    orderDesk: { callsLogged: 0, ordersPlaced: 0, callbacks: 0, conversionRate: 0, dueSchedule: 0 },
    orderPipeline: { ordersBooked: 0, bookedValue: 0, openOrders: 0, deliveredOrders: 0 },
    complaints: { total: 0, open: 0, closed: 0, breached: 0, newInPeriod: 0 },
    callCenter: { totalCalls: 0, answered: 0, missed: 0, talkMinutes: 0 },
    fieldForce: { total: 0, active: 0, completed: 0, overdue: 0 },
    taskPlanner: { total: 0, open: 0, completed: 0, carriedForward: 0 },
    financeGst: { docsInPeriod: 0, salesValue: 0, pendingCount: 0 },
    complianceAssets: { activeCompliances: 0, expiringSoon: 0, expired: 0, totalAssets: 0 }
  };

  // Filtered Recruitment Candidates
  const filteredCandidatesList = useMemo(() => {
    let list = scopedRecruitment.candidates;
    if (recruiterFilter !== 'ALL') {
      if (recruiterFilter === 'REJECTED') {
        list = list.filter(c => (c.candidate_status || '').toLowerCase().includes('reject') || (c.candidate_status || '').toLowerCase().includes('dropped') || (c.candidate_status || '').toLowerCase().includes('no show'));
      } else if (recruiterFilter === 'INTERVIEW') {
        list = list.filter(c => c.current_stage === 'S03' || (c.candidate_status || '').toLowerCase().includes('interview'));
      } else if (recruiterFilter === 'SHORTLISTED') {
        list = list.filter(c => c.current_stage === 'S07' || (c.candidate_status || '').toLowerCase().includes('shortlist'));
      } else if (recruiterFilter === 'HIRED') {
        list = list.filter(c => ['S08', 'S09', 'S10', 'S11'].includes(c.current_stage) || (c.candidate_status || '').toLowerCase().includes('joined') || (c.candidate_status || '').toLowerCase().includes('loi'));
      } else {
        list = list.filter(c => c.current_stage === recruiterFilter);
      }
    }
    if (recruiterSearch.trim()) {
      const q = recruiterSearch.toLowerCase().trim();
      list = list.filter(c =>
        (c.name || '').toLowerCase().includes(q) ||
        (c.email || '').toLowerCase().includes(q) ||
        (c.phone || '').toLowerCase().includes(q) ||
        (c.candidate_code || '').toLowerCase().includes(q) ||
        (c.recruitment_positions?.title || '').toLowerCase().includes(q) ||
        (c.recruitment_positions?.department || '').toLowerCase().includes(q)
      );
    }
    return list;
  }, [scopedRecruitment.candidates, recruiterFilter, recruiterSearch]);

  // Filtered Team Member Lead Matrix Data for Tab 6 (reflects selected employee(s))
  const filteredLeadMatrixData = useMemo(() => {
    return teamScorecardData.filter(r => {
      if (selectedEmployeeEmails.length > 0) {
        const isMatch = selectedEmployeeObjs.some(emp => isEmployeeMatch(r.empEmail, emp) || isEmployeeMatch(r.empName, emp));
        if (!isMatch) return false;
      }
      if (leadBreakdownFilter === 'WITH_LEADS' && r.leadsAssigned === 0) return false;
      if (leadBreakdownFilter === 'TOP_PERFORMERS') {
        const contactRate = r.contactRate !== undefined ? r.contactRate : (r.leadsAssigned > 0 ? (r.leadsTouched / r.leadsAssigned) * 100 : 0);
        if (contactRate < 50) return false;
      }
      if (leadBreakdownSearch.trim()) {
        const q = leadBreakdownSearch.toLowerCase();
        const matchName = r.empName?.toLowerCase().includes(q);
        const matchDept = r.department?.toLowerCase().includes(q);
        if (!matchName && !matchDept) return false;
      }
      return true;
    });
  }, [teamScorecardData, selectedEmployeeEmails, selectedEmployeeObjs, leadBreakdownFilter, leadBreakdownSearch]);

  const handleRefreshAll = () => {
    fetchAssignedWork();
    fetchDashboardSummaries();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('crm_trigger_delta_sync'));
    }
  };

  const phase31 = ['overview', 'scorecard', 'delegation', 'lead-data', 'pipeline'].includes(activeTab);
  const phaseScopeKey = phase31 ? JSON.stringify([tenantId, adminCompanyFilter, datePreset, startDate, endDate, selectedEmployeeEmails]) : '';
  const overviewActivitySource = employeeActivityList.length > 0 ? employeeActivityList : (metrics.employeeActivity || []);
  const overviewActivity = activeTab === 'overview' && selectedEmployeeEmails.length
    ? overviewActivitySource.filter(row => selectedEmployeeObjs.some(employee => isEmployeeMatch(row.email || row.employee, employee)))
    : overviewActivitySource;
  const phaseLoading = activeTab === 'scorecard' ? loadingSummaries || loadingAssignedWork
    : activeTab === 'delegation' ? loadingAssignedWork : loading;
  const legacyReportTheme = ['checklist', 'attendance', 'recruiter'].includes(activeTab);
  const useReportTheme = phase31 || legacyReportTheme;
  const reportLoading = legacyReportTheme && (loadingSummaries || (activeTab !== 'recruiter' && loadingAssignedWork));

  return (
    <div
      data-spc-module-theme={useReportTheme || undefined}
      data-analytics-report-theme={useReportTheme ? activeTab : undefined}
      data-analytics-phase31={phase31 ? activeTab : undefined}
      className="flex flex-col gap-3 min-w-0"
    >

      {/* ========================================================================= */}
      {/* FIXED / STICKY COMPACT TOP CONTROL BAR                                    */}
      {/* ========================================================================= */}
      <div className={`${phase31 ? 'an-phase-toolbar ' : ''}static md:sticky md:top-0 z-30 rounded-xl border border-solid border-line bg-surface px-2.5 py-1.5 shadow-xs`} title={`Viewing: ${viewingLabel} · ${dateFilterLabel}`}>
        <div className="flex flex-col md:flex-row md:flex-wrap md:items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 min-w-0 w-full md:w-auto md:flex-1">
            {/* My Work / All Team switch */}
            <div className="inline-flex items-center gap-0.5 rounded-lg border border-solid border-line bg-surface-subtle p-0.5 shrink-0 max-w-full overflow-x-auto no-scrollbar">
              <button
                type="button"
                disabled={!myTeamMember}
                onClick={() => {
                  const myEmail = myTeamMember?.email || userEmail;
                  if (myEmail) setSelectedEmployeeEmails([myEmail]);
                }}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold transition-colors ${
                  !myTeamMember
                    ? 'border border-solid border-transparent bg-transparent text-muted opacity-60 cursor-wait'
                    : isMyWorkSelected
                      ? 'border border-solid border-accent/40 bg-blue-500/12 text-accent cursor-pointer'
                      : 'border border-solid border-transparent bg-transparent text-ink hover:bg-surface/60 cursor-pointer'
                }`}
              >
                <User size={12} /> My Work
              </button>
              <button
                type="button"
                onClick={() => setSelectedEmployeeEmails([])}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold cursor-pointer transition-colors ${
                  selectedEmployeeEmails.length === 0
                    ? 'border border-solid border-accent/40 bg-blue-500/12 text-accent'
                    : 'border border-solid border-transparent bg-transparent text-ink hover:bg-surface/60'
                }`}
              >
                <Users size={12} /> All Team
              </button>
            </div>

            {/* Searchable Employee Selector (Supports Single & Multi-Employee Selection) */}
            <div className="w-full sm:w-auto sm:min-w-[200px] sm:max-w-[280px]">
              <SearchableEmployeeSelect
                employees={formattedEmployees}
                isMulti={true}
                selectedEmails={selectedEmployeeEmails}
                onMultiSelect={(selectedObjs, selectedEmailList) => {
                  setSelectedEmployeeEmails(selectedEmailList || []);
                }}
                placeholder="All Team Members"
              />
            </div>

            <div className="w-full sm:w-auto min-w-0 max-w-full">
              <DateRangePicker
                preset={datePreset}
                startDate={startDate}
                endDate={endDate}
                allowAllTime={true}
                title="Select Performance Period"
                onChange={({ preset, startDate, endDate }) => {
                  setDatePreset(preset); setStartDate(startDate); setEndDate(endDate);
                }}
              />
            </div>
          </div>

          <div className="flex items-center justify-between md:justify-end gap-1.5 w-full md:w-auto shrink-0">
            {/* Local DB / Delta Sync Status Badge */}
            {isSyncing ? (
              <span
                title="Delta Sync in progress: Checking and merging recent changes..."
                className="inline-flex items-center gap-1 rounded-lg border border-solid border-blue-500/25 bg-blue-500/10 px-2 py-1 text-[11px] font-semibold text-accent whitespace-nowrap"
              >
                <RefreshCw size={11} className="animate-spin" />
                <span>Syncing…</span>
              </span>
            ) : (
              <span
                title="Analytics is fully synced with Local DB (IndexedDB) for instant 0ms analytics with zero network lag"
                className="inline-flex items-center gap-1 rounded-lg border border-solid border-emerald-500/25 bg-emerald-500/10 px-2 py-1 text-[11px] font-semibold text-emerald-600 whitespace-nowrap"
              >
                <Database size={11} />
                <span>Local DB</span>
              </span>
            )}

            <button
              type="button"
              onClick={handleRefreshAll}
              aria-label="Refresh analytics metrics"
              title={isSyncing ? "Syncing delta with database..." : "Refresh all metrics and sync delta"}
              className="inline-flex items-center justify-center rounded-lg border border-solid border-line bg-surface p-1.5 text-ink cursor-pointer hover:border-accent hover:text-accent transition-colors"
            >
              <RefreshCw size={14} className={(loadingAssignedWork || loadingSummaries || isSyncing) ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 📊 TAB 1: EXECUTIVE OVERVIEW (360° ALL-MODULE REPORT)                     */}
      {/* ========================================================================= */}
      {activeTab === 'overview' && (() => {
        const ringR = 31;
        const ringC = 2 * Math.PI * ringR;
        const ringOffset = ringC * (1 - Math.max(0, Math.min(100, workHealthScore)) / 100);
        const healthColor = workHealthScore >= 75 ? '#10b981' : workHealthScore >= 45 ? '#f59e0b' : '#ef4444';
        const healthLabel = workHealthScore >= 80 ? 'Outstanding' : workHealthScore >= 50 ? 'On Track' : 'Needs Attention';
        const topRep = filteredScorecard[0] || teamScorecardData[0];
        const runnerUp = filteredScorecard[1] || teamScorecardData[1];
        const totalStaff = Math.max(1, attendanceStats.total);
        const attPunchedPct = (attendanceStats.punched / totalStaff) * 100;
        const attCrmPct = (attendanceStats.crmActiveOnly / totalStaff) * 100;
        const attLeavePct = ((attendanceStats.onLeaveCount || 0) / totalStaff) * 100;
        const attAbsentPct = Math.max(0, 100 - attPunchedPct - attCrmPct - attLeavePct);
        const complianceAlerts = (moduleSums.complianceAssets.expired || 0) + (moduleSums.complianceAssets.expiringSoon || 0);
        const maxUpdates = overviewActivity.reduce((m, a) => Math.max(m, a.actions || 0), 1);
        const hasAnyAlert = kpis.overdueFollowups > 0 || kpis.todayFollowups > 0 || delegation.overdue > 0 || effectiveChecklistSummary.pending > 0 || moduleSums.complaints.breached > 0 || complianceAlerts > 0;
        const taskDonePct = delegation.total > 0 ? Math.round((delegation.completed / delegation.total) * 100) : 0;

        return (
          <div className="an-phase-body">
            {/* BAND 1: EXECUTIVE HERO (Work Health Ring + 4 Core KPI Cards) */}
            <div className="an-exec-hero lux-stagger">
              {/* Work Health Circular Gauge */}
              <div className="an-exec-health-card">
                <div className="an-exec-ring-wrap" aria-label={`Work health ${workHealthScore}%`}>
                  <svg className="an-exec-ring-svg" viewBox="0 0 78 78">
                    <circle className="an-exec-ring-track" cx="39" cy="39" r={ringR} />
                    <circle
                      className="an-exec-ring-fill"
                      cx="39"
                      cy="39"
                      r={ringR}
                      stroke={healthColor}
                      strokeDasharray={ringC}
                      strokeDashoffset={ringOffset}
                    />
                  </svg>
                  <span className="an-exec-ring-label">{workHealthScore}%</span>
                </div>
                <div className="flex flex-col gap-1.5 min-w-0 flex-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--an-report-muted)]">Work Health</span>
                  <span className="inline-flex items-center gap-1 text-xs font-extrabold" style={{ color: phaseInk(healthColor) }}>
                    {workHealthScore >= 80 ? <Award size={13} /> : workHealthScore >= 50 ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />}
                    {healthLabel}
                  </span>
                  <div className="flex flex-wrap gap-1.5 text-[10px] font-semibold text-[var(--an-report-muted)]">
                    <span className="px-1.5 py-0.5 rounded bg-[var(--spc-view-raised)] border border-[var(--spc-view-border)]">Leads {leadActionScore}%</span>
                    <span className="px-1.5 py-0.5 rounded bg-[var(--spc-view-raised)] border border-[var(--spc-view-border)]">Check {effectiveChecklistSummary.complianceRate}%</span>
                    <span className="px-1.5 py-0.5 rounded bg-[var(--spc-view-raised)] border border-[var(--spc-view-border)]">Tasks {delegation.total > 0 ? `${taskDonePct}%` : '—'}</span>
                  </div>
                </div>
              </div>

              {/* KPI 1: Leads Active */}
              <div className="an-exec-kpi-card an-card-hover border-l-4 border-l-blue-500">
                <div className="flex justify-between items-center gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--an-report-muted)] truncate">
                    {isAllTime ? 'Total Leads' : `Leads (${dateFilterLabel})`}
                  </span>
                  <span className="an-exec-kpi-icon" style={{ background: 'var(--an-report-info-bg)', color: 'var(--an-report-info)' }}>
                    <Target size={14} />
                  </span>
                </div>
                <div className="text-2xl md:text-3xl font-extrabold tabular-nums text-[var(--spc-view-text)] leading-none">
                  {kpis.total.toLocaleString('en-IN')}
                </div>
                <div className="text-[11px] flex gap-2 flex-wrap items-center text-[var(--an-report-muted)]">
                  <span className="font-bold text-[var(--an-report-info)]">{kpis.newLeads} New</span>
                  <span className="font-bold text-[var(--an-report-success)]">{kpis.won} Won</span>
                  {!isAllTime && <span>({leads.length.toLocaleString('en-IN')} CRM)</span>}
                </div>
                <button type="button" onClick={() => onNavigateTab?.('leads')} className="flex items-center justify-between bg-transparent border-0 border-t border-[var(--spc-view-border)] text-[var(--an-report-info)] text-xs font-semibold cursor-pointer pt-2 mt-auto hover:underline">
                  <span>Open Leads</span> <ArrowRight size={12} />
                </button>
              </div>

              {/* KPI 2: Follow-ups (Stage-matched + CRM-wide Overdue & Today) */}
              <div className={`an-exec-kpi-card an-card-hover border-l-4 ${kpis.overdueFollowups > 0 ? 'border-l-red-500' : 'border-l-amber-500'}`}>
                <div className="flex justify-between items-center gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--an-report-muted)] truncate">Follow-ups</span>
                  <span className="an-exec-kpi-icon" style={{ background: kpis.overdueFollowups > 0 ? 'var(--an-report-danger-bg)' : 'var(--an-report-warning-bg)', color: kpis.overdueFollowups > 0 ? 'var(--an-report-danger)' : 'var(--an-report-warning)' }}>
                    <CalendarClock size={14} />
                  </span>
                </div>
                <div className="text-2xl md:text-3xl font-extrabold tabular-nums text-[var(--spc-view-text)] leading-none">
                  {kpis.followUps.toLocaleString('en-IN')}
                </div>
                <div className="text-[11px] flex gap-2 flex-wrap items-center">
                  <span className={`font-bold ${kpis.overdueFollowups > 0 ? 'text-[var(--an-report-danger)]' : 'text-[var(--an-report-muted)]'}`}>
                    {kpis.overdueFollowups.toLocaleString('en-IN')} Overdue
                  </span>
                  <span className="font-semibold text-[var(--an-report-warning)]">{kpis.todayFollowups.toLocaleString('en-IN')} Today</span>
                </div>
                <button type="button" onClick={() => onNavigateTab?.('leads', null, '04 - Follow Up Stage')} className="flex items-center justify-between bg-transparent border-0 border-t border-[var(--spc-view-border)] text-[var(--an-report-warning)] text-xs font-semibold cursor-pointer pt-2 mt-auto hover:underline">
                  <span>Follow-up Queue</span> <ArrowRight size={12} />
                </button>
              </div>

              {/* KPI 3: Pipeline & WhatsApp (consolidated, zero duplication) */}
              <div className="an-exec-kpi-card an-card-hover border-l-4 border-l-emerald-500">
                <div className="flex justify-between items-center gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--an-report-muted)] truncate">Pipeline &amp; WA</span>
                  <span className="an-exec-kpi-icon" style={{ background: 'var(--an-report-success-bg)', color: 'var(--an-report-success)' }}>
                    <MessageSquare size={14} />
                  </span>
                </div>
                <div className="text-2xl md:text-3xl font-extrabold tabular-nums text-[var(--spc-view-text)] leading-none">
                  {kpis.inPipeline.toLocaleString('en-IN')}
                </div>
                <div className="text-[11px] flex gap-2 flex-wrap items-center">
                  <span className="font-semibold text-[var(--an-report-success)]">{kpis.won} Won</span>
                  <span className="font-bold text-[var(--an-report-info)]">WA: {loading ? '…' : metrics.whatsappStats.period.toLocaleString('en-IN')}</span>
                </div>
                <button type="button" onClick={() => setActiveTab('lead-data')} className="flex items-center justify-between bg-transparent border-0 border-t border-[var(--spc-view-border)] text-[var(--an-report-success)] text-xs font-semibold cursor-pointer pt-2 mt-auto hover:underline">
                  <span>Lead Data View</span> <ArrowRight size={12} />
                </button>
              </div>

              {/* KPI 4: Delegated Tasks (active/overdue always visible) */}
              <div className={`an-exec-kpi-card an-card-hover border-l-4 ${delegation.overdue > 0 ? 'border-l-red-500' : 'border-l-purple-500'}`}>
                <div className="flex justify-between items-center gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--an-report-muted)] truncate">Delegated Tasks</span>
                  <span className="an-exec-kpi-icon" style={{ background: 'var(--an-report-violet-bg)', color: 'var(--an-report-violet)' }}>
                    {loadingAssignedWork ? <Loader2 size={14} className="animate-spin" /> : <CheckSquare size={14} />}
                  </span>
                </div>
                <div className="text-2xl md:text-3xl font-extrabold tabular-nums text-[var(--spc-view-text)] leading-none">
                  {loadingAssignedWork ? '—' : (delegation.active !== undefined ? delegation.active : delegation.pending + delegation.inProgress)}
                </div>
                <div className="text-[11px] flex gap-2 flex-wrap items-center">
                  <span className={delegation.overdue > 0 ? 'text-[var(--an-report-danger)] font-bold' : 'text-[var(--an-report-muted)] font-medium'}>
                    {delegation.overdue > 0 ? `${delegation.overdue} Overdue` : `${delegation.pending + delegation.inProgress} Open`}
                  </span>
                  <span className="font-semibold text-[var(--an-report-success)]">{delegation.completed} Done</span>
                </div>
                <button type="button" onClick={() => setActiveTab('delegation')} className="flex items-center justify-between bg-transparent border-0 border-t border-[var(--spc-view-border)] text-[var(--an-report-violet)] text-xs font-semibold cursor-pointer pt-2 mt-auto hover:underline">
                  <span>Task Manager</span> <ArrowRight size={12} />
                </button>
              </div>
            </div>

            {/* BAND 2: UNIFIED ACTION REQUIRED STRIP */}
            {hasAnyAlert && (
              <div className="flex flex-wrap gap-2 items-center px-3.5 py-2.5 bg-[var(--spc-view-surface)] rounded-xl border border-[var(--spc-view-border)] shadow-xs">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[var(--an-report-muted)] uppercase tracking-wider shrink-0 mr-1">
                  <Zap size={13} className="text-[var(--an-report-warning)]" /> Action Required
                </span>
                {kpis.overdueFollowups > 0 && (
                  <button type="button" onClick={() => onNavigateTab?.('leads')} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-[var(--an-report-danger-bg)] text-[var(--an-report-danger)] border border-[var(--an-report-danger-line)] cursor-pointer hover:brightness-95">
                    <AlertTriangle size={12} /> {kpis.overdueFollowups.toLocaleString('en-IN')} Overdue Follow-ups <ArrowRight size={11} />
                  </button>
                )}
                {kpis.todayFollowups > 0 && (
                  <button type="button" onClick={() => onNavigateTab?.('leads')} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-[var(--an-report-warning-bg)] text-[var(--an-report-warning)] border border-amber-500/30 cursor-pointer hover:brightness-95">
                    <CalendarClock size={12} /> {kpis.todayFollowups.toLocaleString('en-IN')} Due Today <ArrowRight size={11} />
                  </button>
                )}
                {delegation.overdue > 0 && (
                  <button type="button" onClick={() => setActiveTab('delegation')} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-[var(--an-report-danger-bg)] text-[var(--an-report-danger)] border border-[var(--an-report-danger-line)] cursor-pointer hover:brightness-95">
                    <AlertTriangle size={12} /> {delegation.overdue} Tasks Overdue <ArrowRight size={11} />
                  </button>
                )}
                {effectiveChecklistSummary.pending > 0 && (
                  <button type="button" onClick={() => setActiveTab('checklist')} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-[var(--an-report-info-bg)] text-[var(--an-report-info)] border border-[var(--an-report-info-line)] cursor-pointer hover:brightness-95">
                    <CheckSquare size={12} /> {effectiveChecklistSummary.pending.toLocaleString('en-IN')} Checklists Pending <ArrowRight size={11} />
                  </button>
                )}
                {moduleSums.complaints.breached > 0 && (
                  <button type="button" onClick={() => onSubTabChange?.('complaint-dashboard')} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-[var(--an-report-danger-bg)] text-[var(--an-report-danger)] border border-[var(--an-report-danger-line)] cursor-pointer hover:brightness-95">
                    <ShieldAlert size={12} /> {moduleSums.complaints.breached} SLA Breached <ArrowRight size={11} />
                  </button>
                )}
                {complianceAlerts > 0 && (
                  <button type="button" onClick={() => onNavigateTab?.('compliance_assets')} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-[var(--an-report-warning-bg)] text-[var(--an-report-warning)] border border-amber-500/30 cursor-pointer hover:brightness-95">
                    <ShieldCheck size={12} /> {complianceAlerts} Compliance Due <ArrowRight size={11} />
                  </button>
                )}
              </div>
            )}

            {/* BAND 3: SALES & CHANNEL OPERATIONS (4 MODULE CARDS) */}
            <div className="an-exec-section-head">
              <h3><Layers size={13} /> Sales &amp; Channel Operations</h3>
              <span>{dateFilterLabel} · Click card to open report</span>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 md:gap-3.5 lux-stagger">
              <button type="button" onClick={() => onSubTabChange?.('party-master-dashboard')} className="an-exec-module-card" style={{ '--mod-accent': '#2563eb' }}>
                <div className="flex justify-between items-center w-full">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--an-report-muted)] flex items-center gap-1.5">
                    <Building2 size={14} className="text-[var(--an-report-info)]" /> Party Master
                  </span>
                  <ArrowRight size={13} className="text-[var(--an-report-info)]" />
                </div>
                <div className="text-xl md:text-2xl font-extrabold tabular-nums text-[var(--spc-view-text)] leading-none">
                  {moduleSums.partyMaster.total.toLocaleString('en-IN')}
                </div>
                <div className="text-[11px] flex flex-wrap gap-2 text-[var(--an-report-muted)]">
                  <span className="text-[var(--an-report-success)] font-semibold">{moduleSums.partyMaster.active} Active</span>
                  <span className="text-[var(--an-report-warning)] font-semibold">{moduleSums.partyMaster.onboarding} Onboarding</span>
                  <span>+{moduleSums.partyMaster.newInPeriod} New</span>
                </div>
              </button>

              <button type="button" onClick={() => onSubTabChange?.('order-desk-calling')} className="an-exec-module-card" style={{ '--mod-accent': '#0891b2' }}>
                <div className="flex justify-between items-center w-full">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--an-report-muted)] flex items-center gap-1.5">
                    <PhoneCall size={14} className="text-[var(--an-report-info)]" /> Order Desk Calling
                  </span>
                  <ArrowRight size={13} className="text-[var(--an-report-info)]" />
                </div>
                <div className="text-xl md:text-2xl font-extrabold tabular-nums text-[var(--spc-view-text)] leading-none">
                  {moduleSums.orderDesk.callsLogged.toLocaleString('en-IN')} <span className="text-xs font-semibold text-[var(--an-report-muted)]">calls</span>
                </div>
                <div className="text-[11px] flex flex-wrap gap-2 text-[var(--an-report-muted)]">
                  <span className="text-[var(--an-report-success)] font-semibold">{moduleSums.orderDesk.ordersPlaced} Orders</span>
                  <span className="text-[var(--an-report-info)] font-semibold">{moduleSums.orderDesk.conversionRate}% Conv.</span>
                  <span className={moduleSums.orderDesk.dueSchedule > 0 ? 'text-[var(--an-report-warning)] font-semibold' : ''}>{moduleSums.orderDesk.dueSchedule} Due</span>
                </div>
              </button>

              <button type="button" onClick={() => onSubTabChange?.('order-pipeline')} className="an-exec-module-card" style={{ '--mod-accent': '#059669' }}>
                <div className="flex justify-between items-center w-full">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--an-report-muted)] flex items-center gap-1.5">
                    <Package size={14} className="text-[var(--an-report-success)]" /> Order Pipeline
                  </span>
                  <ArrowRight size={13} className="text-[var(--an-report-success)]" />
                </div>
                <div className="text-xl md:text-2xl font-extrabold tabular-nums text-[var(--spc-view-text)] leading-none">
                  {formatCompactINR(moduleSums.orderPipeline.bookedValue)}
                </div>
                <div className="text-[11px] flex flex-wrap gap-2 text-[var(--an-report-muted)]">
                  <span className="text-[var(--an-report-info)] font-semibold">{moduleSums.orderPipeline.ordersBooked} Booked</span>
                  <span className="text-[var(--an-report-warning)] font-semibold">{moduleSums.orderPipeline.openOrders} Open</span>
                  <span className="text-[var(--an-report-success)] font-semibold">{moduleSums.orderPipeline.deliveredOrders} Delivered</span>
                </div>
              </button>

              <button type="button" onClick={() => onSubTabChange?.('complaint-dashboard')} className="an-exec-module-card" style={{ '--mod-accent': moduleSums.complaints.breached > 0 ? '#dc2626' : '#f59e0b' }}>
                <div className="flex justify-between items-center w-full">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--an-report-muted)] flex items-center gap-1.5">
                    <ShieldAlert size={14} className={moduleSums.complaints.breached > 0 ? 'text-[var(--an-report-danger)]' : 'text-[var(--an-report-warning)]'} /> Complaints
                  </span>
                  <ArrowRight size={13} className="text-[var(--an-report-warning)]" />
                </div>
                <div className="text-xl md:text-2xl font-extrabold tabular-nums text-[var(--spc-view-text)] leading-none">
                  {moduleSums.complaints.open.toLocaleString('en-IN')} <span className="text-xs font-semibold text-[var(--an-report-muted)]">open</span>
                </div>
                <div className="text-[11px] flex flex-wrap gap-2 text-[var(--an-report-muted)]">
                  <span className="text-[var(--an-report-success)] font-semibold">{moduleSums.complaints.closed} Closed</span>
                  <span className={moduleSums.complaints.breached > 0 ? 'text-[var(--an-report-danger)] font-bold' : ''}>{moduleSums.complaints.breached} Breached</span>
                  <span>{moduleSums.complaints.newInPeriod} New</span>
                </div>
              </button>
            </div>

            {/* BAND 4: HR, TEAM & PRODUCTIVITY (4 PROGRESS CARDS) */}
            <div className="an-exec-section-head">
              <h3><Users size={13} /> HR, Team &amp; Productivity</h3>
              <span>Live staff operations &amp; hiring pipeline</span>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 md:gap-3.5 lux-stagger">
              {/* Attendance Ops */}
              <button type="button" onClick={() => setActiveTab('attendance')} className="an-exec-module-card" style={{ '--mod-accent': '#2563eb' }}>
                <div className="flex justify-between items-center w-full">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--an-report-muted)] flex items-center gap-1.5">
                    <UserCheck size={14} className="text-[var(--an-report-info)]" /> Attendance Ops
                  </span>
                  <span className="text-[11px] font-semibold text-[var(--an-report-info)]">View →</span>
                </div>
                <div className="text-lg md:text-xl font-extrabold tabular-nums text-[var(--spc-view-text)] leading-none">
                  {attendanceStats.effectivePresent} / {attendanceStats.total} <span className="text-xs font-semibold text-[var(--an-report-muted)]">active</span>
                </div>
                <div className="an-exec-seg-bar" aria-hidden="true">
                  <span style={{ width: `${attPunchedPct}%`, backgroundColor: '#10b981' }} />
                  <span style={{ width: `${attCrmPct}%`, backgroundColor: '#3b82f6' }} />
                  <span style={{ width: `${attLeavePct}%`, backgroundColor: '#8b5cf6' }} />
                  <span style={{ width: `${attAbsentPct}%`, backgroundColor: '#ef4444', opacity: 0.45 }} />
                </div>
                <div className="text-[11px] flex gap-2 flex-wrap items-center">
                  <span className="text-[var(--an-report-success)] font-semibold">{attendanceStats.punched} Punched</span>
                  <span className="text-[var(--an-report-info)] font-semibold">{attendanceStats.crmActiveOnly} CRM</span>
                  {(attendanceStats.onLeaveCount || 0) > 0 && <span className="text-[var(--an-report-violet)] font-semibold">{attendanceStats.onLeaveCount} Off</span>}
                  <span className="text-[var(--an-report-danger)] font-semibold">{attendanceStats.absent} Absent</span>
                </div>
              </button>

              {/* Daily Checklists */}
              <button type="button" onClick={() => setActiveTab('checklist')} className="an-exec-module-card" style={{ '--mod-accent': '#059669' }}>
                <div className="flex justify-between items-center w-full">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--an-report-muted)] flex items-center gap-1.5">
                    <ClipboardList size={14} className="text-[var(--an-report-success)]" /> Daily Checklists
                  </span>
                  <span className="text-[11px] font-semibold text-[var(--an-report-success)]">View →</span>
                </div>
                <div className="text-lg md:text-xl font-extrabold tabular-nums text-[var(--spc-view-text)] leading-none">
                  {effectiveChecklistSummary.complianceRate}% <span className="text-xs font-semibold text-[var(--an-report-muted)]">compliance</span>
                </div>
                <div className="an-exec-seg-bar" aria-hidden="true">
                  <span style={{ width: `${effectiveChecklistSummary.complianceRate}%`, backgroundColor: effectiveChecklistSummary.complianceRate >= 75 ? '#10b981' : effectiveChecklistSummary.complianceRate >= 40 ? '#f59e0b' : '#ef4444' }} />
                </div>
                <div className="text-[11px] flex gap-2 flex-wrap items-center">
                  <span className="text-[var(--an-report-success)] font-semibold">{effectiveChecklistSummary.completed.toLocaleString('en-IN')} Done</span>
                  <span className="text-[var(--an-report-warning)] font-semibold">{effectiveChecklistSummary.pending.toLocaleString('en-IN')} Pending</span>
                  {effectiveChecklistSummary.late > 0 && (
                    <span className="text-[var(--an-report-danger)] font-semibold">{effectiveChecklistSummary.late} Late</span>
                  )}
                </div>
              </button>

              {/* Top Reps Spotlight */}
              <button type="button" onClick={() => setActiveTab('scorecard')} className="an-exec-module-card" style={{ '--mod-accent': '#d97706' }}>
                <div className="flex justify-between items-center w-full">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--an-report-muted)] flex items-center gap-1.5">
                    <Award size={14} className="text-[var(--an-report-warning)]" /> Top Reps
                  </span>
                  <span className="text-[11px] font-semibold text-[var(--an-report-warning)]">Scorecard →</span>
                </div>
                <div className="text-base md:text-lg font-extrabold text-[var(--spc-view-text)] truncate w-full">
                  #1 {topRep?.empName || 'Team'}
                </div>
                <div className="text-[11px] text-[var(--an-report-muted)] w-full truncate">
                  Score <strong className="text-[var(--an-report-success)] tabular-nums">{topRep?.totalScore || 0}%</strong> · {topRep?.updatesCount || 0} updates ({dateFilterLabel})
                </div>
                {runnerUp && (
                  <div className="text-[10px] text-[var(--an-report-muted)] w-full truncate">
                    #2 {runnerUp.empName} · {runnerUp.totalScore}%
                  </div>
                )}
              </button>

              {/* Recruiter Hub (Live active pipeline, never zeroed out on Today!) */}
              <button type="button" onClick={() => setActiveTab('recruiter')} className="an-exec-module-card" style={{ '--mod-accent': '#7c3aed' }}>
                <div className="flex justify-between items-center w-full">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--an-report-muted)] flex items-center gap-1.5">
                    <Briefcase size={14} className="text-[var(--an-report-violet)]" /> Recruiter Hub
                  </span>
                  <span className="text-[11px] font-semibold text-[var(--an-report-violet)]">Talent →</span>
                </div>
                <div className="text-lg md:text-xl font-extrabold tabular-nums text-[var(--spc-view-text)] leading-none">
                  {scopedRecruitment.openPositions} <span className="text-xs font-semibold text-[var(--an-report-muted)]">open roles</span>
                </div>
                <div className="text-[11px] flex gap-2 flex-wrap items-center">
                  <span className="text-[var(--an-report-violet)] font-semibold">{scopedRecruitment.activePipeline} Active</span>
                  <span className="text-[var(--an-report-info)] font-semibold">{scopedRecruitment.activeInInterview} Interview</span>
                  <span className="text-[var(--an-report-success)] font-semibold">{scopedRecruitment.activeHired} Hired</span>
                </div>
                <div className="text-[10px] text-[var(--an-report-muted)]">
                  +{scopedRecruitment.newInPeriod} applied ({dateFilterLabel})
                </div>
              </button>
            </div>

            {/* BAND 5: CALLING, FIELD, PLANNER & ENTERPRISE MODULES (5 COMPACT CARDS) */}
            <div className="an-exec-section-head">
              <h3><Building2 size={13} /> Calling, Field &amp; Enterprise Modules</h3>
              <span>Live cross-module overview</span>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-2.5 lux-stagger">
              <button type="button" onClick={() => onSubTabChange?.('call-center-analytics')} className="an-exec-module-card" style={{ '--mod-accent': '#0284c7' }}>
                <div className="flex justify-between items-center w-full">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--an-report-muted)] flex items-center gap-1">
                    <Headphones size={13} className="text-[var(--an-report-info)]" /> Call Center
                  </span>
                  <ArrowRight size={12} className="text-[var(--an-report-muted)]" />
                </div>
                <div className="text-xl font-extrabold tabular-nums text-[var(--spc-view-text)] leading-none">
                  {moduleSums.callCenter.totalCalls.toLocaleString('en-IN')}
                </div>
                <div className="text-[10px] flex flex-wrap gap-1.5 text-[var(--an-report-muted)]">
                  <span className="text-[var(--an-report-success)] font-semibold">{moduleSums.callCenter.answered} Ans</span>
                  <span className="text-[var(--an-report-danger)] font-semibold">{moduleSums.callCenter.missed} Miss</span>
                  <span>{moduleSums.callCenter.talkMinutes}m</span>
                </div>
              </button>

              <button type="button" onClick={() => onSubTabChange?.('field-force-analytics')} className="an-exec-module-card" style={{ '--mod-accent': '#0d9488' }}>
                <div className="flex justify-between items-center w-full">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--an-report-muted)] flex items-center gap-1">
                    <Navigation size={13} className="text-[var(--an-report-success)]" /> Field Force
                  </span>
                  <ArrowRight size={12} className="text-[var(--an-report-muted)]" />
                </div>
                <div className="text-xl font-extrabold tabular-nums text-[var(--spc-view-text)] leading-none">
                  {moduleSums.fieldForce.active.toLocaleString('en-IN')} <span className="text-[11px] font-semibold text-[var(--an-report-muted)]">active</span>
                </div>
                <div className="text-[10px] flex flex-wrap gap-1.5 text-[var(--an-report-muted)]">
                  <span className="text-[var(--an-report-success)] font-semibold">{moduleSums.fieldForce.completed} Done</span>
                  <span className={moduleSums.fieldForce.overdue > 0 ? 'text-[var(--an-report-danger)] font-bold' : ''}>{moduleSums.fieldForce.overdue} Overdue</span>
                </div>
              </button>

              <button type="button" onClick={() => onSubTabChange?.('task-planner-analytics')} className="an-exec-module-card" style={{ '--mod-accent': '#7c3aed' }}>
                <div className="flex justify-between items-center w-full">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--an-report-muted)] flex items-center gap-1">
                    <CalendarCheck size={13} className="text-[var(--an-report-violet)]" /> Task Planner
                  </span>
                  <ArrowRight size={12} className="text-[var(--an-report-muted)]" />
                </div>
                <div className="text-xl font-extrabold tabular-nums text-[var(--spc-view-text)] leading-none">
                  {moduleSums.taskPlanner.open.toLocaleString('en-IN')} <span className="text-[11px] font-semibold text-[var(--an-report-muted)]">open</span>
                </div>
                <div className="text-[10px] flex flex-wrap gap-1.5 text-[var(--an-report-muted)]">
                  <span className="text-[var(--an-report-success)] font-semibold">{moduleSums.taskPlanner.completed} Done</span>
                  <span>{moduleSums.taskPlanner.carriedForward} Carried</span>
                </div>
              </button>

              <button type="button" onClick={() => onSubTabChange?.('finance-gst-analytics')} className="an-exec-module-card" style={{ '--mod-accent': '#16a34a' }}>
                <div className="flex justify-between items-center w-full">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--an-report-muted)] flex items-center gap-1">
                    <IndianRupee size={13} className="text-[var(--an-report-success)]" /> Finance &amp; GST
                  </span>
                  <ArrowRight size={12} className="text-[var(--an-report-muted)]" />
                </div>
                <div className="text-xl font-extrabold tabular-nums text-[var(--spc-view-text)] leading-none">
                  {formatCompactINR(moduleSums.financeGst.salesValue)}
                </div>
                <div className="text-[10px] flex flex-wrap gap-1.5 text-[var(--an-report-muted)]">
                  <span>{moduleSums.financeGst.docsInPeriod} Docs</span>
                  <span className={moduleSums.financeGst.pendingCount > 0 ? 'text-[var(--an-report-warning)] font-semibold' : ''}>{moduleSums.financeGst.pendingCount} Pending</span>
                </div>
              </button>

              <button type="button" onClick={() => onSubTabChange?.('compliance-assets-analytics')} className="an-exec-module-card max-md:col-span-2" style={{ '--mod-accent': complianceAlerts > 0 ? '#d97706' : '#6366f1' }}>
                <div className="flex justify-between items-center w-full">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--an-report-muted)] flex items-center gap-1">
                    <ShieldCheck size={13} className={complianceAlerts > 0 ? 'text-[var(--an-report-warning)]' : 'text-[var(--an-report-info)]'} /> Compliance &amp; Assets
                  </span>
                  <ArrowRight size={12} className="text-[var(--an-report-muted)]" />
                </div>
                <div className="text-xl font-extrabold tabular-nums text-[var(--spc-view-text)] leading-none">
                  {moduleSums.complianceAssets.activeCompliances.toLocaleString('en-IN')} <span className="text-[11px] font-semibold text-[var(--an-report-muted)]">items</span>
                </div>
                <div className="text-[10px] flex flex-wrap gap-1.5 text-[var(--an-report-muted)]">
                  <span className={complianceAlerts > 0 ? 'text-[var(--an-report-danger)] font-bold' : ''}>{complianceAlerts} Due/Exp</span>
                  <span>{moduleSums.complianceAssets.totalAssets} Assets</span>
                </div>
              </button>
            </div>

            {/* Quick-Jump Row for Additional Module Analytics Sub-Pages (20/20 Complete Coverage) */}
            <div className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-xl border border-[var(--spc-view-border)] bg-[var(--spc-view-surface)]">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--an-report-muted)] mr-1">More Reports</span>
              {[
                { id: 'ai-voice-analytics', label: 'AI Voice Call Center' },
                { id: 'sales-targets-analytics', label: 'Sales Targets & Locations' },
                { id: 'payroll-analytics', label: 'Payroll & Salary' },
                { id: 'messaging-analytics', label: 'WhatsApp & Email Campaigns' },
              ].map(item => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSubTabChange?.(item.id)}
                  className="an-exec-stage-chip"
                >
                  <span>{item.label}</span>
                  <ArrowRight size={11} className="text-[var(--an-report-accent)]" />
                </button>
              ))}
            </div>

            {/* BAND 6: VISUAL REPORT (2:1 Interactive Stage Funnel + Employee Activity Leaderboard) */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch">
              {/* Left 2 Columns: Color-coded Interactive Leads by Stage Funnel */}
              <div className="lg:col-span-2 card an-card-hover p-4 md:p-5 rounded-xl shadow-xs bg-[var(--spc-view-surface)] border border-[var(--spc-view-border)] flex flex-col gap-3">
                <div className="flex justify-between items-center flex-wrap gap-2">
                  <div>
                    <h3 className="m-0 text-sm font-bold text-[var(--spc-view-text)] flex items-center gap-1.5">
                      <TrendingUp size={15} className="text-[var(--an-report-accent)]" /> Leads by Stage Funnel
                    </h3>
                    <span className="text-[11px] text-[var(--an-report-muted)]">Click any bar or stage pill to open those leads</span>
                  </div>
                  <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-[var(--spc-view-raised)] border border-[var(--spc-view-border)] text-[var(--spc-view-text)] tabular-nums">
                    {kpis.total.toLocaleString('en-IN')} in scope
                  </span>
                </div>

                {stageData.length === 0 ? (
                  <div className="an-report-empty text-xs">No leads match the selected period.</div>
                ) : (
                  <>
                    <AnalyticsStageChart
                      data={stageData}
                      height={250}
                      colored
                      onBarClick={(bar) => {
                        if (bar?.fullStage) onNavigateTab?.('leads', null, bar.fullStage);
                      }}
                    />
                    <div className="flex flex-wrap gap-1.5 pt-2 border-t border-[var(--spc-view-border)]">
                      {stageData.map((st, idx) => {
                        const pct = kpis.total > 0 ? Math.round((st.count / kpis.total) * 100) : 0;
                        const dotColor = STAGE_COLORS[st.name] || COLORS[idx % COLORS.length];
                        return (
                          <button
                            key={st.fullStage || st.name}
                            type="button"
                            onClick={() => onNavigateTab?.('leads', null, st.fullStage)}
                            className="an-exec-stage-chip"
                          >
                            <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: dotColor }} />
                            <span>{st.name.replace(/\s+Stage$/i, '')}</span>
                            <strong className="tabular-nums">{st.count.toLocaleString('en-IN')}</strong>
                            <span className="text-[var(--an-report-muted)] tabular-nums">({pct}%)</span>
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>

              {/* Right 1 Column: Live Employee Activity Leaderboard */}
              <div className="card an-card-hover p-0 overflow-hidden min-w-0 rounded-xl shadow-xs bg-[var(--spc-view-surface)] border border-[var(--spc-view-border)] flex flex-col">
                <div className="px-4 py-3 flex justify-between items-center border-b border-[var(--spc-view-border)] bg-[var(--spc-view-raised)]">
                  <h3 className="m-0 text-sm font-bold flex items-center gap-1.5 text-[var(--spc-view-text)] whitespace-nowrap">
                    <Activity size={15} className="text-[var(--an-report-accent)]" /> Employee Activity
                  </h3>
                  <span className="text-[11px] font-semibold text-[var(--an-report-muted)] whitespace-nowrap">{overviewActivity.length} active · {dateFilterLabel}</span>
                </div>
                {loading ? (
                  <div className="p-8 text-center text-[var(--an-report-muted)]">
                    <Loader2 size={22} className="animate-spin inline-block" />
                  </div>
                ) : overviewActivity.length === 0 ? (
                  <div className="an-report-empty text-xs">No activity recorded for {dateFilterLabel.toLowerCase()}.</div>
                ) : (
                  <div className="overflow-y-auto max-h-[340px]">
                    {overviewActivity.slice(0, 15).map((act, i) => {
                      const pct = Math.max(4, Math.round(((act.actions || 0) / maxUpdates) * 100));
                      const barColor = i === 0 ? '#f59e0b' : i === 1 ? '#3b82f6' : i === 2 ? '#10b981' : 'var(--an-report-accent)';
                      const isSel = act.email && selectedEmployeeEmails.some(e => e.toLowerCase() === act.email.toLowerCase());
                      return (
                        <button
                          key={act.employee}
                          type="button"
                          onClick={() => {
                            if (!act.email) return;
                            const target = act.email.toLowerCase();
                            if (selectedEmployeeEmails.length === 1 && selectedEmployeeEmails[0].toLowerCase() === target) {
                              setSelectedEmployeeEmails([]);
                            } else {
                              setSelectedEmployeeEmails([act.email]);
                            }
                          }}
                          className="an-exec-leader-row"
                          style={isSel ? { backgroundColor: 'var(--an-report-info-bg)' } : undefined}
                        >
                          <div className="flex items-center justify-between gap-2 w-full">
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className="w-5 h-5 rounded-full shrink-0 flex items-center justify-center text-[10px] font-extrabold"
                                style={phaseAvatar(i < 3 ? barColor : '#64748b')}
                              >
                                {i + 1}
                              </span>
                              <span className="text-xs font-semibold truncate" title={act.employee}>{act.employee}</span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0 text-xs tabular-nums">
                              <span className="text-[var(--an-report-muted)] font-medium">{act.uniqueLeads}L</span>
                              <strong style={{ color: phaseInk(barColor) }}>{act.actions}</strong>
                            </div>
                          </div>
                          <div className="an-exec-leader-bar">
                            <span style={{ width: `${pct}%`, backgroundColor: barColor }} />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* ========================================================================= */}
      {/* 🏆 TAB 2: TEAM SCORECARD & LEADERBOARD (SCORING DASHBOARD)                */}
      {/* ========================================================================= */}
      {activeTab === 'scorecard' && (
        <div className="an-phase-body">
          {/* Header Banner */}
          <div className="flex justify-between items-center flex-wrap gap-3 md:gap-4 bg-[var(--bg-surface)] p-3 md:p-4.5 rounded-xl border border-[var(--border-light)] shadow-sm">
            <div>
              <h3 className="m-0 text-[15px] md:text-lg font-bold flex items-center gap-2 text-[var(--text-primary)]">
                <Award size={22} className="text-[var(--an-report-warning)]" /> Team Performance Scorecard & Leaderboard
              </h3>
              <p className="hidden md:block mt-1 mb-0 text-xs text-[var(--text-secondary)]">
                Multi-process operational index (100 pts max) across Calling/Recruitment (30 pts), Follow-up Adherence (25 pts), Daily Checklists (20 pts), Delegation Tasks (15 pts), and Attendance (10 pts).
              </p>
            </div>

            <div className="flex items-center gap-2.5 md:gap-3 flex-wrap w-full lg:w-auto">
              {/* Role filter buttons */}
              <div className="an-phase-filters flex max-md:flex-nowrap! max-md:overflow-x-auto no-scrollbar max-md:w-full gap-1.5 bg-[var(--bg-primary)] p-1 rounded-lg border border-[var(--border-light)]" role="group" aria-label="Filter scorecard by role">
                {[
                  { key: 'ALL', label: 'All Roles', count: teamScorecardData.length },
                  { key: 'SALES', label: 'Sales & Calls', count: teamScorecardData.filter(s => s.roleCategory === 'SALES').length },
                  { key: 'RECRUITER', label: 'Recruiter & HR', count: teamScorecardData.filter(s => s.roleCategory === 'RECRUITER').length },
                  { key: 'OPERATIONS', label: 'Operations', count: teamScorecardData.filter(s => s.roleCategory === 'OPERATIONS').length }
                ].map(tab => (
                  <button
                    key={tab.key}
                    type="button"
                    aria-pressed={scorecardDeptFilter === tab.key}
                    onClick={() => setScorecardDeptFilter(tab.key)}
                    className={`px-2.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer transition-all duration-150 whitespace-nowrap shrink-0 ${
                      scorecardDeptFilter === tab.key
                        ? 'bg-blue-500/10 text-[var(--accent-color,#2563eb)] font-bold border border-[var(--accent-color,#2563eb)]/30 shadow-xs'
                        : 'bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
                    }`}
                  >
                    {tab.label} <span className="opacity-80 text-[11px] tabular-nums">({tab.count})</span>
                  </button>
                ))}
              </div>

              {/* Search Box */}
              <div className="relative w-full sm:w-56">
                <input
                  type="text"
                  aria-label="Search executive or department"
                  placeholder="Search executive or dept..."
                  value={scorecardSearch}
                  onChange={(e) => setScorecardSearch(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-[var(--border-light)] bg-[var(--bg-primary)] text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--accent-color)]"
                />
                <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-secondary)] pointer-events-none" />
              </div>
            </div>
          </div>

          {/* Score Distribution Summary Hero Strip */}
          {(() => {
            const activeReps = filteredScorecard.filter(s => s.hasActiveWork);
            const avgScore = activeReps.length > 0 ? Math.round(activeReps.reduce((a, b) => a + (b.totalScore || 0), 0) / activeReps.length) : 0;
            const stars = filteredScorecard.filter(s => s.totalScore >= 80 && s.hasActiveWork).length;
            const onTrack = filteredScorecard.filter(s => s.totalScore >= 60 && s.totalScore < 80 && s.hasActiveWork).length;
            const needsAttn = filteredScorecard.filter(s => s.totalScore < 60 && s.hasActiveWork).length;
            const ringR = 24;
            const ringC = 2 * Math.PI * ringR;
            const avgColor = avgScore >= 75 ? '#10b981' : avgScore >= 50 ? '#f59e0b' : '#ef4444';
            return (
              <div className="an-exec-hero">
                <div className="an-exec-health-card">
                  <div className="relative w-14 h-14 shrink-0 grid place-items-center">
                    <svg className="w-14 h-14 -rotate-90" viewBox="0 0 60 60">
                      <circle fill="none" stroke="var(--spc-view-border)" strokeWidth="6" cx="30" cy="30" r={ringR} />
                      <circle fill="none" stroke={avgColor} strokeWidth="6" strokeLinecap="round" cx="30" cy="30" r={ringR} strokeDasharray={ringC} strokeDashoffset={ringC * (1 - avgScore / 100)} />
                    </svg>
                    <span className="absolute inset-0 grid place-items-center text-sm font-extrabold tabular-nums text-[var(--spc-view-text)]">{avgScore}%</span>
                  </div>
                  <div className="min-w-0">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--an-report-muted)]">Team Avg Score</div>
                    <div className="text-xs font-semibold text-[var(--spc-view-text)] mt-0.5">{activeReps.length} active of {filteredScorecard.length}</div>
                  </div>
                </div>
                <div className="an-exec-kpi-card an-card-hover border-l-4 border-l-emerald-500">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--an-report-muted)]">Star Performers</span>
                  <div className="text-2xl font-extrabold tabular-nums text-[var(--an-report-success)] leading-none">{stars}</div>
                  <span className="text-[11px] text-[var(--an-report-muted)]">Score ≥ 80%</span>
                </div>
                <div className="an-exec-kpi-card an-card-hover border-l-4 border-l-blue-500">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--an-report-muted)]">On Track</span>
                  <div className="text-2xl font-extrabold tabular-nums text-[var(--an-report-info)] leading-none">{onTrack}</div>
                  <span className="text-[11px] text-[var(--an-report-muted)]">Score 60% – 79%</span>
                </div>
                <div className="an-exec-kpi-card an-card-hover border-l-4 border-l-amber-500">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--an-report-muted)]">Needs Attention</span>
                  <div className="text-2xl font-extrabold tabular-nums text-[var(--an-report-warning)] leading-none">{needsAttn}</div>
                  <span className="text-[11px] text-[var(--an-report-muted)]">Active &lt; 60%</span>
                </div>
                <div className="an-exec-kpi-card an-card-hover border-l-4 border-l-slate-400">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--an-report-muted)]">Inactive / Pending</span>
                  <div className="text-2xl font-extrabold tabular-nums text-[var(--an-report-muted)] leading-none">{Math.max(0, filteredScorecard.length - activeReps.length)}</div>
                  <span className="text-[11px] text-[var(--an-report-muted)]">No logs in period</span>
                </div>
              </div>
            );
          })()}

          {/* Top 3 Podium Highlights (Strictly Verified Active Performers) */}
          {activePodiumWinners.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 lux-stagger">
              {activePodiumWinners.map((rep, idx) => (
                <div
                  key={rep.empEmail}
                  className="card an-card-hover p-4.5 cursor-pointer rounded-xl bg-[var(--bg-surface)] shadow-sm relative overflow-hidden transition-all"
                  onClick={() => setSelectedEmployeeEmails([rep.empEmail])}
                  style={{
                    borderTop: idx === 0 ? '4px solid #f59e0b' : idx === 1 ? '4px solid #94a3b8' : '4px solid #b45309'
                  }}
                >
                  <div className="flex justify-between items-start">
                    <div className="flex items-center gap-2">
                      <div className={`w-8 h-8 rounded-full flex items-center justify-center font-extrabold text-sm shrink-0 ${
                        idx === 0 ? 'bg-[var(--an-report-warning-bg)] text-[var(--an-report-warning)] border border-amber-500/30' : idx === 1 ? 'bg-[var(--an-report-neutral-bg)] text-[var(--an-report-muted)] border border-slate-500/30' : 'bg-[var(--an-report-warning-bg)] text-[var(--an-report-warning)] border border-orange-500/30'
                      }`}>
                        #{idx + 1}
                      </div>
                      <div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <h4 className="m-0 text-sm font-bold text-[var(--text-primary)]">{rep.empName}</h4>
                          <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                            rep.roleCategory === 'RECRUITER' ? 'bg-[var(--an-report-violet-bg)] text-[var(--an-report-violet)] border-purple-500/25' : rep.roleCategory === 'SALES' ? 'bg-[var(--an-report-info-bg)] text-[var(--an-report-info)] border-blue-500/25' : 'bg-[var(--an-report-neutral-bg)] text-[var(--an-report-muted)] border-slate-500/25'
                          }`}>
                            {rep.roleCategory === 'RECRUITER' ? 'Recruiter' : rep.roleCategory === 'SALES' ? 'Sales' : 'Ops'}
                          </span>
                        </div>
                        <span className="text-xs text-[var(--text-secondary)]">{rep.department} · {rep.designation}</span>
                      </div>
                    </div>
                    <span className="text-xs font-bold px-2 py-0.5 rounded-full" style={{ backgroundColor: rep.tierBg, color: phaseInk(rep.tierColor) }}>
                      {rep.tierLabel}
                    </span>
                  </div>

                  <div className="flex items-baseline gap-1.5 mt-3.5 mb-2">
                    <span className="text-3xl font-extrabold tabular-nums leading-none text-[var(--text-primary)]">{rep.totalScore}%</span>
                    <span className="text-xs text-[var(--text-secondary)]">Performance Index</span>
                  </div>

                  <div className="w-full h-1.5 bg-[var(--border-light)] rounded-full overflow-hidden mb-3">
                    <div className="h-full rounded-full transition-all duration-500" style={{ width: `${rep.totalScore}%`, backgroundColor: rep.tierColor }} />
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs pt-2.5 border-t border-[var(--border-light)]">
                    <div>
                      <span className="text-[10px] uppercase text-[var(--text-secondary)] block">{rep.primaryProcess.name}</span>
                      <strong className="text-[var(--text-primary)]">{rep.primaryProcess.metricText || rep.primaryProcess.metric || 'No Activity'}</strong>
                      <span className="text-[var(--text-secondary)] ml-1">({rep.primaryProcess.score}/{rep.primaryProcess.max}p)</span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-[var(--text-secondary)] block">{rep.followupProcess.name}</span>
                      <strong className="text-[var(--text-primary)]">{rep.followupProcess.metricText || rep.followupProcess.metric}</strong>
                      <span className="text-[var(--text-secondary)] ml-1">({rep.followupProcess.score}/{rep.followupProcess.max}p)</span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-[var(--text-secondary)] block">Checklists</span>
                      <strong className="text-[var(--text-primary)]">{rep.checklistProcess.applicable ? (rep.checklistProcess.metricText || rep.checklistProcess.metric) : 'Exempt'}</strong>
                      <span className="text-[var(--text-secondary)] ml-1">({rep.checklistProcess.score}/{rep.checklistProcess.max}p)</span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-[var(--text-secondary)] block">Tasks</span>
                      <strong className="text-[var(--text-primary)]">{rep.taskProcess.applicable ? (rep.taskProcess.metricText || rep.taskProcess.metric) : 'Exempt'}</strong>
                      <span className="text-[var(--text-secondary)] ml-1">({rep.taskProcess.score}/{rep.taskProcess.max}p)</span>
                    </div>
                    <div className="col-span-2">
                      <span className="text-[10px] uppercase text-[var(--text-secondary)] block">Attendance</span>
                      <strong className="text-[var(--text-primary)]">{rep.attendanceProcess.metricText || rep.attendanceProcess.metric}</strong>
                      <span className="text-[var(--text-secondary)] ml-1">({rep.attendanceProcess.score}/{rep.attendanceProcess.max}p)</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="card an-card-hover p-5 text-center bg-[var(--bg-surface)] border border-dashed border-[var(--border-light)] rounded-xl">
              <div className="inline-flex p-2.5 rounded-full bg-[var(--an-report-warning-bg)] text-[var(--an-report-warning)] mb-2">
                <Clock size={24} />
              </div>
              <h4 className="m-0 mb-1 text-sm font-bold text-[var(--text-primary)]">Live Shift In Progress — Scoring Active</h4>
              <p className="m-0 text-xs text-[var(--text-secondary)] max-w-lg mx-auto">
                Executives are actively clocking in, updating CRM leads, candidate pipelines, and fulfilling checklist slots. As operational actions are recorded today, top performers will automatically take the podium!
              </p>
            </div>
          )}

          {/* Full Leaderboard Table with Process Performance Breakdown */}
          <div className="card an-card-hover p-0 overflow-hidden rounded-xl border border-[var(--border-light)] bg-[var(--bg-surface)] shadow-sm">
            <div className="px-4.5 py-3 border-b border-[var(--border-light)] bg-[var(--th-bg)] flex justify-between items-center flex-wrap gap-2">
              <div>
                <h4 className="m-0 text-sm font-bold text-[var(--text-primary)]">
                  Process-Wise Performance Leaderboard ({filteredScorecard.length})
                </h4>
                <div className="hidden md:block text-xs text-[var(--text-secondary)] mt-0.5">
                  Transparent scoring breakdown: Calling/Leads (30p) + Recruiter (30p) + Follow-up/Requisitions (25p) + Checklists (20p) + Delegation (15p) + Attendance (10p)
                </div>
              </div>
              <span className="text-xs text-[var(--text-secondary)]">Click any executive row to filter dashboard</span>
            </div>

            <AnalyticsPhaseTable table={PHASE31_TABLES.scorecard} rows={filteredScorecard}
              resetKey={JSON.stringify([phaseScopeKey, scorecardDeptFilter, scorecardSearch])}
              empty={phaseLoading ? 'Loading team performance…' : 'No team members found matching the selected filter.'}
              renderRow={(row, idx) => {
                const isSelected = selectedEmployeeEmails.some(e => e.toLowerCase() === (row.empEmail || '').toLowerCase());
                return (
                  <tr
                    key={row.empEmail}
                    onClick={() => {
                      const target = (row.empEmail || '').toLowerCase();
                      if (selectedEmployeeEmails.length === 1 && selectedEmployeeEmails[0].toLowerCase() === target) {
                        setSelectedEmployeeEmails([]);
                      } else {
                        setSelectedEmployeeEmails([row.empEmail]);
                      }
                    }}
                    className={`border-b border-[var(--border-light)] cursor-pointer transition-all duration-150 ${
                      isSelected
                        ? 'bg-[var(--table-row-selected,var(--th-filtered-bg))] border-l-[3px] border-l-[var(--accent-color)] active-row'
                        : `${idx % 2 === 0 ? 'bg-[var(--table-row-odd,var(--bg-surface))]' : 'bg-[var(--table-row-even,var(--bg-primary))]'} border-l-[3px] border-l-transparent hover:bg-[var(--th-bg)]`
                    }`}
                  >
                    {/* Rank */}
                    <td className={`text-center px-2 py-2.5 font-extrabold ${idx < 3 && row.totalScore > 0 ? 'text-[var(--an-report-warning)]' : 'text-[var(--text-secondary)]'}`}>
                      {row.totalScore > 0 ? `#${idx + 1}` : '—'}
                    </td>

                    {/* Executive & Role */}
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-2">
                        <div
                        className="w-7 h-7 rounded-full shrink-0 flex items-center justify-center text-[10px] font-bold"
                        style={phaseAvatar(COLORS[idx % COLORS.length])}
                        >
                          {row.empName.substring(0, 2).toUpperCase()}
                        </div>
                        <div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-semibold text-[var(--text-primary)]">{row.empName}</span>
                            <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${
                              row.roleCategory === 'RECRUITER' ? 'bg-[var(--an-report-violet-bg)] text-[var(--an-report-violet)] border-purple-500/25' : row.roleCategory === 'SALES' ? 'bg-[var(--an-report-info-bg)] text-[var(--an-report-info)] border-blue-500/25' : 'bg-[var(--an-report-neutral-bg)] text-[var(--an-report-muted)] border-slate-500/25'
                            }`}>
                              {row.roleCategory === 'RECRUITER' ? 'Recruiter' : row.roleCategory === 'SALES' ? 'Sales' : 'Operations'}
                            </span>
                            {row.leadsAssigned > 0 && (
                              <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-[var(--th-bg)] text-[var(--text-secondary)]">
                                {row.leadsAssigned.toLocaleString('en-IN')} Leads
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[var(--text-secondary)]">
                            {row.department} · {row.designation}
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* Overall Score */}
                    <td className="text-center px-2 py-2.5">
                      <div className="text-base font-extrabold leading-none" style={{ color: phaseInk(row.tierColor) }}>
                        {row.totalScore}%
                      </div>
                      <span
                        className="text-[10px] font-bold px-1.5 py-0.5 rounded-full inline-block mt-1"
                        style={{ backgroundColor: row.tierBg, color: phaseInk(row.tierColor) }}
                      >
                        {row.tierLabel}
                      </span>
                    </td>

                    {/* Leads Touched & Calling Score */}
                    <td className="text-center px-2.5 py-2.5">
                      <div className={`text-sm font-extrabold ${row.leadsTouched > 0 ? 'text-[var(--accent-color,#2563eb)]' : 'text-[var(--text-secondary)]'}`}>
                        {row.leadsTouched > 0 ? row.leadsTouched.toLocaleString('en-IN') : (row.updatesCount > 0 ? '0' : '—')}
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                        {row.callingProcess?.applicable
                          ? `${row.callingProcess.score} / 30 pts · ${row.leadsAssigned > 0 ? `${row.leadsAssigned.toLocaleString('en-IN')} assigned` : (row.updatesCount > 0 ? `${row.updatesCount} updates` : '0 assigned')}`
                          : 'Exempt (No leads)'}
                      </div>
                    </td>

                    {/* Recruiter & Hiring Pipeline (30p) */}
                    <td className="px-2.5 py-2.5">
                      <div className="font-semibold text-[var(--text-primary)] text-xs">
                        {row.recruiterProcess?.applicable ? (row.recruiterProcess.metricText || 'No Candidates') : 'Exempt (Not a Recruiter)'}
                      </div>
                      <div className={`text-[11px] font-semibold ${row.recruiterProcess?.applicable && row.recruiterProcess.score > 0 ? 'text-[var(--accent-color,#2563eb)]' : 'text-[var(--text-secondary)]'}`}>
                        {row.recruiterProcess?.applicable ? `${row.recruiterProcess.score} / ${row.recruiterProcess.max || 30} pts` : 'Exempt (Not scored)'}
                      </div>
                    </td>

                    {/* Follow-up / Requisitions */}
                    <td className="px-2.5 py-2.5">
                      <div className={`font-semibold text-xs ${row.overdueFollowups > 0 ? 'text-[var(--an-report-danger)]' : 'text-[var(--text-primary)]'}`}>
                        {row.followupProcess.metricText || row.followupProcess.metric}
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)] font-semibold">
                        {row.followupProcess.score} / {row.followupProcess.max} pts
                      </div>
                    </td>

                    {/* Checklists */}
                    <td className="px-2.5 py-2.5">
                      <div className="font-semibold text-[var(--text-primary)] text-xs">
                        {row.checklistProcess.applicable ? (row.checklistProcess.metricText || row.checklistProcess.metric) : 'Exempt (No slots)'}
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)] font-semibold">
                        {row.checklistProcess.applicable ? `${row.checklistProcess.score} / ${row.checklistProcess.max} pts` : 'Exempt (Not scored)'}
                      </div>
                    </td>

                    {/* Tasks */}
                    <td className="px-2.5 py-2.5">
                      <div className="font-semibold text-[var(--text-primary)] text-xs">
                        {row.taskProcess.applicable ? (row.taskProcess.metricText || row.taskProcess.metric) : 'Exempt (No tasks)'}
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)] font-semibold">
                        {row.taskProcess.applicable ? `${row.taskProcess.score} / ${row.taskProcess.max} pts` : 'Exempt (Not scored)'}
                      </div>
                    </td>

                    {/* Attendance */}
                    <td className="px-2.5 py-2.5">
                      <div className="font-semibold text-[var(--text-primary)] text-xs">
                        {row.attendanceProcess.metricText || row.attendanceProcess.metric}
                      </div>
                      <div className={`text-[11px] font-semibold ${row.attendanceProcess.score >= 7 ? 'text-[var(--an-report-success)]' : 'text-[var(--text-secondary)]'}`}>
                        {row.attendanceProcess.score} / {row.attendanceProcess.max} pts
                      </div>
                    </td>
                  </tr>
                );
              }}
            />
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 📋 TAB 3: DELEGATION TASKS DASHBOARD                                      */}
      {/* ========================================================================= */}
      {activeTab === 'delegation' && (
        <div className="an-phase-body">
          {/* Header Metric Cards */}
          <div className="an-phase-kpis max-md:grid-cols-2! max-md:gap-2! lux-stagger">
            <div className="card an-card-hover p-2.5 md:p-4 border-l-4 border-l-purple-500 rounded-xl bg-[var(--bg-surface)] shadow-sm">
              <div className="text-xs md:text-[11px] font-bold text-[var(--text-secondary)] uppercase tracking-wider">Total Tasks</div>
              <div className="text-xl md:text-3xl font-extrabold tabular-nums text-[var(--text-primary)] my-1 leading-none">{delegation.total}</div>
              <div className="text-xs text-[var(--text-secondary)]">In current scope</div>
            </div>

            <div className="card an-card-hover p-2.5 md:p-4 border-l-4 border-l-blue-500 rounded-xl bg-[var(--bg-surface)] shadow-sm">
              <div className="text-xs md:text-[11px] font-bold text-[var(--text-secondary)] uppercase tracking-wider">In Progress / Active</div>
              <div className="text-xl md:text-3xl font-extrabold tabular-nums text-[var(--an-report-info)] my-1 leading-none">
                {delegation.active !== undefined ? delegation.active : Math.max(0, delegation.total - delegation.completed)}
              </div>
              <div className="text-xs text-[var(--text-secondary)]">
                {(delegation.inProgress || 0)} In-Progress · {(delegation.pending || 0)} Pending{(delegation.submitted ? ` · ${delegation.submitted} Review` : '')}{(delegation.reopened ? ` · ${delegation.reopened} Reopened` : '')}{(delegation.cancelled ? ` · ${delegation.cancelled} Cancelled` : '')}
              </div>
            </div>

            <div className="card an-card-hover p-2.5 md:p-4 border-l-4 border-l-emerald-500 rounded-xl bg-[var(--bg-surface)] shadow-sm">
              <div className="text-xs md:text-[11px] font-bold text-[var(--text-secondary)] uppercase tracking-wider">Completed</div>
              <div className="text-xl md:text-3xl font-extrabold tabular-nums text-[var(--an-report-success)] my-1 leading-none">{delegation.completed}</div>
              <div className="text-xs text-[var(--an-report-success)] font-semibold">
                {delegation.total > 0 ? `${Math.round((delegation.completed / delegation.total) * 100)}% Done` : '0%'}
              </div>
            </div>

            <div className={`card an-card-hover p-2.5 md:p-4 border-l-4 ${delegation.overdue > 0 ? 'border-l-red-500' : 'border-l-emerald-500'} rounded-xl bg-[var(--bg-surface)] shadow-sm`}>
              <div className="text-xs md:text-[11px] font-bold text-[var(--text-secondary)] uppercase tracking-wider">Overdue Tasks</div>
              <div className={`text-xl md:text-3xl font-extrabold tabular-nums my-1 leading-none ${delegation.overdue > 0 ? 'text-[var(--an-report-danger)]' : 'text-[var(--an-report-success)]'}`}>{delegation.overdue}</div>
              <div className={`text-xs font-semibold ${delegation.overdue > 0 ? 'text-[var(--an-report-danger)]' : 'text-[var(--an-report-success)]'}`}>
                {delegation.overdue > 0 ? 'Action required' : 'All on time'}
              </div>
            </div>

            <div className="card an-card-hover p-2.5 md:p-4 border-l-4 border-l-amber-500 rounded-xl bg-[var(--bg-surface)] shadow-sm max-md:col-span-2">
              <div className="text-xs md:text-[11px] font-bold text-[var(--text-secondary)] uppercase tracking-wider">Priority Split</div>
              <div className="text-xs flex flex-col gap-1.5 mt-2 tabular-nums">
                <span className="inline-flex items-center gap-1.5 text-[var(--an-report-danger)] font-bold"><span className="w-2 h-2 rounded-full bg-red-500 shrink-0" /> High: {delegation.priorityBreakdown?.high || 0}</span>
                <span className="inline-flex items-center gap-1.5 text-[var(--an-report-warning)] font-semibold"><span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" /> Medium: {delegation.priorityBreakdown?.medium || 0}</span>
                <span className="inline-flex items-center gap-1.5 text-[var(--an-report-success)] font-semibold"><span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" /> Low: {delegation.priorityBreakdown?.low || 0}</span>
              </div>
            </div>
          </div>

          {/* Completion & Priority Visual Split Bar */}
          {(() => {
            const hi = delegation.priorityBreakdown?.high || 0;
            const med = delegation.priorityBreakdown?.medium || 0;
            const lo = delegation.priorityBreakdown?.low || 0;
            const pSum = Math.max(1, hi + med + lo);
            const donePct = delegation.total > 0 ? Math.round((delegation.completed / delegation.total) * 100) : 0;
            return (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="card p-3.5 rounded-xl border border-[var(--spc-view-border)] bg-[var(--spc-view-surface)] flex flex-col gap-2">
                  <div className="flex justify-between items-center text-xs">
                    <strong className="text-[var(--spc-view-text)] flex items-center gap-1.5"><CheckCircle2 size={14} className="text-[var(--an-report-success)]" /> Completion Progress</strong>
                    <span className="font-extrabold tabular-nums text-[var(--an-report-success)]">{donePct}%</span>
                  </div>
                  <div className="an-exec-seg-bar"><span style={{ width: `${donePct}%`, backgroundColor: '#10b981' }} /></div>
                  <div className="text-[11px] text-[var(--an-report-muted)]">{delegation.completed} of {delegation.total} tasks completed</div>
                </div>
                <div className="card p-3.5 rounded-xl border border-[var(--spc-view-border)] bg-[var(--spc-view-surface)] flex flex-col gap-2">
                  <div className="flex justify-between items-center text-xs">
                    <strong className="text-[var(--spc-view-text)] flex items-center gap-1.5"><Flame size={14} className="text-[var(--an-report-danger)]" /> Priority Mix</strong>
                    <span className="text-[var(--an-report-muted)] tabular-nums">{hi} High · {med} Med · {lo} Low</span>
                  </div>
                  <div className="an-exec-seg-bar">
                    <span style={{ width: `${(hi / pSum) * 100}%`, backgroundColor: '#ef4444' }} />
                    <span style={{ width: `${(med / pSum) * 100}%`, backgroundColor: '#f59e0b' }} />
                    <span style={{ width: `${(lo / pSum) * 100}%`, backgroundColor: '#10b981' }} />
                  </div>
                  <div className="text-[11px] text-[var(--an-report-muted)]">High = P1–P3 · Medium = P4 · Low = P5</div>
                </div>
              </div>
            );
          })()}

          {/* Task List Table */}
          <div className="card an-card-hover p-0 overflow-hidden rounded-xl border border-[var(--border-light)] bg-[var(--bg-surface)] shadow-sm">
            <div className="px-4.5 py-3 border-b border-[var(--border-light)] bg-[var(--th-bg)] flex justify-between items-center flex-wrap gap-2">
              <div>
                <h4 className="m-0 text-sm font-bold text-[var(--text-primary)]">Recent Delegated Tasks ({delegationTasksList.length})</h4>
                <span className="text-xs text-[var(--text-secondary)]">Status & Deadline Tracking</span>
              </div>

              <div className="an-phase-filters flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <div className="relative w-full sm:w-52">
                  <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-secondary)] pointer-events-none" />
                  <input
                    type="text"
                    aria-label="Filter tasks"
                    placeholder="Filter tasks..."
                    value={taskSearch}
                    onChange={(e) => setTaskSearch(e.target.value)}
                    className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-[var(--border-light)] bg-[var(--bg-primary)] text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--accent-color)]"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateTab?.('delegation')}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-[var(--an-report-info-bg)] text-[var(--accent-color,#2563eb)] border border-[var(--accent-color,#2563eb)]/30 cursor-pointer hover:brightness-95 transition-colors shadow-xs"
                >
                  Open Task Manager <ArrowRight size={12} />
                </button>
              </div>
            </div>

            <AnalyticsPhaseTable table={PHASE31_TABLES.delegation} rows={delegationTasksList}
              resetKey={JSON.stringify([phaseScopeKey, taskSearch])}
              empty={loadingAssignedWork ? 'Loading tasks…' : 'No tasks found for this scope.'}
              renderRow={task => (
                <tr key={task.id} className="border-b border-[var(--border-light)] hover:bg-[var(--th-bg)] transition-colors">
                  <td className="px-3.5 py-2.5">
                    <div className="font-bold text-[var(--text-secondary)] text-xs">
                      {task.task_code || '—'}
                    </div>
                    {task.tenant_code && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[var(--th-bg)] text-[var(--text-secondary)] mt-0.5 inline-block border border-[var(--border-light)]">
                        {task.tenant_code}
                      </span>
                    )}
                  </td>
                  <td className="px-3.5 py-2.5 font-semibold text-[var(--text-primary)]">{task.title}</td>
                  <td className="text-center px-2.5 py-2.5">
                    <span className="an-report-status an-phase-badge"
                      data-an-tone={isHighDelegationPriority(task.priority) ? 'danger' : normalizeDelegationPriority(task.priority) === 'P4' ? 'warning' : 'success'}>
                      {task.priority}
                    </span>
                  </td>
                  <td className="px-3.5 py-2.5 text-[var(--text-secondary)]">{task.assigned_to_name || task.assigned_to_email}</td>
                  <td className="px-3.5 py-2.5 whitespace-nowrap">
                    {task.deadline ? new Date(task.deadline).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' }) : '—'}
                    {task.is_overdue && <span className="an-report-status an-phase-badge ml-1.5" data-an-tone="danger">Overdue</span>}
                  </td>
                  <td className="text-center px-2.5 py-2.5">
                    <span className="an-report-status an-phase-badge" data-an-tone={TASK_STATUS_TONES[task.status]}>
                      {(task.status || '').replace(/_/g, ' ')}
                    </span>
                  </td>
                </tr>
              )}
            />
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* ✅ TAB 4: DAILY CHECKLISTS DASHBOARD                                      */}
      {/* ========================================================================= */}
      {reportLoading && (
        <div className="an-report-loading" role="status">
          <Loader2 size={16} className="animate-spin" aria-hidden="true" /> Loading report…
        </div>
      )}
      {activeTab === 'checklist' && (
        <div className="flex flex-col gap-5">
          {/* Header Metric Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 md:gap-3.5 lux-stagger">
            <div className="card an-card-hover p-2.5 md:p-4 border-l-4 border-l-[var(--an-report-success)] rounded-xl bg-[var(--bg-surface)] shadow-sm">
              <div className="text-xs md:text-[11px] font-bold text-[var(--an-report-muted)] uppercase tracking-wider">Scheduled Slots</div>
              <div className="text-xl md:text-3xl font-extrabold tabular-nums text-[var(--text-primary)] my-1 leading-none">
                {checklistAggregates.assignedTotal}
              </div>
              <div className="text-xs text-[var(--an-report-muted)]">
                {checklistAggregates.distinctSlots} unique slot templates{checklistAggregates.workingDays > 1 ? ` · ${checklistAggregates.workingDays} working days` : ''}
              </div>
            </div>

            <div className="card an-card-hover p-2.5 md:p-4 border-l-4 border-l-[var(--an-report-success)] rounded-xl bg-[var(--bg-surface)] shadow-sm">
              <div className="text-xs md:text-[11px] font-bold text-[var(--an-report-muted)] uppercase tracking-wider">Completed</div>
              <div className="text-xl md:text-3xl font-extrabold tabular-nums text-[var(--an-report-success)] my-1 leading-none">
                {checklistAggregates.completedTotal}
              </div>
              <div className="text-xs text-[var(--an-report-success)] font-semibold">
                {checklistAggregates.compliance}% Compliance
              </div>
            </div>

            <div className="card an-card-hover p-2.5 md:p-4 border-l-4 border-l-[var(--an-report-warning)] rounded-xl bg-[var(--bg-surface)] shadow-sm">
              <div className="text-xs md:text-[11px] font-bold text-[var(--an-report-muted)] uppercase tracking-wider">Pending Slots</div>
              <div className="text-xl md:text-3xl font-extrabold tabular-nums text-[var(--an-report-warning)] my-1 leading-none">
                {checklistAggregates.pendingTotal}
              </div>
              <div className="text-xs text-[var(--an-report-warning)] font-semibold">Awaiting submission</div>
            </div>

            <div className="card an-card-hover p-2.5 md:p-4 border-l-4 border-l-[var(--an-report-danger)] rounded-xl bg-[var(--bg-surface)] shadow-sm">
              <div className="text-xs md:text-[11px] font-bold text-[var(--an-report-muted)] uppercase tracking-wider">Completed Late</div>
              <div className={`text-xl md:text-3xl font-extrabold tabular-nums my-1 leading-none ${checklistAggregates.completedLate > 0 ? 'text-[var(--an-report-danger)]' : 'text-[var(--an-report-success)]'}`}>
                {checklistAggregates.completedLate}
              </div>
              <div className="text-xs text-[var(--an-report-muted)]">Past deadline cutoff</div>
            </div>
          </div>

          {/* Compliance Progress Visual Strip */}
          <div className="card p-3.5 rounded-xl border border-[var(--spc-view-border)] bg-[var(--spc-view-surface)] flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="relative w-14 h-14 shrink-0 grid place-items-center">
              <svg className="w-14 h-14 -rotate-90" viewBox="0 0 60 60">
                <circle fill="none" stroke="var(--spc-view-border)" strokeWidth="6" cx="30" cy="30" r={24} />
                <circle
                  fill="none"
                  stroke={checklistAggregates.compliance >= 75 ? '#10b981' : checklistAggregates.compliance >= 40 ? '#f59e0b' : '#ef4444'}
                  strokeWidth="6"
                  strokeLinecap="round"
                  cx="30"
                  cy="30"
                  r={24}
                  strokeDasharray={2 * Math.PI * 24}
                  strokeDashoffset={(2 * Math.PI * 24) * (1 - checklistAggregates.compliance / 100)}
                />
              </svg>
              <span className="absolute inset-0 grid place-items-center text-xs font-extrabold tabular-nums text-[var(--spc-view-text)]">{checklistAggregates.compliance}%</span>
            </div>
            <div className="flex-1 min-w-0 flex flex-col gap-1.5">
              <div className="flex justify-between items-center text-xs flex-wrap gap-1">
                <strong className="text-[var(--spc-view-text)]">Overall Checklist Compliance</strong>
                <span className="text-[var(--an-report-muted)] tabular-nums">{checklistAggregates.completedTotal} done / {checklistAggregates.assignedTotal} expected</span>
              </div>
              <div className="an-exec-seg-bar">
                <span style={{ width: `${checklistAggregates.compliance}%`, backgroundColor: '#10b981' }} />
                <span style={{ width: `${Math.max(0, 100 - checklistAggregates.compliance)}%`, backgroundColor: '#f59e0b', opacity: 0.4 }} />
              </div>
            </div>
          </div>

          {/* Checklist Dual View Selector & Actions */}
          <div className="card an-card-hover p-0 overflow-hidden rounded-xl border border-[var(--border-light)] bg-[var(--bg-surface)] shadow-sm">
            <div className="px-3 md:px-4.5 py-2.5 md:py-3 border-b border-[var(--border-light)] bg-[var(--th-bg)] flex justify-between items-center flex-wrap gap-2.5">
              {/* Toggle: By Employee vs By Slots */}
              <div className="flex items-center gap-2 max-w-full overflow-x-auto no-scrollbar">
                <div className="flex flex-nowrap bg-[var(--bg-primary)] p-1 rounded-lg border border-[var(--border-light)]">
                  <button
                    onClick={() => setChecklistViewMode('BY_EMPLOYEE')}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer transition-all duration-150 whitespace-nowrap shrink-0 ${
                      checklistViewMode === 'BY_EMPLOYEE'
                        ? 'bg-[var(--an-report-info-bg)] text-[var(--an-report-accent)] font-bold border border-[var(--accent-color,#2563eb)]/30 shadow-xs'
                        : 'bg-transparent text-[var(--text-primary)] hover:bg-[var(--th-bg)] border border-transparent'
                    }`}
                  >
                    <Users size={13} /> Team Status ({employeeChecklistMatrix.length})
                  </button>
                  <button
                    onClick={() => setChecklistViewMode('BY_SLOTS')}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer transition-all duration-150 whitespace-nowrap shrink-0 ${
                      checklistViewMode === 'BY_SLOTS'
                        ? 'bg-[var(--an-report-info-bg)] text-[var(--an-report-accent)] font-bold border border-[var(--accent-color,#2563eb)]/30 shadow-xs'
                        : 'bg-transparent text-[var(--text-primary)] hover:bg-[var(--th-bg)] border border-transparent'
                    }`}
                  >
                    <ClipboardList size={13} /> All Slots ({checklistItemsList.length})
                  </button>
                </div>
              </div>

              {/* Search & Direct Link */}
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <div className="relative w-full sm:w-56">
                  <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-secondary)] pointer-events-none" />
                  <input
                    type="text"
                    aria-label="Search checklist"
                    placeholder={checklistViewMode === 'BY_EMPLOYEE' ? "Search team member..." : "Filter checklist title..."}
                    value={checklistSearch}
                    onChange={(e) => setChecklistSearch(e.target.value)}
                    className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-[var(--border-light)] bg-[var(--bg-primary)] text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--accent-color)]"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateTab?.('checklist')}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-[var(--an-report-success-bg)] text-[var(--an-report-success)] border border-[var(--an-report-success-line)] cursor-pointer hover:brightness-95 transition-colors shadow-xs"
                >
                  Open Checklist Module <ArrowRight size={12} />
                </button>
              </div>
            </div>

            {/* VIEW 1: Team Members Checklist Status Matrix */}
            {checklistViewMode === 'BY_EMPLOYEE' && (
              <div className="overflow-auto max-h-[calc(100vh-280px)] an-report-table-scroll w-full relative">
                <MobileTableView id="AnalyticsDashboard-4" hideToggle><table className="w-full min-w-[760px] border-separate border-spacing-0 text-xs">
                  <thead className="sticky top-0 z-10 bg-[var(--th-bg)]">
                    <tr className="bg-[var(--th-bg)]">
                      <th className="sticky top-0 z-10 bg-[var(--th-bg)] shadow-[0_1px_0_var(--border-light)] text-left px-3.5 py-2.5 text-[var(--an-report-muted)] text-[11px] font-semibold whitespace-nowrap">Staff Member</th>
                      <th className="sticky top-0 z-10 bg-[var(--th-bg)] shadow-[0_1px_0_var(--border-light)] text-left px-3.5 py-2.5 text-[var(--an-report-muted)] text-[11px] font-semibold whitespace-nowrap">Department</th>
                      <th className="sticky top-0 z-10 bg-[var(--th-bg)] shadow-[0_1px_0_var(--border-light)] text-center px-3 py-2.5 text-[var(--an-report-muted)] text-[11px] font-semibold whitespace-nowrap">Assigned Slots</th>
                      <th className="sticky top-0 z-10 bg-[var(--th-bg)] shadow-[0_1px_0_var(--border-light)] text-center px-3 py-2.5 text-[var(--an-report-muted)] text-[11px] font-semibold whitespace-nowrap">Completed</th>
                      <th className="sticky top-0 z-10 bg-[var(--th-bg)] shadow-[0_1px_0_var(--border-light)] text-center px-3 py-2.5 text-[var(--an-report-muted)] text-[11px] font-semibold whitespace-nowrap">Pending</th>
                      <th className="sticky top-0 z-10 bg-[var(--th-bg)] shadow-[0_1px_0_var(--border-light)] text-center px-3.5 py-2.5 text-[var(--an-report-muted)] text-[11px] font-semibold whitespace-nowrap min-w-[120px]">Compliance</th>
                      <th className="sticky top-0 z-10 bg-[var(--th-bg)] shadow-[0_1px_0_var(--border-light)] text-center px-3 py-2.5 text-[var(--an-report-muted)] text-[11px] font-semibold whitespace-nowrap">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {!filteredEmployeeChecklist.length && !reportLoading && (
                      <tr><td colSpan={7} className="an-report-empty">No team members match the selected filters.</td></tr>
                    )}
                    {filteredEmployeeChecklist.map((row, idx) => (
                      <tr
                        key={row.empEmail}
                        onClick={() => {
                          const target = (row.empEmail || '').toLowerCase();
                          if (selectedEmployeeEmails.length === 1 && selectedEmployeeEmails[0].toLowerCase() === target) {
                            setSelectedEmployeeEmails([]);
                          } else {
                            setSelectedEmployeeEmails([row.empEmail]);
                          }
                        }}
                        className={`border-b border-[var(--border-light)] cursor-pointer transition-colors ${
                          selectedEmployeeEmails.some(e => e.toLowerCase() === (row.empEmail || '').toLowerCase())
                            ? 'bg-[var(--th-bg)]'
                            : 'hover:bg-[var(--th-bg)]'
                        }`}
                      >
                        <td className="px-3.5 py-2.5">
                          <div className="flex items-center gap-2">
                            <div
                              className="w-7 h-7 rounded-full shrink-0 text-white flex items-center justify-center text-[10px] font-bold"
                              style={{ backgroundColor: `color-mix(in srgb, ${COLORS[idx % COLORS.length]} 37%, #171822)` }}
                            >
                              {row.empName.substring(0, 2).toUpperCase()}
                            </div>
                            <div>
                              <div className="font-semibold text-[var(--text-primary)]">{row.empName}</div>
                              <div className="text-[11px] text-[var(--an-report-muted)]">{row.empEmail}</div>
                            </div>
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5 text-[var(--an-report-muted)]">{row.department}</td>
                        <td className="text-center px-2.5 py-2.5">
                          <div className="font-bold text-[var(--text-primary)]">{row.total}</div>
                          {row.workingDays > 1 && (
                            <div className="text-[10px] text-[var(--an-report-muted)]">{row.totalPerDay}/day</div>
                          )}
                        </td>
                        <td className="text-center px-2.5 py-2.5 font-bold text-[var(--an-report-success)]">{row.completed}</td>
                        <td className={`text-center px-2.5 py-2.5 font-bold ${row.pending > 0 ? 'text-[var(--an-report-warning)]' : 'text-[var(--an-report-success)]'}`}>
                          {row.pending > 0 ? row.pending : '0'}
                        </td>
                        <td className="px-3.5 py-2.5">
                          <div className="flex items-center gap-2">
                            <div className="flex-1 h-1.5 bg-[var(--border-light)] rounded-full overflow-hidden">
                              <div className={`h-full rounded-full ${row.rate === 100 ? 'bg-[var(--an-report-success)]' : row.rate > 0 ? 'bg-[var(--an-report-info)]' : 'bg-[var(--an-report-warning)]'}`} style={{ width: `${row.rate}%` }} />
                            </div>
                            <span className="text-[11px] font-bold min-w-[32px]">{row.rate}%</span>
                          </div>
                        </td>
                        <td className="text-center px-2.5 py-2.5">
                          <span
                            className="an-report-status text-[11px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap"
                            style={{ '--an-status-color': row.statusColor }}
                          >
                            {row.statusLabel}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table></MobileTableView>
              </div>
            )}

            {/* VIEW 2: Scheduled Slots Details */}
            {checklistViewMode === 'BY_SLOTS' && (
              <div className="overflow-auto max-h-[calc(100vh-280px)] an-report-table-scroll w-full relative">
                {checklistItemsList.length === 0 ? (
                  <div className="p-8 text-center text-[var(--an-report-muted)] text-xs">
                    No checklist slots scheduled for today.
                  </div>
                ) : (
                  <MobileTableView id="AnalyticsDashboard-5" hideToggle><table className="w-full min-w-[760px] border-separate border-spacing-0 text-xs">
                    <thead className="sticky top-0 z-10 bg-[var(--th-bg)]">
                      <tr className="bg-[var(--th-bg)]">
                        <th className="sticky top-0 z-10 bg-[var(--th-bg)] shadow-[0_1px_0_var(--border-light)] text-left px-3.5 py-2.5 text-[var(--an-report-muted)] text-[11px] font-semibold whitespace-nowrap">Slot ID</th>
                        <th className="sticky top-0 z-10 bg-[var(--th-bg)] shadow-[0_1px_0_var(--border-light)] text-left px-3.5 py-2.5 text-[var(--an-report-muted)] text-[11px] font-semibold whitespace-nowrap">Checklist Title</th>
                        <th className="sticky top-0 z-10 bg-[var(--th-bg)] shadow-[0_1px_0_var(--border-light)] text-left px-3.5 py-2.5 text-[var(--an-report-muted)] text-[11px] font-semibold whitespace-nowrap">Department</th>
                        <th className="sticky top-0 z-10 bg-[var(--th-bg)] shadow-[0_1px_0_var(--border-light)] text-left px-3.5 py-2.5 text-[var(--an-report-muted)] text-[11px] font-semibold whitespace-nowrap">Assigned To</th>
                        <th className="sticky top-0 z-10 bg-[var(--th-bg)] shadow-[0_1px_0_var(--border-light)] text-center px-3 py-2.5 text-[var(--an-report-muted)] text-[11px] font-semibold whitespace-nowrap">Due Time</th>
                        <th className="sticky top-0 z-10 bg-[var(--th-bg)] shadow-[0_1px_0_var(--border-light)] text-center px-3 py-2.5 text-[var(--an-report-muted)] text-[11px] font-semibold whitespace-nowrap">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {checklistItemsList.map((item, idx) => (
                        <tr key={item.id + (item.slot_id || '') + idx} className="border-b border-[var(--border-light)] hover:bg-[var(--th-bg)] transition-colors">
                          <td className="px-3.5 py-2.5 font-bold text-[var(--an-report-accent)] text-xs whitespace-nowrap">
                            {item.slot_id || `Slot ${idx + 1}`}
                          </td>
                          <td className="px-3.5 py-2.5 font-semibold text-[var(--text-primary)]">
                            {item.title || item.base_title || 'Daily Operational Checklist'}
                          </td>
                          <td className="px-3.5 py-2.5 text-[var(--an-report-muted)]">
                            {item.department || 'General'}
                          </td>
                          <td className="px-3.5 py-2.5 text-[var(--an-report-muted)] text-[11px]">
                            {item.assigned_type === 'ALL' ? (
                              <span className="inline-flex items-center gap-1"><Users size={11} /> All Team Staff</span>
                            ) : (item.assigned_employee_email || 'General Staff')}
                          </td>
                          <td className="text-center px-2.5 py-2.5 font-semibold tabular-nums whitespace-nowrap">
                            <span className="inline-flex items-center gap-1"><Clock size={11} className="text-[var(--an-report-muted)]" /> {item.due_time || '18:00'}</span>
                          </td>
                          <td className="text-center px-2.5 py-2.5">
                            <span className={`inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                              item.status === 'COMPLETED' ? 'bg-[var(--an-report-success-bg)] text-[var(--an-report-success)]' : item.status === 'PARTIAL' ? 'bg-[var(--an-report-warning-bg)] text-[var(--an-report-warning)]' : 'bg-[var(--an-report-danger-bg)] text-[var(--an-report-danger)]'
                            }`}>
                              {item.status === 'COMPLETED'
                                ? <><CheckCircle2 size={11} /> {item.isDelayed ? 'Done (Late)' : 'Completed'}</>
                                : <><Clock size={11} /> Pending</>}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table></MobileTableView>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 🏢 TAB 5: ATTENDANCE OPS DASHBOARD                                       */}
      {/* ========================================================================= */}
      {/* 🎯 TAB 5: ATTENDANCE & TEAM ACTIVITY STATUS                               */}
      {/* ========================================================================= */}
      {activeTab === 'attendance' && (
        <div className="flex flex-col gap-5">
          {/* Header Metric Cards */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 md:gap-4 lux-stagger">
            <div className="card an-card-hover p-2.5 md:p-4 border-l-4 border-[var(--an-report-info)] rounded-xl bg-[var(--bg-surface)] border-t border-r border-b border-[var(--border-light)] shadow-sm">
              <div className="text-xs md:text-[0.72rem] font-bold text-[var(--an-report-muted)] uppercase tracking-wider">Approved Staff</div>
              <div className="text-xl md:text-3xl font-extrabold tabular-nums text-[var(--text-primary)] my-1">{attendanceStats.total}</div>
              <div className="text-xs text-[var(--an-report-muted)]">Active team members</div>
            </div>

            <div className="card an-card-hover p-2.5 md:p-4 border-l-4 border-[var(--an-report-success)] rounded-xl bg-[var(--bg-surface)] border-t border-r border-b border-[var(--border-light)] shadow-sm">
              <div className="text-xs md:text-[0.72rem] font-bold text-[var(--an-report-muted)] uppercase tracking-wider">
                {isAttendanceRange ? 'Period Presence Rate' : 'Effective Present'}
              </div>
              <div className="text-xl md:text-3xl font-extrabold tabular-nums text-[var(--an-report-success)] my-1">
                {isAttendanceRange ? `${attendanceStats.effectivePercent}%` : attendanceStats.effectivePresent}
              </div>
              <div className="text-xs text-[var(--an-report-success)]  font-semibold">
                {isAttendanceRange ? `${attendanceStats.totalPresentLogs || 0} Total Present Logs` : `${attendanceStats.effectivePercent}% Presence Rate`}
              </div>
            </div>

            <div className="card an-card-hover p-2.5 md:p-4 border-l-4 border-[var(--an-report-info)] rounded-xl bg-[var(--bg-surface)] border-t border-r border-b border-[var(--border-light)] shadow-sm">
              <div className="inline-flex items-center gap-1 text-xs md:text-[0.72rem] font-bold text-[var(--an-report-muted)] uppercase tracking-wider">
                {!isAttendanceRange && <Zap size={12} className="text-[var(--an-report-info)]" />}
                {isAttendanceRange ? 'Working Days in Period' : 'Active on CRM'}
              </div>
              <div className="text-xl md:text-3xl font-extrabold tabular-nums text-[var(--an-report-info)]  my-1">
                {isAttendanceRange ? `${attendanceWorkingDays} Days` : attendanceStats.crmActiveOnly}
              </div>
              <div className="text-xs text-[var(--an-report-muted)]">
                {isAttendanceRange ? 'Mon–Sat in selected period' : 'Working without punch'}
              </div>
            </div>

            <div className="card an-card-hover p-2.5 md:p-4 border-l-4 border-[var(--an-report-danger)] rounded-xl bg-[var(--bg-surface)] border-t border-r border-b border-[var(--border-light)] shadow-sm">
              <div className="text-xs md:text-[0.72rem] font-bold text-[var(--an-report-muted)] uppercase tracking-wider">
                {isAttendanceRange ? 'Active Punched Staff' : 'Absent'}
              </div>
              <div className={`text-xl md:text-3xl font-extrabold tabular-nums my-1 ${isAttendanceRange ? 'text-[var(--an-report-success)] ' : (attendanceStats.absent > 0 ? 'text-[var(--an-report-danger)] ' : 'text-[var(--an-report-success)] ')}`}>
                {isAttendanceRange ? `${attendanceStats.punched} / ${attendanceStats.total}` : attendanceStats.absent}
              </div>
              <div className="text-xs text-[var(--an-report-muted)]">
                {isAttendanceRange ? `${attendanceStats.absent} Staff with zero punches` : 'No punch or activity'}
              </div>
            </div>
          </div>

          {/* 4-Color Workforce Presence Segmented Bar */}
          {(() => {
            const tot = Math.max(1, attendanceStats.total);
            const pPct = (attendanceStats.punched / tot) * 100;
            const cPct = (attendanceStats.crmActiveOnly / tot) * 100;
            const lPct = ((attendanceStats.onLeaveCount || 0) / tot) * 100;
            const aPct = Math.max(0, 100 - pPct - cPct - lPct);
            return (
              <div className="card p-3.5 rounded-xl border border-[var(--spc-view-border)] bg-[var(--spc-view-surface)] flex flex-col gap-2">
                <div className="flex justify-between items-center text-xs flex-wrap gap-2">
                  <strong className="text-[var(--spc-view-text)] flex items-center gap-1.5"><UserCheck size={14} className="text-[var(--an-report-info)]" /> Workforce Presence Breakdown</strong>
                  <div className="flex flex-wrap gap-3 text-[11px] font-semibold">
                    <span className="text-[var(--an-report-success)]">● {attendanceStats.punched} Punched ({Math.round(pPct)}%)</span>
                    <span className="text-[var(--an-report-info)]">● {attendanceStats.crmActiveOnly} CRM Active ({Math.round(cPct)}%)</span>
                    <span className="text-[var(--an-report-violet)]">● {attendanceStats.onLeaveCount || 0} Leave/Off ({Math.round(lPct)}%)</span>
                    <span className="text-[var(--an-report-danger)]">● {attendanceStats.absent} Absent ({Math.round(aPct)}%)</span>
                  </div>
                </div>
                <div className="an-exec-seg-bar" style={{ height: '10px' }}>
                  <span style={{ width: `${pPct}%`, backgroundColor: '#10b981' }} />
                  <span style={{ width: `${cPct}%`, backgroundColor: '#3b82f6' }} />
                  <span style={{ width: `${lPct}%`, backgroundColor: '#8b5cf6' }} />
                  <span style={{ width: `${aPct}%`, backgroundColor: '#ef4444', opacity: 0.45 }} />
                </div>
              </div>
            );
          })()}

          {/* Attendance List Table */}
          <div className="card p-0 overflow-hidden rounded-xl border border-[var(--border-light)] bg-[var(--bg-surface)] shadow-sm">
            <div className="px-3 md:px-4 py-2.5 md:py-3 border-b border-[var(--border-light)] bg-[var(--th-bg)] flex justify-between items-center flex-wrap gap-2.5">
              <div>
                <h4 className="m-0 text-sm font-bold text-[var(--text-primary)]">
                  {isAttendanceRange ? `Team Attendance & Working Days Summary (${dateFilterLabel})` : "Today's Team Attendance & Activity Status"}
                </h4>
                <span className="hidden md:block text-xs text-[var(--an-report-muted)]">
                  {isAttendanceRange ? `Aggregated punch logs across ${attendanceWorkingDays} working days in selected period` : "Combines Web Terminal Punch with CRM Lead Activity"}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <select
                  value={attendanceFilter}
                  onChange={(e) => setAttendanceFilter(e.target.value)}
                  className="w-full sm:w-auto px-2.5 py-1.5 text-xs rounded-md border border-[var(--border-light)] bg-[var(--bg-primary)] text-[var(--text-primary)] outline-none focus:ring-1 focus:ring-[var(--accent-color)]"
                >
                  <option value="ALL">All Staff ({attendanceStats.total})</option>
                  <option value="PRESENT">{isAttendanceRange ? `Active Staff (${attendanceStats.punched})` : `Punched Present (${attendanceStats.punched})`}</option>
                  <option value="LATE">Late ({attendanceStats.lateCount})</option>
                  <option value="ON_LEAVE">On Leave / Off ({attendanceStats.onLeaveCount})</option>
                  <option value="CRM_ACTIVE">CRM Active Only ({attendanceStats.crmActiveOnly})</option>
                  <option value="ABSENT">{isAttendanceRange ? `Zero Punches (${attendanceStats.absent})` : `Absent (${attendanceStats.absent})`}</option>
                </select>

                <button
                  onClick={() => onNavigateTab?.('attendance')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-[var(--an-report-info-bg)] text-[var(--an-report-accent)] border border-[var(--accent-color,#2563eb)]/30 cursor-pointer hover:bg-[var(--an-report-info-bg)] transition-colors shadow-xs"
                >
                  <span>Open Attendance Module</span>
                  <ArrowRight size={12} />
                </button>
              </div>
            </div>

            <div className="overflow-auto max-h-[calc(100vh-280px)] an-report-table-scroll w-full relative">
              <MobileTableView id="AnalyticsDashboard-6" hideToggle>
                <table className="w-full min-w-[650px] border-separate border-spacing-0 text-xs">
                  <thead className="sticky top-0 z-10 bg-[var(--th-bg)] shadow-[0_1px_0_var(--border-light)]">
                    <tr className="bg-[var(--th-bg)]">
                      <th className="sticky top-0 z-10 bg-[var(--th-bg)] shadow-[0_1px_0_var(--border-light)] text-left px-3.5 py-2.5 text-[var(--an-report-muted)] text-[0.72rem] font-semibold whitespace-nowrap">Staff Member</th>
                      <th className="sticky top-0 z-10 bg-[var(--th-bg)] shadow-[0_1px_0_var(--border-light)] text-center px-3 py-2.5 text-[var(--an-report-muted)] text-[0.72rem] font-semibold whitespace-nowrap">Code</th>
                      <th className="sticky top-0 z-10 bg-[var(--th-bg)] shadow-[0_1px_0_var(--border-light)] text-left px-3.5 py-2.5 text-[var(--an-report-muted)] text-[0.72rem] font-semibold whitespace-nowrap">Department</th>
                      {isAttendanceRange ? (
                        <>
                          <th className="sticky top-0 z-10 bg-[var(--th-bg)] shadow-[0_1px_0_var(--border-light)] text-center px-3 py-2.5 text-[var(--an-report-muted)] text-[0.72rem] font-semibold whitespace-nowrap">Present Days</th>
                          <th className="sticky top-0 z-10 bg-[var(--th-bg)] shadow-[0_1px_0_var(--border-light)] text-center px-3 py-2.5 text-[var(--an-report-muted)] text-[0.72rem] font-semibold whitespace-nowrap">Late / Half Day</th>
                          <th className="sticky top-0 z-10 bg-[var(--th-bg)] shadow-[0_1px_0_var(--border-light)] text-center px-3.5 py-2.5 text-[var(--an-report-muted)] text-[0.72rem] font-semibold whitespace-nowrap min-w-[120px]">Attendance Rate</th>
                          <th className="sticky top-0 z-10 bg-[var(--th-bg)] shadow-[0_1px_0_var(--border-light)] text-center px-3 py-2.5 text-[var(--an-report-muted)] text-[0.72rem] font-semibold whitespace-nowrap">Status & Health</th>
                        </>
                      ) : (
                        <>
                          <th className="sticky top-0 z-10 bg-[var(--th-bg)] shadow-[0_1px_0_var(--border-light)] text-center px-3 py-2.5 text-[var(--an-report-muted)] text-[0.72rem] font-semibold whitespace-nowrap">In Time</th>
                          <th className="sticky top-0 z-10 bg-[var(--th-bg)] shadow-[0_1px_0_var(--border-light)] text-center px-3 py-2.5 text-[var(--an-report-muted)] text-[0.72rem] font-semibold whitespace-nowrap">Out Time</th>
                          <th className="sticky top-0 z-10 bg-[var(--th-bg)] shadow-[0_1px_0_var(--border-light)] text-center px-3 py-2.5 text-[var(--an-report-muted)] text-[0.72rem] font-semibold whitespace-nowrap">Work Hours</th>
                          <th className="sticky top-0 z-10 bg-[var(--th-bg)] shadow-[0_1px_0_var(--border-light)] text-center px-3 py-2.5 text-[var(--an-report-muted)] text-[0.72rem] font-semibold whitespace-nowrap">Status & Source</th>
                        </>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {!filteredAttendance.length && !reportLoading && (
                      <tr><td colSpan={7} className="an-report-empty">No attendance records match the selected filters.</td></tr>
                    )}
                    {filteredAttendance.map(row => (
                      <tr key={row.email} className="border-b border-[var(--border-light)] hover:bg-[var(--th-bg)] transition-colors">
                        <td className="px-3.5 py-2.5">
                          <div className="font-semibold text-[var(--text-primary)]">{row.empName}</div>
                          <div className="text-[0.7rem] text-[var(--an-report-muted)]">{row.email}</div>
                        </td>
                        <td className="text-center px-3 py-2.5 font-semibold text-[var(--an-report-muted)]">{row.empCode}</td>
                        <td className="px-3.5 py-2.5 text-[var(--an-report-muted)]">{row.department}</td>
                        {isAttendanceRange ? (
                          <>
                            <td className="text-center px-3 py-2.5 font-bold text-[var(--text-primary)] whitespace-nowrap">
                              {row.presentDays || 0} / {attendanceWorkingDays}d
                            </td>
                            <td className="text-center px-3 py-2.5 whitespace-nowrap text-xs">
                              {row.lateDays > 0 && <span className="text-[var(--an-report-warning)] font-semibold mr-1">{row.lateDays} Late</span>}
                              {row.halfDays > 0 && <span className="text-[var(--an-report-warning)] font-semibold">{row.halfDays} Half</span>}
                              {(!row.lateDays && !row.halfDays) && <span className="text-[var(--an-report-muted)]">—</span>}
                            </td>
                            <td className="px-3.5 py-2.5">
                              <div className="flex items-center gap-2">
                                <div className="flex-1 h-1.5 bg-[var(--border-light)] rounded-full overflow-hidden">
                                  <div
                                    className={`h-full rounded-full ${row.attendanceRate >= 80 ? 'bg-[var(--an-report-success)]' : row.attendanceRate >= 50 ? 'bg-[var(--an-report-info)]' : row.attendanceRate > 0 ? 'bg-[var(--an-report-warning)]' : 'bg-[var(--an-report-danger)]'}`}
                                    style={{ width: `${row.attendanceRate || 0}%` }}
                                  />
                                </div>
                                <span className="text-[11px] font-bold text-[var(--an-report-muted)] w-8 text-right">
                                  {row.attendanceRate || 0}%
                                </span>
                              </div>
                            </td>
                            <td className="text-center px-3 py-2.5">
                              <span
                                className="an-report-status inline-block text-[0.7rem] font-bold px-2.5 py-0.5 rounded-full whitespace-nowrap"
                                style={{ '--an-status-color': row.statusColor }}
                              >
                                {row.statusLabel}
                              </span>
                            </td>
                          </>
                        ) : (
                          <>
                            <td className="text-center px-3 py-2.5 font-semibold text-[var(--text-primary)] whitespace-nowrap">
                              {formatTimeIST(row.inTime)}
                            </td>
                            <td className="text-center px-3 py-2.5 font-semibold text-[var(--an-report-muted)] whitespace-nowrap">
                              {formatTimeIST(row.outTime)}
                            </td>
                            <td className="text-center px-3 py-2.5 font-semibold tabular-nums text-[var(--text-primary)] whitespace-nowrap">
                              {formatWorkHours(row.workingMinutes)}
                            </td>
                            <td className="text-center px-3 py-2.5">
                              <span
                                className="an-report-status inline-block text-[0.7rem] font-bold px-2.5 py-0.5 rounded-full whitespace-nowrap"
                                style={{ '--an-status-color': row.statusColor }}
                              >
                                {row.statusLabel}
                              </span>
                            </td>
                          </>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </MobileTableView>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 🎯 TAB 6: LEAD DATA & PIPELINE DASHBOARD                                  */}
      {/* ========================================================================= */}
      {(activeTab === 'lead-data' || activeTab === 'pipeline') && (
        <div className="an-phase-body">
          {/* Header Action Banner */}
          <div className="flex justify-between items-center flex-wrap gap-3 md:gap-3.5 p-3 md:p-4.5 bg-[var(--bg-surface)] rounded-xl border border-[var(--border-light)] shadow-sm">
            <div>
              <h3 className="m-0 text-[15px] md:text-base font-bold flex items-center gap-2 text-[var(--text-primary)]">
                <Database size={18} className="text-[var(--accent-color)]" />
                Lead Data & Pipeline Analytics
              </h3>
              <div className="hidden md:block text-xs text-[var(--text-secondary)] mt-1">
                Total lead distribution across CRM sales stages, outreach touchpoints, and caller allocations
              </div>
            </div>

            <button
              onClick={() => onNavigateTab?.('leads')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--an-report-info-bg)] text-[var(--accent-color,#2563eb)] border border-[var(--accent-color,#2563eb)]/30 text-xs font-bold cursor-pointer hover:bg-[var(--an-report-info-bg)] transition-colors shadow-xs"
            >
              <span>Open Full Leads Database</span>
              <ArrowRight size={15} />
            </button>
          </div>

          {/* Quick Stats Grid */}
          <div className="an-phase-kpis max-md:grid-cols-2! max-md:gap-2! lux-stagger">
            {[
              { label: isAllTime ? 'Total Leads in CRM' : `Leads Active (${dateFilterLabel})`, value: kpis.total, color: '#3b82f6', icon: Database },
              { label: isAllTime ? 'Fresh / New Leads' : 'New Leads Created', value: kpis.newLeads, color: '#06b6d4', icon: Zap },
              { label: 'In Active Pipeline', value: kpis.inPipeline, color: '#8b5cf6', icon: Target },
              { label: isAllTime ? 'Follow-ups Pending' : 'Follow-ups in Period', value: kpis.followUps, color: '#f59e0b', icon: Clock },
              { label: isAllTime ? 'Deals Won / Converted' : 'Deals Won in Period', value: kpis.won, color: '#10b981', icon: CheckCircle2 },
              { label: `WhatsApp Sent (${dateFilterLabel})`, value: loading ? '…' : metrics.whatsappStats.period, color: '#25D366', icon: MessageSquare }
            ].map(card => {
              const Icon = card.icon;
              return (
                <div key={card.label} className="card an-card-hover p-2.5 md:p-3.5 flex flex-col gap-1 md:gap-1.5 rounded-xl border border-[var(--border-light)] bg-[var(--bg-surface)] shadow-sm">
                  <div className="flex justify-between items-center">
                    <span className="text-xs md:text-[11px] font-bold text-[var(--text-secondary)] uppercase tracking-wider">{card.label}</span>
                    <Icon size={14} style={{ color: phaseInk(card.color) }} />
                  </div>
                  <div className="text-xl md:text-2xl font-extrabold tabular-nums" style={{ color: phaseInk(card.color) }}>
                    {typeof card.value === 'number' ? card.value.toLocaleString('en-IN') : card.value}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Pipeline Stage & Sub-Stage Breakdown Interactive Grid */}
          <div className="card an-card-hover p-3 md:p-5 rounded-xl border border-[var(--border-light)] bg-[var(--bg-surface)] shadow-sm">
            <div className="flex justify-between items-center mb-3 md:mb-4 flex-wrap gap-2">
              <div>
                <h3 className="m-0 text-[15px] md:text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
                  <Layers size={18} className="text-[var(--accent-color)]" />
                  Pipeline Stage & Sub-Stage Breakdown
                </h3>
                <p className="hidden md:block mt-1 mb-0 text-xs text-[var(--text-secondary)]">
                  Click any stage card to jump directly to those filtered leads in the database.
                </p>
              </div>
              <span className="text-xs bg-[var(--th-bg)] px-2.5 py-1 rounded-lg border border-[var(--border-light)] text-[var(--text-secondary)] font-semibold">
                {filteredLeadsSync.length.toLocaleString('en-IN')} Total Filtered Leads
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-4 2xl:grid-cols-8 gap-2 md:gap-3.5">
              {detailedStageBreakdown.map(item => (
                <div
                  key={item.fullStage}
                  onClick={() => onNavigateTab?.('leads', null, item.fullStage)}
                  className="an-card-hover bg-[var(--bg-surface)] p-2.5 md:p-3.5 rounded-xl border cursor-pointer transition-all duration-150 flex flex-col"
                  style={{
                    borderColor: `${item.color}33`,
                    borderLeftWidth: '4px',
                    borderLeftColor: item.color
                  }}
                >
                  <div className="text-[11px] text-[var(--text-secondary)] font-bold uppercase tracking-wider">
                    {item.fullStage.split(' - ')[0]}
                  </div>
                  <div className="text-sm font-bold text-[var(--text-primary)] mt-1 min-h-[2.25rem] leading-snug line-clamp-2" title={item.shortName}>
                    {item.shortName}
                  </div>
                  <div className="flex justify-between items-baseline mt-2 gap-2">
                    <span className="text-xl font-extrabold tabular-nums" style={{ color: phaseInk(item.color) }}>{item.count.toLocaleString('en-IN')}</span>
                    <span className="text-xs font-semibold flex items-center gap-1 shrink-0" style={{ color: phaseInk(item.color) }}>
                      View <ArrowRight size={11} />
                    </span>
                  </div>

                  {/* Sub-stages count breakdown list */}
                  {item.substages && item.substages.length > 0 && (
                    <div className="mt-2.5 pt-2 border-t border-dashed border-[var(--border-light)] flex flex-col gap-1 max-h-28 overflow-y-auto">
                      {item.substages.slice(0, 4).map(sub => (
                        <div key={sub.label} className="flex justify-between items-center text-xs">
                          <span className="text-[var(--text-secondary)] truncate max-w-[75%]" title={sub.label}>
                            ↳ {sub.label}
                          </span>
                          <span className="font-bold bg-[var(--th-bg)] px-1.5 py-0.5 rounded text-[10px] border border-[var(--border-light)]" style={{ color: phaseInk(item.color) }}>
                            {sub.count}
                          </span>
                        </div>
                      ))}
                      {item.substages.length > 4 && (
                        <div className="text-[10px] text-[var(--text-secondary)] text-right italic">
                          +{item.substages.length - 4} more
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Stage Funnel Table & Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="card an-card-hover p-5 lg:col-span-2 rounded-xl border border-[var(--border-light)] bg-[var(--bg-surface)] shadow-sm">
              <div className="flex justify-between items-center mb-4">
                <h3 className="m-0 text-sm font-bold text-[var(--text-primary)]">Sales Pipeline Stage Distribution</h3>
                <span className="text-xs text-[var(--text-secondary)]">{filteredLeadsSync.length.toLocaleString('en-IN')} Leads in View</span>
              </div>
              <AnalyticsStageChart
                data={stageData}
                height={260}
                colored
                onBarClick={(bar) => {
                  if (bar?.fullStage) onNavigateTab?.('leads', null, bar.fullStage);
                }}
              />
            </div>

            <div className="card an-card-hover p-5 flex flex-col gap-3.5 rounded-xl border border-[var(--border-light)] bg-[var(--bg-surface)] shadow-sm">
              <h3 className="m-0 text-sm font-bold text-[var(--text-primary)]">Outreach & Messaging Metrics</h3>
              <div className="flex flex-col gap-2.5">
                <div className="p-3.5 rounded-lg bg-[var(--th-bg)] border border-[var(--border-light)]">
                  <div className="text-xs text-[var(--text-secondary)] font-semibold">WhatsApp Messages Sent ({dateFilterLabel})</div>
                  <div className="text-2xl font-extrabold tabular-nums text-[var(--an-report-success)] my-1">
                    {loading ? '…' : metrics.whatsappStats.period.toLocaleString('en-IN')}
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)]">
                    Total All Time: {metrics.whatsappStats.total.toLocaleString('en-IN')}
                  </div>
                </div>

                <div className="p-3.5 rounded-lg bg-[var(--th-bg)] border border-[var(--border-light)]">
                  <div className="text-xs text-[var(--text-secondary)] font-semibold">Pipeline Conversion Health</div>
                  <div className="text-2xl font-extrabold tabular-nums text-[var(--an-report-info)] my-1">
                    {kpis.total > 0 ? `${((kpis.won / kpis.total) * 100).toFixed(2)}%` : '0%'}
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)]">
                    {kpis.won} Won out of {kpis.total.toLocaleString('en-IN')} total leads
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Lead Source Breakdown Cards */}
          {sourceBreakdown.length > 0 && (
            <div className="card an-card-hover p-5 flex flex-col gap-3.5 rounded-xl border border-[var(--border-light)] bg-[var(--bg-surface)] shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="m-0 flex items-center gap-1.5 text-base font-bold text-[var(--text-primary)]">
                    <Filter size={16} className="text-[var(--accent-color)]" />
                    Lead Acquisition Sources Breakdown
                  </h3>
                  <div className="mt-0.5 text-xs text-[var(--text-secondary)]">
                    Origin channel distribution across active leads
                  </div>
                </div>
                <span className="text-xs font-medium text-[var(--text-secondary)] tabular-nums">
                  {sourceBreakdown.length} Sources Tracked
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
                {sourceBreakdown.map((src) => {
                  const share = kpis.total > 0 ? Math.round((src.count / kpis.total) * 100) : 0;
                  return (
                    <div
                      key={src.name}
                      className="p-3 rounded-lg bg-[var(--th-bg)] border border-[var(--border-light)] flex flex-col gap-1"
                    >
                      <div className="text-xs font-semibold text-[var(--text-primary)] truncate" title={src.name}>
                        {src.name}
                      </div>
                      <div className="flex justify-between items-baseline mt-1">
                        <span className="text-lg font-extrabold text-[var(--accent-color)]">
                          {src.count.toLocaleString('en-IN')}
                        </span>
                        <span className="text-[11px] font-bold text-[var(--text-secondary)] bg-[var(--bg-surface)] px-1.5 py-0.5 rounded border border-[var(--border-light)]">
                          {share}%
                        </span>
                      </div>
                      <div className="an-exec-leader-bar mt-1">
                        <span style={{ width: `${Math.max(3, share)}%`, backgroundColor: 'var(--an-report-accent)' }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Team Member Lead & Stage-Wise Breakdown Matrix (Stages 1 – 7) */}
          <div className="card an-card-hover p-5 flex flex-col gap-3.5 rounded-xl border border-[var(--border-light)] bg-[var(--bg-surface)] shadow-sm">
            <div className="flex justify-between items-center flex-wrap gap-2.5">
              <div>
                <h3 className="m-0 text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
                  <Users size={17} className="text-[var(--accent-color)]" />
                  Team Member Lead & Stage-Wise Breakdown Matrix
                </h3>
                <div className="hidden md:block text-xs text-[var(--text-secondary)] mt-0.5">
                  Live distribution of leads across Stages 1 to 8 and operational performance per representative ({isAllTime ? 'All Time Portfolio' : `Active in ${dateFilterLabel}`})
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
                <div className="relative w-full sm:w-48">
                  <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-secondary)] pointer-events-none" />
                  <input
                    type="text"
                    aria-label="Filter lead representatives"
                    placeholder="Filter representative..."
                    value={leadBreakdownSearch}
                    onChange={(e) => setLeadBreakdownSearch(e.target.value)}
                    className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-[var(--border-light)] bg-[var(--th-bg)] text-[var(--text-primary)] text-xs outline-none focus:ring-1 focus:ring-[var(--accent-color)]"
                  />
                </div>

                <div className="an-phase-filters inline-flex max-md:flex-nowrap! max-md:overflow-x-auto no-scrollbar max-md:w-full rounded-lg border border-[var(--border-light)] overflow-hidden" role="group" aria-label="Filter lead representatives by activity">
                  {[
                    { id: 'ALL', label: 'All Reps' },
                    { id: 'WITH_LEADS', label: 'With Leads' },
                    { id: 'TOP_PERFORMERS', label: 'Touch Rate >50%' }
                  ].map(f => (
                    <button
                      key={f.id}
                      type="button"
                      aria-pressed={leadBreakdownFilter === f.id}
                      onClick={() => setLeadBreakdownFilter(f.id)}
                      className={`px-2.5 py-1 text-xs font-bold border-0 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                        leadBreakdownFilter === f.id
                          ? 'bg-blue-500/15 text-[var(--accent-color,#2563eb)] shadow-xs'
                          : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <button
                  onClick={() => onNavigateTab?.('leads')}
                  className="text-xs font-semibold text-[var(--accent-color)] bg-transparent border-0 cursor-pointer flex items-center gap-1 hover:underline"
                >
                  Go to Leads Table <ArrowRight size={12} />
                </button>
              </div>
            </div>

            <AnalyticsPhaseTable table={PHASE31_TABLES.leads} rows={filteredLeadMatrixData}
              resetKey={JSON.stringify([phaseScopeKey, leadBreakdownFilter, leadBreakdownSearch])}
              empty={phaseLoading ? 'Loading lead activity…' : 'No representatives found matching the selected filter.'}
              renderRow={(row, idx) => {
                const contactRate = row.contactRate !== undefined ? row.contactRate : (row.leadsAssigned > 0 ? Math.round((row.leadsTouched / row.leadsAssigned) * 100) : 0);
                return (
                  <tr key={row.empEmail || idx} className="border-b border-[var(--border-light)] hover:bg-[var(--th-bg)] transition-colors">
                    <td className="px-3 py-2 font-semibold text-[var(--text-primary)] border-r border-[var(--border-light)]">
                      {row.empName}
                    </td>
                    <td className="px-3 py-2 text-[var(--text-secondary)] border-r border-[var(--border-light)]">
                      {row.department || 'Sales & Telecalling'}
                    </td>
                    {[1, 2, 3, 4, 5, 6, 7, 8].map(stNum => {
                      const count = isAllTime
                        ? (row.assignedStageBreakdown?.[stNum] ?? 0)
                        : (row.stageBreakdown?.[stNum] ?? 0);
                      const colors = ['#3b82f6', '#06b6d4', '#8b5cf6', '#f59e0b', '#ec4899', '#10b981', '#6366f1', '#0d9488'];
                      const colColor = colors[stNum - 1];
                      return (
                        <td
                          key={stNum}
                          className="px-2 py-2 text-center text-xs border-r border-[var(--border-light)]"
                          style={{
                            fontWeight: count > 0 ? 700 : 400,
                            color: count > 0 ? phaseInk(colColor) : 'var(--an-report-muted)',
                            backgroundColor: count > 0 ? `${colColor}0D` : 'transparent'
                          }}
                        >
                          {count > 0 ? count : '—'}
                        </td>
                      );
                    })}
                    <td className="px-3 py-2 text-right font-bold tabular-nums text-[var(--an-report-info)] border-r border-[var(--border-light)]">
                      {row.leadsAssigned.toLocaleString('en-IN')}
                    </td>
                    <td className="px-3 py-2 text-right font-bold tabular-nums text-[var(--an-report-success)] border-r border-[var(--border-light)]">
                      {row.leadsAssigned > 0 ? row.leadsTouched.toLocaleString('en-IN') : '—'}
                    </td>
                    <td className={`px-3 py-2 text-right font-bold border-r border-[var(--border-light)] ${contactRate >= 70 ? 'text-[var(--an-report-success)]' : contactRate >= 40 ? 'text-[var(--an-report-warning)]' : 'text-[var(--an-report-danger)]'}`}>
                      {row.leadsAssigned > 0 ? `${contactRate}%` : '—'}
                    </td>
                    <td className="px-3 py-2 text-center">
                      {row.leadsAssigned > 0 ? (
                        <span className="an-phase-badge an-report-status"
                          data-an-tone={(row.outreachScore ?? 0) >= 20 ? 'success' : (row.outreachScore ?? 0) >= 12 ? 'warning' : 'danger'}>
                          {row.outreachScore ?? 0} / 30 pts
                        </span>
                      ) : (
                        <span className="text-[var(--text-secondary)] text-xs">—</span>
                      )}
                    </td>
                  </tr>
                );
              }}
            />
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 🧑‍💼 TAB 7: RECRUITER & TALENT ACQUISITION HUB                             */}
      {/* ========================================================================= */}
      {activeTab === 'recruiter' && (
        <div className="flex flex-col gap-5">
          {/* Header Action Banner */}
          <div className="flex justify-between items-center flex-wrap gap-3 md:gap-3.5 p-3 md:p-4.5 bg-[var(--bg-surface)] rounded-xl border border-[var(--border-light)] shadow-sm">
            <div>
              <h3 className="m-0 text-[15px] md:text-base font-bold flex items-center gap-2 text-[var(--text-primary)]">
                <Briefcase size={18} className="text-[var(--an-report-accent)]" />
                Recruitment & Talent Acquisition Hub
              </h3>
              <div className="hidden md:block text-xs text-[var(--an-report-muted)] mt-1">
                Live job requisitions, candidate pipeline tracking & multi-stage interview progress
              </div>
            </div>

            <button
              onClick={() => onNavigateTab?.('recruiter')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--an-report-info-bg)] text-[var(--an-report-accent)] border border-[var(--accent-color,#2563eb)]/30 text-xs font-bold cursor-pointer hover:bg-[var(--an-report-info-bg)] transition-colors shadow-xs"
            >
              <span>Open Full Recruiter Module</span>
              <ArrowRight size={15} />
            </button>
          </div>

          {/* Top KPI Metric Cards */}
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-2 md:gap-3.5 lux-stagger">
            <div className="card an-card-hover p-2.5 md:p-4 border-l-4 border-[var(--an-report-info)] rounded-xl bg-[var(--bg-surface)] border-t border-r border-b border-[var(--border-light)] shadow-sm">
              <div className="text-xs md:text-[0.72rem] font-bold text-[var(--an-report-muted)] uppercase tracking-wider">Open Positions</div>
              <div className="text-xl md:text-3xl font-extrabold tabular-nums text-[var(--an-report-info)] my-1">
                {scopedRecruitment.openPositions}
              </div>
              <div className="text-xs text-[var(--an-report-muted)]">
                {scopedRecruitment.totalVacancies} Total vacancies
              </div>
            </div>

            <div className="card an-card-hover p-2.5 md:p-4 border-l-4 border-[var(--an-report-violet)] rounded-xl bg-[var(--bg-surface)] border-t border-r border-b border-[var(--border-light)] shadow-sm">
              <div className="text-xs md:text-[0.72rem] font-bold text-[var(--an-report-muted)] uppercase tracking-wider">Total Candidates</div>
              <div className="text-xl md:text-3xl font-extrabold tabular-nums text-[var(--an-report-violet)] my-1">
                {scopedRecruitment.totalCandidates}
              </div>
              <div className="text-xs text-[var(--an-report-muted)]">
                {scopedRecruitment.newInPeriod} In period ({dateFilterLabel})
              </div>
            </div>

            <div className="card an-card-hover p-2.5 md:p-4 border-l-4 border-[var(--an-report-violet)] rounded-xl bg-[var(--bg-surface)] border-t border-r border-b border-[var(--border-light)] shadow-sm">
              <div className="text-xs md:text-[0.72rem] font-bold text-[var(--an-report-muted)] uppercase tracking-wider">In Interview</div>
              <div className="text-xl md:text-3xl font-extrabold tabular-nums text-[var(--an-report-violet)] my-1">
                {scopedRecruitment.inInterview}
              </div>
              <div className="text-xs text-[var(--an-report-muted)]">
                Stages S03 & Scheduling
              </div>
            </div>

            <div className="card an-card-hover p-2.5 md:p-4 border-l-4 border-[var(--an-report-success)] rounded-xl bg-[var(--bg-surface)] border-t border-r border-b border-[var(--border-light)] shadow-sm">
              <div className="text-xs md:text-[0.72rem] font-bold text-[var(--an-report-muted)] uppercase tracking-wider">Shortlisted</div>
              <div className="text-xl md:text-3xl font-extrabold tabular-nums text-[var(--an-report-success)] my-1">
                {scopedRecruitment.shortlisted}
              </div>
              <div className="text-xs text-[var(--an-report-muted)]">
                Stage S07 Qualified
              </div>
            </div>

            <div className="card an-card-hover p-2.5 md:p-4 border-l-4 border-[var(--an-report-success)] rounded-xl bg-[var(--bg-surface)] border-t border-r border-b border-[var(--border-light)] shadow-sm max-md:col-span-2">
              <div className="text-xs md:text-[0.72rem] font-bold text-[var(--an-report-muted)] uppercase tracking-wider">Offers & Joined</div>
              <div className="text-xl md:text-3xl font-extrabold tabular-nums text-[var(--an-report-success)] my-1">
                {scopedRecruitment.hired}
              </div>
              <div className="text-xs text-[var(--an-report-muted)]">
                LOI Accepted & Joined
              </div>
            </div>
          </div>

          {/* Visual Hiring Funnel Progress Strip */}
          {(() => {
            const base = Math.max(1, scopedRecruitment.activePipeline || scopedRecruitment.totalCandidates || 1);
            const steps = [
              { label: 'Active Pipeline', count: scopedRecruitment.activePipeline, color: '#7c3aed' },
              { label: 'In Interview', count: scopedRecruitment.activeInInterview, color: '#2563eb' },
              { label: 'Shortlisted', count: scopedRecruitment.activeShortlisted, color: '#0891b2' },
              { label: 'Offers & Joined', count: scopedRecruitment.activeHired, color: '#059669' },
            ];
            return (
              <div className="card p-3.5 rounded-xl border border-[var(--spc-view-border)] bg-[var(--spc-view-surface)] grid grid-cols-2 lg:grid-cols-4 gap-3">
                {steps.map(step => {
                  const pct = Math.min(100, Math.round(((step.count || 0) / base) * 100));
                  return (
                    <div key={step.label} className="flex flex-col gap-1.5">
                      <div className="flex justify-between items-center text-xs">
                        <span className="font-semibold text-[var(--an-report-muted)]">{step.label}</span>
                        <strong className="tabular-nums" style={{ color: phaseInk(step.color) }}>{step.count || 0} ({pct}%)</strong>
                      </div>
                      <div className="an-exec-seg-bar">
                        <span style={{ width: `${pct}%`, backgroundColor: step.color }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })()}

          {/* Active Positions Table */}
          <div className="card p-0 overflow-hidden rounded-xl border border-[var(--border-light)] bg-[var(--bg-surface)] shadow-sm">
            <div className="px-4 py-3 border-b border-[var(--border-light)] bg-[var(--th-bg)] flex justify-between items-center flex-wrap gap-2">
              <div>
                <h4 className="m-0 text-sm font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                  <Briefcase size={15} className="text-[var(--an-report-accent)]" />
                  Active Job Positions ({scopedRecruitment.positions.length})
                </h4>
                <span className="hidden md:block text-xs text-[var(--an-report-muted)]">
                  Current open requisitions and department headcount requirements
                </span>
              </div>

              <button
                onClick={() => onNavigateTab?.('recruiter')}
                className="flex items-center gap-1.5 text-xs font-semibold text-[var(--an-report-accent)] bg-transparent border-0 cursor-pointer p-0 hover:underline"
              >
                <span>Manage in Recruiter</span>
                <ExternalLink size={12} />
              </button>
            </div>

            {scopedRecruitment.positions.length === 0 ? (
              <div className="p-10 text-center text-xs text-[var(--an-report-muted)]">
                No job positions match the selected filter.
              </div>
            ) : (
              <div className="overflow-auto max-h-[calc(100vh-280px)] an-report-table-scroll w-full relative">
                <MobileTableView id="AnalyticsDashboard-8" hideToggle>
                  <table className="w-full min-w-[880px] border-separate border-spacing-0 text-xs">
                    <thead className="sticky top-0 z-10 bg-[var(--th-bg)] shadow-[0_1px_0_var(--border-light)]">
                      <tr className="bg-[var(--th-bg)]">
                        <th className="sticky top-0 z-10 bg-[var(--th-bg)] shadow-[0_1px_0_var(--border-light)] text-left px-3.5 py-2.5 text-[var(--an-report-muted)] font-semibold text-[0.72rem] whitespace-nowrap">Job Title</th>
                        <th className="sticky top-0 z-10 bg-[var(--th-bg)] shadow-[0_1px_0_var(--border-light)] text-left px-3.5 py-2.5 text-[var(--an-report-muted)] font-semibold text-[0.72rem] whitespace-nowrap">Department</th>
                        <th className="sticky top-0 z-10 bg-[var(--th-bg)] shadow-[0_1px_0_var(--border-light)] text-center px-3 py-2.5 text-[var(--an-report-muted)] font-semibold text-[0.72rem] whitespace-nowrap min-w-[84px]">Openings</th>
                        <th className="sticky top-0 z-10 bg-[var(--th-bg)] shadow-[0_1px_0_var(--border-light)] text-left px-3.5 py-2.5 text-[var(--an-report-muted)] font-semibold text-[0.72rem] whitespace-nowrap">Recruiter Assigned</th>
                        <th className="sticky top-0 z-10 bg-[var(--th-bg)] shadow-[0_1px_0_var(--border-light)] text-left px-3.5 py-2.5 text-[var(--an-report-muted)] font-semibold text-[0.72rem] whitespace-nowrap">Salary Range</th>
                        <th className="sticky top-0 z-10 bg-[var(--th-bg)] shadow-[0_1px_0_var(--border-light)] text-left px-3.5 py-2.5 text-[var(--an-report-muted)] font-semibold text-[0.72rem] whitespace-nowrap">Target Deadline</th>
                        <th className="sticky top-0 z-10 bg-[var(--th-bg)] shadow-[0_1px_0_var(--border-light)] text-center px-3.5 py-2.5 text-[var(--an-report-muted)] font-semibold text-[0.72rem] whitespace-nowrap">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {scopedRecruitment.positions.map((pos, idx) => {
                        const isClosed = pos.status === 'CLOSED' || pos.status === 'S12';
                        return (
                          <tr key={pos.id || idx} className="border-b border-[var(--border-light)] hover:bg-[var(--th-bg)] transition-colors">
                            <td className="px-3.5 py-2.5">
                              <div className="font-bold text-[var(--text-primary)]">{pos.title}</div>
                              <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                                <span className="text-[0.68rem] text-[var(--an-report-muted)] font-mono">
                                  {pos.id?.substring(0, 8) ? `POS-${pos.id.substring(0, 8).toUpperCase()}` : ''}
                                </span>
                                {pos.workspace_branch_code && (
                                  <span
                                    className="text-[0.65rem] font-bold px-1.5 py-0.5 rounded bg-[var(--an-report-info-bg)] text-[var(--an-report-accent)]"
                                    title={`Tenant: ${pos.workspace_tenant_code || 'TNT00002'} | Branch: ${pos.workspace_branch_code}`}
                                  >
                                    {pos.workspace_branch_code} ({pos.workspace_company || 'NSMLR'})
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-3.5 py-2.5">
                              <span className="inline-block px-2 py-0.5 rounded bg-[var(--th-bg)] text-[0.73rem] font-semibold text-[var(--text-primary)]">
                                {pos.department || 'General'}
                              </span>
                            </td>
                            <td className="text-center px-3 py-2.5 font-bold">
                              <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[var(--an-report-info-bg)] text-[var(--an-report-info)]  border border-[var(--an-report-info-line)] text-xs font-bold">
                                {pos.openings || 1}
                              </span>
                            </td>
                            <td className="px-3.5 py-2.5 text-[var(--an-report-muted)] text-xs">
                              {pos.recruiter_assigned || 'Unassigned'}
                            </td>
                            <td className="px-3.5 py-2.5 text-xs">
                              {pos.salary_min || pos.salary_max ? (
                                <span>
                                  {pos.salary_min ? `₹${Number(pos.salary_min).toLocaleString('en-IN')}` : ''}
                                  {pos.salary_min && pos.salary_max ? ' - ' : ''}
                                  {pos.salary_max ? `₹${Number(pos.salary_max).toLocaleString('en-IN')}` : ''}
                                </span>
                              ) : (
                                <span className="text-[var(--an-report-muted)]">Best in industry</span>
                              )}
                            </td>
                            <td className="px-3.5 py-2.5 text-xs text-[var(--an-report-muted)]">
                              {pos.deadline_date ? new Date(pos.deadline_date).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' }) : '—'}
                            </td>
                            <td className="text-center px-3.5 py-2.5">
                              <span className={`inline-block px-2.5 py-0.5 rounded-full text-[0.72rem] font-bold whitespace-nowrap border ${
                                isClosed
                                  ? 'bg-[var(--an-report-danger-bg)] text-[var(--an-report-danger)]  border-[var(--an-report-danger-line)]'
                                  : 'bg-[var(--an-report-success-bg)] text-[var(--an-report-success)]  border-[var(--an-report-success-line)]'
                              }`}>
                                {isClosed ? 'Closed' : 'Active Requisition'}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </MobileTableView>
              </div>
            )}
          </div>

          {/* Candidates Pipeline Table */}
          <div className="card p-0 overflow-hidden rounded-xl border border-[var(--border-light)] bg-[var(--bg-surface)] shadow-sm">
            <div className="px-4 py-3 border-b border-[var(--border-light)] bg-[var(--th-bg)] flex justify-between items-center flex-wrap gap-2.5">
              <div>
                <h4 className="m-0 text-sm font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                  <Users size={15} className="text-[var(--an-report-accent)]" />
                  Candidate Talent Pipeline ({filteredCandidatesList.length})
                </h4>
                <span className="hidden md:block text-xs text-[var(--an-report-muted)]">
                  Screening, evaluation stages & hiring decisions
                </span>
              </div>

              {/* Filters & Search Toolbar */}
              <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
                <div className="relative w-full sm:w-64 md:w-72">
                  <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--an-report-muted)] pointer-events-none" />
                  <input
                    type="text"
                    placeholder="Search candidate, role, phone..."
                    value={recruiterSearch}
                    onChange={(e) => setRecruiterSearch(e.target.value)}
                    className="w-full pl-8 pr-7 py-1.5 text-xs rounded-md border border-[var(--border-light)] bg-[var(--bg-primary)] text-[var(--text-primary)] outline-none focus:ring-1 focus:ring-[var(--accent-color)]"
                  />
                  {recruiterSearch && (
                    <button
                      onClick={() => setRecruiterSearch('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 bg-transparent border-0 cursor-pointer text-[var(--an-report-muted)] text-xs hover:text-[var(--text-primary)]"
                    >
                      ×
                    </button>
                  )}
                </div>

                <select
                  value={recruiterFilter}
                  onChange={(e) => setRecruiterFilter(e.target.value)}
                  className="w-full sm:w-auto px-2.5 py-1.5 text-xs rounded-md border border-[var(--border-light)] bg-[var(--bg-primary)] text-[var(--text-primary)] outline-none focus:ring-1 focus:ring-[var(--accent-color)]"
                >
                  <option value="ALL">All Stages ({scopedRecruitment.totalCandidates})</option>
                  <option value="INTERVIEW">In Interview ({scopedRecruitment.inInterview})</option>
                  <option value="SHORTLISTED">Shortlisted ({scopedRecruitment.shortlisted})</option>
                  <option value="HIRED">Offers & Joined ({scopedRecruitment.hired})</option>
                  <option value="REJECTED">Dropped / Rejected ({scopedRecruitment.rejected})</option>
                  <option value="S00">Stage S00 (Unassigned)</option>
                  <option value="S01">Stage S01 (Requisition)</option>
                  <option value="S02">Stage S02 (Screening)</option>
                  <option value="S03">Stage S03 (Interview)</option>
                  <option value="S04">Stage S04 (Skill Test)</option>
                  <option value="S05">Stage S05 (ED Approval)</option>
                  <option value="S06">Stage S06 (Salary Neg.)</option>
                  <option value="S07">Stage S07 (Shortlisted)</option>
                  <option value="S08">Stage S08 (LOI Offered)</option>
                  <option value="S09">Stage S09 (Joined)</option>
                  <option value="S10">Stage S10 (Onboarding/Docs)</option>
                  <option value="S11">Stage S11 (Confirmation)</option>
                  <option value="S12">Stage S12 (Closed/Archived)</option>
                </select>
              </div>
            </div>

            {filteredCandidatesList.length === 0 ? (
              <div className="p-10 text-center text-xs text-[var(--an-report-muted)]">
                {recruiterSearch || recruiterFilter !== 'ALL' ? 'No candidates match your search or filter.' : 'No candidates in the pipeline.'}
              </div>
            ) : (
              <div className="overflow-auto max-h-[calc(100vh-280px)] an-report-table-scroll w-full relative">
                <MobileTableView id="AnalyticsDashboard-9" hideToggle>
                  <table className="w-full min-w-[980px] border-separate border-spacing-0 text-xs">
                    <thead className="sticky top-0 z-10 bg-[var(--th-bg)] shadow-[0_1px_0_var(--border-light)]">
                      <tr className="bg-[var(--th-bg)]">
                        <th className="sticky top-0 z-10 bg-[var(--th-bg)] shadow-[0_1px_0_var(--border-light)] text-left px-3.5 py-2.5 text-[var(--an-report-muted)] font-semibold text-[0.72rem] whitespace-nowrap">Candidate</th>
                        <th className="sticky top-0 z-10 bg-[var(--th-bg)] shadow-[0_1px_0_var(--border-light)] text-left px-3.5 py-2.5 text-[var(--an-report-muted)] font-semibold text-[0.72rem] whitespace-nowrap">Target Position</th>
                        <th className="sticky top-0 z-10 bg-[var(--th-bg)] shadow-[0_1px_0_var(--border-light)] text-left px-3.5 py-2.5 text-[var(--an-report-muted)] font-semibold text-[0.72rem] whitespace-nowrap">Pipeline Stage</th>
                        <th className="sticky top-0 z-10 bg-[var(--th-bg)] shadow-[0_1px_0_var(--border-light)] text-left px-3.5 py-2.5 text-[var(--an-report-muted)] font-semibold text-[0.72rem] whitespace-nowrap">Current Status</th>
                        <th className="sticky top-0 z-10 bg-[var(--th-bg)] shadow-[0_1px_0_var(--border-light)] text-left px-3.5 py-2.5 text-[var(--an-report-muted)] font-semibold text-[0.72rem] whitespace-nowrap">Contact Info</th>
                        <th className="sticky top-0 z-10 bg-[var(--th-bg)] shadow-[0_1px_0_var(--border-light)] text-left px-3.5 py-2.5 text-[var(--an-report-muted)] font-semibold text-[0.72rem] whitespace-nowrap min-w-[112px]">Applied Date</th>
                        <th className="sticky top-0 z-10 bg-[var(--th-bg)] shadow-[0_1px_0_var(--border-light)] text-center px-3.5 py-2.5 text-[var(--an-report-muted)] font-semibold text-[0.72rem] whitespace-nowrap">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredCandidatesList.map((cand, idx) => {
                        const badge = getStageBadgeInfo(cand.current_stage, cand.candidate_status);
                        const isJoined = (cand.candidate_status || '').toLowerCase().includes('joined') || cand.current_stage === 'S09';
                        const isRejected = (cand.candidate_status || '').toLowerCase().includes('reject') || (cand.candidate_status || '').toLowerCase().includes('dropped');
                        return (
                          <tr key={cand.id || idx} className="border-b border-[var(--border-light)] hover:bg-[var(--th-bg)] transition-colors">
                            <td className="px-3.5 py-2.5">
                              <div className="font-bold text-[var(--text-primary)]">{cand.name}</div>
                              <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                                {cand.candidate_code && (
                                  <span className="text-[0.68rem] text-[var(--an-report-muted)] font-mono">
                                    {cand.candidate_code}
                                  </span>
                                )}
                                {cand.workspace_tenant_code && (
                                  <span
                                    className="text-[0.63rem] font-bold px-1 py-0.5 rounded bg-[var(--th-bg)] text-[var(--an-report-muted)]"
                                    title={`Tenant Code: ${cand.workspace_tenant_code}`}
                                  >
                                    {cand.workspace_tenant_code}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-3.5 py-2.5">
                              <div className="font-semibold text-[var(--text-primary)] text-xs">
                                {cand.recruitment_positions?.title || 'General Position'}
                              </div>
                              <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                                <span className="text-[0.7rem] text-[var(--an-report-muted)]">
                                  {cand.recruitment_positions?.department || '—'}
                                </span>
                                {cand.workspace_branch_code && (
                                  <span
                                    className="text-[0.65rem] font-bold px-1.5 py-0.5 rounded bg-[var(--an-report-violet-bg)] text-[var(--an-report-violet)] "
                                    title={`Branch: ${cand.workspace_branch_code} | Company: ${cand.workspace_company || 'NSMLR'}`}
                                  >
                                    {cand.workspace_branch_code} ({cand.workspace_company || 'NSMLR'})
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-3.5 py-2.5">
                              <span
                                className="an-report-status inline-block px-2.5 py-0.5 rounded-full text-[0.72rem] font-bold"
                                style={{ '--an-status-color': badge.color }}
                              >
                                {badge.label}
                              </span>
                            </td>
                            <td className="px-3.5 py-2.5">
                              <span className={`inline-block px-2.5 py-0.5 rounded text-[0.73rem] font-semibold border ${
                                isJoined
                                  ? 'bg-[var(--an-report-success-bg)] text-[var(--an-report-success)]  border-[var(--an-report-success-line)]'
                                  : isRejected
                                    ? 'bg-[var(--an-report-danger-bg)] text-[var(--an-report-danger)]  border-[var(--an-report-danger-line)]'
                                    : 'bg-[var(--th-bg)] text-[var(--text-primary)] border-[var(--border-light)]'
                              }`}>
                                {cand.candidate_status || 'Under Review'}
                              </span>
                            </td>
                            <td className="px-3.5 py-2.5 text-xs text-[var(--an-report-muted)]">
                              {cand.phone && <div className="flex items-center gap-1"><Phone size={11} /> {cand.phone}</div>}
                              {cand.email && <div className="flex items-center gap-1"><Mail size={11} /> {cand.email}</div>}
                            </td>
                            <td className="px-3.5 py-2.5 text-xs text-[var(--an-report-muted)]">
                              {cand.created_at ? new Date(cand.created_at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' }) : '—'}
                            </td>
                            <td className="text-center px-3.5 py-2.5">
                              <div className="inline-flex items-center gap-1.5">
                                {cand.resume_url && (
                                  <a
                                    href={cand.resume_url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title="View Resume"
                                    className="inline-flex items-center justify-center px-2 py-1 rounded-md border border-[var(--border-light)] bg-[var(--bg-surface)] text-[var(--an-report-accent)] no-underline text-xs font-semibold hover:opacity-80"
                                  >
                                    <FileText size={12} className="mr-1" />
                                    Resume
                                  </a>
                                )}
                                <button
                                  onClick={() => onNavigateTab?.('recruiter')}
                                  title="Open in Recruiter module"
                                  className="inline-flex items-center justify-center px-2 py-1 rounded-md border border-[var(--border-light)] bg-[var(--bg-primary)] text-[var(--text-primary)] cursor-pointer text-xs font-semibold hover:bg-[var(--th-bg)]"
                                >
                                  <span>View</span>
                                  <ArrowRight size={11} className="ml-1" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </MobileTableView>
              </div>
            )}
          </div>
        </div>
      )}

    </div>
  );
}
