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

test('public pricing schema exposes exact integer paise fields, attendance modes, branch packs & setup fee', () => {
  const clean = pubMod.sanitizePublicPlanCatalog(catalogMod.createPlanCatalog(), { revision: 3, isPreview: false });
  assert.equal(clean.plans.length, 10);
  assert.equal(clean.billingCycles.length, 4);
  assert.equal(clean.features.length, 28);
  assert.equal(clean.whatsappSetupFeePaise, 199900);
  assert.deepEqual({ ...clean.branchPacks }, { 1: 4900, 5: 19900, 10: 34900, 25: 59900, unlimited: 99900 });
  const growthPlus = clean.plans.find(p => p.id === 'growth_plus');
  assert.equal(growthPlus.monthlyPaise, 69900);
  assert.equal(growthPlus.branchLimit, 25);
  assert.equal(growthPlus.attendanceMode, 'geo');
  assert.equal(growthPlus.popular, true);
  assert.ok(Array.isArray(growthPlus.featureKeys) && growthPlus.featureKeys.length > 0);
  const infinite = clean.plans.find(p => p.id === 'infinite');
  assert.equal(infinite.monthlyPaise, 119900);
  assert.equal(infinite.branchLimit, null);
  assert.equal(infinite.attendanceMode, 'live');
  assert.equal(clean.features.every(f => typeof f.key === 'string' && Number.isSafeInteger(f.monthlyPaise)), true);
});

test('CORS, OPTIONS preflight, honeypot website trap, 429 & ENQ-YYYYMMDD format are present on public APIs', () => {
  const pricingSrc = fs.readFileSync('src/app/api/public/saas-pricing/route.js', 'utf8');
  const enquirySrc = fs.readFileSync('src/app/api/public/saas-enquiry/route.js', 'utf8');
  assert.match(pricingSrc, /https:\/\/supujacreations\.com/);
  assert.match(pricingSrc, /export async function OPTIONS/);
  assert.match(enquirySrc, /https:\/\/supujacreations\.com/);
  assert.match(enquirySrc, /export async function OPTIONS/);
  assert.match(enquirySrc, /body\?\.website \|\| body\?\.honeypot/);
  assert.match(enquirySrc, /status: 429/);
  assert.match(enquirySrc, /ENQ-\$\{ymd\}-/);
  assert.match(enquirySrc, /fullName/);
  assert.match(enquirySrc, /billingMonths/);
});

test('migration 90 locks saas_public_signup_orders with RLS and atomic provisioning claim RPC', () => {
  const sql = fs.readFileSync('migrations/90_saas_public_paid_signup.sql', 'utf8');
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(sql, /REVOKE ALL ON public\.saas_public_signup_orders FROM PUBLIC, anon, authenticated, service_role/);
  assert.match(sql, /saas_claim_signup_provisioning/);
  assert.match(sql, /saas_attach_signup_coupon/);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.saas_attach_signup_coupon/);
  assert.match(sql, /uq_saas_pub_signup_paid_ref/);
  assert.match(sql, /pg_advisory_xact_lock/);
});

test('Option B public paid signup enforces S2S verification, OTP check, password wipe & webhook routing', () => {
  const helperSrc = fs.readFileSync('src/lib/saasPublicPaidSignup.js', 'utf8');
  const orderSrc = fs.readFileSync('src/app/api/public/saas-signup-order/route.js', 'utf8');
  const verifySrc = fs.readFileSync('src/app/api/public/saas-signup-verify/route.js', 'utf8');
  const hookSrc = fs.readFileSync('src/app/api/payments/cashfree/webhook/route.js', 'utf8');
  assert.match(helperSrc, /fetchCashfreeOrder/);
  assert.match(helperSrc, /saas_claim_signup_provisioning/);
  assert.match(helperSrc, /saas_attach_signup_coupon/);
  assert.ok(helperSrc.indexOf('saas_attach_signup_coupon') < helperSrc.indexOf('saas_activate_paid_checkout'));
  assert.match(helperSrc, /saas_activate_paid_checkout/);
  assert.match(helperSrc, /encrypted_password: null/);
  assert.match(helperSrc, /NEEDS_MANUAL_REVIEW/);
  assert.match(orderSrc, /verifyPublicSignupToken/);
  assert.match(orderSrc, /buildServerCheckoutQuote/);
  assert.match(verifySrc, /settlePublicPaidSignupOrder/);
  assert.match(hookSrc, /orderId\.startsWith\('SPCSIGN_'\)/);
});

