/**
 * SPC Workspace — Payroll & Salary Management Pure Calculation Engine
 * Strictly Indian Standard Time (Asia/Kolkata, UTC+5:30)
 * Shared safely between Server Actions and Client Components.
 */

export const IST_TIMEZONE = 'Asia/Kolkata';

export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export const MONTH_SHORT = [
  'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN',
  'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC',
];

export const INDIAN_PT_STATES = [
  'Punjab', 'Haryana', 'Delhi', 'Uttar Pradesh', 'Rajasthan', 'Chandigarh',
  'Maharashtra', 'Karnataka', 'Gujarat', 'West Bengal', 'Telangana',
  'Andhra Pradesh', 'Tamil Nadu', 'Madhya Pradesh', 'Kerala', 'Assam',
  'Odisha', 'Jharkhand', 'Bihar', 'Chhattisgarh', 'Uttarakhand', 'Himachal Pradesh',
];

export const DEFAULT_PAYROLL_TEMPLATES = [
  {
    template_name: 'Standard Salaried (PF + ESI)',
    description: '50% Basic, 20% HRA, fixed Conveyance & Medical, balance Special Allowance with PF & ESI enabled',
    basic_pct: 50,
    hra_pct: 20,
    da_pct: 0,
    conveyance_fixed: 1600,
    medical_fixed: 1250,
    pf_applicable: true,
    esi_applicable: true,
    pt_applicable: false,
    is_default: true,
  },
  {
    template_name: 'Executive / Manager CTC (PF Only)',
    description: '45% Basic, 25% HRA, Conveyance & Medical, balance Special Allowance (ESI off for > ₹21k gross)',
    basic_pct: 45,
    hra_pct: 25,
    da_pct: 0,
    conveyance_fixed: 1600,
    medical_fixed: 1250,
    pf_applicable: true,
    esi_applicable: false,
    pt_applicable: false,
    is_default: false,
  },
  {
    template_name: 'Field / Sales Fixed + Incentive',
    description: '50% Basic, 20% HRA, ₹2,500 Conveyance, balance Special Allowance',
    basic_pct: 50,
    hra_pct: 20,
    da_pct: 0,
    conveyance_fixed: 2500,
    medical_fixed: 1250,
    pf_applicable: true,
    esi_applicable: true,
    pt_applicable: false,
    is_default: false,
  },
  {
    template_name: 'Retainer / Consultant (No Statutory)',
    description: '100% Fixed Gross without PF/ESI/PT (TDS applicable as configured)',
    basic_pct: 100,
    hra_pct: 0,
    da_pct: 0,
    conveyance_fixed: 0,
    medical_fixed: 0,
    pf_applicable: false,
    esi_applicable: false,
    pt_applicable: false,
    is_default: false,
  },
];

export function round2(val) {
  const n = Number(val || 0);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function applyRoundingMode(amount, mode = 'NEAREST_1') {
  const n = Number(amount || 0);
  if (!Number.isFinite(n)) return 0;
  if (mode === 'NEAREST_10') return Math.round(n / 10) * 10;
  if (mode === 'EXACT') return round2(n);
  return Math.round(n);
}

export function getISTTodayISO(date = new Date()) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: IST_TIMEZONE }).format(date);
  } catch {
    return new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
  }
}

export function getISTYearMonth(date = new Date()) {
  const iso = getISTTodayISO(date);
  const [y, m] = iso.split('-').map((x) => parseInt(x, 10));
  return {
    year: Number.isFinite(y) ? y : 2026,
    month: Number.isFinite(m) ? m : 1,
  };
}

export function getDaysInMonth(year, month) {
  return new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate();
}

export function getMonthLabel(year, month) {
  const mIdx = Math.max(0, Math.min(11, Number(month || 1) - 1));
  return `${MONTH_NAMES[mIdx]} ${year}`;
}

