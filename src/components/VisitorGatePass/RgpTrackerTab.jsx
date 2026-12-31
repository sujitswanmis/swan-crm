'use client';

import React, { useMemo, useState } from 'react';
import { AlertTriangle, Calendar, CornerDownLeft, QrCode } from 'lucide-react';
import styles from './VisitorGatePass.module.css';
import { ExecutiveKpiCard, ExecutiveKpiGrid } from '@/components/common/ExecutiveKpiCard';
import UniversalFilterBar, { UFB_SELECT_CLASS } from '@/components/common/UniversalFilterBar';
import { ExportSplitButton } from '@/components/common/TableDataActions';
import { crmPrompt } from '@/components/common/GlobalAlertDialog';
import { transitionMaterialPass } from '@/app/actions/visitorGatePass';
import { downloadCsvRows } from '@/utils/excelTemplateBuilder';
import { formatINR, formatISTDate } from '@/lib/visitorGatePass';

export default function RgpTrackerTab({
  tenantId = null,
  passes = [],
  perms = {},
  onOpenReturn,
  onPrint,
  onDataChanged,
  onToast,
}) {
  const [search, setSearch] = useState('');
  const [agingFilter, setAgingFilter] = useState('ALL');
  const [busyId, setBusyId] = useState('');

  const activeRgps = useMemo(
    () =>
      passes
        .filter((m) => m.pass_type === 'RGP' && ['OUT', 'PARTIALLY_RETURNED'].includes(m.status))
        .sort((a, b) => (b.days_overdue || 0) - (a.days_overdue || 0)),
    [passes]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeRgps.filter((m) => {
      const ov = m.days_overdue || 0;
      if (agingFilter === 'OVERDUE' && ov <= 0) return false;
      if (agingFilter === 'DUE_SOON' && (ov > 0)) return false;
      if (!q) return true;
      return (
        String(m.pass_code || '').toLowerCase().includes(q) ||
        String(m.party_name || '').toLowerCase().includes(q) ||
        String(m.purpose || '').toLowerCase().includes(q) ||
        String(m.vehicle_no || '').toLowerCase().includes(q)
      );
    });
  }, [activeRgps, search, agingFilter]);

  const summary = useMemo(() => {
    const overdueCount = activeRgps.filter((m) => (m.days_overdue || 0) > 0).length;
    const partialCount = activeRgps.filter((m) => m.status === 'PARTIALLY_RETURNED').length;
    const pendingQty = activeRgps.reduce((s, m) => s + Math.max(0, Number(m.total_qty_out || 0) - Number(m.total_qty_returned || 0)), 0);
    const totalValue = activeRgps.reduce((s, m) => s + Number(m.total_value || 0), 0);
    return { overdueCount, partialCount, pendingQty: Number(pendingQty.toFixed(3)), totalValue };
  }, [activeRgps]);

  const extendDueDate = async (pass) => {
    const next = await crmPrompt(`Enter new Expected Return Date (YYYY-MM-DD) for ${pass.pass_code}:`, String(pass.expected_return_date || '').slice(0, 10), { title: 'Extend RGP Due Date' });
    if (!next) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(next.trim())) {
      onToast?.('Please enter date strictly in YYYY-MM-DD format.', 'error');
      return;
    }
    setBusyId(pass.id);
    try {
      const res = await transitionMaterialPass({
        requestedTenantId: tenantId,
        id: pass.id,
        action: 'EXTEND_DUE',
        newExpectedReturnDate: next.trim(),
      });
      if (!res?.success) {
        onToast?.(res?.error || 'Could not extend due date.', 'error');
        return;
      }
      onToast?.(`Due date updated to ${next.trim()} for ${pass.pass_code}.`, 'success');
      onDataChanged?.();
    } finally {
      setBusyId('');
    }
  };

  const handleExportCsv = () => {
    const headers = ['Pass Code', 'Party', 'Branch', 'Purpose', 'Dispatched Qty', 'Returned Qty', 'Pending Qty', 'Est. Value', 'Due Date', 'Days Overdue', 'Status'];
    const rows = filtered.map((m) => [
      m.pass_code, m.party_name, m.branch_name, m.purpose,
      m.total_qty_out, m.total_qty_returned,
      Number((Number(m.total_qty_out) - Number(m.total_qty_returned)).toFixed(3)),
      m.total_value, formatISTDate(m.expected_return_date), m.days_overdue || 0, m.status,
    ]);
    downloadCsvRows('rgp_pending_tracker.csv', headers, rows);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <ExecutiveKpiGrid cols={4}>
        <ExecutiveKpiCard label="Total Pending RGPs" value={activeRgps.length} sub="Outside gate now" icon={CornerDownLeft} tone="orange" />
        <ExecutiveKpiCard label="Overdue RGPs" value={summary.overdueCount} sub="Past expected return date" icon={AlertTriangle} tone={summary.overdueCount > 0 ? 'rose' : 'emerald'} />
        <ExecutiveKpiCard label="Partially Returned" value={summary.partialCount} sub="Balance qty pending" icon={Calendar} tone="amber" />
        <ExecutiveKpiCard label="Pending Qty / Value" value={summary.pendingQty} sub={formatINR(summary.totalValue)} icon={CornerDownLeft} tone="indigo" />
      </ExecutiveKpiGrid>

      <UniversalFilterBar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search RGP pass code, vendor, purpose, vehicle…"
        activeFilterCount={agingFilter !== 'ALL' ? 1 : 0}
        onReset={() => { setSearch(''); setAgingFilter('ALL'); }}
        filters={
          <select className={UFB_SELECT_CLASS} value={agingFilter} onChange={(e) => setAgingFilter(e.target.value)}>
            <option value="ALL">All Pending</option>
            <option value="OVERDUE">Overdue Only</option>
            <option value="DUE_SOON">Within Due Date</option>
          </select>
        }
        actions={<ExportSplitButton onExportCsv={handleExportCsv} filteredCount={filtered.length} totalCount={activeRgps.length} />}
      />

      <div className={styles.card} style={{ overflow: 'hidden' }}>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', minWidth: 920, borderCollapse: 'collapse', fontSize: 12.5 }}>
            <thead>
              <tr>
                <th style={thStyle}>RGP Code</th>
                <th style={thStyle}>Vendor / Party</th>
                <th style={thStyle}>Purpose</th>
                <th style={{ ...thStyle, textAlign: 'right' }}>Out / Ret / Pending</th>
                <th style={thStyle}>Due Date</th>
                <th style={thStyle}>Aging</th>
                <th style={{ ...thStyle, textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr><td colSpan={7} style={{ padding: 28, textAlign: 'center', color: 'var(--spc-view-muted, #64748b)' }}>All returnable gate passes are clear!</td></tr>
              ) : filtered.map((m) => {
                const pending = Number((Number(m.total_qty_out || 0) - Number(m.total_qty_returned || 0)).toFixed(3));
                const ov = m.days_overdue || 0;
                return (
                  <tr key={m.id} style={{ borderTop: '1px solid var(--spc-view-border, #e2e8f0)', background: ov > 0 ? 'rgba(255,241,242,0.45)' : undefined }}>
                    <td style={tdStyle}>
                      <div style={{ fontWeight: 800 }}>{m.pass_code}</div>
                      <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)' }}>{m.branch_name}</div>
                    </td>
                    <td style={tdStyle}>
                      <div style={{ fontWeight: 700 }}>{m.party_name}</div>
                      <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)' }}>{m.party_phone || m.party_company || '—'}</div>
                    </td>
                    <td style={tdStyle}>{m.purpose}</td>
                    <td style={{ ...tdStyle, textAlign: 'right', fontWeight: 700 }}>
                      <span>{m.total_qty_out}</span> / <span style={{ color: '#059669' }}>{m.total_qty_returned}</span> / <span style={{ color: '#c2410c' }}>{pending}</span>
                    </td>
                    <td style={tdStyle}>{formatISTDate(m.expected_return_date)}</td>
                    <td style={tdStyle}>
                      {ov > 0 ? (
                        <span style={{ padding: '2px 8px', borderRadius: 999, background: '#fff1f2', color: '#be123c', border: '1px solid #fecdd3', fontSize: 11, fontWeight: 800 }}>{ov}d overdue</span>
                      ) : (
                        <span style={{ padding: '2px 8px', borderRadius: 999, background: '#ecfdf5', color: '#047857', border: '1px solid #a7f3d0', fontSize: 11, fontWeight: 700 }}>On track</span>
                      )}
                    </td>
                    <td style={{ ...tdStyle, textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                        <button type="button" onClick={() => onPrint?.('RGP', m)} style={iconBtn}><QrCode size={13} /></button>
                        {perms.edit && (
                          <>
                            <button type="button" disabled={busyId === m.id} onClick={() => extendDueDate(m)} style={iconBtn}><Calendar size={13} /> Extend</button>
                            <button type="button" onClick={() => onOpenReturn?.(m)} style={{ ...iconBtn, background: '#059669', color: '#fff', borderColor: '#059669' }}><CornerDownLeft size={13} /> Record Return</button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

const thStyle = { padding: '9px 10px', textAlign: 'left', fontSize: 11.5, fontWeight: 800, color: 'var(--spc-view-muted, #475569)', whiteSpace: 'nowrap' };
const tdStyle = { padding: '9px 10px', verticalAlign: 'middle' };
const iconBtn = { display: 'inline-flex', alignItems: 'center', gap: 4, padding: '5px 9px', borderRadius: 7, border: '1px solid var(--spc-view-border, #cbd5e1)', background: 'transparent', color: 'inherit', fontSize: 11.5, fontWeight: 700, cursor: 'pointer' };
