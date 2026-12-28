import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import crypto from 'node:crypto';
import * as permissions from '../src/utils/permissionUtils.js';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// Run the real handlers with in-memory data. No Next server or network access.
function load(path, imports, globals) {
  const source = readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  const { outputText, diagnostics } = ts.transpileModule(source, {
    fileName: path, reportDiagnostics: true,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, allowJs: true }
  });
  assert.equal(diagnostics.length, 0);
  const exports = {};
  vm.runInNewContext(outputText, {
    exports, Buffer, AbortSignal, URL, URLSearchParams, Response, React,
    process:{env:{WHATSAPP_APITXT_ENCRYPTION_KEY:'11'.repeat(32)}},
    fetch:(...args)=>network(...args), ...globals,
    require(name) {
      if (!Object.hasOwn(imports, name)) throw Error('Unexpected import ' + name);
      return imports[name];
    }
  }, { filename: path });
  return exports;
}


let network;
const imports = { 'server-only':{},'node:crypto':crypto,react:{...React,default:React} };
for (const name of ['whatsappApiTxt','whatsappBspEngine','whatsappWebhookEngine','whatsappProviderAdapters']) {
  imports['@/lib/'+name] = load('src/lib/'+name+'.js',imports);
}
const api = imports['@/lib/whatsappApiTxt'];
const adapters = imports['@/lib/whatsappProviderAdapters'];
const cache = load('src/utils/whatsappOfficialCache.js',imports);
const meta = {api_version:'v23.0',waba_id:'100',access_token:'mock-only',phone_number_id:'123'};
const target = {workspace:'TNT00010',provider:'meta'};
const sample = {name:'order',language:'en_US',status:'APPROVED',body:'Ready {{1}}'};
const phone='919000000000';
const json = x=>Response.json(x);
test('approved templates use distinct languages, ignore pending, reject conflicts',()=>{
  const rows=adapters.approvedTemplates([sample,sample,{...sample,language:'hi'},{...sample,status:'PENDING',name:'ignored'}]);
  assert.equal(rows.length,2);
  assert.throws(()=>adapters.approvedTemplates([sample,{...sample,body:'Changed'}]),/Conflicting/);
  assert.throws(()=>adapters.approvedTemplates([{...sample,language:''}]),/language/);
});
test('Meta pagination never follows an untrusted next URL, WATI uses the saved tenant',async()=>{
  let seen=0;
  network=async (url,options)=>{
    assert.equal(options.redirect,'error');
    assert.equal(new URL(url).host,'graph.facebook.com');
    if (++seen===1) return json({data:[sample],paging:{next:'https://example.org',cursors:{after:'cursor&x'}}});
    assert.equal(new URL(url).searchParams.get('after'),'cursor&x');
    return json({data:[{...sample,language:'hi'}]});
  };
  assert.equal((await adapters.fetchApproved('meta',meta)).length,2);
  const wati={endpoint_url:'https://live.wati.io/345/api/v1/sendTemplateMessage',access_token:'fake'};
  assert.equal(adapters.templateSource('wati',wati),'https://live.wati.io/345/api/ext/v3/messageTemplates');
  assert.throws(()=>adapters.templateSource('wati',{...wati,endpoint_url:'https://live.wati.io.example.org'}));
  network=async()=>json({data:{items:[sample]}});
  assert.equal((await adapters.fetchApproved('wati',wati)).length,1);
});
test('Twilio Content and account balance use separate requests, Gupshup encodes ordered params',async()=>{
  const c={api_key:'fake',account_sid:'AC'+'1'.repeat(32),from_number:'+919111111111'};
  const m={name:'HX'+'2'.repeat(32),phone,values:['a&b']};
  const request=adapters.twilioRequest(c,m);
  assert.equal(request.body.get('To'),'whatsapp:+'+phone);
  assert.equal(request.body.get('ContentVariables'),'{"1":"a&b"}');
  assert.throws(()=>adapters.twilioRequest(c,{...m,name:'wrong'}));
  network=async url=>{assert.match(url,/Balance.json$/);return json({balance:'0.00',currency:'USD'});};
  assert.equal((await adapters.getWallet(c)).amount,0);
  network=async()=>json({balance:'4',currency:'USD',account_sid:'other'});
  await assert.rejects(adapters.getWallet(c));
  const gs=adapters.gupshupRequest({...c,app_name:'Example',source_number:c.from_number},m);
  assert.deepEqual(JSON.parse(gs.body.get('template')).params,m.values);
});
test('API TXT media uses fixed provider origin and reports only explicit billing data',async()=>{
  const scope={key:'t/HQ',code:target.workspace};
  const id=api.credentialId(scope,'custom');
  const config={apitxt_v1:{[id]:api.sealApiTxt(id,{project:'PROJ_example',key:'private-mock'})}};
  network=async(url,options)=>{
    assert.equal(new URL(url).origin,'https://apitxt.com');
    assert.equal(options.redirect,'error');
    return new Response('bytes');
  };
  await api.downloadApiTxtMedia(config,'custom',scope,'wamid.test');
  await assert.rejects(api.downloadApiTxtMedia(config,'custom',scope,'https://example.org'));
  for(const amount of ['1.25','0',undefined,'invalid']) {
    network=async()=>json({status:200,message:'Success',request_id:'WA_example',total_credits:amount});
    const receipt=await api.sendApiTxt({config,provider:'custom',scope,phone,message:{type:'text',text:'Example'}});
    assert.equal(receipt.tracking.charge,Number.isFinite(Number(amount))?Number(amount):undefined);
    assert.doesNotMatch(JSON.stringify(receipt),/private-mock/);
  }
});

