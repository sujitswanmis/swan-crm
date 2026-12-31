'use client';

import React, { useMemo, useState } from 'react';
import { Loader2, Plus, Save, Trash2 } from 'lucide-react';
import styles from './VisitorGatePass.module.css';
import { saveVgpSettings } from '@/app/actions/visitorGatePass';

export default function GateSetupTab({ tenantId = null, settings = {}, branches = [], canEdit = false, onSaved, onToast }) {
  const branchOptions = useMemo(() => {
    const names = (branches || [])
      .map((b) => (typeof b === 'string' ? b : b?.branch_name || b?.name || ''))
      .filter(Boolean);
    return names.length > 0 ? Array.from(new Set(names)) : ['Head Office'];
  }, [branches]);
  const defaultBranch = branchOptions[0] || 'Head Office';

  const [form, setForm] = useState(() => ({
    gates_json: Array.isArray(settings.gates_json) && settings.gates_json.length
      ? settings.gates_json
      : [{ name: 'Main Gate', branch_name: defaultBranch, type: 'ALL' }],
    visitor_prefix: settings.visitor_prefix || 'VP',
    employee_prefix: settings.employee_prefix || 'EP',
    rgp_prefix: settings.rgp_prefix || 'RGP',
    nrgp_prefix: settings.nrgp_prefix || 'NRGP',
    require_visitor_approval: settings.require_visitor_approval !== false,
    require_employee_approval: settings.require_employee_approval !== false,
    require_rgp_approval: settings.require_rgp_approval !== false,
    require_nrgp_approval: settings.require_nrgp_approval !== false,
    pass_validity_hours: settings.pass_validity_hours ?? 12,
    default_rgp_due_days: settings.default_rgp_due_days ?? 7,
    id_proof_types_text: (settings.id_proof_types_json || []).join(', '),
    purposes_text: (settings.purposes_json || []).join(', '),
    vehicle_types_text: (settings.vehicle_types_json || []).join(', '),
    print_footer_note: settings.print_footer_note || '',
  }));
  const [saving, setSaving] = useState(false);

  const set = (k, v) => setForm((p) => ({ ...p, [k]: v }));
  const updateGate = (idx, k, v) => setForm((p) => ({ ...p, gates_json: p.gates_json.map((g, i) => (i === idx ? { ...g, [k]: v } : g)) }));
  const addGate = () => setForm((p) => ({ ...p, gates_json: [...p.gates_json, { name: '', branch_name: defaultBranch, type: 'ALL' }] }));
  const removeGate = (idx) => setForm((p) => ({ ...p, gates_json: p.gates_json.length > 1 ? p.gates_json.filter((_, i) => i !== idx) : p.gates_json }));

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const splitCsv = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);
      const res = await saveVgpSettings({
        requestedTenantId: tenantId,
        settings: {
          ...form,
          id_proof_types_json: splitCsv(form.id_proof_types_text),
          purposes_json: splitCsv(form.purposes_text),
          vehicle_types_json: splitCsv(form.vehicle_types_text),
        },
      });
      if (!res?.success) {
        onToast?.(res?.error || 'Could not save settings.', 'error');
        return;
      }
      onToast?.('Gate setup & rules saved successfully.', 'success');
      onSaved?.(res.settings);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className={styles.card} style={{ padding: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, gap: 8, flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontSize: 14, fontWeight: 800 }}>Gates &amp; Checkpoints</div>
            <div style={{ fontSize: 11.5, color: 'var(--spc-view-muted, #64748b)' }}>Assign each gate to a branch and pass category.</div>
          </div>
          {canEdit && (
            <button type="button" onClick={addGate} className={styles.actionBtnSm} style={{ borderColor: 'var(--accent-color, #4f46e5)', color: 'var(--accent-color, #4f46e5)' }}>
              <Plus size={13} /> Add Gate
            </button>
          )}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {form.gates_json.map((g, idx) => {
            const opts = g.branch_name && !branchOptions.includes(g.branch_name)
              ? [g.branch_name, ...branchOptions]
              : branchOptions;
            return (
              <div key={idx} data-vgp-grid="two" style={{ display: 'grid', gridTemplateColumns: '1.2fr 1.1fr 0.8fr auto', gap: 8, alignItems: 'center' }}>
                <input className={styles.input} disabled={!canEdit} value={g.name} placeholder="Gate name (e.g. Main Gate)" onChange={(e) => updateGate(idx, 'name', e.target.value)} />
                <select className={styles.select} disabled={!canEdit} value={g.branch_name} onChange={(e) => updateGate(idx, 'branch_name', e.target.value)}>
                  {opts.map((b) => <option key={b} value={b}>{b}</option>)}
                </select>
                <select className={styles.select} disabled={!canEdit} value={g.type || 'ALL'} onChange={(e) => updateGate(idx, 'type', e.target.value)}>
                  <option value="ALL">All Passes</option>
                  <option value="VISITOR">Visitors Only</option>
                  <option value="EMPLOYEE">Employees Only</option>
                  <option value="MATERIAL">Material Only</option>
                </select>
                {canEdit && (
                  <button type="button" onClick={() => removeGate(idx)} disabled={form.gates_json.length <= 1} className={styles.actionBtnSm} style={{ color: '#dc2626', opacity: form.gates_json.length <= 1 ? 0.35 : 1 }}>
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className={styles.card} style={{ padding: 16 }}>
        <div style={{ fontSize: 14, fontWeight: 800, marginBottom: 10 }}>Pass Prefixes, Validity &amp; SLA</div>
        <div data-vgp-grid="two" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 }}>
          <div>
            <label className={styles.fieldLabel}>Visitor Prefix</label>
            <input className={styles.input} disabled={!canEdit} value={form.visitor_prefix} onChange={(e) => set('visitor_prefix', e.target.value.toUpperCase())} />
          </div>
          <div>
            <label className={styles.fieldLabel}>Employee Prefix</label>
            <input className={styles.input} disabled={!canEdit} value={form.employee_prefix} onChange={(e) => set('employee_prefix', e.target.value.toUpperCase())} />
          </div>
          <div>
            <label className={styles.fieldLabel}>RGP Prefix</label>
            <input className={styles.input} disabled={!canEdit} value={form.rgp_prefix} onChange={(e) => set('rgp_prefix', e.target.value.toUpperCase())} />
          </div>
          <div>
            <label className={styles.fieldLabel}>NRGP Prefix</label>
            <input className={styles.input} disabled={!canEdit} value={form.nrgp_prefix} onChange={(e) => set('nrgp_prefix', e.target.value.toUpperCase())} />
          </div>
          <div>
            <label className={styles.fieldLabel}>QR Pass Validity (Hours)</label>
            <input className={styles.input} type="number" min={1} max={168} disabled={!canEdit} value={form.pass_validity_hours} onChange={(e) => set('pass_validity_hours', e.target.value)} />
          </div>
          <div>
            <label className={styles.fieldLabel}>Default RGP Return Due (Days)</label>
            <input className={styles.input} type="number" min={1} max={365} disabled={!canEdit} value={form.default_rgp_due_days} onChange={(e) => set('default_rgp_due_days', e.target.value)} />
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 10, marginTop: 14, fontSize: 12.5, fontWeight: 600 }}>
          <label className={styles.rowBox} style={{ cursor: canEdit ? 'pointer' : 'default' }}><span>Require Visitor Approval</span><input type="checkbox" disabled={!canEdit} checked={form.require_visitor_approval} onChange={(e) => set('require_visitor_approval', e.target.checked)} /></label>
          <label className={styles.rowBox} style={{ cursor: canEdit ? 'pointer' : 'default' }}><span>Require Employee Pass Approval</span><input type="checkbox" disabled={!canEdit} checked={form.require_employee_approval} onChange={(e) => set('require_employee_approval', e.target.checked)} /></label>
          <label className={styles.rowBox} style={{ cursor: canEdit ? 'pointer' : 'default' }}><span>Require RGP Approval</span><input type="checkbox" disabled={!canEdit} checked={form.require_rgp_approval} onChange={(e) => set('require_rgp_approval', e.target.checked)} /></label>
          <label className={styles.rowBox} style={{ cursor: canEdit ? 'pointer' : 'default' }}><span>Require NRGP Approval</span><input type="checkbox" disabled={!canEdit} checked={form.require_nrgp_approval} onChange={(e) => set('require_nrgp_approval', e.target.checked)} /></label>
        </div>
      </div>

      <div className={styles.card} style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontSize: 14, fontWeight: 800 }}>Dropdown Masters &amp; Print Footer</div>
        <div>
          <label className={styles.fieldLabel}>ID Proof Types (comma-separated)</label>
          <input className={styles.input} disabled={!canEdit} value={form.id_proof_types_text} onChange={(e) => set('id_proof_types_text', e.target.value)} />
        </div>
        <div>
          <label className={styles.fieldLabel}>Visit / Pass Purposes (comma-separated)</label>
          <input className={styles.input} disabled={!canEdit} value={form.purposes_text} onChange={(e) => set('purposes_text', e.target.value)} />
        </div>
        <div>
          <label className={styles.fieldLabel}>Vehicle Types (comma-separated)</label>
          <input className={styles.input} disabled={!canEdit} value={form.vehicle_types_text} onChange={(e) => set('vehicle_types_text', e.target.value)} />
        </div>
        <div>
          <label className={styles.fieldLabel}>Printed Pass Footer Disclaimer</label>
          <textarea className={styles.textarea} rows={2} disabled={!canEdit} value={form.print_footer_note} onChange={(e) => set('print_footer_note', e.target.value)} />
        </div>

        {canEdit && (
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 4 }}>
            <button type="submit" disabled={saving} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 40, padding: '8px 20px', borderRadius: 9, border: 'none', background: 'var(--accent-color, #4f46e5)', color: '#fff', fontWeight: 700, fontSize: 13, cursor: 'pointer' }}>
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              Save Gate Setup
            </button>
          </div>
        )}
      </div>
    </form>
  );
}
