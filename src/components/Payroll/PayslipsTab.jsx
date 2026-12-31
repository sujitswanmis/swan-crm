'use client';

import React, { useState, useEffect, useMemo } from 'react';
import MobileTableView from '@/components/common/MobileTableView';
import UniversalFilterBar, { UFB_SELECT_CLASS } from '@/components/common/UniversalFilterBar';
import { FileText, Printer, CheckCircle2, UserCheck } from 'lucide-react';
import { formatINR, formatISTDate, getMonthLabel } from '@/lib/payrollCalculations';
import { getPayrollRunDetails, markPayslipItemPaid } from '@/app/actions/payroll';
import { crmPrompt } from '@/components/common/GlobalAlertDialog';

const inputBaseCls =
  'box-border px-2.5 py-[7px] rounded-lg border border-solid border-line-strong text-[13px] bg-surface text-ink placeholder:text-muted focus:outline-none focus:border-accent';

export default function PayslipsTab({
  tenantId,
  runs = [],
  myPayslips = [],
  isSelfOnly = false,
  canManage = false,
  onOpenPayslip,
  onToast,
}) {
  const lockedRuns = useMemo(
    () => runs.filter((r) => ['LOCKED', 'DISBURSED'].includes(r.status)),
    [runs]
  );

  const [viewMode, setViewMode] = useState(isSelfOnly ? 'mine' : 'all');
  const [selectedRunId, setSelectedRunId] = useState(lockedRuns[0]?.id || runs[0]?.id || '');
  const [runDetail, setRunDetail] = useState(null);
  const [runItems, setRunItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (isSelfOnly) {
      setViewMode('mine');
      return;
    }
    const target = selectedRunId || lockedRuns[0]?.id || runs[0]?.id;
    if (!target) {
      setRunDetail(null);
      setRunItems([]);
      return;
    }
    if (target !== selectedRunId) setSelectedRunId(target);

    let cancelled = false;
    setLoading(true);
    getPayrollRunDetails(target, tenantId)
      .then((res) => {
        if (cancelled) return;
        if (res.success) {
          setRunDetail(res.run);
          setRunItems(res.items || []);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [selectedRunId, lockedRuns, runs, tenantId, isSelfOnly]);

  const handleMarkPaid = async (item) => {
    const utr = await crmPrompt(`Enter UTR / Payment Reference for ${item.emp_name}:`, item.payment_utr || '');
    if (utr === null) return;
    const res = await markPayslipItemPaid({
      runItemId: item.id,
      paymentUtr: utr,
      releaseHold: item.is_on_hold,
      requestedTenantId: tenantId,
    });
    if (res.success) {
      setRunItems((prev) => prev.map((x) => (x.id === res.item.id ? res.item : x)));
      onToast(`Marked ${item.emp_name} payslip as PAID.`, 'success');
    } else {
      onToast(res.error || 'Failed to mark paid.', 'error');
    }
  };

  const filteredRunItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return runItems;
    return runItems.filter(
      (it) =>
        String(it.emp_name || '').toLowerCase().includes(q) ||
        String(it.emp_code || '').toLowerCase().includes(q) ||
        String(it.payslip_number || '').toLowerCase().includes(q)
    );
  }, [runItems, search]);

  return (
    <div className="flex flex-col gap-3.5">
      {/* Toggle Bar */}
      <div className="bg-surface border border-solid border-line rounded-xl p-2.5 md:p-3.5 flex justify-between items-center flex-wrap gap-2.5">
        <div className="flex gap-2 flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar md:flex-wrap w-full sm:w-auto">
          {!isSelfOnly && (
            <button
              type="button"
              onClick={() => setViewMode('all')}
              className={`shrink-0 inline-flex items-center gap-1.5 px-[13px] py-[7px] rounded-lg border border-solid text-xs font-bold cursor-pointer transition-colors ${
                viewMode === 'all'
                  ? 'border-teal-700/50 dark:border-teal-400/50 bg-teal-500/12 text-teal-700 dark:text-teal-300'
                  : 'border-line-strong bg-transparent hover:bg-raised text-ink'
              }`}
            >
              <FileText size={14} /> Company Payslips
            </button>
          )}
          <button
            type="button"
            onClick={() => setViewMode('mine')}
            className={`shrink-0 inline-flex items-center gap-1.5 px-[13px] py-[7px] rounded-lg border border-solid text-xs font-bold cursor-pointer transition-colors ${
              viewMode === 'mine'
                ? 'border-teal-700/50 dark:border-teal-400/50 bg-teal-500/12 text-teal-700 dark:text-teal-300'
                : 'border-line-strong bg-transparent hover:bg-raised text-ink'
            }`}
          >
            <UserCheck size={14} /> My Payslips ({myPayslips.length})
          </button>
        </div>

        {viewMode === 'all' && !isSelfOnly && (
          <UniversalFilterBar
            variant="embedded"
            className="w-full"
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search employee or slip #..."
            searchAriaLabel="Search payslips"
            filterSheetTitle="Payroll Run Filter"
            filters={
              <select
                aria-label="Payroll run"
                value={selectedRunId}
                onChange={(e) => setSelectedRunId(e.target.value)}
                className={`${UFB_SELECT_CLASS} sm:min-w-[210px]`}
              >
                {runs.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.run_code} · {getMonthLabel(r.year, r.month)} ({r.status})
                  </option>
                ))}
              </select>
            }
          />
        )}
      </div>

      {/* Employee Self-Service View */}
      {viewMode === 'mine' ? (
        <div className="bg-surface border border-solid border-line rounded-xl p-3 md:p-4">
          <h3 className="m-0 mb-3 text-[15px] font-bold text-ink">
            My Salary Payslips (Locked & Paid)
          </h3>
          {myPayslips.length === 0 ? (
            <div className="p-7 text-center text-muted text-[13px]">
              No locked or disbursed payslips available for your account yet.
            </div>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(min(260px,100%),1fr))] gap-3">
              {myPayslips.map((it) => {
                const r = it.payroll_runs || {};
                return (
                  <div key={it.id} className="border border-solid border-line bg-surface rounded-[10px] p-3.5 flex flex-col gap-2 min-w-0">
                    <div className="flex justify-between items-center gap-2">
                      <strong className="text-sm text-ink tabular-nums">{getMonthLabel(r.year, r.month)}</strong>
                      <span
                        className={`text-[10px] font-bold px-[7px] py-0.5 rounded-full whitespace-nowrap border border-solid ${
                          it.payment_status === 'PAID'
                            ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
                            : 'bg-amber-500/12 text-amber-800 dark:text-amber-300 border-amber-500/25'
                        }`}
                      >
                        {it.payment_status}
                      </span>
                    </div>
                    <div className="text-[11px] text-muted tabular-nums">
                      Slip #: {it.payslip_number || r.run_code} · Paid Days: {it.payable_days}/{it.days_in_month}
                    </div>
                    <div className="text-xl font-extrabold text-teal-700 dark:text-teal-300 tabular-nums">{formatINR(it.net_payable)}</div>
                    <div className="text-[11px] text-muted tabular-nums">
                      Gross {formatINR(it.gross_earnings)} · Deductions {formatINR(it.total_deductions)}
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenPayslip(it, r)}
                      className="mt-1 inline-flex items-center justify-center gap-1.5 px-3 py-[7px] rounded-lg border-0 bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs font-bold cursor-pointer transition-colors"
                    >
                      <Printer size={13} /> View / Download PDF
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* HR / Admin All Payslips Table */
        <div className="bg-surface border border-solid border-line rounded-xl p-3 md:p-4">
          {loading ? (
            <div className="p-6 text-center text-muted text-[13px]">Loading payslips...</div>
          ) : filteredRunItems.length === 0 ? (
            <div className="p-6 text-center text-muted text-[13px]">
              No payslips found for the selected run.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <MobileTableView id="Payroll/Payslips-1" hideToggle={false}>
              <table className="w-full border-collapse text-xs text-ink">
                <thead>
                  <tr className="border-0 border-b-2 border-solid border-line text-left text-muted">
                    <th className="px-2.5 py-2 font-semibold whitespace-nowrap">Slip # / Employee</th>
                    <th className="px-2.5 py-2 font-semibold whitespace-nowrap">Dept</th>
                    <th className="px-2.5 py-2 font-semibold text-center whitespace-nowrap">Payable Days</th>
                    <th className="px-2.5 py-2 font-semibold text-right whitespace-nowrap">Gross</th>
                    <th className="px-2.5 py-2 font-semibold text-right whitespace-nowrap">Deductions</th>
                    <th className="px-2.5 py-2 font-semibold text-right whitespace-nowrap">Net Pay</th>
                    <th className="px-2.5 py-2 font-semibold whitespace-nowrap">Payout / UTR</th>
                    <th className="px-2.5 py-2 font-semibold text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRunItems.map((it) => (
                    <tr key={it.id} className="border-0 border-b border-solid border-line hover:bg-raised/60 transition-colors">
                      <td className="px-2.5 py-[9px]">
                        <div className="font-bold text-ink">{it.emp_name}</div>
                        <div className="text-[10px] text-muted tabular-nums">{it.payslip_number || 'DRAFT'} · {it.emp_code || it.emp_email}</div>
                      </td>
                      <td className="px-2.5 py-[9px]">{it.department}</td>
                      <td className="px-2.5 py-[9px] text-center tabular-nums whitespace-nowrap">{it.payable_days} / {it.days_in_month}</td>
                      <td className="px-2.5 py-[9px] text-right tabular-nums whitespace-nowrap">{formatINR(it.gross_earnings)}</td>
                      <td className="px-2.5 py-[9px] text-right text-rose-600 dark:text-rose-400 tabular-nums whitespace-nowrap">{formatINR(it.total_deductions)}</td>
                      <td className="px-2.5 py-[9px] text-right font-extrabold text-teal-700 dark:text-teal-300 tabular-nums whitespace-nowrap">{formatINR(it.net_payable)}</td>
                      <td className="px-2.5 py-[9px] text-[11px]">
                        <span
                          className={`font-bold ${
                            it.payment_status === 'PAID'
                              ? 'text-emerald-700 dark:text-emerald-300'
                              : it.is_on_hold
                                ? 'text-rose-700 dark:text-rose-300'
                                : 'text-muted'
                          }`}
                        >
                          {it.is_on_hold ? 'HOLD' : it.payment_status}
                        </span>
                        {it.payment_utr && <div className="text-[10px] text-muted tabular-nums">{it.payment_utr} · {formatISTDate(it.paid_at)}</div>}
                      </td>
                      <td className="px-2.5 py-[9px] text-right whitespace-nowrap">
                        {canManage && it.payment_status !== 'PAID' && runDetail && ['LOCKED', 'DISBURSED'].includes(runDetail.status) && (
                          <button
                            type="button"
                            onClick={() => handleMarkPaid(it)}
                            className="inline-flex items-center gap-1 px-[9px] py-1 rounded-md border border-solid border-emerald-700/50 dark:border-emerald-400/50 bg-transparent hover:bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold cursor-pointer mr-1.5 transition-colors"
                          >
                            <CheckCircle2 size={12} /> {it.is_on_hold ? 'Release & Pay' : 'Mark Paid'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenPayslip(it, runDetail)}
                          className="inline-flex items-center gap-1 px-[9px] py-1 rounded-md border border-solid border-teal-700 dark:border-teal-600 bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-[11px] font-bold cursor-pointer transition-colors"
                        >
                          <Printer size={12} /> PDF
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
    </div>
  );
}
