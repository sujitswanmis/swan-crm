'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, X, CheckCircle2, Smartphone, Share } from 'lucide-react';

const SYNC_TTL_MS = 12 * 60 * 60 * 1000; // Re-verify push token in DB every 12 hours
const BANNER_DISMISS_MS = 3 * 24 * 60 * 60 * 1000; // 3 days cooldown if user dismisses

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function detectPushEnvironment() {
  if (typeof window === 'undefined') {
    return { kind: 'ssr', isWindowsDesktop: false, isAndroidApk: false, isIosNative: false, isIOS: false, isStandalone: false };
  }
  const ua = navigator.userAgent || '';
  const isWindowsDesktop = Boolean(window.desktopApp?.isDesktop);
  const capPlat = typeof window.Capacitor?.getPlatform === 'function'
    ? String(window.Capacitor.getPlatform() || '').toLowerCase()
    : '';
  const hasNativeCap = Boolean(
    window.Capacitor?.isNativePlatform?.() || window.Capacitor?.Plugins?.FieldTracker
  );
  const isIOS =
    capPlat === 'ios' ||
    /iPad|iPhone|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isIosNative = hasNativeCap && isIOS;
  const isAndroidApk = hasNativeCap && !isIOS;
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
    window.navigator?.standalone === true;

  let kind = 'web';
  if (isWindowsDesktop) kind = 'windows_desktop';
  else if (isAndroidApk) kind = 'android_apk';
  else if (isIosNative) kind = 'ios_native';
  else if (isIOS && isStandalone) kind = 'ios_pwa';
  else if (isIOS) kind = 'ios_safari';

  return { kind, isWindowsDesktop, isAndroidApk, isIosNative, isIOS, isStandalone };
}

