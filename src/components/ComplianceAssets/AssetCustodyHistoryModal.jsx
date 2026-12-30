'use client';

import { MobileTableView, useComplianceView } from './ComplianceRecordTiles';

import React, { useEffect, useMemo, useState } from 'react';
import { History, Users, X } from 'lucide-react';
import { formatEmployeeDisplay, formatISTDate, formatISTDateTime } from '@/lib/complianceAssets';
import { getSingleAssetCustodyHistory } from '@/app/actions/complianceAssets';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import { ExportSplitButton, useDataPowers } from '@/components/common/TableDataActions';
import { downloadCsvRows } from '@/utils/excelTemplateBuilder';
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
  const { canExport: canExportPower } = useDataPowers({ canExportOverride: canExport });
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

  const handleExportHistoryExcel = async () => {
    if (!canExportPower || logs.length === 0) return;
    const { exportAssetCustodyExcel } = await import('./ComplianceAssetsExcelExport');
    await exportAssetCustodyExcel({ assets: [asset], custodyLogs: logs });
  };

  const handleExportHistoryCsv = () => {
    if (!canExportPower || logs.length === 0) return;
    const todayIso = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    downloadCsvRows({
      filename: `Asset-Custody-History-${asset.asset_tag || 'Asset'}-${todayIso}.csv`,
      headers: [
        'Timestamp (IST)',
        'Action',
        'Asset Tag',
        'Asset Name',
        'Emp ID',
        'Employee Name',
        'Department',
        'Condition',
        'Accessories',
        'Processed By',
        'Remarks',
      ],
      rows: logs.map((l) => [
        formatISTDateTime(l.created_at),
        l.action_type || '',
        asset.asset_tag || '',
        asset.asset_name || '',
        l.emp_code || '',
        l.emp_name || '',
        l.department || '',
        l.condition_grade || '',
        Array.isArray(l.accessories_json) ? l.accessories_json.join(', ') : '',
        l.actor_name || '',
        l.remarks || '',
      ]),
    });
  };

  if (!asset) return null;

  return (
    <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-[2px] z-[1120] flex items-center justify-center p-4">
      <div className="bg-[var(--spc-view-surface,#fff)] text-[var(--spc-view-text,#0f172a)] border border-solid border-[var(--spc-view-border,#e2e8f0)] rounded-2xl w-full max-w-[900px] max-h-[90vh] overflow-y-auto p-6 shadow-2xl">
        <div className="flex justify-between items-center flex-wrap gap-3 pb-4 mb-4 border-0 border-b border-solid border-[var(--spc-view-border,#e2e8f0)]">
          <div className="flex items-center gap-3">
            <span className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 inline-flex items-center justify-center shrink-0">
              <History size={18} />
            </span>
            <div>
              <h3 className="m-0 text-base font-extrabold tracking-tight">
                Assignment &amp; Custody History — {asset.asset_tag} ({asset.asset_name})
              </h3>
              <div className="text-xs text-[var(--spc-view-muted,#64748b)] mt-0.5">
                {asset.asset_category} {asset.serial_or_imei || asset.registration_no ? `· S/N: ${asset.serial_or_imei || asset.registration_no}` : ''} · {asset.branch_name}
              </div>
            </div>
          </div>
          <div className="flex gap-2 items-center">
            {canExportPower && logs.length > 0 && (
              <ExportSplitButton
                onExportExcel={handleExportHistoryExcel}
                onExportCsv={handleExportHistoryCsv}
                filteredCount={logs.length}
                label="Export"
                size="xs"
                allowExport={canExportPower}
              />
            )}
            {historyView.toggle}
            <button type="button" onClick={onClose} className="w-8 h-8 rounded-lg inline-flex items-center justify-center bg-transparent hover:bg-[var(--spc-view-raised,#f1f5f9)] border-0 cursor-pointer text-[var(--spc-view-muted,#64748b)]">
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Summary Strip */}
        <div className="grid grid-cols-[repeat(auto-fit,minmax(190px,1fr))] gap-3 mb-4">
          <div className="px-4 py-3 rounded-xl border border-solid border-[var(--spc-view-border,#e2e8f0)] bg-[var(--spc-view-raised,#f8fafc)]">
            <div className="text-[10px] font-semibold text-[var(--spc-view-muted,#64748b)] uppercase tracking-wider">Current Holder</div>
            <div className="text-[13px] font-bold mt-1 text-[var(--spc-view-text,#0f172a)]">
              {asset.assigned_emp_name ? formatEmployeeDisplay(asset.assigned_emp_name, asset.assigned_emp_code, 'name_code') : `In Pool (${asset.status})`}
            </div>
            {asset.assigned_at && (
              <div className="text-[10px] text-[var(--spc-view-muted,#475569)] mt-0.5 tabular-nums">Since: {formatISTDate(asset.assigned_at)}</div>
            )}
          </div>
          <div className="px-4 py-3 rounded-xl border border-solid border-[var(--spc-view-border,#e2e8f0)] bg-[var(--spc-view-raised,#f8fafc)]">
            <div className="text-[10px] font-semibold text-[var(--spc-view-muted,#64748b)] uppercase tracking-wider">Unique Employees Held</div>
            <div className="text-xl font-extrabold text-indigo-600 mt-1 tabular-nums">{holderSummary.length}</div>
          </div>
          <div className="px-4 py-3 rounded-xl border border-solid border-[var(--spc-view-border,#e2e8f0)] bg-[var(--spc-view-raised,#f8fafc)]">
            <div className="text-[10px] font-semibold text-[var(--spc-view-muted,#64748b)] uppercase tracking-wider">Total Handover Events</div>
            <div className="text-xl font-extrabold text-teal-700 mt-1 tabular-nums">{logs.length}</div>
          </div>
        </div>

        {/* Past Holders Quick Badges */}
        {holderSummary.length > 0 && (
          <div className="mb-4">
            <div className="text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-2 inline-flex items-center gap-1.5">
              <Users size={13} /> Kisko-Kisko Issue Hua (Chronological Holders):
            </div>
            <div className="flex flex-wrap gap-1.5">
              {holderSummary.map((h) => (
                <span
                  key={h.key}
                  className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-solid border-indigo-200 tabular-nums"
                >
                  {formatEmployeeDisplay(h.emp_name, h.emp_code, 'code_name')} ({formatISTDate(h.firstDate)})
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Full History Table */}
        {logs.length === 0 ? (
          <div className="p-8 text-center border border-dashed border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-raised,#f8fafc)]/50 rounded-xl text-xs text-[var(--spc-view-muted,#64748b)]">
            No assignment / handover history recorded for {asset.asset_tag} yet.
          </div>
        ) : (
          <div className="border border-solid border-[var(--spc-view-border,#e2e8f0)] rounded-xl overflow-hidden">
            <div className={historyView.props.view === 'tiles' ? 'overflow-visible' : 'overflow-auto max-h-[340px] min-h-[160px]'}>
              <MobileTableView {...historyView.props}>
              <table data-column-resize-managed="true" className="table-fixed w-full border-collapse text-xs" style={{ minWidth: histTotalMinWidth }}>
                <thead>
                  <tr className="bg-[var(--spc-view-raised,#f8fafc)] text-left text-[11px] font-semibold uppercase tracking-wider text-[var(--spc-view-muted,#64748b)]">
                    <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: histResize.colWidths.idx, minWidth: HISTORY_MIN_WIDTHS.idx }}>
                      #
                      <ColumnResizer colKey="idx" isResizing={histResize.resizingCol === 'idx'} onResizeStart={histResize.handleResizeStart} onReset={histResize.resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5 whitespace-nowrap" style={{ ...STICKY_TH_BASE_STYLE, width: histResize.colWidths.dt, minWidth: HISTORY_MIN_WIDTHS.dt }}>
                      Date &amp; Time (IST)
                      <ColumnResizer colKey="dt" isResizing={histResize.resizingCol === 'dt'} onResizeStart={histResize.handleResizeStart} onReset={histResize.resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: histResize.colWidths.action, minWidth: HISTORY_MIN_WIDTHS.action }}>
                      Action
                      <ColumnResizer colKey="action" isResizing={histResize.resizingCol === 'action'} onResizeStart={histResize.handleResizeStart} onReset={histResize.resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: histResize.colWidths.emp, minWidth: HISTORY_MIN_WIDTHS.emp }}>
                      Employee (Emp ID &amp; Dept)
                      <ColumnResizer colKey="emp" isResizing={histResize.resizingCol === 'emp'} onResizeStart={histResize.handleResizeStart} onReset={histResize.resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: histResize.colWidths.cond, minWidth: HISTORY_MIN_WIDTHS.cond }}>
                      Condition
                      <ColumnResizer colKey="cond" isResizing={histResize.resizingCol === 'cond'} onResizeStart={histResize.handleResizeStart} onReset={histResize.resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: histResize.colWidths.acc, minWidth: HISTORY_MIN_WIDTHS.acc }}>
                      Accessories
                      <ColumnResizer colKey="acc" isResizing={histResize.resizingCol === 'acc'} onResizeStart={histResize.handleResizeStart} onReset={histResize.resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, minWidth: HISTORY_MIN_WIDTHS.remarks }}>
                      By &amp; Remarks
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {histPag.visibleRows.map((log, idx) => {
                    const pill = actionPill(log.action_type);
                    const acc = Array.isArray(log.accessories_json) ? log.accessories_json : [];
                    return (
                      <tr key={log.id || idx} className="border-0 border-b border-solid border-[var(--spc-view-border,#f1f5f9)] hover:bg-[var(--spc-view-info-bg,#f8fafc)] transition-colors">
                        <td className="px-3 py-2.5 text-[var(--spc-view-muted,#64748b)] font-semibold tabular-nums">{pageStartIdx + idx + 1}</td>
                        <td className="px-3 py-2.5 whitespace-nowrap text-[11px] tabular-nums text-[var(--spc-view-muted,#475569)]">{formatISTDateTime(log.created_at)}</td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold" style={{ background: pill.bg, color: pill.color }}>
                            {log.action_type}
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-semibold text-[var(--spc-view-text,#0f172a)]">
                            {formatEmployeeDisplay(log.emp_name, log.emp_code, 'code_name')}
                          </div>
                          {log.department && <div className="text-[10px] text-[var(--spc-view-muted,#64748b)]">{log.department}</div>}
                        </td>
                        <td className="px-3 py-2.5 text-[11px] font-semibold">{log.condition_grade || '—'}</td>
                        <td className="px-3 py-2.5 text-[11px] text-[var(--spc-view-muted,#475569)]">{acc.length > 0 ? acc.join(', ') : '—'}</td>
                        <td className="px-3 py-2.5 text-[11px]">
                          <div className="font-semibold text-[var(--spc-view-text,#0f172a)]">{log.actor_name || 'Admin'}</div>
                          {log.remarks && <div className="text-[10px] text-[var(--spc-view-muted,#64748b)] mt-0.5">{log.remarks}</div>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              </MobileTableView>
            </div>
            <div className="border-0 border-t border-solid border-[var(--spc-view-border,#e2e8f0)] px-3 py-1">
              <StandardTablePagination
                currentPage={histPag.currentPage}
                totalRecords={histPag.totalRecords}
                pageSize={histPag.pageSize}
                onPageChange={histPag.onPageChange}
                onPageSizeChange={histPag.onPageSizeChange}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
