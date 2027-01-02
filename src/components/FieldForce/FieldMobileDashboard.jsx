'use client';

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Layers, FileText, Navigation, Phone, MessageSquare, Mail } from 'lucide-react';
import { createClient as createBrowserSupabase } from '@/utils/supabase/client';
import {
  performCheckIn,
  performCheckOutWithOutput,
  getFieldTasksForUser,
  getModuleEntitiesForCheckIn,
  getActiveFieldVisit,
  getUserCompletedVisitsToday,
  getTodayUserAttendanceStatus,
} from '@/app/actions/fieldTasks';
import { getPublishedForms } from '@/app/actions/fieldFormStudio';
import { punchIn, punchOut } from '@/app/actions/attendance';
import { canPerformOfflineAction, enqueueOfflineAction, showSyncToast } from '@/utils/offlineSync';
import {
  checkAttendancePlatformAccess,
  prepareAttendancePunch,
  getFastPreWarmGPS
} from '@/utils/geoAttendance';
import PunchGpsDiagnosticModal from '@/components/common/PunchGpsDiagnosticModal';
import { burnWatermarkOnPhoto } from '@/utils/cameraWatermark';
import { queueOfflineAction, getPendingQueue, syncOfflineQueue, isOnline } from '@/utils/offlineLocationVault';
import { getSubItemPermissions } from '@/utils/permissionUtils';

const FIELD_EXEC_VIEW_PERM_MAP = [
  ['HOME', 'field_exec_home'],
  ['ASSIGNED_TASKS', 'field_exec_tasks'],
  ['CHECK_IN', 'field_exec_checkin'],
  ['COMPLETED_VISITS', 'field_exec_completed'],
];
import LeadFormModal from '@/components/LeadFormModal';
import { createEndCustomer } from '@/app/actions/endCustomers';
import { createPartyMaster } from '@/app/actions/partyMaster';
import { subscribeModuleDeepLink } from '@/utils/notificationDeepLink';
import { getTenantProducts } from '@/app/actions/tenantProducts';
import { PRODUCT_GROUPS } from '@/config/productCatalog';
import {
  AttendancePolicyBanner,
  ConsoleActiveVisitView,
  ConsoleAssignedTasksView,
  ConsoleCheckInWorkspace,
  ConsoleCompletedVisitsView,
  ConsoleHeader,
  ConsoleHomeCockpitView,
  InstantCheckInModal,
  QuickEndCustomerRegistrationModal,
  QuickPartyRegistrationModal,
  getTaskInstructions,
  getTaskStageInfo,
} from './FieldExecutiveConsoleUI';
import styles from './FieldExecutiveConsole.module.css';

const CONNECTIVITY_MODES = [
  { id: 'PHYSICAL_VISIT', label: 'Physical Visit', icon: Navigation, desc: 'On-site GPS & Watermark verified. Qualifies for TA/DA petrol.', color: '#16a34a' },
  { id: 'TELEPHONIC_CALL', label: 'Telephonic', icon: Phone, desc: 'Voice discussion & stage update. Zero petrol claim.', color: '#2563eb' },
  { id: 'WHATSAPP_CHAT', label: 'WhatsApp', icon: MessageSquare, desc: 'WhatsApp follow-up & documents shared.', color: '#059669' },
  { id: 'EMAIL_QUOTE', label: 'Email / Quote', icon: Mail, desc: 'Formal proposal sent via email.', color: '#7c3aed' },
];

const PIPELINES = [
  { id: 'LEAD_DATA', label: 'Lead Data Pipeline (S01 - S08)', icon: Layers },
  { id: 'ORDER_DELIVERY', label: 'Order to Delivery (S01 - S13)', icon: Layers },
  { id: 'COMPLAINT_SERVICE', label: 'Complaint & Service (C01 - C06)', icon: Layers },
  { id: 'CUSTOM_FORM', label: 'Assigned Custom Form', icon: FileText },
];

const CRM_LEAD_STAGES = [
  { name: '01 - New Stage', substages: ['New Lead', 'Assigned', 'Contact Pending'] },
  { name: '02 - Contact Stage', substages: ['Contacted', 'Wrong Number', 'Call not connected', 'No Response', 'ReSchedule'] },
  { name: '03 - Qualification Stage', substages: ['Interested', 'Qualified', 'Unqualified', 'Need Identified', 'Budget Confirmed', 'Call not connected', 'No Response', 'ReSchedule'] },
  { name: '04 - Follow Up Stage', substages: ['Catalog Shared', 'Follow Up Required', 'Next Follow Up Set', 'Follow Up Done', 'Call not connected', 'No Response', 'ReSchedule'] },
  { name: '05 - Sales Process Stage', substages: ['Visit Require Sales Person', 'Before Visit Conference Call Pending', 'Before Visit Conference Call Done', 'Visit Confirmation Date', 'Task Assigned in TrackWick', 'Meeting Pending', 'Meeting Done', 'Negotiation Pending', 'Negotiation Done', 'Client Documentation Pending', 'Client Documentation Done', 'Call not connected', 'No Response', 'ReSchedule'] },
  { name: '06 - Conversion Stage', substages: ['Token Amount Pending', 'Token Amount Deposited', 'Client Details Pending', 'Client Details Received', 'Billing 1st Quotation Pending', 'Billing 1st Quotation Sent', 'Quotation Revision Required', 'Quotation Approved by Client', 'Billing 1st Advance Payment Pending', 'Billing 1st Advance Paid', 'Payment Verification Pending', 'Payment Verified', 'Order Confirmed', 'Stock Availability Check', 'Stock Not Available', 'Production Planning Required', 'Delivery Date Confirmed', 'Final Billing 1st Pending', 'Final Billing 1st Done', 'Ready for Dispatch', 'Call not connected', 'No Response', 'ReSchedule'] },
  { name: '07 - Final Stage', substages: ['Converted - Out for Delivery', 'Converted - Order Received', 'Converted - Final Feedback From Client', 'Won', 'Lost After Quotation', 'Lost Due to Price Issue', 'Lost Due to Payment Issue', 'Lost Due to Stock Issue', 'Hold - Client Side', 'Hold - Company Side', 'Duplicate Lead', 'Call not connected', 'No Response', 'ReSchedule'] },
  { name: '08 - Transfer to Party', substages: ['Pending Confirmation', 'Transferred to Party Master', 'Won - Transferred'] },
];

const ORDER_DELIVERY_STAGES = [
  'S01 - Order Confirmation',
  'S02 - PI Generation',
  'S03 - PI Shared',
  'S04 - Request Advance Payment',
  'S05 - Receive Advance Payment',
  'S06 - Check Stock & Production',
  'S07 - Product Partial & Full Status',
  'S08 - Quality Check (PDI)',
  'S09 - Request 70% Balance',
  'S10 - Receive 70% Balance',
  'S11 - Ready for Dispatch',
  'S12 - Dispatch Material',
  'S13 - Material Delivered (POD)',
];

function calculateHaversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

function formatDutyDuration(inTime, isPunchedIn, nowMs, outTime = null, totalMinutes = 0) {
  if (totalMinutes > 0) {
    const hrs = Math.floor(totalMinutes / 60);
    const mins = totalMinutes % 60;
    return hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
  }
  if (!inTime) return '00 s';
  const inMs = new Date(inTime).getTime();
  const endMs = isPunchedIn ? Number(nowMs || 0) : (outTime ? new Date(outTime).getTime() : inMs);
  const diffSecs = Math.max(0, Math.floor((endMs - inMs) / 1000));
  if (diffSecs < 60) {
    return `${diffSecs} s`;
  }
  if (diffSecs < 3600) {
    const mins = Math.floor(diffSecs / 60);
    const secs = diffSecs % 60;
    return `${mins}m ${String(secs).padStart(2, '0')}s`;
  }
  const hrs = Math.floor(diffSecs / 3600);
  const mins = Math.floor((diffSecs % 3600) / 60);
  const secs = diffSecs % 60;
  return `${hrs}h ${mins}m ${String(secs).padStart(2, '0')}s`;
}

function playTaskArrivalChime() {
  try {
    if (typeof window === 'undefined') return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(587.33, now);
    gain1.gain.setValueAtTime(0.25, now);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.22);

    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(880, now + 0.12);
    gain2.gain.setValueAtTime(0.3, now + 0.12);
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    osc2.connect(gain2);
    gain2.connect(ctx.destination);
    osc2.start(now + 0.12);
    osc2.stop(now + 0.45);
  } catch {}
}