function getLastSyncRecord(key) {
  try {
    const raw = window.localStorage?.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function setLastSyncRecord(key, sig) {
  try {
    window.localStorage?.setItem(key, JSON.stringify({ sig, at: Date.now() }));
  } catch {}
}

export async function syncUnifiedPushSubscription({
  userId,
  company = 'TNT00001',
  force = false
} = {}) {
  if (typeof window === 'undefined') {
    return { status: 'unsupported', registered: false };
  }
  const effectiveUserId = userId || window.localStorage?.getItem('spc_last_push_uid') || '';
  if (!effectiveUserId) {
    return { status: 'unsupported', registered: false };
  }

  const env = detectPushEnvironment();

  // 1. Windows Electron Desktop uses native OS Action Center IPC instead of Chromium FCM PushManager
  if (env.isWindowsDesktop) {
    return { status: 'granted', platform: 'windows_desktop', registered: true, nativeDesktop: true };
  }

  // 2. Native Capacitor Apps (Android APK v12+ with FCM OR iOS App with UNUserNotificationCenter)
  if (env.isAndroidApk || env.isIosNative) {
    const plugin = window.Capacitor?.Plugins?.FieldTracker;
    if (!plugin) return { status: 'unsupported', platform: env.kind, registered: false };

    let notifGranted = true;
    try {
      if (typeof plugin.checkModulePermissions === 'function') {
        const snap = await plugin.checkModulePermissions({ permissions: ['notifications'] });
        notifGranted = Boolean(snap?.statuses?.notifications?.granted);
      } else if (typeof plugin.getStatus === 'function') {
        const st = await plugin.getStatus();
        notifGranted = st?.notificationsEnabled !== false;
      }
    } catch {}

    let tokenSynced = false;
    if (env.isAndroidApk && typeof plugin.getFcmToken === 'function') {
      try {
        const [fcmRes, st] = await Promise.all([
          plugin.getFcmToken(),
          typeof plugin.getStatus === 'function' ? plugin.getStatus().catch(() => null) : Promise.resolve(null)
        ]);
        const fcmToken = fcmRes?.token;
        if (fcmToken) {
          const syncKey = `spc_fcm_sync_v2_${effectiveUserId}`;
          const appVer = st?.appVersionCode ?? '';
          const sig = `${fcmToken}::${appVer}`;
          const prev = getLastSyncRecord(syncKey);
          const needsPost = force || !prev || prev.sig !== sig || (Date.now() - Number(prev.at || 0)) > SYNC_TTL_MS;
          if (needsPost) {
            const regRes = await fetch('/api/push/register', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                fcmToken,
                company,
                platform: 'android',
                appVersionCode: st?.appVersionCode ?? null,
                deviceModel: st?.deviceModel ?? null
              })
            });
            if (regRes.ok) {
              setLastSyncRecord(syncKey, sig);
              tokenSynced = true;
            }
          } else {
            tokenSynced = true;
          }
        }
      } catch {}
    }

    return {
      status: notifGranted ? 'granted' : 'prompt',
      platform: env.isIosNative ? 'ios_app' : 'android',
      registered: env.isIosNative ? notifGranted : tokenSynced
    };
  }

  // 3. iOS Safari browser tab (must be installed to Home Screen for Apple background Web Push)
  if (env.kind === 'ios_safari' && (!('Notification' in window) || !('PushManager' in window))) {
    return { status: 'ios_needs_pwa', platform: 'ios_safari', registered: false };
  }

  // 4. Standard Web Browsers (Chrome, Edge, Firefox) & iOS 16.4+ Standalone PWA
  if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    if (env.isIOS && !env.isStandalone) {
      return { status: 'ios_needs_pwa', platform: 'ios_safari', registered: false };
    }
    return { status: 'unsupported', platform: 'web', registered: false };
  }

  const perm = Notification.permission;
  if (perm !== 'granted') {
    return {
      status: perm === 'denied' ? 'denied' : 'prompt',
      platform: env.kind,
      registered: false
    };
  }

  try {
    let registration = await navigator.serviceWorker.getRegistration('/');
    if (!registration) {
      registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    }
    await navigator.serviceWorker.ready;

    let vapidPublicKey = String(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || '').trim();
    if (!vapidPublicKey) {
      const cfgRes = await fetch('/api/push/register', { cache: 'no-store' }).catch(() => null);
      const cfgJson = cfgRes && cfgRes.ok ? await cfgRes.json().catch(() => null) : null;
      vapidPublicKey = String(cfgJson?.vapidPublicKey || '').trim();
    }
    if (!vapidPublicKey) {
      return { status: 'granted', platform: env.kind, registered: false, reason: 'Missing VAPID key' };
    }

    let sub = await registration.pushManager.getSubscription();
    if (!sub) {
      sub = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey)
      });
    }

    const subJson = typeof sub.toJSON === 'function' ? sub.toJSON() : JSON.parse(JSON.stringify(sub));
    const syncKey = `spc_webpush_sync_${effectiveUserId}`;
    const sig = `${subJson?.endpoint || ''}::${subJson?.keys?.p256dh || ''}`;
    const prev = getLastSyncRecord(syncKey);

    if (force || !prev || prev.sig !== sig || (Date.now() - Number(prev.at || 0)) > SYNC_TTL_MS) {
      const regRes = await fetch('/api/push/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subscription: subJson,
          company,
          platform: env.kind === 'ios_pwa' ? 'ios_pwa' : 'web',
          deviceModel: String(navigator.userAgent || '').slice(0, 120)
        })
      });
      if (regRes.ok) {
        setLastSyncRecord(syncKey, sig);
      }
    }

    return { status: 'granted', platform: env.kind, registered: true };
  } catch (err) {
    console.warn('[PushNotificationBridge] Web push sync notice:', err?.message || err);
    return { status: 'granted', platform: env.kind, registered: false, error: err?.message };
  }
}