export function formatISTDate(val) {
  if (!val) return '—';
  try {
    const str = String(val).trim();
    const d = /^\d{4}-\d{2}-\d{2}$/.test(str) ? new Date(`${str}T00:00:00+05:30`) : new Date(str);
    if (Number.isNaN(d.getTime())) return str;
    return d.toLocaleDateString('en-IN', {
      timeZone: IST_TIMEZONE,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return String(val);
  }
}

export function formatINR(amount, decimals = 0) {
  const n = Number(amount || 0);
  const safe = Number.isFinite(n) ? n : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(safe);
}

/**
 * Convert Rupee amount to standard Indian numbering words (Lakhs / Crores)
 */
export function amountToIndianWords(amount) {
  const num = Math.round(Math.abs(Number(amount || 0)));
  if (num === 0) return 'Rupees Zero Only';

  const ones = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
    'Seventeen', 'Eighteen', 'Nineteen',
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  const twoDigits = (n) => {
    if (n < 20) return ones[n];
    const t = Math.floor(n / 10);
    const o = n % 10;
    return `${tens[t]}${o ? ' ' + ones[o] : ''}`.trim();
  };

  const threeDigits = (n) => {
    const h = Math.floor(n / 100);
    const rem = n % 100;
    const hStr = h ? `${ones[h]} Hundred` : '';
    const rStr = rem ? twoDigits(rem) : '';
    return [hStr, rStr].filter(Boolean).join(' ');
  };

  const parts = [];
  const crore = Math.floor(num / 10000000);
  const lakh = Math.floor((num % 10000000) / 100000);
  const thousand = Math.floor((num % 100000) / 1000);
  const rest = num % 1000;

  if (crore) parts.push(`${threeDigits(crore)} Crore`);
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  if (rest) parts.push(threeDigits(rest));

  return `Rupees ${parts.join(' ')} Only`;
}

/**
 * Compute monthly fixed salary breakup from a Gross Salary + Template
 */
export function computeSalaryBreakupFromTemplate(monthlyGross, template = {}) {
  const gross = Math.max(0, round2(monthlyGross));
  if (gross <= 0) {
    return {
      monthly_gross: 0,
      basic_amount: 0,
      hra_amount: 0,
      da_amount: 0,
      conveyance_amount: 0,
      medical_amount: 0,
      special_allowance: 0,
      other_fixed_allowance: 0,
    };
  }

  const basicPct = Math.max(0, Math.min(100, Number(template.basic_pct ?? 50)));
  const hraPct = Math.max(0, Math.min(100, Number(template.hra_pct ?? 20)));
  const daPct = Math.max(0, Math.min(100, Number(template.da_pct ?? 0)));

  const basic = Math.round((gross * basicPct) / 100);
  const hra = Math.round((gross * hraPct) / 100);
  const da = Math.round((gross * daPct) / 100);

  let remaining = Math.max(0, gross - (basic + hra + da));
  const conveyance = Math.min(remaining, Math.max(0, Math.round(Number(template.conveyance_fixed ?? 1600))));
  remaining = Math.max(0, remaining - conveyance);

  const medical = Math.min(remaining, Math.max(0, Math.round(Number(template.medical_fixed ?? 1250))));
  remaining = Math.max(0, remaining - medical);

  const special = round2(remaining);

  return {
    monthly_gross: gross,
    basic_amount: basic,
    hra_amount: hra,
    da_amount: da,
    conveyance_amount: conveyance,
    medical_amount: medical,
    special_allowance: special,
    other_fixed_allowance: 0,
  };
}

/**
 * Standard Indian State Professional Tax (PT) monthly slab estimator
 */
export function computeStateProfessionalTax(grossEarnings, stateName = 'Punjab', month = 1) {
  const gross = Math.max(0, Number(grossEarnings || 0));
  const st = String(stateName || '').trim().toLowerCase();
  if (gross <= 0) return 0;

  if (st.includes('maharashtra')) {
    if (gross <= 7500) return 0;
    if (gross <= 10000) return 175;
    return Number(month) === 2 ? 300 : 200;
  }
  if (st.includes('karnataka')) {
    return gross >= 25000 ? 200 : 0;
  }
  if (st.includes('gujarat')) {
    return gross >= 12000 ? 200 : 0;
  }
  if (st.includes('west bengal')) {
    if (gross <= 10000) return 0;
    if (gross <= 15000) return 110;
    if (gross <= 25000) return 130;
    if (gross <= 40000) return 150;
    return 200;
  }
  if (st.includes('telangana') || st.includes('andhra')) {
    if (gross <= 15000) return 0;
    if (gross <= 20000) return 150;
    return 200;
  }
  if (st.includes('madhya pradesh')) {
    return gross > 18750 ? 208 : 0;
  }
  if (st.includes('tamil nadu')) {
    return gross >= 21000 ? 208 : 0;
  }
  // Punjab / Haryana / Delhi / UP / Rajasthan etc.: 0 by default unless overridden
  return 0;
}

/**
 * Compute monthly employer Gratuity CTC provision (standard Indian 4.81% of Basic+DA)
 */
export function computeMonthlyGratuityProvision({ basicPlusDa = 0, ratePct = 4.81, enabled = true } = {}) {
  if (!enabled) return 0;
  const base = Math.max(0, Number(basicPlusDa || 0));
  const rate = Math.max(0, Number(ratePct ?? 4.81));
  if (base <= 0 || rate <= 0) return 0;
  return Math.round((base * rate) / 100);
}

/**
 * Compute Indian Payment of Gratuity Act (1972) eligibility & settlement amount:
 * Formula: (Last Drawn Basic + DA) * 15 / 26 * Completed Years of Service
 * (6+ months in final year rounds up once minimum eligibility threshold is met)
 */
export function computeGratuityEligibilityAndAmount({
  doj,
  asOfDate = null,
  basicPlusDa = 0,
  minYears = 5,
  maxCap = 2000000,
} = {}) {
  const refIso = asOfDate ? String(asOfDate).slice(0, 10) : getISTTodayISO();
  if (!doj) {
    return {
      hasDoj: false,
      tenureMonths: 0,
      completedYears: 0,
      roundedYears: 0,
      isEligible: false,
      statusLabel: 'DOJ Missing',
      computedAmount: 0,
    };
  }
  const dojIso = String(doj).slice(0, 10);
  const startMs = Date.parse(`${dojIso}T00:00:00+05:30`);
  const endMs = Date.parse(`${refIso}T00:00:00+05:30`);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) {
    return {
      hasDoj: true,
      tenureMonths: 0,
      completedYears: 0,
      roundedYears: 0,
      isEligible: false,
      statusLabel: 'Invalid Dates',
      computedAmount: 0,
    };
  }

  const totalDays = Math.floor((endMs - startMs) / 86400000);
  const completedYears = Math.floor(totalDays / 365.25);
  const tenureMonths = Math.floor(totalDays / 30.4375);
  const remainderMonths = tenureMonths - completedYears * 12;

  // Standard rule: >= 5 years OR 4 yrs + 240 days (~4.66 yrs) counts as 5
  const isNearFive = completedYears === 4 && (totalDays - Math.floor(4 * 365.25)) >= 240;
  const effectiveMin = Number(minYears ?? 5);
  const isEligible = tenureMonths >= effectiveMin * 12 || (effectiveMin >= 5 && isNearFive);

  let roundedYears = completedYears;
  if (isNearFive) roundedYears = 5;
  else if (remainderMonths >= 6) roundedYears = completedYears + 1;

  const base = Math.max(0, Number(basicPlusDa || 0));
  const rawAmt = isEligible && base > 0 ? Math.round((base * 15 * roundedYears) / 26) : 0;
  const cap = Number(maxCap ?? 2000000);
  const computedAmount = cap > 0 ? Math.min(cap, rawAmt) : rawAmt;

  return {
    hasDoj: true,
    dojIso,
    tenureMonths,
    completedYears,
    roundedYears,
    isEligible,
    statusLabel: isEligible
      ? `Eligible (${completedYears}y ${Math.max(0, remainderMonths)}m)`
      : `In Service (${completedYears}y ${Math.max(0, remainderMonths)}m)`,
    computedAmount,
  };
}

/**
 * Compute Leave Encashment daily rate and payout amount
 */
export function computeLeaveEncashmentAmount({
  fixedMonthlyGross = 0,
  basicPlusDa = 0,
  days = 0,
  formula = 'BASIC_DA_26',
  daysInMonth = 30,
} = {}) {
  const safeDays = Math.max(0, round2(days));
  const gross = Math.max(0, Number(fixedMonthlyGross || 0));
  const basicDa = Math.max(0, Number(basicPlusDa || 0));

  let dailyRate = 0;
  if (formula === 'GROSS_30') dailyRate = gross / 30;
  else if (formula === 'GROSS_DAYS_IN_MONTH') dailyRate = gross / Math.max(1, Number(daysInMonth || 30));
  else dailyRate = (basicDa > 0 ? basicDa : gross * 0.5) / 26;

  const cleanRate = round2(dailyRate);
  const amount = Math.round(cleanRate * safeDays);
  return { dailyRate: cleanRate, amount };
}

/**
 * Calculate a single employee's complete monthly payroll row from:
 * - Employee salary profile (CTC breakup + statutory flags)
 * - Attendance summary (read-only from getTeamMonthlyMatrix)
 * - Inline HR adjustments (overtime, bonus, incentive, arrears, reimbursement, penalty, tds override, loan override)
 * - Tenant statutory settings
 */
export function calculateEmployeePayrollRow({
  profile = {},
  attendanceSummary = {},
  adjustments = {},
  activeLoans = [],
  settings = {},
  daysInMonth = 30,
  month = 1,
  periodType = 'FULL_MONTH',
}) {
  const safeDays = Math.max(1, Number(daysInMonth || 30));
  const presentDays = Number(attendanceSummary.totalPresent || 0);
  const halfDays = Number(attendanceSummary.totalHalfDays || 0);
  const absentDays = Number(attendanceSummary.totalAbsent || 0);
  const paidSundays = Number(attendanceSummary.totalSundays || 0);
  const paidHolidays = Number(attendanceSummary.totalHolidays || 0);
  const paidLeaves = Number(attendanceSummary.totalLeavePayableDays || 0);
  const totalMinutesWorked = Number(attendanceSummary.totalMinutesWorked || 0);

  const rawPayable = attendanceSummary.totalPayableDays !== undefined && attendanceSummary.totalPayableDays !== null
    ? Number(attendanceSummary.totalPayableDays)
    : (presentDays + halfDays * 0.5 + paidSundays + paidHolidays + paidLeaves);

  const payableDays = adjustments.payable_days_override !== undefined && adjustments.payable_days_override !== null && adjustments.payable_days_override !== ''
    ? Math.max(0, Math.min(safeDays, Number(adjustments.payable_days_override)))
    : Math.max(0, Math.min(safeDays, round2(rawPayable)));

  const lopDays = periodType === 'ADVANCE_HALF'
    ? Math.max(0, round2(Number(attendanceSummary.periodDays || 15) - payableDays))
    : Math.max(0, round2(safeDays - payableDays));

  const ratio = payableDays / safeDays;

  // Fixed salary structure
  const fixedMonthlyGross = Math.max(0, Number(profile.monthly_gross || attendanceSummary.baseSalary || 0));
  const sumDefined =
    Number(profile.basic_amount || 0) +
    Number(profile.hra_amount || 0) +
    Number(profile.da_amount || 0) +
    Number(profile.conveyance_amount || 0) +
    Number(profile.medical_amount || 0) +
    Number(profile.special_allowance || 0) +
    Number(profile.other_fixed_allowance || 0);

  const baseBreakup = sumDefined > 0
    ? {
        basic_amount: Number(profile.basic_amount || 0),
        hra_amount: Number(profile.hra_amount || 0),
        da_amount: Number(profile.da_amount || 0),
        conveyance_amount: Number(profile.conveyance_amount || 0),
        medical_amount: Number(profile.medical_amount || 0),
        special_allowance: Number(profile.special_allowance || 0),
        other_fixed_allowance: Number(profile.other_fixed_allowance || 0),
      }
    : computeSalaryBreakupFromTemplate(fixedMonthlyGross);

  // Pro-rated earned components
  const earnedBasic = round2(baseBreakup.basic_amount * ratio);
  const earnedHra = round2(baseBreakup.hra_amount * ratio);
  const earnedDa = round2(baseBreakup.da_amount * ratio);
  const earnedConveyance = round2(baseBreakup.conveyance_amount * ratio);
  const earnedMedical = round2(baseBreakup.medical_amount * ratio);
  const earnedSpecial = round2(baseBreakup.special_allowance * ratio);
  const earnedOtherFixed = round2(baseBreakup.other_fixed_allowance * ratio);

  // Variable adjustments + Leave Encashment + Gratuity Settlement Payout
  const overtimeAmount = Math.max(0, round2(adjustments.overtime_amount || 0));
  const bonusAmount = Math.max(0, round2(adjustments.bonus_amount || 0));
  const incentiveAmount = Math.max(0, round2(adjustments.incentive_amount || 0));
  const arrearsAmount = Math.max(0, round2(adjustments.arrears_amount || 0));
  const reimbursementAmount = Math.max(0, round2(adjustments.reimbursement_amount || 0));
  const leaveEncashmentDays = Math.max(0, round2(adjustments.leave_encashment_days || 0));
  const leaveEncashmentAmount = Math.max(0, round2(adjustments.leave_encashment_amount || 0));
  const gratuityPayoutAmount = Math.max(0, round2(adjustments.gratuity_payout_amount || 0));

  const earningsJson = {
    basic: earnedBasic,
    hra: earnedHra,
    da: earnedDa,
    conveyance: earnedConveyance,
    medical: earnedMedical,
    special_allowance: earnedSpecial,
    other_fixed: earnedOtherFixed,
    overtime: overtimeAmount,
    bonus: bonusAmount,
    incentive: incentiveAmount,
    arrears: arrearsAmount,
    reimbursement: reimbursementAmount,
    leave_encashment: leaveEncashmentAmount,
    gratuity_payout: gratuityPayoutAmount,
  };

  const grossEarnings = round2(
    earnedBasic + earnedHra + earnedDa + earnedConveyance + earnedMedical + earnedSpecial + earnedOtherFixed +
    overtimeAmount + bonusAmount + incentiveAmount + arrearsAmount + reimbursementAmount +
    leaveEncashmentAmount + gratuityPayoutAmount
  );

  // Statutory calculations (skipped for mid-month advance runs unless explicitly forced)
  const isAdvanceHalf = periodType === 'ADVANCE_HALF';
  const tenantPfEnabled = settings.pf_enabled !== false;
  const empPfEnabled = profile.pf_applicable !== false && tenantPfEnabled && !isAdvanceHalf && fixedMonthlyGross > 0;
  const pfCeiling = Number(settings.pf_wage_ceiling ?? 15000);
  const pfActual = Boolean(profile.pf_on_actual_basic || settings.pf_on_actual_basic);
  const pfWageBase = earnedBasic + earnedDa;
  const pfEligibleWage = pfActual ? pfWageBase : Math.min(pfWageBase, round2(pfCeiling * ratio));
  const pfEeRate = Number(settings.pf_employee_rate ?? 12);
  const pfErRate = Number(settings.pf_employer_rate ?? 12);

  const pfEmployee = empPfEnabled ? Math.round((pfEligibleWage * pfEeRate) / 100) : 0;
  const pfEmployerTotal = empPfEnabled ? Math.round((pfEligibleWage * pfErRate) / 100) : 0;
  const epsEmployer = empPfEnabled ? Math.min(1250, Math.round((Math.min(pfEligibleWage, 15000) * 8.33) / 100)) : 0;
  const epfEmployer = Math.max(0, pfEmployerTotal - epsEmployer);

  const tenantEsiEnabled = settings.esi_enabled !== false;
  const esiCeiling = Number(settings.esi_gross_ceiling ?? 21000);
  const empEsiEnabled =
    profile.esi_applicable !== false &&
    tenantEsiEnabled &&
    !isAdvanceHalf &&
    fixedMonthlyGross > 0 &&
    fixedMonthlyGross <= esiCeiling;
  const esiGrossBase = Math.max(0, grossEarnings - reimbursementAmount);
  const esiEeRate = Number(settings.esi_employee_rate ?? 0.75);
  const esiErRate = Number(settings.esi_employer_rate ?? 3.25);

  const esiEmployee = empEsiEnabled ? Math.ceil((esiGrossBase * esiEeRate) / 100) : 0;
  const esiEmployer = empEsiEnabled ? Math.ceil((esiGrossBase * esiErRate) / 100) : 0;

  const ptEnabled = Boolean(profile.pt_applicable || settings.pt_enabled) && !isAdvanceHalf;
  let professionalTax = 0;
  if (ptEnabled) {
    if (profile.pt_override !== null && profile.pt_override !== undefined && profile.pt_override !== '') {
      professionalTax = Math.max(0, Math.round(Number(profile.pt_override)));
    } else {
      professionalTax = computeStateProfessionalTax(
        grossEarnings,
        profile.pt_state || settings.default_state || 'Punjab',
        month
      );
    }
  }

  const tdsAmount = isAdvanceHalf
    ? 0
    : Math.max(
        0,
        Math.round(
          adjustments.tds_override !== undefined && adjustments.tds_override !== null && adjustments.tds_override !== ''
            ? Number(adjustments.tds_override)
            : Number(profile.monthly_tds || 0)
        )
      );

  // Active Loans / Advances EMI auto-calculation
  const autoLoanEmi = (activeLoans || []).reduce((sum, loan) => {
    if (loan.status !== 'ACTIVE') return sum;
    const rem = Math.max(0, Number(loan.remaining_balance || 0));
    const emi = Math.max(0, Number(loan.emi_amount || 0));
    return sum + Math.min(rem, emi);
  }, 0);

  const loanEmiDeduction =
    adjustments.loan_emi_override !== undefined && adjustments.loan_emi_override !== null && adjustments.loan_emi_override !== ''
      ? Math.max(0, round2(Number(adjustments.loan_emi_override)))
      : round2(autoLoanEmi);

  const penaltyDeduction = Math.max(0, round2(adjustments.penalty_deduction || 0));
  const otherDeductions = Math.max(0, round2(adjustments.other_deductions || 0));

  const deductionsJson = {
    pf_employee: pfEmployee,
    esi_employee: esiEmployee,
    professional_tax: professionalTax,
    tds: tdsAmount,
    loan_emi: loanEmiDeduction,
    penalty: penaltyDeduction,
    other: otherDeductions,
  };

  const gratuityEmployer = (!isAdvanceHalf && profile.gratuity_applicable !== false && settings.gratuity_enabled !== false && fixedMonthlyGross > 0)
    ? computeMonthlyGratuityProvision({
        basicPlusDa: earnedBasic + earnedDa,
        ratePct: settings.gratuity_rate_pct ?? 4.81,
        enabled: true,
      })
    : 0;

  const employerStatutoryJson = {
    pf_employer: pfEmployerTotal,
    epf_employer: epfEmployer,
    eps_employer: epsEmployer,
    esi_employer: esiEmployer,
    gratuity_employer: gratuityEmployer,
    pf_eligible_wage: round2(pfEligibleWage),
    esi_eligible_wage: round2(esiGrossBase),
  };

  const totalDeductions = round2(
    pfEmployee + esiEmployee + professionalTax + tdsAmount + loanEmiDeduction + penaltyDeduction + otherDeductions
  );

  const rawNet = Math.max(0, grossEarnings - totalDeductions);
  const netPayable = applyRoundingMode(rawNet, settings.rounding_mode || 'NEAREST_1');

  return {
    days_in_month: safeDays,
    present_days: presentDays,
    half_days: halfDays,
    absent_days: absentDays,
    paid_sundays: paidSundays,
    paid_holidays: paidHolidays,
    paid_leaves: paidLeaves,
    payable_days: payableDays,
    lop_days: lopDays,
    total_minutes_worked: totalMinutesWorked,
    fixed_monthly_gross: fixedMonthlyGross,
    earnings_json: earningsJson,
    deductions_json: deductionsJson,
    employer_statutory_json: employerStatutoryJson,
    adjustments_json: {
      overtime_amount: overtimeAmount,
      bonus_amount: bonusAmount,
      incentive_amount: incentiveAmount,
      arrears_amount: arrearsAmount,
      reimbursement_amount: reimbursementAmount,
      leave_encashment_days: leaveEncashmentDays,
      leave_encashment_amount: leaveEncashmentAmount,
      gratuity_payout_amount: gratuityPayoutAmount,
      penalty_deduction: penaltyDeduction,
      other_deductions: otherDeductions,
      tds_override: adjustments.tds_override ?? null,
      loan_emi_override: adjustments.loan_emi_override ?? null,
      payable_days_override: adjustments.payable_days_override ?? null,
      notes: adjustments.notes || '',
    },
    gross_earnings: grossEarnings,
    pf_employee: pfEmployee,
    pf_employer: pfEmployerTotal,
    esi_employee: esiEmployee,
    esi_employer: esiEmployer,
    gratuity_employer: gratuityEmployer,
    gratuity_payout: gratuityPayoutAmount,
    leave_encashment_days: leaveEncashmentDays,
    leave_encashment_amount: leaveEncashmentAmount,
    professional_tax: professionalTax,
    tds_amount: tdsAmount,
    loan_emi_deduction: loanEmiDeduction,
    other_deductions: round2(penaltyDeduction + otherDeductions),
    total_deductions: totalDeductions,
    net_payable: netPayable,
  };
}
