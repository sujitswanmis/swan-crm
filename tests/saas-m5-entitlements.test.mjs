import {test} from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {compile, load, harness, TENANT, ACTOR, OTHER, USER, billing} from './saas-access.test.mjs';
import * as config from '../src/config/saasPlanCatalog.js';
import * as pricing from '../src/lib/saasPlanPricing.js';
import * as money from '../src/lib/saasMoney.js';
import * as ent from '../src/utils/saasEntitlements.js';
import * as permissions from '../src/utils/permissionUtils.js';

const catalog = config.createPlanCatalog();
const checkout = load(await compile('src/lib/saasCheckout.js'), {
  '@/config/saasPlanCatalog':config, '@/lib/saasPlanPricing':pricing, '@/lib/saasMoney':money,
});
const selection = (planId, quantities = {}, users = 5, branches = 1, months = 1) =>
  checkout.buildServerCheckoutQuote({catalog, catalogRevision:1,
    selection:{planId, quantities, users, branches, months, timing:'renewal'}});
const flags = payload => Object.fromEntries(payload.entitlements.map(row => [row.module_key,row.is_enabled]));
const allowed = (id, map) => ent.isFeatureEntitled(id, map, TENANT);

test('all ten plans preserve price, cycle and branch boundaries through checkout', () => {
  let checks = 0;
  for (const plan of catalog.plans) {
    const limits = plan.branches === null ? [1,1000] : [0,1,5,26,100].map(n=>n+plan.branches);
    for (const {months} of config.PLAN_CYCLES) for (const users of [1,10,100]) for (const branches of limits) {
      const q = selection(plan.id, {}, users, branches, months);
      const expected = pricing.calculatePlanQuote(catalog,{planId:plan.id, users, branches, months});
      assert.equal(q.breakdown.totalPaise, Math.round(expected.total*100));
      const {branchLimit} = q.workspacePayload;
      assert.equal(branchLimit, plan.branches === null || expected.pack.slots === null ? null : plan.branches + expected.pack.slots);
      checks++;
    }
  }
  assert.equal(checks, 564);
});

test('paid tenant matrix enforces WhatsApp, AI aliases, Location Master, voice and analytics independently', () => {
  for (const [i,plan] of catalog.plans.entries()) {
    const map = flags(selection(plan.id).workspacePayload);
    assert.equal(allowed('location_master',map),true);
    assert.equal(allowed('whatsapp_official',map),i>=4);
    assert.equal(allowed('callcenter',map),i>=4);
    for (const key of ['ai','new_swan_ai','aicallcenter']) assert.equal(allowed(key,map),i===9);
    assert.equal(allowed('dashboard',map),i>=4);
    assert.equal(permissions.planAllowsSubItem(map,'analytics','scorecard'),i>=5);
    for (const feature of config.PLAN_FEATURES.filter(f=>f.kind==='control')) {
      assert.equal(map['PLAN_CONTROL_'+feature.code],i+1>=feature.tier);
    }
  }
  const lite = flags(selection('lite').workspacePayload);
  const role = {_tenantEntitlements:lite,location_master:{view:true,add:true,edit:true,delete:true}};
  const loc = permissions.getModulePermissions(role,'agent','location_master');
  assert.equal(loc.view,true);
  assert.equal(loc.add,true);
  assert.equal(loc.edit,false);
  assert.equal(loc.delete,false);
  role.location_master.sub_items = {states:{view:true,add:true,edit:true,delete:true}};
  for (const userRole of ['admin','agent']) {
    const state = permissions.getSubItemPermissions(role,userRole,'location_master','states');
    assert.equal(state.view,true);
    assert.equal(state.edit,false);
    assert.equal(state.delete,false);
  }
  assert.equal(permissions.getSubItemPermissions(role,'masteradmin','location_master','states').edit,true);
  assert.equal(permissions.getModulePermissions({_tenantEntitlements:lite},'agent','location_master').view,false);
  assert.equal(allowed('whatsapp_official',{WHATSAPP_OFFICIAL:false}),true);
  assert.equal(allowed('location_master',{PARTY_MASTER:false}),false);
  assert.equal(allowed('aicallcenter',{CALLING_STANDALONE:true}),true);
});