export async function requestEnableUnifiedNotifications({ userId, company = 'TNT00001' } = {}) {
  if (typeof window === 'undefined') return { status: 'unsupported' };
  const env = detectPushEnvironment();

  if (env.isWindowsDesktop) {
    window.desktopApp?.showNotification?.({
      title: '🔔 SPC Workspace Alerts Active',
      body: 'Windows Action Center notifications are enabled for your account.'
    })?.catch?.(() => {});
    return { status: 'granted', platform: 'windows_desktop', registered: true };
  }

  if (env.isAndroidApk || env.isIosNative) {
    const plugin = window.Capacitor?.Plugins?.FieldTracker;
    if (plugin) {
      try {
        if (typeof plugin.requestModulePermissions === 'function') {
          const reqRes = await plugin.requestModulePermissions({ permissions: ['notifications'] });
          const granted = Boolean(reqRes?.statuses?.notifications?.granted);
          if (!granted && reqRes?.requiresAppSettings && typeof plugin.openAppSettings === 'function') {
            await plugin.openAppSettings();
          }
        } else if (typeof plugin.openAppSettings === 'function') {
          await plugin.openAppSettings();
        }
      } catch {}
    }
    return syncUnifiedPushSubscription({ userId, company, force: true });
  }

  if (env.kind === 'ios_safari' && (!('Notification' in window) || !('PushManager' in window))) {
    return { status: 'ios_needs_pwa', platform: 'ios_safari', registered: false };
  }

  if ('Notification' in window) {
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      const res = await syncUnifiedPushSubscription({ userId, company, force: true });
      try {
        window.dispatchEvent(new CustomEvent('spc_push_status_updated', { detail: res }));
      } catch {}
      return res;
    }
    return { status: perm === 'denied' ? 'denied' : 'prompt', platform: env.kind, registered: false };
  }

  return { status: 'unsupported', platform: env.kind, registered: false };
}

