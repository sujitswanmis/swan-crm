'use client';

import React, { useMemo, useState } from 'react';
import { Plus, IndianRupee, ScanLine, Download, X } from 'lucide-react';
import { saveVendorInvoice, recordVendorPayment } from '@/app/actions/vendorManagement';
import { MATCH_STATUS_META, formatCurrencyINR } from '@/lib/vendorManagement';
import { computePayableAging } from '@/lib/vendorPhase234';
import { downloadGstBookReadyPack } from '@/lib/vendorExcelUtils';
import InvoiceOcrModal from '../modals/InvoiceOcrModal';
import styles from '../VendorManagement.module.css';

export default function InvoicesPaymentsTab({ ws, p234, tenantId, reload, notify }) {
  const [invModal, setInvModal] = useState(null);
  const [payModal, setPayModal] = useState(null);
  const [showOcr, setShowOcr] = useState(false);
  const [saving, setSaving] = useState(false);
  const aging = useMemo(() => computePayableAging(ws.invoices || []), [ws.invoices]);

  const poMap = useMemo(() => Object.fromEntries((ws.purchaseOrders || []).map((p) => [p.id, p])), [ws.purchaseOrders]);
  const vendorMap = useMemo(() => Object.fromEntries((ws.vendors || []).map((v) => [v.id, v])), [ws.vendors]);

  const handleSaveInv = async (e) => {
    e.preventDefault();
    setSaving(true);
    const res = await saveVendorInvoice(invModal, tenantId);
    setSaving(false);
    if (!res?.success) return notify(res?.error || 'Failed to save invoice', 'error');
    notify(`Invoice ${res.data.invoice_number} saved → 3-Way Match: ${res.data.match_status}`, res.data.payment_hold ? 'warn' : 'ok');
    setInvModal(null);
    await reload();
  };

  const handlePay = async (e) => {
    e.preventDefault();
    setSaving(true);
    const res = await recordVendorPayment(payModal, tenantId);
    setSaving(false);
    if (!res?.success) return notify(res?.error || 'Payment failed', 'error');
    const ch = (res.notifyResults || []).map((r) => `${r.channel}:${r.status}`).join(', ');
    notify(`Payment saved (UTR: ${res.data.utr_number || '-'}). Vendor notified (${ch || 'Portal'})!`);
    setPayModal(null);
    await reload();
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className={styles.panel}>
        <div className={styles.panelHeader}>
          <div>
            <h3 className={styles.panelTitle}>Vendor Invoices, 3-Way Match & Payment Queue ({(ws.invoices || []).length})</h3>
            <div style={{ fontSize: 11.5, color: '#64748b' }}>
              Auto checks <strong>PO ↔ GRN/Service Acceptance ↔ Vendor Invoice</strong> + Duplicate Guard + MSME 45-day rule + Auto UTR Alerts.
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className={styles.btn} onClick={() => setShowOcr(true)}>
              <ScanLine size={14} /> Scan Invoice (AI OCR)
            </button>
            <button type="button" className={styles.btn} onClick={async () => {
              await downloadGstBookReadyPack({ invoices: ws.invoices || [], vendors: ws.vendors || [], purchaseOrders: ws.purchaseOrders || [], debitNotes: p234?.debitNotes || [] });
              notify('GST-Book-Ready Excel Pack downloaded!');
            }}>
              <Download size={14} /> Export GST Pack
            </button>
            <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} onClick={() => setInvModal({
              po_id: '',
              invoice_number: '',
              invoice_date: new Date().toISOString().slice(0, 10),
              taxable_amount: '',
              tax_amount: '',
              remarks: '',
            })}>
              <Plus size={14} /> Log Vendor Invoice
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', padding: '10px 16px', background: '#f8fafc', borderBottom: '1px solid #e2e8f0', fontSize: 12 }}>
          <span><strong>Payable Aging:</strong></span>
          {Object.values(aging.buckets).map((b) => (
            <span key={b.label} className={styles.badge} style={{ background: '#e2e8f0', color: '#1e293b' }}>
              {b.label}: {formatCurrencyINR(b.amount)} ({b.count})
            </span>
          ))}
        </div>

        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Invoice #</th>
                <th>PO # / Vendor</th>
                <th>Total</th>
                <th>3-Way Match</th>
                <th>Due / MSME</th>
                <th>Payment Status</th>
                <th>UTR / Paid</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {(ws.invoices || []).length === 0 ? (
                <tr><td colSpan={8} className={styles.emptyState}>No vendor invoices logged yet (or submitted from Vendor Portal).</td></tr>
              ) : (ws.invoices || []).map((inv) => {
                const mm = MATCH_STATUS_META[inv.match_status] || MATCH_STATUS_META.PENDING;
                const due = Math.max(0, Number(inv.total_amount || 0) - Number(inv.paid_amount || 0));
                return (
                  <tr key={inv.id}>
                    <td>
                      <strong>{inv.invoice_number}</strong>
                      <div style={{ fontSize: 11, color: '#64748b' }}>{inv.invoice_date}{inv.submitted_by_vendor ? ' · Portal' : ''}</div>
                    </td>
                    <td><strong>{poMap[inv.po_id]?.po_number || '-'}</strong><div style={{ fontSize: 11, color: '#64748b' }}>{vendorMap[inv.vendor_id]?.company_name || '-'}</div></td>
                    <td><strong>{formatCurrencyINR(inv.total_amount)}</strong></td>
                    <td>
                      <span className={styles.badge} style={{ color: mm.color, background: mm.bg }}>{mm.label}</span>
                      {inv.hold_reason && <div style={{ fontSize: 10.5, color: '#b91c1c', marginTop: 2, maxWidth: 220 }}>{inv.hold_reason}</div>}
                    </td>
                    <td style={{ fontSize: 11.5 }}>
                      <div>Due: {inv.due_date || '-'}</div>
                      {inv.msme_due_date && <div style={{ color: '#b45309', fontWeight: 700 }}>MSME: {inv.msme_due_date}</div>}
                    </td>
                    <td>
                      <span className={styles.badge} style={{
                        background: inv.payment_status === 'PAID' ? '#dcfce7' : inv.payment_status === 'ON_HOLD' ? '#fee2e2' : '#fef3c7',
                        color: inv.payment_status === 'PAID' ? '#166534' : inv.payment_status === 'ON_HOLD' ? '#991b1b' : '#92400e',
                      }}>{inv.payment_status}</span>
                    </td>
                    <td style={{ fontSize: 11.5 }}>
                      <div>{formatCurrencyINR(inv.paid_amount)}</div>
                      {inv.utr_number && <div style={{ fontFamily: 'monospace', color: '#475569' }}>UTR: {inv.utr_number}</div>}
                    </td>
                    <td>
                      {inv.payment_status !== 'PAID' && (
                        <button type="button" className={`${styles.btn} ${styles.btnSuccess} ${styles.btnSm}`} onClick={() => setPayModal({
                          invoiceId: inv.id,
                          invoiceLabel: inv.invoice_number,
                          paidAmount: due.toFixed(2),
                          utrNumber: '',
                          paymentMode: 'NEFT',
                          releaseHold: Boolean(inv.payment_hold),
                          hasHold: Boolean(inv.payment_hold),
                          holdReason: inv.hold_reason,
                          remarks: '',
                        })}>
                          <IndianRupee size={12} /> Pay / UTR
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Log Invoice Modal */}
      {invModal && (
        <div className={styles.modalBackdrop} onClick={() => setInvModal(null)}>
          <form className={styles.modalCard} style={{ width: 'min(540px, 96vw)' }} onClick={(e) => e.stopPropagation()} onSubmit={handleSaveInv}>
            <div className={styles.modalHeader}>
              <h3 className={styles.panelTitle}>Log Vendor Invoice (Auto 3-Way Match)</h3>
              <button type="button" className={styles.btn} onClick={() => setInvModal(null)}><X size={14} /></button>
            </div>
            <div className={styles.modalBody}>
              <div className={styles.formGrid}>
                <div className={styles.field}>
                  <label className={styles.fieldLabel}>Purchase Order *</label>
                  <select className={styles.select} required value={invModal.po_id} onChange={(e) => {
                    const po = poMap[e.target.value];
                    setInvModal((p) => ({
                      ...p,
                      po_id: e.target.value,
                      taxable_amount: po ? Number(po.taxable_total || 0).toFixed(2) : '',
                      tax_amount: po ? (Number(po.cgst_total || 0) + Number(po.sgst_total || 0) + Number(po.igst_total || 0)).toFixed(2) : '',
                    }));
                  }}>
                    <option value="">-- Select PO --</option>
                    {(ws.purchaseOrders || []).map((p) => <option key={p.id} value={p.id}>{p.po_number} — {vendorMap[p.vendor_id]?.company_name || ''} ({formatCurrencyINR(p.grand_total)})</option>)}
                  </select>
                </div>
                <div className={styles.field}><label className={styles.fieldLabel}>Invoice Number *</label><input className={styles.input} required value={invModal.invoice_number} onChange={(e) => setInvModal((p) => ({ ...p, invoice_number: e.target.value }))} /></div>
                <div className={styles.field}><label className={styles.fieldLabel}>Invoice Date *</label><input className={styles.input} type="date" required value={invModal.invoice_date} onChange={(e) => setInvModal((p) => ({ ...p, invoice_date: e.target.value }))} /></div>
                <div className={styles.field}><label className={styles.fieldLabel}>Taxable Amount (₹) *</label><input className={styles.input} type="number" step="0.01" required value={invModal.taxable_amount} onChange={(e) => setInvModal((p) => ({ ...p, taxable_amount: e.target.value }))} /></div>
                <div className={styles.field}><label className={styles.fieldLabel}>GST Tax Amount (₹) *</label><input className={styles.input} type="number" step="0.01" required value={invModal.tax_amount} onChange={(e) => setInvModal((p) => ({ ...p, tax_amount: e.target.value }))} /></div>
                <div className={styles.field}><label className={styles.fieldLabel}>Total Bill (₹)</label><input className={styles.input} disabled value={((Number(invModal.taxable_amount) || 0) + (Number(invModal.tax_amount) || 0)).toFixed(2)} /></div>
              </div>
              <div className={styles.field} style={{ marginTop: 12 }}>
                <label className={styles.fieldLabel}>Remarks</label>
                <input className={styles.input} value={invModal.remarks} onChange={(e) => setInvModal((p) => ({ ...p, remarks: e.target.value }))} />
              </div>
            </div>
            <div className={styles.modalFooter}>
              <button type="button" className={styles.btn} onClick={() => setInvModal(null)}>Cancel</button>
              <button type="submit" className={`${styles.btn} ${styles.btnPrimary}`} disabled={saving}>{saving ? 'Checking...' : 'Save & Run 3-Way Match'}</button>
            </div>
          </form>
        </div>
      )}

      {/* Pay / UTR Modal */}
      {payModal && (
        <div className={styles.modalBackdrop} onClick={() => setPayModal(null)}>
          <form className={styles.modalCard} style={{ width: 'min(480px, 96vw)' }} onClick={(e) => e.stopPropagation()} onSubmit={handlePay}>
            <div className={styles.modalHeader}>
              <h3 className={styles.panelTitle}>Record Payment — {payModal.invoiceLabel}</h3>
              <button type="button" className={styles.btn} onClick={() => setPayModal(null)}><X size={14} /></button>
            </div>
            <div className={styles.modalBody} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {payModal.hasHold && (
                <div className={`${styles.banner} ${styles.bannerError}`} style={{ flexDirection: 'column', alignItems: 'flex-start' }}>
                  <strong>3-Way Match Hold: {payModal.holdReason}</strong>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                    <input type="checkbox" checked={payModal.releaseHold} onChange={(e) => setPayModal((p) => ({ ...p, releaseHold: e.target.checked }))} />
                    Override hold after manual verification
                  </label>
                </div>
              )}
              <div className={styles.field}><label className={styles.fieldLabel}>Amount Paid (₹) *</label><input className={styles.input} type="number" step="0.01" min="0.01" required value={payModal.paidAmount} onChange={(e) => setPayModal((p) => ({ ...p, paidAmount: e.target.value }))} /></div>
              <div className={styles.field}><label className={styles.fieldLabel}>Payment Mode</label><select className={styles.select} value={payModal.paymentMode} onChange={(e) => setPayModal((p) => ({ ...p, paymentMode: e.target.value }))}><option>NEFT</option><option>RTGS</option><option>IMPS</option><option>UPI</option><option>Cheque</option></select></div>
              <div className={styles.field}><label className={styles.fieldLabel}>UTR / Transaction Reference *</label><input className={styles.input} required value={payModal.utrNumber} onChange={(e) => setPayModal((p) => ({ ...p, utrNumber: e.target.value }))} /></div>
              <div className={styles.field}><label className={styles.fieldLabel}>Remarks</label><input className={styles.input} value={payModal.remarks} onChange={(e) => setPayModal((p) => ({ ...p, remarks: e.target.value }))} /></div>
            </div>
            <div className={styles.modalFooter}>
              <button type="button" className={styles.btn} onClick={() => setPayModal(null)}>Cancel</button>
              <button type="submit" className={`${styles.btn} ${styles.btnSuccess}`} disabled={saving}>{saving ? 'Recording...' : 'Save Payment & Notify Vendor'}</button>
            </div>
          </form>
        </div>
      )}
      {showOcr && (
        <InvoiceOcrModal
          purchaseOrders={ws.purchaseOrders || []}
          tenantId={tenantId}
          notify={notify}
          onClose={() => setShowOcr(false)}
          onApply={(data) => {
            setShowOcr(false);
            setInvModal({
              po_id: data.po_id || '',
              invoice_number: data.invoice_number || '',
              invoice_date: data.invoice_date || new Date().toISOString().slice(0, 10),
              vendor_gstin: data.vendor_gstin || '',
              taxable_amount: data.taxable_amount || '',
              tax_amount: data.tax_amount || '',
              remarks: `Scanned via ${data.engine || 'OCR'}`,
            });
          }}
        />
      )}
    </div>
  );
}
