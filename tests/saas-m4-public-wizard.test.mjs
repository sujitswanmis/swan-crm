import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { compile, load } from './saas-access.test.mjs';

const catalogMod = load(await compile('src/config/saasPlanCatalog.js'), {});
const pricingMod = load(await compile('src/lib/saasPlanPricing.js'), { '../config/saasPlanCatalog.js': catalogMod });
const pubMod = load(await compile('src/lib/saasPublicCatalog.js'), {
  '@/config/saasPlanCatalog': catalogMod,
  '@/lib/saasPlanPricing': pricingMod,
});
const recMod = load(await compile('src/lib/saasRecommendation.js'), {
  '@/config/saasPlanCatalog': catalogMod,
  '@/lib/saasPlanPricing': pricingMod,
});

test('public catalog sanitizer strictly strips private, inactive, retired plans and internal costs', () => {
  const raw = catalogMod.createPlanCatalog();
  raw.plans.push({
    ...raw.plans[0],
    id: 'secret_vip',
    name: 'Secret VIP Deal',
    visibility: 'private',
    status: 'active',
    internalCost: 123,
  });
  raw.plans[0].status = 'retired';
  const clean = pubMod.sanitizePublicPlanCatalog(raw, { revision: 7 });
  assert.equal(clean.plans.some(p => p.id === 'secret_vip'), false);
  assert.equal(clean.plans.some(p => p.id === 'lite'), false);
  assert.equal(clean.plans.every(p => !('internalCost' in p) && !('visibility' in p) && !('status' in p)), true);
  assert.equal(clean.revision, 7);
});

test('exact paise cycle display computes full-cycle payable without misleading rounded monthly totals', () => {
  const res = pubMod.computePublicDisplayPrice({ monthlyRateRupees: 499, users: 10, months: 12, discountPercent: 20 });
  assert.equal(res.grossPaise, 499 * 10 * 12 * 100);
  assert.equal(res.discountPaise, Math.round(res.grossPaise * 0.2));
  assert.equal(res.fullCyclePaise, 4790400); // ₹47,904 exact
  assert.equal(res.effectiveMonthlyPerUserPaise, 39920); // ₹399.20/user/mo exact
});

test('smart recommendation wizard never silently drops required features', () => {
  const catalog = catalogMod.createPlanCatalog();
  const rec = recMod.recommendPlans(catalog, {
    employees: 20, branches: 7, months: 12,
    needsCrm: true, needsCalling: true, needsAttendance: true, needsGst: true,
  });
  assert.ok(rec.bestFixed);
  assert.equal(rec.bestFixed.planId, 'infinite'); // only plan natively including FINANCE_GST
  assert.ok(rec.bestCustom);
  assert.ok(rec.bestHybrid);
  assert.ok(rec.lowestEligible);
  assert.match(rec.reason, /100% of requirements/);
});

test('M4 migrations 85 and 86 enforce RLS, atomic coupons, disabled referrals by default, and no silent auto-charges', () => {
  const m85 = fs.readFileSync('migrations/85_saas_m4_trials_coupons_sales.sql', 'utf8');
  const m86 = fs.readFileSync('migrations/86_saas_m4_referrals_analytics_onboarding.sql', 'utf8');
  assert.match(m85, /ENABLE ROW LEVEL SECURITY/);
  assert.match(m85, /auto_charge_allowed boolean NOT NULL DEFAULT false/);
  assert.match(m85, /saas_reserve_coupon/);
  assert.match(m85, /FOR UPDATE/);
  assert.match(m86, /program_enabled boolean NOT NULL DEFAULT false/);
  assert.match(m86, /ENABLE ROW LEVEL SECURITY/);
});
