'use client';

import MobileTableView, { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import tileStyles from '@/components/common/MobileTableView.module.css';
import styles from './DelegationTaskModule.module.css';
import { useCRMPageSize, useCRMResizableTable } from '@/components/common/CRMDesignSystem';
import DateRangePicker, { computeDateRange } from '@/components/common/DateRangePicker';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import { ExportSplitButton, useDataPowers } from '@/components/common/TableDataActions';
import UniversalFilterBar, { UFB_SELECT_CLASS } from '@/components/common/UniversalFilterBar';
import { ExecutiveKpiCard } from '@/components/common/ExecutiveKpiCard';
import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  Clock, AlertTriangle, CheckCircle2, AlertCircle, Plus,
  Search, Filter, RefreshCw, User, Users, ArrowRight, MessageSquare,
  Star, Check, X, ShieldCheck, ChevronRight, ChevronDown, Send,
  FileText, ExternalLink, Flame, Sparkles, Award, CornerDownRight, RotateCcw,
  BarChart3, TrendingUp, Layers, CheckCircle, LayoutDashboard, Inbox,
  Download, Bell, Edit3, Ban, Upload, Paperclip
} from 'lucide-react';
import {
  createDelegationTask,
  getDelegatedTasks,
  updateTaskStatus,
  verifyAndCompleteTask,
  reopenTask,
  addTaskComment,
  getTaskActivities,
  getDelegationAnalytics,
  getTenantCustomDelegationCategories,
  addTenantCustomDelegationCategory,
  updateDelegationTaskDetails,
  cancelDelegationTask,
  sendDelegationReminder,
  uploadDelegationAttachment
} from '@/app/actions/delegationTask';
import { getEmployeesMaster } from '@/app/actions/employee';
import { getReportingTeam } from '@/utils/reportingHierarchy';
import { createClient } from '@/utils/supabase/client';
import SearchableEmployeeSelect from '@/components/common/SearchableEmployeeSelect';
import { enqueueOfflineAction, canPerformOfflineAction, saveDelegationTasksLocally, getLocalDelegationTasks, getPendingQueue } from '@/utils/offlineSync';
import { subscribeModuleDeepLink } from '@/utils/notificationDeepLink';
import { ColumnResizer } from '@/utils/tableColumnResize';
import {
  ALL_DELEGATION_CATEGORIES,
  DEFAULT_DELEGATION_CATEGORY,
  DEFAULT_DELEGATION_PRIORITY,
  DELEGATION_PRIORITY_CONFIG,
  DELEGATION_PRIORITY_ORDER,
  filterDelegationCategoryGroups,
  getDelegationCategoryMeta,
  getDelegationPriorityMeta,
  getMergedDelegationCategoryGroups,
  hasExactDelegationCategory,
  isHighDelegationPriority,
  mergeCustomCategories,
  normalizeCustomCategoryName,
  normalizeDelegationPriority
} from '@/config/delegationCategories';

const DELEGATION_DEFAULT_COL_WIDTHS = {
  delegation_id: 152,
  task_details: 192,
  delegated_by: 186,
  assigned_to: 186,
  checkpoints: 132,
  deadline: 122,
  status_rating: 105,
  actions: 115
};

const DELEGATION_MIN_COL_WIDTHS = {
  delegation_id: 125,
  task_details: 145,
  delegated_by: 168,
  assigned_to: 168,
  checkpoints: 124,
  deadline: 105,
  status_rating: 90,
  actions: 100
};

const DELEGATION_TASK_COLUMNS = [
  { key: 'delegation_id', label: 'Delegation ID & Priority' },
  { key: 'task_details', label: 'Task Name & Details' },
  { key: 'delegated_by', label: 'Delegated By' },
  { key: 'assigned_to', label: 'Assigned To' },
  { key: 'checkpoints', label: 'Checkpoints', align: 'center' },
  { key: 'deadline', label: 'Due Deadline' },
  { key: 'status_rating', label: 'Status & Rating', align: 'center' },
  { key: 'actions', label: 'Actions', align: 'right' }
];

const DELEGATION_LEADERBOARD_ID = 'Delegation/DelegationTaskModule-1';

const LEGACY_DELEGATION_CATEGORY_LABELS = {
  OPERATIONS: 'Operations & Daily Execution',
  ACCOUNTS: 'Accounts, Tax & Reconciliation',
  HR: 'HR, Hiring & Onboarding',
  IT: 'IT, Software & Systems',
  SALES: 'Client Follow-up & Account Mgmt'
};

const formatDelegationCategoryLabel = (rawCategory) => {
  const trimmed = String(rawCategory || '').trim();
  if (!trimmed) return DEFAULT_DELEGATION_CATEGORY;
  return LEGACY_DELEGATION_CATEGORY_LABELS[trimmed.toUpperCase()] || trimmed;
};

const resolveDelegationDateRange = (preset, customStart = '', customEnd = '') => {
  const now = new Date();
  const todayStr = istDateFormatter.format(now);
  if (preset === 'tomorrow') {
    const tomStr = istDateFormatter.format(new Date(now.getTime() + 24 * 60 * 60 * 1000));
    return { startDate: tomStr, endDate: tomStr, label: 'Tomorrow', fullLabel: `Tomorrow (${tomStr})` };
  }
  if (preset === 'upcoming') {
    const tomStr = istDateFormatter.format(new Date(now.getTime() + 24 * 60 * 60 * 1000));
    return { startDate: tomStr, endDate: 'Onwards', label: 'Upcoming', fullLabel: `Upcoming (After ${todayStr})` };
  }
  if (preset === 'last_30_days') {
    const start30 = istDateFormatter.format(new Date(now.getTime() - 29 * 24 * 60 * 60 * 1000));
    return { startDate: start30, endDate: todayStr, label: 'Last 30 Days', fullLabel: `Last 30 Days (${start30} → ${todayStr})` };
  }
  return computeDateRange(preset, customStart, customEnd);
};

const buildDelegationDatePresetOptions = () => {
  const today = resolveDelegationDateRange('today');
  const tomorrow = resolveDelegationDateRange('tomorrow');
  const upcoming = resolveDelegationDateRange('upcoming');
  const yesterday = resolveDelegationDateRange('yesterday');
  const thisWeek = resolveDelegationDateRange('this_week');
  const lastWeek = resolveDelegationDateRange('last_week');
  const thisMonth = resolveDelegationDateRange('this_month');
  const lastMonth = resolveDelegationDateRange('last_month');
  const last30 = resolveDelegationDateRange('last_30_days');
  return [
    { id: 'all', label: 'All Time', sub: 'Complete history' },
    { id: 'today', label: 'Today', sub: today.startDate },
    { id: 'tomorrow', label: 'Tomorrow', sub: tomorrow.startDate },
    { id: 'upcoming', label: 'Upcoming', sub: `From ${upcoming.startDate} onwards` },
    { id: 'yesterday', label: 'Yesterday', sub: yesterday.startDate },
    { id: 'this_week', label: 'This Week', sub: `${thisWeek.startDate} → Today` },
    { id: 'last_week', label: 'Last Week', sub: `${lastWeek.startDate} → ${lastWeek.endDate}` },
    { id: 'this_month', label: 'This Month', sub: `${thisMonth.startDate} → Today` },
    { id: 'last_month', label: 'Last Month', sub: `${lastMonth.startDate} → ${lastMonth.endDate}` },
    { id: 'last_30_days', label: 'Last 30 Days', sub: `${last30.startDate} → ${last30.endDate}` }
  ];
};

const matchesDelegationDateFilter = (task, preset, customStart = '', customEnd = '') => {
  if (!task || !preset || preset === 'all') return true;
  const todayStr = getISTDateKey(new Date());
  const createdKey = getISTDateKey(task.created_at);
  const deadlineKey = getISTDateKey(task.deadline);
  const startKey = getISTDateKey(task.start_date);

  if (preset === 'today') {
    return createdKey === todayStr || deadlineKey === todayStr || startKey === todayStr;
  }
  if (preset === 'tomorrow') {
    const tomStr = getISTDateKey(new Date(Date.now() + 24 * 60 * 60 * 1000));
    return deadlineKey === tomStr || startKey === tomStr;
  }
  if (preset === 'upcoming') {
    return (Boolean(deadlineKey) && deadlineKey > todayStr) || (Boolean(startKey) && startKey > todayStr);
  }
  if (preset === 'yesterday') {
    const yestStr = getISTDateKey(new Date(Date.now() - 24 * 60 * 60 * 1000));
    return createdKey === yestStr || deadlineKey === yestStr || startKey === yestStr;
  }

  const { startDate, endDate } = resolveDelegationDateRange(preset, customStart, customEnd);
  const refKey = createdKey || deadlineKey || startKey;
  if (!refKey) return false;
  if (startDate && refKey < startDate) return false;
  if (endDate && endDate !== 'Onwards' && refKey > endDate) return false;
  return true;
};

const mergeDelegationDelta = (existingList = [], deltaList = [], activeIds = null) => {
  const byId = new Map();
  const allowedSet = Array.isArray(activeIds) ? new Set(activeIds.map(String)) : null;
  for (const item of Array.isArray(existingList) ? existingList : []) {
    if (!item?.id) continue;
    const idStr = String(item.id);
    const isPendingSync = String(item.task_code || '') === 'PENDING-SYNC';
    if (allowedSet && !isPendingSync && !allowedSet.has(idStr)) continue;
    byId.set(idStr, item);
  }
  for (const updated of Array.isArray(deltaList) ? deltaList : []) {
    if (!updated?.id) continue;
    byId.set(String(updated.id), updated);
  }
  return [...byId.values()].sort((a, b) => {
    const da = a?.deadline ? new Date(a.deadline).getTime() : Number.MAX_SAFE_INTEGER;
    const db = b?.deadline ? new Date(b.deadline).getTime() : Number.MAX_SAFE_INTEGER;
    return da - db;
  });
};

