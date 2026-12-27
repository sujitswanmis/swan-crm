import { BASE_ACCESS, createPlanCatalog, PLAN_CYCLES, PLAN_FEATURES } from '@/config/saasPlanCatalog';
import { validatePlanCatalog } from '@/lib/saasPlanPricing';

/**
 * Strictly sanitizes a catalog for anonymous/public consumption.
 * Strips private, inactive, retired, draft, negotiated, internal cost or margin fields.
 */
export function sanitizePublicPlanCatalog(sourceCatalog, { revision = 0, effectiveAt = null, isPreview = false } = {}) {
  const validated = validatePlanCatalog(sourceCatalog || createPlanCatalog());
  const publicPlans = validated.plans
    .filter(p => p.status === 'active' && p.visibility === 'public')
    .map(p => {
      const attendanceMode = p.access?.FIELD_FORCE === 'included'
        ? 'live'
        : p.access?.GEO === 'included'
          ? 'geo'
          : p.access?.ATTENDANCE === 'included'
            ? 'normal'
            : 'optional';
      const featureKeys = Object.entries(p.access || {})
        .filter(([, mode]) => mode === 'included')
        .map(([code]) => code);
      return {
        id: p.id,
        name: p.name,
        rate: p.rate,
        ratePaise: p.rate * 100,
        monthlyPaise: p.rate * 100,
        branches: p.branches,
        branchLimit: p.branches,
        attendanceMode,
        popular: p.badge === 'Most popular' || p.id === 'growth_plus',
        badge: p.badge || '',
        trial: Boolean(p.trial),
        featureKeys,
        access: { ...p.access },
        cycles: PLAN_CYCLES.map(c => {
          const grossPerUserPaise = p.rate * c.months * 100;
          const discountPaise = Number((BigInt(grossPerUserPaise) * BigInt(c.discount) + 50n) / 100n);
          const fullCyclePerUserPaise = grossPerUserPaise - discountPaise;
          const effectiveMonthlyPaise = Math.round(fullCyclePerUserPaise / c.months);
          return {
            name: c.name,
            months: c.months,
            discount: c.discount,
            discountPercent: c.discount,
            grossPerUserPaise,
            discountPerUserPaise: discountPaise,
            fullCyclePerUserPaise,
            effectiveMonthlyPaise,
          };
        }),
      };
    });

  const branchPacks = Object.fromEntries(
    Object.entries(validated.packs).map(([k, v]) => [k, Number(v) * 100])
  );

  return {
    revision: Number(revision || 0),
    isPreview: Boolean(isPreview),
    effectiveAt: effectiveAt || null,
    currency: 'INR',
    baseAccess: [...BASE_ACCESS],
    cycles: PLAN_CYCLES.map(c => ({ ...c })),
    billingCycles: PLAN_CYCLES.map(c => ({ ...c, discountPercent: c.discount })),
    features: PLAN_FEATURES.map(f => ({
      code: f.code,
      key: f.code,
      label: f.label,
      rate: validated.rates[f.code],
      ratePaise: validated.rates[f.code] * 100,
      monthlyPaise: validated.rates[f.code] * 100,
      unit: f.unit,
      kind: f.kind,
      tier: f.tier,
    })),
    packs: { ...validated.packs },
    branchPacks,
    setupFee: validated.setup,
    setupFeePaise: validated.setup * 100,
    whatsappSetupFeePaise: validated.setup * 100,
    plans: publicPlans,
    usageDisclaimer: 'Cloud Calling minutes, WhatsApp/Meta conversation charges, SMS/RCS, AI tokens, AI Voice minutes and extra storage are metered separately and excluded from fixed licence plans.',
  };
}

/**
 * Exact paise calculation for public cycle cards (no misleading rounded monthly totals).
 */
export function computePublicDisplayPrice({ monthlyRateRupees, users = 1, months = 12, discountPercent = 0 }) {
  const safeUsers = Math.max(1, Math.floor(Number(users) || 1));
  const safeMonths = Math.max(1, Math.floor(Number(months) || 1));
  const ratePaise = Math.round(Number(monthlyRateRupees || 0) * 100);
  const grossPaise = ratePaise * safeUsers * safeMonths;
  const discountPaise = Number((BigInt(grossPaise) * BigInt(Math.round(discountPercent)) + 50n) / 100n);
  const fullCyclePaise = grossPaise - discountPaise;
  const effectiveMonthlyPerUserPaise = Math.floor(fullCyclePaise / (safeUsers * safeMonths));
  return {
    ratePaise,
    grossPaise,
    discountPaise,
    fullCyclePaise,
    effectiveMonthlyPerUserPaise,
  };
}
