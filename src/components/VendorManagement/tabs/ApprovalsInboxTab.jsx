'use client';

import React, { useMemo, useState } from 'react';
import { Check, RotateCcw, X } from 'lucide-react';
import { actOnPoApproval } from '@/app/actions/vendorManagement';
import { formatCurrencyINR } from '@/lib/vendorManagement';
import styles from '../VendorManagement.module.css';

export default function ApprovalsInboxTab({ ws, tenantId, reload, notify }) {
  const [busyId, setBusyId] = useState('');
  const [showHistory, setShowHistory] = useState(false);

  const poMap = useMemo(() => Object.fromEntries((ws.purchaseOrders || []).map((p) => [p.id, p])), [ws.purchaseOrders]);
  const vendorMap = useMemo(() => Object.fromEntries((ws.vendors || []).map((v) => [v.id, v])), [ws.vendors]);

  const rows = useMemo(() => {
    return (ws.approvals || []).filter((a) => showHistory ? true : a.status === 'PENDING');
  }, [ws.approvals, showHistory]);

  const handleDecision = async (approval, decision) => {
    let remarks = '';
    if (decision !== 'APPROVED') {
      remarks = window.prompt(`Enter remarks for ${decision} (${poMap[approval.po_id]?.po_number}):`) || '';
      if (!remarks.trim()) return notify('Remarks are mandatory for Return / Reject.', 'error');
    } else {
      remarks = window.prompt('Optional approval remarks (leave blank to proceed):') || '';
    }
    setBusyId(approval.id);
    const res = await actOnPoApproval({ poId: approval.po_id, approvalId: approval.id, decision, remarks }, tenantId);
    setBusyId('');
    if (!res?.success) return notify(res?.error || 'Action failed', 'error');
    if (res.isFinalApproved) {
      const ch = (res.notifyResults || []).map((r) => `${r.channel}:${r.status}`).join(', ');
      notify(`FINAL APPROVED & AUTO-SENT to vendor! (${ch || 'Logged'})`);
    } else {
      notify(`Approval step marked ${decision}.`);
    }
    await reload();
  };

  return (
    <div className={styles.panel}>
      <div className={styles.panelHeader}>
        <div>
          <h3 className={styles.panelTitle}>Multi-Level Approvals Inbox ({rows.length})</h3>
          <div style={{ fontSize: 11.5, color: '#64748b' }}>
            Maker–Checker enforced: creators cannot self-approve their own PO. Final approval automatically triggers Vendor Email + WhatsApp!
          </div>
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 600 }}>
          <input type="checkbox" checked={showHistory} onChange={(e) => setShowHistory(e.target.checked)} />
          Show Approval History
        </label>
      </div>

      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>PO #</th>
              <th>Vendor</th>
              <th>PO Value</th>
              <th>Approval Slab</th>
              <th>Created By</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={7} className={styles.emptyState}>No pending approvals! 🎉</td></tr>
            ) : rows.map((a) => {
              const po = poMap[a.po_id];
              const v = vendorMap[po?.vendor_id];
              return (
                <tr key={a.id}>
                  <td><strong>{po?.po_number || '-'}</strong><div style={{ fontSize: 11, color: '#64748b' }}>{po?.order_type}</div></td>
                  <td>{v?.company_name || '-'}</td>
                  <td><strong>{formatCurrencyINR(po?.grand_total || 0)}</strong></td>
                  <td><strong>{a.slab_label}</strong></td>
                  <td style={{ fontSize: 12 }}>{po?.created_by_name || '-'}</td>
                  <td>
                    <span className={styles.badge} style={{
                      background: a.status === 'APPROVED' ? '#dcfce7' : a.status === 'PENDING' ? '#fef3c7' : a.status === 'REJECTED' ? '#fee2e2' : '#f1f5f9',
                      color: a.status === 'APPROVED' ? '#166534' : a.status === 'PENDING' ? '#92400e' : a.status === 'REJECTED' ? '#991b1b' : '#475569',
                    }}>{a.status}</span>
                    {a.acted_by_name && <div style={{ fontSize: 10.5, color: '#64748b', marginTop: 2 }}>{a.acted_by_name}</div>}
                  </td>
                  <td>
                    {a.status === 'PENDING' ? (
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button type="button" className={`${styles.btn} ${styles.btnSuccess} ${styles.btnSm}`} disabled={busyId === a.id} onClick={() => handleDecision(a, 'APPROVED')}>
                          <Check size={12} /> Approve
                        </button>
                        <button type="button" className={`${styles.btn} ${styles.btnSm}`} disabled={busyId === a.id} onClick={() => handleDecision(a, 'RETURNED')}>
                          <RotateCcw size={12} /> Return
                        </button>
                        <button type="button" className={`${styles.btn} ${styles.btnDanger} ${styles.btnSm}`} disabled={busyId === a.id} onClick={() => handleDecision(a, 'REJECTED')}>
                          <X size={12} /> Reject
                        </button>
                      </div>
                    ) : (
                      <span style={{ fontSize: 11.5, color: '#64748b' }}>{a.remarks || '-'}</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
