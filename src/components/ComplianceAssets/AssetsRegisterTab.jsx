'use client';
import styles from './ComplianceAssets.module.css';
import { MobileTableView, useComplianceView, ComplianceBranch, branchLabel } from './ComplianceRecordTiles';
import UniversalFilterBar, { UFB_SELECT_CLASS, UFB_BTN_CLASS } from '@/components/common/UniversalFilterBar';

import React, { useState, useMemo } from 'react';
import { Laptop, Plus, QrCode, Edit3, Upload, ExternalLink, X, Save, Download, History, FileText, Trash2 } from 'lucide-react';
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
import { ExportSplitButton, ImportActionButton, useDataPowers } from '@/components/common/TableDataActions';
import { downloadCsvRows } from '@/utils/excelTemplateBuilder';
import { crmConfirm } from '@/components/common/GlobalAlertDialog';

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

const inputClass =
  'px-3 py-2 rounded-xl border border-solid border-[var(--spc-view-border,#cbd5e1)] text-[13px] bg-[var(--spc-view-surface,#fff)] text-[var(--spc-view-text,#0f172a)] transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 placeholder:text-[var(--spc-view-muted,#94a3b8)]';
const fullInputClass = `w-full ${inputClass}`;

const statusPill = (st) => {
  const c = getAssetStatusMeta(st);
  return { background: c.bg, color: c.color };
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
  syncControls = null,
}) {
  const registerView = useComplianceView('register');
  const { canExport: canExportPower, canImport: canImportPower } = useDataPowers({
    canExportOverride: canExport,
    canImportOverride: canWrite && Boolean(onOpenImport),
  });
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

  const handleExportAssetsExcel = async () => {
    if (!canExportPower) return;
    const { exportCompanyAssetsExcel } = await import('./ComplianceAssetsExcelExport');
    await exportCompanyAssetsExcel({ assets: filtered });
    onToast(`Exported ${filtered.length} Asset row(s) to Excel.`, 'success');
  };

  const handleExportAssetsCsv = () => {
    if (!canExportPower) return;
    const todayIso = getISTTodayISO();
    const headers = [
      { header: 'Asset Tag', key: 'tag' },
      { header: 'Asset Name', key: 'name' },
      { header: 'Category', key: 'cat' },
      { header: 'Brand / Model', key: 'model' },
      { header: 'Serial / IMEI', key: 'serial' },
      { header: 'Vehicle Reg No', key: 'reg' },
      { header: 'Branch', key: 'branch' },
      { header: 'Location / Desk', key: 'loc' },
      { header: 'Purchase Date', key: 'pdate' },
      { header: 'Vendor', key: 'vendor' },
      { header: 'Invoice No', key: 'inv' },
      { header: 'Purchase Cost', key: 'cost' },
      { header: 'Current Value', key: 'val' },
      { header: 'Warranty Expiry', key: 'war' },
      { header: 'Insurance Expiry', key: 'ins' },
      { header: 'Next Service Due', key: 'svc' },
      { header: 'Condition', key: 'cond' },
      { header: 'Status', key: 'status' },
      { header: 'Assigned Emp ID', key: 'empCode' },
      { header: 'Assigned Employee', key: 'empName' },
      { header: 'Dept', key: 'dept' },
      { header: 'Issued Date', key: 'issuedAt' },
      { header: 'Accessories', key: 'acc' },
      { header: 'Acknowledged', key: 'ack' },
      { header: 'Custom Fields', key: 'customFields' },
      { header: 'Updated By', key: 'updBy' },
      { header: 'Updated At (IST)', key: 'updAt' },
      { header: 'Notes', key: 'notes' },
    ];
    const rows = (filtered || []).map((a) => ({
      tag: a.asset_tag || '',
      name: a.asset_name || '',
      cat: a.asset_category || '',
      model: a.brand_model || '',
      serial: a.serial_or_imei || '',
      reg: a.registration_no || '',
      branch: a.branch_name || 'Head Office',
      loc: a.location_label || '',
      pdate: a.purchase_date || '',
      vendor: a.vendor_name || '',
      inv: a.invoice_number || '',
      cost: Number(a.purchase_cost || 0),
      val: Number(a.current_value ?? a.purchase_cost ?? 0),
      war: a.warranty_expiry || '',
      ins: a.insurance_expiry || '',
      svc: a.next_service_due || '',
      cond: a.condition_grade || 'GOOD',
      status: a.status || 'AVAILABLE',
      empCode: a.assigned_emp_code || '',
      empName: a.assigned_emp_name || '',
      dept: a.assigned_department || '',
      issuedAt: a.assigned_at ? formatISTDateTime(a.assigned_at) : '',
      acc: Array.isArray(a.accessories_json) ? a.accessories_json.join(', ') : '',
      ack: a.acknowledged_at ? 'Yes' : a.status === 'ASSIGNED' ? 'Pending' : '—',
      customFields: a.custom_fields_json && typeof a.custom_fields_json === 'object'
        ? Object.entries(a.custom_fields_json).map(([k, v]) => `${k}: ${v}`).join('; ')
        : '',
      updBy: a.updated_by_name || a.created_by_name || '',
      updAt: formatISTDateTime(a.updated_at || a.created_at),
      notes: a.notes || '',
    }));
    downloadCsvRows({ filename: `Company-Assets-Register-${todayIso}.csv`, headers, rows });
    onToast(`Exported ${filtered.length} Asset row(s) to CSV.`, 'success');
  };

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
    <div className="flex flex-col gap-4">
      <div className={`${registerView.compact ? styles.listPanel : ''} bg-[var(--spc-view-surface,#fff)] border border-solid border-[var(--spc-view-border,#e2e8f0)] rounded-2xl p-3.5 md:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]`}>
        {lastCreatedAsset?.asset_tag && (
          <div className="mb-4 px-4 py-3 rounded-xl bg-emerald-50 border border-solid border-emerald-200 text-emerald-900 flex justify-between items-center flex-wrap gap-2.5 shadow-sm">
            <div className="text-xs">
              <strong>Asset Submitted!</strong> Generated Tag ID:{' '}
              <span className="font-extrabold text-[13px] bg-emerald-100 px-2.5 py-0.5 rounded-lg border border-solid border-emerald-300 font-mono">
                {lastCreatedAsset.asset_tag}
              </span>{' '}
              · {lastCreatedAsset.asset_name} ({branchLabel(lastCreatedAsset.branch_name, branches)})
            </div>
            <div className="flex gap-2 items-center">
              <button
                type="button"
                onClick={() => onOpenQr(lastCreatedAsset)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-solid border-teal-200 bg-white hover:bg-teal-50 text-teal-800 text-[11px] font-semibold cursor-pointer transition-colors"
              >
                <QrCode size={12} /> Print QR Tag
              </button>
              <button
                type="button"
                onClick={() => setLastCreatedAsset(null)}
                title="Dismiss"
                className="w-6 h-6 rounded-md inline-flex items-center justify-center bg-transparent hover:bg-emerald-100 border-0 text-emerald-800 cursor-pointer"
              >
                <X size={14} />
              </button>
            </div>
          </div>
        )}
        {/* Bar 1: Title + Count + Sync + Actions + View Toggle + Primary CTA */}
        <div className={`${registerView.compact ? styles.pageHeading : ''} pb-2 mb-2 border-0 border-b border-solid border-line flex items-center justify-between gap-2 flex-wrap`}>
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-6 h-6 rounded-md bg-blue-50 text-blue-600 inline-flex items-center justify-center shrink-0">
              <Laptop size={13} />
            </span>
            <span className="text-[13px] font-bold text-[var(--spc-view-text,#0f172a)] whitespace-nowrap">
              Company Assets
            </span>
            <span className="px-2 py-0.5 rounded-md border border-solid border-line bg-raised text-[11.5px] font-semibold text-ink tabular-nums whitespace-nowrap">
              {filtered.length}
            </span>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap ml-auto">
            {syncControls}
            <div className="hidden md:inline-flex items-center gap-1.5">
              <ExportSplitButton
                size="xs"
                label="Export"
                allowExport={canExport}
                filteredCount={filtered.length}
                totalCount={assets.length}
                onExportExcel={handleExportAssetsExcel}
                onExportCsv={handleExportAssetsCsv}
              />
              <ImportActionButton
                size="xs"
                allowImport={canWrite && Boolean(onOpenImport)}
                label="Import"
                onClick={onOpenImport}
              />
              {canWrite && (
                <button
                  type="button"
                  onClick={() => setDraftsOpen(true)}
                  className={`h-8 inline-flex items-center gap-1.5 px-2.5 rounded-lg border border-solid text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                    drafts.length > 0
                      ? 'border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800'
                      : 'border-line bg-surface hover:bg-raised text-ink'
                  }`}
                >
                  <FileText size={13} /> Drafts ({drafts.length})
                </button>
              )}
              {registerView.toggle}
            </div>
            {canWrite && (
              <button
                type="button"
                onClick={openNew}
                className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg border-0 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer shadow-sm transition-colors whitespace-nowrap"
              >
                <Plus size={13} />
                <span className="hidden md:inline">Register Asset</span>
                <span className="md:hidden">Add</span>
              </button>
            )}
          </div>
        </div>
        <UniversalFilterBar
          variant="embedded"
          className="mb-2"
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder={registerView.compact ? 'Search assets' : 'Search tag, serial, assignee...'}
          searchAriaLabel="Search company assets"
          filterSheetTitle="Asset Filters"
          moreMenuTitle="Asset Actions"
          activeFilterCount={
            (categoryFilter !== 'ALL' ? 1 : 0) +
            (statusFilter !== 'ALL' ? 1 : 0) +
            (sortBy !== 'tag_desc' ? 1 : 0)
          }
          onReset={() => { setSearch(''); setCategoryFilter('ALL'); setStatusFilter('ALL'); setSortBy('tag_desc'); }}
          filters={
            <>
              <select aria-label="Asset category" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className={UFB_SELECT_CLASS}>
                <option value="ALL">All Categories</option>
                {categoryOptions.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <select aria-label="Asset status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={UFB_SELECT_CLASS}>
                <option value="ALL">All Statuses</option>
                {exitAlertByAssetId.size > 0 && (
                  <option value="EXIT_CLEARANCE">Exit Recovery Due ({exitAlertByAssetId.size})</option>
                )}
                {ASSET_STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
              <select aria-label="Sort assets" value={sortBy} onChange={(e) => setSortBy(e.target.value)} title="Sort Assets" className={UFB_SELECT_CLASS}>
                <option value="tag_desc">Asset Tag ↓</option>
                <option value="updated_desc">Recently Updated ↓</option>
              </select>
            </>
          }
          mobileMoreItems={[
            ...(canExportPower ? [{
              key: 'export_excel',
              label: 'Export Excel',
              icon: Download,
              onClick: handleExportAssetsExcel
            }] : []),
            ...(canImportPower ? [{
              key: 'import_excel',
              label: 'Import Excel',
              icon: Upload,
              onClick: onOpenImport
            }] : []),
            ...(canWrite ? [{
              key: 'drafts',
              label: 'Saved Drafts',
              icon: FileText,
              badge: drafts.length,
              onClick: () => setDraftsOpen(true)
            }] : [])
          ]}
        />

        {filtered.length === 0 ? (
          <div className="p-6 text-center rounded-xl border border-dashed border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-raised,#f8fafc)]/50 text-[var(--spc-view-muted,#64748b)] text-xs">
            No company assets registered yet.
          </div>
        ) : (
          <div className={`${registerView.compact ? styles.listFrame : ''} border border-solid border-[var(--spc-view-border,#e2e8f0)] rounded-xl overflow-hidden`}>
            <div className={registerView.props.view === 'tiles' ? 'overflow-visible' : 'overflow-auto max-h-[calc(100vh-235px)] min-h-[180px]'}>
              <MobileTableView {...registerView.props}
                cards={registerView.compact && pagedAssets.map(a => ({
                  title: a.asset_name || a.asset_category,
                  subtitle: [a.asset_tag, a.asset_category, a.brand_model].filter(Boolean).join(' · '),
                  meta: a.assigned_emp_name ? formatHolderDashId(a.assigned_emp_name, a.assigned_emp_code) : 'Company pool',
                  value: exitAlertByAssetId.has(a.id) ? 'Recovery due' : a.assigned_emp_name && !a.acknowledged_at ? 'Ack pending' : null,
                }))}
              >
              <table data-column-resize-managed="true" className="table-fixed w-full border-collapse text-xs" style={{ minWidth: totalTableMinWidth }}>
                <thead>
                  <tr className="bg-[var(--spc-view-raised,#f8fafc)] text-left text-[11px] font-semibold uppercase tracking-wider text-[var(--spc-view-muted,#64748b)]">
                    <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: colWidths.tag_name, minWidth: ASSET_MIN_WIDTHS.tag_name }}>
                      Asset Tag &amp; Name
                      <ColumnResizer colKey="tag_name" isResizing={resizingCol === 'tag_name'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: colWidths.serial, minWidth: ASSET_MIN_WIDTHS.serial }}>
                      Serial / IMEI / Reg
                      <ColumnResizer colKey="serial" isResizing={resizingCol === 'serial'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: colWidths.branch, minWidth: ASSET_MIN_WIDTHS.branch }}>
                      Branch
                      <ColumnResizer colKey="branch" isResizing={resizingCol === 'branch'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5 text-right" style={{ ...STICKY_TH_BASE_STYLE, width: colWidths.cost, minWidth: ASSET_MIN_WIDTHS.cost }}>
                      Cost / Value
                      <ColumnResizer colKey="cost" isResizing={resizingCol === 'cost'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: colWidths.warranty, minWidth: ASSET_MIN_WIDTHS.warranty }}>
                      Warranty / Due
                      <ColumnResizer colKey="warranty" isResizing={resizingCol === 'warranty'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: colWidths.holder, minWidth: ASSET_MIN_WIDTHS.holder }}>
                      Current Holder
                      <ColumnResizer colKey="holder" isResizing={resizingCol === 'holder'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: colWidths.updated, minWidth: ASSET_MIN_WIDTHS.updated }}>
                      Updated By &amp; Time (IST)
                      <ColumnResizer colKey="updated" isResizing={resizingCol === 'updated'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5 text-center" style={{ ...STICKY_TH_BASE_STYLE, width: colWidths.status, minWidth: ASSET_MIN_WIDTHS.status }}>
                      Status
                      <ColumnResizer colKey="status" isResizing={resizingCol === 'status'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5 text-right" style={{ ...STICKY_TH_BASE_STYLE, minWidth: ASSET_MIN_WIDTHS.actions }}>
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
                  <tr key={a.id} className="border-0 border-b border-solid border-[var(--spc-view-border,#f1f5f9)] hover:bg-[var(--spc-view-info-bg,#f8fafc)] transition-colors">
                    <td data-detail="Asset details" data-wide="true" className="px-3 py-2.5">
                      <div className="font-bold text-indigo-600 font-mono text-xs">{a.asset_tag} <span className="font-sans text-[var(--spc-view-text,#0f172a)] font-semibold">· {a.asset_name}</span></div>
                      <div className="text-[11px] text-[var(--spc-view-muted,#64748b)] mt-0.5">{a.asset_category} · {a.brand_model || '—'}</div>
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
                          className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-solid border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 text-[10px] font-semibold cursor-pointer transition-colors"
                        >
                          Branch ID Mismatch ({actualPrefix.replace(/-AST-$/, '')} ≠ {expectedPrefix.replace(/-AST-$/, '')}) · Fix ID
                        </button>
                      )}
                      {a.custom_fields_json && Object.keys(a.custom_fields_json).length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1.5">
                          {Object.entries(a.custom_fields_json).slice(0, 3).map(([ck, cv]) => (
                            <span key={ck} className="text-[10px] px-1.5 py-0.5 rounded-md bg-[var(--spc-view-raised,#f1f5f9)] border border-solid border-[var(--spc-view-border,#e2e8f0)] text-[var(--spc-view-muted,#334155)]">
                              <strong>{ck}:</strong> {cv}
                            </span>
                          ))}
                          {Object.keys(a.custom_fields_json).length > 3 && (
                            <span
                              title={Object.entries(a.custom_fields_json).map(([k, v]) => `${k}: ${v}`).join('\n')}
                              className="text-[10px] px-1.5 py-0.5 rounded-md bg-indigo-50 text-indigo-700 font-semibold"
                            >
                              +{Object.keys(a.custom_fields_json).length - 3} more
                            </span>
                          )}
                        </div>
                      )}
                    </td>
                    <td data-detail="Serial / IMEI / registration" className="px-3 py-2.5 text-[11px] font-mono text-[var(--spc-view-muted,#475569)]">{a.serial_or_imei || a.registration_no || '—'}</td>
                    <td data-detail="Branch" className="px-3 py-2.5 font-medium">{branchLabel(a.branch_name, branches)}</td>
                    <td data-detail="Cost / value" className="px-3 py-2.5 text-right tabular-nums">
                      <div className="font-semibold text-[var(--spc-view-text,#0f172a)]">{formatINR(a.purchase_cost)}</div>
                      {Number(a.current_value ?? a.purchase_cost ?? 0) !== Number(a.purchase_cost || 0) && (
                        <div className="text-[10px] text-[var(--spc-view-muted,#64748b)]">Val: {formatINR(a.current_value)}</div>
                      )}
                    </td>
                    <td data-detail="Warranty / due" className="px-3 py-2.5 text-[11px] tabular-nums">
                      {!hasAnyDate ? (
                        <span className="text-[var(--spc-view-muted,#94a3b8)]">—</span>
                      ) : (
                        <>
                          {(catProf.showWarranty || a.warranty_expiry) && a.warranty_expiry && (
                            <div>Warr: {formatISTDate(a.warranty_expiry)}</div>
                          )}
                          {a.insurance_expiry && <div className="text-indigo-600">Ins: {formatISTDate(a.insurance_expiry)}</div>}
                          {a.next_service_due && (
                            <div className="text-amber-700">
                              {a.asset_category === 'Corporate SIM Card' ? 'Plan Due' : 'Svc'}: {formatISTDate(a.next_service_due)}
                            </div>
                          )}
                        </>
                      )}
                    </td>
                    <td data-detail="Custody" className="px-3 py-2.5">
                      {a.assigned_emp_name ? (
                        <div>
                          <div className="font-semibold text-[var(--spc-view-text,#0f172a)] flex items-center gap-1.5 flex-wrap">
                            <span>{formatHolderDashId(a.assigned_emp_name, a.assigned_emp_code)}</span>
                            {exitAlertByAssetId.get(a.id) && (
                              <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-red-600 text-white">
                                Recovery Due · {exitAlertByAssetId.get(a.id)?.emp_status || 'Inactive'}
                              </span>
                            )}
                          </div>
                          {a.assigned_at && (
                            <div className="text-[10px] text-[var(--spc-view-muted,#475569)] mt-0.5 tabular-nums">
                              Issued: {formatISTDate(a.assigned_at)}
                            </div>
                          )}
                          <div className={`text-[10px] font-medium ${a.acknowledged_at ? 'text-emerald-700' : 'text-amber-700'}`}>
                            {a.acknowledged_at ? `Acknowledged (${formatISTDate(a.acknowledged_at)})` : 'Ack Pending'}
                          </div>
                        </div>
                      ) : (
                        <span className="text-[var(--spc-view-muted,#64748b)]">Company Pool</span>
                      )}
                    </td>
                    <td data-detail="Updated (IST)" className="px-3 py-2.5 text-[11px]">
                      <div className="font-semibold text-[var(--spc-view-text,#0f172a)]">{a.updated_by_name || a.created_by_name || 'Admin'}</div>
                      <div className="text-[10px] text-[var(--spc-view-muted,#64748b)] whitespace-nowrap tabular-nums">{formatISTDateTime(a.updated_at || a.created_at)}</div>
                    </td>
                    <td data-card-status="true" className="px-3 py-2.5 text-center">
                      <span className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap" style={statusPill(a.status)}>{getAssetStatusMeta(a.status).shortLabel}</span>
                    </td>
                    <td data-card-actions="true" className="px-3 py-2.5 text-right whitespace-nowrap">
                      {a.invoice_doc_path && (
                        <button type="button" onClick={() => handleOpenInvoice(a.invoice_doc_path)} title="View Purchase Invoice" className="px-2 py-1 rounded-lg border border-solid border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-surface,#fff)] hover:bg-[var(--spc-view-raised,#f8fafc)] text-[var(--spc-view-text,#0f172a)] cursor-pointer mr-1 transition-colors">
                          <ExternalLink size={12} />
                        </button>
                      )}
                      <button data-primary="true" type="button" onClick={() => onOpenQr(a)} title="Print QR Sticker & Handover Receipt" className="px-2 py-1 rounded-lg border border-solid border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-800 cursor-pointer mr-1 transition-colors">
                        <QrCode size={12} />{registerView.compact && 'Print QR'}
                      </button>
                      {onOpenHistory && (
                        <button type="button" onClick={() => onOpenHistory(a)} title="Assigned / Custody History (Kisko-Kisko Issue Hua)" className="px-2 py-1 rounded-lg border border-solid border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 cursor-pointer mr-1 transition-colors">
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
                            className={`px-2 py-1 rounded-lg border border-solid border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-surface,#fff)] hover:bg-[var(--spc-view-raised,#f8fafc)] text-[var(--spc-view-text,#0f172a)] cursor-pointer transition-colors ${a.status !== 'ASSIGNED' ? 'mr-1' : 'mr-0'}`}
                          >
                            <Edit3 size={12} />
                          </button>
                          {a.status !== 'ASSIGNED' && (
                            <button data-danger="true"
                              type="button"
                              title="Archive Asset"
                              onClick={async () => {
                                if (typeof window !== 'undefined' && !(await crmConfirm(`Archive asset "${a.asset_tag} (${a.asset_name})"?`))) return;
                                const res = await archiveComplianceRecord({ entityType: 'company_assets', recordId: a.id, requestedTenantId: tenantId });
                                if (res.success) {
                                  onToast(`Archived asset ${a.asset_tag}.`, 'success');
                                  await onReload();
                                } else {
                                  onToast(res.error || 'Could not archive asset.', 'error');
                                }
                              }}
                              className="px-2 py-1 rounded-lg border border-solid border-red-200 bg-red-50 hover:bg-red-100 text-red-700 cursor-pointer transition-colors"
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
            <div className="border-0 border-t border-solid border-[var(--spc-view-border,#e2e8f0)] px-3 py-1">
              <StandardTablePagination
                currentPage={currentPage}
                totalRecords={totalRecords}
                pageSize={pageSize}
                onPageChange={onPageChange}
                onPageSizeChange={onPageSizeChange}
              />
            </div>
          </div>
        )}
      </div>

      {/* Register / Edit Asset Modal */}
      {modalAsset && (
        <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-[2px] z-[1000] flex items-center justify-center p-2.5 md:p-4">
          <form onSubmit={handleSave} className="bg-[var(--spc-view-surface,#fff)] text-[var(--spc-view-text,#0f172a)] border border-solid border-[var(--spc-view-border,#e2e8f0)] rounded-2xl shadow-2xl w-full max-w-[740px] max-h-[90vh] overflow-y-auto p-4 md:p-6">
            <div className="flex justify-between items-center pb-3.5 mb-3.5 border-0 border-b border-solid border-[var(--spc-view-border,#e2e8f0)]">
              <h3 className="m-0 text-base font-extrabold tracking-tight">{modalAsset.id ? `Edit Asset — ${modalAsset.asset_tag}` : 'Register New Company Asset'}</h3>
              <button type="button" onClick={() => setModalAsset(null)} className="w-8 h-8 rounded-lg inline-flex items-center justify-center bg-transparent hover:bg-[var(--spc-view-raised,#f1f5f9)] text-[var(--spc-view-muted,#64748b)] border-0 cursor-pointer"><X size={18} /></button>
            </div>
            <div className="mb-3.5 px-3 py-2 rounded-xl bg-indigo-50/80 border border-solid border-indigo-200 text-indigo-800 text-xs font-semibold">
              {formProfile.badge}
            </div>
            {!modalAsset.id && lastCreatedAsset?.asset_tag && (
              <div className="mb-3.5 px-3 py-2 rounded-xl bg-emerald-50 border border-solid border-emerald-200 text-emerald-800 text-xs font-semibold flex justify-between items-center">
                <span>Last Submitted ID: <strong>{lastCreatedAsset.asset_tag}</strong> ({lastCreatedAsset.asset_name})</span>
                <button type="button" onClick={() => onOpenQr(lastCreatedAsset)} className="px-2.5 py-1 rounded-lg border border-solid border-teal-200 bg-white hover:bg-teal-50 text-teal-800 text-[11px] font-semibold cursor-pointer">QR Tag</button>
              </div>
            )}
            <div className="grid grid-cols-[repeat(auto-fit,minmax(190px,1fr))] gap-3.5 mb-4">
              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Category</label>
                <CategorySearchPicker
                  categories={categoryOptions}
                  value={modalAsset.asset_category || ''}
                  canWrite={canWrite}
                  accentColor="#4f46e5"
                  placeholder="Search asset category (e.g. Keyboard, Laptop)..."
                  onChange={(cat) => setModalAsset((p) => ({ ...p, asset_category: cat }))}
                  onCreateCategory={handleCreateCategory}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">{formProfile.nameLabel}</label>
                <input required value={modalAsset.asset_name} onChange={(e) => setModalAsset((p) => ({ ...p, asset_name: e.target.value }))} placeholder={formProfile.namePlaceholder} className={fullInputClass} />
              </div>
              {modalAsset.id && (() => {
                const expectedBranchPrefix = resolveExpectedBranchTagPrefix(modalAsset.branch_name, branches);
                const nextBranchPreviewTag = previewNextAssetTagForPrefix(assets, expectedBranchPrefix);
                const currentActualPrefix = extractAutoAstPrefix(modalAsset.asset_tag);
                const isPrefixMismatch = Boolean(expectedBranchPrefix && currentActualPrefix !== expectedBranchPrefix);
                const isAutoRegenerating = Boolean(modalAsset.regenerate_for_branch);
                return (
                  <div>
                    <div className="flex justify-between items-center gap-1.5 mb-1">
                      <label className="text-[11px] font-semibold text-[var(--spc-view-muted,#475569)]">Asset Tag</label>
                      {isPrefixMismatch && !isAutoRegenerating && (
                        <button
                          type="button"
                          onClick={() => setModalAsset((p) => ({ ...p, regenerate_for_branch: true, keep_existing_tag: false }))}
                          className="px-2 py-0.5 rounded-md border border-solid border-indigo-200 bg-indigo-50 text-indigo-700 text-[10px] font-bold cursor-pointer"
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
                      className={`${fullInputClass} ${isAutoRegenerating ? 'bg-emerald-50 border-emerald-500 text-emerald-800 font-bold' : ''}`}
                    />
                    {(isPrefixMismatch || isAutoRegenerating) && (
                      <label className={`flex items-center gap-1.5 mt-1 text-[10px] font-semibold cursor-pointer ${isAutoRegenerating ? 'text-emerald-700' : 'text-amber-700'}`}>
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
                  <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">{formProfile.brandLabel}</label>
                  <input value={modalAsset.brand_model || ''} onChange={(e) => setModalAsset((p) => ({ ...p, brand_model: e.target.value }))} placeholder={formProfile.brandPlaceholder} className={fullInputClass} />
                </div>
              )}
              {(formProfile.showSerial || Boolean(modalAsset.serial_or_imei)) && (
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">{formProfile.serialLabel}</label>
                  <input value={modalAsset.serial_or_imei || ''} onChange={(e) => setModalAsset((p) => ({ ...p, serial_or_imei: e.target.value }))} placeholder={formProfile.serialPlaceholder} className={fullInputClass} />
                </div>
              )}
              {(formProfile.showRegNo || Boolean(modalAsset.registration_no)) && (
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">{formProfile.regLabel}</label>
                  <input required={Boolean(formProfile.requireRegNo)} value={modalAsset.registration_no || ''} onChange={(e) => setModalAsset((p) => ({ ...p, registration_no: e.target.value.toUpperCase() }))} placeholder={formProfile.regPlaceholder} className={fullInputClass} />
                </div>
              )}
              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Branch</label>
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
                  <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">{formProfile.locationLabel}</label>
                  <input value={modalAsset.location_label || ''} onChange={(e) => setModalAsset((p) => ({ ...p, location_label: e.target.value }))} placeholder={formProfile.locationPlaceholder} className={fullInputClass} />
                </div>
              )}
              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Purchase / Activation Date</label>
                <input type="date" value={modalAsset.purchase_date || ''} onChange={(e) => setModalAsset((p) => ({ ...p, purchase_date: e.target.value }))} className={fullInputClass} />
              </div>
              {(formProfile.showVendorInvoice || Boolean(modalAsset.vendor_name || modalAsset.invoice_number)) && (
                <>
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">{formProfile.vendorLabel}</label>
                    <input value={modalAsset.vendor_name || ''} onChange={(e) => setModalAsset((p) => ({ ...p, vendor_name: e.target.value }))} placeholder={formProfile.vendorPlaceholder} className={fullInputClass} />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">{formProfile.invoiceLabel}</label>
                    <input value={modalAsset.invoice_number || ''} onChange={(e) => setModalAsset((p) => ({ ...p, invoice_number: e.target.value }))} className={fullInputClass} />
                  </div>
                </>
              )}
              {(formProfile.showCost || Number(modalAsset.purchase_cost || 0) > 0 || Number(modalAsset.current_value || 0) > 0) && (
                <>
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">{formProfile.costLabel}</label>
                    <input type="number" min="0" value={modalAsset.purchase_cost || 0} onChange={(e) => setModalAsset((p) => ({ ...p, purchase_cost: Number(e.target.value || 0), current_value: p.id ? p.current_value : Number(e.target.value || 0) }))} className={fullInputClass} />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">{formProfile.valueLabel}</label>
                    <input type="number" min="0" value={modalAsset.current_value ?? modalAsset.purchase_cost ?? 0} onChange={(e) => setModalAsset((p) => ({ ...p, current_value: Number(e.target.value || 0) }))} className={fullInputClass} />
                  </div>
                </>
              )}
              {(formProfile.showWarranty || Boolean(modalAsset.warranty_expiry)) && (
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">{formProfile.warrantyLabel}</label>
                  <input type="date" value={modalAsset.warranty_expiry || ''} onChange={(e) => setModalAsset((p) => ({ ...p, warranty_expiry: e.target.value }))} className={fullInputClass} />
                </div>
              )}
              {(formProfile.showInsurance || Boolean(modalAsset.insurance_expiry)) && (
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">{formProfile.insuranceLabel}</label>
                  <input type="date" value={modalAsset.insurance_expiry || ''} onChange={(e) => setModalAsset((p) => ({ ...p, insurance_expiry: e.target.value }))} className={fullInputClass} />
                </div>
              )}
              {(formProfile.showService || Boolean(modalAsset.next_service_due)) && (
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">{formProfile.serviceLabel}</label>
                  <input type="date" value={modalAsset.next_service_due || ''} onChange={(e) => setModalAsset((p) => ({ ...p, next_service_due: e.target.value }))} className={fullInputClass} />
                </div>
              )}
              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Condition</label>
                <select value={modalAsset.condition_grade || 'GOOD'} onChange={(e) => setModalAsset((p) => ({ ...p, condition_grade: e.target.value }))} className={fullInputClass}>
                  {['NEW', 'GOOD', 'FAIR', 'DAMAGED'].map((g) => <option key={g} value={g}>{g}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Asset Status</label>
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
                  className={fullInputClass}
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
              <div className={`col-span-full grid gap-3 items-end ${Boolean(modalAsset.assigned_user_id || modalAsset.assigned_emp_code || modalAsset.assigned_email || modalAsset.assigned_emp_name) ? 'grid-cols-1 md:grid-cols-[1fr_195px]' : 'grid-cols-1'}`}>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Assign to Employee by Emp ID / Name (Optional)</label>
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
                    <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Issued / Handover Date</label>
                    <input
                      type="date"
                      value={toISTDateInput(modalAsset.assigned_at)}
                      onChange={(e) => setModalAsset((p) => ({ ...p, assigned_at: e.target.value }))}
                      className={fullInputClass}
                    />
                  </div>
                )}
              </div>
              {Boolean(modalAsset.assigned_user_id || modalAsset.assigned_emp_code || modalAsset.assigned_email || modalAsset.assigned_emp_name) && (
                <div className="col-span-full">
                  <label className="text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] block mb-1.5">Accessories Handed Over</label>
                  <div className="flex flex-wrap gap-1.5">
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
                            className={`px-2.5 py-1 rounded-full text-[11px] cursor-pointer transition-colors ${
                              checked
                                ? 'font-bold border border-solid border-teal-500 bg-teal-50 text-teal-800'
                                : isRec
                                  ? 'font-semibold border border-dashed border-indigo-400 bg-indigo-50 text-indigo-700'
                                  : 'font-medium border border-solid border-[var(--spc-view-border,#cbd5e1)] bg-transparent text-[var(--spc-view-text,#334155)] hover:bg-[var(--spc-view-raised,#f8fafc)]'
                            }`}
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

            <div className="mb-4 p-3.5 rounded-xl border border-solid border-[var(--spc-view-border,#e2e8f0)] bg-[var(--spc-view-raised,#f8fafc)]/70">
              <div className="flex justify-between items-center flex-wrap gap-2 mb-2.5">
                <div>
                  <span className="text-xs font-bold text-[var(--spc-view-text,#0f172a)]">Custom Fields (Extra Specs / Metadata)</span>
                  <span className="text-[11px] text-[var(--spc-view-muted,#64748b)] ml-2">Add any extra field (e.g. RAM, Storage, PUK, Chassis No)</span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setModalAsset((p) => ({
                      ...p,
                      custom_fields_rows: [...(p.custom_fields_rows || []), { key: '', value: '' }],
                    }))
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-solid border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-semibold cursor-pointer transition-colors"
                >
                  <Plus size={12} /> Add Custom Field
                </button>
              </div>
              <div className={`flex flex-wrap gap-1.5 ${(modalAsset.custom_fields_rows || []).length > 0 ? 'mb-2.5' : 'mb-0'}`}>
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
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-semibold transition-colors ${
                        alreadyAdded
                          ? 'border border-solid border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-raised,#e2e8f0)] text-[var(--spc-view-muted,#64748b)] cursor-default'
                          : 'border border-dashed border-indigo-300 bg-[var(--spc-view-surface,#fff)] hover:bg-indigo-50 text-indigo-700 cursor-pointer'
                      }`}
                    >
                      {alreadyAdded ? `✓ ${suggestedKey}` : `+ ${suggestedKey}`}
                    </button>
                  );
                })}
              </div>
              {(modalAsset.custom_fields_rows || []).length > 0 && (
                <div className="flex flex-col gap-2">
                  {(modalAsset.custom_fields_rows || []).map((cfRow, cfIdx) => (
                    <div key={cfIdx} className="grid grid-cols-1 sm:grid-cols-[1fr_1.3fr_auto] gap-2 items-center">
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
                        className={fullInputClass}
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
                        className={fullInputClass}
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
                        className="px-2.5 py-2 rounded-xl border border-solid border-red-200 bg-red-50 hover:bg-red-100 text-red-700 cursor-pointer transition-colors"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="mb-4">
              <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Notes / Specs</label>
              <textarea rows={2} value={modalAsset.notes || ''} onChange={(e) => setModalAsset((p) => ({ ...p, notes: e.target.value }))} placeholder={formProfile.notesPlaceholder} className={fullInputClass} />
            </div>

            <div className="mb-5 p-3 rounded-xl border border-dashed border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-raised,#f8fafc)]/60 flex justify-between items-center flex-wrap gap-2">
              <span className="text-xs"><strong>Purchase Invoice PDF:</strong> <span className="text-[var(--spc-view-muted,#64748b)]">{modalAsset.invoice_doc_name || 'Not uploaded'}</span></span>
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-solid border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-surface,#fff)] hover:bg-[var(--spc-view-raised,#f1f5f9)] text-xs font-semibold cursor-pointer transition-colors">
                <Upload size={13} /> {uploading ? 'Uploading...' : 'Upload Invoice'}
                <input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" className="hidden" onChange={(e) => handleUploadInvoice(e.target.files?.[0])} />
              </label>
            </div>

            <div className="flex justify-end gap-2.5 flex-wrap pt-3.5 border-0 border-t border-solid border-[var(--spc-view-border,#e2e8f0)]">
              <button type="button" onClick={() => setModalAsset(null)} className="px-4 py-2 rounded-xl border border-solid border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-surface,#fff)] hover:bg-[var(--spc-view-raised,#f8fafc)] text-[var(--spc-view-text,#0f172a)] cursor-pointer text-xs font-semibold">Cancel</button>
              {!modalAsset.id && (
                <button
                  type="button"
                  disabled={saving || uploading}
                  onClick={handleSaveDraft}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-solid border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-semibold cursor-pointer transition-colors"
                >
                  <FileText size={14} /> Save Draft
                </button>
              )}
              {!modalAsset.id && (
                <button
                  type="button"
                  disabled={saving || uploading || !String(modalAsset.asset_name || '').trim()}
                  onClick={() => saveAssetRecord(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-solid border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold cursor-pointer transition-colors disabled:opacity-50"
                >
                  <Plus size={14} /> {saving ? 'Saving...' : 'Save & Add Next'}
                </button>
              )}
              <button type="submit" disabled={saving || uploading} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border-0 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer shadow-sm transition-colors">
                <Save size={14} /> {saving ? 'Saving...' : 'Save Asset'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Saved Asset Drafts Modal */}
      {draftsOpen && (
        <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-[2px] z-[1050] flex items-center justify-center p-4">
          <div className="bg-[var(--spc-view-surface,#fff)] text-[var(--spc-view-text,#0f172a)] border border-solid border-[var(--spc-view-border,#e2e8f0)] rounded-2xl shadow-2xl w-full max-w-[600px] max-h-[85vh] overflow-y-auto p-6">
            <div className="flex justify-between items-center pb-3.5 mb-4 border-0 border-b border-solid border-[var(--spc-view-border,#e2e8f0)]">
              <h3 className="m-0 text-base font-extrabold tracking-tight">Saved Asset Drafts ({drafts.length})</h3>
              <button type="button" onClick={() => setDraftsOpen(false)} className="w-8 h-8 rounded-lg inline-flex items-center justify-center bg-transparent hover:bg-[var(--spc-view-raised,#f1f5f9)] text-[var(--spc-view-muted,#64748b)] border-0 cursor-pointer"><X size={18} /></button>
            </div>
            {drafts.length === 0 ? (
              <div className="p-8 text-center rounded-xl border border-dashed border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-raised,#f8fafc)]/50 text-xs text-[var(--spc-view-muted,#64748b)]">
                No saved drafts yet. Click &quot;Save Draft&quot; inside the form anytime to continue later.
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                {drafts.map((d) => (
                  <div key={d._draftId} className="flex justify-between items-center gap-3 px-3.5 py-3 rounded-xl border border-solid border-[var(--spc-view-border,#e2e8f0)] bg-[var(--spc-view-raised,#f8fafc)]">
                    <div>
                      <div className="font-semibold text-[13px]">{d._draftLabel || d.asset_name || 'Untitled Asset'}</div>
                      <div className="text-[11px] text-[var(--spc-view-muted,#64748b)] mt-0.5">
                        {d.asset_category || '—'} · {d.branch_name || 'Head Office'} · Saved {formatISTDateTime(d._savedAt)}
                      </div>
                    </div>
                    <div className="flex gap-1.5 shrink-0">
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
                        className="px-3 py-1.5 rounded-lg border-0 bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-semibold cursor-pointer transition-colors"
                      >
                        Resume
                      </button>
                      <button
                        type="button"
                        title="Delete Draft"
                        onClick={() => setDrafts(deleteComplianceDraft(tenantId, draftScope, d._draftId))}
                        className="px-2 py-1.5 rounded-lg border border-solid border-red-200 bg-red-50 hover:bg-red-100 text-red-700 cursor-pointer transition-colors"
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
