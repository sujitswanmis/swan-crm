'use server';

import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { createClient as createServerSupabase } from '@/utils/supabase/server';
import { haversineMeters, snapRouteSegmentsToRoad, stripNoisyGpsOutliers } from '@/utils/routeGeometryMatcher';
import { computeDutyGpsOffStats, dutyWindows as gpsDutyWindows, GPS_CONFIRMATION_MS } from '@/utils/gpsDisciplinePolicy';
import { getUserBranchAccess } from '@/utils/branchAccess';

function getAdminClient() {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const isUuid = (v) => Boolean(v && UUID_REGEX.test(String(v).trim()));
const scopeKey = (value) => String(value || '').trim().toLowerCase();

const NON_ACTIVE_STATUSES = new Set([
  'inactive', 'in_active', 'resigned', 'terminated', 'trash', 'draft', 'deleted', 'hold', 'suspended'
]);
function isActiveManagedEmployee(u) {
  if (!u?.user_id || !isUuid(u.user_id)) return false;
  if (u.is_approved !== true) return false;
  if (scopeKey(u.role) === 'customer') return false;
  const empSt = scopeKey(u.emp_status || u.module_access?.emp_status || u.status || 'active');
  if (NON_ACTIVE_STATUSES.has(empSt)) return false;
  if (u.status && NON_ACTIVE_STATUSES.has(scopeKey(u.status))) return false;
  if (u.module_access?.is_trash === true || u.module_access?.deleted === true) return false;
  return true;
}

const EXTENDED_LOC_COLS =
  'user_id, company, created_at, latitude, longitude, accuracy_meters, speed_kmh, battery_pct, is_charging, is_moving, is_mock_gps, is_offline_synced, recorded_at, network_type, signal_bars, signal_dbm, location_provider';
const LEGACY_LOC_COLS =
  'user_id, company, created_at, latitude, longitude, accuracy_meters, speed_kmh, battery_pct, is_charging, is_moving, is_mock_gps, is_offline_synced, recorded_at';

function isMissingColumnOrTable(err) {
  const code = String(err?.code || '');
  const msg = String(err?.message || '');
  return (
    code === '42703' ||
    code === '42P01' ||
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    /does not exist|could not find the/i.test(msg)
  );
}

function getTodayIST() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
}

function clampDateRange(rawStart, rawEnd) {
  const today = getTodayIST();
  const s = DATE_REGEX.test(String(rawStart || '').trim()) ? String(rawStart).trim() : today;
  const e = DATE_REGEX.test(String(rawEnd || '').trim()) ? String(rawEnd).trim() : s;
  let start = s <= e ? s : e;
  const end = s <= e ? e : s;
  const startMs = Date.parse(`${start}T00:00:00.000+05:30`);
  const endMs = Date.parse(`${end}T00:00:00.000+05:30`);
  if (Number.isFinite(startMs) && Number.isFinite(endMs) && (endMs - startMs) > 30 * 86400000) {
    start = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date(endMs - 30 * 86400000));
  }
  return { startDate: start, endDate: end };
}

async function fetchPaginated(buildQuery, pageSize = 1000, maxRows = 25000) {
  const rows = [];
  for (let from = 0; from < maxRows; from += pageSize) {
    const { data, error } = await buildQuery().range(from, from + pageSize - 1);
    if (error) return { data: rows.length > 0 ? rows : null, error };
    if (Array.isArray(data) && data.length > 0) rows.push(...data);
    if (!data || data.length < pageSize) return { data: rows, error: null };
  }
  const { data, error } = await buildQuery().range(maxRows, maxRows);
  if (error) return { error };
  if (data?.length) return { error: { message: 'Too many readings. Select a shorter date range.' } };
  return { data: rows, error: null };
}

function mergeIntervals(intervals) {
  if (!intervals.length) return [];
  const sorted = [...intervals].sort((a, b) => a.start - b.start);
  const out = [{ ...sorted[0] }];
  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i];
    const last = out[out.length - 1];
    if (cur.start <= last.end) {
      last.end = Math.max(last.end, cur.end);
    } else {
      out.push({ ...cur });
    }
  }
  return out;
}

function sumIntervalMins(intervals) {
  return Math.round(intervals.reduce((acc, it) => acc + Math.max(0, it.end - it.start), 0) / 60000);
}

function intervalMs(intervals) {
  return intervals.reduce((sum, it) => sum + it.end - it.start, 0);
}

// Upload delay alone says nothing about connectivity. Only connect consecutive
// network observations within the same confirmation window and duty session.
function networkIntervals(windows, pings, events, integrity, health) {
  const observations = [];
  const add = (time, offline) => observations.push({ time: Date.parse(time), offline });
  for (const p of pings) {
    if (['offline', 'wifi', 'mobile', 'ethernet', 'vpn'].includes(p.network_type)) {
      add(p.recorded_at, p.network_type === 'offline');
    }
  }
  for (const e of events) {
    if (['NET_OFFLINE', 'NET_WIFI', 'NET_ONLINE', 'NET_MOBILE'].includes(e.event_type)) {
      add(e.recorded_at, e.event_type === 'NET_OFFLINE');
    }
  }
  for (const e of integrity) {
    if (['OFFLINE', 'ONLINE'].includes(e.kind)) add(e.occurred_at, e.kind === 'OFFLINE');
  }
  if (health?.network_type === 'offline' || typeof health?.internet_validated === 'boolean') {
    add(health.last_checked_at, health.network_type === 'offline' || !health.internet_validated);
  }
  observations.sort((a, b) => a.time - b.time);
  const intervals = [];
  for (const w of windows) {
    let prev;
    for (const item of observations) {
      if (item.time < w.start || item.time > w.end) continue;
      if (prev?.offline && item.time > prev.time && item.time - prev.time <= GPS_CONFIRMATION_MS) {
        intervals.push({ start: prev.time, end: item.time });
      }
      prev = item;
    }
  }
  return mergeIntervals(intervals);
}

const GAP_MS = 3 * 60000;

// Input exclusions are merged and sorted. Never count an outage as a stop.
function uncovered(start, end, exclusions) {
  const pieces = [];
  for (const ex of exclusions) {
    if (ex.start >= end) break;
    if (ex.end <= start) continue;
    if (ex.start > start) pieces.push({ start, end: ex.start });
    start = Math.min(end, ex.end);
  }
  if (end > start) pieces.push({ start, end });
  return pieces;
}

