import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { compile, load } from './saas-access.test.mjs';

const money = load(await compile('src/lib/saasMoney.js'), { 'node:crypto': crypto });
const coupons = load(await compile('src/lib/saasCoupons.js'), { '@/lib/saasMoney': money });
const analytics = load(await compile('src/lib/saasAnalytics.js'), {});


const growth=load(await compile('src/lib/saasGrowth.js'),{});
test('refund and linked credit note produce one reversal and one GST adjustment',()=>{
  const doc={tenant_id:'t',checkout_id:'c',payment_reference:'refund',total_paise:11800,igst_paise:1800,status:'ADJUSTED'};
  const result=analytics.computeSaasMetrics({billingDocs:[{...doc,status:'PAID',doc_type:'TAX_INVOICE'},
    {...doc,doc_type:'REFUND_RECORD'},{...doc,doc_type:'CREDIT_NOTE'}]});
  assert.equal(result.refundedPaise,11800);
  assert.equal(result.gstLiabilityPaise,0);
});
test('IST midnight and term filters apply to orders, events and financial documents',()=>{
  const dates=['2026-02-01T18:29:59Z','2026-02-01T18:30:00Z','2026-02-02T18:30:00Z'];
  const filtered=growth.filterMetrics({orders:[{id:'a',selection_json:{planId:'lite',months:3}}],
    items:[],tenants:[],docs:dates.flatMap(issued_at=>['a','b'].map(checkout_id=>({issued_at,checkout_id}))),
    funnel:dates.map(occurred_at=>({plan_id:'lite',occurred_at,meta_json:{months:3}}))},
    {startDate:'2026-02-02',endDate:'2026-02-02',planId:'lite',cycleMonths:3});
  assert.deepEqual(filtered.billingDocs,[{issued_at:dates[1],checkout_id:'a'}]);
  assert.equal(filtered.funnelEvents.length,1);
});
test('fixed amount wins over stale percentage and first purchase is restricted',()=>{
  const args={recurringAfterCyclePaise:49500,isNewCustomer:false};
  const coupon={is_active:true,discount_percent:10,discount_paise:3000,coupon_type:'FIXED_PAISE'};
  assert.equal(coupons.evaluateCouponEligibility({...args,coupon}).discountPaise,3000);
  assert.equal(coupons.evaluateCouponEligibility({...args,coupon:{...coupon,coupon_type:'FIRST_PURCHASE'}}).valid,false);
});
