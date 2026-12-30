export const DEFAULT_GPS_DISCIPLINE_POLICY = {
  enabled: true,
  alert_1_minutes: 3,         // Alert 1/4: First warning (27:00 remaining)
  alert_2_minutes: 10,        // Alert 2/4: Second warning (20:00 remaining)
  alert_3_minutes: 15,        // Alert 3/4: Last warning + HOD escalation (15:00 remaining)
  alert_4_minutes: 25,        // Alert 4/4: Final alert — 5-minute countdown (05:00 -> 00:00)
  auto_punch_out_minutes: 30, // 30:00 complete -> Automatic Punch-Out
  max_off_count: 3,           // 3+ GPS OFF toggles triggers HOD escalation & review
  auto_punch_out_enabled: false,
  tracking_missing_enabled: true,
  local_alerts_enabled: true,
  device_check_enabled: true,
  exempt_emails: []           // Lowercased employee emails exempted from enforcement
};

// A normal Android duty heartbeat is 25s. Allow jitter between one-minute samples.
export const GPS_CONFIRMATION_MS = 100000;

function clampInt(val, fallback, min, max = 1440) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

export function normalizeExemptEmails(raw) {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(/[\n,;]+/)
      : [];
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const clean = String(item || '').trim().toLowerCase();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

export function normalizeGpsDisciplinePolicy(raw = null) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const enabled = src.enabled !== false;
  const auto_punch_out_enabled = src.auto_punch_out_enabled === true;

  const alert_1_minutes = clampInt(src.alert_1_minutes, DEFAULT_GPS_DISCIPLINE_POLICY.alert_1_minutes, 1, 120);
  const alert_2_minutes = clampInt(
    src.alert_2_minutes,
    Math.max(DEFAULT_GPS_DISCIPLINE_POLICY.alert_2_minutes, alert_1_minutes + 1),
    alert_1_minutes + 1,
    180
  );
  const alert_3_minutes = clampInt(
    src.alert_3_minutes,
    Math.max(DEFAULT_GPS_DISCIPLINE_POLICY.alert_3_minutes, alert_2_minutes + 1),
    alert_2_minutes + 1,
    240
  );
  const alert_4_minutes = clampInt(
    src.alert_4_minutes,
    Math.max(DEFAULT_GPS_DISCIPLINE_POLICY.alert_4_minutes, alert_3_minutes + 1),
    alert_3_minutes + 1,
    300
  );
  const auto_punch_out_minutes = clampInt(
    src.auto_punch_out_minutes,
    Math.max(DEFAULT_GPS_DISCIPLINE_POLICY.auto_punch_out_minutes, alert_4_minutes + 1),
    alert_4_minutes + 1,
    360
  );
  const max_off_count = clampInt(src.max_off_count, DEFAULT_GPS_DISCIPLINE_POLICY.max_off_count, 1, 50);

  return {
    enabled,
    alert_1_minutes,
    alert_2_minutes,
    alert_3_minutes,
    alert_4_minutes,
    auto_punch_out_minutes,
    max_off_count,
    auto_punch_out_enabled,
    tracking_missing_enabled: src.tracking_missing_enabled !== false,
    local_alerts_enabled: src.local_alerts_enabled !== false,
    device_check_enabled: src.device_check_enabled !== false,
    exempt_emails: normalizeExemptEmails(src.exempt_emails)
  };
}

export function isGpsDisciplineApplicable({ trackingPolicy, email = '', policy = DEFAULT_GPS_DISCIPLINE_POLICY }) {
  const normPolicy = normalizeGpsDisciplinePolicy(policy);
  if (!normPolicy.enabled) {
    return { applicable: false, reason: 'POLICY_DISABLED' };
  }
  const tp = String(trackingPolicy || '').trim().toUpperCase();
  if (tp !== 'LIVE_TRACKING') {
    return { applicable: false, reason: 'OFFICE' };
  }
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (cleanEmail && normPolicy.exempt_emails.includes(cleanEmail)) {
    return { applicable: false, reason: 'EXEMPT' };
  }
  return { applicable: true, reason: 'ACTIVE' };
}

