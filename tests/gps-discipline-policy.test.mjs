import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_GPS_DISCIPLINE_POLICY,
  normalizeGpsDisciplinePolicy,
  computeDutyGpsOffStats,
  evaluateGpsDiscipline,
  buildGpsDisciplineAlertCopy,
  autoOutMinutes, dutyWindows, nextDutySession,
  gpsCountdownSeconds,
  formatCountdownMMSS
} from '../src/utils/gpsDisciplinePolicy.js';

const BASE_IN_MS = Date.parse('2026-12-29T09:00:00+05:30');
const minAfter = (mins) => new Date(BASE_IN_MS + mins * 60000).toISOString();
const msAfter = (mins) => BASE_IN_MS + mins * 60000;

const enforced = { ...DEFAULT_GPS_DISCIPLINE_POLICY, auto_punch_out_enabled: true };
const offHealth = minute => ({ gps_provider_enabled: false, location_mode: 'all_the_time', last_checked_at: minAfter(minute) });
const samples = (start, end) => Array.from({ length: end - start + 1 }, (_, i) => ({
  recorded_at: minAfter(start + i), event_type: 'SAMPLE', gps_enabled: false, location_mode: 'all_the_time'
}));

test('default GPS discipline policy matches exact 4-alert 3/10/15/25->30m sequence', () => {
  assert.equal(DEFAULT_GPS_DISCIPLINE_POLICY.enabled, true);
  assert.equal(DEFAULT_GPS_DISCIPLINE_POLICY.alert_1_minutes, 3);
  assert.equal(DEFAULT_GPS_DISCIPLINE_POLICY.alert_2_minutes, 10);
  assert.equal(DEFAULT_GPS_DISCIPLINE_POLICY.alert_3_minutes, 15);
  assert.equal(DEFAULT_GPS_DISCIPLINE_POLICY.alert_4_minutes, 25);
  assert.equal(DEFAULT_GPS_DISCIPLINE_POLICY.auto_punch_out_minutes, 30);
  assert.equal(DEFAULT_GPS_DISCIPLINE_POLICY.max_off_count, 3);
  assert.equal(DEFAULT_GPS_DISCIPLINE_POLICY.auto_punch_out_enabled, false);
});

test('normalizeGpsDisciplinePolicy enforces ascending thresholds and clean exempt emails', () => {
  const norm = normalizeGpsDisciplinePolicy({
    alert_1_minutes: 5,
    alert_2_minutes: 4,
    alert_3_minutes: 3,
    alert_4_minutes: 2,
    auto_punch_out_minutes: 1,
    exempt_emails: '  Boss@Company.COM, test@x.com; boss@company.com\n'
  });
  assert.ok(norm.alert_1_minutes < norm.alert_2_minutes);
  assert.ok(norm.alert_2_minutes < norm.alert_3_minutes);
  assert.ok(norm.alert_3_minutes < norm.alert_4_minutes);
  assert.ok(norm.alert_4_minutes < norm.auto_punch_out_minutes);
  assert.deepEqual(norm.exempt_emails, ['boss@company.com', 'test@x.com']);
});

