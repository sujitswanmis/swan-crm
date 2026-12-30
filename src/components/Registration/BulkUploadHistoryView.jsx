'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import UniversalFilterBar, { UFB_SELECT_CLASS } from '@/components/common/UniversalFilterBar';
import MobileTableView, { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import styles from '@/components/Sales/SalesWorkspace.module.css';
import SalesDataTable from '@/components/Sales/SalesDataTable';
import useTableColumnResize, { ColumnResizer } from '@/utils/tableColumnResize';
import { getImportBatches, getImportBatchDetails } from '@/app/actions/dataImport';
import { ExportSplitButton, useDataPowers } from '@/components/common/TableDataActions';
import { downloadExcelRows } from '@/utils/excelTemplateBuilder';
import {
  encryptLocalValue,
  decryptLocalValue,
  readSessionFastCache,
  writeSessionFastCache
} from '@/utils/localDbCrypto';
import {
  History,
  FileSpreadsheet,
  Eye,
  RefreshCw,
  ArrowLeft,
  Search,
  Download,
  X,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  User,
  Clock,
  FileText,
  Layers
} from 'lucide-react';

const CACHE_PREFIX = 'crm_bulk_upload_batches_v1:';
const IDB_NAME = 'crm_bulk_upload_history_db';
const IDB_STORE = 'snapshots';
const memoryCache = new Map();

const DEFAULT_WIDTHS = {
  seq: 56,
  batch_ref: 170,
  file_name: 240,
  uploader: 200,
  created_at: 185,
  total_records: 95,
  imported: 175,
  duplicates: 130,
  failed: 105,
  status: 145,
  actions: 130
};

const MIN_WIDTHS = {
  seq: 50,
  batch_ref: 120,
  file_name: 160,
  uploader: 140,
  created_at: 140,
  total_records: 80,
  imported: 130,
  duplicates: 100,
  failed: 85,
  status: 110,
  actions: 110
};

function getISTDateKey(dateInput = new Date()) {
  try {
    const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
    if (Number.isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(d);
  } catch {
    return '';
  }
}

function formatISTDateTime(dateInput) {
  if (!dateInput) return '—';
  try {
    const d = new Date(dateInput);
    if (Number.isNaN(d.getTime())) return String(dateInput);
    return `${d.toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    })} IST`;
  } catch {
    return String(dateInput);
  }
}

function shiftISTDateKey(istDateKey, deltaDays) {
  if (!istDateKey) return '';
  const base = new Date(`${istDateKey}T00:00:00+05:30`);
  if (Number.isNaN(base.getTime())) return '';
  base.setTime(base.getTime() + deltaDays * 86400000);
  return getISTDateKey(base);
}

function buildCompactBatch(row) {
  if (!row || typeof row !== 'object') return null;
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    batch_ref_code: row.batch_ref_code,
    import_module: row.import_module,
    created_at: row.created_at,
    total_records: Number(row.total_records || 0),
    successful_records: Number(row.successful_records || 0),
    failed_records: Number(row.failed_records || 0),
    status: row.status,
    display_status: row.display_status,
    imported_by: row.imported_by,
    file_name: row.file_name,
    file_size: Number(row.file_size || 0),
    file_size_label: row.file_size_label,
    file_type: row.file_type,
    uploader_name: row.uploader_name,
    uploader_email: row.uploader_email,
    uploader_role: row.uploader_role,
    our_company: row.our_company,
    uploaded_at_ist: row.uploaded_at_ist,
    drafts_count: Number(row.drafts_count || 0),
    registered_count: Number(row.registered_count || 0),
    duplicates_count: Number(row.duplicates_count || 0),
    already_in_report_count: Number(row.already_in_report_count || 0),
    potential_matches_count: Number(row.potential_matches_count || 0),
    default_data_status: row.default_data_status || '',
    first_lead_ref: row.first_lead_ref || '',
    last_lead_ref: row.last_lead_ref || ''
  };
}

function openHistoryDb() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(IDB_STORE)) {
          req.result.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export function getBulkUploadSnapshot(scopeKey = 'default') {
  if (memoryCache.has(scopeKey)) {
    return memoryCache.get(scopeKey);
  }
  if (typeof window !== 'undefined') {
    try {
      const raw = readSessionFastCache(`${CACHE_PREFIX}${scopeKey}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.rows)) {
          const snap = { rows: parsed.rows, cursor: parsed.cursor || null };
          memoryCache.set(scopeKey, snap);
          return snap;
        }
      }
    } catch {
      // Ignore storage read errors safely
    }
  }
  return { rows: [], cursor: null };
}

export async function readBulkUploadCache(scopeKey = 'default') {
  const fast = getBulkUploadSnapshot(scopeKey);
  const db = await openHistoryDb();
  if (!db) return fast;

  const raw = await new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(scopeKey);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => resolve(null);
      tx.onabort = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  if (raw === null || raw === undefined) return fast;
  const stored = await decryptLocalValue(raw, 'crm_bulk_upload_history');
  if (stored && Array.isArray(stored.rows) && stored.rows.length > 0) {
    const snap = { rows: stored.rows, cursor: stored.cursor || fast.cursor || null };
    memoryCache.set(scopeKey, snap);
    return snap;
  }
  return fast;
}

export async function mergeAndSaveBulkUploadCache(scopeKey = 'default', incomingRows = []) {
  const existing = getBulkUploadSnapshot(scopeKey);
  const map = new Map((existing.rows || []).map(r => [r.id, r]));
  let maxCursor = existing.cursor || null;

  for (const row of (incomingRows || [])) {
    if (!row || !row.id) continue;
    const prev = map.get(row.id) || {};
    map.set(row.id, { ...prev, ...row });
    if (row.created_at && (!maxCursor || String(row.created_at) > String(maxCursor))) {
      maxCursor = row.created_at;
    }
  }

  const merged = Array.from(map.values()).sort((a, b) =>
    String(b.created_at || '').localeCompare(String(a.created_at || ''))
  );
  const fullSnap = { rows: merged, cursor: maxCursor };
  memoryCache.set(scopeKey, fullSnap);

  if (typeof window !== 'undefined') {
    try {
      const compactSnap = {
        rows: merged.slice(0, 150).map(buildCompactBatch).filter(Boolean),
        cursor: maxCursor
      };
      writeSessionFastCache(`${CACHE_PREFIX}${scopeKey}`, compactSnap);
    } catch {
      // Ignore quota exceeded
    }
  }

  const encrypted = await encryptLocalValue(fullSnap, 'crm_bulk_upload_history');
  const db = await openHistoryDb();
  if (db && encrypted) {
    try {
      await new Promise((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(encrypted, scopeKey);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch {
      // Non-blocking IDB write
    }
  }

  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
    window.dispatchEvent(new CustomEvent('crm_bulk_upload_recorded', {
      detail: { scopeKey, count: merged.length }
    }));
  }

  return fullSnap;
}

function getStatusBadgeStyle(displayStatus) {
  const st = String(displayStatus || 'COMPLETED').toUpperCase();
  if (st === 'FAILED') {
    return {
      label: 'Failed',
      badgeClass: 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30'
    };
  }
  if (st === 'PARTIAL') {
    return {
      label: 'Partial',
      badgeClass: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
    };
  }
  if (st === 'DUPLICATES_SKIPPED') {
    return {
      label: 'All Duplicates',
      badgeClass: 'bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/30'
    };
  }
  return {
    label: 'Completed',
    badgeClass: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
  };
}

function escapeCsvField(val) {
  const str = String(val ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export default function BulkUploadHistoryView({
  userCompany = '',
  adminCompanyFilter = 'All',
  userId = '',
  userName = '',
  userRole = '',
  canViewAllUploads = false,
  initialSelectedBatchId = null,
  onClearSelectedBatch = null,
  onCountChange = null,
  onBackToForm = null
}) {
  const [viewMode, setViewMode] = useTableViewPreference('BulkUploadHistory-1');
  const { canExport } = useDataPowers({ userRole });
  const scopeKey = useMemo(
    () => `${userCompany || 'default'}:${adminCompanyFilter || 'All'}:${canViewAllUploads ? 'all' : (userId || userName || 'self')}`,
    [userCompany, adminCompanyFilter, canViewAllUploads, userId, userName]
  );

  const initialSnap = getBulkUploadSnapshot(scopeKey);
  const [batches, setBatches] = useState(initialSnap.rows || []);
  const cursorRef = useRef(initialSnap.cursor || null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [serverCanViewAll, setServerCanViewAll] = useState(canViewAllUploads);
  const [currentUserId, setCurrentUserId] = useState(userId || '');

  // Filters & Pagination (every filter change resets page to 1)
  const [search, setSearch] = useState('');
  const [scopeFilter, setScopeFilter] = useState('all'); // 'all' | 'my'
  const [uploaderFilter, setUploaderFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [datePeriod, setDatePeriod] = useState('all'); // 'all' | 'today' | '7d' | 'month' | 'custom'
  const [customFrom, setCustomFrom] = useState(() => getISTDateKey());
  const [customTo, setCustomTo] = useState(() => getISTDateKey());
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(() => {
    if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
      try {
        const s = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}');
        if (s.defaultPageSize) {
          return s.defaultPageSize === 'All' ? 100000 : (parseInt(s.defaultPageSize, 10) || 25);
        }
      } catch {}
    }
    return 25;
  });

  // Details Modal
  const [selectedBatch, setSelectedBatch] = useState(null);
  const [detailTab, setDetailTab] = useState('duplicates'); // 'duplicates' | 'errors' | 'mapping'
  const [loadingDetails, setLoadingDetails] = useState(false);

  const resizing = useTableColumnResize(
    'crm_registration_bulk_upload_history_widths_v1',
    DEFAULT_WIDTHS,
    MIN_WIDTHS
  );

  const syncBatches = useCallback(async (forceFull = false) => {
    setErrorMsg('');
    try {
      const cached = await readBulkUploadCache(scopeKey);
      setLoading(true);
      if (cached.rows.length > 0) {
        setBatches(cached.rows);
        cursorRef.current = cached.cursor || cursorRef.current;
      }

      const res = await getImportBatches({
        importModule: 'lead_registration',
        sinceCursor: forceFull ? null : cursorRef.current,
        userCompany
      });

      if (!res?.success) {
        throw new Error(res?.error || 'Could not load bulk upload history.');
      }

      if (typeof res.canViewAllUploads === 'boolean') {
        setServerCanViewAll(res.canViewAllUploads);
      }
      if (res.currentUserId) {
        setCurrentUserId(res.currentUserId);
      }

      const incoming = Array.isArray(res.batches) ? res.batches : [];
      if (incoming.length > 0 || forceFull) {
        const merged = await mergeAndSaveBulkUploadCache(scopeKey, incoming);
        setBatches(merged.rows);
        cursorRef.current = merged.cursor;
        if (typeof onCountChange === 'function') {
          onCountChange(merged.rows.length);
        }
      } else if (typeof onCountChange === 'function') {
        onCountChange(cached.rows.length);
      }
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to sync bulk upload history.');
    } finally {
      setLoading(false);
    }
  }, [scopeKey, userCompany, onCountChange]);

  useEffect(() => {
    const timer = setTimeout(() => {
      syncBatches(false);
    }, 0);
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
      return () => clearTimeout(timer);
    }

    const handleRefresh = () => syncBatches(false);
    const handleRecorded = () => {
      const snap = getBulkUploadSnapshot(scopeKey);
      if (snap.rows.length > 0) {
        setBatches(snap.rows);
        cursorRef.current = snap.cursor || cursorRef.current;
        if (typeof onCountChange === 'function') onCountChange(snap.rows.length);
      }
    };

    window.addEventListener('crm_leads_imported', handleRefresh);
    window.addEventListener('crm_trigger_delta_sync', handleRefresh);
    window.addEventListener('crm_bulk_upload_recorded', handleRecorded);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('crm_leads_imported', handleRefresh);
      window.removeEventListener('crm_trigger_delta_sync', handleRefresh);
      window.removeEventListener('crm_bulk_upload_recorded', handleRecorded);
    };
  }, [syncBatches, scopeKey, onCountChange]);

  const handleOpenBatchDetails = useCallback(async (batch) => {
    if (!batch) return;
    setSelectedBatch(batch);
    setDetailTab(
      (batch.duplicates_summary?.length || 0) > 0
        ? 'duplicates'
        : ((batch.errors_summary?.length || 0) > 0 ? 'errors' : 'mapping')
    );

    const hasArrays =
      Array.isArray(batch.duplicates_summary) &&
      Array.isArray(batch.errors_summary) &&
      batch.mapping &&
      Object.keys(batch.mapping).length > 0;

    if (!hasArrays && batch.id) {
      setLoadingDetails(true);
      try {
        const res = await getImportBatchDetails(batch.id, userCompany);
        if (res?.success && res.batch) {
          setSelectedBatch(res.batch);
          await mergeAndSaveBulkUploadCache(scopeKey, [res.batch]);
        }
      } catch {
        // Keep available summary if detail fetch fails
      } finally {
        setLoadingDetails(false);
      }
    }
  }, [scopeKey, userCompany]);

  useEffect(() => {
    if (!initialSelectedBatchId) return;
    const found = batches.find(b => b.id === initialSelectedBatchId);
    const timer = setTimeout(() => {
      handleOpenBatchDetails(found || { id: initialSelectedBatchId });
    }, 0);
    return () => clearTimeout(timer);
  }, [initialSelectedBatchId, batches, handleOpenBatchDetails]);

  const closeDetailsModal = () => {
    setSelectedBatch(null);
    if (typeof onClearSelectedBatch === 'function') {
      onClearSelectedBatch();
    }
  };

  const uniqueUploaders = useMemo(() => {
    const names = new Set();
    batches.forEach(b => {
      if (b.uploader_name) names.add(b.uploader_name);
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [batches]);

  const filteredBatches = useMemo(() => {
    const term = search.trim().toLowerCase();
    const todayIST = getISTDateKey();
    const sevenDaysAgoIST = shiftISTDateKey(todayIST, -6);
    const monthPrefixIST = todayIST.slice(0, 7);

    return batches.filter((b) => {
      if (scopeFilter === 'my') {
        const isMine =
          (currentUserId && b.imported_by === currentUserId) ||
          (userName && String(b.uploader_name || '').toLowerCase().includes(userName.toLowerCase()));
        if (!isMine) return false;
      }

      if (uploaderFilter !== 'all' && b.uploader_name !== uploaderFilter) {
        return false;
      }

      if (statusFilter !== 'all' && String(b.display_status || '').toUpperCase() !== statusFilter) {
        return false;
      }

      if (datePeriod !== 'all') {
        const rowDateIST = getISTDateKey(b.created_at);
        if (!rowDateIST) return false;
        if (datePeriod === 'today' && rowDateIST !== todayIST) return false;
        if (datePeriod === '7d' && (rowDateIST < sevenDaysAgoIST || rowDateIST > todayIST)) return false;
        if (datePeriod === 'month' && !rowDateIST.startsWith(monthPrefixIST)) return false;
        if (datePeriod === 'custom') {
          if (customFrom && rowDateIST < customFrom) return false;
          if (customTo && rowDateIST > customTo) return false;
        }
      }

      if (term) {
        const haystack = [
          b.batch_ref_code,
          b.file_name,
          b.uploader_name,
          b.uploader_email,
          b.our_company,
          b.first_lead_ref,
          b.last_lead_ref,
          ...(b.created_refs_sample || [])
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(term)) return false;
      }

      return true;
    });
  }, [
    batches,
    search,
    scopeFilter,
    uploaderFilter,
    statusFilter,
    datePeriod,
    customFrom,
    customTo,
    currentUserId,
    userName
  ]);

  const kpis = useMemo(() => {
    return filteredBatches.reduce(
      (acc, b) => {
        acc.files += 1;
        acc.totalRows += Number(b.total_records || 0);
        acc.imported += Number(b.successful_records || 0);
        acc.drafts += Number(b.drafts_count || 0);
        acc.registered += Number(b.registered_count || 0);
        acc.duplicates += Number(b.duplicates_count || 0);
        acc.failed += Number(b.failed_records || 0);
        return acc;
      },
      { files: 0, totalRows: 0, imported: 0, drafts: 0, registered: 0, duplicates: 0, failed: 0 }
    );
  }, [filteredBatches]);

  const effectivePageSize = pageSize === 100000 ? Math.max(1, filteredBatches.length) : Math.max(1, pageSize);
  const safePage = Math.min(page, Math.max(1, Math.ceil(filteredBatches.length / effectivePageSize)));
  const visibleBatches = filteredBatches.slice(
    (safePage - 1) * effectivePageSize,
    safePage * effectivePageSize
  );

  const handleExportBatchAuditCsv = (batch) => {
    if (!canExport || !batch) return;
    const lines = [];
    lines.push(['Bulk Upload Audit Summary'].map(escapeCsvField).join(','));
    lines.push(['Batch Reference', batch.batch_ref_code].map(escapeCsvField).join(','));
    lines.push(['File Name', batch.file_name].map(escapeCsvField).join(','));
    lines.push(['File Size', batch.file_size_label].map(escapeCsvField).join(','));
    lines.push(['Uploaded By', `${batch.uploader_name}${batch.uploader_email ? ` (${batch.uploader_email})` : ''}`].map(escapeCsvField).join(','));
    lines.push(['Uploaded At (IST)', formatISTDateTime(batch.created_at)].map(escapeCsvField).join(','));
    lines.push(['Status', batch.display_status].map(escapeCsvField).join(','));
    lines.push(['Total Rows in File', batch.total_records].map(escapeCsvField).join(','));
    lines.push(['Successfully Imported', batch.successful_records].map(escapeCsvField).join(','));
    lines.push(['Saved as Drafts', batch.drafts_count].map(escapeCsvField).join(','));
    lines.push(['Registered Leads', batch.registered_count].map(escapeCsvField).join(','));
    lines.push(['Duplicates Skipped', batch.duplicates_count].map(escapeCsvField).join(','));
    lines.push(['Failed Rows', batch.failed_records].map(escapeCsvField).join(','));
    if (batch.first_lead_ref) {
      lines.push(['Lead Ref ID Range', `${batch.first_lead_ref} to ${batch.last_lead_ref || batch.first_lead_ref}`].map(escapeCsvField).join(','));
    }

    lines.push('');
    lines.push(['Field Mapping'].map(escapeCsvField).join(','));
    lines.push(['CRM Field', 'Uploaded Column'].map(escapeCsvField).join(','));
    Object.entries(batch.mapping || {}).forEach(([crmField, csvHeader]) => {
      const displayField = crmField === 'city_name' || crmField === 'City' ? 'Location Name' : crmField;
      lines.push([displayField, csvHeader].map(escapeCsvField).join(','));
    });

    if ((batch.duplicates_summary || []).length > 0) {
      lines.push('');
      lines.push(['Duplicate / Skipped Rows'].map(escapeCsvField).join(','));
      lines.push(['Row #', 'Company / Name', 'Phone / GST', 'Type', 'Reason'].map(escapeCsvField).join(','));
      batch.duplicates_summary.forEach((d) => {
        lines.push([d.row, d.company || d.name, d.contact || d.gst || '', d.category || 'Duplicate', d.reason || ''].map(escapeCsvField).join(','));
      });
    }

    if ((batch.errors_summary || []).length > 0) {
      lines.push('');
      lines.push(['Failed Rows'].map(escapeCsvField).join(','));
      lines.push(['Row #', 'Company / Name', 'Phone', 'Error Reason'].map(escapeCsvField).join(','));
      batch.errors_summary.forEach((e) => {
        lines.push([e.row, e.company || e.name || '', e.phone || '', e.error || ''].map(escapeCsvField).join(','));
      });
    }

    const csvContent = '\uFEFF' + lines.join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Bulk_Upload_Audit_${batch.batch_ref_code || 'report'}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportBatchAuditExcel = async (batch) => {
    if (!canExport || !batch) return;
    const headers = ['Section', 'Field / Row #', 'Value / Name', 'Detail / Phone', 'Status / Reason'];
    const rows = [
      ['Summary', 'Batch Reference', batch.batch_ref_code || '', '', ''],
      ['Summary', 'File Name', batch.file_name || '', batch.file_size_label || '', ''],
      ['Summary', 'Uploaded By', batch.uploader_name || '', batch.uploader_email || '', ''],
      ['Summary', 'Uploaded At (IST)', formatISTDateTime(batch.created_at), '', ''],
      ['Summary', 'Status', batch.display_status || '', '', ''],
      ['Summary', 'Total Rows in File', batch.total_records ?? 0, '', ''],
      ['Summary', 'Successfully Imported', batch.successful_records ?? 0, '', ''],
      ['Summary', 'Saved as Drafts', batch.drafts_count ?? 0, '', ''],
      ['Summary', 'Registered Leads', batch.registered_count ?? 0, '', ''],
      ['Summary', 'Duplicates Skipped', batch.duplicates_count ?? 0, '', ''],
      ['Summary', 'Failed Rows', batch.failed_records ?? 0, '', '']
    ];
    if (batch.first_lead_ref) {
      rows.push(['Summary', 'Lead Ref ID Range', `${batch.first_lead_ref} to ${batch.last_lead_ref || batch.first_lead_ref}`, '', '']);
    }
    Object.entries(batch.mapping || {}).forEach(([crmField, csvHeader]) => {
      const displayField = crmField === 'city_name' || crmField === 'City' ? 'Location Name' : crmField;
      rows.push(['Field Mapping', displayField, csvHeader || '', '', '']);
    });
    (batch.duplicates_summary || []).forEach((d) => {
      rows.push(['Duplicate / Skipped', d.row ?? '', d.company || d.name || '', d.contact || d.gst || '', `${d.category || 'Duplicate'}${d.reason ? ` — ${d.reason}` : ''}`]);
    });
    (batch.errors_summary || []).forEach((e) => {
      rows.push(['Failed Row', e.row ?? '', e.company || e.name || '', e.phone || '', e.error || '']);
    });

    await downloadExcelRows({
      filename: `Bulk_Upload_Audit_${batch.batch_ref_code || 'report'}.xlsx`,
      sheetName: 'Batch Audit',
      headers,
      rows
    });
  };

  const columns = [
    ['seq', '#'],
    ['batch_ref', 'Batch Ref ID'],
    ['file_name', 'File Name'],
    ['uploader', 'Uploaded By'],
    ['created_at', 'Upload Date & Time (IST)'],
    ['total_records', 'Total Rows'],
    ['imported', 'Imported (Drafts / Reg)'],
    ['duplicates', 'Duplicates Skipped'],
    ['failed', 'Failed / Errors'],
    ['status', 'Status'],
    ['actions', 'Action']
  ];

  const totalTableWidth = columns.reduce((sum, [key]) => sum + (resizing.colWidths[key] || DEFAULT_WIDTHS[key]), 0);

  return (
    <div className="flex flex-col min-w-0 gap-2">
      {/* Bar 1: Ultra-compact single-line KPI + Action Bar (matched to Complaint Management) */}
      <div className="crm-saas-card px-2.5 py-1.5 flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center flex-wrap gap-2 min-w-0">
          <div className="hidden md:flex items-center gap-1.5 shrink-0">
            <div className="w-6 h-6 rounded-md bg-accent/12 border border-solid border-accent/25 text-accent flex items-center justify-center shrink-0">
              <History size={13} />
            </div>
            <span className="text-[13px] font-bold text-ink whitespace-nowrap">Upload History</span>
          </div>

          <div className="md:pl-2 md:border-0 md:border-l md:border-solid md:border-line flex items-center flex-nowrap overflow-x-auto no-scrollbar max-w-full md:flex-wrap gap-1.5 text-[12px] md:text-[11.5px] tabular-nums w-full md:w-auto">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-raised border border-solid border-line text-muted font-semibold whitespace-nowrap shrink-0">
              Files: <strong className="text-ink tabular-nums">{kpis.files.toLocaleString()}</strong>
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/10 border border-solid border-sky-500/25 text-sky-700 dark:text-sky-300 font-semibold whitespace-nowrap shrink-0">
              Rows: <strong className="tabular-nums">{kpis.totalRows.toLocaleString()}</strong>
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 border border-solid border-emerald-500/25 text-emerald-700 dark:text-emerald-300 font-semibold whitespace-nowrap shrink-0" title={`Drafts: ${kpis.drafts} | Registered: ${kpis.registered}`}>
              Imported: <strong className="tabular-nums">{kpis.imported.toLocaleString()}</strong>
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/10 border border-solid border-amber-500/25 text-amber-700 dark:text-amber-300 font-semibold whitespace-nowrap shrink-0" title={`Duplicates: ${kpis.duplicates} | Failed: ${kpis.failed}`}>
              Dup/Err: <strong className="tabular-nums">{(kpis.duplicates + kpis.failed).toLocaleString()}</strong>
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0 md:ml-auto">
          <button
            type="button"
            onClick={() => syncBatches(true)}
            disabled={loading}
            className={`px-2.5 py-1 bg-surface border border-solid border-line rounded-lg text-ink hover:bg-raised inline-flex items-center gap-1 text-xs font-semibold transition ${loading ? 'cursor-wait opacity-75' : 'cursor-pointer'}`}
          >
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
            {loading ? 'Syncing...' : 'Refresh'}
          </button>

          {typeof onBackToForm === 'function' && (
            <button
              type="button"
              onClick={onBackToForm}
              className="border-0 px-3 py-1 rounded-lg bg-accent hover:bg-accent-hover text-white inline-flex items-center gap-1 cursor-pointer text-xs font-semibold shadow-xs transition whitespace-nowrap"
            >
              <ArrowLeft size={13} /> Back to Form
            </button>
          )}
        </div>
      </div>

      {/* Filters Toolbar (UniversalFilterBar) */}
      <UniversalFilterBar
        className="mb-0"
        searchValue={search}
        onSearchChange={(val) => { setSearch(val); setPage(1); }}
        searchPlaceholder="Search file name, batch ID, uploader, lead ref..."
        searchAriaLabel="Search bulk upload history"
        filterSheetTitle="Upload History Filters"
        actions={<TableViewToggle view={viewMode} onChange={setViewMode} />}
        activeFilterCount={
          (serverCanViewAll && scopeFilter !== 'all' ? 1 : 0) +
          (serverCanViewAll && uploaderFilter !== 'all' ? 1 : 0) +
          (statusFilter !== 'all' ? 1 : 0) +
          (datePeriod !== 'all' ? 1 : 0)
        }
        onReset={() => {
          setSearch('');
          if (serverCanViewAll) {
            setScopeFilter('all');
            setUploaderFilter('all');
          }
          setStatusFilter('all');
          setDatePeriod('all');
          setCustomFrom('');
          setCustomTo('');
          setPage(1);
        }}
        filters={
          <>
            {serverCanViewAll && (
              <div className="crm-saas-pill-track inline-flex items-center gap-0.5 bg-raised p-0.5 rounded-lg border border-solid border-line">
                <button
                  type="button"
                  onClick={() => { setScopeFilter('all'); setPage(1); }}
                  className={`cursor-pointer rounded-md border-0 px-2.5 py-1 text-xs transition-colors whitespace-nowrap ${
                    scopeFilter === 'all' ? 'bg-accent font-bold text-white shadow-sm' : 'bg-transparent font-medium text-muted hover:text-ink'
                  }`}
                >
                  All Uploads
                </button>
                <button
                  type="button"
                  onClick={() => { setScopeFilter('my'); setPage(1); }}
                  className={`cursor-pointer rounded-md border-0 px-2.5 py-1 text-xs transition-colors whitespace-nowrap ${
                    scopeFilter === 'my' ? 'bg-accent font-bold text-white shadow-sm' : 'bg-transparent font-medium text-muted hover:text-ink'
                  }`}
                >
                  My Uploads
                </button>
              </div>
            )}

            {serverCanViewAll && uniqueUploaders.length > 0 && (
              <select
                aria-label="Filter by uploader"
                value={uploaderFilter}
                onChange={(e) => { setUploaderFilter(e.target.value); setPage(1); }}
                className={UFB_SELECT_CLASS}
              >
                <option value="all">All Uploaders</option>
                {uniqueUploaders.map(name => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
            )}

            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
              className={UFB_SELECT_CLASS}
            >
              <option value="all">All Status</option>
              <option value="COMPLETED">Completed</option>
              <option value="PARTIAL">Partial</option>
              <option value="DUPLICATES_SKIPPED">All Duplicates</option>
              <option value="FAILED">Failed</option>
            </select>

            <select
              aria-label="Filter by date"
              value={datePeriod}
              onChange={(e) => { setDatePeriod(e.target.value); setPage(1); }}
              className={UFB_SELECT_CLASS}
            >
              <option value="all">All Dates (IST)</option>
              <option value="today">Today (IST)</option>
              <option value="7d">Last 7 Days</option>
              <option value="month">This Month</option>
              <option value="custom">Custom Range</option>
            </select>

            {datePeriod === 'custom' && (
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                <input
                  type="date"
                  value={customFrom}
                  onChange={(e) => { setCustomFrom(e.target.value); setPage(1); }}
                  className={`${UFB_SELECT_CLASS} flex-1 min-w-[130px] tabular-nums`}
                />
                <span className="text-[12px] text-muted shrink-0">to</span>
                <input
                  type="date"
                  value={customTo}
                  onChange={(e) => { setCustomTo(e.target.value); setPage(1); }}
                  className={`${UFB_SELECT_CLASS} flex-1 min-w-[130px] tabular-nums`}
                />
              </div>
            )}
          </>
        }
      />

      {errorMsg && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-lg border border-solid border-red-500/35 bg-red-500/10 px-3.5 py-2.5 text-[0.84rem] text-red-700 dark:text-red-300">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => syncBatches(true)} className="cursor-pointer rounded-md border border-solid border-red-500/40 bg-surface px-2.5 py-1 text-[0.78rem] font-semibold text-red-700 dark:text-red-300 hover:bg-red-500/10">
            Retry
          </button>
        </div>
      )}

      {/* Frozen Header Resizable Table */}
      <div className="crm-saas-card min-w-0 overflow-hidden">
        <div className={`${styles.viewport} max-h-[max(16rem,calc(100dvh-245px))]`}>
          <MobileTableView id="BulkUploadHistory-1" hideToggle={true} view={viewMode}>
          <table data-column-resize-managed="true" className="w-full table-fixed border-collapse" style={{ minWidth: totalTableWidth }}>
            <thead>
              <tr>
                {columns.map(([key, label], index) => {
                  const last = index === columns.length - 1;
                  return (
                    <th key={key} scope="col" style={{
                      width: last ? undefined : resizing.colWidths[key],
                      minWidth: MIN_WIDTHS[key] ?? 70
                    }}>
                      {label}
                      {!last && (
                        <ColumnResizer
                          colKey={key}
                          isResizing={resizing.resizingCol === key}
                          onResizeStart={resizing.handleResizeStart}
                          onReset={resizing.resetColWidth}
                        />
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {visibleBatches.length === 0 ? (
                <tr>
                  <td colSpan={columns.length} className="px-6 py-12 text-center text-muted">
                    <FileSpreadsheet size={34} className="mx-auto mb-2.5 opacity-45" />
                    <div className="text-[0.95rem] font-semibold text-ink">
                      {loading ? 'Loading Bulk Upload History...' : 'No Bulk Upload History Found'}
                    </div>
                    <div className="mt-1 text-[0.82rem]">
                      Jab bhi koi user &quot;Bulk Upload CSV&quot; se file upload karega, uska poora record yahan automatically save hoga.
                    </div>
                  </td>
                </tr>
              ) : (
                visibleBatches.map((batch, idx) => {
                  const rowNum = (safePage - 1) * effectivePageSize + idx + 1;
                  const badge = getStatusBadgeStyle(batch.display_status);
                  return (
                    <tr
                      key={batch.id || batch.batch_ref_code || idx}
                      className={`transition-colors hover:bg-raised ${idx % 2 === 0 ? 'bg-surface' : 'bg-raised/60'}`}
                    >
                      <td className="border-0 border-b border-solid border-line px-3.5 py-2.5 font-mono text-[0.78rem] text-muted tabular-nums">
                        {rowNum}
                      </td>
                      <td className="border-0 border-b border-solid border-line px-3.5 py-2.5">
                        <span className="inline-block rounded border border-solid border-blue-500/30 bg-blue-500/10 px-2 py-0.5 font-mono text-[0.78rem] font-bold text-accent tabular-nums">
                          {batch.batch_ref_code || '—'}
                        </span>
                      </td>
                      <td className="border-0 border-b border-solid border-line px-3.5 py-2.5 [overflow-wrap:anywhere]">
                        <div className="flex items-center gap-1.5">
                          <FileSpreadsheet size={16} className="shrink-0 text-emerald-600 dark:text-emerald-400" />
                          <span className="font-semibold text-ink" title={batch.file_name}>
                            {batch.file_name}
                          </span>
                        </div>
                        <div className="mt-0.5 flex flex-wrap gap-1.5 text-[0.72rem] text-muted">
                          <span>{batch.file_type || 'CSV'}</span>
                          <span>•</span>
                          <span className="tabular-nums">{batch.file_size_label || '—'}</span>
                          {batch.our_company && (
                            <>
                              <span>•</span>
                              <span>{batch.our_company}</span>
                            </>
                          )}
                        </div>
                      </td>
                      <td className="border-0 border-b border-solid border-line px-3.5 py-2.5 [overflow-wrap:anywhere]">
                        <div className="flex items-center gap-1.5 font-semibold text-ink">
                          <User size={13} className="shrink-0 text-muted" />
                          <span>{batch.uploader_name || 'Unknown'}</span>
                        </div>
                        {batch.uploader_email && (
                          <div className="mt-0.5 text-[0.73rem] text-muted">
                            {batch.uploader_email}
                          </div>
                        )}
                      </td>
                      <td className="border-0 border-b border-solid border-line px-3.5 py-2.5 text-[0.8rem] text-muted tabular-nums">
                        <div className="flex items-center gap-1.5">
                          <Clock size={13} className="shrink-0" />
                          <span>{formatISTDateTime(batch.created_at)}</span>
                        </div>
                      </td>
                      <td className="border-0 border-b border-solid border-line px-3.5 py-2.5 font-bold text-ink tabular-nums">
                        {Number(batch.total_records || 0).toLocaleString()}
                      </td>
                      <td className="border-0 border-b border-solid border-line px-3.5 py-2.5">
                        <div className="text-[0.86rem] font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                          {Number(batch.successful_records || 0).toLocaleString()}
                        </div>
                        <div className="mt-0.5 flex flex-wrap gap-1">
                          <span className="rounded bg-amber-500/15 px-1.5 py-px text-[0.68rem] font-semibold text-amber-800 dark:text-amber-300 tabular-nums">
                            Drafts: {Number(batch.drafts_count || 0)}
                          </span>
                          <span className="rounded bg-emerald-500/15 px-1.5 py-px text-[0.68rem] font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums">
                            Reg: {Number(batch.registered_count || 0)}
                          </span>
                        </div>
                      </td>
                      <td className="border-0 border-b border-solid border-line px-3.5 py-2.5 tabular-nums">
                        {Number(batch.duplicates_count || 0) > 0 ? (
                          <span className="rounded-full border border-solid border-amber-500/35 bg-amber-500/15 px-2 py-0.5 text-[0.75rem] font-bold text-amber-700 dark:text-amber-300">
                            {Number(batch.duplicates_count).toLocaleString()} Skipped
                          </span>
                        ) : (
                          <span className="text-[0.78rem] text-muted">0</span>
                        )}
                      </td>
                      <td className="border-0 border-b border-solid border-line px-3.5 py-2.5 tabular-nums">
                        {Number(batch.failed_records || 0) > 0 ? (
                          <span className="rounded-full border border-solid border-red-500/35 bg-red-500/15 px-2 py-0.5 text-[0.75rem] font-bold text-red-700 dark:text-red-300">
                            {Number(batch.failed_records).toLocaleString()} Failed
                          </span>
                        ) : (
                          <span className="text-[0.78rem] font-semibold text-emerald-600 dark:text-emerald-400">0</span>
                        )}
                      </td>
                      <td className="border-0 border-b border-solid border-line px-3.5 py-2.5">
                        <span className={`whitespace-nowrap rounded-full border border-solid px-2 py-0.5 text-[0.74rem] font-bold ${badge.badgeClass}`}>
                          {badge.label}
                        </span>
                      </td>
                      <td className="border-0 border-b border-solid border-line px-3.5 py-2.5">
                        <button
                          type="button"
                          onClick={() => handleOpenBatchDetails(batch)}
                          className="crm-saas-btn-secondary inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-md px-2.5 py-1.5 text-[0.78rem] font-semibold text-accent"
                        >
                          <Eye size={13} /> View Details
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
          </MobileTableView>
        </div>

        <StandardTablePagination
          currentPage={safePage}
          totalRecords={filteredBatches.length}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={(newSize) => {
            setPageSize(newSize);
            setPage(1);
          }}
        />
      </div>

      {/* Detailed Batch Audit Modal */}
      {selectedBatch && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Bulk Upload Batch Details"
          className={`crm-saas-modal-backdrop z-[99999] ${styles.backdrop}`}
          onClick={closeDetailsModal}
        >
          <div className={`crm-saas-modal flex max-h-[90vh] w-full max-w-[920px] flex-col overflow-hidden ${styles.dialog}`}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-4 border-0 border-b border-solid border-line bg-raised px-5 py-4">
              <div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="rounded border border-solid border-blue-500/30 bg-blue-500/10 px-2 py-0.5 font-mono text-[0.9rem] font-extrabold text-accent tabular-nums">
                    {selectedBatch.batch_ref_code || 'Batch'}
                  </span>
                  {(() => {
                    const b = getStatusBadgeStyle(selectedBatch.display_status);
                    return (
                      <span className={`rounded-full border border-solid px-2 py-0.5 text-[0.74rem] font-bold ${b.badgeClass}`}>
                        {b.label}
                      </span>
                    );
                  })()}
                </div>
                <h4 className="m-0 mb-0.5 mt-2 flex items-center gap-1.5 text-[1.05rem] text-ink">
                  <FileSpreadsheet size={18} className="text-emerald-600 dark:text-emerald-400" />
                  <span>{selectedBatch.file_name || 'Bulk Upload File'}</span>
                  {selectedBatch.file_size_label && (
                    <span className="text-[0.78rem] font-medium text-muted tabular-nums">
                      ({selectedBatch.file_size_label})
                    </span>
                  )}
                </h4>
                <div className="flex flex-wrap gap-3 text-[0.8rem] text-muted tabular-nums">
                  <span>👤 <strong className="text-ink">{selectedBatch.uploader_name || 'Unknown'}</strong> {selectedBatch.uploader_email ? `(${selectedBatch.uploader_email})` : ''}</span>
                  <span>🕒 {formatISTDateTime(selectedBatch.created_at)}</span>
                  {selectedBatch.our_company && <span>🏢 {selectedBatch.our_company}</span>}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <ExportSplitButton
                  onExportExcel={() => handleExportBatchAuditExcel(selectedBatch)}
                  onExportCsv={() => handleExportBatchAuditCsv(selectedBatch)}
                  label="Export"
                  size="sm"
                  title="Export batch audit summary to Excel or CSV"
                />
                <button
                  type="button"
                  onClick={closeDetailsModal}
                  aria-label="Close details"
                  className="crm-saas-btn-secondary cursor-pointer rounded-lg p-1.5 text-muted hover:text-ink"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="flex flex-col gap-4 overflow-y-auto px-5 py-4">
              {loadingDetails && (
                <div className="text-[0.8rem] text-muted">Loading full batch audit details...</div>
              )}

              {/* 5 Stat Cards */}
              <div className={`grid grid-cols-[repeat(auto-fit,minmax(140px,1fr))] gap-2.5 ${styles.metrics}`}>
                <div className="rounded-lg border border-solid border-line bg-raised px-3.5 py-2.5">
                  <div className="text-[0.72rem] font-semibold text-muted">Total Rows in File</div>
                  <div className="text-[1.25rem] font-extrabold text-ink tabular-nums">{Number(selectedBatch.total_records || 0).toLocaleString()}</div>
                </div>
                <div className="rounded-lg border border-solid border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5">
                  <div className="text-[0.72rem] font-semibold text-emerald-700 dark:text-emerald-300">Imported Total</div>
                  <div className="text-[1.25rem] font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">{Number(selectedBatch.successful_records || 0).toLocaleString()}</div>
                </div>
                <div className="rounded-lg border border-solid border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5">
                  <div className="text-[0.72rem] font-semibold text-amber-800 dark:text-amber-300">Saved as Drafts</div>
                  <div className="text-[1.25rem] font-extrabold text-amber-700 dark:text-amber-300 tabular-nums">{Number(selectedBatch.drafts_count || 0).toLocaleString()}</div>
                </div>
                <div className="rounded-lg border border-solid border-blue-500/35 bg-blue-500/10 px-3.5 py-2.5">
                  <div className="text-[0.72rem] font-semibold text-blue-700 dark:text-blue-300">Registered Leads</div>
                  <div className="text-[1.25rem] font-extrabold text-blue-700 dark:text-blue-300 tabular-nums">{Number(selectedBatch.registered_count || 0).toLocaleString()}</div>
                </div>
                <div className="rounded-lg border border-solid border-red-500/35 bg-red-500/10 px-3.5 py-2.5">
                  <div className="text-[0.72rem] font-semibold text-red-700 dark:text-red-300">Duplicates / Failed</div>
                  <div className="text-[1.25rem] font-extrabold text-red-700 dark:text-red-300 tabular-nums">
                    {Number(selectedBatch.duplicates_count || 0).toLocaleString()} / {Number(selectedBatch.failed_records || 0).toLocaleString()}
                  </div>
                </div>
              </div>

              {/* Created Lead Ref Range Banner */}
              {(selectedBatch.first_lead_ref || (selectedBatch.created_refs_sample || []).length > 0) && (
                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-solid border-blue-500/35 bg-blue-500/10 px-3.5 py-2.5 text-[0.8rem] text-blue-800 dark:text-blue-200 tabular-nums">
                  <CheckCircle2 size={15} className="text-blue-600 dark:text-blue-400" />
                  <span>
                    Created Lead Reference IDs:{' '}
                    <strong className="font-mono">
                      #{selectedBatch.first_lead_ref || selectedBatch.created_refs_sample[0]}
                    </strong>
                    {selectedBatch.last_lead_ref && selectedBatch.last_lead_ref !== selectedBatch.first_lead_ref && (
                      <>
                        {' '}to{' '}
                        <strong className="font-mono">#{selectedBatch.last_lead_ref}</strong>
                      </>
                    )}
                  </span>
                </div>
              )}

              {/* Sub-tabs inside Detail Modal */}
              <div className="flex flex-wrap gap-2 border-0 border-b border-solid border-line pb-2">
                <button
                  type="button"
                  onClick={() => setDetailTab('duplicates')}
                  className={`flex cursor-pointer items-center gap-1.5 rounded-lg border border-solid px-3.5 py-2 text-[0.82rem] font-semibold transition-colors tabular-nums ${
                    detailTab === 'duplicates'
                      ? 'border-accent bg-accent text-white'
                      : 'border-line bg-raised text-ink hover:bg-surface'
                  }`}
                >
                  <AlertTriangle size={14} /> Duplicate Conflicts ({(selectedBatch.duplicates_summary || []).length})
                </button>
                <button
                  type="button"
                  onClick={() => setDetailTab('errors')}
                  className={`flex cursor-pointer items-center gap-1.5 rounded-lg border border-solid px-3.5 py-2 text-[0.82rem] font-semibold transition-colors tabular-nums ${
                    detailTab === 'errors'
                      ? 'border-accent bg-accent text-white'
                      : 'border-line bg-raised text-ink hover:bg-surface'
                  }`}
                >
                  <AlertCircle size={14} /> Errors &amp; Failed Rows ({(selectedBatch.errors_summary || []).length})
                </button>
                <button
                  type="button"
                  onClick={() => setDetailTab('mapping')}
                  className={`flex cursor-pointer items-center gap-1.5 rounded-lg border border-solid px-3.5 py-2 text-[0.82rem] font-semibold transition-colors tabular-nums ${
                    detailTab === 'mapping'
                      ? 'border-accent bg-accent text-white'
                      : 'border-line bg-raised text-ink hover:bg-surface'
                  }`}
                >
                  <Layers size={14} /> Field Mapping ({Object.keys(selectedBatch.mapping || {}).length})
                </button>
              </div>

              {/* Detail Tab Content */}
              {detailTab === 'duplicates' && (
                (selectedBatch.duplicates_summary || []).length === 0 ? (
                  <div className="rounded-lg border border-solid border-line bg-raised p-6 text-center text-[0.85rem] text-muted">
                    Is upload batch me koi duplicate conflicts record nahi huye.
                  </div>
                ) : (
                  <SalesDataTable storageKey="crm_registration_duplicate_widths" rows={selectedBatch.duplicates_summary}
                    columns={[['row', 'Row #', 78], ['company', 'Business / Client', 190], ['contact', 'Contact / GST', 160], ['category', 'Category', 175], ['reason', 'Match Reason', 240]]}>
                    {(dup, i) => (
                          <tr key={i} className={i % 2 === 0 ? 'bg-surface' : 'bg-raised/60'}>
                            <td className="border-0 border-b border-solid border-line px-3 py-2 font-mono tabular-nums">{dup.row || i + 1}</td>
                            <td className="border-0 border-b border-solid border-line px-3 py-2 font-semibold text-ink">{dup.company || dup.name || '—'}</td>
                            <td className="border-0 border-b border-solid border-line px-3 py-2 tabular-nums">{dup.contact || dup.gst || '—'}</td>
                            <td className="border-0 border-b border-solid border-line px-3 py-2">
                              <span className={`rounded px-1.5 py-0.5 text-[0.7rem] font-bold ${
                                dup.category === 'Already in Report'
                                  ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                                  : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                              }`}>
                                {dup.category || 'Duplicate'}
                              </span>
                            </td>
                            <td className="border-0 border-b border-solid border-line px-3 py-2 text-muted">{dup.reason || '—'}</td>
                          </tr>
                    )}
                  </SalesDataTable>
                )
              )}

              {detailTab === 'errors' && (
                (selectedBatch.errors_summary || []).length === 0 ? (
                  <div className="rounded-lg border border-solid border-emerald-500/35 bg-emerald-500/10 p-6 text-center text-[0.85rem] font-semibold text-emerald-700 dark:text-emerald-300">
                    ✅ Zero errors — sabhi valid rows bina kisi failure ke process ho gayi.
                  </div>
                ) : (
                  <SalesDataTable storageKey="crm_registration_error_widths" rows={selectedBatch.errors_summary}
                    columns={[['row', 'Row #', 78], ['company', 'Business / Client', 200], ['phone', 'Phone', 150], ['reason', 'Error Reason', 280]]}>
                    {(errItem, i) => (
                          <tr key={i} className={i % 2 === 0 ? 'bg-surface' : 'bg-red-500/10'}>
                            <td className="border-0 border-b border-solid border-line px-3 py-2 font-mono tabular-nums">{errItem.row ?? '—'}</td>
                            <td className="border-0 border-b border-solid border-line px-3 py-2 font-semibold text-ink">{errItem.company || errItem.name || '—'}</td>
                            <td className="border-0 border-b border-solid border-line px-3 py-2 tabular-nums">{errItem.phone || '—'}</td>
                            <td className="border-0 border-b border-solid border-line px-3 py-2 text-red-700 dark:text-red-300">{errItem.error || 'Unknown error'}</td>
                          </tr>
                    )}
                  </SalesDataTable>
                )
              )}

              {detailTab === 'mapping' && (
                Object.keys(selectedBatch.mapping || {}).length === 0 ? (
                  <div className="rounded-lg border border-solid border-line bg-raised p-6 text-center text-[0.85rem] text-muted">
                    Is batch ka column mapping detail available nahi hai.
                  </div>
                ) : (
                  <div className="grid max-h-[300px] grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-2 overflow-auto p-1">
                    {Object.entries(selectedBatch.mapping).map(([crmField, csvHeader]) => (
                      <div key={crmField} className="flex flex-col gap-0.5 rounded-md border border-solid border-line bg-raised px-3 py-2 text-[0.78rem]">
                        <span className="flex items-center gap-1 font-semibold text-muted">
                          <FileText size={12} /> {crmField === 'city_name' || crmField === 'City' ? 'Location Name' : crmField}
                        </span>
                        <span className="font-bold text-ink">
                          ← {csvHeader}
                        </span>
                      </div>
                    ))}
                  </div>
                )
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
