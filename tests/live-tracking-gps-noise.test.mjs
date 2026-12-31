import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const swc = require('next/dist/build/swc');
await swc.loadBindings();

const code = (await swc.transform(
  fs.readFileSync(new URL('../src/utils/routeGeometryMatcher.js', import.meta.url), 'utf8'),
  {
    filename: 'src/utils/routeGeometryMatcher.js',
    jsc: { parser: { syntax: 'ecmascript' } },
    module: { type: 'commonjs' },
  }
)).code;

const loaded = { exports: {} };
vm.runInNewContext(code, {
  module: loaded,
  exports: loaded.exports,
  console,
  setTimeout,
  clearTimeout,
  AbortController,
  fetch: async () => { throw new Error('offline-test'); },
  require: name => { throw new Error(`Unexpected dependency: ${name}`); },
});
const gm = loaded.exports;

const options = { rejectUnsupportedDetours: true, trackedOnly: true };
const fix = (time, lat, lng, { acc = 15, speed = 0, provider = 'fused' } = {}) => ({
  lat,
  lng,
  time: `2026-12-31T${time}+05:30`,
  accuracy_meters: acc,
  speed,
  location_provider: provider,
  isOffline: false,
});

test('indoor gps starburst with fake low accuracy and synthetic fused speeds collapses to office', async () => {
  const points = [
    fix('14:05:08', 30.886778, 75.932715, { acc: 16, speed: 3, provider: 'fused' }),
    fix('14:05:18', 30.886774, 75.932707, { acc: 20, speed: 0, provider: 'fused' }),
    fix('14:05:19', 30.888752, 75.932787, { acc: 7, speed: 0, provider: 'gps' }),
    fix('14:05:33', 30.888438, 75.932796, { acc: 29, speed: 28, provider: 'fused' }),
    fix('14:05:34', 30.886791, 75.932734, { acc: 18, speed: 0, provider: 'network' }),
    fix('14:05:41', 30.886801, 75.932726, { acc: 29, speed: 82, provider: 'fused' }),
    fix('14:05:42', 30.887867, 75.932668, { acc: 6, speed: 0, provider: 'gps' }),
    fix('14:05:50', 30.887861, 75.932672, { acc: 12, speed: 0, provider: 'fused' }),
    fix('14:05:51', 30.886781, 75.932710, { acc: 15, speed: 0, provider: 'network' }),
  ];
  const cleaned = gm.stripNoisyGpsOutliers(points, options);
  const result = await gm.snapRouteSegmentsToRoad(cleaned, { ...options, precleaned: true });
  assert.equal(result.trackedRoadMeters, 0);
  assert.equal(result.intervals.filter(item => item.type === 'travel').length, 0);
});

test('multi-direction zero-speed indoor starburst returning to office within 90s is removed', async () => {
  const points = [
    fix('15:14:32', 30.886744, 75.932648, { acc: 17, provider: 'network' }),
    fix('15:14:49', 30.886803, 75.932709, { acc: 21, provider: 'network' }),
    fix('15:15:05', 30.886797, 75.932712, { acc: 27, provider: 'network' }),
    fix('15:15:15', 30.891918, 75.928465, { acc: 13, provider: 'gps' }),
    fix('15:15:16', 30.891591, 75.927797, { acc: 12, provider: 'fused' }),
    fix('15:15:17', 30.891460, 75.927493, { acc: 11, provider: 'gps' }),
    fix('15:15:37', 30.884587, 75.927848, { acc: 13, provider: 'gps' }),
    fix('15:15:56', 30.884117, 75.928263, { acc: 10, provider: 'gps' }),
    fix('15:16:18', 30.891222, 75.929588, { acc: 9, provider: 'gps' }),
    fix('15:16:19', 30.891207, 75.929973, { acc: 10, provider: 'fused' }),
    fix('15:16:20', 30.891200, 75.930152, { acc: 12, provider: 'gps' }),
    fix('15:16:33', 30.886764, 75.932722, { acc: 16, provider: 'network' }),
    fix('15:16:40', 30.886767, 75.932726, { acc: 27, provider: 'fused' }),
  ];
  const cleaned = gm.stripNoisyGpsOutliers(points, options);
  const result = await gm.snapRouteSegmentsToRoad(cleaned, { ...options, precleaned: true });
  assert.equal(result.trackedRoadMeters, 0);
  assert.equal(result.intervals.filter(item => item.type === 'travel').length, 0);
});

