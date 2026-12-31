import { test } from 'node:test';
import assert from 'node:assert/strict';
import { employeeFence, employeeFenceFields, tenantSites, tenantFenceDirectory, readFence, saveFence } from '../src/lib/attendanceGeofenceStore.js';
import { evaluateFence, resolveSite } from '../src/utils/attendanceGeofence.js';

const tenant = 'workspace';
const branch = 'TNT00002-B0008';
const join = 'TNT00002-B0002';
const user = { tenant_id: tenant, branch_name:'Joining', work_location_branch_code: branch, tracking_policy:'PUNCH_ONLY',
  attendance_working_mode:'OFFICE', module_access:{assigned_branch_scope:'ALL'} };
const plant = { id:'site', name:'Plant', branch_code:branch, latitude:31, longitude:76, radius_meters:100, is_active:true, archived_at:null };
function storage() {
  const tables = {
    user_roles: [],
    tenants:[{ id:tenant,tenant_code:'TNT00002'}],
    tenant_branches: [
      {tenant_id:tenant,tenant_code:'TNT00002',branch_name:'Joining',branch_code:join},
      {tenant_id:tenant,tenant_code:'TNT00002',branch_name:'Seating',branch_code:branch,custom_code:'NSACPL1'},
      {tenant_id:'other',tenant_code:'TNT00004',branch_name:'Other',branch_code:'TNT00004-B0008'}
    ],
    attendance_geofence_policies: [{tenant_id:tenant,branch_code:'*',revision:'r1',settings:{enable_geofence:true}}],
    attendance_geofence_locations: [{...plant,tenant_id:tenant}, {...plant,id:'hq',branch_code:join,radius_meters:200,tenant_id:tenant}]
  };
  return {
    tables,
    from(table) {
      let rows = tables[table];
      return {
        select() {return this;}, order() {return this;}, limit() {return this;},
        eq(k,v) {rows = rows.filter(r=>r[k]===v);return this;}, is(k,v){return this.eq(k,v);},
        single() {return {data:rows[0]};}, then(ok){return Promise.resolve({data:rows}).then(ok);}
      };
    },
    async rpc(name, args) {
      assert.equal(name,'save_attendance_geofence');
      assert.equal(args.p_tenant,tenant);
      if (args.p_revision !== 'r1') return {error:{message:'Policy changed'}};
      if (!args.p_locations.length) tables.attendance_geofence_locations.forEach(loc=>{
        if (loc.branch_code === args.p_branch) loc.archived_at = 'archived';
      });
      return {data:null};
    }
  };
}

test('staff directory batches tenant reads and shows only the working plant’s active radii', async () => {
  const db = storage();
  const reads = [];
  const from = db.from.bind(db);
  db.from = table => { reads.push(table); return from(table); };
  db.tables.attendance_geofence_locations.push(
    { ...plant, tenant_id: tenant, radius_meters: 75 },
    { ...plant, tenant_id: tenant, radius_meters: 75 },
    { ...plant, tenant_id: tenant, radius_meters: 300, is_active: false },
    { ...plant, tenant_id: tenant, radius_meters: 400, archived_at: 'old' },
    { ...plant, tenant_id: 'other', radius_meters: 500 }
  );
  db.tables.attendance_geofence_policies.push(
    { tenant_id: tenant, branch_code: join, settings: { enable_geofence: false } },
    { tenant_id: 'other', branch_code: branch, settings: { enable_geofence: false } }
  );
  const sites = await tenantFenceDirectory(db, tenant);
  assert.equal(reads.length, 4);
  assert.equal(sites.length, 2);
  const site = resolveSite(sites, 'NSACPL');
  assert.equal(site.branch_code, branch);
  assert.equal(site.custom_code, 'NSACPL1');
  assert.deepEqual(site.policy, { enabled: true, mode: 'STRICT_BLOCK', hybridAction: 'REASON',
    appliesTo: 'BOTH', radii: [75, 100] });
  assert.equal(resolveSite(sites, join).policy.enabled, false);
  assert.doesNotMatch(JSON.stringify(sites), /latitude|longitude|address|tenant_id|revision/);
});

test('staff directory respects plant overrides and distinguishes missing settings from an empty campus list', async () => {
  const db = storage();
  db.tables.attendance_geofence_policies = [{ tenant_id: tenant, branch_code: branch,
    settings: { enable_geofence: true, geofence_mode: 'FLAG_OUTSIDE', applies_to: 'IN', hybrid_action: 'FLAG' } }];
  db.tables.attendance_geofence_locations = [];
  const sites = await tenantFenceDirectory(db, tenant);
  assert.equal(resolveSite(sites, join).policy, null);
  assert.deepEqual(resolveSite(sites, branch).policy, { enabled: true, mode: 'FLAG_OUTSIDE',
    hybridAction: 'FLAG', appliesTo: 'IN', radii: [] });
  db.tables.attendance_geofence_locations = Array(1000).fill({ ...plant, tenant_id: tenant });
  await assert.rejects(tenantFenceDirectory(db, tenant), /Incomplete policy list/);
});