function DelegationScopePicker({ label, options, value, onChange, showLabel = false }) {
  if (options.length === 1 && options[0].value === value) {
    return (
      <span className={styles.scopeHint}>
        <Users size={14} aria-hidden="true" />
        {options[0].label}
      </span>
    );
  }

  return (
    <div role="group" aria-label={label} className={styles.scopeField}>
      {showLabel && <span className={styles.fieldLabel}>{label}</span>}
      <div className={`${styles.scopePicker} flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar md:flex-wrap max-md:flex-nowrap! max-md:overflow-x-auto! max-md:whitespace-nowrap! max-w-full`}>
        {options.map(option => (
          <button
            key={option.value}
            type="button"
            className={`${styles.scopeButton} shrink-0 whitespace-nowrap`}
            aria-pressed={value === option.value}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function DelegationMetrics({ label, metrics }) {
  const toneMap = {
    success: 'emerald',
    warning: 'amber',
    danger: 'rose',
    accent: 'blue',
  };
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 lux-stagger" aria-label={label}>
      {metrics.map(metric => {
        const resolvedTone = metric.kpiTone || toneMap[metric.tone] || 'indigo';
        const barColor =
          resolvedTone === 'emerald'
            ? 'bg-emerald-500'
            : resolvedTone === 'amber'
              ? 'bg-amber-500'
              : resolvedTone === 'rose'
                ? 'bg-rose-500'
                : 'bg-indigo-500';
        return (
          <ExecutiveKpiCard
            key={metric.label}
            label={metric.label}
            value={metric.value}
            valueSuffix={metric.valueSuffix || metric.status}
            sub={metric.subtext}
            icon={metric.icon}
            tone={resolvedTone}
            compact
          >
            {metric.progress !== undefined && (
              <div className="w-full h-1.5 bg-slate-500/15 rounded-full overflow-hidden mt-0.5" aria-hidden="true">
                <div className={`h-full rounded-full transition-all duration-300 ${barColor}`} style={{ width: `${metric.progress}%` }} />
              </div>
            )}
          </ExecutiveKpiCard>
        );
      })}
    </div>
  );
}

function formatActiveTaskDetail({ inProgress, pending, reopened }) {
  const details = [`${inProgress} in progress`, `${pending} pending`];
  if (reopened) details.push(`${reopened} reopened`);
  return details.join(' · ');
}

function SearchableDelegationCategorySelect({ value, onChange, customCategories = [], onAddCustomCategory = null }) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [addingCustom, setAddingCustom] = useState(false);
  const containerRef = useRef(null);
  const searchRef = useRef(null);

  const selectedMeta = useMemo(() => getDelegationCategoryMeta(value, customCategories), [value, customCategories]);
  const filteredGroups = useMemo(() => filterDelegationCategoryGroups(query, customCategories), [query, customCategories]);
  const trimmedQuery = normalizeCustomCategoryName(query);
  const canCreateCustom = Boolean(
    onAddCustomCategory &&
    trimmedQuery.length >= 2 &&
    !hasExactDelegationCategory(trimmedQuery, customCategories)
  );

  const closeDropdown = () => {
    setIsOpen(false);
    setQuery('');
  };

  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        closeDropdown();
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  useEffect(() => {
    if (isOpen) {
      const timer = setTimeout(() => searchRef.current?.focus(), 40);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [isOpen]);

  const handleCreateCustomClick = async () => {
    if (!canCreateCustom || addingCustom) return;
    setAddingCustom(true);
    try {
      const added = await onAddCustomCategory(trimmedQuery);
      onChange(added || trimmedQuery);
      closeDropdown();
    } finally {
      setAddingCustom(false);
    }
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <button
        type="button"
        onClick={() => (isOpen ? closeDropdown() : setIsOpen(true))}
        className={`crm-saas-input px-3 py-2 w-full flex items-center justify-between gap-2 cursor-pointer text-left text-xs sm:text-sm ${
          isOpen ? 'border-accent ring-2 ring-accent/20' : ''
        }`}
      >
        <span className="truncate flex items-center gap-1.5">
          <span>{selectedMeta.icon}</span>
          <span className="font-medium text-ink">{selectedMeta.category}</span>
        </span>
        <ChevronDown size={15} className={`shrink-0 text-muted transition-transform duration-150 ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {isOpen && (
        <div className="absolute top-[calc(100%+4px)] left-0 right-0 z-[80] bg-surface border border-solid border-line rounded-xl shadow-xl overflow-hidden">
          <div className="p-2 border-0 border-b border-solid border-line flex items-center gap-2 bg-raised">
            <Search size={14} className="text-muted shrink-0" />
            <input
              ref={searchRef}
              type="text"
              placeholder="Search or type new custom category..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') closeDropdown();
              }}
              className="border-0 outline-none bg-transparent w-full text-xs text-ink"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="border-0 bg-transparent cursor-pointer text-muted hover:text-ink p-0 flex items-center"
              >
                <X size={13} />
              </button>
            )}
          </div>

          {canCreateCustom && (
            <div className="p-2 border-0 border-b border-solid border-line bg-blue-500/8">
              <button
                type="button"
                disabled={addingCustom}
                onClick={handleCreateCustomClick}
                className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border border-dashed border-blue-500 bg-surface text-blue-700 dark:text-blue-400 text-xs font-bold text-left ${
                  addingCustom ? 'cursor-wait opacity-70' : 'cursor-pointer hover:bg-blue-500/5'
                }`}
              >
                <span className="flex items-center gap-1.5 overflow-hidden">
                  <Plus size={14} className="shrink-0" />
                  <span className="truncate">
                    {addingCustom ? 'Adding & syncing...' : `Add "${trimmedQuery}" as Custom Category`}
                  </span>
                </span>
                <span className="text-[10px] bg-blue-500/15 text-blue-700 dark:text-blue-300 px-2 py-0.5 rounded-full shrink-0">
                  Auto-Sync
                </span>
              </button>
            </div>
          )}

          <div className="max-h-[250px] overflow-y-auto p-1.5">
            {filteredGroups.length === 0 ? (
              <div className="py-3.5 px-3 text-center text-xs text-muted">
                {trimmedQuery.length >= 2
                  ? `No built-in match — click "Add ${trimmedQuery}" above to save & sync it.`
                  : 'Type at least 2 characters to search or add a custom category.'}
              </div>
            ) : (
              filteredGroups.map(group => (
                <div key={group.id} className="mb-1.5 last:mb-0">
                  <div className={`px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider rounded-md flex items-center justify-between ${
                    group.id === 'custom_categories'
                      ? 'text-violet-700 dark:text-violet-400 bg-violet-500/10'
                      : 'text-muted bg-raised'
                  }`}>
                    <span>{group.icon} {group.domain}</span>
                    <span className="text-[10px] text-muted tabular-nums">{group.categories.length}</span>
                  </div>
                  <div className="flex flex-col gap-0.5 mt-1">
                    {group.categories.map(cat => {
                      const isSelected = cat === value;
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => {
                            onChange(cat);
                            closeDropdown();
                          }}
                          className={`text-left px-2.5 py-1.5 border-0 rounded-lg cursor-pointer text-xs flex items-center justify-between transition-colors ${
                            isSelected
                              ? 'font-bold bg-accent/12 text-accent'
                              : 'font-medium bg-transparent text-ink hover:bg-raised'
                          }`}
                        >
                          <span>{cat}</span>
                          {isSelected && <Check size={14} className="text-accent shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>

          {onAddCustomCategory && !trimmedQuery && (
            <div className="px-2.5 py-2 border-0 border-t border-solid border-line bg-raised text-[11px] text-muted flex items-center justify-between">
              <span>✨ Need another category? Type its name above to add &amp; sync.</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const istDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'
});

const istTimeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});

const istDateTimeFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric',
  hour: '2-digit', minute: '2-digit', hour12: true
});

const getISTDateKey = (value) => {
  if (!value) return '';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = value instanceof Date ? value : new Date(value);
  return isNaN(date.getTime()) ? '' : istDateFormatter.format(date);
};

const getISTTimeInput = (value) => {
  if (!value) return '18:00';
  const date = value instanceof Date ? value : new Date(value);
  if (isNaN(date.getTime())) return '18:00';
  const parts = istTimeFormatter.format(date).split(':');
  if (parts.length !== 2) return '18:00';
  return `${parts[0].padStart(2, '0')}:${parts[1].padStart(2, '0')}`;
};

const formatISTDateTime = (value) => {
  if (!value) return '-';
  const date = value instanceof Date ? value : new Date(value);
  return isNaN(date.getTime()) ? '-' : `${istDateTimeFormatter.format(date)} IST`;
};

const normalizeSafeHttpUrl = (raw) => {
  const str = String(raw || '').trim();
  if (!str) return null;
  try {
    const parsed = new URL(str);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
};

const readFileAsBase64 = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => {
    const result = String(reader.result || '');
    const commaIdx = result.indexOf(',');
    resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
  };
  reader.onerror = () => reject(new Error('Failed to read selected file'));
  reader.readAsDataURL(file);
});

const escapeCsvCell = (value) => {
  let str = String(value ?? '').replace(/\r\n|\r|\n/g, ' ');
  if (/^[=+\-@\t]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
};

const downloadCsvFile = (filename, headers, rows) => {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(','))
  ];
  const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const isValidUUID = (str) => {
  return typeof str === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(str);
};

export default function DelegationTaskModule({
  userRole = 'agent',
  userId = '',
  userName = 'Employee',
  userEmail = '',
  moduleAccess = {},
  initialSubTab = 'dashboard',
  onSubTabChange = null,
  userCompany = '',
  tenantId = null,
  isMasterAdmin = false
}) {
  const isAdmin = userRole === 'admin' || userRole === 'Admin';
  const { canExport } = useDataPowers({ moduleAccess, userRole, userEmail });
  const isManager = isAdmin || userRole === 'manager' || userRole === 'hod' || moduleAccess?.delegation?.is_manager === true;
  const canAccessToMe = moduleAccess?.delegation?.sub_items?.to_me?.view !== false;
  const canAccessByMe = moduleAccess?.delegation?.sub_items?.by_me?.view !== false;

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

  // Tabs: 'dashboard' (Delegation Dashboard) | 'to_me' (Delegated To Me) | 'by_me' (Delegated By Me) | 'all' (Team Board)
  const [activeTab, setActiveTab] = useState(initialSubTab || 'dashboard');
  const [viewMode, setViewMode] = useState('tiles'); // 'tiles' | 'table'
  const [taskDateRange, setTaskDateRange] = useState('all'); // 'all' | 'today' | 'yesterday' | 'this_week' | 'this_month' | 'last_30_days' | 'custom'
  const [taskCustomStartDate, setTaskCustomStartDate] = useState('');
  const [taskCustomEndDate, setTaskCustomEndDate] = useState('');
  const [tasks, setTasks] = useState([]);
  const [allDashboardTasks, setAllDashboardTasks] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [priorityFilter, setPriorityFilter] = useState('ALL');
  const [employeesList, setEmployeesList] = useState([]);
  const [customCategories, setCustomCategories] = useState([]);
  const [teamBoardFilter, setTeamBoardFilter] = useState(() => (isAdmin ? 'ALL' : 'MY_TEAM')); // 'MY_TEAM' | 'ALL'

  // Dashboard specific filters
  const [dashboardScope, setDashboardScope] = useState(isAdmin ? 'COMPANY_WIDE' : 'MY_DELEGATIONS');
  const [dashboardTimeRange, setDashboardTimeRange] = useState('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [dashboardDept, setDashboardDept] = useState('ALL');
  const [dashboardCategory, setDashboardCategory] = useState('ALL');
  const [leaderboardSearch, setLeaderboardSearch] = useState('');
  const [leaderboardTier, setLeaderboardTier] = useState('ALL'); // 'ALL' | 'STAR' | 'RELIABLE' | 'AT_RISK'
  const [leaderboardView, setLeaderboardView] = useTableViewPreference(DELEGATION_LEADERBOARD_ID);

  const [prevInitialSubTab, setPrevInitialSubTab] = useState(initialSubTab);
  if (initialSubTab && initialSubTab !== prevInitialSubTab) {
    setPrevInitialSubTab(initialSubTab);
    if (initialSubTab !== activeTab) {
      setActiveTab(initialSubTab);
    }
  }

  const moduleScrollRef = useRef(null);
  useEffect(() => {
    if (moduleScrollRef.current) {
      moduleScrollRef.current.scrollTop = 0;
      const outerScroller = moduleScrollRef.current.parentElement?.parentElement;
      if (outerScroller && outerScroller.scrollTop > 0) {
        outerScroller.scrollTop = 0;
      }
    }
  }, [activeTab]);

  const handleTabChange = useCallback((t) => {
    setActiveTab(t);
    setPrevInitialSubTab(t);
    if (onSubTabChange) {
      onSubTabChange(t);
    }
  }, [onSubTabChange]);

  // Detect Subordinates who report to logged-in user as Primary, Secondary, or HOD
  const myReportingTeam = useMemo(() => {
    return getReportingTeam(employeesList, { email: userEmail, emp_name: userName });
  }, [employeesList, userEmail, userName]);

  const isReportingManager = myReportingTeam.length > 0;
  const reportingTeamKey = JSON.stringify(myReportingTeam.map(employee => employee.email).sort());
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
    const channel = client.channel(`delegation_reporting_hierarchy_${userEmail}`)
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
  const canAccessTeamBoard = isManager || isReportingManager || moduleAccess?.delegation?.sub_items?.all?.view === true;

  const [drawerTask, setDrawerTask] = useState(null);
  const currentDrawerTask = useMemo(() => {
    if (!drawerTask) return null;
    const idStr = String(drawerTask.id);
    return tasks.find(t => String(t.id) === idStr)
      || allDashboardTasks.find(t => String(t.id) === idStr)
      || drawerTask;
  }, [drawerTask, tasks, allDashboardTasks]);
  const [activities, setActivities] = useState([]);
  const [newComment, setNewComment] = useState('');
  const [sendingComment, setSendingComment] = useState(false);

  const handleOpenDrawer = useCallback(async (task) => {
    setDrawerTask(task);
    setActivities([]);
    try {
      const res = await getTaskActivities(task.id, effectiveTenantId);
      if (res.success) {
        setActivities(res.data || []);
      }
    } catch (e) {
      console.warn(e);
    }
  }, [effectiveTenantId]);

  const pendingTaskOpenRef = useRef(null);

  useEffect(() => {
    return subscribeModuleDeepLink('delegation', (payload) => {
      if (!payload) return;
      const requestedTab = String(payload.tab || '').trim();
      if (['dashboard', 'to_me', 'by_me', 'all'].includes(requestedTab)) {
        const safeTab = (requestedTab === 'all' && !canAccessTeamBoard) ? 'to_me' : requestedTab;
        handleTabChange(safeTab);
      }
      setTaskDateRange('all');
      if (payload.q !== undefined) {
        setSearchQuery(String(payload.q || ''));
      }
      const f = String(payload.filter || '').toLowerCase();
      if (f === 'overdue') setStatusFilter('OVERDUE');
      else if (f === 'pending') setStatusFilter('PENDING');
      else if (f) setStatusFilter('ALL');

      if (payload.taskId || payload.q) {
        pendingTaskOpenRef.current = {
          taskId: payload.taskId ? String(payload.taskId) : '',
          q: String(payload.q || '').trim().toLowerCase(),
          openChat: Boolean(payload.openChat)
        };
      }
    });
  }, [canAccessTeamBoard, handleTabChange]);

  useEffect(() => {
    const onOpenDelegationTask = (e) => {
      const detail = e?.detail;
      if (!detail?.id) return;
      pendingTaskOpenRef.current = {
        taskId: String(detail.id),
        q: '',
        openChat: Boolean(detail.openChat)
      };
      const pool = [...(tasks || []), ...(allDashboardTasks || [])];
      const matched = pool.find((t) => String(t.id) === String(detail.id));
      if (matched) {
        pendingTaskOpenRef.current = null;
        handleOpenDrawer(matched);
      }
    };
    window.addEventListener('open_delegation_task', onOpenDelegationTask);
    return () => window.removeEventListener('open_delegation_task', onOpenDelegationTask);
  }, [tasks, allDashboardTasks, handleOpenDrawer]);

  useEffect(() => {
    const pending = pendingTaskOpenRef.current;
    if (!pending) return;
    const pool = [...(tasks || []), ...(allDashboardTasks || [])];
    if (pool.length === 0) return;
    const matched = pool.find((t) => {
      if (pending.taskId && String(t.id) === pending.taskId) return true;
      if (pending.q && (String(t.task_code || '').toLowerCase() === pending.q || String(t.title || '').toLowerCase().includes(pending.q))) {
        return true;
      }
      return false;
    });
    if (matched) {
      pendingTaskOpenRef.current = null;
      handleOpenDrawer(matched);
    }
  }, [tasks, allDashboardTasks, handleOpenDrawer]);

  // Notifications
  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const showNotification = useCallback((msg, isError = false) => {
    if (isError) {
      setErrorMsg(msg);
      setTimeout(() => setErrorMsg(''), 4000);
    } else {
      setSuccessMsg(msg);
      setTimeout(() => setSuccessMsg(''), 4000);
    }
  }, []);

  // Modals & Drawers
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState(null);
  const [savingTask, setSavingTask] = useState(false);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [createForm, setCreateForm] = useState(() => ({
    title: '',
    description: '',
    priority: DEFAULT_DELEGATION_PRIORITY,
    category: DEFAULT_DELEGATION_CATEGORY,
    assigned_to_email: '',
    assigned_to_name: '',
    assigned_to_department: 'General',
    deadlineDate: getISTDateKey(new Date(new Date().getTime() + 24 * 60 * 60 * 1000)),
    deadlineTime: '18:00',
    subtasks: [{ id: 'st_1', title: '', completed: false }],
    attachments: []
  }));

  const [submitModalOpen, setSubmitModalOpen] = useState(false);
  const [submittingTask, setSubmittingTask] = useState(null);
  const [submissionNotes, setSubmissionNotes] = useState('');
  const [submissionProof, setSubmissionProof] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);
  const [uploadingProof, setUploadingProof] = useState(false);

  const [verifyModalOpen, setVerifyModalOpen] = useState(false);
  const [verifyingTask, setVerifyingTask] = useState(null);
  const [rating, setRating] = useState(5);
  const [feedbackRemarks, setFeedbackRemarks] = useState('');
  const [reopenDeadlineDate, setReopenDeadlineDate] = useState('');
  const [reopenDeadlineTime, setReopenDeadlineTime] = useState('18:00');
  const [reviewActionBusy, setReviewActionBusy] = useState(false);

  const [remindingTaskId, setRemindingTaskId] = useState(null);
  const [cancelModalTask, setCancelModalTask] = useState(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancellingTaskId, setCancellingTaskId] = useState(null);

  // Drilldown Tasks Modal (Popup on metric count click)
  const [drilldownModal, setDrilldownModal] = useState({
    open: false,
    title: '',
    employeeName: '',
    employeeEmail: '',
    filterType: '',
    tasks: []
  });
  const [drilldownSearch, setDrilldownSearch] = useState('');

  const getOfflineTasks = useCallback(async () => {
    const cached = await getLocalDelegationTasks(userEmail);
    const queue = await getPendingQueue();
    const email = String(userEmail || '').trim().toLowerCase();
    const tenantStr = String(effectiveTenantId || '');
    const tenantCached = (cached || []).filter((task) => {
      const tid = task?.tenant_id || task?.tenantId;
      return !tid || String(tid) === tenantStr;
    });
    const tasksById = new Map(tenantCached.map((task) => [String(task.id), task]));
    for (const entry of [...queue].sort((a, b) => a.timestamp - b.timestamp)) {
      const payload = entry?.payload || {};
      const payloadTid = payload.tenantId || payload.tenant_id;
      if (payloadTid && String(payloadTid) !== tenantStr) continue;
      if (entry?.entityType === 'delegation_task' &&
          String(payload.delegated_by_email || '').trim().toLowerCase() === email) {
        tasksById.set(String(payload.id), payload);
      } else if (entry?.entityType === 'delegation_update' && tasksById.has(String(payload.taskId))) {
        const task = tasksById.get(String(payload.taskId));
        tasksById.set(String(payload.taskId), {
          ...task,
          status: payload.status || task.status,
          subtasks: payload.subtasks || task.subtasks,
          completion_notes: payload.completionNotes ?? task.completion_notes,
          completion_proof: payload.completionProof ?? task.completion_proof
        });
      }
    }
    return [...tasksById.values()];
  }, [userEmail, effectiveTenantId]);

  const loadTasksReqRef = useRef(0);
  const tasksRef = useRef(tasks);
  const allDashboardTasksRef = useRef(allDashboardTasks);
  const hasFullDashboardSnapshotRef = useRef(false);
  const tabTasksCacheRef = useRef({});
  const activeTabRef = useRef(activeTab);

  const filterTasksForCurrentTab = useCallback((sourceList = [], targetTab = activeTab) => {
    const emailLow = String(userEmail || '').trim().toLowerCase();
    const teamEmailsClean = (myReportingTeam || [])
      .map((e) => String(e?.email || '').trim().toLowerCase())
      .filter(Boolean);
    const upperStatus = String(statusFilter || 'ALL').trim().toUpperCase();
    const upperPriority = String(priorityFilter || 'ALL').trim().toUpperCase();
    const searchLow = String(searchQuery || '').trim().toLowerCase();
    const nowMs = new Date().getTime();

    return (Array.isArray(sourceList) ? sourceList : []).filter((t) => {
      if (!t) return false;
      const assignLow = String(t.assigned_to_email || '').trim().toLowerCase();
      const delegLow = String(t.delegated_by_email || '').trim().toLowerCase();

      if (targetTab === 'to_me' && emailLow && assignLow !== emailLow) {
        return false;
      }
      if (targetTab === 'by_me' && emailLow && delegLow !== emailLow) {
        return false;
      }
      if (targetTab === 'all') {
        const isTeamView = teamBoardFilter === 'MY_TEAM' || !isAdmin;
        if (isTeamView && teamEmailsClean.length > 0) {
          const inTeam =
            teamEmailsClean.includes(assignLow) ||
            teamEmailsClean.includes(delegLow) ||
            (emailLow && (assignLow === emailLow || delegLow === emailLow));
          if (!inTeam) return false;
        }
      }

      const taskStatus = String(t.status || '').trim().toUpperCase();
      if (upperStatus === 'OVERDUE') {
        const isClosed = ['COMPLETED', 'CANCELLED', 'SUBMITTED'].includes(taskStatus);
        const isPastDeadline = t.deadline ? new Date(t.deadline).getTime() < nowMs : false;
        if (isClosed || !isPastDeadline) return false;
      } else if (upperStatus !== 'ALL' && taskStatus !== upperStatus) {
        return false;
      }

      if (upperPriority !== 'ALL') {
        if (normalizeDelegationPriority(t.priority) !== normalizeDelegationPriority(upperPriority)) {
          return false;
        }
      }

      if (searchLow) {
        const hit =
          (t.title && t.title.toLowerCase().includes(searchLow)) ||
          (t.task_code && t.task_code.toLowerCase().includes(searchLow)) ||
          (t.assigned_to_name && t.assigned_to_name.toLowerCase().includes(searchLow)) ||
          (t.delegated_by_name && t.delegated_by_name.toLowerCase().includes(searchLow)) ||
          (t.category && t.category.toLowerCase().includes(searchLow));
        if (!hit) return false;
      }

      return true;
    });
  }, [activeTab, userEmail, myReportingTeam, statusFilter, priorityFilter, searchQuery, teamBoardFilter, isAdmin]);

  const filterTasksForCurrentTabRef = useRef(filterTasksForCurrentTab);
  useEffect(() => {
    tasksRef.current = tasks;
    allDashboardTasksRef.current = allDashboardTasks;
    activeTabRef.current = activeTab;
    filterTasksForCurrentTabRef.current = filterTasksForCurrentTab;
  }, [tasks, allDashboardTasks, activeTab, filterTasksForCurrentTab]);

  const loadEmployees = useCallback(async () => {
    const cacheKey = `delegation_employees_cache_${effectiveTenantId}`;
    try {
      const raw = typeof window !== 'undefined' ? window.localStorage.getItem(cacheKey) : null;
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setEmployeesList((prev) => (prev.length > 0 ? prev : parsed));
        }
      }
    } catch (_) {}
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    try {
      const emps = await getEmployeesMaster(effectiveTenantId, userCompany);
      if (Array.isArray(emps)) {
        setEmployeesList(emps);
        try { window.localStorage.setItem(cacheKey, JSON.stringify(emps)); } catch (_) {}
      }
    } catch (e) {
      console.warn('Could not load employees master:', e.message);
    }
  }, [effectiveTenantId, userCompany]);

  const loadAnalytics = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    if (hasFullDashboardSnapshotRef.current || allDashboardTasksRef.current.length > 0) return;
    try {
      const res = await getDelegationAnalytics(userEmail, effectiveTenantId);
      if (res.success) {
        setAnalytics(res.stats);
      }
    } catch (e) {
      console.warn(e);
    }
  }, [userEmail, effectiveTenantId]);

  const loadTasks = useCallback(async ({ forceRefreshAll = false } = {}) => {
    const reqId = ++loadTasksReqRef.current;
    const emailLow = String(userEmail || '').trim().toLowerCase();
    const cursorKey = `delegation_delta_cursor_${effectiveTenantId}_${emailLow || 'all'}`;

    if (forceRefreshAll) {
      tabTasksCacheRef.current = {};
    }

    // 0ms LocalDB Hydration first — never wipe visible data or block with spinner when IndexedDB already has tasks
    let baseList = allDashboardTasksRef.current;
    if (baseList.length === 0) {
      try {
        const localCached = await getOfflineTasks();
        if (loadTasksReqRef.current !== reqId) return;
        if (Array.isArray(localCached) && localCached.length > 0) {
          baseList = localCached;
          hasFullDashboardSnapshotRef.current = true;
          allDashboardTasksRef.current = localCached;
          setAllDashboardTasks(localCached);
          setTasks(localCached);
          setLoading(false);
        }
      } catch (_) {}
    }

    if (baseList.length === 0 && tasksRef.current.length === 0) {
      setLoading(true);
    } else {
      setLoading(false);
      setSyncing(true);
    }

    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (baseList.length === 0) {
          showNotification('No delegation tasks are cached on this device. Open them once while online.', true);
        }
        return;
      }

      let savedCursor = null;
      if (!forceRefreshAll && baseList.length > 0 && typeof window !== 'undefined') {
        try {
          savedCursor = window.localStorage.getItem(cursorKey);
        } catch (_) {}
      }

      const useDelta = Boolean(!forceRefreshAll && baseList.length > 0 && savedCursor);
      const res = await getDelegatedTasks({
        userEmail,
        viewType: 'all',
        status: 'ALL',
        priority: 'ALL',
        search: '',
        tenantId: effectiveTenantId,
        since: useDelta ? savedCursor : null,
        includeActiveIds: useDelta
      });

      if (loadTasksReqRef.current !== reqId) return;

      if (res?.success && Array.isArray(res.data)) {
        const finalTasks = res.isDelta
          ? mergeDelegationDelta(baseList, res.data, res.allIds)
          : res.data;

        const changedCount = res.data.length;
        const pruned = res.isDelta && Array.isArray(res.allIds) && finalTasks.length !== baseList.length;

        hasFullDashboardSnapshotRef.current = true;
        if (!res.isDelta || changedCount > 0 || pruned || allDashboardTasksRef.current.length === 0) {
          allDashboardTasksRef.current = finalTasks;
          setAllDashboardTasks(finalTasks);
          setTasks(finalTasks);
          saveDelegationTasksLocally(finalTasks, userEmail);
        }

        if (res.serverCursor && typeof window !== 'undefined') {
          try { window.localStorage.setItem(cursorKey, res.serverCursor); } catch (_) {}
        }
      }
    } catch (e) {
      if (loadTasksReqRef.current !== reqId) return;
      console.warn('Network loadTasks failed, reading offline IndexedDB cache:', e);
      const cached = await getOfflineTasks();
      if (loadTasksReqRef.current !== reqId) return;
      if (cached && cached.length > 0) {
        hasFullDashboardSnapshotRef.current = true;
        setAllDashboardTasks(cached);
        setTasks(cached);
      } else {
        void loadAnalytics();
        showNotification('Failed to load tasks', true);
      }
    } finally {
      if (loadTasksReqRef.current === reqId) {
        setLoading(false);
        setSyncing(false);
      }
    }
  }, [
    effectiveTenantId,
    userEmail,
    getOfflineTasks,
    loadAnalytics,
    showNotification
  ]);

  const lastFocusSyncRef = useRef(0);
  useEffect(() => {
    const onWindowFocus = () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      const now = Date.now();
      if (now - lastFocusSyncRef.current < 20000) return;
      lastFocusSyncRef.current = now;
      void loadTasks();
    };
    window.addEventListener('focus', onWindowFocus);
    return () => window.removeEventListener('focus', onWindowFocus);
  }, [loadTasks]);

  useEffect(() => {
    hasFullDashboardSnapshotRef.current = false;
    tabTasksCacheRef.current = {};
    allDashboardTasksRef.current = [];
    tasksRef.current = [];

    // 0ms Instant LocalDB Hydration from IndexedDB for all tabs
    getOfflineTasks().then((cached) => {
      if (Array.isArray(cached) && cached.length > 0) {
        hasFullDashboardSnapshotRef.current = true;
        allDashboardTasksRef.current = cached;
        setAllDashboardTasks((prev) => (prev.length > 0 ? prev : cached));
        setTasks((prev) => (prev.length > 0 ? prev : cached));
        setLoading(false);
      }
    }).catch(() => {});

    void Promise.resolve().then(() => {
      loadEmployees();
    });
  }, [effectiveTenantId, userCompany, userEmail, getOfflineTasks, loadEmployees]);

  // Load & auto-sync tenant custom categories
  useEffect(() => {
    const cacheKey = `delegation_custom_cats_${effectiveTenantId}`;
    let active = true;
    const loadCustomCats = async () => {
      try {
        const cachedRaw = typeof window !== 'undefined' ? window.localStorage.getItem(cacheKey) : null;
        if (cachedRaw) {
          const parsed = JSON.parse(cachedRaw);
          if (active && Array.isArray(parsed)) setCustomCategories(mergeCustomCategories(parsed));
        }
      } catch (_) {}

      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      try {
        const res = await getTenantCustomDelegationCategories(effectiveTenantId);
        if (active && res?.success && Array.isArray(res.categories)) {
          const merged = mergeCustomCategories(res.categories);
          setCustomCategories(merged);
          try { window.localStorage.setItem(cacheKey, JSON.stringify(merged)); } catch (_) {}
        }
      } catch (_) {}
    };

    loadCustomCats();
    const handleSyncEvent = (ev) => {
      if (!ev?.detail?.tenantId || ev.detail.tenantId === effectiveTenantId) {
        if (Array.isArray(ev?.detail?.categories)) {
          setCustomCategories(mergeCustomCategories(ev.detail.categories));
        } else {
          loadCustomCats();
        }
      }
    };
    window.addEventListener('delegation_categories_updated', handleSyncEvent);
    return () => {
      active = false;
      window.removeEventListener('delegation_categories_updated', handleSyncEvent);
    };
  }, [effectiveTenantId]);

  const handleAddCustomCategory = async (rawName) => {
    const cleanName = normalizeCustomCategoryName(rawName);
    if (!cleanName) return DEFAULT_DELEGATION_CATEGORY;

    const cacheKey = `delegation_custom_cats_${effectiveTenantId}`;
    const optimisticList = mergeCustomCategories([...customCategories, cleanName]);
    setCustomCategories(optimisticList);
    try { window.localStorage.setItem(cacheKey, JSON.stringify(optimisticList)); } catch (_) {}

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      showNotification(`✨ Custom category "${cleanName}" added locally (will sync when online).`);
      return cleanName;
    }

    try {
      const res = await addTenantCustomDelegationCategory(
        { categoryName: cleanName, createdByName: userName, createdByEmail: userEmail },
        effectiveTenantId
      );
      if (res?.success) {
        const syncedList = mergeCustomCategories(res.categories || optimisticList);
        setCustomCategories(syncedList);
        try { window.localStorage.setItem(cacheKey, JSON.stringify(syncedList)); } catch (_) {}
        window.dispatchEvent(new CustomEvent('delegation_categories_updated', {
          detail: { tenantId: effectiveTenantId, categories: syncedList }
        }));
        showNotification(`✨ Custom category "${res.category || cleanName}" added & synced!`);
        return res.category || cleanName;
      }
    } catch (_) {}
    return cleanName;
  };

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      loadTasks();
    });
    return () => {
      active = false;
    };
  }, [loadTasks]);

  // Distinct departments extracted from employees & tasks
  const availableDepartments = useMemo(() => {
    const set = new Set([
      'General', 'Operations', 'Sales & CRM', 'Accounts & Finance',
      'Human Resource', 'Technical & IT', 'Administration', 'Customer Support'
    ]);
    (employeesList || []).forEach(e => { if (e.department) set.add(e.department); });
    (allDashboardTasks || []).forEach(t => { if (t.assigned_to_department) set.add(t.assigned_to_department); });
    return Array.from(set).sort();
  }, [employeesList, allDashboardTasks]);

  // Legacy categories present in historical tasks (excluding core 18 & synced custom categories)
  const legacyCategories = useMemo(() => {
    const knownSet = new Set([
      ...ALL_DELEGATION_CATEGORIES.map(c => c.toLowerCase()),
      ...customCategories.map(c => c.toLowerCase())
    ]);
    const legacy = new Set();
    (allDashboardTasks || []).forEach(t => {
      const cat = String(t.category || '').trim();
      if (cat && !knownSet.has(cat.toLowerCase())) legacy.add(cat);
    });
    return Array.from(legacy).sort();
  }, [allDashboardTasks, customCategories]);

  const dashboardCategoryGroups = useMemo(
    () => getMergedDelegationCategoryGroups(customCategories),
    [customCategories]
  );

  const delegationDatePresetOptions = useMemo(() => buildDelegationDatePresetOptions(), []);

  // Authoritative per-tab list filtered by Quick Date Presets (0ms in-memory filtering over full/delta-synced pool)
  const filteredTasks = useMemo(() => {
    const basePool = (activeTab === 'dashboard' || (allDashboardTasks && allDashboardTasks.length > 0))
      ? (allDashboardTasks || [])
      : (tasks || []);
    const list = activeTab === 'dashboard'
      ? [...basePool]
      : filterTasksForCurrentTab(basePool, activeTab);
    if (!taskDateRange || taskDateRange === 'all') return list;
    return list.filter(t => matchesDelegationDateFilter(t, taskDateRange, taskCustomStartDate, taskCustomEndDate));
  }, [tasks, allDashboardTasks, activeTab, filterTasksForCurrentTab, taskDateRange, taskCustomStartDate, taskCustomEndDate]);

  const showTaskTable = activeTab !== 'dashboard' && viewMode === 'table' && !loading && filteredTasks.length > 0;
  const taskTableViewportRef = useRef(null);
  const {
    attachContainer: attachTaskTable,
    colWidths: taskColWidths,
    resizingCol: taskResizingCol,
    handleResizeStart: handleTaskResizeStart,
    resetColWidth: resetTaskColWidth,
    getTotalTableWidth: getTaskTotalWidth
  } = useCRMResizableTable(
    'delegation_task_master_col_widths_v5',
    DELEGATION_DEFAULT_COL_WIDTHS,
    DELEGATION_MIN_COL_WIDTHS,
    showTaskTable
  );
  const setTaskTableViewport = useCallback((node) => {
    taskTableViewportRef.current = node;
    attachTaskTable(node);
  }, [attachTaskTable]);

  const [taskPage, setTaskPage] = useState(1);
  const [taskPageSize, setTaskPageSize] = useCRMPageSize(setTaskPage);
  const taskTableScope = JSON.stringify([
    effectiveTenantId, userEmail, activeTab, searchQuery, statusFilter, priorityFilter,
    teamBoardFilter, taskDateRange, taskCustomStartDate, taskCustomEndDate
  ]);
  const [previousTaskTableScope, setPreviousTaskTableScope] = useState(taskTableScope);
  const taskPageLimit = taskPageSize === 100000 ? 1 : Math.max(1, Math.ceil(filteredTasks.length / taskPageSize));
  const currentTaskPage = Math.min(taskPage, taskPageLimit);
  if (previousTaskTableScope !== taskTableScope) {
    setPreviousTaskTableScope(taskTableScope);
    setTaskPage(1);
  } else if (!loading && taskPage !== currentTaskPage) {
    setTaskPage(currentTaskPage);
  }

  const taskPageStart = (currentTaskPage - 1) * taskPageSize;
  const tablePageTasks = taskPageSize === 100000
    ? filteredTasks
    : filteredTasks.slice(taskPageStart, taskPageStart + taskPageSize);

  useEffect(() => {
    if (taskTableViewportRef.current) taskTableViewportRef.current.scrollTop = 0;
  }, [currentTaskPage, taskPageSize, taskTableScope]);

  // Close the topmost open modal/drawer on Escape (guarded during active API requests)
  useEffect(() => {
    if (!cancelModalTask && !verifyModalOpen && !submitModalOpen && !createModalOpen && !drawerTask && !drilldownModal.open) {
      return undefined;
    }
    const onKeyDown = (e) => {
      if (e.key !== 'Escape') return;
      if (cancelModalTask) {
        if (!cancellingTaskId) {
          setCancelModalTask(null);
          setCancelReason('');
        }
        return;
      }
      if (verifyModalOpen) {
        if (!reviewActionBusy) setVerifyModalOpen(false);
        return;
      }
      if (submitModalOpen) {
        if (!submittingReview) setSubmitModalOpen(false);
        return;
      }
      if (createModalOpen) {
        if (!savingTask) {
          setCreateModalOpen(false);
          setEditingTask(null);
        }
        return;
      }
      if (drawerTask) {
        setDrawerTask(null);
        return;
      }
      if (drilldownModal.open) {
        setDrilldownModal(prev => ({ ...prev, open: false }));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cancelModalTask, cancellingTaskId, verifyModalOpen, reviewActionBusy, submitModalOpen, submittingReview, createModalOpen, savingTask, drawerTask, drilldownModal.open]);

  // Tab-specific KPI cards so Tasks To Me, Tasks By Me & Team Task Board display accurate per-view metrics
  const activeTabKpis = useMemo(() => {
    const emailLow = String(userEmail || '').trim().toLowerCase();
    const teamEmailsClean = (myReportingTeam || [])
      .map((e) => String(e?.email || '').trim().toLowerCase())
      .filter(Boolean);
    const hasSnapshot = allDashboardTasks.length > 0;
    const pool = hasSnapshot ? allDashboardTasks : tasks;
    const now = new Date();

    const calcBreakdown = (list) => {
      let pending = 0;
      let inProgress = 0;
      let reopened = 0;
      let submitted = 0;
      let completed = 0;
      let overdue = 0;
      for (const t of list) {
        if (!t) continue;
        const st = String(t.status || '').trim().toUpperCase();
        if (st === 'PENDING') pending += 1;
        else if (st === 'IN_PROGRESS') inProgress += 1;
        else if (st === 'REOPENED') reopened += 1;
        else if (st === 'SUBMITTED') submitted += 1;
        else if (st === 'COMPLETED') completed += 1;
        if (!['COMPLETED', 'CANCELLED', 'SUBMITTED'].includes(st) && t.deadline && new Date(t.deadline) < now) {
          overdue += 1;
        }
      }
      return {
        total: list.length,
        pending,
        inProgress,
        reopened,
        active: pending + inProgress + reopened,
        submitted,
        completed,
        overdue
      };
    };

    if (activeTab === 'to_me') {
      const scoped = (pool || []).filter((t) => t && (!emailLow || String(t.assigned_to_email || '').trim().toLowerCase() === emailLow));
      const b = calcBreakdown(scoped);
      const useFallback = !hasSnapshot && scoped.length === 0 && analytics;
      return [
        {
          label: 'Active assignments',
          value: useFallback ? (analytics.assignedPending + analytics.assignedInProgress) : b.active,
          subtext: useFallback ? `${analytics.assignedInProgress} in progress` : formatActiveTaskDetail(b),
          tone: 'accent'
        },
        {
          label: 'Overdue',
          value: useFallback ? analytics.assignedOverdue : b.overdue,
          subtext: 'Past deadline',
          tone: 'danger'
        },
        {
          label: 'In review',
          value: useFallback ? (analytics.assignedSubmitted || 0) : b.submitted,
          subtext: 'Waiting delegator sign-off',
          tone: 'warning'
        },
        {
          label: 'Completed',
          value: useFallback ? analytics.assignedCompleted : b.completed,
          subtext: 'Approved & closed',
          tone: 'success'
        }
      ];
    }

    if (activeTab === 'by_me') {
      const scoped = (pool || []).filter((t) => t && (!emailLow || String(t.delegated_by_email || '').trim().toLowerCase() === emailLow));
      const b = calcBreakdown(scoped);
      const useFallback = !hasSnapshot && scoped.length === 0 && analytics;
      return [
        {
          label: 'Delegated',
          value: useFallback ? analytics.delegatedTotal : b.total,
          subtext: `${b.active} active with assignees`
        },
        {
          label: 'Active',
          value: useFallback ? Math.max(0, (analytics.delegatedTotal || 0) - (analytics.delegatedPendingReview || 0) - (analytics.delegatedCompleted || 0)) : b.active,
          subtext: formatActiveTaskDetail(b),
          tone: 'accent'
        },
        {
          label: 'Awaiting verification',
          value: useFallback ? analytics.delegatedPendingReview : b.submitted,
          subtext: 'Submitted for your rating',
          tone: 'warning'
        },
        {
          label: 'Verified',
          value: useFallback ? analytics.delegatedCompleted : b.completed,
          subtext: `${useFallback ? (analytics.delegatedOverdue || 0) : b.overdue} overdue follow-ups`,
          tone: 'success'
        }
      ];
    }

    // Team Task Board ('all')
    const isTeamView = teamBoardFilter === 'MY_TEAM' || !isAdmin;
    const scoped = (pool || []).filter((t) => {
      if (!t) return false;
      if (isTeamView && teamEmailsClean.length > 0) {
        const assignLow = String(t.assigned_to_email || '').trim().toLowerCase();
        const delegLow = String(t.delegated_by_email || '').trim().toLowerCase();
        return (
          teamEmailsClean.includes(assignLow) ||
          teamEmailsClean.includes(delegLow) ||
          (emailLow && (assignLow === emailLow || delegLow === emailLow))
        );
      }
      return true;
    });
    const b = calcBreakdown(scoped);
    return [
      {
        label: 'Total tasks',
        value: b.total,
        subtext: `${b.submitted} in review`
      },
      {
        label: 'Active',
        value: b.active,
        subtext: formatActiveTaskDetail(b),
        tone: 'accent'
      },
      {
        label: 'Overdue',
        value: b.overdue,
        subtext: 'Past deadline',
        tone: 'danger'
      },
      {
        label: 'Completed',
        value: b.completed,
        subtext: 'Approved & closed',
        tone: 'success'
      }
    ];
  }, [activeTab, allDashboardTasks, tasks, analytics, userEmail, myReportingTeam, teamBoardFilter, isAdmin]);

  // Executive Dashboard Analytics Calculation
  const dashboardAnalytics = useMemo(() => {
    const rawTasks = allDashboardTasks.length > 0 ? allDashboardTasks : tasks;
    let baseTasks = [...rawTasks];
    const emailLow = (userEmail || '').toLowerCase().trim();
    const teamEmails = myReportingTeam.map(e => (e.email || '').toLowerCase().trim()).filter(Boolean);

    // 1. Scope Filter
    if (dashboardScope === 'MY_DELEGATIONS') {
      baseTasks = baseTasks.filter(t => 
        (t.assigned_to_email || '').toLowerCase() === emailLow || 
        (t.delegated_by_email || '').toLowerCase() === emailLow
      );
    } else if (dashboardScope === 'MY_TEAM') {
      baseTasks = baseTasks.filter(t => 
        teamEmails.includes((t.assigned_to_email || '').toLowerCase()) ||
        teamEmails.includes((t.delegated_by_email || '').toLowerCase()) ||
        (t.assigned_to_email || '').toLowerCase() === emailLow ||
        (t.delegated_by_email || '').toLowerCase() === emailLow
      );
    }

    // 2. Date Range Filter (Strict IST via shared DateRangePicker presets)
    const now = new Date();
    if (dashboardTimeRange && dashboardTimeRange !== 'all') {
      baseTasks = baseTasks.filter(t => matchesDelegationDateFilter(t, dashboardTimeRange, customStartDate, customEndDate));
    }

    // 3. Department & Category Filter
    if (dashboardDept !== 'ALL') {
      baseTasks = baseTasks.filter(t => (t.assigned_to_department || 'General') === dashboardDept);
    }
    if (dashboardCategory !== 'ALL') {
      baseTasks = baseTasks.filter(t => (t.category || DEFAULT_DELEGATION_CATEGORY) === dashboardCategory);
    }

    // 4. Core KPI Totals
    const totalTasks = baseTasks.length;
    const pending = baseTasks.filter(t => t.status === 'PENDING').length;
    const inProgress = baseTasks.filter(t => t.status === 'IN_PROGRESS').length;
    const submitted = baseTasks.filter(t => t.status === 'SUBMITTED').length;
    const completed = baseTasks.filter(t => t.status === 'COMPLETED').length;
    const reopened = baseTasks.filter(t => t.status === 'REOPENED').length;
    const cancelled = baseTasks.filter(t => t.status === 'CANCELLED').length;

    // Overdue Active Tasks (exclude completed, cancelled, and already-submitted awaiting review)
    const overdueActive = baseTasks.filter(t =>
      !['COMPLETED', 'CANCELLED', 'SUBMITTED'].includes(String(t.status || '').toUpperCase()) && t.deadline && new Date(t.deadline) < now
    ).length;

    // On-Time vs Late Completion
    const completedOnTime = baseTasks.filter(t => 
      t.status === 'COMPLETED' && (!t.completed_at || new Date(t.completed_at) <= new Date(t.deadline))
    ).length;
    const completedLate = baseTasks.filter(t => 
      t.status === 'COMPLETED' && (t.completed_at && new Date(t.completed_at) > new Date(t.deadline))
    ).length;

    // Overall Completion Score %
    const completionRate = totalTasks > 0 ? Math.round((completed / totalTasks) * 100) : 100;
    const onTimeRate = completed > 0 ? Math.round((completedOnTime / completed) * 100) : 100;

    // Quality Ratings
    const ratedTasks = baseTasks.filter(t => t.status === 'COMPLETED' && t.rating > 0);
    const avgRating = ratedTasks.length > 0 
      ? (ratedTasks.reduce((acc, t) => acc + (t.rating || 5), 0) / ratedTasks.length).toFixed(1) 
      : '5.0';

    // Priority Distribution (P1-P5 with automatic legacy mapping)
    const priorityStats = Object.fromEntries(
      DELEGATION_PRIORITY_ORDER.map(key => [key, { total: 0, completed: 0, overdue: 0, inProgress: 0 }])
    );
    baseTasks.forEach(t => {
      const p = normalizeDelegationPriority(t.priority);
      if (priorityStats[p]) {
        priorityStats[p].total++;
        if (t.status === 'COMPLETED') priorityStats[p].completed++;
        if (t.status === 'IN_PROGRESS') priorityStats[p].inProgress++;
        if (!['COMPLETED', 'CANCELLED', 'SUBMITTED'].includes(String(t.status || '').toUpperCase()) && t.deadline && new Date(t.deadline) < now) {
          priorityStats[p].overdue++;
        }
      }
    });

    // Category Distribution
    const categoryMap = {};
    baseTasks.forEach(t => {
      const c = formatDelegationCategoryLabel(t.category);
      if (!categoryMap[c]) categoryMap[c] = { total: 0, completed: 0, overdue: 0 };
      categoryMap[c].total++;
      if (t.status === 'COMPLETED') categoryMap[c].completed++;
      if (!['COMPLETED', 'CANCELLED', 'SUBMITTED'].includes(String(t.status || '').toUpperCase()) && t.deadline && new Date(t.deadline) < now) {
        categoryMap[c].overdue++;
      }
    });

    // Employee Leaderboard & Accountability Table (Tracking both Assignee & Delegator metrics)
    const empMap = {};

    const getOrCreateEmp = (email, name, dept) => {
      const em = (email || '').toLowerCase().trim();
      if (!em) return null;
      if (!empMap[em]) {
        empMap[em] = {
          email: em,
          name: name || 'Staff',
          department: dept || 'General',
          // Assignee stats (Tasks Delegated TO this employee)
          assignedTotal: 0,
          assignedCompleted: 0,
          assignedCompletedOnTime: 0,
          assignedCompletedLate: 0,
          assignedInProgress: 0,
          assignedSubmitted: 0,
          assignedOverdue: 0,
          ratings: [],
          // Delegator stats (Tasks Delegated BY this employee to others)
          delegatedTotal: 0,
          delegatedCompleted: 0,
          delegatedInProgress: 0,
          delegatedSubmitted: 0, // Waiting for delegator to review
          delegatedOverdue: 0,
          // Tasks references for drilldown modal
          tasksAssigned: [],
          tasksDelegated: []
        };
      }
      return empMap[em];
    };

    baseTasks.forEach(t => {
      const assignEmail = (t.assigned_to_email || '').toLowerCase().trim();
      const delegEmail = (t.delegated_by_email || '').toLowerCase().trim();

      // 1. Process as Assignee (Tasks received)
      if (assignEmail) {
        const emp = getOrCreateEmp(assignEmail, t.assigned_to_name, t.assigned_to_department);
        if (emp) {
          emp.assignedTotal++;
          emp.tasksAssigned.push(t);
          if (t.status === 'COMPLETED') {
            emp.assignedCompleted++;
            if (!t.completed_at || new Date(t.completed_at) <= new Date(t.deadline)) {
              emp.assignedCompletedOnTime++;
            } else {
              emp.assignedCompletedLate++;
            }
            if (t.rating > 0) emp.ratings.push(t.rating);
          } else if (t.status === 'IN_PROGRESS' || t.status === 'REOPENED') {
            emp.assignedInProgress++;
          } else if (t.status === 'SUBMITTED') {
            emp.assignedSubmitted++;
          }
          if (!['COMPLETED', 'CANCELLED', 'SUBMITTED'].includes(String(t.status || '').toUpperCase()) && t.deadline && new Date(t.deadline) < now) {
            emp.assignedOverdue++;
          }
        }
      }

      // 2. Process as Delegator (Tasks created & delegated)
      if (delegEmail) {
        const delegEmp = getOrCreateEmp(delegEmail, t.delegated_by_name, 'General');
        if (delegEmp) {
          delegEmp.delegatedTotal++;
          delegEmp.tasksDelegated.push(t);
          if (t.status === 'COMPLETED') {
            delegEmp.delegatedCompleted++;
          } else if (t.status === 'IN_PROGRESS' || t.status === 'REOPENED') {
            delegEmp.delegatedInProgress++;
          } else if (t.status === 'SUBMITTED') {
            delegEmp.delegatedSubmitted++; // Awaiting this delegator's review
          }
          if (!['COMPLETED', 'CANCELLED', 'SUBMITTED'].includes(String(t.status || '').toUpperCase()) && t.deadline && new Date(t.deadline) < now) {
            delegEmp.delegatedOverdue++;
          }
        }
      }
    });

    // Populate active employees from master list
    (employeesList || []).forEach(emp => {
      const email = (emp.email || '').toLowerCase().trim();
      if (email && !empMap[email]) {
        if (dashboardScope === 'COMPANY_WIDE' || (dashboardScope === 'MY_TEAM' && teamEmails.includes(email))) {
          getOrCreateEmp(email, emp.name || emp.full_name || 'Staff', emp.department || 'General');
        }
      }
    });

    const leaderboard = Object.values(empMap).map(e => {
      const hasAssigned = e.assignedTotal > 0;
      const hasDelegated = e.delegatedTotal > 0;
      const isParticipating = hasAssigned || hasDelegated;

      const rate = hasAssigned ? Math.round((e.assignedCompleted / e.assignedTotal) * 100) : null;
      const onTimePct = e.assignedCompleted > 0 ? Math.round((e.assignedCompletedOnTime / e.assignedCompleted) * 100) : null;
      const avg = e.ratings.length > 0 ? (e.ratings.reduce((a, b) => a + b, 0) / e.ratings.length).toFixed(1) : '-';

      let badge = 'NO_TASKS'; // 'STAR' | 'RELIABLE' | 'ON_TRACK' | 'AT_RISK' | 'DELEGATOR' | 'NO_TASKS'
      if (hasAssigned) {
        if (e.assignedOverdue > 0) {
          badge = 'AT_RISK';
        } else if (e.assignedCompleted > 0 && rate >= 90) {
          badge = 'STAR';
        } else if (e.assignedCompleted > 0 && rate >= 75) {
          badge = 'RELIABLE';
        } else if (e.assignedCompleted > 0 && rate < 75) {
          badge = 'AT_RISK';
        } else {
          // Has tasks in progress / pending start, and 0 overdue!
          badge = 'ON_TRACK';
        }
      } else if (hasDelegated) {
        badge = 'DELEGATOR';
      } else {
        badge = 'NO_TASKS';
      }

      return {
        ...e,
        completed: e.assignedCompleted,
        completedOnTime: e.assignedCompletedOnTime,
        inProgress: e.assignedInProgress,
        submitted: e.assignedSubmitted,
        overdue: e.assignedOverdue,
        completionRate: rate,
        onTimeRate: onTimePct,
        avgRating: avg,
        badge,
        isParticipating
      };
    }).sort((a, b) => {
      // 1. Active participating employees first
      if (a.isParticipating && !b.isParticipating) return -1;
      if (!a.isParticipating && b.isParticipating) return 1;

      // 2. Highest completed tasks
      if (b.completed !== a.completed) return b.completed - a.completed;

      // 3. Highest completion rate (if assigned > 0)
      const aRate = a.completionRate !== null ? a.completionRate : -1;
      const bRate = b.completionRate !== null ? b.completionRate : -1;
      if (bRate !== aRate) return bRate - aRate;

      // 4. Highest assigned total
      if (b.assignedTotal !== a.assignedTotal) return b.assignedTotal - a.assignedTotal;

      // 5. Highest delegated total
      if (b.delegatedTotal !== a.delegatedTotal) return b.delegatedTotal - a.delegatedTotal;

      return a.name.localeCompare(b.name);
    });

    // Critical Overdue & High-Priority Action Items
    const criticalTasks = baseTasks.filter(t =>
      !['COMPLETED', 'CANCELLED', 'SUBMITTED'].includes(String(t.status || '').toUpperCase()) &&
      ((t.deadline && new Date(t.deadline) < now) || isHighDelegationPriority(t.priority))
    ).sort((a, b) => new Date(a.deadline) - new Date(b.deadline)).slice(0, 8);

    // Recent Submissions Waiting Review
    const pendingVerifications = baseTasks.filter(t => t.status === 'SUBMITTED').slice(0, 6);

    return {
      filteredTasks: baseTasks,
      totalTasks,
      pending,
      inProgress,
      submitted,
      completed,
      completedOnTime,
      completedLate,
      overdueActive,
      reopened,
      cancelled,
      completionRate,
      onTimeRate,
      avgRating,
      ratedTasksCount: ratedTasks.length,
      priorityStats,
      categoryMap,
      leaderboard,
      criticalTasks,
      pendingVerifications
    };
  }, [allDashboardTasks, tasks, dashboardScope, dashboardTimeRange, customStartDate, customEndDate, dashboardDept, dashboardCategory, userEmail, myReportingTeam, employeesList]);

  // Handler to open Drilldown Modal on count click
  const handleOpenDrilldown = (emp, metricType) => {
    let title = '';
    let filtered = [];

    if (metricType === 'ASSIGNED_ALL') {
      title = `Tasks Assigned to ${emp.name}`;
      filtered = emp.tasksAssigned || [];
    } else if (metricType === 'DELEGATED_ALL') {
      title = `Tasks Delegated (Created) by ${emp.name}`;
      filtered = emp.tasksDelegated || [];
    } else if (metricType === 'IN_PROGRESS') {
      title = `In Progress Tasks of ${emp.name}`;
      filtered = (emp.tasksAssigned || []).filter(t => t.status === 'IN_PROGRESS' || t.status === 'REOPENED');
    } else if (metricType === 'SUBMITTED') {
      title = `Tasks Submitted for Review (Waiting Approval) - ${emp.name}`;
      filtered = (emp.tasksAssigned || []).filter(t => t.status === 'SUBMITTED');
    } else if (metricType === 'COMPLETED') {
      title = `Completed Tasks of ${emp.name}`;
      filtered = (emp.tasksAssigned || []).filter(t => t.status === 'COMPLETED');
    } else if (metricType === 'OVERDUE') {
      title = `Overdue / Delayed Tasks Assigned to ${emp.name}`;
      const now = new Date();
      filtered = (emp.tasksAssigned || []).filter(t => !['COMPLETED', 'CANCELLED', 'SUBMITTED'].includes(String(t.status || '').toUpperCase()) && t.deadline && new Date(t.deadline) < now);
    } else if (metricType === 'DELEGATED_SUBMITTED') {
      title = `Tasks Delegated by ${emp.name} Awaiting Review`;
      filtered = (emp.tasksDelegated || []).filter(t => t.status === 'SUBMITTED');
    }

    setDrilldownSearch('');
    setDrilldownModal({
      open: true,
      title,
      employeeName: emp.name,
      employeeEmail: emp.email,
      filterType: metricType,
      tasks: filtered
    });
  };

  // ==========================================
  // CREATE / EDIT / ATTACHMENT TASK HANDLERS
  // ==========================================

  const handleOpenCreateModal = () => {
    setEditingTask(null);
    const tomorrowKey = getISTDateKey(new Date(Date.now() + 24 * 60 * 60 * 1000));

    setCreateForm({
      title: '',
      description: '',
      priority: DEFAULT_DELEGATION_PRIORITY,
      category: DEFAULT_DELEGATION_CATEGORY,
      assigned_to_email: '',
      assigned_to_name: '',
      assigned_to_department: 'General',
      deadlineDate: tomorrowKey,
      deadlineTime: '18:00',
      subtasks: [{ id: `st_${Date.now()}_1`, title: '', completed: false }],
      attachments: []
    });
    setCreateModalOpen(true);
  };

  const handleOpenEditModal = (task) => {
    if (!task) return;
    setEditingTask(task);
    const existingSubtasks = Array.isArray(task.subtasks) && task.subtasks.length > 0
      ? task.subtasks.map((st, idx) => ({
          id: st.id || `st_${Date.now()}_${idx}`,
          title: st.title || '',
          completed: Boolean(st.completed)
        }))
      : [{ id: `st_${Date.now()}_1`, title: '', completed: false }];

    setCreateForm({
      title: task.title || '',
      description: task.description || '',
      priority: task.priority || DEFAULT_DELEGATION_PRIORITY,
      category: task.category || DEFAULT_DELEGATION_CATEGORY,
      assigned_to_email: task.assigned_to_email || '',
      assigned_to_name: task.assigned_to_name || '',
      assigned_to_department: task.assigned_to_department || 'General',
      deadlineDate: getISTDateKey(task.deadline) || getISTDateKey(new Date()),
      deadlineTime: getISTTimeInput(task.deadline),
      subtasks: existingSubtasks,
      attachments: Array.isArray(task.attachments) ? task.attachments : []
    });
    setCreateModalOpen(true);
  };

  const handleUploadCreateAttachment = async (event) => {
    const file = event?.target?.files?.[0];
    if (!file) return;
    event.target.value = '';
    if (file.size > 8 * 1024 * 1024) {
      showNotification('File size exceeds 8 MB limit.', true);
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      showNotification('File upload requires an active internet connection.', true);
      return;
    }
    setUploadingAttachment(true);
    try {
      const base64Data = await readFileAsBase64(file);
      const res = await uploadDelegationAttachment({
        fileName: file.name,
        contentType: file.type || 'application/octet-stream',
        base64Data,
        folder: 'references',
        tenantId: effectiveTenantId
      });
      if (res.success && res.url) {
        setCreateForm(prev => ({
          ...prev,
          attachments: [
            ...(prev.attachments || []),
            {
              name: res.fileName || file.name,
              url: res.url,
              size: file.size,
              type: file.type || 'application/octet-stream',
              uploadedAt: new Date().toISOString()
            }
          ]
        }));
        showNotification(`📎 Uploaded "${file.name}"`);
      } else {
        showNotification(res.error || 'Failed to upload file', true);
      }
    } catch (e) {
      showNotification(e.message || 'Upload failed', true);
    } finally {
      setUploadingAttachment(false);
    }
  };

  const handleRemoveCreateAttachment = (idx) => {
    setCreateForm(prev => ({
      ...prev,
      attachments: (prev.attachments || []).filter((_, i) => i !== idx)
    }));
  };

  const handleAddSubtaskInput = () => {
    setCreateForm(prev => ({
      ...prev,
      subtasks: [...prev.subtasks, { id: `st_${Date.now()}_${prev.subtasks.length + 1}`, title: '', completed: false }]
    }));
  };

  const handleSubtaskChange = (idx, val) => {
    setCreateForm(prev => {
      const updated = [...prev.subtasks];
      updated[idx] = { ...updated[idx], title: val };
      return { ...prev, subtasks: updated };
    });
  };

  const handleRemoveSubtask = (idx) => {
    setCreateForm(prev => ({
      ...prev,
      subtasks: prev.subtasks.filter((_, i) => i !== idx)
    }));
  };

  const handleSaveNewTask = async () => {
    if (savingTask) return;
    if (!createForm.title.trim()) {
      showNotification('Please enter task title', true);
      return;
    }
    if (!createForm.assigned_to_email) {
      showNotification('Please select an employee to delegate this task to', true);
      return;
    }
    if (!createForm.deadlineDate) {
      showNotification('Please set a deadline date', true);
      return;
    }

    const parsedDeadline = new Date(`${createForm.deadlineDate}T${createForm.deadlineTime || '18:00'}:00+05:30`);
    if (isNaN(parsedDeadline.getTime())) {
      showNotification('Invalid deadline date or time', true);
      return;
    }
    const deadlineIso = parsedDeadline.toISOString();
    const cleanSubtasks = createForm.subtasks.filter(s => s.title && s.title.trim() !== '');
    const cleanAttachments = Array.isArray(createForm.attachments) ? createForm.attachments : [];

    if (editingTask) {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        showNotification('Editing / reassigning a task requires an internet connection.', true);
        return;
      }
      setSavingTask(true);
      try {
        const res = await updateDelegationTaskDetails({
          taskId: editingTask.id,
          updates: {
            title: createForm.title,
            description: createForm.description,
            priority: createForm.priority,
            category: createForm.category,
            assigned_to_name: createForm.assigned_to_name || 'Assignee',
            assigned_to_email: createForm.assigned_to_email,
            assigned_to_department: createForm.assigned_to_department,
            deadline: deadlineIso,
            subtasks: cleanSubtasks,
            attachments: cleanAttachments
          },
          user: { name: userName, email: userEmail },
          tenantId: effectiveTenantId
        });
        if (res.success) {
          showNotification(`✏️ Updated ${editingTask.task_code || 'task'} successfully!`);
          setCreateModalOpen(false);
          setEditingTask(null);
          loadTasks();
        } else {
          showNotification(res.error || 'Failed to update task', true);
        }
      } catch (e) {
        showNotification(e.message || 'Failed to update task', true);
      } finally {
        setSavingTask(false);
      }
      return;
    }

    const buildOfflineTask = (offlineTaskId) => ({
      id: offlineTaskId,
      task_code: 'PENDING-SYNC',
      tenantId: effectiveTenantId,
      title: createForm.title,
      description: createForm.description,
      priority: createForm.priority,
      category: createForm.category,
      delegated_by_name: userName || 'Delegator',
      delegated_by_email: userEmail,
      assigned_to_name: createForm.assigned_to_name || 'Assignee',
      assigned_to_email: createForm.assigned_to_email,
      assigned_to_department: createForm.assigned_to_department,
      deadline: deadlineIso,
      subtasks: cleanSubtasks,
      attachments: cleanAttachments,
      status: 'PENDING',
      created_at: new Date().toISOString()
    });

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      const check = canPerformOfflineAction('delegationCreate');
      if (!check.allowed) {
        showNotification(check.reason, true);
        return;
      }
      const offlineTaskId = typeof crypto !== 'undefined' ? crypto.randomUUID?.() : null;
      if (!offlineTaskId) {
        showNotification('This browser cannot create a secure offline task ID.', true);
        return;
      }
      const offlineTask = buildOfflineTask(offlineTaskId);
      const queued = await enqueueOfflineAction('create', 'delegation_task', offlineTask);
      if (!queued) {
        showNotification('Task could not be saved on this device. Please retry.', true);
        return;
      }
      setTasks(prev => [offlineTask, ...prev]);
      showNotification(`⚡ Offline Mode: Task delegated to ${createForm.assigned_to_name}! Saved to device.`);
      setCreateModalOpen(false);
      return;
    }

    setSavingTask(true);
    try {
      const res = await createDelegationTask({
        title: createForm.title,
        description: createForm.description,
        priority: createForm.priority,
        category: createForm.category,
        delegated_by_name: userName || 'Delegator',
        delegated_by_email: userEmail,
        assigned_to_name: createForm.assigned_to_name || 'Assignee',
        assigned_to_email: createForm.assigned_to_email,
        assigned_to_department: createForm.assigned_to_department,
        deadline: deadlineIso,
        subtasks: cleanSubtasks,
        attachments: cleanAttachments
      }, effectiveTenantId);

      if (res.success) {
        const codeLabel = res.data?.task_code ? ` (${res.data.task_code})` : '';
        showNotification(`✅ Task${codeLabel} successfully delegated to ${createForm.assigned_to_name}!`);
        setCreateModalOpen(false);
        loadTasks();
      } else {
        showNotification(res.error || 'Failed to create task', true);
      }
    } catch (e) {
      console.warn('Network createDelegationTask failed, checking offline fallback:', e);
      const check = canPerformOfflineAction('delegationCreate');
      if (check.allowed) {
        const offlineTaskId = typeof crypto !== 'undefined' ? crypto.randomUUID?.() : null;
        if (!offlineTaskId) {
          showNotification('This browser cannot create a secure offline task ID.', true);
          return;
        }
        const offlineTask = buildOfflineTask(offlineTaskId);
        const queued = await enqueueOfflineAction('create', 'delegation_task', offlineTask);
        if (!queued) {
          showNotification('Task could not be saved on this device. Please retry.', true);
          return;
        }
        setTasks(prev => [offlineTask, ...prev]);
        showNotification(`⚡ Network Issue: Task delegated and saved to device!`);
        setCreateModalOpen(false);
      } else {
        showNotification(e.message, true);
      }
    } finally {
      setSavingTask(false);
    }
  };

  // ==========================================
  // STATUS & WORKFLOW HANDLERS
  // ==========================================

  const handleStartTask = async (task) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      const check = canPerformOfflineAction('delegationStatusUpdate');
      if (!check.allowed) {
        showNotification(check.reason, true);
        return;
      }
      const queued = await enqueueOfflineAction('update', 'delegation_update', {
        taskId: task.id,
        status: 'IN_PROGRESS',
        user: { name: userName, email: userEmail },
        tenantId: effectiveTenantId
      });
      if (!queued) {
        showNotification('Task update could not be saved on this device. Please retry.', true);
        return;
      }
      setTasks(prev => prev.map(t => t.id === task.id ? { ...t, status: 'IN_PROGRESS' } : t));
      showNotification('⚡ Offline: Task marked as In Progress (saved to device)');
      return;
    }

    try {
      const res = await updateTaskStatus({
        taskId: task.id,
        status: 'IN_PROGRESS',
        user: { name: userName, email: userEmail },
        tenantId: effectiveTenantId
      });
      if (res.success) {
        showNotification('Task marked as In Progress');
        loadTasks();
      }
    } catch (e) {
      const isNetErr = (typeof navigator !== 'undefined' && !navigator.onLine) ||
        (e && (e.name === 'TypeError' || /failed to fetch|network\s*error|load\s*failed|fetch failed/i.test(e.message || '')));
      if (isNetErr) {
        const check = canPerformOfflineAction('delegationStatusUpdate');
        if (check.allowed) {
          const queued = await enqueueOfflineAction('update', 'delegation_update', {
            taskId: task.id,
            status: 'IN_PROGRESS',
            user: { name: userName, email: userEmail },
            tenantId: effectiveTenantId
          });
          if (queued) {
            setTasks(prev => prev.map(t => t.id === task.id ? { ...t, status: 'IN_PROGRESS' } : t));
            showNotification('⚡ Network issue: Task marked as In Progress (saved to device)');
            return;
          }
        }
      }
      showNotification(e.message, true);
    }
  };

  const handleOpenSubmitModal = (task) => {
    setSubmittingTask(task);
    setSubmissionNotes(task.completion_notes || '');
    setSubmissionProof(task.completion_proof || '');
    setSubmittingReview(false);
    setUploadingProof(false);
    setSubmitModalOpen(true);
  };

  const handleUploadProofFile = async (event) => {
    const file = event?.target?.files?.[0];
    if (!file) return;
    event.target.value = '';
    if (file.size > 8 * 1024 * 1024) {
      showNotification('Proof file exceeds 8 MB limit.', true);
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      showNotification('File upload requires an active internet connection.', true);
      return;
    }
    setUploadingProof(true);
    try {
      const base64Data = await readFileAsBase64(file);
      const res = await uploadDelegationAttachment({
        fileName: file.name,
        contentType: file.type || 'application/octet-stream',
        base64Data,
        folder: 'proofs',
        tenantId: effectiveTenantId
      });
      if (res.success && res.url) {
        setSubmissionProof(res.url);
        showNotification(`✅ Deliverable proof uploaded: "${file.name}"`);
      } else {
        showNotification(res.error || 'Failed to upload proof file', true);
      }
    } catch (e) {
      showNotification(e.message || 'Proof upload failed', true);
    } finally {
      setUploadingProof(false);
    }
  };

  const handleSubmitTaskForReview = async () => {
    if (!submittingTask || submittingReview) return;

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      const check = canPerformOfflineAction('delegationStatusUpdate');
      if (!check.allowed) {
        showNotification(check.reason, true);
        return;
      }
      const queued = await enqueueOfflineAction('update', 'delegation_update', {
        taskId: submittingTask.id,
        status: 'SUBMITTED',
        completionNotes: submissionNotes,
        completionProof: submissionProof,
        user: { name: userName, email: userEmail },
        tenantId: effectiveTenantId
      });
      if (!queued) {
        showNotification('Task submission could not be saved on this device. Please retry.', true);
        return;
      }
      setTasks(prev => prev.map(t => t.id === submittingTask.id ? { ...t, status: 'SUBMITTED', completion_notes: submissionNotes, completion_proof: submissionProof } : t));
      showNotification('⚡ Offline Mode: Task submission saved to device! Will sync when connected.');
      setSubmitModalOpen(false);
      return;
    }

    setSubmittingReview(true);
    try {
      const res = await updateTaskStatus({
        taskId: submittingTask.id,
        status: 'SUBMITTED',
        completionNotes: submissionNotes,
        completionProof: submissionProof,
        user: { name: userName, email: userEmail },
        tenantId: effectiveTenantId
      });

      if (res.success) {
        showNotification('✅ Task submitted for Delegator review!');
        setSubmitModalOpen(false);
        loadTasks();
      } else {
        showNotification(res.error || 'Failed to submit task', true);
      }
    } catch (e) {
      const isNetErr = (typeof navigator !== 'undefined' && !navigator.onLine) ||
        (e && (e.name === 'TypeError' || /failed to fetch|network\s*error|load\s*failed|fetch failed/i.test(e.message || '')));
      if (isNetErr) {
        const check = canPerformOfflineAction('delegationStatusUpdate');
        if (check.allowed) {
          const queued = await enqueueOfflineAction('update', 'delegation_update', {
            taskId: submittingTask.id,
            status: 'SUBMITTED',
            completionNotes: submissionNotes,
            completionProof: submissionProof,
            user: { name: userName, email: userEmail },
            tenantId: effectiveTenantId
          });
          if (queued) {
            setTasks(prev => prev.map(t => t.id === submittingTask.id ? { ...t, status: 'SUBMITTED', completion_notes: submissionNotes, completion_proof: submissionProof } : t));
            showNotification('⚡ Network issue: Task submission saved to device! Will sync when connected.');
            setSubmitModalOpen(false);
            return;
          }
        }
      }
      showNotification(e.message, true);
    } finally {
      setSubmittingReview(false);
    }
  };

  const handleToggleSubtaskInList = async (task, subtaskId) => {
    const updatedSubtasks = (task.subtasks || []).map(st => {
      if (st.id === subtaskId) return { ...st, completed: !st.completed };
      return st;
    });

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      const check = canPerformOfflineAction('delegationStatusUpdate');
      if (!check.allowed) {
        showNotification(check.reason, true);
        return;
      }
      const queued = await enqueueOfflineAction('update', 'delegation_update', {
        taskId: task.id,
        status: task.status === 'PENDING' ? 'IN_PROGRESS' : task.status,
        subtasks: updatedSubtasks,
        user: { name: userName, email: userEmail },
        tenantId: effectiveTenantId
      });
      if (!queued) {
        showNotification('Subtask update could not be saved on this device. Please retry.', true);
        return;
      }
      setTasks(prev => prev.map(t => t.id === task.id ? { ...t, subtasks: updatedSubtasks } : t));
      return;
    }

    try {
      setTasks(prev => prev.map(t => t.id === task.id ? { ...t, subtasks: updatedSubtasks } : t));
      await updateTaskStatus({
        taskId: task.id,
        status: task.status === 'PENDING' ? 'IN_PROGRESS' : task.status,
        subtasks: updatedSubtasks,
        user: { name: userName, email: userEmail },
        tenantId: effectiveTenantId
      });
      loadTasks();
    } catch (e) {
      const isNetErr = (typeof navigator !== 'undefined' && !navigator.onLine) ||
        (e && (e.name === 'TypeError' || /failed to fetch|network\s*error|load\s*failed|fetch failed/i.test(e.message || '')));
      if (isNetErr) {
        const check = canPerformOfflineAction('delegationStatusUpdate');
        if (check.allowed) {
          const queued = await enqueueOfflineAction('update', 'delegation_update', {
            taskId: task.id,
            status: task.status === 'PENDING' ? 'IN_PROGRESS' : task.status,
            subtasks: updatedSubtasks,
            user: { name: userName, email: userEmail },
            tenantId: effectiveTenantId
          });
          if (queued) {
            setTasks(prev => prev.map(t => t.id === task.id ? { ...t, subtasks: updatedSubtasks } : t));
            return;
          }
        }
      }
      console.warn(e);
    }
  };

  // ==========================================
  // DELEGATOR VERIFICATION, LIFECYCLE & EXPORT HANDLERS
  // ==========================================

  const handleOpenVerifyModal = (task) => {
    setVerifyingTask(task);
    setRating(5);
    setFeedbackRemarks('');
    setReopenDeadlineDate(getISTDateKey(new Date(Date.now() + 24 * 60 * 60 * 1000)));
    setReopenDeadlineTime('18:00');
    setReviewActionBusy(false);
    setVerifyModalOpen(true);
  };

  const handleApproveTask = async () => {
    if (!verifyingTask || reviewActionBusy) return;

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      const check = canPerformOfflineAction('delegationApproval');
      if (!check.allowed) {
        showNotification(check.reason, true);
        return;
      }
    }

    setReviewActionBusy(true);
    try {
      const res = await verifyAndCompleteTask({
        taskId: verifyingTask.id,
        rating,
        feedbackRemarks,
        user: { name: userName, email: userEmail },
        tenantId: effectiveTenantId
      });

      if (res.success) {
        showNotification(`🎉 Task approved and closed with ${rating}★!`);
        setVerifyModalOpen(false);
        loadTasks();
      } else {
        showNotification(res.error || 'Failed to verify task', true);
      }
    } catch (e) {
      showNotification(e.message, true);
    } finally {
      setReviewActionBusy(false);
    }
  };

  const handleReopenTask = async () => {
    if (!verifyingTask || reviewActionBusy) return;
    if (!feedbackRemarks.trim()) {
      showNotification('Please specify rework notes / reason for reopening', true);
      return;
    }

    let newDeadline = null;
    if (reopenDeadlineDate) {
      const parsed = new Date(`${reopenDeadlineDate}T${reopenDeadlineTime || '18:00'}:00+05:30`);
      if (isNaN(parsed.getTime())) {
        showNotification('Invalid revision deadline date/time', true);
        return;
      }
      newDeadline = parsed.toISOString();
    }

    setReviewActionBusy(true);
    try {
      const res = await reopenTask({
        taskId: verifyingTask.id,
        remarks: feedbackRemarks,
        newDeadline,
        user: { name: userName, email: userEmail },
        tenantId: effectiveTenantId
      });

      if (res.success) {
        showNotification('Task reopened with revision instructions');
        setVerifyModalOpen(false);
        loadTasks();
      } else {
        showNotification(res.error || 'Failed to reopen task', true);
      }
    } catch (e) {
      showNotification(e.message, true);
    } finally {
      setReviewActionBusy(false);
    }
  };

  const handleSendReminder = async (task) => {
    if (!task || remindingTaskId) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      showNotification('Sending reminders requires an active internet connection.', true);
      return;
    }
    setRemindingTaskId(String(task.id));
    try {
      const res = await sendDelegationReminder({
        taskId: task.id,
        user: { name: userName, email: userEmail },
        tenantId: effectiveTenantId
      });
      if (res.success) {
        showNotification(`🔔 Reminder sent to ${task.assigned_to_name || task.assigned_to_email}!`);
        if (drawerTask && String(drawerTask.id) === String(task.id)) {
          const refreshed = await getTaskActivities(task.id, effectiveTenantId);
          if (refreshed.success) setActivities(refreshed.data || []);
        }
      } else {
        showNotification(res.error || 'Failed to send reminder', true);
      }
    } catch (e) {
      showNotification(e.message || 'Failed to send reminder', true);
    } finally {
      setRemindingTaskId(null);
    }
  };

  const handleOpenCancelModal = (task) => {
    setCancelModalTask(task);
    setCancelReason('');
  };

  const handleConfirmCancelTask = async () => {
    if (!cancelModalTask || cancellingTaskId) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      showNotification('Cancelling a task requires an active internet connection.', true);
      return;
    }
    setCancellingTaskId(String(cancelModalTask.id));
    try {
      const res = await cancelDelegationTask({
        taskId: cancelModalTask.id,
        reason: cancelReason,
        user: { name: userName, email: userEmail },
        tenantId: effectiveTenantId
      });
      if (res.success) {
        showNotification(`🚫 Task ${cancelModalTask.task_code || ''} cancelled.`);
        setCancelModalTask(null);
        setCancelReason('');
        loadTasks();
      } else {
        showNotification(res.error || 'Failed to cancel task', true);
      }
    } catch (e) {
      showNotification(e.message || 'Failed to cancel task', true);
    } finally {
      setCancellingTaskId(null);
    }
  };

  const buildTasksExportData = () => {
    const list = filteredTasks || [];
    const headers = [
      'Task Code', 'Title', 'Description', 'Priority', 'Category', 'Status',
      'Delegated By', 'Delegated By Email', 'Assigned To', 'Assigned To Email', 'Department',
      'Created At (IST)', 'Deadline (IST)', 'Completed At (IST)',
      'Checkpoints Done', 'Checkpoints Total', 'Rating', 'Deliverable Proof', 'Assignee Remarks', 'Feedback Remarks'
    ];
    const rows = list.map((t) => {
      const totalSt = Array.isArray(t.subtasks) ? t.subtasks.length : 0;
      const doneSt = Array.isArray(t.subtasks) ? t.subtasks.filter(s => s.completed).length : 0;
      return [
        t.task_code || '',
        t.title || '',
        t.description || '',
        t.priority || '',
        t.category || '',
        t.status || '',
        t.delegated_by_name || '',
        t.delegated_by_email || '',
        t.assigned_to_name || '',
        t.assigned_to_email || '',
        t.assigned_to_department || '',
        formatISTDateTime(t.created_at),
        formatISTDateTime(t.deadline),
        formatISTDateTime(t.completed_at),
        doneSt,
        totalSt,
        t.rating || '',
        t.completion_proof || '',
        t.completion_notes || '',
        t.feedback_remarks || ''
      ];
    });
    return { list, headers, rows };
  };

  const downloadExcelSheet = async (filename, sheetName, headers, rows) => {
    const ExcelMod = await import('exceljs/dist/exceljs.min.js');
    const ExcelJS = ExcelMod.default || ExcelMod;
    const { saveAs } = await import('file-saver');
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet(sheetName);
    worksheet.addRow(headers);
    const hdr = worksheet.getRow(1);
    hdr.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    hdr.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
    hdr.alignment = { vertical: 'middle', horizontal: 'center' };
    hdr.height = 24;
    rows.forEach((r) => worksheet.addRow(r));
    worksheet.views = [{ state: 'frozen', ySplit: 1 }];
    worksheet.columns.forEach((col, i) => {
      const base = String(headers[i] || '').length + 5;
      col.width = Math.min(42, Math.max(14, base));
    });
    const buffer = await workbook.xlsx.writeBuffer();
    saveAs(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), filename);
  };

  const handleExportTasksCsv = () => {
    if (!canExport) return;
    const { list, headers, rows } = buildTasksExportData();
    if (list.length === 0) {
      showNotification('No tasks match the current filter to export.', true);
      return;
    }
    const dateKey = getISTDateKey(new Date());
    downloadCsvFile(`delegation-tasks-${activeTab}-${dateKey}.csv`, headers, rows);
    showNotification(`Exported ${list.length} tasks to CSV.`);
  };

  const handleExportTasksExcel = async () => {
    if (!canExport) return;
    const { list, headers, rows } = buildTasksExportData();
    if (list.length === 0) {
      showNotification('No tasks match the current filter to export.', true);
      return;
    }
    try {
      const dateKey = getISTDateKey(new Date());
      await downloadExcelSheet(`delegation-tasks-${activeTab}-${dateKey}.xlsx`, 'Delegation Tasks', headers, rows);
      showNotification(`Exported ${list.length} tasks to Excel.`);
    } catch (err) {
      showNotification(`Excel export failed: ${err?.message || 'Unknown error'}`, true);
    }
  };

  const buildLeaderboardExportData = () => {
    const rowsData = (dashboardAnalytics?.leaderboard || []).filter((emp) => {
      if (leaderboardTier === 'ACTIVE' && !emp.isParticipating) return false;
      if (leaderboardTier !== 'ALL' && leaderboardTier !== 'ACTIVE' && emp.badge !== leaderboardTier) return false;
      if (leaderboardSearch) {
        const q = leaderboardSearch.toLowerCase();
        return (
          emp.name.toLowerCase().includes(q) ||
          emp.email.toLowerCase().includes(q) ||
          emp.department.toLowerCase().includes(q)
        );
      }
      return true;
    });
    const headers = [
      'Rank', 'Employee', 'Email', 'Department', 'Assigned (To)', 'Delegated (By)',
      'In Progress', 'Review Wait', 'Completed', 'Completed On Time', 'Overdue',
      'Avg Rating', 'Completion Rate %', 'On-Time Rate %', 'Performance Badge'
    ];
    const rows = rowsData.map((emp, idx) => [
      idx + 1,
      emp.name || '',
      emp.email || '',
      emp.department || '',
      emp.assignedTotal ?? 0,
      emp.delegatedTotal ?? 0,
      emp.inProgress ?? 0,
      emp.submitted ?? 0,
      emp.completed ?? 0,
      emp.completedOnTime ?? 0,
      emp.overdue ?? 0,
      emp.avgRating ?? '-',
      emp.completionRate !== null && emp.completionRate !== undefined ? `${emp.completionRate}%` : '-',
      emp.onTimeRate !== null && emp.onTimeRate !== undefined ? `${emp.onTimeRate}%` : '-',
      emp.badge || ''
    ]);
    return { rowsData, headers, rows };
  };

  const handleExportLeaderboardCsv = () => {
    if (!canExport) return;
    const { rowsData, headers, rows } = buildLeaderboardExportData();
    if (rowsData.length === 0) {
      showNotification('No leaderboard records match the current filter.', true);
      return;
    }
    const dateKey = getISTDateKey(new Date());
    downloadCsvFile(`delegation-leaderboard-${dateKey}.csv`, headers, rows);
    showNotification(`Exported ${rowsData.length} leaderboard records to CSV.`);
  };

  const handleExportLeaderboardExcel = async () => {
    if (!canExport) return;
    const { rowsData, headers, rows } = buildLeaderboardExportData();
    if (rowsData.length === 0) {
      showNotification('No leaderboard records match the current filter.', true);
      return;
    }
    try {
      const dateKey = getISTDateKey(new Date());
      await downloadExcelSheet(`delegation-leaderboard-${dateKey}.xlsx`, 'Leaderboard', headers, rows);
      showNotification(`Exported ${rowsData.length} leaderboard records to Excel.`);
    } catch (err) {
      showNotification(`Excel export failed: ${err?.message || 'Unknown error'}`, true);
    }
  };

  // ==========================================
  // TASK ACTIVITY & DISCUSSION DRAWER
  // ==========================================

  const handleSendComment = async () => {
    if (!drawerTask || !newComment.trim()) return;
    setSendingComment(true);
    try {
      const res = await addTaskComment({
        taskId: drawerTask.id,
        comment: newComment,
        user: { name: userName, email: userEmail },
        tenantId: effectiveTenantId
      });

      if (res.success) {
        setNewComment('');
        const refreshed = await getTaskActivities(drawerTask.id, effectiveTenantId);
        if (refreshed.success) setActivities(refreshed.data || []);
      }
    } catch (e) {
      showNotification(e.message, true);
    } finally {
      setSendingComment(false);
    }
  };

  // Helper for deadline countdown string
  const formatDeadlineBadge = (deadlineStr, status) => {
    const upperSt = String(status || '').trim().toUpperCase();
    if (upperSt === 'COMPLETED' || upperSt === 'CANCELLED') {
      return { text: upperSt === 'CANCELLED' ? 'Cancelled' : 'Closed', color: '#166534', bg: '#dcfce7', isLate: false };
    }
    if (upperSt === 'SUBMITTED') {
      const submittedLate = deadlineStr ? new Date(deadlineStr) < new Date() : false;
      return {
        text: submittedLate ? '⏳ In Review (After Due)' : '⏳ In Review',
        color: '#b45309',
        bg: '#fef3c7',
        isLate: false
      };
    }

    const now = new Date();
    const deadline = new Date(deadlineStr);
    const diffMs = deadline - now;
    const diffHours = Math.round(diffMs / (1000 * 60 * 60));
    const diffDays = Math.round(diffMs / (1000 * 60 * 60 * 24));

    if (diffMs < 0) {
      const absHours = Math.abs(diffHours);
      const absDays = Math.abs(diffDays);
      const lateText = absDays > 1 ? `${absDays} days late` : `${absHours} hrs late`;
      return { text: `⚠️ Overdue (${lateText})`, color: '#991b1b', bg: '#fee2e2', isLate: true };
    }

    if (diffHours <= 4) {
      return { text: `⏰ Due in ${diffHours} hrs`, color: '#92400e', bg: '#fef3c7', isLate: false };
    }

    if (diffDays <= 1) {
      return { text: '⚡ Due Tomorrow', color: '#1e40af', bg: '#dbeafe', isLate: false };
    }

    return {
      text: `📅 Due in ${diffDays} days (${deadline.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })})`,
      color: '#475569',
      bg: '#f1f5f9',
      isLate: false
    };
  };

  const isDashboard = activeTab === 'dashboard';
  const completionStatus = dashboardAnalytics.completionRate >= 90
    ? { tone: 'success', status: 'Star' }
    : dashboardAnalytics.completionRate >= 75
      ? { tone: 'warning', status: 'Reliable' }
      : { tone: 'danger', status: 'At risk' };
  return (
    <div ref={moduleScrollRef} className="p-0 flex flex-col gap-3 h-full overflow-y-auto text-ink [scrollbar-gutter:stable]">
      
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

      {/* Mobile-only tab bar (desktop already lists all 4 links directly under Delegation Tasks in sidebar) */}
      <nav className="md:hidden crm-saas-card p-1 flex flex-nowrap overflow-x-auto no-scrollbar items-center gap-1" aria-label="Delegation pages">
        {[
          moduleAccess?.delegation?.sub_items?.dashboard?.view !== false && { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
          canAccessToMe && { id: 'to_me', label: 'To Me', icon: Inbox },
          canAccessByMe && { id: 'by_me', label: 'By Me', icon: Send },
          canAccessTeamBoard && { id: 'all', label: 'Team Board', icon: Users }
        ].filter(Boolean).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-current={activeTab === id ? 'page' : undefined}
            onClick={() => handleTabChange(id)}
            className={`shrink-0 px-2.5 py-1.5 rounded-lg border-0 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition ${
              activeTab === id ? 'bg-accent text-white shadow-xs' : 'bg-transparent text-muted hover:text-ink hover:bg-raised'
            }`}
          >
            <Icon size={13} strokeWidth={1.75} aria-hidden="true" />
            {label}
          </button>
        ))}
      </nav>

      {/* Bar 1: Ultra-compact single-line KPI + Action Bar (matched to Complaint Management) */}
      <div className="crm-saas-card px-2.5 py-1.5 flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center flex-wrap gap-2 min-w-0">
          <div className="hidden md:flex items-center gap-1.5 shrink-0">
            <div className="w-6 h-6 rounded-md bg-accent/12 border border-solid border-accent/25 text-accent flex items-center justify-center shrink-0">
              <Users size={13} />
            </div>
            <span className="text-[13px] font-bold text-ink whitespace-nowrap">Delegation</span>
          </div>

          {!isDashboard && (
            <div className="md:pl-2 md:border-0 md:border-l md:border-solid md:border-line flex items-center flex-nowrap overflow-x-auto no-scrollbar max-w-full md:flex-wrap gap-1.5 text-[12px] md:text-[11.5px] tabular-nums w-full md:w-auto">
              {(activeTabKpis || []).map((metric) => {
                const toneClass =
                  metric.tone === 'danger'
                    ? 'bg-red-500/10 border-red-500/25 text-red-600 dark:text-red-400'
                    : metric.tone === 'warning'
                    ? 'bg-amber-500/10 border-amber-500/25 text-amber-700 dark:text-amber-300'
                    : metric.tone === 'success'
                    ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
                    : metric.tone === 'accent'
                    ? 'bg-sky-500/10 border-sky-500/25 text-sky-700 dark:text-sky-300'
                    : 'bg-raised border-line text-muted';
                return (
                  <span
                    key={metric.label}
                    title={metric.subtext || metric.label}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-solid font-semibold whitespace-nowrap shrink-0 ${toneClass}`}
                  >
                    {metric.label}: <strong className="tabular-nums text-ink">{metric.value}</strong>
                  </span>
                );
              })}
              <span role="status" className="text-[11px] font-semibold text-muted whitespace-nowrap shrink-0 ml-0.5">
                {loading ? 'Loading…' : syncing ? 'Syncing…' : ''}
              </span>
            </div>
          )}
        </div>

        <div className="flex items-center flex-wrap gap-1.5 w-full md:w-auto md:ml-auto shrink-0">
          <ExportSplitButton
            size="xs"
            onExportExcel={isDashboard ? handleExportLeaderboardExcel : handleExportTasksExcel}
            onExportCsv={isDashboard ? handleExportLeaderboardCsv : handleExportTasksCsv}
            filteredCount={isDashboard ? undefined : filteredTasks.length}
            totalCount={isDashboard ? undefined : tasks.length}
            title={isDashboard ? 'Export Leaderboard' : 'Export Filtered Tasks'}
          />
          <button
            type="button"
            className="px-2.5 py-1 bg-surface border border-solid border-line rounded-lg text-ink hover:bg-raised inline-flex items-center gap-1 text-xs font-semibold transition cursor-pointer whitespace-nowrap"
            onClick={() => { loadTasks({ forceRefreshAll: true }); loadEmployees(); }}
          >
            <RefreshCw size={12} className={(loading || syncing) ? 'animate-spin' : ''} aria-hidden="true" /> Refresh
          </button>
          <button
            type="button"
            className="border-0 px-3 py-1 rounded-lg bg-accent hover:bg-accent-hover text-white inline-flex items-center gap-1 cursor-pointer text-xs font-semibold shadow-xs transition whitespace-nowrap"
            onClick={handleOpenCreateModal}
          >
            <Plus size={13} aria-hidden="true" /> Assign New Task
          </button>
        </div>
      </div>

      {/* ==================================================== */}
      {/* 📊 DELEGATION DASHBOARD VIEW                        */}
      {/* ==================================================== */}
      {isDashboard && (
        <div className="flex flex-col gap-3.5 min-w-0 shrink-0">
          
          <div className={styles.filterBar} role="group" aria-label="Dashboard filters">
            <DelegationScopePicker
              label="View Scope"
              showLabel
              value={dashboardScope}
              onChange={setDashboardScope}
              options={[
                { value: 'MY_DELEGATIONS', label: 'My Delegations' },
                (isReportingManager || isManager) && { value: 'MY_TEAM', label: `My Team (${myReportingTeam.length})` },
                isAdmin && { value: 'COMPANY_WIDE', label: 'Entire Company' }
              ].filter(Boolean)}
            />
            <DateRangePicker
              preset={dashboardTimeRange}
              startDate={customStartDate}
              endDate={customEndDate}
              allowAllTime={true}
              presetOptions={delegationDatePresetOptions}
              rangeResolver={resolveDelegationDateRange}
              title="Filter Dashboard Date Range"
              style={{ minHeight: '34px', padding: '0.35rem 0.7rem', borderRadius: '7px', fontSize: '0.8125rem' }}
              onChange={({ preset, startDate, endDate }) => {
                setDashboardTimeRange(preset);
                setCustomStartDate(startDate || '');
                setCustomEndDate(endDate === 'Onwards' ? '' : (endDate || ''));
              }}
            />

            <select
              aria-label="Department"
              value={dashboardDept}
              onChange={event => setDashboardDept(event.target.value)}
              className={`${styles.field} ${styles.departmentField} w-full sm:w-auto max-sm:flex-[1_1_100%]! max-sm:[max-inline-size:none]!`}
            >
              <option value="ALL">All Departments</option>
              {availableDepartments.map(department => <option key={department} value={department}>{department}</option>)}
            </select>

            <select
              aria-label="Category"
              value={dashboardCategory}
              onChange={event => setDashboardCategory(event.target.value)}
              className={`${styles.field} ${styles.categoryField} w-full sm:w-auto max-sm:flex-[1_1_100%]! max-sm:[max-inline-size:none]!`}
            >
              <option value="ALL">All Categories</option>
              {dashboardCategoryGroups.map(group => (
                <optgroup key={group.id} label={`${group.icon} ${group.domain}`}>
                  {group.categories.map(category => <option key={category} value={category}>{category}</option>)}
                </optgroup>
              ))}
              {legacyCategories.length > 0 && (
                <optgroup label="Legacy Categories">
                  {legacyCategories.map(category => <option key={category} value={category}>{category}</option>)}
                </optgroup>
              )}
            </select>
          </div>

          <DelegationMetrics label="Dashboard metrics" metrics={[
            {
              label: 'Completion score',
              value: `${dashboardAnalytics.completionRate}%`,
              subtext: `${dashboardAnalytics.completed} of ${dashboardAnalytics.totalTasks} tasks closed`,
              progress: dashboardAnalytics.completionRate,
              icon: Award,
              ...completionStatus
            },
            {
              label: 'Total delegated',
              value: dashboardAnalytics.totalTasks,
              subtext: 'Across selected filters',
              icon: Layers,
              kpiTone: 'indigo'
            },
            {
              label: 'Active',
              value: dashboardAnalytics.inProgress + dashboardAnalytics.pending,
              subtext: `${dashboardAnalytics.inProgress} in progress · ${dashboardAnalytics.pending} pending`,
              icon: TrendingUp,
              tone: 'accent'
            },
            {
              label: 'In review',
              value: dashboardAnalytics.submitted,
              subtext: 'Waiting for rating',
              icon: Clock,
              tone: 'warning'
            },
            {
              label: 'Overdue',
              value: dashboardAnalytics.overdueActive,
              subtext: 'Past deadline',
              icon: AlertTriangle,
              tone: 'danger'
            },
            {
              label: 'Average rating',
              value: dashboardAnalytics.avgRating,
              valueSuffix: '/ 5.0',
              subtext: `${dashboardAnalytics.ratedTasksCount} verified sign-offs`,
              icon: Star,
              kpiTone: 'violet'
            }
          ]} />

          {/* Analytics Breakdown Row (Status & Priority Matrices) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
            
            {/* Status Distribution */}
            <div className="crm-saas-card p-3 md:p-5 min-w-0 flex flex-col gap-2.5 md:gap-3.5">
              <div className="flex justify-between items-center gap-2">
                <h3 className="m-0 text-sm sm:text-base font-bold text-ink flex items-center gap-2 tracking-tight">
                  <BarChart3 size={17} className="text-accent" /> Task Status Distribution
                </h3>
                <span className="text-xs font-semibold text-muted tabular-nums">{dashboardAnalytics.totalTasks} total</span>
              </div>

              <div className="flex flex-col gap-2.5">
                {[
                  { label: 'Completed (Approved)', count: dashboardAnalytics.completed, color: '#10b981' },
                  { label: 'In Progress', count: dashboardAnalytics.inProgress, color: '#3b82f6' },
                  { label: 'Submitted (Waiting Review)', count: dashboardAnalytics.submitted, color: '#f59e0b' },
                  { label: 'Pending (Not Started)', count: dashboardAnalytics.pending, color: '#64748b' },
                  { label: 'Reopened', count: dashboardAnalytics.reopened, color: '#ef4444' }
                ].map(st => {
                  const pct = dashboardAnalytics.totalTasks > 0 ? Math.round((st.count / dashboardAnalytics.totalTasks) * 100) : 0;
                  return (
                    <div key={st.label} className="flex flex-col gap-1">
                      <div className="flex justify-between text-xs font-semibold tabular-nums">
                        <span className="text-ink">{st.label}</span>
                        <span style={{ color: st.color }}>{st.count} ({pct}%)</span>
                      </div>
                      <div className="w-full h-2 bg-raised rounded-full overflow-hidden">
                        <div className="h-full rounded-full transition-all duration-300" style={{ width: `${pct}%`, backgroundColor: st.color }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Priority & SLA Risk Breakdown */}
            <div className="crm-saas-card p-3 md:p-5 min-w-0 flex flex-col gap-2.5 md:gap-3.5">
              <div className="flex justify-between items-center gap-2">
                <h3 className="m-0 text-sm sm:text-base font-bold text-ink flex items-center gap-2 tracking-tight">
                  <Flame size={17} className="text-red-500" /> Priority &amp; SLA Risk Breakdown
                </h3>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {Object.entries(dashboardAnalytics.priorityStats).map(([prioKey, stats]) => {
                  const cfg = getDelegationPriorityMeta(prioKey);
                  const complPct = stats.total > 0 ? Math.round((stats.completed / stats.total) * 100) : 0;
                  return (
                    <div
                      key={prioKey}
                      className="rounded-xl p-3 flex flex-col gap-1.5 border border-solid transition-all"
                      style={{
                        backgroundColor: `${cfg.color}0d`,
                        borderColor: `${cfg.color}30`
                      }}
                    >
                      <div className="flex justify-between items-center gap-1.5">
                        <span className="text-xs font-bold" style={{ color: cfg.color }}>
                          {cfg.icon} {cfg.label}
                        </span>
                        <span className="text-[11px] font-bold tabular-nums" style={{ color: cfg.color }}>
                          {stats.total} tasks
                        </span>
                      </div>
                      <div className="text-xs text-muted flex flex-col gap-0.5 tabular-nums">
                        <div>✅ {stats.completed} Done ({complPct}%)</div>
                        <div>⚡ {stats.inProgress} In Progress</div>
                        {stats.overdue > 0 && <div className="text-red-600 dark:text-red-400 font-bold">⚠️ {stats.overdue} Overdue</div>}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

          </div>

          {/* Critical Escalations & Urgent Watchlist */}
          {dashboardAnalytics.criticalTasks.length > 0 && (
            <div className="bg-orange-500/8 border border-solid border-orange-500/30 rounded-2xl p-4 min-w-0 flex flex-col gap-3">
              <div className="flex justify-between items-center flex-wrap gap-2">
                <h3 className="m-0 text-sm sm:text-base font-bold text-orange-600 dark:text-orange-400 flex items-center gap-2 tracking-tight">
                  <AlertTriangle size={17} /> 🚨 Critical Attention &amp; Overdue Escalations ({dashboardAnalytics.criticalTasks.length})
                </h3>
                <span className="hidden md:inline text-xs text-orange-600 dark:text-orange-400 font-semibold">Action Required by Delegator / Assignee</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                {dashboardAnalytics.criticalTasks.map(task => {
                  const prio = getDelegationPriorityMeta(task.priority);
                  const deadlineBadge = formatDeadlineBadge(task.deadline, task.status);
                  return (
                    <div
                      key={task.id}
                      className={`crm-saas-card crm-saas-card-interactive p-3.5 flex flex-col gap-2.5 ${
                        deadlineBadge.isLate ? 'border-red-500/45' : 'border-orange-500/30'
                      }`}
                    >
                      <div className="flex justify-between items-center gap-2 flex-wrap">
                        <span
                          className="text-[11px] px-2 py-0.5 rounded-md font-bold"
                          style={{ backgroundColor: prio.bg, color: prio.color }}
                        >
                          {prio.icon} {prio.label}
                        </span>
                        <span
                          className="text-[11px] px-2 py-0.5 rounded-md font-bold"
                          style={{ backgroundColor: deadlineBadge.bg, color: deadlineBadge.color }}
                        >
                          {deadlineBadge.text}
                        </span>
                      </div>
                      <h4 className="m-0 text-sm font-semibold text-ink leading-snug">
                        {task.title}
                      </h4>
                      <div className="flex justify-between items-center text-xs text-muted pt-1 border-0 border-t border-solid border-line">
                        <span>👤 {task.assigned_to_name}</span>
                        <button
                          type="button"
                          onClick={() => handleOpenDrawer(task)}
                          className="bg-blue-500/10 hover:bg-blue-500/18 border border-solid border-blue-500/30 text-blue-600 dark:text-blue-400 px-2.5 py-1 rounded-lg cursor-pointer font-semibold text-[11px] transition-colors"
                        >
                          View &amp; Action →
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Employee Delegation Accountability & Leaderboard Table */}
          <div className="crm-saas-card p-3 md:p-5 min-w-0 flex flex-col gap-2.5 md:gap-3.5">
            
            <div role="group" aria-label="Leaderboard controls" className={styles.leaderboardControls}>
              <div className={styles.leaderboardHeading}>
                <div className={styles.leaderboardTitle}>
                  <h3>
                    <Award size={17} strokeWidth={1.75} aria-hidden="true" />
                    Employee Leaderboard
                  </h3>
                  <p className="hidden md:block">Select a task count to see details.</p>
                </div>
                <div className={styles.viewToggle}>
                  <TableViewToggle view={leaderboardView} onChange={setLeaderboardView} />
                </div>
              </div>

              <UniversalFilterBar
                variant="embedded"
                searchValue={leaderboardSearch}
                onSearchChange={setLeaderboardSearch}
                searchPlaceholder="Search staff, email or department"
                searchAriaLabel="Search staff"
                filterSheetTitle="Leaderboard Filters"
                activeFilterCount={leaderboardTier !== 'ALL' ? 1 : 0}
                onReset={() => { setLeaderboardSearch(''); setLeaderboardTier('ALL'); }}
                filters={
                  <div role="group" aria-label="Performance tier" className={`${styles.scopePicker} flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar md:flex-wrap max-md:flex-nowrap! max-md:w-full! max-md:overflow-x-auto! max-md:whitespace-nowrap!`}>
                    {[
                      { id: 'ALL', label: 'All Staff' },
                      { id: 'ACTIVE', label: 'Active' },
                      { id: 'STAR', label: 'Star (≥90%)' },
                      { id: 'RELIABLE', label: 'Reliable (75–89%)' },
                      { id: 'ON_TRACK', label: 'On Track' },
                      { id: 'AT_RISK', label: 'At Risk' },
                      { id: 'NO_TASKS', label: 'No Tasks' }
                    ].map(tier => (
                      <button
                        key={tier.id}
                        type="button"
                        className={`${styles.scopeButton} shrink-0 whitespace-nowrap`}
                        aria-pressed={leaderboardTier === tier.id}
                        onClick={() => setLeaderboardTier(tier.id)}
                      >
                        {tier.label}
                      </button>
                    ))}
                  </div>
                }
              />
            </div>

            {/* Leaderboard Table */}
            <div className="overflow-x-auto border border-solid border-line rounded-xl">
              <MobileTableView id={DELEGATION_LEADERBOARD_ID} hideToggle view={leaderboardView}><table className="w-full border-collapse text-left text-xs sm:text-[13px]">
                <thead>
                  <tr className="bg-raised border-0 border-b border-solid border-line text-muted text-[11px] uppercase tracking-wider">
                    <th className="px-3.5 py-3 text-center font-bold whitespace-nowrap">Rank</th>
                    <th className="px-3.5 py-3 font-bold whitespace-nowrap">Employee</th>
                    <th className="px-3.5 py-3 font-bold whitespace-nowrap">Department</th>
                    <th className="px-3.5 py-3 text-center font-bold whitespace-nowrap" title="Tasks assigned to this employee">📥 Assigned (To)</th>
                    <th className="px-3.5 py-3 text-center font-bold whitespace-nowrap" title="Tasks delegated by this employee to others">📤 Delegated (By)</th>
                    <th className="px-3.5 py-3 text-center font-bold whitespace-nowrap">⚡ In Progress</th>
                    <th className="px-3.5 py-3 text-center font-bold whitespace-nowrap">⏳ Review Wait</th>
                    <th className="px-3.5 py-3 text-center font-bold whitespace-nowrap">✓ Completed</th>
                    <th className="px-3.5 py-3 text-center font-bold whitespace-nowrap">⚠️ Overdue</th>
                    <th className="px-3.5 py-3 text-center font-bold whitespace-nowrap">Avg Rating</th>
                    <th className="px-3.5 py-3 font-bold whitespace-nowrap">Completion Rate</th>
                    <th className="px-3.5 py-3 text-center font-bold whitespace-nowrap">Status Badge</th>
                  </tr>
                </thead>
                <tbody>
                  {dashboardAnalytics.leaderboard
                    .filter(emp => {
                      if (leaderboardTier === 'ACTIVE' && !emp.isParticipating) return false;
                      if (leaderboardTier !== 'ALL' && leaderboardTier !== 'ACTIVE' && emp.badge !== leaderboardTier) return false;
                      if (leaderboardSearch) {
                        const q = leaderboardSearch.toLowerCase();
                        return (
                          emp.name.toLowerCase().includes(q) ||
                          emp.email.toLowerCase().includes(q) ||
                          emp.department.toLowerCase().includes(q)
                        );
                      }
                      return true;
                    })
                    .map((emp, idx) => {
                      const medal = emp.isParticipating && emp.completed > 0
                        ? (idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`)
                        : `#${idx + 1}`;

                      return (
                        <tr key={emp.email} className="border-0 border-b border-solid border-line last:border-b-0 hover:bg-raised/60 transition-colors">
                          {/* Rank */}
                          <td className={`px-3.5 py-3 text-center font-bold text-sm tabular-nums ${emp.isParticipating ? 'text-ink' : 'text-muted'}`}>
                            {medal}
                          </td>

                          {/* Employee info */}
                          <td className="px-3.5 py-3 min-w-[170px]">
                            <div className="font-semibold text-ink">{emp.name}</div>
                            <div className="text-[11px] text-muted truncate max-w-[200px]" title={emp.email}>{emp.email}</div>
                          </td>

                          {/* Department */}
                          <td className="px-3.5 py-3">
                            <span className="bg-raised border border-solid border-line text-muted px-2 py-0.5 rounded-md text-[11px] font-semibold">
                              {emp.department}
                            </span>
                          </td>

                          {/* Tasks Assigned (To) - Clickable Drilldown */}
                          <td className="px-3.5 py-3 text-center">
                            <button
                              type="button"
                              onClick={() => emp.assignedTotal > 0 && handleOpenDrilldown(emp, 'ASSIGNED_ALL')}
                              disabled={emp.assignedTotal === 0}
                              className={`border-0 font-bold text-xs px-2.5 py-1 rounded-lg tabular-nums transition-all ${
                                emp.assignedTotal > 0
                                  ? 'bg-blue-500/12 hover:bg-blue-500/20 text-blue-700 dark:text-blue-400 cursor-pointer'
                                  : 'bg-transparent text-muted cursor-default'
                              }`}
                              title={emp.assignedTotal > 0 ? `Click to view all ${emp.assignedTotal} assigned tasks` : 'No tasks assigned'}
                            >
                              {emp.assignedTotal}
                            </button>
                          </td>

                          {/* Tasks Delegated (By) - Clickable Drilldown */}
                          <td className="px-3.5 py-3 text-center">
                            <button
                              type="button"
                              onClick={() => emp.delegatedTotal > 0 && handleOpenDrilldown(emp, 'DELEGATED_ALL')}
                              disabled={emp.delegatedTotal === 0}
                              className={`border-0 font-bold text-xs px-2.5 py-1 rounded-lg tabular-nums transition-all ${
                                emp.delegatedTotal > 0
                                  ? 'bg-violet-500/12 hover:bg-violet-500/20 text-violet-700 dark:text-violet-400 cursor-pointer'
                                  : 'bg-transparent text-muted cursor-default'
                              }`}
                              title={emp.delegatedTotal > 0 ? `Click to view ${emp.delegatedTotal} tasks delegated by ${emp.name}` : 'No tasks delegated'}
                            >
                              {emp.delegatedTotal}
                            </button>
                          </td>

                          {/* In Progress - Clickable Drilldown */}
                          <td className="px-3.5 py-3 text-center">
                            <button
                              type="button"
                              onClick={() => emp.inProgress > 0 && handleOpenDrilldown(emp, 'IN_PROGRESS')}
                              disabled={emp.inProgress === 0}
                              className={`border-0 font-bold text-xs px-2.5 py-1 rounded-lg tabular-nums transition-all ${
                                emp.inProgress > 0
                                  ? 'bg-sky-500/12 hover:bg-sky-500/20 text-sky-700 dark:text-sky-400 cursor-pointer'
                                  : 'bg-transparent text-muted cursor-default'
                              }`}
                              title={emp.inProgress > 0 ? 'Click to view in-progress tasks' : '0 in progress'}
                            >
                              {emp.inProgress}
                            </button>
                          </td>

                          {/* Waiting Review (Submitted) - Clickable Drilldown */}
                          <td className="px-3.5 py-3 text-center">
                            <button
                              type="button"
                              onClick={() => emp.submitted > 0 && handleOpenDrilldown(emp, 'SUBMITTED')}
                              disabled={emp.submitted === 0}
                              className={`border-0 font-bold text-xs px-2.5 py-1 rounded-lg tabular-nums transition-all ${
                                emp.submitted > 0
                                  ? 'bg-amber-500/12 hover:bg-amber-500/20 text-amber-700 dark:text-amber-400 cursor-pointer'
                                  : 'bg-transparent text-muted cursor-default'
                              }`}
                              title={emp.submitted > 0 ? 'Click to view tasks submitted for review' : '0 pending review'}
                            >
                              {emp.submitted}
                            </button>
                          </td>

                          {/* Completed - Clickable Drilldown */}
                          <td className="px-3.5 py-3 text-center">
                            <button
                              type="button"
                              onClick={() => emp.completed > 0 && handleOpenDrilldown(emp, 'COMPLETED')}
                              disabled={emp.completed === 0}
                              className={`border-0 font-bold text-xs px-2.5 py-1 rounded-lg tabular-nums transition-all ${
                                emp.completed > 0
                                  ? 'bg-emerald-500/12 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 cursor-pointer'
                                  : 'bg-transparent text-muted cursor-default'
                              }`}
                              title={emp.completed > 0 ? 'Click to view completed tasks' : '0 completed'}
                            >
                              {emp.completed}
                            </button>
                          </td>

                          {/* Overdue - Clickable Drilldown */}
                          <td className="px-3.5 py-3 text-center">
                            <button
                              type="button"
                              onClick={() => emp.overdue > 0 && handleOpenDrilldown(emp, 'OVERDUE')}
                              disabled={emp.overdue === 0}
                              className={`border-0 font-bold text-xs px-2.5 py-1 rounded-lg tabular-nums transition-all ${
                                emp.overdue > 0
                                  ? 'bg-red-500/12 hover:bg-red-500/20 text-red-700 dark:text-red-400 cursor-pointer'
                                  : 'bg-transparent text-muted cursor-default'
                              }`}
                              title={emp.overdue > 0 ? 'Click to view overdue tasks' : '0 overdue'}
                            >
                              {emp.overdue > 0 ? `⚠️ ${emp.overdue}` : '0'}
                            </button>
                          </td>

                          {/* Avg Rating */}
                          <td className={`px-3.5 py-3 text-center font-bold tabular-nums ${emp.avgRating !== '-' ? 'text-amber-500' : 'text-muted'}`}>
                            {emp.avgRating !== '-' ? `${emp.avgRating} ★` : '-'}
                          </td>

                          {/* Completion Rate Progress Bar */}
                          <td className="px-3.5 py-3 min-w-[130px]">
                            {emp.completionRate !== null ? (
                              <div className="flex items-center gap-2">
                                <div className="flex-1 h-1.5 bg-line rounded-full overflow-hidden">
                                  <div
                                    className={`h-full rounded-full ${
                                      emp.completionRate >= 90 ? 'bg-emerald-500' : emp.completionRate >= 75 ? 'bg-amber-500' : emp.overdue > 0 ? 'bg-red-500' : 'bg-blue-500'
                                    }`}
                                    style={{ width: `${emp.completionRate}%` }}
                                  />
                                </div>
                                <span className="text-xs font-bold text-ink tabular-nums w-9 text-right">
                                  {emp.completionRate}%
                                </span>
                              </div>
                            ) : (
                              <span className="text-xs text-muted">-</span>
                            )}
                          </td>

                          {/* Status Badge */}
                          <td className="px-3.5 py-3 text-center whitespace-nowrap">
                            {emp.badge === 'STAR' && (
                              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border border-solid border-emerald-500/25 whitespace-nowrap">
                                🌟 Star
                              </span>
                            )}
                            {emp.badge === 'RELIABLE' && (
                              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/12 text-amber-700 dark:text-amber-400 border border-solid border-amber-500/25 whitespace-nowrap">
                                👍 Reliable
                              </span>
                            )}
                            {emp.badge === 'ON_TRACK' && (
                              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-500/12 text-blue-700 dark:text-blue-400 border border-solid border-blue-500/25 whitespace-nowrap">
                                ⚡ On Track
                              </span>
                            )}
                            {emp.badge === 'AT_RISK' && (
                              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-red-500/12 text-red-700 dark:text-red-400 border border-solid border-red-500/25 whitespace-nowrap">
                                🚨 At Risk
                              </span>
                            )}
                            {emp.badge === 'DELEGATOR' && (
                              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-violet-500/12 text-violet-700 dark:text-violet-400 border border-solid border-violet-500/25 whitespace-nowrap">
                                📤 Delegator
                              </span>
                            )}
                            {emp.badge === 'NO_TASKS' && (
                              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-raised text-muted border border-solid border-line whitespace-nowrap">
                                ⚪ No Tasks
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  {dashboardAnalytics.leaderboard.length === 0 && (
                    <tr>
                      <td colSpan={12} className="py-10 px-4 text-center text-muted text-xs">
                        No employee data found matching filters.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table></MobileTableView>
            </div>

          </div>

        </div>
      )}

      {!isDashboard && (
        <UniversalFilterBar
          className="mb-2"
          searchValue={searchQuery}
          onSearchChange={setSearchQuery}
          searchPlaceholder="Search task title, code, employee, category..."
          searchAriaLabel="Search tasks"
          filterSheetTitle="Task Filters"
          activeFilterCount={
            (statusFilter !== 'ALL' ? 1 : 0) +
            (priorityFilter !== 'ALL' ? 1 : 0) +
            (taskDateRange !== 'all' ? 1 : 0) +
            (activeTab === 'all' && teamBoardFilter !== 'ALL' ? 1 : 0)
          }
          onReset={() => {
            setSearchQuery('');
            setStatusFilter('ALL');
            setPriorityFilter('ALL');
            setTaskDateRange('all');
            setTaskCustomStartDate('');
            setTaskCustomEndDate('');
            if (activeTab === 'all') setTeamBoardFilter('ALL');
          }}
          filters={
            <>
              {activeTab === 'all' && (isAdmin || myReportingTeam.length > 0) && (
                <DelegationScopePicker
                  label="Task scope"
                  value={teamBoardFilter}
                  onChange={setTeamBoardFilter}
                  options={[
                    isAdmin && { value: 'ALL', label: 'All Company' },
                    myReportingTeam.length > 0 && { value: 'MY_TEAM', label: `My Reporting Team (${myReportingTeam.length})` }
                  ].filter(Boolean)}
                />
              )}

              <select
                aria-label="Task status"
                value={statusFilter}
                onChange={event => setStatusFilter(event.target.value)}
                className={UFB_SELECT_CLASS}
              >
                <option value="ALL">All Statuses</option>
                <option value="OVERDUE">Overdue (Past Deadline)</option>
                <option value="PENDING">Pending (Not Started)</option>
                <option value="IN_PROGRESS">In Progress</option>
                <option value="SUBMITTED">Submitted for Review</option>
                <option value="COMPLETED">Completed</option>
                <option value="REOPENED">Reopened</option>
                <option value="CANCELLED">Cancelled</option>
              </select>

              <select
                aria-label="Task priority"
                value={priorityFilter}
                onChange={event => setPriorityFilter(event.target.value)}
                className={UFB_SELECT_CLASS}
              >
                <option value="ALL">All Priorities</option>
                {DELEGATION_PRIORITY_ORDER.map(key => (
                  <option key={key} value={key}>{DELEGATION_PRIORITY_CONFIG[key].label}</option>
                ))}
              </select>

              <DateRangePicker
                preset={taskDateRange}
                startDate={taskCustomStartDate}
                endDate={taskCustomEndDate}
                allowAllTime={true}
                presetOptions={delegationDatePresetOptions}
                rangeResolver={resolveDelegationDateRange}
                title="Filter Tasks Date Range"
                style={{ height: '36px', padding: '0 0.7rem', borderRadius: '8px', fontSize: '0.8125rem' }}
                onChange={({ preset, startDate, endDate }) => {
                  setTaskDateRange(preset);
                  setTaskCustomStartDate(startDate || '');
                  setTaskCustomEndDate(endDate === 'Onwards' ? '' : (endDate || ''));
                }}
              />
            </>
          }
          viewToggle={<TableViewToggle view={viewMode} onChange={setViewMode} />}
        />
      )}

      {/* Loading state */}
      {activeTab !== 'dashboard' && loading && (
        <div className="crm-saas-card text-center py-12 px-4 text-muted">
          <RefreshCw className="animate-spin mx-auto mb-3 text-accent" size={28} />
          <p className="m-0 text-xs font-medium">Loading delegation tasks...</p>
        </div>
      )}

      {/* Empty state */}
      {activeTab !== 'dashboard' && !loading && filteredTasks.length === 0 && (
        <div className="bg-surface border-2 border-dashed border-line rounded-2xl py-14 px-6 text-center text-muted flex flex-col items-center gap-2">
          <span className="text-4xl block mb-1">🤝</span>
          <h3 className="m-0 text-base font-bold text-ink">No Tasks Found</h3>
          <p className="m-0 text-xs max-w-md leading-relaxed">
            {activeTab === 'to_me'
              ? 'You have no tasks assigned to you matching this filter.'
              : activeTab === 'by_me'
              ? 'You have not delegated any tasks matching this filter.'
              : 'No team or company tasks match the current board filters.'}
          </p>
          <button
            type="button"
            onClick={handleOpenCreateModal}
            className="crm-saas-btn-primary mt-3 px-4 py-2 text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
          >
            <Plus size={14} /> Assign New Task to Colleague
          </button>
        </div>
      )}

      {/* ==================================================== */}
      {/* 🗂️ TILES / CARDS VIEW                               */}
      {/* ==================================================== */}
      {activeTab !== 'dashboard' && !loading && filteredTasks.length > 0 && viewMode === 'tiles' && (
        <div className={`${tileStyles.customGrid} grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4`}>
          {filteredTasks.map(task => {
            const prio = getDelegationPriorityMeta(task.priority);
            const catMeta = getDelegationCategoryMeta(task.category, customCategories);
            const deadlineBadge = formatDeadlineBadge(task.deadline, task.status);
            const isAssignedToMe = (task.assigned_to_email || '').toLowerCase() === (userEmail || '').toLowerCase();
            const isDelegatedByMe = (task.delegated_by_email || '').toLowerCase() === (userEmail || '').toLowerCase();

            return (
              <div
                key={task.id}
                className={`${tileStyles.customCard} crm-saas-card crm-saas-card-interactive p-5 flex flex-col gap-3.5 relative ${
                  deadlineBadge.isLate ? 'border-red-500/45' : ''
                }`}
              >
                {/* Header: Priority & Category & Code */}
                <div className={`${tileStyles.customWrap} flex justify-between items-center gap-2`}>
                  <div className="flex gap-1.5 items-center flex-wrap min-w-0">
                    <span
                      className="px-2 py-0.5 rounded-md text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap"
                      style={{ backgroundColor: prio.bg, color: prio.color }}
                    >
                      {prio.icon} {prio.label}
                    </span>
                    <span className="text-[11px] bg-raised border border-solid border-line px-2 py-0.5 rounded-md text-muted font-semibold" title={catMeta.domain}>
                      {catMeta.icon} {formatDelegationCategoryLabel(task.category)}
                    </span>
                  </div>

                  <span className="text-[11px] text-muted font-mono font-semibold whitespace-nowrap">
                    {task.task_code || 'PENDING-SYNC'}
                  </span>
                </div>

                {/* Title & Description */}
                <div>
                  <h3 className="m-0 mb-1 text-[15px] font-bold text-ink tracking-tight leading-snug">
                    {task.title}
                  </h3>
                  {task.description && (
                    <p className="m-0 text-xs text-muted line-clamp-2 leading-relaxed">
                      {task.description}
                    </p>
                  )}
                </div>

                {/* Subtasks summary (if any) */}
                {task.subtasks && task.subtasks.length > 0 && (
                  <div className="bg-raised border border-solid border-line px-3 py-2.5 rounded-xl flex flex-col gap-1.5">
                    <div className="text-[11px] font-bold text-muted tabular-nums">
                      Checkpoints ({task.subtasks.filter(s => s.completed).length}/{task.subtasks.length}):
                    </div>
                    {task.subtasks.slice(0, 3).map((st) => (
                      <label
                        key={st.id}
                        className={`flex items-center gap-2 text-xs ${isAssignedToMe ? 'cursor-pointer' : 'cursor-default'}`}
                      >
                        <input
                          type="checkbox"
                          checked={st.completed}
                          disabled={!isAssignedToMe || task.status === 'COMPLETED'}
                          onChange={() => isAssignedToMe && handleToggleSubtaskInList(task, st.id)}
                          className="w-3.5 h-3.5 accent-indigo-600"
                        />
                        <span className={st.completed ? 'line-through text-muted' : 'text-ink'}>
                          {st.title}
                        </span>
                      </label>
                    ))}
                    {task.subtasks.length > 3 && (
                      <span className="text-[11px] text-accent font-semibold cursor-pointer hover:underline" onClick={() => handleOpenDrawer(task)}>
                        +{task.subtasks.length - 3} more checkpoints...
                      </span>
                    )}
                  </div>
                )}

                {/* People involved */}
                <div className={`${tileStyles.customWrap} flex justify-between text-xs text-muted border-0 border-t border-solid border-line pt-2.5`}>
                  <div>
                    <span className="opacity-75 text-[10px] uppercase tracking-wider font-semibold block">Delegated By</span>
                    <span className="font-semibold text-ink">{task.delegated_by_name}</span>
                  </div>
                  <div className="text-right">
                    <span className="opacity-75 text-[10px] uppercase tracking-wider font-semibold block">Assigned To</span>
                    <span className="font-semibold text-ink">{task.assigned_to_name}</span>
                  </div>
                </div>

                {/* Deadline & Status Badge */}
                <div
                  className={`${tileStyles.customWrap} flex justify-between items-center gap-2 px-3 py-2 rounded-xl`}
                  style={{ backgroundColor: deadlineBadge.bg }}
                >
                  <span className="text-xs font-bold" style={{ color: deadlineBadge.color }}>
                    {deadlineBadge.text}
                  </span>
                  <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full text-white whitespace-nowrap ${
                    task.status === 'COMPLETED'
                      ? 'bg-emerald-600'
                      : task.status === 'SUBMITTED'
                        ? 'bg-amber-500'
                        : task.status === 'IN_PROGRESS'
                          ? 'bg-blue-600'
                          : task.status === 'REOPENED'
                            ? 'bg-red-600'
                            : 'bg-slate-500'
                  }`}>
                    {task.status.replace('_', ' ')}
                  </span>
                </div>

                {/* Rating badge if completed */}
                {task.status === 'COMPLETED' && task.rating && (
                  <div className="flex items-center gap-1.5 text-amber-500 text-xs font-semibold">
                    <span>Rating:</span>
                    {'⭐'.repeat(task.rating)}
                    {task.feedback_remarks && <span className="text-muted text-[11px] ml-1">({task.feedback_remarks})</span>}
                  </div>
                )}

                {/* Action Buttons */}
                <div className={`${tileStyles.customActions} flex gap-2 mt-auto pt-2.5 border-0 border-t border-solid border-line`}>
                  {/* Assignee Actions */}
                  {isAssignedToMe && task.status === 'PENDING' && (
                    <button
                      type="button"
                      onClick={() => handleStartTask(task)}
                      className="flex-1 bg-blue-600 hover:bg-blue-700 text-white border-0 py-2 px-3 rounded-xl cursor-pointer font-semibold text-xs transition-colors"
                    >
                      ▶ Start Working
                    </button>
                  )}

                  {isAssignedToMe && (task.status === 'IN_PROGRESS' || task.status === 'REOPENED') && (
                    <button
                      type="button"
                      onClick={() => handleOpenSubmitModal(task)}
                      className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white border-0 py-2 px-3 rounded-xl cursor-pointer font-semibold text-xs inline-flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Check size={14} /> Submit for Review
                    </button>
                  )}

                  {/* Delegator / Admin Actions */}
                  {(isDelegatedByMe || isAdmin) && task.status === 'SUBMITTED' && (
                    <button
                      type="button"
                      onClick={() => handleOpenVerifyModal(task)}
                      className="flex-1 bg-amber-500 hover:bg-amber-600 text-white border-0 py-2 px-3 rounded-xl cursor-pointer font-semibold text-xs inline-flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Star size={14} /> Review &amp; Approve
                    </button>
                  )}

                  {(isDelegatedByMe || isAdmin) && activeTab !== 'to_me' && !['COMPLETED', 'CANCELLED'].includes(task.status) && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleSendReminder(task)}
                        disabled={remindingTaskId === String(task.id)}
                        title="Send Nudge / Reminder to Assignee"
                        className={`bg-blue-500/10 hover:bg-blue-500/18 border border-solid border-blue-500/30 text-blue-600 dark:text-blue-400 px-2.5 py-2 rounded-xl flex items-center transition-colors ${
                          remindingTaskId === String(task.id) ? 'cursor-wait opacity-60' : 'cursor-pointer'
                        }`}
                      >
                        <Bell size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenEditModal(task)}
                        title="Edit / Reassign / Extend Deadline"
                        className="crm-saas-btn-secondary px-2.5 py-2 cursor-pointer flex items-center"
                      >
                        <Edit3 size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenCancelModal(task)}
                        title="Cancel Task"
                        className="bg-red-500/10 hover:bg-red-500/18 border border-solid border-red-500/30 text-red-600 dark:text-red-400 px-2.5 py-2 rounded-xl cursor-pointer flex items-center transition-colors"
                      >
                        <Ban size={14} />
                      </button>
                    </>
                  )}

                  {/* Timeline / Activity button */}
                  <button
                    type="button"
                    onClick={() => handleOpenDrawer(task)}
                    className="crm-saas-btn-secondary px-3 py-2 cursor-pointer text-xs flex items-center gap-1.5"
                    title="Discussion & History"
                  >
                    <MessageSquare size={14} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ==================================================== */}
      {/* 📊 TABLE VIEW                                       */}
      {/* ==================================================== */}
      {showTaskTable && (
        <div className="crm-saas-card min-w-0 shrink-0 overflow-hidden">
          <div
            ref={setTaskTableViewport}
            data-delegation-task-table
            role="region"
            aria-label="Scrollable delegation tasks"
            tabIndex={0}
            className="w-full min-w-0 max-h-[clamp(240px,calc(100dvh-310px),560px)] overflow-auto"
          >
            <MobileTableView id="Delegation/DelegationTaskModule-2" hideToggle view={viewMode}><table
              className="w-full table-fixed border-collapse text-left text-xs sm:text-[13px]"
              style={{ minWidth: getTaskTotalWidth() }}
            >
              <thead className="sticky top-0 z-10 bg-raised">
                <tr className="border-0 border-b border-solid border-line text-muted text-[11px] uppercase tracking-wider">
                  {DELEGATION_TASK_COLUMNS.map(({ key, label, align }) => (
                    <th
                      key={key}
                      scope="col"
                      className={`px-2.5 py-3 sticky top-0 z-10 bg-raised font-bold border-0 border-b border-solid border-line box-border align-middle ${
                        key === 'actions' ? 'overflow-clip' : ''
                      }`}
                      style={{ width: taskColWidths[key], textAlign: align }}
                    >
                      <span className="block pr-1.5 whitespace-normal leading-tight">{label}</span>
                      <ColumnResizer colKey={key} isResizing={taskResizingCol === key} onResizeStart={handleTaskResizeStart} onReset={resetTaskColWidth} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {tablePageTasks.map(task => {
                  const prio = getDelegationPriorityMeta(task.priority);
                  const catMeta = getDelegationCategoryMeta(task.category, customCategories);
                  const deadlineBadge = formatDeadlineBadge(task.deadline, task.status);
                  const isAssignedToMe = (task.assigned_to_email || '').toLowerCase() === (userEmail || '').toLowerCase();
                  const isDelegatedByMe = (task.delegated_by_email || '').toLowerCase() === (userEmail || '').toLowerCase();
                  const completedSubtasks = (task.subtasks || []).filter(s => s.completed).length;
                  const totalSubtasks = (task.subtasks || []).length;
                  const subtaskPct = totalSubtasks > 0 ? Math.round((completedSubtasks / totalSubtasks) * 100) : 0;

                  return (
                    <tr
                      key={task.id}
                      className={`border-0 border-b border-solid border-line last:border-b-0 transition-colors ${
                        deadlineBadge.isLate && task.status !== 'COMPLETED'
                          ? 'bg-red-500/5 hover:bg-red-500/10'
                          : 'hover:bg-raised/60'
                      }`}
                    >
                      {/* Delegation ID, Priority & Category */}
                      <td
                        onClick={() => handleOpenDrawer(task)}
                        className="px-2.5 py-3 box-border align-top cursor-pointer"
                        style={{ width: `${taskColWidths.delegation_id}px` }}
                        title="Click to open task details & activity"
                      >
                        <div className="flex flex-col gap-1 items-start">
                          <span className="text-xs text-ink font-mono font-bold whitespace-nowrap">
                            {task.task_code || 'PENDING-SYNC'}
                          </span>
                          <span
                            className="px-1.5 py-0.5 rounded text-[10px] font-bold whitespace-nowrap"
                            style={{ backgroundColor: prio.bg, color: prio.color }}
                          >
                            {prio.icon} {prio.label}
                          </span>
                          <span className="bg-raised border border-solid border-line px-1.5 py-0.5 rounded text-muted text-[10px] font-semibold inline-block break-words leading-snug" title={catMeta.domain}>
                            {catMeta.icon} {formatDelegationCategoryLabel(task.category)}
                          </span>
                        </div>
                      </td>

                      {/* Task Name & Details */}
                      <td className="px-2.5 py-3 box-border align-top" style={{ width: `${taskColWidths.task_details}px` }}>
                        <div
                          onClick={() => handleOpenDrawer(task)}
                          className="font-semibold text-ink cursor-pointer text-[13px] break-words whitespace-normal leading-snug hover:text-accent transition-colors"
                          title={task.title}
                        >
                          {task.title}
                        </div>
                        {task.description ? (
                          <div className="text-[11px] text-muted whitespace-normal break-words leading-snug mt-0.5" title={task.description}>
                            {task.description}
                          </div>
                        ) : (
                          <div className="text-[11px] text-muted/70 mt-0.5">
                            No description
                          </div>
                        )}
                      </td>

                      {/* Delegated By */}
                      <td className="px-3.5 py-3 whitespace-normal break-words box-border align-top" style={{ width: `${taskColWidths.delegated_by}px` }} title={`${task.delegated_by_name} (${task.delegated_by_email})`}>
                        <div className="font-semibold text-ink leading-snug">{task.delegated_by_name}</div>
                        <div className="text-[11px] text-muted truncate leading-snug">{task.delegated_by_email}</div>
                      </td>

                      {/* Assigned To */}
                      <td className="px-3.5 py-3 whitespace-normal break-words box-border align-top" style={{ width: `${taskColWidths.assigned_to}px` }} title={`${task.assigned_to_name} (${task.assigned_to_email})`}>
                        <div className="font-semibold text-ink leading-snug">{task.assigned_to_name}</div>
                        <div className="text-[11px] text-muted truncate leading-snug">{task.assigned_to_email}</div>
                      </td>

                      {/* Checkpoints */}
                      <td className="px-3 py-3 text-center box-border align-top" style={{ width: `${taskColWidths.checkpoints}px` }}>
                        {totalSubtasks > 0 ? (
                          <div className="flex flex-col gap-1 items-center">
                            <span className="text-xs font-semibold text-ink tabular-nums">
                              {completedSubtasks}/{totalSubtasks} ({subtaskPct}%)
                            </span>
                            <div className="w-20 h-1.5 bg-line rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${subtaskPct === 100 ? 'bg-emerald-500' : 'bg-blue-500'}`}
                                style={{ width: `${subtaskPct}%` }}
                              />
                            </div>
                          </div>
                        ) : (
                          <span className="text-muted text-xs">-</span>
                        )}
                      </td>

                      {/* Due Deadline */}
                      <td className="px-2.5 py-3 whitespace-normal box-border align-top" style={{ width: `${taskColWidths.deadline}px` }}>
                        <div className="flex flex-col gap-1">
                          <span
                            className="text-[11px] px-1.5 py-0.5 rounded font-bold inline-block w-fit"
                            style={{ backgroundColor: deadlineBadge.bg, color: deadlineBadge.color }}
                          >
                            {deadlineBadge.text}
                          </span>
                          <span className="text-[11px] text-muted break-words tabular-nums">
                            {formatISTDateTime(task.deadline)}
                          </span>
                        </div>
                      </td>

                      {/* Status & Rating */}
                      <td className="px-2 py-3 text-center whitespace-normal box-border align-top" style={{ width: `${taskColWidths.status_rating}px` }}>
                        <div className="flex flex-col items-center gap-1">
                          <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full inline-block border border-solid whitespace-nowrap ${
                            task.status === 'COMPLETED'
                              ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/25'
                              : task.status === 'SUBMITTED'
                                ? 'bg-amber-500/12 text-amber-700 dark:text-amber-400 border-amber-500/25'
                                : task.status === 'IN_PROGRESS'
                                  ? 'bg-blue-500/12 text-blue-700 dark:text-blue-400 border-blue-500/25'
                                  : task.status === 'REOPENED'
                                    ? 'bg-red-500/12 text-red-700 dark:text-red-400 border-red-500/25'
                                    : 'bg-raised text-muted border-line'
                          }`}>
                            {task.status.replace('_', ' ')}
                          </span>
                          {task.status === 'COMPLETED' && task.rating > 0 && (
                            <span className="text-amber-500 font-bold text-xs whitespace-nowrap" title={`Rated ${task.rating}/5`}>
                              {'⭐'.repeat(task.rating)}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Actions */}
                      <td className="px-2 py-3 text-right box-border align-top" style={{ width: `${taskColWidths.actions}px` }}>
                        <div className="flex flex-wrap gap-1 justify-end items-center">
                          {/* Assignee Actions */}
                          {isAssignedToMe && task.status === 'PENDING' && (
                            <button
                              type="button"
                              onClick={() => handleStartTask(task)}
                              className="bg-blue-600 hover:bg-blue-700 text-white border-0 px-2.5 py-1 rounded-lg cursor-pointer font-semibold text-xs transition-colors"
                            >
                              ▶ Start
                            </button>
                          )}

                          {isAssignedToMe && (task.status === 'IN_PROGRESS' || task.status === 'REOPENED') && (
                            <button
                              type="button"
                              onClick={() => handleOpenSubmitModal(task)}
                              className="bg-emerald-600 hover:bg-emerald-700 text-white border-0 px-2.5 py-1 rounded-lg cursor-pointer font-semibold text-xs inline-flex items-center gap-1 transition-colors"
                            >
                              <Check size={13} /> Submit
                            </button>
                          )}

                          {/* Delegator / Admin Actions */}
                          {(isDelegatedByMe || isAdmin) && task.status === 'SUBMITTED' && (
                            <button
                              type="button"
                              onClick={() => handleOpenVerifyModal(task)}
                              className="bg-amber-500 hover:bg-amber-600 text-white border-0 px-2.5 py-1 rounded-lg cursor-pointer font-semibold text-xs inline-flex items-center gap-1 transition-colors"
                            >
                              <Star size={13} /> Review
                            </button>
                          )}

                          {(isDelegatedByMe || isAdmin) && activeTab !== 'to_me' && !['COMPLETED', 'CANCELLED'].includes(task.status) && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleSendReminder(task)}
                                disabled={remindingTaskId === String(task.id)}
                                title="Send Nudge / Reminder"
                                className={`bg-blue-500/10 hover:bg-blue-500/18 border border-solid border-blue-500/30 text-blue-600 dark:text-blue-400 p-1.5 rounded-lg flex items-center transition-colors ${
                                  remindingTaskId === String(task.id) ? 'cursor-wait opacity-60' : 'cursor-pointer'
                                }`}
                              >
                                <Bell size={13} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenEditModal(task)}
                                title="Edit / Reassign / Extend Deadline"
                                className="crm-saas-btn-secondary p-1.5 cursor-pointer flex items-center"
                              >
                                <Edit3 size={13} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenCancelModal(task)}
                                title="Cancel Task"
                                className="bg-red-500/10 hover:bg-red-500/18 border border-solid border-red-500/30 text-red-600 dark:text-red-400 p-1.5 rounded-lg cursor-pointer flex items-center transition-colors"
                              >
                                <Ban size={13} />
                              </button>
                            </>
                          )}

                          {/* Details / Chat Drawer button */}
                          <button
                            type="button"
                            onClick={() => handleOpenDrawer(task)}
                            className="crm-saas-btn-secondary p-1.5 cursor-pointer flex items-center"
                            title="Discussion & Activity"
                          >
                            <MessageSquare size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table></MobileTableView>
          </div>
          <StandardTablePagination
            currentPage={currentTaskPage}
            totalRecords={filteredTasks.length}
            pageSize={taskPageSize}
            onPageChange={setTaskPage}
            onPageSizeChange={setTaskPageSize}
          />
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 1: ASSIGN NEW TASK                                                  */}
      {/* ========================================================================= */}
      {createModalOpen && (
        <div className="crm-saas-modal-backdrop fixed inset-0 z-[9999] flex justify-center items-center p-4">
          <div role="dialog" aria-modal="true" aria-label={editingTask ? `Edit or reassign task ${editingTask.task_code || ''}`.trim() : 'Assign New Delegation Task'} className="crm-saas-modal w-full max-w-[650px] max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 bg-surface border-0 border-b border-solid border-line flex justify-between items-center gap-3">
              <h3 className="m-0 text-base sm:text-lg font-bold text-ink tracking-tight">
                {editingTask ? `Edit / Reassign Task (${editingTask.task_code || 'Task'})` : 'Assign New Delegation Task'}
              </h3>
              <button
                type="button"
                onClick={() => { setCreateModalOpen(false); setEditingTask(null); }}
                className="w-8 h-8 rounded-lg border border-solid border-line bg-raised text-muted hover:text-ink cursor-pointer flex items-center justify-center transition-colors"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 overflow-y-auto flex flex-col gap-4">
              {/* Assignee selection */}
              <div>
                <label className="font-semibold text-xs text-ink block mb-1.5">
                  Assign To Employee *
                </label>
                <SearchableEmployeeSelect
                  employees={employeesList}
                  selectedEmail={createForm.assigned_to_email}
                  placeholder="Type colleague name, email, department..."
                  onSelect={(emp) => {
                    if (!emp) {
                      setCreateForm(prev => ({
                        ...prev,
                        assigned_to_email: '',
                        assigned_to_name: '',
                        assigned_to_department: 'General'
                      }));
                    } else {
                      setCreateForm(prev => ({
                        ...prev,
                        assigned_to_email: emp.email,
                        assigned_to_name: emp.name || emp.emp_name,
                        assigned_to_department: emp.department || 'General'
                      }));
                    }
                  }}
                />
              </div>

              {/* Title */}
              <div>
                <label className="font-semibold text-xs text-ink block mb-1.5">
                  Task Title *
                </label>
                <input
                  type="text"
                  placeholder="e.g. Prepare Q3 GST Reconciliations & Filing"
                  value={createForm.title}
                  onChange={(e) => setCreateForm(prev => ({ ...prev, title: e.target.value }))}
                  className="crm-saas-input px-3 py-2 w-full text-xs sm:text-sm"
                />
              </div>

              {/* Description / SOP */}
              <div>
                <label className="font-semibold text-xs text-ink block mb-1.5">
                  Instructions &amp; Details
                </label>
                <textarea
                  placeholder="Provide step-by-step instructions, expectations, and deliverables..."
                  rows={3}
                  value={createForm.description}
                  onChange={(e) => setCreateForm(prev => ({ ...prev, description: e.target.value }))}
                  className="crm-saas-input px-3 py-2 w-full text-xs sm:text-sm resize-y"
                />
              </div>

              {/* Priority, Category, Strict Deadline */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="font-semibold text-xs text-ink block mb-1.5">
                    Priority Level *
                  </label>
                  <select
                    value={createForm.priority}
                    onChange={(e) => setCreateForm(prev => ({ ...prev, priority: e.target.value }))}
                    className="crm-saas-input px-3 py-2 w-full text-xs sm:text-sm cursor-pointer"
                  >
                    {DELEGATION_PRIORITY_ORDER.map(key => {
                      const cfg = DELEGATION_PRIORITY_CONFIG[key];
                      return (
                        <option key={key} value={key}>{cfg.icon} {cfg.label}</option>
                      );
                    })}
                  </select>
                </div>

                <div>
                  <label className="font-semibold text-xs text-ink block mb-1.5">
                    Category
                  </label>
                  <SearchableDelegationCategorySelect
                    value={createForm.category}
                    customCategories={customCategories}
                    onAddCustomCategory={handleAddCustomCategory}
                    onChange={(cat) => setCreateForm(prev => ({ ...prev, category: cat }))}
                  />
                </div>
              </div>

              {/* Deadline Date & Time */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="font-semibold text-xs text-ink block mb-1.5">
                    Due Deadline Date *
                  </label>
                  <input
                    type="date"
                    value={createForm.deadlineDate}
                    onChange={(e) => setCreateForm(prev => ({ ...prev, deadlineDate: e.target.value }))}
                    className="crm-saas-input px-3 py-2 w-full text-xs sm:text-sm tabular-nums"
                  />
                </div>

                <div>
                  <label className="font-semibold text-xs text-ink block mb-1.5">
                    Due Time (Cutoff)
                  </label>
                  <input
                    type="time"
                    value={createForm.deadlineTime}
                    onChange={(e) => setCreateForm(prev => ({ ...prev, deadlineTime: e.target.value }))}
                    className="crm-saas-input px-3 py-2 w-full text-xs sm:text-sm tabular-nums"
                  />
                </div>
              </div>

              {/* Subtasks Builder */}
              <div>
                <div className="flex justify-between items-center mb-2">
                  <label className="font-semibold text-xs text-ink">
                    Milestones / Checkpoints ({createForm.subtasks.length})
                  </label>
                  <button
                    type="button"
                    onClick={handleAddSubtaskInput}
                    className="crm-saas-btn-secondary px-2.5 py-1 text-xs font-semibold cursor-pointer"
                  >
                    + Add Step
                  </button>
                </div>
                <div className="flex flex-col gap-2">
                  {createForm.subtasks.map((st, idx) => (
                    <div key={st.id || idx} className="flex gap-2 items-center">
                      <input
                        type="text"
                        placeholder={`Milestone #${idx + 1}...`}
                        value={st.title}
                        onChange={(e) => handleSubtaskChange(idx, e.target.value)}
                        className="crm-saas-input px-3 py-2 flex-1 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => handleRemoveSubtask(idx)}
                        className="bg-transparent hover:bg-red-500/10 border-0 rounded-lg text-red-500 p-1.5 cursor-pointer flex items-center"
                      >
                        <X size={15} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Reference Attachments */}
              <div>
                <div className="flex justify-between items-center mb-2">
                  <label className="font-semibold text-xs text-ink">
                    Reference Files / Documents ({(createForm.attachments || []).length})
                  </label>
                  <label
                    className={`px-3 py-1.5 rounded-lg border border-solid text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                      uploadingAttachment
                        ? 'bg-raised border-line text-muted cursor-wait'
                        : 'bg-blue-500/10 hover:bg-blue-500/18 border-blue-500/30 text-blue-700 dark:text-blue-400 cursor-pointer'
                    }`}
                  >
                    <Upload size={13} /> {uploadingAttachment ? 'Uploading…' : 'Attach File (Max 8 MB)'}
                    <input
                      type="file"
                      accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt"
                      onChange={handleUploadCreateAttachment}
                      disabled={uploadingAttachment}
                      className="hidden"
                    />
                  </label>
                </div>
                {(createForm.attachments || []).length > 0 && (
                  <div className="flex flex-col gap-1.5">
                    {(createForm.attachments || []).map((att, idx) => {
                      const safeAttUrl = normalizeSafeHttpUrl(att.url);
                      return (
                        <div key={`${att.url || att.name}_${idx}`} className="flex justify-between items-center gap-2 px-3 py-2 rounded-xl bg-raised border border-solid border-line text-xs">
                          {safeAttUrl ? (
                            <a href={safeAttUrl} target="_blank" rel="noreferrer" className="text-accent no-underline hover:underline flex items-center gap-1.5 truncate">
                              <Paperclip size={13} className="shrink-0" /> {att.name || 'Attachment'}
                            </a>
                          ) : (
                            <span className="flex items-center gap-1.5 text-ink">
                              <Paperclip size={13} className="shrink-0" /> {att.name || 'Attachment'}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRemoveCreateAttachment(idx)}
                            className="bg-transparent border-0 text-red-500 cursor-pointer shrink-0 p-0.5 flex items-center"
                            title="Remove attachment"
                          >
                            <X size={14} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <div className="px-5 py-3.5 bg-raised border-0 border-t border-solid border-line flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => { setCreateModalOpen(false); setEditingTask(null); }}
                disabled={savingTask}
                className="crm-saas-btn-secondary px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveNewTask}
                disabled={savingTask || uploadingAttachment}
                className="crm-saas-btn-primary px-5 py-2 text-xs font-semibold cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {savingTask ? 'Saving…' : (editingTask ? 'Save Changes' : 'Assign Task')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 2: SUBMIT TASK PROOF FOR REVIEW (ASSIGNEE)                          */}
      {/* ========================================================================= */}
      {submitModalOpen && submittingTask && (
        <div className="crm-saas-modal-backdrop fixed inset-0 z-[9999] flex justify-center items-center p-4">
          <div role="dialog" aria-modal="true" aria-label="Submit Completed Task" className="crm-saas-modal w-full max-w-[550px] max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 bg-emerald-600 text-white flex justify-between items-center gap-3">
              <h3 className="m-0 text-base sm:text-lg font-bold tracking-tight">Submit Completed Task</h3>
              <button
                type="button"
                onClick={() => setSubmitModalOpen(false)}
                className="w-8 h-8 rounded-lg border border-solid border-white/25 bg-white/10 hover:bg-white/20 text-white cursor-pointer flex items-center justify-center transition-colors"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 overflow-y-auto flex flex-col gap-4">
              <div className="bg-raised border border-solid border-line rounded-xl px-3.5 py-2.5">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted block">Task Title</span>
                <div className="font-bold text-sm text-ink mt-0.5">{submittingTask.title}</div>
              </div>

              <div>
                <div className="flex justify-between items-center gap-2 mb-1.5 flex-wrap">
                  <label className="font-semibold text-xs text-ink">
                    Completion Proof / Deliverable Link or File:
                  </label>
                  <label
                    className={`px-2.5 py-1 rounded-lg border border-solid text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                      uploadingProof
                        ? 'bg-raised border-line text-muted cursor-wait'
                        : 'bg-emerald-500/10 hover:bg-emerald-500/18 border-emerald-500/30 text-emerald-700 dark:text-emerald-400 cursor-pointer'
                    }`}
                  >
                    <Upload size={13} /> {uploadingProof ? 'Uploading Proof…' : 'Upload File (Max 8 MB)'}
                    <input
                      type="file"
                      accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt"
                      onChange={handleUploadProofFile}
                      disabled={uploadingProof}
                      className="hidden"
                    />
                  </label>
                </div>
                <input
                  type="text"
                  placeholder="Paste Drive / Sheet URL or upload proof file above..."
                  value={submissionProof}
                  onChange={(e) => setSubmissionProof(e.target.value)}
                  className="crm-saas-input px-3 py-2 w-full text-xs sm:text-sm"
                />
              </div>

              <div>
                <label className="font-semibold text-xs text-ink block mb-1.5">
                  Completion Summary &amp; Notes:
                </label>
                <textarea
                  placeholder="Briefly explain work done, files prepared, or comments..."
                  rows={3}
                  value={submissionNotes}
                  onChange={(e) => setSubmissionNotes(e.target.value)}
                  className="crm-saas-input px-3 py-2 w-full text-xs sm:text-sm resize-y"
                />
              </div>
            </div>

            <div className="px-5 py-3.5 bg-raised border-0 border-t border-solid border-line flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setSubmitModalOpen(false)}
                disabled={submittingReview}
                className="crm-saas-btn-secondary px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSubmitTaskForReview}
                disabled={submittingReview || uploadingProof}
                className="border-0 bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-2 rounded-xl cursor-pointer text-xs font-semibold shadow-xs transition-all disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {submittingReview ? 'Submitting…' : 'Submit for Delegator Approval'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 3: DELEGATOR VERIFY / APPROVE / REOPEN                              */}
      {/* ========================================================================= */}
      {verifyModalOpen && verifyingTask && (
        <div className="crm-saas-modal-backdrop fixed inset-0 z-[9999] flex justify-center items-center p-4">
          <div role="dialog" aria-modal="true" aria-label="Review and Approve Task" className="crm-saas-modal w-full max-w-[600px] max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 bg-surface border-0 border-b border-solid border-line flex justify-between items-center gap-3">
              <div>
                <div className="text-[11px] text-muted font-mono font-semibold">
                  {verifyingTask.task_code || 'TASK REVIEW'}
                </div>
                <h3 className="m-0 text-base sm:text-lg font-bold text-ink tracking-tight">Review &amp; Approve Task</h3>
              </div>
              <button
                type="button"
                onClick={() => setVerifyModalOpen(false)}
                disabled={reviewActionBusy}
                className="w-8 h-8 rounded-lg border border-solid border-line bg-raised text-muted hover:text-ink cursor-pointer flex items-center justify-center transition-colors"
              >
                <X size={16} />
              </button>
            </div>

            {(() => {
              const prio = getDelegationPriorityMeta(verifyingTask.priority);
              const catMeta = getDelegationCategoryMeta(verifyingTask.category, customCategories);
              const safeProofUrl = normalizeSafeHttpUrl(verifyingTask.completion_proof);
              const subtasksList = Array.isArray(verifyingTask.subtasks) ? verifyingTask.subtasks : [];
              const doneCheckpoints = subtasksList.filter(s => s.completed).length;
              const submittedMs = verifyingTask.completed_at ? new Date(verifyingTask.completed_at).getTime() : NaN;
              const deadlineMs = verifyingTask.deadline ? new Date(verifyingTask.deadline).getTime() : NaN;
              const hasTiming = !isNaN(submittedMs) && !isNaN(deadlineMs);
              const onTimeSubmission = hasTiming ? submittedMs <= deadlineMs : null;
              const refAttachments = Array.isArray(verifyingTask.attachments) ? verifyingTask.attachments : [];

              return (
                <div className="p-5 overflow-y-auto flex flex-col gap-3.5">
                  {/* Full Task Context Summary */}
                  <div className="bg-raised border border-solid border-line rounded-xl p-3.5 flex flex-col gap-2">
                    <div className="flex flex-wrap gap-1.5 items-center">
                      <span
                        className="px-2 py-0.5 rounded-md text-[11px] font-bold"
                        style={{ backgroundColor: prio.bg, color: prio.color }}
                      >
                        {prio.icon} {prio.label}
                      </span>
                      <span className="bg-surface border border-solid border-line text-muted px-2 py-0.5 rounded-md text-[11px] font-semibold">
                        {catMeta.icon} {formatDelegationCategoryLabel(verifyingTask.category)}
                      </span>
                      {onTimeSubmission !== null && (
                        <span className={`px-2 py-0.5 rounded-md text-[11px] font-bold border border-solid ${
                          onTimeSubmission
                            ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/25'
                            : 'bg-red-500/12 text-red-700 dark:text-red-400 border-red-500/25'
                        }`}>
                          {onTimeSubmission ? '✓ Submitted On Time' : '⚠ Submitted Late'}
                        </span>
                      )}
                    </div>
                    <div className="font-bold text-sm sm:text-base text-ink">{verifyingTask.title}</div>
                    <div className="text-xs text-muted flex flex-wrap gap-3 tabular-nums">
                      <span><strong className="text-ink">Assigned To:</strong> {verifyingTask.assigned_to_name}</span>
                      <span><strong className="text-ink">Deadline:</strong> {formatISTDateTime(verifyingTask.deadline)}</span>
                      {verifyingTask.completed_at && (
                        <span><strong className="text-ink">Submitted:</strong> {formatISTDateTime(verifyingTask.completed_at)}</span>
                      )}
                    </div>
                    {verifyingTask.description && (
                      <div className="text-xs text-muted border-0 border-t border-solid border-line pt-2 whitespace-pre-wrap">
                        {verifyingTask.description}
                      </div>
                    )}
                    {subtasksList.length > 0 && (
                      <div className="text-xs text-muted border-0 border-t border-solid border-line pt-2 tabular-nums">
                        <strong className="text-ink">Checkpoints:</strong> {doneCheckpoints}/{subtasksList.length} completed
                      </div>
                    )}
                    {refAttachments.length > 0 && (
                      <div className="text-xs text-muted flex flex-wrap gap-1.5 items-center pt-1">
                        <strong className="text-ink">Reference Files:</strong>
                        {refAttachments.map((att, idx) => {
                          const url = normalizeSafeHttpUrl(att.url);
                          return url ? (
                            <a key={`${url}_${idx}`} href={url} target="_blank" rel="noreferrer" className="text-accent underline">
                              {att.name || `File #${idx + 1}`}
                            </a>
                          ) : null;
                        })}
                      </div>
                    )}
                  </div>

                  <div>
                    <span className="text-xs font-semibold text-muted block mb-1">Submitted Deliverable Proof:</span>
                    <div className={`bg-raised border border-solid border-line px-3 py-2 rounded-xl text-xs break-all ${verifyingTask.completion_proof ? 'text-ink' : 'text-muted'}`}>
                      {verifyingTask.completion_proof ? (
                        safeProofUrl ? (
                          <a href={safeProofUrl} target="_blank" rel="noreferrer" className="text-accent flex items-center gap-1.5 hover:underline">
                            <ExternalLink size={13} /> {safeProofUrl}
                          </a>
                        ) : (
                          <span>{verifyingTask.completion_proof}</span>
                        )
                      ) : (
                        <span>Not attached by assignee.</span>
                      )}
                    </div>
                  </div>

                  <div>
                    <span className="text-xs font-semibold text-muted block mb-1">Assignee Remarks:</span>
                    <div className="bg-raised border border-solid border-line px-3 py-2 rounded-xl text-xs text-ink whitespace-pre-wrap">
                      {verifyingTask.completion_notes || 'No remarks provided.'}
                    </div>
                  </div>

                  {/* Star Rating selector */}
                  <div>
                    <label className="font-semibold text-xs text-ink block mb-1.5">
                      Rating (Work Quality &amp; Speed):
                    </label>
                    <div className="flex gap-2">
                      {[1, 2, 3, 4, 5].map(star => (
                        <button
                          key={star}
                          type="button"
                          onClick={() => setRating(star)}
                          disabled={reviewActionBusy}
                          className={`rounded-xl px-3 py-1.5 cursor-pointer text-sm font-bold border border-solid transition-all ${
                            star <= rating
                              ? 'bg-amber-500/15 border-amber-500 text-amber-600 dark:text-amber-400 shadow-xs'
                              : 'bg-raised border-line text-muted hover:text-ink'
                          }`}
                        >
                          ★ {star}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="font-semibold text-xs text-ink block mb-1.5">
                      Feedback / Rework Instructions:
                    </label>
                    <textarea
                      placeholder="Excellent work / or specify why revision is needed (required for Request Revision)..."
                      rows={2}
                      value={feedbackRemarks}
                      onChange={(e) => setFeedbackRemarks(e.target.value)}
                      className="crm-saas-input px-3 py-2 w-full text-xs resize-y"
                    />
                  </div>

                  {/* Revision Deadline date & time (IST) if reopening */}
                  <div className="bg-red-500/8 p-3.5 rounded-xl border border-solid border-red-500/30">
                    <span className="text-xs font-semibold text-red-700 dark:text-red-400 block mb-2">
                      If requesting revision (Reopening), select revised deadline (IST):
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="date"
                        aria-label="Revision deadline date"
                        value={reopenDeadlineDate}
                        onChange={(e) => setReopenDeadlineDate(e.target.value)}
                        className="crm-saas-input px-2.5 py-1.5 w-full text-xs border-red-500/40 tabular-nums"
                      />
                      <input
                        type="time"
                        aria-label="Revision deadline time IST"
                        value={reopenDeadlineTime}
                        onChange={(e) => setReopenDeadlineTime(e.target.value)}
                        className="crm-saas-input px-2.5 py-1.5 w-full text-xs border-red-500/40 tabular-nums"
                      />
                    </div>
                  </div>
                </div>
              );
            })()}

            <div className="px-5 py-3.5 bg-raised border-0 border-t border-solid border-line flex justify-end gap-2.5">
              <button
                type="button"
                onClick={handleReopenTask}
                disabled={reviewActionBusy}
                className="border-0 bg-red-600 hover:bg-red-700 text-white px-4 py-2 rounded-xl cursor-pointer text-xs font-semibold inline-flex items-center gap-1.5 transition-all disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <RotateCcw size={14} /> {reviewActionBusy ? 'Processing…' : 'Request Revision'}
              </button>
              <button
                type="button"
                onClick={handleApproveTask}
                disabled={reviewActionBusy}
                className="border-0 bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-2 rounded-xl cursor-pointer text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs transition-all disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <Check size={14} /> {reviewActionBusy ? 'Processing…' : 'Approve & Close Task'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* DRAWER: TASK DETAILS, CHECKPOINTS & ACTIVITY LOG                          */}
      {/* ========================================================================= */}
      {currentDrawerTask && (
        <div role="dialog" aria-modal="true" aria-label="Task Details and Activity" className="fixed top-0 right-0 bottom-0 w-full max-w-[500px] bg-surface border-0 border-l border-solid border-line shadow-2xl z-[9999] flex flex-col overflow-hidden text-ink">
          {/* Drawer Header */}
          <div className="px-5 py-4 bg-surface border-0 border-b border-solid border-line flex justify-between items-center gap-3">
            <div>
              <span className="text-[11px] text-muted font-mono font-semibold">{currentDrawerTask.task_code || 'TASK'}</span>
              <h3 className="m-0 mt-0.5 text-base font-bold text-ink tracking-tight">Task Details &amp; Activity</h3>
            </div>
            <button
              type="button"
              onClick={() => setDrawerTask(null)}
              className="w-8 h-8 rounded-lg border border-solid border-line bg-raised text-muted hover:text-ink cursor-pointer flex items-center justify-center transition-colors"
            >
              <X size={16} />
            </button>
          </div>

          {/* Rich Task Summary & Interactive Checkpoints */}
          {(() => {
            const prio = getDelegationPriorityMeta(currentDrawerTask.priority);
            const catMeta = getDelegationCategoryMeta(currentDrawerTask.category, customCategories);
            const drawerIsAssignee = (currentDrawerTask.assigned_to_email || '').toLowerCase() === (userEmail || '').toLowerCase();
            const canToggleChecklist = drawerIsAssignee && !['COMPLETED', 'CANCELLED', 'SUBMITTED'].includes(currentDrawerTask.status);
            const subtasksList = Array.isArray(currentDrawerTask.subtasks) ? currentDrawerTask.subtasks : [];
            const doneCount = subtasksList.filter(s => s.completed).length;
            const refAttachments = Array.isArray(currentDrawerTask.attachments) ? currentDrawerTask.attachments : [];
            const safeProofUrl = normalizeSafeHttpUrl(currentDrawerTask.completion_proof);

            return (
              <div className="px-5 py-4 bg-raised border-0 border-b border-solid border-line max-h-[42vh] overflow-y-auto flex flex-col gap-2.5">
                <div className="flex flex-wrap gap-1.5 items-center">
                  <span
                    className="px-2 py-0.5 rounded-md text-[11px] font-bold"
                    style={{ backgroundColor: prio.bg, color: prio.color }}
                  >
                    {prio.icon} {prio.label}
                  </span>
                  <span className="bg-surface border border-solid border-line text-muted px-2 py-0.5 rounded-md text-[11px] font-semibold">
                    {catMeta.icon} {currentDrawerTask.category}
                  </span>
                  <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold text-white ${
                    currentDrawerTask.status === 'COMPLETED'
                      ? 'bg-emerald-600'
                      : currentDrawerTask.status === 'SUBMITTED'
                        ? 'bg-amber-500'
                        : currentDrawerTask.status === 'IN_PROGRESS'
                          ? 'bg-blue-600'
                          : 'bg-slate-500'
                  }`}>
                    {(currentDrawerTask.status || 'PENDING').replace('_', ' ')}
                  </span>
                </div>

                <h4 className="m-0 text-sm sm:text-base font-bold text-ink leading-snug">{currentDrawerTask.title}</h4>
                <div className="text-xs text-muted flex flex-wrap gap-x-2.5 gap-y-1 tabular-nums">
                  <span><strong className="text-ink">From:</strong> {currentDrawerTask.delegated_by_name}</span>
                  <span>• <strong className="text-ink">To:</strong> {currentDrawerTask.assigned_to_name}</span>
                  <span>• <strong className="text-ink">Due:</strong> {formatISTDateTime(currentDrawerTask.deadline)}</span>
                </div>

                {currentDrawerTask.description && (
                  <div className="text-xs text-ink bg-surface border border-solid border-line rounded-xl px-3 py-2 whitespace-pre-wrap leading-relaxed">
                    {currentDrawerTask.description}
                  </div>
                )}

                {subtasksList.length > 0 && (
                  <div className="bg-surface border border-solid border-line rounded-xl px-3 py-2.5 flex flex-col gap-1.5">
                    <div className="text-xs font-bold text-ink flex justify-between tabular-nums">
                      <span>Milestones / Checkpoints</span>
                      <span className="text-muted">{doneCount}/{subtasksList.length}</span>
                    </div>
                    {subtasksList.map((st, idx) => (
                      <div
                        key={st.id || idx}
                        onClick={() => canToggleChecklist && handleToggleSubtaskInList(currentDrawerTask, st.id)}
                        className={`flex items-center gap-2 text-xs ${
                          canToggleChecklist ? 'cursor-pointer' : 'cursor-default'
                        } ${st.completed ? 'text-muted line-through' : 'text-ink'}`}
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(st.completed)}
                          readOnly
                          className={`accent-indigo-600 ${canToggleChecklist ? 'cursor-pointer' : 'cursor-default'}`}
                        />
                        <span>{st.title}</span>
                      </div>
                    ))}
                  </div>
                )}

                {refAttachments.length > 0 && (
                  <div className="text-xs text-ink flex flex-wrap gap-1.5 items-center">
                    <strong>Attachments:</strong>
                    {refAttachments.map((att, idx) => {
                      const url = normalizeSafeHttpUrl(att.url);
                      return url ? (
                        <a key={`${url}_${idx}`} href={url} target="_blank" rel="noreferrer" className="bg-blue-500/10 border border-solid border-blue-500/30 text-blue-700 dark:text-blue-400 px-2 py-0.5 rounded-md no-underline hover:underline inline-flex items-center gap-1">
                          <Paperclip size={11} /> {att.name || `File #${idx + 1}`}
                        </a>
                      ) : null;
                    })}
                  </div>
                )}

                {currentDrawerTask.completion_proof && (
                  <div className="text-xs text-ink break-all">
                    <strong>Submitted Proof: </strong>
                    {safeProofUrl ? (
                      <a href={safeProofUrl} target="_blank" rel="noreferrer" className="text-accent hover:underline">
                        {safeProofUrl}
                      </a>
                    ) : (
                      <span>{currentDrawerTask.completion_proof}</span>
                    )}
                  </div>
                )}

                {currentDrawerTask.completion_notes && (
                  <div className="text-xs text-ink">
                    <strong>Assignee Notes:</strong> {currentDrawerTask.completion_notes}
                  </div>
                )}

                {(currentDrawerTask.feedback_remarks || currentDrawerTask.rating > 0) && (
                  <div className="text-xs text-ink bg-amber-500/10 border border-solid border-amber-500/30 px-3 py-2 rounded-xl">
                    {currentDrawerTask.rating > 0 && (
                      <span className="mr-1.5">{'⭐'.repeat(currentDrawerTask.rating)}</span>
                    )}
                    <strong>Reviewer Feedback:</strong> {currentDrawerTask.feedback_remarks || 'Approved'}
                  </div>
                )}
              </div>
            );
          })()}

          {/* Timeline Stream */}
          <div className="flex-1 px-5 py-4 overflow-y-auto flex flex-col gap-2.5">
            {activities.length === 0 && (
              <div className="text-center text-muted py-10 text-xs">
                No discussion recorded yet. Post a message below.
              </div>
            )}
            {activities.map(act => (
              <div
                key={act.id}
                className={`border border-solid border-line rounded-xl p-3 flex flex-col gap-1 ${
                  act.activity_type === 'COMMENT' ? 'bg-surface' : 'bg-raised'
                }`}
              >
                <div className="flex justify-between text-[11px] text-muted tabular-nums">
                  <span className="font-semibold text-ink">{act.actor_name}</span>
                  <span>{formatISTDateTime(act.created_at)}</span>
                </div>
                <div className="text-xs sm:text-[13px] text-ink leading-relaxed">
                  {act.message}
                </div>
              </div>
            ))}
          </div>

          {/* Comment Input Footer */}
          <div className="px-5 py-3.5 bg-surface border-0 border-t border-solid border-line flex gap-2">
            <input
              type="text"
              placeholder="Type message or task update..."
              value={newComment}
              onChange={(e) => setNewComment(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSendComment()}
              className="crm-saas-input flex-1 px-3 py-2 text-xs sm:text-sm"
            />
            <button
              type="button"
              onClick={handleSendComment}
              disabled={sendingComment}
              className="crm-saas-btn-primary px-4 py-2 cursor-pointer flex items-center justify-center disabled:opacity-60"
            >
              <Send size={15} />
            </button>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: DRILLDOWN TASKS POPUP (When clicking any count in Leaderboard)       */}
      {/* ========================================================================= */}
      {drilldownModal.open && (
        <div className="crm-saas-modal-backdrop fixed inset-0 z-[1100] flex items-center justify-center p-4 sm:p-6">
          <div role="dialog" aria-modal="true" aria-label={drilldownModal.title || 'Task Drilldown'} className="crm-saas-modal w-full max-w-[880px] max-h-[90vh] flex flex-col overflow-hidden">
            {/* Header */}
            <div className="px-5 py-4 border-0 border-b border-solid border-line flex justify-between items-center gap-3 bg-raised">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="m-0 text-base sm:text-lg font-bold text-ink tracking-tight">
                    📋 {drilldownModal.title}
                  </h3>
                  <span className="bg-accent text-white text-xs font-bold px-2.5 py-0.5 rounded-full tabular-nums">
                    {drilldownModal.tasks.length} {drilldownModal.tasks.length === 1 ? 'Task' : 'Tasks'}
                  </span>
                </div>
                <div className="text-xs text-muted mt-0.5">
                  Accountability breakdown for <strong className="text-ink">{drilldownModal.employeeName}</strong> ({drilldownModal.employeeEmail})
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDrilldownModal(prev => ({ ...prev, open: false }))}
                className="w-8 h-8 rounded-lg border border-solid border-line bg-surface text-muted hover:text-ink cursor-pointer flex items-center justify-center transition-colors shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            {/* Quick Search Bar inside Modal */}
            <div className="px-5 py-3 border-0 border-b border-solid border-line bg-surface flex items-center gap-2">
              <Search size={15} className="text-muted shrink-0" />
              <input
                type="text"
                placeholder="Search within these tasks by code, title, category, status..."
                value={drilldownSearch}
                onChange={(e) => setDrilldownSearch(e.target.value)}
                className="border-0 outline-none w-full text-xs sm:text-sm bg-transparent text-ink"
              />
            </div>

            {/* Tasks List */}
            <div className="px-5 py-4 overflow-y-auto flex-1 flex flex-col gap-3">
              {(() => {
                const q = (drilldownSearch || '').toLowerCase().trim();
                const filtered = drilldownModal.tasks.filter(t => {
                  if (!q) return true;
                  return (
                    (t.title && t.title.toLowerCase().includes(q)) ||
                    (t.task_code && t.task_code.toLowerCase().includes(q)) ||
                    (t.category && t.category.toLowerCase().includes(q)) ||
                    (t.assigned_to_name && t.assigned_to_name.toLowerCase().includes(q)) ||
                    (t.delegated_by_name && t.delegated_by_name.toLowerCase().includes(q)) ||
                    (t.status && t.status.toLowerCase().includes(q))
                  );
                });

                if (filtered.length === 0) {
                  return (
                    <div className="text-center py-10 text-muted">
                      <p className="m-0 text-xs sm:text-sm">No delegation tasks found matching this criteria.</p>
                    </div>
                  );
                }

                return filtered.map(t => {
                  const prio = getDelegationPriorityMeta(t.priority);
                  const catMeta = getDelegationCategoryMeta(t.category, customCategories);
                  const deadlineBadge = formatDeadlineBadge(t.deadline, t.status);
                  const completedSubtasks = (t.subtasks || []).filter(s => s.completed).length;
                  const totalSubtasks = (t.subtasks || []).length;

                  return (
                    <div
                      key={t.id}
                      className={`crm-saas-card p-4 flex flex-col gap-2.5 ${
                        deadlineBadge.isLate && t.status !== 'COMPLETED' ? 'border-red-500/45' : ''
                      }`}
                    >
                      {/* Top info */}
                      <div className="flex justify-between items-center flex-wrap gap-2">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className="px-2 py-0.5 rounded text-[11px] font-bold"
                            style={{ backgroundColor: prio.bg, color: prio.color }}
                          >
                            {prio.icon} {prio.label}
                          </span>
                          <span className="text-[11px] bg-raised border border-solid border-line text-muted px-2 py-0.5 rounded font-semibold" title={catMeta.domain}>
                            {catMeta.icon} {t.category}
                          </span>
                          <span className="text-[11px] font-mono text-muted font-semibold">
                            {t.task_code || 'PENDING-SYNC'}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className="text-[11px] px-2 py-0.5 rounded font-bold"
                            style={{ backgroundColor: deadlineBadge.bg, color: deadlineBadge.color }}
                          >
                            {deadlineBadge.text}
                          </span>
                          <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border border-solid ${
                            t.status === 'COMPLETED'
                              ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/25'
                              : t.status === 'SUBMITTED'
                                ? 'bg-amber-500/12 text-amber-700 dark:text-amber-400 border-amber-500/25'
                                : t.status === 'IN_PROGRESS'
                                  ? 'bg-blue-500/12 text-blue-700 dark:text-blue-400 border-blue-500/25'
                                  : 'bg-raised text-muted border-line'
                          }`}>
                            {t.status.replace('_', ' ')}
                          </span>
                        </div>
                      </div>

                      {/* Title & Description */}
                      <div>
                        <h4 className="m-0 mb-0.5 text-sm font-bold text-ink">
                          {t.title}
                        </h4>
                        {t.description && (
                          <p className="m-0 text-xs text-muted line-clamp-2 leading-relaxed">
                            {t.description}
                          </p>
                        )}
                      </div>

                      {/* People, Checkpoints, Rating, and Action */}
                      <div className="flex justify-between items-center border-0 border-t border-solid border-line pt-2.5 text-xs text-muted flex-wrap gap-2">
                        <div className="flex gap-3 flex-wrap">
                          <span><strong className="text-ink">Delegated By:</strong> {t.delegated_by_name}</span>
                          <span><strong className="text-ink">Assigned To:</strong> {t.assigned_to_name}</span>
                          {totalSubtasks > 0 && <span className="tabular-nums"><strong className="text-ink">Checkpoints:</strong> {completedSubtasks}/{totalSubtasks}</span>}
                          {t.rating > 0 && <span className="text-amber-500 font-bold">{'⭐'.repeat(t.rating)}</span>}
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            setDrilldownModal(prev => ({ ...prev, open: false }));
                            handleOpenDrawer(t);
                          }}
                          className="bg-blue-500/10 hover:bg-blue-500/18 border border-solid border-blue-500/30 text-blue-700 dark:text-blue-400 px-2.5 py-1 rounded-lg cursor-pointer font-semibold text-xs inline-flex items-center gap-1.5 transition-colors"
                        >
                          <MessageSquare size={13} /> View Discussion &amp; Details →
                        </button>
                      </div>
                    </div>
                  );
                });
              })()}
            </div>

            {/* Footer */}
            <div className="px-5 py-3.5 border-0 border-t border-solid border-line bg-raised flex justify-end">
              <button
                type="button"
                onClick={() => setDrilldownModal(prev => ({ ...prev, open: false }))}
                className="crm-saas-btn-secondary px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 4: CANCEL TASK CONFIRMATION                                         */}
      {/* ========================================================================= */}
      {cancelModalTask && (
        <div className="crm-saas-modal-backdrop fixed inset-0 z-[10000] flex justify-center items-center p-4">
          <div role="dialog" aria-modal="true" aria-label="Cancel Delegation Task" className="crm-saas-modal w-full max-w-[460px] max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 bg-red-700 text-white flex justify-between items-center gap-3">
              <h3 className="m-0 text-base font-bold tracking-tight">Cancel Delegation Task</h3>
              <button
                type="button"
                onClick={() => { setCancelModalTask(null); setCancelReason(''); }}
                disabled={Boolean(cancellingTaskId)}
                className="w-8 h-8 rounded-lg border border-solid border-white/25 bg-white/10 hover:bg-white/20 text-white cursor-pointer flex items-center justify-center transition-colors"
              >
                <X size={16} />
              </button>
            </div>
            <div className="p-5 flex flex-col gap-3.5 overflow-y-auto">
              <div className="text-sm text-ink leading-relaxed">
                Are you sure you want to cancel <strong>{cancelModalTask.task_code || ''}</strong> — <strong>{cancelModalTask.title}</strong>?
              </div>
              <div className="text-xs text-muted">
                Cancelled tasks are excluded from active and overdue counts while remaining archived in history.
              </div>
              <div>
                <label className="font-semibold text-xs text-ink block mb-1.5">
                  Cancellation Reason (optional):
                </label>
                <textarea
                  rows={2}
                  placeholder="e.g. Requirement dropped / superseded by new task..."
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  className="crm-saas-input px-3 py-2 w-full text-xs resize-y"
                />
              </div>
            </div>
            <div className="px-5 py-3.5 bg-raised border-0 border-t border-solid border-line flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => { setCancelModalTask(null); setCancelReason(''); }}
                disabled={Boolean(cancellingTaskId)}
                className="crm-saas-btn-secondary px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                Keep Task
              </button>
              <button
                type="button"
                onClick={handleConfirmCancelTask}
                disabled={Boolean(cancellingTaskId)}
                className={`border-0 bg-red-600 hover:bg-red-700 text-white px-5 py-2 rounded-xl text-xs font-semibold transition-all disabled:opacity-60 ${
                  cancellingTaskId ? 'cursor-wait' : 'cursor-pointer'
                }`}
              >
                {cancellingTaskId ? 'Cancelling…' : 'Confirm Cancel'}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