const ms = value => typeof value === 'number' ? value : Date.parse(value || '');
const sessionStart = row => ms(row.remarks?.match(/\[SessionStart:\s*([^\]]+)\]/i)?.[1]);

export function dutyWindows(row, now = Date.now()) {
  const first = ms(row.in_time);
  const last = row.out_time ? Math.min(ms(row.out_time), now) : now;
  const ledger = row.gps_duty_sessions;
  // Legacy multi-punch records have an exact active start but no reliable historical windows.
  const active = sessionStart(row);
  const start = Number.isFinite(active) ? active : ms(ledger?.start ?? first);
  if (!Number.isFinite(first) || !(start >= first && start <= last)) return [];
  if (!ledger && !Number.isFinite(active) && /\[P[2-9]\d* IN:/i.test(row.remarks || '')) return [];
  const windows = [];
  for (const pair of Array.isArray(ledger?.completed) ? ledger.completed : []) {
    const a = ms(pair?.[0]), b = ms(pair?.[1]);
    if (!(a >= (windows.at(-1)?.end ?? first) && a < b && b <= start)) return [];
    windows.push({ start: a, end: b });
  }
  windows.push({ start, end: last });
  return windows;
}

export function nextDutySession(row, nowIso) {
  return {
    completed: dutyWindows(row, ms(nowIso)).filter(w => w.end > w.start).map(w => [w.start, w.end]),
    start: ms(nowIso),
    deducted: Number(row.gps_duty_sessions?.deducted) || 0
  };
}

export function autoOutMinutes(row, now, offMinutes) {
  const active = dutyWindows(row, now).at(-1);
  if (!active) return null;
  const previous = active.start > ms(row.in_time) ? Number(row.total_working_minutes) || 0 : 0;
  const alreadyDeducted = Number(row.gps_duty_sessions?.deducted) || 0;
  const gross = previous + Math.floor((now - active.start) / 60000);
  return Math.max(0, gross - Math.max(0, offMinutes - alreadyDeducted));
}

export function computeDutyGpsOffStats({
  events = [], deviceHealth = null, inTimeMs, outTimeMs = null, nowMs = Date.now(), windows
} = {}) {
  const now = ms(nowMs);
  const duty = windows ?? dutyWindows({ in_time: inTimeMs, out_time: outTimeMs }, now);
  const healthAt = ms(deviceHealth?.last_checked_at);
  const offline = deviceHealth?.network_type === 'offline' || deviceHealth?.internet_validated === false;
  const samples = [...events];
  if (deviceHealth && !outTimeMs && Number.isFinite(healthAt)) {
    samples.push({ recorded_at: healthAt, event_type: offline ? 'NET_OFFLINE' : 'SAMPLE',
      gps_enabled: deviceHealth.gps_provider_enabled, location_mode: deviceHealth.location_mode });
  }
  const sorted = samples.map(e => ({ ...e, t: ms(e.recorded_at) }))
    .filter(e => Number.isFinite(e.t) && e.t <= now).sort((a, b) => a.t - b.t);
  const intervals = [];
  let offCount = 0, currentlyOff = false, hasOfflineEvents = false, hasMockGps = false;
  let offStartedAtIso = null, continuousOffSeconds = 0, totalMs = 0;
  for (const window of duty) {
    let gpsOff = false, denied = false, opened = null, last = null;
    // Silence ends measured time, but is not evidence of an ON transition.
    // Keep the observed states until a recovery for the same cause arrives.
    let observedOff = false, observedDenied = false;
    const close = end => {
      if (opened !== null && end > opened) {
        intervals.push({ start: opened, end });
        totalMs += end - opened;
      }
      opened = null;
    };
    for (const e of sorted) {
      if (e.t < window.start || e.t > window.end) continue;
      if (e.event_type === 'MOCK_GPS_DETECTED') { hasMockGps = true; continue; }
      if (last !== null && e.t - last > GPS_CONFIRMATION_MS) {
        // A later heartbeat cannot retroactively prove what happened during silence.
        close(last);
        gpsOff = denied = false;
      }
      switch (e.event_type) {
        case 'NET_OFFLINE':
          hasOfflineEvents = true;
          close(e.t);
          gpsOff = denied = false;
          break;
        case 'GPS_OFF': gpsOff = true; break;
        case 'GPS_ON': gpsOff = observedOff = false; break;
        case 'PERM_DENIED': denied = true; break;
        case 'PERM_ALL_TIME':
        case 'PERM_WHILE_USING': denied = observedDenied = false; break;
        case 'SAMPLE':
          if (typeof e.gps_enabled === 'boolean') gpsOff = !e.gps_enabled;
          if (['denied', 'all_the_time', 'while_using'].includes(e.location_mode)) denied = e.location_mode === 'denied';
          if (e.gps_enabled === true) observedOff = false;
          if (['all_the_time', 'while_using'].includes(e.location_mode)) observedDenied = false;
          break;
        default: continue;
      }
      if (!gpsOff && !denied) close(e.t);
      else if (opened === null) {
        opened = e.t;
        if (!observedOff && !observedDenied) offCount++;
      }
      observedOff ||= gpsOff;
      observedDenied ||= denied;
      last = e.t;
    }
    if (opened !== null) {
      currentlyOff = !outTimeMs && window.end === now && !offline && last === healthAt &&
        healthAt >= now - GPS_CONFIRMATION_MS &&
        (deviceHealth?.gps_provider_enabled === false || deviceHealth?.location_mode === 'denied');
      if (currentlyOff) {
        offStartedAtIso = new Date(opened).toISOString();
        continuousOffSeconds = Math.floor((last - opened) / 1000);
      }
      // Only a device observation can extend the interval. The UI clock is advisory.
      close(last);
    }
  }
  const totalOffSeconds = Math.floor(totalMs / 1000);
  const totalOffMinutes = Math.floor(totalOffSeconds / 60);
  return { offCount, totalOffSeconds, totalOffMinutes, continuousOffSeconds, currentlyOff,
    effectiveOffSeconds: totalOffSeconds, effectiveOffMinutes: totalOffMinutes,
    offStartedAtIso, hasOfflineEvents, hasMockGps, intervals };
}

export function evaluateGpsDiscipline({
  trackingPolicy,
  email = '',
  policy = DEFAULT_GPS_DISCIPLINE_POLICY,
  stats = {},
  isOnDuty = true,
  alreadyAutoPunchedOut = false
} = {}) {
  const normPolicy = normalizeGpsDisciplinePolicy(policy);
  const applicability = isGpsDisciplineApplicable({ trackingPolicy, email, policy: normPolicy });

  const totalOffSeconds = Math.max(0, Math.floor(Number(stats?.totalOffSeconds) || 0));
  const totalOffMinutes = Math.floor(totalOffSeconds / 60);
  const continuousOffSeconds = Math.max(0, Math.floor(Number(stats?.continuousOffSeconds) || 0));
  const effectiveOffSeconds = Math.max(totalOffSeconds, continuousOffSeconds);
  const effectiveOffMinutes = Math.floor(effectiveOffSeconds / 60);
  const offCount = Math.max(0, Math.floor(Number(stats?.offCount) || 0));
  const currentlyOff = Boolean(stats?.currentlyOff);
  const hasOfflineEvents = Boolean(stats?.hasOfflineEvents);
  const hasMockGps = Boolean(stats?.hasMockGps);
  const offStartedAtIso = stats?.offStartedAtIso || null;

  const autoOutSeconds = normPolicy.auto_punch_out_minutes * 60;
  const remainingSeconds = Math.max(0, autoOutSeconds - effectiveOffSeconds);
  const finalWindowSeconds = Math.max(60, (normPolicy.auto_punch_out_minutes - normPolicy.alert_4_minutes) * 60);
  const finalTimerSeconds = Math.min(remainingSeconds, finalWindowSeconds);

  if (alreadyAutoPunchedOut) {
    return {
      applicable: true,
      statusCode: 'AUTO_PUNCHED_OUT',
      stage: 5,
      stageLabel: 'AUTO_OUT',
      shouldAutoPunchOut: false,
      remainingSeconds: 0,
      finalTimerSeconds: 0,
      autoOutSeconds,
      totalOffSeconds,
      totalOffMinutes,
      continuousOffSeconds,
      effectiveOffSeconds,
      effectiveOffMinutes,
      offCount,
      currentlyOff: false,
      offStartedAtIso,
      hasOfflineEvents,
      hasMockGps,
      policy: normPolicy
    };
  }

  if (!applicability.applicable) {
    return {
      applicable: false,
      statusCode: applicability.reason === 'EXEMPT' ? 'EXEMPT' : applicability.reason === 'POLICY_DISABLED' ? 'DISABLED' : 'OFFICE',
      stage: 0,
      stageLabel: '',
      shouldAutoPunchOut: false,
      remainingSeconds: autoOutSeconds,
      finalTimerSeconds: finalWindowSeconds,
      autoOutSeconds,
      totalOffSeconds,
      totalOffMinutes,
      continuousOffSeconds,
      effectiveOffSeconds,
      effectiveOffMinutes,
      offCount,
      currentlyOff: false,
      offStartedAtIso: null,
      hasOfflineEvents,
      hasMockGps,
      policy: normPolicy
    };
  }

  const reachedAutoOut =
    isOnDuty &&
    normPolicy.auto_punch_out_enabled &&
    currentlyOff &&
    effectiveOffSeconds >= autoOutSeconds;

  let stage = 0;
  let stageLabel = '';
  let statusCode = 'VERIFIED';

  if (reachedAutoOut) {
    stage = 5;
    stageLabel = 'AUTO_OUT';
    statusCode = 'AUTO_PUNCHED_OUT';
  } else if (effectiveOffMinutes >= normPolicy.alert_4_minutes) {
    stage = 4;
    stageLabel = '4/4';
    statusCode = 'FINAL_TIMER';
  } else if (effectiveOffMinutes >= normPolicy.alert_3_minutes || offCount >= normPolicy.max_off_count) {
    stage = 3;
    stageLabel = '3/4';
    statusCode = 'APPROVAL_REQUIRED';
  } else if (effectiveOffMinutes >= normPolicy.alert_2_minutes) {
    stage = 2;
    stageLabel = '2/4';
    statusCode = 'WARNING';
  } else if (effectiveOffMinutes >= normPolicy.alert_1_minutes) {
    stage = 1;
    stageLabel = '1/4';
    statusCode = 'WARNING';
  }

  return {
    applicable: true,
    statusCode,
    stage,
    stageLabel,
    shouldAutoPunchOut: reachedAutoOut,
    remainingSeconds,
    finalTimerSeconds,
    autoOutSeconds,
    totalOffSeconds,
    totalOffMinutes,
    continuousOffSeconds,
    effectiveOffSeconds,
    effectiveOffMinutes,
    offCount,
    currentlyOff,
    offStartedAtIso,
    hasOfflineEvents,
    hasMockGps,
    policy: normPolicy
  };
}

// The estimated countdown is display-only. Stages, report totals and deductions
// always use the duration confirmed by the most recent device observation.
export function gpsCountdownSeconds(state, elapsedMs = 0) {
  const serverTime = state.serverNowMs + Math.max(0, elapsedMs);
  if (!state.currentlyOff || serverTime > state.validUntil) return null;
  const sinceObservation = Math.max(0, serverTime - (state.confirmedAt ?? state.serverNowMs));
  return Math.max(0, state.remainingSeconds - Math.floor(sinceObservation / 1000));
}

export function formatCountdownMMSS(totalSeconds) {
  const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function buildGpsDisciplineAlertCopy({
  stage,
  empName = 'Employee',
  department = 'General',
  offMinutes = 0,
  offCount = 1,
  remainingMinutes = 0,
  remainingSeconds,
  autoEnabled = true,
  timeIST = ''
} = {}) {
  const safeOff = Math.max(0, Math.round(Number(offMinutes) || 0));
  const safeCount = Math.max(1, Math.round(Number(offCount) || 1));
  const safeRem = Math.max(0, Math.round(Number(remainingMinutes) || 0));
  const remMMSS = formatCountdownMMSS(remainingSeconds ?? safeRem * 60);
  const timePart = timeIST ? ` ${timeIST} IST par` : '';

  if (!autoEnabled && stage >= 1 && stage <= 4) {
    return {
      employee: { title: `GPS Alert ${stage}/4 • ${safeOff}m OFF`,
        body: 'Location ON karein aur app ki permission check karein. Ye sirf reminder hai.',
        tag: `gps-discipline-stage-${stage}`, url: '/attendance/my_attendance' },
      manager: stage < 3 ? null : { title: `GPS Alert ${stage}/4 • ${empName}`,
        body: `${department} • GPS ${safeOff}m (${safeCount}x) OFF. Please review.`,
        tag: `gps-discipline-mgr-stage-${stage}`, url: '/attendance/team_report' }
    };
  }
  if (stage === 1) {
    return {
      employee: {
        title: `⚠️ Alert 1/4 — GPS Band Hai (${safeOff}m) • ${safeRem}m Bache`,
        body: `Aapki duty active hai aur GPS ${safeOff} min se band hai. Turant GPS ON karein, warna ${safeRem} min baad Auto Punch-Out ho jayega.`,
        url: '/attendance/my_attendance',
        tag: 'gps-discipline-stage-1'
      },
      manager: null
    };
  }

  if (stage === 2) {
    return {
      employee: {
        title: `⚠️ Alert 2/4 — GPS ${safeOff} Min Se Band • ${safeRem}m Bache`,
        body: `Aapka GPS aaj ${safeOff}m (${safeCount}x) band raha hai — ${remMMSS} bache hain. Kripya turant Location ON karein.`,
        url: '/attendance/my_attendance',
        tag: 'gps-discipline-stage-2'
      },
      manager: null
    };
  }

  if (stage === 3) {
    return {
      employee: {
        title: `🚨 Alert 3/4 (Last Alert) — ${safeRem}m Bache!`,
        body: `Aapka GPS ${safeOff}m (${safeCount}x) band raha hai. ${remMMSS} baad Auto Punch-Out ho jayega.`,
        url: '/attendance/my_attendance',
        tag: 'gps-discipline-stage-3'
      },
      manager: {
        title: `🚨 Field GPS Escalation (3/4): ${empName}`,
        body: `${empName} (${department}) ka phone GPS duty ke dauran ${safeOff}m (${safeCount}x) band hai. Auto Punch-Out se pehle ${safeRem}m bache hain.`,
        url: '/attendance/team_report',
        tag: 'gps-discipline-mgr-stage-3'
      }
    };
  }

  if (stage === 4) {
    return {
      employee: {
        title: `🔥 Alert 4/4 (FINAL ALERT) — ${remMMSS} Timer Shuru!`,
        body: `Sirf ${remMMSS} bache hain! Turant GPS ON karein, warna timer khatam hote hi system aapka Auto Punch-Out kar dega.`,
        url: '/attendance/my_attendance',
        tag: 'gps-discipline-stage-4'
      },
      manager: {
        title: `🔥 Final Warning (4/4): ${empName}`,
        body: `${empName} (${department}) ka GPS ${safeOff}m (${safeCount}x) band hai. ${remMMSS} me Auto Punch-Out trigger ho jayega.`,
        url: '/attendance/team_report',
        tag: 'gps-discipline-mgr-stage-4'
      }
    };
  }

  if (stage === 5) {
    return {
      employee: {
        title: `⛔ Auto Punch-Out Ho Gaya (GPS ${safeOff}m Band)`,
        body: `Duty ke dauran GPS ${safeOff}m (${safeCount}x) band rehne par${timePart} system ne aapka Auto Punch-Out kar diya hai. Genuine karan hone par Missing Punch / Regularization apply karein.`,
        url: '/attendance/regularization',
        tag: 'gps-discipline-stage-5'
      },
      manager: {
        title: `⛔ Auto Punch-Out: ${empName} (GPS OFF)`,
        body: `${empName} (${department}) ko duty ke dauran ${safeOff}m (${safeCount}x) GPS band rakhne par${timePart} Auto Punch-Out kar diya gaya hai.`,
        url: '/attendance/team_report',
        tag: 'gps-discipline-mgr-stage-5'
      }
    };
  }

  return { employee: null, manager: null };
}
