'use client';

import React, { useState, useEffect } from 'react';
import { 
  X, Bell, MonitorSmartphone, Play, Check, ShieldCheck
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
    <div style={{
      position: 'fixed',
      inset: 0,
      backgroundColor: 'rgba(0, 0, 0, 0.65)',
      backdropFilter: 'blur(5px)',
      zIndex: 100000,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '1rem'
    }}>
      <div style={{
        backgroundColor: 'var(--bg-surface)',
        borderRadius: '16px',
        border: '1px solid var(--border-light)',
        boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.45)',
        width: '100%',
        maxWidth: '540px',
        maxHeight: '90vh',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        animation: 'fadeIn 0.15s ease-out'
      }}>
        {/* Modal Header */}
        <div style={{
          padding: '1.1rem 1.4rem',
          borderBottom: '1px solid var(--border-light)',
          backgroundColor: 'var(--bg-primary)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
            <div style={{
              width: '36px',
              height: '36px',
              borderRadius: '10px',
              backgroundColor: 'rgba(59, 130, 246, 0.15)',
              color: '#3b82f6',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}>
              <Bell size={20} />
            </div>
            <div>
              <div style={{ fontWeight: 800, fontSize: '1.05rem', color: 'var(--text-primary)', lineHeight: 1.2 }}>
                Screen Alert Preferences
              </div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>
                Customize how work alerts pop up on your screen
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', padding: '0.3rem', borderRadius: '6px' }}
            title="Close"
          >
            <X size={20} />
          </button>
        </div>

        {/* Modal Body */}
        <div style={{ padding: '1.25rem 1.4rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          
          {/* Section 1: Desktop Browser / Native OS Permission */}
          <div style={{
            padding: '1rem',
            borderRadius: '12px',
            border: '1px solid var(--border-light)',
            backgroundColor: 'var(--bg-primary)',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.75rem'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                <MonitorSmartphone size={20} style={{ color: 'var(--accent-color)' }} />
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--text-primary)' }}>
                    {isWindowsApp ? 'Windows Desktop App Notifications' : (isIosApp ? 'iOS Native App Notifications' : (isAndroidApp ? 'Android System Notifications' : 'Desktop Browser Notifications'))}
                  </div>
                  <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                    {isWindowsApp 
                      ? 'Direct Windows 10/11 Action Center & Taskbar toast alerts'
                      : (isIosApp
                        ? 'iPhone / iPad native banner, badge and sound alerts'
                        : (isAndroidApp
                          ? 'Status bar & lock screen system alerts even when app is closed'
                          : 'Receive alerts even when CRM tab is minimized or closed (Web / iOS PWA)'))}
                    {pushDevices.total > 0 && (
                      <div style={{ color: '#10b981', fontWeight: 600, marginTop: '2px' }}>
                        ✓ {pushDevices.total} active push device(s) linked
                      </div>
                    )}
                    {pushResultMsg && (
                      <div style={{ color: '#3b82f6', fontWeight: 600, marginTop: '2px' }}>
                        {pushResultMsg}
                      </div>
                    )}
                  </div>
                </div>
              </div>
              <span style={{
                fontSize: '0.72rem',
                fontWeight: 700,
                padding: '0.2rem 0.6rem',
                borderRadius: '6px',
                backgroundColor: (isWindowsApp || browserPermission === 'granted') ? 'rgba(16, 185, 129, 0.15)' : (browserPermission === 'denied' ? 'rgba(239, 68, 68, 0.15)' : 'rgba(234, 179, 8, 0.18)'),
                color: (isWindowsApp || browserPermission === 'granted') ? '#10b981' : (browserPermission === 'denied' ? '#ef4444' : '#d97706'),
                border: `1px solid ${(isWindowsApp || browserPermission === 'granted') ? '#10b981' : (browserPermission === 'denied' ? '#ef4444' : '#d97706')}40`
              }}>
                {isWindowsApp ? 'Native Active ✓' : (browserPermission === 'granted' ? 'Enabled ✓' : (browserPermission === 'denied' ? ((isAndroidApp || isIosApp) ? 'Blocked in App Settings ✕' : 'Blocked in Browser ✕') : 'Not Enabled'))}
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: '0.5rem', borderTop: '1px dashed var(--border-light)' }}>
              {isWindowsApp || ((isAndroidApp || isIosApp) && browserPermission === 'granted') ? (
                <button
                  type="button"
                  onClick={handleTestNativeNotification}
                  style={{
                    padding: '0.45rem 0.95rem',
                    borderRadius: '8px',
                    border: 'none',
                    background: 'var(--accent-color)',
                    color: '#ffffff',
                    fontSize: '0.8rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.4rem'
                  }}
                >
                  <Bell size={14} /> Test {isWindowsApp ? 'Windows Toast' : (isIosApp ? 'iPhone Alert' : 'Android Notification')} 👉
                </button>
              ) : (
                browserPermission !== 'granted' ? (
                  <button
                    type="button"
                    onClick={handleRequestPermission}
                    style={{
                      padding: '0.45rem 0.95rem',
                      borderRadius: '8px',
                      border: 'none',
                      background: 'var(--accent-color)',
                      color: '#ffffff',
                      fontSize: '0.8rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.4rem'
                    }}
                  >
                    <Bell size={14} /> Enable Desktop Notifications 👉
                  </button>
                ) : (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    <span style={{ fontSize: '0.78rem', color: '#10b981', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                      <Check size={15} /> Desktop notification permission is active
                    </span>
                    <button
                      type="button"
                      onClick={handleTestNativeNotification}
                      style={{
                        padding: '0.25rem 0.6rem',
                        borderRadius: '6px',
                        border: '1px solid var(--border-light)',
                        background: 'var(--bg-surface)',
                        color: 'var(--text-primary)',
                        fontSize: '0.74rem',
                        cursor: 'pointer'
                      }}
                    >
                      Test Alert
                    </button>
                  </div>
                )
              )}

              {!isWindowsApp && !isAndroidApp && browserPermission === 'denied' && (
                <span style={{ fontSize: '0.74rem', color: '#ef4444', lineHeight: 1.3 }}>
                  Click the 🔒 icon in your browser URL address bar to change to &quot;Allow&quot;.
                </span>
              )}
            </div>
          </div>

          {/* Section 2: Screen Popup Style */}
          <div>
            <div style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--text-primary)', marginBottom: '0.25rem' }}>
              Screen Popup Alert Style
            </div>
            <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginBottom: '0.75rem' }}>
              Choose how you want urgent alerts to appear on your screen:
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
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
                    style={{
                      padding: '0.85rem 1rem',
                      borderRadius: '10px',
                      border: isSelected ? '2px solid var(--accent-color)' : '1px solid var(--border-light)',
                      backgroundColor: isSelected ? 'var(--nav-active-bg)' : 'var(--bg-primary)',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '0.75rem',
                      transition: 'all 0.15s'
                    }}
                  >
                    <input
                      type="radio"
                      name="popupStyle"
                      checked={isSelected}
                      onChange={() => setPopupStyle(opt.id)}
                      style={{ marginTop: '0.2rem', accentColor: 'var(--accent-color)', cursor: 'pointer' }}
                    />
                    <div style={{ flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.2rem' }}>
                        <span style={{ fontWeight: 700, fontSize: '0.86rem', color: 'var(--text-primary)' }}>
                          {opt.title}
                        </span>
                        <span style={{
                          fontSize: '0.68rem',
                          fontWeight: 700,
                          padding: '0.12rem 0.45rem',
                          borderRadius: '4px',
                          backgroundColor: isSelected ? 'var(--accent-color)' : 'var(--th-bg)',
                          color: isSelected ? '#ffffff' : 'var(--text-secondary)'
                        }}>
                          {opt.badge}
                        </span>
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', lineHeight: 1.35 }}>
                        {opt.desc}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Section 3: Mandatory Delivery Protection Notice */}
          <div style={{
            padding: '0.8rem 1rem',
            borderRadius: '10px',
            backgroundColor: 'rgba(59, 130, 246, 0.08)',
            border: '1px solid rgba(59, 130, 246, 0.22)',
            display: 'flex',
            alignItems: 'flex-start',
            gap: '0.65rem'
          }}>
            <ShieldCheck size={18} style={{ color: 'var(--accent-color)', marginTop: '0.15rem', flexShrink: 0 }} />
            <div style={{ fontSize: '0.76rem', color: 'var(--text-primary)', lineHeight: 1.45 }}>
              <strong>Mandatory Work Alerts:</strong> Checklist reminders, delegated tasks, and follow-ups are vital for company operations. Screen popups and audio chimes are always active to ensure you never miss a deadline.
            </div>
          </div>

        </div>

        {/* Modal Footer */}
        <div style={{
          padding: '0.9rem 1.4rem',
          borderTop: '1px solid var(--border-light)',
          backgroundColor: 'var(--bg-primary)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between'
        }}>
          <button
            type="button"
            onClick={handleTestAlert}
            style={{
              padding: '0.45rem 0.85rem',
              borderRadius: '8px',
              border: '1px solid var(--border-light)',
              backgroundColor: 'var(--bg-surface)',
              color: 'var(--text-primary)',
              fontSize: '0.8rem',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '0.4rem'
            }}
          >
            <Play size={14} style={{ color: 'var(--accent-color)' }} /> Test Screen Alert
          </button>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            {saveSuccess && (
              <span style={{ fontSize: '0.78rem', color: '#10b981', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                <Check size={14} /> Saved!
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                savePreferences(popupStyle);
                onClose();
              }}
              style={{
                padding: '0.48rem 1.3rem',
                borderRadius: '8px',
                border: 'none',
                background: 'var(--accent-color)',
                color: '#ffffff',
                fontSize: '0.82rem',
                fontWeight: 700,
                cursor: 'pointer',
                boxShadow: '0 2px 6px rgba(0,0,0,0.15)'
              }}
            >
              Save Preferences
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
