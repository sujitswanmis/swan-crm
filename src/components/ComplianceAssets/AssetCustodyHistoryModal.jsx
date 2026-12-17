'use client';

import { MobileTableView, useComplianceView } from './ComplianceRecordTiles';

import React, { useEffect, useMemo, useState } from 'react';
import { Download, History, Users, X } from 'lucide-react';
import { formatEmployeeDisplay, formatISTDate, formatISTDateTime } from '@/lib/complianceAssets';
import { getSingleAssetCustodyHistory } from '@/app/actions/complianceAssets';
import { exportAssetCustodyExcel } from './ComplianceAssetsExcelExport';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import { ColumnResizer, useTableColumnResize } from '@/utils/tableColumnResize';
import { STICKY_TH_BASE_STYLE, useComplianceTablePagination } from './useComplianceTableState';

const HISTORY_DEFAULT_WIDTHS = {
  idx: 48,
  dt: 160,
  action: 115,
  emp: 190,
  cond: 95,
  acc: 130,
  remarks: 185,
};
const HISTORY_MIN_WIDTHS = {
  idx: 40,
  dt: 120,
  action: 95,
  emp: 140,
  cond: 75,
  acc: 95,
  remarks: 130,
};

const actionPill = (actionType = '') => {
  const act = String(actionType).toUpperCase();
  if (act === 'ISSUE' || act === 'TRANSFER') return { bg: '#dbeafe', color: '#1d4ed8' };
  if (act === 'ACKNOWLEDGE') return { bg: '#dcfce7', color: '#15803d' };
  if (act === 'RETURN') return { bg: '#fee2e2', color: '#b91c1c' };
  if (act === 'RETIRE') return { bg: '#f1f5f9', color: '#334155' };
  return { bg: '#f1f5f9', color: '#475569' };
};

