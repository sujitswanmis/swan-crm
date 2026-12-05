'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Target, MapPin, Users, BarChart3, Plus, RefreshCw, Search, Upload, Download,
  CheckCircle2, AlertTriangle, Edit3, Power, Sparkles, X, FileSpreadsheet, Layers
} from 'lucide-react';
import Papa from 'papaparse';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import MobileTableView, { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import UniversalBranchSelect from '@/components/common/UniversalBranchSelect';
import useTableColumnResize, { ColumnResizer } from '@/utils/tableColumnResize';
import { filterVisibleSubTabs, getSubItemPermissions } from '@/utils/permissionUtils';
import { formatBranchStandard } from '@/utils/branchAccess';
import { getTenantBranches } from '@/app/actions/tenantBranches';
import { INDIAN_STATES, getDistrictsForState } from '@/constants/indianLocations';
import {
  getSalesTargetLocations,
  upsertSalesTargetLocation,
  toggleSalesTargetLocationStatus,
  bulkUpsertSalesTargetLocations,
  getSalesLocationAssignments,
  saveSalesLocationAssignment,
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
    <div style={{ minWidth: 0, overflow: 'auto', maxHeight: 'calc(100vh - 350px)', minHeight: '340px' }}>
      <div style={{ containerType: 'inline-size' }}>{children}</div>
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

function getInitialPageSize() {
  if (typeof window !== 'undefined') {
    try {
      const s = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}');
      if (s.defaultPageSize === 'All') return 100000;
      if (Number(s.defaultPageSize) > 0) return Number(s.defaultPageSize);
    } catch (_) {}
  }
  return 15;
}

function ProgressBarCell({ achieved = 0, target = 0, isCurrency = false }) {
  const pct = target > 0 ? Math.min(100, Math.round((achieved / target) * 100)) : (achieved > 0 ? 100 : 0);
  const gap = Math.max(0, target - achieved);
  const color = pct >= 100 ? '#10b981' : pct >= 60 ? '#2563eb' : pct >= 30 ? '#f59e0b' : '#ef4444';
  const fmt = (n) => isCurrency ? `₹${Number(n || 0).toLocaleString('en-IN')}` : Number(n || 0).toLocaleString('en-IN');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.76rem', fontWeight: 600 }}>
        <span>{fmt(achieved)} / {fmt(target)}</span>
        <span style={{ color }}>{pct}%</span>
      </div>
      <div style={{ width: '100%', height: '6px', background: 'var(--bg-secondary, #e2e8f0)', borderRadius: '999px', overflow: 'hidden' }}>
        <div style={{ width: `${pct}%`, height: '100%', background: color, borderRadius: '999px', transition: 'width 0.3s ease' }} />
      </div>
      {gap > 0 && (
        <div style={{ fontSize: '0.68rem', color: 'var(--text-secondary, #64748b)' }}>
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

  const effectiveTenantId = useMemo(() => {
    if (tenantId && tenantId !== 'default') return tenantId;
    const comp = String(userCompany || '').toLowerCase();
    if (comp.includes('supuja')) return '0a37b8e8-1c28-4e19-8891-951fc3f8f8af';
    if (comp.includes('testing')) return '922d3e72-6588-457f-a562-4f1bdbf10d98';
    return '00000000-0000-0000-0000-000000000001';
  }, [tenantId, userCompany]);

  const scopeKey = useMemo(
    () => buildSalesTargetScopeKey(effectiveTenantId, adminCompanyFilter || 'All'),
    [effectiveTenantId, adminCompanyFilter]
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
  const [pageSize, setPageSize] = useState(getInitialPageSize);

  // Resizable table hooks
  const dashResize = useTableColumnResize(DEFAULT_DASHBOARD_COLS, 'stl_dash_col_widths');
  const locResize = useTableColumnResize(DEFAULT_LOC_COLS, 'stl_loc_col_widths');
  const assignResize = useTableColumnResize(DEFAULT_ASSIGN_COLS, 'stl_assign_col_widths');
  const targetResize = useTableColumnResize(DEFAULT_TARGET_COLS, 'stl_target_col_widths');
  const activeResize = { dashboard: dashResize, locations: locResize, assignments: assignResize, targets: targetResize }[activeTab];
  const { columnWidths } = activeResize;
  const tableMinWidth = activeResize.getTableTotalWidth();
  const flexibleColumns = Object.keys(columnWidths).filter(key => key !== 'actions' && key !== 'status');
  // Use the scroll viewport width to share spare space without stretching controls.
  const extraColumnWidth = `max(0px, calc((100cqw - ${tableMinWidth}px) / ${flexibleColumns.length}))`;
  const getColumnWidth = key => flexibleColumns.includes(key)
    ? `calc(${columnWidths[key]}px + ${extraColumnWidth})`
    : columnWidths[key];
  const tableStyle = {
    width: '100%', minWidth: tableMinWidth, tableLayout: 'fixed', borderCollapse: 'collapse',
    fontSize: '0.84rem', overflowWrap: 'anywhere'
  };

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
          branchCode: adminCompanyFilter || 'All',
          includeInactive: true,
          since: forceFull ? null : localSnap?.lastSyncLocationsAt || null
        }),
        getSalesLocationAssignments({
          tenantId: effectiveTenantId,
          branchCode: adminCompanyFilter || 'All',
          includeInactive: true,
          since: forceFull ? null : localSnap?.lastSyncAssignmentsAt || null
        }),
        getSalespersonAreaTargets({
          tenantId: effectiveTenantId,
          branchCode: adminCompanyFilter || 'All',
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
  }, [scopeKey, effectiveTenantId, adminCompanyFilter]);

  const loadDashboardMetrics = useCallback(async () => {
    try {
      const res = await getSalesTargetDashboardMetrics({
        tenantId: effectiveTenantId,
        branchCode: adminCompanyFilter || 'All',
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
  }, [effectiveTenantId, adminCompanyFilter, periodType, periodValue, employeeFilter, locationFilter]);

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

  const handleSaveAssignment = async (e) => {
    e.preventDefault();
    const emp = activeSalesMembers.find(m => String(m.user_id || m.id) === String(assignForm.employee_id));
    const payload = {
      ...assignForm,
      employee_name: emp?.emp_name || emp?.email || '',
      branch_code: adminCompanyFilter === 'All' ? null : adminCompanyFilter
    };
    try {
      await saveSalesLocationAssignment(payload, effectiveTenantId);
      setShowAssignModal(false);
      await syncAllData(true);
      emitSalesTargetLocationsUpdated();
      notify('Salesperson Area Mapping saved!');
    } catch (err) {
      notify(err.message || 'Failed to save mapping', 'error');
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
      branch_code: adminCompanyFilter === 'All' ? null : adminCompanyFilter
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
      const res = await previewExistingCityBackfill({ tenantId: effectiveTenantId, branchCode: adminCompanyFilter || 'All' });
      setBackfillPreview(res);
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleExecuteBackfill = async () => {
    setBackfillRunning(true);
    try {
      const res = await executeExistingCityBackfill({ tenantId: effectiveTenantId, branchCode: adminCompanyFilter || 'All', userId });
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
        sheet.addRow(['Khanna', 'Punjab', 'Ludhiana', 'Khanna', 'North Zone', '141401, 141402', adminCompanyFilter !== 'All' ? adminCompanyFilter : '']);
        sheet.addRow(['Jagraon', 'Punjab', 'Ludhiana', 'Jagraon', 'North Zone', '142026', adminCompanyFilter !== 'All' ? adminCompanyFilter : '']);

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

  const fyOptions = useMemo(() => getISTFYOptions(), []);

  return (
    <div style={{ minWidth: 0, padding: '0.75rem 1rem', display: 'flex', flexDirection: 'column', gap: '1rem', color: 'var(--text-primary, #0f172a)' }}>
      {/* Toast Notification */}
      {toast && (
        <div style={{
          position: 'fixed', bottom: '1.5rem', right: '1.5rem', zIndex: 100000,
          padding: '0.75rem 1.2rem', borderRadius: '10px', fontWeight: 600, fontSize: '0.86rem',
          color: '#fff', boxShadow: '0 10px 25px rgba(0,0,0,0.2)',
          background: toast.type === 'error' ? '#dc2626' : toast.type === 'info' ? '#0284c7' : '#0f766e'
        }}>
          {toast.msg}
        </div>
      )}

      {/* Migration Pending Banner */}
      {migrationPending && (
        <div style={{
          background: 'rgba(245, 158, 11, 0.12)', border: '1px solid #f59e0b',
          borderRadius: '10px', padding: '0.85rem 1rem', display: 'flex', alignItems: 'center', gap: '0.75rem', fontSize: '0.85rem'
        }}>
          <AlertTriangle size={20} color="#d97706" />
          <div>
            <strong>Database Setup Pending:</strong> Please run <code>migrations/61_sales_target_locations_and_area_targets.sql</code> in Supabase SQL Editor, then click Refresh.
          </div>
        </div>
      )}

      {/* Top Header & Sub-Tabs */}
      <div style={{
        display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem',
        background: 'var(--bg-surface, #ffffff)', border: '1px solid var(--border-light, #e2e8f0)',
        borderRadius: '12px', padding: '0.85rem 1rem'
      }}>
        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
          {visibleTabs.map(tab => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleSelectTab(tab.id)}
                style={{
                  padding: '0.5rem 0.9rem',
                  borderRadius: '8px',
                  border: isActive ? '1px solid #0f766e' : '1px solid var(--border-light, #e2e8f0)',
                  background: isActive ? '#0f766e' : 'var(--bg-secondary, #f8fafc)',
                  color: isActive ? '#ffffff' : 'var(--text-primary, #0f172a)',
                  fontWeight: 600,
                  fontSize: '0.84rem',
                  cursor: 'pointer'
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.76rem', color: 'var(--text-secondary, #64748b)', fontWeight: 600 }}>
            Branch Scope: {adminCompanyFilter === 'All' ? 'All Branches' : formatBranchStandard(adminCompanyFilter, availableBranches)}
          </span>
          <button
            type="button"
            onClick={() => { syncAllData(true); if (activeTab === 'dashboard') loadDashboardMetrics(); }}
            disabled={syncing}
            style={{
              padding: '0.45rem 0.8rem', borderRadius: '8px', border: '1px solid var(--border-light, #cbd5e1)',
              background: 'var(--bg-surface, #fff)', color: 'var(--text-primary, #0f172a)', cursor: 'pointer',
              display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.82rem', fontWeight: 600
            }}
          >
            <RefreshCw size={14} className={syncing ? 'animate-spin' : ''} />
            {syncing ? 'Syncing...' : 'Refresh'}
          </button>
        </div>
      </div>

      {/* Dashboard Summary KPI Cards */}
      {activeTab === 'dashboard' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '0.75rem' }}>
          {[
            { label: 'Leads Target vs Achieved', ach: dashboardSummary.totalAchievedLeads, tgt: dashboardSummary.totalTargetLeads, color: '#2563eb' },
            { label: 'Conversions (Won / Party)', ach: dashboardSummary.totalAchievedConversions, tgt: dashboardSummary.totalTargetConversions, color: '#7c3aed' },
            { label: 'New Parties Onboarded', ach: dashboardSummary.totalAchievedParties, tgt: dashboardSummary.totalTargetParties, color: '#0f766e' },
            { label: 'Orders & Sales Value', ach: dashboardSummary.totalAchievedSales, tgt: dashboardSummary.totalTargetSales, color: '#d97706', isCurrency: true }
          ].map((card, i) => {
            const pct = card.tgt > 0 ? Math.round((card.ach / card.tgt) * 100) : 0;
            const fmt = (n) => card.isCurrency ? `₹${Number(n || 0).toLocaleString('en-IN')}` : Number(n || 0).toLocaleString('en-IN');
            return (
              <div key={i} style={{
                background: 'var(--bg-surface, #fff)', border: '1px solid var(--border-light, #e2e8f0)',
                borderRadius: '12px', padding: '0.9rem 1rem', borderTop: `3px solid ${card.color}`
              }}>
                <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary, #64748b)', fontWeight: 600 }}>{card.label}</div>
                <div style={{ fontSize: '1.2rem', fontWeight: 800, marginTop: '0.25rem', color: 'var(--text-primary, #0f172a)' }}>
                  {fmt(card.ach)} <span style={{ fontSize: '0.82rem', fontWeight: 500, color: 'var(--text-secondary)' }}>/ {fmt(card.tgt)}</span>
                </div>
                <div style={{ fontSize: '0.74rem', fontWeight: 700, color: card.color, marginTop: '0.2rem' }}>{pct}% Achieved</div>
              </div>
            );
          })}
        </div>
      )}

      {/* Filter & Action Toolbar */}
      <div style={{
        display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0.65rem',
        background: 'var(--bg-surface, #fff)', border: '1px solid var(--border-light, #e2e8f0)',
        borderRadius: '12px', padding: '0.75rem 1rem'
      }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.55rem' }}>
          <div style={{ position: 'relative' }}>
            <Search size={14} style={{ position: 'absolute', left: '0.65rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-secondary)' }} />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search Location Name, Salesperson, District..."
              style={{
                padding: '0.45rem 0.75rem 0.45rem 2rem', borderRadius: '7px',
                border: '1px solid var(--border-light, #cbd5e1)', fontSize: '0.83rem', minWidth: '230px',
                background: 'var(--bg-primary, #fff)', color: 'var(--text-primary)'
              }}
            />
          </div>

          {(activeTab === 'dashboard' || activeTab === 'targets') && (
            <>
              <select
                value={periodType}
                onChange={(e) => {
                  const pt = e.target.value;
                  setPeriodType(pt);
                  setPeriodValue(getDefaultPeriodValue(pt));
                }}
                style={{ padding: '0.45rem 0.65rem', borderRadius: '7px', border: '1px solid var(--border-light, #cbd5e1)', fontSize: '0.83rem' }}
              >
                <option value="MONTH">Monthly (IST)</option>
                <option value="QUARTER">Quarterly (IST)</option>
                <option value="FINANCIAL_YEAR">Financial Year</option>
              </select>

              {periodType === 'MONTH' && (
                <input
                  type="month"
                  value={periodValue}
                  onChange={(e) => setPeriodValue(e.target.value)}
                  style={{ padding: '0.4rem 0.6rem', borderRadius: '7px', border: '1px solid var(--border-light, #cbd5e1)', fontSize: '0.83rem' }}
                />
              )}
              {periodType === 'QUARTER' && (
                <select
                  value={periodValue}
                  onChange={(e) => setPeriodValue(e.target.value)}
                  style={{ padding: '0.45rem 0.65rem', borderRadius: '7px', border: '1px solid var(--border-light, #cbd5e1)', fontSize: '0.83rem' }}
                >
                  {fyOptions.flatMap(fy => [1, 2, 3, 4].map(q => `${fy}-Q${q}`)).map(qv => (
                    <option key={qv} value={qv}>{qv}</option>
                  ))}
                </select>
              )}
              {periodType === 'FINANCIAL_YEAR' && (
                <select
                  value={periodValue}
                  onChange={(e) => setPeriodValue(e.target.value)}
                  style={{ padding: '0.45rem 0.65rem', borderRadius: '7px', border: '1px solid var(--border-light, #cbd5e1)', fontSize: '0.83rem' }}
                >
                  {fyOptions.map(fy => <option key={fy} value={fy}>{fy}</option>)}
                </select>
              )}
            </>
          )}

          {(activeTab === 'dashboard' || activeTab === 'assignments' || activeTab === 'targets') && (
            <select
              value={employeeFilter}
              onChange={(e) => setEmployeeFilter(e.target.value)}
              style={{ padding: '0.45rem 0.65rem', borderRadius: '7px', border: '1px solid var(--border-light, #cbd5e1)', fontSize: '0.83rem' }}
            >
              <option value="ALL">All Salespersons</option>
              {activeSalesMembers.map(m => (
                <option key={m.user_id || m.id} value={m.user_id || m.id}>{m.emp_name}</option>
              ))}
            </select>
          )}

          {(activeTab === 'dashboard' || activeTab === 'targets') && (
            <select
              value={locationFilter}
              onChange={(e) => setLocationFilter(e.target.value)}
              style={{ padding: '0.45rem 0.65rem', borderRadius: '7px', border: '1px solid var(--border-light, #cbd5e1)', fontSize: '0.83rem' }}
            >
              <option value="ALL">All Location Names</option>
              {locations.filter(l => l.status === 'ACTIVE').map(l => (
                <option key={l.id} value={l.id}>{l.location_name} {l.district_name ? `(${l.district_name})` : ''}</option>
              ))}
            </select>
          )}

          {activeTab === 'locations' && (
            <select
              value={stateFilter}
              onChange={(e) => setStateFilter(e.target.value)}
              style={{ padding: '0.45rem 0.65rem', borderRadius: '7px', border: '1px solid var(--border-light, #cbd5e1)', fontSize: '0.83rem' }}
            >
              <option value="ALL">All States</option>
              {uniqueStates.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          )}

          {(activeTab === 'locations' || activeTab === 'assignments') && (
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              style={{ padding: '0.45rem 0.65rem', borderRadius: '7px', border: '1px solid var(--border-light, #cbd5e1)', fontSize: '0.83rem' }}
            >
              <option value="ACTIVE">Active Only</option>
              <option value="INACTIVE">Inactive Only</option>
              <option value="ALL">All Status</option>
            </select>
          )}
        </div>

        {/* Action Buttons */}
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', marginInlineStart: 'auto', gap: '0.5rem' }}>
          {activeTab === 'locations' && tabPerms.add && (
            <>
              <button
                type="button"
                onClick={handleOpenBackfill}
                style={{
                  padding: '0.48rem 0.85rem', borderRadius: '8px', border: '1px solid #0284c7',
                  background: 'rgba(2, 132, 199, 0.08)', color: '#0369a1', fontWeight: 600, fontSize: '0.82rem',
                  cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.35rem'
                }}
              >
                <Sparkles size={14} /> Sync Existing Cities
              </button>
              <button
                type="button"
                onClick={() => { setShowBulkModal('locations'); setBulkRows([]); setBulkFileName(''); }}
                style={{
                  padding: '0.48rem 0.85rem', borderRadius: '8px', border: '1px solid var(--border-light, #cbd5e1)',
                  background: 'var(--bg-secondary, #f8fafc)', color: 'var(--text-primary)', fontWeight: 600, fontSize: '0.82rem',
                  cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.35rem'
                }}
              >
                <Upload size={14} /> Bulk Upload
              </button>
              <button
                type="button"
                onClick={() => {
                  setLocForm({
                    id: null, location_name: '', location_code: '', state_name: '', district_name: '',
                    tehsil_name: '', zone_name: '', pin_codes: '', branch_code: adminCompanyFilter !== 'All' ? adminCompanyFilter : ''
                  });
                  setShowLocModal(true);
                }}
                style={{
                  padding: '0.48rem 0.95rem', borderRadius: '8px', border: 'none',
                  background: '#0f766e', color: '#ffffff', fontWeight: 600, fontSize: '0.82rem',
                  cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.35rem'
                }}
              >
                <Plus size={15} /> Add Location Name
              </button>
            </>
          )}

          {activeTab === 'assignments' && tabPerms.add && (
            <button
              type="button"
              onClick={() => {
                setAssignForm({
                  id: null, location_id: '', employee_id: '', role_in_area: 'Sales Executive',
                  ownership_type: 'PRIMARY', effective_from: getISTToday(), effective_to: ''
                });
                setShowAssignModal(true);
              }}
              style={{
                padding: '0.48rem 0.95rem', borderRadius: '8px', border: 'none',
                background: '#0f766e', color: '#ffffff', fontWeight: 600, fontSize: '0.82rem',
                cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.35rem'
              }}
            >
              <Plus size={15} /> Assign Salesperson Area
            </button>
          )}

          {activeTab === 'targets' && tabPerms.add && (
            <>
              <button
                type="button"
                onClick={() => { setShowBulkModal('targets'); setBulkRows([]); setBulkFileName(''); }}
                style={{
                  padding: '0.48rem 0.85rem', borderRadius: '8px', border: '1px solid var(--border-light, #cbd5e1)',
                  background: 'var(--bg-secondary, #f8fafc)', color: 'var(--text-primary)', fontWeight: 600, fontSize: '0.82rem',
                  cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.35rem'
                }}
              >
                <Upload size={14} /> Bulk Upload Targets
              </button>
              <button
                type="button"
                onClick={() => {
                  setTargetForm({
                    employee_id: '', location_id: '', period_type: periodType, period_value: periodValue,
                    target_leads: 0, target_conversions: 0, target_new_parties: 0, target_orders: 0, target_sales_amount: 0, notes: ''
                  });
                  setShowTargetModal(true);
                }}
                style={{
                  padding: '0.48rem 0.95rem', borderRadius: '8px', border: 'none',
                  background: '#0f766e', color: '#ffffff', fontWeight: 600, fontSize: '0.82rem',
                  cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.35rem'
                }}
              >
                <Plus size={15} /> Set Area Target
              </button>
            </>
          )}
          <TableViewToggle view={tableView} onChange={setTableView} />
        </div>
      </div>

      {/* Unified Frozen-Header Resizable Table */}
      <div style={{
        background: 'var(--bg-surface, #fff)', border: '1px solid var(--border-light, #e2e8f0)',
        borderRadius: '12px', overflow: 'hidden', display: 'flex', flexDirection: 'column'
      }}>
        {activeTab === 'dashboard' && periodRange.startDate && (
          <div style={{ padding: '0.45rem 1rem', fontSize: '0.75rem', color: 'var(--text-secondary, #64748b)', borderBottom: '1px solid var(--border-light, #e2e8f0)', background: 'var(--bg-secondary, #f8fafc)' }}>
            IST Evaluation Window: <strong>{periodRange.startDate}</strong> to <strong>{periodRange.endDate}</strong> (Asia/Kolkata)
          </div>
        )}

        <SalesTableViewport>
          <MobileTableView id={tableViewId} view={tableView} hideToggle>
            {activeTab === 'dashboard' && (
              <table data-column-resize-managed="true" style={tableStyle}>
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
                    ].map(col => (
                      <th key={col.k} style={{
                        position: 'sticky', top: 0, zIndex: 10, backgroundColor: 'var(--bg-surface, #ffffff)',
                        boxShadow: 'inset 0 -1px 0 var(--border-light, #e2e8f0)', width: getColumnWidth(col.k),
                        padding: '0.7rem 0.75rem', textAlign: 'left', fontWeight: 700, fontSize: '0.78rem', overflow: 'clip'
                      }}>
                        <div style={{ paddingRight: '8px' }}>{col.label}</div>
                        <ColumnResizer columnKey={col.k} isResizing={dashResize.isResizing(col.k)} onMouseDown={(e) => dashResize.handleMouseDown(col.k, e)} onTouchStart={(e) => dashResize.handleTouchStart(col.k, e)} onDoubleClick={() => dashResize.handleDoubleClickReset(col.k)} />
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {paginatedRows.length === 0 ? (
                    <tr><td colSpan={9} style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--text-secondary)' }}>No Area Targets found for this period. Set targets in &quot;Area Target Planner&quot;.</td></tr>
                  ) : paginatedRows.map(r => (
                    <tr key={r.id} style={{ borderBottom: '1px solid var(--border-light, #f1f5f9)' }}>
                      <td style={{ padding: '0.65rem 0.75rem', fontWeight: 600 }}>{r.employee_name || r.employee_id}</td>
                      <td style={{ padding: '0.65rem 0.75rem', fontWeight: 700, color: '#0f766e' }}>{r.location_name}</td>
                      <td style={{ padding: '0.65rem 0.75rem', color: 'var(--text-secondary)' }}>{[r.district_name, r.state_name].filter(Boolean).join(', ') || '—'}</td>
                      <td style={{ padding: '0.65rem 0.75rem' }}><ProgressBarCell achieved={r.achieved_leads} target={r.target_leads} /></td>
                      <td style={{ padding: '0.65rem 0.75rem' }}><ProgressBarCell achieved={r.achieved_conversions} target={r.target_conversions} /></td>
                      <td style={{ padding: '0.65rem 0.75rem' }}>
                        <ProgressBarCell achieved={r.achieved_new_parties} target={r.target_new_parties} />
                        <div style={{ fontSize: '0.68rem', color: '#0369a1' }}>Total Active Parties: {r.total_active_parties || 0}</div>
                      </td>
                      <td style={{ padding: '0.65rem 0.75rem' }}><ProgressBarCell achieved={r.achieved_orders} target={r.target_orders} /></td>
                      <td style={{ padding: '0.65rem 0.75rem' }}><ProgressBarCell achieved={r.achieved_sales_amount} target={r.target_sales_amount} isCurrency /></td>
                      <td style={{ padding: '0.65rem 0.75rem', fontSize: '0.78rem' }}>{r.period_value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {activeTab === 'locations' && (
              <table data-column-resize-managed="true" style={tableStyle}>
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
                    ].map(col => (
                      <th key={col.k} style={{
                        position: 'sticky', top: 0, zIndex: 10, backgroundColor: 'var(--bg-surface, #ffffff)',
                        boxShadow: 'inset 0 -1px 0 var(--border-light, #e2e8f0)', width: getColumnWidth(col.k),
                        padding: '0.7rem 0.75rem', textAlign: 'left', fontWeight: 700, fontSize: '0.78rem', overflow: 'clip'
                      }}>
                        <div style={{ paddingRight: '8px' }}>{col.label}</div>
                        <ColumnResizer columnKey={col.k} isResizing={locResize.isResizing(col.k)} onMouseDown={(e) => locResize.handleMouseDown(col.k, e)} onTouchStart={(e) => locResize.handleTouchStart(col.k, e)} onDoubleClick={() => locResize.handleDoubleClickReset(col.k)} />
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {paginatedRows.length === 0 ? (
                    <tr><td colSpan={10} style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--text-secondary)' }}>No Location Names found. Add manually, Bulk Upload Excel, or click &quot;Sync Existing Cities&quot;.</td></tr>
                  ) : paginatedRows.map(loc => (
                    <tr key={loc.id} style={{ borderBottom: '1px solid var(--border-light, #f1f5f9)' }}>
                      <td style={{ padding: '0.65rem 0.75rem', fontWeight: 700, color: '#0369a1' }}>{loc.location_code}</td>
                      <td style={{ padding: '0.65rem 0.75rem', fontWeight: 700 }}>{loc.location_name}</td>
                      <td style={{ padding: '0.65rem 0.75rem' }}>{loc.state_name || '—'}</td>
                      <td style={{ padding: '0.65rem 0.75rem' }}>{loc.district_name || '—'}</td>
                      <td style={{ padding: '0.65rem 0.75rem', color: 'var(--text-secondary)' }}>{[loc.tehsil_name, loc.zone_name].filter(Boolean).join(' • ') || '—'}</td>
                      <td style={{ padding: '0.65rem 0.75rem', fontSize: '0.78rem' }}>{Array.isArray(loc.pin_codes) && loc.pin_codes.length ? loc.pin_codes.join(', ') : '—'}</td>
                      <td style={{ padding: '0.65rem 0.75rem', color: '#0f766e', fontWeight: 600 }}>{loc.primary_salesperson_name || 'Unassigned'}</td>
                      <td style={{ padding: '0.65rem 0.75rem', fontSize: '0.76rem' }}>{loc.branch_code ? formatBranchStandard(loc.branch_code, availableBranches) : 'All Tenant Branches'}</td>
                      <td style={{ padding: '0.65rem 0.75rem' }}>
                        <span style={{
                          padding: '0.18rem 0.5rem', borderRadius: '999px', fontSize: '0.72rem', fontWeight: 700,
                          background: loc.status === 'ACTIVE' ? 'rgba(16,185,129,0.12)' : 'rgba(239,68,68,0.12)',
                          color: loc.status === 'ACTIVE' ? '#047857' : '#b91c1c'
                        }}>
                          {loc.status}
                        </span>
                      </td>
                      <td style={{ padding: '0.65rem 0.75rem' }}>
                        {tabPerms.edit && (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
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
                              style={{ padding: '0.3rem 0.5rem', borderRadius: '6px', border: '1px solid var(--border-light)', background: 'var(--bg-secondary)', cursor: 'pointer' }}
                            >
                              <Edit3 size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleLocation(loc)}
                              title={loc.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                              style={{ padding: '0.3rem 0.5rem', borderRadius: '6px', border: '1px solid var(--border-light)', background: 'var(--bg-secondary)', cursor: 'pointer' }}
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
              <table data-column-resize-managed="true" style={tableStyle}>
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
                    ].map(col => (
                      <th key={col.k} style={{
                        position: 'sticky', top: 0, zIndex: 10, backgroundColor: 'var(--bg-surface, #ffffff)',
                        boxShadow: 'inset 0 -1px 0 var(--border-light, #e2e8f0)', width: getColumnWidth(col.k),
                        padding: '0.7rem 0.75rem', textAlign: 'left', fontWeight: 700, fontSize: '0.78rem', overflow: 'clip'
                      }}>
                        <div style={{ paddingRight: '8px' }}>{col.label}</div>
                        <ColumnResizer columnKey={col.k} isResizing={assignResize.isResizing(col.k)} onMouseDown={(e) => assignResize.handleMouseDown(col.k, e)} onTouchStart={(e) => assignResize.handleTouchStart(col.k, e)} onDoubleClick={() => assignResize.handleDoubleClickReset(col.k)} />
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {paginatedRows.length === 0 ? (
                    <tr><td colSpan={8} style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--text-secondary)' }}>No Salesperson Area Mappings yet. Click &quot;Assign Salesperson Area&quot;.</td></tr>
                  ) : paginatedRows.map(a => (
                    <tr key={a.id} style={{ borderBottom: '1px solid var(--border-light, #f1f5f9)' }}>
                      <td style={{ padding: '0.65rem 0.75rem', fontWeight: 700 }}>{a.employee_name || a.employee_id}</td>
                      <td style={{ padding: '0.65rem 0.75rem' }}>{a.role_in_area}</td>
                      <td style={{ padding: '0.65rem 0.75rem', fontWeight: 700, color: '#0f766e' }}>{a.location?.location_name || '—'}</td>
                      <td style={{ padding: '0.65rem 0.75rem', color: 'var(--text-secondary)' }}>{[a.location?.district_name, a.location?.state_name].filter(Boolean).join(', ') || '—'}</td>
                      <td style={{ padding: '0.65rem 0.75rem' }}>
                        <span style={{ padding: '0.15rem 0.5rem', borderRadius: '6px', fontSize: '0.72rem', fontWeight: 700, background: a.ownership_type === 'PRIMARY' ? 'rgba(37,99,235,0.12)' : 'rgba(100,116,139,0.12)', color: a.ownership_type === 'PRIMARY' ? '#1d4ed8' : '#475569' }}>
                          {a.ownership_type}
                        </span>
                      </td>
                      <td style={{ padding: '0.65rem 0.75rem', fontSize: '0.78rem' }}>{a.effective_from || '—'} ➔ {a.effective_to || 'Ongoing'}</td>
                      <td style={{ padding: '0.65rem 0.75rem' }}>
                        <span style={{ padding: '0.18rem 0.5rem', borderRadius: '999px', fontSize: '0.72rem', fontWeight: 700, background: a.status === 'ACTIVE' ? 'rgba(16,185,129,0.12)' : 'rgba(239,68,68,0.12)', color: a.status === 'ACTIVE' ? '#047857' : '#b91c1c' }}>
                          {a.status}
                        </span>
                      </td>
                      <td style={{ padding: '0.65rem 0.75rem' }}>
                        {tabPerms.edit && (
                          <button
                            type="button"
                            onClick={() => handleToggleAssignment(a)}
                            style={{ padding: '0.3rem 0.55rem', borderRadius: '6px', border: '1px solid var(--border-light)', background: 'var(--bg-secondary)', cursor: 'pointer', fontSize: '0.76rem' }}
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
              <table data-column-resize-managed="true" style={tableStyle}>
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
                    ].map(col => (
                      <th key={col.k} style={{
                        position: 'sticky', top: 0, zIndex: 10, backgroundColor: 'var(--bg-surface, #ffffff)',
                        boxShadow: 'inset 0 -1px 0 var(--border-light, #e2e8f0)', width: getColumnWidth(col.k),
                        padding: '0.7rem 0.75rem', textAlign: 'left', fontWeight: 700, fontSize: '0.78rem', overflow: 'clip'
                      }}>
                        <div style={{ paddingRight: '8px' }}>{col.label}</div>
                        <ColumnResizer columnKey={col.k} isResizing={targetResize.isResizing(col.k)} onMouseDown={(e) => targetResize.handleMouseDown(col.k, e)} onTouchStart={(e) => targetResize.handleTouchStart(col.k, e)} onDoubleClick={() => targetResize.handleDoubleClickReset(col.k)} />
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {paginatedRows.length === 0 ? (
                    <tr><td colSpan={9} style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--text-secondary)' }}>No Area Targets set for {periodValue}. Click &quot;Set Area Target&quot; or &quot;Bulk Upload Targets&quot;.</td></tr>
                  ) : paginatedRows.map(t => (
                    <tr key={t.id} style={{ borderBottom: '1px solid var(--border-light, #f1f5f9)' }}>
                      <td style={{ padding: '0.65rem 0.75rem', fontWeight: 700 }}>{t.employee_name || t.employee_id}</td>
                      <td style={{ padding: '0.65rem 0.75rem', fontWeight: 700, color: '#0f766e' }}>
                        {t.location?.location_name || '—'}
                        {t.location?.district_name && <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginLeft: '0.35rem' }}>({t.location.district_name})</span>}
                      </td>
                      <td style={{ padding: '0.65rem 0.75rem' }}>{t.period_type} • {t.period_value}</td>
                      <td style={{ padding: '0.65rem 0.75rem', fontWeight: 600 }}>{t.target_leads}</td>
                      <td style={{ padding: '0.65rem 0.75rem', fontWeight: 600 }}>{t.target_conversions}</td>
                      <td style={{ padding: '0.65rem 0.75rem', fontWeight: 600 }}>{t.target_new_parties}</td>
                      <td style={{ padding: '0.65rem 0.75rem', fontWeight: 600 }}>{t.target_orders}</td>
                      <td style={{ padding: '0.65rem 0.75rem', fontWeight: 700 }}>₹{Number(t.target_sales_amount || 0).toLocaleString('en-IN')}</td>
                      <td style={{ padding: '0.65rem 0.75rem' }}>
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
                            style={{ padding: '0.3rem 0.55rem', borderRadius: '6px', border: '1px solid var(--border-light)', background: 'var(--bg-secondary)', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.25rem', fontSize: '0.76rem' }}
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
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 99990, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <form onSubmit={handleSaveLocation} style={{ background: 'var(--bg-surface, #fff)', borderRadius: '12px', padding: '1.25rem', width: '100%', maxWidth: '540px', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>{locForm.id ? 'Edit Location Name' : 'Add Location Name'}</h3>
              <button type="button" onClick={() => setShowLocModal(false)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <div>
              <label style={{ fontSize: '0.8rem', fontWeight: 600 }}>Location Name *</label>
              <input required type="text" value={locForm.location_name} onChange={e => setLocForm(p => ({ ...p, location_name: e.target.value }))} placeholder="e.g. Khanna, Ludhiana East, Karnal City" style={{ width: '100%', padding: '0.55rem', borderRadius: '7px', border: '1px solid var(--border-light)', marginTop: '0.25rem', boxSizing: 'border-box' }} />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
              <div>
                <label style={{ fontSize: '0.8rem', fontWeight: 600 }}>State / UT</label>
                <select value={locForm.state_name} onChange={e => setLocForm(p => ({ ...p, state_name: e.target.value, district_name: '' }))} style={{ width: '100%', padding: '0.55rem', borderRadius: '7px', border: '1px solid var(--border-light)', marginTop: '0.25rem' }}>
                  <option value="">Select State</option>
                  {INDIAN_STATES.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
              <div>
                <label style={{ fontSize: '0.8rem', fontWeight: 600 }}>District</label>
                <select value={locForm.district_name} onChange={e => setLocForm(p => ({ ...p, district_name: e.target.value }))} disabled={!locForm.state_name} style={{ width: '100%', padding: '0.55rem', borderRadius: '7px', border: '1px solid var(--border-light)', marginTop: '0.25rem' }}>
                  <option value="">Select District</option>
                  {modalDistricts.map(d => <option key={d} value={d}>{d}</option>)}
                </select>
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
              <div>
                <label style={{ fontSize: '0.8rem', fontWeight: 600 }}>Tehsil / Block</label>
                <input type="text" value={locForm.tehsil_name} onChange={e => setLocForm(p => ({ ...p, tehsil_name: e.target.value }))} style={{ width: '100%', padding: '0.55rem', borderRadius: '7px', border: '1px solid var(--border-light)', marginTop: '0.25rem', boxSizing: 'border-box' }} />
              </div>
              <div>
                <label style={{ fontSize: '0.8rem', fontWeight: 600 }}>Zone / Belt</label>
                <input type="text" value={locForm.zone_name} onChange={e => setLocForm(p => ({ ...p, zone_name: e.target.value }))} placeholder="e.g. North Zone" style={{ width: '100%', padding: '0.55rem', borderRadius: '7px', border: '1px solid var(--border-light)', marginTop: '0.25rem', boxSizing: 'border-box' }} />
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
              <div>
                <label style={{ fontSize: '0.8rem', fontWeight: 600 }}>PIN Codes (comma separated)</label>
                <input type="text" value={locForm.pin_codes} onChange={e => setLocForm(p => ({ ...p, pin_codes: e.target.value }))} placeholder="141401, 141402" style={{ width: '100%', padding: '0.55rem', borderRadius: '7px', border: '1px solid var(--border-light)', marginTop: '0.25rem', boxSizing: 'border-box' }} />
              </div>
              <div>
                <label style={{ fontSize: '0.8rem', fontWeight: 600 }}>Operating Branch (Optional)</label>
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
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', marginTop: '0.4rem' }}>
              <button type="button" onClick={() => setShowLocModal(false)} style={{ padding: '0.5rem 1rem', borderRadius: '7px', border: '1px solid var(--border-light)', background: 'transparent', cursor: 'pointer' }}>Cancel</button>
              <button type="submit" style={{ padding: '0.5rem 1.2rem', borderRadius: '7px', border: 'none', background: '#0f766e', color: '#fff', fontWeight: 600, cursor: 'pointer' }}>Save Location Name</button>
            </div>
          </form>
        </div>
      )}

      {/* Modal 2: Assign Salesperson Area */}
      {showAssignModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 99990, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <form onSubmit={handleSaveAssignment} style={{ background: 'var(--bg-surface, #fff)', borderRadius: '12px', padding: '1.25rem', width: '100%', maxWidth: '500px', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>Assign Salesperson Area</h3>
              <button type="button" onClick={() => setShowAssignModal(false)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <div>
              <label style={{ fontSize: '0.8rem', fontWeight: 600 }}>Location Name *</label>
              <select required value={assignForm.location_id} onChange={e => setAssignForm(p => ({ ...p, location_id: e.target.value }))} style={{ width: '100%', padding: '0.55rem', borderRadius: '7px', border: '1px solid var(--border-light)', marginTop: '0.25rem' }}>
                <option value="">Select Location Name</option>
                {locations.filter(l => l.status === 'ACTIVE').map(l => (
                  <option key={l.id} value={l.id}>{l.location_name} {l.district_name ? `(${l.district_name}, ${l.state_name || ''})` : ''}</option>
                ))}
              </select>
            </div>
            <div>
              <label style={{ fontSize: '0.8rem', fontWeight: 600 }}>Salesperson *</label>
              <select required value={assignForm.employee_id} onChange={e => setAssignForm(p => ({ ...p, employee_id: e.target.value }))} style={{ width: '100%', padding: '0.55rem', borderRadius: '7px', border: '1px solid var(--border-light)', marginTop: '0.25rem' }}>
                <option value="">Select Salesperson</option>
                {activeSalesMembers.map(m => (
                  <option key={m.user_id || m.id} value={m.user_id || m.id}>{m.emp_name} {m.emp_department ? `(${m.emp_department})` : ''}</option>
                ))}
              </select>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
              <div>
                <label style={{ fontSize: '0.8rem', fontWeight: 600 }}>Role in Area</label>
                <select value={assignForm.role_in_area} onChange={e => setAssignForm(p => ({ ...p, role_in_area: e.target.value }))} style={{ width: '100%', padding: '0.55rem', borderRadius: '7px', border: '1px solid var(--border-light)', marginTop: '0.25rem' }}>
                  <option value="NSM">NSM</option>
                  <option value="RSM">RSM</option>
                  <option value="ASM">ASM</option>
                  <option value="Sales Executive">Sales Executive</option>
                  <option value="Telecaller">Telecaller</option>
                </select>
              </div>
              <div>
                <label style={{ fontSize: '0.8rem', fontWeight: 600 }}>Ownership</label>
                <select value={assignForm.ownership_type} onChange={e => setAssignForm(p => ({ ...p, ownership_type: e.target.value }))} style={{ width: '100%', padding: '0.55rem', borderRadius: '7px', border: '1px solid var(--border-light)', marginTop: '0.25rem' }}>
                  <option value="PRIMARY">PRIMARY</option>
                  <option value="SECONDARY">SECONDARY</option>
                </select>
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
              <div>
                <label style={{ fontSize: '0.8rem', fontWeight: 600 }}>Effective From (IST)</label>
                <input type="date" value={assignForm.effective_from} onChange={e => setAssignForm(p => ({ ...p, effective_from: e.target.value }))} style={{ width: '100%', padding: '0.55rem', borderRadius: '7px', border: '1px solid var(--border-light)', marginTop: '0.25rem', boxSizing: 'border-box' }} />
              </div>
              <div>
                <label style={{ fontSize: '0.8rem', fontWeight: 600 }}>Effective To (Optional)</label>
                <input type="date" value={assignForm.effective_to} onChange={e => setAssignForm(p => ({ ...p, effective_to: e.target.value }))} style={{ width: '100%', padding: '0.55rem', borderRadius: '7px', border: '1px solid var(--border-light)', marginTop: '0.25rem', boxSizing: 'border-box' }} />
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', marginTop: '0.4rem' }}>
              <button type="button" onClick={() => setShowAssignModal(false)} style={{ padding: '0.5rem 1rem', borderRadius: '7px', border: '1px solid var(--border-light)', background: 'transparent', cursor: 'pointer' }}>Cancel</button>
              <button type="submit" style={{ padding: '0.5rem 1.2rem', borderRadius: '7px', border: 'none', background: '#0f766e', color: '#fff', fontWeight: 600, cursor: 'pointer' }}>Save Mapping</button>
            </div>
          </form>
        </div>
      )}

      {/* Modal 3: Set/Edit Salesperson Area Target */}
      {showTargetModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 99990, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <form onSubmit={handleSaveTarget} style={{ background: 'var(--bg-surface, #fff)', borderRadius: '12px', padding: '1.25rem', width: '100%', maxWidth: '560px', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>Set Salesperson Area Target</h3>
              <button type="button" onClick={() => setShowTargetModal(false)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
              <div>
                <label style={{ fontSize: '0.8rem', fontWeight: 600 }}>Salesperson *</label>
                <select required value={targetForm.employee_id} onChange={e => setTargetForm(p => ({ ...p, employee_id: e.target.value }))} style={{ width: '100%', padding: '0.55rem', borderRadius: '7px', border: '1px solid var(--border-light)', marginTop: '0.25rem' }}>
                  <option value="">Select Salesperson</option>
                  {activeSalesMembers.map(m => <option key={m.user_id || m.id} value={m.user_id || m.id}>{m.emp_name}</option>)}
                </select>
              </div>
              <div>
                <label style={{ fontSize: '0.8rem', fontWeight: 600 }}>Location Name *</label>
                <select required value={targetForm.location_id} onChange={e => setTargetForm(p => ({ ...p, location_id: e.target.value }))} style={{ width: '100%', padding: '0.55rem', borderRadius: '7px', border: '1px solid var(--border-light)', marginTop: '0.25rem' }}>
                  <option value="">Select Location Name</option>
                  {locations.filter(l => l.status === 'ACTIVE').map(l => (
                    <option key={l.id} value={l.id}>{l.location_name} {l.district_name ? `(${l.district_name})` : ''}</option>
                  ))}
                </select>
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
              <div>
                <label style={{ fontSize: '0.8rem', fontWeight: 600 }}>Period Type</label>
                <select value={targetForm.period_type} onChange={e => setTargetForm(p => ({ ...p, period_type: e.target.value, period_value: getDefaultPeriodValue(e.target.value) }))} style={{ width: '100%', padding: '0.55rem', borderRadius: '7px', border: '1px solid var(--border-light)', marginTop: '0.25rem' }}>
                  <option value="MONTH">Monthly</option>
                  <option value="QUARTER">Quarterly</option>
                  <option value="FINANCIAL_YEAR">Financial Year</option>
                </select>
              </div>
              <div>
                <label style={{ fontSize: '0.8rem', fontWeight: 600 }}>Period Value *</label>
                {targetForm.period_type === 'MONTH' ? (
                  <input required type="month" value={targetForm.period_value} onChange={e => setTargetForm(p => ({ ...p, period_value: e.target.value }))} style={{ width: '100%', padding: '0.5rem', borderRadius: '7px', border: '1px solid var(--border-light)', marginTop: '0.25rem', boxSizing: 'border-box' }} />
                ) : (
                  <input required type="text" value={targetForm.period_value} onChange={e => setTargetForm(p => ({ ...p, period_value: e.target.value }))} placeholder="FY26-27 or FY26-27-Q3" style={{ width: '100%', padding: '0.55rem', borderRadius: '7px', border: '1px solid var(--border-light)', marginTop: '0.25rem', boxSizing: 'border-box' }} />
                )}
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.65rem' }}>
              <div>
                <label style={{ fontSize: '0.76rem', fontWeight: 600 }}>Lead Target</label>
                <input type="number" min={0} value={targetForm.target_leads} onChange={e => setTargetForm(p => ({ ...p, target_leads: e.target.value }))} style={{ width: '100%', padding: '0.5rem', borderRadius: '7px', border: '1px solid var(--border-light)', marginTop: '0.2rem', boxSizing: 'border-box' }} />
              </div>
              <div>
                <label style={{ fontSize: '0.76rem', fontWeight: 600 }}>Conversion Target</label>
                <input type="number" min={0} value={targetForm.target_conversions} onChange={e => setTargetForm(p => ({ ...p, target_conversions: e.target.value }))} style={{ width: '100%', padding: '0.5rem', borderRadius: '7px', border: '1px solid var(--border-light)', marginTop: '0.2rem', boxSizing: 'border-box' }} />
              </div>
              <div>
                <label style={{ fontSize: '0.76rem', fontWeight: 600 }}>New Party Target</label>
                <input type="number" min={0} value={targetForm.target_new_parties} onChange={e => setTargetForm(p => ({ ...p, target_new_parties: e.target.value }))} style={{ width: '100%', padding: '0.5rem', borderRadius: '7px', border: '1px solid var(--border-light)', marginTop: '0.2rem', boxSizing: 'border-box' }} />
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
              <div>
                <label style={{ fontSize: '0.76rem', fontWeight: 600 }}>Order Qty Target</label>
                <input type="number" min={0} value={targetForm.target_orders} onChange={e => setTargetForm(p => ({ ...p, target_orders: e.target.value }))} style={{ width: '100%', padding: '0.5rem', borderRadius: '7px', border: '1px solid var(--border-light)', marginTop: '0.2rem', boxSizing: 'border-box' }} />
              </div>
              <div>
                <label style={{ fontSize: '0.76rem', fontWeight: 600 }}>Sales Amount Target (₹)</label>
                <input type="number" min={0} step="100" value={targetForm.target_sales_amount} onChange={e => setTargetForm(p => ({ ...p, target_sales_amount: e.target.value }))} style={{ width: '100%', padding: '0.5rem', borderRadius: '7px', border: '1px solid var(--border-light)', marginTop: '0.2rem', boxSizing: 'border-box' }} />
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', marginTop: '0.4rem' }}>
              <button type="button" onClick={() => setShowTargetModal(false)} style={{ padding: '0.5rem 1rem', borderRadius: '7px', border: '1px solid var(--border-light)', background: 'transparent', cursor: 'pointer' }}>Cancel</button>
              <button type="submit" style={{ padding: '0.5rem 1.2rem', borderRadius: '7px', border: 'none', background: '#0f766e', color: '#fff', fontWeight: 600, cursor: 'pointer' }}>Save Target</button>
            </div>
          </form>
        </div>
      )}

      {/* Modal 4: Bulk Upload (Locations or Area Targets) */}
      {showBulkModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 99990, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <div style={{ background: 'var(--bg-surface, #fff)', borderRadius: '12px', padding: '1.25rem', width: '100%', maxWidth: '620px', display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>
                {showBulkModal === 'locations' ? 'Bulk Upload Location Names (.xlsx / .csv)' : 'Bulk Upload Salesperson Area Targets (.xlsx / .csv)'}
              </h3>
              <button type="button" onClick={() => setShowBulkModal(null)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => handleDownloadBulkTemplate(showBulkModal)}
                style={{ padding: '0.5rem 0.9rem', borderRadius: '7px', border: '1px solid #0f766e', background: 'rgba(15,118,110,0.08)', color: '#0f766e', fontWeight: 600, fontSize: '0.82rem', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
              >
                <Download size={14} /> Download Excel Template (.xlsx)
              </button>
              <label style={{ padding: '0.5rem 0.9rem', borderRadius: '7px', border: '1px solid var(--border-light)', background: 'var(--bg-secondary)', fontWeight: 600, fontSize: '0.82rem', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                <FileSpreadsheet size={14} /> Choose Excel / CSV File
                <input type="file" accept=".xlsx,.xls,.csv" onChange={handleBulkFileChange} style={{ display: 'none' }} />
              </label>
            </div>
            {bulkFileName && (
              <div style={{ fontSize: '0.82rem', padding: '0.6rem 0.85rem', borderRadius: '8px', background: 'var(--bg-secondary, #f8fafc)', border: '1px solid var(--border-light)' }}>
                File: <strong>{bulkFileName}</strong> — Ready rows: <strong>{bulkRows.length}</strong>
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
              <button type="button" onClick={() => setShowBulkModal(null)} style={{ padding: '0.5rem 1rem', borderRadius: '7px', border: '1px solid var(--border-light)', background: 'transparent', cursor: 'pointer' }}>Cancel</button>
              <button
                type="button"
                disabled={bulkRows.length === 0 || bulkImporting}
                onClick={handleExecuteBulkUpload}
                style={{ padding: '0.5rem 1.2rem', borderRadius: '7px', border: 'none', background: '#0f766e', color: '#fff', fontWeight: 600, cursor: bulkRows.length === 0 || bulkImporting ? 'not-allowed' : 'pointer', opacity: bulkRows.length === 0 ? 0.5 : 1 }}
              >
                {bulkImporting ? 'Importing...' : `Import ${bulkRows.length} Rows`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal 5: Sync Existing Cities from Leads & Party Master */}
      {showBackfillModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 99990, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <div style={{ background: 'var(--bg-surface, #fff)', borderRadius: '12px', padding: '1.25rem', width: '100%', maxWidth: '640px', display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>Sync Existing Cities from Leads & Party Master</h3>
              <button type="button" onClick={() => setShowBackfillModal(false)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            {!backfillPreview ? (
              <div style={{ padding: '1.5rem', textAlign: 'center', color: 'var(--text-secondary)' }}>Scanning existing Leads & Parties (Dry Run)...</div>
            ) : (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.65rem' }}>
                  <div style={{ padding: '0.7rem', borderRadius: '8px', background: 'var(--bg-secondary)', textAlign: 'center' }}>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>Unique Unlinked Cities</div>
                    <div style={{ fontSize: '1.15rem', fontWeight: 800 }}>{backfillPreview.uniqueCities?.length || 0}</div>
                  </div>
                  <div style={{ padding: '0.7rem', borderRadius: '8px', background: 'var(--bg-secondary)', textAlign: 'center' }}>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>Leads to Link</div>
                    <div style={{ fontSize: '1.15rem', fontWeight: 800, color: '#2563eb' }}>{backfillPreview.totalLeadsToLink || 0}</div>
                  </div>
                  <div style={{ padding: '0.7rem', borderRadius: '8px', background: 'var(--bg-secondary)', textAlign: 'center' }}>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>Parties to Link</div>
                    <div style={{ fontSize: '1.15rem', fontWeight: 800, color: '#0f766e' }}>{backfillPreview.totalPartiesToLink || 0}</div>
                  </div>
                </div>
                <div style={{ maxHeight: '220px', overflow: 'auto', border: '1px solid var(--border-light)', borderRadius: '8px' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                    <thead>
                      <tr style={{ background: 'var(--bg-secondary)' }}>
                        <th style={{ padding: '0.45rem 0.65rem', textAlign: 'left' }}>Location Name</th>
                        <th style={{ padding: '0.45rem 0.65rem', textAlign: 'left' }}>District / State</th>
                        <th style={{ padding: '0.45rem 0.65rem', textAlign: 'right' }}>Leads</th>
                        <th style={{ padding: '0.45rem 0.65rem', textAlign: 'right' }}>Parties</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(backfillPreview.uniqueCities || []).slice(0, 100).map((c, idx) => (
                        <tr key={idx} style={{ borderTop: '1px solid var(--border-light)' }}>
                          <td style={{ padding: '0.4rem 0.65rem', fontWeight: 600 }}>{c.location_name}</td>
                          <td style={{ padding: '0.4rem 0.65rem', color: 'var(--text-secondary)' }}>{[c.district_name, c.state_name].filter(Boolean).join(', ') || '—'}</td>
                          <td style={{ padding: '0.4rem 0.65rem', textAlign: 'right' }}>{c.leads_count}</td>
                          <td style={{ padding: '0.4rem 0.65rem', textAlign: 'right' }}>{c.parties_count}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
              <button type="button" onClick={() => setShowBackfillModal(false)} style={{ padding: '0.5rem 1rem', borderRadius: '7px', border: '1px solid var(--border-light)', background: 'transparent', cursor: 'pointer' }}>Close</button>
              <button
                type="button"
                disabled={!backfillPreview || backfillRunning || ((backfillPreview?.totalLeadsToLink || 0) + (backfillPreview?.totalPartiesToLink || 0) === 0)}
                onClick={handleExecuteBackfill}
                style={{ padding: '0.5rem 1.2rem', borderRadius: '7px', border: 'none', background: '#0284c7', color: '#fff', fontWeight: 600, cursor: 'pointer' }}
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