test('new public routes & helper compile cleanly with Next SWC', async () => {
  for (const file of [
    'src/app/api/public/saas-pricing/route.js',
    'src/app/api/public/saas-enquiry/route.js',
    'src/app/api/public/saas-locations/route.js',
    'src/app/api/public/saas-signup-order/route.js',
    'src/app/api/public/saas-signup-verify/route.js',
    'src/app/api/payments/cashfree/create-order/route.js',
    'src/app/workspace-signup/page.js',
  ]) {
    const code = await compile(file);
    assert.ok(code.length > 100, file);
  }
});

test('National / International signup & Location Master dependent API contract', () => {
  const locSrc = fs.readFileSync('src/app/api/public/saas-locations/route.js', 'utf8');
  assert.match(locSrc, /location_countries/);
  assert.match(locSrc, /location_states/);
  assert.match(locSrc, /location_districts/);
  assert.match(locSrc, /status: 429/);
  assert.match(locSrc, /INDIAN_STATES/);
  assert.match(locSrc, /INDIAN_DISTRICTS_MAP/);

  const signupPageSrc = fs.readFileSync('src/app/workspace-signup/page.js', 'utf8');
  assert.match(signupPageSrc, /\/api\/public\/saas-locations/);
  assert.match(signupPageSrc, /regionType/);
  assert.match(signupPageSrc, /National \(India\)/);
  assert.match(signupPageSrc, /International/);

  const signupActionSrc = fs.readFileSync('src/app/actions/saasSignup.js', 'utf8');
  assert.match(signupActionSrc, /cleanRegionType/);
  assert.match(signupActionSrc, /cleanCountry/);
  assert.match(signupActionSrc, /isValidIndianMobile/);

  const signupOrderSrc = fs.readFileSync('src/app/api/public/saas-signup-order/route.js', 'utf8');
  assert.match(signupOrderSrc, /cleanRegionType/);
  assert.match(signupOrderSrc, /cleanCountry/);
  assert.match(signupOrderSrc, /isValidIndianMobile/);
});

test('default catalog trial eligibility, IST calendar validity, and safe Cashfree retry guards', () => {
  const catalog = catalogMod.createPlanCatalog();
  const trialIds = catalog.plans.filter(p => p.trial).map(p => p.id);
  const nonTrialIds = catalog.plans.filter(p => !p.trial).map(p => p.id);
  assert.deepEqual([...trialIds], ['lite', 'starter', 'plus', 'pro']);
  assert.deepEqual([...nonTrialIds], ['pro_plus', 'growth', 'growth_plus', 'ultra', 'ultra_plus', 'infinite']);

  const paidSignupSrc = fs.readFileSync('src/lib/saasPublicPaidSignup.js', 'utf8');
  assert.match(paidSignupSrc, /import \{ addMonthsIST \} from '@\/lib\/saasMoney'/);
  assert.match(paidSignupSrc, /addMonthsIST\(nowDate, termMonths\)\.toISOString\(\)/);
  assert.doesNotMatch(paidSignupSrc, /\*\s*30\s*\*\s*86400000/);

  const createOrderSrc = fs.readFileSync('src/app/api/payments/cashfree/create-order/route.js', 'utf8');
  assert.match(createOrderSrc, /\bfetchCashfreeOrder\b/);
  assert.match(createOrderSrc, /\['PAID', 'NEEDS_MANUAL_REVIEW'\]\.includes\(r\.status\)/);
  assert.match(createOrderSrc, /priorRows\.length >= 5/);
  assert.match(createOrderSrc, /`\$\{baseOrderId\}_R\$\{attemptNumber\}`/);
});
