'use client';
import styles from './ComplianceAssets.module.css';
import { MobileTableView, useComplianceView, ComplianceBranch, branchLabel } from './ComplianceRecordTiles';
import UniversalFilterBar, { UFB_SELECT_CLASS, UFB_BTN_CLASS } from '@/components/common/UniversalFilterBar';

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
import StandardTablePagination from '@/components/common/StandardTablePagination';
import { ExportSplitButton, ImportActionButton, useDataPowers } from '@/components/common/TableDataActions';
import { downloadCsvRows } from '@/utils/excelTemplateBuilder';
import { ColumnResizer, useTableColumnResize } from '@/utils/tableColumnResize';
import { STICKY_TH_BASE_STYLE, useComplianceTablePagination } from './useComplianceTableState';
import { crmConfirm } from '@/components/common/GlobalAlertDialog';

const VAULT_DEFAULT_WIDTHS = {
  title: 225,
  ref: 210,
  branch: 165,
  expiry: 120,
  value: 115,
  updated: 160,
  health: 112,
  actions: 128,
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

const inputClass =
  'px-3 py-2 rounded-xl border border-solid border-[var(--spc-view-border,#cbd5e1)] text-[13px] bg-[var(--spc-view-surface,#fff)] text-[var(--spc-view-text,#0f172a)] transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 placeholder:text-[var(--spc-view-muted,#94a3b8)]';
const fullInputClass = `w-full ${inputClass}`;

export default function ComplianceVaultTab({
  tenantId,
  draftOwner,
  defaultBranchName = '',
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
  syncControls = null,
}) {
  const vaultView = useComplianceView(mode);
  const { canExport: canExportPower, canImport: canImportPower } = useDataPowers({
    canExportOverride: canExport,
    canImportOverride: canWrite && Boolean(onOpenImport),
  });
  const isContracts = mode === 'contracts';
  const [search, setSearch] = useState('');
  const [tierFilter, setTierFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [kindFilter, setKindFilter] = useState('ALL');
  const [modalItem, setModalItem] = useState(null);
  const draftScope = `${draftOwner}::${mode}`;
  const [draftsOpen, setDraftsOpen] = useState(false);
  const [drafts, setDrafts] = useState(() => readComplianceDrafts(tenantId, draftScope));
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
  }, [items, isContracts, search, tierFilter, categoryFilter, kindFilter, todayIso]);

  const handleExportVaultExcel = async () => {
    if (!canExportPower) return;
    const { exportComplianceVaultExcel } = await import('./ComplianceAssetsExcelExport');
    await exportComplianceVaultExcel({ items: filteredItems, mode });
    onToast(`Exported ${filteredItems.length} ${isContracts ? 'Contract' : 'License'} row(s) to Excel.`, 'success');
  };

  const handleExportVaultCsv = () => {
    if (!canExportPower) return;
    const headers = [
      { header: 'Record Kind', key: 'record_kind' },
      { header: 'Category', key: 'category' },
      { header: 'Title', key: 'title' },
      { header: 'Ref / License No', key: 'reference_number' },
      { header: isContracts ? 'Counterparty / Vendor' : 'Issuing Authority', key: 'party' },
      { header: 'Branch', key: 'branch_name' },
      { header: 'Issue Date', key: 'issue_date' },
      { header: 'Expiry Date', key: 'expiry_date' },
      { header: 'Health Status', key: 'health' },
      { header: 'Workflow Status', key: 'workflow_status' },
      { header: 'Renewal Frequency', key: 'renewal_frequency' },
      { header: 'Notice Days', key: 'notice_period_days' },
      { header: 'Auto Renew', key: 'auto_renew' },
      ...(isContracts ? [{ header: 'Contract Value (INR)', key: 'contract_value' }] : []),
      { header: 'Renewal Est (INR)', key: 'renewal_fee_estimate' },
      { header: 'Owner Name', key: 'owner_name' },
      { header: 'Owner Email', key: 'owner_email' },
      { header: 'Updated By', key: 'updated_by_name' },
      { header: 'Updated At (IST)', key: 'updated_at_ist' },
      { header: 'Notes', key: 'notes' },
    ];
    const rows = (filteredItems || []).map((it) => {
      const h = evaluateExpiryHealth(it.expiry_date, it.workflow_status, todayIso);
      return {
        record_kind: it.record_kind || (isContracts ? 'CONTRACT' : 'LICENSE'),
        category: it.category || '',
        title: it.title || '',
        reference_number: it.reference_number || '',
        party: isContracts ? (it.counterparty_name || it.issuing_authority || '') : (it.issuing_authority || it.counterparty_name || ''),
        branch_name: it.branch_name || 'Head Office',
        issue_date: it.issue_date || '',
        expiry_date: it.expiry_date || '',
        health: h.label,
        workflow_status: it.workflow_status || 'ACTIVE',
        renewal_frequency: it.renewal_frequency || 'ANNUAL',
        notice_period_days: Number(it.notice_period_days ?? 30),
        auto_renew: it.auto_renew ? 'YES' : 'NO',
        contract_value: Number(it.contract_value || 0),
        renewal_fee_estimate: Number(it.renewal_fee_estimate || 0),
        owner_name: it.owner_name || '',
        owner_email: it.owner_email || '',
        updated_by_name: it.updated_by_name || it.created_by_name || '',
        updated_at_ist: formatISTDateTime(it.updated_at || it.created_at),
        notes: it.notes || '',
      };
    });
    downloadCsvRows({
      filename: `${isContracts ? 'Contracts-Renewals' : 'Licenses-Compliance'}-${todayIso}.csv`,
      headers,
      rows,
    });
    onToast(`Exported ${filteredItems.length} ${isContracts ? 'Contract' : 'License'} row(s) to CSV.`, 'success');
  };

  const {
    currentPage,
    pageSize,
    totalRecords,
    visibleRows: pagedItems,
    onPageChange,
    onPageSizeChange,
  } = useComplianceTablePagination(
    filteredItems,
    `${mode}|${search}|${tierFilter}|${categoryFilter}|${kindFilter}`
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
      branch_name: defaultBranchName,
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
    if (!modalItem.branch_name) return onToast('Choose a branch first.', 'error');
    if (!parsedReminderDays.length || unsupportedReminderDays.length) return onToast('Select supported reminder days.', 'error');
    if (!modalItem.expiry_date && modalItem.renewal_frequency !== 'ONE_TIME') return onToast('Add an expiry date or choose One Time.', 'error');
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
          setDrafts(deleteComplianceDraft(tenantId, draftScope, modalItem._draftId));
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
    const nextList = saveComplianceDraft(tenantId, draftScope, modalItem, modalItem.title || modalItem.category || 'Draft');
    if (!nextList) return onToast('Draft could not be saved. Check available browser storage.', 'error');
    setDrafts(nextList);
    setModalItem(null);
    onToast(`Saved draft "${modalItem.title || modalItem.category || 'Untitled'}" locally.`, 'success');
  };

  const handleRenewSubmit = async (e) => {
    e.preventDefault();
    if (!renewModal) return;
    if (renewModal.newExpiryDate <= (renewModal.item.expiry_date || '')) {
      return onToast('New expiry must be later than the previous expiry.', 'error');
    }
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
    <div className="flex flex-col gap-2">
      {/* Bar 1: Title + Count + Sync + Actions + View Toggle + Primary CTA */}
      <div className={`${isContracts && vaultView.compact ? styles.pageHeading : ''} crm-saas-card px-2.5 py-1.5 flex items-center justify-between gap-2 flex-wrap`}>
        <div className="flex items-center gap-2 min-w-0">
          <span className={`w-6 h-6 rounded-md inline-flex items-center justify-center shrink-0 ${
            isContracts ? 'bg-indigo-50 text-indigo-600' : 'bg-teal-50 text-teal-700'
          }`}>
            <FileText size={13} />
          </span>
          <span className="text-[13px] font-bold text-[var(--spc-view-text,#0f172a)] whitespace-nowrap">
            {isContracts ? 'Contracts & Renewals' : 'Licenses & Compliance'}
          </span>
          <span className="px-2 py-0.5 rounded-md border border-solid border-line bg-raised text-[11.5px] font-semibold text-ink tabular-nums whitespace-nowrap">
            {filteredItems.length}
          </span>
        </div>
        <div className="flex items-center gap-1.5 flex-wrap ml-auto">
          {syncControls}
          <div className="hidden md:inline-flex items-center gap-1.5">
            <ExportSplitButton
              size="xs"
              label="Export"
              allowExport={canExport}
              filteredCount={filteredItems.length}
              totalCount={items.filter((it) => (isContracts ? isContractKind(it.record_kind) : !isContractKind(it.record_kind))).length}
              onExportExcel={handleExportVaultExcel}
              onExportCsv={handleExportVaultCsv}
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
            {vaultView.toggle}
          </div>
          {canWrite && (
            <button
              type="button"
              onClick={openNew}
              className={`h-8 inline-flex items-center gap-1.5 px-3 rounded-lg border-0 text-white text-xs font-semibold cursor-pointer shadow-sm transition-colors whitespace-nowrap ${
                isContracts ? 'bg-indigo-600 hover:bg-indigo-700' : 'bg-teal-700 hover:bg-teal-800'
              }`}
            >
              <Plus size={13} />
              <span className="hidden md:inline">{isContracts ? 'Add Contract / Policy' : 'Add License / Compliance'}</span>
              <span className="md:hidden">Add</span>
            </button>
          )}
        </div>
      </div>

      {/* Bar 2: Single-line Embedded Filters + Table */}
      <div className={`${isContracts && vaultView.compact ? styles.listPanel : ''} crm-saas-card p-2 flex flex-col gap-2`}>
        <UniversalFilterBar
          variant="embedded"
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder={isContracts && vaultView.compact ? 'Search contracts' : 'Search title, ref, branch...'}
          searchAriaLabel="Search compliance vault"
          filterSheetTitle={isContracts ? 'Contract Filters' : 'Compliance Filters'}
          moreMenuTitle="Vault Actions"
          activeFilterCount={
            (isContracts && kindFilter !== 'ALL' ? 1 : 0) +
            (categoryFilter !== 'ALL' ? 1 : 0) +
            (tierFilter !== 'ALL' ? 1 : 0)
          }
          onReset={() => {
            setSearch('');
            if (isContracts) setKindFilter('ALL');
            setCategoryFilter('ALL');
            setTierFilter('ALL');
          }}
          filters={
            <>
              {isContracts && (
                <select aria-label="Contract type" value={kindFilter} onChange={(e) => setKindFilter(e.target.value)} className={UFB_SELECT_CLASS}>
                  <option value="ALL">All Types</option>
                  <option value="CONTRACT">Contract</option>
                  <option value="RENT_LEASE">Rent / Lease</option>
                  <option value="INSURANCE">Insurance</option>
                  <option value="AMC">AMC</option>
                  <option value="SUBSCRIPTION">Subscription</option>
                </select>
              )}
              <select aria-label="Category filter" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className={UFB_SELECT_CLASS}>
                <option value="ALL">All Categories</option>
                {filterCategories.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <select aria-label="Status filter" value={tierFilter} onChange={(e) => setTierFilter(e.target.value)} className={UFB_SELECT_CLASS}>
                <option value="ALL">All Statuses</option>
                <option value="EXPIRED">Expired</option>
                <option value="CRITICAL">Critical (≤ 15d)</option>
                <option value="UPCOMING">Upcoming (≤ 60d)</option>
                <option value="HEALTHY">Healthy</option>
              </select>
            </>
          }
          mobileMoreItems={[
            ...(canExportPower ? [{
              key: 'export_excel',
              label: 'Export Excel',
              icon: Download,
              onClick: handleExportVaultExcel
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
        {filteredItems.length === 0 ? (
          <div className="p-6 text-center rounded-xl border border-dashed border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-raised,#f8fafc)]/50 text-[var(--spc-view-muted,#64748b)] text-xs">
            No {isContracts ? 'contracts or policies' : 'licenses or compliance records'} found.
          </div>
        ) : (
          <div className={`${isContracts && vaultView.compact ? styles.listFrame : ''} border border-solid border-[var(--spc-view-border,#e2e8f0)] rounded-xl overflow-hidden`}>
            <div className={vaultView.props.view === 'tiles' ? 'overflow-visible' : 'overflow-auto max-h-[calc(100vh-235px)] min-h-[180px]'}>
              <MobileTableView {...vaultView.props}
                cards={isContracts && vaultView.compact && pagedItems.map(it => ({
                  title: it.title,
                  subtitle: [it.category, it.renewal_frequency, it.auto_renew && 'Auto-renew'].filter(Boolean).join(' · '),
                  meta: `Expiry · ${formatISTDate(it.expiry_date)}`,
                  value: Number(it.contract_value) > 0 ? formatINR(it.contract_value) : null,
                }))}
              >
              <table data-column-resize-managed="true" className="table-fixed w-full border-collapse text-xs" style={{ minWidth: totalTableMinWidth }}>
                <thead>
                  <tr className="bg-[var(--spc-view-raised,#f8fafc)] text-left text-[11px] font-semibold uppercase tracking-wider text-[var(--spc-view-muted,#64748b)]">
                    <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: colWidths.title, minWidth: VAULT_MIN_WIDTHS.title }}>
                      Title &amp; Category
                      <ColumnResizer colKey="title" isResizing={resizingCol === 'title'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: colWidths.ref, minWidth: VAULT_MIN_WIDTHS.ref }}>
                      Ref # / Authority
                      <ColumnResizer colKey="ref" isResizing={resizingCol === 'ref'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: colWidths.branch, minWidth: VAULT_MIN_WIDTHS.branch }}>
                      Branch / Owner
                      <ColumnResizer colKey="branch" isResizing={resizingCol === 'branch'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: colWidths.expiry, minWidth: VAULT_MIN_WIDTHS.expiry }}>
                      Expiry Date (IST)
                      <ColumnResizer colKey="expiry" isResizing={resizingCol === 'expiry'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5 text-right" style={{ ...STICKY_TH_BASE_STYLE, width: colWidths.value, minWidth: VAULT_MIN_WIDTHS.value }}>
                      Value / Est. Fee
                      <ColumnResizer colKey="value" isResizing={resizingCol === 'value'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: colWidths.updated, minWidth: VAULT_MIN_WIDTHS.updated }}>
                      Updated By &amp; Time (IST)
                      <ColumnResizer colKey="updated" isResizing={resizingCol === 'updated'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5 text-center" style={{ ...STICKY_TH_BASE_STYLE, width: colWidths.health, minWidth: VAULT_MIN_WIDTHS.health }}>
                      Health
                      <ColumnResizer colKey="health" isResizing={resizingCol === 'health'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5 text-right" style={{ ...STICKY_TH_BASE_STYLE, minWidth: VAULT_MIN_WIDTHS.actions }}>
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {pagedItems.map((it) => {
                  const histCount = renewals.filter((r) => r.item_id === it.id).length;
                  return (
                    <tr key={it.id} className="border-0 border-b border-solid border-[var(--spc-view-border,#f1f5f9)] hover:bg-[var(--spc-view-info-bg,#f8fafc)] transition-colors">
                      <td data-detail="Contract" className="px-3 py-2.5">
                        <div className="font-semibold text-[var(--spc-view-text,#0f172a)]">{it.title}</div>
                        <div className="text-[11px] text-[var(--spc-view-muted,#64748b)] mt-0.5">
                          {it.category} · {it.renewal_frequency}
                          {it.auto_renew ? ' · Auto-Renew' : ''}
                          {it.notice_period_days ? ` · Notice ${it.notice_period_days}d` : ''}
                        </div>
                      </td>
                      <td data-detail="Reference / authority" className="px-3 py-2.5">
                        <div className="font-semibold text-[var(--spc-view-text,#0f172a)] tabular-nums">{it.reference_number || '—'}</div>
                        <div className="text-[11px] text-[var(--spc-view-muted,#64748b)] mt-0.5">{it.counterparty_name || it.issuing_authority || '—'}</div>
                      </td>
                      <td data-detail="Branch / owner" className="px-3 py-2.5">
                        <div className="font-medium text-[var(--spc-view-text,#0f172a)]">{branchLabel(it.branch_name, branches)}</div>
                        <div className="text-[11px] text-[var(--spc-view-muted,#64748b)] mt-0.5">{it.owner_name || it.owner_email || 'Unassigned'}</div>
                      </td>
                      <td data-detail="Expiry (IST)" className="px-3 py-2.5">
                        <div className="font-semibold text-[var(--spc-view-text,#0f172a)] tabular-nums">{formatISTDate(it.expiry_date)}</div>
                        {isContracts && it.lock_in_date && (
                          <div className="text-[10px] text-[var(--spc-view-muted,#64748b)] tabular-nums">Lock-in: {formatISTDate(it.lock_in_date)}</div>
                        )}
                        {isContracts && it.escalation_date && (
                          <div className="text-[10px] text-amber-700 tabular-nums">Escalation: {formatISTDate(it.escalation_date)}</div>
                        )}
                      </td>
                      <td data-detail="Value / fee" className="px-3 py-2.5 text-right tabular-nums">
                        <div className="font-semibold text-[var(--spc-view-text,#0f172a)]">{Number(it.contract_value || 0) > 0 ? formatINR(it.contract_value) : '—'}</div>
                        {Number(it.renewal_fee_estimate || 0) > 0 && (
                          <div className="text-[10px] text-[var(--spc-view-muted,#64748b)]">Renew: {formatINR(it.renewal_fee_estimate)}</div>
                        )}
                      </td>
                      <td data-detail="Updated (IST)" className="px-3 py-2.5 text-[11px]">
                        <div className="font-semibold text-[var(--spc-view-text,#0f172a)]">{it.updated_by_name || it.created_by_name || 'Admin'}</div>
                        <div className="text-[10px] text-[var(--spc-view-muted,#64748b)] whitespace-nowrap tabular-nums">{formatISTDateTime(it.updated_at || it.created_at)}</div>
                      </td>
                      <td data-card-status="true" className="px-3 py-2.5 text-center">
                        <span
                          className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold border border-solid whitespace-nowrap"
                          style={{ background: it.health.bg, color: it.health.color, borderColor: it.health.border }}
                        >
                          {it.health.label}
                        </span>
                      </td>
                      <td data-card-actions="true" className="px-3 py-2.5 text-right whitespace-nowrap">
                        {it.document_path && (
                          <button type="button" onClick={() => handleOpenDoc(it.document_path)} title={`Open ${it.document_name || 'Document'}`} className="px-2 py-1 rounded-lg border border-solid border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-surface,#fff)] hover:bg-[var(--spc-view-raised,#f8fafc)] text-[var(--spc-view-text,#0f172a)] cursor-pointer mr-1 transition-colors">
                            <ExternalLink size={12} />
                          </button>
                        )}
                        {histCount > 0 && (
                          <button type="button" onClick={() => setHistoryItem(it)} title="Renewal History" className="px-2 py-1 rounded-lg border border-solid border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-surface,#fff)] hover:bg-[var(--spc-view-raised,#f8fafc)] text-[var(--spc-view-text,#0f172a)] cursor-pointer mr-1 text-[11px] transition-colors">
                            <History size={12} />
                          </button>
                        )}
                        {canWrite && (
                          <>
                            <button data-primary="true"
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
                              className="px-2.5 py-1 rounded-lg border border-solid border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-800 text-[11px] font-semibold cursor-pointer mr-1 transition-colors"
                            >
                              <RefreshCw size={11} className="mr-1 align-middle inline" /> Renew
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setModalItem({ ...it });
                              }}
                              title="Edit Record"
                              className="px-2 py-1 rounded-lg border border-solid border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-surface,#fff)] hover:bg-[var(--spc-view-raised,#f8fafc)] text-[var(--spc-view-text,#0f172a)] cursor-pointer mr-1 transition-colors"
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
                              className="px-2 py-1 rounded-lg border border-solid border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-700 cursor-pointer mr-1 transition-colors"
                            >
                              <Clock size={12} />
                            </button>
                            <button data-danger="true"
                              type="button"
                              title="Archive Record"
                              onClick={async () => {
                                if (typeof window !== 'undefined' && !(await crmConfirm(`Archive "${it.title}"? (History remains preserved)`))) return;
                                const res = await archiveComplianceRecord({ entityType: 'compliance_items', recordId: it.id, requestedTenantId: tenantId });
                                if (res.success) {
                                  onToast(`Archived "${it.title}".`, 'success');
                                  await onReload();
                                } else {
                                  onToast(res.error || 'Could not archive record.', 'error');
                                }
                              }}
                              className="px-2 py-1 rounded-lg border border-solid border-red-200 bg-red-50 hover:bg-red-100 text-red-700 cursor-pointer transition-colors"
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

      {/* Add / Edit Item Modal */}
      {modalItem && (
        <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-[2px] z-[1000] flex items-center justify-center p-2.5 md:p-4">
          <form onSubmit={handleSave} className="bg-[var(--spc-view-surface,#fff)] text-[var(--spc-view-text,#0f172a)] border border-solid border-[var(--spc-view-border,#e2e8f0)] rounded-2xl shadow-2xl w-full max-w-[740px] max-h-[90vh] overflow-y-auto p-4 md:p-6">
            <div className="flex justify-between items-center pb-3.5 mb-3.5 border-0 border-b border-solid border-[var(--spc-view-border,#e2e8f0)]">
              <h3 className="m-0 text-base font-extrabold tracking-tight">
                {modalItem.id ? 'Edit Record' : isContracts ? 'Add Contract / Policy / Subscription' : 'Add License / Statutory Compliance'}
              </h3>
              <button type="button" onClick={() => setModalItem(null)} className="w-8 h-8 rounded-lg inline-flex items-center justify-center bg-transparent hover:bg-[var(--spc-view-raised,#f1f5f9)] text-[var(--spc-view-muted,#64748b)] border-0 cursor-pointer transition-colors"><X size={18} /></button>
            </div>
            <div className={`mb-4 px-3 py-2 rounded-xl border border-solid text-xs font-semibold ${
              isContracts ? 'bg-indigo-50/80 border-indigo-200 text-indigo-800' : 'bg-teal-50/80 border-teal-200 text-teal-800'
            }`}>
              {formProfile.badge}
            </div>

            <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3.5 mb-4">
              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Record Type</label>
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
                  className={fullInputClass}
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
                <div className="flex justify-between items-center gap-1.5 mb-1">
                  <label className="text-[11px] font-semibold text-[var(--spc-view-muted,#475569)]">Category ({categories.length})</label>
                  {canWrite && (
                    <span className="text-[10px] text-teal-700 font-semibold">+ Add &amp; Sync inside list</span>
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
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">{formProfile.titleLabel}</label>
                <input required value={modalItem.title} onChange={(e) => setModalItem((p) => ({ ...p, title: e.target.value }))} placeholder={formProfile.titlePlaceholder} className={fullInputClass} />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">{formProfile.refLabel}</label>
                <input value={modalItem.reference_number || ''} onChange={(e) => setModalItem((p) => ({ ...p, reference_number: e.target.value }))} placeholder={formProfile.refPlaceholder} className={fullInputClass} />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">{formProfile.partyLabel}</label>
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
                  className={fullInputClass}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Branch / Plant / Entity</label>
                <ComplianceBranch branches={branches} value={modalItem.branch_name}
                  onChange={name => setModalItem(prev => ({ ...prev, branch_name: name }))} />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">{formProfile.issueDateLabel}</label>
                <input type="date" value={modalItem.issue_date || ''} onChange={(e) => setModalItem((p) => ({ ...p, issue_date: e.target.value }))} className={fullInputClass} />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">{formProfile.expiryDateLabel}</label>
                <input type="date" value={modalItem.expiry_date || ''} onChange={(e) => setModalItem((p) => ({ ...p, expiry_date: e.target.value }))} className={fullInputClass} />
                {suggestedExpiry && suggestedExpiry !== modalItem.expiry_date && (
                  <button
                    type="button"
                    onClick={() => setModalItem((p) => ({ ...p, expiry_date: suggestedExpiry }))}
                    className="mt-1 px-2 py-0.5 rounded-md border border-solid border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[10px] font-semibold cursor-pointer transition-colors"
                  >
                    Auto-fill {formatISTDate(suggestedExpiry)} ({modalItem.renewal_frequency})
                  </button>
                )}
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Renewal Frequency</label>
                <select value={modalItem.renewal_frequency || 'ANNUAL'} onChange={(e) => setModalItem((p) => ({ ...p, renewal_frequency: e.target.value }))} className={fullInputClass}>
                  {['MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'ANNUAL', 'BIENNIAL', 'TRIENNIAL', 'ONE_TIME', 'CUSTOM'].map((f) => <option key={f} value={f}>{f}</option>)}
                </select>
              </div>
              {(formProfile.showRentDates || Boolean(modalItem.lock_in_date || modalItem.escalation_date)) && (
                <>
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">{formProfile.lockInLabel}</label>
                    <input type="date" value={modalItem.lock_in_date || ''} onChange={(e) => setModalItem((p) => ({ ...p, lock_in_date: e.target.value }))} className={fullInputClass} />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">{formProfile.escalationLabel}</label>
                    <input type="date" value={modalItem.escalation_date || ''} onChange={(e) => setModalItem((p) => ({ ...p, escalation_date: e.target.value }))} className={fullInputClass} />
                  </div>
                </>
              )}
              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">{formProfile.valueLabel}</label>
                <input type="number" min="0" value={modalItem.contract_value || 0} onChange={(e) => setModalItem((p) => ({ ...p, contract_value: Number(e.target.value || 0) }))} className={fullInputClass} />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">{formProfile.feeLabel}</label>
                <input type="number" min="0" value={modalItem.renewal_fee_estimate || 0} onChange={(e) => setModalItem((p) => ({ ...p, renewal_fee_estimate: Number(e.target.value || 0) }))} className={fullInputClass} />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Responsible Owner</label>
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
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Escalation Manager</label>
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
                  <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Notice Period (Days)</label>
                  <input type="number" min="0" max="365" value={modalItem.notice_period_days ?? 30} onChange={(e) => setModalItem((p) => ({ ...p, notice_period_days: Number(e.target.value || 0) }))} className={fullInputClass} />
                </div>
              )}
              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Reminder Alerts (Days Before)</label>
                <input
                  value={Array.isArray(modalItem.reminder_days) ? modalItem.reminder_days.join(', ') : (modalItem.reminder_days ?? '60, 30, 15, 7, 1')}
                  onChange={(e) => setModalItem((p) => ({ ...p, reminder_days: e.target.value }))}
                  placeholder="60, 30, 15, 7, 1"
                  className={fullInputClass}
                />
                <div className="flex flex-wrap gap-1 mt-1.5">
                  {[
                    { label: 'Standard', val: [60, 30, 15, 7, 1] },
                    { label: '30/15/7/1', val: [30, 15, 7, 1] },
                    { label: '15/7/1', val: [15, 7, 1] },
                  ].map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => setModalItem((prev) => ({ ...prev, reminder_days: p.val }))}
                      className="px-2 py-0.5 rounded-md border border-solid border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-raised,#f8fafc)] hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-200 text-[10px] font-semibold cursor-pointer text-[var(--spc-view-muted,#334155)] transition-colors"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                {unsupportedReminderDays.length > 0 && (
                  <div className="text-[10px] text-amber-700 font-semibold mt-1">
                    Note: Automated alerts fire on stages 60, 30, 15, 7, 1 days before expiry ({unsupportedReminderDays.join(', ')} unsupported).
                  </div>
                )}
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Workflow Status</label>
                <select value={modalItem.workflow_status || 'ACTIVE'} onChange={(e) => setModalItem((p) => ({ ...p, workflow_status: e.target.value }))} className={fullInputClass}>
                  <option value="ACTIVE">Active</option>
                  <option value="RENEWAL_IN_PROGRESS">Renewal In-Progress</option>
                  <option value="SNOOZED">Snoozed Alerts</option>
                  <option value="ARCHIVED">Archived (Hide from Active)</option>
                </select>
              </div>
              {modalItem.workflow_status === 'SNOOZED' && (
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Snooze Alerts Until</label>
                  <input type="date" value={modalItem.snoozed_until || ''} onChange={(e) => setModalItem((p) => ({ ...p, snoozed_until: e.target.value }))} className={fullInputClass} />
                </div>
              )}
              <div className="flex items-center pt-5">
                <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input type="checkbox" checked={Boolean(modalItem.auto_renew)} onChange={(e) => setModalItem((p) => ({ ...p, auto_renew: e.target.checked }))} />
                  Auto-Renew Clause
                </label>
              </div>
            </div>

            <div className="mb-4 p-3 rounded-xl border border-dashed border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-raised,#f8fafc)]/60 flex items-center justify-between flex-wrap gap-2">
              <div className="text-xs">
                <strong>Certificate / Contract PDF Proof:</strong> <span className="text-[var(--spc-view-muted,#64748b)]">{modalItem.document_name || 'No file attached'}</span>
              </div>
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-solid border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-surface,#fff)] hover:bg-[var(--spc-view-raised,#f1f5f9)] text-[var(--spc-view-text,#0f172a)] text-xs font-semibold cursor-pointer transition-colors">
                <Upload size={13} /> {uploading ? 'Uploading...' : 'Upload PDF / Image'}
                <input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" className="hidden" onChange={(e) => handleUploadProof(e.target.files?.[0], 'item')} />
              </label>
            </div>

            <div className="mb-5">
              <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Notes / Terms</label>
              <textarea rows={2} value={modalItem.notes || ''} onChange={(e) => setModalItem((p) => ({ ...p, notes: e.target.value }))} placeholder={formProfile.notesPlaceholder} className={fullInputClass} />
            </div>

            <div className="flex justify-end gap-2.5 flex-wrap pt-3.5 border-0 border-t border-solid border-[var(--spc-view-border,#e2e8f0)]">
              <button type="button" onClick={() => setModalItem(null)} className="px-4 py-2 rounded-xl border border-solid border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-surface,#fff)] hover:bg-[var(--spc-view-raised,#f8fafc)] text-[var(--spc-view-text,#0f172a)] cursor-pointer text-xs font-semibold transition-colors">Cancel</button>
              {!modalItem.id && (
                <button
                  type="button"
                  disabled={uploading || saving}
                  onClick={handleSaveDraft}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-solid border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-semibold cursor-pointer transition-colors"
                >
                  <FileText size={14} /> Save Draft
                </button>
              )}
              <button type="submit" disabled={saving || uploading} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border-0 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer shadow-sm transition-colors">
                <Save size={14} /> {saving ? 'Saving...' : 'Save Record'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Saved Drafts Drawer/Modal */}
      {draftsOpen && (
        <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-[2px] z-[1050] flex items-center justify-center p-4">
          <div className="bg-[var(--spc-view-surface,#fff)] text-[var(--spc-view-text,#0f172a)] border border-solid border-[var(--spc-view-border,#e2e8f0)] rounded-2xl shadow-2xl w-full max-w-[600px] max-h-[85vh] overflow-y-auto p-6">
            <div className="flex justify-between items-center pb-3.5 mb-4 border-0 border-b border-solid border-[var(--spc-view-border,#e2e8f0)]">
              <h3 className="m-0 text-base font-extrabold tracking-tight">
                Saved {isContracts ? 'Contract' : 'License'} Drafts ({drafts.length})
              </h3>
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
                      <div className="font-semibold text-[13px]">{d._draftLabel || d.title || 'Untitled Draft'}</div>
                      <div className="text-[11px] text-[var(--spc-view-muted,#64748b)] mt-0.5">
                        {d.category || '—'} · {d.branch_name || 'Head Office'} · Saved {formatISTDateTime(d._savedAt)}
                      </div>
                    </div>
                    <div className="flex gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setModalItem({ ...d });
                          setDraftsOpen(false);
                        }}
                        className="px-3 py-1.5 rounded-lg border-0 bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-semibold cursor-pointer transition-colors"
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

      {/* 1-Click Renew Modal */}
      {renewModal && (
        <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-[2px] z-[1000] flex items-center justify-center p-4">
          <form onSubmit={handleRenewSubmit} className="bg-[var(--spc-view-surface,#fff)] text-[var(--spc-view-text,#0f172a)] border border-solid border-[var(--spc-view-border,#e2e8f0)] rounded-2xl shadow-2xl w-full max-w-[480px] p-6">
            <div className="flex justify-between items-center pb-3.5 mb-3.5 border-0 border-b border-solid border-[var(--spc-view-border,#e2e8f0)]">
              <h3 className="m-0 text-[15px] font-extrabold tracking-tight">Renew — {renewModal.item.title}</h3>
              <button type="button" onClick={() => setRenewModal(null)} className="w-8 h-8 rounded-lg inline-flex items-center justify-center bg-transparent hover:bg-[var(--spc-view-raised,#f1f5f9)] text-[var(--spc-view-muted,#64748b)] border-0 cursor-pointer"><X size={18} /></button>
            </div>
            <div className="px-3 py-2 rounded-xl bg-[var(--spc-view-raised,#f8fafc)] border border-solid border-[var(--spc-view-border,#e2e8f0)] text-xs text-[var(--spc-view-muted,#64748b)] mb-4">
              Previous Expiry: <strong className="text-[var(--spc-view-text,#0f172a)]">{formatISTDate(renewModal.item.expiry_date)}</strong> (Old certificate is automatically preserved in Renewal History).
            </div>
            <div className="flex flex-col gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">New Expiry Date *</label>
                <input required type="date" value={renewModal.newExpiryDate} onChange={(e) => setRenewModal((p) => ({ ...p, newExpiryDate: e.target.value }))} className={fullInputClass} />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Renewal Cost (₹)</label>
                  <input type="number" min="0" value={renewModal.renewalCost} onChange={(e) => setRenewModal((p) => ({ ...p, renewalCost: e.target.value }))} className={fullInputClass} />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Payment / Challan Ref</label>
                  <input value={renewModal.paymentReference} onChange={(e) => setRenewModal((p) => ({ ...p, paymentReference: e.target.value }))} className={fullInputClass} />
                </div>
              </div>
              <label className="inline-flex items-center gap-2 px-3 py-2.5 rounded-xl border border-dashed border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-raised,#f8fafc)] hover:bg-[var(--spc-view-info-bg,#f1f5f9)] cursor-pointer text-xs font-medium transition-colors">
                <Upload size={13} /> {renewModal.newDocumentName || (uploading ? 'Uploading...' : 'Attach Renewed Certificate PDF')}
                <input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" className="hidden" onChange={(e) => handleUploadProof(e.target.files?.[0], 'renew')} />
              </label>
              <input placeholder="Renewal remarks" value={renewModal.remarks} onChange={(e) => setRenewModal((p) => ({ ...p, remarks: e.target.value }))} className={fullInputClass} />
              <div className="flex justify-end gap-2.5 pt-3 border-0 border-t border-solid border-[var(--spc-view-border,#e2e8f0)]">
                <button type="button" onClick={() => setRenewModal(null)} className="px-4 py-2 rounded-xl border border-solid border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-surface,#fff)] hover:bg-[var(--spc-view-raised,#f8fafc)] text-[var(--spc-view-text,#0f172a)] cursor-pointer text-xs font-semibold">Cancel</button>
                <button type="submit" disabled={saving || uploading} className="px-4 py-2 rounded-xl border-0 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer shadow-sm transition-colors">
                  {saving ? 'Renewing...' : 'Confirm Renewal'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Renewal Version History Modal */}
      {historyItem && (
        <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-[2px] z-[1000] flex items-center justify-center p-4">
          <div className="bg-[var(--spc-view-surface,#fff)] text-[var(--spc-view-text,#0f172a)] border border-solid border-[var(--spc-view-border,#e2e8f0)] rounded-2xl shadow-2xl w-full max-w-[580px] p-6">
            <div className="flex justify-between items-center pb-3.5 mb-4 border-0 border-b border-solid border-[var(--spc-view-border,#e2e8f0)]">
              <h3 className="m-0 text-[15px] font-extrabold tracking-tight">Renewal History — {historyItem.title}</h3>
              <button type="button" onClick={() => setHistoryItem(null)} className="w-8 h-8 rounded-lg inline-flex items-center justify-center bg-transparent hover:bg-[var(--spc-view-raised,#f1f5f9)] text-[var(--spc-view-muted,#64748b)] border-0 cursor-pointer"><X size={18} /></button>
            </div>
            <div className="flex flex-col gap-2.5 max-h-[380px] overflow-y-auto">
              {renewals.filter((r) => r.item_id === historyItem.id).map((h) => (
                <div key={h.id} className="border border-solid border-[var(--spc-view-border,#e2e8f0)] bg-[var(--spc-view-raised,#f8fafc)]/60 rounded-xl p-3 text-xs">
                  <div className="font-bold tabular-nums">
                    {formatISTDate(h.previous_expiry_date)} ➔ <span className="text-teal-700">{formatISTDate(h.new_expiry_date)}</span>
                  </div>
                  <div className="text-[11px] text-[var(--spc-view-muted,#64748b)] mt-1 tabular-nums">
                    Cost: {formatINR(h.renewal_cost)} · Ref: {h.payment_reference || '—'} · By {h.renewed_by_name} ({formatISTDate(h.renewed_at)})
                  </div>
                  {h.previous_document_path && (
                    <button type="button" onClick={() => handleOpenDoc(h.previous_document_path)} className="mt-2 text-[11px] font-semibold text-indigo-600 hover:text-indigo-800 bg-transparent border-0 cursor-pointer p-0 underline">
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
