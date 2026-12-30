'use server';

import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { createClient as createServerSupabase } from '@/utils/supabase/server';
import { haversineMeters, stripNoisyGpsOutliers } from '@/utils/routeGeometryMatcher';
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
  'user_id, latitude, longitude, accuracy_meters, speed_kmh, battery_pct, is_charging, is_moving, is_mock_gps, is_offline_synced, recorded_at, network_type, signal_bars, signal_dbm, location_provider';
const LEGACY_LOC_COLS =
  'user_id, latitude, longitude, accuracy_meters, speed_kmh, battery_pct, is_charging, is_moving, is_mock_gps, is_offline_synced, recorded_at';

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
    if (!data || data.length < pageSize) break;
  }
  return { data: rows, error: null };
}

function mergeIntervals(intervals) {
  if (!intervals.length) return [];
  const sorted = [...intervals].sort((a, b) => a.start - b.start);
  const out = [{ ...sorted[0] }];
  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i];
    const last = out[out.length - 1];
    if (cur.start <= last.end + 5000) {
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

    // Parallel fetches (schema-resilient for newly added telemetry columns & events table)
    const [
      usersRes,
      attRes,
      pingsRes,
      summariesRes,
      tasksRes,
      subsRes,
      healthRes,
      eventsRes,
      integrityEventsRes
    ] = await Promise.all([
      admin
        .from('user_roles')
        .select('user_id, tenant_id, emp_name, emp_code, emp_mobile, email, role, company, company_name, branch_code, branch_name, module_access, tracking_policy, is_approved, emp_status, status')
        .limit(1000),
      admin
        .from('attendance_records')
        .select('user_id, attendance_date, in_time, out_time, total_working_minutes, status, in_location')
        .gte('attendance_date', range.startDate)
        .lte('attendance_date', range.endDate)
        .limit(5000),
      fetchPaginated(() =>
        admin
          .from('employee_live_locations')
          .select(EXTENDED_LOC_COLS)
          .gte('recorded_at', startIso)
          .lte('recorded_at', endIso)
          .order('recorded_at', { ascending: true })
      ).then((res) =>
        res?.error && isMissingColumnOrTable(res.error)
          ? fetchPaginated(() =>
              admin
                .from('employee_live_locations')
                .select(LEGACY_LOC_COLS)
                .gte('recorded_at', startIso)
                .lte('recorded_at', endIso)
                .order('recorded_at', { ascending: true })
            )
          : res
      ),
      admin
        .from('daily_travel_summaries')
        .select('user_id, date, total_km, verified_physical_km, total_conveyance_amount, approval_status')
        .gte('date', range.startDate)
        .lte('date', range.endDate)
        .limit(5000),
      admin
        .from('field_tasks')
        .select('id, assigned_to_user_id, status, scheduled_start_time, created_at, party_name, task_type, company, branch_code')
        .gte('created_at', startIso)
        .lte('created_at', endIso)
        .limit(5000),
      admin
        .from('field_form_submissions')
        .select('id, field_user_id, task_id, party_name, connectivity_mode, is_geofence_verified, distance_from_party_meters, is_geofence_flagged, geofence_flag_reason, check_in_time, check_in_lat, check_in_lng, check_out_time, duration_minutes, pipeline_type, outcome_status, order_value, payment_collected, payment_mode, photo_watermark_urls, customer_signature_url, created_at, company, branch_code')
        .gte('created_at', startIso)
        .lte('created_at', endIso)
        .limit(5000),
      admin
        .from('employee_device_health')
        .select('*')
        .limit(2000),
      admin
        .from('employee_telemetry_events')
        .select('user_id, event_type, prev_value, new_value, battery_pct, network_type, signal_bars, source, recorded_at, company')
        .gte('recorded_at', startIso)
        .lte('recorded_at', endIso)
        .order('recorded_at', { ascending: true })
        .limit(10000),
      admin
        .from('attendance_tracking_events')
        .select('user_id, kind, occurred_at')
        .in('kind', ['OFFLINE', 'ONLINE', 'GPS_OFF', 'GPS_ON', 'DEVICE_SILENT', 'LOCATION_MISSING', 'RECOVERED'])
        .gte('occurred_at', startIso)
        .lte('occurred_at', endIso)
        .order('occurred_at', { ascending: true })
        .limit(10000)
    ]);

    const eventsTableMissing = Boolean(eventsRes?.error && isMissingColumnOrTable(eventsRes.error));
    const integrityTableMissing = Boolean(integrityEventsRes?.error && isMissingColumnOrTable(integrityEventsRes.error));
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
    const eventsByUser = groupBy(eventsTableMissing ? [] : eventsRes?.data, (r) => r.user_id);
    const integrityEventsByUser = groupBy(integrityTableMissing ? [] : integrityEventsRes?.data, (r) => r.user_id);

    const healthByUser = new Map();
    for (const h of healthRes?.data || []) {
      if (!h?.user_id || !userMap.has(h.user_id)) continue;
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
      const atts = (attByUser.get(uid) || []).sort((a, b) => Date.parse(a.in_time || 0) - Date.parse(b.in_time || 0));
      const rawPings = (pingsByUser.get(uid) || []).sort((a, b) => Date.parse(a.recorded_at || 0) - Date.parse(b.recorded_at || 0));
      const sums = sumByUser.get(uid) || [];
      const tasks = tasksByUser.get(uid) || [];
      const subs = (subsByUser.get(uid) || []).sort((a, b) => Date.parse(a.check_in_time || a.created_at || 0) - Date.parse(b.check_in_time || b.created_at || 0));
      const evs = eventsByUser.get(uid) || [];
      const integrityEvs = integrityEventsByUser.get(uid) || [];
      const normalizedIntegrity = integrityEvs.map((e) => ({
        event_type: e.kind,
        recorded_at: e.occurred_at
      }));
      const health = healthByUser.get(uid) || null;

      // Duty windows from attendance_records
      const dutyWindows = [];
      let dutyMins = 0;
      let firstPunchIn = null;
      let lastPunchOut = null;
      for (const a of atts) {
        if (!a.in_time) continue;
        const ws = Date.parse(a.in_time);
        const we = a.out_time ? Date.parse(a.out_time) : Math.min(nowMs, Date.parse(`${a.attendance_date}T23:59:59.999+05:30`));
        if (!Number.isFinite(ws) || !Number.isFinite(we) || we <= ws) continue;
        dutyWindows.push({ start: ws, end: we, date: a.attendance_date });
        dutyMins += Math.round((we - ws) / 60000);
        if (!firstPunchIn || ws < Date.parse(firstPunchIn)) firstPunchIn = a.in_time;
        if (a.out_time && (!lastPunchOut || Date.parse(a.out_time) > Date.parse(lastPunchOut))) lastPunchOut = a.out_time;
      }

      // Clean pings (on-duty, non-mock, strict trackedOnly outlier/drift removal) for honest road km & speeds
      const validPings = rawPings.filter((p) => {
        if (p.is_mock_gps) return false;
        const lat = Number(p.latitude);
        const lng = Number(p.longitude);
        const acc = p.accuracy_meters == null ? 0 : Number(p.accuracy_meters);
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return false;
        if (Math.abs(lat) <= 0.01 && Math.abs(lng) <= 0.01) return false;
        if (acc > 300) return false;
        if (dutyWindows.length > 0) {
          const t = Date.parse(p.recorded_at);
          if (!Number.isFinite(t) || !dutyWindows.some((w) => t >= w.start && t <= w.end)) return false;
        }
        return true;
      });
      const crispPings = validPings.filter((p) => p.accuracy_meters == null || Number(p.accuracy_meters) <= 100);
      const sourcePings = crispPings.length > 0 ? crispPings : validPings;
      const normalizedForCleaner = sourcePings.map((p) => ({
        ...p,
        lat: Number(p.latitude),
        lng: Number(p.longitude),
        time: p.recorded_at,
        speed: p.speed_kmh != null ? Number(p.speed_kmh) : 0,
        accuracy_meters: p.accuracy_meters != null ? Number(p.accuracy_meters) : null,
        location_provider: p.location_provider,
        isOffline: Boolean(p.is_offline_synced)
      }));
      const cleanedPings = normalizedForCleaner.length >= 3
        ? stripNoisyGpsOutliers(normalizedForCleaner, { rejectUnsupportedDetours: true, trackedOnly: true })
        : normalizedForCleaner;

      // Travel metrics, speed, moving/stationary, idle before/after movement, stops
      let distanceMeters = 0;
      let speedSum = 0;
      let speedCount = 0;
      let topSpeedKmh = 0;
      let overspeedCount = 0;
      let movingMins = 0;
      let stationaryMins = 0;
      let firstMoveMs = null;
      let lastMoveMs = null;
      let chargingPingMins = 0;
      let weakSignalMins = 0;
      let offlineBufferedPings = 0;
      const offlineIntervals = [];
      const wifiCountObj = { wifi: 0, mobile: 0, other: 0, barsSum: 0, barsCount: 0 };
      const stopsRaw = [];
      let curStop = null;
      let mockGpsCount = 0;

      for (let i = 0; i < rawPings.length; i++) {
        const p = rawPings[i];
        const t = Date.parse(p.recorded_at);
        if (!Number.isFinite(t)) continue;
        if (p.is_mock_gps) mockGpsCount++;
        if (p.is_offline_synced) offlineBufferedPings++;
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
          if (Number.isFinite(dtMs) && dtMs > 0 && dtMs <= 10 * 60000) {
            if (prev.is_charging) chargingPingMins += dtMs / 60000;
            if (prev.signal_bars != null && Number(prev.signal_bars) <= 1) weakSignalMins += dtMs / 60000;
            if (prev.is_offline_synced && p.is_offline_synced) offlineIntervals.push({ start: pt, end: t });
          }
        }
      }

      for (let i = 0; i < cleanedPings.length; i++) {
        const p = cleanedPings[i];
        if (p.suspectJump) continue;
        const t = Date.parse(p.recorded_at);
        const spd = Number(p.speed_kmh || 0);
        if (spd > topSpeedKmh) topSpeedKmh = spd;
        if (spd > 70) overspeedCount++;
        if (spd > 2) {
          speedSum += spd;
          speedCount++;
          if (!firstMoveMs) firstMoveMs = t;
          lastMoveMs = t;
        }
        if (i > 0) {
          const prev = cleanedPings[i - 1];
          if (prev.suspectJump) {
            if (curStop) {
              if (curStop.end - curStop.start >= 20 * 60000) stopsRaw.push(curStop);
              curStop = null;
            }
            continue;
          }
          const pt = Date.parse(prev.recorded_at);
          const dtMs = t - pt;
          const dist = haversineMeters(Number(prev.latitude), Number(prev.longitude), Number(p.latitude), Number(p.longitude));
          const isBlindGap = dtMs <= 0 || dtMs > 8 * 60000 || dist > 1000 || (dist >= 30 && dtMs > 5 * 60000);
          if (!isBlindGap) {
            const segSpeedKmh = (dist / (dtMs / 1000)) * 3.6;
            const isStationary = dist < 28 && Math.max(Number(p.speed || 0), Number(prev.speed || 0)) < 3;
            if (!isStationary && segSpeedKmh <= 130) {
              distanceMeters += dist;
              movingMins += dtMs / 60000;
              if (dist >= 40) {
                if (!firstMoveMs) firstMoveMs = pt;
                lastMoveMs = t;
              }
              if (curStop) {
                if (curStop.end - curStop.start >= 20 * 60000) stopsRaw.push(curStop);
                curStop = null;
              }
            } else {
              stationaryMins += dtMs / 60000;
              if (!curStop) curStop = { start: pt, end: t, lat: Number(prev.latitude), lng: Number(prev.longitude) };
              else curStop.end = t;
            }
          } else if (curStop) {
            if (curStop.end - curStop.start >= 20 * 60000) stopsRaw.push(curStop);
            curStop = null;
          }
        }
      }
      if (curStop && curStop.end - curStop.start >= 20 * 60000) stopsRaw.push(curStop);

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

      // Idle after punch-in & before punch-out (today/range)
      let idleAfterPunchMins = 0;
      let idleBeforePunchOutMins = 0;
      if (dutyWindows.length > 0 && firstMoveMs) {
        idleAfterPunchMins = Math.max(0, Math.round((firstMoveMs - dutyWindows[0].start) / 60000));
        const lastW = dutyWindows[dutyWindows.length - 1];
        if (lastMoveMs && lastW.end > lastMoveMs) {
          idleBeforePunchOutMins = Math.max(0, Math.round((lastW.end - lastMoveMs) / 60000));
        }
      }

      // Clamp unclosed device-state intervals to last heartbeat (+2m grace) so phone silence shows as Gap, not fake GPS OFF
      const lastHealthMs = Date.parse(health?.last_checked_at || '');
      const stateClampEndMs = Number.isFinite(lastHealthMs) ? Math.min(nowMs, lastHealthMs + 120000) : nowMs;
      const combinedGpsEvents = [
        ...evs.filter((e) => e.event_type === 'GPS_OFF' || e.event_type === 'GPS_ON'),
        ...normalizedIntegrity.filter((e) => e.event_type === 'GPS_OFF' || e.event_type === 'GPS_ON')
      ].sort((a, b) => Date.parse(a.recorded_at || 0) - Date.parse(b.recorded_at || 0));
      const gpsOffIntervals = computeStateIntervals(combinedGpsEvents, 'GPS_OFF', 'GPS_ON', dutyWindows, stateClampEndMs);
      const powerSaverIntervals = computeStateIntervals(evs, 'POWER_SAVER_ON', 'POWER_SAVER_OFF', dutyWindows, stateClampEndMs);
      const chargingEventIntervals = computeStateIntervals(evs, 'CHARGING_ON', 'CHARGING_OFF', dutyWindows, stateClampEndMs);
      const integrityNetOffIntervals = computeStateIntervals(normalizedIntegrity, 'OFFLINE', 'ONLINE', dutyWindows, stateClampEndMs);
      const telemetryNetOffIntervals = computeStateIntervals(evs, 'NET_OFFLINE', ['NET_WIFI', 'NET_MOBILE', 'NET_ONLINE'], dutyWindows, stateClampEndMs);
      const dataOffIntervals = mergeIntervals([
        ...offlineIntervals,
        ...telemetryNetOffIntervals,
        ...integrityNetOffIntervals
      ]);

      const gpsOffMins = sumIntervalMins(gpsOffIntervals);
      const powerSaverMins = sumIntervalMins(powerSaverIntervals);
      const dataOffMins = sumIntervalMins(dataOffIntervals);
      const chargingMins = chargingEventIntervals.length > 0 ? sumIntervalMins(chargingEventIntervals) : Math.round(chargingPingMins);
      const permDowngradeCount = evs.filter((e) => e.event_type === 'PERM_DENIED' || e.event_type === 'PERM_WHILE_USING').length;
      const mockEventsCount = evs.filter((e) => e.event_type === 'MOCK_GPS_DETECTED').length;
      const totalMockGps = Math.max(mockGpsCount, mockEventsCount);

      // Honest Unconfirmed Gaps (>3m silence during duty NOT explained by GPS_OFF or offline buffer)
      const unexplainedGapIntervals = [];
      const explained = mergeIntervals([...gpsOffIntervals, ...dataOffIntervals]);
      for (const w of dutyWindows) {
        const wp = rawPings
          .map((p) => Date.parse(p.recorded_at))
          .filter((t) => Number.isFinite(t) && t >= w.start && t <= w.end);
        const anchors = [w.start, ...wp, w.end];
        for (let i = 1; i < anchors.length; i++) {
          const gs = anchors[i - 1];
          const ge = anchors[i];
          if (ge - gs <= 3 * 60000) continue;
          const coveredMs = explained.reduce((acc, ex) => acc + overlapMs(gs, ge, ex.start, ex.end), 0);
          if (ge - gs - coveredMs > 3 * 60000) {
            unexplainedGapIntervals.push({ start: gs, end: ge, unexplainedMs: ge - gs - coveredMs });
          }
        }
      }
      const unconfirmedGapMins = Math.round(
        unexplainedGapIntervals.reduce((acc, g) => acc + g.unexplainedMs, 0) / 60000
      );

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
      const distanceKm = Number((distanceMeters / 1000).toFixed(2));
      const conveyanceAmount = Number(sums.reduce((acc, s) => acc + Number(s.total_conveyance_amount || 0), 0).toFixed(2));
      const voucherStatus = sums.length === 0 ? '—' : sums.every((s) => s.approval_status === 'APPROVED') ? 'APPROVED' : sums.some((s) => s.approval_status === 'REJECTED') ? 'REJECTED' : 'PENDING';
      const kmPerVisit = totalVisits > 0 ? Number((distanceKm / totalVisits).toFixed(1)) : null;
      const costPerVisit = totalVisits > 0 && conveyanceAmount > 0 ? Math.round(conveyanceAmount / totalVisits) : null;
      const valuePerKm = distanceKm > 0 ? Math.round(orderValue / distanceKm) : null;

      // Honest compliance score (0–100)
      let score = 100;
      if (gpsOffMins > 0) score -= Math.min(35, Math.round(gpsOffMins / 3));
      if (dutyMins > 0 && unconfirmedGapMins > 15) score -= Math.min(20, Math.round((unconfirmedGapMins - 15) / 10));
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

      const activityState =
        dutyMins > 0 && !lastPunchOut
          ? 'ON_DUTY'
          : dutyMins > 0
            ? 'COMPLETED'
            : rawPings.length > 0 || totalVisits > 0
              ? 'ACTIVE_NO_PUNCH'
              : 'NOT_PUNCHED_IN';

      const finalScore = activityState === 'NOT_PUNCHED_IN' ? null : score;
      const status =
        activityState === 'NOT_PUNCHED_IN'
          ? (alertFlags.length > 0 ? 'WATCH' : 'IDLE')
          : finalScore >= 85 && totalMockGps === 0 && geofenceFlaggedCount === 0 && gpsOffMins < 15 && unconfirmedGapMins < 45
            ? 'GOOD'
            : finalScore >= 65 && totalMockGps === 0 && geofenceFlaggedCount === 0
              ? 'WATCH'
              : 'ALERT';

      // Build unified incident timeline for right-side drawer
      const incidents = [
        ...gpsOffIntervals.map((it) => ({
          type: 'GPS_OFF',
          label: 'GPS OFF (Exact)',
          startTime: new Date(it.start).toISOString(),
          endTime: new Date(it.end).toISOString(),
          durationMins: Math.max(1, Math.round((it.end - it.start) / 60000)),
          tone: 'critical'
        })),
        ...dataOffIntervals.map((it) => ({
          type: 'DATA_OFF',
          label: 'Internet OFF → ON',
          startTime: new Date(it.start).toISOString(),
          endTime: new Date(it.end).toISOString(),
          durationMins: Math.max(1, Math.round((it.end - it.start) / 60000)),
          tone: 'warning'
        })),
        ...powerSaverIntervals.map((it) => ({
          type: 'POWER_SAVER',
          label: 'Power Saver ON',
          startTime: new Date(it.start).toISOString(),
          endTime: new Date(it.end).toISOString(),
          durationMins: Math.max(1, Math.round((it.end - it.start) / 60000)),
          tone: 'warning'
        })),
        ...unexplainedGapIntervals.map((it) => ({
          type: 'UNCONFIRMED_GAP',
          label: 'Unconfirmed Gap (Phone Off / Dead Zone)',
          startTime: new Date(it.start).toISOString(),
          endTime: new Date(it.end).toISOString(),
          durationMins: Math.max(1, Math.round(it.unexplainedMs / 60000)),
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
        empCode: u.emp_code || null,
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
        avgSpeedKmh: speedCount > 0 ? Math.round(speedSum / speedCount) : 0,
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
        gpsOffCount: gpsOffIntervals.length,
        dataOffMins,
        dataOffCount: dataOffIntervals.length,
        offlineBufferedPings,
        unconfirmedGapMins,
        gapCount: unexplainedGapIntervals.length,
        latestGpsEnabled: typeof health?.gps_provider_enabled === 'boolean' ? health.gps_provider_enabled : null,
        latestInternetOnline: health
          ? (health.network_type === 'offline' || health.internet_validated === false ? false : (health.network_type ? true : null))
          : null,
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
        apkVersionCode: health?.app_version_code ?? null,
        platform: health?.platform || null,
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
        healthLastCheckedAt: health?.last_checked_at || null,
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
      onDutyCount: rows.filter((r) => r.activityState !== 'NOT_PUNCHED_IN').length,
      notPunchedInCount: rows.filter((r) => r.activityState === 'NOT_PUNCHED_IN').length,
      totalDutyMins: rows.reduce((s, r) => s + r.dutyMins, 0),
      totalDistanceKm: Number(rows.reduce((s, r) => s + r.distanceKm, 0).toFixed(2)),
      totalVisits: rows.reduce((s, r) => s + r.totalVisits, 0),
      totalOrderValue: Number(rows.reduce((s, r) => s + r.orderValue, 0).toFixed(2)),
      totalPaymentCollected: Number(rows.reduce((s, r) => s + r.paymentCollected, 0).toFixed(2)),
      totalGpsOffMins: rows.reduce((s, r) => s + r.gpsOffMins, 0),
      totalGpsOffCount: rows.reduce((s, r) => s + (r.gpsOffCount || 0), 0),
      totalDataOffMins: rows.reduce((s, r) => s + r.dataOffMins, 0),
      totalDataOffCount: rows.reduce((s, r) => s + (r.dataOffCount || 0), 0),
      totalUnconfirmedGapMins: rows.reduce((s, r) => s + r.unconfirmedGapMins, 0),
      totalGapCount: rows.reduce((s, r) => s + (r.gapCount || 0), 0),
      alertsCount: rows.filter((r) => r.alertFlags.length > 0 || r.status === 'ALERT').length,
      mockGpsAlerts: rows.reduce((s, r) => s + r.mockGpsCount, 0),
      geofenceFlagged: rows.reduce((s, r) => s + r.geofenceFlaggedCount, 0)
    };

    return {
      success: true,
      range,
      eventsTableMissing,
      summary,
      rows
    };
  } catch (err) {
    console.error('[getFieldComplianceReport] Error:', err);
    return { success: false, error: err?.message || 'Failed to build compliance report', rows: [] };
  }
}
