'use client';
import MobileTableView, { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import CallCenterPagination, { stickyHeader } from './CallCenterPagination';
import UniversalFilterBar, { UFB_SELECT_CLASS, UFB_BTN_CLASS } from '@/components/common/UniversalFilterBar';
import { viewScope, readViewCache, writeViewCache, clearViewCache, fetchPageData, mergeEndpointLists } from './callCenterViewCache';
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Settings, Users, Phone, Loader2, RefreshCw, PhoneCall,
  PhoneOff, Clock, Activity, Shield, Wifi, WifiOff,
  CheckCircle, XCircle, AlertCircle, BarChart2, Download,
  Play, Pause,
  UserPlus, Edit2, Trash2, ChevronRight, ChevronDown, Server, Radio,
  PhoneIncoming, PhoneOutgoing, ArrowRight, Eye, Filter,
  Calendar, Search, ToggleLeft, ToggleRight, Save, Bell, FileSpreadsheet,
  Plus, X, Key, KeyRound, ShieldCheck, Cpu, Copy, Building2, Globe, EyeOff, ExternalLink
} from 'lucide-react';
import { addCallAgentAdmin, updateCallAgentAdmin, saveCallAgentCallerIdAdmin, setCallAgentAuthorizationAdmin } from '@/app/actions/team';
import { PremiumProgressLoader } from '../PremiumProgressLoader';
import { filterVisibleSubTabs, getSubItemPermissions } from '@/utils/permissionUtils';
import { useTableColumnResize, ColumnResizer } from '@/utils/tableColumnResize';
import DateRangePicker, { computeDateRange } from '@/components/common/DateRangePicker';
import { ExecutiveKpiCard } from '@/components/common/ExecutiveKpiCard';
import { ExportSplitButton, useDataPowers } from '@/components/common/TableDataActions';
import { downloadCsvRows } from '@/utils/excelTemplateBuilder';
import { crmConfirm, crmPrompt } from '@/components/common/GlobalAlertDialog';

const getCrmDefaultPageSize = () => {
  if (typeof window !== 'undefined') {
    try {
      const s = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}');
      if (s.defaultPageSize) return s.defaultPageSize === 'All' ? 100000 : parseInt(s.defaultPageSize, 10) || 15;
    } catch {}
  }
  return 15;
};

const CALL_ADMIN_DB_DEFAULT_COL_WIDTHS = {
  time: 170,
  call_uuid: 130,
  agent: 140,
  customer: 140,
  direction: 110,
  status: 110,
  start_time: 160,
  answer_time: 160,
  end_time: 160,
  ringing: 110,
  talk: 110,
  recording: 110,
  room: 130
};

const CALL_ADMIN_DB_MIN_COL_WIDTHS = {
  time: 120,
  call_uuid: 80,
  agent: 90,
  customer: 100,
  direction: 80,
  status: 80,
  start_time: 110,
  answer_time: 110,
  end_time: 110,
  ringing: 80,
  talk: 80,
  recording: 80,
  room: 80
};

const CALL_ADMIN_PLIVO_DEFAULT_COL_WIDTHS = {
  time: 170,
  call_uuid: 320,
  from: 140,
  to: 160,
  direction: 110,
  duration: 110,
  hangup: 160,
  cost: 110
};

const CALL_ADMIN_PLIVO_MIN_COL_WIDTHS = {
  time: 120,
  call_uuid: 110,
  from: 100,
  to: 100,
  direction: 80,
  duration: 80,
  hangup: 100,
  cost: 80
};

const AGENT_COLUMNS = [
  { key: 'agent', label: 'Agent', width: 216, min: 130, share: 0.4 },
  { key: 'calling_mode', label: 'Calling Mode', width: 156, min: 120, share: 0.1 },
  { key: 'sip_endpoint', label: 'SIP Endpoint', width: 192, min: 140, share: 0.3 },
  { key: 'assigned_caller_id', label: 'Outgoing Caller ID', width: 188, min: 150, share: 0.2 },
  { key: 'password_set', label: 'Password', width: 104, min: 90 },
  { key: 'status', label: 'Status', width: 104, min: 96 },
  { key: 'actions', label: 'Actions', width: 120, min: 120 }
];
const CALL_ADMIN_AGENTS_DEFAULT_COL_WIDTHS = Object.fromEntries(AGENT_COLUMNS.map(c => [c.key, c.width]));
const CALL_ADMIN_AGENTS_MIN_COL_WIDTHS = Object.fromEntries(AGENT_COLUMNS.map(c => [c.key, c.min]));
const AGENT_BASE_WIDTH = AGENT_COLUMNS.reduce((total, col) => total + col.width, 0);

const CALL_ADMIN_ENDPOINTS_DEFAULT_COL_WIDTHS = {
  alias: 180,
  username: 200,
  sip_uri: 260,
  password: 180,
  app_linked: 130,
  status: 130
};

const CALL_ADMIN_ENDPOINTS_MIN_COL_WIDTHS = {
  alias: 120,
  username: 130,
  sip_uri: 160,
  password: 130,
  app_linked: 90,
  status: 90
};

const CALL_ADMIN_TELEPHONY_DEFAULT_COL_WIDTHS = {
  tenant: 200,
  status: 100,
  mode: 130,
  wallet: 165,
  auth_id: 170,
  auth_token: 130,
  caller_id: 150,
  default_forward: 150,
  seats: 150,
  actions: 170
};

const CALL_ADMIN_TELEPHONY_MIN_COL_WIDTHS = {
  tenant: 130,
  status: 75,
  mode: 90,
  wallet: 140,
  auth_id: 110,
  auth_token: 90,
  caller_id: 110,
  default_forward: 110,
  seats: 110,
  actions: 140
};

// ─── Helpers ────────────────────────────────────────────────
const TABS = [
  { id: 'agents',    label: 'Agents & Endpoints', icon: Users },
  { id: 'endpoints', label: 'SIP Endpoints',       icon: Server },
  { id: 'telephony', label: 'Telephony & Seats',   icon: KeyRound },
  { id: 'calllogs',  label: 'Call Logs',           icon: PhoneCall },
  { id: 'monitor',   label: 'Live Monitor',         icon: Activity },
  { id: 'settings',  label: 'Routing & Rules',      icon: Settings },
];

const statusBadge = (status) => {
  const map = {
    available:   { cls: 'bg-[var(--spc-view-success-bg)] text-[var(--spc-view-success)]', label: 'Available' },
    offline:     { cls: 'bg-view-raised text-view-muted', label: 'Offline' },
    busy:        { cls: 'bg-[var(--spc-view-warning-bg)] text-[var(--spc-view-warning)]', label: 'Busy' },
    on_call:     { cls: 'bg-[var(--spc-view-info-bg)] text-[var(--spc-view-info)]', label: 'On Call' },
  };
  const s = map[status] || map.offline;
  return (
    <span className={`inline-block rounded-full px-[0.65rem] py-[0.2rem] text-[0.75rem] font-semibold ${s.cls}`}>{s.label}</span>
  );
};

const sipBadge = (reg) => reg === 'true'
  ? <span className="flex items-center gap-[0.3rem] text-[0.8rem] font-semibold text-[var(--spc-view-success)]"><Wifi size={13}/>Registered</span>
  : <span className="flex items-center gap-[0.3rem] text-[0.8rem] font-semibold text-[var(--spc-view-danger)]"><WifiOff size={13}/>Not Registered</span>;

const directionBadge = (dir) => dir === 'inbound'
  ? <span className="flex items-center gap-[0.25rem] text-[0.78rem] font-semibold text-[var(--spc-view-violet)]"><PhoneIncoming size={12}/>Inbound</span>
  : <span className="flex items-center gap-[0.25rem] text-[0.78rem] font-semibold text-[var(--spc-view-info)]"><PhoneOutgoing size={12}/>Outbound</span>;

const callStatusBadge = (s) => {
  const map = {
    initiated:  'bg-[var(--spc-view-info-bg)] text-[var(--spc-view-info)]',
    answered:   'bg-[var(--spc-view-success-bg)] text-[var(--spc-view-success)]',
    completed:  'bg-[var(--spc-view-success-bg)] text-[var(--spc-view-success)]',
    failed:     'bg-[var(--spc-view-danger-bg)] text-[var(--spc-view-danger)]',
    missed:     'bg-[var(--spc-view-warning-bg)] text-[var(--spc-view-warning)]',
    ringing:    'bg-[var(--spc-view-violet-bg)] text-[var(--spc-view-violet)]',
  };
  const cls = map[s] || 'bg-view-raised text-view-muted';
  return <span className={`inline-block rounded-full px-[0.55rem] py-[0.15rem] text-[0.73rem] font-semibold ${cls}`}>{s}</span>;
};

// Strict IST Date Formatter
const fmtDate = (d) => {
  if (!d) return '—';
  try {
    const date = new Date(d);
    if (isNaN(date.getTime())) return '—';
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true
    }).format(date).replace(',', '');
  } catch (e) {
    return '—';
  }
};

const fmtDur  = (s) => {
  if (!s && s !== 0) return '—';
  const m = Math.floor(s/60), sec = s%60;
  return `${m}:${String(sec).padStart(2,'0')}`;
};

// Strict IST Date Boundaries Calculator for API Filters (Compatible with DateRangePicker)
const getISTDateRange = (preset, customStart, customEnd) => {
  if (preset === 'all') return { startDate: '', endDate: '' };

  let s = customStart;
  let e = customEnd;

  if (!s || !e) {
    const range = computeDateRange(preset, customStart, customEnd);
    s = range.startDate;
    e = range.endDate;
  }

  if (s && e) {
    return {
      startDate: `${s}T00:00:00+05:30`,
      endDate: `${e}T23:59:59+05:30`
    };
  }

  return { startDate: '', endDate: '' };
};

// ─── Sub-components ─────────────────────────────────────────
function getCallAdminStyles() {
  const css = require('./CallAdminAgents.module.css');
  return css.default ?? css;
}

