'use client';

import React, { useMemo, useState } from 'react';
import { Check, Edit3, LayoutGrid, List, LogIn, LogOut, Plus, QrCode, XCircle } from 'lucide-react';
import styles from './VisitorGatePass.module.css';
import UniversalFilterBar, { UFB_SELECT_CLASS } from '@/components/common/UniversalFilterBar';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import { ExportSplitButton } from '@/components/common/TableDataActions';
import { crmConfirm, crmPrompt } from '@/components/common/GlobalAlertDialog';
import { transitionVisitorPass } from '@/app/actions/visitorGatePass';
import { downloadCsvRows } from '@/utils/excelTemplateBuilder';
import {
  canVisitorCheckIn,
  canVisitorCheckOut,
  formatISTDateTime,
  getStatusMeta,
  VISITOR_TYPES,
} from '@/lib/visitorGatePass';

const TONE = {
  emerald: { bg: '#ecfdf5', text: '#047857', border: '#a7f3d0' },
  amber: { bg: '#fffbeb', text: '#b45309', border: '#fde68a' },
  rose: { bg: '#fff1f2', text: '#be123c', border: '#fecdd3' },
  indigo: { bg: '#eef2ff', text: '#4338ca', border: '#c7d2fe' },
  sky: { bg: '#f0f9ff', text: '#0369a1', border: '#bae6fd' },
  slate: { bg: '#f1f5f9', text: '#334155', border: '#cbd5e1' },
};