test('missing paid controls deny even tenant admin, while existing role denials still apply on Infinite', () => {
  const lite = flags(selection('lite').workspacePayload);
  const infinite = flags(selection('infinite').workspacePayload);
  for (const [module,tab] of [
    ['user_management_new','roles'],['user_management_new','hierarchy'],['user_management_new','sessions'],
    ['user_management_new','audit'],['attendance','geofencing'],['analytics','scorecard'],['leads','01 - New Stage'],
    ['leads','lead_dashboard'],['party','s08'],['channel_ops','S13'],['channel_ops','C06'],
    ['recruiter','S12'],['payroll','dashboard'],
  ]) {
    const denied = permissions.getSubItemPermissions({_tenantEntitlements:lite},'admin',module,tab);
    for(const flag of ['view','add','edit','delete']) assert.equal(denied[flag],false);
    assert.equal(permissions.planAllowsSubItem(infinite,module,tab),true);
    assert.equal(permissions.getSubItemPermissions({_tenantEntitlements:infinite,[module]:{view:false}},'agent',module,tab).view,false);
  }
  for (const [module,tab] of [['attendance','my_attendance'],['leads','all_leads'],['party','all_party_stage'],['channel_ops','ALL']]) {
    assert.equal(permissions.planAllowsSubItem(lite,module,tab),true);
  }
});

test('one Geo licence is visible to its assignee only, without returning the roster', async () => {
  const q = selection('lite',{GEO:1,ROLES:1});
  assert.equal(q.breakdown.totalPaise,59300);
  const w = q.workspacePayload;
  assert.equal(w.pools.find(p=>p.code==='GEO').quantity,1);
  assert.ok(!w.pools.some(p=>p.code==='ROLES'));
  const items = [{code:'GEO',assigned:[USER]}];
  const {actions, calls} = harness({role:'agent',tables:{tenant_entitlements:w.entitlements.map(e=>({...e,tenant_id:TENANT}))},
    rpc:(name,params)=>{
      assert.equal(name,'saas_center_snapshot');
      assert.equal(params.t,TENANT);
      return {data:{workspace:w,items}};
    }});
  const read = () => actions.getTenantEntitlements(TENANT);
  const first = await read();
  assert.equal(first.success,true);
  assert.equal(first.entitlements.PLAN_CONTROL_GEO,false);
  assert.equal(first.entitlements.PLAN_CONTROL_ROLES,true);
  assert.ok(!JSON.stringify(first).includes(USER));
  items[0].assigned=[ACTOR];
  assert.equal((await read()).entitlements.PLAN_CONTROL_GEO,true);
  items[0].assigned=[];
  assert.equal((await read()).entitlements.PLAN_CONTROL_GEO,false);
  assert.equal((await actions.getTenantEntitlements(OTHER)).success,false);
  assert.equal(calls.filter(c=>c.rpc).length,3);
  assert.equal(ent.applyControlAssignments(flags(w),null,ACTOR).PLAN_CONTROL_GEO,false);
});

