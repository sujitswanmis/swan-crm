'use client';

import { MobileTableView, useComplianceView } from './ComplianceRecordTiles';
import UniversalFilterBar, { UFB_SELECT_CLASS, UFB_BTN_CLASS } from '@/components/common/UniversalFilterBar';

import React, { useState, useMemo } from 'react';
import { Wrench, Plus, X, Save, CheckCircle2, Download, Upload, Edit3 } from 'lucide-react';
import { formatINR, formatISTDate, formatISTDateTime, getISTTodayISO } from '@/lib/complianceAssets';
import {
  addAssetMaintenanceLog,
  uploadComplianceAssetDocument,
  getComplianceAssetSignedUrl,
  updateAssetMaintenanceLog,
  updateAssetMaintenanceStatus,
} from '@/app/actions/complianceAssets';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import { ExportSplitButton, ImportActionButton, useDataPowers } from '@/components/common/TableDataActions';
import { downloadCsvRows } from '@/utils/excelTemplateBuilder';
import { ColumnResizer, useTableColumnResize } from '@/utils/tableColumnResize';
import { STICKY_TH_BASE_STYLE, useComplianceTablePagination } from './useComplianceTableState';

const MAINT_DEFAULT_WIDTHS = {
  date: 115,
  asset: 210,
  service: 220,
  cost: 110,
  next_due: 130,
  status: 110,
  actions: 140,
};
const MAINT_MIN_WIDTHS = {
  date: 90,
  asset: 140,
  service: 140,
  cost: 80,
  next_due: 100,
  status: 85,
  actions: 110,
};

const inputClass =
  'px-3 py-2 rounded-xl border border-solid border-[var(--spc-view-border,#cbd5e1)] text-[13px] bg-[var(--spc-view-surface,#fff)] text-[var(--spc-view-text,#0f172a)] transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 placeholder:text-[var(--spc-view-muted,#94a3b8)]';
const fullInputClass = `w-full ${inputClass}`;

