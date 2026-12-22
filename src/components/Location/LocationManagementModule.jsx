'use client';

import './LocationManagementLayout.css';
import MobileTableView, { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import { useCRMPageSize, useCRMResizableTable } from '@/components/common/CRMDesignSystem';
import { ColumnResizer } from '@/utils/tableColumnResize';
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Globe, MapPin, Compass, Layers, ShieldCheck, Plus, RefreshCw, Search,
  CheckCircle2, AlertCircle, FileSpreadsheet, History, Filter, ArrowRight, Eye, Upload, X, Building, Check
} from 'lucide-react';
import Papa from 'papaparse';
import {
  getLocationExplorer,
  getCountriesCentral,
  getStatesCentral,
  getDistrictsCentral,
  getSubdistrictsCentral,
  getBlocksCentral,
  getSettlementsCentral,
  getPostOfficesCentral,
  createStateCentral,
  updateStateCentral,
  createDistrictCentral,
  updateDistrictCentral,
  updateSubdistrictCentral,
  updateBlockCentral,
  createSubdistrictCentral,
  createBlockCentral,
  getPendingLocationRequests,
  processLocationRequest,
  createImportBatchCentral,
  processImportStagingRows,
  exportAllLocationsCentral,
  importBulkLocationsCentral
} from '@/app/actions/centralLocationMaster';
import LocationPicker from './LocationPicker';
import { filterVisibleSubTabs, getSubItemPermissions } from '@/utils/permissionUtils';

const ALL_LOCATION_TABS = [
  { id: 'explorer', label: '1. Explorer' },
  { id: 'states', label: '2. States / UTs' },
  { id: 'districts', label: '3. Districts' },
  { id: 'subdistricts', label: '4. Tehsil / Sub-District' },
  { id: 'blocks', label: '5. Development Blocks' },
  { id: 'settlements', label: '6. Cities / Towns / Villages' },
  { id: 'post_offices', label: '7. PIN / Post Offices' },
  { id: 'aliases', label: '8. Aliases' },
  { id: 'import', label: '9. Import' },
  { id: 'requests', label: '10. Location Requests' },
  { id: 'history', label: '11. Change History' }
];

const DIRECTORY_TABLES = {
  states: {
    id: 'Location/LocationManagementModule-1',
    title: 'States & Union Territories',
    searchFields: ['state_name', 'state_code', 'official_code', 'state_lgd_code', 'capital', 'state_type'],
    columns: [
      ['number', '#', 60, 54],
      ['code', 'LGD Code', 98, 88],
      ['name', 'State / UT Name', 180, 138],
      ['shortCode', 'Short Code (ISO)', 120, 103],
      ['capital', 'Capital', 126, 100],
      ['type', 'Type', 122, 98],
      ['status', 'Status', 83, 76],
      ['actions', 'Actions', 158, 126],
    ],
  },
  districts: {
    id: 'Location/LocationManagementModule-2',
    title: 'Districts Master Directory',
    searchFields: ['district_name', 'district_code', 'official_code', 'district_lgd_code', 'state_name'],
    columns: [
      ['number', '#', 60, 54],
      ['code', 'LGD Code', 98, 88],
      ['name', 'District Name', 185, 138],
      ['shortCode', 'Short Code', 106, 92],
      ['state', 'State Name', 150, 113],
      ['status', 'Status', 83, 76],
      ['actions', 'Actions', 148, 122],
    ],
  },
  subdistricts: {
    id: 'Location/LocationManagementModule-3',
    title: 'Tehsil / Sub-District Directory',
    searchFields: ['subdistrict_name', 'subdistrict_code', 'subdistrict_short_name', 'subdistrict_type'],
    columns: [
      ['number', '#', 60, 54],
      ['code', 'Sub-District Code', 133, 104],
      ['type', 'Sub-District Type', 128, 106],
      ['name', 'Sub-District Name', 180, 138],
      ['shortCode', 'Short Name', 119, 98],
      ['status', 'Status', 83, 76],
      ['actions', 'Actions', 84, 76],
    ],
  },
  blocks: {
    id: 'Location/LocationManagementModule-4',
    title: 'Development Blocks Master',
    searchFields: ['block_name', 'block_code', 'block_short_name'],
    columns: [
      ['number', '#', 60, 54],
      ['code', 'Block Code', 112, 88],
      ['name', 'Block Name', 182, 138],
      ['shortCode', 'Block Short Name', 137, 104],
      ['status', 'Status', 83, 76],
      ['actions', 'Actions', 84, 76],
    ],
  },
};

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

  if (pagination.scope !== scope) setPagination({ scope, page: 1 });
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

