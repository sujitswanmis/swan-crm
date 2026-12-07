'use client';

import MobileTableView, { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import tileStyles from '@/components/common/MobileTableView.module.css';
import styles from './DelegationTaskModule.module.css';
import { useCRMPageSize, useCRMResizableTable } from '@/components/common/CRMDesignSystem';
import DateRangePicker, { computeDateRange } from '@/components/common/DateRangePicker';
import StandardTablePagination from '@/components/common/StandardTablePagination';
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
  delegated_by: 118,
  assigned_to: 118,
  checkpoints: 96,
  deadline: 122,
  status_rating: 105,
  actions: 115
};

const DELEGATION_MIN_COL_WIDTHS = {
  delegation_id: 125,
  task_details: 145,
  delegated_by: 95,
  assigned_to: 95,
  checkpoints: 92,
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
      <div className={styles.scopePicker}>
        {options.map(option => (
          <button
            key={option.value}
            type="button"
            className={styles.scopeButton}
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
  return (
    <dl className={styles.metrics} aria-label={label}>
      {metrics.map(metric => (
        <div key={metric.label} className={styles.metric} data-tone={metric.tone}>
          <dt className={styles.metricLabel}>{metric.label}</dt>
          <dd className={styles.metricValue}>
            {metric.value}
            {metric.status && <span className={styles.metricStatus}>{metric.status}</span>}
          </dd>
          {metric.progress !== undefined && (
            <dd className={styles.metricProgress} aria-hidden="true">
              <span style={{ width: `${metric.progress}%` }} />
            </dd>
          )}
          <dd className={styles.metricDetail}>{metric.subtext}</dd>
        </div>
      ))}
    </dl>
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
    <div ref={containerRef} style={{ position: 'relative', width: '100%' }}>
      <button
        type="button"
        onClick={() => (isOpen ? closeDropdown() : setIsOpen(true))}
        style={{
          padding: '0.58rem 0.65rem',
          borderRadius: '6px',
          border: isOpen ? '1.5px solid #3b82f6' : '1px solid var(--border-color, #cbd5e1)',
          background: 'var(--card-bg, #ffffff)',
          color: 'var(--text-primary, #1e293b)',
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.4rem',
          cursor: 'pointer',
          textAlign: 'left',
          fontSize: '0.86rem'
        }}
      >
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <span>{selectedMeta.icon}</span>
          <span style={{ fontWeight: 500 }}>{selectedMeta.category}</span>
        </span>
        <ChevronDown size={15} style={{ flexShrink: 0, color: '#64748b', transform: isOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }} />
      </button>

      {isOpen && (
        <div
          style={{
            position: 'absolute',
            top: 'calc(100% + 4px)',
            left: 0,
            right: 0,
            zIndex: 80,
            background: 'var(--card-bg, #ffffff)',
            border: '1px solid var(--border-color, #cbd5e1)',
            borderRadius: '10px',
            boxShadow: '0 14px 32px rgba(15, 23, 42, 0.16)',
            overflow: 'hidden'
          }}
        >
          <div style={{ padding: '0.5rem', borderBottom: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', gap: '0.4rem', background: '#f8fafc' }}>
            <Search size={14} color="#64748b" />
            <input
              ref={searchRef}
              type="text"
              placeholder="Search or type new custom category..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') closeDropdown();
              }}
              style={{ border: 'none', outline: 'none', background: 'transparent', width: '100%', fontSize: '0.8rem', color: 'var(--text-primary, #1e293b)' }}
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#94a3b8', padding: 0, display: 'flex' }}
              >
                <X size={13} />
              </button>
            )}
          </div>

          {canCreateCustom && (
            <div style={{ padding: '0.4rem', borderBottom: '1px solid #e2e8f0', background: '#eff6ff' }}>
              <button
                type="button"
                disabled={addingCustom}
                onClick={handleCreateCustomClick}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '0.4rem',
                  padding: '0.45rem 0.6rem',
                  borderRadius: '6px',
                  border: '1px dashed #3b82f6',
                  background: '#ffffff',
                  color: '#1d4ed8',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  cursor: addingCustom ? 'wait' : 'pointer',
                  textAlign: 'left'
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', overflow: 'hidden' }}>
                  <Plus size={14} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {addingCustom ? 'Adding & syncing...' : `Add "${trimmedQuery}" as Custom Category`}
                  </span>
                </span>
                <span style={{ fontSize: '0.68rem', background: '#dbeafe', color: '#1e40af', padding: '0.1rem 0.4rem', borderRadius: '999px', flexShrink: 0 }}>
                  Auto-Sync
                </span>
              </button>
            </div>
          )}

          <div style={{ maxHeight: '250px', overflowY: 'auto', padding: '0.35rem' }}>
            {filteredGroups.length === 0 ? (
              <div style={{ padding: '0.85rem', textAlign: 'center', fontSize: '0.78rem', color: '#64748b' }}>
                {trimmedQuery.length >= 2
                  ? `No built-in match — click "Add ${trimmedQuery}" above to save & sync it.`
                  : 'Type at least 2 characters to search or add a custom category.'}
              </div>
            ) : (
              filteredGroups.map(group => (
                <div key={group.id} style={{ marginBottom: '0.4rem' }}>
                  <div style={{
                    padding: '0.32rem 0.55rem',
                    fontSize: '0.7rem',
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    letterSpacing: '0.04em',
                    color: group.id === 'custom_categories' ? '#6d28d9' : '#475569',
                    background: group.id === 'custom_categories' ? '#f5f3ff' : '#f1f5f9',
                    borderRadius: '5px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between'
                  }}>
                    <span>{group.icon} {group.domain}</span>
                    <span style={{ fontSize: '0.68rem', color: '#64748b' }}>{group.categories.length}</span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '1px', marginTop: '0.2rem' }}>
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
                          style={{
                            textAlign: 'left',
                            padding: '0.4rem 0.65rem',
                            border: 'none',
                            borderRadius: '6px',
                            cursor: 'pointer',
                            fontSize: '0.8rem',
                            fontWeight: isSelected ? 700 : 500,
                            background: isSelected ? '#eff6ff' : 'transparent',
                            color: isSelected ? '#1d4ed8' : 'var(--text-primary, #1e293b)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between'
                          }}
                        >
                          <span>{cat}</span>
                          {isSelected && <Check size={14} color="#2563eb" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>

          {onAddCustomCategory && !trimmedQuery && (
            <div style={{ padding: '0.4rem 0.6rem', borderTop: '1px solid #e2e8f0', background: '#f8fafc', fontSize: '0.72rem', color: '#64748b', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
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

  const handleExportTasksCsv = () => {
    const list = filteredTasks || [];
    if (list.length === 0) {
      showNotification('No tasks match the current filter to export.', true);
      return;
    }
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
    const dateKey = getISTDateKey(new Date());
    downloadCsvFile(`delegation-tasks-${activeTab}-${dateKey}.csv`, headers, rows);
    showNotification(`📥 Exported ${list.length} tasks to CSV.`);
  };

  const handleExportLeaderboardCsv = () => {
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
    if (rowsData.length === 0) {
      showNotification('No leaderboard records match the current filter.', true);
      return;
    }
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
    const dateKey = getISTDateKey(new Date());
    downloadCsvFile(`delegation-leaderboard-${dateKey}.csv`, headers, rows);
    showNotification(`📥 Exported ${rowsData.length} leaderboard records to CSV.`);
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
    <div ref={moduleScrollRef} style={{ padding: 0, display: 'flex', flexDirection: 'column', gap: 8, height: '100%', overflowY: 'auto', scrollbarGutter: 'stable' }}>
      
      {/* Toast Alert */}
      {successMsg && (
        <div style={{ padding: '0.75rem 1.25rem', background: '#ecfdf5', color: '#065f46', border: '1px solid #a7f3d0', borderRadius: '8px', display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 500 }}>
          <CheckCircle2 size={18} />
          <span>{successMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div style={{ padding: '0.75rem 1.25rem', background: '#fef2f2', color: '#991b1b', border: '1px solid #fecaca', borderRadius: '8px', display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 500 }}>
          <AlertCircle size={18} />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className={styles.navigation}>
        <nav className={styles.tabs} aria-label="Delegation pages">
          {[
            moduleAccess?.delegation?.sub_items?.dashboard?.view !== false && { id: 'dashboard', label: 'Delegation Dashboard', icon: LayoutDashboard },
            canAccessToMe && { id: 'to_me', label: 'Tasks To Me', icon: Inbox },
            canAccessByMe && { id: 'by_me', label: 'Tasks By Me', icon: Send },
            canAccessTeamBoard && { id: 'all', label: 'Team Task Board', icon: Users }
          ].filter(Boolean).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className={styles.tab}
              aria-current={activeTab === id ? 'page' : undefined}
              onClick={() => handleTabChange(id)}
            >
              <Icon size={15} strokeWidth={1.75} aria-hidden="true" />
              {label}
            </button>
          ))}
        </nav>

        <div className={styles.actions}>
          {!isDashboard && (
            <span role="status" className={styles.taskCount}>
              {loading ? 'Loading…' : syncing ? `${filteredTasks.length} ${filteredTasks.length === 1 ? 'Task' : 'Tasks'} · Syncing` : `${filteredTasks.length} ${filteredTasks.length === 1 ? 'Task' : 'Tasks'}`}
            </span>
          )}
          <button type="button" className={`${styles.action} ${styles.primaryAction}`} onClick={handleOpenCreateModal}>
            <Plus size={16} aria-hidden="true" /> Assign New Task
          </button>
          <button
            type="button"
            className={`${styles.action} ${styles.refreshAction}`}
            onClick={isDashboard ? handleExportLeaderboardCsv : handleExportTasksCsv}
            title={isDashboard ? 'Export Leaderboard to CSV' : 'Export Filtered Tasks to CSV'}
          >
            <Download size={15} aria-hidden="true" /> Export CSV
          </button>
          <button
            type="button"
            className={`${styles.action} ${styles.refreshAction}`}
            onClick={() => { loadTasks({ forceRefreshAll: true }); loadEmployees(); }}
          >
            <RefreshCw size={15} className={(loading || syncing) ? 'spin' : ''} aria-hidden="true" /> Refresh
          </button>
        </div>
      </div>

      {/* ==================================================== */}
      {/* 📊 DELEGATION DASHBOARD VIEW                        */}
      {/* ==================================================== */}
      {isDashboard && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0, flexShrink: 0 }}>
          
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
              className={`${styles.field} ${styles.departmentField}`}
            >
              <option value="ALL">All Departments</option>
              {availableDepartments.map(department => <option key={department} value={department}>{department}</option>)}
            </select>

            <select
              aria-label="Category"
              value={dashboardCategory}
              onChange={event => setDashboardCategory(event.target.value)}
              className={`${styles.field} ${styles.categoryField}`}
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
              ...completionStatus
            },
            {
              label: 'Total delegated',
              value: dashboardAnalytics.totalTasks,
              subtext: 'Across selected filters'
            },
            {
              label: 'Active',
              value: dashboardAnalytics.inProgress + dashboardAnalytics.pending,
              subtext: `${dashboardAnalytics.inProgress} in progress · ${dashboardAnalytics.pending} pending`,
              tone: 'accent'
            },
            {
              label: 'In review',
              value: dashboardAnalytics.submitted,
              subtext: 'Waiting for rating',
              tone: 'warning'
            },
            {
              label: 'Overdue',
              value: dashboardAnalytics.overdueActive,
              subtext: 'Past deadline',
              tone: 'danger'
            },
            {
              label: 'Average rating',
              value: <>{dashboardAnalytics.avgRating} <small>/ 5.0</small></>,
              subtext: `${dashboardAnalytics.ratedTasksCount} verified sign-offs`
            }
          ]} />

          {/* Analytics Breakdown Row (Status & Priority Matrices) */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(360px, 100%), 1fr))', gap: 8 }}>
            
            {/* Status Distribution */}
            <div style={{ background: 'var(--card-bg, #ffffff)', border: '1px solid var(--border-color, #e2e8f0)', borderRadius: '8px', padding: 10, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <BarChart3 size={18} color="#3b82f6" /> Task Status Distribution
                </h3>
                <span style={{ fontSize: '0.75rem', color: '#64748b' }}>{dashboardAnalytics.totalTasks} total</span>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {[
                  { label: 'Completed (Approved)', count: dashboardAnalytics.completed, color: '#10b981', bg: '#ecfdf5' },
                  { label: 'In Progress', count: dashboardAnalytics.inProgress, color: '#3b82f6', bg: '#eff6ff' },
                  { label: 'Submitted (Waiting Review)', count: dashboardAnalytics.submitted, color: '#f59e0b', bg: '#fffbeb' },
                  { label: 'Pending (Not Started)', count: dashboardAnalytics.pending, color: '#64748b', bg: '#f8fafc' },
                  { label: 'Reopened', count: dashboardAnalytics.reopened, color: '#ef4444', bg: '#fef2f2' }
                ].map(st => {
                  const pct = dashboardAnalytics.totalTasks > 0 ? Math.round((st.count / dashboardAnalytics.totalTasks) * 100) : 0;
                  return (
                    <div key={st.label} style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem', fontWeight: 600 }}>
                        <span style={{ color: '#334155' }}>{st.label}</span>
                        <span style={{ color: st.color }}>{st.count} ({pct}%)</span>
                      </div>
                      <div style={{ width: '100%', height: '8px', background: '#f1f5f9', borderRadius: '4px', overflow: 'hidden' }}>
                        <div style={{ width: `${pct}%`, height: '100%', background: st.color, borderRadius: '4px' }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Priority & SLA Risk Breakdown */}
            <div style={{ background: 'var(--card-bg, #ffffff)', border: '1px solid var(--border-color, #e2e8f0)', borderRadius: '8px', padding: 10, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <Flame size={18} color="#ef4444" /> Priority & SLA Risk Breakdown
                </h3>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(135px, 100%), 1fr))', gap: 8 }}>
                {Object.entries(dashboardAnalytics.priorityStats).map(([prioKey, stats]) => {
                  const cfg = getDelegationPriorityMeta(prioKey);
                  const complPct = stats.total > 0 ? Math.round((stats.completed / stats.total) * 100) : 0;
                  return (
                    <div
                      key={prioKey}
                      style={{
                        background: cfg.bg,
                        border: `1px solid ${cfg.color}30`,
                        borderRadius: '10px',
                        padding: 8,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.35rem'
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                        <span style={{ fontSize: '0.82rem', fontWeight: 700, color: cfg.color }}>
                          {cfg.icon} {cfg.label}
                        </span>
                        <span style={{ fontSize: '0.75rem', fontWeight: 700, color: cfg.color }}>
                          {stats.total} tasks
                        </span>
                      </div>
                      <div style={{ fontSize: '0.75rem', color: '#475569', marginTop: '0.2rem' }}>
                        <div>✅ {stats.completed} Done ({complPct}%)</div>
                        <div>⚡ {stats.inProgress} In Progress</div>
                        {stats.overdue > 0 && <div style={{ color: '#dc2626', fontWeight: 700 }}>⚠️ {stats.overdue} Overdue</div>}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

          </div>

          {/* Critical Escalations & Urgent Watchlist */}
          {dashboardAnalytics.criticalTasks.length > 0 && (
            <div style={{ background: 'rgba(234, 88, 12, 0.08)', border: '1.5px solid rgba(234, 88, 12, 0.3)', borderRadius: '8px', padding: 10, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: '#ea580c', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <AlertTriangle size={18} color="#ea580c" /> 🚨 Critical Attention & Overdue Escalations ({dashboardAnalytics.criticalTasks.length})
                </h3>
                <span style={{ fontSize: '0.75rem', color: '#ea580c', fontWeight: 600 }}>Action Required by Delegator / Assignee</span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(320px, 100%), 1fr))', gap: 8 }}>
                {dashboardAnalytics.criticalTasks.map(task => {
                  const prio = getDelegationPriorityMeta(task.priority);
                  const deadlineBadge = formatDeadlineBadge(task.deadline, task.status);
                  return (
                    <div
                      key={task.id}
                      style={{
                        background: 'var(--card-bg, #ffffff)',
                        border: deadlineBadge.isLate ? '1.5px solid #fca5a5' : '1px solid var(--border-light, #fed7aa)',
                        borderRadius: '8px',
                        padding: '0.85rem',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.5rem',
                        boxShadow: '0 2px 4px rgba(0,0,0,0.03)'
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: '0.72rem', background: prio.bg, color: prio.color, padding: '0.15rem 0.45rem', borderRadius: '4px', fontWeight: 700 }}>
                          {prio.icon} {prio.label}
                        </span>
                        <span style={{ fontSize: '0.72rem', background: deadlineBadge.bg, color: deadlineBadge.color, padding: '0.15rem 0.45rem', borderRadius: '4px', fontWeight: 700 }}>
                          {deadlineBadge.text}
                        </span>
                      </div>
                      <h4 style={{ margin: 0, fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-primary, #1e293b)' }}>
                        {task.title}
                      </h4>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.75rem', color: 'var(--text-secondary, #64748b)' }}>
                        <span>👤 {task.assigned_to_name}</span>
                        <button
                          onClick={() => handleOpenDrawer(task)}
                          style={{
                            background: 'var(--bg-primary, #eff6ff)',
                            border: '1px solid var(--border-light, #bfdbfe)',
                            color: '#2563eb',
                            padding: '0.2rem 0.55rem',
                            borderRadius: '4px',
                            cursor: 'pointer',
                            fontWeight: 600,
                            fontSize: '0.75rem'
                          }}
                        >
                          View & Action →
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Employee Delegation Accountability & Leaderboard Table */}
          <div style={{ background: 'var(--card-bg, #ffffff)', border: '1px solid var(--border-color, #e2e8f0)', borderRadius: '8px', padding: 10, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8, boxShadow: '0 2px 6px rgba(0,0,0,0.03)' }}>
            
            <div role="group" aria-label="Leaderboard controls" className={styles.leaderboardControls}>
              <div className={styles.leaderboardHeading}>
                <div className={styles.leaderboardTitle}>
                  <h3>
                    <Award size={17} strokeWidth={1.75} aria-hidden="true" />
                    Employee Leaderboard
                  </h3>
                  <p>Select a task count to see details.</p>
                </div>
                <div className={styles.viewToggle}>
                  <TableViewToggle view={leaderboardView} onChange={setLeaderboardView} />
                </div>
              </div>

              <div className={styles.leaderboardFilters}>
                <label className={styles.searchField}>
                  <Search size={15} aria-hidden="true" />
                  <input
                    type="search"
                    aria-label="Search staff"
                    placeholder="Search staff, email or department"
                    value={leaderboardSearch}
                    onChange={event => setLeaderboardSearch(event.target.value)}
                  />
                </label>

                <div role="group" aria-label="Performance tier" className={styles.scopePicker}>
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
                      className={styles.scopeButton}
                      aria-pressed={leaderboardTier === tier.id}
                      onClick={() => setLeaderboardTier(tier.id)}
                    >
                      {tier.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Leaderboard Table */}
            <div style={{ overflowX: 'auto', border: '1px solid var(--border-light, #e2e8f0)', borderRadius: '8px' }}>
              <MobileTableView id={DELEGATION_LEADERBOARD_ID} hideToggle view={leaderboardView}><table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.85rem' }}>
                <thead>
                  <tr style={{ background: 'var(--th-bg, #f8fafc)', borderBottom: '1.5px solid var(--border-light, #e2e8f0)', color: 'var(--text-secondary, #475569)', fontSize: '0.74rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    <th style={{ padding: '0.75rem 0.85rem', textAlign: 'center' }}>Rank</th>
                    <th style={{ padding: '0.75rem 0.85rem' }}>Employee</th>
                    <th style={{ padding: '0.75rem 0.85rem' }}>Department</th>
                    <th style={{ padding: '0.75rem 0.85rem', textAlign: 'center' }} title="Tasks assigned to this employee">📥 Assigned (To)</th>
                    <th style={{ padding: '0.75rem 0.85rem', textAlign: 'center' }} title="Tasks delegated by this employee to others">📤 Delegated (By)</th>
                    <th style={{ padding: '0.75rem 0.85rem', textAlign: 'center' }}>⚡ In Progress</th>
                    <th style={{ padding: '0.75rem 0.85rem', textAlign: 'center' }}>⏳ Review Wait</th>
                    <th style={{ padding: '0.75rem 0.85rem', textAlign: 'center' }}>✓ Completed</th>
                    <th style={{ padding: '0.75rem 0.85rem', textAlign: 'center' }}>⚠️ Overdue</th>
                    <th style={{ padding: '0.75rem 0.85rem', textAlign: 'center' }}>Avg Rating</th>
                    <th style={{ padding: '0.75rem 0.85rem' }}>Completion Rate</th>
                    <th style={{ padding: '0.75rem 0.85rem', textAlign: 'center' }}>Status Badge</th>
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
                        <tr key={emp.email} style={{ borderBottom: '1px solid #f1f5f9' }}>
                          {/* Rank */}
                          <td style={{ padding: '0.75rem 0.85rem', textAlign: 'center', fontWeight: 700, fontSize: '0.9rem', color: emp.isParticipating ? '#1e293b' : '#94a3b8' }}>
                            {medal}
                          </td>

                          {/* Employee info */}
                          <td style={{ padding: '0.75rem 0.85rem' }}>
                            <div style={{ fontWeight: 600, color: '#1e293b' }}>{emp.name}</div>
                            <div style={{ fontSize: '0.72rem', color: '#94a3b8' }}>{emp.email}</div>
                          </td>

                          {/* Department */}
                          <td style={{ padding: '0.75rem 0.85rem', color: '#64748b' }}>
                            <span style={{ background: '#f1f5f9', padding: '0.15rem 0.45rem', borderRadius: '4px', fontSize: '0.72rem', fontWeight: 600 }}>
                              {emp.department}
                            </span>
                          </td>

                          {/* Tasks Assigned (To) - Clickable Drilldown */}
                          <td style={{ padding: '0.75rem 0.85rem', textAlign: 'center' }}>
                            <button
                              onClick={() => emp.assignedTotal > 0 && handleOpenDrilldown(emp, 'ASSIGNED_ALL')}
                              disabled={emp.assignedTotal === 0}
                              style={{
                                border: 'none',
                                background: emp.assignedTotal > 0 ? '#eff6ff' : 'transparent',
                                color: emp.assignedTotal > 0 ? '#1d4ed8' : '#94a3b8',
                                fontWeight: 700,
                                fontSize: '0.82rem',
                                padding: '0.2rem 0.55rem',
                                borderRadius: '6px',
                                cursor: emp.assignedTotal > 0 ? 'pointer' : 'default',
                                transition: 'all 0.15s ease'
                              }}
                              title={emp.assignedTotal > 0 ? `Click to view all ${emp.assignedTotal} assigned tasks` : 'No tasks assigned'}
                            >
                              {emp.assignedTotal}
                            </button>
                          </td>

                          {/* Tasks Delegated (By) - Clickable Drilldown */}
                          <td style={{ padding: '0.75rem 0.85rem', textAlign: 'center' }}>
                            <button
                              onClick={() => emp.delegatedTotal > 0 && handleOpenDrilldown(emp, 'DELEGATED_ALL')}
                              disabled={emp.delegatedTotal === 0}
                              style={{
                                border: 'none',
                                background: emp.delegatedTotal > 0 ? '#f5f3ff' : 'transparent',
                                color: emp.delegatedTotal > 0 ? '#7c3aed' : '#94a3b8',
                                fontWeight: 700,
                                fontSize: '0.82rem',
                                padding: '0.2rem 0.55rem',
                                borderRadius: '6px',
                                cursor: emp.delegatedTotal > 0 ? 'pointer' : 'default',
                                transition: 'all 0.15s ease'
                              }}
                              title={emp.delegatedTotal > 0 ? `Click to view ${emp.delegatedTotal} tasks delegated by ${emp.name}` : 'No tasks delegated'}
                            >
                              {emp.delegatedTotal}
                            </button>
                          </td>

                          {/* In Progress - Clickable Drilldown */}
                          <td style={{ padding: '0.75rem 0.85rem', textAlign: 'center' }}>
                            <button
                              onClick={() => emp.inProgress > 0 && handleOpenDrilldown(emp, 'IN_PROGRESS')}
                              disabled={emp.inProgress === 0}
                              style={{
                                border: 'none',
                                background: emp.inProgress > 0 ? '#dbeafe' : 'transparent',
                                color: emp.inProgress > 0 ? '#2563eb' : '#94a3b8',
                                fontWeight: 700,
                                fontSize: '0.82rem',
                                padding: '0.2rem 0.5rem',
                                borderRadius: '6px',
                                cursor: emp.inProgress > 0 ? 'pointer' : 'default'
                              }}
                              title={emp.inProgress > 0 ? 'Click to view in-progress tasks' : '0 in progress'}
                            >
                              {emp.inProgress}
                            </button>
                          </td>

                          {/* Waiting Review (Submitted) - Clickable Drilldown */}
                          <td style={{ padding: '0.75rem 0.85rem', textAlign: 'center' }}>
                            <button
                              onClick={() => emp.submitted > 0 && handleOpenDrilldown(emp, 'SUBMITTED')}
                              disabled={emp.submitted === 0}
                              style={{
                                border: 'none',
                                background: emp.submitted > 0 ? '#fef3c7' : 'transparent',
                                color: emp.submitted > 0 ? '#d97706' : '#94a3b8',
                                fontWeight: 700,
                                fontSize: '0.82rem',
                                padding: '0.2rem 0.5rem',
                                borderRadius: '6px',
                                cursor: emp.submitted > 0 ? 'pointer' : 'default'
                              }}
                              title={emp.submitted > 0 ? 'Click to view tasks submitted for review' : '0 pending review'}
                            >
                              {emp.submitted}
                            </button>
                          </td>

                          {/* Completed - Clickable Drilldown */}
                          <td style={{ padding: '0.75rem 0.85rem', textAlign: 'center' }}>
                            <button
                              onClick={() => emp.completed > 0 && handleOpenDrilldown(emp, 'COMPLETED')}
                              disabled={emp.completed === 0}
                              style={{
                                border: 'none',
                                background: emp.completed > 0 ? '#dcfce7' : 'transparent',
                                color: emp.completed > 0 ? '#15803d' : '#94a3b8',
                                fontWeight: 700,
                                fontSize: '0.82rem',
                                padding: '0.2rem 0.5rem',
                                borderRadius: '6px',
                                cursor: emp.completed > 0 ? 'pointer' : 'default'
                              }}
                              title={emp.completed > 0 ? 'Click to view completed tasks' : '0 completed'}
                            >
                              {emp.completed}
                            </button>
                          </td>

                          {/* Overdue - Clickable Drilldown */}
                          <td style={{ padding: '0.75rem 0.85rem', textAlign: 'center' }}>
                            <button
                              onClick={() => emp.overdue > 0 && handleOpenDrilldown(emp, 'OVERDUE')}
                              disabled={emp.overdue === 0}
                              style={{
                                border: 'none',
                                background: emp.overdue > 0 ? '#fee2e2' : 'transparent',
                                color: emp.overdue > 0 ? '#dc2626' : '#94a3b8',
                                fontWeight: 700,
                                fontSize: '0.82rem',
                                padding: '0.2rem 0.5rem',
                                borderRadius: '6px',
                                cursor: emp.overdue > 0 ? 'pointer' : 'default'
                              }}
                              title={emp.overdue > 0 ? 'Click to view overdue tasks' : '0 overdue'}
                            >
                              {emp.overdue > 0 ? `⚠️ ${emp.overdue}` : '0'}
                            </button>
                          </td>

                          {/* Avg Rating */}
                          <td style={{ padding: '0.75rem 0.85rem', textAlign: 'center', fontWeight: 700, color: emp.avgRating !== '-' ? '#f59e0b' : '#94a3b8' }}>
                            {emp.avgRating !== '-' ? `${emp.avgRating} ★` : '-'}
                          </td>

                          {/* Completion Rate Progress Bar */}
                          <td style={{ padding: '0.75rem 0.85rem', minWidth: '130px' }}>
                            {emp.completionRate !== null ? (
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                                <div style={{ flex: 1, height: '6px', background: '#f1f5f9', borderRadius: '3px', overflow: 'hidden' }}>
                                  <div style={{
                                    width: `${emp.completionRate}%`,
                                    height: '100%',
                                    background: emp.completionRate >= 90 ? '#10b981' : emp.completionRate >= 75 ? '#f59e0b' : emp.overdue > 0 ? '#ef4444' : '#3b82f6',
                                    borderRadius: '3px'
                                  }} />
                                </div>
                                <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#334155', width: '34px' }}>
                                  {emp.completionRate}%
                                </span>
                              </div>
                            ) : (
                              <span style={{ fontSize: '0.75rem', color: '#94a3b8' }}>-</span>
                            )}
                          </td>

                          {/* Status Badge */}
                          <td style={{ padding: '0.75rem 0.85rem', textAlign: 'center', whiteSpace: 'nowrap' }}>
                            {emp.badge === 'STAR' && (
                              <span style={{ padding: '0.2rem 0.55rem', borderRadius: '12px', fontSize: '0.72rem', fontWeight: 700, background: '#ecfdf5', color: '#059669', border: '1px solid #a7f3d0', whiteSpace: 'nowrap' }}>
                                🌟 Star
                              </span>
                            )}
                            {emp.badge === 'RELIABLE' && (
                              <span style={{ padding: '0.2rem 0.55rem', borderRadius: '12px', fontSize: '0.72rem', fontWeight: 700, background: '#fffbeb', color: '#d97706', border: '1px solid #fde68a', whiteSpace: 'nowrap' }}>
                                👍 Reliable
                              </span>
                            )}
                            {emp.badge === 'ON_TRACK' && (
                              <span style={{ padding: '0.2rem 0.55rem', borderRadius: '12px', fontSize: '0.72rem', fontWeight: 700, background: '#eff6ff', color: '#1d4ed8', border: '1px solid #bfdbfe', whiteSpace: 'nowrap' }}>
                                ⚡ On Track
                              </span>
                            )}
                            {emp.badge === 'AT_RISK' && (
                              <span style={{ padding: '0.2rem 0.55rem', borderRadius: '12px', fontSize: '0.72rem', fontWeight: 700, background: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca', whiteSpace: 'nowrap' }}>
                                🚨 At Risk
                              </span>
                            )}
                            {emp.badge === 'DELEGATOR' && (
                              <span style={{ padding: '0.2rem 0.55rem', borderRadius: '12px', fontSize: '0.72rem', fontWeight: 700, background: '#f5f3ff', color: '#7c3aed', border: '1px solid #ddd6fe', whiteSpace: 'nowrap' }}>
                                📤 Delegator
                              </span>
                            )}
                            {emp.badge === 'NO_TASKS' && (
                              <span style={{ padding: '0.2rem 0.55rem', borderRadius: '12px', fontSize: '0.72rem', fontWeight: 600, background: '#f8fafc', color: '#94a3b8', border: '1px solid #e2e8f0', whiteSpace: 'nowrap' }}>
                                ⚪ No Tasks
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  {dashboardAnalytics.leaderboard.length === 0 && (
                    <tr>
                      <td colSpan={12} style={{ padding: '2rem', textAlign: 'center', color: '#94a3b8' }}>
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
        <DelegationMetrics label="Task summary" metrics={activeTabKpis} />
      )}

      {!isDashboard && (
        <div className={styles.filterBar} role="group" aria-label="Task filters">
          <label className={styles.searchField}>
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              aria-label="Search tasks"
              placeholder="Search task title, code, employee, category..."
              value={searchQuery}
              onChange={event => setSearchQuery(event.target.value)}
            />
          </label>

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
            className={`${styles.field} ${styles.statusField}`}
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
            className={`${styles.field} ${styles.priorityField}`}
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
            style={{ minHeight: '34px', padding: '0.35rem 0.7rem', borderRadius: '7px', fontSize: '0.8125rem' }}
            onChange={({ preset, startDate, endDate }) => {
              setTaskDateRange(preset);
              setTaskCustomStartDate(startDate || '');
              setTaskCustomEndDate(endDate === 'Onwards' ? '' : (endDate || ''));
            }}
          />

          <div className={styles.viewToggle}>
            <TableViewToggle view={viewMode} onChange={setViewMode} />
          </div>
        </div>
      )}

      {/* Loading state */}
      {activeTab !== 'dashboard' && loading && (
        <div style={{ textAlign: 'center', padding: '3rem', color: 'var(--text-secondary, #64748b)' }}>
          <RefreshCw className="spin" size={32} style={{ margin: '0 auto 1rem' }} />
          <p>Loading delegation tasks...</p>
        </div>
      )}

      {/* Empty state */}
      {activeTab !== 'dashboard' && !loading && filteredTasks.length === 0 && (
        <div style={{
          background: 'var(--bg-secondary, #f8fafc)',
          border: '1px dashed var(--border-color, #cbd5e1)',
          borderRadius: '12px',
          padding: '3.5rem 2rem',
          textAlign: 'center',
          color: 'var(--text-secondary, #64748b)'
        }}>
          <span style={{ fontSize: '2.5rem', display: 'block', marginBottom: '0.5rem' }}>🤝</span>
          <h3 style={{ margin: '0 0 0.5rem', fontWeight: 600 }}>No Tasks Found</h3>
          <p style={{ margin: 0, fontSize: '0.9rem' }}>
            {activeTab === 'to_me'
              ? 'You have no tasks assigned to you matching this filter.'
              : activeTab === 'by_me'
              ? 'You have not delegated any tasks matching this filter.'
              : 'No team or company tasks match the current board filters.'}
          </p>
          <button
            onClick={handleOpenCreateModal}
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
            Assign New Task to Colleague
          </button>
        </div>
      )}

      {/* ==================================================== */}
      {/* 🗂️ TILES / CARDS VIEW                               */}
      {/* ==================================================== */}
      {activeTab !== 'dashboard' && !loading && filteredTasks.length > 0 && viewMode === 'tiles' && (
        <div className={tileStyles.customGrid} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(360px, 1fr))', gap: '1.25rem' }}>
          {filteredTasks.map(task => {
            const prio = getDelegationPriorityMeta(task.priority);
            const catMeta = getDelegationCategoryMeta(task.category, customCategories);
            const deadlineBadge = formatDeadlineBadge(task.deadline, task.status);
            const isAssignedToMe = (task.assigned_to_email || '').toLowerCase() === (userEmail || '').toLowerCase();
            const isDelegatedByMe = (task.delegated_by_email || '').toLowerCase() === (userEmail || '').toLowerCase();

            return (
              <div
                key={task.id}
                className={tileStyles.customCard}
                style={{
                  background: 'var(--card-bg, #ffffff)',
                  border: deadlineBadge.isLate ? '1.5px solid #fca5a5' : '1px solid var(--border-color, #e2e8f0)',
                  borderRadius: '12px',
                  padding: '1.25rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.85rem',
                  boxShadow: deadlineBadge.isLate ? '0 4px 12px rgba(239, 68, 68, 0.08)' : '0 2px 8px rgba(0,0,0,0.04)',
                  position: 'relative'
                }}
              >
                {/* Header: Priority & Category & Code */}
                <div className={tileStyles.customWrap} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                  <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', flexWrap: 'wrap', minWidth: 0 }}>
                    <span style={{
                      background: prio.bg,
                      color: prio.color,
                      padding: '0.2rem 0.55rem',
                      borderRadius: '6px',
                      fontSize: '0.75rem',
                      fontWeight: 700,
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.25rem',
                      whiteSpace: 'nowrap'
                    }}>
                      {prio.icon} {prio.label}
                    </span>
                    <span style={{ fontSize: '0.75rem', background: 'var(--bg-primary, #f1f5f9)', padding: '0.2rem 0.5rem', borderRadius: '4px', color: 'var(--text-secondary, #475569)', fontWeight: 600 }} title={catMeta.domain}>
                      {catMeta.icon} {formatDelegationCategoryLabel(task.category)}
                    </span>
                  </div>

                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted, #94a3b8)', fontFamily: 'monospace', fontWeight: 600, whiteSpace: 'nowrap' }}>
                    {task.task_code || 'PENDING-SYNC'}
                  </span>
                </div>

                {/* Title & Description */}
                <div>
                  <h3 style={{ margin: '0 0 0.25rem', fontSize: '1.05rem', fontWeight: 600, color: 'var(--text-primary, #1e293b)' }}>
                    {task.title}
                  </h3>
                  {task.description && (
                    <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-secondary, #64748b)', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                      {task.description}
                    </p>
                  )}
                </div>

                {/* Subtasks summary (if any) */}
                {task.subtasks && task.subtasks.length > 0 && (
                  <div style={{ background: 'var(--bg-secondary, #f8fafc)', padding: '0.6rem', borderRadius: '8px', display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                    <div style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary, #64748b)' }}>
                      Checkpoints ({task.subtasks.filter(s => s.completed).length}/{task.subtasks.length}):
                    </div>
                    {task.subtasks.slice(0, 3).map((st) => (
                      <label
                        key={st.id}
                        style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.8rem', cursor: isAssignedToMe ? 'pointer' : 'default' }}
                      >
                        <input
                          type="checkbox"
                          checked={st.completed}
                          disabled={!isAssignedToMe || task.status === 'COMPLETED'}
                          onChange={() => isAssignedToMe && handleToggleSubtaskInList(task, st.id)}
                          style={{ width: '14px', height: '14px' }}
                        />
                        <span style={{ textDecoration: st.completed ? 'line-through' : 'none', color: st.completed ? 'var(--text-muted, #94a3b8)' : 'var(--text-primary)' }}>
                          {st.title}
                        </span>
                      </label>
                    ))}
                    {task.subtasks.length > 3 && (
                      <span style={{ fontSize: '0.75rem', color: '#3b82f6', cursor: 'pointer' }} onClick={() => handleOpenDrawer(task)}>
                        +{task.subtasks.length - 3} more checkpoints...
                      </span>
                    )}
                  </div>
                )}

                {/* People involved */}
                <div className={tileStyles.customWrap} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', color: 'var(--text-secondary, #64748b)', borderTop: '1px solid var(--border-color, #f1f5f9)', paddingTop: '0.6rem' }}>
                  <div>
                    <span style={{ opacity: 0.7, fontSize: '0.7rem', display: 'block' }}>Delegated By:</span>
                    <span style={{ fontWeight: 600 }}>{task.delegated_by_name}</span>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <span style={{ opacity: 0.7, fontSize: '0.7rem', display: 'block' }}>Assigned To:</span>
                    <span style={{ fontWeight: 600 }}>{task.assigned_to_name}</span>
                  </div>
                </div>

                {/* Deadline & Status Badge */}
                <div className={tileStyles.customWrap} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: deadlineBadge.bg, padding: '0.5rem 0.75rem', borderRadius: '8px' }}>
                  <span style={{ fontSize: '0.8rem', fontWeight: 700, color: deadlineBadge.color }}>
                    {deadlineBadge.text}
                  </span>
                  <span style={{
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    padding: '0.15rem 0.5rem',
                    borderRadius: '12px',
                    background: task.status === 'COMPLETED' ? '#22c55e' : task.status === 'SUBMITTED' ? '#f59e0b' : task.status === 'IN_PROGRESS' ? '#3b82f6' : task.status === 'REOPENED' ? '#dc2626' : '#64748b',
                    color: '#ffffff'
                  }}>
                    {task.status.replace('_', ' ')}
                  </span>
                </div>

                {/* Rating badge if completed */}
                {task.status === 'COMPLETED' && task.rating && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', color: '#f59e0b', fontSize: '0.85rem', fontWeight: 600 }}>
                    <span>Rating:</span>
                    {'⭐'.repeat(task.rating)}
                    {task.feedback_remarks && <span style={{ color: '#64748b', fontSize: '0.75rem', marginLeft: '0.25rem' }}>({task.feedback_remarks})</span>}
                  </div>
                )}

                {/* Action Buttons */}
                <div className={tileStyles.customActions} style={{ display: 'flex', gap: '0.5rem', marginTop: 'auto', paddingTop: '0.5rem' }}>
                  {/* Assignee Actions */}
                  {isAssignedToMe && task.status === 'PENDING' && (
                    <button
                      onClick={() => handleStartTask(task)}
                      style={{
                        flex: 1,
                        background: '#3b82f6',
                        color: '#fff',
                        border: 'none',
                        padding: '0.55rem',
                        borderRadius: '6px',
                        cursor: 'pointer',
                        fontWeight: 600,
                        fontSize: '0.85rem'
                      }}
                    >
                      ▶ Start Working
                    </button>
                  )}

                  {isAssignedToMe && (task.status === 'IN_PROGRESS' || task.status === 'REOPENED') && (
                    <button
                      onClick={() => handleOpenSubmitModal(task)}
                      style={{
                        flex: 1,
                        background: '#10b981',
                        color: '#fff',
                        border: 'none',
                        padding: '0.55rem',
                        borderRadius: '6px',
                        cursor: 'pointer',
                        fontWeight: 600,
                        fontSize: '0.85rem',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '0.35rem'
                      }}
                    >
                      <Check size={16} /> Submit for Review
                    </button>
                  )}

                  {/* Delegator / Admin Actions */}
                  {(isDelegatedByMe || isAdmin) && task.status === 'SUBMITTED' && (
                    <button
                      onClick={() => handleOpenVerifyModal(task)}
                      style={{
                        flex: 1,
                        background: '#f59e0b',
                        color: '#fff',
                        border: 'none',
                        padding: '0.55rem',
                        borderRadius: '6px',
                        cursor: 'pointer',
                        fontWeight: 600,
                        fontSize: '0.85rem',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '0.35rem'
                      }}
                    >
                      <Star size={16} /> Review & Approve
                    </button>
                  )}

                  {(isDelegatedByMe || isAdmin) && activeTab !== 'to_me' && !['COMPLETED', 'CANCELLED'].includes(task.status) && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleSendReminder(task)}
                        disabled={remindingTaskId === String(task.id)}
                        title="Send Nudge / Reminder to Assignee"
                        style={{
                          background: '#eff6ff',
                          border: '1px solid #bfdbfe',
                          color: '#1d4ed8',
                          padding: '0.55rem 0.65rem',
                          borderRadius: '6px',
                          cursor: remindingTaskId === String(task.id) ? 'wait' : 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          opacity: remindingTaskId === String(task.id) ? 0.6 : 1
                        }}
                      >
                        <Bell size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenEditModal(task)}
                        title="Edit / Reassign / Extend Deadline"
                        style={{
                          background: '#f8fafc',
                          border: '1px solid #cbd5e1',
                          color: '#334155',
                          padding: '0.55rem 0.65rem',
                          borderRadius: '6px',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center'
                        }}
                      >
                        <Edit3 size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenCancelModal(task)}
                        title="Cancel Task"
                        style={{
                          background: '#fef2f2',
                          border: '1px solid #fecaca',
                          color: '#dc2626',
                          padding: '0.55rem 0.65rem',
                          borderRadius: '6px',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center'
                        }}
                      >
                        <Ban size={15} />
                      </button>
                    </>
                  )}

                  {/* Timeline / Activity button */}
                  <button
                    onClick={() => handleOpenDrawer(task)}
                    style={{
                      background: 'var(--bg-secondary, #f8fafc)',
                      border: '1px solid var(--border-color, #cbd5e1)',
                      color: 'var(--text-primary, #1e293b)',
                      padding: '0.55rem 0.85rem',
                      borderRadius: '6px',
                      cursor: 'pointer',
                      fontSize: '0.85rem',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.35rem'
                    }}
                    title="Discussion & History"
                  >
                    <MessageSquare size={15} />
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
        <div style={{
          background: 'var(--card-bg, #ffffff)',
          border: '1px solid var(--border-color, #e2e8f0)',
          borderRadius: '12px',
          minWidth: 0,
          flexShrink: 0,
          overflow: 'hidden',
          boxShadow: '0 2px 6px rgba(0,0,0,0.03)'
        }}>
          <div
            ref={setTaskTableViewport}
            data-delegation-task-table
            role="region"
            aria-label="Scrollable delegation tasks"
            tabIndex={0}
            style={{ width: '100%', minWidth: 0, maxHeight: 'clamp(240px, calc(100dvh - 310px), 560px)', overflow: 'auto' }}
          >
            <MobileTableView id="Delegation/DelegationTaskModule-2" hideToggle view={viewMode}><table style={{ width: '100%', minWidth: getTaskTotalWidth(), tableLayout: 'fixed', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.85rem' }}>
              <thead style={{ position: 'sticky', top: 0, zIndex: 10, backgroundColor: 'var(--bg-surface, #f8fafc)' }}>
                <tr style={{ borderBottom: '1.5px solid #e2e8f0', color: 'var(--text-secondary, #475569)', fontSize: '0.7rem', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                  {DELEGATION_TASK_COLUMNS.map(({ key, label, align }) => (
                    <th
                      key={key}
                      scope="col"
                      style={{
                        width: taskColWidths[key],
                        padding: '0.7rem 0.6rem',
                        textAlign: align,
                        position: 'sticky',
                        top: 0,
                        zIndex: 10,
                        backgroundColor: 'var(--bg-surface, #f8fafc)',
                        boxShadow: 'inset 0 -1px 0 var(--border-light, #e2e8f0)',
                        overflow: key === 'actions' ? 'clip' : undefined,
                        boxSizing: 'border-box',
                        verticalAlign: 'middle'
                      }}
                    >
                      <span style={{ display: 'block', paddingRight: '6px', whiteSpace: 'normal', overflowWrap: 'break-word', lineHeight: 1.2 }}>{label}</span>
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
                      style={{
                        borderBottom: '1px solid #f1f5f9',
                        transition: 'background 0.15s ease',
                        background: deadlineBadge.isLate && task.status !== 'COMPLETED' ? '#fffbfb' : 'transparent'
                      }}
                      onMouseEnter={(e) => e.currentTarget.style.background = '#f8fafc'}
                      onMouseLeave={(e) => e.currentTarget.style.background = deadlineBadge.isLate && task.status !== 'COMPLETED' ? '#fffbfb' : 'transparent'}
                    >
                      {/* Delegation ID, Priority & Category */}
                      <td
                        onClick={() => handleOpenDrawer(task)}
                        style={{ width: `${taskColWidths.delegation_id}px`, padding: '0.75rem 0.6rem', boxSizing: 'border-box', verticalAlign: 'top', cursor: 'pointer' }}
                        title="Click to open task details & activity"
                      >
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', alignItems: 'flex-start' }}>
                          <span style={{ fontSize: '0.78rem', color: '#0f172a', fontFamily: 'monospace', fontWeight: 700, whiteSpace: 'nowrap' }}>
                            {task.task_code || 'PENDING-SYNC'}
                          </span>
                          <span style={{
                            background: prio.bg,
                            color: prio.color,
                            padding: '0.12rem 0.45rem',
                            borderRadius: '4px',
                            fontSize: '0.71rem',
                            fontWeight: 700,
                            whiteSpace: 'nowrap'
                          }}>
                            {prio.icon} {prio.label}
                          </span>
                          <span style={{ background: '#f1f5f9', padding: '0.15rem 0.42rem', borderRadius: '4px', color: '#475569', fontSize: '0.7rem', fontWeight: 600, display: 'inline-block', wordBreak: 'break-word', lineHeight: 1.25 }} title={catMeta.domain}>
                            {catMeta.icon} {formatDelegationCategoryLabel(task.category)}
                          </span>
                        </div>
                      </td>

                      {/* Task Name & Details */}
                      <td style={{ width: `${taskColWidths.task_details}px`, padding: '0.75rem 0.65rem', boxSizing: 'border-box', verticalAlign: 'top' }}>
                        <div
                          onClick={() => handleOpenDrawer(task)}
                          style={{ fontWeight: 600, color: '#1e293b', cursor: 'pointer', fontSize: '0.88rem', wordBreak: 'break-word', whiteSpace: 'normal', lineHeight: 1.3 }}
                          title={task.title}
                        >
                          {task.title}
                        </div>
                        {task.description ? (
                          <div style={{ fontSize: '0.74rem', color: '#64748b', whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.3, marginTop: '0.2rem' }} title={task.description}>
                            {task.description}
                          </div>
                        ) : (
                          <div style={{ fontSize: '0.72rem', color: '#94a3b8', marginTop: '0.15rem' }}>
                            No description
                          </div>
                        )}
                      </td>

                      {/* Delegated By */}
                      <td style={{ width: `${taskColWidths.delegated_by}px`, padding: '0.85rem 1rem', whiteSpace: 'normal', wordBreak: 'break-word', boxSizing: 'border-box', verticalAlign: 'top' }} title={`${task.delegated_by_name} (${task.delegated_by_email})`}>
                        <div style={{ fontWeight: 600, color: '#1e293b', wordBreak: 'break-word', lineHeight: 1.3 }}>{task.delegated_by_name}</div>
                        <div style={{ fontSize: '0.72rem', color: '#94a3b8', wordBreak: 'break-all', lineHeight: 1.3 }}>{task.delegated_by_email}</div>
                      </td>

                      {/* Assigned To */}
                      <td style={{ width: `${taskColWidths.assigned_to}px`, padding: '0.85rem 1rem', whiteSpace: 'normal', wordBreak: 'break-word', boxSizing: 'border-box', verticalAlign: 'top' }} title={`${task.assigned_to_name} (${task.assigned_to_email})`}>
                        <div style={{ fontWeight: 600, color: '#1e293b', wordBreak: 'break-word', lineHeight: 1.3 }}>{task.assigned_to_name}</div>
                        <div style={{ fontSize: '0.72rem', color: '#94a3b8', wordBreak: 'break-all', lineHeight: 1.3 }}>{task.assigned_to_email}</div>
                      </td>

                      {/* Checkpoints */}
                      <td style={{ width: `${taskColWidths.checkpoints}px`, padding: '0.85rem 1rem', textAlign: 'center', boxSizing: 'border-box', verticalAlign: 'top' }}>
                        {totalSubtasks > 0 ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', alignItems: 'center' }}>
                            <span style={{ fontSize: '0.78rem', fontWeight: 600, color: '#475569' }}>
                              {completedSubtasks}/{totalSubtasks} ({subtaskPct}%)
                            </span>
                            <div style={{ width: '80px', height: '5px', background: '#f1f5f9', borderRadius: '3px', overflow: 'hidden' }}>
                              <div style={{
                                width: `${subtaskPct}%`,
                                height: '100%',
                                background: subtaskPct === 100 ? '#10b981' : '#3b82f6',
                                borderRadius: '3px'
                              }} />
                            </div>
                          </div>
                        ) : (
                          <span style={{ color: '#94a3b8', fontSize: '0.75rem' }}>-</span>
                        )}
                      </td>

                      {/* Due Deadline */}
                      <td style={{ width: `${taskColWidths.deadline}px`, padding: '0.75rem 0.6rem', whiteSpace: 'normal', boxSizing: 'border-box', verticalAlign: 'top' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                          <span style={{
                            fontSize: '0.74rem',
                            background: deadlineBadge.bg,
                            color: deadlineBadge.color,
                            padding: '0.15rem 0.45rem',
                            borderRadius: '4px',
                            fontWeight: 700,
                            display: 'inline-block',
                            width: 'fit-content'
                          }}>
                            {deadlineBadge.text}
                          </span>
                          <span style={{ fontSize: '0.7rem', color: '#64748b', wordBreak: 'break-word' }}>
                            {formatISTDateTime(task.deadline)}
                          </span>
                        </div>
                      </td>

                      {/* Status & Rating */}
                      <td style={{ width: `${taskColWidths.status_rating}px`, padding: '0.75rem 0.5rem', textAlign: 'center', whiteSpace: 'normal', boxSizing: 'border-box', verticalAlign: 'top' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.3rem' }}>
                          <span style={{
                            fontSize: '0.72rem',
                            fontWeight: 700,
                            padding: '0.2rem 0.55rem',
                            borderRadius: '12px',
                            display: 'inline-block',
                            background: task.status === 'COMPLETED' ? '#ecfdf5' : task.status === 'SUBMITTED' ? '#fffbeb' : task.status === 'IN_PROGRESS' ? '#eff6ff' : task.status === 'REOPENED' ? '#fef2f2' : '#f8fafc',
                            color: task.status === 'COMPLETED' ? '#059669' : task.status === 'SUBMITTED' ? '#d97706' : task.status === 'IN_PROGRESS' ? '#2563eb' : task.status === 'REOPENED' ? '#dc2626' : '#64748b',
                            border: `1px solid ${task.status === 'COMPLETED' ? '#a7f3d0' : task.status === 'SUBMITTED' ? '#fde68a' : task.status === 'IN_PROGRESS' ? '#bfdbfe' : task.status === 'REOPENED' ? '#fecaca' : '#e2e8f0'}`
                          }}>
                            {task.status.replace('_', ' ')}
                          </span>
                          {task.status === 'COMPLETED' && task.rating > 0 && (
                            <span style={{ color: '#f59e0b', fontWeight: 700, fontSize: '0.78rem', whiteSpace: 'nowrap' }} title={`Rated ${task.rating}/5`}>
                              {'⭐'.repeat(task.rating)}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Actions */}
                      <td style={{ width: `${taskColWidths.actions}px`, padding: '0.75rem 0.45rem', textAlign: 'right', boxSizing: 'border-box', verticalAlign: 'top' }}>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.28rem', justifyContent: 'flex-end', alignItems: 'center' }}>
                          {/* Assignee Actions */}
                          {isAssignedToMe && task.status === 'PENDING' && (
                            <button
                              onClick={() => handleStartTask(task)}
                              style={{
                                background: '#3b82f6',
                                color: '#fff',
                                border: 'none',
                                padding: '0.35rem 0.7rem',
                                borderRadius: '6px',
                                cursor: 'pointer',
                                fontWeight: 600,
                                fontSize: '0.78rem'
                              }}
                            >
                              ▶ Start
                            </button>
                          )}

                          {isAssignedToMe && (task.status === 'IN_PROGRESS' || task.status === 'REOPENED') && (
                            <button
                              onClick={() => handleOpenSubmitModal(task)}
                              style={{
                                background: '#10b981',
                                color: '#fff',
                                border: 'none',
                                padding: '0.35rem 0.7rem',
                                borderRadius: '6px',
                                cursor: 'pointer',
                                fontWeight: 600,
                                fontSize: '0.78rem',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '0.25rem'
                              }}
                            >
                              <Check size={14} /> Submit
                            </button>
                          )}

                          {/* Delegator / Admin Actions */}
                          {(isDelegatedByMe || isAdmin) && task.status === 'SUBMITTED' && (
                            <button
                              onClick={() => handleOpenVerifyModal(task)}
                              style={{
                                background: '#f59e0b',
                                color: '#fff',
                                border: 'none',
                                padding: '0.35rem 0.7rem',
                                borderRadius: '6px',
                                cursor: 'pointer',
                                fontWeight: 600,
                                fontSize: '0.78rem',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '0.25rem'
                              }}
                            >
                              <Star size={14} /> Review
                            </button>
                          )}

                          {(isDelegatedByMe || isAdmin) && activeTab !== 'to_me' && !['COMPLETED', 'CANCELLED'].includes(task.status) && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleSendReminder(task)}
                                disabled={remindingTaskId === String(task.id)}
                                title="Send Nudge / Reminder"
                                style={{
                                  background: '#eff6ff',
                                  border: '1px solid #bfdbfe',
                                  color: '#1d4ed8',
                                  padding: '0.3rem 0.42rem',
                                  borderRadius: '6px',
                                  cursor: remindingTaskId === String(task.id) ? 'wait' : 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                  opacity: remindingTaskId === String(task.id) ? 0.6 : 1
                                }}
                              >
                                <Bell size={13} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenEditModal(task)}
                                title="Edit / Reassign / Extend Deadline"
                                style={{
                                  background: '#f8fafc',
                                  border: '1px solid #cbd5e1',
                                  color: '#334155',
                                  padding: '0.3rem 0.42rem',
                                  borderRadius: '6px',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center'
                                }}
                              >
                                <Edit3 size={13} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenCancelModal(task)}
                                title="Cancel Task"
                                style={{
                                  background: '#fef2f2',
                                  border: '1px solid #fecaca',
                                  color: '#dc2626',
                                  padding: '0.3rem 0.42rem',
                                  borderRadius: '6px',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center'
                                }}
                              >
                                <Ban size={13} />
                              </button>
                            </>
                          )}

                          {/* Details / Chat Drawer button */}
                          <button
                            onClick={() => handleOpenDrawer(task)}
                            style={{
                              background: '#f1f5f9',
                              border: '1px solid #cbd5e1',
                              color: '#334155',
                              padding: '0.3rem 0.45rem',
                              borderRadius: '6px',
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '0.25rem'
                            }}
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
            <div style={{ padding: '1.25rem 1.5rem', background: '#0f172a', color: '#ffffff', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 700 }}>
                {editingTask ? `Edit / Reassign Task (${editingTask.task_code || 'Task'})` : 'Assign New Delegation Task'}
              </h3>
              <button onClick={() => { setCreateModalOpen(false); setEditingTask(null); }} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}>
                <X size={20} />
              </button>
            </div>

            <div style={{ padding: '1.5rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '1.2rem' }}>
              {/* Assignee selection */}
              <div>
                <label style={{ fontWeight: 600, fontSize: '0.85rem', display: 'block', marginBottom: '0.35rem' }}>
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
                <label style={{ fontWeight: 600, fontSize: '0.85rem', display: 'block', marginBottom: '0.35rem' }}>
                  Task Title *
                </label>
                <input
                  type="text"
                  placeholder="e.g. Prepare Q3 GST Reconciliations & Filing"
                  value={createForm.title}
                  onChange={(e) => setCreateForm(prev => ({ ...prev, title: e.target.value }))}
                  style={{ padding: '0.6rem', borderRadius: '6px', border: '1px solid var(--border-color, #cbd5e1)', width: '100%' }}
                />
              </div>

              {/* Description / SOP */}
              <div>
                <label style={{ fontWeight: 600, fontSize: '0.85rem', display: 'block', marginBottom: '0.35rem' }}>
                  Instructions & Details
                </label>
                <textarea
                  placeholder="Provide step-by-step instructions, expectations, and deliverables..."
                  rows={3}
                  value={createForm.description}
                  onChange={(e) => setCreateForm(prev => ({ ...prev, description: e.target.value }))}
                  style={{ padding: '0.6rem', borderRadius: '6px', border: '1px solid var(--border-color, #cbd5e1)', width: '100%' }}
                />
              </div>

              {/* Priority, Category, Strict Deadline */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                <div>
                  <label style={{ fontWeight: 600, fontSize: '0.85rem', display: 'block', marginBottom: '0.35rem' }}>
                    Priority Level *
                  </label>
                  <select
                    value={createForm.priority}
                    onChange={(e) => setCreateForm(prev => ({ ...prev, priority: e.target.value }))}
                    style={{ padding: '0.6rem', borderRadius: '6px', border: '1px solid var(--border-color, #cbd5e1)', width: '100%' }}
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
                  <label style={{ fontWeight: 600, fontSize: '0.85rem', display: 'block', marginBottom: '0.35rem' }}>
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
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                <div>
                  <label style={{ fontWeight: 600, fontSize: '0.85rem', display: 'block', marginBottom: '0.35rem' }}>
                    Due Deadline Date *
                  </label>
                  <input
                    type="date"
                    value={createForm.deadlineDate}
                    onChange={(e) => setCreateForm(prev => ({ ...prev, deadlineDate: e.target.value }))}
                    style={{ padding: '0.6rem', borderRadius: '6px', border: '1px solid var(--border-color, #cbd5e1)', width: '100%' }}
                  />
                </div>

                <div>
                  <label style={{ fontWeight: 600, fontSize: '0.85rem', display: 'block', marginBottom: '0.35rem' }}>
                    Due Time (Cutoff)
                  </label>
                  <input
                    type="time"
                    value={createForm.deadlineTime}
                    onChange={(e) => setCreateForm(prev => ({ ...prev, deadlineTime: e.target.value }))}
                    style={{ padding: '0.6rem', borderRadius: '6px', border: '1px solid var(--border-color, #cbd5e1)', width: '100%' }}
                  />
                </div>
              </div>

              {/* Subtasks Builder */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                  <label style={{ fontWeight: 600, fontSize: '0.85rem' }}>
                    Milestones / Checkpoints ({createForm.subtasks.length})
                  </label>
                  <button
                    onClick={handleAddSubtaskInput}
                    style={{ background: '#f1f5f9', border: '1px solid #cbd5e1', padding: '0.25rem 0.6rem', borderRadius: '6px', cursor: 'pointer', fontSize: '0.75rem', fontWeight: 600 }}
                  >
                    + Add Step
                  </button>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  {createForm.subtasks.map((st, idx) => (
                    <div key={st.id || idx} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                      <input
                        type="text"
                        placeholder={`Milestone #${idx + 1}...`}
                        value={st.title}
                        onChange={(e) => handleSubtaskChange(idx, e.target.value)}
                        style={{ padding: '0.5rem', borderRadius: '6px', border: '1px solid #cbd5e1', flex: 1 }}
                      />
                      <button
                        onClick={() => handleRemoveSubtask(idx)}
                        style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer' }}
                      >
                        <X size={16} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Reference Attachments */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                  <label style={{ fontWeight: 600, fontSize: '0.85rem' }}>
                    Reference Files / Documents ({(createForm.attachments || []).length})
                  </label>
                  <label
                    style={{
                      background: uploadingAttachment ? '#e2e8f0' : '#eff6ff',
                      border: '1px solid #bfdbfe',
                      color: '#1d4ed8',
                      padding: '0.3rem 0.7rem',
                      borderRadius: '6px',
                      cursor: uploadingAttachment ? 'wait' : 'pointer',
                      fontSize: '0.75rem',
                      fontWeight: 600,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.35rem'
                    }}
                  >
                    <Upload size={13} /> {uploadingAttachment ? 'Uploading…' : 'Attach File (Max 8 MB)'}
                    <input
                      type="file"
                      accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt"
                      onChange={handleUploadCreateAttachment}
                      disabled={uploadingAttachment}
                      style={{ display: 'none' }}
                    />
                  </label>
                </div>
                {(createForm.attachments || []).length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                    {(createForm.attachments || []).map((att, idx) => {
                      const safeAttUrl = normalizeSafeHttpUrl(att.url);
                      return (
                        <div key={`${att.url || att.name}_${idx}`} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', padding: '0.4rem 0.65rem', borderRadius: '6px', background: '#f8fafc', border: '1px solid #e2e8f0', fontSize: '0.8rem' }}>
                          {safeAttUrl ? (
                            <a href={safeAttUrl} target="_blank" rel="noreferrer" style={{ color: '#2563eb', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '0.35rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              <Paperclip size={13} /> {att.name || 'Attachment'}
                            </a>
                          ) : (
                            <span style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                              <Paperclip size={13} /> {att.name || 'Attachment'}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRemoveCreateAttachment(idx)}
                            style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', flexShrink: 0 }}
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

            <div style={{ padding: '1rem 1.5rem', background: 'var(--bg-secondary, #f8fafc)', borderTop: '1px solid var(--border-color, #e2e8f0)', display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
              <button
                onClick={() => { setCreateModalOpen(false); setEditingTask(null); }}
                disabled={savingTask}
                style={{ background: 'none', border: '1px solid var(--border-color, #cbd5e1)', padding: '0.55rem 1.25rem', borderRadius: '8px', cursor: 'pointer', fontWeight: 600 }}
              >
                Cancel
              </button>
              <button
                onClick={handleSaveNewTask}
                disabled={savingTask || uploadingAttachment}
                style={{ background: '#3b82f6', color: '#ffffff', border: 'none', padding: '0.55rem 1.5rem', borderRadius: '8px', cursor: (savingTask || uploadingAttachment) ? 'not-allowed' : 'pointer', fontWeight: 600, opacity: (savingTask || uploadingAttachment) ? 0.65 : 1 }}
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
            maxHeight: '90vh',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            boxShadow: '0 20px 25px -5px rgba(0,0,0,0.2)'
          }}>
            <div style={{ padding: '1.25rem 1.5rem', background: '#10b981', color: '#ffffff', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700 }}>Submit Completed Task</h3>
              <button onClick={() => setSubmitModalOpen(false)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}>
                <X size={20} />
              </button>
            </div>

            <div style={{ padding: '1.5rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary, #64748b)' }}>Task Title:</span>
                <div style={{ fontWeight: 600 }}>{submittingTask.title}</div>
              </div>

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', marginBottom: '0.35rem', flexWrap: 'wrap' }}>
                  <label style={{ fontWeight: 600, fontSize: '0.85rem' }}>
                    Completion Proof / Deliverable Link or File:
                  </label>
                  <label
                    style={{
                      background: uploadingProof ? '#e2e8f0' : '#ecfdf5',
                      border: '1px solid #a7f3d0',
                      color: '#047857',
                      padding: '0.28rem 0.65rem',
                      borderRadius: '6px',
                      cursor: uploadingProof ? 'wait' : 'pointer',
                      fontSize: '0.75rem',
                      fontWeight: 600,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.35rem'
                    }}
                  >
                    <Upload size={13} /> {uploadingProof ? 'Uploading Proof…' : 'Upload File (Max 8 MB)'}
                    <input
                      type="file"
                      accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt"
                      onChange={handleUploadProofFile}
                      disabled={uploadingProof}
                      style={{ display: 'none' }}
                    />
                  </label>
                </div>
                <input
                  type="text"
                  placeholder="Paste Drive / Sheet URL or upload proof file above..."
                  value={submissionProof}
                  onChange={(e) => setSubmissionProof(e.target.value)}
                  style={{ padding: '0.55rem', borderRadius: '6px', border: '1px solid #cbd5e1', width: '100%' }}
                />
              </div>

              <div>
                <label style={{ fontWeight: 600, fontSize: '0.85rem', display: 'block', marginBottom: '0.35rem' }}>
                  Completion Summary & Notes:
                </label>
                <textarea
                  placeholder="Briefly explain work done, files prepared, or comments..."
                  rows={3}
                  value={submissionNotes}
                  onChange={(e) => setSubmissionNotes(e.target.value)}
                  style={{ padding: '0.55rem', borderRadius: '6px', border: '1px solid #cbd5e1', width: '100%' }}
                />
              </div>
            </div>

            <div style={{ padding: '1rem 1.5rem', background: 'var(--bg-secondary, #f8fafc)', borderTop: '1px solid var(--border-color, #e2e8f0)', display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
              <button
                onClick={() => setSubmitModalOpen(false)}
                disabled={submittingReview}
                style={{ background: 'none', border: '1px solid var(--border-color, #cbd5e1)', padding: '0.55rem 1.25rem', borderRadius: '8px', cursor: 'pointer', fontWeight: 600 }}
              >
                Cancel
              </button>
              <button
                onClick={handleSubmitTaskForReview}
                disabled={submittingReview || uploadingProof}
                style={{ background: '#10b981', color: '#ffffff', border: 'none', padding: '0.55rem 1.5rem', borderRadius: '8px', cursor: (submittingReview || uploadingProof) ? 'not-allowed' : 'pointer', fontWeight: 600, opacity: (submittingReview || uploadingProof) ? 0.65 : 1 }}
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
            maxWidth: '600px',
            maxHeight: '90vh',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            boxShadow: '0 20px 25px -5px rgba(0,0,0,0.2)'
          }}>
            <div style={{ padding: '1.15rem 1.5rem', background: '#1e293b', color: '#ffffff', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontSize: '0.72rem', opacity: 0.75, fontFamily: 'monospace' }}>
                  {verifyingTask.task_code || 'TASK REVIEW'}
                </div>
                <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700 }}>Review & Approve Task</h3>
              </div>
              <button onClick={() => setVerifyModalOpen(false)} disabled={reviewActionBusy} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}>
                <X size={20} />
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
                <div style={{ padding: '1.25rem 1.5rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.95rem' }}>
                  {/* Full Task Context Summary */}
                  <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '0.85rem', display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', alignItems: 'center' }}>
                      <span style={{ background: prio.bg, color: prio.color, padding: '0.15rem 0.5rem', borderRadius: '4px', fontSize: '0.72rem', fontWeight: 700 }}>
                        {prio.icon} {prio.label}
                      </span>
                      <span style={{ background: '#ffffff', border: '1px solid #e2e8f0', color: '#475569', padding: '0.15rem 0.5rem', borderRadius: '4px', fontSize: '0.72rem', fontWeight: 600 }}>
                        {catMeta.icon} {formatDelegationCategoryLabel(verifyingTask.category)}
                      </span>
                      {onTimeSubmission !== null && (
                        <span style={{
                          background: onTimeSubmission ? '#dcfce7' : '#fee2e2',
                          color: onTimeSubmission ? '#166534' : '#991b1b',
                          padding: '0.15rem 0.5rem',
                          borderRadius: '4px',
                          fontSize: '0.72rem',
                          fontWeight: 700
                        }}>
                          {onTimeSubmission ? '✓ Submitted On Time' : '⚠ Submitted Late'}
                        </span>
                      )}
                    </div>
                    <div style={{ fontWeight: 700, fontSize: '1rem', color: '#0f172a' }}>{verifyingTask.title}</div>
                    <div style={{ fontSize: '0.8rem', color: '#334155', display: 'flex', flexWrap: 'wrap', gap: '0.75rem' }}>
                      <span><strong>Assigned To:</strong> {verifyingTask.assigned_to_name}</span>
                      <span><strong>Deadline:</strong> {formatISTDateTime(verifyingTask.deadline)}</span>
                      {verifyingTask.completed_at && (
                        <span><strong>Submitted:</strong> {formatISTDateTime(verifyingTask.completed_at)}</span>
                      )}
                    </div>
                    {verifyingTask.description && (
                      <div style={{ fontSize: '0.8rem', color: '#475569', borderTop: '1px solid #e2e8f0', paddingTop: '0.4rem', marginTop: '0.15rem', whiteSpace: 'pre-wrap' }}>
                        {verifyingTask.description}
                      </div>
                    )}
                    {subtasksList.length > 0 && (
                      <div style={{ fontSize: '0.78rem', color: '#475569', borderTop: '1px solid #e2e8f0', paddingTop: '0.4rem' }}>
                        <strong>Checkpoints:</strong> {doneCheckpoints}/{subtasksList.length} completed
                      </div>
                    )}
                    {refAttachments.length > 0 && (
                      <div style={{ fontSize: '0.78rem', color: '#475569', display: 'flex', flexWrap: 'wrap', gap: '0.4rem', alignItems: 'center', paddingTop: '0.2rem' }}>
                        <strong>Reference Files:</strong>
                        {refAttachments.map((att, idx) => {
                          const url = normalizeSafeHttpUrl(att.url);
                          return url ? (
                            <a key={`${url}_${idx}`} href={url} target="_blank" rel="noreferrer" style={{ color: '#2563eb', textDecoration: 'underline' }}>
                              {att.name || `File #${idx + 1}`}
                            </a>
                          ) : null;
                        })}
                      </div>
                    )}
                  </div>

                  <div>
                    <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary, #64748b)' }}>Submitted Deliverable Proof:</span>
                    <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', padding: '0.6rem', borderRadius: '6px', fontSize: '0.85rem', wordBreak: 'break-all', marginTop: '0.2rem', color: verifyingTask.completion_proof ? 'inherit' : '#94a3b8' }}>
                      {verifyingTask.completion_proof ? (
                        safeProofUrl ? (
                          <a href={safeProofUrl} target="_blank" rel="noreferrer" style={{ color: '#2563eb', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                            <ExternalLink size={14} /> {safeProofUrl}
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
                    <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary, #64748b)' }}>Assignee Remarks:</span>
                    <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', padding: '0.6rem', borderRadius: '6px', fontSize: '0.85rem', marginTop: '0.2rem', whiteSpace: 'pre-wrap' }}>
                      {verifyingTask.completion_notes || 'No remarks provided.'}
                    </div>
                  </div>

                  {/* Star Rating selector */}
                  <div>
                    <label style={{ fontWeight: 600, fontSize: '0.85rem', display: 'block', marginBottom: '0.35rem' }}>
                      Rating (Work Quality & Speed):
                    </label>
                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                      {[1, 2, 3, 4, 5].map(star => (
                        <button
                          key={star}
                          type="button"
                          onClick={() => setRating(star)}
                          disabled={reviewActionBusy}
                          style={{
                            background: star <= rating ? '#fef3c7' : '#f1f5f9',
                            border: star <= rating ? '1px solid #f59e0b' : '1px solid #cbd5e1',
                            borderRadius: '6px',
                            padding: '0.4rem 0.75rem',
                            cursor: 'pointer',
                            fontSize: '1rem',
                            color: star <= rating ? '#d97706' : '#94a3b8'
                          }}
                        >
                          ★ {star}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label style={{ fontWeight: 600, fontSize: '0.85rem', display: 'block', marginBottom: '0.35rem' }}>
                      Feedback / Rework Instructions:
                    </label>
                    <textarea
                      placeholder="Excellent work / or specify why revision is needed (required for Request Revision)..."
                      rows={2}
                      value={feedbackRemarks}
                      onChange={(e) => setFeedbackRemarks(e.target.value)}
                      style={{ padding: '0.55rem', borderRadius: '6px', border: '1px solid #cbd5e1', width: '100%' }}
                    />
                  </div>

                  {/* Revision Deadline date & time (IST) if reopening */}
                  <div style={{ background: '#fee2e2', padding: '0.75rem', borderRadius: '8px', border: '1px solid #fca5a5' }}>
                    <span style={{ fontSize: '0.8rem', fontWeight: 600, color: '#991b1b', display: 'block', marginBottom: '0.35rem' }}>
                      If requesting revision (Reopening), select revised deadline (IST):
                    </span>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.6rem' }}>
                      <input
                        type="date"
                        aria-label="Revision deadline date"
                        value={reopenDeadlineDate}
                        onChange={(e) => setReopenDeadlineDate(e.target.value)}
                        style={{ padding: '0.45rem', borderRadius: '6px', border: '1px solid #f87171', width: '100%' }}
                      />
                      <input
                        type="time"
                        aria-label="Revision deadline time IST"
                        value={reopenDeadlineTime}
                        onChange={(e) => setReopenDeadlineTime(e.target.value)}
                        style={{ padding: '0.45rem', borderRadius: '6px', border: '1px solid #f87171', width: '100%' }}
                      />
                    </div>
                  </div>
                </div>
              );
            })()}

            <div style={{ padding: '1rem 1.5rem', background: 'var(--bg-secondary, #f8fafc)', borderTop: '1px solid var(--border-color, #e2e8f0)', display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
              <button
                onClick={handleReopenTask}
                disabled={reviewActionBusy}
                style={{ background: '#ef4444', color: '#fff', border: 'none', padding: '0.55rem 1.25rem', borderRadius: '8px', cursor: reviewActionBusy ? 'not-allowed' : 'pointer', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.35rem', opacity: reviewActionBusy ? 0.65 : 1 }}
              >
                <RotateCcw size={15} /> {reviewActionBusy ? 'Processing…' : 'Request Revision'}
              </button>
              <button
                onClick={handleApproveTask}
                disabled={reviewActionBusy}
                style={{ background: '#10b981', color: '#fff', border: 'none', padding: '0.55rem 1.5rem', borderRadius: '8px', cursor: reviewActionBusy ? 'not-allowed' : 'pointer', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.35rem', opacity: reviewActionBusy ? 0.65 : 1 }}
              >
                <Check size={16} /> {reviewActionBusy ? 'Processing…' : 'Approve & Close Task'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* DRAWER: TASK DETAILS, CHECKPOINTS & ACTIVITY LOG                          */}
      {/* ========================================================================= */}
      {currentDrawerTask && (
        <div style={{
          position: 'fixed',
          top: 0,
          right: 0,
          bottom: 0,
          width: '100%',
          maxWidth: '500px',
          background: 'var(--card-bg, #ffffff)',
          boxShadow: '-4px 0 25px rgba(0,0,0,0.15)',
          zIndex: 9999,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden'
        }}>
          {/* Drawer Header */}
          <div style={{ padding: '1.15rem 1.5rem', background: '#0f172a', color: '#ffffff', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <span style={{ fontSize: '0.75rem', opacity: 0.75, fontFamily: 'monospace' }}>{currentDrawerTask.task_code || 'TASK'}</span>
              <h3 style={{ margin: '0.1rem 0 0', fontSize: '1.08rem', fontWeight: 700 }}>Task Details & Activity</h3>
            </div>
            <button onClick={() => setDrawerTask(null)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}>
              <X size={20} />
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
              <div style={{ padding: '1rem 1.5rem', background: 'var(--bg-secondary, #f8fafc)', borderBottom: '1px solid var(--border-color, #e2e8f0)', maxHeight: '42vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', alignItems: 'center' }}>
                  <span style={{ background: prio.bg, color: prio.color, padding: '0.12rem 0.45rem', borderRadius: '4px', fontSize: '0.72rem', fontWeight: 700 }}>
                    {prio.icon} {prio.label}
                  </span>
                  <span style={{ background: '#ffffff', border: '1px solid #cbd5e1', color: '#334155', padding: '0.12rem 0.45rem', borderRadius: '4px', fontSize: '0.72rem', fontWeight: 600 }}>
                    {catMeta.icon} {currentDrawerTask.category}
                  </span>
                  <span style={{
                    padding: '0.12rem 0.5rem',
                    borderRadius: '10px',
                    fontSize: '0.7rem',
                    fontWeight: 700,
                    background: currentDrawerTask.status === 'COMPLETED' ? '#22c55e' : currentDrawerTask.status === 'SUBMITTED' ? '#f59e0b' : currentDrawerTask.status === 'IN_PROGRESS' ? '#3b82f6' : currentDrawerTask.status === 'CANCELLED' ? '#64748b' : '#94a3b8',
                    color: '#ffffff'
                  }}>
                    {(currentDrawerTask.status || 'PENDING').replace('_', ' ')}
                  </span>
                </div>

                <h4 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 700, color: '#0f172a' }}>{currentDrawerTask.title}</h4>
                <div style={{ fontSize: '0.78rem', color: '#475569', display: 'flex', flexWrap: 'wrap', gap: '0.6rem' }}>
                  <span><strong>From:</strong> {currentDrawerTask.delegated_by_name}</span>
                  <span>• <strong>To:</strong> {currentDrawerTask.assigned_to_name}</span>
                  <span>• <strong>Due:</strong> {formatISTDateTime(currentDrawerTask.deadline)}</span>
                </div>

                {currentDrawerTask.description && (
                  <div style={{ fontSize: '0.8rem', color: '#334155', background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '6px', padding: '0.55rem 0.7rem', whiteSpace: 'pre-wrap' }}>
                    {currentDrawerTask.description}
                  </div>
                )}

                {subtasksList.length > 0 && (
                  <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '6px', padding: '0.55rem 0.7rem', display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                    <div style={{ fontSize: '0.76rem', fontWeight: 700, color: '#334155', display: 'flex', justifyContent: 'space-between' }}>
                      <span>Milestones / Checkpoints</span>
                      <span>{doneCount}/{subtasksList.length}</span>
                    </div>
                    {subtasksList.map((st, idx) => (
                      <div
                        key={st.id || idx}
                        onClick={() => canToggleChecklist && handleToggleSubtaskInList(currentDrawerTask, st.id)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.45rem',
                          fontSize: '0.8rem',
                          cursor: canToggleChecklist ? 'pointer' : 'default',
                          color: st.completed ? '#64748b' : '#0f172a',
                          textDecoration: st.completed ? 'line-through' : 'none'
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(st.completed)}
                          readOnly
                          style={{ cursor: canToggleChecklist ? 'pointer' : 'default' }}
                        />
                        <span>{st.title}</span>
                      </div>
                    ))}
                  </div>
                )}

                {refAttachments.length > 0 && (
                  <div style={{ fontSize: '0.78rem', color: '#334155', display: 'flex', flexWrap: 'wrap', gap: '0.4rem', alignItems: 'center' }}>
                    <strong>Attachments:</strong>
                    {refAttachments.map((att, idx) => {
                      const url = normalizeSafeHttpUrl(att.url);
                      return url ? (
                        <a key={`${url}_${idx}`} href={url} target="_blank" rel="noreferrer" style={{ background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1d4ed8', padding: '0.15rem 0.5rem', borderRadius: '4px', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                          <Paperclip size={11} /> {att.name || `File #${idx + 1}`}
                        </a>
                      ) : null;
                    })}
                  </div>
                )}

                {currentDrawerTask.completion_proof && (
                  <div style={{ fontSize: '0.78rem', color: '#334155', wordBreak: 'break-all' }}>
                    <strong>Submitted Proof: </strong>
                    {safeProofUrl ? (
                      <a href={safeProofUrl} target="_blank" rel="noreferrer" style={{ color: '#2563eb' }}>
                        {safeProofUrl}
                      </a>
                    ) : (
                      <span>{currentDrawerTask.completion_proof}</span>
                    )}
                  </div>
                )}

                {currentDrawerTask.completion_notes && (
                  <div style={{ fontSize: '0.78rem', color: '#334155' }}>
                    <strong>Assignee Notes:</strong> {currentDrawerTask.completion_notes}
                  </div>
                )}

                {(currentDrawerTask.feedback_remarks || currentDrawerTask.rating > 0) && (
                  <div style={{ fontSize: '0.78rem', color: '#0f172a', background: '#fef3c7', border: '1px solid #fde68a', padding: '0.45rem 0.65rem', borderRadius: '6px' }}>
                    {currentDrawerTask.rating > 0 && (
                      <span style={{ marginRight: '0.4rem' }}>{'⭐'.repeat(currentDrawerTask.rating)}</span>
                    )}
                    <strong>Reviewer Feedback:</strong> {currentDrawerTask.feedback_remarks || 'Approved'}
                  </div>
                )}
              </div>
            );
          })()}

          {/* Timeline Stream */}
          <div style={{ flex: 1, padding: '1.25rem 1.5rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            {activities.length === 0 && (
              <div style={{ textAlign: 'center', color: '#94a3b8', padding: '2rem 0', fontSize: '0.85rem' }}>
                No discussion recorded yet. Post a message below.
              </div>
            )}
            {activities.map(act => (
              <div
                key={act.id}
                style={{
                  background: act.activity_type === 'COMMENT' ? 'var(--card-bg, #ffffff)' : 'var(--bg-secondary, #f8fafc)',
                  border: '1px solid var(--border-color, #e2e8f0)',
                  borderRadius: '8px',
                  padding: '0.75rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.25rem'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: 'var(--text-secondary, #64748b)' }}>
                  <span style={{ fontWeight: 600, color: 'var(--text-primary, #1e293b)' }}>{act.actor_name}</span>
                  <span>{formatISTDateTime(act.created_at)}</span>
                </div>
                <div style={{ fontSize: '0.85rem', color: 'var(--text-primary, #1e293b)' }}>
                  {act.message}
                </div>
              </div>
            ))}
          </div>

          {/* Comment Input Footer */}
          <div style={{ padding: '1rem 1.5rem', background: 'var(--card-bg, #ffffff)', borderTop: '1px solid var(--border-color, #e2e8f0)', display: 'flex', gap: '0.5rem' }}>
            <input
              type="text"
              placeholder="Type message or task update..."
              value={newComment}
              onChange={(e) => setNewComment(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSendComment()}
              style={{ flex: 1, padding: '0.6rem', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.85rem' }}
            />
            <button
              onClick={handleSendComment}
              disabled={sendingComment}
              style={{ background: '#3b82f6', color: '#fff', border: 'none', padding: '0.6rem 1rem', borderRadius: '6px', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
            >
              <Send size={16} />
            </button>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: DRILLDOWN TASKS POPUP (When clicking any count in Leaderboard)       */}
      {/* ========================================================================= */}
      {drilldownModal.open && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0,0,0,0.5)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1100,
          padding: '1.5rem',
          backdropFilter: 'blur(2px)'
        }}>
          <div style={{
            background: 'var(--card-bg, #ffffff)',
            borderRadius: '14px',
            width: '100%',
            maxWidth: '880px',
            maxHeight: '90vh',
            display: 'flex',
            flexDirection: 'column',
            boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)',
            overflow: 'hidden',
            border: '1px solid var(--border-color, #cbd5e1)'
          }}>
            {/* Header */}
            <div style={{
              padding: '1.2rem 1.5rem',
              borderBottom: '1px solid var(--border-color, #e2e8f0)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              background: '#f8fafc'
            }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700, color: 'var(--text-primary, #1e293b)' }}>
                    📋 {drilldownModal.title}
                  </h3>
                  <span style={{ background: '#3b82f6', color: '#fff', fontSize: '0.75rem', fontWeight: 700, padding: '0.15rem 0.55rem', borderRadius: '12px' }}>
                    {drilldownModal.tasks.length} {drilldownModal.tasks.length === 1 ? 'Task' : 'Tasks'}
                  </span>
                </div>
                <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: '0.2rem' }}>
                  Accountability breakdown for <strong style={{ color: '#1e293b' }}>{drilldownModal.employeeName}</strong> ({drilldownModal.employeeEmail})
                </div>
              </div>
              <button
                onClick={() => setDrilldownModal(prev => ({ ...prev, open: false }))}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b', padding: '0.35rem', borderRadius: '6px' }}
              >
                <X size={20} />
              </button>
            </div>

            {/* Quick Search Bar inside Modal */}
            <div style={{ padding: '0.75rem 1.5rem', borderBottom: '1px solid #f1f5f9', background: '#ffffff', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Search size={15} color="#94a3b8" />
              <input
                type="text"
                placeholder="Search within these tasks by code, title, category, status..."
                value={drilldownSearch}
                onChange={(e) => setDrilldownSearch(e.target.value)}
                style={{ border: 'none', outline: 'none', width: '100%', fontSize: '0.85rem' }}
              />
            </div>

            {/* Tasks List */}
            <div style={{ padding: '1rem 1.5rem', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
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
                    <div style={{ textAlign: 'center', padding: '2.5rem', color: '#94a3b8' }}>
                      <p style={{ margin: 0, fontSize: '0.9rem' }}>No delegation tasks found matching this criteria.</p>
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
                      style={{
                        background: '#ffffff',
                        border: deadlineBadge.isLate && t.status !== 'COMPLETED' ? '1.5px solid #fca5a5' : '1px solid #e2e8f0',
                        borderRadius: '10px',
                        padding: '1rem',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.6rem',
                        boxShadow: '0 1px 3px rgba(0,0,0,0.03)'
                      }}
                    >
                      {/* Top info */}
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                          <span style={{ background: prio.bg, color: prio.color, padding: '0.12rem 0.45rem', borderRadius: '4px', fontSize: '0.72rem', fontWeight: 700 }}>
                            {prio.icon} {prio.label}
                          </span>
                          <span style={{ fontSize: '0.75rem', background: '#f1f5f9', color: '#475569', padding: '0.12rem 0.45rem', borderRadius: '4px', fontWeight: 600 }} title={catMeta.domain}>
                            {catMeta.icon} {t.category}
                          </span>
                          <span style={{ fontSize: '0.75rem', fontFamily: 'monospace', color: '#94a3b8', fontWeight: 600 }}>
                            {t.task_code || 'PENDING-SYNC'}
                          </span>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                          <span style={{ fontSize: '0.72rem', background: deadlineBadge.bg, color: deadlineBadge.color, padding: '0.15rem 0.45rem', borderRadius: '4px', fontWeight: 700 }}>
                            {deadlineBadge.text}
                          </span>
                          <span style={{
                            fontSize: '0.72rem',
                            fontWeight: 700,
                            padding: '0.15rem 0.5rem',
                            borderRadius: '12px',
                            background: t.status === 'COMPLETED' ? '#ecfdf5' : t.status === 'SUBMITTED' ? '#fffbeb' : t.status === 'IN_PROGRESS' ? '#eff6ff' : '#f8fafc',
                            color: t.status === 'COMPLETED' ? '#059669' : t.status === 'SUBMITTED' ? '#d97706' : t.status === 'IN_PROGRESS' ? '#2563eb' : '#64748b',
                            border: `1px solid ${t.status === 'COMPLETED' ? '#a7f3d0' : t.status === 'SUBMITTED' ? '#fde68a' : t.status === 'IN_PROGRESS' ? '#bfdbfe' : '#e2e8f0'}`
                          }}>
                            {t.status.replace('_', ' ')}
                          </span>
                        </div>
                      </div>

                      {/* Title & Description */}
                      <div>
                        <h4 style={{ margin: '0 0 0.2rem', fontSize: '0.95rem', fontWeight: 600, color: '#1e293b' }}>
                          {t.title}
                        </h4>
                        {t.description && (
                          <p style={{ margin: 0, fontSize: '0.8rem', color: '#64748b', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                            {t.description}
                          </p>
                        )}
                      </div>

                      {/* People, Checkpoints, Rating, and Action */}
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid #f1f5f9', paddingTop: '0.5rem', fontSize: '0.78rem', color: '#64748b', flexWrap: 'wrap', gap: '0.5rem' }}>
                        <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
                          <span><strong>Delegated By:</strong> {t.delegated_by_name}</span>
                          <span><strong>Assigned To:</strong> {t.assigned_to_name}</span>
                          {totalSubtasks > 0 && <span><strong>Checkpoints:</strong> {completedSubtasks}/{totalSubtasks}</span>}
                          {t.rating > 0 && <span style={{ color: '#f59e0b', fontWeight: 700 }}>{'⭐'.repeat(t.rating)}</span>}
                        </div>

                        <button
                          onClick={() => {
                            setDrilldownModal(prev => ({ ...prev, open: false }));
                            handleOpenDrawer(t);
                          }}
                          style={{
                            background: '#eff6ff',
                            border: '1px solid #bfdbfe',
                            color: '#1d4ed8',
                            padding: '0.3rem 0.65rem',
                            borderRadius: '6px',
                            cursor: 'pointer',
                            fontWeight: 600,
                            fontSize: '0.78rem',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.3rem'
                          }}
                        >
                          <MessageSquare size={13} /> View Discussion & Details →
                        </button>
                      </div>
                    </div>
                  );
                });
              })()}
            </div>

            {/* Footer */}
            <div style={{ padding: '0.85rem 1.5rem', borderTop: '1px solid #e2e8f0', background: '#f8fafc', display: 'flex', justifyContent: 'flex-end' }}>
              <button
                onClick={() => setDrilldownModal(prev => ({ ...prev, open: false }))}
                style={{
                  background: '#ffffff',
                  border: '1px solid #cbd5e1',
                  color: '#475569',
                  padding: '0.45rem 1rem',
                  borderRadius: '6px',
                  cursor: 'pointer',
                  fontWeight: 600,
                  fontSize: '0.85rem'
                }}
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
          zIndex: 10000,
          padding: '1rem'
        }}>
          <div style={{
            background: 'var(--card-bg, #ffffff)',
            borderRadius: '14px',
            width: '100%',
            maxWidth: '460px',
            maxHeight: '90vh',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            boxShadow: '0 20px 25px -5px rgba(0,0,0,0.2)'
          }}>
            <div style={{ padding: '1.1rem 1.4rem', background: '#991b1b', color: '#ffffff', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700 }}>Cancel Delegation Task</h3>
              <button
                type="button"
                onClick={() => { setCancelModalTask(null); setCancelReason(''); }}
                disabled={Boolean(cancellingTaskId)}
                style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}
              >
                <X size={20} />
              </button>
            </div>
            <div style={{ padding: '1.25rem 1.4rem', display: 'flex', flexDirection: 'column', gap: '0.85rem', overflowY: 'auto' }}>
              <div style={{ fontSize: '0.9rem', color: '#0f172a' }}>
                Are you sure you want to cancel <strong>{cancelModalTask.task_code || ''}</strong> — <strong>{cancelModalTask.title}</strong>?
              </div>
              <div style={{ fontSize: '0.8rem', color: '#64748b' }}>
                Cancelled tasks are excluded from active and overdue counts while remaining archived in history.
              </div>
              <div>
                <label style={{ fontWeight: 600, fontSize: '0.82rem', display: 'block', marginBottom: '0.35rem' }}>
                  Cancellation Reason (optional):
                </label>
                <textarea
                  rows={2}
                  placeholder="e.g. Requirement dropped / superseded by new task..."
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  style={{ padding: '0.55rem', borderRadius: '6px', border: '1px solid #cbd5e1', width: '100%' }}
                />
              </div>
            </div>
            <div style={{ padding: '0.9rem 1.4rem', background: '#f8fafc', borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'flex-end', gap: '0.65rem' }}>
              <button
                type="button"
                onClick={() => { setCancelModalTask(null); setCancelReason(''); }}
                disabled={Boolean(cancellingTaskId)}
                style={{ background: '#ffffff', border: '1px solid #cbd5e1', color: '#475569', padding: '0.5rem 1rem', borderRadius: '8px', cursor: 'pointer', fontWeight: 600 }}
              >
                Keep Task
              </button>
              <button
                type="button"
                onClick={handleConfirmCancelTask}
                disabled={Boolean(cancellingTaskId)}
                style={{ background: '#dc2626', color: '#ffffff', border: 'none', padding: '0.5rem 1.25rem', borderRadius: '8px', cursor: cancellingTaskId ? 'wait' : 'pointer', fontWeight: 600, opacity: cancellingTaskId ? 0.65 : 1 }}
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
