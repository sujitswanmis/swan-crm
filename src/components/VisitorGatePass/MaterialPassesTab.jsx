'use client';

import React, { useMemo, useState } from 'react';
import { Check, CornerDownLeft, Edit3, Package, Plus, QrCode, Truck, XCircle } from 'lucide-react';
import styles from './VisitorGatePass.module.css';
import UniversalFilterBar, { UFB_SELECT_CLASS } from '@/components/common/UniversalFilterBar';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import { ExportSplitButton } from '@/components/common/TableDataActions';
import { crmConfirm, crmPrompt } from '@/components/common/GlobalAlertDialog';
import { transitionMaterialPass } from '@/app/actions/visitorGatePass';
import { downloadCsvRows } from '@/utils/excelTemplateBuilder';
import {
  canMaterialDispatchOut,
  canMaterialRecordReturn,
  formatINR,
  formatISTDate,
  getStatusMeta,
} from '@/lib/visitorGatePass';

const TONE = {
  emerald: { bg: '#ecfdf5', text: '#047857', border: '#a7f3d0' },
  amber: { bg: '#fffbeb', text: '#b45309', border: '#fde68a' },
  orange: { bg: '#fff7ed', text: '#c2410c', border: '#fed7aa' },
  rose: { bg: '#fff1f2', text: '#be123c', border: '#fecdd3' },
  indigo: { bg: '#eef2ff', text: '#4338ca', border: '#c7d2fe' },
  slate: { bg: '#f1f5f9', text: '#334155', border: '#cbd5e1' },
};

