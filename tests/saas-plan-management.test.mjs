import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { compile, load, source, ACTOR, OTHER } from './saas-access.test.mjs';
import * as config from '../src/config/saasPlanCatalog.js';
import * as pricing from '../src/lib/saasPlanPricing.js';

const require = createRequire(import.meta.url);
let PGlite;
try { ({ PGlite } = require('@electric-sql/pglite')); } catch { /* Optional in-memory SQL runner. */ }
const catalog = config.createPlanCatalog();
const migration = source('migrations/81_saas_plan_foundation.sql');
const actionsCode = await compile('src/app/actions/saasPlans.js');
const catalogImports = { '@/config/saasPlanCatalog':config, '@/lib/saasPlanPricing':pricing };

function server(master, client) {
  return load(actionsCode, {
    ...catalogImports,
    '@supabase/supabase-js': { createClient:()=>client },
    '@/lib/saasAccess': {
      SAAS_UUID:/^[0-9a-f-]{36}$/,
      requireSaasMaster:async()=>({master,user:{id:ACTOR}}),
    },
  }, { process:{env:{}} });
}
test('read, write and quote verification require explicit Master Admin permission', async()=>{
  let calls=0;
  const client={ from(){ calls++; }, rpc(){ calls++; } };
  for (const master of [undefined,false,null]) {
    const actions=server(master,client);
    assert.equal((await actions.readPlanCatalog()).success,false);
    assert.equal((await actions.verifyPlanQuote(1,{})).success,false);
    assert.equal((await actions.savePlanCatalog({actor:ACTOR})).success,false);
  }
  const request={ actor:ACTOR, expected:0, requestId:randomUUID(), operation:'draft', catalog };
  const actions=server(true,client);
  for (const change of [{actor:OTHER},{expected:-1},{operation:'delete'},{catalog:{plans:[]}}]) {
    assert.equal((await actions.savePlanCatalog({...request,...change})).success,false);
  }
  assert.equal(calls,0);
  client.rpc=async(name,args)=>{
    assert.equal(name,'saas_save_plan_catalog');
    assert.equal(args.p_actor,ACTOR);
    return { data:1 };
  };
  assert.equal((await actions.savePlanCatalog(request)).revision,1);
});

test('saved quotes use revision data and never accept the client total',async()=>{
  const client={from(table) {
    assert.equal(table,'saas_plan_versions');
    return { select(){return this;},eq(k,v){assert.equal(k,'revision');assert.equal(v,5);return this;},
      order(){return this;},limit(){return this;},maybeSingle:async()=>({data:{revision:5,catalog}}) };
  }};
  const result=await server(true,client).verifyPlanQuote(5,{planId:'pro',users:20,branches:10,months:12,total:1});
  assert.equal(result.quote.total,78518.40);
});

test('queue replay verifies owner and leaves failed requests available for retry',async()=>{
  const calls=[];
  const local=load(await compile('src/utils/saasPlanLocalDb.js'), {
    './offlineSync':{}, './supabase/client':{},
    '@/app/actions/saasPlans':{savePlanCatalog:async payload=>{calls.push(payload);return {success:false,error:'Conflict'};}},
  },{
    indexedDB:{ open(){
      const open={result:{close(){},transaction(){
        const tx={objectStore:()=>({get:()=>({result:{actor:ACTOR,requestId:'request'}})})};
        queueMicrotask(()=>tx.oncomplete());return tx;
      }}};
      queueMicrotask(()=>open.onsuccess());return open;
    } },
  });
  await assert.rejects(local.replayPlanChange({actor:OTHER,requestId:'request'}),/Missing/);
  assert.equal(calls.length,0);
  await assert.rejects(local.replayPlanChange({actor:ACTOR,requestId:'request'}),/Conflict/);
  assert.equal(calls.length,1);
});

test('plan editor and quote render with isolated component dependencies',async()=>{
  const deps={...catalogImports,react:React,'lucide-react':new Proxy({}, {get:()=>()=>null}),
    '@/app/actions/saasPlans':{}, './SaasPlanManager.module.css':{}, '@/utils/saasPlanLocalDb':{},
    '../MasterAdmin/MasterDataTable':({children})=>children};
  const quote=load(await compile('src/components/SaaS/SaasQuotePreview.jsx'),deps);
  const html=renderToStaticMarkup(React.createElement(quote.default,{catalog,revision:0,selectedId:'pro'}));
  assert.match(html,/78,518.40/);
  assert.match(html,/Download preview/);
  const manager=load(await compile('src/components/SaaS/SaasPlanManager.jsx'),{
    ...deps, './SaasQuotePreview':quote,
    react:{...React,useState:value=>React.useState(value===false?true:value)},
  });
  const editor=renderToStaticMarkup(React.createElement(manager.default));
  assert.match(editor,/Feature matrix/);
  assert.match(editor,/Pro\+ Cloud Calling/);
  assert.match(editor,/Plan management/);
});

