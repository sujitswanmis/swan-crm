/**
 * Multi-Frequency Checklist Helpers & Period Key Generators
 * Frequencies: DAILY, WEEKLY, FORTNIGHTLY (15 Days), MONTHLY, QUARTERLY, HALF_YEARLY (6 Months), YEARLY (1 Year)
 */

export const FREQUENCIES_CONFIG = [
  {
    id: 'DAILY',
    label: 'Daily',
    badgeColor: '#3b82f6',
    description: 'Every day recurring checklist',
    sortOrder: 1,
    icon: '☀️'
  },
  {
    id: 'WEEKLY',
    label: 'Weekly',
    badgeColor: '#10b981',
    description: 'Every week recurring checklist (Mon-Sun)',
    sortOrder: 2,
    icon: '🗓️'
  },
  {
    id: 'FORTNIGHTLY',
    label: '15 Days',
    badgeColor: '#8b5cf6',
    description: 'Bi-monthly / 15-day cycle (1-15 & 16-Month End)',
    sortOrder: 3,
    icon: '🌓'
  },
  {
    id: 'MONTHLY',
    label: 'Monthly',
    badgeColor: '#f59e0b',
    description: 'Once a month recurring checklist',
    sortOrder: 4,
    icon: '📆'
  },
  {
    id: 'QUARTERLY',
    label: 'Quarterly',
    badgeColor: '#ec4899',
    description: 'Every 3 months / quarterly checklist (Q1, Q2, Q3, Q4)',
    sortOrder: 5,
    icon: '📊'
  },
  {
    id: 'HALF_YEARLY',
    label: '6 Months',
    badgeColor: '#06b6d4',
    description: 'Half-yearly checklist (H1: Jan-Jun, H2: Jul-Dec)',
    sortOrder: 6,
    icon: '🏢'
  },
  {
    id: 'YEARLY',
    label: '1 Year',
    badgeColor: '#6366f1',
    description: 'Annual 1-year compliance & audit checklist',
    sortOrder: 7,
    icon: '🏆'
  }
];

export const DEFAULT_HOLIDAYS_LIST = [
  { date: '2026-01-26', name: 'Republic Day' },
  { date: '2026-03-04', name: 'Holi' },
  { date: '2026-03-21', name: 'Eid-ul-Fitr' },
  { date: '2026-04-14', name: 'Dr. Ambedkar Jayanti' },
  { date: '2026-05-01', name: 'May Day / Labour Day' },
  { date: '2026-05-28', name: 'Bakrid / Eid-al-Adha' },
  { date: '2026-08-15', name: 'Independence Day' },
  { date: '2026-10-02', name: 'Mahatma Gandhi Jayanti' },
  { date: '2026-10-20', name: 'Dussehra / Vijayadashami' },
  { date: '2026-11-08', name: 'Diwali / Deepavali' },
  { date: '2026-11-24', name: 'Guru Nanak Jayanti' },
  { date: '2026-12-25', name: 'Christmas Day' }
];

export function getISTDateParts(dateInput = new Date()) {
  try {
    const d = typeof dateInput === 'string' && dateInput.includes('T') ? new Date(dateInput) : (dateInput instanceof Date ? dateInput : new Date(dateInput));
    if (isNaN(d.getTime())) {
      const now = new Date();
      const formatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      });
      const [year, month, day] = formatter.format(now).split('-');
      return { year: parseInt(year, 10), month: parseInt(month, 10), day: parseInt(day, 10), yearStr: year, monthStr: month, dayStr: day, dateStr: `${year}-${month}-${day}` };
    }
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    });
    const dateStr = formatter.format(d);
    const [year, month, day] = dateStr.split('-');
    return {
      year: parseInt(year, 10),
      month: parseInt(month, 10),
      day: parseInt(day, 10),
      yearStr: year,
      monthStr: month,
      dayStr: day,
      dateStr
    };
  } catch (e) {
    const now = new Date();
    return {
      year: now.getFullYear(),
      month: now.getMonth() + 1,
      day: now.getDate(),
      yearStr: String(now.getFullYear()),
      monthStr: String(now.getMonth() + 1).padStart(2, '0'),
      dayStr: String(now.getDate()).padStart(2, '0'),
      dateStr: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
    };
  }
}

