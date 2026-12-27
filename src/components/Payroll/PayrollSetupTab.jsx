'use client';

import React, { useState, useEffect } from 'react';
import { Settings, Save } from 'lucide-react';
import { INDIAN_PT_STATES } from '@/lib/payrollCalculations';
import { savePayrollSettings } from '@/app/actions/payroll';

const INPUT_CLS =
  'box-border w-full rounded-lg border border-solid border-line-strong bg-surface px-2.5 py-2 text-[13px] text-ink outline-none focus:border-teal-700 dark:focus:border-teal-400';
const LABEL_CLS = 'mb-1 block text-[11px] font-bold text-ink';
const CHECK_CLS = 'border-0 cursor-pointer accent-teal-700 dark:accent-teal-500';
const CHECK_LABEL_CLS = 'inline-flex cursor-pointer items-center gap-1.5 font-semibold text-ink';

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
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      {/* Organization & Payslip Header */}
      <div className="min-w-0 rounded-xl border border-solid border-line bg-surface p-3 md:p-4">
        <div className="mb-3 flex items-center gap-2">
          <Settings size={17} className="shrink-0 text-teal-700 dark:text-teal-400" />
          <h3 className="m-0 text-[15px] font-bold text-ink">Company Payslip & Statutory Identity</h3>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-[repeat(auto-fit,minmax(210px,1fr))] gap-2.5">
          <div>
            <label className={LABEL_CLS}>Company Display Name (on Payslip)</label>
            <input value={form.company_display_name || ''} onChange={(e) => setForm((p) => ({ ...p, company_display_name: e.target.value }))} className={INPUT_CLS} />
          </div>
          <div>
            <label className={LABEL_CLS}>Company PAN</label>
            <input value={form.company_pan || ''} onChange={(e) => setForm((p) => ({ ...p, company_pan: e.target.value.toUpperCase() }))} className={INPUT_CLS} />
          </div>
          <div>
            <label className={LABEL_CLS}>Company TAN (for TDS)</label>
            <input value={form.company_tan || ''} onChange={(e) => setForm((p) => ({ ...p, company_tan: e.target.value.toUpperCase() }))} className={INPUT_CLS} />
          </div>
          <div>
            <label className={LABEL_CLS}>PF Establishment Code</label>
            <input value={form.pf_establishment_code || ''} onChange={(e) => setForm((p) => ({ ...p, pf_establishment_code: e.target.value }))} className={INPUT_CLS} />
          </div>
          <div>
            <label className={LABEL_CLS}>ESIC Employer Code</label>
            <input value={form.esic_employer_code || ''} onChange={(e) => setForm((p) => ({ ...p, esic_employer_code: e.target.value }))} className={INPUT_CLS} />
          </div>
          <div>
            <label className={LABEL_CLS}>Company Bank Debit A/C (for NEFT Sheet)</label>
            <input value={form.bank_debit_account || ''} onChange={(e) => setForm((p) => ({ ...p, bank_debit_account: e.target.value }))} className={`${INPUT_CLS} tabular-nums`} />
          </div>
          <div className="col-span-full">
            <label className={LABEL_CLS}>Registered Office Address</label>
            <input value={form.company_address || ''} onChange={(e) => setForm((p) => ({ ...p, company_address: e.target.value }))} className={INPUT_CLS} />
          </div>
        </div>
      </div>

      {/* PF / ESI / PT / Rounding */}
      <div className="min-w-0 rounded-xl border border-solid border-line bg-surface p-3 md:p-4">
        <h3 className="m-0 mb-3 text-[15px] font-bold text-ink">Statutory Calculation Rules (PF, ESI, PT & Rounding)</h3>

        <div className="mb-3 flex flex-wrap gap-3 md:gap-[18px] text-[13px]">
          <label className={CHECK_LABEL_CLS}>
            <input type="checkbox" className={CHECK_CLS} checked={Boolean(form.pf_enabled)} onChange={(e) => setForm((p) => ({ ...p, pf_enabled: e.target.checked }))} />
            Enable Provident Fund (EPF)
          </label>
          <label className={CHECK_LABEL_CLS}>
            <input type="checkbox" className={CHECK_CLS} checked={Boolean(form.pf_on_actual_basic)} onChange={(e) => setForm((p) => ({ ...p, pf_on_actual_basic: e.target.checked }))} />
            Calculate PF on Actual Basic (No ₹15k cap)
          </label>
          <label className={CHECK_LABEL_CLS}>
            <input type="checkbox" className={CHECK_CLS} checked={Boolean(form.esi_enabled)} onChange={(e) => setForm((p) => ({ ...p, esi_enabled: e.target.checked }))} />
            Enable ESIC
          </label>
          <label className={CHECK_LABEL_CLS}>
            <input type="checkbox" className={CHECK_CLS} checked={Boolean(form.pt_enabled)} onChange={(e) => setForm((p) => ({ ...p, pt_enabled: e.target.checked }))} />
            Enable State Professional Tax (PT)
          </label>
          <label className={CHECK_LABEL_CLS}>
            <input type="checkbox" className={CHECK_CLS} checked={form.gratuity_enabled !== false} onChange={(e) => setForm((p) => ({ ...p, gratuity_enabled: e.target.checked }))} />
            Enable Gratuity CTC Provision (4.81%)
          </label>
          <label className={CHECK_LABEL_CLS}>
            <input type="checkbox" className={CHECK_CLS} checked={form.leave_encashment_enabled !== false} onChange={(e) => setForm((p) => ({ ...p, leave_encashment_enabled: e.target.checked }))} />
            Enable Leave Encashment
          </label>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-2 md:gap-2.5">
          <div>
            <label className={LABEL_CLS}>PF Employee %</label>
            <input type="number" step="0.01" value={form.pf_employee_rate} onChange={(e) => setForm((p) => ({ ...p, pf_employee_rate: Number(e.target.value || 0) }))} className={`${INPUT_CLS} tabular-nums`} />
          </div>
          <div>
            <label className={LABEL_CLS}>PF Employer %</label>
            <input type="number" step="0.01" value={form.pf_employer_rate} onChange={(e) => setForm((p) => ({ ...p, pf_employer_rate: Number(e.target.value || 0) }))} className={`${INPUT_CLS} tabular-nums`} />
          </div>
          <div>
            <label className={LABEL_CLS}>PF Wage Ceiling (₹)</label>
            <input type="number" value={form.pf_wage_ceiling} onChange={(e) => setForm((p) => ({ ...p, pf_wage_ceiling: Number(e.target.value || 0) }))} className={`${INPUT_CLS} tabular-nums`} />
          </div>
          <div>
            <label className={LABEL_CLS}>ESI Employee %</label>
            <input type="number" step="0.01" value={form.esi_employee_rate} onChange={(e) => setForm((p) => ({ ...p, esi_employee_rate: Number(e.target.value || 0) }))} className={`${INPUT_CLS} tabular-nums`} />
          </div>
          <div>
            <label className={LABEL_CLS}>ESI Employer %</label>
            <input type="number" step="0.01" value={form.esi_employer_rate} onChange={(e) => setForm((p) => ({ ...p, esi_employer_rate: Number(e.target.value || 0) }))} className={`${INPUT_CLS} tabular-nums`} />
          </div>
          <div>
            <label className={LABEL_CLS}>ESI Gross Ceiling (₹)</label>
            <input type="number" value={form.esi_gross_ceiling} onChange={(e) => setForm((p) => ({ ...p, esi_gross_ceiling: Number(e.target.value || 0) }))} className={`${INPUT_CLS} tabular-nums`} />
          </div>
          <div>
            <label className={LABEL_CLS}>Default PT State</label>
            <select value={form.default_state || 'Punjab'} onChange={(e) => setForm((p) => ({ ...p, default_state: e.target.value }))} className={INPUT_CLS}>
              {INDIAN_PT_STATES.map((st) => <option key={st} value={st}>{st}</option>)}
            </select>
          </div>
          <div>
            <label className={LABEL_CLS}>Net Pay Rounding</label>
            <select value={form.rounding_mode || 'NEAREST_1'} onChange={(e) => setForm((p) => ({ ...p, rounding_mode: e.target.value }))} className={INPUT_CLS}>
              <option value="NEAREST_1">Nearest ₹1 (Recommended)</option>
              <option value="NEAREST_10">Nearest ₹10</option>
              <option value="EXACT">Exact Paisa (2 decimals)</option>
            </select>
          </div>
          <div>
            <label className={LABEL_CLS}>Payslip Prefix</label>
            <input value={form.payslip_prefix || 'PAY'} onChange={(e) => setForm((p) => ({ ...p, payslip_prefix: e.target.value.toUpperCase() }))} className={INPUT_CLS} />
          </div>
          <div>
            <label className={LABEL_CLS}>Gratuity CTC Provision %</label>
            <input type="number" step="0.01" value={form.gratuity_rate_pct ?? 4.81} onChange={(e) => setForm((p) => ({ ...p, gratuity_rate_pct: Number(e.target.value || 0) }))} className={`${INPUT_CLS} tabular-nums`} />
          </div>
          <div>
            <label className={LABEL_CLS}>Gratuity Min Service (Years)</label>
            <input type="number" step="0.5" value={form.gratuity_min_years ?? 5} onChange={(e) => setForm((p) => ({ ...p, gratuity_min_years: Number(e.target.value || 0) }))} className={`${INPUT_CLS} tabular-nums`} />
          </div>
          <div>
            <label className={LABEL_CLS}>Gratuity Statutory Cap (₹)</label>
            <input type="number" value={form.gratuity_max_cap ?? 2000000} onChange={(e) => setForm((p) => ({ ...p, gratuity_max_cap: Number(e.target.value || 0) }))} className={`${INPUT_CLS} tabular-nums`} />
          </div>
          <div>
            <label className={LABEL_CLS}>Leave Encashment Formula</label>
            <select value={form.leave_encashment_formula || 'BASIC_DA_26'} onChange={(e) => setForm((p) => ({ ...p, leave_encashment_formula: e.target.value }))} className={INPUT_CLS}>
              <option value="BASIC_DA_26">(Basic + DA) / 26 (Standard)</option>
              <option value="GROSS_30">Monthly Gross / 30</option>
              <option value="GROSS_DAYS_IN_MONTH">Monthly Gross / Days in Month</option>
            </select>
          </div>
          <div>
            <label className={LABEL_CLS}>Authorized Signatory Label</label>
            <input value={form.authorized_signatory || ''} onChange={(e) => setForm((p) => ({ ...p, authorized_signatory: e.target.value }))} className={INPUT_CLS} />
          </div>
          <div className="col-span-full">
            <label className={LABEL_CLS}>Payslip Footer Note</label>
            <input value={form.payslip_footer_note || ''} onChange={(e) => setForm((p) => ({ ...p, payslip_footer_note: e.target.value }))} className={INPUT_CLS} />
          </div>
        </div>

        {canManage && (
          <div className="mt-3.5 flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex w-full sm:w-auto justify-center cursor-pointer items-center gap-1.5 rounded-[9px] border-0 bg-teal-700 px-[18px] py-[9px] text-[13px] font-bold text-white transition-colors hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-65 dark:bg-teal-600 dark:hover:bg-teal-500"
            >
              <Save size={14} /> {saving ? 'Saving...' : 'Save Payroll Rules'}
            </button>
          </div>
        )}
      </div>
    </form>
  );
}
