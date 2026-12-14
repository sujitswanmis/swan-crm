'use client';

import React, { useState, useEffect } from 'react';
import { Settings, Save } from 'lucide-react';
import { INDIAN_PT_STATES } from '@/lib/payrollCalculations';
import { savePayrollSettings } from '@/app/actions/payroll';

const inputStyle = {
  width: '100%',
  padding: '8px 10px',
  borderRadius: 8,
  border: '1px solid var(--spc-view-border, #cbd5e1)',
  fontSize: 13,
  background: 'var(--spc-view-surface, #fff)',
  color: 'var(--spc-view-ink, #0f172a)',
};

export default function PayrollSetupTab({ tenantId, settings = {}, canManage = false, onReload, onToast }) {
  const [form, setForm] = useState({
    company_display_name: '',
    company_address: '',
    company_pan: '',
    company_tan: '',
    pf_establishment_code: '',
    esic_employer_code: '',
    default_state: 'Punjab',
    pf_enabled: true,
    pf_employee_rate: 12,
    pf_employer_rate: 12,
    pf_wage_ceiling: 15000,
    pf_on_actual_basic: false,
    esi_enabled: true,
    esi_employee_rate: 0.75,
    esi_employer_rate: 3.25,
    esi_gross_ceiling: 21000,
    pt_enabled: false,
    gratuity_enabled: true,
    gratuity_rate_pct: 4.81,
    gratuity_min_years: 5,
    gratuity_max_cap: 2000000,
    leave_encashment_enabled: true,
    leave_encashment_formula: 'BASIC_DA_26',
    overtime_multiplier: 1,
    standard_shift_hours: 8,
    rounding_mode: 'NEAREST_1',
    payslip_prefix: 'PAY',
    payslip_footer_note: 'This is a computer-generated payslip and does not require a physical signature.',
    authorized_signatory: 'HR & Payroll Department',
    bank_debit_account: '',
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!settings) return;
    setForm((prev) => ({ ...prev, ...settings }));
  }, [settings]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await savePayrollSettings(form, tenantId);
      if (res.success) {
        onToast('Payroll statutory & payslip settings saved.', 'success');
        await onReload();
      } else {
        onToast(res.error || 'Failed to save settings.', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Organization & Payslip Header */}
      <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
          <Settings size={17} color="#0f766e" />
          <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>Company Payslip & Statutory Identity</h3>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 10 }}>
          <div>
            <label style={{ fontSize: 11, fontWeight: 700 }}>Company Display Name (on Payslip)</label>
            <input value={form.company_display_name || ''} onChange={(e) => setForm((p) => ({ ...p, company_display_name: e.target.value }))} style={inputStyle} />
          </div>
          <div>
            <label style={{ fontSize: 11, fontWeight: 700 }}>Company PAN</label>
            <input value={form.company_pan || ''} onChange={(e) => setForm((p) => ({ ...p, company_pan: e.target.value.toUpperCase() }))} style={inputStyle} />
          </div>
          <div>
            <label style={{ fontSize: 11, fontWeight: 700 }}>Company TAN (for TDS)</label>
            <input value={form.company_tan || ''} onChange={(e) => setForm((p) => ({ ...p, company_tan: e.target.value.toUpperCase() }))} style={inputStyle} />
          </div>
          <div>
            <label style={{ fontSize: 11, fontWeight: 700 }}>PF Establishment Code</label>
            <input value={form.pf_establishment_code || ''} onChange={(e) => setForm((p) => ({ ...p, pf_establishment_code: e.target.value }))} style={inputStyle} />
          </div>
          <div>
            <label style={{ fontSize: 11, fontWeight: 700 }}>ESIC Employer Code</label>
            <input value={form.esic_employer_code || ''} onChange={(e) => setForm((p) => ({ ...p, esic_employer_code: e.target.value }))} style={inputStyle} />
          </div>
          <div>
            <label style={{ fontSize: 11, fontWeight: 700 }}>Company Bank Debit A/C (for NEFT Sheet)</label>
            <input value={form.bank_debit_account || ''} onChange={(e) => setForm((p) => ({ ...p, bank_debit_account: e.target.value }))} style={inputStyle} />
          </div>
          <div style={{ gridColumn: '1 / -1' }}>
            <label style={{ fontSize: 11, fontWeight: 700 }}>Registered Office Address</label>
            <input value={form.company_address || ''} onChange={(e) => setForm((p) => ({ ...p, company_address: e.target.value }))} style={inputStyle} />
          </div>
        </div>
      </div>

      {/* PF / ESI / PT / Rounding */}
      <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 16 }}>
        <h3 style={{ margin: '0 0 12px', fontSize: 15, fontWeight: 700 }}>Statutory Calculation Rules (PF, ESI, PT & Rounding)</h3>

        <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', marginBottom: 12, fontSize: 13 }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontWeight: 600 }}>
            <input type="checkbox" checked={Boolean(form.pf_enabled)} onChange={(e) => setForm((p) => ({ ...p, pf_enabled: e.target.checked }))} />
            Enable Provident Fund (EPF)
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontWeight: 600 }}>
            <input type="checkbox" checked={Boolean(form.pf_on_actual_basic)} onChange={(e) => setForm((p) => ({ ...p, pf_on_actual_basic: e.target.checked }))} />
            Calculate PF on Actual Basic (No ₹15k cap)
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontWeight: 600 }}>
            <input type="checkbox" checked={Boolean(form.esi_enabled)} onChange={(e) => setForm((p) => ({ ...p, esi_enabled: e.target.checked }))} />
            Enable ESIC
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontWeight: 600 }}>
            <input type="checkbox" checked={Boolean(form.pt_enabled)} onChange={(e) => setForm((p) => ({ ...p, pt_enabled: e.target.checked }))} />
            Enable State Professional Tax (PT)
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontWeight: 600 }}>
            <input type="checkbox" checked={form.gratuity_enabled !== false} onChange={(e) => setForm((p) => ({ ...p, gratuity_enabled: e.target.checked }))} />
            Enable Gratuity CTC Provision (4.81%)
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontWeight: 600 }}>
            <input type="checkbox" checked={form.leave_encashment_enabled !== false} onChange={(e) => setForm((p) => ({ ...p, leave_encashment_enabled: e.target.checked }))} />
            Enable Leave Encashment
          </label>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
          <div>
            <label style={{ fontSize: 11, fontWeight: 700 }}>PF Employee %</label>
            <input type="number" step="0.01" value={form.pf_employee_rate} onChange={(e) => setForm((p) => ({ ...p, pf_employee_rate: Number(e.target.value || 0) }))} style={inputStyle} />
          </div>
          <div>
            <label style={{ fontSize: 11, fontWeight: 700 }}>PF Employer %</label>
            <input type="number" step="0.01" value={form.pf_employer_rate} onChange={(e) => setForm((p) => ({ ...p, pf_employer_rate: Number(e.target.value || 0) }))} style={inputStyle} />
          </div>
          <div>
            <label style={{ fontSize: 11, fontWeight: 700 }}>PF Wage Ceiling (₹)</label>
            <input type="number" value={form.pf_wage_ceiling} onChange={(e) => setForm((p) => ({ ...p, pf_wage_ceiling: Number(e.target.value || 0) }))} style={inputStyle} />
          </div>
          <div>
            <label style={{ fontSize: 11, fontWeight: 700 }}>ESI Employee %</label>
            <input type="number" step="0.01" value={form.esi_employee_rate} onChange={(e) => setForm((p) => ({ ...p, esi_employee_rate: Number(e.target.value || 0) }))} style={inputStyle} />
          </div>
          <div>
            <label style={{ fontSize: 11, fontWeight: 700 }}>ESI Employer %</label>
            <input type="number" step="0.01" value={form.esi_employer_rate} onChange={(e) => setForm((p) => ({ ...p, esi_employer_rate: Number(e.target.value || 0) }))} style={inputStyle} />
          </div>
          <div>
            <label style={{ fontSize: 11, fontWeight: 700 }}>ESI Gross Ceiling (₹)</label>
            <input type="number" value={form.esi_gross_ceiling} onChange={(e) => setForm((p) => ({ ...p, esi_gross_ceiling: Number(e.target.value || 0) }))} style={inputStyle} />
          </div>
          <div>
            <label style={{ fontSize: 11, fontWeight: 700 }}>Default PT State</label>
            <select value={form.default_state || 'Punjab'} onChange={(e) => setForm((p) => ({ ...p, default_state: e.target.value }))} style={inputStyle}>
              {INDIAN_PT_STATES.map((st) => <option key={st} value={st}>{st}</option>)}
            </select>
          </div>
          <div>
            <label style={{ fontSize: 11, fontWeight: 700 }}>Net Pay Rounding</label>
            <select value={form.rounding_mode || 'NEAREST_1'} onChange={(e) => setForm((p) => ({ ...p, rounding_mode: e.target.value }))} style={inputStyle}>
              <option value="NEAREST_1">Nearest ₹1 (Recommended)</option>
              <option value="NEAREST_10">Nearest ₹10</option>
              <option value="EXACT">Exact Paisa (2 decimals)</option>
            </select>
          </div>
          <div>
            <label style={{ fontSize: 11, fontWeight: 700 }}>Payslip Prefix</label>
            <input value={form.payslip_prefix || 'PAY'} onChange={(e) => setForm((p) => ({ ...p, payslip_prefix: e.target.value.toUpperCase() }))} style={inputStyle} />
          </div>
          <div>
            <label style={{ fontSize: 11, fontWeight: 700 }}>Gratuity CTC Provision %</label>
            <input type="number" step="0.01" value={form.gratuity_rate_pct ?? 4.81} onChange={(e) => setForm((p) => ({ ...p, gratuity_rate_pct: Number(e.target.value || 0) }))} style={inputStyle} />
          </div>
          <div>
            <label style={{ fontSize: 11, fontWeight: 700 }}>Gratuity Min Service (Years)</label>
            <input type="number" step="0.5" value={form.gratuity_min_years ?? 5} onChange={(e) => setForm((p) => ({ ...p, gratuity_min_years: Number(e.target.value || 0) }))} style={inputStyle} />
          </div>
          <div>
            <label style={{ fontSize: 11, fontWeight: 700 }}>Gratuity Statutory Cap (₹)</label>
            <input type="number" value={form.gratuity_max_cap ?? 2000000} onChange={(e) => setForm((p) => ({ ...p, gratuity_max_cap: Number(e.target.value || 0) }))} style={inputStyle} />
          </div>
          <div>
            <label style={{ fontSize: 11, fontWeight: 700 }}>Leave Encashment Formula</label>
            <select value={form.leave_encashment_formula || 'BASIC_DA_26'} onChange={(e) => setForm((p) => ({ ...p, leave_encashment_formula: e.target.value }))} style={inputStyle}>
              <option value="BASIC_DA_26">(Basic + DA) / 26 (Standard)</option>
              <option value="GROSS_30">Monthly Gross / 30</option>
              <option value="GROSS_DAYS_IN_MONTH">Monthly Gross / Days in Month</option>
            </select>
          </div>
          <div>
            <label style={{ fontSize: 11, fontWeight: 700 }}>Authorized Signatory Label</label>
            <input value={form.authorized_signatory || ''} onChange={(e) => setForm((p) => ({ ...p, authorized_signatory: e.target.value }))} style={inputStyle} />
          </div>
          <div style={{ gridColumn: '1 / -1' }}>
            <label style={{ fontSize: 11, fontWeight: 700 }}>Payslip Footer Note</label>
            <input value={form.payslip_footer_note || ''} onChange={(e) => setForm((p) => ({ ...p, payslip_footer_note: e.target.value }))} style={inputStyle} />
          </div>
        </div>

        {canManage && (
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14 }}>
            <button
              type="submit"
              disabled={saving}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '9px 18px', borderRadius: 9, border: 'none', background: '#0f766e', color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}
            >
              <Save size={14} /> {saving ? 'Saving...' : 'Save Payroll Rules'}
            </button>
          </div>
        )}
      </div>
    </form>
  );
}
