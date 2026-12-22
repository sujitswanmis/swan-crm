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
          resolve({
            success: true,
            latitude,
            longitude,
            accuracy: Math.round(accuracy), // in meters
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
 * Shared 3-tier Smart Attendance GPS resolver across Home Quick Punch & Field Executive App.
 * Honors:
 * - ATTENDANCE_ONLY: instant 0ms web terminal punch
 * - PUNCH_ONLY: blocks if permission denied; allows fast GPS or indoor fallback on timeout
 * - LIVE_TRACKING: requires native "Allow all the time" + GPS toggle ON + real live GPS coords
 */
export async function resolveAttendancePunchGps(trackingPolicy = 'PUNCH_ONLY', { cachedCoords = null } = {}) {
  const policy = trackingPolicy || 'PUNCH_ONLY';
  if (policy === 'ATTENDANCE_ONLY') {
    return { ok: true, location: 'Office Web Terminal', method: 'WEB_PUNCH', isFallback: false };
  }

  try {
    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      const status = await navigator.permissions.query({ name: 'geolocation' });
      if (status?.state === 'denied') {
        if (policy === 'LIVE_TRACKING') {
          return {
            ok: false,
            reason: 'denied',
            needsAppSettings: true,
            error: '🚗 Live Tracking (Field Force) ke liye Location permission anivarya hai. Kripya Phone Settings me "Allow all the time" allow karein.'
          };
        }
        return {
          ok: false,
          reason: 'denied',
          needsAppSettings: true,
          error: 'Office/Plant Punch ke liye Location permission zaroori hai. Kripya location access allow karein ("While using the app" ya "Only this time").'
        };
      }
    }
  } catch {}

  if (policy === 'LIVE_TRACKING') {
    const isNative = typeof window !== 'undefined' && Boolean(window.Capacitor?.isNativePlatform?.());
    if (isNative) {
      try {
        const plugin = window.Capacitor?.Plugins?.FieldTracker;
        const statusFn = plugin?.getStatus || plugin?.getDiagnostics;
        if (plugin && typeof statusFn === 'function') {
          let timer;
          let diag = null;
          try {
            diag = await Promise.race([
              statusFn.call(plugin),
              new Promise((_, reject) => {
                timer = setTimeout(() => reject(new Error('Native status timeout')), 4000);
              })
            ]);
          } finally {
            clearTimeout(timer);
          }
          if (diag?.gpsProviderEnabled === false) {
            return {
              ok: false,
              reason: 'gps_off',
              needsLocationSettings: true,
              error: '📍 Phone ka GPS / Location toggle OFF hai. Live Tracking punch ke liye pehle Phone GPS ON karein aur dobara try karein.'
            };
          }
          if (!(diag?.hasBackgroundLocation === true || diag?.locationMode === 'all_the_time')) {
            return {
              ok: false,
              reason: 'bg_permission',
              needsAppSettings: true,
              error: '🚗 Live Tracking (Field Force) ke liye Phone Settings me Location permission ko "Allow all the time" karna anivarya hai.'
            };
          }
        }
      } catch {}
    }

    const cLat = cachedCoords?.lat;
    const cLng = cachedCoords?.lng;
    const cAge = cachedCoords?.ageMs;
    if (
      cLat != null && cLng != null &&
      Number.isFinite(Number(cLat)) && Number.isFinite(Number(cLng)) &&
      (cAge == null || Number(cAge) < 120000)
    ) {
      return {
        ok: true,
        location: `GPS (${Number(cLat).toFixed(4)}, ${Number(cLng).toFixed(4)})`,
        method: 'GPS_PUNCH',
        latitude: Number(cLat),
        longitude: Number(cLng),
        isFallback: false
      };
    }

    let gps = null;
    try {
      gps = await getCurrentGPSLocation({ timeout: 3000, enableHighAccuracy: true, maximumAge: 60000 });
      if (!gps?.success && !(gps?.isPermissionDenied || gps?.errorCode === 1)) {
        gps = await getCurrentGPSLocation({ timeout: 2200, enableHighAccuracy: false, maximumAge: 180000 });
      }
    } catch {}

    if (gps?.success) {
      return {
        ok: true,
        location: `GPS (${gps.latitude.toFixed(4)}, ${gps.longitude.toFixed(4)})`,
        method: 'GPS_PUNCH',
        latitude: gps.latitude,
        longitude: gps.longitude,
        accuracy: gps.accuracy,
        isFallback: false
      };
    }

    return {
      ok: false,
      reason: gps?.isPositionUnavailable ? 'gps_off' : 'no_gps',
      needsLocationSettings: Boolean(gps?.isPositionUnavailable),
      needsAppSettings: Boolean(gps?.isPermissionDenied),
      error: '🚗 Live Tracking (Field Force) ke liye real GPS location anivarya hai. Kripya Phone GPS ON karein aur "Allow all the time" allow karein.'
    };
  }

  // Tier 2: PUNCH_ONLY (Office/Plant)
  const cLat = cachedCoords?.lat;
  const cLng = cachedCoords?.lng;
  const cAge = cachedCoords?.ageMs;
  if (
    cLat != null && cLng != null &&
    Number.isFinite(Number(cLat)) && Number.isFinite(Number(cLng)) &&
    (cAge == null || Number(cAge) < 300000)
  ) {
    return {
      ok: true,
      location: `GPS (${Number(cLat).toFixed(4)}, ${Number(cLng).toFixed(4)})`,
      method: 'GPS_PUNCH',
      latitude: Number(cLat),
      longitude: Number(cLng),
      isFallback: false
    };
  }

  try {
    const gps = await getCurrentGPSLocation({ timeout: 2000, enableHighAccuracy: false, maximumAge: 300000 });
    if (gps?.success) {
      return {
        ok: true,
        location: `GPS (${gps.latitude.toFixed(4)}, ${gps.longitude.toFixed(4)})`,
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