function trackingCoverage(windows, fixes, gpsOff, dataOff) {
  const missing = [];
  for (const { start, end } of windows) {
    const times = fixes.filter(t => t >= start && t <= end);
    if (times.length < 2) {
      missing.push({ start, end });
      continue;
    }
    let cursor = start;
    for (const t of [...times, end]) {
      if (t - cursor >= GAP_MS) missing.push({ start: cursor, end: t });
      cursor = t;
    }
  }
  // Apply the threshold after subtracting confirmed outages as well.
  const explained = mergeIntervals([...gpsOff, ...dataOff]);
  const gaps = missing.flatMap(({ start, end }) => uncovered(start, end, explained))
    .filter(it => it.end - it.start >= GAP_MS);
  const duty = intervalMs(windows);
  const untracked = mergeIntervals([...missing, ...gpsOff]);
  const lost = intervalMs(untracked);
  return { gaps, untracked, coveragePct: duty > 0 ? Math.floor(100 * Math.max(0, duty - lost) / duty) : null };
}

// A health heartbeat or an offline batch cannot reset the live-fix clock.
// Use the same accuracy, company and upload constraints as attendance_tracking_facts.
function trackingSnapshot(activity, window, fixes, companies, now) {
  const inactive = activity !== 'ON_DUTY';
  const session = inactive || !window ? [] : fixes.filter(p => Date.parse(p.recorded_at) >= window.start);
  let lastLiveFixAt = null;
  let lastUploadAt = null;
  for (const p of session) {
    const uploaded = Date.parse(p.created_at);
    if (!(uploaded >= window.start && uploaded <= now) || !companies.has(scopeKey(p.company))) continue;
    if (!lastUploadAt || uploaded > Date.parse(lastUploadAt)) lastUploadAt = p.created_at;
    if (!p.is_offline_synced && p.accuracy_meters != null && Number(p.accuracy_meters) >= 0 &&
        Math.abs(uploaded - Date.parse(p.recorded_at)) <= GPS_CONFIRMATION_MS) lastLiveFixAt = p.recorded_at;
  }
  const elapsed = lastLiveFixAt ? now - Date.parse(lastLiveFixAt) : now - window?.start;
  const trackingStatus = inactive ? (activity === 'COMPLETED' ? 'Completed' : 'No Punch') :
    !window ? 'Unknown' : elapsed >= GAP_MS ? 'Missing' : elapsed > GPS_CONFIRMATION_MS ? 'Delayed' :
      lastLiveFixAt ? 'Live' : 'Waiting';
  const recentUpload = lastUploadAt && now - Date.parse(lastUploadAt) <= GPS_CONFIRMATION_MS;
  return { trackingStatus, lastLiveFixAt, lastUploadAt, recentUpload: Boolean(recentUpload),
    liveGapSeconds: inactive || !window ? null : Math.floor(elapsed / 1000) };
}

function warningHistory(integrity, logs, attendanceIds) {
  const history = [];
  const add = (group, stage, at, sent, failed) => {
    const result = sent > 0 ? (failed > 0 ? 'Partial' : 'Sent') : failed > 0 ? 'Failed' : 'Unconfirmed';
    history.push({ type: 'DISPATCH', group, stage, startTime: at, result,
      label: group + ' · Stage ' + stage, tone: failed > 0 ? 'warning' : 'muted' });
  };
  for (const e of integrity) {
    if (e.kind !== 'PUSH_RESULT') continue;
    const { recipient, sent, failed } = e.details || {};
    if (recipient === 'Employee') add('Tracking employee', e.stage, e.occurred_at, sent, failed);
    else if (recipient?.startsWith('Manager/')) add('Tracking team', e.stage, e.occurred_at, sent, failed);
  }
  for (const log of logs) {
    const match = /^gps_discipline:([^:]+):stage([1-5])(?:_auto_out)?$/.exec(log.event_key);
    if (!match || !attendanceIds.has(match[1])) continue;
    // GPS stage 3+ stores a single combined result for all recipients.
    add('GPS', Number(match[2]), log.dispatched_at, log.sent_count, log.failed_count);
  }
  const count = group => history.filter(e => e.group === group && ['Sent', 'Partial'].includes(e.result)).length;
  return { history, gpsDispatches: count('GPS'), employeeDispatches: count('Tracking employee'),
    teamDispatches: count('Tracking team'), failedDispatches: history.filter(e => ['Failed', 'Partial'].includes(e.result)).length };
}

function overlapMs(aStart, aEnd, bStart, bEnd) {
  return Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));
}

function computeStateIntervals(events, onType, offType, windows, clampEndMs) {
  const onSet = new Set(Array.isArray(onType) ? onType : [onType]);
  const offSet = new Set(Array.isArray(offType) ? offType : [offType]);
  const out = [];
  for (const w of windows) {
    let activeStart = null;
    for (const ev of events) {
      const t = Date.parse(ev.recorded_at);
      if (!Number.isFinite(t) || t < w.start - 3600000 || t > Math.min(w.end, clampEndMs)) continue;
      if (onSet.has(ev.event_type)) {
        if (activeStart == null) activeStart = Math.max(w.start, t);
      } else if (offSet.has(ev.event_type) && activeStart != null) {
        const end = Math.min(w.end, t);
        if (end > activeStart) out.push({ start: activeStart, end });
        activeStart = null;
      }
    }
    if (activeStart != null) {
      const end = Math.min(w.end, clampEndMs);
      if (end > activeStart) out.push({ start: activeStart, end });
    }
  }
  return mergeIntervals(out);
}

/**
 * Generates a full 360° Field Executive Compliance, Movement, Visit, ROI & Device Integrity Report.
 * Strictly authenticated + tenant/branch scoped. Zero APK upgrade required.
 */
