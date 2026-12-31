import { test } from 'node:test';
import assert from 'node:assert/strict';
import { replayTime, evaluateFence } from '../src/utils/attendanceGeofence.js';
const original = '2026-10-31T18:30:01.000Z';
const now = Date.parse(original) + 86400000;
const record = { in_time: original, attendance_date: '2026-11-01' };

test('synchronizing on another day preserves the event time and IST attendance day', () => {
  assert.equal(replayTime(record,now).toISOString(), original);
  assert.equal(replayTime({out_time: original, attendance_date: record.attendance_date},now).toISOString(),original);
});
test('invalid, ambiguous, future or wrong IST day cannot sync', () => {
  for (const r of [{}, {...record,out_time: original}, {...record,in_time:'invalid'}, {...record,attendance_date:'2026-10-31'}]) {
    assert.throws(() => replayTime(r,now));
  }
  assert.throws(() => replayTime(record,Date.parse(original)-10000));
});
test('offline GPS freshness is relative to the punch, never to sync time', () => {
  const at = replayTime(record,now).getTime();
  const fix = { latitude: 29, longitude: 74, accuracy: 12, timestamp: at-2000 };
  const rules = { type:'IN', mode:'OFFICE', tracking:'PUNCH_ONLY', policy:{enable_geofence:true,
    geofence_locations:[{name:'plant',latitude:29,longitude:74,radius_meters:200}]} };
  assert.equal(evaluateFence({...rules,fix,at}).ok,true);
  assert.equal(evaluateFence({...rules,fix,at:now}).ok,false);
  assert.equal(evaluateFence({...rules,at}).ok,false);
});

// Run the real action entry points with an authenticated, tenant-scoped fake DB.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import * as store from '../src/lib/attendanceGeofenceStore.js';
import * as geofence from '../src/utils/attendanceGeofence.js';
import * as utils from '../src/utils/attendanceUtils.js';
import * as gps from '../src/utils/gpsDisciplinePolicy.js';
import * as permissions from '../src/utils/permissionUtils.js';
const swc = createRequire(import.meta.url)('next/dist/build/swc');
await swc.loadBindings();
const filename = 'src/app/actions/attendance.js';
const {code} = await swc.transform(fs.readFileSync(new URL('../' + filename, import.meta.url),'utf8'), {
  filename, jsc:{parser:{syntax:'ecmascript'},target:'es2022'}, module:{type:'commonjs'}
});
const id = '00000000-0000-0000-0000-000000000098';
const actor = {tenant_id:id, user_id:'10000000-0000-4000-8000-000000000098',role:'admin', email:'test@example.org',
  is_approved:true, attendance_working_mode:'HYBRID', tracking_policy:'PUNCH_ONLY', work_location_branch_code:'TNT00098-B0008',
  branch_name:'Joining', company:'Workspace', emp_name:'Test', module_access:{}};
function harness() {
  const rows = {
    attendance_records: [], user_roles:[{...actor}], tenants:[{id, tenant_code:'TNT00098'}],
    tenant_branches:[{tenant_id:id,tenant_code:'TNT00098',branch_code:actor.work_location_branch_code,branch_name:'Seating'}],
    attendance_geofence_locations:[{tenant_id:id,branch_code:actor.work_location_branch_code,id:'plant',name:'Plant',latitude:31,longitude:76,radius_meters:100,archived_at:null}],
    attendance_geofence_policies:[{tenant_id:id,branch_code:'*',settings:{enable_geofence:true},revision:'r1'}],
    attendance_shift_policies:[{id:'rule',tenant_id:id,branch_name:null,enable_geofence:true,require_gps:'ON',geofence_locations:[{name:'legacy'}]}]
  };
  const db = { from(table) {
    let matches = rows[table] || [], one=false, change, insert=false;
    return {
      select(){return this;}, order(){return this;},limit(){return this;},gte(){return this;},lte(){return this;},
      eq(k,v){matches=matches.filter(row=>row[k]===v);return this;},is(k,v){return this.eq(k,v);},ilike(k,v){return this.eq(k,v);},
      single(){one=true;return this;},maybeSingle(){return this.single();},
      update(payload){change=payload;return this;},
      upsert(payload){change=payload;insert=true;return this;},insert(payload){return this.upsert(payload);},
      then(resolve,reject){
        if (change && rows.writeFails) return Promise.resolve({error:{message:'Unavailable'}}).then(resolve,reject);
        if (insert) {matches=[change];rows[table]?.push(change);}
        else if (change) matches.forEach(row=>Object.assign(row,change));
        return Promise.resolve({data:structuredClone(one ? matches[0] || null : matches)}).then(resolve,reject);
      }
    };
  }};
  const dependencies = {
    '@supabase/supabase-js':{createClient:()=>db}, 'next/headers':{},
    '@/utils/supabase/server':{createClient:async()=>({auth:{getUser:async()=>({data:{user:{id:actor.user_id}}})}})},
    '@/utils/reportingHierarchy':{}, './audit':{logAuditAction:async()=>{}}, '@/utils/permissionUtils':permissions,
    '@/utils/attendanceGeofence':geofence,'@/lib/attendanceGeofenceStore':store,
    '@/utils/attendanceUtils':utils, '@/utils/gpsDisciplinePolicy':gps,
    '@/lib/attendanceGpsDiscipline':{gpsActive:u=>u?.is_approved,gpsTenant:u=>u.tenant_id,gpsTracking:u=>u.tracking_policy},
    'fs/promises':{readFile:async()=>JSON.stringify({records:[]}),writeFile:async()=>{},mkdir:async()=>{}},path,crypto
  };
  const exports={};
  vm.runInNewContext(code,{exports, process:{env:{},cwd:()=>'.'},console:{warn(){},error(){},log(){}},
    require(name){if(!dependencies[name]) throw new Error(name);return dependencies[name];}});
  return {rows,...exports};
}

