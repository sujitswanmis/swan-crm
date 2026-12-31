'use client';

import React, { useMemo, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { recordGrnReceipt } from '@/app/actions/vendorManagement';
import styles from '../VendorManagement.module.css';

export default function GrnQcTab({ ws, tenantId, reload, notify, switchTab }) {
  const [modal, setModal] = useState(null);
  const [saving, setSaving] = useState(false);

  const poMap = useMemo(() => Object.fromEntries((ws.purchaseOrders || []).map((p) => [p.id, p])), [ws.purchaseOrders]);
  const vendorMap = useMemo(() => Object.fromEntries((ws.vendors || []).map((v) => [v.id, v])), [ws.vendors]);
  const eligiblePos = useMemo(
    () => (ws.purchaseOrders || []).filter((p) => ['APPROVED', 'SENT', 'ACKNOWLEDGED', 'PARTIALLY_DISPATCHED', 'DISPATCHED', 'PARTIALLY_RECEIVED'].includes(p.workflow_status)),
    [ws.purchaseOrders]
  );

  const selectPo = (poId) => {
    const po = poMap[poId];
    if (!po) return setModal((p) => ({ ...p, po_id: '', line_items: [] }));
    const lines = (po.line_items || []).map((l) => ({
      material_id: l.material_id || null,
      item_code: l.item_code || '',
      name: l.name,
      uom: l.uom || 'Pcs',
      ordered_qty: l.qty,
      unit_rate: l.unit_rate,
      received_qty: l.qty,
      accepted_qty: l.qty,
    }));
    setModal((p) => ({
      ...p,
      po_id: poId,
      receipt_kind: po.order_type === 'SERVICE' ? 'SERVICE_ACCEPTANCE' : 'GRN',
      line_items: lines,
      service_completion_pct: 100,
    }));
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    const res = await recordGrnReceipt(modal, tenantId);
    setSaving(false);
    if (!res?.success) return notify(res?.error || 'GRN save failed', 'error');
    notify(`Recorded ${res.data.grn_number} (QC: ${res.data.qc_status}) → PO is now ${res.poStatus}. Stock & 3-Way Match auto-updated!`);
    setModal(null);
    await reload();
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className={styles.panel}>
        <div className={styles.panelHeader}>
          <div>
            <h3 className={styles.panelTitle}>GRN & Service Acceptance Log ({(ws.grnReceipts || []).length})</h3>
            <div style={{ fontSize: 11.5, color: '#64748b' }}>
              Accepted goods auto-update <code>vm_materials</code> stock ledger & re-run 3-Way Match on linked invoices.
            </div>
          </div>
          <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} onClick={() => setModal({
            po_id: '',
            receipt_kind: 'GRN',
            receipt_date: new Date().toISOString().slice(0, 10),
            challan_no: '',
            service_completion_pct: 100,
            damage_shortage_notes: '',
            line_items: [],
          })}>
            <Plus size={14} /> Record GRN / Service Acceptance
          </button>
        </div>

        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>GRN #</th>
                <th>PO # / Vendor</th>
                <th>Type</th>
                <th>Date</th>
                <th>Accepted / Rejected</th>
                <th>QC Status</th>
                <th>Notes</th>
              </tr>
            </thead>
            <tbody>
              {(ws.grnReceipts || []).length === 0 ? (
                <tr><td colSpan={7} className={styles.emptyState}>No GRN or Service Acceptance records yet.</td></tr>
              ) : (ws.grnReceipts || []).map((g) => (
                <tr key={g.id}>
                  <td><strong>{g.grn_number}</strong></td>
                  <td><strong>{poMap[g.po_id]?.po_number || '-'}</strong><div style={{ fontSize: 11, color: '#64748b' }}>{vendorMap[g.vendor_id]?.company_name || '-'}</div></td>
                  <td>{g.receipt_kind === 'SERVICE_ACCEPTANCE' ? 'Service Cert' : 'Goods GRN'}</td>
                  <td>{g.receipt_date}</td>
                  <td>
                    {g.receipt_kind === 'SERVICE_ACCEPTANCE' ? `${g.service_completion_pct}% Completed` : (
                      <span>{g.total_accepted_qty} Acc / <span style={{ color: Number(g.total_rejected_qty) > 0 ? '#dc2626' : '#64748b' }}>{g.total_rejected_qty} Rej</span></span>
                    )}
                  </td>
                  <td>
                    <span className={styles.badge} style={{
                      background: g.qc_status === 'PASS' ? '#dcfce7' : g.qc_status === 'PARTIAL' ? '#fef3c7' : '#fee2e2',
                      color: g.qc_status === 'PASS' ? '#166534' : g.qc_status === 'PARTIAL' ? '#92400e' : '#991b1b',
                    }}>{g.qc_status}</span>
                    {g.debit_note_recommended && (
                      <button type="button" className={`${styles.btn} ${styles.btnDanger} ${styles.btnSm}`} style={{ marginLeft: 4 }} onClick={() => switchTab && switchTab('debit_notes')}>
                        Create Debit Note
                      </button>
                    )}
                  </td>
                  <td style={{ fontSize: 12 }}>{g.damage_shortage_notes || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Vendor Dispatch Updates Feed */}
      {(ws.dispatches || []).length > 0 && (
        <div className={styles.panel}>
          <div className={styles.panelHeader}><h3 className={styles.panelTitle}>Vendor Portal Dispatch / Progress Updates</h3></div>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr><th>PO #</th><th>Update</th><th>Date</th><th>Challan / LR / Vehicle</th><th>E-Way / %</th><th>Remarks</th></tr>
              </thead>
              <tbody>
                {ws.dispatches.slice(0, 15).map((d) => (
                  <tr key={d.id}>
                    <td><strong>{poMap[d.po_id]?.po_number || '-'}</strong></td>
                    <td>{d.update_kind}</td>
                    <td>{d.dispatch_date}</td>
                    <td style={{ fontSize: 11.5 }}>{[d.challan_or_invoice_no, d.transporter_name, d.lr_docket_no, d.vehicle_no].filter(Boolean).join(' · ') || '-'}</td>
                    <td>{d.update_kind === 'DISPATCH' ? (d.eway_bill_no || '-') : `${d.service_completion_pct}%`}</td>
                    <td style={{ fontSize: 12 }}>{d.remarks || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {modal && (
        <div className={styles.modalBackdrop} onClick={() => setModal(null)}>
          <form className={styles.modalCard} onClick={(e) => e.stopPropagation()} onSubmit={handleSave}>
            <div className={styles.modalHeader}>
              <h3 className={styles.panelTitle}>Record GRN / Service Acceptance</h3>
              <button type="button" className={styles.btn} onClick={() => setModal(null)}><X size={14} /></button>
            </div>
            <div className={styles.modalBody} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className={styles.formGrid}>
                <div className={styles.field}>
                  <label className={styles.fieldLabel}>Select Purchase Order *</label>
                  <select className={styles.select} required value={modal.po_id} onChange={(e) => selectPo(e.target.value)}>
                    <option value="">-- Choose Open PO --</option>
                    {eligiblePos.map((p) => <option key={p.id} value={p.id}>{p.po_number} — {vendorMap[p.vendor_id]?.company_name || ''} ({p.order_type})</option>)}
                  </select>
                </div>
                <div className={styles.field}><label className={styles.fieldLabel}>Receipt Date</label><input className={styles.input} type="date" value={modal.receipt_date} onChange={(e) => setModal((p) => ({ ...p, receipt_date: e.target.value }))} /></div>
                <div className={styles.field}><label className={styles.fieldLabel}>Vendor Challan / DC No</label><input className={styles.input} value={modal.challan_no} onChange={(e) => setModal((p) => ({ ...p, challan_no: e.target.value }))} /></div>
                {modal.receipt_kind === 'SERVICE_ACCEPTANCE' && (
                  <div className={styles.field}><label className={styles.fieldLabel}>Service Completion %</label><input className={styles.input} type="number" min="0" max="100" value={modal.service_completion_pct} onChange={(e) => setModal((p) => ({ ...p, service_completion_pct: Number(e.target.value) }))} /></div>
                )}
              </div>

              {modal.receipt_kind === 'GRN' && modal.line_items.length > 0 && (
                <div className={styles.tableWrap}>
                  <table className={styles.table}>
                    <thead><tr><th>Item</th><th>Ordered</th><th>Received Qty</th><th>Accepted Qty</th><th>Rejected</th></tr></thead>
                    <tbody>
                      {modal.line_items.map((l, idx) => {
                        const rej = Math.max(0, (Number(l.received_qty) || 0) - (Number(l.accepted_qty) || 0));
                        return (
                          <tr key={idx}>
                            <td><strong>{l.name}</strong> <span style={{ fontSize: 11, color: '#64748b' }}>({l.uom})</span></td>
                            <td>{l.ordered_qty}</td>
                            <td><input className={styles.input} style={{ width: 95 }} type="number" step="0.001" min="0" value={l.received_qty} onChange={(e) => {
                              const lines = [...modal.line_items];
                              lines[idx] = { ...lines[idx], received_qty: Number(e.target.value), accepted_qty: Math.min(lines[idx].accepted_qty, Number(e.target.value)) };
                              setModal((p) => ({ ...p, line_items: lines }));
                            }} /></td>
                            <td><input className={styles.input} style={{ width: 95 }} type="number" step="0.001" min="0" max={l.received_qty} value={l.accepted_qty} onChange={(e) => {
                              const lines = [...modal.line_items];
                              lines[idx] = { ...lines[idx], accepted_qty: Number(e.target.value) };
                              setModal((p) => ({ ...p, line_items: lines }));
                            }} /></td>
                            <td style={{ fontWeight: 700, color: rej > 0 ? '#dc2626' : '#64748b' }}>{rej}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              <div className={styles.field}>
                <label className={styles.fieldLabel}>QC / Damage / Shortage Remarks</label>
                <textarea className={styles.textarea} value={modal.damage_shortage_notes} onChange={(e) => setModal((p) => ({ ...p, damage_shortage_notes: e.target.value }))} />
              </div>
            </div>
            <div className={styles.modalFooter}>
              <button type="button" className={styles.btn} onClick={() => setModal(null)}>Cancel</button>
              <button type="submit" className={`${styles.btn} ${styles.btnPrimary}`} disabled={saving}>{saving ? 'Saving...' : 'Save Receipt & Update Stock'}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
