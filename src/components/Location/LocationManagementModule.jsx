'use client';

import './LocationManagementLayout.css';
import MobileTableView, { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import { useCRMPageSize, useCRMResizableTable } from '@/components/common/CRMDesignSystem';
import { ColumnResizer } from '@/utils/tableColumnResize';
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Globe, MapPin, Plus, Search, CheckCircle2, FileSpreadsheet,
  ArrowRight, Upload, Trash2, Power, RefreshCw, X, AlertCircle
} from 'lucide-react';
import Papa from 'papaparse';
import {
  getLocationExplorer,
  getZonesCentral,
  createZoneCentral,
  updateZoneCentral,
  deleteZoneCentral,
  getStatesCentral,
  getDistrictsCentral,
  getSubdistrictsCentral,
  getBlocksCentral,
  getSettlementsCentral,
  getPostOfficesCentral,
  createStateCentral,
  updateStateCentral,
  deleteStateCentral,
  createDistrictCentral,
  updateDistrictCentral,
  deleteDistrictCentral,
  createSubdistrictCentral,
  updateSubdistrictCentral,
  deleteSubdistrictCentral,
  createBlockCentral,
  updateBlockCentral,
  deleteBlockCentral,
  createSettlementCentral,
  updateSettlementCentral,
  deleteSettlementCentral,
  createPostOfficeCentral,
  updatePostOfficeCentral,
  deletePostOfficeCentral,
  getLocationAliasesCentral,
  createLocationAliasCentral,
  updateLocationAliasCentral,
  deleteLocationAliasCentral,
  resolveLocationAliasCentral,
  toggleLocationStatusCentral,
  getLocationChangeHistoryCentral,
  submitLocationRequest,
  getPendingLocationRequests,
  processLocationRequest,
  createImportBatchCentral,
  processImportStagingRows,
  getImportBatchesCentral,
  exportAllLocationsCentral,
  importBulkLocationsCentral
} from '@/app/actions/centralLocationMaster';
import { filterVisibleSubTabs, getSubItemPermissions, checkIsMasterAdmin } from '@/utils/permissionUtils';

const DEFAULT_COUNTRY_ID = '00000000-0000-0000-0000-000000000001';

const ALL_LOCATION_TABS = [
  { id: 'explorer', label: 'Explorer' },
  { id: 'zones', label: 'Zones' },
  { id: 'states', label: 'States' },
  { id: 'districts', label: 'Districts' },
  { id: 'subdistricts', label: 'Tehsils' },
  { id: 'blocks', label: 'Blocks' },
  { id: 'settlements', label: 'Cities' },
  { id: 'post_offices', label: 'PIN / PO' },
  { id: 'aliases', label: 'Aliases' },
  { id: 'requests', label: 'Requests' },
  { id: 'history', label: 'History' }
];

const SUBDISTRICT_TYPE_OPTIONS = [
  { value: 'TEHSIL', label: 'Tehsil' },
  { value: 'SUB_DISTRICT', label: 'Sub-District / Subdivision' },
  { value: 'TALUKA', label: 'Taluka' },
  { value: 'MANDAL', label: 'Mandal' },
  { value: 'CIRCLE', label: 'Circle' },
  { value: 'REVENUE_DIVISION', label: 'Revenue Division' },
  { value: 'OTHER', label: 'Other' }
];

const SETTLEMENT_TYPE_OPTIONS = [
  { value: 'CITY', label: 'City' },
  { value: 'TOWN', label: 'Town' },
  { value: 'VILLAGE', label: 'Village' },
  { value: 'MUNICIPALITY', label: 'Municipality' },
  { value: 'NAGAR_PANCHAYAT', label: 'Nagar Panchayat' },
  { value: 'CENSUS_TOWN', label: 'Census Town' },
  { value: 'OTHER', label: 'Other' }
];

const ALIAS_TYPE_OPTIONS = ['DISTRICT', 'STATE', 'SUBDISTRICT', 'BLOCK', 'SETTLEMENT', 'POST_OFFICE'];

const DIRECTORY_TABLES = {
  zones: {
    id: 'Location/LocationManagementModule-0',
    title: 'Zones Master Directory',
    searchFields: ['zone_name', 'zone_code', 'description'],
    columns: [
      ['number', '#', 56, 48],
      ['code', 'Zone Code', 120, 96],
      ['name', 'Zone Name', 175, 130],
      ['states', 'Coverage', 200, 140],
      ['desc', 'Description / Coverage', 260, 160],
      ['status', 'Status', 88, 76],
      ['actions', 'Actions', 190, 150],
    ],
  },
  states: {
    id: 'Location/LocationManagementModule-1',
    title: 'States & Union Territories',
    searchFields: ['state_name', 'state_code', 'official_code', 'state_lgd_code', 'capital', 'state_type'],
    columns: [
      ['number', '#', 56, 48],
      ['code', 'LGD Code', 96, 82],
      ['name', 'State / UT Name', 180, 136],
      ['shortCode', 'Short Code', 108, 88],
      ['capital', 'Capital', 124, 96],
      ['type', 'Type', 124, 96],
      ['status', 'Status', 88, 76],
      ['actions', 'Actions', 240, 180],
    ],
  },
  districts: {
    id: 'Location/LocationManagementModule-2',
    title: 'Districts Master Directory',
    searchFields: ['district_name', 'district_code', 'official_code', 'lgd_code', 'state_name'],
    columns: [
      ['number', '#', 56, 48],
      ['code', 'LGD Code', 96, 82],
      ['name', 'District Name', 180, 136],
      ['shortCode', 'Short Code', 106, 88],
      ['state', 'State Name', 148, 110],
      ['status', 'Status', 88, 76],
      ['actions', 'Actions', 230, 175],
    ],
  },
  subdistricts: {
    id: 'Location/LocationManagementModule-3',
    title: 'Tehsil / Sub-District Directory',
    searchFields: ['subdistrict_name', 'subdistrict_code', 'subdistrict_short_name', 'subdistrict_type'],
    columns: [
      ['number', '#', 56, 48],
      ['code', 'Sub-District Code', 132, 100],
      ['type', 'Type', 126, 98],
      ['name', 'Sub-District Name', 180, 136],
      ['shortCode', 'Short Name', 112, 92],
      ['status', 'Status', 88, 76],
      ['actions', 'Actions', 190, 150],
    ],
  },
  blocks: {
    id: 'Location/LocationManagementModule-4',
    title: 'Development Blocks Master',
    searchFields: ['block_name', 'block_code', 'block_short_name'],
    columns: [
      ['number', '#', 56, 48],
      ['code', 'Block Code', 118, 88],
      ['name', 'Block Name', 184, 136],
      ['shortCode', 'Short Name', 126, 96],
      ['status', 'Status', 88, 76],
      ['actions', 'Actions', 190, 150],
    ],
  },
  settlements: {
    id: 'Location/LocationManagementModule-5',
    title: 'Cities, Towns & Villages Master',
    searchFields: ['settlement_name', 'settlement_code', 'settlement_type', 'pin_code'],
    columns: [
      ['number', '#', 56, 48],
      ['code', 'Code', 110, 86],
      ['name', 'Name', 185, 136],
      ['type', 'Type', 122, 96],
      ['pin', 'PIN', 96, 80],
      ['status', 'Status', 88, 76],
      ['actions', 'Actions', 190, 150],
    ],
  },
  post_offices: {
    id: 'Location/LocationManagementModule-6',
    title: 'PIN Codes & Post Offices Directory',
    searchFields: ['pin_code', 'post_office_name', 'post_office_type', 'delivery_status', 'district_name', 'settlement_name'],
    columns: [
      ['number', '#', 56, 48],
      ['pin', 'PIN Code', 96, 80],
      ['name', 'Post Office Name', 210, 140],
      ['type', 'Type / Delivery', 128, 96],
      ['district', 'District / State', 165, 118],
      ['status', 'Status', 88, 76],
      ['actions', 'Actions', 190, 150],
    ],
  },
  aliases: {
    id: 'Location/LocationManagementModule-7',
    title: 'Location Aliases Directory',
    searchFields: ['alias_name', 'official_name', 'location_type', 'source'],
    columns: [
      ['number', '#', 56, 48],
      ['alias', 'Alias / Variant', 175, 130],
      ['official', 'Official Name', 175, 130],
      ['type', 'Type', 118, 90],
      ['source', 'Source', 112, 86],
      ['status', 'Status', 88, 76],
      ['actions', 'Actions', 190, 150],
    ],
  },
  history: {
    id: 'Location/LocationManagementModule-8',
    title: 'Location Change History',
    searchFields: ['location_type', 'change_type', 'reason'],
    columns: [
      ['number', '#', 56, 48],
      ['at', 'Changed At', 155, 120],
      ['type', 'Entity Type', 118, 92],
      ['action', 'Change Type', 122, 96],
      ['diff', 'Values (Old → New)', 240, 160],
      ['reason', 'Reason / Note', 180, 120],
    ],
  },
};

const isActiveLocation = row => row.is_active !== false && row.status !== 'INACTIVE';

function StatusBadge({ row }) {
  const active = row?.status ? String(row.status).toUpperCase() !== 'INACTIVE' : row?.is_active !== false;
  return (
    <span className={
      active
        ? 'text-[0.74rem] font-bold px-2 py-0.5 rounded bg-[var(--spc-view-success-bg,#dcfce7)] text-[var(--spc-view-success,#15803d)] border border-solid border-[var(--spc-view-success-border,#bbf7d0)]'
        : 'text-[0.74rem] font-bold px-2 py-0.5 rounded bg-[var(--spc-view-danger-bg,#fef2f2)] text-[var(--spc-view-danger,#b91c1c)] border border-solid border-[var(--spc-view-danger-border,#fecaca)]'
    }>
      {active ? 'Active' : 'Inactive'}
    </span>
  );
}

