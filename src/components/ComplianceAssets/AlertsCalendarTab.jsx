'use client';

import styles from './ComplianceAssets.module.css';
import { complianceMilestones } from '@/lib/complianceAssets';
import { MobileTableView, useComplianceView } from './ComplianceRecordTiles';

import React, { useState, useMemo } from 'react';
import { Bell, PlayCircle, Calendar, Clock, Download, Upload, CreditCard } from 'lucide-react';
import {
  collectAssetExpiryAlerts,
  daysUntilIST,
  evaluateExpiryHealth,
  formatINR,
  formatISTDate,
  getISTTodayISO,
} from '@/lib/complianceAssets';
import { runComplianceAlertCheck, saveComplianceItem } from '@/app/actions/complianceAssets';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import { ExportSplitButton, ImportActionButton, useDataPowers } from '@/components/common/TableDataActions';
import { downloadCsvRows } from '@/utils/excelTemplateBuilder';
import UniversalFilterBar, { UFB_SELECT_CLASS, UFB_BTN_CLASS } from '@/components/common/UniversalFilterBar';
import { ColumnResizer, useTableColumnResize } from '@/utils/tableColumnResize';
import { STICKY_TH_BASE_STYLE, useComplianceTablePagination } from './useComplianceTableState';

const WATCH_DEFAULT_WIDTHS = { item: 250, type: 145, due: 125, owner: 165, status: 130, actions: 145 };
const WATCH_MIN_WIDTHS = { item: 160, type: 110, due: 100, owner: 120, status: 95, actions: 115 };
const LOG_DEFAULT_WIDTHS = { target: 260, stage: 110, channel: 115, recipient: 185, sent: 125 };
const LOG_MIN_WIDTHS = { target: 160, stage: 85, channel: 90, recipient: 130, sent: 100 };

