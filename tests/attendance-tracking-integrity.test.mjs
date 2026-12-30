import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import path from 'node:path';
import * as branchAccess from '../src/utils/branchAccess.js';
import * as gps from '../src/utils/gpsDisciplinePolicy.js';

const swc = createRequire(import.meta.url)('next/dist/build/swc');
await swc.loadBindings();
const compiled = {};
for (const name of ['attendanceGpsDiscipline','attendanceTrackingIntegrity']) {
  const filename = 'src/lib/' + name + '.js';
  compiled[name] = (await swc.transform(readFileSync(new URL('../' + filename, import.meta.url),'utf8'),
    { filename, module:{type:'commonjs'} })).code;
}
const date = '2026-12-29';
const now = Date.parse(date + 'T07:00:00Z');
const ago = min => new Date(now - min * 60000).toISOString();
const id = n => '10000000-0000-0000-0000-' + String(n).padStart(12,'0');
const user = { user_id:id(1), tenant_id:id(2), email:'one@example.test', is_approved:true,
  emp_department:'Field', tracking_policy:'LIVE_TRACKING', role:'employee', branch_name:'Delhi' };
const row = { ...user, id:id(3), attendance_date:date, in_time:ago(60), out_time:null };
const policy = gps.normalizeGpsDisciplinePolicy();

function setup(age = 30) {
  const fact = { attendance_id:row.id, last_fix:ago(age) };
  const events = [], recipients = [], claims = new Set();
  const tables = { attendance_records:[{...row}], employee_device_health:[], attendance_tracking_devices:[],
    attendance_gps_policies:[], attendance_tracking_events:events, user_roles:[user,
      {...user,user_id:id(5),role:'hod'}, {...user,user_id:id(6),role:'admin'},
      {...user,user_id:id(7),role:'admin',tenant_id:id(8)}] };
  const db = {
    rpc(name,{p_ids}) {
      assert.equal(name,'attendance_tracking_facts');
      return {data:p_ids.includes(row.id) ? [fact] : []};
    },
    from(table) {
      const source = tables[table];
      assert.ok(source, table);
      let data = [...source];
      return {
        select(){ return this; },
        eq(k,v){ data=data.filter(r=>r[k]===v); return this; },
        is(k,v){ return this.eq(k,v); },
        not(k,op,v){ data=data.filter(r=>r[k]!==v); return this; },
        in(k,v){ data=data.filter(r=>v.includes(r[k])); return this; },
        gte(k,v){ data=data.filter(r=>r[k]>=v); return this; },
        order(k,opts){ data.sort((a,b)=>String(a[k]).localeCompare(String(b[k]))*(opts?.ascending===false?-1:1)); return this; },
        limit(n){ data=data.slice(0,n); return this; },
        range(a,b){ data=data.slice(a,b+1); return this; },
        maybeSingle(){ return { data:data[0] || null }; },
        insert(item){ source.push(item); return {}; },
        then(resolve){ resolve({data}); },
        upsert(items,{onConflict,ignoreDuplicates}){
          assert.equal(ignoreDuplicates,true);
          for(const item of [items].flat()) {
            if (!source.some(r=>onConflict.split(',').every(k=>r[k]===item[k]))) source.push(item);
          }
          return {};
        }
      };
    }
  };
  const mocks = {'server-only':{}, '@/utils/gpsDisciplinePolicy':gps,
    '@/utils/attendanceUtils':{getTodayDateString:()=>date},
    '@/utils/fcmPushSender': {
      claimNotificationEventKey:key => !claims.has(key) && !!claims.add(key),
      finalizeNotificationEventLog:()=>{},
      sendFcmPushToUsers(ids){ recipients.push(...ids); return {sent:ids.length,failed:0}; }
    }
  };
  for(const [name,code] of Object.entries(compiled)){
    const exports = {};
    vm.runInNewContext(code,{exports,require:k=>mocks[k],Date:class extends Date { static now(){return now;} }});
    mocks['@/lib/'+name]=exports;
  }
  const api = mocks['@/lib/attendanceTrackingIntegrity'];
  return { ...api, db, fact, events, recipients, tables, mocks,
    run:(p=policy,h=null)=>api.monitorGap(db,row,user,p,fact,h),
    sync:(events=[],installation=id(4))=>api.syncIntegrity(db,user.user_id,{events,installation}) };
}