export default function AssetCustodyHistoryModal({
  asset = null,
  tenantId = null,
  initialLogs = [],
  canExport = false,
  onClose,
}) {
  const historyView = useComplianceView('history');
  const assetId = asset?.id || '';
  const [remoteLogs, setRemoteLogs] = useState(null);

  useEffect(() => {
    if (!assetId) return undefined;
    let active = true;
    (async () => {
      try {
        const res = await getSingleAssetCustodyHistory({ assetId, requestedTenantId: tenantId });
        if (active && res?.success && Array.isArray(res.logs)) {
          setRemoteLogs(res.logs);
        }
      } catch {}
    })();
    return () => {
      active = false;
    };
  }, [assetId, tenantId]);

  const logs = useMemo(() => {
    if (Array.isArray(remoteLogs)) return remoteLogs;
    return (initialLogs || [])
      .filter((l) => l.asset_id === assetId)
      .sort((a, b) => Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0));
  }, [remoteLogs, initialLogs, assetId]);

  const holderSummary = useMemo(() => {
    const map = new Map();
    const chronological = [...logs].sort((a, b) => Date.parse(a.created_at || 0) - Date.parse(b.created_at || 0));
    for (const l of chronological) {
      if (l.action_type !== 'ISSUE' && l.action_type !== 'TRANSFER') continue;
      const key = String(l.emp_user_id || l.emp_code || l.emp_email || l.emp_name || '').trim().toUpperCase();
      if (!key) continue;
      if (!map.has(key)) {
        map.set(key, {
          key,
          emp_code: l.emp_code || '',
          emp_name: l.emp_name || 'Employee',
          department: l.department || '',
          firstDate: l.created_at,
          lastDate: l.created_at,
          count: 1,
        });
      } else {
        const existing = map.get(key);
        existing.lastDate = l.created_at;
        existing.count += 1;
      }
    }
    return Array.from(map.values()).reverse();
  }, [logs]);

  const histPag = useComplianceTablePagination(logs, `hist|${assetId}|${logs.length}`);
  const histResize = useTableColumnResize(
    'crm_comp_custody_history_widths',
    HISTORY_DEFAULT_WIDTHS,
    HISTORY_MIN_WIDTHS
  );
  const histTotalMinWidth = Object.values(histResize.colWidths).reduce((sum, w) => sum + (Number(w) || 100), 0);
  const pageStartIdx = (histPag.currentPage - 1) * (histPag.pageSize === 100000 ? 0 : histPag.pageSize);

  if (!asset) return null;

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.58)', zIndex: 1120, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div style={{ background: 'var(--spc-view-surface, #fff)', color: 'var(--spc-view-ink, #0f172a)', borderRadius: 14, width: '100%', maxWidth: 880, maxHeight: '90vh', overflowY: 'auto', padding: 20, boxShadow: '0 24px 60px rgba(0,0,0,0.35)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <History size={18} color="#4f46e5" />
            <div>
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800 }}>
                Assignment &amp; Custody History — {asset.asset_tag} ({asset.asset_name})
              </h3>
              <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)' }}>
                {asset.asset_category} {asset.serial_or_imei || asset.registration_no ? `· S/N: ${asset.serial_or_imei || asset.registration_no}` : ''} · {asset.branch_name}
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            {canExport && logs.length > 0 && (
              <button
                type="button"
                onClick={() => exportAssetCustodyExcel({ assets: [asset], custodyLogs: logs })}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '6px 11px', borderRadius: 8, border: '1px solid var(--spc-view-border, #cbd5e1)', background: 'transparent', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
              >
                <Download size={13} /> Export Excel
              </button>
            )}
            {historyView.toggle}
            <button type="button" onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b' }}>
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Summary Strip */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, marginBottom: 14 }}>
          <div style={{ padding: '10px 12px', borderRadius: 10, border: '1px solid var(--spc-view-border, #e2e8f0)', background: 'var(--spc-view-bg, #f8fafc)' }}>
            <div style={{ fontSize: 10, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Current Holder</div>
            <div style={{ fontSize: 13, fontWeight: 800, marginTop: 2 }}>
              {asset.assigned_emp_name ? formatEmployeeDisplay(asset.assigned_emp_name, asset.assigned_emp_code, 'name_code') : `In Pool (${asset.status})`}
            </div>
            {asset.assigned_at && (
              <div style={{ fontSize: 10, color: '#475569', marginTop: 1 }}>Since: {formatISTDate(asset.assigned_at)}</div>
            )}
          </div>
          <div style={{ padding: '10px 12px', borderRadius: 10, border: '1px solid var(--spc-view-border, #e2e8f0)', background: 'var(--spc-view-bg, #f8fafc)' }}>
            <div style={{ fontSize: 10, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Unique Employees Held</div>
            <div style={{ fontSize: 18, fontWeight: 900, color: '#4f46e5', marginTop: 2 }}>{holderSummary.length}</div>
          </div>
          <div style={{ padding: '10px 12px', borderRadius: 10, border: '1px solid var(--spc-view-border, #e2e8f0)', background: 'var(--spc-view-bg, #f8fafc)' }}>
            <div style={{ fontSize: 10, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Total Handover Events</div>
            <div style={{ fontSize: 18, fontWeight: 900, color: '#0f766e', marginTop: 2 }}>{logs.length}</div>
          </div>
        </div>

        {/* Past Holders Quick Badges */}
        {holderSummary.length > 0 && (
          <div style={{ marginBottom: 14 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: '#475569', marginBottom: 6, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Users size={13} /> Kisko-Kisko Issue Hua (Chronological Holders):
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {holderSummary.map((h) => (
                <span
                  key={h.key}
                  style={{
                    padding: '4px 10px',
                    borderRadius: 99,
                    fontSize: 11,
                    fontWeight: 700,
                    background: '#eef2ff',
                    color: '#3730a3',
                    border: '1px solid #c7d2fe',
                  }}
                >
                  {formatEmployeeDisplay(h.emp_name, h.emp_code, 'code_name')} ({formatISTDate(h.firstDate)})
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Full History Table */}
        {logs.length === 0 ? (
          <div style={{ padding: 28, textAlign: 'center', border: '1px dashed var(--spc-view-border, #cbd5e1)', borderRadius: 10, fontSize: 12, color: '#64748b' }}>
            No assignment / handover history recorded for {asset.asset_tag} yet.
          </div>
        ) : (
          <div style={{ border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 10, overflow: 'hidden' }}>
            <div style={historyView.props.view === 'tiles' ? { overflow: 'visible' } : { overflow: 'auto', maxHeight: 340, minHeight: 160 }}>
              <MobileTableView {...historyView.props}>
              <table data-column-resize-managed="true" style={{ tableLayout: 'fixed', width: '100%', minWidth: histTotalMinWidth, borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                  <tr style={{ textAlign: 'left', color: 'var(--spc-view-muted, #64748b)', fontSize: 11 }}>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '8px 10px', width: histResize.colWidths.idx, minWidth: HISTORY_MIN_WIDTHS.idx }}>
                      #
                      <ColumnResizer colKey="idx" isResizing={histResize.resizingCol === 'idx'} onResizeStart={histResize.handleResizeStart} onReset={histResize.resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '8px 10px', whiteSpace: 'nowrap', width: histResize.colWidths.dt, minWidth: HISTORY_MIN_WIDTHS.dt }}>
                      Date &amp; Time (IST)
                      <ColumnResizer colKey="dt" isResizing={histResize.resizingCol === 'dt'} onResizeStart={histResize.handleResizeStart} onReset={histResize.resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '8px 10px', width: histResize.colWidths.action, minWidth: HISTORY_MIN_WIDTHS.action }}>
                      Action
                      <ColumnResizer colKey="action" isResizing={histResize.resizingCol === 'action'} onResizeStart={histResize.handleResizeStart} onReset={histResize.resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '8px 10px', width: histResize.colWidths.emp, minWidth: HISTORY_MIN_WIDTHS.emp }}>
                      Employee (Emp ID &amp; Dept)
                      <ColumnResizer colKey="emp" isResizing={histResize.resizingCol === 'emp'} onResizeStart={histResize.handleResizeStart} onReset={histResize.resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '8px 10px', width: histResize.colWidths.cond, minWidth: HISTORY_MIN_WIDTHS.cond }}>
                      Condition
                      <ColumnResizer colKey="cond" isResizing={histResize.resizingCol === 'cond'} onResizeStart={histResize.handleResizeStart} onReset={histResize.resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '8px 10px', width: histResize.colWidths.acc, minWidth: HISTORY_MIN_WIDTHS.acc }}>
                      Accessories
                      <ColumnResizer colKey="acc" isResizing={histResize.resizingCol === 'acc'} onResizeStart={histResize.handleResizeStart} onReset={histResize.resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '8px 10px', minWidth: HISTORY_MIN_WIDTHS.remarks }}>
                      By &amp; Remarks
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {histPag.visibleRows.map((log, idx) => {
                    const pill = actionPill(log.action_type);
                    const acc = Array.isArray(log.accessories_json) ? log.accessories_json : [];
                    return (
                      <tr key={log.id || idx} style={{ borderBottom: '1px solid var(--spc-view-border, #e2e8f0)' }}>
                        <td style={{ padding: '8px 10px', color: '#64748b', fontWeight: 600 }}>{pageStartIdx + idx + 1}</td>
                        <td style={{ padding: '8px 10px', whiteSpace: 'nowrap', fontSize: 11 }}>{formatISTDateTime(log.created_at)}</td>
                        <td style={{ padding: '8px 10px', whiteSpace: 'nowrap' }}>
                          <span style={{ padding: '2px 8px', borderRadius: 99, fontSize: 10, fontWeight: 700, background: pill.bg, color: pill.color }}>
                            {log.action_type}
                          </span>
                        </td>
                        <td style={{ padding: '8px 10px' }}>
                          <div style={{ fontWeight: 700 }}>
                            {formatEmployeeDisplay(log.emp_name, log.emp_code, 'code_name')}
                          </div>
                          {log.department && <div style={{ fontSize: 10, color: '#64748b' }}>{log.department}</div>}
                        </td>
                        <td style={{ padding: '8px 10px', fontSize: 11, fontWeight: 600 }}>{log.condition_grade || '—'}</td>
                        <td style={{ padding: '8px 10px', fontSize: 11 }}>{acc.length > 0 ? acc.join(', ') : '—'}</td>
                        <td style={{ padding: '8px 10px', fontSize: 11 }}>
                          <div style={{ fontWeight: 600 }}>{log.actor_name || 'Admin'}</div>
                          {log.remarks && <div style={{ fontSize: 10, color: '#64748b' }}>{log.remarks}</div>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              </MobileTableView>
            </div>
            <StandardTablePagination
              currentPage={histPag.currentPage}
              totalRecords={histPag.totalRecords}
              pageSize={histPag.pageSize}
              onPageChange={histPag.onPageChange}
              onPageSizeChange={histPag.onPageSizeChange}
            />
          </div>
        )}
      </div>
    </div>
  );
}
