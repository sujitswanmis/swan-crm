/**
 * Central Mobile App Release Policy & Device Health Classifier
 *
 * Non-hardcoded governance helper: runtime minimum/latest versions are loaded dynamically
 * from Supabase (`app_release_policies`) or JSON policy store and compared against
 * each field executive's live device telemetry & permission snapshot.
 */

export const DEFAULT_ANDROID_RELEASE_POLICY = {
  platform: 'android',
  latest_version_code: 1302,
  latest_version_name: 'v13.2 (2.5.1824)',
  min_supported_version_code: 1301,
  download_url: 'https://app.supujacreations.com/apps/spcworkspacev13.2.apk',
  release_notes:
    'v13.2: Google FusedLocation + Passive tracking (Xiaomi/Doze fix), strict 45s freshness with real sample timestamps, Wi-Fi/Mobile Data + 0-4 signal bars, battery/charging/power-saver heartbeat, native getCurrentLocation, openExternalUrl, OEM Autostart & Notification settings bridges, safe Android 14/15 boot recovery, non-destructive SQLite upgrade, monochrome tracking icon, FCM token rotation sync, and release WebView hardening.'
};

export const DEFAULT_WINDOWS_RELEASE_POLICY = {
  platform: 'windows',
  latest_version_code: 302,
  latest_version_name: 'v3.2 (2.5.1846)',
  min_supported_version_code: 3,
  download_url: 'https://app.supujacreations.com/api/public/desktop-installer',
  release_notes:
    'v3.2: Official transparent SPC logo & multi-size Windows icon, Ctrl+F Find-in-Page, silent auto-updater, taskbar unread badge, spcworkspace:// deep links, download toast, Ctrl+P print, Back/Forward, encrypted safeStorage autofill, offline/crash recovery, clipboard permissions, Windows Action Center deep-link routing, and tray upgrades (DND, Start with Windows, Quick-Focus hotkey).'
};

export const DEFAULT_IOS_RELEASE_POLICY = {
  platform: 'ios',
  latest_version_code: 1,
  latest_version_name: 'v1.0 (2.5.1486)',
  min_supported_version_code: 1,
  download_url: 'https://app.supujacreations.com/api/public/ios-ipa',
  release_notes:
    'Official SPC Workspace iOS v1.0 (2.5.1486) with branded AppIcon & Splash, native FieldTracker permissions/notifications bridge, and live Web Push.'
};

export const PLATFORM_RELEASE_DEFAULTS = {
  android: DEFAULT_ANDROID_RELEASE_POLICY,
  windows: DEFAULT_WINDOWS_RELEASE_POLICY,
  ios: DEFAULT_IOS_RELEASE_POLICY
};

export const DEVICE_HEALTH_STATUS = {
  HEALTHY: 'HEALTHY',
  NEEDS_PERMISSION_FIX: 'NEEDS_PERMISSION_FIX',
  OUTDATED_APK: 'OUTDATED_APK',
  FORCE_UPGRADE: 'FORCE_UPGRADE',
  BROWSER_ONLY: 'BROWSER_ONLY',
  OFFLINE: 'OFFLINE'
};

export const HEALTH_STATUS_META = {
  HEALTHY: {
    label: 'Tracking Ready',
    shortLabel: 'Ready',
    color: '#15803d',
    bg: '#dcfce7',
    border: '#86efac'
  },
  NEEDS_PERMISSION_FIX: {
    label: 'Permission / Battery Fix Needed',
    shortLabel: 'Fix Permissions',
    color: '#b45309',
    bg: '#fef3c7',
    border: '#fcd34d'
  },
  OUTDATED_APK: {
    label: 'Update Available',
    shortLabel: 'Update APK',
    color: '#1d4ed8',
    bg: '#dbeafe',
    border: '#93c5fd'
  },
  FORCE_UPGRADE: {
    label: 'Old APK (Upgrade Required)',
    shortLabel: 'Old APK',
    color: '#b91c1c',
    bg: '#fee2e2',
    border: '#fca5a5'
  },
  BROWSER_ONLY: {
    label: 'Mobile Web Only (No APK)',
    shortLabel: 'Browser Only',
    color: '#7c2d12',
    bg: '#ffedd5',
    border: '#fdba74'
  },
  OFFLINE: {
    label: 'No Mobile Ping Today',
    shortLabel: 'Offline / Idle',
    color: '#475569',
    bg: '#f1f5f9',
    border: '#cbd5e1'
  }
};

/**
 * Formats an integer build code into the `.1`–`.99` display tag:
 * - Legacy 1..99 -> "1", "3", "13"
 * - Semantic >= 100 (major * 100 + minor) -> "13.1".."13.99", "14.1", "3.1", "1.1"
 */
