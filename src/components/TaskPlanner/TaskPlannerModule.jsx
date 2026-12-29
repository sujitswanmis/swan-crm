'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Calendar, Clock, CheckCircle2, AlertCircle, Plus, Search, Filter,
  RefreshCw, User, Users, ArrowRight, Star, Check, X, ShieldCheck,
  ChevronLeft, ChevronRight, Sparkles, Flame, BarChart3, TrendingUp,
  Layers, Eye, LayoutGrid, List, CalendarCheck, Inbox, ArrowUpRight,
  Trash2, WifiOff
} from 'lucide-react';

import {
  getTodayISTDate,
  createTaskPlannerItem,
  getTaskPlannerItems,
  updateTaskPlannerItem,
  updateTaskPlannerStatus,
  carryForwardTask,
  deleteTaskPlannerItem,
  restoreTaskPlannerItem,
  permanentDeleteTaskPlannerItem,
  getDeletedTaskPlannerItems,
  getAggregatedPendingSources,
  getTaskPlannerAnalytics,
  syncTaskPlannerDelta
} from '@/app/actions/taskPlanner';
import { isHighDelegationPriority } from '@/config/delegationCategories';

import {
  openTaskPlannerDB,
  getTaskPlannerScopeKey,
  getLastSyncTimestamp,
  setLastSyncTimestamp,
  getCachedTaskPlannerItems,
  getCachedDeletedTasks,
  saveTaskPlannerItemsToCache,
  optimisticSaveTaskLocally,
  optimisticUpdateStatusLocally,
  optimisticCarryForwardLocally,
  optimisticSoftDeleteLocally,
  optimisticRestoreLocally,
  optimisticPermanentDeleteLocally,
  replaceLocalTaskId,
  clearTaskPlannerCache
} from '@/utils/taskPlannerLocalDb';

import { enqueueOfflineAction, syncPendingQueue } from '@/utils/offlineSync';
import { subscribeModuleDeepLink } from '@/utils/notificationDeepLink';
import { filterVisibleSubTabs } from '@/utils/permissionUtils';

