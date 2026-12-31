'use client';

import React, { useMemo, useState } from 'react';
import { Check, Edit3, LogIn, LogOut, Plus, QrCode, XCircle } from 'lucide-react';
import styles from './VisitorGatePass.module.css';
import UniversalFilterBar, { UFB_SELECT_CLASS } from '@/components/common/UniversalFilterBar';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import { ExportSplitButton } from '@/components/common/TableDataActions';
import { crmConfirm, crmPrompt } from '@/components/common/GlobalAlertDialog';
import { transitionEmployeePass } from '@/app/actions/visitorGatePass';
import { downloadCsvRows } from '@/utils/excelTemplateBuilder';
import {
  canEmployeeGoOut,
  canEmployeeReturnIn,
  EMP_PASS_TYPES,
  formatDurationMinutes,
  formatISTDateTime,
  getStatusMeta,
  isEmployeePassOverdue,
} from '@/lib/visitorGatePass';

const TONE = {
  emerald: { bg: '#ecfdf5', text: '#047857', border: '#a7f3d0' },
  amber: { bg: '#fffbeb', text: '#b45309', border: '#fde68a' },
  orange: { bg: '#fff7ed', text: '#c2410c', border: '#fed7aa' },
  rose: { bg: '#fff1f2', text: '#be123c', border: '#fecdd3' },
  indigo: { bg: '#eef2ff', text: '#4338ca', border: '#c7d2fe' },
  slate: { bg: '#f1f5f9', text: '#334155', border: '#cbd5e1' },
};