function fixture({trusted=false,jobs=[],withApiTxt=false}={}) {
  const hook={enabled:true,id:'hook',account:'123',adapter:'meta',tenant_id:'one',...target};
  const config={enabled_providers:['meta','custom'],client_allocations:{[target.workspace]:{credentials:{meta}}}};
  if (withApiTxt) {
    config.custom_bsps=[{id:'custom',auth_type:'ApiTxt'}];
    config.apitxt_v1={};
    for (const scope of ['one/HQ','one/TNT00010-B0001','two/HQ']) {
      const id=api.credentialId({key:scope},'custom');
      config.apitxt_v1[id]=api.sealApiTxt(id,{project:'PROJ_sample',key:'mock-'+scope});
    }
  }
  const tables={
    tenants:[{id:'one',tenant_code:target.workspace,name:'Company'},{id:'two',tenant_code:'TNT00020',name:'Another'}],
    tenant_branches:[1,2].map(n=>({tenant_id:'one',branch_code:'TNT00010-B000'+n,branch_name:'Branch '+n})),
    whatsapp_settings:[{api_key:JSON.stringify(config)}],wa_official_hooks:[hook],
    wa_official_template_sources:[],wa_official_replies:[],whatsapp_message_logs:[],
    wa_official_events:[{hook_id:'hook',account:'123',phone,kind:'media',event_key:'a'.repeat(64),
      payload:{type:'image',image:{id:'745'}},occurred_at:new Date(Date.now()-5000).toISOString()}]
  };
  const calls=[];
  const db={
    from(name) {
      const list=tables[name];
      assert.ok(list,name);
      let rows=list;
      return {
        select(){return this;},limit(){return this;},order(){return this;},in(){return this;},
        eq(k,v){rows=rows.filter(r=>r[k]===v);return this;},
        match(filters){for(const [k,v] of Object.entries(filters))this.eq(k,v);return this;},
        single(){return {data:rows[0]};},maybeSingle(){return this.single();},
        then(resolve){resolve({data:rows});},
        upsert(row){list.push(row);return {};},
        insert(row){
          if(name==='wa_official_replies' && list.some(r=>r.reply_key===row.reply_key))return {error:true};
          list.push(row);return {};
        },
        update(value){
          const apply=()=>{rows.forEach(row=>Object.assign(row,value));return {};};
          return {match:filters=>{
            this.match(filters);
            if(name==='wa_official_replies')return apply();
            return {eq:(key,v)=>{this.eq(key,v);return {lte:apply};}};
          }};
        }
      };
    },
    rpc(name,params){
      calls.push({name,params});
      if(name==='wa_claim_template_sync')return {data:jobs};
      if(name==='wa_official_chat_page')return {data:[{phone,item_key:'i'+'a'.repeat(64),kind:'media',
        payload:{type:'image',image:{caption:'Invoice',id:'private-media-id'},secret:'hidden'}}]};
      if(name==='wa_official_campaign_costs')return {data:[{campaign:'Example',amount:null},{campaign:'Free',amount:0}]};
      throw Error('Unexpected RPC');
    }
  };
  const actor={adminClient:db,isAdmin:true,role:'admin',user:{id:'test'},tenantId:'one',
    roleRow:{module_access:{whatsapp_official:{view:true}}}};
  const actions=load('src/app/actions/whatsappOfficialOperations.js',{...imports,
    '@/lib/serverAuthGuard':{requireAuthenticatedOrTrustedJob:async()=>actor,isTrustedServerJob:()=>trusted},
    '@/utils/permissionUtils':permissions,'@/utils/supabase/adminClient':{getAdminClient:()=>db}
  });
  return {actor,actions,tables,hook,calls};
}

