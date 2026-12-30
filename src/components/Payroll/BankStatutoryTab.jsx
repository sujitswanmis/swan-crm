'use client';

import React, { useState, useEffect, useMemo } from 'react';
import MobileTableView from '@/components/common/MobileTableView';
import { Landmark, FileSpreadsheet, Download, Building2, ShieldCheck, Activity, Receipt } from 'lucide-react';
import { ExecutiveKpiCard } from '@/components/common/ExecutiveKpiCard';
import { formatINR, getMonthLabel } from '@/lib/payrollCalculations';
import { getPayrollRunDetails } from '@/app/actions/payroll';
import { exportBankPayoutExcel, exportStatutoryRegisterExcel } from './PayrollExcelExport';

const inputBaseCls =
  'box-border px-2.5 py-[7px] rounded-lg border border-solid border-line-strong text-[13px] bg-surface text-ink placeholder:text-muted focus:outline-none focus:border-accent';

export default function BankStatutoryTab({ tenantId, runs = [], settings = {}, onToast }) {
  const [selectedRunId, setSelectedRunId] = useState(runs[0]?.id || '');
  const [runDetail, setRunDetail] = useState(null);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const target = selectedRunId || runs[0]?.id;
    if (!target) return;
    if (target !== selectedRunId) setSelectedRunId(target);

    let cancelled = false;
    setLoading(true);
    getPayrollRunDetails(target, tenantId)
      .then((res) => {
        if (!cancelled && res.success) {
          setRunDetail(res.run);
          setItems(res.items || []);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [selectedRunId, runs, tenantId]);

  const summary = useMemo(() => {
    let pfEe = 0, pfEr = 0, esiEe = 0, esiEr = 0, pt = 0, tds = 0, bankNet = 0, holdCount = 0;
    const deptMap = new Map();
    for (const it of items) {
      pfEe += Number(it.pf_employee || 0);
      pfEr += Number(it.pf_employer || 0);
      esiEe += Number(it.esi_employee || 0);
      esiEr += Number(it.esi_employer || 0);
      pt += Number(it.professional_tax || 0);
      tds += Number(it.tds_amount || 0);
      if (it.is_on_hold) holdCount += 1;
      else bankNet += Number(it.net_payable || 0);

      const d = it.department || 'General';
      const cur = deptMap.get(d) || { dept: d, count: 0, gross: 0, erStat: 0, net: 0 };
      cur.count += 1;
      cur.gross += Number(it.gross_earnings || 0);
      cur.erStat += Number(it.pf_employer || 0) + Number(it.esi_employer || 0);
      cur.net += Number(it.net_payable || 0);
      deptMap.set(d, cur);
    }
    return { pfEe, pfEr, esiEe, esiEr, pt, tds, bankNet, holdCount, depts: Array.from(deptMap.values()) };
  }, [items]);

  const handleExportBank = async () => {
    if (!runDetail) return;
    await exportBankPayoutExcel(runDetail, items, settings);
    onToast('Downloaded Bank NEFT/IMPS Payout Excel.', 'success');
  };

  const handleExportStatutory = async () => {
    if (!runDetail) return;
    await exportStatutoryRegisterExcel(runDetail, items, settings);
    onToast('Downloaded 5-Sheet Payroll & Statutory Excel Pack.', 'success');
  };

  return (
    <div className="flex flex-col gap-3.5">
      <div className="bg-surface border border-solid border-line rounded-xl p-2.5 md:p-3.5 flex justify-between items-center flex-wrap gap-2.5">
        <div className="flex items-center gap-2.5 flex-wrap w-full sm:w-auto">
          <Landmark size={18} className="shrink-0 text-teal-700 dark:text-teal-400" />
          <span className="font-bold text-sm text-ink">Select Payroll Run:</span>
          <select value={selectedRunId} onChange={(e) => setSelectedRunId(e.target.value)} className={`${inputBaseCls} w-full sm:w-auto min-w-0 sm:min-w-[230px]`}>
            {runs.length === 0 && <option value="">No runs available</option>}
            {runs.map((r) => (
              <option key={r.id} value={r.id}>
                {r.run_code} · {getMonthLabel(r.year, r.month)} ({r.status})
              </option>
            ))}
          </select>
        </div>

        <div className="flex gap-2 flex-wrap w-full sm:w-auto">
          <button
            type="button"
            disabled={!runDetail || loading}
            onClick={handleExportBank}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border-0 bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            <Download size={14} /> Bank NEFT/IMPS Excel
          </button>
          <button
            type="button"
            disabled={!runDetail || loading}
            onClick={handleExportStatutory}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-solid border-indigo-600/45 dark:border-indigo-400/45 bg-indigo-500/12 hover:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 text-xs font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            <FileSpreadsheet size={14} /> Full Statutory Pack (PF / ESI / PT / TDS)
          </button>
        </div>
      </div>

      {/* Statutory Challan Summary Cards */}
      <div className="grid grid-cols-2 gap-2 md:gap-3 lg:grid-cols-4">
        <ExecutiveKpiCard
          label="BANK PAYOUT READY"
          value={formatINR(summary.bankNet)}
          sub={`${items.length - summary.holdCount} Payable · ${summary.holdCount} On Hold`}
          icon={Landmark}
          tone="teal"
        />

        <ExecutiveKpiCard
          label="TOTAL EPF CHALLAN"
          value={formatINR(summary.pfEe + summary.pfEr)}
          sub={`EE: ${formatINR(summary.pfEe)} · ER: ${formatINR(summary.pfEr)}`}
          icon={ShieldCheck}
          tone="indigo"
        />

        <ExecutiveKpiCard
          label="TOTAL ESIC CHALLAN"
          value={formatINR(summary.esiEe + summary.esiEr)}
          sub={`EE: ${formatINR(summary.esiEe)} · ER: ${formatINR(summary.esiEr)}`}
          icon={Activity}
          tone="sky"
        />

        <ExecutiveKpiCard
          label="PT & TDS LIABILITY"
          value={formatINR(summary.pt + summary.tds)}
          sub={`PT: ${formatINR(summary.pt)} · TDS: ${formatINR(summary.tds)}`}
          icon={Receipt}
          tone="amber"
        />
      </div>

      {/* Department Cost Center Table */}
      <div className="bg-surface border border-solid border-line rounded-xl p-3 md:p-4">
        <div className="flex items-center gap-2 mb-3">
          <Building2 size={16} className="shrink-0 text-muted" />
          <h3 className="m-0 text-[15px] font-bold text-ink">Department Cost Center Summary</h3>
        </div>
        {summary.depts.length === 0 ? (
          <div className="text-[13px] text-muted p-4">
            Select a payroll run to view department-wise cost breakdown.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <MobileTableView id="Payroll/BankStatutory-1" hideToggle={false}>
            <table className="w-full border-collapse text-xs text-ink">
              <thead>
                <tr className="border-0 border-b-2 border-solid border-line text-left text-muted">
                  <th className="px-2.5 py-2 font-semibold whitespace-nowrap">Department</th>
                  <th className="px-2.5 py-2 font-semibold text-center whitespace-nowrap">Employees</th>
                  <th className="px-2.5 py-2 font-semibold text-right whitespace-nowrap">Gross Earned</th>
                  <th className="px-2.5 py-2 font-semibold text-right whitespace-nowrap">Employer PF + ESI</th>
                  <th className="px-2.5 py-2 font-semibold text-right whitespace-nowrap">Total CTC Outflow</th>
                  <th className="px-2.5 py-2 font-semibold text-right whitespace-nowrap">Net Bank Payout</th>
                </tr>
              </thead>
              <tbody>
                {summary.depts.map((d) => (
                  <tr key={d.dept} className="border-0 border-b border-solid border-line hover:bg-raised/60 transition-colors">
                    <td className="px-2.5 py-2 font-bold text-ink">{d.dept}</td>
                    <td className="px-2.5 py-2 text-center tabular-nums">{d.count}</td>
                    <td className="px-2.5 py-2 text-right tabular-nums whitespace-nowrap">{formatINR(d.gross)}</td>
                    <td className="px-2.5 py-2 text-right tabular-nums whitespace-nowrap">{formatINR(d.erStat)}</td>
                    <td className="px-2.5 py-2 text-right font-bold tabular-nums whitespace-nowrap">{formatINR(d.gross + d.erStat)}</td>
                    <td className="px-2.5 py-2 text-right font-extrabold text-teal-700 dark:text-teal-300 tabular-nums whitespace-nowrap">{formatINR(d.net)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </MobileTableView>
          </div>
        )}
      </div>
    </div>
  );
}