test('editor duplicates as private, saves a draft, publishes that revision and queues offline edits',async()=>{
  const state = [];
  let index = 0, record = null, pending = null;
  const saves = [];
  const navigator = { onLine:true };
  const hookReact = {
    ...React,
    useState(initial) {
      const i = index++;
      if (!(i in state)) state[i] = typeof initial === 'function' ? initial() : initial;
      return [state[i],value => { state[i] = typeof value === 'function' ? value(state[i]) : value; }];
    },
    useRef(initial) { const i = index++; return state[i] ??= { current:initial }; },
    useCallback:action=>action,
    useEffect:()=>{},
  };
  const actions = {
    readPlanCatalog:async()=>({success:true,userId:ACTOR,record,history:[]}),
    savePlanCatalog:async request=>{
      saves.push(request);
      record = { revision:saves.length,operation:request.operation,catalog:request.catalog };
      return { success:true, revision:record.revision };
    },
  };
  const store = {
    cachedCatalog:async()=>null, cacheCatalog:async()=>{}, notifyCatalogChange(){},
    pendingPlanChange:async()=>pending,
    queuePlanChange:async request=>{ pending={id:'q1',request}; },
  };
  const manager=load(await compile('src/components/SaaS/SaasPlanManager.jsx'),{
    ...catalogImports,react:hookReact,'lucide-react':new Proxy({}, {get:()=>()=>null}),
    '@/app/actions/saasPlans':actions, './SaasPlanManager.module.css':{}, '@/utils/saasPlanLocalDb':store,
    '../MasterAdmin/MasterDataTable':()=>null,'./SaasQuotePreview':()=>null,
  },{crypto:{randomUUID},navigator,window:{confirm:()=>true}});
  function nodes(tree) {
    if (!React.isValidElement(tree)) return [];
    return [tree,...React.Children.toArray(tree.props.children).flatMap(nodes)];
  }
  const render=component=>{ index=0;return nodes(component()); };
  const entry=render(manager.default).find(n=>n.type==='button');
  entry.props.onClick();
  const editor=render(manager.default).find(n=>n.type?.name==='CatalogEditor').type;
  state.length=0;
  const button=text=>render(editor).find(n=>n.type==='button' && React.Children.toArray(n.props.children).some(child=>typeof child === 'string' && child.trim() === text));
  await button('Refresh').props.onClick();
  button('Duplicate').props.onClick();
  assert.equal(button('Publish saved draft').props.disabled,true);
  await button('Save draft').props.onClick();
  assert.equal(saves[0].expected,0);
  assert.equal(saves[0].catalog.plans.length,11);
  assert.equal(saves[0].catalog.plans.at(-1).visibility,'private');
  assert.equal(button('Publish saved draft').props.disabled,false);
  await button('Publish saved draft').props.onClick();
  assert.equal(saves[1].operation,'publish');
  assert.equal(saves[1].expected,1);
  navigator.onLine=false;
  button('New plan').props.onClick();
  await button('Save draft').props.onClick();
  assert.equal(saves.length,2);
  assert.equal(pending.request.expected,2);
  assert.equal(pending.request.actor,ACTOR);
  assert.equal(pending.request.catalog.plans.length,12);
});

test('migration is repeatable and isolates access, publications, retries and stale revisions',{skip:!PGlite},async()=>{
  const db=new PGlite();
  try {
    await db.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE TABLE public.tenants(id uuid primary key);');
    await db.exec(migration);
    await db.exec(migration);
    const stmt='select public.saas_save_plan_catalog($1,$2,$3,$4,$5::jsonb,$6) as revision';
    const save=(expected,op='draft',data=catalog,request=randomUUID())=>db.query(stmt,[ACTOR,request,expected,op,JSON.stringify(data),null]);
    for(const role of ['anon','authenticated']) {
      await db.exec('set role '+role);
      await assert.rejects(db.query('select * from saas_plan_versions'),/permission denied/);
      await assert.rejects(save(0),/permission denied/);
      await db.exec('reset role');
    }
    await db.exec('set role service_role');
    await assert.rejects(save(0,'publish'),/draft/);
    const request=randomUUID();
    const result=await save(0,'draft',catalog,request);
    assert.equal(result.rows[0].revision,1);
    assert.equal((await save(0,'draft',catalog,request)).rows[0].revision,1);
    await assert.rejects(save(0,'draft',{...catalog,setup:100},request),/already used/);
    await assert.rejects(save(0),/Catalog changed/);
    await assert.rejects(save(1,'publish',{...catalog,setup:500}),/draft/);
    await assert.rejects(save(1,'draft',{...catalog,plans:catalog.plans.slice(1)}),/preserved/);
    await save(1,'publish');
    await assert.rejects(db.exec('update saas_plan_versions set catalog=null'),/permission denied/);
    await db.exec('reset role');
    for(const [table,expected] of Object.entries({saas_plans:10,saas_plan_versions:2,saas_plan_features:560,
      saas_branch_packs:10,saas_feature_catalog:56,saas_subscription_audit:2,saas_license_assignments:0,saas_subscription_items:0})) {
      assert.equal((await db.query('select count(*) as n from '+table)).rows[0].n,expected);
    }
  } finally {await db.close();}
});