export default function VisitorPassesTab({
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
  const [viewMode, setViewMode] = useState('table');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [busyId, setBusyId] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return passes.filter((v) => {
      if (statusFilter !== 'ALL' && v.status !== statusFilter) return false;
      if (typeFilter !== 'ALL' && v.visitor_type !== typeFilter) return false;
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
  }, [passes, search, statusFilter, typeFilter]);

  const paged = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, page, pageSize]);

  const activeFilters = (statusFilter !== 'ALL' ? 1 : 0) + (typeFilter !== 'ALL' ? 1 : 0);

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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <UniversalFilterBar
        searchValue={search}
        onSearchChange={(val) => { setSearch(val); setPage(1); }}
        searchPlaceholder="Search pass code, visitor, company, host, phone, vehicle…"
        activeFilterCount={activeFilters}
        onReset={() => { setSearch(''); setStatusFilter('ALL'); setTypeFilter('ALL'); setPage(1); }}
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
          </>
        }
        actions={<ExportSplitButton onExportCsv={handleExportCsv} filteredCount={filtered.length} totalCount={passes.length} />}
        viewToggle={
          <div style={{ display: 'inline-flex', border: '1px solid var(--spc-view-border, #cbd5e1)', borderRadius: 8, overflow: 'hidden' }}>
            <button type="button" onClick={() => setViewMode('table')} style={toggleBtn(viewMode === 'table')} title="Table"><List size={14} /></button>
            <button type="button" onClick={() => setViewMode('tiles')} style={toggleBtn(viewMode === 'tiles')} title="Tiles"><LayoutGrid size={14} /></button>
          </div>
        }
        primaryAction={
          perms.add ? (
            <button type="button" onClick={onAdd} style={primaryBtn}>
              <Plus size={14} /> New Visitor Pass
            </button>
          ) : null
        }
      />

      {viewMode === 'table' ? (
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
                ) : paged.map((v) => {
                  const meta = getStatusMeta(v.status);
                  const c = TONE[meta.tone] || TONE.slate;
                  const canApprove = (isManager || perms.edit) && ['PENDING_APPROVAL', 'PRE_REGISTERED'].includes(v.status);
                  return (
                    <tr key={v.id} style={{ borderTop: '1px solid var(--spc-view-border, #e2e8f0)' }}>
                      <td style={tdStyle}>
                        <div style={{ fontWeight: 800 }}>{v.pass_code}</div>
                        <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)' }}>{v.visitor_type} · {v.person_count || 1}p</div>
                      </td>
                      <td style={tdStyle}>
                        <div style={{ fontWeight: 700 }}>{v.visitor_name}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--spc-view-muted, #64748b)' }}>{v.company_name || v.phone || '—'}{v.vehicle_no ? ` · ${v.vehicle_no}` : ''}</div>
                      </td>
                      <td style={tdStyle}>
                        <div style={{ fontWeight: 600 }}>{v.host_name || '—'}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--spc-view-muted, #64748b)' }}>{v.purpose}</div>
                      </td>
                      <td style={tdStyle}>
                        <div>{v.branch_name}</div>
                        <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)' }}>{v.gate_name}{v.badge_no ? ` · Badge ${v.badge_no}` : ''}</div>
                      </td>
                      <td style={{ ...tdStyle, fontSize: 11.5 }}>
                        <div>In: {formatISTDateTime(v.check_in_at)}</div>
                        <div style={{ color: 'var(--spc-view-muted, #64748b)' }}>Out: {formatISTDateTime(v.check_out_at)}</div>
                      </td>
                      <td style={tdStyle}>
                        <span style={{ padding: '2px 8px', borderRadius: 999, fontSize: 11, fontWeight: 700, background: c.bg, color: c.text, border: `1px solid ${c.border}`, whiteSpace: 'nowrap' }}>{meta.label}</span>
                      </td>
                      <td style={{ ...tdStyle, textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', gap: 5, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                          <button type="button" title="QR / Print" onClick={() => onPrint?.('VISITOR', v)} style={iconBtn}><QrCode size={13} /></button>
                          {perms.edit && !['CHECKED_OUT', 'CANCELLED'].includes(v.status) && (
                            <button type="button" title="Edit" onClick={() => onEdit?.(v)} style={iconBtn}><Edit3 size={13} /></button>
                          )}
                          {canApprove && (
                            <button type="button" disabled={busyId === v.id} title="Approve" onClick={() => act(v, 'APPROVE', 'Approve')} style={{ ...iconBtn, color: '#059669' }}><Check size={13} /></button>
                          )}
                          {canApprove && (
                            <button type="button" disabled={busyId === v.id} title="Reject" onClick={() => act(v, 'REJECT', 'Reject')} style={{ ...iconBtn, color: '#dc2626' }}><XCircle size={13} /></button>
                          )}
                          {perms.edit && canVisitorCheckIn(v) && (
                            <button type="button" disabled={busyId === v.id} title="Check In" onClick={() => act(v, 'CHECK_IN', 'Check In')} style={{ ...iconBtn, color: '#059669', borderColor: '#a7f3d0' }}><LogIn size={13} /></button>
                          )}
                          {perms.edit && canVisitorCheckOut(v) && (
                            <button type="button" disabled={busyId === v.id} title="Check Out" onClick={() => act(v, 'CHECK_OUT', 'Check Out')} style={{ ...iconBtn, color: '#dc2626', borderColor: '#fecdd3' }}><LogOut size={13} /></button>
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
      ) : (
        <div className={styles.tileGrid}>
          {paged.map((v) => {
            const meta = getStatusMeta(v.status);
            const c = TONE[meta.tone] || TONE.slate;
            return (
              <div key={v.id} className={styles.card} style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontWeight: 900, fontSize: 13 }}>{v.pass_code}</span>
                  <span style={{ padding: '2px 8px', borderRadius: 999, fontSize: 10.5, fontWeight: 700, background: c.bg, color: c.text, border: `1px solid ${c.border}` }}>{meta.label}</span>
                </div>
                <div style={{ fontWeight: 800, fontSize: 14.5 }}>{v.visitor_name}</div>
                <div style={{ fontSize: 12, color: 'var(--spc-view-muted, #64748b)' }}>{v.company_name || v.visitor_type} · Host: {v.host_name || '—'}</div>
                <div style={{ fontSize: 12 }}>{v.purpose}</div>
                <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                  <button type="button" onClick={() => onPrint?.('VISITOR', v)} style={iconBtn}><QrCode size={13} /> QR</button>
                  {perms.edit && canVisitorCheckIn(v) && <button type="button" onClick={() => act(v, 'CHECK_IN', 'Check In')} style={{ ...iconBtn, color: '#059669' }}><LogIn size={13} /> In</button>}
                  {perms.edit && canVisitorCheckOut(v) && <button type="button" onClick={() => act(v, 'CHECK_OUT', 'Check Out')} style={{ ...iconBtn, color: '#dc2626' }}><LogOut size={13} /> Out</button>}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

const thStyle = { padding: '9px 10px', textAlign: 'left', fontSize: 11.5, fontWeight: 800, color: 'var(--spc-view-muted, #475569)', whiteSpace: 'nowrap' };
const tdStyle = { padding: '9px 10px', verticalAlign: 'middle' };
const iconBtn = { display: 'inline-flex', alignItems: 'center', gap: 4, padding: '5px 7px', borderRadius: 7, border: '1px solid var(--spc-view-border, #cbd5e1)', background: 'transparent', color: 'inherit', fontSize: 11.5, fontWeight: 600, cursor: 'pointer' };
const primaryBtn = { display: 'inline-flex', alignItems: 'center', gap: 6, height: 36, padding: '0 14px', borderRadius: 8, border: 'none', background: 'var(--accent-color, #4f46e5)', color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' };
const toggleBtn = (active) => ({ padding: '7px 9px', border: 'none', background: active ? 'var(--accent-color, #4f46e5)' : 'transparent', color: active ? '#fff' : 'inherit', cursor: 'pointer' });