test('offline Hybrid punch uses verified seating and original time, requires reason, preserves both checks and is idempotent',async()=>{
  const h=harness();
  const payload={...record,email:actor.email,tenant_id:id,clientPlatform:'web',
    evidence:{fix:{latitude:31.01,longitude:76,accuracy:10,timestamp:Date.parse(original)}}};
  const denied=await h.syncAttendancePunch(payload);
  assert.equal(denied.status,'REASON',denied.error);
  assert.equal(h.rows.attendance_records.length,0);
  payload.evidence.reason={category:'Official Meeting'};
  const saved=await h.syncAttendancePunch(payload);
  assert.equal(saved.success,true,saved.error);
  assert.equal(saved.data.in_time,original);
  assert.equal(saved.data.geofence_checks[0].branch_code,actor.work_location_branch_code);
  assert.equal((await h.syncAttendancePunch(payload)).success,true);
  assert.equal(h.rows.attendance_records.length,1);
  const end='2026-11-01T04:30:01.000Z';
  const out=await h.syncAttendancePunch({...payload,in_time:null,out_time:end,
    evidence:{fix:{latitude:31,longitude:76,accuracy:8,timestamp:Date.parse(end)}}});
  assert.equal(out.success,true,out.error);
  assert.equal(out.data.geofence_checks.length,2);
  assert.equal(out.data.geofence_checks[1].status,'INSIDE');
  assert.equal(out.data.out_time,end);
});
test('punch rejects a different tenant or employee and refuses offline bypass',async()=>{
  const h=harness();
  for (const fields of [{email:'another@example.org'}, {tenant_id:actor.user_id}, {}, {clientPlatform:null}]) {
    const result=await h.syncAttendancePunch({...record,email:actor.email,tenant_id:id,clientPlatform:'web',...fields});
    assert.equal(result.success,false);
  }
  assert.equal(h.rows.attendance_records.length,0);
});
test('shift edits preserve legacy campuses, reject DB failure and refresh cached shift',async()=>{
  const h=harness();
  await h.getTenantAttendancePolicy(id);
  const save=()=>h.saveTenantAttendancePolicy(id,'Workspace',{shifts:[{shift_name:'Morning',start_time:'08:45'}]});
  const result=await save();
  assert.equal(result.success,true,result.error);
  const row=h.rows.attendance_shift_policies[0];
  assert.equal(row.require_gps,'ON');
  assert.equal(row.geofence_locations[0].name,'legacy');
  assert.equal((await h.getTenantAttendancePolicy(id)).data.start_time,'08:45');
  h.rows.writeFails=true;
  assert.equal((await save()).success,false);
});

test('punch rules use the signed-in workspace if unset and reject another workspace', async () => {
  const h = harness();
  for (const key of [null, 'default', id]) {
    const result = await h.getMyPunchRules(key);
    assert.equal(result.success, true, result.error);
    assert.equal(result.data.policy.geofence_locations[0].branch_code, actor.work_location_branch_code);
  }
  assert.equal((await h.getMyPunchRules(actor.user_id)).success, false);
});
