'use client';

import React, { useMemo, useState } from 'react';
import { Loader2, Package, Plus, Save, Trash2, X } from 'lucide-react';
import styles from '../VisitorGatePass.module.css';
import { createOrUpdateMaterialPass } from '@/app/actions/visitorGatePass';
import {
  addDaysISO,
  computeMaterialTotals,
  formatINR,
  getISTTodayISO,
  ITEM_CONDITIONS,
  MATERIAL_UNITS,
  PARTY_TYPES,
  REF_DOC_TYPES,
} from '@/lib/visitorGatePass';

const EMPTY_ITEM = () => ({
  item_name: '',
  item_code: '',
  hsn_code: '',
  unit: 'Nos',
  qty_out: 1,
  unit_rate: 0,
  condition_out: 'GOOD',
  remarks: '',
});

export default function MaterialPassModal({
  initial = null,
  defaultPassType = 'RGP',
  tenantId = null,
  settings = {},
  branches = [],
  onClose,
  onSaved,
}) {
  const isEdit = Boolean(initial?.id);
  const branchOptions = useMemo(() => {
    const names = (branches || []).map((b) => (typeof b === 'string' ? b : b?.branch_name || b?.name || '')).filter(Boolean);
    return names.length > 0 ? Array.from(new Set(names)) : ['Head Office'];
  }, [branches]);
  const gateOptions = useMemo(() => {
    const list = (settings?.gates_json || []).filter((g) => ['ALL', 'MATERIAL'].includes(String(g?.type || 'ALL').toUpperCase()));
    return list.length > 0 ? list : [{ name: 'Material Gate', branch_name: 'Head Office' }];
  }, [settings]);

  const [form, setForm] = useState(() => ({
    id: initial?.id || null,
    pass_type: initial?.pass_type || defaultPassType || 'RGP',
    branch_name: initial?.branch_name || branchOptions[0] || 'Head Office',
    gate_name: initial?.gate_name || gateOptions[0]?.name || 'Material Gate',
    party_type: initial?.party_type || 'VENDOR',
    party_name: initial?.party_name || '',
    party_company: initial?.party_company || '',
    party_phone: initial?.party_phone || '',
    party_gstin: initial?.party_gstin || '',
    party_address: initial?.party_address || '',
    vehicle_no: initial?.vehicle_no || '',
    transporter_name: initial?.transporter_name || '',
    driver_name: initial?.driver_name || '',
    driver_phone: initial?.driver_phone || '',
    reference_doc_type: initial?.reference_doc_type || 'CHALLAN',
    reference_doc_no: initial?.reference_doc_no || '',
    purpose: initial?.purpose || '',
    department: initial?.department || '',
    requested_by_name: initial?.requested_by_name || '',
    authorized_by_name: initial?.authorized_by_name || '',
    expected_return_date: initial?.expected_return_date
      ? String(initial.expected_return_date).slice(0, 10)
      : addDaysISO(getISTTodayISO(), settings?.default_rgp_due_days || 7),
    notes: initial?.notes || '',
    save_as_draft: false,
  }));

  const [items, setItems] = useState(() => {
    if (Array.isArray(initial?.items) && initial.items.length > 0) {
      return initial.items.map((it) => ({
        item_name: it.item_name || '',
        item_code: it.item_code || '',
        hsn_code: it.hsn_code || '',
        unit: it.unit || 'Nos',
        qty_out: it.qty_out ?? 1,
        unit_rate: it.unit_rate ?? 0,
        condition_out: it.condition_out || 'GOOD',
        remarks: it.remarks || '',
      }));
    }
    return [EMPTY_ITEM()];
  });

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const totals = useMemo(() => computeMaterialTotals(items), [items]);
  const set = (k, v) => setForm((prev) => ({ ...prev, [k]: v }));

  const updateItem = (idx, key, val) => {
    setItems((prev) => prev.map((row, i) => (i === idx ? { ...row, [key]: val } : row)));
  };

  const addRow = () => setItems((prev) => [...prev, EMPTY_ITEM()]);
  const removeRow = (idx) => setItems((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev));

  const submitForm = async (asDraft = false) => {
    if (!form.party_name.trim()) return setError('Party / recipient name is required.');
    if (!form.purpose.trim()) return setError('Purpose is required.');
    if (form.pass_type === 'RGP' && !form.expected_return_date) {
      return setError('Expected Return Date is mandatory for RGP.');
    }
    const validItems = items.filter((it) => it.item_name.trim() && Number(it.qty_out) > 0);
    if (validItems.length === 0) return setError('Add at least one item with quantity > 0.');

    setSaving(true);
    setError('');
    try {
      const res = await createOrUpdateMaterialPass({
        requestedTenantId: tenantId,
        payload: {
          ...form,
          save_as_draft: asDraft,
          expected_return_date: form.pass_type === 'RGP' ? form.expected_return_date : null,
          items: validItems,
        },
      });
      if (!res?.success) {
        setError(res?.error || 'Could not save material gate pass.');
        return;
      }
      onSaved?.(res.pass);
    } catch (err) {
      setError(err?.message || 'Unexpected error.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={styles.modalOverlay} role="dialog" aria-modal="true">
      <div className={styles.modalPanel} style={{ maxWidth: 980 }}>
        <div className={styles.modalHeader}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Package size={18} color="var(--accent-color, #4f46e5)" />
            <div>
              <div style={{ fontSize: 15, fontWeight: 800 }}>
                {isEdit ? `Edit ${form.pass_type} Pass (${initial.pass_code})` : `New Material Gate Pass (${form.pass_type})`}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--spc-view-muted, #64748b)' }}>
                RGP = Returnable (must return by due date) · NRGP = Non-Returnable (permanent outward).
              </div>
            </div>
          </div>
          <button type="button" onClick={onClose} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'inherit' }}>
            <X size={20} />
          </button>
        </div>

        <div className={styles.modalBody}>
          {error && (
            <div style={{ marginBottom: 12, padding: '8px 12px', borderRadius: 8, background: '#fff1f2', border: '1px solid #fecdd3', color: '#be123c', fontSize: 12.5, fontWeight: 600 }}>
              {error}
            </div>
          )}

          {/* Type Toggle */}
          <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
            {['RGP', 'NRGP'].map((pt) => (
              <button
                key={pt}
                type="button"
                disabled={isEdit}
                onClick={() => set('pass_type', pt)}
                style={{
                  padding: '6px 16px',
                  borderRadius: 8,
                  border: `1.5px solid ${form.pass_type === pt ? 'var(--accent-color, #4f46e5)' : 'var(--spc-view-border, #cbd5e1)'}`,
                  background: form.pass_type === pt ? 'var(--accent-color, #4f46e5)' : 'transparent',
                  color: form.pass_type === pt ? '#fff' : 'inherit',
                  fontWeight: 700,
                  fontSize: 12.5,
                  cursor: isEdit ? 'default' : 'pointer',
                }}
              >
                {pt === 'RGP' ? '↩ RGP — Returnable' : '↗ NRGP — Non-Returnable'}
              </button>
            ))}
          </div>

          <div data-vgp-grid="two" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
            <div>
              <label className={styles.fieldLabel}>Branch</label>
              <select className={styles.select} value={form.branch_name} onChange={(e) => set('branch_name', e.target.value)}>
                {branchOptions.map((b) => <option key={b} value={b}>{b}</option>)}
              </select>
            </div>
            <div>
              <label className={styles.fieldLabel}>Gate</label>
              <select className={styles.select} value={form.gate_name} onChange={(e) => set('gate_name', e.target.value)}>
                {gateOptions.map((g) => <option key={`${g.branch_name}-${g.name}`} value={g.name}>{g.name}</option>)}
              </select>
            </div>
            <div>
              <label className={styles.fieldLabel}>Party Type</label>
              <select className={styles.select} value={form.party_type} onChange={(e) => set('party_type', e.target.value)}>
                {PARTY_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
            <div>
              <label className={styles.fieldLabel}>Party / Recipient Name *</label>
              <input className={styles.input} value={form.party_name} onChange={(e) => set('party_name', e.target.value)} placeholder="e.g. Sharma Engineering" />
            </div>
            <div>
              <label className={styles.fieldLabel}>Company Name</label>
              <input className={styles.input} value={form.party_company} onChange={(e) => set('party_company', e.target.value)} placeholder="Optional" />
            </div>
            <div>
              <label className={styles.fieldLabel}>Party Phone</label>
              <input className={styles.input} value={form.party_phone} onChange={(e) => set('party_phone', e.target.value)} />
            </div>
            <div>
              <label className={styles.fieldLabel}>Reference Doc Type</label>
              <select className={styles.select} value={form.reference_doc_type} onChange={(e) => set('reference_doc_type', e.target.value)}>
                {REF_DOC_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
            <div>
              <label className={styles.fieldLabel}>PO / Challan / Invoice No.</label>
              <input className={styles.input} value={form.reference_doc_no} onChange={(e) => set('reference_doc_no', e.target.value)} placeholder="e.g. CH-2026-014" />
            </div>
            {form.pass_type === 'RGP' ? (
              <div>
                <label className={styles.fieldLabel}>Expected Return Date *</label>
                <input className={styles.input} type="date" value={form.expected_return_date} onChange={(e) => set('expected_return_date', e.target.value)} required />
              </div>
            ) : (
              <div>
                <label className={styles.fieldLabel}>Party GSTIN (Optional)</label>
                <input className={styles.input} value={form.party_gstin} onChange={(e) => set('party_gstin', e.target.value.toUpperCase())} />
              </div>
            )}
            <div>
              <label className={styles.fieldLabel}>Vehicle No.</label>
              <input className={styles.input} value={form.vehicle_no} onChange={(e) => set('vehicle_no', e.target.value.toUpperCase())} placeholder="e.g. PB10XY9988" />
            </div>
            <div>
              <label className={styles.fieldLabel}>Transporter Name</label>
              <input className={styles.input} value={form.transporter_name} onChange={(e) => set('transporter_name', e.target.value)} />
            </div>
            <div>
              <label className={styles.fieldLabel}>Driver Name / Phone</label>
              <div style={{ display: 'flex', gap: 6 }}>
                <input className={styles.input} placeholder="Name" value={form.driver_name} onChange={(e) => set('driver_name', e.target.value)} />
                <input className={styles.input} placeholder="Phone" value={form.driver_phone} onChange={(e) => set('driver_phone', e.target.value)} />
              </div>
            </div>
            <div style={{ gridColumn: '1 / -1' }}>
              <label className={styles.fieldLabel}>Purpose *</label>
              <input className={styles.input} value={form.purpose} onChange={(e) => set('purpose', e.target.value)} placeholder="e.g. Motor rewinding / Job work / Sample dispatch / Warranty repair" />
            </div>
          </div>

          {/* Line Items */}
          <div style={{ marginTop: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <div style={{ fontSize: 13, fontWeight: 800 }}>Material Line Items ({totals.total_items_count})</div>
              <button type="button" onClick={addRow} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '5px 10px', borderRadius: 7, border: '1px solid var(--accent-color, #4f46e5)', background: 'transparent', color: 'var(--accent-color, #4f46e5)', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}>
                <Plus size={13} /> Add Item
              </button>
            </div>
            <div style={{ overflowX: 'auto', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 10 }}>
              <table style={{ width: '100%', minWidth: 740, borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                  <tr>
                    <th style={{ padding: '7px 8px', textAlign: 'left', width: '28%' }}>Item Name *</th>
                    <th style={{ padding: '7px 8px', textAlign: 'left', width: '13%' }}>Code / HSN</th>
                    <th style={{ padding: '7px 8px', textAlign: 'left', width: '10%' }}>Unit</th>
                    <th style={{ padding: '7px 8px', textAlign: 'right', width: '10%' }}>Qty *</th>
                    <th style={{ padding: '7px 8px', textAlign: 'right', width: '12%' }}>Rate (₹)</th>
                    <th style={{ padding: '7px 8px', textAlign: 'left', width: '13%' }}>Condition</th>
                    <th style={{ padding: '7px 8px', textAlign: 'right', width: '10%' }}>Value</th>
                    <th style={{ padding: '7px 6px', width: '4%' }} />
                  </tr>
                </thead>
                <tbody>
                  {items.map((it, idx) => (
                    <tr key={idx} style={{ borderTop: '1px solid var(--spc-view-border, #e2e8f0)' }}>
                      <td style={{ padding: 6 }}>
                        <input className={styles.input} value={it.item_name} onChange={(e) => updateItem(idx, 'item_name', e.target.value)} placeholder="Item / part / serial" />
                      </td>
                      <td style={{ padding: 6 }}>
                        <input className={styles.input} value={it.hsn_code} onChange={(e) => updateItem(idx, 'hsn_code', e.target.value)} placeholder="HSN/Code" />
                      </td>
                      <td style={{ padding: 6 }}>
                        <select className={styles.select} value={it.unit} onChange={(e) => updateItem(idx, 'unit', e.target.value)}>
                          {MATERIAL_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                        </select>
                      </td>
                      <td style={{ padding: 6 }}>
                        <input className={styles.input} type="number" min="0.001" step="any" style={{ textAlign: 'right' }} value={it.qty_out} onChange={(e) => updateItem(idx, 'qty_out', e.target.value)} />
                      </td>
                      <td style={{ padding: 6 }}>
                        <input className={styles.input} type="number" min="0" step="any" style={{ textAlign: 'right' }} value={it.unit_rate} onChange={(e) => updateItem(idx, 'unit_rate', e.target.value)} />
                      </td>
                      <td style={{ padding: 6 }}>
                        <select className={styles.select} value={it.condition_out} onChange={(e) => updateItem(idx, 'condition_out', e.target.value)}>
                          {ITEM_CONDITIONS.map((c) => <option key={c} value={c}>{c}</option>)}
                        </select>
                      </td>
                      <td style={{ padding: 6, textAlign: 'right', fontWeight: 700, whiteSpace: 'nowrap' }}>
                        {formatINR((Number(it.qty_out) || 0) * (Number(it.unit_rate) || 0))}
                      </td>
                      <td style={{ padding: 4, textAlign: 'center' }}>
                        <button type="button" onClick={() => removeRow(idx)} disabled={items.length <= 1} style={{ border: 'none', background: 'transparent', cursor: items.length <= 1 ? 'not-allowed' : 'pointer', color: '#dc2626', opacity: items.length <= 1 ? 0.35 : 1 }}>
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 18, marginTop: 8, fontSize: 13, fontWeight: 800 }}>
              <span>Total Qty: {totals.total_qty_out}</span>
              <span>Est. Value: {formatINR(totals.total_value)}</span>
            </div>
          </div>

          <div style={{ marginTop: 12 }}>
            <label className={styles.fieldLabel}>Notes / Special Instructions</label>
            <textarea className={styles.textarea} rows={2} value={form.notes} onChange={(e) => set('notes', e.target.value)} />
          </div>
        </div>

        <div className={styles.modalFooter}>
          <button type="button" onClick={onClose} style={{ padding: '7px 14px', borderRadius: 8, border: '1px solid var(--spc-view-border, #cbd5e1)', background: 'transparent', color: 'inherit', fontWeight: 600, cursor: 'pointer' }}>
            Cancel
          </button>
          {!isEdit && (
            <button type="button" disabled={saving} onClick={() => submitForm(true)} style={{ padding: '7px 14px', borderRadius: 8, border: '1px solid var(--spc-view-border, #94a3b8)', background: 'transparent', color: 'inherit', fontWeight: 700, cursor: 'pointer' }}>
              Save Draft
            </button>
          )}
          <button type="button" disabled={saving} onClick={() => submitForm(false)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 16px', borderRadius: 8, border: 'none', background: 'var(--accent-color, #4f46e5)', color: '#fff', fontWeight: 700, cursor: 'pointer', opacity: saving ? 0.7 : 1 }}>
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
            {isEdit ? 'Save Changes' : `Submit ${form.pass_type} Pass`}
          </button>
        </div>
      </div>
    </div>
  );
}
