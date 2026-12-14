/**
 * SPC Workspace — Pure Indian GST & IST (Asia/Kolkata) Finance Utilities
 * Zero external runtime dependencies; safe for both Server Actions and Client Components.
 */

export const FINANCE_TIME_ZONE = 'Asia/Kolkata';

export const INDIAN_STATES = [
  { code: '01', name: 'Jammu and Kashmir' },
  { code: '02', name: 'Himachal Pradesh' },
  { code: '03', name: 'Punjab' },
  { code: '04', name: 'Chandigarh' },
  { code: '05', name: 'Uttarakhand' },
  { code: '06', name: 'Haryana' },
  { code: '07', name: 'Delhi' },
  { code: '08', name: 'Rajasthan' },
  { code: '09', name: 'Uttar Pradesh' },
  { code: '10', name: 'Bihar' },
  { code: '11', name: 'Sikkim' },
  { code: '12', name: 'Arunachal Pradesh' },
  { code: '13', name: 'Nagaland' },
  { code: '14', name: 'Manipur' },
  { code: '15', name: 'Mizoram' },
  { code: '16', name: 'Tripura' },
  { code: '17', name: 'Meghalaya' },
  { code: '18', name: 'Assam' },
  { code: '19', name: 'West Bengal' },
  { code: '20', name: 'Jharkhand' },
  { code: '21', name: 'Odisha' },
  { code: '22', name: 'Chhattisgarh' },
  { code: '23', name: 'Madhya Pradesh' },
  { code: '24', name: 'Gujarat' },
  { code: '26', name: 'Dadra and Nagar Haveli and Daman and Diu' },
  { code: '27', name: 'Maharashtra' },
  { code: '28', name: 'Andhra Pradesh (Old)' },
  { code: '29', name: 'Karnataka' },
  { code: '30', name: 'Goa' },
  { code: '31', name: 'Lakshadweep' },
  { code: '32', name: 'Kerala' },
  { code: '33', name: 'Tamil Nadu' },
  { code: '34', name: 'Puducherry' },
  { code: '35', name: 'Andaman and Nicobar Islands' },
  { code: '36', name: 'Telangana' },
  { code: '37', name: 'Andhra Pradesh' },
  { code: '38', name: 'Ladakh' },
  { code: '97', name: 'Other Territory' },
];

export const STATE_BY_CODE = Object.fromEntries(INDIAN_STATES.map((s) => [s.code, s.name]));

export const GST_RATES = [0, 5, 12, 18, 28];

export const DEFAULT_TAX_CODE_PRESETS = [
  { code_type: 'SAC', code: '998314', description: 'IT Design, Software Development & SaaS Services', supply_type: 'SERVICES', gst_rate: 18 },
  { code_type: 'SAC', code: '998315', description: 'Hosting, Cloud & IT Infrastructure Services', supply_type: 'SERVICES', gst_rate: 18 },
  { code_type: 'SAC', code: '998311', description: 'Management & Business Consulting Services', supply_type: 'SERVICES', gst_rate: 18 },
  { code_type: 'SAC', code: '998365', description: 'Digital Marketing & Advertising Services', supply_type: 'SERVICES', gst_rate: 18 },
  { code_type: 'SAC', code: '998422', description: 'Telecom, Calling & Messaging Services', supply_type: 'SERVICES', gst_rate: 18 },
  { code_type: 'HSN', code: '8471', description: 'Computers, Hardware & Electronic Equipment', supply_type: 'GOODS', gst_rate: 18 },
  { code_type: 'HSN', code: '8432', description: 'Agricultural & Industrial Machinery', supply_type: 'GOODS', gst_rate: 12 },
  { code_type: 'HSN', code: '4820', description: 'Office Stationery & Printed Material', supply_type: 'GOODS', gst_rate: 12 },
  { code_type: 'SAC', code: '997212', description: 'Commercial Office Rent', supply_type: 'SERVICES', gst_rate: 18 },
  { code_type: 'SAC', code: '9999', description: 'Exempt / Nil-Rated Supply', supply_type: 'SERVICES', gst_rate: 0 },
];