export default function MaterialPassesTab({
  tenantId = null,
  passes = [],
  perms = {},
  isManager = false,
  onAdd,
  onEdit,
  onPrint,
  onOpenReturn,
  onDataChanged,
  onToast,
}) {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [busyId, setBusyId] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return passes.filter((m) => {
      if (typeFilter !== 'ALL' && m.pass_type !== typeFilter) return false;
      if (statusFilter !== 'ALL' && m.status !== statusFilter) return false;
      if (!q) return true;
      return (
        String(m.pass_code || '').toLowerCase().includes(q) ||
        String(m.party_name || '').toLowerCase().includes(q) ||
        String(m.party_company || '').toLowerCase().includes(q) ||
        String(m.vehicle_no || '').toLowerCase().includes(q) ||
        String(m.reference_doc_no || '').toLowerCase().includes(q) ||
        String(m.purpose || '').toLowerCase().includes(q)
      );
    });
  }, [passes, search, typeFilter, statusFilter]);

  const paged = useMemo(() => filtered.slice((page - 1) * pageSize, page * pageSize), [filtered, page, pageSize]);

  const act = async (pass, action, label) => {
    let remarks = '';
    if (action === 'REJECT' || action === 'CANCEL') {
      const r = await crmPrompt(`Reason to ${label.toLowerCase()} ${pass.pass_code}?`, '', { title: label });
      if (r === null) return;
      remarks = r;
    } else {
      const ok = await crmConfirm(`${label} ${pass.pass_type} pass ${pass.pass_code} (${pass.party_name})?`, { title: label });
      if (!ok) return;
    }
    setBusyId(pass.id);
    try {
      const res = await transitionMaterialPass({ requestedTenantId: tenantId, id: pass.id, action, remarks });
      if (!res?.success) {
        onToast?.(res?.error || 'Action failed.', 'error');
        return;
      }
      onToast?.(`${pass.pass_code}: ${getStatusMeta(res.pass.status).label}`, 'success');
      onDataChanged?.();
    } finally {
      setBusyId('');
    }
  };

  const handleExportCsv = () => {
    const headers = ['Pass Code', 'Type', 'Party', 'Company', 'Branch', 'Gate', 'Vehicle', 'Ref Doc', 'Items', 'Qty Out', 'Qty Returned', 'Value (INR)', 'Due Date', 'Status'];
    const rows = filtered.map((m) => [
      m.pass_code, m.pass_type, m.party_name, m.party_company || '', m.branch_name || '', m.gate_name || '',
      m.vehicle_no || '', `${m.reference_doc_type || ''}:${m.reference_doc_no || ''}`,
      m.total_items_count || 0, m.total_qty_out || 0, m.total_qty_returned || 0, m.total_value || 0,
      m.expected_return_date ? formatISTDate(m.expected_return_date) : '', m.status,
    ]);
    downloadCsvRows('material_gate_passes.csv', headers, rows);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <UniversalFilterBar
        searchValue={search}
        onSearchChange={(val) => { setSearch(val); setPage(1); }}
        searchPlaceholder="Search pass code, party, vehicle, challan/PO, purpose…"
        activeFilterCount={(typeFilter !== 'ALL' ? 1 : 0) + (statusFilter !== 'ALL' ? 1 : 0)}
        onReset={() => { setSearch(''); setTypeFilter('ALL'); setStatusFilter('ALL'); setPage(1); }}
        filters={
          <>
            <select className={UFB_SELECT_CLASS} value={typeFilter} onChange={(e) => { setTypeFilter(e.target.value); setPage(1); }}>
              <option value="ALL">RGP + NRGP</option>
              <option value="RGP">RGP (Returnable)</option>
              <option value="NRGP">NRGP (Non-Returnable)</option>
            </select>
            <select className={UFB_SELECT_CLASS} value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}>
              <option value="ALL">All Statuses</option>
              <option value="DRAFT">Draft</option>
              <option value="PENDING_APPROVAL">Pending Approval</option>
              <option value="APPROVED">Approved</option>
              <option value="OUT">Outside Gate</option>
              <option value="PARTIALLY_RETURNED">Partially Returned</option>
              <option value="RETURNED">Returned</option>
              <option value="CLOSED">Closed</option>
              <option value="REJECTED">Rejected</option>
              <option value="CANCELLED">Cancelled</option>
            </select>
          </>
        }
        actions={<ExportSplitButton onExportCsv={handleExportCsv} filteredCount={filtered.length} totalCount={passes.length} />}
        primaryAction={
          perms.add ? (
            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" onClick={() => onAdd?.('RGP')} style={primaryBtn('#d97706')}><Plus size={14} /> New RGP</button>
              <button type="button" onClick={() => onAdd?.('NRGP')} style={primaryBtn('#4f46e5')}><Package size={14} /> New NRGP</button>
            </div>
          ) : null
        }
      />

      <div className={styles.card} style={{ overflow: 'hidden' }}>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', minWidth: 980, borderCollapse: 'collapse', fontSize: 12.5 }}>
            <thead>
              <tr>
                <th style={thStyle}>Pass Code</th>
                <th style={thStyle}>Party / Vendor</th>
                <th style={thStyle}>Purpose &amp; Ref</th>
                <th style={thStyle}>Items / Qty</th>
                <th style={thStyle}>Est. Value</th>
                <th style={thStyle}>Return Due</th>
                <th style={thStyle}>Status</th>
                <th style={{ ...thStyle, textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {paged.length === 0 ? (
                <tr><td colSpan={8} style={{ padding: 28, textAlign: 'center', color: 'var(--spc-view-muted, #64748b)' }}>No material gate passes found.</td></tr>
              ) : paged.map((m) => {
                const meta = getStatusMeta(m.status);
                const c = TONE[meta.tone] || TONE.slate;
                const overdue = (m.days_overdue || 0) > 0;
                const canApprove = (isManager || perms.edit) && ['DRAFT', 'PENDING_APPROVAL'].includes(m.status);
                return (
                  <tr key={m.id} style={{ borderTop: '1px solid var(--spc-view-border, #e2e8f0)' }}>
                    <td style={tdStyle}>
                      <div style={{ fontWeight: 800 }}>{m.pass_code}</div>
                      <span style={{ fontSize: 10.5, fontWeight: 800, padding: '1px 6px', borderRadius: 4, background: m.pass_type === 'RGP' ? '#ffedd5' : '#e0e7ff', color: m.pass_type === 'RGP' ? '#9a3412' : '#3730a3' }}>
                        {m.pass_type}
                      </span>
                    </td>
                    <td style={tdStyle}>
                      <div style={{ fontWeight: 700 }}>{m.party_name}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--spc-view-muted, #64748b)' }}>{m.party_company || m.party_type}{m.vehicle_no ? ` · ${m.vehicle_no}` : ''}</div>
                    </td>
                    <td style={tdStyle}>
                      <div>{m.purpose}</div>
                      <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)' }}>{m.reference_doc_no ? `${m.reference_doc_type}: ${m.reference_doc_no}` : '—'}</div>
                    </td>
                    <td style={tdStyle}>
                      <div style={{ fontWeight: 700 }}>{m.total_items_count} items</div>
                      <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)' }}>
                        Out: {m.total_qty_out}{m.pass_type === 'RGP' ? ` · Ret: ${m.total_qty_returned}` : ''}
                      </div>
                    </td>
                    <td style={{ ...tdStyle, fontWeight: 700, whiteSpace: 'nowrap' }}>{formatINR(m.total_value)}</td>
                    <td style={{ ...tdStyle, fontSize: 12, color: overdue ? '#be123c' : undefined, fontWeight: overdue ? 800 : 500 }}>
                      {m.pass_type === 'RGP' ? formatISTDate(m.expected_return_date) : '—'}
                      {overdue && <div style={{ fontSize: 10.5 }}>{m.days_overdue}d overdue</div>}
                    </td>
                    <td style={tdStyle}>
                      <span style={{ padding: '2px 8px', borderRadius: 999, fontSize: 11, fontWeight: 700, background: c.bg, color: c.text, border: `1px solid ${c.border}`, whiteSpace: 'nowrap' }}>{meta.label}</span>
                    </td>
                    <td style={{ ...tdStyle, textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', gap: 5, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                        <button type="button" title="QR / Print Challan" onClick={() => onPrint?.(m.pass_type, m)} style={iconBtn}><QrCode size={13} /></button>
                        {perms.edit && ['DRAFT', 'PENDING_APPROVAL', 'REJECTED'].includes(m.status) && (
                          <button type="button" title="Edit" onClick={() => onEdit?.(m)} style={iconBtn}><Edit3 size={13} /></button>
                        )}
                        {canApprove && <button type="button" disabled={busyId === m.id} title="Approve" onClick={() => act(m, 'APPROVE', 'Approve')} style={{ ...iconBtn, color: '#059669' }}><Check size={13} /></button>}
                        {canApprove && <button type="button" disabled={busyId === m.id} title="Reject" onClick={() => act(m, 'REJECT', 'Reject')} style={{ ...iconBtn, color: '#dc2626' }}><XCircle size={13} /></button>}
                        {perms.edit && canMaterialDispatchOut(m) && (
                          <button type="button" disabled={busyId === m.id} title="Dispatch Out" onClick={() => act(m, 'DISPATCH_OUT', 'Dispatch OUT')} style={{ ...iconBtn, color: '#d97706' }}><Truck size={13} /></button>
                        )}
                        {perms.edit && canMaterialRecordReturn(m) && (
                          <button type="button" title="Record Return" onClick={() => onOpenReturn?.(m)} style={{ ...iconBtn, color: '#059669' }}><CornerDownLeft size={13} /></button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <StandardTablePagination
          currentPage={page}
          totalRecords={filtered.length}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={(sz) => { setPageSize(sz); setPage(1); }}
        />
      </div>
    </div>
  );
}

const thStyle = { padding: '9px 10px', textAlign: 'left', fontSize: 11.5, fontWeight: 800, color: 'var(--spc-view-muted, #475569)', whiteSpace: 'nowrap' };
const tdStyle = { padding: '9px 10px', verticalAlign: 'middle' };
const iconBtn = { display: 'inline-flex', alignItems: 'center', gap: 4, padding: '5px 7px', borderRadius: 7, border: '1px solid var(--spc-view-border, #cbd5e1)', background: 'transparent', color: 'inherit', fontSize: 11.5, fontWeight: 600, cursor: 'pointer' };
const primaryBtn = (bg) => ({ display: 'inline-flex', alignItems: 'center', gap: 5, height: 36, padding: '0 12px', borderRadius: 8, border: 'none', background: bg, color: '#fff', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' });