test('evaluates exact 4-alert ladder and 5-min final timer -> 30m Auto Punch-Out', () => {
  const events = [{ event_type: 'GPS_OFF', recorded_at: minAfter(10) }];

  const evalAt = (elapsedOffMin) => {
    const stats = computeDutyGpsOffStats({
      events: [...events, ...samples(10, 10 + elapsedOffMin)],
      deviceHealth: offHealth(10 + elapsedOffMin),
      inTimeMs: BASE_IN_MS,
      nowMs: msAfter(10 + elapsedOffMin)
    });
    return evaluateGpsDiscipline({
      trackingPolicy: 'LIVE_TRACKING',
      email: 'field1@test.com',
      policy: enforced,
      stats,
      isOnDuty: true
    });
  };

  assert.equal(evalAt(1).stage, 0);
  assert.equal(evalAt(1).statusCode, 'VERIFIED');

  assert.equal(evalAt(3).stage, 1);
  assert.equal(evalAt(3).stageLabel, '1/4');
  assert.equal(evalAt(3).remainingSeconds, 27 * 60);
  assert.equal(evalAt(3).shouldAutoPunchOut, false);

  assert.equal(evalAt(10).stage, 2);
  assert.equal(evalAt(10).stageLabel, '2/4');
  assert.equal(evalAt(10).remainingSeconds, 20 * 60);
  assert.equal(evalAt(10).shouldAutoPunchOut, false);

  assert.equal(evalAt(15).stage, 3);
  assert.equal(evalAt(15).stageLabel, '3/4');
  assert.equal(evalAt(15).statusCode, 'APPROVAL_REQUIRED');
  assert.equal(evalAt(15).remainingSeconds, 15 * 60);

  assert.equal(evalAt(25).stage, 4);
  assert.equal(evalAt(25).stageLabel, '4/4');
  assert.equal(evalAt(25).statusCode, 'FINAL_TIMER');
  assert.equal(evalAt(25).finalTimerSeconds, 5 * 60);
  assert.equal(formatCountdownMMSS(evalAt(25).finalTimerSeconds), '05:00');
  assert.equal(evalAt(25).shouldAutoPunchOut, false);

  assert.equal(evalAt(30).stage, 5);
  assert.equal(evalAt(30).statusCode, 'AUTO_PUNCHED_OUT');
  assert.equal(evalAt(30).remainingSeconds, 0);
  assert.equal(evalAt(30).shouldAutoPunchOut, true);
});

test('anti-bypass cumulative OFF minutes across multiple toggles triggers Auto Punch-Out', () => {
  // Four separate 8-minute OFF windows with GPS_ON in between (total 32m, offCount = 4)
  const events = [
    { event_type: 'GPS_OFF', recorded_at: minAfter(10) },
    { event_type: 'GPS_ON', recorded_at: minAfter(18) },
    { event_type: 'GPS_OFF', recorded_at: minAfter(30) },
    { event_type: 'GPS_ON', recorded_at: minAfter(38) },
    { event_type: 'GPS_OFF', recorded_at: minAfter(50) },
    { event_type: 'GPS_ON', recorded_at: minAfter(58) },
    { event_type: 'GPS_OFF', recorded_at: minAfter(70) }
  ];
  const stats = computeDutyGpsOffStats({
    events: [...events, ...[10, 30, 50, 70].flatMap(t => samples(t, t + 7))],
    deviceHealth: offHealth(78),
    inTimeMs: BASE_IN_MS,
    nowMs: msAfter(78)
  });
  assert.equal(stats.offCount, 4);
  assert.equal(stats.totalOffMinutes, 32);
  assert.equal(stats.continuousOffSeconds, 8 * 60);
  assert.equal(stats.currentlyOff, true);

  const evaluation = evaluateGpsDiscipline({
    trackingPolicy: 'LIVE_TRACKING',
    email: 'bypass@test.com',
    policy: enforced,
    stats,
    isOnDuty: true
  });
  assert.equal(evaluation.stage, 5);
  assert.equal(evaluation.shouldAutoPunchOut, true);
});

test('3 short GPS toggles (6m total) triggers Stage 3 HOD APPROVAL_REQUIRED via max_off_count', () => {
  const events = [
    { event_type: 'GPS_OFF', recorded_at: minAfter(5) },
    { event_type: 'GPS_ON', recorded_at: minAfter(7) },
    { event_type: 'GPS_OFF', recorded_at: minAfter(15) },
    { event_type: 'GPS_ON', recorded_at: minAfter(17) },
    { event_type: 'GPS_OFF', recorded_at: minAfter(25) },
    { event_type: 'GPS_ON', recorded_at: minAfter(27) }
  ];
  const stats = computeDutyGpsOffStats({
    events: [...events, ...[6, 16, 26].flatMap(t => samples(t, t))],
    inTimeMs: BASE_IN_MS,
    nowMs: msAfter(35)
  });
  assert.equal(stats.offCount, 3);
  assert.equal(stats.totalOffMinutes, 6);
  assert.equal(stats.currentlyOff, false);

  const evaluation = evaluateGpsDiscipline({
    trackingPolicy: 'LIVE_TRACKING',
    email: 'toggle@test.com',
    policy: enforced,
    stats,
    isOnDuty: true
  });
  assert.equal(evaluation.stage, 3);
  assert.equal(evaluation.statusCode, 'APPROVAL_REQUIRED');
  assert.equal(evaluation.shouldAutoPunchOut, false);
});

