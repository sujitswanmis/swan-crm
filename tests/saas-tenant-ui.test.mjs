import {test} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import * as icons from 'lucide-react';
import {renderToStaticMarkup} from 'react-dom/server';
import {compile,load,source,TENANT,ACTOR,OTHER} from './saas-access.test.mjs';
import * as config from '../src/config/saasPlanCatalog.js';
import * as pricing from '../src/lib/saasPlanPricing.js';
import * as center from '../src/lib/saasTenantCenter.js';

const permission=load(await compile('src/utils/permissionUtils.js'),{
  '../config/integrationsConfig.js':{INTEGRATION_PAGE:{},INTEGRATION_PAGE_IDS:[],INTEGRATION_TABS:[]},
  '../config/whatsappMessageLogsConfig.js':{WHATSAPP_LOG_PAGE_ID:'sent_logs',WHATSAPP_LOG_VIEW_IDS:[]},
  './platformDetection.js':{detectClientPlatform:()=>({}),PLATFORM_LABELS:{}},
  '../config/crmTheme.js':{THEME_CONFIG_ID:'theme-config'},
  '../components/UserManagement/utils/rolePresets.js':{THEME_CONFIG_ADMIN_ROLES:[]},
});
const deps={
  react:React,'./TenantSubscriptionCenter.module.css':{},'@/lib/saasTenantCenter':center,
  '@/config/saasPlanCatalog':config,'@/lib/saasPlanPricing':pricing,'@/app/actions/saasTenantCenter':{},
  '@/utils/permissionUtils':permission,'@/utils/saasEntitlements':{PROCESS_TO_TABS_MAP:{},isFeatureEntitled:()=>false},
};
const component=async name=>load(await compile('src/components/SaaS/'+name+'.jsx'),deps);
const resize=load(await compile('src/utils/tableColumnResize.js'),{react:React});
const matrix=await load(await compile('src/components/SaaS/SaasPlanMatrix.jsx'),{
  '@/utils/tableColumnResize':resize,
  react:React,'./SaasPlanMatrix.module.css':{},'@/config/saasPlanCatalog':config,
});
deps['./SaasPlanMatrix']=matrix;
const builder=await component('TenantPlanBuilder');
deps['./TenantPlanBuilder']=builder;
deps['./TenantLicences']=await component('TenantLicences');
deps['./SaasCheckoutPanel']={default:()=>null};
deps['./SaasBillingDocuments']={default:()=>null};
deps['./SaasUsageBillingPanel']={default:()=>null};
deps['./TenantOnboardingWizard']={default:()=>null};
deps['@/utils/saasTenantLocalDb']={};
const Center=(await component('TenantSubscriptionCenter')).default;
const Entry=(await component('SubscriptionEntry')).default;
const render=(C,props)=>renderToStaticMarkup(React.createElement(C,props));
const data={catalog:config.createPlanCatalog(),branches:1,active:1,current:null,items:[],revision:1,checkedAt:Date.now()};

