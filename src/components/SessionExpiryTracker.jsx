'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Clock, ShieldAlert, Activity, CheckCircle2, RefreshCw, AlertTriangle, UserCheck, Coffee, Utensils, Play, X, ChevronRight, Droplets, Users, BedDouble, Sliders } from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import { getSessionSecuritySettings, recordUserActivityHeartbeat, startEmployeeBreak, endEmployeeBreak, getCurrentEmployeeStatus } from '@/app/actions/sessionSettings';
import { getClientDeviceSignature, getOrCreateClientDeviceId } from '@/utils/deviceSessionId';
import { lockLocalDbCrypto } from '@/utils/localDbCrypto';
import { crmConfirm } from '@/components/common/GlobalAlertDialog';

const SESSION_SETTINGS_CACHE_KEY = 'crm_session_security_settings';

const BREAK_TYPES = [
  { id: 'tea', label: 'Tea / Coffee Break', icon: '☕', defaultMins: 15 },
  { id: 'lunch', label: 'Lunch Break', icon: '🍱', defaultMins: 30 },
  { id: 'washroom', label: 'Washroom Break', icon: '🚻', defaultMins: 10 },
  { id: 'water', label: 'Drinking Water / Hydration', icon: '💧', defaultMins: 5 },
  { id: 'rest', label: 'Rest / Short Break', icon: '🛌', defaultMins: 15 },
  { id: 'meeting', label: 'Team Discussion / Meeting', icon: '👥', defaultMins: 30 }
];

function isBreakMatchingRule(breakItemOrType, rule) {
  if (!rule) return false;
  const breakTypeStr = typeof breakItemOrType === 'string' ? breakItemOrType : (breakItemOrType?.type || '');
  if (!breakTypeStr) return false;
  
  const bt = breakTypeStr.trim().toLowerCase();
  const rl = (rule.label || '').trim().toLowerCase();
  const rid = (rule.id || '').trim().toLowerCase();

  if (bt === rl || bt === rid) return true;

  const normBt = bt.replace(/\s+/g, ' ');
  const normRl = rl.replace(/\s+/g, ' ');

  if (normBt === normRl) return true;

  if (normRl.includes('tea') || normRl.includes('coffee')) {
    return normBt.includes('tea') || normBt.includes('coffee');
  }
  if (normRl.includes('lunch')) {
    return normBt.includes('lunch');
  }
  if (normRl.includes('washroom') || normRl.includes('restroom') || normRl.includes('toilet')) {
    return normBt.includes('washroom') || normBt.includes('restroom') || normBt.includes('toilet');
  }
  if (normRl.includes('breakfast')) {
    return normBt.includes('breakfast');
  }
  if (normRl.includes('snacks') || normRl.includes('snack')) {
    return normBt.includes('snacks') || normBt.includes('snack');
  }
  if (normRl.includes('water') || normRl.includes('hydration')) {
    return normBt.includes('water') || normBt.includes('hydration');
  }
  if (normRl.includes('rest') || normRl.includes('short break')) {
    return normBt.includes('rest') || normBt.includes('short break');
  }
  if (normRl.includes('meeting') || normRl.includes('discussion')) {
    return normBt.includes('meeting') || normBt.includes('discussion');
  }

  if (normRl && normBt.includes(normRl)) return true;

  return false;
}