export function isDateHoliday(dateInput = new Date(), companyHolidays = null) {
  const { dateStr } = getISTDateParts(dateInput);
  if (!dateStr) return null;
  // If companyHolidays array is passed, strictly check within that configured list.
  // Only use DEFAULT_HOLIDAYS_LIST if companyHolidays is null/undefined.
  const list = Array.isArray(companyHolidays)
    ? companyHolidays
    : (companyHolidays === null || companyHolidays === undefined ? DEFAULT_HOLIDAYS_LIST : []);
  return list.find(h => h.date === dateStr && h.is_holiday !== false && h.is_holiday !== 'false') || null;
}

export function isDateSunday(dateInput = new Date()) {
  const { year, month, day } = getISTDateParts(dateInput);
  const istDate = createISTDate(year, month - 1, day, 12, 0, 0);
  return istDate.getDay() === 0;
}

export function normalizeBufferMinutes(val, fallback = 20) {
  if (val === undefined || val === null || val === '') return fallback;
  const n = parseInt(val, 10);
  if (isNaN(n) || n < 1) return fallback;
  return Math.min(1440, n);
}

export function parseTimeToMinutes(timeStr = '09:00', fallback = 540) {
  if (!timeStr || typeof timeStr !== 'string') return fallback;
  const parts = timeStr.trim().split(':');
  if (parts.length < 2) return fallback;
  const h = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  if (isNaN(h) || isNaN(m)) return fallback;
  return Math.max(0, Math.min(1439, h * 60 + m));
}

export function minutesToTimeStr(totalMinutes = 540) {
  const safe = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h = String(Math.floor(safe / 60)).padStart(2, '0');
  const m = String(safe % 60).padStart(2, '0');
  return `${h}:${m}`;
}

export function generateDefaultDailySlots(count = 1, shiftStart = null, shiftEnd = null) {
  const n = Math.max(1, Math.min(24, parseInt(count, 10) || 1));
  const hasShift = Boolean(shiftStart && shiftEnd);
  if (n === 1) {
    return [{ slot_id: 'S1', label: 'Daily Cutoff', due_time: hasShift ? shiftStart : '18:00' }];
  }
  if (n === 2) {
    const t1 = hasShift ? shiftStart : '10:30';
    const t2 = hasShift ? minutesToTimeStr(Math.max(parseTimeToMinutes(shiftStart, 540) + 60, parseTimeToMinutes(shiftEnd, 1110) - 30)) : '20:00';
    return [
      { slot_id: 'S1', label: 'Morning Slot', due_time: t1 },
      { slot_id: 'S2', label: 'Evening Slot', due_time: t2 }
    ];
  }
  if (n === 3 && !hasShift) {
    return [
      { slot_id: 'S1', label: 'Morning Opening', due_time: '10:00' },
      { slot_id: 'S2', label: 'Mid-Day Audit', due_time: '14:30' },
      { slot_id: 'S3', label: 'Evening Closing', due_time: '20:30' }
    ];
  }
  if (n === 4 && !hasShift) {
    return [
      { slot_id: 'S1', label: 'Morning Slot 1', due_time: '09:30' },
      { slot_id: 'S2', label: 'Mid-Day Slot 2', due_time: '13:00' },
      { slot_id: 'S3', label: 'Afternoon Slot 3', due_time: '16:30' },
      { slot_id: 'S4', label: 'Evening Slot 4', due_time: '20:00' }
    ];
  }
  const slots = [];
  const startMins = hasShift ? parseTimeToMinutes(shiftStart, 540) : 9 * 60;
  const endMins = hasShift ? Math.max(startMins + 60, parseTimeToMinutes(shiftEnd, 1110) - 30) : 21 * 60;
  const stepMins = n > 1 ? (endMins - startMins) / (hasShift ? Math.max(1, n - 1) : n) : 0;
  for (let i = 0; i < n; i++) {
    const slotNum = i + 1;
    const targetMins = startMins + i * stepMins;
    const h = String(Math.floor(targetMins / 60) % 24).padStart(2, '0');
    const m = String(Math.floor(targetMins % 60)).padStart(2, '0');
    const label = `Slot ${slotNum} (${h}:${m})`;
    slots.push({
      slot_id: `S${slotNum}`,
      label,
      due_time: `${h}:${m}`
    });
  }
  return slots;
}

