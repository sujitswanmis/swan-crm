'use client';

import MobileTableView, { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import useTableColumnResize, { ColumnResizer } from '@/utils/tableColumnResize';
import React, { useState, useMemo, useRef, useEffect } from 'react';
import { 
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, ResponsiveContainer,
  PieChart, Pie, Cell, Legend 
} from 'recharts';
import { 
  Users, UserCheck, AlertCircle, Clock, CheckCircle2, TrendingUp, 
  PhoneCall, MessageSquare, Shield, Layers, ArrowRight, Sparkles, Filter, Calendar, X, ChevronDown, Check,
  Search, ArrowUpDown, Timer, Activity, Eye, ExternalLink, FileText, Building2, User, RefreshCw
} from 'lucide-react';
import { getSubItemPermissions } from '@/utils/permissionUtils';
import DateRangePicker from '@/components/common/DateRangePicker';
import MaskedPhoneDisplay from '@/components/common/MaskedPhoneDisplay';
import { createClient } from '@/utils/supabase/client';

const formatActionTimestamp = (ts) => {
  if (!ts) return '—';
  const d = new Date(ts);
  if (isNaN(d.getTime())) return String(ts);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true });
};

const formatActionDate = (ts) => {
  if (!ts) return '';
  const d = new Date(ts);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString([], { day: '2-digit', month: 'short', year: 'numeric' });
};

const STAGE_COLORS = {
  '01 - New Stage': '#3b82f6',
  '02 - Contact Stage': '#06b6d4',
  '03 - Qualification Stage': '#8b5cf6',
  '04 - Follow Up Stage': '#f59e0b',
  '05 - Sales Process Stage': '#ec4899',
  '06 - Conversion Stage': '#10b981',
  '07 - Final Stage': '#6366f1',
  '08 - Transfer to Party': '#0d9488'
};

export const PIPELINE_STAGES = [
  { num: 1, name: 'Stage 1', label: 'New', fullName: '01 - New Stage', color: '#3b82f6', bg: '#eff6ff' },
  { num: 2, name: 'Stage 2', label: 'Contact', fullName: '02 - Contact Stage', color: '#06b6d4', bg: '#ecfeff' },
  { num: 3, name: 'Stage 3', label: 'Qualification', fullName: '03 - Qualification Stage', color: '#8b5cf6', bg: '#f5f3ff' },
  { num: 4, name: 'Stage 4', label: 'Follow Up', fullName: '04 - Follow Up Stage', color: '#f59e0b', bg: '#fffbeb' },
  { num: 5, name: 'Stage 5', label: 'Sales Process', fullName: '05 - Sales Process Stage', color: '#ec4899', bg: '#fdf2f8' },
  { num: 6, name: 'Stage 6', label: 'Conversion', fullName: '06 - Conversion Stage', color: '#10b981', bg: '#ecfdf5' },
  { num: 7, name: 'Stage 7', label: 'Final Stage', fullName: '07 - Final Stage', color: '#6366f1', bg: '#eef2ff' },
  { num: 8, name: 'Stage 8', label: 'Transfer to Party', fullName: '08 - Transfer to Party', color: '#0d9488', bg: '#f0fdfa' },
];

export const HOURLY_SLOTS = [
  { id: 'all', label: 'All Hours (Full Day)', shortLabel: 'All Hours', startHour: null, endHour: null },
  { id: 'h09_10', label: '09:00 AM - 10:00 AM', shortLabel: '09-10 AM', startHour: 9, endHour: 10 },
  { id: 'h10_11', label: '10:00 AM - 11:00 AM', shortLabel: '10-11 AM', startHour: 10, endHour: 11 },
  { id: 'h11_12', label: '11:00 AM - 12:00 PM', shortLabel: '11-12 PM', startHour: 11, endHour: 12 },
  { id: 'h12_13', label: '12:00 PM - 01:00 PM', shortLabel: '12-01 PM', startHour: 12, endHour: 13 },
  { id: 'h13_14', label: '01:00 PM - 02:00 PM', shortLabel: '01-02 PM', startHour: 13, endHour: 14 },
  { id: 'h14_15', label: '02:00 PM - 03:00 PM', shortLabel: '02-03 PM', startHour: 14, endHour: 15 },
  { id: 'h15_16', label: '03:00 PM - 04:00 PM', shortLabel: '03-04 PM', startHour: 15, endHour: 16 },
  { id: 'h16_17', label: '04:00 PM - 05:00 PM', shortLabel: '04-05 PM', startHour: 16, endHour: 17 },
  { id: 'h17_18', label: '05:00 PM - 06:00 PM', shortLabel: '05-06 PM', startHour: 17, endHour: 18 },
  { id: 'h18_19', label: '06:00 PM - 07:00 PM', shortLabel: '06-07 PM', startHour: 18, endHour: 19 },
  { id: 'h19_20', label: '07:00 PM - 08:00 PM', shortLabel: '07-08 PM', startHour: 19, endHour: 20 },
  { id: 'h_other', label: 'Other Hours (<9 AM / >8 PM)', shortLabel: 'Other', startHour: -1, endHour: -1 },
];

const CHART_COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#06b6d4', '#f97316', '#64748b'];

// IST is UTC+5:30 = 19,800,000 milliseconds
const IST_OFFSET_MS = 19800000;
const IST_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'
});

// All lead date presets use the same IST calendar day on every device.
function getLocalDateStr(d = new Date()) {
  try {
    return IST_DATE_FORMATTER.format(d);
  } catch {
    const t = (d instanceof Date ? d.getTime() : Date.now()) + IST_OFFSET_MS;
    return new Date(t).toISOString().slice(0, 10);
  }
}

// ⚡ PERF: Ultra-fast IST parser that extracts 'YYYY-MM-DD' and IST 0-23 hour in < 1 microsecond without re-instantiating Intl
function toISTDateAndHour(dateVal) {
  if (!dateVal) return { dateStr: '', hour: null };
  if (typeof dateVal === 'string') {
    // If already in YYYY-MM-DD
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateVal)) {
      return { dateStr: dateVal, hour: null };
    }
    // Handle DD/MM/YYYY or MM/DD/YYYY if present without ISO 'T'
    if (dateVal.includes('/') && !dateVal.includes('T')) {
      const parts = dateVal.split(' ')[0].split('/');
      let dStr = '';
      if (parts.length === 3) {
        if (parts[2].length === 4) {
          dStr = `${parts[2]}-${parts[0].padStart(2, '0')}-${parts[1].padStart(2, '0')}`;
        } else if (parts[0].length === 4) {
          dStr = `${parts[0]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`;
        }
      }
      return { dateStr: dStr || dateVal.split(' ')[0], hour: null };
    }
  }
  const ms = typeof dateVal === 'number' ? dateVal : Date.parse(dateVal);
  if (isNaN(ms)) {
    const str = String(dateVal).split(' ')[0];
    return { dateStr: str, hour: null };
  }
  const istTime = new Date(ms + IST_OFFSET_MS);
  const iso = istTime.toISOString();
  return {
    dateStr: iso.slice(0, 10),
    hour: istTime.getUTCHours() // IST hour in 0-23
  };
}

function getLocalHour(dateVal) {
  return toISTDateAndHour(dateVal).hour;
}

function getSlotIdForHour(hour) {
  if (hour === null || hour === undefined) return 'h_other';
  if (hour >= 9 && hour <= 19) {
    const nextHour = hour + 1;
    const pad = (n) => String(n).padStart(2, '0');
    return `h${pad(hour)}_${pad(nextHour)}`;
  }
  return 'h_other';
}

// Helper function for precomputed date bounds (O(1) checks without Date allocations)
function getDateFilterBounds(filterType, customStart, customEnd) {
  if (!filterType || filterType === 'all') return { isAll: true };
  const now = new Date();
  const todayStr = getLocalDateStr(now);

  if (filterType === 'today') {
    return { isAll: false, start: todayStr, end: todayStr };
  }
  if (filterType === 'yesterday') {
    const yest = new Date(now);
    yest.setDate(yest.getDate() - 1);
    const yestStr = getLocalDateStr(yest);
    return { isAll: false, start: yestStr, end: yestStr };
  }
  if (filterType === 'this_week') {
    const currentDay = now.getDay();
    const distanceToMon = (currentDay + 6) % 7;
    const mon = new Date(now);
    mon.setDate(now.getDate() - distanceToMon);
    return { isAll: false, start: getLocalDateStr(mon), end: todayStr };
  }
  if (filterType === 'last_week') {
    const currentDay = now.getDay();
    const distanceToMon = (currentDay + 6) % 7;
    const thisMon = new Date(now);
    thisMon.setDate(now.getDate() - distanceToMon);
    const lastMon = new Date(thisMon);
    lastMon.setDate(thisMon.getDate() - 7);
    const lastSun = new Date(thisMon);
    lastSun.setDate(thisMon.getDate() - 1);
    return { isAll: false, start: getLocalDateStr(lastMon), end: getLocalDateStr(lastSun) };
  }
  if (filterType === 'this_month') {
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    return { isAll: false, start: getLocalDateStr(monthStart), end: todayStr };
  }
  if (filterType === 'last_month') {
    const lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const lastMonthEnd = new Date(now.getFullYear(), now.getMonth(), 0);
    return { isAll: false, start: getLocalDateStr(lastMonthStart), end: getLocalDateStr(lastMonthEnd) };
  }
  if (filterType === 'custom') {
    return { isAll: false, start: customStart || '0000-00-00', end: customEnd || '9999-99-99' };
  }
  return { isAll: true };
}

function checkDateWithinBounds(dateVal, bounds) {
  if (!bounds || bounds.isAll) return true;
  if (!dateVal) return false;
  const { dateStr } = toISTDateAndHour(dateVal);
  if (!dateStr) return false;
  return dateStr >= bounds.start && dateStr <= bounds.end;
}

function isLeadInDateBounds(lead, bounds) {
  if (bounds.isAll) return true;
  if (!lead) return false;
  if (lead.lead_date && checkDateWithinBounds(lead.lead_date, bounds)) return true;
  if (lead.created_at && checkDateWithinBounds(lead.created_at, bounds)) return true;
  if (lead.follow_up_date && checkDateWithinBounds(lead.follow_up_date, bounds)) return true;
  if (Array.isArray(lead.lead_notes) && lead.lead_notes.length > 0) {
    const notes = lead.lead_notes;
    for (let i = 0; i < notes.length; i++) {
      const n = notes[i];
      if (n && n.created_at && checkDateWithinBounds(n.created_at, bounds)) return true;
    }
  }
  return false;
}

// Extracts numerical employee ID (4 to 6 digits) from strings like "Nitya Verma - 50745" or "50745"
function extractEmpId(str) {
  if (!str) return null;
  const match = String(str).match(/\b(\d{4,6})\b/);
  return match ? match[1] : null;
}

// Maps lead status string to numeric stage 1 through 8
function getStageNumber(status) {
  if (!status) return 1;
  const st = String(status).trim();
  if (st.startsWith('8;') || st.startsWith('08') || st.toLowerCase().includes('transfer to party')) return 8;
  if (st.startsWith('1;') || st.startsWith('01') || st === 'New' || st === 'Pending') return 1;
  if (st.startsWith('2;') || st.startsWith('02')) return 2;
  if (st.startsWith('3;') || st.startsWith('03')) return 3;
  if (st.startsWith('4;') || st.startsWith('04')) return 4;
  if (st.startsWith('5;') || st.startsWith('05')) return 5;
  if (st.startsWith('6;') || st.startsWith('06')) return 6;
  if (st.startsWith('7;') || st.startsWith('07') || ['Converted', 'Order Received', 'Closed', 'Won', 'Lost'].some(k => st.toLowerCase().includes(k.toLowerCase()))) return 7;
  
  const match = st.match(/^0?([1-8])/);
  if (match) return parseInt(match[1], 10);
  return 1;
}

// Detects whether a lead note represents a stage or status update event
function isStageChangeNote(noteText) {
  if (!noteText || typeof noteText !== 'string') return false;
  const lower = noteText.toLowerCase();
  return (
    lower.includes('status changed') ||
    lower.includes('stage changed') ||
    lower.includes('status updated') ||
    lower.includes('stage updated') ||
    lower.includes('status changed to') ||
    lower.includes('status:') ||
    /(?:status|stage)\s+(?:changed|updated)/i.test(noteText)
  );
}

// Detects whether a lead note is an automated system log or lead assignment event (NOT a manual agent remark)
function isSystemLogOrAssignmentNote(noteText) {
  if (!noteText || typeof noteText !== 'string') return false;
  const lower = noteText.toLowerCase().trim();
  return (
    lower.startsWith('lead assigned to') ||
    lower.startsWith('assigned to') ||
    lower.startsWith('lead reassigned to') ||
    lower.startsWith('reassigned to') ||
    lower.startsWith('follow-up scheduled for') ||
    lower.includes('client registration form submitted') ||
    lower.includes('profile updated') ||
    lower.includes('client profile was updated') ||
    lower.includes('auto-assigned') ||
    lower.includes('bulk assigned') ||
    lower.includes('imported via') ||
    lower.includes('lead imported')
  );
}

// Dashboard and session tables share a viewport. Filters only reset the page, never the source rows or totals.
export function LeadWorkspaceTable({ id, rows, widths, view: controlledView, query, children }) {
  const [view, setView] = useTableViewPreference(id);
  const { colWidths, resizingCol, handleResizeStart, resetColWidth } = useTableColumnResize(
    'crm_widths_' + id, widths, { select: 36, serialNo: 42 }
  );
  const keys = Object.keys(widths);
  const last = keys[keys.length - 1];
  const width = key => Number(colWidths[key]) > 0 ? Number(colWidths[key]) : widths[key];
  const grid = {
    count: keys.length,
    minWidth: keys.reduce((total, key) => total + width(key), 0),
    columns: (
      <colgroup>
        {keys.map(key => <col key={key} style={key === last ? undefined : { width: width(key) }} />)}
      </colgroup>
    ),
    handle: key => key === last ? null : (
      <ColumnResizer colKey={key} isResizing={resizingCol === key}
        onResizeStart={handleResizeStart} onReset={resetColWidth} />
    )
  };
  const [size, setSize] = useState(() => {
    try {
      const value = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}').defaultPageSize;
      return value === 'All' ? 100000 : Math.max(1, parseInt(value, 10) || 25);
    } catch { return 25; }
  });
  const [page, setPage] = useState(1);
  const queryKey = JSON.stringify(query);
  const [previousQuery, setPreviousQuery] = useState(queryKey);
  if (previousQuery !== queryKey) {
    setPreviousQuery(queryKey);
    setPage(1);
  }
  const current = Math.min(page, Math.max(1, Math.ceil(rows.length / size)));
  const start = (current - 1) * size;
  const mapRows = render => rows.slice(start, start + size).map((row, index) => render(row, start + index));
  const pagination = rows.length > 0 && (
    <StandardTablePagination currentPage={current} pageSize={size} totalRecords={rows.length}
      onPageChange={setPage} onPageSizeChange={next => { setSize(next); setPage(1); }}
      style={{ padding: '8px 12px' }} />
  );
  return (
    <div className="lead-grid">
      {!controlledView && <div className="lead-grid-toolbar">
        <TableViewToggle view={view} onChange={setView} />
      </div>}
      <div key={current + '-' + size + '-' + queryKey} className="lead-grid-scroll">
        <MobileTableView id={id} view={controlledView || view} hideToggle>
          {children(grid, mapRows)}
        </MobileTableView>
      </div>
      {pagination}
    </div>
  );
}

