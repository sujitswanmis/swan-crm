'use client';

import { SettingsGrid } from './Integrations/IntegrationTable';
import MobileTableView, { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Monitor, LogOut, Search, Calendar, History, ShieldOff, RefreshCw, Smartphone, Laptop, Clock, ShieldCheck, CheckCircle2, AlertCircle, Sliders, Activity, Download, FileSpreadsheet, Check, UserCheck, Coffee, Briefcase, Award, Users, UserX, X, Utensils, Droplets, ChevronRight, ChevronDown, Plus, Trash2, Edit3, Timer, ArrowRight, AlertTriangle, Sparkles, TrendingUp, Info } from 'lucide-react';
import { forceLogoutSession, forceLogoutAllOtherSessions } from '@/app/actions/audit';
import { getSessionSecuritySettings, saveSessionSecuritySettings, getEmployeeDailyActivitySummary } from '@/app/actions/sessionSettings';
import { createClient } from '@/utils/supabase/client';
import DateRangePicker, { computeDateRange } from '@/components/common/DateRangePicker';
import { ExecutiveKpiCard } from '@/components/common/ExecutiveKpiCard';
import { ExportSplitButton, useDataPowers } from '@/components/common/TableDataActions';
import UniversalFilterBar from '@/components/common/UniversalFilterBar';
import { crmConfirm } from '@/components/common/GlobalAlertDialog';

function parseDeviceInfo(deviceStr = '') {
  if (!deviceStr) return { os: 'Unknown OS', browser: 'Web Browser', icon: '🌐', label: 'Web Browser' };
  const d = deviceStr.toLowerCase();

  let os = 'Windows';
  let icon = '🖥️';
  if (d.includes('android')) {
    os = 'Android';
    icon = '📱';
  } else if (d.includes('iphone') || d.includes('ipad') || d.includes('ios')) {
    os = 'iOS';
    icon = '📱';
  } else if (d.includes('macintosh') || d.includes('mac os')) {
    os = 'macOS';
    icon = '🍎';
  } else if (d.includes('linux')) {
    os = 'Linux';
    icon = '🐧';
  }

  let browser = 'Chrome';
  if (d.includes('edg/')) {
    browser = 'Edge';
  } else if (d.includes('chrome') && !d.includes('edg/')) {
    browser = 'Chrome';
  } else if (d.includes('safari') && !d.includes('chrome')) {
    browser = 'Safari';
  } else if (d.includes('firefox')) {
    browser = 'Firefox';
  } else if (d.includes('opera') || d.includes('opr/')) {
    browser = 'Opera';
  }

  return {
    os,
    browser,
    icon,
    label: `${browser} on ${os}`,
    raw: deviceStr
  };
}

function isBreakMatchingRule(breakItemOrType, rule) {
  if (!rule) return false;
  const breakTypeStr = typeof breakItemOrType === 'string' ? breakItemOrType : (breakItemOrType?.type || '');
  if (!breakTypeStr) return false;
  
  const bt = breakTypeStr.trim().toLowerCase();
  const rl = (rule.label || '').trim().toLowerCase();
  const rid = (rule.id || '').trim().toLowerCase();

  if (bt === rl || bt === rid) return true;

  const normBt = bt.replace(/\s+/g, ' ');
  const normRl = rl.replace(/\s+/g, ' ');

  if (normBt === normRl) return true;

  if (normRl.includes('tea') || normRl.includes('coffee')) {
    return normBt.includes('tea') || normBt.includes('coffee');
  }
  if (normRl.includes('lunch')) {
    return normBt.includes('lunch');
  }
  if (normRl.includes('washroom') || normRl.includes('restroom') || normRl.includes('toilet')) {
    return normBt.includes('washroom') || normBt.includes('restroom') || normBt.includes('toilet');
  }
  if (normRl.includes('breakfast')) {
    return normBt.includes('breakfast');
  }
  if (normRl.includes('snacks') || normRl.includes('snack')) {
    return normBt.includes('snacks') || normBt.includes('snack');
  }
  if (normRl.includes('water') || normRl.includes('hydration')) {
    return normBt.includes('water') || normBt.includes('hydration');
  }
  if (normRl.includes('rest') || normRl.includes('short break')) {
    return normBt.includes('rest') || normBt.includes('short break');
  }
  if (normRl.includes('meeting') || normRl.includes('discussion')) {
    return normBt.includes('meeting') || normBt.includes('discussion');
  }

  if (normRl && normBt.includes(normRl)) return true;

  return false;
}

function getInitialSessionTab() {
  if (typeof window === 'undefined') return 'report';
  const params = new URLSearchParams(window.location.search);
  const tabParam = params.get('sessionTab') || params.get('tab') || params.get('subtab') || params.get('view');
  if (!tabParam) return 'report';
  const t = tabParam.toLowerCase();
  if (['report', 'breakdown', 'live', 'inactivity', 'breaks'].includes(t)) return t;
  if (t === 'work_report' || t === 'daily_report' || t === 'work-report' || t === 'daily') return 'report';
  if (t === 'break_breakdown' || t === 'break_usage' || t === 'employee_breaks' || t === 'break') return 'breakdown';
  if (t === 'active_sessions' || t === 'live_sessions' || t === 'active' || t === 'sessions') return 'live';
  if (t === 'inactivity_rules' || t === 'idle_rules' || t === 'timeout' || t === 'rules') return 'inactivity';
  if (t === 'break_rules' || t === 'custom_breaks' || t === 'custom_rules' || t === 'custom') return 'breaks';
  return 'report';
}

