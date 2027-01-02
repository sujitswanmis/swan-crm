'use client';
import SubscriptionEntry from '@/components/SaaS/SubscriptionEntry';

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
import {
  checkAttendancePlatformAccess,
  prepareAttendancePunch,
  getFastPreWarmGPS,
  openNativeAttendanceSettings
} from '@/utils/geoAttendance';
import PunchGpsDiagnosticModal from '@/components/common/PunchGpsDiagnosticModal';
import { ExecutiveKpiCard } from '@/components/common/ExecutiveKpiCard';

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
  const [punchStep, setPunchStep] = useState('');
  const [punchNotice, setPunchNotice] = useState(null);
  const [gpsDiagnosticModal, setGpsDiagnosticModal] = useState(null);
  const warmGpsRef = useRef(null);

  useEffect(() => {
    if (!userEmail || typeof window === 'undefined') return;
    const tp = moduleAccess?.tracking_policy || 'PUNCH_ONLY';
    if (tp === 'ATTENDANCE_ONLY') return;
    let active = true;
    (async () => {
      try {
        if (navigator.permissions?.query) {
          const p = await navigator.permissions.query({ name: 'geolocation' });
          if (p?.state === 'denied') return;
        }
      } catch {}
      try {
        const fix = await getFastPreWarmGPS(1500);
        if (active && fix?.success) {
          warmGpsRef.current = {
            lat: fix.latitude,
            lng: fix.longitude,
            accuracy: fix.accuracy,
            capturedAt: Date.now()
          };
        }
      } catch {}
    })();
    return () => { active = false; };
  }, [userEmail, moduleAccess?.tracking_policy]);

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

  // Direct Punch In / Out Action (enforces Smart Attendance platform matrix + 3-tier GPS policy + Offline Sync Center fallback)
  const handleDirectPunch = async (type = 'IN', overrideCoords = null) => {
    if (!userEmail || punching) return;
    setPunching(true);
    setPunchStep('gps');
    setPunchNotice(null);
    let noticeTtlMs = 5000;

    // 1. Layer 1 & Layer 2 Smart Attendance Platform Matrix Check (Web / Win / And / iOS)
    const platCheck = checkAttendancePlatformAccess(moduleAccess, userRole, userEmail);
    if (!platCheck.allowed) {
      setPunchNotice({ type: 'error', message: platCheck.error });
      setPunching(false);
      setPunchStep('');
      setTimeout(() => { setPunchNotice(null); }, 8000);
      return;
    }

    // 2. Exact Smart Attendance 3-Tier GPS Policy Check (ATTENDANCE_ONLY | PUNCH_ONLY | LIVE_TRACKING)
    const trackingPolicy = moduleAccess?.tracking_policy || 'PUNCH_ONLY';
    const warm = warmGpsRef.current;
    const cachedCoords = warm
      ? { lat: warm.lat, lng: warm.lng, accuracy: warm.accuracy, ageMs: Math.max(0, Date.now() - warm.capturedAt) }
      : null;
    const gpsRes = await prepareAttendancePunch({ tenant: tenantId, email: userEmail, type, tracking: trackingPolicy, cachedCoords, overrideCoords });
    if (!gpsRes.ok) {
      const settingsMode = gpsRes.needsLocationSettings ? 'location' : (gpsRes.needsAppSettings ? 'app' : null);
      setPunchNotice({ type: 'error', message: gpsRes.error, settingsMode });
      if (gpsRes.needsAppSettings || gpsRes.needsLocationSettings || gpsRes.retryGps || gpsRes.diagnostics) setGpsDiagnosticModal({ isOpen: true, punchType: type, issue: gpsRes });
      setPunching(false);
      setPunchStep('');
      setTimeout(() => { setPunchNotice(null); }, 9000);
      return;
    }
    if (overrideCoords) setGpsDiagnosticModal(null);
    if (gpsRes.latitude != null && gpsRes.longitude != null) {
      warmGpsRef.current = {
        lat: gpsRes.latitude,
        lng: gpsRes.longitude,
        accuracy: gpsRes.accuracy ?? null,
        capturedAt: Date.now()
      };
    }

    const resolvedLocation = gpsRes.location;
    const resolvedMethod = gpsRes.method;

    const punchCapturedAt = Date.now();
    const saveHomeOfflinePunch = async () => {
      const check = canPerformOfflineAction('attendancePunch');
      if (!check.allowed) {
        noticeTtlMs = 8000;
        setPunchNotice({ type: 'error', message: check.reason });
        showSyncToast(check.reason, 'error', 6000);
        return false;
      }

      const now = new Date(punchCapturedAt);
      const nowIso = now.toISOString();
      const todayDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);
      const normEmail = userEmail.trim().toLowerCase();
      const isOut = type === 'OUT';

      if (isOut && !todayAttendance?.in_time) {
        noticeTtlMs = 8000;
        setPunchNotice({ type: 'error', message: 'Punch In record missing for Punch Out.' });
        return false;
      }

      const totalMinutes = isOut && todayAttendance?.in_time
        ? Math.max(0, Math.round((now.getTime() - new Date(todayAttendance.in_time).getTime()) / 60000))
        : 0;

      const offlinePayload = {
        evidence: gpsRes.evidence, clientPlatform: platCheck.platformKey,
        email: normEmail,
        userId,
        empName: userName,
        tenant_id: tenantId,
        attendance_date: todayDate,
        ...(isOut
          ? {
              out_time: nowIso,
              out_location: resolvedLocation,
              out_method: resolvedMethod,
              total_working_minutes: totalMinutes
            }
          : {
              in_time: nowIso,
              in_location: resolvedLocation,
              in_method: resolvedMethod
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
        message: `⚡ Offline Punch ${type.toLowerCase()} queued at ${timeNow}. Pending verification.`
      });
      showSyncToast(`⚡ Offline Punch-${isOut ? 'Out' : 'In'} queued for verification in Offline Sync Center.`, 'info', 4500);
      return true;
    };

    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await saveHomeOfflinePunch();
        return;
      }

      setPunchStep('saving');
      const punchFn = type === 'IN' ? punchIn : punchOut;
      const res = await punchFn({
        email: userEmail,
        userId,
        empName: userName,
        userCompany,
        method: resolvedMethod,
        tenantId,
        location: resolvedLocation,
        evidence: gpsRes.evidence,
        clientPlatform: platCheck.platformKey
      });

      if (res?.success) {
        const now = new Date();
        const todayDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);
        const normEmail = userEmail.trim().toLowerCase();
        const timeNow = now.toLocaleTimeString('en-IN', {
          timeZone: 'Asia/Kolkata',
          hour: '2-digit',
          minute: '2-digit',
          hour12: true
        });
        if (res.data) {
          setTodayAttendance(res.data);
          if (typeof window !== 'undefined') {
            try {
              localStorage.setItem(`att_today_record_${tenantId}_${normEmail}_${todayDate}`, JSON.stringify(res.data));
            } catch {}
          }
        }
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
        void loadTodayAttendance();
      } else {
        noticeTtlMs = 8000;
        setPunchNotice({
          type: 'error',
          message: res?.error || `Failed to punch ${type.toLowerCase()}`
        });
      }
    } catch (err) {
      if (isOfflineNetworkError(err)) {
        await saveHomeOfflinePunch();
      } else {
        noticeTtlMs = 8000;
        setPunchNotice({
          type: 'error',
          message: err.message || 'Error executing punch'
        });
      }
    } finally {
      setPunching(false);
      setPunchStep('');
      setTimeout(() => {
        setPunchNotice(null);
      }, noticeTtlMs);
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
        className="crm-saas-card crm-saas-card-interactive p-4 flex flex-col justify-between gap-3"
        style={{ borderColor: `${color}35` }}
      >
        <div>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className="w-8 h-8 rounded-xl border border-solid flex items-center justify-center shrink-0"
                style={{
                  background: `linear-gradient(135deg, ${color}1c, ${color}33)`,
                  borderColor: `${color}45`,
                  color
                }}
              >
                {icon}
              </div>
              <h3 className="text-sm font-bold m-0 text-ink tracking-tight truncate">
                {title}
              </h3>
            </div>
            {badge && (
              <span
                className="text-[10px] font-bold px-2.5 py-0.5 rounded-full border border-solid whitespace-nowrap shrink-0 tracking-wide"
                style={{
                  color,
                  background: `color-mix(in srgb, ${color} 12%, var(--bg-surface, #ffffff))`,
                  borderColor: `color-mix(in srgb, ${color} 28%, transparent)`
                }}
              >
                {badge}
              </span>
            )}
          </div>
          {description && (
            <p className="hidden md:block mt-2 mb-0 text-xs leading-relaxed text-muted">
              {description}
            </p>
          )}
          {allowedChips.length > 0 && (
            <div className="mt-3">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-muted mb-1.5 flex items-center gap-1">
                <Zap size={10} style={{ color }} />
                <span>Quick Jump</span>
              </div>
              <div className="spc-home-stage-row flex flex-wrap gap-1.5 items-center">
                {allowedChips.map(ch => (
                  <button
                    key={ch.label}
                    type="button"
                    className="spc-home-stage-chip px-2 py-1 rounded-lg border border-solid text-[11px] font-semibold cursor-pointer transition-all duration-150 hover:-translate-y-px hover:shadow-xs"
                    onClick={ch.onClick}
                    title={ch.title || ch.label}
                    style={{
                      backgroundColor: `${color}12`,
                      borderColor: `${color}30`,
                      color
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
          <div className="spc-home-card-actions pt-2.5 border-0 border-t border-solid border-line flex gap-2">
            {primaryAction && (
              <button
                type="button"
                onClick={primaryAction.onClick}
                className="flex-[1.2] px-3 py-2 rounded-xl border-0 text-white font-semibold text-xs cursor-pointer flex items-center justify-center gap-1.5 shadow-xs hover:opacity-95 active:scale-[0.99] transition-all"
                style={{
                  background: `linear-gradient(135deg, ${color} 0%, ${color}dd 100%)`,
                  boxShadow: `0 2px 6px ${color}33`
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
                className="crm-saas-btn-secondary px-3 py-2 text-xs cursor-pointer inline-flex items-center gap-1"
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
    <div className="spc-workspace-home p-0 w-full flex flex-col gap-3.5 text-ink">
      {/* 1. Header Greeting & Status Bar */}
      <div className="spc-home-greeting bg-gradient-to-r from-indigo-500/[0.07] via-blue-500/[0.05] to-violet-500/[0.06] border border-solid border-indigo-500/20 rounded-2xl px-4 py-3 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5 lg:gap-3 shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden">
        <div className="flex flex-col md:flex-row md:flex-wrap md:items-center gap-y-1.5 md:gap-x-2.5 md:gap-y-1 min-w-0 lg:flex-1">
          <div className="flex items-center justify-between md:justify-start gap-2 min-w-0 w-full md:w-auto">
            <div className="flex items-center gap-1.5 min-w-0 flex-1 md:flex-initial">
              <span className="text-base sm:text-lg leading-none shrink-0">👋</span>
              <h1 className="spc-home-title text-[14.5px] sm:text-base leading-tight font-extrabold m-0 tracking-tight text-[var(--spc-home-text,var(--text-primary,#0f172a))] truncate md:whitespace-nowrap min-w-0">
                {istGreeting}, {userName || 'Colleague'}!
              </h1>
              {!isMasterAdminUser && <SubscriptionEntry role={userRole} access={moduleAccess} />}
            </div>
            <span
              className={`spc-home-role md:hidden font-bold px-2 py-0.5 rounded-full text-[9.5px] tracking-wide whitespace-nowrap shrink-0 border border-solid ${
                isMasterAdminUser
                  ? 'text-amber-700 bg-amber-500/15 border-amber-500/35'
                  : 'text-[var(--spc-home-violet,var(--accent-color,#4f46e5))] bg-indigo-500/12 border-indigo-500/25'
              }`}
            >
              {isMasterAdminUser ? '👑 MASTER ADMIN' : (userRole?.toUpperCase() || 'EMPLOYEE')}
            </span>
          </div>
          <div className="spc-home-meta hidden md:flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted min-w-0">
            <span className="spc-home-lead-sep opacity-40">•</span>
            <span className="inline-flex items-center gap-1.5 font-medium tabular-nums min-w-0 max-w-full">
              <Clock className="spc-home-accent-icon text-blue-500 shrink-0" size={12} />
              <span className="truncate sm:whitespace-nowrap">{istTimeStr || 'IST'}</span>
            </span>
            <span className="opacity-40">•</span>
            <span
              className={`spc-home-role font-bold px-2.5 py-0.5 rounded-full text-[10px] tracking-wide whitespace-nowrap shrink-0 border border-solid ${
                isMasterAdminUser
                  ? 'text-amber-700 bg-amber-500/15 border-amber-500/35'
                  : 'text-[var(--spc-home-violet,var(--accent-color,#4f46e5))] bg-indigo-500/12 border-indigo-500/25'
              }`}
            >
              {isMasterAdminUser ? '👑 MASTER ADMIN' : (userRole?.toUpperCase() || 'EMPLOYEE')}
            </span>
          </div>
        </div>

        {/* Add Anything & Customize Home Triggers */}
        <div className="grid grid-cols-2 gap-2 w-full sm:flex sm:w-auto sm:items-center sm:shrink-0">
          <button
            type="button"
            onClick={() => openCustomize('shortcuts')}
            title="Pin any permitted module, sub-tab, stage, or create your own custom Home card"
            className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 min-h-[34px] sm:min-h-0 rounded-xl bg-accent/10 hover:bg-accent/15 border border-solid border-accent/30 text-accent font-semibold text-xs cursor-pointer whitespace-nowrap transition-all"
          >
            <Plus size={13} className="shrink-0" />
            <span>Add to Home</span>
          </button>
          <button
            type="button"
            onClick={() => openCustomize('cards')}
            className="crm-saas-btn-secondary inline-flex items-center justify-center gap-1.5 px-3 py-1.5 min-h-[34px] sm:min-h-0 text-xs cursor-pointer whitespace-nowrap shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
          >
            <Sliders className="spc-home-accent-icon text-blue-600 shrink-0" size={13} />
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
          <div className="flex items-center gap-1.5 w-full sm:w-auto sm:inline-flex sm:shrink-0 sm:ml-auto">
            <button
              type="button"
              onClick={() => openCustomize('shortcuts')}
              title="Pin any permitted page, sub-tab or action to this quick bar"
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1 px-2.5 py-1 min-h-[30px] sm:min-h-[28px] rounded-lg bg-[var(--spc-home-control-surface,var(--bg-primary,#f8fafc))] hover:bg-raised border border-solid border-line text-[var(--spc-home-text,var(--text-primary,#0f172a))] text-[11px] font-semibold whitespace-nowrap cursor-pointer transition-colors"
            >
              <Plus size={11} className="shrink-0" />
              <span>Pin Shortcuts</span>
            </button>
            {quickPanelAutoHide && (
              <button
                type="button"
                onClick={() => setQuickPanelExpanded(prev => !prev)}
                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1 px-2.5 py-1 min-h-[30px] sm:min-h-[28px] rounded-lg bg-[var(--spc-home-control-surface,var(--bg-primary,#f8fafc))] hover:bg-raised border border-solid border-line text-[var(--spc-home-text,var(--text-primary,#0f172a))] text-[11px] font-semibold whitespace-nowrap cursor-pointer transition-colors"
              >
                <span>{showQuickBody ? 'Hide' : 'Show'}</span>
                {showQuickBody ? <ChevronUp size={12} className="shrink-0" /> : <ChevronDown size={12} className="shrink-0" />}
              </button>
            )}
            <button
              type="button"
              onClick={toggleQuickAutoHide}
              title={quickPanelAutoHide ? 'Auto-Hide ON — click to Pin open' : 'Pinned open — click to enable Auto-Hide'}
              aria-pressed={quickPanelAutoHide}
              className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1 px-2.5 py-1 min-h-[30px] sm:min-h-[28px] rounded-lg border border-solid text-[11px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                quickPanelAutoHide
                  ? 'bg-accent/12 border-accent/35 text-accent'
                  : 'bg-[var(--spc-home-control-surface,var(--bg-primary,#f8fafc))] hover:bg-raised border-line text-[var(--spc-home-muted,var(--text-secondary,#64748b))]'
              }`}
            >
              <Pin size={11} className="shrink-0" />
              <span>{quickPanelAutoHide ? 'Auto-Hide On' : 'Pin / Auto-Hide'}</span>
            </button>
          </div>
        );

        return (
          <div
            ref={quickPanelRef}
            className="spc-home-quick crm-saas-card px-4 py-3 flex flex-col gap-2.5"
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
          >
            {!showQuickBody && (
              <div className="flex items-center justify-end gap-2 flex-wrap">
                {quickControls}
              </div>
            )}

            {showQuickBody && (
              <>
                {visibleActions.length === 0 && visiblePages.length === 0 && (
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="text-xs text-[var(--spc-home-muted,var(--text-secondary,#64748b))] py-0.5">
                      No quick actions or page shortcuts pinned yet. Click <strong>+ Pin Shortcuts</strong> to add anything from your permitted modules.
                    </div>
                    {quickControls}
                  </div>
                )}

                {/* Tier 1: ⚡ Instant Action Creation (Direct Modals / Popups) */}
                {visibleActions.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="spc-home-quick-label flex items-center gap-1.5 text-xs font-bold text-[var(--spc-home-text,var(--text-primary,#0f172a))] whitespace-nowrap">
                        <Zap className="spc-home-accent-icon text-amber-500" size={13} />
                        <span>Instant Action Creation:</span>
                      </div>
                      {quickControls}
                    </div>
                    <div className="mobile-scroll-row no-scrollbar min-w-0 max-w-full flex flex-wrap items-center gap-1.5">
                      {visibleActions.map(btn => (
                        <button
                          key={btn.id}
                          type="button"
                          onClick={() => handleQuickButtonPress(btn.onClick)}
                          title={btn.title || btn.description}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-solid font-semibold text-xs whitespace-nowrap cursor-pointer transition-all duration-150 hover:-translate-y-px hover:shadow-xs"
                          style={{
                            backgroundColor: btn.bg,
                            borderColor: btn.border,
                            color: `color-mix(in srgb, ${btn.tint} 40%, var(--spc-home-text))`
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
                  <div className="spc-home-quick-divider h-px bg-line" />
                )}

                {/* Tier 2: 🚀 Instant Page (1-Click Direct Page & Sub-Tab Links) */}
                {visiblePages.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="spc-home-quick-label flex items-center gap-1.5 text-xs font-bold text-[var(--spc-home-text,var(--text-primary,#0f172a))]">
                        <Navigation className="spc-home-accent-icon text-blue-600" size={13} />
                        <span>Instant Page:</span>
                      </div>
                      {visibleActions.length === 0 && quickControls}
                    </div>
                    <div className="mobile-scroll-row no-scrollbar min-w-0 max-w-full flex flex-wrap items-center gap-1.5">
                      {visiblePages.map(btn => (
                        <button
                          key={btn.id}
                          type="button"
                          onClick={() => handleQuickButtonPress(btn.onClick)}
                          title={btn.isModuleRoot ? btn.label : `${btn.moduleLabel} → ${btn.label}`}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--spc-home-control-surface,var(--bg-primary,#f8fafc))] hover:bg-raised border border-solid border-line hover:border-line-strong text-[var(--spc-home-text,var(--text-primary,#0f172a))] font-semibold text-xs whitespace-nowrap cursor-pointer transition-all duration-150 hover:-translate-y-px hover:shadow-xs"
                        >
                          {btn.iconEl}
                          <span>{btn.label}</span>
                          <ArrowUpRight size={11} className="text-[var(--spc-home-muted,var(--text-secondary,#64748b))]" />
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
      <div className="spc-home-widgets lux-stagger grid min-w-0 grid-cols-[repeat(auto-fill,minmax(min(100%,310px),1fr))] gap-2.5 md:gap-3.5">
        {/* 👑 EXCLUSIVE MASTER ADMIN COMMAND CENTER (Strictly Master Admin Only) */}
        {isMasterAdminUser && isWidgetVisible('master_command_center') && (
          <div className="col-span-full min-w-0 rounded-2xl border border-solid border-amber-500/30 bg-gradient-to-br from-amber-500/[0.07] via-surface to-indigo-500/[0.06] p-3.5 md:p-5 shadow-[0_2px_10px_rgba(217,119,6,0.08)] flex flex-col gap-3 md:gap-4">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-500 to-amber-600 text-white flex items-center justify-center shadow-sm shrink-0">
                  <Crown size={17} />
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-[15px] font-extrabold m-0 text-ink tracking-tight">Master Admin Command Center</h3>
                  <span className="text-[10px] font-bold tracking-wider px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-700 border border-solid border-amber-500/30">
                    MULTI-TENANT CONTROL
                  </span>
                </div>
              </div>
              <div className="inline-flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={loadMasterPlatformPulse}
                  disabled={loadingMasterStats}
                  title="Refresh live multi-tenant SaaS telemetry"
                  className="crm-saas-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs cursor-pointer"
                >
                  <RefreshCw size={12} className={loadingMasterStats ? 'animate-spin' : ''} />
                  <span>{loadingMasterStats ? 'Syncing...' : 'Refresh'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('saas_master', 'tenants')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-gradient-to-br from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white border-0 text-xs font-semibold cursor-pointer shadow-xs transition-all"
                >
                  <span>SaaS Master</span>
                  <ArrowUpRight size={12} />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('config_master', 'status')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-gradient-to-br from-indigo-500 to-indigo-600 hover:from-indigo-600 hover:to-indigo-700 text-white border-0 text-xs font-semibold cursor-pointer shadow-xs transition-all"
                >
                  <span>Config Master</span>
                  <ArrowUpRight size={12} />
                </button>
              </div>
            </div>

            {/* Live SaaS Telemetry KPIs */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 md:gap-3">
              {[
                {
                  label: 'Client Workspaces',
                  value: masterStatsLoaded ? `${masterMetrics.activeCount} / ${masterMetrics.totalClients}` : '—',
                  sub: 'Active Tenants',
                  tone: 'amber',
                  icon: Building2,
                  onClick: () => onNavigate('saas_master', 'tenants')
                },
                {
                  label: 'Active Staff Seats',
                  value: masterStatsLoaded ? `${masterMetrics.totalActiveUsers}` : '—',
                  sub: 'Across All Workspaces',
                  tone: 'blue',
                  icon: Users,
                  onClick: () => onNavigate('saas_master', 'analytics')
                },
                {
                  label: 'Pending Requests',
                  value: masterStatsLoaded ? `${masterMetrics.pendingRequestsCount}` : '—',
                  sub: masterMetrics.pendingRequestsCount > 0 ? 'Needs Approval' : 'All Clear',
                  tone: masterMetrics.pendingRequestsCount > 0 ? 'rose' : 'emerald',
                  icon: AlertCircle,
                  onClick: () => onNavigate('saas_master', 'requests')
                },
                {
                  label: 'Trials & Renewals',
                  value: masterStatsLoaded ? `${masterMetrics.trialsOrExpiringCount}` : '—',
                  sub: 'Expiry Radar',
                  tone: masterMetrics.trialsOrExpiringCount > 0 ? 'orange' : 'teal',
                  icon: Clock,
                  onClick: () => onNavigate('saas_master', 'trials')
                }
              ].map(kpi => (
                <ExecutiveKpiCard
                  key={kpi.label}
                  label={kpi.label}
                  value={kpi.value}
                  sub={
                    <span className="inline-flex items-center justify-between gap-1 w-full">
                      <span className="truncate">{kpi.sub}</span>
                      <ArrowUpRight size={11} className="shrink-0" />
                    </span>
                  }
                  icon={kpi.icon}
                  tone={kpi.tone}
                  onClick={kpi.onClick}
                />
              ))}
            </div>

            {/* Live Client Workspaces Pulse Chips */}
            {masterMetrics.topClients.length > 0 && (
              <div className="flex flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar md:flex-wrap items-center gap-1.5 max-w-full">
                <span className="shrink-0 text-[12px] md:text-[11px] font-semibold text-muted mr-1">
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
                      className="shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-surface hover:bg-raised border border-solid text-[var(--spc-home-text,var(--text-primary,#0f172a))] text-[12px] md:text-[11px] font-semibold cursor-pointer transition-colors"
                      style={{ borderColor: `${statusCol}40` }}
                    >
                      <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: statusCol }} />
                      <span>{t.name}</span>
                      <span className="text-[10px] text-muted tabular-nums">
                        {t.active_users_count || 0}/{t.is_master_hq ? '∞' : (t.user_seat_limit || 0)}
                      </span>
                      {pend > 0 && (
                        <span className="text-[10px] font-bold px-1.5 rounded-full bg-red-500 text-white tabular-nums">
                          {pend}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Master System Direct Launchpad */}
            <div className="flex flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar md:flex-wrap items-center gap-1.5 pt-3 border-0 border-t border-solid border-line max-w-full">
              {[
                { label: 'Workspaces 360°', tab: 'saas_master', sub: 'tenants', col: '#d97706' },
                { label: 'Pricing Catalog', tab: 'saas_master', sub: 'pricing', col: '#d97706' },
                { label: 'Modules & Quotas', tab: 'saas_master', sub: 'modules', col: '#d97706' },
                { label: 'Telephony & SMTP', tab: 'saas_master', sub: 'telephony', col: '#d97706' },
                { label: 'Master Invoices', tab: 'saas_master', sub: 'billing', col: '#d97706' },
                { label: 'User Notifications', tab: 'config_master', sub: 'notifications', col: '#4f46e5' },
                { label: 'System Health & Logs', tab: 'config_master', sub: 'status', col: '#4f46e5' },
                { label: 'Platform OTP & Msg', tab: 'config_master', sub: 'messages', col: '#4f46e5' },
                { label: 'Automation API', tab: 'config_master', sub: 'automation', col: '#4f46e5' },
                { label: 'Navigation Rules', tab: 'config_master', sub: 'navigation', col: '#4f46e5' },
                { label: 'Tenant APIs', tab: 'config_master', sub: 'tenant_integrations', col: '#4f46e5' },
                { label: 'Offline Rule', tab: 'config_master', sub: 'offline_rule', col: '#4f46e5' },
                { label: 'Public Users', tab: 'config_master', sub: 'public_users', col: '#4f46e5' },
                { label: 'App Releases', tab: 'config_master', sub: 'app_releases', col: '#4f46e5' },
                { label: 'Cron Monitor', tab: 'config_master', sub: 'cron_jobs', col: '#4f46e5' },
                { label: 'Security & Audit', tab: 'config_master', sub: 'security', col: '#4f46e5' },
                { label: 'Workflow Builder', tab: 'workplace', sub: 'active', col: '#0284c7' },
                { label: 'User Audit Logs', tab: 'user_management_new', sub: 'audit', col: '#475569' },
                { label: 'AI Admin & Models', tab: 'aiadmin', sub: null, col: '#9333ea' }
              ].map(link => (
                <button
                  key={link.label}
                  type="button"
                  onClick={() => onNavigate(link.tab, link.sub)}
                  className="shrink-0 whitespace-nowrap inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-solid text-[12px] md:text-[11px] font-semibold cursor-pointer transition-all hover:-translate-y-px"
                  style={{
                    backgroundColor: `${link.col}12`,
                    borderColor: `${link.col}30`,
                    color: `color-mix(in srgb, ${link.col} 65%, var(--spc-home-text))`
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
          <div className="crm-saas-card crm-saas-card-interactive p-4 flex flex-col justify-between gap-3 border-orange-500/25">
            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-orange-500/15 to-orange-500/25 border border-solid border-orange-500/35 text-orange-500 flex items-center justify-center shrink-0">
                    <Clock size={15} />
                  </div>
                  <h3 className="text-sm font-bold m-0 text-ink tracking-tight truncate">
                    Smart Attendance
                  </h3>
                </div>
                <span
                  className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border border-solid whitespace-nowrap shrink-0 tracking-wide ${
                    attOutTime
                      ? canRePunchIn
                        ? 'text-[var(--spc-home-violet,#7c3aed)] bg-violet-500/12 border-violet-500/30'
                        : 'text-muted bg-raised border-line'
                      : attInTime
                        ? 'text-[var(--spc-home-success,#16a34a)] bg-emerald-500/12 border-emerald-500/30'
                        : 'text-[var(--spc-home-warning,#ea580c)] bg-orange-500/12 border-orange-500/30'
                  }`}
                >
                  {attOutTime ? (canRePunchIn ? 'ON BREAK' : 'COMPLETED') : (attInTime ? 'PUNCHED IN' : 'NOT PUNCHED')}
                </span>
              </div>

              {/* Status Banner */}
              <div
                className={`mt-2.5 px-3 py-2 rounded-xl border border-solid text-xs flex flex-col gap-1 ${
                  attOutTime
                    ? canRePunchIn
                      ? 'bg-violet-500/8 border-violet-500/25'
                      : 'bg-raised border-line'
                    : attInTime
                      ? 'bg-emerald-500/8 border-emerald-500/25'
                      : 'bg-orange-500/8 border-orange-500/25'
                }`}
              >
                {attInTime ? (
                  <div className="tabular-nums">
                    <span className="font-bold text-[var(--spc-home-success,#15803d)]">
                      🟢 In: {attInTime}
                    </span>
                    {attOutTime ? (
                      <span className="ml-2 font-bold text-muted">
                        • Out: {attOutTime}
                      </span>
                    ) : (
                      <span className="ml-2 text-[var(--spc-home-success,#16a34a)] text-xs font-medium">
                        (Active Shift)
                      </span>
                    )}
                    {canRePunchIn && (
                      <div className="mt-1 text-[11px] text-[var(--spc-home-violet,#7c3aed)] font-semibold">
                        Multi-punch enabled — you can punch in again
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-[var(--spc-home-warning,#ea580c)] font-semibold">
                    🔴 You have not punched in today yet.
                  </div>
                )}
                {punchNotice && (
                  <div
                    className={`text-xs font-bold mt-0.5 flex flex-wrap items-center gap-2 ${
                      punchNotice.type === 'success'
                        ? 'text-[var(--spc-home-success,#16a34a)]'
                        : 'text-[var(--spc-home-danger,#dc2626)]'
                    }`}
                  >
                    <span>{punchNotice.message}</span>
                    {punchNotice.settingsMode &&
                      typeof window !== 'undefined' &&
                      Boolean(window.Capacitor?.isNativePlatform?.()) && (
                        <button
                          type="button"
                          onClick={() => openNativeAttendanceSettings(punchNotice.settingsMode)}
                          className="px-2 py-0.5 rounded-md border border-solid border-red-500/40 bg-red-500/10 text-[var(--spc-home-danger,#dc2626)] text-[11px] font-bold cursor-pointer hover:bg-red-500/20"
                        >
                          Open Phone Settings
                        </button>
                      )}
                  </div>
                )}
              </div>
            </div>

            <div className="pt-2.5 border-0 border-t border-solid border-line flex flex-col gap-2">
              {/* Direct Action Buttons */}
              <div className="spc-home-card-actions flex gap-2">
                {!attInTime ? (
                  /* No punch yet — show Punch In */
                  <button
                    type="button"
                    disabled={punching}
                    onClick={() => handleDirectPunch('IN')}
                    className={`flex-[1.2] px-3 py-2 rounded-xl border-0 bg-gradient-to-br from-emerald-600 to-emerald-700 text-white font-semibold text-xs flex items-center justify-center gap-1.5 shadow-xs transition-all ${
                      punching ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer hover:opacity-95 active:scale-[0.99]'
                    }`}
                  >
                    {punching ? <Loader2 size={13} className="animate-spin" /> : <Zap size={13} />}
                    <span>{punching ? (punchStep === 'gps' ? 'Locating GPS...' : 'Saving...') : 'Direct Punch In'}</span>
                  </button>
                ) : !attOutTime ? (
                  /* Punched in, not yet out — show Punch Out */
                  <button
                    type="button"
                    disabled={punching}
                    onClick={() => handleDirectPunch('OUT')}
                    className={`flex-[1.2] px-3 py-2 rounded-xl border-0 bg-gradient-to-br from-red-500 to-red-600 text-white font-semibold text-xs flex items-center justify-center gap-1.5 shadow-xs transition-all ${
                      punching ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer hover:opacity-95 active:scale-[0.99]'
                    }`}
                  >
                    {punching ? <Loader2 size={13} className="animate-spin" /> : <Clock size={13} />}
                    <span>{punching ? (punchStep === 'gps' ? 'Locating GPS...' : 'Saving...') : 'Direct Punch Out'}</span>
                  </button>
                ) : canRePunchIn ? (
                  /* Punched out + multi-punch allowed — show Re-Punch In */
                  <button
                    type="button"
                    disabled={punching}
                    onClick={() => handleDirectPunch('IN')}
                    className={`flex-[1.2] px-3 py-2 rounded-xl border-0 bg-gradient-to-br from-violet-600 to-violet-700 text-white font-semibold text-xs flex items-center justify-center gap-1.5 shadow-xs transition-all ${
                      punching ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer hover:opacity-95 active:scale-[0.99]'
                    }`}
                  >
                    {punching ? <Loader2 size={13} className="animate-spin" /> : <Zap size={13} />}
                    <span>{punching ? (punchStep === 'gps' ? 'Locating GPS...' : 'Saving...') : 'Resume Duty'}</span>
                  </button>
                ) : (
                  /* Punched out + single-punch — Shift done */
                  <div className="flex-[1.2] px-3 py-2 rounded-xl bg-raised text-muted border border-solid border-line font-semibold text-xs flex items-center justify-center gap-1.5">
                    <Check size={13} className="text-emerald-600" />
                    <span>Shift Completed</span>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => onNavigate('attendance')}
                  className="crm-saas-btn-secondary px-3 py-2 text-xs cursor-pointer inline-flex items-center gap-1"
                  title="Open Full Punch Station"
                >
                  <span>Station</span>
                  <ArrowUpRight size={12} />
                </button>
              </div>

              {/* Quick Attendance Requests: Missing Punch & Apply Leave */}
              <div className="spc-home-card-actions flex gap-2">
                <button
                  type="button"
                  onClick={() => setIsMissingPunchModalOpen(true)}
                  className="flex-1 px-2.5 py-1.5 rounded-lg bg-orange-500/10 hover:bg-orange-500/18 border border-solid border-orange-500/28 text-[var(--spc-home-warning,#ea580c)] font-semibold text-[11px] cursor-pointer flex items-center justify-center gap-1.5 transition-colors"
                  title="Apply Missing Punch Regularization"
                >
                  <FileText size={12} />
                  <span>Missing Punch</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsLeaveModalOpen(true)}
                  className="flex-1 px-2.5 py-1.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/18 border border-solid border-emerald-500/28 text-[var(--spc-home-success,#059669)] font-semibold text-[11px] cursor-pointer flex items-center justify-center gap-1.5 transition-colors"
                  title="Apply Leave"
                >
                  <Calendar size={12} />
                  <span>Apply Leave</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Delegation Tasks Widget */}
        {isWidgetVisible('delegation_tasks_card') && (
          <div className="crm-saas-card crm-saas-card-interactive p-4 flex flex-col justify-between gap-3 border-sky-500/25">
            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-sky-500/15 to-sky-500/25 border border-solid border-sky-500/35 text-sky-500 flex items-center justify-center shrink-0">
                    <Users size={15} />
                  </div>
                  <h3 className="text-sm font-bold m-0 text-ink tracking-tight truncate">
                    Delegation Tasks
                  </h3>
                </div>
                <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full border border-solid border-sky-500/30 text-[var(--spc-home-blue,#0284c7)] bg-sky-500/12 whitespace-nowrap shrink-0 tracking-wide">
                  TASKS
                </span>
              </div>
              <p className="hidden md:block mt-2 mb-0 text-xs leading-relaxed text-muted">
                View employee-to-employee delegation tasks, pending approvals, and upcoming deadlines.
              </p>
            </div>
            <div className="spc-home-card-actions pt-2.5 border-0 border-t border-solid border-line flex gap-2">
              <button
                type="button"
                onClick={() => setIsDelegationModalOpen(true)}
                className="flex-[1.2] px-3 py-2 rounded-xl border-0 bg-gradient-to-br from-sky-600 to-sky-700 text-white font-semibold text-xs cursor-pointer flex items-center justify-center gap-1.5 shadow-xs hover:opacity-95 active:scale-[0.99] transition-all"
              >
                <Plus size={13} />
                <span>Assign Task</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('delegation')}
                className="crm-saas-btn-secondary px-3 py-2 text-xs cursor-pointer inline-flex items-center gap-1"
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
          <div className="crm-saas-card crm-saas-card-interactive p-4 flex flex-col justify-between gap-3 border-blue-500/25">
            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-blue-600/15 to-blue-600/25 border border-solid border-blue-600/35 text-blue-600 flex items-center justify-center shrink-0">
                    <Truck size={15} />
                  </div>
                  <h3 className="text-sm font-bold m-0 text-ink tracking-tight truncate">
                    Order Pipeline
                  </h3>
                </div>
                <button
                  type="button"
                  className="spc-home-header-pill text-[10px] font-bold px-2.5 py-0.5 rounded-full border border-solid border-blue-600/30 text-[var(--spc-home-blue,#2563eb)] bg-blue-600/12 hover:bg-blue-600/20 cursor-pointer whitespace-nowrap shrink-0 tracking-wide transition-colors"
                  onClick={() => onNavigate('channel_ops', 'order_pipeline', 'ALL')}
                  title="Click to view All Pipeline Stages"
                >
                  S01–S13 ↗
                </button>
              </div>
              <p className="hidden md:block mt-2 mb-0 text-xs leading-relaxed text-muted">
                Track order confirmation, PI, balance payments, production status, and POD delivery.
              </p>

              {/* Direct Jump Stage Numbering as per access */}
              <div className="mt-3">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-muted mb-1.5 flex items-center gap-1">
                  <Zap size={10} className="text-blue-600" />
                  <span>Quick Jump Stage</span>
                </div>
                <div className="spc-home-stage-row flex flex-wrap gap-1.5 items-center">
                  {permittedOrderStages.map(stg => (
                    <button
                      key={stg.id}
                      type="button"
                      className="spc-home-stage-chip px-2 py-1 rounded-lg bg-blue-600/10 hover:bg-blue-600/18 border border-solid border-blue-600/28 text-[var(--spc-home-blue,#1d4ed8)] text-[11px] font-semibold tabular-nums cursor-pointer transition-all duration-150 hover:-translate-y-px hover:shadow-xs"
                      onClick={() => onNavigate('channel_ops', 'order_pipeline', stg.id)}
                      title={stg.label}
                    >
                      {stg.id}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className="spc-home-card-actions pt-2.5 border-0 border-t border-solid border-line flex gap-2">
              <button
                type="button"
                onClick={() => setIsOrderModalOpen(true)}
                className="flex-[1.2] px-3 py-2 rounded-xl border-0 bg-gradient-to-br from-blue-600 to-blue-700 text-white font-semibold text-xs cursor-pointer flex items-center justify-center gap-1.5 shadow-xs hover:opacity-95 active:scale-[0.99] transition-all"
              >
                <Plus size={13} />
                <span>Punch Order</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('channel_ops', 'order_pipeline', 'ALL')}
                className="crm-saas-btn-secondary px-3 py-2 text-xs cursor-pointer inline-flex items-center gap-1"
              >
                <span>Pipeline</span>
                <ArrowUpRight size={12} />
              </button>
            </div>
          </div>
        )}

        {/* Lead Data & Sales Pipeline Widget */}
        {isWidgetVisible('lead_data_card') && (
          <div className="crm-saas-card crm-saas-card-interactive p-4 flex flex-col justify-between gap-3 border-indigo-500/25">
            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-500/15 to-indigo-500/25 border border-solid border-indigo-500/35 text-indigo-500 flex items-center justify-center shrink-0">
                    <Users size={15} />
                  </div>
                  <h3 className="text-sm font-bold m-0 text-ink tracking-tight truncate">
                    Lead Data & Pipeline
                  </h3>
                </div>
                <button
                  type="button"
                  className="spc-home-header-pill text-[10px] font-bold px-2.5 py-0.5 rounded-full border border-solid border-indigo-500/30 text-[var(--spc-home-violet,#4f46e5)] bg-indigo-500/12 hover:bg-indigo-500/20 cursor-pointer whitespace-nowrap shrink-0 tracking-wide transition-colors"
                  onClick={() => onNavigate('leads', null, 'all_leads')}
                  title="Click to view All Leads"
                >
                  ALL LEADS ↗
                </button>
              </div>
              <p className="hidden md:block mt-2 mb-0 text-xs leading-relaxed text-muted">
                Access live CRM leads, stage-wise sales conversions (01–08), customer interactions, and follow-ups.
              </p>

              {/* Direct Jump Stage Numbering as per access */}
              <div className="mt-3">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-muted mb-1.5 flex items-center gap-1">
                  <Zap size={10} className="text-indigo-500" />
                  <span>Quick Jump Stage</span>
                </div>
                <div className="spc-home-stage-row flex flex-wrap gap-1.5 items-center">
                  {permittedLeadStages.map(stg => (
                    <button
                      key={stg.id}
                      type="button"
                      className="spc-home-stage-chip px-2 py-1 rounded-lg bg-indigo-500/10 hover:bg-indigo-500/18 border border-solid border-indigo-500/28 text-[var(--spc-home-violet,#4f46e5)] text-[11px] font-semibold tabular-nums cursor-pointer transition-all duration-150 hover:-translate-y-px hover:shadow-xs"
                      onClick={() => onNavigate('leads', null, stg.fullStage)}
                      title={stg.fullStage}
                    >
                      {stg.id}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className="spc-home-card-actions pt-2.5 border-0 border-t border-solid border-line flex gap-2">
              <button
                type="button"
                onClick={() => onNavigate('leads', null, 'all_leads')}
                className="flex-[1.2] px-3 py-2 rounded-xl border-0 bg-gradient-to-br from-indigo-500 to-indigo-600 text-white font-semibold text-xs cursor-pointer flex items-center justify-center gap-1.5 shadow-xs hover:opacity-95 active:scale-[0.99] transition-all"
              >
                <span>View Lead Table</span>
                <ArrowUpRight size={13} />
              </button>
              {canAddLead && (
                <button
                  type="button"
                  onClick={() => setIsLeadModalOpen(true)}
                  className="crm-saas-btn-secondary px-3 py-2 text-xs cursor-pointer inline-flex items-center gap-1"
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
          <div className="crm-saas-card crm-saas-card-interactive p-4 flex flex-col justify-between gap-3 border-red-500/25">
            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-red-500/15 to-red-500/25 border border-solid border-red-500/35 text-red-500 flex items-center justify-center shrink-0">
                    <AlertTriangle size={15} />
                  </div>
                  <h3 className="text-sm font-bold m-0 text-ink tracking-tight truncate">
                    Complaint Desk
                  </h3>
                </div>
                <button
                  type="button"
                  className="spc-home-header-pill text-[10px] font-bold px-2.5 py-0.5 rounded-full border border-solid border-red-500/30 text-[var(--spc-home-danger,#dc2626)] bg-red-500/12 hover:bg-red-500/20 cursor-pointer whitespace-nowrap shrink-0 tracking-wide transition-colors"
                  onClick={() => onNavigate('channel_ops', 'complaints', 'ALL')}
                  title="Click to view All Complaints"
                >
                  C01–C06 ↗
                </button>
              </div>
              <p className="hidden md:block mt-2 mb-0 text-xs leading-relaxed text-muted">
                Ticket triage, root-cause RCA, service engineer deputation and OTP closure.
              </p>

              {/* Direct Jump Stage Numbering as per access */}
              <div className="mt-3">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-muted mb-1.5 flex items-center gap-1">
                  <Zap size={10} className="text-red-500" />
                  <span>Quick Jump Stage</span>
                </div>
                <div className="spc-home-stage-row flex flex-wrap gap-1.5 items-center">
                  {permittedComplaintStages.map(stg => (
                    <button
                      key={stg.id}
                      type="button"
                      className="spc-home-stage-chip px-2 py-1 rounded-lg bg-red-500/10 hover:bg-red-500/18 border border-solid border-red-500/28 text-[var(--spc-home-danger,#dc2626)] text-[11px] font-semibold tabular-nums cursor-pointer transition-all duration-150 hover:-translate-y-px hover:shadow-xs"
                      onClick={() => onNavigate('channel_ops', 'complaints', stg.id)}
                      title={stg.label}
                    >
                      {stg.id}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className="spc-home-card-actions pt-2.5 border-0 border-t border-solid border-line flex gap-2">
              <button
                type="button"
                onClick={() => setIsComplaintModalOpen(true)}
                className="flex-[1.2] px-3 py-2 rounded-xl border-0 bg-gradient-to-br from-red-500 to-red-600 text-white font-semibold text-xs cursor-pointer flex items-center justify-center gap-1.5 shadow-xs hover:opacity-95 active:scale-[0.99] transition-all"
              >
                <Plus size={13} />
                <span>Log Ticket</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('channel_ops', 'complaints', 'ALL')}
                className="crm-saas-btn-secondary px-3 py-2 text-xs cursor-pointer inline-flex items-center gap-1"
              >
                <span>Desk</span>
                <ArrowUpRight size={12} />
              </button>
            </div>
          </div>
        )}

        {/* Recruitment Widget */}
        {isWidgetVisible('recruitment_card') && (
          <div className="crm-saas-card crm-saas-card-interactive p-4 flex flex-col justify-between gap-3 border-pink-500/25">
            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-pink-500/15 to-pink-500/25 border border-solid border-pink-500/35 text-pink-500 flex items-center justify-center shrink-0">
                    <UserPlus size={15} />
                  </div>
                  <h3 className="text-sm font-bold m-0 text-ink tracking-tight truncate">
                    Recruitment Hub
                  </h3>
                </div>
                <button
                  type="button"
                  className="spc-home-header-pill text-[10px] font-bold px-2.5 py-0.5 rounded-full border border-solid border-pink-500/30 text-[var(--spc-home-pink,#db2777)] bg-pink-500/12 hover:bg-pink-500/20 cursor-pointer whitespace-nowrap shrink-0 tracking-wide transition-colors"
                  onClick={() => onNavigate('recruiter', null, 'dashboard')}
                  title="Click to view Recruiter Dashboard"
                >
                  S00–S12 ↗
                </button>
              </div>
              <p className="hidden md:block mt-2 mb-0 text-xs leading-relaxed text-muted">
                Candidate interview stages, shortlist evaluations, LOI letters and onboardings.
              </p>

              {/* Direct Jump Stage Numbering as per access */}
              <div className="mt-3">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-muted mb-1.5 flex items-center gap-1">
                  <Zap size={10} className="text-pink-500" />
                  <span>Quick Jump Stage</span>
                </div>
                <div className="spc-home-stage-row flex flex-wrap gap-1.5 items-center">
                  {permittedRecruiterStages.map(stg => (
                    <button
                      key={stg.id}
                      type="button"
                      className="spc-home-stage-chip px-2 py-1 rounded-lg bg-pink-500/10 hover:bg-pink-500/18 border border-solid border-pink-500/28 text-[var(--spc-home-pink,#db2777)] text-[11px] font-semibold tabular-nums cursor-pointer transition-all duration-150 hover:-translate-y-px hover:shadow-xs"
                      onClick={() => onNavigate('recruiter', null, stg.id)}
                      title={stg.label}
                    >
                      {stg.id}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className="spc-home-card-actions pt-2.5 border-0 border-t border-solid border-line flex gap-2">
              <button
                type="button"
                onClick={() => onNavigate('recruiter', null, 'dashboard')}
                className="flex-1 px-3 py-2 rounded-xl border-0 bg-gradient-to-br from-pink-500 to-pink-600 text-white font-semibold text-xs cursor-pointer flex items-center justify-center gap-1.5 shadow-xs hover:opacity-95 active:scale-[0.99] transition-all"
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
            { label: 'Public Users', onClick: () => onNavigate('config_master', 'public_users') },
            { label: 'App Releases', onClick: () => onNavigate('config_master', 'app_releases') },
            { label: 'Cron Monitor', onClick: () => onNavigate('config_master', 'cron_jobs') },
            { label: 'Security & Audit', onClick: () => onNavigate('config_master', 'security') }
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
              className="crm-saas-card crm-saas-card-interactive p-4 flex flex-col justify-between gap-3"
              style={{ borderColor: `${cardColor}40` }}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className="w-8 h-8 rounded-xl border border-solid flex items-center justify-center shrink-0"
                      style={{
                        background: `linear-gradient(135deg, ${cardColor}1c, ${cardColor}33)`,
                        borderColor: `${cardColor}45`,
                        color: cardColor
                      }}
                    >
                      <Sparkles size={15} />
                    </div>
                    <h3 className="text-sm font-bold m-0 text-ink tracking-tight truncate">
                      {card.title}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => openCustomize('custom')}
                    title="Edit custom card"
                    className="inline-flex items-center gap-1 text-[10px] font-bold px-2.5 py-0.5 rounded-full border border-solid cursor-pointer whitespace-nowrap shrink-0 tracking-wide transition-opacity hover:opacity-85"
                    style={{
                      background: `${cardColor}14`,
                      color: cardColor,
                      borderColor: `${cardColor}30`
                    }}
                  >
                    <Edit3 size={10} />
                    <span>CUSTOM</span>
                  </button>
                </div>
                {card.description && (
                  <p className="hidden md:block mt-2 mb-0 text-xs leading-relaxed text-muted">
                    {card.description}
                  </p>
                )}

                {cardShortcuts.length > 0 && (
                  <div className="spc-home-stage-row mt-3 flex flex-wrap gap-1.5">
                    {cardShortcuts.map(sc => (
                      <button
                        key={sc.id}
                        type="button"
                        className="spc-home-stage-chip inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-solid text-[11px] font-semibold cursor-pointer transition-all duration-150 hover:-translate-y-px hover:shadow-xs"
                        onClick={() => onNavigate(sc.tab, sc.subTab, sc.stage)}
                        title={sc.isModuleRoot ? sc.label : `${sc.moduleLabel} → ${sc.label}`}
                        style={{
                          backgroundColor: `${cardColor}12`,
                          borderColor: `${cardColor}30`,
                          color: cardColor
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
                <div className="spc-home-card-actions pt-2.5 border-0 border-t border-solid border-line flex flex-wrap gap-2">
                  {cardActions.map(act => (
                    <button
                      key={act.id}
                      type="button"
                      onClick={() => triggerActionById(act.id)}
                      className="flex-[1_1_110px] px-3 py-2 rounded-xl border border-solid font-semibold text-xs cursor-pointer inline-flex items-center justify-center gap-1.5 transition-all hover:-translate-y-px hover:shadow-xs"
                      style={{
                        backgroundColor: act.bg,
                        borderColor: act.border,
                        color: `color-mix(in srgb, ${act.tint} 45%, var(--spc-home-text))`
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
          <div className="col-span-full py-10 px-6 rounded-2xl border-2 border-dashed border-line bg-surface text-center flex flex-col items-center gap-2.5">
            <div className="w-11 h-11 rounded-2xl bg-accent/10 border border-solid border-accent/25 text-accent flex items-center justify-center">
              <Sparkles size={20} />
            </div>
            <span className="text-sm font-bold text-ink">
              Your Home cards grid is empty
            </span>
            <span className="text-xs text-muted max-w-md leading-relaxed">
              Add any permitted module card, sub-tab shortcut, or create your own custom card.
            </span>
            <button
              type="button"
              onClick={() => openCustomize('cards')}
              className="crm-saas-btn-primary mt-1 px-4 py-2 text-xs cursor-pointer inline-flex items-center gap-1.5"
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

      <PunchGpsDiagnosticModal
        isOpen={Boolean(gpsDiagnosticModal?.isOpen)}
        onClose={() => setGpsDiagnosticModal(null)}
        punchType={gpsDiagnosticModal?.punchType || 'IN'}
        issue={gpsDiagnosticModal?.issue || null}
        trackingPolicy={moduleAccess?.tracking_policy || 'PUNCH_ONLY'}
        onPunchWithCoords={async (coords) => {
          await handleDirectPunch(gpsDiagnosticModal?.punchType || 'IN', coords);
        }}
      />
    </div>
  );
}