test('shared leads and calling seats have separate capacity and a common employee cap', async () => {
  const w = selection('custom',{LEADS_ONLY:2,LEADS_WITH_CALLING:3},8).workspacePayload;
  const seats = code => w.entitlements.find(e=>e.module_key===code).licensed_seats;
  assert.equal(seats('LEADS_ONLY'),5);
  assert.equal(seats('CALLING_STANDALONE'),3);
  assert.equal(seats('LEADS_WITH_CALLING'),3);
  assert.equal(w.pools.reduce((n,p)=>n+p.quantity,0),5);
  const fixed = selection('pro_plus').workspacePayload;
  assert.equal(fixed.pools.filter(p=>['LEADS_ONLY','CALLING_STANDALONE','LEADS_WITH_CALLING'].includes(p.code)).length,1);
  const {admin, access, tables} = harness({tables:{
    tenant_entitlements:w.entitlements.map(e=>({...e,tenant_id:TENANT,config_json:{licensed_seats:e.licensed_seats}})),
    tenant_subscriptions:[{tenant_id:TENANT,user_seat_limit:8}],
  }});
  const seatsModule = load(await compile('src/lib/saasSeatLimits.js'),{
    'server-only':{}, '@/lib/saasAccess':access, '@/utils/saasEntitlements':ent,
    '@/lib/saasBilling':billing,'@/utils/permissionUtils':permissions,
  });
  const employee = (...modules) => ({user_id:crypto.randomUUID(),tenant_id:TENANT,role:'agent',
    is_approved:true,emp_status:'Active',module_access:Object.fromEntries(modules.map(m=>[m,{view:true}]))});
  const add = user => seatsModule.assertTenantModuleSeatsAvailable(admin,TENANT,[{afterUser:user}]);
  tables.user_roles=[employee('leads','callcenter'),employee('leads','callcenter'),employee('leads','callcenter'),employee('leads')];
  assert.equal((await add(employee('leads'))).allowed,true);
  await assert.rejects(add(employee('callcenter')), /seat limit/i);
  tables.user_roles=Array.from({length:5},()=>employee('leads'));
  await assert.rejects(add(employee('callcenter')), /Unique Leads and Calling users/);
  assert.equal((await add(employee('aicallcenter'))).allowed,true);
});

test('only Master Admin can see catalog, GST and gateway configuration checks', async () => {
  const code = await compile('src/app/actions/saasCheckout.js');
  const tax = {gst_enabled:true,seller_gstin:'',seller_address:'',seller_state_code:''};
  const rows = {saas_tax_config:tax,saas_plan_versions:null};
  let master = false;
  const db = {from(table) {
    return {
      select(){return this;},eq(){return this;},lte(){return this;},order(){return this;},limit(){return this;},
      maybeSingle(){return {data:rows[table]};},then(done){done({data:[]});},
    };
  }};
  const actions = load(code,{
    'node:crypto':crypto, '@supabase/supabase-js':{createClient:()=>db},
    '@/lib/saasAccess':{requireSaasMaster:async()=>{if(!master) throw new Error('Master required');}},
    '@/lib/saasCheckout':checkout, '@/lib/saasLifecycle':{}, '@/lib/saasTenantCenter':{},
    '@/lib/saasMoney':money, '@/lib/saasCoupons':{},
    '@/lib/cashfree':{getCashfreeConfigStatus:()=>({checkoutMode:'sandbox',configured:true,secret:'never-expose'})},
  },{process:{env:{}}});
  const denied = await actions.getMasterBillingCockpit();
  assert.equal(denied.success,false);
  assert.equal(denied.readiness,undefined);
  master=true;
  const first = await actions.getMasterBillingCockpit();
  assert.equal(first.readiness.revision,null);
  assert.match(first.readiness.taxIssue,/GSTIN/);
  assert.equal(first.readiness.gatewayMode,'sandbox');
  assert.equal(JSON.stringify(first).includes('never-expose'),false);
  rows.saas_plan_versions={revision:2};
  Object.assign(tax,{seller_gstin:'03ABCDE1234F1Z5',seller_state_code:'27'});
  assert.match((await actions.getMasterBillingCockpit()).readiness.taxIssue,/state code/);
  tax.seller_state_code='03';
  assert.match((await actions.getMasterBillingCockpit()).readiness.taxIssue,/address/);
  tax.seller_address='Test billing address';
  const {readiness} = await actions.getMasterBillingCockpit();
  assert.equal(readiness.revision,2);
  assert.equal(readiness.taxIssue,null);
});
