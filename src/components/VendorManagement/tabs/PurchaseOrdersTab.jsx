'use client';

import React, { useMemo, useState } from 'react';
import { Plus, Send, Printer, Pencil, Trash2, Ban, X, CheckCircle2 } from 'lucide-react';
import { savePurchaseOrder, submitPoForApproval, sendPoToVendor, cancelPurchaseOrder } from '@/app/actions/vendorManagement';
import {
  WORKFLOW_STATUS_META,
  GST_RATE_OPTIONS,
  calculatePoTotals,
  formatCurrencyINR,
  isInterstateSupply,
  resolveRequiredApprovalSlabs,
} from '@/lib/vendorManagement';
import PoPrintModal from '../modals/PoPrintModal';
import styles from '../VendorManagement.module.css';

const BLANK_LINE = { material_id: '', item_code: '', name: '', item_kind: 'RAW_MATERIAL', hsn_sac: '', uom: 'Pcs', qty: 1, unit_rate: 0, discount_pct: 0, gst_rate: 18, description: '' };

export default function PurchaseOrdersTab({ ws, tenantId, reload, notify }) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [modal, setModal] = useState(null);
  const [printPo, setPrintPo] = useState(null);
  const [busyId, setBusyId] = useState('');
  const [saving, setSaving] = useState(false);

  const vendorMap = useMemo(() => Object.fromEntries((ws.vendors || []).map((v) => [v.id, v])), [ws.vendors]);
  const matMap = useMemo(() => Object.fromEntries((ws.materials || []).map((m) => [m.id, m])), [ws.materials]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (ws.purchaseOrders || []).filter((p) => {
      if (statusFilter !== 'ALL' && p.workflow_status !== statusFilter) return false;
      if (!q) return true;
      const v = vendorMap[p.vendor_id];
      return `${p.po_number} ${v?.company_name || ''} ${p.order_type}`.toLowerCase().includes(q);
    });
  }, [ws.purchaseOrders, search, statusFilter, vendorMap]);

  const openNewPo = () => {
    setModal({
      id: '',
      order_type: 'GOODS',
      vendor_id: '',
      po_date: new Date().toISOString().slice(0, 10),
      expected_delivery_date: '',
      service_start_date: '',
      service_end_date: '',
      payment_terms: 'Net 30',
      credit_days: ws.settings?.default_credit_days || 30,
      advance_pct: 0,
      delivery_address: ws.settings?.company_delivery_address || '',
      terms_conditions: ws.settings?.default_terms || '',
      line_items: [{ ...BLANK_LINE }],
    });
  };

  const applyMaterialToLine = (idx, materialId) => {
    const mat = matMap[materialId];
    if (!mat) {
      updateLine(idx, { material_id: '' });
      return;
    }
    const rateCard = (ws.rateCards || []).find((r) => r.vendor_id === modal?.vendor_id && r.material_id === materialId && r.is_active !== false);
    updateLine(idx, {
      material_id: mat.id,
      item_code: mat.item_code,
      name: mat.name,
      item_kind: mat.item_kind,
      hsn_sac: mat.hsn_sac || '',
      uom: mat.uom || 'Pcs',
      gst_rate: rateCard?.gst_rate ?? mat.gst_rate ?? 18,
      unit_rate: rateCard?.unit_rate ?? mat.last_purchase_rate ?? mat.standard_rate ?? 0,
      qty: rateCard?.moq ? Math.max(1, Number(rateCard.moq)) : 1,
    });
  };

  const updateLine = (idx, patch) => {
    setModal((p) => {
      const next = [...p.line_items];
      next[idx] = { ...next[idx], ...patch };
      return { ...p, line_items: next };
    });
  };

  const previewVendor = modal ? vendorMap[modal.vendor_id] : null;
  const previewInterstate = modal && previewVendor
    ? isInterstateSupply(ws.settings?.company_state, previewVendor.state, ws.settings?.company_gstin, previewVendor.gstin)
    : false;
  const previewTotals = modal ? calculatePoTotals(modal.line_items, previewInterstate) : null;
  const previewSlabs = modal ? resolveRequiredApprovalSlabs(previewTotals?.grand_total || 0, ws.settings?.approval_slabs) : [];

  const handleSave = async (submitForApproval) => {
    setSaving(true);
    const res = await savePurchaseOrder({ ...modal, is_interstate: previewInterstate, submit_for_approval: submitForApproval }, tenantId);
    setSaving(false);
    if (!res?.success) return notify(res?.error || 'PO save failed', 'error');
    notify(`${res.data.po_number} ${submitForApproval ? 'submitted for multi-level approval!' : 'saved as draft.'}`);
    setModal(null);
    await reload();
  };

  const handleResend = async (po) => {
    setBusyId(po.id);
    const res = await sendPoToVendor(po.id, tenantId);
    setBusyId('');
    if (!res?.success) return notify(res?.error || 'Send failed', 'error');
    const summary = (res.notifyResults || []).map((r) => `${r.channel}: ${r.status}`).join(' | ');
    notify(`Vendor notified for ${po.po_number} (${summary})`);
    await reload();
  };

  const handleSubmitDraft = async (po) => {
    setBusyId(po.id);
    const res = await submitPoForApproval(po.id, tenantId);
    setBusyId('');
    if (!res?.success) return notify(res?.error || 'Submit failed', 'error');
    notify(`${po.po_number} submitted for approval!`);
    await reload();
  };

  const handleCancel = async (po) => {
    const reason = window.prompt(`Cancel PO ${po.po_number}? Enter reason:`);
    if (reason === null) return;
    setBusyId(po.id);
    const res = await cancelPurchaseOrder({ poId: po.id, reason }, tenantId);
    setBusyId('');
    if (!res?.success) return notify(res?.error || 'Cancel failed', 'error');
    notify(`${po.po_number} cancelled.`);
    await reload();
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className={styles.panel}>
        <div className={styles.panelHeader}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <h3 className={styles.panelTitle}>Purchase Orders ({filtered.length})</h3>
            <input className={`${styles.input} ${styles.inputSm}`} placeholder="Search PO # or vendor..." value={search} onChange={(e) => setSearch(e.target.value)} />
            <select className={`${styles.select} ${styles.inputSm}`} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="ALL">All Statuses</option>
              {Object.entries(WORKFLOW_STATUS_META).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </div>
          <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} onClick={openNewPo}>
            <Plus size={14} /> Create Purchase Order
          </button>
        </div>

        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>PO Number</th>
                <th>Vendor</th>
                <th>Type</th>
                <th>Date / Due</th>
                <th>Grand Total</th>
                <th>Approval</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr><td colSpan={8} className={styles.emptyState}>No Purchase Orders yet. Click “Create Purchase Order” to start.</td></tr>
              ) : filtered.map((po) => {
                const v = vendorMap[po.vendor_id];
                const meta = WORKFLOW_STATUS_META[po.workflow_status] || WORKFLOW_STATUS_META.DRAFT;
                return (
                  <tr key={po.id}>
                    <td><strong>{po.po_number}</strong>{po.revision > 0 && <span className={styles.badge} style={{ marginLeft: 5, background: '#fef3c7', color: '#92400e' }}>Rev-{po.revision}</span>}</td>
                    <td><strong>{v?.company_name || '-'}</strong><div style={{ fontSize: 11, color: '#64748b' }}>Ack: {po.vendor_ack_status}</div></td>
                    <td>{po.order_type}</td>
                    <td style={{ fontSize: 11.5 }}>
                      <div>PO: {po.po_date}</div>
                      <div style={{ color: '#64748b' }}>Due: {po.order_type === 'SERVICE' ? (po.service_end_date || '-') : (po.expected_delivery_date || '-')}</div>
                    </td>
                    <td><strong>{formatCurrencyINR(po.grand_total)}</strong></td>
                    <td style={{ fontSize: 11.5 }}>
                      <div>{po.approval_status}</div>
                      <div style={{ color: '#64748b' }}>{po.required_approval_levels} slab level(s)</div>
                    </td>
                    <td><span className={styles.badge} style={{ color: meta.color, background: meta.bg }}>{meta.label}</span></td>
                    <td>
                      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                        <button type="button" className={`${styles.btn} ${styles.btnSm}`} onClick={() => setPrintPo(po)}><Printer size={12} /> PDF</button>
                        {po.workflow_status === 'DRAFT' && (
                          <>
                            <button type="button" className={`${styles.btn} ${styles.btnSm}`} onClick={() => setModal({ ...po, line_items: po.line_items || [{ ...BLANK_LINE }] })}><Pencil size={12} /> Edit</button>
                            <button type="button" className={`${styles.btn} ${styles.btnPrimary} ${styles.btnSm}`} disabled={busyId === po.id} onClick={() => handleSubmitDraft(po)}><CheckCircle2 size={12} /> Submit</button>
                          </>
                        )}
                        {po.approval_status === 'APPROVED' && !['CANCELLED', 'COMPLETED'].includes(po.workflow_status) && (
                          <button type="button" className={`${styles.btn} ${styles.btnSuccess} ${styles.btnSm}`} disabled={busyId === po.id} onClick={() => handleResend(po)}>
                            <Send size={12} /> {po.last_notified_at ? 'Resend' : 'Notify'}
                          </button>
                        )}
                        {!['COMPLETED', 'CANCELLED', 'REJECTED'].includes(po.workflow_status) && (
                          <button type="button" className={`${styles.btn} ${styles.btnSm}`} disabled={busyId === po.id} onClick={() => handleCancel(po)}><Ban size={12} /></button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create/Edit PO Modal */}
      {modal && (
        <div className={styles.modalBackdrop} onClick={() => setModal(null)}>
          <div className={styles.modalCard} style={{ width: 'min(1080px, 97vw)' }} onClick={(e) => e.stopPropagation()}>
            <div className={styles.modalHeader}>
              <h3 className={styles.panelTitle}>{modal.id ? `Edit PO — ${modal.po_number}` : 'Create New Purchase Order'}</h3>
              <button type="button" className={styles.btn} onClick={() => setModal(null)}><X size={14} /></button>
            </div>
            <div className={styles.modalBody} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className={styles.formGrid}>
                <div className={styles.field}>
                  <label className={styles.fieldLabel}>Vendor *</label>
                  <select className={styles.select} required value={modal.vendor_id} onChange={(e) => {
                    const v = vendorMap[e.target.value];
                    setModal((p) => ({ ...p, vendor_id: e.target.value, credit_days: v?.credit_days ?? p.credit_days, payment_terms: v?.payment_terms || p.payment_terms }));
                  }}>
                    <option value="">-- Select Approved Vendor --</option>
                    {(ws.vendors || []).filter((v) => v.onboarding_stage !== 'BLACKLISTED').map((v) => (
                      <option key={v.id} value={v.id}>{v.vendor_code} — {v.company_name} ({v.onboarding_stage})</option>
                    ))}
                  </select>
                </div>
                <div className={styles.field}>
                  <label className={styles.fieldLabel}>Order Type *</label>
                  <select className={styles.select} value={modal.order_type} onChange={(e) => setModal((p) => ({ ...p, order_type: e.target.value }))}>
                    <option value="GOODS">Goods / Raw Material</option>
                    <option value="SERVICE">Service / AMC / Software</option>
                    <option value="MIXED">Mixed (Goods + Service)</option>
                  </select>
                </div>
                <div className={styles.field}><label className={styles.fieldLabel}>PO Date</label><input className={styles.input} type="date" value={modal.po_date} onChange={(e) => setModal((p) => ({ ...p, po_date: e.target.value }))} /></div>
                {modal.order_type === 'SERVICE' ? (
                  <>
                    <div className={styles.field}><label className={styles.fieldLabel}>Service Start</label><input className={styles.input} type="date" value={modal.service_start_date || ''} onChange={(e) => setModal((p) => ({ ...p, service_start_date: e.target.value }))} /></div>
                    <div className={styles.field}><label className={styles.fieldLabel}>Service End</label><input className={styles.input} type="date" value={modal.service_end_date || ''} onChange={(e) => setModal((p) => ({ ...p, service_end_date: e.target.value }))} /></div>
                  </>
                ) : (
                  <div className={styles.field}><label className={styles.fieldLabel}>Expected Delivery Date</label><input className={styles.input} type="date" value={modal.expected_delivery_date || ''} onChange={(e) => setModal((p) => ({ ...p, expected_delivery_date: e.target.value }))} /></div>
                )}
                <div className={styles.field}><label className={styles.fieldLabel}>Payment Terms</label><input className={styles.input} value={modal.payment_terms} onChange={(e) => setModal((p) => ({ ...p, payment_terms: e.target.value }))} /></div>
                <div className={styles.field}><label className={styles.fieldLabel}>Advance %</label><input className={styles.input} type="number" min="0" max="100" value={modal.advance_pct} onChange={(e) => setModal((p) => ({ ...p, advance_pct: Number(e.target.value) }))} /></div>
              </div>

              <div className={styles.panel}>
                <div className={styles.panelHeader}>
                  <span className={styles.panelTitle}>Line Items ({previewInterstate ? 'IGST Inter-State' : 'CGST + SGST Same State'})</span>
                  <button type="button" className={`${styles.btn} ${styles.btnSm}`} onClick={() => setModal((p) => ({ ...p, line_items: [...p.line_items, { ...BLANK_LINE }] }))}>
                    <Plus size={12} /> Add Row
                  </button>
                </div>
                <div className={styles.tableWrap}>
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th style={{ minWidth: 190 }}>Catalog Item (Auto-Fill)</th>
                        <th style={{ minWidth: 160 }}>Name *</th>
                        <th>HSN/SAC</th>
                        <th style={{ width: 85 }}>Qty</th>
                        <th style={{ width: 70 }}>UOM</th>
                        <th style={{ width: 105 }}>Rate ₹</th>
                        <th style={{ width: 70 }}>Disc%</th>
                        <th style={{ width: 78 }}>GST%</th>
                        <th>Total</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {modal.line_items.map((line, idx) => (
                        <tr key={idx}>
                          <td>
                            <select className={styles.select} value={line.material_id || ''} onChange={(e) => applyMaterialToLine(idx, e.target.value)}>
                              <option value="">-- Custom / Manual --</option>
                              {(ws.materials || []).map((m) => <option key={m.id} value={m.id}>{m.item_code} — {m.name}</option>)}
                            </select>
                          </td>
                          <td><input className={styles.input} value={line.name} onChange={(e) => updateLine(idx, { name: e.target.value })} placeholder="Item/Service name" /></td>
                          <td><input className={styles.input} style={{ width: 90 }} value={line.hsn_sac || ''} onChange={(e) => updateLine(idx, { hsn_sac: e.target.value })} /></td>
                          <td><input className={styles.input} type="number" step="0.001" min="0" value={line.qty} onChange={(e) => updateLine(idx, { qty: e.target.value })} /></td>
                          <td><input className={styles.input} value={line.uom} onChange={(e) => updateLine(idx, { uom: e.target.value })} /></td>
                          <td><input className={styles.input} type="number" step="0.01" min="0" value={line.unit_rate} onChange={(e) => updateLine(idx, { unit_rate: e.target.value })} /></td>
                          <td><input className={styles.input} type="number" step="0.1" min="0" max="100" value={line.discount_pct || 0} onChange={(e) => updateLine(idx, { discount_pct: e.target.value })} /></td>
                          <td>
                            <select className={styles.select} value={line.gst_rate} onChange={(e) => updateLine(idx, { gst_rate: Number(e.target.value) })}>
                              {GST_RATE_OPTIONS.map((g) => <option key={g} value={g}>{g}%</option>)}
                            </select>
                          </td>
                          <td><strong>{formatCurrencyINR(previewTotals?.items?.[idx]?.line_total || 0)}</strong></td>
                          <td>
                            {modal.line_items.length > 1 && (
                              <button type="button" className={`${styles.btn} ${styles.btnSm}`} onClick={() => setModal((p) => ({ ...p, line_items: p.line_items.filter((_, i) => i !== idx) }))}>
                                <Trash2 size={12} />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className={styles.twoCol}>
                <div className={styles.field}>
                  <label className={styles.fieldLabel}>Delivery Address</label>
                  <textarea className={styles.textarea} value={modal.delivery_address} onChange={(e) => setModal((p) => ({ ...p, delivery_address: e.target.value }))} />
                  <label className={styles.fieldLabel} style={{ marginTop: 8 }}>Terms & Conditions</label>
                  <textarea className={styles.textarea} value={modal.terms_conditions} onChange={(e) => setModal((p) => ({ ...p, terms_conditions: e.target.value }))} />
                </div>
                <div className={styles.panel} style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Subtotal</span><span>{formatCurrencyINR(previewTotals?.subtotal)}</span></div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Discount</span><span>- {formatCurrencyINR(previewTotals?.discount_total)}</span></div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Taxable</span><span>{formatCurrencyINR(previewTotals?.taxable_total)}</span></div>
                  {previewInterstate ? (
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>IGST</span><span>{formatCurrencyINR(previewTotals?.igst_total)}</span></div>
                  ) : (
                    <>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>CGST</span><span>{formatCurrencyINR(previewTotals?.cgst_total)}</span></div>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>SGST</span><span>{formatCurrencyINR(previewTotals?.sgst_total)}</span></div>
                    </>
                  )}
                  <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '2px solid #e2e8f0', paddingTop: 8, fontSize: 16, fontWeight: 800 }}>
                    <span>Grand Total</span><span>{formatCurrencyINR(previewTotals?.grand_total)}</span>
                  </div>
                  <div className={`${styles.banner} ${styles.bannerWarn}`} style={{ marginTop: 8, padding: '8px 10px', fontSize: 11.5 }}>
                    <span><strong>Required Approval Chain:</strong> {previewSlabs.map((s) => s.label).join(' → ')}</span>
                  </div>
                </div>
              </div>
            </div>
            <div className={styles.modalFooter}>
              <button type="button" className={styles.btn} onClick={() => setModal(null)}>Cancel</button>
              <button type="button" className={styles.btn} disabled={saving} onClick={() => handleSave(false)}>Save Draft</button>
              <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} disabled={saving} onClick={() => handleSave(true)}>
                {saving ? 'Saving...' : 'Submit for Approval'}
              </button>
            </div>
          </div>
        </div>
      )}

      {printPo && (
        <PoPrintModal
          po={printPo}
          vendor={vendorMap[printPo.vendor_id]}
          settings={ws.settings}
          approvals={ws.approvals}
          onClose={() => setPrintPo(null)}
        />
      )}
    </div>
  );
}
