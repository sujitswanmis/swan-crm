'use client';

import { MobileTableView, useComplianceView } from './ComplianceRecordTiles';

import React, { useState, useMemo } from 'react';
import { Wrench, Plus, X, Save, CheckCircle2, Download, Upload, Edit3 } from 'lucide-react';
import { exportMaintenanceLogsExcel } from './ComplianceAssetsExcelExport';
import { formatINR, formatISTDate, getISTTodayISO } from '@/lib/complianceAssets';
import {
  addAssetMaintenanceLog,
  uploadComplianceAssetDocument,
  getComplianceAssetSignedUrl,
  updateAssetMaintenanceLog,
  updateAssetMaintenanceStatus,
} from '@/app/actions/complianceAssets';
import StandardTablePagination from '@/components/common/StandardTablePagination';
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

const inputStyle = {
  width: '100%',
  padding: '7px 10px',
  borderRadius: 8,
  border: '1px solid var(--spc-view-border, #cbd5e1)',
  fontSize: 13,
  background: 'var(--spc-view-surface, #fff)',
  color: 'var(--spc-view-ink, #0f172a)',
};

export default function MaintenanceLogsTab({
  tenantId,
  assets = [],
  maintenanceLogs = [],
  canWrite = false,
  canExport = false,
  onOpenImport = null,
  onReload,
  onToast,
}) {
  const serviceView = useComplianceView('service');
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
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Wrench size={18} color="#b45309" />
            <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>Asset Service, Repair &amp; AMC Maintenance Logs ({filteredLogs.length})</h3>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search asset tag, vendor, inv..."
              style={{ ...inputStyle, width: 200 }}
            />
            <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} style={{ ...inputStyle, width: 155 }}>
              <option value="ALL">All Service Types</option>
              <option value="PREVENTIVE">Preventive</option>
              <option value="REPAIR">Repair</option>
              <option value="AMC_VISIT">AMC Visit</option>
              <option value="WARRANTY_CLAIM">Warranty Claim</option>
              <option value="VEHICLE_SERVICE">Vehicle Service</option>
              <option value="INSURANCE_RENEWAL">Insurance Renewal</option>
            </select>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} style={{ ...inputStyle, width: 140 }}>
              <option value="ALL">All Statuses</option>
              <option value="COMPLETED">Completed</option>
              <option value="IN_PROGRESS">In Progress</option>
              <option value="SCHEDULED">Scheduled</option>
            </select>
            {canExport && (
              <button
                type="button"
                onClick={async () => {
                  await exportMaintenanceLogsExcel({ maintenanceLogs: filteredLogs, assets });
                  onToast(`Exported ${filteredLogs.length} Maintenance Log(s) to Excel.`, 'success');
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
              <button type="button" disabled={!assets.length} title={assets.length ? 'Log service' : 'Register an asset first'} onClick={openCreateModal} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 8, border: 'none', background: '#b45309', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                <Plus size={14} /> Log Service / Repair
              </button>
            )}
            {serviceView.toggle}
          </div>
        </div>

        {filteredLogs.length === 0 ? (
          <div style={{ padding: 28, textAlign: 'center', color: 'var(--spc-view-muted, #64748b)', fontSize: 13 }}>{assets.length ? 'No matching maintenance logs.' : 'Register a company asset before logging service.'}</div>
        ) : (
          <div style={{ border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 10, overflow: 'hidden' }}>
            <div style={serviceView.props.view === 'tiles' ? { overflow: 'visible' } : { overflow: 'auto', maxHeight: 'calc(100vh - 330px)', minHeight: 200 }}>
              <MobileTableView {...serviceView.props}>
              <table data-column-resize-managed="true" style={{ tableLayout: 'fixed', width: '100%', minWidth: totalTableMinWidth, borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                  <tr style={{ textAlign: 'left', color: 'var(--spc-view-muted, #64748b)' }}>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', width: colWidths.date, minWidth: MAINT_MIN_WIDTHS.date }}>
                      Date
                      <ColumnResizer colKey="date" isResizing={resizingCol === 'date'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', width: colWidths.asset, minWidth: MAINT_MIN_WIDTHS.asset }}>
                      Asset
                      <ColumnResizer colKey="asset" isResizing={resizingCol === 'asset'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', width: colWidths.service, minWidth: MAINT_MIN_WIDTHS.service }}>
                      Service Type / Vendor
                      <ColumnResizer colKey="service" isResizing={resizingCol === 'service'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', textAlign: 'right', width: colWidths.cost, minWidth: MAINT_MIN_WIDTHS.cost }}>
                      Cost
                      <ColumnResizer colKey="cost" isResizing={resizingCol === 'cost'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', width: colWidths.next_due, minWidth: MAINT_MIN_WIDTHS.next_due }}>
                      Next Service Due
                      <ColumnResizer colKey="next_due" isResizing={resizingCol === 'next_due'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', ...(canWrite ? { width: colWidths.status } : {}), minWidth: MAINT_MIN_WIDTHS.status }}>
                      Status
                      {canWrite && (
                        <ColumnResizer colKey="status" isResizing={resizingCol === 'status'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                      )}
                    </th>
                    {canWrite && (
                      <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', textAlign: 'right', minWidth: MAINT_MIN_WIDTHS.actions }}>
                        Actions
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {pagedLogs.map((m) => {
                  const asset = assetById.get(m.asset_id);
                  return (
                    <tr key={m.id} style={{ borderBottom: '1px solid var(--spc-view-border, #e2e8f0)' }}>
                      <td style={{ padding: '9px 10px', fontWeight: 600 }}>{formatISTDate(m.service_date)}</td>
                      <td style={{ padding: '9px 10px' }}>
                        <div style={{ fontWeight: 700 }}>{asset ? `${asset.asset_tag} · ${asset.asset_name}` : 'Asset'}</div>
                        {m.invoice_doc_path && <button type="button" onClick={async () => {
                          const result = await getComplianceAssetSignedUrl(m.invoice_doc_path, tenantId);
                          if (result.success) window.open(result.url, '_blank', 'noopener,noreferrer');
                          else onToast(result.error, 'error');
                        }}>View invoice</button>}
                        {m.odometer_km && <div style={{ fontSize: 10, color: '#64748b' }}>Odometer: {m.odometer_km} km</div>}
                      </td>
                      <td style={{ padding: '9px 10px' }}>
                        <div style={{ fontWeight: 600 }}>{String(m.service_type || '').replace(/_/g, ' ')}</div>
                        <div style={{ fontSize: 11, color: '#64748b' }}>{m.vendor_name || '—'} {m.invoice_ref ? `· Inv ${m.invoice_ref}` : ''}</div>
                      </td>
                      <td style={{ padding: '9px 10px', textAlign: 'right', fontWeight: 800 }}>{formatINR(m.cost_amount)}</td>
                      <td style={{ padding: '9px 10px' }}>{formatISTDate(m.next_due_date)}</td>
                      <td style={{ padding: '9px 10px', fontWeight: 700 }}>{m.status}</td>
                      {canWrite && (
                        <td style={{ padding: '9px 10px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                          {m.status !== 'COMPLETED' && (
                            <button
                              type="button"
                              disabled={updatingId === m.id}
                              onClick={() => handleMarkCompleted(m)}
                              style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 10px', borderRadius: 7, border: '1px solid #0f766e', background: '#f0fdfa', color: '#0f766e', fontSize: 11, fontWeight: 700, cursor: 'pointer', marginRight: 5 }}
                            >
                              <CheckCircle2 size={11} /> {updatingId === m.id ? 'Updating...' : 'Mark Completed'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditModal(m)}
                            title="Edit Log"
                            style={{ padding: '4px 7px', borderRadius: 6, border: '1px solid #cbd5e1', background: 'transparent', cursor: 'pointer' }}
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

      {showAdd && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <form onSubmit={handleSave} style={{ background: 'var(--spc-view-surface, #fff)', color: 'var(--spc-view-ink, #0f172a)', borderRadius: 14, width: '100%', maxWidth: 500, padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800 }}>{form.id ? 'Edit Asset Service / Repair' : 'Log Asset Service / Repair'}</h3>
              <button type="button" onClick={() => setShowAdd(false)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Select Asset *</label>
                <select required disabled={Boolean(form.id)} value={form.asset_id} onChange={(e) => setForm((p) => ({ ...p, asset_id: e.target.value }))} style={inputStyle}>
                  <option value="">-- Select Company Asset --</option>
                  {assets.map((a) => <option key={a.id} value={a.id}>{a.asset_tag} · {a.asset_name}</option>)}
                </select>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>Service Type</label>
                  <select value={form.service_type} onChange={(e) => setForm((p) => ({ ...p, service_type: e.target.value }))} style={inputStyle}>
                    <option value="PREVENTIVE">Preventive Service</option>
                    <option value="REPAIR">Breakdown / Repair</option>
                    <option value="AMC_VISIT">AMC Visit</option>
                    <option value="WARRANTY_CLAIM">Warranty Claim</option>
                    <option value="VEHICLE_SERVICE">Vehicle Servicing</option>
                    <option value="INSURANCE_RENEWAL">Insurance Renewal</option>
                  </select>
                </div>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>Status</label>
                  <select value={form.status} onChange={(e) => setForm((p) => ({ ...p, status: e.target.value }))} style={inputStyle}>
                    <option value="COMPLETED">Completed</option>
                    <option value="IN_PROGRESS">In Progress</option>
                    <option value="SCHEDULED">Scheduled</option>
                  </select>
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>Service Date</label>
                  <input type="date" value={form.service_date} onChange={(e) => setForm((p) => ({ ...p, service_date: e.target.value }))} style={inputStyle} />
                </div>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>Next Due Date</label>
                  <input type="date" value={form.next_due_date} onChange={(e) => setForm((p) => ({ ...p, next_due_date: e.target.value }))} style={inputStyle} />
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>Vendor / Workshop</label>
                  <input value={form.vendor_name} onChange={(e) => setForm((p) => ({ ...p, vendor_name: e.target.value }))} style={inputStyle} />
                </div>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>Cost Amount (₹)</label>
                  <input type="number" min="0" value={form.cost_amount} onChange={(e) => setForm((p) => ({ ...p, cost_amount: Number(e.target.value || 0) }))} style={inputStyle} />
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>Invoice / Bill Ref</label>
                  <input type="file" aria-label="Invoice attachment" accept=".pdf,.png,.jpeg,.jpg,.webp" onChange={e => setInvoiceFile(e.target.files?.[0] || null)} />
                <input value={form.invoice_ref} onChange={(e) => setForm((p) => ({ ...p, invoice_ref: e.target.value }))} style={inputStyle} />
                </div>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>Odometer km (Vehicles)</label>
                  <input type="number" min="0" value={form.odometer_km} onChange={(e) => setForm((p) => ({ ...p, odometer_km: e.target.value }))} style={inputStyle} />
                </div>
              </div>
              <textarea rows={2} placeholder="Work performed / parts replaced..." value={form.description} onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))} style={inputStyle} />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" onClick={() => setShowAdd(false)} style={{ padding: '7px 12px', borderRadius: 8, border: '1px solid #cbd5e1', background: 'transparent', cursor: 'pointer', fontSize: 12 }}>Cancel</button>
                <button type="submit" disabled={saving} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '7px 14px', borderRadius: 8, border: 'none', background: '#b45309', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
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
