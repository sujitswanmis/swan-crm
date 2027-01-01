// ============================================================================
// SuPuja Creations CRM - GPS Location & Geofencing Utilities
// ============================================================================

import {
  PLATFORM_ACCESS_OPTIONS,
  checkIsMasterAdmin,
  getActiveClientPlatformKey,
  isUserPlatformAllowed,
  isPlatformEntryAllowed
} from './permissionUtils.js';

const LAST_REAL_GPS_KEY = 'spc_last_real_gps_fix';
let memoryLastRealGpsFix = null;

function isValidRealCoordPair(lat, lng) {
  const nLat = Number(lat);
  const nLng = Number(lng);
  return (
    lat != null &&
    lng != null &&
    Number.isFinite(nLat) &&
    Number.isFinite(nLng) &&
    Math.abs(nLat) <= 90 &&
    Math.abs(nLng) <= 180 &&
    (Math.abs(nLat) > 0.01 || Math.abs(nLng) > 0.01)
  );
}

/**
 * Persists a verified hardware GPS fix (in memory + localStorage) so indoor
 * punch-in/out can warm-start or rescue after timeout when GPS & permissions are ON.
 */
export function saveLastRealGpsFix({ lat, lng, accuracy = null, timestamp = Date.now() } = {}) {
  if (!isValidRealCoordPair(lat, lng)) return false;
  const ts = Number(timestamp);
  const record = {
    lat: Number(lat),
    lng: Number(lng),
    accuracy: accuracy != null && Number.isFinite(Number(accuracy)) ? Math.round(Number(accuracy)) : null,
    timestamp: Number.isFinite(ts) && ts > 0 ? ts : Date.now()
  };
  memoryLastRealGpsFix = record;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(LAST_REAL_GPS_KEY, JSON.stringify(record));
    }
  } catch {}
  return true;
}

/**
 * Reads the most recent verified hardware GPS fix within maxAgeMs (pass Infinity for UI display).
 */
export function readLastRealGpsFix(maxAgeMs = 10 * 60 * 1000) {
  let candidate = memoryLastRealGpsFix;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(LAST_REAL_GPS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && isValidRealCoordPair(parsed.lat, parsed.lng) && Number.isFinite(Number(parsed.timestamp))) {
          if (!candidate || Number(parsed.timestamp) >= Number(candidate.timestamp)) {
            candidate = {
              lat: Number(parsed.lat),
              lng: Number(parsed.lng),
              accuracy: parsed.accuracy != null && Number.isFinite(Number(parsed.accuracy)) ? Math.round(Number(parsed.accuracy)) : null,
              timestamp: Number(parsed.timestamp)
            };
          }
        }
      }
    }
  } catch {}
  if (!candidate || !isValidRealCoordPair(candidate.lat, candidate.lng)) return null;
  const ageMs = Math.max(0, Date.now() - Number(candidate.timestamp));
  if (Number.isFinite(maxAgeMs) && ageMs > maxAgeMs) return null;
  return { ...candidate, ageMs };
}

/**
 * Formats coordinate pair consistently as "GPS (lat, lng)" for server & UI checks.
 */
export function formatGpsLocationLabel(lat, lng) {
  return `GPS (${Number(lat).toFixed(4)}, ${Number(lng).toFixed(4)})`;
}

/**
 * Queries native Capacitor FieldTracker diagnostics when running on Android/iOS APK.
 */