export const EXPENSE_CATEGORIES = [
  'Cloud & Hosting (Vercel / Supabase)',
  'AI & API Usage (OpenAI / Claude / Gemini)',
  'Telephony & WhatsApp API',
  'Software Subscriptions & Domains',
  'Office Rent & Electricity',
  'Salaries, Stipends & Freelancers',
  'Marketing & Advertising',
  'Travel & Conveyance',
  'Courier & Logistics',
  'Professional & CA Fees',
  'Office Supplies & Hardware',
  'Bank Charges & Gateway Fees',
  'Other Business Expense',
];

export const DOC_TYPE_META = {
  SALES_INVOICE: { label: 'Sales Tax Invoice', short: 'Sales Inv', prefix: 'INV', side: 'SALES', sign: 1 },
  CREDIT_NOTE: { label: 'Sales Credit Note', short: 'Credit Note', prefix: 'CN', side: 'SALES', sign: -1 },
  DEBIT_NOTE: { label: 'Sales Debit Note', short: 'Debit Note', prefix: 'DN', side: 'SALES', sign: 1 },
  PURCHASE_BILL: { label: 'Purchase Bill', short: 'Purchase', prefix: 'PB', side: 'PURCHASE', sign: 1 },
  PURCHASE_DEBIT_NOTE: { label: 'Purchase Debit Note', short: 'Pur. DN', prefix: 'PDN', side: 'PURCHASE', sign: -1 },
  PURCHASE_CREDIT_NOTE: { label: 'Purchase Credit Note', short: 'Pur. CN', prefix: 'PCN', side: 'PURCHASE', sign: 1 },
  EXPENSE_VOUCHER: { label: 'Expense Voucher', short: 'Expense', prefix: 'EXP', side: 'EXPENSE', sign: 1 },
};

export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

