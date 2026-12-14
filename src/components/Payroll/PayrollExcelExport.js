'use client';

import ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';
import { MONTH_SHORT, getMonthLabel } from '@/lib/payrollCalculations';

function styleHeaderRow(row, fillHex = '1E3A8A') {
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fillHex } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    };
  });
  row.height = 24;
}

/**
 * 1. Export Bulk Bank NEFT / IMPS Payout Sheet (excludes HOLD rows)
 */
export async function exportBankPayoutExcel(run, items = [], settings = {}) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SPC Workspace Payroll';
  wb.created = new Date();

  const ws = wb.addWorksheet('Bank Payout NEFT');
  const mShort = MONTH_SHORT[Math.max(0, Math.min(11, Number(run?.month || 1) - 1))];
  const narration = `SAL-${mShort}-${run?.year || ''}`;

  ws.columns = [
    { header: 'Sr No', key: 'sr', width: 8 },
    { header: 'Debit Account No', key: 'debit_acc', width: 20 },
    { header: 'Beneficiary Name', key: 'ben_name', width: 26 },
    { header: 'Beneficiary Account No', key: 'ben_acc', width: 22 },
    { header: 'IFSC Code', key: 'ifsc', width: 15 },
    { header: 'Bank Name', key: 'bank_name', width: 22 },
    { header: 'Payment Mode', key: 'mode', width: 14 },
    { header: 'Net Amount (INR)', key: 'amount', width: 18 },
    { header: 'Narration / Remarks', key: 'narration', width: 24 },
    { header: 'Emp Code', key: 'emp_code', width: 14 },
    { header: 'Email', key: 'email', width: 28 },
  ];

  styleHeaderRow(ws.getRow(1), '0F766E');

  const payableRows = (items || []).filter((it) => !it.is_on_hold && Number(it.net_payable || 0) > 0);
  let totalAmt = 0;

  payableRows.forEach((it, idx) => {
    const bank = it.bank_snapshot_json || {};
    const amt = Number(it.net_payable || 0);
    totalAmt += amt;
    ws.addRow({
      sr: idx + 1,
      debit_acc: settings?.bank_debit_account || '',
      ben_name: bank.account_holder || it.emp_name,
      ben_acc: bank.account_number || 'MISSING',
      ifsc: bank.ifsc || '',
      bank_name: bank.bank_name || '',
      mode: it.payment_mode || 'NEFT',
      amount: amt,
      narration,
      emp_code: it.emp_code || '',
      email: it.emp_email || '',
    });
  });

  const totRow = ws.addRow({
    sr: '',
    debit_acc: '',
    ben_name: `TOTAL (${payableRows.length} Employees)`,
    amount: totalAmt,
  });
  totRow.font = { bold: true };

  const buf = await wb.xlsx.writeBuffer();
  saveAs(
    new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    `Bank-Payout-${run?.run_code || narration}.xlsx`
  );
}

/**
 * 2. Export Full Multi-Sheet Statutory & Payroll Register Pack
 * Sheets: Payroll Register | PF Summary (ECR) | ESI Summary | PT & TDS | Dept Cost Center
 */