// ── Tab: Agents ──────────────────────────────────────────────
function TabAgents({ agents, endpoints, endpointsReady = true, users, onRefresh, onAgentChange, updateCallAgentAdmin, addCallAgentAdmin, userCompany = '', tenantId = null, defaultCallerId = '', seatQuota = null }) {
  const styles = getCallAdminStyles();
  const [agentView, setAgentView] = useTableViewPreference('CallCenter/CallAdminModule-1');
  const [saving, setSaving] = useState({});
  const [rowFeedback, setRowFeedback] = useState({});
  const [callerIdDrafts, setCallerIdDrafts] = useState({});
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(getCrmDefaultPageSize);
  const [agentSearch, setAgentSearch] = useState('');
  const [selectedUserId, setSelectedUserId] = useState('');
  const [userSearch, setUserSearch] = useState('');
  const [userPickerOpen, setUserPickerOpen] = useState(false);
  const [highlightedUserIndex, setHighlightedUserIndex] = useState(-1);
  const userPickerRef = useRef(null);
  const userInputRef = useRef(null);
  const [adding, setAdding] = useState(false);
  const [workspaceNumbers, setWorkspaceNumbers] = useState([]);
  const employeeAgents = useMemo(() => agents.filter(agent => agent.user_id && agent.is_active !== false && !String(agent.plivo_username || '').startsWith('system_')), [agents]);
  const assignedUserIds = useMemo(() => new Set(employeeAgents.filter(agent => agent.is_active !== false).map(a => a.user_id)), [employeeAgents]);
  const activeUsers = useMemo(() => users.filter(u => {
    // Employee status and login approval are separate settings in User Management.
    const status = String(u.emp_status || u.module_access?.emp_status || 'Active').trim().toLowerCase();
    return u.user_id && status === 'active' && String(u.role || '').trim().toLowerCase() !== 'customer';
  }).sort((a, b) => String(a.emp_name || a.email || '').localeCompare(String(b.emp_name || b.email || ''), 'en-IN')), [users]);
  const unassigned = useMemo(() => activeUsers.filter(u => !assignedUserIds.has(u.user_id)), [activeUsers, assignedUserIds]);
  const selectedUser = unassigned.find(u => u.user_id === selectedUserId);
  const filteredUsers = useMemo(() => {
    const terms = userSearch.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return activeUsers;
    return activeUsers.filter(u => {
      const searchable = [u.emp_name, u.emp_id, u.emp_code, u.email, u.emp_official_mail_id,
        u.emp_department, u.emp_designation, u.company, u.work_location_name, u.work_location_type]
        .map(value => String(value ?? '').toLowerCase()).join(' ');
      return terms.every(term => searchable.includes(term));
    });
  }, [activeUsers, userSearch]);
  const userMap = new Map((users || []).map(u => [u.user_id, u]));
  const getAgentLabel = agent => {
    const user = userMap.get(agent.user_id);
    if (!user) return agent.display_name || 'Employee';
    const name = user.emp_name || user.email || 'Employee';
    const id = user.emp_id || user.emp_code;
    return id && !String(name).includes(String(id)) ? `${name} - ${id}` : name;
  };
  const getCallerId = agent => Object.hasOwn(agent, 'outgoing_caller_id')
    ? (agent.outgoing_caller_id || '')
    : (/^\+?[0-9]{8,15}$/.test(String(agent.agent_code || '').trim()) ? String(agent.agent_code).trim() : '');
  const filteredAgents = useMemo(() => {
    const terms = agentSearch.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return employeeAgents;
    const members = new Map(users.map(user => [user.user_id, user]));
    return employeeAgents.filter(agent => {
      const user = members.get(agent.user_id) || {};
      const endpoint = endpoints.find(ep => [ep.endpoint_key, ep.endpoint_id].includes(agent.plivo_endpoint_key));
      const callerId = Object.hasOwn(agent, 'outgoing_caller_id') ? agent.outgoing_caller_id : agent.agent_code;
      const text = [members.has(agent.user_id) ? (user.emp_name || user.email) : agent.display_name, agent.mobile_number, agent.plivo_username, agent.plivo_sip_uri,
        endpoint?.alias, callerId, !callerId ? defaultCallerId : '', agent.default_calling_mode, agent.status,
        agent.is_active === false ? 'revoked unauthorized' : 'authorized', user.emp_name, user.emp_id, user.emp_code,
        user.email, user.emp_official_mail_id, user.emp_department, user.company, user.work_location_name, user.work_location_type]
        .map(value => String(value ?? '').toLowerCase()).join(' ');
      return terms.every(term => text.includes(term));
    });
  }, [agentSearch, employeeAgents, users, endpoints, defaultCallerId]);

  const safePage = Math.min(page, Math.max(0, Math.ceil(filteredAgents.length / pageSize) - 1));
  const pageAgents = filteredAgents.slice(safePage * pageSize, (safePage + 1) * pageSize);

  const getUserLabel = (user) => {
    const name = user.emp_name || user.email || user.emp_official_mail_id || 'Employee';
    const employeeId = user.emp_id || user.emp_code;
    return employeeId && !String(name).includes(String(employeeId)) ? `${name} • #${employeeId}` : name;
  };

  const selectUser = (user) => {
    if (adding || assignedUserIds.has(user.user_id)) return;
    setSelectedUserId(user.user_id);
    setUserSearch('');
    setUserPickerOpen(false);
    setHighlightedUserIndex(-1);
  };

  const handleUserPickerKeyDown = (event) => {
    if (event.key === 'Escape' || event.key === 'Tab') {
      if (event.key === 'Escape') event.preventDefault();
      setUserPickerOpen(false);
      setHighlightedUserIndex(-1);
      return;
    }
    if (!userPickerOpen && selectedUser && !event.ctrlKey && !event.metaKey && !event.altKey
      && (event.key.length === 1 || event.key === 'Backspace' || event.key === 'Delete')) {
      event.preventDefault();
      setSelectedUserId('');
      setUserSearch(event.key.length === 1 ? event.key : '');
      setUserPickerOpen(true);
      setHighlightedUserIndex(-1);
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setUserPickerOpen(true);
      const selectableIndexes = filteredUsers.reduce((indexes, user, index) => {
        if (!assignedUserIds.has(user.user_id)) indexes.push(index);
        return indexes;
      }, []);
      if (!selectableIndexes.length) return;
      const current = selectableIndexes.indexOf(highlightedUserIndex);
      const next = event.key === 'ArrowDown'
        ? (current + 1) % selectableIndexes.length
        : (current <= 0 ? selectableIndexes.length - 1 : current - 1);
      setHighlightedUserIndex(selectableIndexes[next]);
    } else if (event.key === 'Enter' && userPickerOpen) {
      event.preventDefault();
      const index = highlightedUserIndex >= 0
        ? highlightedUserIndex
        : filteredUsers.findIndex(user => !assignedUserIds.has(user.user_id));
      if (filteredUsers[index]) selectUser(filteredUsers[index]);
    }
  };

  useEffect(() => {
    const closeOnOutsideClick = (event) => {
      if (userPickerRef.current && !userPickerRef.current.contains(event.target)) {
        setUserPickerOpen(false);
        setHighlightedUserIndex(-1);
      }
    };
    document.addEventListener('pointerdown', closeOnOutsideClick);
    return () => document.removeEventListener('pointerdown', closeOnOutsideClick);
  }, []);

  useEffect(() => {
    if (userPickerOpen && highlightedUserIndex >= 0) {
      document.getElementById(`calladmin-agent-option-${highlightedUserIndex}`)?.scrollIntoView({ block: 'nearest' });
    }
  }, [userPickerOpen, highlightedUserIndex]);

  // Load rented phone numbers for the workspace
  useEffect(() => {
    let isMounted = true;
    async function fetchNumbers() {
      try {
        const q = new URLSearchParams();
        if (userCompany) q.set('company', userCompany);
        if (tenantId) q.set('tenant_id', tenantId);
        const res = await fetch(`/api/plivo/admin/numbers?${q.toString()}`);
        if (res.ok) {
          const data = await res.json();
          if (isMounted && data.success && Array.isArray(data.numbers)) {
            setWorkspaceNumbers(data.numbers);
          }
        }
      } catch (_) {}
    }
    fetchNumbers();
    return () => { isMounted = false; };
  }, [userCompany, tenantId]);

  // Column Resizing Hook (Lead Data Pattern)
  const {
    colWidths,
    resizingCol,
    handleResizeStart,
    resetColWidth
  } = useTableColumnResize(
    'calladmin_agents_col_widths_v2',
    CALL_ADMIN_AGENTS_DEFAULT_COL_WIDTHS,
    CALL_ADMIN_AGENTS_MIN_COL_WIDTHS
  );
  // Keep saved widths as the resize baseline. Only the data columns share spare room.
  const widths = AGENT_COLUMNS.map(col => Math.max(col.min, Number(colWidths[col.key]) || col.width));
  const tableMinWidth = widths.reduce((total, width) => total + width, 0);

  const handleAdd = async () => {
    if (adding || !selectedUser) return;
    if (seatQuota && !seatQuota.canAdd) {
      alert(`Calling seat limit reached (${seatQuota.used}/${seatQuota.total}). Please increase calling seat allocation in Settings before adding more agents.`);
      return;
    }
    setAdding(true);
    setUserPickerOpen(false);
    try {
      const res = await addCallAgentAdmin(selectedUser.user_id, selectedUser.emp_name || selectedUser.email || 'Agent', userCompany);
      if (!res?.success) alert('Failed: ' + (res?.error || 'Could not authorize this user. Please try again.'));
      else {
        setSelectedUserId('');
        setUserSearch('');
        await onRefresh();
      }
    } catch (error) {
      console.error('Failed to authorize call center user:', error);
      alert('Could not authorize this user. Please try again.');
    } finally {
      setAdding(false);
    }
  };

  const saveAgentChange = async (agentId, action, successMessage) => {
    if (saving[agentId]) return;
    setSaving(previous => ({ ...previous, [agentId]: true }));
    setRowFeedback(previous => ({ ...previous, [agentId]: null }));
    try {
      const result = await action();
      if (!result?.success) throw new Error(result?.error || 'The change could not be saved.');
      await onRefresh();
      setRowFeedback(previous => ({ ...previous, [agentId]: { success: true, text: successMessage } }));
    } catch (error) {
      setRowFeedback(previous => ({ ...previous, [agentId]: { success: false, text: error.message || 'The change could not be saved.' } }));
    } finally {
      setSaving(previous => ({ ...previous, [agentId]: false }));
    }
  };

  const handleUpdate = (agentId, field, value) => saveAgentChange(agentId,
    () => updateCallAgentAdmin(agentId, { [field]: value }), 'Saved');

  const handleCallerId = async (agentId, value) => {
    if (saving[agentId]) return;
    setCallerIdDrafts(previous => ({ ...previous, [agentId]: value }));
    await saveAgentChange(agentId, () => saveCallAgentCallerIdAdmin(agentId, value || null), 'Caller ID saved');
    setCallerIdDrafts(previous => {
      const next = { ...previous };
      delete next[agentId];
      return next;
    });
  };

  const handleAuthorization = async (agent) => {
    if (saving[agent.id]) return;
    if (!(await crmConfirm(`Unauthorize ${getAgentLabel(agent)} from the call center? Call history and SIP settings will be kept.`))) return;
    setSaving(previous => ({ ...previous, [agent.id]: true }));
    try {
      const result = await setCallAgentAuthorizationAdmin(agent.id, false);
      if (!result?.success) throw new Error(result?.error || 'Could not unauthorize this employee.');
      onAgentChange?.(agent.id, { is_active: false, status: 'offline' });
      if (!onAgentChange) await onRefresh();
      setPage(0);
    } catch (error) {
      setRowFeedback(previous => ({ ...previous, [agent.id]: { success: false, text: error.message } }));
    } finally { setSaving(previous => ({ ...previous, [agent.id]: false })); }
  };

  const handleEndpoint = async (agentId, endpointKey) => {
    const ep = endpoints.find(e => e.endpoint_id === endpointKey || e.endpoint_key === endpointKey);
    await saveAgentChange(agentId, () => updateCallAgentAdmin(agentId, {
      plivo_endpoint_key: endpointKey || null,
      plivo_username:     ep?.username || null,
      plivo_sip_uri:      ep?.sip_uri  || null,
      plivo_password:     ep?.password || null,
    }), 'Endpoint saved');
  };

  const handleSetPassword = async (agentId) => {
    const newPassword = await crmPrompt("Enter the SIP password for this endpoint:");
    if (!newPassword) return;

    await saveAgentChange(agentId, () => updateCallAgentAdmin(agentId, { plivo_password: newPassword }), 'Password saved');
  };

  return (
    <div className={styles.panel}>
      <div className={styles.addBar}>
        <div className={styles.intro}>
          <label htmlFor="calladmin-agent-select" className={styles.title}>
            <UserPlus size={17} aria-hidden="true" /> Add agent
          </label>
          <div id="calladmin-agent-counts" role="status" className={styles.counts}>
            {activeUsers.length} active employees · {unassigned.length} available · {activeUsers.length - unassigned.length} authorized
            {userSearch.trim() && ` · ${filteredUsers.length} matching`}
          </div>
        </div>
        <div className={styles.addControls}>
          <div
            ref={userPickerRef}
            onBlur={event => {
              if (!event.currentTarget.contains(event.relatedTarget)) {
                setUserPickerOpen(false);
                setHighlightedUserIndex(-1);
              }
            }}
            className={styles.picker}
          >
            <div className={styles.field}>
              <Search size={16} aria-hidden="true" />
              <input
                ref={userInputRef}
                id="calladmin-agent-select"
                type="text"
                role="combobox"
                autoComplete="off"
                className="border-0"
                value={selectedUser && !userPickerOpen ? getUserLabel(selectedUser) : userSearch}
                onFocus={() => setUserPickerOpen(true)}
                onClick={() => setUserPickerOpen(true)}
                onChange={event => {
                  setUserSearch(event.target.value);
                  setSelectedUserId('');
                  setHighlightedUserIndex(-1);
                  setUserPickerOpen(true);
                }}
                onKeyDown={handleUserPickerKeyDown}
                placeholder="Search and select employee…"
                disabled={adding}
                aria-autocomplete="list"
                aria-expanded={userPickerOpen}
                aria-controls={userPickerOpen ? 'calladmin-agent-options' : undefined}
                aria-activedescendant={userPickerOpen && highlightedUserIndex >= 0 ? `calladmin-agent-option-${highlightedUserIndex}` : undefined}
                aria-describedby="calladmin-agent-counts"
              />
              <button
                type="button"
                disabled={adding}
                aria-label={userPickerOpen ? 'Hide employee list' : 'Show employee list'}
                onMouseDown={event => event.preventDefault()}
                onClick={() => {
                  if (userPickerOpen) setUserPickerOpen(false);
                  else {
                    setUserPickerOpen(true);
                    userInputRef.current?.focus();
                  }
                  setHighlightedUserIndex(-1);
                }}
                className={`flex items-center rounded border-0 bg-transparent p-[0.4rem] text-view-muted hover:bg-view-raised ${adding ? 'cursor-not-allowed' : 'cursor-pointer'}`}
              >
                <ChevronDown size={18} aria-hidden="true" className={`transition-transform ${userPickerOpen ? 'rotate-180' : 'rotate-0'}`} />
              </button>
            </div>
            {userPickerOpen && (
              <div
                id="calladmin-agent-options"
                role="listbox"
                aria-label="Active employees"
                className={styles.options}
              >
                {filteredUsers.length === 0 && (
                  <div role="status" className="p-4 text-[0.85rem] text-view-muted">
                    No matching active employees. Try another name, employee ID or email.
                  </div>
                )}
                {filteredUsers.map((user, index) => {
                  const alreadyAuthorized = assignedUserIds.has(user.user_id);
                  return (
                    <div
                      key={user.user_id}
                      id={`calladmin-agent-option-${index}`}
                      role="option"
                      aria-selected={selectedUserId === user.user_id}
                      aria-disabled={alreadyAuthorized}
                      onMouseDown={event => event.preventDefault()}
                      onMouseEnter={() => setHighlightedUserIndex(alreadyAuthorized ? -1 : index)}
                      onClick={() => selectUser(user)}
                      className={`border-0 border-b border-solid border-view-border px-[0.85rem] py-[0.65rem] transition-colors ${alreadyAuthorized ? 'cursor-not-allowed text-view-muted' : 'cursor-pointer text-view-text'} ${highlightedUserIndex === index ? 'bg-[var(--spc-view-info-bg)]' : 'bg-view-surface hover:bg-view-canvas'}`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[0.88rem] font-semibold">
                        <span>{getUserLabel(user)}</span>
                        {alreadyAuthorized && <span className="text-[0.72rem] font-medium">Already Authorized</span>}
                      </div>
                      <div className="mt-[0.2rem] text-[0.76rem] [overflow-wrap:anywhere]">
                        {[user.email || user.emp_official_mail_id, user.emp_department || 'General', user.company, user.work_location_name || user.work_location_type || 'Headquarter'].filter(Boolean).join(' • ')}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={handleAdd}
            disabled={adding || !selectedUser || (seatQuota && !seatQuota.canAdd)}
            className={`${styles.authorize} border-0`}
          >
            {adding ? <Loader2 size={16} className="spin" /> : <UserPlus size={16} />}
            Authorize
          </button>
        </div>
        {seatQuota && (
          <div className={`${styles.seats} tabular-nums`} data-full={!seatQuota.canAdd} title="Calling seats used across HQ and branches">
            <Users size={15} aria-hidden="true" />
            <span>Seats used <strong>{seatQuota.used} / {seatQuota.total}</strong></span>
          </div>
        )}
        {seatQuota && !seatQuota.canAdd && (
          <p className={`${styles.warning} m-0`}>Calling seat limit reached. Increase the quota in Settings to add agents.</p>
        )}
        {activeUsers.length > 0 && unassigned.length === 0 && (!seatQuota || seatQuota.canAdd) && (
          <p className={`${styles.counts} m-0`}>All active employees are already authorized in the call center.</p>
        )}
      </div>

      <div data-call-toolbar="agents">
        <UniversalFilterBar
          variant="embedded"
          searchValue={agentSearch}
          onSearchChange={val => { setAgentSearch(val); setPage(0); }}
          searchPlaceholder="Search agents, ID, email, SIP or caller ID"
          searchAriaLabel="Search call agents"
          actions={
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-view-muted whitespace-nowrap">
              <Phone size={14} aria-hidden="true" /> Call Agents
              <span className={`${styles.count} tabular-nums`}>{filteredAgents.length}{agentSearch.trim() ? ` / ${employeeAgents.length}` : ''}</span>
            </span>
          }
          viewToggle={<TableViewToggle view={agentView} onChange={setAgentView} style={{ marginLeft: 0, height: 36, boxSizing: 'border-box' }} />}
        />
      </div>
      <div id="calladmin-agents-scroll" role="region" aria-label="Call agents table" tabIndex={0} className={styles.viewport}>
        <MobileTableView id="CallCenter/CallAdminModule-1" view={agentView} hideToggle={true}>
          <table data-column-resize-managed="true" className={styles.table}
            style={{ '--extra': `max(0px, 100cqi - ${AGENT_BASE_WIDTH}px)`, minWidth: `calc(${tableMinWidth}px + var(--extra))` }}>
            <thead style={stickyHeader}>
              <tr>
                {AGENT_COLUMNS.map(({ key, label, min, share }, index) => {
                  const last = index === AGENT_COLUMNS.length - 1;
                  const width = share ? `calc(${widths[index]}px + var(--extra) * ${share})` : widths[index];
                  return (
                    <th key={key} scope="col" style={{ ...stickyHeader, minWidth: min, width: last ? undefined : width }}>
                      {label}
                      {!last && <ColumnResizer colKey={key} isResizing={resizingCol === key} onResizeStart={handleResizeStart} onReset={resetColWidth} />}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {pageAgents.map((agent, i) => {
                const u = userMap.get(agent.user_id);
                const selectedEndpoint = endpoints.find(ep => [ep.endpoint_id, ep.endpoint_key].filter(Boolean).map(String).includes(String(agent.plivo_endpoint_key))
                  || (agent.plivo_username && String(ep.username || '').toLowerCase() === String(agent.plivo_username).toLowerCase()));
                const loc = u?.work_location_name || u?.work_location_type || 'Headquarter';
                const dept = u?.emp_department || '';
                return (
                  <tr key={agent.id || `agent-${i}`}>
                  <td title={getAgentLabel(agent)}>
                    <div className={styles.name}>{getAgentLabel(agent)}</div>
                    <div className={styles.meta}>
                      {agent.mobile_number && <span>{agent.mobile_number}</span>}
                      {dept && <span>{dept}</span>}
                      <span><Building2 size={12} aria-hidden="true" /> {loc}</span>
                    </div>
                  </td>
                  <td>
                    <select
                      aria-label={`Calling mode for ${getAgentLabel(agent)}`}
                      value={agent.default_calling_mode || 'browser_webrtc'}
                      disabled={saving[agent.id] || agent.is_active === false}
                      onChange={e => handleUpdate(agent.id, 'default_calling_mode', e.target.value)}
                      className={`${styles.select} border border-solid border-view-border`}
                    >
                      <option value="browser_webrtc">Browser WebRTC</option>
                      <option value="mobile">Mobile Number</option>
                      <option value="external_softphone">External Softphone</option>
                    </select>
                  </td>
                  <td>
                    <select
                      aria-label={`SIP endpoint for ${getAgentLabel(agent)}`}
                      value={selectedEndpoint?.endpoint_id || selectedEndpoint?.endpoint_key || agent.plivo_endpoint_key || ''}
                      disabled={!endpointsReady || saving[agent.id] || agent.is_active === false}
                      onChange={e => handleEndpoint(agent.id, e.target.value)}
                      className={`${styles.select} border border-solid border-view-border`}
                    >
                      <option value="">No endpoint</option>
                      {endpoints.map((ep, epIdx) => {
                        const epKey = ep.endpoint_id || ep.endpoint_key || `ep-${epIdx}`;
                        return <option key={epKey} value={epKey}>{ep.alias || ep.username || epKey}</option>;
                      })}
                    </select>
                    {agent.plivo_sip_uri && (
                      <div className={styles.uri} title={agent.plivo_sip_uri}>
                        {agent.plivo_sip_uri}
                      </div>
                    )}
                  </td>
                  <td>
                    <select
                      aria-label={`Outgoing caller ID for ${getAgentLabel(agent)}`}
                      value={Object.hasOwn(callerIdDrafts, agent.id) ? callerIdDrafts[agent.id] : getCallerId(agent)}
                      disabled={saving[agent.id] || agent.is_active === false}
                      onChange={e => handleCallerId(agent.id, e.target.value)}
                      className={`${styles.select} border border-solid border-view-border`}
                      title="Select specific Outgoing Caller ID for this agent"
                    >
                      <option value="">Default ({defaultCallerId || '+918035340622'})</option>
                      {getCallerId(agent) && !workspaceNumbers.some(number => number.number === getCallerId(agent)) && (
                        <option value={getCallerId(agent)}>{getCallerId(agent)} (Saved caller ID)</option>
                      )}
                      {workspaceNumbers.map(n => (
                        <option key={n.number} value={n.number}>
                          {n.number} {n.alias ? `(${n.alias})` : ''}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <div className="flex items-center gap-2">
                      {(agent.plivo_password || agent.has_password)
                        ? <CheckCircle size={16} color="var(--spc-view-success)" aria-label="Password set" />
                        : <XCircle size={16} color="var(--spc-view-danger)" aria-label="Password missing" />}
                      <button
                        onClick={() => handleSetPassword(agent.id)}
                        disabled={saving[agent.id] || agent.is_active === false}
                        className={`${styles.edit} border border-solid border-view-border`}
                        title="Manually set or update SIP Password"
                      >
                        Edit
                      </button>
                    </div>
                  </td>
                  <td>
                    {agent.is_active === false ? <span className="text-[0.8rem] font-semibold text-[var(--spc-view-danger)]">Revoked</span> : statusBadge(agent.status)}
                  </td>
                  <td>
                    <button
                      type="button"
                      onClick={() => handleAuthorization(agent)}
                      disabled={saving[agent.id] || (agent.is_active === false && seatQuota?.canAdd === false)}
                      className={`${styles.revoke} border border-solid border-[var(--spc-view-danger-border)]`}
                    >
                      {saving[agent.id] ? <span role="status">Saving…</span> : 'Unauthorize'}
                    </button>
                    {rowFeedback[agent.id] && (
                      <div role={rowFeedback[agent.id].success ? 'status' : 'alert'} className={`mt-[0.4rem] text-[0.75rem] [overflow-wrap:anywhere] ${rowFeedback[agent.id].success ? 'text-[var(--spc-view-success)]' : 'text-[var(--spc-view-danger)]'}`}>
                        {rowFeedback[agent.id].text}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
              {filteredAgents.length === 0 && (
                <tr><td colSpan={AGENT_COLUMNS.length} className={styles.empty}>{agentSearch.trim() ? 'No call agents match your search.' : 'No call center agents yet. Add a team member above.'}</td></tr>
              )}
            </tbody>
          </table>
        </MobileTableView>
      </div>
      <CallCenterPagination total={filteredAgents.length} page={safePage} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={setPageSize} />
    </div>
  );
}

// ── Tab: SIP Endpoints ────────────────────────────────────────
function TabEndpoints({ scope = '', initialEndpoints = [], userCompany = '', tenantId = null, agents = [], onRefresh = null, seatQuota = null, isMasterAdmin = false, userId = '' }) {
  const [endpointView, setEndpointView] = useTableViewPreference('CallCenter/CallAdminModule-2');
  const [endpoints, setEndpoints] = useState(() => readViewCache(scope, 'endpoints')?.endpoints || initialEndpoints);
  const [verified, setVerified] = useState(false);
  const [endpointError, setEndpointError] = useState('');
  const [passwordFeedback, setPasswordFeedback] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const passwordSaveRef = useRef(false);
  const endpointRequest = useRef(0);
  const [endpointSearch, setEndpointSearch] = useState('');
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(getCrmDefaultPageSize);
  const filteredEndpoints = useMemo(() => {
    const terms = endpointSearch.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return endpoints;
    return endpoints.filter(endpoint => {
      const text = [endpoint.alias, endpoint.endpoint_id, endpoint.endpoint_key, endpoint.username, endpoint.sip_uri]
        .map(value => String(value ?? '').toLowerCase()).join(' ');
      return terms.every(term => text.includes(term));
    });
  }, [endpoints, endpointSearch]);
  const safePage = Math.min(page, Math.max(0, Math.ceil(filteredEndpoints.length / pageSize) - 1));
  const [loading, setLoading] = useState(true);
  const [lastRefresh, setLastRefresh] = useState(null);
  const [seatLimit, setSeatLimit] = useState(5);
  const [isSwanWs, setIsSwanWs] = useState(false);

  // Endpoint Creation Modal State
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newAlias, setNewAlias] = useState('');
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [assignAgentId, setAssignAgentId] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  const {
    colWidths,
    resizingCol,
    handleResizeStart,
    resetColWidth,
    getTotalTableWidth
  } = useTableColumnResize(
    'calladmin_endpoints_col_widths',
    CALL_ADMIN_ENDPOINTS_DEFAULT_COL_WIDTHS,
    CALL_ADMIN_ENDPOINTS_MIN_COL_WIDTHS
  );

  const [visiblePasswords, setVisiblePasswords] = useState({});
  const [copiedEndpoint, setCopiedEndpoint] = useState(null);

  const togglePasswordVisibility = (key) => {
    setVisiblePasswords(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const handleCopyPassword = async (pwd, key) => {
    if (!pwd) return;
    if (typeof navigator !== 'undefined' && navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(pwd);
      setCopiedEndpoint(key);
      setTimeout(() => setCopiedEndpoint(null), 2500);
    } else {
      await crmPrompt("Copy SIP password:", pwd);
    }
  };

  const handleUpdatePassword = async (ep) => {
    if (!verified || passwordSaveRef.current) return;
    const newPwd = await crmPrompt(`Enter new SIP Password for "${ep.alias}" (${ep.username}):`, ep.password || '');
    if (!newPwd || !newPwd.trim()) return;

    passwordSaveRef.current = true; setSavingPassword(true); setPasswordFeedback('');
    try {
      const res = await fetch('/api/plivo/admin/endpoints', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_password',
          endpointId: ep.endpoint_id,
          username: ep.username,
          password: newPwd.trim(),
          company: userCompany,
          tenantId: tenantId
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to update password');
      }
      setEndpoints(previous => {
        const next = previous.map(endpoint => String(endpoint.endpoint_id) === String(ep.endpoint_id) ? { ...endpoint, password: newPwd.trim(), has_password: true } : endpoint);
        writeViewCache(scope, 'endpoints', { endpoints: next }); return next;
      });
      setPasswordFeedback('Password saved and verified on Plivo and CRM.');
      onRefresh?.();
    } catch (err) {
      setPasswordFeedback(err.message || 'Password could not be saved.');
    } finally { passwordSaveRef.current = false; setSavingPassword(false); }
  };

  const handleUpdateAlias = async (ep) => {
    const currentAlias = ep.alias || '';
    const newAlias = await crmPrompt(`Enter new Friendly Name / Alias for endpoint (${ep.username}):`, currentAlias);
    if (newAlias === null) return;
    const trimmed = newAlias.trim();
    if (!trimmed) {
      alert('Alias cannot be empty!');
      return;
    }
    if (trimmed === currentAlias) return;

    try {
      const res = await fetch('/api/plivo/admin/endpoints', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_alias',
          endpointId: ep.endpoint_id,
          username: ep.username,
          alias: trimmed,
          company: userCompany,
          tenantId: tenantId
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to update alias');
      }
      alert(`Endpoint alias updated to "${trimmed}"!`);
      await fetchEndpoints();
      if (onRefresh) await onRefresh();
    } catch (err) {
      alert('Error updating alias: ' + err.message);
    }
  };

  const fetchEndpoints = useCallback(async ({ fresh = true } = {}) => {
    const request = ++endpointRequest.current;
    setLoading(true); setEndpointError('');
    try {
      const q = new URLSearchParams({ company: userCompany, tenant_id: tenantId || '', viewer: userId || '' });
      const data = await fetchPageData(`/api/plivo/admin/endpoints?${q}`, { fresh });
      if (request !== endpointRequest.current) return;
      setEndpoints(data.endpoints || []); setVerified(true);
      writeViewCache(scope, 'endpoints', data);
      if (data.callingSeatLimit) setSeatLimit(data.callingSeatLimit);
      if (data.isSwan !== undefined) setIsSwanWs(Boolean(data.isSwan));
      setLastRefresh(new Date());
    } catch (error) {
      if (request !== endpointRequest.current) return;
      setEndpointError(error.message); setVerified(false);
      if ([401, 403].includes(error.status)) { setEndpoints([]); clearViewCache(scope, 'endpoints'); }
    } finally { if (request === endpointRequest.current) setLoading(false); }
  }, [userCompany, tenantId, scope, userId]);

  useEffect(() => {
    fetchEndpoints({ fresh: false });
    return () => { endpointRequest.current += 1; };
  }, [fetchEndpoints]);

  const generateRandomCredentials = () => {
    const rand = Math.random().toString(36).substring(2, 7);
    const cleanComp = (userCompany || 'agent').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8);
    setNewUsername(`ep_${cleanComp}_${rand}`);
    setNewPassword(`Sip#${Math.random().toString(36).substring(2, 8)}!${Math.floor(100 + Math.random() * 900)}`);
  };

  const effectiveLimit = seatQuota?.total || seatLimit || 5;
  const isQuotaReached = !isSwanWs && (endpoints.length >= effectiveLimit);

  const handleCreateEndpoint = async (e) => {
    if (e) e.preventDefault();
    if (isQuotaReached) {
      setCreateError(`Calling seat quota reached (${endpoints.length}/${effectiveLimit}). You cannot create more than ${effectiveLimit} SIP endpoints.`);
      return;
    }
    if (!newAlias.trim()) { setCreateError('Alias is required'); return; }
    if (!newUsername.trim()) { setCreateError('Username is required'); return; }
    if (!newPassword.trim()) { setCreateError('Password is required'); return; }
    setCreating(true);
    setCreateError('');
    try {
      const res = await fetch('/api/plivo/admin/endpoints', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company: userCompany,
          tenant_id: tenantId,
          alias: newAlias.trim(),
          username: newUsername.trim().toLowerCase(),
          password: newPassword.trim(),
          assignToAgentId: assignAgentId || null
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to create endpoint');
      }
      setShowCreateModal(false);
      setNewAlias('');
      setNewUsername('');
      setNewPassword('');
      setAssignAgentId('');
      await fetchEndpoints();
      if (onRefresh) await onRefresh();
      alert(`Endpoint "${data.alias || newAlias}" created successfully!`);
    } catch (err) {
      setCreateError(err.message);
    } finally {
      setCreating(false);
    }
  };

  const registered = endpoints.filter(e => e.sip_registered === 'true').length;

  return (
    <div data-admin-stack="table">
      {/* Stats bar */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 lux-stagger">
        <ExecutiveKpiCard
          label="Total Endpoints"
          value={loading ? '…' : endpoints.length}
          tone="blue"
          icon={Server}
        />
        <ExecutiveKpiCard
          label="Registered"
          value={loading ? '…' : registered}
          tone="emerald"
          icon={Wifi}
        />
        <ExecutiveKpiCard
          label="Not Registered"
          value={loading ? '…' : endpoints.length - registered}
          tone="rose"
          icon={WifiOff}
        />
      </div>

      <div data-admin-list>
        <div data-call-toolbar="endpoints" data-admin-bar>
          <div data-endpoint-title>
            <h3 className="m-0 flex items-center gap-2 text-[0.92rem] font-semibold text-view-text">
              <Server size={18} color="#3b82f6" /> Plivo SIP Endpoints
            </h3>
            <div className="mt-[0.3rem] flex flex-wrap items-center gap-[0.4rem]">
            <span
              className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-solid px-[0.35rem] py-[0.15rem] text-[0.7rem] font-semibold tabular-nums ${
                isQuotaReached
                  ? 'border-[var(--spc-view-danger-border)] bg-[var(--spc-view-danger-bg)] text-[var(--spc-view-danger)]'
                  : 'border-[var(--spc-view-info-border)] bg-[var(--spc-view-info-bg)] text-[var(--spc-view-info)]'
              }`}
              title="Calling seats quota"
            >
              <Users size={12} />
              {endpoints.length} / {effectiveLimit} endpoints {isQuotaReached ? '(FULL)' : ''}
            </span>
            {lastRefresh && <span className="whitespace-nowrap text-[0.68rem] text-view-muted tabular-nums">Updated {lastRefresh.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' })}</span>}
            </div>
          </div>
          <UniversalFilterBar
            variant="embedded"
            className="w-full"
            searchValue={endpointSearch}
            onSearchChange={val => { setEndpointSearch(val); setPage(0); }}
            searchPlaceholder="Search alias, Endpoint ID or SIP URI…"
            searchAriaLabel="Search SIP endpoints"
            moreMenuTitle="Endpoint Actions"
            actions={
              <button
                type="button"
                disabled={loading}
                onClick={fetchEndpoints}
                className={`${UFB_BTN_CLASS} disabled:cursor-not-allowed disabled:opacity-60`}
              >
                <RefreshCw size={14} className={loading ? 'spin' : ''} /> Refresh
              </button>
            }
            mobileMoreItems={[
              { key: 'refresh_endpoints', label: 'Refresh Endpoints', icon: RefreshCw, disabled: loading, onClick: fetchEndpoints }
            ]}
            viewToggle={<TableViewToggle view={endpointView} onChange={setEndpointView} style={{ marginLeft: 0, height: 36, boxSizing: 'border-box', flexShrink: 0 }} />}
            primaryAction={{
              label: 'Create SIP Endpoint',
              mobileLabel: 'New',
              disabled: !verified || loading || savingPassword,
              title: isQuotaReached ? `Seat limit reached (${endpoints.length}/${effectiveLimit})` : 'Create SIP Endpoint',
              onClick: () => {
                if (isQuotaReached) {
                  alert(`Calling seat quota reached (${endpoints.length}/${effectiveLimit}). You cannot create more than ${effectiveLimit} SIP endpoints. Please upgrade your calling plan or contact Master Admin to increase seats.`);
                  return;
                }
                generateRandomCredentials();
                setCreateError('');
                setShowCreateModal(true);
              },
              className: isQuotaReached ? 'bg-[#94a3b8] hover:bg-[#94a3b8] cursor-not-allowed' : ''
            }}
          />
        </div>
        {endpointError && <div role="alert" className="px-4 py-3 text-[var(--spc-view-danger)]">{endpointError}</div>}
        {passwordFeedback && <div role="status" className="px-4 py-3">{passwordFeedback}</div>}
        {savingPassword && <div role="status" className="px-4 py-2">Saving password…</div>}
        <div data-admin-scroll role="region" aria-label="SIP endpoints" tabIndex={0}>
          <fieldset disabled={!verified || savingPassword} data-endpoint-fields>
          <MobileTableView id="CallCenter/CallAdminModule-2" view={endpointView} hideToggle={true}><table data-column-resize-managed="true" className="w-full table-fixed border-collapse" style={{ minWidth: `${getTotalTableWidth()}px` }}>
            <thead style={stickyHeader}>
              <tr className="text-[0.78rem] uppercase text-muted">
                {[
                  { key: 'alias', label: 'Alias', width: colWidths.alias },
                  { key: 'username', label: 'Endpoint ID', width: colWidths.username },
                  { key: 'sip_uri', label: 'SIP URI', width: colWidths.sip_uri },
                  { key: 'password', label: 'SIP Password', width: colWidths.password },
                  { key: 'app_linked', label: 'App Linked', width: colWidths.app_linked },
                  { key: 'status', label: 'Status', width: colWidths.status },
                ].map(col => (
                  <th
                    key={col.key}
                    className="box-border px-[10px] py-[8px] text-left font-semibold"
                    style={{
                      width: col.key === 'status' ? undefined : col.width,
                      minWidth: CALL_ADMIN_ENDPOINTS_MIN_COL_WIDTHS[col.key],
                      ...stickyHeader
                    }}
                  >
                    <div className="flex items-center justify-between whitespace-normal break-words pr-[10px] leading-[1.25]">
                      <span>{col.label}</span>
                    </div>
                    {col.key !== 'status' && <ColumnResizer
                      colKey={col.key}
                      isResizing={resizingCol === col.key}
                      onResizeStart={handleResizeStart}
                      onReset={resetColWidth}
                    />}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading && !endpoints.length ? (
                <tr><td colSpan="6" className="px-[10px] py-[8px] text-center text-view-muted"><Loader2 className="spin" size={24} /></td></tr>
              ) : filteredEndpoints.slice(safePage * pageSize, (safePage + 1) * pageSize).map((ep, i) => (
                <tr key={ep.endpoint_id || ep.endpoint_key || ep.id || `ep-row-${i}`} className={`border-0 border-b border-solid border-view-border ${i % 2 === 0 ? 'bg-view-surface' : 'bg-view-canvas'}`}>
                  <td className="box-border px-[10px] py-[8px] align-top">
                    <div className="flex items-center justify-between gap-[0.4rem]">
                      <span className="whitespace-normal break-words font-semibold leading-[1.3] text-view-text" title={ep.alias}>
                        {ep.alias}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleUpdateAlias(ep)}
                        title="Edit Endpoint Alias / Friendly Name"
                        className="flex shrink-0 cursor-pointer items-center gap-[0.2rem] rounded border border-solid border-view-border bg-view-surface px-[0.45rem] py-[0.15rem] text-[0.72rem] font-semibold text-[var(--spc-view-info)] hover:border-[var(--spc-view-info)]"
                      >
                        <Edit2 size={12} /> Rename
                      </button>
                    </div>
                  </td>
                  <td className="box-border whitespace-normal break-all px-[10px] py-[8px] align-top font-mono text-[0.8rem]! leading-[1.3] text-view-muted" title={ep.endpoint_id || 'Endpoint ID unavailable'}>{ep.endpoint_id || '—'}</td>
                  <td className="box-border whitespace-normal break-all px-[10px] py-[8px] align-top font-mono text-[0.78rem]! leading-[1.3] text-view-muted" title={ep.sip_uri}>{ep.sip_uri}</td>
                  <td className="box-border px-[10px] py-[8px] align-middle">
                    <div className="flex flex-wrap items-center justify-between gap-[0.4rem]">
                      <span className={`font-mono text-[0.82rem] ${ep.password ? 'text-view-text' : 'text-view-muted'}`}>
                        {(ep.password || ep.has_password)
                          ? (visiblePasswords[ep.endpoint_id || ep.endpoint_key] ? ep.password : '••••••••')
                          : 'Not Stored'}
                      </span>
                      <div className="flex items-center gap-1">
                        {ep.password && (
                          <>
                            <button
                              type="button"
                              onClick={() => togglePasswordVisibility(ep.endpoint_id || ep.endpoint_key)}
                              title={visiblePasswords[ep.endpoint_id || ep.endpoint_key] ? 'Hide Password' : 'Show Password'}
                              className="flex cursor-pointer border-0 bg-transparent p-[2px] text-view-muted hover:text-view-text"
                            >
                              <Eye size={14} />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCopyPassword(ep.password, ep.endpoint_id || ep.endpoint_key)}
                              title="Copy Password"
                              className={`flex cursor-pointer border-0 bg-transparent p-[2px] hover:opacity-80 ${copiedEndpoint === (ep.endpoint_id || ep.endpoint_key) ? 'text-[var(--spc-view-success)]' : 'text-view-muted'}`}
                            >
                              {copiedEndpoint === (ep.endpoint_id || ep.endpoint_key) ? <CheckCircle size={14} color="#16a34a" /> : <Copy size={14} />}
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => handleUpdatePassword(ep)}
                          title="Set or Change SIP Password"
                          className="cursor-pointer rounded border border-solid border-view-border bg-view-surface px-[0.45rem] py-[0.15rem] text-[0.72rem] font-semibold text-[var(--spc-view-info)] hover:border-[var(--spc-view-info)]"
                        >
                          {ep.password ? 'Edit' : 'Set'}
                        </button>
                      </div>
                    </div>
                  </td>
                  <td className="box-border px-[10px] py-[8px]">
                    {ep.application
                      ? <span className="flex items-center gap-[0.3rem] text-[0.8rem] text-[var(--spc-view-success)]"><CheckCircle size={13}/>Linked</span>
                      : <span className="flex items-center gap-[0.3rem] text-[0.8rem] text-[var(--spc-view-danger)]"><XCircle size={13}/>No App</span>}
                  </td>
                  <td className="box-border px-[10px] py-[8px]">{sipBadge(ep.sip_registered)}</td>
                </tr>
              ))}
              {filteredEndpoints.length === 0 && endpoints.length > 0 && !loading && (
                <tr><td colSpan="6" className="px-[10px] py-[8px] text-center text-view-muted">No SIP endpoints match your search.</td></tr>
              )}
              {endpoints.length === 0 && !loading && (
                <tr>
                  <td colSpan="6" className="px-[10px] py-[8px] text-center text-view-muted">
                    <div className="mx-auto max-w-[440px]">
                      <Server size={36} color="#94a3b8" className="mx-auto mb-3" />
                      <div className="mb-[0.35rem] text-[1rem] font-bold text-view-text">
                        No SIP Endpoints Registered
                      </div>
                      <div className="mb-4 text-[0.85rem] leading-[1.5] text-view-muted">
                        Create a Plivo SIP endpoint using the button above to assign softphone calling lines to telecallers.
                      </div>
                      <button
                        onClick={() => {
                          generateRandomCredentials();
                          setCreateError('');
                          setShowCreateModal(true);
                        }}
                        className="cursor-pointer rounded-lg border-0 bg-[var(--spc-view-action,var(--accent-color))] px-4 py-2 text-[0.85rem] font-semibold text-[var(--crm-theme-on-accent,#ffffff)] hover:bg-[var(--spc-view-action-hover,var(--accent-hover))]"
                      >
                        <Plus size={15} className="mr-1 inline align-middle" />
                        Create First Endpoint
                      </button>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table></MobileTableView>
          </fieldset>
        </div>
        <CallCenterPagination total={filteredEndpoints.length} page={safePage} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={setPageSize} />
      </div>

      {/* Direct Plivo SIP Endpoint Creation Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-[rgba(15,23,42,0.6)] p-4 backdrop-blur-[4px]">
          <div className="w-full max-w-[520px] overflow-hidden rounded-[14px] border border-solid border-view-border bg-view-surface shadow-[0_20px_25px_-5px_rgba(0,0,0,0.2)]">
            <div className="flex items-center justify-between border-0 border-b border-solid border-view-border px-4 md:px-6 py-4 md:py-5">
              <div className="flex items-center gap-[0.6rem]">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--spc-view-info-bg)]">
                  <Server size={18} color="#2563eb" />
                </div>
                <div>
                  <h3 className="m-0 text-[15px] md:text-[1.05rem] font-bold text-view-text">Create Plivo SIP Endpoint</h3>
                  <p className="hidden md:block m-0 text-[0.75rem] text-view-muted">Creates live endpoint on Plivo API instantly</p>
                </div>
              </div>
              <button
                onClick={() => setShowCreateModal(false)}
                className="flex cursor-pointer border-0 bg-transparent p-1 text-view-muted hover:text-view-text"
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleCreateEndpoint} className="flex flex-col gap-[1.1rem] p-4 md:p-6">
              {createError && (
                <div className="flex items-center gap-2 rounded-lg border border-solid border-[var(--spc-view-danger-border)] bg-[var(--spc-view-danger-bg)] px-4 py-3 text-[0.82rem] text-[var(--spc-view-danger)]">
                  <AlertCircle size={16} />
                  <span>{createError}</span>
                </div>
              )}

              <div>
                <label className="mb-[0.35rem] block text-[0.82rem] font-semibold text-view-text">
                  Endpoint Alias / Friendly Name *
                </label>
                <input
                  type="text"
                  placeholder="e.g. Sales Desk 1 or Telecaller Seat 3"
                  value={newAlias}
                  onChange={e => setNewAlias(e.target.value)}
                  className="box-border w-full rounded-lg border border-solid border-view-border bg-view-surface px-[0.85rem] py-[0.6rem] text-[0.88rem] text-view-text"
                  required
                />
              </div>

              <div>
                <div className="mb-[0.35rem] flex items-center justify-between">
                  <label className="text-[0.82rem] font-semibold text-view-text">
                    SIP Username *
                  </label>
                  <button
                    type="button"
                    onClick={generateRandomCredentials}
                    className="cursor-pointer border-0 bg-transparent text-[0.75rem] font-semibold text-[var(--spc-view-info)] hover:underline"
                  >
                    🎲 Auto Generate
                  </button>
                </div>
                <input
                  type="text"
                  placeholder="e.g. ep_telecaller_01 (lowercase letters/digits)"
                  value={newUsername}
                  onChange={e => setNewUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
                  className="box-border w-full rounded-lg border border-solid border-view-border bg-view-surface px-[0.85rem] py-[0.6rem] font-mono text-[0.88rem] text-view-text"
                  required
                />
              </div>

              <div>
                <div className="mb-[0.35rem] flex items-center justify-between">
                  <label className="text-[0.82rem] font-semibold text-view-text">
                    SIP Password *
                  </label>
                  <button
                    type="button"
                    onClick={() => setNewPassword(`Sip#${Math.random().toString(36).substring(2, 8)}!${Math.floor(100 + Math.random() * 900)}`)}
                    className="cursor-pointer border-0 bg-transparent text-[0.75rem] font-semibold text-[var(--spc-view-info)] hover:underline"
                  >
                    🎲 New Password
                  </button>
                </div>
                <input
                  type="text"
                  placeholder="Secure password for WebRTC / Softphone registration"
                  value={newPassword}
                  onChange={e => setNewPassword(e.target.value)}
                  className="box-border w-full rounded-lg border border-solid border-view-border bg-view-surface px-[0.85rem] py-[0.6rem] font-mono text-[0.88rem] text-view-text"
                  required
                />
              </div>

              {agents?.length > 0 && (
                <div>
                  <label className="mb-[0.35rem] block text-[0.82rem] font-semibold text-view-text">
                    Assign Directly to Agent (Optional)
                  </label>
                  <select
                    value={assignAgentId}
                    onChange={e => setAssignAgentId(e.target.value)}
                    className="box-border w-full rounded-lg border border-solid border-view-border bg-view-surface px-[0.85rem] py-[0.6rem] text-[0.88rem] text-view-text"
                  >
                    <option value="">— Leave Unassigned (Keep Available in Pool) —</option>
                    {agents.map(a => (
                      <option key={a.id} value={a.id}>
                        {a.display_name} {a.plivo_endpoint_key ? '(Has Endpoint)' : '(No Endpoint)'}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="mt-2 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  disabled={creating}
                  className="cursor-pointer rounded-lg border border-solid border-view-border bg-view-surface px-5 py-[0.6rem] text-[0.85rem] font-semibold text-view-muted hover:bg-view-canvas disabled:cursor-not-allowed disabled:opacity-60"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className={`flex cursor-pointer items-center gap-2 rounded-lg border-0 bg-[var(--spc-view-action,var(--accent-color))] px-[1.4rem] py-[0.6rem] text-[0.85rem] font-bold text-[var(--crm-theme-on-accent,#ffffff)] hover:bg-[var(--spc-view-action-hover,var(--accent-hover))] ${creating ? 'opacity-70' : 'opacity-100'}`}
                >
                  {creating ? <Loader2 size={16} className="spin" /> : <Plus size={16} />}
                  {creating ? 'Creating on Plivo...' : 'Create Endpoint'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Tab: Call Logs ────────────────────────────────────────────
function TabCallLogs({ scope = '', userCompany = '', tenantId = null, userId = '' }) {
  const [logsView, setLogsView] = useTableViewPreference('CallCenter/CallAdminModule-3');
  const [calls, setCalls] = useState([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [source, setSource] = useState('db');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);

  // Column Resizing for DB and Plivo tables
  const dbColResize = useTableColumnResize(
    'calladmin_db_col_widths',
    CALL_ADMIN_DB_DEFAULT_COL_WIDTHS,
    CALL_ADMIN_DB_MIN_COL_WIDTHS
  );

  const plivoColResize = useTableColumnResize(
    'calladmin_plivo_col_widths',
    CALL_ADMIN_PLIVO_DEFAULT_COL_WIDTHS,
    CALL_ADMIN_PLIVO_MIN_COL_WIDTHS
  );

  const [pageSize, setPageSize] = useState(getCrmDefaultPageSize);
  const [logsError, setLogsError] = useState('');
  const logsRequest = useRef(0);
  const [cdr, setCdr] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState('');
  const [refreshIndex, setRefreshIndex] = useState(0);
  const cdrCost = (amount, unit) => amount == null ? '—' : [unit === 'unspecified' ? '' : unit, amount].filter(v => v || v === 0).join(' ');
  const isCdrAll = source === 'plivo' && (String(pageSize).toLowerCase() === 'all' || Number(pageSize) >= 100000);

  // Quick Date Presets (Strict IST)
  const [datePreset, setDatePreset] = useState('today');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');

  // Audio Playback
  const [playingCallId, setPlayingCallId] = useState(null);
  const [audio] = useState(() => typeof window !== 'undefined' ? new Audio() : null);

  // Multi-Page Persistent Row Selection (Map of rowSelectId -> call object)
  const [selectedCallsMap, setSelectedCallsMap] = useState(new Map());

  // Zipping & Excel Export states
  const { canExport } = useDataPowers();
  const [isZipping, setIsZipping] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [showSpeedModal, setShowSpeedModal] = useState(false);
  const [selectedSpeed, setSelectedSpeed] = useState('10');
  const [customSpeed, setCustomSpeed] = useState('15');

  useEffect(() => {
    const onStarted = () => setIsZipping(true);
    const onFinished = () => setIsZipping(false);
    window.addEventListener('start-recordings-zip-download', onStarted);
    window.addEventListener('recordings-zip-download-finished', onFinished);
    return () => {
      window.removeEventListener('start-recordings-zip-download', onStarted);
      window.removeEventListener('recordings-zip-download-finished', onFinished);
    };
  }, []);

  useEffect(() => {
    if (!audio) return;
    const handleEnded = () => setPlayingCallId(null);
    audio.addEventListener('ended', handleEnded);
    return () => audio.removeEventListener('ended', handleEnded);
  }, [audio]);

  const togglePlay = (callId, url) => {
    if (playingCallId === callId) {
      audio.pause();
      setPlayingCallId(null);
    } else {
      audio.src = url;
      audio.play().catch(err => console.error("Playback failed:", err));
      setPlayingCallId(callId);
    }
  };

  // Only clear selection when switching source (DB <-> Plivo), NEVER on page change!
  useEffect(() => {
    setSelectedCallsMap(new Map());
    if (audio) {
      audio.pause();
      setPlayingCallId(null);
    }
  }, [source]);

  const fetchLogs = useCallback(async (src, pg, pSize, preset, cStart, cEnd, term = '', previous = null) => {
    const request = ++logsRequest.current;
    const { startDate, endDate } = getISTDateRange(preset, cStart, cEnd);
    const isAll = String(pSize).toLowerCase() === 'all';
    const limitParam = isAll ? 'all' : String(pSize);
    const offsetParam = isAll ? '0' : String(pg * (Number(pSize) || 25));
    const q = new URLSearchParams({ source: src, limit: limitParam, offset: offsetParam, company: userCompany,
      tenant_id: tenantId || '', start_date: startDate, end_date: endDate, search: src === 'db' ? term : '', viewer: userId || '' });
    if (src === 'plivo') {
      q.set('search', term);
      const all = isAll || Number(pSize) >= 100000;
      const size = all ? 500 : Number(pSize) || 25;
      const current = () => request === logsRequest.current;
      setLoading(true); setLogsError('');
      if (!previous) { setCalls([]); setTotal(0); setCdr(null); setHasMore(false); }
      try {
        const { fetchCdrPage } = require('@/utils/plivoCdrLocalDb');
        const result = await fetchCdrPage({ query: q, scope, fetchPage: fetchPageData, current,
          offset: previous?.loaded ?? (all ? 0 : pg * size), size, expected: previous?.snapshot });
        if (!result || !current()) return;
        const { calls: rows, ...summary } = result;
        if (summary.sync.status === 'synced') setSyncError('');
        setCdr({ ...summary, loaded: (previous?.loaded || 0) + rows.length, query: q });
        setCalls(existing => previous ? existing.concat(rows) : rows);
        setTotal(result.total); setHasMore(result.hasMore);
        const last = all ? 0 : Math.max(0, Math.ceil(result.total / size) - 1);
        if (pg > last) setPage(last);
      } catch (error) {
        if (!current()) return;
        setLogsError(error.name === 'TimeoutError' ? 'Saved calls took too long to load. Please refresh.' : error.message);
        if ([401, 403].includes(error.status)) { setCalls([]); setTotal(0); setCdr(null); setHasMore(false); }
      } finally { if (current()) setLoading(false); }
      return;
    }
    const cacheKey = `logs:${q}`;
    const cached = readViewCache(scope, cacheKey);
    setCalls(cached?.calls || []); setTotal(cached?.total || 0);
    setLoading(true); setLogsError('');
    try {
      const data = await fetchPageData(`/api/plivo/admin/call-logs?${q}`);
      if (request !== logsRequest.current) return;
      setCalls(data.calls || []); setTotal(data.total || 0); setHasMore(Boolean(data.hasMore)); writeViewCache(scope, cacheKey, data);
      const effectiveSize = isAll ? Math.max(1, data.total || 0) : (Number(pSize) || 25);
      const last = Math.max(0, Math.ceil((data.total || 0) / effectiveSize) - 1);
      if (pg > last) setPage(last);
    } catch (error) {
      if (request !== logsRequest.current) return;
      setLogsError(error.message);
      if ([401, 403].includes(error.status)) { setCalls([]); setTotal(0); setHasMore(false); clearViewCache(scope, cacheKey); }
    } finally { if (request === logsRequest.current) setLoading(false); }
  }, [userCompany, tenantId, scope, userId]);

  useEffect(() => {
    const timer = setTimeout(() => fetchLogs(source, page, pageSize, datePreset, customStartDate, customEndDate, search), search.trim() ? 200 : 0);
    return () => { clearTimeout(timer); logsRequest.current += 1; };
  }, [source, page, pageSize, datePreset, customStartDate, customEndDate, search, fetchLogs, refreshIndex]);

  const filtered = calls;
  const sync = source === 'plivo' ? cdr?.sync : null;
  useEffect(() => {
    if (sync?.status !== 'running' || loading || exportingExcel || syncing || cdr.loaded > 500) return;
    const timer = setTimeout(() => setRefreshIndex(i => i + 1), 15000);
    return () => clearTimeout(timer);
  }, [sync, loading, exportingExcel, syncing, cdr]);

  const emptyLabel = source !== 'plivo' ? 'No call records found.'
    : logsError ? 'Saved calls could not be loaded.'
    : sync?.status === 'failed' ? 'Sync failed. No saved calls match this filter.'
    : !sync?.lastSuccess || sync.importing ? 'Waiting for synced calls in this date range.'
    : 'No saved calls match this filter.';

  const syncNow = async () => {
    const request = logsRequest.current;
    setSyncing(true); setSyncError('');
    try {
      const params = new URLSearchParams({ company: userCompany, tenant_id: tenantId || '' });
      const response = await fetch(`/api/plivo/admin/cdr-sync?${params}`, {
        method: 'POST', headers: { 'x-cdr-sync': '1' }, signal: AbortSignal.timeout(25000)
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Sync failed. Please retry.');
    } catch (error) {
      if (request === logsRequest.current) setSyncError(error.name === 'TimeoutError' ? 'Sync is taking longer than expected. Refresh to check.' : error.message);
    } finally {
      setSyncing(false);
      if (request === logsRequest.current) setRefreshIndex(i => i + 1);
    }
  };

  // Multi-page persistent selection handlers
  const isAllCurrentPageSelected = filtered.length > 0 && filtered.every((c, i) => {
    const id = c.id || c.call_uuid || `row-${i}`;
    return selectedCallsMap.has(id);
  });

  const toggleSelectAllCurrentPage = () => {
    setSelectedCallsMap(prev => {
      const next = new Map(prev);
      if (isAllCurrentPageSelected) {
        filtered.forEach((c, i) => {
          const id = c.id || c.call_uuid || `row-${i}`;
          next.delete(id);
        });
      } else {
        filtered.forEach((c, i) => {
          const id = c.id || c.call_uuid || `row-${i}`;
          next.set(id, c);
        });
      }
      return next;
    });
  };

  const toggleSelectRow = (call, id) => {
    setSelectedCallsMap(prev => {
      const next = new Map(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.set(id, call);
      }
      return next;
    });
  };

  // Bulk ZIP Download via Global Background Manager
  const openDownloadSpeedModal = () => {
    if (!canExport) return;
    const count = Array.from(selectedCallsMap.values()).filter(c => c.recording_url).length;
    if (count === 0) {
      alert("No call recordings selected for download. Please select calls that have a recording URL.");
      return;
    }
    setShowSpeedModal(true);
  };

  // Dynamic Date Range Suffix for Meaningful Filenames
  const getDateRangeSuffix = () => {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    if (datePreset === 'all') return `All_Time_as_of_${today}`;
    let s = customStartDate;
    let e = customEndDate;
    if (!s || !e) {
      const range = computeDateRange(datePreset, customStartDate, customEndDate);
      s = range.startDate;
      e = range.endDate;
    }
    if (s && e) {
      return s === e ? s : `${s}_to_${e}`;
    }
    return today;
  };

  const startBulkRecordingsZip = () => {
    if (!canExport) return;
    const selectedList = Array.from(selectedCallsMap.values()).filter(c => c.recording_url);
    let concurrency = 10;
    let speedLabel = '10x Faster';

    if (selectedSpeed === '1') {
      concurrency = 1;
      speedLabel = '1x Single File';
    } else if (selectedSpeed === '5') {
      concurrency = 5;
      speedLabel = '5x Faster';
    } else if (selectedSpeed === '10') {
      concurrency = 10;
      speedLabel = '10x Recommended';
    } else if (selectedSpeed === '25') {
      concurrency = 25;
      speedLabel = '25x Ultra Fast';
    } else if (selectedSpeed === 'custom') {
      const parsed = parseInt(customSpeed, 10);
      concurrency = Math.max(1, Math.min(50, isNaN(parsed) ? 10 : parsed));
      speedLabel = `${concurrency}x Custom`;
    }

    const dateRangeSuffix = getDateRangeSuffix();

    setShowSpeedModal(false);
    window.dispatchEvent(new CustomEvent('start-recordings-zip-download', {
      detail: {
        calls: selectedList,
        concurrency,
        speedLabel,
        dateRangeSuffix
      }
    }));
  };

  // Excel Export for DB Records & Plivo CDR
  const exportToExcel = async () => {
    if (!canExport) return;
    const request = logsRequest.current;
    setExportingExcel(true);
    try {
      const ExcelJS = (await import('exceljs')).default;
      const { saveAs } = await import('file-saver');

      const workbook = new ExcelJS.Workbook();
      const recordsToExport = source === 'plivo'
        ? (await require('@/utils/plivoCdrLocalDb').fetchCdrPage({
          query: cdr.query, fetchPage: fetchPageData, size: Infinity, current: () => request === logsRequest.current
        }))?.calls
        : selectedCallsMap.size > 0
        ? Array.from(selectedCallsMap.values()) 
        : filtered;

      if (!recordsToExport) return;
      if (recordsToExport.length === 0) {
        alert("No call records found to export.");
        return;
      }

      const nowStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

      if (source === 'db') {
        const worksheet = workbook.addWorksheet('DB Call Records');
        worksheet.columns = [
          { header: 'Call Date/Time (IST)', key: 'time', width: 22 },
          { header: 'Call UUID', key: 'call_uuid', width: 36 },
          { header: 'Agent Name', key: 'agent', width: 24 },
          { header: 'Customer Number', key: 'customer', width: 18 },
          { header: 'Direction', key: 'direction', width: 14 },
          { header: 'Status', key: 'status', width: 14 },
          { header: 'Start Time (IST)', key: 'start_time', width: 22 },
          { header: 'Answer Time (IST)', key: 'answer_time', width: 22 },
          { header: 'End Time (IST)', key: 'end_time', width: 22 },
          { header: 'Ringing Duration (s)', key: 'ringing', width: 18 },
          { header: 'Talk Duration (s)', key: 'talk', width: 16 },
          { header: 'Recording URL', key: 'recording', width: 45 },
          { header: 'Room Name', key: 'room', width: 20 }
        ];

        recordsToExport.forEach(c => {
          worksheet.addRow({
            time: fmtDate(c.created_at),
            call_uuid: c.agent_call_uuid || c.customer_call_uuid || c.id || '—',
            agent: c.call_agents?.display_name || '—',
            customer: c.customer_number || '—',
            direction: (c.direction || 'outbound').toUpperCase(),
            status: (c.status || '—').toUpperCase(),
            start_time: fmtDate(c.start_time),
            answer_time: fmtDate(c.agent_answer_time || c.customer_answer_time),
            end_time: fmtDate(c.end_time),
            ringing: c.ringing_duration_sec != null ? c.ringing_duration_sec : '—',
            talk: c.talk_duration_sec != null ? c.talk_duration_sec : '—',
            recording: c.recording_url || '—',
            room: c.room_name || '—'
          });
        });

        const headerRow = worksheet.getRow(1);
        headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
        headerRow.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FF1E3A8A' }
        };
        headerRow.alignment = { vertical: 'middle', horizontal: 'center' };
        headerRow.height = 24;

        const buffer = await workbook.xlsx.writeBuffer();
        const dateSuffix = getDateRangeSuffix();
        saveAs(new Blob([buffer]), `Call_Logs_DB_Records_${dateSuffix}.xlsx`);
      } else {
        const worksheet = workbook.addWorksheet('Plivo CDR Records');
        worksheet.columns = [
          { header: 'Call Time (IST)', key: 'time', width: 22 },
          { header: 'Call UUID', key: 'call_uuid', width: 42 },
          { header: 'From Number', key: 'from', width: 20 },
          { header: 'To Number', key: 'to', width: 24 },
          { header: 'Direction', key: 'direction', width: 14 },
          { header: 'Duration', key: 'duration', width: 14 },
          { header: 'Hangup Cause', key: 'hangup', width: 24 },
          { header: 'Total Cost', key: 'cost', width: 14 },
          { header: 'Currency', key: 'currency', width: 12 }
        ];

        recordsToExport.forEach(c => {
          worksheet.addRow({
            time: fmtDate(c.initiation_time || c.end_time),
            call_uuid: c.call_uuid || '—',
            from: c.from_number || '—',
            to: c.to_number || '—',
            direction: (c.call_direction || '—').toUpperCase(),
            duration: fmtDur(c.call_duration),
            hangup: c.hangup_cause_name || '—',
            cost: c.total_amount ?? null,
            currency: c.currency || ''
          });
        });

        const headerRow = worksheet.getRow(1);
        headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
        headerRow.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FF0D9488' }
        };
        headerRow.alignment = { vertical: 'middle', horizontal: 'center' };
        headerRow.height = 24;

        const buffer = await workbook.xlsx.writeBuffer();
        if (request !== logsRequest.current) return;
        const dateSuffix = getDateRangeSuffix();
        saveAs(new Blob([buffer]), `Call_Logs_Plivo_CDR_${dateSuffix}.xlsx`);
      }
    } catch (err) {
      console.error("Export Excel failed:", err);
      alert("Failed to export Excel: " + err.message);
    } finally {
      setExportingExcel(false);
    }
  };

  const exportToCsv = async () => {
    if (!canExport) return;
    const request = logsRequest.current;
    setExportingExcel(true);
    try {
      const recordsToExport = source === 'plivo'
        ? (await require('@/utils/plivoCdrLocalDb').fetchCdrPage({
          query: cdr.query, fetchPage: fetchPageData, size: Infinity, current: () => request === logsRequest.current
        }))?.calls
        : selectedCallsMap.size > 0
        ? Array.from(selectedCallsMap.values())
        : filtered;

      if (!recordsToExport) return;
      if (recordsToExport.length === 0) {
        alert("No call records found to export.");
        return;
      }

      const dateSuffix = getDateRangeSuffix();
      if (source === 'db') {
        const headers = [
          { header: 'Call Date/Time (IST)', key: 'time' },
          { header: 'Call UUID', key: 'call_uuid' },
          { header: 'Agent Name', key: 'agent' },
          { header: 'Customer Number', key: 'customer' },
          { header: 'Direction', key: 'direction' },
          { header: 'Status', key: 'status' },
          { header: 'Start Time (IST)', key: 'start_time' },
          { header: 'Answer Time (IST)', key: 'answer_time' },
          { header: 'End Time (IST)', key: 'end_time' },
          { header: 'Ringing Duration (s)', key: 'ringing' },
          { header: 'Talk Duration (s)', key: 'talk' },
          { header: 'Recording URL', key: 'recording' },
          { header: 'Room Name', key: 'room' },
        ];
        const rows = recordsToExport.map((c) => ({
          time: fmtDate(c.created_at),
          call_uuid: c.agent_call_uuid || c.customer_call_uuid || c.id || '—',
          agent: c.call_agents?.display_name || '—',
          customer: c.customer_number || '—',
          direction: (c.direction || 'outbound').toUpperCase(),
          status: (c.status || '—').toUpperCase(),
          start_time: fmtDate(c.start_time),
          answer_time: fmtDate(c.agent_answer_time || c.customer_answer_time),
          end_time: fmtDate(c.end_time),
          ringing: c.ringing_duration_sec != null ? c.ringing_duration_sec : '—',
          talk: c.talk_duration_sec != null ? c.talk_duration_sec : '—',
          recording: c.recording_url || '—',
          room: c.room_name || '—',
        }));
        downloadCsvRows({ filename: `Call_Logs_DB_Records_${dateSuffix}.csv`, headers, rows });
      } else {
        if (request !== logsRequest.current) return;
        const headers = [
          { header: 'Call Time (IST)', key: 'time' },
          { header: 'Call UUID', key: 'call_uuid' },
          { header: 'From Number', key: 'from' },
          { header: 'To Number', key: 'to' },
          { header: 'Direction', key: 'direction' },
          { header: 'Duration', key: 'duration' },
          { header: 'Hangup Cause', key: 'hangup' },
          { header: 'Total Cost', key: 'cost' },
          { header: 'Currency', key: 'currency' },
        ];
        const rows = recordsToExport.map((c) => ({
          time: fmtDate(c.initiation_time || c.end_time),
          call_uuid: c.call_uuid || '—',
          from: c.from_number || '—',
          to: c.to_number || '—',
          direction: (c.call_direction || '—').toUpperCase(),
          duration: fmtDur(c.call_duration),
          hangup: c.hangup_cause_name || '—',
          cost: c.total_amount ?? '',
          currency: c.currency || '',
        }));
        downloadCsvRows({ filename: `Call_Logs_Plivo_CDR_${dateSuffix}.csv`, headers, rows });
      }
    } catch (err) {
      console.error("Export CSV failed:", err);
      alert("Failed to export CSV: " + err.message);
    } finally {
      setExportingExcel(false);
    }
  };

  return (
    <div data-admin-stack="table">
      <div data-admin-bar data-call-toolbar="logs">
        {/* Global Universal Search & Filter Bar (Call Logs) */}
        <UniversalFilterBar
          className="mb-2"
        searchValue={search}
        onSearchChange={val => { setSearch(val); setPage(0); }}
        searchPlaceholder="Search calls…"
        searchAriaLabel="Search calls"
        filterSheetTitle="Call Log Filters"
        moreMenuTitle="Call Log Actions"
        activeFilterCount={datePreset !== 'all' ? 1 : 0}
        onReset={() => { setSearch(''); setDatePreset('all'); setCustomStartDate(''); setCustomEndDate(''); setPage(0); }}
        filters={
          <>
            <div className="flex max-w-full flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar rounded-lg bg-view-raised p-0.5 border border-solid border-line">
              {[{v:'db',l:'DB Records'},{v:'plivo',l:'Plivo CDR'}].map(opt => (
                <button
                  key={opt.v}
                  type="button"
                  aria-pressed={source === opt.v}
                  onClick={() => {
                    if (source === opt.v) return;
                    setSource(opt.v); setPage(0); setCalls([]); setCdr(null); setSyncError(''); setLogsError(''); setTotal(0); setLoading(true);
                  }}
                  className={`shrink-0 whitespace-nowrap cursor-pointer rounded-md border-0 px-2.5 py-1.5 text-xs font-semibold transition-all ${source === opt.v ? 'bg-view-surface text-view-text shadow-[0_1px_3px_rgba(0,0,0,0.1)]' : 'bg-transparent text-view-muted hover:text-view-text'}`}
                >
                  {opt.l}
                </button>
              ))}
            </div>

            <DateRangePicker
              preset={datePreset}
              startDate={customStartDate}
              endDate={customEndDate}
              allowAllTime={true}
              title="Filter Call Logs by Date (IST)"
              onChange={({ preset, startDate, endDate }) => {
                setDatePreset(preset);
                setCustomStartDate(startDate);
                setCustomEndDate(endDate);
                setPage(0);
              }}
            />
          </>
        }
        actions={
          <>
            <span className="rounded-md bg-view-raised px-2.5 py-1.5 text-xs text-view-muted tabular-nums whitespace-nowrap">
              Total: <strong className="text-view-text">{source === 'plivo' && !cdr ? '—' : total}</strong>
            </span>
            <button
              type="button"
              onClick={() => fetchLogs(source, page, pageSize, datePreset, customStartDate, customEndDate, search)}
              className={UFB_BTN_CLASS}
            >
              <RefreshCw size={14} className={loading ? 'spin' : ''} /> Refresh
            </button>
            <ExportSplitButton
              size="sm"
              label="Export"
              onExportExcel={exportToExcel}
              onExportCsv={exportToCsv}
              exporting={exportingExcel}
              disabled={exportingExcel || (source === 'plivo' && (!cdr || !total || loading))}
              title={source === 'plivo' ? 'Export all filtered saved calls' : selectedCallsMap.size > 0 ? `Export ${selectedCallsMap.size} selected records to Excel or CSV` : 'Export current records to Excel or CSV'}
            />
          </>
        }
        mobileMoreItems={[
          { key: 'refresh_logs', label: 'Refresh', icon: RefreshCw, onClick: () => fetchLogs(source, page, pageSize, datePreset, customStartDate, customEndDate, search) },
          ...(canExport ? [{ key: 'export_excel', label: exportingExcel ? 'Exporting...' : 'Export Excel', icon: FileSpreadsheet, disabled: exportingExcel || (source === 'plivo' && (!cdr || !total || loading)), onClick: exportToExcel }] : [])
        ]}
        viewToggle={<TableViewToggle view={logsView} onChange={setLogsView} style={{ height: 36, boxSizing: 'border-box' }} />}
      />
      </div>

      {sync && <div role="status" className="flex flex-wrap items-center gap-x-[15px] gap-y-[6px] px-[6px] py-[2px] text-[0.82rem] text-view-muted tabular-nums">
        <strong className={sync.status === 'failed' ? 'text-[var(--spc-view-danger)]' : 'text-view-text'}>
          {syncing ? 'Syncing…' : ({ running:'Sync in progress', pending:'Sync pending', synced:'Synced', failed:'Sync failed · showing saved calls' })[sync.status]}
        </strong>
        <span>Last sync {sync.lastSuccess ? `${fmtDate(sync.lastSuccess)} IST` : 'pending'}</span>
        {sync.importing && <span>History import pending{sync.historyFrom ? ` · loaded back to ${fmtDate(sync.historyFrom)} IST` : ''}</span>}
        <span>Inbound <strong>{cdr.incoming}</strong></span>
        <span>Outbound <strong>{cdr.outgoing}</strong></span>
        <span>Duration <strong>{fmtDur(cdr.duration)}</strong></span>
        <span>Cost <strong>{Object.entries(cdr.costs || {}).map(([unit, amount]) => cdrCost(amount, unit)).join(' + ') || '—'}</strong></span>
        {sync.canSync && <button type="button" disabled={loading || syncing || sync.status === 'running'} onClick={syncNow}
          className="ml-auto cursor-pointer rounded-md border border-solid border-view-border bg-view-surface px-[10px] py-[5px] font-semibold text-view-text hover:bg-view-canvas disabled:cursor-not-allowed disabled:opacity-60">
          {syncing ? 'Syncing…' : 'Sync Now'}
        </button>}
      </div>}
      {source === 'plivo' && syncError && <div role="alert" className="text-[var(--spc-view-danger)]">{syncError}</div>}
      {logsError && <div role="alert" className="p-3 text-[var(--spc-view-danger)]">{logsError}</div>}
      {/* Multi-Page Persistent Selection Banner */}
      {source === 'db' && selectedCallsMap.size > 0 && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-solid border-[var(--spc-view-success-border)] bg-[var(--spc-view-success-bg)] px-5 py-[0.65rem] shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
          <div className="flex items-center gap-2 text-[0.85rem] font-bold text-[var(--spc-view-success)] tabular-nums">
            <CheckCircle size={17} color="#059669" />
            <span>{selectedCallsMap.size} call record{selectedCallsMap.size > 1 ? 's' : ''} selected across pages</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canExport && (
              <button
                onClick={openDownloadSpeedModal}
                disabled={isZipping}
                className={`flex items-center gap-[0.4rem] rounded-md border-0 px-[0.85rem] py-[0.4rem] text-[0.82rem] font-semibold text-white shadow-[0_1px_2px_rgba(0,0,0,0.05)] hover:opacity-90 ${isZipping ? 'cursor-not-allowed bg-[#64748b]' : 'cursor-pointer bg-[var(--spc-view-success-fill)]'}`}
              >
                <Download size={13} /> {isZipping ? 'Zipping in Background (See Widget)...' : `Download Recordings ZIP (${Array.from(selectedCallsMap.values()).filter(c => c.recording_url).length})`}
              </button>
            )}
            <ExportSplitButton
              size="sm"
              label="Export"
              onExportExcel={exportToExcel}
              onExportCsv={exportToCsv}
              exporting={exportingExcel}
              disabled={exportingExcel}
              title={`Export ${selectedCallsMap.size} selected records to Excel or CSV`}
            />
            <button
              onClick={() => setSelectedCallsMap(new Map())}
              className="cursor-pointer rounded-md border border-solid border-[var(--spc-view-danger-border)] bg-view-surface px-3 py-[0.4rem] text-[0.82rem] font-semibold text-[var(--spc-view-danger)] hover:bg-[var(--spc-view-danger-bg)]"
            >
              Clear Selection
            </button>
          </div>
        </div>
      )}

        {/* Main Table */}
        <div data-admin-list>
          <div data-admin-scroll role="region" aria-label="Call records" tabIndex={0}>
            <MobileTableView id="CallCenter/CallAdminModule-3" view={logsView} hideToggle={true}><table data-column-resize-managed="true" className="w-full table-fixed border-collapse" style={{ minWidth: source === 'db' ? `${Math.max(1400, dbColResize.getTotalTableWidth() + 40)}px` : `${Math.max(900, plivoColResize.getTotalTableWidth())}px` }}>
              <thead style={stickyHeader}>
                <tr className="border-0 border-b border-solid border-view-border text-[0.78rem] uppercase text-muted">
                  {source === 'db' && (
                    <th style={stickyHeader} className="box-border w-[40px] px-[10px] py-[8px] text-center">
                      <input
                        type="checkbox"
                        checked={isAllCurrentPageSelected}
                        onChange={toggleSelectAllCurrentPage}
                        className="cursor-pointer border-0"
                        title="Select / Deselect all records on this page"
                      />
                    </th>
                  )}
                  {source === 'db' ? [
                    { id: 'time', label: 'Time (IST)' },
                    { id: 'call_uuid', label: 'CallUUID' },
                    { id: 'agent', label: 'Agent' },
                    { id: 'customer', label: 'Customer' },
                    { id: 'direction', label: 'Direction' },
                    { id: 'status', label: 'Status' },
                    { id: 'start_time', label: 'StartTime (IST)' },
                    { id: 'answer_time', label: 'AnswerTime (IST)' },
                    { id: 'end_time', label: 'EndTime (IST)' },
                    { id: 'ringing', label: 'Ringing (s)' },
                    { id: 'talk', label: 'Talk (s)' },
                    { id: 'recording', label: 'Recording' },
                    { id: 'room', label: 'Room' }
                  ].map(h => (
                    <th key={h.id} className="box-border px-[10px] py-[8px] text-left align-middle font-bold" style={{ width: h.id === 'room' ? undefined : dbColResize.colWidths[h.id], minWidth: CALL_ADMIN_DB_MIN_COL_WIDTHS[h.id], ...stickyHeader }}>
                      <div className="flex items-center justify-between pr-2">
                        <span className="whitespace-normal break-words text-[0.78rem] leading-[1.25]">{h.label}</span>
                      </div>
                      {h.id !== 'room' && <ColumnResizer colKey={h.id} isResizing={dbColResize.resizingCol === h.id} onResizeStart={dbColResize.handleResizeStart} onReset={dbColResize.resetColWidth} />}
                    </th>
                  )) : [
                    { id: 'time', label: 'Time (IST)' },
                    { id: 'call_uuid', label: 'Call UUID' },
                    { id: 'from', label: 'From' },
                    { id: 'to', label: 'To' },
                    { id: 'direction', label: 'Direction' },
                    { id: 'duration', label: 'Duration' },
                    { id: 'hangup', label: 'Hangup Cause' },
                    { id: 'cost', label: 'Cost' }
                  ].map((h, index, columns) => (
                    <th key={h.id} className={`box-border px-[10px] py-[8px] text-left align-middle font-bold ${h.id === 'cost' ? 'overflow-hidden' : ''}`} style={{ width: index === columns.length - 1 ? undefined : plivoColResize.colWidths[h.id], minWidth: CALL_ADMIN_PLIVO_MIN_COL_WIDTHS[h.id], ...stickyHeader }}>
                      <div className="flex items-center justify-between pr-2">
                        <span className="whitespace-normal break-words text-[0.78rem] leading-[1.25]">{h.label}</span>
                      </div>
                      {index < columns.length - 1 && <ColumnResizer colKey={h.id} isResizing={plivoColResize.resizingCol === h.id} onResizeStart={plivoColResize.handleResizeStart} onReset={plivoColResize.resetColWidth} />}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {loading && !calls.length ? (
                  <tr><td colSpan={source === 'db' ? 14 : 8} className="px-[10px] py-[8px] text-center"><Loader2 className="spin" size={24} color="#3b82f6" /></td></tr>
                ) : filtered.length === 0 ? (
                  <tr><td colSpan={source === 'db' ? 14 : 8} className="px-[10px] py-[8px] text-center text-view-muted">{emptyLabel}</td></tr>
                ) : source === 'db' ? filtered.map((c, i) => {
                  const rowSelectId = c.id || c.call_uuid || `row-${i}`;
                  const rowKey = `db-${c.id || c.agent_call_uuid || c.customer_call_uuid || i}`;
                  return (
                    <tr key={rowKey} className={`border-0 border-b border-solid border-view-border ${i % 2 === 0 ? 'bg-view-surface' : 'bg-view-canvas'}`}>
                      <td className="box-border w-[40px] px-[10px] py-[8px] text-center">
                        <input
                          type="checkbox"
                          checked={selectedCallsMap.has(rowSelectId)}
                          onChange={() => toggleSelectRow(c, rowSelectId)}
                          className="cursor-pointer border-0"
                        />
                      </td>
                      <td className="box-border overflow-hidden text-ellipsis whitespace-nowrap px-[10px] py-[8px] text-[0.82rem] text-view-muted tabular-nums">{fmtDate(c.created_at)}</td>
                      <td className="box-border overflow-hidden text-ellipsis whitespace-nowrap px-[10px] py-[8px] font-mono text-[0.72rem] text-view-muted" title={c.agent_call_uuid}>{c.agent_call_uuid || '—'}</td>
                      <td className="box-border overflow-hidden text-ellipsis whitespace-nowrap px-[10px] py-[8px] text-[0.85rem] font-semibold">{c.call_agents?.display_name || '—'}</td>
                      <td className="box-border break-all md:overflow-hidden md:text-ellipsis md:whitespace-nowrap px-[10px] py-[8px] font-mono text-[0.82rem] tabular-nums">{c.customer_number || '—'}</td>
                      <td className="box-border whitespace-nowrap px-[10px] py-[8px]">{directionBadge(c.direction || 'outbound')}</td>
                      <td className="box-border whitespace-nowrap px-[10px] py-[8px]">{callStatusBadge(c.status)}</td>
                      <td className="box-border overflow-hidden text-ellipsis whitespace-nowrap px-[10px] py-[8px] text-[0.82rem] text-view-muted tabular-nums">{fmtDate(c.start_time)}</td>
                      <td className="box-border overflow-hidden text-ellipsis whitespace-nowrap px-[10px] py-[8px] text-[0.82rem] text-view-muted tabular-nums">{fmtDate(c.agent_answer_time || c.customer_answer_time)}</td>
                      <td className="box-border overflow-hidden text-ellipsis whitespace-nowrap px-[10px] py-[8px] text-[0.82rem] text-view-muted tabular-nums">{fmtDate(c.end_time)}</td>
                      <td className="box-border overflow-hidden text-ellipsis whitespace-nowrap px-[10px] py-[8px] text-[0.82rem] text-view-muted tabular-nums">{c.ringing_duration_sec != null ? `${c.ringing_duration_sec}s` : '—'}</td>
                      <td className="box-border overflow-hidden text-ellipsis whitespace-nowrap px-[10px] py-[8px] text-[0.82rem] text-view-muted tabular-nums">{c.talk_duration_sec != null ? `${c.talk_duration_sec}s` : '—'}</td>
                      <td className="box-border whitespace-nowrap px-[10px] py-[8px] text-[0.82rem]">
                        {c.recording_url ? (
                          <div className="flex items-center gap-2">
                            <button
                              onClick={() => togglePlay(c.id, c.recording_url)}
                              className={`inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border-0 text-[var(--crm-theme-on-accent,#ffffff)] shadow-[0_1px_3px_rgba(0,0,0,0.1)] transition-all hover:opacity-90 ${playingCallId === c.id ? 'bg-[var(--spc-view-danger-fill)]' : 'bg-[var(--spc-view-action,var(--accent-color))]'}`}
                              title={playingCallId === c.id ? "Pause Recording" : "Play Recording"}
                            >
                              {playingCallId === c.id ? <Pause size={12} /> : <Play size={12} />}
                            </button>

                            <a
                              href={c.recording_url}
                              download={`recording_${c.id || i}.mp3`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-solid border-view-border bg-view-surface text-view-muted shadow-[0_1px_3px_rgba(0,0,0,0.05)] transition-all hover:border-[var(--spc-view-info)] hover:text-[var(--spc-view-info)]"
                              title="Download Recording"
                            >
                              <Download size={12} />
                            </a>
                          </div>
                        ) : '—'}
                      </td>
                      <td className="box-border overflow-hidden text-ellipsis whitespace-nowrap px-[10px] py-[8px] font-mono text-[0.72rem] text-view-muted">{c.room_name || '—'}</td>
                    </tr>
                  );
                }) : filtered.map((c, i) => {
                  const rowKey = `plivo-${c.call_uuid || c.id || i}`;
                  return (
                    <tr key={rowKey} className={`border-0 border-b border-solid border-view-border ${i % 2 === 0 ? 'bg-view-surface' : 'bg-view-canvas'}`}>
                      <td className="box-border overflow-hidden text-ellipsis whitespace-nowrap px-[10px] py-[8px] text-[0.82rem] text-view-muted tabular-nums">{fmtDate(c.initiation_time || c.end_time)}</td>
                      <td className="box-border px-[10px] py-[8px] font-mono text-[0.78rem] [overflow-wrap:anywhere]">{c.call_uuid || '—'}</td>
                      <td className="box-border break-all md:overflow-hidden md:text-ellipsis md:whitespace-nowrap px-[10px] py-[8px] font-mono text-[0.82rem] tabular-nums">{c.from_number || '—'}</td>
                      <td className="box-border break-all md:overflow-hidden md:text-ellipsis md:whitespace-nowrap px-[10px] py-[8px] font-mono text-[0.82rem] tabular-nums">{c.to_number || '—'}</td>
                      <td className="box-border whitespace-nowrap px-[10px] py-[8px]">{directionBadge(c.call_direction)}</td>
                      <td className="box-border whitespace-nowrap px-[10px] py-[8px] text-[0.82rem] tabular-nums">{fmtDur(c.call_duration)}</td>
                      <td className="box-border overflow-hidden text-ellipsis whitespace-nowrap px-[10px] py-[8px] text-[0.8rem] text-[var(--spc-view-danger)]">{c.hangup_cause_name || '—'}</td>
                      <td className="box-border whitespace-nowrap px-[10px] py-[8px] text-[0.8rem] text-view-muted tabular-nums">{cdrCost(c.total_amount, c.currency)}</td>
                    </tr>
                  );
                })}
              </tbody>
          </table></MobileTableView>
        </div>

        {isCdrAll && hasMore && cdr && <button type="button" disabled={loading}
          onClick={() => fetchLogs(source, page, pageSize, datePreset, customStartDate, customEndDate, search, cdr)}
          className="cursor-pointer border border-solid border-view-border bg-view-surface p-2 text-view-text hover:bg-view-canvas disabled:cursor-not-allowed disabled:opacity-60">
          {loading ? 'Loading…' : `Load next ${Math.min(500, total - calls.length)} · ${calls.length} of ${total} loaded`}
        </button>}
        <CallCenterPagination total={isCdrAll ? calls.length : total} page={page} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={setPageSize} disabled={loading} hasMore={source === 'plivo' && !isCdrAll && hasMore} />
      </div>

      {/* Parallel Download Speed Selector Modal */}
      {showSpeedModal && (
        <div className="fixed inset-0 z-[99999] flex items-center justify-center bg-[rgba(15,23,42,0.65)] p-4 backdrop-blur-[4px]">
          <div className="w-[520px] max-w-full overflow-hidden rounded-[16px] border border-solid border-view-border bg-view-surface shadow-[0_20px_40px_rgba(0,0,0,0.2)]">
            {/* Header */}
            <div className="flex items-center justify-between border-0 border-b border-solid border-view-border bg-view-canvas px-4 md:px-5 py-3.5 md:py-4">
              <div>
                <h3 className="m-0 text-[15px] md:text-[1rem] font-bold text-view-text">
                  Select Download Speed (Parallel Streams)
                </h3>
                <p className="m-0 mt-[0.2rem] text-[0.78rem] text-view-muted">
                  Selected: <strong>{Array.from(selectedCallsMap.values()).filter(c => c.recording_url).length} recordings</strong> with audio
                </p>
              </div>
              <button
                onClick={() => setShowSpeedModal(false)}
                className="cursor-pointer border-0 bg-transparent p-1 text-[1.2rem] text-view-muted hover:text-view-text"
              >
                ✕
              </button>
            </div>

            {/* Options Body */}
            <div className="flex flex-col gap-[0.7rem] p-4 md:p-5">
              {[
                { id: '1', label: 'Single File (1x Slow Speed 1Mbps)' },
                { id: '5', label: '5 Files Parallel (5x Faster Mobile Data Speed 5Mbps)' },
                { id: '10', label: '10 Files Parallel (Recommended - 10x Faster 10Mbps)' },
                { id: '25', label: '25+ Files Parallel (Ultra Fast - 25Mbps)' },
                { id: 'custom', label: 'Custom Speed (Aap khud number daal sakte hain, jaise 6, 10, 15)' }
              ].map(opt => (
                <label
                  key={opt.id}
                  className={`flex cursor-pointer items-center gap-3 rounded-[10px] border-[1.5px] border-solid px-4 py-3 transition-all duration-150 ease-in-out ${
                    selectedSpeed === opt.id
                      ? 'border-[var(--spc-view-info-border)] bg-[var(--spc-view-info-bg)]'
                      : 'border-view-border bg-view-surface hover:bg-view-canvas'
                  }`}
                >
                  <input
                    type="radio"
                    name="downloadSpeed"
                    value={opt.id}
                    checked={selectedSpeed === opt.id}
                    onChange={() => setSelectedSpeed(opt.id)}
                    className="h-4 w-4 cursor-pointer border-0 accent-[#2563eb]"
                  />
                  <span className={`text-[0.85rem] ${selectedSpeed === opt.id ? 'font-bold text-[var(--spc-view-info)]' : 'font-medium text-view-text'}`}>
                    {opt.label}
                  </span>
                </label>
              ))}

              {selectedSpeed === 'custom' && (
                <div className="-mt-[0.2rem] pl-[2.2rem]">
                  <input
                    type="number"
                    min="1"
                    max="50"
                    value={customSpeed}
                    onChange={e => setCustomSpeed(e.target.value)}
                    placeholder="Streams count (e.g. 15)"
                    className="box-border w-full sm:w-[180px] rounded-md border border-solid border-view-border bg-view-surface px-3 py-[0.45rem] text-[0.85rem] text-view-text"
                  />
                  <span className="ml-2 text-[0.75rem] text-view-muted">Max 50 streams</span>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="flex flex-wrap justify-end gap-2 md:gap-3 border-0 border-t border-solid border-view-border bg-view-canvas px-4 md:px-5 py-[0.85rem]">
              <button
                onClick={() => setShowSpeedModal(false)}
                className="cursor-pointer rounded-md border border-solid border-view-border bg-view-surface px-4 py-2 text-[0.85rem] font-semibold text-view-muted hover:bg-view-raised"
              >
                Cancel
              </button>
              <button
                onClick={startBulkRecordingsZip}
                className="flex cursor-pointer items-center gap-[0.4rem] rounded-md border-0 bg-[var(--spc-view-success-fill)] px-5 py-2 text-[0.85rem] font-bold text-white shadow-[0_2px_4px_rgba(5,150,105,0.3)] hover:opacity-90"
              >
                <Download size={14} /> Start Fast Download
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Tab: Live Monitor ─────────────────────────────────────────
function TabMonitor({ agents, onRefresh }) {
  const [refreshing, setRefreshing] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);

  useEffect(() => {
    if (!autoRefresh) return;
    const t = setInterval(onRefresh, 10000);
    return () => clearInterval(t);
  }, [autoRefresh, onRefresh]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await onRefresh();
    setRefreshing(false);
  };

  const groups = {
    available: agents.filter(a => a.status === 'available'),
    on_call:   agents.filter(a => a.status === 'on_call' || a.status === 'busy'),
    offline:   agents.filter(a => a.status === 'offline'),
  };

  return (
    <div data-admin-stack>
      {/* Header controls */}
      <div data-admin-bar>
        <div className="flex flex-wrap items-center gap-[0.6rem]">
          <div className={`h-[10px] w-[10px] animate-pulse rounded-full shadow-[0_0_0_3px_#bbf7d0] ${autoRefresh ? 'bg-[var(--spc-view-success-fill)]' : 'bg-view-muted'}`} />
          <span className="font-semibold text-view-text">Live Agent Monitor</span>
          <span className="text-[0.8rem] text-view-muted">{autoRefresh ? 'Every 10s' : 'Auto refresh off'}</span>
        </div>
        <div className="flex items-center gap-3">
          <label className="flex cursor-pointer items-center gap-2 text-[0.85rem] text-view-muted">
            <input type="checkbox" checked={autoRefresh} onChange={e => setAutoRefresh(e.target.checked)} className="border-0" />
            Auto Refresh
          </label>
          <button onClick={handleRefresh} className="flex cursor-pointer items-center gap-[0.4rem] rounded-lg border-0 bg-view-raised px-4 py-2 text-[0.85rem] font-medium text-view-text hover:opacity-90">
            <RefreshCw size={14} className={refreshing?'spin':''} /> Refresh
          </button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 lux-stagger">
        <ExecutiveKpiCard
          label="Total Agents"
          value={agents.length}
          tone="blue"
          icon={Users}
        />
        <ExecutiveKpiCard
          label="Available"
          value={groups.available.length}
          tone="emerald"
          icon={CheckCircle}
        />
        <ExecutiveKpiCard
          label="On Call"
          value={groups.on_call.length}
          tone="violet"
          icon={PhoneCall}
        />
        <ExecutiveKpiCard
          label="Offline"
          value={groups.offline.length}
          tone="slate"
          icon={PhoneOff}
        />
      </div>

      {/* Agent cards */}
      <div data-monitor-grid>
        {agents.map((agent, aIdx) => {
          const borderCls = agent.status === 'available' ? 'border-l-[#16a34a]!' : agent.status === 'on_call' || agent.status === 'busy' ? 'border-l-[#7c3aed]!' : 'border-l-[#94a3b8]!';
          return (
            <div key={agent.id || `agent-card-${aIdx}`} className={borderCls}>
              <div className="mb-[6px] flex items-start justify-between">
                <div>
                  <div className="text-[0.88rem] font-bold text-view-text">{agent.display_name}</div>
                  <div className="mt-[0.15rem] text-[0.75rem] text-view-muted">{agent.default_calling_mode === 'browser_webrtc' ? 'Browser' : agent.default_calling_mode === 'mobile' ? 'Mobile' : 'External'}</div>
                </div>
                {statusBadge(agent.status)}
              </div>
              <div title={agent.plivo_sip_uri} className="overflow-hidden text-ellipsis whitespace-nowrap font-mono text-[0.78rem] text-view-muted">
                {agent.plivo_sip_uri || 'No SIP endpoint assigned'}
              </div>
              {agent.mobile_number && (
                <div className="mt-1 text-[0.78rem] text-view-muted tabular-nums">{agent.mobile_number}</div>
              )}
            </div>
          );
        })}
        {agents.length === 0 && (
          <div className="col-span-full p-4 text-center text-view-muted">No agents to monitor.</div>
        )}
      </div>
    </div>
  );
}

// ── Tab: Telephony & Seats (Workspace Telephony Authorization - Single Workspace) ───────
function TabTelephonyGatewaySingle({ userCompany = '', tenantId = null, onRefresh = null }) {
  const [loading, setLoading] = useState(true);
  const [telephonyMode, setTelephonyMode] = useState('managed'); // 'byoc' | 'managed'
  const [plivoAuthId, setPlivoAuthId] = useState('');
  const [plivoAuthToken, setPlivoAuthToken] = useState('');
  const [callerId, setCallerId] = useState('');
  const [callingSeatLimit, setCallingSeatLimit] = useState(5);
  const [seatQuota, setSeatQuota] = useState(null);
  const [showAuthToken, setShowAuthToken] = useState(false);
  const [testingConnection, setTestingConnection] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  const fetchTelephonySettings = useCallback(() => {
    setLoading(true);
    fetch(`/api/plivo/admin/settings?company=${encodeURIComponent(userCompany || '')}&tenant_id=${tenantId || ''}`)
      .then(r => r.json())
      .then(d => {
        setTelephonyMode(d.telephonyMode || (d.isSwan ? 'managed' : (d.plivoAuthId ? 'byoc' : 'managed')));
        setPlivoAuthId(d.plivoAuthId || '');
        setPlivoAuthToken(d.plivoAuthToken || '');
        setCallerId(d.callerId || d.fromNumber || '');
        setCallingSeatLimit(d.callingSeatLimit || (d.isSwan ? 300 : 5));
        if (d.seatQuota) setSeatQuota(d.seatQuota);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [userCompany, tenantId]);

  useEffect(() => {
    fetchTelephonySettings();
  }, [fetchTelephonySettings]);

  const handleTestConnection = async () => {
    setTestingConnection(true);
    setTestResult(null);
    try {
      const res = await fetch('/api/plivo/admin/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'test_connection',
          company: userCompany,
          tenantId,
          plivoAuthId,
          plivoAuthToken
        })
      });
      const data = await res.json();
      setTestResult(data);
    } catch (err) {
      setTestResult({ success: false, error: err.message });
    } finally {
      setTestingConnection(false);
    }
  };

  const handleSave = async (e) => {
    if (e) e.preventDefault();
    setSaving(true);
    setSaveSuccess(false);
    try {
      const res = await fetch('/api/plivo/admin/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company: userCompany,
          tenantId,
          telephonyMode,
          plivoAuthId,
          plivoAuthToken,
          callerId,
          callingSeatLimit: parseInt(callingSeatLimit, 10) || 5
        })
      });
      const data = await res.json();
      if (data.success) {
        setSaveSuccess(true);
        setTimeout(() => setSaveSuccess(false), 4000);
        fetchTelephonySettings();
        if (onRefresh) onRefresh();
      } else {
        alert('Error saving telephony settings: ' + (data.error || 'Unknown error'));
      }
    } catch (err) {
      alert('Error saving telephony settings: ' + err.message);
    }
    setSaving(false);
  };

  if (loading) return <PremiumProgressLoader message="Loading Telephony Gateway" active={loading} />;

  return (
    <div data-admin-stack>
      
      {/* Top Banner & Save Action */}
      <div data-admin-bar>
        <div>
          <h2 className="m-0"><KeyRound size={18} /> Workspace telephony &amp; seats</h2>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {saveSuccess && (
            <span className="flex items-center gap-[0.35rem] rounded-md bg-[var(--spc-view-success-bg)] px-[0.85rem] py-[0.4rem] text-[0.85rem] font-semibold text-[var(--spc-view-success)]">
              <CheckCircle size={16} /> Telephony Settings Saved!
            </span>
          )}
          <button
            onClick={handleSave}
            disabled={saving}
            className={`flex cursor-pointer items-center gap-2 rounded-lg border-0 bg-[var(--spc-view-action,var(--accent-color))] px-[1.4rem] py-[0.6rem] text-[0.88rem] font-bold text-[var(--crm-theme-on-accent,#ffffff)] shadow-[0_2px_4px_rgba(37,99,235,0.2)] hover:bg-[var(--spc-view-action-hover,var(--accent-hover))] ${saving ? 'opacity-70' : 'opacity-100'}`}
          >
            {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
            {saving ? 'Saving...' : 'Save Telephony & Seats'}
          </button>
        </div>
      </div>

      {/* Telephony Gateway & BYOC Configuration Card */}
      <div data-admin-card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="m-0"><ShieldCheck size={17} /> Connection mode</h3>
          </div>
          {seatQuota && (
            <div className="flex items-center gap-2 rounded-lg border border-solid border-[var(--spc-view-info-border)] bg-[var(--spc-view-info-bg)] px-[0.85rem] py-[0.4rem] text-[0.82rem] tabular-nums">
              <Users size={16} color="#2563eb" />
              <span className="font-bold text-[var(--spc-view-info)]">
                Seats used across HQ and branches · {seatQuota.used} / {seatQuota.total}
              </span>
            </div>
          )}
        </div>

        {/* Telephony Mode Selection */}
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,260px),1fr))] gap-[10px]">
          <label
            onClick={() => setTelephonyMode('managed')}
            className={`flex cursor-pointer items-start gap-[10px] rounded-[10px] border-solid px-3 py-[10px] transition-all duration-150 ${
              telephonyMode === 'managed'
                ? 'border-2 border-[var(--spc-view-info-border)] bg-[var(--spc-view-info-bg)]'
                : 'border border-view-border bg-view-canvas hover:bg-view-surface'
            }`}
          >
            <input
              type="radio"
              name="tabTelephonyMode"
              value="managed"
              checked={telephonyMode === 'managed'}
              onChange={() => setTelephonyMode('managed')}
              className="mt-[0.2rem] border-0 accent-[#2563eb]"
            />
            <div>
              <div className="flex items-center gap-[0.4rem] text-[0.9rem] font-bold text-view-text">
                <Cpu size={16} color="#2563eb" /> Managed Telephony (Platform)
              </div>
              <div className="mt-1 text-[0.78rem] leading-[1.4] text-view-muted">
                Use the platform’s Plivo account and assigned SIP endpoints.
              </div>
            </div>
          </label>

          <label
            onClick={() => setTelephonyMode('byoc')}
            className={`flex cursor-pointer items-start gap-[10px] rounded-[10px] border-solid px-3 py-[10px] transition-all duration-150 ${
              telephonyMode === 'byoc'
                ? 'border-2 border-[var(--spc-view-info-border)] bg-[var(--spc-view-info-bg)]'
                : 'border border-view-border bg-view-canvas hover:bg-view-surface'
            }`}
          >
            <input
              type="radio"
              name="tabTelephonyMode"
              value="byoc"
              checked={telephonyMode === 'byoc'}
              onChange={() => setTelephonyMode('byoc')}
              className="mt-[0.2rem] border-0 accent-[#2563eb]"
            />
            <div>
              <div className="flex items-center gap-[0.4rem] text-[0.9rem] font-bold text-view-text">
                <ShieldCheck size={16} color="#16a34a" /> BYOC (Bring Your Own Plivo)
              </div>
              <div className="mt-1 text-[0.78rem] leading-[1.4] text-view-muted">
                Use your own Plivo credentials, numbers and billing account.
              </div>
            </div>
          </label>
        </div>

        {/* BYOC Credentials Form (shown when BYOC is active) */}
        {telephonyMode === 'byoc' && (
          <div className="flex flex-col gap-[10px] rounded-[10px] border border-solid border-view-border bg-view-canvas px-3 py-[10px]">
            <div className="flex flex-wrap items-center justify-between">
              <div className="text-[0.88rem] font-bold text-view-text">
                Plivo API Credentials &amp; Caller ID
              </div>
              <span className="text-[0.75rem] text-view-muted">
                Enter credentials from your Plivo Dashboard (Account &gt; Overview)
              </span>
            </div>

            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-[10px]">
              <div>
                <label className="mb-[0.3rem] block text-[0.8rem] font-semibold text-view-muted">
                  Plivo Auth ID *
                </label>
                <input
                  type="text"
                  placeholder="e.g. MAMJFHXXXXXXXXXXXXXXXX (Alphanumeric Auth ID, not email)"
                  value={plivoAuthId}
                  onChange={e => setPlivoAuthId(e.target.value.trim())}
                  className="box-border w-full rounded-md border border-solid border-view-border bg-view-surface px-[0.8rem] py-[0.55rem] font-mono text-[0.85rem] text-view-text"
                />
                <span className="mt-[0.2rem] block text-[0.72rem] text-view-muted">
                  Copy your Auth ID from Plivo Console (do not enter your email address).
                </span>
              </div>

              <div>
                <div className="mb-[0.3rem] flex items-center justify-between">
                  <label className="text-[0.8rem] font-semibold text-view-muted">
                    Plivo Auth Token *
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowAuthToken(!showAuthToken)}
                    className="cursor-pointer border-0 bg-transparent text-[0.72rem] text-[var(--spc-view-info)] hover:underline"
                  >
                    {showAuthToken ? 'Hide' : 'Show'}
                  </button>
                </div>
                <input
                  type={showAuthToken ? 'text' : 'password'}
                  placeholder="e.g. NTdiOWXXXXXXXXXXXXXXXXXXXXXXXXXX"
                  value={plivoAuthToken}
                  onChange={e => setPlivoAuthToken(e.target.value.trim())}
                  className="box-border w-full rounded-md border border-solid border-view-border bg-view-surface px-[0.8rem] py-[0.55rem] font-mono text-[0.85rem] text-view-text"
                />
              </div>

              <div>
                <label className="mb-[0.3rem] block text-[0.8rem] font-semibold text-view-muted">
                  Caller ID (From Phone Number) *
                </label>
                <input
                  type="text"
                  placeholder="e.g. +918035340622"
                  value={callerId}
                  onChange={e => setCallerId(e.target.value.trim())}
                  className="box-border w-full rounded-md border border-solid border-view-border bg-view-surface px-[0.8rem] py-[0.55rem] font-mono text-[0.85rem] text-view-text"
                />
                <span className="mt-[0.2rem] block text-[0.72rem] text-view-muted">
                  Purchased Plivo number with country code (used as outgoing Caller ID).
                </span>
              </div>
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-[10px]">
              <button
                type="button"
                onClick={handleTestConnection}
                disabled={testingConnection || !plivoAuthId || !plivoAuthToken}
                className={`flex cursor-pointer items-center gap-[0.4rem] rounded-md border border-solid border-view-border bg-view-surface px-4 py-2 text-[0.82rem] font-semibold text-view-text hover:bg-view-raised ${testingConnection || !plivoAuthId || !plivoAuthToken ? 'opacity-60' : 'opacity-100'}`}
              >
                {testingConnection ? <Loader2 size={14} className="spin" /> : <Activity size={14} color="#2563eb" />}
                {testingConnection ? 'Testing Connection...' : 'Test Plivo Connection'}
              </button>

              {testResult && (
                <div className={`flex items-center gap-[0.4rem] rounded-md px-3 py-[0.4rem] text-[0.8rem] font-semibold ${testResult.success ? 'bg-[var(--spc-view-success-bg)] text-[var(--spc-view-success)]' : 'bg-[var(--spc-view-danger-bg)] text-[var(--spc-view-danger)]'}`}>
                  {testResult.success ? <CheckCircle size={14} /> : <XCircle size={14} />}
                  <span>{testResult.success ? `Connected! Account: ${testResult.accountName || 'Active'}` : `Failed: ${testResult.error}`}</span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Calling Seat Quota Setting */}
        <div className="flex flex-wrap items-center justify-between gap-[10px] rounded-[10px] border border-solid border-view-border bg-view-canvas px-3 py-[10px]">
          <div>
            <div className="flex items-center gap-[0.4rem] text-[0.9rem] font-bold text-view-text">
              <Users size={16} color="#7c3aed" /> Workspace Calling Seat Allocation
            </div>
            <div className="mt-[0.2rem] text-[0.78rem] leading-[1.4] text-view-muted">
              Maximum concurrent agents across HQ and all branches.
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-[0.82rem] font-semibold text-view-muted">Seat Limit:</span>
            <input
              type="number" aria-label="Calling seat limit"
              min="1"
              max="500"
              value={callingSeatLimit}
              onChange={e => setCallingSeatLimit(Math.max(1, parseInt(e.target.value, 10) || 1))}
              className="box-border w-[90px] rounded-md border border-solid border-view-border bg-view-surface px-[0.65rem] py-[0.45rem] text-center text-[0.9rem] font-bold text-view-text tabular-nums"
            />
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Tab: Telephony & Seats (SaaS Multi-Tenant Master Admin Management) ───────
function TabTelephonyGatewaySaaS({ userCompany = '', tenantId = null, onRefresh = null }) {
  const [tenants, setTenants] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState('all'); // 'all' | 'managed' | 'byoc'
  const [filterStatus, setFilterStatus] = useState('all');
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(getCrmDefaultPageSize);
  // Edit Modal State
  const [editingTenant, setEditingTenant] = useState(null);
  const [editForm, setEditForm] = useState({
    telephonyMode: 'managed',
    plivoAuthId: '',
    plivoAuthToken: '',
    callerId: '',
    defaultForward: '',
    callingSeatLimit: 5
  });
  const [showEditToken, setShowEditToken] = useState(false);
  const [editSaving, setEditSaving] = useState(false);
  const [editSuccessMsg, setEditSuccessMsg] = useState('');
  const [editErrorMsg, setEditErrorMsg] = useState('');

  // Row Test Connection State
  const [testingTenantId, setTestingTenantId] = useState(null);
  const [testNotice, setTestNotice] = useState(null);

  // Column Resizing (Lead Data Pattern)
  const {
    colWidths,
    resizingCol,
    handleResizeStart,
    resetColWidth,
    getTotalTableWidth
  } = useTableColumnResize(
    'calladmin_saas_telephony_col_widths_v2',
    CALL_ADMIN_TELEPHONY_DEFAULT_COL_WIDTHS,
    CALL_ADMIN_TELEPHONY_MIN_COL_WIDTHS
  );

  const fetchAllTenantsTelephony = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/plivo/admin/settings?all_tenants=true');
      const data = await res.json();
      if (data.success && Array.isArray(data.tenants)) {
        setTenants(data.tenants);
      }
    } catch (err) {
      console.error('Failed to load all tenants telephony:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAllTenantsTelephony();
  }, [fetchAllTenantsTelephony]);

  // Open Edit Modal for a Tenant
  const handleOpenEdit = (t) => {
    setEditingTenant(t);
    setEditForm({
      telephonyMode: t.calling_mode || 'managed',
      plivoAuthId: t.plivoAuthId || '',
      plivoAuthToken: '',
      callerId: t.callerId || '',
      defaultForward: t.defaultForward || '',
      callingSeatLimit: t.calling_seats_limit || 5
    });
    setShowEditToken(false);
    setEditSuccessMsg('');
    setEditErrorMsg('');
  };

  // Test Plivo Connection for a Tenant (Row or inside Modal)
  const handleTestConnection = async (targetAuthId, targetAuthToken, tenantObj) => {
    const tid = tenantObj?.id || 'modal';
    setTestingTenantId(tid);
    setTestNotice(null);
    try {
      const res = await fetch('/api/plivo/admin/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'test_connection',
          company: tenantObj?.name || '',
          tenantId: tenantObj?.id || null,
          plivoAuthId: targetAuthId,
          plivoAuthToken: targetAuthToken
        })
      });
      const data = await res.json();
      setTestNotice({
        tenantId: tid,
        success: data.success,
        message: data.success ? data.message : (data.error || 'Connection failed')
      });
      setTimeout(() => setTestNotice(null), 6000);
    } catch (err) {
      setTestNotice({
        tenantId: tid,
        success: false,
        message: 'Network error: ' + err.message
      });
      setTimeout(() => setTestNotice(null), 6000);
    } finally {
      setTestingTenantId(null);
    }
  };

  // Save Tenant Telephony Configuration
  const handleSaveEdit = async (e) => {
    if (e) e.preventDefault();
    if (!editingTenant) return;
    setEditSaving(true);
    setEditSuccessMsg('');
    setEditErrorMsg('');

    try {
      const res = await fetch('/api/plivo/admin/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_tenant_telephony',
          tenantId: editingTenant.id,
          company: editingTenant.name,
          telephonyMode: editForm.telephonyMode,
          plivoAuthId: editForm.plivoAuthId,
          plivoAuthToken: editForm.plivoAuthToken,
          callerId: editForm.callerId,
          defaultForward: editForm.defaultForward,
          callingSeatLimit: parseInt(editForm.callingSeatLimit, 10) || 5
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to save tenant telephony settings');
      }

      setEditSuccessMsg('Settings saved successfully!');
      setTimeout(() => {
        setEditingTenant(null);
        setEditSuccessMsg('');
      }, 1200);

      await fetchAllTenantsTelephony();
      if (onRefresh) onRefresh();
    } catch (err) {
      setEditErrorMsg(err.message);
    } finally {
      setEditSaving(false);
    }
  };

  // Metrics calculation
  const totalTenants = tenants.length;
  const byocCount = tenants.filter(t => t.calling_mode === 'byoc').length;
  const managedCount = tenants.filter(t => t.calling_mode !== 'byoc').length;
  const totalSeats = tenants.reduce((acc, t) => acc + (Number(t.calling_seats_limit) || 5), 0);

  // Filtered tenants list
  const filteredTenants = tenants.filter(t => {
    const q = searchQuery.toLowerCase().trim();
    if (q) {
      const matchName = (t.name || '').toLowerCase().includes(q);
      const matchCode = (t.tenant_code || '').toLowerCase().includes(q);
      const matchAuth = (t.plivoAuthId || '').toLowerCase().includes(q);
      const matchCaller = (t.callerId || '').toLowerCase().includes(q);
      const matchFwd = (t.defaultForward || '').toLowerCase().includes(q);
      if (!matchName && !matchCode && !matchAuth && !matchCaller && !matchFwd) return false;
    }
    if (filterMode !== 'all') {
      const m = t.calling_mode || 'managed';
      if (filterMode === 'byoc' && m !== 'byoc') return false;
      if (filterMode === 'managed' && m === 'byoc') return false;
    }
    if (filterStatus !== 'all') {
      if ((t.status || '').toUpperCase() !== filterStatus) return false;
    }
    return true;
  });
  const safePage = Math.min(page, Math.max(0, Math.ceil(filteredTenants.length / pageSize) - 1));
  const pageTenants = filteredTenants.slice(safePage * pageSize, (safePage + 1) * pageSize);

  if (loading) return <PremiumProgressLoader message="Loading SaaS Multi-Tenant Telephony & Seats" active={loading} />;

  return (
    <div data-admin-stack="tenants">
      {/* Global Notice Toast */}
      {testNotice && (
        <div className={`flex items-center gap-2 rounded-[10px] border border-solid px-5 py-[0.85rem] text-[0.88rem] font-semibold shadow-[0_2px_4px_rgba(0,0,0,0.05)] ${
          testNotice.success
            ? 'border-[var(--spc-view-success-border)] bg-[var(--spc-view-success-bg)] text-[var(--spc-view-success)]'
            : 'border-[var(--spc-view-danger-border)] bg-[var(--spc-view-danger-bg)] text-[var(--spc-view-danger)]'
        }`}>
          {testNotice.success ? <CheckCircle size={18} color="#10b981" /> : <XCircle size={18} color="#ef4444" />}
          <span>{testNotice.message}</span>
        </div>
      )}

      {/* Stats Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 lux-stagger">
        <ExecutiveKpiCard
          label="Registered Tenants"
          value={totalTenants}
          tone="blue"
          icon={Building2}
        />
        <ExecutiveKpiCard
          label="BYOC Direct Plivo"
          value={byocCount}
          tone="violet"
          icon={KeyRound}
        />
        <ExecutiveKpiCard
          label="Managed Gateway"
          value={managedCount}
          tone="sky"
          icon={Cpu}
        />
        <ExecutiveKpiCard
          label="Total Calling Seats"
          value={totalSeats}
          tone="emerald"
          icon={Users}
        />
      </div>

      {/* Global Universal Search & Filter Bar (Tenant Telephony) */}
      <UniversalFilterBar
        className="mb-2"
        searchValue={searchQuery}
        onSearchChange={val => { setSearchQuery(val); setPage(0); }}
        searchPlaceholder="Search tenant name, code, auth ID, phone..."
        searchAriaLabel="Search tenants"
        filterSheetTitle="Telephony Filters"
        moreMenuTitle="Actions"
        activeFilterCount={(filterMode !== 'all' ? 1 : 0) + (filterStatus !== 'all' ? 1 : 0)}
        onReset={() => { setSearchQuery(''); setFilterMode('all'); setFilterStatus('all'); setPage(0); }}
        filters={
          <>
            <select
              aria-label="Telephony mode"
              value={filterMode}
              onChange={e => { setFilterMode(e.target.value); setPage(0); }}
              className={UFB_SELECT_CLASS}
            >
              <option value="all">All Telephony Modes</option>
              <option value="managed">Managed Platform</option>
              <option value="byoc">Client BYOC</option>
            </select>
            <select
              aria-label="Tenant status"
              value={filterStatus}
              onChange={e => { setFilterStatus(e.target.value); setPage(0); }}
              className={UFB_SELECT_CLASS}
            >
              <option value="all">All Statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="TRIAL">Trial</option>
            </select>
          </>
        }
        actions={
          <button type="button" onClick={fetchAllTenantsTelephony} data-refresh-tenants className={UFB_BTN_CLASS}>
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Refresh
          </button>
        }
        mobileMoreItems={[
          { key: 'refresh_tenants', label: 'Refresh', icon: RefreshCw, onClick: fetchAllTenantsTelephony }
        ]}
      />

      {/* Main Table with Interactive Column Resizing (Lead Data Pattern) */}
      <div data-admin-list>
        <div data-admin-scroll role="region" aria-label="Tenant telephony" tabIndex={0}>
          <table data-column-resize-managed="true" className="w-full table-fixed border-collapse" style={{ minWidth: `${getTotalTableWidth()}px` }}>
            <thead style={stickyHeader}>
              <tr className="text-[0.76rem] uppercase tracking-[0.05em] text-view-muted">
                {[
                  { key: 'tenant', label: 'Tenant / Workspace', width: colWidths.tenant || 200 },
                  { key: 'status', label: 'Status', width: colWidths.status || 100 },
                  { key: 'mode', label: 'Telephony Mode', width: colWidths.mode || 130 },
                  { key: 'wallet', label: 'Plivo Wallet', width: colWidths.wallet || 165 },
                  { key: 'auth_id', label: 'Plivo Auth ID', width: colWidths.auth_id || 170 },
                  { key: 'auth_token', label: 'Auth Token', width: colWidths.auth_token || 130 },
                  { key: 'caller_id', label: 'Caller ID (From)', width: colWidths.caller_id || 150 },
                  { key: 'default_forward', label: 'Default Forward', width: colWidths.default_forward || 150 },
                  { key: 'seats', label: 'Calling Seats', width: colWidths.seats || 150 },
                  { key: 'actions', label: 'Actions', width: colWidths.actions || 170 },
                ].map(col => (
                  <th
                    key={col.key}
                    className="box-border px-[10px] py-[8px] text-left font-bold"
                    style={{
                      width: col.key === 'actions' ? undefined : col.width,
                      minWidth: CALL_ADMIN_TELEPHONY_MIN_COL_WIDTHS[col.key],
                      ...stickyHeader
                    }}
                  >
                    <div className="flex items-center justify-between pr-2">
                      <span className="whitespace-normal break-words leading-[1.25]">{col.label}</span>
                    </div>
                    {col.key !== 'actions' && <ColumnResizer
                      colKey={col.key}
                      isResizing={resizingCol === col.key}
                      onResizeStart={handleResizeStart}
                      onReset={resetColWidth}
                    />}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filteredTenants.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-[10px] py-[8px] text-center text-view-muted">
                    No tenants found matching criteria.
                  </td>
                </tr>
              ) : (
                pageTenants.map((t, idx) => {
                  const isByoc = t.calling_mode === 'byoc';
                  const seatsUsed = t.seatQuota?.used || 0;
                  const seatsTotal = t.calling_seats_limit || 5;
                  const isQuotaFull = seatsUsed >= seatsTotal;

                  return (
                    <tr
                      key={t.id || idx}
                      className={`border-0 border-b border-solid border-view-border transition-colors duration-150 ${idx % 2 === 0 ? 'bg-view-surface' : 'bg-view-canvas'}`}
                    >
                      {/* Tenant Name & Code */}
                      <td className="box-border px-[10px] py-[8px] align-top">
                        <div className="break-words text-[0.9rem] font-bold text-view-text">
                          {t.tenant_code}
                        </div>
                        <div className="mt-[0.2rem] text-[0.72rem] text-view-muted [overflow-wrap:anywhere]">
                          {t.name}
                        </div>
                        {t.primary_contact_email && (
                          <div className="mt-[0.2rem] text-[0.74rem] text-view-muted [overflow-wrap:anywhere]">
                            {t.primary_contact_email}
                          </div>
                        )}
                      </td>

                      {/* Status */}
                      <td className="box-border px-[10px] py-[8px] align-top">
                        <span className={`inline-block rounded-md px-[0.55rem] py-[0.2rem] text-[0.72rem] font-bold ${
                          t.status === 'ACTIVE'
                            ? 'bg-[var(--spc-view-success-bg)] text-[var(--spc-view-success)]'
                            : 'bg-[var(--spc-view-warning-bg)] text-[var(--spc-view-warning)]'
                        }`}>
                          {t.status || 'ACTIVE'}
                        </span>
                      </td>

                      {/* Mode */}
                      <td className="box-border px-[10px] py-[8px] align-top">
                        <span className={`inline-flex items-center gap-[0.3rem] rounded-md border border-solid px-[0.6rem] py-1 text-[0.74rem] font-bold ${
                          isByoc
                            ? 'border-[var(--spc-view-violet-border,#d8b4fe)] bg-[var(--spc-view-violet-bg)] text-[var(--spc-view-violet)]'
                            : 'border-[var(--spc-view-info-border)] bg-[var(--spc-view-info-bg)] text-[var(--spc-view-info)]'
                        }`}>
                          {isByoc ? <KeyRound size={12} /> : <Cpu size={12} />}
                          {isByoc ? 'Client BYOC' : 'Managed'}
                        </span>
                      </td>

                      {/* Plivo Wallet Balance */}
                      <td className="box-border px-[10px] py-[8px] align-top">
                        {t.wallet ? (
                          <div className="flex flex-col gap-[0.2rem]">
                            <span className={`inline-flex items-center gap-[0.35rem] whitespace-nowrap rounded-md border border-solid px-[0.6rem] py-1 text-[0.76rem] font-extrabold tabular-nums ${
                              t.wallet.cash_credits > 10
                                ? 'border-[var(--spc-view-success-border)] bg-[var(--spc-view-success-bg)] text-[var(--spc-view-success)]'
                                : (t.wallet.cash_credits > 2
                                  ? 'border-[var(--spc-view-warning-border)] bg-[var(--spc-view-warning-bg)] text-[var(--spc-view-warning)]'
                                  : 'border-[var(--spc-view-danger-border)] bg-[var(--spc-view-danger-bg)] text-[var(--spc-view-danger)]')
                            }`}>
                              💰 {t.wallet.formatted_credits || `₹${(t.wallet.cash_credits * 80).toFixed(2)} ($${t.wallet.cash_credits.toFixed(2)})`}
                            </span>
                            {t.wallet.cash_credits <= 2 && (
                              <span className="text-[0.68rem] font-semibold text-[var(--spc-view-danger)]">
                                ⚠️ Low Balance
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-[0.75rem] italic text-view-muted">
                            {isByoc ? 'Check credentials' : 'Platform Wallet'}
                          </span>
                        )}
                      </td>

                      {/* Plivo Auth ID */}
                      <td className="box-border px-[10px] py-[8px] align-top">
                        {t.plivoAuthId ? (
                          <div className="break-all rounded bg-view-raised px-[0.45rem] py-[0.2rem] font-mono text-[0.78rem] text-view-text">
                            {t.plivoAuthId}
                          </div>
                        ) : (
                          <span className="text-[0.75rem] italic text-view-muted">
                            {isByoc ? 'Not configured' : 'Default Platform Gateway'}
                          </span>
                        )}
                      </td>

                      {/* Auth Token (Masked) */}
                      <td className="box-border px-[10px] py-[8px] align-top">
                        {t.hasCustomToken || t.plivoAuthToken ? (
                          <span className="font-mono text-[0.8rem] font-bold text-[var(--spc-view-success)]">
                            ••••••••••••
                          </span>
                        ) : (
                          <span className="text-[0.75rem] text-view-muted">
                            {isByoc ? 'None' : 'Managed'}
                          </span>
                        )}
                      </td>

                      {/* Caller ID */}
                      <td className="box-border px-[10px] py-[8px] align-top">
                        <div className="text-[0.82rem] font-semibold text-view-text tabular-nums">
                          {t.callerId || process.env.PLIVO_FROM_NUMBER || '+918035340622'}
                        </div>
                      </td>

                      {/* Default Forward */}
                      <td className="box-border px-[10px] py-[8px] align-top">
                        {t.defaultForward ? (
                          <div className="text-[0.82rem] font-semibold text-[var(--spc-view-info)] tabular-nums">
                            {t.defaultForward}
                          </div>
                        ) : (
                          <span className="text-[0.75rem] italic text-view-muted">
                            Not configured
                          </span>
                        )}
                      </td>

                      {/* Calling Seats Quota */}
                      <td className="box-border px-[10px] py-[8px] align-top">
                        <div className="flex flex-col gap-[0.3rem]">
                          <span className={`inline-flex items-center gap-[0.35rem] rounded-md px-[0.55rem] py-[0.2rem] text-[0.75rem] font-bold tabular-nums ${
                            isQuotaFull
                              ? 'bg-[var(--spc-view-danger-bg)] text-[var(--spc-view-danger)]'
                              : 'bg-[var(--spc-view-info-bg)] text-[var(--spc-view-info)]'
                          }`}>
                            <Users size={12} />
                            {seatsUsed} / {seatsTotal} Seats
                          </span>
                          <div className="h-[4px] w-full overflow-hidden rounded-[2px] bg-view-raised">
                            <div
                              className={`h-full ${isQuotaFull ? 'bg-[var(--spc-view-danger-fill)]' : 'bg-[var(--spc-view-action,var(--accent-color))]'}`}
                              style={{ width: `${Math.min(100, Math.round((seatsUsed / seatsTotal) * 100))}%` }}
                            />
                          </div>
                        </div>
                      </td>

                      {/* Actions */}
                      <td className="box-border px-[10px] py-[8px] align-top">
                        <div className="flex flex-wrap gap-[0.4rem]">
                          <button
                            onClick={() => handleOpenEdit(t)}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-md border-0 bg-[var(--spc-view-action,var(--accent-color))] px-[0.65rem] py-[0.35rem] text-[0.75rem] font-bold text-[var(--crm-theme-on-accent,#ffffff)] hover:bg-[var(--spc-view-action-hover,var(--accent-hover))]"
                            title="Edit Telephony Settings & Seat Limits"
                          >
                            <Edit2 size={12} /> Edit
                          </button>
                          <button
                            onClick={() => handleTestConnection(t.plivoAuthId, t.plivoAuthToken, t)}
                            disabled={testingTenantId === t.id}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-solid border-view-border bg-view-raised px-[0.65rem] py-[0.35rem] text-[0.75rem] font-semibold text-view-text hover:bg-view-canvas disabled:cursor-not-allowed disabled:opacity-60"
                            title="Test Plivo Connection Live"
                          >
                            {testingTenantId === t.id ? (
                              <Loader2 size={12} className="animate-spin" />
                            ) : (
                              <Key size={12} />
                            )}
                            Test
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <CallCenterPagination total={filteredTenants.length} page={safePage} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={setPageSize} />
      </div>

      {/* Edit Tenant Telephony Modal */}
      {editingTenant && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-[rgba(15,23,42,0.65)] p-4 backdrop-blur-[4px]">
          <div className="flex max-h-[90vh] w-full max-w-[620px] flex-col overflow-y-auto rounded-[14px] border border-solid border-view-border bg-view-surface shadow-[0_20px_25px_-5px_rgba(0,0,0,0.2)]">
            {/* Modal Header */}
            <div className="flex items-center justify-between border-0 border-b border-solid border-view-border px-4 md:px-6 py-4 md:py-5">
              <div>
                <h3 className="m-0 flex items-center gap-2 text-[15px] md:text-[1.1rem] font-extrabold text-view-text">
                  <Globe size={18} color="#2563eb" /> Edit Telephony &amp; Seats
                </h3>
                <p className="m-0 mt-1 text-[0.82rem] text-view-muted">
                  {editingTenant.name} ({editingTenant.tenant_code})
                </p>
              </div>
              <button
                onClick={() => setEditingTenant(null)}
                className="cursor-pointer border-0 bg-transparent p-1 text-view-muted hover:text-view-text"
              >
                <X size={20} />
              </button>
            </div>

            {/* Modal Form */}
            <form onSubmit={handleSaveEdit} className="flex flex-col gap-4 md:gap-5 p-4 md:p-6">
              {/* Plivo Live Wallet Credits Banner */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-solid border-[var(--spc-view-success-border)] bg-[var(--spc-view-success-bg)] px-3.5 md:px-4 py-[0.75rem] md:py-[0.85rem]">
                <div className="flex items-center gap-[0.6rem]">
                  <span className="text-[1.3rem]">💰</span>
                  <div>
                    <div className="text-[0.72rem] font-bold uppercase text-[var(--spc-view-success)]">Live Plivo Wallet Balance</div>
                    <div className="text-[1.15rem] font-extrabold text-[var(--spc-view-success)] tabular-nums">
                      {editingTenant.wallet?.formatted_credits || (editingTenant.wallet?.cash_credits !== undefined ? `₹${(editingTenant.wallet.cash_credits * 80).toFixed(2)} ($${editingTenant.wallet.cash_credits.toFixed(2)})` : '$0.00')}
                    </div>
                  </div>
                </div>
                <div className="text-right text-[0.75rem] text-[var(--spc-view-success)]">
                  Account: <strong>{editingTenant.wallet?.account_name || editingTenant.name}</strong>
                </div>
              </div>
              {editSuccessMsg && (
                <div className="flex items-center gap-[0.4rem] rounded-lg border border-solid border-[var(--spc-view-success-border)] bg-[var(--spc-view-success-bg)] px-4 py-3 text-[0.85rem] font-semibold text-[var(--spc-view-success)]">
                  <CheckCircle size={16} /> {editSuccessMsg}
                </div>
              )}
              {editErrorMsg && (
                <div className="flex items-center gap-[0.4rem] rounded-lg border border-solid border-[var(--spc-view-danger-border)] bg-[var(--spc-view-danger-bg)] px-4 py-3 text-[0.85rem] font-semibold text-[var(--spc-view-danger)]">
                  <AlertCircle size={16} /> {editErrorMsg}
                </div>
              )}

              {/* Mode Selection */}
              <div>
                <label className="mb-2 block text-[0.82rem] font-bold text-view-text">
                  Telephony Connection Mode
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label
                    onClick={() => setEditForm(p => ({ ...p, telephonyMode: 'managed' }))}
                    className={`flex cursor-pointer items-start gap-2 rounded-lg border-solid p-[0.85rem] ${
                      editForm.telephonyMode === 'managed'
                        ? 'border-2 border-[var(--spc-view-info-border)] bg-[var(--spc-view-info-bg)]'
                        : 'border border-view-border bg-view-canvas hover:bg-view-surface'
                    }`}
                  >
                    <input
                      type="radio"
                      name="modalTelMode"
                      value="managed"
                      checked={editForm.telephonyMode === 'managed'}
                      onChange={() => setEditForm(p => ({ ...p, telephonyMode: 'managed' }))}
                      className="mt-[0.2rem] border-0 accent-[#2563eb]"
                    />
                    <div>
                      <div className="text-[0.85rem] font-bold text-view-text">Managed Platform</div>
                      <div className="mt-[0.15rem] text-[0.74rem] text-view-muted">Shared CRM Plivo Gateway</div>
                    </div>
                  </label>

                  <label
                    onClick={() => setEditForm(p => ({ ...p, telephonyMode: 'byoc' }))}
                    className={`flex cursor-pointer items-start gap-2 rounded-lg border-solid p-[0.85rem] ${
                      editForm.telephonyMode === 'byoc'
                        ? 'border-2 border-[var(--spc-view-info-border)] bg-[var(--spc-view-info-bg)]'
                        : 'border border-view-border bg-view-canvas hover:bg-view-surface'
                    }`}
                  >
                    <input
                      type="radio"
                      name="modalTelMode"
                      value="byoc"
                      checked={editForm.telephonyMode === 'byoc'}
                      onChange={() => setEditForm(p => ({ ...p, telephonyMode: 'byoc' }))}
                      className="mt-[0.2rem] border-0 accent-[#2563eb]"
                    />
                    <div>
                      <div className="text-[0.85rem] font-bold text-view-text">Client BYOC</div>
                      <div className="mt-[0.15rem] text-[0.74rem] text-view-muted">Direct Tenant Plivo Account</div>
                    </div>
                  </label>
                </div>
              </div>

              {/* Plivo Auth ID */}
              <div>
                <label className="mb-[0.35rem] block text-[0.82rem] font-bold text-view-text">
                  Plivo Authentication ID (Auth ID)
                </label>
                <input
                  type="text"
                  placeholder={editForm.telephonyMode === 'byoc' ? 'e.g. MAMZIZNJAZ...' : 'Optional (leave blank for platform default)'}
                  value={editForm.plivoAuthId}
                  onChange={e => setEditForm(p => ({ ...p, plivoAuthId: e.target.value }))}
                  className="box-border w-full rounded-lg border border-solid border-view-border bg-view-canvas px-[0.85rem] py-[0.6rem] font-mono text-[0.88rem] text-view-text"
                />
              </div>

              {/* Plivo Auth Token */}
              <div>
                <div className="mb-[0.35rem] flex items-center justify-between">
                  <label className="text-[0.82rem] font-bold text-view-text">
                    Plivo Authentication Token
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowEditToken(p => !p)}
                    className="flex cursor-pointer items-center gap-1 border-0 bg-transparent text-[0.75rem] font-semibold text-[var(--spc-view-info)] hover:underline"
                  >
                    {showEditToken ? <EyeOff size={14} /> : <Eye size={14} />}
                    {showEditToken ? 'Hide Token' : 'Show Token'}
                  </button>
                </div>
                <input
                  type={showEditToken ? 'text' : 'password'}
                  placeholder={editingTenant.hasCustomToken ? '•••••••••••••••• (Leave blank to keep existing)' : 'Enter Plivo Auth Token'}
                  value={editForm.plivoAuthToken}
                  onChange={e => setEditForm(p => ({ ...p, plivoAuthToken: e.target.value }))}
                  className="box-border w-full rounded-lg border border-solid border-view-border bg-view-canvas px-[0.85rem] py-[0.6rem] font-mono text-[0.88rem] text-view-text"
                />
              </div>

              {/* Caller ID & Default Forward */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="mb-[0.35rem] block text-[0.82rem] font-bold text-view-text">
                    Outgoing Caller ID (From)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. +918035340622"
                    value={editForm.callerId}
                    onChange={e => setEditForm(p => ({ ...p, callerId: e.target.value }))}
                    className="box-border w-full rounded-lg border border-solid border-view-border bg-view-canvas px-[0.85rem] py-[0.6rem] text-[0.88rem] text-view-text tabular-nums"
                  />
                </div>
                <div>
                  <label className="mb-[0.35rem] block text-[0.82rem] font-bold text-view-text">
                    Default Forward Number
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. +919876543210"
                    value={editForm.defaultForward}
                    onChange={e => setEditForm(p => ({ ...p, defaultForward: e.target.value }))}
                    className="box-border w-full rounded-lg border border-solid border-view-border bg-view-canvas px-[0.85rem] py-[0.6rem] text-[0.88rem] text-view-text tabular-nums"
                  />
                </div>
              </div>

              {/* Calling Seats Limit */}
              <div>
                <label className="mb-[0.35rem] block text-[0.82rem] font-bold text-view-text">
                  Assigned Calling Seats Limit (Max Cloud Endpoints)
                </label>
                <div className="flex items-center gap-4">
                  <input
                    type="number"
                    min="1"
                    max="1000"
                    value={editForm.callingSeatLimit}
                    onChange={e => setEditForm(p => ({ ...p, callingSeatLimit: Math.max(1, parseInt(e.target.value, 10) || 1) }))}
                    className="box-border w-[120px] rounded-lg border border-solid border-view-border bg-view-canvas px-[0.85rem] py-[0.6rem] text-center text-[1rem] font-bold text-view-text tabular-nums"
                  />
                  <span className="text-[0.8rem] text-view-muted">
                    This controls the maximum SIP endpoints the tenant can create and concurrent callers allowed.
                  </span>
                </div>
              </div>

              {/* Modal Action Buttons */}
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2.5 md:gap-3 border-0 border-t border-solid border-view-border pt-4">
                <button
                  type="button"
                  onClick={() => handleTestConnection(editForm.plivoAuthId, editForm.plivoAuthToken, editingTenant)}
                  disabled={testingTenantId === 'modal'}
                  className="inline-flex cursor-pointer items-center gap-[0.4rem] rounded-lg border border-solid border-view-border bg-view-canvas px-4 py-[0.6rem] text-[0.85rem] font-semibold text-view-text hover:bg-view-raised disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {testingTenantId === 'modal' ? <Loader2 size={15} className="animate-spin" /> : <Key size={15} />}
                  Test Connection
                </button>

                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={() => setEditingTenant(null)}
                    className="cursor-pointer rounded-lg border border-solid border-view-border bg-view-surface px-5 py-[0.6rem] text-[0.85rem] font-semibold text-view-muted hover:bg-view-canvas"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={editSaving}
                    className={`inline-flex cursor-pointer items-center gap-[0.4rem] rounded-lg border-0 bg-[var(--spc-view-action,var(--accent-color))] px-[1.4rem] py-[0.6rem] text-[0.85rem] font-bold text-[var(--crm-theme-on-accent,#ffffff)] shadow-[0_2px_4px_rgba(37,99,235,0.2)] hover:bg-[var(--spc-view-action-hover,var(--accent-hover))] ${editSaving ? 'opacity-70' : 'opacity-100'}`}
                  >
                    {editSaving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                    {editSaving ? 'Saving...' : 'Save Settings'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Tab: Telephony & Seats (Main Gateway Container with Master Admin Switcher) ──
function TabTelephonyGateway({ userCompany = '', tenantId = null, onRefresh = null, isMasterAdmin = false }) {
  const [viewMode, setViewMode] = useState(isMasterAdmin ? 'all_tenants' : 'single_workspace');

  return (
    <div data-admin-stack="gateway">
      {isMasterAdmin && (
        <div data-admin-bar>
          <h2 className="m-0"><ShieldCheck size={17} /> Master admin</h2>
          <div className="flex max-w-full flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar md:flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setViewMode('all_tenants')}
              className={`flex shrink-0 whitespace-nowrap cursor-pointer items-center gap-[0.4rem] rounded-[7px] border-solid px-[0.95rem] py-[0.45rem] text-[0.82rem] ${
                viewMode === 'all_tenants'
                  ? 'border-2 border-[var(--spc-view-info-border)] bg-[var(--spc-view-info-bg)] font-bold text-[var(--spc-view-info)]'
                  : 'border border-view-border bg-view-surface font-medium text-view-muted hover:bg-view-canvas'
              }`}
            >
              <Globe size={14} /> All tenants
            </button>
            <button
              type="button"
              onClick={() => setViewMode('single_workspace')}
              className={`flex shrink-0 whitespace-nowrap cursor-pointer items-center gap-[0.4rem] rounded-[7px] border-solid px-[0.95rem] py-[0.45rem] text-[0.82rem] ${
                viewMode === 'single_workspace'
                  ? 'border-2 border-[var(--spc-view-info-border)] bg-[var(--spc-view-info-bg)] font-bold text-[var(--spc-view-info)]'
                  : 'border border-view-border bg-view-surface font-medium text-view-muted hover:bg-view-canvas'
              }`}
            >
              <Building2 size={14} /> Workspace ({userCompany || 'Active'})
            </button>
          </div>
        </div>
      )}

      {viewMode === 'all_tenants' && isMasterAdmin ? (
        <TabTelephonyGatewaySaaS userCompany={userCompany} tenantId={tenantId} onRefresh={onRefresh} />
      ) : (
        <TabTelephonyGatewaySingle userCompany={userCompany} tenantId={tenantId} onRefresh={onRefresh} />
      )}
    </div>
  );
}

// ── Tab: Settings ─────────────────────────────────────────────
function TabSettings({ agents = [], userCompany = '', tenantId = null }) {
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [defaultForward, setDefaultForward] = useState('');
  const [routingMode, setRoutingMode] = useState('simultaneous');
  const [stickyAgent, setStickyAgent] = useState(true);
  const [inboundAgentIds, setInboundAgentIds] = useState([]);
  const [agentSearch, setAgentSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  // Telephony Gateway & BYOC State
  const [telephonyMode, setTelephonyMode] = useState('managed'); // 'byoc' | 'managed'
  const [plivoAuthId, setPlivoAuthId] = useState('');
  const [plivoAuthToken, setPlivoAuthToken] = useState('');
  const [callerId, setCallerId] = useState('');
  const [callingSeatLimit, setCallingSeatLimit] = useState(5);
  const [seatQuota, setSeatQuota] = useState(null);
  const [showAuthToken, setShowAuthToken] = useState(false);
  const [testingConnection, setTestingConnection] = useState(false);
  const [testResult, setTestResult] = useState(null);

  const fetchSettings = useCallback(() => {
    setLoading(true);
    fetch(`/api/plivo/admin/settings?company=${encodeURIComponent(userCompany || '')}&tenant_id=${tenantId || ''}`)
      .then(r => r.json())
      .then(d => {
        setSettings(d);
        setDefaultForward(d.defaultForward || '');
        setRoutingMode(d.routingMode || 'simultaneous');
        setStickyAgent(d.stickyAgent !== false);
        setInboundAgentIds(Array.isArray(d.inboundAgentIds) ? d.inboundAgentIds : []);
        setTelephonyMode(d.telephonyMode || (d.isSwan ? 'managed' : (d.plivoAuthId ? 'byoc' : 'managed')));
        setPlivoAuthId(d.plivoAuthId || '');
        setPlivoAuthToken(d.plivoAuthToken || '');
        setCallerId(d.callerId || d.fromNumber || '');
        setCallingSeatLimit(d.callingSeatLimit || (d.isSwan ? 300 : 5));
        if (d.seatQuota) setSeatQuota(d.seatQuota);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [userCompany, tenantId]);

  useEffect(() => {
    fetchSettings();
  }, [fetchSettings]);

  const handleTestConnection = async () => {
    setTestingConnection(true);
    setTestResult(null);
    try {
      const res = await fetch('/api/plivo/admin/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'test_connection',
          company: userCompany,
          tenantId,
          plivoAuthId,
          plivoAuthToken
        })
      });
      const data = await res.json();
      setTestResult(data);
    } catch (err) {
      setTestResult({ success: false, error: err.message });
    } finally {
      setTestingConnection(false);
    }
  };

  const handleSave = async (e) => {
    if (e) e.preventDefault();
    setSaving(true);
    setSaveSuccess(false);
    try {
      const res = await fetch('/api/plivo/admin/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_settings',
          company: userCompany,
          tenantId,
          routingMode,
          stickyAgent,
          inboundAgentIds
        })
      });
      const data = await res.json();
      if (data.success) {
        setSaveSuccess(true);
        setTimeout(() => setSaveSuccess(false), 4000);
        fetchSettings();
      } else {
        alert('Error saving settings: ' + (data.error || 'Unknown error'));
      }
    } catch (err) {
      alert('Error saving settings: ' + err.message);
    }
    setSaving(false);
  };

  // Filter actual human agents
  const humanAgents = (agents || []).filter(a =>
    !a.plivo_username?.startsWith('system_settings_') &&
    a.display_name &&
    !a.display_name.startsWith('System ')
  );

  const filteredAgents = humanAgents.filter(a => {
    const term = (agentSearch || '').toLowerCase();
    return (
      (a.display_name || '').toLowerCase().includes(term) ||
      (a.plivo_sip_uri || '').toLowerCase().includes(term) ||
      (a.plivo_username || '').toLowerCase().includes(term) ||
      (a.agent_code || '').toLowerCase().includes(term)
    );
  });

  const toggleAgent = (agentId) => {
    setInboundAgentIds(prev =>
      prev.includes(agentId) ? prev.filter(id => id !== agentId) : [...prev, agentId]
    );
  };

  const selectAllFiltered = () => {
    const ids = filteredAgents.map(a => a.id);
    setInboundAgentIds(prev => Array.from(new Set([...prev, ...ids])));
  };

  const clearSelection = () => {
    setInboundAgentIds([]);
  };

  if (loading) return <PremiumProgressLoader message="Loading Call Settings" active={loading} />;

  return (
    <div data-admin-stack>
      
      {/* Top Banner & Save Action */}
      <div data-admin-bar>
        <div>
          <h2 className="m-0"><PhoneIncoming size={18} /> Inbound routing <span>{settings?.fromNumber || '+918035340622'}</span></h2>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {saveSuccess && (
            <span className="flex items-center gap-[0.35rem] rounded-md bg-[var(--spc-view-success-bg)] px-[0.85rem] py-[0.4rem] text-[0.85rem] font-semibold text-[var(--spc-view-success)]">
              <CheckCircle size={16} /> Settings Saved!
            </span>
          )}
          <button
            onClick={handleSave}
            disabled={saving}
            className={`flex cursor-pointer items-center gap-2 rounded-lg border-0 bg-[var(--spc-view-action,var(--accent-color))] px-[1.4rem] py-[0.6rem] text-[0.88rem] font-bold text-[var(--crm-theme-on-accent,#ffffff)] shadow-[0_2px_4px_rgba(37,99,235,0.2)] hover:bg-[var(--spc-view-action-hover,var(--accent-hover))] ${saving ? 'opacity-70' : 'opacity-100'}`}
          >
            {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
            {saving ? 'Saving...' : 'Save Routing Rules'}
          </button>
        </div>
      </div>

      <div data-routing-grid>

        {/* Card 1: Routing Mode / Strategy */}
        <div data-admin-card>
          <div>
            <h3 className="m-0"><Radio size={17} /> Ring strategy</h3>
          </div>

          <div className="flex flex-col gap-3">
            {/* Option 1: Simultaneous Ring */}
            <label
              onClick={() => setRoutingMode('simultaneous')}
              className={`flex cursor-pointer items-start gap-2.5! rounded-[10px] border-solid px-3 py-[10px] transition-all duration-150 ${
                routingMode === 'simultaneous'
                  ? 'border-2 border-[var(--spc-view-info-border)] bg-[var(--spc-view-info-bg)]'
                  : 'border border-view-border bg-view-canvas hover:bg-view-surface'
              }`}
            >
              <input
                type="radio"
                name="routingMode"
                value="simultaneous"
                checked={routingMode === 'simultaneous'}
                onChange={() => setRoutingMode('simultaneous')}
                className="mt-[0.2rem] border-0 accent-[#2563eb]"
              />
              <div className="flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[0.9rem] font-bold text-view-text">Simultaneous ring</span>
                  <span className="rounded-full bg-[var(--spc-view-success-bg)] px-2 py-[0.15rem] text-[0.7rem] font-bold text-[var(--spc-view-success)]">Recommended</span>
                </div>
                <div className="mt-1 text-[0.78rem] leading-[1.4] text-view-muted">
                  Ring all eligible agents. The first to answer takes the call.
                </div>
              </div>
            </label>

            {/* Option 2: Round Robin */}
            <label
              onClick={() => setRoutingMode('round_robin')}
              className={`flex cursor-pointer items-start gap-2.5! rounded-[10px] border-solid px-3 py-[10px] transition-all duration-150 ${
                routingMode === 'round_robin'
                  ? 'border-2 border-[var(--spc-view-info-border)] bg-[var(--spc-view-info-bg)]'
                  : 'border border-view-border bg-view-canvas hover:bg-view-surface'
              }`}
            >
              <input
                type="radio"
                name="routingMode"
                value="round_robin"
                checked={routingMode === 'round_robin'}
                onChange={() => setRoutingMode('round_robin')}
                className="mt-[0.2rem] border-0 accent-[#2563eb]"
              />
              <div className="flex-1">
                <span className="text-[0.9rem] font-bold text-view-text">Round robin</span>
                <div className="mt-1 text-[0.78rem] leading-[1.4] text-view-muted">
                  Rotate calls evenly among eligible online agents.
                </div>
              </div>
            </label>

            {/* Option 3: First Available */}
            <label
              onClick={() => setRoutingMode('first_available')}
              className={`flex cursor-pointer items-start gap-2.5! rounded-[10px] border-solid px-3 py-[10px] transition-all duration-150 ${
                routingMode === 'first_available'
                  ? 'border-2 border-[var(--spc-view-info-border)] bg-[var(--spc-view-info-bg)]'
                  : 'border border-view-border bg-view-canvas hover:bg-view-surface'
              }`}
            >
              <input
                type="radio"
                name="routingMode"
                value="first_available"
                checked={routingMode === 'first_available'}
                onChange={() => setRoutingMode('first_available')}
                className="mt-[0.2rem] border-0 accent-[#2563eb]"
              />
              <div className="flex-1">
                <span className="text-[0.9rem] font-bold text-view-text">First Available Agent</span>
                <div className="mt-1 text-[0.78rem] leading-[1.4] text-view-muted">
                  Send each call to the first agent who is ready.
                </div>
              </div>
            </label>
          </div>

          {/* Sticky Agent Toggle */}
          <div className="mt-2 flex items-center justify-between gap-[10px] rounded-[10px] border border-solid border-view-border bg-view-canvas px-3 py-[10px]">
            <div>
              <div className="flex items-center gap-[0.4rem] text-[0.88rem] font-bold text-view-text">
                <PhoneCall size={16} color="#7c3aed" /> Sticky agent routing
              </div>
              <div className="mt-[0.2rem] text-[0.78rem] leading-[1.4] text-view-muted">
                Try the assigned or last agent first. If offline, ring the inbound group.
              </div>
            </div>
            <button
              type="button" aria-label="Sticky agent routing" aria-pressed={stickyAgent}
              onClick={() => setStickyAgent(!stickyAgent)}
              className="shrink-0 cursor-pointer border-0 bg-transparent p-0"
            >
              {stickyAgent ? <ToggleRight size={38} color="#2563eb" /> : <ToggleLeft size={38} color="#94a3b8" />}
            </button>
          </div>
        </div>

        {/* Card 2: Option 4 - Dedicated Inbound Telecallers Selection */}
        <div data-admin-card>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="m-0"><Users size={17} /> Inbound agents</h3>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={selectAllFiltered}
                className="cursor-pointer rounded-md border border-solid border-[var(--spc-view-info-border)] bg-[var(--spc-view-info-bg)] px-[0.6rem] py-1 text-[0.75rem] font-semibold text-[var(--spc-view-info)] hover:opacity-85"
              >
                Select All
              </button>
              <button
                type="button"
                onClick={clearSelection}
                className="cursor-pointer rounded-md border border-solid border-view-border bg-view-raised px-[0.6rem] py-1 text-[0.75rem] font-semibold text-view-muted hover:text-view-text"
              >
                Clear All
              </button>
            </div>
          </div>

          {/* Selection summary badge */}
          <div className={`flex flex-wrap items-center justify-between rounded-lg border border-solid px-[0.85rem] py-[0.6rem] text-[0.8rem] ${
            inboundAgentIds.length === 0
              ? 'border-[var(--spc-view-success-border)] bg-[var(--spc-view-success-bg)]'
              : 'border-[var(--spc-view-info-border)] bg-[var(--spc-view-info-bg)]'
          }`}>
            <span className={`font-semibold ${inboundAgentIds.length === 0 ? 'text-[var(--spc-view-success)]' : 'text-[var(--spc-view-info)]'}`}>
              {inboundAgentIds.length === 0
                ? 'All online agents eligible'
                : `${inboundAgentIds.length} selected for inbound calls`}
            </span>
            <span className="text-[0.72rem] text-view-muted tabular-nums">
              Total: {humanAgents.length} Agents
            </span>
          </div>

          {/* Search agents */}
          <div className="relative">
            <Search size={15} color="#94a3b8" className="pointer-events-none absolute left-[10px] top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search agent by name, SIP username or ID..."
              value={agentSearch}
              onChange={e => setAgentSearch(e.target.value)}
              className="box-border w-full rounded-lg border border-solid border-view-border bg-view-canvas py-[0.45rem] pl-8 pr-3 text-[0.82rem] text-view-text"
            />
          </div>

          {/* Agent Checkbox List */}
          <div className="flex max-h-[250px] flex-col gap-[0.4rem] overflow-y-auto rounded-lg border border-solid border-view-border bg-view-canvas p-2">
            {filteredAgents.map((agent, aIdx) => {
              const isChecked = inboundAgentIds.includes(agent.id);
              const isOnline = agent.status === 'available' || agent.status === 'on_call';
              return (
                <label
                  key={agent.id || `filter-agent-${aIdx}`}
                  className={`flex cursor-pointer items-center justify-between rounded-md border border-solid px-2 py-[6px] transition-colors duration-150 ${
                    isChecked
                      ? 'border-[var(--spc-view-info-border)] bg-[var(--spc-view-info-bg)]'
                      : 'border-view-border bg-view-surface hover:bg-view-canvas'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-[0.65rem]">
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggleAgent(agent.id)}
                      className="h-4 w-4 cursor-pointer border-0 accent-[#2563eb]"
                    />
                    <div>
                      <div className="flex flex-wrap items-center gap-[0.4rem] text-[0.85rem] font-semibold text-view-text">
                        {agent.display_name}
                        {agent.agent_code && (
                          <span className="rounded bg-view-raised px-[0.4rem] py-[0.1rem] text-[0.7rem] text-view-muted tabular-nums">
                            {agent.agent_code}
                          </span>
                        )}
                      </div>
                      <div className="font-mono text-[0.72rem] text-view-muted">
                        {agent.plivo_sip_uri || agent.plivo_username}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-[0.4rem]">
                    {isOnline ? (
                      <span className="flex items-center gap-1 rounded-full bg-[var(--spc-view-success-bg)] px-2 py-[0.15rem] text-[0.72rem] font-semibold text-[var(--spc-view-success)]">
                        <span className="h-[6px] w-[6px] rounded-full bg-[var(--spc-view-success-fill)]"></span>
                        {agent.status}
                      </span>
                    ) : (
                      <span className="flex items-center gap-1 rounded-full bg-view-raised px-2 py-[0.15rem] text-[0.72rem] font-medium text-view-muted">
                        <span className="h-[6px] w-[6px] rounded-full bg-[#94a3b8]"></span>
                        offline
                      </span>
                    )}
                  </div>
                </label>
              );
            })}
            {filteredAgents.length === 0 && (
              <div className="p-6 text-center text-[0.82rem] text-view-muted">
                No agents match &quot;{agentSearch}&quot;
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Central Telephony Link Notice & Plivo Webhooks */}
      <div data-admin-card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-0 border-b border-solid border-view-border pb-2">
          <div>
            <h3 className="m-0"><Radio size={17} /> Plivo webhook applications</h3>
          </div>
          <div className="flex items-center gap-2 rounded-lg border border-solid border-[var(--spc-view-info-border)] bg-[var(--spc-view-info-bg)] px-[0.85rem] py-[0.45rem] text-[0.78rem] font-semibold text-[var(--spc-view-info)]">
            <KeyRound size={14} /> Manage caller ID and fallback numbers in <strong>Telephony &amp; Seats</strong>
          </div>
        </div>

        {settings?.apps?.length > 0 ? (
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,320px),1fr))] gap-3">
            {settings.apps.map(app => (
              <div key={app.app_id} className="rounded-lg border-0 border-l-[3px] border-solid border-[var(--spc-view-info-border)] bg-view-canvas px-4 py-3">
                <div className="text-[0.9rem] font-semibold text-view-text">{app.app_name}</div>
                <div className="mt-1 font-mono text-[0.75rem] text-view-muted">ID: {app.app_id}</div>
                <div className="mt-[0.2rem] break-all text-[0.72rem] text-view-muted">Answer URL: {app.answer_url}</div>
              </div>
            ))}
          </div>
        ) : (
          <p className="m-0 text-[0.85rem] text-view-muted">No applications found.</p>
        )}
      </div>

      {/* Routing Rules Diagram */}
      <div data-admin-card>
        <h3 className="m-0 mb-2! flex items-center gap-2 text-[1rem]! font-bold text-view-text">
          <ArrowRight size={18} color="#3b82f6" /> Live Inbound Call Routing Flow
        </h3>
        <div className="flex max-w-full flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar md:flex-wrap items-center gap-2">
          {[
            { label:'Customer Dials +918035340622', cls:'bg-[#3b82f6]/10 border-[#3b82f6]/25 text-[#3b82f6]' },
            { label:'CRM Lead Lookup (Name & Company)', cls:'bg-[#0891b2]/10 border-[#0891b2]/25 text-[#0891b2]' },
            { label:'Sticky Agent Check (Priority)', cls:'bg-[#7c3aed]/10 border-[#7c3aed]/25 text-[#7c3aed]' },
            { label:`Inbound Team Ring (${routingMode.replace('_',' ').toUpperCase()})`, cls:'bg-[#16a34a]/10 border-[#16a34a]/25 text-[#16a34a]' },
            { label:`Fallback Mobile: ${defaultForward || '+91XXXXXXXXXX'}`, cls:'bg-[#ef4444]/10 border-[#ef4444]/25 text-[#ef4444]' },
          ].map((step, i, arr) => (
            <React.Fragment key={step.label}>
              <div className={`shrink-0 whitespace-nowrap rounded-lg border border-solid px-3 md:px-4 py-2 text-[0.8rem] font-semibold ${step.cls}`}>
                {i+1}. {step.label}
              </div>
              {i < arr.length-1 && <ChevronRight size={16} color="#94a3b8" className="shrink-0" />}
            </React.Fragment>
          ))}
        </div>
        <div className="mt-4 rounded-lg border border-solid border-[var(--spc-view-info-border)] bg-[var(--spc-view-info-bg)] px-4 py-3 text-[0.82rem] text-[var(--spc-view-info)]">
          <strong>Real-Time SIP Verification:</strong> Before dispatching XML, Plivo verifies softphone registration via live endpoint status. If softphones are connected in the browser, customer calls ring directly on screen with <strong>Caller Name, Company, and Lead Status badge</strong>!
        </div>
      </div>

      {/* Widget Preferences */}
      <div data-admin-card>
        <h3 className="m-0 mb-2! flex items-center gap-2 text-[1rem]! font-bold text-view-text">
          <Settings size={18} color="#3b82f6" /> Softphone Preferences (Browser Local)
        </h3>
        <div className="flex items-center justify-between rounded-lg border border-solid border-view-border bg-view-canvas px-3 py-[10px]">
          <div>
            <div className="text-[0.95rem] font-semibold text-view-text">Auto-Answer Outbound Calls</div>
            <div className="mt-1 text-[0.8rem] text-view-muted">When dialing a number, connect immediately without requiring the agent to click &quot;Accept&quot;.</div>
          </div>
          <button
            aria-label="Auto-answer outbound calls" onClick={() => {
              const current = localStorage.getItem('CRM_AUTO_ANSWER_OUTBOUND') !== 'false';
              localStorage.setItem('CRM_AUTO_ANSWER_OUTBOUND', (!current).toString());
              setSettings({...settings});
            }}
            className="cursor-pointer border-0 bg-transparent p-0"
          >
            {localStorage.getItem('CRM_AUTO_ANSWER_OUTBOUND') !== 'false' ? (
              <ToggleRight size={36} color="#10b981" />
            ) : (
              <ToggleLeft size={36} color="#94a3b8" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Main Component ──────────────────────────────────────────
export default function CallAdminModule(props) {
  const styles = getCallAdminStyles();
  const scope = viewScope(props.userId, props.tenantId, props.userCompany, JSON.stringify([props.userRole, props.moduleAccess]));
  return <CallAdminPage key={scope} {...props} adminClass={styles.admin} />;
}

function CallAdminPage({
  adminClass,
  userId = '',
  moduleAccess = {}, 
  userRole = '', 
  activeSubTab = null, 
  onSubTabChange = null,
  userCompany = '',
  tenantId = null,
  isMasterAdmin = false
}) {
  const visibleTabs = filterVisibleSubTabs(moduleAccess, userRole, 'calladmin', TABS);

  const [activeTab, setActiveTab] = useState(() => {
    if (activeSubTab && visibleTabs.some(t => t.id === activeSubTab)) return activeSubTab;
    return visibleTabs[0]?.id || 'agents';
  });

  useEffect(() => {
    if (activeSubTab && visibleTabs.some(t => t.id === activeSubTab)) {
      setActiveTab(activeSubTab);
    }
  }, [activeSubTab, visibleTabs]);

  useEffect(() => {
    if (visibleTabs.length > 0 && !visibleTabs.some(t => t.id === activeTab)) {
      setActiveTab(visibleTabs[0].id);
    }
  }, [visibleTabs, activeTab]);

  const handleTabClick = (tabId) => {
    setActiveTab(tabId);
    if (onSubTabChange) {
      onSubTabChange(tabId);
    } else if (typeof window !== 'undefined') {
      window.history.pushState(null, '', `/calladmin?tab=${tabId}`);
    }
  };

  const scope = viewScope(userId, tenantId, userCompany, JSON.stringify([userRole, moduleAccess]));
  const [agents, setAgents] = useState(() => readViewCache(scope, 'admin')?.agents || []);
  const [endpoints, setEndpoints] = useState(() => mergeEndpointLists(readViewCache(scope, 'admin')?.endpoints, readViewCache(scope, 'endpoints')?.endpoints));
  const [endpointsReady, setEndpointsReady] = useState(false);
  const [endpointListError, setEndpointListError] = useState('');
  const agentEndpointRequest = useRef(0);
  const [users, setUsers] = useState(() => readViewCache(scope, 'admin')?.users || []);
  const [seatQuota, setSeatQuota] = useState(() => readViewCache(scope, 'summary')?.seatQuota || null);
  const [defaultCallerId, setDefaultCallerId] = useState(() => readViewCache(scope, 'summary')?.defaultCallerId || '');
  const [loading, setLoading] = useState(true);
  const [verified, setVerified] = useState(false);
  const [loadError, setLoadError] = useState('');
  const requestRef = useRef(0);
  const needsData = ['agents', 'endpoints', 'monitor', 'settings'].includes(activeTab);
  const fetchData = useCallback(async ({ fresh = true } = {}) => {
    const request = ++requestRef.current;
    setLoading(true); setVerified(false);
    setLoadError('');
    const q = new URLSearchParams({ company: userCompany, tenant_id: tenantId || '', section: activeTab, viewer: userId });
    const summaryQuery = new URLSearchParams(q); summaryQuery.set('summary', '1');
    fetchPageData(`/api/plivo/admin/data?${summaryQuery}`, { fresh }).then(data => {
      if (request !== requestRef.current) return;
      setSeatQuota(data.seatQuota); setDefaultCallerId(data.defaultCallerId || '');
      writeViewCache(scope, 'summary', data);
    }).catch(() => {});
    try {
      const data = await fetchPageData(`/api/plivo/admin/data?${q}`, { fresh });
      if (request !== requestRef.current) return;
      setUsers(data.users || []);
      setEndpoints(previous => mergeEndpointLists(previous, data.endpoints || []));
      setAgents(data.agents || []);
      setVerified(true);
      writeViewCache(scope, 'admin', data);
    } catch (error) {
      if (request !== requestRef.current) return;
      setLoadError(error.message);
      setVerified(false);
      if ([401, 403].includes(error.status)) {
        clearViewCache(scope, 'admin');
        setUsers([]); setAgents([]); setEndpoints([]);
      }
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
  }, [userCompany, tenantId, activeTab, userId, scope]);

  useEffect(() => {
    if (needsData) fetchData({ fresh: false });
    return () => { requestRef.current += 1; };
  }, [fetchData, needsData]);

  const fetchAgentEndpoints = useCallback(async ({ fresh = true } = {}) => {
    const request = ++agentEndpointRequest.current;
    // A Strict Mode cleanup can cancel this read before its effect is mounted.
    await Promise.resolve();
    if (request !== agentEndpointRequest.current) return;
    setEndpointsReady(false); setEndpointListError('');
    try {
      const q = new URLSearchParams({ company: userCompany, tenant_id: tenantId || '', purpose: 'assignment', viewer: userId });
      const data = await fetchPageData(`/api/plivo/admin/endpoints?${q}`, { fresh });
      if (request !== agentEndpointRequest.current) return;
      setEndpoints(previous => mergeEndpointLists(previous, data.endpoints || []));
      setEndpointsReady(true); writeViewCache(scope, 'endpoints', data);
    } catch (error) {
      if (request === agentEndpointRequest.current) setEndpointListError(error.message);
    }
  }, [userCompany, tenantId, userId, scope]);

  useEffect(() => {
    if (activeTab === 'agents') fetchAgentEndpoints({ fresh: false });
    return () => { agentEndpointRequest.current += 1; };
  }, [activeTab, fetchAgentEndpoints]);

  const onAgentChange = (agentId, updates) => {
    setAgents(previous => {
      const next = previous.map(agent => agent.id === agentId ? { ...agent, ...updates } : agent);
      writeViewCache(scope, 'admin', { agents: next, endpoints, users });
      return next;
    });
    if (updates.is_active !== undefined) setSeatQuota(previous => previous ? { ...previous, used: Math.max(0, previous.used + (updates.is_active ? 1 : -1)), canAdd: updates.is_active ? previous.used + 1 < previous.total : true } : previous);
    fetchData();
  };

  if (visibleTabs.length === 0) {
    return (
      <div data-spc-module-theme className="card p-12 text-center text-muted">
        <h3 className="m-0 mb-2 text-[var(--spc-view-danger)]">Access Denied</h3>
        <p className="m-0">You do not have permission to view any sub-pages in Call Admin.</p>
      </div>
    );
  }

  return (
    <div className={`${adminClass} flex h-full min-w-0 flex-col bg-view-canvas`} data-spc-module-theme>
      <nav aria-label="Call admin" data-admin-nav className="no-scrollbar whitespace-nowrap">
        <h1 data-admin-heading className="m-0">Call Center Administration</h1>
        {visibleTabs.map(tab => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => handleTabClick(tab.id)}
              type="button"
              className="border-0 shrink-0 whitespace-nowrap"
            >
              <Icon size={16} />
              {tab.label}
            </button>
          );
        })}
      </nav>

      {loadError && <div role="alert" className="px-8 py-3 text-[var(--spc-view-danger)]">{loadError} <button type="button" onClick={fetchData} className="cursor-pointer rounded border border-solid border-view-border bg-view-surface px-2 py-1 text-view-text">Retry</button></div>}
      {needsData && loading && <div role="status" className="px-8 py-[0.35rem] text-[0.8rem] text-view-muted">Refreshing call administration…</div>}
      {activeTab === 'agents' && !endpointsReady && <div role={endpointListError ? 'alert' : 'status'} className="px-8 py-[0.35rem] text-[0.8rem] text-view-muted">
        {endpointListError || 'Loading complete SIP endpoint list…'} {endpointListError && <button type="button" onClick={fetchAgentEndpoints} className="cursor-pointer rounded border border-solid border-view-border bg-view-surface px-2 py-1 text-view-text">Retry SIP list</button>}
      </div>}
      {/* Tab Content */}
      <div data-admin-content>
        {activeTab === 'agents' && (
          <fieldset disabled={!verified} className="m-0 h-full min-w-0 border-0 p-0"><TabAgents
            agents={agents}
            onAgentChange={onAgentChange}
            endpoints={endpoints}
            endpointsReady={endpointsReady}
            users={users}
            onRefresh={fetchData}
            updateCallAgentAdmin={updateCallAgentAdmin}
            addCallAgentAdmin={addCallAgentAdmin}
            userCompany={userCompany}
            tenantId={tenantId}
            defaultCallerId={defaultCallerId}
            seatQuota={seatQuota}
          /></fieldset>
        )}
        {activeTab === 'endpoints' && <TabEndpoints key={scope} scope={scope} userId={userId} initialEndpoints={endpoints} userCompany={userCompany} tenantId={tenantId} agents={agents} onRefresh={fetchData} seatQuota={seatQuota} isMasterAdmin={isMasterAdmin} />}
        {activeTab === 'telephony' && <TabTelephonyGateway userCompany={userCompany} tenantId={tenantId} onRefresh={fetchData} isMasterAdmin={isMasterAdmin} />}
        {activeTab === 'calllogs' && <TabCallLogs scope={scope} userId={userId} userCompany={userCompany} tenantId={tenantId} />}
        {activeTab === 'monitor' && <TabMonitor agents={agents} onRefresh={fetchData} />}
        {activeTab === 'settings' && <TabSettings agents={agents} userCompany={userCompany} tenantId={tenantId} />}
      </div>
    </div>
  );
}
