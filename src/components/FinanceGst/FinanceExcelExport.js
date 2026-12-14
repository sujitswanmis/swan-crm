'use client';

import ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';
import { DOC_TYPE_META, round2 } from '@/lib/financeGst';

function styleHeaderRow(sheet, bgHex = '1E3A8A') {
  const row = sheet.getRow(1);
  row.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${bgHex}` } };
  row.alignment = { vertical: 'middle', horizontal: 'left' };
  row.height = 24;
}

export async function exportCaMonthlyExcelPack({
  monthKey,
  gstinProfile,
  documents = [],
  counterparties = [],
  bankStatements = [],
  summary = {},
}) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SPC Workspace Billing & GST Book';
  wb.created = new Date();

  const activeDocs = documents.filter((d) => !['DRAFT', 'CANCELLED', 'REVERSED'].includes(d.status));
  const monthDocs = monthKey === 'ALL'
    ? activeDocs
    : activeDocs.filter((d) => String(d.doc_date || '').startsWith(monthKey));

  // 1. GST Summary Sheet
  const sumSheet = wb.addWorksheet('GST Summary');
  sumSheet.columns = [
    { header: 'Metric / Head', key: 'metric', width: 38 },
    { header: 'Amount (INR)', key: 'amount', width: 20 },
    { header: 'Notes', key: 'notes', width: 42 },
  ];
  styleHeaderRow(sumSheet, '0F766E');
  sumSheet.addRows([
    { metric: 'Business Legal Name', amount: gstinProfile?.legal_name || '—', notes: `GSTIN: ${gstinProfile?.gstin || 'Not Set'}` },
    { metric: 'Report Period', amount: monthKey === 'ALL' ? 'All Dates' : monthKey, notes: `State: ${gstinProfile?.state_code || ''} ${gstinProfile?.state_name || ''}` },
    { metric: '', amount: '', notes: '' },
    { metric: 'Total Sales (Taxable Value)', amount: round2(summary.monthSalesTaxable), notes: 'Net of Credit Notes & Debit Notes' },
    { metric: 'Total Sales (Invoice Value incl. GST)', amount: round2(summary.monthSalesTotal), notes: 'Outward Supply (GSTR-1)' },
    { metric: 'Output CGST', amount: round2(summary.monthOutputCgst), notes: 'Intra-state Central GST' },
    { metric: 'Output SGST', amount: round2(summary.monthOutputSgst), notes: 'Intra-state State GST' },
    { metric: 'Output IGST', amount: round2(summary.monthOutputIgst), notes: 'Inter-state Integrated GST' },
    { metric: 'Total Output GST Liability', amount: round2(summary.totalOutputGst), notes: 'Payable before ITC offset' },
    { metric: '', amount: '', notes: '' },
    { metric: 'Total Purchases (incl. GST)', amount: round2(summary.monthPurchaseTotal), notes: 'Vendor Purchase Bills' },
    { metric: 'Total Expenses (incl. GST)', amount: round2(summary.monthExpenseTotal), notes: 'Operational & Cloud/API Expenses' },
    { metric: 'Eligible Input ITC — CGST', amount: round2(summary.monthInputItcCgst), notes: 'Only bills marked ITC = ELIGIBLE' },
    { metric: 'Eligible Input ITC — SGST', amount: round2(summary.monthInputItcSgst), notes: 'Only bills marked ITC = ELIGIBLE' },
    { metric: 'Eligible Input ITC — IGST', amount: round2(summary.monthInputItcIgst), notes: 'Only bills marked ITC = ELIGIBLE' },
    { metric: 'Total Eligible Input ITC', amount: round2(summary.totalEligibleItc), notes: 'Verify with GSTR-2B before GSTR-3B filing' },
    { metric: 'Estimated Net GST Payable (Output - Eligible ITC)', amount: round2(summary.netGstPayable), notes: 'Subject to CA review & statutory reconciliation' },
  ]);

  // 2. Sales Register (GSTR-1 Prep)
  const salesSheet = wb.addWorksheet('Sales Register (GSTR-1)');
  salesSheet.columns = [
    { header: 'Doc Type', key: 'doc_type', width: 16 },
    { header: 'Invoice No', key: 'doc_number', width: 20 },
    { header: 'Date', key: 'doc_date', width: 14 },
    { header: 'Customer Name', key: 'party', width: 26 },
    { header: 'Customer GSTIN', key: 'gstin', width: 20 },
    { header: 'Place of Supply', key: 'pos', width: 20 },
    { header: 'GST Category', key: 'gst_category', width: 12 },
    { header: 'Taxable Value', key: 'taxable', width: 16 },
    { header: 'CGST', key: 'cgst', width: 13 },
    { header: 'SGST', key: 'sgst', width: 13 },
    { header: 'IGST', key: 'igst', width: 13 },
    { header: 'Total Amount', key: 'total', width: 16 },
    { header: 'Paid', key: 'paid', width: 14 },
    { header: 'Balance Due', key: 'balance', width: 14 },
    { header: 'Status', key: 'status', width: 14 },
  ];
  styleHeaderRow(salesSheet, '1D4ED8');
  monthDocs
    .filter((d) => (DOC_TYPE_META[d.doc_type]?.side || '') === 'SALES')
    .forEach((d) => {
      const sign = DOC_TYPE_META[d.doc_type]?.sign || 1;
      salesSheet.addRow({
        doc_type: DOC_TYPE_META[d.doc_type]?.short || d.doc_type,
        doc_number: d.doc_number,
        doc_date: d.doc_date,
        party: d.counterparty_name_snapshot || '—',
        gstin: d.counterparty_gstin_snapshot || 'Unregistered',
        pos: `${d.place_of_supply_state_code || ''} ${d.place_of_supply_state_name || ''}`.trim(),
        gst_category: d.gst_category,
        taxable: round2(sign * Number(d.taxable_amount || 0)),
        cgst: round2(sign * Number(d.cgst_amount || 0)),
        sgst: round2(sign * Number(d.sgst_amount || 0)),
        igst: round2(sign * Number(d.igst_amount || 0)),
        total: round2(sign * Number(d.total_amount || 0)),
        paid: round2(Number(d.paid_amount || 0)),
        balance: round2(Number(d.balance_amount || 0)),
        status: d.status,
      });
    });

  // 3. Purchase & ITC Register
  const purSheet = wb.addWorksheet('Purchase & ITC Register');
  purSheet.columns = [
    { header: 'Doc Type', key: 'doc_type', width: 16 },
    { header: 'Internal Ref', key: 'doc_number', width: 18 },
    { header: 'Vendor Invoice No', key: 'vendor_inv', width: 20 },
    { header: 'Bill Date', key: 'doc_date', width: 14 },
    { header: 'Vendor Name', key: 'party', width: 26 },
    { header: 'Vendor GSTIN', key: 'gstin', width: 20 },
    { header: 'Taxable Value', key: 'taxable', width: 16 },
    { header: 'CGST', key: 'cgst', width: 13 },
    { header: 'SGST', key: 'sgst', width: 13 },
    { header: 'IGST', key: 'igst', width: 13 },
    { header: 'Total Amount', key: 'total', width: 16 },
    { header: 'ITC Eligibility', key: 'itc', width: 18 },
    { header: 'GSTR-2B Match', key: 'gstr2b', width: 16 },
    { header: 'Status', key: 'status', width: 14 },
  ];
  styleHeaderRow(purSheet, '7C3AED');
  monthDocs
    .filter((d) => (DOC_TYPE_META[d.doc_type]?.side || '') === 'PURCHASE')
    .forEach((d) => {
      purSheet.addRow({
        doc_type: DOC_TYPE_META[d.doc_type]?.short || d.doc_type,
        doc_number: d.doc_number,
        vendor_inv: d.vendor_invoice_number || '—',
        doc_date: d.doc_date,
        party: d.counterparty_name_snapshot || '—',
        gstin: d.counterparty_gstin_snapshot || 'Unregistered',
        taxable: round2(Number(d.taxable_amount || 0)),
        cgst: round2(Number(d.cgst_amount || 0)),
        sgst: round2(Number(d.sgst_amount || 0)),
        igst: round2(Number(d.igst_amount || 0)),
        total: round2(Number(d.total_amount || 0)),
        itc: d.itc_eligibility,
        gstr2b: d.gstr2b_status,
        status: d.status,
      });
    });

  // 4. Expense Register
  const expSheet = wb.addWorksheet('Expense Register');
  expSheet.columns = [
    { header: 'Voucher No', key: 'doc_number', width: 18 },
    { header: 'Date', key: 'doc_date', width: 14 },
    { header: 'Category', key: 'category', width: 28 },
    { header: 'Vendor / Payee', key: 'party', width: 24 },
    { header: 'Vendor Bill No', key: 'vendor_inv', width: 18 },
    { header: 'Taxable', key: 'taxable', width: 14 },
    { header: 'GST', key: 'gst', width: 13 },
    { header: 'Total Amount', key: 'total', width: 16 },
    { header: 'ITC Status', key: 'itc', width: 16 },
    { header: 'Notes', key: 'notes', width: 32 },
  ];
  styleHeaderRow(expSheet, 'B45309');
  monthDocs
    .filter((d) => d.doc_type === 'EXPENSE_VOUCHER')
    .forEach((d) => {
      expSheet.addRow({
        doc_number: d.doc_number,
        doc_date: d.doc_date,
        category: d.expense_category || 'General',
        party: d.counterparty_name_snapshot || '—',
        vendor_inv: d.vendor_invoice_number || '—',
        taxable: round2(Number(d.taxable_amount || 0)),
        gst: round2(Number(d.cgst_amount || 0) + Number(d.sgst_amount || 0) + Number(d.igst_amount || 0)),
        total: round2(Number(d.total_amount || 0)),
        itc: d.itc_eligibility,
        notes: d.notes || '',
      });
    });

  // 5. Customer & Vendor Outstanding
  const partySheet = wb.addWorksheet('Outstanding Register');
  partySheet.columns = [
    { header: 'Type', key: 'type', width: 14 },
    { header: 'Party Name', key: 'name', width: 28 },
    { header: 'GSTIN', key: 'gstin', width: 20 },
    { header: 'State', key: 'state', width: 18 },
    { header: 'Total Billed (Sales)', key: 'billed', width: 18 },
    { header: 'Receivable Pending', key: 'receivable', width: 18 },
    { header: 'Total Purchased', key: 'purchased', width: 18 },
    { header: 'Payable Pending', key: 'payable', width: 18 },
  ];
  styleHeaderRow(partySheet, '047857');
  counterparties.forEach((c) => {
    partySheet.addRow({
      type: c.counterparty_type,
      name: c.display_name,
      gstin: c.gstin || 'Unregistered',
      state: `${c.state_code || ''} ${c.state_name || ''}`.trim(),
      billed: round2(c.billed || 0),
      receivable: round2(c.receivable || 0),
      purchased: round2(c.purchased || 0),
      payable: round2(c.payable || 0),
    });
  });

  // 6. Bank Reconciliation Sheet
  const bankSheet = wb.addWorksheet('Bank Reconciliation');
  bankSheet.columns = [
    { header: 'Date', key: 'date', width: 14 },
    { header: 'Description', key: 'desc', width: 38 },
    { header: 'Reference / UTR', key: 'ref', width: 22 },
    { header: 'Debit (Out)', key: 'debit', width: 14 },
    { header: 'Credit (In)', key: 'credit', width: 14 },
    { header: 'Status', key: 'status', width: 14 },
    { header: 'Notes', key: 'notes', width: 28 },
  ];
  styleHeaderRow(bankSheet, '334155');
  bankStatements.forEach((s) => {
    bankSheet.addRow({
      date: s.txn_date,
      desc: s.description,
      ref: s.reference_no || '',
      debit: round2(s.debit || 0),
      credit: round2(s.credit || 0),
      status: s.reconcile_status,
      notes: s.reconcile_notes || '',
    });
  });

  const buffer = await wb.xlsx.writeBuffer();
  const safeName = (gstinProfile?.legal_name || 'SPC').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 28);
  const fileName = `${safeName}_CA_GST_Pack_${monthKey || 'ALL'}.xlsx`;
  saveAs(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), fileName);
  return fileName;
}