test('genuine employee protection: NET_OFFLINE with GPS ON never triggers alert or Auto Punch-Out', () => {
  const events = [
    { event_type: 'NET_OFFLINE', recorded_at: minAfter(5) },
    { event_type: 'NET_MOBILE', recorded_at: minAfter(50) }
  ];
  const stats = computeDutyGpsOffStats({
    events,
    inTimeMs: BASE_IN_MS,
    nowMs: msAfter(60)
  });
  assert.equal(stats.totalOffMinutes, 0);
  assert.equal(stats.offCount, 0);
  assert.equal(stats.hasOfflineEvents, true);
  assert.equal(stats.currentlyOff, false);

  const evaluation = evaluateGpsDiscipline({
    trackingPolicy: 'LIVE_TRACKING',
    email: 'rural@test.com',
    policy: enforced,
    stats,
    isOnDuty: true
  });
  assert.equal(evaluation.stage, 0);
  assert.equal(evaluation.statusCode, 'VERIFIED');
  assert.equal(evaluation.shouldAutoPunchOut, false);
});

test('office staff and exempt employees are never penalized or auto punched out', () => {
  const stats = computeDutyGpsOffStats({
    events: [{ event_type: 'GPS_OFF', recorded_at: minAfter(1) }],
    inTimeMs: BASE_IN_MS,
    nowMs: msAfter(45)
  });

  const officeEval = evaluateGpsDiscipline({
    trackingPolicy: 'PUNCH_ONLY',
    email: 'desk@test.com',
    policy: enforced,
    stats,
    isOnDuty: true
  });
  assert.equal(officeEval.statusCode, 'OFFICE');
  assert.equal(officeEval.shouldAutoPunchOut, false);

  const exemptEval = evaluateGpsDiscipline({
    trackingPolicy: 'LIVE_TRACKING',
    email: 'vip@test.com',
    policy: { ...DEFAULT_GPS_DISCIPLINE_POLICY, exempt_emails: ['vip@test.com'] },
    stats,
    isOnDuty: true
  });
  assert.equal(exemptEval.statusCode, 'EXEMPT');
  assert.equal(exemptEval.shouldAutoPunchOut, false);
});

test('alert copy targets employee only for 1/4 & 2/4 and escalates to manager for 3/4, 4/4, and 5', () => {
  assert.ok(buildGpsDisciplineAlertCopy({ stage: 1, offMinutes: 3, remainingMinutes: 27 }).employee);
  assert.equal(buildGpsDisciplineAlertCopy({ stage: 1, offMinutes: 3, remainingMinutes: 27 }).manager, null);
  assert.equal(buildGpsDisciplineAlertCopy({ stage: 2, offMinutes: 10, remainingMinutes: 20 }).manager, null);

  const s3 = buildGpsDisciplineAlertCopy({ stage: 3, empName: 'Rahul', department: 'Sales', offMinutes: 15, offCount: 2, remainingMinutes: 15 });
  assert.match(s3.employee.title, /3\/4/);
  assert.match(s3.manager.title, /Rahul/);

  const s4 = buildGpsDisciplineAlertCopy({ stage: 4, empName: 'Rahul', department: 'Sales', offMinutes: 25, offCount: 2, remainingMinutes: 5 });
  assert.match(s4.employee.title, /05:00/);
  assert.ok(s4.manager);

  const s5 = buildGpsDisciplineAlertCopy({ stage: 5, empName: 'Rahul', department: 'Sales', offMinutes: 30, offCount: 2, timeIST: '11:30 AM' });
  assert.match(s5.employee.title, /Auto Punch-Out/);
  assert.match(s5.manager.body, /11:30 AM/);
});