test('3/10/15/25/30 minutes use last live fix, separately from device heartbeat',()=>{
  const {trackingGap}=setup();
  for(const [age,stage] of [[2.99,0],[3,1],[10,2],[15,3],[25,4],[30,5]]) {
    const gap=trackingGap(row,{last_fix:ago(age),last_desktop:ago(1)},{last_checked_at:ago(0)},policy,now);
    assert.equal(gap.kind,'LOCATION_MISSING');
    assert.equal(gap.stage,stage);
    assert.equal(gap.desktopActive,true);
  }
  assert.equal(trackingGap(row,{},null,policy,now).kind,'DEVICE_SILENT');
  assert.equal(trackingGap({...row,out_time:ago(1)}, {},null,policy,now),null);
  assert.equal(trackingGap({...row,gps_duty_sessions:{start:now-60000}}, {},null,policy,now).stage,0);
});
test('silence escalates once per audience and never changes attendance, including auto-out enabled',async()=>{
  const {run,recipients,events,tables}=setup();
  assert.equal(await run({...policy,auto_punch_out_enabled:true}),3);
  assert.equal(await run(),0);
  assert.deepEqual(recipients,[id(1),id(5),id(6)]);
  assert.equal(events.filter(e=>e.kind==='DEVICE_SILENT').length,1);
  assert.deepEqual(tables.attendance_records,[row]);
});
test('fresh OFF diagnosis has priority, stale evidence and punch-out races fail safely',async()=>{
  const {run,tables,recipients}=setup();
  assert.equal(await run(policy,{gps_provider_enabled:false,last_checked_at:ago(0)}),0);
  tables.attendance_records[0].out_time=ago(0);
  assert.equal(await run(),0);
  assert.equal(recipients.length,0);
});
test('only opted-in live duty within the same tenant, policy and user can trigger',async()=>{
  const {run,monitorGap,db,fact,events}=setup();
  for(const p of [{enabled:false},{exempt_emails:[user.email]},{tracking_missing_enabled:false}])
    assert.equal(await run({...policy,...p}),0);
  for(const u of [{tenant_id:id(9)},{tracking_policy:'PUNCH_ONLY'},{is_approved:false}])
    assert.equal(await monitorGap(db,row,{...user,...u},policy,fact),0);
  assert.equal(events.length,0);
});
test('offline UUID retries are idempotent, with no credit for wrong user, forged stage or outside duty',async()=>{
  const {sync,tables,events}=setup();
  tables.attendance_records.push({...row,id:id(7),user_id:id(9)});
  const event={id:id(8),kind:'LOCAL_POSTED',stage:3,time:now-5000,attendanceId:row.id,reason:'OFFLINE'};
  const batch=[event,{...event,id:id(9),attendanceId:id(7)},{...event,id:id(10),time:now-7200000},
    {...event,id:id(11),kind:'APPROVED'}];
  for(let i=0;i<2;i++){
    const res=await sync(batch);
    assert.equal(res.active,true);
    assert.deepEqual([...res.accepted],[id(8)]);
    assert.deepEqual([...res.limits],[3,10,15,25,30]);
  }
  assert.equal(events.length,1);
  assert.equal(events[0].user_id,user.user_id);
});
test('local notice suppresses duplicate employee notification but preserves HOD escalation',async()=>{
  const {sync,run,recipients}=setup(15);
  await sync([{id:id(8),kind:'LOCAL_POSTED',stage:3,time:now-1000,attendanceId:row.id,reason:'MISSING'}]);
  await run();
  assert.deepEqual(recipients,[id(5)]);
});
test('new installation and mock location are independent review signals even with fresh GPS',async()=>{
  const {sync,run,tables,events,fact}=setup(1);
  await sync();
  await sync([],id(12));
  assert.equal(tables.attendance_tracking_devices[0].installation,id(4));
  fact.last_mock=ago(2);
  await run({...policy,tracking_missing_enabled:false});
  assert.deepEqual(events.filter(e=>e.kind==='REVIEW_REQUIRED').map(e=>e.details.reason),['MOCK_FLAG','DEVICE_CHANGED']);
});
test('offline GPS upload permits completed duty but excludes breaks and time after punch-out',async()=>{
  const {db,tables,verifiedPingWindows}=setup();
  const duty=tables.attendance_records[0];
  duty.out_time=ago(5);
  duty.gps_duty_sessions={completed:[[now-3600000,now-3000000]],start:now-600000};
  const windows=await verifiedPingWindows(db,user.user_id,[{recorded_at:ago(6)}],now);
  const eligible=min=>windows.some(w=>now-min*60000>=w.start && now-min*60000<=w.end);
  assert.ok(eligible(55) && eligible(6));
  assert.ok(!eligible(30) && !eligible(4) && !eligible(70));
});
test('authenticated queue confirms only valid persisted IDs, and none on a partial write',async()=>{
  const filename='src/app/api/field-force/telemetry/route.js';
  const {code}=await swc.transform(readFileSync(new URL('../'+filename,import.meta.url),'utf8'),
    {filename,module:{type:'commonjs'}});
  const {db,verifiedPingWindows}=setup();
  const exports={};
  let partial=false;
  const dependencies={
    'next/server':{NextResponse:{json:body=>body}},
    '@supabase/supabase-js':{createClient:()=>db},
    '@/utils/fieldTelemetryToken':{verifyFieldTelemetryToken:()=>({uid:user.user_id,cmp:'test',br:'Delhi'})},
    '@/lib/attendanceTrackingIntegrity':{verifiedPingWindows},
    '@/app/actions/liveTracking':{recordLocationPingBatch:async batch=>{
      assert.equal(batch.length,1);
      assert.equal(batch[0].company,'test');
      return {success:true,count:partial?0:1};
    }}
  };
  vm.runInNewContext(code,{exports,require:name=>dependencies[name],process:{env:{}},console,
    Date:class extends Date { static now(){return now;} }});
  const p={user_id:user.user_id,company:'wrong',recorded_at:ago(5),latitude:27,longitude:77,queueId:1};
  const req={headers:{get:()=>''},json:async()=>({ackVersion:1,pings:[p,{...p,user_id:id(5),queueId:2},
    {...p,queueId:3,accuracy_meters:600},{...p,queueId:4,recorded_at:ago(70)}]})};
  assert.deepEqual([...(await exports.POST(req)).acceptedIds],[1]);
  partial=true;
  assert.deepEqual([...(await exports.POST(req)).acceptedIds],[]);
});
test('review requires an authorized actor and cannot approve self, outside workspace or office punches',async()=>{
  const filename='src/app/actions/attendance.js';
  const {code}=await swc.transform(readFileSync(new URL('../'+filename,import.meta.url),'utf8'),
    {filename,module:{type:'commonjs'}});
  const {db,tables,events,mocks}=setup();
  const exports={};
  let actor=user.user_id;
  const dependencies={...mocks, path, crypto:{}, 'fs/promises':{}, 'next/headers':{}, './audit':{},
    '@/utils/geoAttendance':{}, '@/utils/reportingHierarchy':{}, '@/utils/branchAccess':branchAccess,
    '@/utils/permissionUtils':{checkIsMasterAdmin:()=>false},
    '@supabase/supabase-js':{createClient:()=>db},
    '@/utils/supabase/server':{createClient:async()=>({auth:{getUser:async()=>({data:{user:{id:actor}}})}})}};
  vm.runInNewContext(code,{exports,require:name=>dependencies[name],process:{env:{},cwd:()=>'.'},console});
  events.push({attendance_id:row.id,tenant_id:row.tenant_id,event_key:'review',stage:5,kind:'LOCATION_MISSING'});
  const submit=async decision=>(await exports.reviewTrackingIncident(row.id,'review',decision,'Signal loss')).success;
  assert.equal(await submit('APPROVED'),false);
  assert.equal(await submit('EXPLANATION'),true);
  actor=id(7);
  assert.equal(await submit('APPROVED'),false);
  actor=id(5);
  assert.equal(await submit('APPROVED'),false);
  actor=id(6);
  assert.equal(await submit('APPROVED'),true);
  tables.user_roles[0]={...user,tracking_policy:'PUNCH_ONLY'};
  assert.equal(await submit('REJECTED'),false);
  assert.deepEqual(events.map(e=>e.kind),['LOCATION_MISSING','EXPLANATION','APPROVED']);
});
function previousReminder(stage, age, sent = 1) {
  return { tenant_id:row.tenant_id, attendance_id:row.id, user_id:row.user_id,
    event_key:[Date.parse(row.in_time),ago(40),stage,'employee'].join(':'),
    kind:'PUSH_RESULT', occurred_at:ago(age), stage, details:{recipient:'Employee',sent} };
}

