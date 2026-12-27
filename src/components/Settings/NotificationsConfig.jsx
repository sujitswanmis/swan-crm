import React, { useState, useEffect } from 'react';
import { Bell, Mail, MonitorSmartphone, Save, Clock, AlertTriangle, CheckSquare, Sparkles, CheckCircle2, Volume2, VolumeX, Eye, Play } from 'lucide-react';
import { logAuditAction } from '@/app/actions/audit';

export default function NotificationsConfig() {
  const [loading, setLoading] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [browserPermission, setBrowserPermission] = useState('default');
  const [pushDevices, setPushDevices] = useState({ total: 0, byPlatform: {} });
  const [pushTestStatus, setPushTestStatus] = useState('');

  const isWindowsApp = typeof window !== 'undefined' && Boolean(window.desktopApp?.isDesktop);
  const capPlat = typeof window !== 'undefined' && typeof window.Capacitor?.getPlatform === 'function'
    ? String(window.Capacitor.getPlatform() || '').toLowerCase()
    : '';
  const isNativeCap = typeof window !== 'undefined' && Boolean(window.Capacitor?.isNativePlatform?.() || window.Capacitor?.Plugins?.FieldTracker);
  const isIosApp = isNativeCap && (capPlat === 'ios' || /iPhone|iPad|iPod/i.test(typeof navigator !== 'undefined' ? navigator.userAgent : ''));
  const isAndroidApp = isNativeCap && !isIosApp;

  const [prefs, setPrefs] = useState({
    email: true,
    browser: true,
    inApp: true,
    confirmStageChange: true,
    dailyReminderTime: '09:00',
    soundDuration: '3',
    soundEnabled: true,
    notifyChecklist: true,
    notifyDelegation: true,
    notifyLeads: true,
    popupStyle: 'corner_toast', // 'corner_toast' | 'center_modal' | 'both' | 'bell_only'
    browserPushEnabled: true
  });

  const [alertSound, setAlertSound] = useState(null);

  useEffect(() => {
    const refreshPushStatus = async () => {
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
          const json = await regRes.json().catch(() => null);
          if (json?.devices) setPushDevices(json.devices);
        }
      } catch {}
    };
    void refreshPushStatus();

    const saved = localStorage.getItem('crm_config');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed.alertSound) setAlertSound(parsed.alertSound);
        setPrefs(p => ({
          ...p,
          alertSound: parsed.alertSound || null,
          soundDuration: parsed.alertDuration || p.soundDuration,
          soundEnabled: parsed.soundEnabled !== undefined ? parsed.soundEnabled : true,
          confirmStageChange: parsed.confirmStageChange !== undefined ? parsed.confirmStageChange : p.confirmStageChange,
          email: parsed.email !== undefined ? parsed.email : p.email,
          browser: parsed.browser !== undefined ? parsed.browser : p.browser,
          inApp: parsed.inApp !== undefined ? parsed.inApp : p.inApp,
          dailyReminderTime: parsed.dailyReminderTime || p.dailyReminderTime,
          notifyChecklist: parsed.notifyChecklist !== undefined ? parsed.notifyChecklist : true,
          notifyDelegation: parsed.notifyDelegation !== undefined ? parsed.notifyDelegation : true,
          notifyLeads: parsed.notifyLeads !== undefined ? parsed.notifyLeads : true,
          popupStyle: parsed.popupStyle || 'corner_toast',
          browserPushEnabled: parsed.browserPushEnabled !== undefined ? parsed.browserPushEnabled : true
        }));
      } catch (e) {
        console.error('Error loading crm_config:', e);
      }
    }
  }, []);

  const requestBrowserPermission = async () => {
    try {
      setPushTestStatus('Checking & enabling notifications...');
      const { requestEnableUnifiedNotifications } = await import('@/components/common/PushNotificationBridge');
      const res = await requestEnableUnifiedNotifications({});
      if (res?.status === 'granted') {
        setBrowserPermission('granted');
      } else if (res?.status === 'denied') {
        setBrowserPermission('denied');
      } else if (res?.status === 'ios_needs_pwa') {
        alert('iPhone/iPad background push ke liye Safari Share button ➔ "Add to Home Screen" karein.');
        setPushTestStatus('');
        return;
      }

      const url = '/settings/notifications';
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
          const title = '🔔 Notifications Enabled!';
          const options = {
            body: 'You will now receive alerts across Web, Android, Windows & iOS PWA.',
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

      window.dispatchEvent(new CustomEvent('spc_push_resync'));
      const sendRes = await fetch('/api/push/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: '🔔 Multi-Platform Test Push',
          body: 'SPC Workspace notification test successful!',
          url
        })
      }).catch(() => null);
      const sendJson = sendRes ? await sendRes.json().catch(() => null) : null;
      const regRes = await fetch('/api/push/register', { cache: 'no-store' }).catch(() => null);
      if (regRes && regRes.ok) {
        const regJson = await regRes.json().catch(() => null);
        if (regJson?.devices) setPushDevices(regJson.devices);
      }
      if (sendJson?.success) {
        setPushTestStatus(`Server push sent: ${sendJson.sent || 0} device(s) (Android: ${sendJson.fcmSent || 0}, Web/iOS: ${sendJson.webPushSent || 0})`);
      } else {
        setPushTestStatus('Local notification tested.');
      }
    } catch (e) {
      console.warn('Error requesting notification permission:', e);
      setPushTestStatus('');
    }
  };

  const handleSave = () => {
    setLoading(true);
    setSaveSuccess(false);

    // Save to crm_config for the CRMContainer to read
    const saved = localStorage.getItem('crm_config');
    let config = saved ? JSON.parse(saved) : {};
    config.alertSound = alertSound;
    config.alertDuration = prefs.soundDuration;
    config.soundEnabled = prefs.soundEnabled;
    config.confirmStageChange = prefs.confirmStageChange;
    config.email = prefs.email;
    config.browser = prefs.browser;
    config.inApp = prefs.inApp;
    config.dailyReminderTime = prefs.dailyReminderTime;
    config.notifyChecklist = prefs.notifyChecklist;
    config.notifyDelegation = prefs.notifyDelegation;
    config.notifyLeads = prefs.notifyLeads;
    config.popupStyle = prefs.popupStyle;
    config.browserPushEnabled = prefs.browserPushEnabled;

    localStorage.setItem('crm_config', JSON.stringify(config));

    // Dispatch custom event so CRMContainer immediately reacts without page refresh
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('crm_config_updated', { detail: config }));
    }

    try {
      logAuditAction('Update Notifications', `Updated alert preferences (Popup style: ${prefs.popupStyle}, Checklist: ${prefs.notifyChecklist}, Delegation: ${prefs.notifyDelegation})`);
    } catch(e) {
      console.error('Audit Log failed', e);
    }

    setTimeout(() => {
      setLoading(false);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3500);
    }, 500);
  };

  const triggerTestAlert = () => {
    if (typeof window === 'undefined') return;

    // Trigger test event picked up by CRMContainer
    window.dispatchEvent(new CustomEvent('crm_test_notification', {
      detail: {
        type: 'test',
        title: '🎯 Test Task: Verification Audit Demo',
        message: 'This is a live preview of your chosen notification popup style!',
        delegated_by_name: 'Admin Demo',
        dueTime: '18:00',
        popupStyle: prefs.popupStyle,
        soundEnabled: prefs.soundEnabled
      }
    }));
  };

  const ToggleSwitch = ({ checked, onChange }) => (
    <div
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-[46px] rounded-full cursor-pointer transition-colors duration-200 shrink-0 ${
        checked ? 'bg-accent' : 'bg-line-strong'
      }`}
    >
      <div
        className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-all duration-200 ${
          checked ? 'left-6' : 'left-0.5'
        }`}
      />
    </div>
  );

  const popupCardClass = (selected) =>
    `crm-saas-card-interactive flex flex-col justify-between rounded-xl p-3 md:p-4 cursor-pointer transition-all border-solid ${
      selected
        ? 'border-2 border-accent bg-[var(--nav-active-bg)] shadow-sm'
        : 'border border-line bg-raised'
    }`;

  return (
    <div data-settings-page="" className="min-w-0 w-full box-border">
      <div data-panel-toolbar="" className="mb-4 md:mb-6 flex items-center justify-between flex-wrap gap-3 md:gap-4">
        <div className="min-w-0">
          <h2 className="m-0 mb-1 flex items-center gap-2.5 text-base md:text-xl font-bold text-ink">
            <Bell size={24} className="text-accent shrink-0" />
            Notifications &amp; Alerts Management
          </h2>
          <p className="hidden md:block m-0 text-sm text-muted">
            Customize how Checklist open times, Delegation task assignments, and Lead alerts pop up on your screen.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            onClick={triggerTestAlert}
            className="crm-saas-btn-secondary inline-flex items-center gap-1.5 border border-solid border-accent bg-transparent hover:bg-blue-500/10 px-4 py-2 text-[0.85rem] text-accent cursor-pointer"
            title="Preview how notification will pop up on your screen"
          >
            <Play size={15} />
            Test Screen Alert
          </button>

          <button
            type="button"
            className="crm-saas-btn-primary border-0 inline-flex items-center gap-2 px-5 py-2.5 text-[0.9rem] cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed"
            onClick={handleSave}
            disabled={loading}
          >
            <Save size={16} />
            {loading ? 'Saving...' : (saveSuccess ? 'Saved ✓' : 'Save Preferences')}
          </button>
        </div>
      </div>

      {saveSuccess && (
        <div className="mb-5 flex items-center gap-2.5 rounded-xl border border-solid border-[var(--spc-view-success-border)] bg-emerald-500/10 px-4 py-3 text-[0.9rem] font-semibold text-[var(--spc-view-success)]">
          <CheckCircle2 size={18} className="text-emerald-500 shrink-0" />
          Notification preferences saved successfully! New alert settings are now active.
        </div>
      )}

      <div className="flex flex-col gap-3.5 md:gap-6">
        
        {/* SECTION 1: POPUP DISPLAY STYLE SELECTOR */}
        <div className="crm-saas-card bg-view-surface border border-solid border-line rounded-2xl p-3 md:p-6 min-w-0">
          <div className="mb-3.5 md:mb-5">
            <h3 className="m-0 mb-1.5 flex items-center gap-2 text-[0.95rem] md:text-[1.08rem] font-semibold text-ink">
              <Sparkles size={20} className="text-accent shrink-0" />
              Screen Popup Alert Style (स्क्रीन पर पॉपअप कैसा दिखे?)
            </h3>
            <p className="m-0 text-[0.82rem] md:text-[0.85rem] text-muted">
              Choose how you want to be alerted on screen when a task is delegated to you or a checklist slot opens.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 md:gap-4">
            {/* Style 1: Corner Toast Popup */}
            <div
              onClick={() => setPrefs(p => ({ ...p, popupStyle: 'corner_toast' }))}
              className={popupCardClass(prefs.popupStyle === 'corner_toast')}
            >
              <div>
                <div data-panel-toolbar="" className="flex items-center justify-between mb-2.5">
                  <span className="text-[1.4rem]">📱</span>
                  <input
                    type="radio"
                    name="popupStyle"
                    checked={prefs.popupStyle === 'corner_toast'}
                    onChange={() => setPrefs(p => ({ ...p, popupStyle: 'corner_toast' }))}
                    className="h-4 w-4 cursor-pointer accent-accent border border-solid border-line-strong"
                  />
                </div>
                <div className="font-bold text-[0.98rem] text-ink mb-1.5">
                  Corner Toast Popup
                </div>
                <div className="text-[0.82rem] text-muted leading-relaxed">
                  Screen ke kone me sleek floating card aayega. Ongoing work ko block nahi karta aur <span className="tabular-nums">8s</span> baad auto-dismiss hota hai.
                </div>
              </div>
              <div className="mt-3.5 text-[0.75rem] font-semibold text-accent">
                Recommended for fast workflow ✓
              </div>
            </div>

            {/* Style 2: Center Modal Popup */}
            <div
              onClick={() => setPrefs(p => ({ ...p, popupStyle: 'center_modal' }))}
              className={popupCardClass(prefs.popupStyle === 'center_modal')}
            >
              <div>
                <div data-panel-toolbar="" className="flex items-center justify-between mb-2.5">
                  <span className="text-[1.4rem]">🖥️</span>
                  <input
                    type="radio"
                    name="popupStyle"
                    checked={prefs.popupStyle === 'center_modal'}
                    onChange={() => setPrefs(p => ({ ...p, popupStyle: 'center_modal' }))}
                    className="h-4 w-4 cursor-pointer accent-accent border border-solid border-line-strong"
                  />
                </div>
                <div className="font-bold text-[0.98rem] text-ink mb-1.5">
                  Center Modal Popup
                </div>
                <div className="text-[0.82rem] text-muted leading-relaxed">
                  Screen ke center me high-priority alert box khulega jisme &quot;Open Now&quot; aur &quot;Snooze&quot; button honge. Miss hone ka risk zero.
                </div>
              </div>
              <div className="mt-3.5 text-[0.75rem] font-semibold text-[var(--spc-view-warning)]">
                High Priority / Attention-grabbing
              </div>
            </div>

            {/* Style 3: Smart Combo (Both) */}
            <div
              onClick={() => setPrefs(p => ({ ...p, popupStyle: 'both' }))}
              className={popupCardClass(prefs.popupStyle === 'both')}
            >
              <div>
                <div data-panel-toolbar="" className="flex items-center justify-between mb-2.5">
                  <span className="text-[1.4rem]">⚡</span>
                  <input
                    type="radio"
                    name="popupStyle"
                    checked={prefs.popupStyle === 'both'}
                    onChange={() => setPrefs(p => ({ ...p, popupStyle: 'both' }))}
                    className="h-4 w-4 cursor-pointer accent-accent border border-solid border-line-strong"
                  />
                </div>
                <div className="font-bold text-[0.98rem] text-ink mb-1.5">
                  Smart Combo (Both)
                </div>
                <div className="text-[0.82rem] text-muted leading-relaxed">
                  Delegation task ke liye Corner Toast aayega aur urgent checklist due time par Center Modal aayega.
                </div>
              </div>
              <div className="mt-3.5 text-[0.75rem] font-semibold text-[var(--spc-view-success)]">
                Balanced Alert Mode
              </div>
            </div>

            {/* Style 4: Header Bell Only */}
            <div
              onClick={() => setPrefs(p => ({ ...p, popupStyle: 'bell_only' }))}
              className={popupCardClass(prefs.popupStyle === 'bell_only')}
            >
              <div>
                <div data-panel-toolbar="" className="flex items-center justify-between mb-2.5">
                  <span className="text-[1.4rem]">🔕</span>
                  <input
                    type="radio"
                    name="popupStyle"
                    checked={prefs.popupStyle === 'bell_only'}
                    onChange={() => setPrefs(p => ({ ...p, popupStyle: 'bell_only' }))}
                    className="h-4 w-4 cursor-pointer accent-accent border border-solid border-line-strong"
                  />
                </div>
                <div className="font-bold text-[0.98rem] text-ink mb-1.5">
                  Header Bell Icon Only
                </div>
                <div className="text-[0.82rem] text-muted leading-relaxed">
                  Screen par koi popup nahi khulega. Sirf upar Ghanti (Bell) par red badge count (<span className="tabular-nums">+1</span>) aur sound aayega.
                </div>
              </div>
              <div className="mt-3.5 text-[0.75rem] font-semibold text-muted">
                Discreet / Minimal
              </div>
            </div>
          </div>
        </div>

        {/* SECTION 2: MODULE ALERT TRIGGERS */}
        <div className="crm-saas-card bg-view-surface border border-solid border-line rounded-2xl p-3 md:p-6 min-w-0">
          <h3 className="m-0 mb-1.5 text-[1.08rem] font-semibold text-ink">
            Module Alert Triggers (किन-किन चीजों के अलर्ट चाहिए?)
          </h3>
          <p className="m-0 mb-5 text-[0.85rem] text-muted">
            Choose which modules will trigger sound and screen popup alerts for you.
          </p>
          
          <div className="flex flex-col gap-3.5">
            {/* Checklist trigger */}
            <div data-panel-toolbar="" className="crm-saas-card bg-view-surface border border-solid border-line rounded-2xl p-3 md:p-4 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="p-3 rounded-full bg-blue-500/10 text-accent shrink-0 flex items-center justify-center">
                  <CheckSquare size={20} />
                </div>
                <div className="min-w-0">
                  <div className="font-semibold text-ink text-[0.95rem]">
                    📋 Smart Checklist Reminders &amp; Open Slot Alerts
                  </div>
                  <div className="text-[0.8rem] text-muted">
                    Trigger alert as soon as a checklist slot opens or reaches scheduled time today.
                  </div>
                </div>
              </div>
              <ToggleSwitch checked={prefs.notifyChecklist} onChange={(v) => setPrefs(p => ({ ...p, notifyChecklist: v }))} />
            </div>

            {/* Delegation trigger */}
            <div data-panel-toolbar="" className="crm-saas-card bg-view-surface border border-solid border-line rounded-2xl p-3 md:p-4 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="p-3 rounded-full bg-emerald-500/10 text-[var(--spc-view-success)] shrink-0 flex items-center justify-center">
                  <Sparkles size={20} />
                </div>
                <div className="min-w-0">
                  <div className="font-semibold text-ink text-[0.95rem]">
                    🎯 Task Delegation Alerts (Assigned to Me)
                  </div>
                  <div className="text-[0.8rem] text-muted">
                    Trigger instant alert whenever another employee delegates a task to you or reopens a task.
                  </div>
                </div>
              </div>
              <ToggleSwitch checked={prefs.notifyDelegation} onChange={(v) => setPrefs(p => ({ ...p, notifyDelegation: v }))} />
            </div>

            {/* Leads follow-up trigger */}
            <div data-panel-toolbar="" className="crm-saas-card bg-view-surface border border-solid border-line rounded-2xl p-3 md:p-4 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="p-3 rounded-full bg-amber-500/10 text-[var(--spc-view-warning)] shrink-0 flex items-center justify-center">
                  <Clock size={20} />
                </div>
                <div className="min-w-0">
                  <div className="font-semibold text-ink text-[0.95rem]">
                    📞 Lead Follow-up Due Reminders
                  </div>
                  <div className="text-[0.8rem] text-muted">
                    Remind when a lead reaches its designated follow-up time.
                  </div>
                </div>
              </div>
              <ToggleSwitch checked={prefs.notifyLeads} onChange={(v) => setPrefs(p => ({ ...p, notifyLeads: v }))} />
            </div>
          </div>
        </div>

        {/* SECTION 3: DELIVERY CHANNELS & DESKTOP PUSH */}
        <div className="crm-saas-card bg-view-surface border border-solid border-line rounded-2xl p-3 md:p-6 min-w-0">
          <h3 className="m-0 mb-5 text-[1.08rem] font-semibold text-ink">Delivery Channels</h3>
          
          <div className="flex flex-col gap-3.5">
            {/* Desktop Push */}
            <div data-panel-toolbar="" className="crm-saas-card bg-view-surface border border-solid border-line rounded-2xl p-3 md:p-4 flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-3.5 min-w-0 flex-1">
                <div className="p-3 rounded-full bg-[var(--th-filtered-bg)] text-accent shrink-0 flex items-center justify-center">
                  <MonitorSmartphone size={20} />
                </div>
                <div className="min-w-0">
                  <div className="font-semibold text-ink text-[0.95rem] flex items-center flex-wrap gap-2">
                    {isWindowsApp ? 'Windows Desktop App Notifications' : (isIosApp ? 'iOS Native App Notifications' : (isAndroidApp ? 'Android System Notifications' : 'Browser Desktop Notifications'))}
                    <span
                      className={`text-[0.7rem] px-2 py-0.5 rounded-full font-bold border border-solid ${
                        (isWindowsApp || browserPermission === 'granted')
                          ? 'bg-emerald-500/10 text-[var(--spc-view-success)] border-[var(--spc-view-success-border)]'
                          : (browserPermission === 'denied'
                            ? 'bg-rose-500/10 text-[var(--spc-view-danger)] border-[var(--spc-view-danger-border)]'
                            : 'bg-raised text-muted border-line')
                      }`}
                    >
                      {isWindowsApp ? 'Native Active ✓' : (browserPermission === 'granted' ? (isIosApp ? 'iOS Granted ✓' : (isAndroidApp ? 'Android Granted ✓' : 'Granted ✓')) : (browserPermission === 'denied' ? 'Blocked ✕' : 'Not Enabled'))}
                    </span>
                  </div>
                  <div className="text-[0.8rem] text-muted mt-0.5">
                    {isWindowsApp 
                      ? 'Direct Windows 10/11 Action Center & Taskbar toast alerts.'
                      : (isIosApp
                        ? 'iPhone / iPad native notification banner, sound & badge alerts.'
                        : (isAndroidApp
                          ? 'Status bar & lock screen system alerts even when app is closed (FCM v1).'
                          : 'Get background Web Push & popup alerts on Chrome, Edge, Windows & iOS PWA.'))}
                    {pushDevices.total > 0 && (
                      <span className="ml-1.5 text-[var(--spc-view-success)] font-semibold tabular-nums">
                        • {pushDevices.total} registered push device(s)
                      </span>
                    )}
                    {pushTestStatus && (
                      <div className="mt-1 text-[0.74rem] text-[var(--spc-view-info)] font-semibold tabular-nums">
                        {pushTestStatus}
                      </div>
                    )}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={requestBrowserPermission}
                  className="crm-saas-btn-secondary border border-solid border-accent bg-[var(--nav-active-bg)] text-accent hover:bg-blue-500/15 rounded-lg px-3 py-1.5 text-[0.78rem] font-semibold cursor-pointer"
                >
                  {isWindowsApp ? 'Test Native Alert' : (browserPermission !== 'granted' ? 'Enable Permission' : 'Test Server + Local Push')}
                </button>
                <ToggleSwitch checked={prefs.browserPushEnabled} onChange={(v) => setPrefs(p => ({ ...p, browserPushEnabled: v }))} />
              </div>
            </div>

            {/* In-App Bell Icon */}
            <div data-panel-toolbar="" className="crm-saas-card bg-view-surface border border-solid border-line rounded-2xl p-3 md:p-4 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="p-3 rounded-full bg-[var(--th-filtered-bg)] text-accent shrink-0 flex items-center justify-center"><Bell size={20} /></div>
                <div className="min-w-0">
                  <div className="font-semibold text-ink text-[0.95rem]">In-App Bell Icon &amp; Counter</div>
                  <div className="text-[0.8rem] text-muted">Show red badge and multi-tab dropdown alerts inside the top CRM header.</div>
                </div>
              </div>
              <ToggleSwitch checked={prefs.inApp} onChange={(v) => setPrefs(p => ({ ...p, inApp: v }))} />
            </div>

            {/* Email Notifications */}
            <div data-panel-toolbar="" className="crm-saas-card bg-view-surface border border-solid border-line rounded-2xl p-3 md:p-4 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="p-3 rounded-full bg-[var(--th-filtered-bg)] text-accent shrink-0 flex items-center justify-center"><Mail size={20} /></div>
                <div className="min-w-0">
                  <div className="font-semibold text-ink text-[0.95rem]">Email Notifications &amp; Digest</div>
                  <div className="text-[0.8rem] text-muted">Receive daily summaries and urgent task alerts via configured SMTP email.</div>
                </div>
              </div>
              <ToggleSwitch checked={prefs.email} onChange={(v) => setPrefs(p => ({ ...p, email: v }))} />
            </div>

            {/* Confirm stage changes */}
            <div data-panel-toolbar="" className="crm-saas-card bg-view-surface border border-solid border-line rounded-2xl p-3 md:p-4 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="p-3 rounded-full bg-[var(--th-filtered-bg)] text-accent shrink-0 flex items-center justify-center"><AlertTriangle size={20} /></div>
                <div className="min-w-0">
                  <div className="font-semibold text-ink text-[0.95rem]">Confirm Stage Changes</div>
                  <div className="text-[0.8rem] text-muted">Show a confirmation popup when changing a lead&apos;s pipeline stage.</div>
                </div>
              </div>
              <ToggleSwitch checked={prefs.confirmStageChange} onChange={(v) => setPrefs(p => ({ ...p, confirmStageChange: v }))} />
            </div>
          </div>
        </div>

        {/* SECTION 4: CUSTOM SOUNDS & AUDIO */}
        <div className="crm-saas-card bg-view-surface border border-solid border-line rounded-2xl p-3 md:p-6 min-w-0">
          <div data-panel-toolbar="" className="flex items-center justify-between flex-wrap gap-3 mb-4">
            <div className="min-w-0">
              <h3 className="m-0 mb-1 text-[1.08rem] font-semibold text-ink">Alert Sounds &amp; Audio (आवाज़)</h3>
              <p className="m-0 text-[0.85rem] text-muted">Play a sound when a checklist slot opens or a task is delegated.</p>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <span className={`text-[0.82rem] font-semibold ${prefs.soundEnabled ? 'text-[var(--spc-view-success)]' : 'text-muted'}`}>
                {prefs.soundEnabled ? 'Sound ON' : 'Muted'}
              </span>
              <ToggleSwitch checked={prefs.soundEnabled} onChange={(v) => setPrefs(p => ({ ...p, soundEnabled: v }))} />
            </div>
          </div>
          
          <div className={`flex flex-col gap-5 transition-opacity ${prefs.soundEnabled ? 'opacity-100 pointer-events-auto' : 'opacity-50 pointer-events-none'}`}>
            <div>
              <label className="block text-[0.85rem] font-semibold text-muted mb-2">
                Upload Custom Notification Sound (.mp3, .wav)
              </label>
              <div className="flex gap-3 items-center flex-wrap">
                <div className="w-full sm:w-auto sm:flex-1 min-w-0 sm:min-w-[220px] rounded-xl border border-dashed border-line-strong bg-raised px-3 md:px-4 py-2.5 text-[0.85rem] md:text-[0.9rem] text-muted">
                  {alertSound ? <span className="text-[var(--spc-view-success)] font-medium">Custom Audio Selected ✓</span> : 'No file chosen (Using default CRM beep)'}
                </div>
                
                <label className="crm-saas-btn-secondary inline-flex items-center border border-solid px-5 py-2.5 text-[0.88rem] font-medium cursor-pointer">
                  Change Sound
                  <input
                    type="file"
                    accept="audio/mp3,audio/wav,audio/*"
                    className="hidden border-0"
                    onChange={(e) => {
                      const file = e.target.files[0];
                      if (file) {
                        const reader = new FileReader();
                        reader.onloadend = () => setAlertSound(reader.result);
                        reader.readAsDataURL(file);
                      }
                    }}
                  />
                </label>
                
                {alertSound && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const audio = new Audio(alertSound);
                        const durationMs = parseInt(prefs.soundDuration || 3) * 1000;
                        audio.play().catch(() => {});
                        setTimeout(() => {
                          try { audio.pause(); audio.currentTime = 0; } catch (e) {}
                        }, durationMs);
                      }}
                      className="crm-saas-btn-secondary border border-solid border-accent bg-transparent hover:bg-blue-500/10 text-accent px-5 py-2.5 text-[0.88rem] font-medium cursor-pointer"
                    >
                      Play Demo
                    </button>
                    <button
                      type="button"
                      onClick={() => setAlertSound(null)}
                      className="rounded-xl border-0 bg-[var(--spc-view-danger-bg)] hover:bg-rose-500/20 text-[var(--spc-view-danger)] px-5 py-2.5 text-[0.88rem] font-medium cursor-pointer transition-colors"
                    >
                      Remove
                    </button>
                  </>
                )}
              </div>
            </div>

            <div>
              <label className="block text-[0.85rem] font-semibold text-muted mb-2">Sound Duration (Seconds)</label>
              <div className="flex items-center flex-wrap gap-3">
                <input
                  className="crm-saas-input max-w-[110px] border border-solid bg-raised px-3.5 py-2.5 text-[0.9rem] text-ink tabular-nums"
                  type="number"
                  min="1"
                  max="30"
                  value={prefs.soundDuration}
                  onChange={(e) => setPrefs(p => ({ ...p, soundDuration: e.target.value }))}
                />
                <span className="text-[0.85rem] text-muted">How long the audio plays before auto-muting.</span>
              </div>
            </div>
          </div>
        </div>

        {/* SECTION 5: DAILY DIGEST TIME */}
        <div className="crm-saas-card bg-view-surface border border-solid border-line rounded-2xl p-3 md:p-6 min-w-0">
          <h3 className="m-0 mb-4 text-[1.08rem] font-semibold text-ink">Daily Digest &amp; Reminders</h3>
          <div className="flex items-center gap-6">
            <div className="flex-1">
              <label className="block text-[0.85rem] font-semibold text-muted mb-2">Time for Daily Summary Email</label>
              <div className="relative w-full sm:max-w-[210px] min-w-0">
                <div className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-view-muted flex items-center">
                  <Clock size={16} />
                </div>
                <input
                  className="crm-saas-input w-full box-border border border-solid bg-raised py-2.5 pr-3.5 pl-10 text-[0.9rem] text-ink tabular-nums"
                  type="time"
                  value={prefs.dailyReminderTime}
                  onChange={(e) => setPrefs(p => ({ ...p, dailyReminderTime: e.target.value }))}
                />
              </div>
            </div>
          </div>
        </div>
        
        {/* BOTTOM ACTION BAR */}
        <div className="flex flex-wrap justify-end gap-3 mt-1">
          <button
            type="button"
            onClick={triggerTestAlert}
            className="crm-saas-btn-secondary inline-flex items-center gap-1.5 border border-solid px-5 py-2.5 text-[0.92rem] cursor-pointer"
          >
            <Play size={16} className="text-accent" />
            Test Screen Alert
          </button>

          <button
            type="button"
            className="crm-saas-btn-primary border-0 inline-flex items-center gap-2 px-7 py-2.5 text-[0.95rem] cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed"
            onClick={handleSave}
            disabled={loading}
          >
            <Save size={18} />
            {loading ? 'Saving...' : (saveSuccess ? 'Saved ✓' : 'Save Preferences')}
          </button>
        </div>

      </div>
    </div>
  );
}