export async function readNativeFieldTrackerDiagnostics(timeoutMs = 4000) {
  const isNative = typeof window !== 'undefined' && Boolean(window.Capacitor?.isNativePlatform?.());
  if (!isNative) return { isNative: false, available: false };
  try {
    const plugin = window.Capacitor?.Plugins?.FieldTracker;
    const statusFn = plugin?.getStatus || plugin?.getDiagnostics;
    if (!plugin || typeof statusFn !== 'function') {
      return { isNative: true, available: false };
    }
    let timer;
    let diag = null;
    try {
      diag = await Promise.race([
        statusFn.call(plugin),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('Native status timeout')), timeoutMs);
        })
      ]);
    } finally {
      clearTimeout(timer);
    }
    const hasBg = diag?.hasBackgroundLocation === true || diag?.locationMode === 'all_the_time';
    const hasFg = diag?.hasForegroundLocation === true || hasBg;
    return {
      isNative: true,
      available: true,
      gpsProviderEnabled: diag?.gpsProviderEnabled,
      hasForegroundLocation: hasFg,
      hasBackgroundLocation: hasBg,
      locationMode: diag?.locationMode || (hasBg ? 'all_the_time' : hasFg ? 'while_using' : 'denied'),
      batteryUnrestricted: diag?.batteryUnrestricted
    };
  } catch {
    return { isNative: true, available: false };
  }
}

export async function tryNativePluginLocation(timeoutMs = 6000, options = {}) {
  try {
    const plugin = typeof window !== 'undefined' ? window.Capacitor?.Plugins?.FieldTracker : null;
    if (!plugin || typeof plugin.getCurrentLocation !== 'function') return null;
    let timer;
    let res = null;
    try {
      res = await Promise.race([
        plugin.getCurrentLocation({ timeoutMs }),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('Native location timeout')), timeoutMs + 500);
        })
      ]);
    } finally {
      clearTimeout(timer);
    }
    const lat = res?.latitude ?? res?.lat;
    const lng = res?.longitude ?? res?.lng;
    if (isValidRealCoordPair(lat, lng)) {
      const rawAcc = res?.accuracy != null && Number.isFinite(Number(res.accuracy)) ? Number(res.accuracy) : null;
      const acc = rawAcc != null ? (options.precise ? rawAcc : Math.round(rawAcc)) : null;
      const rawTs = Number(res?.timestamp);
      const timestamp = Number.isFinite(rawTs) && rawTs > 0 ? rawTs : Date.now();
      saveLastRealGpsFix({ lat, lng, accuracy: acc, timestamp });
      return {
        success: true,
        latitude: Number(lat),
        longitude: Number(lng),
        accuracy: acc,
        timestamp,
        provider: res?.provider || 'native',
        source: 'native',
        mapsUrl: `https://www.google.com/maps?q=${lat},${lng}`
      };
    }
    if (res?.reason === 'denied') {
      return { success: false, error: res?.error || 'Location permission denied', errorCode: 1, isPermissionDenied: true, source: 'native' };
    }
    if (res?.reason === 'gps_off') {
      return { success: false, error: res?.error || 'Phone GPS switch is OFF', errorCode: 2, isPositionUnavailable: true, source: 'native' };
    }
  } catch {}
  return null;
}

/**
 * Races high-accuracy WebView Geolocation against native Capacitor FusedLocation
 * (when available) and selects the sharpest fresh fix instead of accepting coarse ±2000m cell-tower hits.
 */
