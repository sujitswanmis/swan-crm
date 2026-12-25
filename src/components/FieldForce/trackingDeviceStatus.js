const FRESH_MS = 90000;
const clock = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true });
const tones = {
  healthy: { color: '#16a34a', bg: '#f0fdf4', border: '#bbf7d0' },
  warning: { color: '#c2410c', bg: '#fff7ed', border: '#fed7aa' },
  critical: { color: '#b91c1c', bg: '#fef2f2', border: '#fecaca' },
  muted: { color: '#64748b', bg: '#f8fafc', border: '#e2e8f0' },
};
function timestamp(value) {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}
const fresh = (ms, now) => ms != null && now - ms >= -30000 && now - ms <= FRESH_MS;
const state = (code, label, tone, detail = '') => ({ code, label, tone, detail, ...tones[tone], isOff: tone === 'critical' || tone === 'warning' });

function formatNetworkLabel(type, validated) {
  if (type === 'wifi') return validated === false ? 'Wi-Fi (No Internet)' : 'Wi-Fi';
  if (type === 'mobile') return validated === false ? 'Mobile Data (No Net)' : 'Mobile Data';
  if (type === 'ethernet') return 'Ethernet';
  if (type === 'vpn') return 'VPN';
  if (type === 'offline') return 'Offline';
  return 'Online';
}

// Field Force presentation only. GPS absence is never evidence that internet
// was switched off, and an old permission report is never a current diagnosis.
export function deriveTrackingDeviceStatus(base, route, health, nowMs = Date.now()) {
  if (!base?.isToday || base.isShiftCompleted) return base;
  const mobileHealth = /Android|iOS|iPhone|iPad|Mobile/i.test(`${health?.platform || ''} ${health?.platformDetails || ''}`);
  const healthMs = mobileHealth ? timestamp(health?.lastCheckedAt) : null;
  const healthFresh = fresh(healthMs, nowMs);
  const sessionMs = timestamp(route?.mobileSessionLastActive);
  const pingMs = base.lastPingMs;
  const livePing = !route?.lastPing?.is_offline_synced && fresh(pingMs, nowMs);
  const connected = healthFresh || fresh(sessionMs, nowMs) || livePing;
  const lastContact = Math.max(healthMs || 0, sessionMs || 0) || null;
  const rawNetType = (healthFresh && health?.networkType) || route?.lastPing?.network_type || health?.networkType || null;
  const rawBars = healthFresh && health?.signalBars != null ? Number(health.signalBars)
    : route?.lastPing?.signal_bars != null ? Number(route.lastPing.signal_bars)
    : health?.signalBars != null ? Number(health.signalBars) : null;
  const rawDbm = healthFresh && health?.signalDbm != null ? Number(health.signalDbm)
    : route?.lastPing?.signal_dbm != null ? Number(route.lastPing.signal_dbm)
    : health?.signalDbm != null ? Number(health.signalDbm) : null;
  const netLabelBase = rawNetType ? formatNetworkLabel(rawNetType, healthFresh ? health?.internetValidated : undefined) : 'Online';
  const netLabel = rawNetType && rawNetType !== 'offline' && rawBars != null && rawBars >= 0
    ? `${netLabelBase} · ${rawBars}/4`
    : netLabelBase;
  const netTone = rawNetType === 'offline' ? 'warning' : 'healthy';
  const sigDetail = rawDbm != null && Number.isFinite(rawDbm) ? ` (${rawDbm} dBm)` : '';
  const network = connected
    ? {
        ...state('ONLINE', netLabel, netTone, `${netLabelBase}${sigDetail} · Recent mobile heartbeat`),
        networkType: rawNetType,
        signalBars: rawBars,
        signalDbm: rawDbm
      }
    : {
        ...state('UNKNOWN', 'Connection unconfirmed', 'muted', lastContact ? `Last mobile heartbeat: ${clock.format(new Date(lastContact))} IST` : 'No recent mobile heartbeat'),
        networkType: rawNetType,
        signalBars: rawBars,
        signalDbm: rawDbm
      };
  const battPct = (healthFresh && health?.batteryPct != null) ? Number(health.batteryPct) : base.battPct;
  const isCharging = (healthFresh && typeof health?.isCharging === 'boolean') ? health.isCharging : base.isCharging;
  const chargingType = (healthFresh && health?.chargingType) || health?.chargingType || null;
  const isPowerSaveMode = (healthFresh && typeof health?.isPowerSaveMode === 'boolean') ? health.isPowerSaveMode : (typeof health?.isPowerSaveMode === 'boolean' ? health.isPowerSaveMode : null);
  let gps;
  if (healthFresh && (health.hasForegroundLocation === false || health.locationMode === 'denied')) {
    gps = state('PERMISSION_DENIED', 'Location permission denied', 'critical');
  } else if (healthFresh && health.gpsProviderEnabled === false) {
    gps = state('PROVIDER_DISABLED', 'Device GPS OFF', 'warning');
  } else if (healthFresh && (health.locationMode === 'while_using' || (health.hasForegroundLocation === true && health.hasBackgroundLocation === false))) {
    gps = state('BACKGROUND_RESTRICTED', 'Background location restricted', 'warning');
  } else if (livePing) {
    gps = state('ACTIVE', 'GPS active', 'healthy', 'Recent location fix received');
  } else if (healthFresh) {
    gps = state('NO_FIX', health.gpsProviderEnabled === true ? 'GPS ON · waiting for location' : 'GPS signal unavailable', 'warning');
  } else {
    gps = state('UNKNOWN', 'GPS status unconfirmed', 'muted');
  }
  if (healthFresh && !gps.detail) gps.detail = `Reported ${clock.format(new Date(healthMs))} IST`;
  const healthDetail = healthMs != null && healthMs <= nowMs + 30000
    ? `Last device report: ${clock.format(new Date(healthMs))} IST. Current permissions unconfirmed.`
    : 'No current mobile device report. Current permissions unconfirmed.';
  return { ...base, battPct, isCharging, chargingType, isPowerSaveMode, independentTelemetry: true, mobileDataState: network, gpsStatusState: gps,
    deviceHealthFresh: healthFresh, deviceHealthReportedAt: healthMs, deviceHealthDetail: healthDetail,
    headerBadge: { label: gps.label, color: gps.color, dot: gps.color } };
}
