'use client';

import React, { useState, useEffect, useMemo } from 'react';
import MobileTableView from '@/components/common/MobileTableView';
import { Landmark, FileSpreadsheet, Download, Building2 } from 'lucide-react';
import { formatINR, getMonthLabel } from '@/lib/payrollCalculations';
import { getPayrollRunDetails } from '@/app/actions/payroll';
import { exportBankPayoutExcel, exportStatutoryRegisterExcel } from './PayrollExcelExport';

const inputStyle = {
  padding: '7px 10px',
  borderRadius: 8,
  border: '1px solid var(--spc-view-border, #cbd5e1)',
  fontSize: 13,
  background: 'var(--spc-view-surface, #fff)',
  color: 'var(--spc-view-ink, #0f172a)',
};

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
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <Landmark size={18} color="#0f766e" />
          <span style={{ fontWeight: 700, fontSize: 14 }}>Select Payroll Run:</span>
          <select value={selectedRunId} onChange={(e) => setSelectedRunId(e.target.value)} style={{ ...inputStyle, minWidth: 230 }}>
            {runs.length === 0 && <option value="">No runs available</option>}
            {runs.map((r) => (
              <option key={r.id} value={r.id}>
                {r.run_code} · {getMonthLabel(r.year, r.month)} ({r.status})
              </option>
            ))}
          </select>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            disabled={!runDetail || loading}
            onClick={handleExportBank}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 8, border: 'none', background: '#0f766e', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
          >
            <Download size={14} /> Bank NEFT/IMPS Excel
          </button>
          <button
            type="button"
            disabled={!runDetail || loading}
            onClick={handleExportStatutory}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 8, border: '1px solid #4f46e5', background: '#eef2ff', color: '#3730a3', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
          >
            <FileSpreadsheet size={14} /> Full Statutory Pack (PF / ESI / PT / TDS)
          </button>
        </div>
      </div>

      {/* Statutory Challan Summary Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
        <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 14 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: '#0f766e' }}>BANK PAYOUT READY</div>
          <div style={{ fontSize: 20, fontWeight: 800, marginTop: 4 }}>{formatINR(summary.bankNet)}</div>
          <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)', marginTop: 2 }}>
            {items.length - summary.holdCount} Payable · {summary.holdCount} On Hold
          </div>
        </div>

        <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 14 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: '#4f46e5' }}>TOTAL EPF CHALLAN</div>
          <div style={{ fontSize: 20, fontWeight: 800, marginTop: 4 }}>{formatINR(summary.pfEe + summary.pfEr)}</div>
          <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)', marginTop: 2 }}>
            EE: {formatINR(summary.pfEe)} · ER: {formatINR(summary.pfEr)}
          </div>
        </div>

        <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 14 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: '#0891b2' }}>TOTAL ESIC CHALLAN</div>
          <div style={{ fontSize: 20, fontWeight: 800, marginTop: 4 }}>{formatINR(summary.esiEe + summary.esiEr)}</div>
          <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)', marginTop: 2 }}>
            EE: {formatINR(summary.esiEe)} · ER: {formatINR(summary.esiEr)}
          </div>
        </div>

        <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 14 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: '#b45309' }}>PT & TDS LIABILITY</div>
          <div style={{ fontSize: 20, fontWeight: 800, marginTop: 4 }}>{formatINR(summary.pt + summary.tds)}</div>
          <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)', marginTop: 2 }}>
            PT: {formatINR(summary.pt)} · TDS: {formatINR(summary.tds)}
          </div>
        </div>
      </div>

      {/* Department Cost Center Table */}
      <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
          <Building2 size={16} color="#475569" />
          <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>Department Cost Center Summary</h3>
        </div>
        {summary.depts.length === 0 ? (
          <div style={{ fontSize: 13, color: 'var(--spc-view-muted, #64748b)', padding: 16 }}>
            Select a payroll run to view department-wise cost breakdown.
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <MobileTableView id="Payroll/BankStatutory-1" hideToggle={false}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
              <thead>
                <tr style={{ borderBottom: '2px solid var(--spc-view-border, #e2e8f0)', textAlign: 'left', color: 'var(--spc-view-muted, #64748b)' }}>
                  <th style={{ padding: '8px 10px' }}>Department</th>
                  <th style={{ padding: '8px 10px', textAlign: 'center' }}>Employees</th>
                  <th style={{ padding: '8px 10px', textAlign: 'right' }}>Gross Earned</th>
                  <th style={{ padding: '8px 10px', textAlign: 'right' }}>Employer PF + ESI</th>
                  <th style={{ padding: '8px 10px', textAlign: 'right' }}>Total CTC Outflow</th>
                  <th style={{ padding: '8px 10px', textAlign: 'right' }}>Net Bank Payout</th>
                </tr>
              </thead>
              <tbody>
                {summary.depts.map((d) => (
                  <tr key={d.dept} style={{ borderBottom: '1px solid var(--spc-view-border, #e2e8f0)' }}>
                    <td style={{ padding: '8px 10px', fontWeight: 700 }}>{d.dept}</td>
                    <td style={{ padding: '8px 10px', textAlign: 'center' }}>{d.count}</td>
                    <td style={{ padding: '8px 10px', textAlign: 'right' }}>{formatINR(d.gross)}</td>
                    <td style={{ padding: '8px 10px', textAlign: 'right' }}>{formatINR(d.erStat)}</td>
                    <td style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 700 }}>{formatINR(d.gross + d.erStat)}</td>
                    <td style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 800, color: '#0f766e' }}>{formatINR(d.net)}</td>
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