export async function getBestHighAccuracyGPS({ timeoutMs = 8000, targetAccuracy = 50, maxAgeMs = 30000 } = {}) {
  const webPromise = getCurrentGPSLocation({
    enableHighAccuracy: true,
    timeout: timeoutMs,
    maximumAge: 0,
    precise: true
  });
  const plugin = typeof window !== 'undefined' ? window.Capacitor?.Plugins?.FieldTracker : null;
  const hasNative = Boolean(plugin && typeof plugin.getCurrentLocation === 'function');
  if (!hasNative) return webPromise;

  const sources = [
    tryNativePluginLocation(timeoutMs, { precise: true }),
    webPromise
  ];

  return new Promise((resolve) => {
    let remaining = sources.length;
    let settled = false;
    let bestFix = null;
    let deniedResult = null;
    let unavailableResult = null;
    let lastError = null;

    const isFresh = (cand) => {
      const ts = Number(cand?.timestamp);
      return Number.isFinite(ts) && (Date.now() - ts) <= maxAgeMs && ts <= Date.now() + 5000;
    };
    const isBetter = (cand, cur) => {
      if (!cur) return true;
      const cFresh = isFresh(cand);
      const curFresh = isFresh(cur);
      if (cFresh !== curFresh) return cFresh;
      const cAcc = Number.isFinite(Number(cand?.accuracy)) ? Number(cand.accuracy) : Infinity;
      const curAcc = Number.isFinite(Number(cur?.accuracy)) ? Number(cur.accuracy) : Infinity;
      if (cAcc !== curAcc) return cAcc < curAcc;
      return Number(cand?.timestamp || 0) > Number(cur?.timestamp || 0);
    };

    for (const p of sources) {
      Promise.resolve(p)
        .then((res) => {
          if (settled) return;
          if (res?.success && isValidRealCoordPair(res.latitude, res.longitude)) {
            if (isBetter(res, bestFix)) bestFix = res;
            const acc = Number(res.accuracy);
            if (isFresh(res) && Number.isFinite(acc) && acc >= 0 && acc <= targetAccuracy) {
              settled = true;
              resolve(res);
              return;
            }
          } else if (res?.isPermissionDenied || res?.errorCode === 1) {
            deniedResult = deniedResult || res;
          } else if (res?.isPositionUnavailable || res?.errorCode === 2) {
            unavailableResult = unavailableResult || res;
          } else if (res != null) {
            lastError = res;
          }
        })
        .catch(() => {})
        .finally(() => {
          remaining -= 1;
          if (!settled && remaining <= 0) {
            settled = true;
            resolve(
              bestFix ||
              deniedResult ||
              unavailableResult ||
              lastError || {
                success: false,
                error: 'Location request timed out',
                errorCode: 3,
                isTimeout: true,
                isPermissionDenied: false
              }
            );
          }
        });
    }
  });
}

async function raceFirstGpsSuccess(promises = []) {
  const list = promises.filter(Boolean);
  if (list.length === 0) return null;
  if (list.length === 1) return list[0];

  return new Promise((resolve) => {
    let remaining = list.length;
    let settled = false;
    let deniedResult = null;
    let lastResult = null;

    for (const p of list) {
      Promise.resolve(p)
        .then((res) => {
          if (settled) return;
          if (res?.success) {
            settled = true;
            resolve(res);
            return;
          }
          if (res?.isPermissionDenied || res?.errorCode === 1) {
            deniedResult = deniedResult || res;
          }
          if (res != null) lastResult = res;
        })
        .catch(() => {})
        .finally(() => {
          remaining -= 1;
          if (!settled && remaining <= 0) {
            settled = true;
            resolve(deniedResult || lastResult);
          }
        });
    }
  });
}

/**
 * Fast parallel GPS pre-warm: on native Capacitor apps, races native FusedLocation
 * against Web Geolocation so coordinates lock in ~50-300ms instead of timing out indoors.
 */
export async function getFastPreWarmGPS(timeoutMs = 1500) {
  const webPromise = getCurrentGPSLocation({
    timeout: timeoutMs,
    enableHighAccuracy: false,
    maximumAge: 300000
  });
  const plugin = typeof window !== 'undefined' ? window.Capacitor?.Plugins?.FieldTracker : null;
  if (plugin && typeof plugin.getCurrentLocation === 'function') {
    return raceFirstGpsSuccess([tryNativePluginLocation(timeoutMs), webPromise]);
  }
  return webPromise;
}

/**
 * Gets GPS coordinates from mobile / browser hardware
 * Defaults to enableHighAccuracy: false and 5-min maximumAge for lightning-fast (10-50ms) web response
 */
