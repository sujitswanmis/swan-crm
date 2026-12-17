'use client';

import { MobileTableView, useComplianceView, ComplianceBranch, branchLabel } from './ComplianceRecordTiles';

import React, { useState, useMemo } from 'react';
import { Laptop, Plus, QrCode, Edit3, Upload, ExternalLink, X, Save, Download, History, FileText, Trash2 } from 'lucide-react';
import { exportCompanyAssetsExcel } from './ComplianceAssetsExcelExport';
import {
  readComplianceDrafts,
  saveComplianceDraft,
  deleteComplianceDraft,
} from '@/utils/complianceAssetsLocalDb';
import {
  ASSET_CATEGORIES,
  ASSET_STATUS_OPTIONS,
  formatEmployeeDisplay,
  formatINR,
  formatISTDate,
  formatISTDateTime,
  getAssetCategoryFormProfile,
  getAssetStatusMeta,
  getISTTodayISO,
  getPrioritizedAccessories,
  mergeCategoryLists,
} from '@/lib/complianceAssets';
import EmployeeSearchPicker from './EmployeeSearchPicker';
import CategorySearchPicker from './CategorySearchPicker';
import {
  addComplianceAssetCategory,
  archiveComplianceRecord,
  getComplianceAssetSignedUrl,
  saveCompanyAsset,
  uploadComplianceAssetDocument,
} from '@/app/actions/complianceAssets';
import StandardTablePagination from '@/components/common/StandardTablePagination';

function formatHolderDashId(name = '', empCode = '') {
  const code = String(empCode || '').trim();
  const clean = formatEmployeeDisplay(name, code, 'clean_name');
  return code && clean && clean !== '—' ? `${clean} - ${code}` : (clean || code || '—');
}
import { ColumnResizer, useTableColumnResize } from '@/utils/tableColumnResize';
import { STICKY_TH_BASE_STYLE, useComplianceTablePagination } from './useComplianceTableState';

const ASSET_DEFAULT_WIDTHS = {
  tag_name: 220,
  serial: 145,
  branch: 185,
  cost: 115,
  warranty: 135,
  holder: 195,
  updated: 165,
  status: 110,
  actions: 115,
};
const ASSET_MIN_WIDTHS = {
  tag_name: 150,
  serial: 100,
  branch: 110,
  cost: 90,
  warranty: 100,
  holder: 130,
  updated: 120,
  status: 85,
  actions: 95,
};

const inputStyle = {
  width: '100%',
  padding: '7px 10px',
  borderRadius: 8,
  border: '1px solid var(--spc-view-border, #cbd5e1)',
  fontSize: 13,
  background: 'var(--spc-view-surface, #fff)',
  color: 'var(--spc-view-ink, #0f172a)',
};

const statusPill = (st) => {
  const c = getAssetStatusMeta(st);
  return { padding: '2px 8px', borderRadius: 99, fontSize: 10, fontWeight: 700, background: c.bg, color: c.color };
};

function toISTDateInput(val) {
  if (!val) return '';
  const str = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(str));
  } catch {
    return str.slice(0, 10);
  }
}

function cleanClientBranchToken(val) {
  return String(val || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 20);
}

function deriveClientBranchCode(branchName) {
  const raw = String(branchName || '').trim();
  if (!raw) return 'HO';
  const lower = raw.toLowerCase();
  if (lower === 'head office' || lower === 'headquarters' || lower === 'hq') return 'HO';
  const words = raw
    .replace(/[()]/g, ' ')
    .split(/[\s/&_-]+/)
    .map((w) => w.replace(/[^a-zA-Z0-9]/g, ''))
    .filter((w) => w.length > 0 && !['the', 'and', 'of'].includes(w.toLowerCase()));
  if (words.length >= 2) return words.map((w) => w[0].toUpperCase()).join('').slice(0, 8) || 'HO';
  if (words.length === 1) return words[0].toUpperCase().slice(0, 8);
  return 'HO';
}

function resolveExpectedBranchTagPrefix(branchName = '', branches = []) {
  const cleanName = String(branchName || '').trim().toLowerCase();
  const match = (branches || []).find((b) =>
    [b?.branch_name, b?.name, b?.location_name, b?.branch_code, b?.custom_code, b?.legacy_code]
      .some((k) => String(k || '').trim().toLowerCase() === cleanName)
  );
  const code =
    cleanClientBranchToken(match?.custom_code || match?.legacy_code) ||
    (match?.branch_code && !/^TNT\d+-B\d+$/i.test(String(match.branch_code)) ? cleanClientBranchToken(match.branch_code) : '') ||
    deriveClientBranchCode(branchName || 'Head Office') ||
    'HO';
  return code === 'AST' || code.endsWith('-AST') ? `${code}-` : `${code}-AST-`;
}

function extractAutoAstPrefix(tag = '') {
  const m = String(tag || '').trim().toUpperCase().match(/^([A-Z0-9_-]+-AST-)\d+$/);
  return m ? m[1] : '';
}

