'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef, useSyncExternalStore } from 'react';
import {
  Plus,
  Search,
  Calendar,
  User,
  Clock,
  ArrowLeft,
  Send,
  RefreshCw,
  Edit3,
  Eye,
  X,
  Filter,
  Layers,
  Phone,
  MapPin,
  Settings,
  FileSpreadsheet,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { ExecutiveKpiCard } from '@/components/common/ExecutiveKpiCard';
import { createFieldTask, updateFieldTask } from '@/app/actions/fieldTasks';
import { createClient as createBrowserSupabase } from '@/utils/supabase/client';
import {
  buildFieldTaskScopeKey,
  buildFieldTaskMetaScopeKey,
  getFastFieldTasksSnapshot,
  getFastFieldTaskMetaSnapshot,
  getLocalFieldTasksCache,
  saveLocalFieldTasksCache,
  getLocalFieldTaskMetaCache,
  saveLocalFieldTaskMetaCache,
  mergeFieldTasksDelta,
} from '@/utils/fieldTasksLocalCache';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import { ExportSplitButton, useDataPowers } from '@/components/common/TableDataActions';
import { downloadCsvRows } from '@/utils/excelTemplateBuilder';
import { TableViewToggle } from '@/components/common/MobileTableView';
import UniversalFilterBar, { UFB_SELECT_CLASS } from '@/components/common/UniversalFilterBar';
import { ColumnResizer, useTableColumnResize } from '@/utils/tableColumnResize';
import { subscribeModuleDeepLink } from '@/utils/notificationDeepLink';
import tileStyles from '@/components/common/MobileTableView.module.css';
import DateRangePicker from '@/components/common/DateRangePicker';
import ColumnSelectorModal from '@/components/TableControls/ColumnSelectorModal';
import MultiColumnFilterModal from '@/components/TableControls/MultiColumnFilterModal';
import ErrorBoundary from '@/components/ErrorBoundary';

const PRIORITY_META = {
  CRITICAL: { emoji: '🔴', label: 'Critical', bg: '#fef2f2', color: '#dc2626', border: '#fecaca' },
  URGENT: { emoji: '🟠', label: 'Urgent', bg: '#fff7ed', color: '#ea580c', border: '#fed7aa' },
  HIGH: { emoji: '🟡', label: 'High', bg: '#fefce8', color: '#ca8a04', border: '#fef08a' },
  MEDIUM: { emoji: '🔵', label: 'Medium', bg: '#eff6ff', color: '#2563eb', border: '#bfdbfe' },
  LOW: { emoji: '🟢', label: 'Low', bg: '#f0fdf4', color: '#16a34a', border: '#bbf7d0' },
};

const STATUS_META = {
  SCHEDULED: { label: '⏳ Scheduled', bg: '#eff6ff', color: '#1d4ed8', border: '#bfdbfe' },
  PENDING: { label: '🕒 Pending', bg: '#f1f5f9', color: '#334155', border: '#cbd5e1' },
  IN_PROGRESS: { label: '🚗 In Progress', bg: '#fffbeb', color: '#b45309', border: '#fde68a' },
  COMPLETED: { label: '✅ Completed', bg: '#f0fdf4', color: '#15803d', border: '#bbf7d0' },
  CANCELLED: { label: '❌ Cancelled', bg: '#fef2f2', color: '#dc2626', border: '#fecaca' },
};

const PURPOSE_OPTIONS = [
  'Lead Data Pipeline',
  'Order Taking',
  'Material Checking',
  'Product Demonstration',
  'Payment Collection',
];

const ALL_COLUMNS_CONFIG = [
  { key: 'task_code', label: 'Task ID', defaultWidth: 125 },
  { key: 'party', label: 'Lead / Party', defaultWidth: 230 },
  { key: 'purpose', label: 'Purpose, Stage & Instructions', defaultWidth: 245 },
  { key: 'priority', label: 'Priority', defaultWidth: 120 },
  { key: 'assigned_to', label: 'Assigned To', defaultWidth: 165 },
  { key: 'assigned_by', label: 'Assigned By', defaultWidth: 160 },
  { key: 'scheduled', label: 'Scheduled (IST)', defaultWidth: 170 },
  { key: 'delay_status', label: 'Delay Status', defaultWidth: 145 },
  { key: 'delay_duration', label: 'Delay Duration', defaultWidth: 130 },
  { key: 'check_in', label: 'Check-In (IST)', defaultWidth: 165 },
  { key: 'check_out', label: 'Check-Out (IST)', defaultWidth: 165 },
  { key: 'check_duration', label: 'Check Duration', defaultWidth: 135 },
  { key: 'status', label: 'Status', defaultWidth: 130 },
  { key: 'actions', label: 'Actions', defaultWidth: 145, alwaysVisible: true },
];

const DEFAULT_COL_WIDTHS = {
  task_code: 125,
  party: 230,
  purpose: 245,
  priority: 120,
  assigned_to: 165,
  assigned_by: 160,
  scheduled: 170,
  delay_status: 145,
  delay_duration: 130,
  check_in: 165,
  check_out: 165,
  check_duration: 135,
  status: 130,
  actions: 145,
};

const COL_WIDTHS_STORAGE_KEY = 'crmFieldTaskManagerColWidths';
const COL_VISIBILITY_STORAGE_KEY = 'crm_ftm_column_visibility_v1';
const COL_ORDER_STORAGE_KEY = 'crm_ftm_column_order_v1';

const SELECTOR_COLUMNS = ALL_COLUMNS_CONFIG
  .filter((c) => !c.alwaysVisible)
  .map((c) => ({ key: c.key, label: c.label }));

const FILTERABLE_COLUMNS = [
  { key: 'task_code', label: 'Task ID' },
  { key: 'party_name', label: 'Lead / Party Name' },
  { key: 'party_phone', label: 'Contact Phone' },
  { key: 'party_address', label: 'Party Address' },
  { key: 'task_type', label: 'Purpose / Type' },
  { key: 'priority', label: 'Priority' },
  { key: 'status', label: 'Status' },
  { key: 'assigned_to_name', label: 'Assigned To' },
  { key: 'assigned_by_name', label: 'Assigned By' },
  { key: 'delay_status', label: 'Delay Status' },
  { key: 'check_in', label: 'Check-In (IST)' },
  { key: 'check_out', label: 'Check-Out (IST)' },
  { key: 'check_duration', label: 'Check Duration' },
  { key: 'instructions', label: 'Instructions / Description' },
];

function formatDelayDurationHuman(ms) {
  if (!ms || ms <= 0) return '—';
  const totalMins = Math.floor(ms / 60000);
  const days = Math.floor(totalMins / (24 * 60));
  const hours = Math.floor((totalMins % (24 * 60)) / 60);
  const mins = totalMins % 60;
  const parts = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (mins > 0 || parts.length === 0) parts.push(`${mins}m`);
  return parts.join(' ');
}

function computeTaskCheckDuration(task, now = Date.now()) {
  const startStr = task.actual_start_time;
  const endStr = task.actual_end_time;
  if (!startStr) {
    return {
      text: '—',
      isActive: false,
      durationMs: 0,
    };
  }
  const startMs = new Date(startStr).getTime();
  if (Number.isNaN(startMs)) {
    return {
      text: '—',
      isActive: false,
      durationMs: 0,
    };
  }

  if (endStr) {
    const endMs = new Date(endStr).getTime();
    if (!Number.isNaN(endMs) && endMs >= startMs) {
      const durMs = endMs - startMs;
      return {
        text: formatDelayDurationHuman(durMs),
        isActive: false,
        durationMs: durMs,
      };
    }
  }

  const st = String(task.status || '').toUpperCase();
  if (st === 'IN_PROGRESS' || st === 'IN_TRANSIT') {
    const activeDur = Math.max(0, now - startMs);
    return {
      text: `🟢 ${formatDelayDurationHuman(activeDur)} (In Visit)`,
      isActive: true,
      durationMs: activeDur,
    };
  }

  return {
    text: '—',
    isActive: false,
    durationMs: 0,
  };
}

function computeFieldTaskDelay(task, now = Date.now()) {
  const statusUpper = String(task.status || 'SCHEDULED').toUpperCase();
  const scheduledTimeStr = task.scheduled_end_time || task.scheduled_start_time;

  if (statusUpper === 'CANCELLED') {
    return {
      status: 'CANCELLED',
      label: 'Cancelled',
      isDelayed: false,
      durationMs: 0,
      durationText: '—',
      color: '#64748b',
      bg: '#f1f5f9',
      border: '#cbd5e1',
    };
  }

  if (!scheduledTimeStr) {
    return {
      status: 'SCHEDULED',
      label: 'Scheduled',
      isDelayed: false,
      durationMs: 0,
      durationText: '—',
      color: '#475569',
      bg: '#f1f5f9',
      border: '#cbd5e1',
    };
  }

  const schedTime = new Date(scheduledTimeStr).getTime();
  if (Number.isNaN(schedTime)) {
    return {
      status: 'SCHEDULED',
      label: 'Scheduled',
      isDelayed: false,
      durationMs: 0,
      durationText: '—',
      color: '#475569',
      bg: '#f1f5f9',
      border: '#cbd5e1',
    };
  }

  if (statusUpper === 'COMPLETED') {
    const finishTimeStr = task.actual_end_time || task.actual_start_time || task.updated_at;
    const finishTime = finishTimeStr ? new Date(finishTimeStr).getTime() : schedTime;
    const diffMs = finishTime - schedTime;
    if (diffMs > 5 * 60 * 1000) {
      return {
        status: 'COMPLETED_LATE',
        label: '⚠️ Completed Late',
        isDelayed: true,
        durationMs: diffMs,
        durationText: formatDelayDurationHuman(diffMs),
        color: '#b45309',
        bg: '#fffbeb',
        border: '#fde68a',
      };
    }
    return {
      status: 'COMPLETED_ON_TIME',
      label: '✅ On Time',
      isDelayed: false,
      durationMs: 0,
      durationText: '—',
      color: '#15803d',
      bg: '#f0fdf4',
      border: '#bbf7d0',
    };
  }

  // Active task: SCHEDULED / PENDING / IN_PROGRESS / IN_TRANSIT
  const overdueMs = now - schedTime;
  if (overdueMs > 5 * 60 * 1000) {
    return {
      status: 'OVERDUE',
      label: '🔴 Delayed / Overdue',
      isDelayed: true,
      durationMs: overdueMs,
      durationText: formatDelayDurationHuman(overdueMs),
      color: '#dc2626',
      bg: '#fef2f2',
      border: '#fecaca',
    };
  }

  return {
    status: 'ON_SCHEDULE',
    label: '🟢 On Schedule',
    isDelayed: false,
    durationMs: 0,
    durationText: '—',
    color: '#0369a1',
    bg: '#f0f9ff',
    border: '#bae6fd',
  };
}

function getPriorityMeta(priority) {
  const key = String(priority || 'MEDIUM').toUpperCase();
  return PRIORITY_META[key] || PRIORITY_META.MEDIUM;
}

function getStatusMeta(status) {
  const key = String(status || 'SCHEDULED').toUpperCase();
  return STATUS_META[key] || { label: key, bg: '#f8fafc', color: '#475569', border: '#cbd5e1' };
}

function formatISTDateTime(value) {
  if (!value) return 'Immediate';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return `${d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  })} IST`;
}

function formatIsoToDatetimeLocalIST(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const map = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const hh = map.hour === '24' ? '00' : map.hour;
  return `${map.year}-${map.month}-${map.day}T${hh}:${map.minute}`;
}

function parseDatetimeLocalISTToIso(localStr) {
  if (!localStr) return null;
  const trimmed = String(localStr).trim();
  if (!trimmed) return null;
  if (/[zZ]|[+-]\d{2}:\d{2}$/.test(trimmed)) {
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }
  const normalized = trimmed.length === 16 ? `${trimmed}:00+05:30` : `${trimmed}+05:30`;
  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function readDefaultPageSize() {
  if (typeof window === 'undefined') return 15;
  try {
    const saved = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}');
    if (saved.defaultPageSize === 'All') return 100000;
    const parsed = parseInt(saved.defaultPageSize, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 15;
  } catch {
    return 15;
  }
}

const emptySubscribe = () => () => {};

export default function FieldTaskManager({
  company = 'TNT00001',
  branchCode = null,
  currentUser = null,
  currentUserId = null,
  tenantId = null,
  branchAccess = null,
  adminCompanyFilter = 'All',
}) {
  const effectiveUserId = currentUser?.id || currentUserId || null;
  const { canExport } = useDataPowers();
  const isClient = useSyncExternalStore(emptySubscribe, () => true, () => false);

  const [isCreating, setIsCreating] = useState(false);

  // Task Management View & Filters
  const [viewScope, setViewScope] = useState('assigned_by_me');
  const [idbTasksState, setIdbTasksState] = useState({ scopeKey: '', tasks: null, syncedAt: null });
  const [idbMetaState, setIdbMetaState] = useState({ scopeKey: '', forms: null, teamMembers: null });
  const [syncState, setSyncState] = useState({ scopeKey: '', tasks: null, syncedAt: null, hasFetched: false, error: '', syncing: false });
  const [metaSyncState, setMetaSyncState] = useState({ scopeKey: '', forms: null, teamMembers: null });
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [priorityFilter, setPriorityFilter] = useState('ALL');
  const [purposeFilter, setPurposeFilter] = useState('ALL');
  const [execFilter, setExecFilter] = useState('ALL');
  const [dateFieldMode, setDateFieldMode] = useState('scheduled'); // 'scheduled' | 'created'
  const [datePreset, setDatePreset] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [leadFilter, setLeadFilter] = useState(null); // { id, name }

  // Pagination synced with Config Master (auto-resets to page 1 when filters change)
  const [pageState, setPageState] = useState({ page: 1, key: '' });
  const [pageSize, setPageSize] = useState(() => readDefaultPageSize());

  const { colWidths, resizingCol, handleResizeStart, resetColWidth } = useTableColumnResize(
    COL_WIDTHS_STORAGE_KEY, DEFAULT_COL_WIDTHS, Object.fromEntries(Object.keys(DEFAULT_COL_WIDTHS).map(key => [key, 80]))
  );

  // Column Visibility & Order State (persisted)
  const [visibleColumns, setVisibleColumns] = useState(() => {
    if (typeof window === 'undefined') return ALL_COLUMNS_CONFIG.map((c) => c.key);
    try {
      const saved = JSON.parse(localStorage.getItem(COL_VISIBILITY_STORAGE_KEY) || '[]');
      if (Array.isArray(saved) && saved.length > 0) return saved;
    } catch {}
    return ALL_COLUMNS_CONFIG.map((c) => c.key);
  });

  const [columnOrder, setColumnOrder] = useState(() => {
    if (typeof window === 'undefined') return ALL_COLUMNS_CONFIG.map((c) => c.key);
    try {
      const saved = JSON.parse(localStorage.getItem(COL_ORDER_STORAGE_KEY) || '[]');
      if (Array.isArray(saved) && saved.length > 0) {
        const allKeys = ALL_COLUMNS_CONFIG.map((c) => c.key);
        const missing = allKeys.filter((k) => !saved.includes(k));
        return [...saved, ...missing];
      }
    } catch {}
    return ALL_COLUMNS_CONFIG.map((c) => c.key);
  });

  // Modals for Columns Selector & Advanced Multi-Column Filters
  const [showColumnModal, setShowColumnModal] = useState(false);
  const [showFilterModal, setShowFilterModal] = useState(false);
  const [filterRules, setFilterRules] = useState({});
  const [filterConditionType, setFilterConditionType] = useState('AND');
  const [nowTimestamp, setNowTimestamp] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => {
      setNowTimestamp(Date.now());
    }, 60000);
    return () => clearInterval(timer);
  }, []);

  // View Mode: 'table' | 'tiles'
  const [layoutMode, setLayoutMode] = useState(() => {
    if (typeof window === 'undefined') return 'table';
    try {
      const saved = localStorage.getItem('crm_ftm_layout_mode_v1');
      if (saved === 'tiles' || saved === 'table') return saved;
    } catch {}
    return 'table';
  });

  const handleToggleLayout = (mode) => {
    setLayoutMode(mode);
    try {
      localStorage.setItem('crm_ftm_layout_mode_v1', mode);
    } catch {}
  };

  const [exportingExcel, setExportingExcel] = useState(false);

  // View / Edit Modals
  const [viewingTask, setViewingTask] = useState(null);
  const pendingFieldTaskRef = useRef(null);
  const [editingTask, setEditingTask] = useState(null);
  const [editExecId, setEditExecId] = useState('');
  const [editPurpose, setEditPurpose] = useState('');
  const [editStage, setEditStage] = useState('');
  const [editPriority, setEditPriority] = useState('MEDIUM');
  const [editStatus, setEditStatus] = useState('SCHEDULED');
  const [editDateLocal, setEditDateLocal] = useState('');
  const [editPartyPhone, setEditPartyPhone] = useState('');
  const [editPartyAddress, setEditPartyAddress] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editError, setEditError] = useState('');
  const [editSaving, setEditSaving] = useState(false);

  // Create Form Fields
  const [selectedTaskType, setSelectedTaskType] = useState('');
  const [selectedForm, setSelectedForm] = useState(null);
  const [customerName, setCustomerName] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState('MEDIUM');
  const [assignedEmployeeId, setAssignedEmployeeId] = useState('');
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [dynamicFormValues, setDynamicFormValues] = useState({});
  const [additionalFields, setAdditionalFields] = useState([]);
  const [submitLoading, setSubmitLoading] = useState(false);

  const branchScopeKey = useMemo(() => {
    if (!branchAccess || typeof branchAccess !== 'object') return 'all';
    return JSON.stringify({
      s: branchAccess.scope || '',
      a: Boolean(branchAccess.isAllBranches),
      c: Array.isArray(branchAccess.allowedCompanies) ? branchAccess.allowedCompanies : [],
      b: Array.isArray(branchAccess.allowedBranchCodes) ? branchAccess.allowedBranchCodes : [],
    });
  }, [branchAccess]);

  const scopeKey = useMemo(
    () => buildFieldTaskScopeKey({
      userId: effectiveUserId,
      tenantId,
      company,
      adminCompanyFilter,
      viewScope,
    }),
    [effectiveUserId, tenantId, company, adminCompanyFilter, viewScope]
  );

  const metaScopeKey = useMemo(
    () => buildFieldTaskMetaScopeKey({
      userId: effectiveUserId,
      tenantId,
      company,
      adminCompanyFilter,
      branchScopeKey,
    }),
    [effectiveUserId, tenantId, company, adminCompanyFilter, branchScopeKey]
  );

  // 1. Instant 0ms LocalDB / Fast Snapshot Hydration (SSR-safe via useSyncExternalStore)
  const fastTasksSnap = useMemo(
    () => (isClient ? getFastFieldTasksSnapshot(scopeKey) : null),
    [isClient, scopeKey]
  );
  const fastMetaSnap = useMemo(
    () => (isClient ? getFastFieldTaskMetaSnapshot(metaScopeKey) : null),
    [isClient, metaScopeKey]
  );

  const tasks = useMemo(() => {
    if (syncState.scopeKey === scopeKey && Array.isArray(syncState.tasks)) return syncState.tasks;
    if (idbTasksState.scopeKey === scopeKey && Array.isArray(idbTasksState.tasks)) return idbTasksState.tasks;
    if (fastTasksSnap && Array.isArray(fastTasksSnap.tasks)) return fastTasksSnap.tasks;
    return [];
  }, [syncState, idbTasksState, fastTasksSnap, scopeKey]);

  useEffect(() => {
    return subscribeModuleDeepLink('field_force', (payload) => {
      if (!payload) return;
      setDatePreset('all');
      setDateFrom('');
      setDateTo('');
      setStatusFilter('ALL');
      if (payload.q !== undefined) {
        setSearchTerm(String(payload.q || ''));
      }
      if (payload.taskId || payload.complaintId || payload.q) {
        pendingFieldTaskRef.current = {
          taskId: payload.taskId ? String(payload.taskId) : '',
          complaintId: payload.complaintId ? String(payload.complaintId) : '',
          q: String(payload.q || '').trim().toLowerCase()
        };
      }
    });
  }, []);

  useEffect(() => {
    const dl = pendingFieldTaskRef.current;
    if (!dl || !Array.isArray(tasks) || tasks.length === 0) return;
    const matched = tasks.find((t) => {
      if (dl.taskId && String(t.id) === dl.taskId) return true;
      if (dl.complaintId && String(t.complaint_id || '') === dl.complaintId) return true;
      if (dl.q && (String(t.task_code || '').trim().toLowerCase() === dl.q || String(t.party_name || '').trim().toLowerCase() === dl.q)) {
        return true;
      }
      return false;
    });
    if (matched) {
      pendingFieldTaskRef.current = null;
      setViewingTask(matched);
    }
  }, [tasks]);

  const forms = useMemo(() => {
    if (metaSyncState.scopeKey === metaScopeKey && Array.isArray(metaSyncState.forms)) return metaSyncState.forms;
    if (idbMetaState.scopeKey === metaScopeKey && Array.isArray(idbMetaState.forms)) return idbMetaState.forms;
    if (fastMetaSnap && Array.isArray(fastMetaSnap.forms)) return fastMetaSnap.forms;
    return [];
  }, [metaSyncState, idbMetaState, fastMetaSnap, metaScopeKey]);

  const teamMembers = useMemo(() => {
    if (metaSyncState.scopeKey === metaScopeKey && Array.isArray(metaSyncState.teamMembers)) return metaSyncState.teamMembers;
    if (idbMetaState.scopeKey === metaScopeKey && Array.isArray(idbMetaState.teamMembers)) return idbMetaState.teamMembers;
    if (fastMetaSnap && Array.isArray(fastMetaSnap.teamMembers)) return fastMetaSnap.teamMembers;
    return [];
  }, [metaSyncState, idbMetaState, fastMetaSnap, metaScopeKey]);

  const hasCachedTasks =
    (idbTasksState.scopeKey === scopeKey && Array.isArray(idbTasksState.tasks)) ||
    Boolean(fastTasksSnap && Array.isArray(fastTasksSnap.tasks));
  const loading = !(syncState.scopeKey === scopeKey && syncState.hasFetched) && !hasCachedTasks;
  const syncing = syncState.scopeKey === scopeKey && syncState.syncing;
  const loadError = syncState.scopeKey === scopeKey ? syncState.error : '';

  const tasksRef = useRef([]);
  const formsRef = useRef([]);
  const teamMembersRef = useRef([]);
  const syncedAtRef = useRef(null);
  const activeScopeKeyRef = useRef(scopeKey);
  const metaSyncedScopeRef = useRef('');
  const syncSeqRef = useRef(0);

  useEffect(() => {
    activeScopeKeyRef.current = scopeKey;
    tasksRef.current = tasks;
    formsRef.current = forms;
    teamMembersRef.current = teamMembers;
    if (syncState.scopeKey === scopeKey && syncState.syncedAt) {
      syncedAtRef.current = syncState.syncedAt;
    } else if (idbTasksState.scopeKey === scopeKey && idbTasksState.syncedAt) {
      syncedAtRef.current = idbTasksState.syncedAt;
    } else if (fastTasksSnap?.syncedAt) {
      syncedAtRef.current = fastTasksSnap.syncedAt;
    } else {
      syncedAtRef.current = null;
    }
  }, [scopeKey, tasks, forms, teamMembers, syncState, idbTasksState, fastTasksSnap]);

  // 2. Parallel API Sync + Delta Merge + Active-ID Reconciliation (bypasses Server Action FIFO queue)
  const fetchTasks = useCallback(async ({ forceFull = false, includeMeta = true, signal = undefined } = {}) => {
    const reqScopeKey = scopeKey;
    const reqMetaScopeKey = metaScopeKey;
    const seq = ++syncSeqRef.current;

    await Promise.resolve();
    if (signal?.aborted || activeScopeKeyRef.current !== reqScopeKey) return;

    setSyncState((prev) => ({
      scopeKey: reqScopeKey,
      tasks: prev.scopeKey === reqScopeKey ? prev.tasks : null,
      syncedAt: prev.scopeKey === reqScopeKey ? prev.syncedAt : null,
      hasFetched: prev.scopeKey === reqScopeKey ? prev.hasFetched : false,
      error: '',
      syncing: true,
    }));

    try {
      let baseTasks = tasksRef.current;
      let deltaSince = forceFull ? null : syncedAtRef.current;

      if (!forceFull && (!deltaSince || baseTasks.length === 0)) {
        const idbTasks = await getLocalFieldTasksCache(reqScopeKey);
        if (signal?.aborted || activeScopeKeyRef.current !== reqScopeKey) return;
        if (idbTasks && Array.isArray(idbTasks.tasks) && idbTasks.tasks.length > 0) {
          baseTasks = idbTasks.tasks;
          deltaSince = idbTasks.syncedAt || null;
          tasksRef.current = baseTasks;
          syncedAtRef.current = deltaSince;
          setIdbTasksState({ scopeKey: reqScopeKey, tasks: baseTasks, syncedAt: deltaSince });
        }
      }

      if (includeMeta && metaSyncedScopeRef.current !== reqMetaScopeKey) {
        const idbMeta = await getLocalFieldTaskMetaCache(reqMetaScopeKey);
        if (signal?.aborted || activeScopeKeyRef.current !== reqScopeKey) return;
        if (idbMeta) {
          setIdbMetaState({
            scopeKey: reqMetaScopeKey,
            forms: idbMeta.forms,
            teamMembers: idbMeta.teamMembers,
          });
        }
      }

      const shouldIncludeMeta = Boolean(includeMeta && (forceFull || metaSyncedScopeRef.current !== reqMetaScopeKey));
      const useDelta = Boolean(!forceFull && deltaSince && baseTasks.length > 0);

      const response = await fetch('/api/field-force/tasks', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({
          viewScope,
          currentUserId: effectiveUserId,
          company,
          tenantId,
          branchAccess,
          adminCompanyFilter,
          since: useDelta ? deltaSince : null,
          includeActiveIds: useDelta,
          includeMeta: shouldIncludeMeta,
        }),
      });

      const res = await response.json().catch(() => null);
      if (signal?.aborted || activeScopeKeyRef.current !== reqScopeKey || seq !== syncSeqRef.current) return;

      if (response.ok && res?.success) {
        const nextTasks = res.isDelta
          ? mergeFieldTasksDelta(tasksRef.current, res.tasks || [], res.activeIds ?? null)
          : (Array.isArray(res.tasks) ? res.tasks : []);

        const nextSyncedAt = res.syncedAt || new Date().toISOString();
        tasksRef.current = nextTasks;
        syncedAtRef.current = nextSyncedAt;
        setSyncState({
          scopeKey: reqScopeKey,
          tasks: nextTasks,
          syncedAt: nextSyncedAt,
          hasFetched: true,
          error: '',
          syncing: false,
        });
        void saveLocalFieldTasksCache(reqScopeKey, { tasks: nextTasks, syncedAt: nextSyncedAt });

        if (shouldIncludeMeta) {
          const nextForms = Array.isArray(res.forms) ? res.forms : formsRef.current;
          const nextMembers = Array.isArray(res.teamMembers) ? res.teamMembers : teamMembersRef.current;
          formsRef.current = nextForms;
          teamMembersRef.current = nextMembers;
          metaSyncedScopeRef.current = reqMetaScopeKey;
          setMetaSyncState({
            scopeKey: reqMetaScopeKey,
            forms: nextForms,
            teamMembers: nextMembers,
          });
          void saveLocalFieldTaskMetaCache(reqMetaScopeKey, {
            forms: nextForms,
            teamMembers: nextMembers,
            syncedAt: nextSyncedAt,
          });
        }
      } else {
        setSyncState((prev) => ({
          scopeKey: reqScopeKey,
          tasks: prev.scopeKey === reqScopeKey ? prev.tasks : (tasksRef.current.length > 0 ? tasksRef.current : []),
          syncedAt: prev.scopeKey === reqScopeKey ? prev.syncedAt : syncedAtRef.current,
          hasFetched: true,
          error: res?.error || 'Failed to fetch tasks',
          syncing: false,
        }));
      }
    } catch (err) {
      if (err?.name === 'AbortError' || signal?.aborted || activeScopeKeyRef.current !== reqScopeKey) return;
      console.error('Failed to sync managed field tasks:', err);
      setSyncState((prev) => ({
        scopeKey: reqScopeKey,
        tasks: prev.scopeKey === reqScopeKey ? prev.tasks : (tasksRef.current.length > 0 ? tasksRef.current : null),
        syncedAt: prev.scopeKey === reqScopeKey ? prev.syncedAt : syncedAtRef.current,
        hasFetched: true,
        error: tasksRef.current.length === 0 ? (err?.message || 'Failed to fetch tasks') : '',
        syncing: false,
      }));
    }
  }, [scopeKey, metaScopeKey, viewScope, effectiveUserId, company, tenantId, branchAccess, adminCompanyFilter]);

  // Initial + Scope-change Delta Sync
  useEffect(() => {
    const controller = new AbortController();
    void fetchTasks({ forceFull: false, includeMeta: true, signal: controller.signal });
    return () => {
      controller.abort();
    };
  }, [fetchTasks]);

  // Supabase Realtime + 3-minute Periodic Delta Catch-Up (mirrors Lead Data)
  useEffect(() => {
    let debounceTimer = null;
    let channel = null;
    const scheduleDelta = () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        void fetchTasks({ forceFull: false, includeMeta: false });
      }, 450);
    };

    try {
      const sb = createBrowserSupabase();
      channel = sb
        .channel(`ftm_realtime_${scopeKey}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'field_tasks' }, scheduleDelta)
        .subscribe();
    } catch {
      // Non-fatal if realtime fails
    }

    const periodicTimer = setInterval(() => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      void fetchTasks({ forceFull: false, includeMeta: false });
    }, 3 * 60 * 1000);

    return () => {
      clearTimeout(debounceTimer);
      clearInterval(periodicTimer);
      if (channel) {
        try {
          const sb = createBrowserSupabase();
          void sb.removeChannel(channel);
        } catch {}
      }
    };
  }, [scopeKey, fetchTasks]);

  const partyTaskCounts = useMemo(() => {
    const map = new Map();
    for (const t of tasks) {
      const key = t.lead_id || `name:${String(t.party_name || '').trim().toLowerCase()}`;
      if (!key) continue;
      map.set(key, (map.get(key) || 0) + 1);
    }
    return map;
  }, [tasks]);

  const availablePurposes = useMemo(() => {
    const set = new Set([...PURPOSE_OPTIONS, ...forms.map((f) => f.title).filter(Boolean)]);
    for (const t of tasks) {
      if (t.task_type) set.add(t.task_type);
    }
    return Array.from(set);
  }, [forms, tasks]);

  const availableExecutives = useMemo(() => {
    const map = new Map();
    for (const m of teamMembers || []) {
      const id = m.user_id || m.id;
      if (id) map.set(id, m.emp_name || m.name || m.email || 'Team Member');
    }
    for (const t of tasks) {
      if (t.assigned_to_user_id && !map.has(t.assigned_to_user_id)) {
        map.set(t.assigned_to_user_id, t.assigned_to_name || 'Field Executive');
      }
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [teamMembers, tasks]);

  const summaryStats = useMemo(() => {
    let scheduled = 0;
    let inProgress = 0;
    let completed = 0;
    let urgentCritical = 0;
    for (const t of tasks) {
      const st = String(t.status || 'SCHEDULED').toUpperCase();
      const pr = String(t.priority || 'MEDIUM').toUpperCase();
      if (st === 'SCHEDULED' || st === 'PENDING') scheduled += 1;
      else if (st === 'IN_PROGRESS') inProgress += 1;
      else if (st === 'COMPLETED') completed += 1;
      if ((pr === 'CRITICAL' || pr === 'URGENT') && st !== 'COMPLETED' && st !== 'CANCELLED') {
        urgentCritical += 1;
      }
    }
    return {
      total: tasks.length,
      scheduled,
      inProgress,
      completed,
      urgentCritical,
    };
  }, [tasks]);

  const activeRuleCount = useMemo(() => {
    return Object.keys(filterRules).filter((k) => filterRules[k]?.value && String(filterRules[k].value).trim() !== '').length;
  }, [filterRules]);

  const getFilterUniqueValues = useCallback((key) => {
    if (!tasks || tasks.length === 0) return [];
    if (key === 'status') {
      return ['SCHEDULED', 'PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'];
    }
    if (key === 'priority') {
      return ['CRITICAL', 'URGENT', 'HIGH', 'MEDIUM', 'LOW'];
    }
    if (key === 'task_type') {
      return Array.from(new Set(tasks.map((t) => t.task_type).filter(Boolean))).sort();
    }
    if (key === 'assigned_to_name') {
      return Array.from(new Set(tasks.map((t) => t.assigned_to_name).filter(Boolean))).sort();
    }
    if (key === 'assigned_by_name') {
      return Array.from(new Set(tasks.map((t) => t.assigned_by_name).filter(Boolean))).sort();
    }
    if (key === 'delay_status') {
      return ['On Schedule', 'Delayed / Overdue', 'On Time', 'Completed Late', 'Cancelled'];
    }
    return [];
  }, [tasks]);

  const orderedColumns = useMemo(() => {
    const map = new Map(ALL_COLUMNS_CONFIG.map((c) => [c.key, c]));
    const list = [];
    columnOrder.forEach((key) => {
      if (map.has(key)) {
        list.push(map.get(key));
        map.delete(key);
      }
    });
    map.forEach((c) => list.push(c));
    return list.filter((c) => c.alwaysVisible || visibleColumns.includes(c.key));
  }, [columnOrder, visibleColumns]);
  const lastColumn = orderedColumns.at(-1)?.key;
  const tableMinWidth = orderedColumns.reduce((sum, { key }) => sum + (colWidths[key] || DEFAULT_COL_WIDTHS[key]), 0);

  const filteredTasks = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const istFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' });
    const ruleKeys = activeRuleCount > 0
      ? Object.keys(filterRules).filter((k) => filterRules[k]?.value && String(filterRules[k].value).trim() !== '')
      : [];

    const matchesRule = (rule, itemVal) => {
      const val = String(itemVal ?? '').trim().toLowerCase();
      const target = String(rule.value ?? '').trim().toLowerCase();
      if (rule.condition === 'equal') return val === target;
      if (rule.condition === 'not_equal') return val !== target;
      if (rule.condition === 'start_with') return val.startsWith(target);
      return val.includes(target);
    };

    const getColValue = (task, key) => {
      if (key === 'task_code') return task.task_code;
      if (key === 'party_name') return task.party_name;
      if (key === 'party_phone') return task.party_phone;
      if (key === 'party_address') return task.party_address;
      if (key === 'task_type') return task.task_type;
      if (key === 'priority') return task.priority;
      if (key === 'status') return task.status;
      if (key === 'assigned_to_name') return task.assigned_to_name;
      if (key === 'assigned_by_name') return task.assigned_by_name;
      if (key === 'delay_status') return computeFieldTaskDelay(task, nowTimestamp).label;
      if (key === 'check_in') return task.actual_start_time ? formatISTDateTime(task.actual_start_time) : '';
      if (key === 'check_out') return task.actual_end_time ? formatISTDateTime(task.actual_end_time) : '';
      if (key === 'check_duration') return computeTaskCheckDuration(task, nowTimestamp).text;
      if (key === 'instructions') {
        return [
          task.form_details?.description,
          task.form_details?.issue_description,
          task.form_details?.task_stage,
          task.form_details?.lead_status,
        ].filter(Boolean).join(' ');
      }
      return task[key];
    };

    return tasks.filter((t) => {
      if (leadFilter) {
        if (leadFilter.id) {
          if (t.lead_id !== leadFilter.id) return false;
        } else if (leadFilter.name) {
          if (String(t.party_name || '').trim().toLowerCase() !== leadFilter.name.toLowerCase()) return false;
        }
      }
      if (statusFilter !== 'ALL' && String(t.status || '').toUpperCase() !== statusFilter) {
        return false;
      }
      if (priorityFilter !== 'ALL' && String(t.priority || 'MEDIUM').toUpperCase() !== priorityFilter) {
        return false;
      }
      if (purposeFilter !== 'ALL' && String(t.task_type || '').toLowerCase() !== purposeFilter.toLowerCase()) {
        return false;
      }
      if (execFilter !== 'ALL' && t.assigned_to_user_id !== execFilter) {
        return false;
      }
      if (dateFrom || dateTo) {
        const refDate = dateFieldMode === 'created'
          ? t.created_at
          : (t.scheduled_start_time || t.created_at);
        if (!refDate) return false;
        const dObj = new Date(refDate);
        if (Number.isNaN(dObj.getTime())) return false;
        const istDay = istFmt.format(dObj);
        if (dateFrom && istDay < dateFrom) return false;
        if (dateTo && istDay > dateTo) return false;
      }
      if (ruleKeys.length > 0) {
        if (filterConditionType === 'OR') {
          const anyMatch = ruleKeys.some((k) => matchesRule(filterRules[k], getColValue(t, k)));
          if (!anyMatch) return false;
        } else {
          const allMatch = ruleKeys.every((k) => matchesRule(filterRules[k], getColValue(t, k)));
          if (!allMatch) return false;
        }
      }
      if (q) {
        const hay = [
          t.task_code,
          t.party_name,
          t.party_phone,
          t.party_address,
          t.task_type,
          t.assigned_to_name,
          t.assigned_by_name,
          t.form_details?.description,
          t.form_details?.issue_description,
          t.form_details?.task_stage,
          t.form_details?.lead_status,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [tasks, leadFilter, statusFilter, priorityFilter, purposeFilter, execFilter, dateFieldMode, dateFrom, dateTo, activeRuleCount, filterRules, filterConditionType, nowTimestamp, searchTerm]);

  const filterKey = `${viewScope}|${searchTerm}|${statusFilter}|${priorityFilter}|${purposeFilter}|${execFilter}|${dateFieldMode}|${dateFrom}|${dateTo}|${leadFilter?.id || ''}|${leadFilter?.name || ''}|${JSON.stringify(filterRules)}|${filterConditionType}|${pageSize}`;
  const effectivePage = pageState.key === filterKey
    ? Math.min(pageState.page, Math.max(1, Math.ceil(filteredTasks.length / pageSize))) : 1;

  const paginatedTasks = useMemo(() => {
    if (pageSize >= 100000) return filteredTasks;
    const start = (effectivePage - 1) * pageSize;
    return filteredTasks.slice(start, start + pageSize);
  }, [filteredTasks, effectivePage, pageSize]);

  const handleExportExcel = async () => {
    if (!canExport) return;
    if (filteredTasks.length === 0) {
      alert('No field tasks available to export in this filtered view.');
      return;
    }

    setExportingExcel(true);
    try {
      const ExcelMod = await import('exceljs/dist/exceljs.min.js');
      const ExcelJS = ExcelMod.default || ExcelMod;
      const { saveAs } = await import('file-saver');

      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet('Field Tasks');

      worksheet.columns = [
        { header: 'Task ID', key: 'task_code', width: 16 },
        { header: 'Task Type / Purpose', key: 'task_type', width: 22 },
        { header: 'Customer / Party', key: 'party_name', width: 26 },
        { header: 'Contact Mobile', key: 'party_phone', width: 16 },
        { header: 'Address', key: 'party_address', width: 32 },
        { header: 'Priority', key: 'priority', width: 14 },
        { header: 'Status', key: 'status', width: 16 },
        { header: 'Assigned To', key: 'assigned_to_name', width: 22 },
        { header: 'Assigned By', key: 'assigned_by_name', width: 22 },
        { header: 'Scheduled Start (IST)', key: 'scheduled_start', width: 24 },
        { header: 'Scheduled End (IST)', key: 'scheduled_end', width: 24 },
        { header: 'Delay Status', key: 'delay_status', width: 20 },
        { header: 'Delay Duration', key: 'delay_duration', width: 18 },
        { header: 'Check-In (IST)', key: 'check_in', width: 24 },
        { header: 'Check-Out (IST)', key: 'check_out', width: 24 },
        { header: 'Check Duration', key: 'check_duration', width: 18 },
        { header: 'Created (IST)', key: 'created_at', width: 24 },
        { header: 'Stage', key: 'stage', width: 20 },
        { header: 'Instructions / Description', key: 'instructions', width: 36 },
      ];

      filteredTasks.forEach((t) => {
        const dInfo = computeFieldTaskDelay(t, nowTimestamp);
        const cDur = computeTaskCheckDuration(t, nowTimestamp);
        const stageVal = t.form_details?.task_stage || t.form_details?.lead_status || t.form_details?.lead_status_at_assign || '';
        const instructions = String(t.form_details?.description || t.form_details?.issue_description || '').trim();

        worksheet.addRow({
          task_code: t.task_code || '—',
          task_type: t.task_type || '—',
          party_name: t.party_name || '—',
          party_phone: t.party_phone || '—',
          party_address: t.party_address || '—',
          priority: String(t.priority || 'MEDIUM').toUpperCase(),
          status: String(t.status || 'SCHEDULED').toUpperCase(),
          assigned_to_name: t.assigned_to_name || '—',
          assigned_by_name: t.assigned_by_name || '—',
          scheduled_start: formatISTDateTime(t.scheduled_start_time),
          scheduled_end: t.scheduled_end_time ? formatISTDateTime(t.scheduled_end_time) : '—',
          delay_status: dInfo.label,
          delay_duration: dInfo.durationText,
          check_in: t.actual_start_time ? formatISTDateTime(t.actual_start_time) : '—',
          check_out: t.actual_end_time ? formatISTDateTime(t.actual_end_time) : '—',
          check_duration: cDur.text,
          created_at: formatISTDateTime(t.created_at),
          stage: stageVal || '—',
          instructions: instructions || '—',
        });
      });

      const headerRow = worksheet.getRow(1);
      headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      headerRow.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF1E3A8A' },
      };
      headerRow.alignment = { vertical: 'middle', horizontal: 'center' };
      headerRow.height = 24;

      const buffer = await workbook.xlsx.writeBuffer();
      const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
      saveAs(new Blob([buffer]), `Field_Tasks_${viewScope}_${todayStr}.xlsx`);
    } catch (err) {
      console.error('Failed to export tasks to Excel:', err);
      alert('Failed to export Excel: ' + (err?.message || 'Unknown error'));
    } finally {
      setExportingExcel(false);
    }
  };

  const handleExportCsv = () => {
    if (!canExport) return;
    if (filteredTasks.length === 0) {
      alert('No field tasks available to export in this filtered view.');
      return;
    }
    const headers = [
      { header: 'Task ID', key: 'task_code' },
      { header: 'Task Type / Purpose', key: 'task_type' },
      { header: 'Customer / Party', key: 'party_name' },
      { header: 'Contact Mobile', key: 'party_phone' },
      { header: 'Address', key: 'party_address' },
      { header: 'Priority', key: 'priority' },
      { header: 'Status', key: 'status' },
      { header: 'Assigned To', key: 'assigned_to_name' },
      { header: 'Assigned By', key: 'assigned_by_name' },
      { header: 'Scheduled Start (IST)', key: 'scheduled_start' },
      { header: 'Scheduled End (IST)', key: 'scheduled_end' },
      { header: 'Delay Status', key: 'delay_status' },
      { header: 'Delay Duration', key: 'delay_duration' },
      { header: 'Check-In (IST)', key: 'check_in' },
      { header: 'Check-Out (IST)', key: 'check_out' },
      { header: 'Check Duration', key: 'check_duration' },
      { header: 'Created (IST)', key: 'created_at' },
      { header: 'Stage', key: 'stage' },
      { header: 'Instructions / Description', key: 'instructions' },
    ];
    const rows = filteredTasks.map((t) => {
      const dInfo = computeFieldTaskDelay(t, nowTimestamp);
      const cDur = computeTaskCheckDuration(t, nowTimestamp);
      const stageVal = t.form_details?.task_stage || t.form_details?.lead_status || t.form_details?.lead_status_at_assign || '';
      const instructions = String(t.form_details?.description || t.form_details?.issue_description || '').trim();
      return {
        task_code: t.task_code || '—',
        task_type: t.task_type || '—',
        party_name: t.party_name || '—',
        party_phone: t.party_phone || '—',
        party_address: t.party_address || '—',
        priority: String(t.priority || 'MEDIUM').toUpperCase(),
        status: String(t.status || 'SCHEDULED').toUpperCase(),
        assigned_to_name: t.assigned_to_name || '—',
        assigned_by_name: t.assigned_by_name || '—',
        scheduled_start: formatISTDateTime(t.scheduled_start_time),
        scheduled_end: t.scheduled_end_time ? formatISTDateTime(t.scheduled_end_time) : '—',
        delay_status: dInfo.label,
        delay_duration: dInfo.durationText,
        check_in: t.actual_start_time ? formatISTDateTime(t.actual_start_time) : '—',
        check_out: t.actual_end_time ? formatISTDateTime(t.actual_end_time) : '—',
        check_duration: cDur.text,
        created_at: formatISTDateTime(t.created_at),
        stage: stageVal || '—',
        instructions: instructions || '—',
      };
    });
    const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    downloadCsvRows({ filename: `Field_Tasks_${viewScope}_${todayStr}.csv`, headers, rows });
  };

  const openEditModal = (task) => {
    setEditingTask(task);
    setEditExecId(task.assigned_to_user_id || '');
    setEditPurpose(task.task_type || 'Lead Data Pipeline');
    setEditStage(task.form_details?.task_stage || task.form_details?.lead_status || '');
    setEditPriority(String(task.priority || 'MEDIUM').toUpperCase());
    setEditStatus(String(task.status || 'SCHEDULED').toUpperCase());
    setEditDateLocal(formatIsoToDatetimeLocalIST(task.scheduled_start_time));
    setEditPartyPhone(task.party_phone || '');
    setEditPartyAddress(task.party_address || '');
    setEditDesc(task.form_details?.description || task.form_details?.issue_description || '');
    setEditError('');
  };

  const handleSaveTaskEdit = async (e) => {
    e.preventDefault();
    if (!editingTask) return;
    if (!editExecId) {
      setEditError('Please select a Field Executive.');
      return;
    }
    const cleanDesc = editDesc.trim();
    if (!cleanDesc) {
      setEditError('Please enter Task Description / Instructions.');
      return;
    }

    setEditSaving(true);
    setEditError('');
    try {
      const scheduledIso = parseDatetimeLocalISTToIso(editDateLocal);
      const res = await updateFieldTask({
        taskId: editingTask.id,
        actorUserId: effectiveUserId,
        updates: {
          assigned_to_user_id: editExecId,
          task_type: editPurpose.trim() || editingTask.task_type,
          priority: editPriority,
          status: editStatus,
          ...(scheduledIso ? { scheduled_start_time: scheduledIso } : {}),
          party_phone: editPartyPhone.trim(),
          party_address: editPartyAddress.trim(),
          form_details: {
            description: cleanDesc,
            ...(editStage.trim() ? { task_stage: editStage.trim() } : {}),
          },
        },
      });
      if (res?.success) {
        setEditingTask(null);
        if (res.task) {
          const updatedList = mergeFieldTasksDelta(tasksRef.current, [res.task], null);
          tasksRef.current = updatedList;
          setSyncState((prev) => ({
            scopeKey,
            tasks: updatedList,
            syncedAt: syncedAtRef.current || prev.syncedAt,
            hasFetched: true,
            error: '',
            syncing: prev.syncing,
          }));
          void saveLocalFieldTasksCache(scopeKey, { tasks: updatedList, syncedAt: syncedAtRef.current });
        }
        await fetchTasks({ forceFull: false, includeMeta: false });
      } else {
        setEditError(res?.error || 'Failed to update task.');
      }
    } catch (err) {
      setEditError(err?.message || 'Error updating task.');
    } finally {
      setEditSaving(false);
    }
  };

  const handleTaskTypeChange = (formId) => {
    setSelectedTaskType(formId);
    const found = forms.find((f) => f.id === formId);
    setSelectedForm(found || null);
    setDynamicFormValues({});
  };

  const handleAddAdditionalField = () => {
    setAdditionalFields([...additionalFields, { name: '', value: '' }]);
  };

  const handleCreateTask = async (e) => {
    e.preventDefault();
    if (!customerName.trim() || !assignedEmployeeId) {
      alert('Please fill Party Name and Assign to Employee');
      return;
    }

    setSubmitLoading(true);
    try {
      const taskTypeLabel =
        selectedForm?.title ||
        (selectedTaskType === 'lead_pipeline'
          ? 'Lead Data Pipeline'
          : selectedTaskType === 'order_pipeline'
            ? 'Order to Delivery Pipeline'
            : selectedTaskType === 'complaint_pipeline'
              ? 'Complaint & Service Pipeline'
              : 'Lead Data Pipeline');

      const res = await createFieldTask({
        company,
        branch_code: branchCode,
        tenant_id: tenantId || null,
        form_id: selectedForm?.id || null,
        task_type: taskTypeLabel,
        party_name: customerName,
        party_phone: customerPhone,
        party_address: customerAddress,
        assigned_by_user_id: effectiveUserId,
        assigned_to_user_id: assignedEmployeeId,
        priority,
        scheduled_start_time: parseDatetimeLocalISTToIso(startTime) || new Date().toISOString(),
        scheduled_end_time: parseDatetimeLocalISTToIso(endTime),
        form_details: {
          description,
          ...dynamicFormValues,
        },
        additional_fields: additionalFields.filter((f) => f.name.trim()),
      });

      if (res.success) {
        const codeSuffix = res.task?.task_code ? ` (Task ID: ${res.task.task_code})` : '';
        alert(`Field Task Created and Assigned Successfully!${codeSuffix}`);
        setIsCreating(false);
        setCustomerName('');
        setCustomerAddress('');
        setCustomerPhone('');
        setDescription('');
        setPriority('MEDIUM');
        setStartTime('');
        setEndTime('');
        setSelectedTaskType('');
        setSelectedForm(null);
        setDynamicFormValues({});
        setAdditionalFields([]);
        await fetchTasks({ forceFull: false, includeMeta: false });
      } else {
        alert(res.error || 'Failed to create task');
      }
    } catch (err) {
      alert(err.message || 'Error creating task');
    } finally {
      setSubmitLoading(false);
    }
  };

  const renderResizableHeader = (colKey, label) => (
    <th
      key={colKey}
      className="sticky top-0 z-10 bg-canvas text-ink text-[0.73rem] font-bold uppercase tracking-[0.03em] p-2 text-left min-w-[80px] box-border border-b border-solid border-line [overflow-wrap:anywhere] select-none"
      style={colKey === lastColumn ? undefined : { width: colWidths[colKey] }}
    >
      <div className="flex items-center justify-between pr-1.5">
        <span>{label}</span>
      </div>
      {colKey !== lastColumn && (
        <ColumnResizer colKey={colKey} isResizing={resizingCol === colKey}
          onResizeStart={handleResizeStart} onReset={resetColWidth} />
      )}
    </th>
  );

  return (
    <div data-spc-module-theme className="min-w-0 w-full bg-canvas text-ink [&_input]:box-border [&_select]:box-border [&_select]:max-w-full [&_td]:[overflow-wrap:anywhere]">
      {/* Top Header */}
      <div className="crm-saas-card flex justify-between items-center flex-wrap gap-2 mb-2 px-3 py-2">
        <div className="min-w-0">
          <h2 className="text-base md:text-xl font-bold m-0 text-ink flex items-center gap-2">
            <Calendar size={22} className="text-accent shrink-0" />
            <span>Field Tasks Manager</span>
          </h2>
          <p className="mt-1 mb-0 text-[13px] text-muted hidden md:block">
            Track visits and reassign tasks by lead or party.
          </p>
        </div>
        {!isCreating && (
          <div className="flex items-center gap-2 flex-wrap max-sm:[&>button]:px-2">
            {/* Export Excel Button */}
            <ExportSplitButton
              size="sm"
              label="Export"
              onExportExcel={handleExportExcel}
              onExportCsv={handleExportCsv}
              filteredCount={filteredTasks.length}
              totalCount={tasks.length}
              exporting={exportingExcel}
              disabled={exportingExcel || filteredTasks.length === 0}
              title={`Export ${filteredTasks.length} filtered field tasks to Excel or CSV`}
            />

            <button
              type="button"
              title="Refresh tasks"
              onClick={() => fetchTasks({ forceFull: true, includeMeta: true })}
              disabled={loading || syncing}
              className="crm-saas-btn-secondary px-3.5 py-2 bg-surface text-ink border border-solid border-line rounded-md cursor-pointer font-semibold text-[13px] inline-flex items-center gap-1.5 transition"
            >
              <RefreshCw size={14} className={(loading || syncing) ? 'animate-spin' : ''} />
              <span className="max-sm:sr-only">Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => setIsCreating(true)}
              className="crm-saas-btn-primary border-0 px-4 py-2 bg-accent hover:bg-accent-hover text-white rounded-md cursor-pointer font-semibold text-[13px] inline-flex items-center gap-1.5 shadow-xs transition"
            >
              <Plus size={16} /> <span>Create Task</span>
            </button>
          </div>
        )}
      </div>

      {/* CREATE TASK VIEW */}
      {isCreating ? (
        <div className="crm-saas-card bg-surface rounded-lg border border-solid border-line shadow-xs p-3">
          <div className="flex items-center gap-3 mb-2 border-b border-solid border-line pb-3">
            <button
              type="button"
              onClick={() => setIsCreating(false)}
              className="crm-saas-btn-secondary bg-surface border border-solid border-line text-ink px-2.5 py-1.5 rounded-md cursor-pointer flex items-center shadow-xs"
            >
              <ArrowLeft size={16} />
            </button>
            <h3 className="m-0 text-[1.1rem] font-bold text-ink">Tasks - Create Task</h3>
          </div>

          <form onSubmit={handleCreateTask}>
            {/* Row 1: Task Type & Customer */}
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,270px),1fr))] gap-2 mb-2">
              <div>
                <label className="text-[0.8rem] font-semibold text-muted block mb-1.5">Task Type*</label>
                <select
                  value={selectedTaskType}
                  onChange={(e) => handleTaskTypeChange(e.target.value)}
                  className="crm-saas-input w-full px-3 py-2 bg-surface border border-solid border-line text-ink rounded-md text-[0.875rem]"
                  required
                >
                  <option value="">-- Select Task Type --</option>
                  <option value="lead_pipeline">Lead Data Pipeline</option>
                  <option value="order_pipeline">Order to Delivery Pipeline</option>
                  <option value="complaint_pipeline">Complaint &amp; Service Pipeline</option>
                  {forms.map((f) => (
                    <option key={f.id} value={f.id}>{f.title}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[0.8rem] font-semibold text-muted block mb-1.5">Customer / Party Name*</label>
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="e.g. Sharma Traders, Noida"
                  className="crm-saas-input w-full px-3 py-2 bg-surface border border-solid border-line text-ink rounded-md text-[0.875rem]"
                  required
                />
              </div>
            </div>

            {/* Row 2: Customer Address & Phone */}
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,270px),1fr))] gap-2 mb-2">
              <div>
                <label className="text-[0.8rem] font-semibold text-muted block mb-1.5">Party Address</label>
                <input
                  type="text"
                  value={customerAddress}
                  onChange={(e) => setCustomerAddress(e.target.value)}
                  placeholder="Street, City, PIN Code"
                  className="crm-saas-input w-full px-3 py-2 bg-surface border border-solid border-line text-ink rounded-md text-[0.875rem]"
                />
              </div>

              <div>
                <label className="text-[0.8rem] font-semibold text-muted block mb-1.5">Contact Mobile</label>
                <input
                  type="text"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="+91 XXXXX XXXXX"
                  className="crm-saas-input w-full px-3 py-2 bg-surface border border-solid border-line text-ink rounded-md text-[0.875rem] tabular-nums"
                />
              </div>
            </div>

            {/* Row 3: Priority & Assign to Employee */}
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,270px),1fr))] gap-2 mb-2">
              <div>
                <label className="text-[0.8rem] font-semibold text-muted block mb-1.5">Priority*</label>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value)}
                  className="crm-saas-input w-full px-3 py-2 bg-surface border border-solid border-line text-ink rounded-md text-[0.875rem]"
                >
                  <option value="CRITICAL">🔴 Critical</option>
                  <option value="URGENT">🟠 Urgent</option>
                  <option value="HIGH">🟡 High</option>
                  <option value="MEDIUM">🔵 Medium</option>
                  <option value="LOW">🟢 Low</option>
                </select>
              </div>

              <div>
                <label className="text-[0.8rem] font-semibold text-muted block mb-1.5">Assign to Employee*</label>
                <select
                  value={assignedEmployeeId}
                  onChange={(e) => setAssignedEmployeeId(e.target.value)}
                  className="crm-saas-input w-full px-3 py-2 bg-surface border border-solid border-line text-ink rounded-md text-[0.875rem]"
                  required
                >
                  <option value="">-- Select Field Person --</option>
                  {teamMembers.map((m) => {
                    const memberId = m.user_id || m.id;
                    return (
                      <option key={memberId} value={memberId}>
                        {m.emp_name || m.name || m.email} ({m.role || 'Field Staff'})
                      </option>
                    );
                  })}
                </select>
              </div>
            </div>

            {/* Row 4: Start Time & End Time */}
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,270px),1fr))] gap-2 mb-2">
              <div>
                <label className="text-[0.8rem] font-semibold text-muted block mb-1.5">Start Time (IST)*</label>
                <input
                  type="datetime-local"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="crm-saas-input w-full px-3 py-2 bg-surface border border-solid border-line text-ink rounded-md text-[0.875rem] tabular-nums"
                  required
                />
              </div>

              <div>
                <label className="text-[0.8rem] font-semibold text-muted block mb-1.5">End Time (IST)</label>
                <input
                  type="datetime-local"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  className="crm-saas-input w-full px-3 py-2 bg-surface border border-solid border-line text-ink rounded-md text-[0.875rem] tabular-nums"
                />
              </div>
            </div>

            {/* DYNAMIC CUSTOM FORM FIELDS */}
            {selectedForm && selectedForm.fields && selectedForm.fields.length > 0 && (
              <div className="bg-canvas p-4 rounded-lg border border-solid border-line mb-2">
                <h4 className="text-[0.9rem] font-semibold m-0 mb-3 text-blue-600 dark:text-blue-400">
                  | Custom Fields for {selectedForm.title}
                </h4>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,270px),1fr))] gap-2">
                  {selectedForm.fields.filter((f) => f.stage === 'creator' || !f.stage).map((field) => (
                    <div key={field.id}>
                      <label className="text-[0.8rem] font-semibold text-muted block mb-1.5">
                        {field.label} {field.required && '*'}
                      </label>
                      {field.type === 'list' ? (
                        <select
                          value={dynamicFormValues[field.id] || ''}
                          onChange={(e) => setDynamicFormValues({ ...dynamicFormValues, [field.id]: e.target.value })}
                          className="crm-saas-input w-full px-3 py-2 bg-surface border border-solid border-line text-ink rounded-md text-[0.875rem]"
                          required={field.required}
                        >
                          <option value="">-- Select --</option>
                          {(field.options || []).map((opt) => <option key={opt} value={opt}>{opt}</option>)}
                        </select>
                      ) : (
                        <input
                          type={field.type === 'number' ? 'number' : 'text'}
                          placeholder={field.placeholder || `Please enter ${field.label}`}
                          value={dynamicFormValues[field.id] || ''}
                          onChange={(e) => setDynamicFormValues({ ...dynamicFormValues, [field.id]: e.target.value })}
                          className="crm-saas-input w-full px-3 py-2 bg-surface border border-solid border-line text-ink rounded-md text-[0.875rem]"
                        />
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Description */}
            <div className="mb-2">
              <label className="text-[0.8rem] font-semibold text-muted block mb-1.5">Description / Special Instructions</label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Please enter task description for field executive..."
                className="crm-saas-input w-full px-3 py-2 bg-surface border border-solid border-line text-ink rounded-md text-[0.875rem]"
              />
            </div>

            {/* Additional Fields */}
            <div className="mb-2 border-t border-solid border-line pt-4">
              <div className="flex justify-between items-center mb-3">
                <h4 className="text-[0.9rem] font-semibold m-0 text-muted">| Additional Fields</h4>
                <button
                  type="button"
                  onClick={handleAddAdditionalField}
                  className="px-3 py-1.5 text-xs bg-blue-500/12 hover:bg-blue-500/20 text-blue-600 dark:text-blue-300 border border-solid border-blue-500/30 rounded cursor-pointer font-medium transition-colors"
                >
                  Add More Fields
                </button>
              </div>
              {additionalFields.map((field, idx) => (
                <div key={idx} className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-2">
                  <input
                    type="text"
                    placeholder="Field Name"
                    value={field.name}
                    onChange={(e) => {
                      const updated = [...additionalFields];
                      updated[idx].name = e.target.value;
                      setAdditionalFields(updated);
                    }}
                    className="crm-saas-input px-2.5 py-[7px] bg-surface border border-solid border-line text-ink rounded-md text-[0.825rem]"
                  />
                  <input
                    type="text"
                    placeholder="Field Value"
                    value={field.value}
                    onChange={(e) => {
                      const updated = [...additionalFields];
                      updated[idx].value = e.target.value;
                      setAdditionalFields(updated);
                    }}
                    className="crm-saas-input px-2.5 py-[7px] bg-surface border border-solid border-line text-ink rounded-md text-[0.825rem]"
                  />
                </div>
              ))}
            </div>

            {/* Action Buttons */}
            <div className="flex gap-3 justify-end">
              <button
                type="button"
                onClick={() => setIsCreating(false)}
                className="crm-saas-btn-secondary px-4 py-2 bg-surface border border-solid border-line text-ink rounded-md cursor-pointer font-medium shadow-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitLoading}
                className="crm-saas-btn-primary px-6 py-2 bg-accent hover:bg-accent-hover text-white border-0 rounded-md cursor-pointer font-semibold shadow-xs disabled:opacity-60"
              >
                {submitLoading ? 'Creating Task...' : 'Create & Assign Task'}
              </button>
            </div>
          </form>
        </div>
      ) : (
        /* TASK MANAGEMENT CONSOLE */
        <div className="flex min-w-0 flex-col gap-2">
          {/* Summary KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
            {[
              { key: 'total', label: 'Total Tasks', value: summaryStats.total, tone: 'indigo', icon: Layers, active: statusFilter === 'ALL' && priorityFilter === 'ALL', onClick: () => { setStatusFilter('ALL'); setPriorityFilter('ALL'); } },
              { key: 'scheduled', label: 'Scheduled / Pending', value: summaryStats.scheduled, tone: 'blue', icon: Calendar, active: statusFilter === 'SCHEDULED' && priorityFilter === 'ALL', onClick: () => { setStatusFilter('SCHEDULED'); setPriorityFilter('ALL'); } },
              { key: 'in_progress', label: 'In Progress', value: summaryStats.inProgress, tone: 'amber', icon: Clock, active: statusFilter === 'IN_PROGRESS' && priorityFilter === 'ALL', onClick: () => { setStatusFilter('IN_PROGRESS'); setPriorityFilter('ALL'); } },
              { key: 'completed', label: 'Completed', value: summaryStats.completed, tone: 'emerald', icon: CheckCircle2, active: statusFilter === 'COMPLETED' && priorityFilter === 'ALL', onClick: () => { setStatusFilter('COMPLETED'); setPriorityFilter('ALL'); } },
              { key: 'critical', label: 'Critical / Urgent', value: summaryStats.urgentCritical, tone: 'rose', icon: AlertTriangle, active: priorityFilter === 'CRITICAL' && statusFilter === 'ALL', onClick: () => { setPriorityFilter('CRITICAL'); setStatusFilter('ALL'); }, className: 'last:max-sm:col-span-2' },
            ].map((kpi) => (
              <ExecutiveKpiCard
                key={kpi.key}
                label={kpi.label}
                value={kpi.value}
                icon={kpi.icon}
                tone={kpi.tone}
                active={kpi.active}
                onClick={kpi.onClick}
                className={kpi.className || ''}
              />
            ))}
          </div>

          {/* Scope Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="crm-saas-pill-track flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar md:flex-wrap max-w-full box-border">
              {[
                { id: 'assigned_by_me', label: 'Created by Me' },
                { id: 'all_team', label: 'All Team Tasks' },
                { id: 'assigned_to_me', label: 'Assigned to Me' },
              ].map((tab) => {
                const active = viewScope === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setViewScope(tab.id);
                      setLeadFilter(null);
                    }}
                    className={`px-[9px] py-[7px] rounded-md border-0 cursor-pointer text-[0.8rem] font-bold shrink-0 whitespace-nowrap transition-colors ${
                      active
                        ? 'bg-accent text-white shadow-xs'
                        : 'bg-transparent text-muted hover:text-ink'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {leadFilter && (
              <div className="inline-flex items-center gap-2 bg-blue-500/12 border border-solid border-blue-500/30 text-blue-700 dark:text-blue-300 px-3 py-1.5 rounded-full text-[0.78rem] font-bold">
                <span>Showing all tasks for: {leadFilter.name || 'Selected Lead'}</span>
                <button
                  type="button"
                  onClick={() => setLeadFilter(null)}
                  className="bg-transparent border-0 text-blue-600 dark:text-blue-300 cursor-pointer p-0 inline-flex items-center hover:opacity-75"
                  title="Show all leads"
                >
                  <X size={14} />
                </button>
              </div>
            )}
          </div>

          {/* Global Universal Search & Filter Bar */}
          {(() => {
            const hasFieldFilter = Boolean(searchTerm || statusFilter !== 'ALL' || priorityFilter !== 'ALL' || purposeFilter !== 'ALL' || execFilter !== 'ALL' || datePreset !== 'all' || dateFrom || dateTo || leadFilter || activeRuleCount > 0);
            const resetFieldFilters = () => {
              setSearchTerm('');
              setStatusFilter('ALL');
              setPriorityFilter('ALL');
              setPurposeFilter('ALL');
              setExecFilter('ALL');
              setDateFieldMode('scheduled');
              setDatePreset('all');
              setDateFrom('');
              setDateTo('');
              setLeadFilter(null);
              setFilterRules({});
              setFilterConditionType('AND');
            };
            const fieldActiveCount =
              (statusFilter !== 'ALL' ? 1 : 0) +
              (priorityFilter !== 'ALL' ? 1 : 0) +
              (purposeFilter !== 'ALL' ? 1 : 0) +
              (execFilter !== 'ALL' ? 1 : 0) +
              (datePreset !== 'all' || dateFrom || dateTo ? 1 : 0) +
              activeRuleCount;

            return (
              <UniversalFilterBar
                searchValue={searchTerm}
                onSearchChange={setSearchTerm}
                searchPlaceholder="Search Task ID, Party/Lead, Phone, Instructions, Executive..."
                searchAriaLabel="Search field tasks"
                filterSheetTitle="Field Task Filters"
                moreMenuTitle="Task Controls"
                activeFilterCount={fieldActiveCount}
                onReset={hasFieldFilter ? resetFieldFilters : undefined}
                filters={
                  <>
                    <select
                      aria-label="Task status"
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value)}
                      className={UFB_SELECT_CLASS}
                    >
                      <option value="ALL">All Statuses</option>
                      <option value="SCHEDULED">Scheduled</option>
                      <option value="PENDING">Pending</option>
                      <option value="IN_PROGRESS">In Progress</option>
                      <option value="COMPLETED">Completed</option>
                      <option value="CANCELLED">Cancelled</option>
                    </select>

                    <select
                      aria-label="Task priority"
                      value={priorityFilter}
                      onChange={(e) => setPriorityFilter(e.target.value)}
                      className={UFB_SELECT_CLASS}
                    >
                      <option value="ALL">All Priorities</option>
                      <option value="CRITICAL">🔴 Critical</option>
                      <option value="URGENT">🟠 Urgent</option>
                      <option value="HIGH">🟡 High</option>
                      <option value="MEDIUM">🔵 Medium</option>
                      <option value="LOW">🟢 Low</option>
                    </select>

                    <DateRangePicker
                      preset={datePreset}
                      startDate={dateFrom}
                      endDate={dateTo}
                      allowAllTime={true}
                      onChange={({ preset, startDate, endDate }) => {
                        setDatePreset(preset || 'all');
                        setDateFrom(startDate || '');
                        setDateTo(endDate || '');
                      }}
                      title={dateFieldMode === 'created' ? 'Filter by Task Created Timestamp (IST)' : 'Filter by Scheduled Date (IST)'}
                      style={{
                        height: '36px',
                        padding: '0 0.7rem',
                        borderRadius: '8px',
                        border: '1px solid var(--border-light)',
                        fontSize: '0.8rem',
                        fontWeight: 600,
                      }}
                    />
                  </>
                }
                moreFilters={
                  <>
                    <select
                      aria-label="Task type"
                      value={purposeFilter}
                      onChange={(e) => setPurposeFilter(e.target.value)}
                      className={`${UFB_SELECT_CLASS} w-full`}
                    >
                      <option value="ALL">All Task Types</option>
                      {availablePurposes.map((p) => (
                        <option key={p} value={p}>{p}</option>
                      ))}
                    </select>

                    <select
                      aria-label="Field executive"
                      value={execFilter}
                      onChange={(e) => setExecFilter(e.target.value)}
                      className={`${UFB_SELECT_CLASS} w-full`}
                    >
                      <option value="ALL">All Field Executives</option>
                      {availableExecutives.map((ex) => (
                        <option key={ex.id} value={ex.id}>{ex.name}</option>
                      ))}
                    </select>

                    <div
                      className="crm-saas-pill-track inline-flex bg-raised border border-solid border-line rounded-lg p-0.5 w-full"
                      title="Choose whether the date filter checks Scheduled Date or Task Created Timestamp"
                    >
                      {[
                        { id: 'scheduled', label: 'Scheduled' },
                        { id: 'created', label: 'Created' },
                      ].map((opt) => {
                        const active = dateFieldMode === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setDateFieldMode(opt.id)}
                            className={`flex-1 px-2.5 py-1.5 rounded-md border-0 text-xs font-bold cursor-pointer transition-colors ${
                              active
                                ? 'bg-accent text-white'
                                : 'bg-transparent text-muted hover:text-ink'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </>
                }
                actions={
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setShowFilterModal((prev) => !prev);
                        setShowColumnModal(false);
                      }}
                      className={`h-9 inline-flex items-center gap-[5px] px-3 rounded-lg border border-solid border-line text-[0.8rem] font-semibold cursor-pointer shadow-xs transition-colors whitespace-nowrap ${
                        showFilterModal
                          ? 'bg-accent text-white'
                          : activeRuleCount > 0
                            ? 'bg-blue-500/12 text-blue-600 dark:text-blue-300'
                            : 'bg-surface text-ink hover:bg-raised'
                      }`}
                      title="Advanced Multi-Column Filters"
                    >
                      <Filter size={13} color="currentColor" />
                      <span>Filters</span>
                      {activeRuleCount > 0 && (
                        <span
                          className={`inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full text-[0.68rem] font-extrabold tabular-nums ${
                            showFilterModal
                              ? 'bg-surface text-blue-600 dark:text-blue-300'
                              : 'bg-accent text-white'
                          }`}
                        >
                          {activeRuleCount}
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowColumnModal((prev) => !prev);
                        setShowFilterModal(false);
                      }}
                      className={`h-9 inline-flex items-center gap-[5px] px-3 rounded-lg border border-solid border-line text-[0.8rem] font-semibold cursor-pointer shadow-xs transition-colors whitespace-nowrap ${
                        showColumnModal
                          ? 'bg-accent text-white'
                          : 'bg-surface text-ink hover:bg-raised'
                      }`}
                      title="Choose visible columns & reorder"
                    >
                      <Settings size={13} color="currentColor" />
                      <span>Columns</span>
                    </button>
                  </>
                }
                mobileMoreItems={[
                  {
                    key: 'advanced_filters',
                    label: 'Advanced Filters',
                    icon: Filter,
                    badge: activeRuleCount > 0 ? activeRuleCount : null,
                    onClick: () => { setShowFilterModal(true); setShowColumnModal(false); }
                  },
                  {
                    key: 'columns',
                    label: 'Columns',
                    icon: Settings,
                    onClick: () => { setShowColumnModal(true); setShowFilterModal(false); }
                  }
                ]}
                viewToggle={<TableViewToggle view={layoutMode} onChange={handleToggleLayout} />}
                modals={
                  <>
                    {showFilterModal && (
                      <div className="flex justify-end px-3">
                        <div className="relative">
                          <ErrorBoundary fallback={null}>
                            <MultiColumnFilterModal
                            isOpen={showFilterModal}
                            onClose={() => setShowFilterModal(false)}
                            columns={FILTERABLE_COLUMNS}
                            filterRules={filterRules}
                            conditionType={filterConditionType}
                            getUniqueValues={getFilterUniqueValues}
                            onApply={(newRules, newCond) => {
                              setFilterRules(newRules);
                              setFilterConditionType(newCond);
                            }}
                            onResetAll={() => {
                              setFilterRules({});
                              setFilterConditionType('AND');
                            }}
                          />
                        </ErrorBoundary>
                        </div>
                      </div>
                    )}
                    {showColumnModal && (
                      <div className="flex justify-end px-3">
                        <div className="relative">
                          <ErrorBoundary fallback={null}>
                            <ColumnSelectorModal
                            isOpen={showColumnModal}
                            onClose={() => setShowColumnModal(false)}
                            columns={SELECTOR_COLUMNS}
                            visibleColumns={visibleColumns.filter((k) => k !== 'actions')}
                            onApply={(newVisKeys, newOrderedCols) => {
                              const nextVis = [...newVisKeys, 'actions'];
                              const nextOrder = [
                                ...newOrderedCols.map((c) => c.key),
                                'actions',
                              ];
                              setVisibleColumns(nextVis);
                              setColumnOrder(nextOrder);
                              try {
                                localStorage.setItem(COL_VISIBILITY_STORAGE_KEY, JSON.stringify(nextVis));
                                localStorage.setItem(COL_ORDER_STORAGE_KEY, JSON.stringify(nextOrder));
                              } catch {}
                            }}
                            onReset={() => {
                              const defaultKeys = ALL_COLUMNS_CONFIG.map((c) => c.key);
                              setVisibleColumns(defaultKeys);
                              setColumnOrder(defaultKeys);
                              try {
                                localStorage.removeItem(COL_VISIBILITY_STORAGE_KEY);
                                localStorage.removeItem(COL_ORDER_STORAGE_KEY);
                              } catch {}
                            }}
                          />
                        </ErrorBoundary>
                        </div>
                      </div>
                    )}
                  </>
                }
              />
            );
          })()}

          {loadError && (
            <div className="px-4 py-3 rounded-lg bg-red-500/10 border border-solid border-red-500/30 text-red-700 dark:text-red-300 text-[0.84rem] font-semibold">
              ⚠️ {loadError}
            </div>
          )}

          {/* Tasks Display Card (Table or Tiles) */}
          <div className="crm-saas-card min-w-0 overflow-hidden">
            {layoutMode === 'tiles' ? (
              <div className="p-2 overflow-auto max-h-[clamp(16rem,60dvh,56rem)]">
                {loading ? (
                  <div className="p-12 text-center text-muted">
                    Loading assigned field tasks...
                  </div>
                ) : paginatedTasks.length === 0 ? (
                  <div className="p-12 text-center text-muted">
                    <div className="font-semibold mb-1">No field tasks found in this view.</div>
                    <div className="text-[0.78rem]">Try switching tabs/filters or click &quot;+ Create Task&quot; to assign a new field visit.</div>
                  </div>
                ) : (
                  <div className={`${tileStyles.customGrid} grid grid-cols-[repeat(auto-fill,minmax(min(100%,320px),1fr))] gap-2`}>
                    {paginatedTasks.map((t) => {
                      const pMeta = getPriorityMeta(t.priority);
                      const sMeta = getStatusMeta(t.status);
                      const delayInfo = computeFieldTaskDelay(t, nowTimestamp);
                      const checkDur = computeTaskCheckDuration(t, nowTimestamp);
                      const isSelfCheckIn = String(t.task_code || '').toUpperCase().startsWith('CHK-');
                      const stageVal = t.form_details?.task_stage || t.form_details?.lead_status || t.form_details?.lead_status_at_assign || '';
                      const stageLabel = t.form_details?.task_stage_label || (t.form_details?.lead_status ? 'Lead Status' : 'Stage');
                      const instructions = String(t.form_details?.description || t.form_details?.issue_description || '').trim();

                      return (
                        <div
                          key={t.id}
                          className={`${tileStyles.customCard} crm-saas-card crm-saas-card-interactive bg-surface border border-solid border-line rounded-[10px] p-3 flex flex-col gap-2 transition-all`}
                        >
                          {/* Tile Header: Code, Priority, Status */}
                          <div className="flex justify-between items-center gap-1.5 flex-wrap">
                            <div className={`${tileStyles.customWrap} flex items-center gap-1.5`}>
                              <span
                                className={`font-mono font-extrabold text-[0.75rem] px-[7px] py-0.5 rounded-[5px] border border-solid tabular-nums ${
                                  isSelfCheckIn
                                    ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                                    : 'bg-blue-500/12 text-blue-700 dark:text-blue-300 border-blue-500/30'
                                }`}
                              >
                                {t.task_code || 'TASK'}
                              </span>
                              <span
                                className={`text-[0.68rem] font-semibold ${
                                  isSelfCheckIn ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted'
                                }`}
                              >
                                {isSelfCheckIn ? '🏃 Self Check-In' : '📋 Assigned Task'}
                              </span>
                            </div>
                            <div className={`${tileStyles.customWrap} flex items-center gap-1`}>
                              <span
                                className="text-[0.68rem] font-bold px-1.5 py-px rounded-full border border-solid"
                                style={{
                                  background: pMeta.bg,
                                  color: pMeta.color,
                                  borderColor: pMeta.border,
                                }}
                              >
                                {pMeta.emoji} {pMeta.label}
                              </span>
                              <span
                                className="text-[0.68rem] font-bold px-1.5 py-px rounded-full border border-solid"
                                style={{
                                  background: sMeta.bg,
                                  color: sMeta.color,
                                  borderColor: sMeta.border,
                                }}
                              >
                                {sMeta.label}
                              </span>
                            </div>
                          </div>

                          {/* Party / Customer */}
                          <div>
                            <div className="font-bold text-[0.92rem] text-ink">{t.party_name || 'Lead Party'}</div>
                            {t.party_phone && (
                              <div className="text-xs md:text-[0.74rem] text-muted mt-[3px] flex items-center gap-1 tabular-nums">
                                <Phone size={11} className="text-blue-500 shrink-0" />
                                <span>{t.party_phone}</span>
                              </div>
                            )}
                            {t.party_address && (
                              <div className="text-xs md:text-[0.72rem] text-muted mt-0.5 flex items-start gap-1">
                                <MapPin size={11} className="text-muted shrink-0 mt-0.5" />
                                <span className="overflow-hidden text-ellipsis line-clamp-1">
                                  {t.party_address}
                                </span>
                              </div>
                            )}
                          </div>

                          {/* Purpose & Stage */}
                          <div className="bg-canvas px-[0.65rem] py-2 rounded-md border border-solid border-line text-[0.75rem]">
                            <div className="flex items-center gap-1 font-bold text-ink">
                              <Layers size={12} className="text-blue-500 shrink-0" />
                              <span>{t.task_type || 'Field Visit'}</span>
                            </div>
                            {stageVal && (
                              <div className="mt-[3px] text-blue-600 dark:text-blue-400 font-semibold text-xs md:text-[0.7rem]">
                                {stageLabel}: {stageVal}
                              </div>
                            )}
                            {instructions && (
                              <div className="mt-1 text-muted text-xs md:text-[0.72rem] line-clamp-2 overflow-hidden">
                                {instructions}
                              </div>
                            )}
                          </div>

                          {/* Execution & Assignment Grid */}
                          <div className="grid grid-cols-2 gap-1.5 text-xs md:text-[0.72rem] border-t border-solid border-line pt-[0.45rem]">
                            <div>
                              <span className="text-muted block text-[0.66rem] uppercase">ASSIGNED TO</span>
                              <strong className="text-ink">{t.assigned_to_name}</strong>
                            </div>
                            <div>
                              <span className="text-muted block text-[0.66rem] uppercase">SCHEDULED (IST)</span>
                              <strong className="text-ink tabular-nums">{formatISTDateTime(t.scheduled_start_time)}</strong>
                            </div>
                          </div>

                          {/* Delay & Check Duration Badges */}
                          <div className="grid grid-cols-2 gap-1.5 text-xs md:text-[0.72rem] bg-canvas p-[0.45rem] rounded-md">
                            <div>
                              <span className="text-muted block text-[0.65rem] uppercase">DELAY STATUS</span>
                              <span
                                className="inline-block text-[0.68rem] font-bold px-1.5 py-px rounded mt-0.5 border border-solid"
                                style={{
                                  background: delayInfo.bg,
                                  color: delayInfo.color,
                                  borderColor: delayInfo.border,
                                }}
                              >
                                {delayInfo.label}
                              </span>
                              {delayInfo.durationText !== '—' && (
                                <span
                                  className="ml-[3px] font-bold tabular-nums"
                                  style={{ color: delayInfo.color }}
                                >
                                  ({delayInfo.durationText})
                                </span>
                              )}
                            </div>
                            <div>
                              <span className="text-muted block text-[0.65rem] uppercase">CHECK DURATION</span>
                              <span
                                className={`font-bold tabular-nums ${
                                  checkDur.isActive
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : checkDur.text !== '—'
                                      ? 'text-ink'
                                      : 'text-muted'
                                }`}
                              >
                                {checkDur.text}
                              </span>
                            </div>
                          </div>

                          {/* Check-In / Check-Out Timestamps */}
                          {(t.actual_start_time || t.actual_end_time) && (
                            <div className="grid grid-cols-2 gap-1.5 text-[0.7rem] text-muted tabular-nums">
                              <div>
                                <span>In: </span>
                                <strong className="text-emerald-600 dark:text-emerald-400">{t.actual_start_time ? formatISTDateTime(t.actual_start_time) : '—'}</strong>
                              </div>
                              <div>
                                <span>Out: </span>
                                <strong className="text-violet-600 dark:text-violet-400">{t.actual_end_time ? formatISTDateTime(t.actual_end_time) : '—'}</strong>
                              </div>
                            </div>
                          )}

                          {/* Action Buttons */}
                          <div className={`${tileStyles.customActions} flex justify-end gap-1.5 border-t border-solid border-line pt-2 mt-auto`}>
                            <button
                              type="button"
                              onClick={() => setViewingTask(t)}
                              className="crm-saas-btn-secondary px-[0.65rem] py-[0.35rem] rounded-[5px] border border-solid border-line bg-surface text-ink text-[0.74rem] font-semibold cursor-pointer inline-flex items-center gap-1"
                            >
                              <Eye size={12} /> View
                            </button>
                            {t.can_edit && (
                              <button
                                type="button"
                                onClick={() => openEditModal(t)}
                                className="px-[0.65rem] py-[0.35rem] rounded-[5px] border border-solid border-blue-500/35 bg-blue-500/12 hover:bg-blue-500/20 text-blue-600 dark:text-blue-300 text-[0.74rem] font-bold cursor-pointer inline-flex items-center gap-1 transition-colors"
                              >
                                <Edit3 size={12} /> Edit
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <div className="overflow-auto max-h-[clamp(16rem,60dvh,56rem)]">
                <table
                  aria-label="Field tasks"
                  data-column-resize-managed="true"
                  className="w-full border-collapse table-fixed text-[0.82rem]"
                  style={{ minWidth: tableMinWidth }}
                >
                  <thead className="sticky top-0 z-10">
                    <tr>
                      {orderedColumns.map((col) => renderResizableHeader(col.key, col.label))}
                    </tr>
                  </thead>
                  <tbody>
                    {loading ? (
                      <tr>
                        <td colSpan={orderedColumns.length} className="px-2 py-5 text-center text-muted">
                          Loading assigned field tasks...
                        </td>
                      </tr>
                    ) : paginatedTasks.length === 0 ? (
                      <tr>
                        <td colSpan={orderedColumns.length} className="px-2 py-5 text-center text-muted">
                          <div className="font-semibold mb-1">No field tasks found in this view.</div>
                          <div className="text-[0.78rem]">Try switching tabs/filters or click &quot;+ Create Task&quot; to assign a new field visit.</div>
                        </td>
                      </tr>
                    ) : (
                      paginatedTasks.map((t) => {
                        const pMeta = getPriorityMeta(t.priority);
                        const sMeta = getStatusMeta(t.status);
                        const delayInfo = computeFieldTaskDelay(t, nowTimestamp);
                        const partyKey = t.lead_id || `name:${String(t.party_name || '').trim().toLowerCase()}`;
                        const samePartyCount = partyTaskCounts.get(partyKey) || 1;
                        const stageVal = t.form_details?.task_stage || t.form_details?.lead_status || t.form_details?.lead_status_at_assign || '';
                        const stageLabel = t.form_details?.task_stage_label || (t.form_details?.lead_status ? 'Lead Status' : 'Stage');
                        const instructions = String(t.form_details?.description || t.form_details?.issue_description || '').trim();

                        const renderCell = (colKey) => {
                          switch (colKey) {
                            case 'task_code': {
                              const isSelfCheckIn = String(t.task_code || '').toUpperCase().startsWith('CHK-');
                              return (
                                <td key={colKey} className="px-2 py-[7px] overflow-hidden">
                                  <span
                                    className={`inline-block font-mono font-extrabold text-[0.75rem] px-[7px] py-0.5 rounded-[5px] border border-solid tabular-nums ${
                                      isSelfCheckIn
                                        ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                                        : 'bg-blue-500/12 text-blue-700 dark:text-blue-300 border-blue-500/30'
                                    }`}
                                  >
                                    {t.task_code || 'TASK'}
                                  </span>
                                  <div
                                    className={`text-[0.66rem] font-bold mt-[3px] ${
                                      isSelfCheckIn ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted'
                                    }`}
                                  >
                                    {isSelfCheckIn ? '🏃 Self Check-In' : '📋 Assigned Task'}
                                  </div>
                                  {samePartyCount > 1 && !leadFilter && (
                                    <div className="mt-1">
                                      <button
                                        type="button"
                                        onClick={() => setLeadFilter({ id: t.lead_id || null, name: t.party_name })}
                                        className="text-[0.68rem] font-bold text-blue-600 dark:text-blue-300 bg-blue-500/12 hover:bg-blue-500/20 border border-solid border-blue-500/30 rounded-full px-1.5 py-px cursor-pointer inline-flex items-center gap-0.5 tabular-nums transition-colors"
                                        title="Click to see all tasks assigned to this Lead / Party"
                                      >
                                        <Filter size={9} />
                                        {samePartyCount} tasks
                                      </button>
                                    </div>
                                  )}
                                </td>
                              );
                            }
                            case 'party':
                              return (
                                <td key={colKey} className="px-2 py-[7px] overflow-hidden">
                                  <div className="font-bold text-ink break-words">{t.party_name || 'Lead Party'}</div>
                                  {t.party_phone && (
                                    <div className="text-[0.73rem] text-muted mt-0.5 flex items-center gap-1 tabular-nums">
                                      <Phone size={11} className="text-blue-500 shrink-0" />
                                      <span>{t.party_phone}</span>
                                    </div>
                                  )}
                                  {t.party_address && (
                                    <div className="text-[0.71rem] text-muted mt-0.5 overflow-hidden text-ellipsis whitespace-nowrap" title={t.party_address}>
                                      <MapPin size={10} className="mr-[3px] inline align-middle" />
                                      {t.party_address}
                                    </div>
                                  )}
                                </td>
                              );
                            case 'purpose':
                              return (
                                <td key={colKey} className="px-2 py-[7px] overflow-hidden">
                                  <div className="font-bold text-ink flex items-center gap-1">
                                    <Layers size={12} className="text-blue-500 shrink-0" />
                                    <span>{t.task_type || 'Field Visit'}</span>
                                  </div>
                                  {stageVal && (
                                    <div
                                      className="mt-1 text-[0.7rem] font-semibold text-blue-600 dark:text-blue-300 bg-blue-500/10 border border-solid border-blue-500/25 rounded-[5px] px-1.5 py-0.5 inline-block max-w-full overflow-hidden text-ellipsis whitespace-nowrap"
                                      title={`${stageLabel}: ${stageVal}`}
                                    >
                                      {stageLabel}: {stageVal}
                                    </div>
                                  )}
                                  {instructions && (
                                    <div className="mt-1 text-[0.73rem] text-muted line-clamp-2 overflow-hidden" title={instructions}>
                                      {instructions}
                                    </div>
                                  )}
                                </td>
                              );
                            case 'priority':
                              return (
                                <td key={colKey} className="px-2 py-[7px]">
                                  <span
                                    className="inline-block text-[0.71rem] font-bold px-2 py-0.5 rounded-full border border-solid whitespace-nowrap"
                                    style={{
                                      background: pMeta.bg,
                                      color: pMeta.color,
                                      borderColor: pMeta.border,
                                    }}
                                  >
                                    {pMeta.emoji} {pMeta.label.toUpperCase()}
                                  </span>
                                </td>
                              );
                            case 'assigned_to':
                              return (
                                <td key={colKey} className="px-2 py-[7px]">
                                  <div className="font-semibold text-ink flex items-center gap-1">
                                    <User size={12} className="text-muted shrink-0" />
                                    <span>{t.assigned_to_name}</span>
                                  </div>
                                </td>
                              );
                            case 'assigned_by':
                              return (
                                <td key={colKey} className="px-2 py-[7px] text-muted">
                                  <div>{t.assigned_by_name}</div>
                                  <div className="text-[0.69rem] text-muted mt-0.5 tabular-nums">
                                    {formatISTDateTime(t.created_at)}
                                  </div>
                                </td>
                              );
                            case 'scheduled':
                              return (
                                <td key={colKey} className="px-2 py-[7px] text-ink font-semibold tabular-nums">
                                  <div className="flex items-center gap-1">
                                    <Clock size={12} className="text-blue-500 shrink-0" />
                                    <span>{formatISTDateTime(t.scheduled_start_time)}</span>
                                  </div>
                                </td>
                              );
                            case 'delay_status':
                              return (
                                <td key={colKey} className="px-2 py-[7px]">
                                  <span
                                    className="inline-block text-[0.71rem] font-bold px-2 py-0.5 rounded-full border border-solid whitespace-nowrap"
                                    style={{
                                      background: delayInfo.bg,
                                      color: delayInfo.color,
                                      borderColor: delayInfo.border,
                                    }}
                                  >
                                    {delayInfo.label}
                                  </span>
                                </td>
                              );
                            case 'delay_duration':
                              return (
                                <td
                                  key={colKey}
                                  className="px-2 py-[7px] font-semibold text-[0.75rem] whitespace-nowrap tabular-nums"
                                  style={delayInfo.isDelayed ? { color: delayInfo.color } : undefined}
                                >
                                  <span className={delayInfo.isDelayed ? '' : 'text-muted'}>{delayInfo.durationText}</span>
                                </td>
                              );
                            case 'check_in':
                              return (
                                <td
                                  key={colKey}
                                  className={`px-2 py-[7px] text-[0.75rem] whitespace-nowrap tabular-nums ${
                                    t.actual_start_time ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted'
                                  }`}
                                >
                                  {t.actual_start_time ? (
                                    <div className="flex items-center gap-1">
                                      <Clock size={12} className="text-emerald-500 shrink-0" />
                                      <span>{formatISTDateTime(t.actual_start_time)}</span>
                                    </div>
                                  ) : '—'}
                                </td>
                              );
                            case 'check_out':
                              return (
                                <td
                                  key={colKey}
                                  className={`px-2 py-[7px] text-[0.75rem] whitespace-nowrap tabular-nums ${
                                    t.actual_end_time ? 'text-violet-600 dark:text-violet-400' : 'text-muted'
                                  }`}
                                >
                                  {t.actual_end_time ? (
                                    <div className="flex items-center gap-1">
                                      <Clock size={12} className="text-violet-500 shrink-0" />
                                      <span>{formatISTDateTime(t.actual_end_time)}</span>
                                    </div>
                                  ) : '—'}
                                </td>
                              );
                            case 'check_duration': {
                              const cDur = computeTaskCheckDuration(t, nowTimestamp);
                              return (
                                <td
                                  key={colKey}
                                  className={`px-2 py-[7px] font-semibold text-[0.75rem] whitespace-nowrap tabular-nums ${
                                    cDur.isActive
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : cDur.text !== '—'
                                        ? 'text-ink'
                                        : 'text-muted'
                                  }`}
                                >
                                  {cDur.text}
                                </td>
                              );
                            }
                            case 'status':
                              return (
                                <td key={colKey} className="px-2 py-[7px]">
                                  <span
                                    className="inline-block text-[0.71rem] font-bold px-2 py-0.5 rounded-full border border-solid whitespace-nowrap"
                                    style={{
                                      background: sMeta.bg,
                                      color: sMeta.color,
                                      borderColor: sMeta.border,
                                    }}
                                  >
                                    {sMeta.label}
                                  </span>
                                </td>
                              );
                            case 'actions':
                              return (
                                <td key={colKey} className="px-2 py-[7px]">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <button
                                      type="button"
                                      onClick={() => setViewingTask(t)}
                                      className="crm-saas-btn-secondary px-2 py-1 rounded-[5px] border border-solid border-line bg-surface text-ink text-[0.73rem] font-semibold cursor-pointer inline-flex items-center gap-1"
                                      title="View full task details"
                                    >
                                      <Eye size={12} /> View
                                    </button>
                                    {t.can_edit && (
                                      <button
                                        type="button"
                                        onClick={() => openEditModal(t)}
                                        className="px-2 py-1 rounded-[5px] border border-solid border-blue-500/35 bg-blue-500/12 hover:bg-blue-500/20 text-blue-600 dark:text-blue-300 text-[0.73rem] font-bold cursor-pointer inline-flex items-center gap-1 transition-colors"
                                        title="Edit, Reassign, Reschedule or Cancel task"
                                      >
                                        <Edit3 size={12} /> Edit
                                      </button>
                                    )}
                                  </div>
                                </td>
                              );
                            default:
                              return null;
                          }
                        };

                        return (
                          <tr key={t.id} className="border-b border-solid border-line align-top hover:bg-raised/60 transition-colors">
                            {orderedColumns.map((col) => renderCell(col.key))}
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            )}

              <StandardTablePagination
                currentPage={effectivePage}
                totalRecords={filteredTasks.length}
                pageSize={pageSize}
                onPageChange={(p) => setPageState({ page: p, key: filterKey })}
                onPageSizeChange={(sz) => {
                  setPageSize(sz);
                  setPageState({ page: 1, key: '' });
                }}
              />
          </div>
        </div>
      )}

      {/* VIEW TASK DETAILS MODAL */}
      {viewingTask && (
        <div className="crm-saas-modal-backdrop fixed inset-0 z-[10020] flex items-center justify-center p-4">
          <div className="crm-saas-modal bg-surface rounded-xl w-[min(520px,94vw)] max-h-[88vh] overflow-y-auto p-3 box-border shadow-2xl flex flex-col gap-3 border border-solid border-line">
            <div className="flex justify-between items-center border-b border-solid border-line pb-2.5">
              <div className="flex items-center gap-2">
                <span
                  className={`font-mono font-extrabold px-2 py-0.5 rounded-md text-[13px] border border-solid tabular-nums ${
                    String(viewingTask.task_code || '').toUpperCase().startsWith('CHK-')
                      ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                      : 'bg-blue-500/12 text-blue-700 dark:text-blue-300 border-blue-500/30'
                  }`}
                >
                  {viewingTask.task_code || 'TASK'}
                </span>
                <strong className="text-[15px] text-ink">{viewingTask.party_name}</strong>
              </div>
              <button
                type="button"
                onClick={() => setViewingTask(null)}
                className="bg-transparent border-0 cursor-pointer text-muted hover:text-ink p-1 rounded"
              >
                <X size={18} />
              </button>
            </div>

            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,210px),1fr))] gap-2 text-[12.5px]">
              <div><span className="text-muted">Status:</span> <strong>{getStatusMeta(viewingTask.status).label}</strong></div>
              <div>
                <span className="text-muted">Priority:</span>{' '}
                <strong>{getPriorityMeta(viewingTask.priority).emoji} {getPriorityMeta(viewingTask.priority).label.toUpperCase()}</strong>
              </div>
              <div><span className="text-muted">Purpose / Type:</span> <strong>{viewingTask.task_type}</strong></div>
              <div><span className="text-muted">Assigned To:</span> <strong>{viewingTask.assigned_to_name}</strong></div>
              <div><span className="text-muted">Assigned By:</span> <strong>{viewingTask.assigned_by_name}</strong></div>
              <div className="tabular-nums"><span className="text-muted">Scheduled (IST):</span> <strong>{formatISTDateTime(viewingTask.scheduled_start_time)}</strong></div>
              {(() => {
                const dInfo = computeFieldTaskDelay(viewingTask, nowTimestamp);
                return (
                  <>
                    <div>
                      <span className="text-muted">Delay Status:</span>{' '}
                      <span
                        className="inline-block text-[0.72rem] font-bold px-[7px] py-px rounded-full border border-solid"
                        style={{
                          background: dInfo.bg,
                          color: dInfo.color,
                          borderColor: dInfo.border,
                        }}
                      >
                        {dInfo.label}
                      </span>
                    </div>
                    <div className="tabular-nums">
                      <span className="text-muted">Delay Duration:</span>{' '}
                      <strong style={dInfo.isDelayed ? { color: dInfo.color } : undefined}>{dInfo.durationText}</strong>
                    </div>
                  </>
                );
              })()}
              <div className="tabular-nums">
                <span className="text-muted">Check-In (IST):</span>{' '}
                <strong className={viewingTask.actual_start_time ? 'text-emerald-600 dark:text-emerald-400' : 'text-ink'}>
                  {viewingTask.actual_start_time ? formatISTDateTime(viewingTask.actual_start_time) : 'Not Checked In'}
                </strong>
              </div>
              <div className="tabular-nums">
                <span className="text-muted">Check-Out (IST):</span>{' '}
                <strong className={viewingTask.actual_end_time ? 'text-violet-600 dark:text-violet-400' : 'text-ink'}>
                  {viewingTask.actual_end_time ? formatISTDateTime(viewingTask.actual_end_time) : 'Not Checked Out'}
                </strong>
              </div>
              <div className="tabular-nums">
                <span className="text-muted">Check Duration:</span>{' '}
                <strong>{computeTaskCheckDuration(viewingTask, nowTimestamp).text}</strong>
              </div>
              {viewingTask.party_phone && <div className="tabular-nums"><span className="text-muted">Phone:</span> <strong>{viewingTask.party_phone}</strong></div>}
              <div className="tabular-nums"><span className="text-muted">Created (IST):</span> <strong>{formatISTDateTime(viewingTask.created_at)}</strong></div>
            </div>

            {viewingTask.party_address && (
              <div className="text-[12.5px] text-ink bg-canvas p-2 rounded-md border border-solid border-line">
                <strong>Address:</strong> {viewingTask.party_address}
              </div>
            )}

            {(viewingTask.form_details?.task_stage || viewingTask.form_details?.lead_status) && (
              <div className="text-[12.5px] text-blue-700 dark:text-blue-300 bg-blue-500/10 p-2 rounded-md border border-solid border-blue-500/25">
                <strong>{viewingTask.form_details?.task_stage_label || 'Stage'}:</strong>{' '}
                {viewingTask.form_details?.task_stage || viewingTask.form_details?.lead_status}
              </div>
            )}

            <div className="text-[12.5px] text-ink bg-amber-500/10 p-2.5 rounded-md border border-solid border-amber-500/25 whitespace-pre-wrap leading-normal">
              <strong className="block mb-1 text-amber-700 dark:text-amber-300">Task Instructions / Description:</strong>
              {viewingTask.form_details?.description || viewingTask.form_details?.issue_description || 'No description provided.'}
            </div>

            <div className="flex justify-end gap-2 mt-1">
              {viewingTask.can_edit && (
                <button
                  type="button"
                  onClick={() => {
                    const target = viewingTask;
                    setViewingTask(null);
                    openEditModal(target);
                  }}
                  className="crm-saas-btn-primary px-3.5 py-[7px] rounded-md border-0 bg-accent hover:bg-accent-hover text-white text-[12.5px] font-bold cursor-pointer"
                >
                  ✏️ Edit This Task
                </button>
              )}
              <button
                type="button"
                onClick={() => setViewingTask(null)}
                className="crm-saas-btn-secondary px-3.5 py-[7px] rounded-md border border-solid border-line bg-surface text-ink text-[12.5px] font-semibold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* EDIT TASK MODAL */}
      {editingTask && (
        <div className="crm-saas-modal-backdrop fixed inset-0 z-[10030] flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveTaskEdit}
            className="crm-saas-modal bg-surface rounded-xl w-[min(520px,95vw)] max-h-[90vh] overflow-y-auto p-3 box-border shadow-2xl flex flex-col gap-3 border border-solid border-line"
          >
            <div className="flex justify-between items-center border-b border-solid border-line pb-2.5">
              <div>
                <h3 className="m-0 text-base font-extrabold text-ink tabular-nums">
                  Edit Field Task ({editingTask.task_code || 'TASK'})
                </h3>
                <p className="m-0 mt-0.5 text-xs text-muted">
                  Party: <strong>{editingTask.party_name}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingTask(null)}
                className="bg-transparent border-0 cursor-pointer text-muted hover:text-ink p-1 rounded"
              >
                <X size={18} />
              </button>
            </div>

            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,210px),1fr))] gap-2">
              <div>
                <label className="text-xs font-semibold text-muted block mb-1">Reassign Field Executive *</label>
                <select
                  value={editExecId}
                  onChange={(e) => setEditExecId(e.target.value)}
                  className="crm-saas-input w-full px-[9px] py-[7px] rounded-md border border-solid border-line text-[13px] bg-surface text-ink"
                  required
                >
                  <option value="">-- Select Executive --</option>
                  {availableExecutives.map((ex) => (
                    <option key={ex.id} value={ex.id}>{ex.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-muted block mb-1">Task Priority *</label>
                <select
                  value={editPriority}
                  onChange={(e) => setEditPriority(e.target.value)}
                  className="crm-saas-input w-full px-[9px] py-[7px] rounded-md border border-solid border-line text-[13px] bg-surface text-ink"
                >
                  <option value="CRITICAL">🔴 Critical</option>
                  <option value="URGENT">🟠 Urgent</option>
                  <option value="HIGH">🟡 High</option>
                  <option value="MEDIUM">🔵 Medium</option>
                  <option value="LOW">🟢 Low</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,210px),1fr))] gap-2">
              <div>
                <label className="text-xs font-semibold text-muted block mb-1">Visit Purpose / Task Type *</label>
                <select
                  value={editPurpose}
                  onChange={(e) => setEditPurpose(e.target.value)}
                  className="crm-saas-input w-full px-[9px] py-[7px] rounded-md border border-solid border-line text-[13px] bg-surface text-ink"
                >
                  {!availablePurposes.includes(editPurpose) && editPurpose && (
                    <option value={editPurpose}>{editPurpose}</option>
                  )}
                  {availablePurposes.map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-muted block mb-1">Task Status</label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value)}
                  className="crm-saas-input w-full px-[9px] py-[7px] rounded-md border border-solid border-line text-[13px] bg-surface text-ink"
                >
                  <option value="SCHEDULED">⏳ Scheduled</option>
                  <option value="PENDING">🕒 Pending</option>
                  <option value="IN_PROGRESS">🚗 In Progress</option>
                  <option value="CANCELLED">❌ Cancelled</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,210px),1fr))] gap-2">
              <div>
                <label className="text-xs font-semibold text-muted block mb-1">Scheduled Visit Date &amp; Time (IST)</label>
                <input
                  type="datetime-local"
                  value={editDateLocal}
                  onChange={(e) => setEditDateLocal(e.target.value)}
                  className="crm-saas-input w-full px-[9px] py-[7px] rounded-md border border-solid border-line text-[13px] bg-surface text-ink box-border tabular-nums"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-muted block mb-1">Stage / Status Note</label>
                <input
                  type="text"
                  value={editStage}
                  onChange={(e) => setEditStage(e.target.value)}
                  placeholder="Optional stage / status"
                  className="crm-saas-input w-full px-[9px] py-[7px] rounded-md border border-solid border-line text-[13px] bg-surface text-ink box-border"
                />
              </div>
            </div>

            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,210px),1fr))] gap-2">
              <div>
                <label className="text-xs font-semibold text-muted block mb-1">Party Phone</label>
                <input
                  type="text"
                  value={editPartyPhone}
                  onChange={(e) => setEditPartyPhone(e.target.value)}
                  className="crm-saas-input w-full px-[9px] py-[7px] rounded-md border border-solid border-line text-[13px] bg-surface text-ink box-border tabular-nums"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-muted block mb-1">Party Address</label>
                <input
                  type="text"
                  value={editPartyAddress}
                  onChange={(e) => setEditPartyAddress(e.target.value)}
                  className="crm-saas-input w-full px-[9px] py-[7px] rounded-md border border-solid border-line text-[13px] bg-surface text-ink box-border"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-muted block mb-1">Task Description / Instructions *</label>
              <textarea
                rows={3}
                value={editDesc}
                onChange={(e) => setEditDesc(e.target.value)}
                className="crm-saas-input w-full px-2.5 py-2 rounded-md border border-solid border-line text-[13px] bg-surface text-ink box-border font-[inherit]"
                required
              />
            </div>

            {editError && (
              <div className="px-2.5 py-2 rounded-md bg-red-500/10 border border-solid border-red-500/30 text-red-700 dark:text-red-300 text-xs font-semibold">
                ⚠️ {editError}
              </div>
            )}

            <div className="flex justify-end gap-2 mt-1">
              <button
                type="button"
                onClick={() => setEditingTask(null)}
                className="crm-saas-btn-secondary px-3.5 py-2 rounded-md border border-solid border-line bg-surface text-ink text-[12.5px] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={editSaving}
                className="crm-saas-btn-primary px-4 py-2 rounded-md border-0 bg-accent hover:bg-accent-hover text-white text-[12.5px] font-bold cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                <Send size={13} />
                {editSaving ? 'Saving...' : 'Save Task Updates'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
