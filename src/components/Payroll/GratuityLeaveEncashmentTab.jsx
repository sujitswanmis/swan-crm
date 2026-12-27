'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import MobileTableView from '@/components/common/MobileTableView';
import { Award, Palmtree, RefreshCw, AlertTriangle, Plus, XCircle, X } from 'lucide-react';
import {
  MONTH_NAMES,
  computeLeaveEncashmentAmount,
  formatINR,
  formatISTDate,
  getISTTodayISO,
  getISTYearMonth,
  getMonthLabel,
} from '@/lib/payrollCalculations';
import {
  cancelGratuityClaim,
  cancelLeaveEncashment,
  createGratuityClaim,
  createLeaveEncashment,
  getPayrollLeaveAndGratuityOverview,
} from '@/app/actions/payroll';

const inputBaseCls =
  'box-border px-2.5 py-[7px] rounded-lg border border-solid border-line-strong text-xs bg-surface text-ink placeholder:text-muted focus:outline-none focus:border-accent';
const inputCls = `w-full ${inputBaseCls}`;

export default function GratuityLeaveEncashmentTab({
  tenantId,
  branchFilter = 'All',
  canWrite = false,
  canManage = false,
  onReloadPayroll,
  onToast,
}) {
  const istNow = useMemo(() => getISTYearMonth(), []);
  const [year, setYear] = useState(istNow.year);
  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState({
    migration74Pending: false,
    settings: {},
    rows: [],
    encashments: [],
    gratuityClaims: [],
  });
  const [search, setSearch] = useState('');

  const [encashModal, setEncashModal] = useState(null);
  const [gratuityModal, setGratuityModal] = useState(null);
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getPayrollLeaveAndGratuityOverview({
        year,
        branchFilter,
        requestedTenantId: tenantId,
      });
      if (res.success) {
        setOverview(res);
      } else {
        onToast(res.error || 'Could not load Gratuity & Leave Encashment.', 'error');
      }
    } finally {
      setLoading(false);
    }
  }, [year, branchFilter, tenantId, onToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return overview.rows || [];
    return (overview.rows || []).filter(
      (r) =>
        String(r.emp_name || '').toLowerCase().includes(q) ||
        String(r.emp_email || '').toLowerCase().includes(q) ||
        String(r.emp_code || '').toLowerCase().includes(q) ||
        String(r.department || '').toLowerCase().includes(q)
    );
  }, [overview.rows, search]);

  const openEncash = (row) => {
    setEncashModal({
      row,
      leave_type: row.el_available > 0 ? 'EL' : 'CPL',
      encash_days: Math.min(5, row.el_available || row.cpl_available || 1),
      payout_year: istNow.year,
      payout_month: istNow.month,
      amount_override: '',
      remarks: '',
    });
  };

  const openGratuity = (row) => {
    setGratuityModal({
      row,
      exit_or_calc_date: getISTTodayISO(),
      approved_payout: row.gratuity?.computedAmount || 0,
      payout_year: istNow.year,
      payout_month: istNow.month,
      remarks: '',
    });
  };

  const handleSubmitEncash = async (e) => {
    e.preventDefault();
    if (!encashModal) return;
    setSaving(true);
    try {
      const r = encashModal.row;
      const res = await createLeaveEncashment(
        {
          emp_email: r.emp_email,
          user_id: r.user_id,
          emp_code: r.emp_code,
          emp_name: r.emp_name,
          department: r.department,
          branch_name: r.branch_name,
          leave_type: encashModal.leave_type,
          encash_days: Number(encashModal.encash_days || 0),
          available_balance_snapshot: encashModal.leave_type === 'CPL' ? r.cpl_available : r.el_available,
          fixed_monthly_gross: r.fixed_monthly_gross,
          payout_year: Number(encashModal.payout_year),
          payout_month: Number(encashModal.payout_month),
          amount_override: encashModal.amount_override,
          remarks: encashModal.remarks,
        },
        tenantId
      );
      if (res.success) {
        onToast(`Queued Leave Encashment (${formatINR(res.encashment.encash_amount)}) for ${r.emp_name}. Re-sync Payroll Run to include.`, 'success');
        setEncashModal(null);
        await loadData();
        if (onReloadPayroll) await onReloadPayroll();
      } else {
        onToast(res.error || 'Failed to save encashment.', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitGratuity = async (e) => {
    e.preventDefault();
    if (!gratuityModal) return;
    setSaving(true);
    try {
      const r = gratuityModal.row;
      const res = await createGratuityClaim(
        {
          emp_email: r.emp_email,
          user_id: r.user_id,
          emp_code: r.emp_code,
          emp_name: r.emp_name,
          department: r.department,
          branch_name: r.branch_name,
          date_of_joining: r.date_of_joining,
          exit_or_calc_date: gratuityModal.exit_or_calc_date,
          last_basic_da: r.basic_plus_da,
          approved_payout: Number(gratuityModal.approved_payout || 0),
          payout_year: Number(gratuityModal.payout_year),
          payout_month: Number(gratuityModal.payout_month),
          remarks: gratuityModal.remarks,
        },
        tenantId
      );
      if (res.success) {
        onToast(`Queued Gratuity payout (${formatINR(res.claim.approved_payout)}) for ${r.emp_name}.`, 'success');
        setGratuityModal(null);
        await loadData();
        if (onReloadPayroll) await onReloadPayroll();
      } else {
        onToast(res.error || 'Failed to save gratuity payout.', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleCancelEncash = async (id) => {
    const res = await cancelLeaveEncashment(id, tenantId);
    if (res.success) {
      onToast('Leave encashment cancelled.', 'success');
      await loadData();
    } else {
      onToast(res.error || 'Cancel failed.', 'error');
    }
  };

  const handleCancelGratuity = async (id) => {
    const res = await cancelGratuityClaim(id, tenantId);
    if (res.success) {
      onToast('Gratuity payout cancelled.', 'success');
      await loadData();
    } else {
      onToast(res.error || 'Cancel failed.', 'error');
    }
  };

  const encashPreviewAmt = encashModal
    ? computeLeaveEncashmentAmount({
        fixedMonthlyGross: encashModal.row.fixed_monthly_gross,
        basicPlusDa: encashModal.row.basic_plus_da,
        days: Number(encashModal.encash_days || 0),
        formula: overview.settings?.leave_encashment_formula || 'BASIC_DA_26',
      }).amount
    : 0;

  return (
    <div className="flex flex-col gap-4">
      {overview.migration74Pending && (
        <div className="bg-amber-500/12 border border-solid border-amber-500/25 rounded-[10px] p-3 text-amber-800 dark:text-amber-300 text-xs flex items-center gap-2">
          <AlertTriangle size={16} className="shrink-0" />
          <span>Run <code className="font-mono text-[11px]">migrations/74_payroll_gratuity_leave_encashment.sql</code> in Supabase SQL Editor to persist Gratuity claims & Leave Encashments.</span>
        </div>
      )}

      {/* Header & Summary */}
      <div className="bg-surface border border-solid border-line rounded-xl p-3 md:p-3.5 flex justify-between items-center flex-wrap gap-2.5">
        <div className="min-w-0">
          <div className="font-extrabold text-[15px] text-ink">Gratuity Eligibility & Leave Encashment Workbench</div>
          <div className="hidden md:block text-[11px] text-muted mt-0.5">
            Formula: Gratuity = <code className="font-mono">(Basic+DA) × 15/26 × Years</code> (min {overview.settings?.gratuity_min_years ?? 5} yrs) · Leave Encashment = <code className="font-mono">{overview.settings?.leave_encashment_formula || 'BASIC_DA_26'}</code>
          </div>
        </div>
        <div className="flex gap-2 flex-wrap items-center w-full sm:w-auto">
          <select value={year} onChange={(e) => setYear(Number(e.target.value))} className={`${inputBaseCls} w-full sm:w-[95px] min-w-0 tabular-nums`}>
            {[istNow.year - 1, istNow.year, istNow.year + 1].map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search employee..." className={`${inputBaseCls} w-full sm:w-[190px] min-w-0`} />
          <button type="button" onClick={loadData} disabled={loading} className="inline-flex items-center gap-[5px] px-[11px] py-[7px] rounded-lg border border-solid border-line-strong bg-transparent hover:bg-raised text-ink text-xs font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors">
            <RefreshCw size={13} /> Refresh
          </button>
        </div>
      </div>

      {/* Unified Eligibility & Balance Roster */}
      <div className="bg-surface border border-solid border-line rounded-xl p-3 md:p-4">
        {loading ? (
          <div className="p-6 text-center text-muted text-[13px]">Calculating tenure & leave balances...</div>
        ) : (
          <div className="overflow-x-auto">
            <MobileTableView id="Payroll/GratuityLeave-1" hideToggle={false}>
            <table className="w-full border-collapse text-xs text-ink">
              <thead>
                <tr className="border-0 border-b-2 border-solid border-line text-left text-muted">
                  <th className="px-2.5 py-2 font-semibold whitespace-nowrap">Employee / DOJ</th>
                  <th className="px-2.5 py-2 font-semibold whitespace-nowrap">Service & Gratuity Status</th>
                  <th className="px-2.5 py-2 font-semibold text-right whitespace-nowrap">Accrued Gratuity</th>
                  <th className="px-2.5 py-2 font-semibold text-center whitespace-nowrap">EL / CPL Balance</th>
                  <th className="px-2.5 py-2 font-semibold text-right whitespace-nowrap">Daily Encash Rate</th>
                  <th className="px-2.5 py-2 font-semibold text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((r) => (
                  <tr key={r.emp_email} className="border-0 border-b border-solid border-line hover:bg-raised/60 transition-colors">
                    <td className="px-2.5 py-[9px]">
                      <div className="font-bold text-ink">{r.emp_name}</div>
                      <div className="text-[11px] text-muted tabular-nums">
                        DOJ: {formatISTDate(r.date_of_joining)} · {r.department}
                      </div>
                    </td>
                    <td className="px-2.5 py-[9px]">
                      <span
                        className={`inline-block text-[11px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap border border-solid ${
                          r.gratuity?.isEligible
                            ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
                            : 'bg-slate-500/12 text-slate-600 dark:text-slate-300 border-slate-500/25'
                        }`}
                      >
                        {r.gratuity?.statusLabel || '—'}
                      </span>
                    </td>
                    <td
                      className={`px-2.5 py-[9px] text-right font-extrabold tabular-nums whitespace-nowrap ${
                        r.gratuity?.isEligible ? 'text-indigo-600 dark:text-indigo-400' : 'text-muted opacity-70'
                      }`}
                    >
                      {formatINR(r.gratuity?.computedAmount || 0)}
                    </td>
                    <td className="px-2.5 py-[9px] text-center tabular-nums whitespace-nowrap">
                      <strong>{r.el_available}</strong> EL · <strong>{r.cpl_available}</strong> CPL
                      {r.el_encashed_ytd > 0 && <div className="text-[10px] text-teal-700 dark:text-teal-300 font-medium tabular-nums">Encashed YTD: {r.el_encashed_ytd}d</div>}
                    </td>
                    <td className="px-2.5 py-[9px] text-right tabular-nums whitespace-nowrap">{formatINR(r.daily_encash_rate)}/day</td>
                    <td className="px-2.5 py-[9px] text-right whitespace-nowrap">
                      {canWrite && (
                        <button type="button" onClick={() => openEncash(r)} className="inline-flex items-center gap-1 px-[9px] py-1 rounded-md border border-solid border-teal-700/40 dark:border-teal-400/40 bg-teal-500/12 hover:bg-teal-500/20 text-teal-700 dark:text-teal-300 text-[11px] font-bold cursor-pointer mr-[5px] transition-colors">
                          <Palmtree size={11} /> Encash Leave
                        </button>
                      )}
                      {canManage && (
                        <button type="button" onClick={() => openGratuity(r)} className="inline-flex items-center gap-1 px-[9px] py-1 rounded-md border border-solid border-indigo-600/40 dark:border-indigo-400/40 bg-indigo-500/12 hover:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 text-[11px] font-bold cursor-pointer transition-colors">
                          <Award size={11} /> Settle Gratuity
                        </button>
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

      {/* Queued / Settled Ledgers */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-4">
        <div className="bg-surface border border-solid border-line rounded-xl p-3 md:p-4 min-w-0">
          <h3 className="m-0 mb-2.5 text-sm font-bold text-ink">Leave Encashment Queue ({overview.encashments?.length || 0})</h3>
          {(overview.encashments || []).length === 0 ? (
            <div className="text-xs text-muted">No leave encashments queued yet.</div>
          ) : (
            <div className="flex flex-col gap-2 max-h-[260px] overflow-y-auto">
              {overview.encashments.map((ec) => (
                <div key={ec.id} className="flex justify-between items-center gap-2 border-0 border-b border-dashed border-line pb-1.5 text-xs text-ink">
                  <div className="min-w-0">
                    <strong>{ec.emp_name}</strong> · <span className="tabular-nums">{ec.encash_days}d</span> {ec.leave_type} (<span className="tabular-nums">{getMonthLabel(ec.payout_year, ec.payout_month)}</span>)
                    <div className="text-[10px] text-muted tabular-nums">{ec.status} · {formatINR(ec.encash_amount)}</div>
                  </div>
                  {canWrite && ec.status === 'APPROVED' && (
                    <button type="button" onClick={() => handleCancelEncash(ec.id)} title="Cancel" className="bg-transparent border-0 p-1 rounded text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 cursor-pointer shrink-0 transition-colors"><XCircle size={15} /></button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-surface border border-solid border-line rounded-xl p-3 md:p-4 min-w-0">
          <h3 className="m-0 mb-2.5 text-sm font-bold text-ink">Gratuity Settlement Queue ({overview.gratuityClaims?.length || 0})</h3>
          {(overview.gratuityClaims || []).length === 0 ? (
            <div className="text-xs text-muted">No gratuity payouts queued yet.</div>
          ) : (
            <div className="flex flex-col gap-2 max-h-[260px] overflow-y-auto">
              {overview.gratuityClaims.map((gc) => (
                <div key={gc.id} className="flex justify-between items-center gap-2 border-0 border-b border-dashed border-line pb-1.5 text-xs text-ink">
                  <div className="min-w-0">
                    <strong>{gc.emp_name}</strong> · <span className="tabular-nums">{gc.completed_years} yrs</span> (<span className="tabular-nums">{getMonthLabel(gc.payout_year, gc.payout_month)}</span>)
                    <div className="text-[10px] text-muted tabular-nums">{gc.status} · {formatINR(gc.approved_payout)}</div>
                  </div>
                  {canManage && gc.status === 'APPROVED' && (
                    <button type="button" onClick={() => handleCancelGratuity(gc.id)} title="Cancel" className="bg-transparent border-0 p-1 rounded text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 cursor-pointer shrink-0 transition-colors"><XCircle size={15} /></button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Leave Encashment Modal */}
      {encashModal && (
        <div className="fixed inset-0 bg-slate-900/55 backdrop-blur-[1px] z-[1000] flex items-center justify-center p-4">
          <form onSubmit={handleSubmitEncash} className="bg-surface text-ink border border-solid border-line rounded-[14px] w-full max-w-[440px] max-h-[90vh] overflow-y-auto p-5 shadow-modal">
            <div className="flex justify-between items-center gap-2 mb-3">
              <h3 className="m-0 text-[15px] font-extrabold text-ink min-w-0">Leave Encashment — {encashModal.row.emp_name}</h3>
              <button type="button" onClick={() => setEncashModal(null)} className="bg-transparent border-0 p-1 rounded text-muted hover:text-ink hover:bg-raised cursor-pointer shrink-0 transition-colors"><X size={18} /></button>
            </div>
            <div className="text-[11px] text-muted mb-2.5 tabular-nums">
              Available: <strong>{encashModal.row.el_available} EL</strong> · <strong>{encashModal.row.cpl_available} CPL</strong> · Rate: {formatINR(encashModal.row.daily_encash_rate)}/day
            </div>
            <div className="flex flex-col gap-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-bold text-ink mb-1">Leave Type</label>
                  <select value={encashModal.leave_type} onChange={(e) => setEncashModal((p) => ({ ...p, leave_type: e.target.value }))} className={inputCls}>
                    <option value="EL">Earned Leave (EL)</option>
                    <option value="CPL">Comp-Off (CPL)</option>
                    <option value="OTHER">Other Paid Leave</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-ink mb-1">Days to Encash</label>
                  <input required type="number" step="0.5" min="0.5" value={encashModal.encash_days} onChange={(e) => setEncashModal((p) => ({ ...p, encash_days: e.target.value }))} className={`${inputCls} tabular-nums`} />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-bold text-ink mb-1">Payroll Payout Month</label>
                  <select value={encashModal.payout_month} onChange={(e) => setEncashModal((p) => ({ ...p, payout_month: Number(e.target.value) }))} className={inputCls}>
                    {MONTH_NAMES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-ink mb-1">Payroll Payout Year</label>
                  <input type="number" value={encashModal.payout_year} onChange={(e) => setEncashModal((p) => ({ ...p, payout_year: Number(e.target.value) }))} className={`${inputCls} tabular-nums`} />
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-teal-500/12 border border-solid border-teal-500/25 text-teal-700 dark:text-teal-300 text-xs font-bold tabular-nums">
                Calculated Payout: {formatINR(encashPreviewAmt)}
              </div>
              <div>
                <label className="block text-[11px] font-bold text-ink mb-1">Custom Amount Override (₹, optional)</label>
                <input type="number" min="0" value={encashModal.amount_override} onChange={(e) => setEncashModal((p) => ({ ...p, amount_override: e.target.value }))} placeholder="Leave blank for auto" className={`${inputCls} tabular-nums`} />
              </div>
              <input value={encashModal.remarks} onChange={(e) => setEncashModal((p) => ({ ...p, remarks: e.target.value }))} placeholder="Remarks (e.g. Annual EL encashment)" className={inputCls} />
              <div className="flex justify-end gap-2 flex-wrap pt-1">
                <button type="button" onClick={() => setEncashModal(null)} className="px-3 py-[7px] rounded-lg border border-solid border-line-strong bg-transparent hover:bg-raised text-ink cursor-pointer text-xs font-medium transition-colors">Cancel</button>
                <button type="submit" disabled={saving} className="inline-flex items-center gap-[5px] px-3.5 py-[7px] rounded-lg border-0 bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors">
                  <Plus size={13} /> {saving ? 'Queuing...' : 'Queue for Payroll'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Gratuity Settlement Modal */}
      {gratuityModal && (
        <div className="fixed inset-0 bg-slate-900/55 backdrop-blur-[1px] z-[1000] flex items-center justify-center p-4">
          <form onSubmit={handleSubmitGratuity} className="bg-surface text-ink border border-solid border-line rounded-[14px] w-full max-w-[440px] max-h-[90vh] overflow-y-auto p-5 shadow-modal">
            <div className="flex justify-between items-center gap-2 mb-3">
              <h3 className="m-0 text-[15px] font-extrabold text-ink min-w-0">Gratuity Settlement — {gratuityModal.row.emp_name}</h3>
              <button type="button" onClick={() => setGratuityModal(null)} className="bg-transparent border-0 p-1 rounded text-muted hover:text-ink hover:bg-raised cursor-pointer shrink-0 transition-colors"><X size={18} /></button>
            </div>
            <div className="text-[11px] text-muted mb-2.5 tabular-nums">
              DOJ: <strong>{formatISTDate(gratuityModal.row.date_of_joining)}</strong> · {gratuityModal.row.gratuity?.statusLabel} · Basic+DA: {formatINR(gratuityModal.row.basic_plus_da)}
            </div>
            <div className="flex flex-col gap-2.5">
              <div>
                <label className="block text-[11px] font-bold text-ink mb-1">Approved Gratuity Payout (₹) *</label>
                <input required type="number" min="1" value={gratuityModal.approved_payout} onChange={(e) => setGratuityModal((p) => ({ ...p, approved_payout: e.target.value }))} className={`${inputCls} tabular-nums`} />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-bold text-ink mb-1">Payroll Payout Month</label>
                  <select value={gratuityModal.payout_month} onChange={(e) => setGratuityModal((p) => ({ ...p, payout_month: Number(e.target.value) }))} className={inputCls}>
                    {MONTH_NAMES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-ink mb-1">Payroll Payout Year</label>
                  <input type="number" value={gratuityModal.payout_year} onChange={(e) => setGratuityModal((p) => ({ ...p, payout_year: Number(e.target.value) }))} className={`${inputCls} tabular-nums`} />
                </div>
              </div>
              <input value={gratuityModal.remarks} onChange={(e) => setGratuityModal((p) => ({ ...p, remarks: e.target.value }))} placeholder="F&F / Settlement remarks" className={inputCls} />
              <div className="flex justify-end gap-2 flex-wrap pt-1">
                <button type="button" onClick={() => setGratuityModal(null)} className="px-3 py-[7px] rounded-lg border border-solid border-line-strong bg-transparent hover:bg-raised text-ink cursor-pointer text-xs font-medium transition-colors">Cancel</button>
                <button type="submit" disabled={saving} className="inline-flex items-center gap-[5px] px-3.5 py-[7px] rounded-lg border-0 bg-indigo-600 hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-400 text-white text-xs font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors">
                  <Award size={13} /> {saving ? 'Queuing...' : 'Queue Gratuity Payout'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
