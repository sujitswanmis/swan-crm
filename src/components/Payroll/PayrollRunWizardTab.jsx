'use client';

import React, { useState, useEffect, useMemo } from 'react';
import MobileTableView from '@/components/common/MobileTableView';
import {
  PlayCircle,
  RefreshCw,
  Lock,
  Unlock,
  CheckCircle2,
  AlertTriangle,
  Printer,
  Edit3,
  PauseCircle,
  X,
  Save,
} from 'lucide-react';
import {
  MONTH_NAMES,
  formatINR,
  getISTYearMonth,
  getMonthLabel,
} from '@/lib/payrollCalculations';
import {
  generateOrSyncPayrollRun,
  getPayrollRunDetails,
  transitionPayrollRunStatus,
  updatePayrollRunItem,
} from '@/app/actions/payroll';
import { crmConfirm } from '@/components/common/GlobalAlertDialog';

const INPUT_CLS =
  'px-2.5 py-[7px] rounded-lg border border-solid border-line-strong text-[13px] bg-surface text-ink box-border outline-none focus:border-accent';

const getRunStatusCls = (status) => {
  if (status === 'DISBURSED') {
    return 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-solid border-emerald-500/25';
  }
  if (status === 'LOCKED') {
    return 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-solid border-amber-500/25';
  }
  return 'bg-blue-500/12 text-blue-700 dark:text-blue-300 border border-solid border-blue-500/25';
};

