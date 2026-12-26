'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { RefreshCw, Download, Sparkles, X, Smartphone, Monitor, Copy, Check, ArrowDown, Zap } from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import { getOfflineRules } from '@/utils/offlineSync';
import { formatAppVersionTag } from '@/config/appReleaseConfig';
import pkg from '../../../package.json';

const BUNDLE_VERSION = String(pkg?.version || '').trim();
const BUNDLE_COMMIT = String(process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA || '').trim();

const DEFAULT_PULL_TO_REFRESH = {
  enabled: true,
  deadZonePx: 78,
  pullThresholdPx: 195,
  minDurationMs: 450,
  minHoldMs: 150
};

const clampPullInt = (raw, fallbackVal, min, max) => {
  if (raw === '' || raw === null || raw === undefined) return fallbackVal;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallbackVal;
};

const getPullRefreshConfig = () => {
  try {
    const cfg = getOfflineRules()?.mobilePullToRefresh || {};
    return {
      enabled: typeof cfg.enabled === 'boolean' ? cfg.enabled : DEFAULT_PULL_TO_REFRESH.enabled,
      deadZonePx: clampPullInt(cfg.deadZonePx, DEFAULT_PULL_TO_REFRESH.deadZonePx, 30, 250),
      pullThresholdPx: clampPullInt(cfg.pullThresholdPx, DEFAULT_PULL_TO_REFRESH.pullThresholdPx, 80, 450),
      minDurationMs: clampPullInt(cfg.minDurationMs, DEFAULT_PULL_TO_REFRESH.minDurationMs, 150, 1500),
      minHoldMs: clampPullInt(cfg.minHoldMs, DEFAULT_PULL_TO_REFRESH.minHoldMs, 0, 1000)
    };
  } catch {
    return DEFAULT_PULL_TO_REFRESH;
  }
};

