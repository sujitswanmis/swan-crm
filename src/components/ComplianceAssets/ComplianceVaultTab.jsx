'use client';

import React, { useState, useMemo } from 'react';
import {
  FileText,
  Plus,
  RefreshCw,
  Upload,
  ExternalLink,
  History,
  Edit3,
  X,
  Save,
  Download,
  Trash2,
  Clock,
} from 'lucide-react';
import {
  readComplianceDrafts,
  saveComplianceDraft,
  deleteComplianceDraft,
} from '@/utils/complianceAssetsLocalDb';
import {
  SUPPORTED_REMINDER_STAGES,
  evaluateExpiryHealth,
  formatINR,
  formatISTDate,
  formatISTDateTime,
  getCategoriesForRecordKind,
  getComplianceItemFormProfile,
  getISTTodayISO,
  isContractKind,
  suggestNextExpiryISO,
} from '@/lib/complianceAssets';
import {
  addComplianceAssetCategory,
  archiveComplianceRecord,
  getComplianceAssetSignedUrl,
  renewComplianceItem,
  saveComplianceItem,
  snoozeComplianceItem,
  uploadComplianceAssetDocument,
} from '@/app/actions/complianceAssets';
import EmployeeSearchPicker from './EmployeeSearchPicker';
import CategorySearchPicker from './CategorySearchPicker';
import { exportComplianceVaultExcel } from './ComplianceAssetsExcelExport';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import { ColumnResizer, useTableColumnResize } from '@/utils/tableColumnResize';
import { STICKY_TH_BASE_STYLE, useComplianceTablePagination } from './useComplianceTableState';

