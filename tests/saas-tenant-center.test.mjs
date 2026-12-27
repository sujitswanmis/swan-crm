import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {compile,load,source,TENANT,ACTOR,USER,OTHER,REQUEST} from './saas-access.test.mjs';
import * as config from '../src/config/saasPlanCatalog.js';
import * as center from '../src/lib/saasTenantCenter.js';

const catalog=config.createPlanCatalog();
const options={planId:'lite',months:1,users:2,branches:6};
const code=await compile('src/app/actions/saasTenantCenter.js');
let PGlite;
try { ({PGlite}=createRequire(import.meta.url)('@electric-sql/pglite')); } catch { /* optional */ }

test('tenant rates, recurring packs, public visibility and server-owned amounts',()=>{
  for(const [months,discount] of [[1,0],[3,5],[6,10],[12,20]]){
    const {quote}=center.tenantQuote(catalog,{...options,months,credit:100,deal:1,gst:18,priorTerm:1,remaining:0});
    assert.equal(quote.total,397*months*(100-discount)/100);
    assert.equal(quote.pack.amount,199);
  }
  const hidden=config.createPlanCatalog();
  hidden.plans[0].visibility='private';
  hidden.plans[1].status='retired';
  assert.equal(center.tenantCatalog(hidden).plans.length,8);
  assert.throws(()=>center.tenantQuote(hidden,options));
  assert.throws(()=>center.tenantQuote(catalog,{...options,timing:'now'}));
  const w={start:'2028-02-01T00:00:00+05:30',end:'2028-03-01T00:00:00+05:30',term:198,months:1,users:2};
  const q=center.tenantQuote(catalog,{...options,timing:'now'},w,new Date('2028-02-28T18:30:00Z'));
  assert.equal(q.days,29);
  assert.equal(q.remaining,1);
  assert.equal(q.quote.total,6.86);
  assert.throws(()=>center.tenantQuote(catalog,{...options,timing:'now',months:3},w,new Date('2028-02-19')));
});

function server(role,master=false) {
  const calls=[];
  const db={
    from(){return {select(){return this;},eq(){return this;},lte(){return this;},order(){return this;},limit(){return this;},
      maybeSingle(){return {data:{catalog,revision:1}};}}},
    rpc(name,p){if(name==='saas_center_snapshot')return {data:{workspace:null}};calls.push(p);return {};},
  };
  const actor={master,user:{id:ACTOR},role:{role,is_approved:role!=='inactive',module_access:{settings:{view:true}}}};
  const actions=load(code,{
    '@supabase/supabase-js':{createClient:()=>db},
    '@/lib/saasAccess':{
      SAAS_UUID:/^[0-9a-f-]{36}$/,isSaasUserActive:r=>r.is_approved===true,
      requireSaasTenant:async(_,id)=>{assert.equal(id,TENANT);return actor;},
      requireSaasMaster:async()=>actor,
    },
    '@/config/saasPlanCatalog':config,'@/lib/saasTenantCenter':center,
  },{process:{env:{}}});
  return {calls,write:patch=>actions.changeTenantCenter({tenantId:TENANT,actor:ACTOR,requestId:REQUEST,...patch})};
}
test('role separation, own request only, spoofed amounts, tenant and session rejected',async()=>{
  const submit={kind:'submit',options,revision:1,total:397,workspace:null};
  const request={kind:'request_self',feature:'GEO',need:'licence',to:OTHER,price:0};
  for(const role of ['agent','manager','customer','inactive']){
    const {write,calls}=server(role);
    assert.equal((await write(submit)).success,false);
    assert.equal((await write({...request,tenantId:OTHER})).success,false);
    assert.equal((await write({...request,actor:OTHER})).success,false);
    assert.equal((await write(request)).success,['agent','manager'].includes(role));
    if(calls.length) assert.deepEqual(Object.keys(calls[0].change),['kind','feature','need']);
  }
  for(const role of center.billingRoles){
    const {write,calls}=server(role);
    for(const patch of [{total:0},{revision:2},{kind:'override'},{workspace:USER},{kind:'review'}])
      assert.equal((await write({...submit,...patch})).success,false);
    assert.equal((await write(submit)).success,true);
    assert.equal(calls.length,1);
    assert.equal(calls[0].change.quote.total,397);
  }
  const master=server('masteradmin',true);
  assert.equal((await master.write({kind:'override',item:USER,limit:5,reason:'trial'})).success,true);
  assert.equal((await master.write(submit)).success,false);
});