export function formatAppVersionTag(rawCode) {
  if (rawCode === null || rawCode === undefined || rawCode === '') return '1';
  if (typeof rawCode === 'string') {
    const trimmed = rawCode.trim().replace(/^v/i, '');
    if (/^\d+\.\d+$/.test(trimmed)) return trimmed;
  }
  const n = parseInt(rawCode, 10);
  if (!Number.isFinite(n) || n <= 0) return '1';
  if (n < 100) return String(n);
  const major = Math.floor(n / 100);
  const minor = n % 100;
  return minor === 0 ? String(major) : `${major}.${minor}`;
}

/**
 * Parses a version tag or code ("v13.1", "13.1", "v13", 1301) into its integer build code.
 */
export function parseAppVersionTag(rawTag, fallbackCode = 1) {
  if (typeof rawTag === 'number' && Number.isFinite(rawTag) && rawTag > 0) {
    return Math.floor(rawTag);
  }
  const clean = String(rawTag || '').trim();
  const match = clean.match(/(\d+)(?:\.(\d+))?/);
  if (!match) return Math.max(1, Number(fallbackCode) || 1);
  const major = parseInt(match[1], 10);
  if (!Number.isFinite(major) || major <= 0) return Math.max(1, Number(fallbackCode) || 1);
  if (match[2] !== undefined) {
    const minor = Math.min(99, Math.max(0, parseInt(match[2], 10) || 0));
    if (minor === 0 && major < 100) return major;
    return major * 100 + minor;
  }
  return major;
}

/**
 * Computes the next version (`13 -> 13.1 (1301) .. 13.99 (1399) -> 14 (1400) -> 14.1 (1401)`).
 */
export function getNextAppVersion(currentRaw) {
  const code = parseAppVersionTag(currentRaw, 1);
  let major;
  let minor;
  if (code < 100) {
    major = code;
    minor = 1;
  } else {
    major = Math.floor(code / 100);
    const curMinor = code % 100;
    if (curMinor >= 99) {
      major += 1;
      minor = 0;
    } else {
      minor = curMinor + 1;
    }
  }
  const nextCode = major * 100 + minor;
  const versionTag = minor === 0 ? String(major) : `${major}.${minor}`;
  return {
    versionCode: nextCode,
    versionTag,
    label: `v${versionTag}`
  };
}

export function sanitizeReleasePolicy(raw = {}, defaultPlatform = 'android') {
  const platform = String(raw?.platform || defaultPlatform || 'android').trim().toLowerCase();
  const fallback = PLATFORM_RELEASE_DEFAULTS[platform] || DEFAULT_ANDROID_RELEASE_POLICY;

  const latestCode = Math.max(1, parseInt(raw?.latest_version_code ?? fallback.latest_version_code, 10) || 1);
  const minCode = Math.max(
    1,
    Math.min(latestCode, parseInt(raw?.min_supported_version_code ?? fallback.min_supported_version_code, 10) || 1)
  );
  return {
    platform,
    latest_version_code: latestCode,
    latest_version_name: String(raw?.latest_version_name || fallback.latest_version_name).trim(),
    min_supported_version_code: minCode,
    download_url: String(raw?.download_url || fallback.download_url).trim() || fallback.download_url,
    release_notes: String(raw?.release_notes || fallback.release_notes).trim(),
    updated_by: raw?.updated_by || null,
    updated_at: raw?.updated_at || null
  };
}

export function normalizeLocationMode(snapshot = {}) {
  const explicit = String(snapshot?.location_mode || snapshot?.locationMode || '').toLowerCase().trim();
  if (['all_the_time', 'while_using', 'denied', 'browser'].includes(explicit)) {
    return explicit;
  }
  const hasBg = snapshot?.has_background_location ?? snapshot?.hasBackgroundLocation;
  const hasFg = snapshot?.has_foreground_location ?? snapshot?.hasForegroundLocation;
  if (hasBg === true) return 'all_the_time';
  if (hasFg === true) return 'while_using';
  if (hasFg === false) return 'denied';
  return 'unknown';
}

/**
 * Evaluates an employee's device telemetry record against active multi-platform release policies.
 * Supports Android APK, Windows Desktop (.exe), iOS App, Mobile Web, and Desktop Web sessions.
 */