import TaskPlannerDashboardView from './TaskPlannerDashboardView';
import DayTimeBlockView from './DayTimeBlockView';
import CalendarMatrixView from './CalendarMatrixView';
import KanbanPlannerView from './KanbanPlannerView';
import TaskPlannerTableView from './TaskPlannerTableView';
import DeletedTasksView from './DeletedTasksView';
import QuickTaskModal from './QuickTaskModal';
import DateRangePicker from '@/components/common/DateRangePicker';
import UniversalFilterBar, { UFB_SELECT_CLASS } from '@/components/common/UniversalFilterBar';
import { CRMTabs } from '@/components/common/CRMDesignSystem';
import { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import styles from './TaskPlanner.module.css';

export default function TaskPlannerModule({
  userId,
  userName = 'Employee',
  userEmail = '',
  userRole = 'Executive',
  userCompany = '',
  tenantId = '00000000-0000-0000-0000-000000000001',
  moduleAccess = {},
  isMasterAdmin = false,
  adminCompanyFilter = 'All',
  initialSubTab = 'day',
  onSubTabChange
}) {
  const [localTab, setLocalTab] = useState(initialSubTab || 'day');
  const activeTab = onSubTabChange ? (initialSubTab || localTab) : localTab;

  // Handle Tab Switch (Unified across header tabs, sidebar links, Week Matrix date clicks, and URL history)
  const handleTabChange = useCallback((tab) => {
    setLocalTab(tab);
    if (onSubTabChange) onSubTabChange(tab);
  }, [onSubTabChange]);

  const [currentDate, setCurrentDate] = useState('');
  const [datePreset, setDatePreset] = useState('today');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const deepLinkDateRef = useRef('');
  const pendingItemIdRef = useRef('');
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [toastMessage, setToastMessage] = useState(null);

  // Aggregated Backlog Drawer State
  const [showBacklog, setShowBacklog] = useState(false);
  const [backlogSources, setBacklogSources] = useState({ delegations: [], checklists: [] });
  const [loadingBacklog, setLoadingBacklog] = useState(false);

  // Quick Task Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [taskToEdit, setTaskToEdit] = useState(null);
  const [modalInitialSlot, setModalInitialSlot] = useState('');

  // Delete Confirmation Modal State
  const [taskToDelete, setTaskToDelete] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Deleted Tasks State
  const [deletedTasks, setDeletedTasks] = useState([]);
  const [loadingDeleted, setLoadingDeleted] = useState(false);

  // Live Sync Status States (LocalDB & Delta Sync)
  const [syncStatus, setSyncStatus] = useState('synced'); // 'synced' | 'syncing' | 'offline'
  const [lastSyncTime, setLastSyncTime] = useState(null);
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);

  // Effective Tenant ID (Resolved silently in background)
  const isValidUUID = (str) => {
    return typeof str === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(str);
  };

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

  // Delta Sync Scope Key
  const scopeKey = useMemo(() => {
    return getTaskPlannerScopeKey(effectiveTenantId, isMasterAdmin ? 'all' : userEmail);
  }, [effectiveTenantId, isMasterAdmin, userEmail]);

  // Requester Filter State ('ALL' | 'SELF' | 'OTHERS')
  const [requesterFilter, setRequesterFilter] = useState('ALL');
  const [tableStatusFilter, setTableStatusFilter] = useState('ALL');
  const [tablePriorityFilter, setTablePriorityFilter] = useState('ALL');
  const [tableViewMode, setTableViewMode] = useTableViewPreference('TaskPlanner/TableView-1');

  // Show Toast Helper
  const showToast = useCallback((msg, type = 'success') => {
    setToastMessage({ msg, type });
    setTimeout(() => setToastMessage(null), 3500);
  }, []);

  // Listen for browser popstate navigation
  useEffect(() => {
    const handlePopState = () => {
      const search = new URLSearchParams(window.location.search);
      const tabParam = search.get('tab');
      if (tabParam && ['dashboard', 'day', 'week', 'kanban', 'table', 'trash'].includes(tabParam)) {
        handleTabChange(tabParam);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [handleTabChange]);

  // Realtime Search Filter across Title, Description, Requester, Category, Time Slot, Priority, Status
  const filteredTasks = useMemo(() => {
    if (!searchQuery.trim()) return tasks;
    const q = searchQuery.toLowerCase().trim();
    return tasks.filter(t => {
      const titleMatch = (t.title || '').toLowerCase().includes(q);
      const descMatch = (t.description || '').toLowerCase().includes(q);
      const reqMatch = (t.requested_by_name || '').toLowerCase().includes(q);
      const catMatch = (t.category || '').toLowerCase().includes(q);
      const slotMatch = (t.time_slot_label || t.time_slot_start || '').toLowerCase().includes(q);
      const priorityMatch = (t.priority || '').toLowerCase().includes(q);
      const statusMatch = (t.status || '').toLowerCase().includes(q);
      return titleMatch || descMatch || reqMatch || catMatch || slotMatch || priorityMatch || statusMatch;
    });
  }, [tasks, searchQuery]);

  // WhatsApp Official style Tab Items
  const plannerTabs = useMemo(() => {
    const rawTabs = [
      { id: 'dashboard', label: 'Dashboard', icon: BarChart3 },
      { id: 'day', label: 'Day', icon: Clock },
      { id: 'week', label: 'Week', icon: Calendar },
      { id: 'kanban', label: 'Kanban', icon: Layers },
      { id: 'table', label: 'All Tasks', icon: List, count: filteredTasks.length > 0 ? filteredTasks.length : undefined },
      { id: 'trash', label: 'Trash', icon: Trash2, count: deletedTasks.length > 0 ? deletedTasks.length : undefined }
    ];
    return filterVisibleSubTabs(moduleAccess, userRole, 'task_planner', rawTabs);
  }, [filteredTasks.length, deletedTasks.length, moduleAccess, userRole]);

  useEffect(() => {
    if (plannerTabs.length > 0 && !plannerTabs.some(t => t.id === activeTab)) {
      handleTabChange(plannerTabs[0].id);
    }
  }, [plannerTabs, activeTab, handleTabChange]);

  // Initialize today's date in IST (skip if deep-link already applied a target date)
  useEffect(() => {
    async function initDate() {
      const today = await getTodayISTDate();
      if (deepLinkDateRef.current) return;
      setCurrentDate(today);
      setStartDate(today);
      setEndDate(today);
      setDatePreset('today');
    }
    initDate();
  }, []);

  // Opt-in notification deep-link auto-filter
  useEffect(() => {
    return subscribeModuleDeepLink('task_planner', (payload) => {
      if (!payload) return;
      if (payload.tab) handleTabChange(payload.tab);
      if (payload.date && /^\d{4}-\d{2}-\d{2}$/.test(String(payload.date))) {
        deepLinkDateRef.current = payload.date;
        setCurrentDate(payload.date);
        setStartDate(payload.date);
        setEndDate(payload.date);
        setDatePreset('custom');
      }
      if (payload.q !== undefined) {
        setSearchQuery(String(payload.q || ''));
      }
      if (payload.itemId) {
        pendingItemIdRef.current = String(payload.itemId);
      }
    });
  }, [handleTabChange]);

  useEffect(() => {
    const targetId = pendingItemIdRef.current;
    if (!targetId || !Array.isArray(tasks) || tasks.length === 0) return;
    const matched = tasks.find((t) => String(t.id) === targetId);
    if (matched) {
      pendingItemIdRef.current = '';
      setTaskToEdit(matched);
      setIsModalOpen(true);
    }
  }, [tasks]);

  const isWeekView = activeTab === 'week';

  // Load Tasks for Current Date / Range with LocalDB 0ms Instant Rendering + Delta Sync
  const loadTasks = useCallback(async (forceFullRefresh = false) => {
    if (!currentDate && !startDate && datePreset !== 'all') return;

    const isRange = Boolean(startDate && endDate && startDate !== endDate);
    let queryDate = null;
    let queryStartDate = null;
    let queryEndDate = null;

    if (datePreset === 'all') {
      queryDate = null;
      queryStartDate = null;
      queryEndDate = null;
    } else if (isRange) {
      queryStartDate = startDate;
      queryEndDate = endDate;
    } else if (isWeekView) {
      queryStartDate = getWeekStartDate(currentDate || startDate);
      queryEndDate = getWeekEndDate(currentDate || startDate);
    } else {
      queryDate = startDate || currentDate;
    }

    // Step 1: Instant 0ms Read from LocalDB Cache
    let lastSyncedAt = null;
    try {
      lastSyncedAt = forceFullRefresh ? null : await getLastSyncTimestamp(scopeKey);
      const cached = await getCachedTaskPlannerItems({
        tenantId: effectiveTenantId,
        scopeKey,
        employeeEmail: isMasterAdmin ? null : userEmail,
        date: queryDate,
        startDate: queryStartDate,
        endDate: queryEndDate,
        requesterFilter
      });

      if (lastSyncedAt || (cached && cached.length > 0)) {
        setTasks(cached || []);
        setLoading(false);
      }

      const cachedDel = await getCachedDeletedTasks({
        tenantId: effectiveTenantId,
        scopeKey,
        employeeEmail: isMasterAdmin ? null : userEmail
      });
      if (lastSyncedAt || (cachedDel && cachedDel.length > 0)) {
        setDeletedTasks(cachedDel || []);
      }
    } catch (cacheErr) {
      console.warn('LocalDB read notice:', cacheErr);
    }

    // If device is offline, skip network fetch and remain on LocalDB
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setSyncStatus('offline');
      setLoading(false);
      setRefreshing(false);
      return;
    }

    // Step 2: Background Delta Sync with Server
    try {
      setSyncStatus('syncing');

      const deltaRes = await syncTaskPlannerDelta({
        tenantId: effectiveTenantId,
        employeeEmail: isMasterAdmin ? null : userEmail,
        lastSyncedAt
      });

      if (deltaRes.success) {
        const isInitialSnapshot = !lastSyncedAt;
        await saveTaskPlannerItemsToCache(
          deltaRes.changes || [],
          scopeKey,
          deltaRes.serverTimestamp,
          isInitialSnapshot
        );

        // Always re-query LocalDB so current date/filter view reflects merged state (even if 0 items)
        const refreshed = await getCachedTaskPlannerItems({
          tenantId: effectiveTenantId,
          scopeKey,
          employeeEmail: isMasterAdmin ? null : userEmail,
          date: queryDate,
          startDate: queryStartDate,
          endDate: queryEndDate,
          requesterFilter
        });
        setTasks(refreshed || []);

        const refreshedDeleted = await getCachedDeletedTasks({
          tenantId: effectiveTenantId,
          scopeKey,
          employeeEmail: isMasterAdmin ? null : userEmail
        });
        setDeletedTasks(refreshedDeleted || []);

        setSyncStatus('synced');
        const nowIST = new Date().toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });
        setLastSyncTime(nowIST);
      } else {
        // Fallback to full fetch if delta failed
        const res = await getTaskPlannerItems({
          tenantId: effectiveTenantId,
          employeeEmail: isMasterAdmin ? null : userEmail,
          date: queryDate,
          startDate: queryStartDate,
          endDate: queryEndDate,
          requesterFilter
        });
        if (res.success) {
          setTasks(res.data || []);
          await saveTaskPlannerItemsToCache(res.data || [], scopeKey, new Date().toISOString());
          setSyncStatus('synced');
        } else {
          showToast(res.error || 'Failed to sync planned tasks', 'error');
        }
      }
    } catch (err) {
      console.warn('Network sync interrupted, continuing on LocalDB:', err);
      setSyncStatus('offline');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [currentDate, startDate, endDate, datePreset, effectiveTenantId, userEmail, isWeekView, isMasterAdmin, requesterFilter, scopeKey, showToast]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) loadTasks();
    });
    return () => { cancelled = true; };
  }, [loadTasks]);

  // Load Aggregated Pending Backlog (Delegations & Checklists)
  const loadBacklog = useCallback(async () => {
    if (!userEmail) return;
    setLoadingBacklog(true);
    try {
      const res = await getAggregatedPendingSources({
        tenantId: effectiveTenantId,
        employeeEmail: userEmail,
        date: currentDate
      });
      if (res.success) {
        setBacklogSources({
          delegations: res.delegations || [],
          checklists: res.checklists || []
        });
      }
    } catch (err) {
      console.error('Error loading backlog:', err);
    } finally {
      setLoadingBacklog(false);
    }
  }, [effectiveTenantId, userEmail, currentDate]);

  useEffect(() => {
    if (!showBacklog) return;
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) loadBacklog();
    });
    return () => { cancelled = true; };
  }, [showBacklog, loadBacklog]);

  // Load Deleted Tasks (Trash Bin) with LocalDB Instant Rendering
  const loadDeletedTasks = useCallback(async () => {
    // Step 1: Instant read from LocalDB
    try {
      const cached = await getCachedDeletedTasks({
        tenantId: effectiveTenantId,
        scopeKey,
        employeeEmail: isMasterAdmin ? null : userEmail
      });
      setDeletedTasks(cached || []);
      setLoadingDeleted(false);
    } catch (e) {
      console.warn('LocalDB deleted tasks read notice:', e);
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setLoadingDeleted(false);
      return;
    }

    try {
      const res = await getDeletedTaskPlannerItems({
        tenantId: effectiveTenantId,
        employeeEmail: isMasterAdmin ? null : userEmail
      });
      if (res.success) {
        setDeletedTasks(res.data || []);
        await saveTaskPlannerItemsToCache(res.data || [], scopeKey);
      }
    } catch (err) {
      console.error('Error loading deleted tasks:', err);
    } finally {
      setLoadingDeleted(false);
    }
  }, [effectiveTenantId, isMasterAdmin, userEmail, scopeKey]);

  useEffect(() => {
    if (activeTab !== 'trash') return;
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) loadDeletedTasks();
    });
    return () => { cancelled = true; };
  }, [activeTab, loadDeletedTasks]);

  // Network State & Auto-Sync Listener
  useEffect(() => {
    const handleOnline = async () => {
      setIsOnline(true);
      setSyncStatus('syncing');
      try {
        await syncPendingQueue();
        await loadTasks(true);
        await loadDeletedTasks();
        setSyncStatus('synced');
        showToast('Online! LocalDB synced with server.');
      } catch (err) {
        console.error('Online sync error:', err);
        setSyncStatus('synced');
      }
    };

    const handleOffline = () => {
      setIsOnline(false);
      setSyncStatus('offline');
      showToast('Network disconnected. Operating on LocalDB.', 'warning');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [loadTasks, loadDeletedTasks, showToast]);

  // Handle Quick Date Presets from DateRangePicker
  const handleDatePresetChange = ({ preset, startDate: sDate, endDate: eDate }) => {
    setDatePreset(preset);
    setStartDate(sDate);
    setEndDate(eDate);
    if (sDate) {
      setCurrentDate(sDate);
    }
  };

  // Date Navigation Controls (IST)
  const handlePrevDay = () => {
    const base = currentDate || startDate || new Date().toISOString().split('T')[0];
    const d = new Date(base + 'T00:00:00+05:30');
    d.setDate(d.getDate() - 1);
    const newDate = d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    setCurrentDate(newDate);
    setStartDate(newDate);
    setEndDate(newDate);
    setDatePreset('custom');
  };

  const handleNextDay = () => {
    const base = currentDate || startDate || new Date().toISOString().split('T')[0];
    const d = new Date(base + 'T00:00:00+05:30');
    d.setDate(d.getDate() + 1);
    const newDate = d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    setCurrentDate(newDate);
    setStartDate(newDate);
    setEndDate(newDate);
    setDatePreset('custom');
  };

  const handleToday = async () => {
    const today = await getTodayISTDate();
    setCurrentDate(today);
    setStartDate(today);
    setEndDate(today);
    setDatePreset('today');
  };

  // Task Action Handlers (Optimistic LocalDB + Offline Sync Queue)
  const handleSaveTask = async (formData, editId) => {
    const isOnlineNow = typeof navigator !== 'undefined' ? navigator.onLine : true;

    if (editId) {
      // 1. Optimistic LocalDB & State Update (0ms)
      const existing = tasks.find(t => t.id === editId) || {};
      const localUpdated = { ...existing, ...formData, id: editId, tenant_id: effectiveTenantId, updated_at: new Date().toISOString() };
      await optimisticSaveTaskLocally(localUpdated, scopeKey);
      setTasks(prev => prev.map(t => t.id === editId ? { ...t, ...formData } : t));

      if (isOnlineNow) {
        try {
          const res = await updateTaskPlannerItem(editId, formData, effectiveTenantId);
          if (res.success) {
            if (res.data) await optimisticSaveTaskLocally(res.data, scopeKey);
            showToast('Task updated successfully!');
            loadTasks();
          } else {
            throw new Error(res.error || 'Failed to update task');
          }
        } catch (err) {
          await enqueueOfflineAction('update', 'task_planner_update', { id: editId, updates: formData, tenantId: effectiveTenantId });
          showToast('Updated locally (queued for sync)', 'warning');
        }
      } else {
        await enqueueOfflineAction('update', 'task_planner_update', { id: editId, updates: formData, tenantId: effectiveTenantId });
        showToast('Updated locally (offline queued)');
      }
    } else {
      // 1. Generate local UUID and optimistic save
      const newId = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `task_${Date.now()}`;
      const localNew = {
        ...formData,
        id: newId,
        tenant_id: effectiveTenantId,
        status: formData.status || 'PLANNED',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        __offline_pending: true
      };

      await optimisticSaveTaskLocally(localNew, scopeKey);
      setTasks(prev => [...prev, localNew]);

      if (isOnlineNow) {
        try {
          const res = await createTaskPlannerItem({ ...formData, id: newId, tenant_id: effectiveTenantId }, effectiveTenantId);
          if (res.success) {
            if (res.data) await replaceLocalTaskId(newId, res.data, scopeKey);
            showToast('Task added to plan!');
            loadTasks();
          } else {
            throw new Error(res.error || 'Failed to add task');
          }
        } catch (err) {
          await enqueueOfflineAction('create', 'task_planner_create', { ...formData, id: newId, tenant_id: effectiveTenantId, __scopeKey: scopeKey });
          showToast('Saved locally (queued for sync)', 'warning');
        }
      } else {
        await enqueueOfflineAction('create', 'task_planner_create', { ...formData, id: newId, tenant_id: effectiveTenantId, __scopeKey: scopeKey });
        showToast('Saved locally (offline queued)');
      }
    }
  };

  const handleStatusChange = async (taskId, newStatus) => {
    // 1. Optimistic LocalDB & State update (0ms)
    setTasks(prev => prev.map(t => t.id === taskId ? { ...t, status: newStatus } : t));
    await optimisticUpdateStatusLocally(taskId, newStatus, '', null);
    showToast(`Task marked as ${newStatus.toLowerCase()}`);

    const isOnlineNow = typeof navigator !== 'undefined' ? navigator.onLine : true;
    if (isOnlineNow) {
      try {
        const res = await updateTaskPlannerStatus(taskId, newStatus, '', null, effectiveTenantId);
        if (!res?.success) {
          await enqueueOfflineAction('update', 'task_planner_status', { id: taskId, status: newStatus, tenantId: effectiveTenantId });
        }
      } catch (err) {
        await enqueueOfflineAction('update', 'task_planner_status', { id: taskId, status: newStatus, tenantId: effectiveTenantId });
      }
    } else {
      await enqueueOfflineAction('update', 'task_planner_status', { id: taskId, status: newStatus, tenantId: effectiveTenantId });
    }
  };

  const handleCarryForward = async (taskId) => {
    const d = new Date((currentDate || new Date().toISOString().split('T')[0]) + 'T00:00:00+05:30');
    d.setDate(d.getDate() + 1);
    const tomorrowIST = d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

    // 1. Optimistic LocalDB & State update (0ms)
    await optimisticCarryForwardLocally(taskId, tomorrowIST);
    setTasks(prev => prev.map(t => t.id === taskId ? {
      ...t,
      planned_date: tomorrowIST,
      status: 'CARRIED_FORWARD',
      carry_forward_count: (t.carry_forward_count || 0) + 1
    } : t));
    showToast(`Task carried forward to ${tomorrowIST}!`);

    const isOnlineNow = typeof navigator !== 'undefined' ? navigator.onLine : true;
    if (isOnlineNow) {
      try {
        const res = await carryForwardTask(taskId, tomorrowIST, effectiveTenantId);
        if (res?.success) loadTasks();
        else {
          await enqueueOfflineAction('update', 'task_planner_carry', { id: taskId, targetDate: tomorrowIST, tenantId: effectiveTenantId });
        }
      } catch (err) {
        await enqueueOfflineAction('update', 'task_planner_carry', { id: taskId, targetDate: tomorrowIST, tenantId: effectiveTenantId });
      }
    } else {
      await enqueueOfflineAction('update', 'task_planner_carry', { id: taskId, targetDate: tomorrowIST, tenantId: effectiveTenantId });
    }
  };

  const handleDeleteTask = (taskId) => {
    const task = tasks.find(t => t.id === taskId) || { id: taskId, title: 'Planned Task' };
    setTaskToDelete(task);
  };

  const handleConfirmDelete = async () => {
    if (!taskToDelete) return;
    setIsDeleting(true);
    const targetId = taskToDelete.id;

    // 1. Optimistic LocalDB & State update (0ms)
    await optimisticSoftDeleteLocally(targetId);
    setTasks(prev => prev.filter(t => t.id !== targetId));
    setDeletedTasks(prev => [{ ...taskToDelete, status: 'CANCELLED', updated_at: new Date().toISOString() }, ...prev]);
    showToast('Task moved to Trash');
    setTaskToDelete(null);

    const isOnlineNow = typeof navigator !== 'undefined' ? navigator.onLine : true;
    try {
      if (isOnlineNow) {
        const res = await deleteTaskPlannerItem(targetId, effectiveTenantId);
        if (!res?.success) {
          await enqueueOfflineAction('delete', 'task_planner_delete', { id: targetId, tenantId: effectiveTenantId });
        }
      } else {
        await enqueueOfflineAction('delete', 'task_planner_delete', { id: targetId, tenantId: effectiveTenantId });
      }
    } catch (err) {
      console.warn('Soft delete queued offline:', err);
      await enqueueOfflineAction('delete', 'task_planner_delete', { id: targetId, tenantId: effectiveTenantId });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleRestoreTask = async (taskId) => {
    const task = deletedTasks.find(t => t.id === taskId);

    // 1. Optimistic LocalDB & State update (0ms)
    await optimisticRestoreLocally(taskId);
    setDeletedTasks(prev => prev.filter(t => t.id !== taskId));
    if (task) {
      setTasks(prev => [...prev, { ...task, status: 'PLANNED', updated_at: new Date().toISOString() }]);
    }
    showToast('Task restored to planned schedule!');

    const isOnlineNow = typeof navigator !== 'undefined' ? navigator.onLine : true;
    if (isOnlineNow) {
      try {
        const res = await restoreTaskPlannerItem(taskId, effectiveTenantId);
        if (!res?.success) {
          await enqueueOfflineAction('update', 'task_planner_restore', { id: taskId, tenantId: effectiveTenantId });
        }
      } catch (err) {
        await enqueueOfflineAction('update', 'task_planner_restore', { id: taskId, tenantId: effectiveTenantId });
      }
    } else {
      await enqueueOfflineAction('update', 'task_planner_restore', { id: taskId, tenantId: effectiveTenantId });
    }
  };

  const handlePermanentDeleteTask = async (taskId) => {
    // 1. Optimistic LocalDB & State update (0ms)
    await optimisticPermanentDeleteLocally(taskId);
    setDeletedTasks(prev => prev.filter(t => t.id !== taskId));
    showToast('Task permanently deleted from database');

    const isOnlineNow = typeof navigator !== 'undefined' ? navigator.onLine : true;
    if (isOnlineNow) {
      try {
        const res = await permanentDeleteTaskPlannerItem(taskId, effectiveTenantId);
        if (!res?.success) {
          await enqueueOfflineAction('delete', 'task_planner_permanent_delete', { id: taskId, tenantId: effectiveTenantId });
        }
      } catch (err) {
        await enqueueOfflineAction('delete', 'task_planner_permanent_delete', { id: taskId, tenantId: effectiveTenantId });
      }
    } else {
      await enqueueOfflineAction('delete', 'task_planner_permanent_delete', { id: taskId, tenantId: effectiveTenantId });
    }
  };

  const handleUpdateActualTime = async (taskId, minutes) => {
    const existing = tasks.find(t => t.id === taskId);
    setTasks(prev => prev.map(t => t.id === taskId ? { ...t, actual_minutes: minutes } : t));
    if (existing) {
      await optimisticSaveTaskLocally({ ...existing, actual_minutes: minutes, updated_at: new Date().toISOString() }, scopeKey);
    }
    try {
      await updateTaskPlannerItem(taskId, { actual_minutes: minutes }, effectiveTenantId);
    } catch (err) {
      console.error('Error updating actual time:', err);
      await enqueueOfflineAction('update', 'task_planner_update', { id: taskId, updates: { actual_minutes: minutes }, tenantId: effectiveTenantId });
    }
  };

  // Import from Backlog directly to Today's Plan
  const handleImportDelegation = async (del) => {
    const itemData = {
      title: del.title,
      description: del.description || `Delegated by ${del.delegated_by_name} (Deadline: ${new Date(del.deadline).toLocaleDateString('en-IN')})`,
      source_type: 'DELEGATION',
      source_ref_id: del.id,
      planned_date: currentDate,
      priority: isHighDelegationPriority(del.priority) ? 'URGENT_IMPORTANT' : 'IMPORTANT_NOT_URGENT',
      estimated_minutes: 45,
      employee_name: userName,
      employee_email: userEmail,
      branch_code: 'All'
    };

    const res = await createTaskPlannerItem(itemData, effectiveTenantId);
    if (res.success) {
      if (res.data) await optimisticSaveTaskLocally(res.data, scopeKey);
      showToast(`Delegation "${del.title}" added to today's plan!`);
      loadTasks();
      loadBacklog();
    }
  };

  const handleImportChecklist = async (chk) => {
    const itemData = {
      title: `📋 ${chk.title} (${chk.frequency})`,
      description: `Daily checklist slot due at ${chk.due_time || '18:00'}`,
      source_type: 'CHECKLIST',
      source_ref_id: chk.id,
      planned_date: currentDate,
      time_slot_start: chk.due_time ? chk.due_time.slice(0, 5) : '10:00',
      priority: 'IMPORTANT_NOT_URGENT',
      estimated_minutes: 20,
      employee_name: userName,
      employee_email: userEmail,
      branch_code: 'All'
    };

    const res = await createTaskPlannerItem(itemData, effectiveTenantId);
    if (res.success) {
      if (res.data) await optimisticSaveTaskLocally(res.data, scopeKey);
      showToast(`Checklist "${chk.title}" scheduled in today's plan!`);
      loadTasks();
      loadBacklog();
    }
  };

  // KPI Metrics Calculation (Reflecting search filtered view)
  const kpis = useMemo(() => {
    const total = filteredTasks.length;
    const completed = filteredTasks.filter(t => t.status === 'COMPLETED').length;
    const inProgress = filteredTasks.filter(t => t.status === 'IN_PROGRESS').length;
    const carried = filteredTasks.filter(t => t.status === 'CARRIED_FORWARD').length;
    const planned = filteredTasks.filter(t => t.status === 'PLANNED').length;

    const totalEstHours = (filteredTasks.reduce((sum, t) => sum + (t.estimated_minutes || 0), 0) / 60).toFixed(1);
    const score = total > 0 ? Math.round((completed / total) * 100) : 0;

    return { total, completed, inProgress, carried, planned, totalEstHours, score };
  }, [filteredTasks]);

  const totalBacklogCount = (backlogSources.delegations?.length || 0) + (backlogSources.checklists?.length || 0);

  return (
    <div className={styles.planner} data-spc-module-theme>
      {/* Toast Notification */}
      {toastMessage && (
        <div
          className={`fixed top-3 left-3 right-3 md:left-auto md:top-5 md:right-5 z-[10000] px-4 py-2.5 rounded-xl text-white font-semibold text-[13.5px] shadow-xl flex items-center gap-2 ${
            toastMessage.type === 'error' ? 'bg-[var(--task-action-danger)]' : 'bg-[var(--task-action-success)]'
          }`}
        >
          {toastMessage.type === 'error' ? <AlertCircle size={18} /> : <CheckCircle2 size={18} />}
          <span>{toastMessage.msg}</span>
        </div>
      )}

      {/* Unified Compact Header + Filter Card (Complaint Management style) */}
      <div className="crm-saas-card px-2.5 py-1.5 flex flex-col gap-1.5">
        <div data-tools className="flex items-center justify-between flex-wrap gap-2">
          {/* Left: Title + IST badge + inline compact KPI strip */}
          <div className="flex items-center gap-2 flex-wrap min-w-0">
            <div className="flex items-center gap-2 shrink-0">
              <div className="w-7 h-7 rounded-lg bg-[var(--task-action)] text-white flex items-center justify-center shrink-0 shadow-xs">
                <CalendarCheck size={15} />
              </div>
              <h2 className="m-0 text-[15px] font-bold tracking-tight text-ink whitespace-nowrap">
                Task Planner
              </h2>
              <span className="text-[10.5px] font-semibold px-1.5 py-0.5 rounded-full bg-[var(--task-accent-bg)] text-[var(--task-accent)] tabular-nums">
                IST
              </span>
            </div>

            {activeTab !== 'dashboard' && activeTab !== 'trash' && (
              <div className="flex items-center flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar max-w-full w-full md:w-auto md:flex-wrap gap-1.5 md:pl-2 md:border-0 md:border-l md:border-solid md:border-line text-xs md:text-[11.5px] tabular-nums">
                <span className="shrink-0 whitespace-nowrap px-2 py-0.5 rounded-md bg-raised border border-solid border-line text-muted font-medium">
                  Planned: <strong className="text-ink">{kpis.total}</strong> <span className="text-[10.5px]">({kpis.totalEstHours}h)</span>
                </span>
                <span className="shrink-0 whitespace-nowrap px-2 py-0.5 rounded-md bg-[var(--task-success-bg)] border border-solid border-[var(--task-success-border)] text-[var(--task-success)] font-semibold">
                  Done: {kpis.completed}
                </span>
                <span className="shrink-0 whitespace-nowrap px-2 py-0.5 rounded-md bg-[var(--task-warning-bg)] border border-solid border-[var(--task-warning-border)] text-[var(--task-warning)] font-semibold">
                  Active: {kpis.inProgress}
                </span>
                <span className="shrink-0 whitespace-nowrap px-2 py-0.5 rounded-md bg-[var(--task-violet-bg)] border border-solid border-[var(--task-violet-border)] text-[var(--task-violet)] font-semibold">
                  Carried: {kpis.carried}
                </span>
                <span className="shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[var(--task-accent-bg)] border border-solid border-[var(--task-accent-border)] text-[var(--task-accent)] font-semibold">
                  <span>Score: {kpis.score}%</span>
                  <span className="w-12 h-1.5 bg-[var(--task-track)] rounded-full overflow-hidden inline-flex">
                    <span
                      style={{ width: `${kpis.score}%` }}
                      className={`h-full transition-all duration-300 ${
                        kpis.score >= 80
                          ? 'bg-[var(--task-success)]'
                          : (kpis.score >= 50 ? 'bg-[var(--task-info)]' : 'bg-[var(--task-warning)]')
                      }`}
                    />
                  </span>
                </span>
              </div>
            )}
          </div>

          {/* Right: Action Buttons */}
          <div className="flex items-center gap-1.5 flex-wrap w-full md:w-auto md:shrink-0">
            <button
              type="button"
              onClick={() => {
                setShowBacklog(!showBacklog);
                if (!showBacklog) loadBacklog();
              }}
              className={`px-2.5 py-1 rounded-lg border border-solid text-xs font-semibold cursor-pointer flex items-center gap-1.5 shadow-xs transition ${
                showBacklog
                  ? 'border-[var(--task-info-border)] bg-[var(--task-info-bg)] text-[var(--task-info)]'
                  : 'border-line bg-surface text-ink hover:bg-raised'
              }`}
            >
              <Inbox size={13} />
              <span>Backlog</span>
              {totalBacklogCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-[var(--task-action-danger)] text-white text-[10.5px] font-bold tabular-nums leading-none">
                  {totalBacklogCount}
                </span>
              )}
            </button>

            <div
              title={syncStatus === 'offline' ? 'Operating in offline mode (LocalDB active)' : `Delta synced at ${lastSyncTime || 'just now'}`}
              className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-1 rounded-lg border border-solid tabular-nums transition ${
                syncStatus === 'offline'
                  ? 'border-[var(--task-warning-border)] bg-[var(--task-warning-bg)] text-[var(--task-warning)]'
                  : syncStatus === 'syncing'
                    ? 'border-[var(--task-accent-border)] bg-[var(--task-accent-bg)] text-[var(--task-accent)]'
                    : 'border-[var(--task-success-border)] bg-[var(--task-success-bg)] text-[var(--task-success)]'
              }`}
            >
              {syncStatus === 'syncing' ? (
                <>
                  <RefreshCw size={11} className="animate-spin" />
                  <span>Syncing...</span>
                </>
              ) : syncStatus === 'offline' ? (
                <>
                  <WifiOff size={11} />
                  <span>Offline</span>
                </>
              ) : (
                <>
                  <ShieldCheck size={12} />
                  <span>Synced {lastSyncTime ? `(${lastSyncTime})` : ''}</span>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => { setRefreshing(true); loadTasks(true); }}
              disabled={refreshing}
              title="Force Delta Sync & Refresh"
              className="p-1.5 rounded-lg border border-solid border-line bg-transparent text-muted hover:text-ink hover:bg-raised cursor-pointer disabled:opacity-60 transition"
            >
              <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} />
            </button>

            <button
              type="button"
              onClick={() => {
                setTaskToEdit(null);
                setModalInitialSlot('');
                setIsModalOpen(true);
              }}
              className="px-3 py-1 rounded-lg border-0 bg-[var(--task-action)] text-white text-xs font-semibold cursor-pointer flex items-center gap-1 shadow-xs hover:opacity-95 transition"
            >
              <Plus size={14} /> Schedule Task
            </button>
          </div>
        </div>

        {/* Mobile-only tabs (desktop already has all 6 sub-pages in the left sidebar) */}
        <div className="min-w-0 w-full md:hidden pt-1 border-0 border-t border-solid border-line">
          <CRMTabs
            id="task-planner-tabs"
            label="Task Planner Views"
            items={plannerTabs}
            value={activeTab}
            onChange={handleTabChange}
            className="no-scrollbar max-md:flex-nowrap! max-md:overflow-x-auto! max-md:justify-start! max-md:[&_[role=tab]]:shrink-0! max-md:[&_[role=tab]]:flex-none!"
          />
        </div>

        {activeTab !== 'trash' && (
          <UniversalFilterBar
            variant="embedded"
            className="pt-1 border-0 border-t border-solid border-line"
            searchValue={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder="Search tasks, slot..."
            searchAriaLabel="Search planned tasks"
            filterSheetTitle="Task Planner Filters"
            activeFilterCount={
              (requesterFilter !== 'ALL' ? 1 : 0) +
              (datePreset !== 'today' && datePreset !== 'all' ? 1 : 0) +
              (activeTab === 'table' && tableStatusFilter !== 'ALL' ? 1 : 0) +
              (activeTab === 'table' && tablePriorityFilter !== 'ALL' ? 1 : 0)
            }
            onReset={() => {
              setSearchQuery('');
              setRequesterFilter('ALL');
              setTableStatusFilter('ALL');
              setTablePriorityFilter('ALL');
              handleDatePresetChange({ preset: 'today', startDate: '', endDate: '' });
            }}
            filters={
              <>
                <div className="inline-flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={handlePrevDay}
                    title="Previous Day"
                    aria-label="Previous Day"
                    className="h-9 w-8 rounded-lg border border-solid border-line bg-surface cursor-pointer text-muted hover:text-ink hover:bg-raised inline-flex items-center justify-center transition"
                  >
                    <ChevronLeft size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={handleNextDay}
                    title="Next Day"
                    aria-label="Next Day"
                    className="h-9 w-8 rounded-lg border border-solid border-line bg-surface cursor-pointer text-muted hover:text-ink hover:bg-raised inline-flex items-center justify-center transition"
                  >
                    <ChevronRight size={14} />
                  </button>
                </div>

                <DateRangePicker
                  preset={datePreset}
                  startDate={startDate}
                  endDate={endDate}
                  allowAllTime={true}
                  title="Filter Tasks by Date Preset (IST)"
                  onChange={handleDatePresetChange}
                  style={{
                    height: '36px',
                    padding: '0 0.65rem',
                    fontSize: '0.8125rem',
                    fontWeight: 600,
                    borderRadius: '8px'
                  }}
                />

                <select
                  aria-label="Task initiator filter"
                  value={requesterFilter}
                  onChange={(e) => setRequesterFilter(e.target.value)}
                  title="Filter by Task Initiator"
                  className={`${UFB_SELECT_CLASS} font-semibold ${
                    requesterFilter !== 'ALL'
                      ? 'border-[var(--task-success-border)] bg-[var(--task-success-bg)] text-[var(--task-success)]'
                      : ''
                  }`}
                >
                  <option value="ALL">👤 All Tasks</option>
                  <option value="SELF">🙋 My Own</option>
                  <option value="OTHERS">👥 Inward</option>
                </select>

                {activeTab === 'table' && (
                  <>
                    <select
                      aria-label="Filter by task status"
                      value={tableStatusFilter}
                      onChange={(e) => setTableStatusFilter(e.target.value)}
                      className={UFB_SELECT_CLASS}
                    >
                      <option value="ALL">All Statuses</option>
                      <option value="PLANNED">Planned</option>
                      <option value="IN_PROGRESS">In Progress</option>
                      <option value="COMPLETED">Completed</option>
                      <option value="CARRIED_FORWARD">Carried Forward</option>
                    </select>

                    <select
                      aria-label="Filter by task priority"
                      value={tablePriorityFilter}
                      onChange={(e) => setTablePriorityFilter(e.target.value)}
                      className={UFB_SELECT_CLASS}
                    >
                      <option value="ALL">All Priorities</option>
                      <option value="URGENT_IMPORTANT">Urgent &amp; Important</option>
                      <option value="IMPORTANT_NOT_URGENT">Important</option>
                      <option value="URGENT_NOT_IMPORTANT">Urgent (Delegate)</option>
                      <option value="LOW">Low Priority</option>
                    </select>
                  </>
                )}
              </>
            }
            actions={activeTab === 'table' ? (
              <TableViewToggle view={tableViewMode} onChange={setTableViewMode} />
            ) : null}
          />
        )}
      </div>

      {/* Main Content Layout (Views + Collapsible Backlog Drawer) */}
      <div className="flex gap-2.5 items-start flex-col lg:flex-row">
        {/* Views Canvas */}
        <div className="flex-1 min-w-0 w-full">
          {loading ? (
            <div className="text-center py-16 px-4 text-muted text-sm">
              <RefreshCw size={24} className="animate-spin mx-auto mb-2" />
              <div>Loading planned schedule...</div>
            </div>
          ) : (
            <>
              {activeTab === 'dashboard' && (
                <TaskPlannerDashboardView
                  tasks={filteredTasks}
                  dateLabel={datePreset === 'all' ? 'All Time' : (startDate && endDate && startDate !== endDate ? `${startDate} to ${endDate}` : currentDate)}
                  onTabChange={handleTabChange}
                  onRefresh={() => loadTasks(true)}
                />
              )}

              {activeTab === 'day' && (
                <DayTimeBlockView
                  tasks={filteredTasks}
                  currentDate={currentDate}
                  onStatusChange={handleStatusChange}
                  onCarryForward={handleCarryForward}
                  onEditTask={(t) => { setTaskToEdit(t); setIsModalOpen(true); }}
                  onDeleteTask={handleDeleteTask}
                  onAddSlotTask={(slot) => { setTaskToEdit(null); setModalInitialSlot(slot); setIsModalOpen(true); }}
                  onUpdateActualTime={handleUpdateActualTime}
                />
              )}

              {activeTab === 'week' && (
                <CalendarMatrixView
                  tasks={filteredTasks}
                  currentDate={currentDate}
                  onSelectDate={(d) => { setCurrentDate(d); setStartDate(d); setEndDate(d); setDatePreset('custom'); handleTabChange('day'); }}
                  onAddTaskOnDate={(d) => { setCurrentDate(d); setStartDate(d); setEndDate(d); setTaskToEdit(null); setIsModalOpen(true); }}
                  onStatusChange={handleStatusChange}
                />
              )}

              {activeTab === 'kanban' && (
                <KanbanPlannerView
                  tasks={filteredTasks}
                  onStatusChange={handleStatusChange}
                  onCarryForward={handleCarryForward}
                  onEditTask={(t) => { setTaskToEdit(t); setIsModalOpen(true); }}
                  onDeleteTask={handleDeleteTask}
                  onAddTask={() => { setTaskToEdit(null); setIsModalOpen(true); }}
                />
              )}

              {activeTab === 'table' && (
                <TaskPlannerTableView
                  tasks={filteredTasks}
                  onStatusChange={handleStatusChange}
                  onCarryForward={handleCarryForward}
                  onEditTask={(t) => { setTaskToEdit(t); setIsModalOpen(true); }}
                  onDeleteTask={handleDeleteTask}
                  statusFilter={tableStatusFilter}
                  priorityFilter={tablePriorityFilter}
                  hideToolbar={true}
                  view={tableViewMode}
                />
              )}

              {activeTab === 'trash' && (
                <DeletedTasksView
                  deletedTasks={deletedTasks}
                  loading={loadingDeleted}
                  onRestoreTask={handleRestoreTask}
                  onPermanentDeleteTask={handlePermanentDeleteTask}
                  onRefresh={loadDeletedTasks}
                />
              )}
            </>
          )}
        </div>

        {/* Collapsible Backlog Sidebar Drawer */}
        {showBacklog && (
          <div className="crm-saas-card w-full lg:w-[320px] shrink-0 p-2.5 md:p-3.5 flex flex-col gap-3 max-h-[calc(100vh-160px)] overflow-y-auto">
            <div className="flex items-center justify-between border-0 border-b border-solid border-line pb-2.5">
              <div className="flex items-center gap-2">
                <Inbox size={18} className="text-[var(--task-info)] shrink-0" />
                <h4 className="m-0 text-[15px] font-semibold text-ink">Backlog &amp; External Tasks</h4>
              </div>
              <button
                type="button"
                onClick={() => setShowBacklog(false)}
                className="bg-transparent border-0 cursor-pointer text-muted hover:text-ink p-1 rounded-md transition"
              >
                <X size={18} />
              </button>
            </div>

            {loadingBacklog ? (
              <div className="text-center py-8 text-muted text-sm">
                Scanning delegations &amp; checklists...
              </div>
            ) : (
              <>
                {/* Pending Delegations */}
                <div>
                  <div className="text-xs font-semibold text-muted mb-2 flex justify-between tabular-nums">
                    <span>🎯 Delegations To Me</span>
                    <span>({backlogSources.delegations.length})</span>
                  </div>

                  {backlogSources.delegations.length === 0 ? (
                    <div className="text-xs text-muted italic py-1.5">
                      No pending delegated tasks
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {backlogSources.delegations.map(del => (
                        <div
                          key={del.id}
                          className="p-2.5 rounded-xl border border-solid border-line bg-raised text-xs flex flex-col gap-1"
                        >
                          <div className="font-semibold text-ink">{del.title}</div>
                          <div className="text-[11px] text-muted tabular-nums">
                            By: {del.delegated_by_name} • Due: {new Date(del.deadline).toLocaleDateString('en-IN')}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleImportDelegation(del)}
                            className="mt-1 px-2 py-1 rounded-md border border-solid border-[var(--task-info-border)] bg-[var(--task-info-bg)] text-[var(--task-info)] text-xs font-semibold cursor-pointer flex items-center justify-center gap-1 hover:opacity-85 transition"
                          >
                            <Plus size={11} /> Plan for Today
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Active Checklists */}
                <div className="mt-2 border-0 border-t border-solid border-line pt-3">
                  <div className="text-xs font-semibold text-muted mb-2 flex justify-between tabular-nums">
                    <span>📋 Daily Checklists</span>
                    <span>({backlogSources.checklists.length})</span>
                  </div>

                  {backlogSources.checklists.length === 0 ? (
                    <div className="text-xs text-muted italic py-1.5">
                      No checklists assigned
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {backlogSources.checklists.map(chk => (
                        <div
                          key={chk.id}
                          className="p-2.5 rounded-xl border border-solid border-line bg-raised text-xs flex flex-col gap-1"
                        >
                          <div className="font-semibold text-ink">{chk.title}</div>
                          <div className="text-[11px] text-muted tabular-nums">
                            Frequency: {chk.frequency} • Due: {chk.due_time || '18:00'}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleImportChecklist(chk)}
                            className="mt-1 px-2 py-1 rounded-md border border-solid border-[var(--task-success-border)] bg-[var(--task-success-bg)] text-[var(--task-success)] text-xs font-semibold cursor-pointer flex items-center justify-center gap-1 hover:opacity-85 transition"
                          >
                            <Plus size={11} /> Schedule Checklist
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* Quick Task Creation & Edit Modal */}
      <QuickTaskModal
        plannerView
        isOpen={isModalOpen}
        onClose={() => { setIsModalOpen(false); setTaskToEdit(null); }}
        onSave={handleSaveTask}
        taskToEdit={taskToEdit}
        initialDate={currentDate}
        initialSlot={modalInitialSlot}
        employeeName={userName}
        employeeEmail={userEmail}
        tenantId={effectiveTenantId}
        userCompany={userCompany}
      />

      {/* Centered Modern Task Delete Confirmation Modal */}
      {taskToDelete && (
        <div
          className="crm-saas-modal-backdrop z-[10000]"
          onClick={() => !isDeleting && setTaskToDelete(null)}
        >
          <div
            className="crm-saas-modal w-full max-w-[430px] p-4 md:p-6 text-center flex flex-col items-center"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Danger Warning Badge */}
            <div className="w-12 h-12 rounded-full bg-[var(--task-danger-bg)] text-[var(--task-danger)] flex items-center justify-center mb-4">
              <Trash2 size={24} />
            </div>

            <h3 className="text-lg font-bold m-0 mb-1.5 text-ink">
              Remove Planned Task?
            </h3>

            <p className="text-[13.5px] text-muted m-0 mb-4 leading-relaxed">
              Are you sure you want to remove this task from your schedule? This action cannot be undone.
            </p>

            {/* Task Title Preview Card */}
            {taskToDelete.title && (
              <div className="w-full bg-raised border border-solid border-line rounded-xl px-3.5 py-2.5 mb-5 text-left flex items-center gap-2">
                <span className="text-[13px] font-semibold text-ink truncate">
                  {taskToDelete.title}
                </span>
              </div>
            )}

            {/* Action Buttons: Cancel & Delete */}
            <div className="flex items-center justify-end gap-2.5 w-full">
              <button
                type="button"
                onClick={() => setTaskToDelete(null)}
                disabled={isDeleting}
                className="crm-saas-btn-secondary border border-solid flex-1 py-2.5 px-4 text-[13.5px] cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={isDeleting}
                className="flex-1 py-2.5 px-4 rounded-xl border-0 bg-[var(--task-action-danger)] text-white text-[13.5px] font-semibold cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 flex items-center justify-center gap-1.5 shadow-sm hover:opacity-90 transition"
              >
                {isDeleting ? (
                  <>
                    <RefreshCw size={14} className="animate-spin" />
                    Removing...
                  </>
                ) : (
                  <>
                    <Trash2 size={14} />
                    Delete Task
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Helpers for Week Matrix calculation
function getWeekStartDate(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr + 'T00:00:00+05:30');
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  const monday = new Date(d.setDate(diff));
  return monday.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

function getWeekEndDate(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr + 'T00:00:00+05:30');
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1) + 6;
  const sunday = new Date(d.setDate(diff));
  return sunday.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}