test('formatCountdownMMSS formats seconds cleanly', () => {
  assert.equal(formatCountdownMMSS(300), '05:00');
  assert.equal(formatCountdownMMSS(1620), '27:00');
  assert.equal(formatCountdownMMSS(42), '00:42');
  assert.equal(formatCountdownMMSS(0), '00:00');
  assert.equal(formatCountdownMMSS(-10), '00:00');
});

test('offline or missing confirmation suspends the timer and reconnection does not fill a gap', () => {
  const events = [...samples(1, 2), { event_type: 'NET_OFFLINE', recorded_at: minAfter(2) }];
  for (const deviceHealth of [null, offHealth(1), offHealth(35), { ...offHealth(35), internet_validated: false }]) {
    const stats = computeDutyGpsOffStats({ events, inTimeMs: BASE_IN_MS, nowMs: msAfter(35), deviceHealth });
    assert.equal(stats.totalOffMinutes, 1);
    assert.equal(evaluateGpsDiscipline({ trackingPolicy: 'LIVE_TRACKING', policy: enforced, stats }).shouldAutoPunchOut, false);
  }
  const stale = computeDutyGpsOffStats({ events: samples(0, 31), deviceHealth: offHealth(31),
    inTimeMs: BASE_IN_MS, nowMs: msAfter(35) });
  assert.equal(stale.currentlyOff, false);
  assert.equal(stale.totalOffMinutes, 31);
});

test('repeated OFF confirmations across silent periods neither fill gaps nor trigger a third toggle', () => {
  const events = [...samples(1, 4), ...samples(69, 72), ...samples(80, 83)];
  const stats = computeDutyGpsOffStats({ events, deviceHealth: offHealth(83), inTimeMs: BASE_IN_MS, nowMs: msAfter(83) });
  assert.equal(stats.offCount, 1);
  assert.equal(stats.totalOffSeconds, 540);
  assert.equal(stats.intervals.length, 3);
  assert.equal(stats.continuousOffSeconds, 180);
  const observed = computeDutyGpsOffStats({ events: [...samples(1, 7),
    { event_type: 'GPS_ON', recorded_at: minAfter(263) }], inTimeMs: BASE_IN_MS, nowMs: msAfter(264) });
  assert.equal(observed.totalOffSeconds, 360);
  assert.equal(observed.offCount, 1);
});

test('only confirmed recovery enables the next OFF count within a shift', () => {
  const events = [...samples(1, 2), { event_type: 'NET_OFFLINE', recorded_at: minAfter(2) },
    ...samples(10, 11), { event_type: 'GPS_ON', recorded_at: minAfter(20) }, ...samples(21, 22),
    { event_type: 'SAMPLE', gps_enabled: true, recorded_at: minAfter(30) }, ...samples(31, 32)];
  const stats = computeDutyGpsOffStats({ events, inTimeMs: BASE_IN_MS, nowMs: msAfter(32) });
  assert.equal(stats.totalOffSeconds, 240);
  assert.equal(stats.offCount, 3);
});

test('permission and provider recover independently, overlap is counted once', () => {
  for (const recovery of ['GPS_ON', 'PERM_ALL_TIME']) {
    const events = ['GPS_OFF','PERM_DENIED',recovery].map((event_type, i) => ({ event_type, recorded_at: minAfter(i) }));
    const deviceHealth = recovery === 'GPS_ON' ? { ...offHealth(3), gps_provider_enabled: true, location_mode: 'denied' } : offHealth(3);
    const stats = computeDutyGpsOffStats({ events, inTimeMs: BASE_IN_MS, nowMs: msAfter(3), deviceHealth });
    assert.equal(stats.totalOffMinutes, 3);
    assert.equal(stats.offCount, 1);
    assert.equal(stats.currentlyOff, true);
  }
});