export async function getFieldComplianceReport({
  company = 'ALL',
  branchCode = null,
  startDate = null,
  endDate = null
} = {}) {
  try {
    const authClient = await createServerSupabase();
    const { data: { user } } = await authClient.auth.getUser();
    if (!user) return { success: false, error: 'Unauthorized', rows: [] };

    const admin = getAdminClient();
    const range = clampDateRange(startDate, endDate);
    const startIso = `${range.startDate}T00:00:00.000+05:30`;
    const endIso = `${range.endDate}T23:59:59.999+05:30`;
    const nowMs = Date.now();

    const { data: callerRoleRows } = await admin
      .from('user_roles')
      .select('user_id, role, tenant_id, company, branch_code, branch_name, module_access')
      .eq('user_id', user.id)
      .limit(1);
    const caller = callerRoleRows?.[0] || null;
    if (!caller) return { success: false, error: 'Forbidden', rows: [] };
    const callerRoleLower = scopeKey(caller.role);
    const isMasterAdmin =
      caller.module_access?.is_master_admin === true ||
      ['master_admin', 'masteradmin'].includes(callerRoleLower);
    const canViewFleet = isMasterAdmin ||
      ['admin', 'super_admin', 'superadmin', 'hr', 'manager', 'hod'].includes(callerRoleLower) ||
      caller.module_access?.field_force?.is_manager === true;
    if (!canViewFleet) return { success: false, error: 'Forbidden: supervisory access required', rows: [] };

    // Only master administrators may choose a tenant. Never use a client filter as a grant.
    const tenantKey = scopeKey(isMasterAdmin ? company : caller.tenant_id || caller.company);
    const scopeAll = isMasterAdmin && (!tenantKey || tenantKey === 'all');
    if (!scopeAll && (!tenantKey || tenantKey === 'all')) {
      return { success: false, error: 'Missing tenant assignment', rows: [] };
    }
    const { resolveKnownTenant } = await import('@/app/actions/tenantBranches');
    const targetTenant = scopeAll ? null : await resolveKnownTenant(tenantKey);
    const tenantId = isUuid(tenantKey) ? tenantKey : scopeKey(targetTenant?.tenantId);
    const tenantCode = targetTenant?.tenantCode || null;
    const companyKeys = new Set([tenantKey, tenantCode, targetTenant?.companyName].map(scopeKey).filter(Boolean));
    const branchAccess = getUserBranchAccess(caller, tenantId);
    const allowedCodes = new Set([caller.branch_code, ...branchAccess.allowedBranchCodes].map(scopeKey).filter(Boolean));
    const allowedNames = new Set(branchAccess.allowedBranchNames.map(scopeKey).filter(Boolean));
    const requestedBranch = scopeKey(branchCode);

    const usersRes = await fetchPaginated(() => admin.from('user_roles')
      .select('user_id, tenant_id, emp_name, emp_code, emp_id, emp_mobile, email, role, company, company_name, branch_code, branch_name, module_access, tracking_policy, is_approved, emp_status, status').order('user_id'));
    if (usersRes.error) throw usersRes.error;
    const allUsers = Array.isArray(usersRes?.data) ? usersRes.data : [];
    const allowedUsers = allUsers.filter((u) => {
      if (!isActiveManagedEmployee(u)) return false;
      if (!scopeAll) {
        if (tenantId && u.tenant_id) {
          if (scopeKey(u.tenant_id) !== tenantId) return false;
        } else if (!companyKeys.has(scopeKey(u.company)) && !companyKeys.has(scopeKey(u.company_name))) {
          return false;
        }
      }
      const code = scopeKey(u.branch_code);
      const name = scopeKey(u.branch_name);
      if (requestedBranch && requestedBranch !== 'all' && requestedBranch !== code && requestedBranch !== name) return false;
      if (!isMasterAdmin && !branchAccess.isAllBranches) {
        // A shared company name alone does not grant access to another branch.
        return code && allowedCodes.size ? allowedCodes.has(code) : allowedNames.has(name);
      }
      return true;
    });

    const userMap = new Map(allowedUsers.map((u) => [u.user_id, u]));

    // Only fetch operational records for staff visible to this caller. Keep
    // batches small enough for PostgREST URLs and paginate dense GPS streams.
    const ids = [...userMap.keys()];
    const read = async (build, maxRows = 25000) => {
      const data = [];
      for (let i = 0; i < ids.length; i += 100) {
        const batch = ids.slice(i, i + 100);
        const result = await fetchPaginated(() => build(batch), 1000, maxRows);
        if (result.error) return result;
        data.push(...result.data);
      }
      return { data };
    };
    const cutoff = new Date(Math.min(nowMs, Date.parse(endIso))).toISOString();
    const during = (query, key) => query.gte(key, startIso).lte(key, cutoff).order(key);
    const locations = cols => read(batch => during(admin.from('employee_live_locations')
      .select(cols).in('user_id', batch), 'recorded_at').order('id'), 250000);
    const [attRes, pingsRes, summariesRes, tasksRes, subsRes, healthRes,
      eventsRes, integrityEventsRes, samplesRes, dispatchRes] = await Promise.all([
      read(batch => admin.from('attendance_records')
        .select('id, tenant_id, user_id, attendance_date, in_time, out_time, out_location, remarks, gps_duty_sessions')
        .in('user_id', batch).gte('attendance_date', range.startDate).lte('attendance_date', range.endDate).order('id')),
      locations(EXTENDED_LOC_COLS).then(res => res.error && isMissingColumnOrTable(res.error)
        ? locations(LEGACY_LOC_COLS) : res),
      read(batch => admin.from('daily_travel_summaries')
        .select('user_id, date, total_km, verified_physical_km, total_conveyance_amount, approval_status')
        .in('user_id', batch).gte('date', range.startDate).lte('date', range.endDate).order('date').order('user_id')),
      read(batch => during(admin.from('field_tasks')
        .select('id, assigned_to_user_id, status, scheduled_start_time, created_at, party_name, task_type, company, branch_code')
        .in('assigned_to_user_id', batch), 'created_at').order('id')),
      read(batch => during(admin.from('field_form_submissions')
        .select('id, field_user_id, task_id, party_name, connectivity_mode, is_geofence_verified, distance_from_party_meters, is_geofence_flagged, geofence_flag_reason, check_in_time, check_in_lat, check_in_lng, check_out_time, duration_minutes, pipeline_type, outcome_status, order_value, payment_collected, payment_mode, photo_watermark_urls, customer_signature_url, created_at, company, branch_code')
        .in('field_user_id', batch), 'created_at').order('id')),
      read(batch => admin.from('employee_device_health').select('*').in('user_id', batch).order('user_id')),
      read(batch => during(admin.from('employee_telemetry_events')
        .select('user_id, event_type, recorded_at, company').in('user_id', batch), 'recorded_at').order('id')),
      read(batch => during(admin.from('attendance_tracking_events')
        .select('user_id, tenant_id, attendance_id, kind, stage, occurred_at, details').in('user_id', batch)
        .in('kind', ['OFFLINE', 'ONLINE', 'PUSH_RESULT']), 'occurred_at').order('event_key')),
      read(batch => during(admin.from('attendance_gps_samples')
        .select('user_id, tenant_id, attendance_id, recorded_at, gps_enabled, location_mode')
        .in('user_id', batch), 'recorded_at').order('attendance_id')),
      read(batch => during(admin.from('notification_dispatch_logs')
        .select('user_id, event_key, dispatched_at, sent_count, failed_count')
        .in('user_id', batch).eq('module', 'attendance').like('event_key', 'gps_discipline:%'),
        'dispatched_at').order('event_key'))
    ]);
    for (const result of [attRes, pingsRes, summariesRes, tasksRes, subsRes, healthRes,
      eventsRes, integrityEventsRes, samplesRes, dispatchRes]) {
      if (result.error) throw result.error;
    }

    // Group operational datasets by user_id
    const groupBy = (list, keyFn) => {
      const m = new Map();
      for (const row of list || []) {
        const k = keyFn(row);
        if (!k || !userMap.has(k)) continue;
        if (!m.has(k)) m.set(k, []);
        m.get(k).push(row);
      }
      return m;
    };

    const attByUser = groupBy(attRes?.data, (r) => r.user_id);
    const pingsByUser = groupBy(pingsRes?.data, (r) => r.user_id);
    const sumByUser = groupBy(summariesRes?.data, (r) => r.user_id);
    const tasksByUser = groupBy(tasksRes?.data, (r) => r.assigned_to_user_id);
    const subsByUser = groupBy(subsRes?.data, (r) => r.field_user_id);
    const eventsByUser = groupBy(eventsRes?.data, (r) => r.user_id);
    const integrityEventsByUser = groupBy(integrityEventsRes?.data, (r) => r.user_id);

    const samplesByUser = groupBy(samplesRes.data, r => r.user_id);
    const dispatchByUser = groupBy(dispatchRes.data, r => r.user_id);
    const deviceCompanies = new Map();
    const healthByUser = new Map();
    for (const h of healthRes?.data || []) {
      if (!h?.user_id || !userMap.has(h.user_id)) continue;
      const owner = userMap.get(h.user_id);
      if (owner.tenant_id && h.tenant_id !== owner.tenant_id) continue;
      if (h.company) deviceCompanies.set(h.user_id, scopeKey(h.company));
      if (!(Date.parse(h.last_checked_at) <= Math.min(nowMs, Date.parse(endIso)))) continue;
      const prev = healthByUser.get(h.user_id);
      if (!prev || Date.parse(h.last_checked_at || 0) >= Date.parse(prev.last_checked_at || 0)) {
        healthByUser.set(h.user_id, h);
      }
    }

    // Include LIVE_TRACKING employees + anyone with actual field visits/tasks (exclude PUNCH_ONLY desk staff)
    const candidateIds = allowedUsers
      .filter((u) => {
        const policy = u.tracking_policy || u.module_access?.tracking_policy || '';
        const isLive = policy === 'LIVE_TRACKING';
        return (
          isLive ||
          subsByUser.has(u.user_id) ||
          tasksByUser.has(u.user_id)
        );
      })
      .map((u) => u.user_id);

    const rows = [];
    for (const uid of candidateIds) {
      const u = userMap.get(uid);
      const belongs = r => !u.tenant_id || r.tenant_id === u.tenant_id;
      const atts = (attByUser.get(uid) || []).filter(a => belongs(a) && Date.parse(a.in_time) <= nowMs)
        .sort((a, b) => Date.parse(a.in_time) - Date.parse(b.in_time));
      const attendanceIds = new Set(atts.map(a => String(a.id)));
      const inAttendance = r => belongs(r) && attendanceIds.has(String(r.attendance_id));
      const integrityEvs = (integrityEventsByUser.get(uid) || []).filter(inAttendance);
      const samples = (samplesByUser.get(uid) || []).filter(inAttendance);
      const warnings = warningHistory(integrityEvs, dispatchByUser.get(uid) || [], attendanceIds);
      const lastHealth = healthByUser.get(uid);
      const dutyWindows = [];
      const gpsOffIntervals = [];
      let gpsOffCount = 0, gpsOffSeconds = 0;
      const firstPunchIn = atts[0]?.in_time || null;
      const lastOut = atts.at(-1)?.out_time;
      const lastPunchOut = Date.parse(lastOut) <= nowMs ? lastOut : null;
      const onDuty = !lastPunchOut && atts.at(-1)?.attendance_date === getTodayIST();
      const activityState = !firstPunchIn ? 'NOT_PUNCHED_IN' : onDuty ? 'ON_DUTY' : 'COMPLETED';
      const deviceCompany = scopeKey(lastHealth?.company) || deviceCompanies.get(uid) || scopeKey(u.company);
      const telemetry = (eventsByUser.get(uid) || []).filter(e => scopeKey(e.company) === deviceCompany);
      const gpsEvents = telemetry.filter(e => ['GPS_OFF', 'GPS_ON', 'PERM_DENIED', 'PERM_ALL_TIME',
        'PERM_WHILE_USING', 'NET_OFFLINE'].includes(e.event_type));
      for (const a of atts) {
        const dayEnd = Date.parse(a.attendance_date + 'T23:59:59.999+05:30');
        const windows = gpsDutyWindows(a, Math.min(nowMs, dayEnd));
        const stats = computeDutyGpsOffStats({
          windows, nowMs, outTimeMs: a.out_time && Date.parse(a.out_time), deviceHealth: lastHealth,
          events: [...gpsEvents, ...samples.filter(sample => sample.attendance_id === a.id)
            .map(sample => ({ ...sample, event_type: 'SAMPLE' }))]
        });
        gpsOffCount += stats.offCount;
        gpsOffSeconds += stats.totalOffSeconds;
        gpsOffIntervals.push(...stats.intervals);
        for (const w of windows) {
          dutyWindows.push({ ...w, date: a.attendance_date, attendance: a });
        }
      }
      const dutyMins = Math.round(intervalMs(dutyWindows) / 60000);
      const inDuty = t => dutyWindows.some(w => t >= w.start && t <= w.end);
      const healthAt = Date.parse(lastHealth?.last_checked_at);
      const health = onDuty && healthAt >= dutyWindows.at(-1)?.start && inDuty(healthAt) && nowMs - healthAt <= GPS_CONFIRMATION_MS ? lastHealth : null;
      const evs = telemetry.filter(e => inDuty(Date.parse(e.recorded_at)));
      const rawPings = (pingsByUser.get(uid) || []).filter(p =>
        inDuty(Date.parse(p.recorded_at)) && !(Date.parse(p.created_at) > nowMs))
        .sort((a, b) => Date.parse(a.recorded_at) - Date.parse(b.recorded_at));
      const sums = sumByUser.get(uid) || [];
      const tasks = tasksByUser.get(uid) || [];
      const subs = (subsByUser.get(uid) || []).sort((a, b) => Date.parse(a.check_in_time || a.created_at || 0) - Date.parse(b.check_in_time || b.created_at || 0));

      const validPings = rawPings.filter(p => !p.is_mock_gps && p.latitude != null && p.longitude != null &&
        Math.abs(p.latitude) <= 90 && Math.abs(p.longitude) <= 180 &&
        (Math.abs(p.latitude) >= 0.01 || Math.abs(p.longitude) >= 0.01) &&
        (p.accuracy_meters == null || Number(p.accuracy_meters) <= 300));
      const fixTimes = validPings.map(p => Date.parse(p.recorded_at));
      const currentWindow = dutyWindows.at(-1)?.attendance === atts.at(-1) ? dutyWindows.at(-1) : null;
      const tracking = trackingSnapshot(activityState, currentWindow, validPings,
        new Set([scopeKey(u.company), deviceCompany].filter(Boolean)), nowMs);
      const dataOffIntervals = networkIntervals(dutyWindows, rawPings, evs, integrityEvs, lastHealth);
      const { gaps: unexplainedGapIntervals, coveragePct, untracked } = trackingCoverage(
        dutyWindows, [...new Set(fixTimes)], gpsOffIntervals, dataOffIntervals);
      const unconfirmedGapMins = sumIntervalMins(unexplainedGapIntervals);
      const stopsRaw = [];
      let distanceMeters = 0, movingMins = 0, stationaryMins = 0, topSpeedKmh = 0, overspeedCount = 0;
      let firstMoveMs = null, lastMoveMs = null, measured = false;
      // Match playback's tracked-only route. No travel is inferred across punches.
      const options = { trackedOnly: true, rejectUnsupportedDetours: true };
      for (const w of dutyWindows) {
        const points = validPings.filter((p, i) => fixTimes[i] >= w.start && fixTimes[i] <= w.end)
          .map(p => ({ lat: Number(p.latitude), lng: Number(p.longitude), time: p.recorded_at,
            speed: Number(p.speed_kmh || 0), accuracy_meters: p.accuracy_meters == null ? null : Number(p.accuracy_meters),
            location_provider: p.location_provider, isOffline: Boolean(p.is_offline_synced) }));
        if (points.length < 2) continue;
        const { out_time, out_location } = w.attendance;
        const coords = out_location?.match(/GPS\s*\(\s*([0-9.-]+)\s*,\s*([0-9.-]+)\s*\)/i);
        const shiftEnd = Date.parse(out_time) === w.end ? { time: out_time,
          ...(coords ? { lat: Number(coords[1]), lng: Number(coords[2]) } : {}) } : null;
        const cleaned = stripNoisyGpsOutliers(points, { ...options, shiftEnd });
        const route = await snapRouteSegmentsToRoad(cleaned, { ...options, precleaned: true });
        distanceMeters += route.trackedRoadMeters;
        for (const it of route.intervals) {
          const start = Date.parse(it.startTime), end = Date.parse(it.endTime);
          const mins = (end - start) / 60000;
          if (!(mins > 0) || !['travel', 'stoppage', 'low_movement'].includes(it.type)) continue;
          measured = true;
          if (it.type === 'travel') {
            firstMoveMs ??= start;
            lastMoveMs = end;
            movingMins += mins;
            const speed = it.distanceMeters * 0.06 / mins;
            topSpeedKmh = Math.max(topSpeedKmh, speed);
            if (speed > 70) overspeedCount++;
          } else {
            for (const piece of uncovered(start, end, untracked)) {
              const observedMins = (piece.end - piece.start) / 60000;
              stationaryMins += observedMins;
              if (observedMins >= 20) stopsRaw.push({ ...piece, lat: it.lat, lng: it.lng });
            }
          }
        }
      }
      let chargingPingMins = 0, weakSignalMins = 0, offlineBufferedPings = 0, mockGpsCount = 0;
      const wifiCountObj = { wifi: 0, mobile: 0, other: 0, barsSum: 0, barsCount: 0 };

      for (let i = 0; i < rawPings.length; i++) {
        const p = rawPings[i];
        const t = Date.parse(p.recorded_at);
        if (!Number.isFinite(t)) continue;
        if (p.is_mock_gps) mockGpsCount++;
        if (p.is_offline_synced || Date.parse(p.created_at) - t > GPS_CONFIRMATION_MS) offlineBufferedPings++;
        if (p.network_type === 'wifi') wifiCountObj.wifi++;
        else if (p.network_type === 'mobile') wifiCountObj.mobile++;
        else if (p.network_type) wifiCountObj.other++;
        if (p.signal_bars != null && Number(p.signal_bars) >= 0) {
          wifiCountObj.barsSum += Number(p.signal_bars);
          wifiCountObj.barsCount++;
        }
        if (i > 0) {
          const prev = rawPings[i - 1];
          const pt = Date.parse(prev.recorded_at);
          const dtMs = t - pt;
          if (Number.isFinite(dtMs) && dtMs > 0 && dtMs <= GPS_CONFIRMATION_MS && dutyWindows.some(w => pt >= w.start && t <= w.end)) {
            if (prev.is_charging) chargingPingMins += dtMs / 60000;
            if (prev.signal_bars != null && Number(prev.signal_bars) <= 1) weakSignalMins += dtMs / 60000;
          }
        }
      }

      // Unvisited long stops (>=20m without any check-in within 250m)
      const unvisitedLongStops = stopsRaw.filter((st) => {
        return !subs.some((s) => {
          const sTime = Date.parse(s.check_in_time || s.created_at || 0);
          if (sTime >= st.start - 5 * 60000 && sTime <= st.end + 5 * 60000) return true;
          if (s.check_in_lat != null && s.check_in_lng != null) {
            return haversineMeters(st.lat, st.lng, Number(s.check_in_lat), Number(s.check_in_lng)) <= 250;
          }
          return false;
        });
      });

      const dutyBetween = (from, to) => Math.round(dutyWindows.reduce((sum, w) =>
        sum + overlapMs(from, to, w.start, w.end), 0) / 60000);
      const idleAfterPunchMins = firstMoveMs ? dutyBetween(0, firstMoveMs) : 0;
      const idleBeforePunchOutMins = lastMoveMs ? dutyBetween(lastMoveMs, nowMs) : 0;
      const lastObservation = Math.max(fixTimes.at(-1) || 0, inDuty(healthAt) ? healthAt : 0,
        Date.parse(evs.at(-1)?.recorded_at) || 0);
      const stateClampEndMs = Math.min(nowMs, lastObservation);
      const powerSaverIntervals = computeStateIntervals(evs, 'POWER_SAVER_ON', 'POWER_SAVER_OFF', dutyWindows, stateClampEndMs);
      const chargingEventIntervals = computeStateIntervals(evs, 'CHARGING_ON', 'CHARGING_OFF', dutyWindows, stateClampEndMs);
      const dataOffSeconds = Math.floor(intervalMs(dataOffIntervals) / 1000);
      const gpsOffMins = Math.floor(gpsOffSeconds / 60);
      const powerSaverMins = sumIntervalMins(powerSaverIntervals);
      const dataOffMins = Math.floor(dataOffSeconds / 60);
      const chargingMins = chargingEventIntervals.length > 0 ? sumIntervalMins(chargingEventIntervals) : Math.round(chargingPingMins);
      const permDowngradeCount = evs.filter((e) => e.event_type === 'PERM_DENIED' || e.event_type === 'PERM_WHILE_USING').length;
      const mockEventsCount = evs.filter((e) => e.event_type === 'MOCK_GPS_DETECTED').length;
      const totalMockGps = Math.max(mockGpsCount, mockEventsCount);

      // Battery stats
      const battSamples = rawPings.map((p) => p.battery_pct).filter((b) => b != null && Number.isFinite(Number(b))).map(Number);
      const batteryStartPct = battSamples.length ? battSamples[0] : (health?.battery_pct ?? null);
      const batteryEndPct = battSamples.length ? battSamples[battSamples.length - 1] : (health?.battery_pct ?? null);
      const batteryMinPct = battSamples.length ? Math.min(...battSamples) : (health?.battery_pct ?? null);
      const batteryMaxPct = battSamples.length ? Math.max(...battSamples) : (health?.battery_pct ?? null);

      const netTotal = wifiCountObj.wifi + wifiCountObj.mobile + wifiCountObj.other;
      const wifiPct = netTotal > 0 ? Math.round((wifiCountObj.wifi * 100) / netTotal) : null;
      const mobilePct = netTotal > 0 ? Math.round((wifiCountObj.mobile * 100) / netTotal) : null;
      const avgSignalBars = wifiCountObj.barsCount > 0 ? Number((wifiCountObj.barsSum / wifiCountObj.barsCount).toFixed(1)) : null;

      // Visits, Tasks, Proof & Commercial ROI
      const tasksAssigned = tasks.length;
      const tasksCompleted = tasks.filter((t) => String(t.status || '').toUpperCase() === 'COMPLETED').length;
      const tasksPending = Math.max(0, tasksAssigned - tasksCompleted);
      const taskCompletionPct = tasksAssigned > 0 ? Math.round((tasksCompleted * 100) / tasksAssigned) : null;

      let physicalVisits = 0;
      let telephonicVisits = 0;
      let totalVisitMins = 0;
      let geofenceVerifiedCount = 0;
      let geofenceFlaggedCount = 0;
      let photosCount = 0;
      let signaturesCount = 0;
      let ordersCount = 0;
      let orderValue = 0;
      let paymentCollected = 0;
      let complaintsResolved = 0;
      let complaintsPending = 0;

      const visitDetails = subs.map((s) => {
        const mode = String(s.connectivity_mode || 'PHYSICAL_VISIT').toUpperCase();
        if (mode === 'PHYSICAL_VISIT') physicalVisits++;
        else telephonicVisits++;
        const dur = Math.max(0, Number(s.duration_minutes || 0));
        totalVisitMins += dur;
        if (s.is_geofence_verified) geofenceVerifiedCount++;
        if (s.is_geofence_flagged) geofenceFlaggedCount++;
        const pArr = Array.isArray(s.photo_watermark_urls) ? s.photo_watermark_urls : [];
        photosCount += pArr.length;
        if (s.customer_signature_url) signaturesCount++;
        const ov = Number(s.order_value || 0);
        const pc = Number(s.payment_collected || 0);
        if (ov > 0 || String(s.outcome_status || '').toUpperCase() === 'ORDER_PLACED') ordersCount++;
        orderValue += ov;
        paymentCollected += pc;
        if (String(s.pipeline_type || '').toUpperCase().includes('COMPLAINT')) {
          if (String(s.outcome_status || '').toUpperCase() === 'RESOLVED') complaintsResolved++;
          else complaintsPending++;
        }
        return {
          id: s.id,
          partyName: s.party_name || 'Unknown',
          mode,
          time: s.check_in_time || s.created_at,
          durationMins: dur,
          geofenceFlagged: Boolean(s.is_geofence_flagged),
          geofenceReason: s.geofence_flag_reason || null,
          distanceMeters: s.distance_from_party_meters != null ? Math.round(Number(s.distance_from_party_meters)) : null,
          outcome: s.outcome_status || null,
          orderValue: ov,
          paymentCollected: pc,
          paymentMode: s.payment_mode || null,
          photos: pArr.length,
          hasSignature: Boolean(s.customer_signature_url)
        };
      });

      const totalVisits = subs.length;
      const avgVisitMins = totalVisits > 0 ? Math.round(totalVisitMins / totalVisits) : 0;
      const distanceKm = measured ? Number((distanceMeters / 1000).toFixed(2)) : null;
      const conveyanceAmount = Number(sums.reduce((acc, s) => acc + Number(s.total_conveyance_amount || 0), 0).toFixed(2));
      const voucherStatus = sums.length === 0 ? '—' : sums.every((s) => s.approval_status === 'APPROVED') ? 'APPROVED' : sums.some((s) => s.approval_status === 'REJECTED') ? 'REJECTED' : 'PENDING';
      const kmPerVisit = measured && totalVisits > 0 ? Number((distanceKm / totalVisits).toFixed(1)) : null;
      const costPerVisit = totalVisits > 0 && conveyanceAmount > 0 ? Math.round(conveyanceAmount / totalVisits) : null;
      const valuePerKm = distanceKm > 0 ? Math.round(orderValue / distanceKm) : null;

      // Honest compliance score (0–100)
      let score = 100;
      if (gpsOffMins > 0) score -= Math.min(35, Math.round(gpsOffMins / 3));
      if (totalMockGps > 0) score -= Math.min(40, totalMockGps * 20);
      if (geofenceFlaggedCount > 0) score -= Math.min(30, geofenceFlaggedCount * 10);
      if (health?.battery_unrestricted === false) score -= 5;
      if (health?.location_mode && health.location_mode !== 'all_the_time') score -= 10;
      if (physicalVisits > 0 && photosCount === 0) score -= 5;
      score = Math.max(0, Math.min(100, score));

      const alertFlags = [];
      if (gpsOffMins >= 15) alertFlags.push(`GPS OFF ${gpsOffMins}m`);
      if (totalMockGps > 0) alertFlags.push(`Mock GPS ×${totalMockGps}`);
      if (geofenceFlaggedCount > 0) alertFlags.push(`Flagged Visit ×${geofenceFlaggedCount}`);
      if (dataOffMins >= 45) alertFlags.push(`Data OFF ${dataOffMins}m`);
      if (unconfirmedGapMins >= 45) alertFlags.push(`Gap ${unconfirmedGapMins}m`);
      if (tasksAssigned > 0 && dutyMins >= 120 && totalVisits === 0) alertFlags.push('0 Visits');
      if (health?.battery_unrestricted === false) alertFlags.push('Battery Restricted');
      if (health?.location_mode && health.location_mode !== 'all_the_time') alertFlags.push(`Perm: ${health.location_mode}`);

      const latestGpsEnabled = health?.gps_provider_enabled ?? null;
      const latestInternetOnline = health?.network_type === 'offline' ? false : health?.internet_validated ?? null;
      const unknownLive = onDuty && (latestGpsEnabled == null || (latestInternetOnline == null && !tracking.recentUpload));
      if (unknownLive) alertFlags.push('Device status unknown');
      if (latestGpsEnabled === false) alertFlags.push('GPS OFF at snapshot');
      if (tracking.trackingStatus === 'Missing') alertFlags.push('Live location missing');
      if (tracking.trackingStatus === 'Delayed') alertFlags.push('Live location delayed');
      if (latestInternetOnline === false) alertFlags.push('Offline at snapshot');
      if (firstPunchIn && !measured) alertFlags.push('Insufficient fixes');
      if (warnings.failedDispatches) alertFlags.push('Push failed or partial');
      const needsReview = (onDuty && tracking.trackingStatus !== 'Live') || alertFlags.length || gpsOffCount || dataOffSeconds || unexplainedGapIntervals.length ||
        warnings.history.length || !measured;
      const severe = totalMockGps > 0 || geofenceFlaggedCount > 0 || score < 65 ||
        (dutyMins >= 15 && coveragePct != null && coveragePct < 50);
      const status = !firstPunchIn ? 'IDLE' : severe ? 'ALERT' :
        needsReview || score < 85 ? 'WATCH' : 'GOOD';
      // Missing data is a reason to review the evidence, not an employee score.
      const finalScore = measured && coveragePct === 100 && !unknownLive && !(score === 100 && needsReview)
        ? score : null;

      // Build unified incident timeline for right-side drawer
      const incidents = [
        ...warnings.history,
        ...gpsOffIntervals.map((it) => ({
          type: 'GPS_OFF',
          label: 'GPS OFF or permission denied · confirmed',
          startTime: new Date(it.start).toISOString(),
          endTime: new Date(it.end).toISOString(),
          durationSeconds: Math.floor((it.end - it.start) / 1000),
          tone: 'critical'
        })),
        ...dataOffIntervals.map((it) => ({
          type: 'DATA_OFF',
          label: 'Internet OFF · confirmed',
          startTime: new Date(it.start).toISOString(),
          endTime: new Date(it.end).toISOString(),
          durationSeconds: Math.floor((it.end - it.start) / 1000),
          tone: 'warning'
        })),
        ...powerSaverIntervals.map((it) => ({
          type: 'POWER_SAVER',
          label: 'Power Saver ON',
          startTime: new Date(it.start).toISOString(),
          endTime: new Date(it.end).toISOString(),
          durationSeconds: Math.floor((it.end - it.start) / 1000),
          tone: 'warning'
        })),
        ...unexplainedGapIntervals.map((it) => ({
          type: 'UNCONFIRMED_GAP',
          label: 'Missing location · cause unknown',
          startTime: new Date(it.start).toISOString(),
          endTime: new Date(it.end).toISOString(),
          durationSeconds: Math.floor((it.end - it.start) / 1000),
          tone: 'muted'
        })),
        ...unvisitedLongStops.map((st) => ({
          type: 'UNVISITED_STOP',
          label: 'Unvisited Long Stop (No Check-In)',
          startTime: new Date(st.start).toISOString(),
          endTime: new Date(st.end).toISOString(),
          durationMins: Math.max(1, Math.round((st.end - st.start) / 60000)),
          tone: 'warning',
          lat: st.lat,
          lng: st.lng
        }))
      ].sort((a, b) => Date.parse(a.startTime) - Date.parse(b.startTime));

      rows.push({
        userId: uid,
        name: String(u.emp_name || u.email || 'Field Executive').trim(),
        empCode: u.emp_code || u.emp_id || null,
        phone: u.emp_mobile || '',
        role: u.role || 'employee',
        company: u.company || tenantCode || '',
        branchCode: u.branch_code || u.branch_name || '',
        // Pillar 1
        daysPresent: new Set(dutyWindows.map((w) => w.date)).size,
        dutyMins,
        firstPunchIn,
        lastPunchOut,
        idleAfterPunchMins,
        idleBeforePunchOutMins,
        // Pillar 2
        distanceKm,
        avgSpeedKmh: movingMins > 0 ? Math.round(distanceMeters * 0.06 / movingMins) : 0,
        topSpeedKmh: Math.round(topSpeedKmh),
        overspeedCount,
        movingMins: Math.round(movingMins),
        stationaryMins: Math.round(stationaryMins),
        unvisitedStopsCount: unvisitedLongStops.length,
        conveyanceAmount,
        voucherStatus,
        // Pillar 3
        tasksAssigned,
        tasksCompleted,
        tasksPending,
        taskCompletionPct,
        totalVisits,
        physicalVisits,
        telephonicVisits,
        totalVisitMins,
        avgVisitMins,
        geofenceVerifiedCount,
        geofenceFlaggedCount,
        photosCount,
        signaturesCount,
        kmPerVisit,
        costPerVisit,
        // Pillar 4
        ordersCount,
        orderValue: Number(orderValue.toFixed(2)),
        paymentCollected: Number(paymentCollected.toFixed(2)),
        complaintsResolved,
        complaintsPending,
        valuePerKm,
        // Pillar 5
        gpsOffMins,
        gpsOffCount,
        gpsOffSeconds,
        dataOffSeconds,
        coveragePct,
        ...tracking,
        warningCount: warnings.history.length,
        lastPingAt: validPings.at(-1)?.recorded_at || null,
        gpsDispatches: warnings.gpsDispatches,
        employeeDispatches: warnings.employeeDispatches,
        teamDispatches: warnings.teamDispatches,
        failedDispatches: warnings.failedDispatches,
        dataOffMins,
        dataOffCount: dataOffIntervals.length,
        offlineBufferedPings,
        unconfirmedGapMins,
        gapCount: unexplainedGapIntervals.length,
        latestGpsEnabled,
        latestInternetOnline,
        batteryStartPct,
        batteryMinPct,
        batteryMaxPct,
        batteryEndPct,
        chargingMins,
        powerSaverMins,
        wifiPct,
        mobilePct,
        avgSignalBars,
        weakSignalMins: Math.round(weakSignalMins),
        mockGpsCount: totalMockGps,
        permDowngradeCount,
        apkVersionCode: lastHealth?.app_version_code ?? null,
        platform: lastHealth?.platform || null,
        locationMode: health?.location_mode || 'unknown',
        batteryUnrestricted: health?.battery_unrestricted ?? null,
        gpsProviderEnabled: health?.gps_provider_enabled ?? null,
        latestNetworkType: health?.network_type || null,
        latestSignalBars: health?.signal_bars != null ? Number(health.signal_bars) : null,
        latestSignalDbm: health?.signal_dbm != null ? Number(health.signal_dbm) : null,
        latestInternetValidated: typeof health?.internet_validated === 'boolean' ? health.internet_validated : null,
        latestIsCharging: typeof health?.is_charging === 'boolean' ? health.is_charging : null,
        latestChargingType: health?.charging_type || null,
        latestPowerSaveMode: typeof health?.is_power_save_mode === 'boolean' ? health.is_power_save_mode : null,
        healthLastCheckedAt: lastHealth?.last_checked_at || null,
        // Verdict
        activityState,
        score: finalScore,
        status,
        alertFlags,
        // Drilldown
        incidents,
        visits: visitDetails
      });
    }

    const STATUS_RANK = { ALERT: 0, WATCH: 1, GOOD: 2, IDLE: 3 };
    rows.sort((a, b) =>
      (STATUS_RANK[a.status] ?? 9) - (STATUS_RANK[b.status] ?? 9) ||
      (a.score ?? 101) - (b.score ?? 101) ||
      b.alertFlags.length - a.alertFlags.length ||
      a.name.localeCompare(b.name)
    );

    const summary = {
      employees: rows.length,
      onDutyCount: rows.filter((r) => r.activityState === 'ON_DUTY').length,
      notPunchedInCount: rows.filter((r) => r.activityState === 'NOT_PUNCHED_IN').length,
      totalDutyMins: rows.reduce((s, r) => s + r.dutyMins, 0),
      measuredCount: rows.filter(r => r.distanceKm != null).length,
      totalDistanceKm: Number(rows.reduce((s, r) => s + r.distanceKm, 0).toFixed(2)),
      totalVisits: rows.reduce((s, r) => s + r.totalVisits, 0),
      totalOrderValue: Number(rows.reduce((s, r) => s + r.orderValue, 0).toFixed(2)),
      totalPaymentCollected: Number(rows.reduce((s, r) => s + r.paymentCollected, 0).toFixed(2)),
      totalGpsOffSeconds: rows.reduce((s, r) => s + r.gpsOffSeconds, 0),
      totalDataOffSeconds: rows.reduce((s, r) => s + r.dataOffSeconds, 0),
      totalGpsOffMins: Math.floor(rows.reduce((s, r) => s + r.gpsOffSeconds, 0) / 60),
      totalGpsOffCount: rows.reduce((s, r) => s + (r.gpsOffCount || 0), 0),
      totalDataOffMins: Math.floor(rows.reduce((s, r) => s + r.dataOffSeconds, 0) / 60),
      totalDataOffCount: rows.reduce((s, r) => s + (r.dataOffCount || 0), 0),
      totalUnconfirmedGapMins: rows.reduce((s, r) => s + r.unconfirmedGapMins, 0),
      totalGapCount: rows.reduce((s, r) => s + (r.gapCount || 0), 0),
      alertsCount: rows.filter((r) => r.status === 'WATCH' || r.status === 'ALERT').length,
      mockGpsAlerts: rows.reduce((s, r) => s + r.mockGpsCount, 0),
      geofenceFlagged: rows.reduce((s, r) => s + r.geofenceFlaggedCount, 0)
    };

    return {
      success: true,
      range,
      asOf: new Date(nowMs).toISOString(),
      summary,
      rows
    };
  } catch (err) {
    console.error('[getFieldComplianceReport] Error:', err);
    return { success: false, error: err?.message || 'Failed to build compliance report', rows: [] };
  }
}
