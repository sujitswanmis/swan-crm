import { expandCompanyAliases } from './branchAccess.js';

// Shared by the tester, punch clients and authoritative server validation.
export const geofenceDefaults = {
  enable_geofence: false, require_gps: 'OFF', geofence_mode: 'STRICT_BLOCK',
  applies_to: 'BOTH', hybrid_action: 'REASON', accuracy_m: 50, freshness_s: 30
};
export const workingModes = ['OFFICE', 'HYBRID', 'FIELD'];
export const outsideReasons = ['Customer Visit', 'Vendor Visit', 'Inter-Plant Visit', 'Official Meeting',
  'Business Travel', 'Work From Home', 'Official Outdoor Duty', 'Other'];

const siteKey = value => String(value ?? '').trim().toUpperCase();
const fullBranchCode = /^TNT\d+-B\d+$/;

export function resolveSite(branches, value) {
  const key = siteKey(value);
  if (!key) return null;
  // Only expand an old name to a complete tenant-qualified code in the supplied list.
  // An explicit code must never match a display name or a different plant's alias.
  const explicit = fullBranchCode.test(key);
  const codes = explicit ? [key] : expandCompanyAliases(key).map(siteKey).filter(v => fullBranchCode.test(v));
  const matches = branches.filter(site => {
    if (!site || site.is_active === false) return false;
    const code = siteKey(site.branch_code);
    const tenant = siteKey(site.tenant_code);
    if (tenant && !code.startsWith(tenant + '-B')) return false;
    if (codes.includes(code)) return true;
    return !explicit && [site.custom_code, site.legacy_code, site.branch_name].some(v => siteKey(v) === key);
  });
  return matches.length === 1 ? matches[0] : null;
}

export function validateSettings(value) {
  const settings = {};
  for (const key of Object.keys(geofenceDefaults)) settings[key] = value[key] ?? geofenceDefaults[key];
  if (typeof settings.enable_geofence !== 'boolean' ||
    !['OFF','AUTO','ON'].includes(settings.require_gps) ||
    !['STRICT_BLOCK','FLAG_OUTSIDE'].includes(settings.geofence_mode) ||
    !['BOTH','IN','OUT'].includes(settings.applies_to) ||
    !['REASON','FLAG'].includes(settings.hybrid_action) ||
    !Number.isInteger(settings.accuracy_m) || settings.accuracy_m < 1 || settings.accuracy_m > 1000 ||
    !Number.isInteger(settings.freshness_s) || settings.freshness_s < 1 || settings.freshness_s > 300) {
    throw new Error('Check GPS mode, accuracy (1–1000 m) and freshness (1–300 s).');
  }
  return settings;
}

function coordinates(point) {
  return Number.isFinite(point?.latitude) && Math.abs(point.latitude) <= 90 &&
    Number.isFinite(point.longitude) && Math.abs(point.longitude) <= 180;
}

export function validateCampus(loc) {
  if (!coordinates(loc) || !Number.isInteger(loc.radius_meters) || loc.radius_meters < 20 ||
    loc.radius_meters > 10000 || !String(loc.name || '').trim()) {
    throw new Error('Each campus needs a name, valid coordinates and a radius of 20–10,000 m.');
  }
}

export function rawDistance(a, b) {
  const radians = Math.PI / 180;
  const dLat = (a.latitude - b.latitude) * radians;
  const dLng = (a.longitude - b.longitude) * radians;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * radians) *
    Math.cos(b.latitude * radians) * Math.sin(dLng / 2) ** 2;
  return 12742000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

const deny = (error, status = 'BLOCKED', details = {}) => ({ ...details, ok: false, status, error });
export function evaluateFence({ policy, mode, tracking, type, fix, at, reason, legacy = false }) {
  const p = { ...geofenceDefaults, ...policy };
  if (tracking === 'ATTENDANCE_ONLY') return { ok: true, status: 'NO_GPS' };
  const field = mode === 'FIELD';
  const applies = !field && p.enable_geofence && (p.applies_to === 'BOTH' || p.applies_to === type);
  const mandatory = field || tracking === 'LIVE_TRACKING' || p.require_gps === 'ON' ||
    (applies && (!legacy || p.geofence_mode === 'STRICT_BLOCK'));
  if (!coordinates(fix)) return mandatory ? deny('GPS required. Enable location and retry.', 'RETRY')
    : { ok: true, status: 'GPS_UNAVAILABLE' };
  const accuracy = fix.accuracy;
  const info = { accuracy, timestamp: fix.timestamp, latitude: fix.latitude, longitude: fix.longitude };
  if ((applies || field || p.require_gps === 'ON') &&
    (!Number.isFinite(accuracy) || accuracy < 0 || accuracy > p.accuracy_m ||
     !Number.isFinite(fix.timestamp) || !Number.isFinite(at) || at - fix.timestamp > p.freshness_s * 1000 ||
     fix.timestamp > at + 5000)) {
    return deny('GPS is stale or imprecise. Move to a clear area and retry.', 'RETRY', info);
  }
  if (!applies) return { ...info, ok: true, status: field ? 'FIELD' : 'GPS' };
  const candidates = (p.geofence_locations || []).filter(loc => loc.is_active !== false);
  if (!candidates.length) return deny('No active campus for this work location. Contact your admin.', 'CONFIG');
  let best;
  for (const campus of candidates) {
    validateCampus(campus);
    const distance = rawDistance(fix, campus);
    const margin = campus.radius_meters - distance;
    if (!best || margin > best.margin) best = { ...info, margin, distance, radius: campus.radius_meters,
      name: campus.name, campus_id: campus.id, branch_code: campus.branch_code };
  }
  if (best.margin >= accuracy) return { ...best, ok: true, status: 'INSIDE' };
  if (best.margin >= -accuracy) return deny('GPS uncertainty overlaps the boundary. Retry with a better signal.', 'RETRY', best);
  if (mode === 'HYBRID' && p.hybrid_action === 'REASON') {
    const note = String(reason?.note || '').replace(/[\[\]\r\n]/g, ' ').trim().slice(0, 250);
    if (!outsideReasons.includes(reason?.category) || (reason.category === 'Other' && !note)) {
      return deny('Outside campus. Enter an official reason.', 'REASON', best);
    }
    return { ...best, ok: true, status: 'OUTSIDE', reason: { category: reason.category, note } };
  }
  if (mode === 'HYBRID' || p.geofence_mode === 'FLAG_OUTSIDE') return { ...best, ok: true, status: 'OUTSIDE' };
  return deny('Outside ' + best.name + ' • ' + Math.round(best.distance) + ' m away, allowed ' + best.radius + ' m.', 'BLOCKED', best);
}

export function replayTime(payload, now = Date.now()) {
  const time = payload.out_time || payload.in_time;
  if (Boolean(payload.out_time) === Boolean(payload.in_time) || typeof time !== 'string' ||
    !/(Z|[+-]\d\d:\d\d)$/.test(time) || !Number.isFinite(Date.parse(time)) || Date.parse(time) > now + 5000) {
    throw new Error('Invalid offline punch time. Review required.');
  }
  const date = new Date(time);
  if (new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(date) !== payload.attendance_date) {
    throw new Error('Offline punch date does not match IST. Review required.');
  }
  return date;
}