export default function SessionExpiryTracker({ userEmail = '', userName = '', userRole = '' }) {
  const [settings, setSettings] = useState({
    inactivityTimeoutMinutes: 60,
    enableAutoLogout: false,
    showTimerInHeader: false,
    warningSeconds: 60,
    idleThresholdSeconds: 60
  });
  const [settingsLoaded, setSettingsLoaded] = useState(false);

  const [timeLeftSeconds, setTimeLeftSeconds] = useState(60 * 60);
  const [isAway, setIsAway] = useState(false);
  const [showWarningModal, setShowWarningModal] = useState(false);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [todayActiveSec, setTodayActiveSec] = useState(0);
  const [todayIdleSec, setTodayIdleSec] = useState(0);
  const [todayBreaksList, setTodayBreaksList] = useState([]);

  // Break State
  const [currentBreak, setCurrentBreak] = useState(null); // { id, type, icon, startTime }
  const [breakElapsedSec, setBreakElapsedSec] = useState(0);
  const [showBreakModal, setShowBreakModal] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);

  // Refs for tracking without re-triggering intervals
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const settingsLoadedRef = useRef(settingsLoaded);
  useEffect(() => {
    settingsLoadedRef.current = settingsLoaded;
  }, [settingsLoaded]);

  const dropdownContainerRef = useRef(null);
  const lastActivityTimestamp = useRef(Date.now());
  const activeAccumulator = useRef(0);
  const idleAccumulator = useRef(0);
  const isCurrentlyActive = useRef(true);
  const isLoggingOut = useRef(false);
  const currentBreakRef = useRef(null);
  currentBreakRef.current = currentBreak;
  const breakActionLock = useRef(false);

  // Click Outside Listener for Dropdown
  useEffect(() => {
    function handleClickOutside(event) {
      if (dropdownContainerRef.current && !dropdownContainerRef.current.contains(event.target)) {
        setIsDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // 1. Fetch Admin Session Settings & Current Break Status on mount
  const fetchSettingsAndStatus = useCallback(async () => {
    try {
      // 1. Instant local restore (session settings + active break)
      try {
        if (typeof window !== 'undefined') {
          const cachedSettingsRaw = localStorage.getItem(SESSION_SETTINGS_CACHE_KEY);
          if (cachedSettingsRaw) {
            const parsedSettings = JSON.parse(cachedSettingsRaw);
            if (parsedSettings && typeof parsedSettings === 'object') {
              setSettings(prev => (JSON.stringify(prev) === JSON.stringify(parsedSettings) ? prev : parsedSettings));
              const cachedTimeout = (parsedSettings.inactivityTimeoutMinutes || 60) * 60;
              setTimeLeftSeconds(prev => (prev === cachedTimeout ? prev : cachedTimeout));
              setSettingsLoaded(true);
            }
          }
          const cachedBreak = localStorage.getItem('crm_active_break');
          if (cachedBreak) {
            const parsed = JSON.parse(cachedBreak);
            setCurrentBreak(prev => (JSON.stringify(prev) === JSON.stringify(parsed) ? prev : parsed));
            const elapsed = Math.max(0, Math.floor((Date.now() - new Date(parsed.startTime).getTime()) / 1000));
            setBreakElapsedSec(prev => (prev === elapsed ? prev : elapsed));
          }
        }
      } catch (e) {}

      const res = await getSessionSecuritySettings();
      if (res?.success && res?.settings) {
        setSettings(prev => {
          if (JSON.stringify(prev) === JSON.stringify(res.settings)) return prev;
          return res.settings;
        });
        const fullTimeout = (res.settings.inactivityTimeoutMinutes || 60) * 60;
        setTimeLeftSeconds(prev => (prev === fullTimeout ? prev : fullTimeout));
        setSettingsLoaded(true);
        try {
          if (typeof window !== 'undefined') {
            localStorage.setItem(SESSION_SETTINGS_CACHE_KEY, JSON.stringify(res.settings));
          }
        } catch (e) {}
      }

      const statusRes = await getCurrentEmployeeStatus(userEmail);
      if (statusRes?.success) {
        if (Array.isArray(statusRes.breaks)) {
          setTodayBreaksList(prev => {
            if (JSON.stringify(prev) === JSON.stringify(statusRes.breaks)) return prev;
            return statusRes.breaks;
          });
        }
        if (statusRes.currentBreak) {
          setCurrentBreak(prev => {
            if (JSON.stringify(prev) === JSON.stringify(statusRes.currentBreak)) return prev;
            return statusRes.currentBreak;
          });
          const elapsed = Math.max(0, Math.floor((Date.now() - new Date(statusRes.currentBreak.startTime).getTime()) / 1000));
          setBreakElapsedSec(prev => (prev === elapsed ? prev : elapsed));
          try {
            localStorage.setItem('crm_active_break', JSON.stringify(statusRes.currentBreak));
          } catch (e) {}
        } else {
          try {
            localStorage.removeItem('crm_active_break');
          } catch (e) {}
          setCurrentBreak(prev => (prev === null ? prev : null));
        }
      }
    } catch (e) {
      console.error('Failed to load session settings / break status:', e);
    }
  }, [userEmail]);

  const fetchSettingsAndStatusRef = useRef(fetchSettingsAndStatus);
  useEffect(() => {
    fetchSettingsAndStatusRef.current = fetchSettingsAndStatus;
  }, [fetchSettingsAndStatus]);

  useEffect(() => {
    if (fetchSettingsAndStatusRef.current) {
      fetchSettingsAndStatusRef.current();
    }

    const handleConfigUpdate = () => {
      if (fetchSettingsAndStatusRef.current) {
        fetchSettingsAndStatusRef.current();
      }
    };

    window.addEventListener('session_config_updated', handleConfigUpdate);
    window.addEventListener('crm_config_updated', handleConfigUpdate);

    return () => {
      window.removeEventListener('session_config_updated', handleConfigUpdate);
      window.removeEventListener('crm_config_updated', handleConfigUpdate);
    };
  }, []);

  useEffect(() => {
    if (userEmail && fetchSettingsAndStatusRef.current) {
      fetchSettingsAndStatusRef.current();
    }
  }, [userEmail]);

  // 2. User Activity Reset Handler
  const handleUserActivity = useCallback(() => {
    lastActivityTimestamp.current = Date.now();
    isCurrentlyActive.current = true;
    setIsAway(prev => (prev ? false : prev));
    setShowWarningModal(prev => (prev ? false : prev));
  }, []);

  // Event Listeners for Activity Reset
  useEffect(() => {
    let lastEventTime = 0;
    const throttledActivity = () => {
      const now = Date.now();
      if (now - lastEventTime > 800) {
        lastEventTime = now;
        handleUserActivity();
      }
    };

    const events = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll', 'click'];
    events.forEach(event => {
      window.addEventListener(event, throttledActivity, { passive: true });
    });

    return () => {
      events.forEach(event => {
        window.removeEventListener(event, throttledActivity);
      });
    };
  }, [handleUserActivity]);

  // 3. Main 1-Second Master Tick Loop & Visibility Change Checker
  useEffect(() => {
    let lastTickTime = Date.now();

    const checkTimeout = () => {
      const now = Date.now();
      const elapsedSec = Math.max(1, Math.min(120, Math.round((now - lastTickTime) / 1000)));
      lastTickTime = now;

      const idleThreshSec = settingsRef.current.idleThresholdSeconds || 60;
      const inactivityMaxSec = (settingsRef.current.inactivityTimeoutMinutes || 60) * 60;
      const warningSec = settingsRef.current.warningSeconds || 60;
      const timeSinceLastActivitySec = Math.floor((now - lastActivityTimestamp.current) / 1000);
      const isTabHidden = typeof document !== 'undefined' && (document.hidden || document.visibilityState === 'hidden');

      // A. If employee is currently on a designated break
      if (currentBreakRef.current) {
        setBreakElapsedSec(prev => prev + elapsedSec);
        idleAccumulator.current += elapsedSec;
        setIsAway(prev => (prev ? false : prev));
        setShowWarningModal(prev => (prev ? false : prev));
        return;
      }

      // B. Determine Active vs Idle (Away)
      if (timeSinceLastActivitySec >= idleThreshSec || isTabHidden) {
        if (isCurrentlyActive.current) {
          isCurrentlyActive.current = false;
          setIsAway(prev => (prev ? prev : true));
        }
        idleAccumulator.current += elapsedSec;
      } else {
        if (!isCurrentlyActive.current) {
          isCurrentlyActive.current = true;
          setIsAway(prev => (!prev ? prev : false));
        }
        activeAccumulator.current += elapsedSec;
      }

      // C. Inactivity Timeout Countdown (Session Expiry)
      // Native Mobile APK sessions stay logged in so background field GPS tracking is never interrupted.
      const isNativeMobileApp = typeof window !== 'undefined' && Boolean(window.Capacitor?.isNativePlatform?.());
      if (settingsRef.current.enableAutoLogout && settingsLoadedRef.current && !isNativeMobileApp) {
        const remaining = Math.max(0, inactivityMaxSec - timeSinceLastActivitySec);
        setTimeLeftSeconds(prev => (prev === remaining ? prev : remaining));

        const shouldWarn = remaining <= warningSec && remaining > 0;
        setShowWarningModal(prev => (prev === shouldWarn ? prev : shouldWarn));

        if (remaining <= 0 && !isLoggingOut.current) {
          isLoggingOut.current = true;
          handleAutoLogout();
        }
      }
    };

    const timer = setInterval(checkTimeout, 1000);

    // Instant verification when returning from lockscreen or background tab
    const handleVisibilityChange = () => {
      checkTimeout();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  // 4. Periodic Heartbeat to Server (Every 60 Seconds with Offline Retention & Full Accuracy)
  useEffect(() => {
    const sendHeartbeat = async () => {
      if (isLoggingOut.current) return;
      const activeInc = activeAccumulator.current;
      const idleInc = idleAccumulator.current;

      if (activeInc === 0 && idleInc === 0) return;

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        // Keep accumulating in memory while offline
        return;
      }

      activeAccumulator.current = 0;
      idleAccumulator.current = 0;

      try {
        const res = await recordUserActivityHeartbeat({
          activeSecondsIncrement: activeInc,
          idleSecondsIncrement: idleInc,
          status: currentBreakRef.current ? 'on_break' : isCurrentlyActive.current ? 'working' : 'away',
          device: getClientDeviceSignature()
        });

        if (res && res.valid === false) {
          lockLocalDbCrypto();
          try { sessionStorage.clear(); } catch (e) {}
          let sid = '';
          try { sid = getOrCreateClientDeviceId() || ''; } catch (e) {}
          window.location.replace(sid ? `/auth/logout?reason=force_logout&sid=${encodeURIComponent(sid)}` : '/auth/logout?reason=force_logout');
          return;
        }

        if (res?.success && res.todaySummary) {
          setTodayActiveSec(res.todaySummary.activeSeconds);
          setTodayIdleSec(res.todaySummary.idleSeconds);
          if (Array.isArray(res.todaySummary.breaks)) {
            setTodayBreaksList(res.todaySummary.breaks);
          }
        }
      } catch (err) {
        console.warn('Activity heartbeat network error, restoring seconds:', err);
        // Restore seconds to accumulator so zero tracking is lost
        activeAccumulator.current += activeInc;
        idleAccumulator.current += idleInc;
      }
    };

    const interval = setInterval(sendHeartbeat, 60000);
    const flushOnLeave = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'hidden') {
        void sendHeartbeat();
      }
    };
    document.addEventListener('visibilitychange', flushOnLeave);
    window.addEventListener('pagehide', flushOnLeave);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', flushOnLeave);
      window.removeEventListener('pagehide', flushOnLeave);
    };
  }, []);

  // 5. Break Handlers (with double-click protection & lock)
  const handleStartBreak = async (breakTypeObj) => {
    if (breakActionLock.current) return;
    breakActionLock.current = true;
    setActionLoading(true);

    const nowIso = new Date().toISOString();
    const localBreak = {
      id: `brk_${Date.now()}`,
      type: breakTypeObj.label || 'Break',
      icon: breakTypeObj.icon || '☕',
      startTime: nowIso,
      startTimeFormatted: new Date(nowIso).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true })
    };

    // Instant local state update (Zero lag / Never stuck)
    setCurrentBreak(localBreak);
    setBreakElapsedSec(0);
    setShowBreakModal(false);
    setIsDropdownOpen(false);

    try {
      if (typeof window !== 'undefined') {
        localStorage.setItem('crm_active_break', JSON.stringify(localBreak));
      }
    } catch (e) {}

    // Background server sync
    try {
      const res = await startEmployeeBreak({
        breakType: breakTypeObj.label,
        breakIcon: breakTypeObj.icon,
        userEmail
      });
      if (res?.currentBreak) {
        setCurrentBreak(res.currentBreak);
      }
    } catch (err) {
      console.error('Failed to sync start break with server:', err);
    } finally {
      setTimeout(() => {
        breakActionLock.current = false;
        setActionLoading(false);
      }, 1000);
    }
  };

  const handleEndBreak = async () => {
    if (breakActionLock.current) return;
    breakActionLock.current = true;
    setActionLoading(true);

    // Instant local state resume
    setCurrentBreak(null);
    setBreakElapsedSec(0);
    handleUserActivity();

    try {
      if (typeof window !== 'undefined') {
        localStorage.removeItem('crm_active_break');
      }
    } catch (e) {}

    // Background server sync
    try {
      await endEmployeeBreak({ userEmail });
    } catch (err) {
      console.error('Failed to sync end break with server:', err);
    } finally {
      setTimeout(() => {
        breakActionLock.current = false;
        setActionLoading(false);
      }, 1000);
    }
  };

  // 6. Handle Auto Logout
  const handleAutoLogout = () => {
    let sid = '';
    try {
      sid = getOrCreateClientDeviceId() || '';
    } catch (e) {}
    try {
      lockLocalDbCrypto();
      sessionStorage.clear();
    } catch (err) {
      console.error('Auto logout error:', err);
    } finally {
      window.location.replace(
        sid
          ? `/auth/logout?reason=inactivity_timeout&sid=${encodeURIComponent(sid)}`
          : '/auth/logout?reason=inactivity_timeout'
      );
    }
  };

  // Helper formatting for minutes:seconds (e.g. 45:12)
  const formatTimeRemaining = (totalSeconds) => {
    const m = Math.floor(totalSeconds / 60);
    const s = totalSeconds % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const formatHoursMinutes = (totalSeconds) => {
    const h = Math.floor(totalSeconds / 3600);
    const m = Math.floor((totalSeconds % 3600) / 60);
    if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
    return `${m}m`;
  };

  if (!settingsLoaded || !settings.showTimerInHeader) return null;

  // Determine badge styling based on remaining time & break status
  const isUrgent = timeLeftSeconds <= (settings.warningSeconds || 60);
  const isLowTime = timeLeftSeconds <= 300;

  let badgePillClass = 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-400';
  let badgeTextClass = 'text-emerald-700 dark:text-emerald-400';
  let dotClass = 'bg-emerald-500 shadow-[0_0_6px_#10b981]';

  if (currentBreak) {
    badgePillClass = 'bg-orange-500/10 border-orange-500/35 text-orange-700 dark:text-orange-400';
    badgeTextClass = 'text-orange-700 dark:text-orange-400';
    dotClass = 'bg-orange-500 shadow-[0_0_6px_#f97316]';
  } else if (isUrgent) {
    badgePillClass = 'bg-rose-500/10 border-rose-500/40 text-rose-700 dark:text-rose-400 shadow-[0_0_10px_rgba(239,68,68,0.35)] animate-pulse';
    badgeTextClass = 'text-rose-700 dark:text-rose-400';
    dotClass = 'bg-rose-500 shadow-[0_0_6px_#ef4444]';
  } else if (isLowTime || isAway) {
    badgePillClass = 'bg-amber-500/10 border-amber-500/35 text-amber-700 dark:text-amber-400';
    badgeTextClass = 'text-amber-700 dark:text-amber-400';
    dotClass = 'bg-amber-500 shadow-[0_0_6px_#f59e0b]';
  }

  return (
    <>
      {/* ========================================================================= */}
      {/* 1. TOPBAR LIVE SESSION TIMER & BREAK CONTROLS */}
      {/* ========================================================================= */}
      <div className="flex items-center gap-2" ref={dropdownContainerRef}>
        
        {/* If ON BREAK: Show Prominent End Break Button */}
        {currentBreak ? (
          <div className="flex items-center gap-1.5">
            <div className="flex items-center gap-[0.45rem] px-3 py-1.5 bg-orange-500/15 border border-solid border-orange-500/40 rounded-[10px] text-orange-700 dark:text-orange-300 text-[0.82rem] font-bold shadow-[0_0_10px_rgba(249,115,22,0.2)] animate-pulse">
              <span>{currentBreak.icon || '☕'}</span>
              <span>{currentBreak.type || 'On Break'}</span>
              <span className="font-mono tabular-nums text-[0.85rem]">
                ({formatTimeRemaining(breakElapsedSec)})
              </span>
            </div>

            <button
              type="button"
              onClick={handleEndBreak}
              disabled={actionLoading}
              className="flex items-center gap-1.5 px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white border-0 rounded-lg font-bold text-[0.8rem] cursor-pointer shadow-sm transition-colors disabled:opacity-60"
              title="Click to end break and resume working"
            >
              <Play size={14} fill="#ffffff" />
              <span>Resume Work</span>
            </button>
          </div>
        ) : (
          /* Normal Working / Session Timer Click-to-Open Dropdown */
          <div className="relative">
            <div
              onClick={() => {
                handleUserActivity();
                setIsDropdownOpen(prev => !prev);
              }}
              className={`flex items-center gap-[0.45rem] px-2.5 py-1.5 border border-solid rounded-[10px] text-[0.8rem] font-semibold cursor-pointer select-none transition-all duration-200 ${
                isDropdownOpen
                  ? 'bg-accent/10 border-accent text-accent ring-2 ring-accent/20'
                  : `${badgePillClass} shadow-xs`
              }`}
              title="Click to view work time or take a break"
            >
              <span className={`w-2 h-2 rounded-full inline-block shrink-0 ${dotClass}`} />

              <Clock size={14} className={isDropdownOpen ? 'text-accent' : badgeTextClass} />
              
              <span className="font-mono tabular-nums tracking-wide text-[0.82rem]">
                {formatTimeRemaining(timeLeftSeconds)}
              </span>

              <span className="desktop-only text-[0.7rem] opacity-85 font-medium">
                {isAway ? 'Away' : 'Active'}
              </span>
            </div>

            {/* Click-to-Open Dropdown Menu */}
            {isDropdownOpen && (
              <div
                className="crm-saas-card absolute top-[calc(100%+6px)] right-0 w-[270px] p-4 shadow-xl z-[100000] text-[0.82rem] text-ink"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between mb-2.5 border-b border-solid border-line pb-2">
                  <span className="font-bold flex items-center gap-1.5 text-[0.85rem] text-ink">
                    <Activity size={16} className="text-accent shrink-0" /> Work & Session Time
                  </span>
                  <span
                    className={`text-[0.7rem] px-2 py-0.5 rounded-full font-bold ${
                      isAway
                        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    }`}
                  >
                    {isAway ? '🟡 Away (Idle)' : '🟢 Working'}
                  </span>
                </div>

                <div className="flex flex-col gap-1.5 text-muted mb-3.5 tabular-nums">
                  <div className="flex justify-between">
                    <span>Inactivity Timeout:</span>
                    <strong className="text-ink">{settings.inactivityTimeoutMinutes} mins</strong>
                  </div>
                  <div className="flex justify-between">
                    <span>Remaining Before Logout:</span>
                    <strong className={`font-mono ${badgeTextClass}`}>{formatTimeRemaining(timeLeftSeconds)}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span>Active Work Today:</span>
                    <strong className="text-emerald-600 dark:text-emerald-400">{formatHoursMinutes(todayActiveSec)}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span>Lunch / Breaks Today:</span>
                    <strong className="text-amber-600 dark:text-amber-400">{formatHoursMinutes(todayIdleSec)}</strong>
                  </div>
                </div>

                {/* Take Break Button & Reset Button */}
                <div className="flex flex-col gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setShowBreakModal(true);
                      setIsDropdownOpen(false);
                    }}
                    className="w-full py-2 px-3 bg-orange-600 hover:bg-orange-700 text-white border-0 rounded-lg font-bold text-[0.82rem] cursor-pointer flex items-center justify-center gap-1.5 shadow-sm transition-colors"
                  >
                    <Coffee size={16} />
                    <span>☕ Take a Break (Tea / Rest)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      handleUserActivity();
                      setIsDropdownOpen(false);
                    }}
                    className="crm-saas-btn-secondary w-full py-2 px-3 border border-solid text-[0.78rem] cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <RefreshCw size={13} /> Reset / Extend Session
                  </button>

                  {/* Setup Rules Link for Admin */}
                  {(userRole === 'admin' || userRole === 'Admin' || userRole === 'master_admin') && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsDropdownOpen(false);
                        window.history.pushState(null, '', '/settings/sessions');
                        window.dispatchEvent(new CustomEvent('setting_subtab_change', { detail: 'sessions' }));
                      }}
                      className="w-full py-1.5 px-2 bg-transparent hover:bg-accent/10 text-accent border border-dashed border-line-strong rounded-lg font-semibold text-xs cursor-pointer flex items-center justify-center gap-1.5 mt-0.5 transition-colors"
                      title="Setup Inactivity Timeout, Work Hours & Break Rules"
                    >
                      <Sliders size={13} />
                      <span>Setup Work & Break Rules</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* 2. BREAK SELECTION MODAL (TEA, LUNCH, WASHROOM, REST, ETC.) */}
      {/* ========================================================================= */}
      {showBreakModal && (
        <div className="crm-saas-modal-backdrop z-[99999]">
          <div className="crm-saas-modal max-w-[460px] w-full p-6">
            <div className="flex items-center justify-between mb-4 border-b border-solid border-line pb-3">
              <div className="flex items-center gap-2">
                <Coffee size={22} className="text-orange-600 dark:text-orange-400" />
                <h3 className="m-0 text-[1.15rem] text-ink font-bold">
                  Take a Break
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowBreakModal(false)}
                className="bg-transparent border-0 cursor-pointer text-muted hover:text-ink hover:bg-raised rounded-lg p-1 flex items-center justify-center transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <p className="text-[0.85rem] text-muted m-0 mb-4">
              Select your break reason. Exact Start Time and Duration will be tracked accurately for shift records.
            </p>

            {/* Break Options Grid */}
            <div className="flex flex-col gap-2 mb-5">
              {((Array.isArray(settings.breakRules) && settings.breakRules.length > 0)
                ? settings.breakRules.filter(b => b.enabled !== false)
                : BREAK_TYPES
              ).map(b => {
                const timesTaken = (todayBreaksList || []).filter(item => {
                  const isMatch = isBreakMatchingRule(item, b);
                  if (!isMatch) return false;

                  // Strict Daily Date Check: Ignore past days' breaks
                  if (item.startTime) {
                    try {
                      const itemDateStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(item.startTime));
                      const todayDateStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
                      if (itemDateStr !== todayDateStr) return false;
                    } catch {
                      if (new Date(item.startTime).toDateString() !== new Date().toDateString()) return false;
                    }
                  }
                  return true;
                }).length;
                const maxLimit = b.maxPerDay !== undefined ? Number(b.maxPerDay) : 2;
                const isQuotaReached = maxLimit > 0 && timesTaken >= maxLimit;

                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={async () => {
                      if (isQuotaReached) {
                        if (!(await crmConfirm(`⚠️ You have already taken this break ${timesTaken}/${maxLimit} times today. Taking extra breaks will be flagged. Do you still want to proceed?`))) {
                          return;
                        }
                      }
                      handleStartBreak(b);
                    }}
                    disabled={actionLoading}
                    className={`flex items-center justify-between px-4 py-3 rounded-[10px] border border-solid cursor-pointer transition-all text-left disabled:opacity-60 ${
                      isQuotaReached
                        ? 'border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 hover:border-rose-500/60'
                        : 'border-line bg-raised hover:bg-orange-500/10 hover:border-orange-400/60'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <span className="text-[1.4rem]">{b.icon || '☕'}</span>
                      <div>
                        <div className="font-bold text-[0.9rem] text-ink flex items-center gap-1.5 flex-wrap">
                          <span>{b.label}</span>
                          {isQuotaReached ? (
                            <span className="text-[0.68rem] px-1.5 py-0.5 rounded-md bg-rose-500/15 text-rose-600 dark:text-rose-400 font-bold border border-solid border-rose-500/35 tabular-nums">
                              Quota Reached ({timesTaken}/{maxLimit})
                            </span>
                          ) : maxLimit > 0 ? (
                            <span className="text-[0.68rem] px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 font-bold border border-solid border-emerald-500/35 tabular-nums">
                              {timesTaken}/{maxLimit} used
                            </span>
                          ) : null}
                        </div>
                        <div className="text-xs text-muted mt-0.5 tabular-nums">
                          Limit: <b>{b.defaultMins} mins</b> {maxLimit > 0 ? `• Max: ${maxLimit} times/day` : '• Unlimited per day'}
                        </div>
                      </div>
                    </div>
                    <ChevronRight size={16} className={isQuotaReached ? 'text-rose-600 dark:text-rose-400' : 'text-muted'} />
                  </button>
                );
              })}
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setShowBreakModal(false)}
                className="crm-saas-btn-secondary border border-solid px-4 py-2 text-[0.85rem] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 3. SESSION EXPIRY WARNING MODAL (< 60 SECONDS) */}
      {/* ========================================================================= */}
      {showWarningModal && !currentBreak && (
        <div className="crm-saas-modal-backdrop z-[99999]">
          <div className="crm-saas-modal max-w-[440px] w-full px-7 py-8 text-center border-2 border-solid border-rose-500/70">
            <div className="w-16 h-16 rounded-full bg-rose-500/15 text-rose-600 dark:text-rose-400 inline-flex items-center justify-center mb-4">
              <AlertTriangle size={34} />
            </div>

            <h2 className="text-xl font-bold text-ink m-0 mb-2">
              Session Expiry Warning!
            </h2>

            <p className="text-[0.9rem] text-muted m-0 mb-5 leading-relaxed">
              You have been inactive for a while. For data security, your session will automatically terminate in:
            </p>

            <div className="bg-rose-500/10 border-2 border-dashed border-rose-500/45 p-3 rounded-xl mb-6 inline-block min-w-[180px]">
              <span className="text-4xl font-extrabold font-mono tabular-nums text-rose-600 dark:text-rose-400 tracking-wider">
                {formatTimeRemaining(timeLeftSeconds)}
              </span>
            </div>

            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={handleUserActivity}
                className="w-full py-3.5 bg-emerald-600 hover:bg-emerald-700 text-white border-0 rounded-[10px] font-bold text-base cursor-pointer flex items-center justify-center gap-2 shadow-md transition-colors"
              >
                <UserCheck size={18} /> I Am Still Working (Keep Active)
              </button>

              <button
                type="button"
                onClick={handleAutoLogout}
                className="w-full py-2.5 bg-transparent hover:bg-raised text-muted hover:text-ink border-0 rounded-lg font-medium text-[0.85rem] cursor-pointer transition-colors"
              >
                Log Out Now
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
