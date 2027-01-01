'use client';

import React, { useMemo, useState } from 'react';
import { Archive, Ban, Check, Edit3, Eye, LogIn, LogOut, Plus, QrCode, XCircle } from 'lucide-react';
import styles from './VisitorGatePass.module.css';
import { DateRangeFilters, StatusBadge, useVgpView, VgpCardList } from './VgpMobileCard';
import UniversalFilterBar, { UFB_SELECT_CLASS } from '@/components/common/UniversalFilterBar';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import { ExportSplitButton } from '@/components/common/TableDataActions';
import { crmConfirm, crmPrompt } from '@/components/common/GlobalAlertDialog';
import { archiveGatePass, transitionVisitorPass } from '@/app/actions/visitorGatePass';
import { downloadCsvRows } from '@/utils/excelTemplateBuilder';
import {
  canVisitorCheckIn,
  canVisitorCheckOut,
  formatISTDateTime,
  getISTDateISOFromValue,
  getStatusMeta,
  VISITOR_TYPES,
} from '@/lib/visitorGatePass';

export default function VisitorPassesTab({
  tenantId = null,
  passes = [],
  perms = {},
  isManager = false,
  onAdd,
  onEdit,
  onView,
  onPrint,
  onDataChanged,
  onToast,
}) {
  const { view, toggle } = useVgpView('visitors');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [branchFilter, setBranchFilter] = useState('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [busyId, setBusyId] = useState('');

  const branchList = useMemo(() => Array.from(new Set(passes.map((p) => p.branch_name).filter(Boolean))), [passes]);

  const [nowMs] = useState(() => Date.now());
  const isPassExpired = (v) =>
    ['PRE_REGISTERED', 'APPROVED'].includes(v.status) &&
    v.valid_until &&
    Date.parse(v.valid_until) < nowMs;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return passes.filter((v) => {
      if (statusFilter !== 'ALL' && v.status !== statusFilter) return false;
      if (typeFilter !== 'ALL' && v.visitor_type !== typeFilter) return false;
      if (branchFilter !== 'ALL' && v.branch_name !== branchFilter) return false;
      if (fromDate || toDate) {
        const d = getISTDateISOFromValue(v.check_in_at || v.expected_arrival || v.created_at);
        if (fromDate && d < fromDate) return false;
        if (toDate && d > toDate) return false;
      }
      if (!q) return true;
      return (
        String(v.pass_code || '').toLowerCase().includes(q) ||
        String(v.visitor_name || '').toLowerCase().includes(q) ||
        String(v.company_name || '').toLowerCase().includes(q) ||
        String(v.host_name || '').toLowerCase().includes(q) ||
        String(v.phone || '').toLowerCase().includes(q) ||
        String(v.vehicle_no || '').toLowerCase().includes(q)
      );
    });
  }, [passes, search, statusFilter, typeFilter, branchFilter, fromDate, toDate]);

  const paged = useMemo(() => filtered.slice((page - 1) * pageSize, page * pageSize), [filtered, page, pageSize]);
  const activeFilters = (statusFilter !== 'ALL' ? 1 : 0) + (typeFilter !== 'ALL' ? 1 : 0) + (branchFilter !== 'ALL' ? 1 : 0) + (fromDate ? 1 : 0) + (toDate ? 1 : 0);

  const act = async (pass, action, label) => {
    let remarks = '';
    if (action === 'REJECT' || action === 'CANCEL') {
      const r = await crmPrompt(`Reason to ${label.toLowerCase()} ${pass.pass_code}?`, '', { title: label });
      if (r === null) return;
      remarks = r;
    } else {
      const ok = await crmConfirm(`${label} visitor pass ${pass.pass_code} (${pass.visitor_name})?`, { title: label });
      if (!ok) return;
    }
    setBusyId(pass.id);
    try {
      const res = await transitionVisitorPass({ requestedTenantId: tenantId, id: pass.id, action, remarks });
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
    const headers = ['Pass Code', 'Visitor', 'Company', 'Type', 'Phone', 'ID Proof', 'Vehicle', 'Persons', 'Host', 'Purpose', 'Branch', 'Gate', 'Status', 'Check In', 'Check Out'];
    const rows = filtered.map((v) => [
      v.pass_code, v.visitor_name, v.company_name || '', v.visitor_type, v.phone || '',
      v.id_proof_type ? `${v.id_proof_type} ****${v.id_proof_last4 || ''}` : '',
      v.vehicle_no || '', v.person_count || 1, v.host_name || '', v.purpose || '',
      v.branch_name || '', v.gate_name || '', v.status,
      formatISTDateTime(v.check_in_at), formatISTDateTime(v.check_out_at),
    ]);
    downloadCsvRows('visitor_passes.csv', headers, rows);
  };

  const doArchive = async (pass) => {
    const ok = await crmConfirm(`Archive visitor pass ${pass.pass_code}? Audit history stays safe.`, { title: 'Archive Pass' });
    if (!ok) return;
    setBusyId(pass.id);
    try {
      const res = await archiveGatePass({ requestedTenantId: tenantId, kind: 'VISITOR', id: pass.id });
      if (!res?.success) return onToast?.(res?.error || 'Could not archive.', 'error');
      onToast?.(`${pass.pass_code} archived.`, 'success');
      onDataChanged?.();
    } finally {
      setBusyId('');
    }
  };

  const renderActions = (v, compact = false) => {
    const canApprove = (isManager || perms.edit) && ['PENDING_APPROVAL', 'PRE_REGISTERED'].includes(v.status);
    const canCancel = perms.edit && !['CHECKED_IN', 'CHECKED_OUT', 'CANCELLED'].includes(v.status);
    const canArchive = perms.delete && !['CHECKED_IN'].includes(v.status);
    return (
      <>
        <button type="button" title="View Details" onClick={() => onView?.(v)} className={styles.actionBtnSm}><Eye size={13} />{!compact && ' View'}</button>
        <button type="button" title="QR / Print" onClick={() => onPrint?.('VISITOR', v)} className={styles.actionBtnSm}><QrCode size={13} />{!compact && ' QR'}</button>
        {perms.edit && !['CHECKED_OUT', 'CANCELLED'].includes(v.status) && (
          <button type="button" title="Edit" onClick={() => onEdit?.(v)} className={styles.actionBtnSm}><Edit3 size={13} />{!compact && ' Edit'}</button>
        )}
        {canApprove && <button type="button" disabled={busyId === v.id} title="Approve" onClick={() => act(v, 'APPROVE', 'Approve')} className={styles.actionBtnSm} style={{ color: '#059669' }}><Check size={13} />{!compact && ' Appr'}</button>}
        {canApprove && <button type="button" disabled={busyId === v.id} title="Reject" onClick={() => act(v, 'REJECT', 'Reject')} className={styles.actionBtnSm} style={{ color: '#dc2626' }}><XCircle size={13} /></button>}
        {perms.edit && canVisitorCheckIn(v) && <button type="button" disabled={busyId === v.id} title="Check In" onClick={() => act(v, 'CHECK_IN', 'Check In')} className={styles.actionBtnSm} style={{ color: '#059669', borderColor: 'rgba(16,185,129,0.4)' }}><LogIn size={13} />{!compact && ' In'}</button>}
        {perms.edit && canVisitorCheckOut(v) && <button type="button" disabled={busyId === v.id} title="Check Out" onClick={() => act(v, 'CHECK_OUT', 'Check Out')} className={styles.actionBtnSm} style={{ color: '#dc2626', borderColor: 'rgba(244,63,94,0.4)' }}><LogOut size={13} />{!compact && ' Out'}</button>}
        {canCancel && <button type="button" disabled={busyId === v.id} title="Cancel" onClick={() => act(v, 'CANCEL', 'Cancel')} className={styles.actionBtnSm}><Ban size={13} /></button>}
        {canArchive && <button type="button" disabled={busyId === v.id} title="Archive" onClick={() => doArchive(v)} className={styles.actionBtnSm} style={{ color: '#be123c' }}><Archive size={13} /></button>}
      </>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <UniversalFilterBar
        searchValue={search}
        onSearchChange={(val) => { setSearch(val); setPage(1); }}
        searchPlaceholder="Search pass code, visitor, company, host, phone, vehicle…"
        activeFilterCount={activeFilters}
        onReset={() => { setSearch(''); setStatusFilter('ALL'); setTypeFilter('ALL'); setBranchFilter('ALL'); setFromDate(''); setToDate(''); setPage(1); }}
        filters={
          <>
            <select className={UFB_SELECT_CLASS} value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}>
              <option value="ALL">All Statuses</option>
              <option value="PRE_REGISTERED">Pre-Registered</option>
              <option value="PENDING_APPROVAL">Pending Approval</option>
              <option value="APPROVED">Approved</option>
              <option value="CHECKED_IN">Inside Now</option>
              <option value="CHECKED_OUT">Checked Out</option>
              <option value="REJECTED">Rejected</option>
              <option value="CANCELLED">Cancelled</option>
            </select>
            <select className={UFB_SELECT_CLASS} value={typeFilter} onChange={(e) => { setTypeFilter(e.target.value); setPage(1); }}>
              <option value="ALL">All Types</option>
              {VISITOR_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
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
        primaryAction={perms.add ? <button type="button" onClick={onAdd} style={primaryBtn}><Plus size={14} /> New Visitor</button> : null}
      />

      {view === 'table' ? (
        <div className={styles.card} style={{ overflow: 'hidden' }}>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', minWidth: 960, borderCollapse: 'collapse', fontSize: 12.5 }}>
              <thead>
                <tr>
                  <th style={thStyle}>Pass Code</th>
                  <th style={thStyle}>Visitor</th>
                  <th style={thStyle}>Host &amp; Purpose</th>
                  <th style={thStyle}>Branch / Gate</th>
                  <th style={thStyle}>In / Out</th>
                  <th style={thStyle}>Status</th>
                  <th style={{ ...thStyle, textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {paged.length === 0 ? (
                  <tr><td colSpan={7} style={{ padding: 28, textAlign: 'center', color: 'var(--spc-view-muted, #64748b)' }}>No visitor passes found.</td></tr>
                ) : paged.map((v) => (
                  <tr key={v.id} style={{ borderTop: '1px solid var(--spc-view-border, #e2e8f0)' }}>
                    <td style={tdStyle}>
                      <div style={{ fontWeight: 800 }}>{v.pass_code}</div>
                      <div style={subText}>{v.visitor_type} · {v.person_count || 1}p</div>
                    </td>
                    <td style={tdStyle}>
                      <div style={{ fontWeight: 700 }}>{v.visitor_name}</div>
                      <div style={subText}>{v.company_name || v.phone || '—'}{v.vehicle_no ? ` · ${v.vehicle_no}` : ''}</div>
                    </td>
                    <td style={tdStyle}>
                      <div style={{ fontWeight: 600 }}>{v.host_name || '—'}</div>
                      <div style={subText}>{v.purpose}</div>
                    </td>
                    <td style={tdStyle}>
                      <div>{v.branch_name}</div>
                      <div style={subText}>{v.gate_name}{v.badge_no ? ` · Badge ${v.badge_no}` : ''}</div>
                    </td>
                    <td style={{ ...tdStyle, fontSize: 11.5 }}>
                      <div>In: {formatISTDateTime(v.check_in_at)}</div>
                      <div style={subText}>Out: {formatISTDateTime(v.check_out_at)}</div>
                    </td>
                    <td style={tdStyle}><StatusBadge status={v.status} labelOverride={isPassExpired(v) ? 'Expired' : ''} toneOverride={isPassExpired(v) ? 'rose' : ''} /></td>
                    <td style={{ ...tdStyle, textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end' }}>{renderActions(v, true)}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <StandardTablePagination currentPage={page} totalRecords={filtered.length} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={(sz) => { setPageSize(sz); setPage(1); }} />
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <VgpCardList
            emptyText="No visitor passes found."
            items={paged.map((v) => {
              const expired = isPassExpired(v);
              const canApprove = (isManager || perms.edit) && ['PENDING_APPROVAL', 'PRE_REGISTERED'].includes(v.status);
              const canCancel = perms.edit && !['CHECKED_IN', 'CHECKED_OUT', 'CANCELLED'].includes(v.status);
              const canArchive = perms.delete && !['CHECKED_IN'].includes(v.status);
              const primaryActions = [];
              if (perms.edit && canVisitorCheckIn(v)) {
                primaryActions.push({ key: 'in', label: 'Check In', icon: LogIn, tone: 'success', disabled: busyId === v.id, onClick: () => act(v, 'CHECK_IN', 'Check In') });
              } else if (perms.edit && canVisitorCheckOut(v)) {
                primaryActions.push({ key: 'out', label: 'Check Out', icon: LogOut, tone: 'danger', disabled: busyId === v.id, onClick: () => act(v, 'CHECK_OUT', 'Check Out') });
              } else if (canApprove) {
                primaryActions.push({ key: 'approve', label: 'Approve', icon: Check, tone: 'success', disabled: busyId === v.id, onClick: () => act(v, 'APPROVE', 'Approve') });
              }
              primaryActions.push({ key: 'view', label: 'Details', icon: Eye, tone: primaryActions.length ? undefined : 'primary', onClick: () => onView?.(v) });
              const moreActions = [
                { key: 'qr', label: 'QR / Print Pass', icon: QrCode, onClick: () => onPrint?.('VISITOR', v) },
                ...(perms.edit && !['CHECKED_OUT', 'CANCELLED'].includes(v.status) ? [{ key: 'edit', label: 'Edit Pass', icon: Edit3, onClick: () => onEdit?.(v) }] : []),
                ...(canApprove ? [{ key: 'reject', label: 'Reject Pass', icon: XCircle, danger: true, disabled: busyId === v.id, onClick: () => act(v, 'REJECT', 'Reject') }] : []),
                ...(canCancel ? [{ key: 'cancel', label: 'Cancel Pass', icon: Ban, disabled: busyId === v.id, onClick: () => act(v, 'CANCEL', 'Cancel') }] : []),
                ...(canArchive ? [{ key: 'archive', label: 'Archive Pass', icon: Archive, danger: true, disabled: busyId === v.id, onClick: () => doArchive(v) }] : []),
              ];
              return {
                key: v.id,
                title: v.visitor_name,
                badges: (
                  <>
                    <span className={`${styles.badge} ${styles.tone_indigo}`} style={{ fontSize: 10.5, padding: '1px 7px' }}>{v.pass_code}</span>
                    <span className={`${styles.badge} ${styles.tone_slate}`} style={{ fontSize: 10.5, padding: '1px 7px' }}>{v.visitor_type} · {v.person_count || 1}p</span>
                  </>
                ),
                statusBadge: <StatusBadge status={v.status} labelOverride={expired ? 'Expired' : ''} toneOverride={expired ? 'rose' : ''} />,
                subtitle: `${v.company_name || v.phone || 'Walk-in'} • Host: ${v.host_name || '—'}`,
                metaLeft: `In: ${formatISTDateTime(v.check_in_at)}`,
                metaRight: v.check_out_at ? `Out: ${formatISTDateTime(v.check_out_at)}` : v.gate_name,
                details: [
                  { label: 'Host', value: v.host_name || '—' },
                  { label: 'Purpose', value: v.purpose || '—' },
                  { label: 'Check In', value: formatISTDateTime(v.check_in_at) },
                  { label: 'Check Out', value: formatISTDateTime(v.check_out_at) },
                  { label: 'Branch / Gate', value: `${v.branch_name || '—'} · ${v.gate_name || '—'}`, wide: true },
                  ...(v.vehicle_no ? [{ label: 'Vehicle', value: v.vehicle_no }] : []),
                  ...(v.badge_no ? [{ label: 'Badge No', value: v.badge_no }] : []),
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
const primaryBtn = { display: 'inline-flex', alignItems: 'center', gap: 6, height: 36, padding: '0 14px', borderRadius: 8, border: 'none', background: 'var(--accent-color, #4f46e5)', color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' };