export function getISOWeekNumber(date = new Date()) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
}

export function getCurrentPeriodKey(frequency = 'DAILY', dateInput = new Date(), slotId = null) {
  const { year, month, day, yearStr, monthStr, dayStr, dateStr } = getISTDateParts(dateInput);

  switch (frequency?.toUpperCase()) {
    case 'DAILY':
      return slotId ? `${dateStr}_${slotId}` : dateStr;
    case 'WEEKLY': {
      const istDate = createISTDate(year, month - 1, day, 12, 0, 0);
      const week = String(getISOWeekNumber(istDate)).padStart(2, '0');
      return `${yearStr}-W${week}`;
    }
    case 'FORTNIGHTLY': {
      const period = day <= 15 ? 'P1' : 'P2';
      return `${yearStr}-${monthStr}-${period}`;
    }
    case 'MONTHLY':
      return `${yearStr}-${monthStr}`;
    case 'QUARTERLY': {
      const quarter = Math.floor((month - 1) / 3) + 1;
      return `${yearStr}-Q${quarter}`;
    }
    case 'HALF_YEARLY': {
      const half = month <= 6 ? 'H1' : 'H2';
      return `${yearStr}-${half}`;
    }
    case 'YEARLY':
      return `${yearStr}`;
    default:
      return slotId ? `${dateStr}_${slotId}` : dateStr;
  }
}

export function getHumanPeriodLabel(frequency = 'DAILY', periodKey = '', slotLabel = '') {
  if (!periodKey) return '';
  const freq = frequency?.toUpperCase();

  if (freq === 'DAILY') {
    const [rawDate, slotId] = periodKey.split('_');
    const parts = (rawDate || '').split('-');
    let dateStr = periodKey;
    if (parts.length === 3) {
      const d = new Date(parts[0], parseInt(parts[1], 10) - 1, parts[2]);
      dateStr = d.toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric', weekday: 'short' });
    }
    if (slotLabel) {
      return `${dateStr} (${slotLabel})`;
    }
    if (slotId) {
      return `${dateStr} (Slot ${slotId.replace('S', '')})`;
    }
    return dateStr;
  }

  if (freq === 'WEEKLY') {
    const parts = periodKey.split('-W');
    if (parts.length === 2) {
      return `Week ${parts[1]}, ${parts[0]}`;
    }
    return periodKey;
  }

  if (freq === 'FORTNIGHTLY') {
    const parts = periodKey.split('-');
    if (parts.length === 3) {
      const monthName = new Date(parts[0], parseInt(parts[1], 10) - 1, 1).toLocaleString('en-US', { month: 'long' });
      const slot = parts[2] === 'P1' ? '1st to 15th' : '16th to Month-End';
      return `${slot} ${monthName} ${parts[0]}`;
    }
    return periodKey;
  }

  if (freq === 'MONTHLY') {
    const parts = periodKey.split('-');
    if (parts.length === 2) {
      const d = new Date(parts[0], parseInt(parts[1], 10) - 1, 1);
      return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    }
    return periodKey;
  }

  if (freq === 'QUARTERLY') {
    const parts = periodKey.split('-');
    if (parts.length === 2) {
      const q = parts[1];
      const qMap = {
        'Q1': 'Q1 (Jan - Mar)',
        'Q2': 'Q2 (Apr - Jun)',
        'Q3': 'Q3 (Jul - Sep)',
        'Q4': 'Q4 (Oct - Dec)'
      };
      return `${qMap[q] || q} ${parts[0]}`;
    }
    return periodKey;
  }

  if (freq === 'HALF_YEARLY') {
    const parts = periodKey.split('-');
    if (parts.length === 2) {
      const h = parts[1] === 'H1' ? '1st Half (Jan - Jun)' : '2nd Half (Jul - Dec)';
      return `${h} ${parts[0]}`;
    }
    return periodKey;
  }

  if (freq === 'YEARLY') {
    return `Annual Year ${periodKey}`;
  }

  return periodKey;
}