export default function EmployeePassesTab({
  tenantId = null,
  passes = [],
  perms = {},
  isManager = false,
  onAdd,
  onEdit,
  onPrint,
  onDataChanged,
  onToast,
}) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [busyId, setBusyId] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return passes.filter((e) => {
      if (statusFilter === 'OVERDUE') {
        if (!isEmployeePassOverdue(e)) return false;
      } else if (statusFilter !== 'ALL' && e.status !== statusFilter) return false;
      if (typeFilter !== 'ALL' && e.pass_type !== typeFilter) return false;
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
  }, [passes, search, statusFilter, typeFilter]);

  const paged = useMemo(() => filtered.slice((page - 1) * pageSize, page * pageSize), [filtered, page, pageSize]);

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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ padding: '8px 12px', borderRadius: 10, background: 'var(--spc-view-info-bg, #eff6ff)', border: '1px solid var(--spc-view-info-border, #bfdbfe)', fontSize: 12, color: 'var(--spc-view-info, #1d4ed8)', fontWeight: 600 }}>
        Employee Gate Passes are tracked independently in this module. Smart Attendance records remain untouched.
      </div>

      <UniversalFilterBar
        searchValue={search}
        onSearchChange={(val) => { setSearch(val); setPage(1); }}
        searchPlaceholder="Search pass code, employee name/code, dept, reason…"
        activeFilterCount={(statusFilter !== 'ALL' ? 1 : 0) + (typeFilter !== 'ALL' ? 1 : 0)}
        onReset={() => { setSearch(''); setStatusFilter('ALL'); setTypeFilter('ALL'); setPage(1); }}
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
          </>
        }
        actions={<ExportSplitButton onExportCsv={handleExportCsv} filteredCount={filtered.length} totalCount={passes.length} />}
        primaryAction={
          perms.add ? (
            <button type="button" onClick={onAdd} style={primaryBtn}>
              <Plus size={14} /> New Employee Pass
            </button>
          ) : null
        }
      />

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
                const meta = getStatusMeta(e.status);
                const c = TONE[overdue ? 'rose' : meta.tone] || TONE.slate;
                const canApprove = (isManager || perms.edit) && e.status === 'PENDING_APPROVAL';
                return (
                  <tr key={e.id} style={{ borderTop: '1px solid var(--spc-view-border, #e2e8f0)', background: overdue ? 'rgba(255,241,242,0.45)' : undefined }}>
                    <td style={tdStyle}>
                      <div style={{ fontWeight: 800 }}>{e.pass_code}</div>
                      <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)' }}>{e.branch_name} · {e.gate_name}</div>
                    </td>
                    <td style={tdStyle}>
                      <div style={{ fontWeight: 700 }}>{e.emp_name}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--spc-view-muted, #64748b)' }}>{e.emp_code || '—'} · {e.department || '—'}</div>
                    </td>
                    <td style={tdStyle}>
                      <div style={{ fontWeight: 700 }}>{e.pass_type} {!e.will_return && <span style={{ fontSize: 10.5, color: '#64748b' }}>(No Return)</span>}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--spc-view-muted, #64748b)' }}>{e.reason}{e.destination ? ` → ${e.destination}` : ''}</div>
                    </td>
                    <td style={{ ...tdStyle, fontSize: 11.5 }}>
                      <div>Out: {formatISTDateTime(e.expected_out_at)}</div>
                      <div style={{ color: overdue ? '#be123c' : 'var(--spc-view-muted, #64748b)', fontWeight: overdue ? 700 : 400 }}>
                        Ret: {e.will_return ? formatISTDateTime(e.expected_return_at) : 'Early Exit'}
                      </div>
                    </td>
                    <td style={{ ...tdStyle, fontSize: 11.5 }}>
                      <div>Out: {formatISTDateTime(e.actual_out_at)}</div>
                      <div style={{ color: 'var(--spc-view-muted, #64748b)' }}>
                        In: {formatISTDateTime(e.actual_in_at)}
                        {e.duration_minutes != null ? ` (${formatDurationMinutes(e.duration_minutes)})` : ''}
                      </div>
                    </td>
                    <td style={tdStyle}>
                      <span style={{ padding: '2px 8px', borderRadius: 999, fontSize: 11, fontWeight: 700, background: c.bg, color: c.text, border: `1px solid ${c.border}`, whiteSpace: 'nowrap' }}>
                        {overdue ? 'Late Return' : meta.label}
                      </span>
                    </td>
                    <td style={{ ...tdStyle, textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', gap: 5, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                        <button type="button" title="QR / Print" onClick={() => onPrint?.('EMPLOYEE', e)} style={iconBtn}><QrCode size={13} /></button>
                        {perms.edit && !['OUT', 'RETURNED', 'CLOSED_EARLY_EXIT', 'CANCELLED'].includes(e.status) && (
                          <button type="button" title="Edit" onClick={() => onEdit?.(e)} style={iconBtn}><Edit3 size={13} /></button>
                        )}
                        {canApprove && <button type="button" disabled={busyId === e.id} title="Approve" onClick={() => act(e, 'APPROVE', 'Approve')} style={{ ...iconBtn, color: '#059669' }}><Check size={13} /></button>}
                        {canApprove && <button type="button" disabled={busyId === e.id} title="Reject" onClick={() => act(e, 'REJECT', 'Reject')} style={{ ...iconBtn, color: '#dc2626' }}><XCircle size={13} /></button>}
                        {perms.edit && canEmployeeGoOut(e) && <button type="button" disabled={busyId === e.id} title="Gate Out" onClick={() => act(e, 'GATE_OUT', 'Mark OUT')} style={{ ...iconBtn, color: '#ea580c' }}><LogOut size={13} /></button>}
                        {perms.edit && canEmployeeReturnIn(e) && <button type="button" disabled={busyId === e.id} title="Gate In" onClick={() => act(e, 'GATE_IN', 'Mark IN')} style={{ ...iconBtn, color: '#059669' }}><LogIn size={13} /></button>}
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
const primaryBtn = { display: 'inline-flex', alignItems: 'center', gap: 6, height: 36, padding: '0 14px', borderRadius: 8, border: 'none', background: 'var(--accent-color, #4f46e5)', color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' };
