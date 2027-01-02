'use client';
import SubscriptionEntry from '@/components/SaaS/SubscriptionEntry';

import MobileTableView, { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import UniversalFilterBar, { UFB_SELECT_CLASS, UFB_BTN_CLASS } from '@/components/common/UniversalFilterBar';
import { ExecutiveKpiCard } from '@/components/common/ExecutiveKpiCard';
import React, { useState, useMemo } from 'react';
import { 
  Search, Plus, Download, Upload, Filter, User, Shield, Key, Pencil, 
  Trash2, RotateCcw, LogIn, ChevronLeft, ChevronRight, CheckSquare, Square, 
  MoreVertical, MoreHorizontal, RefreshCw, AlertCircle, Users, Building, Mail, Phone, MapPin,
  MessageSquare, Send, Settings, CheckCircle2, Clock, XCircle, Crown,
  UserCheck, UserMinus, X, Columns3
} from 'lucide-react';
import { expandCompanyAliases, matchesCompanyToken } from '@/utils/branchAccess';
import { resolveSite } from '@/utils/attendanceGeofence';
import { getUserAttendanceSummary } from '@/app/actions/attendance';
import UniversalBranchSelect from '@/components/common/UniversalBranchSelect';
import { 
  getStatusBadgeStyle, HoverIconButton, isMasterAdmin, EMP_STATUS_OPTIONS 
} from '../utils/userManagementUtils';
import { ROLE_PRESETS } from '../utils/rolePresets';
import useTableColumnResize, { ColumnResizer } from '@/utils/tableColumnResize';
import ColumnSelectorModal from '@/components/TableControls/ColumnSelectorModal';
import MultiColumnFilterModal from '@/components/TableControls/MultiColumnFilterModal';
import ErrorBoundary from '@/components/ErrorBoundary';
import orgStructureConfig from '@/config/org_structure_config.json';
import { ExportSplitButton, ImportActionButton, useDataPowers } from '@/components/common/TableDataActions';

function formatISTDateTime(isoString) {
  if (!isoString) return '—';
  try {
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return String(isoString);
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    }).format(d);
  } catch (e) {
    return String(isoString);
  }
}

function formatISTDateOnly(dateString) {
  if (!dateString) return '—';
  try {
    const d = new Date(dateString);
    if (isNaN(d.getTime())) return String(dateString);
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    }).format(d);
  } catch (e) {
    return String(dateString);
  }
}

function getApprovalState(user) {
  const status = String(user.approval_status || user.module_access?.approval_status || '').trim().toLowerCase();
  if (status === 'rejected') return 'Rejected';
  if (status === 'approved' || user.is_approved === true || user.module_access?.is_approved === true) return 'Approved';
  return 'Pending';
}

function getEmploymentStatus(user) {
  const status = String(user.emp_status || user.module_access?.emp_status || 'Active').trim().toLowerCase();
  return EMP_STATUS_OPTIONS.find(option => option.toLowerCase() === status) || 'Other';
}

const DEFAULT_USER_MANAGE_COL_WIDTHS = {
  user_employee: 272,
  dept_role: 160,
  location: 200,
  attendance_policy: 180,
  reporting: 150,
  status: 132,
  approval_status: 128,
  role: 165,
  last_updated_by: 175,
  update_details: 220,
  actions: 148
};

const USER_MANAGE_COL_MIN_WIDTHS = {
  user_employee: 150,
  dept_role: 100,
  location: 135,
  attendance_policy: 125,
  reporting: 100,
  status: 80,
  approval_status: 116,
  role: 130,
  last_updated_by: 110,
  update_details: 120,
  actions: 112
};

// Extra space goes to text columns. Keep the shares stable while a divider is dragged.
const COLUMN_GROWTH = {
  user_employee: 4, dept_role: 2, location: 1, attendance_policy: 1, reporting: 2,
  status: 0.5, approval_status: 0.5, role: 1.5, last_updated_by: 2, update_details: 2
};

const ALL_USER_MANAGE_COLUMNS = [
  { key: 'user_employee', label: 'User / Employee' },
  { key: 'dept_role', label: 'Department & Designation' },
  { key: 'location', label: 'Location' },
  { key: 'attendance_policy', label: 'Attendance Policy' },
  { key: 'reporting', label: 'Reporting Structure' },
  { key: 'status', label: 'Status' },
  { key: 'approval_status', label: 'Approval Status' },
  { key: 'role', label: 'Role' },
  { key: 'last_updated_by', label: 'Updated By' },
  { key: 'update_details', label: 'Update Details' },
  { key: 'actions', label: 'Actions' }
];

const DEFAULT_VISIBLE_COLUMNS = [
  'user_employee', 'dept_role', 'location', 'attendance_policy', 'reporting', 'status', 'approval_status', 'role', 'last_updated_by', 'update_details', 'actions'
];

const USER_FILTER_COLUMNS = [
  { key: 'emp_name', label: 'Employee Name' },
  { key: 'emp_id', label: 'Employee Code / ID' },
  { key: 'email', label: 'Email Address' },
  { key: 'emp_mobile', label: 'Mobile Number' },
  { key: 'emp_department', label: 'Department' },
  { key: 'emp_sub_department', label: 'Sub-Department' },
  { key: 'emp_designation', label: 'Designation' },
  { key: 'assigned_shift', label: 'Shift' },
  { key: 'work_location_name', label: 'Work Location' },
  { key: 'company', label: 'Company' },
  { key: 'primary_reporting_person', label: 'Reporting Manager' },
  { key: 'hod_person', label: 'HOD' },
  { key: 'emp_status', label: 'Status' },
  { key: 'approval_status', label: 'Approval Status' },
  { key: 'role', label: 'Role / Template' },
  { key: 'last_updated_by', label: 'Updated By' },
  { key: 'update_details', label: 'Update Details' },
  { key: 'status_remarks', label: 'Status Remarks' },
  { key: 'approval_remarks', label: 'Approval Remarks' }
];

const staffTenant = user => user.tenant_id || user.module_access?._tenantId;

function plantLabel(site, fallback) {
  if (!site) return fallback || 'Not Assigned';
  const name = site.custom_code || site.legacy_code || site.branch_name;
  return name ? name + ' · ' + site.branch_code.split('-').at(-1) : site.branch_code;
}

function boundaryLabel(mode, tracking, sites, plant) {
  if (tracking === 'ATTENDANCE_ONLY') return 'No GPS';
  if (mode === 'FIELD') return 'GPS Anywhere';
  if (!mode) return '';
  if (sites === undefined) return 'Loading policy…';
  if (!sites) return 'Policy unavailable';
  if (!plant) return 'Unverified work plant';
  const rule = plant.policy;
  if (!rule) return 'Not configured';
  if (!rule.enabled) return 'Geofence disabled';
  if (!rule.radii.length) return 'No active campus';
  const action = mode === 'HYBRID'
    ? (rule.hybridAction === 'REASON' ? 'Reason required' : 'Flag outside')
    : (rule.mode === 'STRICT_BLOCK' ? 'Strict Block' : 'Flag outside');
  const timing = { IN: ' · In only', OUT: ' · Out only' }[rule.appliesTo] || '';
  return rule.radii.map(r => r + ' m').join(' / ') + ' · ' + action + timing;
}

function staffAttendance(user, sites) {
  const ma = user.module_access || {};
  const branch = user.branch_name || ma.branch_name || user.company;
  const work = user.work_location_branch_code || user.work_location_name || ma.work_location_name;
  const joining = resolveSite(sites || [], user.branch_code || branch);
  // Match punch validation. An explicit but unknown work plant cannot fall back to joining.
  const plant = resolveSite(sites || [], work || branch);
  const joiningLabel = plantLabel(joining, branch || user.branch_code);
  const workingLabel = work || ['OFFICE', 'HYBRID'].includes(user.attendance_working_mode)
    ? plantLabel(plant, work || branch) : 'Not Assigned';
  const tracking = user.tracking_policy || ma.tracking_policy || 'PUNCH_ONLY';
  const mode = user.attendance_working_mode;
  const gps = { LIVE_TRACKING: 'Live Tracking', PUNCH_ONLY: 'Punch GPS Only', ATTENDANCE_ONLY: 'Only Attendance' }[tracking];
  const workingMode = { OFFICE: 'Office Only', HYBRID: 'Hybrid', FIELD: 'Field Person' }[mode] || 'Not Assigned';
  const boundary = boundaryLabel(mode, tracking, sites, plant);
  const title = site => site && [site.branch_code, site.branch_name].join(' — ');
  const search = [joiningLabel, workingLabel, title(joining), title(plant), user.work_location_branch_code,
    gps, workingMode, boundary, boundary.replaceAll(' m', 'm')].filter(Boolean).join(' ');
  return { joiningLabel, workingLabel, joiningTitle: title(joining), workingTitle: title(plant),
    gps, workingMode, boundary, search };
}