export const CHECKLIST_ITEM_TYPES = [
  { id: 'done_not_done', label: 'Done / Not Done', opt1: 'Done', opt2: 'Not Done', icon1: '✅', icon2: '❌', color1: '#16a34a', color2: '#dc2626' },
  { id: 'working_not_working', label: 'Working / Not Working', opt1: 'Working', opt2: 'Not Working', icon1: '🟢', icon2: '🔴', color1: '#16a34a', color2: '#dc2626' },
  { id: 'updated_not_updated', label: 'Updated / Not Updated', opt1: 'Updated', opt2: 'Not Updated', icon1: '✅', icon2: '❌', color1: '#16a34a', color2: '#dc2626' },
  { id: 'completed_not_completed', label: 'Completed / Not Completed', opt1: 'Completed', opt2: 'Not Completed', icon1: '✅', icon2: '❌', color1: '#16a34a', color2: '#dc2626' },
  { id: 'number', label: 'Number / Reading' },
  { id: 'photo', label: 'Photo / Proof Required' },
  { id: 'text', label: 'Text Remarks' }
];

export function calculateChecklistCompletion(items = [], responses = {}) {
  if (!items || items.length === 0) return { completedCount: 0, totalCount: 0, percent: 0, isAllDone: false };

  let completedCount = 0;
  items.forEach(item => {
    const val = responses[item.id];
    const itemType = item.type || 'done_not_done';

    if (['done_not_done', 'working_not_working', 'updated_not_updated', 'completed_not_completed', 'checkbox'].includes(itemType)) {
      if (val !== undefined && val !== null && val !== '') completedCount++;
    } else if (itemType === 'number') {
      if (val !== undefined && val !== null && val !== '') completedCount++;
    } else if (itemType === 'photo' || itemType === 'file') {
      if (val && typeof val === 'string' && val.trim() !== '') completedCount++;
    } else {
      if (val && typeof val === 'string' && val.trim() !== '') completedCount++;
    }
  });

  const totalCount = items.length;
  const percent = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
  const isAllDone = completedCount >= totalCount;

  return { completedCount, totalCount, percent, isAllDone };
}

