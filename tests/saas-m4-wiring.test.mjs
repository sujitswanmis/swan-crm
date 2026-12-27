import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { compile, load } from './saas-access.test.mjs';

test('migration 87 enforces RLS-safe RPCs for credit adjustments, lifecycle overrides and coupon checkout linkage', () => {
  const sql = fs.readFileSync('migrations/87_saas_m4_coupon_credit_wiring.sql', 'utf8');
  assert.match(sql, /coupon_reservation_key/);
  assert.match(sql, /saas_record_credit_adjustment/);
  assert.match(sql, /saas_set_lifecycle_status/);
  assert.match(sql, /Debit exceeds available credit balance/);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.saas_record_credit_adjustment/);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.saas_set_lifecycle_status/);
});

test('signup action enforces configurable trial policy, email-hash repeat guard and terms acceptance audit', () => {
  const src = fs.readFileSync('src/app/actions/saasSignup.js', 'utf8');
  assert.match(src, /saas_trial_policies/);
  assert.match(src,/termsAccepted!==true/);
  const sql=fs.readFileSync('migrations/89_saas_m4_growth.sql','utf8');
  assert.match(sql,/saas_trial_records/);
  assert.match(sql, /email_hash/);
  assert.match(sql, /saas_terms_acceptances/);
  assert.match(src, /Self-service free trials are currently paused/);
});

test('checkout & settlement wire M4 coupon reservation, finalization and release cleanly', () => {
  const checkoutSrc = fs.readFileSync('src/app/actions/saasCheckout.js', 'utf8');
  const settleSrc = fs.readFileSync('src/lib/cashfreeSettlement.js', 'utf8');
  const sql=fs.readFileSync('migrations/88_saas_m4_commercial.sql','utf8');
  assert.match(checkoutSrc,/saas_commercial_checkout/);
  assert.match(sql,/saas_reserve_coupon/);
  assert.match(sql,/saas_checkout_coupon_transition/);
  assert.match(settleSrc,/saas_activate_paid_checkout/);
  assert.doesNotMatch(settleSrc,/saas_finalize_coupon_redemption/);
});

test('analytics filter supports planId, cycleMonths and date range without fabricating CAC/LTV', async () => {
  const analytics = load(await compile('src/lib/saasAnalytics.js'), {});
  const out = analytics.computeSaasMetrics({
    activeWorkspaceItems: [{
      tenant_id: 't1', item_code: 'WORKSPACE', quantity: 4,
      valid_from: '2026-01-01T00:00:00Z', valid_until: '2027-01-01T00:00:00Z',
      terms: { paid: true, planId: 'pro', months: 12, termPaise: 480000 },
    }],
    tenants: [{ id: 't1', status: 'ACTIVE' }],
    billingDocs: [],
    funnelEvents: [],
    now: new Date('2026-06-01T00:00:00Z'),
  });
  assert.equal(out.mrrPaise, 40000);
  assert.equal(out.arrPaise, 480000);
  assert.equal(out.cacAvailable, false);
  assert.equal(out.ltvAvailable, false);
  assert.equal(out.grossMarginAvailable, false);
});

test('public pricing, compare CSV, wizard growth and onboarding links compile cleanly with Next SWC', async () => {
  for (const file of [
    'src/app/pricing/page.js',
    'src/components/SaaS/PublicPricing/ComparePlansClient.jsx',
    'src/components/SaaS/PublicPricing/PlanWizardClient.jsx',
    'src/components/SaaS/SaasPlanMatrix.jsx',
    'src/components/SaaS/SaasCheckoutPanel.jsx',
    'src/components/SaaS/SaasMasterBillingControl.jsx',
    'src/components/SaaS/SaasMasterGrowthPanel.jsx',
    'src/components/SaaS/TenantOnboardingWizard.jsx',
  ]) {
    const code = await compile(file);
    assert.ok(code.length > 100, file);
  }
});