export function getCurrentGPSLocation(options = {}) {
  // Allow caller's requested timeout (default 5000ms, max 10000ms) for reliable indoor satellite acquisition
  const requestedTimeout = typeof options.timeout === 'number' ? options.timeout : 5000;
  const timeoutMs = Math.min(Math.max(requestedTimeout, 500), 10000);
  const enableHighAccuracy = options.enableHighAccuracy === true;
  const maximumAge = options.maximumAge !== undefined ? options.maximumAge : 300000; // 5 minutes cache for 0ms instant hits

  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !navigator.geolocation) {
      resolve({
        success: false,
        error: 'Geolocation is not supported by your browser / device',
        errorCode: -1,
        isPermissionDenied: false
      });
      return;
    }

    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve({
          success: false,
          error: 'Location request timed out (fast fallback)',
          errorCode: 3,
          isTimeout: true,
          isPermissionDenied: false
        });
      }
    }, timeoutMs);

    try {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          const { latitude, longitude, accuracy } = position.coords;
          saveLastRealGpsFix({ lat: latitude, lng: longitude, accuracy, timestamp: position.timestamp || Date.now() });
          resolve({
            success: true,
            latitude,
            longitude,
            accuracy: options.precise ? accuracy : Math.round(accuracy), // in meters
            mapsUrl: `https://www.google.com/maps?q=${latitude},${longitude}`,
            timestamp: position.timestamp || Date.now()
          });
        },
        (error) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          let message = 'Location access denied or unavailable';
          if (error.code === 1) message = 'Please allow Location / GPS permission to punch in';
          if (error.code === 2) message = 'Position unavailable (check GPS settings)';
          if (error.code === 3) message = 'Location request timed out';
          resolve({
            success: false,
            error: message,
            errorCode: error.code,
            isPermissionDenied: error.code === 1,
            isPositionUnavailable: error.code === 2,
            isTimeout: error.code === 3
          });
        },
        {
          enableHighAccuracy,
          timeout: timeoutMs,
          maximumAge
        }
      );
    } catch (err) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        success: false,
        error: err?.message || 'Geolocation invocation failed',
        errorCode: -2,
        isPermissionDenied: false
      });
    }
  });
}

/**
 * Calculates distance in meters between two GPS coordinates (Haversine Formula)
 */
export function calculateDistanceMeters(lat1, lon1, lat2, lon2) {
  const R = 6371e3; // Earth radius in meters
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
  const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;

  const a =
    Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return Math.round(R * c); // Distance in meters
}

function getPlatformDisplayLabel(platformKey) {
  const match = PLATFORM_ACCESS_OPTIONS.find((opt) => opt.key === platformKey);
  return match?.label || String(platformKey || 'this platform').toUpperCase();
}

/**
 * Enforces Smart Attendance Layer 1 (global allowed_platforms) and Layer 2
 * (attendance.platforms & attendance.sub_items.my_attendance.platforms) access rules.
 */
export function checkAttendancePlatformAccess(moduleAccess = {}, userRole = '', userEmail = '', platformOverride = null) {
  const platformKey = getActiveClientPlatformKey(platformOverride);
  if (checkIsMasterAdmin(moduleAccess, userRole, userEmail) || platformKey === 'all') {
    return { allowed: true, platformKey };
  }

  const trackingPolicy = moduleAccess?.tracking_policy || 'PUNCH_ONLY';
  if ((platformKey === 'android' || platformKey === 'ios') && trackingPolicy === 'LIVE_TRACKING') {
    return { allowed: true, platformKey };
  }

  if (!isUserPlatformAllowed(moduleAccess, userRole, platformKey, userEmail)) {
    return {
      allowed: false,
      platformKey,
      error: `Smart Attendance punch is not allowed on ${getPlatformDisplayLabel(platformKey)}. Please use an authorized device (e.g. Android/iOS Mobile App).`
    };
  }

  const attEntry = moduleAccess?.attendance;
  const attPlatforms = attEntry && typeof attEntry === 'object' ? attEntry.platforms : null;
  const myAttPlatforms = attEntry?.sub_items?.my_attendance?.platforms || null;

  if (!isPlatformEntryAllowed(myAttPlatforms, attPlatforms, platformKey)) {
    return {
      allowed: false,
      platformKey,
      error: `Smart Attendance punch is not allowed on ${getPlatformDisplayLabel(platformKey)}. Please use an authorized device (e.g. Android/iOS Mobile App).`
    };
  }

  return { allowed: true, platformKey };
}

