// Client & Server friendly Excel helper using already-installed `exceljs`
// Generates Bulk Import Templates & Exports (incl. GST-Book-Ready Purchase Pack)

import ExcelJS from 'exceljs';

function triggerDownload(buffer, filename) {
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadVendorExcelSheet({ filename, sheetName = 'Sheet1', columns = [], rows = [] }) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheetName.slice(0, 31));
  ws.columns = columns.map((c) => ({ header: c.header, key: c.key, width: c.width || 18 }));
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD97706' } };
  for (const r of rows) ws.addRow(r);
  const buf = await wb.xlsx.writeBuffer();
  triggerDownload(buf, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

export const BULK_IMPORT_SCHEMAS = {
  materials: {
    label: 'Items & Material Master',
    columns: [
      { header: 'item_code', key: 'item_code', width: 15 },
      { header: 'item_kind', key: 'item_kind', width: 16 },
      { header: 'name', key: 'name', width: 26 },
      { header: 'category', key: 'category', width: 16 },
      { header: 'hsn_sac', key: 'hsn_sac', width: 12 },
      { header: 'gst_rate', key: 'gst_rate', width: 10 },
      { header: 'uom', key: 'uom', width: 10 },
      { header: 'standard_rate', key: 'standard_rate', width: 14 },
      { header: 'opening_stock', key: 'opening_stock', width: 14 },
      { header: 'min_stock_level', key: 'min_stock_level', width: 15 },
      { header: 'specification', key: 'specification', width: 26 },
    ],
    sample: {
      item_code: 'MAT-1001',
      item_kind: 'RAW_MATERIAL',
      name: 'MS Plate 3mm',
      category: 'Steel',
      hsn_sac: '7208',
      gst_rate: 18,
      uom: 'Kg',
      standard_rate: 72,
      opening_stock: 500,
      min_stock_level: 100,
      specification: 'IS 2062 Grade A',
    },
  },
  vendors: {
    label: 'Vendors Master',
    columns: [
      { header: 'vendor_code', key: 'vendor_code', width: 15 },
      { header: 'company_name', key: 'company_name', width: 26 },
      { header: 'vendor_type', key: 'vendor_type', width: 14 },
      { header: 'category', key: 'category', width: 16 },
      { header: 'tier', key: 'tier', width: 12 },
      { header: 'onboarding_stage', key: 'onboarding_stage', width: 16 },
      { header: 'gstin', key: 'gstin', width: 18 },
      { header: 'pan', key: 'pan', width: 14 },
      { header: 'primary_contact_name', key: 'primary_contact_name', width: 20 },
      { header: 'phone', key: 'phone', width: 15 },
      { header: 'email', key: 'email', width: 24 },
      { header: 'state', key: 'state', width: 14 },
      { header: 'city', key: 'city', width: 14 },
      { header: 'credit_days', key: 'credit_days', width: 12 },
      { header: 'is_msme', key: 'is_msme', width: 10 },
    ],
    sample: {
      vendor_code: 'VND-1001',
      company_name: 'Sample Steel Traders',
      vendor_type: 'GOODS',
      category: 'Steel',
      tier: 'REGULAR',
      onboarding_stage: 'S03',
      gstin: '03AAAAA0000A1Z5',
      pan: 'AAAAA0000A',
      primary_contact_name: 'Rajesh Sharma',
      phone: '9876543210',
      email: 'sales@samplesteel.in',
      state: 'Punjab',
      city: 'Ludhiana',
      credit_days: 30,
      is_msme: 'true',
    },
  },
  rate_cards: {
    label: 'Vendor Rate Cards',
    columns: [
      { header: 'vendor_code', key: 'vendor_code', width: 15 },
      { header: 'item_code', key: 'item_code', width: 15 },
      { header: 'unit_rate', key: 'unit_rate', width: 12 },
      { header: 'gst_rate', key: 'gst_rate', width: 10 },
      { header: 'moq', key: 'moq', width: 10 },
      { header: 'lead_time_days', key: 'lead_time_days', width: 14 },
      { header: 'credit_days', key: 'credit_days', width: 12 },
      { header: 'valid_to', key: 'valid_to', width: 14 },
      { header: 'is_preferred', key: 'is_preferred', width: 12 },
      { header: 'is_backup', key: 'is_backup', width: 12 },
    ],
    sample: {
      vendor_code: 'VND-1001',
      item_code: 'MAT-1001',
      unit_rate: 71.5,
      gst_rate: 18,
      moq: 200,
      lead_time_days: 5,
      credit_days: 30,
      valid_to: '2027-03-31',
      is_preferred: 'true',
      is_backup: 'false',
    },
  },
};

export async function parseExcelUploadFile(file) {
  const buf = await file.arrayBuffer();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const ws = wb.worksheets[0];
  if (!ws) return [];
  const headers = [];
  ws.getRow(1).eachCell({ includeEmpty: false }, (cell, colNumber) => {
    headers[colNumber] = String(cell.value || '').trim().toLowerCase();
  });
  const out = [];
  ws.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const obj = {};
    let hasValue = false;
    row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
      const key = headers[colNumber];
      if (!key) return;
      const val = cell.value && typeof cell.value === 'object' && 'result' in cell.value
        ? cell.value.result
        : cell.value && typeof cell.value === 'object' && 'text' in cell.value
          ? cell.value.text
          : cell.value;
      if (val !== null && val !== undefined && String(val).trim() !== '') {
        obj[key] = typeof val === 'string' ? val.trim() : val;
        hasValue = true;
      }
    });
    if (hasValue) out.push(obj);
  });
  return out;
}

