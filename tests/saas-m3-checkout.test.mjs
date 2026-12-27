import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { compile, load } from './saas-access.test.mjs';

const catalogMod = load(await compile('src/config/saasPlanCatalog.js'), {});
const moneyMod = load(await compile('src/lib/saasMoney.js'), { 'node:crypto': crypto });
const pricingMod = load(await compile('src/lib/saasPlanPricing.js'), { '../config/saasPlanCatalog.js': catalogMod });
const checkoutMod = load(await compile('src/lib/saasCheckout.js'), {
  '@/config/saasPlanCatalog': catalogMod,
  '@/lib/saasPlanPricing': pricingMod,
  '@/lib/saasMoney': moneyMod,
});

const catalog = catalogMod.createPlanCatalog();
const taxConfigIntra = { gst_enabled: true, default_gst_rate: 18, seller_state_code: '03', seller_state_name: 'Punjab', round_off_enabled: true, default_hsn_sac: '998314', setup_hsn_sac: '998313', usage_hsn_sac: '998429' };

test('all 10 fixed plans × 4 billing cycles compute exact integer-paise quotes with zero floating errors', () => {
  for (const plan of catalog.plans) {
    for (const cycle of catalogMod.PLAN_CYCLES) {
      const q = checkoutMod.buildServerCheckoutQuote({
        catalog,
        catalogRevision: 1,
        selection: { planId: plan.id, users: 10, branches: plan.branches || 1, months: cycle.months },
        taxConfig: taxConfigIntra,
        buyer: { state: 'Punjab', gstin: '03AABCU9603R1ZM' },
        now: new Date('2026-04-01T06:00:00Z'),
      });
      assert.ok(Number.isSafeInteger(q.breakdown.subtotalPaise));
      assert.ok(Number.isSafeInteger(q.breakdown.discountPaise));
      assert.ok(Number.isSafeInteger(q.breakdown.taxablePaise));
      assert.ok(Number.isSafeInteger(q.breakdown.cgstPaise));
      assert.ok(Number.isSafeInteger(q.breakdown.sgstPaise));
      assert.ok(Number.isSafeInteger(q.breakdown.totalPaise));
      assert.equal(q.breakdown.gstMode, 'CGST_SGST');
      assert.equal(q.breakdown.buyerType, 'B2B');
      assert.equal(q.workspacePayload.paid, undefined);
      assert.equal(q.workspacePayload.branchLimit, plan.branches);
    }
  }
});

test('branch packs charge recurring per company and never multiply by user count', () => {
  const q1 = checkoutMod.buildServerCheckoutQuote({
    catalog, catalogRevision: 2,
    selection: { planId: 'pro', users: 5, branches: 10, months: 1 },
    taxConfig: { gst_enabled: false },
  });
  const q2 = checkoutMod.buildServerCheckoutQuote({
    catalog, catalogRevision: 2,
    selection: { planId: 'pro', users: 50, branches: 10, months: 1 },
    taxConfig: { gst_enabled: false },
  });
  const packLine1 = q1.breakdown.lines.find(l => l.label.startsWith('Branches'));
  const packLine2 = q2.breakdown.lines.find(l => l.label.startsWith('Branches'));
  assert.equal(packLine1.amountPaise, 19900);
  assert.equal(packLine2.amountPaise, 19900);
  assert.equal(packLine1.quantity, 1);
});

test('custom and hybrid plans, combo deduplication, unlimited branches, and setup fee isolation', () => {
  const hybrid = checkoutMod.buildServerCheckoutQuote({
    catalog, catalogRevision: 3,
    selection: {
      planId: 'starter', users: 10, branches: 200, months: 12,
      quantities: { LEADS_WITH_CALLING: 5, WHATSAPP_OFFICIAL: 4 },
      newAccounts: 2,
    },
    taxConfig: taxConfigIntra,
    buyer: { state: 'Maharashtra' },
  });
  assert.equal(hybrid.purchaseKind, 'HYBRID_PLAN');
  assert.equal(hybrid.breakdown.gstMode, 'IGST');
  assert.equal(hybrid.breakdown.effectiveBranchLimit, null); // unlimited pack wins
  assert.equal(hybrid.breakdown.setupPaise, 399800); // 2 × ₹1999 isolated from cycle discount

  const comboEnt = hybrid.workspacePayload.entitlements.find(e => e.module_key === 'LEADS_WITH_CALLING');
  const leadsEnt = hybrid.workspacePayload.entitlements.find(e => e.module_key === 'LEADS_ONLY');
  const callEnt = hybrid.workspacePayload.entitlements.find(e => e.module_key === 'CALLING_STANDALONE');
  assert.equal(comboEnt.licensed_seats, 5);
  assert.equal(leadsEnt.licensed_seats, 5);
  assert.equal(callEnt.licensed_seats, 5);

  const custom = checkoutMod.buildServerCheckoutQuote({
    catalog, catalogRevision: 3,
    selection: { planId: 'custom', users: 5, branches: 1, months: 3, quantities: { ATTENDANCE: 5 } },
    taxConfig: { gst_enabled: false },
  });
  assert.equal(custom.purchaseKind, 'CUSTOM_PLAN');
  assert.equal(custom.breakdown.discountPaise, Math.round(5 * 9900 * 3 * 0.05));
});

test('rejects seat/branch reduction below active usage and blocks un-published revision', () => {
  assert.throws(() => checkoutMod.buildServerCheckoutQuote({
    catalog, catalogRevision: 0,
    selection: { planId: 'pro', users: 5, branches: 5, months: 1 },
  }), /published catalog/i);

  assert.throws(() => checkoutMod.buildServerCheckoutQuote({
    catalog, catalogRevision: 1,
    selection: { planId: 'pro', users: 4, branches: 5, months: 1 },
    activeUsersCount: 6,
  }), /active employees/i);

  assert.throws(() => checkoutMod.buildServerCheckoutQuote({
    catalog, catalogRevision: 1,
    selection: { planId: 'pro', users: 10, branches: 2, months: 1 },
    activeBranchesCount: 5,
  }), /active branches/i);
});

test('monthly to yearly cycle conversion applies unused current-term credit', () => {
  const conv = checkoutMod.buildServerCheckoutQuote({
    catalog, catalogRevision: 4,
    selection: { planId: 'pro', users: 10, branches: 5, months: 12, purchaseKind: 'CYCLE_CONVERSION' },
    workspace: {
      planId: 'pro', users: 10, branchLimit: 5, months: 1, term: 3990, termPaise: 399000,
      start: '2026-04-01T00:00:00+05:30', end: '2026-05-01T00:00:00+05:30',
    },
    taxConfig: { gst_enabled: false },
    now: new Date('2026-04-16T00:00:00+05:30'),
  });
  assert.equal(conv.purchaseKind, 'CYCLE_CONVERSION');
  assert.ok(conv.breakdown.creditPaise > 180000 && conv.breakdown.creditPaise < 220000);
  assert.equal(conv.breakdown.totalPaise, conv.breakdown.recurringPaise - conv.breakdown.creditPaise);
});
