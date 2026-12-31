'use client';

import React from 'react';
import { Printer, X } from 'lucide-react';
import { formatCurrencyINR } from '@/lib/vendorManagement';
import styles from '../VendorManagement.module.css';

export default function PoPrintModal({ po, vendor, settings, approvals = [], onClose }) {
  if (!po) return null;
  const items = Array.isArray(po.line_items) ? po.line_items : [];
  const poApprovals = (approvals || []).filter((a) => a.po_id === po.id).sort((a, b) => a.level - b.level);

  return (
    <div className={styles.modalBackdrop} onClick={onClose}>
      <div className={styles.modalCard} style={{ width: 'min(900px, 96vw)' }} onClick={(e) => e.stopPropagation()}>
        <div className={`${styles.modalHeader} ${styles.noPrint}`}>
          <h3 className={styles.panelTitle}>Printable Purchase Order — {po.po_number}</h3>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} onClick={() => window.print()}>
              <Printer size={14} /> Print / Save PDF
            </button>
            <button type="button" className={styles.btn} onClick={onClose}>
              <X size={14} /> Close
            </button>
          </div>
        </div>

        <div className={styles.modalBody} style={{ background: '#fff', color: '#0f172a', padding: 28 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '2px solid #0f172a', paddingBottom: 14, marginBottom: 18 }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>
                {settings?.company_legal_name || 'Company Name'}
              </h2>
              <div style={{ fontSize: 12, color: '#475569', marginTop: 4 }}>
                {settings?.company_billing_address || 'Company Billing Address'}
              </div>
              {settings?.company_gstin && (
                <div style={{ fontSize: 12, fontWeight: 700, marginTop: 3 }}>GSTIN: {settings.company_gstin}</div>
              )}
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 18, fontWeight: 800, color: '#b45309' }}>PURCHASE ORDER</div>
              <div style={{ fontSize: 13, fontWeight: 700, marginTop: 4 }}>
                {po.po_number}{po.revision > 0 ? ` (Rev-${po.revision})` : ''}
              </div>
              <div style={{ fontSize: 12, color: '#475569' }}>Date: {po.po_date}</div>
              <div style={{ fontSize: 12, color: '#475569' }}>Type: {po.order_type}</div>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 18, fontSize: 12.5 }}>
            <div style={{ border: '1px solid #cbd5e1', borderRadius: 8, padding: 12 }}>
              <div style={{ fontSize: 10.5, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Vendor / Supplier</div>
              <div style={{ fontWeight: 800, fontSize: 14, marginTop: 3 }}>{vendor?.company_name || '-'}</div>
              <div>{vendor?.address || ''}</div>
              <div>{[vendor?.city, vendor?.state, vendor?.pincode].filter(Boolean).join(', ')}</div>
              {vendor?.gstin && <div><strong>GSTIN:</strong> {vendor.gstin}</div>}
              {vendor?.phone && <div><strong>Phone:</strong> {vendor.phone}</div>}
              {vendor?.email && <div><strong>Email:</strong> {vendor.email}</div>}
            </div>
            <div style={{ border: '1px solid #cbd5e1', borderRadius: 8, padding: 12 }}>
              <div style={{ fontSize: 10.5, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Delivery & Terms</div>
              <div style={{ marginTop: 3 }}><strong>Deliver To:</strong> {po.delivery_address || settings?.company_delivery_address || '-'}</div>
              <div><strong>Place of Supply:</strong> {po.place_of_supply || '-'} ({po.is_interstate ? 'IGST' : 'CGST + SGST'})</div>
              {po.order_type === 'SERVICE' ? (
                <div><strong>Service Period:</strong> {po.service_start_date || '-'} to {po.service_end_date || '-'}</div>
              ) : (
                <div><strong>Expected Delivery:</strong> {po.expected_delivery_date || '-'}</div>
              )}
              <div><strong>Payment Terms:</strong> {po.payment_terms || `Net ${po.credit_days || 30}`} {po.advance_pct > 0 ? `(${po.advance_pct}% Advance)` : ''}</div>
            </div>
          </div>

          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, marginBottom: 16 }}>
            <thead>
              <tr style={{ background: '#f1f5f9' }}>
                <th style={{ border: '1px solid #cbd5e1', padding: 7, textAlign: 'left' }}>#</th>
                <th style={{ border: '1px solid #cbd5e1', padding: 7, textAlign: 'left' }}>Item / Service Description</th>
                <th style={{ border: '1px solid #cbd5e1', padding: 7, textAlign: 'left' }}>HSN/SAC</th>
                <th style={{ border: '1px solid #cbd5e1', padding: 7, textAlign: 'right' }}>Qty</th>
                <th style={{ border: '1px solid #cbd5e1', padding: 7, textAlign: 'right' }}>Rate</th>
                <th style={{ border: '1px solid #cbd5e1', padding: 7, textAlign: 'right' }}>Disc%</th>
                <th style={{ border: '1px solid #cbd5e1', padding: 7, textAlign: 'right' }}>GST%</th>
                <th style={{ border: '1px solid #cbd5e1', padding: 7, textAlign: 'right' }}>Total</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item, idx) => (
                <tr key={idx}>
                  <td style={{ border: '1px solid #cbd5e1', padding: 7 }}>{idx + 1}</td>
                  <td style={{ border: '1px solid #cbd5e1', padding: 7 }}>
                    <div style={{ fontWeight: 700 }}>{item.name}</div>
                    {item.item_code && <div style={{ fontSize: 10.5, color: '#64748b' }}>{item.item_code}</div>}
                    {item.description && <div style={{ fontSize: 11, color: '#475569' }}>{item.description}</div>}
                  </td>
                  <td style={{ border: '1px solid #cbd5e1', padding: 7 }}>{item.hsn_sac || '-'}</td>
                  <td style={{ border: '1px solid #cbd5e1', padding: 7, textAlign: 'right' }}>{item.qty} {item.uom}</td>
                  <td style={{ border: '1px solid #cbd5e1', padding: 7, textAlign: 'right' }}>{formatCurrencyINR(item.unit_rate)}</td>
                  <td style={{ border: '1px solid #cbd5e1', padding: 7, textAlign: 'right' }}>{item.discount_pct || 0}%</td>
                  <td style={{ border: '1px solid #cbd5e1', padding: 7, textAlign: 'right' }}>{item.gst_rate}%</td>
                  <td style={{ border: '1px solid #cbd5e1', padding: 7, textAlign: 'right', fontWeight: 700 }}>{formatCurrencyINR(item.line_total)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 20, fontSize: 12 }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 700, marginBottom: 4 }}>Terms & Conditions</div>
              <pre style={{ margin: 0, fontFamily: 'inherit', whiteSpace: 'pre-wrap', color: '#475569', lineHeight: 1.5 }}>
                {po.terms_conditions || settings?.default_terms || '-'}
              </pre>
            </div>
            <div style={{ width: 280, border: '1px solid #cbd5e1', borderRadius: 8, padding: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}><span>Subtotal</span><span>{formatCurrencyINR(po.subtotal)}</span></div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}><span>Discount</span><span>- {formatCurrencyINR(po.discount_total)}</span></div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}><span>Taxable Value</span><span>{formatCurrencyINR(po.taxable_total)}</span></div>
              {po.is_interstate ? (
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}><span>IGST</span><span>{formatCurrencyINR(po.igst_total)}</span></div>
              ) : (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}><span>CGST</span><span>{formatCurrencyINR(po.cgst_total)}</span></div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}><span>SGST</span><span>{formatCurrencyINR(po.sgst_total)}</span></div>
                </>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '2px solid #0f172a', paddingTop: 6, marginTop: 6, fontSize: 15, fontWeight: 800 }}>
                <span>Grand Total</span><span>{formatCurrencyINR(po.grand_total)}</span>
              </div>
            </div>
          </div>

          {poApprovals.length > 0 && (
            <div style={{ marginTop: 22, paddingTop: 12, borderTop: '1px dashed #94a3b8' }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#64748b', textTransform: 'uppercase', marginBottom: 8 }}>Approval Authorization Stamps</div>
              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                {poApprovals.map((a) => (
                  <div key={a.id} style={{ border: '1px solid #cbd5e1', borderRadius: 8, padding: '8px 12px', minWidth: 170, fontSize: 11.5 }}>
                    <div style={{ fontWeight: 700 }}>{a.slab_label}</div>
                    <div style={{ color: a.status === 'APPROVED' ? '#15803d' : '#64748b', fontWeight: 700 }}>{a.status}</div>
                    {a.acted_by_name && <div>{a.acted_by_name}</div>}
                    {a.acted_at && <div style={{ fontSize: 10.5, color: '#64748b' }}>{new Date(a.acted_at).toLocaleString('en-IN')}</div>}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
