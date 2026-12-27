'use client';

import React, { useState, useMemo } from 'react';
import MobileTableView from '@/components/common/MobileTableView';
import { Wallet, Plus, Pause, Play, CheckCircle2, X } from 'lucide-react';
import {
  MONTH_NAMES,
  formatINR,
  formatISTDate,
  getISTTodayISO,
  getISTYearMonth,
} from '@/lib/payrollCalculations';
import { createAdvanceOrLoan, updateLoanStatus } from '@/app/actions/payroll';

const INPUT_CLS =
  'w-full px-2.5 py-[7px] rounded-lg border border-solid border-line-strong text-[13px] bg-surface text-ink box-border outline-none focus:border-accent';

const getLoanStatusCls = (status) => {
  if (status === 'ACTIVE') {
    return 'bg-blue-500/12 text-blue-700 dark:text-blue-300 border border-solid border-blue-500/25';
  }
  if (status === 'CLOSED') {
    return 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-solid border-emerald-500/25';
  }
  return 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-solid border-amber-500/25';
};

export default function AdvancesLoansTab({
  tenantId,
  loans = [],
  employees = [],
  profiles = [],
  canWrite = false,
  onReload,
  onToast,
}) {
  const istNow = useMemo(() => getISTYearMonth(), []);
  const [showCreate, setShowCreate] = useState(false);
  const [repayModal, setRepayModal] = useState(null);
  const [repayAmount, setRepayAmount] = useState('');
  const [repayMode, setRepayMode] = useState('MANUAL_BANK');
  const [repayNotes, setRepayNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    emp_email: '',
    loan_type: 'SALARY_ADVANCE',
    principal_amount: '',
    emi_amount: '',
    disbursed_date: getISTTodayISO(),
    start_year: istNow.year,
    start_month: istNow.month,
    remarks: '',
  });

  const empOptions = useMemo(() => {
    const map = new Map();
    for (const e of employees) map.set(e.email, e);
    for (const p of profiles) {
      const em = String(p.emp_email || '').toLowerCase();
      if (!map.has(em)) {
        map.set(em, {
          user_id: p.user_id,
          email: em,
          emp_code: p.emp_code || '',
          emp_name: p.emp_name,
          branch_name: p.branch_name || 'Head Office',
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.emp_name.localeCompare(b.emp_name));
  }, [employees, profiles]);

  const handleCreate = async (e) => {
    e.preventDefault();
    const emp = empOptions.find((x) => x.email === form.emp_email);
    if (!emp) {
      onToast('Please select an employee.', 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await createAdvanceOrLoan(
        {
          ...form,
          user_id: emp.user_id,
          emp_code: emp.emp_code,
          emp_name: emp.emp_name,
          branch_name: emp.branch_name,
        },
        tenantId
      );
      if (res.success) {
        onToast(`Advance/Loan issued to ${emp.emp_name}.`, 'success');
        setShowCreate(false);
        setForm({
          emp_email: '',
          loan_type: 'SALARY_ADVANCE',
          principal_amount: '',
          emi_amount: '',
          disbursed_date: getISTTodayISO(),
          start_year: istNow.year,
          start_month: istNow.month,
          remarks: '',
        });
        await onReload();
      } else {
        onToast(res.error || 'Failed to create loan.', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (loan, nextStatus) => {
    const res = await updateLoanStatus({ loanId: loan.id, status: nextStatus, requestedTenantId: tenantId });
    if (res.success) {
      onToast(`Loan ${loan.reference_no} marked ${nextStatus}.`, 'success');
      await onReload();
    } else {
      onToast(res.error || 'Failed to update loan.', 'error');
    }
  };

  const handleManualRepay = async (e) => {
    e.preventDefault();
    if (!repayModal) return;
    setSaving(true);
    try {
      const res = await updateLoanStatus({
        loanId: repayModal.id,
        manualRepaymentAmount: Number(repayAmount || 0),
        repaymentMode: repayMode,
        notes: repayNotes,
        requestedTenantId: tenantId,
      });
      if (res.success) {
        onToast(`Repayment recorded for ${repayModal.emp_name}.`, 'success');
        setRepayModal(null);
        setRepayAmount('');
        setRepayNotes('');
        await onReload();
      } else {
        onToast(res.error || 'Repayment failed.', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-3.5 min-w-0">
      <div className="bg-surface border border-solid border-line rounded-xl p-3 md:p-4 min-w-0">
        <div className="flex justify-between items-center mb-3.5 flex-wrap gap-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <Wallet size={18} className="shrink-0 text-amber-600 dark:text-amber-400" />
            <div className="min-w-0">
              <h3 className="m-0 text-[15px] font-bold text-ink">
                Staff Advances & Loan EMI Ledger ({loans.length})
              </h3>
              <div className="hidden md:block text-[11px] text-muted">
                Active EMIs are deducted automatically during Monthly Payroll Runs and settled when Locked.
              </div>
            </div>
          </div>
          {canWrite && (
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="inline-flex w-full sm:w-auto justify-center items-center gap-1.5 px-3.5 py-2 rounded-lg border-0 bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs font-bold cursor-pointer transition-colors"
            >
              <Plus size={14} /> Issue Advance / Loan
            </button>
          )}
        </div>

        {loans.length === 0 ? (
          <div className="p-7 text-center text-muted text-[13px]">
            No staff advances or loans recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto min-w-0">
            <MobileTableView id="Payroll/AdvancesLoans-1" hideToggle={false}>
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-0 border-b-2 border-solid border-line text-left text-muted">
                  <th className="px-2.5 py-2">Ref / Employee</th>
                  <th className="px-2.5 py-2">Type / Disbursed</th>
                  <th className="px-2.5 py-2 text-right">Principal</th>
                  <th className="px-2.5 py-2 text-right">Monthly EMI</th>
                  <th className="px-2.5 py-2 text-right">Recovered</th>
                  <th className="px-2.5 py-2 text-right">Remaining</th>
                  <th className="px-2.5 py-2 text-center">Status</th>
                  <th className="px-2.5 py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {loans.map((l) => (
                  <tr key={l.id} className="border-0 border-b border-solid border-line hover:bg-surface-subtle/60">
                    <td className="px-2.5 py-[9px]">
                      <div className="font-bold text-ink">{l.emp_name}</div>
                      <div className="text-[11px] text-muted tabular-nums">{l.reference_no} · {l.branch_name}</div>
                    </td>
                    <td className="px-2.5 py-[9px]">
                      <div className="font-semibold text-ink">{String(l.loan_type || '').replace(/_/g, ' ')}</div>
                      <div className="text-[11px] text-muted tabular-nums">{formatISTDate(l.disbursed_date)} · Start {l.start_month}/{l.start_year}</div>
                    </td>
                    <td className="px-2.5 py-[9px] text-right font-bold text-ink tabular-nums">{formatINR(l.principal_amount)}</td>
                    <td className="px-2.5 py-[9px] text-right text-indigo-600 dark:text-indigo-400 font-bold tabular-nums">{formatINR(l.emi_amount)}/mo</td>
                    <td className="px-2.5 py-[9px] text-right text-emerald-700 dark:text-emerald-300 tabular-nums">{formatINR(l.recovered_amount)}</td>
                    <td
                      className={`px-2.5 py-[9px] text-right font-extrabold tabular-nums ${
                        Number(l.remaining_balance || 0) > 0
                          ? 'text-amber-700 dark:text-amber-300'
                          : 'text-emerald-700 dark:text-emerald-300'
                      }`}
                    >
                      {formatINR(l.remaining_balance)}
                    </td>
                    <td className="px-2.5 py-[9px] text-center">
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full inline-block ${getLoanStatusCls(l.status)}`}>
                        {l.status}
                      </span>
                    </td>
                    <td className="px-2.5 py-[9px] text-right whitespace-nowrap">
                      {canWrite && l.status !== 'CLOSED' && (
                        <>
                          {l.status === 'ACTIVE' ? (
                            <button
                              type="button"
                              onClick={() => handleToggleStatus(l, 'PAUSED')}
                              title="Pause EMI"
                              className="px-2 py-1 rounded-md border border-solid border-line-strong bg-transparent hover:bg-surface-subtle text-ink cursor-pointer mr-[5px] inline-flex items-center justify-center"
                            >
                              <Pause size={12} />
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleToggleStatus(l, 'ACTIVE')}
                              title="Resume EMI"
                              className="px-2 py-1 rounded-md border border-solid border-line-strong bg-transparent hover:bg-surface-subtle text-ink cursor-pointer mr-[5px] inline-flex items-center justify-center"
                            >
                              <Play size={12} />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => { setRepayModal(l); setRepayAmount(String(l.remaining_balance || '')); }}
                            className="px-[9px] py-1 rounded-md border border-solid border-teal-700/60 dark:border-teal-400/60 bg-transparent hover:bg-teal-500/10 text-teal-700 dark:text-teal-300 text-[11px] font-bold cursor-pointer transition-colors"
                          >
                            Settle / Repay
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </MobileTableView>
          </div>
        )}
      </div>

      {/* Issue Advance/Loan Modal */}
      {showCreate && (
        <div className="fixed inset-0 bg-slate-950/55 z-[1000] flex items-center justify-center p-4">
          <form
            onSubmit={handleCreate}
            className="bg-surface text-ink border border-solid border-line rounded-[14px] w-full max-w-[480px] max-h-[90vh] overflow-y-auto p-5 box-border shadow-2xl"
          >
            <div className="flex justify-between items-center mb-3 gap-2">
              <h3 className="m-0 text-[15px] font-extrabold text-ink">Issue Staff Advance / Loan</h3>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="bg-transparent border-0 text-muted hover:text-ink cursor-pointer p-1 inline-flex items-center justify-center rounded-md"
              >
                <X size={18} />
              </button>
            </div>
            <div className="flex flex-col gap-2.5">
              <div>
                <label className="text-[11px] font-bold block mb-1 text-ink">Employee</label>
                <select required value={form.emp_email} onChange={(e) => setForm((p) => ({ ...p, emp_email: e.target.value }))} className={INPUT_CLS}>
                  <option value="">-- Select Employee --</option>
                  {empOptions.map((e) => <option key={e.email} value={e.email}>{e.emp_name} ({e.emp_code || e.email})</option>)}
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] font-bold block mb-1 text-ink">Type</label>
                  <select value={form.loan_type} onChange={(e) => setForm((p) => ({ ...p, loan_type: e.target.value }))} className={INPUT_CLS}>
                    <option value="SALARY_ADVANCE">Salary Advance</option>
                    <option value="STAFF_LOAN">Staff Loan</option>
                    <option value="FESTIVAL_ADVANCE">Festival Advance</option>
                    <option value="EMERGENCY_LOAN">Emergency Loan</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] font-bold block mb-1 text-ink">Disbursed Date (IST)</label>
                  <input type="date" value={form.disbursed_date} onChange={(e) => setForm((p) => ({ ...p, disbursed_date: e.target.value }))} className={`${INPUT_CLS} tabular-nums`} />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] font-bold block mb-1 text-ink">Principal Amount (₹)</label>
                  <input required type="number" min="1" value={form.principal_amount} onChange={(e) => setForm((p) => ({ ...p, principal_amount: e.target.value }))} className={`${INPUT_CLS} tabular-nums`} />
                </div>
                <div>
                  <label className="text-[11px] font-bold block mb-1 text-ink">Monthly EMI Deduction (₹)</label>
                  <input required type="number" min="1" value={form.emi_amount} onChange={(e) => setForm((p) => ({ ...p, emi_amount: e.target.value }))} className={`${INPUT_CLS} tabular-nums`} />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] font-bold block mb-1 text-ink">EMI Start Month</label>
                  <select value={form.start_month} onChange={(e) => setForm((p) => ({ ...p, start_month: Number(e.target.value) }))} className={INPUT_CLS}>
                    {MONTH_NAMES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-[11px] font-bold block mb-1 text-ink">EMI Start Year</label>
                  <input type="number" value={form.start_year} onChange={(e) => setForm((p) => ({ ...p, start_year: Number(e.target.value) }))} className={`${INPUT_CLS} tabular-nums`} />
                </div>
              </div>
              <div>
                <label className="text-[11px] font-bold block mb-1 text-ink">Remarks</label>
                <input type="text" value={form.remarks} onChange={(e) => setForm((p) => ({ ...p, remarks: e.target.value }))} placeholder="Reason / approval reference" className={INPUT_CLS} />
              </div>
              <div className="flex justify-end gap-2 mt-1.5">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="px-3 py-[7px] rounded-lg border border-solid border-line-strong bg-transparent hover:bg-surface-subtle text-ink cursor-pointer text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-[5px] px-3.5 py-[7px] rounded-lg border-0 bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs font-bold cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                >
                  <CheckCircle2 size={14} /> {saving ? 'Saving...' : 'Issue Advance / Loan'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Manual Repayment Modal */}
      {repayModal && (
        <div className="fixed inset-0 bg-slate-950/55 z-[1000] flex items-center justify-center p-4">
          <form
            onSubmit={handleManualRepay}
            className="bg-surface text-ink border border-solid border-line rounded-[14px] w-full max-w-[420px] max-h-[90vh] overflow-y-auto p-5 box-border shadow-2xl"
          >
            <div className="flex justify-between items-center mb-3 gap-2">
              <h3 className="m-0 text-[15px] font-extrabold text-ink">Manual Repayment — {repayModal.emp_name}</h3>
              <button
                type="button"
                onClick={() => setRepayModal(null)}
                className="bg-transparent border-0 text-muted hover:text-ink cursor-pointer p-1 inline-flex items-center justify-center rounded-md"
              >
                <X size={18} />
              </button>
            </div>
            <div className="text-xs text-muted mb-2.5 tabular-nums">
              Remaining Balance: <strong className="text-ink">{formatINR(repayModal.remaining_balance)}</strong>
            </div>
            <div className="flex flex-col gap-2.5">
              <input
                required
                type="number"
                min="1"
                max={repayModal.remaining_balance}
                value={repayAmount}
                onChange={(e) => setRepayAmount(e.target.value)}
                placeholder="Repayment Amount (₹)"
                className={`${INPUT_CLS} tabular-nums`}
              />
              <select value={repayMode} onChange={(e) => setRepayMode(e.target.value)} className={INPUT_CLS}>
                <option value="MANUAL_BANK">Bank Transfer / UPI</option>
                <option value="MANUAL_CASH">Cash Settlement</option>
                <option value="WAIVED">Waived by Management</option>
              </select>
              <input
                type="text"
                value={repayNotes}
                onChange={(e) => setRepayNotes(e.target.value)}
                placeholder="UTR / Receipt Note"
                className={INPUT_CLS}
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRepayModal(null)}
                  className="px-3 py-[7px] rounded-lg border border-solid border-line-strong bg-transparent hover:bg-surface-subtle text-ink cursor-pointer text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-3.5 py-[7px] rounded-lg border-0 bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs font-bold cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                >
                  {saving ? 'Recording...' : 'Record Settlement'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