export default function FieldMobileDashboard({
  currentUserId,
  company = 'TNT00001',
  tenantId = null,
  branchCode = null,
  branchAccess = null,
  userName = 'Field Person',
  userEmail = '',
  onNavigateToAttendance = null,
  moduleAccess = null,
  userRole = '',
}) {
  const allowedViews = useMemo(() => {
    if (!moduleAccess) return FIELD_EXEC_VIEW_PERM_MAP.map(([viewId]) => viewId);
    const allowed = FIELD_EXEC_VIEW_PERM_MAP
      .filter(([, permKey]) => getSubItemPermissions(moduleAccess, userRole, 'field_force', permKey).view)
      .map(([viewId]) => viewId);
    return allowed.length > 0 ? allowed : FIELD_EXEC_VIEW_PERM_MAP.map(([viewId]) => viewId);
  }, [moduleAccess, userRole]);
  const [activeTab, setActiveTab] = useState('SCHEDULED_TASKS'); // 'SCHEDULED_TASKS' | 'ACTIVE_VISIT'
  const [incomingTaskAlert, setIncomingTaskAlert] = useState(null);

  const [attendanceStatus, setAttendanceStatus] = useState({
    checked: false,
    loading: true,
    isPunchedIn: false,
    isPunchedOut: false,
    inTime: null,
    outTime: null,
  });
  const [accessPolicy, setAccessPolicy] = useState(null);

  const [tasks, setTasks] = useState([]);
  const [loadingTasks, setLoadingTasks] = useState(true);
  const [customForms, setCustomForms] = useState([]);

  const [selectedTask, setSelectedTask] = useState(null);
  const [connectivityMode, setConnectivityMode] = useState('PHYSICAL_VISIT');
  const [activePipeline, setActivePipeline] = useState('LEAD_DATA');
  const [selectedFormId, setSelectedFormId] = useState('');

  const [mainView, setMainView] = useState('HOME'); // 'HOME' | 'ASSIGNED_TASKS' | 'CHECK_IN' | 'COMPLETED_VISITS'

  useEffect(() => {
    if (allowedViews.length > 0 && !allowedViews.includes(mainView)) {
      setMainView(allowedViews[0]);
    }
  }, [allowedViews, mainView]);
  const [isCheckInModalOpen, setIsCheckInModalOpen] = useState(false);
  const [registrationType, setRegistrationType] = useState(null);
  const [isPartySubmitting, setIsPartySubmitting] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Dynamic Visit Type State (TrackWick / New Swan WorkApp Inspired)
  const [visitType, setVisitType] = useState('Lead Pipeline');
  const [availableProducts, setAvailableProducts] = useState(() => (
    PRODUCT_GROUPS.map((p) => ({
      id: p.id,
      name: p.name,
      price: (p.price != null && p.price !== '') ? Number(p.price) : 0,
      category: p.category || 'Implement'
    }))
  ));
  const [orderFollowupOutcome, setOrderFollowupOutcome] = useState('ORDER_PLACED');
  const [orderStatus, setOrderStatus] = useState('Order Confirmed & Placed');
  const [noOrderReason, setNoOrderReason] = useState('Stock Full in Godown');
  const [nextRequirementDate, setNextRequirementDate] = useState('');
  const [orderItems, setOrderItems] = useState([
    { productName: '', quantity: 1, price: 0, remarks: '' }
  ]);
  const [advancePayment, setAdvancePayment] = useState(0);
  const [paymentMode, setPaymentMode] = useState('UPI');
  const [serviceStatus, setServiceStatus] = useState('');
  const [serviceRemark, setServiceRemark] = useState('');
  const [complaintTargetType, setComplaintTargetType] = useState('PARTY_MASTER');
  const [complaintChassisSerial, setComplaintChassisSerial] = useState('');
  const [complaintProductName, setComplaintProductName] = useState('');
  const [complaintStage, setComplaintStage] = useState('C04 - On-Site Execution & Digital Job Card');
  const [hasFollowUp, setHasFollowUp] = useState(false);
  const [materialStatus, setMaterialStatus] = useState('Material Received OK');
  const [materialChallanNo, setMaterialChallanNo] = useState('');

  const [todayCompletedVisits, setTodayCompletedVisits] = useState([]);
  const [loadingCompleted, setLoadingCompleted] = useState(false);

  const [selectedModule, setSelectedModule] = useState('LEAD_DATA'); // 'LEAD_DATA' | 'PARTY_MASTER' | 'FIELD_TASK'
  const [moduleEntities, setModuleEntities] = useState([]);
  const [loadingEntities, setLoadingEntities] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const pendingMobileTaskRef = useRef(null);
  const [isManualEntry, setIsManualEntry] = useState(false);

  const [partyName, setPartyName] = useState('');
  const [partyPhone, setPartyPhone] = useState('');
  const [partyAddress, setPartyAddress] = useState('');
  const [leadId, setLeadId] = useState(null);
  const [partyLat, setPartyLat] = useState(null);
  const [partyLng, setPartyLng] = useState(null);

  // Live GPS state
  const [userLat, setUserLat] = useState(null);
  const [userLng, setUserLng] = useState(null);
  const [gpsAccuracy, setGpsAccuracy] = useState(null);
  const [gpsError, setGpsError] = useState(null);
  const gpsCapturedAtRef = useRef(0);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const tp = accessPolicy?.trackingPolicy || 'LIVE_TRACKING';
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
          setUserLat(fix.latitude);
          setUserLng(fix.longitude);
          if (fix.accuracy != null) setGpsAccuracy(fix.accuracy);
          gpsCapturedAtRef.current = Date.now();
          setGpsError(null);
        }
      } catch {}
    })();
    return () => { active = false; };
  }, [accessPolicy?.trackingPolicy]);
  const [gpsLoading, setGpsLoading] = useState(false);

  // Active visit state
  const [activeCheckInTime, setActiveCheckInTime] = useState(null);
  const [elapsedMinutes, setElapsedMinutes] = useState(0);

  // Output form inputs
  const [leadStage, setLeadStage] = useState('2;01>Contact Stage>Contacted');
  const [initialLeadStage, setInitialLeadStage] = useState('2;01>Contact Stage>Contacted');
  const [orderDeliveryStage, setOrderDeliveryStage] = useState('S01 - Order Confirmation');
  const [workOutcome, setWorkOutcome] = useState('WORK_DONE');
  const [discussionNotes, setDiscussionNotes] = useState('');
  const [nextFollowup, setNextFollowup] = useState('');

  // Media & voice
  const [photos, setPhotos] = useState([]);
  const [isWatermarking, setIsWatermarking] = useState(false);
  const [signatureData, setSignatureData] = useState(null);
  const [isListening, setIsListening] = useState(false);

  // Network & offline queue
  const [networkOnline, setNetworkOnline] = useState(() => (typeof window !== 'undefined' ? isOnline() : true));
  const [pendingQueueCount, setPendingQueueCount] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);

  const signatureCanvasRef = useRef(null);
  const isDrawingRef = useRef(false);

  const refreshPendingQueue = useCallback(async () => {
    try {
      const q = await getPendingQueue();
      setPendingQueueCount(q.length);
    } catch (_) {}
  }, []);

  // 1. Initialize Network & Offline queue listeners
  useEffect(() => {
    const handleOnline = () => setNetworkOnline(true);
    const handleOffline = () => setNetworkOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const timer = setTimeout(() => {
      void refreshPendingQueue();
    }, 0);

    return () => {
      clearTimeout(timer);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [refreshPendingQueue]);

  // 1.0 Load products for the active tenant/branch
  useEffect(() => {
    let active = true;
    getTenantProducts(company, branchCode || 'ALL')
      .then((res) => {
        if (!active) return;
        const list = Array.isArray(res) ? res : (Array.isArray(res?.products) ? res.products : []);
        if (list.length > 0) {
          const mapped = list.filter(p => p.is_active !== false).map((p) => ({
            id: p.id || p.name,
            name: p.name || p.product_name,
            price: Number(p.price || p.standard_rate || 0),
            category: p.category || 'Implement',
          }));
          if (mapped.length > 0) {
            setAvailableProducts(mapped);
          }
        }
      })
      .catch((err) => {
        console.warn('Could not load tenant products, keeping default catalog:', err);
      });
    return () => { active = false; };
  }, [company, branchCode]);

  // 1.1 Recover Active Visit Session cleanly across page navigation & refresh
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      try {
        const stored = localStorage.getItem('field_active_visit');
        if (stored) {
          const session = JSON.parse(stored);
          if (session?.activeCheckInTime && active) {
            setActiveCheckInTime(session.activeCheckInTime);
            setPartyName(session.partyName || '');
            setPartyPhone(session.partyPhone || '');
            setPartyAddress(session.partyAddress || '');
            setLeadId(session.leadId || null);
            setPartyLat(session.partyLat || null);
            setPartyLng(session.partyLng || null);
            setUserLat(session.userLat || null);
            setUserLng(session.userLng || null);
            setConnectivityMode(session.connectivityMode || 'PHYSICAL_VISIT');
            setActivePipeline(session.activePipeline === 'PARTY_MASTER' ? 'ORDER_DELIVERY' : (session.activePipeline || 'LEAD_DATA'));
            setSelectedTask(session.taskId ? {
              id: session.taskId,
              task_code: session.taskCode || null,
              taskDescription: session.taskDescription || '',
              taskStage: session.taskStage || '',
              taskStageLabel: session.taskStageLabel || ''
            } : null);
            if (session.leadStage) {
              setLeadStage(session.leadStage);
              setInitialLeadStage(session.initialLeadStage || session.leadStage);
            }
            if (session.orderDeliveryStage) setOrderDeliveryStage(session.orderDeliveryStage);
            if (session.workOutcome) setWorkOutcome(session.workOutcome);
            const diffMs = Date.now() - new Date(session.activeCheckInTime).getTime();
            setElapsedMinutes(Math.max(1, Math.floor(diffMs / 60000)));
            setActiveTab('ACTIVE_VISIT');
            return;
          }
        }
      } catch (e) {
        console.warn('Error reading stored field visit:', e);
      }

      if (currentUserId) {
        getActiveFieldVisit(currentUserId, company)
          .then((task) => {
            if (!active || !task || task.status !== 'IN_PROGRESS') return;
            const startTime = task.actual_start_time || task.scheduled_start_time || new Date().toISOString();
            const isComplaintTask = Boolean(task.task_type && task.task_type.includes('Complaint'));
            const resolvedPipeline = task.lead_id ? 'LEAD_DATA' : (isComplaintTask ? 'COMPLAINT_SERVICE' : 'ORDER_DELIVERY');
            setActiveCheckInTime(startTime);
            setPartyName(task.party_name || '');
            setPartyPhone(task.party_phone || '');
            setPartyAddress(task.party_address || '');
            setLeadId(task.lead_id || null);
            setPartyLat(task.party_lat || null);
            setPartyLng(task.party_lng || null);
            setSelectedTask(task);
            setActivePipeline(resolvedPipeline);
            setElapsedMinutes(Math.max(1, Math.floor((Date.now() - new Date(startTime).getTime()) / 60000)));
            setActiveTab('ACTIVE_VISIT');

            const activeStageInfo = getTaskStageInfo(task);
            try {
              localStorage.setItem('field_active_visit', JSON.stringify({
                taskId: task.id,
                taskCode: task.task_code || null,
                taskDescription: getTaskInstructions(task),
                taskStage: activeStageInfo?.rawValue || '',
                taskStageLabel: activeStageInfo?.label || '',
                activeCheckInTime: startTime,
                partyName: task.party_name,
                partyPhone: task.party_phone,
                partyAddress: task.party_address,
                leadId: task.lead_id,
                partyLat: task.party_lat,
                partyLng: task.party_lng,
                connectivityMode: 'PHYSICAL_VISIT',
                activePipeline: resolvedPipeline,
                workOutcome: 'WORK_DONE',
                company,
              }));
              window.dispatchEvent(new Event('field_visit_state_changed'));
            } catch (_) {}
          })
          .catch(() => {});
      }
    }, 0);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [currentUserId, company]);

  // 2. Fetch Attendance, Completed Visits, Assigned Tasks & Custom Forms
  const [isPunchingAttendance, setIsPunchingAttendance] = useState(false);
  const [punchFeedback, setPunchFeedback] = useState(null);
  const [gpsDiagnosticModal, setGpsDiagnosticModal] = useState(null);

  const getTodayISTStr = useCallback(() => {
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    } catch {
      return new Date().toISOString().slice(0, 10);
    }
  }, []);

  const readLocalCachedAttendance = useCallback(() => {
    if (typeof window === 'undefined') return null;
    try {
      const todayIST = getTodayISTStr();
      const normEmail = String(userEmail || '').trim().toLowerCase();
      const effTenant = tenantId || '00000000-0000-0000-0000-000000000001';
      const userKey = currentUserId || normEmail || 'anon';
      const consoleKey = `spc_field_console_att_${effTenant}_${userKey}_${todayIST}`;

      const candidates = [];
      const pushParsed = (rawStr) => {
        if (!rawStr) return;
        try {
          const parsed = JSON.parse(rawStr);
          if (parsed && (!parsed.attendance_date || parsed.attendance_date === todayIST) && (parsed.in_time || parsed.out_time)) {
            candidates.push(parsed);
          }
        } catch {}
      };

      if (normEmail) {
        pushParsed(window.localStorage.getItem(`att_today_record_${effTenant}_${normEmail}_${todayIST}`));
        pushParsed(window.localStorage.getItem(`att_today_record_${normEmail}_${todayIST}`));
      }
      pushParsed(window.localStorage.getItem(consoleKey));
      if (candidates.length === 0) {
        for (let i = 0; i < window.localStorage.length; i++) {
          const k = window.localStorage.key(i);
          if (k && k.startsWith('att_today_record_') && k.endsWith(`_${todayIST}`)) {
            try {
              const parsed = JSON.parse(window.localStorage.getItem(k) || 'null');
              if (parsed && ((currentUserId && String(parsed.user_id) === String(currentUserId)) || (normEmail && String(parsed.email || '').toLowerCase() === normEmail))) {
                candidates.push(parsed);
                break;
              }
            } catch {}
          }
        }
      }
      if (candidates.length === 0) return null;
      candidates.sort((a, b) => {
        const scoreA = (a._offlinePending ? 4 : 0) + (a.out_time ? 2 : 0) + (a.in_time ? 1 : 0);
        const scoreB = (b._offlinePending ? 4 : 0) + (b.out_time ? 2 : 0) + (b.in_time ? 1 : 0);
        if (scoreB !== scoreA) return scoreB - scoreA;
        return Date.parse(b.out_time || b.in_time || 0) - Date.parse(a.out_time || a.in_time || 0);
      });
      return candidates[0];
    } catch {}
    return null;
  }, [userEmail, tenantId, currentUserId, getTodayISTStr]);

  const persistLocalAttendanceSnapshot = useCallback((attRes) => {
    if (typeof window === 'undefined' || !attRes) return;
    try {
      const todayIST = attRes.todayIST || getTodayISTStr();
      const normEmail = String(userEmail || '').trim().toLowerCase();
      const effTenant = tenantId || '00000000-0000-0000-0000-000000000001';
      const userKey = currentUserId || normEmail || 'anon';
      const consoleKey = `spc_field_console_att_${effTenant}_${userKey}_${todayIST}`;
      const existing = readLocalCachedAttendance();

      const hasPendingIn = existing?._offlinePending === 'IN' && !attRes?.inTime;
      const hasPendingOut = existing?._offlinePending === 'OUT' && !attRes?.outTime;
      if (hasPendingIn || hasPendingOut) return;

      if (!attRes.isPunchedIn && !attRes.isPunchedOut && !attRes.inTime) {
        window.localStorage.removeItem(consoleKey);
        if (normEmail) {
          window.localStorage.removeItem(`att_today_record_${effTenant}_${normEmail}_${todayIST}`);
        }
        return;
      }

      const recordPayload = {
        ...(existing || {}),
        user_id: currentUserId || existing?.user_id || null,
        tenant_id: effTenant,
        email: normEmail || existing?.email || '',
        attendance_date: todayIST,
        in_time: attRes.inTime || existing?.in_time || null,
        out_time: attRes.isPunchedOut ? (attRes.outTime || existing?.out_time || null) : null,
        status: attRes.status || existing?.status || 'PRESENT',
        total_working_minutes: attRes.totalWorkingMinutes ?? existing?.total_working_minutes ?? 0,
        _offlinePending: undefined
      };
      delete recordPayload._offlinePending;
      const serialized = JSON.stringify(recordPayload);
      window.localStorage.setItem(consoleKey, serialized);
      if (normEmail) {
        window.localStorage.setItem(`att_today_record_${effTenant}_${normEmail}_${todayIST}`, serialized);
      }
    } catch {}
  }, [userEmail, tenantId, currentUserId, getTodayISTStr, readLocalCachedAttendance]);

  const applyAttendancePayload = useCallback((res, { persist = true } = {}) => {
    const localPending = readLocalCachedAttendance();
    if (!res?.isPunchedIn && !res?.isPunchedOut && localPending?._offlinePending) {
      setAttendanceStatus({
        checked: true,
        loading: false,
        isPunchedIn: Boolean(localPending.in_time && !localPending.out_time),
        isPunchedOut: Boolean(localPending.out_time),
        inTime: localPending.in_time || null,
        outTime: localPending.out_time || null,
        totalWorkingMinutes: localPending.total_working_minutes || 0,
      });
      return;
    }
    if (localPending?._offlinePending === 'OUT' && !res?.isPunchedOut) {
      setAttendanceStatus({
        checked: true,
        loading: false,
        isPunchedIn: false,
        isPunchedOut: true,
        inTime: localPending.in_time || res?.inTime || null,
        outTime: localPending.out_time || null,
        totalWorkingMinutes: localPending.total_working_minutes || 0,
      });
      return;
    }
    if (persist) {
      persistLocalAttendanceSnapshot(res);
    }
    setAttendanceStatus({
      checked: true,
      loading: false,
      isPunchedIn: Boolean(res?.isPunchedIn),
      isPunchedOut: Boolean(res?.isPunchedOut),
      inTime: res?.inTime || null,
      outTime: res?.outTime || null,
      totalWorkingMinutes: res?.totalWorkingMinutes || 0,
    });
  }, [readLocalCachedAttendance, persistLocalAttendanceSnapshot]);

  const loadAttendanceStatus = useCallback(async () => {
    if (!currentUserId && !userEmail) {
      setAttendanceStatus(prev => ({ ...prev, checked: true, loading: false }));
      return;
    }
    // 0ms instant hydration from local snapshot before hitting network
    const cached = readLocalCachedAttendance();
    if (cached && (cached.in_time || cached.out_time)) {
      setAttendanceStatus({
        checked: true,
        loading: false,
        isPunchedIn: Boolean(cached.in_time && !cached.out_time),
        isPunchedOut: Boolean(cached.out_time),
        inTime: cached.in_time || null,
        outTime: cached.out_time || null,
        totalWorkingMinutes: cached.total_working_minutes || 0,
      });
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      if (!cached) {
        setAttendanceStatus(prev => ({ ...prev, checked: true, loading: false }));
      }
      return;
    }
    try {
      let res = null;
      try {
        const apiRes = await fetch('/api/field-force/mobile-bootstrap', {
          method: 'POST',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userId: currentUserId,
            userEmail,
            company,
            attendanceOnly: true
          })
        });
        const json = await apiRes.json().catch(() => null);
        if (apiRes.ok && json?.success) {
          if (json.accessPolicy) {
            setAccessPolicy(json.accessPolicy);
          }
          if (json.attendance) {
            res = json.attendance;
          }
        }
      } catch {
        // Fallback smoothly to server action below
      }
      if (!res) {
        res = await getTodayUserAttendanceStatus(currentUserId, userEmail);
      }
      applyAttendancePayload(res, { persist: true });
    } catch (e) {
      console.warn('Failed to verify attendance status:', e);
      if (!cached) {
        setAttendanceStatus(prev => ({ ...prev, checked: true, loading: false }));
      }
    }
  }, [currentUserId, userEmail, company, readLocalCachedAttendance, applyAttendancePayload]);

  // Keep attendance status synced across tabs / Home Quick Punch / Smart Attendance
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onAttSync = () => { void loadAttendanceStatus(); };
    window.addEventListener('crm_attendance_changed', onAttSync);
    window.addEventListener('attendance_updated', onAttSync);
    window.addEventListener('storage', onAttSync);
    window.addEventListener('focus', onAttSync);
    return () => {
      window.removeEventListener('crm_attendance_changed', onAttSync);
      window.removeEventListener('attendance_updated', onAttSync);
      window.removeEventListener('storage', onAttSync);
      window.removeEventListener('focus', onAttSync);
    };
  }, [loadAttendanceStatus]);

  // Realtime Live Duty Duration Counter (Matching Screen 1)
  useEffect(() => {
    if (!attendanceStatus?.isPunchedIn || !attendanceStatus?.inTime) return;
    const interval = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(interval);
  }, [attendanceStatus?.isPunchedIn, attendanceStatus?.inTime]);

  const liveDutyDuration = formatDutyDuration(
    attendanceStatus?.inTime,
    attendanceStatus?.isPunchedIn,
    nowMs,
    attendanceStatus?.outTime,
    attendanceStatus?.totalWorkingMinutes
  );

  const loadCompletedVisits = useCallback(async () => {
    if (!currentUserId) return;
    setLoadingCompleted(true);
    try {
      const data = await getUserCompletedVisitsToday(currentUserId, company);
      setTodayCompletedVisits(data || []);
    } catch (err) {
      console.error('Failed to load completed visits:', err);
    } finally {
      setLoadingCompleted(false);
    }
  }, [currentUserId, company]);

  const visitedMap = useMemo(() => {
    const map = new Map();
    todayCompletedVisits.forEach((v) => {
      if (v.lead_id) map.set(v.lead_id, v);
      if (v.party_name) map.set(v.party_name.toLowerCase().trim(), v);
    });
    return map;
  }, [todayCompletedVisits]);

  const loadTodayTasks = useCallback(async () => {
    setLoadingTasks(true);
    try {
      const data = await getFieldTasksForUser(currentUserId);
      setTasks(data || []);
      if (data && data.length > 0) {
        setMainView(prev => (prev === 'CHECK_IN' ? 'ASSIGNED_TASKS' : prev));
      } else {
        setMainView(prev => (prev === 'ASSIGNED_TASKS' ? 'CHECK_IN' : prev));
      }
    } catch (err) {
      console.error('Failed to load field tasks:', err);
    } finally {
      setLoadingTasks(false);
    }
  }, [currentUserId]);

  const loadPublishedForms = useCallback(async () => {
    try {
      const forms = await getPublishedForms(company);
      setCustomForms(forms || []);
      if (forms && forms.length > 0) {
        setSelectedFormId(prev => prev || forms[0].id);
      }
    } catch (err) {
      console.error('Failed to load forms:', err);
    }
  }, [company]);

  const consoleSnapKey = useMemo(() => {
    const effTenant = tenantId || '00000000-0000-0000-0000-000000000001';
    const userKey = currentUserId || String(userEmail || '').trim().toLowerCase() || 'anon';
    return `spc_field_console_snap_v1_${effTenant}_${userKey}_${getTodayISTStr()}`;
  }, [tenantId, currentUserId, userEmail, getTodayISTStr]);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      // 1. Instant 0ms local snapshot hydration (attendance + tasks + completed visits + forms)
      const cachedAtt = readLocalCachedAttendance();
      if (active && cachedAtt && (cachedAtt.in_time || cachedAtt.out_time)) {
        setAttendanceStatus({
          checked: true,
          loading: false,
          isPunchedIn: Boolean(cachedAtt.in_time && !cachedAtt.out_time),
          isPunchedOut: Boolean(cachedAtt.out_time),
          inTime: cachedAtt.in_time || null,
          outTime: cachedAtt.out_time || null,
          totalWorkingMinutes: cachedAtt.total_working_minutes || 0,
        });
      }
      let hadSnap = false;
      try {
        const rawSnap = typeof window !== 'undefined' ? window.localStorage.getItem(consoleSnapKey) : null;
        if (active && rawSnap) {
          const snap = JSON.parse(rawSnap);
          if (Array.isArray(snap?.tasks)) {
            setTasks(snap.tasks);
            setLoadingTasks(false);
            hadSnap = true;
          }
          if (Array.isArray(snap?.completedVisits)) {
            setTodayCompletedVisits(snap.completedVisits);
          }
          if (Array.isArray(snap?.forms)) {
            setCustomForms(snap.forms);
            if (snap.forms.length > 0) {
              setSelectedFormId(prev => prev || snap.forms[0].id);
            }
          }
          if (snap?.accessPolicy && typeof snap.accessPolicy === 'object') {
            setAccessPolicy(snap.accessPolicy);
          }
        }
      } catch {}

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (active && !cachedAtt) {
          setAttendanceStatus(prev => ({ ...prev, checked: true, loading: false }));
        }
        if (active && !hadSnap) setLoadingTasks(false);
        return;
      }

      // 2. Single parallel API bootstrap bypassing Next.js Server Action FIFO queue
      try {
        const apiRes = await fetch('/api/field-force/mobile-bootstrap', {
          method: 'POST',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userId: currentUserId,
            userEmail,
            company,
          }),
        });
        const json = await apiRes.json().catch(() => null);
        if (!active) return;
        if (apiRes.ok && json?.success) {
          if (json.accessPolicy) {
            setAccessPolicy(json.accessPolicy);
          }
          if (json.attendance) {
            applyAttendancePayload(json.attendance, { persist: true });
          } else {
            await loadAttendanceStatus();
          }
          const nextTasks = Array.isArray(json.tasks) ? json.tasks : [];
          const nextVisits = Array.isArray(json.completedVisits) ? json.completedVisits : [];
          const nextForms = Array.isArray(json.forms) ? json.forms : [];
          setTasks(nextTasks);
          setLoadingTasks(false);
          setTodayCompletedVisits(nextVisits);
          setCustomForms(nextForms);
          if (nextForms.length > 0) {
            setSelectedFormId(prev => prev || nextForms[0].id);
          }
          try {
            window.localStorage.setItem(
              consoleSnapKey,
              JSON.stringify({
                tasks: nextTasks,
                completedVisits: nextVisits,
                forms: nextForms,
                accessPolicy: json.accessPolicy || null,
                syncedAt: json.syncedAt || new Date().toISOString(),
              })
            );
          } catch {}
          return;
        }
      } catch {
        // Fallback smoothly to parallel actions below
      }

      if (!active) return;
      void loadTodayTasks();
      void loadPublishedForms();
      void loadCompletedVisits();
      void loadAttendanceStatus();
    }, 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [
    currentUserId,
    userEmail,
    company,
    consoleSnapKey,
    readLocalCachedAttendance,
    applyAttendancePayload,
    loadTodayTasks,
    loadPublishedForms,
    loadCompletedVisits,
    loadAttendanceStatus,
  ]);

  useEffect(() => {
    if (!currentUserId || typeof window === 'undefined') return;
    let channel = null;
    let supabase = null;
    try {
      supabase = createBrowserSupabase();
      channel = supabase.channel(`crm-field-tasks:${currentUserId}`)
        .on('broadcast', { event: 'NEW_FIELD_TASK' }, (msg) => {
          playTaskArrivalChime();
          setIncomingTaskAlert(msg.payload);
          void loadTodayTasks();
        })
        .on('postgres_changes', {
          event: 'INSERT',
          schema: 'public',
          table: 'field_tasks',
          filter: `assigned_to_user_id=eq.${currentUserId}`
        }, (payload) => {
          playTaskArrivalChime();
          setIncomingTaskAlert({
            taskCode: payload?.new?.task_code,
            partyName: payload?.new?.party_name,
            priority: payload?.new?.priority,
            taskType: payload?.new?.task_type
          });
          void loadTodayTasks();
        })
        .subscribe();
    } catch (err) {
      console.warn('Realtime task listener fallback:', err);
    }

    return () => {
      if (channel && supabase) {
        supabase.removeChannel(channel).catch(() => {});
      }
    };
  }, [currentUserId, loadTodayTasks]);

  useEffect(() => {
    if (!incomingTaskAlert) return;
    const t = setTimeout(() => setIncomingTaskAlert(null), 8000);
    return () => clearTimeout(t);
  }, [incomingTaskAlert]);

  // Tenant-isolated entity search across Leads, Party Master & Assigned Itinerary
  const loadModuleEntities = useCallback(async (modType = selectedModule, searchStr = searchQuery) => {
    if (modType === 'FIELD_TASK') {
      const q = String(searchStr || '').trim().toLowerCase();
      setModuleEntities(
        q
          ? (tasks || []).filter(t => [t.party_name, t.party_phone, t.party_address, t.task_code].some(v => String(v || '').toLowerCase().includes(q)))
          : (tasks || [])
      );
      return;
    }
    setLoadingEntities(true);
    try {
      const allowedCompanies = branchAccess && !branchAccess.isAllBranches && Array.isArray(branchAccess.allowedCompanies)
        ? branchAccess.allowedCompanies
        : null;
      const data = await getModuleEntitiesForCheckIn({
        company,
        tenantId,
        allowedCompanies,
        moduleType: modType,
        search: searchStr,
        limit: 50,
      });
      setModuleEntities(data || []);
    } catch (err) {
      console.error('Error fetching module entities:', err);
    } finally {
      setLoadingEntities(false);
    }
  }, [selectedModule, searchQuery, company, tenantId, branchAccess, tasks]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadModuleEntities(selectedModule, searchQuery);
    }, 250);
    return () => clearTimeout(timer);
  }, [selectedModule, searchQuery, loadModuleEntities]);

  const geofenceInfo = useMemo(() => {
    if (userLat == null || userLng == null || partyLat == null || partyLng == null) {
      return { distance: null, status: 'UNKNOWN' };
    }
    const dist = calculateHaversineMeters(Number(userLat), Number(userLng), Number(partyLat), Number(partyLng));
    return { distance: dist, status: dist <= 200 ? 'VERIFIED' : 'MISMATCH' };
  }, [userLat, userLng, partyLat, partyLng]);

  const geofenceDistance = geofenceInfo.distance;
  const geofenceStatus = geofenceInfo.status;

  // 3. Live GPS Fetcher
  const fetchLiveGPS = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsError('Geolocation is not supported on this device or browser.');
      setGpsLoading(false);
      return;
    }
    setGpsError(null);
    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserLat(pos.coords.latitude);
        setUserLng(pos.coords.longitude);
        setGpsAccuracy(pos.coords.accuracy);
        gpsCapturedAtRef.current = Date.now();
        setGpsError(null);
        setGpsLoading(false);
      },
      (err) => {
        setGpsError(err?.message ? `Location unavailable: ${err.message}` : 'Location access blocked. Enable GPS permissions and retry.');
        setGpsLoading(false);
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 5000 }
    );
  }, []);

  // Auto GPS poll whenever user enters Check-In or Active Visit
  useEffect(() => {
    if (mainView !== 'CHECK_IN' && activeTab !== 'ACTIVE_VISIT') return undefined;
    const timer = setTimeout(() => {
      fetchLiveGPS();
    }, 0);
    return () => clearTimeout(timer);
  }, [mainView, activeTab, fetchLiveGPS]);

  // 4. Elapsed Timer during active check-in
  useEffect(() => {
    let interval = null;
    if (activeCheckInTime && activeTab === 'ACTIVE_VISIT') {
      interval = setInterval(() => {
        setElapsedMinutes(Math.max(1, Math.floor((Date.now() - new Date(activeCheckInTime).getTime()) / 60000)));
      }, 10000);
    }
    return () => clearInterval(interval);
  }, [activeCheckInTime, activeTab]);

  // Sync live GPS coordinates emitted by GlobalMobileTelemetryTracker
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handleGlobalGpsFix = (e) => {
      const detail = e?.detail;
      if (!detail || detail.lat == null || detail.lng == null) return;
      setUserLat(detail.lat);
      setUserLng(detail.lng);
      if (detail.accuracy != null) setGpsAccuracy(detail.accuracy);
      setGpsError(null);
      setGpsLoading(false);
    };
    window.addEventListener('spc_mobile_gps_fix', handleGlobalGpsFix);
    return () => window.removeEventListener('spc_mobile_gps_fix', handleGlobalGpsFix);
  }, []);

  const applyTaskPipelineDefaults = useCallback((task) => {
    if (!task) return;
    const typeText = String(task.task_type || '');
    const stageInfo = getTaskStageInfo(task);
    if (typeText.includes('Order')) {
      setActivePipeline('ORDER_DELIVERY');
      if (stageInfo?.rawValue && ORDER_DELIVERY_STAGES.includes(stageInfo.rawValue)) {
        setOrderDeliveryStage(stageInfo.rawValue);
      }
    } else if (typeText.includes('Complaint')) {
      setActivePipeline('COMPLAINT_SERVICE');
      setWorkOutcome('WORK_DONE');
    } else {
      setActivePipeline('LEAD_DATA');
      if (task.form_details?.lead_status) {
        setLeadStage(task.form_details.lead_status);
        setInitialLeadStage(task.form_details.lead_status);
      } else if (stageInfo?.rawValue && /^\d+;\d+>/.test(stageInfo.rawValue)) {
        setLeadStage(stageInfo.rawValue);
        setInitialLeadStage(stageInfo.rawValue);
      }
    }
  }, []);

  const handleSelectEntity = useCallback((entity) => {
    const resolvedTask = entity.task_id ? entity : (entity.task_code || entity.assigned_to_user_id ? entity : null);
    setSelectedTask(resolvedTask);
    setPartyName(entity.party_name);
    setPartyPhone(entity.party_phone || '');
    setPartyAddress(entity.party_address || '');
    setLeadId(entity.lead_id || null);
    setPartyLat(entity.party_lat ? Number(entity.party_lat) : null);
    setPartyLng(entity.party_lng ? Number(entity.party_lng) : null);
    setIsManualEntry(false);
    fetchLiveGPS();

    if (entity.current_stage && selectedModule !== 'FIELD_TASK') {
      setLeadStage(entity.current_stage);
      setInitialLeadStage(entity.current_stage);
    }
    if (selectedModule === 'PARTY_MASTER') {
      setActivePipeline('ORDER_DELIVERY');
    } else if (selectedModule === 'FIELD_TASK') {
      applyTaskPipelineDefaults(entity);
    } else {
      setActivePipeline('LEAD_DATA');
    }
  }, [selectedModule, fetchLiveGPS, applyTaskPipelineDefaults]);

  const handleSelectTask = useCallback((task) => {
    setSelectedTask(task);
    setPartyName(task.party_name);
    setPartyPhone(task.party_phone || '');
    setPartyAddress(task.party_address || '');
    setLeadId(task.lead_id || null);
    setPartyLat(task.party_lat ? Number(task.party_lat) : null);
    setPartyLng(task.party_lng ? Number(task.party_lng) : null);
    setIsManualEntry(false);
    fetchLiveGPS();
    applyTaskPipelineDefaults(task);
    setMainView('CHECK_IN');
  }, [fetchLiveGPS, applyTaskPipelineDefaults]);

  useEffect(() => {
    return subscribeModuleDeepLink('field_force', (payload) => {
      if (!payload) return;
      setActiveTab('SCHEDULED_TASKS');
      if (payload.q !== undefined) {
        setSearchQuery(String(payload.q || ''));
      }
      if (payload.taskId || payload.complaintId || payload.q) {
        pendingMobileTaskRef.current = {
          taskId: payload.taskId ? String(payload.taskId) : '',
          complaintId: payload.complaintId ? String(payload.complaintId) : '',
          q: String(payload.q || '').trim().toLowerCase()
        };
      }
    });
  }, []);

  useEffect(() => {
    const dl = pendingMobileTaskRef.current;
    if (!dl || !Array.isArray(tasks) || tasks.length === 0) return;
    const matched = tasks.find((t) => {
      if (dl.taskId && String(t.id) === dl.taskId) return true;
      if (dl.complaintId && String(t.complaint_id || '') === dl.complaintId) return true;
      if (dl.q && String(t.task_code || '').trim().toLowerCase() === dl.q) return true;
      return false;
    });
    if (matched) {
      pendingMobileTaskRef.current = null;
      handleSelectTask(matched);
    }
  }, [tasks, handleSelectTask]);

  const handleDirectAttendancePunch = useCallback(async (type = 'IN', overrideCoords = null) => {
    if (isPunchingAttendance) return;
    if (!userEmail && !currentUserId) {
      setPunchFeedback({ type: 'error', message: 'User session missing. Please refresh the page.' });
      return;
    }

    setIsPunchingAttendance(true);
    setPunchFeedback(null);

    // 1. Resolve user's exact Smart Attendance platform matrix & 3-tier GPS policy
    let effectivePolicyObj = accessPolicy;
    if (!effectivePolicyObj && typeof navigator !== 'undefined' && navigator.onLine !== false) {
      try {
        const apiRes = await fetch('/api/field-force/mobile-bootstrap', {
          method: 'POST',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userId: currentUserId,
            userEmail,
            company,
            attendanceOnly: true
          })
        });
        const json = await apiRes.json().catch(() => null);
        if (apiRes.ok && json?.success && json.accessPolicy) {
          effectivePolicyObj = json.accessPolicy;
          setAccessPolicy(json.accessPolicy);
        }
      } catch {}
    }

    const policyModuleAccess = {
      tracking_policy: effectivePolicyObj?.trackingPolicy || 'LIVE_TRACKING',
      is_master_admin: Boolean(effectivePolicyObj?.isMasterAdmin),
      allowed_platforms: effectivePolicyObj?.allowedPlatforms || undefined,
      attendance: {
        platforms: effectivePolicyObj?.attendancePlatforms || undefined,
        sub_items: effectivePolicyObj?.myAttendancePlatforms
          ? { my_attendance: { platforms: effectivePolicyObj.myAttendancePlatforms } }
          : undefined,
      },
    };

    // Layer 1 & Layer 2 Smart Attendance Platform Matrix Check (Web / Win / And / iOS)
    const platCheck = checkAttendancePlatformAccess(policyModuleAccess, effectivePolicyObj?.userRole || '', userEmail);
    if (!platCheck.allowed) {
      setPunchFeedback({ type: 'error', message: platCheck.error });
      setIsPunchingAttendance(false);
      return;
    }

    // 2. Exact Smart Attendance 3-Tier GPS Policy Check (no silent WEB_PUNCH bypass for LIVE_TRACKING)
    const gpsRes = await prepareAttendancePunch({ tenant: tenantId, email: userEmail, type,
      tracking: policyModuleAccess.tracking_policy, overrideCoords,
      cachedCoords: userLat != null && userLng != null ? { lat: userLat, lng: userLng,
        ageMs: gpsCapturedAtRef.current ? Math.max(0, Date.now() - gpsCapturedAtRef.current) : Infinity } : null });
    if (!gpsRes.ok) {
      setPunchFeedback({ type: 'error', message: gpsRes.error });
      if (gpsRes.needsAppSettings || gpsRes.needsLocationSettings || gpsRes.retryGps || gpsRes.diagnostics) setGpsDiagnosticModal({
        isOpen: true,
        punchType: type,
        issue: gpsRes,
        trackingPolicy: policyModuleAccess.tracking_policy
      });
      setIsPunchingAttendance(false);
      return;
    }
    if (overrideCoords) setGpsDiagnosticModal(null);

    if (gpsRes.latitude != null && gpsRes.longitude != null) {
      setUserLat(gpsRes.latitude);
      setUserLng(gpsRes.longitude);
      if (gpsRes.accuracy != null) setGpsAccuracy(gpsRes.accuracy);
      gpsCapturedAtRef.current = Date.now();
      setGpsError(null);
    }

    const locationStr = gpsRes.location;
    const methodStr = gpsRes.method;
    const effTenant = tenantId;
    const normEmail = String(userEmail || '').trim().toLowerCase();
    const isOut = type === 'OUT';

    const punchCapturedAt = Date.now();
    const saveOfflineFieldPunch = async () => {
      const check = canPerformOfflineAction('attendancePunch');
      if (!check.allowed) {
        setPunchFeedback({ type: 'error', message: check.reason || 'Offline punch is disabled by admin policy.' });
        return false;
      }

      const now = new Date(punchCapturedAt);
      const nowIso = now.toISOString();
      const todayDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);
      const cachedRec = readLocalCachedAttendance();
      const effectiveInIso = attendanceStatus?.inTime || cachedRec?.in_time || null;

      if (isOut && !effectiveInIso) {
        setPunchFeedback({ type: 'error', message: 'Punch In record missing for Punch Out.' });
        return false;
      }

      const totalMinutes = isOut && effectiveInIso
        ? Math.max(0, Math.round((now.getTime() - new Date(effectiveInIso).getTime()) / 60000))
        : 0;

      const offlinePayload = {
        evidence: gpsRes.evidence, clientPlatform: platCheck.platformKey,
        email: normEmail,
        userId: currentUserId,
        empName: userName,
        tenant_id: effTenant,
        attendance_date: todayDate,
        ...(isOut
          ? {
              out_time: nowIso,
              out_location: locationStr,
              out_method: methodStr,
              total_working_minutes: totalMinutes
            }
          : {
              in_time: nowIso,
              in_location: locationStr,
              in_method: methodStr
            }),
        status: 'PRESENT',
        remarks: `Field Executive Console (${isOut ? 'Out' : 'In'} Offline)`
      };

      const queued = await enqueueOfflineAction('create', 'attendance', offlinePayload);
      if (!queued) {
        setPunchFeedback({ type: 'error', message: 'Offline storage could not save this punch. Please retry.' });
        return false;
      }

      const localRecord = {
        ...(cachedRec || {}),
        id: cachedRec?.id || `temp-${Date.now()}`,
        user_id: currentUserId,
        tenant_id: effTenant,
        emp_name: userName,
        email: normEmail,
        attendance_date: todayDate,
        in_time: isOut ? effectiveInIso : nowIso,
        out_time: isOut ? nowIso : null,
        total_working_minutes: isOut ? totalMinutes : 0,
        status: 'PRESENT',
        remarks: offlinePayload.remarks,
        _offlinePending: type
      };

      try {
        if (typeof window !== 'undefined' && normEmail) {
          window.localStorage.setItem(`att_today_record_${effTenant}_${normEmail}_${todayDate}`, JSON.stringify(localRecord));
        }
      } catch {}

      setNowMs(Date.now());
      setAttendanceStatus({
        checked: true,
        loading: false,
        isPunchedIn: !isOut,
        isPunchedOut: isOut,
        inTime: localRecord.in_time,
        outTime: localRecord.out_time,
        totalWorkingMinutes: localRecord.total_working_minutes
      });

      try {
        window.dispatchEvent(new CustomEvent('attendance_updated'));
        window.dispatchEvent(new CustomEvent('crm_attendance_changed', { detail: { type, record: localRecord } }));
      } catch {}

      const timeNow = now.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true });
      setPunchFeedback({
        type: 'success',
        message: `⚡ Offline Punch ${isOut ? 'Out' : 'In'} queued at ${timeNow}. Pending verification.`
      });
      showSyncToast(`⚡ Offline Punch-${isOut ? 'Out' : 'In'} queued for verification.`, 'info', 4000);
      return true;
    };

    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await saveOfflineFieldPunch();
        return;
      }

      const punchFn = isOut ? punchOut : punchIn;
      const res = await punchFn({
        email: userEmail,
        userId: currentUserId,
        empName: userName,
        userCompany: company,
        location: locationStr,
        method: methodStr,
        tenantId: effTenant,
        branchCode: branchCode || branchAccess?.primaryBranchCode || null,
        branchName: branchAccess?.primaryBranchName || null,
        evidence: gpsRes.evidence,
        clientPlatform: platCheck.platformKey
      });

      if (res?.success) {
        const rec = res.data || {};
        const now = new Date();
        const todayDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);
        const timeNow = now.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true });

        try {
          if (typeof window !== 'undefined' && normEmail && res.data) {
            window.localStorage.setItem(`att_today_record_${effTenant}_${normEmail}_${todayDate}`, JSON.stringify(res.data));
          }
        } catch {}

        setNowMs(Date.now());
        setAttendanceStatus({
          checked: true,
          loading: false,
          isPunchedIn: Boolean((rec.in_time || (!isOut && now)) && !rec.out_time && !isOut),
          isPunchedOut: Boolean(rec.out_time || isOut),
          inTime: rec.in_time || attendanceStatus?.inTime || now.toISOString(),
          outTime: isOut ? (rec.out_time || now.toISOString()) : null,
          totalWorkingMinutes: rec.total_working_minutes || 0
        });

        try {
          window.dispatchEvent(new CustomEvent('attendance_updated'));
          window.dispatchEvent(new CustomEvent('crm_attendance_changed', { detail: { type, record: res.data || null } }));
        } catch {}

        setPunchFeedback({
          type: 'success',
          message: `✓ Punched ${isOut ? 'out' : 'in'} successfully at ${timeNow}!`
        });
        void loadAttendanceStatus();
      } else {
        setPunchFeedback({
          type: 'error',
          message: res?.error || `Failed to punch ${isOut ? 'out' : 'in'}.`
        });
      }
    } catch (err) {
      const msg = String(err?.message || '');
      const isNetworkErr = (typeof navigator !== 'undefined' && !navigator.onLine) || err?.name === 'TypeError' || /failed to fetch|network|load failed/i.test(msg);
      if (isNetworkErr) {
        await saveOfflineFieldPunch();
      } else {
        setPunchFeedback({
          type: 'error',
          message: msg || `Error executing punch ${isOut ? 'out' : 'in'}.`
        });
      }
    } finally {
      setIsPunchingAttendance(false);
    }
  }, [
    isPunchingAttendance, userEmail, currentUserId, userLat, userLng, tenantId,
    readLocalCachedAttendance, attendanceStatus, userName, company,
    branchCode, branchAccess, loadAttendanceStatus, accessPolicy
  ]);

  const handleAttendanceGateClick = useCallback(() => {
    void handleDirectAttendancePunch('IN');
  }, [handleDirectAttendancePunch]);

  const handleStartCheckIn = useCallback(async (overrides = {}) => {
    if (attendanceStatus.checked && attendanceStatus.isPunchedOut) {
      alert('Shift Ended: Check-in is not allowed after punching out for the day.');
      return;
    }
    if (attendanceStatus.checked && !attendanceStatus.isPunchedIn) {
      handleAttendanceGateClick();
      return;
    }

    const effPartyName = overrides.partyName || partyName;
    const effPartyPhone = overrides.partyPhone || partyPhone;
    const effPartyAddress = overrides.partyAddress || partyAddress;
    const effLeadId = overrides.leadId !== undefined ? overrides.leadId : leadId;
    const effCustomerId = overrides.customerId !== undefined ? overrides.customerId : (selectedTask?.customer_id || null);
    const effPipeline = overrides.pipelineType || activePipeline;

    if (!effPartyName.trim()) {
      alert('Please select a party or enter a walk-in client name.');
      return;
    }
    if (connectivityMode === 'PHYSICAL_VISIT' && !userLat) {
      fetchLiveGPS();
      alert('Acquiring GPS coordinates. Please allow location access and retry check-in.');
      return;
    }

    const payload = {
      taskId: overrides.taskId || selectedTask?.id || null,
      company,
      branch_code: branchCode,
      field_user_id: currentUserId,
      user_email: userEmail,
      customer_id: effCustomerId,
      lead_id: effLeadId,
      party_name: effPartyName,
      party_lat: partyLat,
      party_lng: partyLng,
      check_in_lat: userLat,
      check_in_lng: userLng,
      connectivity_mode: connectivityMode,
      pipeline_type: effPipeline,
    };

    if (networkOnline) {
      const res = await performCheckIn(payload);
      if (res.success) {
        const resolvedTaskCode = res.task_code || selectedTask?.task_code || null;
        setActiveCheckInTime(res.check_in_time);
        if (res.task_id || resolvedTaskCode) {
          setSelectedTask(prev => ({
            ...(prev || {}),
            ...(res.task_id ? { id: res.task_id } : {}),
            ...(resolvedTaskCode ? { task_code: resolvedTaskCode } : {}),
          }));
        }
        setActiveTab('ACTIVE_VISIT');
        setIsCheckInModalOpen(false);
        const selectedStageInfo = getTaskStageInfo(selectedTask);
        try {
          localStorage.setItem('field_active_visit', JSON.stringify({
            taskId: res.task_id || selectedTask?.id || null,
            taskCode: resolvedTaskCode,
            taskDescription: getTaskInstructions(selectedTask),
            taskStage: selectedStageInfo?.rawValue || '',
            taskStageLabel: selectedStageInfo?.label || '',
            activeCheckInTime: res.check_in_time,
            partyName: effPartyName,
            partyPhone: effPartyPhone,
            partyAddress: effPartyAddress,
            leadId: effLeadId,
            partyLat,
            partyLng,
            userLat,
            userLng,
            connectivityMode,
            activePipeline: effPipeline,
            leadStage,
            initialLeadStage: initialLeadStage || leadStage,
            orderDeliveryStage,
            workOutcome,
            company,
          }));
          window.dispatchEvent(new Event('field_visit_state_changed'));
        } catch (_) {}
      } else {
        alert(res.error || 'Check-in failed');
        if (res.requires_attendance && onNavigateToAttendance) onNavigateToAttendance();
      }
    } else {
      const offlineTime = new Date().toISOString();
      await queueOfflineAction('CHECK_IN', { ...payload, check_in_time: offlineTime });
      setActiveCheckInTime(offlineTime);
      setActiveTab('ACTIVE_VISIT');
      setIsCheckInModalOpen(false);
      refreshPendingQueue();
      const offlineStageInfo = getTaskStageInfo(selectedTask);
      try {
        localStorage.setItem('field_active_visit', JSON.stringify({
          taskId: selectedTask?.id || null,
          taskCode: selectedTask?.task_code || null,
          taskDescription: getTaskInstructions(selectedTask),
          taskStage: offlineStageInfo?.rawValue || '',
          taskStageLabel: offlineStageInfo?.label || '',
          activeCheckInTime: offlineTime,
          partyName: effPartyName,
          partyPhone: effPartyPhone,
          partyAddress: effPartyAddress,
          leadId: effLeadId,
          partyLat,
          partyLng,
          userLat,
          userLng,
          connectivityMode,
          activePipeline: effPipeline,
          leadStage,
          initialLeadStage: initialLeadStage || leadStage,
          orderDeliveryStage,
          workOutcome,
          company,
        }));
        window.dispatchEvent(new Event('field_visit_state_changed'));
      } catch (_) {}
    }
  }, [
    attendanceStatus, handleAttendanceGateClick, partyName, partyPhone, partyAddress,
    connectivityMode, userLat, userLng, fetchLiveGPS, selectedTask, company, branchCode,
    currentUserId, userEmail, leadId, partyLat, partyLng, activePipeline, networkOnline,
    leadStage, initialLeadStage, orderDeliveryStage, workOutcome, onNavigateToAttendance, refreshPendingQueue
  ]);

  // Handler 1: Instant Lead Registration Success
  const handleLeadRegistered = useCallback(async (newLead) => {
    if (!newLead) return;
    const name = newLead.business_name || newLead.contact_person_name || 'New Lead';
    const phone = newLead.contact_mobile_number || '';
    const addr = [newLead.district_name, newLead.state].filter(Boolean).join(', ');
    setPartyName(name);
    setPartyPhone(phone);
    setPartyAddress(addr);
    setLeadId(newLead.id);
    setSelectedTask(null);
    setActivePipeline('LEAD_DATA');
    setRegistrationType(null);
    setIsCheckInModalOpen(false);

    // Auto-proceed to check-in and visit type screen
    await handleStartCheckIn({
      partyName: name,
      partyPhone: phone,
      partyAddress: addr,
      leadId: newLead.id,
      pipelineType: 'LEAD_DATA',
    });
  }, [handleStartCheckIn]);

  // Handler 2: Register End Customer Success
  const handleEndCustomerRegistered = useCallback(async (formData) => {
    const result = await createEndCustomer(formData, tenantId || company);
    if (!result?.success || !result.customer?.id) {
      throw new Error(result?.error || 'Unable to register customer. Please retry.');
    }
    const createdCustomer = result.customer;
    const name = createdCustomer.full_name || 'End Customer';
    const phone = createdCustomer.mobile_1 || '';
    const addr = [createdCustomer.full_address, createdCustomer.district_name, createdCustomer.state_name].filter(Boolean).join(', ');
    setPartyName(name);
    setPartyPhone(phone);
    setPartyAddress(addr);
    setLeadId(null);
    setSelectedTask(null);
    setActivePipeline('ORDER_DELIVERY');
    setRegistrationType(null);
    setIsCheckInModalOpen(false);

    try {
      await handleStartCheckIn({
        partyName: name,
        partyPhone: phone,
        partyAddress: addr,
        leadId: null,
        customerId: createdCustomer.id,
        pipelineType: 'ORDER_DELIVERY',
      });
    } catch {
      alert('Customer saved. Check-in could not be confirmed. Check your active visit before retrying.');
    }
  }, [company, tenantId, handleStartCheckIn]);

  // Handler 3: Party Registration (Dealer / Distributor) Success
  const handlePartyRegistered = useCallback(async (formData) => {
    setIsPartySubmitting(true);
    try {
      const createdParty = await createPartyMaster({
        ...formData,
        created_by: currentUserId,
      }, tenantId || company, userName);

      const name = createdParty?.firm_name || createdParty?.legal_name || formData.firm_name;
      const phone = createdParty?.primary_mobile || formData.primary_mobile;
      const addr = [formData.address, formData.city_village, formData.district_name, formData.state_name, formData.pincode].filter(Boolean).join(', ');

      setPartyName(name);
      setPartyPhone(phone);
      setPartyAddress(addr);
      setLeadId(null);
      setSelectedTask(null);
      setActivePipeline('ORDER_DELIVERY');
      setRegistrationType(null);
      setIsCheckInModalOpen(false);

      // Auto-proceed to check-in and visit type screen
      await handleStartCheckIn({
        partyName: name,
        partyPhone: phone,
        partyAddress: addr,
        leadId: null,
        customerId: null,
        pipelineType: 'ORDER_DELIVERY',
      });
    } catch (err) {
      console.error('Party registration error:', err);
      alert(`Party registration failed: ${err.message}`);
    } finally {
      setIsPartySubmitting(false);
    }
  }, [company, currentUserId, tenantId, userName, handleStartCheckIn]);

  const handleCapturePhoto = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsWatermarking(true);
    try {
      const watermarkedBlob = await burnWatermarkOnPhoto(file, {
        employeeName: userName,
        partyName: partyName || 'Client Visit',
        latitude: userLat,
        longitude: userLng,
        accuracy: gpsAccuracy,
        timestamp: new Date().toISOString(),
      });
      const previewUrl = URL.createObjectURL(watermarkedBlob);
      setPhotos(prev => [...prev, { blob: watermarkedBlob, url: previewUrl }]);
    } catch (err) {
      console.error('Watermark capture error:', err);
      alert('Failed to stamp watermark on photo.');
    } finally {
      setIsWatermarking(false);
      e.target.value = '';
    }
  };

  const toggleVoiceToText = () => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      alert('Voice recognition is not supported on this browser. Please type your notes.');
      return;
    }
    if (isListening) {
      setIsListening(false);
      return;
    }
    try {
      const recognition = new SpeechRecognition();
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.lang = 'hi-IN';
      recognition.onstart = () => setIsListening(true);
      recognition.onend = () => setIsListening(false);
      recognition.onerror = () => setIsListening(false);
      recognition.onresult = (event) => {
        const transcript = event.results[0][0].transcript;
        setDiscussionNotes(prev => (prev ? `${prev} ${transcript}` : transcript));
        setIsListening(false);
      };
      recognition.start();
    } catch (err) {
      console.warn('Speech recognition error:', err);
      setIsListening(false);
    }
  };

  const getCanvasPoint = (e, canvas) => {
    const rect = canvas.getBoundingClientRect();
    const clientX = e.clientX ?? e.touches?.[0]?.clientX ?? 0;
    const clientY = e.clientY ?? e.touches?.[0]?.clientY ?? 0;
    return {
      x: (clientX - rect.left) * (canvas.width / Math.max(1, rect.width)),
      y: (clientY - rect.top) * (canvas.height / Math.max(1, rect.height)),
    };
  };

  const startDrawing = (e) => {
    const canvas = signatureCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const pt = getCanvasPoint(e, canvas);
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    isDrawingRef.current = true;
  };

  const draw = (e) => {
    if (!isDrawingRef.current) return;
    const canvas = signatureCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const pt = getCanvasPoint(e, canvas);
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#0f172a';
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
  };

  const stopDrawing = () => {
    if (isDrawingRef.current && signatureCanvasRef.current) {
      isDrawingRef.current = false;
      setSignatureData(signatureCanvasRef.current.toDataURL('image/png'));
    }
  };

  const clearSignature = () => {
    const canvas = signatureCanvasRef.current;
    if (canvas) {
      canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
      setSignatureData(null);
    }
  };

  const handleVisitTypeChange = useCallback((newType) => {
    setVisitType(newType);
    if (newType === 'Order Taking' || newType === 'Material Checking and Receiving') {
      setActivePipeline('ORDER_DELIVERY');
    } else if (newType === 'Service for NSMLR Product') {
      setActivePipeline('COMPLAINT_SERVICE');
    } else if (newType === 'Lead Pipeline' || newType === 'Visit') {
      setActivePipeline('LEAD_DATA');
    }
  }, []);

  const resetForm = useCallback(() => {
    setActiveTab('SCHEDULED_TASKS');
    setActiveCheckInTime(null);
    setSelectedTask(null);
    setPartyName('');
    setPartyPhone('');
    setPhotos([]);
    setSignatureData(null);
    setDiscussionNotes('');
    setNextFollowup('');
    setWorkOutcome('WORK_DONE');
    setLeadStage('2;01>Contact Stage>Contacted');
    setInitialLeadStage('2;01>Contact Stage>Contacted');
    setVisitType('Lead Pipeline');
    setOrderFollowupOutcome('ORDER_PLACED');
    setOrderStatus('Order Confirmed & Placed');
    setNoOrderReason('Stock Full in Godown');
    setNextRequirementDate('');
    setOrderItems([{ productName: '', quantity: 1, price: 0, remarks: '' }]);
    setAdvancePayment(0);
    setPaymentMode('UPI');
    setServiceStatus('');
    setServiceRemark('');
    setComplaintTargetType('PARTY_MASTER');
    setComplaintChassisSerial('');
    setComplaintProductName('');
    setComplaintStage('C04 - On-Site Execution & Digital Job Card');
    setHasFollowUp(false);
    setMaterialStatus('Material Received OK');
    setMaterialChallanNo('');
    setIsCheckInModalOpen(false);
    try {
      localStorage.removeItem('field_active_visit');
      window.dispatchEvent(new Event('field_visit_state_changed'));
    } catch (_) {}
    void loadTodayTasks();
  }, [loadTodayTasks]);

  const handleCompleteCheckOut = async () => {
    // Dynamic pipeline type matching user visit type
    let effectivePipeline = activePipeline;
    if (visitType === 'Order Taking' || visitType === 'Material Checking and Receiving') {
      effectivePipeline = 'ORDER_DELIVERY';
    } else if (visitType === 'Service for NSMLR Product') {
      effectivePipeline = 'COMPLAINT_SERVICE';
    } else if (visitType === 'Lead Pipeline') {
      effectivePipeline = 'LEAD_DATA';
    }

    if (effectivePipeline === 'COMPLAINT_SERVICE' && workOutcome === 'WORK_INCOMPLETE' && !nextFollowup) {
      alert('Next Follow-up Date & Time is mandatory when complaint work is marked incomplete.');
      return;
    }

    const derivedOutcome = effectivePipeline === 'LEAD_DATA'
      ? (leadStage ? leadStage.split('>').pop().trim() : 'COMPLETED')
      : effectivePipeline === 'ORDER_DELIVERY'
        ? (orderDeliveryStage ? orderDeliveryStage.split('-').pop().trim() : 'COMPLETED')
        : effectivePipeline === 'COMPLAINT_SERVICE'
          ? (workOutcome === 'WORK_INCOMPLETE' ? 'WORK_INCOMPLETE' : 'WORK_DONE')
          : 'COMPLETED';

    // Calculate dynamic order value and build resolved notes based on visit type
    let orderValueNum = 0;
    if (visitType === 'Order Taking' && orderFollowupOutcome === 'ORDER_PLACED' && Array.isArray(orderItems)) {
      orderValueNum = orderItems.reduce(
        (sum, item) => sum + (Number(item.quantity || 0) * Number(item.price || 0)),
        0
      );
    }

    let resolvedNotes = discussionNotes;
    if (visitType === 'Service for NSMLR Product' && serviceRemark) {
      const targetLabel = complaintTargetType === 'END_CUSTOMER' ? 'End Customer (Farmer/Owner)' : 'Party Master (Dealer)';
      const serviceHeader = `[${targetLabel}] Product: ${complaintProductName || 'NSMLR Unit'} | Serial/Chassis: ${complaintChassisSerial || 'N/A'}`;
      resolvedNotes = `${serviceHeader}\nIssue Remark: ${serviceRemark}${discussionNotes ? `\nNotes: ${discussionNotes}` : ''}`;
    } else if (visitType === 'Order Taking') {
      if (orderFollowupOutcome === 'ORDER_PLACED') {
        const orderSummary = `[Order Booked] Status: ${orderStatus} · Items: ${orderItems.length} · Est Total: ₹${orderValueNum} · Adv Collected: ₹${advancePayment || 0} (${paymentMode})`;
        resolvedNotes = discussionNotes ? `${orderSummary}\n${discussionNotes}` : orderSummary;
      } else if (orderFollowupOutcome === 'NO_ORDER') {
        const noOrderSummary = `[No Order Today] Status: ${orderStatus} · Reason: ${noOrderReason}${nextRequirementDate ? ` · Next Expected: ${nextRequirementDate}` : ''}`;
        resolvedNotes = discussionNotes ? `${noOrderSummary}\n${discussionNotes}` : noOrderSummary;
      } else if (orderFollowupOutcome === 'RESCHEDULED') {
        const reschedSummary = `[Revisit Scheduled] Status: ${orderStatus} · Reason: ${noOrderReason}${nextFollowup ? ` · Revisit: ${nextFollowup}` : ''}`;
        resolvedNotes = discussionNotes ? `${reschedSummary}\n${discussionNotes}` : reschedSummary;
      } else {
        const unreachSummary = `[Counter Closed / Unreachable] Status: ${orderStatus} · Reason: ${noOrderReason}`;
        resolvedNotes = discussionNotes ? `${unreachSummary}\n${discussionNotes}` : unreachSummary;
      }
    } else if (visitType === 'Material Checking and Receiving') {
      const matSummary = `Material Status: ${materialStatus}${materialChallanNo ? ` · Challan: ${materialChallanNo}` : ''}`;
      resolvedNotes = discussionNotes ? `${matSummary}\n${discussionNotes}` : matSummary;
    }

    const payload = {
      taskId: selectedTask?.id || null,
      company,
      branch_code: branchCode,
      field_user_id: currentUserId,
      customer_id: selectedTask?.customer_id || null,
      lead_id: leadId,
      party_name: partyName,
      connectivity_mode: connectivityMode,
      is_geofence_verified: geofenceStatus === 'VERIFIED',
      distance_from_party_meters: geofenceDistance,
      is_geofence_flagged: geofenceStatus === 'MISMATCH',
      geofence_flag_reason: geofenceStatus === 'MISMATCH' ? `Mismatch: Checked in ${geofenceDistance}m away` : null,
      check_in_time: activeCheckInTime,
      check_in_lat: userLat,
      check_in_lng: userLng,
      check_out_lat: userLat,
      check_out_lng: userLng,
      pipeline_type: effectivePipeline,
      lead_stage_updated: effectivePipeline === 'LEAD_DATA' ? leadStage : null,
      order_pipeline_stage: (effectivePipeline === 'ORDER_DELIVERY' && orderFollowupOutcome === 'ORDER_PLACED') ? orderDeliveryStage : null,
      complaint_ticket_stage: effectivePipeline === 'COMPLAINT_SERVICE'
        ? (complaintStage || (workOutcome === 'WORK_INCOMPLETE' ? 'C04 - On-Site Execution & Digital Job Card' : 'C05 - Customer OTP Verification & Sign-off'))
        : null,
      work_outcome: effectivePipeline === 'COMPLAINT_SERVICE' ? workOutcome : 'WORK_DONE',
      form_id: effectivePipeline === 'CUSTOM_FORM' ? selectedFormId : null,
      outcome_status: derivedOutcome,
      order_value: orderFollowupOutcome === 'ORDER_PLACED' ? orderValueNum : 0,
      payment_collected: orderFollowupOutcome === 'ORDER_PLACED' ? Number(advancePayment || 0) : 0,
      payment_mode: paymentMode,
      cheque_utr_no: '',
      form_data: {
        visit_type: visitType,
        order_followup_outcome: orderFollowupOutcome,
        order_status: orderStatus,
        no_order_reason: noOrderReason,
        next_requirement_date: nextRequirementDate,
        order_items: orderFollowupOutcome === 'ORDER_PLACED' ? orderItems : [],
        advance_payment: orderFollowupOutcome === 'ORDER_PLACED' ? Number(advancePayment || 0) : 0,
        payment_mode: paymentMode,
        service_status: serviceStatus,
        service_remark: serviceRemark,
        complaint_target_type: complaintTargetType,
        complaint_chassis_serial: complaintChassisSerial,
        complaint_product_name: complaintProductName,
        complaint_stage: complaintStage,
        has_follow_up: hasFollowUp,
        material_status: materialStatus,
        material_challan_no: materialChallanNo,
      },
      photo_watermark_urls: photos.map(p => p.url),
      customer_signature_url: signatureData,
      discussion_notes: resolvedNotes,
      next_followup_at: nextFollowup ? new Date(nextFollowup).toISOString() : null,
    };

    if (networkOnline) {
      const res = await performCheckOutWithOutput(payload);
      if (res.success) {
        alert('Field Visit & Report Saved Successfully!');
        resetForm();
        await loadCompletedVisits();
        setMainView('COMPLETED_VISITS');
      } else {
        alert(`Check-out submission error: ${res.error}`);
      }
    } else {
      await queueOfflineAction('CHECK_OUT', payload);
      alert('Saved to offline vault. Will sync automatically once connectivity returns.');
      refreshPendingQueue();
      resetForm();
      setMainView('COMPLETED_VISITS');
    }
  };

  const handleTriggerSync = async () => {
    if (!networkOnline) {
      alert('Device is currently offline. Connect to internet first.');
      return;
    }
    setIsSyncing(true);
    try {
      await syncOfflineQueue(async (item) => {
        if (item.actionType === 'CHECK_IN') return await performCheckIn(item.payload);
        if (item.actionType === 'CHECK_OUT') return await performCheckOutWithOutput(item.payload);
        return { success: true };
      });
      await refreshPendingQueue();
      alert('Offline queue synced successfully!');
    } catch (err) {
      console.error('Queue sync error:', err);
    } finally {
      setIsSyncing(false);
    }
  };

  const handleRefreshAll = useCallback(() => {
    void loadCompletedVisits();
    void loadTodayTasks();
    void loadModuleEntities(selectedModule, searchQuery);
    void loadAttendanceStatus();
  }, [loadCompletedVisits, loadTodayTasks, loadModuleEntities, selectedModule, searchQuery, loadAttendanceStatus]);

  return (
    <div data-spc-module-theme className={styles.console}>
      {incomingTaskAlert && (
        <div
          role="alert"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-[99999] w-[calc(100vw-1rem)] max-w-[430px] rounded-xl border border-solid border-sky-400/70 bg-slate-900 px-3 py-2.5 text-white shadow-2xl flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="text-[1.4rem] leading-none shrink-0">📋</span>
            <div className="min-w-0">
              <div className="font-extrabold text-[0.86rem] text-sky-400 break-words md:truncate tabular-nums">
                New Task Assigned: {incomingTaskAlert.taskCode}
              </div>
              <div className="text-[0.78rem] text-slate-300 truncate">
                {incomingTaskAlert.partyName} ({incomingTaskAlert.priority})
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIncomingTaskAlert(null)}
            className="border-0 bg-transparent text-slate-400 hover:text-white cursor-pointer text-[1.1rem] p-1 rounded-md transition-colors shrink-0"
          >
            ✕
          </button>
        </div>
      )}

      <ConsoleHeader
        userName={userName}
        company={company}
        userEmail={userEmail}
        networkOnline={networkOnline}
        pendingQueueCount={pendingQueueCount}
        isSyncing={isSyncing}
        onSyncQueue={handleTriggerSync}
        mainView={mainView}
        onViewChange={(view) => {
          setMainView(view);
          if (view === 'COMPLETED_VISITS') void loadCompletedVisits();
        }}
        tasksCount={tasks.length}
        completedCount={todayCompletedVisits.length}
        isBusy={loadingCompleted || loadingTasks || attendanceStatus.loading}
        onRefreshAll={handleRefreshAll}
        isActiveVisit={activeTab === 'ACTIVE_VISIT'}
        allowedViews={allowedViews}
      />

      {activeTab !== 'ACTIVE_VISIT' ? (
        <div className={styles.container} aria-label="Field executive workspace" role="region">
          <AttendancePolicyBanner
            attendanceStatus={attendanceStatus}
            onPunchInClick={() => void handleDirectAttendancePunch('IN')}
            isPunching={isPunchingAttendance}
          />

          {mainView === 'HOME' && (
            <ConsoleHomeCockpitView
              userName={userName}
              company={company}
              attendanceStatus={attendanceStatus}
              liveDutyDuration={liveDutyDuration}
              onPunchInClick={() => void handleDirectAttendancePunch('IN')}
              onPunchOutClick={() => void handleDirectAttendancePunch('OUT')}
              isPunching={isPunchingAttendance}
              punchFeedback={punchFeedback}
              onDismissPunchFeedback={() => setPunchFeedback(null)}
              onOpenCheckInModal={() => {
                setIsCheckInModalOpen(true);
                void loadModuleEntities(selectedModule, '');
                fetchLiveGPS();
              }}
              activeFieldVisit={activeCheckInTime ? { partyName, activeCheckInTime } : null}
              onResumeActiveVisit={() => setActiveTab('ACTIVE_VISIT')}
              tasks={tasks}
              todayCompletedCount={todayCompletedVisits.length}
              completedVisits={todayCompletedVisits}
              currentUserId={currentUserId}
              onNavigateToView={(view) => setMainView(view)}
            />
          )}

          {mainView === 'ASSIGNED_TASKS' && (
            <ConsoleAssignedTasksView
              tasks={tasks}
              loadingTasks={loadingTasks}
              visitedMap={visitedMap}
              attendanceStatus={attendanceStatus}
              onRefresh={() => void loadTodayTasks()}
              onStartCheckInView={() => setMainView('CHECK_IN')}
              onSelectTask={handleSelectTask}
              onAttendanceGateClick={handleAttendanceGateClick}
            />
          )}

          {mainView === 'CHECK_IN' && (
            <ConsoleCheckInWorkspace
              selectedModule={selectedModule}
              onSelectModule={(mod) => { setSelectedModule(mod); setSearchQuery(''); }}
              tasksCount={tasks.length}
              onShowTasksView={() => setMainView('ASSIGNED_TASKS')}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              loadingEntities={loadingEntities}
              moduleEntities={moduleEntities}
              visitedMap={visitedMap}
              partyName={partyName}
              leadId={leadId}
              partyPhone={partyPhone}
              partyAddress={partyAddress}
              activePipeline={activePipeline}
              selectedTask={selectedTask}
              isManualEntry={isManualEntry}
              onSetManualEntry={setIsManualEntry}
              onPartyNameChange={setPartyName}
              onPartyPhoneChange={setPartyPhone}
              onClearParty={() => { setPartyName(''); setLeadId(null); setSelectedTask(null); setPartyLat(null); setPartyLng(null); }}
              onSelectEntity={handleSelectEntity}
              connectivityModes={CONNECTIVITY_MODES}
              connectivityMode={connectivityMode}
              onSelectConnectivity={setConnectivityMode}
              userLat={userLat}
              userLng={userLng}
              gpsAccuracy={gpsAccuracy}
              gpsLoading={gpsLoading}
              gpsError={gpsError}
              geofenceDistance={geofenceDistance}
              geofenceStatus={geofenceStatus}
              onRefreshGPS={fetchLiveGPS}
              attendanceStatus={attendanceStatus}
              onAttendanceGateClick={handleAttendanceGateClick}
              onStartCheckIn={() => void handleStartCheckIn()}
            />
          )}

          {mainView === 'COMPLETED_VISITS' && (
            <ConsoleCompletedVisitsView
              visits={todayCompletedVisits}
              loading={loadingCompleted}
              onStartCheckInView={() => setMainView('CHECK_IN')}
            />
          )}
        </div>
      ) : (
        <ConsoleActiveVisitView
          partyName={partyName}
          elapsedMinutes={elapsedMinutes}
          connectivityMode={connectivityMode}
          taskCode={selectedTask?.task_code || ''}
          taskDescription={getTaskInstructions(selectedTask)}
          taskStage={getTaskStageInfo(selectedTask)?.rawValue || ''}
          taskStageLabel={getTaskStageInfo(selectedTask)?.label || ''}
          pipelines={PIPELINES}
          activePipeline={activePipeline}
          onPipelineChange={setActivePipeline}
          crmLeadStages={CRM_LEAD_STAGES}
          leadStage={leadStage}
          initialLeadStage={initialLeadStage}
          onLeadStageChange={setLeadStage}
          orderDeliveryStages={ORDER_DELIVERY_STAGES}
          orderDeliveryStage={orderDeliveryStage}
          onOrderDeliveryStageChange={setOrderDeliveryStage}
          workOutcome={workOutcome}
          onWorkOutcomeChange={setWorkOutcome}
          customForms={customForms}
          selectedFormId={selectedFormId}
          onSelectedFormChange={setSelectedFormId}
          nextFollowup={nextFollowup}
          onNextFollowupChange={setNextFollowup}
          discussionNotes={discussionNotes}
          onDiscussionNotesChange={setDiscussionNotes}
          isListening={isListening}
          onToggleVoice={toggleVoiceToText}
          photos={photos}
          isWatermarking={isWatermarking}
          onCapturePhoto={handleCapturePhoto}
          onRemovePhoto={(idx) => setPhotos(prev => prev.filter((_, i) => i !== idx))}
          signatureCanvasRef={signatureCanvasRef}
          onStartDrawing={startDrawing}
          onDraw={draw}
          onStopDrawing={stopDrawing}
          onClearSignature={clearSignature}
          onCompleteCheckOut={() => void handleCompleteCheckOut()}
          visitType={visitType}
          onVisitTypeChange={handleVisitTypeChange}
          availableProducts={availableProducts}
          orderFollowupOutcome={orderFollowupOutcome}
          onOrderFollowupOutcomeChange={setOrderFollowupOutcome}
          orderStatus={orderStatus}
          onOrderStatusChange={setOrderStatus}
          noOrderReason={noOrderReason}
          onNoOrderReasonChange={setNoOrderReason}
          nextRequirementDate={nextRequirementDate}
          onNextRequirementDateChange={setNextRequirementDate}
          orderItems={orderItems}
          onOrderItemsChange={setOrderItems}
          advancePayment={advancePayment}
          onAdvancePaymentChange={setAdvancePayment}
          paymentMode={paymentMode}
          onPaymentModeChange={setPaymentMode}
          serviceStatus={serviceStatus}
          onServiceStatusChange={setServiceStatus}
          serviceRemark={serviceRemark}
          onServiceRemarkChange={setServiceRemark}
          complaintTargetType={complaintTargetType}
          onComplaintTargetTypeChange={setComplaintTargetType}
          complaintChassisSerial={complaintChassisSerial}
          onComplaintChassisSerialChange={setComplaintChassisSerial}
          complaintProductName={complaintProductName}
          onComplaintProductNameChange={setComplaintProductName}
          complaintStage={complaintStage}
          onComplaintStageChange={setComplaintStage}
          hasFollowUp={hasFollowUp}
          onHasFollowUpChange={setHasFollowUp}
          materialStatus={materialStatus}
          onMaterialStatusChange={setMaterialStatus}
          materialChallanNo={materialChallanNo}
          onMaterialChallanNoChange={setMaterialChallanNo}
          onBackToCockpit={() => setActiveTab('SCHEDULED_TASKS')}
        />
      )}

      {/* Instant Check-In Modal Popup (Matching Screen 5) */}
      <InstantCheckInModal
        isOpen={isCheckInModalOpen && !registrationType}
        onClose={() => setIsCheckInModalOpen(false)}
        searchQuery={searchQuery}
        onSearchChange={(q) => {
          setSearchQuery(q);
          void loadModuleEntities(selectedModule, q);
        }}
        loadingEntities={loadingEntities}
        moduleEntities={moduleEntities}
        onSelectEntity={(ent) => {
          handleSelectEntity(ent);
          setSearchQuery('');
        }}
        isManualEntry={isManualEntry}
        onSetManualEntry={setIsManualEntry}
        partyName={partyName}
        onPartyNameChange={setPartyName}
        partyPhone={partyPhone}
        onPartyPhoneChange={setPartyPhone}
        partyAddress={partyAddress}
        onPartyAddressChange={setPartyAddress}
        onStartCheckIn={async () => {
          await handleStartCheckIn();
          setIsCheckInModalOpen(false);
        }}
        gpsLoading={gpsLoading}
        userLat={userLat}
        userLng={userLng}
        onOpenLeadRegistration={() => setRegistrationType('lead')}
        onOpenPartyRegistration={() => setRegistrationType('party')}
        onOpenEndCustomerRegistration={() => setRegistrationType('endCustomer')}
      />

      {/* 1. Instant Lead Registration Modal */}
      {registrationType === 'lead' && (
        <LeadFormModal
          key={tenantId || company}
          fieldForceTenantId={tenantId || company}
          isOpen={true}
          onClose={() => setRegistrationType(null)}
          userName={userName}
          userId={currentUserId}
          userCompany={company}
          onLeadAdded={handleLeadRegistered}
        />
      )}

      {/* 2. Party Registration (Dealer / Distributor) Modal */}
      {registrationType === 'party' && (
        <QuickPartyRegistrationModal
          key={tenantId || company}
          isOpen={true}
          tenantId={tenantId || company}
          branchAccess={branchAccess}
          onClose={() => setRegistrationType(null)}
          onSubmit={handlePartyRegistered}
          isSubmitting={isPartySubmitting}
        />
      )}

      {/* 3. Register End Customer Modal */}
      {registrationType === 'endCustomer' && (
        <QuickEndCustomerRegistrationModal
          key={tenantId || company}
          onClose={() => setRegistrationType(null)}
          onSubmit={handleEndCustomerRegistered}
          tenantId={tenantId || company}
          branchAccess={branchAccess}
          needsGPS={connectivityMode === 'PHYSICAL_VISIT' && !userLat}
          gpsLoading={gpsLoading}
          onRetryGPS={fetchLiveGPS}
        />
      )}

      <PunchGpsDiagnosticModal
        isOpen={Boolean(gpsDiagnosticModal?.isOpen)}
        onClose={() => setGpsDiagnosticModal(null)}
        punchType={gpsDiagnosticModal?.punchType || 'IN'}
        issue={gpsDiagnosticModal?.issue || null}
        trackingPolicy={gpsDiagnosticModal?.trackingPolicy || accessPolicy?.trackingPolicy || 'LIVE_TRACKING'}
        onPunchWithCoords={async (coords) => {
          await handleDirectAttendancePunch(gpsDiagnosticModal?.punchType || 'IN', coords);
        }}
      />
    </div>
  );
}