export default function AlertsCalendarTab({
  tenantId,
  items = [],
  assets = [],
  monthlyInvoices = [],
  alertLogs = [],
  canWrite = false,
  canExport = false,
  onOpenImport = null,
  onGoTab = null,
  onReload,
  onToast,
  syncControls = null,
}) {
  const watchView = useComplianceView('watch');
  const { canExport: canExportPower } = useDataPowers({
    canExportOverride: canExport,
    canImportOverride: canWrite && Boolean(onOpenImport),
  });
  const dispatchView = useComplianceView('dispatch');
  const [running, setRunning] = useState(false);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [logSearch, setLogSearch] = useState('');
  const todayIso = useMemo(() => getISTTodayISO(), []);

  const [month, setMonth] = useState(todayIso.slice(0, 7));
  const [day, setDay] = useState('');
  const [year, number] = month.split('-').map(Number);
  const count = new Date(Date.UTC(year, number, 0)).getUTCDate();
  const offset = new Date(Date.UTC(year, number - 1, 1)).getUTCDay();
  const timeline = useMemo(() => {
    const comp = items
      .filter((it) => Boolean(it.expiry_date))
      .map((it) => ({ ...it, _kindTag: 'COMPLIANCE', health: evaluateExpiryHealth(it.expiry_date, it.workflow_status, todayIso) }));
    const assetAlerts = collectAssetExpiryAlerts(assets, todayIso).map((ae) => ({ ...ae, _kindTag: 'ASSET', _isAsset: true }));
    const billAlerts = (monthlyInvoices || [])
      .filter((iv) => Number(iv.outstanding_amount || 0) > 0 && iv.status !== 'PAID' && iv.due_date)
      .map((iv) => {
        const dl = daysUntilIST(iv.due_date, todayIso);
        const health =
          dl === null
            ? { tier: 'PERPETUAL', label: 'No Due', daysLeft: null, bg: '#f1f5f9', color: '#475569', border: '#cbd5e1' }
            : dl < 0
              ? { tier: 'EXPIRED', label: `Overdue ${Math.abs(dl)}d`, daysLeft: dl, bg: '#fef2f2', color: '#b91c1c', border: '#fecaca' }
              : dl <= 7
                ? { tier: 'CRITICAL', label: dl === 0 ? 'Due Today' : `Due in ${dl}d`, daysLeft: dl, bg: '#fff7ed', color: '#c2410c', border: '#fed7aa' }
                : { tier: 'UPCOMING', label: `Due in ${dl}d`, daysLeft: dl, bg: '#fefce8', color: '#a16207', border: '#fef08a' };
        return {
          id: `bill_${iv.id}`,
          title: `Monthly Bill ${iv.invoice_id} (${formatINR(iv.outstanding_amount, 2)})`,
          category: `Billable ID ${iv.billable_id}`,
          branch_name: 'Monthly Billing',
          expiry_date: iv.due_date,
          workflow_status: iv.status,
          owner_name: 'Accounts / Admin',
          _kindTag: 'MONTHLY_BILL',
          _isMonthlyBill: true,
          health,
        };
      });

    const q = search.trim().toLowerCase();
    const milestones = items.flatMap(item => complianceMilestones(item)
      .filter(([, date]) => date >= todayIso)
      .map(([kind, date]) => ({
        ...item, id: `${item.id}-${kind}`, title: `${kind} · ${item.title}`,
        _kindTag: 'COMPLIANCE', _milestone: true, expiry_date: date, health: evaluateExpiryHealth(date, 'ACTIVE', todayIso),
      })));
    return [...comp, ...assetAlerts, ...billAlerts, ...milestones]
      .filter((it) => it.health.daysLeft !== null)
      .filter((it) => {
        if (typeFilter !== 'ALL' && it._kindTag !== typeFilter) return false;
        if (!q) return true;
        return (
          String(it.title || '').toLowerCase().includes(q) ||
          String(it.category || '').toLowerCase().includes(q) ||
          String(it.branch_name || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (a.health.daysLeft ?? 9999) - (b.health.daysLeft ?? 9999));
  }, [items, assets, monthlyInvoices, todayIso, search, typeFilter]);

  const upcomingTimeline = useMemo(() => timeline.filter(it => day ? it.expiry_date === day : it.health.daysLeft <= 90), [day, timeline]);
  const counts = useMemo(() => {
    const map = new Map();
    for (const it of timeline) map.set(it.expiry_date, 1 + (map.get(it.expiry_date) || 0));
    return map;
  }, [timeline]);
  const filteredAlertLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    if (!q) return alertLogs || [];
    return (alertLogs || []).filter((l) =>
      String(l.message_preview || l.target_title || '').toLowerCase().includes(q) ||
      String(l.channel || '').toLowerCase().includes(q) ||
      String(l.recipient_name || l.recipient_email || '').toLowerCase().includes(q)
    );
  }, [alertLogs, logSearch]);

  const handleExportAlertsExcel = async () => {
    if (!canExportPower) return;
    const { exportAlertsCalendarExcel } = await import('./ComplianceAssetsExcelExport');
    await exportAlertsCalendarExcel({ upcomingTimeline, alertLogs: filteredAlertLogs });
    onToast('Exported 90-Day Watchlist & Alert Logs Excel.', 'success');
  };

  const handleExportAlertsCsv = () => {
    if (!canExportPower) return;
    const headers = [
      { header: 'Source Type', key: 'source' },
      { header: 'Title / Asset', key: 'title' },
      { header: 'Category', key: 'category' },
      { header: 'Branch', key: 'branch' },
      { header: 'Expiry Date', key: 'expiry' },
      { header: 'Health Status', key: 'health' },
      { header: 'Days Left', key: 'days' },
      { header: 'Owner', key: 'owner' },
      { header: 'Workflow Status', key: 'status' },
    ];
    const rows = (upcomingTimeline || []).map((it) => ({
      source: it._isAsset ? 'Asset' : (it.record_kind || 'Compliance'),
      title: it.title || '',
      category: it.category || '',
      branch: it.branch_name || '',
      expiry: it.expiry_date || '',
      health: it.health?.label || '',
      days: it.health?.daysLeft ?? '',
      owner: it.owner_name || it.owner_email || 'Admin',
      status: it.workflow_status || '',
    }));
    downloadCsvRows({ filename: `Compliance-Alerts-Calendar-${todayIso}.csv`, headers, rows });
    onToast('Exported 90-Day Watchlist to CSV.', 'success');
  };

  const watchPag = useComplianceTablePagination(upcomingTimeline, `watch|${day}|${search}|${typeFilter}`);
  const logPag = useComplianceTablePagination(filteredAlertLogs, `alog|${logSearch}`);
  const watchResize = useTableColumnResize('crm_comp_alerts_watch_widths', WATCH_DEFAULT_WIDTHS, WATCH_MIN_WIDTHS);
  const logResize = useTableColumnResize('crm_comp_alerts_log_widths', LOG_DEFAULT_WIDTHS, LOG_MIN_WIDTHS);
  const watchTotalMinWidth = Object.values(watchResize.colWidths).reduce((sum, w) => sum + (Number(w) || 120), 0);
  const logTotalMinWidth = Object.values(logResize.colWidths).reduce((sum, w) => sum + (Number(w) || 120), 0);

  const handleRunSweep = async () => {
    setRunning(true);
    try {
      const res = await runComplianceAlertCheck({ requestedTenantId: tenantId, manualTrigger: true });
      if (res.success) {
        onToast(res.message, 'success');
        await onReload();
      } else {
        onToast(res.error || 'Alert check failed.', 'error');
      }
    } finally {
      setRunning(false);
    }
  };

  const handleMarkInProgress = async (item) => {
    const res = await saveComplianceItem({ ...item, workflow_status: 'RENEWAL_IN_PROGRESS' }, tenantId);
    if (res.success) {
      onToast(`Marked "${item.title}" as Renewal In-Progress.`, 'success');
      await onReload();
    } else {
      onToast(res.error || 'Update failed.', 'error');
    }
  };

  return (
    <div className="flex flex-col gap-2.5 md:gap-3">
      {/* Compact Bar 1 */}
      <div className={`${watchView.compact ? styles.pageHeading : ''} crm-saas-card px-2.5 py-1.5 flex justify-between items-center flex-wrap gap-2`}>
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-6 h-6 rounded-md bg-orange-50 text-orange-600 inline-flex items-center justify-center shrink-0">
            <Calendar size={13} />
          </span>
          <span className="font-bold text-[13px] text-[var(--spc-view-text,#0f172a)] whitespace-nowrap">
            IST Renewal Calendar (90d)
          </span>
          <span
            className="px-2 py-0.5 rounded-md border border-solid border-orange-200 bg-orange-50 text-orange-800 text-[11.5px] font-semibold tabular-nums whitespace-nowrap"
            title="Triggers deduplicated alerts at 60 / 30 / 15 / 7 / 1 days prior to expiry + Overdue escalation (IST)"
          >
            {upcomingTimeline.length} due
          </span>
        </div>
        <div className="flex gap-1.5 flex-wrap items-center">
          {syncControls}
          <ExportSplitButton
            size="xs"
            label="Export"
            allowExport={canExport}
            filteredCount={upcomingTimeline.length}
            totalCount={timeline.length}
            onExportExcel={handleExportAlertsExcel}
            onExportCsv={handleExportAlertsCsv}
          />
          <ImportActionButton
            size="xs"
            allowImport={canWrite && Boolean(onOpenImport)}
            label="Import"
            onClick={onOpenImport}
          />
          {canWrite && (
            <button
              type="button"
              disabled={running}
              onClick={handleRunSweep}
              className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg border-0 bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold cursor-pointer shadow-sm transition-colors disabled:opacity-60 whitespace-nowrap"
            >
              <PlayCircle size={13} /> {running ? 'Scanning...' : 'Run Alert Check'}
            </button>
          )}
        </div>
      </div>

      {/* Monthly Calendar */}
      <section className={`crm-saas-card overflow-hidden ${styles.calendarPanel}`}>
        <div className={styles.toolbar}>
          <strong className="text-xs font-bold text-[var(--spc-view-text,#0f172a)]">Monthly calendar · IST</strong>
          <input
            type="month"
            aria-label="Calendar month"
            value={month}
            onChange={e => {
              if (e.target.value) { setMonth(e.target.value); setDay(''); }
            }}
            className="px-2 py-1 rounded-lg border border-solid border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-surface,#fff)] text-[var(--spc-view-text,#0f172a)] text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
          />
          <span className="text-[11.5px] text-[var(--spc-view-muted,#64748b)]">Select a due date to filter</span>
          {day && (
            <button
              type="button"
              onClick={() => setDay('')}
              className="ml-auto px-2 py-1 rounded-lg border border-solid border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11.5px] font-semibold cursor-pointer transition-colors"
            >
              Show 90 days
            </button>
          )}
        </div>
        <div className="p-2.5">
          <div className={styles.calendar}>
            {['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(label => (
              <strong key={label} className="text-[11px] font-semibold uppercase tracking-wider text-[var(--spc-view-muted,#64748b)] pb-1">{label}</strong>
            ))}
            {Array.from({ length: offset }, (_, i) => <span key={`gap${i}`} />)}
            {Array.from({ length: count }, (_, i) => {
              const key = `${month}-${String(i + 1).padStart(2, '0')}`;
              const total = counts.get(key);
              return <button type="button" key={key} aria-current={key === todayIso ? 'date' : undefined} disabled={!total} aria-pressed={key === day}
                aria-label={`${key} · ${total || 0} due`} onClick={() => setDay(key === day ? '' : key)}>
                <span className="tabular-nums">{i + 1}</span>
                {total ? <strong className="block text-[10px] mt-0.5 tabular-nums">{total} due</strong> : null}
              </button>;
            })}
          </div>
        </div>
      </section>

      <div className={`${watchView.compact ? styles.listPanel : ''} crm-saas-card p-2.5 flex flex-col gap-2`}>
        <UniversalFilterBar
          variant="embedded"
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder={watchView.compact ? 'Search alerts' : 'Search title, category, branch...'}
          searchAriaLabel="Search upcoming renewals"
          filterSheetTitle="Upcoming Renewals Filters"
          activeFilterCount={(typeFilter !== 'ALL' ? 1 : 0) + (day ? 1 : 0)}
          onReset={() => { setSearch(''); setTypeFilter('ALL'); setDay(''); }}
          filters={
            <>
              <span className="px-2 py-0.5 rounded-md border border-solid border-line bg-raised text-[11.5px] font-semibold text-ink tabular-nums whitespace-nowrap">
                {day ? formatISTDate(day) : '90d / Overdue'}: {upcomingTimeline.length}
              </span>
              <select aria-label="Source type" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className={UFB_SELECT_CLASS}>
                <option value="ALL">All Types</option>
                <option value="COMPLIANCE">Licenses &amp; Contracts</option>
                <option value="ASSET">Assets / SIM Due</option>
                <option value="MONTHLY_BILL">Monthly Bills Due</option>
              </select>
            </>
          }
          viewToggle={watchView.toggle}
        />
        {upcomingTimeline.length === 0 ? (
          <div className="p-6 text-center rounded-xl border border-dashed border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-raised,#f8fafc)]/50 text-[var(--spc-view-muted,#64748b)] text-xs">
            No matching renewals or bills for this period.
          </div>
        ) : (
          <div className={`${watchView.compact ? styles.listFrame : ''} border border-solid border-[var(--spc-view-border,#e2e8f0)] rounded-xl overflow-hidden`}>
            <div className={watchView.props.view === 'tiles' ? 'overflow-visible' : 'overflow-auto max-h-[calc(100vh-260px)] min-h-[180px]'}>
              <MobileTableView {...watchView.props}
                cards={watchView.compact && watchPag.visibleRows.map(it => ({
                  title: it.title,
                  subtitle: [it.category, it.branch_name].filter(Boolean).join(' · '),
                  meta: `Due · ${formatISTDate(it.expiry_date)}`,
                  value: it.owner_name || it.owner_email || 'Admin',
                }))}
              >
              <table data-column-resize-managed="true" className="table-fixed w-full border-collapse text-xs" style={{ minWidth: watchTotalMinWidth }}>
                <thead>
                  <tr className="bg-[var(--spc-view-raised,#f8fafc)] text-left text-[11px] font-semibold uppercase tracking-wider text-[var(--spc-view-muted,#64748b)]">
                    <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: watchResize.colWidths.item, minWidth: WATCH_MIN_WIDTHS.item }}>
                      Title &amp; Category
                      <ColumnResizer colKey="item" isResizing={watchResize.resizingCol === 'item'} onResizeStart={watchResize.handleResizeStart} onReset={watchResize.resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: watchResize.colWidths.type, minWidth: WATCH_MIN_WIDTHS.type }}>
                      Source Type
                      <ColumnResizer colKey="type" isResizing={watchResize.resizingCol === 'type'} onResizeStart={watchResize.handleResizeStart} onReset={watchResize.resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: watchResize.colWidths.due, minWidth: WATCH_MIN_WIDTHS.due }}>
                      Due Date (IST)
                      <ColumnResizer colKey="due" isResizing={watchResize.resizingCol === 'due'} onResizeStart={watchResize.handleResizeStart} onReset={watchResize.resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: watchResize.colWidths.owner, minWidth: WATCH_MIN_WIDTHS.owner }}>
                      Owner / Workflow
                      <ColumnResizer colKey="owner" isResizing={watchResize.resizingCol === 'owner'} onResizeStart={watchResize.handleResizeStart} onReset={watchResize.resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5 text-center" style={{ ...STICKY_TH_BASE_STYLE, width: watchResize.colWidths.status, minWidth: WATCH_MIN_WIDTHS.status }}>
                      Health
                      <ColumnResizer colKey="status" isResizing={watchResize.resizingCol === 'status'} onResizeStart={watchResize.handleResizeStart} onReset={watchResize.resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5 text-right" style={{ ...STICKY_TH_BASE_STYLE, minWidth: WATCH_MIN_WIDTHS.actions }}>
                      Quick Action
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {watchPag.visibleRows.map((it) => (
                    <tr key={it.id} className="border-0 border-b border-solid border-[var(--spc-view-border,#f1f5f9)] hover:bg-[var(--spc-view-info-bg,#f8fafc)] transition-colors">
                      <td data-detail="Alert" className="px-3 py-2.5">
                        <div className="font-semibold text-[var(--spc-view-text,#0f172a)]">{it.title}</div>
                        <div className="text-[11px] text-[var(--spc-view-muted,#64748b)] mt-0.5">{it.category} · {it.branch_name}</div>
                      </td>
                      <td data-detail="Source" className="px-3 py-2.5 text-[11px] font-semibold">
                        <span className="px-2 py-0.5 rounded-md bg-[var(--spc-view-raised,#f1f5f9)] text-[var(--spc-view-muted,#475569)]">
                          {it._isMonthlyBill ? 'Monthly Bill' : it._isAsset ? 'Asset / SIM' : 'Compliance'}
                        </span>
                      </td>
                      <td data-detail="Due date (IST)" className="px-3 py-2.5 font-semibold whitespace-nowrap tabular-nums">{formatISTDate(it.expiry_date)}</td>
                      <td data-detail="Owner / workflow" className="px-3 py-2.5 text-[11px]">
                        <div className="font-medium text-[var(--spc-view-text,#0f172a)]">{it.owner_name || it.owner_email || 'Admin'}</div>
                        <div className="text-[10px] text-[var(--spc-view-muted,#64748b)]">{it.workflow_status}</div>
                      </td>
                      <td data-card-status="true" className="px-3 py-2.5 text-center">
                        <span
                          className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold border border-solid whitespace-nowrap"
                          style={{ background: it.health.bg, color: it.health.color, borderColor: it.health.border }}
                        >
                          {it.health.label}
                        </span>
                      </td>
                      <td data-card-actions="true" className="px-3 py-2.5 text-right whitespace-nowrap">
                        {it._isMonthlyBill && onGoTab ? (
                          <button data-primary="true" type="button" onClick={() => onGoTab('monthly_billing')} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-solid border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[11px] font-semibold cursor-pointer transition-colors">
                            <CreditCard size={11} /> Pay Bill
                          </button>
                        ) : canWrite && !it._milestone && !it._isAsset && !it._isMonthlyBill && it.workflow_status !== 'RENEWAL_IN_PROGRESS' ? (
                          <button data-primary="true" type="button" onClick={() => handleMarkInProgress(it)} className="px-2.5 py-1 rounded-lg border border-solid border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-surface,#fff)] hover:bg-[var(--spc-view-raised,#f8fafc)] text-[var(--spc-view-text,#0f172a)] text-[11px] font-semibold cursor-pointer transition-colors">
                            Mark In-Progress
                          </button>
                        ) : (
                          <span className="text-[11px] text-[var(--spc-view-muted,#94a3b8)]">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </MobileTableView>
            </div>
            <div className="border-0 border-t border-solid border-[var(--spc-view-border,#e2e8f0)] px-3 py-1">
              <StandardTablePagination
                currentPage={watchPag.currentPage}
                totalRecords={watchPag.totalRecords}
                pageSize={watchPag.pageSize}
                onPageChange={watchPag.onPageChange}
                onPageSizeChange={watchPag.onPageSizeChange}
              />
            </div>
          </div>
        )}
      </div>

      {/* Sent Alert Logs */}
      <div className="crm-saas-card p-2.5 flex flex-col gap-2">
        <UniversalFilterBar
          variant="embedded"
          searchValue={logSearch}
          onSearchChange={setLogSearch}
          searchPlaceholder="Search dispatched alerts..."
          searchAriaLabel="Search alert dispatch log"
          onReset={() => setLogSearch('')}
          filters={
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-solid border-indigo-200 bg-indigo-50 text-indigo-700 text-[11.5px] font-semibold tabular-nums whitespace-nowrap">
              <Bell size={12} /> Alert Log: {filteredAlertLogs.length}
            </span>
          }
          viewToggle={dispatchView.toggle}
        />
        {filteredAlertLogs.length === 0 ? (
          <div className="p-6 text-center rounded-xl border border-dashed border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-raised,#f8fafc)]/50 text-xs text-[var(--spc-view-muted,#64748b)]">No matching alert logs recorded yet.</div>
        ) : (
          <div className="border border-solid border-[var(--spc-view-border,#e2e8f0)] rounded-xl max-md:overflow-visible overflow-hidden">
            <div className={dispatchView.props.view === 'tiles' ? 'overflow-visible' : 'overflow-auto max-h-[320px] min-h-[140px]'}>
              <MobileTableView {...dispatchView.props}>
              <table data-column-resize-managed="true" className="table-fixed w-full border-collapse text-xs" style={{ minWidth: logTotalMinWidth }}>
                <thead>
                  <tr className="bg-[var(--spc-view-raised,#f8fafc)] text-left text-[11px] font-semibold uppercase tracking-wider text-[var(--spc-view-muted,#64748b)]">
                    <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: logResize.colWidths.target, minWidth: LOG_MIN_WIDTHS.target }}>
                      Alert Message
                      <ColumnResizer colKey="target" isResizing={logResize.resizingCol === 'target'} onResizeStart={logResize.handleResizeStart} onReset={logResize.resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: logResize.colWidths.stage, minWidth: LOG_MIN_WIDTHS.stage }}>
                      Stage
                      <ColumnResizer colKey="stage" isResizing={logResize.resizingCol === 'stage'} onResizeStart={logResize.handleResizeStart} onReset={logResize.resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: logResize.colWidths.channel, minWidth: LOG_MIN_WIDTHS.channel }}>
                      Channel
                      <ColumnResizer colKey="channel" isResizing={logResize.resizingCol === 'channel'} onResizeStart={logResize.handleResizeStart} onReset={logResize.resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: logResize.colWidths.recipient, minWidth: LOG_MIN_WIDTHS.recipient }}>
                      Recipient
                      <ColumnResizer colKey="recipient" isResizing={logResize.resizingCol === 'recipient'} onResizeStart={logResize.handleResizeStart} onReset={logResize.resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, minWidth: LOG_MIN_WIDTHS.sent }}>
                      Sent On (IST)
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {logPag.visibleRows.map((log) => (
                    <tr key={log.id} className="border-0 border-b border-solid border-[var(--spc-view-border,#f1f5f9)] hover:bg-[var(--spc-view-info-bg,#f8fafc)] transition-colors">
                      <td className="px-3 py-2.5 font-medium text-[var(--spc-view-text,#0f172a)]">{log.message_preview || log.target_title}</td>
                      <td className="px-3 py-2.5 text-[11px] font-semibold">{log.trigger_stage}</td>
                      <td className="px-3 py-2.5 text-[11px] text-[var(--spc-view-muted,#475569)]">{log.channel} · {log.delivery_status}</td>
                      <td className="px-3 py-2.5 text-[11px]">{log.recipient_name || log.recipient_email || 'Admin'}</td>
                      <td className="px-3 py-2.5 text-[11px] whitespace-nowrap tabular-nums text-[var(--spc-view-muted,#64748b)]">{formatISTDate(log.sent_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </MobileTableView>
            </div>
            <div className="border-0 border-t border-solid border-[var(--spc-view-border,#e2e8f0)] px-3 py-1">
              <StandardTablePagination
                currentPage={logPag.currentPage}
                totalRecords={logPag.totalRecords}
                pageSize={logPag.pageSize}
                onPageChange={logPag.onPageChange}
                onPageSizeChange={logPag.onPageSizeChange}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
