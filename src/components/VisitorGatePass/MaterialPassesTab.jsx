'use client';

import React, { useMemo, useState } from 'react';
import { Archive, Ban, Check, CheckCircle2, CornerDownLeft, Edit3, Eye, Package, Plus, QrCode, Send, Truck, XCircle } from 'lucide-react';
import styles from './VisitorGatePass.module.css';
import { DateRangeFilters, StatusBadge, useVgpView, VgpCardList } from './VgpMobileCard';
import UniversalFilterBar, { UFB_SELECT_CLASS } from '@/components/common/UniversalFilterBar';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import { ExportSplitButton } from '@/components/common/TableDataActions';
import { crmConfirm, crmPrompt } from '@/components/common/GlobalAlertDialog';
import { archiveGatePass, transitionMaterialPass } from '@/app/actions/visitorGatePass';
import { downloadCsvRows } from '@/utils/excelTemplateBuilder';
import {
  canMaterialDispatchOut,
  canMaterialRecordReturn,
  formatINR,
  formatISTDate,
  getISTDateISOFromValue,
  getStatusMeta,
} from '@/lib/visitorGatePass';

export default function MaterialPassesTab({
  tenantId = null,
  passes = [],
  perms = {},
  isManager = false,
  onAdd,
  onEdit,
  onView,
  onPrint,
  onOpenReturn,
  onDataChanged,
  onToast,
}) {
  const { view, toggle } = useVgpView('materials');
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [branchFilter, setBranchFilter] = useState('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [busyId, setBusyId] = useState('');

  const branchList = useMemo(() => Array.from(new Set(passes.map((p) => p.branch_name).filter(Boolean))), [passes]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return passes.filter((m) => {
      if (typeFilter !== 'ALL' && m.pass_type !== typeFilter) return false;
      if (statusFilter !== 'ALL' && m.status !== statusFilter) return false;
      if (branchFilter !== 'ALL' && m.branch_name !== branchFilter) return false;
      if (fromDate || toDate) {
        const d = getISTDateISOFromValue(m.dispatched_at || m.created_at);
        if (fromDate && d < fromDate) return false;
        if (toDate && d > toDate) return false;
      }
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
  }, [passes, search, typeFilter, statusFilter, branchFilter, fromDate, toDate]);

  const paged = useMemo(() => filtered.slice((page - 1) * pageSize, page * pageSize), [filtered, page, pageSize]);
  const activeFilters = (typeFilter !== 'ALL' ? 1 : 0) + (statusFilter !== 'ALL' ? 1 : 0) + (branchFilter !== 'ALL' ? 1 : 0) + (fromDate ? 1 : 0) + (toDate ? 1 : 0);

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

  const doArchive = async (pass) => {
    const ok = await crmConfirm(`Archive ${pass.pass_type} pass ${pass.pass_code}? Audit history stays safe.`, { title: 'Archive Pass' });
    if (!ok) return;
    setBusyId(pass.id);
    try {
      const res = await archiveGatePass({ requestedTenantId: tenantId, kind: pass.pass_type, id: pass.id });
      if (!res?.success) return onToast?.(res?.error || 'Could not archive.', 'error');
      onToast?.(`${pass.pass_code} archived.`, 'success');
      onDataChanged?.();
    } finally {
      setBusyId('');
    }
  };

  const renderActions = (m, compact = false) => {
    const canSubmit = perms.edit && ['DRAFT', 'REJECTED'].includes(m.status);
    const canApprove = (isManager || perms.edit) && ['DRAFT', 'PENDING_APPROVAL'].includes(m.status);
    const canClose = perms.edit && m.pass_type === 'RGP' && m.status === 'RETURNED';
    const canCancel = perms.edit && !['OUT', 'PARTIALLY_RETURNED', 'RETURNED', 'CLOSED', 'CANCELLED'].includes(m.status);
    const canArchive = perms.delete && !['OUT', 'PARTIALLY_RETURNED'].includes(m.status);
    return (
      <>
        <button type="button" title="View Details" onClick={() => onView?.(m)} className={styles.actionBtnSm}><Eye size={13} />{!compact && ' View'}</button>
        <button type="button" title="QR / Print Challan" onClick={() => onPrint?.(m.pass_type, m)} className={styles.actionBtnSm}><QrCode size={13} />{!compact && ' QR'}</button>
        {perms.edit && ['DRAFT', 'PENDING_APPROVAL', 'REJECTED'].includes(m.status) && (
          <button type="button" title="Edit" onClick={() => onEdit?.(m)} className={styles.actionBtnSm}><Edit3 size={13} />{!compact && ' Edit'}</button>
        )}
        {canSubmit && <button type="button" disabled={busyId === m.id} title="Submit for Approval" onClick={() => act(m, 'SUBMIT', 'Submit')} className={styles.actionBtnSm} style={{ color: '#2563eb' }}><Send size={13} />{!compact && ' Submit'}</button>}
        {canApprove && <button type="button" disabled={busyId === m.id} title="Approve" onClick={() => act(m, 'APPROVE', 'Approve')} className={styles.actionBtnSm} style={{ color: '#059669' }}><Check size={13} />{!compact && ' Appr'}</button>}
        {canApprove && <button type="button" disabled={busyId === m.id} title="Reject" onClick={() => act(m, 'REJECT', 'Reject')} className={styles.actionBtnSm} style={{ color: '#dc2626' }}><XCircle size={13} /></button>}
        {perms.edit && canMaterialDispatchOut(m) && <button type="button" disabled={busyId === m.id} title="Dispatch Out" onClick={() => act(m, 'DISPATCH_OUT', 'Dispatch OUT')} className={styles.actionBtnSm} style={{ color: '#d97706' }}><Truck size={13} />{!compact && ' Dispatch'}</button>}
        {perms.edit && canMaterialRecordReturn(m) && <button type="button" title="Record Return" onClick={() => onOpenReturn?.(m)} className={styles.actionBtnSm} style={{ color: '#059669' }}><CornerDownLeft size={13} />{!compact && ' Return'}</button>}
        {canClose && <button type="button" disabled={busyId === m.id} title="Close Pass" onClick={() => act(m, 'CLOSE', 'Close')} className={styles.actionBtnSm} style={{ color: '#059669' }}><CheckCircle2 size={13} />{!compact && ' Close'}</button>}
        {canCancel && <button type="button" disabled={busyId === m.id} title="Cancel" onClick={() => act(m, 'CANCEL', 'Cancel')} className={styles.actionBtnSm}><Ban size={13} /></button>}
        {canArchive && <button type="button" disabled={busyId === m.id} title="Archive" onClick={() => doArchive(m)} className={styles.actionBtnSm} style={{ color: '#be123c' }}><Archive size={13} /></button>}
      </>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <UniversalFilterBar
        searchValue={search}
        onSearchChange={(val) => { setSearch(val); setPage(1); }}
        searchPlaceholder="Search pass code, party, vehicle, challan/PO, purpose…"
        activeFilterCount={activeFilters}
        onReset={() => { setSearch(''); setTypeFilter('ALL'); setStatusFilter('ALL'); setBranchFilter('ALL'); setFromDate(''); setToDate(''); setPage(1); }}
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
            {branchList.length > 1 && (
              <select className={UFB_SELECT_CLASS} value={branchFilter} onChange={(e) => { setBranchFilter(e.target.value); setPage(1); }}>
                <option value="ALL">All Branches</option>
                {branchList.map((b) => <option key={b} value={b}>{b}</option>)}
              </select>
            )}
            <DateRangeFilters fromDate={fromDate} toDate={toDate} onFromChange={(v) => { setFromDate(v); setPage(1); }} onToChange={(v) => { setToDate(v); setPage(1); }} />
          </>
        }
        actions={<ExportSplitButton onExportCsv={handleExportCsv} filteredCount={filtered.length} totalCount={passes.length} />}
        viewToggle={toggle}
        primaryAction={
          perms.add ? (
            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" onClick={() => onAdd?.('RGP')} style={primaryBtn('#d97706')}><Plus size={14} /> RGP</button>
              <button type="button" onClick={() => onAdd?.('NRGP')} style={primaryBtn('#4f46e5')}><Package size={14} /> NRGP</button>
            </div>
          ) : null
        }
      />

      {view === 'table' ? (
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
                  const overdue = (m.days_overdue || 0) > 0;
                  return (
                    <tr key={m.id} style={{ borderTop: '1px solid var(--spc-view-border, #e2e8f0)', background: overdue ? 'rgba(244,63,94,0.06)' : undefined }}>
                      <td style={tdStyle}>
                        <div style={{ fontWeight: 800 }}>{m.pass_code}</div>
                        <span className={`${styles.badge} ${m.pass_type === 'RGP' ? styles.tone_orange : styles.tone_indigo}`} style={{ fontSize: 10, padding: '1px 6px' }}>{m.pass_type}</span>
                      </td>
                      <td style={tdStyle}>
                        <div style={{ fontWeight: 700 }}>{m.party_name}</div>
                        <div style={subText}>{m.party_company || m.party_type}{m.vehicle_no ? ` · ${m.vehicle_no}` : ''}</div>
                      </td>
                      <td style={tdStyle}>
                        <div>{m.purpose}</div>
                        <div style={subText}>{m.reference_doc_no ? `${m.reference_doc_type}: ${m.reference_doc_no}` : '—'}</div>
                      </td>
                      <td style={tdStyle}>
                        <div style={{ fontWeight: 700 }}>{m.total_items_count} items</div>
                        <div style={subText}>Out: {m.total_qty_out}{m.pass_type === 'RGP' ? ` · Ret: ${m.total_qty_returned}` : ''}</div>
                      </td>
                      <td style={{ ...tdStyle, fontWeight: 700, whiteSpace: 'nowrap' }}>{formatINR(m.total_value)}</td>
                      <td style={{ ...tdStyle, fontSize: 12, color: overdue ? '#be123c' : undefined, fontWeight: overdue ? 800 : 500 }}>
                        {m.pass_type === 'RGP' ? formatISTDate(m.expected_return_date) : '—'}
                        {overdue && <div style={{ fontSize: 10.5 }}>{m.days_overdue}d overdue</div>}
                      </td>
                      <td style={tdStyle}><StatusBadge status={m.status} /></td>
                      <td style={{ ...tdStyle, textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end' }}>{renderActions(m, true)}</div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <StandardTablePagination currentPage={page} totalRecords={filtered.length} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={(sz) => { setPageSize(sz); setPage(1); }} />
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <VgpCardList
            emptyText="No material gate passes found."
            items={paged.map((m) => {
              const overdue = (m.days_overdue || 0) > 0;
              const canSubmit = perms.edit && ['DRAFT', 'REJECTED'].includes(m.status);
              const canApprove = (isManager || perms.edit) && ['DRAFT', 'PENDING_APPROVAL'].includes(m.status);
              const canClose = perms.edit && m.pass_type === 'RGP' && m.status === 'RETURNED';
              const canCancel = perms.edit && !['OUT', 'PARTIALLY_RETURNED', 'RETURNED', 'CLOSED', 'CANCELLED'].includes(m.status);
              const canArchive = perms.delete && !['OUT', 'PARTIALLY_RETURNED'].includes(m.status);
              const primaryActions = [];
              if (perms.edit && canMaterialRecordReturn(m)) {
                primaryActions.push({ key: 'return', label: 'Record Return', icon: CornerDownLeft, tone: 'success', onClick: () => onOpenReturn?.(m) });
              } else if (perms.edit && canMaterialDispatchOut(m)) {
                primaryActions.push({ key: 'dispatch', label: 'Dispatch', icon: Truck, tone: 'primary', disabled: busyId === m.id, onClick: () => act(m, 'DISPATCH_OUT', 'Dispatch OUT') });
              } else if (canApprove) {
                primaryActions.push({ key: 'approve', label: 'Approve', icon: Check, tone: 'success', disabled: busyId === m.id, onClick: () => act(m, 'APPROVE', 'Approve') });
              } else if (canClose) {
                primaryActions.push({ key: 'close', label: 'Close Pass', icon: CheckCircle2, tone: 'success', disabled: busyId === m.id, onClick: () => act(m, 'CLOSE', 'Close') });
              }
              primaryActions.push({ key: 'view', label: 'Details', icon: Eye, tone: primaryActions.length ? undefined : 'primary', onClick: () => onView?.(m) });
              const moreActions = [
                { key: 'qr', label: 'QR / Print Challan', icon: QrCode, onClick: () => onPrint?.(m.pass_type, m) },
                ...(perms.edit && ['DRAFT', 'PENDING_APPROVAL', 'REJECTED'].includes(m.status) ? [{ key: 'edit', label: 'Edit Pass', icon: Edit3, onClick: () => onEdit?.(m) }] : []),
                ...(canSubmit ? [{ key: 'submit', label: 'Submit for Approval', icon: Send, disabled: busyId === m.id, onClick: () => act(m, 'SUBMIT', 'Submit') }] : []),
                ...(canApprove ? [{ key: 'reject', label: 'Reject Pass', icon: XCircle, danger: true, disabled: busyId === m.id, onClick: () => act(m, 'REJECT', 'Reject') }] : []),
                ...(canCancel ? [{ key: 'cancel', label: 'Cancel Pass', icon: Ban, disabled: busyId === m.id, onClick: () => act(m, 'CANCEL', 'Cancel') }] : []),
                ...(canArchive ? [{ key: 'archive', label: 'Archive Pass', icon: Archive, danger: true, disabled: busyId === m.id, onClick: () => doArchive(m) }] : []),
              ];
              return {
                key: m.id,
                overdue,
                title: m.party_name,
                badges: (
                  <>
                    <span className={`${styles.badge} ${styles.tone_slate}`} style={{ fontSize: 10.5, padding: '1px 7px' }}>{m.pass_code}</span>
                    <span className={`${styles.badge} ${m.pass_type === 'RGP' ? styles.tone_orange : styles.tone_indigo}`} style={{ fontSize: 10.5, padding: '1px 7px' }}>{m.pass_type}</span>
                  </>
                ),
                statusBadge: <StatusBadge status={m.status} />,
                subtitle: `${m.purpose || 'Material dispatch'} • ${m.total_items_count} item(s) / Qty ${m.total_qty_out}`,
                metaLeft: m.pass_type === 'RGP' ? `Due: ${formatISTDate(m.expected_return_date)}${overdue ? ` (${m.days_overdue}d late)` : ''}` : (m.vehicle_no || m.gate_name || '—'),
                metaRight: formatINR(m.total_value),
                details: [
                  { label: 'Company', value: m.party_company || m.party_type || '—' },
                  { label: 'Vehicle', value: m.vehicle_no || '—' },
                  { label: 'Qty Out / Ret', value: `${m.total_qty_out}${m.pass_type === 'RGP' ? ` / ${m.total_qty_returned}` : ''}` },
                  { label: 'Est. Value', value: formatINR(m.total_value) },
                  { label: 'Reference', value: m.reference_doc_no ? `${m.reference_doc_type}: ${m.reference_doc_no}` : '—', wide: true },
                  { label: 'Branch / Gate', value: `${m.branch_name || '—'} · ${m.gate_name || '—'}`, wide: true },
                ],
                primaryActions,
                moreActions,
              };
            })}
          />
          <div className={styles.card} style={{ padding: '4px 10px' }}>
            <StandardTablePagination currentPage={page} totalRecords={filtered.length} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={(sz) => { setPageSize(sz); setPage(1); }} />
          </div>
        </div>
      )}
    </div>
  );
}

const thStyle = { padding: '9px 10px', textAlign: 'left', fontSize: 11.5, fontWeight: 800, color: 'var(--spc-view-muted, #475569)', whiteSpace: 'nowrap' };
const tdStyle = { padding: '9px 10px', verticalAlign: 'middle' };
const subText = { fontSize: 11.5, color: 'var(--spc-view-muted, #64748b)' };
const primaryBtn = (bg) => ({ display: 'inline-flex', alignItems: 'center', gap: 5, height: 36, padding: '0 12px', borderRadius: 8, border: 'none', background: bg, color: '#fff', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' });
