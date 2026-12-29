'use server';

import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { createClient as createServerSupabase } from '@/utils/supabase/server';
import { signFieldTelemetryToken, verifyFieldTelemetryToken } from '@/utils/fieldTelemetryToken';
import { haversineMeters, snapRouteSegmentsToRoad, stripNoisyGpsOutliers } from '@/utils/routeGeometryMatcher';
import { buildTrackingActivityTimeline, enrichTrackingActivityTimeline } from '@/components/FieldForce/trackingActivityTimeline';

function getAdminClient() {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v) => Boolean(v && UUID_REGEX.test(String(v).trim()));

function clampBoundedInt(val, min, max, fallback = null) {
  if (val == null || val === '') return fallback;
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

const EXTENDED_PING_SELECT = 'latitude, longitude, accuracy_meters, speed_kmh, battery_pct, is_charging, is_moving, is_offline_synced, recorded_at, network_type, signal_bars, signal_dbm, location_provider';
const LEGACY_PING_SELECT = 'latitude, longitude, accuracy_meters, speed_kmh, battery_pct, is_charging, is_moving, is_offline_synced, recorded_at';
const EXTENDED_RADAR_SELECT = 'user_id, latitude, longitude, accuracy_meters, speed_kmh, battery_pct, is_charging, is_moving, recorded_at, branch_code, company, network_type, signal_bars, signal_dbm, location_provider';
const LEGACY_RADAR_SELECT = 'user_id, latitude, longitude, accuracy_meters, speed_kmh, battery_pct, is_moving, recorded_at, branch_code, company';

function isMissingColumnError(err) {
  const code = String(err?.code || '');
  const msg = String(err?.message || '');
  return code === '42703' || code === 'PGRST204' || /column .* does not exist/i.test(msg) || /could not find the .* column/i.test(msg);
}

function normalizeNetworkType(val) {
  const clean = String(val || '').trim().toLowerCase();
  return ['wifi', 'mobile', 'ethernet', 'vpn', 'other', 'offline'].includes(clean) ? clean : null;
}

function normalizeChargingType(val) {
  const clean = String(val || '').trim().toLowerCase();
  return ['ac', 'usb', 'wireless', 'dock', 'none'].includes(clean) ? clean : null;
}

function isMissingTelemetryEventsError(err) {
  const code = String(err?.code || '');
  const msg = String(err?.message || '');
  return code === '42P01' || code === 'PGRST205' || /employee_telemetry_events/i.test(msg) && /does not exist|not found/i.test(msg);
}

async function logTelemetryStateChanges(admin, { previous = null, next = null, source = 'heartbeat' } = {}) {
  if (!admin || !next || !isUuid(next.user_id)) return;
  try {
    const prev = previous && typeof previous === 'object' ? previous : {};
    const events = [];
    const recordedAt = next.last_checked_at || new Date().toISOString();
    const base = {
      user_id: String(next.user_id).trim(),
      company: String(next.company || 'TNT00001').trim(),
      branch_code: next.branch_code || null,
      battery_pct: clampBoundedInt(next.battery_pct, 0, 100, null),
      network_type: normalizeNetworkType(next.network_type),
      signal_bars: clampBoundedInt(next.signal_bars, 0, 4, null),
      source: String(source || 'heartbeat').slice(0, 32),
      recorded_at: recordedAt
    };

    const push = (eventType, prevVal, newVal) => {
      events.push({
        ...base,
        event_type: eventType,
        prev_value: prevVal == null ? null : String(prevVal).slice(0, 80),
        new_value: newVal == null ? null : String(newVal).slice(0, 80)
      });
    };

    if (typeof next.gps_provider_enabled === 'boolean' && prev.gps_provider_enabled !== next.gps_provider_enabled) {
      push(next.gps_provider_enabled ? 'GPS_ON' : 'GPS_OFF', prev.gps_provider_enabled, next.gps_provider_enabled);
    }
    if (next.location_mode && prev.location_mode && prev.location_mode !== next.location_mode) {
      const m = String(next.location_mode);
      const evtType = m === 'denied' ? 'PERM_DENIED' : m === 'while_using' ? 'PERM_WHILE_USING' : m === 'all_the_time' ? 'PERM_ALL_TIME' : null;
      if (evtType) push(evtType, prev.location_mode, m);
    }
    const nextNet = normalizeNetworkType(next.network_type);
    const prevNet = normalizeNetworkType(prev.network_type);
    if (nextNet && prevNet !== nextNet) {
      const netEvt = nextNet === 'wifi' ? 'NET_WIFI' : nextNet === 'mobile' ? 'NET_MOBILE' : nextNet === 'ethernet' ? 'NET_ETHERNET' : nextNet === 'offline' ? 'NET_OFFLINE' : null;
      if (netEvt) push(netEvt, prevNet, nextNet);
    }
    if (typeof next.is_power_save_mode === 'boolean' && prev.is_power_save_mode !== next.is_power_save_mode) {
      push(next.is_power_save_mode ? 'POWER_SAVER_ON' : 'POWER_SAVER_OFF', prev.is_power_save_mode, next.is_power_save_mode);
    }
    if (typeof next.is_charging === 'boolean' && prev.is_charging !== next.is_charging) {
      push(next.is_charging ? 'CHARGING_ON' : 'CHARGING_OFF', prev.is_charging, next.is_charging);
    }
    const nextBatt = clampBoundedInt(next.battery_pct, 0, 100, null);
    const prevBatt = clampBoundedInt(prev.battery_pct, 0, 100, null);
    if (nextBatt != null && nextBatt <= 15 && (prevBatt == null || prevBatt > 15)) {
      push('BATTERY_LOW', prevBatt, nextBatt);
    }
    if (typeof next.service_running === 'boolean' && prev.service_running !== next.service_running && typeof prev.service_running === 'boolean') {
      push(next.service_running ? 'SERVICE_STARTED' : 'SERVICE_STOPPED', prev.service_running, next.service_running);
    }

    if (events.length === 0) return;
    // 15s same-user/same-event dedupe guard prevents duplicate rows from concurrent heartbeats
    const sinceIso = new Date(Math.max(0, Date.parse(recordedAt) - 15000)).toISOString();
    let dedupedEvents = events;
    try {
      const { data: recentRows } = await admin
        .from('employee_telemetry_events')
        .select('event_type, recorded_at')
        .eq('user_id', base.user_id)
        .gte('recorded_at', sinceIso)
        .limit(30);
      if (Array.isArray(recentRows) && recentRows.length > 0) {
        const recentTypes = new Set(recentRows.map((r) => r.event_type));
        dedupedEvents = events.filter((ev) => !recentTypes.has(ev.event_type));
      }
    } catch {
      // Non-blocking dedupe lookup
    }
    if (dedupedEvents.length === 0) return;
    const { error } = await admin.from('employee_telemetry_events').insert(dedupedEvents);
    if (error && !isMissingTelemetryEventsError(error)) {
      // Non-blocking audit log
    }
  } catch {
    // Must never affect live pings or heartbeats
  }
}

async function logMockGpsEventsFromPings(admin, formattedPings = []) {
  if (!admin || !Array.isArray(formattedPings) || formattedPings.length === 0) return;
  try {
    const mocks = formattedPings.filter((p) => p?.is_mock_gps === true && isUuid(p.user_id)).slice(0, 10);
    if (mocks.length === 0) return;
    const rows = mocks.map((p) => ({
      user_id: p.user_id,
      company: p.company || 'TNT00001',
      branch_code: p.branch_code || null,
      event_type: 'MOCK_GPS_DETECTED',
      prev_value: null,
      new_value: `${p.latitude},${p.longitude}`,
      battery_pct: clampBoundedInt(p.battery_pct, 0, 100, null),
      network_type: normalizeNetworkType(p.network_type),
      signal_bars: clampBoundedInt(p.signal_bars, 0, 4, null),
      source: 'ping',
      recorded_at: p.recorded_at || new Date().toISOString()
    }));
    const { error } = await admin.from('employee_telemetry_events').insert(rows);
    if (error && !isMissingTelemetryEventsError(error)) {
      // Non-blocking audit log
    }
  } catch {
    // Must never affect ping ingestion
  }
}

function normalizeSignalDbm(val) {
  if (val == null || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) && n >= -150 && n <= 0 ? Math.round(n) : null;
}

/**
 * Fetches all rows across Supabase PostgREST's 1,000-row per-request limit using `.range()`.
 * Preserves full-day GPS routes even when stationary heartbeats exceed 1,000 pings/day.
 */
async function fetchPaginatedQuery(buildQuery, { pageSize = 1000, maxRows = 15000 } = {}) {
  const allRows = [];
  for (let from = 0; from < maxRows; from += pageSize) {
    const { data, error } = await buildQuery().range(from, from + pageSize - 1);
    if (error) {
      return { data: allRows.length > 0 ? allRows : null, error };
    }
    if (Array.isArray(data) && data.length > 0) {
      allRows.push(...data);
    }
    if (!data || data.length < pageSize) break;
  }
  return { data: allRows, error: null };
}

/**
 * Record a batch of live GPS pings (from live tracking or offline delta sync)
 */
export async function recordLocationPingBatch(pings) {
  if (!Array.isArray(pings) || pings.length === 0) return { success: true, count: 0 };
  const supabase = getAdminClient();

  try {
    const formatted = pings
      .filter(p => {
        if (!p || !isUuid(p.user_id)) return false;
        const lat = Number(p.latitude);
        const lng = Number(p.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || (Math.abs(lat) < 0.01 && Math.abs(lng) < 0.01)) return false;
        if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
        // Drop desktop IP / coarse cell-tower fixes (>300m accuracy) so routes stay road-accurate
        const rawAcc = p.accuracy_meters != null ? Number(p.accuracy_meters) : (p.accuracy != null ? Number(p.accuracy) : null);
        if (rawAcc != null && Number.isFinite(rawAcc) && rawAcc > 300) return false;
        return true;
      })
      .map(p => {
        const rawHeading = p.heading != null ? Number(p.heading) : null;
        const safeHeading = (rawHeading != null && Number.isFinite(rawHeading) && rawHeading >= 0)
          ? Math.min(Math.round(rawHeading), 360)
          : null;
        return {
          user_id: String(p.user_id).trim(),
          company: p.company || 'TNT00001',
          branch_code: p.branch_code || null,
          latitude: Number(Number(p.latitude).toFixed(7)),
          longitude: Number(Number(p.longitude).toFixed(7)),
          accuracy_meters: clampBoundedInt(p.accuracy_meters ?? p.accuracy, 0, 9999, null),
          speed_kmh: clampBoundedInt(p.speed_kmh ?? p.speed, 0, 999, 0),
          heading: safeHeading,
          battery_pct: clampBoundedInt(p.battery_pct ?? p.battery_level, 0, 100, null),
          is_charging: Boolean(p.is_charging),
          is_moving: Boolean(p.is_moving),
          is_mock_gps: Boolean(p.is_mock_gps),
          is_offline_synced: Boolean(p.is_offline_synced),
          network_type: normalizeNetworkType(p.network_type ?? p.networkType),
          signal_bars: clampBoundedInt(p.signal_bars ?? p.signalBars, 0, 4, null),
          signal_dbm: normalizeSignalDbm(p.signal_dbm ?? p.signalDbm),
          location_provider: typeof (p.location_provider ?? p.locationProvider) === 'string'
            ? String(p.location_provider ?? p.locationProvider).trim().toLowerCase().slice(0, 32)
            : null,
          recorded_at: p.recorded_at || new Date().toISOString()
        };
      });

    if (formatted.length === 0) {
      return { success: true, count: 0, skippedLowAccuracy: pings.length };
    }

    let { error } = await supabase
      .from('employee_live_locations')
      .insert(formatted);

    if (error && isMissingColumnError(error)) {
      const legacyFormatted = formatted.map(({ network_type: _nt, signal_bars: _sb, signal_dbm: _sd, location_provider: _lp, ...rest }) => rest);
      const retry = await supabase.from('employee_live_locations').insert(legacyFormatted);
      error = retry.error;
    }

    if (error) {
      console.error('Error inserting location pings batch:', error);
      return { success: false, error: error.message };
    }

    void logMockGpsEventsFromPings(supabase, formatted);
    return { success: true, count: formatted.length };
  } catch (err) {
    console.error('Exception in recordLocationPingBatch:', err);
    return { success: false, error: err.message };
  }
}

// In-memory cache & in-flight deduplication for reverse geocoding
const locationNameCache = new Map();
const fullLocationNameCache = new Map();
const inFlightLocationLookups = new Map();

/**
 * Resolves coordinates to human-readable address / landmark name (OpenStreetMap Nominatim with caching)
 */
export async function resolveLocationName(lat, lng, { fullAddress = false } = {}) {
  if (lat == null || lng == null || isNaN(lat) || isNaN(lng)) return null;
  const numLat = Number(lat);
  const numLng = Number(lng);
  if (numLat === 0 && numLng === 0) return null;

  const key = `${numLat.toFixed(4)},${numLng.toFixed(4)}`;
  const cache = fullAddress ? fullLocationNameCache : locationNameCache;
  const lookupKey = fullAddress ? `full:${key}` : key;
  if (cache.has(key)) return cache.get(key);
  if (inFlightLocationLookups.has(lookupKey)) return inFlightLocationLookups.get(lookupKey);

  const lookupPromise = (async () => {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2200);
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=json&lat=${numLat.toFixed(6)}&lon=${numLng.toFixed(6)}&zoom=16&addressdetails=1`,
        {
          headers: { 'User-Agent': 'SPC-CRM-LiveTracking/2.5' },
          signal: controller.signal
        }
      );
      clearTimeout(timer);

      if (res.ok) {
        const json = await res.json();
        const a = json.address || {};
        const primary = a.road || a.neighbourhood || a.industrial || a.commercial || a.suburb;
        const secondary = [a.village, a.town || a.city || a.state_district].find(
          (v) => v && v !== primary
        );
        const parts = [primary, secondary].filter(Boolean);

        let name = parts.slice(0, 2).join(', ');
        if (!name && json.display_name) {
          name = json.display_name.split(',').slice(0, 3).join(', ').trim();
        }
        const fullName = typeof json.display_name === 'string' && json.display_name.trim() ||
          [...new Set([primary, a.village, a.town || a.city, a.state_district, a.state, a.postcode, a.country].filter(Boolean))].join(', ');
        const finalName = (fullAddress ? fullName || name : name) || `Location (${numLat.toFixed(4)}, ${numLng.toFixed(4)})`;
        if (cache.size >= 500) {
          const oldest = cache.keys().next().value;
          if (oldest !== undefined) cache.delete(oldest);
        }
        cache.set(key, finalName);
        if (!fullAddress && fullName) {
          if (fullLocationNameCache.size >= 500) fullLocationNameCache.delete(fullLocationNameCache.keys().next().value);
          fullLocationNameCache.set(key, fullName);
        }
        return finalName;
      }
    } catch (_) {}

    // Return fallback coordinate string without permanently poisoning cache on transient Nominatim throttling
    return `Location (${numLat.toFixed(4)}, ${numLng.toFixed(4)})`;
  })();

  inFlightLocationLookups.set(lookupKey, lookupPromise);
  try {
    return await lookupPromise;
  } finally {
    inFlightLocationLookups.delete(lookupKey);
  }
}

async function loadTrackingActivityTasks(supabase, visits, userId) {
  const ids = [...new Set((visits || []).map(visit => visit.task_id).filter(isUuid))];
  if (!ids.length) return [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  const tasks = [];
  let cursor = 0;
  async function worker() {
    while (cursor < ids.length && !controller.signal.aborted) {
      const batch = ids.slice(cursor, cursor += 100);
      try {
        const { data, error } = await supabase.from('field_tasks')
          .select('id, task_code, party_name, party_address, party_lat, party_lng')
          .in('id', batch).eq('assigned_to_user_id', userId).abortSignal(controller.signal);
        if (!error && Array.isArray(data)) tasks.push(...data);
      } catch { /* Secondary metadata must never prevent a GPS route from loading. */ }
    }
  }
  try { await Promise.all(Array.from({ length: Math.min(2, Math.ceil(ids.length / 100)) }, worker)); }
  finally { clearTimeout(timer); }
  return tasks;
}

function pushStoppageIfValid(currentStoppage, timeline) {
  if (!currentStoppage) return;
  const stoppageDurationMins = Math.round(
    (new Date(currentStoppage.endTime) - new Date(currentStoppage.startTime)) / 60000
  );
  // Require continuous stationary heartbeats (count >= 2) or <=30m gap so isolated 2.5h silence jumps never fake stoppages
  if (stoppageDurationMins >= 5 && (currentStoppage.count >= 2 || currentStoppage.maxGapSec <= 1800)) {
    timeline.push({
      type: 'stoppage',
      durationMins: stoppageDurationMins,
      startTime: currentStoppage.startTime,
      endTime: currentStoppage.endTime,
      lat: currentStoppage.lat,
      lng: currentStoppage.lng,
      locationName: null
    });
  }
}

/**
 * Single Employee 360° Route & Playback Data (Aapke Screenshot 1 Jaisa)
 * Fetches all breadcrumbs, detects stoppages, and matches client visits
 */
export async function getEmployee360Route(userId, dateStr, { rejectUnsupportedDetours = false, includeActivityDetails = false } = {}) {
  if (!isUuid(userId) || !dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr).trim())) return null;
  const trackedOnly = rejectUnsupportedDetours === true && includeActivityDetails === true;
  userId = String(userId).trim();
  dateStr = String(dateStr).trim();
  const supabase = getAdminClient();

  const attendanceColumns = 'id, user_id, email, in_time, out_time, in_location, out_location, in_method, shift_name, status'
    + (trackedOnly ? ', remarks' : '');
  try {
    const startOfDay = `${dateStr}T00:00:00.000+05:30`;
    const endOfDay = `${dateStr}T23:59:59.999+05:30`;

    // 1-3b. Fetch ALL GPS breadcrumbs (paginated past PostgREST 1000-row cap), visits, attendance & session concurrently
    const [
      { data: rawPings, error: pingsErr },
      { data: visits },
      { data: attData },
      { data: userSess }
    ] = await Promise.all([
      fetchPaginatedQuery(() =>
        supabase
          .from('employee_live_locations')
          .select(EXTENDED_PING_SELECT)
          .eq('user_id', userId)
          .gte('recorded_at', startOfDay)
          .lte('recorded_at', endOfDay)
          .order('recorded_at', { ascending: true })
      ).then((res) => (res?.error && isMissingColumnError(res.error)
        ? fetchPaginatedQuery(() =>
            supabase
              .from('employee_live_locations')
              .select(LEGACY_PING_SELECT)
              .eq('user_id', userId)
              .gte('recorded_at', startOfDay)
              .lte('recorded_at', endOfDay)
              .order('recorded_at', { ascending: true })
          )
        : res)),
      supabase
        .from('field_form_submissions')
        .select('*')
        .eq('field_user_id', userId)
        .gte('created_at', startOfDay)
        .lte('created_at', endOfDay)
        .order('created_at', { ascending: true }),
      supabase
        .from('attendance_records')
        .select(attendanceColumns)
        .eq('attendance_date', dateStr)
        .or(`user_id.eq.${userId},id.eq.${userId}`)
        .maybeSingle(),
      supabase
        .from('user_sessions')
        .select('device, last_active, is_active')
        .eq('user_id', userId)
        .eq('is_active', true)
        .order('last_active', { ascending: false })
        .limit(5)
    ]);

    if (pingsErr) {
      console.error('Error fetching employee 360 route pings:', pingsErr);
      return null;
    }
    const activityTasks = includeActivityDetails ? loadTrackingActivityTasks(supabase, visits, userId) : null;

    const pings = rawPings || [];
    let attRecord = attData || null;

    if (!attRecord) {
      // Resolve user's email if userId is from user_roles
      const { data: uRole } = await supabase
        .from('user_roles')
        .select('email')
        .or(`id.eq.${userId},user_id.eq.${userId}`)
        .maybeSingle();
      if (uRole?.email) {
        const { data: attByEmail } = await supabase
          .from('attendance_records')
          .select(attendanceColumns)
          .eq('attendance_date', dateStr)
          .ilike('email', uRole.email)
          .maybeSingle();
        if (attByEmail) attRecord = attByEmail;
      }
    }

    // 4. Stoppage & Route Analysis Algorithm:
    // Calculates total distance and identifies stoppages (speed < 3 km/h for > 5 mins)
    let totalMeters = 0;
    const timeline = [];
    const polyline = [];
    const geoJobs = [];
    let currentStoppage = null;

    // Parse multi-punch sessions from remarks (e.g. [P1 IN: 01:58 am] [P1 OUT: 01:59 am] ... [P3 IN: 11:53 am] [P3 OUT: 07:27 pm])
    // so accidental micro-punches & off-duty intervals between separate punches are never misreported as GPS signal gaps.
    const multiPunchSessions = [];
    if (attRecord?.remarks && typeof attRecord.remarks === 'string') {
      const tokenRegex = /\[P(\d+)\s+(IN|OUT):\s*(\d{1,2}):(\d{2})\s*(am|pm)/gi;
      const byIdx = new Map();
      let m;
      while ((m = tokenRegex.exec(attRecord.remarks)) !== null) {
        const idx = Number(m[1]);
        const kind = m[2].toUpperCase();
        let hr = Number(m[3]);
        const mn = Number(m[4]);
        const ampm = m[5].toLowerCase();
        if (ampm === 'pm' && hr < 12) hr += 12;
        if (ampm === 'am' && hr === 12) hr = 0;
        const tsMs = Date.parse(`${dateStr}T${String(hr).padStart(2, '0')}:${String(mn).padStart(2, '0')}:00+05:30`);
        if (!Number.isFinite(tsMs)) continue;
        const entry = byIdx.get(idx) || { idx, inMs: null, outMs: null };
        if (kind === 'IN') entry.inMs = tsMs;
        else entry.outMs = tsMs;
        byIdx.set(idx, entry);
      }
      for (const s of [...byIdx.values()].sort((a, b) => a.idx - b.idx)) {
        if (s.inMs != null) multiPunchSessions.push(s);
      }
    }

    // Skip leading accidental micro-punches (<= 5 mins followed by >= 30 mins off-duty gap) when a real duty session follows
    let effectiveStartSession = null;
    if (multiPunchSessions.length >= 2) {
      let startIdx = 0;
      while (startIdx < multiPunchSessions.length - 1) {
        const cur = multiPunchSessions[startIdx];
        const nxt = multiPunchSessions[startIdx + 1];
        const durMin = cur.outMs != null ? (cur.outMs - cur.inMs) / 60000 : Infinity;
        const nextHasRealShift = multiPunchSessions.slice(startIdx + 1).some((s, j, arr) => {
          const gapFromPrevMin = ((s.inMs || 0) - (cur.outMs || cur.inMs)) / 60000;
          const sDurMin = s.outMs != null ? (s.outMs - s.inMs) / 60000 : 60;
          return gapFromPrevMin >= 30 && (sDurMin > 5 || j === arr.length - 1);
        });
        if (durMin <= 5 && nextHasRealShift) {
          startIdx++;
        } else {
          break;
        }
      }
      if (startIdx > 0) {
        effectiveStartSession = multiPunchSessions[startIdx];
      }
    }
    const activeMultiSessions = effectiveStartSession
      ? multiPunchSessions.filter((s) => s.idx >= effectiveStartSession.idx)
      : multiPunchSessions;

    const effectiveInTimeIso = (() => {
      if (!effectiveStartSession) return attRecord?.in_time || null;
      const nearPing = pings.find((p) => {
        const pt = p?.recorded_at ? Date.parse(p.recorded_at) : NaN;
        return Number.isFinite(pt) && Math.abs(pt - effectiveStartSession.inMs) <= 120000;
      });
      return nearPing?.recorded_at || new Date(effectiveStartSession.inMs).toISOString();
    })();

    // Parse Punch-In coordinates from attendance (geocode deferred into parallel batch)
    let punchInPoint = null;
    let punchOutPoint = null;
    if (attRecord?.in_location || effectiveStartSession || (trackedOnly && effectiveInTimeIso)) {
      const nearStartPing = effectiveStartSession
        ? pings.find((p) => {
            const pt = p?.recorded_at ? Date.parse(p.recorded_at) : NaN;
            return Number.isFinite(pt) && Math.abs(pt - effectiveStartSession.inMs) <= 120000;
          })
        : null;
      const matchIn = !nearStartPing && attRecord?.in_location
        ? attRecord.in_location.match(/GPS\s*\(\s*([0-9.-]+)\s*,\s*([0-9.-]+)\s*\)/i)
        : null;
      const pLat = nearStartPing ? Number(nearStartPing.latitude) : (matchIn ? parseFloat(matchIn[1]) : NaN);
      const pLng = nearStartPing ? Number(nearStartPing.longitude) : (matchIn ? parseFloat(matchIn[2]) : NaN);

      if (!isNaN(pLat) && !isNaN(pLng) && effectiveInTimeIso) {
        punchInPoint = {
          lat: pLat,
          lng: pLng,
          time: effectiveInTimeIso,
          speed: 0,
          accuracy_meters: 25,
          isOffline: false,
          label: 'Punch In'
        };
        const punchInEntry = {
          type: 'punch_in',
          label: `Punch In (${new Date(effectiveInTimeIso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })})`,
          startTime: effectiveInTimeIso,
          lat: pLat,
          lng: pLng,
          locationName: nearStartPing ? `GPS (${pLat.toFixed(4)}, ${pLng.toFixed(4)})` : attRecord.in_location,
          shiftName: attRecord?.shift_name,
          status: attRecord?.status
        };
        timeline.push(punchInEntry);
        geoJobs.push(
          resolveLocationName(pLat, pLng).then(name => {
            if (name) punchInEntry.locationName = name;
          })
        );
      } else if (effectiveInTimeIso) {
        timeline.push({
          type: 'punch_in',
          label: `Punch In (${new Date(effectiveInTimeIso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })})`,
          startTime: effectiveInTimeIso,
          lat: null,
          lng: null,
          locationName: attRecord?.in_location || null,
          shiftName: attRecord?.shift_name,
          status: attRecord?.status
        });
      }
    }

    const attInMs = effectiveInTimeIso ? new Date(effectiveInTimeIso).getTime() : null;
    const attOutMs = attRecord?.out_time ? new Date(attRecord.out_time).getTime() : null;

    // Reuse the same non-overlapping duty windows for GPS selection and coverage.
    // Only a recorded OUT followed by an IN establishes an off-duty break.
    const dutyWindows = [];
    if (trackedOnly) {
      let start = attInMs;
      for (let i = 1; i < activeMultiSessions.length; i++) {
        const end = activeMultiSessions[i - 1].outMs;
        const next = activeMultiSessions[i].inMs;
        if (!Number.isFinite(end) || !Number.isFinite(next) || next <= end ||
            (start != null && end < start) || (attOutMs != null && next > attOutMs)) continue;
        dutyWindows.push({ inMs: start, outMs: end });
        start = next;
      }
      dutyWindows.push({ inMs: start, outMs: attOutMs });
    }
    const sessionAt = t => dutyWindows.findIndex(({ inMs, outMs }) =>
      (inMs == null || t >= inMs) && (outMs == null || t <= outMs));
    const dutyPings = attRecord
      ? pings.filter((p) => {
          const t = p?.recorded_at ? new Date(p.recorded_at).getTime() : NaN;
          if (isNaN(t)) return false;
          if (trackedOnly) return sessionAt(t) >= 0;
          if (attInMs != null && !isNaN(attInMs) && t < attInMs - 60000) return false;
          if (attOutMs != null && !isNaN(attOutMs) && t > attOutMs + 10000) return false;
          if (activeMultiSessions.length >= 2) {
            for (let sIdx = 0; sIdx < activeMultiSessions.length - 1; sIdx++) {
              const prevOut = activeMultiSessions[sIdx].outMs;
              const nextIn = activeMultiSessions[sIdx + 1].inMs;
              if (prevOut != null && nextIn != null && nextIn - prevOut > 180000) {
                if (t > prevOut + 90000 && t < nextIn - 90000) return false;
              }
            }
          }
          return true;
        })
      : pings;

    // Always include Punch Out if employee has punched out on this date
    if (attRecord?.out_time) {
      let oLat = null;
      let oLng = null;
      const outLocLabel = attRecord.out_location || 'Office Web Terminal';

      if (attRecord.out_location) {
        const matchOut = attRecord.out_location.match(/GPS\s*\(\s*([0-9.-]+)\s*,\s*([0-9.-]+)\s*\)/i);
        if (matchOut) {
          oLat = parseFloat(matchOut[1]);
          oLng = parseFloat(matchOut[2]);
        }
      }

      // If out_location was not GPS format, fallback to latest accurate duty ping or punchIn coordinates
      const usableOutPings = dutyPings.filter(p => p.accuracy_meters == null || Number(p.accuracy_meters) <= 300);
      const fallbackOutSource = usableOutPings.length > 0 ? usableOutPings : dutyPings;
      if (!trackedOnly && (oLat == null || oLng == null || isNaN(oLat) || isNaN(oLng))) {
        if (fallbackOutSource.length > 0) {
          const lp = fallbackOutSource[fallbackOutSource.length - 1];
          oLat = Number(lp.latitude);
          oLng = Number(lp.longitude);
        } else if (punchInPoint) {
          oLat = punchInPoint.lat;
          oLng = punchInPoint.lng;
        }
      }

      const punchOutEntry = {
        type: 'punch_out',
        label: `Punch Out (${new Date(attRecord.out_time).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })})`,
        startTime: attRecord.out_time,
        endTime: attRecord.out_time,
        locationName: outLocLabel,
        lat: oLat,
        lng: oLng,
        status: 'SHIFT_COMPLETED'
      };
      timeline.push(punchOutEntry);

      if (oLat != null && oLng != null && !isNaN(oLat) && !isNaN(oLng)) {
        geoJobs.push(
          resolveLocationName(oLat, oLng).then(resolved => {
            if (resolved) {
              punchOutEntry.locationName = /^GPS\s*\(/i.test(outLocLabel)
                ? `${resolved} (${oLat.toFixed(4)}, ${oLng.toFixed(4)})`
                : `${outLocLabel} (${resolved})`;
            }
          })
        );
        punchOutPoint = {
          lat: oLat,
          lng: oLng,
          time: attRecord.out_time,
          speed: 0,
          accuracy_meters: 25,
          isOffline: false,
          label: 'Punch Out'
        };
      }
    }

    // Filter out low-accuracy (>300m desktop/IP/cell) pings when accurate GPS/attendance points exist
    const accuratePings = dutyPings.filter(p => {
      const lat = Number(p.latitude);
      const lng = Number(p.longitude);
      if (trackedOnly && (p.latitude == null || p.longitude == null || Math.abs(lat) > 90 || Math.abs(lng) > 180 ||
          !Number.isFinite(Date.parse(p.recorded_at)))) return false;
      if (isNaN(lat) || isNaN(lng) || (Math.abs(lat) < 0.01 && Math.abs(lng) < 0.01)) return false;
      const acc = p.accuracy_meters != null ? Number(p.accuracy_meters) : null;
      return acc == null || isNaN(acc) || acc <= 300;
    });
    const routePings = (trackedOnly || accuratePings.length > 0 || punchInPoint || (visits || []).length > 0)
      ? accuratePings
      : dutyPings;

    const cleanedRawPings = stripNoisyGpsOutliers(
      routePings.map(p => ({
        lat: Number(p.latitude),
        lng: Number(p.longitude),
        time: p.recorded_at,
        speed: p.speed_kmh != null ? Number(p.speed_kmh) : 0,
        accuracy_meters: p.accuracy_meters != null ? Number(p.accuracy_meters) : null,
        ...(trackedOnly ? { location_provider: p.location_provider } : {}),
        isOffline: Boolean(p.is_offline_synced),
        ...(dutyWindows.length > 1 ? { sessionIndex: sessionAt(Date.parse(p.recorded_at)) } : {})
      })), {
        rejectUnsupportedDetours: trackedOnly, trackedOnly,
        shiftEnd: trackedOnly && attRecord?.out_time ? punchOutPoint || { time: attRecord.out_time } : null
      }
    );

    let lastValidPing = null;
    for (let i = 0; i < cleanedRawPings.length; i++) {
      const p = cleanedRawPings[i];
      let isOffline = Boolean(p.isOffline);
      let isBlindGap = false;

      if (lastValidPing) {
        const dist = haversineMeters(lastValidPing.lat, lastValidPing.lng, p.lat, p.lng);
        const timeDiffSec = (new Date(p.time) - new Date(lastValidPing.time)) / 1000;
        const speedKmh = timeDiffSec > 0 ? (dist / timeDiffSec) * 3.6 : (dist > 50 ? 999 : 0);

        isBlindGap = dist > 1000 || (dist >= 30 && timeDiffSec > 300);
        // Gap > 8 minutes indicates phone was offline, app closed, or GPS signal was lost
        if (timeDiffSec > 480 || isBlindGap || p.isOffline) {
          isOffline = true;
        }

        if (!trackedOnly && speedKmh <= 130) {
          totalMeters += dist;
        }

        // Stoppage Detection on noise-free pings: minimal distance (< 28m) and stationary speed (< 3 km/h)
        if (!trackedOnly && dist < 28 && (p.speed || 0) < 3) {
          if (!currentStoppage) {
            currentStoppage = {
              type: 'stoppage',
              startTime: lastValidPing.time,
              endTime: p.time,
              lat: p.lat,
              lng: p.lng,
              count: 1,
              maxGapSec: timeDiffSec
            };
          } else {
            currentStoppage.endTime = p.time;
            currentStoppage.count++;
            if (timeDiffSec > currentStoppage.maxGapSec) {
              currentStoppage.maxGapSec = timeDiffSec;
            }
          }
        } else {
          pushStoppageIfValid(currentStoppage, timeline);
          currentStoppage = null;
        }
      }

      lastValidPing = p;
      polyline.push({
        lat: Number(p.lat),
        lng: Number(p.lng),
        time: p.time,
        speed: p.speed,
        accuracy_meters: p.accuracy_meters != null ? Number(p.accuracy_meters) : null,
        ...(p.sessionIndex != null ? { sessionIndex: p.sessionIndex } : {}),
        isOffline,
        isBlindGap
      });
    }

    // Flush last stoppage if exists
    pushStoppageIfValid(currentStoppage, timeline);

    // Merge completed visits into timeline
    (visits || []).forEach(v => {
      timeline.push({
        type: 'visit',
        visitId: v.id,
        partyName: v.party_name,
        connectivityMode: v.connectivity_mode,
        durationMins: v.duration_minutes || 0,
        outcomeStatus: v.outcome_status,
        orderValue: v.order_value,
        paymentCollected: v.payment_collected,
        lat: Number(v.check_in_lat || v.check_out_lat),
        lng: Number(v.check_in_lng || v.check_out_lng),
        checkInTime: v.check_in_time,
        checkOutTime: v.check_out_time,
        isGeofenceFlagged: v.is_geofence_flagged,
        photos: v.photo_watermark_urls
      });
    });

    // Keep attendance and visit markers on the timeline. Without GPS samples
    // those markers alone do not establish a travelled path for Field Force.
    if (!trackedOnly && polyline.length === 0 && (visits || []).length > 0) {
      (visits || []).forEach((v, idx) => {
        const vLat = Number(v.check_in_lat || v.check_out_lat);
        const vLng = Number(v.check_in_lng || v.check_out_lng);
        if (vLat && vLng) {
          polyline.push({
            lat: vLat,
            lng: vLng,
            time: v.check_in_time || v.created_at,
            speed: 25,
            partyName: v.party_name
          });
          if (idx > 0) {
            const prev = polyline[idx - 1];
            totalMeters += haversineMeters(prev.lat, prev.lng, vLat, vLng);
          }
        }
      });
    }

    // Include Punch In & Punch Out points in polyline
    if (!trackedOnly && punchInPoint) {
      if (polyline.length === 0) {
        polyline.push(punchInPoint);
      } else {
        const first = polyline[0];
        const distToFirst = haversineMeters(punchInPoint.lat, punchInPoint.lng, first.lat, first.lng);
        if (distToFirst > 25) {
          polyline.unshift(punchInPoint);
          totalMeters += distToFirst;
        }
      }
    }

    if (!trackedOnly && punchOutPoint) {
      if (polyline.length === 0) {
        polyline.push(punchOutPoint);
      } else {
        const last = polyline[polyline.length - 1];
        const distToLast = haversineMeters(last.lat, last.lng, punchOutPoint.lat, punchOutPoint.lng);
        if (distToLast > 25) {
          polyline.push(punchOutPoint);
          totalMeters += distToLast;
        }
      }
    }

    // Clamp initial stoppage boundary to Punch-In time and sort shift events deterministically
    if (attInMs != null && !isNaN(attInMs)) {
      for (const item of timeline) {
        if (item.type === 'stoppage' && item.startTime && new Date(item.startTime).getTime() < attInMs) {
          item.startTime = trackedOnly ? effectiveInTimeIso : attRecord.in_time;
          item.durationMins = Math.max(
            1,
            Math.round((new Date(item.endTime).getTime() - new Date(item.startTime).getTime()) / 60000)
          );
        }
      }
    }

    const getTimelineRank = (type) => (type === 'punch_in' ? 0 : type === 'punch_out' ? 2 : 1);
    timeline.sort((a, b) => {
      const rankDiff = getTimelineRank(a.type) - getTimelineRank(b.type);
      if (rankDiff !== 0) return rankDiff;
      return new Date(a.startTime || a.checkInTime) - new Date(b.startTime || b.checkInTime);
    });

    // Coalesce consecutive same-spot stoppages only if employee never left the compound radius in between
    const didLeaveCompoundBetween = (lat, lng, tStartMs, tEndMs) => {
      let prevWp = null;
      let movedMeters = 0;
      let maxDisplacement = 0;
      for (const wp of cleanedRawPings) {
        const wt = wp?.time ? new Date(wp.time).getTime() : 0;
        if (wt <= tStartMs || wt >= tEndMs) continue;
        const dFromStop = haversineMeters(lat, lng, wp.lat, wp.lng);
        if (dFromStop > 45) return true;
        if (dFromStop > maxDisplacement) maxDisplacement = dFromStop;
        if (prevWp) {
          movedMeters += haversineMeters(prevWp.lat, prevWp.lng, wp.lat, wp.lng);
        }
        prevWp = wp;
      }
      return maxDisplacement > 30 && movedMeters >= 60;
    };

    const mergedTimeline = [];
    for (const item of timeline) {
      if (item.type === 'stoppage' && attOutMs != null && !isNaN(attOutMs) && item.endTime && new Date(item.endTime).getTime() > attOutMs) {
        item.endTime = attRecord.out_time;
        item.durationMins = Math.max(
          0,
          Math.round((new Date(item.endTime).getTime() - new Date(item.startTime).getTime()) / 60000)
        );
        if (item.durationMins < 5) continue;
      }
      const prev = mergedTimeline[mergedTimeline.length - 1];
      const gapMs =
        prev?.type === 'stoppage' && item.type === 'stoppage'
          ? new Date(item.startTime).getTime() - new Date(prev.endTime).getTime()
          : Infinity;
      const sameSpot =
        prev?.type === 'stoppage' &&
        item.type === 'stoppage' &&
        gapMs <= (trackedOnly ? 0 : 12 * 3600 * 1000) &&
        haversineMeters(prev.lat, prev.lng, item.lat, item.lng) <= 65;

      const leftBetween = sameSpot
        ? didLeaveCompoundBetween(prev.lat, prev.lng, new Date(prev.endTime).getTime(), new Date(item.startTime).getTime())
        : true;

      if (sameSpot && !leftBetween) {
        prev.endTime = item.endTime;
        prev.durationMins = Math.max(
          1,
          Math.round((new Date(prev.endTime).getTime() - new Date(prev.startTime).getTime()) / 60000)
        );
        if (/^Location\s*\(/i.test(prev.locationName || '') && item.locationName && !/^Location\s*\(/i.test(item.locationName)) {
          prev.locationName = item.locationName;
        }
      } else {
        mergedTimeline.push(item);
      }
    }
    timeline.length = 0;
    timeline.push(...mergedTimeline);

    // Enqueue reverse geocoding for merged stoppages (deduplicated & executed alongside OSRM)
    for (const item of timeline) {
      if (item.type === 'stoppage' && !item.locationName) {
        geoJobs.push(
          resolveLocationName(item.lat, item.lng).then(name => {
            if (name) item.locationName = name;
          })
        );
      }
    }

    if (polyline.length >= 2) {
      polyline.sort((a, b) => new Date(a.time || 0) - new Date(b.time || 0));
    }

    // Run OSRM road snapping and Nominatim reverse geocoding in parallel
    let finalPolyline = polyline;
    let isRoadSnapped = false;
    let routeCleaned = false;
    let trackedRoadMeters = 0;
    let offlineGapMeters = 0;
    const snapPromise =
      polyline.length >= 2
        ? snapRouteSegmentsToRoad(polyline, { rejectUnsupportedDetours: rejectUnsupportedDetours === true, trackedOnly, precleaned: trackedOnly }).catch(snapErr => {
            console.warn('Road snapping step skipped:', snapErr?.message);
            return null;
          })
        : Promise.resolve(null);

    const [roadResult] = await Promise.all([snapPromise, ...geoJobs]);
    if (roadResult) {
      finalPolyline = roadResult.polyline;
      totalMeters = trackedOnly ? roadResult.trackedRoadMeters : roadResult.totalDistanceMeters;
      trackedRoadMeters = roadResult.trackedRoadMeters || 0;
      offlineGapMeters = roadResult.offlineGapMeters || 0;
      isRoadSnapped = Boolean(roadResult.hasSnappedRoad);
      routeCleaned = Boolean(roadResult.routeCleaned);
    } else if (trackedOnly) {
      // A failed distance calculation must not produce a plausible but false
      // zero or a sum across gaps. Ordinary OSRM outages use GPS geometry.
      if (polyline.length >= 2) return null;
      totalMeters = 0;
    }

    const totalKm = (totalMeters / 1000).toFixed(2);
    const trackedRoadKm = Number((trackedRoadMeters / 1000).toFixed(2));
    const offlineGapKm = Number((offlineGapMeters / 1000).toFixed(2));
    const lastPing = trackedOnly && !accuratePings.length ? null : accuratePings.length > 0
      ? accuratePings[accuratePings.length - 1]
      : (dutyPings.length > 0 ? dutyPings[dutyPings.length - 1] : (polyline.length > 0 ? polyline[polyline.length - 1] : null));

    // Device status still uses the actual latest report. If that fix was
    // rejected, provide a separate position for the Field Force map and card.
    let lastConfirmedPosition = null;
    if (trackedOnly && lastPing && cleanedRawPings.length) {
      let accepted = cleanedRawPings.at(-1);
      if (finalPolyline.at(-1)?.suspectJump) {
        const prior = finalPolyline.findLast(point => !point.suspectJump);
        accepted = prior && cleanedRawPings.findLast(point => Date.parse(point.time) <= Date.parse(prior.time));
      }
      if (accepted && (Date.parse(accepted.time) !== Date.parse(lastPing.recorded_at) ||
          accepted.lat !== Number(lastPing.latitude) || accepted.lng !== Number(lastPing.longitude))) {
        lastConfirmedPosition = {
          latitude: accepted.lat, longitude: accepted.lng, recorded_at: accepted.time, speed_kmh: accepted.speed
        };
      }
    }

    // Preserve latest non-null battery reading within shift (fallback to day pings if shift pings lack battery)
    let latestBattery = null;
    const batterySources = [dutyPings, pings];
    for (const src of batterySources) {
      if (latestBattery) break;
      for (let i = src.length - 1; i >= 0; i--) {
        if (src[i]?.battery_pct != null) {
          latestBattery = {
            pct: Number(src[i].battery_pct),
            isCharging: Boolean(src[i].is_charging),
            recordedAt: src[i].recorded_at
          };
          break;
        }
      }
    }

    // Read active mobile/Android app session heartbeat from initial parallel query
    let mobileSessionLastActive = null;
    try {
      const mobSess = (userSess || []).find(s =>
        /Android|iPhone|iPad|iPod|Mobile|SPC Workspace APK|Capacitor/i.test(s.device || '')
      );
      if (mobSess?.last_active) {
        mobileSessionLastActive = mobSess.last_active;
      }
    } catch (_) {}

    let activityTimeline;
    if (includeActivityDetails) {
      const intervals = trackedOnly ? roadResult?.intervals ?? (polyline.length < 2 ? [] : undefined) : undefined;
      if (intervals) {
        for (const item of intervals) {
          if (item.type !== 'stoppage') continue;
          const { type, startTime, endTime, lat, lng } = item;
          timeline.push({ type, startTime, endTime, lat, lng,
            durationMins: (Date.parse(endTime) - Date.parse(startTime)) / 60000, locationName: null });
        }
        timeline.sort((a, b) => Date.parse(a.startTime || a.checkInTime) - Date.parse(b.startTime || b.checkInTime));
      }
      const activityInput = { date: dateStr, timeline, polyline: intervals ? cleanedRawPings : finalPolyline,
        intervals, trackedRoadKm, dutyWindows };
      try {
        activityTimeline = await enrichTrackingActivityTimeline({ ...activityInput,
          visits: visits || [], tasks: await activityTasks,
          resolveAddress: (lat, lng) => resolveLocationName(lat, lng, { fullAddress: true }) });
      } catch (_) {
        activityTimeline = buildTrackingActivityTimeline(activityInput);
      }
    }

    return {
      userId,
      date: dateStr,
      totalKm: Number(totalKm),
      trackedRoadKm,
      offlineGapKm,
      totalPings: trackedOnly ? cleanedRawPings.length : Math.max(dutyPings.length, finalPolyline.length),
      lastPing,
      ...(lastConfirmedPosition ? { lastConfirmedPosition } : {}),
      latestBattery,
      mobileSessionLastActive,
      shiftCompleted: Boolean(attRecord?.out_time),
      punchInTime: attRecord?.in_time || null,
      punchOutTime: attRecord?.out_time || null,
      hadOfflineSync: Boolean(routePings.some(p => p.is_offline_synced)),
      polyline: finalPolyline,
      rawPolyline: polyline,
      isRoadSnapped,
      routeCleaned,
      timeline,
      ...(includeActivityDetails ? { activityTimeline, activityVisitsCount: activityTimeline.filter(event => event.type === 'visit').length } : {}),
      visitsCount: (visits || []).length
    };
  } catch (err) {
    console.error('Error in getEmployee360Route:', err);
    return null;
  }
}

/**
 * Resolves canonical tenant branch code & branch name from dynamic tenant_branches + standard maps.
 */
async function resolveCanonicalBranchInfo(empRow = {}, companyHint = '', branchesCache = null) {
  const { KNOWN_BRANCH_ALIAS_MAP, STANDARD_SWAN_BRANCH_MAP } = await import('@/utils/branchAccess');
  const ignoreWorkLoc = new Set(['none', 'wfh', 'na', 'n/a', 'remote', 'field', '-']);
  const workLoc = String(empRow?.work_location_name || '').trim();
  const safeWorkLoc = workLoc && !ignoreWorkLoc.has(workLoc.toLowerCase()) ? workLoc : '';

  const rawCandidates = [
    empRow?.branch_code,
    empRow?.module_access?.branch_code,
    empRow?.branch_name,
    empRow?.module_access?.branch_name,
    empRow?.company,
    empRow?.company_name,
    safeWorkLoc
  ]
    .map((v) => String(v || '').trim())
    .filter(Boolean);

  if (Array.isArray(branchesCache) && branchesCache.length > 0) {
    for (const branch of branchesCache) {
      const aliases = [
        branch?.branch_code,
        branch?.id,
        branch?.custom_code,
        branch?.legacy_code,
        branch?.branch_name,
        branch?.company
      ]
        .map((v) => String(v || '').trim().toLowerCase())
        .filter(Boolean);

      if (rawCandidates.some((c) => aliases.includes(c.toLowerCase()))) {
        return {
          branch_code: branch.branch_code || branch.id || null,
          branch_name: branch.branch_name || branch.name || branch.company || null
        };
      }
    }
  }

  for (const cand of rawCandidates) {
    const upper = cand.toUpperCase();
    for (const [key, info] of Object.entries(STANDARD_SWAN_BRANCH_MAP)) {
      const aliases = KNOWN_BRANCH_ALIAS_MAP[key] || [];
      if (
        key.toUpperCase() === upper ||
        info.branch_code.toUpperCase() === upper ||
        info.branch_name.toUpperCase() === upper ||
        aliases.some((a) => a.toUpperCase() === upper)
      ) {
        return {
          branch_code: info.branch_code,
          branch_name: info.branch_name
        };
      }
    }
  }

  const explicitName = [empRow?.branch_name, empRow?.module_access?.branch_name]
    .map((v) => String(v || '').trim())
    .find((v) => v && !ignoreWorkLoc.has(v.toLowerCase()));

  return {
    branch_code: empRow?.branch_code || empRow?.module_access?.branch_code || null,
    branch_name: explicitName || safeWorkLoc || (String(companyHint || '').trim() || null)
  };
}

const NON_ACTIVE_EMP_STATUSES = new Set([
  'inactive', 'in_active', 'resigned', 'terminated', 'trash', 'draft', 'deleted', 'hold', 'suspended'
]);
function isActiveFieldEmployee(u) {
  if (!u) return false;
  if (u.is_approved !== true) return false;
  if (String(u.role || '').trim().toLowerCase() === 'customer') return false;
  const empSt = String(u.emp_status || u.module_access?.emp_status || u.status || 'active').trim().toLowerCase();
  if (NON_ACTIVE_EMP_STATUSES.has(empSt)) return false;
  if (u.status && NON_ACTIVE_EMP_STATUSES.has(String(u.status).trim().toLowerCase())) return false;
  if (u.module_access?.is_trash === true || u.module_access?.deleted === true) return false;
  return true;
}

/**
 * All-India Radar & State Clustering Data (Aapke Screenshot 2 Jaisa)
 */
export async function getNationwideRadarData(company = 'TNT00001', branchCode = null, tenantId = null) {
  const supabase = getAdminClient();
  try {
    // Look for active pings in the last 6 hours
    const recentThreshold = new Date(Date.now() - 6 * 3600 * 1000).toISOString();
    const matchInfo = await buildCompanyMatchAliases(tenantId || company);
    const isAllCompanies = matchInfo.isAll || !company || String(company).toLowerCase() === 'all' || String(company).toLowerCase() === 'all companies';

    const { getTenantBranches } = await import('@/app/actions/tenantBranches');
    const branchesRes = !isAllCompanies
      ? await getTenantBranches(matchInfo.tenantId || matchInfo.tenantCode || company).catch(() => ({ branches: [] }))
      : { branches: [] };
    const tenantBranches = Array.isArray(branchesRes?.branches) ? branchesRes.branches : [];

    const aliasSet = new Set((matchInfo.aliases || []).map((a) => String(a || '').toLowerCase().trim()).filter(Boolean));
    if (company) aliasSet.add(String(company).toLowerCase().trim());
    tenantBranches.forEach((b) => {
      [b.company, b.branch_code, b.custom_code, b.legacy_code, b.branch_name].forEach((tok) => {
        if (tok) aliasSet.add(String(tok).toLowerCase().trim());
      });
    });

    const todayIST = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date());

    // Fetch tenant's users so unit sub-companies (e.g. NSMLR under New Swan Group) & attendance match accurately
    let tenantUsersQuery = supabase
      .from('user_roles')
      .select('id, user_id, emp_name, email, emp_mobile, emp_code, role, company, company_name, branch_code, branch_name, work_location_name, tenant_id, module_access, is_approved, emp_status, status');

    const { data: allRoleRows } = await tenantUsersQuery;
    const tenantUserIds = new Set();
    const userDetailsMap = new Map();

    const belongsToResolvedTenant = (u) => {
      if (isAllCompanies) return true;
      const uTid = String(u.tenant_id || '').toLowerCase().trim();
      const uCmp = String(u.company || '').toLowerCase().trim();
      const uCmpName = String(u.company_name || '').toLowerCase().trim();
      if (matchInfo.tenantId && uTid === String(matchInfo.tenantId).toLowerCase()) return true;
      if (uCmp && aliasSet.has(uCmp)) return true;
      if (uCmpName && aliasSet.has(uCmpName)) return true;
      return false;
    };

    for (const u of allRoleRows || []) {
      if (!belongsToResolvedTenant(u) || !isActiveFieldEmployee(u)) continue;
      if (u.id) {
        tenantUserIds.add(u.id);
        userDetailsMap.set(u.id, u);
      }
      if (u.user_id) {
        tenantUserIds.add(u.user_id);
        userDetailsMap.set(u.user_id, u);
      }
      if (u.company) aliasSet.add(String(u.company).toLowerCase().trim());
    }

    const buildRadarQuery = (selectCols = EXTENDED_RADAR_SELECT) => {
      return supabase
        .from('employee_live_locations')
        .select(selectCols)
        .gte('recorded_at', recentThreshold)
        .order('recorded_at', { ascending: false });
    };

    let attQuery = supabase
      .from('attendance_records')
      .select('user_id, email, in_time, out_time, in_location, emp_name, tenant_id')
      .eq('attendance_date', todayIST)
      .not('in_time', 'is', null)
      .is('out_time', null);

    if (!isAllCompanies && matchInfo.tenantId) {
      attQuery = attQuery.eq('tenant_id', matchInfo.tenantId);
    }

    const [{ data: rawPings, error }, { data: activeAttendance }] = await Promise.all([
      fetchPaginatedQuery(() => buildRadarQuery(EXTENDED_RADAR_SELECT), { maxRows: 10000 }).then((res) =>
        res?.error && isMissingColumnError(res.error)
          ? fetchPaginatedQuery(() => buildRadarQuery(LEGACY_RADAR_SELECT), { maxRows: 10000 })
          : res
      ),
      attQuery
    ]);

    if (error) {
      console.error('Error fetching radar data:', error);
      return [];
    }

    // Scope pings strictly to active, approved employees in the selected tenant(s)
    const scopedPings = (rawPings || []).filter((p) => {
      return Boolean(p?.user_id && tenantUserIds.has(p.user_id));
    });

    // Keep latest accurate (<=300m or null) ping per user; fallback to any ping only if none accurate
    const userMap = new Map();
    scopedPings.forEach((p) => {
      const existing = userMap.get(p.user_id);
      const isCurAcc = p.accuracy_meters == null || Number(p.accuracy_meters) <= 300;
      if (!existing) {
        userMap.set(p.user_id, p);
      } else {
        const isExistingAcc = existing.accuracy_meters == null || Number(existing.accuracy_meters) <= 300;
        if (!isExistingAcc && isCurAcc) {
          userMap.set(p.user_id, p);
        }
      }
    });

    (activeAttendance || []).forEach((att) => {
      const uId = att.user_id;
      if (!uId || !tenantUserIds.has(uId)) {
        return;
      }
      if (uId && !userMap.has(uId) && att.in_location) {
        const match = att.in_location.match(/GPS\s*\(\s*([0-9.-]+)\s*,\s*([0-9.-]+)\s*\)/i);
        if (match) {
          const lat = parseFloat(match[1]);
          const lng = parseFloat(match[2]);
          if (!isNaN(lat) && !isNaN(lng)) {
            const uRow = userDetailsMap.get(uId);
            userMap.set(uId, {
              user_id: uId,
              latitude: lat,
              longitude: lng,
              speed_kmh: 0,
              battery_pct: 90,
              is_moving: false,
              recorded_at: att.in_time,
              branch_code: uRow?.branch_code || null,
              company: uRow?.company || company,
              status: 'ON_DUTY_ACTIVE_SHIFT'
            });
          }
        }
      }
    });

    const activeEmployees = Array.from(userMap.values());

    // Fill any missing user details if ping belonged to an external alias match
    const missingUserIds = activeEmployees.map((e) => e.user_id).filter((id) => isUuid(id) && !userDetailsMap.has(id));
    if (missingUserIds.length > 0) {
      const { data: users } = await supabase
        .from('user_roles')
        .select('id, user_id, emp_name, email, emp_mobile, emp_code, role, company, company_name, branch_code, branch_name, work_location_name, module_access')
        .or(`id.in.(${missingUserIds.join(',')}),user_id.in.(${missingUserIds.join(',')})`);
      (users || []).forEach((u) => {
        if (u.id) userDetailsMap.set(u.id, u);
        if (u.user_id) userDetailsMap.set(u.user_id, u);
      });
    }

    const enriched = await Promise.all(
      activeEmployees.map(async (e) => {
        const details = userDetailsMap.get(e.user_id) || {};
        const resolvedBranch = await resolveCanonicalBranchInfo(
          { ...details, branch_code: e.branch_code || details.branch_code },
          details.company || e.company,
          tenantBranches
        );
        return {
          ...e,
          name: details.emp_name || details.email || 'Field Person',
          phone: details.emp_mobile || '',
          emp_code: details.emp_code || null,
          role: details.role || 'Sales Executive',
          branch_code: resolvedBranch.branch_code || e.branch_code || null,
          branch_name: resolvedBranch.branch_name || details.branch_name || 'Main Branch'
        };
      })
    );

    if (branchCode && String(branchCode).toLowerCase() !== 'all' && String(branchCode).toLowerCase() !== 'all branches') {
      const { expandCompanyAliases, matchesCompanyToken } = await import('@/utils/branchAccess');
      const allowedBranchTokens = expandCompanyAliases(branchCode);
      return enriched.filter((e) => {
        const details = userDetailsMap.get(e.user_id) || {};
        return (
          matchesCompanyToken(e.branch_code, allowedBranchTokens) ||
          matchesCompanyToken(e.branch_name, allowedBranchTokens) ||
          matchesCompanyToken(e.company, allowedBranchTokens) ||
          matchesCompanyToken(details.company, allowedBranchTokens)
        );
      });
    }

    return enriched;
  } catch (err) {
    console.error('Error in getNationwideRadarData:', err);
    return [];
  }
}

/**
 * Fetch daily conveyance vouchers & TA/DA claims for accounts approval
 */
export async function getDailyConveyanceVouchers(company = 'TNT00001', branchCode = null, dateStr = null) {
  const supabase = getAdminClient();
  try {
    const targetDate = dateStr || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    const matchInfo = await buildCompanyMatchAliases(company);

    const query = supabase
      .from('daily_travel_summaries')
      .select('*')
      .eq('date', targetDate)
      .order('total_km', { ascending: false });

    const { data: rawSummaries, error } = await query;
    if (error) {
      console.error('Error fetching travel summaries:', error);
      return [];
    }

    const aliasSet = new Set((matchInfo.aliases || []).map((a) => String(a || '').toLowerCase().trim()).filter(Boolean));
    const summaries = (rawSummaries || []).filter((s) => {
      if (matchInfo.isAll) return true;
      const sc = String(s.company || '').toLowerCase().trim();
      return sc && aliasSet.has(sc);
    });

    // Get user details (`user_roles` uses `emp_name` and `emp_mobile`)
    const userIds = [...new Set(summaries.map(s => s.user_id).filter(isUuid))];
    let userDetailsMap = new Map();
    if (userIds.length > 0) {
      const { data: users } = await supabase
        .from('user_roles')
        .select('id, user_id, emp_name, email, emp_mobile, role, company, branch_code, branch_name, vehicle_type, conveyance_rate_per_km, is_approved, emp_status, status, module_access')
        .or(`id.in.(${userIds.join(',')}),user_id.in.(${userIds.join(',')})`);
      (users || []).forEach(u => {
        if (u.id) userDetailsMap.set(u.id, u);
        if (u.user_id) userDetailsMap.set(u.user_id, u);
      });
    }

    let mapped = summaries
      .filter((s) => isActiveFieldEmployee(userDetailsMap.get(s.user_id)))
      .map(s => {
      const u = userDetailsMap.get(s.user_id) || {};
      const resolvedVehicle = s.vehicle_type || u.vehicle_type || 'BIKE';
      return {
        ...s,
        employee_name: u.emp_name || u.email || 'Field Person',
        phone: u.emp_mobile || '',
        role: u.role || 'Sales Executive',
        vehicle_type: resolvedVehicle,
        conveyance_rate_per_km: s.conveyance_rate_per_km ?? u.conveyance_rate_per_km ?? (resolvedVehicle === 'NONE' ? 0 : 4.50)
      };
    });

    if (branchCode && String(branchCode).toLowerCase() !== 'all' && String(branchCode).toLowerCase() !== 'all branches') {
      const { expandCompanyAliases, matchesCompanyToken } = await import('@/utils/branchAccess');
      const allowedBranchTokens = expandCompanyAliases(branchCode);
      mapped = mapped.filter((s) => {
        const u = userDetailsMap.get(s.user_id) || {};
        return (
          matchesCompanyToken(s.branch_code, allowedBranchTokens) ||
          matchesCompanyToken(u.branch_code, allowedBranchTokens) ||
          matchesCompanyToken(u.branch_name, allowedBranchTokens) ||
          matchesCompanyToken(u.company, allowedBranchTokens)
        );
      });
    }

    return mapped;
  } catch (err) {
    console.error('Error in getDailyConveyanceVouchers:', err);
    return [];
  }
}

/**
 * Approve or Reject Conveyance Voucher
 */
export async function updateVoucherApproval(voucherId, status, approverUserId) {
  const supabase = getAdminClient();
  try {
    const { data, error } = await supabase
      .from('daily_travel_summaries')
      .update({
        approval_status: status,
        approved_by: approverUserId,
        approved_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      })
      .eq('id', voucherId)
      .select()
      .single();

    if (error) throw error;
    return { success: true, voucher: data };
  } catch (err) {
    console.error('Error updating voucher approval:', err);
    return { success: false, error: err.message };
  }
}

/**
 * Issues a signed user-scoped telemetry token for native Android background location sync.
 */
export async function issueFieldTelemetryToken({ userId, company = 'TNT00001', branchCode = null } = {}) {
  try {
    if (!isUuid(userId)) return { success: false, error: 'Missing or invalid userId' };
    userId = String(userId).trim();
    const authClient = await createServerSupabase();
    const {
      data: { user }
    } = await authClient.auth.getUser();
    if (!user) return { success: false, error: 'Unauthorized' };

    let authorized = String(user.id) === String(userId);
    if (!authorized) {
      const admin = getAdminClient();
      const { data: roleRows } = await admin
        .from('user_roles')
        .select('id, user_id, email')
        .or(`id.eq.${userId},user_id.eq.${userId}`)
        .limit(5);
      const userEmail = String(user.email || '').toLowerCase();
      authorized = (roleRows || []).some(
        (r) =>
          String(r.user_id || '') === String(user.id) ||
          (userEmail && String(r.email || '').toLowerCase() === userEmail)
      );
    }

    if (!authorized) {
      return { success: false, error: 'Forbidden' };
    }

    const token = signFieldTelemetryToken({ userId, company, branchCode });
    return { success: true, token };
  } catch (err) {
    console.error('Error issuing field telemetry token:', err);
    return { success: false, error: err?.message || 'Token error' };
  }
}

function isMissingHealthRelationError(error) {
  const code = String(error?.code || '');
  const msg = String(error?.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    code === 'PGRST204' ||
    msg.includes('does not exist') ||
    msg.includes('schema cache')
  );
}

async function readJsonFileSafe(primaryPath, tmpPath, defaultValue) {
  const fs = await import('fs/promises');
  for (const candidate of [primaryPath, tmpPath]) {
    try {
      const content = await fs.readFile(candidate, 'utf-8');
      if (content) return JSON.parse(content);
    } catch {
      // Try next path
    }
  }
  return defaultValue;
}

async function writeJsonFileSafe(primaryPath, tmpPath, data) {
  const fs = await import('fs/promises');
  const path = await import('path');
  const serialized = JSON.stringify(data, null, 2);
  for (const candidate of [primaryPath, tmpPath]) {
    try {
      await fs.mkdir(path.dirname(candidate), { recursive: true });
      await fs.writeFile(candidate, serialized, 'utf-8');
      return true;
    } catch {
      // Fallback to /tmp if app directory is read-only
    }
  }
  return false;
}

async function resolvePolicyPaths() {
  const path = await import('path');
  const os = await import('os');
  return {
    primary: path.join(process.cwd(), 'src', 'config', 'app_release_policy.json'),
    tmp: path.join(os.tmpdir(), 'spc_app_release_policy.json')
  };
}

async function resolveHealthStorePaths() {
  const path = await import('path');
  const os = await import('os');
  return {
    primary: path.join(process.cwd(), 'src', 'config', 'device_health_store.json'),
    tmp: path.join(os.tmpdir(), 'spc_device_health_store.json')
  };
}

async function buildCompanyMatchAliases(companyInput = 'TNT00001') {
  const raw = String(companyInput || '').trim();
  if (!raw || raw.toUpperCase() === 'ALL' || raw.toLowerCase() === 'all companies') {
    return { isAll: true, tenantCode: null, companyName: 'All Companies', aliases: [] };
  }
  const { resolveKnownTenant } = await import('@/app/actions/tenantBranches');
  const info = await resolveKnownTenant(raw);
  const aliases = new Set([raw.toLowerCase()]);
  if (info?.tenantCode) {
    aliases.add(info.tenantCode.toLowerCase());
    if (info.tenantCode === 'TNT00001') {
      ['supuja', 'supuja creations', 'supuja_creations', 'supuja creation'].forEach((a) => aliases.add(a));
    } else if (info.tenantCode === 'TNT00002') {
      ['new swan', 'new swan group', 'new_swan_group', 'nstl', 'nstlp', 'nsmlr', 'swan agro', 'default'].forEach((a) => aliases.add(a));
    } else if (info.tenantCode === 'TNT00003') {
      ['testing new swan group', 'testing_new_swan_group', 'testing nsg'].forEach((a) => aliases.add(a));
    }
  }
  if (info?.companyName) aliases.add(info.companyName.toLowerCase());
  if (info?.tenantId) aliases.add(info.tenantId.toLowerCase());
  return {
    isAll: false,
    tenantCode: info?.tenantCode || raw.toUpperCase(),
    companyName: info?.companyName || raw,
    tenantId: info?.tenantId || null,
    aliases: Array.from(aliases)
  };
}

function getISTDayWindowISO(dateStr = null) {
  const dayStr = dateStr || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  const start = new Date(`${dayStr}T00:00:00+05:30`);
  const end = new Date(`${dayStr}T23:59:59.999+05:30`);
  return { dayStr, startISO: start.toISOString(), endISO: end.toISOString() };
}

export async function getAppReleasePolicy(platform = 'android') {
  const targetPlatform = String(platform || 'android').trim().toLowerCase();
  const { PLATFORM_RELEASE_DEFAULTS, sanitizeReleasePolicy } = await import('@/config/appReleaseConfig');
  const defaultPolicy = PLATFORM_RELEASE_DEFAULTS[targetPlatform] || PLATFORM_RELEASE_DEFAULTS.android;

  try {
    const admin = getAdminClient();
    if (admin) {
      const { data, error } = await admin
        .from('app_release_policies')
        .select('*')
        .eq('platform', targetPlatform)
        .maybeSingle();
      if (!error && data) {
        return { success: true, policy: sanitizeReleasePolicy(data, targetPlatform), source: 'database' };
      }
    }
  } catch {
    // Fallback to JSON
  }

  const paths = await resolvePolicyPaths();
  const cached = await readJsonFileSafe(paths.primary, paths.tmp, null);
  if (cached) {
    const platformSpecific = cached.platforms?.[targetPlatform] || (targetPlatform === 'android' ? cached : null);
    if (platformSpecific) {
      return { success: true, policy: sanitizeReleasePolicy(platformSpecific, targetPlatform), source: 'json_fallback' };
    }
  }
  return { success: true, policy: sanitizeReleasePolicy(defaultPolicy, targetPlatform), source: 'default' };
}

export async function getAllAppReleasePolicies() {
  const { PLATFORM_RELEASE_DEFAULTS, sanitizeReleasePolicy } = await import('@/config/appReleaseConfig');
  const policies = {
    android: sanitizeReleasePolicy(PLATFORM_RELEASE_DEFAULTS.android, 'android'),
    windows: sanitizeReleasePolicy(PLATFORM_RELEASE_DEFAULTS.windows, 'windows'),
    ios: sanitizeReleasePolicy(PLATFORM_RELEASE_DEFAULTS.ios, 'ios')
  };

  try {
    const admin = getAdminClient();
    if (admin) {
      const { data, error } = await admin.from('app_release_policies').select('*');
      if (!error && Array.isArray(data)) {
        for (const row of data) {
          const p = String(row?.platform || '').trim().toLowerCase();
          if (policies[p]) {
            policies[p] = sanitizeReleasePolicy(row, p);
          }
        }
        return { success: true, policies, source: 'database' };
      }
    }
  } catch {}

  const paths = await resolvePolicyPaths();
  const cached = await readJsonFileSafe(paths.primary, paths.tmp, null);
  if (cached?.platforms) {
    for (const [p, val] of Object.entries(cached.platforms)) {
      if (policies[p]) {
        policies[p] = sanitizeReleasePolicy(val, p);
      }
    }
    return { success: true, policies, source: 'json_fallback' };
  }

  return { success: true, policies, source: 'default' };
}

export async function updateAppReleasePolicy(payload = {}) {
  try {
    const { createClient } = await import('@/utils/supabase/server');
    const authClient = await createClient();
    const { data: { user } } = await authClient.auth.getUser();
    if (!user) {
      return { success: false, error: 'Unauthorized' };
    }

    const admin = getAdminClient();
    if (!admin) {
      return { success: false, error: 'Database client unavailable' };
    }

    const { data: roleRows } = await admin
      .from('user_roles')
      .select('role, module_access')
      .eq('user_id', user.id)
      .limit(1);
    const r = roleRows?.[0];
    const roleLower = String(r?.role || '').trim().toLowerCase();
    const isAllowed =
      roleLower === 'masteradmin' ||
      roleLower === 'master_admin' ||
      roleLower === 'admin' ||
      roleLower === 'superadmin' ||
      roleLower === 'manager' ||
      roleLower === 'hod' ||
      roleLower === 'hr' ||
      r?.module_access?.is_master_admin === true ||
      r?.module_access?.field_force?.is_manager === true;

    if (!isAllowed) {
      return { success: false, error: 'Only Admin, HR, or Manager can update release policy.' };
    }

    const targetPlatform = String(payload?.platform || 'android').trim().toLowerCase();
    const { sanitizeReleasePolicy } = await import('@/config/appReleaseConfig');
    const nextPolicy = sanitizeReleasePolicy({
      ...payload,
      platform: targetPlatform,
      updated_by: user.email || user.id,
      updated_at: new Date().toISOString()
    }, targetPlatform);

    const paths = await resolvePolicyPaths();
    const currentJson = await readJsonFileSafe(paths.primary, paths.tmp, {}) || {};
    const updatedPlatforms = currentJson.platforms || {};
    updatedPlatforms[targetPlatform] = nextPolicy;

    const mergedJson = {
      ...currentJson,
      ...(targetPlatform === 'android' ? nextPolicy : {}),
      platforms: updatedPlatforms
    };
    await writeJsonFileSafe(paths.primary, paths.tmp, mergedJson);

    const { data: upserted, error } = await admin
      .from('app_release_policies')
      .upsert(nextPolicy, { onConflict: 'platform' })
      .select()
      .maybeSingle();

    if (error && !isMissingHealthRelationError(error)) {
      return { success: false, error: error.message || 'Failed to update release policy' };
    }

    return {
      success: true,
      policy: upserted ? sanitizeReleasePolicy(upserted, targetPlatform) : nextPolicy,
      storage: error ? 'json_fallback' : 'database'
    };
  } catch (err) {
    console.error('[updateAppReleasePolicy] Error:', err);
    return { success: false, error: err?.message || 'Unexpected error' };
  }
}

export async function reportEmployeeDeviceHealth(snapshot = {}) {
  try {
    const { createClient } = await import('@/utils/supabase/server');
    const { resolveKnownTenant } = await import('@/app/actions/tenantBranches');
    const { classifyDeviceHealth } = await import('@/config/appReleaseConfig');
    const { headers } = await import('next/headers');
    const { resolvePlatformFromRequest } = await import('@/utils/platformDetection');

    const authClient = await createClient();
    const { data: { user } } = await authClient.auth.getUser();
    const effectiveUserId = String(snapshot?.userId || snapshot?.user_id || user?.id || '').trim();
    if (!user || !effectiveUserId || effectiveUserId !== user.id) {
      return { success: false, error: 'Unauthorized device telemetry sender' };
    }

    let reqUa = '';
    try {
      const h = await headers();
      reqUa = h.get('user-agent') || '';
    } catch {
      // Ignore header read failures
    }

    const resolvedReqPlatform = resolvePlatformFromRequest({
      userAgent: reqUa,
      explicitPlatform: snapshot?.platform || '',
      explicitDetails: snapshot?.platform_details || snapshot?.platformDetails || ''
    });

    const resolvedByTenant = snapshot?.tenantId ? await resolveKnownTenant(snapshot.tenantId) : null;
    const resolvedByComp = await resolveKnownTenant(snapshot?.company || 'TNT00001');
    const tenantInfo = resolvedByTenant?.tenantCode ? resolvedByTenant : resolvedByComp;
    const canonicalCompany = tenantInfo?.tenantCode || String(snapshot?.company || 'TNT00001').trim();

    let branchCode = snapshot?.branchCode || snapshot?.branch_code || null;
    const admin = getAdminClient();
    if (admin) {
      try {
        const [{ data: roleRow }, branchesRes] = await Promise.all([
          admin
            .from('user_roles')
            .select('tenant_id, company, branch_code, branch_name, work_location_name, module_access')
            .eq('user_id', effectiveUserId)
            .limit(1)
            .maybeSingle(),
          import('@/app/actions/tenantBranches').then((m) =>
            m.getTenantBranches(tenantInfo?.tenantId || canonicalCompany).catch(() => ({ branches: [] }))
          )
        ]);
        const resolved = await resolveCanonicalBranchInfo(
          { ...(roleRow || {}), branch_code: branchCode || roleRow?.branch_code },
          roleRow?.company || canonicalCompany,
          branchesRes?.branches || []
        );
        if (resolved.branch_code) {
          branchCode = resolved.branch_code;
        } else if (!branchCode) {
          branchCode = roleRow?.module_access?.branch_code || roleRow?.branch_name || null;
        }
      } catch {
        // Non-blocking lookup
      }
    }

    const allPoliciesRes = await getAllAppReleasePolicies();
    const allPolicies = allPoliciesRes.policies;
    const targetPlatKey = String(snapshot?.platform || resolvedReqPlatform?.platform || '').toLowerCase();
    const policy = targetPlatKey.includes('windows')
      ? allPolicies.windows
      : targetPlatKey.includes('ios')
        ? allPolicies.ios
        : allPolicies.android;
    const nowIso = new Date().toISOString();

    const rawTenantCandidate = tenantInfo?.tenantId || snapshot?.tenantId || null;
    const rawRecord = {
      user_id: effectiveUserId,
      tenant_id: isUuid(rawTenantCandidate) ? String(rawTenantCandidate).trim() : null,
      tenant_code: tenantInfo?.tenantCode || canonicalCompany,
      branch_code: branchCode || null,
      company: canonicalCompany,
      platform: snapshot?.platform || resolvedReqPlatform?.platform || 'Web App',
      platform_details: snapshot?.platform_details || snapshot?.platformDetails || resolvedReqPlatform?.details || '',
      app_version_code:
        snapshot?.appVersionCode != null && Number.isFinite(Number(snapshot.appVersionCode))
          ? Number(snapshot.appVersionCode)
          : snapshot?.app_version_code != null && Number.isFinite(Number(snapshot.app_version_code))
            ? Number(snapshot.app_version_code)
            : null,
      app_version_name: snapshot?.appVersionName || snapshot?.app_version_name || null,
      os_version: snapshot?.osVersion || snapshot?.os_version || null,
      sdk_int:
        snapshot?.sdkInt != null && Number.isFinite(Number(snapshot.sdkInt))
          ? Number(snapshot.sdkInt)
          : null,
      device_manufacturer: snapshot?.deviceManufacturer || snapshot?.device_manufacturer || null,
      device_model: snapshot?.deviceModel || snapshot?.device_model || null,
      has_foreground_location:
        snapshot?.hasForegroundLocation !== undefined
          ? Boolean(snapshot.hasForegroundLocation)
          : snapshot?.has_foreground_location !== undefined
            ? Boolean(snapshot.has_foreground_location)
            : null,
      has_background_location:
        snapshot?.hasBackgroundLocation !== undefined
          ? Boolean(snapshot.hasBackgroundLocation)
          : snapshot?.has_background_location !== undefined
            ? Boolean(snapshot.has_background_location)
            : null,
      battery_unrestricted:
        snapshot?.batteryUnrestricted !== undefined
          ? Boolean(snapshot.batteryUnrestricted)
          : snapshot?.battery_unrestricted !== undefined
            ? Boolean(snapshot.battery_unrestricted)
            : null,
      is_power_save_mode:
        typeof snapshot?.isPowerSaveMode === 'boolean'
          ? snapshot.isPowerSaveMode
          : typeof snapshot?.is_power_save_mode === 'boolean'
            ? snapshot.is_power_save_mode
            : null,
      network_type: normalizeNetworkType(snapshot?.networkType ?? snapshot?.network_type),
      signal_bars: clampBoundedInt(snapshot?.signalBars ?? snapshot?.signal_bars, 0, 4, null),
      signal_dbm: normalizeSignalDbm(snapshot?.signalDbm ?? snapshot?.signal_dbm),
      battery_pct: clampBoundedInt(snapshot?.batteryPct ?? snapshot?.battery_pct, 0, 100, null),
      is_charging:
        typeof snapshot?.isCharging === 'boolean'
          ? snapshot.isCharging
          : typeof snapshot?.is_charging === 'boolean'
            ? snapshot.is_charging
            : null,
      charging_type: normalizeChargingType(snapshot?.chargingType ?? snapshot?.charging_type),
      internet_validated:
        typeof snapshot?.internetValidated === 'boolean'
          ? snapshot.internetValidated
          : typeof snapshot?.internet_validated === 'boolean'
            ? snapshot.internet_validated
            : null,
      notifications_enabled:
        snapshot?.notificationsEnabled !== undefined
          ? Boolean(snapshot.notificationsEnabled)
          : snapshot?.notifications_enabled !== undefined
            ? Boolean(snapshot.notifications_enabled)
            : null,
      gps_provider_enabled:
        snapshot?.gpsProviderEnabled !== undefined
          ? Boolean(snapshot.gpsProviderEnabled)
          : snapshot?.gps_provider_enabled !== undefined
            ? Boolean(snapshot.gps_provider_enabled)
            : null,
      service_running: Boolean(snapshot?.running ?? snapshot?.service_running),
      pending_queue_count: Math.max(0, parseInt(snapshot?.pendingCount ?? snapshot?.pending_queue_count ?? 0, 10) || 0),
      location_mode: snapshot?.locationMode || snapshot?.location_mode || 'unknown'
    };

    const evaluation = classifyDeviceHealth(rawRecord, allPolicies.android, allPolicies);
    const dbPayload = {
      ...rawRecord,
      location_mode: evaluation.locationMode,
      health_status: evaluation.status,
      issue_summary: evaluation.issueSummary,
      last_checked_at: nowIso,
      updated_at: nowIso
    };

    // Always inspect existing telemetry first so desktop web browser logins NEVER erase
    // a field user's active native Android APK / GPS / Battery diagnostics row.
    const paths = await resolveHealthStorePaths();
    const store = await readJsonFileSafe(paths.primary, paths.tmp, {});
    const storeKey = `${effectiveUserId}::${canonicalCompany}`;
    let existingRecord = store[storeKey] || null;
    if (admin) {
      try {
        const { data: existingDb } = await admin
          .from('employee_device_health')
          .select('*')
          .eq('user_id', effectiveUserId)
          .eq('company', canonicalCompany)
          .maybeSingle();
        if (existingDb && (!existingRecord?.last_checked_at || Date.parse(existingDb.last_checked_at) >= Date.parse(existingRecord.last_checked_at))) {
          existingRecord = existingDb;
        }
      } catch {
        // Non-blocking lookup
      }
    }

    const incomingIsGenericWeb = !String(dbPayload.platform || '').toLowerCase().includes('android') &&
      !String(dbPayload.platform || '').toLowerCase().includes('windows') &&
      !String(dbPayload.platform || '').toLowerCase().includes('ios') &&
      !String(dbPayload.platform || '').toLowerCase().includes('macos');
    const isIncomingDesktopWeb = incomingIsGenericWeb && dbPayload.location_mode !== 'browser';
    if (isIncomingDesktopWeb) {
      return { success: true, skippedOverwrite: true, record: existingRecord || dbPayload, evaluation, policy };
    }
    const existingIsNativeMobile = Boolean(
      existingRecord &&
      (String(existingRecord.platform || '').toLowerCase().includes('android') ||
       String(existingRecord.platform || '').toLowerCase().includes('ios') ||
       existingRecord.app_version_code != null)
    );
    const incomingIsDesktopApp = String(dbPayload.platform || '').toLowerCase().includes('windows') ||
      String(dbPayload.platform || '').toLowerCase().includes('macos');

    // Preserve recent native Android/iOS telemetry (within 14 days) if same employee opens CRM on office PC
    const existingAgeMs = existingRecord?.last_checked_at ? (Date.now() - Date.parse(existingRecord.last_checked_at)) : Infinity;
    if (existingIsNativeMobile && (incomingIsGenericWeb || (incomingIsDesktopApp && existingAgeMs < 14 * 86400 * 1000 && existingRecord.platform?.includes('Android')))) {
      return { success: true, skippedOverwrite: true, record: existingRecord, evaluation, policy };
    }

    store[storeKey] = dbPayload;
    await writeJsonFileSafe(paths.primary, paths.tmp, store);

    if (admin) {
      let { error } = await admin
        .from('employee_device_health')
        .upsert(dbPayload, { onConflict: 'user_id,company' });
      if (error && isMissingColumnError(error)) {
        const {
          is_power_save_mode: _omitPowerSave,
          network_type: _omitNetType,
          signal_bars: _omitSigBars,
          signal_dbm: _omitSigDbm,
          battery_pct: _omitBattPct,
          is_charging: _omitCharging,
          charging_type: _omitChargeType,
          internet_validated: _omitNetVal,
          ...legacyPayload
        } = dbPayload;
        const retry = await admin.from('employee_device_health').upsert(legacyPayload, { onConflict: 'user_id,company' });
        error = retry.error;
      }
      if (error && !isMissingHealthRelationError(error)) {
        console.warn('[reportEmployeeDeviceHealth] Supabase upsert warning:', error.message);
      } else if (!error) {
        void logTelemetryStateChanges(admin, { previous: existingRecord, next: dbPayload, source: 'foreground' });
      }

      // Realtime alert broadcast if on-duty field employee turns OFF GPS
      if (dbPayload.gps_provider_enabled === false || dbPayload.location_mode === 'denied') {
        try {
          const todayIST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
          const { data: att } = await admin.from('attendance_records').select('id, in_time, out_time').eq('user_id', effectiveUserId).eq('attendance_date', todayIST).order('in_time', { ascending: false }).limit(1).maybeSingle();

          if (att && att.in_time && !att.out_time) {
            const { data: userRow } = await admin.from('user_roles').select('emp_name, email').eq('user_id', effectiveUserId).maybeSingle();
            const empName = userRow?.emp_name || userRow?.name || 'Field Executive';
            const alertChan = admin.channel(`crm-tenant-alerts:${canonicalCompany}`);
            await alertChan.subscribe();
            await alertChan.send({
              type: 'broadcast',
              event: 'FIELD_GPS_TAMPER_ALERT',
              payload: {
                userId: effectiveUserId,
                userName: empName,
                company: canonicalCompany,
                timeIST: new Date().toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit' }),
                alertType: dbPayload.gps_provider_enabled === false ? 'GPS_TOGGLE_OFF' : 'PERMISSION_DENIED',
                message: dbPayload.gps_provider_enabled === false
                  ? `${empName} has turned OFF Phone GPS during official duty hours.`
                  : `${empName} has denied Location permission during official duty hours.`
              }
            });
            admin.removeChannel(alertChan).catch(() => {});
          }
        } catch (alertErr) {
          console.warn('[reportEmployeeDeviceHealth] Non-blocking alert broadcast warning:', alertErr?.message || alertErr);
        }
      }
    }

    return { success: true, record: dbPayload, evaluation, policy };
  } catch (err) {
    console.warn('[reportEmployeeDeviceHealth] Non-blocking fallback:', err?.message || err);
    return { success: false, error: err?.message || 'Health telemetry failed' };
  }
}

// Token-only Android heartbeat: never requires a GPS fix or inserts a location ping.
// Resolve identity from the signed token, including when this is called as an action.
export async function reportFieldDeviceHeartbeat(token, snapshot = {}) {
  try {
    const claims = verifyFieldTelemetryToken(token);
    if (!claims || !isUuid(claims.uid) || !claims.cmp) return { success: false, error: 'Unauthorized device heartbeat' };
    const now = Date.now();
    if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)
      || typeof snapshot.capturedAtMs !== 'number' || !Number.isFinite(snapshot.capturedAtMs)
      || now - snapshot.capturedAtMs > 120000 || snapshot.capturedAtMs - now > 30000) {
      return { success: false, error: 'Invalid or stale device heartbeat' };
    }
    for (const key of ['hasForegroundLocation', 'hasBackgroundLocation', 'gpsProviderEnabled', 'running']) {
      if (typeof snapshot[key] !== 'boolean') return { success: false, error: `Invalid ${key}` };
    }
    const { resolveKnownTenant } = await import('@/app/actions/tenantBranches');
    const { classifyDeviceHealth } = await import('@/config/appReleaseConfig');
    const tenant = await resolveKnownTenant(claims.cmp);
    const company = tenant?.tenantCode || String(claims.cmp).trim();
    const admin = getAdminClient();
    const paths = await resolveHealthStorePaths();
    const store = await readJsonFileSafe(paths.primary, paths.tmp, {});
    const storeKey = `${claims.uid}::${company}`;
    let previous = store[storeKey] || {};
    if (admin) {
      try {
        const { data } = await admin.from('employee_device_health').select('*')
          .eq('user_id', claims.uid).eq('company', company).maybeSingle();
        if (data && (!previous.last_checked_at || Date.parse(data.last_checked_at) >= Date.parse(previous.last_checked_at))) previous = data;
      } catch { /* Preserve the existing fallback record during a database outage. */ }
    }
    // Preserve the foreground audit's battery/notification/device metadata.
    const nowIso = new Date(now).toISOString();
    const rawRecord = {
      ...previous,
      user_id: claims.uid,
      tenant_id: isUuid(tenant?.tenantId) ? tenant.tenantId : null,
      tenant_code: company,
      company,
      branch_code: claims.br || previous.branch_code || null,
      platform: 'Android App',
      platform_details: previous.platform_details || 'SPC Workspace APK',
      has_foreground_location: snapshot.hasForegroundLocation,
      has_background_location: snapshot.hasForegroundLocation && snapshot.hasBackgroundLocation,
      gps_provider_enabled: snapshot.gpsProviderEnabled,
      service_running: snapshot.running,
      location_mode: !snapshot.hasForegroundLocation ? 'denied' : snapshot.hasBackgroundLocation ? 'all_the_time' : 'while_using',
      pending_queue_count: clampBoundedInt(snapshot.pendingCount, 0, 1000000, previous.pending_queue_count ?? 0),
      is_power_save_mode: snapshot.isPowerSaveMode === true,
      battery_unrestricted: snapshot.batteryUnrestricted === true,
      network_type: normalizeNetworkType(snapshot.networkType) ?? previous.network_type ?? null,
      signal_bars: clampBoundedInt(snapshot.signalBars, 0, 4, previous.signal_bars ?? null),
      signal_dbm: normalizeSignalDbm(snapshot.signalDbm) ?? previous.signal_dbm ?? null,
      battery_pct: clampBoundedInt(snapshot.batteryPct, 0, 100, previous.battery_pct ?? null),
      is_charging: typeof snapshot.isCharging === 'boolean' ? snapshot.isCharging : (previous.is_charging ?? null),
      charging_type: normalizeChargingType(snapshot.chargingType) ?? previous.charging_type ?? null,
      internet_validated: typeof snapshot.internetValidated === 'boolean' ? snapshot.internetValidated : (previous.internet_validated ?? null),
      app_version_code: clampBoundedInt(snapshot.appVersionCode, 1, 1000000, previous.app_version_code ?? null),
      app_version_name: typeof snapshot.appVersionName === 'string' ? snapshot.appVersionName.slice(0, 80) : previous.app_version_name ?? null,
      last_checked_at: nowIso,
      updated_at: nowIso,
    };
    const { policy } = await getAppReleasePolicy();
    const evaluation = classifyDeviceHealth(rawRecord, policy);
    const record = { ...rawRecord, location_mode: evaluation.locationMode, health_status: evaluation.status, issue_summary: evaluation.issueSummary };
    let persisted = false;
    if (admin) {
      try {
        let { error } = await admin.from('employee_device_health').upsert(record, { onConflict: 'user_id,company' });
        if (error && isMissingColumnError(error)) {
          const {
            is_power_save_mode: _omitPowerSaveMode,
            network_type: _omitNetType,
            signal_bars: _omitSigBars,
            signal_dbm: _omitSigDbm,
            battery_pct: _omitBattPct,
            is_charging: _omitCharging,
            charging_type: _omitChargeType,
            internet_validated: _omitNetVal,
            ...legacyDbRecord
          } = record;
          const retry = await admin.from('employee_device_health').upsert(legacyDbRecord, { onConflict: 'user_id,company' });
          error = retry.error;
        }
        persisted = !error;
        if (persisted) {
          void logTelemetryStateChanges(admin, { previous, next: record, source: 'heartbeat' });
        }

        // Realtime alert broadcast if on-duty field employee turns OFF GPS
        if (record.gps_provider_enabled === false || record.location_mode === 'denied') {
          try {
            const todayIST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
            const { data: att } = await admin.from('attendance_records').select('id, in_time, out_time').eq('user_id', claims.uid).eq('attendance_date', todayIST).order('in_time', { ascending: false }).limit(1).maybeSingle();

            if (att && att.in_time && !att.out_time) {
              const { data: userRow } = await admin.from('user_roles').select('emp_name, email').eq('user_id', claims.uid).maybeSingle();
              const empName = userRow?.emp_name || userRow?.name || 'Field Executive';
              const alertChan = admin.channel(`crm-tenant-alerts:${company}`);
              await alertChan.subscribe();
              await alertChan.send({
                type: 'broadcast',
                event: 'FIELD_GPS_TAMPER_ALERT',
                payload: {
                  userId: claims.uid,
                  userName: empName,
                  company,
                  timeIST: new Date().toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit' }),
                  alertType: record.gps_provider_enabled === false ? 'GPS_TOGGLE_OFF' : 'PERMISSION_DENIED',
                  message: record.gps_provider_enabled === false
                    ? `${empName} has turned OFF Phone GPS during official duty hours.`
                    : `${empName} has denied Location permission during official duty hours.`
                }
              });
              admin.removeChannel(alertChan).catch(() => {});
            }
          } catch (alertErr) {
            console.warn('[reportFieldDeviceHeartbeat] Non-blocking alert broadcast warning:', alertErr?.message || alertErr);
          }
        }
      } catch { /* The JSON fallback remains available. */ }
    }
    // Re-read just before writing so other employees' fallback rows are retained.
    const latestStore = await readJsonFileSafe(paths.primary, paths.tmp, {});
    latestStore[storeKey] = record;
    const cached = await writeJsonFileSafe(paths.primary, paths.tmp, latestStore);
    return { success: persisted || cached };
  } catch {
    return { success: false, error: 'Device heartbeat unavailable' };
  }
}

export async function getEmployeeDeviceHealthSummary(userId, company = 'TNT00001') {
  try {
    if (!isUuid(userId)) return { success: false, summary: null };
    const { classifyDeviceHealth, HEALTH_STATUS_META } = await import('@/config/appReleaseConfig');
    const allPoliciesRes = await getAllAppReleasePolicies();
    const allPolicies = allPoliciesRes.policies;
    const policy = allPolicies.android;
    const admin = getAdminClient();

    let latestRecord = null;
    if (admin) {
      try {
        const { data, error } = await admin
          .from('employee_device_health')
          .select('*')
          .eq('user_id', String(userId))
          .order('last_checked_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (!error && data) latestRecord = data;
      } catch {
        // Fallback to JSON store
      }
    }

    if (!latestRecord) {
      const paths = await resolveHealthStorePaths();
      const store = await readJsonFileSafe(paths.primary, paths.tmp, {});
      const matching = Object.values(store || {}).filter((row) => String(row?.user_id || '') === String(userId));
      matching.sort((a, b) => new Date(b?.last_checked_at || 0).getTime() - new Date(a?.last_checked_at || 0).getTime());
      if (matching[0]) latestRecord = matching[0];
    }

    // Fallback inference from user_sessions if employee hasn't opened updated web tracker yet
    if (!latestRecord && admin) {
      try {
        const { parseBrowserAndOsDetails, PLATFORM_LABELS } = await import('@/utils/platformDetection');
        const { data: sessions } = await admin
          .from('user_sessions')
          .select('user_id, device, last_active, is_active')
          .eq('user_id', String(userId))
          .order('last_active', { ascending: false })
          .limit(5);

        const mobileSess = (sessions || []).find((s) => /Android|iPhone|iPad|Mobile|SPC Workspace APK|; wv\)/i.test(String(s?.device || '')));
        if (mobileSess) {
          const ua = String(mobileSess.device || '');
          const isWv = /;\s*wv\)|spcworkspaceandroid|spc workspace apk/i.test(ua);
          latestRecord = {
            user_id: String(userId),
            company: company || 'TNT00001',
            platform: isWv ? PLATFORM_LABELS.ANDROID_APP : PLATFORM_LABELS.WEB_APP,
            platform_details: isWv ? 'Legacy APK (pre-v4 signature)' : parseBrowserAndOsDetails(ua),
            app_version_code: null,
            last_checked_at: mobileSess.last_active
          };
        }
      } catch {
        // Ignore session fallback failure
      }
    }

    const evaluation = classifyDeviceHealth(latestRecord, policy, allPolicies);
    const meta = HEALTH_STATUS_META[evaluation.status] || HEALTH_STATUS_META.OFFLINE;

    return {
      success: true,
      summary: {
        status: evaluation.status,
        label: meta.label,
        shortLabel: meta.shortLabel,
        color: meta.color,
        bg: meta.bg,
        border: meta.border,
        versionCode: latestRecord?.app_version_code ?? null,
        versionName: latestRecord?.app_version_name ?? null,
        locationMode: evaluation.locationMode,
        hasForegroundLocation: latestRecord?.has_foreground_location ?? null,
        hasBackgroundLocation: latestRecord?.has_background_location ?? null,
        batteryUnrestricted: latestRecord?.battery_unrestricted ?? null,
        isPowerSaveMode: typeof latestRecord?.is_power_save_mode === 'boolean' ? latestRecord.is_power_save_mode : null,
        networkType: normalizeNetworkType(latestRecord?.network_type),
        signalBars: latestRecord?.signal_bars != null ? Number(latestRecord.signal_bars) : null,
        signalDbm: normalizeSignalDbm(latestRecord?.signal_dbm),
        internetValidated: typeof latestRecord?.internet_validated === 'boolean' ? latestRecord.internet_validated : null,
        batteryPct: latestRecord?.battery_pct != null ? Number(latestRecord.battery_pct) : null,
        isCharging: typeof latestRecord?.is_charging === 'boolean' ? latestRecord.is_charging : null,
        chargingType: normalizeChargingType(latestRecord?.charging_type),
        gpsProviderEnabled: latestRecord?.gps_provider_enabled ?? null,
        notificationsEnabled: latestRecord?.notifications_enabled ?? null,
        serviceRunning: Boolean(latestRecord?.service_running),
        pendingQueueCount: latestRecord?.pending_queue_count ?? 0,
        deviceModel: [latestRecord?.device_manufacturer, latestRecord?.device_model].filter(Boolean).join(' ') || null,
        osVersion: latestRecord?.os_version || null,
        platform: latestRecord?.platform || null,
        platformDetails: latestRecord?.platform_details || null,
        issues: evaluation.issues,
        issueSummary: evaluation.issueSummary,
        lastCheckedAt: latestRecord?.last_checked_at || null,
        policy
      }
    };
  } catch (err) {
    return { success: false, summary: null, error: err?.message || 'Summary lookup failed' };
  }
}

export async function getDeviceHealthFleetReport(company = 'ALL', branchCode = null) {
  try {
    const { createClient } = await import('@/utils/supabase/server');
    const authClient = await createClient();
    const { data: { user } } = await authClient.auth.getUser();
    if (!user) {
      return { success: false, error: 'Unauthorized', rows: [] };
    }

    const admin = getAdminClient();
    if (!admin) {
      return { success: false, error: 'Database unavailable', rows: [] };
    }

    const { data: callerRows } = await admin
      .from('user_roles')
      .select('role, company, tenant_id, email, branch_name, work_location_name, module_access')
      .eq('user_id', user.id)
      .limit(1);
    const callerRole = callerRows?.[0];
    const callerLower = String(callerRole?.role || '').trim().toLowerCase();
    const isMasterCaller =
      callerLower === 'masteradmin' ||
      callerLower === 'master_admin' ||
      callerRole?.module_access?.is_master_admin === true ||
      String(user.email || '').trim().toLowerCase() === 'supujacreations@gmail.com';

    const canViewFleet =
      isMasterCaller ||
      ['admin', 'superadmin', 'hr', 'manager', 'hod'].includes(callerLower) ||
      callerRole?.module_access?.field_force?.is_manager === true;

    if (!canViewFleet) {
      return { success: false, error: 'Forbidden: supervisory access required', rows: [] };
    }

    const { resolveKnownTenant, getTenantBranches } = await import('@/app/actions/tenantBranches');
    const { classifyDeviceHealth, HEALTH_STATUS_META, DEVICE_HEALTH_STATUS } = await import('@/config/appReleaseConfig');
    const { parseBrowserAndOsDetails, PLATFORM_LABELS } = await import('@/utils/platformDetection');
    const { getUserBranchAccess, matchesUserBranchMembership, matchesCompanyToken } = !isMasterCaller
      ? await import('@/utils/branchAccess')
      : { getUserBranchAccess: null, matchesUserBranchMembership: null, matchesCompanyToken: null };

    // Load dynamic tenant catalog from public.tenants (no hardcoded tenant lock-in)
    const { data: dbTenants } = await admin
      .from('tenants')
      .select('id, tenant_code, name, status')
      .order('tenant_code', { ascending: true });

    const tenantCatalog = Array.isArray(dbTenants) && dbTenants.length > 0
      ? dbTenants.map((t) => ({
          tenantId: t.id,
          tenantCode: String(t.tenant_code || '').toUpperCase().trim(),
          companyName: t.name || t.tenant_code
        }))
      : [
          { tenantId: '0a37b8e8-1c28-4e19-8891-951fc3f8f8af', tenantCode: 'TNT00001', companyName: 'SuPuja Creations' },
          { tenantId: '00000000-0000-0000-0000-000000000001', tenantCode: 'TNT00002', companyName: 'New Swan Group' },
          { tenantId: '922d3e72-6588-457f-a562-4f1bdbf10d98', tenantCode: 'TNT00003', companyName: 'Testing New Swan Group' }
        ];

    const findTenantFromCatalog = async (tid, comp) => {
      const cleanTid = String(tid || '').trim().toLowerCase();
      const cleanComp = String(comp || '').trim().toLowerCase();
      if (cleanTid) {
        const byId = tenantCatalog.find((t) => String(t.tenantId || '').toLowerCase() === cleanTid || String(t.tenantCode || '').toLowerCase() === cleanTid);
        if (byId) return byId;
      }
      if (cleanComp) {
        const byCodeOrName = tenantCatalog.find(
          (t) => String(t.tenantCode || '').toLowerCase() === cleanComp || String(t.companyName || '').toLowerCase() === cleanComp
        );
        if (byCodeOrName) return byCodeOrName;
      }
      const fallbackTid = cleanTid ? await resolveKnownTenant(tid) : null;
      if (fallbackTid?.tenantCode) {
        return tenantCatalog.find((t) => t.tenantCode === fallbackTid.tenantCode) || fallbackTid;
      }
      const fallbackComp = cleanComp ? await resolveKnownTenant(comp) : null;
      if (fallbackComp?.tenantCode) {
        return tenantCatalog.find((t) => t.tenantCode === fallbackComp.tenantCode) || fallbackComp;
      }
      return null;
    };

    // Enforce multi-tenant scope: non-MasterAdmin callers can ONLY inspect their own tenant!
    const callerOwnTenant =
      (await findTenantFromCatalog(callerRole?.tenant_id, callerRole?.company)) ||
      tenantCatalog[0];

    let targetTenantCode = 'ALL';
    let targetTenantObj = null;
    if (!isMasterCaller) {
      targetTenantObj = callerOwnTenant;
      targetTenantCode = callerOwnTenant.tenantCode;
    } else {
      const requested = String(company || 'ALL').trim();
      if (requested && requested.toUpperCase() !== 'ALL' && requested.toLowerCase() !== 'all companies') {
        targetTenantObj = await findTenantFromCatalog(requested, requested);
        targetTenantCode = targetTenantObj?.tenantCode || requested.toUpperCase();
      }
    }

    const availableTenants = isMasterCaller ? tenantCatalog : [callerOwnTenant];

    // Load branches strictly for the active selected tenant (when specific tenant is scoped)
    const callerBranchAccess = isMasterCaller ? null : getUserBranchAccess(callerRole, callerOwnTenant?.tenantId);
    const shouldRestrictCallerBranches = Boolean(callerBranchAccess && !callerBranchAccess.isAllBranches);

    let activeBranches = [];
    if (targetTenantObj && targetTenantCode !== 'ALL') {
      const brRes = await getTenantBranches(targetTenantObj.tenantId || targetTenantObj.tenantCode);
      const rawBranches = Array.isArray(brRes?.branches) ? brRes.branches : [];
      if (shouldRestrictCallerBranches) {
        const allowedTokens = callerBranchAccess.allowedCompanies || [];
        const allowedNames = (callerBranchAccess.allowedBranchNames || []).map((n) => n.toLowerCase());
        const allowedCodes = (callerBranchAccess.allowedBranchCodes || []).map((c) => c.toLowerCase());
        activeBranches = rawBranches.filter((b) => {
          const bName = String(b?.branch_name || b?.name || '').trim().toLowerCase();
          const bCode = String(b?.branch_code || b?.id || '').trim().toLowerCase();
          const bCustom = String(b?.custom_code || '').trim();
          if (bCustom && matchesCompanyToken(bCustom, allowedTokens)) return true;
          if (bName && (allowedNames.includes(bName) || matchesCompanyToken(bName, allowedTokens))) return true;
          if (bCode && (allowedCodes.includes(bCode) || matchesCompanyToken(bCode, allowedTokens))) return true;
          return false;
        });
      } else {
        activeBranches = rawBranches;
      }
    }

    const allPoliciesRes = await getAllAppReleasePolicies();
    const allPolicies = allPoliciesRes.policies;
    const policy = allPolicies.android;
    const companyFilter = targetTenantCode === 'ALL'
      ? { isAll: true, aliases: [] }
      : await buildCompanyMatchAliases(targetTenantObj?.tenantCode || targetTenantCode);
    if (!companyFilter.isAll && targetTenantObj) {
      if (targetTenantObj.tenantId) companyFilter.aliases.push(String(targetTenantObj.tenantId).toLowerCase());
      if (targetTenantObj.tenantCode) companyFilter.aliases.push(String(targetTenantObj.tenantCode).toLowerCase());
      if (targetTenantObj.companyName) companyFilter.aliases.push(String(targetTenantObj.companyName).toLowerCase());
    }

    const { dayStr, startISO, endISO } = getISTDayWindowISO();

    // Parallel non-blocking reads (`user_roles` uses `emp_name`, not `name`)
    const [
      { data: roleRows, error: roleErr },
      healthDbRes,
      { data: sessionRows },
      { data: pingRows },
      { data: attRows }
    ] = await Promise.all([
      admin.from('user_roles').select('*').order('emp_name', { ascending: true }),
      admin.from('employee_device_health').select('*').order('last_checked_at', { ascending: false }),
      admin.from('user_sessions').select('user_id, device, ip_address, last_active, is_active').order('last_active', { ascending: false }).limit(800),
      fetchPaginatedQuery(
        () =>
          admin
            .from('employee_live_locations')
            .select('user_id, recorded_at, battery_pct')
            .gte('recorded_at', startISO)
            .lte('recorded_at', endISO)
            .order('recorded_at', { ascending: false }),
        { maxRows: 10000 }
      ),
      admin.from('attendance_records').select('user_id, email, attendance_date, in_time, out_time').eq('attendance_date', dayStr)
    ]);

    if (roleErr) {
      console.error('[getDeviceHealthFleetReport] user_roles error:', roleErr);
    }

    // Load branch lookup cache per tenant code when MasterAdmin views ALL tenants
    const branchCacheByTenant = new Map();
    if (targetTenantCode !== 'ALL') {
      branchCacheByTenant.set(targetTenantCode, activeBranches);
    } else {
      await Promise.all(
        availableTenants.map(async (t) => {
          try {
            const brRes = await getTenantBranches(t.tenantId || t.tenantCode);
            branchCacheByTenant.set(t.tenantCode, Array.isArray(brRes?.branches) ? brRes.branches : []);
          } catch {
            branchCacheByTenant.set(t.tenantCode, []);
          }
        })
      );
    }

    const paths = await resolveHealthStorePaths();
    const jsonStore = await readJsonFileSafe(paths.primary, paths.tmp, {});

    // Merge Supabase + JSON fallback records (keep freshest per user_id)
    const healthByUser = new Map();
    const considerHealth = (row) => {
      if (!row?.user_id) return;
      const uid = String(row.user_id);
      const existing = healthByUser.get(uid);
      if (!existing || new Date(row.last_checked_at || 0).getTime() >= new Date(existing.last_checked_at || 0).getTime()) {
        healthByUser.set(uid, row);
      }
    };
    if (!healthDbRes?.error && Array.isArray(healthDbRes.data)) {
      healthDbRes.data.forEach(considerHealth);
    }
    Object.values(jsonStore || {}).forEach(considerHealth);

    const mobileSessionByUser = new Map();
    const desktopSessionByUser = new Map();
    const latestSessionByUser = new Map();
    for (const s of sessionRows || []) {
      const uid = String(s?.user_id || '');
      if (!uid) continue;
      if (!latestSessionByUser.has(uid)) {
        latestSessionByUser.set(uid, s);
      }
      const dev = String(s?.device || '');
      const isMob = /Android|iPhone|iPad|Mobile|SPC Workspace APK|; wv\)/i.test(dev);
      if (isMob && !mobileSessionByUser.has(uid)) {
        mobileSessionByUser.set(uid, s);
      } else if (!isMob && dev && !desktopSessionByUser.has(uid)) {
        desktopSessionByUser.set(uid, s);
      }
    }

    const latestPingByUser = new Map();
    for (const p of pingRows || []) {
      const uid = String(p?.user_id || '');
      if (!uid || latestPingByUser.has(uid)) continue;
      latestPingByUser.set(uid, p);
    }

    const attByUser = new Map();
    for (const a of attRows || []) {
      if (a?.user_id) attByUser.set(String(a.user_id), a);
    }

    const tenantResolveCache = new Map();
    const resolveEmployeeTenantCached = async (emp) => {
      const tid = String(emp?.tenant_id || '').trim();
      const comp = String(emp?.company || '').trim();
      const key = `${tid}::${comp}`;
      if (tenantResolveCache.has(key)) return tenantResolveCache.get(key);
      const matched = (await findTenantFromCatalog(tid, comp)) || tenantCatalog[0];
      tenantResolveCache.set(key, matched);
      return matched;
    };

    const resolveEmployeeBranchMatch = (emp, tenantCode, branchesList) => {
      const rawCandidates = [
        emp?.module_access?.branch_code,
        emp?.branch_name,
        emp?.work_location_name,
        emp?.company
      ]
        .map((v) => String(v || '').trim())
        .filter(Boolean);

      for (const branch of branchesList || []) {
        const branchAliases = [
          branch?.branch_code,
          branch?.id,
          branch?.custom_code,
          branch?.legacy_code,
          branch?.branch_name
        ]
          .map((v) => String(v || '').trim().toLowerCase())
          .filter(Boolean);

        const hit = rawCandidates.some((cand) => branchAliases.includes(cand.toLowerCase()));
        if (hit) {
          const code = branch.branch_code || branch.id;
          const shortTag = branch.custom_code || branch.legacy_code || '';
          return {
            branchCode: code,
            displayLabel: shortTag ? `${code} (${shortTag})` : code,
            branchAliases
          };
        }
      }

      const defaultCode = branchesList?.[0]?.branch_code || branchesList?.[0]?.id || `${tenantCode}-B0001`;
      const unitHint = String(emp?.company || '').trim();
      const isGenericTenantName = tenantCatalog.some((t) => t.companyName.toLowerCase() === unitHint.toLowerCase());
      return {
        branchCode: defaultCode,
        displayLabel: unitHint && !isGenericTenantName ? `${defaultCode} (${unitHint})` : defaultCode,
        branchAliases: [defaultCode.toLowerCase(), ...rawCandidates.map((c) => c.toLowerCase())]
      };
    };

    const selectedBranchObj =
      branchCode && branchCode !== 'ALL'
        ? activeBranches.find(
            (b) =>
              String(b.branch_code || b.id || '').toLowerCase() === String(branchCode).toLowerCase() ||
              String(b.custom_code || '').toLowerCase() === String(branchCode).toLowerCase()
          )
        : null;
    const selectedBranchAliases = selectedBranchObj
      ? [
          selectedBranchObj.branch_code,
          selectedBranchObj.id,
          selectedBranchObj.custom_code,
          selectedBranchObj.legacy_code,
          selectedBranchObj.branch_name
        ]
          .map((v) => String(v || '').trim().toLowerCase())
          .filter(Boolean)
      : branchCode && branchCode !== 'ALL'
        ? [String(branchCode).trim().toLowerCase()]
        : [];

    const rows = [];
    for (const emp of roleRows || []) {
      const empStatus = String(emp?.emp_status || emp?.module_access?.emp_status || 'Active').toLowerCase();
      if (['inactive', 'in_active', 'terminated', 'resigned', 'trash', 'draft'].includes(empStatus)) continue;
      if (emp?.is_approved !== true) continue;
      if (String(emp?.role || '').toLowerCase() === 'customer') continue;

      if (shouldRestrictCallerBranches && !matchesUserBranchMembership(emp, callerBranchAccess, branchCode || 'All')) {
        continue;
      }

      const uid = String(emp?.user_id || emp?.id || '').trim();
      if (!uid) continue;

      const resolvedEmpTenant = await resolveEmployeeTenantCached(emp);
      const tenantCode = resolvedEmpTenant?.tenantCode || 'TNT00001';
      const companyName = resolvedEmpTenant?.companyName || emp?.company || 'SuPuja Creations';

      if (!companyFilter.isAll) {
        const empCompLower = String(emp?.company || '').trim().toLowerCase();
        const empTidLower = String(emp?.tenant_id || '').trim().toLowerCase();
        const empCodeLower = tenantCode.toLowerCase();
        const matchesTenant =
          companyFilter.aliases.includes(empCodeLower) ||
          companyFilter.aliases.includes(empCompLower) ||
          (empTidLower && companyFilter.aliases.includes(empTidLower));
        if (!matchesTenant) continue;
      }

      const tBranches = branchCacheByTenant.get(tenantCode) || [];
      const resolvedBranch = resolveEmployeeBranchMatch(emp, tenantCode, tBranches);

      if (selectedBranchAliases.length > 0) {
        const branchHit =
          selectedBranchAliases.includes(String(resolvedBranch.branchCode || '').toLowerCase()) ||
          resolvedBranch.branchAliases.some((a) => selectedBranchAliases.includes(a));
        if (!branchHit) continue;
      }

      let healthRecord = healthByUser.get(uid) || null;
      const mobSess = mobileSessionByUser.get(uid) || null;
      const deskSess = desktopSessionByUser.get(uid) || null;
      const latestSess = latestSessionByUser.get(uid) || null;
      const todayPing = latestPingByUser.get(uid) || null;
      const todayAtt = attByUser.get(uid) || null;

      const isStoredDesktopBrowserOnly = Boolean(
        healthRecord &&
        healthRecord.platform === PLATFORM_LABELS.WEB_APP &&
        healthRecord.location_mode !== 'browser' &&
        healthRecord.app_version_code == null
      );
      if ((!healthRecord || isStoredDesktopBrowserOnly) && mobSess) {
        const ua = String(mobSess.device || '');
        const isWv = /;\s*wv\)|spcworkspaceandroid|spc workspace apk/i.test(ua);
        healthRecord = {
          user_id: uid,
          company: tenantCode,
          platform: isWv ? PLATFORM_LABELS.ANDROID_APP : PLATFORM_LABELS.WEB_APP,
          platform_details: isWv ? 'Legacy APK (pre-v4 signature)' : parseBrowserAndOsDetails(ua),
          app_version_code: null,
          last_checked_at: mobSess.last_active
        };
      } else if ((!healthRecord || isStoredDesktopBrowserOnly) && todayPing) {
        healthRecord = {
          user_id: uid,
          company: tenantCode,
          platform: PLATFORM_LABELS.ANDROID_APP,
          platform_details: 'Legacy GPS Ping Source (pre-v4 APK)',
          app_version_code: null,
          last_checked_at: todayPing.recorded_at
        };
      } else if (!healthRecord && latestSess) {
        const ua = String(latestSess.device || '');
        const isElec = /\belectron\/\d/i.test(ua) || /\bspc[-_\s]?workspace\b/i.test(ua);
        healthRecord = {
          user_id: uid,
          company: tenantCode,
          platform: isElec ? PLATFORM_LABELS.WINDOWS_APP : PLATFORM_LABELS.WEB_APP,
          platform_details: isElec ? 'SPC Workspace Desktop (Windows)' : parseBrowserAndOsDetails(ua),
          app_version_code: null,
          last_checked_at: latestSess.last_active
        };
      }

      const evaluation = classifyDeviceHealth(healthRecord, policy, allPolicies);
      const statusMeta = HEALTH_STATUS_META[evaluation.status] || HEALTH_STATUS_META[DEVICE_HEALTH_STATUS.OFFLINE];

      rows.push({
        userId: uid,
        employeeName: String(emp?.emp_name || emp?.name || emp?.email || 'Unknown').trim(),
        phone: emp?.emp_mobile || emp?.emp_alt_mobile || emp?.phone || '',
        email: emp?.email || emp?.emp_official_mail_id || '',
        role: emp?.role || 'employee',
        tenantCode,
        companyName,
        branchCode: resolvedBranch.displayLabel,
        status: evaluation.status,
        statusLabel: statusMeta.label,
        statusShortLabel: statusMeta.shortLabel,
        statusColor: statusMeta.color,
        statusBg: statusMeta.bg,
        statusBorder: statusMeta.border,
        platform: healthRecord?.platform || (todayAtt?.in_time ? 'Desktop / Unreported' : 'Not Active'),
        platformDetails: healthRecord?.platform_details || '',
        appVersionCode: healthRecord?.app_version_code ?? null,
        appVersionName: healthRecord?.app_version_name ?? null,
        osVersion: healthRecord?.os_version || null,
        deviceName: [healthRecord?.device_manufacturer, healthRecord?.device_model].filter(Boolean).join(' ') || null,
        locationMode: evaluation.locationMode,
        batteryUnrestricted: healthRecord?.battery_unrestricted ?? null,
        isPowerSaveMode: typeof healthRecord?.is_power_save_mode === 'boolean' ? healthRecord.is_power_save_mode : null,
        networkType: normalizeNetworkType(healthRecord?.network_type),
        signalBars: healthRecord?.signal_bars != null ? Number(healthRecord.signal_bars) : null,
        signalDbm: normalizeSignalDbm(healthRecord?.signal_dbm),
        batteryPct: healthRecord?.battery_pct != null ? Number(healthRecord.battery_pct) : null,
        isCharging: typeof healthRecord?.is_charging === 'boolean' ? healthRecord.is_charging : null,
        chargingType: normalizeChargingType(healthRecord?.charging_type),
        internetValidated: typeof healthRecord?.internet_validated === 'boolean' ? healthRecord.internet_validated : null,
        notificationsEnabled: healthRecord?.notifications_enabled ?? null,
        gpsProviderEnabled: healthRecord?.gps_provider_enabled ?? null,
        serviceRunning: Boolean(healthRecord?.service_running),
        pendingQueueCount: healthRecord?.pending_queue_count || 0,
        issues: evaluation.issues,
        issueSummary: evaluation.issueSummary,
        lastCheckedAt: healthRecord?.last_checked_at || latestSess?.last_active || null,
        lastSessionAt: latestSess?.last_active || null,
        desktopSessionAt: deskSess?.last_active || null,
        desktopSessionLabel: deskSess?.device ? parseBrowserAndOsDetails(deskSess.device) : null,
        mobileSessionAt: mobSess?.last_active || null,
        mobileSessionLabel: mobSess?.device ? parseBrowserAndOsDetails(mobSess.device) : null,
        lastGpsPingAt: todayPing?.recorded_at || null,
        punchedInToday: Boolean(todayAtt?.in_time)
      });
    }

    const PRIORITY_ORDER = {
      FORCE_UPGRADE: 1,
      NEEDS_PERMISSION_FIX: 2,
      BROWSER_ONLY: 3,
      OUTDATED_APK: 4,
      OFFLINE: 5,
      HEALTHY: 6
    };
    rows.sort((a, b) => (PRIORITY_ORDER[a.status] || 99) - (PRIORITY_ORDER[b.status] || 99) || a.employeeName.localeCompare(b.employeeName));

    const summaryCounts = {
      total: rows.length,
      healthy: rows.filter((r) => r.status === DEVICE_HEALTH_STATUS.HEALTHY).length,
      needsPermissionFix: rows.filter((r) => r.status === DEVICE_HEALTH_STATUS.NEEDS_PERMISSION_FIX).length,
      outdatedApk: rows.filter((r) => r.status === DEVICE_HEALTH_STATUS.OUTDATED_APK || r.status === DEVICE_HEALTH_STATUS.FORCE_UPGRADE).length,
      browserOnly: rows.filter((r) => r.status === DEVICE_HEALTH_STATUS.BROWSER_ONLY).length,
      offline: rows.filter((r) => r.status === DEVICE_HEALTH_STATUS.OFFLINE).length
    };

    return {
      success: true,
      rows,
      summaryCounts,
      policy,
      isMasterScope: isMasterCaller,
      activeTenantCode: targetTenantCode,
      availableTenants,
      availableBranches: activeBranches,
      generatedAtIST: new Date().toISOString()
    };
  } catch (err) {
    console.error('[getDeviceHealthFleetReport] Error:', err);
    return { success: false, error: err?.message || 'Failed to generate device health report', rows: [] };
  }
}