export default function ActiveSessionsConfig({ userCompany = '' }) {
  const { canExport } = useDataPowers();
  const [dailyView, setDailyView] = useTableViewPreference('Settings/ActiveSessionsConfig-1');
  const [breakdownView, setBreakdownView] = useTableViewPreference('Settings/ActiveSessionsConfig-2');
  const [logView, setLogView] = useTableViewPreference('Settings/ActiveSessionsConfig-3');
  const [sessionsView, setSessionsView] = useTableViewPreference('Settings/ActiveSessionsConfig-4');
  const [activeTab, setActiveTab] = useState(getInitialSessionTab);

  const handleTabChange = (newTab) => {
    setActiveTab(newTab);
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      params.set('setting', 'sessions');
      params.set('sessionTab', newTab);
      window.history.pushState(null, '', `${window.location.pathname}?${params.toString()}`);
    }
  };

  useEffect(() => {
    const handlePopState = () => {
      const currentTab = getInitialSessionTab();
      if (currentTab && currentTab !== activeTab) {
        setActiveTab(currentTab);
      }
    };

    const handleExternalChange = (e) => {
      if (e.detail && ['report', 'breakdown', 'live', 'inactivity', 'breaks'].includes(e.detail)) {
        setActiveTab(e.detail);
      }
    };

    window.addEventListener('popstate', handlePopState);
    window.addEventListener('session_subtab_change', handleExternalChange);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('session_subtab_change', handleExternalChange);
    };
  }, [activeTab]);

  // Sessions State
  const [allSessions, setAllSessions] = useState([]);
  const [filteredActive, setFilteredActive] = useState([]);
  const [filteredInactive, setFilteredInactive] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);

  // Date Range Filter State
  const [datePreset, setDatePreset] = useState('today');
  const [startDate, setStartDate] = useState(() => computeDateRange('today').startDate);
  const [endDate, setEndDate] = useState(() => computeDateRange('today').endDate);
  const [customStartDate, setCustomStartDate] = useState(() => computeDateRange('today').startDate);
  const [customEndDate, setCustomEndDate] = useState(() => computeDateRange('today').endDate);
  const [showCustomDateModal, setShowCustomDateModal] = useState(false);

  const [dailyEmployees, setDailyEmployees] = useState([]);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportFilterStatus, setReportFilterStatus] = useState('all'); // 'all' | 'present' | 'completed' | 'absent'
  const [reportSearchQuery, setReportSearchQuery] = useState('');

  // Break Detail Modal State
  const [selectedEmployeeBreaks, setSelectedEmployeeBreaks] = useState(null);

  // Settings State
  const [settings, setSettings] = useState({
    inactivityTimeoutMinutes: 60,
    enableAutoLogout: true,
    showTimerInHeader: true,
    warningSeconds: 60,
    idleThresholdSeconds: 60,
    dailyWorkTargetHours: 9,
    dailyLunchBreakMinutes: 30,
    breakRules: []
  });
  const [isCustomTimeout, setIsCustomTimeout] = useState(false);
  const [customTimeoutInput, setCustomTimeoutInput] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsSuccessMsg, setSettingsSuccessMsg] = useState(null);

  // New Custom Break Form State in Tab 3
  const [showAddBreakModal, setShowAddBreakModal] = useState(false);
  const [openEmojiPickerIdx, setOpenEmojiPickerIdx] = useState(null);
  const [newBreakForm, setNewBreakForm] = useState({
    label: '',
    icon: '☕',
    defaultMins: 15
  });

  // Filters for Live Sessions tab
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Filters for Break Breakdown Tab
  const [breakdownSearchQuery, setBreakdownSearchQuery] = useState('');
  const [breakdownFilter, setBreakdownFilter] = useState('all'); // 'all' | 'with_breaks' | 'over_quota'

  // Date Preset Handler
  const handleDatePresetChange = (newPreset) => {
    if (newPreset === 'custom') {
      setShowCustomDateModal(true);
      return;
    }
    setDatePreset(newPreset);
    const { startDate: s, endDate: e } = computeDateRange(newPreset);
    setStartDate(s);
    setEndDate(e);
    setCustomStartDate(s);
    setCustomEndDate(e);
  };

  const handleApplyCustomDateRange = () => {
    if (!customStartDate || !customEndDate) {
      alert('Please select both Start Date and End Date');
      return;
    }
    if (customStartDate > customEndDate) {
      alert('Start Date cannot be after End Date');
      return;
    }
    setDatePreset('custom');
    setStartDate(customStartDate);
    setEndDate(customEndDate);
    setShowCustomDateModal(false);
  };

  // 1. Fetch Admin Session Security Settings
  const fetchSettings = useCallback(async () => {
    try {
      const res = await getSessionSecuritySettings();
      if (res?.success && res?.settings) {
        setSettings(res.settings);
        const standardPresets = [5, 15, 30, 45, 60, 120];
        if (!standardPresets.includes(res.settings.inactivityTimeoutMinutes)) {
          setIsCustomTimeout(true);
          setCustomTimeoutInput(String(res.settings.inactivityTimeoutMinutes));
        } else {
          setIsCustomTimeout(false);
        }
      }
    } catch (err) {
      console.error('Error fetching session settings:', err);
    }
  }, []);

  // 2. Fetch Daily / Period Shift Report
  const fetchDailyReport = useCallback(async (startToFetch = startDate, endToFetch = endDate) => {
    setReportLoading(true);
    try {
      const res = await getEmployeeDailyActivitySummary(startToFetch, endToFetch, userCompany);
      if (res?.success && res?.employees) {
        setDailyEmployees(res.employees);
      } else {
        setDailyEmployees([]);
      }
    } catch (err) {
      console.error('Error fetching daily report:', err);
    } finally {
      setReportLoading(false);
    }
  }, [startDate, endDate, userCompany]);

  // 3. Fetch Live User Sessions
  const fetchSessions = useCallback(async (isManualRefresh = false) => {
    try {
      if (isManualRefresh) setRefreshing(true);
      else setLoading(true);

      const supabase = createClient();
      
      const { data: userRoles } = await supabase
        .from('user_roles')
        .select('user_id, email, emp_name, company');
        
      const userMap = {};
      const SWAN_COMPANIES = ['nsmlr', 'nstlp', 'nstl', 'new swan group', 'swan agro', 'nse-1', 'nse-2', 'nse-6', 'nscpl', 'nsacpl'];
      const reqLower = String(userCompany || '').toLowerCase().trim();
      const isSwanRequester = !userCompany || userCompany === 'All' || SWAN_COMPANIES.includes(reqLower);

      const allowedUserIds = new Set();
      const allowedEmails = new Set();

      (userRoles || []).forEach(u => {
        const uComp = String(u.company || '').toLowerCase().trim();
        const matchesCompany = isSwanRequester ? (SWAN_COMPANIES.includes(uComp) || !uComp) : (uComp === reqLower);
        if (matchesCompany) {
          if (u.user_id) allowedUserIds.add(u.user_id);
          if (u.email) allowedEmails.add(u.email.toLowerCase());
        }
        if (u.user_id && u.emp_name) userMap[u.user_id] = u.emp_name;
        if (u.email && u.emp_name) userMap[u.email.toLowerCase()] = u.emp_name;
      });

      let query = supabase
        .from('user_sessions')
        .select('*')
        .order('last_active', { ascending: false });
        
      if (dateFrom) {
        query = query.gte('last_active', new Date(dateFrom).toISOString());
      }
      if (dateTo) {
        const endOfDay = new Date(dateTo);
        endOfDay.setHours(23, 59, 59, 999);
        query = query.lte('last_active', endOfDay.toISOString());
      }

      query = query.limit(500);
      const { data: sessionsData, error: sessionErr } = await query;

      if (sessionErr) throw new Error('Session DB Error: ' + sessionErr.message);

      if (sessionsData) {
        const now = Date.now();
        const THIRTY_MINUTES_MS = 30 * 60 * 1000;

        const filteredByTenant = (userCompany && userCompany !== 'All')
          ? sessionsData.filter(s => (s.user_id && allowedUserIds.has(s.user_id)) || (s.email && allowedEmails.has(s.email.toLowerCase())))
          : sessionsData;

        const formattedSessions = filteredByTenant.map(s => {
          let resolvedName = s.emp_name;
          if (!resolvedName || resolvedName === 'System User') {
            if (s.user_id && userMap[s.user_id]) resolvedName = userMap[s.user_id];
            else if (s.email && userMap[s.email.toLowerCase()]) resolvedName = userMap[s.email.toLowerCase()];
            else if (s.email) resolvedName = s.email.split('@')[0];
            else resolvedName = 'System User';
          }

          const lastActiveDate = new Date(s.last_active);
          const isWithin30Mins = (now - lastActiveDate.getTime()) < THIRTY_MINUTES_MS;
          const isActive = s.is_active === true && isWithin30Mins;
          const parsedDevice = parseDeviceInfo(s.device);

          return {
            id: s.id,
            user: resolvedName,
            email: s.email,
            deviceObj: parsedDevice,
            ip: s.ip_address || 'Logged via Web App',
            lastActive: lastActiveDate.toLocaleString('en-IN', {
              day: '2-digit', month: '2-digit', year: 'numeric',
              hour: '2-digit', minute: '2-digit', second: '2-digit',
              hour12: true
            }),
            lastActiveRaw: lastActiveDate,
            isActive,
            liveStatus: isActive ? 'working' : 'offline',
            current: false
          };
        });
        
        const { data: { user } } = await supabase.auth.getUser();
        if (user) {
          const mySession = formattedSessions.find(s => s.email === user.email && s.isActive);
          if (mySession) mySession.current = true;
        }
        
        setAllSessions(formattedSessions);
      }
    } catch (e) {
      console.error(e);
      setError(e.message || String(e));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [dateFrom, dateTo, userCompany]);

  useEffect(() => {
    fetchSettings();
  }, [fetchSettings]);

  useEffect(() => {
    if (activeTab === 'live') {
      fetchSessions();
      const timer = setInterval(() => fetchSessions(false), 20000);
      return () => clearInterval(timer);
    }
  }, [activeTab, fetchSessions, userCompany]);

  useEffect(() => {
    if (activeTab === 'report' || activeTab === 'breakdown') {
      fetchDailyReport(startDate, endDate);
    }
  }, [startDate, endDate, activeTab, fetchDailyReport, userCompany]);

  useEffect(() => {
    let filtered = allSessions;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      filtered = filtered.filter(s => 
        (s.user && s.user.toLowerCase().includes(q)) || 
        (s.email && s.email.toLowerCase().includes(q)) || 
        (s.deviceObj?.label && s.deviceObj.label.toLowerCase().includes(q)) ||
        (s.ip && s.ip.toLowerCase().includes(q))
      );
    }
    
    setFilteredActive(filtered.filter(s => s.isActive));
    setFilteredInactive(filtered.filter(s => !s.isActive));
  }, [searchQuery, allSessions]);

  const handleForceLogout = async (sessionId) => {
    if (!(await crmConfirm('Are you sure you want to terminate this user session? The user will be instantly logged out.'))) return;
    try {
      const res = await forceLogoutSession(sessionId);
      if (res?.success) {
        setAllSessions(prev => prev.filter(s => s.id !== sessionId));
      } else {
        alert(res?.error || 'Failed to logout session');
      }
    } catch (e) {
      alert(e.message || 'Error executing force logout');
    }
  };

  const handleForceLogoutAllOthers = async () => {
    if (!(await crmConfirm('Are you sure you want to terminate all other active user sessions?'))) return;
    try {
      const res = await forceLogoutAllOtherSessions();
      if (res?.success) {
        setAllSessions(prev => prev.filter(s => s.current));
      } else {
        alert(res?.error || 'Failed to logout all other sessions');
      }
    } catch (e) {
      alert(e.message || 'Error executing force logout');
    }
  };

  const handleForceLogoutAll = handleForceLogoutAllOthers;

  // Break Types Editor Handlers in Tab 3
  const handleUpdateBreakRule = (idx, field, value) => {
    const updated = [...(settings.breakRules || [])];
    updated[idx] = { ...updated[idx], [field]: value };
    setSettings(prev => ({ ...prev, breakRules: updated }));
  };

  const handleDeleteBreakRule = async (idx) => {
    if (!(await crmConfirm('Are you sure you want to delete this break type?'))) return;
    const updated = (settings.breakRules || []).filter((_, i) => i !== idx);
    setSettings(prev => ({ ...prev, breakRules: updated }));
  };

  const handleAddBreakRule = () => {
    if (!newBreakForm.label.trim()) {
      alert('Please enter a Break Name');
      return;
    }
    const newId = `custom_${Date.now()}`;
    const newRule = {
      id: newId,
      label: newBreakForm.label.trim(),
      icon: newBreakForm.icon || '☕',
      defaultMins: Math.max(1, Number(newBreakForm.defaultMins) || 15),
      maxPerDay: newBreakForm.maxPerDay !== undefined && newBreakForm.maxPerDay !== '' ? Number(newBreakForm.maxPerDay) : 2,
      enabled: true
    };
    setSettings(prev => ({
      ...prev,
      breakRules: [...(prev.breakRules || []), newRule]
    }));
    setNewBreakForm({ label: '', icon: '☕', defaultMins: 15, maxPerDay: 2 });
    setShowAddBreakModal(false);
  };

  // Save Settings Handler
  const handleSaveSettings = async () => {
    setSavingSettings(true);
    setSettingsSuccessMsg(null);
    setError(null);

    let finalTimeout = settings.inactivityTimeoutMinutes;
    if (isCustomTimeout) {
      const parsedCustom = parseInt(customTimeoutInput, 10);
      if (isNaN(parsedCustom) || parsedCustom < 1) {
        setError('Please enter a valid custom timeout in minutes (minimum 1 minute).');
        setSavingSettings(false);
        return;
      }
      finalTimeout = parsedCustom;
    }

    const payload = {
      ...settings,
      inactivityTimeoutMinutes: finalTimeout
    };

    const res = await saveSessionSecuritySettings(payload);
    setSavingSettings(false);

    if (res?.success) {
      setSettings(res.settings);
      setSettingsSuccessMsg(`✅ Break rules & session settings saved! All agents will immediately see updated break options.`);
      window.dispatchEvent(new Event('session_config_updated'));
      setTimeout(() => setSettingsSuccessMsg(null), 5000);
    } else {
      setError(res?.error || 'Failed to save session settings');
    }
  };

  // Filtered Daily Employees
  const filteredDailyEmployees = useMemo(() => {
    return dailyEmployees.filter(emp => {
      if (reportFilterStatus === 'present' && !emp.hasActivityToday) return false;
      if (reportFilterStatus === 'absent' && emp.hasActivityToday) return false;
      if (reportFilterStatus === 'completed' && !emp.isTargetMet) return false;

      if (reportSearchQuery.trim()) {
        const q = reportSearchQuery.toLowerCase();
        const matchName = (emp.empName || '').toLowerCase().includes(q);
        const matchEmail = (emp.email || '').toLowerCase().includes(q);
        const matchDept = (emp.department || '').toLowerCase().includes(q);
        const matchDesig = (emp.designation || '').toLowerCase().includes(q);
        const matchEmpId = (emp.empId || '').toLowerCase().includes(q);
        return matchName || matchEmail || matchDept || matchDesig || matchEmpId;
      }
      return true;
    });
  }, [dailyEmployees, reportFilterStatus, reportSearchQuery]);

  // Export 9.0h Daily Report CSV Handler
  const handleExportCSV = () => {
    if (!canExport) return;
    if (!filteredDailyEmployees || filteredDailyEmployees.length === 0) {
      alert('No employee shift activity records found to export for this date range.');
      return;
    }

    const dateRangeLabel = startDate === endDate ? startDate : `${startDate} to ${endDate}`;
    const dateFileLabel = startDate === endDate ? startDate : `${startDate}_to_${endDate}`;

    const headers = [
      'Report Period',
      'Employee ID',
      'Employee Name',
      'Department',
      'Designation',
      'Official Email',
      'Check-In Time (First Log)',
      'Last Active Time',
      'Total Shift Span (In to Last)',
      'Active Screen Work Time',
      'Lunch / Break Time',
      'Total Breaks Count',
      'Target Met',
      'Completion %',
      'Shift Evaluation Status'
    ];

    const rows = filteredDailyEmployees.map(emp => [
      `"${dateRangeLabel}"`,
      `"${emp.empId || ''}"`,
      `"${emp.empName || ''}"`,
      `"${emp.department || ''}"`,
      `"${emp.designation || ''}"`,
      `"${emp.email || ''}"`,
      `"${emp.firstSeenFormatted || ''}"`,
      `"${emp.lastSeenFormatted || ''}"`,
      `"${emp.shiftSpanFormatted || emp.totalDurationFormatted || ''}"`,
      `"${emp.activeDurationFormatted || ''}"`,
      `"${emp.idleDurationFormatted || ''}"`,
      `"${emp.breakCount || 0} Breaks"`,
      `"${emp.isTargetMet ? 'YES (Target Completed)' : 'NO'}"`,
      `"${emp.workProgressPercent || 0}%"`,
      `"${emp.isTargetMet ? 'Full Shift (Target Met)' : (emp.liveStatus === 'working' ? 'In Progress' : (emp.hasActivityToday ? 'Shortfall' : 'Not Logged In / Absent'))}"`
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,\uFEFF' + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Swan_CRM_9Hour_Work_Report_${dateFileLabel}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Export 9.0h Daily Report Excel (.xlsx) Handler
  const handleExportExcel = async () => {
    if (!canExport) return;
    if (!filteredDailyEmployees || filteredDailyEmployees.length === 0) {
      alert('No employee shift activity records found to export for this date range.');
      return;
    }
    const dateRangeLabel = startDate === endDate ? startDate : `${startDate} to ${endDate}`;
    const dateFileLabel = startDate === endDate ? startDate : `${startDate}_to_${endDate}`;
    const ExcelJS = (await import('exceljs')).default;
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Shift Work Report', { views: [{ state: 'frozen', ySplit: 1 }] });
    sheet.columns = [
      { header: 'Report Period', key: 'period', width: 22 },
      { header: 'Employee ID', key: 'empId', width: 14 },
      { header: 'Employee Name', key: 'empName', width: 24 },
      { header: 'Department', key: 'department', width: 20 },
      { header: 'Designation', key: 'designation', width: 20 },
      { header: 'Official Email', key: 'email', width: 28 },
      { header: 'Check-In Time (First Log)', key: 'firstSeen', width: 20 },
      { header: 'Last Active Time', key: 'lastSeen', width: 20 },
      { header: 'Total Shift Span (In to Last)', key: 'shiftSpan', width: 22 },
      { header: 'Active Screen Work Time', key: 'activeTime', width: 20 },
      { header: 'Lunch / Break Time', key: 'idleTime', width: 18 },
      { header: 'Total Breaks Count', key: 'breakCount', width: 18 },
      { header: 'Target Met', key: 'targetMet', width: 22 },
      { header: 'Completion %', key: 'completion', width: 14 },
      { header: 'Shift Evaluation Status', key: 'status', width: 24 }
    ];
    const headerRow = sheet.getRow(1);
    headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
    headerRow.height = 24;
    filteredDailyEmployees.forEach(emp => {
      sheet.addRow({
        period: dateRangeLabel,
        empId: emp.empId || '',
        empName: emp.empName || '',
        department: emp.department || '',
        designation: emp.designation || '',
        email: emp.email || '',
        firstSeen: emp.firstSeenFormatted || '',
        lastSeen: emp.lastSeenFormatted || '',
        shiftSpan: emp.shiftSpanFormatted || emp.totalDurationFormatted || '',
        activeTime: emp.activeDurationFormatted || '',
        idleTime: emp.idleDurationFormatted || '',
        breakCount: `${emp.breakCount || 0} Breaks`,
        targetMet: emp.isTargetMet ? 'YES (Target Completed)' : 'NO',
        completion: `${emp.workProgressPercent || 0}%`,
        status: emp.isTargetMet ? 'Full Shift (Target Met)' : (emp.liveStatus === 'working' ? 'In Progress' : (emp.hasActivityToday ? 'Shortfall' : 'Not Logged In / Absent'))
      });
    });
    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `Swan_CRM_9Hour_Work_Report_${dateFileLabel}.xlsx`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Export Breakdown CSV Handler
  const handleExportBreakdownCSV = () => {
    if (!canExport) return;
    if (!dailyEmployees || dailyEmployees.length === 0) {
      alert('No employee activity data available to export.');
      return;
    }

    const dateRangeLabel = startDate === endDate ? startDate : `${startDate} to ${endDate}`;
    const dateFileLabel = startDate === endDate ? startDate : `${startDate}_to_${endDate}`;

    const breakRulesList = (settings.breakRules && settings.breakRules.length > 0)
      ? settings.breakRules.filter(b => b.enabled !== false)
      : [
          { id: 'tea', label: 'Tea / Coffee Break' },
          { id: 'lunch', label: 'Lunch Break' },
          { id: 'washroom', label: 'Washroom Break' },
          { id: 'water', label: 'Drinking Water' },
          { id: 'rest', label: 'Rest / Short Break' },
          { id: 'meeting', label: 'Meeting' },
          { id: 'smoking', label: 'Smoking' }
        ];

    const headers = [
      'Employee ID',
      'Employee Name',
      'Email',
      'Department',
      'Designation',
      'Period',
      'Total Breaks Count',
      'Total Break Duration',
      'Policy Adherence',
      ...breakRulesList.map(r => `${r.label} (Count)`),
      ...breakRulesList.map(r => `${r.label} (Duration)`)
    ];

    const formatSec = (sec) => {
      const m = Math.floor(sec / 60);
      const s = sec % 60;
      if (m === 0) return `${s}s`;
      if (s === 0) return `${m}m`;
      return `${m}m ${s < 10 ? '0' : ''}${s}s`;
    };

    const rows = dailyEmployees.map(emp => {
      const breaks = emp.breaks || [];
      const totalBreakSec = breaks.reduce((acc, b) => acc + (b.durationSeconds || 0), 0);
      
      const counts = breakRulesList.map(r => {
        return breaks.filter(b => isBreakMatchingRule(b, r)).length;
      });

      const durations = breakRulesList.map(r => {
        const sec = breaks.filter(b => isBreakMatchingRule(b, r)).reduce((acc, b) => acc + (b.durationSeconds || 0), 0);
        return formatSec(sec);
      });

      return [
        `"${emp.empId || ''}"`,
        `"${emp.empName || ''}"`,
        `"${emp.email || ''}"`,
        `"${emp.department || 'Operations'}"`,
        `"${emp.designation || 'Staff'}"`,
        `"${dateRangeLabel}"`,
        breaks.length,
        `"${formatSec(totalBreakSec)}"`,
        breaks.length === 0 ? '"No Breaks Taken"' : '"Completed"',
        ...counts,
        ...durations.map(d => `"${d}"`)
      ].join(',');
    });

    const csvContent = 'data:text/csv;charset=utf-8,\uFEFF' + [headers.join(','), ...rows].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Swan_CRM_Break_Breakdown_${dateFileLabel}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Export Breakdown Excel (.xlsx) Handler
  const handleExportBreakdownExcel = async () => {
    if (!canExport) return;
    if (!dailyEmployees || dailyEmployees.length === 0) {
      alert('No employee activity data available to export.');
      return;
    }
    const dateRangeLabel = startDate === endDate ? startDate : `${startDate} to ${endDate}`;
    const dateFileLabel = startDate === endDate ? startDate : `${startDate}_to_${endDate}`;
    const breakRulesList = (settings.breakRules && settings.breakRules.length > 0)
      ? settings.breakRules.filter(b => b.enabled !== false)
      : [
          { id: 'tea', label: 'Tea / Coffee Break' },
          { id: 'lunch', label: 'Lunch Break' },
          { id: 'washroom', label: 'Washroom Break' },
          { id: 'water', label: 'Drinking Water' },
          { id: 'rest', label: 'Rest / Short Break' },
          { id: 'meeting', label: 'Meeting' },
          { id: 'smoking', label: 'Smoking' }
        ];
    const formatSec = (sec) => {
      const m = Math.floor(sec / 60);
      const s = sec % 60;
      if (m === 0) return `${s}s`;
      if (s === 0) return `${m}m`;
      return `${m}m ${s < 10 ? '0' : ''}${s}s`;
    };
    const ExcelJS = (await import('exceljs')).default;
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Break Breakdown', { views: [{ state: 'frozen', ySplit: 1 }] });
    const headers = [
      'Employee ID', 'Employee Name', 'Email', 'Department', 'Designation', 'Period',
      'Total Breaks Count', 'Total Break Duration', 'Policy Adherence',
      ...breakRulesList.map(r => `${r.label} (Count)`),
      ...breakRulesList.map(r => `${r.label} (Duration)`)
    ];
    sheet.addRow(headers);
    const headerRow = sheet.getRow(1);
    headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
    headerRow.height = 24;
    dailyEmployees.forEach(emp => {
      const breaks = emp.breaks || [];
      const totalBreakSec = breaks.reduce((acc, b) => acc + (b.durationSeconds || 0), 0);
      const counts = breakRulesList.map(r => breaks.filter(b => isBreakMatchingRule(b, r)).length);
      const durations = breakRulesList.map(r => {
        const sec = breaks.filter(b => isBreakMatchingRule(b, r)).reduce((acc, b) => acc + (b.durationSeconds || 0), 0);
        return formatSec(sec);
      });
      sheet.addRow([
        emp.empId || '', emp.empName || '', emp.email || '', emp.department || 'Operations', emp.designation || 'Staff',
        dateRangeLabel, breaks.length, formatSec(totalBreakSec), breaks.length === 0 ? 'No Breaks Taken' : 'Completed',
        ...counts, ...durations
      ]);
    });
    sheet.columns.forEach((col, i) => { col.width = i < 6 ? 20 : 16; });
    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `Swan_CRM_Break_Breakdown_${dateFileLabel}.xlsx`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Filtered Breakdown Employees
  const filteredBreakdownEmployees = useMemo(() => {
    return dailyEmployees.filter(emp => {
      const breaks = emp.breaks || [];
      const hasBreaks = breaks.length > 0;
      
      // Check if any quota or limit exceeded
      let isOverQuota = false;
      const activeRules = (settings.breakRules && settings.breakRules.length > 0)
        ? settings.breakRules
        : [
            { id: 'tea', label: 'Tea / Coffee Break', maxPerDay: 2 },
            { id: 'lunch', label: 'Lunch Break', maxPerDay: 1 },
            { id: 'washroom', label: 'Washroom Break', maxPerDay: 4 },
            { id: 'water', label: 'Drinking Water', maxPerDay: 4 },
            { id: 'rest', label: 'Rest / Short Break', maxPerDay: 1 },
            { id: 'custom_1787827858042', label: 'Breakfast', maxPerDay: 1 },
            { id: 'custom_1787827866658', label: 'Snacks', maxPerDay: 2 }
          ];

      activeRules.forEach(rule => {
        const maxLimit = rule.maxPerDay !== undefined ? Number(rule.maxPerDay) : 2;
        const count = breaks.filter(b => isBreakMatchingRule(b, rule)).length;
        if (maxLimit > 0 && count > maxLimit) {
          isOverQuota = true;
        }
      });

      if ((breakdownFilter === 'with_breaks' || breakdownFilter === 'took_breaks') && !hasBreaks) return false;
      if ((breakdownFilter === 'over_quota' || breakdownFilter === 'violations') && !isOverQuota) return false;

      if (breakdownSearchQuery.trim()) {
        const q = breakdownSearchQuery.toLowerCase();
        const matchName = (emp.empName || '').toLowerCase().includes(q);
        const matchEmail = (emp.email || '').toLowerCase().includes(q);
        const matchDept = (emp.department || '').toLowerCase().includes(q);
        const matchDesig = (emp.designation || '').toLowerCase().includes(q);
        const matchEmpId = (emp.empId || '').toLowerCase().includes(q);
        return matchName || matchEmail || matchDept || matchDesig || matchEmpId;
      }
      return true;
    });
  }, [dailyEmployees, breakdownFilter, breakdownSearchQuery, settings.breakRules]);

  // Breakdown KPIs
  const totalCompanyBreaksCount = useMemo(() => {
    return dailyEmployees.reduce((acc, e) => acc + (e.breaks?.length || 0), 0);
  }, [dailyEmployees]);

  const totalCompanyBreakDurationSec = useMemo(() => {
    return dailyEmployees.reduce((acc, e) => {
      const sum = (e.breaks || []).reduce((bAcc, b) => bAcc + (b.durationSeconds || 0), 0);
      return acc + sum;
    }, 0);
  }, [dailyEmployees]);

  const employeesWithBreaksCount = useMemo(() => {
    return dailyEmployees.filter(e => (e.breaks?.length || 0) > 0).length;
  }, [dailyEmployees]);

  const totalCompanyViolationsCount = useMemo(() => {
    let violations = 0;
    const activeRules = (settings.breakRules && settings.breakRules.length > 0)
      ? settings.breakRules
      : [
          { id: 'tea', label: 'Tea / Coffee Break', maxPerDay: 2 },
          { id: 'lunch', label: 'Lunch Break', maxPerDay: 1 },
          { id: 'washroom', label: 'Washroom Break', maxPerDay: 4 },
          { id: 'water', label: 'Drinking Water', maxPerDay: 4 },
          { id: 'rest', label: 'Rest / Short Break', maxPerDay: 1 },
          { id: 'custom_1787827858042', label: 'Breakfast', maxPerDay: 1 },
          { id: 'custom_1787827866658', label: 'Snacks', maxPerDay: 2 }
        ];

    dailyEmployees.forEach(e => {
      const breaks = e.breaks || [];
      activeRules.forEach(rule => {
        const maxLimit = rule.maxPerDay !== undefined ? Number(rule.maxPerDay) : 2;
        const count = breaks.filter(b => isBreakMatchingRule(b, rule)).length;
        if (maxLimit > 0 && count > maxLimit) violations++;
      });
    });
    return violations;
  }, [dailyEmployees, settings.breakRules]);

  // Report KPIs
  const totalRosterCount = dailyEmployees.length;
  const presentCount = dailyEmployees.filter(e => e.hasActivityToday).length;
  const absentCount = totalRosterCount - presentCount;
  const targetCompletedCount = dailyEmployees.filter(e => e.isTargetMet).length;

  return (
    <div data-settings-page="" className="min-w-0 w-full flex flex-col gap-5 box-border">
      
      {/* Header */}
      <div data-panel-toolbar="" className="flex justify-between items-start flex-wrap gap-4">
        <div>
          <h2 className="m-0 mb-1 text-ink flex items-center gap-3 text-[1.4rem] font-bold tracking-tight">
            <Monitor size={24} className="text-accent shrink-0" />
            Employee Shift Monitoring & Inactivity Rules
          </h2>
          <p className="hidden md:block m-0 text-muted text-[0.9rem]">
            9-Hour (540 mins) Active Working Goal + Custom Breaks & Inactivity Policy Manager.
          </p>
        </div>

        <button
          onClick={() => {
            fetchSessions(true);
            fetchDailyReport(startDate, endDate);
          }}
          disabled={refreshing || loading || reportLoading}
          className="crm-saas-btn-secondary inline-flex items-center gap-2 px-4 py-2 border border-solid border-line rounded-lg cursor-pointer font-medium text-[0.85rem] text-ink disabled:opacity-60 disabled:cursor-not-allowed"
        >
          <RefreshCw size={15} className={(refreshing || reportLoading) ? 'animate-spin' : ''} />
          {(refreshing || reportLoading) ? 'Refreshing...' : 'Refresh Status'}
        </button>
      </div>

      {error && (
        <div className="p-4 bg-[var(--spc-view-danger-bg)] text-[var(--spc-view-danger)] rounded-lg border border-solid border-[var(--spc-view-danger-border)] flex items-center gap-2 text-sm font-medium">
          <AlertCircle size={18} className="shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {settingsSuccessMsg && (
        <div className="p-4 bg-[var(--spc-view-success-bg)] text-[var(--spc-view-success)] rounded-lg border border-solid border-[var(--spc-view-success-border)] flex items-center gap-2 text-sm font-medium">
          <CheckCircle2 size={18} className="shrink-0" />
          <span>{settingsSuccessMsg}</span>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 3-TAB SWITCHER NAVIGATION */}
      {/* ========================================================================= */}
      <div className="crm-saas-pill-track flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar md:flex-wrap w-full md:w-fit max-w-full">
        <button
          type="button"
          onClick={() => handleTabChange('report')}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg border-0 cursor-pointer font-semibold text-[0.88rem] transition-all ${
            activeTab === 'report'
              ? 'bg-accent text-white shadow-sm'
              : 'bg-transparent text-muted hover:text-ink hover:bg-view-surface'
          }`}
        >
          <Briefcase size={16} />
          <span>Daily 9.5h Work Report</span>
          <span className={`text-[0.72rem] px-1.5 py-0.5 rounded-full tabular-nums ${
            activeTab === 'report' ? 'bg-white/25 text-white' : 'bg-view-raised text-view-muted'
          }`}>
            {totalRosterCount} Employees
          </span>
        </button>

        <button
          type="button"
          onClick={() => handleTabChange('breakdown')}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg border-0 cursor-pointer font-semibold text-[0.88rem] transition-all ${
            activeTab === 'breakdown'
              ? 'bg-orange-600 text-white shadow-sm'
              : 'bg-transparent text-muted hover:text-ink hover:bg-view-surface'
          }`}
        >
          <Coffee size={16} />
          <span>Breakdown</span>
          <span className={`text-[0.72rem] px-1.5 py-0.5 rounded-full font-bold tabular-nums ${
            activeTab === 'breakdown' ? 'bg-white/25 text-white' : 'bg-orange-500/15 text-orange-700'
          }`}>
            {totalCompanyBreaksCount} Breaks Today
          </span>
        </button>

        <button
          type="button"
          onClick={() => handleTabChange('live')}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg border-0 cursor-pointer font-semibold text-[0.88rem] transition-all ${
            activeTab === 'live'
              ? 'bg-accent text-white shadow-sm'
              : 'bg-transparent text-muted hover:text-ink hover:bg-view-surface'
          }`}
        >
          <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" />
          <span className="tabular-nums">Live Active Sessions ({filteredActive.length})</span>
        </button>

        <button
          type="button"
          onClick={() => handleTabChange('inactivity')}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg border-0 cursor-pointer font-semibold text-[0.88rem] transition-all ${
            activeTab === 'inactivity'
              ? 'bg-accent text-white shadow-sm'
              : 'bg-transparent text-muted hover:text-ink hover:bg-view-surface'
          }`}
        >
          <Sliders size={16} />
          <span>Inactivity Rules</span>
        </button>

        <button
          type="button"
          onClick={() => handleTabChange('breaks')}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg border-0 cursor-pointer font-semibold text-[0.88rem] transition-all ${
            activeTab === 'breaks'
              ? 'bg-orange-600 text-white shadow-sm'
              : 'bg-transparent text-muted hover:text-ink hover:bg-view-surface'
          }`}
        >
          <Coffee size={16} />
          <span>Custom Break Rules</span>
          <span className={`text-[0.72rem] px-1.5 py-0.5 rounded-full font-bold tabular-nums ${
            activeTab === 'breaks' ? 'bg-white/25 text-white' : 'bg-orange-500/15 text-orange-700'
          }`}>
            {(settings.breakRules || []).length} Rules
          </span>
        </button>
      </div>

      {/* ========================================================================= */}
      {/* TAB 1: DAILY 9.5-HOUR SHIFT WORK REPORT & EXCEL EXPORT */}
      {/* ========================================================================= */}
      {activeTab === 'report' && (
        <div className="flex flex-col gap-5">
          
          {/* Shift Banner */}
          <div data-panel-toolbar="" className="bg-gradient-to-br from-indigo-700 to-indigo-900 text-white px-6 py-5 rounded-xl flex justify-between items-center flex-wrap gap-4 shadow-lg">
            <div>
              <div className="text-[0.82rem] font-semibold uppercase tracking-wider opacity-85 mb-1">
                Office Working Shift Standard
              </div>
              <h3 className="m-0 text-[1.3rem] font-bold flex items-center gap-2.5 flex-wrap">
                <span>💼 9.0 Hours (540 Mins) Active Work</span>
                <span className="text-[0.9rem] opacity-80">+</span>
                <span>🍱 30 Mins Lunch Break</span>
              </h3>
              <div className="text-[0.85rem] opacity-90 mt-1.5 flex items-center gap-3 flex-wrap">
                <span>Total Shift Duration: <b className="tabular-nums">9 Hours 30 Minutes (570 Mins)</b></span>
                {userCompany && (
                  <span className="px-2 py-0.5 rounded bg-white/20 text-[0.75rem] font-semibold">
                    🏢 {userCompany}
                  </span>
                )}
              </div>
            </div>

            {/* Date Selector & Export Actions */}
            <div className="flex items-center gap-2.5 flex-wrap">
              <DateRangePicker
                variant="glass"
                preset={datePreset}
                startDate={startDate}
                endDate={endDate}
                title="Select Shift Report Period"
                onChange={({ preset, startDate, endDate }) => {
                  setDatePreset(preset);
                  setStartDate(startDate);
                  setEndDate(endDate);
                }}
              />

              <ExportSplitButton
                onExportExcel={handleExportExcel}
                onExportCsv={handleExportCSV}
                filteredCount={filteredDailyEmployees.length}
                totalCount={dailyEmployees.length}
                disabled={filteredDailyEmployees.length === 0}
              />
            </div>
          </div>

          {/* Daily KPIs Grid */}
          <div data-form-grid="" className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 md:gap-3">
            <ExecutiveKpiCard
              label="Total Company Roster"
              value={totalRosterCount}
              valueSuffix="Employees"
              icon={Users}
              tone="indigo"
            />
            <ExecutiveKpiCard
              label="Present / Active Today"
              value={presentCount}
              valueSuffix={`(${Math.round((presentCount / (totalRosterCount || 1)) * 100)}%)`}
              icon={UserCheck}
              tone="emerald"
            />
            <ExecutiveKpiCard
              label="9-Hour Goal Completed"
              value={targetCompletedCount}
              icon={Award}
              tone="violet"
            />
            <ExecutiveKpiCard
              label="Not Logged In / Absent"
              value={absentCount}
              icon={UserX}
              tone={absentCount > 0 ? 'rose' : 'emerald'}
            />
          </div>

          {/* Search & Status Filter Toolbar */}
          <UniversalFilterBar
            searchValue={reportSearchQuery}
            onSearchChange={setReportSearchQuery}
            searchPlaceholder="Search name, department, ID..."
            searchAriaLabel="Search daily shift report"
            className="mb-0"
            filters={
              <div className="flex gap-1.5 flex-wrap items-center">
                <button
                  type="button"
                  onClick={() => setReportFilterStatus('all')}
                  className={`h-8 px-3 rounded-full border border-solid font-semibold text-[12px] cursor-pointer transition-all tabular-nums ${
                    reportFilterStatus === 'all'
                      ? 'bg-accent text-white border-accent'
                      : 'bg-canvas text-ink border-line hover:bg-raised'
                  }`}
                >
                  All ({totalRosterCount})
                </button>
                <button
                  type="button"
                  onClick={() => setReportFilterStatus('present')}
                  className={`h-8 px-3 rounded-full border border-solid font-semibold text-[12px] cursor-pointer transition-all tabular-nums ${
                    reportFilterStatus === 'present'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-emerald-500/10 text-[var(--spc-view-success)] border-[var(--spc-view-success-border)] hover:bg-emerald-500/20'
                  }`}
                >
                  Present Today ({presentCount})
                </button>
                <button
                  type="button"
                  onClick={() => setReportFilterStatus('completed')}
                  className={`h-8 px-3 rounded-full border border-solid font-semibold text-[12px] cursor-pointer transition-all tabular-nums ${
                    reportFilterStatus === 'completed'
                      ? 'bg-indigo-700 text-white border-indigo-700'
                      : 'bg-indigo-500/10 text-accent border-indigo-500/30 hover:bg-indigo-500/20'
                  }`}
                >
                  9h Met ({targetCompletedCount})
                </button>
                <button
                  type="button"
                  onClick={() => setReportFilterStatus('absent')}
                  className={`h-8 px-3 rounded-full border border-solid font-semibold text-[12px] cursor-pointer transition-all tabular-nums ${
                    reportFilterStatus === 'absent'
                      ? 'bg-rose-600 text-white border-rose-600'
                      : 'bg-rose-500/10 text-[var(--spc-view-danger)] border-[var(--spc-view-danger-border)] hover:bg-rose-500/20'
                  }`}
                >
                  Not Logged In ({absentCount})
                </button>
              </div>
            }
            activeFilterCount={reportFilterStatus !== 'all' ? 1 : 0}
            onReset={() => {
              setReportSearchQuery('');
              setReportFilterStatus('all');
            }}
            viewToggle={<TableViewToggle view={dailyView} onChange={setDailyView} />}
          />

          {/* Detailed Employee 9-Hour Shift Table */}
          <div className="crm-saas-card bg-view-surface p-5">
            <h3 className="m-0 mb-4 text-[1.1rem] text-ink font-semibold flex items-center justify-between flex-wrap gap-2">
              <span className="tabular-nums">Company Employee Shift & Productivity Breakdown ({filteredDailyEmployees.length})</span>
              {userCompany && (
                <span className="text-[0.78rem] px-2.5 py-1 rounded-md bg-[var(--spc-view-info-bg)] text-[var(--spc-view-info)] border border-solid border-[var(--spc-view-info-border)] font-semibold">
                  🏢 Workspace: {userCompany}
                </span>
              )}
            </h3>

            {reportLoading ? (
              <div className="p-10 text-center text-muted tabular-nums">
                ⏳ Loading shift work records for {startDate === endDate ? startDate : `${startDate} to ${endDate}`}...
              </div>
            ) : filteredDailyEmployees.length === 0 ? (
              <div className="p-10 text-center text-muted bg-surface rounded-lg border border-dashed border-line tabular-nums">
                No employee matched the filter criteria for {startDate === endDate ? startDate : `${startDate} to ${endDate}`}.
              </div>
            ) : (
              <SettingsGrid id="daily_activity" widths={{ employee: 218, checkIn: 180, screen: 175, idle: 150, breaks: 155, goal: 160, status: 130 }}
                rows={filteredDailyEmployees} filters={[reportSearchQuery, reportFilterStatus, startDate, endDate]}>
                {(grid, mapRows) => (
                <MobileTableView id="Settings/ActiveSessionsConfig-1" view={dailyView} hideToggle><table data-column-resize-managed="true" style={{ minWidth: grid.minWidth }} className="w-full table-fixed border-collapse text-left text-[0.85rem]">
                  <thead className="sticky top-0 z-10 bg-surface-subtle">
                    <tr className="text-muted text-left border-b border-solid border-line">
                      <th style={grid.column('employee')} className="px-4 py-3 font-semibold">Employee Details{grid.handle('employee')}</th>
                      <th style={grid.column('checkIn')} className="px-4 py-3 font-semibold">Check-In & Last Seen (Total Shift){grid.handle('checkIn')}</th>
                      <th style={grid.column('screen')} className="px-4 py-3 font-semibold">🖥️ Active Screen Work{grid.handle('screen')}</th>
                      <th style={grid.column('idle')} className="px-4 py-3 font-semibold">🟡 Away / Idle Time{grid.handle('idle')}</th>
                      <th style={grid.column('breaks')} className="px-4 py-3 font-semibold">☕ Lunch & Breaks{grid.handle('breaks')}</th>
                      <th style={grid.column('goal')} className="px-4 py-3 font-semibold">9h Goal Progress{grid.handle('goal')}</th>
                      <th style={grid.column('status')} className="px-4 py-3 font-semibold text-center">Shift Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {mapRows((emp, i) => {
                      const isComplete = emp.isTargetMet;
                      const pct = emp.workProgressPercent || 0;
                      const hasBreaks = emp.breaks && emp.breaks.length > 0;
                      const isOnBreak = emp.currentBreak || emp.liveStatus === 'on_break';
                      
                      return (
                        <tr 
                          key={emp.userId || emp.email || i} 
                          className={`${i < dailyEmployees.length - 1 ? 'border-b border-solid border-line' : 'border-b-0'} ${
                            isComplete ? 'bg-emerald-500/[0.04]' : (emp.hasActivityToday ? 'bg-surface' : 'bg-view-raised/30')
                          }`}
                        >
                          {/* Name, ID, Department */}
                          <td className="px-4 py-3 text-ink font-medium">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-semibold text-[0.9rem]">{emp.empName}</span>
                              {emp.empId && (
                                <span className="text-[0.68rem] px-1.5 py-0.5 bg-view-raised text-view-muted rounded font-semibold tabular-nums">
                                  {emp.empId}
                                </span>
                              )}
                            </div>
                            <div className="text-[0.75rem] text-muted mt-0.5">
                              {emp.department || emp.designation ? `${emp.department} ${emp.designation ? '• ' + emp.designation : ''}` : emp.email}
                            </div>
                          </td>

                          {/* Check-In & Last Seen + Total Shift Span */}
                          <td className="px-4 py-3 text-muted text-[0.8rem]">
                            {emp.hasActivityToday ? (
                              <div>
                                <div className="flex items-center gap-1.5 flex-wrap tabular-nums">
                                  <span>In: <b className="text-[var(--spc-view-success)] font-bold">{emp.firstSeenFormatted}</b></span>
                                  <span>•</span>
                                  <span>Last: <b className="text-ink">{emp.lastSeenFormatted}</b></span>
                                </div>
                                <div className="mt-1">
                                  <span className="text-[0.72rem] px-2 py-0.5 bg-view-raised text-view-muted rounded-md font-semibold border border-solid border-view-border inline-flex items-center gap-1 tabular-nums">
                                    <span>⏱️ Shift Span:</span>
                                    <b>{emp.shiftSpanFormatted || emp.totalDurationFormatted}</b>
                                  </span>
                                </div>
                              </div>
                            ) : (
                              <span className="text-view-muted italic">Not Logged In</span>
                            )}
                          </td>

                          {/* Active Screen Work Time */}
                          <td className="px-4 py-3">
                            <div className={`font-extrabold font-mono text-[0.95rem] tabular-nums ${
                              isComplete ? 'text-[var(--spc-view-success)]' : (emp.hasActivityToday ? 'text-accent' : 'text-view-muted/70')
                            }`}>
                              {emp.activeDurationFormatted}
                            </div>
                            <div className="text-[0.7rem] text-[var(--spc-view-success)] font-semibold mt-0.5">Active on Screen</div>
                          </td>

                          {/* Idle / Away Time */}
                          <td className="px-4 py-3">
                            <div className="text-view-muted font-semibold font-mono text-[0.9rem] tabular-nums">
                              {emp.idleDurationFormatted || '0m 00s'}
                            </div>
                            <div className="text-[0.7rem] text-view-muted mt-0.5">Screen Inactive</div>
                          </td>

                          {/* Lunch / Breaks Timeline Button */}
                          <td className="px-4 py-3">
                            {isOnBreak ? (
                              <div className="inline-flex items-center gap-1.5 px-2 py-1 bg-[var(--spc-view-warning-bg)] border border-solid border-[var(--spc-view-warning-border)] text-[var(--spc-view-warning)] rounded-md text-[0.78rem] font-bold animate-pulse">
                                <span>{emp.currentBreak?.icon || '☕'}</span>
                                <span>On {emp.currentBreak?.type || 'Break'}</span>
                              </div>
                            ) : (
                              <div>
                                <div className={`font-bold font-mono text-[0.9rem] tabular-nums ${
                                  emp.lunchTakenMinutes > 30 ? 'text-[var(--spc-view-warning)]' : (emp.hasActivityToday ? 'text-view-text' : 'text-view-muted/70')
                                }`}>
                                  {emp.breakDurationFormatted || (emp.breaks?.length > 0 ? emp.idleDurationFormatted : '0m 00s')}
                                </div>
                                {hasBreaks ? (
                                  <button
                                    type="button"
                                    onClick={() => setSelectedEmployeeBreaks({ empName: emp.empName, email: emp.email, breaks: emp.breaks })}
                                    className="mt-1 px-2 py-0.5 bg-[var(--spc-view-warning-bg)] border border-solid border-[var(--spc-view-warning-border)] rounded-md text-[0.72rem] font-bold text-[var(--spc-view-warning)] cursor-pointer inline-flex items-center gap-1 hover:opacity-90 transition-opacity tabular-nums"
                                  >
                                    <Coffee size={11} className="text-orange-600" />
                                    <span>{emp.breakCount} Breaks (View)</span>
                                  </button>
                                ) : (
                                  <div className="text-[0.7rem] text-view-muted mt-0.5">
                                    No Breaks
                                  </div>
                                )}
                              </div>
                            )}
                          </td>

                          {/* Progress Bar */}
                          <td className="px-4 py-3">
                            <div className="flex items-center justify-between text-[0.75rem] font-semibold mb-1 tabular-nums">
                              <span className={isComplete ? 'text-[var(--spc-view-success)]' : (emp.hasActivityToday ? 'text-ink' : 'text-view-muted/70')}>{pct}% Complete</span>
                              {isComplete && <Check size={13} className="text-[var(--spc-view-success)]" />}
                            </div>
                            <div className="w-full h-2 bg-view-raised rounded-md overflow-hidden">
                              <div 
                                style={{ width: `${pct}%` }}
                                className={`h-full rounded-md transition-[width] duration-300 ${
                                  isComplete ? 'bg-emerald-600' : (pct > 50 ? 'bg-indigo-600' : 'bg-amber-500')
                                }`}
                              />
                            </div>
                          </td>

                          {/* Shift Evaluation Status */}
                          <td className="px-4 py-3 text-center">
                            {isComplete ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-[var(--spc-view-success-bg)] text-[var(--spc-view-success)] font-bold text-[0.76rem] border border-solid border-[var(--spc-view-success-border)]">
                                <Award size={13} /> Full Day (9h Met)
                              </span>
                            ) : isOnBreak ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-[var(--spc-view-warning-bg)] text-[var(--spc-view-warning)] font-bold text-[0.76rem] border border-solid border-[var(--spc-view-warning-border)]">
                                {emp.currentBreak?.icon || '☕'} On {emp.currentBreak?.type || 'Break'}
                              </span>
                            ) : emp.liveStatus === 'working' ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-[var(--spc-view-info-bg)] text-[var(--spc-view-info)] font-semibold text-[0.76rem]">
                                🟢 In Progress
                              </span>
                            ) : emp.liveStatus === 'away' ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-[var(--spc-view-warning-bg)] text-[var(--spc-view-warning)] font-semibold text-[0.76rem]">
                                🟡 Away / Idle
                              </span>
                            ) : emp.hasActivityToday ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-[var(--spc-view-warning-bg)] text-[var(--spc-view-warning)] font-semibold text-[0.76rem]">
                                🟠 Shortfall (&lt;9h)
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-view-raised text-view-muted font-medium text-[0.76rem]">
                                🔴 Not Logged In
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table></MobileTableView>
                )}
              </SettingsGrid>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB: BREAK USAGE BREAKDOWN MATRIX */}
      {/* ========================================================================= */}
      {activeTab === 'breakdown' && (
        <div className="flex flex-col gap-5">
          
          {/* Header Banner */}
          <div data-panel-toolbar="" className="bg-gradient-to-br from-orange-600 to-orange-800 text-white px-6 py-5 rounded-xl flex justify-between items-center flex-wrap gap-4 shadow-lg">
            <div>
              <div className="text-[0.82rem] font-semibold uppercase tracking-wider opacity-85 mb-1">
                Employee Shift & Break Analytics
              </div>
              <h3 className="m-0 text-[1.3rem] font-bold flex items-center gap-2.5">
                <span>📊 Employee Break Usage & Quota Breakdown</span>
              </h3>
              <div className="text-[0.85rem] opacity-90 mt-1.5 tabular-nums">
                Exact frequency count vs daily quota, time spent on each break type, and policy adherence for <b>{startDate === endDate ? startDate : `${startDate} to ${endDate}`}</b>.
              </div>
            </div>

            {/* Date Selector & Export Actions */}
            <div className="flex items-center gap-2.5 flex-wrap">
              <DateRangePicker
                variant="glass"
                preset={datePreset}
                startDate={startDate}
                endDate={endDate}
                title="Select Break Breakdown Period"
                onChange={({ preset, startDate, endDate }) => {
                  setDatePreset(preset);
                  setStartDate(startDate);
                  setEndDate(endDate);
                }}
              />

              <ExportSplitButton
                onExportExcel={handleExportBreakdownExcel}
                onExportCsv={handleExportBreakdownCSV}
                filteredCount={filteredBreakdownEmployees.length}
                totalCount={dailyEmployees.length}
                disabled={dailyEmployees.length === 0}
              />
            </div>
          </div>

          {/* KPI Cards */}
          <div data-form-grid="" className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 md:gap-3">
            <ExecutiveKpiCard
              label="Total Company Breaks"
              value={totalCompanyBreaksCount}
              valueSuffix="Events"
              icon={Coffee}
              tone="orange"
            />
            <ExecutiveKpiCard
              label="Total Break Time Taken"
              value={`${Math.floor(totalCompanyBreakDurationSec / 3600) > 0 ? `${Math.floor(totalCompanyBreakDurationSec / 3600)}h ` : ''}${Math.floor((totalCompanyBreakDurationSec % 3600) / 60)}m`}
              icon={Clock}
              tone="sky"
            />
            <ExecutiveKpiCard
              label="Employees Who Took Breaks"
              value={employeesWithBreaksCount}
              valueSuffix={`/ ${totalRosterCount}`}
              icon={Users}
              tone="emerald"
            />
            <ExecutiveKpiCard
              label="Over-Quota / Violations"
              value={totalCompanyViolationsCount === 0 ? '0 (100% Compliant)' : `${totalCompanyViolationsCount} Flags`}
              icon={totalCompanyViolationsCount > 0 ? AlertTriangle : CheckCircle2}
              tone={totalCompanyViolationsCount > 0 ? 'rose' : 'emerald'}
            />
          </div>

          {/* Search and Filters Toolbar */}
          <UniversalFilterBar
            searchValue={breakdownSearchQuery}
            onSearchChange={setBreakdownSearchQuery}
            searchPlaceholder="Search name, email, department..."
            searchAriaLabel="Search break usage breakdown"
            className="mb-0"
            filters={
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => setBreakdownFilter('all')}
                  className={`h-8 px-3 rounded-full border border-solid font-semibold text-[12px] cursor-pointer transition-all tabular-nums ${
                    breakdownFilter === 'all'
                      ? 'bg-orange-600 text-white border-orange-600'
                      : 'bg-canvas text-ink border-line hover:bg-raised'
                  }`}
                >
                  All Employees ({totalRosterCount})
                </button>
                <button
                  type="button"
                  onClick={() => setBreakdownFilter('took_breaks')}
                  className={`h-8 px-3 rounded-full border border-solid font-semibold text-[12px] cursor-pointer transition-all tabular-nums ${
                    breakdownFilter === 'took_breaks'
                      ? 'bg-orange-600 text-white border-orange-600'
                      : 'bg-orange-500/10 text-orange-700 border-orange-500/30 hover:bg-orange-500/20'
                  }`}
                >
                  Took Breaks ({employeesWithBreaksCount})
                </button>
                <button
                  type="button"
                  onClick={() => setBreakdownFilter('violations')}
                  className={`h-8 px-3 rounded-full border border-solid font-semibold text-[12px] cursor-pointer transition-all tabular-nums ${
                    breakdownFilter === 'violations'
                      ? 'bg-rose-600 text-white border-rose-600'
                      : 'bg-rose-500/10 text-[var(--spc-view-danger)] border-[var(--spc-view-danger-border)] hover:bg-rose-500/20'
                  }`}
                >
                  ⚠️ Over Quota ({totalCompanyViolationsCount})
                </button>
              </div>
            }
            activeFilterCount={breakdownFilter !== 'all' ? 1 : 0}
            onReset={() => {
              setBreakdownSearchQuery('');
              setBreakdownFilter('all');
            }}
            viewToggle={<TableViewToggle view={breakdownView} onChange={setBreakdownView} />}
          />

          {/* Breakdown Table */}
          <div className="crm-saas-card bg-surface overflow-hidden">
            {reportLoading ? (
              <div className="p-12 text-center text-muted">
                <RefreshCw size={24} className="animate-spin mx-auto mb-3 block" />
                <div>Loading break usage breakdown...</div>
              </div>
            ) : filteredBreakdownEmployees.length === 0 ? (
              <div className="p-12 text-center text-muted">
                No employee break data matches the selected filter.
              </div>
            ) : (
              <SettingsGrid id="breakdown" widths={{ employee: 218, total: 114, time: 150, types: 220, policy: 160, action: 130 }}
                rows={filteredBreakdownEmployees} filters={[breakdownSearchQuery, breakdownFilter, startDate, endDate]}>
                {(grid, mapRows) => (
                <MobileTableView id="Settings/ActiveSessionsConfig-2" view={breakdownView} hideToggle><table data-column-resize-managed="true" style={{ minWidth: grid.minWidth }} className="w-full table-fixed border-collapse text-left text-[0.88rem]">
                  <thead>
                    <tr className="bg-canvas border-b-2 border-solid border-line">
                      <th style={grid.column('employee')} className="px-4 py-3.5 text-left font-bold text-ink">Employee{grid.handle('employee')}</th>
                      <th style={grid.column('total')} className="px-4 py-3.5 text-center font-bold text-ink">Total Breaks{grid.handle('total')}</th>
                      <th style={grid.column('time')} className="px-4 py-3.5 text-center font-bold text-ink">Total Break Time{grid.handle('time')}</th>
                      <th style={grid.column('types')} className="px-4 py-3.5 text-left font-bold text-ink">Break Types & Quota Usage{grid.handle('types')}</th>
                      <th style={grid.column('policy')} className="px-4 py-3.5 text-center font-bold text-ink">Policy Status{grid.handle('policy')}</th>
                      <th style={grid.column('action')} className="px-4 py-3.5 text-right font-bold text-ink">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {mapRows((emp, empIdx) => {
                      const breaks = emp.breaks || [];
                      const totalBreakSec = breaks.reduce((acc, b) => acc + (b.durationSeconds || 0), 0);
                      const breakRulesList = (settings.breakRules && settings.breakRules.length > 0)
                        ? settings.breakRules.filter(b => b.enabled !== false)
                        : [];

                      // Calculate violations
                      let employeeViolations = 0;
                      breakRulesList.forEach(rule => {
                        const maxLimit = rule.maxPerDay !== undefined ? Number(rule.maxPerDay) : 2;
                        const count = breaks.filter(b => isBreakMatchingRule(b, rule)).length;
                        if (maxLimit > 0 && count > maxLimit) employeeViolations++;
                      });

                      const formatSecClean = (sec) => {
                        const m = Math.floor(sec / 60);
                        const s = sec % 60;
                        if (m === 0) return `${s}s`;
                        if (s === 0) return `${m}m`;
                        return `${m}m ${s < 10 ? '0' : ''}${s}s`;
                      };

                      return (
                        <tr 
                          key={emp.id || emp.email || empIdx}
                          className={`border-b border-solid border-line ${empIdx % 2 === 0 ? 'bg-surface' : 'bg-canvas'}`}
                        >
                          {/* Employee Info */}
                          <td className="px-4 py-3.5">
                            <div className="flex items-center gap-2.5">
                              <div className="w-9 h-9 rounded-full bg-orange-600 text-white flex items-center justify-center font-bold text-[0.85rem] shrink-0">
                                {(emp.empName || 'U')[0].toUpperCase()}
                              </div>
                              <div className="min-w-0">
                                <div className="font-bold text-ink text-[0.9rem] truncate">
                                  {emp.empName}
                                </div>
                                <div className="text-[0.75rem] text-muted truncate">
                                  {emp.email}
                                </div>
                              </div>
                            </div>
                          </td>

                          {/* Total Breaks Count */}
                          <td className="px-4 py-3.5 text-center">
                            <span className={`px-2.5 py-1 rounded-xl font-bold text-[0.82rem] border border-solid tabular-nums inline-block ${
                              breaks.length > 0
                                ? 'bg-orange-500/10 text-orange-700 border-orange-500/30'
                                : 'bg-view-raised text-view-muted border-view-border'
                            }`}>
                              {breaks.length} {breaks.length === 1 ? 'Break' : 'Breaks'}
                            </span>
                          </td>

                          {/* Total Break Duration */}
                          <td className="px-4 py-3.5 text-center font-extrabold text-orange-600 font-mono text-[0.9rem] tabular-nums">
                            {breaks.length > 0 ? formatSecClean(totalBreakSec) : '0m'}
                          </td>

                          {/* Break Types Breakdown Badges */}
                          <td className="px-4 py-3.5">
                            {breaks.length === 0 ? (
                              <span className="text-[0.78rem] text-view-muted italic">
                                No breaks taken today
                              </span>
                            ) : (
                              <div className="flex flex-wrap gap-1.5">
                                {breakRulesList.map(rule => {
                                  const matchingBreaks = breaks.filter(b => isBreakMatchingRule(b, rule));
                                  const count = matchingBreaks.length;
                                  if (count === 0) return null;

                                  const durationSec = matchingBreaks.reduce((sum, b) => sum + (b.durationSeconds || 0), 0);
                                  const maxQuota = rule.maxPerDay !== undefined ? Number(rule.maxPerDay) : 2;
                                  const isOver = maxQuota > 0 && count > maxQuota;

                                  return (
                                    <div
                                      key={rule.id}
                                      className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border border-solid text-[0.78rem] ${
                                        isOver
                                          ? 'bg-[var(--spc-view-danger-bg)] border-[var(--spc-view-danger-border)]'
                                          : 'bg-view-raised border-view-border'
                                      }`}
                                    >
                                      <span>{rule.icon || '☕'}</span>
                                      <span className="font-bold text-view-text">{rule.label}:</span>
                                      <span className={`font-extrabold tabular-nums ${isOver ? 'text-[var(--spc-view-danger)]' : 'text-[var(--spc-view-success)]'}`}>
                                        {count}{maxQuota > 0 ? `/${maxQuota}` : ''}
                                      </span>
                                      <span className="text-view-muted text-[0.72rem] tabular-nums">
                                        ({formatSecClean(durationSec)})
                                      </span>
                                      {isOver && (
                                        <span className="text-[var(--spc-view-danger)] font-extrabold text-[0.7rem]">
                                          ⚠️ Over Quota
                                        </span>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </td>

                          {/* Compliance Status */}
                          <td className="px-4 py-3.5 text-center">
                            {breaks.length === 0 ? (
                              <span className="px-2 py-0.5 rounded-[10px] bg-view-raised text-view-muted text-[0.75rem] font-semibold">
                                No Breaks
                              </span>
                            ) : employeeViolations > 0 ? (
                              <span className="px-2 py-0.5 rounded-[10px] bg-[var(--spc-view-danger-bg)] text-[var(--spc-view-danger)] text-[0.75rem] font-bold border border-solid border-[var(--spc-view-danger-border)] tabular-nums">
                                ⚠️ {employeeViolations} Over Quota
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-[10px] bg-[var(--spc-view-success-bg)] text-[var(--spc-view-success)] text-[0.75rem] font-bold border border-solid border-[var(--spc-view-success-border)]">
                                ✅ Within Quota
                              </span>
                            )}
                          </td>

                          {/* Actions */}
                          <td className="px-4 py-3.5 text-right">
                            <button
                              type="button"
                              onClick={() => setSelectedEmployeeBreaks(emp)}
                              className="px-3 py-1.5 rounded-md border border-solid border-[var(--spc-view-warning-border)] bg-[var(--spc-view-warning-bg)] text-[var(--spc-view-warning)] text-[0.78rem] font-bold cursor-pointer inline-flex items-center gap-1 hover:opacity-90 transition-opacity"
                            >
                              <span>View Timeline</span>
                              <ChevronRight size={14} />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table></MobileTableView>
                )}
              </SettingsGrid>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* BREAK DETAILS MODAL FOR SELECTED EMPLOYEE (RICH TIMELINE DASHBOARD) */}
      {/* ========================================================================= */}
      {selectedEmployeeBreaks && (() => {
        const breaksList = selectedEmployeeBreaks.breaks || [];
        const breakRulesList = (settings?.breakRules && settings.breakRules.length > 0)
          ? settings.breakRules.filter(b => b.enabled !== false)
          : [];

        let totalUsedSec = 0;
        let totalAllowedSec = 0;
        let exceededCount = 0;
        let totalExcessSec = 0;

        breaksList.forEach(b => {
          const used = b.durationSeconds || 0;
          totalUsedSec += used;
          
          const rule = breakRulesList.find(r => isBreakMatchingRule(b, r));
          const allowedMins = rule?.defaultMins || (
            b.type?.toLowerCase().includes('lunch') ? 30 :
            b.type?.toLowerCase().includes('washroom') ? 5 :
            b.type?.toLowerCase().includes('water') ? 3 :
            b.type?.toLowerCase().includes('smoking') ? 8 :
            b.type?.toLowerCase().includes('meeting') ? 60 : 5
          );
          const allowedSec = allowedMins * 60;
          totalAllowedSec += allowedSec;

          if (used > allowedSec) {
            exceededCount++;
            totalExcessSec += (used - allowedSec);
          }
        });

        // Category usage summary
        const categorySummary = breakRulesList.map(rule => {
          const matching = breaksList.filter(b => isBreakMatchingRule(b, rule));
          const count = matching.length;
          const durSec = matching.reduce((acc, b) => acc + (b.durationSeconds || 0), 0);
          const maxQuota = rule.maxPerDay !== undefined ? Number(rule.maxPerDay) : 2;
          const isOver = maxQuota > 0 && count > maxQuota;
          return {
            rule,
            count,
            durSec,
            maxQuota,
            isOver
          };
        }).filter(c => c.count > 0);

        const totalViolations = categorySummary.filter(c => c.isOver).length;

        const formatSecDisplay = (sec) => {
          const m = Math.floor(sec / 60);
          const s = sec % 60;
          if (m === 0) return `${s}s`;
          if (s === 0) return `${m}m`;
          return `${m}m ${s < 10 ? '0' : ''}${s}s`;
        };

        const activeSec = selectedEmployeeBreaks.activeSeconds || 0;
        const totalShiftSec = (selectedEmployeeBreaks.shiftSpanSeconds || (activeSec + totalUsedSec)) || 1;
        const breakPercentage = Math.min(100, Math.round((totalUsedSec / totalShiftSec) * 100));
        const activePercentage = Math.max(0, 100 - breakPercentage);

        return (
          <div className="crm-saas-modal-backdrop fixed inset-0 z-[99999] p-4 box-border">
            <div data-panel-dialog="" className="crm-saas-modal bg-view-surface max-w-[960px] w-full max-h-[94vh] flex flex-col overflow-hidden">
              {/* 1. Header & Employee Profile Banner (Compact) */}
              <div data-panel-toolbar="" className="bg-gradient-to-br from-slate-900 via-slate-800 to-slate-700 text-white px-5 py-3.5 flex items-center justify-between flex-wrap gap-3 border-b border-solid border-white/10">
                <div className="flex items-center gap-3.5">
                  <div className="w-[42px] h-[42px] rounded-xl bg-gradient-to-br from-orange-600 to-orange-500 text-white flex items-center justify-center font-extrabold text-[1.15rem] shadow-md border-2 border-solid border-white/20 shrink-0">
                    {(selectedEmployeeBreaks.empName || 'U')[0].toUpperCase()}
                  </div>

                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="m-0 text-[1.15rem] text-white font-extrabold tracking-tight">
                        {selectedEmployeeBreaks.empName}
                      </h3>
                      {selectedEmployeeBreaks.empId && (
                        <span className="px-2 py-0.5 rounded-md bg-white/15 text-slate-50 text-[0.72rem] font-bold font-mono tabular-nums">
                          ID: {selectedEmployeeBreaks.empId}
                        </span>
                      )}
                      <span className={`px-2 py-0.5 rounded-md text-[0.7rem] font-bold border border-solid inline-flex items-center gap-1 ${
                        selectedEmployeeBreaks.liveStatus === 'working'
                          ? 'bg-green-500/20 text-green-400 border-green-500/40'
                          : selectedEmployeeBreaks.liveStatus === 'on_break'
                            ? 'bg-orange-500/20 text-orange-400 border-orange-500/40'
                            : 'bg-slate-400/20 text-slate-300 border-slate-400/30'
                      }`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${
                          selectedEmployeeBreaks.liveStatus === 'working'
                            ? 'bg-green-400'
                            : selectedEmployeeBreaks.liveStatus === 'on_break'
                              ? 'bg-orange-400'
                              : 'bg-slate-400'
                        }`} />
                        {selectedEmployeeBreaks.liveStatus === 'working' ? 'Active Now' : selectedEmployeeBreaks.liveStatus === 'on_break' ? 'On Break' : 'Offline'}
                      </span>
                    </div>

                    <div className="flex items-center gap-2.5 mt-1 text-[0.75rem] text-slate-300 flex-wrap">
                      <span>📧 {selectedEmployeeBreaks.email}</span>
                      {selectedEmployeeBreaks.department && <span>🏢 {selectedEmployeeBreaks.department}</span>}
                      {selectedEmployeeBreaks.designation && <span>💼 {selectedEmployeeBreaks.designation}</span>}
                      <span className="tabular-nums">📅 Period: <b className="text-slate-100">{startDate === endDate ? startDate : `${startDate} to ${endDate}`}</b></span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  {selectedEmployeeBreaks.firstSeenFormatted && selectedEmployeeBreaks.firstSeenFormatted !== '--:--' && (
                    <div className="text-[0.75rem] text-slate-300 text-right tabular-nums">
                      <div>First In: <b className="text-white">{selectedEmployeeBreaks.firstSeenFormatted}</b></div>
                      {selectedEmployeeBreaks.lastSeenFormatted && selectedEmployeeBreaks.lastSeenFormatted !== '--:--' && (
                        <div>Last Active: <b className="text-white">{selectedEmployeeBreaks.lastSeenFormatted}</b></div>
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => setSelectedEmployeeBreaks(null)}
                    className="bg-white/10 hover:bg-white/25 border border-solid border-white/15 rounded-lg p-1.5 cursor-pointer text-slate-200 hover:text-white flex items-center justify-center transition-all"
                    title="Close Modal"
                  >
                    <X size={18} />
                  </button>
                </div>
              </div>

              {/* 2. Compact 4 KPI Stats Row */}
              <div className="bg-view-raised px-3 md:px-5 py-2 md:py-2.5 border-b border-solid border-view-border grid grid-cols-2 md:grid-cols-4 gap-2">
                <ExecutiveKpiCard
                  compact
                  label="Total Breaks"
                  value={breaksList.length}
                  valueSuffix={`(${categorySummary.length} types)`}
                  icon={Coffee}
                  tone="orange"
                />
                <ExecutiveKpiCard
                  compact
                  label="Break Duration"
                  value={formatSecDisplay(totalUsedSec)}
                  valueSuffix={`/ ${formatSecDisplay(totalAllowedSec)}`}
                  icon={Clock}
                  tone="blue"
                />
                <ExecutiveKpiCard
                  compact
                  label="Shift Active Ratio"
                  value={`${activePercentage}%`}
                  valueSuffix="Active"
                  icon={Activity}
                  tone="emerald"
                />
                <ExecutiveKpiCard
                  compact
                  label="Policy Status"
                  value={totalViolations === 0 ? 'Within Quota' : `${totalViolations} Over Quota`}
                  icon={totalViolations === 0 ? CheckCircle2 : AlertTriangle}
                  tone={totalViolations === 0 ? 'emerald' : 'rose'}
                />
              </div>

              {/* 3. Category Quota Chips (Inline Ribbon) */}
              {categorySummary.length > 0 && (
                <div className="bg-view-surface px-5 py-2 border-b border-solid border-view-border flex items-center gap-1.5 flex-wrap">
                  <span className="text-[0.72rem] font-bold text-view-muted mr-1">Categories:</span>
                  {categorySummary.map(cat => (
                    <div
                      key={cat.rule.id}
                      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg border border-solid text-[0.74rem] ${
                        cat.isOver
                          ? 'bg-[var(--spc-view-danger-bg)] border-[var(--spc-view-danger-border)]'
                          : 'bg-view-raised border-view-border'
                      }`}
                    >
                      <span>{cat.rule.icon || '☕'}</span>
                      <span className="font-bold text-view-text">{cat.rule.label}:</span>
                      <span className={`px-1.5 py-0.5 rounded text-white font-extrabold text-[0.7rem] tabular-nums ${
                        cat.isOver ? 'bg-rose-600' : 'bg-emerald-600'
                      }`}>
                        {cat.count}{cat.maxQuota > 0 ? `/${cat.maxQuota}` : ''}
                      </span>
                      <span className="text-view-muted text-[0.7rem] font-mono tabular-nums">
                        ({formatSecDisplay(cat.durSec)})
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {/* 4. Large Scrollable Table Area with Frozen Sticky Headers */}
              <div data-settings-tools=""><TableViewToggle view={logView} onChange={setLogView} /></div>
              <SettingsGrid id="break_log" widths={{ seq: 54, type: 150, window: 180, work: 155, duration: 165, policy: 132 }}
                rows={breaksList}>
                {(grid, mapRows) => (<>
                {breaksList.length === 0 ? (
                  <div className="p-12 text-center text-view-muted">
                    <Coffee size={36} className="mx-auto mb-2 block text-view-muted/50" />
                    <div className="font-bold text-view-muted text-[0.95rem]">No Breaks Recorded Today</div>
                    <div className="text-[0.8rem] text-view-muted mt-1">
                      This employee has maintained active working status without logging break intervals.
                    </div>
                  </div>
                ) : (
                  <MobileTableView id="Settings/ActiveSessionsConfig-3" view={logView} hideToggle><table data-column-resize-managed="true" style={{ minWidth: grid.minWidth }} className="w-full table-fixed border-collapse text-left text-[0.83rem]">
                    {/* Sticky Freeze Table Header */}
                    <thead className="sticky top-0 z-30">
                      <tr className="bg-view-raised text-view-text shadow-sm">
                        <th style={grid.column('seq')} className="px-3.5 py-3 text-center font-extrabold border-b-2 border-solid border-view-border bg-view-raised">#{grid.handle('seq')}</th>
                        <th style={grid.column('type')} className="px-3.5 py-3 font-extrabold border-b-2 border-solid border-view-border bg-view-raised">Break Type{grid.handle('type')}</th>
                        <th style={grid.column('window')} className="px-3.5 py-3 font-extrabold border-b-2 border-solid border-view-border bg-view-raised">Time Window (IST){grid.handle('window')}</th>
                        <th style={grid.column('work')} className="px-3.5 py-3 font-extrabold border-b-2 border-solid border-view-border bg-view-raised">Prior Work Interval{grid.handle('work')}</th>
                        <th style={grid.column('duration')} className="px-3.5 py-3 font-extrabold border-b-2 border-solid border-view-border bg-view-raised">Duration vs Policy{grid.handle('duration')}</th>
                        <th style={grid.column('policy')} className="px-3.5 py-3 text-right font-extrabold border-b-2 border-solid border-view-border bg-view-raised">Policy Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {mapRows((b, idx) => {
                        const used = b.durationSeconds || 0;
                        const rule = breakRulesList.find(r => isBreakMatchingRule(b, r));
                        const allowedMins = rule?.defaultMins || (
                          b.type?.toLowerCase().includes('lunch') ? 30 :
                          b.type?.toLowerCase().includes('washroom') ? 5 :
                          b.type?.toLowerCase().includes('water') ? 3 :
                          b.type?.toLowerCase().includes('smoking') ? 8 :
                          b.type?.toLowerCase().includes('meeting') ? 60 : 5
                        );
                        const allowedSec = allowedMins * 60;
                        const isOver = used > allowedSec;
                        const diffSec = Math.abs(used - allowedSec);
                        const percentUsed = Math.min(100, Math.round((used / allowedSec) * 100));

                        // Calculate working gap between breaks
                        const prevBreak = idx > 0 ? breaksList[idx - 1] : null;
                        let workIntervalFormatted = null;
                        if (prevBreak && prevBreak.endTime && b.startTime) {
                          const gapSec = Math.max(0, Math.round((new Date(b.startTime).getTime() - new Date(prevBreak.endTime).getTime()) / 1000));
                          if (gapSec >= 60) {
                            const gh = Math.floor(gapSec / 3600);
                            const gm = Math.floor((gapSec % 3600) / 60);
                            workIntervalFormatted = gh > 0 ? `${gh}h ${String(gm).padStart(2, '0')}m` : `${gm}m`;
                          }
                        }

                        return (
                          <tr
                            key={b.id || idx}
                            className={`border-b border-solid border-view-border transition-colors ${
                              isOver ? 'bg-rose-500/[0.04]' : (idx % 2 === 0 ? 'bg-view-surface' : 'bg-view-raised/30')
                            }`}
                          >
                            {/* Column 1: # Step Badge */}
                            <td className="px-3.5 py-2.5 text-center">
                              <span className={`inline-flex items-center justify-center w-6 h-6 rounded-full font-extrabold text-[0.72rem] border border-solid tabular-nums ${
                                isOver
                                  ? 'bg-[var(--spc-view-danger-bg)] text-[var(--spc-view-danger)] border-[var(--spc-view-danger-border)]'
                                  : 'bg-orange-500/15 text-orange-700 border-orange-500/30'
                              }`}>
                                {idx + 1}
                              </span>
                            </td>

                            {/* Column 2: Break Type + Icon */}
                            <td className="px-3.5 py-2.5">
                              <div className="flex items-center gap-2">
                                <span className="text-[1.25rem]">{b.icon || '☕'}</span>
                                <div>
                                  <div className="font-bold text-view-text text-[0.86rem]">
                                    {b.type}
                                  </div>
                                  <div className="text-[0.7rem] text-view-muted tabular-nums">
                                    Break #{idx + 1}
                                  </div>
                                </div>
                              </div>
                            </td>

                            {/* Column 3: Time Window */}
                            <td className="px-3.5 py-2.5">
                              <div className="inline-flex items-center gap-1.5 text-view-text text-[0.82rem] font-semibold tabular-nums">
                                <Clock size={13} className="text-view-muted shrink-0" />
                                <span>{b.startTimeFormatted}</span>
                                <span className="text-view-muted/50">➔</span>
                                <span>{b.endTimeFormatted || 'In Progress'}</span>
                              </div>
                            </td>

                            {/* Column 4: Prior Work Interval */}
                            <td className="px-3.5 py-2.5">
                              {workIntervalFormatted ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-view-raised text-view-muted text-[0.74rem] font-semibold border border-solid border-view-border tabular-nums">
                                  <Briefcase size={12} className="text-view-muted shrink-0" />
                                  <span>Worked <b>{workIntervalFormatted}</b></span>
                                </span>
                              ) : (
                                <span className="text-[0.74rem] text-view-muted italic">
                                  {idx === 0 ? '🏁 Shift In-Time' : '--'}
                                </span>
                              )}
                            </td>

                            {/* Column 5: Duration vs Allowed with Micro Bar */}
                            <td className="px-3.5 py-2.5">
                              <div className="flex flex-col gap-1 min-w-[130px]">
                                <div className="flex items-baseline gap-1.5 tabular-nums">
                                  <span className={`font-extrabold text-[0.9rem] font-mono ${
                                    isOver ? 'text-[var(--spc-view-danger)]' : 'text-view-text'
                                  }`}>
                                    {formatSecDisplay(used)}
                                  </span>
                                  <span className="text-[0.72rem] text-view-muted">
                                    (Allowed: {allowedMins}m)
                                  </span>
                                </div>

                                {/* Progress track */}
                                <div className="w-full h-1 bg-view-raised rounded overflow-hidden">
                                  <div
                                    style={{ width: `${Math.min(100, percentUsed)}%` }}
                                    className={`h-full rounded ${isOver ? 'bg-rose-600' : 'bg-emerald-600'}`}
                                  />
                                </div>
                              </div>
                            </td>

                            {/* Column 6: Policy Status Badge */}
                            <td className="px-3.5 py-2.5 text-right">
                              {isOver ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--spc-view-danger-bg)] text-[var(--spc-view-danger)] text-[0.74rem] font-bold border border-solid border-[var(--spc-view-danger-border)] tabular-nums">
                                  <AlertTriangle size={12} />
                                  <span>Exceeded +{formatSecDisplay(diffSec)}</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--spc-view-success-bg)] text-[var(--spc-view-success)] text-[0.74rem] font-bold border border-solid border-[var(--spc-view-success-border)] tabular-nums">
                                  <Check size={12} />
                                  <span>Within Policy ({formatSecDisplay(diffSec)} left)</span>
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table></MobileTableView>
                )}
              </>  )}
              </SettingsGrid>

              {/* 5. Modal Footer */}
              <div data-panel-toolbar="" className="bg-view-raised px-5 py-3 border-t border-solid border-view-border flex items-center justify-between flex-wrap gap-3">
                <div className="text-[0.74rem] text-view-muted flex items-center gap-1.5">
                  <Info size={14} className="text-view-muted shrink-0" />
                  <span>All break timestamps are synchronized from audit logs in IST.</span>
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedEmployeeBreaks(null)}
                  className="px-5 py-2 rounded-lg border-0 bg-slate-900 hover:bg-slate-800 text-white font-bold text-[0.82rem] cursor-pointer shadow-sm transition-colors"
                >
                  Close Timeline
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ========================================================================= */}
      {/* TAB 2: LIVE ACTIVE SESSIONS TABLE */}
      {/* ========================================================================= */}
      {activeTab === 'live' && (
        <div className="crm-saas-card bg-view-surface p-6">
          <div data-panel-toolbar="" className="flex justify-between items-center mb-5 flex-wrap gap-3">
            <div className="flex items-center gap-3">
              <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 shadow-[0_0_8px_#10b981]" />
              <h3 className="m-0 text-[1.1rem] text-ink font-semibold tabular-nums">
                Real-Time Active User Sessions ({filteredActive.length})
              </h3>
            </div>

            {filteredActive.length > 1 && (
              <button 
                onClick={handleForceLogoutAll}
                className="px-4 py-2 bg-[var(--spc-view-danger-bg)] border border-solid border-[var(--spc-view-danger-border)] text-[var(--spc-view-danger)] rounded-md cursor-pointer text-[0.8rem] font-semibold inline-flex items-center gap-1.5 hover:opacity-90 transition-opacity"
              >
                <LogOut size={14} /> Force Logout All Other Devices
              </button>
            )}
            <div className="ml-auto"><TableViewToggle view={sessionsView} onChange={setSessionsView} /></div>
          </div>
          
          {filteredActive.length === 0 ? (
            <div className="p-8 text-center text-muted bg-surface rounded-lg border border-dashed border-line">
              No active user sessions right now. (Users become active on login/action).
            </div>
          ) : (
            <SettingsGrid id="sessions" widths={{ employee: 240, status: 165, device: 185, ip: 152, heartbeat: 166, action: 136 }}
              rows={filteredActive} filters={[searchQuery]}>
              {(grid, mapRows) => (
              <MobileTableView id="Settings/ActiveSessionsConfig-4" view={sessionsView} hideToggle><table data-column-resize-managed="true" style={{ minWidth: grid.minWidth }} className="w-full table-fixed border-collapse text-left text-[0.85rem]">
                <thead className="sticky top-0 z-10 bg-surface-subtle">
                  <tr className="text-muted text-left border-b border-solid border-line">
                    <th style={grid.column('employee')} className="px-4 py-3 font-semibold">Employee Name & Email{grid.handle('employee')}</th>
                    <th style={grid.column('status')} className="px-4 py-3 font-semibold">Real-Time Status{grid.handle('status')}</th>
                    <th style={grid.column('device')} className="px-4 py-3 font-semibold">Device / Browser{grid.handle('device')}</th>
                    <th style={grid.column('ip')} className="px-4 py-3 font-semibold">IP Source{grid.handle('ip')}</th>
                    <th style={grid.column('heartbeat')} className="px-4 py-3 font-semibold">Last Heartbeat{grid.handle('heartbeat')}</th>
                    <th style={grid.column('action')} className="px-4 py-3 font-semibold text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {mapRows((session, i) => (
                    <tr 
                      key={session.id} 
                      className={`${i < filteredActive.length - 1 ? 'border-b border-solid border-line' : 'border-b-0'} ${
                        session.current ? 'bg-emerald-500/[0.08]' : 'bg-surface'
                      }`}
                    >
                      <td className="px-4 py-3 text-ink font-medium">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold">{session.user}</span>
                          {session.current && (
                            <span className="text-[0.65rem] px-2 py-0.5 bg-emerald-500 text-white rounded-[10px] font-semibold">
                              Current
                            </span>
                          )}
                        </div>
                        <div className="text-[0.75rem] text-muted font-normal mt-0.5">{session.email}</div>
                      </td>

                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-xl bg-[var(--spc-view-success-bg)] text-[var(--spc-view-success)] font-semibold text-[0.78rem]">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                          🟢 Working (Live)
                        </span>
                      </td>

                      <td className="px-4 py-3 text-muted" title={session.deviceObj?.raw}>
                        <span className="inline-flex items-center gap-1.5 bg-canvas px-2 py-0.5 rounded-md border border-solid border-line text-[0.8rem] font-medium text-ink">
                          <span>{session.deviceObj?.icon}</span>
                          <span>{session.deviceObj?.label}</span>
                        </span>
                      </td>

                      <td className="px-4 py-3 text-muted tabular-nums font-mono text-[0.8rem]">{session.ip}</td>

                      <td className="px-4 py-3 text-muted text-[0.8rem] tabular-nums">
                        {session.lastActive}
                      </td>

                      <td className="px-4 py-3 text-right">
                        {!session.current ? (
                          <button 
                            onClick={() => handleForceLogout(session.id)}
                            className="bg-[var(--spc-view-danger-bg)] border border-solid border-[var(--spc-view-danger-border)] text-[var(--spc-view-danger)] inline-flex items-center gap-1.5 text-[0.78rem] cursor-pointer font-semibold px-2.5 py-1.5 rounded-md hover:opacity-90 transition-opacity"
                          >
                            <LogOut size={13} /> Force Logout
                          </button>
                        ) : (
                          <span className="text-[0.75rem] text-muted italic">Your session</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table></MobileTableView>
              )}
            </SettingsGrid>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 4: INACTIVITY TIMEOUT, SHIFT RULES & AUTO-LOGOUT POLICY */}
      {/* ========================================================================= */}
      {activeTab === 'inactivity' && (
        <div className="crm-saas-card bg-view-surface p-6 flex flex-col gap-6">
          <div data-panel-toolbar="" className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2.5">
              <Sliders size={20} className="text-accent" />
              <h3 className="m-0 text-[1.15rem] text-ink font-bold">
                Inactivity Auto-Logout & Shift Standard Policy
              </h3>
            </div>
            <span className="text-[0.8rem] text-muted">
              Saved to Supabase & applies company-wide to all logged-in agents
            </span>
          </div>

          {/* Section A: Inactivity Timeout */}
          <div className="pb-5 border-b border-solid border-line">
            <label className="block text-[0.88rem] font-semibold text-ink mb-2">
              Inactivity Auto-Logout Duration (Countdown Timer)
            </label>
            <div className="flex gap-2 flex-wrap items-center">
              {[5, 15, 30, 45, 60, 120].map((mins) => {
                const isSelected = !isCustomTimeout && settings.inactivityTimeoutMinutes === mins;
                return (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => {
                      setIsCustomTimeout(false);
                      setSettings(prev => ({ ...prev, inactivityTimeoutMinutes: mins }));
                    }}
                    className={`px-4 py-2 rounded-lg border border-solid text-[0.88rem] cursor-pointer transition-all tabular-nums ${
                      isSelected
                        ? 'border-accent border-2 bg-indigo-500/10 text-accent font-bold'
                        : 'border-line bg-surface text-ink font-medium hover:bg-raised'
                    }`}
                  >
                    {mins} Minutes
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => {
                  setIsCustomTimeout(true);
                  if (!customTimeoutInput) setCustomTimeoutInput(String(settings.inactivityTimeoutMinutes || 90));
                }}
                className={`px-4 py-2 rounded-lg border border-solid text-[0.88rem] cursor-pointer transition-all ${
                  isCustomTimeout
                    ? 'border-accent border-2 bg-indigo-500/10 text-accent font-bold'
                    : 'border-line bg-surface text-ink font-medium hover:bg-raised'
                }`}
              >
                Custom
              </button>

              {isCustomTimeout && (
                <div className="inline-flex items-center gap-1.5 ml-2">
                  <input
                    type="number"
                    min="1"
                    max="1440"
                    value={customTimeoutInput}
                    onChange={(e) => setCustomTimeoutInput(e.target.value)}
                    placeholder="e.g. 90"
                    className="crm-saas-input w-[90px] px-3 py-2 border border-solid border-accent bg-surface text-ink text-[0.9rem] font-semibold tabular-nums box-border"
                  />
                  <span className="text-[0.85rem] text-muted">Mins</span>
                </div>
              )}
            </div>
          </div>

          {/* Section B: Away Threshold & Pre-Logout Warning */}
          <div className="pb-5 border-b border-solid border-line">
            <label className="block text-[0.88rem] font-semibold text-ink mb-2">
              Away (Idle) Detection & Pre-Logout Warning Threshold
            </label>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-4">
              <div className="p-3.5 bg-surface rounded-lg border border-solid border-line">
                <div className="text-[0.82rem] font-semibold text-ink">Idle / Away Mark Threshold</div>
                <div className="text-[0.76rem] text-muted mt-1">
                  Seconds of no mouse/keyboard activity before user is marked 🟡 Away.
                </div>
                <div className="flex items-center gap-2 mt-2">
                  <input
                    type="number"
                    min="10"
                    max="600"
                    value={settings.idleThresholdSeconds || 60}
                    onChange={(e) => setSettings(prev => ({ ...prev, idleThresholdSeconds: Number(e.target.value) }))}
                    className="crm-saas-input w-20 px-2.5 py-1.5 border border-solid border-line bg-canvas text-ink font-semibold tabular-nums box-border"
                  />
                  <span className="text-[0.82rem] text-muted">Seconds</span>
                </div>
              </div>

              <div className="p-3.5 bg-surface rounded-lg border border-solid border-line">
                <div className="text-[0.82rem] font-semibold text-ink">Pre-Logout Warning Popup</div>
                <div className="text-[0.76rem] text-muted mt-1">
                  Countdown warning modal appears before session auto-terminates.
                </div>
                <div className="flex items-center gap-2 mt-2">
                  <input
                    type="number"
                    min="10"
                    max="300"
                    value={settings.warningSeconds || 60}
                    onChange={(e) => setSettings(prev => ({ ...prev, warningSeconds: Number(e.target.value) }))}
                    className="crm-saas-input w-20 px-2.5 py-1.5 border border-solid border-line bg-canvas text-ink font-semibold tabular-nums box-border"
                  />
                  <span className="text-[0.82rem] text-muted">Seconds</span>
                </div>
              </div>
            </div>
          </div>

          {/* Section C: Office Shift Standard Configuration */}
          <div className="pb-5 border-b border-solid border-line">
            <label className="block text-[0.88rem] font-semibold text-ink mb-2">
              Office Working Hours & Lunch Standard
            </label>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,240px),1fr))] gap-4">
              <div className="p-3.5 bg-surface rounded-lg border border-solid border-line">
                <div className="text-[0.78rem] text-muted">Target Active Work Time</div>
                <div className="text-[1.1rem] font-bold text-accent mt-1 tabular-nums">
                  9 Hours (540 Minutes)
                </div>
              </div>

              <div className="p-3.5 bg-surface rounded-lg border border-solid border-line">
                <div className="text-[0.78rem] text-muted">Designated Lunch Break</div>
                <div className="text-[1.1rem] font-bold text-[var(--spc-view-warning)] mt-1 tabular-nums">
                  30 Minutes
                </div>
              </div>

              <div className="p-3.5 bg-surface rounded-lg border border-solid border-line">
                <div className="text-[0.78rem] text-muted">Total Office Shift Length</div>
                <div className="text-[1.1rem] font-bold text-[var(--spc-view-success)] mt-1 tabular-nums">
                  9 Hours 30 Mins (570m)
                </div>
              </div>
            </div>
          </div>

          {/* Section D: Security Toggles */}
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-4">
            <div data-panel-toolbar="" className="flex items-center justify-between px-4 py-3.5 bg-surface rounded-lg border border-solid border-line">
              <div>
                <div className="font-semibold text-[0.88rem] text-ink">Automatic Logout</div>
                <div className="text-[0.78rem] text-muted tabular-nums">Log out user when countdown reaches 00:00</div>
              </div>
              <input
                type="checkbox"
                checked={settings.enableAutoLogout}
                onChange={(e) => setSettings(prev => ({ ...prev, enableAutoLogout: e.target.checked }))}
                className="w-[18px] h-[18px] cursor-pointer accent-[var(--accent-color)] border-0"
              />
            </div>

            <div data-panel-toolbar="" className="flex items-center justify-between px-4 py-3.5 bg-surface rounded-lg border border-solid border-line">
              <div>
                <div className="font-semibold text-[0.88rem] text-ink">Show Timer in Header</div>
                <div className="text-[0.78rem] text-muted">Users can see countdown clock in topbar</div>
              </div>
              <input
                type="checkbox"
                checked={settings.showTimerInHeader}
                onChange={(e) => setSettings(prev => ({ ...prev, showTimerInHeader: e.target.checked }))}
                className="w-[18px] h-[18px] cursor-pointer accent-[var(--accent-color)] border-0"
              />
            </div>
          </div>

          {/* Save Button */}
          <div className="flex justify-end mt-2">
            <button
              type="button"
              onClick={handleSaveSettings}
              disabled={savingSettings}
              className="crm-saas-btn-primary px-8 py-3 border-0 font-bold text-[0.95rem] inline-flex items-center gap-2 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {savingSettings ? <RefreshCw size={16} className="animate-spin" /> : <ShieldCheck size={18} />}
              {savingSettings ? 'Saving...' : 'Save Inactivity & Shift Rules'}
            </button>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 5: COMPANY BREAK TYPES & CUSTOM RULES POLICY MANAGER */}
      {/* ========================================================================= */}
      {activeTab === 'breaks' && (
        <div className="crm-saas-card bg-view-surface p-6 flex flex-col gap-6">
          <div data-panel-toolbar="" className="flex justify-between items-center flex-wrap gap-3">
            <div>
              <div className="flex items-center gap-2.5">
                <Coffee size={22} className="text-orange-600 shrink-0" />
                <h3 className="m-0 text-[1.15rem] text-ink font-bold">
                  Company Break Types & Policy Rules Manager
                </h3>
              </div>
              <p className="text-muted m-0 mt-1 text-[0.85rem]">
                Configure allowed break types, time limits, daily frequency quotas, or add new custom breaks for agents.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setShowAddBreakModal(true)}
              className="flex items-center gap-1.5 px-4 py-2 bg-orange-600 hover:bg-orange-700 text-white border-0 rounded-lg font-semibold text-[0.88rem] cursor-pointer shadow-sm transition-colors"
            >
              <Plus size={16} />
              <span>Add Custom Break</span>
            </button>
          </div>

          {/* Editable Break Types List */}
          <div className="flex flex-col gap-3">
            {(settings.breakRules || []).map((rule, idx) => (
              <div
                key={rule.id || idx}
                className="flex items-center justify-between px-4 py-3.5 bg-surface border border-solid border-line rounded-[10px] flex-wrap gap-3"
              >
                {/* Icon & Name Input */}
                <div className="flex items-center gap-3 flex-[1_1_260px]">
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setOpenEmojiPickerIdx(openEmojiPickerIdx === idx ? null : idx)}
                      className={`w-[42px] h-[42px] text-[1.4rem] rounded-[10px] border border-solid bg-canvas flex items-center justify-center cursor-pointer shadow-sm [font-family:'Segoe_UI_Emoji','Noto_Color_Emoji','Apple_Color_Emoji',sans-serif] ${
                        openEmojiPickerIdx === idx ? 'border-2 border-orange-600' : 'border-line'
                      }`}
                      title="Click to change icon"
                    >
                      {rule.icon || '☕'}
                    </button>

                    {openEmojiPickerIdx === idx && (
                      <div
                        data-form-grid=""
                        className="absolute top-[calc(100%+6px)] left-0 z-[10000] bg-view-surface border border-solid border-view-border rounded-xl p-2.5 grid grid-cols-6 gap-1.5 shadow-xl w-[230px]"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {EMOJI_OPTIONS.map(em => (
                          <button
                            key={em}
                            type="button"
                            onClick={() => {
                              handleUpdateBreakRule(idx, 'icon', em);
                              setOpenEmojiPickerIdx(null);
                            }}
                            className={`text-[1.3rem] p-1.5 rounded-md border border-solid cursor-pointer flex items-center justify-center [font-family:'Segoe_UI_Emoji','Noto_Color_Emoji','Apple_Color_Emoji',sans-serif] ${
                              rule.icon === em
                                ? 'border-2 border-orange-600 bg-orange-500/15'
                                : 'border-transparent bg-transparent hover:bg-view-raised'
                            }`}
                          >
                            {em}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <input
                    type="text"
                    value={rule.label}
                    onChange={(e) => handleUpdateBreakRule(idx, 'label', e.target.value)}
                    placeholder="Break Label (e.g. Tea Break)"
                    className="crm-saas-input flex-1 px-3 py-2 border border-solid border-line bg-canvas text-ink text-[0.9rem] font-semibold box-border"
                  />
                </div>

                {/* Standard Duration Input & Max Daily Quota & Toggle & Delete */}
                <div className="flex items-center gap-3.5 flex-wrap">
                  {/* Time Limit */}
                  <div className="flex items-center gap-1.5">
                    <span className="text-[0.8rem] text-muted">Limit:</span>
                    <input
                      type="number"
                      min="1"
                      max="180"
                      value={rule.defaultMins || 15}
                      onChange={(e) => handleUpdateBreakRule(idx, 'defaultMins', Number(e.target.value))}
                      className="crm-saas-input w-[58px] px-2 py-1.5 border border-solid border-line bg-canvas text-ink text-[0.85rem] font-bold text-center tabular-nums box-border"
                    />
                    <span className="text-[0.8rem] text-muted">mins</span>
                  </div>

                  {/* Max Times Allowed Per Day */}
                  <div className="flex items-center gap-1.5">
                    <span className="text-[0.8rem] text-muted">Daily Quota:</span>
                    <input
                      type="number"
                      min="0"
                      max="50"
                      value={rule.maxPerDay !== undefined ? rule.maxPerDay : 2}
                      onChange={(e) => handleUpdateBreakRule(idx, 'maxPerDay', Number(e.target.value))}
                      className="crm-saas-input w-[52px] px-1.5 py-1.5 border border-solid border-line bg-canvas text-ink text-[0.85rem] font-bold text-center tabular-nums box-border"
                      title="Maximum times an agent can take this break per day (0 for unlimited)"
                    />
                    <span className="text-[0.8rem] text-muted">
                      {Number(rule.maxPerDay) === 0 ? 'times (∞)' : 'times/day'}
                    </span>
                  </div>

                  {/* Enable / Disable Checkbox */}
                  <label className={`flex items-center gap-1.5 text-[0.8rem] font-semibold cursor-pointer ${
                    rule.enabled !== false ? 'text-[var(--spc-view-success)]' : 'text-view-muted/70'
                  }`}>
                    <input
                      type="checkbox"
                      checked={rule.enabled !== false}
                      onChange={(e) => handleUpdateBreakRule(idx, 'enabled', e.target.checked)}
                      className="accent-emerald-600 w-4 h-4 border-0 cursor-pointer"
                    />
                    <span>{rule.enabled !== false ? 'Active' : 'Disabled'}</span>
                  </label>

                  {/* Delete button */}
                  <button
                    type="button"
                    onClick={() => handleDeleteBreakRule(idx)}
                    className="p-1.5 bg-[var(--spc-view-danger-bg)] text-[var(--spc-view-danger)] border border-solid border-[var(--spc-view-danger-border)] rounded-md cursor-pointer hover:opacity-90 transition-opacity flex items-center justify-center"
                    title="Delete this break type"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Save Button */}
          <div className="flex justify-end mt-2">
            <button
              type="button"
              onClick={handleSaveSettings}
              disabled={savingSettings}
              className="px-8 py-3 bg-orange-600 hover:bg-orange-700 text-white border-0 rounded-lg font-bold text-[0.95rem] cursor-pointer inline-flex items-center gap-2 shadow-md transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {savingSettings ? <RefreshCw size={16} className="animate-spin" /> : <ShieldCheck size={18} />}
              {savingSettings ? 'Saving...' : 'Save Custom Break Rules'}
            </button>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: ADD NEW CUSTOM BREAK TYPE */}
      {/* ========================================================================= */}
      {showAddBreakModal && (
        <div className="crm-saas-modal-backdrop fixed inset-0 z-[99999] p-4 box-border">
          <div data-panel-dialog="" className="crm-saas-modal bg-view-surface max-w-[440px] w-full p-6">
            <div data-panel-toolbar="" className="flex items-center justify-between mb-4 border-b border-solid border-view-border pb-3">
              <div className="flex items-center gap-2">
                <Coffee size={22} className="text-orange-600 shrink-0" />
                <h3 className="m-0 text-[1.15rem] text-view-text font-bold">
                  Add Custom Break Type
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowAddBreakModal(false)}
                className="bg-transparent border-0 cursor-pointer text-view-muted hover:text-view-text p-1 rounded-md flex items-center justify-center transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex flex-col gap-4">
              <div>
                <label className="block text-[0.85rem] font-semibold text-view-text mb-1.5">
                  Choose Emoji Icon:
                </label>
                <div className="flex gap-1.5 flex-wrap mb-2">
                  {EMOJI_OPTIONS.map(em => (
                    <button
                      key={em}
                      type="button"
                      onClick={() => setNewBreakForm(p => ({ ...p, icon: em }))}
                      className={`w-9 h-9 text-[1.25rem] rounded-lg border border-solid cursor-pointer flex items-center justify-center [font-family:'Segoe_UI_Emoji','Noto_Color_Emoji','Apple_Color_Emoji',sans-serif] ${
                        newBreakForm.icon === em
                          ? 'border-2 border-orange-600 bg-orange-500/15'
                          : 'border-view-border bg-view-raised hover:bg-view-surface'
                      }`}
                    >
                      {em}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-[0.85rem] font-semibold text-view-text mb-1.5">
                  Break Name / Reason:
                </label>
                <input
                  type="text"
                  placeholder="e.g. Prayer / Namaz Break"
                  value={newBreakForm.label}
                  onChange={(e) => setNewBreakForm(p => ({ ...p, label: e.target.value }))}
                  className="crm-saas-input w-full box-border px-3 py-2.5 border border-solid border-view-border bg-view-surface text-view-text text-[0.9rem] font-semibold outline-none"
                />
              </div>

              <div>
                <label className="block text-[0.85rem] font-semibold text-view-text mb-1.5">
                  Standard Duration Limit (Minutes):
                </label>
                <input
                  type="number"
                  min="1"
                  max="180"
                  value={newBreakForm.defaultMins}
                  onChange={(e) => setNewBreakForm(p => ({ ...p, defaultMins: e.target.value }))}
                  className="crm-saas-input w-full box-border px-3 py-2.5 border border-solid border-view-border bg-view-surface text-view-text text-[0.9rem] font-semibold tabular-nums outline-none"
                />
              </div>

              <div>
                <label className="block text-[0.85rem] font-semibold text-view-text mb-1.5">
                  Max Times Allowed Per Day (0 for Unlimited):
                </label>
                <input
                  type="number"
                  min="0"
                  max="50"
                  placeholder="e.g. 2 (or 0 for unlimited)"
                  value={newBreakForm.maxPerDay !== undefined ? newBreakForm.maxPerDay : 2}
                  onChange={(e) => setNewBreakForm(p => ({ ...p, maxPerDay: e.target.value }))}
                  className="crm-saas-input w-full box-border px-3 py-2.5 border border-solid border-view-border bg-view-surface text-view-text text-[0.9rem] font-semibold tabular-nums outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 mt-6">
              <button
                type="button"
                onClick={() => setShowAddBreakModal(false)}
                className="crm-saas-btn-secondary px-4 py-2 border border-solid border-view-border text-view-muted font-semibold text-[0.85rem] cursor-pointer"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={handleAddBreakRule}
                className="px-5 py-2 rounded-lg border-0 bg-orange-600 hover:bg-orange-700 text-white font-bold text-[0.85rem] cursor-pointer shadow-sm transition-colors"
              >
                Add Break
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
