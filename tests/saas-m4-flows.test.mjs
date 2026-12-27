import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile,load } from './saas-access.test.mjs';
import crypto from 'node:crypto';
import sharp from 'sharp';
import { NextResponse } from 'next/server.js';

const money=load(await compile('src/lib/saasMoney.js'),{'node:crypto':crypto});
const invoices=load(await compile('src/lib/saasInvoices.js'),{'@/lib/saasMoney':money});
const config=load(await compile('src/config/saasPlanCatalog.js'),{});
const pricing=load(await compile('src/lib/saasPlanPricing.js'),{'../config/saasPlanCatalog.js':config});
const commercial=load(await compile('src/lib/saasCommercial.js'),{'@/lib/saasPlanPricing':pricing},{URLSearchParams});
const source=await compile('src/app/api/public/saas-quote/[token]/route.js');
const token='a'.repeat(48),context={params:Promise.resolve({token})};
const url='https://example.org/api/public/saas-quote/'+token;
function fixture(status='APPROVED'){
  const q={status,quote_code:'DEMO',version_number:1,created_at:'2026-01-01',valid_until:'2099-01-01',total_paise:49500,
    selection_json:{planId:'lite',users:5,months:1,branches:1,quantities:{}},sanitized_summary_json:{company:'<script>bad</script>',plan:'Lite',lines:[]}};
  const db={from(){return this;},select(){return this;},eq(){return this;},in(key,states){this.states=states;return this;},
    gt(){return this;},maybeSingle(){return {data:this.states.includes(q.status)?q:null};},
    update(patch){this.patch=patch;return this;},single(){if(!this.states.includes(q.status))return {error:true};Object.assign(q,this.patch);return {};}};
  return load(source,{'node:crypto':crypto,'next/server':{NextResponse},sharp,'@supabase/supabase-js':{createClient:()=>db},
    '@/lib/saasInvoices':invoices,'@/lib/saasMoney':money,'@/lib/saasCommercial':commercial},{URL,Response,process:{env:{}}});
}
test('approved quotation produces escaped HTML, valid PDF and one acceptance',async()=>{
  const route=fixture();
  const html=()=>route.GET(new Request(url,{headers:{accept:'text/html'}}),context).then(r=>r.text());
  assert.match(await html(),/&lt;script&gt;/);
  const pdf=await route.GET(new Request(url+'?format=pdf'),context);
  assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0,4).toString(),'%PDF');
  const accept=()=>route.POST(new Request(url,{method:'POST',body:new URLSearchParams({decision:'ACCEPTED'})}),context);
  assert.equal((await accept()).status,303);
  assert.match(await html(),/workspace-signup/);
  assert.equal((await accept()).status,404);
});
test('draft, rejected, stale and superseded quote links are unavailable',async()=>{
  for(const status of ['DRAFT','REJECTED','EXPIRED','SUPERSEDED']){
    assert.equal((await fixture(status).GET(new Request(url),context)).status,404);
  }
});

const onboardingCode=await compile('src/app/actions/saasOnboarding.js');
function onboarding(approved,allow){
  const db={from(){return this;},select(){return this;},eq(){return this;},data:[{module_key:'ATTENDANCE'}]};
  return load(onboardingCode,{'@supabase/supabase-js':{createClient:()=>db},'@/lib/saasTenantCenter':{canOpenBilling:()=>allow},
    '@/lib/saasAccess':{SAAS_UUID:/^tenant$/,requireSaasTenant:async(_db,_id,options)=>{
      assert.equal(options.manage,true);
      return {role:{role:'admin',is_approved:approved},master:false};
    }}},{process:{env:{}}});
}
test('onboarding requires approved billing access and checks module ownership on reads and writes',async()=>{
  for(const actor of [onboarding(false,true),onboarding(true,false)]) {
    assert.equal((await actor.getTenantOnboardingProgress('tenant')).success,false);
    assert.equal((await actor.updateTenantOnboardingStep({tenantId:'tenant',stepKey:'first_task'})).success,false);
  }
  const admin=onboarding(true,true);
  const result=await admin.getTenantOnboardingProgress('tenant');
  assert.equal(result.success,true);
  assert.ok(result.steps.some(s=>s.key==='attendance_setup'));
  assert.ok(!result.steps.some(s=>s.key==='crm_pipeline_setup'));
  assert.match((await admin.updateTenantOnboardingStep({tenantId:'tenant',stepKey:'crm_pipeline_setup'})).error,/outside subscription/);
});
