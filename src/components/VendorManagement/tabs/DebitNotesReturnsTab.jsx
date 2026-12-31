'use client';

import React, { useMemo, useState } from 'react';
import { Plus, Check, X } from 'lucide-react';
import { createDebitNote, settleDebitNote } from '@/app/actions/vendorPhase234';
import { formatCurrencyINR } from '@/lib/vendorManagement';
import styles from '../VendorManagement.module.css';

export default function DebitNotesReturnsTab({ ws, p234, tenantId, reload, notify }) {
  const [modal, setModal] = useState(null);
  const [saving, setSaving] = useState(false);

  const vendorMap = useMemo(() => Object.fromEntries((ws.vendors || []).map((v) => [v.id, v])), [ws.vendors]);
  const poMap = useMemo(() => Object.fromEntries((ws.purchaseOrders || []).map((p) => [p.id, p])), [ws.purchaseOrders]);
  const debitNotes = p234?.debitNotes || [];
  const rejectedGrns = useMemo(() => (ws.grnReceipts || []).filter((g) => Number(g.total_rejected_qty) > 0), [ws.grnReceipts]);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    const res = await createDebitNote(modal, tenantId);
    setSaving(false);
    if (!res?.success) return notify(res?.error || 'Failed to issue Debit Note', 'error');
    notify(`Debit Note ${res.data.debit_note_number} issued & vendor notified!`);
    setModal(null);
    await reload();
  };

  const handleSettle = async (dn) => {
    const ref = window.prompt(`Settlement reference for ${dn.debit_note_number} (e.g. Adjusted in INV-123 / Credit Note #):`);
    if (ref === null) return;
    const res = await settleDebitNote({ debitNoteId: dn.id, status: 'SETTLED', settlementRef: ref }, tenantId);
    if (!res?.success) return notify(res?.error || 'Update failed', 'error');
    notify(`${dn.debit_note_number} marked SETTLED.`);
    await reload();
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {rejectedGrns.length > 0 && (
        <div className={`${styles.banner} ${styles.bannerWarn}`} style={{ flexWrap: 'wrap' }}>
          <span><strong>{rejectedGrns.length} GRN(s)</strong> have rejected/damaged quantities flagged for Return / Debit Note.</span>
          <button type="button" className={`${styles.btn} ${styles.btnPrimary} ${styles.btnSm}`} onClick={() => {
            const g = rejectedGrns[0];
            const rejLines = (g.line_items || []).map((l) => ({
              material_id: l.material_id || null,
              name: l.name,
              qty: Math.max(0, (Number(l.received_qty) || 0) - (Number(l.accepted_qty) || 0)),
              unit_rate: Number(l.unit_rate) || 0,
              gst_rate: 18,
            })).filter((l) => l.qty > 0);
            setModal({
              vendor_id: g.vendor_id,
              po_id: g.po_id,
              grn_id: g.id,
              reason: 'QUALITY_REJECTED',
              deduct_stock: false,
              taxable_amount: rejLines.reduce((s, l) => s + l.qty * l.unit_rate, 0).toFixed(2),
              tax_amount: rejLines.reduce((s, l) => s + l.qty * l.unit_rate * 0.18, 0).toFixed(2),
              line_items: rejLines,
              notes: `Auto-drafted from GRN ${g.grn_number}: ${g.damage_shortage_notes || ''}`,
            });
          }}>Draft from Latest Rejected GRN ({rejectedGrns[0].grn_number})</button>
        </div>
      )}

      <div className={styles.panel}>
        <div className={styles.panelHeader}>
          <h3 className={styles.panelTitle}>Returns & Debit Notes ({debitNotes.length})</h3>
          <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} onClick={() => setModal({
            vendor_id: '', po_id: '', grn_id: '', reason: 'QUALITY_REJECTED', deduct_stock: false, taxable_amount: '', tax_amount: '', line_items: [], notes: '',
          })}>
            <Plus size={14} /> Issue Debit Note
          </button>
        </div>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead><tr><th>DN #</th><th>Vendor / PO</th><th>Reason</th><th>Amount</th><th>Status</th><th>Settlement</th><th>Action</th></tr></thead>
            <tbody>
              {debitNotes.length === 0 ? (
                <tr><td colSpan={7} className={styles.emptyState}>No Debit Notes / Return Memos issued yet.</td></tr>
              ) : debitNotes.map((dn) => (
                <tr key={dn.id}>
                  <td><strong>{dn.debit_note_number}</strong><div style={{ fontSize: 11, color: '#64748b' }}>{dn.issue_date}</div></td>
                  <td><strong>{vendorMap[dn.vendor_id]?.company_name || '-'}</strong><div style={{ fontSize: 11, color: '#64748b' }}>{poMap[dn.po_id]?.po_number || '-'}</div></td>
                  <td>{dn.reason}</td>
                  <td><strong>{formatCurrencyINR(dn.total_amount)}</strong></td>
                  <td>
                    <span className={styles.badge} style={{
                      background: dn.status === 'SETTLED' ? '#dcfce7' : dn.status === 'DISPUTED' ? '#fee2e2' : '#fef3c7',
                      color: dn.status === 'SETTLED' ? '#166534' : dn.status === 'DISPUTED' ? '#991b1b' : '#92400e',
                    }}>{dn.status}</span>
                  </td>
                  <td style={{ fontSize: 11.5 }}>{dn.settlement_ref || dn.vendor_ack_remarks || '-'}</td>
                  <td>
                    {dn.status !== 'SETTLED' && dn.status !== 'CANCELLED' && (
                      <button type="button" className={`${styles.btn} ${styles.btnSuccess} ${styles.btnSm}`} onClick={() => handleSettle(dn)}>
                        <Check size={12} /> Settle
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {modal && (
        <div className={styles.modalBackdrop} onClick={() => setModal(null)}>
          <form className={styles.modalCard} style={{ width: 'min(540px, 96vw)' }} onClick={(e) => e.stopPropagation()} onSubmit={handleSave}>
            <div className={styles.modalHeader}>
              <h3 className={styles.panelTitle}>Issue Return Memo / Debit Note</h3>
              <button type="button" className={styles.btn} onClick={() => setModal(null)}><X size={14} /></button>
            </div>
            <div className={styles.modalBody} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className={styles.formGrid}>
                <div className={styles.field}>
                  <label className={styles.fieldLabel}>Vendor *</label>
                  <select className={styles.select} required value={modal.vendor_id} onChange={(e) => setModal((p) => ({ ...p, vendor_id: e.target.value }))}>
                    <option value="">-- Select Vendor --</option>
                    {(ws.vendors || []).map((v) => <option key={v.id} value={v.id}>{v.company_name}</option>)}
                  </select>
                </div>
                <div className={styles.field}>
                  <label className={styles.fieldLabel}>Reason</label>
                  <select className={styles.select} value={modal.reason} onChange={(e) => setModal((p) => ({ ...p, reason: e.target.value }))}>
                    <option value="QUALITY_REJECTED">Quality Rejected</option>
                    <option value="SHORT_SUPPLY">Short Supply</option>
                    <option value="DAMAGED_IN_TRANSIT">Damaged in Transit</option>
                    <option value="RATE_DIFFERENCE">Rate Difference</option>
                    <option value="RETURN_TO_VENDOR">Return to Vendor</option>
                  </select>
                </div>
                <div className={styles.field}><label className={styles.fieldLabel}>Taxable Amount ₹ *</label><input className={styles.input} type="number" step="0.01" required value={modal.taxable_amount} onChange={(e) => setModal((p) => ({ ...p, taxable_amount: e.target.value }))} /></div>
                <div className={styles.field}><label className={styles.fieldLabel}>GST Tax ₹ *</label><input className={styles.input} type="number" step="0.01" required value={modal.tax_amount} onChange={(e) => setModal((p) => ({ ...p, tax_amount: e.target.value }))} /></div>
              </div>
              <label style={{ fontSize: 12.5 }}><input type="checkbox" checked={Boolean(modal.deduct_stock)} onChange={(e) => setModal((p) => ({ ...p, deduct_stock: e.target.checked }))} /> Deduct returned quantities from <code>vm_materials</code> stock ledger</label>
              <textarea className={styles.textarea} placeholder="Details / photo / dispatch return remarks..." value={modal.notes} onChange={(e) => setModal((p) => ({ ...p, notes: e.target.value }))} />
            </div>
            <div className={styles.modalFooter}>
              <button type="button" className={styles.btn} onClick={() => setModal(null)}>Cancel</button>
              <button type="submit" className={`${styles.btn} ${styles.btnPrimary}`} disabled={saving}>Issue & Notify Vendor</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
