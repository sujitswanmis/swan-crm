import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { compile, load } from './saas-access.test.mjs';

const money = load(await compile('src/lib/saasMoney.js'), { 'node:crypto': crypto });
const invoices = load(await compile('src/lib/saasInvoices.js'), { '@/lib/saasMoney': money });

test('IST leap-year, month-end clamping, and financial-year boundaries are exact', () => {
  assert.equal(money.isLeapYear(2024), true);
  assert.equal(money.isLeapYear(2028), true);
  assert.equal(money.isLeapYear(2026), false);
  assert.equal(money.daysInMonth(2028, 2), 29);
  assert.equal(money.daysInMonth(2026, 2), 28);

  const jan31_2026 = new Date('2026-01-31T10:00:00+05:30');
  assert.equal(money.istDateKey(money.addMonthsIST(jan31_2026, 1)), '2026-02-28');
  const jan31_2028 = new Date('2028-01-31T10:00:00+05:30');
  assert.equal(money.istDateKey(money.addMonthsIST(jan31_2028, 1)), '2028-02-29');

  assert.equal(money.getIstFinancialYear(new Date('2026-03-31T23:59:00+05:30')), '2025-26');
  assert.equal(money.getIstFinancialYear(new Date('2026-04-01T00:00:00+05:30')), '2026-27');
});

test('GST splits CGST+SGST intra-state, IGST inter-state, respects round-off and non-GST mode', () => {
  const cfg = { gst_enabled: true, default_gst_rate: 18, seller_state_code: '03', seller_state_name: 'Punjab', round_off_enabled: true };
  const intra = money.calculateGstPaise({ taxablePaise: 10033, taxConfig: cfg, buyerGstin: '03AABCU9603R1ZM' });
  assert.equal(intra.gstMode, 'CGST_SGST');
  assert.equal(intra.buyerType, 'B2B');
  assert.equal(intra.cgstPaise + intra.sgstPaise, intra.totalTaxPaise);
  assert.equal(intra.totalPaise % 100, 0);

  const inter = money.calculateGstPaise({ taxablePaise: 50000, taxConfig: cfg, buyerState: 'Maharashtra' });
  assert.equal(inter.gstMode, 'IGST');
  assert.equal(inter.buyerType, 'B2C');
  assert.equal(inter.igstPaise, 9000);
  assert.equal(inter.totalPaise, 59000);

  const nonGst = money.calculateGstPaise({ taxablePaise: 50000, taxConfig: { gst_enabled: false }, buyerState: 'Punjab' });
  assert.equal(nonGst.gstMode, 'NON_GST');
  assert.equal(nonGst.totalPaise, 50000);
});

test('HTML/PDF invoice renderer strictly escapes buyer/seller XSS payloads', () => {
  const html = invoices.renderBillingDocumentHtml({
    doc_type: 'TAX_INVOICE',
    doc_number: 'SPC/2026-27/TI/000001',
    fy_code: '2026-27',
    status: 'PAID',
    buyer_type: 'B2B',
    gst_mode: 'IGST',
    gst_rate: 18,
    taxable_paise: 100000,
    igst_paise: 18000,
    total_paise: 118000,
    seller_snapshot: { legal_name: 'SUPUJA <script>alert(1)</script>' },
    buyer_snapshot: { company_name: 'Acme & Co "Test"' },
    line_items_json: [{ label: 'Pro Plan', quantity: 1, ratePaise: 100000, amountPaise: 100000 }],
  });
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /SPC\/2026-27\/TI\/000001/);
});

test('actual multipage PDF is readable by an independent PDF parser', async()=>{
  const {default:sharp} = await import('sharp');
  const {PDFParse}=await import('pdf-parse');
  const bytes=await invoices.renderBillingPdf({
    doc_type:'TAX_INVOICE',doc_number:'SPC/FY/001',fy_code:'2026-27',status:'PAID',issued_at:new Date(),
    seller_snapshot:{legal_name:'Seller & Co'},buyer_snapshot:{company_name:'Test Company'},
    line_items_json:Array.from({length:31},()=>({label:'Usage & <test>',quantity:1,amountPaise:100})),
    taxable_paise:3100,total_paise:3100,
  },sharp);
  assert.equal(bytes.subarray(0,5).toString(),'%PDF-');
  const pdf=new PDFParse({data:new Uint8Array(bytes)});
  try { assert.equal((await pdf.getInfo()).total,2); }
  finally { await pdf.destroy(); }
});
