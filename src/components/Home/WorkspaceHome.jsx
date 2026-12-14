'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { 
  Sparkles, Clock, CheckSquare, Users, PhoneCall, Truck, 
  AlertTriangle, UserPlus, Navigation, Sliders, ChevronRight, ChevronDown, ChevronUp, Pin,
  ArrowUpRight, ShieldCheck, Calendar, Activity, Zap, Loader2,
  Check, Plus, AlertCircle, ShoppingCart, FileText, Crown, RefreshCw,
  Building2, Bot, PieChart, MessageCircle, Settings2, Edit3
} from 'lucide-react';
import CustomizeHomeModal from './CustomizeHomeModal';
import InstantOrderModal from './modals/InstantOrderModal';
import InstantComplaintModal from './modals/InstantComplaintModal';
import LeadFormModal from '@/components/LeadFormModal';
import InstantDelegationModal from './modals/InstantDelegationModal';
import InstantMissingPunchModal from './modals/InstantMissingPunchModal';
import InstantLeaveModal from './modals/InstantLeaveModal';
import RegisterEndCustomerModal from '@/components/Orders/modals/RegisterEndCustomerModal';
import QuickTaskModal from '@/components/TaskPlanner/QuickTaskModal';
import { createTaskPlannerItem } from '@/app/actions/taskPlanner';
import { getAllTenantsWithSubscriptions } from '@/app/actions/saasSubscription';
import {
  getPermittedWidgets,
  getPermittedActionsCatalog,
  getPermittedShortcutsCatalog,
  loadUserHomePrefs,
  isHomeTabPermitted,
  isHomeSubTabPermitted
} from './homeWidgetsConfig';
import { getTodayAttendance, punchIn, punchOut } from '@/app/actions/attendance';
import { canPerformOfflineAction, enqueueOfflineAction, showSyncToast } from '@/utils/offlineSync';
import { checkIsMasterAdmin } from '@/utils/permissionUtils';

function isOfflineNetworkError(err) {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  const msg = String(err?.message || '');
  if (msg.includes('Failed to find Server Action') || msg.includes('older or newer deployment')) return false;
  return err?.name === 'TypeError' || /failed to fetch|network\s*error|load\s*failed|fetch failed|network request failed/i.test(msg);
}

// Helper to format ISO strings, UTC times, or raw time values to clean IST 12-hour format (e.g. 10:52 PM)
function formatISTDisplayTime(timeVal) {
  if (!timeVal) return '';
  const str = String(timeVal).trim();
  // If already formatted like "10:52 PM" or "10:52 AM", return clean
  if (/^\d{1,2}:\d{2}(:\d{2})?\s*(AM|PM)$/i.test(str)) {
    return str.replace(/:\d{2}\s*(AM|PM)/i, ' $1');
  }
  // If ISO string or valid date string (e.g. 2026-11-22T17:22:00.513+00:00)
  try {
    const d = new Date(str);
    if (!isNaN(d.getTime())) {
      return d.toLocaleTimeString('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
      });
    }
  } catch (_e) {}
  // If "17:22" or "17:22:00" (24h time without date)
  if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(str)) {
    const parts = str.split(':');
    const h = parseInt(parts[0], 10);
    const m = parts[1];
    const ampm = h >= 12 ? 'PM' : 'AM';
    const h12 = h % 12 || 12;
    return `${h12}:${m} ${ampm}`;
  }
  return str;
}

/** Resolve greeting phrase strictly in Indian Standard Time (Asia/Kolkata). */
function getISTGreeting(date = new Date()) {
  try {
    const hour = parseInt(
      new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Kolkata',
        hour: 'numeric',
        hourCycle: 'h23'
      }).format(date),
      10
    );
    if (Number.isNaN(hour)) return 'Hello';
    if (hour >= 5 && hour < 12) return 'Good Morning';
    if (hour >= 12 && hour < 17) return 'Good Afternoon';
    return 'Good Evening';
  } catch (_e) {
    return 'Hello';
  }
}

const ALL_ORDER_PIPELINE_STAGES = [
  { id: 'S01', label: 'S01 - Order Confirmation' },
  { id: 'S02', label: 'S02 - PI Generation' },
  { id: 'S03', label: 'S03 - PI Shared' },
  { id: 'S04', label: 'S04 - Request Advance' },
  { id: 'S05', label: 'S05 - Receive Advance' },
  { id: 'S06', label: 'S06 - Stock & Production' },
  { id: 'S07', label: 'S07 - Product Status' },
  { id: 'S08', label: 'S08 - Quality Check' },
  { id: 'S09', label: 'S09 - Request Balance' },
  { id: 'S10', label: 'S10 - Receive Balance' },
  { id: 'S11', label: 'S11 - Ready for Dispatch' },
  { id: 'S12', label: 'S12 - Dispatch Material' },
  { id: 'S13', label: 'S13 - Delivered' }
];

const ALL_LEAD_DATA_STAGES = [
  { id: '01', fullStage: '01 - New Stage', label: '01 - New' },
  { id: '02', fullStage: '02 - Contact Stage', label: '02 - Contact' },
  { id: '03', fullStage: '03 - Qualification Stage', label: '03 - Qual' },
  { id: '04', fullStage: '04 - Follow Up Stage', label: '04 - Follow Up' },
  { id: '05', fullStage: '05 - Sales Process Stage', label: '05 - Process' },
  { id: '06', fullStage: '06 - Conversion Stage', label: '06 - Conversion' },
  { id: '07', fullStage: '07 - Final Stage', label: '07 - Final' },
  { id: '08', fullStage: '08 - Transfer to Party', label: '08 - Party' }
];

const ALL_COMPLAINT_STAGES = [
  { id: 'C01', label: 'C01 - Logged' },
  { id: 'C02', label: 'C02 - RCA' },
  { id: 'C03', label: 'C03 - Deputed' },
  { id: 'C04', label: 'C04 - Job Card' },
  { id: 'C05', label: 'C05 - OTP' },
  { id: 'C06', label: 'C06 - Closed' }
];

const ALL_RECRUITER_STAGES = [
  { id: 'S00', label: 'S00 - Requirements Received' },
  { id: 'S01', label: 'S01 - JDs Prepared & Posted' },
  { id: 'S02', label: 'S02 - Resume Filtered' },
  { id: 'S03', label: 'S03 - Interview Executed' },
  { id: 'S04', label: 'S04 - Test Results' },
  { id: 'S05', label: 'S05 - Final Confirmation' },
  { id: 'S06', label: 'S06 - Salary Negotiation' },
  { id: 'S07', label: 'S07 - Shortlisted' },
  { id: 'S08', label: 'S08 - LOI Released' },
  { id: 'S09', label: 'S09 - Joined' },
  { id: 'S10', label: 'S10 - Document Collection' },
  { id: 'S11', label: 'S11 - Emp ID & Mapping' },
  { id: 'S12', label: 'S12 - Working Rating' }
];