export async function downloadGstBookReadyPack({ invoices = [], vendors = [], purchaseOrders = [], debitNotes = [] }) {
  const vendorMap = Object.fromEntries((vendors || []).map((v) => [v.id, v]));
  const poMap = Object.fromEntries((purchaseOrders || []).map((p) => [p.id, p]));
  const wb = new ExcelJS.Workbook();

  const invWs = wb.addWorksheet('Purchase_Register_GST');
  invWs.columns = [
    { header: 'Invoice Date', key: 'invoice_date', width: 14 },
    { header: 'Vendor Invoice No', key: 'invoice_number', width: 20 },
    { header: 'Vendor Name', key: 'vendor_name', width: 26 },
    { header: 'Vendor GSTIN', key: 'vendor_gstin', width: 18 },
    { header: 'MSME', key: 'is_msme', width: 8 },
    { header: 'PO Number', key: 'po_number', width: 18 },
    { header: 'Taxable Amount', key: 'taxable_amount', width: 16 },
    { header: 'GST Tax Amount', key: 'tax_amount', width: 16 },
    { header: 'Invoice Total', key: 'total_amount', width: 16 },
    { header: '3-Way Match', key: 'match_status', width: 18 },
    { header: 'Payment Status', key: 'payment_status', width: 14 },
    { header: 'Paid Amount', key: 'paid_amount', width: 14 },
    { header: 'UTR Number', key: 'utr_number', width: 22 },
    { header: 'MSME Due Date', key: 'msme_due_date', width: 14 },
  ];
  invWs.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  invWs.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
  for (const inv of invoices) {
    const v = vendorMap[inv.vendor_id];
    invWs.addRow({
      invoice_date: inv.invoice_date,
      invoice_number: inv.invoice_number,
      vendor_name: v?.company_name || '-',
      vendor_gstin: inv.vendor_gstin || v?.gstin || '',
      is_msme: v?.is_msme ? 'YES' : 'NO',
      po_number: poMap[inv.po_id]?.po_number || '-',
      taxable_amount: Number(inv.taxable_amount || 0),
      tax_amount: Number(inv.tax_amount || 0),
      total_amount: Number(inv.total_amount || 0),
      match_status: inv.match_status,
      payment_status: inv.payment_status,
      paid_amount: Number(inv.paid_amount || 0),
      utr_number: inv.utr_number || '',
      msme_due_date: inv.msme_due_date || '',
    });
  }

  const dnWs = wb.addWorksheet('Debit_Notes_Returns');
  dnWs.columns = [
    { header: 'Issue Date', key: 'issue_date', width: 14 },
    { header: 'Debit Note No', key: 'debit_note_number', width: 18 },
    { header: 'Vendor Name', key: 'vendor_name', width: 26 },
    { header: 'Vendor GSTIN', key: 'gstin', width: 18 },
    { header: 'PO Number', key: 'po_number', width: 18 },
    { header: 'Reason', key: 'reason', width: 20 },
    { header: 'Taxable', key: 'taxable_amount', width: 14 },
    { header: 'GST', key: 'tax_amount', width: 12 },
    { header: 'Total', key: 'total_amount', width: 14 },
    { header: 'Status', key: 'status', width: 18 },
    { header: 'Settlement Ref', key: 'settlement_ref', width: 20 },
  ];
  dnWs.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  dnWs.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFB91C1C' } };
  for (const dn of debitNotes) {
    const v = vendorMap[dn.vendor_id];
    dnWs.addRow({
      issue_date: dn.issue_date,
      debit_note_number: dn.debit_note_number,
      vendor_name: v?.company_name || '-',
      gstin: v?.gstin || '',
      po_number: poMap[dn.po_id]?.po_number || '-',
      reason: dn.reason,
      taxable_amount: Number(dn.taxable_amount || 0),
      tax_amount: Number(dn.tax_amount || 0),
      total_amount: Number(dn.total_amount || 0),
      status: dn.status,
      settlement_ref: dn.settlement_ref || '',
    });
  }

  const buf = await wb.xlsx.writeBuffer();
  triggerDownload(buf, `Vendor_GST_Book_Pack_${new Date().toISOString().slice(0, 10)}.xlsx`);
}
