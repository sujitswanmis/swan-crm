'use client';
import { PagedWorkspaceDataTable } from '@/components/common/WorkspaceDataTable';
import { useCRMPageSize } from '@/components/common/CRMDesignSystem';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Target, MapPin, Users, BarChart3, Plus, RefreshCw, Search, Upload, Download,
  CheckCircle2, AlertTriangle, Edit3, Power, Sparkles, X, FileSpreadsheet, Layers
} from 'lucide-react';
import Papa from 'papaparse';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import MobileTableView, { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import UniversalBranchSelect from '@/components/common/UniversalBranchSelect';
import UniversalFilterBar, { UFB_SELECT_CLASS, UFB_BTN_CLASS } from '@/components/common/UniversalFilterBar';
import useTableColumnResize, { ColumnResizer } from '@/utils/tableColumnResize';
import { filterVisibleSubTabs, getSubItemPermissions } from '@/utils/permissionUtils';
import { ImportActionButton, TemplateDownloadButton, useDataPowers } from '@/components/common/TableDataActions';
import { formatBranchStandard } from '@/utils/branchAccess';
import styles from './SalesTargets.module.css';
import { SalesTargetsMobileNav, SalesTargetCardList } from './SalesTargetsMobileCard';
import { getTenantBranches } from '@/app/actions/tenantBranches';
import { INDIAN_STATES, getDistrictsForState } from '@/constants/indianLocations';
import {
  getSalesTargetLocations,
  upsertSalesTargetLocation,
  toggleSalesTargetLocationStatus,
  bulkUpsertSalesTargetLocations,
  getSalesLocationAssignments,
  bulkSaveSalesLocationAssignments,
  toggleSalesLocationAssignmentStatus,
  getSalespersonAreaTargets,
  upsertSalespersonAreaTarget,
  bulkUpsertSalespersonAreaTargets,
  getSalesTargetDashboardMetrics,
  previewExistingCityBackfill,
  executeExistingCityBackfill
} from '@/app/actions/salesTargetLocations';
import {
  buildSalesTargetScopeKey,
  getSalesTargetSnapshot,
  readSalesTargetLocalDB,
  saveSalesTargetSnapshot,
  mergeDeltaRows,
  emitSalesTargetLocationsUpdated,
  queueOfflineSalesTargetAction
} from '@/utils/salesTargetLocationCache';

const ALL_SUB_TABS = [
  { id: 'dashboard', label: '🎯 Target Dashboard' },
  { id: 'locations', label: '📍 Location Name Master' },
  { id: 'assignments', label: '👥 Salesperson Area Mapping' },
  { id: 'targets', label: '📊 Area Target Planner' }
];

const DEFAULT_DASHBOARD_COLS = {
  employee: 170,
  location: 180,
  district_state: 170,
  leads: 140,
  conversions: 140,
  parties: 150,
  orders: 130,
  sales_amt: 170,
  overall: 130
};

const DEFAULT_LOC_COLS = {
  code: 120,
  name: 180,
  state: 140,
  district: 150,
  tehsil_zone: 150,
  pins: 140,
  owner: 160,
  branch: 200,
  status: 100,
  actions: 130
};

const DEFAULT_ASSIGN_COLS = {
  employee: 190,
  role: 140,
  location: 190,
  district_state: 170,
  ownership: 120,
  dates: 180,
  status: 100,
  actions: 120
};

const DEFAULT_TARGET_COLS = {
  employee: 180,
  location: 180,
  period: 130,
  leads: 110,
  conversions: 120,
  parties: 120,
  orders: 110,
  sales_amt: 150,
  actions: 110
};

function SalesTableViewport({ children }) {
  return (
    <div className="min-w-0 max-w-full overflow-auto max-h-[clamp(15rem,60dvh,46rem)]">
      {children}
    </div>
  );
}

function getISTCurrentMonth() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()).split('-');
  return `${parts[0]}-${parts[1]}`;
}

function getISTToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

function getISTFYOptions() {
  const nowParts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()).split('-');
  const yr = Number(nowParts[0]);
  const mo = Number(nowParts[1]);
  const fyStart = mo >= 4 ? yr : yr - 1;
  const list = [];
  for (let offset = -1; offset <= 1; offset++) {
    const s = fyStart + offset;
    const e = s + 1;
    list.push(`FY${String(s).slice(-2)}-${String(e).slice(-2)}`);
  }
  return list;
}

function getDefaultPeriodValue(periodType) {
  if (periodType === 'MONTH') return getISTCurrentMonth();
  const nowParts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()).split('-');
  const yr = Number(nowParts[0]);
  const mo = Number(nowParts[1]);
  const fyStart = mo >= 4 ? yr : yr - 1;
  const fyCode = `FY${String(fyStart).slice(-2)}-${String(fyStart + 1).slice(-2)}`;
  if (periodType === 'FINANCIAL_YEAR') return fyCode;
  if (periodType === 'QUARTER') {
    const q = mo >= 4 && mo <= 6 ? 1 : mo >= 7 && mo <= 9 ? 2 : mo >= 10 && mo <= 12 ? 3 : 4;
    return `${fyCode}-Q${q}`;
  }
  return `${getISTToday()}..${getISTToday()}`;
}

function ProgressBarCell({ achieved = 0, target = 0, isCurrency = false }) {
  const pct = target > 0 ? Math.min(100, Math.round((achieved / target) * 100)) : (achieved > 0 ? 100 : 0);
  const gap = Math.max(0, target - achieved);
  const color = pct >= 100 ? '#10b981' : pct >= 60 ? '#2563eb' : pct >= 30 ? '#f59e0b' : '#ef4444';
  const fmt = (n) => isCurrency ? `₹${Number(n || 0).toLocaleString('en-IN')}` : Number(n || 0).toLocaleString('en-IN');

  return (
    <div className="flex flex-col gap-[0.2rem]">
      <div className="flex justify-between text-[0.76rem] font-semibold tabular-nums">
        <span className="text-ink">{fmt(achieved)} / {fmt(target)}</span>
        <span style={{ color }}>{pct}%</span>
      </div>
      <div className="w-full h-[6px] bg-raised rounded-full overflow-hidden">
        <div style={{ width: `${pct}%`, background: color }} className="h-full rounded-full transition-[width] duration-300 ease-out" />
      </div>
      {gap > 0 && (
        <div className="text-[0.68rem] text-muted tabular-nums">
          Gap: {fmt(gap)}
        </div>
      )}
    </div>
  );
}

