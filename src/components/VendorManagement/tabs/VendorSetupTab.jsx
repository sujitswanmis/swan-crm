'use client';

import React, { useState, useEffect } from 'react';
import { Plus, Trash2, Save } from 'lucide-react';
import { saveVendorSettings } from '@/app/actions/vendorManagement';
import { DEFAULT_APPROVAL_SLABS } from '@/lib/vendorManagement';
import styles from '../VendorManagement.module.css';

export default function VendorSetupTab({ ws, tenantId, reload, notify }) {
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const s = ws.settings || {};
    setForm({
      po_prefix: s.po_prefix || 'PO',
      grn_prefix: s.grn_prefix || 'GRN',
      material_prefix: s.material_prefix || 'MAT',
      service_prefix: s.service_prefix || 'SRV',
      vendor_prefix: s.vendor_prefix || 'VND',
      company_legal_name: s.company_legal_name || '',
      company_gstin: s.company_gstin || '',
      company_state: s.company_state || 'Punjab',
      company_billing_address: s.company_billing_address || '',
      company_delivery_address: s.company_delivery_address || '',
      price_tolerance_pct: s.price_tolerance_pct ?? 0,
      qty_tolerance_pct: s.qty_tolerance_pct ?? 0,
      default_credit_days: s.default_credit_days ?? 30,
      msme_payment_days: s.msme_payment_days ?? 45,
      notify_email_enabled: s.notify_email_enabled !== false,
      notify_whatsapp_enabled: s.notify_whatsapp_enabled !== false,
      auto_send_on_po_approve: s.auto_send_on_po_approve !== false,
      auto_send_on_utr_payment: s.auto_send_on_utr_payment !== false,
      portal_base_url: s.portal_base_url || '',
      default_terms: s.default_terms || '',
      approval_slabs: Array.isArray(s.approval_slabs) && s.approval_slabs.length > 0 ? s.approval_slabs : DEFAULT_APPROVAL_SLABS,
      pr_prefix: s.pr_prefix || 'PR',
      rfq_prefix: s.rfq_prefix || 'RFQ',
      debit_note_prefix: s.debit_note_prefix || 'DN',
      remind_po_ack_hours: s.remind_po_ack_hours ?? 24,
      remind_delivery_days_before: s.remind_delivery_days_before ?? 2,
      remind_msme_days_before: s.remind_msme_days_before ?? 7,
      remind_rate_expiry_days: s.remind_rate_expiry_days ?? 15,
      auto_reminders_enabled: s.auto_reminders_enabled !== false,
      bank_change_maker_checker: s.bank_change_maker_checker !== false,
    });
  }, [ws.settings]);

  if (!form) return null;

  const updateSlab = (idx, patch) => {
    setForm((p) => {
      const next = [...p.approval_slabs];
      next[idx] = { ...next[idx], ...patch };
      return { ...p, approval_slabs: next };
    });
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    const res = await saveVendorSettings(form, tenantId);
    setSaving(false);
    if (!res?.success) return notify(res?.error || 'Failed to save settings', 'error');
    notify('Vendor Management rules & approval slabs saved!');
    await reload();
  };

  return (
    <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className={styles.panel}>
        <div className={styles.panelHeader}>
          <h3 className={styles.panelTitle}>Company Profile, Numbering & Tolerances</h3>
          <button type="submit" className={`${styles.btn} ${styles.btnPrimary}`} disabled={saving}>
            <Save size={14} /> {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
        <div className={styles.panelBody}>
          <div className={styles.formGrid}>
            <div className={styles.field}><label className={styles.fieldLabel}>Company Legal Name</label><input className={styles.input} value={form.company_legal_name} onChange={(e) => setForm((p) => ({ ...p, company_legal_name: e.target.value }))} /></div>
            <div className={styles.field}><label className={styles.fieldLabel}>Company GSTIN</label><input className={styles.input} maxLength={15} value={form.company_gstin} onChange={(e) => setForm((p) => ({ ...p, company_gstin: e.target.value.toUpperCase() }))} /></div>
            <div className={styles.field}><label className={styles.fieldLabel}>Company State (for CGST/IGST)</label><input className={styles.input} value={form.company_state} onChange={(e) => setForm((p) => ({ ...p, company_state: e.target.value }))} /></div>
            <div className={styles.field}><label className={styles.fieldLabel}>Portal Public URL (for Email/WA links)</label><input className={styles.input} placeholder="https://crm.yourdomain.com/vendor-portal" value={form.portal_base_url} onChange={(e) => setForm((p) => ({ ...p, portal_base_url: e.target.value }))} /></div>
            <div className={styles.field}><label className={styles.fieldLabel}>PO Prefix</label><input className={styles.input} value={form.po_prefix} onChange={(e) => setForm((p) => ({ ...p, po_prefix: e.target.value }))} /></div>
            <div className={styles.field}><label className={styles.fieldLabel}>GRN Prefix</label><input className={styles.input} value={form.grn_prefix} onChange={(e) => setForm((p) => ({ ...p, grn_prefix: e.target.value }))} /></div>
            <div className={styles.field}><label className={styles.fieldLabel}>Material / Service Prefix</label><div style={{ display: 'flex', gap: 6 }}><input className={styles.input} value={form.material_prefix} onChange={(e) => setForm((p) => ({ ...p, material_prefix: e.target.value }))} /><input className={styles.input} value={form.service_prefix} onChange={(e) => setForm((p) => ({ ...p, service_prefix: e.target.value }))} /></div></div>
            <div className={styles.field}><label className={styles.fieldLabel}>3-Way Match Price Tol %</label><input className={styles.input} type="number" step="0.1" min="0" max="50" value={form.price_tolerance_pct} onChange={(e) => setForm((p) => ({ ...p, price_tolerance_pct: Number(e.target.value) }))} /></div>
            <div className={styles.field}><label className={styles.fieldLabel}>3-Way Match Qty Tol %</label><input className={styles.input} type="number" step="0.1" min="0" max="50" value={form.qty_tolerance_pct} onChange={(e) => setForm((p) => ({ ...p, qty_tolerance_pct: Number(e.target.value) }))} /></div>
            <div className={styles.field}><label className={styles.fieldLabel}>MSME Max Payment Days</label><input className={styles.input} type="number" min="1" max="45" value={form.msme_payment_days} onChange={(e) => setForm((p) => ({ ...p, msme_payment_days: Number(e.target.value) }))} /></div>
          </div>

          <div className={styles.twoCol} style={{ marginTop: 12 }}>
            <div className={styles.field}><label className={styles.fieldLabel}>Billing Address</label><textarea className={styles.textarea} value={form.company_billing_address} onChange={(e) => setForm((p) => ({ ...p, company_billing_address: e.target.value }))} /></div>
            <div className={styles.field}><label className={styles.fieldLabel}>Default Delivery Address</label><textarea className={styles.textarea} value={form.company_delivery_address} onChange={(e) => setForm((p) => ({ ...p, company_delivery_address: e.target.value }))} /></div>
          </div>

          <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', marginTop: 12, fontSize: 13 }}>
            <label><input type="checkbox" checked={form.notify_email_enabled} onChange={(e) => setForm((p) => ({ ...p, notify_email_enabled: e.target.checked }))} /> Enable Email Alerts (SMTP)</label>
            <label><input type="checkbox" checked={form.notify_whatsapp_enabled} onChange={(e) => setForm((p) => ({ ...p, notify_whatsapp_enabled: e.target.checked }))} /> Enable WhatsApp Alerts</label>
            <label><input type="checkbox" checked={form.auto_send_on_po_approve} onChange={(e) => setForm((p) => ({ ...p, auto_send_on_po_approve: e.target.checked }))} /> Auto-Notify Vendor on Final PO Approval</label>
            <label><input type="checkbox" checked={form.auto_send_on_utr_payment} onChange={(e) => setForm((p) => ({ ...p, auto_send_on_utr_payment: e.target.checked }))} /> Auto-Notify Vendor on Payment / UTR</label>
            <label><input type="checkbox" checked={form.auto_reminders_enabled} onChange={(e) => setForm((p) => ({ ...p, auto_reminders_enabled: e.target.checked }))} /> Enable Auto Follow-up Reminders</label>
            <label><input type="checkbox" checked={form.bank_change_maker_checker} onChange={(e) => setForm((p) => ({ ...p, bank_change_maker_checker: e.target.checked }))} /> Enforce Bank-Change Maker–Checker</label>
          </div>
          <div className={styles.formGrid} style={{ marginTop: 12 }}>
            <div className={styles.field}><label className={styles.fieldLabel}>PR / RFQ / DN Prefixes</label><div style={{ display: 'flex', gap: 6 }}><input className={styles.input} value={form.pr_prefix} onChange={(e) => setForm((p) => ({ ...p, pr_prefix: e.target.value }))} /><input className={styles.input} value={form.rfq_prefix} onChange={(e) => setForm((p) => ({ ...p, rfq_prefix: e.target.value }))} /><input className={styles.input} value={form.debit_note_prefix} onChange={(e) => setForm((p) => ({ ...p, debit_note_prefix: e.target.value }))} /></div></div>
            <div className={styles.field}><label className={styles.fieldLabel}>Remind PO Ack After (Hrs)</label><input className={styles.input} type="number" min="1" value={form.remind_po_ack_hours} onChange={(e) => setForm((p) => ({ ...p, remind_po_ack_hours: Number(e.target.value) }))} /></div>
            <div className={styles.field}><label className={styles.fieldLabel}>Remind Delivery Before (Days)</label><input className={styles.input} type="number" min="1" value={form.remind_delivery_days_before} onChange={(e) => setForm((p) => ({ ...p, remind_delivery_days_before: Number(e.target.value) }))} /></div>
            <div className={styles.field}><label className={styles.fieldLabel}>MSME Due Alert Before (Days)</label><input className={styles.input} type="number" min="1" value={form.remind_msme_days_before} onChange={(e) => setForm((p) => ({ ...p, remind_msme_days_before: Number(e.target.value) }))} /></div>
            <div className={styles.field}><label className={styles.fieldLabel}>Rate Expiry Alert Before (Days)</label><input className={styles.input} type="number" min="1" value={form.remind_rate_expiry_days} onChange={(e) => setForm((p) => ({ ...p, remind_rate_expiry_days: Number(e.target.value) }))} /></div>
          </div>
        </div>
      </div>

      <div className={styles.panel}>
        <div className={styles.panelHeader}>
          <h3 className={styles.panelTitle}>Multi-Level Amount Approval Slabs (Cumulative Sequence)</h3>
          <button type="button" className={`${styles.btn} ${styles.btnSm}`} onClick={() => setForm((p) => ({
            ...p,
            approval_slabs: [...p.approval_slabs, { level: p.approval_slabs.length + 1, label: `L${p.approval_slabs.length + 1} Approver`, min_amount: 100000.01, max_amount: null, approver_roles: ['admin'], approver_user_ids: [] }],
          }))}>
            <Plus size={12} /> Add Level
          </button>
        </div>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead><tr><th>Level</th><th>Label</th><th>Triggers From ₹</th><th>Max ₹ (optional)</th><th>Allowed Roles (CSV)</th><th></th></tr></thead>
            <tbody>
              {form.approval_slabs.map((slab, idx) => (
                <tr key={idx}>
                  <td><input className={styles.input} style={{ width: 64 }} type="number" min="1" value={slab.level} onChange={(e) => updateSlab(idx, { level: Number(e.target.value) })} /></td>
                  <td><input className={styles.input} value={slab.label} onChange={(e) => updateSlab(idx, { label: e.target.value })} /></td>
                  <td><input className={styles.input} style={{ width: 130 }} type="number" step="0.01" min="0" value={slab.min_amount} onChange={(e) => updateSlab(idx, { min_amount: Number(e.target.value) })} /></td>
                  <td><input className={styles.input} style={{ width: 130 }} type="number" step="0.01" placeholder="No Limit" value={slab.max_amount ?? ''} onChange={(e) => updateSlab(idx, { max_amount: e.target.value === '' ? null : Number(e.target.value) })} /></td>
                  <td><input className={styles.input} value={(slab.approver_roles || []).join(', ')} onChange={(e) => updateSlab(idx, { approver_roles: e.target.value.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean) })} /></td>
                  <td>
                    {form.approval_slabs.length > 1 && (
                      <button type="button" className={`${styles.btn} ${styles.btnSm}`} onClick={() => setForm((p) => ({ ...p, approval_slabs: p.approval_slabs.filter((_, i) => i !== idx) }))}>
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

      <div className={styles.panel}>
        <div className={styles.panelHeader}><h3 className={styles.panelTitle}>Default PO Terms & Conditions</h3></div>
        <div className={styles.panelBody}>
          <textarea className={styles.textarea} style={{ minHeight: 110 }} value={form.default_terms} onChange={(e) => setForm((p) => ({ ...p, default_terms: e.target.value }))} />
        </div>
      </div>
    </form>
  );
}
