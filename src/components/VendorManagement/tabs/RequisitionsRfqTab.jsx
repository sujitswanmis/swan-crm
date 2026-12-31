'use client';

import React, { useMemo, useState } from 'react';
import { Plus, Send, Check, X, Sparkles, Award } from 'lucide-react';
import {
  savePurchaseRequisition,
  actOnPurchaseRequisition,
  generateLowStockAutoPr,
  createRfqFromPr,
  recordManualRfqQuote,
  awardRfqToPo,
} from '@/app/actions/vendorPhase234';
import { formatCurrencyINR } from '@/lib/vendorManagement';
import { rankRfqQuotes } from '@/lib/vendorPhase234';
import { crmConfirm, crmPrompt } from '@/components/common/GlobalAlertDialog';
import styles from '../VendorManagement.module.css';

const BLANK_LINE = { material_id: '', item_code: '', name: '', uom: 'Pcs', qty: 1, estimated_rate: 0, gst_rate: 18 };

export default function RequisitionsRfqTab({ ws, p234, tenantId, reload, notify, switchTab }) {
  const [view, setView] = useState('rfqs');
  const [prModal, setPrModal] = useState(null);
  const [rfqModal, setRfqModal] = useState(null);
  const [compareRfq, setCompareRfq] = useState(null);
  const [quoteModal, setQuoteModal] = useState(null);
  const [saving, setSaving] = useState(false);

  const vendorMap = useMemo(() => Object.fromEntries((ws.vendors || []).map((v) => [v.id, v])), [ws.vendors]);
  const matMap = useMemo(() => Object.fromEntries((ws.materials || []).map((m) => [m.id, m])), [ws.materials]);

  const prs = p234?.requisitions || [];
  const rfqs = p234?.rfqs || [];
  const allQuotes = p234?.rfqQuotes || [];

  const handleSavePr = async (submitNow) => {
    setSaving(true);
    const res = await savePurchaseRequisition({ ...prModal, submit_now: submitNow }, tenantId);
    setSaving(false);
    if (!res?.success) return notify(res?.error || 'PR save failed', 'error');
    notify(`PR ${res.data.pr_number} ${submitNow ? 'submitted for approval!' : 'saved as draft.'}`);
    setPrModal(null);
    await reload();
  };

  const handleAutoPr = async () => {
    setSaving(true);
    const res = await generateLowStockAutoPr(tenantId);
    setSaving(false);
    if (!res?.success) return notify(res?.error || 'No auto-PR needed', 'warn');
    notify(`Auto-PR ${res.data.pr_number} created from low-stock materials!`);
    setView('prs');
    await reload();
  };

  const handlePrDecision = async (pr, decision) => {
    let remarks = '';
    if (decision === 'REJECTED') {
      const reason = await crmPrompt('Rejection reason:', '', {
        title: `Reject ${pr.pr_number}`,
        placeholder: 'Enter reason for rejection…',
        tone: 'warning',
      });
      if (reason === null) return;
      remarks = reason;
    }
    const res = await actOnPurchaseRequisition({ prId: pr.id, decision, remarks }, tenantId);
    if (!res?.success) return notify(res?.error || 'Action failed', 'error');
    notify(`${pr.pr_number} marked ${decision}.`);
    await reload();
  };

  const handleCreateRfq = async (e) => {
    e.preventDefault();
    setSaving(true);
    const res = await createRfqFromPr(rfqModal, tenantId);
    setSaving(false);
    if (!res?.success) return notify(res?.error || 'RFQ failed', 'error');
    notify(`RFQ ${res.data.rfq_number} broadcast to ${rfqModal.invited_vendor_ids.length} vendor(s)!`);
    setRfqModal(null);
    setView('rfqs');
    await reload();
  };

  const handleSaveQuote = async (e) => {
    e.preventDefault();
    setSaving(true);
    const res = await recordManualRfqQuote(quoteModal, tenantId);
    setSaving(false);
    if (!res?.success) return notify(res?.error || 'Quote save failed', 'error');
    notify('Vendor quote recorded!');
    setQuoteModal(null);
    await reload();
  };

  const handleAward = async (rfq, quote) => {
    const confirmed = await crmConfirm(
      `Award ${rfq.rfq_number} to ${quote.vendor_name} for ${formatCurrencyINR(quote.grand_total)} and auto-create PO?`,
      { title: 'Award RFQ & Create PO', confirmText: 'Award & Create PO', cancelText: 'Cancel', tone: 'info' }
    );
    if (!confirmed) return;
    setSaving(true);
    const res = await awardRfqToPo({ rfqId: rfq.id, quoteId: quote.id }, tenantId);
    setSaving(false);
    if (!res?.success) return notify(res?.error || 'Award failed', 'error');
    notify(`PO ${res.data.po.po_number} created & sent to Approval Inbox! Savings: ${formatCurrencyINR(res.data.savings)}`);
    setCompareRfq(null);
    await reload();
    switchTab('purchase_orders');
  };

  const rankedForCompare = useMemo(() => {
    if (!compareRfq) return [];
    const qs = allQuotes.filter((q) => q.rfq_id === compareRfq.id);
    return rankRfqQuotes(qs, vendorMap);
  }, [compareRfq, allQuotes, vendorMap]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className={styles.panel}>
        <div className={styles.panelHeader}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className={`${styles.btn} ${view === 'rfqs' ? styles.btnPrimary : ''}`} onClick={() => setView('rfqs')}>
              RFQs & L1 Compare ({rfqs.length})
            </button>
            <button type="button" className={`${styles.btn} ${view === 'prs' ? styles.btnPrimary : ''}`} onClick={() => setView('prs')}>
              Purchase Requests ({prs.length})
            </button>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className={styles.btn} disabled={saving} onClick={handleAutoPr}>
              <Sparkles size={14} /> Low-Stock Auto-PR
            </button>
            <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} onClick={() => setPrModal({
              department: 'Production',
              order_type: 'GOODS',
              priority: 'NORMAL',
              required_by_date: '',
              justification: '',
              line_items: [{ ...BLANK_LINE }],
            })}>
              <Plus size={14} /> Raise PR
            </button>
            <button type="button" className={`${styles.btn} ${styles.btnSuccess}`} onClick={() => setRfqModal({
              pr_id: '',
              title: '',
              order_type: 'GOODS',
              due_date: '',
              remarks: '',
              invited_vendor_ids: [],
              line_items: [{ ...BLANK_LINE }],
            })}>
              <Send size={14} /> New Multi-Vendor RFQ
            </button>
          </div>
        </div>

        {view === 'prs' ? (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead><tr><th>PR #</th><th>Dept / Source</th><th>Priority</th><th>Est. Value</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {prs.length === 0 ? (
                  <tr><td colSpan={6} className={styles.emptyState}>No Purchase Requisitions yet. Raise a PR or click Low-Stock Auto-PR!</td></tr>
                ) : prs.map((pr) => (
                  <tr key={pr.id}>
                    <td><strong>{pr.pr_number}</strong><div style={{ fontSize: 11, color: '#64748b' }}>{(pr.line_items || []).length} item(s) · {pr.requested_by_name}</div></td>
                    <td>{pr.department}<div style={{ fontSize: 10.5, color: '#64748b' }}>{pr.source_kind}</div></td>
                    <td><span className={styles.badge} style={{ background: pr.priority === 'URGENT' ? '#fee2e2' : '#fef3c7', color: pr.priority === 'URGENT' ? '#991b1b' : '#92400e' }}>{pr.priority}</span></td>
                    <td>{formatCurrencyINR(pr.estimated_total)}</td>
                    <td><span className={styles.badge} style={{ background: pr.status === 'APPROVED' ? '#dcfce7' : '#f1f5f9', color: pr.status === 'APPROVED' ? '#166534' : '#334155' }}>{pr.status}</span></td>
                    <td>
                      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                        {['DRAFT', 'PENDING_APPROVAL'].includes(pr.status) && (
                          <>
                            <button type="button" className={`${styles.btn} ${styles.btnSuccess} ${styles.btnSm}`} onClick={() => handlePrDecision(pr, 'APPROVED')}><Check size={12} /> Approve</button>
                            <button type="button" className={`${styles.btn} ${styles.btnDanger} ${styles.btnSm}`} onClick={() => handlePrDecision(pr, 'REJECTED')}><X size={12} /></button>
                          </>
                        )}
                        {pr.status === 'APPROVED' && (
                          <button type="button" className={`${styles.btn} ${styles.btnPrimary} ${styles.btnSm}`} onClick={() => setRfqModal({
                            pr_id: pr.id,
                            title: `RFQ for ${pr.pr_number} (${pr.department})`,
                            order_type: pr.order_type,
                            due_date: pr.required_by_date || '',
                            remarks: pr.justification || '',
                            invited_vendor_ids: [],
                            line_items: pr.line_items || [{ ...BLANK_LINE }],
                          })}>
                            <Send size={12} /> Float RFQ
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead><tr><th>RFQ #</th><th>Title</th><th>Invited / Quotes</th><th>Due</th><th>Status / Savings</th><th>Actions</th></tr></thead>
              <tbody>
                {rfqs.length === 0 ? (
                  <tr><td colSpan={6} className={styles.emptyState}>No RFQs floated yet. Invite 3–5 vendors to compare L1 rates side-by-side!</td></tr>
                ) : rfqs.map((r) => {
                  const qCount = allQuotes.filter((q) => q.rfq_id === r.id).length;
                  const invCount = Array.isArray(r.invited_vendor_ids) ? r.invited_vendor_ids.length : 0;
                  return (
                    <tr key={r.id}>
                      <td><strong>{r.rfq_number}</strong></td>
                      <td><strong>{r.title}</strong><div style={{ fontSize: 11, color: '#64748b' }}>{(r.line_items || []).length} item(s) · {r.order_type}</div></td>
                      <td>{invCount} invited · <strong>{qCount} quoted</strong></td>
                      <td>{r.due_date || '-'}</td>
                      <td>
                        <span className={styles.badge} style={{ background: r.status === 'AWARDED' ? '#dcfce7' : '#dbeafe', color: r.status === 'AWARDED' ? '#166534' : '#1d4ed8' }}>{r.status}</span>
                        {Number(r.savings_amount) > 0 && <div style={{ fontSize: 11, color: '#15803d', fontWeight: 700, marginTop: 2 }}>Saved {formatCurrencyINR(r.savings_amount)}</div>}
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <button type="button" className={`${styles.btn} ${styles.btnPrimary} ${styles.btnSm}`} onClick={() => setCompareRfq(r)}>
                            <Award size={12} /> L1 Compare ({qCount})
                          </button>
                          {r.status === 'OPEN' && (
                            <button type="button" className={`${styles.btn} ${styles.btnSm}`} onClick={() => setQuoteModal({
                              rfq_id: r.id,
                              rfq_number: r.rfq_number,
                              vendor_id: '',
                              delivery_days: 7,
                              credit_days: 30,
                              remarks: '',
                              line_items: (r.line_items || []).map((l) => ({ ...l, unit_rate: l.estimated_rate || 0, gst_rate: l.gst_rate ?? 18 })),
                            })}>
                              + Log Quote
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* L1 Comparison Matrix Modal */}
      {compareRfq && (
        <div className={styles.modalBackdrop} onClick={() => setCompareRfq(null)}>
          <div className={styles.modalCard} style={{ width: 'min(960px, 97vw)' }} onClick={(e) => e.stopPropagation()}>
            <div className={styles.modalHeader}>
              <h3 className={styles.panelTitle}>Auto L1 / Best-Value Comparison — {compareRfq.rfq_number}</h3>
              <button type="button" className={styles.btn} onClick={() => setCompareRfq(null)}><X size={14} /></button>
            </div>
            <div className={styles.modalBody}>
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead><tr><th>Rank</th><th>Vendor</th><th>Total (incl GST)</th><th>vs L1</th><th>Delivery</th><th>Credit</th><th>Rating</th><th>Value Score</th><th>Award</th></tr></thead>
                  <tbody>
                    {rankedForCompare.length === 0 ? (
                      <tr><td colSpan={9} className={styles.emptyState}>No quotes received yet. Vendors can submit directly from <code>/vendor-portal</code> or click “+ Log Quote”.</td></tr>
                    ) : rankedForCompare.map((q) => (
                      <tr key={q.id} style={{ background: q.is_l1 ? 'rgba(22, 163, 74, 0.06)' : undefined }}>
                        <td>
                          <strong>{q.price_rank}</strong>
                          {q.is_l1 && <span className={styles.badge} style={{ marginLeft: 4, background: '#dcfce7', color: '#166534' }}>L1</span>}
                          {q.is_best_value && <span className={styles.badge} style={{ marginLeft: 4, background: '#dbeafe', color: '#1d4ed8' }}>Best Value</span>}
                        </td>
                        <td><strong>{q.vendor_name}</strong><div style={{ fontSize: 10.5, color: '#64748b' }}>{q.submitted_by_vendor ? 'Vendor Portal' : 'Internal Entry'}</div></td>
                        <td><strong>{formatCurrencyINR(q.grand_total)}</strong></td>
                        <td>{q.is_l1 ? 'Lowest' : `+${formatCurrencyINR(q.diff_from_l1)} (${q.diff_from_l1_pct}%)`}</td>
                        <td>{q.delivery_days}d</td>
                        <td>Net {q.credit_days}d</td>
                        <td>{q.vendor_rating} ⭐</td>
                        <td><strong>{q.value_score}/100</strong></td>
                        <td>
                          {compareRfq.status === 'OPEN' ? (
                            <button type="button" className={`${styles.btn} ${styles.btnSuccess} ${styles.btnSm}`} disabled={saving} onClick={() => handleAward(compareRfq, q)}>
                              <Award size={12} /> Award → PO
                            </button>
                          ) : q.is_selected ? (
                            <span className={styles.badge} style={{ background: '#dcfce7', color: '#166534' }}>Awarded</span>
                          ) : '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Raise PR Modal */}
      {prModal && (
        <div className={styles.modalBackdrop} onClick={() => setPrModal(null)}>
          <div className={styles.modalCard} onClick={(e) => e.stopPropagation()}>
            <div className={styles.modalHeader}>
              <h3 className={styles.panelTitle}>Raise Purchase Requisition (PR)</h3>
              <button type="button" className={styles.btn} onClick={() => setPrModal(null)}><X size={14} /></button>
            </div>
            <div className={styles.modalBody} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className={styles.formGrid}>
                <div className={styles.field}><label className={styles.fieldLabel}>Department</label><input className={styles.input} value={prModal.department} onChange={(e) => setPrModal((p) => ({ ...p, department: e.target.value }))} /></div>
                <div className={styles.field}><label className={styles.fieldLabel}>Type</label><select className={styles.select} value={prModal.order_type} onChange={(e) => setPrModal((p) => ({ ...p, order_type: e.target.value }))}><option value="GOODS">Goods</option><option value="SERVICE">Service</option><option value="MIXED">Mixed</option></select></div>
                <div className={styles.field}><label className={styles.fieldLabel}>Priority</label><select className={styles.select} value={prModal.priority} onChange={(e) => setPrModal((p) => ({ ...p, priority: e.target.value }))}><option>LOW</option><option>NORMAL</option><option>HIGH</option><option>URGENT</option></select></div>
                <div className={styles.field}><label className={styles.fieldLabel}>Required By</label><input className={styles.input} type="date" value={prModal.required_by_date} onChange={(e) => setPrModal((p) => ({ ...p, required_by_date: e.target.value }))} /></div>
              </div>
              {prModal.line_items.map((l, idx) => (
                <div key={idx} style={{ display: 'grid', gridTemplateColumns: '2fr 2fr 1fr 1fr', gap: 8 }}>
                  <select className={styles.select} value={l.material_id} onChange={(e) => {
                    const m = matMap[e.target.value];
                    const next = [...prModal.line_items];
                    next[idx] = m ? { ...next[idx], material_id: m.id, item_code: m.item_code, name: m.name, uom: m.uom, estimated_rate: m.last_purchase_rate || m.standard_rate || 0, gst_rate: m.gst_rate ?? 18 } : { ...next[idx], material_id: '' };
                    setPrModal((p) => ({ ...p, line_items: next }));
                  }}>
                    <option value="">-- Material --</option>
                    {(ws.materials || []).map((m) => <option key={m.id} value={m.id}>{m.item_code} — {m.name}</option>)}
                  </select>
                  <input className={styles.input} placeholder="Item Name *" value={l.name} onChange={(e) => { const n = [...prModal.line_items]; n[idx] = { ...n[idx], name: e.target.value }; setPrModal((p) => ({ ...p, line_items: n })); }} />
                  <input className={styles.input} type="number" min="0.001" step="0.001" placeholder="Qty" value={l.qty} onChange={(e) => { const n = [...prModal.line_items]; n[idx] = { ...n[idx], qty: e.target.value }; setPrModal((p) => ({ ...p, line_items: n })); }} />
                  <input className={styles.input} type="number" min="0" step="0.01" placeholder="Est. Rate" value={l.estimated_rate} onChange={(e) => { const n = [...prModal.line_items]; n[idx] = { ...n[idx], estimated_rate: e.target.value }; setPrModal((p) => ({ ...p, line_items: n })); }} />
                </div>
              ))}
              <button type="button" className={`${styles.btn} ${styles.btnSm}`} style={{ alignSelf: 'flex-start' }} onClick={() => setPrModal((p) => ({ ...p, line_items: [...p.line_items, { ...BLANK_LINE }] }))}>+ Add Line</button>
              <textarea className={styles.textarea} placeholder="Justification / reason..." value={prModal.justification} onChange={(e) => setPrModal((p) => ({ ...p, justification: e.target.value }))} />
            </div>
            <div className={styles.modalFooter}>
              <button type="button" className={styles.btn} disabled={saving} onClick={() => handleSavePr(false)}>Save Draft</button>
              <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} disabled={saving} onClick={() => handleSavePr(true)}>Submit PR</button>
            </div>
          </div>
        </div>
      )}

      {/* New RFQ Modal */}
      {rfqModal && (
        <div className={styles.modalBackdrop} onClick={() => setRfqModal(null)}>
          <form className={styles.modalCard} onClick={(e) => e.stopPropagation()} onSubmit={handleCreateRfq}>
            <div className={styles.modalHeader}>
              <h3 className={styles.panelTitle}>Broadcast Multi-Vendor RFQ</h3>
              <button type="button" className={styles.btn} onClick={() => setRfqModal(null)}><X size={14} /></button>
            </div>
            <div className={styles.modalBody} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className={styles.formGrid}>
                <div className={styles.field}><label className={styles.fieldLabel}>RFQ Title *</label><input className={styles.input} required value={rfqModal.title} onChange={(e) => setRfqModal((p) => ({ ...p, title: e.target.value }))} /></div>
                <div className={styles.field}><label className={styles.fieldLabel}>Quote Due Date</label><input className={styles.input} type="date" value={rfqModal.due_date} onChange={(e) => setRfqModal((p) => ({ ...p, due_date: e.target.value }))} /></div>
              </div>
              <div className={styles.field}>
                <label className={styles.fieldLabel}>Invite Approved Vendors (select 1+ — auto-notified via Email, WhatsApp & Portal)</label>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', padding: 10, border: '1px solid #cbd5e1', borderRadius: 9, maxHeight: 130, overflowY: 'auto' }}>
                  {(ws.vendors || []).filter((v) => v.onboarding_stage !== 'BLACKLISTED').map((v) => {
                    const checked = rfqModal.invited_vendor_ids.includes(v.id);
                    return (
                      <label key={v.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, padding: '4px 8px', borderRadius: 7, background: checked ? '#fef3c7' : '#f1f5f9', cursor: 'pointer' }}>
                        <input type="checkbox" checked={checked} onChange={() => setRfqModal((p) => ({
                          ...p,
                          invited_vendor_ids: checked ? p.invited_vendor_ids.filter((id) => id !== v.id) : [...p.invited_vendor_ids, v.id],
                        }))} />
                        {v.company_name}
                      </label>
                    );
                  })}
                </div>
              </div>
              {rfqModal.line_items.map((l, idx) => (
                <div key={idx} style={{ display: 'grid', gridTemplateColumns: '2fr 2fr 1fr 1fr', gap: 8 }}>
                  <select className={styles.select} value={l.material_id || ''} onChange={(e) => {
                    const m = matMap[e.target.value];
                    const n = [...rfqModal.line_items];
                    n[idx] = m ? { ...n[idx], material_id: m.id, item_code: m.item_code, name: m.name, uom: m.uom, estimated_rate: m.standard_rate || 0, gst_rate: m.gst_rate ?? 18 } : { ...n[idx], material_id: '' };
                    setRfqModal((p) => ({ ...p, line_items: n }));
                  }}>
                    <option value="">-- Material --</option>
                    {(ws.materials || []).map((m) => <option key={m.id} value={m.id}>{m.item_code} — {m.name}</option>)}
                  </select>
                  <input className={styles.input} placeholder="Item Name *" value={l.name} onChange={(e) => { const n = [...rfqModal.line_items]; n[idx] = { ...n[idx], name: e.target.value }; setRfqModal((p) => ({ ...p, line_items: n })); }} />
                  <input className={styles.input} type="number" min="0.001" step="0.001" value={l.qty} onChange={(e) => { const n = [...rfqModal.line_items]; n[idx] = { ...n[idx], qty: e.target.value }; setRfqModal((p) => ({ ...p, line_items: n })); }} />
                  <input className={styles.input} type="number" min="0" step="0.01" placeholder="Target Rate" value={l.estimated_rate || 0} onChange={(e) => { const n = [...rfqModal.line_items]; n[idx] = { ...n[idx], estimated_rate: e.target.value }; setRfqModal((p) => ({ ...p, line_items: n })); }} />
                </div>
              ))}
              <button type="button" className={`${styles.btn} ${styles.btnSm}`} style={{ alignSelf: 'flex-start' }} onClick={() => setRfqModal((p) => ({ ...p, line_items: [...p.line_items, { ...BLANK_LINE }] }))}>+ Add Line</button>
            </div>
            <div className={styles.modalFooter}>
              <button type="button" className={styles.btn} onClick={() => setRfqModal(null)}>Cancel</button>
              <button type="submit" className={`${styles.btn} ${styles.btnPrimary}`} disabled={saving}>Broadcast RFQ Now</button>
            </div>
          </form>
        </div>
      )}

      {/* Manual Quote Modal */}
      {quoteModal && (
        <div className={styles.modalBackdrop} onClick={() => setQuoteModal(null)}>
          <form className={styles.modalCard} onClick={(e) => e.stopPropagation()} onSubmit={handleSaveQuote}>
            <div className={styles.modalHeader}>
              <h3 className={styles.panelTitle}>Log Vendor Quote — {quoteModal.rfq_number}</h3>
              <button type="button" className={styles.btn} onClick={() => setQuoteModal(null)}><X size={14} /></button>
            </div>
            <div className={styles.modalBody} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className={styles.formGrid}>
                <div className={styles.field}>
                  <label className={styles.fieldLabel}>Vendor *</label>
                  <select className={styles.select} required value={quoteModal.vendor_id} onChange={(e) => setQuoteModal((p) => ({ ...p, vendor_id: e.target.value }))}>
                    <option value="">-- Select Vendor --</option>
                    {(ws.vendors || []).map((v) => <option key={v.id} value={v.id}>{v.company_name}</option>)}
                  </select>
                </div>
                <div className={styles.field}><label className={styles.fieldLabel}>Delivery Days</label><input className={styles.input} type="number" min="0" value={quoteModal.delivery_days} onChange={(e) => setQuoteModal((p) => ({ ...p, delivery_days: Number(e.target.value) }))} /></div>
                <div className={styles.field}><label className={styles.fieldLabel}>Credit Days</label><input className={styles.input} type="number" min="0" value={quoteModal.credit_days} onChange={(e) => setQuoteModal((p) => ({ ...p, credit_days: Number(e.target.value) }))} /></div>
              </div>
              {quoteModal.line_items.map((l, idx) => (
                <div key={idx} style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: 8, alignItems: 'center' }}>
                  <div style={{ fontSize: 13 }}><strong>{l.name}</strong> ({l.qty} {l.uom})</div>
                  <input className={styles.input} type="number" step="0.01" min="0.01" required placeholder="Quoted Rate ₹" value={l.unit_rate} onChange={(e) => { const n = [...quoteModal.line_items]; n[idx] = { ...n[idx], unit_rate: e.target.value }; setQuoteModal((p) => ({ ...p, line_items: n })); }} />
                  <input className={styles.input} type="number" step="0.1" min="0" placeholder="GST %" value={l.gst_rate} onChange={(e) => { const n = [...quoteModal.line_items]; n[idx] = { ...n[idx], gst_rate: e.target.value }; setQuoteModal((p) => ({ ...p, line_items: n })); }} />
                </div>
              ))}
            </div>
            <div className={styles.modalFooter}>
              <button type="button" className={styles.btn} onClick={() => setQuoteModal(null)}>Cancel</button>
              <button type="submit" className={`${styles.btn} ${styles.btnPrimary}`} disabled={saving}>Save Quote</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