test('same-stage reminders after recovery wait 15 minutes from a successful send',async()=>{
  for (const [age,sent,expected] of [[14.99,1,0],[15,1,1],[6,0,1]]) {
    const ctx=setup(4);
    ctx.events.push(previousReminder(1,age,sent));
    assert.equal(await ctx.run(),expected);
    assert.equal(ctx.recipients.length,expected);
    assert.equal(await ctx.run(),0);
  }
});

test('cooldown preserves a new stage, separate HOD alert and first notice of a new session',async()=>{
  const next=setup(10);
  next.events.push(previousReminder(1,6));
  assert.equal(await next.run(),1);
  const escalation=setup(15);
  escalation.events.push(previousReminder(3,6));
  assert.equal(await escalation.run(),1);
  assert.deepEqual(escalation.recipients,[id(5)]);
  const fresh=setup(4);
  fresh.events.push({...previousReminder(1,6),event_key:'other:session:1:employee'});
  assert.equal(await fresh.run(),1);
  const busy=setup(4);
  busy.events.push(previousReminder(1,6));
  for (let n=0;n<101;n++) busy.events.push({...previousReminder(1,1),kind:'ONLINE',event_key:'local:'+n});
  assert.equal(await busy.run(),0);
  const local=setup(4);
  local.events.push({...previousReminder(1,6),kind:'LOCAL_POSTED',details:{reason:'MISSING'}});
  assert.equal(await local.run(),0);
});

