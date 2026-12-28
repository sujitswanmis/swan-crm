'use client';
import SubscriptionEntry from '@/components/SaaS/SubscriptionEntry';

import MobileTableView, { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import UniversalFilterBar, { UFB_SELECT_CLASS, UFB_BTN_CLASS } from '@/components/common/UniversalFilterBar';
import React, { useState, useMemo } from 'react';
import { 
  Search, Plus, Download, Upload, Filter, User, Shield, Key, Pencil, 
  Trash2, RotateCcw, LogIn, ChevronLeft, ChevronRight, CheckSquare, Square, 
  MoreVertical, RefreshCw, AlertCircle, Users, Building, Mail, Phone, MapPin,
  MessageSquare, Send, Settings, CheckCircle2, Clock, XCircle, Crown,
  UserCheck, UserMinus, X, Columns3
} from 'lucide-react';
import { expandCompanyAliases, matchesCompanyToken } from '@/utils/branchAccess';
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

const DEFAULT_USER_MANAGE_COL_WIDTHS = {
  user_employee: 210,
  dept_role: 140,
  location: 110,
  reporting: 130,
  status: 115,
  approval_status: 115,
  role: 165,
  last_updated: 130,
  last_updated_by: 145,
  update_details: 220,
  actions: 140
};

const USER_MANAGE_COL_MIN_WIDTHS = {
  user_employee: 150,
  dept_role: 100,
  location: 80,
  reporting: 100,
  status: 80,
  approval_status: 85,
  role: 130,
  last_updated: 90,
  last_updated_by: 90,
  update_details: 120,
  actions: 90
};

const ALL_USER_MANAGE_COLUMNS = [
  { key: 'user_employee', label: 'User / Employee' },
  { key: 'dept_role', label: 'Department & Designation' },
  { key: 'location', label: 'Location' },
  { key: 'reporting', label: 'Reporting Structure' },
  { key: 'status', label: 'Status' },
  { key: 'approval_status', label: 'Approval Status' },
  { key: 'role', label: 'Role' },
  { key: 'last_updated', label: 'Last Updated' },
  { key: 'last_updated_by', label: 'Updated By' },
  { key: 'update_details', label: 'Update Details' },
  { key: 'actions', label: 'Actions' }
];

const DEFAULT_VISIBLE_COLUMNS = [
  'user_employee', 'dept_role', 'location', 'reporting', 'status', 'approval_status', 'role', 'last_updated', 'last_updated_by', 'update_details', 'actions'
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
  onOpenBulkImport = () => {},
  onExportCSV = () => {},
  hasChatbot = false
}) {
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
  const [tableView, setTableView] = useTableViewPreference('UserManagement/tabs/UserManageTab-1');

  // Modal toggles for Column Filter and Advanced Multi-Column Filter
  const [showColumnModal, setShowColumnModal] = useState(false);
  const [showFilterModal, setShowFilterModal] = useState(false);

  // Column visibility state
  const [visibleColumns, setVisibleColumns] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('user_mgmt_tab_column_visibility_v1');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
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
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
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
    handleMouseDown: handleUserResizeStart,
    handleTouchStart: handleUserTouchStart,
    handleDoubleClickReset: handleUserReset,
    getTableTotalWidth: getUserTotalWidth
  } = useTableColumnResize(DEFAULT_USER_MANAGE_COL_WIDTHS, 'user_mgmt_tab_col_widths_v2', USER_MANAGE_COL_MIN_WIDTHS);

  // Ordered visible columns
  const orderedVisibleColumns = useMemo(() => {
    const list = columnOrder.length ? columnOrder : ALL_USER_MANAGE_COLUMNS;
    const filtered = list.filter(c => visibleColumns.includes(c.key));
    return filtered.length > 0 ? filtered : ALL_USER_MANAGE_COLUMNS;
  }, [columnOrder, visibleColumns]);

  // Total width of visible columns
  const getVisibleTableTotalWidth = () => {
    return orderedVisibleColumns.reduce((sum, col) => {
      return sum + (userColWidths[col.key] || DEFAULT_USER_MANAGE_COL_WIDTHS[col.key] || 120);
    }, 0);
  };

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
    const counts = { All: 0, Active: 0, InActive: 0, Hold: 0, Resigned: 0, Terminated: 0, Draft: 0, Trash: 0 };
    branchScopedUsers.forEach(u => {
      counts.All++;
      const st = u.emp_status || (u.module_access?.emp_status) || 'Active';
      if (counts[st] !== undefined) {
        counts[st]++;
      }
    });
    return counts;
  }, [branchScopedUsers]);

  const kpiSummary = useMemo(() => {
    let pendingApproval = 0;
    branchScopedUsers.forEach(u => {
      const rawApproval = String(u.approval_status || u.module_access?.approval_status || '').toLowerCase().trim();
      const isApproved = rawApproval === 'approved' || u.is_approved === true || u.module_access?.is_approved === true;
      if (!isApproved && rawApproval !== 'rejected') {
        pendingApproval++;
      }
    });
    return {
      total: statusCounts.All,
      active: statusCounts.Active,
      pendingApproval,
      nonActive: statusCounts.InActive + statusCounts.Hold + statusCounts.Resigned + statusCounts.Terminated + statusCounts.Draft + statusCounts.Trash
    };
  }, [branchScopedUsers, statusCounts]);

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
        const isApproved = u.is_approved === true || u.is_approved === 'true' || u.module_access?.is_approved === true;
        v = isApproved ? 'Approved' : 'Pending';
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
        const st = u.emp_status || (u.module_access?.emp_status) || 'Active';
        return st.toLowerCase() === selectedStatusTab.toLowerCase();
      });
    }

    // 1b. Quick KPI Approval Filter
    if (approvalQuickFilter === 'pending') {
      result = result.filter(u => {
        const rawApproval = String(u.approval_status || u.module_access?.approval_status || '').toLowerCase().trim();
        const isApproved = rawApproval === 'approved' || u.is_approved === true || u.module_access?.is_approved === true;
        return !isApproved && rawApproval !== 'rejected';
      });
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
        const isApproved = u.is_approved === true || u.is_approved === 'true' || u.module_access?.is_approved === true;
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
            cellVal = isApproved ? 'approved' : 'pending';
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
  }, [branchScopedUsers, selectedStatusTab, approvalQuickFilter, selectedDepartment, selectedSubDepartment, searchQuery, filterRules, filterConditionType, roleTemplates]);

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

  // Helper to render table header cell
  const renderUserHeaderCell = (colKey) => {
    const width = `${userColWidths[colKey] || DEFAULT_USER_MANAGE_COL_WIDTHS[colKey] || 120}px`;
    const thBaseClass = 'sticky top-0 z-[2] bg-[var(--table-header-bg,var(--th-bg,#f1f5f9))]';
    const thInnerClass = 'flex items-center w-full whitespace-normal break-words leading-tight';

    switch (colKey) {
      case 'user_employee':
        return (
          <th key="user_employee" className={`${thBaseClass} px-3.5 py-2.5`} style={{ width }}>
            <div className={thInnerClass}>User / Employee</div>
            <ColumnResizer columnKey="user_employee" isResizing={isUserResizing('user_employee')} onMouseDown={(e) => handleUserResizeStart('user_employee', e)} onTouchStart={(e) => handleUserTouchStart('user_employee', e)} onDoubleClick={() => handleUserReset('user_employee')} />
          </th>
        );
      case 'dept_role':
        return (
          <th key="dept_role" className={`${thBaseClass} px-3.5 py-2.5`} style={{ width }}>
            <div className={thInnerClass}>Department &amp; Designation</div>
            <ColumnResizer columnKey="dept_role" isResizing={isUserResizing('dept_role')} onMouseDown={(e) => handleUserResizeStart('dept_role', e)} onTouchStart={(e) => handleUserTouchStart('dept_role', e)} onDoubleClick={() => handleUserReset('dept_role')} />
          </th>
        );
      case 'location':
        return (
          <th key="location" className={`${thBaseClass} px-3.5 py-2.5`} style={{ width }}>
            <div className={thInnerClass}>Location</div>
            <ColumnResizer columnKey="location" isResizing={isUserResizing('location')} onMouseDown={(e) => handleUserResizeStart('location', e)} onTouchStart={(e) => handleUserTouchStart('location', e)} onDoubleClick={() => handleUserReset('location')} />
          </th>
        );
      case 'reporting':
        return (
          <th key="reporting" className={`${thBaseClass} px-3.5 py-2.5`} style={{ width }}>
            <div className={thInnerClass}>Reporting Structure</div>
            <ColumnResizer columnKey="reporting" isResizing={isUserResizing('reporting')} onMouseDown={(e) => handleUserResizeStart('reporting', e)} onTouchStart={(e) => handleUserTouchStart('reporting', e)} onDoubleClick={() => handleUserReset('reporting')} />
          </th>
        );
      case 'status':
        return (
          <th key="status" className={`${thBaseClass} px-3 py-2.5`} style={{ width }}>
            <div className={thInnerClass}>Status</div>
            <ColumnResizer columnKey="status" isResizing={isUserResizing('status')} onMouseDown={(e) => handleUserResizeStart('status', e)} onTouchStart={(e) => handleUserTouchStart('status', e)} onDoubleClick={() => handleUserReset('status')} />
          </th>
        );
      case 'approval_status':
        return (
          <th key="approval_status" className={`${thBaseClass} px-3 py-2.5`} style={{ width }}>
            <div className={thInnerClass}>Approval Status</div>
            <ColumnResizer columnKey="approval_status" isResizing={isUserResizing('approval_status')} onMouseDown={(e) => handleUserResizeStart('approval_status', e)} onTouchStart={(e) => handleUserTouchStart('approval_status', e)} onDoubleClick={() => handleUserReset('approval_status')} />
          </th>
        );
      case 'role':
        return (
          <th key="role" className={`${thBaseClass} px-3 py-2.5`} style={{ width }}>
            <div className={thInnerClass}>Role</div>
            <ColumnResizer columnKey="role" isResizing={isUserResizing('role')} onMouseDown={(e) => handleUserResizeStart('role', e)} onTouchStart={(e) => handleUserTouchStart('role', e)} onDoubleClick={() => handleUserReset('role')} />
          </th>
        );
      case 'last_updated':
        return (
          <th key="last_updated" className={`${thBaseClass} px-3 py-2.5`} style={{ width }}>
            <div className={thInnerClass}>Last Updated</div>
            <ColumnResizer columnKey="last_updated" isResizing={isUserResizing('last_updated')} onMouseDown={(e) => handleUserResizeStart('last_updated', e)} onTouchStart={(e) => handleUserTouchStart('last_updated', e)} onDoubleClick={() => handleUserReset('last_updated')} />
          </th>
        );
      case 'last_updated_by':
        return (
          <th key="last_updated_by" className={`${thBaseClass} px-3 py-2.5`} style={{ width }}>
            <div className={thInnerClass}>Updated By</div>
            <ColumnResizer columnKey="last_updated_by" isResizing={isUserResizing('last_updated_by')} onMouseDown={(e) => handleUserResizeStart('last_updated_by', e)} onTouchStart={(e) => handleUserTouchStart('last_updated_by', e)} onDoubleClick={() => handleUserReset('last_updated_by')} />
          </th>
        );
      case 'update_details':
        return (
          <th key="update_details" className={`${thBaseClass} px-3 py-2.5`} style={{ width }}>
            <div className={thInnerClass}>Update Details</div>
            <ColumnResizer columnKey="update_details" isResizing={isUserResizing('update_details')} onMouseDown={(e) => handleUserResizeStart('update_details', e)} onTouchStart={(e) => handleUserTouchStart('update_details', e)} onDoubleClick={() => handleUserReset('update_details')} />
          </th>
        );
      case 'actions':
        return (
          <th key="actions" className={`${thBaseClass} px-3 py-2.5 text-center`} style={{ width }}>
            <div className={`${thInnerClass} justify-center`}>Actions</div>
            <ColumnResizer columnKey="actions" isResizing={isUserResizing('actions')} onMouseDown={(e) => handleUserResizeStart('actions', e)} onTouchStart={(e) => handleUserTouchStart('actions', e)} onDoubleClick={() => handleUserReset('actions')} />
          </th>
        );
      default:
        return null;
    }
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
          <td key="user_employee" className="px-3.5 py-2.5 align-top">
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
                <div className="mt-0.5 flex items-center gap-1.5 flex-wrap text-[12px] md:text-[11.5px] text-muted whitespace-normal break-all leading-snug">
                  {u.emp_id && <span className="font-mono font-semibold text-ink tabular-nums">#{u.emp_id}</span>}
                  {u.email && (
                    <span className="inline-flex items-center gap-1">
                      <Mail size={10} className="shrink-0 opacity-70" />
                      <span>{u.email}</span>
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
          <td key="dept_role" className="px-3.5 py-2.5 align-top">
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

      case 'location': {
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
          <td key="location" className="px-3.5 py-2.5 align-top">
            <div className="inline-flex items-center gap-1 text-[12px] font-medium text-ink whitespace-normal break-words leading-snug">
              <MapPin size={11} className="text-muted shrink-0" />
              <span>{u.work_location_name || u.work_location_type || 'Headquarters'}</span>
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
                  {u.company || branchLabels[0]}
                </span>
                <span className="inline-block rounded-full border border-solid border-emerald-500/25 bg-emerald-500/12 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                  +{branchLabels.length - 1} more
                </span>
              </div>
            ) : u.company ? (
              <div className="mt-0.5 text-[11px] text-muted whitespace-normal break-words leading-snug">
                {u.company}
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
          <td key="reporting" className="px-3.5 py-2.5 align-top">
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
          <td key="status" className="px-2.5 py-2.5 align-top">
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
          <td key="approval_status" className="px-2.5 py-2.5 align-top">
            {(() => {
              const rawApproval = String(u.approval_status || u.module_access?.approval_status || '').toLowerCase().trim();
              let approvalState = 'Pending';
              let pillClass = 'border-amber-500/30 bg-amber-500/12 text-amber-700 dark:text-amber-300';
              let ApprovalIcon = Clock;

              if (rawApproval === 'rejected') {
                approvalState = 'Rejected';
                pillClass = 'border-red-500/30 bg-red-500/12 text-red-700 dark:text-red-300';
                ApprovalIcon = XCircle;
              } else if (rawApproval === 'approved' || u.is_approved === true || u.module_access?.is_approved === true) {
                approvalState = 'Approved';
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
                      className="mt-1 max-w-[120px] truncate text-[10.5px] text-muted"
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
          <td key="role" className="px-2.5 py-2.5 align-middle">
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

      case 'last_updated':
        return (
          <td key="last_updated" className="px-2.5 py-3 text-[12px] text-ink whitespace-normal break-words leading-snug tabular-nums align-top">
            {(() => {
              const iso = u.last_updated_at || u.module_access?.last_updated_at || u.updated_at;
              if (!iso) return <span className="text-muted">—</span>;
              const formatted = formatISTDateTime(iso);
              const parts = formatted.split(', ');
              if (parts.length === 2) {
                return (
                  <div className="flex flex-col gap-0.5 whitespace-normal break-words leading-tight">
                    <span className="font-semibold text-ink">{parts[0]}</span>
                    <span className="text-[11.5px] text-muted">{parts[1]}</span>
                  </div>
                );
              }
              return <span className="whitespace-normal break-words">{formatted}</span>;
            })()}
          </td>
        );

      case 'last_updated_by':
        return (
          <td key="last_updated_by" className="px-2.5 py-3 text-[12px] text-ink whitespace-normal break-words leading-snug align-top">
            {(() => {
              const by = u.last_updated_by || u.module_access?.last_updated_by || u.module_access?.updated_by;
              if (!by) return <span className="text-muted">—</span>;

              let displayName = String(by).trim();

              // If not already in format "Name - EmpID"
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

              return (
                <span
                  className="inline-block px-2 py-1 rounded-md bg-raised border border-solid border-line font-semibold text-[11.5px] text-ink whitespace-normal break-words leading-tight"
                  title={displayName}
                >
                  {displayName}
                </span>
              );
            })()}
          </td>
        );

      case 'update_details':
        return (
          <td key="update_details" className="px-2.5 py-3 text-[12px] whitespace-normal break-words leading-snug align-top">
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
          <td key="actions" className="px-2 py-2 text-center align-middle">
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

  const activeRate = kpiSummary.total > 0 ? Math.round((kpiSummary.active / kpiSummary.total) * 100) : 0;

  return (
    <div className="flex flex-col gap-2.5 w-full">
      {/* Compact 4 Clickable Workforce KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        <button
          type="button"
          data-flat="true"
          onClick={() => {
            setSelectedStatusTab('All');
            setApprovalQuickFilter('all');
            setCurrentPage(1);
          }}
          className={`crm-saas-card crm-saas-card-interactive px-2.5 py-2 md:px-3 flex items-center justify-between gap-1.5 md:gap-2.5 text-left cursor-pointer ${
            selectedStatusTab === 'All' && approvalQuickFilter === 'all'
              ? '!border-accent bg-accent/5'
              : ''
          }`}
        >
          <div className="min-w-0">
            <div className="text-[11px] md:text-[10.5px] font-semibold text-muted uppercase tracking-wider truncate">Total Workforce</div>
            <div className="mt-0.5 flex items-baseline gap-1.5">
              <span className="text-lg font-extrabold text-ink tabular-nums leading-tight">{kpiSummary.total}</span>
              <span className="hidden md:inline text-[10.5px] font-semibold text-muted">Members</span>
            </div>
          </div>
          <div className="w-7 h-7 md:w-8 md:h-8 rounded-lg bg-accent/12 text-accent ring-1 ring-accent/20 flex items-center justify-center shrink-0">
            <Users size={16} />
          </div>
        </button>

        <button
          type="button"
          data-flat="true"
          onClick={() => {
            setSelectedStatusTab(selectedStatusTab === 'Active' ? 'All' : 'Active');
            setApprovalQuickFilter('all');
            setCurrentPage(1);
          }}
          className={`crm-saas-card crm-saas-card-interactive px-2.5 py-2 md:px-3 flex items-center justify-between gap-1.5 md:gap-2.5 text-left cursor-pointer ${
            selectedStatusTab === 'Active'
              ? '!border-accent bg-accent/5'
              : ''
          }`}
        >
          <div className="min-w-0">
            <div className="text-[11px] md:text-[10.5px] font-semibold text-muted uppercase tracking-wider truncate">Active Staff</div>
            <div className="mt-0.5 flex items-baseline gap-1.5">
              <span className="text-lg font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums leading-tight">{kpiSummary.active}</span>
              <span className="rounded-full bg-emerald-500/12 border border-solid border-emerald-500/25 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                {activeRate}%
              </span>
            </div>
          </div>
          <div className="w-7 h-7 md:w-8 md:h-8 rounded-lg bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-solid border-emerald-500/25 flex items-center justify-center shrink-0">
            <UserCheck size={16} />
          </div>
        </button>

        <button
          type="button"
          data-flat="true"
          onClick={() => {
            setApprovalQuickFilter(prev => prev === 'pending' ? 'all' : 'pending');
            setCurrentPage(1);
          }}
          className={`crm-saas-card crm-saas-card-interactive px-2.5 py-2 md:px-3 flex items-center justify-between gap-1.5 md:gap-2.5 text-left cursor-pointer ${
            approvalQuickFilter === 'pending'
              ? '!border-accent bg-accent/5'
              : ''
          }`}
        >
          <div className="min-w-0">
            <div className="text-[11px] md:text-[10.5px] font-semibold text-muted uppercase tracking-wider truncate">Pending Approval</div>
            <div className="mt-0.5 flex items-baseline gap-1.5">
              <span className="text-lg font-extrabold text-amber-700 dark:text-amber-300 tabular-nums leading-tight">{kpiSummary.pendingApproval}</span>
              <span className="hidden md:inline text-[10.5px] font-semibold text-muted truncate">
                {kpiSummary.pendingApproval > 0 ? 'Needs Review' : 'All Cleared'}
              </span>
            </div>
          </div>
          <div className="w-7 h-7 md:w-8 md:h-8 rounded-lg bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-solid border-amber-500/25 flex items-center justify-center shrink-0">
            <Clock size={16} />
          </div>
        </button>

        <button
          type="button"
          data-flat="true"
          onClick={() => {
            setSelectedStatusTab(selectedStatusTab === 'InActive' ? 'All' : 'InActive');
            setApprovalQuickFilter('all');
            setCurrentPage(1);
          }}
          className={`crm-saas-card crm-saas-card-interactive px-2.5 py-2 md:px-3 flex items-center justify-between gap-1.5 md:gap-2.5 text-left cursor-pointer ${
            selectedStatusTab === 'InActive'
              ? '!border-accent bg-accent/5'
              : ''
          }`}
        >
          <div className="min-w-0">
            <div className="text-[11px] md:text-[10.5px] font-semibold text-muted uppercase tracking-wider truncate">Inactive / Hold / Other</div>
            <div className="mt-0.5 flex items-baseline gap-1.5">
              <span className="text-lg font-extrabold text-red-700 dark:text-red-300 tabular-nums leading-tight">{kpiSummary.nonActive}</span>
              <span className="hidden md:inline text-[10.5px] font-semibold text-muted truncate">Archived &amp; Hold</span>
            </div>
          </div>
          <div className="w-7 h-7 md:w-8 md:h-8 rounded-lg bg-red-500/12 text-red-700 dark:text-red-300 border border-solid border-red-500/25 flex items-center justify-center shrink-0">
            <UserMinus size={16} />
          </div>
        </button>
      </div>

      {/* Unified Compact 2-Tier Command Deck (Responsive Single-Line Controls) */}
      <div className="crm-saas-card overflow-visible">
        {/* Row 1: Search + Branch / Dept / Sub-Dept + Icon Filter & Columns + Import / Export / Add User */}
        <UniversalFilterBar
          variant="embedded"
          searchValue={searchQuery}
          onSearchChange={(val) => {
            setSearchQuery(val);
            setCurrentPage(1);
          }}
          searchPlaceholder="Search name, code, email, mobile..."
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

              {/* 3. Import CSV */}
              <button
                type="button"
                data-flat="true"
                onClick={onOpenBulkImport}
                className={UFB_BTN_CLASS}
              >
                <Upload size={13} />
                <span>Import</span>
              </button>

              {/* 4. Export CSV */}
              <button
                type="button"
                data-flat="true"
                onClick={onExportCSV}
                className={UFB_BTN_CLASS}
              >
                <Download size={13} />
                <span>Export</span>
              </button>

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
            { key: 'import_csv', label: 'Import CSV', icon: Upload, onClick: onOpenBulkImport },
            { key: 'export_csv', label: 'Export CSV', icon: Download, onClick: onExportCSV },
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
        <div className="px-2.5 py-1.5 md:px-3 bg-canvas/40 flex flex-wrap items-center justify-between gap-1.5 rounded-b-2xl">
          <div className="mobile-scroll-row flex flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar md:flex-wrap items-center gap-1.5 max-w-full min-w-0">
            {[
              { id: 'All', label: 'All', dotClass: 'bg-accent' },
              { id: 'Active', label: 'Active', dotClass: 'bg-emerald-500' },
              { id: 'InActive', label: 'InActive', dotClass: 'bg-red-500' },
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
                  data-flat="true"
                  onClick={() => {
                    setSelectedStatusTab(st.id);
                    setCurrentPage(1);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-full border border-solid px-2.5 py-0.5 text-[12px] md:text-[11.5px] font-semibold cursor-pointer transition whitespace-nowrap shrink-0 ${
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
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <div className="md:hidden">
              <SubscriptionEntry role={billingRole} access={billingAccess} section="users">Manage licences</SubscriptionEntry>
            </div>
            {hasActiveFilters && (
              <button
                type="button"
                data-flat="true"
                onClick={handleClearAllFilters}
                className="inline-flex items-center gap-1 rounded-lg border border-dashed border-red-500/50 bg-red-500/12 px-2.5 py-1 text-[11.5px] font-semibold text-red-700 dark:text-red-300 hover:bg-red-500/20 cursor-pointer transition shrink-0"
                title="Reset Search, Department, Sub-Department, and Multi-Column Filters"
              >
                <RotateCcw size={12} />
                <span>Reset Filters</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Users Data Table / Tiles */}
      <div className="crm-saas-card overflow-hidden">
        <div className="overflow-x-auto max-h-[68vh]">
          <MobileTableView id="UserManagement/tabs/UserManageTab-1" view={tableView} hideToggle={true}>
            <table
              className="w-full table-fixed border-collapse text-left text-[12.8px]"
              style={{ minWidth: paginatedUsers.length > 0 ? `${getVisibleTableTotalWidth()}px` : '100%' }}
            >
              <thead>
                <tr className="sticky top-0 z-[2] bg-[var(--table-header-bg,var(--th-bg,#f1f5f9))] border-b border-solid border-line text-muted text-[11.5px] uppercase tracking-wider">
                  {orderedVisibleColumns.map(col => renderUserHeaderCell(col.key))}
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
        </div>

        {/* Unified Standard Bottom Page Navigation */}
        <StandardTablePagination
          currentPage={currentPage}
          totalRecords={totalRows}
          pageSize={rowsPerPage}
          onPageChange={setCurrentPage}
          onPageSizeChange={setRowsPerPage}
        />
      </div>
    </div>
  );
}
