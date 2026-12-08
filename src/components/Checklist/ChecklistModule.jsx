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
    <div className="p-0 flex flex-col gap-2.5 h-full overflow-y-auto">
      
      {/* Toast Alert */}
      {successMsg && (
        <div className="px-4 py-2.5 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 rounded-lg flex items-center gap-2 font-medium text-[13px]">
          <CheckCircle2 size={16} className="shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div className="px-4 py-2.5 bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/30 rounded-lg flex items-center gap-2 font-medium text-[13px]">
          <AlertCircle size={16} className="shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Header Banner */}
      <div
        style={{
          background: 'var(--crm-config-banner-background, linear-gradient(135deg, #1e293b 0%, #0f172a 100%))',
          color: 'var(--crm-config-banner-text, #ffffff)',
          borderColor: 'var(--crm-config-banner-badge-border, transparent)',
          boxShadow: 'var(--crm-config-banner-shadow, 0 4px 12px rgba(0,0,0,0.1))'
        }}
        className="border px-4 py-3.5 sm:px-5 sm:py-4 rounded-xl flex flex-wrap justify-between items-center gap-3 sm:gap-4"
      >
        <div className="flex-1 min-w-[240px]">
          <div className="flex items-center gap-2.5 mb-0.5 flex-wrap">
            <CheckSquare size={22} className="shrink-0" />
            <h1 className="text-lg sm:text-xl font-bold m-0 leading-tight">Smart Checklist Management</h1>
            <span
              style={{
                background: 'var(--crm-config-banner-badge-bg, rgba(59, 130, 246, 0.2))',
                color: 'var(--crm-config-banner-badge-text, #93c5fd)',
                borderColor: 'var(--crm-config-banner-badge-border, rgba(59, 130, 246, 0.4))'
              }}
              className="text-[11px] font-semibold px-2 py-0.5 rounded-md border inline-flex items-center gap-1 whitespace-nowrap max-w-full overflow-hidden text-ellipsis"
            >
              <Building size={13} className="shrink-0" />
              <span>Workspace: {userCompany || 'Default'}</span>
            </span>
          </div>
          <p style={{ color: 'var(--crm-config-banner-muted, rgba(255,255,255,0.85))' }} className="mt-0.5 mb-0 text-[13px] leading-snug">
            Daily, Weekly, 15-Day, Monthly, Quarterly, 6-Month, &amp; 1-Year Recurring Operations Engine
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {isManager && (
            <button
              type="button"
              onClick={handleOpenNewTemplate}
              style={{
                background: 'var(--crm-theme-accent, #3b82f6)',
                color: 'var(--crm-theme-on-accent, #fff)'
              }}
              className="px-4 py-2 rounded-lg inline-flex items-center gap-1.5 font-semibold text-[13px] whitespace-nowrap shrink-0 cursor-pointer hover:opacity-95 transition"
            >
              <Plus size={16} /> <span>Create Template</span>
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
              background: 'var(--crm-theme-raised, rgba(255,255,255,0.15))',
              color: 'var(--crm-config-banner-text, #fff)',
              borderColor: 'var(--crm-theme-border, rgba(255,255,255,0.2))'
            }}
            className="border px-3.5 py-2 rounded-lg cursor-pointer inline-flex items-center gap-1.5 text-[13px] font-semibold whitespace-nowrap shrink-0 hover:opacity-90 transition"
          >
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} /> <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Frequency Pill Bar (for My Checklists, Templates, Compliance) */}
      {activeTab !== 'dashboard' && (
        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary, #64748b)', marginRight: '0.4rem' }}>
            Schedule Frequencies:
          </span>

          {/* ALL CHECKLISTS PILL TAB */}
          <button
            onClick={() => setSelectedFrequency('ALL')}
            style={{
              background: selectedFrequency === 'ALL' ? '#6366f1' : 'var(--bg-secondary, #f8fafc)',
              color: selectedFrequency === 'ALL' ? '#ffffff' : 'var(--text-primary, #1e293b)',
              border: selectedFrequency === 'ALL' ? '1px solid #6366f1' : '1px solid var(--border-color, #e2e8f0)',
              padding: '0.32rem 0.8rem',
              borderRadius: '20px',
              fontSize: '0.8rem',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '0.35rem',
              transition: 'all 0.15s ease',
              boxShadow: selectedFrequency === 'ALL' ? '0 2px 5px rgba(99,102,241,0.3)' : 'none'
            }}
          >
            <span>📋</span>
            <span>All Checklists</span>
          </button>

          {FREQUENCIES_CONFIG.map(freq => {
            const isSelected = selectedFrequency === freq.id;
            return (
              <button
                key={freq.id}
                onClick={() => setSelectedFrequency(freq.id)}
                style={{
                  background: isSelected ? freq.badgeColor : 'var(--bg-secondary, #f8fafc)',
                  color: isSelected ? '#ffffff' : 'var(--text-primary, #1e293b)',
                  border: isSelected ? `1px solid ${freq.badgeColor}` : '1px solid var(--border-color, #e2e8f0)',
                  padding: '0.32rem 0.75rem',
                  borderRadius: '20px',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                  transition: 'all 0.15s ease',
                  boxShadow: isSelected ? `0 2px 5px ${freq.badgeColor}35` : 'none'
                }}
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
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          {/* Top Filter & Scope Header */}
          <div style={{
            background: 'var(--card-bg, #ffffff)',
            border: '1px solid var(--border-color, #e2e8f0)',
            borderRadius: '12px',
            padding: '1.25rem',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '1rem',
            boxShadow: '0 1px 3px rgba(0,0,0,0.05)'
          }}>
            <div>
              <h2 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 800, color: 'var(--text-primary, #0f172a)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <TrendingUp size={22} color="#3b82f6" /> Checklist Performance & Compliance Analytics
              </h2>
              <p style={{ margin: '0.25rem 0 0', fontSize: '0.85rem', color: 'var(--text-secondary, #64748b)' }}>
                {dashboardScope === 'MY_PERFORMANCE'
                  ? `Personal compliance score, on-time punctuality & completion rate for ${userName}`
                  : `Company-wide accountability overview, team rankings & department compliance`}
              </p>
            </div>

            {/* Controls: Scope Switcher & Timeframe Selector */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
              {/* Scope Switcher (for Admin/Manager) */}
              {isManager && (
                <div style={{ display: 'flex', background: 'var(--bg-secondary, #f1f5f9)', padding: '0.2rem', borderRadius: '8px', border: '1px solid var(--border-color, #cbd5e1)' }}>
                  <button
                    type="button"
                    onClick={() => setDashboardScope('COMPANY_WIDE')}
                    style={{
                      background: dashboardScope === 'COMPANY_WIDE' ? '#3b82f6' : 'transparent',
                      color: dashboardScope === 'COMPANY_WIDE' ? '#ffffff' : 'var(--text-secondary, #64748b)',
                      border: 'none',
                      borderRadius: '6px',
                      padding: '0.35rem 0.75rem',
                      fontSize: '0.8rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.3rem'
                    }}
                  >
                    <Building size={14} /> Company
                  </button>
                  {isReportingManager && (
                    <button
                      type="button"
                      onClick={() => setDashboardScope('MY_TEAM')}
                      style={{
                        background: dashboardScope === 'MY_TEAM' ? '#3b82f6' : 'transparent',
                        color: dashboardScope === 'MY_TEAM' ? '#ffffff' : 'var(--text-secondary, #64748b)',
                        border: 'none',
                        borderRadius: '6px',
                        padding: '0.35rem 0.75rem',
                        fontSize: '0.8rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.3rem'
                      }}
                    >
                      <User size={14} /> My Team
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setDashboardScope('MY_PERFORMANCE')}
                    style={{
                      background: dashboardScope === 'MY_PERFORMANCE' ? '#3b82f6' : 'transparent',
                      color: dashboardScope === 'MY_PERFORMANCE' ? '#ffffff' : 'var(--text-secondary, #64748b)',
                      border: 'none',
                      borderRadius: '6px',
                      padding: '0.35rem 0.75rem',
                      fontSize: '0.8rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.3rem'
                    }}
                  >
                    <Award size={14} /> My Score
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
                  style={{
                    padding: '0.4rem 0.75rem',
                    borderRadius: '8px',
                    border: '1px solid var(--border-color, #cbd5e1)',
                    background: 'var(--bg-secondary, #f8fafc)',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    color: 'var(--text-primary, #1e293b)'
                  }}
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
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '1rem' }}>
              {/* Card 1: My Compliance Score */}
              <div style={{
                background: 'linear-gradient(135deg, #eff6ff 0%, #dbeafe 100%)',
                border: '1px solid #bfdbfe',
                borderRadius: '12px',
                padding: '1.2rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.5rem',
                boxShadow: '0 2px 5px rgba(59,130,246,0.08)'
              }}>
                <div style={{ fontSize: '0.8rem', fontWeight: 800, color: '#1e40af', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span>🏆 MY COMPLIANCE SCORE</span>
                  <span style={{ fontSize: '0.75rem', background: '#3b82f6', color: '#fff', padding: '0.15rem 0.5rem', borderRadius: '12px' }}>
                    {analyticsData.myScore >= 90 ? '🌟 Star' : analyticsData.myScore >= 75 ? '👍 Good' : '🚨 Low'}
                  </span>
                </div>
                <div style={{ fontSize: '2.2rem', fontWeight: 900, color: '#1d4ed8' }}>
                  {analyticsData.myScore}%
                </div>
                <div style={{ width: '100%', height: '7px', background: '#bfdbfe', borderRadius: '4px', overflow: 'hidden' }}>
                  <div style={{
                    width: `${analyticsData.myScore}%`,
                    height: '100%',
                    background: analyticsData.myScore >= 90 ? '#16a34a' : analyticsData.myScore >= 75 ? '#f59e0b' : '#dc2626',
                    transition: 'width 0.4s ease'
                  }} />
                </div>
                <div style={{ fontSize: '0.75rem', color: '#1e40af', marginTop: '0.2rem' }}>
                  {analyticsData.myCompleted} completed out of {analyticsData.myAssigned} assigned
                </div>
              </div>

              {/* Card 2: Total Assigned */}
              <div style={{
                background: 'var(--card-bg, #ffffff)',
                border: '1px solid var(--border-color, #e2e8f0)',
                borderRadius: '12px',
                padding: '1.2rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.4rem',
                boxShadow: '0 2px 4px rgba(0,0,0,0.03)'
              }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-secondary, #64748b)', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <Layers size={16} color="#3b82f6" /> MY ASSIGNED SLOTS
                </div>
                <div style={{ fontSize: '2rem', fontWeight: 800, color: 'var(--text-primary, #0f172a)' }}>
                  {analyticsData.myAssigned}
                </div>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary, #64748b)' }}>
                  Scheduled slots for you
                </div>
              </div>

              {/* Card 3: Completed On-Time */}
              <div style={{
                background: '#f0fdf4',
                border: '1px solid #bbf7d0',
                borderRadius: '12px',
                padding: '1.2rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.4rem',
                boxShadow: '0 2px 4px rgba(0,0,0,0.03)'
              }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#166534', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <CheckCircle2 size={16} color="#16a34a" /> COMPLETED ON-TIME
                </div>
                <div style={{ fontSize: '2rem', fontWeight: 800, color: '#15803d' }}>
                  {analyticsData.myCompletedOnTime}
                </div>
                <div style={{ fontSize: '0.75rem', color: '#166534' }}>
                  Submitted within buffer window
                </div>
              </div>

              {/* Card 4: Completed Late */}
              <div style={{
                background: analyticsData.myCompletedLate > 0 ? '#fffbeb' : 'var(--bg-secondary, #f8fafc)',
                border: analyticsData.myCompletedLate > 0 ? '1.5px solid #fde68a' : '1px solid var(--border-color, #e2e8f0)',
                borderRadius: '12px',
                padding: '1.2rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.4rem',
                boxShadow: '0 2px 4px rgba(0,0,0,0.03)'
              }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, color: analyticsData.myCompletedLate > 0 ? '#92400e' : 'var(--text-secondary, #64748b)', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <Clock size={16} color={analyticsData.myCompletedLate > 0 ? '#d97706' : '#94a3b8'} /> COMPLETED LATE
                </div>
                <div style={{ fontSize: '2rem', fontWeight: 800, color: analyticsData.myCompletedLate > 0 ? '#d97706' : 'var(--text-primary, #0f172a)' }}>
                  {analyticsData.myCompletedLate}
                </div>
                <div style={{ fontSize: '0.75rem', color: analyticsData.myCompletedLate > 0 ? '#78350f' : 'var(--text-secondary, #64748b)' }}>
                  Submitted past buffer window
                </div>
              </div>

              {/* Card 5: Missed / Expired Slots */}
              <div style={{
                background: analyticsData.myMissedToday > 0 ? '#fef2f2' : 'var(--bg-secondary, #f8fafc)',
                border: analyticsData.myMissedToday > 0 ? '1.5px solid #fca5a5' : '1px solid var(--border-color, #e2e8f0)',
                borderRadius: '12px',
                padding: '1.2rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.4rem',
                boxShadow: '0 2px 4px rgba(0,0,0,0.03)'
              }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, color: analyticsData.myMissedToday > 0 ? '#991b1b' : 'var(--text-secondary, #64748b)', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <AlertTriangle size={16} color={analyticsData.myMissedToday > 0 ? '#dc2626' : '#94a3b8'} /> MISSED / EXPIRED
                </div>
                <div style={{ fontSize: '2rem', fontWeight: 800, color: analyticsData.myMissedToday > 0 ? '#dc2626' : 'var(--text-primary, #0f172a)' }}>
                  {analyticsData.myMissedToday}
                </div>
                <div style={{ fontSize: '0.75rem', color: analyticsData.myMissedToday > 0 ? '#b91c1c' : 'var(--text-secondary, #64748b)' }}>
                  Slots expired without submission
                </div>
              </div>
            </div>
          ) : (
            /* 2. COMPANY / TEAM METRIC CARDS (ADMIN & MANAGER VIEW) */
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '1rem' }}>
              {/* Card 1: Company Compliance Score */}
              <div style={{
                background: 'linear-gradient(135deg, #eff6ff 0%, #dbeafe 100%)',
                border: '1px solid #bfdbfe',
                borderRadius: '12px',
                padding: '1.2rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.5rem',
                boxShadow: '0 2px 5px rgba(59,130,246,0.08)'
              }}>
                <div style={{ fontSize: '0.8rem', fontWeight: 800, color: '#1e40af', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.4rem', flexWrap: 'wrap' }}>
                  <span>🏢 OVERALL COMPLIANCE</span>
                  <span style={{
                    fontSize: '0.75rem',
                    background: analyticsData.companyScore >= 90 ? '#16a34a' : analyticsData.companyScore >= 75 ? '#d97706' : '#dc2626',
                    color: '#fff',
                    padding: '0.18rem 0.55rem',
                    borderRadius: '999px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.25rem',
                    whiteSpace: 'nowrap',
                    flexShrink: 0
                  }}>
                    {analyticsData.companyScore >= 90 ? '🌟 Healthy' : analyticsData.companyScore >= 75 ? '⚠️ Moderate' : '🚨 Critical'}
                  </span>
                </div>
                <div style={{ fontSize: '2.2rem', fontWeight: 900, color: '#1d4ed8' }}>
                  {analyticsData.companyScore}%
                </div>
                <div style={{ width: '100%', height: '7px', background: '#bfdbfe', borderRadius: '4px', overflow: 'hidden' }}>
                  <div style={{
                    width: `${analyticsData.companyScore}%`,
                    height: '100%',
                    background: analyticsData.companyScore >= 90 ? '#16a34a' : analyticsData.companyScore >= 75 ? '#f59e0b' : '#dc2626',
                    transition: 'width 0.4s ease'
                  }} />
                </div>
                <div style={{ fontSize: '0.75rem', color: '#1e40af', marginTop: '0.2rem' }}>
                  {analyticsData.companyCompleted} done / {analyticsData.totalCompanyAssigned} assigned
                </div>
              </div>

              {/* Card 2: Total Assigned */}
              <div style={{
                background: 'var(--card-bg, #ffffff)',
                border: '1px solid var(--border-color, #e2e8f0)',
                borderRadius: '12px',
                padding: '1.2rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.4rem',
                boxShadow: '0 2px 4px rgba(0,0,0,0.03)'
              }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-secondary, #64748b)', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <Layers size={16} color="#3b82f6" /> TOTAL ASSIGNED SLOTS
                </div>
                <div style={{ fontSize: '2rem', fontWeight: 800, color: 'var(--text-primary, #0f172a)' }}>
                  {analyticsData.totalCompanyAssigned}
                </div>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary, #64748b)' }}>
                  Across all active staff
                </div>
              </div>

              {/* Card 3: Total On-Time Completed */}
              <div style={{
                background: '#f0fdf4',
                border: '1px solid #bbf7d0',
                borderRadius: '12px',
                padding: '1.2rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.4rem',
                boxShadow: '0 2px 4px rgba(0,0,0,0.03)'
              }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#166534', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <CheckCircle2 size={16} color="#16a34a" /> ON-TIME SUBMISSIONS
                </div>
                <div style={{ fontSize: '2rem', fontWeight: 800, color: '#15803d' }}>
                  {analyticsData.totalCompanyOnTime ?? 0}
                </div>
                <div style={{ fontSize: '0.75rem', color: '#166534' }}>
                  Completed inside buffer window
                </div>
              </div>

              {/* Card 4: Total Late Completed */}
              <div style={{
                background: (analyticsData.totalCompanyLate || 0) > 0 ? '#fffbeb' : 'var(--bg-secondary, #f8fafc)',
                border: (analyticsData.totalCompanyLate || 0) > 0 ? '1.5px solid #fde68a' : '1px solid var(--border-color, #e2e8f0)',
                borderRadius: '12px',
                padding: '1.2rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.4rem',
                boxShadow: '0 2px 4px rgba(0,0,0,0.03)'
              }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, color: (analyticsData.totalCompanyLate || 0) > 0 ? '#92400e' : 'var(--text-secondary, #64748b)', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <Clock size={16} color={(analyticsData.totalCompanyLate || 0) > 0 ? '#d97706' : '#94a3b8'} /> LATE / DELAYED
                </div>
                <div style={{ fontSize: '2rem', fontWeight: 800, color: (analyticsData.totalCompanyLate || 0) > 0 ? '#d97706' : 'var(--text-primary, #0f172a)' }}>
                  {analyticsData.totalCompanyLate ?? 0}
                </div>
                <div style={{ fontSize: '0.75rem', color: analyticsData.totalCompanyLate > 0 ? '#78350f' : 'var(--text-secondary, #64748b)' }}>
                  Submitted after buffer window
                </div>
              </div>

              {/* Card 5: Total Missed */}
              <div style={{
                background: analyticsData.companyMissed > 0 ? '#fef2f2' : 'var(--bg-secondary, #f8fafc)',
                border: analyticsData.companyMissed > 0 ? '1.5px solid #fca5a5' : '1px solid var(--border-color, #e2e8f0)',
                borderRadius: '12px',
                padding: '1.2rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.4rem',
                boxShadow: '0 2px 4px rgba(0,0,0,0.03)'
              }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, color: analyticsData.companyMissed > 0 ? '#991b1b' : 'var(--text-secondary, #64748b)', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <AlertTriangle size={16} color={analyticsData.companyMissed > 0 ? '#dc2626' : '#94a3b8'} /> TOTAL MISSED SLOTS
                </div>
                <div style={{ fontSize: '2rem', fontWeight: 800, color: analyticsData.companyMissed > 0 ? '#dc2626' : 'var(--text-primary, #0f172a)' }}>
                  {analyticsData.companyMissed}
                </div>
                <div style={{ fontSize: '0.75rem', color: analyticsData.companyMissed > 0 ? '#b91c1c' : 'var(--text-secondary, #64748b)' }}>
                  Expired without filling
                </div>
              </div>

              {/* Card 6: Active Participating Employees */}
              <div style={{
                background: 'var(--bg-secondary, #f8fafc)',
                border: '1px solid var(--border-color, #e2e8f0)',
                borderRadius: '12px',
                padding: '1.2rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.4rem',
                boxShadow: '0 2px 4px rgba(0,0,0,0.03)'
              }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-secondary, #64748b)', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <User size={16} color="#6366f1" /> ASSIGNED STAFF
                </div>
                <div style={{ fontSize: '2rem', fontWeight: 800, color: 'var(--text-primary, #0f172a)' }}>
                  {analyticsData.activeEmployeesCount}
                </div>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary, #64748b)' }}>
                  Employees with checklists
                </div>
              </div>
            </div>
          )}

          {/* MIDDLE SECTION: BREAKDOWN CARDS */}
          {dashboardScope === 'MY_PERFORMANCE' ? (
            /* Personal Breakdown Table & Recent Activity */
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '1.25rem' }}>
              {/* Left: My Checklists Breakdown */}
              <div style={{
                background: 'var(--card-bg, #ffffff)',
                border: '1px solid var(--border-color, #e2e8f0)',
                borderRadius: '12px',
                padding: '1.25rem',
                boxShadow: '0 2px 6px rgba(0,0,0,0.03)'
              }}>
                <h3 style={{ margin: '0 0 1rem', fontSize: '1rem', fontWeight: 800, color: 'var(--text-primary, #0f172a)', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <span>📋</span> My Checklists Performance Breakdown
                </h3>

                {analyticsData.myChecklistsBreakdown.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '2.5rem 1rem', color: 'var(--text-secondary, #64748b)', fontSize: '0.88rem' }}>
                    No submission history recorded in this timeframe.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                    {analyticsData.myChecklistsBreakdown.map((item, idx) => (
                      <div key={idx} style={{
                        background: 'var(--bg-secondary, #f8fafc)',
                        border: '1px solid var(--border-color, #e2e8f0)',
                        borderRadius: '8px',
                        padding: '0.75rem 1rem',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '0.5rem'
                      }}>
                        <div>
                          <div style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--text-primary, #0f172a)' }}>
                            {item.title}
                          </div>
                          <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary, #64748b)', marginTop: '0.15rem' }}>
                            {item.frequency} • {item.department} • Total: {item.total} runs
                          </div>
                        </div>

                        <div style={{ textAlign: 'right', display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.2rem' }}>
                          <span style={{
                            fontSize: '0.85rem',
                            fontWeight: 800,
                            color: '#16a34a'
                          }}>
                            {item.total} Completed
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Right: My Recent Activity Timeline */}
              <div style={{
                background: 'var(--card-bg, #ffffff)',
                border: '1px solid var(--border-color, #e2e8f0)',
                borderRadius: '12px',
                padding: '1.25rem',
                boxShadow: '0 2px 6px rgba(0,0,0,0.03)'
              }}>
                <h3 style={{ margin: '0 0 1rem', fontSize: '1rem', fontWeight: 800, color: 'var(--text-primary, #0f172a)', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <span>🕒</span> My Recent Execution History
                </h3>

                {analyticsData.myRecentLogs.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '2.5rem 1rem', color: 'var(--text-secondary, #64748b)', fontSize: '0.88rem' }}>
                    No recent submissions found.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                    {analyticsData.myRecentLogs.map((log, idx) => (
                      <div key={idx} style={{
                        borderLeft: '3px solid #10b981',
                        background: 'var(--bg-secondary, #f8fafc)',
                        padding: '0.6rem 0.85rem',
                        borderRadius: '0 8px 8px 0',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '0.5rem'
                      }}>
                        <div>
                          <div style={{ fontWeight: 700, fontSize: '0.85rem', color: 'var(--text-primary, #0f172a)' }}>
                            {log.template_title || 'Checklist Execution'}
                          </div>
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary, #64748b)', marginTop: '0.1rem' }}>
                            {log.submitted_at ? new Date(log.submitted_at).toLocaleString('en-IN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'Recently'}
                          </div>
                        </div>

                        <span style={{
                          fontSize: '0.75rem',
                          fontWeight: 700,
                          padding: '0.2rem 0.55rem',
                          borderRadius: '12px',
                          background: '#dcfce7',
                          color: '#166534'
                        }}>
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
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '1.25rem', alignItems: 'stretch' }}>
                {/* Department Compliance Distribution */}
                <div style={{
                  background: 'var(--card-bg, #ffffff)',
                  border: '1px solid var(--border-color, #e2e8f0)',
                  borderRadius: '12px',
                  padding: '1.25rem',
                  boxShadow: '0 2px 6px rgba(0,0,0,0.03)',
                  display: 'flex',
                  flexDirection: 'column'
                }}>
                  <h3 style={{ margin: '0 0 1rem', fontSize: '1rem', fontWeight: 800, color: 'var(--text-primary, #0f172a)', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                    <Building size={18} color="#3b82f6" /> Department-wise Executions
                  </h3>

                  {analyticsData.departmentStats.length === 0 ? (
                    <div style={{ textAlign: 'center', padding: '2.5rem 1rem', color: 'var(--text-secondary, #64748b)', fontSize: '0.88rem', flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      No department data available in this timeframe.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', flex: 1, maxHeight: '340px', overflowY: 'auto' }}>
                      {analyticsData.departmentStats.map((dept, idx) => (
                        <div key={idx} style={{
                          background: 'var(--bg-secondary, #f8fafc)',
                          border: '1px solid var(--border-color, #e2e8f0)',
                          borderRadius: '8px',
                          padding: '0.75rem 1rem',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '0.35rem'
                        }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--text-primary, #0f172a)' }}>
                              🏢 {dept.name}
                            </span>
                            <span style={{
                              fontWeight: 800,
                              fontSize: '0.85rem',
                              color: dept.complianceRate >= 90 ? '#16a34a' : dept.complianceRate >= 70 ? '#d97706' : '#dc2626'
                            }}>
                              {dept.totalCompleted} / {dept.totalAssigned} ({dept.complianceRate}%)
                            </span>
                          </div>

                          <div style={{ width: '100%', height: '6px', background: '#e2e8f0', borderRadius: '3px', overflow: 'hidden' }}>
                            <div style={{
                              width: `${dept.complianceRate}%`,
                              height: '100%',
                              background: dept.complianceRate >= 90 ? '#16a34a' : dept.complianceRate >= 70 ? '#f59e0b' : '#dc2626',
                              transition: 'width 0.3s ease'
                            }} />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Top Active Checklists */}
                <div style={{
                  background: 'var(--card-bg, #ffffff)',
                  border: '1px solid var(--border-color, #e2e8f0)',
                  borderRadius: '12px',
                  padding: '1.25rem',
                  boxShadow: '0 2px 6px rgba(0,0,0,0.03)',
                  display: 'flex',
                  flexDirection: 'column'
                }}>
                  <h3 style={{ margin: '0 0 1rem', fontSize: '1rem', fontWeight: 800, color: 'var(--text-primary, #0f172a)', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                    <Layers size={18} color="#3b82f6" /> Top Executed Checklist Templates
                  </h3>

                  {analyticsData.topChecklists.length === 0 ? (
                    <div style={{ textAlign: 'center', padding: '2.5rem 1rem', color: 'var(--text-secondary, #64748b)', fontSize: '0.88rem', flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      No checklists recorded in this timeframe.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', flex: 1, maxHeight: '340px', overflowY: 'auto' }}>
                      {analyticsData.topChecklists.map((item, idx) => (
                        <div key={idx} style={{
                          background: 'var(--bg-secondary, #f8fafc)',
                          border: '1px solid var(--border-color, #e2e8f0)',
                          borderRadius: '8px',
                          padding: '0.75rem 1rem',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: '0.5rem'
                        }}>
                          <div>
                            <div style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--text-primary, #0f172a)' }}>
                              {item.title}
                            </div>
                            <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary, #64748b)', marginTop: '0.1rem' }}>
                              Frequency: {item.frequency}
                            </div>
                          </div>

                          <div style={{ textAlign: 'right' }}>
                            <span style={{
                              fontSize: '0.78rem',
                              fontWeight: 800,
                              background: '#dcfce7',
                              color: '#166534',
                              padding: '0.25rem 0.6rem',
                              borderRadius: '12px'
                            }}>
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
              <div style={{
                background: 'var(--card-bg, #ffffff)',
                border: '1px solid var(--border-color, #e2e8f0)',
                borderRadius: '12px',
                padding: '1.25rem',
                boxShadow: '0 2px 6px rgba(0,0,0,0.03)'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
                  <div>
                    <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: 'var(--text-primary, #0f172a)', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <Award size={20} color="#f59e0b" /> Employee Compliance Leaderboard & Accountability Ranking
                    </h3>
                    <p style={{ margin: '0.2rem 0 0', fontSize: '0.8rem', color: 'var(--text-secondary, #64748b)' }}>
                      Rankings based on overall checklist completion rate & on-time punctuality in the selected timeframe
                    </p>
                  </div>

                  {/* Search and score filter */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                      <Search size={14} style={{ position: 'absolute', left: '0.6rem', color: '#94a3b8' }} />
                      <input
                        type="text"
                        placeholder="Search employee..."
                        value={dashboardSearchEmployee}
                        onChange={(e) => setDashboardSearchEmployee(e.target.value)}
                        style={{
                          padding: '0.4rem 0.65rem 0.4rem 1.8rem',
                          borderRadius: '8px',
                          border: '1px solid var(--border-color, #cbd5e1)',
                          background: 'var(--bg-secondary, #f8fafc)',
                          fontSize: '0.82rem',
                          color: 'var(--text-primary, #1e293b)'
                        }}
                      />
                    </div>

                    <div style={{ display: 'flex', background: 'var(--bg-secondary, #f1f5f9)', padding: '0.15rem', borderRadius: '6px' }}>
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
                          style={{
                            background: dashboardLeaderboardScoreFilter === f.id ? '#ffffff' : 'transparent',
                            color: dashboardLeaderboardScoreFilter === f.id ? '#0f172a' : 'var(--text-secondary, #64748b)',
                            border: 'none',
                            borderRadius: '4px',
                            padding: '0.25rem 0.5rem',
                            fontSize: '0.75rem',
                            fontWeight: 700,
                            cursor: 'pointer'
                          }}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {analyticsData.leaderboard.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '3rem 1rem', color: 'var(--text-secondary, #64748b)', fontSize: '0.88rem' }}>
                    No employee submission records found matching your filters.
                  </div>
                ) : (
                  <div style={{ overflowX: 'auto' }}>
                    <MobileTableView id="Checklist/ChecklistModule-1"><table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                      <thead>
                        <tr style={{ background: 'var(--bg-secondary, #f8fafc)', borderBottom: '2px solid var(--border-color, #e2e8f0)' }}>
                          <th style={{ padding: '0.75rem 1rem', fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-secondary, #64748b)' }}>RANK</th>
                          <th style={{ padding: '0.75rem 1rem', fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-secondary, #64748b)' }}>EMPLOYEE</th>
                          <th style={{ padding: '0.75rem 1rem', fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-secondary, #64748b)' }}>DEPARTMENT</th>
                          <th style={{ padding: '0.75rem 1rem', fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-secondary, #64748b)', textAlign: 'center', minWidth: '100px', whiteSpace: 'nowrap' }}>ASSIGNED</th>
                          <th style={{ padding: '0.75rem 1rem', fontSize: '0.78rem', fontWeight: 800, color: '#166534', textAlign: 'center', minWidth: '95px', whiteSpace: 'nowrap' }}>🟢 ON-TIME</th>
                          <th style={{ padding: '0.75rem 1rem', fontSize: '0.78rem', fontWeight: 800, color: '#92400e', textAlign: 'center', minWidth: '95px', whiteSpace: 'nowrap' }}>⚠️ DELAYED</th>
                          <th style={{ padding: '0.75rem 1rem', fontSize: '0.78rem', fontWeight: 800, color: '#991b1b', textAlign: 'center', minWidth: '95px', whiteSpace: 'nowrap' }}>❌ MISSED</th>
                          <th style={{ padding: '0.75rem 1rem', fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-secondary, #64748b)', minWidth: '160px' }}>COMPLIANCE SCORE</th>
                          <th style={{ padding: '0.75rem 1rem', fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-secondary, #64748b)', textAlign: 'center' }}>STATUS</th>
                        </tr>
                      </thead>
                      <tbody>
                        {analyticsData.leaderboard.map((emp, idx) => {
                          const rankIcon = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`;
                          return (
                            <tr key={emp.email} style={{
                              borderBottom: '1px solid var(--border-color, #f1f5f9)',
                              transition: 'background 0.15s ease'
                            }}>
                              <td style={{ padding: '0.75rem 1rem', fontWeight: 800, fontSize: '0.9rem' }}>
                                {rankIcon}
                              </td>
                              <td style={{ padding: '0.75rem 1rem' }}>
                                <div style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--text-primary, #0f172a)' }}>
                                  {emp.name}
                                </div>
                                <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary, #64748b)' }}>
                                  {emp.email}
                                </div>
                              </td>
                              <td style={{ padding: '0.75rem 1rem', fontSize: '0.82rem', color: 'var(--text-primary, #334155)' }}>
                                {emp.department}
                              </td>
                              <td style={{ padding: '0.75rem 1rem', textAlign: 'center', fontWeight: 700, fontSize: '0.88rem', color: 'var(--text-primary, #0f172a)' }}>
                                {emp.assigned}
                              </td>
                              <td style={{ padding: '0.75rem 1rem', textAlign: 'center', fontWeight: 700, fontSize: '0.88rem', color: '#16a34a' }}>
                                {emp.completedOnTime}
                              </td>
                              <td style={{ padding: '0.75rem 1rem', textAlign: 'center', fontWeight: 700, fontSize: '0.88rem', color: emp.completedLate > 0 ? '#d97706' : 'var(--text-secondary, #94a3b8)' }}>
                                {emp.completedLate}
                              </td>
                              <td style={{ padding: '0.75rem 1rem', textAlign: 'center', fontWeight: 700, fontSize: '0.88rem', color: emp.missed > 0 ? '#dc2626' : 'var(--text-secondary, #94a3b8)' }}>
                                {emp.missed}
                              </td>
                              <td style={{ padding: '0.75rem 1rem', minWidth: '150px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                  <div style={{ flex: 1, height: '6px', background: '#e2e8f0', borderRadius: '3px', overflow: 'hidden' }}>
                                    <div style={{
                                      width: `${emp.complianceRate}%`,
                                      height: '100%',
                                      background: emp.complianceRate >= 90 ? '#16a34a' : emp.complianceRate >= 75 ? '#f59e0b' : '#dc2626'
                                    }} />
                                  </div>
                                  <span style={{
                                    fontWeight: 800,
                                    fontSize: '0.85rem',
                                    color: emp.complianceRate >= 90 ? '#16a34a' : emp.complianceRate >= 75 ? '#d97706' : '#dc2626',
                                    minWidth: '38px',
                                    textAlign: 'right'
                                  }}>
                                    {emp.complianceRate}%
                                  </span>
                                </div>
                              </td>
                              <td style={{ padding: '0.75rem 1rem', textAlign: 'center' }}>
                                <span style={{
                                  fontSize: '0.72rem',
                                  fontWeight: 800,
                                  padding: '0.2rem 0.55rem',
                                  borderRadius: '12px',
                                  background: emp.rating === 'STAR' ? '#dcfce7' : emp.rating === 'RELIABLE' ? '#fef3c7' : '#fee2e2',
                                  color: emp.rating === 'STAR' ? '#166534' : emp.rating === 'RELIABLE' ? '#92400e' : '#991b1b'
                                }}>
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
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
          {/* ========================================================================= */}
          {/* 1. TOP SECTION: CHECKLIST DASHBOARD & DATE NAVIGATOR                      */}
          {/* ========================================================================= */}
          <div style={{
            background: 'var(--card-bg, #ffffff)',
            border: '1px solid var(--border-color, #e2e8f0)',
            borderRadius: '12px',
            padding: '0.75rem 1rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.55rem',
            boxShadow: '0 2px 10px rgba(0,0,0,0.03)'
          }}>
            {/* Row 1: Title + Quick Date Navigation Bar */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: 'var(--text-primary, #0f172a)', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                  <span>📊</span> Checklist Execution Dashboard
                </h2>
                <p style={{ margin: '0.2rem 0 0', fontSize: '0.8rem', color: 'var(--text-secondary, #64748b)' }}>
                  Live time-window schedule monitoring & daily compliance rate for {userName}
                </p>
              </div>

              {/* Date Navigator Controls */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => handleShiftDate(-1)}
                  style={{
                    background: 'var(--bg-secondary, #f1f5f9)',
                    border: '1px solid var(--border-color, #cbd5e1)',
                    color: 'var(--text-primary, #1e293b)',
                    borderRadius: '8px',
                    padding: '0.4rem 0.65rem',
                    fontSize: '0.8rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.25rem'
                  }}
                  title="Previous Day"
                >
                  <ChevronLeft size={14} /> Yesterday
                </button>

                <button
                  type="button"
                  onClick={handleSetToday}
                  style={{
                    background: isToday ? '#16a34a' : 'var(--bg-secondary, #f1f5f9)',
                    color: isToday ? '#ffffff' : 'var(--text-primary, #1e293b)',
                    border: isToday ? '1px solid #15803d' : '1px solid var(--border-color, #cbd5e1)',
                    borderRadius: '8px',
                    padding: '0.4rem 0.8rem',
                    fontSize: '0.8rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.3rem'
                  }}
                >
                  <Calendar size={13} /> Today
                </button>

                <button
                  type="button"
                  onClick={() => handleShiftDate(1)}
                  style={{
                    background: 'var(--bg-secondary, #f1f5f9)',
                    border: '1px solid var(--border-color, #cbd5e1)',
                    color: 'var(--text-primary, #1e293b)',
                    borderRadius: '8px',
                    padding: '0.4rem 0.65rem',
                    fontSize: '0.8rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.25rem'
                  }}
                  title="Next Day"
                >
                  Tomorrow <ChevronRight size={14} />
                </button>

                {/* Calendar Date Picker Input */}
                <div style={{ display: 'flex', alignItems: 'center', position: 'relative' }}>
                  <input
                    type="date"
                    value={dashboardDate}
                    onChange={(e) => setDashboardDate(e.target.value)}
                    style={{
                      padding: '0.35rem 0.6rem',
                      borderRadius: '8px',
                      border: '1px solid var(--border-color, #cbd5e1)',
                      fontSize: '0.82rem',
                      fontWeight: 700,
                      color: 'var(--text-primary, #0f172a)',
                      background: 'var(--bg-secondary, #f8fafc)',
                      cursor: 'pointer'
                    }}
                  />
                </div>
              </div>
            </div>

            {/* Row 2: Status Notice Banner (if past date, future date, Sunday or Holiday) */}
            {isPastDate && (
              <div style={{
                background: '#eff6ff',
                border: '1px solid #bfdbfe',
                borderRadius: '8px',
                padding: '0.55rem 0.85rem',
                fontSize: '0.82rem',
                color: '#1e40af',
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem'
              }}>
                <span>📜</span>
                <span>
                  <strong>Historical View ({new Date(`${dashboardDate}T12:00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })}):</strong> Showing past checklist records in <strong>View-Only Mode</strong>. Past expired slots are closed for submissions.
                </span>
              </div>
            )}

            {isFutureDate && (
              <div style={{
                background: '#f8fafc',
                border: '1px solid #cbd5e1',
                borderRadius: '8px',
                padding: '0.55rem 0.85rem',
                fontSize: '0.82rem',
                color: '#475569',
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem'
              }}>
                <Lock size={15} />
                <span>
                  <strong>Upcoming Schedule ({new Date(`${dashboardDate}T12:00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })}):</strong> Checklists will unlock and become fillable on this scheduled date.
                </span>
              </div>
            )}

            {/* Row 3: 7 High-Impact KPI Metric Cards (Interactive Clickable Filters) */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '0.75rem' }}>
              {/* Card 1: TOTAL SLOTS */}
              <div
                role="button"
                tabIndex={0}
                onClick={() => setDashboardStatusFilter('ALL')}
                title="Click to show all scheduled slots"
                style={{
                  background: dashboardStatusFilter === 'ALL' ? '#eff6ff' : 'var(--bg-secondary, #f8fafc)',
                  border: dashboardStatusFilter === 'ALL' ? '2px solid #6366f1' : '1px solid var(--border-color, #e2e8f0)',
                  borderRadius: '10px',
                  padding: '0.85rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.25rem',
                  cursor: 'pointer',
                  userSelect: 'none',
                  transition: 'all 0.15s ease',
                  boxShadow: dashboardStatusFilter === 'ALL' ? '0 0 0 3px rgba(99,102,241,0.22), 0 4px 12px rgba(99,102,241,0.12)' : 'none',
                  position: 'relative'
                }}
              >
                <div style={{ fontSize: '0.75rem', fontWeight: 700, color: dashboardStatusFilter === 'ALL' ? '#4f46e5' : 'var(--text-secondary, #64748b)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.3rem' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}><span>📋</span> TOTAL SLOTS</span>
                  {dashboardStatusFilter === 'ALL' && (
                    <span style={{ fontSize: '0.62rem', background: '#6366f1', color: '#fff', padding: '0.1rem 0.35rem', borderRadius: '4px', fontWeight: 800 }}>ACTIVE</span>
                  )}
                </div>
                <div style={{ fontSize: '1.4rem', fontWeight: 800, color: dashboardStatusFilter === 'ALL' ? '#4338ca' : 'var(--text-primary, #0f172a)' }}>
                  {dashboardMetrics.total}
                </div>
                <div style={{ fontSize: '0.72rem', color: dashboardStatusFilter === 'ALL' ? '#4f46e5' : 'var(--text-secondary, #64748b)', fontWeight: dashboardStatusFilter === 'ALL' ? 600 : 400 }}>
                  Scheduled slots
                </div>
              </div>

              {/* Card 2: Open Now (Active On-Time) */}
              <div
                role="button"
                tabIndex={0}
                onClick={() => setDashboardStatusFilter(dashboardStatusFilter === 'OPEN_NOW' ? 'ALL' : 'OPEN_NOW')}
                title="Click to filter by open checklists in buffer window"
                style={{
                  background: dashboardStatusFilter === 'OPEN_NOW' ? '#dcfce7' : (dashboardMetrics.openOnTime > 0 ? '#f0fdf4' : 'var(--bg-secondary, #f8fafc)'),
                  border: dashboardStatusFilter === 'OPEN_NOW' ? '2.5px solid #16a34a' : (dashboardMetrics.openOnTime > 0 ? '1.5px solid #86efac' : '1px solid var(--border-color, #e2e8f0)'),
                  borderRadius: '10px',
                  padding: '0.85rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.25rem',
                  cursor: 'pointer',
                  userSelect: 'none',
                  transition: 'all 0.15s ease',
                  boxShadow: dashboardStatusFilter === 'OPEN_NOW' ? '0 0 0 3px rgba(34,197,94,0.28), 0 4px 14px rgba(34,197,94,0.18)' : 'none',
                  position: 'relative'
                }}
              >
                <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#166534', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.3rem' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}><span>🟢</span> OPEN NOW</span>
                  {dashboardStatusFilter === 'OPEN_NOW' && (
                    <span style={{ fontSize: '0.62rem', background: '#16a34a', color: '#fff', padding: '0.1rem 0.35rem', borderRadius: '4px', fontWeight: 800 }}>ACTIVE</span>
                  )}
                </div>
                <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#16a34a' }}>
                  {dashboardMetrics.openOnTime}
                </div>
                <div style={{ fontSize: '0.72rem', color: '#15803d', fontWeight: 600 }}>
                  In buffer window
                </div>
              </div>

              {/* Card 3: Late Allowed (Past Buffer, Delayed Submission Allowed) */}
              <div
                role="button"
                tabIndex={0}
                onClick={() => setDashboardStatusFilter(dashboardStatusFilter === 'LATE_ALLOWED' ? 'ALL' : 'LATE_ALLOWED')}
                title="Click to filter by late allowed checklists"
                style={{
                  background: dashboardStatusFilter === 'LATE_ALLOWED' ? '#fef3c7' : (dashboardMetrics.activeDelayed > 0 ? '#fffbeb' : 'var(--bg-secondary, #f8fafc)'),
                  border: dashboardStatusFilter === 'LATE_ALLOWED' ? '2.5px solid #d97706' : (dashboardMetrics.activeDelayed > 0 ? '1.5px solid #fde68a' : '1px solid var(--border-color, #e2e8f0)'),
                  borderRadius: '10px',
                  padding: '0.85rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.25rem',
                  cursor: 'pointer',
                  userSelect: 'none',
                  transition: 'all 0.15s ease',
                  boxShadow: dashboardStatusFilter === 'LATE_ALLOWED' ? '0 0 0 3px rgba(217,119,6,0.28), 0 4px 14px rgba(217,119,6,0.18)' : 'none',
                  position: 'relative'
                }}
              >
                <div style={{ fontSize: '0.75rem', fontWeight: 700, color: dashboardMetrics.activeDelayed > 0 ? '#92400e' : 'var(--text-secondary, #64748b)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.3rem' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                    <Clock size={13} color={dashboardMetrics.activeDelayed > 0 ? '#d97706' : '#94a3b8'} /> LATE ALLOWED
                  </span>
                  {dashboardStatusFilter === 'LATE_ALLOWED' && (
                    <span style={{ fontSize: '0.62rem', background: '#d97706', color: '#fff', padding: '0.1rem 0.35rem', borderRadius: '4px', fontWeight: 800 }}>ACTIVE</span>
                  )}
                </div>
                <div style={{ fontSize: '1.4rem', fontWeight: 800, color: dashboardMetrics.activeDelayed > 0 ? '#d97706' : 'var(--text-primary, #0f172a)' }}>
                  {dashboardMetrics.activeDelayed}
                </div>
                <div style={{ fontSize: '0.72rem', color: dashboardMetrics.activeDelayed > 0 ? '#78350f' : 'var(--text-secondary, #64748b)', fontWeight: 600 }}>
                  Fill with delay tag
                </div>
              </div>

              {/* Card 4: Completed */}
              <div
                role="button"
                tabIndex={0}
                onClick={() => setDashboardStatusFilter(dashboardStatusFilter === 'COMPLETED' ? 'ALL' : 'COMPLETED')}
                title="Click to filter by completed checklists"
                style={{
                  background: dashboardStatusFilter === 'COMPLETED' ? '#dcfce7' : '#f0fdf4',
                  border: dashboardStatusFilter === 'COMPLETED' ? '2.5px solid #15803d' : '1px solid #bbf7d0',
                  borderRadius: '10px',
                  padding: '0.85rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.25rem',
                  cursor: 'pointer',
                  userSelect: 'none',
                  transition: 'all 0.15s ease',
                  boxShadow: dashboardStatusFilter === 'COMPLETED' ? '0 0 0 3px rgba(22,128,61,0.25), 0 4px 14px rgba(22,128,61,0.18)' : 'none',
                  position: 'relative'
                }}
              >
                <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#15803d', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.3rem' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}><span>✓</span> COMPLETED</span>
                  {dashboardStatusFilter === 'COMPLETED' && (
                    <span style={{ fontSize: '0.62rem', background: '#15803d', color: '#fff', padding: '0.1rem 0.35rem', borderRadius: '4px', fontWeight: 800 }}>ACTIVE</span>
                  )}
                </div>
                <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#16a34a' }}>
                  {dashboardMetrics.completed}
                </div>
                <div style={{ fontSize: '0.72rem', color: '#166534' }}>
                  {dashboardMetrics.completedOnTime} on-time • {dashboardMetrics.completedLate} late
                </div>
              </div>

              {/* Card 5: Upcoming / Locked */}
              <div
                role="button"
                tabIndex={0}
                onClick={() => setDashboardStatusFilter(dashboardStatusFilter === 'UPCOMING' ? 'ALL' : 'UPCOMING')}
                title="Click to filter by upcoming locked checklists"
                style={{
                  background: dashboardStatusFilter === 'UPCOMING' ? '#e2e8f0' : 'var(--bg-secondary, #f8fafc)',
                  border: dashboardStatusFilter === 'UPCOMING' ? '2.5px solid #475569' : '1px solid var(--border-color, #e2e8f0)',
                  borderRadius: '10px',
                  padding: '0.85rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.25rem',
                  cursor: 'pointer',
                  userSelect: 'none',
                  transition: 'all 0.15s ease',
                  boxShadow: dashboardStatusFilter === 'UPCOMING' ? '0 0 0 3px rgba(71,85,105,0.25), 0 4px 12px rgba(71,85,105,0.15)' : 'none',
                  position: 'relative'
                }}
              >
                <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-secondary, #64748b)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.3rem' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}><Lock size={12} /> UPCOMING</span>
                  {dashboardStatusFilter === 'UPCOMING' && (
                    <span style={{ fontSize: '0.62rem', background: '#475569', color: '#fff', padding: '0.1rem 0.35rem', borderRadius: '4px', fontWeight: 800 }}>ACTIVE</span>
                  )}
                </div>
                <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--text-primary, #334155)' }}>
                  {dashboardMetrics.locked}
                </div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary, #64748b)' }}>
                  Opens at slot time
                </div>
              </div>

              {/* Card 6: Missed / Expired */}
              <div
                role="button"
                tabIndex={0}
                onClick={() => setDashboardStatusFilter(dashboardStatusFilter === 'EXPIRED' ? 'ALL' : 'EXPIRED')}
                title="Click to filter by missed/expired checklists"
                style={{
                  background: dashboardStatusFilter === 'EXPIRED' ? '#fee2e2' : (dashboardMetrics.expired > 0 ? '#fef2f2' : 'var(--bg-secondary, #f8fafc)'),
                  border: dashboardStatusFilter === 'EXPIRED' ? '2.5px solid #dc2626' : (dashboardMetrics.expired > 0 ? '1.5px solid #fca5a5' : '1px solid var(--border-color, #e2e8f0)'),
                  borderRadius: '10px',
                  padding: '0.85rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.25rem',
                  cursor: 'pointer',
                  userSelect: 'none',
                  transition: 'all 0.15s ease',
                  boxShadow: dashboardStatusFilter === 'EXPIRED' ? '0 0 0 3px rgba(220,38,38,0.25), 0 4px 14px rgba(220,38,38,0.18)' : 'none',
                  position: 'relative'
                }}
              >
                <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#991b1b', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.3rem' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}><span>❌</span> MISSED / EXPIRED</span>
                  {dashboardStatusFilter === 'EXPIRED' && (
                    <span style={{ fontSize: '0.62rem', background: '#dc2626', color: '#fff', padding: '0.1rem 0.35rem', borderRadius: '4px', fontWeight: 800 }}>ACTIVE</span>
                  )}
                </div>
                <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#dc2626' }}>
                  {dashboardMetrics.expired}
                </div>
                <div style={{ fontSize: '0.72rem', color: '#b91c1c' }}>
                  Window closed
                </div>
              </div>

              {/* Card 7: Compliance Rate */}
              <div
                role="button"
                tabIndex={0}
                onClick={() => setDashboardStatusFilter(dashboardStatusFilter === 'COMPLETED' ? 'ALL' : 'COMPLETED')}
                title="Click to view completed checklists"
                style={{
                  background: '#faf5ff',
                  border: '1px solid #e9d5ff',
                  borderRadius: '10px',
                  padding: '0.85rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.25rem',
                  cursor: 'pointer',
                  userSelect: 'none',
                  transition: 'all 0.15s ease'
                }}
              >
                <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#7e22ce', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                  <Award size={13} /> COMPLIANCE
                </div>
                <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#9333ea' }}>
                  {dashboardMetrics.complianceRate}%
                </div>
                <div style={{ width: '100%', height: '5px', background: '#e9d5ff', borderRadius: '3px', overflow: 'hidden', marginTop: '0.15rem' }}>
                  <div style={{ width: `${dashboardMetrics.complianceRate}%`, height: '100%', background: '#9333ea', transition: 'width 0.3s ease' }} />
                </div>
              </div>
            </div>
          </div>

          {loading && liveDashboardChecklists.length === 0 && (
            <div style={{ textAlign: 'center', padding: '3rem', color: 'var(--text-secondary, #64748b)' }}>
              <RefreshCw className="spin" size={32} style={{ margin: '0 auto 1rem' }} />
              <p>Loading scheduled checklists...</p>
            </div>
          )}

          {!loading && liveDashboardChecklists.length === 0 && (
            <div style={{
              background: 'var(--bg-secondary, #f8fafc)',
              border: '1px dashed var(--border-color, #cbd5e1)',
              borderRadius: '12px',
              padding: '3.5rem 2rem',
              textAlign: 'center',
              color: 'var(--text-secondary, #64748b)'
            }}>
              <CheckSquare size={48} style={{ opacity: 0.4, margin: '0 auto 1rem' }} />
              <h3 style={{ margin: '0 0 0.5rem', fontWeight: 600 }}>No Checklists Scheduled for this Date</h3>
              <p style={{ margin: 0, fontSize: '0.9rem' }}>
                No active {selectedFrequency === 'ALL' ? 'scheduled' : selectedFrequency.toLowerCase()} checklists found for {new Date(`${dashboardDate}T12:00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })}.
              </p>
              {isManager && (
                <button
                  onClick={handleOpenNewTemplate}
                  style={{
                    marginTop: '1.25rem',
                    background: '#3b82f6',
                    color: '#fff',
                    border: 'none',
                    padding: '0.5rem 1.25rem',
                    borderRadius: '8px',
                    cursor: 'pointer',
                    fontWeight: 600
                  }}
                >
                  Create First Checklist Template
                </button>
              )}
            </div>
          )}

          {liveDashboardChecklists.length > 0 && (
            <>
              {/* View Mode Toggle Header */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', margin: '0.25rem 0' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary, #64748b)' }}>
                    Showing <strong>{filteredDashboardChecklists.length}</strong> {dashboardStatusFilter !== 'ALL' ? (
                      <span style={{
                        background: dashboardStatusFilter === 'OPEN_NOW' ? '#dcfce7' : dashboardStatusFilter === 'LATE_ALLOWED' ? '#fef3c7' : dashboardStatusFilter === 'COMPLETED' ? '#dcfce7' : dashboardStatusFilter === 'EXPIRED' ? '#fee2e2' : '#e2e8f0',
                        color: dashboardStatusFilter === 'OPEN_NOW' ? '#15803d' : dashboardStatusFilter === 'LATE_ALLOWED' ? '#92400e' : dashboardStatusFilter === 'COMPLETED' ? '#166534' : dashboardStatusFilter === 'EXPIRED' ? '#991b1b' : '#334155',
                        padding: '0.15rem 0.5rem',
                        borderRadius: '6px',
                        fontSize: '0.78rem',
                        fontWeight: 700,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.25rem'
                      }}>
                        {getStatusFilterLabel(dashboardStatusFilter)}
                      </span>
                    ) : null} of <strong>{liveDashboardChecklists.length}</strong> scheduled checklists for <strong>{selectedFrequency === 'ALL' ? 'All Frequencies' : selectedFrequency}</strong>
                  </span>

                  {dashboardStatusFilter !== 'ALL' && (
                    <button
                      type="button"
                      onClick={() => setDashboardStatusFilter('ALL')}
                      style={{
                        background: '#f1f5f9',
                        border: '1px solid #cbd5e1',
                        borderRadius: '6px',
                        padding: '0.2rem 0.6rem',
                        fontSize: '0.75rem',
                        fontWeight: 700,
                        color: '#475569',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.25rem',
                        transition: 'all 0.15s ease'
                      }}
                      title="Clear filter and show all slots"
                    >
                      ✕ Clear Filter ({liveDashboardChecklists.length} Total)
                    </button>
                  )}

                  {loading && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.72rem', color: '#2563eb', padding: '0.15rem 0.5rem', borderRadius: '6px', background: 'rgba(37,99,235,0.08)', fontWeight: 600 }}>
                      <RefreshCw size={11} className="spin" /> Syncing...
                    </span>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', background: 'var(--bg-secondary, #f1f5f9)', padding: '0.2rem', borderRadius: '8px', border: '1px solid var(--border-color, #cbd5e1)' }}>
                  <button
                    type="button"
                    onClick={() => setMyChecklistsViewMode('tiles')}
                    style={{
                      background: myChecklistsViewMode === 'tiles' ? '#ffffff' : 'transparent',
                      color: myChecklistsViewMode === 'tiles' ? '#0f172a' : '#64748b',
                      border: 'none',
                      borderRadius: '6px',
                      padding: '0.35rem 0.75rem',
                      fontSize: '0.82rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      boxShadow: myChecklistsViewMode === 'tiles' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    <LayoutGrid size={15} /> Tiles
                  </button>
                  <button
                    type="button"
                    onClick={() => setMyChecklistsViewMode('table')}
                    style={{
                      background: myChecklistsViewMode === 'table' ? '#ffffff' : 'transparent',
                      color: myChecklistsViewMode === 'table' ? '#0f172a' : '#64748b',
                      border: 'none',
                      borderRadius: '6px',
                      padding: '0.35rem 0.75rem',
                      fontSize: '0.82rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      boxShadow: myChecklistsViewMode === 'table' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    <List size={15} /> Table
                  </button>
                </div>
              </div>

              {filteredDashboardChecklists.length === 0 ? (
                <div style={{
                  background: 'var(--bg-secondary, #f8fafc)',
                  border: '1px dashed var(--border-color, #cbd5e1)',
                  borderRadius: '12px',
                  padding: '3rem 2rem',
                  textAlign: 'center',
                  color: 'var(--text-secondary, #64748b)',
                  margin: '1.25rem 0'
                }}>
                  <Clock size={42} style={{ opacity: 0.35, margin: '0 auto 0.75rem', color: '#64748b' }} />
                  <h3 style={{ margin: '0 0 0.5rem', fontWeight: 700, color: 'var(--text-primary, #1e293b)' }}>
                    No Checklists Found for "{getStatusFilterLabel(dashboardStatusFilter)}"
                  </h3>
                  <p style={{ margin: '0 0 1.25rem', fontSize: '0.9rem', maxWidth: '500px', marginLeft: 'auto', marginRight: 'auto' }}>
                    There are <strong>{liveDashboardChecklists.length}</strong> total slots scheduled for {new Date(`${dashboardDate}T12:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}, but none currently match the selected <strong>{getStatusFilterLabel(dashboardStatusFilter)}</strong> status.
                  </p>
                  <button
                    type="button"
                    onClick={() => setDashboardStatusFilter('ALL')}
                    style={{
                      background: 'var(--primary-color, #2563eb)',
                      color: '#ffffff',
                      border: 'none',
                      padding: '0.55rem 1.4rem',
                      borderRadius: '8px',
                      cursor: 'pointer',
                      fontWeight: 700,
                      fontSize: '0.88rem',
                      boxShadow: '0 2px 6px rgba(37,99,235,0.25)'
                    }}
                  >
                    View All {liveDashboardChecklists.length} Scheduled Slots
                  </button>
                </div>
              ) : (
                <>
                  {/* 1. TILES VIEW */}
                  {myChecklistsViewMode === 'tiles' && (
                    <div className={tileStyles.customGrid} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(360px, 1fr))', gap: '1.25rem' }}>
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
                        className={tileStyles.customCard}
                        style={{
                          background: isLocked
                            ? '#f8fafc'
                            : isExpired
                            ? '#fff5f5'
                            : isActive
                            ? '#ffffff'
                            : isCompleted
                            ? '#f0fdf4'
                            : 'var(--card-bg, #ffffff)',
                          border: isLocked
                            ? '1px dashed #cbd5e1'
                            : isExpired
                            ? '1.5px solid #f87171'
                            : isActive
                            ? '2px solid #22c55e'
                            : isCompleted
                            ? '1px solid #86efac'
                            : '1px solid var(--border-color, #e2e8f0)',
                          borderRadius: '12px',
                          padding: '1.25rem',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '1rem',
                          boxShadow: isActive
                            ? '0 4px 16px rgba(34,197,94,0.18)'
                            : isExpired
                            ? '0 4px 12px rgba(239,68,68,0.12)'
                            : '0 2px 8px rgba(0,0,0,0.04)',
                          opacity: isLocked ? 0.82 : 1,
                          position: 'relative'
                        }}
                      >
                        {/* Top status bar */}
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.4rem' }}>
                          <div className={tileStyles.customWrap} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            <span style={{
                              background: `${freqMeta.badgeColor}15`,
                              color: freqMeta.badgeColor,
                              padding: '0.25rem 0.6rem',
                              borderRadius: '6px',
                              fontSize: '0.75rem',
                              fontWeight: 700,
                              display: 'flex',
                              alignItems: 'center',
                              gap: '0.25rem'
                            }}>
                              {freqMeta.icon} {tmpl.frequency}
                            </span>
                            {(tmpl.completion_mode === 'ANY_ONE' || item.completion_mode === 'ANY_ONE') && (
                              <span style={{
                                background: '#ccfbf1',
                                color: '#0f766e',
                                border: '1px solid #99f6e4',
                                padding: '0.2rem 0.5rem',
                                borderRadius: '6px',
                                fontSize: '0.7rem',
                                fontWeight: 800
                              }} title="Assigned logon me se koi bhi 1 complete karega to sabke liye complete ho jayegi">
                                🤝 Any 1 Completes
                              </span>
                            )}
                            <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary, #64748b)' }}>
                              {tmpl.department}
                            </span>
                          </div>

                          {/* Status Badges */}
                          <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                            {isCompleted ? (
                              <span style={{
                                background: isDelayedCompleted ? '#fef3c7' : '#dcfce7',
                                color: isDelayedCompleted ? '#92400e' : '#166534',
                                border: isDelayedCompleted ? '1px solid #fde68a' : '1px solid #bbf7d0',
                                padding: '0.25rem 0.6rem',
                                borderRadius: '12px',
                                fontSize: '0.75rem',
                                fontWeight: 700
                              }}>
                                {item.isCompletedByTeammate
                                  ? (isDelayedCompleted ? `⚠️ Done by ${item.completedByName}` : `✓ Completed by ${item.completedByName}`)
                                  : (isDelayedCompleted ? `⚠️ Done (${delayInfo.delayText || 'Delayed'})` : '✓ Completed (On Time)')}
                              </span>
                            ) : isLocked ? (
                              <span style={{
                                background: '#f1f5f9',
                                color: '#475569',
                                border: '1px solid #cbd5e1',
                                padding: '0.25rem 0.6rem',
                                borderRadius: '12px',
                                fontSize: '0.75rem',
                                fontWeight: 700,
                                display: 'flex',
                                alignItems: 'center',
                                gap: '0.25rem'
                              }}>
                                <Lock size={12} /> Opens at {delayInfo.formattedStart}
                              </span>
                            ) : isActive ? (
                              <span style={{
                                background: delayInfo.badgeStatus === 'DELAYED_OPEN' ? '#fef3c7' : '#dcfce7',
                                color: delayInfo.badgeStatus === 'DELAYED_OPEN' ? '#92400e' : '#166534',
                                border: delayInfo.badgeStatus === 'DELAYED_OPEN' ? '1px solid #fde68a' : '1px solid #86efac',
                                padding: '0.25rem 0.6rem',
                                borderRadius: '12px',
                                fontSize: '0.75rem',
                                fontWeight: 700,
                                display: 'flex',
                                alignItems: 'center',
                                gap: '0.25rem'
                              }}>
                                {delayInfo.badgeStatus === 'DELAYED_OPEN' ? `⚠️ Late Allowed (${delayInfo.delayMinutes}m overdue)` : `🟢 Open Now`}
                              </span>
                            ) : isExpired ? (
                              <span style={{
                                background: '#fee2e2',
                                color: '#991b1b',
                                border: '1px solid #fca5a5',
                                padding: '0.25rem 0.6rem',
                                borderRadius: '12px',
                                fontSize: '0.75rem',
                                fontWeight: 700,
                                display: 'flex',
                                alignItems: 'center',
                                gap: '0.25rem'
                              }}>
                                ❌ Expired / Missed
                              </span>
                            ) : (
                              <span style={{
                                background: percent > 0 ? '#fef3c7' : '#f1f5f9',
                                color: percent > 0 ? '#92400e' : '#475569',
                                padding: '0.25rem 0.6rem',
                                borderRadius: '12px',
                                fontSize: '0.75rem',
                                fontWeight: 700
                              }}>
                                {percent > 0 ? 'In Progress' : 'Pending'}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Title & Period */}
                        <div>
                          <h3 style={{ margin: '0 0 0.25rem', fontSize: '1.05rem', fontWeight: 600 }}>{tmpl.title}</h3>
                          <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-secondary, #64748b)' }}>
                            {tmpl.description || 'Routine operational checklist items'}
                          </p>
                        </div>

                        {/* Meta info & Cutoff tracking */}
                        <div className={tileStyles.customWrap} style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          fontSize: '0.8rem',
                          color: isExpired ? '#991b1b' : isActive ? '#166534' : isLocked ? '#64748b' : 'var(--text-secondary, #64748b)',
                          background: isExpired ? '#fef2f2' : isActive ? '#f0fdf4' : isLocked ? '#f8fafc' : 'var(--bg-secondary, #f8fafc)',
                          border: isExpired ? '1px solid #fecaca' : isActive ? '1px solid #bbf7d0' : '1px solid var(--border-color, #e2e8f0)',
                          padding: '0.6rem 0.75rem',
                          borderRadius: '8px'
                        }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                            <Calendar size={14} />
                            <span>{humanPeriod}</span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontWeight: 600 }}>
                            <Clock size={14} />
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
                          <div className={tileStyles.customWrap} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                            <span>Progress</span>
                            <span>{item.stats.completedCount} of {item.stats.totalCount} items ({percent}%)</span>
                          </div>
                          <div style={{ width: '100%', height: '8px', background: 'var(--border-color, #e2e8f0)', borderRadius: '4px', overflow: 'hidden' }}>
                            <div style={{
                              width: `${percent}%`,
                              height: '100%',
                              background: isCompleted ? '#22c55e' : isExpired ? '#ef4444' : isActive ? '#16a34a' : '#94a3b8',
                              transition: 'width 0.3s ease'
                            }} />
                          </div>
                        </div>

                        {/* Action Button */}
                        <button
                          className={tileStyles.customActions}
                          onClick={() => {
                            if (isLocked) return;
                            handleOpenExecution(item);
                          }}
                          disabled={isLocked}
                          style={{
                            background: isCompleted
                              ? '#f0fdf4'
                              : isLocked
                              ? '#e2e8f0'
                              : isExpired
                              ? '#fee2e2'
                              : delayInfo.badgeStatus === 'DELAYED_OPEN'
                              ? '#d97706'
                              : '#16a34a',
                            color: isCompleted
                              ? '#166534'
                              : isLocked
                              ? '#64748b'
                              : isExpired
                              ? '#991b1b'
                              : '#ffffff',
                            border: isCompleted
                              ? '1px solid #bbf7d0'
                              : isExpired
                              ? '1px solid #fca5a5'
                              : 'none',
                            padding: '0.65rem 1rem',
                            borderRadius: '8px',
                            fontWeight: 700,
                            fontSize: '0.9rem',
                            cursor: isLocked ? 'not-allowed' : 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '0.5rem',
                            marginTop: 'auto',
                            boxShadow: isActive ? (delayInfo.badgeStatus === 'DELAYED_OPEN' ? '0 2px 8px rgba(217,119,6,0.3)' : '0 2px 8px rgba(22,163,74,0.3)') : 'none'
                          }}
                        >
                          {isCompleted ? (
                            <>
                              <Lock size={16} /> {item.isCompletedByTeammate ? `View Completed by ${item.completedByName} (Locked)` : 'View Submitted Checklist (Locked)'}
                            </>
                          ) : isLocked ? (
                            <>
                              <Lock size={16} /> Locked (Opens at {delayInfo.formattedStart})
                            </>
                          ) : isExpired ? (
                            <>
                              <AlertTriangle size={16} /> Window Expired (Missed)
                            </>
                          ) : delayInfo.badgeStatus === 'DELAYED_OPEN' ? (
                            <>
                              <Clock size={16} /> ⚠️ Submit with Late Tag ({delayInfo.delayMinutes}m overdue)
                            </>
                          ) : (
                            <>
                              <CheckSquare size={16} /> Fill & Complete Checklist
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
                <div style={{ overflowX: 'auto', overflowY: 'auto', maxHeight: 'calc(100vh - 355px)', minHeight: '260px', background: 'var(--card-bg, #ffffff)', border: '1px solid var(--border-color, #e2e8f0)', borderRadius: '12px', position: 'relative' }}>
                  <MobileTableView id="Checklist/ChecklistModule-2"><table style={{ width: `${getMyChecklistTotalWidth()}px`, minWidth: '100%', tableLayout: 'fixed', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.9rem' }}>
                    <thead style={{ position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-secondary, #f8fafc)' }}>
                      <tr style={{ background: 'var(--bg-secondary, #f8fafc)', borderBottom: '1px solid var(--border-color, #e2e8f0)', color: 'var(--text-secondary, #64748b)' }}>
                        <th style={{ position: 'sticky', top: 0, zIndex: 10, width: `${myChecklistColWidths.sr || 60}px`, padding: '0.75rem 0.5rem', textAlign: 'center', background: 'var(--bg-secondary, #f8fafc)', boxShadow: 'inset 0 -1px 0 var(--border-color, #e2e8f0)' }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%', whiteSpace: 'nowrap' }}>#</div>
                          <ColumnResizer columnKey="sr" isResizing={isMyChecklistResizing('sr')} onMouseDown={(e) => handleMyChecklistResizeStart('sr', e)} onTouchStart={(e) => handleMyChecklistTouchStart('sr', e)} onDoubleClick={() => handleMyChecklistReset('sr')} />
                        </th>
                        <th style={{ position: 'sticky', top: 0, zIndex: 10, width: `${myChecklistColWidths.title}px`, padding: '0.75rem 1rem', background: 'var(--bg-secondary, #f8fafc)', boxShadow: 'inset 0 -1px 0 var(--border-color, #e2e8f0)' }}>
                          <div style={{ display: 'flex', alignItems: 'center', width: '100%', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>Checklist Title</div>
                          <ColumnResizer columnKey="title" isResizing={isMyChecklistResizing('title')} onMouseDown={(e) => handleMyChecklistResizeStart('title', e)} onTouchStart={(e) => handleMyChecklistTouchStart('title', e)} onDoubleClick={() => handleMyChecklistReset('title')} />
                        </th>
                        <th style={{ position: 'sticky', top: 0, zIndex: 10, width: `${myChecklistColWidths.frequency}px`, padding: '0.75rem 1rem', background: 'var(--bg-secondary, #f8fafc)', boxShadow: 'inset 0 -1px 0 var(--border-color, #e2e8f0)' }}>
                          <div style={{ display: 'flex', alignItems: 'center', width: '100%', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>Frequency & Department</div>
                          <ColumnResizer columnKey="frequency" isResizing={isMyChecklistResizing('frequency')} onMouseDown={(e) => handleMyChecklistResizeStart('frequency', e)} onTouchStart={(e) => handleMyChecklistTouchStart('frequency', e)} onDoubleClick={() => handleMyChecklistReset('frequency')} />
                        </th>
                        <th style={{ position: 'sticky', top: 0, zIndex: 10, width: `${myChecklistColWidths.period}px`, padding: '0.75rem 1rem', background: 'var(--bg-secondary, #f8fafc)', boxShadow: 'inset 0 -1px 0 var(--border-color, #e2e8f0)' }}>
                          <div style={{ display: 'flex', alignItems: 'center', width: '100%', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>Period / Date</div>
                          <ColumnResizer columnKey="period" isResizing={isMyChecklistResizing('period')} onMouseDown={(e) => handleMyChecklistResizeStart('period', e)} onTouchStart={(e) => handleMyChecklistTouchStart('period', e)} onDoubleClick={() => handleMyChecklistReset('period')} />
                        </th>
                        <th style={{ position: 'sticky', top: 0, zIndex: 10, width: `${myChecklistColWidths.cutoff}px`, padding: '0.75rem 1rem', background: 'var(--bg-secondary, #f8fafc)', boxShadow: 'inset 0 -1px 0 var(--border-color, #e2e8f0)' }}>
                          <div style={{ display: 'flex', alignItems: 'center', width: '100%', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>Cutoff / Time Window</div>
                          <ColumnResizer columnKey="cutoff" isResizing={isMyChecklistResizing('cutoff')} onMouseDown={(e) => handleMyChecklistResizeStart('cutoff', e)} onTouchStart={(e) => handleMyChecklistTouchStart('cutoff', e)} onDoubleClick={() => handleMyChecklistReset('cutoff')} />
                        </th>
                        <th style={{ position: 'sticky', top: 0, zIndex: 10, width: `${myChecklistColWidths.progress}px`, padding: '0.75rem 1rem', background: 'var(--bg-secondary, #f8fafc)', boxShadow: 'inset 0 -1px 0 var(--border-color, #e2e8f0)' }}>
                          <div style={{ display: 'flex', alignItems: 'center', width: '100%', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>Progress</div>
                          <ColumnResizer columnKey="progress" isResizing={isMyChecklistResizing('progress')} onMouseDown={(e) => handleMyChecklistResizeStart('progress', e)} onTouchStart={(e) => handleMyChecklistTouchStart('progress', e)} onDoubleClick={() => handleMyChecklistReset('progress')} />
                        </th>
                        <th style={{ position: 'sticky', top: 0, zIndex: 10, width: `${myChecklistColWidths.status}px`, padding: '0.75rem 1rem', background: 'var(--bg-secondary, #f8fafc)', boxShadow: 'inset 0 -1px 0 var(--border-color, #e2e8f0)' }}>
                          <div style={{ display: 'flex', alignItems: 'center', width: '100%', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>Status</div>
                          <ColumnResizer columnKey="status" isResizing={isMyChecklistResizing('status')} onMouseDown={(e) => handleMyChecklistResizeStart('status', e)} onTouchStart={(e) => handleMyChecklistTouchStart('status', e)} onDoubleClick={() => handleMyChecklistReset('status')} />
                        </th>
                        <th style={{ position: 'sticky', top: 0, zIndex: 10, width: `${myChecklistColWidths.action}px`, padding: '0.75rem 1rem', textAlign: 'right', background: 'var(--bg-secondary, #f8fafc)', boxShadow: 'inset 0 -1px 0 var(--border-color, #e2e8f0)' }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', width: '100%', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>Action</div>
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
                            style={{
                              borderBottom: '1px solid var(--border-color, #e2e8f0)',
                              background: isLocked
                                ? '#f8fafc'
                                : isExpired
                                ? '#fff5f5'
                                : isActive
                                ? '#f0fdf4'
                                : isCompleted
                                ? '#f0fdf4'
                                : 'transparent',
                              opacity: isLocked ? 0.82 : 1
                            }}
                          >
                            <td style={{ padding: '0.85rem 0.5rem', textAlign: 'center', verticalAlign: 'top', fontWeight: 600, color: 'var(--text-secondary, #64748b)', fontSize: '0.82rem' }}>
                              {idx + 1}
                            </td>
                            <td style={{ padding: '0.85rem 1rem', verticalAlign: 'top', whiteSpace: 'normal', wordBreak: 'break-word' }} title={`${tmpl.title} - ${tmpl.description || tmpl.department}`}>
                              <div style={{ fontWeight: 700, color: 'var(--text-primary, #1e293b)', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.3 }}>{tmpl.title}</div>
                              <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary, #64748b)', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.3, marginTop: '0.2rem' }}>
                                {tmpl.description || tmpl.department}
                              </div>
                            </td>
                            <td style={{ padding: '0.85rem 1rem', verticalAlign: 'top', whiteSpace: 'normal', wordBreak: 'break-word' }} title={`${tmpl.frequency} | ${tmpl.department}`}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                                <span style={{
                                  background: `${freqMeta.badgeColor}15`,
                                  color: freqMeta.badgeColor,
                                  padding: '0.2rem 0.5rem',
                                  borderRadius: '6px',
                                  fontSize: '0.75rem',
                                  fontWeight: 700,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '0.25rem',
                                  whiteSpace: 'nowrap'
                                }}>
                                  {freqMeta.icon} {tmpl.frequency}
                                </span>
                                {(tmpl.completion_mode === 'ANY_ONE' || item.completion_mode === 'ANY_ONE') && (
                                  <span style={{
                                    background: '#ccfbf1',
                                    color: '#0f766e',
                                    border: '1px solid #99f6e4',
                                    padding: '0.15rem 0.4rem',
                                    borderRadius: '5px',
                                    fontSize: '0.68rem',
                                    fontWeight: 800,
                                    whiteSpace: 'nowrap'
                                  }}>
                                    🤝 Any 1 Completes
                                  </span>
                                )}
                                <span style={{ fontSize: '0.78rem', color: '#64748b', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.3 }}>{tmpl.department}</span>
                              </div>
                            </td>
                            <td style={{ padding: '0.85rem 1rem', fontSize: '0.82rem', fontWeight: 600, verticalAlign: 'top', whiteSpace: 'normal', wordBreak: 'break-word' }} title={humanPeriod}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap' }}>
                                <Calendar size={13} color="#f59e0b" />
                                <span>{humanPeriod}</span>
                              </div>
                            </td>
                            <td style={{
                              padding: '0.85rem 1rem',
                              fontSize: '0.85rem',
                              fontWeight: isExpired ? 700 : 600,
                              color: isExpired ? '#991b1b' : isActive ? '#166534' : 'inherit',
                              verticalAlign: 'top',
                              whiteSpace: 'normal',
                              wordBreak: 'break-word'
                            }} title={`${delayInfo.formattedStart || tmpl.due_time || '18:00'} - ${delayInfo.formattedExpire || '18:20'}`}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                                <Clock size={13} />
                                <span>{delayInfo.formattedStart || tmpl.due_time || '18:00'} - {delayInfo.formattedExpire || '18:20'}</span>
                              </div>
                              {isLocked ? (
                                <div style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 600, marginTop: '0.15rem' }}>
                                  🔒 Opens in {formatDurationHuman(delayInfo.remainingLockMs)}
                                </div>
                              ) : isActive ? (
                                <div style={{ fontSize: '0.72rem', color: '#16a34a', fontWeight: 700, marginTop: '0.15rem' }}>
                                  🟢 {formatDurationHuman(delayInfo.remainingWindowMs)} left to submit
                                </div>
                              ) : isExpired ? (
                                <div style={{ fontSize: '0.72rem', color: '#dc2626', fontWeight: 600, marginTop: '0.15rem' }}>
                                  ❌ Window Closed at {delayInfo.formattedExpire}
                                </div>
                              ) : null}
                            </td>
                            <td style={{ padding: '0.85rem 1rem', verticalAlign: 'top' }}>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', width: '130px' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', fontWeight: 700 }}>
                                  <span>{item.stats.completedCount}/{item.stats.totalCount}</span>
                                  <span>{percent}%</span>
                                </div>
                                <div style={{ width: '100%', height: '6px', background: '#e2e8f0', borderRadius: '3px', overflow: 'hidden' }}>
                                  <div style={{
                                    width: `${percent}%`,
                                    height: '100%',
                                    background: isCompleted ? '#22c55e' : isExpired ? '#ef4444' : isActive ? '#16a34a' : '#94a3b8'
                                  }} />
                                </div>
                              </div>
                            </td>
                            <td style={{ padding: '0.85rem 1rem', verticalAlign: 'top' }}>
                              {isCompleted ? (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', alignItems: 'flex-start' }}>
                                  <span style={{
                                    background: isDelayedCompleted ? '#fef3c7' : '#dcfce7',
                                    color: isDelayedCompleted ? '#92400e' : '#166534',
                                    border: isDelayedCompleted ? '1px solid #fde68a' : '1px solid #bbf7d0',
                                    padding: '0.2rem 0.55rem',
                                    borderRadius: '10px',
                                    fontSize: '0.75rem',
                                    fontWeight: 700
                                  }}>
                                    {isDelayedCompleted ? `⚠️ Done (Delayed)` : '✓ Completed (On Time)'}
                                  </span>
                                  {item.isCompletedByTeammate && item.completedByName && (
                                    <span style={{ fontSize: '0.7rem', fontWeight: 700, color: '#0f766e' }}>
                                      🤝 by {item.completedByName}
                                    </span>
                                  )}
                                </div>
                              ) : isLocked ? (
                                <span style={{
                                  background: '#f1f5f9',
                                  color: '#475569',
                                  border: '1px solid #cbd5e1',
                                  padding: '0.2rem 0.55rem',
                                  borderRadius: '10px',
                                  fontSize: '0.75rem',
                                  fontWeight: 700,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '0.25rem'
                                }}>
                                  <Lock size={11} /> Locked
                                </span>
                              ) : delayInfo.badgeStatus === 'DELAYED_OPEN' ? (
                                <span style={{
                                  background: '#fef3c7',
                                  color: '#92400e',
                                  border: '1px solid #fde68a',
                                  padding: '0.2rem 0.55rem',
                                  borderRadius: '10px',
                                  fontSize: '0.75rem',
                                  fontWeight: 700,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '0.25rem'
                                }}>
                                  <Clock size={11} color="#d97706" /> ⚠️ Late Allowed ({delayInfo.delayMinutes}m)
                                </span>
                              ) : isActive ? (
                                <span style={{
                                  background: '#dcfce7',
                                  color: '#166534',
                                  border: '1px solid #86efac',
                                  padding: '0.2rem 0.55rem',
                                  borderRadius: '10px',
                                  fontSize: '0.75rem',
                                  fontWeight: 700,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '0.25rem'
                                }}>
                                  🟢 Open Now
                                </span>
                              ) : isExpired ? (
                                <span style={{
                                  background: '#fee2e2',
                                  color: '#991b1b',
                                  border: '1px solid #fca5a5',
                                  padding: '0.2rem 0.55rem',
                                  borderRadius: '10px',
                                  fontSize: '0.75rem',
                                  fontWeight: 700,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '0.25rem'
                                }}>
                                  ❌ Expired / Missed
                                </span>
                              ) : (
                                <span style={{
                                  background: '#f1f5f9',
                                  color: '#475569',
                                  padding: '0.2rem 0.55rem',
                                  borderRadius: '10px',
                                  fontSize: '0.75rem',
                                  fontWeight: 700
                                }}>
                                  Pending
                                </span>
                              )}
                            </td>
                            <td style={{ padding: '0.85rem 1rem', textAlign: 'right', verticalAlign: 'top' }}>
                              <button
                                onClick={() => {
                                  if (isLocked) return;
                                  handleOpenExecution(item);
                                }}
                                disabled={isLocked}
                                style={{
                                  background: isCompleted
                                    ? '#f0fdf4'
                                    : isLocked
                                    ? '#e2e8f0'
                                    : isExpired
                                    ? '#fee2e2'
                                    : delayInfo.badgeStatus === 'DELAYED_OPEN'
                                    ? '#d97706'
                                    : '#16a34a',
                                  color: isCompleted
                                    ? '#166534'
                                    : isLocked
                                    ? '#64748b'
                                    : isExpired
                                    ? '#991b1b'
                                    : '#ffffff',
                                  border: isCompleted
                                    ? '1px solid #bbf7d0'
                                    : isExpired
                                    ? '1px solid #fca5a5'
                                    : 'none',
                                  padding: '0.4rem 0.9rem',
                                  borderRadius: '6px',
                                  fontWeight: 700,
                                  fontSize: '0.8rem',
                                  cursor: isLocked ? 'not-allowed' : 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '0.35rem'
                                }}
                              >
                                {isCompleted ? (
                                  <>
                                    <Lock size={13} /> {item.isCompletedByTeammate ? `View (${item.completedByName})` : 'View (Locked)'}
                                  </>
                                ) : isLocked ? (
                                  <>
                                    <Lock size={13} /> Locked
                                  </>
                                ) : isExpired ? (
                                  <>
                                    <AlertTriangle size={13} /> Expired
                                  </>
                                ) : delayInfo.badgeStatus === 'DELAYED_OPEN' ? (
                                  <>
                                    <Clock size={13} /> ⚠️ Submit Late
                                  </>
                                ) : (
                                  <>
                                    <CheckSquare size={13} /> Fill Checklist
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
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
              <div>
                <h2 style={{ fontSize: '1.2rem', fontWeight: 600, margin: 0 }}>Checklist Templates Repository</h2>
                <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary, #64748b)', margin: 0 }}>
                  Configure multi-frequency recurring checklists, duplicate templates, and manage Active, Inactive, or Draft status.
                </p>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                {/* Search Bar for Templates */}
                <div style={{ position: 'relative', minWidth: '220px', maxWidth: '340px' }}>
                  <Search size={15} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
                  <input
                    type="text"
                    placeholder="Search templates, dept, employee..."
                    value={templateSearchQuery}
                    onChange={(e) => {
                      setTemplateSearchQuery(e.target.value);
                      setTemplatePage(1);
                    }}
                    style={{
                      padding: '0.5rem 2rem 0.5rem 2.1rem',
                      borderRadius: '8px',
                      border: '1px solid var(--border-color, #cbd5e1)',
                      background: 'var(--card-bg, #ffffff)',
                      fontSize: '0.85rem',
                      width: '100%',
                      outline: 'none'
                    }}
                  />
                  {templateSearchQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setTemplateSearchQuery('');
                        setTemplatePage(1);
                      }}
                      style={{ position: 'absolute', right: '8px', top: '50%', transform: 'translateY(-50%)', border: 'none', background: 'transparent', cursor: 'pointer', color: '#94a3b8', padding: 0 }}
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
                  style={{
                    padding: '0.5rem 0.85rem',
                    borderRadius: '8px',
                    border: '1px solid var(--border-color, #cbd5e1)',
                    background: 'var(--card-bg, #ffffff)',
                    fontSize: '0.85rem',
                    fontWeight: 600,
                    cursor: 'pointer'
                  }}
                >
                  <option value="ALL">All Statuses ({templates.length})</option>
                  <option value="ACTIVE">🟢 Active ({activeCount})</option>
                  <option value="INACTIVE">🔴 Inactive ({inactiveCount})</option>
                  <option value="DRAFT">📝 Draft ({draftCount})</option>
                </select>

                <button
                  onClick={handleOpenNewTemplate}
                  style={{
                    background: '#3b82f6',
                    color: '#fff',
                    border: 'none',
                    padding: '0.5rem 1.25rem',
                    borderRadius: '8px',
                    cursor: 'pointer',
                    fontWeight: 600,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.4rem'
                  }}
                >
                  <Plus size={16} /> Add New Template
                </button>

                <TableViewToggle view={templateTableView} onChange={setTemplateTableView} />
              </div>
            </div>

            <div style={{ overflowX: 'auto', overflowY: 'auto', maxHeight: 'calc(100vh - 305px)', minHeight: '280px', background: 'var(--card-bg, #ffffff)', border: '1px solid var(--border-color, #e2e8f0)', borderRadius: '12px', position: 'relative' }}>
              <MobileTableView id="Checklist/ChecklistModule-3" view={templateTableView} hideToggle={true}><table style={{ width: `${getTemplateTotalWidth()}px`, minWidth: '100%', tableLayout: 'fixed', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.9rem' }}>
                <thead style={{ position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-secondary, #f8fafc)' }}>
                  <tr style={{ background: 'var(--bg-secondary, #f8fafc)', borderBottom: '1px solid var(--border-color, #e2e8f0)', color: 'var(--text-secondary, #64748b)' }}>
                    <th style={{ position: 'sticky', top: 0, zIndex: 10, width: `${templateColWidths.sr || 60}px`, padding: '0.75rem 0.5rem', textAlign: 'center', background: 'var(--bg-secondary, #f8fafc)', boxShadow: 'inset 0 -1px 0 var(--border-color, #e2e8f0)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%', whiteSpace: 'nowrap' }}>#</div>
                      <ColumnResizer columnKey="sr" isResizing={isTemplateResizing('sr')} onMouseDown={(e) => handleTemplateResizeStart('sr', e)} onTouchStart={(e) => handleTemplateTouchStart('sr', e)} onDoubleClick={() => handleTemplateReset('sr')} />
                    </th>
                    <th style={{ position: 'sticky', top: 0, zIndex: 10, width: `${templateColWidths.title}px`, padding: '0.75rem 1rem', background: 'var(--bg-secondary, #f8fafc)', boxShadow: 'inset 0 -1px 0 var(--border-color, #e2e8f0)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', width: '100%', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>Title & Description</div>
                      <ColumnResizer columnKey="title" isResizing={isTemplateResizing('title')} onMouseDown={(e) => handleTemplateResizeStart('title', e)} onTouchStart={(e) => handleTemplateTouchStart('title', e)} onDoubleClick={() => handleTemplateReset('title')} />
                    </th>
                    <th style={{ position: 'sticky', top: 0, zIndex: 10, width: `${templateColWidths.frequency}px`, padding: '0.75rem 1rem', background: 'var(--bg-secondary, #f8fafc)', boxShadow: 'inset 0 -1px 0 var(--border-color, #e2e8f0)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', width: '100%', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>Recurrence Frequency</div>
                      <ColumnResizer columnKey="frequency" isResizing={isTemplateResizing('frequency')} onMouseDown={(e) => handleTemplateResizeStart('frequency', e)} onTouchStart={(e) => handleTemplateTouchStart('frequency', e)} onDoubleClick={() => handleTemplateReset('frequency')} />
                    </th>
                    <th style={{ position: 'sticky', top: 0, zIndex: 10, width: `${templateColWidths.timing}px`, padding: '0.75rem 1rem', background: 'var(--bg-secondary, #f8fafc)', boxShadow: 'inset 0 -1px 0 var(--border-color, #e2e8f0)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', width: '100%', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>Time / Days / Date</div>
                      <ColumnResizer columnKey="timing" isResizing={isTemplateResizing('timing')} onMouseDown={(e) => handleTemplateResizeStart('timing', e)} onTouchStart={(e) => handleTemplateTouchStart('timing', e)} onDoubleClick={() => handleTemplateReset('timing')} />
                    </th>
                    <th style={{ position: 'sticky', top: 0, zIndex: 10, width: `${templateColWidths.assigned}px`, padding: '0.75rem 1rem', background: 'var(--bg-secondary, #f8fafc)', boxShadow: 'inset 0 -1px 0 var(--border-color, #e2e8f0)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', width: '100%', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>Assigned To</div>
                      <ColumnResizer columnKey="assigned" isResizing={isTemplateResizing('assigned')} onMouseDown={(e) => handleTemplateResizeStart('assigned', e)} onTouchStart={(e) => handleTemplateTouchStart('assigned', e)} onDoubleClick={() => handleTemplateReset('assigned')} />
                    </th>
                    <th style={{ position: 'sticky', top: 0, zIndex: 10, width: `${templateColWidths.questions}px`, padding: '0.75rem 1rem', background: 'var(--bg-secondary, #f8fafc)', boxShadow: 'inset 0 -1px 0 var(--border-color, #e2e8f0)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', width: '100%', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>Questions / Items</div>
                      <ColumnResizer columnKey="questions" isResizing={isTemplateResizing('questions')} onMouseDown={(e) => handleTemplateResizeStart('questions', e)} onTouchStart={(e) => handleTemplateTouchStart('questions', e)} onDoubleClick={() => handleTemplateReset('questions')} />
                    </th>
                    <th style={{ position: 'sticky', top: 0, zIndex: 10, width: `${templateColWidths.status}px`, padding: '0.75rem 1rem', background: 'var(--bg-secondary, #f8fafc)', boxShadow: 'inset 0 -1px 0 var(--border-color, #e2e8f0)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', width: '100%', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>Status</div>
                      <ColumnResizer columnKey="status" isResizing={isTemplateResizing('status')} onMouseDown={(e) => handleTemplateResizeStart('status', e)} onTouchStart={(e) => handleTemplateTouchStart('status', e)} onDoubleClick={() => handleTemplateReset('status')} />
                    </th>
                    <th style={{ position: 'sticky', top: 0, zIndex: 10, width: `${templateColWidths.actions}px`, padding: '0.75rem 1rem', textAlign: 'right', background: 'var(--bg-secondary, #f8fafc)', boxShadow: 'inset 0 -1px 0 var(--border-color, #e2e8f0)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', width: '100%', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>Actions</div>
                      <ColumnResizer columnKey="actions" isResizing={isTemplateResizing('actions')} onMouseDown={(e) => handleTemplateResizeStart('actions', e)} onTouchStart={(e) => handleTemplateTouchStart('actions', e)} onDoubleClick={() => handleTemplateReset('actions')} />
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {displayedTemplates.length === 0 && (
                    <tr>
                      <td colSpan={8} style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--text-secondary, #64748b)' }}>
                        No templates found matching your search and filter criteria. Click "Add New Template" to create one.
                      </td>
                    </tr>
                  )}
                  {displayedTemplates.map((tmpl, idx) => {
                    const freqMeta = FREQUENCIES_CONFIG.find(f => f.id === tmpl.frequency) || FREQUENCIES_CONFIG[0];
                    const s = (tmpl.status || (tmpl.is_active ? 'ACTIVE' : 'INACTIVE')).toUpperCase();
                    const isAct = s === 'ACTIVE';
                    const isDrf = s === 'DRAFT';

                    const bg = isAct ? '#dcfce7' : isDrf ? '#fef3c7' : '#fee2e2';
                    const color = isAct ? '#166534' : isDrf ? '#92400e' : '#991b1b';
                    const border = isAct ? '#86efac' : isDrf ? '#fcd34d' : '#fca5a5';

                    const repCount = tmpl.daily_repetition_count || tmpl.schedule_config?.daily_repetition_count || 1;
                    const slots = (Array.isArray(tmpl.daily_slots) && tmpl.daily_slots.length > 0)
                      ? tmpl.daily_slots
                      : (Array.isArray(tmpl.schedule_config?.daily_slots) && tmpl.schedule_config.daily_slots.length > 0
                        ? tmpl.schedule_config.daily_slots
                        : [{ slot_id: 'S1', label: 'Daily Cutoff', due_time: tmpl.due_time || '18:00' }]);

                    const includeSundays = tmpl.include_sundays !== undefined ? tmpl.include_sundays : (tmpl.schedule_config?.include_sundays !== undefined ? tmpl.schedule_config.include_sundays : true);
                    const includeHolidays = tmpl.include_holidays !== undefined ? tmpl.include_holidays : (tmpl.schedule_config?.include_holidays !== undefined ? tmpl.schedule_config.include_holidays : false);

                    return (
                      <tr key={tmpl.id} style={{ borderBottom: '1px solid var(--border-color, #e2e8f0)' }}>
                        <td style={{ padding: '0.85rem 0.5rem', textAlign: 'center', verticalAlign: 'top', fontWeight: 600, color: 'var(--text-secondary, #64748b)', fontSize: '0.82rem' }}>
                          {tmplStartIndex + idx + 1}
                        </td>
                        <td style={{ padding: '0.85rem 1rem', verticalAlign: 'top', whiteSpace: 'normal', wordBreak: 'break-word' }}>
                          <div style={{ fontWeight: 600, color: 'var(--text-primary, #1e293b)', wordBreak: 'break-word', lineHeight: 1.3 }}>{tmpl.title}</div>
                          <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary, #64748b)', wordBreak: 'break-word', lineHeight: 1.3, marginTop: '0.2rem' }}>{tmpl.description || tmpl.department}</div>
                        </td>

                        {/* Recurrence Frequency */}
                        <td style={{ padding: '0.85rem 1rem', verticalAlign: 'top', whiteSpace: 'normal', wordBreak: 'break-word' }}>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', alignItems: 'flex-start' }}>
                            <span style={{
                              background: `${freqMeta.badgeColor}15`,
                              color: freqMeta.badgeColor,
                              padding: '0.2rem 0.55rem',
                              borderRadius: '6px',
                              fontSize: '0.78rem',
                              fontWeight: 700,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.3rem'
                            }}>
                              {freqMeta.icon} {tmpl.frequency}
                              {tmpl.frequency === 'DAILY' && repCount > 1 && (
                                <span style={{ background: '#e0f2fe', color: '#0369a1', padding: '0.1rem 0.35rem', borderRadius: '4px', fontSize: '0.7rem', fontWeight: 800 }}>
                                  {repCount}x / Day
                                </span>
                              )}
                            </span>

                            <div style={{ display: 'flex', gap: '0.25rem', flexWrap: 'wrap' }}>
                              {!includeSundays && (
                                <span style={{ fontSize: '0.68rem', background: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca', padding: '0.1rem 0.35rem', borderRadius: '4px', fontWeight: 700 }}>
                                  Skip Sun
                                </span>
                              )}
                              {!includeHolidays && (
                                <span style={{ fontSize: '0.68rem', background: '#fffbeb', color: '#b45309', border: '1px solid #fde68a', padding: '0.1rem 0.35rem', borderRadius: '4px', fontWeight: 700 }}>
                                  Skip Hol
                                </span>
                              )}
                              {Boolean(tmpl.allow_delayed_submission || tmpl.schedule_config?.allow_delayed_submission) && (
                                <span style={{ fontSize: '0.68rem', background: '#fef3c7', color: '#92400e', border: '1px solid #fde68a', padding: '0.1rem 0.35rem', borderRadius: '4px', fontWeight: 700 }}>
                                  ⚠️ Delay OK
                                </span>
                              )}
                              {(() => {
                                const buf = normalizeBufferMinutes(tmpl.buffer_minutes || tmpl.schedule_config?.buffer_minutes, 20);
                                const isBeforeCut = String(tmpl.window_mode || tmpl.schedule_config?.window_mode || '').toUpperCase() === 'BEFORE_CUTOFF';
                                return (
                                  <>
                                    <span style={{ fontSize: '0.68rem', background: '#f1f5f9', color: '#334155', border: '1px solid #cbd5e1', padding: '0.1rem 0.35rem', borderRadius: '4px', fontWeight: 700 }} title={`Submission window buffer: ${buf} mins`}>
                                      ⏳ {formatDurationHuman(buf * 60000)}
                                    </span>
                                    {isBeforeCut && (
                                      <span style={{ fontSize: '0.68rem', background: '#ede9fe', color: '#5b21b6', border: '1px solid #ddd6fe', padding: '0.1rem 0.35rem', borderRadius: '4px', fontWeight: 700 }} title="Window opens before cutoff time">
                                        🏁 Before Cutoff
                                      </span>
                                    )}
                                  </>
                                );
                              })()}
                              {String(tmpl.completion_mode || tmpl.schedule_config?.completion_mode || '').toUpperCase() === 'ANY_ONE' && (
                                <span style={{ fontSize: '0.68rem', background: '#ccfbf1', color: '#0f766e', border: '1px solid #99f6e4', padding: '0.1rem 0.35rem', borderRadius: '4px', fontWeight: 700 }} title="Any 1 employee from assigned group completes for everyone">
                                  🤝 Any 1 Completes
                                </span>
                              )}
                            </div>
                          </div>
                        </td>

                        {/* Time / Days / Date */}
                        <td style={{ padding: '0.85rem 1rem', verticalAlign: 'top', whiteSpace: 'normal', wordBreak: 'break-word' }}>
                          {tmpl.frequency === 'DAILY' ? (
                            repCount === 1 ? (
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.85rem', fontWeight: 600 }}>
                                <Clock size={14} color="#0284c7" />
                                <span>{tmpl.due_time || slots[0]?.due_time || '18:00'}</span>
                              </div>
                            ) : (
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.25rem', maxWidth: '240px' }}>
                                {slots.map((sl, slIdx) => (
                                  <span
                                    key={sl.slot_id || slIdx}
                                    title={`${sl.label || `Slot ${slIdx + 1}`}: ${sl.due_time}`}
                                    style={{
                                      background: '#f0fdf4',
                                      border: '1px solid #bbf7d0',
                                      color: '#15803d',
                                      fontSize: '0.72rem',
                                      fontWeight: 700,
                                      padding: '0.15rem 0.4rem',
                                      borderRadius: '4px'
                                    }}
                                  >
                                    {sl.due_time}
                                  </span>
                                ))}
                              </div>
                            )
                          ) : tmpl.frequency === 'WEEKLY' ? (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.82rem', fontWeight: 600, color: '#1e293b' }}>
                                <Calendar size={13} color="#10b981" />
                                <span>{(tmpl.days_of_week || ['Monday']).join(', ')}</span>
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.75rem', color: '#64748b' }}>
                                <Clock size={12} />
                                <span>{tmpl.due_time || '18:00'}</span>
                              </div>
                            </div>
                          ) : tmpl.frequency === 'FORTNIGHTLY' ? (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                              <span style={{ fontSize: '0.8rem', fontWeight: 600, color: '#8b5cf6' }}>1st & 16th Cycle</span>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.75rem', color: '#64748b' }}>
                                <Clock size={12} />
                                <span>{tmpl.due_time || '18:00'}</span>
                              </div>
                            </div>
                          ) : tmpl.frequency === 'MONTHLY' ? (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                              <span style={{ fontSize: '0.8rem', fontWeight: 600, color: '#f59e0b' }}>
                                Day {tmpl.day_of_month || 1} of Month
                              </span>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.75rem', color: '#64748b' }}>
                                <Clock size={12} />
                                <span>{tmpl.due_time || '18:00'}</span>
                              </div>
                            </div>
                          ) : tmpl.frequency === 'QUARTERLY' ? (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                              <span style={{ fontSize: '0.8rem', fontWeight: 600, color: '#be185d' }}>
                                Month {tmpl.quarter_month || 3} • Day {tmpl.day_of_month || 1}
                              </span>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.75rem', color: '#64748b' }}>
                                <Clock size={12} />
                                <span>{tmpl.due_time || '18:00'}</span>
                              </div>
                            </div>
                          ) : tmpl.frequency === 'HALF_YEARLY' ? (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                              <span style={{ fontSize: '0.8rem', fontWeight: 600, color: '#0e7490' }}>
                                Month {tmpl.half_yearly_month || 6} • Day {tmpl.day_of_month || 1}
                              </span>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.75rem', color: '#64748b' }}>
                                <Clock size={12} />
                                <span>{tmpl.due_time || '18:00'}</span>
                              </div>
                            </div>
                          ) : tmpl.frequency === 'YEARLY' ? (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                              <span style={{ fontSize: '0.8rem', fontWeight: 600, color: '#4338ca' }}>
                                {['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][(tmpl.month_of_year || 12) - 1]} • Day {tmpl.day_of_month || 1}
                              </span>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.75rem', color: '#64748b' }}>
                                <Clock size={12} />
                                <span>{tmpl.due_time || '18:00'}</span>
                              </div>
                            </div>
                          ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                              <span style={{ fontSize: '0.8rem', fontWeight: 600, color: '#64748b' }}>
                                Day {tmpl.day_of_month || 1}
                              </span>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.75rem', color: '#64748b' }}>
                                <Clock size={12} />
                                <span>{tmpl.due_time || '18:00'}</span>
                              </div>
                            </div>
                          )}
                        </td>

                        {/* Assigned To */}
                        <td style={{ padding: '0.85rem 1rem', verticalAlign: 'top', whiteSpace: 'normal', wordBreak: 'break-word' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                            <User size={14} style={{ opacity: 0.7 }} />
                            <span style={{ wordBreak: 'break-word', lineHeight: 1.3 }}>{tmpl.assigned_type === 'ALL' ? 'All Staff' : tmpl.assigned_employee_name || tmpl.assigned_employee_email}</span>
                          </div>
                        </td>

                        {/* Questions / Items */}
                        <td style={{ padding: '0.85rem 1rem', verticalAlign: 'top' }}>
                          <span style={{ background: 'var(--bg-primary, #f1f5f9)', color: 'var(--text-primary)', padding: '0.2rem 0.5rem', borderRadius: '4px', fontWeight: 600, fontSize: '0.8rem' }}>
                            {(tmpl.items || []).length} items
                          </span>
                        </td>
                        <td style={{ padding: '0.85rem 1rem', verticalAlign: 'top' }}>
                          <select
                            value={s}
                            disabled={togglingStatusId === tmpl.id}
                            onChange={(e) => handleSetStatus(tmpl, e.target.value)}
                            style={{
                              background: bg,
                              color: color,
                              border: `1.5px solid ${border}`,
                              padding: '0.3rem 0.65rem',
                              borderRadius: '12px',
                              fontSize: '0.78rem',
                              fontWeight: 700,
                              cursor: 'pointer',
                              outline: 'none',
                              boxShadow: '0 1px 2px rgba(0,0,0,0.05)'
                            }}
                            title="Click to switch status directly"
                          >
                            <option value="ACTIVE" style={{ background: '#ffffff', color: '#166534', fontWeight: 700 }}>🟢 Active</option>
                            <option value="INACTIVE" style={{ background: '#ffffff', color: '#991b1b', fontWeight: 700 }}>🔴 Inactive</option>
                            <option value="DRAFT" style={{ background: '#ffffff', color: '#92400e', fontWeight: 700 }}>📝 Draft</option>
                          </select>
                        </td>
                        <td style={{ padding: '0.85rem 1rem', textAlign: 'right', verticalAlign: 'top' }}>
                          <div style={{ display: 'flex', gap: '0.55rem', justifyContent: 'flex-end', alignItems: 'center' }}>
                            <button
                              onClick={() => handleCopyTemplate(tmpl)}
                              style={{
                                background: '#ecfdf5',
                                border: '1px solid #a7f3d0',
                                color: '#059669',
                                cursor: 'pointer',
                                padding: '0.3rem 0.5rem',
                                borderRadius: '6px',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.25rem',
                                fontSize: '0.78rem',
                                fontWeight: 600
                              }}
                              title="Copy / Duplicate this template with same assigned employees"
                            >
                              <Copy size={13} /> Copy
                            </button>
                            <button
                              onClick={() => handleEditTemplate(tmpl)}
                              style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#3b82f6', padding: '0.25rem' }}
                              title="Edit Template"
                            >
                              <Edit3 size={16} />
                            </button>
                            <button
                              onClick={() => handleDeleteTemplate(tmpl.id)}
                              style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#ef4444', padding: '0.25rem' }}
                              title="Delete Template"
                            >
                              <Trash2 size={16} />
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
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
            {/* Header & Reporting Team Switcher */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
              <div>
                <h2 style={{ fontSize: '1.1rem', fontWeight: 700, margin: 0, color: 'var(--text-primary, #0f172a)' }}>
                  🛡️ Compliance & Sign-Off Dashboard
                </h2>
                <p style={{ fontSize: '0.78rem', color: 'var(--text-secondary, #64748b)', margin: '0.15rem 0 0 0' }}>
                  Audit employee checklist completions, check submitted photos/readings, and sign off.
                </p>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                {myReportingTeam.length > 0 && (
                  <select
                    value={complianceTeamFilter}
                    onChange={(e) => {
                      setComplianceTeamFilter(e.target.value);
                      setCompliancePage(1);
                    }}
                    style={{
                      padding: '0.35rem 0.75rem',
                      borderRadius: '8px',
                      border: '1.5px solid #3b82f6',
                      background: '#eff6ff',
                      color: '#1d4ed8',
                      fontWeight: 700,
                      fontSize: '0.8rem',
                      cursor: 'pointer'
                    }}
                  >
                    <option value="MY_TEAM">👥 My Reporting Team ({myReportingTeam.length} Members)</option>
                    {isAdmin && <option value="ALL">🏢 All Company Submissions</option>}
                  </select>
                )}

                <button
                  type="button"
                  onClick={() => loadCompliance(false)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    padding: '0.35rem 0.75rem',
                    borderRadius: '8px',
                    border: '1px solid var(--border-color, #cbd5e1)',
                    background: 'var(--card-bg, #ffffff)',
                    color: 'var(--text-primary, #1e293b)',
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    cursor: 'pointer'
                  }}
                >
                  <RefreshCw size={13} /> Refresh
                </button>
              </div>
            </div>

            {/* Quick Date Presets & Filter Card */}
            <div style={{
              background: 'var(--card-bg, #ffffff)',
              border: '1px solid var(--border-color, #e2e8f0)',
              borderRadius: '10px',
              padding: '0.5rem 0.75rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.45rem'
            }}>
              {/* Row 1: Quick Date Presets Bar */}
              <div style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '0.5rem'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                  <span style={{
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    color: '#1e293b',
                    marginRight: '0.2rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.25rem'
                  }}>
                    <Calendar size={13} style={{ color: '#0284c7' }} /> 📅 Quick Date:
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
                        style={{
                          padding: '0.22rem 0.55rem',
                          borderRadius: '20px',
                          border: isSelected ? '1.5px solid #0284c7' : '1px solid var(--border-color, #e2e8f0)',
                          background: isSelected ? '#0284c7' : 'var(--bg-secondary, #f8fafc)',
                          color: isSelected ? '#ffffff' : 'var(--text-secondary, #475569)',
                          fontSize: '0.75rem',
                          fontWeight: isSelected ? 700 : 500,
                          cursor: 'pointer',
                          transition: 'all 0.15s ease',
                          boxShadow: isSelected ? '0 1px 3px rgba(2, 132, 199, 0.3)' : 'none'
                        }}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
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
              <div style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '0.5rem',
                borderTop: '1px solid var(--border-color, #f1f5f9)',
                paddingTop: '0.45rem'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap', flex: '1 1 auto' }}>
                  {/* Search Bar */}
                  <div style={{ position: 'relative', minWidth: '220px', maxWidth: '320px', flex: '1 1 220px' }}>
                    <Search size={14} style={{ position: 'absolute', left: '8px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
                    <input
                      type="text"
                      placeholder="Search employee, checklist, dept..."
                      value={complianceSearchQuery}
                      onChange={(e) => {
                        setComplianceSearchQuery(e.target.value);
                        setCompliancePage(1);
                      }}
                      style={{
                        width: '100%',
                        padding: '0.35rem 1.8rem 0.35rem 1.8rem',
                        borderRadius: '6px',
                        border: '1px solid var(--border-color, #cbd5e1)',
                        fontSize: '0.8rem',
                        background: 'var(--bg-secondary, #f8fafc)',
                        color: 'var(--text-primary, #0f172a)'
                      }}
                    />
                    {complianceSearchQuery && (
                      <button
                        type="button"
                        onClick={() => {
                          setComplianceSearchQuery('');
                          setCompliancePage(1);
                        }}
                        style={{
                          position: 'absolute',
                          right: '6px',
                          top: '50%',
                          transform: 'translateY(-50%)',
                          background: 'transparent',
                          border: 'none',
                          cursor: 'pointer',
                          color: '#94a3b8'
                        }}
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
                    style={{
                      padding: '0.35rem 0.65rem',
                      borderRadius: '6px',
                      border: '1px solid var(--border-color, #cbd5e1)',
                      fontSize: '0.78rem',
                      fontWeight: 600,
                      background: 'var(--bg-secondary, #f8fafc)',
                      color: 'var(--text-primary, #1e293b)',
                      cursor: 'pointer'
                    }}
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
                    style={{
                      padding: '0.35rem 0.65rem',
                      borderRadius: '6px',
                      border: '1px solid var(--border-color, #cbd5e1)',
                      fontSize: '0.78rem',
                      fontWeight: 600,
                      background: 'var(--bg-secondary, #f8fafc)',
                      color: 'var(--text-primary, #1e293b)',
                      cursor: 'pointer'
                    }}
                  >
                    <option value="ALL">All Timings</option>
                    <option value="ON_TIME">✓ On Time Only</option>
                    <option value="DELAYED">⚠️ Delayed Only</option>
                  </select>
                </div>

                {/* KPI Summary Badges */}
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  flexWrap: 'wrap',
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  color: 'var(--text-secondary, #64748b)'
                }}>
                  <span style={{ background: '#f1f5f9', padding: '0.18rem 0.5rem', borderRadius: '5px' }}>
                    Total: <strong style={{ color: '#0f172a' }}>{totalSubmissions}</strong>
                  </span>
                  <span style={{ background: '#fef3c7', color: '#92400e', padding: '0.18rem 0.5rem', borderRadius: '5px' }}>
                    ⏳ Pending: <strong>{pendingCount}</strong>
                  </span>
                  <span style={{ background: '#dcfce7', color: '#166534', padding: '0.18rem 0.5rem', borderRadius: '5px' }}>
                    ✅ Approved: <strong>{approvedCount}</strong>
                  </span>
                  {delayedCount > 0 && (
                    <span style={{ background: '#fee2e2', color: '#991b1b', padding: '0.18rem 0.5rem', borderRadius: '5px' }}>
                      ⚠️ Delayed: <strong>{delayedCount}</strong>
                    </span>
                  )}

                  {/* Layout View Toggle (Table / Tiles) */}
                  <TableViewToggle view={complianceTableView} onChange={setComplianceTableView} style={{ marginLeft: '0.25rem' }} />
                </div>
              </div>
            </div>

            {/* Submissions Table */}
            <div style={{ overflowX: 'auto', overflowY: 'auto', maxHeight: 'calc(100vh - 355px)', minHeight: '260px', background: 'var(--card-bg, #ffffff)', border: '1px solid var(--border-color, #e2e8f0)', borderRadius: '12px', position: 'relative' }}>
              <MobileTableView id="Checklist/ChecklistModule-4" view={complianceTableView} hideToggle={true}><table style={{ width: `${getLogsTotalWidth()}px`, minWidth: '100%', tableLayout: 'fixed', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.9rem' }}>
                <thead style={{ position: 'sticky', top: 0, zIndex: 10, background: 'var(--bg-secondary, #f8fafc)' }}>
                  <tr style={{ background: 'var(--bg-secondary, #f8fafc)', borderBottom: '1px solid var(--border-color, #e2e8f0)', color: 'var(--text-secondary, #64748b)' }}>
                    <th style={{ position: 'sticky', top: 0, zIndex: 10, width: `${logsColWidths.sr || 60}px`, padding: '0.75rem 0.5rem', textAlign: 'center', background: 'var(--bg-secondary, #f8fafc)', boxShadow: 'inset 0 -1px 0 var(--border-color, #e2e8f0)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%', whiteSpace: 'nowrap' }}>#</div>
                      <ColumnResizer columnKey="sr" isResizing={isLogsResizing('sr')} onMouseDown={(e) => handleLogsResizeStart('sr', e)} onTouchStart={(e) => handleLogsTouchStart('sr', e)} onDoubleClick={() => handleLogsReset('sr')} />
                    </th>
                    <th style={{ position: 'sticky', top: 0, zIndex: 10, width: `${logsColWidths.employee}px`, padding: '0.75rem 1rem', background: 'var(--bg-secondary, #f8fafc)', boxShadow: 'inset 0 -1px 0 var(--border-color, #e2e8f0)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', width: '100%', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>Employee</div>
                      <ColumnResizer columnKey="employee" isResizing={isLogsResizing('employee')} onMouseDown={(e) => handleLogsResizeStart('employee', e)} onTouchStart={(e) => handleLogsTouchStart('employee', e)} onDoubleClick={() => handleLogsReset('employee')} />
                    </th>
                    <th style={{ position: 'sticky', top: 0, zIndex: 10, width: `${logsColWidths.checklist}px`, padding: '0.75rem 1rem', background: 'var(--bg-secondary, #f8fafc)', boxShadow: 'inset 0 -1px 0 var(--border-color, #e2e8f0)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', width: '100%', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>Checklist</div>
                      <ColumnResizer columnKey="checklist" isResizing={isLogsResizing('checklist')} onMouseDown={(e) => handleLogsResizeStart('checklist', e)} onTouchStart={(e) => handleLogsTouchStart('checklist', e)} onDoubleClick={() => handleLogsReset('checklist')} />
                    </th>
                    <th style={{ position: 'sticky', top: 0, zIndex: 10, width: `${logsColWidths.period}px`, padding: '0.75rem 1rem', background: 'var(--bg-secondary, #f8fafc)', boxShadow: 'inset 0 -1px 0 var(--border-color, #e2e8f0)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', width: '100%', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>Period</div>
                      <ColumnResizer columnKey="period" isResizing={isLogsResizing('period')} onMouseDown={(e) => handleLogsResizeStart('period', e)} onTouchStart={(e) => handleLogsTouchStart('period', e)} onDoubleClick={() => handleLogsReset('period')} />
                    </th>
                    <th style={{ position: 'sticky', top: 0, zIndex: 10, width: `${logsColWidths.submitted_at}px`, padding: '0.75rem 1rem', background: 'var(--bg-secondary, #f8fafc)', boxShadow: 'inset 0 -1px 0 var(--border-color, #e2e8f0)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', width: '100%', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>Submitted At</div>
                      <ColumnResizer columnKey="submitted_at" isResizing={isLogsResizing('submitted_at')} onMouseDown={(e) => handleLogsResizeStart('submitted_at', e)} onTouchStart={(e) => handleLogsTouchStart('submitted_at', e)} onDoubleClick={() => handleLogsReset('submitted_at')} />
                    </th>
                    <th style={{ position: 'sticky', top: 0, zIndex: 10, width: `${logsColWidths.timing}px`, padding: '0.75rem 1rem', background: 'var(--bg-secondary, #f8fafc)', boxShadow: 'inset 0 -1px 0 var(--border-color, #e2e8f0)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', width: '100%', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>Timing & Delay</div>
                      <ColumnResizer columnKey="timing" isResizing={isLogsResizing('timing')} onMouseDown={(e) => handleLogsResizeStart('timing', e)} onTouchStart={(e) => handleLogsTouchStart('timing', e)} onDoubleClick={() => handleLogsReset('timing')} />
                    </th>
                    <th style={{ position: 'sticky', top: 0, zIndex: 10, width: `${logsColWidths.score}px`, padding: '0.75rem 1rem', background: 'var(--bg-secondary, #f8fafc)', boxShadow: 'inset 0 -1px 0 var(--border-color, #e2e8f0)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', width: '100%', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>Score</div>
                      <ColumnResizer columnKey="score" isResizing={isLogsResizing('score')} onMouseDown={(e) => handleLogsResizeStart('score', e)} onTouchStart={(e) => handleLogsTouchStart('score', e)} onDoubleClick={() => handleLogsReset('score')} />
                    </th>
                    <th style={{ position: 'sticky', top: 0, zIndex: 10, width: `${logsColWidths.verification}px`, padding: '0.75rem 1rem', background: 'var(--bg-secondary, #f8fafc)', boxShadow: 'inset 0 -1px 0 var(--border-color, #e2e8f0)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', width: '100%', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>Verification</div>
                      <ColumnResizer columnKey="verification" isResizing={isLogsResizing('verification')} onMouseDown={(e) => handleLogsResizeStart('verification', e)} onTouchStart={(e) => handleLogsTouchStart('verification', e)} onDoubleClick={() => handleLogsReset('verification')} />
                    </th>
                    <th style={{ position: 'sticky', top: 0, zIndex: 10, width: `${logsColWidths.action}px`, padding: '0.75rem 1rem', textAlign: 'right', background: 'var(--bg-secondary, #f8fafc)', boxShadow: 'inset 0 -1px 0 var(--border-color, #e2e8f0)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', width: '100%', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.25 }}>Action</div>
                      <ColumnResizer columnKey="action" isResizing={isLogsResizing('action')} onMouseDown={(e) => handleLogsResizeStart('action', e)} onTouchStart={(e) => handleLogsTouchStart('action', e)} onDoubleClick={() => handleLogsReset('action')} />
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedLogs.length === 0 && (
                    <tr>
                      <td colSpan={9} style={{ padding: '3rem 1rem', textAlign: 'center', color: 'var(--text-secondary, #64748b)' }}>
                        <div style={{ fontSize: '1.75rem', marginBottom: '0.5rem' }}>🔍</div>
                        <div style={{ fontWeight: 600, fontSize: '0.95rem', color: 'var(--text-primary, #1e293b)' }}>No submissions found</div>
                        <div style={{ fontSize: '0.85rem' }}>Try adjusting your date range, search query, or status filter.</div>
                      </td>
                    </tr>
                  )}
                  {paginatedLogs.map((log, idx) => {
                    const humanPeriod = getHumanPeriodLabel(log.frequency, log.period_key);
                    const isApproved = log.verification_status === 'APPROVED';
                    const isRejected = log.verification_status === 'REJECTED';
                    const isDelayed = log.delayInfo?.isDelayed;
                    return (
                      <tr key={log.id} style={{ borderBottom: '1px solid var(--border-color, #e2e8f0)' }}>
                        <td style={{ padding: '0.85rem 0.5rem', textAlign: 'center', verticalAlign: 'top', fontWeight: 600, color: 'var(--text-secondary, #64748b)', fontSize: '0.82rem' }}>
                          {startIndex + idx + 1}
                        </td>
                        <td style={{ padding: '0.85rem 1rem', verticalAlign: 'top', whiteSpace: 'normal', wordBreak: 'break-word' }}>
                          <div style={{ fontWeight: 600, color: 'var(--text-primary, #0f172a)', wordBreak: 'break-word', lineHeight: 1.3 }}>{log.employee_name}</div>
                          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary, #64748b)', wordBreak: 'break-word', lineHeight: 1.3, marginTop: '0.15rem' }} title={log.employee_email}>{log.employee_email}</div>
                          {log.department && (
                            <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '0.15rem', wordBreak: 'break-word' }}>🏢 {log.department}</div>
                          )}
                        </td>
                        <td style={{ padding: '0.85rem 1rem', verticalAlign: 'top', whiteSpace: 'normal', wordBreak: 'break-word' }}>
                          <div style={{ fontWeight: 600, color: 'var(--text-primary, #0f172a)', wordBreak: 'break-word', lineHeight: 1.3 }}>{log.template_title}</div>
                          <div style={{ display: 'flex', gap: '0.3rem', flexWrap: 'wrap', alignItems: 'center', marginTop: '0.2rem' }}>
                            <span style={{
                              fontSize: '0.72rem',
                              color: '#0284c7',
                              background: '#e0f2fe',
                              padding: '0.15rem 0.45rem',
                              borderRadius: '4px',
                              fontWeight: 700,
                              display: 'inline-block'
                            }}>
                              {log.frequency}
                            </span>
                            {log.completion_mode === 'ANY_ONE' && (
                              <span style={{
                                fontSize: '0.68rem',
                                color: '#0f766e',
                                background: '#ccfbf1',
                                border: '1px solid #99f6e4',
                                padding: '0.12rem 0.4rem',
                                borderRadius: '4px',
                                fontWeight: 700
                              }}>
                                🤝 Shared (Any 1)
                              </span>
                            )}
                          </div>
                        </td>
                        <td style={{ padding: '0.85rem 1rem', fontSize: '0.85rem', verticalAlign: 'top', whiteSpace: 'normal', wordBreak: 'break-word' }}>
                          {humanPeriod}
                        </td>
                        <td style={{ padding: '0.85rem 1rem', fontSize: '0.85rem', color: 'var(--text-secondary, #64748b)', verticalAlign: 'top', whiteSpace: 'normal', wordBreak: 'break-word' }}>
                          {log.submitted_at ? new Date(log.submitted_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) : 'N/A'}
                        </td>
                        <td style={{ padding: '0.85rem 1rem', verticalAlign: 'top' }}>
                          {isDelayed ? (
                            <span style={{
                              background: '#fee2e2',
                              color: '#991b1b',
                              border: '1px solid #fca5a5',
                              padding: '0.2rem 0.5rem',
                              borderRadius: '6px',
                              fontWeight: 700,
                              fontSize: '0.75rem',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.25rem'
                            }}>
                              ⚠️ {log.delayInfo?.delayText || 'Delayed'}
                            </span>
                          ) : (
                            <span style={{
                              background: '#dcfce7',
                              color: '#166534',
                              border: '1px solid #bbf7d0',
                              padding: '0.2rem 0.5rem',
                              borderRadius: '6px',
                              fontWeight: 700,
                              fontSize: '0.75rem',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.25rem'
                            }}>
                              ✓ On Time
                            </span>
                          )}
                        </td>
                        <td style={{ padding: '0.85rem 1rem', verticalAlign: 'top' }}>
                          <span style={{
                            background: log.status === 'COMPLETED' ? '#dcfce7' : '#fef3c7',
                            color: log.status === 'COMPLETED' ? '#166534' : '#92400e',
                            padding: '0.2rem 0.5rem',
                            borderRadius: '6px',
                            fontWeight: 700,
                            fontSize: '0.75rem'
                          }}>
                            {log.items_completed_count}/{log.items_total_count} Done
                          </span>
                        </td>
                        <td style={{ padding: '0.85rem 1rem', verticalAlign: 'top' }}>
                          <span style={{
                            background: isApproved ? '#dcfce7' : isRejected ? '#fee2e2' : '#fef3c7',
                            color: isApproved ? '#166534' : isRejected ? '#991b1b' : '#92400e',
                            border: `1px solid ${isApproved ? '#bbf7d0' : isRejected ? '#fca5a5' : '#fde68a'}`,
                            padding: '0.2rem 0.5rem',
                            borderRadius: '12px',
                            fontSize: '0.75rem',
                            fontWeight: 700
                          }}>
                            {log.verification_status || 'PENDING'}
                          </span>
                        </td>
                        <td style={{ padding: '0.85rem 1rem', textAlign: 'right', verticalAlign: 'top' }}>
                          <button
                            onClick={() => handleOpenVerify(log)}
                            style={{
                              background: isApproved ? '#059669' : '#2563eb',
                              color: '#fff',
                              border: 'none',
                              padding: '0.38rem 0.85rem',
                              borderRadius: '6px',
                              cursor: 'pointer',
                              fontSize: '0.8rem',
                              fontWeight: 700,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.35rem',
                              boxShadow: '0 1px 2px rgba(0,0,0,0.1)'
                            }}
                          >
                            <ShieldCheck size={14} /> Review & Verify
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
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0,0,0,0.5)',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          zIndex: 9999,
          padding: '1rem'
        }}>
          <div style={{
            background: 'var(--card-bg, #ffffff)',
            borderRadius: '14px',
            width: '100%',
            maxWidth: '650px',
            maxHeight: '90vh',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            boxShadow: '0 20px 25px -5px rgba(0,0,0,0.2)'
          }}>
            {/* Header */}
            <div style={{ padding: '1.25rem 1.5rem', background: '#1e293b', color: '#ffffff', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 700 }}>{executingChecklist.template.title}</h3>
                <div style={{ fontSize: '0.85rem', opacity: 0.85, marginTop: '0.2rem' }}>
                  {executingChecklist.template.frequency} • {getHumanPeriodLabel(executingChecklist.template.frequency, executingChecklist.currentPeriodKey)}
                </div>
              </div>
              <button
                onClick={() => setExecutingChecklist(null)}
                style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}
              >
                <X size={20} />
              </button>
            </div>

            {/* Questions Body */}
            <div style={{ padding: '1.5rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              {/* In-Modal Error Banner */}
              {executionError && (
                <div style={{
                  padding: '0.85rem 1rem',
                  background: '#fef2f2',
                  color: '#991b1b',
                  border: '1.5px solid #f87171',
                  borderRadius: '8px',
                  fontSize: '0.88rem',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '0.6rem'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                    <AlertTriangle size={20} style={{ flexShrink: 0, color: '#dc2626' }} />
                    <div style={{ fontWeight: 600 }}>{executionError}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setExecutionError('')}
                    style={{ background: 'none', border: 'none', color: '#991b1b', cursor: 'pointer', fontWeight: 'bold', fontSize: '1.2rem', padding: '0 4px', lineHeight: 1 }}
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
                    <div style={{
                      padding: '0.75rem 1rem',
                      background: '#f0fdf4',
                      color: '#166534',
                      border: '1.5px solid #86efac',
                      borderRadius: '8px',
                      fontSize: '0.85rem',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.6rem'
                    }}>
                      <Lock size={18} style={{ flexShrink: 0 }} />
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
                    <div style={{
                      padding: '0.85rem 1rem',
                      background: '#fef2f2',
                      color: '#991b1b',
                      border: '1.5px solid #f87171',
                      borderRadius: '8px',
                      fontSize: '0.88rem',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.6rem'
                    }}>
                      <AlertTriangle size={20} style={{ flexShrink: 0, color: '#dc2626' }} />
                      <div>
                        <strong>❌ Submission Window Expired (Missed):</strong> This checklist slot closed at <strong>{delayInfo.formattedExpire || 'Window End'}</strong>.
                        The buffer window has expired. Submissions are strictly locked and no longer accepted.
                      </div>
                    </div>
                  );
                }

                if (isLocked) {
                  return (
                    <div style={{
                      padding: '0.85rem 1rem',
                      background: '#f8fafc',
                      color: '#475569',
                      border: '1.5px solid #cbd5e1',
                      borderRadius: '8px',
                      fontSize: '0.88rem',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.6rem'
                    }}>
                      <Lock size={18} style={{ flexShrink: 0 }} />
                      <div>
                        <strong>🔒 Checklist Locked:</strong> This checklist slot opens at <strong>{delayInfo.formattedStart}</strong>.
                        You cannot submit before the scheduled slot time.
                      </div>
                    </div>
                  );
                }

                return (
                  <div style={{
                    padding: '0.75rem 1rem',
                    background: delayInfo.badgeStatus === 'DELAYED_OPEN' ? '#fef3c7' : '#f0fdf4',
                    color: delayInfo.badgeStatus === 'DELAYED_OPEN' ? '#92400e' : '#166534',
                    border: delayInfo.badgeStatus === 'DELAYED_OPEN' ? '1.5px solid #fde68a' : '1.5px solid #86efac',
                    borderRadius: '8px',
                    fontSize: '0.85rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.6rem'
                  }}>
                    <Clock size={16} style={{ flexShrink: 0, color: delayInfo.badgeStatus === 'DELAYED_OPEN' ? '#d97706' : '#16a34a' }} />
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
                      style={{
                        background: 'var(--bg-secondary, #f8fafc)',
                        border: '1px solid var(--border-color, #e2e8f0)',
                        borderRadius: '8px',
                        padding: '1rem',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.5rem'
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                        <label style={{ fontWeight: 600, fontSize: '0.95rem', color: 'var(--text-primary, #1e293b)' }}>
                          {idx + 1}. {item.title} {item.is_required && !isBlocked && <span style={{ color: '#ef4444' }}>*</span>}
                        </label>
                        <span style={{ fontSize: '0.75rem', background: '#e2e8f0', padding: '0.15rem 0.4rem', borderRadius: '4px', fontWeight: 600, color: '#475569' }}>
                          {CHECKLIST_ITEM_TYPES.find(t => t.id === item.type)?.label || item.type || 'Done / Not Done'}
                        </span>
                      </div>

                      {item.standard_guideline && (
                        <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-secondary, #64748b)', fontStyle: 'italic' }}>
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
                          <div style={{ display: 'flex', gap: '0.6rem', marginTop: '0.35rem', flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              disabled={isBlocked}
                              onClick={() => handleResponseChange(item.id, opt1Val)}
                              style={{
                                flex: 1,
                                minWidth: '130px',
                                padding: '0.6rem 0.85rem',
                                borderRadius: '8px',
                                fontWeight: 700,
                                fontSize: '0.88rem',
                                cursor: isBlocked ? 'not-allowed' : 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: '0.45rem',
                                transition: 'all 0.15s ease',
                                border: isOpt1Selected ? '2px solid #16a34a' : '1.5px solid #cbd5e1',
                                background: isOpt1Selected ? '#dcfce7' : '#ffffff',
                                color: isOpt1Selected ? '#15803d' : '#475569',
                                boxShadow: isOpt1Selected ? '0 2px 4px rgba(22, 163, 74, 0.15)' : 'none',
                                opacity: isBlocked && !isOpt1Selected ? 0.45 : 1
                              }}
                            >
                              <span>{icon1}</span> {opt1Label}
                            </button>

                            <button
                              type="button"
                              disabled={isBlocked}
                              onClick={() => handleResponseChange(item.id, opt2Val)}
                              style={{
                                flex: 1,
                                minWidth: '130px',
                                padding: '0.6rem 0.85rem',
                                borderRadius: '8px',
                                fontWeight: 700,
                                fontSize: '0.88rem',
                                cursor: isBlocked ? 'not-allowed' : 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: '0.45rem',
                                transition: 'all 0.15s ease',
                                border: isOpt2Selected ? '2px solid #dc2626' : '1.5px solid #cbd5e1',
                                background: isOpt2Selected ? '#fee2e2' : '#ffffff',
                                color: isOpt2Selected ? '#b91c1c' : '#475569',
                                boxShadow: isOpt2Selected ? '0 2px 4px rgba(220, 38, 38, 0.15)' : 'none',
                                opacity: isBlocked && !isOpt2Selected ? 0.45 : 1
                              }}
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
                          style={{
                            padding: '0.55rem',
                            borderRadius: '6px',
                            border: '1px solid var(--border-color, #cbd5e1)',
                            width: '100%',
                            fontSize: '0.9rem',
                            background: isBlocked ? '#f1f5f9' : '#fff',
                            cursor: isBlocked ? 'not-allowed' : 'text'
                          }}
                        />
                      )}

                      {(item.type === 'photo' || item.type === 'file') && (
                        <input
                          type="text"
                          disabled={isBlocked}
                          placeholder="Paste image / attachment link or notes..."
                          value={val || ''}
                          onChange={(e) => handleResponseChange(item.id, e.target.value)}
                          style={{
                            padding: '0.55rem',
                            borderRadius: '6px',
                            border: '1px solid var(--border-color, #cbd5e1)',
                            width: '100%',
                            fontSize: '0.9rem',
                            background: isBlocked ? '#f1f5f9' : '#fff',
                            cursor: isBlocked ? 'not-allowed' : 'text'
                          }}
                        />
                      )}

                      {item.type === 'text' && (
                        <textarea
                          disabled={isBlocked}
                          placeholder="Enter remarks or details..."
                          rows={2}
                          value={val || ''}
                          onChange={(e) => handleResponseChange(item.id, e.target.value)}
                          style={{
                            padding: '0.55rem',
                            borderRadius: '6px',
                            border: '1px solid var(--border-color, #cbd5e1)',
                            width: '100%',
                            fontSize: '0.9rem',
                            background: isBlocked ? '#f1f5f9' : '#fff',
                            cursor: isBlocked ? 'not-allowed' : 'text'
                          }}
                        />
                      )}
                    </div>
                  );
                });
              })()}

              {/* Overall Summary Notes */}
              <div>
                <label style={{ fontWeight: 600, fontSize: '0.9rem', display: 'block', marginBottom: '0.35rem' }}>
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
                  style={{
                    padding: '0.55rem',
                    borderRadius: '6px',
                    border: '1px solid var(--border-color, #cbd5e1)',
                    width: '100%',
                    fontSize: '0.9rem',
                    background: (executingChecklist.status === 'COMPLETED' || executingChecklist.submission?.status === 'COMPLETED' || executingChecklist.delayInfo?.isExpired || executingChecklist.delayInfo?.isBeforeStart) ? '#f1f5f9' : '#fff',
                    cursor: (executingChecklist.status === 'COMPLETED' || executingChecklist.submission?.status === 'COMPLETED' || executingChecklist.delayInfo?.isExpired || executingChecklist.delayInfo?.isBeforeStart) ? 'not-allowed' : 'text'
                  }}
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
                  <div style={{ padding: '1rem 1.5rem', background: 'var(--bg-secondary, #f8fafc)', borderTop: '1px solid var(--border-color, #e2e8f0)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '0.85rem', color: '#166534', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <CheckCircle2 size={16} /> Submission Recorded ({executingChecklist.submission?.items_completed_count || executingChecklist.items.length}/{executingChecklist.items.length} Items Done)
                    </span>
                    <button
                      onClick={() => setExecutingChecklist(null)}
                      style={{
                        background: '#3b82f6',
                        color: '#ffffff',
                        border: 'none',
                        padding: '0.55rem 1.5rem',
                        borderRadius: '8px',
                        cursor: 'pointer',
                        fontWeight: 600
                      }}
                    >
                      Close
                    </button>
                  </div>
                );
              }

              if (isExpired) {
                return (
                  <div style={{ padding: '1rem 1.5rem', background: '#fef2f2', borderTop: '1px solid #fecaca', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '0.85rem', color: '#991b1b', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <AlertTriangle size={16} /> Window Closed at {delayInfo.formattedExpire} (Missed)
                    </span>
                    <button
                      onClick={() => setExecutingChecklist(null)}
                      style={{
                        background: '#dc2626',
                        color: '#ffffff',
                        border: 'none',
                        padding: '0.55rem 1.5rem',
                        borderRadius: '8px',
                        cursor: 'pointer',
                        fontWeight: 600
                      }}
                    >
                      Close
                    </button>
                  </div>
                );
              }

              if (isLocked) {
                return (
                  <div style={{ padding: '1rem 1.5rem', background: 'var(--bg-secondary, #f8fafc)', borderTop: '1px solid var(--border-color, #e2e8f0)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '0.85rem', color: '#475569', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <Lock size={16} /> Locked until {delayInfo.formattedStart}
                    </span>
                    <button
                      onClick={() => setExecutingChecklist(null)}
                      style={{
                        background: '#64748b',
                        color: '#ffffff',
                        border: 'none',
                        padding: '0.55rem 1.5rem',
                        borderRadius: '8px',
                        cursor: 'pointer',
                        fontWeight: 600
                      }}
                    >
                      Close
                    </button>
                  </div>
                );
              }

              return (
                <div style={{ padding: '1rem 1.5rem', background: 'var(--bg-secondary, #f8fafc)', borderTop: '1px solid var(--border-color, #e2e8f0)', display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
                  <button
                    onClick={() => setExecutingChecklist(null)}
                    style={{
                      background: 'none',
                      border: '1px solid var(--border-color, #cbd5e1)',
                      padding: '0.55rem 1.25rem',
                      borderRadius: '8px',
                      cursor: 'pointer',
                      fontWeight: 600
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleSubmitExecution}
                    disabled={savingSubmission}
                    style={{
                      background: '#16a34a',
                      color: '#ffffff',
                      border: 'none',
                      padding: '0.55rem 1.5rem',
                      borderRadius: '8px',
                      cursor: 'pointer',
                      fontWeight: 600,
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.4rem'
                    }}
                  >
                    {savingSubmission ? <RefreshCw className="spin" size={16} /> : <Check size={16} />}
                    Submit & Complete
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
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0,0,0,0.5)',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          zIndex: 9999,
          padding: '1rem'
        }}>
          <div style={{
            background: 'var(--card-bg, #ffffff)',
            borderRadius: '14px',
            width: '100%',
            maxWidth: '750px',
            maxHeight: '92vh',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            boxShadow: '0 20px 25px -5px rgba(0,0,0,0.2)'
          }}>
            {/* Header */}
            <div style={{ padding: '1.25rem 1.5rem', background: '#0f172a', color: '#ffffff', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 700 }}>
                {editingTemplate ? 'Edit Checklist Template' : 'Create Recurring Checklist Template'}
              </h3>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                <span style={{ fontSize: '0.8rem', color: '#94a3b8' }}>Status:</span>
                <select
                  value={(templateForm.status || (templateForm.is_active ? 'ACTIVE' : 'INACTIVE')).toUpperCase()}
                  onChange={(e) => setTemplateForm(prev => ({
                    ...prev,
                    status: e.target.value,
                    is_active: e.target.value === 'ACTIVE'
                  }))}
                  style={{
                    background: (templateForm.status || 'ACTIVE') === 'ACTIVE' ? '#166534' : (templateForm.status || 'ACTIVE') === 'DRAFT' ? '#92400e' : '#991b1b',
                    color: '#ffffff',
                    border: '1px solid rgba(255,255,255,0.25)',
                    padding: '0.3rem 0.75rem',
                    borderRadius: '12px',
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    outline: 'none'
                  }}
                >
                  <option value="ACTIVE" style={{ background: '#0f172a', color: '#fff' }}>🟢 Active (Published)</option>
                  <option value="INACTIVE" style={{ background: '#0f172a', color: '#fff' }}>🔴 Inactive (Paused)</option>
                  <option value="DRAFT" style={{ background: '#0f172a', color: '#fff' }}>📝 Draft (Work in Progress)</option>
                </select>
                <button
                  onClick={() => setTemplateModalOpen(false)}
                  style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer', marginLeft: '0.25rem' }}
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            {/* Template Form Body */}
            <div style={{ padding: '1.5rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              {/* Row 1: Title & Department */}
              <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '1rem' }}>
                <div>
                  <label style={{ fontWeight: 600, fontSize: '0.85rem', display: 'block', marginBottom: '0.35rem' }}>
                    Checklist Title *
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Daily Store Opening & Cleanliness Audit"
                    value={templateForm.title}
                    onChange={(e) => setTemplateForm(prev => ({ ...prev, title: e.target.value }))}
                    style={{ padding: '0.6rem', borderRadius: '6px', border: '1px solid var(--border-color, #cbd5e1)', width: '100%' }}
                  />
                </div>

                <div>
                  <label style={{ fontWeight: 600, fontSize: '0.85rem', display: 'block', marginBottom: '0.35rem', color: 'var(--text-primary, #1e293b)' }}>
                    🏢 Target Department *
                  </label>
                  <select
                    value={templateForm.department || ''}
                    onChange={(e) => setTemplateForm(prev => ({ ...prev, department: e.target.value }))}
                    style={{
                      padding: '0.6rem',
                      borderRadius: '6px',
                      border: '1px solid var(--border-color, #cbd5e1)',
                      width: '100%',
                      background: 'var(--card-bg, #ffffff)',
                      color: 'var(--text-primary, #1e293b)',
                      fontSize: '0.9rem',
                      fontWeight: 600,
                      cursor: 'pointer'
                    }}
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
                <label style={{ fontWeight: 700, fontSize: '0.88rem', display: 'block', marginBottom: '0.4rem', color: 'var(--text-primary, #1e293b)' }}>
                  🔄 Recurrence Frequency *
                </label>
                <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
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
                        style={{
                          padding: '0.4rem 0.85rem',
                          borderRadius: '8px',
                          fontSize: '0.82rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                          border: isSelected ? `2px solid ${freq.badgeColor}` : '1px solid var(--border-color, #cbd5e1)',
                          background: isSelected ? `${freq.badgeColor}15` : 'var(--card-bg, #ffffff)',
                          color: isSelected ? freq.badgeColor : 'var(--text-secondary, #64748b)',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.35rem',
                          transition: 'all 0.15s ease'
                        }}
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
                <div style={{ background: '#f0f9ff', padding: '1rem', borderRadius: '10px', border: '1px solid #bae6fd', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                    <div>
                      <span style={{ fontWeight: 700, fontSize: '0.9rem', color: '#0369a1', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                        ☀️ Daily Repetition (1 Din Me Kitni Bar?)
                      </span>
                      <p style={{ fontSize: '0.78rem', color: '#0284c7', margin: 0 }}>
                        Select how many times per day this checklist must be performed and submitted.
                      </p>
                    </div>

                    <div style={{ display: 'flex', gap: '0.25rem', flexWrap: 'wrap', maxWidth: '650px' }}>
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
                            style={{
                              padding: '0.3rem 0.55rem',
                              borderRadius: '6px',
                              fontSize: '0.8rem',
                              fontWeight: 700,
                              cursor: 'pointer',
                              border: isChosen ? '2px solid #0284c7' : '1px solid #cbd5e1',
                              background: isChosen ? '#0284c7' : '#ffffff',
                              color: isChosen ? '#ffffff' : '#334155',
                              transition: 'all 0.15s ease'
                            }}
                          >
                            {count}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* If repetition == 1, show standard single Start / Cutoff Time picker */}
                  {(templateForm.daily_repetition_count || 1) === 1 && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap', marginTop: '0.2rem' }}>
                      <span style={{ fontSize: '0.85rem', fontWeight: 600, color: '#0369a1' }}>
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
                        style={{ padding: '0.4rem 0.65rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.85rem', fontWeight: 700 }}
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
                        style={{
                          padding: '0.35rem 0.65rem',
                          borderRadius: '6px',
                          border: '1px solid #0ea5e9',
                          background: '#ffffff',
                          color: '#0369a1',
                          fontSize: '0.76rem',
                          fontWeight: 700,
                          cursor: 'pointer'
                        }}
                        title={`Set window across full Office Shift (${officeShiftBounds.displayRange})`}
                      >
                        🏢 Full Shift ({officeShiftBounds.startTime} – {officeShiftBounds.endTime})
                      </button>
                    </div>
                  )}

                  {/* If repetition > 1, show individual slot cards */}
                  {(templateForm.daily_repetition_count || 1) > 1 && (
                    <div style={{ background: '#ffffff', borderRadius: '8px', padding: '0.75rem', border: '1px solid #e0f2fe', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                        <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#0369a1' }}>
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
                          style={{ background: 'none', border: 'none', color: '#0284c7', fontSize: '0.75rem', cursor: 'pointer', fontWeight: 600 }}
                        >
                          ⚡ Auto-distribute in Shift ({officeShiftBounds.startTime} - {officeShiftBounds.endTime})
                        </button>
                      </div>

                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '0.5rem' }}>
                        {(templateForm.daily_slots || []).map((slot, sIdx) => (
                          <div key={slot.slot_id || sIdx} style={{ background: '#f8fafc', padding: '0.5rem', borderRadius: '6px', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                              <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#475569' }}>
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
                                style={{ padding: '0.25rem 0.45rem', borderRadius: '4px', border: '1px solid #cbd5e1', fontSize: '0.8rem', fontWeight: 700 }}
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
                              style={{ padding: '0.3rem 0.5rem', borderRadius: '4px', border: '1px solid #cbd5e1', fontSize: '0.78rem' }}
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {templateForm.frequency === 'WEEKLY' && (
                <div style={{ background: '#f0fdf4', padding: '1rem', borderRadius: '10px', border: '1px solid #bbf7d0', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                  <span style={{ fontWeight: 700, fontSize: '0.9rem', color: '#166534' }}>
                    🗓️ Weekly Scheduling (Select Active Days & Cutoff Time)
                  </span>
                  <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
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
                          style={{
                            padding: '0.35rem 0.75rem',
                            borderRadius: '6px',
                            fontSize: '0.8rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                            border: isSelected ? '2px solid #16a34a' : '1px solid #cbd5e1',
                            background: isSelected ? '#16a34a' : '#ffffff',
                            color: isSelected ? '#ffffff' : '#334155'
                          }}
                        >
                          {dayName.slice(0, 3)}
                        </button>
                      );
                    })}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.25rem' }}>
                    <span style={{ fontSize: '0.82rem', fontWeight: 600, color: '#166534' }}>Weekly Cutoff Time:</span>
                    <input
                      type="time"
                      value={templateForm.due_time || '18:00'}
                      onChange={(e) => setTemplateForm(prev => ({ ...prev, due_time: e.target.value }))}
                      style={{ padding: '0.35rem 0.6rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.85rem', fontWeight: 700 }}
                    />
                  </div>
                </div>
              )}

              {templateForm.frequency === 'FORTNIGHTLY' && (
                <div style={{ background: '#faf5ff', padding: '1rem', borderRadius: '10px', border: '1px solid #e9d5ff', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  <span style={{ fontWeight: 700, fontSize: '0.9rem', color: '#6b21a8' }}>
                    🌓 15 Days (Fortnightly) Scheduling
                  </span>
                  <p style={{ fontSize: '0.8rem', color: '#7e22ce', margin: 0 }}>
                    This checklist triggers twice a month (Period 1: 1st - 15th, Period 2: 16th - Month End).
                  </p>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.25rem' }}>
                    <span style={{ fontSize: '0.82rem', fontWeight: 600, color: '#6b21a8' }}>Period Cutoff Time:</span>
                    <input
                      type="time"
                      value={templateForm.due_time || '18:00'}
                      onChange={(e) => setTemplateForm(prev => ({ ...prev, due_time: e.target.value }))}
                      style={{ padding: '0.35rem 0.6rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.85rem', fontWeight: 700 }}
                    />
                  </div>
                </div>
              )}

              {templateForm.frequency === 'MONTHLY' && (
                <div style={{ background: '#fffbeb', padding: '1rem', borderRadius: '10px', border: '1px solid #fde68a', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                  <span style={{ fontWeight: 700, fontSize: '0.9rem', color: '#b45309' }}>
                    📆 Monthly Scheduling (Select Target Date & Cutoff Time)
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <span style={{ fontSize: '0.82rem', fontWeight: 600, color: '#92400e' }}>Due on Day:</span>
                      <select
                        value={templateForm.day_of_month || 1}
                        onChange={(e) => setTemplateForm(prev => ({ ...prev, day_of_month: parseInt(e.target.value, 10) }))}
                        style={{ padding: '0.4rem 0.75rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontWeight: 700, fontSize: '0.85rem' }}
                      >
                        {Array.from({ length: 31 }, (_, i) => i + 1).map(day => (
                          <option key={day} value={day}>
                            {day}{day === 1 ? 'st' : day === 2 ? 'nd' : day === 3 ? 'rd' : 'th'} of every month
                          </option>
                        ))}
                      </select>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <span style={{ fontSize: '0.82rem', fontWeight: 600, color: '#92400e' }}>Cutoff Time:</span>
                      <input
                        type="time"
                        value={templateForm.due_time || '18:00'}
                        onChange={(e) => setTemplateForm(prev => ({ ...prev, due_time: e.target.value }))}
                        style={{ padding: '0.35rem 0.6rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.85rem', fontWeight: 700 }}
                      />
                    </div>
                  </div>
                </div>
              )}

              {templateForm.frequency === 'QUARTERLY' && (
                <div style={{ background: '#fdf2f8', padding: '1rem', borderRadius: '10px', border: '1px solid #fbcfe8', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                  <span style={{ fontWeight: 700, fontSize: '0.9rem', color: '#be185d' }}>
                    📊 Quarterly Scheduling (Every 3 Months)
                  </span>
                  <p style={{ fontSize: '0.8rem', color: '#9d174d', margin: 0 }}>
                    Triggers once every quarter (Q1: Jan-Mar, Q2: Apr-Jun, Q3: Jul-Sep, Q4: Oct-Dec). Select target month, due date & cutoff time:
                  </p>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', marginTop: '0.25rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <span style={{ fontSize: '0.82rem', fontWeight: 600, color: '#9d174d' }}>Quarter Month:</span>
                      <select
                        value={templateForm.quarter_month || 3}
                        onChange={(e) => setTemplateForm(prev => ({ ...prev, quarter_month: parseInt(e.target.value, 10) }))}
                        style={{ padding: '0.4rem 0.75rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontWeight: 700, fontSize: '0.85rem' }}
                      >
                        <option value={1}>1st Month (Jan / Apr / Jul / Oct)</option>
                        <option value={2}>2nd Month (Feb / May / Aug / Nov)</option>
                        <option value={3}>3rd Month / Quarter-End (Mar / Jun / Sep / Dec)</option>
                      </select>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <span style={{ fontSize: '0.82rem', fontWeight: 600, color: '#9d174d' }}>Due on Day:</span>
                      <select
                        value={templateForm.day_of_month || 1}
                        onChange={(e) => setTemplateForm(prev => ({ ...prev, day_of_month: parseInt(e.target.value, 10) }))}
                        style={{ padding: '0.4rem 0.75rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontWeight: 700, fontSize: '0.85rem' }}
                      >
                        {Array.from({ length: 31 }, (_, i) => i + 1).map(day => (
                          <option key={day} value={day}>
                            {day}{day === 1 ? 'st' : day === 2 ? 'nd' : day === 3 ? 'rd' : 'th'} of month
                          </option>
                        ))}
                      </select>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <span style={{ fontSize: '0.82rem', fontWeight: 600, color: '#9d174d' }}>Cutoff Time:</span>
                      <input
                        type="time"
                        value={templateForm.due_time || '18:00'}
                        onChange={(e) => setTemplateForm(prev => ({ ...prev, due_time: e.target.value }))}
                        style={{ padding: '0.35rem 0.6rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.85rem', fontWeight: 700 }}
                      />
                    </div>
                  </div>
                </div>
              )}

              {templateForm.frequency === 'HALF_YEARLY' && (
                <div style={{ background: '#ecfeff', padding: '1rem', borderRadius: '10px', border: '1px solid #a5f3fc', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                  <span style={{ fontWeight: 700, fontSize: '0.9rem', color: '#0e7490' }}>
                    🏢 6 Months (Half-Yearly) Scheduling
                  </span>
                  <p style={{ fontSize: '0.8rem', color: '#155e75', margin: 0 }}>
                    Triggers twice a year (1st Half: Jan-Jun, 2nd Half: Jul-Dec). Select target month, due date & cutoff time:
                  </p>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', marginTop: '0.25rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <span style={{ fontSize: '0.82rem', fontWeight: 600, color: '#155e75' }}>Half-Year Month:</span>
                      <select
                        value={templateForm.half_yearly_month || 6}
                        onChange={(e) => setTemplateForm(prev => ({ ...prev, half_yearly_month: parseInt(e.target.value, 10) }))}
                        style={{ padding: '0.4rem 0.75rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontWeight: 700, fontSize: '0.85rem' }}
                      >
                        <option value={1}>1st Month (January & July)</option>
                        <option value={2}>2nd Month (February & August)</option>
                        <option value={3}>3rd Month (March & September)</option>
                        <option value={4}>4th Month (April & October)</option>
                        <option value={5}>5th Month (May & November)</option>
                        <option value={6}>6th Month / Half-Year End (June & December)</option>
                      </select>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <span style={{ fontSize: '0.82rem', fontWeight: 600, color: '#155e75' }}>Due on Day:</span>
                      <select
                        value={templateForm.day_of_month || 1}
                        onChange={(e) => setTemplateForm(prev => ({ ...prev, day_of_month: parseInt(e.target.value, 10) }))}
                        style={{ padding: '0.4rem 0.75rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontWeight: 700, fontSize: '0.85rem' }}
                      >
                        {Array.from({ length: 31 }, (_, i) => i + 1).map(day => (
                          <option key={day} value={day}>
                            {day}{day === 1 ? 'st' : day === 2 ? 'nd' : day === 3 ? 'rd' : 'th'} of month
                          </option>
                        ))}
                      </select>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <span style={{ fontSize: '0.82rem', fontWeight: 600, color: '#155e75' }}>Cutoff Time:</span>
                      <input
                        type="time"
                        value={templateForm.due_time || '18:00'}
                        onChange={(e) => setTemplateForm(prev => ({ ...prev, due_time: e.target.value }))}
                        style={{ padding: '0.35rem 0.6rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.85rem', fontWeight: 700 }}
                      />
                    </div>
                  </div>
                </div>
              )}

              {templateForm.frequency === 'YEARLY' && (
                <div style={{ background: '#eef2ff', padding: '1rem', borderRadius: '10px', border: '1px solid #c7d2fe', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                  <span style={{ fontWeight: 700, fontSize: '0.9rem', color: '#4338ca' }}>
                    🏆 1 Year (Annual) Scheduling
                  </span>
                  <p style={{ fontSize: '0.8rem', color: '#3730a3', margin: 0 }}>
                    Triggers once every year. Select the target month, due date and cutoff time:
                  </p>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', marginTop: '0.25rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <span style={{ fontSize: '0.82rem', fontWeight: 600, color: '#3730a3' }}>Target Month:</span>
                      <select
                        value={templateForm.month_of_year || 12}
                        onChange={(e) => setTemplateForm(prev => ({ ...prev, month_of_year: parseInt(e.target.value, 10) }))}
                        style={{ padding: '0.4rem 0.75rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontWeight: 700, fontSize: '0.85rem' }}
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

                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <span style={{ fontSize: '0.82rem', fontWeight: 600, color: '#3730a3' }}>Due on Day:</span>
                      <select
                        value={templateForm.day_of_month || 1}
                        onChange={(e) => setTemplateForm(prev => ({ ...prev, day_of_month: parseInt(e.target.value, 10) }))}
                        style={{ padding: '0.4rem 0.75rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontWeight: 700, fontSize: '0.85rem' }}
                      >
                        {Array.from({ length: 31 }, (_, i) => i + 1).map(day => (
                          <option key={day} value={day}>
                            {day}{day === 1 ? 'st' : day === 2 ? 'nd' : day === 3 ? 'rd' : 'th'} of month
                          </option>
                        ))}
                      </select>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <span style={{ fontSize: '0.82rem', fontWeight: 600, color: '#3730a3' }}>Cutoff Time:</span>
                      <input
                        type="time"
                        value={templateForm.due_time || '18:00'}
                        onChange={(e) => setTemplateForm(prev => ({ ...prev, due_time: e.target.value }))}
                        style={{ padding: '0.35rem 0.6rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.85rem', fontWeight: 700 }}
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Sunday & Holiday Scheduling Rules */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                {/* Sunday Rule */}
                <div style={{ background: 'var(--bg-secondary, #f8fafc)', padding: '0.85rem', borderRadius: '10px', border: '1px solid var(--border-color, #e2e8f0)', display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                  <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-primary, #1e293b)' }}>
                    📅 Sunday Checklist Rule
                  </span>
                  <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary, #64748b)' }}>
                    Should this checklist be required on Sundays?
                  </span>
                  <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.2rem' }}>
                    <button
                      type="button"
                      onClick={() => setTemplateForm(prev => ({ ...prev, include_sundays: true }))}
                      style={{
                        flex: 1,
                        padding: '0.4rem',
                        borderRadius: '6px',
                        fontSize: '0.8rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        border: templateForm.include_sundays !== false ? '2px solid #16a34a' : '1px solid #cbd5e1',
                        background: templateForm.include_sundays !== false ? '#dcfce7' : '#ffffff',
                        color: templateForm.include_sundays !== false ? '#166534' : '#64748b'
                      }}
                    >
                      ✅ Yes (Include)
                    </button>
                    <button
                      type="button"
                      onClick={() => setTemplateForm(prev => ({ ...prev, include_sundays: false }))}
                      style={{
                        flex: 1,
                        padding: '0.4rem',
                        borderRadius: '6px',
                        fontSize: '0.8rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        border: templateForm.include_sundays === false ? '2px solid #dc2626' : '1px solid #cbd5e1',
                        background: templateForm.include_sundays === false ? '#fee2e2' : '#ffffff',
                        color: templateForm.include_sundays === false ? '#991b1b' : '#64748b'
                      }}
                    >
                      ❌ No (Skip Sundays)
                    </button>
                  </div>
                </div>

                {/* Holiday Rule */}
                <div style={{ background: 'var(--bg-secondary, #f8fafc)', padding: '0.85rem', borderRadius: '10px', border: '1px solid var(--border-color, #e2e8f0)', display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                  <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-primary, #1e293b)' }}>
                    🎉 Public / Company Holidays Rule
                  </span>
                  <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary, #64748b)' }}>
                    Should this checklist run on national & company holidays?
                  </span>
                  <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.2rem' }}>
                    <button
                      type="button"
                      onClick={() => setTemplateForm(prev => ({ ...prev, include_holidays: true }))}
                      style={{
                        flex: 1,
                        padding: '0.4rem',
                        borderRadius: '6px',
                        fontSize: '0.8rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        border: templateForm.include_holidays === true ? '2px solid #16a34a' : '1px solid #cbd5e1',
                        background: templateForm.include_holidays === true ? '#dcfce7' : '#ffffff',
                        color: templateForm.include_holidays === true ? '#166534' : '#64748b'
                      }}
                    >
                      ✅ Yes (Include)
                    </button>
                    <button
                      type="button"
                      onClick={() => setTemplateForm(prev => ({ ...prev, include_holidays: false }))}
                      style={{
                        flex: 1,
                        padding: '0.4rem',
                        borderRadius: '6px',
                        fontSize: '0.8rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        border: templateForm.include_holidays !== true ? '2px solid #dc2626' : '1px solid #cbd5e1',
                        background: templateForm.include_holidays !== true ? '#fee2e2' : '#ffffff',
                        color: templateForm.include_holidays !== true ? '#991b1b' : '#64748b'
                      }}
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

                // Smart fit helper: calculate max buffer remaining inside shift when rep==1
                const canFitEndMinutes = activeWindowMode === 'AFTER_START' && firstWin && firstWin.anchorMins >= officeShiftBounds.startMins && firstWin.anchorMins < officeShiftBounds.endMins
                  ? (officeShiftBounds.endMins - firstWin.anchorMins)
                  : null;

                return (
                  <div style={{ background: 'var(--bg-secondary, #f8fafc)', padding: '0.85rem', borderRadius: '10px', border: '1px solid var(--border-color, #e2e8f0)', display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.4rem' }}>
                      <div>
                        <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-primary, #1e293b)', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                          ⏳ Submission Window Buffer Time (Checklist kitni der tak khuli rahegi?)
                        </span>
                        <span style={{ fontSize: '0.76rem', color: 'var(--text-secondary, #64748b)' }}>
                          {activeWindowMode === 'BEFORE_CUTOFF'
                            ? 'Cutoff time se itne minutes pehle checklist unlock hogi aur exact Cutoff par close hogi.'
                            : 'Slot time par checklist unlock hogi aur Buffer time ke baad Expired / Missed mark ho jayegi.'}
                        </span>
                      </div>
                      <span style={{
                        fontSize: '0.72rem',
                        fontWeight: 700,
                        background: '#e0f2fe',
                        color: '#0369a1',
                        border: '1px solid #bae6fd',
                        padding: '0.2rem 0.55rem',
                        borderRadius: '6px'
                      }}>
                        🏢 Office Shift: {officeShiftBounds.displayRange} ({officeShiftBounds.durationMins}m)
                      </span>
                    </div>

                    {/* Window Timing Mode Selector (Start Time + Buffer vs Buffer Before Cutoff) */}
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.45rem' }}>
                      <button
                        type="button"
                        onClick={() => setTemplateForm(prev => ({ ...prev, window_mode: 'AFTER_START' }))}
                        style={{
                          textAlign: 'left',
                          padding: '0.45rem 0.7rem',
                          borderRadius: '8px',
                          cursor: 'pointer',
                          border: activeWindowMode !== 'BEFORE_CUTOFF' ? '2px solid #2563eb' : '1px solid #cbd5e1',
                          background: activeWindowMode !== 'BEFORE_CUTOFF' ? '#eff6ff' : '#ffffff',
                          color: activeWindowMode !== 'BEFORE_CUTOFF' ? '#1e3a8a' : '#475569'
                        }}
                      >
                        <div style={{ fontSize: '0.78rem', fontWeight: 800 }}>🟢 Opens At Slot Time (Standard)</div>
                        <div style={{ fontSize: '0.7rem', opacity: 0.85 }}>Time par khulegi ➔ + Buffer par close hogi</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setTemplateForm(prev => ({ ...prev, window_mode: 'BEFORE_CUTOFF' }))}
                        style={{
                          textAlign: 'left',
                          padding: '0.45rem 0.7rem',
                          borderRadius: '8px',
                          cursor: 'pointer',
                          border: activeWindowMode === 'BEFORE_CUTOFF' ? '2px solid #7c3aed' : '1px solid #cbd5e1',
                          background: activeWindowMode === 'BEFORE_CUTOFF' ? '#f5f3ff' : '#ffffff',
                          color: activeWindowMode === 'BEFORE_CUTOFF' ? '#4c1d95' : '#475569'
                        }}
                      >
                        <div style={{ fontSize: '0.78rem', fontWeight: 800 }}>🏁 Complete Before Cutoff</div>
                        <div style={{ fontSize: '0.7rem', opacity: 0.85 }}>Cutoff se pehle khuli rahegi ➔ Cutoff par close</div>
                      </button>
                    </div>

                    {/* Preset Buffer Buttons (15m to 8 Hours) */}
                    <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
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
                            style={{
                              padding: '0.35rem 0.7rem',
                              borderRadius: '6px',
                              fontSize: '0.78rem',
                              fontWeight: 700,
                              cursor: 'pointer',
                              border: isSelected ? '2px solid #2563eb' : '1px solid #cbd5e1',
                              background: isSelected ? '#eff6ff' : '#ffffff',
                              color: isSelected ? '#1d4ed8' : '#475569'
                            }}
                          >
                            {buf.label}
                          </button>
                        );
                      })}
                    </div>

                    {/* Custom Minutes Input Row + Full Shift Button */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', paddingTop: '0.2rem' }}>
                      <label htmlFor="custom_buffer_minutes_input" style={{ fontSize: '0.78rem', fontWeight: 700, color: '#334155' }}>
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
                        style={{
                          width: '105px',
                          padding: '0.35rem 0.55rem',
                          borderRadius: '6px',
                          border: validCustomBuf ? '1.5px solid #2563eb' : '1.5px solid #dc2626',
                          fontSize: '0.82rem',
                          fontWeight: 700,
                          background: '#ffffff'
                        }}
                      />
                      <span style={{ fontSize: '0.75rem', fontWeight: 700, color: validCustomBuf ? '#0f766e' : '#dc2626' }}>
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
                        style={{
                          marginLeft: 'auto',
                          padding: '0.3rem 0.6rem',
                          borderRadius: '6px',
                          border: '1px solid #99f6e4',
                          background: '#f0fdfa',
                          color: '#0f766e',
                          fontSize: '0.74rem',
                          fontWeight: 700,
                          cursor: 'pointer'
                        }}
                        title={`Set buffer to full ${officeShiftBounds.durationMins} mins (${officeShiftBounds.displayRange})`}
                      >
                        ⚡ Use Full Shift ({officeShiftBounds.durationMins}m)
                      </button>
                    </div>

                    {/* Office Shift Guard Checkbox & Live Window Preview */}
                    <div style={{
                      background: (templateForm.enforce_office_hours && (anyOutsideShift || anyMidnight) && !isNonDailyAfterStart) ? '#fef2f2' : '#ffffff',
                      border: (templateForm.enforce_office_hours && (anyOutsideShift || anyMidnight) && !isNonDailyAfterStart) ? '1.5px solid #fca5a5' : '1px solid #e2e8f0',
                      borderRadius: '8px',
                      padding: '0.65rem 0.75rem',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.45rem'
                    }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
                        <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#0f172a' }}>
                          {isNonDailyAfterStart ? (
                            <span style={{ color: '#0369a1' }}>
                              ℹ️ Weekly/Monthly Note: Checklist Cutoff Day par 12:00 AM se {firstWin?.closeStr || templateForm.due_time} tak open rehti hai. X ghante pehle open rakhne ke liye "🏁 Complete Before Cutoff" chunein.
                            </span>
                          ) : (
                            <span>
                              🕒 Live Window Preview:{' '}
                              {computedWindows.length === 1 ? (
                                <strong style={{ color: (anyOutsideShift && templateForm.enforce_office_hours) ? '#dc2626' : '#15803d' }}>
                                  {firstWin.openStr} ➔ {firstWin.closeStr} ({formatDurationHuman(previewBuf * 60000)})
                                </strong>
                              ) : (
                                <strong style={{ color: (anyOutsideShift && templateForm.enforce_office_hours) ? '#dc2626' : '#15803d' }}>
                                  {computedWindows.slice(0, 3).map((w, i) => `#${i + 1}: ${w.openStr}–${w.closeStr}`).join(' | ')}
                                  {computedWindows.length > 3 ? ` (+${computedWindows.length - 3} more)` : ''}
                                </strong>
                              )}
                            </span>
                          )}
                        </div>

                        <label style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.74rem', fontWeight: 700, color: '#334155', cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={Boolean(templateForm.enforce_office_hours)}
                            onChange={(e) => setTemplateForm(prev => ({ ...prev, enforce_office_hours: e.target.checked }))}
                            style={{ cursor: 'pointer', accentColor: '#2563eb' }}
                          />
                          Keep inside Office Shift ({officeShiftBounds.startTime}–{officeShiftBounds.endTime})
                        </label>
                      </div>

                      {/* Shift / Midnight / Overlap Warnings + 1-Click Auto Fix */}
                      {!isNonDailyAfterStart && (anyOutsideShift || anyMidnight) && (
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.45rem', fontSize: '0.75rem', color: templateForm.enforce_office_hours ? '#991b1b' : '#92400e' }}>
                          <span>
                            {anyMidnight
                              ? `⚠️ Window midnight cross kar rahi hai (Next Day/Prev Day) aur Office Shift (${officeShiftBounds.displayRange}) ke bahar hai.`
                              : `⚠️ Window Office Shift (${officeShiftBounds.displayRange}) ke bahar jaa rahi hai.`}
                          </span>
                          {(templateForm.daily_repetition_count || 1) === 1 && (
                            <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                              {canFitEndMinutes && canFitEndMinutes >= 1 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCustomBufferInput(String(canFitEndMinutes));
                                    setTemplateForm(prev => ({ ...prev, buffer_minutes: canFitEndMinutes }));
                                  }}
                                  style={{
                                    padding: '0.22rem 0.55rem',
                                    borderRadius: '5px',
                                    border: '1px solid #2563eb',
                                    background: '#eff6ff',
                                    color: '#1d4ed8',
                                    fontSize: '0.72rem',
                                    fontWeight: 700,
                                    cursor: 'pointer'
                                  }}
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
                                  style={{
                                    padding: '0.22rem 0.55rem',
                                    borderRadius: '5px',
                                    border: '1px solid #7c3aed',
                                    background: '#f5f3ff',
                                    color: '#5b21b6',
                                    fontSize: '0.72rem',
                                    fontWeight: 700,
                                    cursor: 'pointer'
                                  }}
                                >
                                  🏁 Switch to Cutoff {officeShiftBounds.endTime}
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {hasSlotOverlap && (
                        <div style={{ fontSize: '0.74rem', color: '#92400e', background: '#fffbeb', padding: '0.3rem 0.5rem', borderRadius: '5px', border: '1px solid #fde68a', fontWeight: 600 }}>
                          ⚠️ Multi-Slot Overlap: Buffer ({previewBuf}m) 2 slots ke gap se zyada hai — ek slot close hone se pehle agla slot open ho jayega.
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* Delayed / Late Submission Setting Toggle */}
              <div style={{
                background: templateForm.allow_delayed_submission ? '#fef3c7' : 'var(--bg-secondary, #f8fafc)',
                padding: '0.85rem',
                borderRadius: '10px',
                border: templateForm.allow_delayed_submission ? '1.5px solid #fde68a' : '1px solid var(--border-color, #e2e8f0)',
                display: 'flex',
                alignItems: 'flex-start',
                gap: '0.75rem',
                transition: 'all 0.2s ease'
              }}>
                <input
                  type="checkbox"
                  id="allow_delayed_submission_toggle"
                  checked={Boolean(templateForm.allow_delayed_submission)}
                  onChange={(e) => setTemplateForm(prev => ({ ...prev, allow_delayed_submission: e.target.checked }))}
                  style={{ width: '18px', height: '18px', marginTop: '0.15rem', cursor: 'pointer', accentColor: '#d97706' }}
                />
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', cursor: 'pointer' }}>
                  <label htmlFor="allow_delayed_submission_toggle" style={{ fontSize: '0.88rem', fontWeight: 700, color: templateForm.allow_delayed_submission ? '#92400e' : 'var(--text-primary, #1e293b)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                    <span>⚠️ Allow Late / Delayed Submissions (Delay Submission Option)</span>
                  </label>
                  <span style={{ fontSize: '0.78rem', color: templateForm.allow_delayed_submission ? '#78350f' : 'var(--text-secondary, #64748b)' }}>
                    {templateForm.allow_delayed_submission
                      ? '✓ Enabled: Buffer time khatam hone ke baad bhi checklist submit ki ja sakegi (Dashboard me "Completed Late / Delayed" tag ke sath record hogi).'
                      : '✗ Disabled (Strict Window): Buffer time cross hone par slot lock ho jayega aur "Expired / Missed" mark ho jayega.'}
                  </span>
                </div>
              </div>

              {/* Row 3: Assignment Target Selector (Single, Multi, All Staff) */}
              <div style={{ background: 'var(--bg-secondary, #f8fafc)', padding: '0.85rem', borderRadius: '10px', border: '1px solid var(--border-color, #e2e8f0)', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <label style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--text-primary, #1e293b)' }}>
                    Assign Checklist To:
                  </label>
                  <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => setTemplateForm(prev => ({
                        ...prev,
                        assignment_mode: 'SINGLE',
                        assigned_type: 'EMPLOYEE',
                        completion_mode: 'INDIVIDUAL',
                        assigned_employee_email: (prev.assigned_employee_email || '').split(',')[0] || userEmail || ''
                      }))}
                      style={{
                        padding: '0.35rem 0.75rem',
                        borderRadius: '6px',
                        fontSize: '0.8rem',
                        fontWeight: 600,
                        cursor: 'pointer',
                        border: templateForm.assignment_mode === 'SINGLE' ? '1.5px solid #3b82f6' : '1px solid #cbd5e1',
                        background: templateForm.assignment_mode === 'SINGLE' ? '#eff6ff' : '#ffffff',
                        color: templateForm.assignment_mode === 'SINGLE' ? '#1d4ed8' : '#64748b'
                      }}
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
                      style={{
                        padding: '0.35rem 0.75rem',
                        borderRadius: '6px',
                        fontSize: '0.8rem',
                        fontWeight: 600,
                        cursor: 'pointer',
                        border: templateForm.assignment_mode === 'MULTI' ? '1.5px solid #3b82f6' : '1px solid #cbd5e1',
                        background: templateForm.assignment_mode === 'MULTI' ? '#eff6ff' : '#ffffff',
                        color: templateForm.assignment_mode === 'MULTI' ? '#1d4ed8' : '#64748b'
                      }}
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
                      style={{
                        padding: '0.35rem 0.75rem',
                        borderRadius: '6px',
                        fontSize: '0.8rem',
                        fontWeight: 600,
                        cursor: 'pointer',
                        border: templateForm.assignment_mode === 'ALL' ? '1.5px solid #8b5cf6' : '1px solid #cbd5e1',
                        background: templateForm.assignment_mode === 'ALL' ? '#f5f3ff' : '#ffffff',
                        color: templateForm.assignment_mode === 'ALL' ? '#6d28d9' : '#64748b'
                      }}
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
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary, #64748b)', marginTop: '4px' }}>
                      ℹ️ This checklist will appear only in this selected employee's personal dashboard.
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
                  <div style={{ padding: '0.6rem 0.85rem', background: '#f5f3ff', border: '1px solid #ddd6fe', borderRadius: '8px', fontSize: '0.85rem', color: '#6d28d9', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <span>🏢</span>
                    <span><strong>Company-Wide Assignment:</strong> Every employee in the company is included in this checklist schedule.</span>
                  </div>
                )}

                {(templateForm.assignment_mode === 'MULTI' || templateForm.assignment_mode === 'ALL') && (
                  <div style={{
                    background: templateForm.completion_mode === 'ANY_ONE' ? '#f0fdfa' : '#eff6ff',
                    border: templateForm.completion_mode === 'ANY_ONE' ? '1.5px solid #5eead4' : '1px solid #bfdbfe',
                    borderRadius: '8px',
                    padding: '0.75rem',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.5rem'
                  }}>
                    <div style={{ fontSize: '0.82rem', fontWeight: 800, color: templateForm.completion_mode === 'ANY_ONE' ? '#0f766e' : '#1e40af', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                      <span>🎯 Completion Rule (Group me kaise complete ho?)</span>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.5rem' }}>
                      <button
                        type="button"
                        onClick={() => setTemplateForm(prev => ({ ...prev, completion_mode: 'INDIVIDUAL' }))}
                        style={{
                          textAlign: 'left',
                          padding: '0.55rem 0.75rem',
                          borderRadius: '8px',
                          cursor: 'pointer',
                          border: templateForm.completion_mode !== 'ANY_ONE' ? '2px solid #2563eb' : '1px solid #cbd5e1',
                          background: templateForm.completion_mode !== 'ANY_ONE' ? '#ffffff' : 'rgba(255,255,255,0.7)',
                          color: templateForm.completion_mode !== 'ANY_ONE' ? '#1e3a8a' : '#475569'
                        }}
                      >
                        <div style={{ fontSize: '0.8rem', fontWeight: 800 }}>🔒 Everyone Separately (Default)</div>
                        <div style={{ fontSize: '0.72rem', opacity: 0.85, marginTop: '0.15rem' }}>
                          Har selected employee ko apni-apni checklist alag se submit karni hogi.
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setTemplateForm(prev => ({ ...prev, completion_mode: 'ANY_ONE' }))}
                        style={{
                          textAlign: 'left',
                          padding: '0.55rem 0.75rem',
                          borderRadius: '8px',
                          cursor: 'pointer',
                          border: templateForm.completion_mode === 'ANY_ONE' ? '2px solid #0d9488' : '1px solid #cbd5e1',
                          background: templateForm.completion_mode === 'ANY_ONE' ? '#ffffff' : 'rgba(255,255,255,0.7)',
                          color: templateForm.completion_mode === 'ANY_ONE' ? '#134e4a' : '#475569'
                        }}
                      >
                        <div style={{ fontSize: '0.8rem', fontWeight: 800 }}>🤝 Anyone Completes = Done for All</div>
                        <div style={{ fontSize: '0.72rem', opacity: 0.85, marginTop: '0.15rem' }}>
                          Assigned logon me se koi 1 bhi complete karega to sabke liye complete ho jayegi.
                        </div>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Items / Questions Builder */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                  <label style={{ fontWeight: 700, fontSize: '0.95rem' }}>
                    Checklist Questions / Sub-items ({templateForm.items.length})
                  </label>
                  <button
                    onClick={handleAddItemToTemplate}
                    style={{
                      background: '#f1f5f9',
                      border: '1px solid #cbd5e1',
                      padding: '0.35rem 0.75rem',
                      borderRadius: '6px',
                      cursor: 'pointer',
                      fontSize: '0.8rem',
                      fontWeight: 600,
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.3rem'
                    }}
                  >
                    <Plus size={14} /> Add Item
                  </button>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                  {templateForm.items.map((item, idx) => (
                    <div
                      key={item.id || idx}
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '2fr 1fr auto auto',
                        gap: '0.75rem',
                        alignItems: 'center',
                        background: 'var(--bg-secondary, #f8fafc)',
                        padding: '0.75rem',
                        borderRadius: '8px',
                        border: '1px solid var(--border-color, #e2e8f0)'
                      }}
                    >
                      <input
                        type="text"
                        placeholder={`Question / Step #${idx + 1}...`}
                        value={item.title}
                        onChange={(e) => handleUpdateTemplateItem(idx, 'title', e.target.value)}
                        style={{ padding: '0.5rem', borderRadius: '6px', border: '1px solid #cbd5e1', width: '100%' }}
                      />

                      <select
                        value={item.type || 'done_not_done'}
                        onChange={(e) => handleUpdateTemplateItem(idx, 'type', e.target.value)}
                        style={{ padding: '0.5rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontWeight: 500, fontSize: '0.85rem' }}
                      >
                        {CHECKLIST_ITEM_TYPES.map(t => (
                          <option key={t.id} value={t.id}>{t.label}</option>
                        ))}
                      </select>

                      <label style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.8rem', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={item.is_required}
                          onChange={(e) => handleUpdateTemplateItem(idx, 'is_required', e.target.checked)}
                        />
                        Required
                      </label>

                      <button
                        onClick={() => handleRemoveTemplateItem(idx)}
                        style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer' }}
                        title="Remove question"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Footer */}
            <div style={{ padding: '1rem 1.5rem', background: 'var(--bg-secondary, #f8fafc)', borderTop: '1px solid var(--border-color, #e2e8f0)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
              <button
                type="button"
                onClick={() => setTemplateModalOpen(false)}
                style={{
                  background: 'none',
                  border: '1px solid var(--border-color, #cbd5e1)',
                  padding: '0.55rem 1.25rem',
                  borderRadius: '8px',
                  cursor: 'pointer',
                  fontWeight: 600
                }}
              >
                Cancel
              </button>

              <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => handleSaveTemplate('DRAFT')}
                  style={{
                    background: '#fef3c7',
                    color: '#92400e',
                    border: '1px solid #fcd34d',
                    padding: '0.55rem 1.15rem',
                    borderRadius: '8px',
                    cursor: 'pointer',
                    fontWeight: 600
                  }}
                  title="Save as work-in-progress draft without assigning"
                >
                  📝 Save as Draft
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveTemplate('INACTIVE')}
                  style={{
                    background: '#fee2e2',
                    color: '#991b1b',
                    border: '1px solid #fca5a5',
                    padding: '0.55rem 1.15rem',
                    borderRadius: '8px',
                    cursor: 'pointer',
                    fontWeight: 600
                  }}
                  title="Save but keep paused/inactive"
                >
                  🔴 Save as Inactive
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveTemplate('ACTIVE')}
                  style={{
                    background: '#22c55e',
                    color: '#ffffff',
                    border: 'none',
                    padding: '0.55rem 1.4rem',
                    borderRadius: '8px',
                    cursor: 'pointer',
                    fontWeight: 600,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.4rem'
                  }}
                >
                  <Check size={16} /> 🟢 Publish & Activate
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
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0,0,0,0.5)',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          zIndex: 9999,
          padding: '1rem'
        }}>
          <div style={{
            background: 'var(--card-bg, #ffffff)',
            borderRadius: '14px',
            width: '100%',
            maxWidth: '550px',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            boxShadow: '0 20px 25px -5px rgba(0,0,0,0.2)'
          }}>
            <div style={{ padding: '1.25rem 1.5rem', background: '#1e293b', color: '#ffffff', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700 }}>Review Checklist Submission</h3>
              <button onClick={() => setVerifyModalOpen(false)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}>
                <X size={20} />
              </button>
            </div>

            <div style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary, #64748b)' }}>Employee:</span>
                <div style={{ fontWeight: 600 }}>{verifyingSubmission.employee_name} ({verifyingSubmission.employee_email})</div>
              </div>

              <div>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary, #64748b)' }}>Checklist:</span>
                <div style={{ fontWeight: 600 }}>{verifyingSubmission.template_title} ({verifyingSubmission.frequency})</div>
              </div>

              {verifyingSubmission.responses && Object.keys(verifyingSubmission.responses).length > 0 && (
                <div>
                  <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary, #64748b)', fontWeight: 600, display: 'block', marginBottom: '0.4rem' }}>
                    Item Responses ({Object.keys(verifyingSubmission.responses).length}):
                  </span>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', maxHeight: '180px', overflowY: 'auto', background: 'var(--bg-secondary, #f8fafc)', padding: '0.6rem', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                    {Object.entries(verifyingSubmission.responses).map(([k, v], idx) => {
                      let displayVal = String(v);
                      let badgeBg = '#f1f5f9';
                      let badgeColor = '#334155';

                      if (v === 'DONE' || v === true || v === 'true' || v === 'WORKING' || v === 'UPDATED' || v === 'COMPLETED' || v === 'YES') {
                        badgeBg = '#dcfce7';
                        badgeColor = '#15803d';
                        displayVal = v === 'WORKING' ? '🟢 Working' : v === 'UPDATED' ? '✅ Updated' : v === 'COMPLETED' ? '✅ Completed' : '✅ Done';
                      } else if (v === 'NOT_DONE' || v === false || v === 'false' || v === 'NOT_WORKING' || v === 'NOT_UPDATED' || v === 'NOT_COMPLETED' || v === 'NO') {
                        badgeBg = '#fee2e2';
                        badgeColor = '#b91c1c';
                        displayVal = v === 'NOT_WORKING' ? '🔴 Not Working' : v === 'NOT_UPDATED' ? '❌ Not Updated' : v === 'NOT_COMPLETED' ? '❌ Not Completed' : '❌ Not Done';
                      }

                      return (
                        <div key={k} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.82rem', padding: '0.25rem 0.4rem', borderBottom: '1px solid #e2e8f0' }}>
                          <span style={{ color: '#475569' }}>Item #{idx + 1}</span>
                          <span style={{ background: badgeBg, color: badgeColor, fontWeight: 700, padding: '0.15rem 0.5rem', borderRadius: '6px' }}>
                            {displayVal}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary, #64748b)' }}>Employee Submission Notes:</span>
                <div style={{ background: 'var(--bg-secondary, #f8fafc)', padding: '0.6rem', borderRadius: '6px', fontSize: '0.85rem' }}>
                  {verifyingSubmission.submission_notes || 'No remarks submitted.'}
                </div>
              </div>

              <div>
                <label style={{ fontWeight: 600, fontSize: '0.85rem', display: 'block', marginBottom: '0.35rem' }}>
                  Manager Remarks / Feedback:
                </label>
                <textarea
                  placeholder="Approved / Notes..."
                  rows={2}
                  value={verifyRemarks}
                  onChange={(e) => setVerifyRemarks(e.target.value)}
                  style={{ padding: '0.55rem', borderRadius: '6px', border: '1px solid #cbd5e1', width: '100%' }}
                />
              </div>
            </div>

            <div style={{ padding: '1rem 1.5rem', background: 'var(--bg-secondary, #f8fafc)', borderTop: '1px solid var(--border-color, #e2e8f0)', display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
              <button
                onClick={() => handleSaveVerification('REVISION_REQUESTED')}
                style={{
                  background: '#ef4444',
                  color: '#fff',
                  border: 'none',
                  padding: '0.55rem 1.2rem',
                  borderRadius: '8px',
                  cursor: 'pointer',
                  fontWeight: 600
                }}
              >
                Request Revision
              </button>
              <button
                onClick={() => handleSaveVerification('APPROVED')}
                style={{
                  background: '#22c55e',
                  color: '#fff',
                  border: 'none',
                  padding: '0.55rem 1.5rem',
                  borderRadius: '8px',
                  cursor: 'pointer',
                  fontWeight: 600
                }}
              >
                Approve & Sign Off
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