test('tenant, assigned branches, role and sender are checked before reading chat',async()=>{
  const {actor,actions,hook,calls}=fixture();
  assert.equal((await actions.readOfficialChat({...target,workspace:'TNT00020'})).success,false);
  actor.roleRow.module_access.assigned_branch_codes=['TNT00010-B0001'];
  assert.equal((await actions.readOfficialChat(target)).success,false);
  assert.equal((await actions.readOfficialChat({...target,workspace:'TNT00010-B0002'})).success,false);
  actor.roleRow.module_access.assigned_branch_codes=[];
  actor.isAdmin=false;actor.role='manager';
  actor.roleRow.module_access.assigned_branch_scope='all';
  assert.equal((await actions.readOfficialChat(target)).success,false);
  actor.roleRow.module_access.whatsapp_official.sub_items={live_chat:{view:true}};
  hook.account='999';
  assert.equal((await actions.readOfficialChat(target)).success,false);
  assert.equal(calls.length,0);
  hook.account='123';
  const page=await actions.readOfficialChat(target);
  assert.equal(page.rows[0].text,'Invoice');
  assert.doesNotMatch(JSON.stringify(page),/hidden|private-media-id|mock-only/);
  assert.equal((await actions.replyOfficialChat({...target,sender:page.sender})).success,false);
});
test('replies require a recent inbound, current binding and unique confirmation',async()=>{
  const {actions,tables}=fixture();
  const {sender}=await actions.readOfficialChat(target);
  const input={...target,phone,sender,replyKey:'c'.repeat(32),text:'Example'};
  let sends=0;
  network=async()=>{sends++;return json({messages:[{id:'wamid.test'}]});};
  assert.equal((await actions.replyOfficialChat({...input,sender:'other'})).success,false);
  const inbound=tables.wa_official_events[0],recent=inbound.occurred_at;
  inbound.occurred_at=new Date(Date.now()-86400001).toISOString();
  assert.match((await actions.replyOfficialChat(input)).error,/window/);
  inbound.occurred_at=recent;
  assert.equal((await actions.replyOfficialChat(input)).success,true);
  assert.equal((await actions.replyOfficialChat(input)).success,false);
  assert.equal(sends,1);
  assert.equal(tables.wa_official_replies[0].state,'accepted');
});
test('media uses bound event and safe attachment, never forwards auth to an unrelated host',async()=>{
  const {actions}=fixture();
  const input={...target,event:'i'+'a'.repeat(64)};
  let requests=0;
  network=async()=>{requests++;return json({url:'https://example.org/test'});};
  assert.equal(await actions.officialMedia({...input,event:'i'+'b'.repeat(64)}),null);
  assert.equal(await actions.officialMedia(input),null);
  assert.equal(requests,1);
  network=async url=>String(url).startsWith('https://graph.')?json({url:'https://lookaside.fbsbx.com/mock'}):
    new Response('example',{headers:{'content-type':'image/jpeg'}});
  const file=await actions.officialMedia(input);
  assert.match(file.headers.get('content-disposition'),/attachment.*jpg/);
  assert.match(file.headers.get('cache-control'),/no-store/);
});
test('imports never mutate CRM mappings, untrusted users cannot run cron',async()=>{
  const {actions,tables}=fixture();
  const input={...target,provider:'custom'};
  const imported=await actions.officialTemplates({...input,action:'import',rows:[sample,{...sample,status:'PENDING'}]});
  assert.equal(imported.rows.length,1);
  assert.equal(tables.wa_official_template_sources.length,1);
  const same=await actions.officialTemplates({...input,action:'read',since:imported.info.updated_at});
  assert.ok(!('rows' in same));
  assert.equal((await actions.officialTemplates({...input,action:'schedule',enabled:true})).success,false);
  assert.equal((await actions.runDueTemplateSync()).success,false);
});
test('scheduled pulls validate the tenant and active sender before accessing provider credentials',async()=>{
  const job={...target,tenant_id:'one',sender:adapters.templateSource('meta',meta)};
  const wrongTenant={...job,tenant_id:'two'};
  const stale={...job,sender:job.sender+'/previous'};
  const {actions,tables}=fixture({trusted:true,jobs:[job,wrongTenant,stale]});
  tables.wa_official_template_sources.push({...job,enabled:true},{...stale,enabled:false});
  let count=0;
  network=async()=>{count++;return json({data:[sample]});};
  const result=await actions.runDueTemplateSync();
  assert.equal(result.updated,1);
  assert.equal(count,1);
  assert.equal(tables.wa_official_template_sources[0].templates[0].name,sample.name);
  assert.equal(tables.wa_official_template_sources[1].last_error,undefined);
});
test('account wallet uses the selected API TXT office and does not run on report load',async()=>{
  const {actions,actor,calls}=fixture({withApiTxt:true});
  const input={...target,provider:'custom',from:'2026-01-01',to:'2026-01-01'};
  const requests=[];
  network=async (url,options)=>{
    requests.push({url,options});
    return json({status:'success',message:'OK',data:requests.length===1
      ? {balance:0,currency:'INR'} : {balance:'12.35',currency:'USD'}});
  };
  const report=await actions.officialCosts(input);
  assert.equal(report.success,true);
  assert.equal(report.wallet,undefined);
  assert.equal(requests.length,0);
  const req={...input,wallet:true,authkey:'from-browser'};
  const first=await actions.officialCosts(req);
  assert.equal(first.wallet.amount,0);
  assert.equal(first.wallet.currency,'INR');
  assert.ok(Number.isFinite(Date.parse(first.wallet.asOf)));
  assert.doesNotMatch(JSON.stringify(first),/mock-|from-browser|PROJ_/);
  assert.equal(requests[0].url,'https://apitxt.com/api/balance');
  assert.equal(requests[0].options.method,'POST');
  assert.equal(requests[0].options.headers['Content-Type'],'application/json');
  assert.equal(requests[0].options.headers.authkey,undefined);
  assert.equal(JSON.parse(requests[0].options.body).authkey,'mock-one/HQ');
  assert.equal((await actions.officialCosts({...req,workspace:'TNT00010-B0002'})).success,false);
  actor.roleRow.module_access.assigned_branch_codes=['TNT00010-B0001'];
  const branch=await actions.officialCosts({...req,workspace:'TNT00010-B0001'});
  assert.equal(branch.wallet.amount,12.35);
  assert.equal(branch.wallet.currency,'USD');
  assert.equal(JSON.parse(requests[1].options.body).authkey,'mock-one/TNT00010-B0001');
  actor.isMaster=true;
  const other=await actions.officialCosts({...req,workspace:'TNT00020'});
  assert.equal(other.success,true);
  assert.equal(JSON.parse(requests[2].options.body).authkey,'mock-two/HQ');
  assert.equal(requests.length,3);
  assert.equal(calls.length,1);
});

