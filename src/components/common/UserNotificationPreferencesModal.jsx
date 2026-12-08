'use client';

import React, { useState, useEffect } from 'react';
import { 
  X, Bell, MonitorSmartphone, Play, Check, ShieldCheck, ArrowRight, Lock
} from 'lucide-react';

export default function UserNotificationPreferencesModal({ isOpen, onClose }) {
  const [browserPermission, setBrowserPermission] = useState('default');
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [pushDevices, setPushDevices] = useState({ total: 0, byPlatform: {} });
  const [pushResultMsg, setPushResultMsg] = useState('');

  const [popupStyle, setPopupStyle] = useState('corner_toast'); // 'corner_toast' | 'center_modal' | 'both'

  const isWindowsApp = typeof window !== 'undefined' && Boolean(window.desktopApp?.isDesktop);
  const capPlat = typeof window !== 'undefined' && typeof window.Capacitor?.getPlatform === 'function'
    ? String(window.Capacitor.getPlatform() || '').toLowerCase()
    : '';
  const isNativeCap = typeof window !== 'undefined' && Boolean(window.Capacitor?.isNativePlatform?.() || window.Capacitor?.Plugins?.FieldTracker);
  const isIosApp = isNativeCap && (capPlat === 'ios' || /iPhone|iPad|iPod/i.test(typeof navigator !== 'undefined' ? navigator.userAgent : ''));
  const isAndroidApp = isNativeCap && !isIosApp;

  useEffect(() => {
    const syncState = async () => {
      try {
        if ((isAndroidApp || isIosApp) && window.Capacitor?.Plugins?.FieldTracker?.getStatus) {
          const st = await window.Capacitor.Plugins.FieldTracker.getStatus().catch(() => null);
          setBrowserPermission(st?.notificationsEnabled === false ? 'denied' : 'granted');
        } else if (isWindowsApp) {
          setBrowserPermission('granted');
        } else if (typeof window !== 'undefined' && 'Notification' in window) {
          setBrowserPermission(Notification.permission);
        }
        const regRes = await fetch('/api/push/register', { cache: 'no-store' }).catch(() => null);
        if (regRes && regRes.ok) {
          const j = await regRes.json().catch(() => null);
          if (j?.devices) setPushDevices(j.devices);
        }
      } catch {}
    };
    if (isOpen) void syncState();

    try {
      const saved = localStorage.getItem('crm_config');
      if (saved) {
        const parsed = JSON.parse(saved);
        // Ensure regular user cannot have bell_only; default to corner_toast if bell_only or unset
        if (parsed.popupStyle && parsed.popupStyle !== 'bell_only') {
          setPopupStyle(parsed.popupStyle);
        } else {
          setPopupStyle('corner_toast');
        }
      }
    } catch (e) {
      console.warn('Error reading crm_config:', e);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleRequestPermission = async () => {
    try {
      const { requestEnableUnifiedNotifications } = await import('@/components/common/PushNotificationBridge');
      let resolvedUid = '';
      try {
        resolvedUid = window.localStorage?.getItem('spc_last_push_uid') || '';
      } catch {}
      const res = await requestEnableUnifiedNotifications({ userId: resolvedUid || undefined });
      if (res?.status === 'granted') {
        setBrowserPermission('granted');
        savePreferences(popupStyle, true);
        window.dispatchEvent(new CustomEvent('spc_push_resync'));
      } else if (res?.status === 'denied') {
        setBrowserPermission('denied');
      } else if (res?.status === 'ios_needs_pwa') {
        setPushResultMsg('iPhone par Safari Share ➔ "Add to Home Screen" karke app kholein.');
      }
    } catch (err) {
      console.error('Error requesting notification permission:', err);
    }
  };

  const handleTestNativeNotification = async () => {
    const url = '/home';
    try {
      if (isWindowsApp && window.desktopApp?.showNotification) {
        void window.desktopApp.showNotification({
          title: '🔔 SPC Workspace Windows Alert',
          body: 'Windows Action Center toast notification is active and working!',
          url
        }).catch(() => {});
      } else if ((isAndroidApp || isIosApp) && window.Capacitor?.Plugins?.FieldTracker?.showNotification) {
        void window.Capacitor.Plugins.FieldTracker.showNotification({
          title: isIosApp ? '🔔 SPC Workspace iOS Alert' : '🔔 SPC Workspace Android Alert',
          message: isIosApp ? 'iPhone / iPad native notifications are active!' : 'Android system notification channel is active and working!',
          url
        }).catch(() => {});
      } else if ('Notification' in window && Notification.permission === 'granted') {
        const title = '🔔 SPC Workspace Alert';
        const options = {
          body: 'Browser / PWA desktop push notification is working perfectly!',
          icon: '/icon-192x192.png',
          data: { url }
        };
        let shownByWorker = false;
        try {
          const registration = await navigator.serviceWorker?.getRegistration();
          if (registration?.active) {
            await registration.showNotification(title, options);
            shownByWorker = true;
          }
        } catch {}
        if (!shownByWorker) {
          const notification = new Notification(title, options);
          notification.onclick = () => {
            notification.close();
            window.focus();
            window.dispatchEvent(new CustomEvent('spc_native_route', { detail: { url } }));
          };
        }
      }
    } catch {}
    try {
      const r = await fetch('/api/push/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: '🔔 SPC Workspace Push Test',
          body: 'Background push check across your registered devices!',
          url
        })
      });
      const j = await r.json().catch(() => null);
      if (j?.success) {
        setPushResultMsg(`Delivered to ${j.sent || 0} device(s) (Android: ${j.fcmSent || 0}, Web/iOS: ${j.webPushSent || 0})`);
      }
    } catch {}
  };

  const savePreferences = (selectedStyle = popupStyle, pushGranted = browserPermission === 'granted') => {
    try {
      const existing = localStorage.getItem('crm_config');
      let merged = {};
      if (existing) {
        merged = JSON.parse(existing);
      }

      // Mandatory settings for operational employees:
      // Alerts and sound are always kept enabled, cannot be disabled by employee
      merged = {
        ...merged,
        popupStyle: selectedStyle === 'bell_only' ? 'corner_toast' : selectedStyle,
        soundEnabled: true,
        browserPushEnabled: pushGranted || merged.browserPushEnabled !== false,
        notifyChecklist: true,
        notifyDelegation: true,
        notifyLeads: true
      };

      localStorage.setItem('crm_config', JSON.stringify(merged));
      window.dispatchEvent(new CustomEvent('crm_config_updated', { detail: merged }));
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 2200);
    } catch (e) {
      console.error('Error saving crm_config:', e);
    }
  };

  const handleTestAlert = () => {
    savePreferences(popupStyle);
    window.dispatchEvent(new CustomEvent('test_user_screen_alert', { 
      detail: { popupStyle } 
    }));
  };

  return (
    <div
      className="fixed inset-0 z-[100000] flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-3 sm:p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Screen Alert Preferences"
        className="w-full max-w-[540px] max-h-[90vh] flex flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl"
      >
        {/* Modal Header */}
        <div className="px-4 sm:px-5 py-4 border-b border-line bg-canvas flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-500/15 text-blue-500 flex items-center justify-center shrink-0">
              <Bell size={20} />
            </div>
            <div className="min-w-0">
              <div className="font-extrabold text-base text-ink leading-tight">
                Screen Alert Preferences
              </div>
              <div className="text-xs text-muted mt-0.5">
                Customize how work alerts pop up on your screen
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="bg-transparent border-0 cursor-pointer text-muted hover:text-ink p-1.5 rounded-lg"
            title="Close"
            aria-label="Close"
          >
            <X size={20} />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-4 sm:p-5 overflow-y-auto flex flex-col gap-5">
          
          {/* Section 1: Desktop Browser / Native OS Permission */}
          <div className="p-4 rounded-xl border border-line bg-canvas flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <MonitorSmartphone size={20} className="text-accent shrink-0" />
                <div className="min-w-0">
                  <div className="font-bold text-sm text-ink">
                    {isWindowsApp ? 'Windows Desktop App Notifications' : (isIosApp ? 'iOS Native App Notifications' : (isAndroidApp ? 'Android System Notifications' : 'Desktop Browser Notifications'))}
                  </div>
                  <div className="text-xs text-muted">
                    {isWindowsApp 
                      ? 'Direct Windows 10/11 Action Center & Taskbar toast alerts'
                      : (isIosApp
                        ? 'iPhone / iPad native banner, badge and sound alerts'
                        : (isAndroidApp
                          ? 'Status bar & lock screen system alerts even when app is closed'
                          : 'Receive alerts even when CRM tab is minimized or closed (Web / iOS PWA)'))}
                    {pushDevices.total > 0 && (
                      <div className="text-emerald-500 font-semibold mt-0.5">
                        ✓ {pushDevices.total} active push device(s) linked
                      </div>
                    )}
                    {pushResultMsg && (
                      <div className="text-blue-500 font-semibold mt-0.5">
                        {pushResultMsg}
                      </div>
                    )}
                  </div>
                </div>
              </div>
              <span
                className={`text-xs font-bold px-2.5 py-1 rounded-md border shrink-0 ${
                  (isWindowsApp || browserPermission === 'granted')
                    ? 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30'
                    : (browserPermission === 'denied'
                      ? 'bg-red-500/15 text-red-500 border-red-500/30'
                      : 'bg-amber-500/15 text-amber-500 border-amber-500/30')
                }`}
              >
                {isWindowsApp ? 'Native Active ✓' : (browserPermission === 'granted' ? 'Enabled ✓' : (browserPermission === 'denied' ? ((isAndroidApp || isIosApp) ? 'Blocked in App Settings ✕' : 'Blocked in Browser ✕') : 'Not Enabled'))}
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-dashed border-line">
              {isWindowsApp || ((isAndroidApp || isIosApp) && browserPermission === 'granted') ? (
                <button
                  type="button"
                  onClick={handleTestNativeNotification}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border-0 bg-accent hover:bg-accent-hover text-white text-xs font-bold cursor-pointer transition-colors"
                >
                  <Bell size={14} /> Test {isWindowsApp ? 'Windows Toast' : (isIosApp ? 'iPhone Alert' : 'Android Notification')} <ArrowRight size={13} />
                </button>
              ) : (
                browserPermission !== 'granted' ? (
                  <button
                    type="button"
                    onClick={handleRequestPermission}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border-0 bg-accent hover:bg-accent-hover text-white text-xs font-bold cursor-pointer transition-colors"
                  >
                    <Bell size={14} /> Enable Desktop Notifications <ArrowRight size={13} />
                  </button>
                ) : (
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-xs text-emerald-500 font-semibold flex items-center gap-1.5">
                      <Check size={15} /> Desktop notification permission is active
                    </span>
                    <button
                      type="button"
                      onClick={handleTestNativeNotification}
                      className="px-2.5 py-1 rounded-md border border-line bg-surface text-ink text-xs font-medium cursor-pointer hover:border-accent"
                    >
                      Test Alert
                    </button>
                  </div>
                )
              )}

              {!isWindowsApp && !isAndroidApp && browserPermission === 'denied' && (
                <span className="inline-flex items-center gap-1 text-xs text-red-500 leading-snug">
                  <Lock size={12} className="shrink-0" />
                  <span>Click the lock icon in your browser URL bar and allow notifications.</span>
                </span>
              )}
            </div>
          </div>

          {/* Section 2: Screen Popup Style */}
          <div>
            <div className="font-bold text-sm text-ink mb-0.5">
              Screen Popup Alert Style
            </div>
            <div className="text-xs text-muted mb-3">
              Choose how you want urgent alerts to appear on your screen:
            </div>

            <div className="flex flex-col gap-2.5">
              {[
                {
                  id: 'both',
                  title: 'Smart Combo (Recommended)',
                  badge: 'Recommended',
                  desc: 'Corner toast for standard tasks; high-focus center modal dialog for urgent checklist slots.'
                },
                {
                  id: 'corner_toast',
                  title: 'Corner Toast Card',
                  badge: 'Non-Intrusive',
                  desc: 'Card slides into the top-right corner. Automatically stays visible or click to open immediately.'
                },
                {
                  id: 'center_modal',
                  title: 'Center Modal Dialog',
                  badge: 'High Focus',
                  desc: 'Prominent dialog directly in the center of your screen. Direct one-click action to execute tasks.'
                }
              ].map(opt => {
                const isSelected = popupStyle === opt.id;
                return (
                  <div
                    key={opt.id}
                    onClick={() => setPopupStyle(opt.id)}
                    className={`p-3.5 rounded-xl cursor-pointer flex items-start gap-3 transition-colors ${
                      isSelected
                        ? 'border-2 border-accent bg-[var(--nav-active-bg)]'
                        : 'border border-line bg-canvas hover:border-line-strong'
                    }`}
                  >
                    <input
                      type="radio"
                      name="popupStyle"
                      checked={isSelected}
                      onChange={() => setPopupStyle(opt.id)}
                      className="mt-1 accent-[var(--accent-color)] cursor-pointer"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 mb-0.5">
                        <span className="font-bold text-sm text-ink">
                          {opt.title}
                        </span>
                        <span
                          className={`text-[11px] font-bold px-2 py-0.5 rounded ${
                            isSelected ? 'bg-accent text-white' : 'bg-surface-subtle text-muted'
                          }`}
                        >
                          {opt.badge}
                        </span>
                      </div>
                      <div className="text-xs text-muted leading-snug">
                        {opt.desc}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Section 3: Mandatory Delivery Protection Notice */}
          <div className="px-4 py-3 rounded-xl bg-blue-500/10 border border-blue-500/25 flex items-start gap-2.5">
            <ShieldCheck size={18} className="text-accent mt-0.5 shrink-0" />
            <div className="text-xs text-ink leading-relaxed">
              <strong>Mandatory Work Alerts:</strong> Checklist reminders, delegated tasks, and follow-ups are vital for company operations. Screen popups and audio chimes are always active to ensure you never miss a deadline.
            </div>
          </div>

        </div>

        {/* Modal Footer */}
        <div className="px-4 sm:px-5 py-3.5 border-t border-line bg-canvas flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleTestAlert}
            className="px-3.5 py-2 rounded-lg border border-line bg-surface text-ink text-xs font-semibold cursor-pointer flex items-center gap-1.5 hover:border-accent"
          >
            <Play size={14} className="text-accent" /> Test Screen Alert
          </button>

          <div className="flex items-center gap-2.5 ml-auto">
            {saveSuccess && (
              <span className="text-xs text-emerald-500 font-bold flex items-center gap-1">
                <Check size={14} /> Saved!
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                savePreferences(popupStyle);
                onClose();
              }}
              className="px-5 py-2 rounded-lg border-0 bg-accent hover:bg-accent-hover text-white text-xs font-bold cursor-pointer shadow-sm transition-colors"
            >
              Save Preferences
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