function LocationDirectory({ table, rows, scope, selectPrompt, loading, toolbar, renderRow }) {
  const [view, setView] = useTableViewPreference(table.id);
  const [search, setSearch] = useState('');
  const [pagination, setPagination] = useState({ scope, page: 1 });
  const setPage = useCallback(page => setPagination({ scope, page }), [scope]);
  const [pageSize, changePageSize] = useCRMPageSize(setPage);
  const defaultWidths = useMemo(() => Object.fromEntries(table.columns.map(([key, , width]) => [key, width])), [table]);
  const minimums = useMemo(() => Object.fromEntries(table.columns.map(([key, , , minimum]) => [key, minimum])), [table]);
  const term = search.trim().toLowerCase();

  const filtered = useMemo(() => {
    if (selectPrompt) return [];
    return term
      ? rows.filter(row => table.searchFields.some(field => String(row[field] ?? '').toLowerCase().includes(term)))
      : rows;
  }, [rows, selectPrompt, table, term]);

  const totalPages = pageSize === 100000 ? 1 : Math.max(1, Math.ceil(filtered.length / pageSize));
  const page = Math.min(pagination.scope === scope ? pagination.page : 1, totalPages);
  const isTable = view === 'table';
  const showRecords = filtered.length > 0;
  const start = isTable ? (page - 1) * pageSize : 0;
  const visibleRows = isTable && pageSize !== 100000 ? filtered.slice(start, start + pageSize) : filtered;
  const sizing = useCRMResizableTable(table.id + '-column-widths', defaultWidths, minimums, isTable && showRecords);
  const emptyText = selectPrompt || (loading ? 'Loading locations…' : term ? 'No locations match your search.' : 'No locations found.');

  return (
    <>
      <div className="location-master__toolbar">
        <label className="location-master__search">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            aria-label={`Search ${table.title}`}
            placeholder="Search locations…"
            value={search}
            disabled={Boolean(selectPrompt)}
            onChange={event => { setSearch(event.target.value); setPage(1); }}
            className="border-0 outline-none"
          />
        </label>
        {toolbar}
        <TableViewToggle view={view} onChange={setView} />
      </div>
      {showRecords ? (
        <div
          ref={sizing.attachContainer}
          className={isTable ? 'location-master__table-scroll' : undefined}
          role={isTable ? 'region' : undefined}
          aria-label={isTable ? table.title : undefined}
          aria-busy={loading}
          tabIndex={isTable ? 0 : undefined}
        >
          <MobileTableView id={table.id} key={JSON.stringify([scope, term, view])} view={view} hideToggle>
            <table data-column-resize-managed="true" className="location-master__table" aria-label={table.title} style={{ minWidth: sizing.getTotalTableWidth() }}>
              <thead>
                <tr>
                  {table.columns.map(([key, label], index) => {
                    const last = index === table.columns.length - 1;
                    return (
                      <th key={key} scope="col" style={{ width: last ? undefined : sizing.colWidths[key], minWidth: minimums[key] }}>
                        {label}
                        {!last && <ColumnResizer colKey={key} isResizing={sizing.resizingCol === key}
                          onResizeStart={sizing.handleResizeStart} onReset={sizing.resetColWidth} />}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>{visibleRows.map((row, index) => renderRow(row, start + index))}</tbody>
            </table>
          </MobileTableView>
        </div>
      ) : (
        <div role="status" className="location-master__empty">{emptyText}</div>
      )}
      {isTable && !selectPrompt && (
        <StandardTablePagination currentPage={page} totalRecords={filtered.length} pageSize={pageSize}
          onPageChange={setPage} onPageSizeChange={changePageSize} />
      )}
    </>
  );
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function formatDiffPreview(oldVal, newVal) {
  const safeStr = (v) => {
    if (!v || typeof v !== 'object') return '—';
    const parts = [];
    if (v.name || v.settlement_name || v.post_office_name || v.alias_name) parts.push(v.name || v.settlement_name || v.post_office_name || v.alias_name);
    if (v.code) parts.push(`code:${v.code}`);
    if (v.pin_code || v.pincode) parts.push(`PIN:${v.pin_code || v.pincode}`);
    if (v.status) parts.push(v.status);
    if (v.totalProcessed !== undefined) parts.push(`rows:${v.totalProcessed}`);
    return parts.join(' · ') || JSON.stringify(v).slice(0, 80);
  };
  if (oldVal && newVal) return `${safeStr(oldVal)} → ${safeStr(newVal)}`;
  if (newVal) return safeStr(newVal);
  if (oldVal) return `Removed: ${safeStr(oldVal)}`;
  return '—';
}

// A slow response for a prior parent must not populate the newly selected district.
function useSelectionGuard() {
  const latest = useRef(0);
  return useCallback(() => {
    const request = ++latest.current;
    return () => request === latest.current;
  }, []);
}

export default function LocationManagementModule({ moduleAccess = {}, userRole = '' }) {
  const locModuleId = moduleAccess['location_master'] ? 'location_master' : 'location_territory';
  const visibleTabs = useMemo(
    () => filterVisibleSubTabs(moduleAccess, userRole, locModuleId, ALL_LOCATION_TABS),
    [moduleAccess, userRole, locModuleId]
  );

  const [selectedTab, setActiveTab] = useState(() => visibleTabs[0]?.id || 'explorer');
  const activeTab = visibleTabs.length > 0 && visibleTabs.some(t => t.id === selectedTab)
    ? selectedTab
    : (visibleTabs[0]?.id || 'explorer');

  const perms = useMemo(
    () => getSubItemPermissions(moduleAccess, userRole, locModuleId, activeTab),
    [moduleAccess, userRole, locModuleId, activeTab]
  );
  const isMasterAdmin = useMemo(
    () => checkIsMasterAdmin(moduleAccess, userRole),
    [moduleAccess, userRole]
  );
  // Global master tables (States, Districts, Tehsils, Blocks, Cities, PIN/PO, Aliases, Bulk Import, Approvals)
  // are Master Admin only so one tenant cannot corrupt shared geography for other tenants.
  const canManageGlobal = isMasterAdmin;
  const canAdd = perms.add === true;
  const canEdit = perms.edit === true;
  const canDelete = perms.delete === true;

  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState(null); // { type: 'success'|'error', text: '' }

  const showNotice = useCallback((type, text) => {
    setNotice({ type, text });
    if (type === 'success') {
      setTimeout(() => setNotice(prev => (prev?.text === text ? null : prev)), 5000);
    }
  }, []);

  // Core master lists
  const [explorerData, setExplorerData] = useState(null);
  const [zonesList, setZonesList] = useState([]);
  const [zonesAvailable, setZonesAvailable] = useState(true);
  const [zonesMessage, setZonesMessage] = useState('');
  const [statesList, setStatesList] = useState([]);
  const [selectedStateId, setSelectedStateId] = useState('');
  const [districtsList, setDistrictsList] = useState([]);
  const [selectedDistrictId, setSelectedDistrictId] = useState('');
  const [selectedDistrictObj, setSelectedDistrictObj] = useState(null);

  const [subdistrictsList, setSubdistrictsList] = useState([]);
  const [blocksList, setBlocksList] = useState([]);
  const [settlementsList, setSettlementsList] = useState([]);
  const [postOfficesList, setPostOfficesList] = useState([]);
  const [pinLookupQuery, setPinLookupQuery] = useState('');

  // Aliases state
  const [aliasesList, setAliasesList] = useState([]);
  const [aliasTestInput, setAliasTestInput] = useState('');
  const [aliasTestType, setAliasTestType] = useState('DISTRICT');
  const [aliasTestResult, setAliasTestResult] = useState(null);

  // Requests state
  const [pendingRequests, setPendingRequests] = useState([]);
  const [requestStatusFilter, setRequestStatusFilter] = useState('PENDING');
  const [requestRemarks, setRequestRemarks] = useState({});

  // History state
  const [historyRows, setHistoryRows] = useState([]);
  const [historyAvailable, setHistoryAvailable] = useState(true);
  const [historyMessage, setHistoryMessage] = useState('');
  const [historyTypeFilter, setHistoryTypeFilter] = useState('ALL');
  const [historyActionFilter, setHistoryActionFilter] = useState('ALL');

  // Import modal & staging state
  const [showImportModal, setShowImportModal] = useState(false);
  const [importFile, setImportFile] = useState(null);
  const [parsedImportRows, setParsedImportRows] = useState([]);
  const [importPreview, setImportPreview] = useState(null);
  const [importSummary, setImportSummary] = useState(null);
  const [importBatches, setImportBatches] = useState([]);
  const [batchesAvailable, setBatchesAvailable] = useState(true);
  const [importModalError, setImportModalError] = useState('');

  // Explorer sidebar searches
  const [stateSearch, setStateSearch] = useState('');
  const [districtSearch, setDistrictSearch] = useState('');

  // Modals
  const [showAddStateModal, setShowAddStateModal] = useState(false);
  const [stateForm, setStateForm] = useState({ state_name: '', state_lgd_code: '', state_short_name: '', state_type: 'STATE', capital: '' });

  const [showAddDistrictModal, setShowAddDistrictModal] = useState(false);
  const [districtForm, setDistrictForm] = useState({ district_name: '', district_lgd_code: '', district_short_name: '' });

  const [showAddSubdistrictModal, setShowAddSubdistrictModal] = useState(false);
  const [subdistrictForm, setSubdistrictForm] = useState({ subdistrict_name: '', subdistrict_code: '', subdistrict_short_name: '', subdistrict_type: 'TEHSIL' });

  const [showAddBlockModal, setShowAddBlockModal] = useState(false);
  const [blockForm, setBlockForm] = useState({ block_name: '', block_code: '', block_short_name: '' });

  const [showSettlementModal, setShowSettlementModal] = useState(false);
  const [settlementForm, setSettlementForm] = useState({ id: null, settlement_name: '', settlement_code: '', settlement_type: 'VILLAGE', pin_code: '', subdistrict_id: '', block_id: '' });

  const [showPostOfficeModal, setShowPostOfficeModal] = useState(false);
  const [postOfficeForm, setPostOfficeForm] = useState({ id: null, post_office_name: '', pin_code: '', post_office_type: '', delivery_status: '', settlement_id: '' });

  const [showAliasModal, setShowAliasModal] = useState(false);
  const [aliasForm, setAliasForm] = useState({ id: null, alias_name: '', official_name: '', location_type: 'DISTRICT', canonical_location_id: '', source: 'ADMIN' });

  const [showRequestLocationModal, setShowRequestLocationModal] = useState(false);
  const [requestLocForm, setRequestLocForm] = useState({ requested_location_type: 'DISTRICT', state_id: '', district_id: '', proposed_name: '', proposed_pin_code: '', reason: '' });
  const [requestSubmitting, setRequestSubmitting] = useState(false);

  const [showZoneModal, setShowZoneModal] = useState(false);
  const [zoneForm, setZoneForm] = useState({ id: null, zone_code: '', zone_name: '', description: '', is_global: false, state_ids: [], district_ids: [], subdistrict_ids: [], block_ids: [] });
  const [zoneStateSearch, setZoneStateSearch] = useState('');
  const [zonePickerStateId, setZonePickerStateId] = useState('');
  const [zonePickerDistrictId, setZonePickerDistrictId] = useState('');
  const [zonePickerDistricts, setZonePickerDistricts] = useState([]);
  const [zonePickerSubdistricts, setZonePickerSubdistricts] = useState([]);
  const [zonePickerBlocks, setZonePickerBlocks] = useState([]);
  const [zoneLabels, setZoneLabels] = useState({ districts: {}, subdistricts: {}, blocks: {} });

  // Edit modal for State/District/Subdistrict/Block
  const [editingItem, setEditingItem] = useState(null);
  const [editForm, setEditForm] = useState({ name: '', lgd_code: '', short_name: '', sub_type: 'TEHSIL', state_type: 'STATE', capital: '', reason: '' });

  const loadInitialData = useCallback(async () => {
    setLoading(true);
    try {
      const [exp, stList] = await Promise.all([
        getLocationExplorer(),
        getStatesCentral(DEFAULT_COUNTRY_ID)
      ]);
      setExplorerData(exp);
      setStatesList(stList || []);
    } catch (e) {
      showNotice('error', 'Failed to load location data: ' + e.message);
    }
    setLoading(false);
  }, [showNotice]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(async () => {
      if (!active) return;
      await loadInitialData();
    });
    return () => { active = false; };
  }, [loadInitialData]);

  const loadZones = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getZonesCentral(true);
      setZonesList(res?.rows || []);
      setZonesAvailable(res?.available !== false);
      setZonesMessage(res?.message || '');
    } catch (e) {
      showNotice('error', 'Failed to load zones: ' + e.message);
    }
    setLoading(false);
  }, [showNotice]);

  const loadAliases = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await getLocationAliasesCentral('', true);
      setAliasesList(rows || []);
    } catch (e) {
      showNotice('error', 'Failed to load aliases: ' + e.message);
    }
    setLoading(false);
  }, [showNotice]);

  const loadRequests = useCallback(async (statusFilter = requestStatusFilter) => {
    setLoading(true);
    try {
      const reqs = await getPendingLocationRequests(statusFilter);
      setPendingRequests(reqs || []);
    } catch (e) {
      showNotice('error', 'Failed to load requests: ' + e.message);
    }
    setLoading(false);
  }, [requestStatusFilter, showNotice]);

  const loadHistory = useCallback(async (locType = historyTypeFilter, actType = historyActionFilter) => {
    setLoading(true);
    try {
      const res = await getLocationChangeHistoryCentral({ location_type: locType, change_type: actType }, 1, 100);
      setHistoryRows(res?.rows || []);
      setHistoryAvailable(res?.available !== false);
      setHistoryMessage(res?.message || '');
    } catch (e) {
      showNotice('error', 'Failed to load history: ' + e.message);
    }
    setLoading(false);
  }, [historyTypeFilter, historyActionFilter, showNotice]);

  const loadImportBatches = useCallback(async () => {
    try {
      const res = await getImportBatchesCentral(15);
      setImportBatches(res?.rows || []);
      setBatchesAvailable(res?.available !== false);
    } catch {}
  }, []);

  const refreshStats = useCallback(async () => {
    try {
      const exp = await getLocationExplorer();
      setExplorerData(exp);
    } catch {}
  }, []);

  const startSelection = useSelectionGuard();
  const handleStateClick = async (st) => {
    const isCurrent = startSelection();
    setDistrictSearch('');
    const stId = typeof st === 'object' ? st?.id : st;
    const stName = typeof st === 'object' ? st?.state_name : null;

    setSelectedStateId(stId || '');
    setSelectedDistrictId('');
    setSelectedDistrictObj(null);
    setDistrictsList([]);
    setSubdistrictsList([]);
    setBlocksList([]);
    setSettlementsList([]);
    setPostOfficesList([]);

    if (!stId) { setLoading(false); return; }
    setLoading(true);
    try {
      const dists = await getDistrictsCentral(stId, stName);
      if (!isCurrent()) return;
      setDistrictsList(dists || []);
    } catch (e) {
      if (!isCurrent()) return;
      showNotice('error', 'Failed to load districts: ' + e.message);
    }
    setLoading(false);
  };

  const handleDistrictClick = async (dist) => {
    const isCurrent = startSelection();
    const dId = typeof dist === 'object' ? dist?.id : dist;
    const dName = typeof dist === 'object' ? (dist?.name || dist?.district_name) : null;

    setSelectedDistrictId(dId || '');
    setSelectedDistrictObj(typeof dist === 'object' ? dist : null);
    setSubdistrictsList([]);
    setBlocksList([]);
    setSettlementsList([]);
    setPostOfficesList([]);
    if (!dId) { setLoading(false); return; }

    setLoading(true);
    try {
      const [subs, blks, setts, pos] = await Promise.all([
        getSubdistrictsCentral(dId, dName),
        getBlocksCentral(dId, dName),
        getSettlementsCentral(dId, null, null, '', true),
        getPostOfficesCentral('', dId, true)
      ]);
      if (!isCurrent()) return;
      setSubdistrictsList(subs || []);
      setBlocksList(blks || []);
      setSettlementsList(setts || []);
      setPostOfficesList(pos || []);
    } catch (e) {
      if (!isCurrent()) return;
      showNotice('error', 'Failed to load district details: ' + e.message);
    }
    setLoading(false);
  };

  useEffect(() => {
    let active = true;
    Promise.resolve().then(async () => {
      if (!active) return;
      if (activeTab === 'zones') await loadZones();
      else if (activeTab === 'requests') await loadRequests(requestStatusFilter);
      else if (activeTab === 'aliases') await loadAliases();
      else if (activeTab === 'history') await loadHistory(historyTypeFilter, historyActionFilter);
    });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  const handleTabChange = (tabId) => {
    setActiveTab(tabId);
  };

  const handleHeaderAddClick = () => {
    if (activeTab === 'zones') {
      openZoneModal(null);
    } else if (activeTab === 'districts' && selectedStateId) setShowAddDistrictModal(true);
    else if (activeTab === 'subdistricts' && selectedDistrictId) setShowAddSubdistrictModal(true);
    else if (activeTab === 'blocks' && selectedDistrictId) setShowAddBlockModal(true);
    else if (activeTab === 'settlements' && selectedDistrictId) {
      setSettlementForm({ id: null, settlement_name: '', settlement_code: '', settlement_type: 'VILLAGE', pin_code: '', subdistrict_id: '', block_id: '' });
      setShowSettlementModal(true);
    } else if (activeTab === 'post_offices' && selectedDistrictId) {
      setPostOfficeForm({ id: null, post_office_name: '', pin_code: '', post_office_type: '', delivery_status: '', settlement_id: '' });
      setShowPostOfficeModal(true);
    } else if (activeTab === 'aliases') {
      setAliasForm({ id: null, alias_name: '', official_name: '', location_type: 'DISTRICT', canonical_location_id: selectedDistrictId || '', source: 'ADMIN' });
      setShowAliasModal(true);
    } else {
      setShowAddStateModal(true);
    }
  };

  const startEditing = (type, item) => {
    setEditingItem({ type, data: item });
    const lgd = item.official_code || item.state_lgd_code || item.lgd_code || item.subdistrict_code || item.block_code || '';
    const short = item.short_name || item.state_code || item.district_code || item.subdistrict_short_name || item.block_short_name || '';
    setEditForm({
      name: item.name || item.state_name || item.district_name || item.subdistrict_name || item.block_name || '',
      lgd_code: lgd,
      short_name: short,
      sub_type: item.subdistrict_type || 'TEHSIL',
      state_type: item.state_type || 'STATE',
      capital: item.capital && item.capital !== '—' ? item.capital : '',
      reason: ''
    });
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editingItem) return;
    try {
      if (editingItem.type === 'STATE') {
        const updated = await updateStateCentral(editingItem.data.id, {
          state_name: editForm.name,
          state_short_name: editForm.short_name,
          state_lgd_code: editForm.lgd_code,
          state_type: editForm.state_type,
          capital: editForm.capital,
          change_reason: editForm.reason
        });
        setStatesList(prev => prev.map(st => st.id === editingItem.data.id ? { ...st, ...updated } : st));
        showNotice('success', `State "${updated.state_name}" updated.`);
      } else if (editingItem.type === 'DISTRICT') {
        const updated = await updateDistrictCentral(editingItem.data.id, {
          district_name: editForm.name,
          district_code: editForm.short_name,
          district_lgd_code: editForm.lgd_code,
          change_reason: editForm.reason
        });
        setDistrictsList(prev => prev.map(d => d.id === editingItem.data.id ? { ...d, ...updated, state_name: d.state_name } : d));
        if (selectedDistrictId === editingItem.data.id) {
          setSelectedDistrictObj(prev => prev ? { ...prev, ...updated } : null);
        }
        showNotice('success', `District "${updated.district_name}" updated.`);
      } else if (editingItem.type === 'SUBDISTRICT' || editingItem.type === 'TEHSIL') {
        const updated = await updateSubdistrictCentral(editingItem.data.id, {
          subdistrict_name: editForm.name,
          subdistrict_code: editForm.lgd_code,
          subdistrict_short_name: editForm.short_name,
          subdistrict_type: editForm.sub_type,
          change_reason: editForm.reason
        });
        setSubdistrictsList(prev => prev.map(s => s.id === editingItem.data.id ? { ...s, ...updated } : s));
        showNotice('success', `Sub-District "${updated.subdistrict_name}" updated.`);
      } else if (editingItem.type === 'BLOCK') {
        const updated = await updateBlockCentral(editingItem.data.id, {
          block_name: editForm.name,
          block_code: editForm.lgd_code,
          block_short_name: editForm.short_name,
          change_reason: editForm.reason
        });
        setBlocksList(prev => prev.map(b => b.id === editingItem.data.id ? { ...b, ...updated } : b));
        showNotice('success', `Block "${updated.block_name}" updated.`);
      }
      setEditingItem(null);
    } catch (err) {
      showNotice('error', 'Update failed: ' + err.message);
    }
  };

  const handleToggleStatus = async (locationType, row) => {
    const currentlyActive = row?.status ? String(row.status).toUpperCase() !== 'INACTIVE' : row?.is_active !== false;
    const nextActive = !currentlyActive;
    try {
      await toggleLocationStatusCentral(locationType, row.id, nextActive);
      const patch = { is_active: nextActive, status: nextActive ? 'ACTIVE' : 'INACTIVE' };
      if (locationType === 'ZONE') setZonesList(prev => prev.map(x => x.id === row.id ? { ...x, ...patch } : x));
      else if (locationType === 'STATE') setStatesList(prev => prev.map(x => x.id === row.id ? { ...x, ...patch } : x));
      else if (locationType === 'DISTRICT') setDistrictsList(prev => prev.map(x => x.id === row.id ? { ...x, ...patch } : x));
      else if (locationType === 'SUBDISTRICT') setSubdistrictsList(prev => prev.map(x => x.id === row.id ? { ...x, ...patch } : x));
      else if (locationType === 'BLOCK') setBlocksList(prev => prev.map(x => x.id === row.id ? { ...x, ...patch } : x));
      else if (locationType === 'SETTLEMENT') setSettlementsList(prev => prev.map(x => x.id === row.id ? { ...x, ...patch } : x));
      else if (locationType === 'POST_OFFICE') setPostOfficesList(prev => prev.map(x => x.id === row.id ? { ...x, ...patch } : x));
      else if (locationType === 'ALIAS') setAliasesList(prev => prev.map(x => x.id === row.id ? { ...x, ...patch } : x));
      if (['STATE', 'DISTRICT', 'SUBDISTRICT', 'BLOCK'].includes(locationType)) {
        if (locationType === 'DISTRICT') await loadInitialData();
        else await refreshStats();
      }
      showNotice('success', `Marked as ${nextActive ? 'Active' : 'Inactive'}.`);
    } catch (err) {
      showNotice('error', 'Status update failed: ' + err.message);
    }
  };

  const handleDelete = async (locationType, row, label) => {
    if (!window.confirm(`Delete "${label}"? This cannot be undone.`)) return;
    try {
      if (locationType === 'ZONE') {
        await deleteZoneCentral(row.id);
        setZonesList(prev => prev.filter(x => x.id !== row.id));
      } else if (locationType === 'STATE') {
        await deleteStateCentral(row.id);
        setStatesList(prev => prev.filter(x => x.id !== row.id));
        if (selectedStateId === row.id) handleStateClick('');
      } else if (locationType === 'DISTRICT') {
        await deleteDistrictCentral(row.id);
        setDistrictsList(prev => prev.filter(x => x.id !== row.id));
        if (selectedDistrictId === row.id) handleDistrictClick('');
      } else if (locationType === 'SUBDISTRICT') {
        await deleteSubdistrictCentral(row.id);
        setSubdistrictsList(prev => prev.filter(x => x.id !== row.id));
      } else if (locationType === 'BLOCK') {
        await deleteBlockCentral(row.id);
        setBlocksList(prev => prev.filter(x => x.id !== row.id));
      } else if (locationType === 'SETTLEMENT') {
        await deleteSettlementCentral(row.id);
        setSettlementsList(prev => prev.filter(x => x.id !== row.id));
      } else if (locationType === 'POST_OFFICE') {
        await deletePostOfficeCentral(row.id);
        setPostOfficesList(prev => prev.filter(x => x.id !== row.id));
      } else if (locationType === 'ALIAS') {
        await deleteLocationAliasCentral(row.id);
        setAliasesList(prev => prev.filter(x => x.id !== row.id));
      }
      refreshStats();
      showNotice('success', `Deleted "${label}".`);
    } catch (err) {
      showNotice('error', 'Delete failed: ' + err.message);
    }
  };

  const openZoneModal = (zone = null) => {
    setZoneStateSearch('');
    setZonePickerStateId('');
    setZonePickerDistrictId('');
    setZonePickerDistricts([]);
    setZonePickerSubdistricts([]);
    setZonePickerBlocks([]);
    if (zone) {
      setZoneForm({
        id: zone.id,
        zone_code: zone.zone_code || '',
        zone_name: zone.zone_name || '',
        description: zone.description || '',
        is_global: Boolean(zone.is_global || zone.tenant_id === null),
        state_ids: zone.state_ids || [],
        district_ids: zone.district_ids || [],
        subdistrict_ids: zone.subdistrict_ids || [],
        block_ids: zone.block_ids || []
      });
      setZoneLabels({
        districts: zone.district_labels || {},
        subdistricts: zone.subdistrict_labels || {},
        blocks: zone.block_labels || {}
      });
    } else {
      setZoneForm({ id: null, zone_code: '', zone_name: '', description: '', is_global: isMasterAdmin, state_ids: [], district_ids: [], subdistrict_ids: [], block_ids: [] });
      setZoneLabels({ districts: {}, subdistricts: {}, blocks: {} });
    }
    setShowZoneModal(true);
  };

  const handleZonePickerStateChange = async (stId) => {
    setZonePickerStateId(stId);
    setZonePickerDistrictId('');
    setZonePickerSubdistricts([]);
    setZonePickerBlocks([]);
    if (!stId) {
      setZonePickerDistricts([]);
      return;
    }
    const stObj = statesList.find(s => s.id === stId);
    const dists = await getDistrictsCentral(stId, stObj?.state_name);
    setZonePickerDistricts(dists || []);
  };

  const handleZonePickerDistrictChange = async (distId) => {
    setZonePickerDistrictId(distId);
    if (!distId) {
      setZonePickerSubdistricts([]);
      setZonePickerBlocks([]);
      return;
    }
    const dObj = zonePickerDistricts.find(d => d.id === distId);
    const [subs, blks] = await Promise.all([
      getSubdistrictsCentral(distId, dObj?.district_name),
      getBlocksCentral(distId, dObj?.district_name)
    ]);
    setZonePickerSubdistricts(subs || []);
    setZonePickerBlocks(blks || []);
  };

  const toggleZoneTarget = (field, labelKey, id, label) => {
    setZoneForm(prev => {
      const exists = prev[field].includes(id);
      return { ...prev, [field]: exists ? prev[field].filter(x => x !== id) : [...prev[field], id] };
    });
    if (label) {
      setZoneLabels(prev => ({ ...prev, [labelKey]: { ...prev[labelKey], [id]: label } }));
    }
  };

  const handleSaveZone = async (e) => {
    e.preventDefault();
    try {
      if (zoneForm.id) {
        await updateZoneCentral(zoneForm.id, zoneForm);
        showNotice('success', `Zone "${zoneForm.zone_name}" updated.`);
      } else {
        await createZoneCentral(zoneForm);
        refreshStats();
        showNotice('success', `Zone "${zoneForm.zone_name}" created.`);
      }
      setShowZoneModal(false);
      await loadZones();
    } catch (err) {
      showNotice('error', 'Zone save failed: ' + err.message);
    }
  };

  // Create handlers
  const handleCreateState = async (e) => {
    e.preventDefault();
    try {
      const newState = await createStateCentral({ ...stateForm, country_id: DEFAULT_COUNTRY_ID });
      setShowAddStateModal(false);
      setStateForm({ state_name: '', state_lgd_code: '', state_short_name: '', state_type: 'STATE', capital: '' });
      setStatesList(prev => [...prev, newState].sort((a, b) => a.state_name.localeCompare(b.state_name)));
      refreshStats();
      showNotice('success', `State "${newState.state_name}" registered.`);
    } catch (err) {
      showNotice('error', 'Error creating State: ' + err.message);
    }
  };

  const handleCreateDistrict = async (e) => {
    e.preventDefault();
    if (!selectedStateId) return showNotice('error', 'Please select a State first.');
    try {
      const newDist = await createDistrictCentral({
        district_name: districtForm.district_name,
        district_code: districtForm.district_short_name,
        official_code: districtForm.district_lgd_code,
        state_id: selectedStateId
      });
      setShowAddDistrictModal(false);
      setDistrictForm({ district_name: '', district_lgd_code: '', district_short_name: '' });
      const stName = statesList.find(s => s.id === selectedStateId)?.state_name || '';
      setDistrictsList(prev => [...prev, { ...newDist, state_name: stName }].sort((a, b) => a.district_name.localeCompare(b.district_name)));
      refreshStats();
      showNotice('success', `District "${newDist.district_name}" registered.`);
    } catch (err) {
      showNotice('error', 'Error creating District: ' + err.message);
    }
  };

  const handleCreateSubdistrict = async (e) => {
    e.preventDefault();
    if (!selectedDistrictId || !selectedStateId) return showNotice('error', 'Please select a State and District first.');
    try {
      const res = await createSubdistrictCentral({
        ...subdistrictForm,
        state_id: selectedStateId,
        district_id: selectedDistrictId,
        district_name: selectedDistrictObj?.name || selectedDistrictObj?.district_name
      });
      if (res?.success === false) return showNotice('error', res.error || 'Failed to save Tehsil.');
      setShowAddSubdistrictModal(false);
      setSubdistrictForm({ subdistrict_name: '', subdistrict_code: '', subdistrict_short_name: '', subdistrict_type: 'TEHSIL' });
      const subs = await getSubdistrictsCentral(selectedDistrictId, selectedDistrictObj?.district_name);
      setSubdistrictsList(subs || []);
      refreshStats();
      showNotice('success', res.duplicate ? 'Tehsil already existed — loaded existing record.' : 'Tehsil registered.');
    } catch (err) {
      showNotice('error', 'Error creating Tehsil: ' + err.message);
    }
  };

  const handleCreateBlock = async (e) => {
    e.preventDefault();
    if (!selectedDistrictId || !selectedStateId) return showNotice('error', 'Please select a State and District first.');
    try {
      const res = await createBlockCentral({
        ...blockForm,
        state_id: selectedStateId,
        district_id: selectedDistrictId,
        district_name: selectedDistrictObj?.name || selectedDistrictObj?.district_name
      });
      if (res?.success === false) return showNotice('error', res.error || 'Failed to save Block.');
      setShowAddBlockModal(false);
      setBlockForm({ block_name: '', block_code: '', block_short_name: '' });
      const blks = await getBlocksCentral(selectedDistrictId, selectedDistrictObj?.district_name);
      setBlocksList(blks || []);
      refreshStats();
      showNotice('success', res.duplicate ? 'Block already existed — loaded existing record.' : 'Block registered.');
    } catch (err) {
      showNotice('error', 'Error creating Block: ' + err.message);
    }
  };

  const handleSaveSettlement = async (e) => {
    e.preventDefault();
    if (!selectedDistrictId) return showNotice('error', 'Please select a District first.');
    try {
      if (settlementForm.id) {
        const updated = await updateSettlementCentral(settlementForm.id, settlementForm);
        setSettlementsList(prev => prev.map(s => s.id === settlementForm.id ? updated : s));
        showNotice('success', `"${updated.settlement_name}" updated.`);
      } else {
        const created = await createSettlementCentral({
          ...settlementForm,
          state_id: selectedStateId,
          district_id: selectedDistrictId
        });
        setSettlementsList(prev => [...prev, created].sort((a, b) => a.settlement_name.localeCompare(b.settlement_name)));
        refreshStats();
        showNotice('success', `"${created.settlement_name}" registered.`);
      }
      setShowSettlementModal(false);
    } catch (err) {
      showNotice('error', 'Settlement save failed: ' + err.message);
    }
  };

  const handleSavePostOffice = async (e) => {
    e.preventDefault();
    if (!selectedDistrictId && !postOfficeForm.id) return showNotice('error', 'Please select a District first.');
    try {
      if (postOfficeForm.id) {
        const updated = await updatePostOfficeCentral(postOfficeForm.id, postOfficeForm);
        setPostOfficesList(prev => prev.map(p => p.id === postOfficeForm.id ? { ...p, ...updated } : p));
        showNotice('success', `Post Office "${updated.post_office_name}" updated.`);
      } else {
        const created = await createPostOfficeCentral({
          ...postOfficeForm,
          state_id: selectedStateId,
          district_id: selectedDistrictId
        });
        setPostOfficesList(prev => [...prev, created].sort((a, b) => a.post_office_name.localeCompare(b.post_office_name)));
        refreshStats();
        showNotice('success', `Post Office "${created.post_office_name}" registered.`);
      }
      setShowPostOfficeModal(false);
    } catch (err) {
      showNotice('error', 'Post Office save failed: ' + err.message);
    }
  };

  const handlePinSearchGlobal = async () => {
    const clean = pinLookupQuery.replace(/\D/g, '').slice(0, 6);
    if (!clean && !selectedDistrictId) return showNotice('error', 'Enter a PIN prefix or select a District.');
    setLoading(true);
    try {
      const pos = await getPostOfficesCentral(clean, clean ? null : selectedDistrictId, true);
      setPostOfficesList(pos || []);
      showNotice('success', `Found ${(pos || []).length} post office(s).`);
    } catch (err) {
      showNotice('error', 'PIN lookup failed: ' + err.message);
    }
    setLoading(false);
  };

  const handleSaveAlias = async (e) => {
    e.preventDefault();
    try {
      if (aliasForm.id) {
        const updated = await updateLocationAliasCentral(aliasForm.id, aliasForm);
        setAliasesList(prev => prev.map(a => a.id === aliasForm.id ? updated : a));
        showNotice('success', `Alias "${updated.alias_name}" updated.`);
      } else {
        const created = await createLocationAliasCentral(aliasForm);
        setAliasesList(prev => [...prev, created].sort((a, b) => a.alias_name.localeCompare(b.alias_name)));
        showNotice('success', `Alias "${created.alias_name}" added.`);
      }
      setShowAliasModal(false);
    } catch (err) {
      showNotice('error', 'Alias save failed: ' + err.message);
    }
  };

  const handleTestAliasResolve = async (e) => {
    e.preventDefault();
    if (!aliasTestInput.trim()) return;
    try {
      const result = await resolveLocationAliasCentral(aliasTestInput, aliasTestType, selectedStateId || null);
      setAliasTestResult(result);
    } catch (err) {
      showNotice('error', 'Resolver error: ' + err.message);
    }
  };

  const openRequestLocationModal = () => {
    const defaultType = activeTab === 'states' ? 'STATE'
      : activeTab === 'districts' ? 'DISTRICT'
      : activeTab === 'subdistricts' ? 'SUBDISTRICT'
      : activeTab === 'blocks' ? 'BLOCK'
      : activeTab === 'post_offices' ? 'POST_OFFICE'
      : 'SETTLEMENT';
    setRequestLocForm({
      requested_location_type: defaultType,
      state_id: selectedStateId || '',
      district_id: selectedDistrictId || '',
      proposed_name: '',
      proposed_pin_code: '',
      reason: ''
    });
    setShowRequestLocationModal(true);
  };

  const handleSubmitNewLocationRequest = async (e) => {
    e.preventDefault();
    setRequestSubmitting(true);
    try {
      await submitLocationRequest({
        requested_location_type: requestLocForm.requested_location_type,
        state_id: requestLocForm.state_id || null,
        district_id: requestLocForm.district_id || null,
        proposed_name: requestLocForm.proposed_name,
        proposed_pin_code: requestLocForm.proposed_pin_code || null,
        reason: requestLocForm.reason || 'Requested via Location Master'
      });
      setShowRequestLocationModal(false);
      showNotice('success', `Location request "${requestLocForm.proposed_name}" submitted to Master Admin.`);
      if (activeTab === 'requests') loadRequests(requestStatusFilter);
      refreshStats();
    } catch (err) {
      showNotice('error', 'Request submission failed: ' + err.message);
    } finally {
      setRequestSubmitting(false);
    }
  };

  const handleProcessRequest = async (reqId, nextStatus) => {
    const remarks = requestRemarks[reqId] || (nextStatus === 'APPROVED' ? 'Approved by Location Admin' : nextStatus === 'REJECTED' ? 'Rejected by Location Admin' : 'Mapped to existing location');
    try {
      const res = await processLocationRequest(reqId, nextStatus, null, remarks);
      showNotice('success', res?.autoCreateMessage || `Request marked ${nextStatus}.`);
      loadRequests(requestStatusFilter);
      refreshStats();
    } catch (err) {
      showNotice('error', 'Request update failed: ' + err.message);
    }
  };

  const getTodayIST = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

  const openImportModal = () => {
    setImportFile(null);
    setParsedImportRows([]);
    setImportPreview(null);
    setImportSummary(null);
    setImportModalError('');
    setShowImportModal(true);
    loadImportBatches();
  };

  // Real ExcelJS Export (SPC Workspace filename)
  const handleExportData = async () => {
    setLoading(true);
    try {
      const rows = await exportAllLocationsCentral();
      if (!rows || rows.length === 0) {
        showNotice('error', 'No location data available to export.');
        setLoading(false);
        return;
      }

      const mod = await import('exceljs');
      const ExcelJS = mod.default || mod;
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('Location Master');
      const headers = Object.keys(rows[0]);
      ws.addRow(headers);
      ws.getRow(1).font = { bold: true };
      rows.forEach(r => ws.addRow(headers.map(h => r[h] ?? '')));
      ws.columns = headers.map(h => ({ width: Math.max(h.length + 4, 18) }));
      const buffer = await wb.xlsx.writeBuffer();
      const fileName = `SPC_Workspace_Location_Master_${getTodayIST()}.xlsx`;
      downloadBlob(
        new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
        fileName
      );
      showNotice('success', `Exported ${rows.length} rows to ${fileName}.`);
    } catch (err) {
      showNotice('error', 'Export failed: ' + err.message);
    }
    setLoading(false);
  };

  const handleDownloadTemplate = async () => {
    try {
      const headers = [
        'State Name',
        'State Code',
        'State LGD Code',
        'District Name',
        'District Short Name',
        'District LGD Code',
        'Tehsil / Subdistrict Name',
        'Subdistrict Code',
        'Subdistrict Type',
        'Subdistrict Short Name',
        'Block Name',
        'Block Code',
        'Block Short Name',
        'Settlement Name',
        'Settlement Type',
        'PIN Code',
        'Post Office Name'
      ];
      const sampleRow = [
        'Punjab', 'PB', '3', 'Ludhiana', 'LDH', '0301',
        'Ludhiana East', 'TEH-LDH-E', 'TEHSIL', 'LDE',
        'Central Block', 'BLK-LDH-C', 'CLB',
        'Ludhiana', 'CITY', '141001', 'Ludhiana Head Post Office'
      ];
      const mod = await import('exceljs');
      const ExcelJS = mod.default || mod;
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('Location Template');
      ws.addRow(headers);
      ws.getRow(1).font = { bold: true };
      ws.addRow(sampleRow);
      ws.columns = headers.map(h => ({ width: Math.max(h.length + 4, 18) }));
      const buffer = await wb.xlsx.writeBuffer();
      downloadBlob(
        new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
        'SPC_Workspace_Location_Import_Template.xlsx'
      );
    } catch (err) {
      setImportModalError('Failed to generate template: ' + err.message);
      showNotice('error', 'Failed to generate template: ' + err.message);
    }
  };

  const parseUploadedFile = async (file) => {
    const lower = (file?.name || '').toLowerCase();
    if (lower.endsWith('.xlsx')) {
      const mod = await import('exceljs');
      const ExcelJS = mod.default || mod;
      const wb = new ExcelJS.Workbook();
      const buffer = await file.arrayBuffer();
      await wb.xlsx.load(buffer);
      const ws = wb.worksheets[0];
      if (!ws) throw new Error('Excel workbook has no sheets.');
      const headers = [];
      const rows = [];
      ws.eachRow((row, rowNumber) => {
        const values = row.values.slice(1).map(v => {
          if (v && typeof v === 'object') return v.text || v.result || '';
          return v ?? '';
        });
        if (rowNumber === 1) {
          values.forEach(h => headers.push(String(h || '').trim()));
        } else if (values.some(v => String(v).trim() !== '')) {
          const obj = {};
          headers.forEach((h, idx) => { if (h) obj[h] = values[idx] ?? ''; });
          rows.push(obj);
        }
      });
      return rows;
    }

    if (lower.endsWith('.csv')) {
      return await new Promise((resolve, reject) => {
        Papa.parse(file, {
          header: true,
          skipEmptyLines: true,
          complete: results => resolve(results.data || []),
          error: err => reject(err)
        });
      });
    }

    throw new Error('Only .xlsx and .csv files are supported. Please convert legacy .xls files to .xlsx.');
  };

  const handleValidatePreview = async (fileOverride = null) => {
    const targetFile = fileOverride || importFile;
    if (!targetFile) {
      setImportModalError('Please select an .xlsx or .csv file first.');
      return;
    }
    setLoading(true);
    setImportModalError('');
    setImportSummary(null);
    try {
      const rows = await parseUploadedFile(targetFile);
      if (rows.length === 0) {
        setParsedImportRows([]);
        setImportPreview(null);
        setImportModalError('Uploaded file is empty.');
        setLoading(false);
        return;
      }
      setParsedImportRows(rows);
      const batch = await createImportBatchCentral(targetFile.name);
      const result = await processImportStagingRows(batch?.id || null, rows);
      setImportPreview({ ...result, batchCode: batch?.batch_code, stagingAvailable: batch?.stagingAvailable });
      loadImportBatches();
    } catch (err) {
      setParsedImportRows([]);
      setImportPreview(null);
      setImportModalError('File validation failed: ' + err.message);
    }
    setLoading(false);
  };

  const handleImportSubmit = async (e) => {
    if (e?.preventDefault) e.preventDefault();
    if (parsedImportRows.length === 0) {
      setImportModalError('Upload and preview a valid file before confirming upload.');
      return;
    }
    setLoading(true);
    setImportModalError('');
    try {
      const res = await importBulkLocationsCentral(parsedImportRows);
      if (res.success) {
        setImportSummary(res);
        setParsedImportRows([]);
        showNotice('success', `Import complete: ${res.createdStates} states, ${res.createdDistricts} districts, ${res.createdSubdistricts} tehsils, ${res.createdBlocks} blocks, ${res.createdSettlements || 0} settlements, ${res.createdPostOffices || 0} POs created.`);
        loadInitialData();
        loadImportBatches();
      } else {
        setImportModalError(res.error || 'Import failed.');
      }
    } catch (err) {
      setImportModalError('Confirm upload failed: ' + err.message);
    }
    setLoading(false);
  };

  const activeStates = statesList.filter(isActiveLocation);
  const activeDistricts = districtsList.filter(isActiveLocation);
  const activeSubdistricts = subdistrictsList.filter(isActiveLocation);
  const activeBlocks = blocksList.filter(isActiveLocation);
  const filteredStates = activeStates.filter(s =>
    [s.state_name, s.state_code, s.official_code].some(val => String(val ?? '').toLowerCase().includes(stateSearch.trim().toLowerCase())));
  const filteredDistricts = activeDistricts.filter(d =>
    [d.district_name, d.district_code, d.official_code].some(val => String(val ?? '').toLowerCase().includes(districtSearch.trim().toLowerCase())));

  const renderStateDistrictToolbar = (requireDistrict = false, extra = null) => (
    <>
      <label className="location-master__select w-full sm:w-auto">
        State / UT
        <select className="border border-solid w-full sm:w-auto" value={selectedStateId} onChange={e => {
          const st = statesList.find(s => s.id === e.target.value);
          handleStateClick(st || e.target.value);
        }}>
          <option value="">Choose State</option>
          {activeStates.map(st => <option key={st.id} value={st.id}>{st.state_name} ({st.state_code})</option>)}
        </select>
      </label>
      {requireDistrict && (
        <label className="location-master__select w-full sm:w-auto">
          District
          <select
            className="border border-solid w-full sm:w-auto"
            value={selectedDistrictId}
            disabled={!selectedStateId}
            onChange={e => {
              const d = districtsList.find(x => x.id === e.target.value);
              handleDistrictClick(d || e.target.value);
            }}
          >
            <option value="">{selectedStateId ? 'Choose District' : 'Select State First'}</option>
            {activeDistricts.map(d => <option key={d.id} value={d.id}>{d.district_name}</option>)}
          </select>
        </label>
      )}
      {extra}
    </>
  );

  const renderRowActions = (locationType, row, label, onEdit, extraBtn = null) => {
    const isActive = row?.status ? String(row.status).toUpperCase() !== 'INACTIVE' : row?.is_active !== false;
    const allowEdit = locationType === 'ZONE' ? canEdit : canManageGlobal;
    const allowDelete = locationType === 'ZONE' ? canDelete : canManageGlobal;
    if (!allowEdit && !allowDelete && !extraBtn) {
      return <span className="text-[0.74rem] text-muted font-semibold">Global (Read-only)</span>;
    }
    return (
      <div className="location-master__row-actions">
        {allowEdit && (
          <button type="button" onClick={onEdit} className="px-2 py-1 bg-canvas border border-solid border-line text-ink rounded cursor-pointer text-[0.76rem] font-semibold">
            ✏️ Edit
          </button>
        )}
        {allowEdit && (
          <button
            type="button"
            title={isActive ? 'Deactivate' : 'Activate'}
            onClick={() => handleToggleStatus(locationType, row)}
            className="px-2 py-1 bg-canvas border border-solid border-line text-ink rounded cursor-pointer text-[0.76rem] font-semibold inline-flex items-center gap-1"
          >
            <Power size={12} /> {isActive ? 'Off' : 'On'}
          </button>
        )}
        {extraBtn}
        {allowDelete && (
          <button
            type="button"
            title={`Delete ${label}`}
            onClick={() => handleDelete(locationType, row, label)}
            className="px-2 py-1 bg-[var(--spc-view-danger-bg,#fef2f2)] border border-solid border-[var(--spc-view-danger-border,#fecaca)] text-[var(--spc-view-danger,#b91c1c)] rounded cursor-pointer text-[0.76rem] inline-flex items-center"
          >
            <Trash2 size={12} />
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="location-master" data-spc-module-theme>
      <header className="location-master__panel location-master__header">
        <div>
          <h1 className="m-0 text-base md:text-[1.5rem] font-bold text-ink flex items-center gap-2 md:gap-2.5">
            <Globe className="text-[var(--spc-view-info,#2563eb)]" size={24} /> Central Location Master
          </h1>
          <p className="hidden md:block m-0 mt-1.5 text-muted text-[0.88rem]">
            Manage State, District, Tehsil, Block, City, Village, PIN Code, Aliases, Requests and Change History from one central source.
          </p>
        </div>
        <div className="location-master__actions">
          <button
            type="button"
            onClick={handleExportData}
            className="px-3 py-[0.52rem] bg-canvas border border-solid border-line text-ink rounded-lg font-semibold cursor-pointer flex items-center gap-1.5 text-[0.83rem]"
          >
            <FileSpreadsheet size={15} className="text-[var(--spc-view-info,#2563eb)]" /> Export Excel
          </button>
          {canManageGlobal && (
            <button
              type="button"
              onClick={openImportModal}
              className="px-3 py-[0.52rem] bg-surface border border-solid border-line text-ink rounded-lg font-semibold cursor-pointer flex items-center gap-1.5 text-[0.83rem]"
            >
              <Upload size={15} className="text-[var(--spc-view-info,#2563eb)]" /> Import
            </button>
          )}
          {canManageGlobal ? (
            <button
              type="button"
              onClick={handleHeaderAddClick}
              className="px-3.5 py-[0.52rem] bg-[var(--spc-view-action,var(--accent-color))] border-0 text-[var(--crm-theme-on-accent,#ffffff)] rounded-lg font-semibold cursor-pointer flex items-center gap-1.5 text-[0.83rem]"
            >
              <Plus size={15} /> Add Location
            </button>
          ) : (
            <button
              type="button"
              onClick={activeTab === 'zones' && canAdd ? () => openZoneModal(null) : openRequestLocationModal}
              className="px-3.5 py-[0.52rem] bg-[var(--spc-view-action,var(--accent-color))] border-0 text-[var(--crm-theme-on-accent,#ffffff)] rounded-lg font-semibold cursor-pointer flex items-center gap-1.5 text-[0.83rem]"
            >
              <Plus size={15} /> {activeTab === 'zones' && canAdd ? 'Add Custom Zone' : 'Request Location'}
            </button>
          )}
        </div>
      </header>

      {!isMasterAdmin && (
        <div className="location-master__panel flex items-center justify-between flex-wrap gap-2 text-[0.82rem] bg-[var(--spc-view-info-bg,#eff6ff)] border-[var(--spc-view-info-border,#bfdbfe)] text-[var(--spc-view-info,#1d4ed8)]">
          <span>
            <strong>Shared Global Directory:</strong> States, Districts, Tehsils, Blocks, Cities, PINs &amp; Aliases are centrally managed by Master Admin. You can browse, export, create <strong>Custom Zones</strong>, or submit a <strong>Location Request</strong>.
          </span>
          <button
            type="button"
            onClick={openRequestLocationModal}
            className="px-2.5 py-1 bg-surface border border-solid border-[var(--spc-view-info-border,#bfdbfe)] text-[var(--spc-view-info,#1d4ed8)] rounded-md font-bold cursor-pointer text-[0.76rem] whitespace-nowrap"
          >
            + Request Missing Location
          </button>
        </div>
      )}

      {notice && (
        <div
          role={notice.type === 'error' ? 'alert' : 'status'}
          className={
            notice.type === 'error'
              ? 'location-master__panel flex items-center justify-between gap-2 text-[0.85rem] font-semibold bg-[var(--spc-view-danger-bg,#fef2f2)] border-[var(--spc-view-danger-border,#fecaca)] text-[var(--spc-view-danger,#b91c1c)]'
              : 'location-master__panel flex items-center justify-between gap-2 text-[0.85rem] font-semibold bg-[var(--spc-view-success-bg,#f0fdf4)] border-[var(--spc-view-success-border,#bbf7d0)] text-[var(--spc-view-success,#15803d)]'
          }
        >
          <span className="flex items-center gap-2">
            {notice.type === 'error' ? <AlertCircle size={16} /> : <CheckCircle2 size={16} />}
            {notice.text}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="bg-transparent border-0 text-inherit cursor-pointer p-0.5"><X size={15} /></button>
        </div>
      )}

      {visibleTabs.length === 0 ? (
        <div className="location-master__panel location-master__empty">
          <h3 className="m-0 mb-2 text-[var(--spc-view-danger,#ef4444)]">Access Denied</h3>
          <p className="m-0">You do not have permission to view any sub-pages under Location Master.</p>
        </div>
      ) : (
        <nav className="location-master__panel location-master__tabs no-scrollbar flex-nowrap overflow-x-auto whitespace-nowrap max-md:[scrollbar-width:none]! max-md:[&::-webkit-scrollbar]:hidden!" aria-label="Location Master views">
          {visibleTabs.map(tab => (
            <button
              key={tab.id}
              type="button"
              className="border border-solid border-transparent shrink-0 whitespace-nowrap"
              aria-current={activeTab === tab.id ? 'page' : undefined}
              onClick={() => handleTabChange(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </nav>
      )}

      {/* 1. EXPLORER */}
      {activeTab === 'explorer' && (
        <div className="location-master__explorer">
          <div className="location-master__metrics max-md:grid-cols-2! max-md:gap-2!">
            <div className="crm-saas-card bg-surface border border-solid border-line p-2.5 md:p-4 rounded-[10px]">
              <div className="text-xs md:text-[0.78rem] text-muted font-semibold">Zones</div>
              <div className="text-lg md:text-[1.4rem] font-bold text-[var(--spc-view-violet,#7c3aed)] mt-1 tabular-nums">{explorerData?.summary?.totalZones ?? 0}</div>
            </div>
            <div className="crm-saas-card bg-surface border border-solid border-line p-2.5 md:p-4 rounded-[10px]">
              <div className="text-xs md:text-[0.78rem] text-muted font-semibold">States / UTs</div>
              <div className="text-lg md:text-[1.4rem] font-bold text-[var(--spc-view-info,#2563eb)] mt-1 tabular-nums">{explorerData?.summary?.totalStates ?? statesList.length}</div>
            </div>
            <div className="crm-saas-card bg-surface border border-solid border-line p-2.5 md:p-4 rounded-[10px]">
              <div className="text-xs md:text-[0.78rem] text-muted font-semibold">Districts</div>
              <div className="text-lg md:text-[1.4rem] font-bold text-[var(--spc-view-success,#10b981)] mt-1 tabular-nums">{explorerData?.summary?.totalDistricts ?? 0}</div>
            </div>
            <div className="crm-saas-card bg-surface border border-solid border-line p-2.5 md:p-4 rounded-[10px]">
              <div className="text-xs md:text-[0.78rem] text-muted font-semibold">Tehsils</div>
              <div className="text-lg md:text-[1.4rem] font-bold text-[var(--spc-view-warning,#f59e0b)] mt-1 tabular-nums">{explorerData?.summary?.totalSubdistricts ?? 0}</div>
            </div>
            <div className="crm-saas-card bg-surface border border-solid border-line p-2.5 md:p-4 rounded-[10px]">
              <div className="text-xs md:text-[0.78rem] text-muted font-semibold">Blocks</div>
              <div className="text-lg md:text-[1.4rem] font-bold text-[var(--spc-view-violet,#8b5cf6)] mt-1 tabular-nums">{explorerData?.summary?.totalBlocks ?? 0}</div>
            </div>
            <div className="crm-saas-card bg-surface border border-solid border-line p-2.5 md:p-4 rounded-[10px]">
              <div className="text-xs md:text-[0.78rem] text-muted font-semibold">Cities / Villages</div>
              <div className="text-lg md:text-[1.4rem] font-bold text-cyan-600 mt-1 tabular-nums">{explorerData?.summary?.totalSettlements ?? 0}</div>
            </div>
            <div className="crm-saas-card bg-surface border border-solid border-line p-2.5 md:p-4 rounded-[10px]">
              <div className="text-xs md:text-[0.78rem] text-muted font-semibold">Post Offices</div>
              <div className="text-lg md:text-[1.4rem] font-bold text-indigo-500 mt-1 tabular-nums">{explorerData?.summary?.totalPostOffices ?? 0}</div>
            </div>
            <div className="crm-saas-card bg-surface border border-solid border-line p-2.5 md:p-4 rounded-[10px]">
              <div className="text-xs md:text-[0.78rem] text-muted font-semibold">Pending Requests</div>
              <div className="text-lg md:text-[1.4rem] font-bold text-[var(--spc-view-danger,#ef4444)] mt-1 tabular-nums">{explorerData?.summary?.pendingRequests ?? 0}</div>
            </div>
          </div>

          <div className="location-master__panes">
            <div className="crm-saas-card bg-surface border border-solid border-line rounded-xl p-5">
              <div className="flex justify-between items-center mb-3">
                <h3 className="m-0 text-[0.95rem] font-bold text-ink">1. States / UTs ({filteredStates.length})</h3>
                {canManageGlobal && (
                  <button type="button" onClick={() => setShowAddStateModal(true)} className="px-2 py-1 bg-[var(--spc-view-info-bg,#eff6ff)] border border-solid border-[var(--spc-view-info-border,#bfdbfe)] rounded-md text-[var(--spc-view-info,#2563eb)] font-bold cursor-pointer text-[0.75rem] flex items-center gap-1">
                    <Plus size={12} /> Add
                  </button>
                )}
              </div>
              <input type="text" value={stateSearch} onChange={e => setStateSearch(e.target.value)} placeholder="State name or LGD code" className="w-full p-2 bg-canvas border border-solid border-line text-ink rounded-md text-[0.85rem] mb-3 outline-none box-border" />
              <div className="location-master__location-list">
                {filteredStates.length === 0 ? (
                  <div className="text-muted text-[0.85rem] p-4 text-center">{loading ? 'Loading states…' : 'No states found in Database.'}</div>
                ) : filteredStates.map(st => (
                  <div
                    key={st.id}
                    onClick={() => handleStateClick(st)}
                    className={selectedStateId === st.id
                      ? 'px-3 py-2.5 mb-1.5 rounded-md bg-[var(--spc-view-info-bg,rgba(59,130,246,0.15))] border border-solid border-[var(--spc-view-info,#3b82f6)] text-[var(--spc-view-info,#3b82f6)] cursor-pointer font-bold text-[0.88rem] flex justify-between items-center'
                      : 'px-3 py-2.5 mb-1.5 rounded-md bg-canvas border border-solid border-line text-ink cursor-pointer font-medium text-[0.88rem] flex justify-between items-center'}
                  >
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span>{st.state_name}</span>
                      {st.state_code && <span className="text-[0.68rem] font-extrabold px-1.5 py-0.5 rounded bg-[var(--spc-view-info-bg,#e0f2fe)] text-[var(--spc-view-info,#0369a1)] border border-solid border-[var(--spc-view-info-border,#bae6fd)]">{st.state_code}</span>}
                      {st.district_count !== undefined && <span title="District Count" className="text-[0.68rem] font-bold px-1.5 py-0.5 rounded bg-[var(--spc-view-success-bg,#f0fdf4)] text-[var(--spc-view-success,#16a34a)] border border-solid border-[var(--spc-view-success-border,#bbf7d0)] tabular-nums">{st.district_count}</span>}
                      {canManageGlobal && <button type="button" title="Edit State" onClick={e => { e.stopPropagation(); startEditing('STATE', st); }} className="px-1 py-0.5 bg-surface border border-solid border-line text-ink rounded cursor-pointer text-[0.68rem]">✏️</button>}
                    </div>
                    <ArrowRight size={14} className={selectedStateId === st.id ? 'opacity-100 shrink-0' : 'opacity-30 shrink-0'} />
                  </div>
                ))}
              </div>
            </div>

            <div className="crm-saas-card bg-surface border border-solid border-line rounded-xl p-5">
              <div className="flex justify-between items-center mb-3">
                <h3 className="m-0 text-[0.95rem] font-bold text-ink">2. Districts {selectedStateId && `(${filteredDistricts.length})`}</h3>
                {selectedStateId && canManageGlobal && (
                  <button type="button" onClick={() => setShowAddDistrictModal(true)} className="px-2 py-1 bg-[var(--spc-view-success-bg,#ecfdf5)] border border-solid border-[var(--spc-view-success-border,#a7f3d0)] rounded-md text-[var(--spc-view-success,#059669)] font-bold cursor-pointer text-[0.75rem] flex items-center gap-1">
                    <Plus size={12} /> Add
                  </button>
                )}
              </div>
              {!selectedStateId ? (
                <div className="text-muted px-4 py-10 text-center text-[0.85rem]">Select a State on the left to view its Districts.</div>
              ) : (
                <>
                  <input type="text" value={districtSearch} onChange={e => setDistrictSearch(e.target.value)} placeholder="District name or LGD code" className="w-full p-2 bg-canvas border border-solid border-line text-ink rounded-md text-[0.85rem] mb-3 outline-none box-border" />
                  <div className="location-master__location-list">
                    {filteredDistricts.length === 0 ? (
                      <div className="text-muted px-4 py-8 text-center text-[0.85rem]">{loading ? 'Loading districts…' : 'No matching districts.'}</div>
                    ) : filteredDistricts.map(d => (
                      <div
                        key={d.id}
                        onClick={() => handleDistrictClick(d)}
                        className={selectedDistrictId === d.id
                          ? 'px-3 py-2.5 mb-1.5 rounded-md bg-[var(--spc-view-success-bg,rgba(16,185,129,0.15))] border border-solid border-[var(--spc-view-success,#10b981)] text-[var(--spc-view-success,#10b981)] cursor-pointer font-bold text-[0.88rem] flex items-center justify-between'
                          : 'px-3 py-2.5 mb-1.5 rounded-md bg-canvas border border-solid border-line text-ink cursor-pointer font-medium text-[0.88rem] flex items-center justify-between'}
                      >
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span><MapPin size={14} className="inline mr-1 text-[var(--spc-view-success,#059669)]" />{d.district_name}</span>
                          {d.district_code && <span className="text-[0.7rem] font-extrabold px-1.5 py-0.5 rounded bg-[var(--spc-view-success-bg,#dcfce7)] text-[var(--spc-view-success,#15803d)] border border-solid border-[var(--spc-view-success-border,#86efac)]">{d.district_code}</span>}
                          {canManageGlobal && <button type="button" title="Edit District" onClick={e => { e.stopPropagation(); startEditing('DISTRICT', d); }} className="px-1.5 py-0.5 bg-surface border border-solid border-line text-ink rounded cursor-pointer text-[0.72rem]">✏️</button>}
                        </div>
                        <ArrowRight size={14} className={selectedDistrictId === d.id ? 'opacity-100 shrink-0' : 'opacity-30 shrink-0'} />
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>

            <div className="crm-saas-card bg-surface border border-solid border-line rounded-xl p-5">
              {!selectedDistrictObj ? (
                <div className="text-muted px-8 py-20 text-center text-[0.9rem]">Select a District on the left to view its Tehsils, Blocks, Cities and Post Offices.</div>
              ) : (
                <div>
                  <div className="bg-canvas border border-solid border-line px-[1.1rem] py-3.5 rounded-[10px] mb-5 flex justify-between items-center flex-wrap gap-2">
                    <div>
                      <div className="text-[0.78rem] text-muted font-semibold">Selected District:</div>
                      <div className="text-[1.25rem] font-bold text-[var(--spc-view-success,#047857)]">{selectedDistrictObj.district_name}</div>
                    </div>
                    {canManageGlobal && (
                      <div className="flex gap-2 flex-wrap">
                        <button type="button" onClick={() => setShowAddSubdistrictModal(true)} className="px-2.5 py-1.5 bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] border-0 rounded-md font-semibold text-[0.78rem] cursor-pointer">+ Tehsil</button>
                        <button type="button" onClick={() => setShowAddBlockModal(true)} className="px-2.5 py-1.5 bg-[var(--spc-view-violet,#7c3aed)] text-white border-0 rounded-md font-semibold text-[0.78rem] cursor-pointer">+ Block</button>
                        <button type="button" onClick={() => { setSettlementForm({ id: null, settlement_name: '', settlement_code: '', settlement_type: 'VILLAGE', pin_code: '', subdistrict_id: '', block_id: '' }); setShowSettlementModal(true); }} className="px-2.5 py-1.5 bg-cyan-600 text-white border-0 rounded-md font-semibold text-[0.78rem] cursor-pointer">+ City/Village</button>
                        <button type="button" onClick={() => { setPostOfficeForm({ id: null, post_office_name: '', pin_code: '', post_office_type: '', delivery_status: '', settlement_id: '' }); setShowPostOfficeModal(true); }} className="px-2.5 py-1.5 bg-indigo-600 text-white border-0 rounded-md font-semibold text-[0.78rem] cursor-pointer">+ Post Office</button>
                      </div>
                    )}
                  </div>

                  <div className="location-master__geography">
                    <div className="bg-canvas border border-solid border-line p-4 rounded-[10px]">
                      <h4 className="m-0 mb-2.5 text-[var(--spc-view-info,#2563eb)] text-[0.9rem] font-bold">Tehsils / Sub-Districts ({activeSubdistricts.length})</h4>
                      {activeSubdistricts.length === 0 ? <div className="text-[0.82rem] text-muted">{loading ? 'Loading…' : 'No active sub-districts.'}</div> : activeSubdistricts.map(sub => (
                        <div key={sub.id} className="py-1 border-0 border-b border-solid border-line text-[0.85rem]">• <strong>{sub.subdistrict_name}</strong> ({sub.subdistrict_type})</div>
                      ))}
                    </div>
                    <div className="bg-canvas border border-solid border-line p-4 rounded-[10px]">
                      <h4 className="m-0 mb-2.5 text-[var(--spc-view-violet,#8b5cf6)] text-[0.9rem] font-bold">Development Blocks ({activeBlocks.length})</h4>
                      {activeBlocks.length === 0 ? <div className="text-[0.82rem] text-muted">{loading ? 'Loading…' : 'No active blocks.'}</div> : activeBlocks.map(blk => (
                        <div key={blk.id} className="py-1 border-0 border-b border-solid border-line text-[0.85rem]">• <strong>{blk.block_name}</strong></div>
                      ))}
                    </div>
                  </div>

                  <div className="bg-canvas border border-solid border-line p-4 rounded-[10px] mb-4">
                    <h4 className="m-0 mb-2.5 text-cyan-600 text-[0.9rem] font-bold">Cities / Towns / Villages ({settlementsList.length})</h4>
                    {settlementsList.length === 0 ? <div className="text-[0.82rem] text-muted">No Settlements registered.</div> : settlementsList.slice(0, 30).map(st => (
                      <div key={st.id} className="py-1.5 border-0 border-b border-solid border-line text-[0.85rem]">• <strong>{st.settlement_name}</strong> ({st.settlement_type}){st.pin_code ? ` · PIN ${st.pin_code}` : ''}</div>
                    ))}
                  </div>

                  <div className="bg-canvas border border-solid border-line p-4 rounded-[10px]">
                    <h4 className="m-0 mb-2.5 text-indigo-500 text-[0.9rem] font-bold">PIN Codes & Post Offices ({postOfficesList.length})</h4>
                    {postOfficesList.length === 0 ? <div className="text-[0.82rem] text-muted">No Post Offices registered.</div> : postOfficesList.slice(0, 30).map(po => (
                      <div key={po.id} className="py-1.5 border-0 border-b border-solid border-line text-[0.85rem]">• <strong>PIN {po.pin_code}</strong> — {po.post_office_name}</div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ZONES */}
      {activeTab === 'zones' && (
        <section className="location-master__panel">
          <h2 className="location-master__section-title m-0">Zones Master Directory ({zonesList.length})</h2>
          <p className="hidden md:block location-master__section-description m-0">
            Group States into sales/reporting zones (e.g. North, Central, East, West, South, North-East).
          </p>
          {!zonesAvailable ? (
            <div className="location-master__empty mt-3">
              {zonesMessage || 'Run migrations/79_location_zones.sql in Supabase SQL Editor to enable Zones.'}
            </div>
          ) : (
            <LocationDirectory
              table={DIRECTORY_TABLES.zones}
              rows={zonesList}
              scope="zones"
              loading={loading}
              toolbar={canAdd ? (
                <>
                  <button type="button" onClick={loadZones} className="px-2.5 py-1.5 bg-canvas border border-solid border-line rounded-md text-ink text-[0.8rem] cursor-pointer inline-flex items-center gap-1"><RefreshCw size={13} /> Refresh</button>
                  <button type="button" className="location-master__primary border border-solid" onClick={() => openZoneModal(null)}>+ Add Zone</button>
                </>
              ) : null}
              renderRow={(z, idx) => {
                const summary = z.coverage_summary || [
                  z.mapped_state_count ? `${z.mapped_state_count} state(s)` : '',
                  z.mapped_district_count ? `${z.mapped_district_count} district(s)` : '',
                  z.mapped_subdistrict_count ? `${z.mapped_subdistrict_count} tehsil(s)` : '',
                  z.mapped_block_count ? `${z.mapped_block_count} block(s)` : ''
                ].filter(Boolean).join(' · ') || 'No locations mapped';
                return (
                <tr key={z.id || idx}>
                  <td className="text-muted text-[0.8rem] tabular-nums">{idx + 1}</td>
                  <td><span className="text-[0.78rem] font-extrabold px-2 py-0.5 rounded bg-[var(--spc-view-violet-bg,#f3e8ff)] text-[var(--spc-view-violet,#6b21a8)]">{z.zone_code}</span></td>
                  <td className="font-bold text-ink">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span>{z.zone_name}</span>
                      {(z.is_global || z.tenant_id === null) ? (
                        <span title="Shared across all tenants" className="text-[0.68rem] font-bold px-1.5 py-0.5 rounded bg-[var(--spc-view-info-bg,#e0f2fe)] text-[var(--spc-view-info,#0369a1)] border border-solid border-[var(--spc-view-info-border,#bae6fd)]">Global</span>
                      ) : (
                        <span title="Custom zone private to this organization" className="text-[0.68rem] font-bold px-1.5 py-0.5 rounded bg-[var(--spc-view-warning-bg,#fef9c3)] text-[var(--spc-view-warning,#a16207)] border border-solid border-[var(--spc-view-warning-border,#fde68a)]">Custom</span>
                      )}
                    </div>
                  </td>
                  <td><span className="text-[0.76rem] font-bold px-2 py-0.5 rounded bg-[var(--spc-view-info-bg,#e0f2fe)] text-[var(--spc-view-info,#0369a1)] tabular-nums">{summary}</span></td>
                  <td className="text-muted text-[0.82rem]">{z.description || '—'}</td>
                  <td><StatusBadge row={z} /></td>
                  <td>
                    {(z.is_global || z.tenant_id === null) && !isMasterAdmin ? (
                      <span className="text-[0.74rem] text-muted font-semibold">Global (Read-only)</span>
                    ) : renderRowActions('ZONE', z, z.zone_name, () => openZoneModal(z))}
                  </td>
                </tr>
                );
              }}
            />
          )}
        </section>
      )}

      {/* 2. STATES */}
      {activeTab === 'states' && (
        <section className="location-master__panel">
          <h2 className="location-master__section-title m-0">Official Indian States & Union Territories Master ({activeStates.length}) {canManageGlobal && statesList.length > activeStates.length && <small className="text-muted"> · { statesList.length - activeStates.length } inactive</small>}</h2>
          <LocationDirectory
            table={DIRECTORY_TABLES.states}
            rows={canManageGlobal ? statesList : activeStates}
            scope="states"
            loading={loading}
            toolbar={canManageGlobal ? <button type="button" className="location-master__primary border border-solid" onClick={() => setShowAddStateModal(true)}>+ Add State / UT</button> : null}
            renderRow={(st, idx) => (
              <tr key={st.id || st.state_code}>
                <td className="text-muted text-[0.8rem] tabular-nums">{idx + 1}</td>
                <td><span className="text-[0.78rem] font-extrabold px-2 py-0.5 rounded bg-[var(--spc-view-warning-bg,#fef9c3)] text-[var(--spc-view-warning,#a16207)] border border-solid border-[var(--spc-view-warning-border,#fde68a)] tabular-nums">{st.official_code || st.state_lgd_code || '—'}</span></td>
                <td className="font-bold text-ink">{st.state_name}</td>
                <td><span className="text-[0.78rem] font-extrabold px-2 py-0.5 rounded bg-[var(--spc-view-info-bg,#e0f2fe)] text-[var(--spc-view-info,#0369a1)] border border-solid border-[var(--spc-view-info-border,#bae6fd)]">{st.state_code || '—'}</span></td>
                <td className="text-muted font-medium">{st.capital || '—'}</td>
                <td><span className={st.state_type === 'UNION_TERRITORY' ? 'text-[0.74rem] font-bold px-2 py-0.5 rounded bg-[var(--spc-view-warning-bg,#fef3c7)] text-[var(--spc-view-warning,#b45309)]' : 'text-[0.74rem] font-bold px-2 py-0.5 rounded bg-[var(--spc-view-success-bg,#dcfce7)] text-[var(--spc-view-success,#15803d)]'}>{st.state_type === 'UNION_TERRITORY' ? 'UNION TERRITORY' : 'STATE'}</span></td>
                <td><StatusBadge row={st} /></td>
                <td>{renderRowActions('STATE', st, st.state_name, () => startEditing('STATE', st), (
                  <button type="button" onClick={() => { setActiveTab('districts'); handleStateClick(st); }} className="px-2 py-1 bg-[var(--spc-view-info-bg,#eff6ff)] border border-solid border-[var(--spc-view-info-border,#bfdbfe)] text-[var(--spc-view-info,#2563eb)] rounded cursor-pointer text-[0.75rem] font-semibold">Districts</button>
                ))}</td>
              </tr>
            )}
          />
        </section>
      )}

      {/* 3. DISTRICTS */}
      {activeTab === 'districts' && (
        <section className="location-master__panel">
          <h2 className="location-master__section-title m-0">Districts Master Directory {selectedStateId && `(${activeDistricts.length})`} {canManageGlobal && districtsList.length > activeDistricts.length && <small className="text-muted"> · { districtsList.length - activeDistricts.length } inactive</small>}</h2>
          <p className="hidden md:block location-master__section-description m-0">Select a State to view and manage its districts</p>
          <LocationDirectory
            table={DIRECTORY_TABLES.districts}
            rows={canManageGlobal ? districtsList : activeDistricts}
            loading={loading}
            scope={`districts:${selectedStateId}`}
            selectPrompt={!selectedStateId ? 'Select a State to view its districts.' : undefined}
            toolbar={renderStateDistrictToolbar(false, selectedStateId && canManageGlobal ? <button type="button" className="location-master__primary border border-solid" onClick={() => setShowAddDistrictModal(true)}>+ Add District</button> : null)}
            renderRow={(d, idx) => (
              <tr key={d.id}>
                <td className="text-muted text-[0.8rem] tabular-nums">{idx + 1}</td>
                <td><span className="text-[0.78rem] font-extrabold px-2 py-0.5 rounded bg-[var(--spc-view-warning-bg,#fef9c3)] text-[var(--spc-view-warning,#a16207)] border border-solid border-[var(--spc-view-warning-border,#fde68a)] tabular-nums">{d.official_code || d.lgd_code || '—'}</span></td>
                <td className="font-bold text-ink">{d.district_name}</td>
                <td><span className="text-[0.78rem] font-extrabold px-2 py-0.5 rounded bg-[var(--spc-view-success-bg,#dcfce7)] text-[var(--spc-view-success,#15803d)] border border-solid border-[var(--spc-view-success-border,#86efac)]">{d.district_code || '—'}</span></td>
                <td className="text-muted font-medium">{d.state_name || statesList.find(s => s.id === selectedStateId)?.state_name || '—'}</td>
                <td><StatusBadge row={d} /></td>
                <td>{renderRowActions('DISTRICT', d, d.district_name, () => startEditing('DISTRICT', d), (
                  <button type="button" onClick={() => { setActiveTab('subdistricts'); handleDistrictClick(d); }} className="px-2 py-1 bg-[var(--spc-view-info-bg,#eff6ff)] border border-solid border-[var(--spc-view-info-border,#bfdbfe)] text-[var(--spc-view-info,#2563eb)] rounded cursor-pointer text-[0.75rem] font-semibold">Tehsils</button>
                ))}</td>
              </tr>
            )}
          />
        </section>
      )}

      {/* 4. TEHSILS / SUB-DISTRICTS */}
      {activeTab === 'subdistricts' && (
        <section className="location-master__panel">
          <h2 className="location-master__section-title m-0">Tehsil / Sub-District Directory ({activeSubdistricts.length}) {canManageGlobal && subdistrictsList.length > activeSubdistricts.length && <small className="text-muted"> · { subdistrictsList.length - activeSubdistricts.length } inactive</small>}</h2>
          <p className="hidden md:block location-master__section-description m-0">Select a State and District to view and manage Tehsils, Talukas and Mandals</p>
          <LocationDirectory
            table={DIRECTORY_TABLES.subdistricts}
            rows={canManageGlobal ? subdistrictsList : activeSubdistricts}
            loading={loading}
            scope={`subdistricts:${selectedStateId}:${selectedDistrictId}`}
            selectPrompt={!selectedDistrictId ? 'Select a State and District to view Tehsils.' : undefined}
            toolbar={renderStateDistrictToolbar(true, selectedDistrictId && canManageGlobal ? <button type="button" className="location-master__primary border border-solid" onClick={() => setShowAddSubdistrictModal(true)}>+ Add Tehsil</button> : null)}
            renderRow={(sub, idx) => (
              <tr key={sub.id || idx}>
                <td className="text-muted text-[0.8rem] tabular-nums">{idx + 1}</td>
                <td><span className="text-[0.78rem] font-extrabold px-2 py-0.5 rounded bg-[var(--spc-view-warning-bg,#fef9c3)] text-[var(--spc-view-warning,#a16207)] tabular-nums">{sub.subdistrict_code || '—'}</span></td>
                <td><span className="text-[0.74rem] font-semibold px-2 py-0.5 rounded bg-[var(--spc-view-violet-bg,#f3e8ff)] text-[var(--spc-view-violet,#6b21a8)]">{sub.subdistrict_type || 'TEHSIL'}</span></td>
                <td className="font-bold text-ink">{sub.subdistrict_name}</td>
                <td>{sub.subdistrict_short_name || '—'}</td>
                <td><StatusBadge row={sub} /></td>
                <td>{renderRowActions('SUBDISTRICT', sub, sub.subdistrict_name, () => startEditing('SUBDISTRICT', sub))}</td>
              </tr>
            )}
          />
        </section>
      )}

      {/* 5. BLOCKS */}
      {activeTab === 'blocks' && (
        <section className="location-master__panel">
          <h2 className="location-master__section-title m-0">Development Blocks Master ({activeBlocks.length}) {canManageGlobal && blocksList.length > activeBlocks.length && <small className="text-muted"> · { blocksList.length - activeBlocks.length } inactive</small>}</h2>
          <p className="hidden md:block location-master__section-description m-0">Select a State and District to view and manage rural development blocks</p>
          <LocationDirectory
            table={DIRECTORY_TABLES.blocks}
            rows={canManageGlobal ? blocksList : activeBlocks}
            loading={loading}
            scope={`blocks:${selectedStateId}:${selectedDistrictId}`}
            selectPrompt={!selectedDistrictId ? 'Select a State and District to view Blocks.' : undefined}
            toolbar={renderStateDistrictToolbar(true, selectedDistrictId && canManageGlobal ? <button type="button" className="location-master__primary border border-solid" onClick={() => setShowAddBlockModal(true)}>+ Add Block</button> : null)}
            renderRow={(blk, idx) => (
              <tr key={blk.id || idx}>
                <td className="text-muted text-[0.8rem] tabular-nums">{idx + 1}</td>
                <td><span className="text-[0.78rem] font-extrabold px-2 py-0.5 rounded bg-[var(--spc-view-warning-bg,#fef9c3)] text-[var(--spc-view-warning,#a16207)] tabular-nums">{blk.block_code || '—'}</span></td>
                <td className="font-bold text-ink">{blk.block_name}</td>
                <td>{blk.block_short_name || '—'}</td>
                <td><StatusBadge row={blk} /></td>
                <td>{renderRowActions('BLOCK', blk, blk.block_name, () => startEditing('BLOCK', blk))}</td>
              </tr>
            )}
          />
        </section>
      )}

      {/* 6. CITIES / TOWNS / VILLAGES */}
      {activeTab === 'settlements' && (
        <section className="location-master__panel">
          <h2 className="location-master__section-title m-0">Cities, Towns & Villages Master ({settlementsList.length})</h2>
          <p className="hidden md:block location-master__section-description m-0">Select a State and District to manage cities, towns and villages</p>
          <LocationDirectory
            table={DIRECTORY_TABLES.settlements}
            rows={settlementsList}
            loading={loading}
            scope={`settlements:${selectedStateId}:${selectedDistrictId}`}
            selectPrompt={!selectedDistrictId ? 'Select a State and District to view Cities / Towns / Villages.' : undefined}
            toolbar={renderStateDistrictToolbar(true, selectedDistrictId && canManageGlobal ? (
              <button type="button" className="location-master__primary border border-solid" onClick={() => {
                setSettlementForm({ id: null, settlement_name: '', settlement_code: '', settlement_type: 'VILLAGE', pin_code: '', subdistrict_id: '', block_id: '' });
                setShowSettlementModal(true);
              }}>+ Add City / Village</button>
            ) : null)}
            renderRow={(s, idx) => (
              <tr key={s.id || idx}>
                <td className="text-muted text-[0.8rem] tabular-nums">{idx + 1}</td>
                <td className="text-[0.78rem] font-bold text-muted">{s.settlement_code || '—'}</td>
                <td className="font-bold text-ink">{s.settlement_name}</td>
                <td><span className="text-[0.74rem] font-semibold px-2 py-0.5 rounded bg-[var(--spc-view-info-bg,#e0f2fe)] text-[var(--spc-view-info,#0369a1)]">{s.settlement_type}</span></td>
                <td className="tabular-nums">{s.pin_code || '—'}</td>
                <td><StatusBadge row={s} /></td>
                <td>{renderRowActions('SETTLEMENT', s, s.settlement_name, () => {
                  setSettlementForm({
                    id: s.id,
                    settlement_name: s.settlement_name,
                    settlement_code: s.settlement_code || '',
                    settlement_type: s.settlement_type || 'VILLAGE',
                    pin_code: s.pin_code || '',
                    subdistrict_id: s.subdistrict_id || '',
                    block_id: s.block_id || ''
                  });
                  setShowSettlementModal(true);
                })}</td>
              </tr>
            )}
          />
        </section>
      )}

      {/* 7. POST OFFICES & PIN CODES */}
      {activeTab === 'post_offices' && (
        <section className="location-master__panel">
          <h2 className="location-master__section-title m-0">PIN Codes & Post Offices Directory ({postOfficesList.length})</h2>
          <p className="hidden md:block location-master__section-description m-0">Lookup by 6-digit PIN globally or filter by State and District</p>
          <LocationDirectory
            table={DIRECTORY_TABLES.post_offices}
            rows={postOfficesList}
            loading={loading}
            scope={`post_offices:${selectedDistrictId}:${pinLookupQuery}`}
            selectPrompt={!selectedDistrictId && !pinLookupQuery.trim() ? 'Select a State/District or enter a PIN code below and click Lookup.' : undefined}
            toolbar={renderStateDistrictToolbar(true, (
              <>
                <div className="flex items-center gap-1.5 w-full sm:w-auto">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={pinLookupQuery}
                    onChange={e => setPinLookupQuery(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="Lookup PIN..."
                    className="flex-1 sm:flex-none sm:w-28 px-2.5 py-1.5 bg-canvas border border-solid border-line rounded-md text-ink text-[0.83rem] tabular-nums"
                  />
                  <button type="button" onClick={handlePinSearchGlobal} className="px-2.5 py-1.5 bg-canvas border border-solid border-line rounded-md text-ink font-semibold text-[0.8rem] cursor-pointer">Lookup</button>
                </div>
                {selectedDistrictId && canManageGlobal && (
                  <button type="button" className="location-master__primary border border-solid" onClick={() => {
                    setPostOfficeForm({ id: null, post_office_name: '', pin_code: pinLookupQuery.length === 6 ? pinLookupQuery : '', post_office_type: '', delivery_status: '', settlement_id: '' });
                    setShowPostOfficeModal(true);
                  }}>+ Add Post Office</button>
                )}
              </>
            ))}
            renderRow={(po, idx) => (
              <tr key={po.id || idx}>
                <td className="text-muted text-[0.8rem] tabular-nums">{idx + 1}</td>
                <td className="font-extrabold text-[var(--spc-view-info,#2563eb)] tabular-nums">{po.pin_code || '—'}</td>
                <td className="font-bold text-ink">{po.post_office_name}</td>
                <td className="text-muted text-[0.8rem]">{[po.post_office_type, po.delivery_status].filter(Boolean).join(' · ') || '—'}</td>
                <td className="text-muted text-[0.8rem]">{[po.district_name, po.state_name].filter(Boolean).join(', ') || '—'}</td>
                <td><StatusBadge row={po} /></td>
                <td>{renderRowActions('POST_OFFICE', po, po.post_office_name, () => {
                  setPostOfficeForm({
                    id: po.id,
                    post_office_name: po.post_office_name,
                    pin_code: po.pin_code || '',
                    post_office_type: po.post_office_type || '',
                    delivery_status: po.delivery_status || '',
                    settlement_id: po.settlement_id || ''
                  });
                  setShowPostOfficeModal(true);
                })}</td>
              </tr>
            )}
          />
        </section>
      )}

      {/* 8. ALIASES */}
      {activeTab === 'aliases' && (
        <section className="location-master__panel">
          <h2 className="location-master__section-title m-0">Location Alias Management ({aliasesList.length})</h2>
          <p className="hidden md:block location-master__section-description m-0">
            Map legacy spellings to canonical names (e.g. Gurgaon → Gurugram, Mohali → Sahibzada Ajit Singh Nagar).
          </p>

          <form onSubmit={handleTestAliasResolve} className="mt-3 p-3 rounded-lg bg-canvas border border-solid border-line flex flex-wrap items-center gap-2">
            <span className="text-[0.82rem] font-semibold text-muted">Test Resolver:</span>
            <input
              type="text"
              value={aliasTestInput}
              onChange={e => setAliasTestInput(e.target.value)}
              placeholder="e.g. Gurgaon, Distt Sirsa..."
              className="w-full sm:w-auto px-2.5 py-1.5 bg-surface border border-solid border-line rounded-md text-ink text-[0.83rem]"
            />
            <select value={aliasTestType} onChange={e => setAliasTestType(e.target.value)} className="w-full sm:w-auto px-2 py-1.5 bg-surface border border-solid border-line rounded-md text-ink text-[0.83rem]">
              {ALIAS_TYPE_OPTIONS.map(t => <option key={t} value={t}>{t}</option>)}
            </select>
            <button type="submit" className="px-3 py-1.5 bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] border-0 rounded-md text-[0.8rem] font-semibold cursor-pointer">Resolve</button>
            {aliasTestResult && (
              <span className="text-[0.82rem] font-semibold text-ink ml-2">
                {aliasTestResult.matchType}: <strong>{aliasTestResult.name || 'No match'}</strong>
              </span>
            )}
          </form>

          <LocationDirectory
            table={DIRECTORY_TABLES.aliases}
            rows={aliasesList}
            scope="aliases"
            loading={loading}
            toolbar={(
              <>
                <button type="button" onClick={loadAliases} className="px-2.5 py-1.5 bg-canvas border border-solid border-line rounded-md text-ink text-[0.8rem] cursor-pointer inline-flex items-center gap-1"><RefreshCw size={13} /> Refresh</button>
                {canManageGlobal && (
                  <button type="button" className="location-master__primary border border-solid" onClick={() => {
                    setAliasForm({ id: null, alias_name: '', official_name: '', location_type: 'DISTRICT', canonical_location_id: selectedDistrictId || '', source: 'ADMIN' });
                    setShowAliasModal(true);
                  }}>+ Add Alias</button>
                )}
              </>
            )}
            renderRow={(a, idx) => (
              <tr key={a.id || idx}>
                <td className="text-muted text-[0.8rem] tabular-nums">{idx + 1}</td>
                <td className="font-bold text-ink">{a.alias_name}</td>
                <td className="font-semibold text-[var(--spc-view-success,#15803d)]">{a.official_name || '—'}</td>
                <td><span className="text-[0.74rem] font-semibold px-2 py-0.5 rounded bg-[var(--spc-view-info-bg,#e0f2fe)] text-[var(--spc-view-info,#0369a1)]">{a.location_type}</span></td>
                <td className="text-muted text-[0.8rem]">{a.source}</td>
                <td><StatusBadge row={a} /></td>
                <td>{renderRowActions('ALIAS', a, a.alias_name, () => {
                  setAliasForm({
                    id: a.id,
                    alias_name: a.alias_name,
                    official_name: a.official_name || '',
                    location_type: a.location_type || 'DISTRICT',
                    canonical_location_id: a.canonical_location_id || '',
                    source: a.source || 'ADMIN'
                  });
                  setShowAliasModal(true);
                })}</td>
              </tr>
            )}
          />
        </section>
      )}

      {/* 10. LOCATION REQUESTS */}
      {activeTab === 'requests' && (
        <section className="location-master__panel">
          <div className="flex justify-between items-center flex-wrap gap-2 mb-4">
            <h3 className="m-0 text-[1.1rem] font-bold text-ink">Location Requests ({pendingRequests.length})</h3>
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <select
                value={requestStatusFilter}
                onChange={e => { setRequestStatusFilter(e.target.value); loadRequests(e.target.value); }}
                className="w-full sm:w-auto px-2.5 py-1.5 bg-canvas border border-solid border-line rounded-md text-ink text-[0.83rem]"
              >
                <option value="PENDING">Pending</option>
                <option value="APPROVED">Approved</option>
                <option value="REJECTED">Rejected</option>
                <option value="MAPPED_TO_EXISTING">Mapped to Existing</option>
                <option value="ALL">All Requests</option>
              </select>
              <button type="button" onClick={() => loadRequests(requestStatusFilter)} className="px-2.5 py-1.5 bg-canvas border border-solid border-line rounded-md text-ink text-[0.8rem] cursor-pointer inline-flex items-center gap-1"><RefreshCw size={13} /> Refresh</button>
              <button type="button" onClick={openRequestLocationModal} className="location-master__primary border border-solid">+ Request Location</button>
            </div>
          </div>

          {pendingRequests.length === 0 ? (
            <div className="location-master__empty">No {requestStatusFilter === 'ALL' ? '' : requestStatusFilter.toLowerCase()} location requests found.</div>
          ) : (
            pendingRequests.map(r => (
              <div key={r.id} className="location-master__request">
                <div className="flex-1 min-w-0 w-full sm:w-auto sm:min-w-[220px]">
                  <div className="text-[0.98rem] font-bold text-[var(--spc-view-info,#2563eb)]">
                    {r.proposed_name} <span className="text-[0.74rem] font-semibold px-2 py-0.5 rounded bg-canvas border border-solid border-line text-ink ml-1">{r.requested_location_type}</span>
                    <span className="text-[0.72rem] font-bold px-2 py-0.5 rounded bg-[var(--spc-view-warning-bg,#fef9c3)] text-[var(--spc-view-warning,#a16207)] ml-1">{r.request_status}</span>
                  </div>
                  <div className="text-[0.82rem] text-muted mt-1">
                    {[r.state_name, r.district_name, r.proposed_pin_code ? `PIN ${r.proposed_pin_code}` : ''].filter(Boolean).join(' · ') || 'No parent specified'}
                    {r.requested_at ? ` · ${new Date(r.requested_at).toLocaleString('en-IN')}` : ''}
                  </div>
                  <div className="text-[0.82rem] text-ink mt-1">Reason: {r.reason || 'Not specified'}</div>
                  {r.review_remarks && <div className="text-[0.78rem] text-muted mt-1">Review Remarks: {r.review_remarks}</div>}
                </div>
                {canManageGlobal && r.request_status === 'PENDING' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={requestRemarks[r.id] || ''}
                      onChange={e => setRequestRemarks(prev => ({ ...prev, [r.id]: e.target.value }))}
                      placeholder="Review remarks..."
                      className="px-2.5 py-1.5 bg-surface border border-solid border-line rounded-md text-ink text-[0.8rem]"
                    />
                    <button type="button" onClick={() => handleProcessRequest(r.id, 'APPROVED')} className="px-3 py-1.5 bg-[var(--spc-view-success-fill,#047857)] border-0 rounded-md text-white font-bold cursor-pointer text-[0.8rem]">Approve & Create</button>
                    <button type="button" onClick={() => handleProcessRequest(r.id, 'MAPPED_TO_EXISTING')} className="px-3 py-1.5 bg-canvas border border-solid border-line rounded-md text-ink font-semibold cursor-pointer text-[0.8rem]">Mark Mapped</button>
                    <button type="button" onClick={() => handleProcessRequest(r.id, 'REJECTED')} className="px-3 py-1.5 bg-[var(--spc-view-danger-bg,#fef2f2)] border border-solid border-[var(--spc-view-danger-border,#fecaca)] rounded-md text-[var(--spc-view-danger,#b91c1c)] font-bold cursor-pointer text-[0.8rem]">Reject</button>
                  </div>
                )}
              </div>
            ))
          )}
        </section>
      )}

      {/* 11. CHANGE HISTORY */}
      {activeTab === 'history' && (
        <section className="location-master__panel">
          <h2 className="location-master__section-title m-0">Location Audit & Change History ({historyRows.length})</h2>
          {!historyAvailable ? (
            <div className="location-master__empty mt-3">{historyMessage || 'location_change_history table is not available yet.'}</div>
          ) : (
            <LocationDirectory
              table={DIRECTORY_TABLES.history}
              rows={historyRows}
              scope={`history:${historyTypeFilter}:${historyActionFilter}`}
              loading={loading}
              toolbar={(
                <>
                  <select value={historyTypeFilter} onChange={e => { setHistoryTypeFilter(e.target.value); loadHistory(e.target.value, historyActionFilter); }} className="w-full sm:w-auto px-2.5 py-1.5 bg-canvas border border-solid border-line rounded-md text-ink text-[0.82rem]">
                    <option value="ALL">All Entities</option>
                    <option value="ZONE">Zone</option>
                    <option value="STATE">State</option>
                    <option value="DISTRICT">District</option>
                    <option value="SUBDISTRICT">Sub-District</option>
                    <option value="BLOCK">Block</option>
                    <option value="SETTLEMENT">Settlement</option>
                    <option value="POST_OFFICE">Post Office</option>
                    <option value="ALIAS">Alias</option>
                    <option value="IMPORT">Import</option>
                  </select>
                  <select value={historyActionFilter} onChange={e => { setHistoryActionFilter(e.target.value); loadHistory(historyTypeFilter, e.target.value); }} className="w-full sm:w-auto px-2.5 py-1.5 bg-canvas border border-solid border-line rounded-md text-ink text-[0.82rem]">
                    <option value="ALL">All Actions</option>
                    <option value="CREATED">Created</option>
                    <option value="CORRECTED">Corrected</option>
                    <option value="RENAMED">Renamed</option>
                    <option value="DEACTIVATED">Deactivated</option>
                    <option value="REACTIVATED">Reactivated</option>
                  </select>
                  <button type="button" onClick={() => loadHistory(historyTypeFilter, historyActionFilter)} className="px-2.5 py-1.5 bg-canvas border border-solid border-line rounded-md text-ink text-[0.8rem] cursor-pointer inline-flex items-center gap-1"><RefreshCw size={13} /> Refresh</button>
                </>
              )}
              renderRow={(h, idx) => (
                <tr key={h.id || idx}>
                  <td className="text-muted text-[0.8rem] tabular-nums">{idx + 1}</td>
                  <td className="text-[0.78rem] text-muted tabular-nums">{h.changed_at ? new Date(h.changed_at).toLocaleString('en-IN') : '—'}</td>
                  <td><span className="text-[0.74rem] font-semibold px-2 py-0.5 rounded bg-[var(--spc-view-info-bg,#e0f2fe)] text-[var(--spc-view-info,#0369a1)]">{h.location_type}</span></td>
                  <td><span className="text-[0.74rem] font-bold px-2 py-0.5 rounded bg-canvas border border-solid border-line">{h.change_type}</span></td>
                  <td className="text-[0.8rem] text-ink">{formatDiffPreview(h.old_values, h.new_values)}</td>
                  <td className="text-[0.8rem] text-muted">{h.reason || '—'}</td>
                </tr>
              )}
            />
          )}
        </section>
      )}

      {/* MODAL: ADD STATE */}
      {showAddStateModal && (
        <div className="fixed inset-0 bg-[rgba(15,23,42,0.6)] backdrop-blur-[4px] flex items-center justify-center z-[1000] p-4">
          <div className="crm-saas-modal bg-surface border border-solid border-line rounded-2xl p-6 w-full max-w-[440px] text-ink">
            <h3 className="m-0 mb-4 text-[1.2rem] font-bold text-ink">Register New State / UT</h3>
            <form onSubmit={handleCreateState}>
              <div className="mb-3"><label className="text-[0.85rem] text-muted block mb-1 font-semibold">State LGD Code</label><input type="text" value={stateForm.state_lgd_code} onChange={e => setStateForm({ ...stateForm, state_lgd_code: e.target.value })} placeholder="e.g. 9 (UP), 3 (PB)" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border" /></div>
              <div className="mb-3"><label className="text-[0.85rem] text-muted block mb-1 font-semibold">State / UT Name *</label><input type="text" required value={stateForm.state_name} onChange={e => setStateForm({ ...stateForm, state_name: e.target.value })} placeholder="e.g. Telangana" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border" /></div>
              <div className="mb-3"><label className="text-[0.85rem] text-muted block mb-1 font-semibold">Short Code (ISO)</label><input type="text" value={stateForm.state_short_name} onChange={e => setStateForm({ ...stateForm, state_short_name: e.target.value.toUpperCase() })} placeholder="e.g. TS, UP, PB" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink font-bold box-border" /></div>
              <div className="mb-3"><label className="text-[0.85rem] text-muted block mb-1 font-semibold">Type</label><select value={stateForm.state_type} onChange={e => setStateForm({ ...stateForm, state_type: e.target.value })} className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border"><option value="STATE">State</option><option value="UNION_TERRITORY">Union Territory</option></select></div>
              <div className="mb-4"><label className="text-[0.85rem] text-muted block mb-1 font-semibold">Capital</label><input type="text" value={stateForm.capital} onChange={e => setStateForm({ ...stateForm, capital: e.target.value })} placeholder="e.g. Hyderabad" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border" /></div>
              <div className="flex justify-end gap-3"><button type="button" onClick={() => setShowAddStateModal(false)} className="px-4 py-2 bg-transparent border border-solid border-line rounded-lg text-muted cursor-pointer">Cancel</button><button type="submit" className="px-4 py-2 bg-[var(--spc-view-action,var(--accent-color))] border-0 rounded-lg text-[var(--crm-theme-on-accent,#ffffff)] font-bold cursor-pointer">Register</button></div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: ADD DISTRICT */}
      {showAddDistrictModal && (
        <div className="fixed inset-0 bg-[rgba(15,23,42,0.6)] backdrop-blur-[4px] flex items-center justify-center z-[1000] p-4">
          <div className="crm-saas-modal bg-surface border border-solid border-line rounded-2xl p-6 w-full max-w-[440px] text-ink">
            <h3 className="m-0 mb-4 text-[1.2rem] font-bold text-ink">Register New District</h3>
            <form onSubmit={handleCreateDistrict}>
              <div className="mb-3"><label className="text-[0.85rem] text-muted block mb-1 font-semibold">District LGD Code</label><input type="text" value={districtForm.district_lgd_code} onChange={e => setDistrictForm({ ...districtForm, district_lgd_code: e.target.value })} placeholder="e.g. 518, 188" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border" /></div>
              <div className="mb-3"><label className="text-[0.85rem] text-muted block mb-1 font-semibold">District Name *</label><input type="text" required value={districtForm.district_name} onChange={e => setDistrictForm({ ...districtForm, district_name: e.target.value })} placeholder="e.g. Ludhiana" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border" /></div>
              <div className="mb-4"><label className="text-[0.85rem] text-muted block mb-1 font-semibold">Short Name / Code</label><input type="text" value={districtForm.district_short_name} onChange={e => setDistrictForm({ ...districtForm, district_short_name: e.target.value.toUpperCase() })} placeholder="e.g. LDH, LKO" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink font-bold box-border" /></div>
              <div className="flex justify-end gap-3"><button type="button" onClick={() => setShowAddDistrictModal(false)} className="px-4 py-2 bg-transparent border border-solid border-line rounded-lg text-muted cursor-pointer">Cancel</button><button type="submit" className="px-4 py-2 bg-[var(--spc-view-success-fill,#047857)] border-0 rounded-lg text-white font-bold cursor-pointer">Register District</button></div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: EDIT STATE / DISTRICT / TEHSIL / BLOCK */}
      {editingItem && (
        <div className="fixed inset-0 bg-[rgba(15,23,42,0.6)] backdrop-blur-[4px] flex items-center justify-center z-[1000] p-4">
          <div className="crm-saas-modal bg-surface border border-solid border-line rounded-2xl p-6 w-full max-w-[480px] text-ink max-h-[90vh] overflow-y-auto">
            <h3 className="m-0 mb-4 text-[1.2rem] font-bold text-ink">✏️ Edit {editingItem.type === 'SUBDISTRICT' ? 'Sub-District / Tehsil' : editingItem.type}</h3>
            <form onSubmit={handleSaveEdit}>
              <div className="mb-3"><label className="text-[0.85rem] text-muted block mb-1 font-semibold">{editingItem.type === 'STATE' || editingItem.type === 'DISTRICT' ? 'LGD Code' : 'Code'}</label><input type="text" value={editForm.lgd_code} onChange={e => setEditForm({ ...editForm, lgd_code: e.target.value })} className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border" /></div>
              {editingItem.type === 'STATE' && (
                <>
                  <div className="mb-3"><label className="text-[0.85rem] text-muted block mb-1 font-semibold">State Type</label><select value={editForm.state_type} onChange={e => setEditForm({ ...editForm, state_type: e.target.value })} className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border"><option value="STATE">State</option><option value="UNION_TERRITORY">Union Territory</option></select></div>
                  <div className="mb-3"><label className="text-[0.85rem] text-muted block mb-1 font-semibold">Capital</label><input type="text" value={editForm.capital} onChange={e => setEditForm({ ...editForm, capital: e.target.value })} className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border" /></div>
                </>
              )}
              {(editingItem.type === 'TEHSIL' || editingItem.type === 'SUBDISTRICT') && (
                <div className="mb-3"><label className="text-[0.85rem] text-muted block mb-1 font-semibold">Sub-District Type</label><select value={editForm.sub_type} onChange={e => setEditForm({ ...editForm, sub_type: e.target.value })} className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border">{SUBDISTRICT_TYPE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select></div>
              )}
              <div className="mb-3"><label className="text-[0.85rem] text-muted block mb-1 font-semibold">Name *</label><input type="text" required value={editForm.name} onChange={e => setEditForm({ ...editForm, name: e.target.value })} className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border" /></div>
              <div className="mb-3"><label className="text-[0.85rem] text-muted block mb-1 font-semibold">Short Name / Code</label><input type="text" value={editForm.short_name} onChange={e => setEditForm({ ...editForm, short_name: e.target.value.toUpperCase() })} className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink font-bold box-border" /></div>
              <div className="mb-4"><label className="text-[0.85rem] text-muted block mb-1 font-semibold">Reason for Change / Note</label><input type="text" value={editForm.reason} onChange={e => setEditForm({ ...editForm, reason: e.target.value })} placeholder="Logged in Change History" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border" /></div>
              <div className="flex justify-end gap-3"><button type="button" onClick={() => setEditingItem(null)} className="px-4 py-2 bg-transparent border border-solid border-line rounded-lg text-muted cursor-pointer">Cancel</button><button type="submit" className="px-4 py-2 bg-[var(--spc-view-action,var(--accent-color))] border-0 rounded-lg text-[var(--crm-theme-on-accent,#ffffff)] font-bold cursor-pointer">Save Changes</button></div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: ADD TEHSIL */}
      {showAddSubdistrictModal && (
        <div className="fixed inset-0 bg-[rgba(15,23,42,0.6)] backdrop-blur-[4px] flex items-center justify-center z-[1000] p-4">
          <div className="crm-saas-modal bg-surface border border-solid border-line rounded-2xl p-6 w-full max-w-[460px] text-ink">
            <h3 className="m-0 mb-4 text-[1.2rem] font-bold text-ink">Register Tehsil / Sub-District</h3>
            <form onSubmit={handleCreateSubdistrict}>
              <div className="mb-3"><label className="text-[0.85rem] text-muted block mb-1 font-semibold">Sub-District Code</label><input type="text" value={subdistrictForm.subdistrict_code} onChange={e => setSubdistrictForm({ ...subdistrictForm, subdistrict_code: e.target.value })} placeholder="e.g. TEH-0012" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border" /></div>
              <div className="mb-3"><label className="text-[0.85rem] text-muted block mb-1 font-semibold">Sub-District Type</label><select value={subdistrictForm.subdistrict_type} onChange={e => setSubdistrictForm({ ...subdistrictForm, subdistrict_type: e.target.value })} className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border">{SUBDISTRICT_TYPE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select></div>
              <div className="mb-3"><label className="text-[0.85rem] text-muted block mb-1 font-semibold">Sub-District Name *</label><input type="text" required value={subdistrictForm.subdistrict_name} onChange={e => setSubdistrictForm({ ...subdistrictForm, subdistrict_name: e.target.value })} placeholder="e.g. Khanna Tehsil" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border" /></div>
              <div className="mb-4"><label className="text-[0.85rem] text-muted block mb-1 font-semibold">Short Name</label><input type="text" value={subdistrictForm.subdistrict_short_name} onChange={e => setSubdistrictForm({ ...subdistrictForm, subdistrict_short_name: e.target.value.toUpperCase() })} placeholder="e.g. KHN" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink font-bold box-border" /></div>
              <div className="flex justify-end gap-3"><button type="button" onClick={() => setShowAddSubdistrictModal(false)} className="px-4 py-2 bg-transparent border border-solid border-line rounded-lg text-muted cursor-pointer">Cancel</button><button type="submit" className="px-4 py-2 bg-[var(--spc-view-action,var(--accent-color))] border-0 rounded-lg text-[var(--crm-theme-on-accent,#ffffff)] font-bold cursor-pointer">Register Tehsil</button></div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: ADD BLOCK */}
      {showAddBlockModal && (
        <div className="fixed inset-0 bg-[rgba(15,23,42,0.6)] backdrop-blur-[4px] flex items-center justify-center z-[1000] p-4">
          <div className="crm-saas-modal bg-surface border border-solid border-line rounded-2xl p-6 w-full max-w-[460px] text-ink">
            <h3 className="m-0 mb-4 text-[1.2rem] font-bold text-ink">Register Development Block</h3>
            <form onSubmit={handleCreateBlock}>
              <div className="mb-3"><label className="text-[0.85rem] text-muted block mb-1 font-semibold">Block Code</label><input type="text" value={blockForm.block_code} onChange={e => setBlockForm({ ...blockForm, block_code: e.target.value })} placeholder="e.g. BLK-0042" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border" /></div>
              <div className="mb-3"><label className="text-[0.85rem] text-muted block mb-1 font-semibold">Block Name *</label><input type="text" required value={blockForm.block_name} onChange={e => setBlockForm({ ...blockForm, block_name: e.target.value })} placeholder="e.g. Khanna Block" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border" /></div>
              <div className="mb-4"><label className="text-[0.85rem] text-muted block mb-1 font-semibold">Block Short Name</label><input type="text" value={blockForm.block_short_name} onChange={e => setBlockForm({ ...blockForm, block_short_name: e.target.value.toUpperCase() })} placeholder="e.g. KHN" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink font-bold box-border" /></div>
              <div className="flex justify-end gap-3"><button type="button" onClick={() => setShowAddBlockModal(false)} className="px-4 py-2 bg-transparent border border-solid border-line rounded-lg text-muted cursor-pointer">Cancel</button><button type="submit" className="px-4 py-2 bg-[var(--spc-view-violet,#7c3aed)] border-0 rounded-lg text-white font-bold cursor-pointer">Register Block</button></div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: ADD / EDIT SETTLEMENT */}
      {showSettlementModal && (
        <div className="fixed inset-0 bg-[rgba(15,23,42,0.6)] backdrop-blur-[4px] flex items-center justify-center z-[1000] p-4">
          <div className="crm-saas-modal bg-surface border border-solid border-line rounded-2xl p-6 w-full max-w-[460px] text-ink">
            <h3 className="m-0 mb-4 text-[1.2rem] font-bold text-ink">{settlementForm.id ? 'Edit' : 'Register'} City / Town / Village</h3>
            <form onSubmit={handleSaveSettlement}>
              <div className="mb-3"><label className="text-[0.85rem] text-muted block mb-1 font-semibold">Name *</label><input type="text" required value={settlementForm.settlement_name} onChange={e => setSettlementForm({ ...settlementForm, settlement_name: e.target.value })} placeholder="e.g. Mandi Dabwali" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border" /></div>
              <div className="mb-3"><label className="text-[0.85rem] text-muted block mb-1 font-semibold">Type</label><select value={settlementForm.settlement_type} onChange={e => setSettlementForm({ ...settlementForm, settlement_type: e.target.value })} className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border">{SETTLEMENT_TYPE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select></div>
              <div className="mb-3"><label className="text-[0.85rem] text-muted block mb-1 font-semibold">Code (Optional)</label><input type="text" value={settlementForm.settlement_code} onChange={e => setSettlementForm({ ...settlementForm, settlement_code: e.target.value.toUpperCase() })} placeholder="Auto-generated if empty" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border" /></div>
              <div className="mb-3"><label className="text-[0.85rem] text-muted block mb-1 font-semibold">PIN Code (Optional)</label><input type="text" inputMode="numeric" maxLength={6} value={settlementForm.pin_code} onChange={e => setSettlementForm({ ...settlementForm, pin_code: e.target.value.replace(/\D/g, '').slice(0, 6) })} placeholder="6-digit PIN" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink tabular-nums box-border" /></div>
              <div className="mb-3"><label className="text-[0.85rem] text-muted block mb-1 font-semibold">Tehsil (Optional)</label><select value={settlementForm.subdistrict_id} onChange={e => setSettlementForm({ ...settlementForm, subdistrict_id: e.target.value })} className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border"><option value="">None</option>{subdistrictsList.map(sub => <option key={sub.id} value={sub.id}>{sub.subdistrict_name}</option>)}</select></div>
              <div className="mb-4"><label className="text-[0.85rem] text-muted block mb-1 font-semibold">Block (Optional)</label><select value={settlementForm.block_id} onChange={e => setSettlementForm({ ...settlementForm, block_id: e.target.value })} className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border"><option value="">None</option>{blocksList.map(b => <option key={b.id} value={b.id}>{b.block_name}</option>)}</select></div>
              <div className="flex justify-end gap-3"><button type="button" onClick={() => setShowSettlementModal(false)} className="px-4 py-2 bg-transparent border border-solid border-line rounded-lg text-muted cursor-pointer">Cancel</button><button type="submit" className="px-4 py-2 bg-cyan-600 border-0 rounded-lg text-white font-bold cursor-pointer">Save</button></div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: ADD / EDIT POST OFFICE */}
      {showPostOfficeModal && (
        <div className="fixed inset-0 bg-[rgba(15,23,42,0.6)] backdrop-blur-[4px] flex items-center justify-center z-[1000] p-4">
          <div className="crm-saas-modal bg-surface border border-solid border-line rounded-2xl p-6 w-full max-w-[460px] text-ink">
            <h3 className="m-0 mb-4 text-[1.2rem] font-bold text-ink">{postOfficeForm.id ? 'Edit' : 'Register'} Post Office / PIN</h3>
            <form onSubmit={handleSavePostOffice}>
              <div className="mb-3"><label className="text-[0.85rem] text-muted block mb-1 font-semibold">PIN Code (6 digits) *</label><input type="text" required inputMode="numeric" maxLength={6} value={postOfficeForm.pin_code} onChange={e => setPostOfficeForm({ ...postOfficeForm, pin_code: e.target.value.replace(/\D/g, '').slice(0, 6) })} placeholder="e.g. 141001" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink tabular-nums box-border" /></div>
              <div className="mb-3"><label className="text-[0.85rem] text-muted block mb-1 font-semibold">Post Office Name *</label><input type="text" required value={postOfficeForm.post_office_name} onChange={e => setPostOfficeForm({ ...postOfficeForm, post_office_name: e.target.value })} placeholder="e.g. Ludhiana Head Post Office" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border" /></div>
              <div className="mb-3"><label className="text-[0.85rem] text-muted block mb-1 font-semibold">Type (Optional)</label><input type="text" value={postOfficeForm.post_office_type} onChange={e => setPostOfficeForm({ ...postOfficeForm, post_office_type: e.target.value })} placeholder="e.g. Head Office / Sub Office" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border" /></div>
              <div className="mb-3"><label className="text-[0.85rem] text-muted block mb-1 font-semibold">Delivery Status (Optional)</label><input type="text" value={postOfficeForm.delivery_status} onChange={e => setPostOfficeForm({ ...postOfficeForm, delivery_status: e.target.value })} placeholder="e.g. Delivery / Non-Delivery" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border" /></div>
              <div className="mb-4"><label className="text-[0.85rem] text-muted block mb-1 font-semibold">Linked City / Village (Optional)</label><select value={postOfficeForm.settlement_id} onChange={e => setPostOfficeForm({ ...postOfficeForm, settlement_id: e.target.value })} className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border"><option value="">None</option>{settlementsList.map(st => <option key={st.id} value={st.id}>{st.settlement_name}</option>)}</select></div>
              <div className="flex justify-end gap-3"><button type="button" onClick={() => setShowPostOfficeModal(false)} className="px-4 py-2 bg-transparent border border-solid border-line rounded-lg text-muted cursor-pointer">Cancel</button><button type="submit" className="px-4 py-2 bg-indigo-600 border-0 rounded-lg text-white font-bold cursor-pointer">Save</button></div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: ALL-IN-ONE IMPORT (Template → Upload → Preview → Confirm Upload) */}
      {showImportModal && (
        <div className="fixed inset-0 bg-[rgba(15,23,42,0.6)] backdrop-blur-[4px] flex items-center justify-center z-[1000] p-4">
          <div className="crm-saas-modal bg-surface border border-solid border-line rounded-2xl p-6 w-full max-w-[920px] text-ink max-h-[92vh] overflow-y-auto">
            <div className="flex justify-between items-center gap-2 mb-4 pb-3 border-0 border-b border-solid border-line">
              <div>
                <h3 className="m-0 text-[1.2rem] font-bold text-ink flex items-center gap-2">
                  <Upload size={20} className="text-[var(--spc-view-info,#2563eb)]" /> Import Location Master
                </h3>
                <p className="m-0 mt-1 text-[0.82rem] text-muted">
                  Step 1: Download Template → Step 2: Upload File (.xlsx / .csv) → Step 3: Preview → Step 4: Confirm Upload
                </p>
              </div>
              <button type="button" onClick={() => setShowImportModal(false)} aria-label="Close import modal" className="bg-transparent border-0 text-muted cursor-pointer p-1">
                <X size={20} />
              </button>
            </div>

            {importModalError && (
              <div role="alert" className="mb-4 p-3 rounded-lg bg-[var(--spc-view-danger-bg,#fef2f2)] border border-solid border-[var(--spc-view-danger-border,#fecaca)] text-[var(--spc-view-danger,#b91c1c)] text-[0.83rem] font-semibold flex items-center gap-2">
                <AlertCircle size={16} /> {importModalError}
              </div>
            )}

            {/* Step 1: Template */}
            <div className="mb-4 p-3.5 rounded-xl bg-canvas border border-solid border-line flex justify-between items-center flex-wrap gap-2">
              <div>
                <div className="text-[0.88rem] font-bold text-ink">1. Download Excel Template</div>
                <div className="text-[0.78rem] text-muted">Use the standard .xlsx template with State, District, Tehsil, Block, Settlement & PIN columns.</div>
              </div>
              <button
                type="button"
                onClick={handleDownloadTemplate}
                className="px-3.5 py-2 bg-surface border border-solid border-line rounded-lg text-ink font-semibold cursor-pointer text-[0.82rem] flex items-center gap-1.5 whitespace-nowrap"
              >
                <FileSpreadsheet size={15} className="text-[var(--spc-view-success,#16a34a)]" /> Download Template (.xlsx)
              </button>
            </div>

            {/* Step 2: Upload */}
            <div className="mb-4 p-3.5 rounded-xl bg-canvas border border-solid border-line">
              <label className="text-[0.88rem] font-bold text-ink block mb-2">2. Upload File (.xlsx or .csv)</label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="file"
                  accept=".xlsx, .csv"
                  onChange={e => {
                    const file = e.target.files?.[0] || null;
                    setImportFile(file);
                    setParsedImportRows([]);
                    setImportPreview(null);
                    setImportSummary(null);
                    setImportModalError('');
                    if (file) handleValidatePreview(file);
                  }}
                  className="flex-1 min-w-0 w-full sm:w-auto sm:min-w-[220px] p-2 bg-surface border border-solid border-line rounded-lg text-ink text-[0.84rem] box-border"
                />
                {importFile && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => handleValidatePreview(importFile)}
                    className="px-3 py-2 bg-surface border border-solid border-line rounded-lg text-ink font-semibold cursor-pointer text-[0.8rem] disabled:opacity-50"
                  >
                    Re-Validate
                  </button>
                )}
              </div>
              {loading && !importPreview && (
                <div className="mt-2 text-[0.8rem] text-muted">Reading and validating file…</div>
              )}
            </div>

            {/* Step 3: Preview */}
            {importPreview && (
              <div className="mb-4 p-3.5 rounded-xl bg-canvas border border-solid border-line">
                <h4 className="m-0 mb-2.5 text-[0.9rem] font-bold text-ink">
                  3. Validation Preview {importPreview.batchCode ? `(${importPreview.batchCode})` : ''}
                </h4>
                <div className="location-master__import-results mb-3">
                  <div className="bg-surface p-2.5 rounded border border-solid border-line"><div className="text-[0.72rem] text-muted font-semibold">Total</div><div className="text-[1.1rem] font-bold tabular-nums">{importPreview.total}</div></div>
                  <div className="bg-surface p-2.5 rounded border border-solid border-line"><div className="text-[0.72rem] text-[var(--spc-view-success,#15803d)] font-semibold">Valid</div><div className="text-[1.1rem] font-bold tabular-nums">{importPreview.valid}</div></div>
                  <div className="bg-surface p-2.5 rounded border border-solid border-line"><div className="text-[0.72rem] text-[var(--spc-view-warning,#a16207)] font-semibold">Duplicates</div><div className="text-[1.1rem] font-bold tabular-nums">{importPreview.duplicates}</div></div>
                  <div className="bg-surface p-2.5 rounded border border-solid border-line"><div className="text-[0.72rem] text-[var(--spc-view-danger,#b91c1c)] font-semibold">Invalid</div><div className="text-[1.1rem] font-bold tabular-nums">{importPreview.invalid}</div></div>
                </div>
                {importPreview.previewRows?.length > 0 && (
                  <div className="location-master__table-scroll max-h-[260px]">
                    <table className="location-master__table">
                      <thead><tr><th>#</th><th>State</th><th>District</th><th>Tehsil</th><th>Block</th><th>Settlement</th><th>PIN</th><th>Status</th></tr></thead>
                      <tbody>
                        {importPreview.previewRows.map(pr => (
                          <tr key={pr.row_number}>
                            <td className="tabular-nums">{pr.row_number}</td>
                            <td>{pr.state_name_raw || '—'}</td>
                            <td>{pr.district_name_raw || '—'}</td>
                            <td>{pr.subdistrict_name_raw || '—'}</td>
                            <td>{pr.block_name_raw || '—'}</td>
                            <td>{pr.settlement_name_raw || '—'}</td>
                            <td className="tabular-nums">{pr.pin_code_raw || '—'}</td>
                            <td>
                              <span className={
                                pr.validation_status === 'VALID'
                                  ? 'text-[0.72rem] font-bold text-[var(--spc-view-success,#15803d)]'
                                  : pr.validation_status === 'DUPLICATE'
                                    ? 'text-[0.72rem] font-bold text-[var(--spc-view-warning,#a16207)]'
                                    : 'text-[0.72rem] font-bold text-[var(--spc-view-danger,#b91c1c)]'
                              }>
                                {pr.validation_status}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* Import Result Summary */}
            {importSummary && (
              <div className="mb-4 p-3.5 rounded-xl bg-[var(--spc-view-success-bg,#f0fdf4)] border border-solid border-[var(--spc-view-success-border,#bbf7d0)]">
                <h4 className="m-0 mb-2.5 text-[0.92rem] font-bold text-[var(--spc-view-success,#15803d)] flex items-center gap-1.5">
                  <CheckCircle2 size={17} /> Upload Confirmed & Completed
                </h4>
                <div className="location-master__import-results">
                  <div className="bg-surface p-2 rounded border border-solid border-line"><div className="text-[0.7rem] text-muted font-semibold">Processed</div><div className="text-[1.05rem] font-bold tabular-nums">{importSummary.totalProcessed || 0}</div></div>
                  <div className="bg-surface p-2 rounded border border-solid border-line"><div className="text-[0.7rem] text-[var(--spc-view-success,#15803d)] font-semibold">States</div><div className="text-[1.05rem] font-bold tabular-nums">{importSummary.createdStates || 0}</div></div>
                  <div className="bg-surface p-2 rounded border border-solid border-line"><div className="text-[0.7rem] text-[var(--spc-view-success,#15803d)] font-semibold">Districts</div><div className="text-[1.05rem] font-bold tabular-nums">{importSummary.createdDistricts || 0}</div></div>
                  <div className="bg-surface p-2 rounded border border-solid border-line"><div className="text-[0.7rem] text-[var(--spc-view-success,#15803d)] font-semibold">Tehsils</div><div className="text-[1.05rem] font-bold tabular-nums">{importSummary.createdSubdistricts || 0}</div></div>
                  <div className="bg-surface p-2 rounded border border-solid border-line"><div className="text-[0.7rem] text-[var(--spc-view-success,#15803d)] font-semibold">Blocks</div><div className="text-[1.05rem] font-bold tabular-nums">{importSummary.createdBlocks || 0}</div></div>
                  <div className="bg-surface p-2 rounded border border-solid border-line"><div className="text-[0.7rem] text-[var(--spc-view-success,#15803d)] font-semibold">Settlements</div><div className="text-[1.05rem] font-bold tabular-nums">{importSummary.createdSettlements || 0}</div></div>
                  <div className="bg-surface p-2 rounded border border-solid border-line"><div className="text-[0.7rem] text-[var(--spc-view-success,#15803d)] font-semibold">Post Offices</div><div className="text-[1.05rem] font-bold tabular-nums">{importSummary.createdPostOffices || 0}</div></div>
                  <div className="bg-surface p-2 rounded border border-solid border-line"><div className="text-[0.7rem] text-[var(--spc-view-danger,#b91c1c)] font-semibold">Errors</div><div className="text-[1.05rem] font-bold tabular-nums">{importSummary.errorCount || 0}</div></div>
                </div>
                {importSummary.errors?.length > 0 && (
                  <div className="mt-2.5 text-[0.78rem] text-[var(--spc-view-danger,#b91c1c)] max-h-32 overflow-auto bg-surface p-2 rounded border border-solid border-line">
                    {importSummary.errors.map((err, i) => <div key={i}>• {err}</div>)}
                  </div>
                )}
              </div>
            )}

            {/* Recent Import Batches (moved from removed Import tab) */}
            {batchesAvailable && importBatches.length > 0 && (
              <div className="mb-4 p-3.5 rounded-xl bg-canvas border border-solid border-line">
                <h4 className="m-0 mb-2 text-[0.88rem] font-bold text-ink">Recent Import Batches</h4>
                <div className="location-master__table-scroll max-h-[180px]">
                  <table className="location-master__table">
                    <thead><tr><th>Batch</th><th>File</th><th>Total</th><th>Valid</th><th>Dup</th><th>Err</th><th>Status</th></tr></thead>
                    <tbody>
                      {importBatches.map(b => (
                        <tr key={b.id}>
                          <td className="font-bold text-[0.78rem]">{b.batch_code}</td>
                          <td className="text-[0.78rem]">{b.source_file_name}</td>
                          <td className="tabular-nums text-[0.78rem]">{b.total_rows ?? 0}</td>
                          <td className="tabular-nums text-[0.78rem]">{b.valid_rows ?? 0}</td>
                          <td className="tabular-nums text-[0.78rem]">{b.duplicate_rows ?? 0}</td>
                          <td className="tabular-nums text-[0.78rem]">{b.error_rows ?? 0}</td>
                          <td className="text-[0.76rem]">{b.batch_status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Step 4: Confirm Upload */}
            <div className="flex justify-end items-center gap-3 pt-2 border-0 border-t border-solid border-line">
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="px-4 py-2 bg-transparent border border-solid border-line rounded-lg text-muted font-semibold cursor-pointer"
              >
                {importSummary ? 'Done' : 'Cancel'}
              </button>
              {canAdd && !importSummary && (
                <button
                  type="button"
                  disabled={loading || parsedImportRows.length === 0 || (importPreview && importPreview.valid === 0)}
                  onClick={handleImportSubmit}
                  className="px-5 py-2 bg-[var(--spc-view-action,var(--accent-color))] border-0 rounded-lg text-[var(--crm-theme-on-accent,#ffffff)] font-bold cursor-pointer disabled:opacity-50 flex items-center gap-2 text-[0.85rem]"
                >
                  <CheckCircle2 size={16} /> {loading ? 'Uploading…' : `4. Confirm Upload${importPreview?.valid ? ` (${importPreview.valid} valid)` : ''}`}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: ADD / EDIT MULTI-LEVEL ZONE (State / District / Tehsil / Block) */}
      {showZoneModal && (
        <div className="fixed inset-0 bg-[rgba(15,23,42,0.6)] backdrop-blur-[4px] flex items-center justify-center z-[1000] p-4">
          <div className="crm-saas-modal bg-surface border border-solid border-line rounded-2xl p-6 w-full max-w-[760px] text-ink max-h-[92vh] overflow-y-auto">
            <div className="flex justify-between items-center mb-4">
              <h3 className="m-0 text-[1.2rem] font-bold text-ink">{zoneForm.id ? 'Edit' : 'Create'} Location Zone</h3>
              <button type="button" onClick={() => setShowZoneModal(false)} aria-label="Close zone modal" className="bg-transparent border-0 text-muted cursor-pointer p-1"><X size={18} /></button>
            </div>
            <form onSubmit={handleSaveZone}>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
                <div>
                  <label className="text-[0.82rem] text-muted block mb-1 font-semibold">Zone Code *</label>
                  <input type="text" required value={zoneForm.zone_code} onChange={e => setZoneForm({ ...zoneForm, zone_code: e.target.value.toUpperCase() })} placeholder="e.g. PB_NORTH" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink font-bold box-border" />
                </div>
                <div>
                  <label className="text-[0.82rem] text-muted block mb-1 font-semibold">Zone Name *</label>
                  <input type="text" required value={zoneForm.zone_name} onChange={e => setZoneForm({ ...zoneForm, zone_name: e.target.value })} placeholder="e.g. Punjab North Zone" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border" />
                </div>
              </div>
              <div className="mb-3">
                <label className="text-[0.82rem] text-muted block mb-1 font-semibold">Description / Coverage Note</label>
                <input type="text" value={zoneForm.description} onChange={e => setZoneForm({ ...zoneForm, description: e.target.value })} placeholder="Optional notes about this zone" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border" />
              </div>

              <div className="mb-4">
                {isMasterAdmin ? (
                  <label className="flex items-center gap-2 text-[0.82rem] text-ink font-semibold cursor-pointer p-2.5 rounded-lg bg-canvas border border-solid border-line">
                    <input
                      type="checkbox"
                      checked={Boolean(zoneForm.is_global)}
                      onChange={e => setZoneForm(prev => ({ ...prev, is_global: e.target.checked }))}
                    />
                    <span>Global Zone (visible to all tenants; editable only by Master Admin)</span>
                  </label>
                ) : (
                  <div className="text-[0.78rem] text-muted px-2.5 py-2 rounded-lg bg-canvas border border-solid border-line">
                    This custom zone will be private to your organization.
                  </div>
                )}
              </div>

              {/* 1. STATES */}
              <div className="mb-4 p-3.5 rounded-xl bg-canvas border border-solid border-line">
                <div className="flex justify-between items-center flex-wrap gap-2 mb-2">
                  <label className="text-[0.84rem] text-ink font-bold">1. Whole States / UTs ({zoneForm.state_ids.length} selected)</label>
                  <div className="flex items-center gap-2">
                    <input type="text" value={zoneStateSearch} onChange={e => setZoneStateSearch(e.target.value)} placeholder="Search state..." className="px-2 py-1 bg-surface border border-solid border-line rounded text-[0.78rem] text-ink" />
                    <button type="button" onClick={() => setZoneForm(prev => ({ ...prev, state_ids: statesList.map(s => s.id) }))} className="text-[0.74rem] text-[var(--spc-view-info,#2563eb)] bg-transparent border-0 cursor-pointer font-semibold">All</button>
                    <button type="button" onClick={() => setZoneForm(prev => ({ ...prev, state_ids: [] }))} className="text-[0.74rem] text-muted bg-transparent border-0 cursor-pointer font-semibold">Clear</button>
                  </div>
                </div>
                <div className="max-h-36 overflow-y-auto grid grid-cols-1 sm:grid-cols-3 gap-1">
                  {statesList
                    .filter(st => st.state_name.toLowerCase().includes(zoneStateSearch.trim().toLowerCase()))
                    .map(st => {
                      const checked = zoneForm.state_ids.includes(st.id);
                      return (
                        <label key={st.id} className="flex items-center gap-1.5 text-[0.8rem] text-ink cursor-pointer py-0.5">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => setZoneForm(prev => ({
                              ...prev,
                              state_ids: checked ? prev.state_ids.filter(x => x !== st.id) : [...prev.state_ids, st.id]
                            }))}
                          />
                          <span>{st.state_name}</span>
                        </label>
                      );
                    })}
                </div>
              </div>

              {/* 2. DISTRICTS & 3. TEHSILS / BLOCKS */}
              <div className="mb-4 p-3.5 rounded-xl bg-canvas border border-solid border-line">
                <div className="text-[0.84rem] text-ink font-bold mb-2">
                  2. Specific Districts, Tehsils (Sub-Districts) & Blocks
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mb-3">
                  <select value={zonePickerStateId} onChange={e => handleZonePickerStateChange(e.target.value)} className="w-full p-2 bg-surface border border-solid border-line rounded-lg text-ink text-[0.83rem]">
                    <option value="">Pick State to browse Districts…</option>
                    {statesList.map(st => <option key={st.id} value={st.id}>{st.state_name}</option>)}
                  </select>
                  <select value={zonePickerDistrictId} disabled={!zonePickerStateId} onChange={e => handleZonePickerDistrictChange(e.target.value)} className="w-full p-2 bg-surface border border-solid border-line rounded-lg text-ink text-[0.83rem] disabled:opacity-60">
                    <option value="">{zonePickerStateId ? 'Pick District to browse Tehsils & Blocks…' : 'Select State First'}</option>
                    {zonePickerDistricts.map(d => <option key={d.id} value={d.id}>{d.district_name}</option>)}
                  </select>
                </div>

                {zonePickerDistricts.length > 0 && (
                  <div className="mb-3">
                    <div className="text-[0.76rem] font-semibold text-muted mb-1">Districts in selected State:</div>
                    <div className="max-h-28 overflow-y-auto grid grid-cols-1 sm:grid-cols-3 gap-1 p-2 rounded bg-surface border border-solid border-line">
                      {zonePickerDistricts.map(d => (
                        <label key={d.id} className="flex items-center gap-1.5 text-[0.78rem] text-ink cursor-pointer">
                          <input
                            type="checkbox"
                            checked={zoneForm.district_ids.includes(d.id)}
                            onChange={() => toggleZoneTarget('district_ids', 'districts', d.id, d.district_name)}
                          />
                          <span>{d.district_name}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                {zonePickerDistrictId && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mb-3">
                    <div>
                      <div className="text-[0.76rem] font-semibold text-muted mb-1">Tehsils / Sub-Districts ({zonePickerSubdistricts.length}):</div>
                      <div className="max-h-28 overflow-y-auto p-2 rounded bg-surface border border-solid border-line space-y-1">
                        {zonePickerSubdistricts.length === 0 ? <div className="text-[0.75rem] text-muted">No tehsils registered.</div> : zonePickerSubdistricts.map(sub => (
                          <label key={sub.id} className="flex items-center gap-1.5 text-[0.78rem] text-ink cursor-pointer">
                            <input
                              type="checkbox"
                              checked={zoneForm.subdistrict_ids.includes(sub.id)}
                              onChange={() => toggleZoneTarget('subdistrict_ids', 'subdistricts', sub.id, sub.subdistrict_name)}
                            />
                            <span>{sub.subdistrict_name}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                    <div>
                      <div className="text-[0.76rem] font-semibold text-muted mb-1">Development Blocks ({zonePickerBlocks.length}):</div>
                      <div className="max-h-28 overflow-y-auto p-2 rounded bg-surface border border-solid border-line space-y-1">
                        {zonePickerBlocks.length === 0 ? <div className="text-[0.75rem] text-muted">No blocks registered.</div> : zonePickerBlocks.map(blk => (
                          <label key={blk.id} className="flex items-center gap-1.5 text-[0.78rem] text-ink cursor-pointer">
                            <input
                              type="checkbox"
                              checked={zoneForm.block_ids.includes(blk.id)}
                              onChange={() => toggleZoneTarget('block_ids', 'blocks', blk.id, blk.block_name)}
                            />
                            <span>{blk.block_name}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* Selected Chips */}
                {(zoneForm.district_ids.length > 0 || zoneForm.subdistrict_ids.length > 0 || zoneForm.block_ids.length > 0) && (
                  <div className="flex flex-wrap gap-1.5 pt-2 border-0 border-t border-solid border-line">
                    {zoneForm.district_ids.map(id => (
                      <span key={`d-${id}`} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.74rem] font-semibold bg-[var(--spc-view-success-bg,#dcfce7)] text-[var(--spc-view-success,#15803d)]">
                        District: {zoneLabels.districts[id] || id.slice(0, 6)}
                        <button type="button" onClick={() => toggleZoneTarget('district_ids', 'districts', id)} className="bg-transparent border-0 text-inherit cursor-pointer p-0 leading-none">×</button>
                      </span>
                    ))}
                    {zoneForm.subdistrict_ids.map(id => (
                      <span key={`s-${id}`} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.74rem] font-semibold bg-[var(--spc-view-info-bg,#e0f2fe)] text-[var(--spc-view-info,#0369a1)]">
                        Tehsil: {zoneLabels.subdistricts[id] || id.slice(0, 6)}
                        <button type="button" onClick={() => toggleZoneTarget('subdistrict_ids', 'subdistricts', id)} className="bg-transparent border-0 text-inherit cursor-pointer p-0 leading-none">×</button>
                      </span>
                    ))}
                    {zoneForm.block_ids.map(id => (
                      <span key={`b-${id}`} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.74rem] font-semibold bg-[var(--spc-view-violet-bg,#f3e8ff)] text-[var(--spc-view-violet,#6b21a8)]">
                        Block: {zoneLabels.blocks[id] || id.slice(0, 6)}
                        <button type="button" onClick={() => toggleZoneTarget('block_ids', 'blocks', id)} className="bg-transparent border-0 text-inherit cursor-pointer p-0 leading-none">×</button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-3">
                <button type="button" onClick={() => setShowZoneModal(false)} className="px-4 py-2 bg-transparent border border-solid border-line rounded-lg text-muted cursor-pointer">Cancel</button>
                <button type="submit" className="px-4 py-2 bg-[var(--spc-view-violet,#7c3aed)] border-0 rounded-lg text-white font-bold cursor-pointer">Save Zone</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: REQUEST NEW LOCATION (FOR ANY TENANT) */}
      {showRequestLocationModal && (
        <div className="fixed inset-0 bg-[rgba(15,23,42,0.6)] backdrop-blur-[4px] flex items-center justify-center z-[1000] p-4">
          <div className="crm-saas-modal bg-surface border border-solid border-line rounded-2xl p-6 w-full max-w-[460px] text-ink">
            <div className="flex justify-between items-center mb-4">
              <h3 className="m-0 text-[1.15rem] font-bold text-ink">Request Missing Location</h3>
              <button type="button" onClick={() => setShowRequestLocationModal(false)} aria-label="Close request modal" className="bg-transparent border-0 text-muted cursor-pointer p-1"><X size={18} /></button>
            </div>
            <form onSubmit={handleSubmitNewLocationRequest}>
              <div className="mb-3">
                <label className="text-[0.82rem] text-muted block mb-1 font-semibold">Location Type *</label>
                <select value={requestLocForm.requested_location_type} onChange={e => setRequestLocForm({ ...requestLocForm, requested_location_type: e.target.value })} className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border">
                  <option value="STATE">State / UT</option>
                  <option value="DISTRICT">District</option>
                  <option value="SUBDISTRICT">Tehsil / Sub-District</option>
                  <option value="BLOCK">Development Block</option>
                  <option value="SETTLEMENT">City / Town / Village</option>
                  <option value="POST_OFFICE">Post Office / PIN</option>
                </select>
              </div>
              {requestLocForm.requested_location_type !== 'STATE' && (
                <div className="mb-3">
                  <label className="text-[0.82rem] text-muted block mb-1 font-semibold">Parent State (Optional)</label>
                  <select value={requestLocForm.state_id} onChange={e => setRequestLocForm({ ...requestLocForm, state_id: e.target.value, district_id: '' })} className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border">
                    <option value="">Select State…</option>
                    {statesList.map(st => <option key={st.id} value={st.id}>{st.state_name}</option>)}
                  </select>
                </div>
              )}
              <div className="mb-3">
                <label className="text-[0.82rem] text-muted block mb-1 font-semibold">Proposed Location Name *</label>
                <input type="text" required value={requestLocForm.proposed_name} onChange={e => setRequestLocForm({ ...requestLocForm, proposed_name: e.target.value })} placeholder="e.g. New Industrial Area / Tehsil Name" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border" />
              </div>
              <div className="mb-3">
                <label className="text-[0.82rem] text-muted block mb-1 font-semibold">PIN Code (Optional)</label>
                <input type="text" inputMode="numeric" maxLength={6} value={requestLocForm.proposed_pin_code} onChange={e => setRequestLocForm({ ...requestLocForm, proposed_pin_code: e.target.value.replace(/\D/g, '').slice(0, 6) })} placeholder="6-digit PIN" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink tabular-nums box-border" />
              </div>
              <div className="mb-4">
                <label className="text-[0.82rem] text-muted block mb-1 font-semibold">Reason / Details *</label>
                <textarea required rows={3} value={requestLocForm.reason} onChange={e => setRequestLocForm({ ...requestLocForm, reason: e.target.value })} placeholder="Mention State / District / reference details for Master Admin approval" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border" />
              </div>
              <div className="flex justify-end gap-3">
                <button type="button" onClick={() => setShowRequestLocationModal(false)} className="px-4 py-2 bg-transparent border border-solid border-line rounded-lg text-muted cursor-pointer">Cancel</button>
                <button type="submit" disabled={requestSubmitting} className="px-4 py-2 bg-[var(--spc-view-action,var(--accent-color))] border-0 rounded-lg text-[var(--crm-theme-on-accent,#ffffff)] font-bold cursor-pointer disabled:opacity-60">
                  {requestSubmitting ? 'Submitting…' : 'Submit Request'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: ADD / EDIT ALIAS */}
      {showAliasModal && (
        <div className="fixed inset-0 bg-[rgba(15,23,42,0.6)] backdrop-blur-[4px] flex items-center justify-center z-[1000] p-4">
          <div className="crm-saas-modal bg-surface border border-solid border-line rounded-2xl p-6 w-full max-w-[460px] text-ink">
            <h3 className="m-0 mb-4 text-[1.2rem] font-bold text-ink">{aliasForm.id ? 'Edit' : 'Add'} Location Alias</h3>
            <form onSubmit={handleSaveAlias}>
              <div className="mb-3"><label className="text-[0.85rem] text-muted block mb-1 font-semibold">Alias / Alternate Spelling *</label><input type="text" required value={aliasForm.alias_name} onChange={e => setAliasForm({ ...aliasForm, alias_name: e.target.value })} placeholder="e.g. Gurgaon" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border" /></div>
              <div className="mb-3"><label className="text-[0.85rem] text-muted block mb-1 font-semibold">Official / Canonical Name *</label><input type="text" required value={aliasForm.official_name} onChange={e => setAliasForm({ ...aliasForm, official_name: e.target.value })} placeholder="e.g. Gurugram" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border" /></div>
              <div className="mb-3"><label className="text-[0.85rem] text-muted block mb-1 font-semibold">Location Type</label><select value={aliasForm.location_type} onChange={e => setAliasForm({ ...aliasForm, location_type: e.target.value })} className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border">{ALIAS_TYPE_OPTIONS.map(t => <option key={t} value={t}>{t}</option>)}</select></div>
              <div className="mb-3"><label className="text-[0.85rem] text-muted block mb-1 font-semibold">Target District / Canonical UUID (Optional)</label><input type="text" value={aliasForm.canonical_location_id} onChange={e => setAliasForm({ ...aliasForm, canonical_location_id: e.target.value })} placeholder="UUID (optional)" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border" /></div>
              <div className="mb-4"><label className="text-[0.85rem] text-muted block mb-1 font-semibold">Source</label><input type="text" value={aliasForm.source} onChange={e => setAliasForm({ ...aliasForm, source: e.target.value })} placeholder="ADMIN" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border" /></div>
              <div className="flex justify-end gap-3"><button type="button" onClick={() => setShowAliasModal(false)} className="px-4 py-2 bg-transparent border border-solid border-line rounded-lg text-muted cursor-pointer">Cancel</button><button type="submit" className="px-4 py-2 bg-[var(--spc-view-action,var(--accent-color))] border-0 rounded-lg text-[var(--crm-theme-on-accent,#ffffff)] font-bold cursor-pointer">Save Alias</button></div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