export default function WorkspaceHome({
  userName = 'Employee',
  userRole = 'User',
  userId = 'default',
  userEmail = '',
  moduleAccess = {},
  tenantEntitlements = null,
  tenantId = '',
  tenantName = '',
  userCompany = '',
  teamMembers = [],
  onNavigate = () => {}
}) {
  const [isCustomizeModalOpen, setIsCustomizeModalOpen] = useState(false);
  const [customizeInitialTab, setCustomizeInitialTab] = useState('cards');
  const [isOrderModalOpen, setIsOrderModalOpen] = useState(false);
  const [isComplaintModalOpen, setIsComplaintModalOpen] = useState(false);
  const [isLeadModalOpen, setIsLeadModalOpen] = useState(false);
  const [isDelegationModalOpen, setIsDelegationModalOpen] = useState(false);
  const [isMissingPunchModalOpen, setIsMissingPunchModalOpen] = useState(false);
  const [isLeaveModalOpen, setIsLeaveModalOpen] = useState(false);
  const [isTaskPlannerModalOpen, setIsTaskPlannerModalOpen] = useState(false);
  const [isEndCustomerModalOpen, setIsEndCustomerModalOpen] = useState(false);

  const openCustomize = (tab = 'cards') => {
    setCustomizeInitialTab(tab);
    setIsCustomizeModalOpen(true);
  };

  // Master Admin live platform telemetry state
  const [masterTenants, setMasterTenants] = useState([]);
  const [loadingMasterStats, setLoadingMasterStats] = useState(false);
  const [masterStatsLoaded, setMasterStatsLoaded] = useState(false);

  // Instant Actions / Pages Auto-Hide + Expand state (default ON on mobile <= 768px, persisted per user)
  const quickPanelStorageKey = `spc_user_home_quick_autohide_${userId}`;
  const [quickPanelAutoHide, setQuickPanelAutoHide] = useState(() => {
    try {
      if (typeof window !== 'undefined') {
        const saved = localStorage.getItem(quickPanelStorageKey);
        if (saved === '1') return true;
        if (saved === '0') return false;
        return window.innerWidth <= 768;
      }
    } catch (_e) {}
    return false;
  });
  const [quickPanelExpanded, setQuickPanelExpanded] = useState(() => !quickPanelAutoHide);
  const quickPanelRef = useRef(null);

  useEffect(() => {
    if (!quickPanelAutoHide || !quickPanelExpanded) return;
    const collapseOnOutsideOrScroll = (e) => {
      if (e.type === 'scroll' && quickPanelRef.current?.contains(e.target)) return;
      if (e.type === 'mousedown' || e.type === 'touchstart') {
        if (quickPanelRef.current?.contains(e.target)) return;
      }
      setQuickPanelExpanded(false);
    };
    document.addEventListener('mousedown', collapseOnOutsideOrScroll);
    document.addEventListener('touchstart', collapseOnOutsideOrScroll, { passive: true });
    window.addEventListener('scroll', collapseOnOutsideOrScroll, true);
    return () => {
      document.removeEventListener('mousedown', collapseOnOutsideOrScroll);
      document.removeEventListener('touchstart', collapseOnOutsideOrScroll);
      window.removeEventListener('scroll', collapseOnOutsideOrScroll, true);
    };
  }, [quickPanelAutoHide, quickPanelExpanded]);

  const toggleQuickAutoHide = (e) => {
    e?.stopPropagation?.();
    const nextAutoHide = !quickPanelAutoHide;
    setQuickPanelAutoHide(nextAutoHide);
    setQuickPanelExpanded(!nextAutoHide);
    try {
      if (typeof window !== 'undefined') {
        localStorage.setItem(quickPanelStorageKey, nextAutoHide ? '1' : '0');
      }
    } catch (_e) {}
  };

  const handleQuickButtonPress = (actionFn) => {
    if (typeof actionFn === 'function') actionFn();
    if (quickPanelAutoHide) {
      setQuickPanelExpanded(false);
    }
  };

  // Attendance live status
  const [todayAttendance, setTodayAttendance] = useState(null);
  const [loadingAttendance, setLoadingAttendance] = useState(false);
  const [punching, setPunching] = useState(false);
  const [punchNotice, setPunchNotice] = useState(null);

  const rLower = String(userRole || '').trim().toLowerCase();
  const isMasterAdminUser = checkIsMasterAdmin(moduleAccess, userRole, userEmail);
  const isAdmin = isMasterAdminUser || rLower === 'admin' || rLower === 'superadmin' || rLower === 'super_admin';

  const permittedWidgets = useMemo(
    () => getPermittedWidgets(moduleAccess, userRole, tenantEntitlements, tenantId, userEmail),
    [moduleAccess, userRole, tenantEntitlements, tenantId, userEmail]
  );
  const permittedActions = useMemo(
    () => getPermittedActionsCatalog(moduleAccess, userRole, tenantEntitlements, tenantId, userEmail),
    [moduleAccess, userRole, tenantEntitlements, tenantId, userEmail]
  );
  const permittedShortcuts = useMemo(
    () => getPermittedShortcutsCatalog(moduleAccess, userRole, tenantEntitlements, tenantId, userEmail),
    [moduleAccess, userRole, tenantEntitlements, tenantId, userEmail]
  );

  // Unified per-user Home preferences (respects explicit user deselections & revocations)
  const [homePrefs, setHomePrefs] = useState(() =>
    loadUserHomePrefs(userId, permittedWidgets, permittedActions, permittedShortcuts, isMasterAdminUser)
  );

  // Re-validate saved prefs whenever userId or permissions change (never forces back widgets user turned off)
  useEffect(() => {
    setHomePrefs(loadUserHomePrefs(userId, permittedWidgets, permittedActions, permittedShortcuts, isMasterAdminUser));
  }, [userId, permittedWidgets, permittedActions, permittedShortcuts, isMasterAdminUser]);

  const enabledWidgetIds = homePrefs.enabledWidgetIds;

  // Master Admin live platform summary loader (strictly Master Admin only, non-blocking)
  const loadMasterPlatformPulse = useCallback(async () => {
    if (!isMasterAdminUser) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    setLoadingMasterStats(true);
    try {
      const res = await getAllTenantsWithSubscriptions();
      if (res?.success && Array.isArray(res.tenants)) {
        setMasterTenants(res.tenants);
        setMasterStatsLoaded(true);
      }
    } catch (err) {
      console.warn('WorkspaceHome master pulse warning:', err?.message || err);
    } finally {
      setLoadingMasterStats(false);
    }
  }, [isMasterAdminUser]);

  useEffect(() => {
    if (isMasterAdminUser && !masterStatsLoaded) {
      loadMasterPlatformPulse();
    }
  }, [isMasterAdminUser, masterStatsLoaded, loadMasterPlatformPulse]);

  // Load today's attendance record
  const loadTodayAttendance = useCallback(async () => {
    if (!userEmail) return;
    try {
      const normEmail = userEmail.trim().toLowerCase();
      const todayDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
      let localCached = null;

      // 1. Try local cache first for 0ms initial render
      if (typeof window !== 'undefined') {
        const cached = localStorage.getItem(`att_today_record_${tenantId}_${normEmail}_${todayDate}`) ||
                       localStorage.getItem(`att_today_record_${normEmail}_${todayDate}`) ||
                       localStorage.getItem(`att_today_record_${tenantId}_${normEmail}`) ||
                       localStorage.getItem(`att_today_record_${normEmail}`);
        if (cached) {
          try {
            const parsed = JSON.parse(cached);
            if (!parsed?.attendance_date || parsed.attendance_date === todayDate) {
              localCached = parsed;
              setTodayAttendance(parsed);
            }
          } catch (_e) {}
        }
      }

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setLoadingAttendance(false);
        return;
      }

      setLoadingAttendance(true);
      const res = await getTodayAttendance(userEmail, userId, tenantId, userCompany);
      if (res?.data) {
        const awaitingSync = (localCached?._offlinePending === 'IN' && !res.data?.in_time) ||
          (localCached?._offlinePending === 'OUT' && !res.data?.out_time);
        const finalRec = awaitingSync ? localCached : res.data;
        setTodayAttendance(finalRec);
        if (typeof window !== 'undefined') {
          try {
            localStorage.setItem(`att_today_record_${tenantId}_${normEmail}_${todayDate}`, JSON.stringify(finalRec));
          } catch {}
        }
      } else if (res && !res.error && (res.in_time || res.punch_in_time || res.id)) {
        setTodayAttendance(res);
        if (typeof window !== 'undefined') {
          try {
            localStorage.setItem(`att_today_record_${tenantId}_${normEmail}_${todayDate}`, JSON.stringify(res));
          } catch {}
        }
      } else if (res?.success && !res.data && localCached?._offlinePending) {
        setTodayAttendance(localCached);
      }
    } catch (err) {
      console.warn('WorkspaceHome attendance fetch warning:', err);
    } finally {
      setLoadingAttendance(false);
    }
  }, [userEmail, userId, tenantId, userCompany]);

  useEffect(() => {
    loadTodayAttendance();
    const handleSync = () => { loadTodayAttendance(); };
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', handleSync);
      window.addEventListener('storage', handleSync);
      window.addEventListener('attendance_updated', handleSync);
    }
    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', handleSync);
        window.removeEventListener('storage', handleSync);
        window.removeEventListener('attendance_updated', handleSync);
      }
    };
  }, [loadTodayAttendance]);

  // Direct Punch In / Out Action (with full Offline Sync Center fallback)
  const handleDirectPunch = async (type = 'IN') => {
    if (!userEmail || punching) return;
    setPunching(true);
    setPunchNotice(null);

    const saveHomeOfflinePunch = async () => {
      const check = canPerformOfflineAction('attendancePunch');
      if (!check.allowed) {
        setPunchNotice({ type: 'error', message: check.reason });
        showSyncToast(check.reason, 'error', 6000);
        return false;
      }

      const now = new Date();
      const nowIso = now.toISOString();
      const todayDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);
      const normEmail = userEmail.trim().toLowerCase();
      const isOut = type === 'OUT';

      if (isOut && !todayAttendance?.in_time) {
        setPunchNotice({ type: 'error', message: 'Punch In record missing for Punch Out.' });
        return false;
      }

      const totalMinutes = isOut && todayAttendance?.in_time
        ? Math.max(0, Math.round((now.getTime() - new Date(todayAttendance.in_time).getTime()) / 60000))
        : 0;

      const offlinePayload = {
        email: normEmail,
        userId,
        empName: userName,
        tenant_id: tenantId,
        attendance_date: todayDate,
        ...(isOut
          ? {
              out_time: nowIso,
              out_location: 'Home Workspace Quick Punch',
              out_method: 'WEB_PUNCH',
              total_working_minutes: totalMinutes
            }
          : {
              in_time: nowIso,
              in_location: 'Home Workspace Quick Punch',
              in_method: 'WEB_PUNCH'
            }),
        status: todayAttendance?.status || 'PRESENT',
        remarks: todayAttendance?.remarks || 'Home Workspace Quick Punch (Offline)'
      };

      const queued = await enqueueOfflineAction('create', 'attendance', offlinePayload);
      if (!queued) {
        setPunchNotice({ type: 'error', message: 'Offline storage could not confirm this punch. Please retry.' });
        return false;
      }

      const localRecord = {
        ...(todayAttendance || {}),
        id: todayAttendance?.id || `temp-${Date.now()}`,
        tenant_id: tenantId,
        emp_name: userName,
        email: normEmail,
        attendance_date: todayDate,
        in_time: isOut ? todayAttendance.in_time : nowIso,
        out_time: isOut ? nowIso : null,
        total_working_minutes: isOut ? totalMinutes : 0,
        status: offlinePayload.status,
        remarks: offlinePayload.remarks,
        _offlinePending: type
      };

      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(`att_today_record_${tenantId}_${normEmail}_${todayDate}`, JSON.stringify(localRecord));
          window.dispatchEvent(new CustomEvent('attendance_updated'));
          window.dispatchEvent(new CustomEvent('crm_attendance_changed', { detail: { type, record: localRecord } }));
        } catch {}
      }
      setTodayAttendance(localRecord);

      const timeNow = now.toLocaleTimeString('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
      });
      setPunchNotice({
        type: 'success',
        message: `⚡ Offline Punch ${type.toLowerCase()} saved at ${timeNow}! Sync pending in Offline Sync Center.`
      });
      showSyncToast(`⚡ Offline Punch-${isOut ? 'Out' : 'In'} saved in Offline Sync Center & auto-syncing!`, 'info', 4500);
      return true;
    };

    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await saveHomeOfflinePunch();
        return;
      }

      const punchFn = type === 'IN' ? punchIn : punchOut;
      const res = await punchFn({
        email: userEmail,
        userId,
        empName: userName,
        userCompany,
        method: 'WEB_PUNCH',
        tenantId,
        location: 'Home Workspace Quick Punch'
      });

      if (res?.success) {
        const timeNow = new Date().toLocaleTimeString('en-IN', {
          timeZone: 'Asia/Kolkata',
          hour: '2-digit',
          minute: '2-digit',
          hour12: true
        });
        setPunchNotice({
          type: 'success',
          message: `✓ Punched ${type.toLowerCase()} successfully at ${timeNow}!`
        });
        if (typeof window !== 'undefined') {
          try {
            window.dispatchEvent(new CustomEvent('attendance_updated'));
            window.dispatchEvent(new CustomEvent('crm_attendance_changed', { detail: { type, record: res.data || null } }));
          } catch {}
        }
        await loadTodayAttendance();
      } else {
        setPunchNotice({
          type: 'error',
          message: res?.error || `Failed to punch ${type.toLowerCase()}`
        });
      }
    } catch (err) {
      if (isOfflineNetworkError(err)) {
        await saveHomeOfflinePunch();
      } else {
        setPunchNotice({
          type: 'error',
          message: err.message || 'Error executing punch'
        });
      }
    } finally {
      setPunching(false);
      setTimeout(() => {
        setPunchNotice(null);
      }, 5000);
    }
  };

  // Current IST Date/Time & Greeting
  const [istTimeStr, setIstTimeStr] = useState('');
  const [istGreeting, setIstGreeting] = useState('Hello');
  useEffect(() => {
    const updateTime = () => {
      try {
        const now = new Date();
        const datePart = now.toLocaleDateString('en-IN', {
          timeZone: 'Asia/Kolkata',
          weekday: 'short',
          day: 'numeric',
          month: 'short',
          year: 'numeric'
        });
        const timePart = now.toLocaleTimeString('en-IN', {
          timeZone: 'Asia/Kolkata',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: true
        });
        setIstTimeStr(`${datePart} • ${timePart} IST`);
        setIstGreeting(getISTGreeting(now));
      } catch (_e) {}
    };
    updateTime();
    const timer = setInterval(updateTime, 1000);
    return () => clearInterval(timer);
  }, []);

  const visibleWidgets = useMemo(() => {
    return permittedWidgets.filter(w => enabledWidgetIds.includes(w.id));
  }, [permittedWidgets, enabledWidgetIds]);

  const canTab = useCallback(
    (tabId) => isHomeTabPermitted(tabId, moduleAccess, userRole, tenantEntitlements, tenantId, userEmail),
    [moduleAccess, userRole, tenantEntitlements, tenantId, userEmail]
  );
  const canSubTab = useCallback(
    (modId, subId) => isHomeSubTabPermitted(modId, subId, moduleAccess, userRole, tenantEntitlements, tenantId, userEmail),
    [moduleAccess, userRole, tenantEntitlements, tenantId, userEmail]
  );

  const canAddLead = canTab('registration');
  const canLeads = canTab('leads');
  const canCall = canTab('callcenter');
  const canAttendance = canTab('attendance');
  const canChecklist = canTab('checklist');
  const canDelegation = canTab('delegation');
  const canPipeline = canTab('channel_ops');
  const canFieldForce = canTab('field_force');
  const canRecruiter = canTab('recruiter');
  const canTaskPlanner = canTab('task_planner');

  // Permitted Stages as per access
  const permittedOrderStages = useMemo(() => {
    if (isAdmin) return ALL_ORDER_PIPELINE_STAGES;
    const subs = moduleAccess?.channel_ops?.sub_items || moduleAccess?.party?.sub_items;
    if (!subs || Object.keys(subs).length === 0) return ALL_ORDER_PIPELINE_STAGES;
    const filtered = ALL_ORDER_PIPELINE_STAGES.filter(stg => {
      const lower = stg.id.toLowerCase();
      return subs[lower]?.view !== false && subs[stg.id]?.view !== false;
    });
    return filtered.length > 0 ? filtered : ALL_ORDER_PIPELINE_STAGES;
  }, [isAdmin, moduleAccess]);

  const permittedLeadStages = useMemo(() => {
    if (isAdmin) return ALL_LEAD_DATA_STAGES;
    const leadsAccess = moduleAccess?.leads || {};
    const assignedSteps = leadsAccess.assigned_steps && leadsAccess.assigned_steps.length > 0 
      ? leadsAccess.assigned_steps 
      : Object.keys(leadsAccess.sub_items || {}).filter(k => k !== 'lead_dashboard' && k !== 'hourly_work' && leadsAccess.sub_items[k]?.view === true);
    
    if (assignedSteps.length > 0) {
      const filtered = ALL_LEAD_DATA_STAGES.filter(stg => {
        return assignedSteps.some(step => 
          step.includes(stg.id) || step.toLowerCase().includes(stg.label.toLowerCase()) || step === stg.fullStage
        );
      });
      return filtered.length > 0 ? filtered : ALL_LEAD_DATA_STAGES;
    }
    return ALL_LEAD_DATA_STAGES;
  }, [isAdmin, moduleAccess]);

  const permittedComplaintStages = useMemo(() => {
    if (isAdmin) return ALL_COMPLAINT_STAGES;
    const subs = moduleAccess?.channel_ops?.sub_items || moduleAccess?.party?.sub_items;
    if (!subs || Object.keys(subs).length === 0) return ALL_COMPLAINT_STAGES;
    const filtered = ALL_COMPLAINT_STAGES.filter(stg => {
      const lower = stg.id.toLowerCase();
      return subs[lower]?.view !== false && subs[stg.id]?.view !== false;
    });
    return filtered.length > 0 ? filtered : ALL_COMPLAINT_STAGES;
  }, [isAdmin, moduleAccess]);

  const permittedRecruiterStages = useMemo(() => {
    if (isAdmin) return ALL_RECRUITER_STAGES;
    const recAccess = moduleAccess?.recruiter || {};
    const allowed = recAccess.assigned_steps;
    if (Array.isArray(allowed) && allowed.length > 0) {
      const filtered = ALL_RECRUITER_STAGES.filter(stg => allowed.includes(stg.id));
      return filtered.length > 0 ? filtered : ALL_RECRUITER_STAGES;
    }
    return ALL_RECRUITER_STAGES;
  }, [isAdmin, moduleAccess]);

  const isWidgetVisible = (widgetId) => visibleWidgets.some(w => w.id === widgetId);

  const rawIn = todayAttendance?.in_time || todayAttendance?.punch_in_time || todayAttendance?.first_in;
  const rawOut = todayAttendance?.out_time || todayAttendance?.punch_out_time || todayAttendance?.last_out;
  const attInTime = formatISTDisplayTime(rawIn);
  const attOutTime = formatISTDisplayTime(rawOut);

  // Multi-punch privilege — same 3-path check as AttendanceModule (Punch Station)
  const allowMultiPunch = Boolean(
    moduleAccess?.allow_multi_punch ||
    moduleAccess?.attendance?.allow_multi_punch ||
    moduleAccess?.powers?.allow_multi_punch
  );
  // After punch-out: multi-punch user can re-punch in; single-punch user is done
  const isShiftDone = Boolean(attOutTime && !allowMultiPunch);
  const canRePunchIn = Boolean(attOutTime && allowMultiPunch);

  const triggerActionById = useCallback((actionId) => {
    switch (actionId) {
      case 'action_lead': setIsLeadModalOpen(true); break;
      case 'action_order': setIsOrderModalOpen(true); break;
      case 'action_complaint': setIsComplaintModalOpen(true); break;
      case 'action_end_customer': setIsEndCustomerModalOpen(true); break;
      case 'action_delegation': setIsDelegationModalOpen(true); break;
      case 'action_task_planner': setIsTaskPlannerModalOpen(true); break;
      case 'action_leave': setIsLeaveModalOpen(true); break;
      case 'action_missing_punch': setIsMissingPunchModalOpen(true); break;
      default: break;
    }
  }, []);

  const renderActionIcon = (iconName, size = 12) => {
    switch (iconName) {
      case 'UserPlus': return <UserPlus size={size} />;
      case 'Truck': return <Truck size={size} />;
      case 'AlertTriangle': return <AlertTriangle size={size} />;
      case 'Building2': return <Building2 size={size} />;
      case 'Users': return <Users size={size} />;
      case 'Calendar': return <Calendar size={size} />;
      case 'FileText': return <FileText size={size} />;
      default: return <Plus size={size} />;
    }
  };

  const renderShortcutIcon = (tabId, color) => {
    const style = { flexShrink: 0, color: color || 'var(--spc-home-blue, #2563eb)' };
    switch (tabId) {
      case 'leads': return <Activity size={12} style={style} />;
      case 'channel_ops': return <Truck size={12} style={style} />;
      case 'attendance': return <Clock size={12} style={style} />;
      case 'checklist': return <CheckSquare size={12} style={style} />;
      case 'task_planner': return <Calendar size={12} style={style} />;
      case 'delegation': return <Users size={12} style={style} />;
      case 'callcenter':
      case 'calladmin':
      case 'call_contacts': return <PhoneCall size={12} style={style} />;
      case 'field_force': return <Navigation size={12} style={style} />;
      case 'recruiter': return <UserPlus size={12} style={style} />;
      case 'saas_master': return <Crown size={12} style={style} />;
      case 'config_master': return <ShieldCheck size={12} style={style} />;
      case 'party': return <Building2 size={12} style={style} />;
      case 'dashboard': return <PieChart size={12} style={style} />;
      case 'ai':
      case 'aiadmin':
      case 'aiknowledgebase':
      case 'aicallcenter': return <Bot size={12} style={style} />;
      case 'whatsapp_official':
      case 'whatsapp_unofficial':
      case 'email_config': return <MessageCircle size={12} style={style} />;
      case 'settings': return <Settings2 size={12} style={style} />;
      default: return <Navigation size={12} style={style} />;
    }
  };

  const permittedActionsMap = useMemo(
    () => new Map(permittedActions.map(a => [a.id, a])),
    [permittedActions]
  );
  const permittedShortcutsMap = useMemo(
    () => new Map(permittedShortcuts.map(s => [s.id, s])),
    [permittedShortcuts]
  );

  const visibleQuickActions = useMemo(() => {
    return (homePrefs.enabledActionIds || [])
      .map(id => permittedActionsMap.get(id))
      .filter(Boolean)
      .map(act => ({
        ...act,
        onClick: () => triggerActionById(act.id),
        iconEl: renderActionIcon(act.icon, 12)
      }));
  }, [homePrefs.enabledActionIds, permittedActionsMap, triggerActionById]);

  const visibleQuickPages = useMemo(() => {
    return (homePrefs.pinnedShortcutIds || [])
      .map(id => permittedShortcutsMap.get(id))
      .filter(Boolean)
      .map(sc => ({
        ...sc,
        onClick: () => onNavigate(sc.tab, sc.subTab, sc.stage),
        iconEl: renderShortcutIcon(sc.tab, sc.color)
      }));
  }, [homePrefs.pinnedShortcutIds, permittedShortcutsMap, onNavigate]);

  // Master Admin derived metrics from live tenants
  const masterMetrics = useMemo(() => {
    const activeClients = masterTenants.filter(t => t.status !== 'DELETED' && t.status !== 'DRAFT');
    const activeCount = activeClients.filter(t => t.status === 'ACTIVE').length;
    const totalActiveUsers = activeClients.reduce((sum, t) => sum + (Number(t.active_users_count) || 0), 0);
    const pendingRequestsCount = activeClients.reduce((sum, t) => sum + (Array.isArray(t.pending_requests) ? t.pending_requests.length : 0), 0);
    const trialsOrExpiringCount = activeClients.filter(t => !t.is_master_hq && ['TRIAL', 'EXPIRING_SOON', 'EXPIRED', 'GRACE_PERIOD'].includes(t.status)).length;
    return {
      totalClients: activeClients.length,
      activeCount,
      totalActiveUsers,
      pendingRequestsCount,
      trialsOrExpiringCount,
      topClients: activeClients.slice(0, 6)
    };
  }, [masterTenants]);

  // Reusable clean Multi-Action Module Card renderer for expanded CRM modules
  const renderModuleCard = ({
    id,
    title,
    badge,
    description,
    color,
    icon,
    chips = [],
    primaryAction = null,
    secondaryAction = null
  }) => {
    if (!isWidgetVisible(id)) return null;
    const allowedChips = chips.filter(c => c.show !== false);
    return (
      <div
        key={id}
        style={{
          background: 'var(--bg-surface, #ffffff)',
          borderRadius: '11px',
          border: `1px solid ${color}35`,
          padding: '0.7rem 0.8rem',
          boxShadow: '0 2px 6px -1px rgba(0, 0, 0, 0.03)',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between'
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.4rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', minWidth: 0 }}>
              <div style={{
                width: '26px', height: '26px', borderRadius: '7px',
                background: `linear-gradient(135deg, ${color}22, ${color}40)`,
                border: `1px solid ${color}50`, color,
                display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0
              }}>
                {icon}
              </div>
              <h3 style={{ fontSize: '0.88rem', fontWeight: 700, margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {title}
              </h3>
            </div>
            {badge && (
              <span style={{
                fontSize: '0.67rem',
                fontWeight: 700,
                color,
                background: `color-mix(in srgb, ${color} 13%, var(--bg-surface, #ffffff))`,
                padding: '1px 7px',
                borderRadius: '999px',
                border: `1px solid color-mix(in srgb, ${color} 28%, transparent)`,
                whiteSpace: 'nowrap',
                flexShrink: 0
              }}>
                {badge}
              </span>
            )}
          </div>
          {description && (
            <p style={{ margin: '0.38rem 0 0 0', fontSize: '0.76rem', lineHeight: 1.35, color: 'var(--text-secondary, #64748b)' }}>
              {description}
            </p>
          )}
          {allowedChips.length > 0 && (
            <div style={{ marginTop: '0.45rem' }}>
              <div style={{ fontSize: '0.66rem', fontWeight: 700, color: 'var(--text-secondary, #64748b)', marginBottom: '0.22rem', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                <Zap size={10} style={{ color }} />
                <span>Quick Jump:</span>
              </div>
              <div className="spc-home-stage-row" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.24rem', alignItems: 'center' }}>
                {allowedChips.map(ch => (
                  <button
                    key={ch.label}
                    type="button"
                    className="spc-home-stage-chip"
                    onClick={ch.onClick}
                    title={ch.title || ch.label}
                    style={{
                      padding: '0.16rem 0.42rem',
                      borderRadius: '5px',
                      backgroundColor: `${color}12`,
                      border: `1px solid ${color}30`,
                      color,
                      fontSize: '0.68rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    {ch.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        {(primaryAction || secondaryAction) && (
          <div className="spc-home-card-actions" style={{ marginTop: '0.55rem', display: 'flex', gap: '0.4rem' }}>
            {primaryAction && (
              <button
                type="button"
                onClick={primaryAction.onClick}
                style={{
                  flex: 1.2, padding: '0.4rem 0.55rem', borderRadius: '7px',
                  background: `linear-gradient(135deg, ${color} 0%, ${color}dd 100%)`,
                  color: '#ffffff', fontWeight: 700, fontSize: '0.78rem', border: 'none', cursor: 'pointer',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.3rem',
                  boxShadow: `0 2px 4px ${color}33`
                }}
              >
                {primaryAction.icon}
                <span>{primaryAction.label}</span>
              </button>
            )}
            {secondaryAction && (
              <button
                type="button"
                onClick={secondaryAction.onClick}
                style={{
                  padding: '0.4rem 0.65rem', borderRadius: '7px',
                  background: 'none', border: '1px solid var(--border-light, #e2e8f0)',
                  color: 'var(--text-secondary, #64748b)', fontWeight: 600, fontSize: '0.74rem', cursor: 'pointer',
                  display: 'flex', alignItems: 'center', gap: '0.2rem'
                }}
              >
                <span>{secondaryAction.label}</span>
                <ArrowUpRight size={12} />
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="spc-workspace-home" style={{
      padding: '0',
      width: '100%',
      display: 'flex',
      flexDirection: 'column',
      gap: '0.45rem',
      color: 'var(--text-primary, #0f172a)'
    }}>
      {/* 1. Header Greeting & Status Bar (Single-Line Strip) */}
      <div className="spc-home-greeting" style={{
        background: 'linear-gradient(135deg, rgba(37, 99, 235, 0.08) 0%, rgba(99, 102, 241, 0.08) 50%, rgba(168, 85, 247, 0.05) 100%)',
        border: '1px solid rgba(99, 102, 241, 0.18)',
        borderRadius: '10px',
        padding: '0.38rem 0.7rem',
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '0.35rem 0.65rem',
        boxShadow: '0 2px 10px -2px rgba(0, 0, 0, 0.04)'
      }}>
        <div style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: '0.25rem 0.5rem',
          flex: 1,
          minWidth: 0
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            <span style={{ fontSize: '1.05rem', lineHeight: 1 }}>👋</span>
            <h1 className="spc-home-title" style={{
              fontSize: '0.98rem',
              lineHeight: 1.2,
              fontWeight: 800,
              margin: 0,
              letterSpacing: '-0.02em',
              color: 'var(--spc-home-text)',
              whiteSpace: 'nowrap'
            }}>
              {istGreeting}, {userName || 'Colleague'}!
            </h1>
          </div>
          <div className="spc-home-meta" style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: '0.22rem 0.45rem',
            marginTop: 0,
            fontSize: '0.72rem',
            color: 'var(--text-secondary, #64748b)'
          }}>
            <span className="spc-home-lead-sep" style={{ opacity: 0.5 }}>•</span>
            <span style={{ display: 'flex', alignItems: 'center', gap: '0.24rem', fontWeight: 500, whiteSpace: 'nowrap' }}>
              <Clock className="spc-home-accent-icon" size={12} color="#3b82f6" />
              {istTimeStr || 'IST'}
            </span>
            <span style={{ opacity: 0.5 }}>•</span>
            <span className="spc-home-role" style={{
              fontWeight: 700,
              color: isMasterAdminUser ? '#b45309' : 'var(--spc-home-violet, var(--accent-color, #4f46e5))',
              background: isMasterAdminUser
                ? 'color-mix(in srgb, #f59e0b 16%, var(--bg-surface, #ffffff))'
                : 'color-mix(in srgb, #4f46e5 14%, var(--bg-surface, #ffffff))',
              border: isMasterAdminUser
                ? '1px solid color-mix(in srgb, #d97706 35%, transparent)'
                : '1px solid color-mix(in srgb, #4f46e5 28%, transparent)',
              padding: '1px 6px',
              borderRadius: '999px',
              fontSize: '0.64rem',
              whiteSpace: 'nowrap'
            }}>
              {isMasterAdminUser ? '👑 MASTER ADMIN' : (userRole?.toUpperCase() || 'EMPLOYEE')}
            </span>
          </div>
        </div>

        {/* Add Anything & Customize Home Triggers */}
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', flexShrink: 0 }}>
          <button
            type="button"
            onClick={() => openCustomize('shortcuts')}
            title="Pin any permitted module, sub-tab, stage, or create your own custom Home card"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.28rem',
              padding: '0.28rem 0.6rem',
              borderRadius: '7px',
              background: 'color-mix(in srgb, var(--accent-color, #4f46e5) 12%, var(--bg-surface, #ffffff))',
              border: '1px solid color-mix(in srgb, var(--accent-color, #4f46e5) 35%, transparent)',
              color: 'var(--accent-color, #4f46e5)',
              fontWeight: 750,
              fontSize: '0.73rem',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              transition: 'all 0.15s ease'
            }}
          >
            <Plus size={13} />
            <span>Add to Home</span>
          </button>
          <button
            type="button"
            onClick={() => openCustomize('cards')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.32rem',
              padding: '0.28rem 0.58rem',
              borderRadius: '7px',
              background: 'var(--bg-surface, #ffffff)',
              border: '1px solid var(--border-light, #cbd5e1)',
              color: 'var(--text-primary, #1e293b)',
              fontWeight: 700,
              fontSize: '0.73rem',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              boxShadow: '0 1px 3px rgba(0, 0, 0, 0.05)',
              transition: 'all 0.15s ease'
            }}
          >
            <Sliders className="spc-home-accent-icon" size={13} color="#3b82f6" />
            <span>Customize Dashboard</span>
          </button>
        </div>
      </div>

      {/* 2. Unified Quick Panels: Collapsible / Auto-Hide Instant Action (Popups) + Instant Page (Direct Jump) */}
      {(() => {
        const visibleActions = visibleQuickActions;
        const visiblePages = visibleQuickPages;
        const showQuickBody = !quickPanelAutoHide || quickPanelExpanded;

        const quickControls = (
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', flexShrink: 0, marginLeft: 'auto' }}>
            <button
              type="button"
              onClick={() => openCustomize('shortcuts')}
              title="Pin any permitted page, sub-tab or action to this quick bar"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.22rem',
                padding: '0.22rem 0.5rem',
                minHeight: '26px',
                borderRadius: '7px',
                backgroundColor: 'var(--spc-home-control-surface, var(--bg-primary, #f8fafc))',
                border: '1px solid var(--border-light, #cbd5e1)',
                color: 'var(--spc-home-text)',
                fontSize: '0.69rem',
                fontWeight: 700,
                cursor: 'pointer'
              }}
            >
              <Plus size={11} />
              <span>Pin Shortcuts</span>
            </button>
            {quickPanelAutoHide && (
              <button
                type="button"
                onClick={() => setQuickPanelExpanded(prev => !prev)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.25rem',
                  padding: '0.22rem 0.55rem',
                  minHeight: '26px',
                  borderRadius: '7px',
                  backgroundColor: 'var(--spc-home-control-surface, var(--bg-primary, #f8fafc))',
                  border: '1px solid var(--border-light, #cbd5e1)',
                  color: 'var(--spc-home-text)',
                  fontSize: '0.7rem',
                  fontWeight: 650,
                  cursor: 'pointer'
                }}
              >
                <span>{showQuickBody ? 'Hide' : 'Show'}</span>
                {showQuickBody ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              </button>
            )}
            <button
              type="button"
              onClick={toggleQuickAutoHide}
              title={quickPanelAutoHide ? 'Auto-Hide ON — click to Pin open' : 'Pinned open — click to enable Auto-Hide'}
              aria-pressed={quickPanelAutoHide}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.26rem',
                padding: '0.22rem 0.55rem',
                minHeight: '26px',
                borderRadius: '7px',
                backgroundColor: quickPanelAutoHide
                  ? 'color-mix(in srgb, var(--accent-color, #4f46e5) 12%, var(--bg-surface, #ffffff))'
                  : 'var(--spc-home-control-surface, var(--bg-primary, #f8fafc))',
                border: quickPanelAutoHide
                  ? '1px solid color-mix(in srgb, var(--accent-color, #4f46e5) 35%, transparent)'
                  : '1px solid var(--border-light, #cbd5e1)',
                color: quickPanelAutoHide ? 'var(--accent-color, #4f46e5)' : 'var(--spc-home-muted, #64748b)',
                fontSize: '0.7rem',
                fontWeight: 700,
                cursor: 'pointer'
              }}
            >
              <Pin size={11} />
              <span>{quickPanelAutoHide ? 'Auto-Hide On' : 'Pin / Auto-Hide'}</span>
            </button>
          </div>
        );

        return (
          <div
            ref={quickPanelRef}
            className="spc-home-quick"
            onMouseEnter={() => {
              if (quickPanelAutoHide && typeof window !== 'undefined' && window.innerWidth > 768) {
                setQuickPanelExpanded(true);
              }
            }}
            onMouseLeave={() => {
              if (quickPanelAutoHide && typeof window !== 'undefined' && window.innerWidth > 768) {
                setQuickPanelExpanded(false);
              }
            }}
            style={{
              background: 'var(--bg-surface, #ffffff)',
              border: '1px solid var(--border-light, #e2e8f0)',
              borderRadius: '10px',
              padding: '0.45rem 0.7rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.36rem',
              boxShadow: '0 2px 6px -1px rgba(0, 0, 0, 0.03)'
            }}
          >
            {!showQuickBody && (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '0.5rem', flexWrap: 'wrap' }}>
                {quickControls}
              </div>
            )}

            {showQuickBody && (
              <>
                {visibleActions.length === 0 && visiblePages.length === 0 && (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <div style={{ fontSize: '0.74rem', color: 'var(--spc-home-muted)', padding: '0.15rem 0' }}>
                      No quick actions or page shortcuts pinned yet. Click <strong>+ Pin Shortcuts</strong> to add anything from your permitted modules.
                    </div>
                    {quickControls}
                  </div>
                )}

                {/* Tier 1: ⚡ Instant Action Creation (Direct Modals / Popups) */}
                {visibleActions.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.26rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <div className="spc-home-quick-label" style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.26rem',
                        fontSize: '0.73rem',
                        fontWeight: 750,
                        color: 'var(--spc-home-text)',
                        whiteSpace: 'nowrap'
                      }}>
                        <Zap className="spc-home-accent-icon" size={13} color="#f59e0b" />
                        <span>Instant Action Creation:</span>
                      </div>
                      {quickControls}
                    </div>
                    <div className="mobile-scroll-row" style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      gap: '0.28rem'
                    }}>
                      {visibleActions.map(btn => (
                        <button
                          key={btn.id}
                          type="button"
                          onClick={() => handleQuickButtonPress(btn.onClick)}
                          title={btn.title || btn.description}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.26rem',
                            padding: '0.24rem 0.46rem',
                            borderRadius: '7px',
                            backgroundColor: btn.bg,
                            border: `1px solid ${btn.border}`,
                            color: `color-mix(in srgb, ${btn.tint} 40%, var(--spc-home-text))`,
                            fontWeight: 650,
                            fontSize: '0.72rem',
                            whiteSpace: 'nowrap',
                            cursor: 'pointer',
                            transition: 'all 0.15s ease'
                          }}
                        >
                          {btn.iconEl}
                          <span>{btn.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {visibleActions.length > 0 && visiblePages.length > 0 && (
                  <div className="spc-home-quick-divider" style={{ height: '1px', background: 'var(--border-light, #f1f5f9)' }} />
                )}

                {/* Tier 2: 🚀 Instant Page (1-Click Direct Page & Sub-Tab Links) */}
                {visiblePages.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.24rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <div className="spc-home-quick-label" style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.26rem',
                        fontSize: '0.73rem',
                        fontWeight: 750,
                        color: 'var(--spc-home-text)'
                      }}>
                        <Navigation className="spc-home-accent-icon" size={13} color="#2563eb" />
                        <span>Instant Page:</span>
                      </div>
                      {visibleActions.length === 0 && quickControls}
                    </div>
                    <div className="mobile-scroll-row" style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      gap: '0.28rem'
                    }}>
                      {visiblePages.map(btn => (
                        <button
                          key={btn.id}
                          type="button"
                          onClick={() => handleQuickButtonPress(btn.onClick)}
                          title={btn.isModuleRoot ? btn.label : `${btn.moduleLabel} → ${btn.label}`}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.24rem',
                            padding: '0.24rem 0.46rem',
                            borderRadius: '7px',
                            backgroundColor: 'var(--spc-home-control-surface)',
                            border: '1px solid var(--border-light, #cbd5e1)',
                            color: 'var(--spc-home-text)',
                            fontWeight: 600,
                            fontSize: '0.72rem',
                            whiteSpace: 'nowrap',
                            cursor: 'pointer',
                            transition: 'all 0.15s ease'
                          }}
                        >
                          {btn.iconEl}
                          <span>{btn.label}</span>
                          <ArrowUpRight size={11} color="var(--spc-home-muted)" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        );
      })()}

      {/* 3. Personalized Widget Cards Grid */}
      <div className="spc-home-widgets" style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 300px), 1fr))',
        gap: '0.5rem'
      }}>
        {/* 👑 EXCLUSIVE MASTER ADMIN COMMAND CENTER (Strictly Master Admin Only) */}
        {isMasterAdminUser && isWidgetVisible('master_command_center') && (
          <div style={{
            gridColumn: '1 / -1',
            background: 'linear-gradient(135deg, color-mix(in srgb, #f59e0b 8%, var(--bg-surface, #ffffff)) 0%, var(--bg-surface, #ffffff) 55%, color-mix(in srgb, #6366f1 7%, var(--bg-surface, #ffffff)) 100%)',
            borderRadius: '11px',
            border: '1px solid #d9770645',
            padding: '0.75rem 0.9rem',
            boxShadow: '0 2px 10px -2px rgba(217, 119, 6, 0.12)',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.55rem'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <div style={{
                  width: '28px', height: '28px', borderRadius: '8px',
                  background: 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)',
                  color: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'center',
                  boxShadow: '0 2px 6px rgba(217, 119, 6, 0.25)'
                }}>
                  <Crown size={15} />
                </div>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                    <h3 style={{ fontSize: '0.92rem', fontWeight: 800, margin: 0 }}>Master Admin Command Center</h3>
                    <span style={{
                      fontSize: '0.64rem', fontWeight: 800, padding: '1px 7px', borderRadius: '999px',
                      background: 'color-mix(in srgb, #d97706 16%, var(--bg-surface, #ffffff))',
                      color: '#b45309', border: '1px solid #d9770640'
                    }}>
                      MULTI-TENANT CONTROL
                    </span>
                  </div>
                </div>
              </div>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={loadMasterPlatformPulse}
                  disabled={loadingMasterStats}
                  title="Refresh live multi-tenant SaaS telemetry"
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: '0.25rem',
                    padding: '0.24rem 0.55rem', borderRadius: '7px',
                    background: 'var(--bg-surface, #ffffff)', border: '1px solid var(--border-light, #cbd5e1)',
                    color: 'var(--text-secondary, #475569)', fontSize: '0.7rem', fontWeight: 650, cursor: 'pointer'
                  }}
                >
                  <RefreshCw size={11} className={loadingMasterStats ? 'animate-spin' : ''} />
                  <span>{loadingMasterStats ? 'Syncing...' : 'Refresh'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('saas_master', 'tenants')}
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: '0.25rem',
                    padding: '0.26rem 0.6rem', borderRadius: '7px',
                    background: 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)',
                    color: '#ffffff', border: 'none', fontSize: '0.71rem', fontWeight: 700, cursor: 'pointer'
                  }}
                >
                  <span>SaaS Master</span>
                  <ArrowUpRight size={12} />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('config_master', 'status')}
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: '0.25rem',
                    padding: '0.26rem 0.6rem', borderRadius: '7px',
                    background: 'linear-gradient(135deg, #6366f1 0%, #4f46e5 100%)',
                    color: '#ffffff', border: 'none', fontSize: '0.71rem', fontWeight: 700, cursor: 'pointer'
                  }}
                >
                  <span>Config Master</span>
                  <ArrowUpRight size={12} />
                </button>
              </div>
            </div>

            {/* Live SaaS Telemetry KPIs */}
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
              gap: '0.45rem'
            }}>
              {[
                {
                  label: 'Client Workspaces',
                  value: masterStatsLoaded ? `${masterMetrics.activeCount} / ${masterMetrics.totalClients}` : '—',
                  sub: 'Active Tenants',
                  color: '#d97706',
                  onClick: () => onNavigate('saas_master', 'tenants')
                },
                {
                  label: 'Active Staff Seats',
                  value: masterStatsLoaded ? `${masterMetrics.totalActiveUsers}` : '—',
                  sub: 'Across All Workspaces',
                  color: '#2563eb',
                  onClick: () => onNavigate('saas_master', 'analytics')
                },
                {
                  label: 'Pending Requests',
                  value: masterStatsLoaded ? `${masterMetrics.pendingRequestsCount}` : '—',
                  sub: masterMetrics.pendingRequestsCount > 0 ? 'Needs Approval' : 'All Clear',
                  color: masterMetrics.pendingRequestsCount > 0 ? '#dc2626' : '#16a34a',
                  onClick: () => onNavigate('saas_master', 'requests')
                },
                {
                  label: 'Trials & Renewals',
                  value: masterStatsLoaded ? `${masterMetrics.trialsOrExpiringCount}` : '—',
                  sub: 'Expiry Radar',
                  color: masterMetrics.trialsOrExpiringCount > 0 ? '#ea580c' : '#0d9488',
                  onClick: () => onNavigate('saas_master', 'trials')
                }
              ].map(kpi => (
                <button
                  key={kpi.label}
                  type="button"
                  onClick={kpi.onClick}
                  style={{
                    textAlign: 'left',
                    padding: '0.45rem 0.65rem',
                    borderRadius: '8px',
                    background: 'var(--bg-surface, #ffffff)',
                    border: `1px solid ${kpi.color}35`,
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.1rem'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.68rem', fontWeight: 700, color: 'var(--text-secondary, #64748b)' }}>
                    <span>{kpi.label}</span>
                    <ArrowUpRight size={11} style={{ color: kpi.color }} />
                  </div>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.4rem' }}>
                    <span style={{ fontSize: '1.05rem', fontWeight: 800, color: kpi.color, fontVariantNumeric: 'tabular-nums' }}>
                      {kpi.value}
                    </span>
                    <span style={{ fontSize: '0.66rem', color: 'var(--text-secondary, #64748b)', fontWeight: 600 }}>
                      {kpi.sub}
                    </span>
                  </div>
                </button>
              ))}
            </div>

            {/* Live Client Workspaces Pulse Chips */}
            {masterMetrics.topClients.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.3rem' }}>
                <span style={{ fontSize: '0.68rem', fontWeight: 750, color: 'var(--text-secondary, #64748b)', marginRight: '0.15rem' }}>
                  Live Workspaces:
                </span>
                {masterMetrics.topClients.map(t => {
                  const statusCol = t.is_master_hq ? '#d97706'
                    : t.status === 'ACTIVE' ? '#16a34a'
                    : t.status === 'TRIAL' ? '#2563eb'
                    : '#dc2626';
                  const pend = Array.isArray(t.pending_requests) ? t.pending_requests.length : 0;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => onNavigate('saas_master', 'tenants')}
                      title={`${t.name} (${t.tenant_code || 'Tenant'}) — ${t.status} • ${t.active_users_count || 0}/${t.user_seat_limit || 0} seats`}
                      style={{
                        display: 'inline-flex', alignItems: 'center', gap: '0.32rem',
                        padding: '0.18rem 0.5rem', borderRadius: '6px',
                        background: 'var(--bg-surface, #ffffff)',
                        border: `1px solid ${statusCol}40`,
                        color: 'var(--spc-home-text)', fontSize: '0.7rem', fontWeight: 650, cursor: 'pointer'
                      }}
                    >
                      <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: statusCol }} />
                      <span>{t.name}</span>
                      <span style={{ fontSize: '0.64rem', color: 'var(--text-secondary, #64748b)', fontVariantNumeric: 'tabular-nums' }}>
                        {t.active_users_count || 0}/{t.is_master_hq ? '∞' : (t.user_seat_limit || 0)}
                      </span>
                      {pend > 0 && (
                        <span style={{ fontSize: '0.6rem', fontWeight: 800, padding: '0 4px', borderRadius: '999px', backgroundColor: '#ef4444', color: '#fff' }}>
                          {pend}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Master System Direct Launchpad */}
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.26rem', paddingTop: '0.25rem', borderTop: '1px solid var(--border-light, #e2e8f0)' }}>
              {[
                { label: 'Workspaces 360°', tab: 'saas_master', sub: 'tenants', col: '#d97706' },
                { label: 'Pricing Catalog', tab: 'saas_master', sub: 'pricing', col: '#d97706' },
                { label: 'Modules & Quotas', tab: 'saas_master', sub: 'modules', col: '#d97706' },
                { label: 'Telephony & SMTP', tab: 'saas_master', sub: 'telephony', col: '#d97706' },
                { label: 'Master Invoices', tab: 'saas_master', sub: 'billing', col: '#d97706' },
                { label: 'System Health & Logs', tab: 'config_master', sub: 'status', col: '#4f46e5' },
                { label: 'Platform OTP & Msg', tab: 'config_master', sub: 'messages', col: '#4f46e5' },
                { label: 'Navigation Rules', tab: 'config_master', sub: 'navigation', col: '#4f46e5' },
                { label: 'Tenant APIs', tab: 'config_master', sub: 'tenant_integrations', col: '#4f46e5' },
                { label: 'Offline Rule', tab: 'config_master', sub: 'offline_rule', col: '#4f46e5' },
                { label: 'Public Users', tab: 'config_master', sub: 'public_users', col: '#4f46e5' },
                { label: 'Workflow Builder', tab: 'workplace', sub: 'active', col: '#0284c7' },
                { label: 'User Audit Logs', tab: 'user_management_new', sub: 'audit', col: '#475569' },
                { label: 'AI Admin & Models', tab: 'aiadmin', sub: null, col: '#9333ea' }
              ].map(link => (
                <button
                  key={link.label}
                  type="button"
                  onClick={() => onNavigate(link.tab, link.sub)}
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: '0.22rem',
                    padding: '0.18rem 0.46rem', borderRadius: '6px',
                    backgroundColor: `${link.col}12`, border: `1px solid ${link.col}30`,
                    color: `color-mix(in srgb, ${link.col} 65%, var(--spc-home-text))`,
                    fontSize: '0.69rem', fontWeight: 700, cursor: 'pointer'
                  }}
                >
                  <span>{link.label}</span>
                  <ArrowUpRight size={10} />
                </button>
              ))}
            </div>
          </div>
        )}
        {/* Attendance Widget with Direct Punch In / Out */}
        {isWidgetVisible('attendance_card') && (
          <div style={{
            background: 'var(--bg-surface, #ffffff)',
            borderRadius: '11px',
            border: '1px solid #f9731635',
            padding: '0.7rem 0.8rem',
            boxShadow: '0 2px 6px -1px rgba(0, 0, 0, 0.03)',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between'
          }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                  <div style={{
                    width: '26px', height: '26px', borderRadius: '7px',
                    background: 'linear-gradient(135deg, #f9731622, #f9731640)',
                    border: '1px solid #f9731650', color: '#f97316',
                    display: 'flex', alignItems: 'center', justifyContent: 'center'
                  }}>
                    <Clock size={14} />
                  </div>
                  <h3 style={{ fontSize: '0.88rem', fontWeight: 700, margin: 0 }}>Smart Attendance</h3>
                </div>
                <span style={{ 
                  fontSize: '0.67rem', 
                  fontWeight: 700, 
                  color: attOutTime ? (canRePunchIn ? 'var(--spc-home-violet, #7c3aed)' : 'var(--text-secondary, #475569)') : (attInTime ? 'var(--spc-home-success, #16a34a)' : 'var(--spc-home-warning, #ea580c)'), 
                  background: attOutTime
                    ? (canRePunchIn ? 'color-mix(in srgb, #7c3aed 15%, var(--bg-surface, #ffffff))' : 'var(--bg-primary, #f1f5f9)')
                    : (attInTime ? 'color-mix(in srgb, #16a34a 15%, var(--bg-surface, #ffffff))' : 'color-mix(in srgb, #f97316 15%, var(--bg-surface, #ffffff))'), 
                  padding: '1px 7px', 
                  borderRadius: '999px' 
                }}>
                  {attOutTime ? (canRePunchIn ? 'ON BREAK' : 'COMPLETED') : (attInTime ? 'PUNCHED IN' : 'NOT PUNCHED')}
                </span>
              </div>

              {/* Status Banner */}
              <div style={{
                marginTop: '0.42rem',
                padding: '0.38rem 0.55rem',
                borderRadius: '7px',
                backgroundColor: attOutTime 
                  ? (canRePunchIn ? 'rgba(124, 58, 237, 0.06)' : 'var(--spc-raised, #f8fafc)')
                  : (attInTime ? 'rgba(34, 197, 94, 0.08)' : 'rgba(249, 115, 22, 0.08)'),
                border: attOutTime
                  ? (canRePunchIn ? '1px solid rgba(124, 58, 237, 0.25)' : '1px solid var(--spc-line, #e2e8f0)')
                  : (attInTime ? '1px solid rgba(34, 197, 94, 0.3)' : '1px solid rgba(249, 115, 22, 0.3)'),
                fontSize: '0.76rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.15rem'
              }}>
                {attInTime ? (
                  <div>
                    <span style={{ fontWeight: 700, color: 'var(--spc-home-success, #15803d)' }}>
                      🟢 In: {attInTime}
                    </span>
                    {attOutTime ? (
                      <span style={{ marginLeft: '8px', fontWeight: 700, color: 'var(--spc-muted, #475569)' }}>
                        • Out: {attOutTime}
                      </span>
                    ) : (
                      <span style={{ marginLeft: '8px', color: 'var(--spc-home-success, #16a34a)', fontSize: '0.78rem' }}>
                        (Active Shift)
                      </span>
                    )}
                    {canRePunchIn && (
                      <div style={{ marginTop: '3px', fontSize: '0.75rem', color: 'var(--spc-home-violet, #7c3aed)', fontWeight: 600 }}>
                        Multi-punch enabled — you can punch in again
                      </div>
                    )}
                  </div>
                ) : (
                  <div style={{ color: 'var(--spc-home-warning, #ea580c)', fontWeight: 650 }}>
                    🔴 You have not punched in today yet.
                  </div>
                )}
                {punchNotice && (
                  <div style={{
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    color: punchNotice.type === 'success' ? 'var(--spc-home-success, #16a34a)' : 'var(--spc-home-danger, #dc2626)',
                    marginTop: '2px'
                  }}>
                    {punchNotice.message}
                  </div>
                )}
              </div>
            </div>

            {/* Direct Action Buttons */}
            <div className="spc-home-card-actions" style={{ marginTop: '0.5rem', display: 'flex', gap: '0.4rem' }}>
              {!attInTime ? (
                /* No punch yet — show Punch In */
                <button
                  type="button"
                  disabled={punching}
                  onClick={() => handleDirectPunch('IN')}
                  style={{
                    flex: 1.2,
                    padding: '0.42rem',
                    borderRadius: '7px',
                    background: 'linear-gradient(135deg, #16a34a 0%, #15803d 100%)',
                    color: '#ffffff',
                    fontWeight: 700,
                    fontSize: '0.78rem',
                    border: 'none',
                    cursor: punching ? 'not-allowed' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.3rem',
                    boxShadow: '0 2px 4px rgba(22, 163, 74, 0.2)'
                  }}
                >
                  {punching ? <Loader2 size={13} className="animate-spin" /> : <Zap size={13} />}
                  <span>Direct Punch In</span>
                </button>
              ) : !attOutTime ? (
                /* Punched in, not yet out — show Punch Out */
                <button
                  type="button"
                  disabled={punching}
                  onClick={() => handleDirectPunch('OUT')}
                  style={{
                    flex: 1.2,
                    padding: '0.42rem',
                    borderRadius: '7px',
                    background: 'linear-gradient(135deg, #ef4444 0%, #dc2626 100%)',
                    color: '#ffffff',
                    fontWeight: 700,
                    fontSize: '0.78rem',
                    border: 'none',
                    cursor: punching ? 'not-allowed' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.3rem',
                    boxShadow: '0 2px 4px rgba(239, 68, 68, 0.2)'
                  }}
                >
                  {punching ? <Loader2 size={13} className="animate-spin" /> : <Clock size={13} />}
                  <span>Direct Punch Out</span>
                </button>
              ) : canRePunchIn ? (
                /* Punched out + multi-punch allowed — show Re-Punch In (green) */
                <button
                  type="button"
                  disabled={punching}
                  onClick={() => handleDirectPunch('IN')}
                  style={{
                    flex: 1.2,
                    padding: '0.42rem',
                    borderRadius: '7px',
                    background: 'linear-gradient(135deg, #7c3aed 0%, #6d28d9 100%)',
                    color: '#ffffff',
                    fontWeight: 700,
                    fontSize: '0.78rem',
                    border: 'none',
                    cursor: punching ? 'not-allowed' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.3rem',
                    boxShadow: '0 2px 4px rgba(124, 58, 237, 0.25)'
                  }}
                >
                  {punching ? <Loader2 size={13} className="animate-spin" /> : <Zap size={13} />}
                  <span>Resume Duty</span>
                </button>
              ) : (
                /* Punched out + single-punch — Shift done, grey */
                <div style={{
                  flex: 1.2,
                  padding: '0.42rem',
                  borderRadius: '7px',
                  backgroundColor: 'var(--bg-primary, #f1f5f9)',
                  color: 'var(--text-secondary, #64748b)',
                  border: '1px solid var(--border-light, #e2e8f0)',
                  fontWeight: 650,
                  fontSize: '0.78rem',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.3rem'
                }}>
                  <Check size={13} color="#16a34a" />
                  <span>Shift Completed</span>
                </div>
              )}
              <button
                type="button"
                onClick={() => onNavigate('attendance')}
                style={{
                  padding: '0.42rem 0.65rem',
                  borderRadius: '7px',
                  background: 'none',
                  border: '1px solid var(--border-light, #e2e8f0)',
                  color: 'var(--text-secondary, #64748b)',
                  fontWeight: 600,
                  fontSize: '0.74rem',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.2rem'
                }}
                title="Open Full Punch Station"
              >
                <span>Station</span>
                <ArrowUpRight size={12} />
              </button>
            </div>

            {/* Quick Attendance Requests: Missing Punch & Apply Leave */}
            <div className="spc-home-card-actions" style={{ marginTop: '0.35rem', display: 'flex', gap: '0.35rem' }}>
              <button
                type="button"
                onClick={() => setIsMissingPunchModalOpen(true)}
                style={{
                  flex: 1,
                  padding: '0.32rem 0.5rem',
                  borderRadius: '7px',
                  background: 'color-mix(in srgb, #f97316 12%, var(--bg-surface, #ffffff))',
                  border: '1px solid color-mix(in srgb, #f97316 32%, transparent)',
                  color: 'var(--spc-home-warning, #ea580c)',
                  fontWeight: 650,
                  fontSize: '0.73rem',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.28rem'
                }}
                title="Apply Missing Punch Regularization"
              >
                <FileText size={12} />
                <span>Missing Punch</span>
              </button>
              <button
                type="button"
                onClick={() => setIsLeaveModalOpen(true)}
                style={{
                  flex: 1,
                  padding: '0.32rem 0.5rem',
                  borderRadius: '7px',
                  background: 'color-mix(in srgb, #10b981 12%, var(--bg-surface, #ffffff))',
                  border: '1px solid color-mix(in srgb, #10b981 32%, transparent)',
                  color: 'var(--spc-home-success, #059669)',
                  fontWeight: 650,
                  fontSize: '0.73rem',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.28rem'
                }}
                title="Apply Leave"
              >
                <Calendar size={12} />
                <span>Apply Leave</span>
              </button>
            </div>
          </div>
        )}

        {/* Delegation Tasks Widget */}
        {isWidgetVisible('delegation_tasks_card') && (
          <div style={{
            background: 'var(--bg-surface, #ffffff)',
            borderRadius: '11px',
            border: '1px solid #0ea5e935',
            padding: '0.7rem 0.8rem',
            boxShadow: '0 2px 6px -1px rgba(0, 0, 0, 0.03)',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between'
          }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                  <div style={{
                    width: '26px', height: '26px', borderRadius: '7px',
                    background: 'linear-gradient(135deg, #0ea5e922, #0ea5e940)',
                    border: '1px solid #0ea5e950', color: '#0ea5e9',
                    display: 'flex', alignItems: 'center', justifyContent: 'center'
                  }}>
                    <Users size={14} />
                  </div>
                  <h3 style={{ fontSize: '0.88rem', fontWeight: 700, margin: 0 }}>Delegation Tasks</h3>
                </div>
                <span style={{ fontSize: '0.67rem', fontWeight: 700, color: 'var(--spc-home-blue, #0284c7)', background: 'color-mix(in srgb, #0284c7 14%, var(--bg-surface, #ffffff))', padding: '1px 7px', borderRadius: '999px' }}>
                  TASKS
                </span>
              </div>
              <p style={{ margin: '0.4rem 0 0 0', fontSize: '0.77rem', lineHeight: 1.35, color: 'var(--text-secondary, #64748b)' }}>
                View employee-to-employee delegation tasks, pending approvals, and upcoming deadlines.
              </p>
            </div>
            <div className="spc-home-card-actions" style={{ marginTop: '0.55rem', display: 'flex', gap: '0.4rem' }}>
              <button
                type="button"
                onClick={() => setIsDelegationModalOpen(true)}
                style={{
                  flex: 1.2,
                  padding: '0.42rem',
                  borderRadius: '7px',
                  background: 'linear-gradient(135deg, #0284c7 0%, #0369a1 100%)',
                  color: '#ffffff',
                  fontWeight: 700,
                  fontSize: '0.78rem',
                  border: 'none',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.3rem',
                  boxShadow: '0 2px 4px rgba(2, 132, 199, 0.2)'
                }}
              >
                <Plus size={13} />
                <span>Assign Task</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('delegation')}
                style={{
                  padding: '0.42rem 0.65rem',
                  borderRadius: '7px',
                  background: 'none',
                  border: '1px solid var(--border-light, #cbd5e1)',
                  color: 'var(--text-secondary, #64748b)',
                  fontWeight: 600,
                  fontSize: '0.74rem',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.2rem'
                }}
                title="Open Delegation Tasks Desk"
              >
                <span>Tasks To Me</span>
                <ArrowUpRight size={12} />
              </button>
            </div>
          </div>
        )}

        {/* Order Delivery Pipeline Widget with Instant Punch Action */}
        {isWidgetVisible('order_pipeline_card') && (
          <div style={{
            background: 'var(--bg-surface, #ffffff)',
            borderRadius: '11px',
            border: '1px solid #2563eb35',
            padding: '0.7rem 0.8rem',
            boxShadow: '0 2px 6px -1px rgba(0, 0, 0, 0.03)',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between'
          }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                  <div style={{
                    width: '26px', height: '26px', borderRadius: '7px',
                    background: 'linear-gradient(135deg, #2563eb22, #2563eb40)',
                    border: '1px solid #2563eb50', color: '#2563eb',
                    display: 'flex', alignItems: 'center', justifyContent: 'center'
                  }}>
                    <Truck size={14} />
                  </div>
                  <h3 style={{ fontSize: '0.88rem', fontWeight: 700, margin: 0 }}>Order Pipeline</h3>
                </div>
                <button
                  type="button"
                  className="spc-home-header-pill"
                  onClick={() => onNavigate('channel_ops', 'order_pipeline', 'ALL')}
                  title="Click to view All Pipeline Stages"
                  style={{
                    fontSize: '0.67rem',
                    fontWeight: 700,
                    color: 'var(--spc-home-blue, #2563eb)',
                    background: 'color-mix(in srgb, #2563eb 13%, var(--bg-surface, #ffffff))',
                    padding: '1px 7px',
                    borderRadius: '999px',
                    border: '1px solid color-mix(in srgb, #2563eb 30%, transparent)',
                    cursor: 'pointer'
                  }}
                >
                  S01–S13 ↗
                </button>
              </div>
              <p style={{ margin: '0.4rem 0 0 0', fontSize: '0.77rem', lineHeight: 1.35, color: 'var(--text-secondary, #64748b)' }}>
                Track order confirmation, PI, balance payments, production status, and POD delivery.
              </p>

              {/* Direct Jump Stage Numbering as per access */}
              <div style={{ marginTop: '0.42rem' }}>
                <div style={{ fontSize: '0.66rem', fontWeight: 700, color: 'var(--text-secondary, #64748b)', marginBottom: '0.2rem', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                  <Zap size={10} style={{ color: 'var(--accent-color, #4f46e5)' }} />
                  <span>Quick Jump Stage:</span>
                </div>
                <div className="spc-home-stage-row" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.22rem', alignItems: 'center' }}>
                  {permittedOrderStages.map(stg => (
                    <button
                      key={stg.id}
                      type="button"
                      className="spc-home-stage-chip"
                      onClick={() => onNavigate('channel_ops', 'order_pipeline', stg.id)}
                      style={{
                        padding: '0.14rem 0.36rem',
                        borderRadius: '5px',
                        backgroundColor: '#2563eb12',
                        border: '1px solid #2563eb30',
                        color: 'var(--spc-home-blue, #1d4ed8)',
                        fontSize: '0.68rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        transition: 'all 0.15s ease'
                      }}
                      title={stg.label}
                    >
                      {stg.id}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className="spc-home-card-actions" style={{ marginTop: '0.55rem', display: 'flex', gap: '0.4rem' }}>
              <button
                type="button"
                onClick={() => setIsOrderModalOpen(true)}
                style={{
                  flex: 1.2, padding: '0.4rem', borderRadius: '7px',
                  background: 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)',
                  color: '#ffffff', fontWeight: 700, fontSize: '0.78rem', border: 'none', cursor: 'pointer',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.3rem',
                  boxShadow: '0 2px 4px rgba(37, 99, 235, 0.2)'
                }}
              >
                <Plus size={13} />
                <span>Punch Order</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('channel_ops', 'order_pipeline', 'ALL')}
                style={{
                  padding: '0.4rem 0.65rem', borderRadius: '7px',
                  background: 'none', border: '1px solid var(--border-light, #e2e8f0)',
                  color: 'var(--text-secondary, #64748b)', fontWeight: 600, fontSize: '0.74rem', cursor: 'pointer',
                  display: 'flex', alignItems: 'center', gap: '0.2rem'
                }}
              >
                <span>Pipeline</span>
                <ArrowUpRight size={12} />
              </button>
            </div>
          </div>
        )}

        {/* Lead Data & Sales Pipeline Widget */}
        {isWidgetVisible('lead_data_card') && (
          <div style={{
            background: 'var(--bg-surface, #ffffff)',
            borderRadius: '11px',
            border: '1px solid #6366f135',
            padding: '0.7rem 0.8rem',
            boxShadow: '0 2px 6px -1px rgba(0, 0, 0, 0.03)',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between'
          }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                  <div style={{
                    width: '26px', height: '26px', borderRadius: '7px',
                    background: 'linear-gradient(135deg, #6366f122, #6366f140)',
                    border: '1px solid #6366f150', color: '#6366f1',
                    display: 'flex', alignItems: 'center', justifyContent: 'center'
                  }}>
                    <Users size={14} />
                  </div>
                  <h3 style={{ fontSize: '0.88rem', fontWeight: 700, margin: 0 }}>Lead Data & Pipeline</h3>
                </div>
                <button
                  type="button"
                  className="spc-home-header-pill"
                  onClick={() => onNavigate('leads', null, 'all_leads')}
                  title="Click to view All Leads"
                  style={{
                    fontSize: '0.67rem',
                    fontWeight: 700,
                    color: 'var(--spc-home-violet, #4f46e5)',
                    background: 'color-mix(in srgb, #4f46e5 13%, var(--bg-surface, #ffffff))',
                    padding: '1px 7px',
                    borderRadius: '999px',
                    border: '1px solid color-mix(in srgb, #4f46e5 30%, transparent)',
                    cursor: 'pointer'
                  }}
                >
                  ALL LEADS ↗
                </button>
              </div>
              <p style={{ margin: '0.4rem 0 0 0', fontSize: '0.77rem', lineHeight: 1.35, color: 'var(--text-secondary, #64748b)' }}>
                Access live CRM leads, stage-wise sales conversions (01–08), customer interactions, and follow-ups.
              </p>

              {/* Direct Jump Stage Numbering as per access */}
              <div style={{ marginTop: '0.42rem' }}>
                <div style={{ fontSize: '0.66rem', fontWeight: 700, color: 'var(--text-secondary, #64748b)', marginBottom: '0.2rem', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                  <Zap size={10} style={{ color: 'var(--accent-color, #4f46e5)' }} />
                  <span>Quick Jump Stage:</span>
                </div>
                <div className="spc-home-stage-row" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.22rem', alignItems: 'center' }}>
                  {permittedLeadStages.map(stg => (
                    <button
                      key={stg.id}
                      type="button"
                      className="spc-home-stage-chip"
                      onClick={() => onNavigate('leads', null, stg.fullStage)}
                      style={{
                        padding: '0.14rem 0.36rem',
                        borderRadius: '5px',
                        backgroundColor: '#6366f112',
                        border: '1px solid #6366f130',
                        color: 'var(--spc-home-violet, #4f46e5)',
                        fontSize: '0.68rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        transition: 'all 0.15s ease'
                      }}
                      title={stg.fullStage}
                    >
                      {stg.id}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className="spc-home-card-actions" style={{ marginTop: '0.55rem', display: 'flex', gap: '0.4rem' }}>
              <button
                type="button"
                onClick={() => onNavigate('leads', null, 'all_leads')}
                style={{
                  flex: 1.2, padding: '0.4rem', borderRadius: '7px',
                  background: 'linear-gradient(135deg, #6366f1 0%, #4f46e5 100%)',
                  color: '#ffffff', fontWeight: 700, fontSize: '0.78rem', border: 'none', cursor: 'pointer',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.3rem',
                  boxShadow: '0 2px 4px rgba(99, 102, 241, 0.2)'
                }}
              >
                <span>View Lead Table</span>
                <ArrowUpRight size={13} />
              </button>
              {canAddLead && (
                <button
                  type="button"
                  onClick={() => setIsLeadModalOpen(true)}
                  style={{
                    padding: '0.4rem 0.65rem', borderRadius: '7px',
                    background: 'none', border: '1px solid var(--border-light, #e2e8f0)',
                    color: 'var(--text-secondary, #64748b)', fontWeight: 600, fontSize: '0.74rem', cursor: 'pointer',
                    display: 'flex', alignItems: 'center', gap: '0.2rem'
                  }}
                >
                  <Plus size={12} />
                  <span>Add</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Complaints Widget with Instant Ticket Action */}
        {isWidgetVisible('complaints_card') && (
          <div style={{
            background: 'var(--bg-surface, #ffffff)',
            borderRadius: '11px',
            border: '1px solid #ef444435',
            padding: '0.7rem 0.8rem',
            boxShadow: '0 2px 6px -1px rgba(0, 0, 0, 0.03)',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between'
          }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                  <div style={{
                    width: '26px', height: '26px', borderRadius: '7px',
                    background: 'linear-gradient(135deg, #ef444422, #ef444440)',
                    border: '1px solid #ef444450', color: '#ef4444',
                    display: 'flex', alignItems: 'center', justifyContent: 'center'
                  }}>
                    <AlertTriangle size={14} />
                  </div>
                  <h3 style={{ fontSize: '0.88rem', fontWeight: 700, margin: 0 }}>Complaint Desk</h3>
                </div>
                <button
                  type="button"
                  className="spc-home-header-pill"
                  onClick={() => onNavigate('channel_ops', 'complaints', 'ALL')}
                  title="Click to view All Complaints"
                  style={{
                    fontSize: '0.67rem',
                    fontWeight: 700,
                    color: 'var(--spc-home-danger, #dc2626)',
                    background: 'color-mix(in srgb, #dc2626 13%, var(--bg-surface, #ffffff))',
                    padding: '1px 7px',
                    borderRadius: '999px',
                    border: '1px solid color-mix(in srgb, #dc2626 30%, transparent)',
                    cursor: 'pointer'
                  }}
                >
                  C01–C06 ↗
                </button>
              </div>
              <p style={{ margin: '0.4rem 0 0 0', fontSize: '0.77rem', lineHeight: 1.35, color: 'var(--text-secondary, #64748b)' }}>
                Ticket triage, root-cause RCA, service engineer deputation and OTP closure.
              </p>

              {/* Direct Jump Stage Numbering as per access */}
              <div style={{ marginTop: '0.42rem' }}>
                <div style={{ fontSize: '0.66rem', fontWeight: 700, color: 'var(--text-secondary, #64748b)', marginBottom: '0.2rem', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                  <Zap size={10} style={{ color: 'var(--accent-color, #4f46e5)' }} />
                  <span>Quick Jump Stage:</span>
                </div>
                <div className="spc-home-stage-row" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.22rem', alignItems: 'center' }}>
                  {permittedComplaintStages.map(stg => (
                    <button
                      key={stg.id}
                      type="button"
                      className="spc-home-stage-chip"
                      onClick={() => onNavigate('channel_ops', 'complaints', stg.id)}
                      style={{
                        padding: '0.14rem 0.36rem',
                        borderRadius: '5px',
                        backgroundColor: '#ef444412',
                        border: '1px solid #ef444430',
                        color: 'var(--spc-home-danger, #dc2626)',
                        fontSize: '0.68rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        transition: 'all 0.15s ease'
                      }}
                      title={stg.label}
                    >
                      {stg.id}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className="spc-home-card-actions" style={{ marginTop: '0.55rem', display: 'flex', gap: '0.4rem' }}>
              <button
                type="button"
                onClick={() => setIsComplaintModalOpen(true)}
                style={{
                  flex: 1.2, padding: '0.4rem', borderRadius: '7px',
                  background: 'linear-gradient(135deg, #ef4444 0%, #dc2626 100%)',
                  color: '#ffffff', fontWeight: 700, fontSize: '0.78rem', border: 'none', cursor: 'pointer',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.3rem',
                  boxShadow: '0 2px 4px rgba(239, 68, 68, 0.2)'
                }}
              >
                <Plus size={13} />
                <span>Log Ticket</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('channel_ops', 'complaints', 'ALL')}
                style={{
                  padding: '0.4rem 0.65rem', borderRadius: '7px',
                  background: 'none', border: '1px solid var(--border-light, #e2e8f0)',
                  color: 'var(--text-secondary, #64748b)', fontWeight: 600, fontSize: '0.74rem', cursor: 'pointer',
                  display: 'flex', alignItems: 'center', gap: '0.2rem'
                }}
              >
                <span>Desk</span>
                <ArrowUpRight size={12} />
              </button>
            </div>
          </div>
        )}

        {/* Recruitment Widget */}
        {isWidgetVisible('recruitment_card') && (
          <div style={{
            background: 'var(--bg-surface, #ffffff)',
            borderRadius: '11px',
            border: '1px solid #ec489935',
            padding: '0.7rem 0.8rem',
            boxShadow: '0 2px 6px -1px rgba(0, 0, 0, 0.03)',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between'
          }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                  <div style={{
                    width: '26px', height: '26px', borderRadius: '7px',
                    background: 'linear-gradient(135deg, #ec489922, #ec489940)',
                    border: '1px solid #ec489950', color: '#ec4899',
                    display: 'flex', alignItems: 'center', justifyContent: 'center'
                  }}>
                    <UserPlus size={14} />
                  </div>
                  <h3 style={{ fontSize: '0.88rem', fontWeight: 700, margin: 0 }}>Recruitment Hub</h3>
                </div>
                <button
                  type="button"
                  className="spc-home-header-pill"
                  onClick={() => onNavigate('recruiter', null, 'dashboard')}
                  title="Click to view Recruiter Dashboard"
                  style={{
                    fontSize: '0.67rem',
                    fontWeight: 700,
                    color: 'var(--spc-home-pink, #db2777)',
                    background: 'color-mix(in srgb, #db2777 13%, var(--bg-surface, #ffffff))',
                    padding: '1px 7px',
                    borderRadius: '999px',
                    border: '1px solid color-mix(in srgb, #db2777 30%, transparent)',
                    cursor: 'pointer'
                  }}
                >
                  S00–S12 ↗
                </button>
              </div>
              <p style={{ margin: '0.4rem 0 0 0', fontSize: '0.77rem', lineHeight: 1.35, color: 'var(--text-secondary, #64748b)' }}>
                Candidate interview stages, shortlist evaluations, LOI letters and onboardings.
              </p>

              {/* Direct Jump Stage Numbering as per access */}
              <div style={{ marginTop: '0.42rem' }}>
                <div style={{ fontSize: '0.66rem', fontWeight: 700, color: 'var(--text-secondary, #64748b)', marginBottom: '0.2rem', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                  <Zap size={10} style={{ color: 'var(--accent-color, #4f46e5)' }} />
                  <span>Quick Jump Stage:</span>
                </div>
                <div className="spc-home-stage-row" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.22rem', alignItems: 'center' }}>
                  {permittedRecruiterStages.map(stg => (
                    <button
                      key={stg.id}
                      type="button"
                      className="spc-home-stage-chip"
                      onClick={() => onNavigate('recruiter', null, stg.id)}
                      style={{
                        padding: '0.14rem 0.36rem',
                        borderRadius: '5px',
                        backgroundColor: '#ec489912',
                        border: '1px solid #ec489930',
                        color: 'var(--spc-home-pink, #db2777)',
                        fontSize: '0.68rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        transition: 'all 0.15s ease'
                      }}
                      title={stg.label}
                    >
                      {stg.id}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className="spc-home-card-actions" style={{ marginTop: '0.55rem', display: 'flex', gap: '0.4rem' }}>
              <button
                type="button"
                onClick={() => onNavigate('recruiter', null, 'dashboard')}
                style={{
                  flex: 1, padding: '0.4rem', borderRadius: '7px',
                  background: 'linear-gradient(135deg, #ec4899 0%, #db2777 100%)',
                  color: '#ffffff', fontWeight: 700, fontSize: '0.78rem', border: 'none', cursor: 'pointer',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.3rem'
                }}
              >
                <span>Recruiter Pipeline</span>
                <ArrowUpRight size={13} />
              </button>
            </div>
          </div>
        )}

        {/* Expanded Permission-Aware Multi-Action CRM Module Cards */}
        {isMasterAdminUser && renderModuleCard({
          id: 'saas_master_card',
          title: 'SaaS Master 360°',
          badge: 'SAAS',
          description: 'Manage client workspaces, dynamic pricing, module quotas, telephony & master billing.',
          color: '#f59e0b',
          icon: <Crown size={14} />,
          chips: [
            { label: 'Workspaces 360°', onClick: () => onNavigate('saas_master', 'tenants') },
            { label: 'Pricing Catalog', onClick: () => onNavigate('saas_master', 'pricing') },
            { label: 'Modules & Quotas', onClick: () => onNavigate('saas_master', 'modules') },
            { label: 'Telephony & SMTP', onClick: () => onNavigate('saas_master', 'telephony') },
            { label: 'Master Invoices', onClick: () => onNavigate('saas_master', 'billing') },
            { label: 'Pending Requests', onClick: () => onNavigate('saas_master', 'requests') },
            { label: 'Trials & Expiry', onClick: () => onNavigate('saas_master', 'trials') },
            { label: 'Usage & Matrix', onClick: () => onNavigate('saas_master', 'analytics') }
          ],
          primaryAction: { label: 'Open SaaS Master', icon: <Crown size={13} />, onClick: () => onNavigate('saas_master', 'tenants') }
        })}

        {isMasterAdminUser && renderModuleCard({
          id: 'config_master_card',
          title: 'Config Master & Health',
          badge: 'CONFIG',
          description: 'Platform health telemetry, server logs, OTP gateways, page routing & offline rules.',
          color: '#6366f1',
          icon: <ShieldCheck size={14} />,
          chips: [
            { label: 'System Health', onClick: () => onNavigate('config_master', 'status') },
            { label: 'Platform OTP & Msg', onClick: () => onNavigate('config_master', 'messages') },
            { label: 'User Notifications', onClick: () => onNavigate('config_master', 'notifications') },
            { label: 'Automation API', onClick: () => onNavigate('config_master', 'automation') },
            { label: 'Tenant APIs', onClick: () => onNavigate('config_master', 'tenant_integrations') },
            { label: 'Navigation Rules', onClick: () => onNavigate('config_master', 'navigation') },
            { label: 'Offline Rule', onClick: () => onNavigate('config_master', 'offline_rule') },
            { label: 'Public Users', onClick: () => onNavigate('config_master', 'public_users') }
          ],
          primaryAction: { label: 'System Health & Logs', icon: <Activity size={13} />, onClick: () => onNavigate('config_master', 'status') }
        })}

        {renderModuleCard({
          id: 'task_planner_card',
          title: 'Task Planner & Time-Blocks',
          badge: 'DAILY',
          description: 'Schedule daily time-blocks, personal/inward work slots, week matrix & Kanban tasks.',
          color: '#6366f1',
          icon: <Calendar size={14} />,
          chips: [
            { label: 'Dashboard', show: canSubTab('task_planner', 'dashboard'), onClick: () => onNavigate('task_planner', 'dashboard') },
            { label: 'Day Time-Block', show: canSubTab('task_planner', 'day'), onClick: () => onNavigate('task_planner', 'day') },
            { label: 'Week Matrix', show: canSubTab('task_planner', 'week'), onClick: () => onNavigate('task_planner', 'week') },
            { label: 'Kanban Board', show: canSubTab('task_planner', 'kanban'), onClick: () => onNavigate('task_planner', 'kanban') },
            { label: 'All Tasks', show: canSubTab('task_planner', 'table'), onClick: () => onNavigate('task_planner', 'table') }
          ],
          primaryAction: { label: 'Schedule Task', icon: <Plus size={13} />, onClick: () => setIsTaskPlannerModalOpen(true) },
          secondaryAction: { label: 'Planner', onClick: () => onNavigate('task_planner', 'day') }
        })}

        {renderModuleCard({
          id: 'checklist_card',
          title: 'Smart Checklist & SOPs',
          badge: 'SOP',
          description: 'Execute daily recurring checklists, compliance audits & manage SOP templates.',
          color: '#16a34a',
          icon: <CheckSquare size={14} />,
          chips: [
            { label: 'My Checklists', show: canSubTab('checklist', 'my_checklists'), onClick: () => onNavigate('checklist', 'my_checklists') },
            { label: 'Dashboard', show: canSubTab('checklist', 'dashboard'), onClick: () => onNavigate('checklist', 'dashboard') },
            { label: 'Templates Master', show: canSubTab('checklist', 'templates'), onClick: () => onNavigate('checklist', 'templates') },
            { label: 'Compliance & Audit', show: canSubTab('checklist', 'compliance'), onClick: () => onNavigate('checklist', 'compliance') }
          ],
          primaryAction: { label: 'Open My Checklists', icon: <CheckSquare size={13} />, onClick: () => onNavigate('checklist', 'my_checklists') }
        })}

        {renderModuleCard({
          id: 'party_master_card',
          title: 'Party Master & End Customers',
          badge: 'S00–S08',
          description: 'Manage distributor/dealer onboarding stages, channel hierarchy & end customer warranty.',
          color: '#0d9488',
          icon: <Building2 size={14} />,
          chips: [
            { label: 'Dashboard', show: canSubTab('party', 'dashboard'), onClick: () => onNavigate('party', 'dashboard') },
            { label: 'All Parties', show: canSubTab('party', 'all_party_stage'), onClick: () => onNavigate('party', 'all_party_stage') },
            ...['s00', 's01', 's02', 's03', 's04', 's05', 's06', 's07', 's08'].map(st => ({
              label: st.toUpperCase(),
              show: canSubTab('party', st),
              onClick: () => onNavigate('party', st)
            })),
            { label: 'Hierarchy Tree', show: canSubTab('party', 'hierarchy_tree'), onClick: () => onNavigate('party', 'hierarchy_tree') },
            { label: 'End Customers', show: canSubTab('party', 'end_customers'), onClick: () => onNavigate('party', 'end_customers') }
          ],
          primaryAction: { label: 'End Customer', icon: <Plus size={13} />, onClick: () => setIsEndCustomerModalOpen(true) },
          secondaryAction: { label: 'Party Desk', onClick: () => onNavigate('party', 'dashboard') }
        })}

        {renderModuleCard({
          id: 'field_force_card',
          title: 'Field Force & Live GPS',
          badge: 'LIVE GPS',
          description: 'Track field executives, live GPS radar, visit tasks, custom forms & app health.',
          color: '#ea580c',
          icon: <Navigation size={14} />,
          chips: [
            { label: 'Executive App', show: canSubTab('field_force', 'mobile_dashboard'), onClick: () => onNavigate('field_force', 'mobile_dashboard') },
            { label: 'Field Tasks', show: canSubTab('field_force', 'task_manager'), onClick: () => onNavigate('field_force', 'task_manager') },
            { label: 'Form Studio', show: canSubTab('field_force', 'form_studio'), onClick: () => onNavigate('field_force', 'form_studio') },
            { label: 'Live GPS Radar', show: canSubTab('field_force', 'live_radar'), onClick: () => onNavigate('field_force', 'live_radar') },
            { label: 'App Health', show: canSubTab('field_force', 'device_health'), onClick: () => onNavigate('field_force', 'device_health') }
          ],
          primaryAction: { label: 'Open Field Force', icon: <Navigation size={13} />, onClick: () => onNavigate('field_force') }
        })}

        {renderModuleCard({
          id: 'analytics_hub_card',
          title: 'Analytics & Scorecards',
          badge: 'BI',
          description: 'Executive dashboards, team scorecards, sales funnel & channel operations reports.',
          color: '#2563eb',
          icon: <PieChart size={14} />,
          chips: [
            { label: 'Overview', show: canSubTab('analytics', 'overview'), onClick: () => onNavigate('dashboard', 'overview') },
            { label: 'Team Scorecard', show: canSubTab('analytics', 'scorecard'), onClick: () => onNavigate('dashboard', 'scorecard') },
            { label: 'Lead Data', show: canSubTab('analytics', 'lead-data'), onClick: () => onNavigate('dashboard', 'lead-data') },
            { label: 'Delegation', show: canSubTab('analytics', 'delegation'), onClick: () => onNavigate('dashboard', 'delegation') },
            { label: 'Checklists', show: canSubTab('analytics', 'checklist'), onClick: () => onNavigate('dashboard', 'checklist') },
            { label: 'Attendance', show: canSubTab('analytics', 'attendance'), onClick: () => onNavigate('dashboard', 'attendance') },
            { label: 'Order Pipeline', show: canSubTab('analytics', 'order-pipeline'), onClick: () => onNavigate('dashboard', 'order-pipeline') },
            { label: 'Complaints', show: canSubTab('analytics', 'complaint-dashboard'), onClick: () => onNavigate('dashboard', 'complaint-dashboard') }
          ],
          primaryAction: { label: 'Executive Overview', icon: <PieChart size={13} />, onClick: () => onNavigate('dashboard', 'overview') }
        })}

        {renderModuleCard({
          id: 'call_ai_voice_card',
          title: 'Call Center & AI Voice',
          badge: 'TELEPHONY',
          description: 'Telecalling desk, contact lists, SIP admin monitor, AI voice agents & campaigns.',
          color: '#0891b2',
          icon: <PhoneCall size={14} />,
          chips: [
            { label: 'Telecalling Desk', show: canTab('callcenter'), onClick: () => onNavigate('callcenter') },
            { label: 'Contact List', show: canTab('call_contacts'), onClick: () => onNavigate('call_contacts') },
            { label: 'Call Logs', show: canTab('calladmin'), onClick: () => onNavigate('calladmin', 'calllogs') },
            { label: 'Live Monitor', show: canTab('calladmin'), onClick: () => onNavigate('calladmin', 'monitor') },
            { label: 'AI Voice Agents', show: canTab('aicallcenter'), onClick: () => onNavigate('aicallcenter', 'agents') },
            { label: 'AI Campaigns', show: canTab('aicallcenter'), onClick: () => onNavigate('aicallcenter', 'campaigns') },
            { label: 'Live AI Calls', show: canTab('aicallcenter'), onClick: () => onNavigate('aicallcenter', 'live_calls') },
            { label: 'Test Call', show: canTab('aicallcenter'), onClick: () => onNavigate('aicallcenter', 'test_call') }
          ],
          primaryAction: {
            label: canTab('callcenter') ? 'Open Calling Desk' : 'Open AI Voice',
            icon: <PhoneCall size={13} />,
            onClick: () => onNavigate(canTab('callcenter') ? 'callcenter' : 'aicallcenter')
          }
        })}

        {renderModuleCard({
          id: 'user_governance_card',
          title: 'User Management & Audit',
          badge: 'GOVERNANCE',
          description: 'Manage staff accounts, roles & permissions, org hierarchy, sessions & audit logs.',
          color: '#475569',
          icon: <ShieldCheck size={14} />,
          chips: [
            { label: 'User Manage', show: canSubTab('user_management_new', 'user_manage'), onClick: () => onNavigate('user_management_new', 'user_manage') },
            { label: 'Roles & Perms', show: canSubTab('user_management_new', 'roles'), onClick: () => onNavigate('user_management_new', 'roles') },
            { label: 'Org Hierarchy', show: canSubTab('user_management_new', 'hierarchy'), onClick: () => onNavigate('user_management_new', 'hierarchy') },
            { label: 'Active Sessions', show: canSubTab('user_management_new', 'sessions'), onClick: () => onNavigate('user_management_new', 'sessions') },
            { label: 'Audit Logs', show: canSubTab('user_management_new', 'audit'), onClick: () => onNavigate('user_management_new', 'audit') },
            { label: 'Team Mgmt', show: canTab('team'), onClick: () => onNavigate('team') }
          ],
          primaryAction: { label: 'Open User System', icon: <Users size={13} />, onClick: () => onNavigate('user_management_new', 'user_manage') }
        })}

        {renderModuleCard({
          id: 'ai_workflow_card',
          title: 'AI Studio & Workflows',
          badge: 'AI',
          description: 'AI Assistant chat, model configurations, RAG knowledge base & visual workflow builder.',
          color: '#9333ea',
          icon: <Bot size={14} />,
          chips: [
            { label: 'AI Assistant', show: canTab('ai'), onClick: () => onNavigate('ai') },
            { label: 'AI Admin & Models', show: canTab('aiadmin'), onClick: () => onNavigate('aiadmin') },
            { label: 'Knowledge Base', show: canTab('aiknowledgebase'), onClick: () => onNavigate('aiknowledgebase') },
            { label: 'Active Workflows', show: canTab('workplace'), onClick: () => onNavigate('workplace', 'active') },
            { label: 'Workflow Tracker', show: canTab('workplace'), onClick: () => onNavigate('workplace', 'tracker') }
          ],
          primaryAction: {
            label: canTab('ai') ? 'Open AI Assistant' : 'Open Workflows',
            icon: <Bot size={13} />,
            onClick: () => onNavigate(canTab('ai') ? 'ai' : 'workplace')
          }
        })}

        {renderModuleCard({
          id: 'communication_center_card',
          title: 'Communication Center',
          badge: 'OMNICHANNEL',
          description: 'WhatsApp Official & UnOfficial live chat, broadcast campaigns, templates & SMTP email.',
          color: '#059669',
          icon: <MessageCircle size={14} />,
          chips: [
            { label: 'WA Live Chat', show: canSubTab('whatsapp_official', 'live_chat'), onClick: () => onNavigate('whatsapp_official', 'live_chat') },
            { label: 'WA Templates', show: canSubTab('whatsapp_official', 'templates'), onClick: () => onNavigate('whatsapp_official', 'templates') },
            { label: 'WA Campaigns', show: canSubTab('whatsapp_official', 'campaigns'), onClick: () => onNavigate('whatsapp_official', 'campaigns') },
            { label: 'WA UnOfficial', show: canTab('whatsapp_unofficial'), onClick: () => onNavigate('whatsapp_unofficial') },
            { label: 'Email Templates', show: canSubTab('email_config', 'templates'), onClick: () => onNavigate('email_config', 'templates') },
            { label: 'Email Campaigns', show: canSubTab('email_config', 'campaigns'), onClick: () => onNavigate('email_config', 'campaigns') },
            { label: 'Email Logs', show: canSubTab('email_config', 'logs'), onClick: () => onNavigate('email_config', 'logs') }
          ],
          primaryAction: {
            label: canTab('whatsapp_official') ? 'Open WhatsApp Official' : 'Open Email Config',
            icon: <MessageCircle size={13} />,
            onClick: () => onNavigate(canTab('whatsapp_official') ? 'whatsapp_official' : 'email_config')
          }
        })}

        {renderModuleCard({
          id: 'purchase_locations_card',
          title: 'MRP, Locations & Settings',
          badge: 'OPERATIONS',
          description: 'Purchase MRP, Central Location Master, Sales Target planning & workspace settings.',
          color: '#7c3aed',
          icon: <Settings2 size={14} />,
          chips: [
            { label: 'MRP System', show: canTab('mrp'), onClick: () => onNavigate('mrp') },
            { label: 'MRP Against', show: canTab('mrp_against'), onClick: () => onNavigate('mrp_against') },
            { label: 'Location Master', show: canTab('location_master'), onClick: () => onNavigate('location_master') },
            { label: 'Sales Targets', show: canTab('sales_target_locations'), onClick: () => onNavigate('sales_target_locations') },
            { label: 'Company Settings', show: canTab('settings'), onClick: () => onNavigate('settings', 'business') },
            { label: 'Integrations & API', show: canSubTab('settings', 'integrations'), onClick: () => onNavigate('settings', 'integrations') }
          ],
          primaryAction: {
            label: canTab('settings') ? 'Workspace Settings' : 'Location Master',
            icon: <Settings2 size={13} />,
            onClick: () => onNavigate(canTab('settings') ? 'settings' : 'location_master')
          }
        })}

        {renderModuleCard({
          id: 'payroll_card',
          title: 'Payroll & Salary Management',
          badge: 'HR & PAYROLL',
          description: 'Attendance-linked monthly payroll runs, CTC structures, staff loans, PDF payslips & NEFT bank export.',
          color: '#0f766e',
          icon: <Building2 size={14} />,
          chips: [
            { label: 'Payroll Dashboard', show: canSubTab('payroll', 'dashboard'), onClick: () => onNavigate('payroll', 'dashboard') },
            { label: 'Salary & CTC', show: canSubTab('payroll', 'structures'), onClick: () => onNavigate('payroll', 'structures') },
            { label: 'Monthly Run', show: canSubTab('payroll', 'run_payroll'), onClick: () => onNavigate('payroll', 'run_payroll') },
            { label: 'Advances & Loans', show: canSubTab('payroll', 'advances_loans'), onClick: () => onNavigate('payroll', 'advances_loans') },
            { label: 'Payslips', show: canSubTab('payroll', 'payslips'), onClick: () => onNavigate('payroll', 'payslips') },
            { label: 'Bank & Statutory', show: canSubTab('payroll', 'bank_statutory'), onClick: () => onNavigate('payroll', 'bank_statutory') }
          ],
          primaryAction: {
            label: 'Open Payroll',
            icon: <Building2 size={13} />,
            onClick: () => onNavigate('payroll', 'run_payroll')
          }
        })}

        {renderModuleCard({
          id: 'compliance_assets_card',
          title: 'Compliance Vault & Company Assets',
          badge: 'OPERATIONS & ADMIN',
          description: 'Licenses, Contracts, Rent/Insurance renewals with IST alerts, Asset Register, QR Tags & Handover.',
          color: '#4f46e5',
          icon: <ShieldCheck size={14} />,
          chips: [
            { label: 'Risk Dashboard', show: canSubTab('compliance_assets', 'dashboard'), onClick: () => onNavigate('compliance_assets', 'dashboard') },
            { label: 'Licenses Vault', show: canSubTab('compliance_assets', 'compliance_vault'), onClick: () => onNavigate('compliance_assets', 'compliance_vault') },
            { label: 'Contracts & Rent', show: canSubTab('compliance_assets', 'contracts_renewals'), onClick: () => onNavigate('compliance_assets', 'contracts_renewals') },
            { label: 'Alerts Calendar', show: canSubTab('compliance_assets', 'alerts_calendar'), onClick: () => onNavigate('compliance_assets', 'alerts_calendar') },
            { label: 'Company Assets', show: canSubTab('compliance_assets', 'assets_register'), onClick: () => onNavigate('compliance_assets', 'assets_register') },
            { label: 'Issue & Custody', show: canSubTab('compliance_assets', 'asset_custody'), onClick: () => onNavigate('compliance_assets', 'asset_custody') }
          ],
          primaryAction: {
            label: 'Open Compliance & Assets',
            icon: <ShieldCheck size={13} />,
            onClick: () => onNavigate('compliance_assets', 'dashboard')
          }
        })}

        {/* User's Personalized Custom Cards (Built in Personal Home Studio) */}
        {(homePrefs.customCards || []).map(card => {
          const cardColor = card.color || '#4f46e5';
          const cardActions = (card.actionIds || []).map(id => permittedActionsMap.get(id)).filter(Boolean);
          const cardShortcuts = (card.shortcutIds || []).map(id => permittedShortcutsMap.get(id)).filter(Boolean);
          if (cardActions.length === 0 && cardShortcuts.length === 0) return null;

          return (
            <div
              key={card.id}
              style={{
                background: 'var(--bg-surface, #ffffff)',
                borderRadius: '11px',
                border: `1px solid ${cardColor}40`,
                padding: '0.7rem 0.8rem',
                boxShadow: '0 2px 6px -1px rgba(0, 0, 0, 0.03)',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between'
              }}
            >
              <div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.4rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', minWidth: 0 }}>
                    <div style={{
                      width: '26px', height: '26px', borderRadius: '7px',
                      background: `linear-gradient(135deg, ${cardColor}22, ${cardColor}40)`,
                      border: `1px solid ${cardColor}50`, color: cardColor,
                      display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0
                    }}>
                      <Sparkles size={14} />
                    </div>
                    <h3 style={{ fontSize: '0.88rem', fontWeight: 700, margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {card.title}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => openCustomize('custom')}
                    title="Edit custom card"
                    style={{
                      display: 'inline-flex', alignItems: 'center', gap: '0.2rem',
                      fontSize: '0.65rem', fontWeight: 700, padding: '1px 6px', borderRadius: '999px',
                      background: `${cardColor}14`, color: cardColor, border: `1px solid ${cardColor}30`, cursor: 'pointer'
                    }}
                  >
                    <Edit3 size={10} />
                    <span>CUSTOM</span>
                  </button>
                </div>
                {card.description && (
                  <p style={{ margin: '0.35rem 0 0 0', fontSize: '0.75rem', lineHeight: 1.35, color: 'var(--text-secondary, #64748b)' }}>
                    {card.description}
                  </p>
                )}

                {cardShortcuts.length > 0 && (
                  <div className="spc-home-stage-row" style={{ marginTop: '0.45rem', display: 'flex', flexWrap: 'wrap', gap: '0.26rem' }}>
                    {cardShortcuts.map(sc => (
                      <button
                        key={sc.id}
                        type="button"
                        className="spc-home-stage-chip"
                        onClick={() => onNavigate(sc.tab, sc.subTab, sc.stage)}
                        title={sc.isModuleRoot ? sc.label : `${sc.moduleLabel} → ${sc.label}`}
                        style={{
                          display: 'inline-flex', alignItems: 'center', gap: '0.22rem',
                          padding: '0.18rem 0.46rem', borderRadius: '6px',
                          backgroundColor: `${cardColor}12`, border: `1px solid ${cardColor}30`,
                          color: cardColor, fontSize: '0.69rem', fontWeight: 700, cursor: 'pointer'
                        }}
                      >
                        <span>{sc.label}</span>
                        <ArrowUpRight size={10} />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {cardActions.length > 0 && (
                <div className="spc-home-card-actions" style={{ marginTop: '0.55rem', display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                  {cardActions.map(act => (
                    <button
                      key={act.id}
                      type="button"
                      onClick={() => triggerActionById(act.id)}
                      style={{
                        flex: '1 1 110px',
                        padding: '0.36rem 0.55rem', borderRadius: '7px',
                        backgroundColor: act.bg, border: `1px solid ${act.border}`,
                        color: `color-mix(in srgb, ${act.tint} 45%, var(--spc-home-text))`,
                        fontWeight: 700, fontSize: '0.74rem', cursor: 'pointer',
                        display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.28rem'
                      }}
                    >
                      {renderActionIcon(act.icon, 12)}
                      <span>{act.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}

        {/* Helpful Empty State when user clears all cards */}
        {visibleWidgets.length === 0 && (homePrefs.customCards || []).length === 0 && (
          <div style={{
            gridColumn: '1 / -1',
            padding: '1.5rem 1rem',
            borderRadius: '11px',
            border: '1.5px dashed var(--border-light, #cbd5e1)',
            background: 'var(--bg-surface, #ffffff)',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '0.5rem'
          }}>
            <span style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--spc-home-text)' }}>
              Your Home cards grid is empty
            </span>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary, #64748b)' }}>
              Add any permitted module card, sub-tab shortcut, or create your own custom card.
            </span>
            <button
              type="button"
              onClick={() => openCustomize('cards')}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: '0.35rem',
                padding: '0.4rem 0.85rem', borderRadius: '8px',
                background: 'var(--accent-color, #4f46e5)', color: '#ffffff',
                border: 'none', fontWeight: 700, fontSize: '0.76rem', cursor: 'pointer'
              }}
            >
              <Plus size={14} />
              <span>Add Cards to Home</span>
            </button>
          </div>
        )}

      </div>

      {/* Customize Home Studio Modal */}
      <CustomizeHomeModal
        isOpen={isCustomizeModalOpen}
        onClose={() => setIsCustomizeModalOpen(false)}
        initialTab={customizeInitialTab}
        enabledWidgetIds={homePrefs.enabledWidgetIds}
        enabledActionIds={homePrefs.enabledActionIds}
        pinnedShortcutIds={homePrefs.pinnedShortcutIds}
        customCards={homePrefs.customCards}
        onSavePreferences={setHomePrefs}
        moduleAccess={moduleAccess}
        userRole={userRole}
        userEmail={userEmail}
        tenantEntitlements={tenantEntitlements}
        tenantId={tenantId}
        userId={userId}
      />

      {/* Instant End Customer Registration Modal */}
      <RegisterEndCustomerModal
        isOpen={isEndCustomerModalOpen}
        onClose={() => setIsEndCustomerModalOpen(false)}
        tenantId={tenantId || 'TNT00002'}
        onSuccess={() => setIsEndCustomerModalOpen(false)}
      />

      {/* Instant Order Entry Modal */}
      <InstantOrderModal
        isOpen={isOrderModalOpen}
        onClose={() => setIsOrderModalOpen(false)}
        tenantId={tenantId}
        userId={userId}
        userName={userName}
        userCompany={userCompany}
      />

      {/* Instant Complaint Ticket Modal */}
      <InstantComplaintModal
        isOpen={isComplaintModalOpen}
        onClose={() => setIsComplaintModalOpen(false)}
        tenantId={tenantId}
        userId={userId}
        userName={userName}
      />

      {/* Instant Lead Registration Modal */}
      <LeadFormModal
        isOpen={isLeadModalOpen}
        onClose={() => setIsLeadModalOpen(false)}
        userName={userName}
        userId={userId}
        userCompany={userCompany}
        teamMembers={teamMembers}
        onLeadAdded={() => setIsLeadModalOpen(false)}
      />

      {/* Instant Delegation Task Assignment Modal */}
      <InstantDelegationModal
        isOpen={isDelegationModalOpen}
        onClose={() => setIsDelegationModalOpen(false)}
        tenantId={tenantId}
        userId={userId}
        userName={userName}
        userEmail={userEmail}
        userCompany={userCompany}
        teamMembers={teamMembers}
      />

      {/* Instant Missing Punch Modal */}
      <InstantMissingPunchModal
        isOpen={isMissingPunchModalOpen}
        onClose={() => setIsMissingPunchModalOpen(false)}
        tenantId={tenantId}
        userId={userId}
        userName={userName}
        userEmail={userEmail}
      />

      {/* Instant Leave Application Modal */}
      <InstantLeaveModal
        isOpen={isLeaveModalOpen}
        onClose={() => setIsLeaveModalOpen(false)}
        tenantId={tenantId}
        userId={userId}
        userName={userName}
        userEmail={userEmail}
        userCompany={userCompany}
      />

      {/* Instant Task Planner Modal (Schedule New Daily Task) */}
      <QuickTaskModal
        isOpen={isTaskPlannerModalOpen}
        onClose={() => setIsTaskPlannerModalOpen(false)}
        onSave={async (formData) => {
          const res = await createTaskPlannerItem({ ...formData, tenant_id: tenantId }, tenantId);
          if (!res?.success) {
            throw new Error(res?.error || 'Failed to schedule task');
          }
          if (typeof window !== 'undefined') {
            try {
              window.dispatchEvent(new CustomEvent('task_planner_updated'));
            } catch {}
          }
        }}
        employeeName={userName}
        employeeEmail={userEmail}
        tenantId={tenantId}
        userCompany={userCompany}
      />
    </div>
  );
}