export async function exportStatutoryRegisterExcel(run, items = [], settings = {}) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SPC Workspace Payroll';
  wb.created = new Date();

  const label = getMonthLabel(run?.year, run?.month);

  // Sheet 1: Complete Payroll Register
  const wsReg = wb.addWorksheet('Payroll Register');
  wsReg.columns = [
    { header: 'Emp Code', key: 'emp_code', width: 12 },
    { header: 'Employee Name', key: 'emp_name', width: 24 },
    { header: 'Department', key: 'dept', width: 16 },
    { header: 'Branch', key: 'branch', width: 16 },
    { header: 'Days', key: 'days', width: 8 },
    { header: 'Payable Days', key: 'payable', width: 12 },
    { header: 'LOP Days', key: 'lop', width: 10 },
    { header: 'Fixed Gross', key: 'fixed_gross', width: 14 },
    { header: 'Basic', key: 'basic', width: 12 },
    { header: 'HRA', key: 'hra', width: 12 },
    { header: 'Allowances', key: 'allowances', width: 14 },
    { header: 'OT/Bonus/Inc', key: 'variable', width: 14 },
    { header: 'Leave Encash', key: 'leave_encash', width: 13 },
    { header: 'Gratuity Pay', key: 'gratuity_pay', width: 13 },
    { header: 'Gross Earned', key: 'gross', width: 14 },
    { header: 'PF (EE)', key: 'pf_ee', width: 12 },
    { header: 'ESI (EE)', key: 'esi_ee', width: 12 },
    { header: 'PT', key: 'pt', width: 10 },
    { header: 'TDS', key: 'tds', width: 10 },
    { header: 'Loan EMI', key: 'loan', width: 12 },
    { header: 'Other Ded', key: 'other_ded', width: 12 },
    { header: 'Total Ded', key: 'tot_ded', width: 14 },
    { header: 'Net Payable', key: 'net', width: 15 },
    { header: 'Status', key: 'status', width: 12 },
  ];
  styleHeaderRow(wsReg.getRow(1), '1E3A8A');

  for (const it of items || []) {
    const e = it.earnings_json || {};
    const allowances = Number(e.da || 0) + Number(e.conveyance || 0) + Number(e.medical || 0) + Number(e.special_allowance || 0) + Number(e.other_fixed || 0);
    const variable = Number(e.overtime || 0) + Number(e.bonus || 0) + Number(e.incentive || 0) + Number(e.arrears || 0) + Number(e.reimbursement || 0);
    wsReg.addRow({
      emp_code: it.emp_code || '',
      emp_name: it.emp_name,
      dept: it.department || '',
      branch: it.branch_name || '',
      days: it.days_in_month,
      payable: Number(it.payable_days || 0),
      lop: Number(it.lop_days || 0),
      fixed_gross: Number(it.fixed_monthly_gross || 0),
      basic: Number(e.basic || 0),
      hra: Number(e.hra || 0),
      allowances,
      variable,
      leave_encash: Number(e.leave_encashment || 0),
      gratuity_pay: Number(e.gratuity_payout || 0),
      gross: Number(it.gross_earnings || 0),
      pf_ee: Number(it.pf_employee || 0),
      esi_ee: Number(it.esi_employee || 0),
      pt: Number(it.professional_tax || 0),
      tds: Number(it.tds_amount || 0),
      loan: Number(it.loan_emi_deduction || 0),
      other_ded: Number(it.other_deductions || 0),
      tot_ded: Number(it.total_deductions || 0),
      net: Number(it.net_payable || 0),
      status: it.is_on_hold ? 'HOLD' : it.payment_status,
    });
  }

  // Sheet 2: PF Summary (ECR-Ready)
  const wsPf = wb.addWorksheet('PF Summary (ECR)');
  wsPf.columns = [
    { header: 'UAN', key: 'uan', width: 18 },
    { header: 'Member Name', key: 'name', width: 24 },
    { header: 'Gross Wages', key: 'gross', width: 14 },
    { header: 'EPF Wages', key: 'epf_wage', width: 14 },
    { header: 'EE Share (12%)', key: 'ee', width: 14 },
    { header: 'ER EPF (3.67%)', key: 'er_epf', width: 14 },
    { header: 'ER EPS (8.33%)', key: 'er_eps', width: 14 },
    { header: 'Total PF', key: 'total', width: 14 },
    { header: 'NCP / LOP Days', key: 'lop', width: 14 },
  ];
  styleHeaderRow(wsPf.getRow(1), '4F46E5');
  for (const it of (items || []).filter((x) => Number(x.pf_employee || 0) > 0 || Number(x.pf_employer || 0) > 0)) {
    const stat = it.statutory_snapshot_json || {};
    const er = it.employer_statutory_json || {};
    wsPf.addRow({
      uan: stat.uan || 'PENDING',
      name: it.emp_name,
      gross: Number(it.gross_earnings || 0),
      epf_wage: Number(er.pf_eligible_wage || 0),
      ee: Number(it.pf_employee || 0),
      er_epf: Number(er.epf_employer || 0),
      er_eps: Number(er.eps_employer || 0),
      total: Number(it.pf_employee || 0) + Number(it.pf_employer || 0),
      lop: Number(it.lop_days || 0),
    });
  }

  // Sheet 3: ESI Summary
  const wsEsi = wb.addWorksheet('ESI Summary');
  wsEsi.columns = [
    { header: 'ESIC IP Number', key: 'esic', width: 18 },
    { header: 'Employee Name', key: 'name', width: 24 },
    { header: 'Payable Days', key: 'days', width: 14 },
    { header: 'ESI Wages', key: 'wage', width: 14 },
    { header: 'EE Share (0.75%)', key: 'ee', width: 16 },
    { header: 'ER Share (3.25%)', key: 'er', width: 16 },
    { header: 'Total ESI', key: 'total', width: 14 },
  ];
  styleHeaderRow(wsEsi.getRow(1), '0891B2');
  for (const it of (items || []).filter((x) => Number(x.esi_employee || 0) > 0 || Number(x.esi_employer || 0) > 0)) {
    const stat = it.statutory_snapshot_json || {};
    const er = it.employer_statutory_json || {};
    wsEsi.addRow({
      esic: stat.esic || 'PENDING',
      name: it.emp_name,
      days: Number(it.payable_days || 0),
      wage: Number(er.esi_eligible_wage || it.gross_earnings || 0),
      ee: Number(it.esi_employee || 0),
      er: Number(it.esi_employer || 0),
      total: Number(it.esi_employee || 0) + Number(it.esi_employer || 0),
    });
  }

  // Sheet 4: PT & TDS Register
  const wsTax = wb.addWorksheet('PT & TDS Register');
  wsTax.columns = [
    { header: 'PAN', key: 'pan', width: 16 },
    { header: 'Employee Name', key: 'name', width: 24 },
    { header: 'Department', key: 'dept', width: 16 },
    { header: 'Gross Earned', key: 'gross', width: 14 },
    { header: 'Professional Tax', key: 'pt', width: 16 },
    { header: 'TDS Deducted', key: 'tds', width: 14 },
  ];
  styleHeaderRow(wsTax.getRow(1), 'B45309');
  for (const it of (items || []).filter((x) => Number(x.professional_tax || 0) > 0 || Number(x.tds_amount || 0) > 0)) {
    const stat = it.statutory_snapshot_json || {};
    wsTax.addRow({
      pan: stat.pan || 'PENDING',
      name: it.emp_name,
      dept: it.department || '',
      gross: Number(it.gross_earnings || 0),
      pt: Number(it.professional_tax || 0),
      tds: Number(it.tds_amount || 0),
    });
  }

  // Sheet 5: Department Cost Center
  const wsDept = wb.addWorksheet('Dept Cost Center');
  wsDept.columns = [
    { header: 'Department', key: 'dept', width: 22 },
    { header: 'Headcount', key: 'count', width: 12 },
    { header: 'Total Gross', key: 'gross', width: 16 },
    { header: 'Employer Statutory (PF+ESI)', key: 'er_stat', width: 24 },
    { header: 'Total CTC Outflow', key: 'ctc', width: 18 },
    { header: 'Total Net Payout', key: 'net', width: 18 },
  ];
  styleHeaderRow(wsDept.getRow(1), '334155');
  const deptMap = new Map();
  for (const it of items || []) {
    const d = it.department || 'General';
    const cur = deptMap.get(d) || { dept: d, count: 0, gross: 0, er_stat: 0, net: 0 };
    cur.count += 1;
    cur.gross += Number(it.gross_earnings || 0);
    cur.er_stat += Number(it.pf_employer || 0) + Number(it.esi_employer || 0);
    cur.net += Number(it.net_payable || 0);
    deptMap.set(d, cur);
  }
  for (const row of deptMap.values()) {
    wsDept.addRow({ ...row, ctc: row.gross + row.er_stat });
  }

  const buf = await wb.xlsx.writeBuffer();
  saveAs(
    new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    `Payroll-Statutory-Pack-${run?.run_code || label.replace(/\s+/g, '-')}.xlsx`
  );
}
