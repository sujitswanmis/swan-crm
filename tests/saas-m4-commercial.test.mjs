import { test } from 'node:test';
import assert from 'node:assert/strict';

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


const commercial=load(await compile('src/lib/saasCommercial.js'),{'@/lib/saasPlanPricing':pricingMod},{URLSearchParams});
const raw=catalogMod.createPlanCatalog();
const pub=pubMod.sanitizePublicPlanCatalog(raw);
test('branch-inclusive public order matches checkout across all four cycles',()=>{
  for(const [months,total] of [[1,544],[3,1550.4],[6,2937.6],[12,5222.4]]){
    const input={planId:'lite',users:5,branches:2,months};
    const {quote}=commercial.publicOrder(pub,input);
    assert.equal(quote.recurring,total);
    assert.equal(quote.pack.amount,49);
    assert.equal(Math.round(quote.recurring*100),pricingMod.calculatePlanQuotePaise(raw,input).recurringPaise);
  }
});
test('wizard to signup keeps exact fixed, custom and hybrid quotes',()=>{
  const rec=recMod.recommendPlans(raw,{employees:20,branches:7,months:3,needsCrm:true,needsCalling:true,needsGst:true});
  for(const item of [rec.bestCustom,rec.bestHybrid,rec.bestFixed]){
    const input={planId:item.planId,users:20,branches:7,months:3,quantities:item.quantities||{}};
    const url=new URL(commercial.signupPath(input),'https://example.org');
    const selected=commercial.readOrder(url.searchParams);
    assert.deepEqual(JSON.parse(JSON.stringify(selected)),JSON.parse(JSON.stringify(input)));
    assert.equal(commercial.publicOrder(pub,selected).quote.recurring,item.quote.recurring);
  }
});
test('invalid cycle, fractional users and unavailable modules fail before payment',()=>{
  const input={planId:'lite',users:4,months:1,branches:1};
  for(const update of [{users:2.5},{months:2},{branches:0},{quantities:{NOT_A_MODULE:1}}]){
    assert.throws(()=>commercial.publicOrder(pub,{...input,...update}));
  }
});
