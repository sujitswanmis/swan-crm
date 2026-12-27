'use client';

import React, { useMemo } from 'react';
import {
  IndianRupee,
  Users,
  Wallet,
  ShieldCheck,
  AlertTriangle,
  PlayCircle,
  FileSpreadsheet,
  Lock,
  CheckCircle2,
  Clock,
} from 'lucide-react';
import { formatINR, formatISTDate, getMonthLabel } from '@/lib/payrollCalculations';

const STATUS_CHIP_CLASSES = {
  DRAFT: 'bg-slate-500/12 text-slate-700 dark:text-slate-300 border border-solid border-slate-500/25',
  REVIEWED: 'bg-blue-500/12 text-blue-700 dark:text-blue-300 border border-solid border-blue-500/25',
  LOCKED: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-solid border-amber-500/25',
  DISBURSED: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-solid border-emerald-500/25',
};

const statusChipClass = (status) =>
  `inline-flex items-center gap-1 rounded-full px-[9px] py-[3px] text-[11px] font-bold ${
    STATUS_CHIP_CLASSES[status] || STATUS_CHIP_CLASSES.DRAFT
  }`;

export default function PayrollDashboardTab({
  runs = [],
  profiles = [],
  employees = [],
  loans = [],
  auditLogs = [],
  onGoTab,
  onSelectRun,
}) {
  const latestRun = runs[0] || null;
  const activeLoans = useMemo(() => loans.filter((l) => l.status === 'ACTIVE'), [loans]);
  const totalLoanOutstanding = useMemo(
    () => activeLoans.reduce((s, l) => s + Number(l.remaining_balance || 0), 0),
    [activeLoans]
  );

  const configuredCount = profiles.filter((p) => Number(p.monthly_gross || 0) > 0).length;
  const missingBankCount = profiles.filter((p) => !p.bank_account_number).length;
  const unconfiguredEmps = Math.max(0, employees.length - configuredCount);

  const trendRuns = useMemo(() => [...runs].slice(0, 6).reverse(), [runs]);
  const maxTrendNet = useMemo(
    () => Math.max(1, ...trendRuns.map((r) => Number(r.total_net_pay || 0))),
    [trendRuns]
  );

  return (
    <div className="flex flex-col gap-4">
      {/* KPI Cards */}
      <div className="lux-stagger grid grid-cols-2 md:grid-cols-[repeat(auto-fit,minmax(215px,1fr))] gap-2 md:gap-3">
        <div className="min-w-0 rounded-xl border border-solid border-line bg-surface p-2.5 md:p-4">
          <div className="mb-1.5 md:mb-2 flex items-center justify-between gap-2">
            <span className="text-[11px] md:text-xs leading-tight font-semibold text-muted">Latest Net Payout</span>
            <IndianRupee size={18} className="shrink-0 text-teal-700 dark:text-teal-400" />
          </div>
          <div className="text-[17px] md:text-[22px] leading-tight font-extrabold tabular-nums text-ink">
            {formatINR(latestRun?.total_net_pay || 0)}
          </div>
          <div className="mt-1 text-[11px] tabular-nums text-muted">
            {latestRun ? `${getMonthLabel(latestRun.year, latestRun.month)} · ${latestRun.status}` : 'No payroll run generated yet'}
          </div>
        </div>

        <div className="min-w-0 rounded-xl border border-solid border-line bg-surface p-2.5 md:p-4">
          <div className="mb-1.5 md:mb-2 flex items-center justify-between gap-2">
            <span className="text-[11px] md:text-xs leading-tight font-semibold text-muted">Gross & Employer Statutory</span>
            <ShieldCheck size={18} className="shrink-0 text-indigo-600 dark:text-indigo-400" />
          </div>
          <div className="text-[17px] md:text-[22px] leading-tight font-extrabold tabular-nums text-ink">
            {formatINR(Number(latestRun?.total_gross || 0) + Number(latestRun?.total_employer_statutory || 0))}
          </div>
          <div className="mt-1 text-[11px] tabular-nums text-muted">
            Gross {formatINR(latestRun?.total_gross || 0)} + ER PF/ESI {formatINR(latestRun?.total_employer_statutory || 0)}
          </div>
        </div>

        <div className="min-w-0 rounded-xl border border-solid border-line bg-surface p-2.5 md:p-4">
          <div className="mb-1.5 md:mb-2 flex items-center justify-between gap-2">
            <span className="text-[11px] md:text-xs leading-tight font-semibold text-muted">CTC Configured Staff</span>
            <Users size={18} className="shrink-0 text-blue-600 dark:text-blue-400" />
          </div>
          <div className="text-[17px] md:text-[22px] leading-tight font-extrabold tabular-nums text-ink">
            {configuredCount} / {Math.max(employees.length, profiles.length)}
          </div>
          <div className={`mt-1 text-[11px] tabular-nums ${unconfiguredEmps > 0 ? 'text-amber-700 dark:text-amber-300' : 'text-emerald-700 dark:text-emerald-300'}`}>
            {unconfiguredEmps > 0 ? `${unconfiguredEmps} employees need CTC setup` : 'All active staff CTC ready'}
          </div>
        </div>

        <div className="min-w-0 rounded-xl border border-solid border-line bg-surface p-2.5 md:p-4">
          <div className="mb-1.5 md:mb-2 flex items-center justify-between gap-2">
            <span className="text-[11px] md:text-xs leading-tight font-semibold text-muted">Active Staff Advances / Loans</span>
            <Wallet size={18} className="shrink-0 text-amber-600 dark:text-amber-400" />
          </div>
          <div className="text-[17px] md:text-[22px] leading-tight font-extrabold tabular-nums text-ink">
            {formatINR(totalLoanOutstanding)}
          </div>
          <div className="mt-1 text-[11px] tabular-nums text-muted">
            {activeLoans.length} active EMI plans auto-linked
          </div>
        </div>
      </div>

      {/* Action / Readiness Alerts */}
      {(unconfiguredEmps > 0 || missingBankCount > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-solid border-amber-500/30 bg-amber-500/12 px-3.5 py-2.5 text-[13px] text-amber-800 dark:text-amber-300">
          <div className="flex min-w-0 items-center gap-2">
            <AlertTriangle size={16} className="shrink-0" />
            <span>
              <strong>Payroll Readiness:</strong>{' '}
              {unconfiguredEmps > 0 ? `${unconfiguredEmps} active staff have ₹0 CTC configured. ` : ''}
              {missingBankCount > 0 ? `${missingBankCount} profiles are missing Bank A/C for NEFT export.` : ''}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onGoTab('structures')}
            className="shrink-0 cursor-pointer rounded-lg border border-solid border-amber-600/60 bg-surface px-3 py-1.5 text-xs font-bold text-amber-800 transition-colors hover:bg-amber-500/15 dark:border-amber-400/50 dark:text-amber-300"
          >
            Configure CTC & Bank
          </button>
        </div>
      )}

      {/* Quick Actions + Trend Grid */}
      <div className="grid grid-cols-1 md:grid-cols-[repeat(auto-fit,minmax(320px,1fr))] gap-3 md:gap-4">
        {/* Recent Runs */}
        <div className="min-w-0 rounded-xl border border-solid border-line bg-surface p-3 md:p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="m-0 text-[15px] font-bold text-ink">Recent Monthly Payroll Runs</h3>
            <button
              type="button"
              onClick={() => onGoTab('run_payroll')}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border-0 bg-teal-700 px-3 py-1.5 text-xs font-bold text-white transition-colors hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
            >
              <PlayCircle size={14} /> Run Monthly Payroll
            </button>
          </div>

          {runs.length === 0 ? (
            <div className="p-6 text-center text-[13px] text-muted">
              No payroll runs yet. Click <strong>Run Monthly Payroll</strong> to pull Smart Attendance and calculate salaries automatically.
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {runs.slice(0, 6).map((r) => (
                <div
                  key={r.id}
                  onClick={() => onSelectRun(r)}
                  className="flex cursor-pointer flex-wrap items-center justify-between gap-2.5 rounded-[10px] border border-solid border-line px-3 py-2.5 transition-colors hover:bg-raised/60"
                >
                  <div className="min-w-0">
                    <div className="text-[13px] font-bold text-ink">
                      {getMonthLabel(r.year, r.month)}{' '}
                      <span className="text-[11px] font-medium text-muted">
                        ({r.run_code} · {r.branch_name})
                      </span>
                    </div>
                    <div className="mt-0.5 text-[11px] tabular-nums text-muted">
                      {r.employee_count} Employees · Gross {formatINR(r.total_gross)} · Ded {formatINR(r.total_deductions)}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="text-sm font-extrabold tabular-nums text-teal-700 dark:text-teal-400">{formatINR(r.total_net_pay)}</div>
                    <div className="mt-[3px]">
                      <span className={statusChipClass(r.status)}>
                        {r.status === 'LOCKED' && <Lock size={10} />}
                        {r.status === 'DISBURSED' && <CheckCircle2 size={10} />}
                        {r.status}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Month-on-Month Trend & Quick Links */}
        <div className="flex min-w-0 flex-col gap-3 md:gap-4">
          <div className="min-w-0 rounded-xl border border-solid border-line bg-surface p-3 md:p-4">
            <h3 className="m-0 mb-3 text-[15px] font-bold text-ink">
              Payroll Payout Trend (Last 6 Runs)
            </h3>
            {trendRuns.length === 0 ? (
              <div className="py-4 text-xs text-muted">
                Trend chart will populate automatically after your first payroll run.
              </div>
            ) : (
              <div className="flex h-[130px] items-end gap-2.5 overflow-x-auto pt-2.5">
                {trendRuns.map((r) => {
                  const pct = Math.max(12, Math.round((Number(r.total_net_pay || 0) / maxTrendNet) * 100));
                  return (
                    <div key={r.id} className="flex h-full min-w-[52px] flex-1 flex-col items-center justify-end gap-1.5">
                      <div className="whitespace-nowrap text-[10px] font-bold tabular-nums text-muted">
                        {formatINR(r.total_net_pay)}
                      </div>
                      <div
                        className={`w-full max-w-[42px] rounded-b-[2px] rounded-t-[6px] transition-[height] duration-500 ease-out ${
                          r.status === 'DISBURSED' ? 'bg-teal-700 dark:bg-teal-500' : 'bg-blue-500 dark:bg-blue-400'
                        }`}
                        style={{ height: `${pct}%` }}
                      />
                      <div className="whitespace-nowrap text-[10px] tabular-nums text-muted">
                        {String(r.month).padStart(2, '0')}/{String(r.year).slice(-2)}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="min-w-0 rounded-xl border border-solid border-line bg-surface p-3 md:p-4">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <h3 className="m-0 text-sm font-bold text-ink">Recent Payroll Activity</h3>
              <button
                type="button"
                onClick={() => onGoTab('bank_statutory')}
                className="inline-flex shrink-0 cursor-pointer items-center gap-[5px] rounded-[7px] border border-solid border-line-strong bg-transparent px-[9px] py-1 text-[11px] font-semibold text-ink transition-colors hover:bg-raised"
              >
                <FileSpreadsheet size={12} /> Bank & Statutory
              </button>
            </div>
            {auditLogs.length === 0 ? (
              <div className="text-xs text-muted">No activity recorded yet.</div>
            ) : (
              <div className="flex max-h-[160px] flex-col gap-1.5 overflow-y-auto">
                {auditLogs.slice(0, 8).map((log) => (
                  <div key={log.id} className="border-0 border-b border-dashed border-line pb-1.5 text-xs">
                    <div className="font-semibold text-ink">{log.summary || log.action}</div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[10px] tabular-nums text-muted">
                      <Clock size={10} /> {formatISTDate(log.created_at)} · {log.actor_name}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
