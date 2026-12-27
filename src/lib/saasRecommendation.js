import { PLAN_FEATURES } from '@/config/saasPlanCatalog';
import { calculatePlanQuote, validatePlanCatalog } from '@/lib/saasPlanPricing';

/**
 * Phase 21 Smart Plan Recommendation Wizard.
 * Guarantees required feature coverage — NEVER recommends a cheaper plan by silently dropping requirements.
 */
export function recommendPlans(catalogInput, answers = {}) {
  const catalog = validatePlanCatalog(catalogInput);
  const publicPlans = catalog.plans.filter(p => p.status === 'active' && p.visibility === 'public');
  const users = Math.max(1, Math.floor(Number(answers.employees || 1)));
  const branches = Math.max(1, Math.floor(Number(answers.branches || 1)));
  const months = [1, 3, 6, 12].includes(Number(answers.months)) ? Number(answers.months) : 12;

  const required = new Set(Array.isArray(answers.requiredFeatures) ? answers.requiredFeatures : []);
  if (answers.needsAttendance) required.add('ATTENDANCE');
  if (answers.needsGeoAttendance) { required.add('ATTENDANCE'); required.add('GEO'); }
  if (answers.needsLiveTracking || Number(answers.fieldEmployees || 0) > 0) {
    required.add('ATTENDANCE'); required.add('FIELD_FORCE');
  }
  if (answers.needsPayroll) required.add('PAYROLL_SALARY');
  if (answers.needsRecruitment) required.add('RECRUITER');
  if (answers.needsCrm && answers.needsCalling) {
    required.add('LEADS_WITH_CALLING');
    required.add('LEADS_ONLY');
    required.add('CALLING_STANDALONE');
  } else if (answers.needsCrm) {
    required.add('LEADS_ONLY');
  } else if (answers.needsCalling || Number(answers.callingTeamSize || 0) > 0) {
    required.add('CALLING_STANDALONE');
  }
  if (answers.needsOrders) required.add('DAILY_ORDER_FOLLOWUP');
  if (answers.needsComplaints) required.add('COMPLAINT_MANAGEMENT');
  if (answers.needsParty) required.add('PARTY_MASTER');
  if (answers.needsCompliance) required.add('COMPLIANCE_ASSETS');
  if (answers.needsGst) required.add('FINANCE_GST');
  if (answers.needsWhatsapp) required.add('WHATSAPP_OFFICIAL');
  if (answers.needsAiChat) required.add('AI_SUITE');
  if (answers.needsAiVoice) required.add('AI_VOICE_CALL_CENTER');
  if (answers.needsAudit) required.add('AUDIT');

  const validCodes = new Set(PLAN_FEATURES.map(f => f.code));
  const reqList = [...required].filter(c => validCodes.has(c));
  const reqSet = new Set(reqList);
  const featByCode = new Map(PLAN_FEATURES.map(f => [f.code, f]));

  // Normalize standalone vs combo for Custom/Hybrid quotes (never double-count shared leads+calling users)
  const buildQuantitiesFor = (planOrNull) => {
    const q = {};
    const hasCombo = reqSet.has('LEADS_WITH_CALLING');
    for (const code of reqList) {
      if (hasCombo && (code === 'LEADS_ONLY' || code === 'CALLING_STANDALONE')) continue;
      if (planOrNull && planOrNull.access[code] === 'included') continue;
      const meta = featByCode.get(code);
      if (planOrNull && planOrNull.access[code] !== 'addon') return null; // unavailable as add-on
      q[code] = meta?.unit === 'company' ? 1 : users;
    }
    return q;
  };

  // 1. Best Fixed Plan (covers ALL required features natively without add-ons)
  const fixedCandidates = [];
  const hybridCandidates = [];
  for (const plan of publicPlans) {
    const missing = reqList.filter(c => plan.access[c] !== 'included');
    if (missing.length === 0) {
      try {
        const quote = calculatePlanQuote(catalog, { planId: plan.id, users, branches, months, gst: 18 });
        fixedCandidates.push({ mode: 'FIXED', planId: plan.id, missingFeatures: [], extraModules: [], quote });
      } catch { /* skip ineligible */ }
    } else {
      const qty = buildQuantitiesFor(plan);
      if (qty) {
        try {
          const quote = calculatePlanQuote(catalog, { planId: plan.id, users, branches, months, quantities: qty, gst: 18 });
          hybridCandidates.push({ mode: 'HYBRID', planId: plan.id, quantities:qty, missingFeatures: missing, extraModules: Object.keys(qty), quote });
        } catch { /* skip ineligible */ }
      }
    }
  }

  fixedCandidates.sort((a, b) => a.quote.total - b.quote.total);
  hybridCandidates.sort((a, b) => a.quote.total - b.quote.total);

  // 2. Best Custom Plan (when at least one paid module is requested)
  let bestCustom = null;
  const customQty = buildQuantitiesFor(null);
  if (customQty && Object.keys(customQty).some(c => featByCode.get(c)?.kind === 'module')) {
    try {
      const quote = calculatePlanQuote(catalog, { planId: 'custom', users, branches, months, quantities: customQty, gst: 18 });
      bestCustom = { mode: 'CUSTOM', planId: 'custom', quantities:customQty, extraModules: Object.keys(customQty), quote };
    } catch { bestCustom = null; }
  }

  const bestFixed = fixedCandidates[0] || null;
  const bestHybrid = hybridCandidates[0] || null;
  const allEligible = [bestFixed, bestHybrid, bestCustom].filter(Boolean).sort((a, b) => a.quote.total - b.quote.total);
  const lowestEligible = allEligible[0] || null;
  const recommendedGrowth = fixedCandidates[1] || bestFixed || bestHybrid || bestCustom || null;

  return {
    inputs: { users, branches, months, requiredFeatures: reqList },
    bestFixed,
    bestHybrid,
    bestCustom,
    lowestEligible,
    recommendedGrowth,
    reason: lowestEligible
      ? `For ${users} user(s), ${branches} branch(es) and ${reqList.length} required feature(s), ${lowestEligible.quote.name} (${lowestEligible.mode}) covers 100% of requirements at the lowest verified total.`
      : 'Select at least one required feature to generate a verified recommendation.',
  };
}
