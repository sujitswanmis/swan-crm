import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { compile, load } from './saas-access.test.mjs';

const money = load(await compile('src/lib/saasMoney.js'), { 'node:crypto': crypto });
const coupons = load(await compile('src/lib/saasCoupons.js'), { '@/lib/saasMoney': money });
const analytics = load(await compile('src/lib/saasAnalytics.js'), {});

test('coupon evaluator applies cycle-first, no-stacking default, floor zero, and excludes setup unless flagged', () => {
  const baseCoupon = {
    code: 'WELCOME20', is_active: true, coupon_type: 'PERCENT', discount_percent: 20,
    max_discount_paise: 50000, min_users: 2, min_amount_paise: 10000,
    applies_to_setup: false, applies_to_usage: false, allow_stacking: false,
    new_customers_only: true,
  };
  const ok = coupons.evaluateCouponEligibility({
    coupon: baseCoupon,
    selection: { planId: 'pro', users: 5, months: 12 },
    recurringAfterCyclePaise: 400000,
    setupPaise: 199900,
    isNewCustomer: true,
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.discountPaise, 50000); // capped at max_discount_paise

  const stacked = coupons.evaluateCouponEligibility({
    coupon: baseCoupon,
    selection: { planId: 'pro', users: 5, months: 12 },
    recurringAfterCyclePaise: 400000,
    alreadyStacked: true,
  });
  assert.equal(stacked.valid, false);

  const existingBlocked = coupons.evaluateCouponEligibility({
    coupon: baseCoupon,
    selection: { planId: 'pro', users: 5, months: 12 },
    recurringAfterCyclePaise: 400000,
    isNewCustomer: false,
  });
  assert.equal(existingBlocked.valid, false);

  const hugeFixed = coupons.evaluateCouponEligibility({
    coupon: { ...baseCoupon, coupon_type: 'FIXED_PAISE', discount_percent: 0, discount_paise: 9999999, max_discount_paise: null },
    selection: { planId: 'lite', users: 2, months: 1 },
    recurringAfterCyclePaise: 19800,
  });
  assert.equal(hugeFixed.discountPaise, 19800);
  assert.equal(hugeFixed.finalPayableBeforeTaxPaise, 0);

  const setupWaiver = coupons.evaluateCouponEligibility({
    coupon: { code: 'NOSETUP', is_active: true, coupon_type: 'SETUP_WAIVER', applies_to_setup: true, min_users: 1, min_amount_paise: 0 },
    selection: { planId: 'pro_plus', users: 5, months: 1 },
    recurringAfterCyclePaise: 249500,
    setupPaise: 199900,
  });
  assert.equal(setupWaiver.discountPaise, 199900);
});

test('SaaS analytics normalizes MRR/ARR strictly excluding GST, setup and usage, and refuses fake CAC/LTV', () => {
  const now = new Date('2026-06-15T10:00:00+05:30');
  const metrics = analytics.computeSaasMetrics({
    activeWorkspaceItems: [
      {
        tenant_id: 't1', item_code: 'WORKSPACE', quantity: 10,
        valid_from: '2026-01-01T00:00:00+05:30', valid_until: '2027-01-01T00:00:00+05:30',
        terms: { paid: true, planId: 'pro', months: 12, termPaise: 1200000, lifecycleStatus: 'ACTIVE' },
      },
      {
        tenant_id: 't2', item_code: 'WORKSPACE', quantity: 5,
        valid_from: '2026-06-01T00:00:00+05:30', valid_until: '2026-07-01T00:00:00+05:30',
        terms: { paid: true, planId: 'starter', months: 1, termPaise: 100000, lifecycleStatus: 'ACTIVE' },
      },
    ],
    tenants: [{ id: 't1', status: 'ACTIVE' }, { id: 't2', status: 'ACTIVE' }, { id: 't3', status: 'TRIAL' }],
    billingDocs: [
      { doc_type: 'TAX_INVOICE', status: 'PAID', total_paise: 1534000, cgst_paise: 117000, sgst_paise: 117000, igst_paise: 0, discount_paise: 240000 },
      { doc_type: 'CREDIT_NOTE', status: 'ISSUED', total_paise: 50000 },
    ],
    funnelEvents: [{ event_name: 'PRICING_VISIT' }, { event_name: 'SIGNUP_STARTED' }],
    now,
  });

  assert.equal(metrics.mrrPaise, 200000); // 100000 (12m normalized) + 100000 (1m)
  assert.equal(metrics.arrPaise, 2400000);
  assert.equal(metrics.arpaPaise, 100000);
  assert.equal(metrics.arpuPaise, Math.round(200000 / 15));
  assert.equal(metrics.gstLiabilityPaise, 234000);
  assert.equal(metrics.refundedPaise, 50000);
  assert.equal(metrics.cacAvailable, false);
  assert.equal(metrics.ltvAvailable, false);
  assert.equal(metrics.grossMarginAvailable, false);
});