test('recovery is recorded once, from a newer live fix only',async()=>{
  const {events,run}=setup(1);
  events.push({tenant_id:user.tenant_id,attendance_id:row.id,event_key:'a',occurred_at:ago(2),
    kind:'LOCATION_MISSING',stage:1,details:{since:ago(5)}});
  await run(); await run();
  assert.equal(events.filter(e=>e.kind==='RECOVERED').length,1);
});

test('reporting hierarchy resolves Name - EmpCode across departments and excludes resigned managers',()=>{
  const {mocks}=setup();
  const {gpsRecipientIds}=mocks['@/lib/attendanceGpsDiscipline'];
  const emp={...user,emp_department:'Sales & Marketing',module_access:{
    hod_person:'Sujit Kumar Gupta - 50479',
    primary_reporting_person:'Tanu Sharma - 50719-1',
    secondary_reporting_person:'Old Mgr - 99999'
  }};
  const hod={user_id:id(20),tenant_id:user.tenant_id,email:'sujit.gupta@newswangroup.com',
    emp_name:'Sujit Kumar Gupta',emp_id:'50479',emp_department:'Training and Development',role:'Manager',is_approved:true,emp_status:'Active'};
  const primary={user_id:id(21),tenant_id:user.tenant_id,email:'tanu@newswangroup.com',
    emp_name:'Tanu Sharma',emp_id:'50719-1',emp_department:'Support',role:'agent',is_approved:true,emp_status:'Active'};
  const resigned={user_id:id(22),tenant_id:user.tenant_id,email:'old@newswangroup.com',
    emp_name:'Old Mgr',emp_id:'99999',emp_department:'Sales & Marketing',role:'Manager',is_approved:true,emp_status:'Resigned'};
  const admin={user_id:id(23),tenant_id:user.tenant_id,email:'admin@newswangroup.com',
    emp_name:'Admin',emp_department:'Administration',role:'admin',is_approved:true,emp_status:'Active'};
  const profiles=[emp,hod,primary,resigned,admin];
  assert.deepEqual([...gpsRecipientIds(profiles,emp,1)],[]);
  assert.deepEqual([...gpsRecipientIds(profiles,emp,2)],[]);
  assert.deepEqual([...gpsRecipientIds(profiles,emp,3)],[id(20),id(21)]);
  assert.deepEqual([...gpsRecipientIds(profiles,emp,4)],[id(20),id(21),id(23)]);
  assert.deepEqual([...gpsRecipientIds(profiles,emp,5)],[id(20),id(21),id(23)]);
});

test('stage 4 (25 min) alert-only mode notifies employee, assigned HOD, and admin',async()=>{
  const {monitorGap,db,fact,tables,recipients,events}=setup(25);
  tables.user_roles.push({user_id:id(30),tenant_id:user.tenant_id,email:'hod@example.test',
    emp_name:'HOD Lead',emp_id:'H001',emp_department:'Operations',role:'Manager',is_approved:true,emp_status:'Active'});
  const emp={...user,module_access:{hod_person:'HOD Lead - H001'}};
  const res=await monitorGap(db,row,emp,{...policy,auto_punch_out_enabled:false},fact,null);
  assert.ok(res>=3);
  assert.ok(recipients.includes(user.user_id));
  assert.ok(recipients.includes(id(30)));
  assert.ok(recipients.includes(id(6)));
  assert.equal(events.find(e=>e.kind==='PUSH_RESULT' && e.details?.recipient==='Manager/HOD/Admin')?.stage,4);
});
