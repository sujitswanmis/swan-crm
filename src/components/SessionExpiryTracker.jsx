'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Clock, ShieldAlert, Activity, CheckCircle2, RefreshCw, AlertTriangle, UserCheck, Coffee, Utensils, Play, X, ChevronRight, Droplets, Users, BedDouble, Sliders } from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import { getSessionSecuritySettings, recordUserActivityHeartbeat, startEmployeeBreak, endEmployeeBreak, getCurrentEmployeeStatus } from '@/app/actions/sessionSettings';
import { getClientDeviceSignature } from '@/utils/deviceSessionId';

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
          window.location.href = '/login?reason=force_logout';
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
  const handleAutoLogout = async () => {
    try {
      const supabase = createClient();
      try {
        const { logAuditAction } = await import('@/app/actions/audit');
        await logAuditAction('Session Auto-Logout', 'Session automatically logged out due to inactivity timeout');
      } catch (e) {}
      await supabase.auth.signOut({ scope: 'local' });
    } catch (err) {
      console.error('Auto logout error:', err);
    } finally {
      window.location.href = '/auth/logout?reason=inactivity_timeout';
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

  let badgeBg = '#f0fdf4';
  let badgeBorder = '#bbf7d0';
  let badgeColor = '#15803d';
  let dotColor = '#10b981';

  if (currentBreak) {
    badgeBg = '#fff7ed';
    badgeBorder = '#ffedd5';
    badgeColor = '#c2410c';
    dotColor = '#f97316';
  } else if (isUrgent) {
    badgeBg = '#fef2f2';
    badgeBorder = '#fecaca';
    badgeColor = '#b91c1c';
    dotColor = '#ef4444';
  } else if (isLowTime || isAway) {
    badgeBg = '#fffbeb';
    badgeBorder = '#fde68a';
    badgeColor = '#b45309';
    dotColor = '#f59e0b';
  }

  return (
    <>
      {/* ========================================================================= */}
      {/* 1. TOPBAR LIVE SESSION TIMER & BREAK CONTROLS */}
      {/* ========================================================================= */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }} ref={dropdownContainerRef}>
        
        {/* If ON BREAK: Show Prominent End Break Button */}
        {currentBreak ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <div 
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.45rem',
                padding: '0.35rem 0.75rem',
                backgroundColor: '#fff7ed',
                border: '1px solid #fdba74',
                borderRadius: '10px',
                color: '#c2410c',
                fontSize: '0.82rem',
                fontWeight: 700,
                boxShadow: '0 0 10px rgba(249, 115, 22, 0.25)',
                animation: 'pulse 1.5s infinite'
              }}
            >
              <span>{currentBreak.icon || '☕'}</span>
              <span>{currentBreak.type || 'On Break'}</span>
              <span style={{ fontFamily: 'monospace', fontSize: '0.85rem' }}>
                ({formatTimeRemaining(breakElapsedSec)})
              </span>
            </div>

            <button
              type="button"
              onClick={handleEndBreak}
              disabled={actionLoading}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.35rem',
                padding: '0.4rem 0.85rem',
                backgroundColor: '#16a34a',
                color: '#ffffff',
                border: 'none',
                borderRadius: '8px',
                fontWeight: 700,
                fontSize: '0.8rem',
                cursor: 'pointer',
                boxShadow: '0 4px 10px rgba(22, 163, 74, 0.3)',
                transition: 'all 0.15s'
              }}
              title="Click to end break and resume working"
            >
              <Play size={14} fill="#ffffff" />
              <span>Resume Work</span>
            </button>
          </div>
        ) : (
          /* Normal Working / Session Timer Click-to-Open Dropdown */
          <div style={{ position: 'relative' }}>
            <div
              onClick={() => {
                handleUserActivity();
                setIsDropdownOpen(prev => !prev);
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.45rem',
                padding: '0.35rem 0.65rem',
                backgroundColor: isDropdownOpen ? 'rgba(67, 56, 202, 0.08)' : badgeBg,
                border: isDropdownOpen ? '1px solid var(--accent-color, #4338ca)' : `1px solid ${badgeBorder}`,
                borderRadius: '10px',
                color: isDropdownOpen ? 'var(--accent-color, #4338ca)' : badgeColor,
                fontSize: '0.8rem',
                fontWeight: 600,
                cursor: 'pointer',
                userSelect: 'none',
                transition: 'all 0.2s',
                boxShadow: isUrgent ? '0 0 10px rgba(239, 68, 68, 0.4)' : (isDropdownOpen ? '0 0 0 2px rgba(67, 56, 202, 0.2)' : '0 1px 2px rgba(0,0,0,0.04)'),
                animation: isUrgent ? 'pulse 1s infinite' : 'none'
              }}
              title="Click to view work time or take a break"
            >
              <span 
                style={{
                  width: '8px',
                  height: '8px',
                  borderRadius: '50%',
                  backgroundColor: dotColor,
                  display: 'inline-block',
                  boxShadow: `0 0 6px ${dotColor}`
                }}
              />

              <Clock size={14} style={{ color: isDropdownOpen ? 'var(--accent-color, #4338ca)' : badgeColor }} />
              
              <span style={{ fontFamily: 'monospace', letterSpacing: '0.5px', fontSize: '0.82rem' }}>
                {formatTimeRemaining(timeLeftSeconds)}
              </span>

              <span style={{ fontSize: '0.7rem', opacity: 0.85, fontWeight: 500 }} className="desktop-only">
                {isAway ? 'Away' : 'Active'}
              </span>
            </div>

            {/* Click-to-Open Dropdown Menu */}
            {isDropdownOpen && (
              <div 
                style={{
                  position: 'absolute',
                  top: 'calc(100% + 6px)',
                  right: 0,
                  width: '270px',
                  backgroundColor: 'var(--bg-surface, #ffffff)',
                  border: '1px solid var(--border-light, #e2e8f0)',
                  borderRadius: '14px',
                  padding: '1rem',
                  boxShadow: '0 15px 35px -5px rgba(0,0,0,0.2), 0 5px 15px rgba(0,0,0,0.08)',
                  zIndex: 100000,
                  fontSize: '0.82rem',
                  color: 'var(--text-primary, #0f172a)',
                  animation: 'fadeIn 0.15s ease-out'
                }}
                onClick={(e) => e.stopPropagation()}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.65rem', borderBottom: '1px solid var(--border-light, #e2e8f0)', paddingBottom: '0.5rem' }}>
                  <span style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.85rem' }}>
                    <Activity size={16} color="var(--accent-color, #4338ca)" /> Work & Session Time
                  </span>
                  <span style={{ 
                    fontSize: '0.7rem', 
                    padding: '0.15rem 0.45rem', 
                    borderRadius: '10px', 
                    backgroundColor: isAway ? '#fef3c7' : '#dcfce7',
                    color: isAway ? '#b45309' : '#166534',
                    fontWeight: 700
                  }}>
                    {isAway ? '🟡 Away (Idle)' : '🟢 Working'}
                  </span>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', color: 'var(--text-secondary, #64748b)', marginBottom: '0.85rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Inactivity Timeout:</span>
                    <strong style={{ color: 'var(--text-primary, #0f172a)' }}>{settings.inactivityTimeoutMinutes} mins</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Remaining Before Logout:</span>
                    <strong style={{ color: badgeColor, fontFamily: 'monospace' }}>{formatTimeRemaining(timeLeftSeconds)}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Active Work Today:</span>
                    <strong style={{ color: '#16a34a' }}>{formatHoursMinutes(todayActiveSec)}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Lunch / Breaks Today:</span>
                    <strong style={{ color: '#d97706' }}>{formatHoursMinutes(todayIdleSec)}</strong>
                  </div>
                </div>

                {/* Take Break Button & Reset Button */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                  <button
                    type="button"
                    onClick={() => {
                      setShowBreakModal(true);
                      setIsDropdownOpen(false);
                    }}
                    style={{
                      width: '100%',
                      padding: '0.55rem',
                      backgroundColor: '#ea580c',
                      color: 'white',
                      border: 'none',
                      borderRadius: '8px',
                      fontWeight: 700,
                      fontSize: '0.82rem',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '0.45rem',
                      boxShadow: '0 2px 8px rgba(234, 88, 12, 0.3)',
                      transition: 'all 0.15s'
                    }}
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
                    style={{
                      width: '100%',
                      padding: '0.5rem',
                      backgroundColor: 'var(--bg-surface, #f8fafc)',
                      color: 'var(--text-primary, #0f172a)',
                      border: '1px solid var(--border-light, #cbd5e1)',
                      borderRadius: '8px',
                      fontWeight: 600,
                      fontSize: '0.78rem',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '0.35rem'
                    }}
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
                      style={{
                        width: '100%',
                        padding: '0.45rem',
                        backgroundColor: 'transparent',
                        color: 'var(--accent-color, #4338ca)',
                        border: '1px dashed var(--border-light, #cbd5e1)',
                        borderRadius: '8px',
                        fontWeight: 600,
                        fontSize: '0.75rem',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '0.35rem',
                        marginTop: '0.1rem'
                      }}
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
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(15, 23, 42, 0.7)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 99999,
          padding: '1rem'
        }}>
          <div style={{
            backgroundColor: '#ffffff',
            borderRadius: '16px',
            maxWidth: '460px',
            width: '100%',
            padding: '1.5rem',
            boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.35)',
            animation: 'scaleIn 0.2s ease-out'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem', borderBottom: '1px solid #f1f5f9', paddingBottom: '0.75rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Coffee size={22} color="#ea580c" />
                <h3 style={{ margin: 0, fontSize: '1.15rem', color: '#0f172a', fontWeight: 700 }}>
                  Take a Break
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowBreakModal(false)}
                style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#94a3b8' }}
              >
                <X size={18} />
              </button>
            </div>

            <p style={{ fontSize: '0.85rem', color: '#64748b', margin: '0 0 1rem 0' }}>
              Select your break reason. Exact Start Time and Duration will be tracked accurately for shift records.
            </p>

            {/* Break Options Grid */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginBottom: '1.25rem' }}>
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
                    onClick={() => {
                      if (isQuotaReached) {
                        if (!confirm(`⚠️ You have already taken this break ${timesTaken}/${maxLimit} times today. Taking extra breaks will be flagged. Do you still want to proceed?`)) {
                          return;
                        }
                      }
                      handleStartBreak(b);
                    }}
                    disabled={actionLoading}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '0.75rem 1rem',
                      borderRadius: '10px',
                      border: isQuotaReached ? '1px solid #fecaca' : '1px solid #e2e8f0',
                      backgroundColor: isQuotaReached ? '#fff5f5' : '#f8fafc',
                      cursor: 'pointer',
                      transition: 'all 0.15s',
                      textAlign: 'left'
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.backgroundColor = isQuotaReached ? '#fee2e2' : '#fff7ed';
                      e.currentTarget.style.borderColor = isQuotaReached ? '#f87171' : '#fdba74';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.backgroundColor = isQuotaReached ? '#fff5f5' : '#f8fafc';
                      e.currentTarget.style.borderColor = isQuotaReached ? '#fecaca' : '#e2e8f0';
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                      <span style={{ fontSize: '1.4rem' }}>{b.icon || '☕'}</span>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: '0.9rem', color: '#0f172a', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                          <span>{b.label}</span>
                          {isQuotaReached ? (
                            <span style={{ fontSize: '0.68rem', padding: '0.15rem 0.45rem', borderRadius: '6px', backgroundColor: '#fee2e2', color: '#dc2626', fontWeight: 700, border: '1px solid #fca5a5' }}>
                              Quota Reached ({timesTaken}/{maxLimit})
                            </span>
                          ) : maxLimit > 0 ? (
                            <span style={{ fontSize: '0.68rem', padding: '0.15rem 0.45rem', borderRadius: '6px', backgroundColor: '#dcfce7', color: '#166534', fontWeight: 700, border: '1px solid #bbf7d0' }}>
                              {timesTaken}/{maxLimit} used
                            </span>
                          ) : null}
                        </div>
                        <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '0.1rem' }}>
                          Limit: <b>{b.defaultMins} mins</b> {maxLimit > 0 ? `• Max: ${maxLimit} times/day` : '• Unlimited per day'}
                        </div>
                      </div>
                    </div>
                    <ChevronRight size={16} color={isQuotaReached ? '#dc2626' : '#94a3b8'} />
                  </button>
                );
              })}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                onClick={() => setShowBreakModal(false)}
                style={{
                  padding: '0.5rem 1rem',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  backgroundColor: '#ffffff',
                  color: '#475569',
                  fontWeight: 600,
                  fontSize: '0.85rem',
                  cursor: 'pointer'
                }}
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
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(15, 23, 42, 0.75)',
          backdropFilter: 'blur(6px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 99999,
          padding: '1rem'
        }}>
          <div style={{
            backgroundColor: '#ffffff',
            borderRadius: '16px',
            maxWidth: '440px',
            width: '100%',
            padding: '2rem 1.75rem',
            textAlign: 'center',
            boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.35)',
            border: '2px solid #f87171',
            animation: 'scaleIn 0.2s ease-out'
          }}>
            <div style={{
              width: '64px',
              height: '64px',
              borderRadius: '50%',
              backgroundColor: '#fee2e2',
              color: '#dc2626',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: '1rem'
            }}>
              <AlertTriangle size={34} />
            </div>

            <h2 style={{ fontSize: '1.25rem', fontWeight: 700, color: '#0f172a', margin: '0 0 0.5rem 0' }}>
              Session Expiry Warning!
            </h2>

            <p style={{ fontSize: '0.9rem', color: '#475569', marginBottom: '1.25rem', lineHeight: 1.5 }}>
              You have been inactive for a while. For data security, your session will automatically terminate in:
            </p>

            <div style={{
              backgroundColor: '#fef2f2',
              border: '2px dashed #fca5a5',
              padding: '0.75rem',
              borderRadius: '12px',
              marginBottom: '1.5rem',
              display: 'inline-block',
              minWidth: '180px'
            }}>
              <span style={{
                fontSize: '2.25rem',
                fontWeight: 800,
                fontFamily: 'monospace',
                color: '#dc2626',
                letterSpacing: '2px'
              }}>
                {formatTimeRemaining(timeLeftSeconds)}
              </span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <button
                type="button"
                onClick={handleUserActivity}
                style={{
                  width: '100%',
                  padding: '0.85rem',
                  backgroundColor: '#16a34a',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '10px',
                  fontWeight: 700,
                  fontSize: '1rem',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.5rem',
                  boxShadow: '0 4px 12px rgba(22, 163, 74, 0.3)'
                }}
              >
                <UserCheck size={18} /> I Am Still Working (Keep Active)
              </button>

              <button
                type="button"
                onClick={handleAutoLogout}
                style={{
                  width: '100%',
                  padding: '0.65rem',
                  backgroundColor: 'transparent',
                  color: '#64748b',
                  border: 'none',
                  fontWeight: 500,
                  fontSize: '0.85rem',
                  cursor: 'pointer'
                }}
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