/**
 * Opens native Android/iOS settings screen via FieldTracker plugin when available.
 */
export async function openNativeAttendanceSettings(mode = 'app') {
  try {
    const plugin = typeof window !== 'undefined' ? window.Capacitor?.Plugins?.FieldTracker : null;
    if (!plugin) return false;
    if (mode === 'location' && typeof plugin.openLocationSettings === 'function') {
      await plugin.openLocationSettings();
      return true;
    }
    if (typeof plugin.openAppSettings === 'function') {
      await plugin.openAppSettings();
      return true;
    }
    if (typeof plugin.openLocationSettings === 'function') {
      await plugin.openLocationSettings();
      return true;
    }
  } catch {}
  return false;
}

/**
 * Shared 3-tier Smart Attendance GPS resolver across Home Quick Punch, Field Executive App & Smart Attendance.
 * Honors:
 * - ATTENDANCE_ONLY: instant 0ms web terminal punch
 * - PUNCH_ONLY: blocks if permission denied; allows fast GPS or indoor fallback on timeout
 * - LIVE_TRACKING: 5-step escalation (native check -> warm cache -> fast network 6s -> satellite 8s -> native bridge -> 10m real rescue)
 */
export async function resolveAttendancePunchGps(trackingPolicy = 'PUNCH_ONLY', { cachedCoords = null } = {}) {
  const policy = trackingPolicy || 'PUNCH_ONLY';
  if (policy === 'ATTENDANCE_ONLY') {
    return { ok: true, location: 'Office Web Terminal', method: 'WEB_PUNCH', isFallback: false };
  }

  let webPermState = 'unknown';
  try {
    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      const status = await navigator.permissions.query({ name: 'geolocation' });
      webPermState = status?.state || 'unknown';
      if (webPermState === 'denied') {
        const lastKnownFix = readLastRealGpsFix(Infinity);
        if (policy === 'LIVE_TRACKING') {
          return {
            ok: false,
            reason: 'denied',
            needsAppSettings: true,
            lastKnownFix,
            diagnostics: { gpsProviderEnabled: null, hasBackgroundLocation: false, locationMode: 'denied', webPermState },
            error: '🚗 Live Tracking (Field Force) ke liye Location permission blocked hai. Kripya Phone Settings me "Allow all the time" allow karein.'
          };
        }
        return {
          ok: false,
          reason: 'denied',
          needsAppSettings: true,
          lastKnownFix,
          diagnostics: { gpsProviderEnabled: null, hasBackgroundLocation: false, locationMode: 'denied', webPermState },
          error: 'Office/Plant Punch ke liye Location permission zaroori hai. Kripya location access allow karein ("While using the app" ya "Only this time").'
        };
      }
    }
  } catch {}

  if (policy === 'LIVE_TRACKING') {
    // Check in-memory/localStorage warm GPS fix synchronously before waiting on hardware
    const cLat = cachedCoords?.lat;
    const cLng = cachedCoords?.lng;
    const cAge = cachedCoords?.ageMs;
    const hasFreshArgCoord =
      isValidRealCoordPair(cLat, cLng) &&
      (cAge == null || Number(cAge) < 120000);
    const freshSaved = hasFreshArgCoord ? null : readLastRealGpsFix(120000);
    const hasWarmFix = hasFreshArgCoord || Boolean(freshSaved);
    const lastKnownFix = readLastRealGpsFix(Infinity);

    // Start native diagnostic check (2s max) AND parallel GPS race simultaneously when no warm fix exists
    const nativeDiagPromise = readNativeFieldTrackerDiagnostics(2000);
    const isNativePluginAvailable =
      typeof window !== 'undefined' &&
      typeof window.Capacitor?.Plugins?.FieldTracker?.getCurrentLocation === 'function';
    const fastGpsRacePromise = hasWarmFix
      ? null
      : raceFirstGpsSuccess([
          getCurrentGPSLocation({ timeout: 3000, enableHighAccuracy: false, maximumAge: 180000 }),
          ...(isNativePluginAvailable ? [tryNativePluginLocation(3000)] : [])
        ]);

    // CRITICAL SECURITY GUARD: Always honor native GPS OFF / missing background permission first
    const nativeDiag = await nativeDiagPromise;
    const diagnostics = {
      isNative: nativeDiag.isNative,
      gpsProviderEnabled: nativeDiag.gpsProviderEnabled ?? null,
      hasForegroundLocation: nativeDiag.hasForegroundLocation ?? (webPermState === 'granted' ? true : null),
      hasBackgroundLocation: nativeDiag.hasBackgroundLocation ?? null,
      locationMode: nativeDiag.locationMode || (webPermState === 'granted' ? 'granted' : 'unknown'),
      webPermState
    };

    if (nativeDiag.isNative && nativeDiag.available) {
      if (nativeDiag.gpsProviderEnabled === false) {
        return {
          ok: false,
          reason: 'gps_off',
          needsLocationSettings: true,
          lastKnownFix,
          diagnostics,
          error: '📍 Phone ka GPS / Location switch OFF hai. Live Tracking punch ke liye pehle Phone GPS ON karein aur dobara try karein.'
        };
      }
      if (!nativeDiag.hasBackgroundLocation) {
        return {
          ok: false,
          reason: 'bg_permission',
          needsAppSettings: true,
          lastKnownFix,
          diagnostics,
          error: '🚗 Live Tracking (Field Force) ke liye Phone Settings me Location permission ko "Allow all the time" karna anivarya hai.'
        };
      }
    }

    // Step 2: 0ms warm real GPS fix (< 2 min old) once diagnostics pass
    if (hasFreshArgCoord) {
      saveLastRealGpsFix({ lat: cLat, lng: cLng, accuracy: cachedCoords?.accuracy ?? null, timestamp: Date.now() - Number(cAge || 0) });
      return {
        ok: true,
        location: formatGpsLocationLabel(cLat, cLng),
        method: 'GPS_PUNCH',
        latitude: Number(cLat),
        longitude: Number(cLng),
        accuracy: cachedCoords?.accuracy ?? null,
        isFallback: false,
        diagnostics
      };
    }

    if (freshSaved) {
      return {
        ok: true,
        location: formatGpsLocationLabel(freshSaved.lat, freshSaved.lng),
        method: 'GPS_PUNCH',
        latitude: freshSaved.lat,
        longitude: freshSaved.lng,
        accuracy: freshSaved.accuracy,
        isFallback: false,
        diagnostics
      };
    }

    // Step 3: Await already-running parallel fast GPS race (Web network + Native FusedLocation)
    let gps = null;
    try {
      gps = await fastGpsRacePromise;
      // Step 4: Single high-accuracy satellite fallback (5s) only if fast parallel race timed out without denial
      if (!gps?.success && !(gps?.isPermissionDenied || gps?.errorCode === 1)) {
        gps = await getCurrentGPSLocation({ timeout: 5000, enableHighAccuracy: true, maximumAge: 180000 });
      }
    } catch {}

    if (gps?.success) {
      return {
        ok: true,
        location: formatGpsLocationLabel(gps.latitude, gps.longitude),
        method: 'GPS_PUNCH',
        latitude: gps.latitude,
        longitude: gps.longitude,
        accuracy: gps.accuracy,
        isFallback: false,
        diagnostics
      };
    }

    // Explicit permission denial returned by OS prompt
    if (gps?.isPermissionDenied || gps?.errorCode === 1) {
      return {
        ok: false,
        reason: 'denied',
        needsAppSettings: true,
        lastKnownFix,
        diagnostics: { ...diagnostics, locationMode: 'denied', hasForegroundLocation: false, hasBackgroundLocation: false },
        error: '🚗 Live Tracking (Field Force) ke liye Location permission deny ho gayi hai. Phone Settings me "Allow all the time" allow karein.'
      };
    }

    // Step 5: 10-min verified real GPS rescue ONLY when native confirms GPS ON + Allow all the time
    const hardwareHealthy =
      nativeDiag.isNative &&
      nativeDiag.available &&
      nativeDiag.gpsProviderEnabled === true &&
      nativeDiag.hasBackgroundLocation === true;
    const recentRescue = hardwareHealthy ? readLastRealGpsFix(10 * 60 * 1000) : null;
    if (recentRescue) {
      return {
        ok: true,
        location: formatGpsLocationLabel(recentRescue.lat, recentRescue.lng),
        method: 'GPS_PUNCH',
        latitude: recentRescue.lat,
        longitude: recentRescue.lng,
        accuracy: recentRescue.accuracy,
        isFallback: false,
        isCachedRescue: true,
        diagnostics
      };
    }

    // Step 6: Honest failure reason (never falsely blame permissions on indoor signal timeout!)
    if (gps?.isPositionUnavailable) {
      return {
        ok: false,
        reason: 'gps_off',
        needsLocationSettings: true,
        lastKnownFix,
        diagnostics: { ...diagnostics, gpsProviderEnabled: false },
        error: '📍 Phone GPS location abhi unavailable hai. Kripya Location / GPS switch aur Google Location Accuracy ON karke dobara try karein.'
      };
    }

    return {
      ok: false,
      reason: 'timeout',
      needsLocationSettings: false,
      needsAppSettings: false,
      lastKnownFix,
      diagnostics,
      error: 'Indoor GPS signal weak hai — phone abhi location pakad nahi paya. Window / khuli jagah par 5 second ruk kar Retry GPS dabayein.'
    };
  }

  // Tier 2: PUNCH_ONLY (Office/Plant)
  const cLat = cachedCoords?.lat;
  const cLng = cachedCoords?.lng;
  const cAge = cachedCoords?.ageMs;
  if (
    isValidRealCoordPair(cLat, cLng) &&
    (cAge == null || Number(cAge) < 300000)
  ) {
    saveLastRealGpsFix({ lat: cLat, lng: cLng, accuracy: cachedCoords?.accuracy ?? null, timestamp: Date.now() - Number(cAge || 0) });
    return {
      ok: true,
      location: formatGpsLocationLabel(cLat, cLng),
      method: 'GPS_PUNCH',
      latitude: Number(cLat),
      longitude: Number(cLng),
      isFallback: false
    };
  }

  const freshSaved = readLastRealGpsFix(300000);
  if (freshSaved) {
    return {
      ok: true,
      location: formatGpsLocationLabel(freshSaved.lat, freshSaved.lng),
      method: 'GPS_PUNCH',
      latitude: freshSaved.lat,
      longitude: freshSaved.lng,
      accuracy: freshSaved.accuracy ?? null,
      isFallback: false
    };
  }

  try {
    const isNativePluginAvailable =
      typeof window !== 'undefined' &&
      typeof window.Capacitor?.Plugins?.FieldTracker?.getCurrentLocation === 'function';
    const gps = await raceFirstGpsSuccess([
      getCurrentGPSLocation({ timeout: 1200, enableHighAccuracy: false, maximumAge: 300000 }),
      ...(isNativePluginAvailable ? [tryNativePluginLocation(1200)] : [])
    ]);
    if (gps?.success) {
      return {
        ok: true,
        location: formatGpsLocationLabel(gps.latitude, gps.longitude),
        method: 'GPS_PUNCH',
        latitude: gps.latitude,
        longitude: gps.longitude,
        accuracy: gps.accuracy,
        isFallback: false
      };
    }
    if (gps?.isPermissionDenied || gps?.errorCode === 1) {
      return {
        ok: false,
        reason: 'denied',
        needsAppSettings: true,
        lastKnownFix: readLastRealGpsFix(Infinity),
        error: 'Office/Plant Punch ke liye Location permission zaroori hai. Kripya location access allow karein ("While using the app" ya "Only this time").'
      };
    }
  } catch {}

  return {
    ok: true,
    location: 'Office/Plant Punch (Indoor GPS)',
    method: 'WEB_PUNCH',
    isFallback: true
  };
}