test('uncorroborated null-accuracy punch-in outlier is dropped while crisp leading anchor is preserved', () => {
  const uncorroboratedStart = [
    fix('09:02:32', 30.890500, 75.936700, { acc: null, provider: null }),
    fix('09:02:36', 30.886809, 75.932722, { acc: 17, provider: 'network' }),
    fix('09:02:51', 30.886761, 75.932684, { acc: 18, provider: 'network' }),
    fix('09:03:11', 30.886798, 75.932730, { acc: 22, provider: 'network' }),
    fix('09:03:26', 30.886780, 75.932722, { acc: 17, provider: 'network' }),
  ];
  const cleanedNull = gm.stripNoisyGpsOutliers(uncorroboratedStart, options);
  assert.equal(cleanedNull[0].time, uncorroboratedStart[1].time);

  const crispStart = [
    fix('10:50:53', 30.886653, 75.932570, { acc: 13, provider: null }),
    fix('10:51:02', 30.890158, 75.929891, { acc: 61, provider: null }),
    fix('10:51:40', 30.886234, 75.935417, { acc: 83, provider: null }),
    fix('10:52:06', 30.889650, 75.929397, { acc: 128, provider: null }),
    fix('10:52:40', 30.890867, 75.929550, { acc: 59, provider: null }),
  ];
  const cleanedCrisp = gm.stripNoisyGpsOutliers(crispStart, options);
  assert.equal(cleanedCrisp[0].time, crispStart[0].time);
});

test('sub-2s synthetic fused pullback midpoint does not leak a fake travel bounce', async () => {
  const points = [
    fix('12:42:55', 30.886660, 75.932582, { acc: 13, speed: 0, provider: 'fused' }),
    fix('12:42:59.0', 30.886449, 75.933084, { acc: 5, speed: 1, provider: 'gps' }),
    fix('12:42:59.6', 30.886549, 75.932850, { acc: 23, speed: 13, provider: 'fused' }),
    fix('12:43:14', 30.886656, 75.932577, { acc: 13, speed: 0, provider: 'fused' }),
    fix('12:43:33', 30.886652, 75.932574, { acc: 13, speed: 0, provider: 'fused' }),
  ];
  const cleaned = gm.stripNoisyGpsOutliers(points, options);
  const result = await gm.snapRouteSegmentsToRoad(cleaned, { ...options, precleaned: true });
  assert.equal(result.trackedRoadMeters, 0);
  assert.equal(result.intervals.filter(item => item.type === 'travel').length, 0);
});

test('coarse indoor bounce on legacy APK with null location_provider collapses cleanly', async () => {
  const points = [
    fix('10:31:00', 30.886658, 75.932569, { acc: 20, speed: 0, provider: null }),
    fix('10:31:22', 30.886660, 75.932572, { acc: 22, speed: 0, provider: null }),
    fix('10:31:44', 30.886662, 75.932575, { acc: 24, speed: 0, provider: null }),
    fix('10:32:02', 30.887097, 75.932308, { acc: 45, speed: 14, provider: null }),
    fix('10:32:25', 30.886659, 75.932571, { acc: 18, speed: 0, provider: null }),
  ];
  const cleaned = gm.stripNoisyGpsOutliers(points, options);
  const result = await gm.snapRouteSegmentsToRoad(cleaned, { ...options, precleaned: true });
  assert.equal(result.trackedRoadMeters, 0);
  assert.equal(result.intervals.filter(item => item.type === 'travel').length, 0);
});

test('genuine continuous crisp same-provider road trip and return stay completely preserved', async () => {
  const trip = [
    fix('18:40:00', 30.88678, 75.93272, { acc: 6, speed: 0, provider: 'gps' }),
    fix('18:40:20', 30.88790, 75.93272, { acc: 6, speed: 22, provider: 'gps' }),
    fix('18:40:40', 30.88910, 75.93272, { acc: 6, speed: 24, provider: 'gps' }),
    fix('18:41:00', 30.89030, 75.93272, { acc: 6, speed: 24, provider: 'gps' }),
    fix('18:41:20', 30.89150, 75.93272, { acc: 6, speed: 24, provider: 'gps' }),
  ];
  const cleaned = gm.stripNoisyGpsOutliers(trip, options);
  assert.equal(cleaned.length, trip.length);
  const result = await gm.snapRouteSegmentsToRoad(cleaned, { ...options, precleaned: true });
  assert.ok(result.trackedRoadMeters > 500 && result.trackedRoadMeters < 560);
  assert.equal(result.intervals.filter(item => item.type === 'travel').length, 1);

  const shortRoundTrip = [
    fix('11:00:00', 30.88678, 75.93272, { acc: 6, speed: 0, provider: 'gps' }),
    fix('11:00:20', 30.88760, 75.93272, { acc: 6, speed: 16, provider: 'gps' }),
    fix('11:00:40', 30.88840, 75.93272, { acc: 6, speed: 16, provider: 'gps' }),
    fix('11:01:00', 30.88760, 75.93272, { acc: 6, speed: 16, provider: 'gps' }),
    fix('11:01:20', 30.88678, 75.93272, { acc: 6, speed: 0, provider: 'gps' }),
  ];
  const cleanedRt = gm.stripNoisyGpsOutliers(shortRoundTrip, options);
  assert.equal(cleanedRt.length, shortRoundTrip.length);
});

