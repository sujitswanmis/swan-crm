'use client';

import React, { useState } from 'react';
import { RefreshCw, Play } from 'lucide-react';
import { retryVendorNotification } from '@/app/actions/vendorManagement';
import { triggerVendorRemindersNow } from '@/app/actions/vendorPhase234';
import styles from '../VendorManagement.module.css';

export default function NotificationsAuditTab({ ws, p234, tenantId, reload, notify }) {
  const [view, setView] = useState('notifications');
  const [busyId, setBusyId] = useState('');
  const [sweeping, setSweeping] = useState(false);

  const handleRunSweep = async () => {
    setSweeping(true);
    const res = await triggerVendorRemindersNow(tenantId);
    setSweeping(false);
    if (!res?.success) return notify(res?.error || 'Reminder sweep failed', 'error');
    notify(`Reminder sweep complete! Sent ${res.alertsSent} alert(s). MSME due: ${res.summary?.msme_due || 0}, Rate expiry: ${res.summary?.rate_expiry || 0}.`);
    await reload();
  };

  const handleRetry = async (logId) => {
    setBusyId(logId);
    const res = await retryVendorNotification(logId, tenantId);
    setBusyId('');
    if (!res?.success) return notify(res?.error || 'Retry failed', 'error');
    notify('Notification re-dispatched!');
    await reload();
  };

  return (
    <div className={styles.panel}>
      <div className={styles.panelHeader}>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className={`${styles.btn} ${view === 'notifications' ? styles.btnPrimary : ''}`} onClick={() => setView('notifications')}>
            Notification Logs ({(ws.notificationLogs || []).length})
          </button>
          <button type="button" className={`${styles.btn} ${view === 'audit' ? styles.btnPrimary : ''}`} onClick={() => setView('audit')}>
            Audit Trail ({(ws.auditLogs || []).length})
          </button>
          <button type="button" className={`${styles.btn} ${view === 'reminders' ? styles.btnPrimary : ''}`} onClick={() => setView('reminders')}>
            Reminder Runs ({(p234?.reminderRuns || []).length})
          </button>
        </div>
        <button type="button" className={`${styles.btn} ${styles.btnSuccess}`} disabled={sweeping} onClick={handleRunSweep}>
          <Play size={13} /> {sweeping ? 'Running...' : 'Run Reminder Sweep Now'}
        </button>
      </div>

      {view === 'notifications' ? (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead><tr><th>Time</th><th>Event</th><th>Channel</th><th>Recipient</th><th>Subject</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              {(ws.notificationLogs || []).length === 0 ? (
                <tr><td colSpan={7} className={styles.emptyState}>No alerts sent yet.</td></tr>
              ) : ws.notificationLogs.map((n) => (
                <tr key={n.id}>
                  <td style={{ fontSize: 11.5 }}>{new Date(n.created_at).toLocaleString('en-IN')}</td>
                  <td>{n.event_type}</td>
                  <td><strong>{n.channel}</strong></td>
                  <td style={{ fontSize: 11.5 }}>{n.recipient || '-'}</td>
                  <td style={{ fontSize: 12 }}>{n.subject}</td>
                  <td>
                    <span className={styles.badge} style={{
                      background: n.status === 'SENT' ? '#dcfce7' : n.status === 'SKIPPED' ? '#fef3c7' : '#fee2e2',
                      color: n.status === 'SENT' ? '#166534' : n.status === 'SKIPPED' ? '#92400e' : '#991b1b',
                    }}>{n.status}</span>
                    {n.error_message && <div style={{ fontSize: 10.5, color: '#b91c1c', maxWidth: 200 }}>{n.error_message}</div>}
                  </td>
                  <td>
                    {n.status !== 'SENT' && n.po_id && (
                      <button type="button" className={`${styles.btn} ${styles.btnSm}`} disabled={busyId === n.id} onClick={() => handleRetry(n.id)}>
                        <RefreshCw size={12} /> Retry
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : view === 'reminders' ? (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead><tr><th>Time</th><th>Source</th><th>Triggered By</th><th>Alerts Sent</th><th>Summary</th></tr></thead>
            <tbody>
              {(p234?.reminderRuns || []).length === 0 ? (
                <tr><td colSpan={5} className={styles.emptyState}>No reminder sweeps run yet. Click “Run Reminder Sweep Now” or trigger <code>/api/cron/vendor-reminders</code>.</td></tr>
              ) : p234.reminderRuns.map((r) => (
                <tr key={r.id}>
                  <td style={{ fontSize: 11.5 }}>{new Date(r.created_at).toLocaleString('en-IN')}</td>
                  <td><span className={styles.badge} style={{ background: '#dbeafe', color: '#1d4ed8' }}>{r.trigger_source}</span></td>
                  <td>{r.triggered_by}</td>
                  <td><strong>{r.alerts_sent}</strong></td>
                  <td style={{ fontSize: 11.5, fontFamily: 'monospace' }}>{JSON.stringify(r.summary_json || {})}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Entity</th><th>Summary</th></tr></thead>
            <tbody>
              {(ws.auditLogs || []).length === 0 ? (
                <tr><td colSpan={5} className={styles.emptyState}>No audit events yet.</td></tr>
              ) : ws.auditLogs.map((a) => (
                <tr key={a.id}>
                  <td style={{ fontSize: 11.5 }}>{new Date(a.created_at).toLocaleString('en-IN')}</td>
                  <td><strong>{a.actor_name}</strong><div style={{ fontSize: 10.5, color: '#64748b' }}>{a.actor_type}</div></td>
                  <td><span className={styles.badge} style={{ background: '#f1f5f9', color: '#334155' }}>{a.action}</span></td>
                  <td>{a.entity_type}</td>
                  <td style={{ fontSize: 12 }}>{a.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