// A device may preview a rule, but the server checks the current profile and geometry again.
export async function prepareAttendancePunch({ tenant, email, tracking, type, cachedCoords, overrideCoords }) {
  const key = 'attendance:fence:' + tenant + ':' + String(email).trim().toLowerCase();
  try {
    const { evaluateFence } = await import('./attendanceGeofence.js');
    let rules;
    if (navigator.onLine !== false) {
      try {
        const { getMyPunchRules } = await import('@/app/actions/attendance');
        const result = await getMyPunchRules(tenant);
        if (!result.success) return { ok: false, error: result.error };
        rules = result.data;
        try { localStorage.setItem(key, JSON.stringify(rules)); } catch {}
      } catch (error) {
        if (navigator.onLine !== false) throw error;
      }
    }
    if (!rules) {
      try { rules = JSON.parse(localStorage.getItem(key)); } catch {}
    }
    const policy = rules?.tracking || tracking || 'PUNCH_ONLY';
    if (policy === 'ATTENDANCE_ONLY') return resolveAttendancePunchGps(policy);
    const settings = rules?.policy;
    const strict = !rules || rules.mode === 'FIELD' || settings?.enable_geofence || settings?.require_gps === 'ON';
    let reason;
    for (let attempt = 0; attempt <= 2; attempt++) {
      let gps;
      if (strict) {
        // Retain native background permission checks for employees on live duty.
        if (!attempt && policy === 'LIVE_TRACKING') {
          const permission = await resolveAttendancePunchGps(policy, { cachedCoords });
          if (!permission.ok) return permission;
        }
        const fix = await getBestHighAccuracyGPS({
          timeoutMs: 8000,
          targetAccuracy: Number(settings?.accuracy_m) || 50,
          maxAgeMs: (Number(settings?.freshness_s) || 30) * 1000
        });
        if (fix.isPermissionDenied) return { ok: false, needsAppSettings: true, error: fix.error };
        gps = { ...fix, ok: fix.success };
      } else {
        gps = overrideCoords?.location && overrideCoords?.method
          ? { ...overrideCoords, ok: true, latitude: overrideCoords.lat, longitude: overrideCoords.lng }
          : await resolveAttendancePunchGps(policy, { cachedCoords });
        if (!gps.ok) return gps;
      }
      const fix = Number.isFinite(gps.latitude) && Number.isFinite(gps.longitude)
        ? { latitude: gps.latitude, longitude: gps.longitude, accuracy: gps.accuracy, timestamp: gps.timestamp } : null;
      let result = rules ? evaluateFence({ ...rules, type, fix, reason, at: Date.now() }) : { ok: !!fix, status: 'RETRY' };
      if (result.status === 'REASON') {
        const { askOutsideReason } = await import('@/components/Attendance/OutsideGeofenceModal');
        reason = await askOutsideReason(result);
        if (!reason) return { ok: false, error: 'Punch cancelled.' };
        result = evaluateFence({ ...rules, type, fix, reason, at: Date.now() });
      }
      if (!result.ok) {
        if (result.status === 'RETRY' && attempt < 2) continue;
        return { ok: false, error: result.error || 'Fresh GPS required for offline verification.', retryGps: result.status === 'RETRY' };
      }
      return { ...gps, ok: true, evidence: { fix, reason },
        location: fix ? 'GPS (' + fix.latitude + ', ' + fix.longitude + ')' : (gps.location || 'Indoor GPS unavailable'),
        method: fix ? 'GPS_PUNCH' : 'WEB_PUNCH' };
    }
  } catch (err) { return { ok: false, error: err.message || 'Unable to verify attendance rules.' }; }
}
