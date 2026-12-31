import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateFence, geofenceDefaults, rawDistance, validateSettings, validateCampus, resolveSite } from '../src/utils/attendanceGeofence.js';

const campus = { id: 'plant', name: 'NSACPL', branch_code: 'TNT00002-B0008',
  latitude: 30.886788192051156, longitude: 75.93258697174744, radius_meters: 200 };
const at = 1790000000000;
const policy = { ...geofenceDefaults, enable_geofence: true, geofence_locations: [campus] };
function north(meters, accuracy = 0) {
  return { latitude: campus.latitude + meters * 180 / (Math.PI * 6371000), longitude: campus.longitude, timestamp: at, accuracy };
}
const check = (meters, override = {}) => evaluateFence({ policy, tracking: 'PUNCH_ONLY', mode: 'OFFICE', type: 'IN', at, fix: north(meters), ...override });

for (const tracking of ['ATTENDANCE_ONLY','PUNCH_ONLY','LIVE_TRACKING']) {
  for (const mode of ['OFFICE','HYBRID','FIELD']) {
    test(tracking + ' / ' + mode + ' on IN and OUT', () => {
      for (const type of ['IN','OUT']) {
        const opts = { type, tracking, mode };
        assert.equal(check(100, opts).ok, true);
        assert.equal(check(320, opts).status, tracking === 'ATTENDANCE_ONLY' ? 'NO_GPS'
          : { OFFICE: 'BLOCKED', HYBRID: 'REASON', FIELD: 'FIELD' }[mode]);
        assert.equal(check(0, { ...opts, fix: null }).ok, tracking === 'ATTENDANCE_ONLY');
      }
    });
  }
}
test('precision survives 4-decimal rounding regression and submeter boundary', () => {
  assert.equal(check(199).status, 'INSIDE');
  assert.equal(check(-204).status, 'BLOCKED');
  assert.equal(check(200.1).status, 'BLOCKED');
  assert.equal(check(199.99).status, 'INSIDE');
  assert.ok(Math.abs(rawDistance(campus,north(200))-200) < 1e-7);
  assert.equal(check(200, { fix: north(200, 5) }).status, 'RETRY');
});
test('GPS uncertainty never expands a campus', () => {
  for (const fix of [north(195, 30), north(210, 20), north(10, 300), north(25, -1),
    { ...north(10), timestamp: at - 30001 }, { ...north(10), timestamp: at + 9000 }]) {
    assert.equal(check(0,{fix}).status, 'RETRY');
  }
  assert.equal(check(0,{fix:{ ...north(10), timestamp: at - 30000 }}).ok, true);
});
test('farther valid circle wins, inactive campuses do not count', () => {
  const locations = [{...campus,radius_meters:100}, {...campus,...north(-30),id:'wide',radius_meters:300}];
  const run = () => check(150,{policy:{...policy,geofence_locations:locations}});
  assert.equal(run().campus_id, 'wide');
  locations[1].is_active = false;
  assert.equal(run().ok, false);
  locations[0].is_active = false;
  assert.equal(run().status, 'CONFIG');
});
test('hybrid requires a known reason, and remarks for Other', () => {
  for (const reason of [{category:'x'}, {category:'Other',note:'  '}]) assert.equal(check(300,{mode:'HYBRID',reason}).ok,false);
  assert.equal(check(300,{mode:'HYBRID',reason:{category:'Other',note:'Repair'}}).ok,true);
  assert.equal(check(300,{mode:'HYBRID',policy:{...policy,hybrid_action:'FLAG'}}).ok,true);
});
test('type scope, strict mode, flags and GPS requirement', () => {
  assert.equal(check(300,{type:'OUT',policy:{...policy,applies_to:'IN'}}).ok,true);
  assert.equal(check(300,{policy:{...policy,geofence_mode:'FLAG_OUTSIDE'}}).status,'OUTSIDE');
  assert.equal(check(0,{fix:null,policy:{enable_geofence:false,require_gps:'ON'}}).ok,false);
  assert.equal(check(0,{fix:null,policy:{enable_geofence:false,require_gps:'AUTO'}}).status,'GPS_UNAVAILABLE');
});
test('invalid radius, settings, coordinates and ambiguous assignments are rejected', () => {
  for (const radius_meters of [0,19,10001,'100',Infinity]) assert.throws(() => validateCampus({...campus,radius_meters}));
  assert.throws(() => validateCampus({...campus,latitude:91}));
  assert.throws(() => validateSettings({freshness_s:0}));
  assert.throws(() => validateSettings({applies_to:'NONE'}));
  assert.equal(resolveSite([campus,campus],campus.branch_code),null);
});