export default function LocationManagementModule({ moduleAccess = {}, userRole = '' }) {
  const locModuleId = moduleAccess['location_master'] ? 'location_master' : 'location_territory';
  const visibleTabs = filterVisibleSubTabs(moduleAccess, userRole, locModuleId, ALL_LOCATION_TABS);

  const [activeTab, setActiveTab] = useState(() => {
    return visibleTabs[0]?.id || 'explorer';
  });

  useEffect(() => {
    if (visibleTabs.length > 0 && !visibleTabs.some(t => t.id === activeTab)) {
      setActiveTab(visibleTabs[0].id);
    }
  }, [visibleTabs, activeTab]);
  const [loading, setLoading] = useState(false);

  // 100% Database-Driven Explorer State
  const [explorerData, setExplorerData] = useState(null);
  const [statesList, setStatesList] = useState([]);
  const [selectedStateId, setSelectedStateId] = useState('');
  const [districtsList, setDistrictsList] = useState([]);
  const [selectedDistrictId, setSelectedDistrictId] = useState('');
  const [selectedDistrictObj, setSelectedDistrictObj] = useState(null);

  const [subdistrictsList, setSubdistrictsList] = useState([]);
  const [blocksList, setBlocksList] = useState([]);
  const [settlementsList, setSettlementsList] = useState([]);
  const [postOfficesList, setPostOfficesList] = useState([]);

  // Search & Filters
  const [stateSearch, setStateSearch] = useState('');
  const [districtSearch, setDistrictSearch] = useState('');

  // Modals for Registration
  const [showAddStateModal, setShowAddStateModal] = useState(false);
  const [stateForm, setStateForm] = useState({ state_name: '', state_lgd_code: '', state_short_name: '', state_type: 'STATE' });

  const [showAddDistrictModal, setShowAddDistrictModal] = useState(false);
  const [districtForm, setDistrictForm] = useState({ district_name: '', district_lgd_code: '', district_short_name: '' });

  const [showAddSubdistrictModal, setShowAddSubdistrictModal] = useState(false);
  const [subdistrictForm, setSubdistrictForm] = useState({ subdistrict_name: '', subdistrict_code: '', subdistrict_short_name: '', subdistrict_type: 'TEHSIL' });

  const [showAddBlockModal, setShowAddBlockModal] = useState(false);
  const [blockForm, setBlockForm] = useState({ block_name: '', block_code: '', block_short_name: '' });

  // Edit Modal State
  const [editingItem, setEditingItem] = useState(null); // { type: 'STATE'|'DISTRICT', data: {} }
  const [editForm, setEditForm] = useState({ name: '', code: '', official_code: '', reason: '' });

  const startEditing = (type, item) => {
    setEditingItem({ type, data: item });

    let lgd = item.lgd_code || item.official_code || item.state_lgd_code || item.district_lgd_code || item.subdistrict_code || item.block_code || '';
    let short = item.short_name || item.district_code || item.state_code || item.subdistrict_short_name || item.block_short_name || '';

    if (type === 'DISTRICT') {
      short = item.short_name || item.district_code || '';
      lgd = item.lgd_code || item.official_code || '';
      if (!lgd && item.code && item.code.includes('|')) {
        const parts = item.code.split('|');
        short = parts[0];
        lgd = parts[1] || '';
      }
    }

    setEditForm({
      name: item.name || item.state_name || item.district_name || item.subdistrict_name || item.block_name || '',
      lgd_code: lgd,
      short_name: short,
      sub_type: item.subdistrict_type || 'TEHSIL',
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
          change_reason: editForm.reason
        });
        setStatesList(prev => prev.map(st =>
          st.id === editingItem.data.id ? { ...st, name: editForm.name, state_name: editForm.name, code: editForm.short_name, state_code: editForm.short_name } : st
        ));
      } else if (editingItem.type === 'DISTRICT') {
        const updated = await updateDistrictCentral(editingItem.data.id, {
          district_name: editForm.name,
          district_code: editForm.short_name,
          district_lgd_code: editForm.lgd_code,
          change_reason: editForm.reason
        });
        setDistrictsList(prev => prev.map(d =>
          d.id === editingItem.data.id ? {
            ...d,
            name: editForm.name,
            district_name: editForm.name,
            code: editForm.short_name,
            district_code: editForm.short_name,
            short_name: editForm.short_name,
            official_code: editForm.lgd_code,
            lgd_code: editForm.lgd_code
          } : d
        ));
        if (selectedDistrictId === editingItem.data.id) {
          setSelectedDistrictObj(prev => prev ? {
            ...prev,
            name: editForm.name,
            district_name: editForm.name,
            code: editForm.short_name,
            district_code: editForm.short_name,
            short_name: editForm.short_name,
            official_code: editForm.lgd_code,
            lgd_code: editForm.lgd_code
          } : null);
        }
      } else if (editingItem.type === 'SUBDISTRICT' || editingItem.type === 'TEHSIL') {
        const codeToSave = editForm.lgd_code || editForm.short_name;
        await updateSubdistrictCentral(editingItem.data.id, {
          subdistrict_name: editForm.name,
          subdistrict_code: codeToSave,
          subdistrict_type: editForm.sub_type
        });
        // Instant local state update
        setSubdistrictsList(prev => prev.map(s =>
          s.id === editingItem.data.id ? {
            ...s,
            name: editForm.name,
            subdistrict_name: editForm.name,
            code: codeToSave,
            subdistrict_code: codeToSave,
            subdistrict_short_name: editForm.short_name,
            subdistrict_type: editForm.sub_type || s.subdistrict_type
          } : s
        ));
        if (selectedDistrictObj) await handleDistrictClick(selectedDistrictObj);
        else if (selectedDistrictId) await handleDistrictClick(selectedDistrictId);
      } else if (editingItem.type === 'BLOCK') {
        const codeToSave = editForm.lgd_code || editForm.short_name;
        await updateBlockCentral(editingItem.data.id, {
          block_name: editForm.name,
          block_code: codeToSave
        });
        // Instant local state update
        setBlocksList(prev => prev.map(b =>
          b.id === editingItem.data.id ? {
            ...b,
            name: editForm.name,
            block_name: editForm.name,
            code: codeToSave,
            block_code: codeToSave,
            block_short_name: editForm.short_name
          } : b
        ));
        if (selectedDistrictObj) await handleDistrictClick(selectedDistrictObj);
        else if (selectedDistrictId) await handleDistrictClick(selectedDistrictId);
      }
      setEditingItem(null);
    } catch (err) {
      alert('Error updating location: ' + err.message);
    }
  };

  // Requests Data
  const [pendingRequests, setPendingRequests] = useState([]);

  // Import Staging Data
  const [importFile, setImportFile] = useState(null);
  const [importSummary, setImportSummary] = useState(null);

  useEffect(() => {
    loadInitialData();
  }, []);

  const loadInitialData = async () => {
    setLoading(true);
    try {
      const [exp, stList] = await Promise.all([
        getLocationExplorer(),
        getStatesCentral('00000000-0000-0000-0000-000000000001')
      ]);
      setExplorerData(exp);
      setStatesList(stList || []);
    } catch (e) {
      console.error(e);
    }
    setLoading(false);
  };

  // State Selected -> Fetch Districts strictly from Database
  const handleStateClick = async (st) => {
    const stId = typeof st === 'object' ? st.id : st;
    const stName = typeof st === 'object' ? st.state_name : null;

    setSelectedStateId(stId);
    setSelectedDistrictId('');
    setSelectedDistrictObj(null);
    setDistrictsList([]);
    setSubdistrictsList([]);
    setBlocksList([]);
    setSettlementsList([]);
    setPostOfficesList([]);

    if (!stId) return;
    setLoading(true);
    const dists = await getDistrictsCentral(stId, stName);
    setDistrictsList(dists || []);
    setLoading(false);
  };

  // District Selected -> Fetch Tehsils, Blocks, Settlements, POs strictly from Database
  const handleDistrictClick = async (dist) => {
    const dId = typeof dist === 'object' ? dist.id : dist;
    const dName = typeof dist === 'object' ? (dist.name || dist.district_name) : null;

    setSelectedDistrictId(dId);
    setSelectedDistrictObj(typeof dist === 'object' ? dist : null);
    setLoading(true);
    try {
      const [subs, blks, setts, pos] = await Promise.all([
        getSubdistrictsCentral(dId, dName),
        getBlocksCentral(dId, dName),
        getSettlementsCentral(dId),
        getPostOfficesCentral('', dId)
      ]);
      setSubdistrictsList(subs || []);
      setBlocksList(blks || []);
      setSettlementsList(setts || []);
      setPostOfficesList(pos || []);
    } catch (e) {
      console.error(e);
    }
    setLoading(false);
  };

  const handleCreateState = async (e) => {
    e.preventDefault();
    try {
      const newState = await createStateCentral({
        state_name: stateForm.state_name,
        state_short_name: stateForm.state_short_name,
        state_lgd_code: stateForm.state_lgd_code,
        state_type: stateForm.state_type || 'STATE',
        country_id: '00000000-0000-0000-0000-000000000001'
      });
      setShowAddStateModal(false);
      setStateForm({ state_name: '', state_lgd_code: '', state_short_name: '', state_type: 'STATE' });
      // Realtime: insert new state immediately into list
      if (newState) {
        setStatesList(prev => [...prev, newState].sort((a, b) => a.state_name.localeCompare(b.state_name)));
      } else {
        loadInitialData();
      }
    } catch (err) {
      alert('Error creating State: ' + err.message);
    }
  };

  const handleCreateDistrict = async (e) => {
    e.preventDefault();
    if (!selectedStateId) return alert('Please select a State first!');
    try {
      const newDist = await createDistrictCentral({
        district_name: districtForm.district_name,
        district_code: districtForm.district_short_name,
        official_code: districtForm.district_lgd_code,
        country_id: '00000000-0000-0000-0000-000000000001',
        state_id: selectedStateId
      });
      setShowAddDistrictModal(false);
      setDistrictForm({ district_name: '', district_lgd_code: '', district_short_name: '' });
      // Realtime: insert new district immediately into list
      if (newDist) {
        setDistrictsList(prev => [...prev, newDist].sort((a, b) => a.district_name.localeCompare(b.district_name)));
      } else {
        handleStateClick(selectedStateId);
      }
    } catch (err) {
      alert('Error creating District: ' + err.message);
    }
  };

  const handleCreateSubdistrict = async (e) => {
    e.preventDefault();
    if (!selectedDistrictId || !selectedStateId) return alert('Please select a District first!');
    try {
      const res = await createSubdistrictCentral({
        subdistrict_name: subdistrictForm.subdistrict_name,
        subdistrict_code: subdistrictForm.subdistrict_code,
        subdistrict_short_name: subdistrictForm.subdistrict_short_name,
        subdistrict_type: subdistrictForm.subdistrict_type || 'TEHSIL',
        country_id: '00000000-0000-0000-0000-000000000001',
        state_id: selectedStateId,
        district_id: selectedDistrictId,
        district_name: selectedDistrictObj?.name || selectedDistrictObj?.district_name
      });

      if (res && res.success === false) {
        alert('Error creating Tehsil: ' + (res.error || 'Failed to save to Database.'));
        return;
      }

      setShowAddSubdistrictModal(false);
      setSubdistrictForm({ subdistrict_name: '', subdistrict_code: '', subdistrict_short_name: '', subdistrict_type: 'TEHSIL' });
      // Always reload from DB to show latest data
      if (selectedDistrictObj) await handleDistrictClick(selectedDistrictObj);
    } catch (err) {
      alert('Error creating Tehsil: ' + err.message);
    }
  };

  const handleCreateBlock = async (e) => {
    e.preventDefault();
    if (!selectedDistrictId || !selectedStateId) return alert('Please select a District first!');
    try {
      const res = await createBlockCentral({
        block_name: blockForm.block_name,
        block_code: blockForm.block_code,
        block_short_name: blockForm.block_short_name,
        country_id: '00000000-0000-0000-0000-000000000001',
        state_id: selectedStateId,
        district_id: selectedDistrictId,
        district_name: selectedDistrictObj?.name || selectedDistrictObj?.district_name
      });

      if (res && res.success === false) {
        alert('Error creating Block: ' + (res.error || 'Failed to save to Database.'));
        return;
      }

      setShowAddBlockModal(false);
      setBlockForm({ block_name: '', block_code: '', block_short_name: '' });
      // Always reload from DB to show latest data
      if (selectedDistrictObj) await handleDistrictClick(selectedDistrictObj);
    } catch (err) {
      alert('Error creating Block: ' + err.message);
    }
  };

  const loadRequests = async () => {
    setLoading(true);
    const reqs = await getPendingLocationRequests();
    setPendingRequests(reqs || []);
    setLoading(false);
  };

  const handleApproveRequest = async (reqId) => {
    try {
      await processLocationRequest(reqId, 'APPROVED', null, 'Approved by Location Admin');
      alert('Location Request Approved!');
      loadRequests();
    } catch (err) {
      alert('Error approving request: ' + err.message);
    }
  };

  const handleExportData = async (type = 'csv') => {
    setLoading(true);
    try {
      const rows = await exportAllLocationsCentral();
      if (!rows || rows.length === 0) {
        alert('No location data available to export.');
        setLoading(false);
        return;
      }

      const csv = Papa.unparse(rows);
      const mime = type === 'excel' ? 'application/vnd.ms-excel;charset=utf-8;' : 'text/csv;charset=utf-8;';
      const ext = type === 'excel' ? 'xls' : 'csv';

      const blob = new Blob(['\uFEFF' + csv], { type: mime });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `Swan_CRM_Location_Master_${Date.now()}.${ext}`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      alert('Export failed: ' + err.message);
    }
    setLoading(false);
  };

  const handleDownloadTemplate = () => {
    const sampleRows = [
      {
        'State Name': 'Punjab',
        'State Code': 'PB',
        'State LGD Code': '3',
        'District Name': 'Ludhiana',
        'District Short Name': 'LDH',
        'District LGD Code': '0301',
        'Tehsil / Subdistrict Name': 'Ludhiana East',
        'Subdistrict Type': 'TEHSIL',
        'Block Name': 'Central Block'
      },
      {
        'State Name': 'Haryana',
        'State Code': 'HR',
        'State LGD Code': '6',
        'District Name': 'Sirsa',
        'District Short Name': 'SRS',
        'District LGD Code': '0601',
        'Tehsil / Subdistrict Name': 'Dabwali',
        'Subdistrict Type': 'TEHSIL',
        'Block Name': 'Odhan'
      }
    ];
    const csv = Papa.unparse(sampleRows);
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'Location_Bulk_Import_Template.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleImportSubmit = async (e) => {
    e.preventDefault();
    if (!importFile) return alert('Please select a CSV or Excel file to upload!');
    setLoading(true);

    Papa.parse(importFile, {
      header: true,
      skipEmptyLines: true,
      complete: async (results) => {
        try {
          const rows = results.data || [];
          if (rows.length === 0) {
            alert('Uploaded file is empty or could not be parsed.');
            setLoading(false);
            return;
          }

          const res = await importBulkLocationsCentral(rows);
          if (res.success) {
            setImportSummary(res);
            alert(`🎉 Bulk Import Completed Successfully!\n\n` +
              `• Total Processed: ${res.totalProcessed}\n` +
              `• States Created: ${res.createdStates}\n` +
              `• Districts Created: ${res.createdDistricts}\n` +
              `• Tehsils Created: ${res.createdSubdistricts}\n` +
              `• Blocks Created: ${res.createdBlocks}`
            );
            loadInitialData();
          } else {
            alert('Import Error: ' + res.error);
          }
        } catch (err) {
          alert('Failed to process bulk upload: ' + err.message);
        }
        setLoading(false);
      },
      error: (err) => {
        alert('File parsing error: ' + err.message);
        setLoading(false);
      }
    });
  };

  const filteredStates = statesList.filter(s => s.state_name?.toLowerCase().includes(stateSearch.toLowerCase()));
  const filteredDistricts = districtsList.filter(d => d.district_name?.toLowerCase().includes(districtSearch.toLowerCase()));

  return (
    <div className="location-master" data-spc-module-theme>
      <header className="location-master__panel location-master__header">
        <div>
          <h1 className="m-0 text-[1.5rem] font-bold text-ink flex items-center gap-2.5">
            <Globe className="text-[var(--spc-view-info,#2563eb)]" size={26} /> Central Location Master
          </h1>
          <p className="m-0 mt-1.5 text-muted text-[0.88rem]">
            Manage State, District, Tehsil, Block, City, Village and PIN Code master data from one centralized location source.
          </p>
        </div>
        <div className="location-master__actions">
          <button
            onClick={() => handleExportData('csv')}
            title="Export all location data as CSV/Excel"
            className="px-[1.1rem] py-[0.55rem] bg-canvas border border-solid border-line text-ink rounded-lg font-semibold cursor-pointer flex items-center gap-1.5 text-[0.85rem]"
          >
            <FileSpreadsheet size={16} className="text-[var(--spc-view-success,#16a34a)]" /> Export Data
          </button>
          <button
            onClick={() => setActiveTab('import')}
            title="Bulk Upload CSV/Excel locations"
            className="px-[1.1rem] py-[0.55rem] bg-surface border border-solid border-line text-ink rounded-lg font-semibold cursor-pointer flex items-center gap-1.5 text-[0.85rem]"
          >
            <Upload size={16} className="text-[var(--spc-view-info,#2563eb)]" /> Upload File
          </button>
          <button
            onClick={() => setShowAddStateModal(true)}
            className="px-[1.1rem] py-[0.55rem] bg-[var(--spc-view-action,var(--accent-color))] border-0 text-[var(--crm-theme-on-accent,#ffffff)] rounded-lg font-semibold cursor-pointer flex items-center gap-1.5 text-[0.85rem] shadow-[0_2px_8px_rgba(37,99,235,0.25)]"
          >
            <Plus size={16} /> Add Location
          </button>
        </div>
      </header>

      {/* Sub-Navigation Tabs */}
      {visibleTabs.length === 0 ? (
        <div className="location-master__panel location-master__empty">
          <h3 className="m-0 mb-2 text-[var(--spc-view-danger,#ef4444)]">Access Denied</h3>
          <p className="m-0">You do not have permission to view any sub-pages under Location Master.</p>
        </div>
      ) : (
        <nav className="location-master__panel location-master__tabs" aria-label="Location Master views">
          {visibleTabs.map(tab => (
            <button
              key={tab.id}
              type="button"
              className="border border-solid border-transparent"
              aria-current={activeTab === tab.id ? 'page' : undefined}
              onClick={() => {
                setActiveTab(tab.id);
                if (tab.id === 'requests') loadRequests();
              }}
            >
              {tab.label}
            </button>
          ))}
        </nav>
      )}

      {/* 1. LOCATION EXPLORER (LIGHT CRM THEME) */}
      {activeTab === 'explorer' && (
        <div className="location-master__explorer">
          {/* Top Summary Cards */}
          <div className="location-master__metrics">
            <div className="crm-saas-card bg-surface border border-solid border-line p-4 rounded-[10px] shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
              <div className="text-[0.78rem] text-muted font-semibold">Active States / UTs</div>
              <div className="text-[1.4rem] font-bold text-[var(--spc-view-info,#2563eb)] mt-1 tabular-nums">{explorerData?.summary?.totalStates || statesList.length}</div>
            </div>
            <div className="crm-saas-card bg-surface border border-solid border-line p-4 rounded-[10px] shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
              <div className="text-[0.78rem] text-muted font-semibold">Active Districts</div>
              <div className="text-[1.4rem] font-bold text-[var(--spc-view-success,#10b981)] mt-1 tabular-nums">{explorerData?.summary?.totalDistricts || 0}</div>
            </div>
            <div className="crm-saas-card bg-surface border border-solid border-line p-4 rounded-[10px] shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
              <div className="text-[0.78rem] text-muted font-semibold">Active Tehsils</div>
              <div className="text-[1.4rem] font-bold text-[var(--spc-view-warning,#f59e0b)] mt-1 tabular-nums">{explorerData?.summary?.totalSubdistricts || 0}</div>
            </div>
            <div className="crm-saas-card bg-surface border border-solid border-line p-4 rounded-[10px] shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
              <div className="text-[0.78rem] text-muted font-semibold">Active Blocks</div>
              <div className="text-[1.4rem] font-bold text-[var(--spc-view-violet,#8b5cf6)] mt-1 tabular-nums">{explorerData?.summary?.totalBlocks || 0}</div>
            </div>
            <div className="crm-saas-card bg-surface border border-solid border-line p-4 rounded-[10px] shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
              <div className="text-[0.78rem] text-muted font-semibold">Active Cities/Villages</div>
              <div className="text-[1.4rem] font-bold text-cyan-600 mt-1 tabular-nums">{explorerData?.summary?.totalSettlements || 0}</div>
            </div>
            <div className="crm-saas-card bg-surface border border-solid border-line p-4 rounded-[10px] shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
              <div className="text-[0.78rem] text-muted font-semibold">Post Offices</div>
              <div className="text-[1.4rem] font-bold text-indigo-500 mt-1 tabular-nums">{explorerData?.summary?.totalPostOffices || 0}</div>
            </div>
            <div className="crm-saas-card bg-surface border border-solid border-line p-4 rounded-[10px] shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
              <div className="text-[0.78rem] text-muted font-semibold">Pending Requests</div>
              <div className="text-[1.4rem] font-bold text-[var(--spc-view-danger,#ef4444)] mt-1 tabular-nums">{explorerData?.summary?.pendingRequests || 0}</div>
            </div>
          </div>

          {/* 3-Column Explorer Layout */}
          <div className="location-master__panes">
            
            {/* COLUMN 1: STATES / UTS */}
            <div className="crm-saas-card bg-surface border border-solid border-line rounded-xl p-5 shadow-[0_1px_3px_rgba(0,0,0,0.05)]">
              <div className="flex justify-between items-center mb-3">
                <h3 className="m-0 text-[0.95rem] font-bold text-ink">1. States / UTs ({filteredStates.length})</h3>
                <button
                  onClick={() => setShowAddStateModal(true)}
                  className="px-2 py-1 bg-[var(--spc-view-info-bg,#eff6ff)] border border-solid border-[var(--spc-view-info-border,#bfdbfe)] rounded-md text-[var(--spc-view-info,#2563eb)] font-bold cursor-pointer text-[0.75rem] flex items-center gap-1"
                >
                  <Plus size={12} /> Add
                </button>
              </div>
              <input
                type="text"
                value={stateSearch}
                onChange={e => setStateSearch(e.target.value)}
                placeholder="Search State..."
                className="w-full p-2 bg-canvas border border-solid border-line text-ink rounded-md text-[0.85rem] mb-3 outline-none box-border"
              />
              <div className="location-master__location-list">
                {filteredStates.length === 0 ? (
                  <div className="text-muted text-[0.85rem] p-4 text-center">No states found in Database.</div>
                ) : (
                  filteredStates.map(st => (
                    <div
                      key={st.id}
                      onClick={() => handleStateClick(st)}
                      className={
                        selectedStateId === st.id
                          ? 'px-3 py-2.5 mb-1.5 rounded-md bg-[var(--spc-view-info-bg,rgba(59,130,246,0.15))] border border-solid border-[var(--spc-view-info,#3b82f6)] text-[var(--spc-view-info,#3b82f6)] cursor-pointer font-bold text-[0.88rem] flex justify-between items-center'
                          : 'px-3 py-2.5 mb-1.5 rounded-md bg-canvas border border-solid border-line text-ink cursor-pointer font-medium text-[0.88rem] flex justify-between items-center'
                      }
                    >
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span>{st.state_name}</span>
                        {/* State Short Name badge */}
                        {st.state_code && (
                          <span className="text-[0.68rem] font-extrabold px-1.5 py-0.5 rounded bg-[var(--spc-view-info-bg,#e0f2fe)] text-[var(--spc-view-info,#0369a1)] border border-solid border-[var(--spc-view-info-border,#bae6fd)]">
                            {st.state_code}
                          </span>
                        )}
                        {/* District Count badge */}
                        {st.district_count !== undefined && (
                          <span title="District Count in Database" className="text-[0.68rem] font-bold px-1.5 py-0.5 rounded bg-[var(--spc-view-success-bg,#f0fdf4)] text-[var(--spc-view-success,#16a34a)] border border-solid border-[var(--spc-view-success-border,#bbf7d0)] tabular-nums">
                            {st.district_count}
                          </span>
                        )}
                        {/* State LGD Code badge */}
                        {(st.official_code || st.state_lgd_code) && (
                          <span title="Government LGD Code" className="text-[0.65rem] font-bold px-1 py-0.5 rounded bg-[var(--spc-view-warning-bg,#fef9c3)] text-[var(--spc-view-warning,#a16207)] border border-solid border-[var(--spc-view-warning-border,#fde68a)] tabular-nums">
                            LGD: {st.official_code || st.state_lgd_code}
                          </span>
                        )}
                        <button
                          title="Edit State"
                          onClick={e => { e.stopPropagation(); startEditing('STATE', st); }}
                          className="px-1 py-0.5 bg-surface border border-solid border-line text-ink rounded cursor-pointer text-[0.68rem]"
                        >✏️</button>
                      </div>
                      <ArrowRight size={14} className={selectedStateId === st.id ? 'opacity-100 shrink-0' : 'opacity-30 shrink-0'} />
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* COLUMN 2: DISTRICTS */}
            <div className="crm-saas-card bg-surface border border-solid border-line rounded-xl p-5 shadow-[0_1px_3px_rgba(0,0,0,0.05)]">
              <div className="flex justify-between items-center mb-3">
                <h3 className="m-0 text-[0.95rem] font-bold text-ink">
                  2. Districts {selectedStateId && `(${filteredDistricts.length})`}
                </h3>
                {selectedStateId && (
                  <button
                    onClick={() => setShowAddDistrictModal(true)}
                    className="px-2 py-1 bg-[var(--spc-view-success-bg,#ecfdf5)] border border-solid border-[var(--spc-view-success-border,#a7f3d0)] rounded-md text-[var(--spc-view-success,#059669)] font-bold cursor-pointer text-[0.75rem] flex items-center gap-1"
                  >
                    <Plus size={12} /> Add
                  </button>
                )}
              </div>
              {!selectedStateId ? (
                <div className="text-muted px-4 py-10 text-center text-[0.85rem]">
                  Select a State on the left to view its Districts.
                </div>
              ) : (
                <>
                  <input
                    type="text"
                    value={districtSearch}
                    onChange={e => setDistrictSearch(e.target.value)}
                    placeholder="Search District..."
                    className="w-full p-2 bg-canvas border border-solid border-line text-ink rounded-md text-[0.85rem] mb-3 outline-none box-border"
                  />
                  <div className="location-master__location-list">
                    {filteredDistricts.length === 0 ? (
                      <div className="text-muted px-4 py-8 text-center text-[0.85rem]">
                        No Districts registered in Database for this State. Click "+ Add" to register.
                      </div>
                    ) : (
                      filteredDistricts.map(d => (
                        <div
                          key={d.id}
                          onClick={() => handleDistrictClick(d)}
                          className={
                            selectedDistrictId === d.id
                              ? 'px-3 py-2.5 mb-1.5 rounded-md bg-[var(--spc-view-success-bg,rgba(16,185,129,0.15))] border border-solid border-[var(--spc-view-success,#10b981)] text-[var(--spc-view-success,#10b981)] cursor-pointer font-bold text-[0.88rem] flex items-center justify-between'
                              : 'px-3 py-2.5 mb-1.5 rounded-md bg-canvas border border-solid border-line text-ink cursor-pointer font-medium text-[0.88rem] flex items-center justify-between'
                          }
                        >
                          <div className="flex items-center gap-1.5">
                            <span><MapPin size={14} className="inline mr-1 text-[var(--spc-view-success,#059669)]" />{d.district_name}</span>
                            {d.district_code && (
                              <span className="text-[0.7rem] font-extrabold px-1.5 py-0.5 rounded bg-[var(--spc-view-success-bg,#dcfce7)] text-[var(--spc-view-success,#15803d)] border border-solid border-[var(--spc-view-success-border,#86efac)]">
                                {d.district_code}
                              </span>
                            )}
                            <button
                              title="Edit District"
                              onClick={(e) => { e.stopPropagation(); startEditing('DISTRICT', d); }}
                              className="px-1.5 py-0.5 bg-surface border border-solid border-line text-ink rounded cursor-pointer text-[0.72rem]"
                            >
                              ✏️
                            </button>
                          </div>
                          <ArrowRight size={14} className={selectedDistrictId === d.id ? 'opacity-100 shrink-0' : 'opacity-30 shrink-0'} />
                        </div>
                      ))
                    )}
                  </div>
                </>
              )}
            </div>

            {/* COLUMN 3: DISTRICT DETAILS BREAKDOWN */}
            <div className="crm-saas-card bg-surface border border-solid border-line rounded-xl p-5 shadow-[0_1px_3px_rgba(0,0,0,0.05)]">
              {!selectedDistrictObj ? (
                <div className="text-muted px-8 py-20 text-center text-[0.9rem]">
                  Select a District on the left to view its Tehsils, Blocks, Cities and Villages.
                </div>
              ) : (
                <div>
                  {/* Selected District Header */}
                  <div className="bg-canvas border border-solid border-line px-[1.1rem] py-3.5 rounded-[10px] mb-5 flex justify-between items-center flex-wrap gap-2">
                    <div>
                      <div className="text-[0.78rem] text-muted font-semibold">Selected District:</div>
                      <div className="text-[1.25rem] font-bold text-[var(--spc-view-success,#047857)]">{selectedDistrictObj.district_name}</div>
                    </div>
                    <div className="flex gap-2">
                      <button onClick={() => setShowAddSubdistrictModal(true)} className="px-2.5 py-1.5 bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] border-0 rounded-md font-semibold text-[0.78rem] cursor-pointer">+ Add Tehsil</button>
                      <button onClick={() => setShowAddBlockModal(true)} className="px-2.5 py-1.5 bg-[var(--spc-view-violet,#7c3aed)] text-white border-0 rounded-md font-semibold text-[0.78rem] cursor-pointer">+ Add Block</button>
                    </div>
                  </div>

                  {/* ROW 1: Tehsils Card & Development Blocks Card Side by Side */}
                  <div className="location-master__geography">
                    {/* Tehsils Card */}
                    <div className="bg-canvas border border-solid border-line p-4 rounded-[10px]">
                      <h4 className="m-0 mb-2.5 text-[var(--spc-view-info,#2563eb)] text-[0.9rem] font-bold">
                        Tehsils / Sub-Districts ({subdistrictsList.length})
                      </h4>
                      {subdistrictsList.length === 0 ? (
                        <div className="text-[0.82rem] text-muted">No Tehsils registered yet.</div>
                      ) : (
                        <div className="text-[0.85rem] text-ink">
                          {subdistrictsList.map(sub => (
                            <div key={sub.id} className="py-1 border-0 border-b border-solid border-line">
                              • <strong>{sub.subdistrict_name}</strong> ({sub.subdistrict_type})
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Development Blocks Card (Independent of Tehsil) */}
                    <div className="bg-canvas border border-solid border-line p-4 rounded-[10px]">
                      <h4 className="m-0 mb-2.5 text-[var(--spc-view-violet,#8b5cf6)] text-[0.9rem] font-bold">
                        Development Blocks ({blocksList.length})
                      </h4>
                      {blocksList.length === 0 ? (
                        <div className="text-[0.82rem] text-muted">No Blocks registered yet.</div>
                      ) : (
                        <div className="text-[0.85rem] text-ink">
                          {blocksList.map(blk => (
                            <div key={blk.id} className="py-1 border-0 border-b border-solid border-line">
                              • <strong>{blk.block_name}</strong>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* ROW 2: Settlements Table */}
                  <div className="bg-canvas border border-solid border-line p-4 rounded-[10px] mb-5">
                    <h4 className="m-0 mb-2.5 text-cyan-600 text-[0.9rem] font-bold">
                      Cities / Towns / Villages ({settlementsList.length})
                    </h4>
                    {settlementsList.length === 0 ? (
                      <div className="text-[0.82rem] text-muted">No Settlements registered for this district.</div>
                    ) : (
                      <div className="text-[0.85rem] text-ink">
                        {settlementsList.map(st => (
                          <div key={st.id} className="py-1.5 border-0 border-b border-solid border-line">
                            • <strong>{st.settlement_name}</strong> ({st.settlement_type})
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* ROW 3: PIN / Post Offices Table */}
                  <div className="bg-canvas border border-solid border-line p-4 rounded-[10px]">
                    <h4 className="m-0 mb-2.5 text-indigo-500 text-[0.9rem] font-bold">
                      PIN Codes & Post Offices ({postOfficesList.length})
                    </h4>
                    {postOfficesList.length === 0 ? (
                      <div className="text-[0.82rem] text-muted">No Post Offices registered for this district.</div>
                    ) : (
                      <div className="text-[0.85rem] text-ink">
                        {postOfficesList.map(po => (
                          <div key={po.id} className="py-1.5 border-0 border-b border-solid border-line">
                            • <strong>PIN {po.pin_code}</strong> — {po.post_office_name}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'states' && (
        <section className="location-master__panel">
          <h2 className="location-master__section-title m-0">Official Indian States & Union Territories Master ({statesList.length})</h2>
          <LocationDirectory
            table={DIRECTORY_TABLES.states}
            rows={statesList}
            loading={loading}
            toolbar={
              <>
                <button type="button" className="location-master__primary border border-solid" onClick={() => setShowAddStateModal(true)}>
                  + Add State / UT
                </button>
              </>
            }
            renderRow={(st, idx) => (
              <tr key={st.id || st.state_code}>
                <td className="text-muted text-[0.8rem] tabular-nums">{idx + 1}</td>
                <td>
                  <span className="text-[0.78rem] font-extrabold px-2 py-0.5 rounded bg-[var(--spc-view-warning-bg,#fef9c3)] text-[var(--spc-view-warning,#a16207)] border border-solid border-[var(--spc-view-warning-border,#fde68a)] tabular-nums">
                    {st.official_code || st.state_lgd_code || '—'}
                  </span>
                </td>
                <td className="font-bold text-ink">{st.state_name}</td>
                <td>
                  <span className="text-[0.78rem] font-extrabold px-2 py-0.5 rounded bg-[var(--spc-view-info-bg,#e0f2fe)] text-[var(--spc-view-info,#0369a1)] border border-solid border-[var(--spc-view-info-border,#bae6fd)]">
                    {st.state_code || '—'}
                  </span>
                </td>
                <td className="text-muted font-medium">{st.capital || '—'}</td>
                <td>
                  <span className={
                    st.state_type === 'UNION_TERRITORY'
                      ? 'text-[0.75rem] font-bold px-2 py-0.5 rounded bg-[var(--spc-view-warning-bg,#fef3c7)] text-[var(--spc-view-warning,#b45309)] border border-solid border-[var(--spc-view-warning-border,#fde68a)]'
                      : 'text-[0.75rem] font-bold px-2 py-0.5 rounded bg-[var(--spc-view-success-bg,#dcfce7)] text-[var(--spc-view-success,#15803d)] border border-solid border-[var(--spc-view-success-border,#bbf7d0)]'
                  }>
                    {st.state_type === 'UNION_TERRITORY' ? 'UNION TERRITORY' : 'STATE'}
                  </span>
                </td>
                <td>
                  <span className="text-[0.75rem] font-bold text-[var(--spc-view-success,#16a34a)]">Active</span>
                </td>
                <td>
                  <div className="location-master__row-actions">
                    <button onClick={() => startEditing('STATE', st)} className="px-2.5 py-1 bg-canvas border border-solid border-line text-ink rounded cursor-pointer text-[0.78rem] font-semibold">
                      ✏️ Edit
                    </button>
                    <button onClick={() => { setActiveTab('explorer'); handleStateClick(st); }} className="px-2.5 py-1 bg-[var(--spc-view-info-bg,#eff6ff)] border border-solid border-[var(--spc-view-info-border,#bfdbfe)] text-[var(--spc-view-info,#2563eb)] rounded cursor-pointer text-[0.78rem] font-semibold">
                      View Districts
                    </button>
                  </div>
                </td>
              </tr>
            )}
          />
        </section>
      )}

      {activeTab === 'districts' && (
        <section className="location-master__panel">
          <h2 className="location-master__section-title m-0">Districts Master Directory {selectedStateId && `(${districtsList.length})`}</h2>
          <p className="location-master__section-description m-0">Select a State to view and manage its districts</p>
          <LocationDirectory
            table={DIRECTORY_TABLES.districts}
            rows={districtsList}
            loading={loading}
            scope={selectedStateId}
            selectPrompt={!selectedStateId ? 'Select a State to view its districts.' : undefined}
            toolbar={
              <>
                <label className="location-master__select">
                  State / UT
                  <select className="border border-solid" value={selectedStateId} onChange={e => {
                    const selectedSt = statesList.find(st => st.id === e.target.value);
                    handleStateClick(selectedSt || e.target.value);
                  }}>
                    <option value="">Choose State</option>
                    {statesList.map(st => <option key={st.id} value={st.id}>{st.state_name} ({st.state_code})</option>)}
                  </select>
                </label>
                {selectedStateId && <button type="button" className="location-master__primary border border-solid" onClick={() => setShowAddDistrictModal(true)}>
                  + Add District
                </button>}
              </>
            }
            renderRow={(d, idx) => (
              <tr key={d.id}>
                <td className="text-muted text-[0.8rem] tabular-nums">{idx + 1}</td>
                <td>
                  <span className="text-[0.78rem] font-extrabold px-2 py-0.5 rounded bg-[var(--spc-view-warning-bg,#fef9c3)] text-[var(--spc-view-warning,#a16207)] border border-solid border-[var(--spc-view-warning-border,#fde68a)] tabular-nums">
                    {d.official_code || d.district_lgd_code || '—'}
                  </span>
                </td>
                <td className="font-bold text-ink">{d.district_name}</td>
                <td>
                  <span className="text-[0.78rem] font-extrabold px-2 py-0.5 rounded bg-[var(--spc-view-success-bg,#dcfce7)] text-[var(--spc-view-success,#15803d)] border border-solid border-[var(--spc-view-success-border,#86efac)]">
                    {d.district_code || '—'}
                  </span>
                </td>
                <td className="text-muted font-medium">
                  {d.state_name || statesList.find(s => s.id === selectedStateId)?.state_name || '—'}
                </td>
                <td>
                  <span className="text-[0.75rem] font-bold text-[var(--spc-view-success,#16a34a)]">Active</span>
                </td>
                <td>
                  <div className="location-master__row-actions">
                    <button onClick={() => startEditing('DISTRICT', d)} className="px-2.5 py-1 bg-canvas border border-solid border-line text-ink rounded cursor-pointer text-[0.78rem] font-semibold">
                      ✏️ Edit
                    </button>
                    <button onClick={() => { setActiveTab('explorer'); handleDistrictClick(d); }} className="px-2.5 py-1 bg-[var(--spc-view-info-bg,#eff6ff)] border border-solid border-[var(--spc-view-info-border,#bfdbfe)] text-[var(--spc-view-info,#2563eb)] rounded cursor-pointer text-[0.78rem] font-semibold">
                      View Tehsils
                    </button>
                  </div>
                </td>
              </tr>
            )}
          />
        </section>
      )}

      {activeTab === 'subdistricts' && (
        <section className="location-master__panel">
          <h2 className="location-master__section-title m-0">Tehsil / Sub-District Directory ({subdistrictsList.length})</h2>
          <p className="location-master__section-description m-0">Select a District to view registered Tehsils, Sub-districts and Mandals</p>
          <LocationDirectory
            table={DIRECTORY_TABLES.subdistricts}
            rows={subdistrictsList}
            loading={loading}
            scope={selectedDistrictId}
            selectPrompt={!selectedDistrictId ? 'Select a District to view its tehsils.' : undefined}
            toolbar={
              <>
                <label className="location-master__select">
                  District
                  <select className="border border-solid" value={selectedDistrictId} onChange={e => {
                    const distObj = districtsList.find(d => d.id === e.target.value);
                    if (distObj) handleDistrictClick(distObj);
                  }}>
                    <option value="">Choose District</option>
                    {districtsList.map(d => <option key={d.id} value={d.id}>{d.district_name}</option>)}
                  </select>
                </label>
                {selectedDistrictId && <button type="button" className="location-master__primary border border-solid" onClick={() => setShowAddSubdistrictModal(true)}>
                  + Add Tehsil
                </button>}
              </>
            }
            renderRow={(sub, idx) => (
              <tr key={sub.id || idx}>
                <td className="text-muted text-[0.8rem] tabular-nums">{idx + 1}</td>
                <td>
                  <span className="text-[0.78rem] font-extrabold px-2 py-0.5 rounded bg-[var(--spc-view-warning-bg,#fef9c3)] text-[var(--spc-view-warning,#a16207)] border border-solid border-[var(--spc-view-warning-border,#fde68a)] tabular-nums">
                    {sub.subdistrict_code || '—'}
                  </span>
                </td>
                <td>
                  <span className="text-[0.75rem] font-semibold px-2 py-0.5 rounded bg-[var(--spc-view-violet-bg,#f3e8ff)] text-[var(--spc-view-violet,#6b21a8)] border border-solid border-[var(--spc-view-violet-border,#e9d5ff)]">
                    {sub.subdistrict_type || 'TEHSIL'}
                  </span>
                </td>
                <td className="font-bold text-ink">{sub.subdistrict_name}</td>
                <td>
                  {sub.subdistrict_short_name ? (
                    <span className="text-[0.78rem] font-extrabold px-2 py-0.5 rounded bg-[var(--spc-view-info-bg,#e0f2fe)] text-[var(--spc-view-info,#0369a1)] border border-solid border-[var(--spc-view-info-border,#bae6fd)]">
                      {sub.subdistrict_short_name}
                    </span>
                  ) : '—'}
                </td>
                <td>
                  <span className="text-[0.75rem] font-bold text-[var(--spc-view-success,#16a34a)]">Active</span>
                </td>
                <td>
                  <button onClick={() => startEditing('SUBDISTRICT', sub)} className="px-2.5 py-1 bg-canvas border border-solid border-line text-ink rounded cursor-pointer text-[0.78rem] font-semibold">
                    ✏️ Edit
                  </button>
                </td>
              </tr>
            )}
          />
        </section>
      )}

      {activeTab === 'blocks' && (
        <section className="location-master__panel">
          <h2 className="location-master__section-title m-0">Development Blocks Master ({blocksList.length})</h2>
          <p className="location-master__section-description m-0">Select a District to view registered rural development blocks</p>
          <LocationDirectory
            table={DIRECTORY_TABLES.blocks}
            rows={blocksList}
            loading={loading}
            scope={selectedDistrictId}
            selectPrompt={!selectedDistrictId ? 'Select a District to view its development blocks.' : undefined}
            toolbar={
              <>
                <label className="location-master__select">
                  District
                  <select className="border border-solid" value={selectedDistrictId} onChange={e => {
                    const distObj = districtsList.find(d => d.id === e.target.value);
                    if (distObj) handleDistrictClick(distObj);
                  }}>
                    <option value="">Choose District</option>
                    {districtsList.map(d => <option key={d.id} value={d.id}>{d.district_name}</option>)}
                  </select>
                </label>
                {selectedDistrictId && <button type="button" className="location-master__primary border border-solid" onClick={() => setShowAddBlockModal(true)}>
                  + Add Block
                </button>}
              </>
            }
            renderRow={(blk, idx) => (
              <tr key={blk.id || idx}>
                <td className="text-muted text-[0.8rem] tabular-nums">{idx + 1}</td>
                <td>
                  <span className="text-[0.78rem] font-extrabold px-2 py-0.5 rounded bg-[var(--spc-view-warning-bg,#fef9c3)] text-[var(--spc-view-warning,#a16207)] border border-solid border-[var(--spc-view-warning-border,#fde68a)] tabular-nums">
                    {blk.block_code || '—'}
                  </span>
                </td>
                <td className="font-bold text-ink">{blk.block_name}</td>
                <td>
                  {blk.block_short_name ? (
                    <span className="text-[0.78rem] font-extrabold px-2 py-0.5 rounded bg-[var(--spc-view-success-bg,#dcfce7)] text-[var(--spc-view-success,#15803d)] border border-solid border-[var(--spc-view-success-border,#86efac)]">
                      {blk.block_short_name}
                    </span>
                  ) : '—'}
                </td>
                <td>
                  <span className="text-[0.75rem] font-bold text-[var(--spc-view-success,#16a34a)]">Active</span>
                </td>
                <td>
                  <button onClick={() => startEditing('BLOCK', blk)} className="px-2.5 py-1 bg-canvas border border-solid border-line text-ink rounded cursor-pointer text-[0.78rem] font-semibold">
                    ✏️ Edit
                  </button>
                </td>
              </tr>
            )}
          />
        </section>
      )}

      {/* 6. CITIES / TOWNS / VILLAGES MASTER TABLE */}
      {activeTab === 'settlements' && (
        <div className="location-master__panel location-master__picker">
          <h3 className="location-master__section-title m-0">
            Cities, Towns & Villages Master ({settlementsList.length})
          </h3>
          <LocationPicker />
        </div>
      )}

      {/* 7. PIN / POST OFFICES MASTER TABLE */}
      {activeTab === 'post_offices' && (
        <div className="location-master__panel location-master__picker">
          <h3 className="location-master__section-title m-0">
            PIN Codes & Post Offices Directory ({postOfficesList.length})
          </h3>
          <LocationPicker />
        </div>
      )}

      {/* 8. ALIASES */}
      {activeTab === 'aliases' && (
        <div className="location-master__panel location-master__information">
          <h3 className="m-0 mb-2 text-[1.1rem] font-bold text-ink">Location Alias Management</h3>
          <p className="m-0 text-muted text-[0.85rem]">
            Alias mappings configured in database: <code>Gurgaon $\rightarrow$ Gurugram</code>, <code>Mohali $\rightarrow$ Sahibzada Ajit Singh Nagar</code>, <code>Distt Sirsa $\rightarrow$ Sirsa</code>.
          </p>
        </div>
      )}

      {/* 9. BULK UPLOAD & IMPORT WIZARD */}
      {activeTab === 'import' && (
        <div className="location-master__panel location-master__import">
          <div className="flex justify-between items-center mb-4 border-0 border-b border-solid border-line pb-3 flex-wrap gap-2">
            <div>
              <h3 className="m-0 text-[1.15rem] font-bold text-ink flex items-center gap-2">
                <Upload className="text-[var(--spc-view-info,#2563eb)]" size={20} /> Bulk Upload Location Data
              </h3>
              <p className="m-0 mt-1 text-muted text-[0.85rem]">
                Upload CSV or Excel files containing States, Districts, Tehsils, and Blocks to automatically insert/update location master records in bulk.
              </p>
            </div>
            <button
              onClick={handleDownloadTemplate}
              className="px-3.5 py-2 bg-canvas border border-solid border-line rounded-lg text-ink font-semibold cursor-pointer text-[0.8rem] flex items-center gap-1.5 whitespace-nowrap"
            >
              <FileSpreadsheet size={15} /> Download Sample Template
            </button>
          </div>

          <form onSubmit={handleImportSubmit} className="mt-5">
            <label className="text-[0.88rem] font-semibold text-muted block mb-2">
              Select CSV / Excel File (.csv, .xls, .xlsx)
            </label>
            <input
              type="file"
              accept=".csv, .xls, .xlsx"
              onChange={e => setImportFile(e.target.files[0])}
              className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg mb-5 text-ink text-[0.88rem] box-border"
            />

            <div className="location-master__actions">
              <button
                type="submit"
                disabled={loading || !importFile}
                className={
                  loading || !importFile
                    ? 'px-6 py-2.5 bg-raised border border-solid border-line rounded-lg text-muted font-bold cursor-not-allowed flex items-center gap-2 text-[0.88rem]'
                    : 'px-6 py-2.5 bg-[var(--spc-view-action,var(--accent-color))] border-0 rounded-lg text-[var(--crm-theme-on-accent,#ffffff)] font-bold cursor-pointer flex items-center gap-2 text-[0.88rem]'
                }
              >
                <Upload size={16} /> {loading ? 'Processing Upload...' : 'Upload & Process Locations'}
              </button>
              <button
                type="button"
                onClick={() => handleExportData('csv')}
                className="px-5 py-2.5 bg-surface border border-solid border-line rounded-lg text-ink font-semibold cursor-pointer flex items-center gap-2 text-[0.88rem]"
              >
                <FileSpreadsheet size={16} className="text-[var(--spc-view-success,#16a34a)]" /> Export Existing Data
              </button>
            </div>
          </form>

          {importSummary && (
            <div className="mt-6 bg-canvas border border-solid border-line rounded-[10px] p-5">
              <h4 className="m-0 mb-3 text-[0.95rem] font-bold text-[var(--spc-view-success,#166534)] flex items-center gap-1.5">
                <CheckCircle2 size={18} /> Bulk Import Result Summary
              </h4>
              <div className="location-master__import-results">
                <div className="bg-surface px-3.5 py-2.5 rounded-md border border-solid border-line">
                  <div className="text-[0.75rem] text-[var(--spc-view-success,#15803d)] font-semibold">Total Rows</div>
                  <div className="text-[1.2rem] font-bold text-ink tabular-nums">{importSummary.totalProcessed || importSummary.total || 0}</div>
                </div>
                <div className="bg-surface px-3.5 py-2.5 rounded-md border border-solid border-line">
                  <div className="text-[0.75rem] text-[var(--spc-view-success,#15803d)] font-semibold">States Created</div>
                  <div className="text-[1.2rem] font-bold text-ink tabular-nums">{importSummary.createdStates || 0}</div>
                </div>
                <div className="bg-surface px-3.5 py-2.5 rounded-md border border-solid border-line">
                  <div className="text-[0.75rem] text-[var(--spc-view-success,#15803d)] font-semibold">Districts Created</div>
                  <div className="text-[1.2rem] font-bold text-ink tabular-nums">{importSummary.createdDistricts || 0}</div>
                </div>
                <div className="bg-surface px-3.5 py-2.5 rounded-md border border-solid border-line">
                  <div className="text-[0.75rem] text-[var(--spc-view-success,#15803d)] font-semibold">Tehsils Created</div>
                  <div className="text-[1.2rem] font-bold text-ink tabular-nums">{importSummary.createdSubdistricts || 0}</div>
                </div>
                <div className="bg-surface px-3.5 py-2.5 rounded-md border border-solid border-line">
                  <div className="text-[0.75rem] text-[var(--spc-view-success,#15803d)] font-semibold">Blocks Created</div>
                  <div className="text-[1.2rem] font-bold text-ink tabular-nums">{importSummary.createdBlocks || 0}</div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 10. LOCATION REQUESTS */}
      {activeTab === 'requests' && (
        <div className="location-master__panel">
          <h3 className="m-0 mb-4 text-[1.1rem] font-bold text-ink">Pending Location Requests</h3>
          {pendingRequests.length === 0 ? (
            <div className="location-master__empty">No pending location requests found in database.</div>
          ) : (
            pendingRequests.map(r => (
              <div key={r.id} className="location-master__request">
                <div>
                  <div className="text-[1rem] font-bold text-[var(--spc-view-info,#2563eb)]">{r.proposed_name} ({r.requested_location_type})</div>
                  <div className="text-[0.85rem] text-muted mt-1">Reason: {r.reason || 'Not specified'}</div>
                </div>
                <button onClick={() => handleApproveRequest(r.id)} className="px-3.5 py-1.5 bg-[var(--spc-view-success-fill,#047857)] border-0 rounded-md text-white font-bold cursor-pointer">
                  Approve Request
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {/* 11. CHANGE HISTORY */}
      {activeTab === 'history' && (
        <div className="location-master__panel location-master__information">
          <h3 className="m-0 mb-2 text-[1.1rem] font-bold text-ink">Location Audit & Change History</h3>
          <p className="m-0 text-muted text-[0.85rem]">Historical location changes logged into <code>location_change_history</code>.</p>
        </div>
      )}

      {/* MODAL: ADD STATE */}
      {showAddStateModal && (
        <div className="fixed inset-0 bg-[rgba(15,23,42,0.6)] backdrop-blur-[4px] flex items-center justify-center z-[1000] p-4">
          <div className="crm-saas-modal bg-surface border border-solid border-line rounded-2xl p-6 w-full max-w-[440px] text-ink">
            <h3 className="m-0 mb-4 text-[1.2rem] font-bold text-ink">Register New State / UT</h3>
            <form onSubmit={handleCreateState}>
              <div className="mb-4">
                <label className="text-[0.85rem] text-muted block mb-1.5 font-semibold">State Code</label>
                <input type="text" value={stateForm.state_lgd_code} onChange={e => setStateForm({ ...stateForm, state_lgd_code: e.target.value })} placeholder="e.g. 9 (UP), 22 (CG), 28 (AP)" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink font-semibold box-border" />
              </div>
              <div className="mb-4">
                <label className="text-[0.85rem] text-muted block mb-1.5 font-semibold">State Name *</label>
                <input type="text" required value={stateForm.state_name} onChange={e => setStateForm({ ...stateForm, state_name: e.target.value })} placeholder="e.g. Telangana" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border" />
              </div>
              <div className="mb-4">
                <label className="text-[0.85rem] text-muted block mb-1.5 font-semibold">State Short Name</label>
                <input type="text" value={stateForm.state_short_name} onChange={e => setStateForm({ ...stateForm, state_short_name: e.target.value.toUpperCase() })} placeholder="e.g. TS, UP, CG, AP" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink font-bold box-border" />
              </div>
              <div className="flex justify-end gap-3 mt-5">
                <button type="button" onClick={() => setShowAddStateModal(false)} className="px-4 py-2 bg-transparent border border-solid border-line rounded-lg text-muted cursor-pointer">Cancel</button>
                <button type="submit" className="px-4 py-2 bg-[var(--spc-view-action,var(--accent-color))] border-0 rounded-lg text-[var(--crm-theme-on-accent,#ffffff)] font-bold cursor-pointer">Register State</button>
              </div>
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
              <div className="mb-4">
                <label className="text-[0.85rem] text-muted block mb-1.5 font-semibold">District LGD Code</label>
                <input type="text" value={districtForm.district_lgd_code} onChange={e => setDistrictForm({ ...districtForm, district_lgd_code: e.target.value })} placeholder="e.g. 518 (Balod), 188 (Lucknow)" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink font-semibold box-border" />
              </div>
              <div className="mb-4">
                <label className="text-[0.85rem] text-muted block mb-1.5 font-semibold">District Name *</label>
                <input type="text" required value={districtForm.district_name} onChange={e => setDistrictForm({ ...districtForm, district_name: e.target.value })} placeholder="e.g. Ludhiana / Lucknow" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border" />
              </div>
              <div className="mb-4">
                <label className="text-[0.85rem] text-muted block mb-1.5 font-semibold">District Short Name / Railway Station Code</label>
                <input type="text" value={districtForm.district_short_name} onChange={e => setDistrictForm({ ...districtForm, district_short_name: e.target.value.toUpperCase() })} placeholder="e.g. LDH, LKO, NDLS, CNB, GZB, ASR" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink font-bold box-border" />
              </div>
              <div className="flex justify-end gap-3 mt-5">
                <button type="button" onClick={() => setShowAddDistrictModal(false)} className="px-4 py-2 bg-transparent border border-solid border-line rounded-lg text-muted cursor-pointer">Cancel</button>
                <button type="submit" className="px-4 py-2 bg-[var(--spc-view-success-fill,#047857)] border-0 rounded-lg text-white font-bold cursor-pointer">Register District</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: EDIT / UPDATE LOCATION */}
      {editingItem && (
        <div className="fixed inset-0 bg-[rgba(15,23,42,0.6)] backdrop-blur-[4px] flex items-center justify-center z-[1000] p-4">
          <div className="crm-saas-modal bg-surface border border-solid border-line rounded-2xl p-6 w-full max-w-[480px] text-ink max-h-[90vh] overflow-y-auto">
            <h3 className="m-0 mb-4 text-[1.2rem] font-bold text-ink">
              ✏️ Edit / Rename {(editingItem.type === 'SUBDISTRICT' || editingItem.type === 'TEHSIL') ? 'Sub-District / Tehsil' : editingItem.type}
            </h3>
            <form onSubmit={handleSaveEdit}>

              {/* Code / LGD Code — for STATE and DISTRICT */}
              {(editingItem.type === 'STATE' || editingItem.type === 'DISTRICT') && (
                <div className="mb-4">
                  <label className="text-[0.85rem] text-muted block mb-1.5 font-semibold">
                    {editingItem.type === 'STATE' ? 'State Code' : 'District LGD Code'}
                  </label>
                  <input
                    type="text"
                    value={editForm.lgd_code}
                    onChange={e => setEditForm({ ...editForm, lgd_code: e.target.value })}
                    placeholder={editingItem.type === 'STATE' ? 'e.g. 9 (UP), 22 (CG), 28 (AP)' : 'e.g. 518 (Balod), 188 (Lucknow)'}
                    className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink font-semibold box-border"
                  />
                </div>
              )}


              {/* Sub-District Code */}
              {(editingItem.type === 'TEHSIL' || editingItem.type === 'SUBDISTRICT') && (
                <div className="mb-4">
                  <label className="text-[0.85rem] text-muted block mb-1.5 font-semibold">Sub-District Code</label>
                  <input
                    type="text"
                    value={editForm.lgd_code}
                    onChange={e => setEditForm({ ...editForm, lgd_code: e.target.value })}
                    placeholder="e.g. TEH-0012 or 4845"
                    className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink font-semibold box-border"
                  />
                </div>
              )}

              {/* Block Code */}
              {editingItem.type === 'BLOCK' && (
                <div className="mb-4">
                  <label className="text-[0.85rem] text-muted block mb-1.5 font-semibold">Block Code</label>
                  <input
                    type="text"
                    value={editForm.lgd_code}
                    onChange={e => setEditForm({ ...editForm, lgd_code: e.target.value })}
                    placeholder="e.g. BLK-0042"
                    className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink font-semibold box-border"
                  />
                </div>
              )}

              {/* Sub-District Type */}
              {(editingItem.type === 'TEHSIL' || editingItem.type === 'SUBDISTRICT') && (
                <div className="mb-4">
                  <label className="text-[0.85rem] text-muted block mb-1.5 font-semibold">Sub-District Type</label>
                  <select
                    value={editForm.sub_type || 'TEHSIL'}
                    onChange={e => setEditForm({ ...editForm, sub_type: e.target.value })}
                    className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink font-semibold box-border"
                  >
                    <option value="TEHSIL">Tehsil</option>
                    <option value="TALUKA">Taluka</option>
                    <option value="MANDAL">Mandal</option>
                    <option value="BLOCK">Block</option>
                    <option value="CIRCLE">Circle</option>
                    <option value="SUBDIVISION">Subdivision</option>
                  </select>
                </div>
              )}

              {/* Name */}
              <div className="mb-4">
                <label className="text-[0.85rem] text-muted block mb-1.5 font-semibold">
                  {editingItem.type === 'STATE' ? 'State' : editingItem.type === 'DISTRICT' ? 'District' : (editingItem.type === 'TEHSIL' || editingItem.type === 'SUBDISTRICT') ? 'Sub-District' : 'Block'} Name *
                </label>
                <input
                  type="text"
                  required
                  value={editForm.name}
                  onChange={e => setEditForm({ ...editForm, name: e.target.value })}
                  className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink font-semibold box-border"
                />
              </div>

              {/* Short Name */}
              <div className="mb-4">
                <label className="text-[0.85rem] text-muted block mb-1.5 font-semibold">
                  {editingItem.type === 'STATE' ? 'State Short Name' : editingItem.type === 'DISTRICT' ? 'District Short Name / Railway Code' : (editingItem.type === 'TEHSIL' || editingItem.type === 'SUBDISTRICT') ? 'Sub-District Short Name' : 'Block Short Name'}
                </label>
                <input
                  type="text"
                  value={editForm.short_name}
                  onChange={e => setEditForm({ ...editForm, short_name: e.target.value.toUpperCase() })}
                  placeholder={editingItem.type === 'STATE' ? 'e.g. UP, CG, AP, MH' : editingItem.type === 'DISTRICT' ? 'e.g. LKO, LDH, NDLS, CNB' : 'e.g. KHN, LDH'}
                  className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink font-bold box-border"
                />
              </div>

              {/* Reason */}
              <div className="mb-4">
                <label className="text-[0.85rem] text-muted block mb-1.5 font-semibold">Reason for Change / Note</label>
                <input
                  type="text"
                  value={editForm.reason}
                  onChange={e => setEditForm({ ...editForm, reason: e.target.value })}
                  placeholder="e.g. Official Government Renaming Notification"
                  className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border"
                />
              </div>

              <div className="flex justify-end gap-3 mt-5">
                <button type="button" onClick={() => setEditingItem(null)} className="px-4 py-2 bg-transparent border border-solid border-line rounded-lg text-muted cursor-pointer">Cancel</button>
                <button type="submit" className="px-4 py-2 bg-[var(--spc-view-action,var(--accent-color))] border-0 rounded-lg text-[var(--crm-theme-on-accent,#ffffff)] font-bold cursor-pointer">Save Changes</button>
              </div>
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
              <div className="mb-4">
                <label className="text-[0.85rem] text-muted block mb-1.5 font-semibold">Sub-District Code</label>
                <input type="text" value={subdistrictForm.subdistrict_code} onChange={e => setSubdistrictForm({ ...subdistrictForm, subdistrict_code: e.target.value })} placeholder="e.g. TEH-0012" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink font-semibold box-border" />
              </div>
              <div className="mb-4">
                <label className="text-[0.85rem] text-muted block mb-1.5 font-semibold">Sub-District Type</label>
                <select value={subdistrictForm.subdistrict_type} onChange={e => setSubdistrictForm({ ...subdistrictForm, subdistrict_type: e.target.value })} className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink font-semibold box-border">
                  <option value="TEHSIL">Tehsil</option>
                  <option value="TALUKA">Taluka</option>
                  <option value="MANDAL">Mandal</option>
                  <option value="BLOCK">Block</option>
                  <option value="CIRCLE">Circle</option>
                  <option value="SUBDIVISION">Subdivision</option>
                </select>
              </div>
              <div className="mb-4">
                <label className="text-[0.85rem] text-muted block mb-1.5 font-semibold">Sub-District Name *</label>
                <input type="text" required value={subdistrictForm.subdistrict_name} onChange={e => setSubdistrictForm({ ...subdistrictForm, subdistrict_name: e.target.value })} placeholder="e.g. Khanna Tehsil" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border" />
              </div>
              <div className="mb-4">
                <label className="text-[0.85rem] text-muted block mb-1.5 font-semibold">Sub-District Short Name</label>
                <input type="text" value={subdistrictForm.subdistrict_short_name} onChange={e => setSubdistrictForm({ ...subdistrictForm, subdistrict_short_name: e.target.value.toUpperCase() })} placeholder="e.g. KHN" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink font-bold box-border" />
              </div>
              <div className="flex justify-end gap-3 mt-5">
                <button type="button" onClick={() => setShowAddSubdistrictModal(false)} className="px-4 py-2 bg-transparent border border-solid border-line rounded-lg text-muted cursor-pointer">Cancel</button>
                <button type="submit" className="px-4 py-2 bg-[var(--spc-view-action,var(--accent-color))] border-0 rounded-lg text-[var(--crm-theme-on-accent,#ffffff)] font-bold cursor-pointer">Register Tehsil</button>
              </div>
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
              <div className="mb-4">
                <label className="text-[0.85rem] text-muted block mb-1.5 font-semibold">Block Code</label>
                <input type="text" value={blockForm.block_code} onChange={e => setBlockForm({ ...blockForm, block_code: e.target.value })} placeholder="e.g. BLK-0042" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink font-semibold box-border" />
              </div>
              <div className="mb-4">
                <label className="text-[0.85rem] text-muted block mb-1.5 font-semibold">Block Name *</label>
                <input type="text" required value={blockForm.block_name} onChange={e => setBlockForm({ ...blockForm, block_name: e.target.value })} placeholder="e.g. Khanna Block" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink box-border" />
              </div>
              <div className="mb-4">
                <label className="text-[0.85rem] text-muted block mb-1.5 font-semibold">Block Short Name</label>
                <input type="text" value={blockForm.block_short_name} onChange={e => setBlockForm({ ...blockForm, block_short_name: e.target.value.toUpperCase() })} placeholder="e.g. KHN" className="w-full p-2.5 bg-canvas border border-solid border-line rounded-lg text-ink font-bold box-border" />
              </div>
              <div className="flex justify-end gap-3 mt-5">
                <button type="button" onClick={() => setShowAddBlockModal(false)} className="px-4 py-2 bg-transparent border border-solid border-line rounded-lg text-muted cursor-pointer">Cancel</button>
                <button type="submit" className="px-4 py-2 bg-[var(--spc-view-violet,#7c3aed)] border-0 rounded-lg text-white font-bold cursor-pointer">Register Block</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