export default function MaintenanceLogsTab({
  tenantId,
  assets = [],
  maintenanceLogs = [],
  canWrite = false,
  canExport = false,
  onOpenImport = null,
  onReload,
  onToast,
  syncControls = null,
}) {
  const serviceView = useComplianceView('service');
  const { canExport: canExportPower, canImport: canImportPower } = useDataPowers({
    canExportOverride: canExport,
    canImportOverride: canWrite && Boolean(onOpenImport),
  });
  const [showAdd, setShowAdd] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [saving, setSaving] = useState(false);
  const [updatingId, setUpdatingId] = useState(null);
  const [form, setForm] = useState({
    id: null,
    asset_id: '',
    service_type: 'PREVENTIVE',
    service_date: getISTTodayISO(),
    next_due_date: '',
    vendor_name: '',
    odometer_km: '',
    cost_amount: 0,
    invoice_ref: '',
    status: 'COMPLETED',
    description: '',
  });

  const assetById = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (maintenanceLogs || []).filter((m) => {
      if (statusFilter !== 'ALL' && m.status !== statusFilter) return false;
      if (typeFilter !== 'ALL' && m.service_type !== typeFilter) return false;
      if (!q) return true;
      const asset = assetById.get(m.asset_id);
      return (
        String(asset?.asset_tag || '').toLowerCase().includes(q) ||
        String(asset?.asset_name || '').toLowerCase().includes(q) ||
        String(m.vendor_name || '').toLowerCase().includes(q) ||
        String(m.invoice_ref || '').toLowerCase().includes(q) ||
        String(m.description || '').toLowerCase().includes(q)
      );
    });
  }, [maintenanceLogs, search, statusFilter, typeFilter, assetById]);

  const handleExportMaintenanceExcel = async () => {
    if (!canExportPower) return;
    const { exportMaintenanceLogsExcel } = await import('./ComplianceAssetsExcelExport');
    await exportMaintenanceLogsExcel({ maintenanceLogs: filteredLogs, assets });
    onToast(`Exported ${filteredLogs.length} Maintenance Log(s) to Excel.`, 'success');
  };

  const handleExportMaintenanceCsv = () => {
    if (!canExportPower) return;
    const todayIso = getISTTodayISO();
    const headers = [
      { header: 'Asset Tag', key: 'tag' },
      { header: 'Asset Name', key: 'name' },
      { header: 'Service Date', key: 'date' },
      { header: 'Service Type', key: 'type' },
      { header: 'Vendor', key: 'vendor' },
      { header: 'Cost (INR)', key: 'cost' },
      { header: 'Odometer (km)', key: 'km' },
      { header: 'Next Due Date', key: 'next' },
      { header: 'Invoice Ref', key: 'inv' },
      { header: 'Status', key: 'status' },
      { header: 'Recorded By', key: 'recBy' },
      { header: 'Logged At (IST)', key: 'recAt' },
      { header: 'Notes', key: 'desc' },
    ];
    const rows = (filteredLogs || []).map((m) => {
      const asset = assetById.get(m.asset_id);
      return {
        tag: asset?.asset_tag || '',
        name: asset?.asset_name || '',
        date: m.service_date || '',
        type: m.service_type || '',
        vendor: m.vendor_name || '',
        cost: Number(m.cost_amount || 0),
        km: m.odometer_km || '',
        next: m.next_due_date || '',
        inv: m.invoice_ref || '',
        status: m.status || '',
        recBy: m.recorded_by_name || '',
        recAt: formatISTDateTime(m.created_at),
        desc: m.description || '',
      };
    });
    downloadCsvRows({ filename: `Asset-Maintenance-Logs-${todayIso}.csv`, headers, rows });
    onToast(`Exported ${filteredLogs.length} Maintenance Log(s) to CSV.`, 'success');
  };

  const {
    currentPage,
    pageSize,
    totalRecords,
    visibleRows: pagedLogs,
    onPageChange,
    onPageSizeChange,
  } = useComplianceTablePagination(filteredLogs, `maint|${search}|${statusFilter}|${typeFilter}`);
  const { colWidths, resizingCol, handleResizeStart, resetColWidth } = useTableColumnResize(
    'crm_comp_maintenance_widths',
    MAINT_DEFAULT_WIDTHS,
    MAINT_MIN_WIDTHS
  );
  const totalTableMinWidth = Object.values(colWidths).reduce((sum, w) => sum + (Number(w) || 120), 0);

  const handleMarkCompleted = async (log) => {
    setUpdatingId(log.id);
    try {
      const res = await updateAssetMaintenanceStatus({
        logId: log.id,
        status: 'COMPLETED',
        requestedTenantId: tenantId,
      });
      if (res.success) {
        onToast('Maintenance marked COMPLETED and asset status restored.', 'success');
        await onReload();
      } else {
        onToast(res.error || 'Could not update maintenance status.', 'error');
      }
    } finally {
      setUpdatingId(null);
    }
  };

  const [invoiceFile, setInvoiceFile] = useState(null);
  const openCreateModal = () => {
    setInvoiceFile(null);
    setForm({
      id: null,
      asset_id: '',
      service_type: 'PREVENTIVE',
      service_date: getISTTodayISO(),
      next_due_date: '',
      vendor_name: '',
      odometer_km: '',
      cost_amount: 0,
      invoice_ref: '',
      status: 'COMPLETED',
      description: '',
    });
    setShowAdd(true);
  };

  const openEditModal = (m) => {
    setInvoiceFile(null);
    setForm({
      id: m.id,
      asset_id: m.asset_id,
      service_type: m.service_type || 'PREVENTIVE',
      service_date: m.service_date || getISTTodayISO(),
      next_due_date: m.next_due_date || '',
      vendor_name: m.vendor_name || '',
      odometer_km: m.odometer_km ?? '',
      cost_amount: Number(m.cost_amount || 0),
      invoice_ref: m.invoice_ref || '',
      status: m.status || 'COMPLETED',
      description: m.description || '',
    });
    setShowAdd(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = { ...form };
      if (invoiceFile) {
        const fd = new FormData();
        fd.append('folder', 'maintenance');
        fd.append('tenantId', tenantId);
        fd.append('file', invoiceFile);
        const result = await uploadComplianceAssetDocument(fd);
        if (!result?.success) return onToast(result?.error || 'Invoice upload failed.', 'error');
        payload.invoice_doc_path = result.path;
      }
      const res = form.id
        ? await updateAssetMaintenanceLog(payload, tenantId)
        : await addAssetMaintenanceLog(payload, tenantId);
      if (res.success) {
        onToast(form.id ? 'Maintenance log updated.' : 'Maintenance / service log recorded.', 'success');
        setShowAdd(false);
        await onReload();
      } else {
        onToast(res.error || 'Failed to save maintenance log.', 'error');
      }
    } catch {
      onToast('Could not save service. Check the connection and file size.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      {/* Bar 1: Title + Count + Sync + Actions + View Toggle + Primary CTA */}
      <div className="crm-saas-card px-2.5 py-1.5 flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-6 h-6 rounded-md bg-amber-50 text-amber-700 inline-flex items-center justify-center shrink-0">
            <Wrench size={13} />
          </span>
          <span className="text-[13px] font-bold text-[var(--spc-view-text,#0f172a)] whitespace-nowrap">
            Maintenance Logs
          </span>
          <span className="px-2 py-0.5 rounded-md border border-solid border-line bg-raised text-[11.5px] font-semibold text-ink tabular-nums whitespace-nowrap">
            {filteredLogs.length}
          </span>
        </div>
        <div className="flex items-center gap-1.5 flex-wrap ml-auto">
          {syncControls}
          <div className="hidden md:inline-flex items-center gap-1.5">
            <ExportSplitButton
              size="xs"
              label="Export"
              allowExport={canExport}
              filteredCount={filteredLogs.length}
              totalCount={maintenanceLogs.length}
              onExportExcel={handleExportMaintenanceExcel}
              onExportCsv={handleExportMaintenanceCsv}
            />
            <ImportActionButton
              size="xs"
              allowImport={canWrite && Boolean(onOpenImport)}
              label="Import"
              onClick={onOpenImport}
            />
            {serviceView.toggle}
          </div>
          {canWrite && (
            <button
              type="button"
              disabled={!assets.length}
              title={assets.length ? 'Log service' : 'Register an asset first'}
              onClick={openCreateModal}
              className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg border-0 bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer shadow-sm transition-colors whitespace-nowrap disabled:opacity-55 disabled:cursor-not-allowed"
            >
              <Plus size={13} />
              <span className="hidden md:inline">Log Service / Repair</span>
              <span className="md:hidden">Log</span>
            </button>
          )}
        </div>
      </div>

      {/* Bar 2: Single-line Embedded Filters + Table */}
      <div className="crm-saas-card p-2 flex flex-col gap-2">
        <UniversalFilterBar
          variant="embedded"
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search asset tag, vendor, inv..."
          searchAriaLabel="Search maintenance logs"
          filterSheetTitle="Maintenance Filters"
          moreMenuTitle="Maintenance Actions"
          activeFilterCount={(typeFilter !== 'ALL' ? 1 : 0) + (statusFilter !== 'ALL' ? 1 : 0)}
          onReset={() => { setSearch(''); setTypeFilter('ALL'); setStatusFilter('ALL'); }}
          filters={
            <>
              <select aria-label="Service type" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className={UFB_SELECT_CLASS}>
                <option value="ALL">All Service Types</option>
                <option value="PREVENTIVE">Preventive</option>
                <option value="REPAIR">Repair</option>
                <option value="AMC_VISIT">AMC Visit</option>
                <option value="WARRANTY_CLAIM">Warranty Claim</option>
                <option value="VEHICLE_SERVICE">Vehicle Service</option>
                <option value="INSURANCE_RENEWAL">Insurance Renewal</option>
              </select>
              <select aria-label="Service status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={UFB_SELECT_CLASS}>
                <option value="ALL">All Statuses</option>
                <option value="COMPLETED">Completed</option>
                <option value="IN_PROGRESS">In Progress</option>
                <option value="SCHEDULED">Scheduled</option>
              </select>
            </>
          }
          mobileMoreItems={[
            ...(canExportPower ? [{
              key: 'export_excel',
              label: 'Export Excel',
              icon: Download,
              onClick: handleExportMaintenanceExcel
            }] : []),
            ...(canImportPower ? [{
              key: 'import_excel',
              label: 'Import Excel',
              icon: Upload,
              onClick: onOpenImport
            }] : [])
          ]}
        />

        {filteredLogs.length === 0 ? (
          <div className="p-6 text-center rounded-xl border border-dashed border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-raised,#f8fafc)]/50 text-[var(--spc-view-muted,#64748b)] text-xs">{assets.length ? 'No matching maintenance logs.' : 'Register a company asset before logging service.'}</div>
        ) : (
          <div className="border border-solid border-[var(--spc-view-border,#e2e8f0)] rounded-xl overflow-hidden">
            <div className={serviceView.props.view === 'tiles' ? 'overflow-visible' : 'overflow-auto max-h-[calc(100vh-235px)] min-h-[180px]'}>
              <MobileTableView {...serviceView.props}>
              <table data-column-resize-managed="true" className="table-fixed w-full border-collapse text-xs" style={{ minWidth: totalTableMinWidth }}>
                <thead>
                  <tr className="bg-[var(--spc-view-raised,#f8fafc)] text-left text-[11px] font-semibold uppercase tracking-wider text-[var(--spc-view-muted,#64748b)]">
                    <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: colWidths.date, minWidth: MAINT_MIN_WIDTHS.date }}>
                      Date
                      <ColumnResizer colKey="date" isResizing={resizingCol === 'date'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: colWidths.asset, minWidth: MAINT_MIN_WIDTHS.asset }}>
                      Asset
                      <ColumnResizer colKey="asset" isResizing={resizingCol === 'asset'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: colWidths.service, minWidth: MAINT_MIN_WIDTHS.service }}>
                      Service Type / Vendor
                      <ColumnResizer colKey="service" isResizing={resizingCol === 'service'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5 text-right" style={{ ...STICKY_TH_BASE_STYLE, width: colWidths.cost, minWidth: MAINT_MIN_WIDTHS.cost }}>
                      Cost
                      <ColumnResizer colKey="cost" isResizing={resizingCol === 'cost'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: colWidths.next_due, minWidth: MAINT_MIN_WIDTHS.next_due }}>
                      Next Service Due
                      <ColumnResizer colKey="next_due" isResizing={resizingCol === 'next_due'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, ...(canWrite ? { width: colWidths.status } : {}), minWidth: MAINT_MIN_WIDTHS.status }}>
                      Status
                      {canWrite && (
                        <ColumnResizer colKey="status" isResizing={resizingCol === 'status'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                      )}
                    </th>
                    {canWrite && (
                      <th className="px-3 py-2.5 text-right" style={{ ...STICKY_TH_BASE_STYLE, minWidth: MAINT_MIN_WIDTHS.actions }}>
                        Actions
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {pagedLogs.map((m) => {
                  const asset = assetById.get(m.asset_id);
                  return (
                    <tr key={m.id} className="border-0 border-b border-solid border-[var(--spc-view-border,#f1f5f9)] hover:bg-[var(--spc-view-info-bg,#f8fafc)] transition-colors">
                      <td className="px-3 py-2.5 font-semibold tabular-nums whitespace-nowrap">{formatISTDate(m.service_date)}</td>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-[var(--spc-view-text,#0f172a)]">{asset ? `${asset.asset_tag} · ${asset.asset_name}` : 'Asset'}</div>
                        {m.invoice_doc_path && (
                          <button type="button" onClick={async () => {
                            const result = await getComplianceAssetSignedUrl(m.invoice_doc_path, tenantId);
                            if (result.success) window.open(result.url, '_blank', 'noopener,noreferrer');
                            else onToast(result.error, 'error');
                          }} className="mt-0.5 text-[11px] font-semibold text-indigo-600 hover:text-indigo-800 bg-transparent border-0 p-0 underline cursor-pointer">View invoice</button>
                        )}
                        {m.odometer_km && <div className="text-[10px] text-[var(--spc-view-muted,#64748b)] tabular-nums">Odometer: {m.odometer_km} km</div>}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-[var(--spc-view-text,#0f172a)]">{String(m.service_type || '').replace(/_/g, ' ')}</div>
                        <div className="text-[11px] text-[var(--spc-view-muted,#64748b)] mt-0.5">{m.vendor_name || '—'} {m.invoice_ref ? `· Inv ${m.invoice_ref}` : ''}</div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-bold tabular-nums">{formatINR(m.cost_amount)}</td>
                      <td className="px-3 py-2.5 tabular-nums whitespace-nowrap">{formatISTDate(m.next_due_date)}</td>
                      <td className="px-3 py-2.5">
                        <span className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                          m.status === 'COMPLETED'
                            ? 'bg-emerald-50 text-emerald-700'
                            : m.status === 'IN_PROGRESS'
                              ? 'bg-amber-50 text-amber-700'
                              : 'bg-blue-50 text-blue-700'
                        }`}>
                          {m.status}
                        </span>
                      </td>
                      {canWrite && (
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          {m.status !== 'COMPLETED' && (
                            <button
                              type="button"
                              disabled={updatingId === m.id}
                              onClick={() => handleMarkCompleted(m)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-solid border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-800 text-[11px] font-semibold cursor-pointer mr-1.5 transition-colors"
                            >
                              <CheckCircle2 size={11} /> {updatingId === m.id ? 'Updating...' : 'Mark Completed'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditModal(m)}
                            title="Edit Log"
                            className="px-2 py-1 rounded-lg border border-solid border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-surface,#fff)] hover:bg-[var(--spc-view-raised,#f8fafc)] text-[var(--spc-view-text,#0f172a)] cursor-pointer transition-colors"
                          >
                            <Edit3 size={12} />
                          </button>
                        </td>
                      )}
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

      {showAdd && (
        <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-[2px] z-[1000] flex items-center justify-center p-2.5 md:p-4">
          <form onSubmit={handleSave} className="bg-[var(--spc-view-surface,#fff)] text-[var(--spc-view-text,#0f172a)] border border-solid border-[var(--spc-view-border,#e2e8f0)] rounded-2xl shadow-2xl w-full max-w-[520px] p-4 md:p-6">
            <div className="flex justify-between items-center pb-3.5 mb-4 border-0 border-b border-solid border-[var(--spc-view-border,#e2e8f0)]">
              <h3 className="m-0 text-base font-extrabold tracking-tight">{form.id ? 'Edit Asset Service / Repair' : 'Log Asset Service / Repair'}</h3>
              <button type="button" onClick={() => setShowAdd(false)} className="w-8 h-8 rounded-lg inline-flex items-center justify-center bg-transparent hover:bg-[var(--spc-view-raised,#f1f5f9)] text-[var(--spc-view-muted,#64748b)] border-0 cursor-pointer"><X size={18} /></button>
            </div>
            <div className="flex flex-col gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Select Asset *</label>
                <select required disabled={Boolean(form.id)} value={form.asset_id} onChange={(e) => setForm((p) => ({ ...p, asset_id: e.target.value }))} className={fullInputClass}>
                  <option value="">-- Select Company Asset --</option>
                  {assets.map((a) => <option key={a.id} value={a.id}>{a.asset_tag} · {a.asset_name}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Service Type</label>
                  <select value={form.service_type} onChange={(e) => setForm((p) => ({ ...p, service_type: e.target.value }))} className={fullInputClass}>
                    <option value="PREVENTIVE">Preventive Service</option>
                    <option value="REPAIR">Breakdown / Repair</option>
                    <option value="AMC_VISIT">AMC Visit</option>
                    <option value="WARRANTY_CLAIM">Warranty Claim</option>
                    <option value="VEHICLE_SERVICE">Vehicle Servicing</option>
                    <option value="INSURANCE_RENEWAL">Insurance Renewal</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Status</label>
                  <select value={form.status} onChange={(e) => setForm((p) => ({ ...p, status: e.target.value }))} className={fullInputClass}>
                    <option value="COMPLETED">Completed</option>
                    <option value="IN_PROGRESS">In Progress</option>
                    <option value="SCHEDULED">Scheduled</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Service Date</label>
                  <input type="date" value={form.service_date} onChange={(e) => setForm((p) => ({ ...p, service_date: e.target.value }))} className={fullInputClass} />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Next Due Date</label>
                  <input type="date" value={form.next_due_date} onChange={(e) => setForm((p) => ({ ...p, next_due_date: e.target.value }))} className={fullInputClass} />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Vendor / Workshop</label>
                  <input value={form.vendor_name} onChange={(e) => setForm((p) => ({ ...p, vendor_name: e.target.value }))} className={fullInputClass} />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Cost Amount (₹)</label>
                  <input type="number" min="0" value={form.cost_amount} onChange={(e) => setForm((p) => ({ ...p, cost_amount: Number(e.target.value || 0) }))} className={fullInputClass} />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Invoice / Bill Ref</label>
                  <input type="file" aria-label="Invoice attachment" accept=".pdf,.png,.jpeg,.jpg,.webp" onChange={e => setInvoiceFile(e.target.files?.[0] || null)} className="text-[11px] mb-1.5 block w-full" />
                  <input value={form.invoice_ref} onChange={(e) => setForm((p) => ({ ...p, invoice_ref: e.target.value }))} className={fullInputClass} />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Odometer km (Vehicles)</label>
                  <input type="number" min="0" value={form.odometer_km} onChange={(e) => setForm((p) => ({ ...p, odometer_km: e.target.value }))} className={fullInputClass} />
                </div>
              </div>
              <textarea rows={2} placeholder="Work performed / parts replaced..." value={form.description} onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))} className={fullInputClass} />
              <div className="flex justify-end gap-2.5 pt-3 border-0 border-t border-solid border-[var(--spc-view-border,#e2e8f0)]">
                <button type="button" onClick={() => setShowAdd(false)} className="px-4 py-2 rounded-xl border border-solid border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-surface,#fff)] hover:bg-[var(--spc-view-raised,#f8fafc)] text-[var(--spc-view-text,#0f172a)] cursor-pointer text-xs font-semibold">Cancel</button>
                <button type="submit" disabled={saving} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border-0 bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer shadow-sm transition-colors">
                  <Save size={13} /> {saving ? 'Saving...' : 'Save Log'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