export default function PushNotificationBridge({ userId, company = 'TNT00001' }) {
  const [bannerState, setBannerState] = useState(null); // null | 'prompt' | 'ios_needs_pwa' | 'just_enabled'
  const [busy, setBusy] = useState(false);
  const desktopSinceRef = useRef(Date.now() - 60 * 1000);
  const desktopSeenIdsRef = useRef(new Set());

  const dismissKey = userId ? `spc_push_banner_dismissed_${userId}` : 'spc_push_banner_dismissed';

  useEffect(() => {
    if (userId && typeof window !== 'undefined') {
      try {
        window.localStorage?.setItem('spc_last_push_uid', String(userId));
      } catch {}
    }
  }, [userId]);

  useEffect(() => {
    if (!userId || typeof window === 'undefined') return;
    const env = detectPushEnvironment();
    const canWindowsNotify = env.isWindowsDesktop && Boolean(window.desktopApp?.showNotification);
    const canIosNativeNotify = env.isIosNative && Boolean(window.Capacitor?.Plugins?.FieldTracker?.showNotification);
    if (!canWindowsNotify && !canIosNativeNotify) return;

    const seenKey = `spc_desktop_seen_${userId}`;
    try {
      const savedSeen = JSON.parse(window.sessionStorage?.getItem(seenKey) || '[]');
      if (Array.isArray(savedSeen)) {
        savedSeen.forEach((id) => desktopSeenIdsRef.current.add(id));
      }
    } catch {}

    let active = true;
    const pollDesktopInbox = async () => {
      if (!active) return;
      try {
        const res = await fetch(`/api/push/register?desktopInbox=1&since=${desktopSinceRef.current}`, { cache: 'no-store' });
        if (!res.ok) return;
        const json = await res.json().catch(() => null);
        const items = Array.isArray(json?.desktopInbox?.items) ? json.desktopInbox.items : [];
        let maxTs = desktopSinceRef.current;
        for (const item of items) {
          if (item?.createdAt && Number(item.createdAt) > maxTs) {
            maxTs = Number(item.createdAt);
          }
          if (!item?.id || desktopSeenIdsRef.current.has(item.id)) continue;
          desktopSeenIdsRef.current.add(item.id);
          try {
            if (canWindowsNotify) {
              window.desktopApp.showNotification({
                title: item.title || 'SPC Workspace',
                body: item.body || '',
                url: item.url || '/home',
                silent: false
              })?.catch?.(() => {});
            } else if (canIosNativeNotify) {
              window.Capacitor.Plugins.FieldTracker.showNotification({
                title: item.title || 'SPC Workspace',
                message: item.body || '',
                url: item.url || '/home'
              })?.catch?.(() => {});
            }
          } catch {}
        }
        desktopSinceRef.current = maxTs;
        try {
          window.sessionStorage?.setItem(seenKey, JSON.stringify([...desktopSeenIdsRef.current].slice(-60)));
        } catch {}
      } catch {}
    };

    let bgFlushTimer = null;
    const onVisPoll = () => {
      if (document.visibilityState === 'hidden') {
        if (bgFlushTimer) clearTimeout(bgFlushTimer);
        bgFlushTimer = setTimeout(() => { void pollDesktopInbox(); }, 1200);
      } else {
        void pollDesktopInbox();
      }
    };

    const bootTimer = setTimeout(() => { void pollDesktopInbox(); }, 3000);
    const interval = setInterval(() => { void pollDesktopInbox(); }, 20000);
    document.addEventListener('visibilitychange', onVisPoll);
    return () => {
      active = false;
      clearTimeout(bootTimer);
      if (bgFlushTimer) clearTimeout(bgFlushTimer);
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisPoll);
    };
  }, [userId]);

  const isRecentlyDismissed = useCallback(() => {
    try {
      const raw = window.localStorage?.getItem(dismissKey);
      if (!raw) return false;
      return Date.now() - Number(raw) < BANNER_DISMISS_MS;
    } catch {
      return false;
    }
  }, [dismissKey]);

  const checkAndSync = useCallback(async (force = false) => {
    if (!userId || typeof window === 'undefined') return;
    const res = await syncUnifiedPushSubscription({ userId, company, force });
    try {
      window.dispatchEvent(new CustomEvent('spc_push_status_updated', { detail: res }));
    } catch {}

    if (res.status === 'granted') {
      setBannerState((prev) => (prev === 'just_enabled' ? prev : null));
    } else if ((res.status === 'prompt' || res.status === 'ios_needs_pwa') && !isRecentlyDismissed()) {
      setBannerState(res.status);
    } else {
      setBannerState(null);
    }
  }, [userId, company, isRecentlyDismissed]);

  useEffect(() => {
    if (!userId || typeof window === 'undefined') return;
    const timer = setTimeout(() => {
      void checkAndSync(false);
    }, 1800);

    const onWake = () => {
      if (document.visibilityState === 'hidden') return;
      void checkAndSync(false);
    };
    const onForceOptIn = () => {
      void checkAndSync(true);
    };

    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('online', onWake);
    window.addEventListener('spc_push_resync', onForceOptIn);

    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('online', onWake);
      window.removeEventListener('spc_push_resync', onForceOptIn);
    };
  }, [userId, checkAndSync]);

  const handleEnable = async () => {
    setBusy(true);
    try {
      const res = await requestEnableUnifiedNotifications({ userId, company });
      if (res.status === 'granted') {
        setBannerState('just_enabled');
        setTimeout(() => setBannerState(null), 3500);
      } else if (res.status === 'denied') {
        try { window.localStorage?.setItem(dismissKey, String(Date.now())); } catch {}
        setBannerState(null);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDismiss = () => {
    try {
      window.localStorage?.setItem(dismissKey, String(Date.now()));
    } catch {}
    setBannerState(null);
  };

  if (!bannerState) return null;

  if (bannerState === 'just_enabled') {
    return (
      <div
        style={{
          position: 'fixed',
          bottom: 'calc(18px + env(safe-area-inset-bottom, 0px))',
          right: '16px',
          zIndex: 'var(--z-toast, 11050)',
          background: '#059669',
          color: '#ffffff',
          padding: '10px 14px',
          borderRadius: '10px',
          boxShadow: '0 10px 25px rgba(0,0,0,0.2)',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          fontSize: '0.82rem',
          fontWeight: 700
        }}
      >
        <CheckCircle2 size={16} />
        <span>Notifications ON ho gayi hain! Ab har alert aapko turant milega.</span>
      </div>
    );
  }

  return (
    <div
      style={{
        position: 'fixed',
        bottom: 'calc(18px + env(safe-area-inset-bottom, 0px))',
        right: '16px',
        left: 'auto',
        maxWidth: '370px',
        width: 'calc(100vw - 32px)',
        zIndex: 'var(--z-toast, 11050)',
        background: '#0f172a',
        color: '#f8fafc',
        border: '1px solid rgba(59, 130, 246, 0.35)',
        borderRadius: '14px',
        padding: '12px 14px',
        boxShadow: '0 16px 36px rgba(15, 23, 42, 0.35)',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px'
      }}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px' }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
          <div style={{
            width: '34px',
            height: '34px',
            borderRadius: '10px',
            background: 'rgba(59, 130, 246, 0.18)',
            color: '#60a5fa',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0
          }}>
            {bannerState === 'ios_needs_pwa' ? <Smartphone size={18} /> : <Bell size={18} />}
          </div>
          <div>
            <div style={{ fontSize: '0.84rem', fontWeight: 700, color: '#ffffff' }}>
              {bannerState === 'ios_needs_pwa'
                ? 'iPhone Lock-Screen Alerts Setup'
                : 'Tasks, Leads & Checklist Alerts ON Karein'}
            </div>
            <div style={{ fontSize: '0.74rem', color: '#cbd5e1', lineHeight: 1.4, marginTop: '2px' }}>
              {bannerState === 'ios_needs_pwa'
                ? 'Safari me neeche Share button dabakar "Add to Home Screen" karein, phir Home icon se app kholkar Allow karein.'
                : 'App band hone par bhi Tasks, Checklist, Follow-up, Leave aur Broadcast notification turant paane ke liye Allow karein.'}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Close notification prompt"
          style={{
            background: 'transparent',
            border: 'none',
            color: '#94a3b8',
            cursor: 'pointer',
            padding: '2px',
            lineHeight: 1
          }}
        >
          <X size={16} />
        </button>
      </div>

      {bannerState === 'ios_needs_pwa' ? (
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          background: 'rgba(255,255,255,0.06)',
          padding: '8px 10px',
          borderRadius: '8px',
          fontSize: '0.73rem',
          color: '#e2e8f0'
        }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <Share size={14} color="#60a5fa" /> Share ➔ Add to Home Screen
          </span>
          <button
            type="button"
            onClick={handleDismiss}
            style={{
              background: '#2563eb',
              color: '#ffffff',
              border: 'none',
              borderRadius: '6px',
              padding: '4px 10px',
              fontSize: '0.72rem',
              fontWeight: 700,
              cursor: 'pointer'
            }}
          >
            Samajh Gaya
          </button>
        </div>
      ) : (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '8px' }}>
          <button
            type="button"
            onClick={handleDismiss}
            style={{
              background: 'transparent',
              color: '#94a3b8',
              border: '1px solid rgba(148, 163, 184, 0.3)',
              borderRadius: '8px',
              padding: '6px 10px',
              fontSize: '0.74rem',
              fontWeight: 600,
              cursor: 'pointer'
            }}
          >
            Baad Me
          </button>
          <button
            type="button"
            onClick={handleEnable}
            disabled={busy}
            style={{
              background: '#2563eb',
              color: '#ffffff',
              border: 'none',
              borderRadius: '8px',
              padding: '6px 14px',
              fontSize: '0.76rem',
              fontWeight: 700,
              cursor: busy ? 'not-allowed' : 'pointer',
              opacity: busy ? 0.7 : 1
            }}
          >
            {busy ? 'Enabling...' : 'Enable Notifications'}
          </button>
        </div>
      )}
    </div>
  );
}
