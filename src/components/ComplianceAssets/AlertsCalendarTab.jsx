'use client';

import React, { useState, useMemo } from 'react';
import { Bell, PlayCircle, Calendar, Clock, Download, Upload } from 'lucide-react';
import { exportAlertsCalendarExcel } from './ComplianceAssetsExcelExport';
import {
  collectAssetExpiryAlerts,
  evaluateExpiryHealth,
  formatISTDate,
  getISTTodayISO,
} from '@/lib/complianceAssets';
import { runComplianceAlertCheck, saveComplianceItem } from '@/app/actions/complianceAssets';

export default function AlertsCalendarTab({
  tenantId,
  items = [],
  assets = [],
  alertLogs = [],
  canWrite = false,
  canExport = false,
  onOpenImport = null,
  onReload,
  onToast,
}) {
  const [running, setRunning] = useState(false);
  const todayIso = useMemo(() => getISTTodayISO(), []);

  const upcomingTimeline = useMemo(() => {
    const comp = items
      .filter((it) => Boolean(it.expiry_date))
      .map((it) => ({ ...it, _isAsset: false, health: evaluateExpiryHealth(it.expiry_date, it.workflow_status, todayIso) }));
    const assetAlerts = collectAssetExpiryAlerts(assets, todayIso).map((ae) => ({ ...ae, _isAsset: true }));
    return [...comp, ...assetAlerts]
      .filter((it) => it.health.daysLeft !== null && it.health.daysLeft <= 90)
      .sort((a, b) => (a.health.daysLeft ?? 9999) - (b.health.daysLeft ?? 9999));
  }, [items, assets, todayIso]);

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
                await exportAlertsCalendarExcel({ upcomingTimeline, alertLogs });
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
      <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 16 }}>
        <h3 style={{ margin: '0 0 12px', fontSize: 14, fontWeight: 700 }}>Due Within 90 Days / Overdue ({upcomingTimeline.length})</h3>
        {upcomingTimeline.length === 0 ? (
          <div style={{ padding: 20, textAlign: 'center', color: 'var(--spc-view-muted, #64748b)', fontSize: 13 }}>
            All clear! No renewals due within 90 days.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {upcomingTimeline.map((it) => (
              <div key={it.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, padding: '10px 12px', borderRadius: 10, border: `1px solid ${it.health.border}`, background: it.health.bg }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 13, color: '#0f172a' }}>
                    {it.title}{' '}
                    <span style={{ fontSize: 11, fontWeight: 600, color: '#475569' }}>({it.category} · {it.branch_name})</span>
                  </div>
                  <div style={{ fontSize: 11, color: '#475569', marginTop: 2 }}>
                    Expiry: <strong>{formatISTDate(it.expiry_date)}</strong> · Owner: {it.owner_name || it.owner_email || 'Admin'} · Workflow: <strong>{it.workflow_status}</strong>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 11, fontWeight: 800, color: it.health.color }}>{it.health.label}</span>
                  {canWrite && !it._isAsset && it.workflow_status !== 'RENEWAL_IN_PROGRESS' && (
                    <button type="button" onClick={() => handleMarkInProgress(it)} style={{ padding: '5px 10px', borderRadius: 7, border: '1px solid #cbd5e1', background: '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
                      Mark In-Progress
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Sent Alert Logs */}
      <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 10 }}>
          <Bell size={15} color="#4f46e5" />
          <h3 style={{ margin: 0, fontSize: 14, fontWeight: 700 }}>Alert Dispatch Log ({alertLogs.length})</h3>
        </div>
        {alertLogs.length === 0 ? (
          <div style={{ fontSize: 12, color: 'var(--spc-view-muted, #64748b)' }}>No alerts dispatched yet. Click &quot;Run Alert Check Now&quot; to scan expiring items.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 7, maxHeight: 280, overflowY: 'auto' }}>
            {alertLogs.map((log) => (
              <div key={log.id} style={{ borderBottom: '1px dashed var(--spc-view-border, #e2e8f0)', paddingBottom: 7, fontSize: 12 }}>
                <div style={{ fontWeight: 700, color: 'var(--spc-view-ink, #0f172a)' }}>{log.message_preview || log.target_title}</div>
                <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)', display: 'flex', alignItems: 'center', gap: 8, marginTop: 2 }}>
                  <Clock size={11} /> {formatISTDate(log.sent_at)} · Stage: {log.trigger_stage} · Channel: {log.channel} · Recipient: {log.recipient_name || log.recipient_email || 'Admin'}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
