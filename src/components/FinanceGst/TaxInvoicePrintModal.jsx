'use client';

import React from 'react';
import { Printer, X, CheckCircle2, Building2 } from 'lucide-react';
import { amountToIndianWords, DOC_TYPE_META, formatINR, formatISTDate } from '@/lib/financeGst';

export default function TaxInvoicePrintModal({ document, gstinProfile, counterparty, onClose }) {
  if (!document) return null;

  const meta = DOC_TYPE_META[document.doc_type] || { label: 'Tax Invoice' };
  const isIntra = document.tax_regime === 'INTRA_STATE_CGST_SGST';
  const isInter = document.tax_regime === 'INTER_STATE_IGST';
  const lines = Array.isArray(document.lines) ? document.lines : [];

  const handlePrint = () => {
    const printEl = window.document.getElementById('spc-gst-invoice-print-sheet');
    if (!printEl) return;
    const w = window.open('', '_blank', 'width=960,height=780');
    if (!w) {
      window.print();
      return;
    }
    w.document.write(`
      <!doctype html>
      <html>
        <head>
          <title>${document.doc_number} - ${meta.label}</title>
          <style>
            * { box-sizing: border-box; font-family: 'Segoe UI', Arial, sans-serif; }
            body { margin: 0; padding: 18px; color: #0f172a; background: #fff; font-size: 12px; }
            table { width: 100%; border-collapse: collapse; }
            th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
            th { background: #f1f5f9; font-weight: 700; }
            .num { text-align: right; font-variant-numeric: tabular-nums; }
            .hdr { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 12px; }
            .box-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 14px; }
            .box { border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px; }
            .summary-grid { display: grid; grid-template-columns: 1.2fr 1fr; gap: 14px; margin-top: 14px; }
            @media print { body { padding: 0; } }
          </style>
        </head>
        <body>${printEl.innerHTML}</body>
      </html>
    `);
    w.document.close();
    w.focus();
    setTimeout(() => {
      w.print();
    }, 250);
  };

  const statusBadgeCls =
    document.status === 'PAID'
      ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border border-solid border-emerald-500/25'
      : document.status === 'PARTIALLY_PAID'
        ? 'bg-amber-500/12 text-amber-700 dark:text-amber-400 border border-solid border-amber-500/25'
        : document.status === 'CANCELLED' || document.status === 'REVERSED'
          ? 'bg-rose-500/12 text-rose-700 dark:text-rose-400 border border-solid border-rose-500/25'
          : 'bg-blue-500/12 text-blue-700 dark:text-blue-400 border border-solid border-blue-500/25';

  return (
    <div
      className="crm-saas-modal-backdrop z-[9999] p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        className="crm-saas-modal w-full max-w-[min(96vw,920px)] max-h-[94dvh] overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Action Bar */}
        <div className="px-3.5 sm:px-5 py-3 bg-surface border-b border-solid border-line flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 flex-wrap min-w-0">
            <Building2 size={18} className="text-accent shrink-0" />
            <strong className="text-sm font-bold text-ink tabular-nums truncate">
              {meta.label} — {document.doc_number}
            </strong>
            <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold ${statusBadgeCls}`}>
              {document.status}
            </span>
          </div>
          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
            <button
              type="button"
              onClick={handlePrint}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border-0 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-[13px] cursor-pointer shadow-xs transition-colors"
            >
              <Printer size={15} /> Print / Save PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className="crm-saas-btn-secondary inline-flex items-center justify-center min-w-[40px] min-h-[40px] p-2 border border-solid border-line-strong text-muted hover:text-ink cursor-pointer"
              title="Close"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Printable A4 Sheet (White paper preview & standalone print HTML) */}
        <div className="p-2.5 sm:p-5 overflow-auto bg-canvas/70">
          <div
            id="spc-gst-invoice-print-sheet"
            className="bg-white text-slate-900 text-[13px] rounded-xl border border-solid border-slate-200 p-4 sm:p-6 shadow-sm tabular-nums min-w-[680px]"
          >
            <div className="hdr" style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '2px solid #0f172a', paddingBottom: 12, marginBottom: 14 }}>
              <div>
                <div style={{ fontSize: 20, fontWeight: 800, letterSpacing: '0.3px' }}>
                  {gstinProfile?.legal_name || 'SUPUJA CREATIONS'}
                </div>
                {gstinProfile?.trade_name && gstinProfile.trade_name !== gstinProfile.legal_name && (
                  <div style={{ fontSize: 12, color: '#475569' }}>Trade Name: {gstinProfile.trade_name}</div>
                )}
                <div style={{ marginTop: 4, color: '#334155', maxWidth: 420 }}>
                  {[gstinProfile?.address_line, gstinProfile?.city, gstinProfile?.state_name, gstinProfile?.pincode].filter(Boolean).join(', ')}
                </div>
                <div style={{ marginTop: 4, fontSize: 12 }}>
                  <strong>GSTIN:</strong> {gstinProfile?.gstin || 'Unregistered'} &nbsp;|&nbsp;
                  <strong>State:</strong> {gstinProfile?.state_code || ''} {gstinProfile?.state_name || ''}
                </div>
                {(gstinProfile?.phone || gstinProfile?.email) && (
                  <div style={{ fontSize: 12, color: '#475569' }}>
                    {gstinProfile?.phone ? `Ph: ${gstinProfile.phone}` : ''} {gstinProfile?.email ? `• ${gstinProfile.email}` : ''}
                  </div>
                )}
              </div>

              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: 16, fontWeight: 800, color: '#1e3a8a', textTransform: 'uppercase' }}>
                  {meta.label}
                </div>
                <div style={{ marginTop: 6, fontSize: 12 }}>
                  <div><strong>Document No:</strong> {document.doc_number}</div>
                  {document.vendor_invoice_number && <div><strong>Vendor Bill No:</strong> {document.vendor_invoice_number}</div>}
                  <div><strong>Date:</strong> {formatISTDate(document.doc_date)}</div>
                  {document.due_date && <div><strong>Due Date:</strong> {formatISTDate(document.due_date)}</div>}
                  <div><strong>Supply Type:</strong> {document.gst_category} ({document.is_reverse_charge ? 'RCM: Yes' : 'RCM: No'})</div>
                  {document.eway_bill_no && <div><strong>E-Way Bill:</strong> {document.eway_bill_no}</div>}
                </div>
              </div>
            </div>

            <div className="box-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 14 }}>
              <div className="box" style={{ border: '1px solid #cbd5e1', borderRadius: 8, padding: 10 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Bill To / Party Details</div>
                <div style={{ fontSize: 14, fontWeight: 700, marginTop: 3 }}>
                  {document.counterparty_name_snapshot || counterparty?.display_name || 'Walk-in / B2C'}
                </div>
                {counterparty?.billing_address && (
                  <div style={{ fontSize: 12, color: '#334155', marginTop: 2 }}>
                    {[counterparty.billing_address, counterparty.city, counterparty.pincode].filter(Boolean).join(', ')}
                  </div>
                )}
                <div style={{ fontSize: 12, marginTop: 4 }}>
                  <strong>GSTIN:</strong> {document.counterparty_gstin_snapshot || counterparty?.gstin || 'Unregistered / Consumer'}
                </div>
                {counterparty?.phone && <div style={{ fontSize: 12 }}><strong>Phone:</strong> {counterparty.phone}</div>}
              </div>

              <div className="box" style={{ border: '1px solid #cbd5e1', borderRadius: 8, padding: 10 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Place of Supply & Tax Mode</div>
                <div style={{ marginTop: 4, fontSize: 12 }}>
                  <div><strong>Place of Supply:</strong> {document.place_of_supply_state_code || ''} — {document.place_of_supply_state_name || '—'}</div>
                  <div><strong>Tax Regime:</strong> {isIntra ? 'Intra-State (CGST + SGST)' : isInter ? 'Inter-State (IGST)' : document.tax_regime}</div>
                  {document.expense_category && <div><strong>Expense Head:</strong> {document.expense_category}</div>}
                  {document.reason && <div><strong>Reason:</strong> {document.reason}</div>}
                </div>
              </div>
            </div>

            {/* Line Items Table */}
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
              <thead>
                <tr style={{ background: '#f1f5f9' }}>
                  <th style={{ border: '1px solid #cbd5e1', padding: 6 }}>#</th>
                  <th style={{ border: '1px solid #cbd5e1', padding: 6 }}>Item / Service Description</th>
                  <th style={{ border: '1px solid #cbd5e1', padding: 6 }}>HSN/SAC</th>
                  <th style={{ border: '1px solid #cbd5e1', padding: 6, textAlign: 'right' }}>Qty</th>
                  <th style={{ border: '1px solid #cbd5e1', padding: 6, textAlign: 'right' }}>Rate</th>
                  <th style={{ border: '1px solid #cbd5e1', padding: 6, textAlign: 'right' }}>Taxable</th>
                  <th style={{ border: '1px solid #cbd5e1', padding: 6, textAlign: 'right' }}>GST %</th>
                  {isIntra && (
                    <>
                      <th style={{ border: '1px solid #cbd5e1', padding: 6, textAlign: 'right' }}>CGST</th>
                      <th style={{ border: '1px solid #cbd5e1', padding: 6, textAlign: 'right' }}>SGST</th>
                    </>
                  )}
                  {isInter && <th style={{ border: '1px solid #cbd5e1', padding: 6, textAlign: 'right' }}>IGST</th>}
                  <th style={{ border: '1px solid #cbd5e1', padding: 6, textAlign: 'right' }}>Total</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((line, i) => (
                  <tr key={line.id || i}>
                    <td style={{ border: '1px solid #cbd5e1', padding: 6 }}>{i + 1}</td>
                    <td style={{ border: '1px solid #cbd5e1', padding: 6 }}>
                      <strong>{line.item_name}</strong>
                      {line.description && <div style={{ fontSize: 11, color: '#64748b' }}>{line.description}</div>}
                    </td>
                    <td style={{ border: '1px solid #cbd5e1', padding: 6 }}>{line.hsn_sac_code || '—'}</td>
                    <td className="num" style={{ border: '1px solid #cbd5e1', padding: 6, textAlign: 'right' }}>
                      {Number(line.quantity)} {line.uom || ''}
                    </td>
                    <td className="num" style={{ border: '1px solid #cbd5e1', padding: 6, textAlign: 'right' }}>{formatINR(line.unit_price)}</td>
                    <td className="num" style={{ border: '1px solid #cbd5e1', padding: 6, textAlign: 'right' }}>{formatINR(line.taxable_amount)}</td>
                    <td className="num" style={{ border: '1px solid #cbd5e1', padding: 6, textAlign: 'right' }}>{Number(line.gst_rate || 0)}%</td>
                    {isIntra && (
                      <>
                        <td className="num" style={{ border: '1px solid #cbd5e1', padding: 6, textAlign: 'right' }}>{formatINR(line.cgst_amount)}</td>
                        <td className="num" style={{ border: '1px solid #cbd5e1', padding: 6, textAlign: 'right' }}>{formatINR(line.sgst_amount)}</td>
                      </>
                    )}
                    {isInter && <td className="num" style={{ border: '1px solid #cbd5e1', padding: 6, textAlign: 'right' }}>{formatINR(line.igst_amount)}</td>}
                    <td className="num" style={{ border: '1px solid #cbd5e1', padding: 6, textAlign: 'right', fontWeight: 700 }}>
                      {formatINR(line.line_total)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Summary & Bank Details */}
            <div className="summary-grid" style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 14, marginTop: 14 }}>
              <div style={{ border: '1px solid #cbd5e1', borderRadius: 8, padding: 10 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Amount in Words</div>
                <div style={{ fontWeight: 700, marginTop: 3 }}>{amountToIndianWords(document.total_amount)}</div>

                {(gstinProfile?.bank_name || gstinProfile?.account_number || gstinProfile?.upi_id) && (
                  <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px dashed #cbd5e1', fontSize: 12 }}>
                    <div style={{ fontWeight: 700, marginBottom: 3 }}>Bank & UPI Details</div>
                    {gstinProfile?.account_holder && <div>A/C Name: {gstinProfile.account_holder}</div>}
                    {gstinProfile?.bank_name && <div>Bank: {gstinProfile.bank_name}</div>}
                    {gstinProfile?.account_number && <div>A/C No: {gstinProfile.account_number} {gstinProfile?.ifsc_code ? `• IFSC: ${gstinProfile.ifsc_code}` : ''}</div>}
                    {gstinProfile?.upi_id && <div>UPI ID: {gstinProfile.upi_id}</div>}
                  </div>
                )}

                {(document.notes || gstinProfile?.terms_notes) && (
                  <div style={{ marginTop: 8, fontSize: 11, color: '#475569' }}>
                    <strong>Terms / Notes:</strong> {document.notes || gstinProfile?.terms_notes}
                  </div>
                )}
              </div>

              <div style={{ border: '1px solid #cbd5e1', borderRadius: 8, padding: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0' }}>
                  <span>Taxable Amount</span>
                  <strong>{formatINR(document.taxable_amount)}</strong>
                </div>
                {Number(document.cgst_amount || 0) > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0' }}>
                    <span>CGST</span>
                    <span>{formatINR(document.cgst_amount)}</span>
                  </div>
                )}
                {Number(document.sgst_amount || 0) > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0' }}>
                    <span>SGST</span>
                    <span>{formatINR(document.sgst_amount)}</span>
                  </div>
                )}
                {Number(document.igst_amount || 0) > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0' }}>
                    <span>IGST</span>
                    <span>{formatINR(document.igst_amount)}</span>
                  </div>
                )}
                {Number(document.round_off_amount || 0) !== 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0' }}>
                    <span>Round Off</span>
                    <span>{formatINR(document.round_off_amount, { showSign: true })}</span>
                  </div>
                )}
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    padding: '8px 0 4px',
                    marginTop: 6,
                    borderTop: '2px solid #0f172a',
                    fontSize: 15,
                    fontWeight: 800,
                  }}
                >
                  <span>Grand Total</span>
                  <span>{formatINR(document.total_amount)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0', fontSize: 12, color: '#16a34a' }}>
                  <span>Paid Amount</span>
                  <span>{formatINR(document.paid_amount)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0', fontSize: 12, color: '#dc2626', fontWeight: 700 }}>
                  <span>Balance Due</span>
                  <span>{formatINR(document.balance_amount)}</span>
                </div>

                <div style={{ marginTop: 22, textAlign: 'right', fontSize: 11, color: '#475569' }}>
                  For <strong>{gstinProfile?.legal_name || 'SUPUJA CREATIONS'}</strong>
                  <div style={{ marginTop: 22, borderTop: '1px solid #94a3b8', display: 'inline-block', paddingTop: 3 }}>
                    Authorized Signatory
                  </div>
                </div>
              </div>
            </div>

            <div style={{ marginTop: 12, textAlign: 'center', fontSize: 10, color: '#64748b' }}>
              <CheckCircle2 size={11} style={{ display: 'inline', verticalAlign: 'middle' }} /> Computer-generated GST document via SPC Workspace Billing &amp; GST Book
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
