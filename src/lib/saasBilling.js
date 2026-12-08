export const SAAS_TIME_ZONE = 'Asia/Kolkata';
export const SAAS_CYCLE_MONTHS = { MONTHLY: 1, QUARTERLY: 3, HALF_YEARLY: 6, YEARLY: 12 };
export const SAAS_INTERNAL_KEYS = new Set(['SAAS_PRICING_CONFIG', 'TENANT_BILLING_HISTORY', 'TELEPHONY_CONFIG', 'SMTP_SERVER_LIMIT']);

export function saasNumber(value, label, { min = 0, max = 1e9, integer = false } = {}) {
  if (value === '' || value === null || value === undefined || typeof value === 'boolean') throw new Error(`${label} is required.`);
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max || (integer && !Number.isInteger(parsed))) {
    throw new Error(`${label} must be ${integer ? 'a whole number' : 'a number'} between ${min} and ${max}.`);
  }
  return parsed;
}

export function saasDateKey(value = new Date()) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error('Invalid date.');
  return new Intl.DateTimeFormat('en-CA', { timeZone: SAAS_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

export function saasEndOfDay(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value))) throw new Error('Choose a valid expiry date.');
  const date = new Date(`${value}T23:59:59.999+05:30`);
  if (Number.isNaN(date.getTime()) || saasDateKey(date) !== value) throw new Error('Choose a valid expiry date.');
  return date;
}

export function saasAddMonths(value, months) {
  const count = saasNumber(months, 'Months', { min: 1, max: 120, integer: true });
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error('Invalid subscription date.');
  const ist = new Date(date.getTime() + 330 * 60 * 1000);
  const day = ist.getUTCDate();
  ist.setUTCDate(1);
  ist.setUTCMonth(ist.getUTCMonth() + count);
  const end = new Date(ist);
  end.setUTCMonth(end.getUTCMonth() + 1);
  end.setUTCDate(0);
  ist.setUTCDate(Math.min(day, end.getUTCDate()));
  return new Date(ist.getTime() - 330 * 60 * 1000);
}

export function calculateSaasPrice({ items, seats, months, discountPercent = 0, dealPrice = null }) {
  const seatCount = saasNumber(seats, 'Seats', { min: 1, max: 100000, integer: true });
  const monthCount = saasNumber(months, 'Months', { min: 1, max: 120, integer: true });
  const discount = saasNumber(discountPercent, 'Discount', { max: 100 });
  const selected = items.filter(p => p.is_active !== false && !SAAS_INTERNAL_KEYS.has(p.process_code));
  const rate = selected.reduce((sum, p) => sum + saasNumber(p.monthly_rate_per_user, 'Module rate'), 0);
  const gross = Math.round(rate * seatCount * monthCount * 100) / 100;
  const discountAmount = Math.round(gross * discount) / 100;
  const amount = dealPrice === null || dealPrice === undefined || dealPrice === ''
    ? Math.round((gross - discountAmount) * 100) / 100 : saasNumber(dealPrice, 'Agreed amount');
  return { rate, gross, discountAmount, amount };
}

export function saasInvoiceAmounts(amount, gstType = 'IGST') {
  const base = Math.round(saasNumber(amount, 'Amount') * 100) / 100;
  if (!['IGST', 'CGST_SGST', 'NON_GST'].includes(gstType)) throw new Error('Choose a valid GST mode.');
  const tax = gstType === 'NON_GST' ? 0 : Math.round(base * 18) / 100;
  return { amount: base, gst_type: gstType, gst_rate: gstType === 'NON_GST' ? 0 : 18, tax_amount: tax, total_payable: Math.round((base + tax) * 100) / 100 };
}

export function saasInvoiceTotals(amount, gstType = 'IGST', savedInvoice = null) {
  const calculated = saasInvoiceAmounts(amount, gstType);
  const tax = savedInvoice?.tax_amount != null ? Number(savedInvoice.tax_amount) : calculated.tax_amount;
  const total = savedInvoice?.total_payable != null ? Number(savedInvoice.total_payable) : calculated.total_payable;
  const cgst = Math.round(tax * 50) / 100;
  return { ...calculated, tax_amount: tax, total_payable: total, cgst, sgst: Math.round((tax - cgst) * 100) / 100 };
}

export function computeRenewalPeriodDates(currentValidUntil, months, referenceNow = new Date()) {
  const monthCount = saasNumber(months, 'Months', { min: 1, max: 120, integer: true });
  const nowDate = referenceNow instanceof Date ? referenceNow : new Date(referenceNow);
  const curMs = currentValidUntil ? new Date(currentValidUntil).getTime() : NaN;
  const startDate = Number.isFinite(curMs) && curMs > nowDate.getTime() ? new Date(curMs) : nowDate;
  const endDate = saasAddMonths(startDate, monthCount);
  return {
    startDate: startDate.toISOString(),
    endDate: endDate.toISOString()
  };
}

function saasSubtractMonths(value, months) {
  const count = saasNumber(months, 'Months', { min: 1, max: 120, integer: true });
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const ist = new Date(date.getTime() + 330 * 60 * 1000);
  const day = ist.getUTCDate();
  ist.setUTCDate(1);
  ist.setUTCMonth(ist.getUTCMonth() - count);
  const end = new Date(ist);
  end.setUTCMonth(end.getUTCMonth() + 1);
  end.setUTCDate(0);
  ist.setUTCDate(Math.min(day, end.getUTCDate()));
  return new Date(ist.getTime() - 330 * 60 * 1000);
}

