import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlanCatalog, PLAN_CYCLES, PLAN_FEATURES } from '../src/config/saasPlanCatalog.js';
import { calculatePlanQuote, cheapestBranchPack, comparePlanQuotes, previewPlanAccess, validatePlanCatalog } from '../src/lib/saasPlanPricing.js';

const catalog = createPlanCatalog();
const base = { planId: 'pro', users: 20, branches: 10, months: 12 };
const quote = overrides => calculatePlanQuote(catalog, { ...base, ...overrides });
const custom = quantities => quote({ planId: 'custom', users: 10, branches: 1, months: 1, quantities });
const factors = [1, 2.85, 5.4, 9.6];

test('catalog covers the complete matrix without sharing mutable plan rules', () => {
  assert.equal(PLAN_FEATURES.length, 28);
  assert.deepEqual(catalog.plans.map(p => p.branches), [1,2,3,5,10,15,25,50,100,null]);
  assert.deepEqual(PLAN_CYCLES.map(c => c.discount), [0,5,10,20]);
  for (const [i, plan] of catalog.plans.entries()) {
    assert.equal(Object.keys(plan.access).length, 28);
    for (const {code,tier} of PLAN_FEATURES) assert.equal(plan.access[code], i + 1 >= tier ? 'included' : 'addon');
  }
  assert.equal(catalog.plans[4].access.AI_VOICE_CALL_CENTER, 'addon');
  assert.equal(catalog.plans[4].access.CALLING_STANDALONE, 'included');
});
for (const [i, plan] of catalog.plans.entries()) {
  for (const [j, months] of [1,3,6,12].entries()) {
    for (const users of [1,10,100]) {
      test([plan.name, months + 'm', users + ' seats'].join(' / '), () => {
        const actual = quote({ planId: plan.id, users, months, branches: plan.branches ?? 100000 });
        assert.equal(actual.total, Number((plan.rate * users * factors[j]).toFixed(2)));
        assert.equal(actual.pack.amount, 0);
      });
    }
  }
}

test('company branch fee once, with all cycle discounts', () => {
  assert.deepEqual([1,3,6,12].map(months => quote({ months }).total), [8179,23310.15,44166.60,78518.40]);
  for (let n = 0; n <= 65; n++) {
    let expected = 999;
    for (let large=0;large<=2;large++) for (let medium=0;medium<=4;medium++) for(let small=0;small<=5;small++) {
      expected = Math.min(expected, large*599+medium*349+small*199+Math.max(0,n-25*large-10*medium-5*small)*49);
    }
    assert.equal(cheapestBranchPack(n,catalog.packs).amount,expected);
  }
  assert.equal(cheapestBranchPack(9,catalog.packs).slots,10);
  assert.equal(cheapestBranchPack(100000,catalog.packs).slots,null);
  assert.equal(cheapestBranchPack(9,{...catalog.packs, 10:450}).amount,395);
});

test('access preview separates combined views, stages, dashboards and analytics without granting access', () => {
  const access = catalog.plans.map(plan => Object.fromEntries(previewPlanAccess(plan)));
  assert.equal(access[2]['All stages'], 'Leads');
  assert.equal(access[2]['Separate stages'], 'None');
  assert.equal(access[3].Attendance, 'Geo');
  assert.equal(access[4].Analytics, 'Basic');
  assert.match(access[4]['Separate stages'], /Leads 01–08/);
  assert.equal(access[4].Dashboards, 'None');
  assert.match(access[5].Dashboards, /Orders/);
  assert.doesNotMatch(access[5]['Separate stages'], /Complaints/);
  assert.equal(access[7].Attendance, 'Live');
  assert.deepEqual(catalog, createPlanCatalog());
});

test('modified plans reject locked extras, exclude private deals and retain catalog terms', () => {
  const changed = createPlanCatalog();
  changed.plans[3].access.PAYROLL_SALARY = 'locked';
  assert.throws(() => calculatePlanQuote(changed, { ...base, quantities:{ PAYROLL_SALARY:1 } }), /unavailable/);
  changed.plans[4].visibility = 'private';
  assert.equal(comparePlanQuotes(changed,base).some(p => p.id === 'pro_plus'), false);
  changed.plans[3].status = 'retired';
  assert.throws(() => calculatePlanQuote(changed, base), /active/);
  assert.equal(quote({}).total,78518.4);
});

test('same-seat combo, different cohorts, included features and best match', () => {
  assert.equal(custom({ LEADS_ONLY:3, CALLING_STANDALONE:1, LEADS_WITH_CALLING:2 }).total,1644);
  const plus = { planId:'plus', users:10, months:1, branches:1, quantities:{ CALLING_STANDALONE:2 } };
  assert.equal(quote(plus).total,3390);
  assert.equal(quote({ ...plus, quantities:{ PAYROLL_SALARY:3, WHATSAPP_OFFICIAL:2 } }).total,3635);
  assert.equal(quote({ ...plus, quantities:{ LEADS_ONLY:10, ROLES:1 } }).total,2990);
  const all = { ...plus, quantities:{ CALLING_STANDALONE:10 } };
  assert.equal(comparePlanQuotes(catalog,all)[0].total,quote(all).total);
  assert.equal(comparePlanQuotes(catalog,all)[0].id,'pro_plus');
  assert.equal(quote({ planId:'pro_plus', branches:1, quantities:{ FULL:2 }, months:1 }).total,10080);
});
test('proration, setup, usage, negotiated term, credits and tax are separate', () => {
  assert.equal(quote({months:3,days:90,remaining:30}).recurring,7770.05);
  const purchase = quote({ planId:'pro_plus', deal:10000, days:100, remaining:50, newAccounts:1, usage:101, credit:100, gst:18 });
  assert.equal(purchase.discount,0);
  assert.equal(purchase.net,7000);
  assert.equal(purchase.total,8260);
  assert.equal(quote({ planId:'pro_plus', newAccounts:1, usage:10 }).total,97817);
});
test('mid-cycle pack purchases deduct the prior discounted subscription exactly once',()=>{
  const part = { months:3, days:90, remaining:30 };
  const prior = quote({ months:3, branches:5 }).term;
  assert.equal(quote({ ...part, priorTerm:prior }).total,189.05);
  assert.equal(quote({ ...part, branches:15, priorTerm:quote({months:3}).term }).total,142.5);
  assert.throws(()=>quote({ ...part, priorTerm:30000 }),/renewal/);
});
test('reject bad inputs, missing dependencies and conflicting seats', () => {
  for (const invalid of [{months:2},{users:0},{branches:-1},{users:1.5},{planId:'none'},{quantities:{FAKE:1}},
    {newAccounts:1},{credit:999999},{deal:-1},{remaining:2,days:1},{quantities:{PAYROLL_SALARY:21}}]) {
    assert.throws(() => quote(invalid));
  }
  assert.throws(() => custom({}));
  assert.throws(() => custom({ATTENDANCE:1,GEO:2}));
  assert.throws(() => custom({LEADS_ONLY:6,LEADS_WITH_CALLING:5}));
  assert.throws(() => custom({SMART_CHECKLIST:1,ROLES:2}));
  for (const mutate of [
    c=>{ c.plans[0].id='custom'; }, c=>{ c.plans[0].name='Pro'; }, c=>{ c.plans[0].access.GEO='invalid'; },
    c=>{ c.packs.unlimited=0; }, c=>{ c.rates.LEADS_WITH_CALLING=100; },
  ]) {
    const c = createPlanCatalog();
    mutate(c);
    assert.throws(() => validatePlanCatalog(c));
  }
});