// Keep the swipe area and its scroll cues local to User Manage.
function StatusFilters({ mobile, selected, children }) {
  const row = React.useRef(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  React.useLayoutEffect(() => {
    const node = row.current;
    if (!mobile || !node) return;
    const update = () => {
      const left = node.scrollLeft > 1;
      const right = node.scrollWidth - node.clientWidth - node.scrollLeft > 1;
      setEdges(prev => prev.left === left && prev.right === right ? prev : { left, right });
    };
    const revealSelection = () => {
      const active = node.querySelector('[aria-pressed="true"]');
      if (active) {
        const start = active.offsetLeft;
        const end = start + active.offsetWidth;
        if (start < node.scrollLeft + 32) node.scrollLeft = start - 32;
        else if (end > node.scrollLeft + node.clientWidth - 32) node.scrollLeft = end - node.clientWidth + 32;
      }
      update();
    };
    revealSelection();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(revealSelection);
    observer?.observe(node);
    observer?.observe(node.firstElementChild);
    node.addEventListener('scroll', update, { passive: true });
    return () => {
      observer?.disconnect();
      node.removeEventListener('scroll', update);
    };
  }, [mobile, selected]);

  if (!mobile) return <div className="mobile-scroll-row flex overflow-x-auto whitespace-nowrap no-scrollbar items-center gap-1.5 max-w-full min-w-0 flex-wrap">{children}</div>;
  const scrollButton = (back) => {
    const Arrow = back ? ChevronLeft : ChevronRight;
    return (
      <button type="button" data-flat="true" aria-label={`Scroll employment status ${back ? 'left' : 'right'}`}
        className={`absolute inset-y-0 flex w-8 items-center justify-center border-0 from-surface from-70% to-transparent text-accent cursor-pointer ${back ? 'left-0 bg-linear-to-r' : 'right-0 bg-linear-to-l'}`}
        onClick={() => row.current.scrollBy({ left: (back ? -1 : 1) * Math.max(80, row.current.clientWidth - 80) })}>
        <Arrow size={17} aria-hidden />
      </button>
    );
  };
  return (
    <div className="relative min-w-0 flex-1 overflow-hidden rounded-lg" role="group" aria-label="Employment status">
      <div ref={row} className="relative overflow-x-auto no-scrollbar overscroll-x-contain scroll-px-8 motion-safe:scroll-smooth">
        <div className="flex w-max items-center gap-1">{children}</div>
      </div>
      {edges.left && scrollButton(true)}
      {edges.right && scrollButton(false)}
    </div>
  );
}

function CompactMetric({ label, value, active, onClick, sub }) {
  const shortLabel = { 'Total Workforce': 'Total', 'Active Staff': 'Active',
    'Inactive / Hold / Other': 'Non-active' }[label] || label;
  const approval = label === 'Pending Approval';
  const hudTone = label === 'Total Workforce' ? 'cyan' : label === 'Active Staff' ? 'emerald' : approval ? 'amber' : 'slate';
  return (
    <button type="button" data-flat="true" data-hud-kpi-tone={hudTone} aria-label={[label, value, sub].filter(Boolean).join(' ')} aria-pressed={active} title={sub}
      onClick={onClick}
      className={`flex min-w-0 flex-col items-center justify-center gap-0.5 border-0 py-1.5 px-0 leading-tight cursor-pointer focus-visible:outline-offset-[-3px]
        ${approval ? 'order-last border-l border-solid border-line' : ''}
        ${active ? 'bg-accent/10 text-accent shadow-[inset_0_-2px_currentColor]' : 'bg-surface text-muted'}`}>
      <span className={`inline-flex items-center gap-1 text-[16px] font-bold tabular-nums ${approval ? 'text-amber-700 dark:text-amber-300' : active ? 'text-accent' : 'text-ink'}`}>
        {approval && <Clock size={13} aria-hidden />}{value}
      </span>
      <span className="text-[11.5px] font-medium">{shortLabel}</span>
    </button>
  );
}

function EmployeeActions({ name, primary, secondary }) {
  const dialog = React.useRef(null);
  return (
    <div data-hud-actions="" className="flex gap-1.5">
      {primary.map(({ label, Icon, onClick }) => (
        <button key={label} type="button" data-flat="true" data-hud-action={label.toLowerCase()} onClick={onClick}
          className={`inline-flex flex-1 min-w-0 min-h-11 items-center justify-center gap-1 rounded-lg border border-solid text-[13px] font-semibold cursor-pointer
            ${label === 'Edit' ? 'border-accent bg-accent text-[var(--crm-theme-on-accent,#fff)]' : 'border-line bg-surface text-ink hover:bg-raised'}`}>
          <Icon size={15} aria-hidden />{label}
        </button>
      ))}
      <button type="button" data-flat="true" data-hud-action="more" aria-haspopup="dialog" aria-label={`More actions for ${name}`}
        className="crm-saas-btn-secondary w-11 min-h-11 flex items-center justify-center cursor-pointer"
        onClick={() => dialog.current.showModal()}>
        <MoreHorizontal size={19} aria-hidden />
      </button>
      <dialog ref={dialog} aria-label={`Actions for ${name}`}
        className="fixed inset-0 m-auto w-[min(380px,94vw)] max-h-[85dvh] overflow-y-auto overscroll-contain rounded-2xl border border-solid border-line bg-surface p-0 text-ink shadow-xl backdrop:bg-black/40"
        onClick={event => { if (event.target === event.currentTarget) dialog.current.close(); }}>
        <div className="p-2">
          <div className="flex items-center gap-2 border-0 border-b border-solid border-line pl-3 mb-1">
            <strong className="flex-1 min-w-0 text-[15px] [overflow-wrap:anywhere]">{name}</strong>
            <button type="button" data-flat="true" aria-label="Close actions" onClick={() => dialog.current.close()}
              className="w-11 h-11 inline-flex items-center justify-center bg-transparent border-0 text-muted cursor-pointer">
              <X size={18} aria-hidden />
            </button>
          </div>
          {secondary.map(({ label, Icon, onClick, danger }) => (
            <button key={label} type="button" data-flat="true" onClick={() => { dialog.current.close(); onClick(); }}
              className={`flex items-center gap-3 w-full min-h-11 px-3 rounded-lg border-0 bg-transparent hover:bg-raised text-[14px] font-medium cursor-pointer ${danger ? 'text-red-700 dark:text-red-300' : 'text-ink'}`}>
              <Icon size={16} aria-hidden />{label}
            </button>
          ))}
        </div>
      </dialog>
    </div>
  );
}

export default function UserManageTab({
  billingRole, billingAccess,
  users = [],
  loading = false,
  departments = [],
  roleTemplates = [],
  onRefresh = () => {},
  onAddUser = () => {},
  onEditUser = () => {},
  onManagePermissions = () => {},
  onChangeRole = () => {},
  onAssignRole = () => {},
  onAssignPreset = () => {},
  onResetPassword = () => {},
  onSendResetEmail = () => {},
  onViewChat = () => {},
  onImpersonate = () => {},
  onChangeStatus = () => {},
  onToggleApproval = () => {},
  onMoveToTrash = () => {},
  onRestoreFromTrash = () => {},
  onHardDelete = () => {},
  onOpenBulkImport = undefined,
  onExportExcel = undefined,
  onExportCSV = undefined,
  hasChatbot = false
}) {
  const { canExport, canImport } = useDataPowers();
  const [selectedStatusTab, setSelectedStatusTab] = useState('All');
  const [approvalQuickFilter, setApprovalQuickFilter] = useState('all');
  const [selectedBranch, setSelectedBranch] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDepartment, setSelectedDepartment] = useState('All');
  const [selectedSubDepartment, setSelectedSubDepartment] = useState('All');
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const settings = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}');
        if (settings.defaultPageSize) {
          if (settings.defaultPageSize === 'All') return 100000;
          return parseInt(settings.defaultPageSize, 10) || 15;
        }
      } catch (e) {}
    }
    return 15;
  });

  // Table vs Tiles view preference
  const [tableView, , mobile] = useTableViewPreference('UserManagement/tabs/UserManageTab-1');

  // Modal toggles for Column Filter and Advanced Multi-Column Filter
  const [showColumnModal, setShowColumnModal] = useState(false);
  const [showFilterModal, setShowFilterModal] = useState(false);

  const [directories, setDirectories] = useState(null);
  React.useEffect(() => {
    if (loading || !users?.length) return;
    let current = true;
    const tenants = new Set(users.filter(u => u.role !== 'customer').map(staffTenant).filter(Boolean));
    Promise.all([...tenants].map(async tenant => {
      try {
        const result = await getUserAttendanceSummary(tenant);
        return [tenant, result.success ? result.data : null];
      } catch {
        return [tenant, null];
      }
    })).then(entries => {
      if (current) setDirectories({ users, sites: new Map(entries) });
    });
    return () => { current = false; };
  }, [users, loading]);

  const attendanceRows = useMemo(() => {
    const directory = directories?.users === users ? directories.sites : null;
    return new Map((users || []).map(user => {
      const tenant = staffTenant(user);
      return [user, staffAttendance(user, tenant ? directory?.get(tenant) : null)];
    }));
  }, [users, directories]);

  // Column visibility state
  const [visibleColumns, setVisibleColumns] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('user_mgmt_tab_column_visibility_v1');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.length > 0) {
            const sanitized = parsed.filter(k => k !== 'last_updated');
            // Old layouts predate the policy column. Respect an explicit hide in newer layouts.
            const order = JSON.parse(localStorage.getItem('user_mgmt_tab_column_order_v1') || '[]');
            if (sanitized.length && !sanitized.includes('attendance_policy') && !order.some(c => c?.key === 'attendance_policy')) {
              sanitized.push('attendance_policy');
            }
            if (sanitized.length > 0) return sanitized;
          }
        }
      } catch (_) {}
    }
    return DEFAULT_VISIBLE_COLUMNS;
  });

  // Column order state
  const [columnOrder, setColumnOrder] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('user_mgmt_tab_column_order_v1');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.length > 0) {
            const sanitized = parsed.filter(c => c && c.key !== 'last_updated');
            if (sanitized.length && !sanitized.some(c => c.key === 'attendance_policy')) {
              const location = sanitized.findIndex(c => c.key === 'location');
              sanitized.splice(location < 0 ? sanitized.length : location + 1, 0,
                ALL_USER_MANAGE_COLUMNS.find(c => c.key === 'attendance_policy'));
            }
            if (sanitized.length > 0) return sanitized;
          }
        }
      } catch (_) {}
    }
    return ALL_USER_MANAGE_COLUMNS;
  });

  // Advanced multi-column filter rules & condition type
  const [filterRules, setFilterRules] = useState({});
  const [filterConditionType, setFilterConditionType] = useState('AND');

  // Column resizing hook for User Manage Table
  const {
    columnWidths: userColWidths,
    isResizing: isUserResizing,
    handleResizeStart: handleUserResizeStart,
    handleDoubleClickReset: handleUserReset
  } = useTableColumnResize(DEFAULT_USER_MANAGE_COL_WIDTHS, 'user_mgmt_tab_col_widths_v2', USER_MANAGE_COL_MIN_WIDTHS);

  // Ordered visible columns
  const orderedVisibleColumns = useMemo(() => {
    const list = (columnOrder.length ? columnOrder : ALL_USER_MANAGE_COLUMNS).filter(c => c && c.key !== 'last_updated');
    const filtered = list.filter(c => visibleColumns.includes(c.key));
    return filtered.length > 0 ? filtered : ALL_USER_MANAGE_COLUMNS;
  }, [columnOrder, visibleColumns]);

  const columnWidths = orderedVisibleColumns.map(({ key }) =>
    Math.max(USER_MANAGE_COL_MIN_WIDTHS[key], Number(userColWidths[key]) || DEFAULT_USER_MANAGE_COL_WIDTHS[key])
  );
  const tableMinWidth = columnWidths.reduce((sum, width) => sum + width, 0);
  const defaultTableWidth = orderedVisibleColumns.reduce((sum, { key }) => sum + DEFAULT_USER_MANAGE_COL_WIDTHS[key], 0);
  const lastKey = orderedVisibleColumns.at(-1).key;
  const lastReserve = columnWidths.at(-1) - USER_MANAGE_COL_MIN_WIDTHS[lastKey];
  // The last column absorbs spare room and has no drag handle. Keep it reachable after resizing.
  const totalGrowth = orderedVisibleColumns.reduce((sum, { key }) => sum + (COLUMN_GROWTH[key] || 0), 0);

  // Measure the available CRM panel, including changes to banners, zoom and wrapped filters.
  const tableCardRef = React.useRef(null);
  React.useLayoutEffect(() => {
    const card = tableCardRef.current;
    const panel = card?.closest('.page-content')?.firstElementChild;
    if (!panel || typeof ResizeObserver === 'undefined') return;

    const fitCard = () => {
      if (!card.offsetWidth || !panel.offsetHeight || !panel.contains(card)) return;
      const bounds = panel.getBoundingClientRect();
      const scale = bounds.height / panel.offsetHeight;
      const top = (card.getBoundingClientRect().top - bounds.top) / scale + panel.scrollTop;
      const available = Math.floor(panel.clientHeight - top - 16);
      // Very short screens need natural page scrolling to keep controls reachable.
      card.style.maxHeight = available >= 200 ? `${available}px` : 'none';
    };
    const observer = new ResizeObserver(fitCard);
    observer.observe(panel);
    for (let node = card; node && node !== panel; node = node.parentElement) {
      if (node.parentElement === panel) break;
      for (let sibling = node.previousElementSibling; sibling; sibling = sibling.previousElementSibling) {
        observer.observe(sibling);
      }
    }
    fitCard();
    return () => observer.disconnect();
  }, []);

  const handleApplyColumnSettings = (newVisKeys, newOrderedCols) => {
    const safeVisKeys = newVisKeys.includes('actions') ? newVisKeys : [...newVisKeys, 'actions'];
    setVisibleColumns(safeVisKeys);
    setColumnOrder(newOrderedCols);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('user_mgmt_tab_column_visibility_v1', JSON.stringify(safeVisKeys));
        localStorage.setItem('user_mgmt_tab_column_order_v1', JSON.stringify(newOrderedCols));
      } catch (_) {}
    }
  };

  const handleResetColumnSettings = () => {
    setVisibleColumns(DEFAULT_VISIBLE_COLUMNS);
    setColumnOrder(ALL_USER_MANAGE_COLUMNS);
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem('user_mgmt_tab_column_visibility_v1');
        localStorage.removeItem('user_mgmt_tab_column_order_v1');
      } catch (_) {}
    }
  };

  const matchesBranchFilter = (u, branchVal) => {
    if (!branchVal || branchVal === 'All') return true;
    const aliases = expandCompanyAliases(branchVal).map(a => String(a || '').toLowerCase().trim()).filter(Boolean);
    const ma = u.module_access || {};
    const tokens = [
      u.company,
      u.branch_name,
      u.work_location_name,
      ...(Array.isArray(u.assigned_branches) ? u.assigned_branches : []),
      ...(Array.isArray(ma.assigned_branches) ? ma.assigned_branches : []),
      ...(Array.isArray(u.assigned_branch_names) ? u.assigned_branch_names : []),
      ...(Array.isArray(ma.assigned_branch_names) ? ma.assigned_branch_names : [])
    ].map(v => String(v || '').trim()).filter(Boolean);
    const targetLower = String(branchVal).toLowerCase().trim();
    return tokens.some(tok => {
      const low = tok.toLowerCase();
      return low === targetLower || aliases.includes(low) || matchesCompanyToken(tok, aliases);
    });
  };

  const branchOptions = useMemo(() => {
    const map = new Map();
    (users || []).forEach(u => {
      if (u.role === 'customer') return;
      const label = String(u.company || u.branch_name || u.work_location_name || '').trim();
      if (!label) return;
      map.set(label, (map.get(label) || 0) + 1);
    });
    return Array.from(map.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [users]);

  const branchScopedUsers = useMemo(() => {
    return (users || []).filter(u => {
      if (u.role === 'customer') return false;
      if (selectedBranch === 'All') return true;
      const aliases = expandCompanyAliases(selectedBranch).map(a => String(a || '').toLowerCase().trim()).filter(Boolean);
      const ma = u.module_access || {};
      const tokens = [
        u.company,
        u.branch_name,
        u.work_location_name,
        ...(Array.isArray(u.assigned_branches) ? u.assigned_branches : []),
        ...(Array.isArray(ma.assigned_branches) ? ma.assigned_branches : []),
        ...(Array.isArray(u.assigned_branch_names) ? u.assigned_branch_names : []),
        ...(Array.isArray(ma.assigned_branch_names) ? ma.assigned_branch_names : [])
      ].map(v => String(v || '').trim()).filter(Boolean);
      const targetLower = String(selectedBranch).toLowerCase().trim();
      return tokens.some(tok => {
        const low = tok.toLowerCase();
        return low === targetLower || aliases.includes(low) || matchesCompanyToken(tok, aliases);
      });
    });
  }, [users, selectedBranch]);

  // Status Counts & Top KPI Summary (Branch-scoped)
  const statusCounts = useMemo(() => {
    const counts = { All: branchScopedUsers.length, Other: 0, ...Object.fromEntries(EMP_STATUS_OPTIONS.map(key => [key, 0])) };
    branchScopedUsers.forEach(user => {
      counts[getEmploymentStatus(user)]++;
    });
    return counts;
  }, [branchScopedUsers]);

  const kpiSummary = useMemo(() => ({
    total: statusCounts.All,
    active: statusCounts.Active,
    pendingApproval: branchScopedUsers.filter(user => getApprovalState(user) === 'Pending').length,
    nonActive: statusCounts.All - statusCounts.Active
  }), [branchScopedUsers, statusCounts]);

  // Dynamically resolve available sub-departments based on selected department
  const availableSubDepartments = useMemo(() => {
    const subDeptSet = new Set();
    
    if (selectedDepartment === 'All') {
      // From org structure config
      (orgStructureConfig?.departments || []).forEach(d => {
        (d.sub_departments || []).forEach(sd => {
          if (sd && typeof sd === 'string' && sd.trim()) subDeptSet.add(sd.trim());
        });
      });
      // From users
      (users || []).forEach(u => {
        const sd = u.emp_sub_department || u.module_access?.emp_sub_department;
        if (sd && typeof sd === 'string' && sd.trim()) subDeptSet.add(sd.trim());
      });
    } else {
      // Find matching dept in config
      const matched = (orgStructureConfig?.departments || []).find(
        d => d.name?.toLowerCase() === selectedDepartment.toLowerCase()
      );
      if (matched?.sub_departments) {
        matched.sub_departments.forEach(sd => {
          if (sd && typeof sd === 'string' && sd.trim()) subDeptSet.add(sd.trim());
        });
      }
      // Also collect from actual users in this department
      (users || []).forEach(u => {
        const uDept = u.emp_department || u.module_access?.emp_department || '';
        if (uDept.toLowerCase() === selectedDepartment.toLowerCase()) {
          const sd = u.emp_sub_department || u.module_access?.emp_sub_department;
          if (sd && typeof sd === 'string' && sd.trim()) subDeptSet.add(sd.trim());
        }
      });
    }

    return Array.from(subDeptSet).sort((a, b) => a.localeCompare(b));
  }, [selectedDepartment, users]);

  const handleDepartmentChange = (dept) => {
    setSelectedDepartment(dept);
    setSelectedSubDepartment('All');
    setCurrentPage(1);
  };

  // Active Multi-Column Filter Rules Count
  const activeRuleCount = useMemo(() => {
    return Object.keys(filterRules).filter(k => filterRules[k]?.value && String(filterRules[k].value).trim() !== '').length;
  }, [filterRules]);

  // Unique values generator for categorical columns in MultiColumnFilterModal
  const getFilterUniqueValues = (colKey) => {
    const vals = new Set();
    (users || []).forEach(u => {
      let v = '';
      if (colKey === 'role') {
        const matched = roleTemplates.find(rt => rt.id === (u.role_template_id || u.module_access?.role_template_id));
        const presetMatched = ROLE_PRESETS.find(p => p.key === u.module_access?.role_preset_key);
        const isManualCustom = !matched && u.module_access?.is_custom_access === true && !isMasterAdmin(u);
        v = matched?.name || (isManualCustom ? 'Custom Access (Manual)' : (presetMatched?.name || (isMasterAdmin(u) ? 'Master Admin' : (u.role || 'Staff'))));
      } else if (colKey === 'approval_status') {
        v = getApprovalState(u);
      } else if (colKey === 'emp_status') {
        v = u.emp_status || u.module_access?.emp_status || 'Active';
      } else {
        v = u[colKey] || u.module_access?.[colKey] || '';
      }
      if (v && typeof v === 'string' && v.trim()) vals.add(v.trim());
    });
    return Array.from(vals).sort((a, b) => a.localeCompare(b));
  };

  // Filtered Users
  const filteredUsers = useMemo(() => {
    let result = branchScopedUsers;

    // 1. Status filter
    if (selectedStatusTab !== 'All') {
      result = result.filter(u => {
        const status = getEmploymentStatus(u);
        return selectedStatusTab === 'nonActive' ? status !== 'Active' : status === selectedStatusTab;
      });
    }

    // 1b. Quick KPI Approval Filter
    if (approvalQuickFilter === 'pending') {
      result = result.filter(user => getApprovalState(user) === 'Pending');
    }

    // 2. Department filter
    if (selectedDepartment !== 'All') {
      result = result.filter(u => {
        const dept = u.emp_department || u.module_access?.emp_department || '';
        return dept.toLowerCase() === selectedDepartment.toLowerCase();
      });
    }

    // 3. Sub-Department filter
    if (selectedSubDepartment !== 'All') {
      result = result.filter(u => {
        const subDept = u.emp_sub_department || u.module_access?.emp_sub_department || '';
        return subDept.toLowerCase() === selectedSubDepartment.toLowerCase();
      });
    }

    // 4. Search query filter
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter(u => {
        const name = (u.emp_name || '').toLowerCase();
        const email = (u.email || '').toLowerCase();
        const empId = (u.emp_id || '').toLowerCase();
        const mobile = (u.emp_mobile || '').toLowerCase();
        const dept = (u.emp_department || '').toLowerCase();
        const subDept = (u.emp_sub_department || '').toLowerCase();
        const desig = (u.emp_designation || '').toLowerCase();
        const matchedRoleForSearch = roleTemplates.find(rt => rt.id === (u.role_template_id || u.module_access?.role_template_id));
        const isManualCustomSearch = !matchedRoleForSearch && u.module_access?.is_custom_access === true && !isMasterAdmin(u);
        const roleName = (matchedRoleForSearch?.name || (isManualCustomSearch ? `Custom Access (Manual) ${u.module_access?.custom_access_base_role || ''}` : (u.role || ''))).toLowerCase();
        const branchSearch = [
          attendanceRows.get(u)?.search,
          u.company,
          u.branch_name,
          u.work_location_name,
          ...(Array.isArray(u.module_access?.assigned_branches) ? u.module_access.assigned_branches : []),
          ...(Array.isArray(u.module_access?.assigned_branch_names) ? u.module_access.assigned_branch_names : [])
        ].filter(Boolean).join(' ').toLowerCase();
        return name.includes(q) || email.includes(q) || empId.includes(q) || mobile.includes(q) || dept.includes(q) || subDept.includes(q) || desig.includes(q) || roleName.includes(q) || branchSearch.includes(q);
      });
    }

    // 5. Advanced Multi-Column Filter Rules (AND / OR)
    const ruleKeys = Object.keys(filterRules).filter(k => filterRules[k]?.value && String(filterRules[k].value).trim() !== '');
    if (ruleKeys.length > 0) {
      const compiledRules = ruleKeys.map(k => ({
        key: k,
        condition: filterRules[k].condition || 'contains',
        targetVal: String(filterRules[k].value || '').toLowerCase().trim()
      }));
      const isOR = filterConditionType === 'OR';

      result = result.filter(u => {
        const matchedRole = roleTemplates.find(rt => rt.id === (u.role_template_id || u.module_access?.role_template_id));
        const presetMatched = ROLE_PRESETS.find(p => p.key === u.module_access?.role_preset_key);
        const isManualCustom = !matchedRole && u.module_access?.is_custom_access === true && !isMasterAdmin(u);
        const roleLabel = matchedRole?.name || (isManualCustom ? 'Custom Access (Manual)' : (presetMatched?.name || (isMasterAdmin(u) ? 'Master Admin' : (u.role || 'Staff'))));

        for (let i = 0; i < compiledRules.length; i++) {
          const { key, condition, targetVal } = compiledRules[i];
          let cellVal = '';
          if (key === 'role') {
            cellVal = String(roleLabel).toLowerCase().trim();
          } else if (key === 'approval_status') {
            cellVal = getApprovalState(u).toLowerCase();
          } else if (key === 'emp_status') {
            cellVal = String(u.emp_status || u.module_access?.emp_status || 'Active').toLowerCase().trim();
          } else {
            cellVal = String(u[key] || u.module_access?.[key] || '').toLowerCase().trim();
          }

          let matches = false;
          switch (condition) {
            case 'start_with': matches = cellVal.startsWith(targetVal); break;
            case 'equal':      matches = cellVal === targetVal; break;
            case 'not_equal':  matches = cellVal !== targetVal; break;
            default:           matches = cellVal.includes(targetVal); break;
          }

          if (isOR) {
            if (matches) return true;
          } else {
            if (!matches) return false;
          }
        }
        return !isOR;
      });
    }

    return result;
  }, [branchScopedUsers, selectedStatusTab, approvalQuickFilter, selectedDepartment, selectedSubDepartment, searchQuery, filterRules, filterConditionType, roleTemplates, attendanceRows]);

  const hasActiveFilters = searchQuery.trim() !== '' || selectedBranch !== 'All' || selectedDepartment !== 'All' || selectedSubDepartment !== 'All' || activeRuleCount > 0 || selectedStatusTab !== 'All' || approvalQuickFilter !== 'all';

  const handleClearAllFilters = () => {
    setSearchQuery('');
    setSelectedBranch('All');
    setSelectedDepartment('All');
    setSelectedSubDepartment('All');
    setSelectedStatusTab('All');
    setApprovalQuickFilter('all');
    setFilterRules({});
    setCurrentPage(1);
  };

  // Pagination calculation
  const totalRows = filteredUsers.length;
  const totalPages = Math.max(1, Math.ceil(totalRows / rowsPerPage));
  const paginatedUsers = useMemo(() => {
    const start = (currentPage - 1) * rowsPerPage;
    return filteredUsers.slice(start, start + rowsPerPage);
  }, [filteredUsers, currentPage, rowsPerPage]);

  const handlePageChange = (newPage) => {
    if (newPage >= 1 && newPage <= totalPages) {
      setCurrentPage(newPage);
    }
  };

  const renderUserHeaderCell = ({ key, label }, index) => {
    const last = index === orderedVisibleColumns.length - 1;
    const growth = COLUMN_GROWTH[key] || 0;
    const width = growth
      ? `calc(${columnWidths[index]}px + var(--user-extra-width) * ${growth} / ${totalGrowth})`
      : columnWidths[index];
    return (
      <th
        key={key}
        scope="col"
        className="sticky top-0 z-[2] bg-[var(--table-header-bg,var(--th-bg,#f1f5f9))] px-2.5 py-2"
        style={{ minWidth: USER_MANAGE_COL_MIN_WIDTHS[key], width: last ? undefined : width }}
      >
        <div className={`flex items-center w-full whitespace-normal break-words leading-tight ${key === 'actions' ? 'justify-center' : ''}`}>
          {label}
        </div>
        {!last && (
          <ColumnResizer
            columnKey={key}
            isResizing={isUserResizing(key)}
            onResizeStart={handleUserResizeStart}
            onReset={handleUserReset}
          />
        )}
      </th>
    );
  };

  // Helper to render table body cell
  const renderUserCell = (u, colKey, idx) => {
    const isMaster = isMasterAdmin(u);
    const isTrash = (u.emp_status || '').toLowerCase() === 'trash';
    const rawName = (u.emp_name || '').split(/[-–—]/)[0].trim() || (u.email || 'U').split('@')[0].trim();
    const cleanWords = rawName.replace(/[^a-zA-Z0-9\s]/g, '').trim().split(/\s+/).filter(Boolean);
    const initials = (
      cleanWords.length >= 2
        ? cleanWords[0][0] + cleanWords[1][0]
        : (cleanWords[0]?.slice(0, 2) || 'U')
    ).toUpperCase();

    switch (colKey) {
      case 'user_employee':
        return (
          <td key="user_employee" className="px-2.5 py-1.5 align-top">
            <div className="flex items-start gap-2.5">
              <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 text-[11.5px] font-bold ring-1 ${
                isMaster
                  ? 'bg-red-500/12 text-red-700 dark:text-red-300 ring-red-500/30'
                  : 'bg-accent/12 text-accent ring-accent/25'
              }`}>
                {initials}
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-[13px] text-ink flex items-center gap-1.5 flex-wrap whitespace-normal break-words leading-snug">
                  <span>{u.emp_name || 'Unnamed Employee'}</span>
                  {isMaster && (
                    <span className="inline-flex items-center gap-1 rounded-md border border-solid border-red-500/30 bg-red-500/12 px-1.5 py-0.5 text-[10px] font-bold text-red-700 dark:text-red-300">
                      <Crown size={10} />
                      ADMIN
                    </span>
                  )}
                </div>
                <div className="mt-0.5 flex items-center gap-1.5 text-[12px] md:text-[11.5px] text-muted leading-snug">
                  {u.emp_id && <span className="font-mono font-semibold text-ink tabular-nums">#{u.emp_id}</span>}
                  {u.email && (
                    <span className="inline-flex min-w-0 items-center gap-1" title={u.email}>
                      <Mail size={10} className="shrink-0 opacity-70" />
                      <span className="truncate">{u.email}</span>
                    </span>
                  )}
                </div>
                {u.emp_mobile && (
                  <div className="mt-0.5 inline-flex items-center gap-1 text-[12px] md:text-[11px] text-muted whitespace-normal break-words tabular-nums">
                    <Phone size={10} className="shrink-0 opacity-75" />
                    <span>{u.emp_mobile}</span>
                  </div>
                )}
              </div>
            </div>
          </td>
        );

      case 'dept_role':
        return (
          <td key="dept_role" className="px-2.5 py-1.5 align-top">
            <div className="font-semibold text-[12.5px] text-ink whitespace-normal break-words leading-snug">
              {u.emp_department || 'General'}
            </div>
            {u.emp_sub_department && (
              <div className="mt-0.5 text-[11px] font-semibold text-accent">
                {u.emp_sub_department}
              </div>
            )}
            <div className="mt-0.5 text-[11.5px] text-muted whitespace-normal break-words leading-snug">
              {u.emp_designation || 'Staff'}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1">
              {u.assigned_shift && (
                <span className="inline-flex items-center gap-1 rounded-md border border-solid border-sky-500/25 bg-sky-500/12 px-1.5 py-0.5 text-[10.5px] font-semibold text-sky-700 dark:text-sky-300">
                  <Clock size={10} />
                  <span>{u.assigned_shift}</span>
                </span>
              )}
              {u.salary_amount !== null && u.salary_amount !== undefined && u.salary_amount !== '' && (
                <span className="inline-flex items-center rounded-md border border-solid border-emerald-500/25 bg-emerald-500/12 px-1.5 py-0.5 text-[10.5px] font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                  ₹{Number(u.salary_amount).toLocaleString('en-IN')}/mo
                </span>
              )}
            </div>
          </td>
        );

      case 'attendance_policy': {
        const { gps, workingMode, boundary } = attendanceRows.get(u);
        return (
          <td key="attendance_policy" className="px-2.5 py-1.5 align-top">
            <div className="flex flex-col items-start gap-1 text-[11.5px] whitespace-normal break-words leading-snug">
              <span className={`rounded-md px-1.5 py-0.5 font-semibold ${gps === 'Live Tracking'
                ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : 'bg-accent/10 text-accent'}`}>{gps}</span>
              <span className="font-medium text-ink">{workingMode}</span>
              {boundary && <span className="text-muted">{boundary}</span>}
            </div>
          </td>
        );
      }
      case 'location': {
        const info = attendanceRows.get(u);
        const ma = u.module_access || {};
        const scope = String(u.assigned_branch_scope || ma.assigned_branch_scope || '').toUpperCase();
        const assignedNames = Array.isArray(u.assigned_branch_names || ma.assigned_branch_names)
          ? (u.assigned_branch_names || ma.assigned_branch_names).filter(Boolean)
          : [];
        const assignedTokens = Array.isArray(u.assigned_branches || ma.assigned_branches)
          ? (u.assigned_branches || ma.assigned_branches).filter(Boolean)
          : [];
        const isAllBranches = scope === 'ALL' || assignedTokens.some(b => String(b).toUpperCase() === 'ALL');
        const branchLabels = assignedNames.length > 0 ? assignedNames : assignedTokens;
        return (
          <td key="location" className="px-2.5 py-1.5 align-top">
            <div className="flex flex-col gap-1 text-[11.5px] whitespace-normal break-words leading-snug">
              <div title={info.joiningTitle} className="flex items-start gap-1 text-muted">
                <Building size={12} className="mt-0.5 shrink-0" />
                <span>Joining · {info.joiningLabel}</span>
              </div>
              <div title={info.workingTitle} className="flex items-start gap-1 font-medium text-ink">
                <MapPin size={12} className="mt-0.5 shrink-0 text-accent" />
                <span>Working · {info.workingLabel}</span>
              </div>
            </div>
            {isAllBranches ? (
              <div className="mt-1">
                <span
                  title="Access across all tenant branches"
                  className="inline-block rounded-full border border-solid border-accent/30 bg-accent/10 px-2 py-0.5 text-[10.5px] font-semibold text-accent"
                >
                  All Branches
                </span>
              </div>
            ) : branchLabels.length > 1 ? (
              <div
                title={branchLabels.join(' · ')}
                className="mt-1 flex flex-wrap items-center gap-1"
              >
                <span className="text-[11px] text-muted whitespace-normal break-words leading-snug">
                  Access · {branchLabels[0]}
                </span>
                <span className="inline-block rounded-full border border-solid border-emerald-500/25 bg-emerald-500/12 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                  +{branchLabels.length - 1} more
                </span>
              </div>
            ) : null}
            {(() => {
              const territories = Array.isArray(u.assigned_territory_locations)
                ? u.assigned_territory_locations
                : (Array.isArray(ma.assigned_territory_locations) ? ma.assigned_territory_locations : []);
              if (territories.length === 0) return null;
              const visible = territories.slice(0, 2);
              const extra = territories.length - visible.length;
              return (
                <div
                  className="mt-1 flex flex-wrap items-center gap-1"
                  title={territories.map(t => `${t.level}: ${t.label}${t.sublabel ? ` (${t.sublabel})` : ''}`).join(' | ')}
                >
                  {visible.map(t => (
                    <span
                      key={t.key || `${t.level}:${t.label}`}
                      className="inline-block rounded-full border border-solid border-purple-500/25 bg-purple-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-purple-700 dark:text-purple-300 max-w-[140px] truncate"
                    >
                      {t.label}
                    </span>
                  ))}
                  {extra > 0 && (
                    <span className="inline-block rounded-full border border-solid border-purple-500/25 bg-purple-500/10 px-1.5 py-0.5 text-[10px] font-bold text-purple-700 dark:text-purple-300 tabular-nums">
                      +{extra}
                    </span>
                  )}
                </div>
              );
            })()}
          </td>
        );
      }

      case 'reporting':
        return (
          <td key="reporting" className="px-2.5 py-1.5 align-top">
            <div className="text-[11.5px] text-ink whitespace-normal break-words leading-snug">
              <span className="text-muted">Mgr: </span>
              <strong className="font-semibold">{u.primary_reporting_person || 'None'}</strong>
            </div>
            <div className="mt-0.5 text-[11px] text-muted whitespace-normal break-words leading-snug">
              <span>HOD: </span>
              <strong className="font-semibold text-ink/90">{u.hod_person || 'None'}</strong>
            </div>
          </td>
        );

      case 'status':
        return (
          <td key="status" className="px-2.5 py-1.5 align-top">
            {(() => {
              const currentStatus = u.emp_status || (u.module_access?.emp_status) || 'Active';
              const style = getStatusBadgeStyle(currentStatus);
              const effDate = u.status_effective_date || u.module_access?.status_effective_date;
              const remarks = u.status_remarks || u.module_access?.status_remarks;
              return (
                <div>
                  <select
                    value={currentStatus}
                    onChange={(e) => onChangeStatus(u, e.target.value)}
                    className="w-full h-7 py-0 max-w-[115px] rounded-lg border border-solid px-2 text-[11.5px] font-semibold cursor-pointer outline-none transition"
                    style={{
                      backgroundColor: style.bg,
                      color: style.color,
                      borderColor: style.border
                    }}
                  >
                    {EMP_STATUS_OPTIONS.map(opt => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                  {effDate && (
                    <div
                      className="mt-1 text-[10.5px] text-muted whitespace-nowrap tabular-nums"
                      title={remarks ? `Effective: ${effDate} — Remarks: ${remarks}` : `Effective: ${effDate}`}
                    >
                      Eff: {formatISTDateOnly(effDate)}
                    </div>
                  )}
                </div>
              );
            })()}
          </td>
        );

      case 'approval_status':
        return (
          <td key="approval_status" className="px-2.5 py-1.5 align-top">
            {(() => {
              const approvalState = getApprovalState(u);
              let pillClass = 'border-amber-500/30 bg-amber-500/12 text-amber-700 dark:text-amber-300';
              let ApprovalIcon = Clock;

              if (approvalState === 'Rejected') {
                pillClass = 'border-red-500/30 bg-red-500/12 text-red-700 dark:text-red-300';
                ApprovalIcon = XCircle;
              } else if (approvalState === 'Approved') {
                pillClass = 'border-emerald-500/30 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300';
                ApprovalIcon = CheckCircle2;
              }

              const approvalRemarks = u.approval_remarks || u.module_access?.approval_remarks;

              return (
                <div>
                  <button
                    type="button"
                    data-flat="true"
                    onClick={() => onToggleApproval(u)}
                    disabled={isMaster}
                    title={isMaster ? 'Master Admin approval is permanent' : (approvalRemarks ? `Status: ${approvalState} — Remarks: ${approvalRemarks}` : `Click to change approval status (${approvalState})`)}
                    className={`inline-flex items-center gap-1 rounded-full border border-solid px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap transition ${pillClass} ${
                      isMaster ? 'cursor-not-allowed opacity-75' : 'cursor-pointer hover:brightness-95'
                    }`}
                  >
                    <ApprovalIcon size={12} className="shrink-0" />
                    <span>{approvalState}</span>
                  </button>
                  {approvalRemarks && (
                    <div
                      className="mt-1 max-w-full truncate text-[10.5px] text-muted"
                      title={approvalRemarks}
                    >
                      {approvalRemarks}
                    </div>
                  )}
                </div>
              );
            })()}
          </td>
        );

      case 'role': {
        const resolveUserRoleValue = (member) => {
          if (member.module_access?.role_template_id) return `custom:${member.module_access.role_template_id}`;
          if (member.module_access?.is_custom_access === true) return 'custom_access:manual';
          if (member.module_access?.role_preset_key) return `preset:${member.module_access.role_preset_key}`;
          const r = String(member.role || '').toLowerCase().trim();
          if (r === 'admin') return 'preset:admin';
          if (r === 'crm') return 'preset:crm';
          if (r === 'telecaller') return 'preset:telecaller';
          if (r === 'sales coordinator' || r === 'sales_coordinator') return 'preset:sales_coordinator';
          if (r === 'process coordinator' || r === 'process_coordinator') return 'preset:process_coordinator';
          if (r === 'sales') return 'preset:sales_executive';
          if (r === 'recruiter') return 'preset:hr_recruiter';
          if (r === 'manager') return 'preset:sales_manager';
          return member.role || 'agent';
        };

        const activeValue = resolveUserRoleValue(u);

        return (
          <td key="role" className="px-2.5 py-1.5 align-middle">
            {isMaster ? (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-solid border-amber-500/35 bg-amber-500/12 px-2.5 py-1 text-[11.5px] font-bold text-amber-700 dark:text-amber-300 whitespace-nowrap">
                <Crown size={12} />
                <span>Master Admin</span>
              </span>
            ) : (
              <select
                value={activeValue}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === 'custom_access:manual') return;
                  if (val.startsWith('custom:')) {
                    const tId = val.replace('custom:', '');
                    const template = (roleTemplates || []).find(r => r.id === tId);
                    if (template) onAssignRole(u, template);
                  } else if (val.startsWith('preset:')) {
                    const pKey = val.replace('preset:', '');
                    const preset = (ROLE_PRESETS || []).find(p => p.key === pKey);
                    if (preset) onAssignPreset(u, preset);
                  } else {
                    onChangeRole(u, val);
                  }
                }}
                className={`w-full h-7 py-0 rounded-lg border border-solid px-2 text-[11.5px] font-semibold cursor-pointer outline-none focus:border-accent transition ${
                  activeValue === 'custom_access:manual'
                    ? 'border-violet-500/45 bg-violet-500/10 text-violet-700 dark:text-violet-300'
                    : 'border-line bg-canvas text-ink'
                }`}
                title={
                  activeValue === 'custom_access:manual'
                    ? `Manually customized permissions${u.module_access?.custom_access_base_role ? ` (from ${u.module_access.custom_access_base_role})` : ''} — select a role to re-assign`
                    : 'Change System Role or Assign Role Template'
                }
              >
                {activeValue === 'custom_access:manual' && (
                  <optgroup label="Manual Override">
                    <option value="custom_access:manual" disabled>
                      Custom Access (Manual)
                    </option>
                  </optgroup>
                )}
                <optgroup label="Roles &amp; Permissions Presets">
                  {ROLE_PRESETS.filter(p => p.key !== 'master_admin').map(preset => (
                    <option key={preset.key} value={`preset:${preset.key}`}>
                      {preset.name}
                    </option>
                  ))}
                </optgroup>
                {roleTemplates && roleTemplates.length > 0 && (
                  <optgroup label="Custom Role Templates (RBAC)">
                    {roleTemplates.map(rt => (
                      <option key={rt.id} value={`custom:${rt.id}`}>
                        {rt.name}
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="System Base Fallback">
                  <option value="Admin">Admin</option>
                  <option value="Manager">Manager</option>
                  <option value="Supervisor">Supervisor</option>
                  <option value="Sales">Sales</option>
                  <option value="Recruiter">Recruiter</option>
                  <option value="Purchase">Purchase</option>
                  <option value="agent">Agent (Standard Staff)</option>
                </optgroup>
              </select>
            )}
          </td>
        );
      }

      case 'last_updated_by':
        return (
          <td key="last_updated_by" className="px-2.5 py-1.5 text-[12px] text-ink whitespace-normal break-words leading-snug align-top">
            {(() => {
              const iso = u.last_updated_at || u.module_access?.last_updated_at || u.updated_at;
              const formattedDate = iso ? formatISTDateTime(iso) : '';
              const by = u.last_updated_by || u.module_access?.last_updated_by || u.module_access?.updated_by;

              if (!by && !formattedDate) return <span className="text-muted">—</span>;

              let displayName = by ? String(by).trim() : '';

              // If not already in format "Name - EmpID"
              if (displayName) {
                const hasNameAndId = displayName.includes(' - ') || /\(\d+\)/.test(displayName);
                if (!hasNameAndId) {
                  const byLower = displayName.toLowerCase();
                  const matched = (users || []).find(m => {
                    if (!m) return false;
                    if (m.user_id && String(m.user_id) === displayName) return true;
                    if (m.emp_id && String(m.emp_id).toLowerCase() === byLower) return true;
                    if (m.email && m.email.toLowerCase() === byLower) return true;
                    if (m.email && m.email.toLowerCase().split('@')[0] === byLower) return true;
                    if (m.emp_name && m.emp_name.toLowerCase() === byLower) return true;
                    if (byLower === 'admin' && (m.role === 'master_admin' || m.role === 'admin' || m.module_access?.is_master_admin || m.emp_name?.toLowerCase().includes('admin'))) return true;
                    return false;
                  });

                  if (matched) {
                    if (matched.emp_name && matched.emp_id) {
                      displayName = `${matched.emp_name} - ${matched.emp_id}`;
                    } else if (matched.emp_name) {
                      displayName = matched.emp_name;
                    } else if (matched.emp_id) {
                      displayName = `${displayName} - ${matched.emp_id}`;
                    }
                  }
                }
              }

              return (
                <div className="flex flex-col items-start gap-1">
                  {displayName && (
                    <span
                      className="max-w-full font-semibold text-[11.5px] text-ink whitespace-normal [overflow-wrap:anywhere] leading-tight"
                      title={displayName}
                    >
                      {displayName}
                    </span>
                  )}
                  {formattedDate && (
                    <span className="text-[11px] text-muted tabular-nums leading-tight">
                      {formattedDate}
                    </span>
                  )}
                </div>
              );
            })()}
          </td>
        );

      case 'update_details':
        return (
          <td key="update_details" className="px-2.5 py-1.5 text-[12px] whitespace-normal break-words leading-snug align-top">
            {(() => {
              const details = u.last_update_details || u.module_access?.last_update_details || (u.status_remarks ? `${u.emp_status}: ${u.status_remarks}` : '') || '';
              if (!details) return <span className="text-muted">—</span>;
              return (
                <div
                  title={details}
                  className="whitespace-normal break-words text-muted leading-snug"
                >
                  {details}
                </div>
              );
            })()}
          </td>
        );

      case 'actions':
        return (
          <td key="actions" className="px-2 py-1.5 text-center align-middle">
            <div className="flex flex-wrap items-center justify-center gap-1 max-w-full">
              {/* Permissions */}
              <HoverIconButton
                icon={Shield}
                label="Permissions Matrix"
                bg="rgba(124, 58, 237, 0.11)"
                hoverBg="rgba(124, 58, 237, 0.20)"
                color="#7c3aed"
                borderColor="rgba(124, 58, 237, 0.28)"
                onClick={() => onManagePermissions(u)}
              />

              {/* View Chat - Rendered only when tenant has Chatbot entitled */}
              {hasChatbot && (
                <HoverIconButton
                  icon={MessageSquare}
                  label="View Chat"
                  bg="rgba(16, 185, 129, 0.12)"
                  hoverBg="rgba(16, 185, 129, 0.22)"
                  color="#059669"
                  borderColor="rgba(16, 185, 129, 0.28)"
                  onClick={() => onViewChat(u)}
                />
              )}

              {/* Edit */}
              <HoverIconButton
                icon={Pencil}
                label="Edit Profile"
                bg="rgba(37, 99, 235, 0.10)"
                hoverBg="rgba(37, 99, 235, 0.18)"
                color="#2563eb"
                borderColor="rgba(37, 99, 235, 0.28)"
                onClick={() => onEditUser(u)}
              />

              {/* Reset Password (Direct) */}
              <HoverIconButton
                icon={Key}
                label="Reset Password"
                bg="rgba(217, 119, 6, 0.11)"
                hoverBg="rgba(217, 119, 6, 0.20)"
                color="#d97706"
                borderColor="rgba(217, 119, 6, 0.28)"
                onClick={() => onResetPassword(u)}
              />

              {/* Send Reset Email */}
              <HoverIconButton
                icon={Send}
                label="Send Reset Email"
                bg="rgba(79, 70, 229, 0.11)"
                hoverBg="rgba(79, 70, 229, 0.20)"
                color="#4f46e5"
                borderColor="rgba(79, 70, 229, 0.28)"
                onClick={() => onSendResetEmail(u)}
              />

              {/* Impersonate */}
              <HoverIconButton
                icon={LogIn}
                label="Login as User"
                bg="rgba(8, 145, 178, 0.11)"
                hoverBg="rgba(8, 145, 178, 0.20)"
                color="#0891b2"
                borderColor="rgba(8, 145, 178, 0.28)"
                onClick={() => onImpersonate(u)}
              />

              {/* Trash or Restore */}
              {isTrash ? (
                <>
                  <HoverIconButton
                    icon={RotateCcw}
                    label="Restore User"
                    bg="rgba(16, 185, 129, 0.12)"
                    hoverBg="rgba(16, 185, 129, 0.22)"
                    color="#059669"
                    borderColor="rgba(16, 185, 129, 0.28)"
                    onClick={() => onRestoreFromTrash(u)}
                  />
                  <HoverIconButton
                    icon={Trash2}
                    label="Delete Permanently"
                    bg="rgba(220, 38, 38, 0.11)"
                    hoverBg="rgba(220, 38, 38, 0.20)"
                    color="#dc2626"
                    borderColor="rgba(220, 38, 38, 0.28)"
                    onClick={() => onHardDelete(u)}
                  />
                </>
              ) : (
                <HoverIconButton
                  icon={Trash2}
                  label="Move to Trash"
                  bg="rgba(220, 38, 38, 0.10)"
                  hoverBg="rgba(220, 38, 38, 0.18)"
                  color="#dc2626"
                  borderColor="rgba(220, 38, 38, 0.26)"
                  onClick={() => onMoveToTrash(u)}
                />
              )}
            </div>
          </td>
        );

      default:
        return null;
    }
  };

  const Metric = mobile ? CompactMetric : ExecutiveKpiCard;
  const [expandedUser, setExpandedUser] = useState(null);
  const renderMobileRow = (user, index) => {
    const key = user.user_id || user.emp_id || user.email || index;
    const expanded = expandedUser === key;
    const info = attendanceRows.get(user) || {};
    const status = getEmploymentStatus(user);
    const badge = getStatusBadgeStyle(status);
    const isMaster = isMasterAdmin(user);
    const rawName = String(user.emp_name || user.email || 'Unnamed Employee').trim();
    const codeStr = String(user.emp_id || '').trim();
    const displayName = codeStr
      ? rawName.replace(new RegExp(`\\s*[-–—]\\s*${codeStr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`), '').trim() || rawName
      : rawName;
    const cleanWords = displayName.replace(/[^a-zA-Z0-9\s]/g, '').trim().split(/\s+/).filter(Boolean);
    const initials = (
      cleanWords.length >= 2
        ? cleanWords[0][0] + cleanWords[1][0]
        : (cleanWords[0]?.slice(0, 2) || 'U')
    ).toUpperCase();
    const showCol = (colKey) => visibleColumns.includes(colKey);
    const summaryBits = [
      showCol('dept_role') ? (user.emp_sub_department || user.emp_department) : '',
      showCol('location') ? info.workingLabel : '',
      showCol('attendance_policy') ? info.gps : ''
    ].filter(Boolean);
    const updatedIso = user.last_updated_at || user.module_access?.last_updated_at || user.updated_at;
    const updatedBy = user.last_updated_by || user.module_access?.last_updated_by || user.module_access?.updated_by;
    const updatedDetails = user.last_update_details || user.module_access?.last_update_details || (user.status_remarks ? `${user.emp_status}: ${user.status_remarks}` : '') || '';

    const rowName = showCol('user_employee') ? displayName : 'Employee ' + ((currentPage - 1) * rowsPerPage + index + 1);
    const isTrash = (user.emp_status || '').toLowerCase() === 'trash';

    return (
      <li key={key} data-hud-user-card="" data-expanded={expanded ? 'true' : 'false'} className="min-w-0 border-0 border-b border-solid border-line last:border-0">
        <button type="button" data-flat="true" data-hud-row-toggle="" aria-expanded={expanded}
          onClick={() => setExpandedUser(expanded ? null : key)}
          className={`flex w-full min-w-0 items-center gap-2.5 border-0 px-3 py-2.5 text-left cursor-pointer ${expanded ? 'bg-accent/5' : 'bg-transparent hover:bg-raised'}`}>
          <span aria-hidden data-hud-avatar="" data-status={status.toLowerCase()} className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 text-xs font-semibold ${
            isMaster ? 'bg-red-500/12 text-red-700 dark:text-red-300' : 'bg-accent/10 text-accent'
          }`}>
            {initials}
          </span>
          <span className="flex-1 min-w-0 leading-tight">
            <span className="flex items-center gap-1.5 min-w-0">
              <span className={`text-[14px] font-semibold text-ink ${expanded ? '[overflow-wrap:anywhere]' : 'truncate'}`}>{rowName}</span>
              {isMaster && <Crown size={13} aria-label="Master admin" className="shrink-0 text-amber-600" />}
            </span>
            <span className={`mt-1 block text-[12px] text-muted empty:hidden ${expanded ? '[overflow-wrap:anywhere]' : 'truncate'}`}>
              {[showCol('user_employee') && codeStr, ...summaryBits].filter(Boolean).join(' · ')}
            </span>
          </span>
          {showCol('status') && (
            <span data-hud-status-pill="" className="shrink-0 rounded-full px-2 py-1 text-[11.5px] font-semibold whitespace-nowrap"
              style={{ backgroundColor: badge.bg, color: badge.color, borderColor: badge.border }}>{status}</span>
          )}
          <ChevronRight size={16} aria-hidden className={`shrink-0 text-muted transition-transform ${expanded ? 'rotate-90' : ''}`} />
        </button>

        {expanded && (
          <div data-hud-expanded="" className="bg-accent/5 px-3 pb-3 flex flex-col gap-3 text-[13px]">
            {/* Contact (clickable email + phone) */}
            {showCol('user_employee') && (user.email || user.emp_mobile) && (
              <div data-hud-contact="" className="flex flex-wrap items-center gap-x-4 gap-y-0 text-[13px] text-muted">
                {user.email && (
                  <a href={`mailto:${user.email}`} className="inline-flex min-h-9 items-center gap-1.5 min-w-0 max-w-full text-ink/90 no-underline">
                    <Mail size={14} className="shrink-0 text-accent" />
                    <span className="[overflow-wrap:anywhere]">{user.email}</span>
                  </a>
                )}
                {user.emp_mobile && (
                  <a href={`tel:${user.emp_mobile}`} className="inline-flex min-h-9 items-center gap-1.5 text-ink/90 tabular-nums no-underline shrink-0">
                    <Phone size={14} className="shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <span>{user.emp_mobile}</span>
                  </a>
                )}
              </div>
            )}

            {/* Compact 2-column org & policy details (no duplicate name/site header) */}
            <div data-hud-subgrid="" className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-[13px] leading-snug [overflow-wrap:anywhere] empty:hidden">
              {showCol('dept_role') && (
                <div data-hud-subcard="" className="min-w-0">
                  <div className="text-[11px] font-semibold text-muted mb-0.5">Department & role</div>
                  <div className="font-semibold text-ink">{user.emp_department || 'General'}</div>
                  <div className="text-muted">
                    {[user.emp_sub_department, user.emp_designation || 'Staff'].filter(Boolean).join(' · ')}
                  </div>
                </div>
              )}
              {showCol('location') && (
                <div data-hud-subcard="" className="min-w-0">
                  <div className="text-[11px] font-semibold text-muted mb-0.5">Sites</div>
                  <div className="font-medium text-ink">Work: {info.workingLabel || '—'}</div>
                  <div className="text-muted">Join: {info.joiningLabel || '—'}</div>
                </div>
              )}
              {showCol('reporting') && (
                <div data-hud-subcard="" className="min-w-0">
                  <div className="text-[11px] font-semibold text-muted mb-0.5">Reporting</div>
                  <div className="text-ink">Mgr: <strong>{user.primary_reporting_person || 'None'}</strong></div>
                  <div className="text-muted">HOD: <strong className="text-ink/90">{user.hod_person || 'None'}</strong></div>
                </div>
              )}
              {showCol('attendance_policy') && (
                <div data-hud-subcard="" className="min-w-0">
                  <div className="text-[11px] font-semibold text-muted mb-0.5">Policy</div>
                  <div className="font-semibold text-ink">{info.gps || '—'}</div>
                  <div className="text-muted">{[info.workingMode, info.boundary].filter(Boolean).join(' · ') || '—'}</div>
                </div>
              )}
            </div>

            {(showCol('status') || showCol('approval_status') || showCol('role')) && (
              <div data-hud-controls="" className="grid grid-cols-2 @min-[420px]:grid-cols-3 gap-2 items-start text-[11px] font-semibold text-muted
                [&_select]:max-w-none! [&_select]:w-full! [&_select]:min-h-11! [&_select]:px-2! [&_select]:text-[13px]!
                [&_button]:min-h-11! [&_button]:w-full [&_button]:justify-center [&_button]:text-[12px]! [&_button]:rounded-lg!">
                {showCol('status') && (
                  <div className="min-w-0">
                    <div className="mb-1">Status</div>
                    {renderUserCell(user, 'status', index)?.props.children}
                  </div>
                )}
                {showCol('approval_status') && (
                  <div className="min-w-0">
                    <div className="mb-1">Approval</div>
                    {renderUserCell(user, 'approval_status', index)?.props.children}
                  </div>
                )}
                {showCol('role') && (
                  <div className={`min-w-0 ${showCol('status') && showCol('approval_status') ? 'col-span-2 @min-[420px]:col-span-1' : ''}`}>
                    <div className="mb-1">Role</div>
                    {renderUserCell(user, 'role', index)?.props.children}
                  </div>
                )}
              </div>
            )}

            {showCol('actions') && (
              <EmployeeActions name={rowName}
                primary={[
                  { label: 'Edit', Icon: Pencil, onClick: () => onEditUser(user) },
                  { label: 'Access', Icon: Shield, onClick: () => onManagePermissions(user) },
                  ...(hasChatbot ? [{ label: 'Chat', Icon: MessageSquare, onClick: () => onViewChat(user) }] : [])
                ]}
                secondary={[
                  { label: 'Reset password', Icon: Key, onClick: () => onResetPassword(user) },
                  { label: 'Send reset email', Icon: Send, onClick: () => onSendResetEmail(user) },
                  { label: 'Log in as user', Icon: LogIn, onClick: () => onImpersonate(user) },
                  ...(isTrash
                    ? [
                        { label: 'Restore', Icon: RotateCcw, onClick: () => onRestoreFromTrash(user) },
                        { label: 'Delete permanently', Icon: Trash2, danger: true, onClick: () => onHardDelete(user) }
                      ]
                    : [{ label: 'Move to trash', Icon: Trash2, danger: true, onClick: () => onMoveToTrash(user) }])
                ]}
              />
            )}

            {(showCol('last_updated_by') || showCol('update_details')) && (updatedBy || updatedIso || updatedDetails) && (
              <div data-hud-log="" className="text-[12px] text-muted leading-snug pt-1 border-t border-dashed border-line tabular-nums">
                {updatedBy && <span>Updated by <strong className="text-ink/80">{updatedBy}</strong></span>}
                {updatedIso && <span>{updatedBy ? ' · ' : 'Updated '}{formatISTDateTime(updatedIso)}</span>}
                {updatedDetails && <div className="[overflow-wrap:anywhere] opacity-85">{updatedDetails}</div>}
              </div>
            )}
          </div>
        )}
      </li>
    );
  };

  const activeRate = kpiSummary.total > 0 ? Math.round((kpiSummary.active / kpiSummary.total) * 100) : 0;

  return (
    <div className={`flex flex-col w-full min-w-0 ${mobile ? 'gap-1.5' : 'gap-2.5'}`}>
      <div data-hud-kpi-grid="" className={mobile
        ? 'grid grid-cols-[1fr_1fr_1.15fr_1.65fr] overflow-hidden rounded-xl border border-solid border-line bg-surface'
        : 'grid grid-cols-2 lg:grid-cols-4 gap-2'}>
        <Metric
          data-flat="true"
          label="Total Workforce"
          value={kpiSummary.total}
          valueSuffix="Members"
          icon={Users}
          tone="indigo"
          active={selectedStatusTab === 'All' && approvalQuickFilter === 'all'}
          onClick={() => {
            setSelectedStatusTab('All');
            setApprovalQuickFilter('all');
            setCurrentPage(1);
          }}
        />

        <Metric
          data-flat="true"
          label="Active Staff"
          value={kpiSummary.active}
          valueSuffix={`${activeRate}%`}
          icon={UserCheck}
          tone="emerald"
          active={selectedStatusTab === 'Active'}
          onClick={() => {
            setSelectedStatusTab(selectedStatusTab === 'Active' ? 'All' : 'Active');
            setApprovalQuickFilter('all');
            setCurrentPage(1);
          }}
        />

        <Metric
          data-flat="true"
          label="Pending Approval"
          value={kpiSummary.pendingApproval}
          sub="Across all employment statuses"
          icon={Clock}
          tone="amber"
          active={approvalQuickFilter === 'pending'}
          onClick={() => {
            setSelectedStatusTab('All');
            setApprovalQuickFilter(prev => prev === 'pending' ? 'all' : 'pending');
            setCurrentPage(1);
          }}
        />

        <Metric
          data-flat="true"
          label="Inactive / Hold / Other"
          value={kpiSummary.nonActive}
          sub="All non-active staff"
          icon={UserMinus}
          tone="rose"
          active={selectedStatusTab === 'nonActive'}
          onClick={() => {
            setSelectedStatusTab(selectedStatusTab === 'nonActive' ? 'All' : 'nonActive');
            setApprovalQuickFilter('all');
            setCurrentPage(1);
          }}
        />
      </div>

      {/* Unified Compact 2-Tier Command Deck (Responsive Single-Line Controls) */}
      <div data-hud-command-deck="" className={mobile ? 'rounded-xl bg-surface overflow-visible' : 'crm-saas-card overflow-visible'}>
        {/* Row 1: Search + Branch / Dept / Sub-Dept + Icon Filter & Columns + Import / Export / Add User */}
        <UniversalFilterBar
          variant="embedded"
          className="max-md:[&>div:first-child]:p-1.5! max-md:[&>div:first-child]:border-0! max-md:[&>div:first-child>button]:min-h-11 max-md:[&>div:first-child>button]:min-w-11 max-md:[&_input[type=search]]:min-h-11"
          searchValue={searchQuery}
          onSearchChange={(val) => {
            setSearchQuery(val);
            setCurrentPage(1);
          }}
          searchPlaceholder={mobile ? 'Search users' : 'Search name, code, email, mobile...'}
          searchAriaLabel="Search users"
          filters={
            <>
              <div className="w-full sm:w-[165px] min-w-0">
                <UniversalBranchSelect
                  mode="filter"
                  valueField="name"
                  compact
                  value={selectedBranch}
                  onChange={val => {
                    setSelectedBranch(val);
                    setCurrentPage(1);
                  }}
                  branches={branchOptions.map(b => ({ name: b.name, count: b.count }))}
                  allValue="All"
                  allLabel="All Branches"
                  title="FILTER BY BRANCH"
                  portalZIndex={110050}
                />
              </div>

              <select
                value={selectedDepartment}
                onChange={e => handleDepartmentChange(e.target.value)}
                aria-label="Filter by Department"
                title="Filter by Department"
                className={`${UFB_SELECT_CLASS} w-full sm:w-auto sm:max-w-[165px] min-w-0 font-semibold ${
                  selectedDepartment !== 'All'
                    ? 'border-accent bg-accent/10 text-accent'
                    : ''
                }`}
              >
                <option value="All">All Departments</option>
                {departments.map(d => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>

              <select
                value={selectedSubDepartment}
                onChange={e => {
                  setSelectedSubDepartment(e.target.value);
                  setCurrentPage(1);
                }}
                aria-label="Filter by Sub-Department"
                title="Filter by Sub-Department"
                className={`${UFB_SELECT_CLASS} w-full sm:w-auto sm:max-w-[165px] min-w-0 font-semibold ${
                  selectedSubDepartment !== 'All'
                    ? 'border-accent bg-accent/10 text-accent'
                    : ''
                }`}
              >
                <option value="All">All Sub-Depts</option>
                {availableSubDepartments.map(sd => (
                  <option key={sd} value={sd}>{sd}</option>
                ))}
              </select>
            </>
          }
          activeFilterCount={
            (selectedBranch !== 'All' ? 1 : 0) +
            (selectedDepartment !== 'All' ? 1 : 0) +
            (selectedSubDepartment !== 'All' ? 1 : 0) +
            activeRuleCount
          }
          onReset={() => {
            setSearchQuery('');
            setSelectedBranch('All');
            handleDepartmentChange('All');
            setSelectedSubDepartment('All');
            setFilterRules({});
            setCurrentPage(1);
          }}
          actions={
            <>
              {/* 1. Icon-only Advance Multi-Column Filter */}
              <button
                type="button"
                data-flat="true"
                onClick={() => { setShowFilterModal(!showFilterModal); setShowColumnModal(false); }}
                aria-label="Advanced Multi-Column Filter"
                title="Advanced Multi-Column Filter (AND / OR)"
                className={`h-9 w-9 rounded-lg border border-solid cursor-pointer inline-flex items-center justify-center relative shrink-0 transition ${
                  showFilterModal
                    ? 'border-accent bg-accent text-[var(--crm-theme-on-accent,#ffffff)] shadow-xs'
                    : activeRuleCount > 0
                    ? 'border-accent bg-accent/12 text-accent'
                    : 'border-line bg-canvas/70 text-ink hover:border-line-strong hover:bg-canvas'
                }`}
              >
                <Filter size={15} />
                {activeRuleCount > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 inline-flex items-center justify-center rounded-full bg-accent text-[var(--crm-theme-on-accent,#ffffff)] text-[9.5px] font-bold min-w-[16px] h-[16px] px-1 shadow-xs tabular-nums">
                    {activeRuleCount}
                  </span>
                )}
              </button>

              {/* 2. Icon-only Column Visibility & Order */}
              <button
                type="button"
                data-flat="true"
                onClick={() => { setShowColumnModal(!showColumnModal); setShowFilterModal(false); }}
                aria-label="Column Visibility and Order"
                title="Column Visibility & Order"
                className={`h-9 w-9 rounded-lg border border-solid cursor-pointer inline-flex items-center justify-center shrink-0 transition ${
                  showColumnModal
                    ? 'border-accent bg-accent text-[var(--crm-theme-on-accent,#ffffff)] shadow-xs'
                    : 'border-line bg-canvas/70 text-ink hover:border-line-strong hover:bg-canvas'
                }`}
              >
                <Columns3 size={15} />
              </button>

              {/* 3. Import */}
              <ImportActionButton
                onClick={onOpenBulkImport}
                label="Import"
                size="sm"
              />

              {/* 4. Export */}
              <ExportSplitButton
                onExportExcel={onExportExcel}
                onExportCsv={onExportCSV}
                filteredCount={filteredUsers.length}
                label="Export"
                size="sm"
              />

              <SubscriptionEntry role={billingRole} access={billingAccess} section="users">Manage licences</SubscriptionEntry>
            </>
          }
          mobileMoreItems={[
            {
              key: 'advanced_filters',
              label: 'Advanced Filters',
              icon: Filter,
              badge: activeRuleCount > 0 ? activeRuleCount : null,
              onClick: () => { setShowFilterModal(true); setShowColumnModal(false); },
            },
            {
              key: 'columns',
              label: 'Columns',
              icon: Columns3,
              onClick: () => { setShowColumnModal(true); setShowFilterModal(false); },
            },
            ...(canImport && onOpenBulkImport ? [{ key: 'import_csv', label: 'Import', icon: Upload, onClick: onOpenBulkImport }] : []),
            ...(canExport && (onExportExcel || onExportCSV) ? [{ key: 'export_csv', label: 'Export', icon: Download, onClick: onExportExcel || onExportCSV }] : []),
          ]}
          primaryAction={{
            label: 'Add User',
            mobileLabel: 'Add',
            icon: Plus,
            onClick: onAddUser,
          }}
          modals={
            <>
              {showFilterModal && (
                <div className="flex justify-end px-3">
                  <div className="relative">
                    <ErrorBoundary fallback={null}>
                      <MultiColumnFilterModal
                        isOpen={showFilterModal}
                        onClose={() => setShowFilterModal(false)}
                        columns={USER_FILTER_COLUMNS}
                        filterRules={filterRules}
                        conditionType={filterConditionType}
                        onApply={(newRules, newCond) => {
                          setFilterRules(newRules);
                          setFilterConditionType(newCond);
                          setCurrentPage(1);
                        }}
                        onResetAll={() => {
                          setFilterRules({});
                          setCurrentPage(1);
                        }}
                        getUniqueValues={getFilterUniqueValues}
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
                        columns={ALL_USER_MANAGE_COLUMNS}
                        visibleColumns={visibleColumns}
                        onApply={handleApplyColumnSettings}
                        onReset={handleResetColumnSettings}
                      />
                    </ErrorBoundary>
                  </div>
                </div>
              )}
            </>
          }
        />

        {/* Row 2: Compact Status Filter Strip */}
        <div data-hud-chips="" className={mobile
          ? 'flex min-w-0 items-center gap-1.5 px-1.5 pb-1.5'
          : 'px-2.5 py-1.5 md:px-3 bg-canvas/40 flex flex-nowrap md:flex-wrap items-center justify-between gap-1.5 rounded-b-2xl'}>
          <StatusFilters mobile={mobile} selected={selectedStatusTab}>
            {[
              { id: 'All', label: 'All', dotClass: 'bg-accent' },
              { id: 'Active', label: 'Active', dotClass: 'bg-emerald-500' },
              { id: 'InActive', label: 'Inactive', dotClass: 'bg-red-500' },
              { id: 'Hold', label: 'On Hold', dotClass: 'bg-amber-500' },
              { id: 'Resigned', label: 'Resigned', dotClass: 'bg-violet-500' },
              { id: 'Terminated', label: 'Terminated', dotClass: 'bg-red-600' },
              { id: 'Draft', label: 'Draft', dotClass: 'bg-slate-400' },
              { id: 'Trash', label: 'Trash', dotClass: 'bg-slate-600' }
            ].map(st => {
              const isSelected = selectedStatusTab === st.id;
              const count = statusCounts[st.id] || 0;
              return (
                <button
                  key={st.id}
                  type="button"
                  aria-pressed={isSelected}
                  data-flat="true"
                  data-hud-chip=""
                  data-hud-chip-tone={st.id.toLowerCase()}
                  onClick={() => {
                    setSelectedStatusTab(st.id);
                    setCurrentPage(1);
                  }}
                  className={`${mobile ? 'min-h-10' : ''} inline-flex items-center gap-1.5 rounded-full border border-solid px-2.5 py-0.5 text-[12px] md:text-[11.5px] font-semibold cursor-pointer transition whitespace-nowrap shrink-0 ${
                    isSelected
                      ? 'border-accent bg-accent text-[var(--crm-theme-on-accent,#ffffff)] shadow-xs'
                      : 'border-line bg-surface text-ink hover:border-line-strong'
                  }`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${isSelected ? 'bg-white' : st.dotClass}`} />
                  <span>{st.label}</span>
                  <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                    isSelected
                      ? 'bg-white/25 text-white'
                      : 'bg-canvas text-muted'
                  }`}>
                    {count}
                  </span>
                </button>
              );
            })}

            {approvalQuickFilter === 'pending' && (
              <span className="inline-flex items-center gap-1 rounded-full border border-solid border-amber-500/30 bg-amber-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300 shrink-0 whitespace-nowrap">
                <Clock size={11} />
                <span>Pending Approval Only</span>
                <button
                  type="button"
                  data-flat="true"
                  onClick={() => setApprovalQuickFilter('all')}
                  aria-label="Clear pending approval filter"
                  className="ml-0.5 bg-transparent border-0 p-0 text-amber-700 dark:text-amber-300 hover:opacity-75 cursor-pointer flex items-center"
                >
                  <X size={11} />
                </button>
              </span>
            )}
          </StatusFilters>

          <div className="flex items-center gap-1.5 shrink-0 md:pl-0 md:border-l-0">
            <SubscriptionEntry role={billingRole} access={billingAccess} section="users" dataFlat
              className="md:hidden shrink-0 min-h-10 px-2 text-xs font-semibold rounded-lg border border-solid border-line bg-surface text-ink cursor-pointer">
              Licences
            </SubscriptionEntry>
            {hasActiveFilters && (
              <button
                type="button"
                data-flat="true"
                onClick={handleClearAllFilters}
                aria-label="Reset filters"
                className={mobile ? 'w-10 h-10 inline-flex items-center justify-center border-0 rounded-lg bg-raised text-accent cursor-pointer' : 'inline-flex items-center gap-1 rounded-lg border border-dashed border-red-500/50 bg-red-500/12 px-2.5 py-1 text-[11.5px] font-semibold text-red-700 dark:text-red-300 hover:bg-red-500/20 cursor-pointer transition shrink-0'}
                title="Reset Search, Department, Sub-Department, and Multi-Column Filters"
              >
                <RotateCcw size={mobile ? 16 : 12} />
                {!mobile && <span>Reset Filters</span>}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Users Data Table / Tiles */}
      <div ref={tableCardRef} data-hud-table-shell="" className="crm-saas-card flex min-w-0 flex-col overflow-hidden">
        <div className="min-h-0 min-w-0 overflow-auto [container-type:inline-size]">
          {mobile && tableView === 'tiles' && paginatedUsers.length > 0 ? (
            <ul data-hud-user-list="" aria-label="Employees" className="m-0 list-none p-0">
              {paginatedUsers.map(renderMobileRow)}
            </ul>
          ) : (
          <MobileTableView id="UserManagement/tabs/UserManageTab-1" view={tableView} hideToggle={true}>
            <table
              data-column-resize-managed="true"
              className="text-left text-[12.8px]"
              style={{
                tableLayout: 'fixed',
                width: '100%',
                borderCollapse: 'collapse',
                '--user-extra-width': `max(0px, 100cqw - ${defaultTableWidth}px)`,
                minWidth: totalGrowth
                  ? `max(${tableMinWidth}px, calc(${tableMinWidth - lastReserve}px + var(--user-extra-width)))`
                  : tableMinWidth
              }}
            >
              <thead>
                <tr className="sticky top-0 z-[2] bg-[var(--table-header-bg,var(--th-bg,#f1f5f9))] border-b border-solid border-line text-muted text-[11.5px] uppercase tracking-wider">
                  {orderedVisibleColumns.map(renderUserHeaderCell)}
                </tr>
              </thead>
              <tbody>
                {paginatedUsers.length === 0 ? (
                  <tr>
                    <td colSpan={orderedVisibleColumns.length || 8} className="px-4 py-12 text-center text-muted">
                      <div className="flex flex-col items-center gap-2">
                        <div className="w-11 h-11 rounded-xl bg-canvas border border-solid border-line flex items-center justify-center text-muted">
                          <Users size={22} />
                        </div>
                        <span className="font-semibold text-[13.5px] text-ink">No users found</span>
                        <span className="text-[12px] text-muted">Try clearing active filters or search query</span>
                      </div>
                    </td>
                  </tr>
                ) : (
                  paginatedUsers.map((u, idx) => (
                    <tr
                      key={u.user_id || idx}
                      className={`border-b border-solid border-line transition-colors ${
                        idx % 2 === 0
                          ? 'bg-[var(--table-row-odd,var(--bg-surface))]'
                          : 'bg-[var(--table-row-even,var(--bg-primary))]'
                      }`}
                    >
                      {orderedVisibleColumns.map(col => renderUserCell(u, col.key, idx))}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </MobileTableView>
          )}
        </div>

        {/* Unified Standard Bottom Page Navigation */}
        <div className="shrink-0">
          <StandardTablePagination
            className="max-md:flex-row! max-md:justify-between! max-md:p-1.5! max-md:gap-1! max-md:[&>div:first-child]:flex-auto max-md:[&>div:first-child]:w-auto! max-md:[&>div:last-child]:mx-auto max-md:[&_button]:min-h-10 max-md:[&_select]:min-h-10"
            currentPage={currentPage}
            totalRecords={totalRows}
            pageSize={rowsPerPage}
            onPageChange={setCurrentPage}
            onPageSizeChange={setRowsPerPage}
          />
        </div>
      </div>
    </div>
  );
}