export function formatDurationHuman(diffMs) {
  if (!diffMs || diffMs <= 0) return '0 mins';
  const totalMins = Math.floor(diffMs / (1000 * 60));
  if (totalMins < 60) return `${totalMins} min${totalMins === 1 ? '' : 's'}`;
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hours < 24) {
    return mins > 0 ? `${hours}h ${mins}m` : `${hours} hr${hours === 1 ? '' : 's'}`;
  }
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days}d ${remHours}h` : `${days} day${days === 1 ? '' : 's'}`;
}

export function createISTDate(year, monthIndex, day, hours = 0, minutes = 0, seconds = 0) {
  const y = String(year).padStart(4, '0');
  const m = String(monthIndex + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  const h = String(hours).padStart(2, '0');
  const min = String(minutes).padStart(2, '0');
  const s = String(seconds).padStart(2, '0');
  // Explicit Indian Standard Time (+05:30) ISO construction for cross-environment consistency
  return new Date(`${y}-${m}-${d}T${h}:${min}:${s}+05:30`);
}

export function getPeriodCutoffDateTime(frequency = 'DAILY', periodKey = '', dueTime = '18:00', dayOfMonth = 1, monthOfYear = 12, quarterMonth = 3, halfYearlyMonth = 6) {
  const [hours, minutes] = (dueTime || '18:00').split(':').map(Number);
  const freq = frequency?.toUpperCase();

  if (freq === 'DAILY') {
    const rawDate = (periodKey || '').split('_')[0];
    const parts = (rawDate || '').split('-');
    if (parts.length === 3) {
      return createISTDate(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10), hours || 18, minutes || 0, 0);
    }
    const today = new Date();
    return createISTDate(today.getFullYear(), today.getMonth(), today.getDate(), hours || 18, minutes || 0, 0);
  }

  if (freq === 'WEEKLY') {
    const parts = (periodKey || '').split('-W');
    if (parts.length === 2) {
      const year = parseInt(parts[0], 10);
      const week = parseInt(parts[1], 10);
      // Find Sunday (end of that ISO week)
      const simple = new Date(Date.UTC(year, 0, 1 + (week - 1) * 7));
      const dow = simple.getUTCDay();
      const isoSunday = new Date(simple);
      if (dow <= 4) isoSunday.setUTCDate(simple.getUTCDate() - simple.getUTCDay() + 7);
      else isoSunday.setUTCDate(simple.getUTCDate() + 7 - simple.getUTCDay());
      return createISTDate(isoSunday.getFullYear(), isoSunday.getMonth(), isoSunday.getDate(), hours || 18, minutes || 0, 0);
    }
  }

  if (freq === 'FORTNIGHTLY') {
    const parts = (periodKey || '').split('-');
    if (parts.length === 3) {
      const year = parseInt(parts[0], 10);
      const monthIndex = parseInt(parts[1], 10) - 1;
      const slot = parts[2];
      if (slot === 'P1') {
        return createISTDate(year, monthIndex, 15, hours || 18, minutes || 0, 0);
      } else {
        const lastDay = new Date(year, monthIndex + 1, 0).getDate();
        return createISTDate(year, monthIndex, lastDay, hours || 18, minutes || 0, 0);
      }
    }
  }

  if (freq === 'MONTHLY') {
    const parts = (periodKey || '').split('-');
    if (parts.length === 2) {
      const year = parseInt(parts[0], 10);
      const monthIndex = parseInt(parts[1], 10) - 1;
      const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
      const targetDay = dayOfMonth && dayOfMonth > 0 ? Math.min(dayOfMonth, daysInMonth) : daysInMonth;
      return createISTDate(year, monthIndex, targetDay, hours || 18, minutes || 0, 0);
    }
  }

  if (freq === 'QUARTERLY') {
    const parts = (periodKey || '').split('-');
    if (parts.length === 2) {
      const year = parseInt(parts[0], 10);
      const q = parts[1]; // 'Q1', 'Q2', 'Q3', 'Q4'
      const quarterStartMonth = q === 'Q1' ? 0 : q === 'Q2' ? 3 : q === 'Q3' ? 6 : 9;
      const qOffset = Math.min(Math.max(1, parseInt(quarterMonth, 10) || 3), 3) - 1;
      const targetMonthIndex = quarterStartMonth + qOffset;
      const daysInMonth = new Date(year, targetMonthIndex + 1, 0).getDate();
      const targetDay = dayOfMonth && dayOfMonth > 0 ? Math.min(dayOfMonth, daysInMonth) : daysInMonth;
      return createISTDate(year, targetMonthIndex, targetDay, hours || 18, minutes || 0, 0);
    }
  }

  if (freq === 'HALF_YEARLY') {
    const parts = (periodKey || '').split('-');
    if (parts.length === 2) {
      const year = parseInt(parts[0], 10);
      const isH1 = parts[1] === 'H1';
      const halfStartMonth = isH1 ? 0 : 6;
      const hOffset = Math.min(Math.max(1, parseInt(halfYearlyMonth, 10) || 6), 6) - 1;
      const targetMonthIndex = halfStartMonth + hOffset;
      const daysInMonth = new Date(year, targetMonthIndex + 1, 0).getDate();
      const targetDay = dayOfMonth && dayOfMonth > 0 ? Math.min(dayOfMonth, daysInMonth) : daysInMonth;
      return createISTDate(year, targetMonthIndex, targetDay, hours || 18, minutes || 0, 0);
    }
  }

  if (freq === 'YEARLY') {
    const year = parseInt(periodKey, 10) || new Date().getFullYear();
    const targetMonthIndex = Math.min(Math.max(1, parseInt(monthOfYear, 10) || 12), 12) - 1;
    const daysInMonth = new Date(year, targetMonthIndex + 1, 0).getDate();
    const targetDay = dayOfMonth && dayOfMonth > 0 ? Math.min(dayOfMonth, daysInMonth) : daysInMonth;
    return createISTDate(year, targetMonthIndex, targetDay, hours || 18, minutes || 0, 0);
  }

  const now = new Date();
  return createISTDate(now.getFullYear(), now.getMonth(), now.getDate(), hours || 18, minutes || 0, 0);
}

export function calculateDelayStatus({
  frequency = 'DAILY',
  periodKey = '',
  dueTime = '18:00',
  bufferMinutes = 20,
  windowMode = 'AFTER_START',
  dayOfMonth = 1,
  monthOfYear = 12,
  quarterMonth = 3,
  halfYearlyMonth = 6,
  submittedAt = null,
  isCompleted = false,
  allowDelayedSubmission = false,
  now = new Date()
}) {
  const [hours, minutes] = (dueTime || '18:00').split(':').map(Number);
  const currentTime = new Date(now);
  const freq = frequency?.toUpperCase();
  const mode = String(windowMode || 'AFTER_START').trim().toUpperCase() === 'BEFORE_CUTOFF' ? 'BEFORE_CUTOFF' : 'AFTER_START';
  const buffer = normalizeBufferMinutes(bufferMinutes, 20);

  let startDateTime;
  let expireDateTime;

  if (freq === 'DAILY') {
    const rawDate = (periodKey || '').split('_')[0];
    const parts = (rawDate || '').split('-');
    let anchorDateTime;
    if (parts.length === 3) {
      anchorDateTime = createISTDate(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10), hours || 0, minutes || 0, 0);
    } else {
      const todayParts = getISTDateParts(currentTime);
      anchorDateTime = createISTDate(todayParts.year, todayParts.month - 1, todayParts.day, hours || 0, minutes || 0, 0);
    }
    if (mode === 'BEFORE_CUTOFF') {
      expireDateTime = anchorDateTime;
      startDateTime = new Date(expireDateTime.getTime() - buffer * 60 * 1000);
    } else {
      startDateTime = anchorDateTime;
      expireDateTime = new Date(startDateTime.getTime() + buffer * 60 * 1000);
    }
  } else {
    expireDateTime = getPeriodCutoffDateTime(frequency, periodKey, dueTime, dayOfMonth, monthOfYear, quarterMonth, halfYearlyMonth);
    if (mode === 'BEFORE_CUTOFF') {
      startDateTime = new Date(expireDateTime.getTime() - buffer * 60 * 1000);
    } else {
      const expParts = getISTDateParts(expireDateTime);
      startDateTime = createISTDate(expParts.year, expParts.month - 1, expParts.day, 0, 0, 0);
    }
  }

  const isBeforeStart = currentTime.getTime() < startDateTime.getTime();
  const isPastExpire = currentTime.getTime() > expireDateTime.getTime();
  const isInWindow = !isBeforeStart && !isPastExpire;

  const startDateStr = getISTDateParts(startDateTime).dateStr;
  const expireDateStr = getISTDateParts(expireDateTime).dateStr;

  const rawStartStr = startDateTime.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true });
  const rawExpireStr = expireDateTime.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true });
  const formattedStart = (mode === 'BEFORE_CUTOFF' && startDateStr < expireDateStr) ? `${rawStartStr} (Prev Day)` : rawStartStr;
  const formattedExpire = (freq === 'DAILY' && mode === 'AFTER_START' && expireDateStr > startDateStr) ? `${rawExpireStr} (Next Day)` : rawExpireStr;

  // 1. If submitted already:
  if (isCompleted && submittedAt) {
    const submitTime = new Date(submittedAt);
    const wasLate = submitTime.getTime() > expireDateTime.getTime();
    const delayMs = wasLate ? submitTime.getTime() - expireDateTime.getTime() : 0;

    return {
      startDateTime,
      cutoffDate: expireDateTime,
      expireDateTime,
      isBeforeStart: false,
      isLocked: false,
      isActive: false,
      isPastCutoff: wasLate,
      isCompleted: true,
      isDelayed: wasLate,
      isExpired: false,
      canExecute: false,
      delayMinutes: Math.floor(delayMs / 60000),
      delayText: wasLate ? `Completed Late (${formatDurationHuman(delayMs)} delay)` : 'Completed On Time',
      badgeStatus: wasLate ? 'COMPLETED_LATE' : 'COMPLETED_ON_TIME',
      formattedStart,
      formattedCutoff: formattedExpire,
      formattedExpire,
      windowState: 'COMPLETED'
    };
  }

  // 2. If before slot start time: LOCKED (taye samay se pehle: Lock)
  if (isBeforeStart) {
    const lockMs = startDateTime.getTime() - currentTime.getTime();
    return {
      startDateTime,
      cutoffDate: expireDateTime,
      expireDateTime,
      isBeforeStart: true,
      isLocked: true,
      isActive: false,
      isPastCutoff: false,
      isCompleted: false,
      isDelayed: false,
      isExpired: false,
      canExecute: false,
      delayMinutes: 0,
      delayText: `🔒 Locked (Opens at ${formattedStart} in ${formatDurationHuman(lockMs)})`,
      badgeStatus: 'LOCKED',
      formattedStart,
      formattedCutoff: formattedExpire,
      formattedExpire,
      windowState: 'LOCKED',
      remainingLockMs: lockMs
    };
  }

  // 3. If within active buffer window: ACTIVE (taye samay par: Active with buffer window)
  if (isInWindow) {
    const windowMs = expireDateTime.getTime() - currentTime.getTime();
    return {
      startDateTime,
      cutoffDate: expireDateTime,
      expireDateTime,
      isBeforeStart: false,
      isLocked: false,
      isActive: true,
      isPastCutoff: false,
      isCompleted: false,
      isDelayed: false,
      isExpired: false,
      canExecute: true,
      delayMinutes: 0,
      delayText: `🟢 Open Now (${formatDurationHuman(windowMs)} left)`,
      badgeStatus: 'ACTIVE_WINDOW',
      formattedStart,
      formattedCutoff: formattedExpire,
      formattedExpire,
      windowState: 'ACTIVE',
      remainingWindowMs: windowMs
    };
  }

  // 4. If buffer window expired:
  const overdueMs = currentTime.getTime() - expireDateTime.getTime();

  // If delayed submission is allowed for this template:
  if (allowDelayedSubmission) {
    return {
      startDateTime,
      cutoffDate: expireDateTime,
      expireDateTime,
      isBeforeStart: false,
      isLocked: false,
      isActive: true,
      isPastCutoff: true,
      isCompleted: false,
      isDelayed: true,
      isExpired: false,
      canExecute: true,
      delayMinutes: Math.floor(overdueMs / 60000),
      delayText: `⚠️ Delayed Submission Open (${formatDurationHuman(overdueMs)} overdue)`,
      badgeStatus: 'DELAYED_OPEN',
      formattedStart,
      formattedCutoff: formattedExpire,
      formattedExpire,
      windowState: 'DELAYED_OPEN',
      overdueMs
    };
  }

  // Default: Strictly Expired / Missed
  return {
    startDateTime,
    cutoffDate: expireDateTime,
    expireDateTime,
    isBeforeStart: false,
    isLocked: true,
    isActive: false,
    isPastCutoff: true,
    isCompleted: false,
    isDelayed: true,
    isExpired: true,
    canExecute: false,
    delayMinutes: Math.floor(overdueMs / 60000),
    delayText: `❌ Expired / Missed (Closed at ${formattedExpire})`,
    badgeStatus: 'EXPIRED',
    formattedStart,
    formattedCutoff: formattedExpire,
    formattedExpire,
    windowState: 'EXPIRED',
    overdueMs
  };
}

/**
 * Metadata serialization helpers to guarantee 100% persistence of advance recurrence, slots, Sunday & Holiday rules
 */
export function serializeTemplateDescription(userDesc = '', scheduleMeta = {}) {
  const cleanUserDesc = (userDesc || '').replace(/<!--__SWAN_SCHEDULE_META__[\s\S]*?__END_META__-->/g, '').trim();
  const metaStr = `<!--__SWAN_SCHEDULE_META__${JSON.stringify(scheduleMeta)}__END_META__-->`;
  return cleanUserDesc ? `${cleanUserDesc}\n${metaStr}` : metaStr;
}

export function parseTemplateDescription(rawDesc = '') {
  let userDesc = rawDesc || '';
  let scheduleMeta = {};
  const match = (userDesc || '').match(/<!--__SWAN_SCHEDULE_META__([\s\S]*?)__END_META__-->/);
  if (match) {
    try {
      scheduleMeta = JSON.parse(match[1]) || {};
    } catch (e) {
      console.warn('Error parsing schedule metadata:', e.message);
    }
    userDesc = userDesc.replace(/<!--__SWAN_SCHEDULE_META__[\s\S]*?__END_META__-->/g, '').trim();
  }
  return { userDescription: userDesc, scheduleMeta };
}