function previewNextAssetTagForPrefix(assets = [], basePrefix = 'HO-AST-') {
  const rx = new RegExp(`^${basePrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\d+)$`, 'i');
  let maxNum = 0;
  for (const row of assets || []) {
    const m = String(row?.asset_tag || '').trim().toUpperCase().match(rx);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  return `${basePrefix}${String(maxNum + 1).padStart(4, '0')}`;
}

function customFieldsObjToRows(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return [];
  return Object.entries(obj)
    .map(([key, value]) => ({ key: String(key || '').trim(), value: String(value ?? '').trim() }))
    .filter((r) => r.key || r.value);
}

function customFieldsRowsToObj(rows = []) {
  const out = {};
  for (const r of rows || []) {
    const k = String(r?.key || '').trim();
    const v = String(r?.value ?? '').trim();
    if (k && v) out[k] = v;
  }
  return out;
}

function getSuggestedCustomFieldKeys(category = '') {
  const c = String(category || '').toLowerCase();
  if (/laptop|desktop|server|cctv|network|printer|scanner/.test(c)) {
    return ['RAM', 'Storage / SSD', 'Processor', 'OS / License'];
  }
  if (/mobile|tablet|phone/.test(c)) {
    return ['RAM / Storage', 'IMEI 2', 'Screen Size', 'Charger Wattage'];
  }
  if (/sim|telecom|dongle/.test(c)) {
    return ['Billable ID', 'Operator', 'SIM PUK', 'CUG Group', 'Data Limit', 'SIM Type'];
  }
  if (/vehicle|car|bike|truck/.test(c)) {
    return ['Chassis No', 'Engine No', 'Fuel Type', 'FASTag ID'];
  }
  return ['Spec / Model Detail', 'Capacity / Size', 'Color / Variant', 'Reference No'];
}

export default function AssetsRegisterTab({
  tenantId,
  draftOwner,
  defaultBranchName = '',
  assets = [],
  exitClearanceAlerts = [],
  branches = [],
  employees = [],
  customAssetCategories = [],
  canWrite = false,
  canExport = false,
  onOpenImport = null,
  onReload,
  onOpenQr,
  onOpenHistory = null,
  onToast,
}) {
  const registerView = useComplianceView('register');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState('tag_desc');
  const [modalAsset, setModalAsset] = useState(null);
  const draftScope = `${draftOwner}::assets`;
  const [draftsOpen, setDraftsOpen] = useState(false);
  const [drafts, setDrafts] = useState(() => readComplianceDrafts(tenantId, draftScope));
  const [lastCreatedAsset, setLastCreatedAsset] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  const categoryOptions = useMemo(
    () => mergeCategoryLists(ASSET_CATEGORIES, customAssetCategories, assets, 'asset_category', 'Other Company Asset'),
    [customAssetCategories, assets]
  );

  const formProfile = useMemo(
    () => getAssetCategoryFormProfile(modalAsset?.asset_category),
    [modalAsset?.asset_category]
  );

  const exitAlertByAssetId = useMemo(
    () => new Map((exitClearanceAlerts || []).filter((x) => x?.asset?.id).map((x) => [x.asset.id, x.employeeInfo || {}])),
    [exitClearanceAlerts]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = assets.filter((a) => {
      if (statusFilter === 'EXIT_CLEARANCE') {
        if (!exitAlertByAssetId.has(a.id)) return false;
      } else if (statusFilter !== 'ALL' && a.status !== statusFilter) {
        return false;
      }
      if (categoryFilter !== 'ALL' && a.asset_category !== categoryFilter) return false;
      if (!q) return true;
      const customFieldStr = Object.entries(a.custom_fields_json || {})
        .map(([k, v]) => `${k} ${v}`)
        .join(' ')
        .toLowerCase();
      return (
        String(a.asset_tag || '').toLowerCase().includes(q) ||
        String(a.asset_name || '').toLowerCase().includes(q) ||
        String(a.asset_category || '').toLowerCase().includes(q) ||
        String(a.serial_or_imei || a.registration_no || '').toLowerCase().includes(q) ||
        String(a.assigned_emp_name || '').toLowerCase().includes(q) ||
        String(a.assigned_emp_code || '').toLowerCase().includes(q) ||
        String(a.branch_name || '').toLowerCase().includes(q) ||
        String(a.vendor_name || '').toLowerCase().includes(q) ||
        String(a.invoice_number || '').toLowerCase().includes(q) ||
        customFieldStr.includes(q)
      );
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'updated_desc') {
        const bMs = Date.parse(b.updated_at || b.created_at || 0) || 0;
        const aMs = Date.parse(a.updated_at || a.created_at || 0) || 0;
        if (bMs !== aMs) return bMs - aMs;
      }
      const tagCmp = String(b.asset_tag || '').localeCompare(String(a.asset_tag || ''), undefined, {
        numeric: true,
        sensitivity: 'base',
      });
      if (tagCmp !== 0) return tagCmp;
      return (Date.parse(b.updated_at || b.created_at || 0) || 0) - (Date.parse(a.updated_at || a.created_at || 0) || 0);
    });
  }, [assets, search, statusFilter, categoryFilter, sortBy, exitAlertByAssetId]);

  const {
    currentPage,
    pageSize,
    totalRecords,
    visibleRows: pagedAssets,
    onPageChange,
    onPageSizeChange,
  } = useComplianceTablePagination(
    filtered,
    `${search}|${statusFilter}|${categoryFilter}|${sortBy}`
  );
  const { colWidths, resizingCol, handleResizeStart, resetColWidth } = useTableColumnResize(
    'crm_comp_assets_register_widths',
    ASSET_DEFAULT_WIDTHS,
    ASSET_MIN_WIDTHS
  );
  const totalTableMinWidth = Object.values(colWidths).reduce((sum, w) => sum + (Number(w) || 120), 0);

  const openNew = () => {
    setModalAsset({
      asset_tag: '',
      asset_name: '',
      asset_category: categoryOptions[0] || ASSET_CATEGORIES[0],
      brand_model: '',
      serial_or_imei: '',
      registration_no: '',
      branch_name: defaultBranchName,
      location_label: '',
      purchase_date: getISTTodayISO(),
      vendor_name: '',
      invoice_number: '',
      purchase_cost: 0,
      current_value: 0,
      warranty_expiry: '',
      insurance_expiry: '',
      next_service_due: '',
      condition_grade: 'NEW',
      status: 'AVAILABLE',
      assigned_user_id: null,
      assigned_email: '',
      assigned_emp_name: '',
      assigned_emp_code: '',
      assigned_department: '',
      assigned_at: '',
      accessories_json: [],
      custom_fields_rows: [],
      invoice_doc_path: '',
      invoice_doc_name: '',
      notes: '',
    });
  };

  const handleUploadInvoice = async (file) => {
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('folder', 'assets');
      if (tenantId) fd.append('tenantId', tenantId);
      const res = await uploadComplianceAssetDocument(fd);
      if (res.success) {
        setModalAsset((p) => ({ ...p, invoice_doc_path: res.storagePath, invoice_doc_name: res.fileName }));
        onToast(`Uploaded ${res.fileName}`, 'success');
      } else {
        onToast(res.error || 'Upload failed.', 'error');
      }
    } finally {
      setUploading(false);
    }
  };

  const handleOpenInvoice = async (path) => {
    const res = await getComplianceAssetSignedUrl(path, tenantId);
    if (res.success && res.url) window.open(res.url, '_blank', 'noopener,noreferrer');
    else onToast(res.error || 'Could not open invoice.', 'error');
  };

  const handleCreateCategory = async (categoryNameInput) => {
    const clean = String(categoryNameInput || '').trim();
    if (!clean) return false;
    try {
      const res = await addComplianceAssetCategory({
        scope: 'assets',
        categoryName: clean,
        requestedTenantId: tenantId,
      });
      if (res.success) {
        setModalAsset((p) => (p ? { ...p, asset_category: res.category } : p));
        onToast(`Category "${res.category}" added & synced.`, 'success');
        await onReload();
        return true;
      }
      onToast(res.error || 'Could not add category.', 'error');
      return false;
    } catch {
      onToast('Could not add category.', 'error');
      return false;
    }
  };

  const saveAssetRecord = async (keepAdding = false) => {
    if (!modalAsset) return;
    if (!modalAsset.branch_name) return onToast('Choose a branch before saving.', 'error');
    setSaving(true);
    try {
      const payloadToSave = {
        ...modalAsset,
        custom_fields_json: customFieldsRowsToObj(modalAsset.custom_fields_rows),
      };
      delete payloadToSave.custom_fields_rows;
      const res = await saveCompanyAsset(payloadToSave, tenantId);
      if (res.success) {
        if (modalAsset._draftId) {
          setDrafts(deleteComplianceDraft(tenantId, draftScope, modalAsset._draftId));
        }
        setLastCreatedAsset(res.asset);
        const toastMsg = modalAsset.id
          ? res.asset.asset_tag !== modalAsset.initial_asset_tag
            ? `Branch ID Updated: ${modalAsset.initial_asset_tag || ''} → ${res.asset.asset_tag} (${res.asset.asset_name})`
            : `Updated Asset: ${res.asset.asset_tag} (${res.asset.asset_name})`
          : `Generated Asset ID: ${res.asset.asset_tag} (${res.asset.asset_name})`;
        onToast(toastMsg, 'success');
        if (keepAdding) {
          setModalAsset((p) => ({
            ...p,
            id: undefined,
            asset_tag: '',
            asset_name: '',
            brand_model: '',
            serial_or_imei: '',
            registration_no: '',
            purchase_cost: 0,
            current_value: 0,
            accessories_json: [],
            custom_fields_rows: [],
            invoice_doc_path: '',
            invoice_doc_name: '',
            notes: '',
          }));
        } else {
          setModalAsset(null);
        }
        await onReload();
      } else {
        onToast(res.error || 'Failed to save asset.', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    await saveAssetRecord(false);
  };

  const handleSaveDraft = () => {
    if (!modalAsset) return;
    const nextList = saveComplianceDraft(tenantId, draftScope, modalAsset, modalAsset.asset_name || modalAsset.asset_category || 'Asset Draft');
    if (!nextList) return onToast('Draft could not be saved. Check available browser storage.', 'error');
    setDrafts(nextList);
    setModalAsset(null);
    onToast(`Saved draft "${modalAsset.asset_name || modalAsset.asset_category || 'Untitled'}" locally.`, 'success');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 16 }}>
        {lastCreatedAsset?.asset_tag && (
          <div style={{ marginBottom: 12, padding: '10px 14px', borderRadius: 10, background: '#ecfdf5', border: '1px solid #86efac', color: '#166534', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div style={{ fontSize: 12 }}>
              <strong>Asset Submitted!</strong> Generated Tag ID:{' '}
              <span style={{ fontWeight: 900, fontSize: 13, background: '#dcfce7', padding: '2px 8px', borderRadius: 6, border: '1px solid #4ade80' }}>
                {lastCreatedAsset.asset_tag}
              </span>{' '}
              · {lastCreatedAsset.asset_name} ({branchLabel(lastCreatedAsset.branch_name, branches)})
            </div>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <button
                type="button"
                onClick={() => onOpenQr(lastCreatedAsset)}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '4px 10px', borderRadius: 7, border: '1px solid #0f766e', background: '#fff', color: '#0f766e', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
              >
                <QrCode size={12} /> Print QR Tag
              </button>
              <button
                type="button"
                onClick={() => setLastCreatedAsset(null)}
                title="Dismiss"
                style={{ background: 'none', border: 'none', color: '#166534', cursor: 'pointer', padding: 2 }}
              >
                <X size={14} />
              </button>
            </div>
          </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Laptop size={18} color="#2563eb" />
            <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>Company Assets & Equipment Register ({filtered.length})</h3>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search tag, serial, assignee..." style={{ ...inputStyle, width: 190 }} />
            <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} style={{ ...inputStyle, width: 160 }}>
              <option value="ALL">All Categories</option>
              {categoryOptions.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} style={{ ...inputStyle, width: 155 }}>
              <option value="ALL">All Statuses</option>
              {exitAlertByAssetId.size > 0 && (
                <option value="EXIT_CLEARANCE">Exit Recovery Due ({exitAlertByAssetId.size})</option>
              )}
              {ASSET_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
            <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} title="Sort Assets" style={{ ...inputStyle, width: 145 }}>
              <option value="tag_desc">Asset Tag ↓</option>
              <option value="updated_desc">Recently Updated ↓</option>
            </select>
            {canExport && (
              <button
                type="button"
                onClick={async () => {
                  await exportCompanyAssetsExcel({ assets: filtered });
                  onToast(`Exported ${filtered.length} Asset row(s) to Excel.`, 'success');
                }}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '8px 12px', borderRadius: 8, border: '1px solid var(--spc-view-border, #cbd5e1)', background: 'transparent', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
              >
                <Download size={14} /> Export Excel
              </button>
            )}
            {canWrite && onOpenImport && (
              <button
                type="button"
                onClick={onOpenImport}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '8px 12px', borderRadius: 8, border: '1px solid #0f766e', background: '#f0fdfa', color: '#0f766e', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
              >
                <Upload size={14} /> Import Excel
              </button>
            )}
            {canWrite && (
              <button
                type="button"
                onClick={() => setDraftsOpen(true)}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '8px 12px', borderRadius: 8, border: '1px solid #cbd5e1', background: drafts.length > 0 ? '#fffbeb' : 'transparent', color: drafts.length > 0 ? '#92400e' : 'inherit', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
              >
                <FileText size={14} /> Saved Drafts ({drafts.length})
              </button>
            )}
            {canWrite && (
              <button type="button" onClick={openNew} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 8, border: 'none', background: '#2563eb', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                <Plus size={14} /> Register Asset
              </button>
            )}
            {registerView.toggle}
          </div>
        </div>

        {filtered.length === 0 ? (
          <div style={{ padding: 28, textAlign: 'center', color: 'var(--spc-view-muted, #64748b)', fontSize: 13 }}>
            No company assets registered yet.
          </div>
        ) : (
          <div style={{ border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 10, overflow: 'hidden' }}>
            <div style={registerView.props.view === 'tiles' ? { overflow: 'visible' } : { overflow: 'auto', maxHeight: 'calc(100vh - 330px)', minHeight: 200 }}>
              <MobileTableView {...registerView.props}>
              <table data-column-resize-managed="true" style={{ tableLayout: 'fixed', width: '100%', minWidth: totalTableMinWidth, borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                  <tr style={{ textAlign: 'left', color: 'var(--spc-view-muted, #64748b)' }}>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', width: colWidths.tag_name, minWidth: ASSET_MIN_WIDTHS.tag_name }}>
                      Asset Tag &amp; Name
                      <ColumnResizer colKey="tag_name" isResizing={resizingCol === 'tag_name'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', width: colWidths.serial, minWidth: ASSET_MIN_WIDTHS.serial }}>
                      Serial / IMEI / Reg
                      <ColumnResizer colKey="serial" isResizing={resizingCol === 'serial'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', width: colWidths.branch, minWidth: ASSET_MIN_WIDTHS.branch }}>
                      Branch
                      <ColumnResizer colKey="branch" isResizing={resizingCol === 'branch'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', textAlign: 'right', width: colWidths.cost, minWidth: ASSET_MIN_WIDTHS.cost }}>
                      Cost / Value
                      <ColumnResizer colKey="cost" isResizing={resizingCol === 'cost'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', width: colWidths.warranty, minWidth: ASSET_MIN_WIDTHS.warranty }}>
                      Warranty / Due
                      <ColumnResizer colKey="warranty" isResizing={resizingCol === 'warranty'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', width: colWidths.holder, minWidth: ASSET_MIN_WIDTHS.holder }}>
                      Current Holder
                      <ColumnResizer colKey="holder" isResizing={resizingCol === 'holder'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', width: colWidths.updated, minWidth: ASSET_MIN_WIDTHS.updated }}>
                      Updated By &amp; Time (IST)
                      <ColumnResizer colKey="updated" isResizing={resizingCol === 'updated'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', textAlign: 'center', width: colWidths.status, minWidth: ASSET_MIN_WIDTHS.status }}>
                      Status
                      <ColumnResizer colKey="status" isResizing={resizingCol === 'status'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', textAlign: 'right', minWidth: ASSET_MIN_WIDTHS.actions }}>
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {pagedAssets.map((a) => {
                  const catProf = getAssetCategoryFormProfile(a.asset_category);
                  const hasAnyDate = Boolean(a.warranty_expiry || a.insurance_expiry || a.next_service_due);
                  const expectedPrefix = resolveExpectedBranchTagPrefix(a.branch_name, branches);
                  const actualPrefix = extractAutoAstPrefix(a.asset_tag);
                  const hasBranchPrefixMismatch = Boolean(actualPrefix && expectedPrefix && actualPrefix !== expectedPrefix);
                  return (
                  <tr key={a.id} style={{ borderBottom: '1px solid var(--spc-view-border, #e2e8f0)' }}>
                    <td style={{ padding: '9px 10px' }}>
                      <div style={{ fontWeight: 800, color: '#2563eb' }}>{a.asset_tag} <span style={{ color: 'var(--spc-view-ink, #0f172a)', fontWeight: 700 }}>· {a.asset_name}</span></div>
                      <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)' }}>{a.asset_category} · {a.brand_model || '—'}</div>
                      {hasBranchPrefixMismatch && canWrite && (
                        <button
                          type="button"
                          onClick={() => {
                            setModalAsset({
                              ...a,
                              initial_branch_name: a.branch_name || '',
                              initial_asset_tag: a.asset_tag || '',
                              regenerate_for_branch: true,
                              keep_existing_tag: false,
                              assigned_at: toISTDateInput(a.assigned_at),
                              custom_tag_prefix: '',
                              custom_fields_rows: customFieldsObjToRows(a.custom_fields_json),
                            });
                          }}
                          style={{ marginTop: 4, display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 7px', borderRadius: 6, border: '1px solid #f59e0b', background: '#fffbeb', color: '#92400e', fontSize: 10, fontWeight: 700, cursor: 'pointer' }}
                        >
                          Branch ID Mismatch ({actualPrefix.replace(/-AST-$/, '')} ≠ {expectedPrefix.replace(/-AST-$/, '')}) · Fix ID
                        </button>
                      )}
                      {a.custom_fields_json && Object.keys(a.custom_fields_json).length > 0 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
                          {Object.entries(a.custom_fields_json).slice(0, 3).map(([ck, cv]) => (
                            <span key={ck} style={{ fontSize: 10, padding: '1px 6px', borderRadius: 5, background: '#f1f5f9', border: '1px solid #e2e8f0', color: '#334155' }}>
                              <strong>{ck}:</strong> {cv}
                            </span>
                          ))}
                          {Object.keys(a.custom_fields_json).length > 3 && (
                            <span
                              title={Object.entries(a.custom_fields_json).map(([k, v]) => `${k}: ${v}`).join('\n')}
                              style={{ fontSize: 10, padding: '1px 6px', borderRadius: 5, background: '#eef2ff', color: '#3730a3', fontWeight: 700 }}
                            >
                              +{Object.keys(a.custom_fields_json).length - 3} more
                            </span>
                          )}
                        </div>
                      )}
                    </td>
                    <td style={{ padding: '9px 10px', fontSize: 11 }}>{a.serial_or_imei || a.registration_no || '—'}</td>
                    <td style={{ padding: '9px 10px' }}>{branchLabel(a.branch_name, branches)}</td>
                    <td style={{ padding: '9px 10px', textAlign: 'right' }}>
                      <div style={{ fontWeight: 700 }}>{formatINR(a.purchase_cost)}</div>
                      {Number(a.current_value ?? a.purchase_cost ?? 0) !== Number(a.purchase_cost || 0) && (
                        <div style={{ fontSize: 10, color: '#64748b' }}>Val: {formatINR(a.current_value)}</div>
                      )}
                    </td>
                    <td style={{ padding: '9px 10px', fontSize: 11 }}>
                      {!hasAnyDate ? (
                        <span style={{ color: '#64748b' }}>—</span>
                      ) : (
                        <>
                          {(catProf.showWarranty || a.warranty_expiry) && a.warranty_expiry && (
                            <div>Warr: {formatISTDate(a.warranty_expiry)}</div>
                          )}
                          {a.insurance_expiry && <div style={{ color: '#4f46e5' }}>Ins: {formatISTDate(a.insurance_expiry)}</div>}
                          {a.next_service_due && (
                            <div style={{ color: '#b45309' }}>
                              {a.asset_category === 'Corporate SIM Card' ? 'Plan Due' : 'Svc'}: {formatISTDate(a.next_service_due)}
                            </div>
                          )}
                        </>
                      )}
                    </td>
                    <td style={{ padding: '9px 10px' }}>
                      {a.assigned_emp_name ? (
                        <div>
                          <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <span>{formatHolderDashId(a.assigned_emp_name, a.assigned_emp_code)}</span>
                            {exitAlertByAssetId.get(a.id) && (
                              <span style={{ fontSize: 9, fontWeight: 800, padding: '1px 6px', borderRadius: 99, background: '#dc2626', color: '#fff' }}>
                                Recovery Due · {exitAlertByAssetId.get(a.id)?.emp_status || 'Inactive'}
                              </span>
                            )}
                          </div>
                          {a.assigned_at && (
                            <div style={{ fontSize: 10, color: '#475569' }}>
                              Issued: {formatISTDate(a.assigned_at)}
                            </div>
                          )}
                          <div style={{ fontSize: 10, color: a.acknowledged_at ? '#15803d' : '#b45309' }}>
                            {a.acknowledged_at ? `Acknowledged (${formatISTDate(a.acknowledged_at)})` : 'Ack Pending'}
                          </div>
                        </div>
                      ) : (
                        <span style={{ color: '#64748b' }}>Company Pool</span>
                      )}
                    </td>
                    <td style={{ padding: '9px 10px', fontSize: 11 }}>
                      <div style={{ fontWeight: 600 }}>{a.updated_by_name || a.created_by_name || 'Admin'}</div>
                      <div style={{ fontSize: 10, color: '#64748b', whiteSpace: 'nowrap' }}>{formatISTDateTime(a.updated_at || a.created_at)}</div>
                    </td>
                    <td style={{ padding: '9px 10px', textAlign: 'center' }}>
                      <span style={statusPill(a.status)}>{getAssetStatusMeta(a.status).shortLabel}</span>
                    </td>
                    <td style={{ padding: '9px 10px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                      {a.invoice_doc_path && (
                        <button type="button" onClick={() => handleOpenInvoice(a.invoice_doc_path)} title="View Purchase Invoice" style={{ padding: '4px 7px', borderRadius: 6, border: '1px solid #cbd5e1', background: 'transparent', cursor: 'pointer', marginRight: 4 }}>
                          <ExternalLink size={12} />
                        </button>
                      )}
                      <button type="button" onClick={() => onOpenQr(a)} title="Print QR Sticker & Handover Receipt" style={{ padding: '4px 8px', borderRadius: 6, border: '1px solid #0f766e', background: '#f0fdfa', color: '#0f766e', cursor: 'pointer', marginRight: 4 }}>
                        <QrCode size={12} />
                      </button>
                      {onOpenHistory && (
                        <button type="button" onClick={() => onOpenHistory(a)} title="Assigned / Custody History (Kisko-Kisko Issue Hua)" style={{ padding: '4px 8px', borderRadius: 6, border: '1px solid #4f46e5', background: '#eef2ff', color: '#3730a3', cursor: 'pointer', marginRight: 4 }}>
                          <History size={12} />
                        </button>
                      )}
                      {canWrite && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setModalAsset({
                                ...a,
                                initial_branch_name: a.branch_name || '',
                                initial_asset_tag: a.asset_tag || '',
                                regenerate_for_branch: false,
                                keep_existing_tag: true,
                                assigned_at: toISTDateInput(a.assigned_at),
                                custom_tag_prefix: '',
                                custom_fields_rows: customFieldsObjToRows(a.custom_fields_json),
                              });
                            }}
                            title="Edit Asset"
                            style={{ padding: '4px 7px', borderRadius: 6, border: '1px solid #cbd5e1', background: 'transparent', cursor: 'pointer', marginRight: a.status !== 'ASSIGNED' ? 4 : 0 }}
                          >
                            <Edit3 size={12} />
                          </button>
                          {a.status !== 'ASSIGNED' && (
                            <button
                              type="button"
                              title="Archive Asset"
                              onClick={async () => {
                                if (typeof window !== 'undefined' && !window.confirm(`Archive asset "${a.asset_tag} (${a.asset_name})"?`)) return;
                                const res = await archiveComplianceRecord({ entityType: 'company_assets', recordId: a.id, requestedTenantId: tenantId });
                                if (res.success) {
                                  onToast(`Archived asset ${a.asset_tag}.`, 'success');
                                  await onReload();
                                } else {
                                  onToast(res.error || 'Could not archive asset.', 'error');
                                }
                              }}
                              style={{ padding: '4px 7px', borderRadius: 6, border: '1px solid #fecaca', background: '#fef2f2', color: '#b91c1c', cursor: 'pointer' }}
                            >
                              <Trash2 size={12} />
                            </button>
                          )}
                        </>
                      )}
                    </td>
                  </tr>
                  );
                })}
                </tbody>
              </table>
              </MobileTableView>
            </div>
            <StandardTablePagination
              currentPage={currentPage}
              totalRecords={totalRecords}
              pageSize={pageSize}
              onPageChange={onPageChange}
              onPageSizeChange={onPageSizeChange}
            />
          </div>
        )}
      </div>

      {/* Register / Edit Asset Modal */}
      {modalAsset && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <form onSubmit={handleSave} style={{ background: 'var(--spc-view-surface, #fff)', color: 'var(--spc-view-ink, #0f172a)', borderRadius: 14, width: '100%', maxWidth: 700, maxHeight: '90vh', overflowY: 'auto', padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>{modalAsset.id ? `Edit Asset — ${modalAsset.asset_tag}` : 'Register New Company Asset'}</h3>
              <button type="button" onClick={() => setModalAsset(null)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <div style={{ marginBottom: 12, padding: '6px 10px', borderRadius: 8, background: '#eef2ff', border: '1px solid #c7d2fe', color: '#3730a3', fontSize: 11, fontWeight: 600 }}>
              {formProfile.badge}
            </div>
            {!modalAsset.id && lastCreatedAsset?.asset_tag && (
              <div style={{ marginBottom: 10, padding: '7px 10px', borderRadius: 8, background: '#ecfdf5', border: '1px solid #86efac', color: '#166534', fontSize: 11, fontWeight: 700, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>Last Submitted ID: {lastCreatedAsset.asset_tag} ({lastCreatedAsset.asset_name})</span>
                <button type="button" onClick={() => onOpenQr(lastCreatedAsset)} style={{ padding: '2px 8px', borderRadius: 6, border: '1px solid #0f766e', background: '#fff', color: '#0f766e', fontSize: 10, fontWeight: 700, cursor: 'pointer' }}>QR Tag</button>
              </div>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, marginBottom: 12 }}>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Category</label>
                <CategorySearchPicker
                  categories={categoryOptions}
                  value={modalAsset.asset_category || ''}
                  canWrite={canWrite}
                  accentColor="#2563eb"
                  placeholder="Search asset category (e.g. Keyboard, Laptop)..."
                  onChange={(cat) => setModalAsset((p) => ({ ...p, asset_category: cat }))}
                  onCreateCategory={handleCreateCategory}
                />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>{formProfile.nameLabel}</label>
                <input required value={modalAsset.asset_name} onChange={(e) => setModalAsset((p) => ({ ...p, asset_name: e.target.value }))} placeholder={formProfile.namePlaceholder} style={inputStyle} />
              </div>
              {modalAsset.id && (() => {
                const expectedBranchPrefix = resolveExpectedBranchTagPrefix(modalAsset.branch_name, branches);
                const nextBranchPreviewTag = previewNextAssetTagForPrefix(assets, expectedBranchPrefix);
                const currentActualPrefix = extractAutoAstPrefix(modalAsset.asset_tag);
                const isPrefixMismatch = Boolean(expectedBranchPrefix && currentActualPrefix !== expectedBranchPrefix);
                const isAutoRegenerating = Boolean(modalAsset.regenerate_for_branch);
                return (
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, marginBottom: 2 }}>
                      <label style={{ fontSize: 11, fontWeight: 700 }}>Asset Tag</label>
                      {isPrefixMismatch && !isAutoRegenerating && (
                        <button
                          type="button"
                          onClick={() => setModalAsset((p) => ({ ...p, regenerate_for_branch: true, keep_existing_tag: false }))}
                          style={{ padding: '1px 7px', borderRadius: 5, border: '1px solid #2563eb', background: '#eff6ff', color: '#1d4ed8', fontSize: 10, fontWeight: 700, cursor: 'pointer' }}
                        >
                          Use {nextBranchPreviewTag}
                        </button>
                      )}
                    </div>
                    <input
                      value={isAutoRegenerating ? `Auto on Save: ${nextBranchPreviewTag}` : (modalAsset.asset_tag || '')}
                      readOnly={isAutoRegenerating}
                      onChange={(e) => setModalAsset((p) => ({ ...p, asset_tag: e.target.value.toUpperCase(), regenerate_for_branch: false, keep_existing_tag: true }))}
                      placeholder={`Auto for branch (${nextBranchPreviewTag})`}
                      style={{
                        ...inputStyle,
                        ...(isAutoRegenerating ? { background: '#ecfdf5', borderColor: '#10b981', color: '#065f46', fontWeight: 700 } : {}),
                      }}
                    />
                    {(isPrefixMismatch || isAutoRegenerating) && (
                      <label style={{ display: 'flex', alignItems: 'center', gap: 5, marginTop: 4, fontSize: 10, fontWeight: 700, color: isAutoRegenerating ? '#047857' : '#b45309', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={isAutoRegenerating}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setModalAsset((p) => ({
                              ...p,
                              regenerate_for_branch: checked,
                              keep_existing_tag: !checked,
                            }));
                          }}
                        />
                        {isAutoRegenerating
                          ? `Branch ke hisaab se new ID generate hogi (Old: ${modalAsset.initial_asset_tag || modalAsset.asset_tag})`
                          : `Tag branch se match nahi karta — new ID (${nextBranchPreviewTag}) generate karein?`}
                      </label>
                    )}
                  </div>
                );
              })()}
              {(formProfile.showBrand || Boolean(modalAsset.brand_model)) && (
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>{formProfile.brandLabel}</label>
                  <input value={modalAsset.brand_model || ''} onChange={(e) => setModalAsset((p) => ({ ...p, brand_model: e.target.value }))} placeholder={formProfile.brandPlaceholder} style={inputStyle} />
                </div>
              )}
              {(formProfile.showSerial || Boolean(modalAsset.serial_or_imei)) && (
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>{formProfile.serialLabel}</label>
                  <input value={modalAsset.serial_or_imei || ''} onChange={(e) => setModalAsset((p) => ({ ...p, serial_or_imei: e.target.value }))} placeholder={formProfile.serialPlaceholder} style={inputStyle} />
                </div>
              )}
              {(formProfile.showRegNo || Boolean(modalAsset.registration_no)) && (
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>{formProfile.regLabel}</label>
                  <input required={Boolean(formProfile.requireRegNo)} value={modalAsset.registration_no || ''} onChange={(e) => setModalAsset((p) => ({ ...p, registration_no: e.target.value.toUpperCase() }))} placeholder={formProfile.regPlaceholder} style={inputStyle} />
                </div>
              )}
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Branch</label>
                <ComplianceBranch
                  branches={branches}
                  value={modalAsset.branch_name}
                  onChange={(name) =>
                    setModalAsset((prev) => {
                      if (!prev.id) return { ...prev, branch_name: name };
                      const expectedNextPrefix = resolveExpectedBranchTagPrefix(name, branches);
                      const existingActualPrefix = extractAutoAstPrefix(prev.asset_tag);
                      const unchangedManualTag = String(prev.asset_tag || '').trim().toUpperCase() === String(prev.initial_asset_tag || '').trim().toUpperCase();
                      const autoSwitch = Boolean(expectedNextPrefix && existingActualPrefix !== expectedNextPrefix && unchangedManualTag);
                      return {
                        ...prev,
                        branch_name: name,
                        regenerate_for_branch: autoSwitch,
                        keep_existing_tag: !autoSwitch,
                      };
                    })
                  }
                />
              </div>
              {(formProfile.showLocation || Boolean(modalAsset.location_label)) && (
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>{formProfile.locationLabel}</label>
                  <input value={modalAsset.location_label || ''} onChange={(e) => setModalAsset((p) => ({ ...p, location_label: e.target.value }))} placeholder={formProfile.locationPlaceholder} style={inputStyle} />
                </div>
              )}
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Purchase / Activation Date</label>
                <input type="date" value={modalAsset.purchase_date || ''} onChange={(e) => setModalAsset((p) => ({ ...p, purchase_date: e.target.value }))} style={inputStyle} />
              </div>
              {(formProfile.showVendorInvoice || Boolean(modalAsset.vendor_name || modalAsset.invoice_number)) && (
                <>
                  <div>
                    <label style={{ fontSize: 11, fontWeight: 700 }}>{formProfile.vendorLabel}</label>
                    <input value={modalAsset.vendor_name || ''} onChange={(e) => setModalAsset((p) => ({ ...p, vendor_name: e.target.value }))} placeholder={formProfile.vendorPlaceholder} style={inputStyle} />
                  </div>
                  <div>
                    <label style={{ fontSize: 11, fontWeight: 700 }}>{formProfile.invoiceLabel}</label>
                    <input value={modalAsset.invoice_number || ''} onChange={(e) => setModalAsset((p) => ({ ...p, invoice_number: e.target.value }))} style={inputStyle} />
                  </div>
                </>
              )}
              {(formProfile.showCost || Number(modalAsset.purchase_cost || 0) > 0 || Number(modalAsset.current_value || 0) > 0) && (
                <>
                  <div>
                    <label style={{ fontSize: 11, fontWeight: 700 }}>{formProfile.costLabel}</label>
                    <input type="number" min="0" value={modalAsset.purchase_cost || 0} onChange={(e) => setModalAsset((p) => ({ ...p, purchase_cost: Number(e.target.value || 0), current_value: p.id ? p.current_value : Number(e.target.value || 0) }))} style={inputStyle} />
                  </div>
                  <div>
                    <label style={{ fontSize: 11, fontWeight: 700 }}>{formProfile.valueLabel}</label>
                    <input type="number" min="0" value={modalAsset.current_value ?? modalAsset.purchase_cost ?? 0} onChange={(e) => setModalAsset((p) => ({ ...p, current_value: Number(e.target.value || 0) }))} style={inputStyle} />
                  </div>
                </>
              )}
              {(formProfile.showWarranty || Boolean(modalAsset.warranty_expiry)) && (
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>{formProfile.warrantyLabel}</label>
                  <input type="date" value={modalAsset.warranty_expiry || ''} onChange={(e) => setModalAsset((p) => ({ ...p, warranty_expiry: e.target.value }))} style={inputStyle} />
                </div>
              )}
              {(formProfile.showInsurance || Boolean(modalAsset.insurance_expiry)) && (
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>{formProfile.insuranceLabel}</label>
                  <input type="date" value={modalAsset.insurance_expiry || ''} onChange={(e) => setModalAsset((p) => ({ ...p, insurance_expiry: e.target.value }))} style={inputStyle} />
                </div>
              )}
              {(formProfile.showService || Boolean(modalAsset.next_service_due)) && (
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>{formProfile.serviceLabel}</label>
                  <input type="date" value={modalAsset.next_service_due || ''} onChange={(e) => setModalAsset((p) => ({ ...p, next_service_due: e.target.value }))} style={inputStyle} />
                </div>
              )}
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Condition</label>
                <select value={modalAsset.condition_grade || 'GOOD'} onChange={(e) => setModalAsset((p) => ({ ...p, condition_grade: e.target.value }))} style={inputStyle}>
                  {['NEW', 'GOOD', 'FAIR', 'DAMAGED'].map((g) => <option key={g} value={g}>{g}</option>)}
                </select>
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Asset Status</label>
                <select
                  value={modalAsset.status || 'AVAILABLE'}
                  onChange={(e) => {
                    const nextSt = e.target.value;
                    const clearsAssignee = ['AVAILABLE', 'INACTIVE', 'HOLD', 'SAFE_CUSTODY', 'DEREGISTERED', 'RETIRED', 'LOST'].includes(nextSt);
                    setModalAsset((p) => (
                      clearsAssignee
                        ? { ...p, status: nextSt, assigned_user_id: null, assigned_email: '', assigned_emp_name: '', assigned_emp_code: '', assigned_department: '', assigned_at: '', accessories_json: [] }
                        : { ...p, status: nextSt }
                    ));
                  }}
                  style={inputStyle}
                >
                  {ASSET_STATUS_OPTIONS.filter((opt) => {
                    if (opt.value === 'ASSIGNED') {
                      return Boolean(modalAsset.assigned_user_id || modalAsset.assigned_emp_code || modalAsset.assigned_email || modalAsset.status === 'ASSIGNED');
                    }
                    if (opt.simOnly) {
                      return Boolean(formProfile.isSim || modalAsset.status === opt.value);
                    }
                    return true;
                  }).map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </div>
              <div style={{ gridColumn: '1 / -1', display: 'grid', gridTemplateColumns: Boolean(modalAsset.assigned_user_id || modalAsset.assigned_emp_code || modalAsset.assigned_email || modalAsset.assigned_emp_name) ? '1fr 190px' : '1fr', gap: 10, alignItems: 'end' }}>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>Assign to Employee by Emp ID / Name (Optional)</label>
                  <EmployeeSearchPicker
                    employees={employees}
                    userId={modalAsset.assigned_user_id || null}
                    empCode={modalAsset.assigned_emp_code || ''}
                    value={modalAsset.assigned_email || ''}
                    fallbackName={modalAsset.assigned_emp_name || ''}
                    emptyLabel="-- Keep Unassigned (In Company Pool) --"
                    placeholder="Type Emp ID, name, dept, or branch..."
                    onChange={(emp) => {
                      if (emp) {
                        setModalAsset((p) => ({
                          ...p,
                          assigned_user_id: emp.user_id || null,
                          assigned_email: emp.email || '',
                          assigned_emp_name: emp.emp_name,
                          assigned_emp_code: emp.emp_code || '',
                          assigned_department: emp.department || 'General',
                          assigned_at: p.assigned_at || getISTTodayISO(),
                          status: (p.status === 'AVAILABLE' || !p.status) ? 'ASSIGNED' : p.status,
                        }));
                      } else {
                        setModalAsset((p) => ({
                          ...p,
                          assigned_user_id: null,
                          assigned_email: '',
                          assigned_emp_name: '',
                          assigned_emp_code: '',
                          assigned_department: '',
                          assigned_at: '',
                          status: p.status === 'ASSIGNED' ? 'AVAILABLE' : p.status,
                          accessories_json: [],
                        }));
                      }
                    }}
                  />
                </div>
                {Boolean(modalAsset.assigned_user_id || modalAsset.assigned_emp_code || modalAsset.assigned_email || modalAsset.assigned_emp_name) && (
                  <div>
                    <label style={{ fontSize: 11, fontWeight: 700 }}>Issued / Handover Date</label>
                    <input
                      type="date"
                      value={toISTDateInput(modalAsset.assigned_at)}
                      onChange={(e) => setModalAsset((p) => ({ ...p, assigned_at: e.target.value }))}
                      style={inputStyle}
                    />
                  </div>
                )}
              </div>
              {Boolean(modalAsset.assigned_user_id || modalAsset.assigned_emp_code || modalAsset.assigned_email || modalAsset.assigned_emp_name) && (
                <div style={{ gridColumn: '1 / -1' }}>
                  <label style={{ fontSize: 11, fontWeight: 700, display: 'block', marginBottom: 4 }}>Accessories Handed Over</label>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {(() => {
                      const currentAcc = Array.isArray(modalAsset.accessories_json) ? modalAsset.accessories_json : [];
                      const { ordered, recommended } = getPrioritizedAccessories(modalAsset.asset_category);
                      return ordered.map((acc) => {
                        const checked = currentAcc.includes(acc);
                        const isRec = recommended.has(acc);
                        return (
                          <button
                            key={acc}
                            type="button"
                            onClick={() =>
                              setModalAsset((p) => {
                                const prev = Array.isArray(p.accessories_json) ? p.accessories_json : [];
                                return {
                                  ...p,
                                  accessories_json: prev.includes(acc) ? prev.filter((x) => x !== acc) : [...prev, acc],
                                };
                              })
                            }
                            style={{
                              padding: '4px 9px',
                              borderRadius: 99,
                              fontSize: 11,
                              fontWeight: checked || isRec ? 700 : 500,
                              border: checked ? '1px solid #0f766e' : isRec ? '1px dashed #4f46e5' : '1px solid #cbd5e1',
                              background: checked ? '#f0fdfa' : isRec ? '#eef2ff' : 'transparent',
                              color: checked ? '#0f766e' : isRec ? '#3730a3' : 'inherit',
                              cursor: 'pointer',
                            }}
                          >
                            {checked ? '✓ ' : '+ '}{acc}
                          </button>
                        );
                      });
                    })()}
                  </div>
                </div>
              )}
            </div>

            <div style={{ marginBottom: 12, padding: 10, borderRadius: 10, border: '1px solid var(--spc-view-border, #e2e8f0)', background: 'var(--spc-view-bg, #f8fafc)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
                <div>
                  <span style={{ fontSize: 12, fontWeight: 800 }}>Custom Fields (Extra Specs / Metadata)</span>
                  <span style={{ fontSize: 10, color: '#64748b', marginLeft: 6 }}>Add any extra field (e.g. RAM, Storage, PUK, Chassis No)</span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setModalAsset((p) => ({
                      ...p,
                      custom_fields_rows: [...(p.custom_fields_rows || []), { key: '', value: '' }],
                    }))
                  }
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 10px', borderRadius: 7, border: '1px solid #4f46e5', background: '#eef2ff', color: '#3730a3', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                >
                  <Plus size={12} /> Add Custom Field
                </button>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginBottom: (modalAsset.custom_fields_rows || []).length > 0 ? 8 : 0 }}>
                {getSuggestedCustomFieldKeys(modalAsset.asset_category).map((suggestedKey) => {
                  const alreadyAdded = (modalAsset.custom_fields_rows || []).some(
                    (r) => String(r.key || '').trim().toLowerCase() === suggestedKey.toLowerCase()
                  );
                  return (
                    <button
                      key={suggestedKey}
                      type="button"
                      disabled={alreadyAdded}
                      onClick={() =>
                        setModalAsset((p) => ({
                          ...p,
                          custom_fields_rows: [...(p.custom_fields_rows || []), { key: suggestedKey, value: '' }],
                        }))
                      }
                      style={{
                        padding: '2px 8px',
                        borderRadius: 99,
                        fontSize: 10,
                        fontWeight: 600,
                        border: alreadyAdded ? '1px solid #cbd5e1' : '1px dashed #6366f1',
                        background: alreadyAdded ? '#e2e8f0' : '#fff',
                        color: alreadyAdded ? '#64748b' : '#4338ca',
                        cursor: alreadyAdded ? 'default' : 'pointer',
                      }}
                    >
                      {alreadyAdded ? `✓ ${suggestedKey}` : `+ ${suggestedKey}`}
                    </button>
                  );
                })}
              </div>
              {(modalAsset.custom_fields_rows || []).length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {(modalAsset.custom_fields_rows || []).map((cfRow, cfIdx) => (
                    <div key={cfIdx} style={{ display: 'grid', gridTemplateColumns: '1fr 1.3fr auto', gap: 6, alignItems: 'center' }}>
                      <input
                        value={cfRow.key || ''}
                        onChange={(e) =>
                          setModalAsset((p) => {
                            const next = [...(p.custom_fields_rows || [])];
                            next[cfIdx] = { ...next[cfIdx], key: e.target.value };
                            return { ...p, custom_fields_rows: next };
                          })
                        }
                        placeholder="Field Name (e.g. RAM)"
                        style={inputStyle}
                      />
                      <input
                        value={cfRow.value || ''}
                        onChange={(e) =>
                          setModalAsset((p) => {
                            const next = [...(p.custom_fields_rows || [])];
                            next[cfIdx] = { ...next[cfIdx], value: e.target.value };
                            return { ...p, custom_fields_rows: next };
                          })
                        }
                        placeholder="Value (e.g. 16GB DDR5)"
                        style={inputStyle}
                      />
                      <button
                        type="button"
                        title="Remove Field"
                        onClick={() =>
                          setModalAsset((p) => ({
                            ...p,
                            custom_fields_rows: (p.custom_fields_rows || []).filter((_, i) => i !== cfIdx),
                          }))
                        }
                        style={{ padding: '6px 8px', borderRadius: 7, border: '1px solid #fecaca', background: '#fef2f2', color: '#b91c1c', cursor: 'pointer' }}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div style={{ marginBottom: 12 }}>
              <label style={{ fontSize: 11, fontWeight: 700 }}>Notes / Specs</label>
              <textarea rows={2} value={modalAsset.notes || ''} onChange={(e) => setModalAsset((p) => ({ ...p, notes: e.target.value }))} placeholder={formProfile.notesPlaceholder} style={inputStyle} />
            </div>

            <div style={{ marginBottom: 12, padding: 10, borderRadius: 8, border: '1px dashed var(--spc-view-border, #cbd5e1)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <span style={{ fontSize: 12 }}><strong>Purchase Invoice PDF:</strong> {modalAsset.invoice_doc_name || 'Not uploaded'}</span>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '6px 11px', borderRadius: 7, background: '#f1f5f9', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                <Upload size={13} /> {uploading ? 'Uploading...' : 'Upload Invoice'}
                <input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" style={{ display: 'none' }} onChange={(e) => handleUploadInvoice(e.target.files?.[0])} />
              </label>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" onClick={() => setModalAsset(null)} style={{ padding: '7px 14px', borderRadius: 8, border: '1px solid #cbd5e1', background: 'transparent', cursor: 'pointer', fontSize: 12 }}>Cancel</button>
              {!modalAsset.id && (
                <button
                  type="button"
                  disabled={saving || uploading}
                  onClick={handleSaveDraft}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '7px 14px', borderRadius: 8, border: '1px solid #d97706', background: '#fffbeb', color: '#92400e', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
                >
                  <FileText size={14} /> Save Draft
                </button>
              )}
              {!modalAsset.id && (
                <button
                  type="button"
                  disabled={saving || uploading || !String(modalAsset.asset_name || '').trim()}
                  onClick={() => saveAssetRecord(true)}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '7px 14px', borderRadius: 8, border: '1px solid #2563eb', background: '#eff6ff', color: '#1d4ed8', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
                >
                  <Plus size={14} /> {saving ? 'Saving...' : 'Save & Add Next'}
                </button>
              )}
              <button type="submit" disabled={saving || uploading} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '7px 16px', borderRadius: 8, border: 'none', background: '#2563eb', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                <Save size={14} /> {saving ? 'Saving...' : 'Save Asset'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Saved Asset Drafts Modal */}
      {draftsOpen && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 1050, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div style={{ background: 'var(--spc-view-surface, #fff)', color: 'var(--spc-view-ink, #0f172a)', borderRadius: 14, width: '100%', maxWidth: 580, maxHeight: '85vh', overflowY: 'auto', padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800 }}>Saved Asset Drafts ({drafts.length})</h3>
              <button type="button" onClick={() => setDraftsOpen(false)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            {drafts.length === 0 ? (
              <div style={{ padding: 24, textAlign: 'center', fontSize: 12, color: '#64748b' }}>
                No saved drafts yet. Click &quot;Save Draft&quot; inside the form anytime to continue later.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {drafts.map((d) => (
                  <div key={d._draftId} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 10, border: '1px solid var(--spc-view-border, #e2e8f0)', background: 'var(--spc-view-bg, #f8fafc)' }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 13 }}>{d._draftLabel || d.asset_name || 'Untitled Asset'}</div>
                      <div style={{ fontSize: 11, color: '#64748b' }}>
                        {d.asset_category || '—'} · {d.branch_name || 'Head Office'} · Saved {formatISTDateTime(d._savedAt)}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                      <button
                        type="button"
                        onClick={() => {
                          setModalAsset({
                            ...d,
                            custom_fields_rows: Array.isArray(d.custom_fields_rows)
                              ? d.custom_fields_rows
                              : customFieldsObjToRows(d.custom_fields_json),
                          });
                          setDraftsOpen(false);
                        }}
                        style={{ padding: '5px 11px', borderRadius: 7, border: 'none', background: '#2563eb', color: '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                      >
                        Resume
                      </button>
                      <button
                        type="button"
                        title="Delete Draft"
                        onClick={() => setDrafts(deleteComplianceDraft(tenantId, draftScope, d._draftId))}
                        style={{ padding: '5px 8px', borderRadius: 7, border: '1px solid #fecaca', background: '#fef2f2', color: '#b91c1c', cursor: 'pointer' }}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