export default function LeadDashboard({ 
  leads = [], 
  teamMembers = [], 
  userRole = '', 
  userId = '', 
  userName = '', 
  moduleAccess = {}, 
  defaultTab,
  onNavigateStage, 
  onOpenProfile 
}) {
  const isAdmin = userRole === 'admin' || userRole === 'Admin';
  const isManager = Boolean(moduleAccess?.leads?.is_manager);
  const canViewAll = isAdmin || isManager;
  const canViewOverview = getSubItemPermissions(moduleAccess, userRole, 'leads', 'lead_dashboard').view;
  const canViewHourlyWork = getSubItemPermissions(moduleAccess, userRole, 'leads', 'hourly_work').view;

  // Filter States
  const [dateRangeFilter, setDateRangeFilter] = useState('today'); // 'all', 'today', 'yesterday', 'this_week', 'last_week', 'this_month', 'last_month', 'custom'
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');

  // Multi-Select Employee Filter Chips state
  const [selectedAgents, setSelectedAgents] = useState([]); // Array of user_ids
  const [agentSearch, setAgentSearch] = useState('');
  const [isAgentDropdownOpen, setIsAgentDropdownOpen] = useState(false);
  const agentDropdownRef = useRef(null);

  // View Tab: 'overview' | 'hourly' (Persisted in localStorage & URL query params)
  const [activeDashboardTab, setActiveDashboardTab] = useState(() => {
    if (defaultTab === 'hourly' && canViewHourlyWork) {
      return 'hourly';
    }
    if (defaultTab === 'overview' && canViewOverview) {
      return 'overview';
    }
    return canViewOverview ? 'overview' : (canViewHourlyWork ? 'hourly' : 'overview');
  });

  // Sync when defaultTab prop changes from parent, or restore from URL / localStorage on mount
  useEffect(() => {
    if (defaultTab === 'hourly' && canViewHourlyWork) {
      setActiveDashboardTab('hourly');
    } else if (defaultTab === 'overview' && canViewOverview) {
      setActiveDashboardTab('overview');
    } else if (!defaultTab && typeof window !== 'undefined') {
      try {
        const urlParams = new URLSearchParams(window.location.search);
        const stageParam = urlParams.get('stage');
        const subtabParam = urlParams.get('subtab') || urlParams.get('tab');
        if ((stageParam === 'hourly_work' || subtabParam === 'hourly') && canViewHourlyWork) {
          setActiveDashboardTab('hourly');
          return;
        }
        if (subtabParam === 'overview' && canViewOverview) {
          setActiveDashboardTab('overview');
          return;
        }
        const saved = localStorage.getItem('crm_lead_dashboard_subtab');
        if (saved === 'hourly' && canViewHourlyWork) {
          setActiveDashboardTab('hourly');
          return;
        }
        if (saved === 'overview' && canViewOverview) {
          setActiveDashboardTab('overview');
          return;
        }
      } catch (e) {
        // ignore
      }
    }
  }, [defaultTab, canViewHourlyWork, canViewOverview]);

  // Sync activeDashboardTab with localStorage & URL
  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('crm_lead_dashboard_subtab', activeDashboardTab);
        const url = new URL(window.location.href);
        const currentStage = url.searchParams.get('stage');
        if (currentStage === 'lead_dashboard' || currentStage === 'dashboard' || currentStage === 'hourly_work') {
          url.searchParams.set('subtab', activeDashboardTab);
          window.history.replaceState({}, '', url.toString());
        }
      } catch (e) {
        // ignore
      }
    }
  }, [activeDashboardTab]);

  // Fallback to overview if hourly access is not allowed
  useEffect(() => {
    if (!canViewHourlyWork && activeDashboardTab === 'hourly') {
      setActiveDashboardTab(canViewOverview ? 'overview' : 'none');
    }
    if (!canViewOverview && activeDashboardTab === 'overview' && canViewHourlyWork) {
      setActiveDashboardTab('hourly');
    }
  }, [canViewHourlyWork, canViewOverview, activeDashboardTab]);

  // Listen for external tab sync (e.g. from sidebar clicks or storage events)
  useEffect(() => {
    const handleSyncTab = () => {
      if (typeof window !== 'undefined') {
        const urlParams = new URLSearchParams(window.location.search);
        const subtabParam = urlParams.get('subtab');
        const saved = localStorage.getItem('crm_lead_dashboard_subtab');
        const target = subtabParam || saved;
        if ((target === 'hourly' || target === 'overview') && target !== activeDashboardTab) {
          if (target === 'hourly' && !canViewHourlyWork) return;
          setActiveDashboardTab(target);
        }
      }
    };

    window.addEventListener('storage', handleSyncTab);
    window.addEventListener('popstate', handleSyncTab);
    return () => {
      window.removeEventListener('storage', handleSyncTab);
      window.removeEventListener('popstate', handleSyncTab);
    };
  }, [activeDashboardTab, canViewHourlyWork]);

  // Table search and sorting states for Team Lead Allocation & Action Summary
  const [summaryView, setSummaryView] = useTableViewPreference('LeadDashboard-1');
  const [tableSearch, setTableSearch] = useState('');
  const [tableSortKey, setTableSortKey] = useState('totalAssigned');
  const [tableSortDir, setTableSortDir] = useState('desc');

  // Hourly Work states
  const [selectedHourlySlot, setSelectedHourlySlot] = useState('all');
  const [hourlyViewMode, setHourlyViewMode] = useState('timeline');
  const hourlyId = hourlyViewMode === 'matrix' ? 'LeadDashboard-4' : hourlyViewMode === 'table' ? 'LeadDashboard-3' : 'LeadDashboard-2';
  const [hourlyLayout, setHourlyLayout] = useTableViewPreference(hourlyId);
  const [detailView, setDetailView] = useTableViewPreference('LeadDashboard-5');
  const [hourlyTableSearch, setHourlyTableSearch] = useState('');
  const [hourlyTableSortKey, setHourlyTableSortKey] = useState('totalActions');
  const [hourlyTableSortDir, setHourlyTableSortDir] = useState('desc');

  // Interactive Drilldown Popup state
  const [hourlyDrilldown, setHourlyDrilldown] = useState(null);
  const [drilldownSearch, setDrilldownSearch] = useState('');

  // Live Hourly on-demand sync states (prevents missing data on live production)
  const [liveHourlyNotes, setLiveHourlyNotes] = useState([]);
  const [liveHourlyLeads, setLiveHourlyLeads] = useState([]);
  const [isHourlySyncing, setIsHourlySyncing] = useState(false);
  const [lastSyncedTime, setLastSyncedTime] = useState(null);

  const fetchLiveHourlyData = async () => {
    setIsHourlySyncing(true);
    try {
      const supabase = createClient();
      let startIso = null;
      let endIso = null;

      if (!dateBounds.isAll && dateBounds.start && dateBounds.end) {
        const [sy, sm, sd] = (dateBounds.start || '').split('-').map(Number);
        const [ey, em, ed] = (dateBounds.end || '').split('-').map(Number);
        if (sy && sm && sd) {
          const sDate = new Date(Date.UTC(sy, sm - 1, sd, 0, 0, 0));
          sDate.setMinutes(sDate.getMinutes() - 330);
          startIso = sDate.toISOString();
        }
        if (ey && em && ed) {
          const eDate = new Date(Date.UTC(ey, em - 1, ed, 23, 59, 59, 999));
          eDate.setMinutes(eDate.getMinutes() - 330);
          endIso = eDate.toISOString();
        }
      } else {
        startIso = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
        endIso = new Date().toISOString();
      }

      // 1. Fetch notes for range (bounded to latest 2,000 in a single fast query)
      let notesQuery = supabase
        .from('lead_notes')
        .select('id, lead_id, created_at, note_text, created_by')
        .order('created_at', { ascending: false });
      if (startIso) notesQuery = notesQuery.gte('created_at', startIso);
      if (endIso) notesQuery = notesQuery.lte('created_at', endIso);

      const { data: fetchedNotes } = await notesQuery.limit(2000);

      // 2. Fetch leads created in range
      let leadsQuery = supabase
        .from('leads')
        .select('id, created_at, created_by, entry_by, status, assigned_to, company, name, phone, our_company')
        .order('created_at', { ascending: false });
      if (startIso) leadsQuery = leadsQuery.gte('created_at', startIso);
      if (endIso) leadsQuery = leadsQuery.lte('created_at', endIso);

      const { data: fetchedLeads } = await leadsQuery.limit(2000);

      setLiveHourlyNotes(fetchedNotes || []);
      setLiveHourlyLeads(fetchedLeads || []);
      setLastSyncedTime(new Date());
    } catch (err) {
      console.warn("Failed to fetch live hourly data:", err);
    } finally {
      setIsHourlySyncing(false);
    }
  };

  const lastSyncedKeyRef = useRef('');
  // Automatically fetch live hourly actions when entering Hourly tab or changing date
  useEffect(() => {
    if (activeDashboardTab === 'hourly' && canViewHourlyWork) {
      const syncKey = `${dateRangeFilter}_${customStartDate}_${customEndDate}`;
      if (lastSyncedKeyRef.current !== syncKey) {
        lastSyncedKeyRef.current = syncKey;
        fetchLiveHourlyData();
      }
    }
  }, [activeDashboardTab, dateRangeFilter, customStartDate, customEndDate, canViewHourlyWork]);

  // Close drilldown on Escape key
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && hourlyDrilldown) {
        setHourlyDrilldown(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [hourlyDrilldown]);

  // Close employee dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (agentDropdownRef.current && !agentDropdownRef.current.contains(e.target)) {
        setIsAgentDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Sorted Active Team Members (A-Z)
  const activeTeamMembers = useMemo(() => {
    return teamMembers
      .filter(m => m.emp_name && (m.emp_status === 'Active' || (!m.emp_status && m.role !== 'customer')))
      .sort((a, b) => (a.emp_name || '').localeCompare(b.emp_name || ''));
  }, [teamMembers]);

  // Pre-indexed member lookup map for O(1) matching
  const memberIndex = useMemo(() => {
    const lookupMap = new Map();
    const memberEntries = [];

    activeTeamMembers.forEach(member => {
      const id = member.user_id || member.id || member.emp_name;
      const entry = {
        id,
        name: member.emp_name,
        dept: member.emp_department || 'Sales',
        role: member.role || 'Member',
      };
      memberEntries.push(entry);

      const mId = String(member.user_id || member.id || '').trim().toLowerCase();
      const mName = String(member.emp_name || '').trim().toLowerCase();
      const mEmail = String(member.email || '').trim().toLowerCase();
      const mPrefix = mEmail ? mEmail.split('@')[0].toLowerCase() : '';
      const mEmpId = String(member.emp_id || member.emp_code || '').trim().toLowerCase();

      if (mId) lookupMap.set(mId, entry);
      if (mName) lookupMap.set(mName, entry);
      if (mEmail) lookupMap.set(mEmail, entry);
      if (mPrefix) lookupMap.set(mPrefix, entry);
      if (mEmpId) lookupMap.set(mEmpId, entry);

      const codeInName = extractEmpId(mName);
      if (codeInName) lookupMap.set(codeInName, entry);
      const codeInId = extractEmpId(mId);
      if (codeInId) lookupMap.set(codeInId, entry);
    });

    const findMember = (identifier) => {
      if (!identifier) return null;
      const str = String(identifier).trim().toLowerCase();
      if (lookupMap.has(str)) return lookupMap.get(str);
      const code = extractEmpId(str);
      if (code && lookupMap.has(code)) return lookupMap.get(code);

      // Check if identifier contains a name or partial match in memberEntries
      for (let i = 0; i < memberEntries.length; i++) {
        const e = memberEntries[i];
        const eName = (e.name || '').toLowerCase();
        if (eName && (eName.includes(str) || str.includes(eName))) {
          lookupMap.set(str, e);
          return e;
        }
      }

      // Check if it's an automated system string
      if (
        str === 'system' || 
        str.includes('webhook') || 
        str.includes('bot') || 
        str.includes('automation') ||
        str === 'null' ||
        str === 'undefined'
      ) {
        return null;
      }

      // Dynamic fallback member entry for admin / unlisted users (e.g. Sujit Gupta)
      const cleanName = String(identifier).trim();
      const dynamicEntry = {
        id: cleanName,
        name: cleanName,
        dept: 'Management',
        role: 'Admin'
      };
      lookupMap.set(str, dynamicEntry);
      return dynamicEntry;
    };

    return { memberEntries, findMember };
  }, [activeTeamMembers]);

  // Filtered Agent Options matching search input
  const filteredAgentOptions = useMemo(() => {
    if (!agentSearch.trim()) return activeTeamMembers;
    const term = agentSearch.toLowerCase();
    return activeTeamMembers.filter(m => 
      m.emp_name.toLowerCase().includes(term) ||
      (m.email && m.email.toLowerCase().includes(term)) ||
      (m.emp_department && m.emp_department.toLowerCase().includes(term))
    );
  }, [activeTeamMembers, agentSearch]);

  const toggleAgentSelection = (agentId) => {
    setSelectedAgents(prev => {
      if (prev.includes(agentId)) {
        return prev.filter(id => id !== agentId);
      } else {
        return [...prev, agentId];
      }
    });
  };

  const removeAgentChip = (agentId) => {
    setSelectedAgents(prev => prev.filter(id => id !== agentId));
  };

  const dateBounds = useMemo(() => {
    return getDateFilterBounds(dateRangeFilter, customStartDate, customEndDate);
  }, [dateRangeFilter, customStartDate, customEndDate]);

  // Filter leads based on user role, selected employee chips & calendar date range
  const relevantLeads = useMemo(() => {
    let result = leads;

    // 1. Role-based scoping
    if (!canViewAll) {
      const assignedSteps = moduleAccess?.leads?.assigned_steps || [];
      result = result.filter(lead => {
        const isMyLead = lead.assigned_to === userId;
        const isUnassignedInMyStep = (!lead.assigned_to || lead.assigned_to === '') && 
          assignedSteps.some(step => lead.status && lead.status.startsWith(step.split(' - ')[0].replace(/^0/, '')));
        return isMyLead || isUnassignedInMyStep;
      });
    }

    // 2. Multi-Select Employee Filter Chips (For Admin/Manager)
    if (canViewAll && selectedAgents.length > 0) {
      result = result.filter(l => l.assigned_to && selectedAgents.includes(l.assigned_to));
    }

    // 3. Extended Calendar Date Range Filter
    if (!dateBounds.isAll) {
      result = result.filter(l => isLeadInDateBounds(l, dateBounds));
    }

    return result;
  }, [leads, canViewAll, userId, moduleAccess, selectedAgents, dateBounds]);

  // Key KPI Metrics
  const metrics = useMemo(() => {
    const total = relevantLeads.length;
    const todayStr = getLocalDateStr(new Date());

    let unassigned = 0;
    let dueToday = 0;
    let overdue = 0;
    let newLeads = 0;
    let inProgress = 0;
    let conversion = 0;

    for (let i = 0; i < relevantLeads.length; i++) {
      const l = relevantLeads[i];
      if (!l.assigned_to) unassigned++;
      
      const fDate = l.follow_up_date ? l.follow_up_date.split('T')[0] : null;
      if (fDate) {
        if (fDate === todayStr) dueToday++;
        else if (fDate < todayStr && !['Won', 'Lost', 'Closed', '07 - Final Stage', '08 - Transfer to Party'].includes(l.status)) overdue++;
      }

      const st = l.status || '';
      if (!st || st.startsWith('01') || st === 'New') newLeads++;
      else if (st.startsWith('02') || st.startsWith('03') || st.startsWith('04') || st.startsWith('05')) inProgress++;
      else if (st.startsWith('06') || st.startsWith('07') || st.startsWith('08') || st.startsWith('8;') || st === 'Won') conversion++;
    }

    const winRate = total > 0 ? ((conversion / total) * 100).toFixed(1) : 0;

    return { total, unassigned, dueToday, overdue, newLeads, inProgress, conversion, winRate };
  }, [relevantLeads]);

  // Stage & Sub-Stage Breakdown Data
  const stageData = useMemo(() => {
    const STAGE_NAMES = [
      '01 - New Stage',
      '02 - Contact Stage',
      '03 - Qualification Stage',
      '04 - Follow Up Stage',
      '05 - Sales Process Stage',
      '06 - Conversion Stage',
      '07 - Final Stage',
      '08 - Transfer to Party'
    ];

    const stageMap = {
      1: { fullStage: '01 - New Stage', count: 0, subMap: {} },
      2: { fullStage: '02 - Contact Stage', count: 0, subMap: {} },
      3: { fullStage: '03 - Qualification Stage', count: 0, subMap: {} },
      4: { fullStage: '04 - Follow Up Stage', count: 0, subMap: {} },
      5: { fullStage: '05 - Sales Process Stage', count: 0, subMap: {} },
      6: { fullStage: '06 - Conversion Stage', count: 0, subMap: {} },
      7: { fullStage: '07 - Final Stage', count: 0, subMap: {} },
      8: { fullStage: '08 - Transfer to Party', count: 0, subMap: {} },
    };

    relevantLeads.forEach(l => {
      const stNum = getStageNumber(l.status);
      const target = stageMap[stNum] || stageMap[1];
      target.count++;

      let subName = 'General / Direct';
      if (l.status) {
        if (l.status.includes('>')) {
          const parts = l.status.split('>');
          subName = parts[parts.length - 1].trim() || parts[0];
        } else if (l.status.includes(';')) {
          const parts = l.status.split(';');
          subName = parts[parts.length - 1].trim();
        } else {
          subName = l.status;
        }
      }
      target.subMap[subName] = (target.subMap[subName] || 0) + 1;
    });

    return STAGE_NAMES.map((fullStage, idx) => {
      const target = stageMap[idx + 1];
      const substages = Object.keys(target.subMap).map(subLabel => ({
        label: subLabel,
        count: target.subMap[subLabel]
      })).sort((a, b) => b.count - a.count);

      return {
        stage: fullStage,
        shortName: fullStage.split(' - ')[1] || fullStage,
        count: target.count,
        substages,
        color: STAGE_COLORS[fullStage] || '#3b82f6'
      };
    });
  }, [relevantLeads]);

  // Team Lead Allocation & Action Summary Matrix in a SINGLE O(N) pass
  const teamAllocationSummary = useMemo(() => {
    if (!canViewAll || !activeTeamMembers.length || activeDashboardTab !== 'overview') return [];

    const { memberEntries, findMember } = memberIndex;

    const summaryMap = new Map();
    memberEntries.forEach(entry => {
      summaryMap.set(entry.id, {
        id: entry.id,
        name: entry.name,
        dept: entry.dept,
        role: entry.role,
        leadsCreated: 0,
        stageChanges: 0,
        notesAdded: 0,
        stage1: 0,
        stage2: 0,
        stage3: 0,
        stage4: 0,
        stage5: 0,
        stage6: 0,
        stage7: 0,
        totalAssigned: 0
      });
    });

    leads.forEach(lead => {
      // 1. Leads Created
      const creator = findMember(lead.created_by) || findMember(lead.entry_by) || findMember(lead.user_id);
      if (creator) {
        const leadDate = lead.created_at || lead.lead_date;
        if (checkDateWithinBounds(leadDate, dateBounds)) {
          let item = summaryMap.get(creator.id);
          if (!item) {
            item = {
              id: creator.id,
              name: creator.name,
              dept: creator.dept || 'Management',
              role: creator.role || 'Admin',
              leadsCreated: 0,
              stageChanges: 0,
              notesAdded: 0,
              stage1: 0,
              stage2: 0,
              stage3: 0,
              stage4: 0,
              stage5: 0,
              stage6: 0,
              stage7: 0,
              totalAssigned: 0
            };
            summaryMap.set(creator.id, item);
          }
          item.leadsCreated++;
        }
      }

      // 2. Assigned Leads & Stage breakdown
      const assignee = findMember(lead.assigned_to);
      if (assignee) {
        let item = summaryMap.get(assignee.id);
        if (!item) {
          item = {
            id: assignee.id,
            name: assignee.name,
            dept: assignee.dept || 'Management',
            role: assignee.role || 'Admin',
            leadsCreated: 0,
            stageChanges: 0,
            notesAdded: 0,
            stage1: 0,
            stage2: 0,
            stage3: 0,
            stage4: 0,
            stage5: 0,
            stage6: 0,
            stage7: 0,
            totalAssigned: 0
          };
          summaryMap.set(assignee.id, item);
        }
        item.totalAssigned++;
        const stNum = getStageNumber(lead.status);
        if (stNum >= 1 && stNum <= 7) {
          item[`stage${stNum}`]++;
        } else {
          item.stage1++;
        }
      }

      // 3. Notes & Stage Changes
      if (Array.isArray(lead.lead_notes) && lead.lead_notes.length > 0) {
        const notes = lead.lead_notes;
        for (let ni = 0; ni < notes.length; ni++) {
          const note = notes[ni];
          if (note && note.created_at && checkDateWithinBounds(note.created_at, dateBounds)) {
            const rawAuthor = note.created_by ? String(note.created_by).trim() : '';
            const isSystemLog = !rawAuthor || 
              rawAuthor.toLowerCase() === 'system' || 
              rawAuthor.toLowerCase().includes('webhook') || 
              rawAuthor.toLowerCase().includes('bot') || 
              rawAuthor.toLowerCase().includes('automation');

            const noteAuthor = !isSystemLog ? findMember(rawAuthor) : null;
            
            if (noteAuthor) {
              const isStageChange = isStageChangeNote(note.note_text);
              const isAssignmentLog = isSystemLogOrAssignmentNote(note.note_text);
              
              if (!isAssignmentLog) {
                let item = summaryMap.get(noteAuthor.id);
                if (!item) {
                  item = {
                    id: noteAuthor.id,
                    name: noteAuthor.name,
                    dept: noteAuthor.dept || 'Management',
                    role: noteAuthor.role || 'Admin',
                    leadsCreated: 0,
                    stageChanges: 0,
                    notesAdded: 0,
                    stage1: 0,
                    stage2: 0,
                    stage3: 0,
                    stage4: 0,
                    stage5: 0,
                    stage6: 0,
                    stage7: 0,
                    totalAssigned: 0
                  };
                  summaryMap.set(noteAuthor.id, item);
                }
                item.notesAdded++;
                if (isStageChange) {
                  item.stageChanges++;
                }
              }
            }
          }
        }
      }
    });

    return Array.from(summaryMap.values()).filter(
      emp => (emp.leadsCreated > 0 || emp.stageChanges > 0 || emp.notesAdded > 0 || emp.totalAssigned > 0)
    );
  }, [canViewAll, leads, activeTeamMembers, memberIndex, dateBounds, activeDashboardTab]);

  const handleTableSort = (key) => {
    if (tableSortKey === key) {
      setTableSortDir(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
      setTableSortKey(key);
      setTableSortDir(key === 'name' ? 'asc' : 'desc');
    }
  };

  const filteredAndSortedTeamSummary = useMemo(() => {
    let result = [...teamAllocationSummary];

    // Search filter
    if (tableSearch.trim()) {
      const q = tableSearch.toLowerCase().trim();
      result = result.filter(item => 
        (item.name && item.name.toLowerCase().includes(q)) ||
        (item.dept && item.dept.toLowerCase().includes(q))
      );
    }

    // Sorting
    result.sort((a, b) => {
      let valA = a[tableSortKey];
      let valB = b[tableSortKey];

      if (typeof valA === 'string') {
        valA = valA.toLowerCase();
        valB = (valB || '').toLowerCase();
        return tableSortDir === 'asc' ? valA.localeCompare(valB) : valB.localeCompare(valA);
      }

      valA = Number(valA) || 0;
      valB = Number(valB) || 0;
      return tableSortDir === 'asc' ? valA - valB : valB - valA;
    });

    return result;
  }, [teamAllocationSummary, tableSearch, tableSortKey, tableSortDir]);

  const teamSummaryTotals = useMemo(() => {
    const totals = {
      leadsCreated: 0,
      stageChanges: 0,
      notesAdded: 0,
      stage1: 0,
      stage2: 0,
      stage3: 0,
      stage4: 0,
      stage5: 0,
      stage6: 0,
      stage7: 0,
      totalAssigned: 0
    };

    filteredAndSortedTeamSummary.forEach(item => {
      totals.leadsCreated += item.leadsCreated;
      totals.stageChanges += item.stageChanges;
      totals.notesAdded += item.notesAdded;
      totals.stage1 += item.stage1;
      totals.stage2 += item.stage2;
      totals.stage3 += item.stage3;
      totals.stage4 += item.stage4;
      totals.stage5 += item.stage5;
      totals.stage6 += item.stage6;
      totals.stage7 += item.stage7;
      totals.totalAssigned += item.totalAssigned;
    });

    return totals;
  }, [filteredAndSortedTeamSummary]);

  // Source Distribution Data
  const sourceData = useMemo(() => {
    if (activeDashboardTab !== 'overview') return [];
    const map = {};
    relevantLeads.forEach(l => {
      const src = l.source || 'Direct / Other';
      map[src] = (map[src] || 0) + 1;
    });

    return Object.keys(map).map(src => ({ name: src, value: map[src] }))
      .sort((a, b) => b.value - a.value);
  }, [relevantLeads, activeDashboardTab]);

  // Urgent Today's Action Queue
  const urgentQueue = useMemo(() => {
    if (activeDashboardTab !== 'overview') return [];
    const todayStr = getLocalDateStr(new Date());
    return relevantLeads
      .filter(l => l.follow_up_date && l.follow_up_date <= todayStr)
      .sort((a, b) => (a.follow_up_date || '').localeCompare(b.follow_up_date || ''))
      .slice(0, 8);
  }, [relevantLeads, activeDashboardTab]);

  // Single-pass computation for Hourly Work matrix
  const hourlyWorkData = useMemo(() => {
    const slotsMap = new Map();
    HOURLY_SLOTS.forEach(slot => {
      slotsMap.set(slot.id, new Map());
    });

    if (activeDashboardTab !== 'hourly') {
      return { slotsMap, hourlyChartData: [], totalDayActions: 0 };
    }

    const { findMember } = memberIndex;

    const getOrCreateSlotMember = (subMap, author, slotId, slotLabel) => {
      if (!subMap || !author) return null;
      let item = subMap.get(author.id);
      if (!item) {
        item = {
          id: author.id,
          name: author.name,
          dept: author.dept || 'Management',
          role: author.role || 'Admin',
          slotId: slotId,
          slotLabel: slotLabel,
          leadsWorkedSet: new Set(),
          leadsWorked: 0,
          leadsCreated: 0,
          stageChanges: 0,
          remarksAdded: 0,
          notesAdded: 0,
          stage1: 0,
          stage2: 0,
          stage3: 0,
          stage4: 0,
          stage5: 0,
          stage6: 0,
          stage7: 0,
          totalActions: 0,
          totalAssigned: 0
        };
        subMap.set(author.id, item);
      }
      return item;
    };

    // ⚡ PERF: Index live hourly updates in lightweight Maps instead of deep-cloning 45,000 leads
    const liveNotesByLeadId = new Map();
    if (Array.isArray(liveHourlyNotes) && liveHourlyNotes.length > 0) {
      for (let i = 0; i < liveHourlyNotes.length; i++) {
        const hn = liveHourlyNotes[i];
        if (!hn || !hn.lead_id) continue;
        let list = liveNotesByLeadId.get(hn.lead_id);
        if (!list) {
          list = [];
          liveNotesByLeadId.set(hn.lead_id, list);
        }
        list.push(hn);
      }
    }

    const liveLeadsById = new Map();
    if (Array.isArray(liveHourlyLeads) && liveHourlyLeads.length > 0) {
      for (let i = 0; i < liveHourlyLeads.length; i++) {
        const hl = liveHourlyLeads[i];
        if (hl && hl.id) liveLeadsById.set(hl.id, hl);
      }
    }

    const processedLeadIds = new Set();
    const processLeadHourly = (lead) => {
      if (!lead) return;
      if (lead.id) processedLeadIds.add(lead.id);

      // 1. Leads Created
      const creator = findMember(lead.created_by) || findMember(lead.entry_by) || findMember(lead.user_id);
      const leadDate = lead.created_at || lead.lead_date;
      if (creator && checkDateWithinBounds(leadDate, dateBounds)) {
        const hour = getLocalHour(leadDate);
        const slotId = getSlotIdForHour(hour);

        const slotMembers = slotsMap.get(slotId);
        if (slotMembers) {
          const item = getOrCreateSlotMember(slotMembers, creator, slotId, slotId);
          if (item) {
            item.leadsCreated++;
            item.totalActions++;
            if (lead.id) item.leadsWorkedSet.add(lead.id);
          }
        }
        const allMembers = slotsMap.get('all');
        if (allMembers) {
          const item = getOrCreateSlotMember(allMembers, creator, 'all', 'All Hours');
          if (item) {
            item.leadsCreated++;
            item.totalActions++;
            if (lead.id) item.leadsWorkedSet.add(lead.id);
          }
        }
      }

      // 2. Assigned Leads & Stage breakdown
      const assignee = findMember(lead.assigned_to);
      if (assignee) {
        const stNum = getStageNumber(lead.status);
        const allMembers = slotsMap.get('all');
        if (allMembers) {
          const item = getOrCreateSlotMember(allMembers, assignee, 'all', 'All Hours');
          if (item) {
            item.totalAssigned++;
            if (stNum >= 1 && stNum <= 7) item[`stage${stNum}`]++;
            else item.stage1++;
          }
        }
      }

      // 3. Notes & Stage Changes
      let allNotes = lead.lead_notes;
      if (lead.id && liveNotesByLeadId.has(lead.id)) {
        const extra = liveNotesByLeadId.get(lead.id);
        const existingIds = new Set(Array.isArray(allNotes) ? allNotes.map(n => n.id) : []);
        const toAdd = extra.filter(en => !existingIds.has(en.id));
        allNotes = Array.isArray(allNotes) ? [...allNotes, ...toAdd] : toAdd;
      }

      if (Array.isArray(allNotes) && allNotes.length > 0) {
        for (let ni = 0; ni < allNotes.length; ni++) {
          const note = allNotes[ni];
          if (!note || !note.created_at) continue;

          if (checkDateWithinBounds(note.created_at, dateBounds)) {
            const rawAuthor = note.created_by ? String(note.created_by).trim() : '';
            const isSystemLog = !rawAuthor || 
              rawAuthor.toLowerCase() === 'system' || 
              rawAuthor.toLowerCase().includes('webhook') || 
              rawAuthor.toLowerCase().includes('bot') || 
              rawAuthor.toLowerCase().includes('automation');

            const noteAuthor = !isSystemLog ? findMember(rawAuthor) : null;
            
            if (noteAuthor) {
              const isStageChange = isStageChangeNote(note.note_text);
              const isAssignmentLog = isSystemLogOrAssignmentNote(note.note_text);

              // Skip assignment and system logs from employee actions
              if (!isAssignmentLog) {
                const hour = getLocalHour(note.created_at);
                const slotId = getSlotIdForHour(hour);
                const stNum = getStageNumber(lead.status);

                // Specific slot
                const slotMembers = slotsMap.get(slotId);
                if (slotMembers) {
                  const item = getOrCreateSlotMember(slotMembers, noteAuthor, slotId, slotId);
                  if (item) {
                    item.notesAdded++;
                    if (lead.id) item.leadsWorkedSet.add(lead.id);
                    if (isStageChange) {
                      item.stageChanges++;
                      if (stNum >= 1 && stNum <= 7) item[`stage${stNum}`]++;
                      else item.stage1++;
                    } else {
                      item.remarksAdded++;
                    }
                    item.totalActions = item.leadsCreated + item.stageChanges + item.remarksAdded;
                  }
                }

                // 'all' slot
                const allMembers = slotsMap.get('all');
                if (allMembers) {
                  const item = getOrCreateSlotMember(allMembers, noteAuthor, 'all', 'All Hours');
                  if (item) {
                    item.notesAdded++;
                    if (lead.id) item.leadsWorkedSet.add(lead.id);
                    if (isStageChange) {
                      item.stageChanges++;
                    } else {
                      item.remarksAdded++;
                    }
                    item.totalActions = item.leadsCreated + item.stageChanges + item.remarksAdded;
                  }
                }
              }
            }
          }
        }
      }
    };

    if (Array.isArray(leads)) {
      for (let li = 0; li < leads.length; li++) {
        let l = leads[li];
        if (l && l.id && liveLeadsById.has(l.id)) {
          l = { ...l, ...liveLeadsById.get(l.id) };
        }
        processLeadHourly(l);
      }
    }

    // Process any brand-new live hourly leads that weren't in main leads array
    if (liveLeadsById.size > 0) {
      liveLeadsById.forEach((hl, hid) => {
        if (!processedLeadIds.has(hid)) {
          processLeadHourly(hl);
        }
      });
    }

    // Populate leadsWorked counts from Set size
    slotsMap.forEach(memberSubMap => {
      memberSubMap.forEach(item => {
        item.leadsWorked = item.leadsWorkedSet ? item.leadsWorkedSet.size : 0;
      });
    });

    // Chart Data for Hourly Trend
    const hourlyChartData = HOURLY_SLOTS.filter(s => s.id !== 'all').map(slot => {
      const memberSubMap = slotsMap.get(slot.id);
      let totalWorked = 0;
      let totalCreated = 0;
      let totalStageChanges = 0;
      let totalRemarks = 0;
      let totalActions = 0;

      if (memberSubMap) {
        memberSubMap.forEach(item => {
          totalWorked += item.leadsWorked;
          totalCreated += item.leadsCreated;
          totalStageChanges += item.stageChanges;
          totalRemarks += item.remarksAdded;
          totalActions += item.totalActions;
        });
      }

      return {
        slot: slot.shortLabel,
        fullName: slot.label,
        slotId: slot.id,
        leadsWorked: totalWorked,
        leadsCreated: totalCreated,
        stageChanges: totalStageChanges,
        notesAdded: totalRemarks,
        totalActions
      };
    });

    // Calculate total actions across all hours
    const totalDayActions = hourlyChartData.reduce((acc, curr) => acc + curr.totalActions, 0);

    return { slotsMap, hourlyChartData, totalDayActions };
  }, [leads, liveHourlyNotes, liveHourlyLeads, memberIndex, dateBounds, activeDashboardTab]);

  // Grouped Timeline Slots (Hour by Hour)
  const timelineSlots = useMemo(() => {
    if (activeDashboardTab !== 'hourly') return [];
    const slots = HOURLY_SLOTS.filter(s => s.id !== 'all');
    const targetSlots = selectedHourlySlot === 'all' 
      ? slots 
      : slots.filter(s => s.id === selectedHourlySlot);

    return targetSlots.map(slot => {
      const subMap = hourlyWorkData.slotsMap.get(slot.id);
      let employees = subMap ? Array.from(subMap.values()) : [];

      if (canViewAll && selectedAgents.length > 0) {
        employees = employees.filter(e => selectedAgents.includes(e.id));
      }

      if (hourlyTableSearch.trim()) {
        const q = hourlyTableSearch.toLowerCase().trim();
        employees = employees.filter(e => 
          (e.name && e.name.toLowerCase().includes(q)) ||
          (e.dept && e.dept.toLowerCase().includes(q))
        );
      }

      // Filter to only employees who had actions in this specific hour
      const activeEmployees = employees.filter(e => e.totalActions > 0 || e.leadsCreated > 0 || e.stageChanges > 0 || e.notesAdded > 0 || e.leadsWorked > 0);

      // Sort
      activeEmployees.sort((a, b) => {
        let valA = a[hourlyTableSortKey];
        let valB = b[hourlyTableSortKey];

        if (typeof valA === 'string') {
          valA = valA.toLowerCase();
          valB = (valB || '').toLowerCase();
          return hourlyTableSortDir === 'asc' ? valA.localeCompare(valB) : valB.localeCompare(valA);
        }

        valA = Number(valA) || 0;
        valB = Number(valB) || 0;
        return hourlyTableSortDir === 'asc' ? valA - valB : valB - valA;
      });

      const totals = {
        leadsWorked: 0,
        leadsCreated: 0,
        stageChanges: 0,
        remarksAdded: 0,
        notesAdded: 0,
        stage1: 0,
        stage2: 0,
        stage3: 0,
        stage4: 0,
        stage5: 0,
        stage6: 0,
        stage7: 0,
        totalActions: 0
      };

      activeEmployees.forEach(e => {
        totals.leadsWorked += e.leadsWorked;
        totals.leadsCreated += e.leadsCreated;
        totals.stageChanges += e.stageChanges;
        totals.remarksAdded += e.remarksAdded;
        totals.notesAdded += e.notesAdded;
        totals.stage1 += e.stage1;
        totals.stage2 += e.stage2;
        totals.stage3 += e.stage3;
        totals.stage4 += e.stage4;
        totals.stage5 += e.stage5;
        totals.stage6 += e.stage6;
        totals.stage7 += e.stage7;
        totals.totalActions += e.totalActions;
      });

      return {
        slot,
        activeEmployees,
        totals,
        hasActivity: activeEmployees.length > 0
      };
    });
  }, [hourlyWorkData, selectedHourlySlot, selectedAgents, canViewAll, hourlyTableSearch, hourlyTableSortKey, hourlyTableSortDir, activeDashboardTab]);

  // Flat timeline rows with prominent Time Slot column
  const flatHourlyRows = useMemo(() => {
    if (activeDashboardTab !== 'hourly') return [];
    const rows = [];
    timelineSlots.forEach(t => {
      t.activeEmployees.forEach(emp => {
        rows.push({
          ...emp,
          slotLabel: t.slot.label,
          slotShort: t.slot.shortLabel,
          slotId: t.slot.id,
          startHour: t.slot.startHour
        });
      });
    });

    if (hourlyTableSortKey === 'time') {
      rows.sort((a, b) => {
        const hA = a.startHour ?? 99;
        const hB = b.startHour ?? 99;
        return hourlyTableSortDir === 'asc' ? hA - hB : hB - hA;
      });
    }

    return rows;
  }, [timelineSlots, hourlyTableSortKey, hourlyTableSortDir, activeDashboardTab]);

  // Employee x Hours Matrix Grid
  const employeeHourlyMatrix = useMemo(() => {
    if (activeDashboardTab !== 'hourly') return [];
    const { memberEntries } = memberIndex;
    const slots = HOURLY_SLOTS.filter(s => s.id !== 'all');

    let list = memberEntries.map(member => {
      const row = {
        id: member.id,
        name: member.name,
        dept: member.dept,
        role: member.role,
        slots: {},
        totalActions: 0,
        totalWorked: 0,
        totalLeads: 0,
        totalStages: 0,
        totalRemarks: 0,
        totalNotes: 0
      };

      slots.forEach(slot => {
        const slotMap = hourlyWorkData.slotsMap.get(slot.id);
        const memberData = slotMap?.get(member.id);
        const actions = memberData ? memberData.totalActions : 0;
        row.slots[slot.id] = {
          actions,
          worked: memberData?.leadsWorked || 0,
          leads: memberData?.leadsCreated || 0,
          stages: memberData?.stageChanges || 0,
          remarks: memberData?.remarksAdded || 0,
          notes: memberData?.notesAdded || 0
        };
        row.totalActions += actions;
        row.totalWorked += (memberData?.leadsWorked || 0);
        row.totalLeads += (memberData?.leadsCreated || 0);
        row.totalStages += (memberData?.stageChanges || 0);
        row.totalRemarks += (memberData?.remarksAdded || 0);
        row.totalNotes += (memberData?.notesAdded || 0);
      });

      return row;
    });

    if (canViewAll && selectedAgents.length > 0) {
      list = list.filter(item => selectedAgents.includes(item.id));
    }

    if (hourlyTableSearch.trim()) {
      const q = hourlyTableSearch.toLowerCase().trim();
      list = list.filter(item => 
        (item.name && item.name.toLowerCase().includes(q)) ||
        (item.dept && item.dept.toLowerCase().includes(q))
      );
    }

    list.sort((a, b) => b.totalActions - a.totalActions);
    return list.filter(e => e.totalActions > 0 || e.totalWorked > 0);
  }, [memberIndex, hourlyWorkData, selectedAgents, canViewAll, hourlyTableSearch, activeDashboardTab]);

  const activeHourlyTotals = useMemo(() => {
    const totals = {
      leadsWorked: 0,
      leadsCreated: 0,
      stageChanges: 0,
      remarksAdded: 0,
      notesAdded: 0,
      stage1: 0,
      stage2: 0,
      stage3: 0,
      stage4: 0,
      stage5: 0,
      stage6: 0,
      stage7: 0,
      totalActions: 0,
      totalAssigned: 0
    };

    if (activeDashboardTab !== 'hourly') return totals;

    flatHourlyRows.forEach(item => {
      totals.leadsWorked += (item.leadsWorked || 0);
      totals.leadsCreated += item.leadsCreated;
      totals.stageChanges += item.stageChanges;
      totals.remarksAdded += (item.remarksAdded || 0);
      totals.notesAdded += item.notesAdded;
      totals.stage1 += item.stage1;
      totals.stage2 += item.stage2;
      totals.stage3 += item.stage3;
      totals.stage4 += item.stage4;
      totals.stage5 += item.stage5;
      totals.stage6 += item.stage6;
      totals.stage7 += item.stage7;
      totals.totalActions += item.totalActions;
      totals.totalAssigned += item.totalAssigned;
    });

    return totals;
  }, [flatHourlyRows, activeDashboardTab]);

  const handleHourlySort = (key) => {
    if (hourlyTableSortKey === key) {
      setHourlyTableSortDir(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
      setHourlyTableSortKey(key);
      setHourlyTableSortDir(key === 'name' ? 'asc' : 'desc');
    }
  };

  // Helper to trigger interactive drilldown popup
  const openDrilldown = (member, slot, metricKey, metricLabel) => {
    setDrilldownSearch('');
    setHourlyDrilldown({
      member,
      slotId: slot.id,
      slotLabel: slot.label,
      metricKey,
      metricLabel
    });
  };

  // Extract detailed action logs for the open drilldown modal
  const drilldownItems = useMemo(() => {
    if (!hourlyDrilldown) return [];
    const { member, slotId, metricKey } = hourlyDrilldown;
    const { findMember } = memberIndex;

    const items = [];
    const processedActionKeys = new Set();
    const uniqueLeadsMap = new Map(); // Dedicated deduplication map for 'leadsWorked'

    leads.forEach(lead => {
      const creator = findMember(lead.created_by) || findMember(lead.entry_by) || findMember(lead.user_id);
      const leadDate = lead.created_at || lead.lead_date;
      const leadHour = getLocalHour(leadDate);
      const leadSlotId = getSlotIdForHour(leadHour);

      // 1. Lead Creation Action
      if (creator && creator.id === member.id && checkDateWithinBounds(leadDate, dateBounds)) {
        if (slotId === 'all' || slotId === leadSlotId) {
          const isTargetStage = metricKey.startsWith('stage') && getStageNumber(lead.status) === Number(metricKey.replace('stage', ''));
          const shouldInclude = 
            metricKey === 'all' || 
            metricKey === 'totalActions' || 
            metricKey === 'leadsWorked' || 
            metricKey === 'leadsCreated' ||
            isTargetStage;

          if (shouldInclude) {
            const actionKey = `create-${lead.id}-${leadDate}`;
            if (!processedActionKeys.has(actionKey)) {
              processedActionKeys.add(actionKey);
              const itemObj = {
                id: actionKey,
                type: 'create',
                typeLabel: 'Lead Created',
                typeBadgeColor: '#059669',
                lead,
                leadId: lead.lead_ref_id || lead.lead_id || lead.lead_no || (lead.id ? String(lead.id).slice(0, 8) : '—'),
                businessName: lead.company || lead.company_name || lead.business_name || lead.firm_name || '—',
                contactPerson: lead.name || lead.contact_person || lead.client_name || lead.customer_name || '—',
                phone: lead.phone || lead.mobile || '—',
                stage: lead.status || '01 - New Stage',
                stageNum: getStageNumber(lead.status),
                timestamp: leadDate,
                noteText: lead.notes || lead.remarks || 'New lead registered in CRM',
                author: creator.name
              };

              if (metricKey === 'leadsWorked') {
                const leadKey = lead.id || lead.lead_ref_id;
                if (leadKey && !uniqueLeadsMap.has(leadKey)) {
                  uniqueLeadsMap.set(leadKey, itemObj);
                }
              } else {
                items.push(itemObj);
              }
            }
          }
        }
      }

      // 2. Notes & Stage Changes
      if (Array.isArray(lead.lead_notes) && lead.lead_notes.length > 0) {
        const notes = lead.lead_notes;
        for (let nIdx = 0; nIdx < notes.length; nIdx++) {
          const note = notes[nIdx];
          if (!note || !note.created_at) continue;

          if (checkDateWithinBounds(note.created_at, dateBounds)) {
            const rawAuthor = note.created_by ? String(note.created_by).trim() : '';
            const isSystemLog = !rawAuthor || 
              rawAuthor.toLowerCase() === 'system' || 
              rawAuthor.toLowerCase().includes('webhook') || 
              rawAuthor.toLowerCase().includes('bot') || 
              rawAuthor.toLowerCase().includes('automation');

            const noteAuthor = !isSystemLog ? findMember(rawAuthor) : null;

            if (noteAuthor && noteAuthor.id === member.id) {
              const noteHour = getLocalHour(note.created_at);
              const noteSlotId = getSlotIdForHour(noteHour);

              if (slotId === 'all' || slotId === noteSlotId) {
                const isStageChange = isStageChangeNote(note.note_text);
                const isAssignmentLog = isSystemLogOrAssignmentNote(note.note_text);

                // Exclude system assignment logs from employee drilldown
                if (isAssignmentLog) continue;

                const stNum = getStageNumber(lead.status);

                let shouldInclude = false;
                if (metricKey === 'all' || metricKey === 'totalActions' || metricKey === 'leadsWorked') {
                  shouldInclude = true;
                } else if (metricKey === 'stageChanges' && isStageChange) {
                  shouldInclude = true;
                } else if (metricKey === 'remarksAdded' && !isStageChange) {
                  shouldInclude = true;
                } else if (metricKey.startsWith('stage')) {
                  const targetStNum = Number(metricKey.replace('stage', ''));
                  shouldInclude = (stNum === targetStNum);
                }

                if (shouldInclude) {
                  const actionKey = `note-${note.id || nIdx}-${note.created_at}`;
                  if (!processedActionKeys.has(actionKey)) {
                    processedActionKeys.add(actionKey);
                    const itemObj = {
                      id: actionKey,
                      type: isStageChange ? 'stage_change' : 'remark',
                      typeLabel: isStageChange ? 'Stage Change' : 'Remark Note',
                      typeBadgeColor: isStageChange ? '#7c3aed' : '#d97706',
                      lead,
                      leadId: lead.lead_ref_id || lead.lead_id || lead.lead_no || (lead.id ? String(lead.id).slice(0, 8) : '—'),
                      businessName: lead.company || lead.company_name || lead.business_name || lead.firm_name || '—',
                      contactPerson: lead.name || lead.contact_person || lead.client_name || lead.customer_name || '—',
                      phone: lead.phone || lead.mobile || '—',
                      stage: lead.status || '01 - New Stage',
                      stageNum: stNum,
                      timestamp: note.created_at,
                      noteText: note.note_text || '—',
                      author: noteAuthor.name
                    };

                    if (metricKey === 'leadsWorked') {
                      const leadKey = lead.id || lead.lead_ref_id;
                      if (leadKey) {
                        const existing = uniqueLeadsMap.get(leadKey);
                        if (!existing || new Date(note.created_at || 0) > new Date(existing.timestamp || 0)) {
                          uniqueLeadsMap.set(leadKey, itemObj);
                        }
                      }
                    } else {
                      items.push(itemObj);
                    }
                  }
                }
              }
            }
          }
        }
      }
    });

    const resultList = metricKey === 'leadsWorked' ? Array.from(uniqueLeadsMap.values()) : items;
    resultList.sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0));
    return resultList;
  }, [hourlyDrilldown, leads, memberIndex, dateBounds]);

  const filteredDrilldownItems = useMemo(() => {
    if (!drilldownSearch.trim()) return drilldownItems;
    const q = drilldownSearch.toLowerCase().trim();
    return drilldownItems.filter(item => 
      String(item.leadId).toLowerCase().includes(q) ||
      String(item.businessName).toLowerCase().includes(q) ||
      String(item.contactPerson).toLowerCase().includes(q) ||
      String(item.phone).toLowerCase().includes(q) ||
      String(item.stage).toLowerCase().includes(q) ||
      String(item.noteText).toLowerCase().includes(q)
    );
  }, [drilldownItems, drilldownSearch]);

  return (
    <div className="lead-dashboard">
      
      {/* Top Header & Interactive Filter Bar */}
      <div className="crm-saas-card flex flex-col gap-3 px-4 py-3.5">
        <div className="flex justify-between items-center flex-wrap gap-3">
          <div>
            <h2 className="m-0 text-[16px] md:text-lg font-bold text-ink flex items-center gap-2">
              <Sparkles size={20} className="text-accent shrink-0" />
              {canViewAll ? 'Enterprise Lead Dashboard' : `${userName}'s Lead Performance Dashboard`}
            </h2>
            <p className="hidden md:block m-0 mt-1 text-xs text-muted">
              {canViewAll ? 'Role-based summary across all team leads, pipeline stages, & agent allocations.' : 'Personalized summary of your assigned leads, stage progress, & urgent follow-ups.'}
            </p>
          </div>

          {/* Filter Bar Controls */}
          <div className="flex items-center gap-2.5 flex-wrap">
            
            {/* Multi-Select Employee Filter with Chips (Admin / Manager Only) */}
            {canViewAll && (
              <div ref={agentDropdownRef} className="relative min-w-[min(100%,220px)]">
                <div 
                  onClick={() => setIsAgentDropdownOpen(!isAgentDropdownOpen)}
                  className="crm-saas-input flex items-center justify-between px-3 py-1.5 cursor-pointer text-xs sm:text-sm text-ink"
                >
                  <div className="flex items-center gap-1.5">
                    <Users size={16} className="text-accent shrink-0" />
                    <span className="font-medium tabular-nums">
                      {selectedAgents.length === 0 ? 'All Employees' : `${selectedAgents.length} Selected`}
                    </span>
                  </div>
                  <ChevronDown size={16} className="text-muted shrink-0" />
                </div>

                {isAgentDropdownOpen && (
                  <div className="crm-saas-card absolute top-[105%] left-0 min-w-[min(280px,calc(100vw-48px))] max-h-[260px] overflow-y-auto overflow-x-hidden shadow-xl z-[9999] p-2">
                    <input
                      type="text"
                      autoComplete="off"
                      value={agentSearch}
                      onChange={(e) => setAgentSearch(e.target.value)}
                      placeholder="Search employee..."
                      className="crm-saas-input w-full px-2.5 py-1.5 text-xs mb-2 box-border"
                    />

                    <div
                      onClick={() => { setSelectedAgents([]); setIsAgentDropdownOpen(false); }}
                      className={`px-2.5 py-1.5 cursor-pointer text-xs font-semibold rounded-md flex items-center justify-between mb-1 transition-colors ${
                        selectedAgents.length === 0
                          ? 'text-blue-700 dark:text-blue-300 bg-blue-500/10'
                          : 'text-ink bg-transparent hover:bg-raised'
                      }`}
                    >
                      <span>👥 All Employees</span>
                      {selectedAgents.length === 0 && <Check size={14} className="text-blue-600 dark:text-blue-400" />}
                    </div>

                    <div className="border-0 border-t border-solid border-line pt-1">
                      {filteredAgentOptions.length > 0 ? (
                        filteredAgentOptions.map((m) => {
                          const agentId = m.user_id || m.id;
                          const isSelected = selectedAgents.includes(agentId);
                          return (
                            <div
                              key={agentId}
                              onClick={() => toggleAgentSelection(agentId)}
                              className={`px-2.5 py-1.5 cursor-pointer text-xs rounded-md flex items-center justify-between mb-0.5 transition-colors ${
                                isSelected
                                  ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 font-semibold'
                                  : 'bg-transparent text-ink font-normal hover:bg-raised'
                              }`}
                            >
                              <div>
                                <div>{m.emp_name}</div>
                                {m.emp_department && <div className="text-[0.72rem] text-muted">{m.emp_department}</div>}
                              </div>
                              {isSelected && <Check size={14} className="text-indigo-600 dark:text-indigo-300 shrink-0" />}
                            </div>
                          );
                        })
                      ) : (
                        <div className="p-2 text-xs text-muted">No matching employees</div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Extended Calendar Date Range Selector */}
            <DateRangePicker
              preset={dateRangeFilter}
              startDate={customStartDate}
              endDate={customEndDate}
              allowAllTime={true}
              title="Select Analytics Date Range"
              onChange={({ preset, startDate, endDate }) => {
                setDateRangeFilter(preset);
                setCustomStartDate(startDate);
                setCustomEndDate(endDate);
              }}
            />

            {activeDashboardTab === 'hourly' && (
              <button
                type="button"
                onClick={fetchLiveHourlyData}
                disabled={isHourlySyncing}
                title="Sync latest live hourly actions directly from cloud"
                className={`crm-saas-btn-secondary flex items-center gap-1.5 px-3 py-1.5 text-xs ${
                  isHourlySyncing
                    ? 'bg-accent/10 text-accent border-accent/30 cursor-wait'
                    : 'cursor-pointer'
                }`}
              >
                <RefreshCw size={14} className={isHourlySyncing ? 'animate-spin' : ''} />
                <span>{isHourlySyncing ? 'Syncing...' : 'Live Sync'}</span>
              </button>
            )}

          </div>
        </div>

        {/* Selected Employee Filter Chips Row */}
        {canViewAll && selectedAgents.length > 0 && (
          <div className="flex items-center gap-2 flex-wrap pt-2 border-0 border-t border-solid border-line">
            <span className="text-xs text-muted font-semibold">Active Filters:</span>
            {selectedAgents.map(agentId => {
              const agent = activeTeamMembers.find(m => (m.user_id === agentId || m.id === agentId));
              return (
                <span
                  key={agentId}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-solid border-blue-500/30 text-xs font-semibold"
                >
                  🏷️ {agent ? agent.emp_name : agentId}
                  <X 
                    size={13} 
                    onClick={() => removeAgentChip(agentId)}
                    className="cursor-pointer text-blue-700 dark:text-blue-300 hover:opacity-75"
                  />
                </span>
              );
            })}
            <button
              type="button"
              onClick={() => setSelectedAgents([])}
              className="bg-transparent border-0 text-red-600 dark:text-red-400 text-xs font-semibold cursor-pointer px-1.5 py-0.5 hover:underline"
            >
              Clear Chips
            </button>
          </div>
        )}

        {/* Navigation Sub-Tabs: Overview vs Hourly Work */}
        <div className="flex items-center gap-2 flex-wrap border-0 border-t border-solid border-line pt-3 mt-1">
          <div className="crm-saas-pill-track flex max-w-full overflow-x-auto whitespace-nowrap no-scrollbar">
            {canViewOverview && (
              <button
                type="button"
                onClick={() => setActiveDashboardTab('overview')}
                className={`shrink-0 whitespace-nowrap px-3.5 py-1.5 rounded-lg border border-solid cursor-pointer flex items-center gap-1.5 text-sm transition-colors ${
                  activeDashboardTab === 'overview'
                    ? 'border-accent bg-accent text-white font-bold shadow-xs'
                    : 'border-transparent bg-transparent text-muted font-medium hover:text-ink hover:bg-surface'
                }`}
              >
                <Sparkles size={15} />
                <span>Overview & Pipeline</span>
              </button>
            )}

            {canViewHourlyWork && (
              <button
                type="button"
                onClick={() => setActiveDashboardTab('hourly')}
                className={`shrink-0 whitespace-nowrap px-3.5 py-1.5 rounded-lg border border-solid cursor-pointer flex items-center gap-1.5 text-sm transition-colors ${
                  activeDashboardTab === 'hourly'
                    ? 'border-accent bg-accent text-white font-bold shadow-xs'
                    : 'border-transparent bg-transparent text-muted font-medium hover:text-ink hover:bg-surface'
                }`}
              >
                <Timer size={15} />
                <span>Hourly Work</span>
                {hourlyWorkData.totalDayActions > 0 && (
                  <span className={`text-[12px] md:text-[0.72rem] font-bold px-1.5 py-0.5 rounded-full tabular-nums ${
                    activeDashboardTab === 'hourly'
                      ? 'bg-white/25 text-white'
                      : 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                  }`}>
                    {hourlyWorkData.totalDayActions}
                  </span>
                )}
              </button>
            )}
          </div>

          {lastSyncedTime && activeDashboardTab === 'hourly' && (
            <span className="ml-auto text-xs text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5 font-semibold tabular-nums">
              <span className="w-[7px] h-[7px] rounded-full bg-emerald-500 inline-block"></span>
              Live Synced ({formatActionTimestamp(lastSyncedTime)})
            </span>
          )}
        </div>

      </div>

      {!canViewOverview && !canViewHourlyWork && (
        <div className="card crm-saas-card p-6 my-8 mx-auto max-w-[600px] text-center text-muted">
          <h3 className="m-0 mb-2 text-red-600 dark:text-red-400 font-bold text-lg">Access Denied</h3>
          <p className="m-0 text-sm">You do not have permission to view Lead Dashboard or Hourly Work.</p>
        </div>
      )}

      {/* Overview Tab Content */}
      {activeDashboardTab === 'overview' && canViewOverview && (
        <div className="lead-overview">
          {/* KPI Cards Row */}
          <div className="lead-metrics lux-stagger">
        
        {/* Total Leads */}
        <div className="crm-saas-card px-3 py-2.5 md:px-3.5 md:py-3">
          <div className="flex justify-between items-center gap-1">
            <span className="text-[13px] md:text-xs text-muted font-semibold leading-snug">{canViewAll ? 'Total System Leads' : 'My Total Leads'}</span>
            <div className="w-7 h-7 rounded-lg bg-blue-500/10 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0">
              <Users size={18} />
            </div>
          </div>
          <div className="text-[1.45rem] md:text-[1.75rem] font-extrabold text-ink mt-1.5 tabular-nums">{metrics.total}</div>
          <div className="text-[12px] md:text-xs text-muted mt-1 flex items-center gap-1 tabular-nums">
            <TrendingUp size={12} className="text-emerald-500 shrink-0" /> {metrics.winRate}% Conversion Rate
          </div>
        </div>

        {/* Follow-ups Due Today */}
        <div className={`crm-saas-card px-3 py-2.5 md:px-3.5 md:py-3 ${metrics.dueToday > 0 ? 'border-amber-500/40' : ''}`}>
          <div className="flex justify-between items-center gap-1">
            <span className="text-[13px] md:text-xs text-muted font-semibold leading-snug">Due Today</span>
            <div className="w-7 h-7 rounded-lg bg-amber-500/10 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0">
              <Clock size={18} />
            </div>
          </div>
          <div className={`text-[1.45rem] md:text-[1.75rem] font-extrabold mt-1.5 tabular-nums ${metrics.dueToday > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-ink'}`}>{metrics.dueToday}</div>
          <div className="text-[12px] md:text-xs text-muted mt-1">Requires action today</div>
        </div>

        {/* Overdue Follow-ups */}
        <div className={`crm-saas-card px-3 py-2.5 md:px-3.5 md:py-3 ${metrics.overdue > 0 ? 'border-red-500/40' : ''}`}>
          <div className="flex justify-between items-center gap-1">
            <span className="text-[13px] md:text-xs text-muted font-semibold leading-snug">Overdue Follow-ups</span>
            <div className="w-7 h-7 rounded-lg bg-red-500/10 flex items-center justify-center text-red-600 dark:text-red-400 shrink-0">
              <AlertCircle size={18} />
            </div>
          </div>
          <div className={`text-[1.45rem] md:text-[1.75rem] font-extrabold mt-1.5 tabular-nums ${metrics.overdue > 0 ? 'text-red-600 dark:text-red-400' : 'text-ink'}`}>{metrics.overdue}</div>
          <div className={`text-[12px] md:text-xs mt-1 ${metrics.overdue > 0 ? 'text-red-600 dark:text-red-400' : 'text-muted'}`}>Pending past due date</div>
        </div>

        {/* Unassigned Leads / New Leads */}
        <div className="crm-saas-card px-3 py-2.5 md:px-3.5 md:py-3">
          <div className="flex justify-between items-center gap-1">
            <span className="text-[13px] md:text-xs text-muted font-semibold leading-snug">{canViewAll ? 'Unassigned Leads' : 'New Stage Leads'}</span>
            <div className="w-7 h-7 rounded-lg bg-indigo-500/10 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shrink-0">
              <UserCheck size={18} />
            </div>
          </div>
          <div className="text-[1.45rem] md:text-[1.75rem] font-extrabold text-ink mt-1.5 tabular-nums">
            {canViewAll ? metrics.unassigned : metrics.newLeads}
          </div>
          <div className="text-[12px] md:text-xs text-muted mt-1">
            {canViewAll ? 'Open for allocation' : 'Fresh incoming leads'}
          </div>
        </div>

        {/* Conversions / Won */}
        <div className="crm-saas-card px-3 py-2.5 md:px-3.5 md:py-3">
          <div className="flex justify-between items-center gap-1">
            <span className="text-[13px] md:text-xs text-muted font-semibold leading-snug">Converted / Final</span>
            <div className="w-7 h-7 rounded-lg bg-emerald-500/10 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
              <CheckCircle2 size={18} />
            </div>
          </div>
          <div className="text-[1.45rem] md:text-[1.75rem] font-extrabold text-emerald-600 dark:text-emerald-400 mt-1.5 tabular-nums">{metrics.conversion}</div>
          <div className="text-[12px] md:text-xs text-emerald-600 dark:text-emerald-400 mt-1 font-semibold">Successfully converted</div>
        </div>

      </div>

      {/* Stage Breakdown Interactive Grid */}
      <div className="crm-saas-card px-4 py-3.5">
        <div className="flex justify-between items-center mb-3">
          <div>
            <h3 className="m-0 text-base font-bold text-ink flex items-center gap-2">
              <Layers size={18} className="text-accent" />
              Pipeline Stage Breakdown
            </h3>
            <p className="hidden md:block m-0 mt-0.5 text-xs text-muted">
              Click any stage card to jump directly to those filtered leads.
            </p>
          </div>
        </div>

        <div className="lead-stages">
          {stageData.map(item => (
            <div
              key={item.stage}
                role={onNavigateStage ? 'button' : undefined}
                tabIndex={onNavigateStage ? 0 : undefined}
                onKeyDown={event => {
                  if (onNavigateStage && (event.key === 'Enter' || event.key === ' ')) {
                    event.preventDefault();
                    onNavigateStage(item.stage);
                  }
                }}
              onClick={() => onNavigateStage && onNavigateStage(item.stage)}
              className="crm-saas-card-interactive bg-raised px-3 py-2.5 rounded-xl border border-l-4 border-solid cursor-pointer transition-all hover:-translate-y-0.5 hover:shadow-md"
              style={{
                borderColor: `${item.color}33`,
                borderLeftColor: item.color
              }}
            >
              <div className="text-xs text-muted font-semibold uppercase tracking-wide tabular-nums">
                {item.stage.split(' - ')[0]}
              </div>
              <div className="text-sm font-bold text-ink mt-1 [overflow-wrap:anywhere]">
                {item.shortName}
              </div>
              <div className="flex justify-between items-end mt-2.5">
                <span className="text-2xl font-extrabold tabular-nums" style={{ color: `color-mix(in srgb, ${item.color} 52%, var(--spc-view-text))` }}>{item.count}</span>
                <span className="text-[0.72rem] font-semibold flex items-center gap-0.5" style={{ color: `color-mix(in srgb, ${item.color} 40%, var(--spc-view-text))` }}>
                  View <ArrowRight size={12} />
                </span>
              </div>

              {/* Sub-stages count breakdown list */}
              {item.substages && item.substages.length > 0 && (
                <div className="mt-2.5 pt-2 border-0 border-t border-dashed border-line flex flex-col gap-1">
                  {item.substages.map(sub => (
                    <div key={sub.label} className="flex justify-between items-center text-xs">
                      <span className="text-muted truncate max-w-[78%]" title={sub.label}>
                        ↳ {sub.label}
                      </span>
                      <span className="font-bold bg-surface px-1.5 py-0.5 rounded border border-solid border-line text-[0.72rem] tabular-nums" style={{ color: item.color }}>
                        {sub.count}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Middle Grid: Charts & Action Queue */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,360px),1fr))] gap-3">
        
        {/* Stage Distribution Bar Chart */}
        <div className="crm-saas-card px-4 py-3.5">
          <h3 className="m-0 mb-4 text-base font-bold text-ink">
            Stage Lead Counts
          </h3>
          <div className="w-full h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stageData} margin={{ top: 10, right: 10, left: -20, bottom: 25 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border-light)" />
                <XAxis dataKey="shortName" tick={{ fontSize: 11, fill: 'var(--text-secondary)' }} interval={0} angle={-25} textAnchor="end" />
                <YAxis tick={{ fontSize: 11, fill: 'var(--text-secondary)' }} />
                <RechartsTooltip
                  cursor={{ fill: 'var(--spc-view-raised)' }}
                  contentStyle={{
                    backgroundColor: 'color-mix(in srgb, var(--spc-view-surface) 88%, transparent)',
                    backdropFilter: 'blur(12px)',
                    border: '1px solid var(--spc-view-border)',
                    color: 'var(--spc-view-text)',
                    borderRadius: '10px',
                    fontSize: '0.85rem',
                    boxShadow: '0 8px 24px rgba(15, 23, 42, 0.12)'
                  }}
                  itemStyle={{ color: 'var(--spc-view-text)' }}
                />
                <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                  {stageData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Lead Source Pie Chart */}
        <div className="crm-saas-card px-4 py-3.5">
          <h3 className="m-0 mb-4 text-base font-bold text-ink">
            Lead Source Distribution
          </h3>
          <div className="w-full h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={sourceData}
                  cx="50%"
                  cy="50%"
                  outerRadius={80}
                  dataKey="value"
                  label={({ name, percent }) => `${name} (${(percent * 100).toFixed(0)}%)`}
                  labelLine={false}
                >
                  {sourceData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                  ))}
                </Pie>
                <RechartsTooltip
                  contentStyle={{
                    backgroundColor: 'color-mix(in srgb, var(--spc-view-surface) 88%, transparent)',
                    backdropFilter: 'blur(12px)',
                    border: '1px solid var(--spc-view-border)',
                    color: 'var(--spc-view-text)',
                    borderRadius: '10px',
                    fontSize: '0.85rem',
                    boxShadow: '0 8px 24px rgba(15, 23, 42, 0.12)'
                  }}
                  itemStyle={{ color: 'var(--spc-view-text)' }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>

      </div>

      {/* Admin / Manager Team Performance & Stage Allocation Matrix */}
      {canViewAll && teamAllocationSummary.length > 0 && (
        <div className="crm-saas-card px-4 py-3.5">
          <div className="flex justify-between items-center mb-3 flex-wrap gap-3">
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h3 className="m-0 text-base font-bold text-ink flex items-center gap-2">
                  <Users size={18} className="text-accent" />
                  Team Lead Allocation & Action Summary
                </h3>
                <span className={`text-[0.72rem] px-2 py-0.5 rounded-lg border border-solid font-semibold ${
                  dateRangeFilter === 'today'
                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                    : 'bg-raised text-muted border-line'
                }`}>
                  Period: {dateRangeFilter === 'all' ? 'All Time' : dateRangeFilter === 'today' ? 'Today' : dateRangeFilter === 'yesterday' ? 'Yesterday' : dateRangeFilter === 'this_week' ? 'This Week' : dateRangeFilter === 'last_week' ? 'Last Week' : dateRangeFilter === 'this_month' ? 'This Month' : dateRangeFilter === 'last_month' ? 'Last Month' : 'Custom Range'}
                </span>
              </div>
              <p className="hidden md:block m-0 mt-0.5 text-xs text-muted">
                Overview of leads created, stage transitions, and pipeline stage breakdown across all team members.
              </p>
            </div>

            {/* In-table Search Bar */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                <input
                  type="text"
                  placeholder="Search member..."
                  value={tableSearch}
                  onChange={(e) => setTableSearch(e.target.value)}
                  className="crm-saas-input py-1.5 pr-2.5 pl-7 text-xs w-full sm:w-[170px]"
                />
              </div>
              <TableViewToggle view={summaryView} onChange={setSummaryView} />
            </div>
          </div>

          <LeadWorkspaceTable id="LeadDashboard-1" view={summaryView} widths={{ employee: 190, created: 106, changes: 112, notes: 100, ...Object.fromEntries(PIPELINE_STAGES.map(stage => ['stage' + stage.num, 104])), total: 126 }}
            rows={filteredAndSortedTeamSummary} query={[tableSearch, tableSortKey, tableSortDir, dateRangeFilter, customStartDate, customEndDate, selectedAgents]}>
            {(grid, mapRows) => <table data-column-resize-managed="true" className="w-full border-collapse text-sm" style={{ minWidth: grid.minWidth }}>
              {grid.columns}
              <thead>
                {/* Primary Header Row */}
                <tr className="bg-raised border-0 border-b border-solid border-line">
                  <th
                    onClick={() => handleTableSort('name')}
                    title="Click to sort by Employee Name"
                    className="py-3 px-4 font-semibold text-muted text-left cursor-pointer align-middle border-0 border-r border-solid border-line select-none"
                  >
                    <div className="flex items-center gap-1.5">
                      <span>Employee Name</span>
                      <ArrowUpDown size={13} className={tableSortKey === 'name' ? 'opacity-100 text-accent' : 'opacity-35'} />
                    </div>
                    {grid.handle('employee')}
                  </th>

                  <th
                    onClick={() => handleTableSort('leadsCreated')}
                    title="Click to sort by Leads Created"
                    className="py-3 px-3 font-semibold text-muted text-center cursor-pointer align-middle border-0 border-r border-solid border-line select-none"
                  >
                    <div className="flex items-center justify-center gap-1.5">
                      <span>Leads Created</span>
                      <ArrowUpDown size={13} className={tableSortKey === 'leadsCreated' ? 'opacity-100 text-accent' : 'opacity-35'} />
                    </div>
                    {grid.handle('created')}
                  </th>

                  <th
                    onClick={() => handleTableSort('stageChanges')}
                    title="Click to sort by Stage Changes"
                    className="py-3 px-3 font-semibold text-muted text-center cursor-pointer align-middle border-0 border-r border-solid border-line select-none"
                  >
                    <div className="flex items-center justify-center gap-1.5">
                      <span>Stage Changes</span>
                      <ArrowUpDown size={13} className={tableSortKey === 'stageChanges' ? 'opacity-100 text-accent' : 'opacity-35'} />
                    </div>
                    {grid.handle('changes')}
                  </th>

                  <th
                    onClick={() => handleTableSort('notesAdded')}
                    title="Click to sort by Notes Added"
                    className="py-3 px-3 font-semibold text-muted text-center cursor-pointer align-middle border-0 border-r border-solid border-line select-none"
                  >
                    <div className="flex items-center justify-center gap-1.5">
                      <span>Notes</span>
                      <ArrowUpDown size={13} className={tableSortKey === 'notesAdded' ? 'opacity-100 text-accent' : 'opacity-35'} />
                    </div>
                    {grid.handle('notes')}
                  </th>

                  {/* Individual stage columns */}
                  {PIPELINE_STAGES.map(stage => {
                    const key = `stage${stage.num}`;
                    const isSorted = tableSortKey === key;
                    return (
                      <th
                        key={stage.num}
                        onClick={() => handleTableSort(key)}
                        title={`Sort by ${stage.fullName}`}
                        className="py-2 px-1.5 text-center cursor-pointer border-0 border-r border-solid border-line transition-colors select-none"
                        style={isSorted ? { background: `${stage.color}15` } : undefined}
                      >
                        <div className="flex flex-col items-center gap-0.5">
                          <span className="font-bold text-xs flex items-center gap-0.5" style={{ color: stage.color }}>
                            {stage.name}
                            {isSorted && <span className="text-[0.65rem]">{tableSortDir === 'asc' ? '▲' : '▼'}</span>}
                          </span>
                          <span className="text-[0.67rem] text-muted font-medium">
                            {stage.label}
                          </span>
                        </div>
                        {grid.handle('stage' + stage.num)}
                      </th>
                    );
                  })}

                  <th
                    onClick={() => handleTableSort('totalAssigned')}
                    title="Click to sort by Total Assigned Leads"
                    className="py-3 px-3 font-semibold text-muted text-center cursor-pointer align-middle select-none"
                  >
                    <div className="flex items-center justify-center gap-1.5">
                      <span>Total Assigned</span>
                      <ArrowUpDown size={13} className={tableSortKey === 'totalAssigned' ? 'opacity-100 text-accent' : 'opacity-35'} />
                    </div>
                    {grid.handle('total')}
                  </th>
                </tr>
              </thead>

              <tbody>
                {filteredAndSortedTeamSummary.length === 0 ? (
                  <tr>
                    <td colSpan={grid.count} className="p-8 text-center text-muted">
                      No matching team members found.
                    </td>
                  </tr>
                ) : (
                  mapRows((item, idx) => {
                    const initials = (item.name || 'U')
                      .split(' ')
                      .filter(Boolean)
                      .map(p => p[0])
                      .slice(0, 2)
                      .join('')
                      .toUpperCase();

                    return (
                      <tr 
                        key={item.id || idx}
                        className={`border-0 border-b border-solid border-line transition-colors hover:bg-raised ${
                          idx % 2 === 0 ? 'bg-surface' : 'bg-canvas'
                        }`}
                      >
                        {/* Employee Name & Dept */}
                        <td className="py-2.5 px-4 border-0 border-r border-solid border-line">
                          <div className="flex items-center gap-2.5">
                            <div className="w-[30px] h-[30px] rounded-lg bg-gradient-to-br from-blue-500 to-blue-700 text-white flex items-center justify-center font-bold text-xs shrink-0">
                              {initials}
                            </div>
                            <div>
                              <div className="font-semibold text-ink text-sm">
                                {item.name}
                              </div>
                              <div className="text-[0.72rem] text-muted mt-0.5">
                                {item.dept}
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* Leads Created */}
                        <td className="py-2.5 px-3 text-center border-0 border-r border-solid border-line tabular-nums">
                          {item.leadsCreated > 0 ? (
                            <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-xs font-bold inline-block">
                              {item.leadsCreated}
                            </span>
                          ) : (
                            <span className="text-muted opacity-35 text-xs">0</span>
                          )}
                        </td>

                        {/* Stage Changes */}
                        <td className="py-2.5 px-3 text-center border-0 border-r border-solid border-line tabular-nums">
                          {item.stageChanges > 0 ? (
                            <span className="px-2.5 py-0.5 rounded-full bg-violet-500/10 text-violet-700 dark:text-violet-300 text-xs font-bold inline-block">
                              {item.stageChanges}
                            </span>
                          ) : (
                            <span className="text-muted opacity-35 text-xs">0</span>
                          )}
                        </td>

                        {/* Notes Added */}
                        <td className="py-2.5 px-3 text-center border-0 border-r border-solid border-line tabular-nums">
                          {item.notesAdded > 0 ? (
                            <span className="px-2.5 py-0.5 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 text-xs font-bold inline-block">
                              {item.notesAdded}
                            </span>
                          ) : (
                            <span className="text-muted opacity-35 text-xs">0</span>
                          )}
                        </td>

                        {/* Stage Breakdown 1 to 7 */}
                        {PIPELINE_STAGES.map(stage => {
                          const count = item[`stage${stage.num}`] || 0;
                          return (
                            <td 
                              key={stage.num} 
                              className="py-2 px-1.5 text-center border-0 border-r border-solid border-line tabular-nums"
                            >
                              {count > 0 ? (
                                <span 
                                  onClick={() => onNavigateStage && onNavigateStage(stage.fullName)}
                                  title={`View ${count} leads in ${stage.fullName}`}
                                  className={`px-2 py-0.5 rounded-lg text-xs font-bold inline-block shadow-xs transition-transform hover:scale-105 ${
                                    onNavigateStage ? 'cursor-pointer' : 'cursor-default'
                                  }`}
                                  style={{ background: stage.bg, color: stage.color }}
                                >
                                  {count}
                                </span>
                              ) : (
                                <span className="text-muted opacity-30 text-xs">-</span>
                              )}
                            </td>
                          );
                        })}

                        {/* Total Assigned */}
                        <td className="py-2.5 px-3 text-center tabular-nums">
                          <span className="px-2.5 py-0.5 rounded-full bg-blue-500/10 text-blue-700 dark:text-blue-300 text-xs font-bold inline-block">
                            {item.totalAssigned}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>

              {/* Summary Totals Footer */}
              {filteredAndSortedTeamSummary.length > 0 && (
                <tfoot>
                  <tr className="bg-raised border-0 border-t-2 border-solid border-line font-bold tabular-nums">
                    <td className="py-3 px-4 text-ink border-0 border-r border-solid border-line">
                      <div className="flex items-center gap-1.5">
                        <span>Total (Team Summary)</span>
                        <span className="text-xs text-muted font-medium">
                          ({filteredAndSortedTeamSummary.length})
                        </span>
                      </div>
                    </td>

                    <td className="py-3 px-3 text-center text-emerald-600 dark:text-emerald-400 border-0 border-r border-solid border-line text-sm">
                      {teamSummaryTotals.leadsCreated}
                    </td>

                    <td className="py-3 px-3 text-center text-violet-600 dark:text-violet-400 border-0 border-r border-solid border-line text-sm">
                      {teamSummaryTotals.stageChanges}
                    </td>

                    <td className="py-3 px-3 text-center text-amber-600 dark:text-amber-400 border-0 border-r border-solid border-line text-sm">
                      {teamSummaryTotals.notesAdded}
                    </td>

                    {PIPELINE_STAGES.map(stage => (
                      <td 
                        key={stage.num} 
                        className="py-3 px-1.5 text-center border-0 border-r border-solid border-line text-sm"
                        style={{ color: stage.color }}
                      >
                        {teamSummaryTotals[`stage${stage.num}`]}
                      </td>
                    ))}

                    <td className="py-3 px-3 text-center text-blue-600 dark:text-blue-400 text-sm">
                      {teamSummaryTotals.totalAssigned}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>}
          </LeadWorkspaceTable>
        </div>
      )}

      {/* Urgent Action Queue Widget */}
      {urgentQueue.length > 0 && (
        <div className="crm-saas-card px-4 py-3.5">
          <div className="flex justify-between items-center mb-3">
            <div>
              <h3 className="m-0 text-base font-bold text-ink flex items-center gap-2 tabular-nums">
                <Clock size={18} className="text-amber-600 dark:text-amber-400" />
                Today's Urgent Follow-up Queue ({urgentQueue.length})
              </h3>
              <p className="hidden md:block m-0 mt-0.5 text-xs text-muted">
                Leads requiring immediate follow-up or scheduled for today.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,300px),1fr))] gap-2.5">
            {urgentQueue.map(lead => (
              <div 
                key={lead.id} 
                className="px-3.5 py-2.5 bg-raised rounded-xl border border-solid border-line flex justify-between items-center gap-3"
              >
                <div className="min-w-0">
                  <div className="font-bold text-sm text-ink truncate">{lead.company || lead.name || 'Unnamed Business'}</div>
                  <div className="text-xs text-muted mt-1 flex items-center gap-1.5 flex-wrap tabular-nums">
                    {lead.phone ? <MaskedPhoneDisplay phone={lead.phone} size="sm" /> : (lead.email || 'No Contact')}
                    <span>•</span>
                    <span>Stage: <strong className="text-accent">{lead.status?.split(';')[0]}</strong></span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onOpenProfile && onOpenProfile(lead, 'history')}
                  className="crm-saas-btn-primary px-3 py-1.5 cursor-pointer text-xs flex items-center gap-1 shrink-0"
                >
                  View Profile
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )}

      {/* Hourly Work Tab Content */}
      {activeDashboardTab === 'hourly' && canViewHourlyWork && (
        <div className="flex flex-col gap-3">
          
          {/* Hourly Time Slot Selection Bar */}
          <div className="crm-saas-card px-4 py-3.5">
            <div className="flex justify-between items-center mb-3 flex-wrap gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <Clock size={18} className="text-accent" />
                <span className="font-bold text-sm text-ink">
                  Hourly Time Slots:
                </span>
                <span className="hidden md:inline text-xs text-muted">
                  (Click any 1-hour window to inspect team activity in that exact time slot)
                </span>
              </div>
              <span className="text-[12px] md:text-xs bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-solid border-blue-500/25 px-2.5 py-0.5 rounded-md font-bold tabular-nums">
                Active Slot: {HOURLY_SLOTS.find(s => s.id === selectedHourlySlot)?.label || 'All Hours'}
              </span>
            </div>

            <div className="flex gap-2 overflow-x-auto whitespace-nowrap pb-1.5 no-scrollbar md:[scrollbar-width:thin]">
              {HOURLY_SLOTS.map(slot => {
                const isSelected = selectedHourlySlot === slot.id;
                const slotActions = slot.id === 'all' 
                  ? hourlyWorkData.totalDayActions 
                  : (hourlyWorkData.hourlyChartData.find(c => c.slotId === slot.id)?.totalActions || 0);

                return (
                  <button
                    key={slot.id}
                    type="button"
                    onClick={() => setSelectedHourlySlot(slot.id)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-solid text-xs cursor-pointer whitespace-nowrap transition-colors tabular-nums ${
                      isSelected
                        ? 'border-accent bg-accent text-white font-bold shadow-xs'
                        : 'border-line bg-raised text-ink font-medium hover:bg-surface'
                    }`}
                  >
                    <span>{slot.label}</span>
                    <span className={`text-[0.72rem] px-1.5 py-0.5 rounded-full font-bold tabular-nums ${
                      isSelected
                        ? 'bg-white/25 text-white'
                        : slotActions > 0
                          ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                          : 'bg-surface text-muted'
                    }`}>
                      {slotActions}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Hourly Action Distribution Trend Chart */}
          <div className="crm-saas-card px-4 py-3.5">
            <div className="flex justify-between items-center mb-3 flex-wrap gap-2">
              <div>
                <h3 className="m-0 text-base font-bold text-ink flex items-center gap-2">
                  <Activity size={18} className="text-accent" />
                  Hourly Team Productivity Trend
                </h3>
                <p className="hidden md:block m-0 mt-0.5 text-xs text-muted">
                  Total output volume distribution across hourly intervals (Leads Created, Stage Changes, Remarks Added).
                </p>
              </div>

              <div className="flex items-center gap-3 text-xs font-semibold text-ink flex-wrap">
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-blue-500 inline-block"></span>
                  <span>Leads Created</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 inline-block"></span>
                  <span>Stage Changes</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-amber-500 inline-block"></span>
                  <span>Notes Added</span>
                </div>
              </div>
            </div>

            <div className="h-[220px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={hourlyWorkData.hourlyChartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border-light, #e2e8f0)" />
                  <XAxis dataKey="slot" tick={{ fontSize: 11, fill: 'var(--text-secondary)' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: 'var(--text-secondary)' }} axisLine={false} tickLine={false} allowDecimals={false} />
                  <RechartsTooltip
                    cursor={{ fill: 'var(--spc-view-raised)' }}
                    contentStyle={{
                      backgroundColor: 'color-mix(in srgb, var(--spc-view-surface) 88%, transparent)',
                      backdropFilter: 'blur(12px)',
                      border: '1px solid var(--spc-view-border)',
                      color: 'var(--spc-view-text)',
                      borderRadius: '10px',
                      fontSize: '0.8rem',
                      boxShadow: '0 8px 24px rgba(15, 23, 42, 0.12)'
                    }}
                    itemStyle={{ color: 'var(--spc-view-text)' }}
                    labelFormatter={(label, payload) => payload?.[0]?.payload?.fullName || label}
                  />
                  <Bar dataKey="leadsCreated" name="Leads Created" fill="#3b82f6" stackId="a" radius={[0, 0, 0, 0]} />
                  <Bar dataKey="stageChanges" name="Stage Changes" fill="#10b981" stackId="a" radius={[0, 0, 0, 0]} />
                  <Bar dataKey="notesAdded" name="Notes Added" fill="#f59e0b" stackId="a" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Hourly Work View Container (Timeline, Table, Matrix) */}
          <div className="crm-saas-card px-4 py-3.5 flex flex-col gap-3">
            
            {/* Header with Title, View Mode Switcher, and Search */}
            <div className="flex justify-between items-center flex-wrap gap-3">
              <div>
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h3 className="m-0 text-base font-bold text-ink flex items-center gap-2">
                    <Users size={18} className="text-accent" />
                    Hourly Work — Time-Wise Employee Breakdown
                  </h3>
                  <span className="text-[0.72rem] bg-blue-500/10 text-blue-700 dark:text-blue-300 px-2 py-0.5 rounded-lg border border-solid border-blue-500/30 font-bold tabular-nums">
                    Slot: {HOURLY_SLOTS.find(s => s.id === selectedHourlySlot)?.label || 'All Hours'}
                  </span>
                </div>
                <p className="hidden md:block m-0 mt-0.5 text-xs text-muted">
                  Time ke anusar employee actions (Leads Created, Stage Changes, Notes) ki live reporting.
                </p>
              </div>

              {/* Controls: View Mode Buttons + Search */}
              <div className="flex items-center gap-2.5 flex-wrap max-w-full">
                
                {/* View Mode Toggle Buttons */}
                <div className="crm-saas-pill-track flex max-w-full overflow-x-auto whitespace-nowrap no-scrollbar">
                  <button
                    type="button"
                    onClick={() => setHourlyViewMode('timeline')}
                    title="Hour-by-Hour Timeline View"
                    className={`shrink-0 whitespace-nowrap px-2.5 py-1.5 rounded-lg border-0 text-xs cursor-pointer flex items-center gap-1.5 transition-colors ${
                      hourlyViewMode === 'timeline'
                        ? 'bg-accent text-white font-bold shadow-xs'
                        : 'bg-transparent text-muted font-medium hover:text-ink hover:bg-surface'
                    }`}
                  >
                    <Clock size={13} />
                    <span>Timeline (Hour-by-Hour)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setHourlyViewMode('table')}
                    title="Unified Table with Time Column"
                    className={`shrink-0 whitespace-nowrap px-2.5 py-1.5 rounded-lg border-0 text-xs cursor-pointer flex items-center gap-1.5 transition-colors ${
                      hourlyViewMode === 'table'
                        ? 'bg-accent text-white font-bold shadow-xs'
                        : 'bg-transparent text-muted font-medium hover:text-ink hover:bg-surface'
                    }`}
                  >
                    <Layers size={13} />
                    <span>Unified Table</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setHourlyViewMode('matrix')}
                    title="Employee × Hours Grid Matrix"
                    className={`shrink-0 whitespace-nowrap px-2.5 py-1.5 rounded-lg border-0 text-xs cursor-pointer flex items-center gap-1.5 transition-colors ${
                      hourlyViewMode === 'matrix'
                        ? 'bg-accent text-white font-bold shadow-xs'
                        : 'bg-transparent text-muted font-medium hover:text-ink hover:bg-surface'
                    }`}
                  >
                    <Activity size={13} />
                    <span>Matrix Grid</span>
                  </button>
                </div>

                {/* In-table Search Bar */}
                <div className="relative">
                  <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                  <input
                    type="text"
                    placeholder="Search member..."
                    value={hourlyTableSearch}
                    onChange={(e) => setHourlyTableSearch(e.target.value)}
                    className="crm-saas-input py-1.5 pr-2.5 pl-7 text-xs w-full sm:w-[160px]"
                  />
                </div>
                <TableViewToggle view={hourlyLayout} onChange={setHourlyLayout} />
              </div>
            </div>

            {/* VIEW 1: TIMELINE (Hour by Hour Grouped Cards) */}
            {hourlyViewMode === 'timeline' && (
              <div className="flex flex-col gap-3">
                {timelineSlots.map(tSlot => {
                  return (
                    <div 
                      key={tSlot.slot.id} 
                      className="border border-solid border-line rounded-xl overflow-hidden bg-surface"
                    >
                      {/* Slot Header with Time Slot and summary stats */}
                      <div className={`flex justify-between items-center px-4 py-2.5 flex-wrap gap-2 ${
                        tSlot.hasActivity
                          ? 'bg-blue-500/5 border-0 border-b border-solid border-line'
                          : 'bg-raised'
                      }`}>
                        <div className="flex items-center gap-2.5 flex-wrap">
                          <Clock size={16} className={tSlot.hasActivity ? 'text-accent' : 'text-muted'} />
                          <span className="font-bold text-sm text-ink tabular-nums">
                            ⏰ {tSlot.slot.label}
                          </span>
                          <span className={`text-[0.72rem] px-2 py-0.5 rounded-full font-semibold tabular-nums ${
                            tSlot.hasActivity
                              ? 'bg-blue-500/15 text-blue-700 dark:text-blue-300'
                              : 'bg-surface text-muted border border-solid border-line'
                          }`}>
                            {tSlot.activeEmployees.length} Active Member{tSlot.activeEmployees.length !== 1 ? 's' : ''}
                          </span>
                        </div>

                        {tSlot.hasActivity ? (
                          <div className="flex items-center gap-3 text-xs font-semibold flex-wrap tabular-nums">
                            <span className="text-blue-600 dark:text-blue-400">
                              Leads Worked: <strong>{tSlot.totals.leadsWorked}</strong>
                            </span>
                            <span className="text-emerald-600 dark:text-emerald-400">
                              Created: <strong>{tSlot.totals.leadsCreated}</strong>
                            </span>
                            <span className="text-violet-600 dark:text-violet-400">
                              Stage Changes: <strong>{tSlot.totals.stageChanges}</strong>
                            </span>
                            <span className="text-amber-600 dark:text-amber-400">
                              Remarks: <strong>{tSlot.totals.remarksAdded}</strong>
                            </span>
                            <span className="text-blue-700 dark:text-blue-300 bg-blue-500/10 px-2 py-0.5 rounded-md border border-solid border-blue-500/25">
                              Total Actions: <strong>{tSlot.totals.totalActions}</strong>
                            </span>
                          </div>
                        ) : (
                          <span className="text-xs text-muted italic">
                            No team actions in this hour
                          </span>
                        )}
                      </div>

                      {/* Active Members Table for this Time Slot */}
                      {tSlot.hasActivity && (
                        <LeadWorkspaceTable id="LeadDashboard-2" view={hourlyLayout} widths={{ employee: 190, worked: 108, created: 108, changes: 108, remarks: 95, ...Object.fromEntries(PIPELINE_STAGES.map(stage => ['stage' + stage.num, 104])), total: 112 }}
                          rows={tSlot.activeEmployees} query={[hourlyTableSearch, selectedHourlySlot, hourlyTableSortKey, hourlyTableSortDir, dateRangeFilter, customStartDate, customEndDate, selectedAgents]}>
                          {(grid, mapRows) => <table data-column-resize-managed="true" className="w-full border-collapse text-sm" style={{ minWidth: grid.minWidth }}>
                            {grid.columns}
                            <thead>
                              <tr className="bg-raised border-0 border-b border-solid border-line">
                                <th className="py-2.5 px-4 text-left font-semibold text-muted border-0 border-r border-solid border-line">
                                  Employee Name
                                  {grid.handle('employee')}
                                </th>
                                <th className="py-2.5 px-2.5 text-center font-bold text-blue-600 dark:text-blue-400 border-0 border-r border-solid border-line">
                                  Leads Worked
                                  {grid.handle('worked')}
                                </th>
                                <th className="py-2.5 px-2.5 text-center font-semibold text-muted border-0 border-r border-solid border-line">
                                  Leads Created
                                  {grid.handle('created')}
                                </th>
                                <th className="py-2.5 px-2.5 text-center font-semibold text-muted border-0 border-r border-solid border-line">
                                  Stage Changes
                                  {grid.handle('changes')}
                                </th>
                                <th className="py-2.5 px-2.5 text-center font-semibold text-muted border-0 border-r border-solid border-line">
                                  Remarks
                                  {grid.handle('remarks')}
                                </th>
                                {PIPELINE_STAGES.map(stg => (
                                  <th key={stg.num} className="py-2 px-1.5 text-center font-semibold border-0 border-r border-solid border-line text-xs" style={{ color: stg.color }}>
                                    <div className="flex flex-col items-center">
                                      <span>S{stg.num}</span>
                                      <span className="text-[0.65rem] text-muted font-normal">{stg.label}</span>
                                    </div>
                                    {grid.handle('stage' + stg.num)}
                                  </th>
                                ))}
                                <th className="py-2.5 px-3 text-center font-bold text-ink bg-blue-500/5">
                                  Total Actions
                                  {grid.handle('total')}
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {mapRows((emp, idx) => {
                                const isEven = idx % 2 === 0;
                                return (
                                    <tr 
                                      key={emp.id} 
                                      className={`border-0 border-b border-solid border-line hover:bg-raised transition-colors ${isEven ? 'bg-surface' : 'bg-canvas'}`}
                                    >
                                    <td className="py-2 px-4 border-0 border-r border-solid border-line">
                                      <div className="font-semibold text-ink">{emp.name}</div>
                                      <div className="text-[0.7rem] text-muted">{emp.dept} • {emp.role}</div>
                                    </td>

                                    {/* Leads Worked Clickable Button */}
                                    <td className="py-2 px-2.5 text-center border-0 border-r border-solid border-line tabular-nums">
                                      {emp.leadsWorked > 0 ? (
                                        <button
                                          type="button"
                                          onClick={() => openDrilldown(emp, tSlot.slot, 'leadsWorked', 'Leads Worked')}
                                          className="bg-transparent border-0 cursor-pointer px-1.5 py-0.5 font-bold text-blue-600 dark:text-blue-400 underline underline-offset-2 text-sm tabular-nums"
                                          title="Click to view detailed Lead ID, Business Name, CP Name and Notes"
                                        >
                                          {emp.leadsWorked}
                                        </button>
                                      ) : (
                                        <span className="text-muted">—</span>
                                      )}
                                    </td>

                                    {/* Leads Created Clickable Button */}
                                    <td className="py-2 px-2.5 text-center border-0 border-r border-solid border-line tabular-nums">
                                      {emp.leadsCreated > 0 ? (
                                        <button
                                          type="button"
                                          onClick={() => openDrilldown(emp, tSlot.slot, 'leadsCreated', 'Leads Created')}
                                          className="bg-transparent border-0 cursor-pointer px-1.5 py-0.5 font-bold text-emerald-600 dark:text-emerald-400 underline underline-offset-2 text-sm tabular-nums"
                                          title="Click to view Created Leads"
                                        >
                                          {emp.leadsCreated}
                                        </button>
                                      ) : (
                                        <span className="text-muted">—</span>
                                      )}
                                    </td>

                                    {/* Stage Changes Clickable Button */}
                                    <td className="py-2 px-2.5 text-center border-0 border-r border-solid border-line tabular-nums">
                                      {emp.stageChanges > 0 ? (
                                        <button
                                          type="button"
                                          onClick={() => openDrilldown(emp, tSlot.slot, 'stageChanges', 'Stage Changes')}
                                          className="bg-transparent border-0 cursor-pointer px-1.5 py-0.5 font-bold text-violet-600 dark:text-violet-400 underline underline-offset-2 text-sm tabular-nums"
                                          title="Click to view Stage Changes"
                                        >
                                          {emp.stageChanges}
                                        </button>
                                      ) : (
                                        <span className="text-muted">—</span>
                                      )}
                                    </td>

                                    {/* Remarks Clickable Button */}
                                    <td className="py-2 px-2.5 text-center border-0 border-r border-solid border-line tabular-nums">
                                      {emp.remarksAdded > 0 ? (
                                        <button
                                          type="button"
                                          onClick={() => openDrilldown(emp, tSlot.slot, 'remarksAdded', 'Remarks')}
                                          className="bg-transparent border-0 cursor-pointer px-1.5 py-0.5 font-bold text-amber-600 dark:text-amber-400 underline underline-offset-2 text-sm tabular-nums"
                                          title="Click to view Remarks / Notes"
                                        >
                                          {emp.remarksAdded}
                                        </button>
                                      ) : (
                                        <span className="text-muted">—</span>
                                      )}
                                    </td>

                                    {/* Stages 1 to 7 Clickable Buttons */}
                                    {PIPELINE_STAGES.map(stage => {
                                      const cnt = emp[`stage${stage.num}`] || 0;
                                      return (
                                        <td key={stage.num} className="py-2 px-1.5 text-center border-0 border-r border-solid border-line tabular-nums" style={cnt > 0 ? { background: `${stage.color}08` } : undefined}>
                                          {cnt > 0 ? (
                                            <button
                                              type="button"
                                              onClick={() => openDrilldown(emp, tSlot.slot, `stage${stage.num}`, stage.fullName)}
                                              className="bg-transparent border-0 cursor-pointer px-1 py-0.5 font-bold underline underline-offset-2 text-xs tabular-nums"
                                              style={{ color: stage.color }}
                                              title={`Click to view ${stage.fullName} leads`}
                                            >
                                              {cnt}
                                            </button>
                                          ) : (
                                            <span className="text-muted">—</span>
                                          )}
                                        </td>
                                      );
                                    })}

                                    {/* Total Actions Clickable Button */}
                                    <td className="py-2 px-3 text-center bg-blue-500/5 tabular-nums">
                                      <button
                                        type="button"
                                        onClick={() => openDrilldown(emp, tSlot.slot, 'all', 'All Actions')}
                                        className="bg-blue-500/10 hover:bg-blue-500/20 border border-solid border-blue-500/25 rounded-md cursor-pointer px-2 py-0.5 font-extrabold text-blue-700 dark:text-blue-300 text-sm tabular-nums transition-colors"
                                        title="Click to view detailed Action Logs popup"
                                      >
                                        {emp.totalActions}
                                      </button>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                            <tfoot>
                              <tr className="bg-raised font-bold border-0 border-t border-solid border-line tabular-nums">
                                <td className="py-2 px-4 border-0 border-r border-solid border-line text-ink">
                                  Sub-Total ({tSlot.slot.shortLabel})
                                </td>
                                <td className="py-2 px-2.5 text-center text-blue-600 dark:text-blue-400 border-0 border-r border-solid border-line">
                                  {tSlot.totals.leadsWorked}
                                </td>
                                <td className="py-2 px-2.5 text-center text-emerald-600 dark:text-emerald-400 border-0 border-r border-solid border-line">
                                  {tSlot.totals.leadsCreated}
                                </td>
                                <td className="py-2 px-2.5 text-center text-violet-600 dark:text-violet-400 border-0 border-r border-solid border-line">
                                  {tSlot.totals.stageChanges}
                                </td>
                                <td className="py-2 px-2.5 text-center text-amber-600 dark:text-amber-400 border-0 border-r border-solid border-line">
                                  {tSlot.totals.remarksAdded}
                                </td>
                                {PIPELINE_STAGES.map(stg => (
                                  <td key={stg.num} className="py-2 px-1.5 text-center border-0 border-r border-solid border-line" style={{ color: stg.color }}>
                                    {tSlot.totals[`stage${stg.num}`]}
                                  </td>
                                ))}
                                <td className="py-2 px-3 text-center text-blue-600 dark:text-blue-400 bg-blue-500/10">
                                  {tSlot.totals.totalActions}
                                </td>
                              </tr>
                            </tfoot>
                          </table>}
                        </LeadWorkspaceTable>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* VIEW 2: UNIFIED TABLE (with prominent Time Slot column) */}
            {hourlyViewMode === 'table' && (
              <LeadWorkspaceTable id="LeadDashboard-3" view={hourlyLayout} widths={{ time: 130, employee: 184, worked: 108, created: 108, changes: 108, remarks: 95, ...Object.fromEntries(PIPELINE_STAGES.map(stage => ['stage' + stage.num, 104])), total: 112 }}
                rows={flatHourlyRows} query={[hourlyTableSearch, selectedHourlySlot, hourlyTableSortKey, hourlyTableSortDir, dateRangeFilter, customStartDate, customEndDate, selectedAgents]}>
                {(grid, mapRows) => <table data-column-resize-managed="true" className="w-full border-collapse text-sm" style={{ minWidth: grid.minWidth }}>
                  {grid.columns}
                  <thead>
                    <tr className="bg-raised border-0 border-b border-solid border-line">
                      <th 
                        onClick={() => handleHourlySort('time')}
                        title="Click to sort by Time Slot"
                        className="py-3 px-3.5 font-bold text-accent text-left cursor-pointer align-middle border-0 border-r border-solid border-line"
                      >
                        <div className="flex items-center gap-1.5">
                          <Clock size={14} />
                          <span>Time Slot</span>
                          <ArrowUpDown size={12} />
                        </div>
                        {grid.handle('time')}
                      </th>

                      <th 
                        onClick={() => handleHourlySort('name')}
                        className="py-3 px-4 font-semibold text-muted text-left cursor-pointer align-middle border-0 border-r border-solid border-line"
                      >
                        <div className="flex items-center gap-1.5">
                          <span>Employee Name</span>
                          <ArrowUpDown size={12} />
                        </div>
                        {grid.handle('employee')}
                      </th>

                      <th 
                        onClick={() => handleHourlySort('leadsWorked')}
                        className="py-3 px-2.5 font-bold text-blue-600 dark:text-blue-400 text-center cursor-pointer align-middle border-0 border-r border-solid border-line"
                      >
                        Leads Worked
                        {grid.handle('worked')}
                      </th>

                      <th 
                        onClick={() => handleHourlySort('leadsCreated')}
                        className="py-3 px-2.5 font-semibold text-muted text-center cursor-pointer align-middle border-0 border-r border-solid border-line"
                      >
                        Leads Created
                        {grid.handle('created')}
                      </th>

                      <th 
                        onClick={() => handleHourlySort('stageChanges')}
                        className="py-3 px-2.5 font-semibold text-muted text-center cursor-pointer align-middle border-0 border-r border-solid border-line"
                      >
                        Stage Changes
                        {grid.handle('changes')}
                      </th>

                      <th 
                        onClick={() => handleHourlySort('remarksAdded')}
                        className="py-3 px-2.5 font-semibold text-muted text-center cursor-pointer align-middle border-0 border-r border-solid border-line"
                      >
                        Remarks
                        {grid.handle('remarks')}
                      </th>

                      {PIPELINE_STAGES.map(stage => (
                        <th key={stage.num} className="py-2 px-1.5 font-semibold text-center text-xs border-0 border-r border-solid border-line" style={{ color: stage.color }}>
                          <span>S{stage.num}</span>
                          {grid.handle('stage' + stage.num)}
                        </th>
                      ))}

                      <th 
                        onClick={() => handleHourlySort('totalActions')}
                        className="py-3 px-3 font-bold text-ink text-center cursor-pointer align-middle bg-blue-500/5"
                      >
                        Total Actions
                        {grid.handle('total')}
                      </th>
                    </tr>
                  </thead>

                  <tbody>
                    {flatHourlyRows.length === 0 ? (
                      <tr>
                        <td colSpan={grid.count} className="p-10 text-center text-muted">
                          No hourly activity found for the selected filter.
                        </td>
                      </tr>
                    ) : (
                      mapRows((row, idx) => {
                        const isEven = idx % 2 === 0;
                        const targetSlot = HOURLY_SLOTS.find(s => s.id === row.slotId) || { id: row.slotId, label: row.slotLabel };
                        return (
                          <tr key={`${row.slotId}-${row.id}`} className={`border-0 border-b border-solid border-line hover:bg-raised transition-colors ${isEven ? 'bg-surface' : 'bg-canvas'}`}>
                            <td className="py-2.5 px-3.5 border-0 border-r border-solid border-line font-semibold text-blue-700 dark:text-blue-300 bg-blue-500/5 tabular-nums">
                              ⏰ {row.slotShort}
                            </td>
                            <td className="py-2.5 px-4 border-0 border-r border-solid border-line">
                              <div className="font-semibold text-ink">{row.name}</div>
                              <div className="text-xs text-muted">{row.dept}</div>
                            </td>

                            {/* Leads Worked */}
                            <td className="py-2.5 px-2.5 text-center border-0 border-r border-solid border-line tabular-nums">
                              {row.leadsWorked > 0 ? (
                                <button
                                  type="button"
                                  onClick={() => openDrilldown(row, targetSlot, 'leadsWorked', 'Leads Worked')}
                                  className="bg-transparent border-0 cursor-pointer px-1.5 py-0.5 font-bold text-blue-600 dark:text-blue-400 underline text-sm tabular-nums"
                                  title="Click to view detailed Lead ID, Business Name, CP Name and Notes"
                                >
                                  {row.leadsWorked}
                                </button>
                              ) : (
                                <span className="text-muted">—</span>
                              )}
                            </td>

                            {/* Leads Created */}
                            <td className="py-2.5 px-2.5 text-center border-0 border-r border-solid border-line tabular-nums">
                              {row.leadsCreated > 0 ? (
                                <button
                                  type="button"
                                  onClick={() => openDrilldown(row, targetSlot, 'leadsCreated', 'Leads Created')}
                                  className="bg-transparent border-0 cursor-pointer px-1.5 py-0.5 font-bold text-emerald-600 dark:text-emerald-400 underline text-sm tabular-nums"
                                  title="Click to view Created Leads"
                                >
                                  {row.leadsCreated}
                                </button>
                              ) : (
                                <span className="text-muted">—</span>
                              )}
                            </td>

                            {/* Stage Changes */}
                            <td className="py-2.5 px-2.5 text-center border-0 border-r border-solid border-line tabular-nums">
                              {row.stageChanges > 0 ? (
                                <button
                                  type="button"
                                  onClick={() => openDrilldown(row, targetSlot, 'stageChanges', 'Stage Changes')}
                                  className="bg-transparent border-0 cursor-pointer px-1.5 py-0.5 font-bold text-violet-600 dark:text-violet-400 underline text-sm tabular-nums"
                                  title="Click to view Stage Changes"
                                >
                                  {row.stageChanges}
                                </button>
                              ) : (
                                <span className="text-muted">—</span>
                              )}
                            </td>

                            {/* Remarks */}
                            <td className="py-2.5 px-2.5 text-center border-0 border-r border-solid border-line tabular-nums">
                              {row.remarksAdded > 0 ? (
                                <button
                                  type="button"
                                  onClick={() => openDrilldown(row, targetSlot, 'remarksAdded', 'Remarks')}
                                  className="bg-transparent border-0 cursor-pointer px-1.5 py-0.5 font-bold text-amber-600 dark:text-amber-400 underline text-sm tabular-nums"
                                  title="Click to view Remarks / Notes"
                                >
                                  {row.remarksAdded}
                                </button>
                              ) : (
                                <span className="text-muted">—</span>
                              )}
                            </td>

                            {/* Stages 1 to 7 */}
                            {PIPELINE_STAGES.map(stage => {
                              const cnt = row[`stage${stage.num}`] || 0;
                              return (
                                <td key={stage.num} className="py-2.5 px-1.5 text-center border-0 border-r border-solid border-line tabular-nums">
                                  {cnt > 0 ? (
                                    <button
                                      type="button"
                                      onClick={() => openDrilldown(row, targetSlot, `stage${stage.num}`, stage.fullName)}
                                      className="bg-transparent border-0 cursor-pointer px-1 py-0.5 font-bold underline text-xs tabular-nums"
                                      style={{ color: stage.color }}
                                      title={`Click to view ${stage.fullName} leads`}
                                    >
                                      {cnt}
                                    </button>
                                  ) : (
                                    <span className="text-muted">—</span>
                                  )}
                                </td>
                              );
                            })}

                            {/* Total Actions */}
                            <td className="py-2.5 px-3 text-center bg-blue-500/5 tabular-nums">
                              <button
                                type="button"
                                onClick={() => openDrilldown(row, targetSlot, 'all', 'All Actions')}
                                className="bg-blue-500/10 hover:bg-blue-500/20 border border-solid border-blue-500/25 rounded-md cursor-pointer px-2 py-0.5 font-extrabold text-blue-700 dark:text-blue-300 text-sm tabular-nums transition-colors"
                                title="Click to view detailed Action Logs popup"
                              >
                                {row.totalActions}
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>

                  {flatHourlyRows.length > 0 && (
                    <tfoot>
                      <tr className="bg-raised border-0 border-t-2 border-solid border-line font-bold tabular-nums">
                        <td colSpan={2} className="py-3 px-4 border-0 border-r border-solid border-line text-ink">
                          Total ({flatHourlyRows.length} Hourly Slots Logged)
                        </td>
                        <td className="py-3 px-2.5 text-center text-blue-600 dark:text-blue-400 border-0 border-r border-solid border-line">
                          {activeHourlyTotals.leadsWorked}
                        </td>
                        <td className="py-3 px-2.5 text-center text-emerald-600 dark:text-emerald-400 border-0 border-r border-solid border-line">
                          {activeHourlyTotals.leadsCreated}
                        </td>
                        <td className="py-3 px-2.5 text-center text-violet-600 dark:text-violet-400 border-0 border-r border-solid border-line">
                          {activeHourlyTotals.stageChanges}
                        </td>
                        <td className="py-3 px-2.5 text-center text-amber-600 dark:text-amber-400 border-0 border-r border-solid border-line">
                          {activeHourlyTotals.remarksAdded}
                        </td>
                        {PIPELINE_STAGES.map(stage => (
                          <td key={stage.num} className="py-3 px-1.5 text-center border-0 border-r border-solid border-line" style={{ color: stage.color }}>
                            {activeHourlyTotals[`stage${stage.num}`]}
                          </td>
                        ))}
                        <td className="py-3 px-3 text-center text-blue-600 dark:text-blue-400 bg-blue-500/10">
                          {activeHourlyTotals.totalActions}
                        </td>
                      </tr>
                    </tfoot>
                  )}
                </table>}
              </LeadWorkspaceTable>
            )}

            {/* VIEW 3: EMPLOYEE × HOURS MATRIX GRID */}
            {hourlyViewMode === 'matrix' && (
              <LeadWorkspaceTable id="LeadDashboard-4" view={hourlyLayout} widths={{ employee: 190, ...Object.fromEntries(HOURLY_SLOTS.filter(slot => slot.id !== 'all').map(slot => ['slot' + slot.id, 96])), total: 126 }}
                rows={employeeHourlyMatrix} query={[hourlyTableSearch, selectedHourlySlot, hourlyTableSortKey, hourlyTableSortDir, dateRangeFilter, customStartDate, customEndDate, selectedAgents]}>
                {(grid, mapRows) => <table data-column-resize-managed="true" className="w-full border-collapse text-xs sm:text-sm" style={{ minWidth: grid.minWidth }}>
                  {grid.columns}
                  <thead>
                    <tr className="bg-raised border-0 border-b border-solid border-line">
                      <th className="py-3 px-4 text-left font-semibold text-muted border-0 border-r border-solid border-line">
                        Employee Name
                        {grid.handle('employee')}
                      </th>
                      {HOURLY_SLOTS.filter(s => s.id !== 'all').map(slot => (
                        <th key={slot.id} className="py-2.5 px-1.5 text-center font-semibold text-muted border-0 border-r border-solid border-line text-xs tabular-nums">
                          <div>{slot.shortLabel.split(' ')[0]}</div>
                          <div className="text-[0.65rem] text-muted font-normal">{slot.shortLabel.split(' ')[1]}</div>
                          {grid.handle('slot' + slot.id)}
                        </th>
                      ))}
                      <th className="py-3 px-3 text-center font-bold text-blue-600 dark:text-blue-400 bg-blue-500/10">
                        Total Day Output
                        {grid.handle('total')}
                      </th>
                    </tr>
                  </thead>

                  <tbody>
                    {employeeHourlyMatrix.length === 0 ? (
                      <tr>
                        <td colSpan={grid.count} className="p-10 text-center text-muted">
                          No employee activity recorded in this date range.
                        </td>
                      </tr>
                    ) : (
                      mapRows((emp, idx) => {
                        const isEven = idx % 2 === 0;
                        return (
                          <tr key={emp.id} className={`border-0 border-b border-solid border-line hover:bg-raised transition-colors ${isEven ? 'bg-surface' : 'bg-canvas'}`}>
                            <td className="py-2.5 px-4 border-0 border-r border-solid border-line">
                              <div className="font-semibold text-ink">{emp.name}</div>
                              <div className="text-[0.7rem] text-muted">{emp.dept}</div>
                            </td>

                            {HOURLY_SLOTS.filter(s => s.id !== 'all').map(slot => {
                              const cell = emp.slots[slot.id];
                              const cnt = cell?.actions || 0;
                              return (
                                <td 
                                  key={slot.id} 
                                  className={`py-2.5 px-1.5 text-center border-0 border-r border-solid border-line tabular-nums ${
                                    cnt >= 20 ? 'bg-blue-500/20' : cnt >= 10 ? 'bg-blue-500/10' : cnt > 0 ? 'bg-blue-500/5' : ''
                                  }`}
                                >
                                  {cnt > 0 ? (
                                    <button
                                      type="button"
                                      onClick={() => openDrilldown(emp, slot, 'all', `${slot.label} Actions`)}
                                      className="bg-transparent border-0 cursor-pointer px-1 py-0.5 font-bold text-blue-700 dark:text-blue-300 underline text-xs tabular-nums"
                                      title={`Click to inspect ${emp.name} at ${slot.label}`}
                                    >
                                      {cnt}
                                    </button>
                                  ) : (
                                    <span className="text-muted">—</span>
                                  )}
                                </td>
                              );
                            })}

                            <td className="py-2.5 px-3 text-center bg-blue-500/10 tabular-nums">
                              <button
                                type="button"
                                onClick={() => openDrilldown(emp, { id: 'all', label: 'Full Day' }, 'all', 'Full Day Output')}
                                className="bg-transparent border-0 cursor-pointer px-1 py-0.5 font-extrabold text-blue-600 dark:text-blue-400 underline text-sm tabular-nums"
                                title={`Click to view all full day logs for ${emp.name}`}
                              >
                                {emp.totalActions}
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>}
              </LeadWorkspaceTable>
            )}

          </div>
        </div>
      )}

      {/* Hourly Action Drilldown Report Modal */}
      {hourlyDrilldown && (
        <div 
          className="crm-saas-modal-backdrop z-[9999] p-3 sm:p-6"
          onClick={() => setHourlyDrilldown(null)}
        >
          <div 
            className="crm-saas-modal w-full max-w-[960px] max-h-[90vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-5 py-4 border-0 border-b border-solid border-line bg-raised flex justify-between items-center flex-wrap gap-3">
              <div>
                <div className="flex items-center gap-2.5 flex-wrap">
                  <FileText size={20} className="text-accent shrink-0" />
                  <h3 className="m-0 text-lg font-extrabold text-ink">
                    Hourly Activity & Lead Breakdown Report
                  </h3>
                  <span className="text-xs bg-blue-500/15 text-blue-700 dark:text-blue-300 px-2.5 py-0.5 rounded-full font-bold">
                    {hourlyDrilldown.metricLabel}
                  </span>
                </div>
                <div className="text-xs text-muted mt-1 flex items-center gap-2.5 flex-wrap tabular-nums">
                  <span>👤 Employee: <strong className="text-ink">{hourlyDrilldown.member.name}</strong> ({hourlyDrilldown.member.dept || 'Sales'} • {hourlyDrilldown.member.role || 'Agent'})</span>
                  <span>•</span>
                  <span>⏰ Time Slot: <strong className="text-accent">{hourlyDrilldown.slotLabel}</strong></span>
                </div>
              </div>

              <div className="flex items-center gap-2.5">
                <span className="text-xs bg-surface text-ink px-3 py-1 rounded-lg border border-solid border-line font-bold tabular-nums">
                  Total Logs: {filteredDrilldownItems.length}
                </span>
                <button
                  type="button"
                  onClick={() => setHourlyDrilldown(null)}
                  className="bg-transparent border-0 cursor-pointer text-muted hover:text-ink p-1.5 rounded-lg flex items-center justify-center transition-colors"
                  title="Close Report (Esc)"
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            {/* Modal Filter & Search Bar */}
            <div className="px-5 py-3 border-0 border-b border-solid border-line flex justify-between items-center flex-wrap gap-2.5 bg-surface">
              {/* Metric Quick Switcher */}
              <div className="flex gap-1.5 flex-wrap">
                {[
                  { key: 'all', label: 'All Actions' },
                  { key: 'leadsWorked', label: 'Leads Worked' },
                  { key: 'leadsCreated', label: 'Created' },
                  { key: 'stageChanges', label: 'Stage Changes' },
                  { key: 'remarksAdded', label: 'Remarks' },
                ].map(btn => {
                  const isActive = hourlyDrilldown.metricKey === btn.key;
                  return (
                    <button
                      key={btn.key}
                      type="button"
                      onClick={() => setHourlyDrilldown(prev => ({ ...prev, metricKey: btn.key, metricLabel: btn.label }))}
                      className={`px-2.5 py-1 rounded-md border border-solid text-xs cursor-pointer transition-colors ${
                        isActive
                          ? 'border-blue-600 bg-blue-500/15 text-blue-700 dark:text-blue-300 font-bold'
                          : 'border-line bg-raised text-muted font-medium hover:text-ink'
                      }`}
                    >
                      {btn.label}
                    </button>
                  );
                })}
              </div>

              {/* In-Modal Search Box */}
              <div className="relative w-full sm:w-[260px] max-w-full">
                <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                <input
                  type="text"
                  placeholder="Search lead, CP, business, note..."
                  value={drilldownSearch}
                  onChange={(e) => setDrilldownSearch(e.target.value)}
                  className="crm-saas-input w-full py-1.5 pr-2.5 pl-7 text-xs box-border"
                />
              </div>
              <TableViewToggle view={detailView} onChange={setDetailView} />
            </div>

            {/* Modal Table Content */}
            <LeadWorkspaceTable id="LeadDashboard-5" view={detailView} widths={{ serialNo: 48, lead: 122, business: 165, person: 145, stage: 100, time: 138, remarks: 200, action: 100 }}
              rows={filteredDrilldownItems} query={[drilldownSearch]}>
              {(grid, mapRows) => <table data-column-resize-managed="true" className="w-full border-collapse text-sm" style={{ minWidth: grid.minWidth }}>
                {grid.columns}
                <thead className="sticky top-0 z-10 bg-raised border-0 border-b border-solid border-line">
                  <tr>
                    <th className="py-2.5 px-3 text-center text-muted font-semibold">#{grid.handle('serialNo')}</th>
                    <th className="py-2.5 px-3.5 text-left text-muted font-semibold">Lead ID{grid.handle('lead')}</th>
                    <th className="py-2.5 px-3.5 text-left text-muted font-semibold">Business Name{grid.handle('business')}</th>
                    <th className="py-2.5 px-3.5 text-left text-muted font-semibold">Contact Person (CP){grid.handle('person')}</th>
                    <th className="py-2.5 px-3.5 text-center text-muted font-semibold">Stage{grid.handle('stage')}</th>
                    <th className="py-2.5 px-3.5 text-center text-muted font-semibold">Time (Timestamp){grid.handle('time')}</th>
                    <th className="py-2.5 px-4 text-left text-muted font-semibold">Action & Remarks / Note{grid.handle('remarks')}</th>
                    <th className="py-2.5 px-3 text-center text-muted font-semibold">Action{grid.handle('action')}</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredDrilldownItems.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-12 px-6 text-center text-muted">
                        <div className="text-sm font-semibold text-ink">No Matching Action Logs Found</div>
                        <div className="text-xs mt-1">No leads or notes recorded under this metric for this time slot.</div>
                      </td>
                    </tr>
                  ) : (
                    mapRows((item, idx) => {
                      const stageColor = STAGE_COLORS[item.stage] || '#3b82f6';
                      return (
                        <tr 
                          key={item.id}
                          className={`border-0 border-b border-solid border-line hover:bg-raised transition-colors ${idx % 2 === 0 ? 'bg-surface' : 'bg-canvas'}`}
                        >
                          {/* Index */}
                          <td className="py-2.5 px-3 text-center text-muted text-xs tabular-nums">
                            {idx + 1}
                          </td>

                          {/* Lead ID */}
                          <td className="py-2.5 px-3.5 tabular-nums">
                            <button
                              type="button"
                              onClick={() => {
                                setHourlyDrilldown(null);
                                onOpenProfile && onOpenProfile(item.lead, 'history');
                              }}
                              className="bg-blue-500/10 hover:bg-blue-500/20 border border-solid border-blue-500/30 text-blue-700 dark:text-blue-300 font-bold text-xs px-2 py-0.5 rounded-md cursor-pointer inline-flex items-center gap-1 tabular-nums transition-colors"
                              title="Click to open Lead Profile"
                            >
                              <span>#{String(item.leadId || '').replace(/^#/, '')}</span>
                              <ExternalLink size={11} />
                            </button>
                          </td>

                          {/* Business Name */}
                          <td className="py-2.5 px-3.5">
                            <div className="font-bold text-ink">
                              {item.businessName}
                            </div>
                          </td>

                          {/* Contact Person */}
                          <td className="py-2.5 px-3.5">
                            <div className="font-semibold text-ink">
                              {item.contactPerson}
                            </div>
                            {item.phone && item.phone !== '—' && (
                              <div className="mt-0.5 tabular-nums">
                                <MaskedPhoneDisplay phone={item.phone} size="sm" />
                              </div>
                            )}
                          </td>

                          {/* Stage */}
                          <td className="py-2.5 px-3.5 text-center">
                            <span
                              className="inline-block px-2.5 py-0.5 rounded-full text-xs font-bold border border-solid whitespace-nowrap"
                              style={{
                                color: stageColor,
                                background: `${stageColor}15`,
                                borderColor: `${stageColor}30`
                              }}
                            >
                              {item.stage?.split(';')[0] || item.stage}
                            </span>
                          </td>

                          {/* Timestamp */}
                          <td className="py-2.5 px-3.5 text-center tabular-nums">
                            <div className="font-bold text-blue-700 dark:text-blue-300 text-xs">
                              ⏰ {formatActionTimestamp(item.timestamp)}
                            </div>
                            <div className="text-[0.7rem] text-muted mt-0.5">
                              {formatActionDate(item.timestamp)}
                            </div>
                          </td>

                          {/* Action Type & Note Text */}
                          <td className="py-2.5 px-4">
                            <div className="flex items-center gap-1.5 mb-1">
                              <span
                                className="text-[0.68rem] px-1.5 py-0.5 rounded font-bold border border-solid"
                                style={{
                                  background: `${item.typeBadgeColor}15`,
                                  color: item.typeBadgeColor,
                                  borderColor: `${item.typeBadgeColor}30`
                                }}
                              >
                                {item.typeLabel}
                              </span>
                            </div>
                            <div className="text-xs text-ink break-words leading-snug">
                              {item.noteText}
                            </div>
                          </td>

                          {/* Action Button */}
                          <td className="py-2.5 px-3 text-center">
                            <button
                              type="button"
                              onClick={() => {
                                setHourlyDrilldown(null);
                                onOpenProfile && onOpenProfile(item.lead, 'history');
                              }}
                              className="crm-saas-btn-primary px-2.5 py-1.5 cursor-pointer text-xs inline-flex items-center gap-1 whitespace-nowrap"
                            >
                              <Eye size={12} />
                              <span>Profile</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>}
            </LeadWorkspaceTable>

            {/* Modal Footer */}
            <div className="px-6 py-3 border-0 border-t border-solid border-line bg-raised flex justify-between items-center text-xs text-muted tabular-nums">
              <span>Showing <strong className="text-ink">{filteredDrilldownItems.length}</strong> action log records for <strong className="text-ink">{hourlyDrilldown.member.name}</strong></span>
              <button
                type="button"
                onClick={() => setHourlyDrilldown(null)}
                className="crm-saas-btn-secondary px-4 py-1.5 text-xs cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