test('extended <=300s indoor zero-speed drift returning to office anchor collapses cleanly', async () => {
  const points = [
    fix('09:16:00', 30.886750, 75.932680, { acc: 14, speed: 0, provider: 'fused' }),
    fix('09:17:30', 30.886752, 75.932682, { acc: 15, speed: 0, provider: 'network' }),
    fix('09:18:59', 30.886749, 75.932684, { acc: 18, speed: 0, provider: 'network' }),
    fix('09:19:21', 30.886871, 75.932305, { acc: 29, speed: 15, provider: 'fused' }),
    fix('09:19:22', 30.886970, 75.931995, { acc: 6, speed: 0, provider: 'gps' }),
    fix('09:20:07', 30.887045, 75.931950, { acc: 6, speed: 0, provider: 'gps' }),
    fix('09:21:15', 30.886800, 75.932018, { acc: 6, speed: 0, provider: 'gps' }),
    fix('09:22:24', 30.886920, 75.931835, { acc: 8, speed: 0, provider: 'gps' }),
    fix('09:23:12', 30.887137, 75.931905, { acc: 6, speed: 0, provider: 'gps' }),
    fix('09:23:26', 30.886748, 75.932689, { acc: 18, speed: 0, provider: 'network' }),
    fix('09:24:00', 30.886754, 75.932696, { acc: 12, speed: 0, provider: 'fused' }),
  ];
  const cleaned = gm.stripNoisyGpsOutliers(points, options);
  const result = await gm.snapRouteSegmentsToRoad(cleaned, { ...options, precleaned: true });
  assert.equal(result.trackedRoadMeters, 0);
  assert.equal(result.intervals.filter(item => item.type === 'travel').length, 0);
  assert.equal(result.intervals.filter(item => item.type === 'stoppage').length, 1);
});

test('brief sub-40m impossible hop and same-compound gps_jump stitch into one continuous stoppage', async () => {
  const points = [
    fix('09:40:00', 30.886750, 75.932690, { acc: 16, speed: 0, provider: 'network' }),
    fix('09:43:00', 30.886751, 75.932690, { acc: 15, speed: 0, provider: 'network' }),
    fix('09:45:54', 30.886752, 75.932691, { acc: 12, speed: 0, provider: 'fused' }),
    fix('09:45:59', 30.886751, 75.932690, { acc: 11, speed: 0, provider: 'fused' }),
    fix('09:46:00', 30.887090, 75.932690, { acc: 7, speed: 0, provider: 'gps' }),
    fix('09:47:29', 30.886752, 75.932692, { acc: 17, speed: 1, provider: 'fused' }),
    fix('09:50:30', 30.886750, 75.932690, { acc: 15, speed: 0, provider: 'network' }),
    fix('09:53:00', 30.886750, 75.932690, { acc: 15, speed: 0, provider: 'network' }),
  ];
  const cleaned = gm.stripNoisyGpsOutliers(points, options);
  const result = await gm.snapRouteSegmentsToRoad(cleaned, { ...options, precleaned: true });
  assert.equal(result.trackedRoadMeters, 0);
  assert.equal(result.intervals.filter(item => item.type === 'gps_jump').length, 0);
  assert.equal(result.intervals.filter(item => item.type === 'stoppage').length, 1);
  // Also verify direct stitching when two precleaned stays are separated by a 1s jump <=75m apart
  const stitched = await gm.snapRouteSegmentsToRoad([
    fix('10:00:00', 30.886750, 75.932690, { acc: 10, speed: 0, provider: 'gps' }),
    fix('10:03:00', 30.886750, 75.932690, { acc: 10, speed: 0, provider: 'gps' }),
    fix('10:06:00', 30.886750, 75.932690, { acc: 10, speed: 0, provider: 'gps' }),
    fix('10:06:01', 30.887250, 75.932690, { acc: 10, speed: 0, provider: 'gps' }),
    fix('10:09:00', 30.887250, 75.932690, { acc: 10, speed: 0, provider: 'gps' }),
    fix('10:12:00', 30.887250, 75.932690, { acc: 10, speed: 0, provider: 'gps' }),
  ], { ...options, precleaned: true });
  assert.equal(stitched.intervals.filter(item => item.type === 'gps_jump').length, 0);
  assert.equal(stitched.intervals.filter(item => item.type === 'stoppage').length, 1);
});