test('lunch is neither duty nor a GPS violation, earlier violations carry forward', () => {
  const morning = { in_time: minAfter(0), out_time: minAfter(240), total_working_minutes: 240 };
  const row = { ...morning, out_time: null, gps_duty_sessions: nextDutySession(morning, minAfter(300)) };
  const stats = computeDutyGpsOffStats({ windows: dutyWindows(row, msAfter(420)), nowMs: msAfter(420),
    events: [...samples(230, 240), ...samples(245, 295), ...samples(400, 420)], deviceHealth: offHealth(420) });
  assert.equal(stats.totalOffMinutes, 30);
  assert.equal(stats.offCount, 2);
  assert.equal(autoOutMinutes(row, msAfter(420), 30), 330);
  row.gps_duty_sessions.deducted = 10;
  row.total_working_minutes = 230;
  assert.equal(autoOutMinutes(row, msAfter(420), 30), 330);
  const legacy = { ...row, gps_duty_sessions: null, total_working_minutes: 240, remarks: '[SessionStart: ' + minAfter(300) + ']' };
  assert.equal(autoOutMinutes(legacy, msAfter(420), 30), 330);
});

test('reminder-only messages and configurable countdown', () => {
  for (let stage = 1; stage <= 4; stage++) {
    assert.doesNotMatch(JSON.stringify(buildGpsDisciplineAlertCopy({ stage, autoEnabled: false })), /punch.out/i);
  }
  const copy = buildGpsDisciplineAlertCopy({ stage: 4, remainingSeconds: 223 });
  assert.match(copy.employee.title, /03:43/);
  assert.match(copy.manager.body, /03:43/);
});

test('alert thresholds use confirmed milliseconds even when the server clock is ahead', () => {
  for (const [minute, stage] of [[3, 1], [10, 2], [15, 3], [25, 4], [30, 5]]) {
    for (const delta of [-1, 0, 1]) {
      const confirmedAt = msAfter(minute) + delta;
      const stats = computeDutyGpsOffStats({
        events: samples(0, minute - 1), inTimeMs: BASE_IN_MS, nowMs: confirmedAt + 60500,
        deviceHealth: { ...offHealth(minute), last_checked_at: new Date(confirmedAt).toISOString() }
      });
      const result = evaluateGpsDiscipline({ trackingPolicy: 'LIVE_TRACKING', policy: enforced, stats });
      assert.equal(result.stage, delta < 0 ? stage - 1 : stage);
      assert.equal(result.shouldAutoPunchOut, minute === 30 && delta >= 0);
      assert.equal(result.continuousOffSeconds, Math.floor((confirmedAt - BASE_IN_MS) / 1000));
      assert.equal(result.effectiveOffMinutes, minute - Number(delta < 0));
    }
  }
});

test('fractional OFF intervals are added before rounding and an expired countdown cannot advance the stage', () => {
  const events = [['GPS_OFF', 0], ['GPS_ON', 59500], ['GPS_OFF', 60000]]
    .map(([event_type, offset]) => ({ event_type, recorded_at: BASE_IN_MS + offset }));
  const confirmedAt = BASE_IN_MS + 120500;
  const stats = computeDutyGpsOffStats({ events, inTimeMs: BASE_IN_MS, nowMs: confirmedAt + 60000,
    deviceHealth: { ...offHealth(2), last_checked_at: confirmedAt } });
  assert.equal(stats.totalOffSeconds, 120);
  const state = { ...evaluateGpsDiscipline({ trackingPolicy: 'LIVE_TRACKING', policy: enforced, stats }),
    confirmedAt, serverNowMs: confirmedAt + 60000, validUntil: confirmedAt + 100000 };
  assert.equal(gpsCountdownSeconds(state), 27 * 60);
  assert.equal(gpsCountdownSeconds(state, 40001), null);
  assert.equal(state.stage, 0);
  const final = { ...state, stage: 4, remainingSeconds: 60 };
  assert.equal(gpsCountdownSeconds(final), 0);
  assert.equal(final.shouldAutoPunchOut, false);
});