export function round2(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

export function normalizeGstin(raw) {
  return String(raw || '').trim().toUpperCase().replace(/\s+/g, '');
}

export function validateGstin(raw) {
  const cleaned = normalizeGstin(raw);
  if (!cleaned) return { valid: true, cleaned: '', stateCode: null, stateName: null, pan: null };
  if (!GSTIN_REGEX.test(cleaned)) {
    return { valid: false, cleaned, error: 'GSTIN must be 15 characters (e.g. 03ABCDE1234F1Z5).' };
  }
  const stateCode = cleaned.slice(0, 2);
  const stateName = STATE_BY_CODE[stateCode] || null;
  if (!stateName) {
    return { valid: false, cleaned, error: `Invalid Indian state code "${stateCode}" in GSTIN.` };
  }
  return { valid: true, cleaned, stateCode, stateName, pan: cleaned.slice(2, 12) };
}

export function resolveStateFromNameOrCode(input) {
  const raw = String(input || '').trim();
  if (!raw) return { code: '', name: '' };
  if (STATE_BY_CODE[raw]) return { code: raw, name: STATE_BY_CODE[raw] };
  const padded = raw.padStart(2, '0');
  if (STATE_BY_CODE[padded]) return { code: padded, name: STATE_BY_CODE[padded] };
  const lower = raw.toLowerCase();
  const match = INDIAN_STATES.find(
    (s) => s.name.toLowerCase() === lower || s.name.toLowerCase().includes(lower) || lower.includes(s.name.toLowerCase())
  );
  return match ? { code: match.code, name: match.name } : { code: '', name: raw };
}

export function getISTTodayISO(referenceDate = new Date()) {
  const d = referenceDate instanceof Date ? referenceDate : new Date(referenceDate);
  if (Number.isNaN(d.getTime())) return new Intl.DateTimeFormat('en-CA', { timeZone: FINANCE_TIME_ZONE }).format(new Date());
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: FINANCE_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

export function getISTMonthKey(referenceDate = new Date()) {
  return getISTTodayISO(referenceDate).slice(0, 7);
}

export function getISTFinancialYear(dateISO = null) {
  const iso = dateISO && /^\d{4}-\d{2}-\d{2}/.test(String(dateISO)) ? String(dateISO).slice(0, 10) : getISTTodayISO();
  const [yStr, mStr] = iso.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const startYear = month >= 4 ? year : year - 1;
  const endYear = startYear + 1;
  const fyShort = `${String(startYear).slice(-2)}-${String(endYear).slice(-2)}`;
  return {
    fyCode: `${startYear}-${String(endYear).slice(-2)}`,
    fyShort,
    startDate: `${startYear}-04-01`,
    endDate: `${endYear}-03-31`,
  };
}

export function formatISTDate(value) {
  if (!value) return '—';
  try {
    const raw = String(value);
    const d = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? new Date(`${raw}T00:00:00+05:30`) : new Date(raw);
    if (Number.isNaN(d.getTime())) return raw;
    return d.toLocaleDateString('en-IN', {
      timeZone: FINANCE_TIME_ZONE,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return String(value);
  }
}

export function formatINR(amount, { showSign = false } = {}) {
  const num = Number(amount || 0);
  if (!Number.isFinite(num)) return '₹0.00';
  const abs = Math.abs(num);
  const formatted = abs.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (num < 0) return `-₹${formatted}`;
  return showSign && num > 0 ? `+₹${formatted}` : `₹${formatted}`;
}

export function determineTaxRegime({
  sellerStateCode,
  placeOfSupplyStateCode,
  registrationType = 'REGULAR',
  counterpartyTreatment = 'REGISTERED_REGULAR',
  overrideRegime = null,
}) {
  if (overrideRegime && ['INTRA_STATE_CGST_SGST', 'INTER_STATE_IGST', 'EXPORT_ZERO', 'NON_GST'].includes(overrideRegime)) {
    return overrideRegime;
  }
  if (registrationType === 'UNREGISTERED' || registrationType === 'COMPOSITION') {
    return 'NON_GST';
  }
  if (counterpartyTreatment === 'OVERSEAS') {
    return 'EXPORT_ZERO';
  }
  if (counterpartyTreatment === 'SEZ') {
    return 'INTER_STATE_IGST';
  }
  const sCode = String(sellerStateCode || '').trim().padStart(2, '0');
  const pCode = String(placeOfSupplyStateCode || sCode || '').trim().padStart(2, '0');
  if (!sCode || !pCode || sCode === pCode) {
    return 'INTRA_STATE_CGST_SGST';
  }
  return 'INTER_STATE_IGST';
}

export function determineGstCategory({ counterpartyGstin, counterpartyTreatment, taxRegime, totalAmount = 0, isReverseCharge = false }) {
  if (taxRegime === 'NON_GST') return 'NON_GST';
  if (isReverseCharge) return 'RCM';
  if (counterpartyTreatment === 'OVERSEAS' || taxRegime === 'EXPORT_ZERO') return 'EXPORT';
  if (counterpartyTreatment === 'SEZ') return 'SEZ';
  const cleaned = normalizeGstin(counterpartyGstin);
  if (cleaned && GSTIN_REGEX.test(cleaned)) return 'B2B';
  if (taxRegime === 'INTER_STATE_IGST' && Number(totalAmount) > 250000) return 'B2CL';
  return 'B2CS';
}

export function calculateDocumentTotals({
  lines = [],
  sellerStateCode = '03',
  placeOfSupplyStateCode = null,
  registrationType = 'REGULAR',
  counterpartyTreatment = 'REGISTERED_REGULAR',
  taxRegimeOverride = null,
  tdsAmount = 0,
  autoRoundOff = false,
}) {
  const taxRegime = determineTaxRegime({
    sellerStateCode,
    placeOfSupplyStateCode,
    registrationType,
    counterpartyTreatment,
    overrideRegime: taxRegimeOverride,
  });

  let subtotal = 0;
  let totalDiscount = 0;
  let totalTaxable = 0;
  let totalCgst = 0;
  let totalSgst = 0;
  let totalIgst = 0;
  let totalCess = 0;

  const computedLines = (Array.isArray(lines) ? lines : []).map((raw, idx) => {
    const qty = Math.max(0, Number(raw.quantity ?? 1) || 0);
    const rate = Math.max(0, Number(raw.unit_price ?? 0) || 0);
    const gross = round2(qty * rate);
    const discount = Math.min(gross, Math.max(0, round2(Number(raw.discount_amount ?? 0) || 0)));
    const taxable = round2(gross - discount);
    const gstRate = taxRegime === 'NON_GST' || taxRegime === 'EXPORT_ZERO'
      ? 0
      : Math.max(0, Math.min(40, Number(raw.gst_rate ?? 0) || 0));
    const cessRate = taxRegime === 'NON_GST' || taxRegime === 'EXPORT_ZERO'
      ? 0
      : Math.max(0, Math.min(100, Number(raw.cess_rate ?? 0) || 0));

    let cgst = 0;
    let sgst = 0;
    let igst = 0;
    const totalGst = round2((taxable * gstRate) / 100);
    const cess = round2((taxable * cessRate) / 100);

    if (taxRegime === 'INTRA_STATE_CGST_SGST') {
      cgst = round2(totalGst / 2);
      sgst = round2(totalGst - cgst);
    } else if (taxRegime === 'INTER_STATE_IGST') {
      igst = totalGst;
    }

    const lineTotal = round2(taxable + cgst + sgst + igst + cess);

    subtotal = round2(subtotal + gross);
    totalDiscount = round2(totalDiscount + discount);
    totalTaxable = round2(totalTaxable + taxable);
    totalCgst = round2(totalCgst + cgst);
    totalSgst = round2(totalSgst + sgst);
    totalIgst = round2(totalIgst + igst);
    totalCess = round2(totalCess + cess);

    return {
      line_no: idx + 1,
      item_name: String(raw.item_name || '').trim() || 'Item',
      description: String(raw.description || '').trim() || null,
      tax_code_id: raw.tax_code_id || null,
      hsn_sac_code: String(raw.hsn_sac_code || '').trim().toUpperCase() || null,
      quantity: qty,
      uom: String(raw.uom || 'NOS').trim().toUpperCase() || 'NOS',
      unit_price: round2(rate),
      discount_amount: discount,
      taxable_amount: taxable,
      gst_rate: gstRate,
      cgst_amount: cgst,
      sgst_amount: sgst,
      igst_amount: igst,
      cess_amount: cess,
      line_total: lineTotal,
      itc_eligible: raw.itc_eligible !== false,
    };
  });

  const rawGrandTotal = round2(totalTaxable + totalCgst + totalSgst + totalIgst + totalCess);
  const roundedTotal = autoRoundOff ? Math.round(rawGrandTotal) : rawGrandTotal;
  const roundOffAmount = round2(roundedTotal - rawGrandTotal);
  const cleanTds = Math.max(0, round2(Number(tdsAmount || 0) || 0));

  return {
    tax_regime: taxRegime,
    lines: computedLines,
    subtotal_amount: subtotal,
    discount_amount: totalDiscount,
    taxable_amount: totalTaxable,
    cgst_amount: totalCgst,
    sgst_amount: totalSgst,
    igst_amount: totalIgst,
    cess_amount: totalCess,
    total_tax: round2(totalCgst + totalSgst + totalIgst + totalCess),
    round_off_amount: roundOffAmount,
    tds_amount: cleanTds,
    total_amount: round2(roundedTotal),
  };
}

const ONES = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
  'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
  'Seventeen', 'Eighteen', 'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function twoDigitsToWords(n) {
  if (n < 20) return ONES[n];
  const t = Math.floor(n / 10);
  const o = n % 10;
  return `${TENS[t]}${o ? ' ' + ONES[o] : ''}`.trim();
}

function intToIndianWords(num) {
  if (num === 0) return 'Zero';
  let n = Math.floor(Math.abs(num));
  const parts = [];
  const crore = Math.floor(n / 10000000);
  n %= 10000000;
  const lakh = Math.floor(n / 100000);
  n %= 100000;
  const thousand = Math.floor(n / 1000);
  n %= 1000;
  const hundred = Math.floor(n / 100);
  const rem = n % 100;

  if (crore) parts.push(`${intToIndianWords(crore)} Crore`);
  if (lakh) parts.push(`${twoDigitsToWords(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigitsToWords(thousand)} Thousand`);
  if (hundred) parts.push(`${ONES[hundred]} Hundred`);
  if (rem) parts.push(twoDigitsToWords(rem));
  return parts.join(' ').trim();
}

export function amountToIndianWords(amount) {
  const num = round2(Math.abs(Number(amount || 0)));
  const rupees = Math.floor(num);
  const paise = Math.round((num - rupees) * 100);
  const rupeePart = `${intToIndianWords(rupees)} Rupees`;
  if (paise > 0) {
    return `${rupeePart} and ${twoDigitsToWords(paise)} Paise Only`;
  }
  return `${rupeePart} Only`;
}
