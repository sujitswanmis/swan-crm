'use client';

import React, { useRef } from 'react';
import { Printer, X } from 'lucide-react';
import {
  amountToIndianWords,
  formatINR,
  formatISTDate,
  getMonthLabel,
} from '@/lib/payrollCalculations';
import { formatBranchStandard, formatBranchTooltip } from '@/utils/branchAccess';

export default function PayslipPrintModal({ item, run, settings = {}, onClose }) {
  const printRef = useRef(null);
  if (!item) return null;

  const r = run || item.payroll_runs || {};
  const earnings = item.earnings_json || {};
  const deductions = item.deductions_json || {};
  const bank = item.bank_snapshot_json || {};
  const stat = item.statutory_snapshot_json || {};

  const earningRows = [
    ['Basic Salary', earnings.basic],
    ['House Rent Allowance (HRA)', earnings.hra],
    ['Dearness Allowance (DA)', earnings.da],
    ['Conveyance Allowance', earnings.conveyance],
    ['Medical Allowance', earnings.medical],
    ['Special Allowance', earnings.special_allowance],
    ['Other Fixed Allowance', earnings.other_fixed],
    ['Overtime Pay', earnings.overtime],
    ['Bonus', earnings.bonus],
    ['Incentives', earnings.incentive],
    ['Arrears', earnings.arrears],
    ['Reimbursement', earnings.reimbursement],
    ['Leave Encashment', earnings.leave_encashment],
    ['Gratuity Settlement', earnings.gratuity_payout],
  ].filter(([, amt]) => Number(amt || 0) > 0);

  const deductionRows = [
    ['Provident Fund (EPF - Employee)', deductions.pf_employee ?? item.pf_employee],
    ['ESI (Employee Share)', deductions.esi_employee ?? item.esi_employee],
    ['Professional Tax (PT)', deductions.professional_tax ?? item.professional_tax],
    ['Income Tax (TDS)', deductions.tds ?? item.tds_amount],
    ['Staff Advance / Loan EMI', deductions.loan_emi ?? item.loan_emi_deduction],
    ['Late / Penalty Deduction', deductions.penalty],
    ['Other Deductions', deductions.other],
  ].filter(([, amt]) => Number(amt || 0) > 0);

  const handlePrint = () => {
    const content = printRef.current?.innerHTML;
    if (!content) return;
    const win = window.open('', '_blank', 'width=900,height=720');
    if (!win) {
      window.print();
      return;
    }
    win.document.write(`<!doctype html>
<html>
<head>
  <title>Payslip - ${item.emp_name} - ${getMonthLabel(r.year, r.month)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; margin: 20px; color: #0f172a; }
    table { width: 100%; border-collapse: collapse; }
    th, td { border: 1px solid #cbd5e1; padding: 6px 8px; font-size: 12px; }
    th { background: #f1f5f9; text-align: left; }
    .num { text-align: right; }
    @media print { body { margin: 10px; } }
  </style>
</head>
<body>${content}</body>
</html>`);
    win.document.close();
    win.focus();
    setTimeout(() => {
      win.print();
    }, 250);
  };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.65)', zIndex: 1100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div style={{ background: '#ffffff', color: '#0f172a', borderRadius: 14, width: '100%', maxWidth: 820, maxHeight: '92vh', overflowY: 'auto', boxShadow: '0 24px 60px rgba(0,0,0,0.3)' }}>
        {/* Action Bar */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 18px', borderBottom: '1px solid #e2e8f0', background: '#f8fafc', borderRadius: '14px 14px 0 0' }}>
          <div style={{ fontWeight: 800, fontSize: 14 }}>
            Payslip Preview · {item.payslip_number || r.run_code || 'DRAFT'}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              onClick={handlePrint}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 14px', borderRadius: 8, border: 'none', background: '#0f766e', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
            >
              <Printer size={14} /> Print / Save PDF
            </button>
            <button type="button" onClick={onClose} style={{ background: '#fff', border: '1px solid #cbd5e1', borderRadius: 8, padding: '6px 8px', cursor: 'pointer' }}>
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Printable Document */}
        <div ref={printRef} style={{ padding: 24 }}>
          <div style={{ border: '1.5px solid #334155', borderRadius: 8, overflow: 'hidden' }}>
            {/* Company Header */}
            <div style={{ padding: '14px 18px', background: '#0f172a', color: '#ffffff', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
              <div>
                <div style={{ fontSize: 18, fontWeight: 800 }}>{settings.company_display_name || 'SPC Workspace'}</div>
                {settings.company_address && <div style={{ fontSize: 11, opacity: 0.85, marginTop: 2 }}>{settings.company_address}</div>}
                <div style={{ fontSize: 10, opacity: 0.8, marginTop: 4 }}>
                  {settings.company_pan ? `PAN: ${settings.company_pan}` : ''}{' '}
                  {settings.pf_establishment_code ? `· PF Est: ${settings.pf_establishment_code}` : ''}{' '}
                  {settings.esic_employer_code ? `· ESIC: ${settings.esic_employer_code}` : ''}
                </div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: 13, fontWeight: 800, letterSpacing: '0.04em' }}>SALARY PAYSLIP</div>
                <div style={{ fontSize: 12, marginTop: 2 }}>{getMonthLabel(r.year, r.month)}</div>
                <div style={{ fontSize: 10, opacity: 0.8, marginTop: 2 }}>Slip #: {item.payslip_number || 'DRAFT'}</div>
              </div>
            </div>

            {/* Employee Meta Grid */}
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
              <tbody>
                <tr>
                  <td style={{ border: '1px solid #cbd5e1', padding: '6px 10px', width: '25%', background: '#f8fafc', fontWeight: 700 }}>Employee Name</td>
                  <td style={{ border: '1px solid #cbd5e1', padding: '6px 10px', width: '25%', fontWeight: 700 }}>{item.emp_name}</td>
                  <td style={{ border: '1px solid #cbd5e1', padding: '6px 10px', width: '25%', background: '#f8fafc', fontWeight: 700 }}>Employee Code</td>
                  <td style={{ border: '1px solid #cbd5e1', padding: '6px 10px', width: '25%' }}>{item.emp_code || '—'}</td>
                </tr>
                <tr>
                  <td style={{ border: '1px solid #cbd5e1', padding: '6px 10px', background: '#f8fafc', fontWeight: 700 }}>Department</td>
                  <td style={{ border: '1px solid #cbd5e1', padding: '6px 10px' }}>{item.department || 'General'}</td>
                  <td style={{ border: '1px solid #cbd5e1', padding: '6px 10px', background: '#f8fafc', fontWeight: 700 }}>Designation</td>
                  <td style={{ border: '1px solid #cbd5e1', padding: '6px 10px' }}>{item.designation || 'Staff'}</td>
                </tr>
                <tr>
                  <td style={{ border: '1px solid #cbd5e1', padding: '6px 10px', background: '#f8fafc', fontWeight: 700 }}>Branch / Location</td>
                  <td style={{ border: '1px solid #cbd5e1', padding: '6px 10px' }} title={item.branch_name ? (formatBranchTooltip(item.branch_name) || undefined) : undefined}>{item.branch_name ? formatBranchStandard(item.branch_name) : 'Head Office'}</td>
                  <td style={{ border: '1px solid #cbd5e1', padding: '6px 10px', background: '#f8fafc', fontWeight: 700 }}>PAN / UAN / ESIC</td>
                  <td style={{ border: '1px solid #cbd5e1', padding: '6px 10px', fontSize: 11 }}>
                    {stat.pan || '—'} / {stat.uan || '—'} / {stat.esic || '—'}
                  </td>
                </tr>
                <tr>
                  <td style={{ border: '1px solid #cbd5e1', padding: '6px 10px', background: '#f8fafc', fontWeight: 700 }}>Bank & Account</td>
                  <td style={{ border: '1px solid #cbd5e1', padding: '6px 10px', fontSize: 11 }}>
                    {bank.bank_name || item.payment_mode || 'NEFT'} {bank.account_number ? `· ${bank.account_number}` : ''} {bank.ifsc ? `(${bank.ifsc})` : ''}
                  </td>
                  <td style={{ border: '1px solid #cbd5e1', padding: '6px 10px', background: '#f8fafc', fontWeight: 700 }}>Payable / LOP Days</td>
                  <td style={{ border: '1px solid #cbd5e1', padding: '6px 10px' }}>
                    <strong>{item.payable_days}</strong> / {item.days_in_month} Days (LOP: {item.lop_days})
                  </td>
                </tr>
              </tbody>
            </table>

            {/* Earnings vs Deductions */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', borderTop: '1px solid #cbd5e1' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                  <tr style={{ background: '#ecfdf5', color: '#065f46' }}>
                    <th style={{ border: '1px solid #cbd5e1', padding: '7px 10px', textAlign: 'left' }}>Earnings</th>
                    <th style={{ border: '1px solid #cbd5e1', padding: '7px 10px', textAlign: 'right' }}>Amount (₹)</th>
                  </tr>
                </thead>
                <tbody>
                  {earningRows.length === 0 ? (
                    <tr><td colSpan={2} style={{ border: '1px solid #cbd5e1', padding: 8, textAlign: 'center', color: '#64748b' }}>No earnings</td></tr>
                  ) : (
                    earningRows.map(([lbl, amt]) => (
                      <tr key={lbl}>
                        <td style={{ border: '1px solid #cbd5e1', padding: '6px 10px' }}>{lbl}</td>
                        <td style={{ border: '1px solid #cbd5e1', padding: '6px 10px', textAlign: 'right', fontWeight: 600 }}>{formatINR(amt, 2)}</td>
                      </tr>
                    ))
                  )}
                  <tr style={{ background: '#f0fdf4', fontWeight: 800 }}>
                    <td style={{ border: '1px solid #cbd5e1', padding: '8px 10px' }}>Total Gross Earnings</td>
                    <td style={{ border: '1px solid #cbd5e1', padding: '8px 10px', textAlign: 'right' }}>{formatINR(item.gross_earnings, 2)}</td>
                  </tr>
                </tbody>
              </table>

              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                  <tr style={{ background: '#fef2f2', color: '#991b1b' }}>
                    <th style={{ border: '1px solid #cbd5e1', padding: '7px 10px', textAlign: 'left' }}>Deductions</th>
                    <th style={{ border: '1px solid #cbd5e1', padding: '7px 10px', textAlign: 'right' }}>Amount (₹)</th>
                  </tr>
                </thead>
                <tbody>
                  {deductionRows.length === 0 ? (
                    <tr><td colSpan={2} style={{ border: '1px solid #cbd5e1', padding: 8, textAlign: 'center', color: '#64748b' }}>Nil Deductions</td></tr>
                  ) : (
                    deductionRows.map(([lbl, amt]) => (
                      <tr key={lbl}>
                        <td style={{ border: '1px solid #cbd5e1', padding: '6px 10px' }}>{lbl}</td>
                        <td style={{ border: '1px solid #cbd5e1', padding: '6px 10px', textAlign: 'right', fontWeight: 600 }}>{formatINR(amt, 2)}</td>
                      </tr>
                    ))
                  )}
                  <tr style={{ background: '#fef2f2', fontWeight: 800 }}>
                    <td style={{ border: '1px solid #cbd5e1', padding: '8px 10px' }}>Total Deductions</td>
                    <td style={{ border: '1px solid #cbd5e1', padding: '8px 10px', textAlign: 'right' }}>{formatINR(item.total_deductions, 2)}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Net Pay Highlight */}
            <div style={{ padding: '14px 18px', background: '#f8fafc', borderTop: '1.5px solid #334155', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div>
                <div style={{ fontSize: 11, color: '#475569', fontWeight: 700 }}>NET PAYABLE (IN WORDS)</div>
                <div style={{ fontSize: 13, fontWeight: 700, color: '#0f172a', marginTop: 2 }}>{amountToIndianWords(item.net_payable)}</div>
                {item.payment_utr && (
                  <div style={{ fontSize: 11, color: '#15803d', marginTop: 4 }}>
                    Paid via {item.payment_mode} · UTR: {item.payment_utr} ({formatISTDate(item.paid_at)})
                  </div>
                )}
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: 11, color: '#475569', fontWeight: 700 }}>NET SALARY</div>
                <div style={{ fontSize: 22, fontWeight: 900, color: '#0f766e' }}>{formatINR(item.net_payable, 2)}</div>
              </div>
            </div>

            {/* Footer */}
            <div style={{ padding: '10px 18px', borderTop: '1px solid #e2e8f0', fontSize: 11, color: '#64748b', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <span>{settings.payslip_footer_note || 'This is a computer-generated payslip.'}</span>
              <span style={{ fontWeight: 700, color: '#334155' }}>Authorized Signatory: {settings.authorized_signatory || 'HR & Payroll'}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