export function resolveSaasInvoicePeriodAndDiscount(inv, fallbackSub = null) {
  if (!inv || typeof inv !== 'object') {
    return { startDate: null, endDate: null, grossAmount: 0, discountAmount: 0, discountPercent: 0, netAmount: 0 };
  }
  const netAmount = Math.max(0, Math.round(Number(inv.amount ?? 0) * 100) / 100);
  const opOrCat = String(inv.operation || inv.category || '').toUpperCase();
  const months = Number(inv.months_added || 0);

  let startDate = inv.valid_from || null;
  let endDate = inv.valid_until || null;

  if (!startDate && (opOrCat === 'RENEWAL_PROFORMA') && months > 0) {
    const validMs = endDate ? new Date(endDate).getTime() : NaN;
    const createdMs = inv.created_at ? new Date(inv.created_at).getTime() : Date.now();
    const baseMs = Number.isFinite(validMs) && validMs > createdMs ? validMs : createdMs;
    const period = computeRenewalPeriodDates(new Date(baseMs).toISOString(), months, new Date(baseMs));
    startDate = period.startDate;
    endDate = period.endDate;
  } else if (!startDate && (opOrCat === 'RENEWAL' || opOrCat === 'RENEWAL_PAYMENT') && endDate && months > 0) {
    const derivedStart = saasSubtractMonths(endDate, months);
    startDate = derivedStart ? derivedStart.toISOString() : (inv.created_at || null);
  } else if (!startDate && endDate) {
    startDate = inv.created_at || fallbackSub?.start_date || null;
  } else if (!startDate && !endDate && fallbackSub) {
    startDate = fallbackSub.start_date || inv.created_at || null;
    endDate = fallbackSub.valid_until || null;
  }

  const items = Array.isArray(inv.line_items) ? inv.line_items : [];
  const hasExplicitLineGross = items.some(li => li.gross_amount != null);
  const lineGrossSum = items.reduce((sum, li) => {
    if (li.gross_amount != null) return sum + Number(li.gross_amount || 0);
    if (li.days_remaining) return sum + Number(li.net_amount || 0);
    const calc = Number(li.rate_per_user || 0) * Number(li.seats || 0) * Number(li.months || months || 1);
    return sum + (Number.isFinite(calc) ? calc : 0);
  }, 0);

  const rawDiscPct = Number(inv.discount_percent || 0);
  let grossAmount = Number(inv.gross_amount) > 0 ? Math.round(Number(inv.gross_amount) * 100) / 100 : 0;
  if (!(grossAmount > 0)) {
    if (lineGrossSum > 0 && (hasExplicitLineGross || lineGrossSum >= netAmount)) {
      grossAmount = Math.round(lineGrossSum * 100) / 100;
    } else if (rawDiscPct > 0 && rawDiscPct < 100 && netAmount > 0) {
      grossAmount = Math.round((netAmount / (1 - rawDiscPct / 100)) * 100) / 100;
    } else {
      grossAmount = netAmount;
    }
  }
  if (grossAmount < netAmount) grossAmount = netAmount;

  const discountAmount = inv.discount_amount != null
    ? Math.max(0, Math.round(Number(inv.discount_amount) * 100) / 100)
    : Math.max(0, Math.round((grossAmount - netAmount) * 100) / 100);
  const discountPercent = grossAmount > 0 && discountAmount > 0
    ? (rawDiscPct > 0 && Math.abs((grossAmount * (1 - rawDiscPct / 100)) - netAmount) < 1
      ? rawDiscPct
      : Math.round((discountAmount / grossAmount) * 10000) / 100)
    : rawDiscPct;

  return { startDate, endDate, grossAmount, discountAmount, discountPercent, netAmount };
}

export const DEFAULT_SAAS_SELLER_PROFILE = {
  company_name: 'SUPUJA CREATIONS',
  tagline: 'SPC Workspace • Enterprise SaaS & Cloud Solutions',
  gstin: '',
  cin_pan: '',
  address: '',
  support_email: '',
  support_phone: '',
  account_name: '',
  bank_name: '',
  account_number: '',
  ifsc_code: '',
  upi_vpa: ''
};

export function normalizeSaasSellerProfile(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const str = (v, max = 160) => String(v ?? '').trim().slice(0, max);
  return {
    company_name: str(src.company_name, 120) || DEFAULT_SAAS_SELLER_PROFILE.company_name,
    tagline: str(src.tagline, 180) || DEFAULT_SAAS_SELLER_PROFILE.tagline,
    gstin: str(src.gstin, 32).toUpperCase(),
    cin_pan: str(src.cin_pan, 40).toUpperCase(),
    address: str(src.address, 260),
    support_email: str(src.support_email, 120),
    support_phone: str(src.support_phone, 32),
    account_name: str(src.account_name, 120),
    bank_name: str(src.bank_name, 120),
    account_number: str(src.account_number, 64),
    ifsc_code: str(src.ifsc_code, 32).toUpperCase(),
    upi_vpa: str(src.upi_vpa, 120)
  };
}
