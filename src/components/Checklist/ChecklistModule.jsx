'use client';

import MobileTableView, { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import tileStyles from '@/components/common/MobileTableView.module.css';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import React, { useState, useEffect, useMemo } from 'react';
import {
  CheckCircle2, AlertCircle, Clock, Calendar, CheckSquare, Plus,
  Trash2, Edit3, ShieldCheck, Filter, Search, RefreshCw, Eye,
  Sparkles, Check, ChevronRight, ChevronLeft, X, AlertTriangle, FileSpreadsheet,
  Award, TrendingUp, HelpCircle, Layers, User, Building, ExternalLink, Lock, Copy,
  LayoutGrid, List
} from 'lucide-react';
import {
  FREQUENCIES_CONFIG,
  CHECKLIST_ITEM_TYPES,
  getCurrentPeriodKey,
  getHumanPeriodLabel,
  calculateChecklistCompletion,
  generateDefaultDailySlots,
  isDateHoliday,
  isDateSunday,
  formatDurationHuman,
  calculateDelayStatus,
  getISTDateParts,
  normalizeBufferMinutes,
  parseTimeToMinutes,
  minutesToTimeStr
} from '@/utils/checklistUtils';
import { getTenantAttendancePolicy } from '@/app/actions/attendance';
import {
  getChecklistTemplates,
  saveChecklistTemplate,
  deleteChecklistTemplate,
  setChecklistTemplateStatus,
  getEmployeeChecklistDashboard,
  submitChecklistResponse,
  verifyChecklistSubmission,
  getChecklistComplianceReport,
  getCompanyDepartmentsList
} from '@/app/actions/checklist';
import { getEmployeesMaster } from '@/app/actions/employee';
import { getReportingTeam } from '@/utils/reportingHierarchy';
import SearchableEmployeeSelect from '@/components/common/SearchableEmployeeSelect';
import DateRangePicker, { computeDateRange } from '@/components/common/DateRangePicker';
import { createClient } from '@/utils/supabase/client';
import { enqueueOfflineAction, canPerformOfflineAction, saveChecklistsLocally, getLocalChecklists, getPendingQueue } from '@/utils/offlineSync';
import { subscribeModuleDeepLink } from '@/utils/notificationDeepLink';
import useTableColumnResize, { ColumnResizer } from '@/utils/tableColumnResize';

const DEFAULT_MY_CHECKLIST_COL_WIDTHS = {
  sr: 60,
  title: 300,
  frequency: 200,
  period: 150,
  cutoff: 210,
  progress: 140,
  status: 160,
  action: 120
};

const DEFAULT_TEMPLATE_COL_WIDTHS = {
  sr: 60,
  title: 300,
  frequency: 180,
  timing: 200,
  assigned: 190,
  questions: 150,
  status: 120,
  actions: 140
};

const DEFAULT_LOGS_COL_WIDTHS = {
  sr: 60,
  employee: 220,
  checklist: 240,
  period: 150,
  submitted_at: 170,
  timing: 170,
  score: 110,
  verification: 150,
  action: 130
};

const generateSubmissionUUID = () => {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    try { return crypto.randomUUID(); } catch (e) {}
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
};

const isValidUUID = (str) => {
  return typeof str === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(str);
};

export default function ChecklistModule({
  userRole = 'agent',
  userId = '',
  userName = 'Employee',
  userEmail = '',
  moduleAccess = {},
  initialSubTab = 'dashboard',
  onSubTabChange = null,
  pendingSlotToOpen = null,
  onSlotOpened = null,
  userCompany = '',
  tenantId = null,
  isMasterAdmin = false
}) {
  const isAdmin = userRole === 'admin' || userRole === 'Admin';
  const isManager = isAdmin || userRole === 'manager' || userRole === 'hod' || moduleAccess?.checklist?.is_manager === true;

  // Multi-tenant effective tenant ID computation
  const effectiveTenantId = useMemo(() => {
    if (tenantId && isValidUUID(tenantId)) return tenantId;
    const lowerCompany = (userCompany || '').toLowerCase().trim();
    if (lowerCompany.includes('supuja')) {
      return '0a37b8e8-1c28-4e19-8891-951fc3f8f8af';
    }
    if (lowerCompany.includes('testing')) {
      return '922d3e72-6588-457f-a562-4f1bdbf10d98';
    }
    return '00000000-0000-0000-0000-000000000001';
  }, [tenantId, userCompany]);

  // Tabs: 'dashboard' | 'my_checklists' | 'templates' | 'compliance'
  const [activeTab, setActiveTab] = useState(initialSubTab || 'dashboard');
  const [selectedFrequency, setSelectedFrequency] = useState('ALL'); // Default to 'ALL' (All Checklists)
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [complianceTeamFilter, setComplianceTeamFilter] = useState('MY_TEAM'); // 'MY_TEAM' | 'ALL'
  const [templateStatusFilter, setTemplateStatusFilter] = useState('ALL'); // 'ALL' | 'ACTIVE' | 'INACTIVE'
  const [templateSearchQuery, setTemplateSearchQuery] = useState('');
  const [templatePage, setTemplatePage] = useState(1);
  const [templatePageSize, setTemplatePageSize] = useState(25);
  const [togglingStatusId, setTogglingStatusId] = useState(null);
  const [templateTableView, setTemplateTableView] = useTableViewPreference('Checklist/ChecklistModule-3');
  const [complianceTableView, setComplianceTableView] = useTableViewPreference('Checklist/ChecklistModule-4');

  // Sync activeTab when initialSubTab changes from parent
  useEffect(() => {
    if (initialSubTab) {
      setActiveTab(initialSubTab);
      if (initialSubTab === 'my_checklists') {
        setSelectedFrequency('ALL');
      }
    }
  }, [initialSubTab]);

  const handleTabChange = (tabId) => {
    setActiveTab(tabId);
    if (tabId === 'my_checklists') {
      setSelectedFrequency('ALL');
    }
    if (onSubTabChange) {
      onSubTabChange(tabId);
    }
  };

  // Performance Dashboard Filters & State
  const initialDashboardRange = useMemo(() => computeDateRange('today'), []);
  const [dashboardDatePreset, setDashboardDatePreset] = useState('today'); // 'today' | 'yesterday' | 'this_week' | 'last_week' | 'this_month' | 'last_month' | 'all' | 'custom'
  const [dashboardStartDate, setDashboardStartDate] = useState(initialDashboardRange.startDate);
  const [dashboardEndDate, setDashboardEndDate] = useState(initialDashboardRange.endDate);
  const [dashboardScope, setDashboardScope] = useState(isAdmin || isManager ? 'COMPANY_WIDE' : 'MY_PERFORMANCE'); // 'COMPANY_WIDE' | 'MY_TEAM' | 'MY_PERFORMANCE'
  const [dashboardDeptFilter, setDashboardDeptFilter] = useState('ALL');
  const [dashboardSearchEmployee, setDashboardSearchEmployee] = useState('');
  const [dashboardLeaderboardScoreFilter, setDashboardLeaderboardScoreFilter] = useState('ALL');

  // Compliance & Verification Filters & Pagination State
  const initialComplianceRange = useMemo(() => computeDateRange('today'), []);
  const [complianceDatePreset, setComplianceDatePreset] = useState('today'); // 'today' | 'yesterday' | 'this_week' | 'last_week' | 'this_month' | 'last_month' | 'all' | 'custom'
  const [complianceStartDate, setComplianceStartDate] = useState(initialComplianceRange.startDate);
  const [complianceEndDate, setComplianceEndDate] = useState(initialComplianceRange.endDate);
  const [complianceSearchQuery, setComplianceSearchQuery] = useState('');
  const [complianceStatusFilter, setComplianceStatusFilter] = useState('ALL'); // 'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED'
  const [complianceTimingFilter, setComplianceTimingFilter] = useState('ALL'); // 'ALL' | 'ON_TIME' | 'DELAYED'
  const [compliancePage, setCompliancePage] = useState(1);
  const [compliancePageSize, setCompliancePageSize] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const s = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}');
        if (s.defaultPageSize) return s.defaultPageSize === 'All' ? 100000 : parseInt(s.defaultPageSize, 10) || 25;
      } catch (e) {}
    }
    return 25;
  });

  const handleCompliancePresetChange = (preset) => {
    setComplianceDatePreset(preset);
    const range = computeDateRange(preset, complianceStartDate, complianceEndDate);
    setComplianceStartDate(range.startDate);
    setComplianceEndDate(range.endDate);
    setCompliancePage(1);
  };

  const handleComplianceDateRangeChange = ({ startDate, endDate, preset }) => {
    setComplianceDatePreset(preset || 'custom');
    setComplianceStartDate(startDate);
    setComplianceEndDate(endDate);
    setCompliancePage(1);
  };

  // View Mode for My Checklists: 'table' (default on desktop) | 'tiles' (default on mobile)
  const [myChecklistsViewMode, setMyChecklistsViewMode] = useState('table');

  // Column resizing hooks for Checklist tables
  const {
    columnWidths: myChecklistColWidths,
    isResizing: isMyChecklistResizing,
    handleMouseDown: handleMyChecklistResizeStart,
    handleTouchStart: handleMyChecklistTouchStart,
    handleDoubleClickReset: handleMyChecklistReset,
    getTableTotalWidth: getMyChecklistTotalWidth
  } = useTableColumnResize(DEFAULT_MY_CHECKLIST_COL_WIDTHS, 'checklist_execution_col_widths');

  const {
    columnWidths: templateColWidths,
    isResizing: isTemplateResizing,
    handleMouseDown: handleTemplateResizeStart,
    handleTouchStart: handleTemplateTouchStart,
    handleDoubleClickReset: handleTemplateReset,
    getTableTotalWidth: getTemplateTotalWidth
  } = useTableColumnResize(DEFAULT_TEMPLATE_COL_WIDTHS, 'checklist_templates_col_widths');

  const {
    columnWidths: logsColWidths,
    isResizing: isLogsResizing,
    handleMouseDown: handleLogsResizeStart,
    handleTouchStart: handleLogsTouchStart,
    handleDoubleClickReset: handleLogsReset,
    getTableTotalWidth: getLogsTotalWidth
  } = useTableColumnResize(DEFAULT_LOGS_COL_WIDTHS, 'checklist_logs_col_widths');

  // Auto-detect mobile devices to default to 'tiles' on mobile, keeping 'table' for desktop
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const isMobile = window.innerWidth < 768 || /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent || '');
      if (isMobile) {
        setMyChecklistsViewMode('tiles');
      } else {
        setMyChecklistsViewMode('table');
      }
    }
  }, []);

  // Date selection for My Checklists Dashboard (Defaults to Today)
  const todayDateStr = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }, []);

  const [dashboardDate, setDashboardDate] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });

  const isPastDate = dashboardDate < todayDateStr;
  const isFutureDate = dashboardDate > todayDateStr;
  const isToday = dashboardDate === todayDateStr;

  // Selected Status Box Filter for Checklist Execution Station
  // Default to 'OPEN_NOW' as requested by user
  const [dashboardStatusFilter, setDashboardStatusFilter] = useState('OPEN_NOW');

  const getStatusFilterLabel = (filterKey) => {
    switch (filterKey) {
      case 'OPEN_NOW': return 'Open Now (In Buffer Window)';
      case 'LATE_ALLOWED': return 'Late Allowed (Delayed)';
      case 'COMPLETED': return 'Completed';
      case 'UPCOMING': return 'Upcoming (Locked)';
      case 'EXPIRED': return 'Missed / Expired';
      default: return 'All Scheduled Slots';
    }
  };

  const handleShiftDate = (days) => {
    const cur = new Date(`${dashboardDate}T12:00:00`);
    cur.setDate(cur.getDate() + days);
    const nextStr = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}-${String(cur.getDate()).padStart(2, '0')}`;
    setDashboardDate(nextStr);
    if (nextStr === todayDateStr) {
      setDashboardStatusFilter('OPEN_NOW');
    } else {
      setDashboardStatusFilter('ALL');
    }
  };

  const handleSetToday = () => {
    setDashboardDate(todayDateStr);
    setDashboardStatusFilter('OPEN_NOW');
  };

  // Data states
  const [dashboardChecklists, setDashboardChecklists] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [complianceLogs, setComplianceLogs] = useState([]);
  const [employeesList, setEmployeesList] = useState([]);
  const [managedDepartments, setManagedDepartments] = useState([]);

  // Detect Subordinates who report to logged-in user as Primary, Secondary, or HOD
  const myReportingTeam = useMemo(() => {
    return getReportingTeam(employeesList, { email: userEmail, emp_name: userName });
  }, [employeesList, userEmail, userName]);

  const isReportingManager = myReportingTeam.length > 0;
  useEffect(() => {
    if (!userEmail) return;
    let active = true;
    let timer;
    const client = createClient();
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        try {
          const employees = await getEmployeesMaster(effectiveTenantId, userCompany);
          if (active && Array.isArray(employees)) setEmployeesList(employees);
        } catch (error) {
          console.warn('Reporting hierarchy refresh failed:', error.message);
        }
      }, 500);
    };
    const channel = client.channel(`checklist_reporting_hierarchy_${userEmail}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'user_roles' }, refresh)
      .subscribe();
    window.addEventListener('focus', refresh);
    return () => {
      active = false;
      clearTimeout(timer);
      client.removeChannel(channel);
      window.removeEventListener('focus', refresh);
    };
  }, [userEmail, effectiveTenantId, userCompany]);
  const canAccessTemplates = isManager || moduleAccess?.checklist?.sub_items?.templates?.view === true;
  const canAccessCompliance = isManager || isReportingManager || moduleAccess?.checklist?.sub_items?.compliance?.view === true;

  // Live ticking clock to recalculate lock/open/expire status in realtime every 10 seconds (optimized for smooth performance)
  const [liveNow, setLiveNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => {
      setLiveNow(new Date());
    }, 10000);
    return () => clearInterval(timer);
  }, []);

  // Live computed checklists with ticking delayInfo recalculated dynamically against liveNow
  const liveDashboardChecklists = useMemo(() => {
    return (dashboardChecklists || []).map(item => {
      const tmpl = item.template;
      if (!tmpl) return item;
      const isCompleted = item.status === 'COMPLETED' || (item.submission && item.submission.status === 'COMPLETED');
      const delayInfo = calculateDelayStatus({
        frequency: tmpl.frequency,
        periodKey: item.currentPeriodKey,
        dueTime: item.slotInfo?.due_time || tmpl.due_time || '18:00',
        bufferMinutes: item.slotInfo?.buffer_minutes || tmpl.buffer_minutes || 20,
        windowMode: tmpl.window_mode || item.window_mode || tmpl.schedule_config?.window_mode || 'AFTER_START',
        dayOfMonth: tmpl.day_of_month || 1,
        monthOfYear: tmpl.month_of_year || 12,
        quarterMonth: tmpl.quarter_month || 3,
        halfYearlyMonth: tmpl.half_yearly_month || 6,
        submittedAt: item.submission?.submitted_at || null,
        isCompleted: isCompleted,
        allowDelayedSubmission: tmpl.allow_delayed_submission,
        now: liveNow
      });
      return {
        ...item,
        delayInfo
      };
    });
  }, [dashboardChecklists, liveNow]);

  // Computed Checklist Dashboard KPI Metrics
  const dashboardMetrics = useMemo(() => {
    const total = liveDashboardChecklists.length;
    const completed = liveDashboardChecklists.filter(i => i.status === 'COMPLETED').length;
    const completedOnTime = liveDashboardChecklists.filter(i => i.status === 'COMPLETED' && !i.delayInfo?.isDelayed).length;
    const completedLate = liveDashboardChecklists.filter(i => i.status === 'COMPLETED' && i.delayInfo?.isDelayed).length;
    const openOnTime = liveDashboardChecklists.filter(i => i.status !== 'COMPLETED' && i.delayInfo?.isActive && i.delayInfo?.badgeStatus !== 'DELAYED_OPEN').length;
    const activeDelayed = liveDashboardChecklists.filter(i => i.status !== 'COMPLETED' && i.delayInfo?.badgeStatus === 'DELAYED_OPEN').length;
    const active = openOnTime + activeDelayed;
    const locked = liveDashboardChecklists.filter(i => i.status !== 'COMPLETED' && i.delayInfo?.isBeforeStart).length;
    const expired = liveDashboardChecklists.filter(i => i.status !== 'COMPLETED' && i.delayInfo?.isExpired).length;
    const complianceRate = total > 0 ? Math.round((completed / total) * 100) : (isFutureDate ? 0 : 100);

    return {
      total,
      completed,
      completedOnTime,
      completedLate,
      openOnTime,
      activeDelayed,
      active,
      locked,
      expired,
      complianceRate
    };
  }, [liveDashboardChecklists, isFutureDate]);

  // Filtered checklists based on the clicked KPI box filter ('ALL', 'OPEN_NOW', 'LATE_ALLOWED', 'COMPLETED', 'UPCOMING', 'EXPIRED')
  const filteredDashboardChecklists = useMemo(() => {
    if (!dashboardStatusFilter || dashboardStatusFilter === 'ALL') {
      return liveDashboardChecklists;
    }
    if (dashboardStatusFilter === 'OPEN_NOW') {
      return liveDashboardChecklists.filter(i => i.status !== 'COMPLETED' && i.delayInfo?.isActive && i.delayInfo?.badgeStatus !== 'DELAYED_OPEN');
    }
    if (dashboardStatusFilter === 'LATE_ALLOWED') {
      return liveDashboardChecklists.filter(i => i.status !== 'COMPLETED' && i.delayInfo?.badgeStatus === 'DELAYED_OPEN');
    }
    if (dashboardStatusFilter === 'COMPLETED') {
      return liveDashboardChecklists.filter(i => i.status === 'COMPLETED');
    }
    if (dashboardStatusFilter === 'UPCOMING') {
      return liveDashboardChecklists.filter(i => i.status !== 'COMPLETED' && i.delayInfo?.isBeforeStart);
    }
    if (dashboardStatusFilter === 'EXPIRED') {
      return liveDashboardChecklists.filter(i => i.status !== 'COMPLETED' && i.delayInfo?.isExpired);
    }
    return liveDashboardChecklists;
  }, [liveDashboardChecklists, dashboardStatusFilter]);

  // Available distinct departments (from Settings > Manage Departments + employee/template records)
  const availableDepartments = useMemo(() => {
    const set = new Set(managedDepartments || []);
    (employeesList || []).forEach(e => {
      if (e.department) set.add(e.department);
    });
    (templates || []).forEach(t => {
      if (t.department) set.add(t.department);
    });
    return Array.from(set).filter(Boolean).sort();
  }, [managedDepartments, employeesList, templates]);

  // Analytics Dashboard Computation
  const analyticsData = useMemo(() => {
    const filteredLogs = (complianceLogs || []).filter(log => {
      if (dashboardDatePreset === 'all') return true;
      const logDate = log.submitted_at ? new Date(log.submitted_at) : null;
      if (!logDate || isNaN(logDate.getTime())) return true;
      const logDateStr = getISTDateParts(logDate).dateStr;
      if (dashboardStartDate && logDateStr < dashboardStartDate) return false;
      if (dashboardEndDate && logDateStr > dashboardEndDate) return false;
      return true;
    });

    const userEmailClean = (userEmail || '').toLowerCase().trim();

    // Shared Pool ('ANY_ONE') template tracking maps
    const sharedTemplateIds = new Set(
      (templates || [])
        .filter(t => t.is_active !== false && String(t.completion_mode || t.schedule_config?.completion_mode || 'INDIVIDUAL').toUpperCase() === 'ANY_ONE')
        .map(t => t.id)
    );
    const sharedCompletedPeriodsByTemplate = new Map();
    filteredLogs.forEach(l => {
      if (l.status !== 'COMPLETED' || !l.template_id) return;
      if (!sharedTemplateIds.has(l.template_id)) return;
      if (!sharedCompletedPeriodsByTemplate.has(l.template_id)) {
        sharedCompletedPeriodsByTemplate.set(l.template_id, new Map());
      }
      const pMap = sharedCompletedPeriodsByTemplate.get(l.template_id);
      const pKey = l.period_key || String(l.id);
      if (!pMap.has(pKey)) {
        pMap.set(pKey, l);
      }
    });

    // Calculate number of active calendar days in selected date range for scaling template slots
    let daysCount = 1;
    if (dashboardDatePreset !== 'all' && dashboardStartDate && dashboardEndDate) {
      const dStart = new Date(dashboardStartDate + 'T00:00:00+05:30');
      const dEnd = new Date(dashboardEndDate + 'T00:00:00+05:30');
      if (!isNaN(dStart.getTime()) && !isNaN(dEnd.getTime())) {
        const diffDays = Math.round((dEnd.getTime() - dStart.getTime()) / (1000 * 60 * 60 * 24)) + 1;
        daysCount = Math.max(1, diffDays);
      }
    } else if (dashboardDatePreset === 'all') {
      daysCount = 30; // sensible benchmark for all-time view
    }

    // Helper to calculate total assigned slots for a template across the selected period
    const getTemplateSlotsForPeriod = (t) => {
      const slotsCount = (Array.isArray(t.daily_slots) && t.daily_slots.length > 0)
        ? t.daily_slots.length
        : (t.daily_repetition_count || 1);
      const freq = (t.frequency || 'DAILY').toUpperCase();
      if (freq === 'DAILY') {
        return slotsCount * daysCount;
      } else if (freq === 'WEEKLY') {
        const weeks = Math.max(1, Math.ceil(daysCount / 7));
        return slotsCount * weeks;
      } else if (freq === 'FORTNIGHTLY') {
        const fortnights = Math.max(1, Math.ceil(daysCount / 15));
        return slotsCount * fortnights;
      } else if (freq === 'MONTHLY') {
        const months = Math.max(1, Math.ceil(daysCount / 30));
        return slotsCount * months;
      } else if (freq === 'QUARTERLY') {
        const quarters = Math.max(1, Math.ceil(daysCount / 90));
        return slotsCount * quarters;
      } else if (freq === 'HALF_YEARLY') {
        const halves = Math.max(1, Math.ceil(daysCount / 180));
        return slotsCount * halves;
      } else if (freq === 'YEARLY') {
        const years = Math.max(1, Math.ceil(daysCount / 365));
        return slotsCount * years;
      }
      return slotsCount * daysCount;
    };

    // 1. Personal metrics for logged in user
    const myLogs = filteredLogs.filter(l => (l.employee_email || '').toLowerCase().trim() === userEmailClean);
    const myCompletedOnTime = myLogs.filter(l => l.status === 'COMPLETED' && !l.delayInfo?.isDelayed).length;
    const myCompletedLate = myLogs.filter(l => l.status === 'COMPLETED' && l.delayInfo?.isDelayed).length;
    const myCompleted = myCompletedOnTime + myCompletedLate;

    let myAssignedSlots = 0;
    (templates || []).filter(t => t.is_active !== false).forEach(t => {
      const rawEmails = (t.assigned_employee_email || '').split(',').map(e => e.trim().toLowerCase()).filter(Boolean);
      const isAssigned = t.assigned_type === 'ALL' || rawEmails.includes(userEmailClean);
      if (isAssigned) {
        const periodSlots = getTemplateSlotsForPeriod(t);
        if (sharedTemplateIds.has(t.id)) {
          const teamCompletedMap = sharedCompletedPeriodsByTemplate.get(t.id);
          let coveredByTeammate = 0;
          if (teamCompletedMap) {
            teamCompletedMap.forEach((log) => {
              if ((log.employee_email || '').toLowerCase().trim() !== userEmailClean) {
                coveredByTeammate += 1;
              }
            });
          }
          const userOwnCompletedForTmpl = myLogs.filter(l => l.template_id === t.id && l.status === 'COMPLETED').length;
          const remainingRequired = Math.max(0, periodSlots - coveredByTeammate);
          myAssignedSlots += Math.max(userOwnCompletedForTmpl, remainingRequired);
        } else {
          myAssignedSlots += periodSlots;
        }
      }
    });

    const myAssigned = Math.max(myAssignedSlots, myCompleted);
    const myMissedToday = Math.max(0, myAssigned - myCompleted);
    const myScore = myAssigned > 0 ? Math.round((myCompleted / myAssigned) * 100) : (myCompleted > 0 ? 100 : 0);

    const myTemplatesGroup = new Map();
    myLogs.forEach(l => {
      const tId = l.template_id || l.template_title || 'Unknown';
      if (!myTemplatesGroup.has(tId)) {
        myTemplatesGroup.set(tId, {
          title: l.template_title || 'Checklist',
          frequency: l.frequency || 'DAILY',
          department: l.department || 'General',
          total: 0,
          onTime: 0,
          late: 0
        });
      }
      const entry = myTemplatesGroup.get(tId);
      entry.total += 1;
      if (l.delayInfo?.isDelayed) {
        entry.late += 1;
      } else {
        entry.onTime += 1;
      }
    });

    const myChecklistsBreakdown = Array.from(myTemplatesGroup.values()).map(item => ({
      ...item,
      complianceRate: 100
    }));

    // 2. Company / Team metrics (for Admin / Manager)
    let companyScopeLogs = filteredLogs;
    if (dashboardScope === 'MY_TEAM') {
      const teamEmails = new Set(myReportingTeam.map(m => (m.email || '').toLowerCase().trim()));
      teamEmails.add(userEmailClean);
      companyScopeLogs = companyScopeLogs.filter(l => teamEmails.has((l.employee_email || '').toLowerCase().trim()));
    }
    if (dashboardDeptFilter !== 'ALL') {
      companyScopeLogs = companyScopeLogs.filter(l => (l.department || '').toLowerCase() === dashboardDeptFilter.toLowerCase());
    }

    const companyCompleted = companyScopeLogs.filter(l => l.status === 'COMPLETED').length;

    // Helper to resolve clean display name from employee object
    const getCleanEmpName = (emp) => {
      if (!emp) return '';
      const n = (emp.emp_name || emp.name || '').trim();
      if (n && !n.includes('@')) return n;
      const fl = `${emp.first_name || ''} ${emp.last_name || ''}`.trim();
      if (fl && !fl.includes('@')) return fl;
      return n || '';
    };

    // Helper to find employee by any email alias
    const findEmployeeRecord = (emailStr) => {
      if (!emailStr || !Array.isArray(employeesList) || employeesList.length === 0) return null;
      const target = emailStr.toLowerCase().trim();
      return employeesList.find(p => {
        const pEmail = (p.email || '').toLowerCase().trim();
        const pOffEmail = (p.emp_official_mail_id || '').toLowerCase().trim();
        const pWorkEmail = (p.work_email || '').toLowerCase().trim();
        return pEmail === target || pOffEmail === target || pWorkEmail === target;
      });
    };

    // Build comprehensive map of all assigned employees from templates & master list
    const empMap = new Map();

    // First, populate all active employees from employeesList
    (employeesList || []).forEach(emp => {
      const eEmail = (emp.email || '').toLowerCase().trim();
      const offEmail = (emp.emp_official_mail_id || '').toLowerCase().trim();
      const cleanName = getCleanEmpName(emp) || eEmail;
      let dept = emp.emp_department || emp.department || 'General';
      if (dept.toLowerCase() === 'all' || !dept.trim()) dept = 'General';

      if (eEmail) {
        empMap.set(eEmail, {
          email: eEmail,
          name: cleanName,
          department: dept,
          assigned: 0,
          sharedUnclaimedMissed: 0,
          completedOnTime: 0,
          completedLate: 0,
          completedIndividual: 0,
          completedShared: 0,
          onTimeIndividual: 0,
          lateIndividual: 0,
          completed: 0,
          isFromMaster: true
        });
      }
      if (offEmail && offEmail !== eEmail && !empMap.has(offEmail)) {
        empMap.set(offEmail, {
          email: offEmail,
          name: cleanName,
          department: dept,
          assigned: 0,
          sharedUnclaimedMissed: 0,
          completedOnTime: 0,
          completedLate: 0,
          completedIndividual: 0,
          completedShared: 0,
          onTimeIndividual: 0,
          lateIndividual: 0,
          completed: 0,
          isFromMaster: true
        });
      }
    });

    const sharedTemplatesList = [];

    // Calculate assigned slots per employee from active templates
    (templates || []).filter(t => t.is_active !== false).forEach(t => {
      const rawEmails = (t.assigned_employee_email || '').split(',').map(e => e.trim().toLowerCase()).filter(Boolean);
      const periodSlots = getTemplateSlotsForPeriod(t);
      const tDept = (t.department && t.department.toLowerCase() !== 'all') ? t.department : '';
      const isSharedAnyOne = sharedTemplateIds.has(t.id);

      if (isSharedAnyOne) {
        sharedTemplatesList.push(t);
      }

      if (t.assigned_type === 'ALL') {
        if (!isSharedAnyOne) {
          empMap.forEach((val) => {
            val.assigned += periodSlots;
          });
        }
      } else {
        rawEmails.forEach((e) => {
          const matchedP = findEmployeeRecord(e);
          // Never use multi-user summary text (e.g. "16 Employees...") as individual employee name!
          const name = (matchedP ? getCleanEmpName(matchedP) : '') || e;
          let dept = matchedP?.emp_department || matchedP?.department || tDept || 'General';
          if (dept.toLowerCase() === 'all' || !dept.trim()) dept = 'General';

          if (!empMap.has(e)) {
            empMap.set(e, {
              email: e,
              name: name,
              department: dept,
              assigned: 0,
              sharedUnclaimedMissed: 0,
              completedOnTime: 0,
              completedLate: 0,
              completedIndividual: 0,
              completedShared: 0,
              onTimeIndividual: 0,
              lateIndividual: 0,
              completed: 0,
              isFromMaster: Boolean(matchedP)
            });
          } else {
            const existing = empMap.get(e);
            if ((!existing.name || existing.name === e || existing.name.includes('@')) && name && !name.includes('@')) {
              existing.name = name;
            }
            if ((!existing.department || existing.department === 'General' || existing.department.toLowerCase() === 'all') && dept && dept.toLowerCase() !== 'all') {
              existing.department = dept;
            }
          }
          if (!isSharedAnyOne) {
            empMap.get(e).assigned += periodSlots;
          }
        });
      }
    });

    // Populate completed counts from actual submissions
    companyScopeLogs.forEach(l => {
      const eEmail = (l.employee_email || '').toLowerCase().trim();
      if (!eEmail) return;

      const matchedP = findEmployeeRecord(eEmail);
      const resolvedName = (l.employee_name && !l.employee_name.includes('@') && !l.employee_name.toLowerCase().includes('employee'))
        ? l.employee_name
        : ((matchedP ? getCleanEmpName(matchedP) : '') || l.employee_name || eEmail);
      let resolvedDept = (l.department && l.department !== 'General' && l.department.toLowerCase() !== 'all')
        ? l.department
        : ((matchedP ? (matchedP.emp_department || matchedP.department) : '') || l.department || 'General');
      if (resolvedDept.toLowerCase() === 'all' || !resolvedDept.trim()) resolvedDept = 'General';

      if (!empMap.has(eEmail)) {
        empMap.set(eEmail, {
          email: eEmail,
          name: resolvedName,
          department: resolvedDept,
          assigned: 0,
          sharedUnclaimedMissed: 0,
          completedOnTime: 0,
          completedLate: 0,
          completedIndividual: 0,
          completedShared: 0,
          onTimeIndividual: 0,
          lateIndividual: 0,
          completed: 0,
          isFromMaster: Boolean(matchedP)
        });
      } else {
        const existing = empMap.get(eEmail);
        if ((!existing.name || existing.name === eEmail || existing.name.includes('@')) && resolvedName && !resolvedName.includes('@')) {
          existing.name = resolvedName;
        }
        if ((!existing.department || existing.department === 'General' || existing.department.toLowerCase() === 'all') && resolvedDept && resolvedDept.toLowerCase() !== 'all') {
          existing.department = resolvedDept;
        }
      }
      if (l.status === 'COMPLETED') {
        const targetEmp = empMap.get(eEmail);
        const isLate = Boolean(l.delayInfo?.isDelayed);
        const isSharedLog = sharedTemplateIds.has(l.template_id);

        if (isLate) {
          targetEmp.completedLate += 1;
          if (!isSharedLog) targetEmp.lateIndividual += 1;
        } else {
          targetEmp.completedOnTime += 1;
          if (!isSharedLog) targetEmp.onTimeIndividual += 1;
        }
        if (isSharedLog) targetEmp.completedShared += 1;
        else targetEmp.completedIndividual += 1;
        targetEmp.completed += 1;
      }
    });

    // Evaluate shared ANY_ONE templates cleanly: 1 pool slot count per template period (no N-times inflation)
    const teamEmailSet = dashboardScope === 'MY_TEAM'
      ? new Set([...myReportingTeam.map(m => (m.email || '').toLowerCase().trim()), userEmailClean].filter(Boolean))
      : null;

    let sharedCompanyAssigned = 0;
    let sharedCompanyOnTime = 0;
    let sharedCompanyLate = 0;
    let sharedCompanyCompleted = 0;
    const sharedDeptMap = new Map();

    sharedTemplatesList.forEach(t => {
      let tDept = (t.department && t.department.toLowerCase() !== 'all') ? t.department : 'General';
      if (!tDept.trim()) tDept = 'General';
      if (dashboardDeptFilter !== 'ALL' && tDept.toLowerCase() !== dashboardDeptFilter.toLowerCase()) return;

      const rawEmails = (t.assigned_employee_email || '').split(',').map(e => e.trim().toLowerCase()).filter(Boolean);
      if (teamEmailSet && t.assigned_type !== 'ALL') {
        const hasTeamMember = rawEmails.some(e => teamEmailSet.has(e));
        if (!hasTeamMember) return;
      }

      const periodSlots = getTemplateSlotsForPeriod(t);
      const periodDoneMap = new Map();
      companyScopeLogs.forEach(l => {
        if (l.template_id === t.id && l.status === 'COMPLETED') {
          const pk = l.period_key || String(l.id);
          if (!periodDoneMap.has(pk)) periodDoneMap.set(pk, l);
        }
      });

      const doneLogs = Array.from(periodDoneMap.values());
      const doneCount = doneLogs.length;
      const onTimeCount = doneLogs.filter(l => !l.delayInfo?.isDelayed).length;
      const lateCount = doneLogs.filter(l => Boolean(l.delayInfo?.isDelayed)).length;
      const effectiveAssigned = Math.max(periodSlots, doneCount);
      const unclaimedMissed = Math.max(0, effectiveAssigned - doneCount);

      sharedCompanyAssigned += effectiveAssigned;
      sharedCompanyOnTime += onTimeCount;
      sharedCompanyLate += lateCount;
      sharedCompanyCompleted += doneCount;

      if (!sharedDeptMap.has(tDept)) {
        sharedDeptMap.set(tDept, { totalAssigned: 0, totalCompleted: 0 });
      }
      const dEntry = sharedDeptMap.get(tDept);
      dEntry.totalAssigned += effectiveAssigned;
      dEntry.totalCompleted += doneCount;

      // Only if NOBODY in the assigned pool completed the shared slots, flag accountable master staff in Leaderboard
      if (unclaimedMissed > 0) {
        if (t.assigned_type === 'ALL') {
          empMap.forEach((val) => {
            if (val.isFromMaster) val.sharedUnclaimedMissed += unclaimedMissed;
          });
        } else {
          rawEmails.forEach((e) => {
            const val = empMap.get(e);
            if (val && val.isFromMaster) val.sharedUnclaimedMissed += unclaimedMissed;
          });
        }
      }
    });

    // Compute company totals and individual compliance rates
    let totalCompanyAssigned = sharedCompanyAssigned;
    let totalCompanyOnTime = sharedCompanyOnTime;
    let totalCompanyLate = sharedCompanyLate;
    let totalCompanyCompleted = sharedCompanyCompleted;

    let leaderboard = Array.from(empMap.values())
      .filter(emp => {
        // Exclude unverified/resigned accounts that have 0 submissions in this period
        if (emp.completed === 0 && !emp.isFromMaster) return false;
        return emp.assigned > 0 || emp.sharedUnclaimedMissed > 0 || emp.completed > 0;
      })
      .map(emp => {
        const assignedIndividual = Math.max(emp.assigned, emp.completedIndividual);
        const assigned = assignedIndividual + emp.completedShared + emp.sharedUnclaimedMissed;
        const missed = Math.max(0, assigned - emp.completed);
        const complianceRate = assigned > 0 ? Math.round((emp.completed / assigned) * 100) : (emp.completed > 0 ? 100 : 0);

        // Company totals combine per-employee INDIVIDUAL stats + 1x deduplicated ANY_ONE pool stats
        totalCompanyAssigned += assignedIndividual;
        totalCompanyOnTime += emp.onTimeIndividual;
        totalCompanyLate += emp.lateIndividual;
        totalCompanyCompleted += emp.completedIndividual;

        let rating = 'STAR';
        if (complianceRate >= 90) rating = 'STAR';
        else if (complianceRate >= 75) rating = 'RELIABLE';
        else rating = 'AT_RISK';

        return {
          ...emp,
          assignedIndividual,
          assigned,
          missed,
          complianceRate,
          rating
        };
      })
      .sort((a, b) => {
        if (b.complianceRate !== a.complianceRate) return b.complianceRate - a.complianceRate;
        if (b.completedOnTime !== a.completedOnTime) return b.completedOnTime - a.completedOnTime;
        return b.completed - a.completed;
      });

    const companyScore = totalCompanyAssigned > 0 ? Math.round((totalCompanyCompleted / totalCompanyAssigned) * 100) : (totalCompanyCompleted > 0 ? 100 : 0);
    const companyMissed = Math.max(0, totalCompanyAssigned - totalCompanyCompleted);

    // Department breakdown (Clean, no "All" department)
    const deptGroup = new Map();
    leaderboard.forEach(emp => {
      let dept = emp.department || 'General';
      if (dept.toLowerCase() === 'all' || !dept.trim()) dept = 'General';
      if (!deptGroup.has(dept)) {
        deptGroup.set(dept, { name: dept, totalAssigned: 0, totalCompleted: 0 });
      }
      const entry = deptGroup.get(dept);
      entry.totalAssigned += emp.assignedIndividual;
      entry.totalCompleted += emp.completedIndividual;
    });
    sharedDeptMap.forEach((sDept, deptName) => {
      if (!deptGroup.has(deptName)) {
        deptGroup.set(deptName, { name: deptName, totalAssigned: 0, totalCompleted: 0 });
      }
      const entry = deptGroup.get(deptName);
      entry.totalAssigned += sDept.totalAssigned;
      entry.totalCompleted += sDept.totalCompleted;
    });

    const departmentStats = Array.from(deptGroup.values())
      .filter(d => d.name && d.name.toLowerCase() !== 'all')
      .map(d => ({
        ...d,
        complianceRate: d.totalAssigned > 0 ? Math.round((d.totalCompleted / d.totalAssigned) * 100) : (d.totalCompleted > 0 ? 100 : 0)
      })).sort((a, b) => b.totalAssigned - a.totalAssigned);

    // Filter leaderboard
    if (dashboardSearchEmployee.trim()) {
      const q = dashboardSearchEmployee.toLowerCase().trim();
      leaderboard = leaderboard.filter(e => e.name.toLowerCase().includes(q) || e.email.toLowerCase().includes(q) || e.department.toLowerCase().includes(q));
    }

    if (dashboardLeaderboardScoreFilter === 'HIGH') {
      leaderboard = leaderboard.filter(e => e.complianceRate >= 90);
    } else if (dashboardLeaderboardScoreFilter === 'MEDIUM') {
      leaderboard = leaderboard.filter(e => e.complianceRate >= 70 && e.complianceRate < 90);
    } else if (dashboardLeaderboardScoreFilter === 'LOW') {
      leaderboard = leaderboard.filter(e => e.complianceRate < 70);
    }

    const templateStatsMap = new Map();
    companyScopeLogs.forEach(l => {
      const tTitle = l.template_title || 'Unknown';
      if (!templateStatsMap.has(tTitle)) {
        templateStatsMap.set(tTitle, { title: tTitle, frequency: l.frequency || 'DAILY', total: 0 });
      }
      const t = templateStatsMap.get(tTitle);
      t.total += 1;
    });

    const topChecklists = Array.from(templateStatsMap.values())
      .sort((a, b) => b.total - a.total)
      .slice(0, 5);

    return {
      myAssigned,
      myCompleted,
      myMissedToday,
      myScore,
      myChecklistsBreakdown,
      myRecentLogs: myLogs.slice(0, 10),
      totalCompanyAssigned,
      totalCompanyOnTime,
      totalCompanyLate,
      totalCompanyCompleted,
      companyCompleted,
      companyMissed,
      companyScore,
      activeEmployeesCount: leaderboard.length,
      departmentStats,
      leaderboard,
      topChecklists
    };
  }, [
    complianceLogs,
    templates,
    dashboardChecklists,
    employeesList,
    myReportingTeam,
    userEmail,
    dashboardDatePreset,
    dashboardStartDate,
    dashboardEndDate,
    dashboardScope,
    dashboardDeptFilter,
    dashboardSearchEmployee,
    dashboardLeaderboardScoreFilter
  ]);

  // Modals & Drawers
  const [executingChecklist, setExecutingChecklist] = useState(null);
  const [execResponses, setExecResponses] = useState({});
  const [execNotes, setExecNotes] = useState('');
  const [savingSubmission, setSavingSubmission] = useState(false);
  const [executionError, setExecutionError] = useState('');

  const [templateModalOpen, setTemplateModalOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState(null);
  const [customBufferInput, setCustomBufferInput] = useState('20');
  const [tenantShiftPolicy, setTenantShiftPolicy] = useState({
    start_time: '09:00',
    end_time: '18:30',
    shift_name: 'General Shift'
  });

  const officeShiftBounds = useMemo(() => {
    const startTime = tenantShiftPolicy?.start_time || '09:00';
    const endTime = tenantShiftPolicy?.end_time || '18:30';
    const startMins = parseTimeToMinutes(startTime, 540);
    const rawEndMins = parseTimeToMinutes(endTime, 1110);
    const endMins = rawEndMins > startMins ? rawEndMins : 1110;
    const durationMins = Math.max(60, endMins - startMins);
    const fmt = (m) => {
      const h24 = Math.floor(m / 60) % 24;
      const mm = String(m % 60).padStart(2, '0');
      const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
      const ap = h24 >= 12 ? 'PM' : 'AM';
      return `${String(h12).padStart(2, '0')}:${mm} ${ap}`;
    };
    return {
      startTime,
      endTime,
      startMins,
      endMins,
      durationMins,
      shiftName: tenantShiftPolicy?.shift_name || 'General Shift',
      displayRange: `${fmt(startMins)} – ${fmt(endMins)}`
    };
  }, [tenantShiftPolicy]);

  const [templateForm, setTemplateForm] = useState({
    title: '',
    description: '',
    frequency: 'DAILY',
    department: 'General',
    category: 'OPERATIONS',
    assignment_mode: 'SINGLE',
    assigned_type: 'EMPLOYEE',
    completion_mode: 'INDIVIDUAL',
    assigned_employee_email: '',
    assigned_employee_name: '',
    due_time: '18:00',
    buffer_minutes: 20,
    window_mode: 'AFTER_START',
    enforce_office_hours: true,
    days_of_week: ['Monday'],
    day_of_month: 1,
    quarter_month: 3,
    half_yearly_month: 6,
    month_of_year: 12,
    items: [
      { id: 'item_1', title: 'Task 1 check', type: 'checkbox', is_required: true, standard_guideline: '' }
    ],
    is_active: true
  });

  const [verifyModalOpen, setVerifyModalOpen] = useState(false);
  const [verifyingSubmission, setVerifyingSubmission] = useState(null);
  const [verifyRemarks, setVerifyRemarks] = useState('');

  const getOfflineDashboard = async () => {
    const cached = await getLocalChecklists(userEmail);
    if (!Array.isArray(cached) || cached.length === 0) return [];
    const queue = await getPendingQueue();
    const email = String(userEmail || '').trim().toLowerCase();
    const pending = new Map();
    for (const entry of queue) {
      const payload = entry?.payload;
      if (entry?.entityType !== 'checklist_response' ||
          String(payload?.employee_email || '').trim().toLowerCase() !== email) continue;
      pending.set(`${payload.template_id}:${payload.period_key}`, payload);
    }
    return cached.map((item) => {
      const payload = pending.get(`${item.template?.id}:${item.currentPeriodKey}`);
      if (!payload) return item;
      return {
        ...item,
        submission: payload,
        status: payload.status,
        stats: calculateChecklistCompletion(payload.items || item.items || [], payload.responses || {})
      };
    });
  };

  // Initial load: instant hydration from IndexedDB + preload employee & department masters
  useEffect(() => {
    getOfflineDashboard().then((cached) => {
      if (Array.isArray(cached) && cached.length > 0) {
        setDashboardChecklists(cached);
      }
    }).catch(() => {});
    if (typeof navigator === 'undefined' || navigator.onLine) {
      loadEmployees();
      loadDepartments();
      getTenantAttendancePolicy(effectiveTenantId, userCompany)
        .then((res) => {
          if (res?.success && res.data?.start_time && res.data?.end_time) {
            setTenantShiftPolicy({
              start_time: res.data.start_time,
              end_time: res.data.end_time,
              shift_name: res.data.shift_name || 'General Shift'
            });
          }
        })
        .catch(() => {});
    }
  }, [effectiveTenantId, userCompany, userEmail]);

  useEffect(() => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      if (activeTab === 'dashboard' || activeTab === 'my_checklists') {
        loadEmployeeDashboard(dashboardDate, true);
      }
      return;
    }
    if (activeTab === 'dashboard') {
      loadEmployeeDashboard(dashboardDate, true);
      loadTemplates(templates.length > 0);
      loadCompliance(complianceLogs.length > 0);
      if (employeesList.length === 0) loadEmployees();
      if (managedDepartments.length === 0) loadDepartments();
    } else if (activeTab === 'my_checklists') {
      loadEmployeeDashboard(dashboardDate, dashboardChecklists.length > 0);
    } else if (activeTab === 'templates') {
      loadTemplates(templates.length > 0);
      if (employeesList.length === 0) loadEmployees();
      if (managedDepartments.length === 0) loadDepartments();
    } else if (activeTab === 'compliance') {
      loadCompliance(complianceLogs.length > 0);
      if (employeesList.length === 0) loadEmployees();
      if (managedDepartments.length === 0) loadDepartments();
    }
  }, [activeTab, selectedFrequency, userEmail, dashboardDate, effectiveTenantId]);

  // Realtime Supabase Subscription for Checklist Submissions & Verification
  useEffect(() => {
    if (!userEmail) return;
    const supabase = createClient();
    const channel = supabase
      .channel('realtime-checklist-submissions-sync')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'checklist_submissions'
        },
        () => {
          // Silently refresh without screen flicker
          if (activeTab === 'my_checklists' || activeTab === 'dashboard') {
            loadEmployeeDashboard(dashboardDate, true);
          }
          if (activeTab === 'compliance') {
            loadCompliance(true);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [userEmail, activeTab, dashboardDate, selectedFrequency]);

  const showNotification = (msg, isError = false) => {
    if (isError) {
      setErrorMsg(msg);
      setTimeout(() => setErrorMsg(''), 4000);
    } else {
      setSuccessMsg(msg);
      setTimeout(() => setSuccessMsg(''), 4000);
    }
  };

  const loadDepartments = async () => {
    try {
      const res = await getCompanyDepartmentsList();
      if (res.success && Array.isArray(res.data)) {
        setManagedDepartments(res.data);
      }
    } catch (e) {
      console.warn('Could not load company departments from settings master:', e.message);
    }
  };

  const loadEmployees = async () => {
    try {
      const emps = await getEmployeesMaster(effectiveTenantId, userCompany);
      setEmployeesList(Array.isArray(emps) ? emps : []);
    } catch (e) {
      console.warn('Could not load employees master:', e.message);
    }
  };

  const loadEmployeeDashboard = async (targetDateStr = dashboardDate, silent = false) => {
    if (!silent && dashboardChecklists.length === 0) setLoading(true);
    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const cached = await getOfflineDashboard();
        if (cached.length > 0) setDashboardChecklists(cached);
        else if (!silent) showNotification('No checklist is cached on this device. Open it once while online.', true);
        return;
      }
      const targetObj = targetDateStr ? new Date(`${targetDateStr}T12:00:00+05:30`) : new Date();
      const res = await getEmployeeChecklistDashboard({
        employeeEmail: userEmail,
        frequency: selectedFrequency,
        targetDate: targetObj,
        tenantId: effectiveTenantId
      });
      if (res.success && Array.isArray(res.data)) {
        setDashboardChecklists(res.data);
        saveChecklistsLocally(res.data, userEmail);
      }
    } catch (e) {
      console.warn('Network loadEmployeeDashboard failed, reading offline IndexedDB cache:', e);
      const cached = await getOfflineDashboard();
      if (cached && cached.length > 0) {
        setDashboardChecklists(cached);
      } else if (!silent) {
        showNotification('Failed to load checklists', true);
      }
    } finally {
      setLoading(false);
    }
  };

  const loadTemplates = async (silent = false) => {
    if (!silent && templates.length === 0) setLoading(true);
    try {
      const res = await getChecklistTemplates({
        frequency: selectedFrequency === 'ALL' ? undefined : selectedFrequency
      }, effectiveTenantId);
      if (res.success) {
        setTemplates(res.data || []);
      }
    } catch (e) {
      console.error(e);
      if (!silent) showNotification('Failed to load checklist templates', true);
    } finally {
      setLoading(false);
    }
  };

  const loadCompliance = async (silent = false) => {
    if (!silent && complianceLogs.length === 0) setLoading(true);
    try {
      const res = await getChecklistComplianceReport({
        frequency: selectedFrequency === 'ALL' ? undefined : selectedFrequency,
        tenantId: effectiveTenantId
      });
      if (res.success) {
        setComplianceLogs(res.data || []);
      }
    } catch (e) {
      console.error(e);
      if (!silent) showNotification('Failed to load compliance report', true);
    } finally {
      setLoading(false);
    }
  };

  // ==========================================
  // EXECUTION HANDLERS
  // ==========================================

  const handleOpenExecution = (item) => {
    setExecutingChecklist(item);
    setExecResponses(item.submission?.responses || {});
    setExecNotes(item.submission?.submission_notes || '');
    setExecutionError('');
  };

  // Dedicated Auto-open Checklist Slot Handler for Notifications & Popups
  const pendingSlotRef = React.useRef(null);

  const attemptOpenSlot = React.useCallback((slotData) => {
    if (!slotData) return false;
    const targetTemplateId = slotData.templateId || slotData.template_id;
    const targetPeriodKey = slotData.periodKey || slotData.period_key;
    const targetSlotId = slotData.slotId || slotData.slot_id;

    const list = (liveDashboardChecklists && liveDashboardChecklists.length > 0) 
      ? liveDashboardChecklists 
      : (dashboardChecklists || []);

    const match = list.find(item => {
      const matchTmpl = item.template?.id === targetTemplateId;
      const matchPeriod = targetPeriodKey ? item.currentPeriodKey === targetPeriodKey : true;
      const matchSlot = targetSlotId ? (item.slotInfo?.slot_id === targetSlotId || item.template?.slot_id === targetSlotId) : true;
      return matchTmpl && matchPeriod && matchSlot;
    }) || list.find(item => item.template?.id === targetTemplateId);

    if (match) {
      handleOpenExecution(match);
      pendingSlotRef.current = null;
      if (onSlotOpened) onSlotOpened();
      return true;
    }
    return false;
  }, [liveDashboardChecklists, dashboardChecklists, onSlotOpened]);

  // Handle auto-open slot from parent prop
  useEffect(() => {
    if (pendingSlotToOpen) {
      pendingSlotRef.current = pendingSlotToOpen;
      setActiveTab('my_checklists');
      if (dashboardDate !== todayDateStr) {
        setDashboardDate(todayDateStr);
      }
      const opened = attemptOpenSlot(pendingSlotToOpen);
      if (!opened) {
        loadEmployeeDashboard(todayDateStr, false);
      }
    }
  }, [pendingSlotToOpen, dashboardDate, todayDateStr, attemptOpenSlot]);

  // Handle auto-open slot from custom window event
  useEffect(() => {
    const handleEvent = (e) => {
      const slot = e.detail;
      if (!slot) return;
      pendingSlotRef.current = slot;
      setActiveTab('my_checklists');
      if (dashboardDate !== todayDateStr) {
        setDashboardDate(todayDateStr);
      }
      const opened = attemptOpenSlot(slot);
      if (!opened) {
        loadEmployeeDashboard(todayDateStr, false);
      }
    };

    window.addEventListener('open_checklist_slot', handleEvent);
    return () => window.removeEventListener('open_checklist_slot', handleEvent);
  }, [dashboardDate, todayDateStr, attemptOpenSlot]);

  // Recheck whenever checklists finish loading
  useEffect(() => {
    if (pendingSlotRef.current && (liveDashboardChecklists.length > 0 || dashboardChecklists.length > 0)) {
      attemptOpenSlot(pendingSlotRef.current);
    }
  }, [liveDashboardChecklists, dashboardChecklists, attemptOpenSlot]);

  // Opt-in notification deep-link filter & slot opener
  useEffect(() => {
    return subscribeModuleDeepLink('checklist', (payload) => {
      if (!payload) return;
      const targetTab = payload.tab || 'my_checklists';
      setActiveTab(targetTab);
      if (dashboardDate !== todayDateStr) {
        setDashboardDate(todayDateStr);
      }
      const f = String(payload.filter || '').toLowerCase();
      if (f === 'overdue') {
        setDashboardStatusFilter('LATE_ALLOWED');
      } else if (f === 'pending') {
        setDashboardStatusFilter('OPEN_NOW');
      }
      if (payload.templateId) {
        pendingSlotRef.current = { templateId: payload.templateId, periodKey: payload.periodKey || '' };
        const opened = attemptOpenSlot(pendingSlotRef.current);
        if (!opened) {
          loadEmployeeDashboard(todayDateStr, false);
        }
      }
    });
  }, [dashboardDate, todayDateStr, attemptOpenSlot]);

  const handleResponseChange = (itemId, val) => {
    setExecResponses(prev => ({
      ...prev,
      [itemId]: val
    }));
  };

  const handleSubmitExecution = async () => {
    if (!executingChecklist) return;
    setExecutionError('');

    const tmpl = executingChecklist.template;
    const currentDelayInfo = calculateDelayStatus({
      frequency: tmpl.frequency,
      periodKey: executingChecklist.currentPeriodKey,
      dueTime: executingChecklist.slotInfo?.due_time || tmpl.due_time || '18:00',
      bufferMinutes: executingChecklist.slotInfo?.buffer_minutes || tmpl.buffer_minutes || 20,
      windowMode: tmpl.window_mode || executingChecklist.window_mode || tmpl.schedule_config?.window_mode || 'AFTER_START',
      dayOfMonth: tmpl.day_of_month || 1,
      monthOfYear: tmpl.month_of_year || 12,
      quarterMonth: tmpl.quarter_month || 3,
      halfYearlyMonth: tmpl.half_yearly_month || 6,
      submittedAt: null,
      isCompleted: false,
      allowDelayedSubmission: tmpl.allow_delayed_submission,
      now: new Date()
    });

    if (currentDelayInfo.isExpired) {
      const msg = `❌ Submission Window Closed: This checklist slot closed at ${currentDelayInfo.formattedExpire || 'deadline'}. Expired checklists cannot be submitted.`;
      setExecutionError(msg);
      showNotification(msg, true);
      return;
    }
    if (currentDelayInfo.isBeforeStart) {
      const msg = `🔒 Checklist is Locked: This checklist slot opens at ${currentDelayInfo.formattedStart || 'start time'}.`;
      setExecutionError(msg);
      showNotification(msg, true);
      return;
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      const check = canPerformOfflineAction('checklistSubmit');
      if (!check.allowed) {
        showNotification(check.reason, true);
        return;
      }

      // Offline Save to Local Queue & Optimistic State
      const stats = calculateChecklistCompletion(executingChecklist.items, execResponses);
      const status = stats.isAllDone ? 'COMPLETED' : 'PARTIAL';
      const offlinePayload = {
        id: (executingChecklist.submission?.id && isValidUUID(executingChecklist.submission.id)) ? executingChecklist.submission.id : generateSubmissionUUID(),
        tenant_id: effectiveTenantId,
        template_id: tmpl.id,
        template_title: tmpl.title,
        frequency: tmpl.frequency,
        period_key: executingChecklist.currentPeriodKey,
        employee_name: userName || 'Employee',
        employee_email: userEmail,
        department: tmpl.department || 'General',
        responses: execResponses,
        submission_notes: execNotes,
        items: executingChecklist.items,
        status,
        submitted_at: new Date().toISOString()
      };

      const queued = await enqueueOfflineAction('create', 'checklist_response', offlinePayload);
      if (!queued) {
        showNotification('Checklist could not be saved on this device. Please retry.', true);
        return;
      }

      setDashboardChecklists(prev => prev.map(item => {
        if (item.template.id === tmpl.id && item.currentPeriodKey === executingChecklist.currentPeriodKey) {
          return {
            ...item,
            submission: offlinePayload,
            status,
            stats
          };
        }
        return item;
      }));

      showNotification('⚡ Offline Mode: Checklist response saved safely to device! Will sync to cloud when connected.');
      setExecutingChecklist(null);
      return;
    }

    setSavingSubmission(true);

    try {
      const res = await submitChecklistResponse({
        id: (executingChecklist.submission?.id && isValidUUID(executingChecklist.submission.id)) ? executingChecklist.submission.id : undefined,
        template_id: tmpl.id,
        template_title: tmpl.title,
        frequency: tmpl.frequency,
        period_key: executingChecklist.currentPeriodKey,
        employee_name: userName || 'Employee',
        employee_email: userEmail,
        department: tmpl.department || 'General',
        responses: execResponses,
        submission_notes: execNotes,
        items: executingChecklist.items
      }, effectiveTenantId);

      if (res.success) {
        // Instant Realtime Optimistic State Update
        const stats = calculateChecklistCompletion(executingChecklist.items, execResponses);
        const status = stats.isAllDone ? 'COMPLETED' : 'PARTIAL';
        const savedSub = res.data || {
          id: (executingChecklist.submission?.id && isValidUUID(executingChecklist.submission.id)) ? executingChecklist.submission.id : generateSubmissionUUID(),
          status,
          responses: execResponses,
          submission_notes: execNotes,
          items_completed_count: stats.completedCount,
          items_total_count: stats.totalCount,
          submitted_at: new Date().toISOString()
        };

        setDashboardChecklists(prev => prev.map(item => {
          if (item.template.id === tmpl.id && item.currentPeriodKey === executingChecklist.currentPeriodKey) {
            return {
              ...item,
              submission: savedSub,
              status,
              stats
            };
          }
          return item;
        }));

        showNotification('✅ Checklist completed and submitted successfully!');
        setExecutingChecklist(null);

        // Silent background sync - no screen flicker or reload
        loadEmployeeDashboard(dashboardDate, true);
      } else if (res.alreadyCompletedByTeam) {
        showNotification(res.error || 'Already completed by a teammate!', false);
        setExecutingChecklist(null);
        loadEmployeeDashboard(dashboardDate, true);
      } else {
        const errMsg = res.error || 'Failed to submit checklist';
        setExecutionError(errMsg);
        showNotification(errMsg, true);
      }
    } catch (e) {
      console.warn('Network submitChecklist failed, checking offline fallback:', e);
      const check = canPerformOfflineAction('checklistSubmit');
      if (check.allowed) {
        const stats = calculateChecklistCompletion(executingChecklist.items, execResponses);
        const status = stats.isAllDone ? 'COMPLETED' : 'PARTIAL';
        const offlinePayload = {
          id: (executingChecklist.submission?.id && isValidUUID(executingChecklist.submission.id)) ? executingChecklist.submission.id : generateSubmissionUUID(),
          tenant_id: effectiveTenantId,
          template_id: tmpl.id,
          template_title: tmpl.title,
          frequency: tmpl.frequency,
          period_key: executingChecklist.currentPeriodKey,
          employee_name: userName || 'Employee',
          employee_email: userEmail,
          department: tmpl.department || 'General',
          responses: execResponses,
          submission_notes: execNotes,
          items: executingChecklist.items,
          status,
          submitted_at: new Date().toISOString()
        };

        const queued = await enqueueOfflineAction('create', 'checklist_response', offlinePayload);
        if (!queued) {
          showNotification('Checklist could not be saved on this device. Please retry.', true);
          return;
        }

        setDashboardChecklists(prev => prev.map(item => {
          if (item.template.id === tmpl.id && item.currentPeriodKey === executingChecklist.currentPeriodKey) {
            return {
              ...item,
              submission: offlinePayload,
              status,
              stats
            };
          }
          return item;
        }));

        showNotification('⚡ Network Issue: Checklist saved safely to device! Will sync automatically.');
        setExecutingChecklist(null);
      } else {
        const errMsg = e.message || 'Error submitting checklist';
        setExecutionError(errMsg);
        showNotification(errMsg, true);
      }
    } finally {
      setSavingSubmission(false);
    }
  };

  // ==========================================
  // TEMPLATE BUILDER HANDLERS
  // ==========================================

  const handleOpenNewTemplate = () => {
    setEditingTemplate(null);
    const initialFreq = selectedFrequency === 'ALL' ? 'DAILY' : selectedFrequency;
    setTemplateForm({
      title: '',
      description: '',
      frequency: initialFreq,
      department: 'General',
      category: 'OPERATIONS',
      assignment_mode: 'SINGLE',
      assigned_type: 'EMPLOYEE',
      completion_mode: 'INDIVIDUAL',
      assigned_employee_email: userEmail || '',
      assigned_employee_name: userName || '',
      daily_repetition_count: 1,
      daily_slots: generateDefaultDailySlots(1),
      due_time: '18:00',
      buffer_minutes: 20,
      window_mode: 'AFTER_START',
      enforce_office_hours: true,
      allow_delayed_submission: false,
      days_of_week: ['Monday'],
      day_of_month: 1,
      quarter_month: 3,
      half_yearly_month: 6,
      month_of_year: 12,
      include_sundays: true,
      include_holidays: false,
      items: [
        { id: `item_${Date.now()}_1`, title: 'Check equipment status', type: 'done_not_done', is_required: true, standard_guideline: '' },
        { id: `item_${Date.now()}_2`, title: 'Upload cleanliness photo', type: 'photo', is_required: false, standard_guideline: '' }
      ],
      status: 'ACTIVE',
      is_active: true
    });
    setCustomBufferInput('20');
    setTemplateModalOpen(true);
  };

  const handleEditTemplate = (tmpl) => {
    setEditingTemplate(tmpl);
    let assignmentMode = 'SINGLE';
    if (tmpl.assigned_type === 'ALL') {
      assignmentMode = 'ALL';
    } else if (tmpl.assigned_employee_email && tmpl.assigned_employee_email.includes(',')) {
      assignmentMode = 'MULTI';
    }

    const currentStatus = (tmpl.status || (tmpl.is_active ? 'ACTIVE' : 'INACTIVE')).toUpperCase();
    const scheduleConfig = tmpl.schedule_config || {};
    const repCount = tmpl.daily_repetition_count || scheduleConfig.daily_repetition_count || 1;
    const dailySlots = (Array.isArray(tmpl.daily_slots) && tmpl.daily_slots.length > 0)
      ? tmpl.daily_slots
      : (Array.isArray(scheduleConfig.daily_slots) && scheduleConfig.daily_slots.length > 0
        ? scheduleConfig.daily_slots
        : generateDefaultDailySlots(repCount));

    const daysOfWeek = tmpl.days_of_week || scheduleConfig.days_of_week || ['Monday'];
    const dayOfMonth = tmpl.day_of_month || scheduleConfig.day_of_month || 1;
    const quarterMonth = tmpl.quarter_month || scheduleConfig.quarter_month || 3;
    const halfYearlyMonth = tmpl.half_yearly_month || scheduleConfig.half_yearly_month || 6;
    const monthOfYear = tmpl.month_of_year || scheduleConfig.month_of_year || 12;
    const includeSundays = tmpl.include_sundays !== undefined ? (tmpl.include_sundays === true || tmpl.include_sundays === 'true') : (scheduleConfig.include_sundays !== undefined ? (scheduleConfig.include_sundays === true || scheduleConfig.include_sundays === 'true') : true);
    const includeHolidays = tmpl.include_holidays !== undefined ? (tmpl.include_holidays === true || tmpl.include_holidays === 'true') : (scheduleConfig.include_holidays !== undefined ? (scheduleConfig.include_holidays === true || scheduleConfig.include_holidays === 'true') : false);
    const bufferMinutes = normalizeBufferMinutes(tmpl.buffer_minutes || scheduleConfig.buffer_minutes, 20);
    const allowDelayedSubmission = tmpl.allow_delayed_submission !== undefined ? Boolean(tmpl.allow_delayed_submission) : Boolean(scheduleConfig.allow_delayed_submission);
    const completionMode = String(tmpl.completion_mode || scheduleConfig.completion_mode || 'INDIVIDUAL').toUpperCase() === 'ANY_ONE' ? 'ANY_ONE' : 'INDIVIDUAL';
    const windowMode = String(tmpl.window_mode || scheduleConfig.window_mode || 'AFTER_START').toUpperCase() === 'BEFORE_CUTOFF' ? 'BEFORE_CUTOFF' : 'AFTER_START';
    const enforceOfficeHours = tmpl.enforce_office_hours !== undefined ? Boolean(tmpl.enforce_office_hours) : Boolean(scheduleConfig.enforce_office_hours);

    setTemplateForm({
      id: tmpl.id,
      title: tmpl.title,
      description: tmpl.description || '',
      frequency: tmpl.frequency || 'DAILY',
      department: tmpl.department || 'General',
      category: tmpl.category || 'OPERATIONS',
      assignment_mode: assignmentMode,
      assigned_type: tmpl.assigned_type || 'EMPLOYEE',
      completion_mode: assignmentMode === 'SINGLE' ? 'INDIVIDUAL' : completionMode,
      assigned_employee_email: tmpl.assigned_employee_email || '',
      assigned_employee_name: tmpl.assigned_employee_name || '',
      daily_repetition_count: repCount,
      daily_slots: dailySlots,
      due_time: tmpl.due_time || (dailySlots[0]?.due_time || '18:00'),
      buffer_minutes: bufferMinutes,
      window_mode: windowMode,
      enforce_office_hours: enforceOfficeHours,
      allow_delayed_submission: allowDelayedSubmission,
      days_of_week: daysOfWeek,
      day_of_month: dayOfMonth,
      quarter_month: quarterMonth,
      half_yearly_month: halfYearlyMonth,
      month_of_year: monthOfYear,
      include_sundays: includeSundays,
      include_holidays: includeHolidays,
      items: tmpl.items && tmpl.items.length > 0 ? tmpl.items : [
        { id: `item_${Date.now()}_1`, title: 'Check item', type: 'done_not_done', is_required: true, standard_guideline: '' }
      ],
      status: currentStatus,
      is_active: currentStatus === 'ACTIVE'
    });
    setCustomBufferInput(String(bufferMinutes));
    setTemplateModalOpen(true);
  };

  const handleAddItemToTemplate = () => {
    setTemplateForm(prev => ({
      ...prev,
      items: [
        ...(prev.items || []),
        { id: `item_${Date.now()}_${(prev.items || []).length + 1}`, title: '', type: 'done_not_done', is_required: true, standard_guideline: '' }
      ]
    }));
  };

  const handleUpdateTemplateItem = (index, field, value) => {
    setTemplateForm(prev => {
      const updated = [...(prev.items || [])];
      updated[index] = { ...updated[index], [field]: value };
      return { ...prev, items: updated };
    });
  };

  const handleRemoveTemplateItem = (index) => {
    setTemplateForm(prev => ({
      ...prev,
      items: (prev.items || []).filter((_, i) => i !== index)
    }));
  };

  const handleRemoveItemFromTemplate = (itemId) => {
    setTemplateForm(prev => ({
      ...prev,
      items: (prev.items || []).filter(it => it.id !== itemId)
    }));
  };

  const handleCopyTemplate = (tmpl) => {
    setEditingTemplate(null);
    let assignmentMode = 'SINGLE';
    if (tmpl.assigned_type === 'ALL') {
      assignmentMode = 'ALL';
    } else if (tmpl.assigned_employee_email && tmpl.assigned_employee_email.includes(',')) {
      assignmentMode = 'MULTI';
    }

    const scheduleConfig = tmpl.schedule_config || {};
    const repCount = tmpl.daily_repetition_count || scheduleConfig.daily_repetition_count || 1;
    const dailySlots = (Array.isArray(tmpl.daily_slots) && tmpl.daily_slots.length > 0)
      ? tmpl.daily_slots
      : (Array.isArray(scheduleConfig.daily_slots) && scheduleConfig.daily_slots.length > 0
        ? scheduleConfig.daily_slots
        : generateDefaultDailySlots(repCount));

    const daysOfWeek = tmpl.days_of_week || scheduleConfig.days_of_week || ['Monday'];
    const dayOfMonth = tmpl.day_of_month || scheduleConfig.day_of_month || 1;
    const quarterMonth = tmpl.quarter_month || scheduleConfig.quarter_month || 3;
    const halfYearlyMonth = tmpl.half_yearly_month || scheduleConfig.half_yearly_month || 6;
    const monthOfYear = tmpl.month_of_year || scheduleConfig.month_of_year || 12;
    const includeSundays = tmpl.include_sundays !== undefined ? (tmpl.include_sundays === true || tmpl.include_sundays === 'true') : (scheduleConfig.include_sundays !== undefined ? (scheduleConfig.include_sundays === true || scheduleConfig.include_sundays === 'true') : true);
    const includeHolidays = tmpl.include_holidays !== undefined ? (tmpl.include_holidays === true || tmpl.include_holidays === 'true') : (scheduleConfig.include_holidays !== undefined ? (scheduleConfig.include_holidays === true || scheduleConfig.include_holidays === 'true') : false);
    const bufferMinutes = normalizeBufferMinutes(tmpl.buffer_minutes || scheduleConfig.buffer_minutes, 20);
    const allowDelayedSubmission = tmpl.allow_delayed_submission !== undefined ? Boolean(tmpl.allow_delayed_submission) : Boolean(scheduleConfig.allow_delayed_submission);
    const completionMode = String(tmpl.completion_mode || scheduleConfig.completion_mode || 'INDIVIDUAL').toUpperCase() === 'ANY_ONE' ? 'ANY_ONE' : 'INDIVIDUAL';
    const windowMode = String(tmpl.window_mode || scheduleConfig.window_mode || 'AFTER_START').toUpperCase() === 'BEFORE_CUTOFF' ? 'BEFORE_CUTOFF' : 'AFTER_START';
    const enforceOfficeHours = tmpl.enforce_office_hours !== undefined ? Boolean(tmpl.enforce_office_hours) : Boolean(scheduleConfig.enforce_office_hours);

    setTemplateForm({
      title: `${tmpl.title} (Copy)`,
      description: tmpl.description || '',
      frequency: tmpl.frequency || 'DAILY',
      department: tmpl.department || 'General',
      category: tmpl.category || 'OPERATIONS',
      assignment_mode: assignmentMode,
      assigned_type: tmpl.assigned_type || 'EMPLOYEE',
      completion_mode: assignmentMode === 'SINGLE' ? 'INDIVIDUAL' : completionMode,
      assigned_employee_email: tmpl.assigned_employee_email || '',
      assigned_employee_name: tmpl.assigned_employee_name || '',
      daily_repetition_count: repCount,
      daily_slots: dailySlots,
      due_time: tmpl.due_time || (dailySlots[0]?.due_time || '18:00'),
      buffer_minutes: bufferMinutes,
      window_mode: windowMode,
      enforce_office_hours: enforceOfficeHours,
      allow_delayed_submission: allowDelayedSubmission,
      days_of_week: daysOfWeek,
      day_of_month: dayOfMonth,
      quarter_month: quarterMonth,
      half_yearly_month: halfYearlyMonth,
      month_of_year: monthOfYear,
      include_sundays: includeSundays,
      include_holidays: includeHolidays,
      items: (tmpl.items || []).map((it, idx) => ({
        ...it,
        id: `item_${Date.now()}_${idx + 1}`
      })),
      status: 'ACTIVE',
      is_active: true
    });
    setCustomBufferInput(String(bufferMinutes));
    showNotification(`📋 Template cloned! Modify Title, Schedule, Cutoff Time or Questions and save.`);
    setTemplateModalOpen(true);
  };

  const handleSetStatus = async (tmpl, newStatus) => {
    const statusClean = String(newStatus).toUpperCase();
    const isActive = statusClean === 'ACTIVE';

    // Optimistic update
    setTemplates(prev => prev.map(t => t.id === tmpl.id ? { ...t, status: statusClean, is_active: isActive } : t));
    setTogglingStatusId(tmpl.id);
    try {
      const res = await setChecklistTemplateStatus(tmpl.id, statusClean, effectiveTenantId);
      if (res.success) {
        showNotification(`Template set to ${statusClean === 'ACTIVE' ? '🟢 Active' : statusClean === 'DRAFT' ? '📝 Draft' : '🔴 Inactive'}`);
        loadEmployeeDashboard();
      } else {
        // Revert
        setTemplates(prev => prev.map(t => t.id === tmpl.id ? { ...t, status: tmpl.status, is_active: tmpl.is_active } : t));
        showNotification(res.error || 'Failed to update status', true);
      }
    } catch (e) {
      setTemplates(prev => prev.map(t => t.id === tmpl.id ? { ...t, status: tmpl.status, is_active: tmpl.is_active } : t));
      showNotification(e.message, true);
    } finally {
      setTogglingStatusId(null);
    }
  };

  const handleSaveTemplate = async (explicitStatus = null) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      const check = canPerformOfflineAction('checklistTemplateEdit');
      if (!check.allowed) {
        showNotification(check.reason, true);
        return;
      }
    }

    if (!templateForm.title.trim()) {
      showNotification('Please enter a template title', true);
      return;
    }
    if (templateForm.items.length === 0) {
      showNotification('Please add at least 1 checklist question/item', true);
      return;
    }

    const parsedBuffer = parseInt(String(customBufferInput).trim(), 10);
    if (String(customBufferInput).trim() === '' || isNaN(parsedBuffer) || parsedBuffer < 1 || parsedBuffer > 1440) {
      showNotification('Buffer Time valid integer between 1 and 1440 minutes (max 24 hours) hona chahiye.', true);
      return;
    }

    const activeWindowMode = String(templateForm.window_mode || 'AFTER_START').toUpperCase() === 'BEFORE_CUTOFF' ? 'BEFORE_CUTOFF' : 'AFTER_START';
    if (templateForm.enforce_office_hours && (templateForm.frequency === 'DAILY' || activeWindowMode === 'BEFORE_CUTOFF')) {
      const slotsToCheck = (templateForm.frequency === 'DAILY' && (templateForm.daily_repetition_count || 1) > 1 && Array.isArray(templateForm.daily_slots) && templateForm.daily_slots.length > 0)
        ? templateForm.daily_slots
        : [{ due_time: templateForm.due_time || '18:00', label: 'Slot' }];

      const outSlot = slotsToCheck.find((sl) => {
        const anchorMins = parseTimeToMinutes(sl.due_time || '18:00', 1080);
        const openMins = activeWindowMode === 'BEFORE_CUTOFF' ? (anchorMins - parsedBuffer) : anchorMins;
        const closeMins = activeWindowMode === 'BEFORE_CUTOFF' ? anchorMins : (anchorMins + parsedBuffer);
        return openMins < officeShiftBounds.startMins || closeMins > officeShiftBounds.endMins;
      });

      if (outSlot) {
        showNotification(
          `Window Office Shift (${officeShiftBounds.displayRange}) ke bahar jaa rahi hai! Please click "Adjust to Fit Shift", "Complete Before Cutoff", ya "Keep inside Office Shift" uncheck karein.`,
          true
        );
        return;
      }
    }

    const finalStatus = (explicitStatus || templateForm.status || 'ACTIVE').toUpperCase();
    const isActive = finalStatus === 'ACTIVE';

    try {
      const res = await saveChecklistTemplate({
        ...templateForm,
        buffer_minutes: parsedBuffer,
        window_mode: activeWindowMode,
        enforce_office_hours: Boolean(templateForm.enforce_office_hours),
        id: editingTemplate?.id,
        status: finalStatus,
        is_active: isActive,
        created_by: userName
      }, effectiveTenantId);

      if (res.success) {
        const statusMsg = finalStatus === 'ACTIVE' ? '✅ Published as Active!' : finalStatus === 'DRAFT' ? '📝 Saved as Draft!' : '🔴 Saved as Inactive!';
        showNotification(statusMsg);
        setTemplateModalOpen(false);
        loadTemplates();
        loadEmployeeDashboard();
      } else {
        showNotification(res.error || 'Failed to save template', true);
      }
    } catch (e) {
      showNotification(e.message, true);
    }
  };

  const handleDeleteTemplate = async (id) => {
    if (!window.confirm('Are you sure you want to delete this checklist template?')) return;
    try {
      const res = await deleteChecklistTemplate(id, effectiveTenantId);
      if (res.success) {
        showNotification('Template deleted');
        loadTemplates();
        loadEmployeeDashboard();
      }
    } catch (e) {
      showNotification(e.message, true);
    }
  };

  // ==========================================
  // VERIFICATION HANDLERS
  // ==========================================

  const handleOpenVerify = (sub) => {
    setVerifyingSubmission(sub);
    setVerifyRemarks('');
    setVerifyModalOpen(true);
  };

  const handleSaveVerification = async (status) => {
    if (!verifyingSubmission) return;
    try {
      const res = await verifyChecklistSubmission({
        submissionId: verifyingSubmission.id,
        verificationStatus: status,
        verifiedBy: userName,
        verificationRemarks: verifyRemarks,
        tenantId: effectiveTenantId
      });

      if (res.success) {
        showNotification(`Checklist marked as ${status}`);
        setVerifyModalOpen(false);
        loadCompliance();
      }
    } catch (e) {
      showNotification(e.message, true);
    }
  };

  return (
    <div className="p-0 flex flex-col gap-3.5 h-full overflow-y-auto text-ink">
      
      {/* Toast Alert */}
      {successMsg && (
        <div className="px-4 py-3 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-solid border-emerald-500/30 rounded-xl flex items-center gap-2.5 font-semibold text-xs shadow-xs">
          <CheckCircle2 size={16} className="shrink-0 text-emerald-600" />
          <span>{successMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div className="px-4 py-3 bg-red-500/10 text-red-700 dark:text-red-400 border border-solid border-red-500/30 rounded-xl flex items-center gap-2.5 font-semibold text-xs shadow-xs">
          <AlertCircle size={16} className="shrink-0 text-red-600" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Header Banner */}
      <div
        style={{
          background: 'var(--crm-config-banner-background, linear-gradient(135deg, #1e293b 0%, #0f172a 100%))',
          color: 'var(--crm-config-banner-text, #ffffff)',
          borderColor: 'var(--crm-config-banner-badge-border, transparent)',
          boxShadow: 'var(--crm-config-banner-shadow, 0 4px 14px rgba(15,23,42,0.1))'
        }}
        className="border border-solid px-3 py-2.5 sm:px-5 sm:py-4 rounded-xl sm:rounded-2xl flex flex-wrap justify-between items-center gap-2.5 sm:gap-4"
      >
        <div className="flex-1 min-w-0 sm:min-w-[240px]">
          <div className="flex items-center gap-2.5 mb-1 flex-wrap">
            <div
              style={{
                background: 'var(--crm-config-banner-badge-bg, rgba(59, 130, 246, 0.2))',
                borderColor: 'var(--crm-config-banner-badge-border, rgba(59, 130, 246, 0.35))'
              }}
              className="w-8 h-8 rounded-xl border border-solid flex items-center justify-center shrink-0"
            >
              <CheckSquare size={17} />
            </div>
            <h1 className="text-base md:text-xl font-bold m-0 leading-tight tracking-tight">Smart Checklist Management</h1>
            <span
              style={{
                background: 'var(--crm-config-banner-badge-bg, rgba(59, 130, 246, 0.2))',
                color: 'var(--crm-config-banner-badge-text, #93c5fd)',
                borderColor: 'var(--crm-config-banner-badge-border, rgba(59, 130, 246, 0.4))'
              }}
              className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full border border-solid inline-flex items-center gap-1 whitespace-nowrap max-w-full overflow-hidden text-ellipsis"
            >
              <Building size={12} className="shrink-0" />
              <span>Workspace: {userCompany || 'Default'}</span>
            </span>
          </div>
          <p style={{ color: 'var(--crm-config-banner-muted, rgba(255,255,255,0.82))' }} className="hidden md:block mt-0.5 mb-0 text-xs sm:text-[13px] leading-snug">
            Daily, Weekly, 15-Day, Monthly, Quarterly, 6-Month, &amp; 1-Year Recurring Operations Engine
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isManager && (
            <button
              type="button"
              onClick={handleOpenNewTemplate}
              style={{
                background: 'var(--crm-theme-accent, #4f46e5)',
                color: 'var(--crm-theme-on-accent, #ffffff)'
              }}
              className="border-0 px-4 py-2 rounded-xl inline-flex items-center gap-1.5 font-semibold text-xs whitespace-nowrap shrink-0 cursor-pointer shadow-xs hover:opacity-95 active:scale-[0.99] transition-all"
            >
              <Plus size={15} /> <span>Create Template</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (activeTab === 'dashboard') {
                loadCompliance();
                loadTemplates();
                loadEmployeeDashboard();
              } else if (activeTab === 'my_checklists') {
                loadEmployeeDashboard();
              } else if (activeTab === 'templates') {
                loadTemplates();
              } else if (activeTab === 'compliance') {
                loadCompliance();
              }
            }}
            style={{
              background: 'var(--crm-theme-raised, rgba(255,255,255,0.14))',
              color: 'var(--crm-config-banner-text, #ffffff)',
              borderColor: 'var(--crm-theme-border, rgba(255,255,255,0.22))'
            }}
            className="border border-solid px-3.5 py-2 rounded-xl cursor-pointer inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap shrink-0 hover:opacity-90 transition-all"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Frequency Pill Bar (for My Checklists, Templates, Compliance) */}
      {activeTab !== 'dashboard' && (
        <div className="crm-saas-card px-2.5 py-2 md:px-3.5 md:py-2.5 flex gap-1.5 flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar md:flex-wrap items-center">
          <span className="hidden md:inline text-[11px] font-bold uppercase tracking-wider text-muted mr-1.5 shrink-0">
            Schedule Frequencies
          </span>

          {/* ALL CHECKLISTS PILL TAB */}
          <button
            type="button"
            onClick={() => setSelectedFrequency('ALL')}
            className={`shrink-0 whitespace-nowrap px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 border border-solid transition-all ${
              selectedFrequency === 'ALL'
                ? 'bg-accent text-white border-accent shadow-xs'
                : 'bg-raised text-ink border-line hover:bg-surface'
            }`}
          >
            <span>📋</span>
            <span>All Checklists</span>
          </button>

          {FREQUENCIES_CONFIG.map(freq => {
            const isSelected = selectedFrequency === freq.id;
            return (
              <button
                key={freq.id}
                type="button"
                onClick={() => setSelectedFrequency(freq.id)}
                className={`shrink-0 whitespace-nowrap px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 border border-solid transition-all ${
                  isSelected
                    ? 'text-white shadow-xs'
                    : 'bg-raised text-ink border-line hover:bg-surface'
                }`}
                style={isSelected ? {
                  backgroundColor: freq.badgeColor,
                  borderColor: freq.badgeColor,
                  boxShadow: `0 2px 6px ${freq.badgeColor}38`
                } : undefined}
              >
                <span>{freq.icon}</span>
                <span>{freq.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 0: CHECKLIST DASHBOARD (PERFORMANCE & ANALYTICS)                      */}
      {/* ========================================================================= */}
      {activeTab === 'dashboard' && (
        <div className="flex flex-col gap-4">
          {/* Top Filter & Scope Header */}
          <div className="crm-saas-card p-3 sm:p-5 flex justify-between items-center flex-wrap gap-2.5 sm:gap-4">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-accent/10 border border-solid border-accent/25 text-accent flex items-center justify-center shrink-0">
                <TrendingUp size={20} />
              </div>
              <div className="min-w-0">
                <h2 className="m-0 text-[15px] md:text-lg font-bold text-ink tracking-tight">
                  Checklist Performance &amp; Compliance Analytics
                </h2>
                <p className="hidden md:block mt-0.5 mb-0 text-xs sm:text-[13px] text-muted">
                  {dashboardScope === 'MY_PERFORMANCE'
                    ? `Personal compliance score, on-time punctuality & completion rate for ${userName}`
                    : `Company-wide accountability overview, team rankings & department compliance`}
                </p>
              </div>
            </div>

            {/* Controls: Scope Switcher & Timeframe Selector */}
            <div className="flex items-center gap-2 sm:gap-2.5 flex-wrap w-full sm:w-auto">
              {/* Scope Switcher (for Admin/Manager) */}
              {isManager && (
                <div className="crm-saas-pill-track">
                  <button
                    type="button"
                    onClick={() => setDashboardScope('COMPANY_WIDE')}
                    className={`border-0 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 transition-all ${
                      dashboardScope === 'COMPANY_WIDE'
                        ? 'bg-accent text-white shadow-xs'
                        : 'bg-transparent text-muted hover:text-ink'
                    }`}
                  >
                    <Building size={13} /> Company
                  </button>
                  {isReportingManager && (
                    <button
                      type="button"
                      onClick={() => setDashboardScope('MY_TEAM')}
                      className={`border-0 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 transition-all ${
                        dashboardScope === 'MY_TEAM'
                          ? 'bg-accent text-white shadow-xs'
                          : 'bg-transparent text-muted hover:text-ink'
                      }`}
                    >
                      <User size={13} /> My Team
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setDashboardScope('MY_PERFORMANCE')}
                    className={`border-0 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 transition-all ${
                      dashboardScope === 'MY_PERFORMANCE'
                        ? 'bg-accent text-white shadow-xs'
                        : 'bg-transparent text-muted hover:text-ink'
                    }`}
                  >
                    <Award size={13} /> My Score
                  </button>
                </div>
              )}

              {/* Quick Date Presets DateRangePicker */}
              <DateRangePicker
                preset={dashboardDatePreset}
                startDate={dashboardStartDate}
                endDate={dashboardEndDate}
                allowAllTime={true}
                title="Select Performance Date Range"
                onChange={({ preset, startDate, endDate }) => {
                  setDashboardDatePreset(preset);
                  setDashboardStartDate(startDate);
                  setDashboardEndDate(endDate);
                }}
              />

              {/* Department filter (when Company mode) */}
              {dashboardScope === 'COMPANY_WIDE' && availableDepartments.length > 0 && (
                <select
                  value={dashboardDeptFilter}
                  onChange={(e) => setDashboardDeptFilter(e.target.value)}
                  className="crm-saas-input w-full sm:w-auto px-3 py-2 text-xs font-semibold cursor-pointer"
                >
                  <option value="ALL">All Departments</option>
                  {availableDepartments.map(d => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              )}
            </div>
          </div>

          {/* KPI METRIC CARDS ROW */}
          {dashboardScope === 'MY_PERFORMANCE' ? (
            /* 1. PERSONAL METRIC CARDS (EMPLOYEE VIEW) */
            <div className="lux-stagger grid grid-cols-2 gap-2 md:gap-3.5 lg:grid-cols-5">
              {/* Card 1: My Compliance Score */}
              <div className="col-span-2 md:col-span-1 crm-saas-card crm-saas-card-interactive p-2.5 md:p-4 flex flex-col justify-between gap-1.5 md:gap-2.5 border-blue-500/30 bg-blue-500/5">
                <div className="text-xs md:text-[11px] font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400 flex items-center justify-between gap-2">
                  <span>🏆 My Compliance</span>
                  <span className="text-[11px] md:text-[10px] font-bold bg-blue-600 text-white px-2 py-0.5 rounded-full whitespace-nowrap">
                    {analyticsData.myScore >= 90 ? '🌟 Star' : analyticsData.myScore >= 75 ? '👍 Good' : '🚨 Low'}
                  </span>
                </div>
                <div className="text-2xl md:text-3xl font-extrabold text-blue-600 dark:text-blue-400 tabular-nums tracking-tight">
                  {analyticsData.myScore}%
                </div>
                <div className="w-full h-1.5 bg-blue-500/20 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      analyticsData.myScore >= 90 ? 'bg-emerald-500' : analyticsData.myScore >= 75 ? 'bg-amber-500' : 'bg-red-500'
                    }`}
                    style={{ width: `${analyticsData.myScore}%` }}
                  />
                </div>
                <div className="text-xs md:text-[11px] text-muted tabular-nums">
                  {analyticsData.myCompleted} completed out of {analyticsData.myAssigned} assigned
                </div>
              </div>

              {/* Card 2: Total Assigned */}
              <div className="crm-saas-card crm-saas-card-interactive p-2.5 md:p-4 flex flex-col justify-between gap-1.5 md:gap-2">
                <div className="text-xs md:text-[11px] font-bold uppercase tracking-wider text-muted flex items-center gap-1.5">
                  <Layers size={14} className="text-blue-500 shrink-0" /> My Assigned Slots
                </div>
                <div className="text-xl md:text-3xl font-extrabold text-ink tabular-nums tracking-tight">
                  {analyticsData.myAssigned}
                </div>
                <div className="text-xs md:text-[11px] text-muted">
                  Scheduled slots for you
                </div>
              </div>

              {/* Card 3: Completed On-Time */}
              <div className="crm-saas-card crm-saas-card-interactive p-2.5 md:p-4 flex flex-col justify-between gap-1.5 md:gap-2 border-emerald-500/30 bg-emerald-500/5">
                <div className="text-xs md:text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                  <CheckCircle2 size={14} className="text-emerald-500 shrink-0" /> Completed On-Time
                </div>
                <div className="text-xl md:text-3xl font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums tracking-tight">
                  {analyticsData.myCompletedOnTime}
                </div>
                <div className="text-xs md:text-[11px] text-muted">
                  Submitted within buffer window
                </div>
              </div>

              {/* Card 4: Completed Late */}
              <div className={`crm-saas-card crm-saas-card-interactive p-2.5 md:p-4 flex flex-col justify-between gap-1.5 md:gap-2 ${
                analyticsData.myCompletedLate > 0 ? 'border-amber-500/35 bg-amber-500/5' : ''
              }`}>
                <div className={`text-xs md:text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 ${
                  analyticsData.myCompletedLate > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-muted'
                }`}>
                  <Clock size={14} className={analyticsData.myCompletedLate > 0 ? 'text-amber-500 shrink-0' : 'text-muted shrink-0'} /> Completed Late
                </div>
                <div className={`text-xl md:text-3xl font-extrabold tabular-nums tracking-tight ${
                  analyticsData.myCompletedLate > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-ink'
                }`}>
                  {analyticsData.myCompletedLate}
                </div>
                <div className="text-xs md:text-[11px] text-muted">
                  Submitted past buffer window
                </div>
              </div>

              {/* Card 5: Missed / Expired Slots */}
              <div className={`crm-saas-card crm-saas-card-interactive p-2.5 md:p-4 flex flex-col justify-between gap-1.5 md:gap-2 ${
                analyticsData.myMissedToday > 0 ? 'border-red-500/35 bg-red-500/5' : ''
              }`}>
                <div className={`text-xs md:text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 ${
                  analyticsData.myMissedToday > 0 ? 'text-red-600 dark:text-red-400' : 'text-muted'
                }`}>
                  <AlertTriangle size={14} className={analyticsData.myMissedToday > 0 ? 'text-red-500 shrink-0' : 'text-muted shrink-0'} /> Missed / Expired
                </div>
                <div className={`text-xl md:text-3xl font-extrabold tabular-nums tracking-tight ${
                  analyticsData.myMissedToday > 0 ? 'text-red-600 dark:text-red-400' : 'text-ink'
                }`}>
                  {analyticsData.myMissedToday}
                </div>
                <div className="text-xs md:text-[11px] text-muted">
                  Slots expired without submission
                </div>
              </div>
            </div>
          ) : (
            /* 2. COMPANY / TEAM METRIC CARDS (ADMIN & MANAGER VIEW) */
            <div className="lux-stagger grid grid-cols-2 gap-2 md:gap-3.5 lg:grid-cols-3 xl:grid-cols-6">
              {/* Card 1: Company Compliance Score */}
              <div className="crm-saas-card crm-saas-card-interactive p-2.5 md:p-4 flex flex-col justify-between gap-1.5 md:gap-2.5 border-blue-500/30 bg-blue-500/5">
                <div className="text-xs md:text-[11px] font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400 flex items-center justify-between gap-1.5 flex-wrap">
                  <span>🏢 Compliance</span>
                  <span className={`text-[11px] md:text-[10px] font-bold text-white px-2 py-0.5 rounded-full inline-flex items-center gap-1 whitespace-nowrap shrink-0 ${
                    analyticsData.companyScore >= 90 ? 'bg-emerald-600' : analyticsData.companyScore >= 75 ? 'bg-amber-600' : 'bg-red-600'
                  }`}>
                    {analyticsData.companyScore >= 90 ? '🌟 Healthy' : analyticsData.companyScore >= 75 ? '⚠️ Moderate' : '🚨 Critical'}
                  </span>
                </div>
                <div className="text-xl md:text-3xl font-extrabold text-blue-600 dark:text-blue-400 tabular-nums tracking-tight">
                  {analyticsData.companyScore}%
                </div>
                <div className="w-full h-1.5 bg-blue-500/20 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      analyticsData.companyScore >= 90 ? 'bg-emerald-500' : analyticsData.companyScore >= 75 ? 'bg-amber-500' : 'bg-red-500'
                    }`}
                    style={{ width: `${analyticsData.companyScore}%` }}
                  />
                </div>
                <div className="text-xs md:text-[11px] text-muted tabular-nums">
                  {analyticsData.companyCompleted} done / {analyticsData.totalCompanyAssigned} assigned
                </div>
              </div>

              {/* Card 2: Total Assigned */}
              <div className="crm-saas-card crm-saas-card-interactive p-2.5 md:p-4 flex flex-col justify-between gap-1.5 md:gap-2">
                <div className="text-xs md:text-[11px] font-bold uppercase tracking-wider text-muted flex items-center gap-1.5">
                  <Layers size={14} className="text-blue-500 shrink-0" /> Total Assigned
                </div>
                <div className="text-xl md:text-3xl font-extrabold text-ink tabular-nums tracking-tight">
                  {analyticsData.totalCompanyAssigned}
                </div>
                <div className="text-xs md:text-[11px] text-muted">
                  Across all active staff
                </div>
              </div>

              {/* Card 3: Total On-Time Completed */}
              <div className="crm-saas-card crm-saas-card-interactive p-2.5 md:p-4 flex flex-col justify-between gap-1.5 md:gap-2 border-emerald-500/30 bg-emerald-500/5">
                <div className="text-xs md:text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                  <CheckCircle2 size={14} className="text-emerald-500 shrink-0" /> On-Time
                </div>
                <div className="text-xl md:text-3xl font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums tracking-tight">
                  {analyticsData.totalCompanyOnTime ?? 0}
                </div>
                <div className="text-xs md:text-[11px] text-muted">
                  Inside buffer window
                </div>
              </div>

              {/* Card 4: Total Late Completed */}
              <div className={`crm-saas-card crm-saas-card-interactive p-2.5 md:p-4 flex flex-col justify-between gap-1.5 md:gap-2 ${
                (analyticsData.totalCompanyLate || 0) > 0 ? 'border-amber-500/35 bg-amber-500/5' : ''
              }`}>
                <div className={`text-xs md:text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 ${
                  (analyticsData.totalCompanyLate || 0) > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-muted'
                }`}>
                  <Clock size={14} className={(analyticsData.totalCompanyLate || 0) > 0 ? 'text-amber-500 shrink-0' : 'text-muted shrink-0'} /> Late / Delayed
                </div>
                <div className={`text-xl md:text-3xl font-extrabold tabular-nums tracking-tight ${
                  (analyticsData.totalCompanyLate || 0) > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-ink'
                }`}>
                  {analyticsData.totalCompanyLate ?? 0}
                </div>
                <div className="text-xs md:text-[11px] text-muted">
                  After buffer window
                </div>
              </div>

              {/* Card 5: Total Missed */}
              <div className={`crm-saas-card crm-saas-card-interactive p-2.5 md:p-4 flex flex-col justify-between gap-1.5 md:gap-2 ${
                analyticsData.companyMissed > 0 ? 'border-red-500/35 bg-red-500/5' : ''
              }`}>
                <div className={`text-xs md:text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 ${
                  analyticsData.companyMissed > 0 ? 'text-red-600 dark:text-red-400' : 'text-muted'
                }`}>
                  <AlertTriangle size={14} className={analyticsData.companyMissed > 0 ? 'text-red-500 shrink-0' : 'text-muted shrink-0'} /> Total Missed
                </div>
                <div className={`text-xl md:text-3xl font-extrabold tabular-nums tracking-tight ${
                  analyticsData.companyMissed > 0 ? 'text-red-600 dark:text-red-400' : 'text-ink'
                }`}>
                  {analyticsData.companyMissed}
                </div>
                <div className="text-xs md:text-[11px] text-muted">
                  Expired without filling
                </div>
              </div>

              {/* Card 6: Active Participating Employees */}
              <div className="crm-saas-card crm-saas-card-interactive p-2.5 md:p-4 flex flex-col justify-between gap-1.5 md:gap-2">
                <div className="text-xs md:text-[11px] font-bold uppercase tracking-wider text-muted flex items-center gap-1.5">
                  <User size={14} className="text-indigo-500 shrink-0" /> Assigned Staff
                </div>
                <div className="text-xl md:text-3xl font-extrabold text-ink tabular-nums tracking-tight">
                  {analyticsData.activeEmployeesCount}
                </div>
                <div className="text-xs md:text-[11px] text-muted">
                  Employees with checklists
                </div>
              </div>
            </div>
          )}

          {/* MIDDLE SECTION: BREAKDOWN CARDS */}
          {dashboardScope === 'MY_PERFORMANCE' ? (
            /* Personal Breakdown Table & Recent Activity */
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Left: My Checklists Breakdown */}
              <div className="crm-saas-card p-5">
                <h3 className="m-0 mb-4 text-sm sm:text-base font-bold text-ink flex items-center gap-2 tracking-tight">
                  <span>📋</span> My Checklists Performance Breakdown
                </h3>

                {analyticsData.myChecklistsBreakdown.length === 0 ? (
                  <div className="text-center py-10 px-4 text-muted text-xs">
                    No submission history recorded in this timeframe.
                  </div>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    {analyticsData.myChecklistsBreakdown.map((item, idx) => (
                      <div key={idx} className="bg-raised border border-solid border-line rounded-xl px-4 py-3 flex justify-between items-center gap-3">
                        <div className="min-w-0">
                          <div className="font-bold text-sm text-ink truncate">
                            {item.title}
                          </div>
                          <div className="text-xs text-muted mt-0.5">
                            {item.frequency} • {item.department} • Total: {item.total} runs
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border border-solid border-emerald-500/25 tabular-nums">
                            {item.total} Completed
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Right: My Recent Activity Timeline */}
              <div className="crm-saas-card p-5">
                <h3 className="m-0 mb-4 text-sm sm:text-base font-bold text-ink flex items-center gap-2 tracking-tight">
                  <span>🕒</span> My Recent Execution History
                </h3>

                {analyticsData.myRecentLogs.length === 0 ? (
                  <div className="text-center py-10 px-4 text-muted text-xs">
                    No recent submissions found.
                  </div>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    {analyticsData.myRecentLogs.map((log, idx) => (
                      <div key={idx} className="border-0 border-l-[3px] border-solid border-emerald-500 bg-raised px-3.5 py-2.5 rounded-r-xl flex justify-between items-center gap-3">
                        <div className="min-w-0">
                          <div className="font-bold text-xs sm:text-sm text-ink truncate">
                            {log.template_title || 'Checklist Execution'}
                          </div>
                          <div className="text-[11px] text-muted mt-0.5 tabular-nums">
                            {log.submitted_at ? new Date(log.submitted_at).toLocaleString('en-IN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'Recently'}
                          </div>
                        </div>

                        <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border border-solid border-emerald-500/25 whitespace-nowrap shrink-0">
                          ✓ Completed
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* Company / Team Visualizations */
            <>
              {/* Department Compliance Grid & Delay Bottlenecks */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
                {/* Department Compliance Distribution */}
                <div className="crm-saas-card p-5 flex flex-col">
                  <h3 className="m-0 mb-4 text-sm sm:text-base font-bold text-ink flex items-center gap-2 tracking-tight">
                    <Building size={17} className="text-accent" /> Department-wise Executions
                  </h3>

                  {analyticsData.departmentStats.length === 0 ? (
                    <div className="text-center py-10 px-4 text-muted text-xs flex-1 flex items-center justify-center">
                      No department data available in this timeframe.
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2.5 flex-1 max-h-[340px] overflow-y-auto pr-1">
                      {analyticsData.departmentStats.map((dept, idx) => (
                        <div key={idx} className="bg-raised border border-solid border-line rounded-xl px-4 py-3 flex flex-col gap-2">
                          <div className="flex justify-between items-center gap-2">
                            <span className="font-bold text-xs sm:text-sm text-ink truncate">
                              🏢 {dept.name}
                            </span>
                            <span className={`font-bold text-xs tabular-nums whitespace-nowrap ${
                              dept.complianceRate >= 90 ? 'text-emerald-600 dark:text-emerald-400' : dept.complianceRate >= 70 ? 'text-amber-600 dark:text-amber-400' : 'text-red-600 dark:text-red-400'
                            }`}>
                              {dept.totalCompleted} / {dept.totalAssigned} ({dept.complianceRate}%)
                            </span>
                          </div>

                          <div className="w-full h-1.5 bg-line rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${
                                dept.complianceRate >= 90 ? 'bg-emerald-500' : dept.complianceRate >= 70 ? 'bg-amber-500' : 'bg-red-500'
                              }`}
                              style={{ width: `${dept.complianceRate}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Top Active Checklists */}
                <div className="crm-saas-card p-5 flex flex-col">
                  <h3 className="m-0 mb-4 text-sm sm:text-base font-bold text-ink flex items-center gap-2 tracking-tight">
                    <Layers size={17} className="text-accent" /> Top Executed Checklist Templates
                  </h3>

                  {analyticsData.topChecklists.length === 0 ? (
                    <div className="text-center py-10 px-4 text-muted text-xs flex-1 flex items-center justify-center">
                      No checklists recorded in this timeframe.
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2.5 flex-1 max-h-[340px] overflow-y-auto pr-1">
                      {analyticsData.topChecklists.map((item, idx) => (
                        <div key={idx} className="bg-raised border border-solid border-line rounded-xl px-4 py-3 flex justify-between items-center gap-3">
                          <div className="min-w-0">
                            <div className="font-bold text-xs sm:text-sm text-ink truncate">
                              {item.title}
                            </div>
                            <div className="text-[11px] text-muted mt-0.5">
                              Frequency: {item.frequency}
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <span className="text-xs font-bold bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border border-solid border-emerald-500/25 px-2.5 py-1 rounded-full tabular-nums">
                              {item.total} Done
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* BOTTOM SECTION: EMPLOYEE COMPLIANCE LEADERBOARD TABLE */}
              <div className="crm-saas-card p-5">
                <div className="flex justify-between items-center flex-wrap gap-3 mb-4">
                  <div>
                    <h3 className="m-0 text-sm sm:text-base font-bold text-ink flex items-center gap-2 tracking-tight">
                      <Award size={18} className="text-amber-500" /> Employee Compliance Leaderboard &amp; Accountability Ranking
                    </h3>
                    <p className="hidden md:block mt-0.5 mb-0 text-xs text-muted">
                      Rankings based on overall checklist completion rate &amp; on-time punctuality in the selected timeframe
                    </p>
                  </div>

                  {/* Search and score filter */}
                  <div className="flex items-center gap-2 flex-wrap w-full md:w-auto">
                    <div className="relative flex items-center w-full sm:w-auto">
                      <Search size={14} className="absolute left-3 text-muted pointer-events-none" />
                      <input
                        type="text"
                        placeholder="Search employee..."
                        value={dashboardSearchEmployee}
                        onChange={(e) => setDashboardSearchEmployee(e.target.value)}
                        className="crm-saas-input pl-8 pr-3 py-1.5 text-xs w-full sm:w-48 md:w-56"
                      />
                    </div>

                    <div className="crm-saas-pill-track flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar md:flex-wrap max-w-full">
                      {[
                        { id: 'ALL', label: 'All Staff' },
                        { id: 'HIGH', label: '⭐ >90%' },
                        { id: 'MEDIUM', label: '⚠️ 70-90%' },
                        { id: 'LOW', label: '🚨 <70%' }
                      ].map(f => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setDashboardLeaderboardScoreFilter(f.id)}
                          className={`shrink-0 whitespace-nowrap border-0 rounded-lg px-2.5 py-1 text-xs md:text-[11px] font-semibold cursor-pointer transition-all ${
                            dashboardLeaderboardScoreFilter === f.id
                              ? 'bg-surface text-ink shadow-xs'
                              : 'bg-transparent text-muted hover:text-ink'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {analyticsData.leaderboard.length === 0 ? (
                  <div className="text-center py-12 px-4 text-muted text-xs">
                    No employee submission records found matching your filters.
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-solid border-line">
                    <MobileTableView id="Checklist/ChecklistModule-1"><table className="w-full border-collapse text-left">
                      <thead>
                        <tr className="bg-raised border-0 border-b border-solid border-line">
                          <th className="px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-muted">Rank</th>
                          <th className="px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-muted">Employee</th>
                          <th className="px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-muted">Department</th>
                          <th className="px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-muted text-center min-w-[96px] whitespace-nowrap">Assigned</th>
                          <th className="px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 text-center min-w-[96px] whitespace-nowrap">🟢 On-Time</th>
                          <th className="px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400 text-center min-w-[96px] whitespace-nowrap">⚠️ Delayed</th>
                          <th className="px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-red-600 dark:text-red-400 text-center min-w-[96px] whitespace-nowrap">❌ Missed</th>
                          <th className="px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-muted min-w-[160px]">Compliance Score</th>
                          <th className="px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-muted text-center">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {analyticsData.leaderboard.map((emp, idx) => {
                          const rankIcon = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`;
                          return (
                            <tr key={emp.email} className="border-0 border-b border-solid border-line last:border-b-0 hover:bg-raised/60 transition-colors">
                              <td className="px-4 py-3 font-bold text-sm tabular-nums text-ink">
                                {rankIcon}
                              </td>
                              <td className="px-4 py-3">
                                <div className="font-semibold text-sm text-ink">
                                  {emp.name}
                                </div>
                                <div className="text-[11px] text-muted">
                                  {emp.email}
                                </div>
                              </td>
                              <td className="px-4 py-3 text-xs text-muted">
                                {emp.department}
                              </td>
                              <td className="px-4 py-3 text-center font-bold text-sm tabular-nums text-ink">
                                {emp.assigned}
                              </td>
                              <td className="px-4 py-3 text-center font-bold text-sm tabular-nums text-emerald-600 dark:text-emerald-400">
                                {emp.completedOnTime}
                              </td>
                              <td className={`px-4 py-3 text-center font-bold text-sm tabular-nums ${
                                emp.completedLate > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-muted'
                              }`}>
                                {emp.completedLate}
                              </td>
                              <td className={`px-4 py-3 text-center font-bold text-sm tabular-nums ${
                                emp.missed > 0 ? 'text-red-600 dark:text-red-400' : 'text-muted'
                              }`}>
                                {emp.missed}
                              </td>
                              <td className="px-4 py-3 min-w-[150px]">
                                <div className="flex items-center gap-2.5">
                                  <div className="flex-1 h-1.5 bg-line rounded-full overflow-hidden">
                                    <div
                                      className={`h-full rounded-full ${
                                        emp.complianceRate >= 90 ? 'bg-emerald-500' : emp.complianceRate >= 75 ? 'bg-amber-500' : 'bg-red-500'
                                      }`}
                                      style={{ width: `${emp.complianceRate}%` }}
                                    />
                                  </div>
                                  <span className={`font-bold text-xs tabular-nums min-w-[38px] text-right ${
                                    emp.complianceRate >= 90 ? 'text-emerald-600 dark:text-emerald-400' : emp.complianceRate >= 75 ? 'text-amber-600 dark:text-amber-400' : 'text-red-600 dark:text-red-400'
                                  }`}>
                                    {emp.complianceRate}%
                                  </span>
                                </div>
                              </td>
                              <td className="px-4 py-3 text-center">
                                <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border border-solid whitespace-nowrap ${
                                  emp.rating === 'STAR'
                                    ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/25'
                                    : emp.rating === 'RELIABLE'
                                      ? 'bg-amber-500/12 text-amber-700 dark:text-amber-400 border-amber-500/25'
                                      : 'bg-red-500/12 text-red-700 dark:text-red-400 border-red-500/25'
                                }`}>
                                  {emp.rating === 'STAR' ? '🌟 Star' : emp.rating === 'RELIABLE' ? '👍 Reliable' : '🚨 At Risk'}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table></MobileTableView>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 1: MY CHECKLISTS (EMPLOYEE EXECUTION STATION)                         */}
      {/* ========================================================================= */}
      {activeTab === 'my_checklists' && (
        <div className="flex flex-col gap-3.5">
          {/* ========================================================================= */}
          {/* 1. TOP SECTION: CHECKLIST DASHBOARD & DATE NAVIGATOR                      */}
          {/* ========================================================================= */}
          <div className="crm-saas-card p-3 md:p-5 flex flex-col gap-2.5 md:gap-3.5">
            {/* Row 1: Title + Quick Date Navigation Bar */}
            <div className="flex justify-between items-center flex-wrap gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-accent/10 border border-solid border-accent/25 text-accent flex items-center justify-center shrink-0 text-base">
                  📊
                </div>
                <div className="min-w-0">
                  <h2 className="m-0 text-[15px] md:text-lg font-bold text-ink tracking-tight">
                    Checklist Execution Dashboard
                  </h2>
                  <p className="hidden md:block mt-0.5 mb-0 text-xs text-muted">
                    Live time-window schedule monitoring &amp; daily compliance rate for {userName}
                  </p>
                </div>
              </div>

              {/* Date Navigator Controls */}
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => handleShiftDate(-1)}
                  className="crm-saas-btn-secondary px-3 py-1.5 text-xs font-semibold cursor-pointer inline-flex items-center gap-1"
                  title="Previous Day"
                >
                  <ChevronLeft size={14} /> Yesterday
                </button>

                <button
                  type="button"
                  onClick={handleSetToday}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 border border-solid transition-all ${
                    isToday
                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                      : 'bg-raised text-ink border-line hover:bg-surface'
                  }`}
                >
                  <Calendar size={13} /> Today
                </button>

                <button
                  type="button"
                  onClick={() => handleShiftDate(1)}
                  className="crm-saas-btn-secondary px-3 py-1.5 text-xs font-semibold cursor-pointer inline-flex items-center gap-1"
                  title="Next Day"
                >
                  Tomorrow <ChevronRight size={14} />
                </button>

                {/* Calendar Date Picker Input */}
                <div className="flex items-center relative">
                  <input
                    type="date"
                    value={dashboardDate}
                    onChange={(e) => setDashboardDate(e.target.value)}
                    className="crm-saas-input px-2.5 py-1.5 text-xs font-semibold cursor-pointer tabular-nums"
                  />
                </div>
              </div>
            </div>

            {/* Row 2: Status Notice Banner (if past date, future date, Sunday or Holiday) */}
            {isPastDate && (
              <div className="bg-blue-500/8 border border-solid border-blue-500/25 rounded-xl px-3.5 py-2.5 text-xs text-blue-700 dark:text-blue-300 flex items-center gap-2">
                <span>📜</span>
                <span>
                  <strong>Historical View ({new Date(`${dashboardDate}T12:00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })}):</strong> Showing past checklist records in <strong>View-Only Mode</strong>. Past expired slots are closed for submissions.
                </span>
              </div>
            )}

            {isFutureDate && (
              <div className="bg-raised border border-solid border-line rounded-xl px-3.5 py-2.5 text-xs text-muted flex items-center gap-2">
                <Lock size={14} className="shrink-0" />
                <span>
                  <strong>Upcoming Schedule ({new Date(`${dashboardDate}T12:00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })}):</strong> Checklists will unlock and become fillable on this scheduled date.
                </span>
              </div>
            )}

            {/* Row 3: 7 High-Impact KPI Metric Cards (Interactive Clickable Filters) */}
            <div className="lux-stagger grid grid-cols-2 gap-2 md:grid-cols-3 md:gap-2.5 lg:grid-cols-7">
              {/* Card 1: TOTAL SLOTS */}
              <div
                role="button"
                tabIndex={0}
                onClick={() => setDashboardStatusFilter('ALL')}
                title="Click to show all scheduled slots"
                className={`rounded-xl p-2.5 md:p-3 flex flex-col gap-0.5 md:gap-1 cursor-pointer select-none transition-all border border-solid ${
                  dashboardStatusFilter === 'ALL'
                    ? 'bg-indigo-500/10 border-indigo-500 ring-2 ring-indigo-500/20 shadow-xs'
                    : 'bg-raised border-line hover:border-indigo-500/40'
                }`}
              >
                <div className={`text-xs md:text-[11px] font-bold uppercase tracking-wide flex items-center justify-between gap-1 ${
                  dashboardStatusFilter === 'ALL' ? 'text-indigo-600 dark:text-indigo-400' : 'text-muted'
                }`}>
                  <span className="inline-flex items-center gap-1"><span>📋</span> Total</span>
                  {dashboardStatusFilter === 'ALL' && (
                    <span className="text-[10px] md:text-[9px] bg-indigo-600 text-white px-1.5 py-0.5 rounded font-bold">ON</span>
                  )}
                </div>
                <div className={`text-lg md:text-xl font-extrabold tabular-nums ${
                  dashboardStatusFilter === 'ALL' ? 'text-indigo-600 dark:text-indigo-400' : 'text-ink'
                }`}>
                  {dashboardMetrics.total}
                </div>
                <div className="text-xs md:text-[11px] text-muted">Scheduled slots</div>
              </div>

              {/* Card 2: Open Now (Active On-Time) */}
              <div
                role="button"
                tabIndex={0}
                onClick={() => setDashboardStatusFilter(dashboardStatusFilter === 'OPEN_NOW' ? 'ALL' : 'OPEN_NOW')}
                title="Click to filter by open checklists in buffer window"
                className={`rounded-xl p-2.5 md:p-3 flex flex-col gap-0.5 md:gap-1 cursor-pointer select-none transition-all border border-solid ${
                  dashboardStatusFilter === 'OPEN_NOW'
                    ? 'bg-emerald-500/15 border-emerald-600 ring-2 ring-emerald-500/25 shadow-xs'
                    : dashboardMetrics.openOnTime > 0
                      ? 'bg-emerald-500/8 border-emerald-500/35 hover:border-emerald-500'
                      : 'bg-raised border-line hover:border-emerald-500/40'
                }`}
              >
                <div className="text-xs md:text-[11px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-400 flex items-center justify-between gap-1">
                  <span className="inline-flex items-center gap-1"><span>🟢</span> Open</span>
                  {dashboardStatusFilter === 'OPEN_NOW' && (
                    <span className="text-[10px] md:text-[9px] bg-emerald-600 text-white px-1.5 py-0.5 rounded font-bold">ON</span>
                  )}
                </div>
                <div className="text-lg md:text-xl font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {dashboardMetrics.openOnTime}
                </div>
                <div className="text-xs md:text-[11px] text-emerald-700/80 dark:text-emerald-400/80 font-medium">In buffer window</div>
              </div>

              {/* Card 3: Late Allowed */}
              <div
                role="button"
                tabIndex={0}
                onClick={() => setDashboardStatusFilter(dashboardStatusFilter === 'LATE_ALLOWED' ? 'ALL' : 'LATE_ALLOWED')}
                title="Click to filter by late allowed checklists"
                className={`rounded-xl p-2.5 md:p-3 flex flex-col gap-0.5 md:gap-1 cursor-pointer select-none transition-all border border-solid ${
                  dashboardStatusFilter === 'LATE_ALLOWED'
                    ? 'bg-amber-500/15 border-amber-600 ring-2 ring-amber-500/25 shadow-xs'
                    : dashboardMetrics.activeDelayed > 0
                      ? 'bg-amber-500/8 border-amber-500/35 hover:border-amber-500'
                      : 'bg-raised border-line hover:border-amber-500/40'
                }`}
              >
                <div className={`text-xs md:text-[11px] font-bold uppercase tracking-wide flex items-center justify-between gap-1 ${
                  dashboardMetrics.activeDelayed > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-muted'
                }`}>
                  <span className="inline-flex items-center gap-1">
                    <Clock size={12} className={dashboardMetrics.activeDelayed > 0 ? 'text-amber-500' : 'text-muted'} /> Late
                  </span>
                  {dashboardStatusFilter === 'LATE_ALLOWED' && (
                    <span className="text-[10px] md:text-[9px] bg-amber-600 text-white px-1.5 py-0.5 rounded font-bold">ON</span>
                  )}
                </div>
                <div className={`text-lg md:text-xl font-extrabold tabular-nums ${
                  dashboardMetrics.activeDelayed > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-ink'
                }`}>
                  {dashboardMetrics.activeDelayed}
                </div>
                <div className="text-xs md:text-[11px] text-muted">Fill with delay tag</div>
              </div>

              {/* Card 4: Completed */}
              <div
                role="button"
                tabIndex={0}
                onClick={() => setDashboardStatusFilter(dashboardStatusFilter === 'COMPLETED' ? 'ALL' : 'COMPLETED')}
                title="Click to filter by completed checklists"
                className={`rounded-xl p-2.5 md:p-3 flex flex-col gap-0.5 md:gap-1 cursor-pointer select-none transition-all border border-solid ${
                  dashboardStatusFilter === 'COMPLETED'
                    ? 'bg-emerald-500/15 border-emerald-600 ring-2 ring-emerald-500/25 shadow-xs'
                    : 'bg-emerald-500/6 border-emerald-500/25 hover:border-emerald-500/50'
                }`}
              >
                <div className="text-xs md:text-[11px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-400 flex items-center justify-between gap-1">
                  <span className="inline-flex items-center gap-1"><span>✓</span> Done</span>
                  {dashboardStatusFilter === 'COMPLETED' && (
                    <span className="text-[10px] md:text-[9px] bg-emerald-700 text-white px-1.5 py-0.5 rounded font-bold">ON</span>
                  )}
                </div>
                <div className="text-lg md:text-xl font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {dashboardMetrics.completed}
                </div>
                <div className="text-xs md:text-[11px] text-muted tabular-nums">
                  {dashboardMetrics.completedOnTime} on-time • {dashboardMetrics.completedLate} late
                </div>
              </div>

              {/* Card 5: Upcoming / Locked */}
              <div
                role="button"
                tabIndex={0}
                onClick={() => setDashboardStatusFilter(dashboardStatusFilter === 'UPCOMING' ? 'ALL' : 'UPCOMING')}
                title="Click to filter by upcoming locked checklists"
                className={`rounded-xl p-2.5 md:p-3 flex flex-col gap-0.5 md:gap-1 cursor-pointer select-none transition-all border border-solid ${
                  dashboardStatusFilter === 'UPCOMING'
                    ? 'bg-slate-500/15 border-slate-500 ring-2 ring-slate-500/20 shadow-xs'
                    : 'bg-raised border-line hover:border-slate-400'
                }`}
              >
                <div className="text-xs md:text-[11px] font-bold uppercase tracking-wide text-muted flex items-center justify-between gap-1">
                  <span className="inline-flex items-center gap-1"><Lock size={11} /> Upcoming</span>
                  {dashboardStatusFilter === 'UPCOMING' && (
                    <span className="text-[10px] md:text-[9px] bg-slate-600 text-white px-1.5 py-0.5 rounded font-bold">ON</span>
                  )}
                </div>
                <div className="text-lg md:text-xl font-extrabold text-ink tabular-nums">
                  {dashboardMetrics.locked}
                </div>
                <div className="text-xs md:text-[11px] text-muted">Opens at slot time</div>
              </div>

              {/* Card 6: Missed / Expired */}
              <div
                role="button"
                tabIndex={0}
                onClick={() => setDashboardStatusFilter(dashboardStatusFilter === 'EXPIRED' ? 'ALL' : 'EXPIRED')}
                title="Click to filter by missed/expired checklists"
                className={`rounded-xl p-2.5 md:p-3 flex flex-col gap-0.5 md:gap-1 cursor-pointer select-none transition-all border border-solid ${
                  dashboardStatusFilter === 'EXPIRED'
                    ? 'bg-red-500/15 border-red-600 ring-2 ring-red-500/25 shadow-xs'
                    : dashboardMetrics.expired > 0
                      ? 'bg-red-500/8 border-red-500/35 hover:border-red-500'
                      : 'bg-raised border-line hover:border-red-500/40'
                }`}
              >
                <div className="text-xs md:text-[11px] font-bold uppercase tracking-wide text-red-700 dark:text-red-400 flex items-center justify-between gap-1">
                  <span className="inline-flex items-center gap-1"><span>❌</span> Missed</span>
                  {dashboardStatusFilter === 'EXPIRED' && (
                    <span className="text-[10px] md:text-[9px] bg-red-600 text-white px-1.5 py-0.5 rounded font-bold">ON</span>
                  )}
                </div>
                <div className="text-lg md:text-xl font-extrabold text-red-600 dark:text-red-400 tabular-nums">
                  {dashboardMetrics.expired}
                </div>
                <div className="text-xs md:text-[11px] text-red-600/80 dark:text-red-400/80">Window closed</div>
              </div>

              {/* Card 7: Compliance Rate */}
              <div
                role="button"
                tabIndex={0}
                onClick={() => setDashboardStatusFilter(dashboardStatusFilter === 'COMPLETED' ? 'ALL' : 'COMPLETED')}
                title="Click to view completed checklists"
                className="col-span-2 md:col-span-1 rounded-xl p-2.5 md:p-3 flex flex-col gap-0.5 md:gap-1 cursor-pointer select-none transition-all border border-solid border-purple-500/30 bg-purple-500/8 hover:border-purple-500/50"
              >
                <div className="text-xs md:text-[11px] font-bold uppercase tracking-wide text-purple-700 dark:text-purple-400 flex items-center gap-1">
                  <Award size={12} /> Score
                </div>
                <div className="text-lg md:text-xl font-extrabold text-purple-600 dark:text-purple-400 tabular-nums">
                  {dashboardMetrics.complianceRate}%
                </div>
                <div className="w-full h-1.5 bg-purple-500/20 rounded-full overflow-hidden mt-0.5">
                  <div
                    className="h-full bg-purple-600 rounded-full transition-all duration-300"
                    style={{ width: `${dashboardMetrics.complianceRate}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          {loading && liveDashboardChecklists.length === 0 && (
            <div className="crm-saas-card text-center py-12 px-4 text-muted">
              <RefreshCw className="animate-spin mx-auto mb-3 text-accent" size={28} />
              <p className="m-0 text-xs font-medium">Loading scheduled checklists...</p>
            </div>
          )}

          {!loading && liveDashboardChecklists.length === 0 && (
            <div className="bg-surface border-2 border-dashed border-line rounded-2xl py-14 px-6 text-center text-muted flex flex-col items-center gap-2">
              <div className="w-12 h-12 rounded-2xl bg-raised border border-solid border-line flex items-center justify-center mb-1">
                <CheckSquare size={24} className="text-muted opacity-60" />
              </div>
              <h3 className="m-0 text-base font-bold text-ink">No Checklists Scheduled for this Date</h3>
              <p className="m-0 text-xs max-w-md leading-relaxed">
                No active {selectedFrequency === 'ALL' ? 'scheduled' : selectedFrequency.toLowerCase()} checklists found for {new Date(`${dashboardDate}T12:00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })}.
              </p>
              {isManager && (
                <button
                  type="button"
                  onClick={handleOpenNewTemplate}
                  className="crm-saas-btn-primary mt-3 px-4 py-2 text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
                >
                  <Plus size={14} /> Create First Checklist Template
                </button>
              )}
            </div>
          )}

          {liveDashboardChecklists.length > 0 && (
            <>
              {/* View Mode Toggle Header */}
              <div className="flex justify-between items-center flex-wrap gap-2.5 px-0.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-medium text-muted">
                    Showing <strong className="text-ink tabular-nums">{filteredDashboardChecklists.length}</strong> {dashboardStatusFilter !== 'ALL' ? (
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold inline-flex items-center gap-1 border border-solid ${
                        dashboardStatusFilter === 'OPEN_NOW'
                          ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/25'
                          : dashboardStatusFilter === 'LATE_ALLOWED'
                            ? 'bg-amber-500/12 text-amber-700 dark:text-amber-400 border-amber-500/25'
                            : dashboardStatusFilter === 'COMPLETED'
                              ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/25'
                              : dashboardStatusFilter === 'EXPIRED'
                                ? 'bg-red-500/12 text-red-700 dark:text-red-400 border-red-500/25'
                                : 'bg-raised text-ink border-line'
                      }`}>
                        {getStatusFilterLabel(dashboardStatusFilter)}
                      </span>
                    ) : null} of <strong className="text-ink tabular-nums">{liveDashboardChecklists.length}</strong> scheduled checklists for <strong className="text-ink">{selectedFrequency === 'ALL' ? 'All Frequencies' : selectedFrequency}</strong>
                  </span>

                  {dashboardStatusFilter !== 'ALL' && (
                    <button
                      type="button"
                      onClick={() => setDashboardStatusFilter('ALL')}
                      className="crm-saas-btn-secondary px-2.5 py-1 text-[11px] font-semibold cursor-pointer inline-flex items-center gap-1"
                      title="Clear filter and show all slots"
                    >
                      ✕ Clear Filter ({liveDashboardChecklists.length} Total)
                    </button>
                  )}

                  {loading && (
                    <span className="inline-flex items-center gap-1.5 text-[11px] text-accent px-2.5 py-0.5 rounded-full bg-accent/10 font-semibold">
                      <RefreshCw size={11} className="animate-spin" /> Syncing...
                    </span>
                  )}
                </div>

                <div className="crm-saas-pill-track">
                  <button
                    type="button"
                    onClick={() => setMyChecklistsViewMode('tiles')}
                    className={`border-0 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 transition-all ${
                      myChecklistsViewMode === 'tiles'
                        ? 'bg-surface text-ink shadow-xs'
                        : 'bg-transparent text-muted hover:text-ink'
                    }`}
                  >
                    <LayoutGrid size={14} /> Tiles
                  </button>
                  <button
                    type="button"
                    onClick={() => setMyChecklistsViewMode('table')}
                    className={`border-0 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 transition-all ${
                      myChecklistsViewMode === 'table'
                        ? 'bg-surface text-ink shadow-xs'
                        : 'bg-transparent text-muted hover:text-ink'
                    }`}
                  >
                    <List size={14} /> Table
                  </button>
                </div>
              </div>

              {filteredDashboardChecklists.length === 0 ? (
                <div className="bg-surface border-2 border-dashed border-line rounded-2xl py-12 px-6 text-center text-muted my-2 flex flex-col items-center gap-2">
                  <Clock size={36} className="opacity-35 mb-1 text-muted" />
                  <h3 className="m-0 text-sm sm:text-base font-bold text-ink">
                    No Checklists Found for &quot;{getStatusFilterLabel(dashboardStatusFilter)}&quot;
                  </h3>
                  <p className="m-0 mb-2 text-xs max-w-md leading-relaxed">
                    There are <strong>{liveDashboardChecklists.length}</strong> total slots scheduled for {new Date(`${dashboardDate}T12:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}, but none currently match the selected <strong>{getStatusFilterLabel(dashboardStatusFilter)}</strong> status.
                  </p>
                  <button
                    type="button"
                    onClick={() => setDashboardStatusFilter('ALL')}
                    className="crm-saas-btn-primary px-4 py-2 text-xs font-semibold cursor-pointer"
                  >
                    View All {liveDashboardChecklists.length} Scheduled Slots
                  </button>
                </div>
              ) : (
                <>
                  {/* 1. TILES VIEW */}
                  {myChecklistsViewMode === 'tiles' && (
                    <div className={`${tileStyles.customGrid} grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4`}>
                      {filteredDashboardChecklists.map((item, idx) => {
                        const tmpl = item.template;
                        const isCompleted = item.status === 'COMPLETED';
                        const percent = item.stats.percent;
                        const humanPeriod = getHumanPeriodLabel(tmpl.frequency, item.currentPeriodKey);
                        const freqMeta = FREQUENCIES_CONFIG.find(f => f.id === tmpl.frequency) || FREQUENCIES_CONFIG[0];
                        const delayInfo = item.delayInfo || {};
                        const isLocked = delayInfo.isBeforeStart;
                        const isActive = delayInfo.isActive;
                        const isExpired = delayInfo.isExpired;
                        const isDelayedCompleted = isCompleted && delayInfo.isDelayed;

                        return (
                          <div
                            key={`${tmpl.id}_${item.currentPeriodKey || item.slotInfo?.slot_id || item.slotIndex || idx}`}
                            className={`${tileStyles.customCard} crm-saas-card crm-saas-card-interactive p-5 flex flex-col gap-3.5 relative ${
                              isLocked
                                ? 'bg-raised border-dashed border-line opacity-85'
                                : isExpired
                                  ? 'border-red-500/45 bg-red-500/5'
                                  : isActive
                                    ? 'border-emerald-500/60 ring-1 ring-emerald-500/20'
                                    : isCompleted
                                      ? 'border-emerald-500/35 bg-emerald-500/5'
                                      : ''
                            }`}
                          >
                            {/* Top status bar */}
                            <div className="flex justify-between items-start flex-wrap gap-2">
                              <div className={`${tileStyles.customWrap} flex items-center gap-1.5 flex-wrap`}>
                                <span
                                  className="px-2.5 py-0.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1"
                                  style={{
                                    backgroundColor: `${freqMeta.badgeColor}18`,
                                    color: freqMeta.badgeColor
                                  }}
                                >
                                  {freqMeta.icon} {tmpl.frequency}
                                </span>
                                {(tmpl.completion_mode === 'ANY_ONE' || item.completion_mode === 'ANY_ONE') && (
                                  <span
                                    className="bg-teal-500/12 text-teal-700 dark:text-teal-400 border border-solid border-teal-500/30 px-2 py-0.5 rounded-lg text-[10px] font-bold"
                                    title="Assigned logon me se koi bhi 1 complete karega to sabke liye complete ho jayegi"
                                  >
                                    🤝 Any 1 Completes
                                  </span>
                                )}
                                <span className="text-xs text-muted font-medium">
                                  {tmpl.department}
                                </span>
                              </div>

                              {/* Status Badges */}
                              <div className="flex gap-1.5 flex-wrap">
                                {isCompleted ? (
                                  <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border border-solid ${
                                    isDelayedCompleted
                                      ? 'bg-amber-500/12 text-amber-700 dark:text-amber-400 border-amber-500/30'
                                      : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
                                  }`}>
                                    {item.isCompletedByTeammate
                                      ? (isDelayedCompleted ? `⚠️ Done by ${item.completedByName}` : `✓ Completed by ${item.completedByName}`)
                                      : (isDelayedCompleted ? `⚠️ Done (${delayInfo.delayText || 'Delayed'})` : '✓ Completed (On Time)')}
                                  </span>
                                ) : isLocked ? (
                                  <span className="bg-raised text-muted border border-solid border-line px-2.5 py-0.5 rounded-full text-[11px] font-bold inline-flex items-center gap-1">
                                    <Lock size={11} /> Opens at {delayInfo.formattedStart}
                                  </span>
                                ) : isActive ? (
                                  <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border border-solid inline-flex items-center gap-1 ${
                                    delayInfo.badgeStatus === 'DELAYED_OPEN'
                                      ? 'bg-amber-500/12 text-amber-700 dark:text-amber-400 border-amber-500/30'
                                      : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
                                  }`}>
                                    {delayInfo.badgeStatus === 'DELAYED_OPEN' ? `⚠️ Late Allowed (${delayInfo.delayMinutes}m overdue)` : `🟢 Open Now`}
                                  </span>
                                ) : isExpired ? (
                                  <span className="bg-red-500/12 text-red-700 dark:text-red-400 border border-solid border-red-500/30 px-2.5 py-0.5 rounded-full text-[11px] font-bold inline-flex items-center gap-1">
                                    ❌ Expired / Missed
                                  </span>
                                ) : (
                                  <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border border-solid ${
                                    percent > 0
                                      ? 'bg-amber-500/12 text-amber-700 dark:text-amber-400 border-amber-500/30'
                                      : 'bg-raised text-muted border-line'
                                  }`}>
                                    {percent > 0 ? 'In Progress' : 'Pending'}
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Title & Period */}
                            <div>
                              <h3 className="m-0 mb-1 text-[15px] font-bold text-ink tracking-tight leading-snug">{tmpl.title}</h3>
                              <p className="m-0 text-xs text-muted leading-relaxed">
                                {tmpl.description || 'Routine operational checklist items'}
                              </p>
                            </div>

                            {/* Meta info & Cutoff tracking */}
                            <div className={`${tileStyles.customWrap} flex justify-between items-center text-xs px-3 py-2 rounded-xl border border-solid tabular-nums ${
                              isExpired
                                ? 'text-red-700 dark:text-red-400 bg-red-500/8 border-red-500/25'
                                : isActive
                                  ? 'text-emerald-700 dark:text-emerald-400 bg-emerald-500/8 border-emerald-500/25'
                                  : 'text-muted bg-raised border-line'
                            }`}>
                              <div className="flex items-center gap-1.5">
                                <Calendar size={13} />
                                <span>{humanPeriod}</span>
                              </div>
                              <div className="flex items-center gap-1.5 font-semibold">
                                <Clock size={13} />
                                {isLocked ? (
                                  <span>Opens: {delayInfo.formattedStart}</span>
                                ) : isActive ? (
                                  <span>Window Closes: {delayInfo.formattedExpire}</span>
                                ) : isExpired ? (
                                  <span>Expired at: {delayInfo.formattedExpire}</span>
                                ) : (
                                  <span>Cutoff: {tmpl.due_time || '18:00'}</span>
                                )}
                              </div>
                            </div>

                            {/* Progress Bar */}
                            <div>
                              <div className={`${tileStyles.customWrap} flex justify-between text-xs font-semibold mb-1.5 text-ink tabular-nums`}>
                                <span className="text-muted">Progress</span>
                                <span>{item.stats.completedCount} of {item.stats.totalCount} items ({percent}%)</span>
                              </div>
                              <div className="w-full h-1.5 bg-line rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all duration-300 ${
                                    isCompleted ? 'bg-emerald-500' : isExpired ? 'bg-red-500' : isActive ? 'bg-emerald-600' : 'bg-slate-400'
                                  }`}
                                  style={{ width: `${percent}%` }}
                                />
                              </div>
                            </div>

                            {/* Action Button */}
                            <button
                              type="button"
                              className={`${tileStyles.customActions} mt-auto px-4 py-2.5 rounded-xl font-semibold text-xs flex items-center justify-center gap-2 transition-all ${
                                isCompleted
                                  ? 'bg-emerald-500/10 hover:bg-emerald-500/18 text-emerald-700 dark:text-emerald-400 border border-solid border-emerald-500/30 cursor-pointer'
                                  : isLocked
                                    ? 'bg-raised text-muted border border-solid border-line cursor-not-allowed opacity-75'
                                    : isExpired
                                      ? 'bg-red-500/10 hover:bg-red-500/18 text-red-700 dark:text-red-400 border border-solid border-red-500/30 cursor-pointer'
                                      : delayInfo.badgeStatus === 'DELAYED_OPEN'
                                        ? 'border-0 bg-gradient-to-br from-amber-500 to-amber-600 text-white shadow-xs hover:opacity-95 cursor-pointer'
                                        : 'border-0 bg-gradient-to-br from-emerald-600 to-emerald-700 text-white shadow-xs hover:opacity-95 cursor-pointer'
                              }`}
                              onClick={() => {
                                if (isLocked) return;
                                handleOpenExecution(item);
                              }}
                              disabled={isLocked}
                            >
                              {isCompleted ? (
                                <>
                                  <Lock size={14} /> {item.isCompletedByTeammate ? `View Completed by ${item.completedByName} (Locked)` : 'View Submitted Checklist (Locked)'}
                                </>
                              ) : isLocked ? (
                                <>
                                  <Lock size={14} /> Locked (Opens at {delayInfo.formattedStart})
                                </>
                              ) : isExpired ? (
                                <>
                                  <AlertTriangle size={14} /> Window Expired (Missed)
                                </>
                              ) : delayInfo.badgeStatus === 'DELAYED_OPEN' ? (
                                <>
                                  <Clock size={14} /> ⚠️ Submit with Late Tag ({delayInfo.delayMinutes}m overdue)
                                </>
                              ) : (
                                <>
                                  <CheckSquare size={14} /> Fill &amp; Complete Checklist
                                </>
                              )}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* 2. TABLE VIEW */}
                  {myChecklistsViewMode === 'table' && (
                    <div className="crm-saas-card overflow-auto max-h-[calc(100vh-355px)] min-h-[260px] relative">
                      <MobileTableView id="Checklist/ChecklistModule-2"><table
                        className="min-w-full table-fixed border-collapse text-left text-xs sm:text-[13px]"
                        style={{ width: `${getMyChecklistTotalWidth()}px` }}
                      >
                        <thead className="sticky top-0 z-10 bg-raised">
                          <tr className="bg-raised border-0 border-b border-solid border-line text-muted">
                            <th className="sticky top-0 z-10 px-2 py-3 text-center bg-raised text-[11px] font-bold uppercase tracking-wider border-0 border-b border-solid border-line" style={{ width: `${myChecklistColWidths.sr || 60}px` }}>
                              <div className="flex items-center justify-center w-full whitespace-nowrap">#</div>
                              <ColumnResizer columnKey="sr" isResizing={isMyChecklistResizing('sr')} onMouseDown={(e) => handleMyChecklistResizeStart('sr', e)} onTouchStart={(e) => handleMyChecklistTouchStart('sr', e)} onDoubleClick={() => handleMyChecklistReset('sr')} />
                            </th>
                            <th className="sticky top-0 z-10 px-4 py-3 bg-raised text-[11px] font-bold uppercase tracking-wider border-0 border-b border-solid border-line" style={{ width: `${myChecklistColWidths.title}px` }}>
                              <div className="flex items-center w-full whitespace-normal break-words leading-tight">Checklist Title</div>
                              <ColumnResizer columnKey="title" isResizing={isMyChecklistResizing('title')} onMouseDown={(e) => handleMyChecklistResizeStart('title', e)} onTouchStart={(e) => handleMyChecklistTouchStart('title', e)} onDoubleClick={() => handleMyChecklistReset('title')} />
                            </th>
                            <th className="sticky top-0 z-10 px-4 py-3 bg-raised text-[11px] font-bold uppercase tracking-wider border-0 border-b border-solid border-line" style={{ width: `${myChecklistColWidths.frequency}px` }}>
                              <div className="flex items-center w-full whitespace-normal break-words leading-tight">Frequency &amp; Department</div>
                              <ColumnResizer columnKey="frequency" isResizing={isMyChecklistResizing('frequency')} onMouseDown={(e) => handleMyChecklistResizeStart('frequency', e)} onTouchStart={(e) => handleMyChecklistTouchStart('frequency', e)} onDoubleClick={() => handleMyChecklistReset('frequency')} />
                            </th>
                            <th className="sticky top-0 z-10 px-4 py-3 bg-raised text-[11px] font-bold uppercase tracking-wider border-0 border-b border-solid border-line" style={{ width: `${myChecklistColWidths.period}px` }}>
                              <div className="flex items-center w-full whitespace-normal break-words leading-tight">Period / Date</div>
                              <ColumnResizer columnKey="period" isResizing={isMyChecklistResizing('period')} onMouseDown={(e) => handleMyChecklistResizeStart('period', e)} onTouchStart={(e) => handleMyChecklistTouchStart('period', e)} onDoubleClick={() => handleMyChecklistReset('period')} />
                            </th>
                            <th className="sticky top-0 z-10 px-4 py-3 bg-raised text-[11px] font-bold uppercase tracking-wider border-0 border-b border-solid border-line" style={{ width: `${myChecklistColWidths.cutoff}px` }}>
                              <div className="flex items-center w-full whitespace-normal break-words leading-tight">Cutoff / Time Window</div>
                              <ColumnResizer columnKey="cutoff" isResizing={isMyChecklistResizing('cutoff')} onMouseDown={(e) => handleMyChecklistResizeStart('cutoff', e)} onTouchStart={(e) => handleMyChecklistTouchStart('cutoff', e)} onDoubleClick={() => handleMyChecklistReset('cutoff')} />
                            </th>
                            <th className="sticky top-0 z-10 px-4 py-3 bg-raised text-[11px] font-bold uppercase tracking-wider border-0 border-b border-solid border-line" style={{ width: `${myChecklistColWidths.progress}px` }}>
                              <div className="flex items-center w-full whitespace-normal break-words leading-tight">Progress</div>
                              <ColumnResizer columnKey="progress" isResizing={isMyChecklistResizing('progress')} onMouseDown={(e) => handleMyChecklistResizeStart('progress', e)} onTouchStart={(e) => handleMyChecklistTouchStart('progress', e)} onDoubleClick={() => handleMyChecklistReset('progress')} />
                            </th>
                            <th className="sticky top-0 z-10 px-4 py-3 bg-raised text-[11px] font-bold uppercase tracking-wider border-0 border-b border-solid border-line" style={{ width: `${myChecklistColWidths.status}px` }}>
                              <div className="flex items-center w-full whitespace-normal break-words leading-tight">Status</div>
                              <ColumnResizer columnKey="status" isResizing={isMyChecklistResizing('status')} onMouseDown={(e) => handleMyChecklistResizeStart('status', e)} onTouchStart={(e) => handleMyChecklistTouchStart('status', e)} onDoubleClick={() => handleMyChecklistReset('status')} />
                            </th>
                            <th className="sticky top-0 z-10 px-4 py-3 text-right bg-raised text-[11px] font-bold uppercase tracking-wider border-0 border-b border-solid border-line" style={{ width: `${myChecklistColWidths.action}px` }}>
                              <div className="flex items-center justify-end w-full whitespace-normal break-words leading-tight">Action</div>
                              <ColumnResizer columnKey="action" isResizing={isMyChecklistResizing('action')} onMouseDown={(e) => handleMyChecklistResizeStart('action', e)} onTouchStart={(e) => handleMyChecklistTouchStart('action', e)} onDoubleClick={() => handleMyChecklistReset('action')} />
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredDashboardChecklists.map((item, idx) => {
                            const tmpl = item.template;
                            const isCompleted = item.status === 'COMPLETED';
                            const percent = item.stats.percent;
                            const humanPeriod = getHumanPeriodLabel(tmpl.frequency, item.currentPeriodKey);
                            const freqMeta = FREQUENCIES_CONFIG.find(f => f.id === tmpl.frequency) || FREQUENCIES_CONFIG[0];
                            const delayInfo = item.delayInfo || {};
                            const isLocked = delayInfo.isBeforeStart;
                            const isActive = delayInfo.isActive;
                            const isExpired = delayInfo.isExpired;
                            const isDelayedCompleted = isCompleted && delayInfo.isDelayed;

                            return (
                              <tr
                                key={`${tmpl.id}_${item.currentPeriodKey || item.slotInfo?.slot_id || item.slotIndex || idx}`}
                                className={`border-0 border-b border-solid border-line last:border-b-0 transition-colors ${
                                  isLocked
                                    ? 'bg-raised/70 opacity-80'
                                    : isExpired
                                      ? 'bg-red-500/5 hover:bg-red-500/10'
                                      : isActive || isCompleted
                                        ? 'bg-emerald-500/5 hover:bg-emerald-500/10'
                                        : 'hover:bg-raised/60'
                                }`}
                              >
                                <td className="px-2 py-3 text-center align-top font-semibold text-muted text-xs tabular-nums">
                                  {idx + 1}
                                </td>
                                <td className="px-4 py-3 align-top whitespace-normal break-words" title={`${tmpl.title} - ${tmpl.description || tmpl.department}`}>
                                  <div className="font-bold text-ink leading-snug">{tmpl.title}</div>
                                  <div className="text-[11px] text-muted leading-snug mt-0.5">
                                    {tmpl.description || tmpl.department}
                                  </div>
                                </td>
                                <td className="px-4 py-3 align-top whitespace-normal break-words" title={`${tmpl.frequency} | ${tmpl.department}`}>
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span
                                      className="px-2 py-0.5 rounded-md text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap"
                                      style={{
                                        backgroundColor: `${freqMeta.badgeColor}18`,
                                        color: freqMeta.badgeColor
                                      }}
                                    >
                                      {freqMeta.icon} {tmpl.frequency}
                                    </span>
                                    {(tmpl.completion_mode === 'ANY_ONE' || item.completion_mode === 'ANY_ONE') && (
                                      <span className="bg-teal-500/12 text-teal-700 dark:text-teal-400 border border-solid border-teal-500/25 px-1.5 py-0.5 rounded text-[10px] font-bold whitespace-nowrap">
                                        🤝 Any 1 Completes
                                      </span>
                                    )}
                                    <span className="text-xs text-muted leading-snug">{tmpl.department}</span>
                                  </div>
                                </td>
                                <td className="px-4 py-3 text-xs font-semibold align-top whitespace-normal break-words text-ink" title={humanPeriod}>
                                  <div className="flex items-center gap-1.5 whitespace-nowrap">
                                    <Calendar size={13} className="text-amber-500 shrink-0" />
                                    <span>{humanPeriod}</span>
                                  </div>
                                </td>
                                <td
                                  className={`px-4 py-3 text-xs align-top whitespace-normal break-words tabular-nums ${
                                    isExpired ? 'font-bold text-red-700 dark:text-red-400' : isActive ? 'font-semibold text-emerald-700 dark:text-emerald-400' : 'font-semibold text-ink'
                                  }`}
                                  title={`${delayInfo.formattedStart || tmpl.due_time || '18:00'} - ${delayInfo.formattedExpire || '18:20'}`}
                                >
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <Clock size={12} />
                                    <span>{delayInfo.formattedStart || tmpl.due_time || '18:00'} - {delayInfo.formattedExpire || '18:20'}</span>
                                  </div>
                                  {isLocked ? (
                                    <div className="text-[11px] text-muted font-medium mt-0.5">
                                      🔒 Opens in {formatDurationHuman(delayInfo.remainingLockMs)}
                                    </div>
                                  ) : isActive ? (
                                    <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-bold mt-0.5">
                                      🟢 {formatDurationHuman(delayInfo.remainingWindowMs)} left to submit
                                    </div>
                                  ) : isExpired ? (
                                    <div className="text-[11px] text-red-600 dark:text-red-400 font-semibold mt-0.5">
                                      ❌ Window Closed at {delayInfo.formattedExpire}
                                    </div>
                                  ) : null}
                                </td>
                                <td className="px-4 py-3 align-top">
                                  <div className="flex flex-col gap-1 w-[124px]">
                                    <div className="flex justify-between text-[11px] font-bold text-ink tabular-nums">
                                      <span>{item.stats.completedCount}/{item.stats.totalCount}</span>
                                      <span>{percent}%</span>
                                    </div>
                                    <div className="w-full h-1.5 bg-line rounded-full overflow-hidden">
                                      <div
                                        className={`h-full rounded-full ${
                                          isCompleted ? 'bg-emerald-500' : isExpired ? 'bg-red-500' : isActive ? 'bg-emerald-600' : 'bg-slate-400'
                                        }`}
                                        style={{ width: `${percent}%` }}
                                      />
                                    </div>
                                  </div>
                                </td>
                                <td className="px-4 py-3 align-top">
                                  {isCompleted ? (
                                    <div className="flex flex-col gap-1 items-start">
                                      <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border border-solid whitespace-nowrap ${
                                        isDelayedCompleted
                                          ? 'bg-amber-500/12 text-amber-700 dark:text-amber-400 border-amber-500/30'
                                          : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
                                      }`}>
                                        {isDelayedCompleted ? `⚠️ Done (Delayed)` : '✓ Completed (On Time)'}
                                      </span>
                                      {item.isCompletedByTeammate && item.completedByName && (
                                        <span className="text-[10px] font-bold text-teal-600 dark:text-teal-400">
                                          🤝 by {item.completedByName}
                                        </span>
                                      )}
                                    </div>
                                  ) : isLocked ? (
                                    <span className="bg-raised text-muted border border-solid border-line px-2.5 py-0.5 rounded-full text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap">
                                      <Lock size={11} /> Locked
                                    </span>
                                  ) : delayInfo.badgeStatus === 'DELAYED_OPEN' ? (
                                    <span className="bg-amber-500/12 text-amber-700 dark:text-amber-400 border border-solid border-amber-500/30 px-2.5 py-0.5 rounded-full text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap">
                                      <Clock size={11} /> ⚠️ Late Allowed ({delayInfo.delayMinutes}m)
                                    </span>
                                  ) : isActive ? (
                                    <span className="bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border border-solid border-emerald-500/30 px-2.5 py-0.5 rounded-full text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap">
                                      🟢 Open Now
                                    </span>
                                  ) : isExpired ? (
                                    <span className="bg-red-500/12 text-red-700 dark:text-red-400 border border-solid border-red-500/30 px-2.5 py-0.5 rounded-full text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap">
                                      ❌ Expired / Missed
                                    </span>
                                  ) : (
                                    <span className="bg-raised text-muted border border-solid border-line px-2.5 py-0.5 rounded-full text-[11px] font-bold whitespace-nowrap">
                                      Pending
                                    </span>
                                  )}
                                </td>
                                <td className="px-4 py-3 text-right align-top">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (isLocked) return;
                                      handleOpenExecution(item);
                                    }}
                                    disabled={isLocked}
                                    className={`px-3 py-1.5 rounded-lg font-semibold text-xs inline-flex items-center gap-1.5 whitespace-nowrap transition-all ${
                                      isCompleted
                                        ? 'bg-emerald-500/10 hover:bg-emerald-500/18 text-emerald-700 dark:text-emerald-400 border border-solid border-emerald-500/30 cursor-pointer'
                                        : isLocked
                                          ? 'bg-raised text-muted border border-solid border-line cursor-not-allowed opacity-75'
                                          : isExpired
                                            ? 'bg-red-500/10 hover:bg-red-500/18 text-red-700 dark:text-red-400 border border-solid border-red-500/30 cursor-pointer'
                                            : delayInfo.badgeStatus === 'DELAYED_OPEN'
                                              ? 'border-0 bg-amber-600 hover:bg-amber-700 text-white cursor-pointer'
                                              : 'border-0 bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer'
                                    }`}
                                  >
                                    {isCompleted ? (
                                      <>
                                        <Lock size={12} /> {item.isCompletedByTeammate ? `View (${item.completedByName})` : 'View (Locked)'}
                                      </>
                                    ) : isLocked ? (
                                      <>
                                        <Lock size={12} /> Locked
                                      </>
                                    ) : isExpired ? (
                                      <>
                                        <AlertTriangle size={12} /> Expired
                                      </>
                                    ) : delayInfo.badgeStatus === 'DELAYED_OPEN' ? (
                                      <>
                                        <Clock size={12} /> ⚠️ Submit Late
                                      </>
                                    ) : (
                                      <>
                                        <CheckSquare size={12} /> Fill Checklist
                                      </>
                                    )}
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table></MobileTableView>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 2: TEMPLATES MASTER (FOR MANAGERS / ADMINS)                           */}
      {/* ========================================================================= */}
      {activeTab === 'templates' && (() => {
        const filteredTemplates = templates.filter(tmpl => {
          const s = (tmpl.status || (tmpl.is_active ? 'ACTIVE' : 'INACTIVE')).toUpperCase();
          if (templateStatusFilter === 'ACTIVE' && s !== 'ACTIVE') return false;
          if (templateStatusFilter === 'INACTIVE' && s !== 'INACTIVE') return false;
          if (templateStatusFilter === 'DRAFT' && s !== 'DRAFT') return false;

          if (templateSearchQuery && templateSearchQuery.trim()) {
            const q = templateSearchQuery.toLowerCase().trim();
            const title = (tmpl.title || '').toLowerCase();
            const desc = (tmpl.description || '').toLowerCase();
            const dept = (tmpl.department || '').toLowerCase();
            const assignedName = (tmpl.assigned_employee_name || '').toLowerCase();
            const assignedEmail = (tmpl.assigned_employee_email || '').toLowerCase();
            const role = (tmpl.target_role || '').toLowerCase();
            const freq = (tmpl.frequency || '').toLowerCase();
            return (
              title.includes(q) ||
              desc.includes(q) ||
              dept.includes(q) ||
              assignedName.includes(q) ||
              assignedEmail.includes(q) ||
              role.includes(q) ||
              freq.includes(q)
            );
          }
          return true;
        });

        const activeCount = templates.filter(t => (t.status || (t.is_active ? 'ACTIVE' : 'INACTIVE')).toUpperCase() === 'ACTIVE').length;
        const inactiveCount = templates.filter(t => (t.status || (t.is_active ? 'ACTIVE' : 'INACTIVE')).toUpperCase() === 'INACTIVE').length;
        const draftCount = templates.filter(t => (t.status || (t.is_active ? 'ACTIVE' : 'INACTIVE')).toUpperCase() === 'DRAFT').length;

        // Pagination for Templates
        const totalTemplatesCount = filteredTemplates.length;
        const effectivePageSize = templatePageSize === 'All' ? 100000 : Number(templatePageSize || 25);
        const totalTemplatePages = Math.max(1, Math.ceil(totalTemplatesCount / effectivePageSize));
        const currentTemplatePage = Math.min(templatePage, totalTemplatePages);
        const tmplStartIndex = (currentTemplatePage - 1) * effectivePageSize;
        const displayedTemplates = templatePageSize === 'All'
          ? filteredTemplates
          : filteredTemplates.slice(tmplStartIndex, tmplStartIndex + effectivePageSize);

        return (
          <div className="flex flex-col gap-3.5">
            <div className="crm-saas-card p-4 flex justify-between items-center flex-wrap gap-3">
              <div>
                <h2 className="text-[15px] md:text-lg font-bold m-0 text-ink tracking-tight">Checklist Templates Repository</h2>
                <p className="hidden md:block text-xs text-muted mt-0.5 mb-0">
                  Configure multi-frequency recurring checklists, duplicate templates, and manage Active, Inactive, or Draft status.
                </p>
              </div>

              <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
                {/* Search Bar for Templates */}
                <div className="relative w-full sm:w-auto min-w-0 sm:min-w-[220px] sm:max-w-[340px]">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                  <input
                    type="text"
                    placeholder="Search templates, dept, employee..."
                    value={templateSearchQuery}
                    onChange={(e) => {
                      setTemplateSearchQuery(e.target.value);
                      setTemplatePage(1);
                    }}
                    className="crm-saas-input pl-8 pr-8 py-2 text-xs w-full"
                  />
                  {templateSearchQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setTemplateSearchQuery('');
                        setTemplatePage(1);
                      }}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 border-0 bg-transparent cursor-pointer text-muted hover:text-ink p-0 flex items-center"
                      title="Clear search"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>

                <select
                  value={templateStatusFilter}
                  onChange={(e) => {
                    setTemplateStatusFilter(e.target.value);
                    setTemplatePage(1);
                  }}
                  className="crm-saas-input w-full sm:w-auto min-w-0 px-3 py-2 text-xs font-semibold cursor-pointer"
                >
                  <option value="ALL">All Statuses ({templates.length})</option>
                  <option value="ACTIVE">🟢 Active ({activeCount})</option>
                  <option value="INACTIVE">🔴 Inactive ({inactiveCount})</option>
                  <option value="DRAFT">📝 Draft ({draftCount})</option>
                </select>

                <button
                  type="button"
                  onClick={handleOpenNewTemplate}
                  className="crm-saas-btn-primary px-3.5 py-2 text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
                >
                  <Plus size={15} /> Add New Template
                </button>

                <TableViewToggle view={templateTableView} onChange={setTemplateTableView} />
              </div>
            </div>

            <div className="crm-saas-card overflow-auto max-h-[calc(100vh-305px)] min-h-[280px] relative">
              <MobileTableView id="Checklist/ChecklistModule-3" view={templateTableView} hideToggle={true}><table
                className="min-w-full table-fixed border-collapse text-left text-xs sm:text-[13px]"
                style={{ width: `${getTemplateTotalWidth()}px` }}
              >
                <thead className="sticky top-0 z-10 bg-raised">
                  <tr className="bg-raised border-0 border-b border-solid border-line text-muted">
                    <th className="sticky top-0 z-10 px-2 py-3 text-center bg-raised text-[11px] font-bold uppercase tracking-wider border-0 border-b border-solid border-line" style={{ width: `${templateColWidths.sr || 60}px` }}>
                      <div className="flex items-center justify-center w-full whitespace-nowrap">#</div>
                      <ColumnResizer columnKey="sr" isResizing={isTemplateResizing('sr')} onMouseDown={(e) => handleTemplateResizeStart('sr', e)} onTouchStart={(e) => handleTemplateTouchStart('sr', e)} onDoubleClick={() => handleTemplateReset('sr')} />
                    </th>
                    <th className="sticky top-0 z-10 px-4 py-3 bg-raised text-[11px] font-bold uppercase tracking-wider border-0 border-b border-solid border-line" style={{ width: `${templateColWidths.title}px` }}>
                      <div className="flex items-center w-full whitespace-normal break-words leading-tight">Title &amp; Description</div>
                      <ColumnResizer columnKey="title" isResizing={isTemplateResizing('title')} onMouseDown={(e) => handleTemplateResizeStart('title', e)} onTouchStart={(e) => handleTemplateTouchStart('title', e)} onDoubleClick={() => handleTemplateReset('title')} />
                    </th>
                    <th className="sticky top-0 z-10 px-4 py-3 bg-raised text-[11px] font-bold uppercase tracking-wider border-0 border-b border-solid border-line" style={{ width: `${templateColWidths.frequency}px` }}>
                      <div className="flex items-center w-full whitespace-normal break-words leading-tight">Recurrence Frequency</div>
                      <ColumnResizer columnKey="frequency" isResizing={isTemplateResizing('frequency')} onMouseDown={(e) => handleTemplateResizeStart('frequency', e)} onTouchStart={(e) => handleTemplateTouchStart('frequency', e)} onDoubleClick={() => handleTemplateReset('frequency')} />
                    </th>
                    <th className="sticky top-0 z-10 px-4 py-3 bg-raised text-[11px] font-bold uppercase tracking-wider border-0 border-b border-solid border-line" style={{ width: `${templateColWidths.timing}px` }}>
                      <div className="flex items-center w-full whitespace-normal break-words leading-tight">Time / Days / Date</div>
                      <ColumnResizer columnKey="timing" isResizing={isTemplateResizing('timing')} onMouseDown={(e) => handleTemplateResizeStart('timing', e)} onTouchStart={(e) => handleTemplateTouchStart('timing', e)} onDoubleClick={() => handleTemplateReset('timing')} />
                    </th>
                    <th className="sticky top-0 z-10 px-4 py-3 bg-raised text-[11px] font-bold uppercase tracking-wider border-0 border-b border-solid border-line" style={{ width: `${templateColWidths.assigned}px` }}>
                      <div className="flex items-center w-full whitespace-normal break-words leading-tight">Assigned To</div>
                      <ColumnResizer columnKey="assigned" isResizing={isTemplateResizing('assigned')} onMouseDown={(e) => handleTemplateResizeStart('assigned', e)} onTouchStart={(e) => handleTemplateTouchStart('assigned', e)} onDoubleClick={() => handleTemplateReset('assigned')} />
                    </th>
                    <th className="sticky top-0 z-10 px-4 py-3 bg-raised text-[11px] font-bold uppercase tracking-wider border-0 border-b border-solid border-line" style={{ width: `${templateColWidths.questions}px` }}>
                      <div className="flex items-center w-full whitespace-normal break-words leading-tight">Questions / Items</div>
                      <ColumnResizer columnKey="questions" isResizing={isTemplateResizing('questions')} onMouseDown={(e) => handleTemplateResizeStart('questions', e)} onTouchStart={(e) => handleTemplateTouchStart('questions', e)} onDoubleClick={() => handleTemplateReset('questions')} />
                    </th>
                    <th className="sticky top-0 z-10 px-4 py-3 bg-raised text-[11px] font-bold uppercase tracking-wider border-0 border-b border-solid border-line" style={{ width: `${templateColWidths.status}px` }}>
                      <div className="flex items-center w-full whitespace-normal break-words leading-tight">Status</div>
                      <ColumnResizer columnKey="status" isResizing={isTemplateResizing('status')} onMouseDown={(e) => handleTemplateResizeStart('status', e)} onTouchStart={(e) => handleTemplateTouchStart('status', e)} onDoubleClick={() => handleTemplateReset('status')} />
                    </th>
                    <th className="sticky top-0 z-10 px-4 py-3 text-right bg-raised text-[11px] font-bold uppercase tracking-wider border-0 border-b border-solid border-line" style={{ width: `${templateColWidths.actions}px` }}>
                      <div className="flex items-center justify-end w-full whitespace-normal break-words leading-tight">Actions</div>
                      <ColumnResizer columnKey="actions" isResizing={isTemplateResizing('actions')} onMouseDown={(e) => handleTemplateResizeStart('actions', e)} onTouchStart={(e) => handleTemplateTouchStart('actions', e)} onDoubleClick={() => handleTemplateReset('actions')} />
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {displayedTemplates.length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-12 px-4 text-center text-muted text-xs">
                        No templates found matching your search and filter criteria. Click &quot;Add New Template&quot; to create one.
                      </td>
                    </tr>
                  )}
                  {displayedTemplates.map((tmpl, idx) => {
                    const freqMeta = FREQUENCIES_CONFIG.find(f => f.id === tmpl.frequency) || FREQUENCIES_CONFIG[0];
                    const s = (tmpl.status || (tmpl.is_active ? 'ACTIVE' : 'INACTIVE')).toUpperCase();
                    const isAct = s === 'ACTIVE';
                    const isDrf = s === 'DRAFT';

                    const repCount = tmpl.daily_repetition_count || tmpl.schedule_config?.daily_repetition_count || 1;
                    const slots = (Array.isArray(tmpl.daily_slots) && tmpl.daily_slots.length > 0)
                      ? tmpl.daily_slots
                      : (Array.isArray(tmpl.schedule_config?.daily_slots) && tmpl.schedule_config.daily_slots.length > 0
                        ? tmpl.schedule_config.daily_slots
                        : [{ slot_id: 'S1', label: 'Daily Cutoff', due_time: tmpl.due_time || '18:00' }]);

                    const includeSundays = tmpl.include_sundays !== undefined ? tmpl.include_sundays : (tmpl.schedule_config?.include_sundays !== undefined ? tmpl.schedule_config.include_sundays : true);
                    const includeHolidays = tmpl.include_holidays !== undefined ? tmpl.include_holidays : (tmpl.schedule_config?.include_holidays !== undefined ? tmpl.schedule_config.include_holidays : false);

                    return (
                      <tr key={tmpl.id} className="border-0 border-b border-solid border-line last:border-b-0 hover:bg-raised/60 transition-colors">
                        <td className="px-2 py-3 text-center align-top font-semibold text-muted text-xs tabular-nums">
                          {tmplStartIndex + idx + 1}
                        </td>
                        <td className="px-4 py-3 align-top whitespace-normal break-words">
                          <div className="font-semibold text-ink leading-snug">{tmpl.title}</div>
                          <div className="text-[11px] text-muted leading-snug mt-0.5">{tmpl.description || tmpl.department}</div>
                        </td>

                        {/* Recurrence Frequency */}
                        <td className="px-4 py-3 align-top whitespace-normal break-words">
                          <div className="flex flex-col gap-1.5 items-start">
                            <span
                              className="px-2 py-0.5 rounded-md text-[11px] font-bold inline-flex items-center gap-1"
                              style={{
                                backgroundColor: `${freqMeta.badgeColor}18`,
                                color: freqMeta.badgeColor
                              }}
                            >
                              {freqMeta.icon} {tmpl.frequency}
                              {tmpl.frequency === 'DAILY' && repCount > 1 && (
                                <span className="bg-sky-500/15 text-sky-700 dark:text-sky-400 px-1.5 py-0.5 rounded text-[10px] font-bold">
                                  {repCount}x / Day
                                </span>
                              )}
                            </span>

                            <div className="flex gap-1 flex-wrap">
                              {!includeSundays && (
                                <span className="text-[10px] bg-red-500/10 text-red-700 dark:text-red-400 border border-solid border-red-500/25 px-1.5 py-0.5 rounded font-semibold">
                                  Skip Sun
                                </span>
                              )}
                              {!includeHolidays && (
                                <span className="text-[10px] bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-solid border-amber-500/25 px-1.5 py-0.5 rounded font-semibold">
                                  Skip Hol
                                </span>
                              )}
                              {Boolean(tmpl.allow_delayed_submission || tmpl.schedule_config?.allow_delayed_submission) && (
                                <span className="text-[10px] bg-amber-500/12 text-amber-700 dark:text-amber-400 border border-solid border-amber-500/30 px-1.5 py-0.5 rounded font-semibold">
                                  ⚠️ Delay OK
                                </span>
                              )}
                              {(() => {
                                const buf = normalizeBufferMinutes(tmpl.buffer_minutes || tmpl.schedule_config?.buffer_minutes, 20);
                                const isBeforeCut = String(tmpl.window_mode || tmpl.schedule_config?.window_mode || '').toUpperCase() === 'BEFORE_CUTOFF';
                                return (
                                  <>
                                    <span className="text-[10px] bg-raised text-ink border border-solid border-line px-1.5 py-0.5 rounded font-semibold" title={`Submission window buffer: ${buf} mins`}>
                                      ⏳ {formatDurationHuman(buf * 60000)}
                                    </span>
                                    {isBeforeCut && (
                                      <span className="text-[10px] bg-violet-500/12 text-violet-700 dark:text-violet-400 border border-solid border-violet-500/25 px-1.5 py-0.5 rounded font-semibold" title="Window opens before cutoff time">
                                        🏁 Before Cutoff
                                      </span>
                                    )}
                                  </>
                                );
                              })()}
                              {String(tmpl.completion_mode || tmpl.schedule_config?.completion_mode || '').toUpperCase() === 'ANY_ONE' && (
                                <span className="text-[10px] bg-teal-500/12 text-teal-700 dark:text-teal-400 border border-solid border-teal-500/25 px-1.5 py-0.5 rounded font-semibold" title="Any 1 employee from assigned group completes for everyone">
                                  🤝 Any 1 Completes
                                </span>
                              )}
                            </div>
                          </div>
                        </td>

                        {/* Time / Days / Date */}
                        <td className="px-4 py-3 align-top whitespace-normal break-words tabular-nums">
                          {tmpl.frequency === 'DAILY' ? (
                            repCount === 1 ? (
                              <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                                <Clock size={13} className="text-sky-600" />
                                <span>{tmpl.due_time || slots[0]?.due_time || '18:00'}</span>
                              </div>
                            ) : (
                              <div className="flex flex-wrap gap-1 max-w-[240px]">
                                {slots.map((sl, slIdx) => (
                                  <span
                                    key={sl.slot_id || slIdx}
                                    title={`${sl.label || `Slot ${slIdx + 1}`}: ${sl.due_time}`}
                                    className="bg-emerald-500/10 border border-solid border-emerald-500/25 text-emerald-700 dark:text-emerald-400 text-[11px] font-bold px-1.5 py-0.5 rounded"
                                  >
                                    {sl.due_time}
                                  </span>
                                ))}
                              </div>
                            )
                          ) : tmpl.frequency === 'WEEKLY' ? (
                            <div className="flex flex-col gap-0.5">
                              <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                                <Calendar size={12} className="text-emerald-500" />
                                <span>{(tmpl.days_of_week || ['Monday']).join(', ')}</span>
                              </div>
                              <div className="flex items-center gap-1 text-[11px] text-muted">
                                <Clock size={11} />
                                <span>{tmpl.due_time || '18:00'}</span>
                              </div>
                            </div>
                          ) : tmpl.frequency === 'FORTNIGHTLY' ? (
                            <div className="flex flex-col gap-0.5">
                              <span className="text-xs font-semibold text-violet-600 dark:text-violet-400">1st &amp; 16th Cycle</span>
                              <div className="flex items-center gap-1 text-[11px] text-muted">
                                <Clock size={11} />
                                <span>{tmpl.due_time || '18:00'}</span>
                              </div>
                            </div>
                          ) : tmpl.frequency === 'MONTHLY' ? (
                            <div className="flex flex-col gap-0.5">
                              <span className="text-xs font-semibold text-amber-600 dark:text-amber-400">
                                Day {tmpl.day_of_month || 1} of Month
                              </span>
                              <div className="flex items-center gap-1 text-[11px] text-muted">
                                <Clock size={11} />
                                <span>{tmpl.due_time || '18:00'}</span>
                              </div>
                            </div>
                          ) : tmpl.frequency === 'QUARTERLY' ? (
                            <div className="flex flex-col gap-0.5">
                              <span className="text-xs font-semibold text-pink-600 dark:text-pink-400">
                                Month {tmpl.quarter_month || 3} • Day {tmpl.day_of_month || 1}
                              </span>
                              <div className="flex items-center gap-1 text-[11px] text-muted">
                                <Clock size={11} />
                                <span>{tmpl.due_time || '18:00'}</span>
                              </div>
                            </div>
                          ) : tmpl.frequency === 'HALF_YEARLY' ? (
                            <div className="flex flex-col gap-0.5">
                              <span className="text-xs font-semibold text-cyan-600 dark:text-cyan-400">
                                Month {tmpl.half_yearly_month || 6} • Day {tmpl.day_of_month || 1}
                              </span>
                              <div className="flex items-center gap-1 text-[11px] text-muted">
                                <Clock size={11} />
                                <span>{tmpl.due_time || '18:00'}</span>
                              </div>
                            </div>
                          ) : tmpl.frequency === 'YEARLY' ? (
                            <div className="flex flex-col gap-0.5">
                              <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                                {['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][(tmpl.month_of_year || 12) - 1]} • Day {tmpl.day_of_month || 1}
                              </span>
                              <div className="flex items-center gap-1 text-[11px] text-muted">
                                <Clock size={11} />
                                <span>{tmpl.due_time || '18:00'}</span>
                              </div>
                            </div>
                          ) : (
                            <div className="flex flex-col gap-0.5">
                              <span className="text-xs font-semibold text-muted">
                                Day {tmpl.day_of_month || 1}
                              </span>
                              <div className="flex items-center gap-1 text-[11px] text-muted">
                                <Clock size={11} />
                                <span>{tmpl.due_time || '18:00'}</span>
                              </div>
                            </div>
                          )}
                        </td>

                        {/* Assigned To */}
                        <td className="px-4 py-3 align-top whitespace-normal break-words text-xs text-ink">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <User size={13} className="text-muted shrink-0" />
                            <span className="leading-snug">{tmpl.assigned_type === 'ALL' ? 'All Staff' : tmpl.assigned_employee_name || tmpl.assigned_employee_email}</span>
                          </div>
                        </td>

                        {/* Questions / Items */}
                        <td className="px-4 py-3 align-top">
                          <span className="bg-raised text-ink border border-solid border-line px-2 py-0.5 rounded-md font-semibold text-xs tabular-nums">
                            {(tmpl.items || []).length} items
                          </span>
                        </td>
                        <td className="px-4 py-3 align-top">
                          <select
                            value={s}
                            disabled={togglingStatusId === tmpl.id}
                            onChange={(e) => handleSetStatus(tmpl, e.target.value)}
                            className={`px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer outline-none border border-solid transition-colors ${
                              isAct
                                ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/35'
                                : isDrf
                                  ? 'bg-amber-500/12 text-amber-700 dark:text-amber-400 border-amber-500/35'
                                  : 'bg-red-500/12 text-red-700 dark:text-red-400 border-red-500/35'
                            }`}
                            title="Click to switch status directly"
                          >
                            <option value="ACTIVE" className="bg-surface text-emerald-700 font-semibold">🟢 Active</option>
                            <option value="INACTIVE" className="bg-surface text-red-700 font-semibold">🔴 Inactive</option>
                            <option value="DRAFT" className="bg-surface text-amber-700 font-semibold">📝 Draft</option>
                          </select>
                        </td>
                        <td className="px-4 py-3 text-right align-top">
                          <div className="flex gap-1.5 justify-end items-center">
                            <button
                              type="button"
                              onClick={() => handleCopyTemplate(tmpl)}
                              className="bg-emerald-500/10 hover:bg-emerald-500/18 border border-solid border-emerald-500/30 text-emerald-700 dark:text-emerald-400 cursor-pointer px-2 py-1 rounded-lg inline-flex items-center gap-1 text-[11px] font-semibold transition-colors"
                              title="Copy / Duplicate this template with same assigned employees"
                            >
                              <Copy size={12} /> Copy
                            </button>
                            <button
                              type="button"
                              onClick={() => handleEditTemplate(tmpl)}
                              className="bg-transparent hover:bg-blue-500/10 border-0 rounded-lg cursor-pointer text-blue-600 p-1.5 transition-colors"
                              title="Edit Template"
                            >
                              <Edit3 size={15} />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteTemplate(tmpl.id)}
                              className="bg-transparent hover:bg-red-500/10 border-0 rounded-lg cursor-pointer text-red-500 p-1.5 transition-colors"
                              title="Delete Template"
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table></MobileTableView>
            </div>

            {/* Standard Table Pagination for Templates */}
            <StandardTablePagination
              currentPage={currentTemplatePage}
              totalRecords={totalTemplatesCount}
              pageSize={templatePageSize === 'All' ? 100000 : Number(templatePageSize || 25)}
              onPageChange={setTemplatePage}
              onPageSizeChange={(newSize) => {
                setTemplatePageSize(newSize);
                setTemplatePage(1);
              }}
              style={{ marginTop: '0.5rem', borderRadius: '10px', paddingRight: '7rem' }}
            />
          </div>
        );
      })()}

      {/* ========================================================================= */}
      {/* TAB 3: COMPLIANCE & VERIFICATION AUDIT                                    */}
      {/* ========================================================================= */}
      {activeTab === 'compliance' && (() => {
        const teamEmailsSet = new Set(myReportingTeam.map(e => (e.email || '').toLowerCase().trim()));
        let filteredLogs = (complianceTeamFilter === 'MY_TEAM' && teamEmailsSet.size > 0)
          ? complianceLogs.filter(log => teamEmailsSet.has((log.employee_email || '').toLowerCase().trim()))
          : complianceLogs;

        // 1. Date preset / range filter (IST aligned)
        if (complianceDatePreset !== 'all' && (complianceStartDate || complianceEndDate)) {
          filteredLogs = filteredLogs.filter(log => {
            const raw = log.submitted_at || log.created_at;
            if (!raw) return true;
            const logDateStr = getISTDateParts(raw).dateStr;
            if (complianceStartDate && logDateStr < complianceStartDate) return false;
            if (complianceEndDate && logDateStr > complianceEndDate) return false;
            return true;
          });
        }

        // 2. Verification status filter
        if (complianceStatusFilter !== 'ALL') {
          filteredLogs = filteredLogs.filter(log => (log.verification_status || 'PENDING') === complianceStatusFilter);
        }

        // 3. Timing delay filter
        if (complianceTimingFilter !== 'ALL') {
          if (complianceTimingFilter === 'DELAYED') {
            filteredLogs = filteredLogs.filter(log => Boolean(log.delayInfo?.isDelayed));
          } else if (complianceTimingFilter === 'ON_TIME') {
            filteredLogs = filteredLogs.filter(log => !log.delayInfo?.isDelayed);
          }
        }

        // 4. Search query filter
        if (complianceSearchQuery.trim()) {
          const q = complianceSearchQuery.toLowerCase().trim();
          filteredLogs = filteredLogs.filter(log => {
            return (
              (log.employee_name || '').toLowerCase().includes(q) ||
              (log.employee_email || '').toLowerCase().includes(q) ||
              (log.template_title || '').toLowerCase().includes(q) ||
              (log.department || '').toLowerCase().includes(q) ||
              (log.period_key || '').toLowerCase().includes(q) ||
              (log.submission_notes || '').toLowerCase().includes(q)
            );
          });
        }

        // KPI Counts
        const totalSubmissions = filteredLogs.length;
        const pendingCount = filteredLogs.filter(l => (l.verification_status || 'PENDING') === 'PENDING').length;
        const approvedCount = filteredLogs.filter(l => l.verification_status === 'APPROVED').length;
        const delayedCount = filteredLogs.filter(l => Boolean(l.delayInfo?.isDelayed)).length;

        // 5. Pagination calculation
        const totalPages = Math.max(1, Math.ceil(totalSubmissions / compliancePageSize));
        const currentPage = Math.min(compliancePage, totalPages);
        const startIndex = (currentPage - 1) * compliancePageSize;
        const endIndex = Math.min(startIndex + compliancePageSize, totalSubmissions);
        const paginatedLogs = filteredLogs.slice(startIndex, endIndex);

        return (
          <div className="flex flex-col gap-3.5">
            {/* Header & Reporting Team Switcher */}
            <div className="flex justify-between items-center flex-wrap gap-3">
              <div>
                <h2 className="text-[15px] md:text-lg font-bold m-0 text-ink tracking-tight">
                  🛡️ Compliance &amp; Sign-Off Dashboard
                </h2>
                <p className="hidden md:block text-xs text-muted mt-0.5 mb-0">
                  Audit employee checklist completions, check submitted photos/readings, and sign off.
                </p>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {myReportingTeam.length > 0 && (
                  <select
                    value={complianceTeamFilter}
                    onChange={(e) => {
                      setComplianceTeamFilter(e.target.value);
                      setCompliancePage(1);
                    }}
                    className="px-3 py-1.5 rounded-xl border border-solid border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-400 font-bold text-xs cursor-pointer outline-none"
                  >
                    <option value="MY_TEAM">👥 My Reporting Team ({myReportingTeam.length} Members)</option>
                    {isAdmin && <option value="ALL">🏢 All Company Submissions</option>}
                  </select>
                )}

                <button
                  type="button"
                  onClick={() => loadCompliance(false)}
                  className="crm-saas-btn-secondary px-3 py-1.5 text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
                >
                  <RefreshCw size={13} /> Refresh
                </button>
              </div>
            </div>

            {/* Quick Date Presets & Filter Card */}
            <div className="crm-saas-card p-3.5 flex flex-col gap-3">
              {/* Row 1: Quick Date Presets Bar */}
              <div className="flex items-center justify-between flex-wrap gap-2.5">
                <div className="flex items-center gap-1.5 flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar md:flex-wrap w-full md:w-auto">
                  <span className="hidden md:inline-flex text-[11px] font-bold uppercase tracking-wider text-muted mr-1 items-center gap-1 shrink-0">
                    <Calendar size={13} className="text-sky-600" /> Quick Date
                  </span>

                  {[
                    { id: 'today', label: 'Today' },
                    { id: 'yesterday', label: 'Yesterday' },
                    { id: 'this_week', label: 'This Week' },
                    { id: 'last_week', label: 'Last Week' },
                    { id: 'this_month', label: 'This Month' },
                    { id: 'last_month', label: 'Last Month' },
                    { id: 'all', label: 'All Time' },
                    { id: 'custom', label: 'Custom' }
                  ].map(p => {
                    const isSelected = complianceDatePreset === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handleCompliancePresetChange(p.id)}
                        className={`shrink-0 whitespace-nowrap px-2.5 py-1 rounded-full text-xs cursor-pointer border border-solid transition-all ${
                          isSelected
                            ? 'bg-sky-600 text-white border-sky-600 font-semibold shadow-xs'
                            : 'bg-raised text-muted border-line font-medium hover:text-ink hover:bg-surface'
                        }`}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2">
                  <DateRangePicker
                    preset={complianceDatePreset}
                    startDate={complianceStartDate}
                    endDate={complianceEndDate}
                    onChange={handleComplianceDateRangeChange}
                    allowAllTime={true}
                    variant="compact"
                  />
                </div>
              </div>

              {/* Row 2: Search, Status Filter, Timing Filter & KPI Badges */}
              <div className="flex items-center justify-between flex-wrap gap-2.5 border-0 border-t border-solid border-line pt-3">
                <div className="flex items-center gap-2 flex-wrap flex-auto">
                  {/* Search Bar */}
                  <div className="relative w-full sm:w-auto min-w-0 sm:min-w-[220px] sm:max-w-[320px] sm:flex-1">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                    <input
                      type="text"
                      placeholder="Search employee, checklist, dept..."
                      value={complianceSearchQuery}
                      onChange={(e) => {
                        setComplianceSearchQuery(e.target.value);
                        setCompliancePage(1);
                      }}
                      className="crm-saas-input w-full pl-8 pr-8 py-1.5 text-xs"
                    />
                    {complianceSearchQuery && (
                      <button
                        type="button"
                        onClick={() => {
                          setComplianceSearchQuery('');
                          setCompliancePage(1);
                        }}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 bg-transparent border-0 cursor-pointer text-muted hover:text-ink p-0 flex items-center"
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>

                  {/* Status & Timing Dropdowns */}
                  <select
                    value={complianceStatusFilter}
                    onChange={(e) => {
                      setComplianceStatusFilter(e.target.value);
                      setCompliancePage(1);
                    }}
                    className="crm-saas-input w-full sm:w-auto min-w-0 px-3 py-1.5 text-xs font-semibold cursor-pointer"
                  >
                    <option value="ALL">All Status</option>
                    <option value="PENDING">⏳ Pending Review</option>
                    <option value="APPROVED">✅ Approved</option>
                    <option value="REJECTED">❌ Rejected</option>
                  </select>

                  <select
                    value={complianceTimingFilter}
                    onChange={(e) => {
                      setComplianceTimingFilter(e.target.value);
                      setCompliancePage(1);
                    }}
                    className="crm-saas-input w-full sm:w-auto min-w-0 px-3 py-1.5 text-xs font-semibold cursor-pointer"
                  >
                    <option value="ALL">All Timings</option>
                    <option value="ON_TIME">✓ On Time Only</option>
                    <option value="DELAYED">⚠️ Delayed Only</option>
                  </select>
                </div>

                {/* KPI Summary Badges */}
                <div className="flex items-center gap-1.5 flex-wrap text-xs font-semibold text-muted tabular-nums">
                  <span className="bg-raised border border-solid border-line px-2.5 py-1 rounded-lg">
                    Total: <strong className="text-ink">{totalSubmissions}</strong>
                  </span>
                  <span className="bg-amber-500/12 text-amber-700 dark:text-amber-400 border border-solid border-amber-500/25 px-2.5 py-1 rounded-lg">
                    ⏳ Pending: <strong>{pendingCount}</strong>
                  </span>
                  <span className="bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border border-solid border-emerald-500/25 px-2.5 py-1 rounded-lg">
                    ✅ Approved: <strong>{approvedCount}</strong>
                  </span>
                  {delayedCount > 0 && (
                    <span className="bg-red-500/12 text-red-700 dark:text-red-400 border border-solid border-red-500/25 px-2.5 py-1 rounded-lg">
                      ⚠️ Delayed: <strong>{delayedCount}</strong>
                    </span>
                  )}

                  {/* Layout View Toggle (Table / Tiles) */}
                  <TableViewToggle view={complianceTableView} onChange={setComplianceTableView} style={{ marginLeft: '0.25rem' }} />
                </div>
              </div>
            </div>

            {/* Submissions Table */}
            <div className="crm-saas-card overflow-auto max-h-[calc(100vh-355px)] min-h-[260px] relative">
              <MobileTableView id="Checklist/ChecklistModule-4" view={complianceTableView} hideToggle={true}><table
                className="min-w-full table-fixed border-collapse text-left text-xs sm:text-[13px]"
                style={{ width: `${getLogsTotalWidth()}px` }}
              >
                <thead className="sticky top-0 z-10 bg-raised">
                  <tr className="bg-raised border-0 border-b border-solid border-line text-muted">
                    <th className="sticky top-0 z-10 px-2 py-3 text-center bg-raised text-[11px] font-bold uppercase tracking-wider border-0 border-b border-solid border-line" style={{ width: `${logsColWidths.sr || 60}px` }}>
                      <div className="flex items-center justify-center w-full whitespace-nowrap">#</div>
                      <ColumnResizer columnKey="sr" isResizing={isLogsResizing('sr')} onMouseDown={(e) => handleLogsResizeStart('sr', e)} onTouchStart={(e) => handleLogsTouchStart('sr', e)} onDoubleClick={() => handleLogsReset('sr')} />
                    </th>
                    <th className="sticky top-0 z-10 px-4 py-3 bg-raised text-[11px] font-bold uppercase tracking-wider border-0 border-b border-solid border-line" style={{ width: `${logsColWidths.employee}px` }}>
                      <div className="flex items-center w-full whitespace-normal break-words leading-tight">Employee</div>
                      <ColumnResizer columnKey="employee" isResizing={isLogsResizing('employee')} onMouseDown={(e) => handleLogsResizeStart('employee', e)} onTouchStart={(e) => handleLogsTouchStart('employee', e)} onDoubleClick={() => handleLogsReset('employee')} />
                    </th>
                    <th className="sticky top-0 z-10 px-4 py-3 bg-raised text-[11px] font-bold uppercase tracking-wider border-0 border-b border-solid border-line" style={{ width: `${logsColWidths.checklist}px` }}>
                      <div className="flex items-center w-full whitespace-normal break-words leading-tight">Checklist</div>
                      <ColumnResizer columnKey="checklist" isResizing={isLogsResizing('checklist')} onMouseDown={(e) => handleLogsResizeStart('checklist', e)} onTouchStart={(e) => handleLogsTouchStart('checklist', e)} onDoubleClick={() => handleLogsReset('checklist')} />
                    </th>
                    <th className="sticky top-0 z-10 px-4 py-3 bg-raised text-[11px] font-bold uppercase tracking-wider border-0 border-b border-solid border-line" style={{ width: `${logsColWidths.period}px` }}>
                      <div className="flex items-center w-full whitespace-normal break-words leading-tight">Period</div>
                      <ColumnResizer columnKey="period" isResizing={isLogsResizing('period')} onMouseDown={(e) => handleLogsResizeStart('period', e)} onTouchStart={(e) => handleLogsTouchStart('period', e)} onDoubleClick={() => handleLogsReset('period')} />
                    </th>
                    <th className="sticky top-0 z-10 px-4 py-3 bg-raised text-[11px] font-bold uppercase tracking-wider border-0 border-b border-solid border-line" style={{ width: `${logsColWidths.submitted_at}px` }}>
                      <div className="flex items-center w-full whitespace-normal break-words leading-tight">Submitted At</div>
                      <ColumnResizer columnKey="submitted_at" isResizing={isLogsResizing('submitted_at')} onMouseDown={(e) => handleLogsResizeStart('submitted_at', e)} onTouchStart={(e) => handleLogsTouchStart('submitted_at', e)} onDoubleClick={() => handleLogsReset('submitted_at')} />
                    </th>
                    <th className="sticky top-0 z-10 px-4 py-3 bg-raised text-[11px] font-bold uppercase tracking-wider border-0 border-b border-solid border-line" style={{ width: `${logsColWidths.timing}px` }}>
                      <div className="flex items-center w-full whitespace-normal break-words leading-tight">Timing &amp; Delay</div>
                      <ColumnResizer columnKey="timing" isResizing={isLogsResizing('timing')} onMouseDown={(e) => handleLogsResizeStart('timing', e)} onTouchStart={(e) => handleLogsTouchStart('timing', e)} onDoubleClick={() => handleLogsReset('timing')} />
                    </th>
                    <th className="sticky top-0 z-10 px-4 py-3 bg-raised text-[11px] font-bold uppercase tracking-wider border-0 border-b border-solid border-line" style={{ width: `${logsColWidths.score}px` }}>
                      <div className="flex items-center w-full whitespace-normal break-words leading-tight">Score</div>
                      <ColumnResizer columnKey="score" isResizing={isLogsResizing('score')} onMouseDown={(e) => handleLogsResizeStart('score', e)} onTouchStart={(e) => handleLogsTouchStart('score', e)} onDoubleClick={() => handleLogsReset('score')} />
                    </th>
                    <th className="sticky top-0 z-10 px-4 py-3 bg-raised text-[11px] font-bold uppercase tracking-wider border-0 border-b border-solid border-line" style={{ width: `${logsColWidths.verification}px` }}>
                      <div className="flex items-center w-full whitespace-normal break-words leading-tight">Verification</div>
                      <ColumnResizer columnKey="verification" isResizing={isLogsResizing('verification')} onMouseDown={(e) => handleLogsResizeStart('verification', e)} onTouchStart={(e) => handleLogsTouchStart('verification', e)} onDoubleClick={() => handleLogsReset('verification')} />
                    </th>
                    <th className="sticky top-0 z-10 px-4 py-3 text-right bg-raised text-[11px] font-bold uppercase tracking-wider border-0 border-b border-solid border-line" style={{ width: `${logsColWidths.action}px` }}>
                      <div className="flex items-center justify-end w-full whitespace-normal break-words leading-tight">Action</div>
                      <ColumnResizer columnKey="action" isResizing={isLogsResizing('action')} onMouseDown={(e) => handleLogsResizeStart('action', e)} onTouchStart={(e) => handleLogsTouchStart('action', e)} onDoubleClick={() => handleLogsReset('action')} />
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedLogs.length === 0 && (
                    <tr>
                      <td colSpan={9} className="py-12 px-4 text-center text-muted">
                        <div className="text-2xl mb-1.5">🔍</div>
                        <div className="font-bold text-sm text-ink">No submissions found</div>
                        <div className="text-xs mt-0.5">Try adjusting your date range, search query, or status filter.</div>
                      </td>
                    </tr>
                  )}
                  {paginatedLogs.map((log, idx) => {
                    const humanPeriod = getHumanPeriodLabel(log.frequency, log.period_key);
                    const isApproved = log.verification_status === 'APPROVED';
                    const isRejected = log.verification_status === 'REJECTED';
                    const isDelayed = log.delayInfo?.isDelayed;
                    return (
                      <tr key={log.id} className="border-0 border-b border-solid border-line last:border-b-0 hover:bg-raised/60 transition-colors">
                        <td className="px-2 py-3 text-center align-top font-semibold text-muted text-xs tabular-nums">
                          {startIndex + idx + 1}
                        </td>
                        <td className="px-4 py-3 align-top whitespace-normal break-words">
                          <div className="font-semibold text-ink leading-snug">{log.employee_name}</div>
                          <div className="text-[11px] text-muted leading-snug mt-0.5" title={log.employee_email}>{log.employee_email}</div>
                          {log.department && (
                            <div className="text-[11px] text-muted mt-0.5">🏢 {log.department}</div>
                          )}
                        </td>
                        <td className="px-4 py-3 align-top whitespace-normal break-words">
                          <div className="font-semibold text-ink leading-snug">{log.template_title}</div>
                          <div className="flex gap-1.5 flex-wrap items-center mt-1">
                            <span className="text-[10px] text-sky-700 dark:text-sky-400 bg-sky-500/12 border border-solid border-sky-500/25 px-1.5 py-0.5 rounded font-bold inline-block">
                              {log.frequency}
                            </span>
                            {log.completion_mode === 'ANY_ONE' && (
                              <span className="text-[10px] text-teal-700 dark:text-teal-400 bg-teal-500/12 border border-solid border-teal-500/25 px-1.5 py-0.5 rounded font-bold">
                                🤝 Shared (Any 1)
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-xs align-top whitespace-normal break-words text-ink">
                          {humanPeriod}
                        </td>
                        <td className="px-4 py-3 text-xs text-muted align-top whitespace-normal break-words tabular-nums">
                          {log.submitted_at ? new Date(log.submitted_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) : 'N/A'}
                        </td>
                        <td className="px-4 py-3 align-top">
                          {isDelayed ? (
                            <span className="bg-red-500/12 text-red-700 dark:text-red-400 border border-solid border-red-500/25 px-2 py-0.5 rounded-full font-bold text-[11px] inline-flex items-center gap-1 whitespace-nowrap">
                              ⚠️ {log.delayInfo?.delayText || 'Delayed'}
                            </span>
                          ) : (
                            <span className="bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border border-solid border-emerald-500/25 px-2 py-0.5 rounded-full font-bold text-[11px] inline-flex items-center gap-1 whitespace-nowrap">
                              ✓ On Time
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 align-top">
                          <span className={`px-2 py-0.5 rounded-md font-bold text-[11px] tabular-nums border border-solid ${
                            log.status === 'COMPLETED'
                              ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/25'
                              : 'bg-amber-500/12 text-amber-700 dark:text-amber-400 border-amber-500/25'
                          }`}>
                            {log.items_completed_count}/{log.items_total_count} Done
                          </span>
                        </td>
                        <td className="px-4 py-3 align-top">
                          <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border border-solid whitespace-nowrap ${
                            isApproved
                              ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/25'
                              : isRejected
                                ? 'bg-red-500/12 text-red-700 dark:text-red-400 border-red-500/25'
                                : 'bg-amber-500/12 text-amber-700 dark:text-amber-400 border-amber-500/25'
                          }`}>
                            {log.verification_status || 'PENDING'}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right align-top">
                          <button
                            type="button"
                            onClick={() => handleOpenVerify(log)}
                            className={`border-0 text-white px-3 py-1.5 rounded-lg cursor-pointer text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs transition-all hover:opacity-95 whitespace-nowrap ${
                              isApproved ? 'bg-emerald-600' : 'bg-accent'
                            }`}
                          >
                            <ShieldCheck size={13} /> Review &amp; Verify
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table></MobileTableView>
            </div>

            {/* Standard Table Pagination */}
            <StandardTablePagination
              currentPage={currentPage}
              totalRecords={totalSubmissions}
              pageSize={compliancePageSize === 'All' ? 100000 : Number(compliancePageSize)}
              onPageChange={setCompliancePage}
              onPageSizeChange={(newSize) => {
                setCompliancePageSize(newSize);
                setCompliancePage(1);
              }}
              style={{ marginTop: '0.5rem', borderRadius: '10px', paddingRight: '7rem' }}
            />
          </div>
        );
      })()}

      {/* ========================================================================= */}
      {/* MODAL 1: CHECKLIST EXECUTION (FILL & SUBMIT)                               */}
      {/* ========================================================================= */}
      {executingChecklist && (
        <div className="crm-saas-modal-backdrop fixed inset-0 z-[9999] flex justify-center items-center p-4">
          <div className="crm-saas-modal w-full max-w-[650px] max-h-[90vh] flex flex-col overflow-hidden">
            {/* Header */}
            <div className="px-5 py-4 bg-surface border-0 border-b border-solid border-line flex justify-between items-center gap-3">
              <div className="min-w-0">
                <h3 className="m-0 text-base sm:text-lg font-bold text-ink tracking-tight truncate">{executingChecklist.template.title}</h3>
                <div className="text-xs text-muted mt-0.5">
                  {executingChecklist.template.frequency} • {getHumanPeriodLabel(executingChecklist.template.frequency, executingChecklist.currentPeriodKey)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setExecutingChecklist(null)}
                className="w-8 h-8 rounded-lg border border-solid border-line bg-raised text-muted hover:text-ink cursor-pointer flex items-center justify-center shrink-0 transition-colors"
              >
                <X size={16} />
              </button>
            </div>

            {/* Questions Body */}
            <div className="p-5 overflow-y-auto flex flex-col gap-4">
              {/* In-Modal Error Banner */}
              {executionError && (
                <div className="px-4 py-3 bg-red-500/10 text-red-700 dark:text-red-400 border border-solid border-red-500/35 rounded-xl text-xs flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5">
                    <AlertTriangle size={18} className="shrink-0 text-red-600" />
                    <div className="font-semibold">{executionError}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setExecutionError('')}
                    className="bg-transparent border-0 text-red-700 dark:text-red-400 cursor-pointer font-bold text-lg px-1 leading-none"
                    title="Dismiss"
                  >
                    ×
                  </button>
                </div>
              )}

              {/* Completed Lock Banner, Expired Banner, Locked Banner, or Active Banner */}
              {(() => {
                const isAlreadyCompleted = executingChecklist.status === 'COMPLETED' || executingChecklist.submission?.status === 'COMPLETED';
                const delayInfo = executingChecklist.delayInfo || {};
                const isLocked = delayInfo.isBeforeStart;
                const isExpired = delayInfo.isExpired;

                if (isAlreadyCompleted) {
                  return (
                    <div className="px-4 py-3 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-solid border-emerald-500/30 rounded-xl text-xs flex items-center gap-2.5">
                      <Lock size={16} className="shrink-0" />
                      <div>
                        <strong>
                          {executingChecklist.isCompletedByTeammate
                            ? `🤝 Shared Team Checklist Completed by ${executingChecklist.completedByName}:`
                            : '🔒 Checklist Submitted & Locked:'}
                        </strong>{' '}
                        This checklist was submitted on{' '}
                        <strong>{executingChecklist.submission?.submitted_at ? new Date(executingChecklist.submission.submitted_at).toLocaleString('en-IN') : 'Completed'}</strong>.
                        It is locked in View-Only mode and cannot be edited.
                      </div>
                    </div>
                  );
                }

                if (isExpired) {
                  return (
                    <div className="px-4 py-3 bg-red-500/10 text-red-700 dark:text-red-400 border border-solid border-red-500/30 rounded-xl text-xs flex items-center gap-2.5">
                      <AlertTriangle size={18} className="shrink-0 text-red-600" />
                      <div>
                        <strong>❌ Submission Window Expired (Missed):</strong> This checklist slot closed at <strong>{delayInfo.formattedExpire || 'Window End'}</strong>.
                        The buffer window has expired. Submissions are strictly locked and no longer accepted.
                      </div>
                    </div>
                  );
                }

                if (isLocked) {
                  return (
                    <div className="px-4 py-3 bg-raised text-muted border border-solid border-line rounded-xl text-xs flex items-center gap-2.5">
                      <Lock size={16} className="shrink-0" />
                      <div>
                        <strong className="text-ink">🔒 Checklist Locked:</strong> This checklist slot opens at <strong>{delayInfo.formattedStart}</strong>.
                        You cannot submit before the scheduled slot time.
                      </div>
                    </div>
                  );
                }

                return (
                  <div className={`px-4 py-3 rounded-xl border border-solid text-xs flex items-center gap-2.5 ${
                    delayInfo.badgeStatus === 'DELAYED_OPEN'
                      ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30'
                      : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
                  }`}>
                    <Clock size={16} className="shrink-0" />
                    <div>
                      {delayInfo.badgeStatus === 'DELAYED_OPEN' ? (
                        <>
                          <strong>⚠️ Late Submission Allowed:</strong> Buffer window closed at <strong>{delayInfo.formattedExpire}</strong> ({delayInfo.delayMinutes}m overdue). You can still fill and submit, and it will be recorded with a Late tag.
                        </>
                      ) : (
                        <>
                          <strong>🟢 Active Submission Window:</strong> Closes at <strong>{delayInfo.formattedExpire}</strong> ({delayInfo.delayText || 'Time remaining'}). Please complete all required items.
                        </>
                      )}
                    </div>
                  </div>
                );
              })()}

              {(() => {
                const isAlreadyCompleted = executingChecklist.status === 'COMPLETED' || executingChecklist.submission?.status === 'COMPLETED';
                const delayInfo = executingChecklist.delayInfo || {};
                const isBlocked = isAlreadyCompleted || delayInfo.isExpired || delayInfo.isBeforeStart;

                return executingChecklist.items.map((item, idx) => {
                  const val = execResponses[item.id];
                  return (
                    <div
                      key={item.id || idx}
                      className="bg-raised border border-solid border-line rounded-xl p-4 flex flex-col gap-2"
                    >
                      <div className="flex justify-between items-start gap-2">
                        <label className="font-semibold text-sm text-ink leading-snug">
                          {idx + 1}. {item.title} {item.is_required && !isBlocked && <span className="text-red-500">*</span>}
                        </label>
                        <span className="text-[11px] bg-surface border border-solid border-line px-2 py-0.5 rounded-md font-semibold text-muted whitespace-nowrap shrink-0">
                          {CHECKLIST_ITEM_TYPES.find(t => t.id === item.type)?.label || item.type || 'Done / Not Done'}
                        </span>
                      </div>

                      {item.standard_guideline && (
                        <p className="m-0 text-xs text-muted italic">
                          SOP: {item.standard_guideline}
                        </p>
                      )}

                      {/* Input based on type */}
                      {(item.type === 'done_not_done' || item.type === 'working_not_working' || item.type === 'updated_not_updated' || item.type === 'completed_not_completed' || item.type === 'checkbox' || !item.type) && (() => {
                        let opt1Label = 'Done';
                        let opt2Label = 'Not Done';
                        let opt1Val = 'DONE';
                        let opt2Val = 'NOT_DONE';
                        let icon1 = '✅';
                        let icon2 = '❌';

                        if (item.type === 'working_not_working') {
                          opt1Label = 'Working';
                          opt2Label = 'Not Working';
                          opt1Val = 'WORKING';
                          opt2Val = 'NOT_WORKING';
                          icon1 = '🟢';
                          icon2 = '🔴';
                        } else if (item.type === 'updated_not_updated') {
                          opt1Label = 'Updated';
                          opt2Label = 'Not Updated';
                          opt1Val = 'UPDATED';
                          opt2Val = 'NOT_UPDATED';
                          icon1 = '✅';
                          icon2 = '❌';
                        } else if (item.type === 'completed_not_completed') {
                          opt1Label = 'Completed';
                          opt2Label = 'Not Completed';
                          opt1Val = 'COMPLETED';
                          opt2Val = 'NOT_COMPLETED';
                          icon1 = '✅';
                          icon2 = '❌';
                        }

                        const isOpt1Selected = val === opt1Val || val === true || val === 'true' || val === opt1Label || val === 'YES' || val === 'yes';
                        const isOpt2Selected = val === opt2Val || val === false || val === 'false' || val === opt2Label || val === 'NO' || val === 'no';

                        return (
                          <div className="flex gap-2.5 mt-1 flex-wrap">
                            <button
                              type="button"
                              disabled={isBlocked}
                              onClick={() => handleResponseChange(item.id, opt1Val)}
                              className={`flex-1 min-w-[130px] px-3.5 py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all border border-solid ${
                                isBlocked ? 'cursor-not-allowed' : 'cursor-pointer'
                              } ${
                                isOpt1Selected
                                  ? 'border-emerald-600 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 ring-1 ring-emerald-500/30 shadow-xs'
                                  : 'border-line bg-surface text-muted hover:text-ink'
                              } ${isBlocked && !isOpt1Selected ? 'opacity-45' : ''}`}
                            >
                              <span>{icon1}</span> {opt1Label}
                            </button>

                            <button
                              type="button"
                              disabled={isBlocked}
                              onClick={() => handleResponseChange(item.id, opt2Val)}
                              className={`flex-1 min-w-[130px] px-3.5 py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all border border-solid ${
                                isBlocked ? 'cursor-not-allowed' : 'cursor-pointer'
                              } ${
                                isOpt2Selected
                                  ? 'border-red-600 bg-red-500/15 text-red-700 dark:text-red-400 ring-1 ring-red-500/30 shadow-xs'
                                  : 'border-line bg-surface text-muted hover:text-ink'
                              } ${isBlocked && !isOpt2Selected ? 'opacity-45' : ''}`}
                            >
                              <span>{icon2}</span> {opt2Label}
                            </button>
                          </div>
                        );
                      })()}

                      {item.type === 'number' && (
                        <input
                          type="number"
                          disabled={isBlocked}
                          placeholder="Enter measured reading / count..."
                          value={val || ''}
                          onChange={(e) => handleResponseChange(item.id, e.target.value)}
                          className={`crm-saas-input px-3 py-2 w-full text-xs ${isBlocked ? 'opacity-65 cursor-not-allowed' : ''}`}
                        />
                      )}

                      {(item.type === 'photo' || item.type === 'file') && (
                        <input
                          type="text"
                          disabled={isBlocked}
                          placeholder="Paste image / attachment link or notes..."
                          value={val || ''}
                          onChange={(e) => handleResponseChange(item.id, e.target.value)}
                          className={`crm-saas-input px-3 py-2 w-full text-xs ${isBlocked ? 'opacity-65 cursor-not-allowed' : ''}`}
                        />
                      )}

                      {item.type === 'text' && (
                        <textarea
                          disabled={isBlocked}
                          placeholder="Enter remarks or details..."
                          rows={2}
                          value={val || ''}
                          onChange={(e) => handleResponseChange(item.id, e.target.value)}
                          className={`crm-saas-input px-3 py-2 w-full text-xs resize-y ${isBlocked ? 'opacity-65 cursor-not-allowed' : ''}`}
                        />
                      )}
                    </div>
                  );
                });
              })()}

              {/* Overall Summary Notes */}
              <div>
                <label className="font-semibold text-xs text-ink block mb-1.5">
                  Overall Remarks / Notes:
                </label>
                <textarea
                  disabled={(() => {
                    const isAlreadyCompleted = executingChecklist.status === 'COMPLETED' || executingChecklist.submission?.status === 'COMPLETED';
                    const delayInfo = executingChecklist.delayInfo || {};
                    return isAlreadyCompleted || delayInfo.isExpired || delayInfo.isBeforeStart;
                  })()}
                  placeholder="Any general comments, observations or issues..."
                  rows={2}
                  value={execNotes}
                  onChange={(e) => setExecNotes(e.target.value)}
                  className={`crm-saas-input px-3 py-2 w-full text-xs resize-y ${
                    (executingChecklist.status === 'COMPLETED' || executingChecklist.submission?.status === 'COMPLETED' || executingChecklist.delayInfo?.isExpired || executingChecklist.delayInfo?.isBeforeStart)
                      ? 'opacity-65 cursor-not-allowed'
                      : ''
                  }`}
                />
              </div>
            </div>

            {/* Modal Footer */}
            {(() => {
              const isAlreadyCompleted = executingChecklist.status === 'COMPLETED' || executingChecklist.submission?.status === 'COMPLETED';
              const delayInfo = executingChecklist.delayInfo || {};
              const isLocked = delayInfo.isBeforeStart;
              const isExpired = delayInfo.isExpired;

              if (isAlreadyCompleted) {
                return (
                  <div className="px-5 py-3.5 bg-raised border-0 border-t border-solid border-line flex justify-between items-center gap-3">
                    <span className="text-xs text-emerald-700 dark:text-emerald-400 font-semibold flex items-center gap-1.5">
                      <CheckCircle2 size={15} /> Submission Recorded ({executingChecklist.submission?.items_completed_count || executingChecklist.items.length}/{executingChecklist.items.length} Items Done)
                    </span>
                    <button
                      type="button"
                      onClick={() => setExecutingChecklist(null)}
                      className="crm-saas-btn-primary px-5 py-2 text-xs font-semibold cursor-pointer"
                    >
                      Close
                    </button>
                  </div>
                );
              }

              if (isExpired) {
                return (
                  <div className="px-5 py-3.5 bg-red-500/8 border-0 border-t border-solid border-red-500/25 flex justify-between items-center gap-3">
                    <span className="text-xs text-red-700 dark:text-red-400 font-bold flex items-center gap-1.5">
                      <AlertTriangle size={15} /> Window Closed at {delayInfo.formattedExpire} (Missed)
                    </span>
                    <button
                      type="button"
                      onClick={() => setExecutingChecklist(null)}
                      className="border-0 bg-red-600 hover:bg-red-700 text-white px-5 py-2 rounded-xl cursor-pointer text-xs font-semibold transition-colors"
                    >
                      Close
                    </button>
                  </div>
                );
              }

              if (isLocked) {
                return (
                  <div className="px-5 py-3.5 bg-raised border-0 border-t border-solid border-line flex justify-between items-center gap-3">
                    <span className="text-xs text-muted font-bold flex items-center gap-1.5">
                      <Lock size={15} /> Locked until {delayInfo.formattedStart}
                    </span>
                    <button
                      type="button"
                      onClick={() => setExecutingChecklist(null)}
                      className="crm-saas-btn-secondary px-5 py-2 text-xs font-semibold cursor-pointer"
                    >
                      Close
                    </button>
                  </div>
                );
              }

              return (
                <div className="px-5 py-3.5 bg-raised border-0 border-t border-solid border-line flex justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => setExecutingChecklist(null)}
                    className="crm-saas-btn-secondary px-4 py-2 text-xs font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleSubmitExecution}
                    disabled={savingSubmission}
                    className="border-0 bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-2 rounded-xl cursor-pointer text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs transition-all disabled:opacity-60"
                  >
                    {savingSubmission ? <RefreshCw className="animate-spin" size={14} /> : <Check size={14} />}
                    Submit &amp; Complete
                  </button>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 2: TEMPLATE BUILDER                                                 */}
      {/* ========================================================================= */}
      {templateModalOpen && (
        <div className="crm-saas-modal-backdrop fixed inset-0 z-[9999] flex justify-center items-center p-4">
          <div className="crm-saas-modal w-full max-w-[760px] max-h-[92vh] flex flex-col overflow-hidden">
            {/* Header */}
            <div className="px-5 py-4 bg-surface border-0 border-b border-solid border-line flex justify-between items-center gap-3 flex-wrap">
              <h3 className="m-0 text-base sm:text-lg font-bold text-ink tracking-tight">
                {editingTemplate ? 'Edit Checklist Template' : 'Create Recurring Checklist Template'}
              </h3>
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-muted">Status:</span>
                <select
                  value={(templateForm.status || (templateForm.is_active ? 'ACTIVE' : 'INACTIVE')).toUpperCase()}
                  onChange={(e) => setTemplateForm(prev => ({
                    ...prev,
                    status: e.target.value,
                    is_active: e.target.value === 'ACTIVE'
                  }))}
                  className={`px-3 py-1 rounded-full text-xs font-bold cursor-pointer outline-none border border-solid ${
                    (templateForm.status || 'ACTIVE') === 'ACTIVE'
                      ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/35'
                      : (templateForm.status || 'ACTIVE') === 'DRAFT'
                        ? 'bg-amber-500/12 text-amber-700 dark:text-amber-400 border-amber-500/35'
                        : 'bg-red-500/12 text-red-700 dark:text-red-400 border-red-500/35'
                  }`}
                >
                  <option value="ACTIVE" className="bg-surface text-ink">🟢 Active (Published)</option>
                  <option value="INACTIVE" className="bg-surface text-ink">🔴 Inactive (Paused)</option>
                  <option value="DRAFT" className="bg-surface text-ink">📝 Draft (Work in Progress)</option>
                </select>
                <button
                  type="button"
                  onClick={() => setTemplateModalOpen(false)}
                  className="w-8 h-8 rounded-lg border border-solid border-line bg-raised text-muted hover:text-ink cursor-pointer flex items-center justify-center transition-colors"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {/* Template Form Body */}
            <div className="p-5 overflow-y-auto flex flex-col gap-4">
              {/* Row 1: Title & Department */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="font-semibold text-xs text-ink block mb-1.5">
                    Checklist Title *
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Daily Store Opening & Cleanliness Audit"
                    value={templateForm.title}
                    onChange={(e) => setTemplateForm(prev => ({ ...prev, title: e.target.value }))}
                    className="crm-saas-input px-3 py-2 w-full text-xs sm:text-sm"
                  />
                </div>

                <div>
                  <label className="font-semibold text-xs text-ink block mb-1.5">
                    🏢 Target Department *
                  </label>
                  <select
                    value={templateForm.department || ''}
                    onChange={(e) => setTemplateForm(prev => ({ ...prev, department: e.target.value }))}
                    className="crm-saas-input px-3 py-2 w-full text-xs sm:text-sm font-semibold cursor-pointer"
                    required
                  >
                    <option value="">-- Select Department (From Settings Master) --</option>
                    {availableDepartments.map(d => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Row 2: Recurrence Frequency Selector */}
              <div>
                <label className="font-bold text-xs text-ink block mb-2">
                  🔄 Recurrence Frequency *
                </label>
                <div className="flex gap-2 flex-wrap">
                  {FREQUENCIES_CONFIG.map(freq => {
                    const isSelected = templateForm.frequency === freq.id;
                    return (
                      <button
                        key={freq.id}
                        type="button"
                        onClick={() => {
                          const repCount = freq.id === 'DAILY' ? (templateForm.daily_repetition_count || 1) : 1;
                          const slots = freq.id === 'DAILY'
                            ? (templateForm.daily_slots?.length ? templateForm.daily_slots : generateDefaultDailySlots(repCount))
                            : [{ slot_id: 'S1', label: 'Cutoff Time', due_time: templateForm.due_time || '18:00' }];
                          setTemplateForm(prev => ({
                            ...prev,
                            frequency: freq.id,
                            daily_slots: slots,
                            due_time: slots[0]?.due_time || prev.due_time || '18:00'
                          }));
                        }}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 border border-solid transition-all ${
                          isSelected
                            ? 'shadow-xs'
                            : 'bg-surface text-muted border-line hover:text-ink hover:bg-raised'
                        }`}
                        style={isSelected ? {
                          borderColor: freq.badgeColor,
                          backgroundColor: `${freq.badgeColor}18`,
                          color: freq.badgeColor
                        } : undefined}
                      >
                        <span>{freq.icon}</span>
                        <span>{freq.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Dynamic Frequency Settings Box */}
              {templateForm.frequency === 'DAILY' && (
                <div className="bg-sky-500/8 p-4 rounded-xl border border-solid border-sky-500/25 flex flex-col gap-3">
                  <div className="flex justify-between items-center flex-wrap gap-2">
                    <div>
                      <span className="font-bold text-xs sm:text-sm text-sky-700 dark:text-sky-400 flex items-center gap-1.5">
                        ☀️ Daily Repetition (1 Din Me Kitni Bar?)
                      </span>
                      <p className="text-xs text-sky-600/90 dark:text-sky-400/80 m-0 mt-0.5">
                        Select how many times per day this checklist must be performed and submitted.
                      </p>
                    </div>

                    <div className="flex gap-1 flex-wrap max-w-[650px]">
                      {Array.from({ length: 18 }, (_, i) => i + 1).map(count => {
                        const isChosen = (templateForm.daily_repetition_count || 1) === count;
                        return (
                          <button
                            key={count}
                            type="button"
                            onClick={() => {
                              const newSlots = generateDefaultDailySlots(count, officeShiftBounds.startTime, officeShiftBounds.endTime);
                              setTemplateForm(prev => ({
                                ...prev,
                                daily_repetition_count: count,
                                daily_slots: newSlots,
                                due_time: newSlots[0]?.due_time || prev.due_time || '18:00'
                              }));
                            }}
                            className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer border border-solid tabular-nums transition-all ${
                              isChosen
                                ? 'border-sky-600 bg-sky-600 text-white shadow-xs'
                                : 'border-line bg-surface text-ink hover:bg-raised'
                            }`}
                          >
                            {count}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* If repetition == 1, show standard single Start / Cutoff Time picker */}
                  {(templateForm.daily_repetition_count || 1) === 1 && (
                    <div className="flex items-center gap-2.5 flex-wrap pt-1">
                      <span className="text-xs font-semibold text-sky-700 dark:text-sky-400">
                        {templateForm.window_mode === 'BEFORE_CUTOFF' ? 'Daily Cutoff (Closing) Time:' : 'Daily Start (Open) Time:'}
                      </span>
                      <input
                        type="time"
                        value={templateForm.due_time || '18:00'}
                        onChange={(e) => {
                          const val = e.target.value;
                          setTemplateForm(prev => ({
                            ...prev,
                            due_time: val,
                            daily_slots: [{ slot_id: 'S1', label: 'Daily Cutoff', due_time: val }]
                          }));
                        }}
                        className="crm-saas-input px-2.5 py-1.5 text-xs font-bold tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const fullMins = officeShiftBounds.durationMins;
                          setCustomBufferInput(String(fullMins));
                          setTemplateForm(prev => ({
                            ...prev,
                            window_mode: 'AFTER_START',
                            due_time: officeShiftBounds.startTime,
                            daily_slots: [{ slot_id: 'S1', label: 'Full Office Shift', due_time: officeShiftBounds.startTime }],
                            buffer_minutes: fullMins,
                            enforce_office_hours: true
                          }));
                        }}
                        className="px-2.5 py-1.5 rounded-lg border border-solid border-sky-500/40 bg-surface hover:bg-sky-500/10 text-sky-700 dark:text-sky-400 text-xs font-semibold cursor-pointer transition-colors"
                        title={`Set window across full Office Shift (${officeShiftBounds.displayRange})`}
                      >
                        🏢 Full Shift ({officeShiftBounds.startTime} – {officeShiftBounds.endTime})
                      </button>
                    </div>
                  )}

                  {/* If repetition > 1, show individual slot cards */}
                  {(templateForm.daily_repetition_count || 1) > 1 && (
                    <div className="bg-surface rounded-xl p-3.5 border border-solid border-line flex flex-col gap-2.5">
                      <div className="flex justify-between items-center flex-wrap gap-2">
                        <span className="text-xs font-bold text-sky-700 dark:text-sky-400">
                          ⏰ Execution Time Slots ({templateForm.daily_slots?.length || templateForm.daily_repetition_count} Separate Checklists / Day)
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const resetSlots = generateDefaultDailySlots(templateForm.daily_repetition_count || 1, officeShiftBounds.startTime, officeShiftBounds.endTime);
                            setTemplateForm(prev => ({
                              ...prev,
                              daily_slots: resetSlots,
                              due_time: resetSlots[0]?.due_time || prev.due_time
                            }));
                          }}
                          className="bg-transparent border-0 text-sky-600 dark:text-sky-400 text-xs cursor-pointer font-semibold hover:underline"
                        >
                          ⚡ Auto-distribute in Shift ({officeShiftBounds.startTime} - {officeShiftBounds.endTime})
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                        {(templateForm.daily_slots || []).map((slot, sIdx) => (
                          <div key={slot.slot_id || sIdx} className="bg-raised p-2.5 rounded-lg border border-solid border-line flex flex-col gap-1.5">
                            <div className="flex justify-between items-center gap-2">
                              <span className="text-xs font-bold text-muted">
                                Slot #{sIdx + 1} ({slot.slot_id})
                              </span>
                              <input
                                type="time"
                                value={slot.due_time || '18:00'}
                                onChange={(e) => {
                                  const updated = [...(templateForm.daily_slots || [])];
                                  updated[sIdx] = { ...updated[sIdx], due_time: e.target.value };
                                  setTemplateForm(prev => ({ ...prev, daily_slots: updated }));
                                }}
                                className="crm-saas-input px-2 py-1 text-xs font-bold tabular-nums"
                              />
                            </div>
                            <input
                              type="text"
                              placeholder={`Slot ${sIdx + 1} Label (e.g. Opening, Mid-Day, Closing)`}
                              value={slot.label || ''}
                              onChange={(e) => {
                                const updated = [...(templateForm.daily_slots || [])];
                                updated[sIdx] = { ...updated[sIdx], label: e.target.value };
                                setTemplateForm(prev => ({ ...prev, daily_slots: updated }));
                              }}
                              className="crm-saas-input px-2 py-1 text-xs w-full"
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {templateForm.frequency === 'WEEKLY' && (
                <div className="bg-emerald-500/8 p-4 rounded-xl border border-solid border-emerald-500/25 flex flex-col gap-2.5">
                  <span className="font-bold text-xs sm:text-sm text-emerald-700 dark:text-emerald-400">
                    🗓️ Weekly Scheduling (Select Active Days &amp; Cutoff Time)
                  </span>
                  <div className="flex gap-1.5 flex-wrap">
                    {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map(dayName => {
                      const isSelected = (templateForm.days_of_week || ['Monday']).includes(dayName);
                      return (
                        <button
                          key={dayName}
                          type="button"
                          onClick={() => {
                            setTemplateForm(prev => {
                              const cur = prev.days_of_week || ['Monday'];
                              const next = isSelected ? cur.filter(d => d !== dayName) : [...cur, dayName];
                              return { ...prev, days_of_week: next.length > 0 ? next : [dayName] };
                            });
                          }}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer border border-solid transition-all ${
                            isSelected
                              ? 'border-emerald-600 bg-emerald-600 text-white shadow-xs'
                              : 'border-line bg-surface text-ink hover:bg-raised'
                          }`}
                        >
                          {dayName.slice(0, 3)}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">Weekly Cutoff Time:</span>
                    <input
                      type="time"
                      value={templateForm.due_time || '18:00'}
                      onChange={(e) => setTemplateForm(prev => ({ ...prev, due_time: e.target.value }))}
                      className="crm-saas-input px-2.5 py-1.5 text-xs font-bold tabular-nums"
                    />
                  </div>
                </div>
              )}

              {templateForm.frequency === 'FORTNIGHTLY' && (
                <div className="bg-purple-500/8 p-4 rounded-xl border border-solid border-purple-500/25 flex flex-col gap-2">
                  <span className="font-bold text-xs sm:text-sm text-purple-700 dark:text-purple-400">
                    🌓 15 Days (Fortnightly) Scheduling
                  </span>
                  <p className="text-xs text-muted m-0">
                    This checklist triggers twice a month (Period 1: 1st - 15th, Period 2: 16th - Month End).
                  </p>
                  <div className="flex items-center gap-2 pt-1">
                    <span className="text-xs font-semibold text-purple-700 dark:text-purple-400">Period Cutoff Time:</span>
                    <input
                      type="time"
                      value={templateForm.due_time || '18:00'}
                      onChange={(e) => setTemplateForm(prev => ({ ...prev, due_time: e.target.value }))}
                      className="crm-saas-input px-2.5 py-1.5 text-xs font-bold tabular-nums"
                    />
                  </div>
                </div>
              )}

              {templateForm.frequency === 'MONTHLY' && (
                <div className="bg-amber-500/8 p-4 rounded-xl border border-solid border-amber-500/25 flex flex-col gap-2.5">
                  <span className="font-bold text-xs sm:text-sm text-amber-700 dark:text-amber-400">
                    📆 Monthly Scheduling (Select Target Date &amp; Cutoff Time)
                  </span>
                  <div className="flex items-center gap-3 flex-wrap">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-amber-700 dark:text-amber-400">Due on Day:</span>
                      <select
                        value={templateForm.day_of_month || 1}
                        onChange={(e) => setTemplateForm(prev => ({ ...prev, day_of_month: parseInt(e.target.value, 10) }))}
                        className="crm-saas-input px-2.5 py-1.5 text-xs font-semibold cursor-pointer"
                      >
                        {Array.from({ length: 31 }, (_, i) => i + 1).map(day => (
                          <option key={day} value={day}>
                            {day}{day === 1 ? 'st' : day === 2 ? 'nd' : day === 3 ? 'rd' : 'th'} of every month
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-amber-700 dark:text-amber-400">Cutoff Time:</span>
                      <input
                        type="time"
                        value={templateForm.due_time || '18:00'}
                        onChange={(e) => setTemplateForm(prev => ({ ...prev, due_time: e.target.value }))}
                        className="crm-saas-input px-2.5 py-1.5 text-xs font-bold tabular-nums"
                      />
                    </div>
                  </div>
                </div>
              )}

              {templateForm.frequency === 'QUARTERLY' && (
                <div className="bg-pink-500/8 p-4 rounded-xl border border-solid border-pink-500/25 flex flex-col gap-2.5">
                  <span className="font-bold text-xs sm:text-sm text-pink-700 dark:text-pink-400">
                    📊 Quarterly Scheduling (Every 3 Months)
                  </span>
                  <p className="text-xs text-muted m-0">
                    Triggers once every quarter (Q1: Jan-Mar, Q2: Apr-Jun, Q3: Jul-Sep, Q4: Oct-Dec). Select target month, due date &amp; cutoff time:
                  </p>
                  <div className="flex items-center gap-3 flex-wrap pt-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-pink-700 dark:text-pink-400">Quarter Month:</span>
                      <select
                        value={templateForm.quarter_month || 3}
                        onChange={(e) => setTemplateForm(prev => ({ ...prev, quarter_month: parseInt(e.target.value, 10) }))}
                        className="crm-saas-input px-2.5 py-1.5 text-xs font-semibold cursor-pointer"
                      >
                        <option value={1}>1st Month (Jan / Apr / Jul / Oct)</option>
                        <option value={2}>2nd Month (Feb / May / Aug / Nov)</option>
                        <option value={3}>3rd Month / Quarter-End (Mar / Jun / Sep / Dec)</option>
                      </select>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-pink-700 dark:text-pink-400">Due on Day:</span>
                      <select
                        value={templateForm.day_of_month || 1}
                        onChange={(e) => setTemplateForm(prev => ({ ...prev, day_of_month: parseInt(e.target.value, 10) }))}
                        className="crm-saas-input px-2.5 py-1.5 text-xs font-semibold cursor-pointer"
                      >
                        {Array.from({ length: 31 }, (_, i) => i + 1).map(day => (
                          <option key={day} value={day}>
                            {day}{day === 1 ? 'st' : day === 2 ? 'nd' : day === 3 ? 'rd' : 'th'} of month
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-pink-700 dark:text-pink-400">Cutoff Time:</span>
                      <input
                        type="time"
                        value={templateForm.due_time || '18:00'}
                        onChange={(e) => setTemplateForm(prev => ({ ...prev, due_time: e.target.value }))}
                        className="crm-saas-input px-2.5 py-1.5 text-xs font-bold tabular-nums"
                      />
                    </div>
                  </div>
                </div>
              )}

              {templateForm.frequency === 'HALF_YEARLY' && (
                <div className="bg-cyan-500/8 p-4 rounded-xl border border-solid border-cyan-500/25 flex flex-col gap-2.5">
                  <span className="font-bold text-xs sm:text-sm text-cyan-700 dark:text-cyan-400">
                    🏢 6 Months (Half-Yearly) Scheduling
                  </span>
                  <p className="text-xs text-muted m-0">
                    Triggers twice a year (1st Half: Jan-Jun, 2nd Half: Jul-Dec). Select target month, due date &amp; cutoff time:
                  </p>
                  <div className="flex items-center gap-3 flex-wrap pt-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-cyan-700 dark:text-cyan-400">Half-Year Month:</span>
                      <select
                        value={templateForm.half_yearly_month || 6}
                        onChange={(e) => setTemplateForm(prev => ({ ...prev, half_yearly_month: parseInt(e.target.value, 10) }))}
                        className="crm-saas-input px-2.5 py-1.5 text-xs font-semibold cursor-pointer"
                      >
                        <option value={1}>1st Month (January &amp; July)</option>
                        <option value={2}>2nd Month (February &amp; August)</option>
                        <option value={3}>3rd Month (March &amp; September)</option>
                        <option value={4}>4th Month (April &amp; October)</option>
                        <option value={5}>5th Month (May &amp; November)</option>
                        <option value={6}>6th Month / Half-Year End (June &amp; December)</option>
                      </select>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-cyan-700 dark:text-cyan-400">Due on Day:</span>
                      <select
                        value={templateForm.day_of_month || 1}
                        onChange={(e) => setTemplateForm(prev => ({ ...prev, day_of_month: parseInt(e.target.value, 10) }))}
                        className="crm-saas-input px-2.5 py-1.5 text-xs font-semibold cursor-pointer"
                      >
                        {Array.from({ length: 31 }, (_, i) => i + 1).map(day => (
                          <option key={day} value={day}>
                            {day}{day === 1 ? 'st' : day === 2 ? 'nd' : day === 3 ? 'rd' : 'th'} of month
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-cyan-700 dark:text-cyan-400">Cutoff Time:</span>
                      <input
                        type="time"
                        value={templateForm.due_time || '18:00'}
                        onChange={(e) => setTemplateForm(prev => ({ ...prev, due_time: e.target.value }))}
                        className="crm-saas-input px-2.5 py-1.5 text-xs font-bold tabular-nums"
                      />
                    </div>
                  </div>
                </div>
              )}

              {templateForm.frequency === 'YEARLY' && (
                <div className="bg-indigo-500/8 p-4 rounded-xl border border-solid border-indigo-500/25 flex flex-col gap-2.5">
                  <span className="font-bold text-xs sm:text-sm text-indigo-700 dark:text-indigo-400">
                    🏆 1 Year (Annual) Scheduling
                  </span>
                  <p className="text-xs text-muted m-0">
                    Triggers once every year. Select the target month, due date and cutoff time:
                  </p>
                  <div className="flex items-center gap-3 flex-wrap pt-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-indigo-700 dark:text-indigo-400">Target Month:</span>
                      <select
                        value={templateForm.month_of_year || 12}
                        onChange={(e) => setTemplateForm(prev => ({ ...prev, month_of_year: parseInt(e.target.value, 10) }))}
                        className="crm-saas-input px-2.5 py-1.5 text-xs font-semibold cursor-pointer"
                      >
                        {[
                          { id: 1, name: 'January' },
                          { id: 2, name: 'February' },
                          { id: 3, name: 'March' },
                          { id: 4, name: 'April' },
                          { id: 5, name: 'May' },
                          { id: 6, name: 'June' },
                          { id: 7, name: 'July' },
                          { id: 8, name: 'August' },
                          { id: 9, name: 'September' },
                          { id: 10, name: 'October' },
                          { id: 11, name: 'November' },
                          { id: 12, name: 'December' }
                        ].map(m => (
                          <option key={m.id} value={m.id}>{m.name}</option>
                        ))}
                      </select>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-indigo-700 dark:text-indigo-400">Due on Day:</span>
                      <select
                        value={templateForm.day_of_month || 1}
                        onChange={(e) => setTemplateForm(prev => ({ ...prev, day_of_month: parseInt(e.target.value, 10) }))}
                        className="crm-saas-input px-2.5 py-1.5 text-xs font-semibold cursor-pointer"
                      >
                        {Array.from({ length: 31 }, (_, i) => i + 1).map(day => (
                          <option key={day} value={day}>
                            {day}{day === 1 ? 'st' : day === 2 ? 'nd' : day === 3 ? 'rd' : 'th'} of month
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-indigo-700 dark:text-indigo-400">Cutoff Time:</span>
                      <input
                        type="time"
                        value={templateForm.due_time || '18:00'}
                        onChange={(e) => setTemplateForm(prev => ({ ...prev, due_time: e.target.value }))}
                        className="crm-saas-input px-2.5 py-1.5 text-xs font-bold tabular-nums"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Sunday & Holiday Scheduling Rules */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {/* Sunday Rule */}
                <div className="bg-raised p-3.5 rounded-xl border border-solid border-line flex flex-col gap-1.5">
                  <span className="text-xs font-bold text-ink">
                    📅 Sunday Checklist Rule
                  </span>
                  <span className="text-[11px] text-muted">
                    Should this checklist be required on Sundays?
                  </span>
                  <div className="flex gap-2 mt-1">
                    <button
                      type="button"
                      onClick={() => setTemplateForm(prev => ({ ...prev, include_sundays: true }))}
                      className={`flex-1 py-1.5 px-2.5 rounded-lg text-xs font-bold cursor-pointer border border-solid transition-all ${
                        templateForm.include_sundays !== false
                          ? 'border-emerald-600 bg-emerald-500/12 text-emerald-700 dark:text-emerald-400'
                          : 'border-line bg-surface text-muted hover:text-ink'
                      }`}
                    >
                      ✅ Yes (Include)
                    </button>
                    <button
                      type="button"
                      onClick={() => setTemplateForm(prev => ({ ...prev, include_sundays: false }))}
                      className={`flex-1 py-1.5 px-2.5 rounded-lg text-xs font-bold cursor-pointer border border-solid transition-all ${
                        templateForm.include_sundays === false
                          ? 'border-red-600 bg-red-500/12 text-red-700 dark:text-red-400'
                          : 'border-line bg-surface text-muted hover:text-ink'
                      }`}
                    >
                      ❌ No (Skip Sundays)
                    </button>
                  </div>
                </div>

                {/* Holiday Rule */}
                <div className="bg-raised p-3.5 rounded-xl border border-solid border-line flex flex-col gap-1.5">
                  <span className="text-xs font-bold text-ink">
                    🎉 Public / Company Holidays Rule
                  </span>
                  <span className="text-[11px] text-muted">
                    Should this checklist run on national &amp; company holidays?
                  </span>
                  <div className="flex gap-2 mt-1">
                    <button
                      type="button"
                      onClick={() => setTemplateForm(prev => ({ ...prev, include_holidays: true }))}
                      className={`flex-1 py-1.5 px-2.5 rounded-lg text-xs font-bold cursor-pointer border border-solid transition-all ${
                        templateForm.include_holidays === true
                          ? 'border-emerald-600 bg-emerald-500/12 text-emerald-700 dark:text-emerald-400'
                          : 'border-line bg-surface text-muted hover:text-ink'
                      }`}
                    >
                      ✅ Yes (Include)
                    </button>
                    <button
                      type="button"
                      onClick={() => setTemplateForm(prev => ({ ...prev, include_holidays: false }))}
                      className={`flex-1 py-1.5 px-2.5 rounded-lg text-xs font-bold cursor-pointer border border-solid transition-all ${
                        templateForm.include_holidays !== true
                          ? 'border-red-600 bg-red-500/12 text-red-700 dark:text-red-400'
                          : 'border-line bg-surface text-muted hover:text-ink'
                      }`}
                    >
                      ❌ No (Skip Holidays)
                    </button>
                  </div>
                </div>
              </div>

              {/* Time Window Buffer Setting */}
              {(() => {
                const bufferPresets = [
                  { mins: 15, label: '15 Mins' },
                  { mins: 20, label: '20 Mins (Std)' },
                  { mins: 30, label: '30 Mins' },
                  { mins: 45, label: '45 Mins' },
                  { mins: 60, label: '60 Mins (1 Hr)' },
                  { mins: 120, label: '120 (2 Hr)' },
                  { mins: 180, label: '180 (3 Hr)' },
                  { mins: 240, label: '240 (4 Hr)' },
                  { mins: 300, label: '300 (5 Hr)' },
                  { mins: 360, label: '360 (6 Hr)' },
                  { mins: 420, label: '420 (7 Hr)' },
                  { mins: 480, label: '480 (8 Hr)' }
                ];

                const rawParsedBuf = parseInt(String(customBufferInput).trim(), 10);
                const validCustomBuf = !isNaN(rawParsedBuf) && rawParsedBuf >= 1 && rawParsedBuf <= 1440 ? rawParsedBuf : null;
                const previewBuf = validCustomBuf || templateForm.buffer_minutes || 20;
                const activeWindowMode = templateForm.window_mode === 'BEFORE_CUTOFF' ? 'BEFORE_CUTOFF' : 'AFTER_START';

                const fmtTime12 = (totalMins) => {
                  const dayTag = totalMins < 0 ? ' (Prev Day)' : totalMins >= 1440 ? ' (Next Day)' : '';
                  const mod = ((Math.round(totalMins) % 1440) + 1440) % 1440;
                  const h24 = Math.floor(mod / 60);
                  const mm = String(mod % 60).padStart(2, '0');
                  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
                  const ap = h24 >= 12 ? 'PM' : 'AM';
                  return `${String(h12).padStart(2, '0')}:${mm} ${ap}${dayTag}`;
                };

                const previewSlots = (templateForm.frequency === 'DAILY' && (templateForm.daily_repetition_count || 1) > 1 && Array.isArray(templateForm.daily_slots) && templateForm.daily_slots.length > 0)
                  ? templateForm.daily_slots
                  : [{ slot_id: 'S1', label: templateForm.frequency === 'DAILY' ? 'Slot' : 'Cutoff Day', due_time: templateForm.due_time || '18:00' }];

                const computedWindows = previewSlots.map((sl, idx) => {
                  const anchorMins = parseTimeToMinutes(sl.due_time || '18:00', 1080);
                  const openMins = activeWindowMode === 'BEFORE_CUTOFF' ? (anchorMins - previewBuf) : anchorMins;
                  const closeMins = activeWindowMode === 'BEFORE_CUTOFF' ? anchorMins : (anchorMins + previewBuf);
                  const crossesMidnight = openMins < 0 || closeMins >= 1440;
                  const outsideShift = openMins < officeShiftBounds.startMins || closeMins > officeShiftBounds.endMins;
                  return {
                    label: sl.label || `Slot #${idx + 1}`,
                    anchorMins,
                    openMins,
                    closeMins,
                    openStr: fmtTime12(openMins),
                    closeStr: fmtTime12(closeMins),
                    crossesMidnight,
                    outsideShift
                  };
                });

                const sortedByOpen = [...computedWindows].sort((a, b) => a.openMins - b.openMins);
                const hasSlotOverlap = sortedByOpen.length > 1 && sortedByOpen.some((w, i) => i > 0 && w.openMins < sortedByOpen[i - 1].closeMins);
                const anyOutsideShift = computedWindows.some(w => w.outsideShift);
                const anyMidnight = computedWindows.some(w => w.crossesMidnight);
                const firstWin = computedWindows[0];
                const isNonDailyAfterStart = templateForm.frequency !== 'DAILY' && activeWindowMode !== 'BEFORE_CUTOFF';

                const canFitEndMinutes = activeWindowMode === 'AFTER_START' && firstWin && firstWin.anchorMins >= officeShiftBounds.startMins && firstWin.anchorMins < officeShiftBounds.endMins
                  ? (officeShiftBounds.endMins - firstWin.anchorMins)
                  : null;

                return (
                  <div className="bg-raised p-4 rounded-xl border border-solid border-line flex flex-col gap-3">
                    <div className="flex justify-between items-start flex-wrap gap-2">
                      <div>
                        <span className="text-xs font-bold text-ink flex items-center gap-1.5">
                          ⏳ Submission Window Buffer Time (Checklist kitni der tak khuli rahegi?)
                        </span>
                        <span className="text-[11px] text-muted block mt-0.5">
                          {activeWindowMode === 'BEFORE_CUTOFF'
                            ? 'Cutoff time se itne minutes pehle checklist unlock hogi aur exact Cutoff par close hogi.'
                            : 'Slot time par checklist unlock hogi aur Buffer time ke baad Expired / Missed mark ho jayegi.'}
                        </span>
                      </div>
                      <span className="text-[11px] font-bold bg-sky-500/12 text-sky-700 dark:text-sky-400 border border-solid border-sky-500/25 px-2.5 py-1 rounded-lg tabular-nums">
                        🏢 Office Shift: {officeShiftBounds.displayRange} ({officeShiftBounds.durationMins}m)
                      </span>
                    </div>

                    {/* Window Timing Mode Selector */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setTemplateForm(prev => ({ ...prev, window_mode: 'AFTER_START' }))}
                        className={`text-left px-3 py-2 rounded-xl cursor-pointer border border-solid transition-all ${
                          activeWindowMode !== 'BEFORE_CUTOFF'
                            ? 'border-blue-600 bg-blue-500/10 text-blue-700 dark:text-blue-300 ring-1 ring-blue-500/20'
                            : 'border-line bg-surface text-muted hover:text-ink'
                        }`}
                      >
                        <div className="text-xs font-bold">🟢 Opens At Slot Time (Standard)</div>
                        <div className="text-[11px] opacity-85 mt-0.5">Time par khulegi ➔ + Buffer par close hogi</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setTemplateForm(prev => ({ ...prev, window_mode: 'BEFORE_CUTOFF' }))}
                        className={`text-left px-3 py-2 rounded-xl cursor-pointer border border-solid transition-all ${
                          activeWindowMode === 'BEFORE_CUTOFF'
                            ? 'border-violet-600 bg-violet-500/10 text-violet-700 dark:text-violet-300 ring-1 ring-violet-500/20'
                            : 'border-line bg-surface text-muted hover:text-ink'
                        }`}
                      >
                        <div className="text-xs font-bold">🏁 Complete Before Cutoff</div>
                        <div className="text-[11px] opacity-85 mt-0.5">Cutoff se pehle khuli rahegi ➔ Cutoff par close</div>
                      </button>
                    </div>

                    {/* Preset Buffer Buttons (15m to 8 Hours) */}
                    <div className="flex gap-1.5 flex-wrap">
                      {bufferPresets.map(buf => {
                        const isSelected = validCustomBuf === buf.mins;
                        return (
                          <button
                            key={buf.mins}
                            type="button"
                            onClick={() => {
                              setCustomBufferInput(String(buf.mins));
                              setTemplateForm(prev => ({ ...prev, buffer_minutes: buf.mins }));
                            }}
                            className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer border border-solid transition-all ${
                              isSelected
                                ? 'border-blue-600 bg-blue-500/12 text-blue-700 dark:text-blue-400'
                                : 'border-line bg-surface text-muted hover:text-ink'
                            }`}
                          >
                            {buf.label}
                          </button>
                        );
                      })}
                    </div>

                    {/* Custom Minutes Input Row + Full Shift Button */}
                    <div className="flex items-center gap-2 flex-wrap pt-1">
                      <label htmlFor="custom_buffer_minutes_input" className="text-xs font-bold text-ink">
                        ✏️ Custom Minutes:
                      </label>
                      <input
                        id="custom_buffer_minutes_input"
                        type="number"
                        min={1}
                        max={1440}
                        placeholder="e.g. 90, 570"
                        value={customBufferInput}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setCustomBufferInput(raw);
                          const num = parseInt(raw, 10);
                          if (!isNaN(num) && num >= 1 && num <= 1440) {
                            setTemplateForm(prev => ({ ...prev, buffer_minutes: num }));
                          }
                        }}
                        className={`crm-saas-input w-[108px] px-2.5 py-1.5 text-xs font-bold tabular-nums ${
                          validCustomBuf ? 'border-blue-500/60' : 'border-red-500'
                        }`}
                      />
                      <span className={`text-xs font-bold tabular-nums ${validCustomBuf ? 'text-teal-600 dark:text-teal-400' : 'text-red-600'}`}>
                        {validCustomBuf ? `= ${formatDurationHuman(validCustomBuf * 60000)}` : 'Enter 1–1440 mins'}
                      </span>

                      <button
                        type="button"
                        onClick={() => {
                          setCustomBufferInput(String(officeShiftBounds.durationMins));
                          setTemplateForm(prev => ({
                            ...prev,
                            buffer_minutes: officeShiftBounds.durationMins,
                            due_time: activeWindowMode === 'BEFORE_CUTOFF' ? officeShiftBounds.endTime : officeShiftBounds.startTime,
                            daily_slots: (prev.daily_repetition_count || 1) === 1
                              ? [{ slot_id: 'S1', label: 'Full Office Shift', due_time: activeWindowMode === 'BEFORE_CUTOFF' ? officeShiftBounds.endTime : officeShiftBounds.startTime }]
                              : prev.daily_slots
                          }));
                        }}
                        className="ml-auto px-2.5 py-1.5 rounded-lg border border-solid border-teal-500/35 bg-teal-500/10 hover:bg-teal-500/18 text-teal-700 dark:text-teal-400 text-xs font-semibold cursor-pointer transition-colors"
                        title={`Set buffer to full ${officeShiftBounds.durationMins} mins (${officeShiftBounds.displayRange})`}
                      >
                        ⚡ Use Full Shift ({officeShiftBounds.durationMins}m)
                      </button>
                    </div>

                    {/* Office Shift Guard Checkbox & Live Window Preview */}
                    <div className={`rounded-xl px-3.5 py-2.5 border border-solid flex flex-col gap-2 ${
                      (templateForm.enforce_office_hours && (anyOutsideShift || anyMidnight) && !isNonDailyAfterStart)
                        ? 'bg-red-500/8 border-red-500/35'
                        : 'bg-surface border-line'
                    }`}>
                      <div className="flex justify-between items-center flex-wrap gap-2">
                        <div className="text-xs font-semibold text-ink tabular-nums">
                          {isNonDailyAfterStart ? (
                            <span className="text-sky-700 dark:text-sky-400">
                              ℹ️ Weekly/Monthly Note: Checklist Cutoff Day par 12:00 AM se {firstWin?.closeStr || templateForm.due_time} tak open rehti hai. X ghante pehle open rakhne ke liye &quot;🏁 Complete Before Cutoff&quot; chunein.
                            </span>
                          ) : (
                            <span>
                              🕒 Live Window Preview:{' '}
                              {computedWindows.length === 1 ? (
                                <strong className={(anyOutsideShift && templateForm.enforce_office_hours) ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'}>
                                  {firstWin.openStr} ➔ {firstWin.closeStr} ({formatDurationHuman(previewBuf * 60000)})
                                </strong>
                              ) : (
                                <strong className={(anyOutsideShift && templateForm.enforce_office_hours) ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'}>
                                  {computedWindows.slice(0, 3).map((w, i) => `#${i + 1}: ${w.openStr}–${w.closeStr}`).join(' | ')}
                                  {computedWindows.length > 3 ? ` (+${computedWindows.length - 3} more)` : ''}
                                </strong>
                              )}
                            </span>
                          )}
                        </div>

                        <label className="flex items-center gap-1.5 text-xs font-semibold text-ink cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(templateForm.enforce_office_hours)}
                            onChange={(e) => setTemplateForm(prev => ({ ...prev, enforce_office_hours: e.target.checked }))}
                            className="cursor-pointer accent-blue-600"
                          />
                          Keep inside Office Shift ({officeShiftBounds.startTime}–{officeShiftBounds.endTime})
                        </label>
                      </div>

                      {/* Shift / Midnight / Overlap Warnings + 1-Click Auto Fix */}
                      {!isNonDailyAfterStart && (anyOutsideShift || anyMidnight) && (
                        <div className={`flex items-center justify-between flex-wrap gap-2 text-xs ${
                          templateForm.enforce_office_hours ? 'text-red-700 dark:text-red-400' : 'text-amber-700 dark:text-amber-400'
                        }`}>
                          <span>
                            {anyMidnight
                              ? `⚠️ Window midnight cross kar rahi hai (Next Day/Prev Day) aur Office Shift (${officeShiftBounds.displayRange}) ke bahar hai.`
                              : `⚠️ Window Office Shift (${officeShiftBounds.displayRange}) ke bahar jaa rahi hai.`}
                          </span>
                          {(templateForm.daily_repetition_count || 1) === 1 && (
                            <div className="flex gap-1.5 flex-wrap">
                              {canFitEndMinutes && canFitEndMinutes >= 1 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCustomBufferInput(String(canFitEndMinutes));
                                    setTemplateForm(prev => ({ ...prev, buffer_minutes: canFitEndMinutes }));
                                  }}
                                  className="px-2.5 py-1 rounded-lg border border-solid border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-400 text-[11px] font-bold cursor-pointer"
                                >
                                  ✂️ Fit till {officeShiftBounds.endTime} ({canFitEndMinutes}m)
                                </button>
                              )}
                              {activeWindowMode === 'AFTER_START' && previewBuf <= officeShiftBounds.durationMins && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setTemplateForm(prev => ({
                                      ...prev,
                                      window_mode: 'BEFORE_CUTOFF',
                                      due_time: officeShiftBounds.endTime,
                                      daily_slots: [{ slot_id: 'S1', label: 'Daily Cutoff', due_time: officeShiftBounds.endTime }]
                                    }));
                                  }}
                                  className="px-2.5 py-1 rounded-lg border border-solid border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-400 text-[11px] font-bold cursor-pointer"
                                >
                                  🏁 Switch to Cutoff {officeShiftBounds.endTime}
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {hasSlotOverlap && (
                        <div className="text-xs text-amber-700 dark:text-amber-400 bg-amber-500/10 px-2.5 py-1.5 rounded-lg border border-solid border-amber-500/25 font-semibold">
                          ⚠️ Multi-Slot Overlap: Buffer ({previewBuf}m) 2 slots ke gap se zyada hai — ek slot close hone se pehle agla slot open ho jayega.
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* Delayed / Late Submission Setting Toggle */}
              <div className={`p-3.5 rounded-xl border border-solid flex items-start gap-3 transition-all ${
                templateForm.allow_delayed_submission
                  ? 'bg-amber-500/10 border-amber-500/35'
                  : 'bg-raised border-line'
              }`}>
                <input
                  type="checkbox"
                  id="allow_delayed_submission_toggle"
                  checked={Boolean(templateForm.allow_delayed_submission)}
                  onChange={(e) => setTemplateForm(prev => ({ ...prev, allow_delayed_submission: e.target.checked }))}
                  className="w-4 h-4 mt-0.5 cursor-pointer accent-amber-600 shrink-0"
                />
                <div className="flex flex-col gap-0.5 cursor-pointer">
                  <label htmlFor="allow_delayed_submission_toggle" className={`text-xs sm:text-sm font-bold cursor-pointer flex items-center gap-1.5 ${
                    templateForm.allow_delayed_submission ? 'text-amber-700 dark:text-amber-400' : 'text-ink'
                  }`}>
                    <span>⚠️ Allow Late / Delayed Submissions (Delay Submission Option)</span>
                  </label>
                  <span className="text-xs text-muted">
                    {templateForm.allow_delayed_submission
                      ? '✓ Enabled: Buffer time khatam hone ke baad bhi checklist submit ki ja sakegi (Dashboard me "Completed Late / Delayed" tag ke sath record hogi).'
                      : '✗ Disabled (Strict Window): Buffer time cross hone par slot lock ho jayega aur "Expired / Missed" mark ho jayega.'}
                  </span>
                </div>
              </div>

              {/* Row 3: Assignment Target Selector (Single, Multi, All Staff) */}
              <div className="bg-raised p-4 rounded-xl border border-solid border-line flex flex-col gap-3">
                <div className="flex justify-between items-center flex-wrap gap-2">
                  <label className="font-bold text-xs sm:text-sm text-ink">
                    Assign Checklist To:
                  </label>
                  <div className="flex gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setTemplateForm(prev => ({
                        ...prev,
                        assignment_mode: 'SINGLE',
                        assigned_type: 'EMPLOYEE',
                        completion_mode: 'INDIVIDUAL',
                        assigned_employee_email: (prev.assigned_employee_email || '').split(',')[0] || userEmail || ''
                      }))}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer border border-solid transition-all ${
                        templateForm.assignment_mode === 'SINGLE'
                          ? 'border-blue-500 bg-blue-500/12 text-blue-700 dark:text-blue-400'
                          : 'border-line bg-surface text-muted hover:text-ink'
                      }`}
                    >
                      👤 Single Employee
                    </button>
                    <button
                      type="button"
                      onClick={() => setTemplateForm(prev => ({
                        ...prev,
                        assignment_mode: 'MULTI',
                        assigned_type: 'EMPLOYEE'
                      }))}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer border border-solid transition-all ${
                        templateForm.assignment_mode === 'MULTI'
                          ? 'border-blue-500 bg-blue-500/12 text-blue-700 dark:text-blue-400'
                          : 'border-line bg-surface text-muted hover:text-ink'
                      }`}
                    >
                      👥 Multiple Employees (Select 5, 10, 15+ Staff)
                    </button>
                    <button
                      type="button"
                      onClick={() => setTemplateForm(prev => ({
                        ...prev,
                        assignment_mode: 'ALL',
                        assigned_type: 'ALL',
                        assigned_employee_email: '',
                        assigned_employee_name: 'All Staff'
                      }))}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer border border-solid transition-all ${
                        templateForm.assignment_mode === 'ALL'
                          ? 'border-violet-500 bg-violet-500/12 text-violet-700 dark:text-violet-400'
                          : 'border-line bg-surface text-muted hover:text-ink'
                      }`}
                    >
                      🏢 All Staff (Company-Wide)
                    </button>
                  </div>
                </div>

                {templateForm.assignment_mode === 'SINGLE' && (
                  <div>
                    <SearchableEmployeeSelect
                      employees={employeesList}
                      selectedEmail={templateForm.assigned_employee_email}
                      placeholder="Search & select single employee..."
                      onSelect={(emp) => {
                        setTemplateForm(prev => ({
                          ...prev,
                          assigned_employee_email: emp?.email || '',
                          assigned_employee_name: emp ? emp.name || emp.emp_name : '',
                          department: emp?.department || prev.department,
                          assigned_type: 'EMPLOYEE'
                        }));
                      }}
                    />
                    <div className="text-[11px] text-muted mt-1.5">
                      ℹ️ This checklist will appear only in this selected employee&apos;s personal dashboard.
                    </div>
                  </div>
                )}

                {templateForm.assignment_mode === 'MULTI' && (
                  <div>
                    <SearchableEmployeeSelect
                      isMulti={true}
                      employees={employeesList}
                      selectedEmails={templateForm.assigned_employee_email ? templateForm.assigned_employee_email.split(',') : []}
                      placeholder="Search & check multiple employees (e.g. 10-15 staff)..."
                      onMultiSelect={(objs, emails) => {
                        const names = objs.map(o => o.name || o.emp_name).filter(Boolean);
                        const displayName = names.length > 0
                          ? `${names.length} Employees (${names.slice(0, 2).join(', ')}${names.length > 2 ? '...' : ''})`
                          : '';
                        setTemplateForm(prev => ({
                          ...prev,
                          assigned_employee_email: emails.join(','),
                          assigned_employee_name: displayName,
                          assigned_type: 'EMPLOYEE'
                        }));
                      }}
                    />
                  </div>
                )}

                {templateForm.assignment_mode === 'ALL' && (
                  <div className="px-3.5 py-2.5 bg-violet-500/10 border border-solid border-violet-500/25 rounded-xl text-xs text-violet-700 dark:text-violet-300 flex items-center gap-2">
                    <span>🏢</span>
                    <span><strong>Company-Wide Assignment:</strong> Every employee in the company is included in this checklist schedule.</span>
                  </div>
                )}

                {(templateForm.assignment_mode === 'MULTI' || templateForm.assignment_mode === 'ALL') && (
                  <div className={`rounded-xl p-3.5 border border-solid flex flex-col gap-2.5 ${
                    templateForm.completion_mode === 'ANY_ONE'
                      ? 'bg-teal-500/8 border-teal-500/30'
                      : 'bg-blue-500/8 border-blue-500/25'
                  }`}>
                    <div className={`text-xs font-bold flex items-center gap-1.5 ${
                      templateForm.completion_mode === 'ANY_ONE' ? 'text-teal-700 dark:text-teal-400' : 'text-blue-700 dark:text-blue-400'
                    }`}>
                      <span>🎯 Completion Rule (Group me kaise complete ho?)</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setTemplateForm(prev => ({ ...prev, completion_mode: 'INDIVIDUAL' }))}
                        className={`text-left px-3 py-2.5 rounded-xl cursor-pointer border border-solid transition-all ${
                          templateForm.completion_mode !== 'ANY_ONE'
                            ? 'border-blue-600 bg-surface text-blue-700 dark:text-blue-300 ring-1 ring-blue-500/20'
                            : 'border-line bg-surface/70 text-muted hover:text-ink'
                        }`}
                      >
                        <div className="text-xs font-bold">🔒 Everyone Separately (Default)</div>
                        <div className="text-[11px] opacity-85 mt-0.5">
                          Har selected employee ko apni-apni checklist alag se submit karni hogi.
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setTemplateForm(prev => ({ ...prev, completion_mode: 'ANY_ONE' }))}
                        className={`text-left px-3 py-2.5 rounded-xl cursor-pointer border border-solid transition-all ${
                          templateForm.completion_mode === 'ANY_ONE'
                            ? 'border-teal-600 bg-surface text-teal-700 dark:text-teal-300 ring-1 ring-teal-500/20'
                            : 'border-line bg-surface/70 text-muted hover:text-ink'
                        }`}
                      >
                        <div className="text-xs font-bold">🤝 Anyone Completes = Done for All</div>
                        <div className="text-[11px] opacity-85 mt-0.5">
                          Assigned logon me se koi 1 bhi complete karega to sabke liye complete ho jayegi.
                        </div>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Items / Questions Builder */}
              <div>
                <div className="flex justify-between items-center mb-2.5">
                  <label className="font-bold text-sm text-ink">
                    Checklist Questions / Sub-items ({templateForm.items.length})
                  </label>
                  <button
                    type="button"
                    onClick={handleAddItemToTemplate}
                    className="crm-saas-btn-secondary px-3 py-1.5 text-xs font-semibold cursor-pointer inline-flex items-center gap-1"
                  >
                    <Plus size={14} /> Add Item
                  </button>
                </div>

                <div className="flex flex-col gap-2.5">
                  {templateForm.items.map((item, idx) => (
                    <div
                      key={item.id || idx}
                      className="grid grid-cols-1 sm:grid-cols-[2fr_1fr_auto_auto] gap-2.5 items-center bg-raised p-3 rounded-xl border border-solid border-line"
                    >
                      <input
                        type="text"
                        placeholder={`Question / Step #${idx + 1}...`}
                        value={item.title}
                        onChange={(e) => handleUpdateTemplateItem(idx, 'title', e.target.value)}
                        className="crm-saas-input px-3 py-2 w-full text-xs"
                      />

                      <select
                        value={item.type || 'done_not_done'}
                        onChange={(e) => handleUpdateTemplateItem(idx, 'type', e.target.value)}
                        className="crm-saas-input px-2.5 py-2 text-xs font-medium cursor-pointer"
                      >
                        {CHECKLIST_ITEM_TYPES.map(t => (
                          <option key={t.id} value={t.id}>{t.label}</option>
                        ))}
                      </select>

                      <label className="flex items-center gap-1.5 text-xs text-ink font-medium cursor-pointer whitespace-nowrap">
                        <input
                          type="checkbox"
                          checked={item.is_required}
                          onChange={(e) => handleUpdateTemplateItem(idx, 'is_required', e.target.checked)}
                          className="cursor-pointer accent-indigo-600"
                        />
                        Required
                      </label>

                      <button
                        type="button"
                        onClick={() => handleRemoveTemplateItem(idx)}
                        className="bg-transparent hover:bg-red-500/10 border-0 rounded-lg text-red-500 p-1.5 cursor-pointer flex items-center justify-center transition-colors"
                        title="Remove question"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="px-5 py-3.5 bg-raised border-0 border-t border-solid border-line flex justify-between items-center flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => setTemplateModalOpen(false)}
                className="crm-saas-btn-secondary px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>

              <div className="flex gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => handleSaveTemplate('DRAFT')}
                  className="bg-amber-500/12 hover:bg-amber-500/20 text-amber-700 dark:text-amber-400 border border-solid border-amber-500/35 px-3.5 py-2 rounded-xl cursor-pointer text-xs font-semibold transition-colors"
                  title="Save as work-in-progress draft without assigning"
                >
                  📝 Save as Draft
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveTemplate('INACTIVE')}
                  className="bg-red-500/12 hover:bg-red-500/20 text-red-700 dark:text-red-400 border border-solid border-red-500/35 px-3.5 py-2 rounded-xl cursor-pointer text-xs font-semibold transition-colors"
                  title="Save but keep paused/inactive"
                >
                  🔴 Save as Inactive
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveTemplate('ACTIVE')}
                  className="border-0 bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl cursor-pointer text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs transition-all"
                >
                  <Check size={14} /> 🟢 Publish &amp; Activate
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 3: MANAGER VERIFICATION SIGN-OFF                                    */}
      {/* ========================================================================= */}
      {verifyModalOpen && verifyingSubmission && (
        <div className="crm-saas-modal-backdrop fixed inset-0 z-[9999] flex justify-center items-center p-4">
          <div className="crm-saas-modal w-full max-w-[550px] flex flex-col overflow-hidden">
            <div className="px-5 py-4 bg-surface border-0 border-b border-solid border-line flex justify-between items-center gap-3">
              <h3 className="m-0 text-base sm:text-lg font-bold text-ink tracking-tight">Review Checklist Submission</h3>
              <button
                type="button"
                onClick={() => setVerifyModalOpen(false)}
                className="w-8 h-8 rounded-lg border border-solid border-line bg-raised text-muted hover:text-ink cursor-pointer flex items-center justify-center transition-colors"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 flex flex-col gap-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-raised p-3.5 rounded-xl border border-solid border-line">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-muted block">Employee</span>
                  <div className="font-semibold text-xs sm:text-sm text-ink mt-0.5">{verifyingSubmission.employee_name}</div>
                  <div className="text-[11px] text-muted truncate">{verifyingSubmission.employee_email}</div>
                </div>
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-muted block">Checklist</span>
                  <div className="font-semibold text-xs sm:text-sm text-ink mt-0.5">{verifyingSubmission.template_title}</div>
                  <div className="text-[11px] text-muted">{verifyingSubmission.frequency}</div>
                </div>
              </div>

              {verifyingSubmission.responses && Object.keys(verifyingSubmission.responses).length > 0 && (
                <div>
                  <span className="text-xs text-muted font-semibold block mb-1.5">
                    Item Responses ({Object.keys(verifyingSubmission.responses).length}):
                  </span>
                  <div className="flex flex-col gap-1 max-h-[180px] overflow-y-auto bg-raised p-2.5 rounded-xl border border-solid border-line">
                    {Object.entries(verifyingSubmission.responses).map(([k, v], idx) => {
                      let displayVal = String(v);
                      let badgeTone = 'bg-surface text-ink border-line';

                      if (v === 'DONE' || v === true || v === 'true' || v === 'WORKING' || v === 'UPDATED' || v === 'COMPLETED' || v === 'YES') {
                        badgeTone = 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/25';
                        displayVal = v === 'WORKING' ? '🟢 Working' : v === 'UPDATED' ? '✅ Updated' : v === 'COMPLETED' ? '✅ Completed' : '✅ Done';
                      } else if (v === 'NOT_DONE' || v === false || v === 'false' || v === 'NOT_WORKING' || v === 'NOT_UPDATED' || v === 'NOT_COMPLETED' || v === 'NO') {
                        badgeTone = 'bg-red-500/12 text-red-700 dark:text-red-400 border-red-500/25';
                        displayVal = v === 'NOT_WORKING' ? '🔴 Not Working' : v === 'NOT_UPDATED' ? '❌ Not Updated' : v === 'NOT_COMPLETED' ? '❌ Not Completed' : '❌ Not Done';
                      }

                      return (
                        <div key={k} className="flex justify-between items-center text-xs px-2 py-1.5 border-0 border-b border-solid border-line last:border-b-0">
                          <span className="text-muted font-medium">Item #{idx + 1}</span>
                          <span className={`font-bold px-2 py-0.5 rounded-md border border-solid ${badgeTone}`}>
                            {displayVal}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <span className="text-xs font-semibold text-muted block mb-1">Employee Submission Notes:</span>
                <div className="bg-raised border border-solid border-line px-3 py-2 rounded-xl text-xs text-ink">
                  {verifyingSubmission.submission_notes || 'No remarks submitted.'}
                </div>
              </div>

              <div>
                <label className="font-semibold text-xs text-ink block mb-1.5">
                  Manager Remarks / Feedback:
                </label>
                <textarea
                  placeholder="Approved / Notes..."
                  rows={2}
                  value={verifyRemarks}
                  onChange={(e) => setVerifyRemarks(e.target.value)}
                  className="crm-saas-input px-3 py-2 w-full text-xs resize-y"
                />
              </div>
            </div>

            <div className="px-5 py-3.5 bg-raised border-0 border-t border-solid border-line flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => handleSaveVerification('REVISION_REQUESTED')}
                className="border-0 bg-red-600 hover:bg-red-700 text-white px-4 py-2 rounded-xl cursor-pointer text-xs font-semibold transition-colors"
              >
                Request Revision
              </button>
              <button
                type="button"
                onClick={() => handleSaveVerification('APPROVED')}
                className="border-0 bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-2 rounded-xl cursor-pointer text-xs font-semibold shadow-xs transition-colors"
              >
                Approve &amp; Sign Off
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