test('work location code wins over joining plant, names and ALL access',async()=>{
  const db = storage();
  const rules = await employeeFence(db,{...user,work_location_name:'Old name'});
  assert.deepEqual(rules.policy.geofence_locations.map(l=>l.id),['site']);
  assert.equal(rules.policy.inherited,true);
  const fix = {latitude:31.0014,longitude:76,accuracy:2,timestamp:123};
  assert.equal(evaluateFence({...rules,fix,type:'IN',at:123}).status,'BLOCKED');
});
test('profile save uses the verified code and rejects foreign assignments',async()=>{
  const db=storage();
  const fields=await employeeFenceFields(db,tenant,{...user,work_location_branch_code:null,work_location_name:'NSACPL1'});
  assert.equal(fields.work_location_branch_code,branch);
  await assert.rejects(employeeFenceFields(db,tenant,{...user,work_location_branch_code:'TNT00004-B0008'}));
  await assert.rejects(employeeFence(db,{...user,work_location_branch_code:'unknown'}));
});
test('legacy seating alias resolves in the preview, profile save and punch without changing joining branch', async () => {
  const db = storage();
  db.tables.attendance_geofence_locations[0].radius_meters = 75;
  const sites = await tenantSites(db, tenant);
  const profile = { ...user, work_location_name: ' NSacpl ', work_location_branch_code: null, tracking_policy: 'LIVE_TRACKING' };
  assert.equal(resolveSite(sites, profile.work_location_name)?.branch_code, branch);
  for (const mode of ['OFFICE', 'HYBRID']) {
    const input = { ...profile, attendance_working_mode: mode };
    const fields = await employeeFenceFields(db, tenant, input);
    assert.deepEqual(fields, { attendance_working_mode: mode, work_location_branch_code: branch });
    const saved = { ...input, ...fields };
    assert.equal(saved.branch_name, 'Joining');
    const { policy } = await employeeFence(db, saved);
    assert.equal(policy.branch_code, branch);
    assert.equal(policy.geofence_locations[0].radius_meters, 75);
  }
});

test('aliases require an active matching tenant branch and cannot override an explicit code', async () => {
  const db = storage();
  const sites = await tenantSites(db, tenant);
  const other = { tenant_code: 'TNT00004', branch_code: 'TNT00004-B0008', custom_code: 'NSACPL1' };
  assert.equal(resolveSite([other], 'NSACPL'), null);
  assert.equal(resolveSite([{ ...other, legacy_code: branch }], branch), null);
  assert.equal(resolveSite([{ ...sites[1], is_active: false }], 'NSACPL'), null);
  assert.equal(resolveSite([{ ...sites[1], tenant_code: 'TNT00004' }], 'NSACPL'), null);
  assert.equal(resolveSite(sites, 'TNT00004-B0008'), null);
  assert.equal(resolveSite(sites, 'NSACPL9'), null);
  const explicit = await employeeFenceFields(db, tenant, { ...user, work_location_name: 'NSACPL', work_location_branch_code: join });
  assert.equal(explicit.work_location_branch_code, join);
});

test('an ambiguous alias requires an explicit plant selection', async () => {
  const db = storage();
  db.tables.tenant_branches[0].custom_code = 'NSACPL';
  const sites = await tenantSites(db, tenant);
  assert.equal(resolveSite(sites, 'NSACPL'), null);
  await assert.rejects(employeeFenceFields(db, tenant, { ...user, work_location_branch_code: '', work_location_name: 'NSACPL' }), /verified plant/);
  assert.equal(resolveSite(sites, branch)?.branch_code, branch);
});

test('joining fallback only when work location is blank',async()=>{
  const db=storage();
  const blank={...user,work_location_branch_code:''};
  assert.equal((await employeeFence(db,blank)).policy.branch_code,join);
  await assert.rejects(employeeFence(db,{...blank,work_location_name:'Custom'}),/unmapped/);
});
test('explicit branch override, archive and aggregate respect empty lists',async()=>{
  const db=storage(), sites=await tenantSites(db,tenant);
  assert.equal((await readFence(db,tenant,'*',sites)).geofence_locations.length,2);
  const saved=await saveFence(db,tenant,branch,sites,{revision:'r1',geofence_locations:[]},'admin');
  assert.deepEqual(saved.geofence_locations,[]);
  assert.equal((await readFence(db,tenant,'*',sites)).geofence_locations.length,1);
  db.tables.attendance_geofence_policies.push({tenant_id:tenant,branch_code:branch,settings:{enable_geofence:false},revision:'r2'});
  assert.equal((await readFence(db,tenant,branch,sites)).enable_geofence,false);
});
test('save rejects a stale form, a foreign campus and a failed write',async()=>{
  const db=storage(), sites=await tenantSites(db,tenant);
  const input={revision:'r1',geofence_locations:[plant]};
  await assert.rejects(saveFence(db,tenant,branch,sites,{...input,revision:'old'},'admin'), /changed/);
  await assert.rejects(saveFence(db,tenant,join,sites,input,'admin'),/authorized/);
  db.rpc=async()=>({error:{message:'Database offline'}});
  await assert.rejects(saveFence(db,tenant,branch,sites,input,'admin'),/Database offline/);
});
test('disabled and unassigned GPS policies stay separate',async()=>{
  const db=storage();
  assert.equal((await employeeFence(db,{...user,attendance_working_mode:null}, {enable_geofence:false})).legacy,true);
  assert.equal((await employeeFence(db,{...user,tracking_policy:'ATTENDANCE_ONLY'})).tracking,'ATTENDANCE_ONLY');
});