const VAULT_DEFAULT_WIDTHS = {
  title: 230,
  ref: 165,
  branch: 175,
  expiry: 135,
  value: 120,
  updated: 165,
  health: 115,
  actions: 140,
};
const VAULT_MIN_WIDTHS = {
  title: 150,
  ref: 110,
  branch: 110,
  expiry: 105,
  value: 95,
  updated: 120,
  health: 90,
  actions: 110,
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

export default function ComplianceVaultTab({
  tenantId,
  mode = 'licenses', // 'licenses' | 'contracts'
  items = [],
  renewals = [],
  branches = [],
  employees = [],
  customCategories = [],
  customCategoriesByKind = {},
  canWrite = false,
  canExport = false,
  onOpenImport = null,
  onReload,
  onToast,
}) {
  const isContracts = mode === 'contracts';
  const [search, setSearch] = useState('');
  const [tierFilter, setTierFilter] = useState('ALL');
  const [branchFilter, setBranchFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [kindFilter, setKindFilter] = useState('ALL');
  const [modalItem, setModalItem] = useState(null);
  const [customBranchMode, setCustomBranchMode] = useState(false);
  const [draftsOpen, setDraftsOpen] = useState(false);
  const [drafts, setDrafts] = useState(() => readComplianceDrafts(tenantId, mode));
  const [renewModal, setRenewModal] = useState(null);
  const [historyItem, setHistoryItem] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  const activeRecordKind = modalItem?.record_kind || (isContracts ? 'CONTRACT' : 'LICENSE');
  const categories = useMemo(
    () =>
      getCategoriesForRecordKind({
        recordKind: activeRecordKind,
        mode: isContracts ? 'contracts' : 'licenses',
        customCategoriesByKind,
        customCategories,
        items,
      }),
    [activeRecordKind, isContracts, customCategoriesByKind, customCategories, items]
  );

  const todayIso = useMemo(() => getISTTodayISO(), []);

  const branchOptions = useMemo(() => {
    const set = new Set();
    for (const b of branches || []) {
      const name = String(b?.branch_name || b?.name || b?.location_name || '').trim();
      if (name) set.add(name);
    }
    set.add('Head Office');
    for (const e of employees || []) {
      const name = String(e?.branch_name || '').trim();
      if (name) set.add(name);
    }
    for (const it of items || []) {
      const b = String(it?.branch_name || '').trim();
      if (b) set.add(b);
    }
    return Array.from(set);
  }, [branches, employees, items]);

  const formProfile = useMemo(
    () => getComplianceItemFormProfile(modalItem?.record_kind || (isContracts ? 'CONTRACT' : 'LICENSE'), modalItem?.category),
    [modalItem?.record_kind, modalItem?.category, isContracts]
  );

  const modalIssueDate = modalItem?.issue_date || '';
  const modalRenewalFreq = modalItem?.renewal_frequency || '';
  const suggestedExpiry = useMemo(() => {
    if (!modalIssueDate || !modalRenewalFreq || ['ONE_TIME', 'CUSTOM'].includes(modalRenewalFreq)) return '';
    return suggestNextExpiryISO(modalIssueDate, modalRenewalFreq);
  }, [modalIssueDate, modalRenewalFreq]);

  const parsedReminderDays = useMemo(() => {
    const raw = modalItem?.reminder_days;
    const arr = Array.isArray(raw)
      ? raw
      : String(raw ?? '')
          .split(',')
          .map((v) => Number(v.trim()))
          .filter((n) => Number.isFinite(n) && n > 0);
    return arr;
  }, [modalItem?.reminder_days]);

  const unsupportedReminderDays = useMemo(
    () => parsedReminderDays.filter((d) => !SUPPORTED_REMINDER_STAGES.includes(Number(d))),
    [parsedReminderDays]
  );

  const filterCategories = useMemo(() => {
    const scoped = items.filter((it) => (isContracts ? isContractKind(it.record_kind) : !isContractKind(it.record_kind)));
    return Array.from(new Set(scoped.map((it) => String(it.category || '').trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b));
  }, [items, isContracts]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items
      .filter((it) => (isContracts ? isContractKind(it.record_kind) : !isContractKind(it.record_kind)))
      .map((it) => ({ ...it, health: evaluateExpiryHealth(it.expiry_date, it.workflow_status, todayIso) }))
      .filter((it) => {
        if (tierFilter !== 'ALL' && it.health.tier !== tierFilter) return false;
        if (branchFilter !== 'ALL' && it.branch_name !== branchFilter) return false;
        if (categoryFilter !== 'ALL' && it.category !== categoryFilter) return false;
        if (isContracts && kindFilter !== 'ALL' && it.record_kind !== kindFilter) return false;
        if (!q) return true;
        return (
          String(it.title || '').toLowerCase().includes(q) ||
          String(it.category || '').toLowerCase().includes(q) ||
          String(it.reference_number || '').toLowerCase().includes(q) ||
          String(it.counterparty_name || it.issuing_authority || '').toLowerCase().includes(q) ||
          String(it.branch_name || '').toLowerCase().includes(q)
        );
      });
  }, [items, isContracts, search, tierFilter, branchFilter, categoryFilter, kindFilter, todayIso]);

  const {
    currentPage,
    pageSize,
    totalRecords,
    visibleRows: pagedItems,
    onPageChange,
    onPageSizeChange,
  } = useComplianceTablePagination(
    filteredItems,
    `${mode}|${search}|${tierFilter}|${branchFilter}|${categoryFilter}|${kindFilter}`
  );
  const { colWidths, resizingCol, handleResizeStart, resetColWidth } = useTableColumnResize(
    `crm_comp_vault_${mode}_widths`,
    VAULT_DEFAULT_WIDTHS,
    VAULT_MIN_WIDTHS
  );
  const totalTableMinWidth = Object.values(colWidths).reduce((sum, w) => sum + (Number(w) || 120), 0);

  const handleCreateCategory = async (categoryNameInput) => {
    const clean = String(categoryNameInput || '').trim();
    if (!clean) return false;
    const targetKind = modalItem?.record_kind || (isContracts ? 'CONTRACT' : 'LICENSE');
    try {
      const res = await addComplianceAssetCategory({
        scope: isContracts ? 'contracts' : 'licenses',
        recordKind: targetKind,
        categoryName: clean,
        requestedTenantId: tenantId,
      });
      if (res.success) {
        setModalItem((p) => (p ? { ...p, category: res.category } : p));
        onToast(`Category "${res.category}" added & synced (${targetKind}).`, 'success');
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

  const openNew = () => {
    setCustomBranchMode(false);
    const defaultKind = isContracts ? 'CONTRACT' : 'LICENSE';
    const defaultCats = getCategoriesForRecordKind({
      recordKind: defaultKind,
      mode: isContracts ? 'contracts' : 'licenses',
      customCategoriesByKind,
      customCategories,
      items,
    });
    const defaultCategory = defaultCats[0] || (isContracts ? 'Other Contract' : 'Other Statutory Compliance');
    setModalItem({
      record_kind: defaultKind,
      category: defaultCategory,
      title: '',
      reference_number: '',
      issuing_authority: '',
      counterparty_name: '',
      branch_name: branchOptions[0] || 'Head Office',
      issue_date: getISTTodayISO(),
      expiry_date: '',
      lock_in_date: '',
      escalation_date: '',
      renewal_frequency: 'ANNUAL',
      notice_period_days: 30,
      auto_renew: false,
      contract_value: 0,
      renewal_fee_estimate: 0,
      owner_email: '',
      owner_name: '',
      escalation_email: '',
      escalation_name: '',
      reminder_days: [60, 30, 15, 7, 1],
      workflow_status: 'ACTIVE',
      snoozed_until: '',
      document_path: '',
      document_name: '',
      notes: '',
    });
  };

  const handleUploadProof = async (file, target = 'item') => {
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('folder', isContracts ? 'contracts' : 'licenses');
      if (tenantId) fd.append('tenantId', tenantId);
      const res = await uploadComplianceAssetDocument(fd);
      if (res.success) {
        if (target === 'renew') {
          setRenewModal((p) => ({ ...p, newDocumentPath: res.storagePath, newDocumentName: res.fileName }));
        } else {
          setModalItem((p) => ({ ...p, document_path: res.storagePath, document_name: res.fileName, document_mime: res.mime }));
        }
        onToast(`Uploaded ${res.fileName}`, 'success');
      } else {
        onToast(res.error || 'Upload failed.', 'error');
      }
    } finally {
      setUploading(false);
    }
  };

  const handleOpenDoc = async (path) => {
    const res = await getComplianceAssetSignedUrl(path, tenantId);
    if (res.success && res.url) {
      window.open(res.url, '_blank', 'noopener,noreferrer');
    } else {
      onToast(res.error || 'Could not open document.', 'error');
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!modalItem) return;
    if (modalItem.issue_date && modalItem.expiry_date && modalItem.expiry_date < modalItem.issue_date) {
      onToast('Expiry / Renewal Date cannot be earlier than Issue / Start Date.', 'error');
      return;
    }
    setSaving(true);
    try {
      const ownerEmp = employees.find(
        (x) =>
          (modalItem.owner_user_id && x.user_id === modalItem.owner_user_id) ||
          (modalItem.owner_email && x.email === modalItem.owner_email)
      );
      const escEmp = employees.find(
        (x) =>
          (modalItem.escalation_user_id && x.user_id === modalItem.escalation_user_id) ||
          (modalItem.escalation_email && x.email === modalItem.escalation_email)
      );
      const reminderList = Array.isArray(modalItem.reminder_days)
        ? modalItem.reminder_days
        : String(modalItem.reminder_days || '60,30,15,7,1')
            .split(',')
            .map((v) => Number(v.trim()))
            .filter((n) => Number.isFinite(n) && n > 0);
      const res = await saveComplianceItem(
        {
          ...modalItem,
          reminder_days: reminderList.length > 0 ? reminderList : [60, 30, 15, 7, 1],
          owner_user_id: modalItem.owner_email ? (ownerEmp?.user_id || modalItem.owner_user_id || null) : null,
          owner_name: modalItem.owner_email ? (ownerEmp?.emp_name || modalItem.owner_name || '') : '',
          escalation_user_id: modalItem.escalation_email ? (escEmp?.user_id || modalItem.escalation_user_id || null) : null,
          escalation_name: modalItem.escalation_email ? (escEmp?.emp_name || modalItem.escalation_name || '') : '',
        },
        tenantId
      );
      if (res.success) {
        if (modalItem._draftId) {
          setDrafts(deleteComplianceDraft(tenantId, mode, modalItem._draftId));
        }
        onToast(`Saved "${modalItem.title}"`, 'success');
        setModalItem(null);
        await onReload();
      } else {
        onToast(res.error || 'Save failed.', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSaveDraft = () => {
    if (!modalItem) return;
    const nextList = saveComplianceDraft(tenantId, mode, modalItem, modalItem.title || modalItem.category || 'Draft');
    setDrafts(nextList);
    setModalItem(null);
    onToast(`Saved draft "${modalItem.title || modalItem.category || 'Untitled'}" locally.`, 'success');
  };

  const handleRenewSubmit = async (e) => {
    e.preventDefault();
    if (!renewModal) return;
    setSaving(true);
    try {
      const res = await renewComplianceItem(
        {
          itemId: renewModal.item.id,
          newExpiryDate: renewModal.newExpiryDate,
          renewalCost: Number(renewModal.renewalCost || 0),
          paymentReference: renewModal.paymentReference,
          newDocumentPath: renewModal.newDocumentPath || null,
          newDocumentName: renewModal.newDocumentName || null,
          remarks: renewModal.remarks,
          requestedTenantId: tenantId,
        }
      );
      if (res.success) {
        onToast(`Renewed "${renewModal.item.title}" to ${renewModal.newExpiryDate}. Old proof archived in history.`, 'success');
        setRenewModal(null);
        await onReload();
      } else {
        onToast(res.error || 'Renewal failed.', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <FileText size={18} color={isContracts ? '#4f46e5' : '#0f766e'} />
            <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>
              {isContracts ? 'Contracts, Rent, Insurance & Subscriptions' : 'Business Licenses & Statutory Compliance Vault'} ({filteredItems.length})
            </h3>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title, ref, branch..."
              style={{ ...inputStyle, width: 200 }}
            />
            <select value={branchFilter} onChange={(e) => setBranchFilter(e.target.value)} style={{ ...inputStyle, width: 150 }}>
              <option value="ALL">All Branches</option>
              {branchOptions.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
            {isContracts && (
              <select value={kindFilter} onChange={(e) => setKindFilter(e.target.value)} style={{ ...inputStyle, width: 145 }}>
                <option value="ALL">All Types</option>
                <option value="CONTRACT">Contract</option>
                <option value="RENT_LEASE">Rent / Lease</option>
                <option value="INSURANCE">Insurance</option>
                <option value="AMC">AMC</option>
                <option value="SUBSCRIPTION">Subscription</option>
              </select>
            )}
            <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} style={{ ...inputStyle, width: 165 }}>
              <option value="ALL">All Categories</option>
              {filterCategories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <select value={tierFilter} onChange={(e) => setTierFilter(e.target.value)} style={{ ...inputStyle, width: 145 }}>
              <option value="ALL">All Statuses</option>
              <option value="EXPIRED">Expired</option>
              <option value="CRITICAL">Critical (≤ 15d)</option>
              <option value="UPCOMING">Upcoming (≤ 60d)</option>
              <option value="HEALTHY">Healthy</option>
            </select>
            {canExport && (
              <button
                type="button"
                onClick={async () => {
                  await exportComplianceVaultExcel({ items: filteredItems, mode });
                  onToast(`Exported ${filteredItems.length} ${isContracts ? 'Contract' : 'License'} row(s) to Excel.`, 'success');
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
              <button
                type="button"
                onClick={openNew}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 8, border: 'none', background: isContracts ? '#4f46e5' : '#0f766e', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
              >
                <Plus size={14} /> {isContracts ? 'Add Contract / Policy' : 'Add License / Compliance'}
              </button>
            )}
          </div>
        </div>

        {filteredItems.length === 0 ? (
          <div style={{ padding: 28, textAlign: 'center', color: 'var(--spc-view-muted, #64748b)', fontSize: 13 }}>
            No {isContracts ? 'contracts or policies' : 'licenses or compliance records'} found.
          </div>
        ) : (
          <div style={{ border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 10, overflow: 'hidden' }}>
            <div style={{ overflow: 'auto', maxHeight: 'calc(100vh - 330px)', minHeight: 200 }}>
              <table data-column-resize-managed="true" style={{ width: '100%', minWidth: totalTableMinWidth, borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                  <tr style={{ textAlign: 'left', color: 'var(--spc-view-muted, #64748b)' }}>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', width: colWidths.title, minWidth: VAULT_MIN_WIDTHS.title }}>
                      Title &amp; Category
                      <ColumnResizer colKey="title" isResizing={resizingCol === 'title'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', width: colWidths.ref, minWidth: VAULT_MIN_WIDTHS.ref }}>
                      Ref # / Authority
                      <ColumnResizer colKey="ref" isResizing={resizingCol === 'ref'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', width: colWidths.branch, minWidth: VAULT_MIN_WIDTHS.branch }}>
                      Branch / Owner
                      <ColumnResizer colKey="branch" isResizing={resizingCol === 'branch'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', width: colWidths.expiry, minWidth: VAULT_MIN_WIDTHS.expiry }}>
                      Expiry Date (IST)
                      <ColumnResizer colKey="expiry" isResizing={resizingCol === 'expiry'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', textAlign: 'right', width: colWidths.value, minWidth: VAULT_MIN_WIDTHS.value }}>
                      Value / Est. Fee
                      <ColumnResizer colKey="value" isResizing={resizingCol === 'value'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', width: colWidths.updated, minWidth: VAULT_MIN_WIDTHS.updated }}>
                      Updated By &amp; Time (IST)
                      <ColumnResizer colKey="updated" isResizing={resizingCol === 'updated'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', textAlign: 'center', width: colWidths.health, minWidth: VAULT_MIN_WIDTHS.health }}>
                      Health
                      <ColumnResizer colKey="health" isResizing={resizingCol === 'health'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', textAlign: 'right', width: colWidths.actions, minWidth: VAULT_MIN_WIDTHS.actions }}>
                      Actions
                      <ColumnResizer colKey="actions" isResizing={resizingCol === 'actions'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {pagedItems.map((it) => {
                  const histCount = renewals.filter((r) => r.item_id === it.id).length;
                  return (
                    <tr key={it.id} style={{ borderBottom: '1px solid var(--spc-view-border, #e2e8f0)' }}>
                      <td style={{ padding: '9px 10px' }}>
                        <div style={{ fontWeight: 700, color: 'var(--spc-view-ink, #0f172a)' }}>{it.title}</div>
                        <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)' }}>
                          {it.category} · {it.renewal_frequency}
                          {it.auto_renew ? ' · Auto-Renew' : ''}
                          {it.notice_period_days ? ` · Notice ${it.notice_period_days}d` : ''}
                        </div>
                      </td>
                      <td style={{ padding: '9px 10px' }}>
                        <div style={{ fontWeight: 600 }}>{it.reference_number || '—'}</div>
                        <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)' }}>{it.counterparty_name || it.issuing_authority || '—'}</div>
                      </td>
                      <td style={{ padding: '9px 10px' }}>
                        <div>{it.branch_name}</div>
                        <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)' }}>{it.owner_name || it.owner_email || 'Unassigned'}</div>
                      </td>
                      <td style={{ padding: '9px 10px' }}>
                        <div style={{ fontWeight: 700 }}>{formatISTDate(it.expiry_date)}</div>
                        {isContracts && it.lock_in_date && (
                          <div style={{ fontSize: 10, color: '#64748b' }}>Lock-in: {formatISTDate(it.lock_in_date)}</div>
                        )}
                        {isContracts && it.escalation_date && (
                          <div style={{ fontSize: 10, color: '#b45309' }}>Escalation: {formatISTDate(it.escalation_date)}</div>
                        )}
                      </td>
                      <td style={{ padding: '9px 10px', textAlign: 'right' }}>
                        <div>{Number(it.contract_value || 0) > 0 ? formatINR(it.contract_value) : '—'}</div>
                        {Number(it.renewal_fee_estimate || 0) > 0 && (
                          <div style={{ fontSize: 10, color: '#64748b' }}>Renew: {formatINR(it.renewal_fee_estimate)}</div>
                        )}
                      </td>
                      <td style={{ padding: '9px 10px', fontSize: 11 }}>
                        <div style={{ fontWeight: 600 }}>{it.updated_by_name || it.created_by_name || 'Admin'}</div>
                        <div style={{ fontSize: 10, color: '#64748b', whiteSpace: 'nowrap' }}>{formatISTDateTime(it.updated_at || it.created_at)}</div>
                      </td>
                      <td style={{ padding: '9px 10px', textAlign: 'center' }}>
                        <span style={{ display: 'inline-block', padding: '3px 9px', borderRadius: 99, fontSize: 11, fontWeight: 700, background: it.health.bg, color: it.health.color, border: `1px solid ${it.health.border}` }}>
                          {it.health.label}
                        </span>
                      </td>
                      <td style={{ padding: '9px 10px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                        {it.document_path && (
                          <button type="button" onClick={() => handleOpenDoc(it.document_path)} title={`Open ${it.document_name || 'Document'}`} style={{ padding: '4px 7px', borderRadius: 6, border: '1px solid #cbd5e1', background: 'transparent', cursor: 'pointer', marginRight: 4 }}>
                            <ExternalLink size={12} />
                          </button>
                        )}
                        {histCount > 0 && (
                          <button type="button" onClick={() => setHistoryItem(it)} title="Renewal History" style={{ padding: '4px 7px', borderRadius: 6, border: '1px solid #cbd5e1', background: 'transparent', cursor: 'pointer', marginRight: 4, fontSize: 11 }}>
                            <History size={12} />
                          </button>
                        )}
                        {canWrite && (
                          <>
                            <button
                              type="button"
                              onClick={() => setRenewModal({
                                item: it,
                                newExpiryDate: suggestNextExpiryISO(it.expiry_date, it.renewal_frequency),
                                renewalCost: it.renewal_fee_estimate || 0,
                                paymentReference: '',
                                newDocumentPath: '',
                                newDocumentName: '',
                                remarks: '',
                              })}
                              style={{ padding: '4px 9px', borderRadius: 6, border: '1px solid #0f766e', background: '#f0fdfa', color: '#0f766e', fontSize: 11, fontWeight: 700, cursor: 'pointer', marginRight: 4 }}
                            >
                              <RefreshCw size={11} style={{ marginRight: 3, verticalAlign: 'middle' }} /> Renew
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setCustomBranchMode(Boolean(it.branch_name && !branchOptions.includes(it.branch_name)));
                                setModalItem({ ...it });
                              }}
                              title="Edit Record"
                              style={{ padding: '4px 7px', borderRadius: 6, border: '1px solid #cbd5e1', background: 'transparent', cursor: 'pointer', marginRight: 4 }}
                            >
                              <Edit3 size={12} />
                            </button>
                            <button
                              type="button"
                              title="Snooze alerts 7 days"
                              onClick={async () => {
                                const res = await snoozeComplianceItem({ itemId: it.id, days: 7, requestedTenantId: tenantId });
                                if (res.success) {
                                  onToast(`Snoozed "${it.title}" alerts for 7 days.`, 'success');
                                  await onReload();
                                } else {
                                  onToast(res.error || 'Could not snooze.', 'error');
                                }
                              }}
                              style={{ padding: '4px 7px', borderRadius: 6, border: '1px solid #fde68a', background: '#fffbeb', color: '#b45309', cursor: 'pointer', marginRight: 4 }}
                            >
                              <Clock size={12} />
                            </button>
                            <button
                              type="button"
                              title="Archive Record"
                              onClick={async () => {
                                if (typeof window !== 'undefined' && !window.confirm(`Archive "${it.title}"? (History remains preserved)`)) return;
                                const res = await archiveComplianceRecord({ entityType: 'compliance_items', recordId: it.id, requestedTenantId: tenantId });
                                if (res.success) {
                                  onToast(`Archived "${it.title}".`, 'success');
                                  await onReload();
                                } else {
                                  onToast(res.error || 'Could not archive record.', 'error');
                                }
                              }}
                              style={{ padding: '4px 7px', borderRadius: 6, border: '1px solid #fecaca', background: '#fef2f2', color: '#b91c1c', cursor: 'pointer' }}
                            >
                              <Trash2 size={12} />
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
                </tbody>
              </table>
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

      {/* Add / Edit Item Modal */}
      {modalItem && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <form onSubmit={handleSave} style={{ background: 'var(--spc-view-surface, #fff)', color: 'var(--spc-view-ink, #0f172a)', borderRadius: 14, width: '100%', maxWidth: 720, maxHeight: '90vh', overflowY: 'auto', padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>
                {modalItem.id ? 'Edit Record' : isContracts ? 'Add Contract / Policy / Subscription' : 'Add License / Statutory Compliance'}
              </h3>
              <button type="button" onClick={() => setModalItem(null)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <div style={{ marginBottom: 12, padding: '6px 10px', borderRadius: 8, background: isContracts ? '#eef2ff' : '#f0fdfa', border: isContracts ? '1px solid #c7d2fe' : '1px solid #99f6e4', color: isContracts ? '#3730a3' : '#115e59', fontSize: 11, fontWeight: 600 }}>
              {formProfile.badge}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10, marginBottom: 12 }}>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Record Type</label>
                <select
                  value={modalItem.record_kind}
                  onChange={(e) => {
                    const nextKind = e.target.value;
                    const nextCats = getCategoriesForRecordKind({
                      recordKind: nextKind,
                      mode: isContracts ? 'contracts' : 'licenses',
                      customCategoriesByKind,
                      customCategories,
                      items,
                    });
                    setModalItem((p) => {
                      const hasCurrent = nextCats.some(
                        (c) => c.toLowerCase() === String(p.category || '').trim().toLowerCase()
                      );
                      const clearRent = !['RENT_LEASE', 'CONTRACT'].includes(nextKind);
                      return {
                        ...p,
                        record_kind: nextKind,
                        category: hasCurrent ? p.category : (nextCats[0] || p.category),
                        ...(clearRent ? { lock_in_date: '', escalation_date: '' } : {}),
                      };
                    });
                  }}
                  style={inputStyle}
                >
                  {isContracts ? (
                    <>
                      <option value="CONTRACT">Contract / Agreement</option>
                      <option value="RENT_LEASE">Rent / Lease Agreement</option>
                      <option value="INSURANCE">Insurance Policy</option>
                      <option value="AMC">AMC Contract</option>
                      <option value="SUBSCRIPTION">Software / Domain Subscription</option>
                    </>
                  ) : (
                    <>
                      <option value="LICENSE">Statutory License / NOC</option>
                      <option value="VEHICLE_DOC">Vehicle RC / Permit / PUC / Fitness</option>
                    </>
                  )}
                </select>
              </div>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>Category ({categories.length})</label>
                  {canWrite && (
                    <span style={{ fontSize: 10, color: '#0f766e', fontWeight: 700 }}>+ Add &amp; Sync inside list</span>
                  )}
                </div>
                <CategorySearchPicker
                  categories={categories}
                  value={modalItem.category || ''}
                  canWrite={canWrite}
                  accentColor={isContracts ? '#4f46e5' : '#0f766e'}
                  placeholder="Search or add category..."
                  onChange={(cat) => setModalItem((p) => ({ ...p, category: cat }))}
                  onCreateCategory={handleCreateCategory}
                />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>{formProfile.titleLabel}</label>
                <input required value={modalItem.title} onChange={(e) => setModalItem((p) => ({ ...p, title: e.target.value }))} placeholder={formProfile.titlePlaceholder} style={inputStyle} />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>{formProfile.refLabel}</label>
                <input value={modalItem.reference_number || ''} onChange={(e) => setModalItem((p) => ({ ...p, reference_number: e.target.value }))} placeholder={formProfile.refPlaceholder} style={inputStyle} />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>{formProfile.partyLabel}</label>
                <input
                  value={formProfile.partyField === 'counterparty_name' ? (modalItem.counterparty_name || '') : (modalItem.issuing_authority || '')}
                  onChange={(e) =>
                    setModalItem((p) =>
                      formProfile.partyField === 'counterparty_name'
                        ? { ...p, counterparty_name: e.target.value }
                        : { ...p, issuing_authority: e.target.value }
                    )
                  }
                  placeholder={formProfile.partyPlaceholder}
                  style={inputStyle}
                />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Branch / Plant / Entity</label>
                {customBranchMode ? (
                  <div style={{ display: 'flex', gap: 4 }}>
                    <input value={modalItem.branch_name || ''} onChange={(e) => setModalItem((p) => ({ ...p, branch_name: e.target.value }))} placeholder="Enter branch name" style={inputStyle} />
                    <button type="button" onClick={() => setCustomBranchMode(false)} title="Pick from branch list" style={{ padding: '0 8px', borderRadius: 8, border: '1px solid #cbd5e1', background: 'transparent', fontSize: 11, cursor: 'pointer' }}>List</button>
                  </div>
                ) : (
                  <select
                    value={branchOptions.includes(modalItem.branch_name || 'Head Office') ? (modalItem.branch_name || 'Head Office') : '__CUSTOM__'}
                    onChange={(e) => {
                      if (e.target.value === '__CUSTOM__') {
                        setCustomBranchMode(true);
                      } else {
                        setModalItem((p) => ({ ...p, branch_name: e.target.value }));
                      }
                    }}
                    style={inputStyle}
                  >
                    {branchOptions.map((b) => <option key={b} value={b}>{b}</option>)}
                    <option value="__CUSTOM__">+ Other Branch...</option>
                  </select>
                )}
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>{formProfile.issueDateLabel}</label>
                <input type="date" value={modalItem.issue_date || ''} onChange={(e) => setModalItem((p) => ({ ...p, issue_date: e.target.value }))} style={inputStyle} />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>{formProfile.expiryDateLabel}</label>
                <input type="date" value={modalItem.expiry_date || ''} onChange={(e) => setModalItem((p) => ({ ...p, expiry_date: e.target.value }))} style={inputStyle} />
                {suggestedExpiry && suggestedExpiry !== modalItem.expiry_date && (
                  <button
                    type="button"
                    onClick={() => setModalItem((p) => ({ ...p, expiry_date: suggestedExpiry }))}
                    style={{ marginTop: 3, padding: '2px 7px', borderRadius: 6, border: '1px solid #c7d2fe', background: '#eef2ff', color: '#3730a3', fontSize: 10, fontWeight: 700, cursor: 'pointer' }}
                  >
                    Auto-fill {formatISTDate(suggestedExpiry)} ({modalItem.renewal_frequency})
                  </button>
                )}
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Renewal Frequency</label>
                <select value={modalItem.renewal_frequency || 'ANNUAL'} onChange={(e) => setModalItem((p) => ({ ...p, renewal_frequency: e.target.value }))} style={inputStyle}>
                  {['MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'ANNUAL', 'BIENNIAL', 'TRIENNIAL', 'ONE_TIME', 'CUSTOM'].map((f) => <option key={f} value={f}>{f}</option>)}
                </select>
              </div>
              {(formProfile.showRentDates || Boolean(modalItem.lock_in_date || modalItem.escalation_date)) && (
                <>
                  <div>
                    <label style={{ fontSize: 11, fontWeight: 700 }}>{formProfile.lockInLabel}</label>
                    <input type="date" value={modalItem.lock_in_date || ''} onChange={(e) => setModalItem((p) => ({ ...p, lock_in_date: e.target.value }))} style={inputStyle} />
                  </div>
                  <div>
                    <label style={{ fontSize: 11, fontWeight: 700 }}>{formProfile.escalationLabel}</label>
                    <input type="date" value={modalItem.escalation_date || ''} onChange={(e) => setModalItem((p) => ({ ...p, escalation_date: e.target.value }))} style={inputStyle} />
                  </div>
                </>
              )}
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>{formProfile.valueLabel}</label>
                <input type="number" min="0" value={modalItem.contract_value || 0} onChange={(e) => setModalItem((p) => ({ ...p, contract_value: Number(e.target.value || 0) }))} style={inputStyle} />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>{formProfile.feeLabel}</label>
                <input type="number" min="0" value={modalItem.renewal_fee_estimate || 0} onChange={(e) => setModalItem((p) => ({ ...p, renewal_fee_estimate: Number(e.target.value || 0) }))} style={inputStyle} />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Responsible Owner</label>
                <EmployeeSearchPicker
                  employees={employees}
                  userId={modalItem.owner_user_id || null}
                  empCode={employees.find((x) => (modalItem.owner_user_id && x.user_id === modalItem.owner_user_id) || (modalItem.owner_email && x.email === modalItem.owner_email))?.emp_code || ''}
                  value={modalItem.owner_email || ''}
                  fallbackName={modalItem.owner_name || ''}
                  emptyLabel="-- Select Owner --"
                  placeholder="Search owner by Emp ID, name, dept..."
                  onChange={(emp) =>
                    setModalItem((p) => ({
                      ...p,
                      owner_user_id: emp?.user_id || null,
                      owner_email: emp?.email || '',
                      owner_name: emp?.emp_name || '',
                    }))
                  }
                />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Escalation Manager</label>
                <EmployeeSearchPicker
                  employees={employees}
                  userId={modalItem.escalation_user_id || null}
                  empCode={employees.find((x) => (modalItem.escalation_user_id && x.user_id === modalItem.escalation_user_id) || (modalItem.escalation_email && x.email === modalItem.escalation_email))?.emp_code || ''}
                  value={modalItem.escalation_email || ''}
                  fallbackName={modalItem.escalation_name || ''}
                  emptyLabel="-- Optional Escalation --"
                  placeholder="Search manager by Emp ID, name, dept..."
                  onChange={(emp) =>
                    setModalItem((p) => ({
                      ...p,
                      escalation_user_id: emp?.user_id || null,
                      escalation_email: emp?.email || '',
                      escalation_name: emp?.emp_name || '',
                    }))
                  }
                />
              </div>
              {(formProfile.showNoticePeriod || (modalItem.notice_period_days !== undefined && Number(modalItem.notice_period_days) !== 30)) && (
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>Notice Period (Days)</label>
                  <input type="number" min="0" max="365" value={modalItem.notice_period_days ?? 30} onChange={(e) => setModalItem((p) => ({ ...p, notice_period_days: Number(e.target.value || 0) }))} style={inputStyle} />
                </div>
              )}
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Reminder Alerts (Days Before)</label>
                <input
                  value={Array.isArray(modalItem.reminder_days) ? modalItem.reminder_days.join(', ') : (modalItem.reminder_days ?? '60, 30, 15, 7, 1')}
                  onChange={(e) => setModalItem((p) => ({ ...p, reminder_days: e.target.value }))}
                  placeholder="60, 30, 15, 7, 1"
                  style={inputStyle}
                />
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
                  {[
                    { label: 'Standard', val: [60, 30, 15, 7, 1] },
                    { label: '30/15/7/1', val: [30, 15, 7, 1] },
                    { label: '15/7/1', val: [15, 7, 1] },
                  ].map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => setModalItem((prev) => ({ ...prev, reminder_days: p.val }))}
                      style={{ padding: '1px 6px', borderRadius: 5, border: '1px solid #cbd5e1', background: '#f8fafc', fontSize: 10, fontWeight: 600, cursor: 'pointer', color: '#334155' }}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                {unsupportedReminderDays.length > 0 && (
                  <div style={{ fontSize: 10, color: '#b45309', fontWeight: 600, marginTop: 3 }}>
                    Note: Automated alerts fire on stages 60, 30, 15, 7, 1 days before expiry ({unsupportedReminderDays.join(', ')} unsupported).
                  </div>
                )}
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Workflow Status</label>
                <select value={modalItem.workflow_status || 'ACTIVE'} onChange={(e) => setModalItem((p) => ({ ...p, workflow_status: e.target.value }))} style={inputStyle}>
                  <option value="ACTIVE">Active</option>
                  <option value="RENEWAL_IN_PROGRESS">Renewal In-Progress</option>
                  <option value="SNOOZED">Snoozed Alerts</option>
                  <option value="ARCHIVED">Archived (Hide from Active)</option>
                </select>
              </div>
              {modalItem.workflow_status === 'SNOOZED' && (
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>Snooze Alerts Until</label>
                  <input type="date" value={modalItem.snoozed_until || ''} onChange={(e) => setModalItem((p) => ({ ...p, snoozed_until: e.target.value }))} style={inputStyle} />
                </div>
              )}
              <div style={{ display: 'flex', alignItems: 'center', paddingTop: 18 }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                  <input type="checkbox" checked={Boolean(modalItem.auto_renew)} onChange={(e) => setModalItem((p) => ({ ...p, auto_renew: e.target.checked }))} />
                  Auto-Renew Clause
                </label>
              </div>
            </div>

            <div style={{ marginBottom: 12, padding: 10, borderRadius: 8, border: '1px dashed var(--spc-view-border, #cbd5e1)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ fontSize: 12 }}>
                <strong>Certificate / Contract PDF Proof:</strong> {modalItem.document_name || 'No file attached'}
              </div>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '6px 11px', borderRadius: 7, background: '#f1f5f9', color: '#0f172a', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                <Upload size={13} /> {uploading ? 'Uploading...' : 'Upload PDF / Image'}
                <input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" style={{ display: 'none' }} onChange={(e) => handleUploadProof(e.target.files?.[0], 'item')} />
              </label>
            </div>

            <div style={{ marginBottom: 14 }}>
              <label style={{ fontSize: 11, fontWeight: 700 }}>Notes / Terms</label>
              <textarea rows={2} value={modalItem.notes || ''} onChange={(e) => setModalItem((p) => ({ ...p, notes: e.target.value }))} placeholder={formProfile.notesPlaceholder} style={inputStyle} />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" onClick={() => setModalItem(null)} style={{ padding: '7px 14px', borderRadius: 8, border: '1px solid #cbd5e1', background: 'transparent', cursor: 'pointer', fontSize: 12 }}>Cancel</button>
              {!modalItem.id && (
                <button
                  type="button"
                  disabled={uploading || saving}
                  onClick={handleSaveDraft}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '7px 14px', borderRadius: 8, border: '1px solid #d97706', background: '#fffbeb', color: '#92400e', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
                >
                  <FileText size={14} /> Save Draft
                </button>
              )}
              <button type="submit" disabled={saving || uploading} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '7px 16px', borderRadius: 8, border: 'none', background: '#0f766e', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                <Save size={14} /> {saving ? 'Saving...' : 'Save Record'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Saved Drafts Drawer/Modal */}
      {draftsOpen && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 1050, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div style={{ background: 'var(--spc-view-surface, #fff)', color: 'var(--spc-view-ink, #0f172a)', borderRadius: 14, width: '100%', maxWidth: 580, maxHeight: '85vh', overflowY: 'auto', padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800 }}>
                Saved {isContracts ? 'Contract' : 'License'} Drafts ({drafts.length})
              </h3>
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
                      <div style={{ fontWeight: 700, fontSize: 13 }}>{d._draftLabel || d.title || 'Untitled Draft'}</div>
                      <div style={{ fontSize: 11, color: '#64748b' }}>
                        {d.category || '—'} · {d.branch_name || 'Head Office'} · Saved {formatISTDateTime(d._savedAt)}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                      <button
                        type="button"
                        onClick={() => {
                          setCustomBranchMode(Boolean(d.branch_name && !branchOptions.includes(d.branch_name)));
                          setModalItem({ ...d });
                          setDraftsOpen(false);
                        }}
                        style={{ padding: '5px 11px', borderRadius: 7, border: 'none', background: '#0f766e', color: '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                      >
                        Resume
                      </button>
                      <button
                        type="button"
                        title="Delete Draft"
                        onClick={() => setDrafts(deleteComplianceDraft(tenantId, mode, d._draftId))}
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

      {/* 1-Click Renew Modal */}
      {renewModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <form onSubmit={handleRenewSubmit} style={{ background: 'var(--spc-view-surface, #fff)', color: 'var(--spc-view-ink, #0f172a)', borderRadius: 14, width: '100%', maxWidth: 460, padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800 }}>Renew — {renewModal.item.title}</h3>
              <button type="button" onClick={() => setRenewModal(null)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <div style={{ fontSize: 11, color: '#64748b', marginBottom: 10 }}>
              Previous Expiry: <strong>{formatISTDate(renewModal.item.expiry_date)}</strong> (Old certificate is automatically preserved in Renewal History).
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>New Expiry Date *</label>
                <input required type="date" value={renewModal.newExpiryDate} onChange={(e) => setRenewModal((p) => ({ ...p, newExpiryDate: e.target.value }))} style={inputStyle} />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>Renewal Cost (₹)</label>
                  <input type="number" min="0" value={renewModal.renewalCost} onChange={(e) => setRenewModal((p) => ({ ...p, renewalCost: e.target.value }))} style={inputStyle} />
                </div>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>Payment / Challan Ref</label>
                  <input value={renewModal.paymentReference} onChange={(e) => setRenewModal((p) => ({ ...p, paymentReference: e.target.value }))} style={inputStyle} />
                </div>
              </div>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 10px', borderRadius: 8, border: '1px dashed #cbd5e1', cursor: 'pointer', fontSize: 12 }}>
                <Upload size={13} /> {renewModal.newDocumentName || (uploading ? 'Uploading...' : 'Attach Renewed Certificate PDF')}
                <input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" style={{ display: 'none' }} onChange={(e) => handleUploadProof(e.target.files?.[0], 'renew')} />
              </label>
              <input placeholder="Renewal remarks" value={renewModal.remarks} onChange={(e) => setRenewModal((p) => ({ ...p, remarks: e.target.value }))} style={inputStyle} />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
                <button type="button" onClick={() => setRenewModal(null)} style={{ padding: '7px 12px', borderRadius: 8, border: '1px solid #cbd5e1', background: 'transparent', cursor: 'pointer', fontSize: 12 }}>Cancel</button>
                <button type="submit" disabled={saving || uploading} style={{ padding: '7px 14px', borderRadius: 8, border: 'none', background: '#0f766e', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                  {saving ? 'Renewing...' : 'Confirm Renewal'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Renewal Version History Modal */}
      {historyItem && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div style={{ background: 'var(--spc-view-surface, #fff)', color: 'var(--spc-view-ink, #0f172a)', borderRadius: 14, width: '100%', maxWidth: 560, padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800 }}>Renewal History — {historyItem.title}</h3>
              <button type="button" onClick={() => setHistoryItem(null)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 360, overflowY: 'auto' }}>
              {renewals.filter((r) => r.item_id === historyItem.id).map((h) => (
                <div key={h.id} style={{ border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 9, padding: 10, fontSize: 12 }}>
                  <div style={{ fontWeight: 700 }}>
                    {formatISTDate(h.previous_expiry_date)} ➔ <span style={{ color: '#0f766e' }}>{formatISTDate(h.new_expiry_date)}</span>
                  </div>
                  <div style={{ fontSize: 11, color: '#64748b', marginTop: 3 }}>
                    Cost: {formatINR(h.renewal_cost)} · Ref: {h.payment_reference || '—'} · By {h.renewed_by_name} ({formatISTDate(h.renewed_at)})
                  </div>
                  {h.previous_document_path && (
                    <button type="button" onClick={() => handleOpenDoc(h.previous_document_path)} style={{ marginTop: 6, fontSize: 11, color: '#2563eb', background: 'none', border: 'none', cursor: 'pointer', padding: 0, textDecoration: 'underline' }}>
                      View Archived Previous PDF ({h.previous_document_name || 'Document'})
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
