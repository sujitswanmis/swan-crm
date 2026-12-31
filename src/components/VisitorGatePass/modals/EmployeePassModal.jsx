'use client';

import React, { useMemo, useState } from 'react';
import { Briefcase, Loader2, Save, X } from 'lucide-react';
import styles from '../VisitorGatePass.module.css';
import { createOrUpdateEmployeePass } from '@/app/actions/visitorGatePass';
import { EMP_PASS_TYPES } from '@/lib/visitorGatePass';
import EmployeeSearchPicker from '@/components/ComplianceAssets/EmployeeSearchPicker';

function toLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function EmployeePassModal({
  initial = null,
  tenantId = null,
  settings = {},
  branches = [],
  employees = [],
  onClose,
  onSaved,
}) {
  const isEdit = Boolean(initial?.id);
  const branchOptions = useMemo(() => {
    const names = (branches || []).map((b) => (typeof b === 'string' ? b : b?.branch_name || b?.name || '')).filter(Boolean);
    return names.length > 0 ? Array.from(new Set(names)) : ['Head Office'];
  }, [branches]);
  const gateOptions = useMemo(() => {
    const list = (settings?.gates_json || []).filter((g) => ['ALL', 'EMPLOYEE'].includes(String(g?.type || 'ALL').toUpperCase()));
    return list.length > 0 ? list : [{ name: 'Main Gate', branch_name: 'Head Office' }];
  }, [settings]);

  const [form, setForm] = useState(() => {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const plus2hIso = new Date(nowMs + 2 * 3600 * 1000).toISOString();
    return {
    id: initial?.id || null,
    branch_name: initial?.branch_name || branchOptions[0] || 'Head Office',
    gate_name: initial?.gate_name || gateOptions[0]?.name || 'Main Gate',
    emp_user_id: initial?.emp_user_id || '',
    emp_code: initial?.emp_code || '',
    emp_name: initial?.emp_name || '',
    emp_email: initial?.emp_email || '',
    department: initial?.department || '',
    phone: initial?.phone || '',
    pass_type: initial?.pass_type || 'OFFICIAL',
    will_return: initial?.will_return !== undefined ? Boolean(initial.will_return) : true,
    destination: initial?.destination || '',
    reason: initial?.reason || '',
    vehicle_no: initial?.vehicle_no || '',
    items_carried_note: initial?.items_carried_note || '',
    expected_out_at: toLocalInput(initial?.expected_out_at || nowIso),
    expected_return_at: toLocalInput(initial?.expected_return_at || plus2hIso),
    approver_user_id: initial?.approver_user_id || '',
    approver_name: initial?.approver_name || '',
    notes: initial?.notes || '',
    };
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const set = (k, v) => setForm((prev) => ({ ...prev, [k]: v }));

  const handleEmpPick = (emp) => {
    if (!emp) {
      setForm((prev) => ({ ...prev, emp_user_id: '', emp_code: '', emp_email: '' }));
      return;
    }
    const empBranch = String(emp.branch_name || emp.branch || '').trim();
    const matchedBranch = empBranch
      ? branchOptions.find((b) => b.toLowerCase() === empBranch.toLowerCase())
      : null;
    setForm((prev) => ({
      ...prev,
      emp_user_id: emp.user_id || '',
      emp_code: emp.emp_code || '',
      emp_name: emp.emp_name || prev.emp_name,
      emp_email: emp.email || '',
      department: emp.department || prev.department,
      branch_name: matchedBranch || prev.branch_name,
    }));
  };

  const handleTypeChange = (nextType) => {
    const meta = EMP_PASS_TYPES.find((t) => t.value === nextType);
    setForm((prev) => ({
      ...prev,
      pass_type: nextType,
      will_return: meta ? meta.defaultReturn : prev.will_return,
    }));
  };

  const handleApproverPick = (emp) => {
    setForm((prev) => ({
      ...prev,
      approver_user_id: emp?.user_id || '',
      approver_name: emp?.emp_name || '',
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.emp_name.trim()) return setError('Employee name is required.');
    if (!form.reason.trim()) return setError('Reason is required.');
    if (form.will_return && !form.expected_return_at) return setError('Expected return time is required.');
    setSaving(true);
    setError('');
    try {
      const res = await createOrUpdateEmployeePass({
        requestedTenantId: tenantId,
        payload: {
          ...form,
          expected_out_at: form.expected_out_at ? new Date(form.expected_out_at).toISOString() : null,
          expected_return_at: form.will_return && form.expected_return_at ? new Date(form.expected_return_at).toISOString() : null,
        },
      });
      if (!res?.success) {
        setError(res?.error || 'Could not save employee gate pass.');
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
      <form className={styles.modalPanel} style={{ maxWidth: 740 }} onSubmit={handleSubmit}>
        <div className={styles.modalHeader}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Briefcase size={18} color="var(--accent-color, #4f46e5)" />
            <div>
              <div style={{ fontSize: 15, fontWeight: 800 }}>
                {isEdit ? `Edit Employee Gate Pass (${initial.pass_code})` : 'New Employee Gate Pass'}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--spc-view-muted, #64748b)' }}>
                Tracks mid-shift exit / return independently (Smart Attendance remains untouched).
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

          <div data-vgp-grid="two" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>
            <div style={{ gridColumn: '1 / -1' }}>
              <label className={styles.fieldLabel}>
                Select Employee from Directory ({employees.length})
              </label>
              <EmployeeSearchPicker
                employees={employees}
                userId={form.emp_user_id}
                empCode={form.emp_code}
                value={form.emp_email}
                fallbackName={form.emp_name}
                onChange={handleEmpPick}
                placeholder="Search by Emp ID, name, dept, branch, email..."
                emptyLabel="-- Search & select employee (or type manually below) --"
              />
            </div>
            <div>
              <label className={styles.fieldLabel}>Employee Name *</label>
              <input className={styles.input} value={form.emp_name} onChange={(e) => set('emp_name', e.target.value)} required />
            </div>
            <div>
              <label className={styles.fieldLabel}>Emp Code</label>
              <input className={styles.input} value={form.emp_code} onChange={(e) => set('emp_code', e.target.value.toUpperCase())} placeholder="e.g. EMP-104" />
            </div>
            <div>
              <label className={styles.fieldLabel}>Department</label>
              <input className={styles.input} value={form.department} onChange={(e) => set('department', e.target.value)} placeholder="e.g. Production / Sales" />
            </div>
            <div>
              <label className={styles.fieldLabel}>Branch</label>
              <select className={styles.select} value={form.branch_name} onChange={(e) => set('branch_name', e.target.value)}>
                {branchOptions.map((b) => <option key={b} value={b}>{b}</option>)}
              </select>
            </div>
            <div>
              <label className={styles.fieldLabel}>Pass Type</label>
              <select className={styles.select} value={form.pass_type} onChange={(e) => handleTypeChange(e.target.value)}>
                {EMP_PASS_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
            </div>
            <div>
              <label className={styles.fieldLabel}>Gate</label>
              <select className={styles.select} value={form.gate_name} onChange={(e) => set('gate_name', e.target.value)}>
                {gateOptions.map((g) => <option key={`${g.branch_name}-${g.name}`} value={g.name}>{g.name}</option>)}
              </select>
            </div>
            <div>
              <label className={styles.fieldLabel}>Expected Out Time</label>
              <input className={styles.input} type="datetime-local" value={form.expected_out_at} onChange={(e) => set('expected_out_at', e.target.value)} />
            </div>
            <div>
              <label className={styles.fieldLabel}>Expected Return Time {form.will_return ? '*' : '(No Return)'}</label>
              <input className={styles.input} type="datetime-local" disabled={!form.will_return} value={form.will_return ? form.expected_return_at : ''} onChange={(e) => set('expected_return_at', e.target.value)} />
            </div>
            <div>
              <label className={styles.fieldLabel}>Destination / Location</label>
              <input className={styles.input} value={form.destination} onChange={(e) => set('destination', e.target.value)} placeholder="e.g. SBI Bank / Client Site" />
            </div>
            <div>
              <label className={styles.fieldLabel}>Approving Manager / HOD</label>
              <EmployeeSearchPicker
                employees={employees}
                userId={form.approver_user_id}
                fallbackName={form.approver_name}
                onChange={handleApproverPick}
                placeholder="Search approver by name, ID, dept..."
                emptyLabel="-- Select approver (optional) --"
              />
            </div>
            <div>
              <label className={styles.fieldLabel}>Vehicle Number</label>
              <input className={styles.input} value={form.vehicle_no} onChange={(e) => set('vehicle_no', e.target.value.toUpperCase())} placeholder="Optional" />
            </div>
            <div>
              <label className={styles.fieldLabel}>Company Items Carried</label>
              <input className={styles.input} value={form.items_carried_note} onChange={(e) => set('items_carried_note', e.target.value)} placeholder="Laptop, tools, docs..." />
            </div>
          </div>

          <div style={{ marginTop: 12 }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 12.5, fontWeight: 700 }}>
              <input
                type="checkbox"
                checked={form.will_return}
                disabled={form.pass_type === 'EARLY_EXIT'}
                onChange={(e) => set('will_return', e.target.checked)}
              />
              Employee will return back inside shift (Guard will record both OUT &amp; IN)
            </label>
          </div>

          <div style={{ marginTop: 12 }}>
            <label className={styles.fieldLabel}>Reason *</label>
            <textarea className={styles.textarea} rows={2} value={form.reason} onChange={(e) => set('reason', e.target.value)} placeholder="Describe reason for leaving premises..." required />
          </div>
        </div>

        <div className={styles.modalFooter}>
          <button type="button" onClick={onClose} style={{ padding: '7px 14px', borderRadius: 8, border: '1px solid var(--spc-view-border, #cbd5e1)', background: 'transparent', color: 'inherit', fontWeight: 600, cursor: 'pointer' }}>
            Cancel
          </button>
          <button type="submit" disabled={saving} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 16px', borderRadius: 8, border: 'none', background: 'var(--accent-color, #4f46e5)', color: '#fff', fontWeight: 700, cursor: 'pointer', opacity: saving ? 0.7 : 1 }}>
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
            {isEdit ? 'Save Changes' : 'Create Employee Pass'}
          </button>
        </div>
      </form>
    </div>
  );
}