test('wallet requires Master or Admin plus Campaign Costs and workspace access',async()=>{
  const {actions,actor,tables}=fixture({withApiTxt:true});
  const input={...target,provider:'custom',wallet:true};
  let attempts=0;
  network=async()=>{attempts++;return json({status:'success',data:{balance:0,currency:'INR'}});};
  assert.equal((await actions.officialCosts({...input,workspace:'TNT00020'})).success,false);
  const access=actor.roleRow.module_access;
  access.assigned_branch_codes=['TNT00010-B0001'];
  assert.equal((await actions.officialCosts(input)).success,false);
  access.assigned_branch_codes=[];
  access.assigned_branch_scope='all';
  access.whatsapp_official.sub_items={campaign_costs:{view:false}};
  assert.equal((await actions.officialCosts(input)).success,false);
  access.whatsapp_official.sub_items.campaign_costs.view=true;
  const config=JSON.parse(tables.whatsapp_settings[0].api_key);
  config.client_allocations[target.workspace].allowed_bsps=['meta'];
  tables.whatsapp_settings[0].api_key=JSON.stringify(config);
  assert.equal((await actions.officialCosts(input)).success,false);
  config.client_allocations[target.workspace].allowed_bsps=['custom','twilio'];
  tables.whatsapp_settings[0].api_key=JSON.stringify(config);
  actor.role='manager';
  actor.isAdmin=false;
  assert.equal((await actions.officialCosts({...input,wallet:false,from:'2026-01-01',to:'2026-01-01'})).success,true);
  for(const provider of ['custom','twilio']) {
    const denied=await actions.officialCosts({...input,provider,isMaster:true,role:'admin'});
    assert.match(denied.error,/Only Master and Admin/);
    assert.equal(denied.wallet,undefined);
  }
  actor.role='tenant_admin';
  actor.isAdmin=true;
  assert.equal((await actions.officialCosts(input)).success,false);
  actor.isMaster=true;
  actor.trustedJob=true;
  assert.equal((await actions.officialCosts(input)).success,false);
  assert.equal(attempts,0);
});

