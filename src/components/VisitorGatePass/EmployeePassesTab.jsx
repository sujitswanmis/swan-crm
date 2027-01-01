'use client';

import React, { useMemo, useState } from 'react';
import { Archive, Ban, BarChart2, Check, Edit3, Eye, LogIn, LogOut, Plus, QrCode, XCircle } from 'lucide-react';
import styles from './VisitorGatePass.module.css';
import { DateRangeFilters, StatusBadge, useVgpView, VgpCardList } from './VgpMobileCard';
import UniversalFilterBar, { UFB_SELECT_CLASS } from '@/components/common/UniversalFilterBar';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import { ExportSplitButton } from '@/components/common/TableDataActions';
import { crmConfirm, crmPrompt } from '@/components/common/GlobalAlertDialog';
import { archiveGatePass, transitionEmployeePass } from '@/app/actions/visitorGatePass';
import { downloadCsvRows } from '@/utils/excelTemplateBuilder';
import {
  canEmployeeGoOut,
  canEmployeeReturnIn,
  EMP_PASS_TYPES,
  formatDurationMinutes,
  formatISTDateTime,
  getISTDateISOFromValue,
  getStatusMeta,
  isEmployeePassOverdue,
} from '@/lib/visitorGatePass';

export default function EmployeePassesTab({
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
  const { view, toggle } = useVgpView('employee');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [branchFilter, setBranchFilter] = useState('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [showSummary, setShowSummary] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [busyId, setBusyId] = useState('');

  const branchList = useMemo(() => Array.from(new Set(passes.map((p) => p.branch_name).filter(Boolean))), [passes]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return passes.filter((e) => {
      if (statusFilter === 'OVERDUE') {
        if (!isEmployeePassOverdue(e)) return false;
      } else if (statusFilter !== 'ALL' && e.status !== statusFilter) return false;
      if (typeFilter !== 'ALL' && e.pass_type !== typeFilter) return false;
      if (branchFilter !== 'ALL' && e.branch_name !== branchFilter) return false;
      if (fromDate || toDate) {
        const d = getISTDateISOFromValue(e.expected_out_at || e.created_at);
        if (fromDate && d < fromDate) return false;
        if (toDate && d > toDate) return false;
      }
      if (!q) return true;
      return (
        String(e.pass_code || '').toLowerCase().includes(q) ||
        String(e.emp_name || '').toLowerCase().includes(q) ||
        String(e.emp_code || '').toLowerCase().includes(q) ||
        String(e.department || '').toLowerCase().includes(q) ||
        String(e.reason || '').toLowerCase().includes(q) ||
        String(e.destination || '').toLowerCase().includes(q)
      );
    });
  }, [passes, search, statusFilter, typeFilter, branchFilter, fromDate, toDate]);

  const empSummary = useMemo(() => {
    const map = new Map();
    for (const e of filtered) {
      const k = e.emp_code || e.emp_name;
      const prev = map.get(k) || { key: k, emp_name: e.emp_name, emp_code: e.emp_code, department: e.department, count: 0, totalMins: 0, late: 0 };
      prev.count += 1;
      if (Number.isFinite(Number(e.duration_minutes))) prev.totalMins += Number(e.duration_minutes);
      if (isEmployeePassOverdue(e)) prev.late += 1;
      map.set(k, prev);
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count || b.totalMins - a.totalMins);
  }, [filtered]);

  const paged = useMemo(() => filtered.slice((page - 1) * pageSize, page * pageSize), [filtered, page, pageSize]);
  const activeFilters = (statusFilter !== 'ALL' ? 1 : 0) + (typeFilter !== 'ALL' ? 1 : 0) + (branchFilter !== 'ALL' ? 1 : 0) + (fromDate ? 1 : 0) + (toDate ? 1 : 0);

  const act = async (pass, action, label) => {
    let remarks = '';
    if (action === 'REJECT' || action === 'CANCEL') {
      const r = await crmPrompt(`Reason to ${label.toLowerCase()} ${pass.pass_code}?`, '', { title: label });
      if (r === null) return;
      remarks = r;
    } else {
      const ok = await crmConfirm(`${label} employee gate pass ${pass.pass_code} (${pass.emp_name})?`, { title: label });
      if (!ok) return;
    }
    setBusyId(pass.id);
    try {
      const res = await transitionEmployeePass({ requestedTenantId: tenantId, id: pass.id, action, remarks });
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
    const headers = ['Pass Code', 'Emp Code', 'Employee', 'Department', 'Type', 'Will Return', 'Destination', 'Reason', 'Expected Out', 'Expected Return', 'Actual Out', 'Actual In', 'Duration (min)', 'Status'];
    const rows = filtered.map((e) => [
      e.pass_code, e.emp_code || '', e.emp_name, e.department || '', e.pass_type,
      e.will_return ? 'Yes' : 'No', e.destination || '', e.reason || '',
      formatISTDateTime(e.expected_out_at), formatISTDateTime(e.expected_return_at),
      formatISTDateTime(e.actual_out_at), formatISTDateTime(e.actual_in_at),
      e.duration_minutes ?? '', e.status,
    ]);
    downloadCsvRows('employee_gate_passes.csv', headers, rows);
  };

  const doArchive = async (pass) => {
    const ok = await crmConfirm(`Archive employee pass ${pass.pass_code}? Audit history stays safe.`, { title: 'Archive Pass' });
    if (!ok) return;
    setBusyId(pass.id);
    try {
      const res = await archiveGatePass({ requestedTenantId: tenantId, kind: 'EMPLOYEE', id: pass.id });
      if (!res?.success) return onToast?.(res?.error || 'Could not archive.', 'error');
      onToast?.(`${pass.pass_code} archived.`, 'success');
      onDataChanged?.();
    } finally {
      setBusyId('');
    }
  };

  const renderActions = (e, compact = false) => {
    const canApprove = (isManager || perms.edit) && e.status === 'PENDING_APPROVAL';
    const canCancel = perms.edit && !['OUT', 'RETURNED', 'CLOSED_EARLY_EXIT', 'CANCELLED'].includes(e.status);
    const canArchive = perms.delete && !['OUT'].includes(e.status);
    return (
      <>
        <button type="button" title="View Details" onClick={() => onView?.(e)} className={styles.actionBtnSm}><Eye size={13} />{!compact && ' View'}</button>
        <button type="button" title="QR / Print" onClick={() => onPrint?.('EMPLOYEE', e)} className={styles.actionBtnSm}><QrCode size={13} />{!compact && ' QR'}</button>
        {perms.edit && !['OUT', 'RETURNED', 'CLOSED_EARLY_EXIT', 'CANCELLED'].includes(e.status) && (
          <button type="button" title="Edit" onClick={() => onEdit?.(e)} className={styles.actionBtnSm}><Edit3 size={13} />{!compact && ' Edit'}</button>
        )}
        {canApprove && <button type="button" disabled={busyId === e.id} title="Approve" onClick={() => act(e, 'APPROVE', 'Approve')} className={styles.actionBtnSm} style={{ color: '#059669' }}><Check size={13} />{!compact && ' Appr'}</button>}
        {canApprove && <button type="button" disabled={busyId === e.id} title="Reject" onClick={() => act(e, 'REJECT', 'Reject')} className={styles.actionBtnSm} style={{ color: '#dc2626' }}><XCircle size={13} /></button>}
        {perms.edit && canEmployeeGoOut(e) && <button type="button" disabled={busyId === e.id} title="Gate Out" onClick={() => act(e, 'GATE_OUT', 'Mark OUT')} className={styles.actionBtnSm} style={{ color: '#ea580c' }}><LogOut size={13} />{!compact && ' Out'}</button>}
        {perms.edit && canEmployeeReturnIn(e) && <button type="button" disabled={busyId === e.id} title="Gate In" onClick={() => act(e, 'GATE_IN', 'Mark IN')} className={styles.actionBtnSm} style={{ color: '#059669' }}><LogIn size={13} />{!compact && ' In'}</button>}
        {canCancel && <button type="button" disabled={busyId === e.id} title="Cancel" onClick={() => act(e, 'CANCEL', 'Cancel')} className={styles.actionBtnSm}><Ban size={13} /></button>}
        {canArchive && <button type="button" disabled={busyId === e.id} title="Archive" onClick={() => doArchive(e)} className={styles.actionBtnSm} style={{ color: '#be123c' }}><Archive size={13} /></button>}
      </>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className={styles.infoBanner} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span>Employee Gate Passes are tracked independently in this module (Smart Attendance untouched).</span>
        <button type="button" onClick={() => setShowSummary((s) => !s)} className={styles.actionBtnSm} style={{ flex: '0 0 auto' }}>
          <BarChart2 size={13} /> {showSummary ? 'Hide Summary' : 'Out-Time Summary'}
        </button>
      </div>

      {showSummary && (
        <div className={styles.card} style={{ padding: 12 }}>
          <div style={{ fontSize: 13, fontWeight: 800, marginBottom: 8 }}>Employee Out-Time Summary (Filtered Range)</div>
          {empSummary.length === 0 ? (
            <div className={styles.emptyBox}>No employee gate passes in selected range.</div>
          ) : (
            <div className={styles.tileGrid}>
              {empSummary.slice(0, 20).map((s) => (
                <div key={s.key} className={styles.rowBox}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 13 }}>{s.emp_name} {s.emp_code ? `(${s.emp_code})` : ''}</div>
                    <div style={subText}>{s.department || '—'} · {s.count} pass(es){s.late > 0 ? ` · ${s.late} late` : ''}</div>
                  </div>
                  <strong style={{ fontSize: 12.5 }}>{formatDurationMinutes(s.totalMins)}</strong>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <UniversalFilterBar
        searchValue={search}
        onSearchChange={(val) => { setSearch(val); setPage(1); }}
        searchPlaceholder="Search pass code, employee name/code, dept, reason…"
        activeFilterCount={activeFilters}
        onReset={() => { setSearch(''); setStatusFilter('ALL'); setTypeFilter('ALL'); setBranchFilter('ALL'); setFromDate(''); setToDate(''); setPage(1); }}
        filters={
          <>
            <select className={UFB_SELECT_CLASS} value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}>
              <option value="ALL">All Statuses</option>
              <option value="PENDING_APPROVAL">Pending Approval</option>
              <option value="APPROVED">Approved</option>
              <option value="OUT">Outside Gate</option>
              <option value="OVERDUE">Overdue Return</option>
              <option value="RETURNED">Returned</option>
              <option value="CLOSED_EARLY_EXIT">Early Exit Closed</option>
              <option value="REJECTED">Rejected</option>
              <option value="CANCELLED">Cancelled</option>
            </select>
            <select className={UFB_SELECT_CLASS} value={typeFilter} onChange={(e) => { setTypeFilter(e.target.value); setPage(1); }}>
              <option value="ALL">All Pass Types</option>
              {EMP_PASS_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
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
        primaryAction={perms.add ? <button type="button" onClick={onAdd} style={primaryBtn}><Plus size={14} /> New Emp Pass</button> : null}
      />

      {view === 'table' ? (
        <div className={styles.card} style={{ overflow: 'hidden' }}>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', minWidth: 960, borderCollapse: 'collapse', fontSize: 12.5 }}>
              <thead>
                <tr>
                  <th style={thStyle}>Pass Code</th>
                  <th style={thStyle}>Employee</th>
                  <th style={thStyle}>Type &amp; Reason</th>
                  <th style={thStyle}>Expected Window</th>
                  <th style={thStyle}>Actual Out / In</th>
                  <th style={thStyle}>Status</th>
                  <th style={{ ...thStyle, textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {paged.length === 0 ? (
                  <tr><td colSpan={7} style={{ padding: 28, textAlign: 'center', color: 'var(--spc-view-muted, #64748b)' }}>No employee gate passes found.</td></tr>
                ) : paged.map((e) => {
                  const overdue = isEmployeePassOverdue(e);
                  return (
                    <tr key={e.id} style={{ borderTop: '1px solid var(--spc-view-border, #e2e8f0)', background: overdue ? 'rgba(244,63,94,0.06)' : undefined }}>
                      <td style={tdStyle}>
                        <div style={{ fontWeight: 800 }}>{e.pass_code}</div>
                        <div style={subText}>{e.branch_name} · {e.gate_name}</div>
                      </td>
                      <td style={tdStyle}>
                        <div style={{ fontWeight: 700 }}>{e.emp_name}</div>
                        <div style={subText}>{e.emp_code || '—'} · {e.department || '—'}</div>
                      </td>
                      <td style={tdStyle}>
                        <div style={{ fontWeight: 700 }}>{e.pass_type} {!e.will_return && <span style={subText}>(No Return)</span>}</div>
                        <div style={subText}>{e.reason}{e.destination ? ` → ${e.destination}` : ''}</div>
                      </td>
                      <td style={{ ...tdStyle, fontSize: 11.5 }}>
                        <div>Out: {formatISTDateTime(e.expected_out_at)}</div>
                        <div style={{ color: overdue ? '#be123c' : 'var(--spc-view-muted, #64748b)', fontWeight: overdue ? 700 : 400 }}>
                          Ret: {e.will_return ? formatISTDateTime(e.expected_return_at) : 'Early Exit'}
                        </div>
                      </td>
                      <td style={{ ...tdStyle, fontSize: 11.5 }}>
                        <div>Out: {formatISTDateTime(e.actual_out_at)}</div>
                        <div style={subText}>In: {formatISTDateTime(e.actual_in_at)}{e.duration_minutes != null ? ` (${formatDurationMinutes(e.duration_minutes)})` : ''}</div>
                      </td>
                      <td style={tdStyle}><StatusBadge status={e.status} labelOverride={overdue ? 'Late Return' : ''} toneOverride={overdue ? 'rose' : ''} /></td>
                      <td style={{ ...tdStyle, textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end' }}>{renderActions(e, true)}</div>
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
            emptyText="No employee gate passes found."
            items={paged.map((e) => {
              const overdue = isEmployeePassOverdue(e);
              const canApprove = (isManager || perms.edit) && e.status === 'PENDING_APPROVAL';
              const canCancel = perms.edit && !['OUT', 'RETURNED', 'CLOSED_EARLY_EXIT', 'CANCELLED'].includes(e.status);
              const canArchive = perms.delete && !['OUT'].includes(e.status);
              const primaryActions = [];
              if (perms.edit && canEmployeeGoOut(e)) {
                primaryActions.push({ key: 'out', label: 'Mark OUT', icon: LogOut, tone: 'danger', disabled: busyId === e.id, onClick: () => act(e, 'GATE_OUT', 'Mark OUT') });
              } else if (perms.edit && canEmployeeReturnIn(e)) {
                primaryActions.push({ key: 'in', label: 'Mark IN', icon: LogIn, tone: 'success', disabled: busyId === e.id, onClick: () => act(e, 'GATE_IN', 'Mark IN') });
              } else if (canApprove) {
                primaryActions.push({ key: 'approve', label: 'Approve', icon: Check, tone: 'success', disabled: busyId === e.id, onClick: () => act(e, 'APPROVE', 'Approve') });
              }
              primaryActions.push({ key: 'view', label: 'Details', icon: Eye, tone: primaryActions.length ? undefined : 'primary', onClick: () => onView?.(e) });
              const moreActions = [
                { key: 'qr', label: 'QR / Print Pass', icon: QrCode, onClick: () => onPrint?.('EMPLOYEE', e) },
                ...(perms.edit && !['OUT', 'RETURNED', 'CLOSED_EARLY_EXIT', 'CANCELLED'].includes(e.status) ? [{ key: 'edit', label: 'Edit Pass', icon: Edit3, onClick: () => onEdit?.(e) }] : []),
                ...(canApprove ? [{ key: 'reject', label: 'Reject Pass', icon: XCircle, danger: true, disabled: busyId === e.id, onClick: () => act(e, 'REJECT', 'Reject') }] : []),
                ...(canCancel ? [{ key: 'cancel', label: 'Cancel Pass', icon: Ban, disabled: busyId === e.id, onClick: () => act(e, 'CANCEL', 'Cancel') }] : []),
                ...(canArchive ? [{ key: 'archive', label: 'Archive Pass', icon: Archive, danger: true, disabled: busyId === e.id, onClick: () => doArchive(e) }] : []),
              ];
              return {
                key: e.id,
                overdue,
                title: e.emp_name,
                badges: (
                  <>
                    <span className={`${styles.badge} ${styles.tone_indigo}`} style={{ fontSize: 10.5, padding: '1px 7px' }}>{e.pass_code}</span>
                    <span className={`${styles.badge} ${styles.tone_slate}`} style={{ fontSize: 10.5, padding: '1px 7px' }}>{e.pass_type}</span>
                  </>
                ),
                statusBadge: <StatusBadge status={e.status} labelOverride={overdue ? 'Late Return' : ''} toneOverride={overdue ? 'rose' : ''} />,
                subtitle: `${e.department || '—'}${e.reason ? ` • ${e.reason}` : ''}`,
                metaLeft: `Out: ${formatISTDateTime(e.actual_out_at || e.expected_out_at)}`,
                metaRight: e.will_return ? `Due: ${formatISTDateTime(e.expected_return_at)}` : 'Early Exit',
                details: [
                  { label: 'Emp Code', value: e.emp_code || '—' },
                  { label: 'Department', value: e.department || '—' },
                  { label: 'Reason', value: e.reason || '—', wide: true },
                  { label: 'Destination', value: e.destination || '—' },
                  { label: 'Duration', value: e.duration_minutes != null ? formatDurationMinutes(e.duration_minutes) : '—' },
                  { label: 'Actual Out', value: formatISTDateTime(e.actual_out_at) },
                  { label: 'Actual In', value: formatISTDateTime(e.actual_in_at) },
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