test('billing registration, permissions and admin-only entry points',()=>{
  const id='subscription_billing';
  const access={settings:{view:true,is_manager:true,sub_items:{[id]:{view:true}}}};
  for(const role of [...center.billingRoles,'agent','manager','hod','telecaller','hr','customer']){
    const allowed=center.billingRoles.includes(role);
    assert.equal(permission.getSubItemPermissions(access,role,'settings',id,'web').view,allowed);
    assert.equal(!!render(Entry,{role,access}),allowed);
  }
  access.settings.sub_items[id].view=false;
  assert.equal(render(Entry,{role:'admin',access}),'');
  for(const file of ['src/config/modulesConfig.jsx','src/components/CRMContainer.jsx','src/components/Settings/SettingsContainer.jsx'])
    assert.match(source(file),/id: 'subscription_billing', label: 'Subscription & Billing'/);
  assert.match(source('src/components/UserManagement/utils/rolePresets.js'),/subscription_billing: \{\s*view: manages &&/);
  const staff=render(Entry,{role:'agent',employee:true,actor:ACTOR,tenantId:TENANT});
  assert.match(staff,/Request permission/);
  assert.match(staff,/Request licence/);
  assert.doesNotMatch(staff,/₹|Invoices|price|Compare plans/);
});

test('eight sections, all tiers, store, draft-only safety and paid licence controls',()=>{
  const page=render(Center,{tenantId:TENANT});
  assert.equal((page.match(/aria-pressed/g)||[]).length,8);
  const compare=render(builder.default,{data,section:'compare'});
  for(const name of ['Starter','Pro+','Growth+','Ultra+','Infinite']) assert.ok(compare.includes('Choose '+name));
  assert.match(compare,/View All 10 Plans/);
  assert.match(compare,/Build Custom/);
  assert.match(compare,/Hybrid/);
  assert.match(compare,/₹1,199/);
  for(const c of config.PLAN_CYCLES) if(c.discount>0) assert.ok(compare.includes(c.discount+'% off'));
  const fullMatrix=render(matrix.default,{catalog:{...data.catalog,cycles:config.PLAN_CYCLES,features:config.PLAN_FEATURES},defaultView:'matrix'});
  for(const plan of data.catalog.plans) assert.ok(fullMatrix.includes('Choose '+plan.name));
  assert.match(fullMatrix,/role="region" aria-label="Compare plans" tabindex="0"/i);
  assert.equal((fullMatrix.match(/scope="col"/g)||[]).length,data.catalog.plans.length+3);
  assert.equal((fullMatrix.match(/class="column-resizer/g)||[]).length,data.catalog.plans.length+2);
  assert.match(fullMatrix,/Branch Limit/);
  assert.match(fullMatrix,/Standalone Value/);
  assert.match(fullMatrix,/Differences Only/);
  assert.match(fullMatrix,/Badge Guide/);
  const store=render(builder.default,{data:{...data,pending:true},section:'store'});
  assert.match(store,/disabled=""[^>]*>Submit cart/);
  assert.match(store,/Download estimate/);
  assert.match(store,/Hybrid/);
  assert.match(store,/Custom/);
  const licences=deps['./TenantLicences'].default;
  assert.doesNotMatch(render(licences,{data}),/Assign seat/);
  assert.match(render(licences,{data:{...data,workspace:{},items:[{id:OTHER,code:'GEO',assigned:[ACTOR],quantity:1}]}}),/Transfer/);
  const billing=source('src/components/Settings/TenantBillingConfig.jsx');
  assert.match(billing,/BillingHistory/);
  assert.match(billing,/cf_order_id/);
  assert.match(source('src/components/SaaS/TenantSubscriptionCenter.jsx'),/open_saas_renewal_modal/);
});

test('offline queue uses opaque IDs and repeats only after server validation',async()=>{
  const db=new Map();
  let payload,call;
  const indexedDB={open(){
    const op={result:{close(){},transaction(){
      const tx={objectStore(){return {put(v,k){db.set(k,v);return {};},get(k){return {result:db.get(k)};}};}};
      queueMicrotask(()=>tx.oncomplete());
      return tx;
    }}};
    queueMicrotask(()=>op.onsuccess());
    return op;
  }};
  const local=load(await compile('src/utils/saasTenantLocalDb.js'),{
    './offlineSync':{enqueueOfflineAction:async(_,entity,p)=>{assert.equal(entity,'saas_tenant_change');payload=p;return {queueId:1};}},
    './supabase/client':{},'@/app/actions/saasTenantCenter':{changeTenantCenter:async req=>{call=req;return {success:false,error:'Expired'};}},
  },{navigator:{onLine:false},crypto,indexedDB});
  const scope={tenantId:TENANT,actor:ACTOR};
  assert.equal((await local.sendCenterChange(scope,{kind:'submit',total:500})).queued,true);
  assert.equal(payload.total,undefined);
  assert.equal(call,undefined);
  await assert.rejects(local.replayTenantChange({...payload,actor:OTHER}),/mismatch/);
  await assert.rejects(local.replayTenantChange(payload),/Expired/);
  assert.equal(call.total,500);
  assert.equal(call.requestId,payload.requestId);
  assert.equal(center.mergeHistory([{request_id:'A',created_at:'1'}],[{request_id:'A',created_at:'2'}]).length,1);
});
test('orders and assignments have separate view controls and keep complete printable invoices',()=>{
  const admin=source('src/components/SaaS/SuperAdminSaasPanel.jsx');
  const billing=source('src/components/Settings/TenantBillingConfig.jsx');
  for(const [file,key,state,setter] of [
    [admin,'SaaS/cashfree-orders','cashfreeView','setCashfreeView'],
    [billing,'settings_tenant_assigned_users','assignedView','setAssignedView']
  ]){
    assert.ok(file.includes('['+state+', '+setter+'] = useTableViewPreference(\''+key+'\')'));
    assert.ok(file.includes('<TableViewToggle view={'+state+'} onChange={'+setter+"} style={{ display: 'inline-flex' }}"));
  }
  assert.match(admin,/<SaasDataTable id="cashfree-orders"[^>]*view=\{cashfreeView\} hideToggle>\s*<table/);
  assert.match(admin,/<SaasDataTable id="invoice-v2" paginate=\{false\}[^>]*>\s*<table/);
  const assigned=billing.split('<SettingsGrid id="assigned_users"')[1].split('</SettingsGrid>')[0];
  assert.match(assigned,/rows=\{filteredAssigned\} filters=\{\[moduleUserSearch, moduleRoleFilter\]\}/);
  assert.match(assigned,/<MobileTableView id="settings_tenant_assigned_users" view=\{assignedView\} hideToggle>\s*<table/);
  const print=billing.split('<SettingsGrid id="invoice_items"')[1].split('</SettingsGrid>')[0];
  assert.match(print,/printable rows=\{items\}/);
  assert.doesNotMatch(print,/MobileTableView|TableViewToggle/);
});

test('seat adjustments keep one labelled input per module and show the prorated amount',async()=>{
  const table=load(await compile('src/components/common/WorkspaceDataTable.jsx'),{
    react:React,'./StandardTablePagination':{},'./CRMDesignSystem':{},'./MobileTableView':{},
    './WorkspaceDataTable.module.css':{},'@/utils/tableColumnResize':resize,
  });
  // Seed the two module lists and the first map (seat quantities) without calling the billing API.
  const list=[{process_code:'ATTENDANCE',display_name:'Attendance',monthly_rate_per_user:99,licensed_seats:5}];
  let seeded=false;
  const modal=load(await compile('src/components/SaaS/AddonPurchaseModal.jsx'),{
    react:{...React,useState(initial){
      if(Array.isArray(initial)) return React.useState(list);
      if(!seeded && initial && typeof initial==='object'){
        seeded=true;
        return React.useState({ATTENDANCE:2});
      }
      return React.useState(initial);
    }},
    'lucide-react':icons,'@/components/common/WorkspaceDataTable':table,
    '@/app/actions/saasSubscription':{},'@/lib/saasBilling':{},'@/components/SaaS/CashfreeCheckoutButton':{},
  });
  const html=render(modal.default,{isOpen:true,subscription:{days_remaining:15}});
  assert.match(html,/role="region" aria-label="Module seat adjustments" tabindex="0"/i);
  assert.equal((html.match(/aria-label="Add seats for Attendance"/g)||[]).length,1);
  assert.match(html,/aria-label="Decrease seats for Attendance"/);
  assert.match(html,/aria-label="Increase seats for Attendance"/);
  assert.match(html,/data-label="New Total"[^>]*>7u/);
  assert.match(html,/data-label="Cost \(15d\)"[^>]*>₹99/);
  const breakpoint=Number(html.match(/@container \(max-width: (\d+)px\)/)?.[1]);
  const minimum=Number(html.match(/<table[^>]*min-width:(\d+)px/)?.[1]);
  assert.ok(minimum>0 && breakpoint>=minimum,'Seat controls must reflow before the grid overflows');
  assert.equal((html.match(/class="column-resizer/g)||[]).length,6);
});

test('GST lookup uses the keyboard-scrollable workspace grid with sticky headers',async()=>{
  const file='src/components/FinanceGst/FinanceGstModule.jsx';
  assert.ok((await compile(file)).length);
  assert.match(source(file),/<WorkspaceDataTable compact id="finance-gst-tax-codes" label="GST tax codes"[^]*?<tbody>\s*\{taxCodes.map/);
  const table=source('src/components/common/WorkspaceDataTable.jsx');
  assert.match(table,/className=\{styles.viewport\}[^>]*role="region" aria-label=\{label\} tabIndex=\{0\}/);
  const css=source('src/components/common/WorkspaceDataTable.module.css');
  assert.match(css,/\.viewport\s*\{[^}]*overflow: auto/);
  assert.match(css,/thead > tr > th\s*\{[^}]*position: sticky/);
});

test('all modified CRM React components compile with installed Next SWC',async()=>{
  for(const file of ['CRMContainer','Home/WorkspaceHome','Settings/BusinessProfile','Settings/SettingsContainer',
    'Settings/TenantBillingConfig','UserManagement/UserManagementContainer','UserManagement/tabs/UserManageTab','SaaS/SuperAdminSaasPanel'])
    assert.ok((await compile('src/components/'+file+'.jsx')).length);
});
