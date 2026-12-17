'use client';

import styles from './ComplianceAssets.module.css';
import { complianceMilestones } from '@/lib/complianceAssets';
import { MobileTableView, useComplianceView } from './ComplianceRecordTiles';

import React, { useState, useMemo } from 'react';
import { Bell, PlayCircle, Calendar, Clock, Download, Upload, CreditCard } from 'lucide-react';
import { exportAlertsCalendarExcel } from './ComplianceAssetsExcelExport';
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
}) {
  const watchView = useComplianceView('watch');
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
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Header Control */}
      <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontWeight: 800, fontSize: 15 }}>
            <Calendar size={17} color="#ea580c" /> IST Renewal Calendar & Auto-Alert Engine (Next 90 Days)
          </div>
          <div style={{ fontSize: 12, color: 'var(--spc-view-muted, #64748b)', marginTop: 2 }}>
            Triggers deduplicated alerts at <strong>60 / 30 / 15 / 7 / 1 days</strong> prior to expiry + Overdue escalation (IST).
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          {canExport && (
            <button
              type="button"
              onClick={async () => {
                await exportAlertsCalendarExcel({ upcomingTimeline, alertLogs: filteredAlertLogs });
                onToast('Exported 90-Day Watchlist & Alert Logs Excel.', 'success');
              }}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '8px 12px', borderRadius: 8, border: '1px solid var(--spc-view-border, #cbd5e1)', background: 'transparent', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
            >
              <Download size={14} /> Export Excel
            </button>
          )}
          {onOpenImport && (
            <button
              type="button"
              onClick={onOpenImport}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '8px 12px', borderRadius: 8, border: '1px solid #0f766e', background: '#f0fdfa', color: '#0f766e', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
            >
              <Upload size={14} /> Import Excel
            </button>
          )}
          {canWrite && (
            <button
              type="button"
              disabled={running}
              onClick={handleRunSweep}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 8, border: 'none', background: '#ea580c', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
            >
              <PlayCircle size={14} /> {running ? 'Scanning IST Dates...' : 'Run Alert Check Now'}
            </button>
          )}
        </div>
      </div>

      {/* 90-Day Watchlist */}
      <section style={{ padding: 12, border: '1px solid var(--border-light, #dbe2ea)', borderRadius: 12 }}>
        <div className={styles.toolbar}>
          <strong>Monthly calendar · IST</strong>
          <input type="month" aria-label="Calendar month" value={month} onChange={e => {
            if (e.target.value) { setMonth(e.target.value); setDay(''); }
          }} />
          <span>Choose a date to filter the list</span>
          {day && <button type="button" onClick={() => setDay('')}>Show 90 days</button>}
        </div>
        <div className={styles.calendar}>
          {['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(label => <strong key={label}>{label}</strong>)}
          {Array.from({ length: offset }, (_, i) => <span key={`gap${i}`} />)}
          {Array.from({ length: count }, (_, i) => {
            const key = `${month}-${String(i + 1).padStart(2, '0')}`;
            const total = counts.get(key);
            return <button type="button" key={key} disabled={!total} aria-pressed={key === day}
              aria-label={`${key} · ${total || 0} due`} onClick={() => setDay(key === day ? '' : key)}>
              {i + 1}{total ? <strong style={{ display: 'block' }}>{total} due</strong> : null}
            </button>;
          })}
        </div>
      </section>

      <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
          <h3 style={{ margin: 0, fontSize: 14, fontWeight: 700 }}>{day ? formatISTDate(day) : 'Due within 90 days / overdue'} ({upcomingTimeline.length})</h3>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title, category, branch..."
              style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid var(--spc-view-border, #cbd5e1)', fontSize: 12, width: 210, background: 'var(--spc-view-surface, #fff)', color: 'var(--spc-view-ink, #0f172a)' }}
            />
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid var(--spc-view-border, #cbd5e1)', fontSize: 12, background: 'var(--spc-view-surface, #fff)', color: 'var(--spc-view-ink, #0f172a)' }}
            >
              <option value="ALL">All Types</option>
              <option value="COMPLIANCE">Licenses &amp; Contracts</option>
              <option value="ASSET">Assets / SIM Due</option>
              <option value="MONTHLY_BILL">Monthly Bills Due</option>
            </select>
            {watchView.toggle}
          </div>
        </div>
        {upcomingTimeline.length === 0 ? (
          <div style={{ padding: 20, textAlign: 'center', color: 'var(--spc-view-muted, #64748b)', fontSize: 13 }}>
            No matching renewals or bills for this period.
          </div>
        ) : (
          <div style={{ border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 10, overflow: 'hidden' }}>
            <div style={watchView.props.view === 'tiles' ? { overflow: 'visible' } : { overflow: 'auto', maxHeight: 'calc(100vh - 360px)', minHeight: 180 }}>
              <MobileTableView {...watchView.props}>
              <table data-column-resize-managed="true" style={{ tableLayout: 'fixed', width: '100%', minWidth: watchTotalMinWidth, borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                  <tr style={{ textAlign: 'left', color: 'var(--spc-view-muted, #64748b)' }}>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '8px 10px', width: watchResize.colWidths.item, minWidth: WATCH_MIN_WIDTHS.item }}>
                      Title &amp; Category
                      <ColumnResizer colKey="item" isResizing={watchResize.resizingCol === 'item'} onResizeStart={watchResize.handleResizeStart} onReset={watchResize.resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '8px 10px', width: watchResize.colWidths.type, minWidth: WATCH_MIN_WIDTHS.type }}>
                      Source Type
                      <ColumnResizer colKey="type" isResizing={watchResize.resizingCol === 'type'} onResizeStart={watchResize.handleResizeStart} onReset={watchResize.resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '8px 10px', width: watchResize.colWidths.due, minWidth: WATCH_MIN_WIDTHS.due }}>
                      Due Date (IST)
                      <ColumnResizer colKey="due" isResizing={watchResize.resizingCol === 'due'} onResizeStart={watchResize.handleResizeStart} onReset={watchResize.resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '8px 10px', width: watchResize.colWidths.owner, minWidth: WATCH_MIN_WIDTHS.owner }}>
                      Owner / Workflow
                      <ColumnResizer colKey="owner" isResizing={watchResize.resizingCol === 'owner'} onResizeStart={watchResize.handleResizeStart} onReset={watchResize.resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '8px 10px', textAlign: 'center', width: watchResize.colWidths.status, minWidth: WATCH_MIN_WIDTHS.status }}>
                      Health
                      <ColumnResizer colKey="status" isResizing={watchResize.resizingCol === 'status'} onResizeStart={watchResize.handleResizeStart} onReset={watchResize.resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '8px 10px', textAlign: 'right', minWidth: WATCH_MIN_WIDTHS.actions }}>
                      Quick Action
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {watchPag.visibleRows.map((it) => (
                    <tr key={it.id} style={{ borderBottom: '1px solid var(--spc-view-border, #e2e8f0)' }}>
                      <td style={{ padding: '9px 10px' }}>
                        <div style={{ fontWeight: 700, color: 'var(--spc-view-ink, #0f172a)' }}>{it.title}</div>
                        <div style={{ fontSize: 11, color: '#64748b' }}>{it.category} · {it.branch_name}</div>
                      </td>
                      <td style={{ padding: '9px 10px', fontSize: 11, fontWeight: 700 }}>
                        {it._isMonthlyBill ? 'Monthly Bill' : it._isAsset ? 'Asset / SIM' : 'Compliance'}
                      </td>
                      <td style={{ padding: '9px 10px', fontWeight: 700, whiteSpace: 'nowrap' }}>{formatISTDate(it.expiry_date)}</td>
                      <td style={{ padding: '9px 10px', fontSize: 11 }}>
                        <div>{it.owner_name || it.owner_email || 'Admin'}</div>
                        <div style={{ fontSize: 10, color: '#64748b' }}>{it.workflow_status}</div>
                      </td>
                      <td style={{ padding: '9px 10px', textAlign: 'center' }}>
                        <span style={{ display: 'inline-block', padding: '2px 8px', borderRadius: 99, fontSize: 11, fontWeight: 800, background: it.health.bg, color: it.health.color, border: `1px solid ${it.health.border}` }}>
                          {it.health.label}
                        </span>
                      </td>
                      <td style={{ padding: '9px 10px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                        {it._isMonthlyBill && onGoTab ? (
                          <button type="button" onClick={() => onGoTab('monthly_billing')} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 9px', borderRadius: 7, border: '1px solid #047857', background: '#ecfdf5', color: '#047857', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
                            <CreditCard size={11} /> Pay Bill
                          </button>
                        ) : canWrite && !it._milestone && !it._isAsset && !it._isMonthlyBill && it.workflow_status !== 'RENEWAL_IN_PROGRESS' ? (
                          <button type="button" onClick={() => handleMarkInProgress(it)} style={{ padding: '4px 9px', borderRadius: 7, border: '1px solid #cbd5e1', background: '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
                            Mark In-Progress
                          </button>
                        ) : (
                          <span style={{ fontSize: 11, color: '#94a3b8' }}>—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </MobileTableView>
            </div>
            <StandardTablePagination
              currentPage={watchPag.currentPage}
              totalRecords={watchPag.totalRecords}
              pageSize={watchPag.pageSize}
              onPageChange={watchPag.onPageChange}
              onPageSizeChange={watchPag.onPageSizeChange}
            />
          </div>
        )}
      </div>

      {/* Sent Alert Logs */}
      <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <Bell size={15} color="#4f46e5" />
            <h3 style={{ margin: 0, fontSize: 14, fontWeight: 700 }}>Alert Dispatch Log ({filteredAlertLogs.length})</h3>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <input
              value={logSearch}
              onChange={(e) => setLogSearch(e.target.value)}
              placeholder="Search dispatched alerts..."
              style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid var(--spc-view-border, #cbd5e1)', fontSize: 12, width: 210, background: 'var(--spc-view-surface, #fff)', color: 'var(--spc-view-ink, #0f172a)' }}
            />
            {dispatchView.toggle}
          </div>
        </div>
        {filteredAlertLogs.length === 0 ? (
          <div style={{ fontSize: 12, color: 'var(--spc-view-muted, #64748b)' }}>No matching alert logs recorded yet.</div>
        ) : (
          <div style={{ border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 10, overflow: 'hidden' }}>
            <div style={dispatchView.props.view === 'tiles' ? { overflow: 'visible' } : { overflow: 'auto', maxHeight: 300, minHeight: 140 }}>
              <MobileTableView {...dispatchView.props}>
              <table data-column-resize-managed="true" style={{ tableLayout: 'fixed', width: '100%', minWidth: logTotalMinWidth, borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                  <tr style={{ textAlign: 'left', color: 'var(--spc-view-muted, #64748b)', fontSize: 11 }}>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '8px 10px', width: logResize.colWidths.target, minWidth: LOG_MIN_WIDTHS.target }}>
                      Alert Message
                      <ColumnResizer colKey="target" isResizing={logResize.resizingCol === 'target'} onResizeStart={logResize.handleResizeStart} onReset={logResize.resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '8px 10px', width: logResize.colWidths.stage, minWidth: LOG_MIN_WIDTHS.stage }}>
                      Stage
                      <ColumnResizer colKey="stage" isResizing={logResize.resizingCol === 'stage'} onResizeStart={logResize.handleResizeStart} onReset={logResize.resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '8px 10px', width: logResize.colWidths.channel, minWidth: LOG_MIN_WIDTHS.channel }}>
                      Channel
                      <ColumnResizer colKey="channel" isResizing={logResize.resizingCol === 'channel'} onResizeStart={logResize.handleResizeStart} onReset={logResize.resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '8px 10px', width: logResize.colWidths.recipient, minWidth: LOG_MIN_WIDTHS.recipient }}>
                      Recipient
                      <ColumnResizer colKey="recipient" isResizing={logResize.resizingCol === 'recipient'} onResizeStart={logResize.handleResizeStart} onReset={logResize.resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '8px 10px', minWidth: LOG_MIN_WIDTHS.sent }}>
                      Sent On (IST)
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {logPag.visibleRows.map((log) => (
                    <tr key={log.id} style={{ borderBottom: '1px solid var(--spc-view-border, #e2e8f0)' }}>
                      <td style={{ padding: '8px 10px', fontWeight: 600 }}>{log.message_preview || log.target_title}</td>
                      <td style={{ padding: '8px 10px', fontSize: 11 }}>{log.trigger_stage}</td>
                      <td style={{ padding: '8px 10px', fontSize: 11 }}>{log.channel} · {log.delivery_status}</td>
                      <td style={{ padding: '8px 10px', fontSize: 11 }}>{log.recipient_name || log.recipient_email || 'Admin'}</td>
                      <td style={{ padding: '8px 10px', fontSize: 11, whiteSpace: 'nowrap' }}>{formatISTDate(log.sent_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </MobileTableView>
            </div>
            <StandardTablePagination
              currentPage={logPag.currentPage}
              totalRecords={logPag.totalRecords}
              pageSize={logPag.pageSize}
              onPageChange={logPag.onPageChange}
              onPageSizeChange={logPag.onPageSizeChange}
            />
          </div>
        )}
      </div>
    </div>
  );
}
