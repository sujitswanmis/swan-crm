import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { compile, load } from './saas-access.test.mjs';

const money = load(await compile('src/lib/saasMoney.js'), { 'node:crypto': crypto });
const lifecycle = load(await compile('src/lib/saasLifecycle.js'), { '@/lib/saasMoney': money });
const usage = load(await compile('src/lib/saasUsageBilling.js'), { '@/lib/saasMoney': money });

test('lifecycle evaluator handles all 8 states with IST grace period and billing access preserved', () => {
  const now = new Date('2026-06-10T10:00:00+05:30');
  assert.equal(lifecycle.evaluateLifecycleState({ validUntil: '2026-07-15T23:59:59+05:30', now }).state, 'ACTIVE');
  assert.equal(lifecycle.evaluateLifecycleState({ validUntil: '2026-06-15T23:59:59+05:30', now }).state, 'EXPIRING_SOON');
  const grace = lifecycle.evaluateLifecycleState({ validUntil: '2026-06-06T23:59:59+05:30', now });
  assert.equal(grace.state, 'GRACE_PERIOD');
  assert.equal(grace.serviceBlocked, false);
  assert.equal(grace.billingAccessAllowed, true);
  const expired = lifecycle.evaluateLifecycleState({ validUntil: '2026-05-01T23:59:59+05:30', now });
  assert.equal(expired.state, 'EXPIRED');
  assert.equal(expired.serviceBlocked, true);
  assert.equal(expired.billingAccessAllowed, true);
  assert.equal(lifecycle.evaluateLifecycleState({ tenantStatus: 'SUSPENDED', now }).state, 'SUSPENDED');
  assert.equal(lifecycle.evaluateLifecycleState({ tenantStatus: 'CANCELLED', now }).state, 'CANCELLED');
  assert.equal(lifecycle.evaluateLifecycleState({ subscriptionStatus: 'TRIAL', validUntil: '2026-06-13T23:59:59+05:30', now }).state, 'TRIAL');
  assert.equal(lifecycle.evaluateLifecycleState({ subscriptionStatus: 'REACTIVATED', validUntil: '2026-08-01T23:59:59+05:30', now }).state, 'REACTIVATED');
});

test('scheduled downgrade blocks capacity reduction below active users or branches', () => {
  const res = lifecycle.validateScheduledDowngradeCapacity({
    targetUsers: 5, targetBranchLimit: 2, activeUsersCount: 8, activeBranchesCount: 4,
  });
  assert.equal(res.allowed, false);
  assert.equal(res.issues.length, 2);
});

test('usage billing rejects unapproved disabled rates and computes quota-aware charges once enabled', () => {
  assert.throws(() => usage.computeBillableUsagePaise({
    rateRow: { service_code: 'CLOUD_CALLING_MIN', display_name: 'Cloud Calling', is_enabled: false, selling_price_paise: 100 },
    units: 10,
  }), /disabled/i);

  const calc = usage.computeBillableUsagePaise({
    rateRow: { service_code: 'CLOUD_CALLING_MIN', is_enabled: true, included_monthly_quota: 100, selling_price_paise: 50, provider_cost_paise: 30 },
    units: 140,
    consumedQuotaThisMonth: 20,
  });
  assert.equal(calc.quotaCoveredUnits, 80);
  assert.equal(calc.billableUnits, 60);
  assert.equal(calc.chargePaise, 3000);
  assert.equal(calc.providerCostPaise, 4200);
});