test('isolated SQL migration, branch cap, seat races, transfer rollback, review, delta and replay',{skip:!PGlite},async()=>{
  const db=new PGlite();
  try {
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE TABLE tenants(id uuid primary key,tenant_code text);
      CREATE TABLE tenant_branches(id int primary key,tenant_id uuid,tenant_code text,is_active boolean);
      CREATE TABLE user_roles(user_id uuid,tenant_id uuid,role text,is_approved boolean,emp_status text);
      INSERT INTO tenants VALUES ('${TENANT}','TNT00001'),('${OTHER}','TNT00002');
      INSERT INTO user_roles VALUES ('${USER}','${TENANT}','agent',true,'Active'),('${ACTOR}','${TENANT}','admin',true,'Active'),('${OTHER}','${OTHER}','admin',true,'Active');`);
    await db.exec(source('migrations/81_saas_plan_foundation.sql'));
    const migration=source('migrations/82_saas_tenant_center.sql');
    await db.exec(migration);
    await db.exec(migration);
    const read=async(since='1970-01-01')=>(await db.query('select saas_center_snapshot($1,$2) as snapshot',[TENANT,since])).rows[0].snapshot;
    const write=(change,id=randomUUID())=>db.query('select saas_center_change($1,$2,$3,$4)',[TENANT,ACTOR,id,JSON.stringify(change)]);
    await db.exec('SET ROLE authenticated');
    await assert.rejects(read(),/permission denied/);
    await db.exec('RESET ROLE');
    await db.exec(`INSERT INTO tenant_branches VALUES(1,NULL,'TNT00001',true),(2,'${TENANT}','TNT00001',false),(3,'${OTHER}','TNT00002',true);
      INSERT INTO saas_plan_versions(request_id,actor_id,operation,effective_at,catalog) VALUES('${REQUEST}','${ACTOR}','publish',now(),'{"plans":[]}');
      INSERT INTO saas_subscription_items(id,tenant_id,revision,item_code,quantity,terms,valid_from,valid_until) VALUES
      ('${REQUEST}','${TENANT}',1,'WORKSPACE',2,'{"paid":true,"onboarded":true,"branchLimit":1}',now(),now()+interval '1 month'),
      ('${USER}','${TENANT}',1,'GEO',1,'{"paid":true,"onboarded":true,"perUser":true}',now(),now()+interval '1 month');`);
    await assert.rejects(db.exec('UPDATE tenant_branches SET is_active=true WHERE id=2'),e=>e.code==='P0082');
    await db.exec(`INSERT INTO tenant_branches VALUES(4,'${OTHER}','TNT00002',true);`);
    await write({kind:'override',item:REQUEST,limit:2,reason:'approved'});
    await db.exec('UPDATE tenant_branches SET is_active=true WHERE id=2');
    assert.equal((await read()).branches,2);
    const results=await Promise.allSettled([USER,ACTOR].map(to=>write({kind:'assign',item:USER,to})));
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
    const snapshot=await read();
    const from=snapshot.items[0].assigned[0];
    const to=from===USER?ACTOR:USER;
    await assert.rejects(write({kind:'transfer',item:USER,from,to:OTHER}),/active workspace/);
    assert.deepEqual((await read()).items[0].assigned,[from]);
    const transfer={kind:'transfer',item:USER,from,to};
    await write(transfer,REQUEST);
    await write(transfer,REQUEST);
    assert.equal((await read(snapshot.history[0].created_at)).history.length,1);
    const earlier=await db.query('select saas_center_older($1,$2) as rows',[TENANT,snapshot.history[0].created_at]);
    assert.equal(earlier.rows[0].rows.length,1);
    assert.deepEqual((await read()).items[0].assigned,[to]);
    await write({kind:'release',item:USER,from:to});
    await write({kind:'submit',workspace:REQUEST,revision:1},USER);
    await write({kind:'review',request:USER,status:'reviewed'});
    await assert.rejects(write({kind:'review',request:USER,status:'declined'}),/already reviewed/);
    assert.equal((await read()).items[0].assigned.length,0);
    await db.exec(`UPDATE saas_subscription_items SET terms='{"paid":false}' WHERE id='${USER}'`);
    await assert.rejects(write({kind:'assign',item:USER,to}),/paid licence/);
  } finally { await db.close(); }
});