export default function AppLiveUpdateBanner() {
  const [hasNewVersion, setHasNewVersion] = useState(false);
  const [serverVersion, setServerVersion] = useState('');
  const [hasNewApk, setHasNewApk] = useState(false);
  const [isForceUpgrade, setIsForceUpgrade] = useState(false);
  const [apkInfo, setApkInfo] = useState(null);
  const [hasNewDesktop, setHasNewDesktop] = useState(false);
  const [desktopInfo, setDesktopInfo] = useState(null);
  const [hasNewIos, setHasNewIos] = useState(false);
  const [iosInfo, setIosInfo] = useState(null);
  const [dismissed, setDismissed] = useState(false);
  const [dismissedDesktop, setDismissedDesktop] = useState(false);
  const [dismissedWebUpdate, setDismissedWebUpdate] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [pullProgress, setPullProgress] = useState(0);
  const [isPullRefreshing, setIsPullRefreshing] = useState(false);
  const [isReadyToRefresh, setIsReadyToRefresh] = useState(false);

  const initialVersionRef = useRef('');
  const initialCommitRef = useRef('');
  const lastDetectedKeyRef = useRef('');
  const touchStartYRef = useRef(0);
  const touchStartXRef = useRef(0);
  const touchStartTimeRef = useRef(0);
  const readyStartTimeRef = useRef(0);
  const isPullingRef = useRef(false);
  const isReadyRef = useRef(false);

  // Check server version
  const checkVersion = useCallback(async () => {
    try {
      const res = await fetch('/api/version', {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache', 'Pragma': 'no-cache' }
      });
      if (!res.ok) return;
      const data = await res.json();
      if (!data || !data.version) return;

      const serverVer = String(data.version || '').trim();
      const serverCommit = String(data.commitSha || '').trim();

      if (!initialVersionRef.current) {
        initialVersionRef.current = serverVer;
      }
      if (!initialCommitRef.current && serverCommit) {
        initialCommitRef.current = serverCommit;
      }

      const versionMismatch = Boolean(
        (BUNDLE_VERSION && serverVer && serverVer !== BUNDLE_VERSION) ||
        (initialVersionRef.current && serverVer && serverVer !== initialVersionRef.current)
      );
      const commitMismatch = Boolean(
        (BUNDLE_COMMIT && serverCommit && serverCommit !== BUNDLE_COMMIT) ||
        (initialCommitRef.current && serverCommit && serverCommit !== initialCommitRef.current)
      );

      if (versionMismatch || commitMismatch) {
        const detectedKey = serverCommit ? `${serverVer}#${serverCommit}` : serverVer;
        setServerVersion(serverVer);
        setHasNewVersion(true);
        if (lastDetectedKeyRef.current !== detectedKey) {
          lastDetectedKeyRef.current = detectedKey;
          setDismissedWebUpdate(false);
        }
      }

      // Check if Android native APK needs upgrade
      if (typeof window !== 'undefined' && data.android) {
        const ua = navigator.userAgent || '';
        const cap = window.Capacitor;
        const capPlatform = typeof cap?.getPlatform === 'function' ? String(cap.getPlatform() || '').toLowerCase() : '';
        const isIosDevice = capPlatform === 'ios' || /iPhone|iPad|iPod/i.test(ua);
        const isCapacitor = Boolean(
          (typeof cap?.isNativePlatform === 'function' ? cap.isNativePlatform() : cap?.isNative) ||
          ua.includes('Capacitor')
        );
        const isAndroidWebView = /Android/i.test(ua) && (
          /;\s*wv\)/i.test(ua) ||
          /Version\/[\d.]+/i.test(ua) ||
          /spcworkspace/i.test(ua) ||
          document.referrer.includes('android-app://')
        );
        const isAndroidApp = !isIosDevice && (capPlatform === 'android' || isCapacitor || isAndroidWebView);

        if (isAndroidApp && data.android.latest_version_code) {
          // Query native FieldTracker plugin if available to get TRUE installed versionCode
          let currentCode = Number(window.localStorage?.getItem('spc_android_version_code') || 0);
          try {
            const plugin = window?.Capacitor?.Plugins?.FieldTracker;
            if (plugin && typeof plugin.getStatus === 'function') {
              const st = await plugin.getStatus();
              if (st?.appVersionCode) {
                currentCode = Number(st.appVersionCode);
                window.localStorage?.setItem('spc_android_version_code', String(currentCode));
              }
            }
          } catch {}

          const minSupported = Number(data.android.min_supported_version_code || 10);
          const latestCode = Number(data.android.latest_version_code || 10);

          // Option 1: Force Blocking Upgrade if currentCode < minSupported
          if (currentCode < minSupported) {
            setIsForceUpgrade(true);
            setHasNewApk(true);
            setApkInfo({ ...data.android, currentCode });
          } else if (currentCode < latestCode) {
            // Optional / standard update banner
            setIsForceUpgrade(false);
            setHasNewApk(true);
            setApkInfo({ ...data.android, currentCode });
          } else {
            // App is up to date (v10+)
            setIsForceUpgrade(false);
            setHasNewApk(false);
          }
        }
      }

      // Check if Windows Desktop App needs upgrade
      if (typeof window !== 'undefined' && data.windows) {
        const isDesktop = Boolean(window.desktopApp?.isDesktop);
        if (isDesktop) {
          const installedCode = Number(window.desktopApp?.appVersionCode || 0);
          const minSupportedCode = Number(data.windows.min_supported_version_code || 1);
          const latestCode = Number(data.windows.latest_version_code || 1);
          const installedVer = String(
            window.desktopApp?.appVersion || (installedCode > 0 ? `v${formatAppVersionTag(installedCode)}` : window.desktopApp?.version || 'legacy')
          ).trim();
          const latestTag = formatAppVersionTag(latestCode);
          const targetVer = String(data.windows.latest_version_name || `v${latestTag}`).trim();

          if (installedCode < latestCode) {
            setHasNewDesktop(true);
            setDesktopInfo({
              ...data.windows,
              latestTag,
              targetVer,
              installedVer,
              installedCode,
              isForce: installedCode < minSupportedCode
            });
          } else {
            setHasNewDesktop(false);
            setDesktopInfo(null);
          }
        }
      }

      // Check if iOS Mobile App needs upgrade
      if (typeof window !== 'undefined' && data.ios) {
        const cap = window.Capacitor;
        const isIos = Boolean(
          cap?.getPlatform?.() === 'ios' || /iPhone|iPad|iPod/i.test(navigator.userAgent || '')
        );
        if (isIos && data.ios.latest_version_code) {
          const currentCode = Number(window.localStorage?.getItem('spc_ios_version_code') || 1);
          const latestCode = Number(data.ios.latest_version_code || 1);
          if (currentCode < latestCode) {
            setHasNewIos(true);
            setIosInfo({ ...data.ios, currentCode });
          } else {
            setHasNewIos(false);
          }
        }
      }
    } catch {}
  }, []);

  // Poll version periodically and on window focus/resume
  useEffect(() => {
    const initTimer = setTimeout(checkVersion, 0);
    const interval = setInterval(checkVersion, 180000); // Check every 3 min

    const handleFocus = () => checkVersion();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') checkVersion();
    };

    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibility);

    // Listen for Realtime CRM Live Reload Broadcasts
    try {
      const supabase = createClient();
      const channel = supabase.channel('crm_live_updates');
      channel.on('broadcast', { event: 'crm_force_live_reload' }, (payload) => {
        if (payload?.payload?.version) {
          const pushedVer = String(payload.payload.version).trim();
          setServerVersion(pushedVer);
          setHasNewVersion(true);
          if (lastDetectedKeyRef.current !== pushedVer) {
            lastDetectedKeyRef.current = pushedVer;
            setDismissedWebUpdate(false);
          }
        } else {
          checkVersion();
        }
      }).subscribe();

      return () => {
        clearTimeout(initTimer);
        clearInterval(interval);
        window.removeEventListener('focus', handleFocus);
        document.removeEventListener('visibilitychange', handleVisibility);
        try { supabase.removeChannel(channel); } catch {}
      };
    } catch {
      return () => {
        clearTimeout(initTimer);
        clearInterval(interval);
        window.removeEventListener('focus', handleFocus);
        document.removeEventListener('visibilitychange', handleVisibility);
      };
    }
  }, [checkVersion]);

  // Mobile Pull-to-Refresh Gesture Handler (Deliberate 2-Stage Pull with Anti-Flick Protection)
  useEffect(() => {
    if (typeof window === 'undefined') return;

    let pullConfig = getPullRefreshConfig();

    const resetPullState = () => {
      isPullingRef.current = false;
      isReadyRef.current = false;
      readyStartTimeRef.current = 0;
      touchStartTimeRef.current = 0;
      setPullProgress(0);
      setIsReadyToRefresh(false);
    };

    const syncPullConfig = (e) => {
      if (e && e.type === 'storage' && e.key && e.key !== 'supuja_offline_rules') return;
      pullConfig = getPullRefreshConfig();
      if (!pullConfig.enabled) {
        resetPullState();
      }
    };

    const onTouchStart = (e) => {
      if (!pullConfig.enabled) {
        isPullingRef.current = false;
        isReadyRef.current = false;
        return;
      }
      // Must be at the very top of the window (scrollY <= 0)
      const docTop = window.scrollY || document.documentElement?.scrollTop || document.body?.scrollTop || 0;
      if (docTop <= 0 && e.touches.length === 1) {
        touchStartYRef.current = e.touches[0].clientY;
        touchStartXRef.current = e.touches[0].clientX;
        touchStartTimeRef.current = Date.now();
        readyStartTimeRef.current = 0;
        isPullingRef.current = true;
        isReadyRef.current = false;
      } else {
        isPullingRef.current = false;
        isReadyRef.current = false;
      }
    };

    const onTouchMove = (e) => {
      if (!pullConfig.enabled) {
        if (isPullingRef.current) resetPullState();
        return;
      }
      if (!isPullingRef.current || e.touches.length !== 1) return;

      const docTop = window.scrollY || document.documentElement?.scrollTop || document.body?.scrollTop || 0;
      if (docTop > 0) {
        isPullingRef.current = false;
        isReadyRef.current = false;
        readyStartTimeRef.current = 0;
        setPullProgress(0);
        setIsReadyToRefresh(false);
        return;
      }

      const currentY = e.touches[0].clientY;
      const currentX = e.touches[0].clientX;
      const deltaY = currentY - touchStartYRef.current;
      const deltaX = currentX - touchStartXRef.current;

      // Cancel immediately if user is swiping horizontally (tabs, table scrolling)
      if (Math.abs(deltaX) > Math.abs(deltaY) && Math.abs(deltaX) > 15) {
        isPullingRef.current = false;
        isReadyRef.current = false;
        readyStartTimeRef.current = 0;
        setPullProgress(0);
        setIsReadyToRefresh(false);
        return;
      }

      // Generous dead-zone: movement within deadZonePx is completely ignored (no visual flicker, no reload)
      if (deltaY <= pullConfig.deadZonePx) {
        setPullProgress(0);
        isReadyRef.current = false;
        readyStartTimeRef.current = 0;
        setIsReadyToRefresh(false);
        return;
      }

      // Active pull range beyond deadZonePx up to deadZonePx + pullThresholdPx
      const pullDist = deltaY - pullConfig.deadZonePx;
      const PULL_THRESHOLD = pullConfig.pullThresholdPx;
      const progress = Math.min(100, Math.round((pullDist / PULL_THRESHOLD) * 100));
      setPullProgress(progress);

      const ready = progress >= 100;
      isReadyRef.current = ready;
      setIsReadyToRefresh(ready);

      if (ready) {
        if (!readyStartTimeRef.current) {
          readyStartTimeRef.current = Date.now();
        }
      } else {
        readyStartTimeRef.current = 0;
      }
    };

    const onTouchEnd = async (e) => {
      if (!isPullingRef.current) return;
      isPullingRef.current = false;

      if (!pullConfig.enabled) {
        resetPullState();
        return;
      }

      const wasReady = isReadyRef.current;
      const totalDuration = Date.now() - (touchStartTimeRef.current || 0);
      const holdDuration = readyStartTimeRef.current > 0 ? (Date.now() - readyStartTimeRef.current) : 0;

      isReadyRef.current = false;
      readyStartTimeRef.current = 0;
      touchStartTimeRef.current = 0;
      setPullProgress(0);
      setIsReadyToRefresh(false);

      // ANTI-FLICK (JHATKA) FILTER:
      // 1. Must have reached 100% threshold
      // 2. Gesture must not be a fast jerk (totalDuration >= minDurationMs)
      // 3. User must have held finger at 100% ready state for at least minHoldMs
      // If any condition fails, CANCEL CLEANLY with zero refresh!
      if (!wasReady || totalDuration < pullConfig.minDurationMs || (pullConfig.minHoldMs > 0 && holdDuration < pullConfig.minHoldMs)) {
        return;
      }

      // Only refresh if deliberately pulled and held at 100%
      setIsPullRefreshing(true);
      try {
        if ('caches' in window) {
          const keys = await caches.keys();
          await Promise.all(keys.map(k => caches.delete(k)));
        }
      } catch {}
      setTimeout(() => {
        window.location.reload();
      }, 400);
    };

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('supuja_offline_rules_changed', syncPullConfig);
    window.addEventListener('storage', syncPullConfig);

    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('supuja_offline_rules_changed', syncPullConfig);
      window.removeEventListener('storage', syncPullConfig);
    };
  }, []);

  // Action: 1-Click Reload
  const handleReload = async () => {
    try {
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map(k => caches.delete(k)));
      }
    } catch {}
    window.location.reload();
  };

  // Action: 1-Click Direct Native APK Download (Never navigates main WebView onto .apk binary)
  const handleDownloadApk = (e) => {
    if (e && typeof e.preventDefault === 'function') {
      e.preventDefault();
    }
    const launcherUrl = apkInfo?.download_url || 'https://app.supujacreations.com/api/public/android-apk';
    try {
      const plugin = window?.Capacitor?.Plugins?.FieldTracker;
      if (plugin && typeof plugin.openExternalUrl === 'function') {
        plugin.openExternalUrl({ url: launcherUrl }).catch(() => {});
        return;
      }

      const isCapNative = Boolean(
        window?.Capacitor?.isNativePlatform?.() ||
        (navigator.userAgent || '').includes('Capacitor')
      );
      if (isCapNative && typeof document !== 'undefined') {
        // Trigger Android WebView DownloadListener via hidden iframe so main CRM page never navigates/aborts
        const existing = document.getElementById('spc-apk-dl-frame');
        if (existing) existing.remove();
        const iframe = document.createElement('iframe');
        iframe.id = 'spc-apk-dl-frame';
        iframe.style.display = 'none';
        iframe.src = launcherUrl;
        document.body.appendChild(iframe);
        setTimeout(() => {
          try { iframe.remove(); } catch {}
        }, 15000);
        return;
      }

      const win = window.open(launcherUrl, '_blank', 'noopener,noreferrer');
      if (!win) {
        window.location.assign(launcherUrl);
      }
    } catch {
      try {
        window.open(launcherUrl, '_blank', 'noopener,noreferrer');
      } catch {}
    }
  };

  const handleCopyLink = () => {
    const directUrl = apkInfo?.download_url || 'https://app.supujacreations.com/api/public/android-apk';
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(directUrl);
      } else {
        const input = document.createElement('input');
        input.value = directUrl;
        document.body.appendChild(input);
        input.select();
        document.execCommand('copy');
        document.body.removeChild(input);
      }
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 5000);
    } catch {}
  };

  return (
    <>
      {/* Option 1: Mandatory Full-Screen Blocking Modal when APK < min_supported_version_code (v9) */}
      {isForceUpgrade && apkInfo && (
        <div
          role="dialog"
          aria-modal="true"
          className="crm-saas-modal-backdrop z-[100001] overflow-y-auto bg-slate-950/92 backdrop-blur-md"
        >
          <div className="crm-saas-modal max-h-[94vh] w-full max-w-[440px] overflow-y-auto rounded-[20px] border-2 border-solid border-rose-500/80 px-5 py-7 text-center shadow-2xl">
            {/* Header Icon */}
            <div className="mx-auto mb-3.5 flex h-14 w-14 items-center justify-center rounded-full border border-solid border-rose-500/25 bg-rose-500/15 text-rose-500">
              <Smartphone size={30} />
            </div>

            {/* SECTION 1: Hindi / Hinglish (User-Requested) */}
            <h2 className="m-0 mb-1.5 text-[1.2rem] font-extrabold text-ink">
              🚀 Zaroori App Update Anivarya Hai
            </h2>

            <div className="mb-3 inline-block rounded-full border border-solid border-rose-500/35 bg-rose-500/12 px-3 py-0.5 text-[0.78rem] font-bold text-rose-500 tabular-nums">
              Installed: v{apkInfo.currentCode || '6'} → Required: v{apkInfo.latest_version_code || 9}
            </div>

            <p className="m-0 mb-2 text-left text-[0.84rem] leading-relaxed text-ink/90">
              SPC Workspace ka naya version <strong className="tabular-nums">v{apkInfo.latest_version_code || 9}</strong> release ho chuka hai. Is update mein <strong>kai naye features add kiye gaye hain aur existing features ko upgrade kiya gaya hai.</strong>
            </p>

            <p className="m-0 mb-3.5 text-left text-[0.82rem] leading-relaxed text-muted">
              Behtar performance, faster speed, improved security aur smooth user experience ke liye <strong>naya version install karna anivarya hai.</strong>
            </p>

            {/* DIVIDER / CHANGE LINE */}
            <div className="my-3.5 h-px bg-gradient-to-r from-transparent via-line-strong to-transparent" />

            {/* SECTION 2: English (User-Requested) */}
            <h3 className="m-0 mb-1.5 text-[1.12rem] font-extrabold text-accent">
              🚀 BIG UPDATE IS HERE!
            </h3>

            <div className="mb-2.5 inline-block rounded-full border border-solid border-blue-500/35 bg-blue-500/12 px-3 py-0.5 text-[0.76rem] font-bold text-blue-500 tabular-nums">
              Installed: v{apkInfo.currentCode ?? '?'} → New Version: v{apkInfo.latest_version_code || 10}
            </div>

            <div className="mb-1.5 inline-flex items-center gap-1.5 text-left text-xs font-bold text-ink">
              <Sparkles size={14} className="shrink-0 text-accent" />
              <span>New Features. Smarter Tools. Better Experience!</span>
            </div>

            <p className="m-0 mb-1.5 text-left text-xs leading-relaxed text-muted">
              SPC Workspace is now upgraded with <strong>exciting new features, enhanced functionality, and smoother performance.</strong>
            </p>

            <p className="m-0 mb-4 flex items-center gap-1.5 text-left text-xs font-semibold leading-snug text-ink">
              <Zap size={13} className="shrink-0 text-amber-500" />
              <span>Update now to unlock the latest improvements and continue using the app.</span>
            </p>

            {/* ACTION 1: Download & Update Button (1-Click Direct Download) */}
            <a
              href={apkInfo.download_url || 'https://app.supujacreations.com/api/public/android-apk'}
              target="_blank"
              rel="noopener noreferrer"
              onClick={handleDownloadApk}
              className="mb-2.5 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-br from-rose-600 to-red-700 px-4 py-3.5 text-sm font-extrabold text-white no-underline shadow-lg shadow-rose-600/35 transition-all hover:from-rose-500 hover:to-red-600 active:scale-[0.98] cursor-pointer"
            >
              <Download size={18} />
              <span>DOWNLOAD &amp; UPDATE NOW</span>
            </a>

            {/* ACTION 2: Backup 1-Tap Copy Link Button */}
            <button
              type="button"
              onClick={handleCopyLink}
              className={`mb-3 flex w-full items-center justify-center gap-1.5 rounded-xl border border-solid px-3 py-2.5 text-xs font-bold transition-colors cursor-pointer ${
                copiedLink
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-500'
                  : 'border-line-strong bg-raised text-muted hover:bg-surface hover:text-ink'
              }`}
            >
              {copiedLink ? <><Check size={14} /> Official Link Copied!</> : <><Copy size={14} /> Copy Direct Download Link</>}
            </button>

            {/* Direct Link Readout */}
            <div className="mb-3 break-all text-[0.7rem] text-muted">
              Official URL: <strong className="text-ink">https://app.supujacreations.com/api/public/android-apk</strong>
            </div>

            {/* Footers (User-Requested) */}
            <div className="mb-1 text-[0.74rem] italic text-muted">
              Install hone ke baad app dobara kholein. Yeh screen automatically hat jayegi.
            </div>
            <div className="text-[0.72rem] italic text-muted/85">
              Reopen the app after installing the update.
            </div>
          </div>
        </div>
      )}

      {/* Pull-to-refresh deliberate feedback indicator */}
      {(pullProgress > 0 || isPullRefreshing) && (
        <div
          className={`fixed top-3 left-1/2 -translate-x-1/2 z-[99999] flex items-center gap-2 rounded-full border-[1.5px] border-solid px-4 py-1.5 text-xs font-bold pointer-events-none shadow-lg transition-all whitespace-nowrap tabular-nums ${
            isReadyToRefresh
              ? 'bg-surface border-emerald-500 text-emerald-600'
              : 'bg-surface border-blue-500 text-blue-600'
          }`}
        >
          {isPullRefreshing ? (
            <RefreshCw size={14} className="animate-spin" />
          ) : isReadyToRefresh ? (
            <Check size={14} className="text-emerald-500" />
          ) : (
            <ArrowDown size={14} />
          )}
          <span>
            {isPullRefreshing
              ? 'Workspace refresh ho raha hai...'
              : isReadyToRefresh
                ? 'Chhodein refresh karne ke liye!'
                : `Niche khichein (${pullProgress}%) — Chhodne par cancel`}
          </span>
        </div>
      )}

      {/* Banner 1: Native APK Upgrade Available (Non-blocking for optional updates) */}
      {!dismissed && !isForceUpgrade && hasNewApk && apkInfo && (
        <div className="fixed inset-x-3 sm:inset-x-4 bottom-[calc(16px_+_env(safe-area-inset-bottom,0px))] mx-auto max-w-[480px] z-[99998] flex items-center justify-between gap-3 rounded-xl border border-solid border-white/20 bg-gradient-to-br from-blue-900 to-blue-800 px-4 py-3 text-white shadow-xl">
          <div className="flex items-center gap-2.5 min-w-0">
            <Smartphone size={22} className="text-blue-300 shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-bold truncate tabular-nums">
                Naya Android App Update (v{apkInfo.latest_version_code})
              </div>
              <div className="text-[11px] opacity-85">
                Tap karein turant update install karne ke liye.
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <a
              href={apkInfo.download_url || 'https://app.supujacreations.com/api/public/android-apk'}
              target="_blank"
              rel="noopener noreferrer"
              onClick={handleDownloadApk}
              className="flex items-center gap-1.5 rounded-md bg-white px-3 py-1.5 text-xs font-bold text-blue-800 no-underline shadow-sm transition-colors hover:bg-blue-50"
            >
              <Download size={13} />
              Update
            </a>
            <button
              type="button"
              aria-label="Dismiss update banner"
              onClick={() => setDismissed(true)}
              className="bg-transparent border-0 text-white/75 hover:text-white cursor-pointer p-1"
            >
              <X size={16} />
            </button>
          </div>
        </div>
      )}

      {/* Mandatory Full-Screen Blocking Modal for outdated Windows Desktop App */}
      {hasNewDesktop && desktopInfo?.isForce && (
        <div
          role="dialog"
          aria-modal="true"
          className="crm-saas-modal-backdrop z-[100001] overflow-y-auto bg-slate-950/92 backdrop-blur-md"
        >
          <div className="crm-saas-modal max-h-[94vh] w-full max-w-[440px] overflow-y-auto rounded-[20px] border-2 border-solid border-sky-500/80 px-5 py-7 text-center shadow-2xl">
            <div className="mx-auto mb-3.5 flex h-14 w-14 items-center justify-center rounded-full border border-solid border-sky-500/25 bg-sky-500/15 text-sky-400">
              <Monitor size={30} />
            </div>
            <h2 className="m-0 mb-1.5 text-[1.2rem] font-extrabold text-ink">
              Windows Desktop Update Required
            </h2>
            <div className="mb-3 inline-block rounded-full border border-solid border-sky-500/35 bg-sky-500/12 px-3 py-0.5 text-[0.78rem] font-bold text-sky-400 tabular-nums">
              Installed: {desktopInfo.installedVer} → Latest: v{desktopInfo.latestTag}
            </div>
            {desktopInfo.release_notes && (
              <p className="m-0 mb-4 text-left text-[0.8rem] leading-relaxed text-muted">
                {desktopInfo.release_notes}
              </p>
            )}
            <a
              href={desktopInfo.download_url || '/api/public/desktop-installer'}
              download={`SPC-Workspace-Setup-v${desktopInfo.latestTag}.exe`}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-br from-sky-600 to-blue-700 px-4 py-3.5 text-sm font-extrabold text-white no-underline shadow-lg transition-all hover:from-sky-500 hover:to-blue-600"
            >
              <Download size={18} />
              <span>DOWNLOAD SETUP v{desktopInfo.latestTag}</span>
            </a>
          </div>
        </div>
      )}

      {/* Banner: Windows Desktop Upgrade Available */}
      {!dismissedDesktop && hasNewDesktop && desktopInfo && !desktopInfo.isForce && (
        <div className="fixed inset-x-3 sm:inset-x-4 bottom-[calc(16px_+_env(safe-area-inset-bottom,0px))] mx-auto max-w-[540px] z-[99998] flex items-center justify-between gap-3 rounded-xl border border-solid border-white/20 bg-gradient-to-br from-sky-600 to-sky-700 px-4 py-3 text-white shadow-xl">
          <div className="flex items-center gap-2.5 min-w-0">
            <Monitor size={20} className="text-sky-200 shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-bold truncate tabular-nums">
                Naya Windows Desktop Update ({desktopInfo.targetVer?.startsWith('v') ? desktopInfo.targetVer : `v${desktopInfo.latestTag}`})
              </div>
              <div className="text-[11px] opacity-85 line-clamp-2">
                {desktopInfo.release_notes || 'Performance, security aur desktop features upgrade ke liye download karein.'}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <a
              href={desktopInfo.download_url || '/api/public/desktop-installer'}
              download={`SPC-Workspace-Setup-v${desktopInfo.latestTag}.exe`}
              className="flex items-center gap-1.5 rounded-md bg-white px-3 py-1.5 text-xs font-bold text-sky-800 no-underline shadow-sm transition-colors hover:bg-sky-50"
            >
              <Download size={13} />
              Setup v{desktopInfo.latestTag}
            </a>
            <button
              type="button"
              aria-label="Dismiss desktop update banner"
              onClick={() => setDismissedDesktop(true)}
              className="bg-transparent border-0 text-white/75 hover:text-white cursor-pointer p-1"
            >
              <X size={16} />
            </button>
          </div>
        </div>
      )}

      {/* Banner: iOS App Update Available */}
      {!dismissed && hasNewIos && iosInfo && (
        <div className="fixed inset-x-3 sm:inset-x-4 bottom-[calc(16px_+_env(safe-area-inset-bottom,0px))] mx-auto max-w-[480px] z-[99998] flex items-center justify-between gap-3 rounded-xl border border-solid border-white/20 bg-gradient-to-br from-slate-900 to-slate-800 px-4 py-3 text-white shadow-xl">
          <div className="flex items-center gap-2.5 min-w-0">
            <Smartphone size={20} className="text-slate-300 shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-bold truncate tabular-nums">
                Naya iOS App Update (v{iosInfo.latest_version_name})
              </div>
              <div className="text-[11px] opacity-85">
                Apple App Store par naya update available hai.
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <a
              href={iosInfo.download_url || 'https://apps.apple.com'}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 rounded-md bg-white px-3 py-1.5 text-xs font-bold text-gray-900 no-underline shadow-sm transition-colors hover:bg-gray-100"
            >
              <Download size={13} />
              App Store
            </a>
            <button
              type="button"
              aria-label="Dismiss iOS update banner"
              onClick={() => setDismissed(true)}
              className="bg-transparent border-0 text-white/75 hover:text-white cursor-pointer p-1"
            >
              <X size={16} />
            </button>
          </div>
        </div>
      )}

      {/* Banner 2: Live CRM Web & Policy Hot-Update */}
      {!dismissedWebUpdate && !isForceUpgrade && hasNewVersion && (
        <div className="fixed top-3 inset-x-3 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 max-w-[94vw] sm:max-w-fit z-[99998] flex items-center justify-between sm:justify-center gap-2.5 rounded-full border border-solid border-white/25 bg-gradient-to-br from-emerald-700 to-emerald-600 px-3.5 py-2 text-white shadow-lg">
          <Sparkles size={15} className="text-emerald-200 shrink-0" />
          <span className="text-xs font-semibold truncate tabular-nums">
            Naye Features &amp; Live Update Aaya Hai ({serverVersion || 'vLatest'})!
          </span>
          <button
            type="button"
            onClick={handleReload}
            className="flex items-center gap-1 rounded-full border-0 bg-white px-2.5 py-1 text-[11px] font-bold text-emerald-900 cursor-pointer shrink-0 transition-colors hover:bg-emerald-50"
          >
            <RefreshCw size={12} />
            Refresh Now
          </button>
          <button
            type="button"
            aria-label="Dismiss web update notice"
            onClick={() => setDismissedWebUpdate(true)}
            className="bg-transparent border-0 text-white/80 hover:text-white cursor-pointer p-0.5 flex shrink-0"
          >
            <X size={14} />
          </button>
        </div>
      )}
    </>
  );
}
