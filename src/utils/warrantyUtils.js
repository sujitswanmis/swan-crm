/**
 * Warranty Calculation Utility strictly in Indian Standard Time (IST, UTC+5:30)
 */

const DAY_MS = 1000 * 60 * 60 * 24;

function getTodayIST() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date());
  const y = Number(parts.find(p => p.type === 'year')?.value);
  const m = Number(parts.find(p => p.type === 'month')?.value);
  const d = Number(parts.find(p => p.type === 'day')?.value);
  return { y, m, d };
}

function parseDatePartsIST(purchaseDateStr) {
  if (!purchaseDateStr) return null;
  const raw = String(purchaseDateStr).trim();
  const ymd = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (ymd) {
    const y = Number(ymd[1]);
    const m = Number(ymd[2]);
    const d = Number(ymd[3]);
    const check = new Date(Date.UTC(y, m - 1, d));
    if (check.getUTCFullYear() === y && check.getUTCMonth() === m - 1 && check.getUTCDate() === d) {
      return { y, m, d };
    }
    return null;
  }
  const dmy = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    const d = Number(dmy[1]);
    const m = Number(dmy[2]);
    const y = Number(dmy[3]);
    const check = new Date(Date.UTC(y, m - 1, d));
    if (check.getUTCFullYear() === y && check.getUTCMonth() === m - 1 && check.getUTCDate() === d) {
      return { y, m, d };
    }
    return null;
  }
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(parsed);
  return {
    y: Number(parts.find(p => p.type === 'year')?.value),
    m: Number(parts.find(p => p.type === 'month')?.value),
    d: Number(parts.find(p => p.type === 'day')?.value)
  };
}

function addMonthsClamped(y, m, d, monthsToAdd) {
  const totalMonths = (y * 12) + (m - 1) + monthsToAdd;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonthIndex = ((totalMonths % 12) + 12) % 12; // 0..11
  const lastDayOfTargetMonth = new Date(Date.UTC(targetYear, targetMonthIndex + 1, 0)).getUTCDate();
  const targetDay = Math.min(d, lastDayOfTargetMonth);
  return { y: targetYear, m: targetMonthIndex + 1, d: targetDay };
}

function formatYMD({ y, m, d }) {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function calculateWarrantyStatus(purchaseDateStr, warrantyMonths = 12) {
  if (!purchaseDateStr) {
    return {
      status: 'UNKNOWN',
      label: 'Unknown',
      expiryDate: null,
      daysRemaining: 0,
      color: '#94a3b8'
    };
  }

  try {
    const start = parseDatePartsIST(purchaseDateStr);
    if (!start) {
      return { status: 'UNKNOWN', label: 'Invalid Date', expiryDate: null, daysRemaining: 0, color: '#94a3b8' };
    }

    const months = Number(warrantyMonths) || 12;
    const expiry = addMonthsClamped(start.y, start.m, start.d, months);
    const today = getTodayIST();

    const expiryUtcMidnight = Date.UTC(expiry.y, expiry.m - 1, expiry.d);
    const todayUtcMidnight = Date.UTC(today.y, today.m - 1, today.d);
    const diffDays = Math.round((expiryUtcMidnight - todayUtcMidnight) / DAY_MS);
    const expiryFormatted = formatYMD(expiry);

    if (diffDays < 0) {
      return {
        status: 'EXPIRED',
        label: 'Expired',
        expiryDate: expiryFormatted,
        daysRemaining: 0,
        color: '#ef4444'
      };
    } else if (diffDays <= 30) {
      return {
        status: 'EXPIRING_SOON',
        label: `Expiring Soon (${diffDays}d left)`,
        expiryDate: expiryFormatted,
        daysRemaining: diffDays,
        color: '#f59e0b'
      };
    } else {
      return {
        status: 'ACTIVE',
        label: `Active (${diffDays}d left)`,
        expiryDate: expiryFormatted,
        daysRemaining: diffDays,
        color: '#10b981'
      };
    }
  } catch {
    return { status: 'UNKNOWN', label: 'Unknown', expiryDate: null, daysRemaining: 0, color: '#94a3b8' };
  }
}