export default function PayrollRunWizardTab({
  tenantId,
  branchFilter = 'All',
  runs = [],
  selectedRunId = null,
  canWrite = false,
  canManage = false,
  onSelectRunId,
  onReload,
  onGoAttendance = null,
  onOpenPayslip,
  onToast,
}) {
  const istNow = useMemo(() => getISTYearMonth(), []);
  const [year, setYear] = useState(istNow.year);
  const [month, setMonth] = useState(istNow.month);
  const [periodType, setPeriodType] = useState('FULL_MONTH');
  const [branchName, setBranchName] = useState(branchFilter || 'All');

  const [activeRun, setActiveRun] = useState(null);
  const [items, setItems] = useState([]);
  const [warnings, setWarnings] = useState(null);
  const [loadingRun, setLoadingRun] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [transitioning, setTransitioning] = useState(false);
  const [utrBatch, setUtrBatch] = useState('');
  const [search, setSearch] = useState('');

  const [editItem, setEditItem] = useState(null);
  const [savingItem, setSavingItem] = useState(false);

  useEffect(() => {
    const targetId = selectedRunId || runs[0]?.id;
    if (!targetId) {
      setActiveRun(null);
      setItems([]);
      return;
    }
    let cancelled = false;
    setLoadingRun(true);
    getPayrollRunDetails(targetId, tenantId)
      .then((res) => {
        if (cancelled) return;
        if (res.success) {
          setActiveRun(res.run);
          setItems(res.items || []);
          setYear(res.run.year);
          setMonth(res.run.month);
          setPeriodType(res.run.period_type || 'FULL_MONTH');
          setBranchName(res.run.branch_name || 'All');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingRun(false);
      });
    return () => { cancelled = true; };
  }, [selectedRunId, runs, tenantId]);

  const handleGenerateOrSync = async () => {
    setGenerating(true);
    try {
      const res = await generateOrSyncPayrollRun({
        year,
        month,
        periodType,
        branchName,
        requestedTenantId: tenantId,
      });
      if (res.success) {
        setActiveRun(res.run);
        setItems(res.items || []);
        setWarnings(res.warnings || null);
        onSelectRunId(res.run.id);
        onToast(`Payroll ${res.run.run_code} synced from Smart Attendance (${res.items.length} employees).`, 'success');
        await onReload();
      } else {
        onToast(res.error || 'Failed to generate payroll run.', 'error');
      }
    } finally {
      setGenerating(false);
    }
  };

  const handleStatusChange = async (targetStatus) => {
    if (!activeRun) return;
    if (targetStatus === 'LOCKED') {
      const ok = await crmConfirm(
        `Lock ${activeRun.run_code}?\n\nLocking freezes attendance counts, assigns permanent payslip numbers, and deducts active Loan EMIs.`
      );
      if (!ok) return;
    }
    setTransitioning(true);
    try {
      const res = await transitionPayrollRunStatus({
        runId: activeRun.id,
        targetStatus,
        paymentUtrBatch: utrBatch,
        requestedTenantId: tenantId,
      });
      if (res.success) {
        onToast(`Payroll run ${activeRun.run_code} moved to ${targetStatus}.`, 'success');
        const details = await getPayrollRunDetails(activeRun.id, tenantId);
        if (details.success) {
          setActiveRun(details.run);
          setItems(details.items || []);
        }
        await onReload();
      } else {
        onToast(res.error || 'Status update failed.', 'error');
      }
    } finally {
      setTransitioning(false);
    }
  };

  const openAdjustModal = (item) => {
    const adj = item.adjustments_json || {};
    setEditItem({
      id: item.id,
      emp_name: item.emp_name,
      emp_code: item.emp_code,
      days_in_month: item.days_in_month,
      payable_days_override: adj.payable_days_override ?? '',
      overtime_amount: Number(adj.overtime_amount || 0),
      bonus_amount: Number(adj.bonus_amount || 0),
      incentive_amount: Number(adj.incentive_amount || 0),
      arrears_amount: Number(adj.arrears_amount || 0),
      reimbursement_amount: Number(adj.reimbursement_amount || 0),
      leave_encashment_days: Number(adj.leave_encashment_days || 0),
      leave_encashment_amount: Number(adj.leave_encashment_amount || 0),
      gratuity_payout_amount: Number(adj.gratuity_payout_amount || 0),
      penalty_deduction: Number(adj.penalty_deduction || 0),
      other_deductions: Number(adj.other_deductions || 0),
      tds_override: adj.tds_override ?? '',
      loan_emi_override: adj.loan_emi_override ?? '',
      notes: adj.notes || '',
      is_on_hold: Boolean(item.is_on_hold),
      hold_reason: item.hold_reason || '',
    });
  };

  const handleSaveAdjustment = async (e) => {
    e.preventDefault();
    if (!editItem) return;
    setSavingItem(true);
    try {
      const res = await updatePayrollRunItem({
        runItemId: editItem.id,
        adjustments: editItem,
        isOnHold: editItem.is_on_hold,
        holdReason: editItem.hold_reason,
        requestedTenantId: tenantId,
      });
      if (res.success) {
        setItems((prev) => prev.map((it) => (it.id === res.item.id ? res.item : it)));
        setActiveRun(res.run);
        setEditItem(null);
        onToast(`Recalculated ${res.item.emp_name} — Net ${formatINR(res.item.net_payable)}`, 'success');
      } else {
        onToast(res.error || 'Failed to update employee row.', 'error');
      }
    } finally {
      setSavingItem(false);
    }
  };

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (it) =>
        String(it.emp_name || '').toLowerCase().includes(q) ||
        String(it.emp_code || '').toLowerCase().includes(q) ||
        String(it.department || '').toLowerCase().includes(q)
    );
  }, [items, search]);

  const isEditable = activeRun && ['DRAFT', 'REVIEWED'].includes(activeRun.status);

  return (
    <div className="flex flex-col gap-3.5 min-w-0">
      {/* Run Generator Bar */}
      <div className="bg-surface border border-solid border-line rounded-xl p-2.5 md:p-3.5 min-w-0">
        <div className="flex flex-wrap items-end gap-2.5 justify-between">
          <div className="flex flex-wrap gap-2.5 items-end min-w-0 w-full md:w-auto">
            <div className="w-full sm:w-auto min-w-0">
              <label className="text-[11px] font-bold block mb-1 text-ink">Month (IST)</label>
              <select value={month} onChange={(e) => setMonth(Number(e.target.value))} className={`${INPUT_CLS} w-full sm:w-auto min-w-0`}>
                {MONTH_NAMES.map((m, idx) => <option key={m} value={idx + 1}>{m}</option>)}
              </select>
            </div>
            <div className="w-full sm:w-auto min-w-0">
              <label className="text-[11px] font-bold block mb-1 text-ink">Year</label>
              <select value={year} onChange={(e) => setYear(Number(e.target.value))} className={`${INPUT_CLS} w-full sm:w-auto min-w-0`}>
                {[istNow.year - 1, istNow.year, istNow.year + 1].map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            </div>
            <div className="w-full sm:w-auto min-w-0">
              <label className="text-[11px] font-bold block mb-1 text-ink">Cycle Type</label>
              <select value={periodType} onChange={(e) => setPeriodType(e.target.value)} className={`${INPUT_CLS} w-full sm:w-auto min-w-0`}>
                <option value="FULL_MONTH">Full Month (1st – End)</option>
                <option value="ADVANCE_HALF">Mid-Month Advance (1st – 15th)</option>
              </select>
            </div>
            <div className="w-full sm:w-auto min-w-0">
              <label className="text-[11px] font-bold block mb-1 text-ink">Saved Runs</label>
              <select
                value={activeRun?.id || ''}
                onChange={(e) => onSelectRunId(e.target.value || null)}
                className={`${INPUT_CLS} w-full sm:w-auto min-w-0 sm:min-w-[200px] max-w-full`}
              >
                <option value="">-- Select Existing Run --</option>
                {runs.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.run_code} · {getMonthLabel(r.year, r.month)} ({r.status})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {canWrite && (
            <button
              type="button"
              disabled={generating}
              onClick={handleGenerateOrSync}
              className={`inline-flex w-full sm:w-auto justify-center items-center gap-1.5 px-4 py-[9px] rounded-[9px] border-0 bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-[13px] font-bold transition-colors ${generating ? 'cursor-wait opacity-80' : 'cursor-pointer'}`}
            >
              {generating ? <RefreshCw size={14} /> : <PlayCircle size={15} />}
              {generating ? 'Pulling Attendance...' : 'Pull Smart Attendance & Calculate'}
            </button>
          )}
        </div>

        {warnings && (warnings.pendingLeavesCount > 0 || warnings.missingSalaryCount > 0 || warnings.missingBankCount > 0) && (
          <div className="mt-2.5 px-3 py-2 rounded-lg bg-amber-500/12 border border-solid border-amber-500/25 text-amber-800 dark:text-amber-300 text-xs flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 flex-wrap">
              <AlertTriangle size={14} className="shrink-0" />
              {warnings.pendingLeavesCount > 0 && <span>{warnings.pendingLeavesCount} pending leave requests in Attendance.</span>}
              {warnings.missingSalaryCount > 0 && <span>{warnings.missingSalaryCount} employees have ₹0 CTC.</span>}
              {warnings.missingBankCount > 0 && <span>{warnings.missingBankCount} employees missing Bank A/C.</span>}
            </div>
            {onGoAttendance && (
              <button
                type="button"
                onClick={onGoAttendance}
                className="px-2.5 py-1 rounded-[7px] border border-solid border-amber-600/50 dark:border-amber-400/50 bg-surface hover:bg-amber-500/10 text-amber-800 dark:text-amber-300 text-[11px] font-bold cursor-pointer transition-colors"
              >
                Review Attendance & Approvals ➔
              </button>
            )}
          </div>
        )}
      </div>

      {/* Active Run Lifecycle & Totals */}
      {activeRun && (
        <div className="bg-surface border border-solid border-line rounded-xl p-3.5 min-w-0">
          <div className="flex justify-between items-center flex-wrap gap-3 mb-3">
            <div className="min-w-0">
              <div className="text-base font-extrabold text-ink flex items-center flex-wrap gap-1.5 tabular-nums">
                {getMonthLabel(activeRun.year, activeRun.month)} · {activeRun.run_code}{' '}
                <span className={`text-[11px] font-bold px-[9px] py-[3px] rounded-full ${getRunStatusCls(activeRun.status)}`}>
                  {activeRun.status}
                </span>
              </div>
              <div className="text-xs text-muted mt-[3px] tabular-nums">
                {activeRun.employee_count} Staff · Gross <strong>{formatINR(activeRun.total_gross)}</strong> · Deductions <strong>{formatINR(activeRun.total_deductions)}</strong> · Net Payout <strong className="text-teal-700 dark:text-teal-300">{formatINR(activeRun.total_net_pay)}</strong>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap w-full md:w-auto min-w-0">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter employee..."
                className={`${INPUT_CLS} w-full sm:w-[170px] min-w-0 max-w-full`}
              />
              {canManage && activeRun.status === 'DRAFT' && (
                <button
                  type="button"
                  disabled={transitioning}
                  onClick={() => handleStatusChange('REVIEWED')}
                  className="px-3 py-[7px] rounded-lg border border-solid border-blue-500/40 bg-blue-500/12 hover:bg-blue-500/20 text-blue-700 dark:text-blue-300 text-xs font-bold cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                >
                  Mark Reviewed
                </button>
              )}
              {canManage && ['DRAFT', 'REVIEWED'].includes(activeRun.status) && (
                <button
                  type="button"
                  disabled={transitioning}
                  onClick={() => handleStatusChange('LOCKED')}
                  className="inline-flex items-center gap-[5px] px-[13px] py-[7px] rounded-lg border-0 bg-amber-600 hover:bg-amber-700 dark:bg-amber-600 dark:hover:bg-amber-500 text-white text-xs font-bold cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                >
                  <Lock size={13} /> Lock & Freeze Payslips
                </button>
              )}
              {canManage && activeRun.status === 'LOCKED' && (
                <>
                  <input
                    type="text"
                    value={utrBatch}
                    onChange={(e) => setUtrBatch(e.target.value)}
                    placeholder="Bank Batch UTR Ref..."
                    className={`${INPUT_CLS} w-full sm:w-[165px] min-w-0 max-w-full tabular-nums`}
                  />
                  <button
                    type="button"
                    disabled={transitioning}
                    onClick={() => handleStatusChange('DISBURSED')}
                    className="inline-flex items-center gap-[5px] px-[13px] py-[7px] rounded-lg border-0 bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                  >
                    <CheckCircle2 size={13} /> Mark Disbursed
                  </button>
                  <button
                    type="button"
                    disabled={transitioning}
                    onClick={() => handleStatusChange('REVIEWED')}
                    className="inline-flex items-center gap-[5px] px-[11px] py-[7px] rounded-lg border border-solid border-line-strong bg-transparent hover:bg-surface-subtle text-ink text-xs font-semibold cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                  >
                    <Unlock size={13} /> Unlock
                  </button>
                </>
              )}
            </div>
          </div>

          {loadingRun ? (
            <div className="p-6 text-center text-muted text-[13px]">Loading payroll run rows...</div>
          ) : (
            <div className="overflow-x-auto min-w-0">
              <MobileTableView id="Payroll/RunWizard-1" hideToggle={false}>
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-0 border-b-2 border-solid border-line text-left text-muted">
                    <th className="p-2">Employee</th>
                    <th className="p-2 text-center">Paid / LOP</th>
                    <th className="p-2 text-right">Fixed CTC</th>
                    <th className="p-2 text-right">Gross Earned</th>
                    <th className="p-2 text-right">PF / ESI</th>
                    <th className="p-2 text-right">PT / TDS</th>
                    <th className="p-2 text-right">Loan / Other</th>
                    <th className="p-2 text-right">Net Pay</th>
                    <th className="p-2 text-center">Status</th>
                    <th className="p-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredItems.map((it) => (
                    <tr
                      key={it.id}
                      className={`border-0 border-b border-solid border-line ${it.is_on_hold ? 'bg-rose-500/10' : 'bg-transparent hover:bg-surface-subtle/60'}`}
                    >
                      <td className="p-2">
                        <div className="font-bold text-ink">{it.emp_name}</div>
                        <div className="text-[10px] text-muted tabular-nums">
                          {it.emp_code || '—'} · {it.department}
                        </div>
                      </td>
                      <td className="p-2 text-center tabular-nums">
                        <strong className="text-teal-700 dark:text-teal-300">{Number(it.payable_days || 0)}</strong> / <span className={Number(it.lop_days || 0) > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-muted'}>{Number(it.lop_days || 0)}</span>
                        <div className="text-[10px] text-muted">P:{it.present_days} H:{it.half_days} L:{it.paid_leaves}</div>
                      </td>
                      <td className="p-2 text-right tabular-nums">{formatINR(it.fixed_monthly_gross)}</td>
                      <td className="p-2 text-right font-bold tabular-nums">{formatINR(it.gross_earnings)}</td>
                      <td className="p-2 text-right text-[11px] tabular-nums">
                        {formatINR(it.pf_employee)} / {formatINR(it.esi_employee)}
                      </td>
                      <td className="p-2 text-right text-[11px] tabular-nums">
                        {formatINR(it.professional_tax)} / {formatINR(it.tds_amount)}
                      </td>
                      <td className="p-2 text-right text-[11px] tabular-nums">
                        {formatINR(it.loan_emi_deduction)} / {formatINR(it.other_deductions)}
                      </td>
                      <td className="p-2 text-right font-extrabold text-teal-700 dark:text-teal-300 text-[13px] tabular-nums">
                        {formatINR(it.net_payable)}
                      </td>
                      <td className="p-2 text-center">
                        <span
                          className={`text-[10px] font-bold px-[7px] py-0.5 rounded-full inline-block ${
                            it.is_on_hold
                              ? 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border border-solid border-rose-500/25'
                              : it.payment_status === 'PAID'
                                ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-solid border-emerald-500/25'
                                : 'bg-slate-500/12 text-slate-700 dark:text-slate-300 border border-solid border-slate-500/25'
                          }`}
                        >
                          {it.is_on_hold ? 'HOLD' : it.payment_status}
                        </span>
                      </td>
                      <td className="p-2 text-right whitespace-nowrap">
                        {isEditable && canWrite && (
                          <button
                            type="button"
                            onClick={() => openAdjustModal(it)}
                            title="Adjust Bonus / OT / Penalty / Hold"
                            className="px-2 py-1 rounded-md border border-solid border-line-strong bg-transparent hover:bg-surface-subtle text-ink cursor-pointer mr-[5px] text-[11px] inline-flex items-center justify-center"
                          >
                            <Edit3 size={12} />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenPayslip(it, activeRun)}
                          title="Preview / Print Payslip"
                          className="px-2 py-1 rounded-md border border-solid border-teal-700/60 dark:border-teal-400/60 bg-transparent hover:bg-teal-500/10 text-teal-700 dark:text-teal-300 cursor-pointer text-[11px] inline-flex items-center justify-center"
                        >
                          <Printer size={12} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </MobileTableView>
            </div>
          )}
        </div>
      )}

      {/* Inline Employee Adjustment Modal */}
      {editItem && (
        <div className="fixed inset-0 bg-slate-950/55 z-[1000] flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveAdjustment}
            className="bg-surface text-ink border border-solid border-line rounded-[14px] w-full max-w-[560px] max-h-[90vh] overflow-y-auto p-5 box-border shadow-2xl"
          >
            <div className="flex justify-between items-center mb-3 gap-2">
              <h3 className="m-0 text-[15px] font-extrabold text-ink">Adjustments — {editItem.emp_name}</h3>
              <button
                type="button"
                onClick={() => setEditItem(null)}
                className="bg-transparent border-0 text-muted hover:text-ink cursor-pointer p-1 inline-flex items-center justify-center rounded-md"
              >
                <X size={18} />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mb-3">
              {[
                ['overtime_amount', 'Overtime Pay (₹)'],
                ['bonus_amount', 'Bonus (₹)'],
                ['incentive_amount', 'Sales / Performance Incentive (₹)'],
                ['arrears_amount', 'Arrears (₹)'],
                ['reimbursement_amount', 'Reimbursement (₹)'],
                ['leave_encashment_amount', 'Leave Encashment (₹)'],
                ['gratuity_payout_amount', 'Gratuity Settlement Payout (₹)'],
                ['penalty_deduction', 'Late / Penalty Deduction (₹)'],
                ['other_deductions', 'Other Deduction (₹)'],
              ].map(([k, lbl]) => (
                <div key={k}>
                  <label className="text-[11px] font-semibold block mb-[3px] text-ink">{lbl}</label>
                  <input
                    type="number"
                    min="0"
                    value={editItem[k]}
                    onChange={(e) => setEditItem((p) => ({ ...p, [k]: Number(e.target.value || 0) }))}
                    className={`${INPUT_CLS} w-full tabular-nums`}
                  />
                </div>
              ))}
              <div>
                <label className="text-[11px] font-semibold block mb-[3px] text-ink">Payable Days Override (max {editItem.days_in_month})</label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  max={editItem.days_in_month}
                  value={editItem.payable_days_override}
                  onChange={(e) => setEditItem((p) => ({ ...p, payable_days_override: e.target.value }))}
                  placeholder="Auto from Attendance"
                  className={`${INPUT_CLS} w-full tabular-nums`}
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold block mb-[3px] text-ink">Loan EMI Override (₹)</label>
                <input
                  type="number"
                  min="0"
                  value={editItem.loan_emi_override}
                  onChange={(e) => setEditItem((p) => ({ ...p, loan_emi_override: e.target.value }))}
                  placeholder="Auto EMI"
                  className={`${INPUT_CLS} w-full tabular-nums`}
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold block mb-[3px] text-ink">TDS Override (₹)</label>
                <input
                  type="number"
                  min="0"
                  value={editItem.tds_override}
                  onChange={(e) => setEditItem((p) => ({ ...p, tds_override: e.target.value }))}
                  placeholder="Auto profile TDS"
                  className={`${INPUT_CLS} w-full tabular-nums`}
                />
              </div>
            </div>

            <div className="p-2.5 rounded-lg bg-rose-500/10 border border-solid border-rose-500/25 mb-3.5">
              <label className="inline-flex items-center gap-1.5 text-xs font-bold text-rose-700 dark:text-rose-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editItem.is_on_hold}
                  onChange={(e) => setEditItem((p) => ({ ...p, is_on_hold: e.target.checked }))}
                  className="border-0 cursor-pointer"
                />
                <PauseCircle size={14} /> Hold Salary (Exclude from Bank Payout Sheet)
              </label>
              {editItem.is_on_hold && (
                <input
                  type="text"
                  value={editItem.hold_reason}
                  onChange={(e) => setEditItem((p) => ({ ...p, hold_reason: e.target.value }))}
                  placeholder="Reason for salary hold..."
                  className={`${INPUT_CLS} w-full mt-2`}
                />
              )}
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditItem(null)}
                className="px-3.5 py-[7px] rounded-lg border border-solid border-line-strong bg-transparent hover:bg-surface-subtle text-ink cursor-pointer text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingItem}
                className="inline-flex items-center gap-[5px] px-3.5 py-[7px] rounded-lg border-0 bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs font-bold cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
              >
                <Save size={13} /> {savingItem ? 'Recalculating...' : 'Apply & Recalculate'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