test('cost report binds IST days and office, preserves unknown cost separately from zero',async()=>{
  const {actions,calls}=fixture();
  const input={...target,from:'2026-01-01',to:'2026-12-13'};
  assert.equal((await actions.officialCosts({...input,to:'2027-02-10'})).success,false);
  assert.equal((await actions.officialCosts({...input,from:'2026-02-30'})).success,false);
  assert.equal((await actions.officialCosts({...input,wallet:true})).success,false);
  const report=await actions.officialCosts(input);
  assert.equal(report.rows[0].amount,null);
  assert.equal(report.rows[1].amount,0);
  assert.equal(calls[0].params.office_code,target.workspace);
  assert.equal(calls[0].params.first_day,input.from);
});
test('cache partitions accounts, retains newest chat state, screens expose only available controls',()=>{
  const scope=cache.cacheScope('u','office','provider','chat');
  cache.rememberSnapshot(scope,{sender:'sample'});
  assert.equal(cache.fastSnapshot(cache.cacheScope('other','office','provider','chat')),null);
  const row={key:'i1',changed:'2026-01-01T10:00:00+05:30',text:'new'};
  assert.equal(cache.mergeChat([row],[{...row,changed:'2026-01-01T09:00:00+05:30',text:'old'}])[0].text,'new');
  const render=(component,props={},rows=null)=>{
    const react = rows ? { ...imports.react, useState(initial) {
      return React.useState(Array.isArray(initial?.rows) ? { ...initial, rows } : initial);
    } } : imports.react;
    const View=load('src/components/'+component+'.jsx',{...imports,react,'@/utils/whatsappOfficialCache':cache,
      '@/components/common/CRMDesignSystem':{CRMToolbar:({children})=>children,crmStyles:{}},
      '@/utils/supabase/client':{},
      'lucide-react':new Proxy({}, {get:()=>()=>null}),
      '@/app/actions/whatsappOfficialOperations':{}}).default;
    return renderToStaticMarkup(React.createElement(View,{scope,target,permissions:{view:true},templates:[],...props}));
  };
  assert.match(render('WhatsappOfficialInbox'),/No matching messages/);
  const chat = { ...row, phone:'919876543210', direction:'in', at:row.changed };
  assert.match(render('WhatsappOfficialInbox',{},[chat]),/aria-label="Find number"/);
  assert.doesNotMatch(render('WhatsappTemplateSync'),/Import approved JSON/);
  assert.match(render('WhatsappTemplateSync',{permissions:{edit:true}}),/Import approved JSON/);
  assert.doesNotMatch(render('WhatsappCampaignCosts'),/Check wallet/);
  for (const provider of ['twilio','custom']) {
    const props={target:{...target,provider}};
    assert.doesNotMatch(render('WhatsappCampaignCosts',props),/wallet/i);
    assert.match(render('WhatsappCampaignCosts',{...props,allowWallet:true}),/Check wallet.*Account wallet/);
  }
});