export default function SalesTargetLocationsModule({
  moduleAccess = {},
  userRole = '',
  userId = '',
  userName = '',
  userCompany = '',
  tenantId = null,
  adminCompanyFilter = 'All',
  teamMembers = [],
  initialSubTab = 'dashboard',
  onSubTabChange = null
}) {
  const visibleTabs = useMemo(
    () => filterVisibleSubTabs(moduleAccess, userRole, 'sales_target_locations', ALL_SUB_TABS),
    [moduleAccess, userRole]
  );

  const [selectedTab, setSelectedTab] = useState(() => {
    if (visibleTabs.some(t => t.id === initialSubTab)) return initialSubTab;
    return visibleTabs[0]?.id || 'dashboard';
  });

  const activeTab = useMemo(() => {
    if (visibleTabs.length > 0 && !visibleTabs.some(t => t.id === selectedTab)) {
      return visibleTabs[0].id;
    }
    return selectedTab;
  }, [visibleTabs, selectedTab]);
  const tableViewId = `SalesTargets-${activeTab}`;
  const [tableView, setTableView] = useTableViewPreference(tableViewId);

  const handleSelectTab = (tabId) => {
    setSelectedTab(tabId);
    setCurrentPage(1);
    if (onSubTabChange) onSubTabChange(tabId);
  };

  const tabPerms = useMemo(
    () => getSubItemPermissions(moduleAccess, userRole, 'sales_target_locations', activeTab),
    [moduleAccess, userRole, activeTab]
  );
  const { canImport } = useDataPowers({
    moduleAccess,
    userRole,
    canImportOverride: Boolean(tabPerms.add)
  });

  const effectiveTenantId = useMemo(() => {
    if (tenantId && tenantId !== 'default') return tenantId;
    const comp = String(userCompany || '').toLowerCase();
    if (comp.includes('supuja')) return '0a37b8e8-1c28-4e19-8891-951fc3f8f8af';
    if (comp.includes('testing')) return '922d3e72-6588-457f-a562-4f1bdbf10d98';
    return '00000000-0000-0000-0000-000000000001';
  }, [tenantId, userCompany]);

  const [branchOverride, setBranchOverride] = useState({ base: adminCompanyFilter, value: null });
  const branchFilter =
    branchOverride.base === adminCompanyFilter && branchOverride.value !== null
      ? branchOverride.value
      : (adminCompanyFilter || 'All');
  const setBranchFilter = (nextVal) =>
    setBranchOverride({ base: adminCompanyFilter, value: nextVal || 'All' });

  const scopeKey = useMemo(
    () => buildSalesTargetScopeKey(effectiveTenantId, branchFilter || 'All'),
    [effectiveTenantId, branchFilter]
  );

  // 0ms Initial Hydration from LocalDB snapshot
  const initialSnap = useMemo(() => getSalesTargetSnapshot(scopeKey), [scopeKey]);
  const [locations, setLocations] = useState(() => initialSnap?.locations || []);
  const [assignments, setAssignments] = useState(() => initialSnap?.assignments || []);
  const [targets, setTargets] = useState(() => initialSnap?.targets || []);
  const [dashboardRows, setDashboardRows] = useState([]);
  const [dashboardSummary, setDashboardSummary] = useState({
    totalTargetLeads: 0, totalAchievedLeads: 0,
    totalTargetConversions: 0, totalAchievedConversions: 0,
    totalTargetParties: 0, totalAchievedParties: 0,
    totalTargetOrders: 0, totalAchievedOrders: 0,
    totalTargetSales: 0, totalAchievedSales: 0
  });
  const [periodRange, setPeriodRange] = useState({ startDate: '', endDate: '' });

  const [availableBranches, setAvailableBranches] = useState([]);
  const [migrationPending, setMigrationPending] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [toast, setToast] = useState(null);

  // Filters & Pagination
  const [searchTerm, setSearchTerm] = useState('');
  const [stateFilter, setStateFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ACTIVE');
  const [periodType, setPeriodType] = useState('MONTH');
  const [periodValue, setPeriodValue] = useState(() => getISTCurrentMonth());
  const [employeeFilter, setEmployeeFilter] = useState('ALL');
  const [locationFilter, setLocationFilter] = useState('ALL');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useCRMPageSize(setCurrentPage);

  // Resizable table hooks
  const dashResize = useTableColumnResize(DEFAULT_DASHBOARD_COLS, 'stl_dash_col_widths');
  const locResize = useTableColumnResize(DEFAULT_LOC_COLS, 'stl_loc_col_widths');
  const assignResize = useTableColumnResize(DEFAULT_ASSIGN_COLS, 'stl_assign_col_widths');
  const targetResize = useTableColumnResize(DEFAULT_TARGET_COLS, 'stl_target_col_widths');
  const activeResize = { dashboard: dashResize, locations: locResize, assignments: assignResize, targets: targetResize }[activeTab];
  const { columnWidths } = activeResize;
  const tableMinWidth = activeResize.getTableTotalWidth();
  const tableStyle = { minWidth: tableMinWidth };

  // Modals
  const [showLocModal, setShowLocModal] = useState(false);
  const [locForm, setLocForm] = useState({
    id: null, location_name: '', location_code: '', state_name: '', district_name: '',
    tehsil_name: '', zone_name: '', pin_codes: '', branch_code: ''
  });

  const [showAssignModal, setShowAssignModal] = useState(false);
  const [assignForm, setAssignForm] = useState({
    id: null, location_id: '', employee_id: '', role_in_area: 'Sales Executive',
    ownership_type: 'PRIMARY', effective_from: getISTToday(), effective_to: ''
  });
  const [assignEmployeeIds, setAssignEmployeeIds] = useState([]);
  const [assignLocationIds, setAssignLocationIds] = useState([]);
  const [assignUpdateExisting, setAssignUpdateExisting] = useState(true);
  const [assignSaving, setAssignSaving] = useState(false);
  const [assignEmpSearch, setAssignEmpSearch] = useState('');
  const [assignLocSearch, setAssignLocSearch] = useState('');
  const [assignLocState, setAssignLocState] = useState('ALL');
  const [assignLocDistrict, setAssignLocDistrict] = useState('ALL');
  const [assignLocZone, setAssignLocZone] = useState('ALL');
  const [assignOnlyUnassigned, setAssignOnlyUnassigned] = useState(false);

  const [showTargetModal, setShowTargetModal] = useState(false);
  const [targetForm, setTargetForm] = useState({
    employee_id: '', location_id: '', period_type: 'MONTH', period_value: getISTCurrentMonth(),
    target_leads: 0, target_conversions: 0, target_new_parties: 0, target_orders: 0, target_sales_amount: 0, notes: ''
  });

  const [showBulkModal, setShowBulkModal] = useState(null); // null | 'locations' | 'targets'
  const [bulkRows, setBulkRows] = useState([]);
  const [bulkFileName, setBulkFileName] = useState('');
  const [bulkImporting, setBulkImporting] = useState(false);

  const [showBackfillModal, setShowBackfillModal] = useState(false);
  const [backfillPreview, setBackfillPreview] = useState(null);
  const [backfillRunning, setBackfillRunning] = useState(false);

  const notify = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 4500);
  };

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, stateFilter, statusFilter, periodType, periodValue, employeeFilter, locationFilter, pageSize]);

  useEffect(() => {
    getTenantBranches(userCompany || effectiveTenantId).then(res => {
      if (res?.branches) setAvailableBranches(res.branches.filter(b => b.is_active !== false));
    }).catch(() => {});
  }, [userCompany, effectiveTenantId]);

  const activeSalesMembers = useMemo(() => {
    return (teamMembers || []).filter(m => {
      if (!m?.emp_name) return false;
      const st = String(m.emp_status || m.status || 'Active').toLowerCase();
      if (['inactive', 'terminated', 'resigned', 'trash', 'draft'].includes(st)) return false;
      if (m.is_approved === false || m.role === 'customer') return false;
      return true;
    }).sort((a, b) => (a.emp_name || '').localeCompare(b.emp_name || ''));
  }, [teamMembers]);

  const syncAllData = useCallback(async (forceFull = false) => {
    setSyncing(true);
    try {
      const localSnap = await readSalesTargetLocalDB(scopeKey);
      if (localSnap && !forceFull) {
        if (localSnap.locations?.length) setLocations(localSnap.locations);
        if (localSnap.assignments?.length) setAssignments(localSnap.assignments);
        if (localSnap.targets?.length) setTargets(localSnap.targets);
      }

      const [locRes, assignRes, targetRes] = await Promise.all([
        getSalesTargetLocations({
          tenantId: effectiveTenantId,
          branchCode: branchFilter || 'All',
          includeInactive: true,
          since: forceFull ? null : localSnap?.lastSyncLocationsAt || null
        }),
        getSalesLocationAssignments({
          tenantId: effectiveTenantId,
          branchCode: branchFilter || 'All',
          includeInactive: true,
          since: forceFull ? null : localSnap?.lastSyncAssignmentsAt || null
        }),
        getSalespersonAreaTargets({
          tenantId: effectiveTenantId,
          branchCode: branchFilter || 'All',
          since: forceFull ? null : localSnap?.lastSyncTargetsAt || null
        })
      ]);

      if (locRes?.migrationPending || assignRes?.migrationPending || targetRes?.migrationPending) {
        setMigrationPending(true);
        setSyncing(false);
        return;
      }
      setMigrationPending(false);

      const mergedLocs = (!forceFull && localSnap?.lastSyncLocationsAt)
        ? mergeDeltaRows(localSnap.locations || [], locRes?.locations || [])
        : (locRes?.locations || []);
      const mergedAssigns = (!forceFull && localSnap?.lastSyncAssignmentsAt)
        ? mergeDeltaRows(localSnap.assignments || [], assignRes?.assignments || [])
        : (assignRes?.assignments || []);
      const mergedTargets = (!forceFull && localSnap?.lastSyncTargetsAt)
        ? mergeDeltaRows(localSnap.targets || [], targetRes?.targets || [])
        : (targetRes?.targets || []);

      setLocations(mergedLocs);
      setAssignments(mergedAssigns);
      setTargets(mergedTargets);

      saveSalesTargetSnapshot(scopeKey, {
        locations: mergedLocs,
        assignments: mergedAssigns,
        targets: mergedTargets,
        lastSyncLocationsAt: locRes?.serverTime || new Date().toISOString(),
        lastSyncAssignmentsAt: assignRes?.serverTime || new Date().toISOString(),
        lastSyncTargetsAt: targetRes?.serverTime || new Date().toISOString()
      });
    } catch (err) {
      console.error('SalesTarget sync error:', err);
    } finally {
      setSyncing(false);
    }
  }, [scopeKey, effectiveTenantId, branchFilter]);

  const loadDashboardMetrics = useCallback(async () => {
    try {
      const res = await getSalesTargetDashboardMetrics({
        tenantId: effectiveTenantId,
        branchCode: branchFilter || 'All',
        periodType,
        periodValue,
        employeeId: employeeFilter,
        locationId: locationFilter
      });
      if (res?.migrationPending) {
        setMigrationPending(true);
        return;
      }
      setDashboardRows(res?.rows || []);
      if (res?.summary) setDashboardSummary(res.summary);
      if (res?.periodRange) setPeriodRange(res.periodRange);
    } catch (err) {
      console.error('Dashboard metrics error:', err);
    }
  }, [effectiveTenantId, branchFilter, periodType, periodValue, employeeFilter, locationFilter]);

  useEffect(() => {
    const timer = setTimeout(() => {
      syncAllData(false);
    }, 0);
    return () => clearTimeout(timer);
  }, [syncAllData]);

  useEffect(() => {
    if (activeTab === 'dashboard') {
      const timer = setTimeout(() => {
        loadDashboardMetrics();
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [activeTab, loadDashboardMetrics]);

  useEffect(() => {
    const onDelta = () => syncAllData(false);
    window.addEventListener('crm_trigger_delta_sync', onDelta);
    return () => window.removeEventListener('crm_trigger_delta_sync', onDelta);
  }, [syncAllData]);

  // CRUD Handlers
  const handleSaveLocation = async (e) => {
    e.preventDefault();
    if (!locForm.location_name.trim()) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      await queueOfflineSalesTargetAction('upsertSalesTargetLocation', { locForm, effectiveTenantId, userId });
      setShowLocModal(false);
      notify('Offline: Location Name queued for auto-sync when online.', 'info');
      return;
    }
    try {
      const res = await upsertSalesTargetLocation(locForm, effectiveTenantId, userId);
      if (res?.migrationPending) {
        setMigrationPending(true);
        notify('Please run Migration 61 in Supabase SQL Editor first.', 'error');
        return;
      }
      setShowLocModal(false);
      await syncAllData(true);
      emitSalesTargetLocationsUpdated();
      notify(res?.duplicateUpdated ? 'Existing Location Name updated!' : 'Location Name saved successfully!');
    } catch (err) {
      notify(err.message || 'Failed to save Location Name', 'error');
    }
  };

  const handleToggleLocation = async (loc) => {
    const nextStatus = loc.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    try {
      await toggleSalesTargetLocationStatus(loc.id, nextStatus, effectiveTenantId);
      await syncAllData(true);
      emitSalesTargetLocationsUpdated();
      notify(`Location "${loc.location_name}" marked ${nextStatus}.`);
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleOpenAssignModal = () => {
    setAssignForm({
      id: null, location_id: '', employee_id: '', role_in_area: 'Sales Executive',
      ownership_type: 'PRIMARY', effective_from: getISTToday(), effective_to: ''
    });
    setAssignEmployeeIds([]);
    setAssignLocationIds([]);
    setAssignUpdateExisting(true);
    setAssignEmpSearch('');
    setAssignLocSearch('');
    setAssignLocState('ALL');
    setAssignLocDistrict('ALL');
    setAssignLocZone('ALL');
    setAssignOnlyUnassigned(false);
    setShowAssignModal(true);
  };

  const handleSaveAssignment = async (e) => {
    e.preventDefault();
    if (assignEmployeeIds.length === 0) {
      notify('Please select at least one Salesperson.', 'error');
      return;
    }
    if (assignLocationIds.length === 0) {
      notify('Please select at least one Location Name.', 'error');
      return;
    }
    if (assignForm.effective_to && assignForm.effective_from && assignForm.effective_to < assignForm.effective_from) {
      notify('Effective To date cannot be before Effective From date.', 'error');
      return;
    }
    const selectedEmpSet = new Set(assignEmployeeIds.map(String));
    const employees = activeSalesMembers
      .filter(m => selectedEmpSet.has(String(m.user_id || m.id)))
      .map(m => ({ id: String(m.user_id || m.id), name: m.emp_name || m.email || '' }));

    setAssignSaving(true);
    try {
      const res = await bulkSaveSalesLocationAssignments({
        employees,
        location_ids: assignLocationIds,
        role_in_area: assignForm.role_in_area,
        ownership_type: assignForm.ownership_type,
        effective_from: assignForm.effective_from,
        effective_to: assignForm.effective_to || null,
        branch_code: branchFilter === 'All' ? null : branchFilter,
        update_existing: assignUpdateExisting
      }, effectiveTenantId);

      if (res?.migrationPending) {
        setMigrationPending(true);
        notify('Please run Migration 61 in Supabase SQL Editor first.', 'error');
        return;
      }

      setShowAssignModal(false);
      await syncAllData(true);
      emitSalesTargetLocationsUpdated();

      if (res?.errors?.length > 0 && res.created === 0 && res.updated === 0) {
        notify(`Assignment failed: ${res.errors[0]}`, 'error');
      } else {
        const warnPart = res?.primaryWarnings > 0
          ? ` • Warning: ${res.primaryWarnings} location(s) have multiple PRIMARY owners.`
          : '';
        const errPart = res?.errors?.length > 0
          ? ` • ${res.errors.length} issue(s): ${res.errors[0]}`
          : '';
        notify(
          `Mappings saved: ${res?.created || 0} created, ${res?.updated || 0} updated, ${res?.skipped || 0} skipped.${warnPart}${errPart}`,
          res?.errors?.length > 0 ? 'info' : 'success'
        );
      }
    } catch (err) {
      notify(err.message || 'Failed to save mappings', 'error');
    } finally {
      setAssignSaving(false);
    }
  };

  const handleToggleAssignment = async (row) => {
    const nextStatus = row.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    try {
      await toggleSalesLocationAssignmentStatus(row.id, nextStatus, effectiveTenantId);
      await syncAllData(true);
      emitSalesTargetLocationsUpdated();
      notify(`Mapping marked ${nextStatus}.`);
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleSaveTarget = async (e) => {
    e.preventDefault();
    const emp = activeSalesMembers.find(m => String(m.user_id || m.id) === String(targetForm.employee_id));
    const payload = {
      ...targetForm,
      employee_name: emp?.emp_name || emp?.email || '',
      branch_code: branchFilter === 'All' ? null : branchFilter
    };
    try {
      const res = await upsertSalespersonAreaTarget(payload, effectiveTenantId, userId);
      if (res?.migrationPending) {
        setMigrationPending(true);
        notify('Please run Migration 61 in Supabase SQL Editor first.', 'error');
        return;
      }
      setShowTargetModal(false);
      await syncAllData(true);
      if (activeTab === 'dashboard') loadDashboardMetrics();
      notify('Salesperson Area Target saved!');
    } catch (err) {
      notify(err.message || 'Failed to save target', 'error');
    }
  };

  // Backfill Preview & Execute
  const handleOpenBackfill = async () => {
    setShowBackfillModal(true);
    setBackfillPreview(null);
    try {
      const res = await previewExistingCityBackfill({ tenantId: effectiveTenantId, branchCode: branchFilter || 'All' });
      setBackfillPreview(res);
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleExecuteBackfill = async () => {
    setBackfillRunning(true);
    try {
      const res = await executeExistingCityBackfill({ tenantId: effectiveTenantId, branchCode: branchFilter || 'All', userId });
      setShowBackfillModal(false);
      await syncAllData(true);
      emitSalesTargetLocationsUpdated();
      notify(`Synced! Created ${res.createdLocations} locations, linked ${res.linkedLeads} leads & ${res.linkedParties} parties.`);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBackfillRunning(false);
    }
  };

  // Bulk Upload Template & Parsing
  const handleDownloadBulkTemplate = async (kind) => {
    if (!canImport) return;
    try {
      const ExcelJS = (await import('exceljs')).default;
      const { saveAs } = await import('file-saver');
      const wb = new ExcelJS.Workbook();
      const sheet = wb.addWorksheet(kind === 'locations' ? 'Location Names' : 'Area Targets');
      const lookups = wb.addWorksheet('Lookups');
      lookups.state = 'veryHidden';

      if (kind === 'locations') {
        const headers = ['Location Name', 'State', 'District', 'Tehsil', 'Zone', 'PIN Codes', 'Operating Branch'];
        sheet.addRow(headers);
        sheet.addRow(['Khanna', 'Punjab', 'Ludhiana', 'Khanna', 'North Zone', '141401, 141402', branchFilter !== 'All' ? branchFilter : '']);
        sheet.addRow(['Jagraon', 'Punjab', 'Ludhiana', 'Jagraon', 'North Zone', '142026', branchFilter !== 'All' ? branchFilter : '']);

        INDIAN_STATES.forEach((st, i) => { lookups.getCell(`A${i + 1}`).value = st; });
        wb.definedNames.add(`Lookups!$A$1:$A$${INDIAN_STATES.length}`, 'StatesList');
        for (let r = 2; r <= 200; r++) {
          sheet.getCell(`B${r}`).dataValidation = { type: 'list', allowBlank: true, formulae: ['=StatesList'], errorStyle: 'information' };
        }
      } else {
        const headers = ['Employee Name / Code', 'Location Name', 'Period Type', 'Period', 'Lead Target', 'Conversion Target', 'New Party Target', 'Order Target', 'Sales Amount Target', 'Notes'];
        sheet.addRow(headers);
        const sampleEmp = activeSalesMembers[0]?.emp_name || 'Rahul Sharma';
        const sampleLoc = locations[0]?.location_name || 'Khanna';
        sheet.addRow([sampleEmp, sampleLoc, 'MONTH', getISTCurrentMonth(), 50, 10, 3, 5, 1500000, 'Monthly cluster goal']);

        const empNames = activeSalesMembers.map(m => m.emp_name).filter(Boolean);
        const locNames = locations.filter(l => l.status === 'ACTIVE').map(l => l.location_name).filter(Boolean);
        if (empNames.length > 0) {
          empNames.forEach((n, i) => { lookups.getCell(`A${i + 1}`).value = n; });
          wb.definedNames.add(`Lookups!$A$1:$A$${empNames.length}`, 'SalesEmployees');
        }
        if (locNames.length > 0) {
          locNames.forEach((n, i) => { lookups.getCell(`B${i + 1}`).value = n; });
          wb.definedNames.add(`Lookups!$B$1:$B$${locNames.length}`, 'MasterLocationNames');
        }
        for (let r = 2; r <= 200; r++) {
          if (empNames.length > 0) sheet.getCell(`A${r}`).dataValidation = { type: 'list', allowBlank: true, formulae: ['=SalesEmployees'], errorStyle: 'information' };
          if (locNames.length > 0) sheet.getCell(`B${r}`).dataValidation = { type: 'list', allowBlank: true, formulae: ['=MasterLocationNames'], errorStyle: 'information' };
          sheet.getCell(`C${r}`).dataValidation = { type: 'list', allowBlank: true, formulae: ['"MONTH,QUARTER,FINANCIAL_YEAR,CUSTOM"'] };
        }
      }

      const hRow = sheet.getRow(1);
      hRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      hRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
      sheet.columns.forEach(c => { c.width = 22; });

      const buf = await wb.xlsx.writeBuffer();
      saveAs(new Blob([buf]), kind === 'locations' ? 'Sales_Location_Name_Master_Template.xlsx' : 'Salesperson_Area_Targets_Template.xlsx');
    } catch (err) {
      notify('Template download failed: ' + err.message, 'error');
    }
  };

  const handleBulkFileChange = async (e) => {
    if (!canImport) return;
    const file = e.target.files?.[0];
    if (!file) return;
    setBulkFileName(file.name);
    try {
      if (file.name.toLowerCase().endsWith('.csv')) {
        Papa.parse(file, {
          header: true,
          skipEmptyLines: true,
          complete: (res) => setBulkRows(res.data || [])
        });
      } else {
        const ExcelJS = (await import('exceljs')).default;
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(await file.arrayBuffer());
        const ws = wb.worksheets[0];
        const headers = [];
        const rows = [];
        ws.eachRow((row, rIdx) => {
          if (rIdx === 1) {
            row.eachCell((cell, cIdx) => { headers[cIdx] = String(cell.value || '').trim(); });
          } else {
            const obj = {};
            let hasVal = false;
            row.eachCell((cell, cIdx) => {
              const h = headers[cIdx];
              if (h) {
                const v = cell.value?.text || cell.value?.result || cell.value || '';
                obj[h] = String(v).trim();
                if (obj[h]) hasVal = true;
              }
            });
            if (hasVal) rows.push(obj);
          }
        });
        setBulkRows(rows);
      }
    } catch (err) {
      notify('Could not read file: ' + err.message, 'error');
    }
    e.target.value = '';
  };

  const handleExecuteBulkUpload = async () => {
    if (!canImport) return;
    if (bulkRows.length === 0) return;
    setBulkImporting(true);
    try {
      if (showBulkModal === 'locations') {
        const res = await bulkUpsertSalesTargetLocations(bulkRows, effectiveTenantId, userId);
        notify(`Imported: ${res.inserted} new, ${res.updated} updated, ${res.skipped} skipped.`);
      } else {
        const res = await bulkUpsertSalespersonAreaTargets(bulkRows, activeSalesMembers, effectiveTenantId, userId);
        notify(`Targets saved: ${res.upserted} upserted, ${res.skipped} skipped.${res.errors?.length ? ' First issue: ' + res.errors[0] : ''}`);
      }
      setShowBulkModal(null);
      setBulkRows([]);
      await syncAllData(true);
      emitSalesTargetLocationsUpdated();
      if (activeTab === 'dashboard') loadDashboardMetrics();
    } catch (err) {
      notify(err.message || 'Bulk import failed', 'error');
    } finally {
      setBulkImporting(false);
    }
  };

  // Filtered datasets + Pagination
  const filteredDashboard = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return dashboardRows.filter(r =>
      !q ||
      (r.employee_name || '').toLowerCase().includes(q) ||
      (r.location_name || '').toLowerCase().includes(q) ||
      (r.district_name || '').toLowerCase().includes(q) ||
      (r.state_name || '').toLowerCase().includes(q)
    );
  }, [dashboardRows, searchTerm]);

  const filteredLocations = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return locations.filter(l => {
      if (statusFilter !== 'ALL' && l.status !== statusFilter) return false;
      if (stateFilter !== 'ALL' && (l.state_name || '') !== stateFilter) return false;
      if (!q) return true;
      return (
        (l.location_name || '').toLowerCase().includes(q) ||
        (l.location_code || '').toLowerCase().includes(q) ||
        (l.district_name || '').toLowerCase().includes(q) ||
        (l.state_name || '').toLowerCase().includes(q) ||
        (l.primary_salesperson_name || '').toLowerCase().includes(q) ||
        (Array.isArray(l.pin_codes) ? l.pin_codes.join(',') : '').includes(q)
      );
    });
  }, [locations, searchTerm, statusFilter, stateFilter]);

  const filteredAssignments = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return assignments.filter(a => {
      if (statusFilter !== 'ALL' && a.status !== statusFilter) return false;
      if (employeeFilter !== 'ALL' && String(a.employee_id) !== String(employeeFilter)) return false;
      if (!q) return true;
      return (
        (a.employee_name || '').toLowerCase().includes(q) ||
        (a.location?.location_name || '').toLowerCase().includes(q) ||
        (a.location?.district_name || '').toLowerCase().includes(q)
      );
    });
  }, [assignments, searchTerm, statusFilter, employeeFilter]);

  const filteredTargets = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return targets.filter(t => {
      if (periodType && t.period_type !== periodType) return false;
      if (periodValue && t.period_value !== periodValue) return false;
      if (employeeFilter !== 'ALL' && String(t.employee_id) !== String(employeeFilter)) return false;
      if (locationFilter !== 'ALL' && t.location_id !== locationFilter) return false;
      if (!q) return true;
      return (
        (t.employee_name || '').toLowerCase().includes(q) ||
        (t.location?.location_name || '').toLowerCase().includes(q) ||
        (t.location?.district_name || '').toLowerCase().includes(q)
      );
    });
  }, [targets, searchTerm, periodType, periodValue, employeeFilter, locationFilter]);

  const activeRows = activeTab === 'dashboard'
    ? filteredDashboard
    : activeTab === 'locations'
      ? filteredLocations
      : activeTab === 'assignments'
        ? filteredAssignments
        : filteredTargets;

  const paginatedRows = useMemo(() => {
    if (pageSize >= 100000) return activeRows;
    const start = (currentPage - 1) * pageSize;
    return activeRows.slice(start, start + pageSize);
  }, [activeRows, currentPage, pageSize]);

  const modalDistricts = useMemo(() => {
    if (!locForm.state_name) return [];
    return getDistrictsForState(locForm.state_name) || [];
  }, [locForm.state_name]);

  const uniqueStates = useMemo(() => {
    return Array.from(new Set(locations.map(l => l.state_name).filter(Boolean))).sort();
  }, [locations]);

  // Multi-select Assign Modal memos
  const activeMasterLocations = useMemo(
    () => locations.filter(l => l.status === 'ACTIVE'),
    [locations]
  );

  const assignModalStates = useMemo(
    () => Array.from(new Set(activeMasterLocations.map(l => l.state_name).filter(Boolean))).sort(),
    [activeMasterLocations]
  );

  const assignModalDistricts = useMemo(() => {
    const base = assignLocState === 'ALL'
      ? activeMasterLocations
      : activeMasterLocations.filter(l => (l.state_name || '') === assignLocState);
    return Array.from(new Set(base.map(l => l.district_name).filter(Boolean))).sort();
  }, [activeMasterLocations, assignLocState]);

  const assignModalZones = useMemo(() => {
    const base = activeMasterLocations.filter(l => {
      if (assignLocState !== 'ALL' && (l.state_name || '') !== assignLocState) return false;
      if (assignLocDistrict !== 'ALL' && (l.district_name || '') !== assignLocDistrict) return false;
      return true;
    });
    return Array.from(new Set(base.map(l => l.zone_name).filter(Boolean))).sort();
  }, [activeMasterLocations, assignLocState, assignLocDistrict]);

  const filteredAssignEmployees = useMemo(() => {
    const q = assignEmpSearch.trim().toLowerCase();
    if (!q) return activeSalesMembers;
    return activeSalesMembers.filter(m =>
      (m.emp_name || '').toLowerCase().includes(q) ||
      (m.emp_department || '').toLowerCase().includes(q) ||
      (m.emp_code || '').toLowerCase().includes(q) ||
      (m.email || '').toLowerCase().includes(q)
    );
  }, [activeSalesMembers, assignEmpSearch]);

  const filteredAssignLocations = useMemo(() => {
    const q = assignLocSearch.trim().toLowerCase();
    return activeMasterLocations.filter(l => {
      if (assignLocState !== 'ALL' && (l.state_name || '') !== assignLocState) return false;
      if (assignLocDistrict !== 'ALL' && (l.district_name || '') !== assignLocDistrict) return false;
      if (assignLocZone !== 'ALL' && (l.zone_name || '') !== assignLocZone) return false;
      if (assignOnlyUnassigned && l.primary_salesperson_id) return false;
      if (!q) return true;
      return (
        (l.location_name || '').toLowerCase().includes(q) ||
        (l.location_code || '').toLowerCase().includes(q) ||
        (l.district_name || '').toLowerCase().includes(q) ||
        (l.state_name || '').toLowerCase().includes(q) ||
        (l.zone_name || '').toLowerCase().includes(q) ||
        (l.primary_salesperson_name || '').toLowerCase().includes(q) ||
        (Array.isArray(l.pin_codes) ? l.pin_codes.join(',') : '').includes(q)
      );
    });
  }, [activeMasterLocations, assignLocState, assignLocDistrict, assignLocZone, assignOnlyUnassigned, assignLocSearch]);

  const activeAssignPairSet = useMemo(() => {
    const set = new Set();
    assignments.forEach(a => {
      if (a.status === 'ACTIVE' && a.employee_id && a.location_id) {
        set.add(`${String(a.employee_id)}::${String(a.location_id)}`);
      }
    });
    return set;
  }, [assignments]);

  const assignPreviewStats = useMemo(() => {
    let existingCount = 0;
    let newCount = 0;
    const primaryOverlapLocs = new Set();
    const activePrimaryByLoc = new Map();
    if (assignForm.ownership_type === 'PRIMARY') {
      assignments.forEach(a => {
        if (a.status === 'ACTIVE' && a.ownership_type === 'PRIMARY' && a.location_id && a.employee_id) {
          if (!activePrimaryByLoc.has(a.location_id)) activePrimaryByLoc.set(a.location_id, new Set());
          activePrimaryByLoc.get(a.location_id).add(String(a.employee_id));
        }
      });
    }
    for (const locId of assignLocationIds) {
      const owners = new Set(activePrimaryByLoc.get(locId) || []);
      for (const empId of assignEmployeeIds) {
        const key = `${String(empId)}::${String(locId)}`;
        if (activeAssignPairSet.has(key)) existingCount++;
        else newCount++;
        if (assignForm.ownership_type === 'PRIMARY') owners.add(String(empId));
      }
      if (assignForm.ownership_type === 'PRIMARY' && owners.size > 1) {
        primaryOverlapLocs.add(locId);
      }
    }
    return {
      totalPairs: assignEmployeeIds.length * assignLocationIds.length,
      existingCount,
      newCount,
      primaryOverlapLocCount: primaryOverlapLocs.size
    };
  }, [assignEmployeeIds, assignLocationIds, activeAssignPairSet, assignments, assignForm.ownership_type]);

  const toggleAssignEmployee = (empId) => {
    const key = String(empId);
    setAssignEmployeeIds(prev => prev.includes(key) ? prev.filter(id => id !== key) : [...prev, key]);
  };

  const toggleAssignLocation = (locId) => {
    const key = String(locId);
    setAssignLocationIds(prev => prev.includes(key) ? prev.filter(id => id !== key) : [...prev, key]);
  };

  const selectAllFilteredEmployees = () => {
    setAssignEmployeeIds(prev => Array.from(new Set([...prev, ...filteredAssignEmployees.map(m => String(m.user_id || m.id))])));
  };

  const selectAllFilteredLocations = () => {
    setAssignLocationIds(prev => Array.from(new Set([...prev, ...filteredAssignLocations.map(l => String(l.id))])));
  };

  const fyOptions = useMemo(() => getISTFYOptions(), []);

  return (
    <div data-spc-module-theme className={`${styles.workspace} min-w-0 pb-2 flex flex-col gap-2 text-ink`}>
      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-6 right-6 z-[100000] px-5 py-3 rounded-xl font-semibold text-sm text-white shadow-xl ${
            toast.type === 'error' ? 'bg-red-600' : toast.type === 'info' ? 'bg-sky-600' : 'bg-teal-700'
          }`}
        >
          {toast.msg}
        </div>
      )}

      {/* Codex-standard slim mobile header + snap tab strip */}
      <div className={styles.mobileHeaderTop}>
        <div className="flex items-center gap-2 min-w-0">
          <Target size={18} className="text-teal-600 dark:text-teal-400 shrink-0" />
          <h2 className="m-0 text-[15px] font-extrabold text-ink truncate">Sales Target &amp; Locations</h2>
        </div>
        {activeTab === 'dashboard' && periodRange.startDate && (
          <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-sky-500/10 border border-solid border-sky-500/25 text-sky-700 dark:text-sky-300 text-[10.5px] font-bold tabular-nums shrink-0">
            {periodValue}
          </span>
        )}
      </div>

      <SalesTargetsMobileNav
        tabs={visibleTabs.map(tab => ({
          id: tab.id,
          label: tab.label,
          shortLabel: tab.id === 'dashboard' ? 'Dashboard' : tab.id === 'locations' ? 'Locations' : tab.id === 'assignments' ? 'Area Map' : 'Targets',
          icon: tab.id === 'dashboard' ? Target : tab.id === 'locations' ? MapPin : tab.id === 'assignments' ? Users : BarChart3,
        }))}
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        onRefresh={() => { syncAllData(true); if (activeTab === 'dashboard') loadDashboardMetrics(); }}
        syncing={syncing}
      />

      {/* Migration Pending Banner */}
      {migrationPending && (
        <div className="bg-[var(--spc-view-warning-bg,rgba(245,158,11,0.12))] border border-solid border-[var(--spc-view-warning-border,#f59e0b)] rounded-xl px-4 py-3.5 flex items-center gap-3 text-[13px] text-ink">
          <AlertTriangle size={20} className="text-[var(--spc-view-warning,#d97706)] shrink-0" />
          <div>
            <strong>Database Setup Pending:</strong> Please run <code>migrations/61_sales_target_locations_and_area_targets.sql</code> in Supabase SQL Editor, then click Refresh.
          </div>
        </div>
      )}

      {/* Bar 1: Ultra-compact single-line Tabs + Branch/IST Pill + Actions (matched to Complaint Management) */}
      <div className="crm-saas-card px-2.5 py-1.5 flex flex-wrap justify-between items-center gap-2">
        <div className="flex items-center flex-wrap gap-2 min-w-0 max-w-full">
          <div className={`${styles.desktopFlex} gap-0.5 flex-wrap max-w-full bg-raised p-[3px] rounded-xl border border-solid border-line`}>
            {visibleTabs.map(tab => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleSelectTab(tab.id)}
                  className={`shrink-0 whitespace-nowrap px-2.5 py-1 rounded-lg border-0 font-semibold text-xs cursor-pointer transition ${
                    isActive
                      ? 'bg-teal-700 text-white shadow-xs'
                      : 'bg-transparent text-muted hover:text-ink hover:bg-surface'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="min-w-[140px] max-w-[200px] shrink-0">
            <UniversalBranchSelect
              mode="filter"
              allValue="All"
              allLabel="All Branches"
              value={branchFilter}
              onChange={(val) => {
                setBranchFilter(val || 'All');
                setCurrentPage(1);
              }}
              branches={availableBranches}
              placeholder="All Branches"
              triggerStyle={{ padding: '0.25rem 0.55rem', minHeight: '30px', borderRadius: '8px', fontSize: '0.75rem' }}
            />
          </div>

          {activeTab === 'dashboard' && periodRange.startDate && (
            <span
              className="hidden xl:inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/10 border border-solid border-sky-500/25 text-sky-700 dark:text-sky-300 text-[11px] font-semibold whitespace-nowrap tabular-nums"
              title="IST Evaluation Window (Asia/Kolkata)"
            >
              {periodRange.startDate} → {periodRange.endDate}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap shrink-0 md:ml-auto">
          <button
            type="button"
            onClick={() => { syncAllData(true); if (activeTab === 'dashboard') loadDashboardMetrics(); }}
            disabled={syncing}
            className="px-2.5 py-1 rounded-lg border border-solid border-line bg-surface hover:bg-raised text-ink cursor-pointer inline-flex items-center gap-1 text-xs font-semibold transition disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw size={12} className={syncing ? 'animate-spin' : ''} />
            <span>{syncing ? 'Syncing...' : 'Refresh'}</span>
          </button>

          <TableViewToggle view={tableView} onChange={setTableView} style={{ marginLeft: 0 }} />

          {activeTab === 'locations' && tabPerms.add && (
            <button
              type="button"
              onClick={() => {
                setLocForm({
                  id: null, location_name: '', location_code: '', state_name: '', district_name: '',
                  tehsil_name: '', zone_name: '', pin_codes: '', branch_code: branchFilter !== 'All' ? branchFilter : ''
                });
                setShowLocModal(true);
              }}
              className="border-0 px-3 py-1 rounded-lg bg-teal-700 hover:bg-teal-800 text-white inline-flex items-center gap-1 cursor-pointer text-xs font-semibold shadow-xs transition whitespace-nowrap"
            >
              <Plus size={13} />
              <span>Add Location Name</span>
            </button>
          )}
          {activeTab === 'assignments' && tabPerms.add && (
            <button
              type="button"
              onClick={handleOpenAssignModal}
              className="border-0 px-3 py-1 rounded-lg bg-teal-700 hover:bg-teal-800 text-white inline-flex items-center gap-1 cursor-pointer text-xs font-semibold shadow-xs transition whitespace-nowrap"
            >
              <Plus size={13} />
              <span>Assign Area</span>
            </button>
          )}
          {activeTab === 'targets' && tabPerms.add && (
            <button
              type="button"
              onClick={() => {
                setTargetForm({
                  employee_id: '', location_id: '', period_type: periodType, period_value: periodValue,
                  target_leads: 0, target_conversions: 0, target_new_parties: 0, target_orders: 0, target_sales_amount: 0, notes: ''
                });
                setShowTargetModal(true);
              }}
              className="border-0 px-3 py-1 rounded-lg bg-teal-700 hover:bg-teal-800 text-white inline-flex items-center gap-1 cursor-pointer text-xs font-semibold shadow-xs transition whitespace-nowrap"
            >
              <Plus size={13} />
              <span>Set Area Target</span>
            </button>
          )}
        </div>
      </div>

      {/* Bar 2: Row 1 (Dashboard only) = Slim inline KPI pills | Row 2 = Embedded UniversalFilterBar */}
      <div className="crm-saas-card px-2.5 py-1.5 flex flex-col gap-1.5">
        {activeTab === 'dashboard' && (
          <div className="flex items-center flex-nowrap overflow-x-auto no-scrollbar md:flex-wrap gap-1.5 text-[12px] md:text-[11.5px] tabular-nums">
            {[
              { label: 'Leads', full: 'Leads Target vs Achieved', ach: dashboardSummary.totalAchievedLeads, tgt: dashboardSummary.totalTargetLeads, color: '#2563eb' },
              { label: 'Conversions', full: 'Conversions (Won / Party)', ach: dashboardSummary.totalAchievedConversions, tgt: dashboardSummary.totalTargetConversions, color: '#7c3aed' },
              { label: 'New Parties', full: 'New Parties Onboarded', ach: dashboardSummary.totalAchievedParties, tgt: dashboardSummary.totalTargetParties, color: '#0f766e' },
              { label: 'Sales', full: 'Orders & Sales Value', ach: dashboardSummary.totalAchievedSales, tgt: dashboardSummary.totalTargetSales, color: '#d97706', isCurrency: true }
            ].map((card, i) => {
              const pct = card.tgt > 0 ? Math.round((card.ach / card.tgt) * 100) : 0;
              const fmt = (n) => card.isCurrency ? `₹${Number(n || 0).toLocaleString('en-IN')}` : Number(n || 0).toLocaleString('en-IN');
              return (
                <span
                  key={i}
                  title={card.full}
                  style={{
                    background: `color-mix(in srgb, ${card.color} 10%, var(--spc-view-surface))`,
                    borderColor: `color-mix(in srgb, ${card.color} 28%, var(--border-light))`,
                    color: `color-mix(in srgb, ${card.color} 72%, var(--spc-view-text))`
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-solid font-semibold whitespace-nowrap shrink-0 md:flex-1 justify-center"
                >
                  <span>{card.label}:</span>
                  <strong className="text-ink tabular-nums">{fmt(card.ach)}</strong>
                  <span className="text-muted font-medium">/ {fmt(card.tgt)}</span>
                  <span className="px-1.5 py-0.5 rounded-full bg-surface text-[10.5px] font-bold tabular-nums">{pct}%</span>
                </span>
              );
            })}
          </div>
        )}

      {/* Global Universal Search & Filter Bar (Embedded) */}
      <UniversalFilterBar
        variant="embedded"
        className={activeTab === 'dashboard' ? 'pt-1 border-0 border-t border-solid border-line' : 'border-0'}
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Search Location Name, Salesperson, District..."
        searchAriaLabel="Search sales target locations"
        filterSheetTitle="Sales Target Filters"
        moreMenuTitle="Target Actions"
        activeFilterCount={
          ((activeTab === 'dashboard' || activeTab === 'assignments' || activeTab === 'targets') && employeeFilter !== 'ALL' ? 1 : 0) +
          ((activeTab === 'dashboard' || activeTab === 'targets') && locationFilter !== 'ALL' ? 1 : 0) +
          (activeTab === 'locations' && stateFilter !== 'ALL' ? 1 : 0) +
          ((activeTab === 'locations' || activeTab === 'assignments') && statusFilter !== 'ACTIVE' ? 1 : 0)
        }
        onReset={() => {
          setSearchTerm('');
          if (activeTab === 'dashboard' || activeTab === 'assignments' || activeTab === 'targets') {
            setEmployeeFilter('ALL');
          }
          if (activeTab === 'dashboard' || activeTab === 'targets') {
            setLocationFilter('ALL');
          }
          if (activeTab === 'locations') setStateFilter('ALL');
          if (activeTab === 'locations' || activeTab === 'assignments') setStatusFilter('ACTIVE');
        }}
        filters={
          <>
            {(activeTab === 'dashboard' || activeTab === 'targets') && (
              <>
                <select
                  aria-label="Period type"
                  value={periodType}
                  onChange={(e) => {
                    const pt = e.target.value;
                    setPeriodType(pt);
                    setPeriodValue(getDefaultPeriodValue(pt));
                  }}
                  className={UFB_SELECT_CLASS}
                >
                  <option value="MONTH">Monthly (IST)</option>
                  <option value="QUARTER">Quarterly (IST)</option>
                  <option value="FINANCIAL_YEAR">Financial Year</option>
                </select>

                {periodType === 'MONTH' && (
                  <input
                    aria-label="Month"
                    type="month"
                    value={periodValue}
                    onChange={(e) => setPeriodValue(e.target.value)}
                    className={`${UFB_SELECT_CLASS} tabular-nums`}
                  />
                )}
                {periodType === 'QUARTER' && (
                  <select
                    aria-label="Quarter"
                    value={periodValue}
                    onChange={(e) => setPeriodValue(e.target.value)}
                    className={UFB_SELECT_CLASS}
                  >
                    {fyOptions.flatMap(fy => [1, 2, 3, 4].map(q => `${fy}-Q${q}`)).map(qv => (
                      <option key={qv} value={qv}>{qv}</option>
                    ))}
                  </select>
                )}
                {periodType === 'FINANCIAL_YEAR' && (
                  <select
                    aria-label="Financial year"
                    value={periodValue}
                    onChange={(e) => setPeriodValue(e.target.value)}
                    className={UFB_SELECT_CLASS}
                  >
                    {fyOptions.map(fy => <option key={fy} value={fy}>{fy}</option>)}
                  </select>
                )}
              </>
            )}

            {(activeTab === 'dashboard' || activeTab === 'assignments' || activeTab === 'targets') && (
              <select
                aria-label="Salesperson filter"
                value={employeeFilter}
                onChange={(e) => setEmployeeFilter(e.target.value)}
                className={UFB_SELECT_CLASS}
              >
                <option value="ALL">All Salespersons</option>
                {activeSalesMembers.map(m => (
                  <option key={m.user_id || m.id} value={m.user_id || m.id}>{m.emp_name}</option>
                ))}
              </select>
            )}

            {activeTab === 'locations' && (
              <select
                aria-label="State filter"
                value={stateFilter}
                onChange={(e) => setStateFilter(e.target.value)}
                className={UFB_SELECT_CLASS}
              >
                <option value="ALL">All States</option>
                {uniqueStates.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            )}

            {(activeTab === 'locations' || activeTab === 'assignments') && (
              <select
                aria-label="Status filter"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className={UFB_SELECT_CLASS}
              >
                <option value="ACTIVE">Active Only</option>
                <option value="INACTIVE">Inactive Only</option>
                <option value="ALL">All Status</option>
              </select>
            )}
          </>
        }
        moreFilters={(activeTab === 'dashboard' || activeTab === 'targets') ? (
          <select
            aria-label="Location filter"
            value={locationFilter}
            onChange={(e) => setLocationFilter(e.target.value)}
            className={`${UFB_SELECT_CLASS} w-full`}
          >
            <option value="ALL">All Location Names</option>
            {locations.filter(l => l.status === 'ACTIVE').map(l => (
              <option key={l.id} value={l.id}>{l.location_name} {l.district_name ? `(${l.district_name})` : ''}</option>
            ))}
          </select>
        ) : null}
        actions={
          <>
            {activeTab === 'locations' && tabPerms.add && (
              <>
                <button
                  type="button"
                  onClick={handleOpenBackfill}
                  className="h-9 px-3 rounded-lg border border-solid border-[var(--spc-view-info-border,#0284c7)] bg-[var(--spc-view-info-bg,rgba(2,132,199,0.08))] text-[var(--spc-view-info,#0369a1)] font-semibold text-xs cursor-pointer inline-flex items-center gap-1.5 hover:opacity-90 transition whitespace-nowrap"
                >
                  <Sparkles size={14} /> Sync Existing Cities
                </button>
                <ImportActionButton
                  onClick={() => { setShowBulkModal('locations'); setBulkRows([]); setBulkFileName(''); }}
                  label="Import"
                  title="Import location names from Excel (.xlsx) or CSV"
                />
              </>
            )}

            {activeTab === 'targets' && tabPerms.add && (
              <ImportActionButton
                onClick={() => { setShowBulkModal('targets'); setBulkRows([]); setBulkFileName(''); }}
                label="Import"
                title="Import salesperson area targets from Excel (.xlsx) or CSV"
              />
            )}
          </>
        }
        mobileMoreItems={
          activeTab === 'locations' && tabPerms.add
            ? [
                { key: 'sync_cities', label: 'Sync Existing Cities', icon: Sparkles, onClick: handleOpenBackfill },
                ...(canImport ? [{ key: 'bulk_upload', label: 'Bulk Upload', icon: Upload, onClick: () => { setShowBulkModal('locations'); setBulkRows([]); setBulkFileName(''); } }] : [])
              ]
            : activeTab === 'targets' && canImport
              ? [{ key: 'bulk_targets', label: 'Bulk Upload Targets', icon: Upload, onClick: () => { setShowBulkModal('targets'); setBulkRows([]); setBulkFileName(''); } }]
              : null
        }
      />
      </div>

      {/* Unified Frozen-Header Resizable Table */}
      <div className="crm-saas-card bg-surface border border-solid border-line rounded-xl max-md:overflow-visible overflow-hidden flex flex-col">

        {/* Codex-standard Mobile Expandable Card Lists */}
        <div className={styles.mobileOnly}>
          {activeTab === 'dashboard' && (
            <SalesTargetCardList
              emptyText='No Area Targets found for this period. Set targets in "Area Target Planner".'
              items={paginatedRows.map(r => {
                const salesTgt = Number(r.target_sales_amount || 0);
                const salesAch = Number(r.achieved_sales_amount || 0);
                const leadTgt = Number(r.target_leads || 0);
                const leadAch = Number(r.achieved_leads || 0);
                const pct = salesTgt > 0 ? Math.round((salesAch / salesTgt) * 100) : leadTgt > 0 ? Math.round((leadAch / leadTgt) * 100) : 0;
                const barColor = pct >= 100 ? '#10b981' : pct >= 60 ? '#0284c7' : '#d97706';
                return {
                  key: r.id,
                  title: r.location_name || 'Location',
                  badges: (
                    <>
                      <span className="text-[10.5px] font-bold px-1.5 py-0.5 rounded bg-teal-500/12 text-teal-700 dark:text-teal-300">
                        {r.employee_name || r.employee_id}
                      </span>
                      <span className="text-[10.5px] font-semibold px-1.5 py-0.5 rounded bg-raised text-muted border border-solid border-line tabular-nums">
                        {r.period_value}
                      </span>
                    </>
                  ),
                  statusBadge: (
                    <span
                      className="text-[11px] font-extrabold px-2 py-0.5 rounded-full tabular-nums whitespace-nowrap"
                      style={{
                        backgroundColor: pct >= 100 ? 'rgba(16,185,129,0.14)' : pct >= 60 ? 'rgba(2,132,199,0.14)' : 'rgba(217,119,6,0.14)',
                        color: barColor,
                      }}
                    >
                      {pct}%
                    </span>
                  ),
                  subtitle: [r.district_name, r.state_name].filter(Boolean).join(', ') || '—',
                  metaLeft: `Leads: ${leadAch}/${leadTgt} • Orders: ${r.achieved_orders || 0}/${r.target_orders || 0}`,
                  metaRight: salesTgt > 0 ? `₹${salesAch.toLocaleString('en-IN')} / ₹${salesTgt.toLocaleString('en-IN')}` : `₹${salesAch.toLocaleString('en-IN')}`,
                  progressPct: pct,
                  progressColor: barColor,
                  details: [
                    { label: 'Leads (Ach / Tgt)', value: `${leadAch} / ${leadTgt}` },
                    { label: 'Conversions', value: `${r.achieved_conversions || 0} / ${r.target_conversions || 0}` },
                    { label: 'New Parties', value: `${r.achieved_new_parties || 0} / ${r.target_new_parties || 0}` },
                    { label: 'Active Parties', value: String(r.total_active_parties || 0) },
                    { label: 'Orders', value: `${r.achieved_orders || 0} / ${r.target_orders || 0}` },
                    { label: 'Sales Revenue', value: `₹${salesAch.toLocaleString('en-IN')} / ₹${salesTgt.toLocaleString('en-IN')}` },
                  ],
                };
              })}
            />
          )}

          {activeTab === 'locations' && (
            <SalesTargetCardList
              emptyText='No Location Names found. Add manually, Bulk Upload Excel, or click "Sync Existing Cities".'
              items={paginatedRows.map(loc => ({
                key: loc.id,
                title: loc.location_name,
                badges: (
                  <span className="text-[10.5px] font-bold px-1.5 py-0.5 rounded bg-sky-500/12 text-sky-700 dark:text-sky-300 font-mono tabular-nums">
                    {loc.location_code}
                  </span>
                ),
                statusBadge: (
                  <span className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold whitespace-nowrap ${
                    loc.status === 'ACTIVE'
                      ? 'bg-[var(--spc-view-success-bg,rgba(16,185,129,0.12))] text-[var(--spc-view-success,#047857)]'
                      : 'bg-[var(--spc-view-danger-bg,rgba(239,68,68,0.12))] text-[var(--spc-view-danger,#b91c1c)]'
                  }`}>
                    {loc.status}
                  </span>
                ),
                subtitle: [loc.district_name, loc.state_name].filter(Boolean).join(', ') || '—',
                metaLeft: loc.primary_salesperson_name || 'Unassigned',
                metaRight: Array.isArray(loc.pin_codes) && loc.pin_codes.length ? loc.pin_codes[0] + (loc.pin_codes.length > 1 ? ` +${loc.pin_codes.length - 1}` : '') : '',
                details: [
                  { label: 'State', value: loc.state_name || '—' },
                  { label: 'District', value: loc.district_name || '—' },
                  { label: 'Tehsil / Zone', value: [loc.tehsil_name, loc.zone_name].filter(Boolean).join(' • ') || '—' },
                  { label: 'Branch', value: loc.branch_code ? formatBranchStandard(loc.branch_code, availableBranches) : 'All Tenant Branches' },
                  { label: 'PIN Codes', value: Array.isArray(loc.pin_codes) && loc.pin_codes.length ? loc.pin_codes.join(', ') : '—', wide: true },
                  { label: 'Primary Owner', value: loc.primary_salesperson_name || 'Unassigned', wide: true },
                ],
                primaryActions: tabPerms.edit ? [{
                  key: 'edit',
                  label: 'Edit Location',
                  icon: Edit3,
                  tone: 'primary',
                  onClick: () => {
                    setLocForm({
                      id: loc.id,
                      location_name: loc.location_name || '',
                      location_code: loc.location_code || '',
                      state_name: loc.state_name || '',
                      district_name: loc.district_name || '',
                      tehsil_name: loc.tehsil_name || '',
                      zone_name: loc.zone_name || '',
                      pin_codes: Array.isArray(loc.pin_codes) ? loc.pin_codes.join(', ') : '',
                      branch_code: loc.branch_code || ''
                    });
                    setShowLocModal(true);
                  },
                }] : [],
                moreActions: tabPerms.edit ? [{
                  key: 'toggle',
                  label: loc.status === 'ACTIVE' ? 'Deactivate Location' : 'Activate Location',
                  icon: Power,
                  danger: loc.status === 'ACTIVE',
                  onClick: () => handleToggleLocation(loc),
                }] : [],
              }))}
            />
          )}

          {activeTab === 'assignments' && (
            <SalesTargetCardList
              emptyText='No Salesperson Area Mappings yet. Click "Assign Salesperson Area".'
              items={paginatedRows.map(a => ({
                key: a.id,
                title: a.employee_name || a.employee_id,
                badges: (
                  <>
                    <span className="text-[10.5px] font-bold px-1.5 py-0.5 rounded bg-teal-500/12 text-teal-700 dark:text-teal-300">
                      {a.location?.location_name || '—'}
                    </span>
                    <span className={`text-[10.5px] font-bold px-1.5 py-0.5 rounded ${
                      a.ownership_type === 'PRIMARY'
                        ? 'bg-[var(--spc-view-info-bg,rgba(37,99,235,0.12))] text-[var(--spc-view-info,#1d4ed8)]'
                        : 'bg-raised text-muted'
                    }`}>
                      {a.ownership_type}
                    </span>
                  </>
                ),
                statusBadge: (
                  <span className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold whitespace-nowrap ${
                    a.status === 'ACTIVE'
                      ? 'bg-[var(--spc-view-success-bg,rgba(16,185,129,0.12))] text-[var(--spc-view-success,#047857)]'
                      : 'bg-[var(--spc-view-danger-bg,rgba(239,68,68,0.12))] text-[var(--spc-view-danger,#b91c1c)]'
                  }`}>
                    {a.status}
                  </span>
                ),
                subtitle: `${a.role_in_area || '—'} • ${[a.location?.district_name, a.location?.state_name].filter(Boolean).join(', ') || '—'}`,
                metaLeft: `${a.effective_from || '—'} → ${a.effective_to || 'Ongoing'}`,
                details: [
                  { label: 'Area Role', value: a.role_in_area || '—' },
                  { label: 'Ownership', value: a.ownership_type || '—' },
                  { label: 'Location', value: a.location?.location_name || '—' },
                  { label: 'District / State', value: [a.location?.district_name, a.location?.state_name].filter(Boolean).join(', ') || '—' },
                  { label: 'Effective Window', value: `${a.effective_from || '—'} → ${a.effective_to || 'Ongoing'}`, wide: true },
                ],
                primaryActions: tabPerms.edit ? [{
                  key: 'toggle',
                  label: a.status === 'ACTIVE' ? 'Deactivate' : 'Activate',
                  icon: Power,
                  tone: a.status === 'ACTIVE' ? 'danger' : 'primary',
                  onClick: () => handleToggleAssignment(a),
                }] : [],
              }))}
            />
          )}

          {activeTab === 'targets' && (
            <SalesTargetCardList
              emptyText={`No Area Targets set for ${periodValue}. Click "Set Area Target" or "Bulk Upload Targets".`}
              items={paginatedRows.map(t => ({
                key: t.id,
                title: t.location?.location_name || '—',
                badges: (
                  <>
                    <span className="text-[10.5px] font-bold px-1.5 py-0.5 rounded bg-teal-500/12 text-teal-700 dark:text-teal-300">
                      {t.employee_name || t.employee_id}
                    </span>
                    <span className="text-[10.5px] font-semibold px-1.5 py-0.5 rounded bg-raised text-muted border border-solid border-line tabular-nums">
                      {t.period_type} • {t.period_value}
                    </span>
                  </>
                ),
                subtitle: t.location?.district_name ? `District: ${t.location.district_name}` : null,
                metaLeft: `Leads: ${t.target_leads || 0} • Orders: ${t.target_orders || 0}`,
                metaRight: `₹${Number(t.target_sales_amount || 0).toLocaleString('en-IN')}`,
                details: [
                  { label: 'Lead Target', value: String(t.target_leads || 0) },
                  { label: 'Conversion Target', value: String(t.target_conversions || 0) },
                  { label: 'New Party Target', value: String(t.target_new_parties || 0) },
                  { label: 'Order Target', value: String(t.target_orders || 0) },
                  { label: 'Sales Target', value: `₹${Number(t.target_sales_amount || 0).toLocaleString('en-IN')}`, wide: true },
                  ...(t.notes ? [{ label: 'Notes', value: t.notes, wide: true }] : []),
                ],
                primaryActions: tabPerms.edit ? [{
                  key: 'edit',
                  label: 'Edit Target',
                  icon: Edit3,
                  tone: 'primary',
                  onClick: () => {
                    setTargetForm({
                      employee_id: t.employee_id,
                      location_id: t.location_id,
                      period_type: t.period_type,
                      period_value: t.period_value,
                      target_leads: t.target_leads || 0,
                      target_conversions: t.target_conversions || 0,
                      target_new_parties: t.target_new_parties || 0,
                      target_orders: t.target_orders || 0,
                      target_sales_amount: t.target_sales_amount || 0,
                      notes: t.notes || ''
                    });
                    setShowTargetModal(true);
                  },
                }] : [],
              }))}
            />
          )}
        </div>

        <div className={styles.desktopOnly}>
        <SalesTableViewport>
          <MobileTableView id={tableViewId} view={tableView} hideToggle>
            {activeTab === 'dashboard' && (
              <table data-column-resize-managed="true" style={tableStyle} className="w-full table-fixed border-collapse text-[0.84rem] [overflow-wrap:anywhere]">
                <thead>
                  <tr>
                    {[
                      { k: 'employee', label: 'Salesperson' },
                      { k: 'location', label: 'Location Name' },
                      { k: 'district_state', label: 'District / State' },
                      { k: 'leads', label: 'Leads (Ach / Tgt)' },
                      { k: 'conversions', label: 'Conversions' },
                      { k: 'parties', label: 'New Parties (Active)' },
                      { k: 'orders', label: 'Orders' },
                      { k: 'sales_amt', label: 'Sales Revenue (₹)' },
                      { k: 'overall', label: 'Period' }
                    ].map((col, index, columns) => (
                      <th
                        key={col.k}
                        style={index === columns.length - 1 ? undefined : { width: columnWidths[col.k] }}
                        className="sticky top-0 z-10 bg-surface text-ink shadow-[inset_0_-1px_0_var(--border-light,#e2e8f0)] min-w-[70px] px-2.5 py-2 text-left font-bold text-[0.8125rem] border-0"
                      >
                        <div className="pr-2">{col.label}</div>
                        {index < columns.length - 1 && <ColumnResizer columnKey={col.k} isResizing={dashResize.isResizing(col.k)} onMouseDown={(e) => dashResize.handleMouseDown(col.k, e)} onTouchStart={(e) => dashResize.handleTouchStart(col.k, e)} onDoubleClick={() => dashResize.handleDoubleClickReset(col.k)} />}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {paginatedRows.length === 0 ? (
                    <tr><td colSpan={9} className="p-10 text-center text-muted">No Area Targets found for this period. Set targets in &quot;Area Target Planner&quot;.</td></tr>
                  ) : paginatedRows.map(r => (
                    <tr key={r.id} className="border-0 border-b border-solid border-line hover:bg-raised/40 transition-colors">
                      <td className="px-3 py-[0.65rem] font-semibold text-ink">{r.employee_name || r.employee_id}</td>
                      <td className="px-3 py-[0.65rem] font-bold text-[var(--spc-view-success,#0f766e)]">{r.location_name}</td>
                      <td className="px-3 py-[0.65rem] text-muted">{[r.district_name, r.state_name].filter(Boolean).join(', ') || '—'}</td>
                      <td className="px-3 py-[0.65rem]"><ProgressBarCell achieved={r.achieved_leads} target={r.target_leads} /></td>
                      <td className="px-3 py-[0.65rem]"><ProgressBarCell achieved={r.achieved_conversions} target={r.target_conversions} /></td>
                      <td className="px-3 py-[0.65rem]">
                        <ProgressBarCell achieved={r.achieved_new_parties} target={r.target_new_parties} />
                        <div className="text-[0.68rem] text-[var(--spc-view-info,#0369a1)] tabular-nums">Total Active Parties: {r.total_active_parties || 0}</div>
                      </td>
                      <td className="px-3 py-[0.65rem]"><ProgressBarCell achieved={r.achieved_orders} target={r.target_orders} /></td>
                      <td className="px-3 py-[0.65rem]"><ProgressBarCell achieved={r.achieved_sales_amount} target={r.target_sales_amount} isCurrency /></td>
                      <td className="px-3 py-[0.65rem] text-[0.78rem] text-ink tabular-nums">{r.period_value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {activeTab === 'locations' && (
              <table data-column-resize-managed="true" style={tableStyle} className="w-full table-fixed border-collapse text-[0.84rem] [overflow-wrap:anywhere]">
                <thead>
                  <tr>
                    {[
                      { k: 'code', label: 'Code' },
                      { k: 'name', label: 'Location Name' },
                      { k: 'state', label: 'State' },
                      { k: 'district', label: 'District' },
                      { k: 'tehsil_zone', label: 'Tehsil / Zone' },
                      { k: 'pins', label: 'PIN Codes' },
                      { k: 'owner', label: 'Primary Salesperson' },
                      { k: 'branch', label: 'Operating Branch' },
                      { k: 'status', label: 'Status' },
                      { k: 'actions', label: 'Actions' }
                    ].map((col, index, columns) => (
                      <th
                        key={col.k}
                        style={index === columns.length - 1 ? undefined : { width: columnWidths[col.k] }}
                        className="sticky top-0 z-10 bg-surface text-ink shadow-[inset_0_-1px_0_var(--border-light,#e2e8f0)] min-w-[70px] px-2.5 py-2 text-left font-bold text-[0.8125rem] border-0"
                      >
                        <div className="pr-2">{col.label}</div>
                        {index < columns.length - 1 && <ColumnResizer columnKey={col.k} isResizing={locResize.isResizing(col.k)} onMouseDown={(e) => locResize.handleMouseDown(col.k, e)} onTouchStart={(e) => locResize.handleTouchStart(col.k, e)} onDoubleClick={() => locResize.handleDoubleClickReset(col.k)} />}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {paginatedRows.length === 0 ? (
                    <tr><td colSpan={10} className="p-10 text-center text-muted">No Location Names found. Add manually, Bulk Upload Excel, or click &quot;Sync Existing Cities&quot;.</td></tr>
                  ) : paginatedRows.map(loc => (
                    <tr key={loc.id} className="border-0 border-b border-solid border-line hover:bg-raised/40 transition-colors">
                      <td className="px-3 py-[0.65rem] font-bold text-[var(--spc-view-info,#0369a1)] tabular-nums">{loc.location_code}</td>
                      <td className="px-3 py-[0.65rem] font-bold text-ink">{loc.location_name}</td>
                      <td className="px-3 py-[0.65rem] text-ink">{loc.state_name || '—'}</td>
                      <td className="px-3 py-[0.65rem] text-ink">{loc.district_name || '—'}</td>
                      <td className="px-3 py-[0.65rem] text-muted">{[loc.tehsil_name, loc.zone_name].filter(Boolean).join(' • ') || '—'}</td>
                      <td className="px-3 py-[0.65rem] text-[0.78rem] text-ink tabular-nums">{Array.isArray(loc.pin_codes) && loc.pin_codes.length ? loc.pin_codes.join(', ') : '—'}</td>
                      <td className="px-3 py-[0.65rem] text-[var(--spc-view-success,#0f766e)] font-semibold">{loc.primary_salesperson_name || 'Unassigned'}</td>
                      <td className="px-3 py-[0.65rem] text-[0.76rem] text-ink">{loc.branch_code ? formatBranchStandard(loc.branch_code, availableBranches) : 'All Tenant Branches'}</td>
                      <td className="px-3 py-[0.65rem]">
                        <span className={`px-2 py-[0.18rem] rounded-full text-[0.72rem] font-bold inline-block ${
                          loc.status === 'ACTIVE'
                            ? 'bg-[var(--spc-view-success-bg,rgba(16,185,129,0.12))] text-[var(--spc-view-success,#047857)]'
                            : 'bg-[var(--spc-view-danger-bg,rgba(239,68,68,0.12))] text-[var(--spc-view-danger,#b91c1c)]'
                        }`}>
                          {loc.status}
                        </span>
                      </td>
                      <td className="px-3 py-[0.65rem]">
                        {tabPerms.edit && (
                          <div className="flex flex-wrap gap-[0.4rem]">
                            <button
                              type="button"
                              onClick={() => {
                                setLocForm({
                                  id: loc.id,
                                  location_name: loc.location_name || '',
                                  location_code: loc.location_code || '',
                                  state_name: loc.state_name || '',
                                  district_name: loc.district_name || '',
                                  tehsil_name: loc.tehsil_name || '',
                                  zone_name: loc.zone_name || '',
                                  pin_codes: Array.isArray(loc.pin_codes) ? loc.pin_codes.join(', ') : '',
                                  branch_code: loc.branch_code || ''
                                });
                                setShowLocModal(true);
                              }}
                              title="Edit Location Name"
                              className="px-2 py-[0.3rem] rounded-md border border-solid border-line bg-raised text-ink cursor-pointer inline-flex items-center hover:border-accent/50 transition"
                            >
                              <Edit3 size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleLocation(loc)}
                              title={loc.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                              className="px-2 py-[0.3rem] rounded-md border border-solid border-line bg-raised text-ink cursor-pointer inline-flex items-center hover:border-accent/50 transition"
                            >
                              <Power size={13} />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {activeTab === 'assignments' && (
              <table data-column-resize-managed="true" style={tableStyle} className="w-full table-fixed border-collapse text-[0.84rem] [overflow-wrap:anywhere]">
                <thead>
                  <tr>
                    {[
                      { k: 'employee', label: 'Salesperson' },
                      { k: 'role', label: 'Area Role' },
                      { k: 'location', label: 'Location Name' },
                      { k: 'district_state', label: 'District / State' },
                      { k: 'ownership', label: 'Ownership' },
                      { k: 'dates', label: 'Effective Window (IST)' },
                      { k: 'status', label: 'Status' },
                      { k: 'actions', label: 'Actions' }
                    ].map((col, index, columns) => (
                      <th
                        key={col.k}
                        style={index === columns.length - 1 ? undefined : { width: columnWidths[col.k] }}
                        className="sticky top-0 z-10 bg-surface text-ink shadow-[inset_0_-1px_0_var(--border-light,#e2e8f0)] min-w-[70px] px-2.5 py-2 text-left font-bold text-[0.8125rem] border-0"
                      >
                        <div className="pr-2">{col.label}</div>
                        {index < columns.length - 1 && <ColumnResizer columnKey={col.k} isResizing={assignResize.isResizing(col.k)} onMouseDown={(e) => assignResize.handleMouseDown(col.k, e)} onTouchStart={(e) => assignResize.handleTouchStart(col.k, e)} onDoubleClick={() => assignResize.handleDoubleClickReset(col.k)} />}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {paginatedRows.length === 0 ? (
                    <tr><td colSpan={8} className="p-10 text-center text-muted">No Salesperson Area Mappings yet. Click &quot;Assign Salesperson Area&quot;.</td></tr>
                  ) : paginatedRows.map(a => (
                    <tr key={a.id} className="border-0 border-b border-solid border-line hover:bg-raised/40 transition-colors">
                      <td className="px-3 py-[0.65rem] font-bold text-ink">{a.employee_name || a.employee_id}</td>
                      <td className="px-3 py-[0.65rem] text-ink">{a.role_in_area}</td>
                      <td className="px-3 py-[0.65rem] font-bold text-[var(--spc-view-success,#0f766e)]">{a.location?.location_name || '—'}</td>
                      <td className="px-3 py-[0.65rem] text-muted">{[a.location?.district_name, a.location?.state_name].filter(Boolean).join(', ') || '—'}</td>
                      <td className="px-3 py-[0.65rem]">
                        <span className={`px-2 py-[0.15rem] rounded-md text-[0.72rem] font-bold inline-block ${
                          a.ownership_type === 'PRIMARY'
                            ? 'bg-[var(--spc-view-info-bg,rgba(37,99,235,0.12))] text-[var(--spc-view-info,#1d4ed8)]'
                            : 'bg-raised text-muted'
                        }`}>
                          {a.ownership_type}
                        </span>
                      </td>
                      <td className="px-3 py-[0.65rem] text-[0.78rem] text-ink tabular-nums">{a.effective_from || '—'} ➔ {a.effective_to || 'Ongoing'}</td>
                      <td className="px-3 py-[0.65rem]">
                        <span className={`px-2 py-[0.18rem] rounded-full text-[0.72rem] font-bold inline-block ${
                          a.status === 'ACTIVE'
                            ? 'bg-[var(--spc-view-success-bg,rgba(16,185,129,0.12))] text-[var(--spc-view-success,#047857)]'
                            : 'bg-[var(--spc-view-danger-bg,rgba(239,68,68,0.12))] text-[var(--spc-view-danger,#b91c1c)]'
                        }`}>
                          {a.status}
                        </span>
                      </td>
                      <td className="px-3 py-[0.65rem]">
                        {tabPerms.edit && (
                          <button
                            type="button"
                            onClick={() => handleToggleAssignment(a)}
                            className="px-[0.55rem] py-[0.3rem] rounded-md border border-solid border-line bg-raised text-ink cursor-pointer text-[0.76rem] hover:border-accent/50 transition"
                          >
                            {a.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {activeTab === 'targets' && (
              <table data-column-resize-managed="true" style={tableStyle} className="w-full table-fixed border-collapse text-[0.84rem] [overflow-wrap:anywhere]">
                <thead>
                  <tr>
                    {[
                      { k: 'employee', label: 'Salesperson' },
                      { k: 'location', label: 'Location Name' },
                      { k: 'period', label: 'Period (IST)' },
                      { k: 'leads', label: 'Lead Target' },
                      { k: 'conversions', label: 'Conversion Target' },
                      { k: 'parties', label: 'New Party Target' },
                      { k: 'orders', label: 'Order Target' },
                      { k: 'sales_amt', label: 'Sales Target (₹)' },
                      { k: 'actions', label: 'Actions' }
                    ].map((col, index, columns) => (
                      <th
                        key={col.k}
                        style={index === columns.length - 1 ? undefined : { width: columnWidths[col.k] }}
                        className="sticky top-0 z-10 bg-surface text-ink shadow-[inset_0_-1px_0_var(--border-light,#e2e8f0)] min-w-[70px] px-2.5 py-2 text-left font-bold text-[0.8125rem] border-0"
                      >
                        <div className="pr-2">{col.label}</div>
                        {index < columns.length - 1 && <ColumnResizer columnKey={col.k} isResizing={targetResize.isResizing(col.k)} onMouseDown={(e) => targetResize.handleMouseDown(col.k, e)} onTouchStart={(e) => targetResize.handleTouchStart(col.k, e)} onDoubleClick={() => targetResize.handleDoubleClickReset(col.k)} />}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {paginatedRows.length === 0 ? (
                    <tr><td colSpan={9} className="p-10 text-center text-muted">No Area Targets set for {periodValue}. Click &quot;Set Area Target&quot; or &quot;Bulk Upload Targets&quot;.</td></tr>
                  ) : paginatedRows.map(t => (
                    <tr key={t.id} className="border-0 border-b border-solid border-line hover:bg-raised/40 transition-colors">
                      <td className="px-3 py-[0.65rem] font-bold text-ink">{t.employee_name || t.employee_id}</td>
                      <td className="px-3 py-[0.65rem] font-bold text-[var(--spc-view-success,#0f766e)]">
                        {t.location?.location_name || '—'}
                        {t.location?.district_name && <span className="text-[0.72rem] text-muted ml-[0.35rem] font-normal">({t.location.district_name})</span>}
                      </td>
                      <td className="px-3 py-[0.65rem] text-ink tabular-nums">{t.period_type} • {t.period_value}</td>
                      <td className="px-3 py-[0.65rem] font-semibold text-ink tabular-nums">{t.target_leads}</td>
                      <td className="px-3 py-[0.65rem] font-semibold text-ink tabular-nums">{t.target_conversions}</td>
                      <td className="px-3 py-[0.65rem] font-semibold text-ink tabular-nums">{t.target_new_parties}</td>
                      <td className="px-3 py-[0.65rem] font-semibold text-ink tabular-nums">{t.target_orders}</td>
                      <td className="px-3 py-[0.65rem] font-bold text-ink tabular-nums">₹{Number(t.target_sales_amount || 0).toLocaleString('en-IN')}</td>
                      <td className="px-3 py-[0.65rem]">
                        {tabPerms.edit && (
                          <button
                            type="button"
                            onClick={() => {
                              setTargetForm({
                                employee_id: t.employee_id,
                                location_id: t.location_id,
                                period_type: t.period_type,
                                period_value: t.period_value,
                                target_leads: t.target_leads || 0,
                                target_conversions: t.target_conversions || 0,
                                target_new_parties: t.target_new_parties || 0,
                                target_orders: t.target_orders || 0,
                                target_sales_amount: t.target_sales_amount || 0,
                                notes: t.notes || ''
                              });
                              setShowTargetModal(true);
                            }}
                            className="px-[0.55rem] py-[0.3rem] rounded-md border border-solid border-line bg-raised text-ink cursor-pointer inline-flex items-center gap-1 text-[0.76rem] hover:border-accent/50 transition"
                          >
                            <Edit3 size={12} /> Edit
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </MobileTableView>
        </SalesTableViewport>
        </div>

        <StandardTablePagination
          currentPage={currentPage}
          totalRecords={activeRows.length}
          pageSize={pageSize}
          onPageChange={setCurrentPage}
          onPageSizeChange={(sz) => { setPageSize(sz); setCurrentPage(1); }}
        />
      </div>

      {/* Modal 1: Add/Edit Location Name */}
      {showLocModal && (
        <div className="fixed inset-0 bg-slate-900/55 z-[99990] flex items-center justify-center p-4">
          <form onSubmit={handleSaveLocation} className="crm-saas-card bg-surface border border-solid border-line rounded-xl p-5 w-full max-w-[540px] flex flex-col gap-[0.85rem] text-ink shadow-xl">
            <div className="flex justify-between items-center">
              <h3 className="m-0 text-[1.05rem] font-bold text-ink">{locForm.id ? 'Edit Location Name' : 'Add Location Name'}</h3>
              <button type="button" onClick={() => setShowLocModal(false)} className="bg-transparent border-0 text-muted hover:text-ink cursor-pointer p-1 inline-flex items-center rounded-md"><X size={18} /></button>
            </div>
            <div>
              <label className="text-[0.8rem] font-semibold text-ink block">Location Name *</label>
              <input required type="text" value={locForm.location_name} onChange={e => setLocForm(p => ({ ...p, location_name: e.target.value }))} placeholder="e.g. Khanna, Ludhiana East, Karnal City" className="w-full p-[0.55rem] rounded-[7px] border border-solid border-line bg-canvas text-ink mt-1 box-border outline-none focus:border-accent" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[0.8rem] font-semibold text-ink block">State / UT</label>
                <select value={locForm.state_name} onChange={e => setLocForm(p => ({ ...p, state_name: e.target.value, district_name: '' }))} className="w-full p-[0.55rem] rounded-[7px] border border-solid border-line bg-canvas text-ink mt-1 box-border outline-none focus:border-accent">
                  <option value="">Select State</option>
                  {INDIAN_STATES.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
              <div>
                <label className="text-[0.8rem] font-semibold text-ink block">District</label>
                <select value={locForm.district_name} onChange={e => setLocForm(p => ({ ...p, district_name: e.target.value }))} disabled={!locForm.state_name} className="w-full p-[0.55rem] rounded-[7px] border border-solid border-line bg-canvas text-ink mt-1 box-border outline-none focus:border-accent disabled:opacity-60">
                  <option value="">Select District</option>
                  {modalDistricts.map(d => <option key={d} value={d}>{d}</option>)}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[0.8rem] font-semibold text-ink block">Tehsil / Block</label>
                <input type="text" value={locForm.tehsil_name} onChange={e => setLocForm(p => ({ ...p, tehsil_name: e.target.value }))} className="w-full p-[0.55rem] rounded-[7px] border border-solid border-line bg-canvas text-ink mt-1 box-border outline-none focus:border-accent" />
              </div>
              <div>
                <label className="text-[0.8rem] font-semibold text-ink block">Zone / Belt</label>
                <input type="text" value={locForm.zone_name} onChange={e => setLocForm(p => ({ ...p, zone_name: e.target.value }))} placeholder="e.g. North Zone" className="w-full p-[0.55rem] rounded-[7px] border border-solid border-line bg-canvas text-ink mt-1 box-border outline-none focus:border-accent" />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[0.8rem] font-semibold text-ink block">PIN Codes (comma separated)</label>
                <input type="text" value={locForm.pin_codes} onChange={e => setLocForm(p => ({ ...p, pin_codes: e.target.value }))} placeholder="141401, 141402" className="w-full p-[0.55rem] rounded-[7px] border border-solid border-line bg-canvas text-ink mt-1 box-border outline-none focus:border-accent tabular-nums" />
              </div>
              <div>
                <label className="text-[0.8rem] font-semibold text-ink block">Operating Branch (Optional)</label>
                <UniversalBranchSelect
                  value={locForm.branch_code || 'All'}
                  onChange={(val) => setLocForm(p => ({ ...p, branch_code: val === 'All' ? '' : val }))}
                  branches={availableBranches}
                  mode="filter"
                  allowAll
                  allLabel="All Tenant Branches"
                />
              </div>
            </div>
            <div className="flex justify-end gap-[0.6rem] mt-[0.4rem]">
              <button type="button" onClick={() => setShowLocModal(false)} className="px-4 py-2 rounded-[7px] border border-solid border-line bg-transparent text-ink font-medium cursor-pointer hover:bg-raised transition">Cancel</button>
              <button type="submit" className="px-[1.2rem] py-2 rounded-[7px] border-0 bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] font-semibold cursor-pointer hover:opacity-95 transition">Save Location Name</button>
            </div>
          </form>
        </div>
      )}

      {/* Modal 2: Assign Salesperson Area (Multi-Select) */}
      {showAssignModal && (
        <div className="fixed inset-0 bg-slate-900/55 z-[99990] flex items-center justify-center p-4">
          <form onSubmit={handleSaveAssignment} className="crm-saas-card bg-surface border border-solid border-line rounded-xl p-5 w-full max-w-[920px] max-h-[92vh] flex flex-col gap-3.5 text-ink shadow-xl overflow-hidden">
            <div className="flex justify-between items-center gap-3 shrink-0">
              <div>
                <h3 className="m-0 text-[1.05rem] font-bold text-ink">Assign Salesperson Area (Multiple Select)</h3>
                <div className="text-[0.76rem] text-muted mt-0.5">Select one or multiple salespersons and map them to multiple Location Names at once.</div>
              </div>
              <button type="button" onClick={() => setShowAssignModal(false)} className="bg-transparent border-0 text-muted hover:text-ink cursor-pointer p-1 inline-flex items-center rounded-md"><X size={18} /></button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-3.5 pr-0.5">
              {/* Two-column Multi-Select Checklists */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {/* Left: Salespersons Multi-Select */}
                <div className="border border-solid border-line rounded-lg bg-canvas flex flex-col overflow-hidden">
                  <div className="px-3 py-2 border-0 border-b border-solid border-line bg-raised flex justify-between items-center gap-2">
                    <span className="text-[0.8rem] font-bold text-ink inline-flex items-center gap-1.5">
                      <Users size={14} className="text-[var(--spc-view-info,#0369a1)]" />
                      Salespersons *
                    </span>
                    <span className="text-[0.72rem] font-bold px-2 py-0.5 rounded-full bg-[var(--spc-view-info-bg,rgba(37,99,235,0.12))] text-[var(--spc-view-info,#1d4ed8)] tabular-nums">
                      Selected: {assignEmployeeIds.length}
                    </span>
                  </div>
                  <div className="p-2.5 border-0 border-b border-solid border-line flex flex-col gap-2">
                    <div className="relative">
                      <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                      <input
                        type="text"
                        value={assignEmpSearch}
                        onChange={e => setAssignEmpSearch(e.target.value)}
                        placeholder="Search name, dept, code..."
                        className="w-full py-1.5 pl-8 pr-2.5 rounded-md border border-solid border-line bg-surface text-ink text-[0.8rem] box-border outline-none focus:border-accent"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[0.72rem]">
                      <span className="text-muted tabular-nums">Showing {filteredAssignEmployees.length} active</span>
                      <div className="flex items-center gap-2">
                        <button type="button" onClick={selectAllFilteredEmployees} className="bg-transparent border-0 p-0 text-[var(--spc-view-info,#0369a1)] font-semibold cursor-pointer hover:underline">
                          Select All ({filteredAssignEmployees.length})
                        </button>
                        <button type="button" onClick={() => setAssignEmployeeIds([])} className="bg-transparent border-0 p-0 text-muted font-semibold cursor-pointer hover:text-ink">
                          Clear
                        </button>
                      </div>
                    </div>
                  </div>
                  <div className="overflow-y-auto max-h-[250px] divide-y divide-line">
                    {filteredAssignEmployees.length === 0 ? (
                      <div className="p-4 text-center text-[0.8rem] text-muted">No matching salespersons found.</div>
                    ) : filteredAssignEmployees.map(m => {
                      const empId = String(m.user_id || m.id);
                      const checked = assignEmployeeIds.includes(empId);
                      return (
                        <label
                          key={empId}
                          className={`flex items-center gap-2.5 px-3 py-2 cursor-pointer transition-colors ${
                            checked ? 'bg-[var(--spc-view-info-bg,rgba(37,99,235,0.08))]' : 'hover:bg-raised/60'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleAssignEmployee(empId)}
                            className="cursor-pointer accent-[var(--spc-view-action,#0f766e)] shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="text-[0.82rem] font-semibold text-ink truncate">{m.emp_name}</div>
                            <div className="text-[0.7rem] text-muted truncate">
                              {[m.emp_department, m.emp_code].filter(Boolean).join(' • ') || m.email || 'Active Team Member'}
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>

                {/* Right: Location Names Multi-Select */}
                <div className="border border-solid border-line rounded-lg bg-canvas flex flex-col overflow-hidden">
                  <div className="px-3 py-2 border-0 border-b border-solid border-line bg-raised flex justify-between items-center gap-2">
                    <span className="text-[0.8rem] font-bold text-ink inline-flex items-center gap-1.5">
                      <MapPin size={14} className="text-[var(--spc-view-success,#0f766e)]" />
                      Location Names *
                    </span>
                    <span className="text-[0.72rem] font-bold px-2 py-0.5 rounded-full bg-[var(--spc-view-success-bg,rgba(16,185,129,0.12))] text-[var(--spc-view-success,#047857)] tabular-nums">
                      Selected: {assignLocationIds.length}
                    </span>
                  </div>
                  <div className="p-2.5 border-0 border-b border-solid border-line flex flex-col gap-2">
                    <div className="relative">
                      <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                      <input
                        type="text"
                        value={assignLocSearch}
                        onChange={e => setAssignLocSearch(e.target.value)}
                        placeholder="Search location, district, code, PIN..."
                        className="w-full py-1.5 pl-8 pr-2.5 rounded-md border border-solid border-line bg-surface text-ink text-[0.8rem] box-border outline-none focus:border-accent"
                      />
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                      <select
                        value={assignLocState}
                        onChange={e => { setAssignLocState(e.target.value); setAssignLocDistrict('ALL'); setAssignLocZone('ALL'); }}
                        className="w-full px-1.5 py-1 rounded-md border border-solid border-line bg-surface text-ink text-[0.74rem] outline-none"
                      >
                        <option value="ALL">All States</option>
                        {assignModalStates.map(s => <option key={s} value={s}>{s}</option>)}
                      </select>
                      <select
                        value={assignLocDistrict}
                        onChange={e => { setAssignLocDistrict(e.target.value); setAssignLocZone('ALL'); }}
                        className="w-full px-1.5 py-1 rounded-md border border-solid border-line bg-surface text-ink text-[0.74rem] outline-none"
                      >
                        <option value="ALL">All Districts</option>
                        {assignModalDistricts.map(d => <option key={d} value={d}>{d}</option>)}
                      </select>
                      <select
                        value={assignLocZone}
                        onChange={e => setAssignLocZone(e.target.value)}
                        className="w-full px-1.5 py-1 rounded-md border border-solid border-line bg-surface text-ink text-[0.74rem] outline-none"
                      >
                        <option value="ALL">All Zones</option>
                        {assignModalZones.map(z => <option key={z} value={z}>{z}</option>)}
                      </select>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[0.72rem] flex-wrap">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer text-ink font-medium">
                        <input
                          type="checkbox"
                          checked={assignOnlyUnassigned}
                          onChange={e => setAssignOnlyUnassigned(e.target.checked)}
                          className="cursor-pointer accent-[var(--spc-view-action,#0f766e)]"
                        />
                        <span>Unassigned only</span>
                      </label>
                      <div className="flex items-center gap-2">
                        <span className="text-muted tabular-nums">({filteredAssignLocations.length})</span>
                        <button type="button" onClick={selectAllFilteredLocations} className="bg-transparent border-0 p-0 text-[var(--spc-view-success,#0f766e)] font-semibold cursor-pointer hover:underline">
                          Select All ({filteredAssignLocations.length})
                        </button>
                        <button type="button" onClick={() => setAssignLocationIds([])} className="bg-transparent border-0 p-0 text-muted font-semibold cursor-pointer hover:text-ink">
                          Clear
                        </button>
                      </div>
                    </div>
                  </div>
                  <div className="overflow-y-auto max-h-[250px] divide-y divide-line">
                    {filteredAssignLocations.length === 0 ? (
                      <div className="p-4 text-center text-[0.8rem] text-muted">No matching active Location Names.</div>
                    ) : filteredAssignLocations.map(l => {
                      const locId = String(l.id);
                      const checked = assignLocationIds.includes(locId);
                      return (
                        <label
                          key={locId}
                          className={`flex items-center justify-between gap-2 px-3 py-2 cursor-pointer transition-colors ${
                            checked ? 'bg-[var(--spc-view-success-bg,rgba(16,185,129,0.08))]' : 'hover:bg-raised/60'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleAssignLocation(locId)}
                              className="cursor-pointer accent-[var(--spc-view-action,#0f766e)] shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="text-[0.82rem] font-semibold text-ink truncate">{l.location_name}</div>
                              <div className="text-[0.7rem] text-muted truncate">
                                {[l.district_name, l.state_name, l.zone_name, l.location_code].filter(Boolean).join(' • ') || '—'}
                              </div>
                            </div>
                          </div>
                          <span className={`text-[0.68rem] font-semibold px-1.5 py-0.5 rounded-full shrink-0 ${
                            l.primary_salesperson_name
                              ? 'bg-raised text-ink'
                              : 'bg-[var(--spc-view-warning-bg,rgba(245,158,11,0.14))] text-[var(--spc-view-warning,#b45309)]'
                          }`}>
                            {l.primary_salesperson_name || 'Unassigned'}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Assignment Rules */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="text-[0.78rem] font-semibold text-ink block">Role in Area</label>
                  <select value={assignForm.role_in_area} onChange={e => setAssignForm(p => ({ ...p, role_in_area: e.target.value }))} className="w-full p-[0.52rem] rounded-[7px] border border-solid border-line bg-canvas text-ink mt-1 box-border outline-none focus:border-accent">
                    <option value="NSM">NSM</option>
                    <option value="RSM">RSM</option>
                    <option value="ASM">ASM</option>
                    <option value="Sales Executive">Sales Executive</option>
                    <option value="Telecaller">Telecaller</option>
                  </select>
                </div>
                <div>
                  <label className="text-[0.78rem] font-semibold text-ink block">Ownership</label>
                  <select value={assignForm.ownership_type} onChange={e => setAssignForm(p => ({ ...p, ownership_type: e.target.value }))} className="w-full p-[0.52rem] rounded-[7px] border border-solid border-line bg-canvas text-ink mt-1 box-border outline-none focus:border-accent">
                    <option value="PRIMARY">PRIMARY</option>
                    <option value="SECONDARY">SECONDARY</option>
                  </select>
                </div>
                <div>
                  <label className="text-[0.78rem] font-semibold text-ink block">Effective From (IST)</label>
                  <input type="date" value={assignForm.effective_from} onChange={e => setAssignForm(p => ({ ...p, effective_from: e.target.value }))} className="w-full p-[0.5rem] rounded-[7px] border border-solid border-line bg-canvas text-ink mt-1 box-border outline-none focus:border-accent tabular-nums" />
                </div>
                <div>
                  <label className="text-[0.78rem] font-semibold text-ink block">Effective To (Optional)</label>
                  <input type="date" value={assignForm.effective_to} onChange={e => setAssignForm(p => ({ ...p, effective_to: e.target.value }))} className="w-full p-[0.5rem] rounded-[7px] border border-solid border-line bg-canvas text-ink mt-1 box-border outline-none focus:border-accent tabular-nums" />
                </div>
              </div>

              {/* Live Summary & Duplicate Policy */}
              <div className="rounded-lg border border-solid border-line bg-raised px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
                <label className="inline-flex items-center gap-2 text-[0.78rem] font-medium text-ink cursor-pointer">
                  <input
                    type="checkbox"
                    checked={assignUpdateExisting}
                    onChange={e => setAssignUpdateExisting(e.target.checked)}
                    className="cursor-pointer accent-[var(--spc-view-action,#0f766e)]"
                  />
                  <span>Update existing active mappings (if unchecked, duplicates will be skipped)</span>
                </label>
                <div className="text-[0.78rem] font-semibold text-ink tabular-nums">
                  {assignEmployeeIds.length} Salesperson(s) × {assignLocationIds.length} Location(s) = <span className="text-[var(--spc-view-success,#0f766e)]">{assignPreviewStats.totalPairs}</span> mapping(s)
                  {assignPreviewStats.totalPairs > 0 && (
                    <span className="text-muted font-normal ml-2">
                      ({assignPreviewStats.newCount} new, {assignPreviewStats.existingCount} existing)
                    </span>
                  )}
                </div>
              </div>

              {assignForm.ownership_type === 'PRIMARY' && assignPreviewStats.primaryOverlapLocCount > 0 && (
                <div className="rounded-lg border border-solid border-[var(--spc-view-warning-border,#f59e0b)] bg-[var(--spc-view-warning-bg,rgba(245,158,11,0.12))] px-3.5 py-2 text-[0.78rem] text-ink flex items-center gap-2">
                  <AlertTriangle size={15} className="text-[var(--spc-view-warning,#d97706)] shrink-0" />
                  <span>
                    <strong>{assignPreviewStats.primaryOverlapLocCount}</strong> selected location(s) will have more than one <strong>PRIMARY</strong> owner. Existing owners will be kept safe (not deleted).
                  </span>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-[0.6rem] pt-2 border-0 border-t border-solid border-line shrink-0">
              <button type="button" onClick={() => setShowAssignModal(false)} className="px-4 py-2 rounded-[7px] border border-solid border-line bg-transparent text-ink font-medium cursor-pointer hover:bg-raised transition">Cancel</button>
              <button
                type="submit"
                disabled={assignSaving || assignPreviewStats.totalPairs === 0}
                className="px-[1.2rem] py-2 rounded-[7px] border-0 bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] font-semibold cursor-pointer hover:opacity-95 transition disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {assignSaving
                  ? 'Saving Mappings...'
                  : assignPreviewStats.totalPairs > 0
                    ? `Assign ${assignPreviewStats.totalPairs} Mapping${assignPreviewStats.totalPairs === 1 ? '' : 's'}`
                    : 'Assign Mappings'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal 3: Set/Edit Salesperson Area Target */}
      {showTargetModal && (
        <div className="fixed inset-0 bg-slate-900/55 z-[99990] flex items-center justify-center p-4">
          <form onSubmit={handleSaveTarget} className="crm-saas-card bg-surface border border-solid border-line rounded-xl p-5 w-full max-w-[560px] flex flex-col gap-[0.85rem] text-ink shadow-xl">
            <div className="flex justify-between items-center">
              <h3 className="m-0 text-[1.05rem] font-bold text-ink">Set Salesperson Area Target</h3>
              <button type="button" onClick={() => setShowTargetModal(false)} className="bg-transparent border-0 text-muted hover:text-ink cursor-pointer p-1 inline-flex items-center rounded-md"><X size={18} /></button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[0.8rem] font-semibold text-ink block">Salesperson *</label>
                <select required value={targetForm.employee_id} onChange={e => setTargetForm(p => ({ ...p, employee_id: e.target.value }))} className="w-full p-[0.55rem] rounded-[7px] border border-solid border-line bg-canvas text-ink mt-1 box-border outline-none focus:border-accent">
                  <option value="">Select Salesperson</option>
                  {activeSalesMembers.map(m => <option key={m.user_id || m.id} value={m.user_id || m.id}>{m.emp_name}</option>)}
                </select>
              </div>
              <div>
                <label className="text-[0.8rem] font-semibold text-ink block">Location Name *</label>
                <select required value={targetForm.location_id} onChange={e => setTargetForm(p => ({ ...p, location_id: e.target.value }))} className="w-full p-[0.55rem] rounded-[7px] border border-solid border-line bg-canvas text-ink mt-1 box-border outline-none focus:border-accent">
                  <option value="">Select Location Name</option>
                  {locations.filter(l => l.status === 'ACTIVE').map(l => (
                    <option key={l.id} value={l.id}>{l.location_name} {l.district_name ? `(${l.district_name})` : ''}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[0.8rem] font-semibold text-ink block">Period Type</label>
                <select value={targetForm.period_type} onChange={e => setTargetForm(p => ({ ...p, period_type: e.target.value, period_value: getDefaultPeriodValue(e.target.value) }))} className="w-full p-[0.55rem] rounded-[7px] border border-solid border-line bg-canvas text-ink mt-1 box-border outline-none focus:border-accent">
                  <option value="MONTH">Monthly</option>
                  <option value="QUARTER">Quarterly</option>
                  <option value="FINANCIAL_YEAR">Financial Year</option>
                </select>
              </div>
              <div>
                <label className="text-[0.8rem] font-semibold text-ink block">Period Value *</label>
                {targetForm.period_type === 'MONTH' ? (
                  <input required type="month" value={targetForm.period_value} onChange={e => setTargetForm(p => ({ ...p, period_value: e.target.value }))} className="w-full p-2 rounded-[7px] border border-solid border-line bg-canvas text-ink mt-1 box-border outline-none focus:border-accent tabular-nums" />
                ) : (
                  <input required type="text" value={targetForm.period_value} onChange={e => setTargetForm(p => ({ ...p, period_value: e.target.value }))} placeholder="FY26-27 or FY26-27-Q3" className="w-full p-[0.55rem] rounded-[7px] border border-solid border-line bg-canvas text-ink mt-1 box-border outline-none focus:border-accent tabular-nums" />
                )}
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-[0.65rem]">
              <div>
                <label className="text-[0.76rem] font-semibold text-ink block">Lead Target</label>
                <input type="number" min={0} value={targetForm.target_leads} onChange={e => setTargetForm(p => ({ ...p, target_leads: e.target.value }))} className="w-full p-2 rounded-[7px] border border-solid border-line bg-canvas text-ink mt-[0.2rem] box-border outline-none focus:border-accent tabular-nums" />
              </div>
              <div>
                <label className="text-[0.76rem] font-semibold text-ink block">Conversion Target</label>
                <input type="number" min={0} value={targetForm.target_conversions} onChange={e => setTargetForm(p => ({ ...p, target_conversions: e.target.value }))} className="w-full p-2 rounded-[7px] border border-solid border-line bg-canvas text-ink mt-[0.2rem] box-border outline-none focus:border-accent tabular-nums" />
              </div>
              <div>
                <label className="text-[0.76rem] font-semibold text-ink block">New Party Target</label>
                <input type="number" min={0} value={targetForm.target_new_parties} onChange={e => setTargetForm(p => ({ ...p, target_new_parties: e.target.value }))} className="w-full p-2 rounded-[7px] border border-solid border-line bg-canvas text-ink mt-[0.2rem] box-border outline-none focus:border-accent tabular-nums" />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[0.76rem] font-semibold text-ink block">Order Qty Target</label>
                <input type="number" min={0} value={targetForm.target_orders} onChange={e => setTargetForm(p => ({ ...p, target_orders: e.target.value }))} className="w-full p-2 rounded-[7px] border border-solid border-line bg-canvas text-ink mt-[0.2rem] box-border outline-none focus:border-accent tabular-nums" />
              </div>
              <div>
                <label className="text-[0.76rem] font-semibold text-ink block">Sales Amount Target (₹)</label>
                <input type="number" min={0} step="100" value={targetForm.target_sales_amount} onChange={e => setTargetForm(p => ({ ...p, target_sales_amount: e.target.value }))} className="w-full p-2 rounded-[7px] border border-solid border-line bg-canvas text-ink mt-[0.2rem] box-border outline-none focus:border-accent tabular-nums" />
              </div>
            </div>
            <div className="flex justify-end gap-[0.6rem] mt-[0.4rem]">
              <button type="button" onClick={() => setShowTargetModal(false)} className="px-4 py-2 rounded-[7px] border border-solid border-line bg-transparent text-ink font-medium cursor-pointer hover:bg-raised transition">Cancel</button>
              <button type="submit" className="px-[1.2rem] py-2 rounded-[7px] border-0 bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] font-semibold cursor-pointer hover:opacity-95 transition">Save Target</button>
            </div>
          </form>
        </div>
      )}

      {/* Modal 4: Bulk Upload (Locations or Area Targets) */}
      {canImport && showBulkModal && (
        <div className="fixed inset-0 bg-slate-900/55 z-[99990] flex items-center justify-center p-4">
          <div className="crm-saas-card bg-surface border border-solid border-line rounded-xl p-5 w-full max-w-[620px] flex flex-col gap-[0.9rem] text-ink shadow-xl">
            <div className="flex justify-between items-center">
              <h3 className="m-0 text-[1.05rem] font-bold text-ink">
                {showBulkModal === 'locations' ? 'Bulk Upload Location Names (.xlsx / .csv)' : 'Bulk Upload Salesperson Area Targets (.xlsx / .csv)'}
              </h3>
              <button type="button" onClick={() => setShowBulkModal(null)} className="bg-transparent border-0 text-muted hover:text-ink cursor-pointer p-1 inline-flex items-center rounded-md"><X size={18} /></button>
            </div>
            <div className="flex gap-[0.65rem] flex-wrap">
              <TemplateDownloadButton
                onClick={() => handleDownloadBulkTemplate(showBulkModal)}
                label="Download Excel Template (.xlsx)"
              />
              <label className="px-[0.9rem] py-2 rounded-[7px] border border-solid border-line bg-raised text-ink font-semibold text-[0.82rem] cursor-pointer inline-flex items-center gap-[0.35rem] hover:border-accent/50 transition">
                <FileSpreadsheet size={14} /> Choose Excel / CSV File
                <input type="file" accept=".xlsx,.xls,.csv" onChange={handleBulkFileChange} className="hidden border-0" />
              </label>
            </div>
            {bulkFileName && (
              <div className="text-[0.82rem] px-[0.85rem] py-[0.6rem] rounded-lg bg-raised border border-solid border-line text-ink">
                File: <strong>{bulkFileName}</strong> — Ready rows: <strong className="tabular-nums">{bulkRows.length}</strong>
              </div>
            )}
            <div className="flex justify-end gap-[0.6rem]">
              <button type="button" onClick={() => setShowBulkModal(null)} className="px-4 py-2 rounded-[7px] border border-solid border-line bg-transparent text-ink font-medium cursor-pointer hover:bg-raised transition">Cancel</button>
              <button
                type="button"
                disabled={bulkRows.length === 0 || bulkImporting}
                onClick={handleExecuteBulkUpload}
                className={`px-[1.2rem] py-2 rounded-[7px] border-0 bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] font-semibold transition ${
                  bulkRows.length === 0 || bulkImporting ? 'cursor-not-allowed opacity-50' : 'cursor-pointer hover:opacity-95'
                }`}
              >
                {bulkImporting ? 'Importing...' : `Import ${bulkRows.length} Rows`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal 5: Sync Existing Cities from Leads & Party Master */}
      {showBackfillModal && (
        <div className="fixed inset-0 bg-slate-900/55 z-[99990] flex items-center justify-center p-4">
          <div className="crm-saas-card bg-surface border border-solid border-line rounded-xl p-5 w-full max-w-[640px] flex flex-col gap-[0.9rem] text-ink shadow-xl">
            <div className="flex justify-between items-center">
              <h3 className="m-0 text-[1.05rem] font-bold text-ink">Sync Existing Cities from Leads & Party Master</h3>
              <button type="button" onClick={() => setShowBackfillModal(false)} className="bg-transparent border-0 text-muted hover:text-ink cursor-pointer p-1 inline-flex items-center rounded-md"><X size={18} /></button>
            </div>
            {!backfillPreview ? (
              <div className="p-6 text-center text-muted">Scanning existing Leads & Parties (Dry Run)...</div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-[0.65rem]">
                  <div className="p-[0.7rem] rounded-lg bg-raised border border-solid border-line text-center">
                    <div className="text-[0.72rem] text-muted">Unique Unlinked Cities</div>
                    <div className="text-[1.15rem] font-extrabold text-ink tabular-nums">{backfillPreview.uniqueCities?.length || 0}</div>
                  </div>
                  <div className="p-[0.7rem] rounded-lg bg-raised border border-solid border-line text-center">
                    <div className="text-[0.72rem] text-muted">Leads to Link</div>
                    <div className="text-[1.15rem] font-extrabold text-[var(--spc-view-info,#2563eb)] tabular-nums">{backfillPreview.totalLeadsToLink || 0}</div>
                  </div>
                  <div className="p-[0.7rem] rounded-lg bg-raised border border-solid border-line text-center">
                    <div className="text-[0.72rem] text-muted">Parties to Link</div>
                    <div className="text-[1.15rem] font-extrabold text-[var(--spc-view-success,#0f766e)] tabular-nums">{backfillPreview.totalPartiesToLink || 0}</div>
                  </div>
                </div>
              <PagedWorkspaceDataTable compact id="stl_backfill_preview" label="Location preview"
                rows={backfillPreview.uniqueCities || []} empty="No locations to preview."
                columns={[
                  ['name', 'Location Name', 190], ['district', 'District / State', 205],
                  ['leads', 'Leads', 95, 75, 'right'], ['parties', 'Parties', 100, 75, 'right']
                ]}>
                {(c, idx) => (
                        <tr key={idx} className="border-0 border-t border-solid border-line hover:bg-raised/40 transition-colors">
                          <td className="px-[0.65rem] py-[0.4rem] font-semibold text-ink">{c.location_name}</td>
                          <td className="px-[0.65rem] py-[0.4rem] text-muted">{[c.district_name, c.state_name].filter(Boolean).join(', ') || '—'}</td>
                          <td className="px-[0.65rem] py-[0.4rem] text-right text-ink tabular-nums">{c.leads_count}</td>
                          <td className="px-[0.65rem] py-[0.4rem] text-right text-ink tabular-nums">{c.parties_count}</td>
                        </tr>
                )}
              </PagedWorkspaceDataTable>
              </>
            )}
            <div className="flex justify-end gap-[0.6rem]">
              <button type="button" onClick={() => setShowBackfillModal(false)} className="px-4 py-2 rounded-[7px] border border-solid border-line bg-transparent text-ink font-medium cursor-pointer hover:bg-raised transition">Close</button>
              <button
                type="button"
                disabled={!backfillPreview || backfillRunning || ((backfillPreview?.totalLeadsToLink || 0) + (backfillPreview?.totalPartiesToLink || 0) === 0)}
                onClick={handleExecuteBackfill}
                className="px-[1.2rem] py-2 rounded-[7px] border-0 bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] font-semibold cursor-pointer hover:opacity-95 transition disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {backfillRunning ? 'Syncing...' : 'Confirm & Link All'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
