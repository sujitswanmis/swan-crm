/**
 * Pure session & device concurrency policy helpers.
 * - Single-device logout: matches exact [SID:xxxxxx], never kicks unrelated tagged devices.
 * - Max 3 active devices per user.
 * - Max 1 active Mobile device per user (prevents concurrent Live GPS / TA-DA conflict).
 */

export const MAX_ACTIVE_DEVICES = 3;
export const MAX_ACTIVE_MOBILE_DEVICES = 1;

const MOBILE_DEVICE_REGEX = /Android|iPhone|iPad|iPod|Mobile|SPC Workspace APK|; wv\)/i;
const DEVICE_SID_REGEX = /\s*\[SID:([A-Za-z0-9_-]+)\]\s*/i;
const VALID_SID_REGEX = /^[A-Za-z0-9_-]{4,16}$/;

export function isMobileSessionDevice(deviceStr = '') {
  return MOBILE_DEVICE_REGEX.test(String(deviceStr || ''));
}

export function getSessionBucket(deviceStr = '') {
  return isMobileSessionDevice(deviceStr) ? 'mobile' : 'desktop';
}

export function extractSidFromDevice(deviceStr = '') {
  const match = String(deviceStr || '').match(DEVICE_SID_REGEX);
  return match ? match[1].toUpperCase() : null;
}

export function normalizeSidParam(rawSid = '') {
  const cleaned = String(rawSid || '').trim();
  if (!cleaned || !VALID_SID_REGEX.test(cleaned)) return '';
  return cleaned.toUpperCase();
}

/**
 * Select ONLY the session row ID(s) to mark inactive when the user logs out from one device.
 */
export function selectSessionIdsToCloseOnLogout(activeRows = [], { sid = '', userAgent = '' } = {}) {
  if (!Array.isArray(activeRows) || activeRows.length === 0) return [];

  const normalizedSid = normalizeSidParam(sid);
  const bucket = getSessionBucket(userAgent);

  if (normalizedSid) {
    const exactMatches = activeRows
      .filter((r) => extractSidFromDevice(r?.device) === normalizedSid)
      .map((r) => r.id)
      .filter((id) => id !== undefined && id !== null);
    if (exactMatches.length > 0) return exactMatches;

    // Fallback: close ONLY untagged legacy rows in the same bucket (never touch other tagged devices)
    return activeRows
      .filter((r) => !extractSidFromDevice(r?.device) && getSessionBucket(r?.device) === bucket)
      .map((r) => r.id)
      .filter((id) => id !== undefined && id !== null);
  }

  // No SID provided: prefer untagged rows in the same bucket
  const untaggedSameBucket = activeRows
    .filter((r) => !extractSidFromDevice(r?.device) && getSessionBucket(r?.device) === bucket)
    .map((r) => r.id)
    .filter((id) => id !== undefined && id !== null);
  if (untaggedSameBucket.length > 0) return untaggedSameBucket;

  // If there is strictly 1 active row in this bucket, safe to close it
  const sameBucket = activeRows.filter((r) => getSessionBucket(r?.device) === bucket);
  if (sameBucket.length === 1 && sameBucket[0]?.id !== undefined && sameBucket[0]?.id !== null) {
    return [sameBucket[0].id];
  }

  // Ambiguous across multiple tagged devices — never kick unrelated devices
  return [];
}

/**
 * Select excess active session row IDs to evict on login/activation.
 * Guarantees:
 * - Current session is NEVER evicted.
 * - At most `maxMobileDevices` (default 1) mobile sessions remain active.
 * - At most `maxDevices` (default 3) total sessions remain active.
 * - Oldest excess sessions are evicted first.
 */
export function selectSessionIdsToEvictOnLogin(
  activeRows = [],
  {
    currentSessionId = null,
    currentDevice = '',
    maxDevices = MAX_ACTIVE_DEVICES,
    maxMobileDevices = MAX_ACTIVE_MOBILE_DEVICES
  } = {}
) {
  if (!Array.isArray(activeRows) || activeRows.length === 0) return [];

  const currentSid = extractSidFromDevice(currentDevice);
  const isCurrentRow = (r) => {
    if (currentSessionId !== null && currentSessionId !== undefined && r?.id === currentSessionId) {
      return true;
    }
    if (currentSid && extractSidFromDevice(r?.device) === currentSid) {
      return true;
    }
    return false;
  };

  const currentRows = [];
  const otherRows = [];
  for (const row of activeRows) {
    if (!row) continue;
    if (isCurrentRow(row)) {
      currentRows.push(row);
    } else {
      otherRows.push(row);
    }
  }

  otherRows.sort((a, b) => {
    const aMs = a?.last_active ? Date.parse(a.last_active) : 0;
    const bMs = b?.last_active ? Date.parse(b.last_active) : 0;
    return (Number.isFinite(bMs) ? bMs : 0) - (Number.isFinite(aMs) ? aMs : 0);
  });

  // Sort currentRows newest-first too in case duplicate rows share a SID
  currentRows.sort((a, b) => {
    const aMs = a?.last_active ? Date.parse(a.last_active) : 0;
    const bMs = b?.last_active ? Date.parse(b.last_active) : 0;
    return (Number.isFinite(bMs) ? bMs : 0) - (Number.isFinite(aMs) ? aMs : 0);
  });

  const ordered = [...currentRows, ...otherRows];
  const kept = [];
  const evictIds = [];
  let mobileCount = 0;

  for (const row of ordered) {
    const rowIsCurrent =
      currentSessionId !== null && currentSessionId !== undefined && row.id === currentSessionId;
    const rowIsMobile = isMobileSessionDevice(row.device);

    if (rowIsCurrent) {
      kept.push(row);
      if (rowIsMobile) mobileCount += 1;
      continue;
    }

    if (kept.length >= maxDevices) {
      if (row.id !== undefined && row.id !== null) evictIds.push(row.id);
    } else if (rowIsMobile && mobileCount >= maxMobileDevices) {
      if (row.id !== undefined && row.id !== null) evictIds.push(row.id);
    } else {
      kept.push(row);
      if (rowIsMobile) mobileCount += 1;
    }
  }

  return evictIds;
}

/**
 * Select all active session IDs EXCEPT the current device.
 */
export function selectOtherSessionIds(activeRows = [], currentDevice = '') {
  if (!Array.isArray(activeRows) || activeRows.length === 0) return [];

  const currentSid = extractSidFromDevice(currentDevice);
  const currentDeviceStr = String(currentDevice || '');

  return activeRows
    .filter((r) => {
      if (!r || r.id === undefined || r.id === null) return false;
      if (currentSid) {
        return extractSidFromDevice(r.device) !== currentSid;
      }
      if (currentDeviceStr) {
        return String(r.device || '') !== currentDeviceStr;
      }
      return true;
    })
    .map((r) => r.id);
}
