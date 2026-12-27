import { createHash } from 'node:crypto';

export const SAAS_IST_TZ = 'Asia/Kolkata';
export const SAAS_IST_OFFSET_MS = 330 * 60 * 1000;
export const DAY_MS = 86_400_000;

export function assertPaise(value, label = 'Amount', { min = 0, max = 100_000_000_000 } = {}) {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${label} must be an integer paise value between ${min} and ${max}.`);
  }
  return value;
}

export function rupeesToPaise(value, label = 'Amount') {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') {
    throw new Error(`${label} is required.`);
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0 || num > 1_000_000_000) {
    throw new Error(`${label} must be a valid non-negative rupee amount.`);
  }
  const str = String(value).trim();
  if (/^\d+(\.\d{1,2})?$/.test(str)) {
    const [whole, frac = ''] = str.split('.');
    return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  }
  const rounded = Math.round(num * 100);
  if (Math.abs(rounded - num * 100) > 1e-4) {
    throw new Error(`${label} supports at most 2 decimal places.`);
  }
  return assertPaise(rounded, label);
}

export function paiseToRupees(paise) {
  return Number(BigInt(Math.round(Number(paise) || 0))) / 100;
}

export function formatPaiseINR(paise) {
  const safe = Number(paise || 0);
  const abs = Math.abs(safe) / 100;
  const formatted = new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: safe % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(abs);
  return safe < 0 ? `-${formatted}` : formatted;
}

export function proratePaise(fullTermPaise, remainingDays, totalDays) {
  assertPaise(fullTermPaise, 'Full term amount', { min: 0 });
  if (!Number.isSafeInteger(totalDays) || totalDays < 1 || totalDays > 4000) {
    throw new Error('Total term days must be a valid positive integer.');
  }
  if (!Number.isSafeInteger(remainingDays) || remainingDays < 0 || remainingDays > totalDays) {
    throw new Error('Remaining days must be between 0 and total term days.');
  }
  if (remainingDays === 0 || fullTermPaise === 0) return 0;
  if (remainingDays === totalDays) return fullTermPaise;
  return Number((BigInt(fullTermPaise) * BigInt(remainingDays) + BigInt(Math.floor(totalDays / 2))) / BigInt(totalDays));
}

export function percentOfPaise(amountPaise, percent) {
  assertPaise(amountPaise, 'Base amount', { min: 0 });
  const bps = Math.round(Number(percent || 0) * 100);
  if (!Number.isSafeInteger(bps) || bps < 0 || bps > 10000) {
    throw new Error('Percent must be between 0 and 100.');
  }
  return Number((BigInt(amountPaise) * BigInt(bps) + 5000n) / 10000n);
}

/**
 * IST calendar date helpers (Asia/Kolkata, UTC+05:30).
 */
export function getIstParts(dateInput = new Date()) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) throw new Error('Invalid date.');
  const shifted = new Date(d.getTime() + SAAS_IST_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1, // 1..12
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    second: shifted.getUTCSeconds(),
  };
}

export function istDateKey(dateInput = new Date()) {
  const { year, month, day } = getIstParts(dateInput);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function istDayNumber(dateInput = new Date()) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) throw new Error('Invalid date.');
  return Math.floor((d.getTime() + SAAS_IST_OFFSET_MS) / DAY_MS);
}

export function isLeapYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year, month1To12) {
  if (month1To12 === 2) return isLeapYear(year) ? 29 : 28;
  return [4, 6, 9, 11].includes(month1To12) ? 30 : 31;
}

export function istStartOfDay(dateKey) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey))) throw new Error('Invalid IST date key.');
  const d = new Date(`${dateKey}T00:00:00.000+05:30`);
  if (Number.isNaN(d.getTime()) || istDateKey(d) !== dateKey) throw new Error('Invalid IST calendar date.');
  return d;
}

export function istEndOfDay(dateKey) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey))) throw new Error('Invalid IST date key.');
  const d = new Date(`${dateKey}T23:59:59.999+05:30`);
  if (Number.isNaN(d.getTime()) || istDateKey(d) !== dateKey) throw new Error('Invalid IST calendar date.');
  return d;
}

/**
 * Adds months in IST with strict month-end clamping (e.g. Jan 31 + 1m -> Feb 28 / Feb 29 leap year).
 */
export function addMonthsIST(dateInput, months) {
  const count = Number(months);
  if (!Number.isSafeInteger(count) || count < 1 || count > 120) {
    throw new Error('Months must be an integer between 1 and 120.');
  }
  const src = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(src.getTime())) throw new Error('Invalid start date.');
  const p = getIstParts(src);
  const totalMonths = (p.year * 12) + (p.month - 1) + count;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12) + 1;
  const targetDay = Math.min(p.day, daysInMonth(targetYear, targetMonth));
  const ms = Date.UTC(targetYear, targetMonth - 1, targetDay, p.hour, p.minute, p.second, src.getUTCMilliseconds()) - SAAS_IST_OFFSET_MS;
  return new Date(ms);
}

/**
 * Actual inclusive calendar day count between two timestamps in IST (half-open [start, end)).
 */
export function computeIstTermDays(startInput, endInput, referenceNow = new Date()) {
  const start = new Date(startInput);
  const end = new Date(endInput);
  const now = new Date(referenceNow);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end.getTime() <= start.getTime()) {
    throw new Error('Invalid subscription term range.');
  }
  const startDay = istDayNumber(start);
  const endDay = istDayNumber(end);
  const nowDay = istDayNumber(now);
  const rawSpan = endDay - startDay;
  // Exact midnight-to-midnight spans use endDay - 1; same-time-of-day mid-day timestamps use endDay - startDay
  const lastDay = rawSpan > 0 && (end.getTime() - start.getTime()) % DAY_MS === 0 ? endDay - 1 : istDayNumber(new Date(end.getTime() - 1));
  const totalDays = Math.max(1, Math.min(rawSpan > 0 ? rawSpan : 1, lastDay - startDay + 1));
  const remainingDays = Math.max(0, Math.min(totalDays, startDay + totalDays - nowDay));
  return { totalDays, remainingDays };
}

export function getIstFinancialYear(dateInput = new Date()) {
  const { year, month } = getIstParts(dateInput);
  if (month >= 4) {
    return `${year}-${String((year + 1) % 100).padStart(2, '0')}`;
  }
  return `${year - 1}-${String(year % 100).padStart(2, '0')}`;
}

export const GST_STATE_CODES = {
  '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh',
  '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan',
  '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim', '12': 'Arunachal Pradesh',
  '13': 'Nagaland', '14': 'Manipur', '15': 'Mizoram', '16': 'Tripura',
  '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand',
  '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh', '24': 'Gujarat',
  '26': 'Dadra and Nagar Haveli and Daman and Diu', '27': 'Maharashtra', '29': 'Karnataka',
  '30': 'Goa', '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu',
  '34': 'Puducherry', '35': 'Andaman and Nicobar Islands', '36': 'Telangana',
  '37': 'Andhra Pradesh', '38': 'Ladakh',
};

export function validateGstin(raw) {
  const clean = String(raw || '').trim().toUpperCase();
  if (!clean) return { valid: true, value: '', stateCode: '' };
  const ok = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(clean);
  return { valid: ok, value: clean, stateCode: ok ? clean.slice(0, 2) : '' };
}

export function resolveStateCodeFromName(stateName = '') {
  const needle = String(stateName || '').trim().toLowerCase();
  if (!needle) return '';
  if (/^\d{2}$/.test(needle) && GST_STATE_CODES[needle]) return needle;
  for (const [code, name] of Object.entries(GST_STATE_CODES)) {
    if (name.toLowerCase() === needle) return code;
  }
  return '';
}

/**
 * Computes Indian GST breakdown strictly in integer paise.
 * Never hardcodes GST applicability — reads Master Admin taxConfig.
 */
export function calculateGstPaise({
  taxablePaise,
  taxConfig = null,
  buyerGstin = '',
  buyerState = '',
  exempt = false,
}) {
  assertPaise(taxablePaise, 'Taxable value', { min: 0 });
  const cfg = taxConfig || {};
  const gstinCheck = validateGstin(buyerGstin);
  const buyerType = gstinCheck.valid && gstinCheck.value ? 'B2B' : 'B2C';
  const sellerStateCode = String(cfg.seller_state_code || '').trim() || validateGstin(cfg.seller_gstin).stateCode;
  const buyerStateCode = gstinCheck.stateCode || resolveStateCodeFromName(buyerState) || '';
  const placeOfSupplyState = buyerStateCode ? (GST_STATE_CODES[buyerStateCode] || buyerStateCode) : (String(buyerState || '').trim() || cfg.seller_state_name || '');

  if (exempt) {
    return {
      gstMode: 'EXEMPT',
      gstRate: 0,
      buyerType,
      placeOfSupplyState,
      sellerStateCode,
      buyerStateCode,
      taxablePaise,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
      totalTaxPaise: 0,
      roundOffPaise: 0,
      totalPaise: taxablePaise,
    };
  }

  const gstEnabled = cfg.gst_enabled === true;
  const gstRate = gstEnabled ? Number(cfg.default_gst_rate ?? 18) : 0;
  if (!gstEnabled || !(gstRate > 0)) {
    return {
      gstMode: 'NON_GST',
      gstRate: 0,
      buyerType,
      placeOfSupplyState,
      sellerStateCode,
      buyerStateCode,
      taxablePaise,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
      totalTaxPaise: 0,
      roundOffPaise: 0,
      totalPaise: taxablePaise,
    };
  }

  const isIntraState = Boolean(sellerStateCode && buyerStateCode && sellerStateCode === buyerStateCode);
  const totalTaxPaise = percentOfPaise(taxablePaise, gstRate);
  let cgstPaise = 0;
  let sgstPaise = 0;
  let igstPaise = 0;
  let gstMode = 'IGST';

  if (isIntraState) {
    gstMode = 'CGST_SGST';
    cgstPaise = Math.floor(totalTaxPaise / 2);
    sgstPaise = totalTaxPaise - cgstPaise;
  } else {
    gstMode = 'IGST';
    igstPaise = totalTaxPaise;
  }

  const rawTotal = taxablePaise + totalTaxPaise;
  const roundOffEnabled = cfg.round_off_enabled !== false;
  let roundOffPaise = 0;
  if (roundOffEnabled && rawTotal > 0) {
    const roundedRupeePaise = Math.round(rawTotal / 100) * 100;
    roundOffPaise = roundedRupeePaise - rawTotal;
  }
  const totalPaise = Math.max(0, rawTotal + roundOffPaise);

  return {
    gstMode,
    gstRate,
    buyerType,
    placeOfSupplyState,
    sellerStateCode,
    buyerStateCode,
    taxablePaise,
    cgstPaise,
    sgstPaise,
    igstPaise,
    totalTaxPaise,
    roundOffPaise,
    totalPaise,
  };
}

export function stableQuoteFingerprint(payload) {
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