export function classifyDeviceHealth(record = null, policyInput = DEFAULT_ANDROID_RELEASE_POLICY, allPoliciesInput = null) {
  const androidPolicy = sanitizeReleasePolicy(policyInput?.android || policyInput, 'android');
  const windowsPolicy = sanitizeReleasePolicy(allPoliciesInput?.windows || policyInput?.windows || DEFAULT_WINDOWS_RELEASE_POLICY, 'windows');
  const iosPolicy = sanitizeReleasePolicy(allPoliciesInput?.ios || policyInput?.ios || DEFAULT_IOS_RELEASE_POLICY, 'ios');

  if (!record) {
    return {
      status: DEVICE_HEALTH_STATUS.OFFLINE,
      issues: ['No app or browser session telemetry recorded yet'],
      issueSummary: 'No device telemetry recorded yet',
      isNativeAndroid: false,
      needsApkInstall: false,
      needsApkUpgrade: false,
      needsPermissionFix: false,
      locationMode: 'unknown'
    };
  }

  const platformStr = String(record.platform || '').toLowerCase();
  const detailsStr = String(record.platform_details || record.platformDetails || '').toLowerCase();
  const rawCode = record.app_version_code ?? record.appVersionCode;
  const versionCode = rawCode != null && Number.isFinite(Number(rawCode)) ? Number(rawCode) : null;

  const isWindowsApp =
    platformStr === 'windows app' ||
    platformStr.includes('windows') ||
    platformStr === 'macos app' ||
    detailsStr.includes('spc workspace desktop') ||
    detailsStr.includes('electron');

  const isIosApp =
    platformStr === 'ios app' ||
    detailsStr.includes('spc workspace app (ios)') ||
    (detailsStr.includes('capacitor') && detailsStr.includes('ios'));

  const isNativeAndroid =
    !isWindowsApp &&
    !isIosApp &&
    (platformStr.includes('android') ||
      detailsStr.includes('spc workspace apk') ||
      detailsStr.includes('capacitor') ||
      versionCode != null);

  const isMobileWeb =
    !isNativeAndroid &&
    !isWindowsApp &&
    !isIosApp &&
    (detailsStr.includes('mobile') ||
      detailsStr.includes('android') ||
      detailsStr.includes('iphone') ||
      detailsStr.includes('ipad') ||
      detailsStr.includes('ipod') ||
      detailsStr.includes('pwa') ||
      record.location_mode === 'browser' ||
      record.locationMode === 'browser');

  const isDesktopWeb =
    !isNativeAndroid &&
    !isWindowsApp &&
    !isIosApp &&
    !isMobileWeb &&
    (platformStr.includes('web') ||
      detailsStr.includes('chrome') ||
      detailsStr.includes('edge') ||
      detailsStr.includes('firefox') ||
      detailsStr.includes('safari') ||
      detailsStr.includes('windows') ||
      detailsStr.includes('macos'));

  if (isWindowsApp) {
    const issues = [];
    const latestWinTag = formatAppVersionTag(windowsPolicy.latest_version_code);
    const minWinTag = formatAppVersionTag(windowsPolicy.min_supported_version_code);
    const curWinTag = versionCode != null ? formatAppVersionTag(versionCode) : null;
    const needsForce = versionCode == null || versionCode < windowsPolicy.min_supported_version_code;
    const needsOptional = !needsForce && versionCode < windowsPolicy.latest_version_code;
    if (versionCode == null) {
      issues.push(`Legacy Desktop build — update to v${latestWinTag}`);
    } else if (needsForce) {
      issues.push(`Unsupported Desktop v${curWinTag} — minimum v${minWinTag} required`);
    } else if (needsOptional) {
      issues.push(`Desktop v${curWinTag} behind latest v${latestWinTag}`);
    }
    return {
      status: needsForce
        ? DEVICE_HEALTH_STATUS.FORCE_UPGRADE
        : needsOptional
          ? DEVICE_HEALTH_STATUS.OUTDATED_APK
          : DEVICE_HEALTH_STATUS.HEALTHY,
      issues,
      issueSummary: issues.length > 0 ? issues.join(' • ') : `Windows Desktop v${curWinTag} up-to-date`,
      isNativeAndroid: false,
      needsApkInstall: false,
      needsApkUpgrade: needsForce || needsOptional,
      needsPermissionFix: false,
      locationMode: 'unknown',
      versionCode
    };
  }

  if (isIosApp) {
    const issues = [];
    const latestIosTag = formatAppVersionTag(iosPolicy.latest_version_code);
    const minIosTag = formatAppVersionTag(iosPolicy.min_supported_version_code);
    const curIosTag = versionCode != null ? formatAppVersionTag(versionCode) : '?';
    const needsForce = versionCode == null || versionCode < iosPolicy.min_supported_version_code;
    const needsOptional = !needsForce && versionCode < iosPolicy.latest_version_code;
    if (needsForce) {
      issues.push(`Unsupported iOS v${curIosTag} — minimum v${minIosTag} required`);
    } else if (needsOptional) {
      issues.push(`iOS v${curIosTag} behind latest v${latestIosTag}`);
    }
    return {
      status: needsForce
        ? DEVICE_HEALTH_STATUS.FORCE_UPGRADE
        : needsOptional
          ? DEVICE_HEALTH_STATUS.OUTDATED_APK
          : DEVICE_HEALTH_STATUS.HEALTHY,
      issues,
      issueSummary: issues.length > 0 ? issues.join(' • ') : `iOS App v${curIosTag} up-to-date`,
      isNativeAndroid: false,
      needsApkInstall: false,
      needsApkUpgrade: needsForce || needsOptional,
      needsPermissionFix: false,
      locationMode: normalizeLocationMode(record),
      versionCode
    };
  }

  if (!isNativeAndroid) {
    if (isMobileWeb) {
      return {
        status: DEVICE_HEALTH_STATUS.BROWSER_ONLY,
        issues: ['Using Mobile Browser instead of Android APK (screen lock stops background GPS)'],
        issueSummary: 'Mobile browser session detected — install Android APK for background tracking',
        isNativeAndroid: false,
        needsApkInstall: true,
        needsApkUpgrade: false,
        needsPermissionFix: false,
        locationMode: 'browser'
      };
    }
    if (isDesktopWeb) {
      return {
        status: DEVICE_HEALTH_STATUS.OFFLINE,
        issues: ['Active on Desktop Web Browser (no native Mobile/Desktop App telemetry)'],
        issueSummary: `Desktop Web Browser (${record.platform_details || record.platformDetails || 'Browser'})`,
        isNativeAndroid: false,
        needsApkInstall: false,
        needsApkUpgrade: false,
        needsPermissionFix: false,
        locationMode: 'unknown'
      };
    }
    return {
      status: DEVICE_HEALTH_STATUS.OFFLINE,
      issues: ['No active mobile device detected (desktop session only)'],
      issueSummary: 'No mobile device session detected',
      isNativeAndroid: false,
      needsApkInstall: false,
      needsApkUpgrade: false,
      needsPermissionFix: false,
      locationMode: 'unknown'
    };
  }

  const locationMode = normalizeLocationMode(record);
  const batteryUnrestricted = record.battery_unrestricted ?? record.batteryUnrestricted;
  const notificationsEnabled = record.notifications_enabled ?? record.notificationsEnabled;
  const gpsProviderEnabled = record.gps_provider_enabled ?? record.gpsProviderEnabled;

  const issues = [];
  const latestAndroidTag = formatAppVersionTag(androidPolicy.latest_version_code);
  const minAndroidTag = formatAppVersionTag(androidPolicy.min_supported_version_code);
  const curAndroidTag = versionCode != null ? formatAppVersionTag(versionCode) : null;
  if (versionCode == null) {
    issues.push(`Old APK (<= v3 legacy build) — update to v${latestAndroidTag}`);
  } else if (versionCode < androidPolicy.min_supported_version_code) {
    issues.push(`Unsupported APK v${curAndroidTag} — minimum v${minAndroidTag} required`);
  } else if (versionCode < androidPolicy.latest_version_code) {
    issues.push(`APK v${curAndroidTag} behind latest v${latestAndroidTag}`);
  }

  let hasPermissionBlocker = false;
  if (locationMode === 'denied') {
    issues.push('Location permission DENIED');
    hasPermissionBlocker = true;
  } else if (locationMode === 'while_using') {
    issues.push('At official work start time, app permission "Allow all the time" is mandatory');
    hasPermissionBlocker = true;
  }

  if (gpsProviderEnabled === false) {
    issues.push('Device GPS / Location toggle is OFF');
    hasPermissionBlocker = true;
  }
  if (batteryUnrestricted === false) {
    issues.push('Battery optimization enabled (OS may kill background GPS)');
    hasPermissionBlocker = true;
  }
  if (notificationsEnabled === false) {
    issues.push('App notifications disabled');
  }

  const needsForceUpgrade = versionCode == null || versionCode < androidPolicy.min_supported_version_code;
  const needsOptionalUpgrade = !needsForceUpgrade && versionCode < androidPolicy.latest_version_code;

  let status = DEVICE_HEALTH_STATUS.HEALTHY;
  if (needsForceUpgrade) {
    status = DEVICE_HEALTH_STATUS.FORCE_UPGRADE;
  } else if (hasPermissionBlocker) {
    status = DEVICE_HEALTH_STATUS.NEEDS_PERMISSION_FIX;
  } else if (needsOptionalUpgrade) {
    status = DEVICE_HEALTH_STATUS.OUTDATED_APK;
  }

  return {
    status,
    issues,
    issueSummary: issues.length > 0 ? issues.join(' • ') : 'All permissions, battery, and APK version healthy',
    isNativeAndroid: true,
    needsApkInstall: false,
    needsApkUpgrade: needsForceUpgrade || needsOptionalUpgrade,
    needsPermissionFix: hasPermissionBlocker,
    locationMode,
    versionCode
  };
}
