'use client';

import React, { useState, useEffect, useRef, useImperativeHandle, forwardRef, useCallback } from 'react';
import { Clock, Play, Square, ShieldCheck, BarChart3, X, RefreshCw, AlertCircle, CheckCircle2 } from 'lucide-react';

async function postWorkSessionApi(payload, { keepalive = false } = {}) {
  const res = await fetch('/api/leads/work-session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    keepalive
  });
  return res.json();
}

async function getWorkSessionApi(params) {
  const qs = new URLSearchParams(params).toString();
  const res = await fetch(`/api/leads/work-session?${qs}`, { cache: 'no-store' });
  return res.json();
}

const IDLE_THRESHOLD_MS = 120 * 1000; // 2 minutes inactivity = idle
const HEARTBEAT_INTERVAL_MS = 30 * 1000; // 30 seconds DB heartbeat

const EMPTY_ACTIONS_SUMMARY = () => ({
  status_changed: false,
  remark_added: false,
  field_updated: false,
  followup_updated: false,
  field_visit_assigned: false,
  profile_edited: false,
  action_count: 0
});

export function isAdminOrSuperAdminRole(role) {
  const normalized = String(role || '').toLowerCase().trim().replace(/[\s-]+/g, '_');
  return (
    normalized === 'admin' ||
    normalized === 'super_admin' ||
    normalized === 'superadmin' ||
    normalized === 'master_admin' ||
    normalized === 'masteradmin' ||
    normalized === 'tenant_admin'
  );
}

export function getTodayISTDateClient() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
}

export function formatDurationClock(totalSec) {
  const sec = Math.max(0, Math.floor(Number(totalSec) || 0));
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const rem = sec % 60;
  const pad = (n) => String(n).padStart(2, '0');
  if (hrs > 0) return `${pad(hrs)}:${pad(mins)}:${pad(rem)}`;
  return `${pad(mins)}:${pad(rem)}`;
}

export function formatDurationHuman(totalSec) {
  const sec = Math.max(0, Math.floor(Number(totalSec) || 0));
  if (sec < 60) return `${sec}s`;
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const rem = sec % 60;
  if (hrs > 0) return `${hrs}h ${mins}m ${rem}s`;
  return `${mins}m ${rem}s`;
}

export function formatISTDateTime(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true
    });
  } catch {
    return String(iso);
  }
}

const CHECKOUT_REASON_LABELS = {
  manual: 'Manual Check-Out',
  auto_close: 'Auto (Popup Closed)',
  auto_next_lead: 'Auto (Next Lead)',
  auto_prev_lead: 'Auto (Prev Lead)',
  auto_minimize: 'Auto (Minimized)',
  auto_switch_lead: 'Auto (Switched Lead)',
  auto_unload: 'Auto (Tab/Browser Closed)',
  auto_idle_timeout: 'Auto (Idle Timeout)'
};

const ACTION_BADGE_MAP = [
  { key: 'status_changed', label: 'Stage/Status', bg: '#eff6ff', color: '#1d4ed8', border: '#bfdbfe' },
  { key: 'remark_added', label: 'Remark', bg: '#ecfdf5', color: '#047857', border: '#a7f3d0' },
  { key: 'field_updated', label: 'Details', bg: '#f5f3ff', color: '#6d28d9', border: '#ddd6fe' },
  { key: 'followup_updated', label: 'Follow-Up', bg: '#fffbeb', color: '#b45309', border: '#fde68a' },
  { key: 'field_visit_assigned', label: 'Field Visit', bg: '#eef2ff', color: '#4338ca', border: '#c7d2fe' },
  { key: 'profile_edited', label: 'Profile Edit', bg: '#fdf2f8', color: '#be185d', border: '#fbcfe8' }
];

export function LeadWorkSessionsHistoryList({ sessions = [], totals = {} }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
      <div style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: '0.6rem',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '0.65rem 0.85rem',
        borderRadius: '8px',
        backgroundColor: 'var(--bg-primary, #f8fafc)',
        border: '1px solid var(--border-light, #e2e8f0)',
        fontSize: '0.78rem'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
          <span><strong>Sessions:</strong> {totals?.sessionCount ?? sessions.length}</span>
          <span><strong>Total Time:</strong> {formatDurationHuman(totals?.totalSeconds || 0)}</span>
          <span style={{ color: '#047857' }}><strong>Active Time:</strong> {formatDurationHuman(totals?.totalActiveSeconds || 0)}</span>
        </div>
        <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>All times in IST (Asia/Kolkata)</span>
      </div>

      {sessions.length === 0 ? (
        <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', fontStyle: 'italic', margin: '0.25rem 0' }}>
          No work check-in sessions recorded on this lead yet.
        </p>
      ) : (
        sessions.map((s) => {
          const isActive = s.status === 'active';
          const summary = s.actions_summary || {};
          const reasonLabel = CHECKOUT_REASON_LABELS[s.checkout_reason] || s.checkout_reason || (isActive ? 'In Progress' : 'Completed');
          return (
            <div
              key={s.id}
              style={{
                padding: '0.8rem 0.95rem',
                borderRadius: '8px',
                backgroundColor: isActive ? '#f0fdf4' : 'var(--th-bg, #f8fafc)',
                border: isActive ? '1px solid #86efac' : '1px solid var(--border-light, #e2e8f0)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.4rem'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 700, fontSize: '0.85rem', color: 'var(--text-primary)' }}>
                    👤 {s.user_name || 'Employee'}
                  </span>
                  {s.user_role && (
                    <span style={{ fontSize: '0.68rem', padding: '1px 6px', borderRadius: '9999px', backgroundColor: '#e2e8f0', color: '#475569', fontWeight: 600 }}>
                      {s.user_role}
                    </span>
                  )}
                  <span style={{
                    fontSize: '0.68rem',
                    fontWeight: 700,
                    padding: '2px 7px',
                    borderRadius: '9999px',
                    backgroundColor: isActive ? '#dcfce7' : s.status === 'checked_out' ? '#e0f2fe' : '#fef3c7',
                    color: isActive ? '#166534' : s.status === 'checked_out' ? '#0369a1' : '#b45309'
                  }}>
                    {isActive ? '🟢 Active Now' : reasonLabel}
                  </span>
                </div>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#0f172a' }}>
                  ⏱️ {formatDurationHuman(s.total_seconds)}
                  <span style={{ fontWeight: 500, color: '#047857', marginLeft: '0.4rem', fontSize: '0.72rem' }}>
                    (Active: {formatDurationHuman(s.active_seconds)})
                  </span>
                </div>
              </div>

              <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', display: 'flex', gap: '0.9rem', flexWrap: 'wrap' }}>
                <span>🟢 In: {formatISTDateTime(s.check_in_at)}</span>
                <span>🔴 Out: {s.check_out_at ? formatISTDateTime(s.check_out_at) : 'Working...'}</span>
              </div>

              <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', alignItems: 'center' }}>
                {ACTION_BADGE_MAP.filter(b => Boolean(summary[b.key])).map(b => (
                  <span
                    key={b.key}
                    style={{
                      fontSize: '0.68rem',
                      fontWeight: 600,
                      padding: '1px 6px',
                      borderRadius: '4px',
                      backgroundColor: b.bg,
                      color: b.color,
                      border: `1px solid ${b.border}`
                    }}
                  >
                    ✓ {b.label}
                  </span>
                ))}
                {Number(summary.action_count || 0) === 0 && (
                  <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', fontStyle: 'italic' }}>
                    View / Review only (0 updates saved)
                  </span>
                )}
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}

const LeadWorkSessionBar = forwardRef(function LeadWorkSessionBar(
  {
    lead,
    userId,
    userName,
    userRole,
    tenantId = 'TNT00001',
    isExempt = false,
    isAdminUser = false,
    checkInDisabledByAccess = false,
    onSessionsChange,
    onOpenWorkLogsTab,
    onCheckInStateChange,
    onSessionSummaryUpdated
  },
  ref
) {
  const [sessionId, setSessionId] = useState(null);
  const [isCheckedInState, setIsCheckedInState] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [isCheckingOut, setIsCheckingOut] = useState(false);
  const [failOpenLocal, setFailOpenLocal] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [activeSeconds, setActiveSeconds] = useState(0);
  const [idleSeconds, setIdleSeconds] = useState(0);
  const [isIdleNow, setIsIdleNow] = useState(false);
  const [actionCount, setActionCount] = useState(0);

  useEffect(() => {
    onCheckInStateChange?.(Boolean(isExempt));
  }, [isExempt, onCheckInStateChange]);
  const [hintMessage, setHintMessage] = useState('');
  const [pulseActive, setPulseActive] = useState(false);
  const [totals, setTotals] = useState({ totalSeconds: 0, totalActiveSeconds: 0, sessionCount: 0 });
  const totalsRef = useRef({ totalSeconds: 0, totalActiveSeconds: 0, sessionCount: 0 });
  useEffect(() => {
    totalsRef.current = totals;
  }, [totals]);
  const [showSummaryModal, setShowSummaryModal] = useState(false);

  // Team summary modal state
  const [summaryDateFrom, setSummaryDateFrom] = useState(() => getTodayISTDateClient());
  const [summaryDateTo, setSummaryDateTo] = useState(() => getTodayISTDateClient());
  const [summaryData, setSummaryData] = useState([]);
  const [summarySessions, setSummarySessions] = useState([]);
  const [isLoadingSummary, setIsLoadingSummary] = useState(false);
  const [summaryError, setSummaryError] = useState('');

  // Refs for accurate sync access during unload / lead-switch / rapid clicks
  const activeSessionRef = useRef({
    checkedIn: false,
    sessionId: null,
    leadId: null,
    activeSeconds: 0,
    idleSeconds: 0,
    actionsSummary: EMPTY_ACTIONS_SUMMARY(),
    failOpenLocal: false,
    clientToken: 0
  });
  const startPromiseRef = useRef(null);
  const lastActivityMsRef = useRef(0);
  const pulseTimerRef = useRef(null);

  const loadLeadSessions = useCallback(async (targetLeadId) => {
    if (!targetLeadId) return;
    try {
      const res = await getWorkSessionApi({
        mode: 'lead',
        leadId: String(targetLeadId),
        tenantId: tenantId || 'TNT00001',
        limit: '50'
      });
      if (res?.success) {
        const list = res.data || [];
        const nextTotals = res.totals || { totalSeconds: 0, totalActiveSeconds: 0, sessionCount: 0 };
        setTotals(nextTotals);
        onSessionsChange?.(list, nextTotals);
        const latest = list[0];
        if (latest) {
          onSessionSummaryUpdated?.(targetLeadId, {
            lastCheckInAt: latest.check_in_at || null,
            lastCheckOutAt: latest.check_out_at || null,
            lastStatus: latest.status || null,
            lastCheckoutReason: latest.checkout_reason || null,
            hasActiveSession: list.some(r => r.status === 'active'),
            totalSeconds: nextTotals.totalSeconds || 0,
            activeSeconds: nextTotals.totalActiveSeconds || 0,
            sessionCount: nextTotals.sessionCount || 0
          });
        }
      }
    } catch {
      // Fail-open silently
    }
  }, [tenantId, onSessionsChange, onSessionSummaryUpdated]);

  const resetLocalSessionState = useCallback(() => {
    activeSessionRef.current = {
      checkedIn: false,
      sessionId: null,
      leadId: lead?.id || null,
      activeSeconds: 0,
      idleSeconds: 0,
      actionsSummary: EMPTY_ACTIONS_SUMMARY(),
      failOpenLocal: false,
      clientToken: 0
    };
    setSessionId(null);
    setIsCheckedInState(false);
    setFailOpenLocal(false);
    setElapsedSeconds(0);
    setActiveSeconds(0);
    setIdleSeconds(0);
    setIsIdleNow(false);
    setActionCount(0);
    setHintMessage('');
    onCheckInStateChange?.(Boolean(isExempt));
  }, [lead?.id, isExempt, onCheckInStateChange]);

  const performCheckout = useCallback((reason = 'manual', refreshAfter = true) => {
    const snap = activeSessionRef.current;
    if (!snap.checkedIn) return Promise.resolve();

    const closingSessionId = snap.sessionId;
    const pendingStart = startPromiseRef.current;
    const closingLeadId = snap.leadId;
    const finalActive = snap.activeSeconds;
    const finalIdle = snap.idleSeconds;
    const finalActions = { ...snap.actionsSummary };
    const optimisticCheckInAt = snap.checkInAt || new Date().toISOString();
    const prevTotals = totalsRef.current || { totalSeconds: 0, totalActiveSeconds: 0, sessionCount: 0 };
    const optimisticTotalSec = (prevTotals.totalSeconds || 0) + finalActive + finalIdle;
    const optimisticActiveSec = (prevTotals.totalActiveSeconds || 0) + finalActive;
    const optimisticCount = Math.max(1, (prevTotals.sessionCount || 0) + 1);

    resetLocalSessionState();
    if (closingLeadId) {
      onSessionSummaryUpdated?.(closingLeadId, {
        lastCheckInAt: optimisticCheckInAt,
        lastCheckOutAt: new Date().toISOString(),
        lastStatus: reason === 'manual' ? 'checked_out' : 'auto_closed',
        lastCheckoutReason: reason,
        hasActiveSession: false,
        totalSeconds: optimisticTotalSec,
        activeSeconds: optimisticActiveSec,
        sessionCount: optimisticCount
      });
    }

    const executeEnd = async () => {
      try {
        const resolvedId = closingSessionId || (pendingStart ? await pendingStart : null);
        if (!resolvedId) return;
        await postWorkSessionApi(
          {
            action: 'checkout',
            sessionId: resolvedId,
            checkoutReason: reason,
            activeSeconds: finalActive,
            idleSeconds: finalIdle,
            actionsSummary: finalActions
          },
          { keepalive: true }
        );
        if (refreshAfter && closingLeadId && closingLeadId === lead?.id) {
          loadLeadSessions(closingLeadId);
        }
      } catch {
        // Non-blocking fail-open
      }
    };

    return executeEnd();
  }, [lead?.id, loadLeadSessions, resetLocalSessionState, onSessionSummaryUpdated]);

  // When lead changes, auto-checkout previous lead if still checked in and load new lead's sessions
  const prevLeadIdRef = useRef(lead?.id || null);
  useEffect(() => {
    const currentId = lead?.id || null;
    if (prevLeadIdRef.current && prevLeadIdRef.current !== currentId && activeSessionRef.current.checkedIn) {
      performCheckout('auto_switch_lead', false);
    } else if (prevLeadIdRef.current !== currentId) {
      resetLocalSessionState();
    }
    prevLeadIdRef.current = currentId;
    if (!currentId) return undefined;
    const timer = setTimeout(() => {
      loadLeadSessions(currentId);
    }, 80);
    return () => clearTimeout(timer);
  }, [lead?.id, loadLeadSessions, performCheckout, resetLocalSessionState]);

  // Activity listeners + 1-second timer + 30-second heartbeat while checked in
  useEffect(() => {
    if (!isCheckedInState) return;

    const markActive = () => {
      lastActivityMsRef.current = Date.now();
    };
    const events = ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart', 'click'];
    events.forEach(ev => window.addEventListener(ev, markActive, { passive: true }));

    const tickInterval = setInterval(() => {
      const now = Date.now();
      const hidden = typeof document !== 'undefined' && document.hidden;
      const idle = hidden || (now - lastActivityMsRef.current > IDLE_THRESHOLD_MS);

      setIsIdleNow(idle);
      setElapsedSeconds(prev => prev + 1);
      if (idle) {
        activeSessionRef.current.idleSeconds += 1;
        setIdleSeconds(activeSessionRef.current.idleSeconds);
      } else {
        activeSessionRef.current.activeSeconds += 1;
        setActiveSeconds(activeSessionRef.current.activeSeconds);
      }
    }, 1000);

    const hbInterval = setInterval(() => {
      const snap = activeSessionRef.current;
      if (!snap.checkedIn || !snap.sessionId) return;
      postWorkSessionApi({
        action: 'heartbeat',
        sessionId: snap.sessionId,
        activeSeconds: snap.activeSeconds,
        idleSeconds: snap.idleSeconds,
        actionsSummary: snap.actionsSummary
      }).catch(() => {});
    }, HEARTBEAT_INTERVAL_MS);

    const handleUnload = () => {
      const snap = activeSessionRef.current;
      if (!snap.checkedIn || !snap.sessionId || typeof navigator === 'undefined' || !navigator.sendBeacon) return;
      const body = JSON.stringify({
        sessionId: snap.sessionId,
        checkoutReason: 'auto_unload',
        activeSeconds: snap.activeSeconds,
        idleSeconds: snap.idleSeconds,
        actionsSummary: snap.actionsSummary
      });
      try {
        navigator.sendBeacon('/api/leads/work-session/checkout', body);
      } catch {
        // Ignore beacon errors
      }
    };

    window.addEventListener('pagehide', handleUnload);
    window.addEventListener('beforeunload', handleUnload);

    return () => {
      events.forEach(ev => window.removeEventListener(ev, markActive));
      clearInterval(tickInterval);
      clearInterval(hbInterval);
      window.removeEventListener('pagehide', handleUnload);
      window.removeEventListener('beforeunload', handleUnload);
    };
  }, [isCheckedInState]);

  // Safety cleanup on unmount
  useEffect(() => {
    return () => {
      if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current);
      const snap = activeSessionRef.current;
      if (snap.checkedIn) {
        const pendingStart = startPromiseRef.current;
        const closingId = snap.sessionId;
        const finalActive = snap.activeSeconds;
        const finalIdle = snap.idleSeconds;
        const finalActions = { ...snap.actionsSummary };
        Promise.resolve(closingId || (pendingStart ? pendingStart : null))
          .then((resolvedId) => {
            if (!resolvedId) return;
            return postWorkSessionApi(
              {
                action: 'checkout',
                sessionId: resolvedId,
                checkoutReason: 'auto_close',
                activeSeconds: finalActive,
                idleSeconds: finalIdle,
                actionsSummary: finalActions
              },
              { keepalive: true }
            );
          })
          .catch(() => {});
      }
    };
  }, []);

  const handleCheckIn = () => {
    if (activeSessionRef.current.checkedIn || !lead?.id) return;
    const token = Date.now();
    lastActivityMsRef.current = token;

    // 0ms Instant Optimistic Unlock (zero UI freeze)
    const checkInIso = new Date(token).toISOString();
    activeSessionRef.current = {
      checkedIn: true,
      sessionId: null,
      leadId: lead.id,
      checkInAt: checkInIso,
      activeSeconds: 0,
      idleSeconds: 0,
      actionsSummary: EMPTY_ACTIONS_SUMMARY(),
      failOpenLocal: false,
      clientToken: token
    };

    setSessionId(null);
    setFailOpenLocal(false);
    setElapsedSeconds(0);
    setActiveSeconds(0);
    setIdleSeconds(0);
    setIsIdleNow(false);
    setActionCount(0);
    setHintMessage('');
    setIsCheckedInState(true);
    onCheckInStateChange?.(true);
    onSessionSummaryUpdated?.(lead.id, {
      lastCheckInAt: checkInIso,
      lastCheckOutAt: null,
      lastStatus: 'active',
      lastCheckoutReason: null,
      hasActiveSession: true,
      totalSeconds: totals.totalSeconds || 0,
      activeSeconds: totals.totalActiveSeconds || 0,
      sessionCount: (totals.sessionCount || 0) + 1
    });

    // Sync session creation in background via lightweight JSON API
    const bgStart = postWorkSessionApi({
      action: 'start',
      leadId: lead.id,
      leadRefId: lead.lead_ref_id,
      leadName: lead.name,
      leadCompany: lead.company || lead.business_name,
      userId,
      userName: userName || 'Employee',
      userRole,
      tenantId
    })
      .then((res) => {
        const startedId = res?.success && res?.data?.id ? res.data.id : null;
        if (activeSessionRef.current.checkedIn && activeSessionRef.current.clientToken === token) {
          if (startedId) {
            activeSessionRef.current.sessionId = startedId;
            setSessionId(startedId);
          } else {
            activeSessionRef.current.failOpenLocal = true;
            setFailOpenLocal(true);
          }
        }
        return startedId;
      })
      .catch(() => {
        if (activeSessionRef.current.checkedIn && activeSessionRef.current.clientToken === token) {
          activeSessionRef.current.failOpenLocal = true;
          setFailOpenLocal(true);
        }
        return null;
      });

    startPromiseRef.current = bgStart;
  };

  const handleManualCheckOut = () => {
    if (isCheckingOut || !activeSessionRef.current.checkedIn) return;
    setIsCheckingOut(true);
    performCheckout('manual', true).finally(() => {
      setIsCheckingOut(false);
    });
  };

  const loadSummaryReport = useCallback(async (fromDate, toDate) => {
    setIsLoadingSummary(true);
    setSummaryError('');
    try {
      const res = await getWorkSessionApi({
        mode: 'summary',
        tenantId: tenantId || 'TNT00001',
        dateFromIST: fromDate || summaryDateFrom,
        dateToIST: toDate || summaryDateTo
      });
      if (res?.success) {
        setSummaryData(res.summary || []);
        setSummarySessions(res.sessions || []);
      } else {
        setSummaryError(res?.error || 'Could not load team summary.');
      }
    } catch (err) {
      setSummaryError(err?.message || 'Could not load team summary.');
    } finally {
      setIsLoadingSummary(false);
    }
  }, [tenantId, summaryDateFrom, summaryDateTo]);

  useImperativeHandle(ref, () => ({
    isCheckedIn: () => Boolean(isExempt || activeSessionRef.current.checkedIn),
    pulseCheckInHint: (actionLabel = 'अपडेट') => {
      setHintMessage(`कृपया ${actionLabel} करने से पहले "Check-In to Work" पर क्लिक करें।`);
      setPulseActive(true);
      if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current);
      pulseTimerRef.current = setTimeout(() => setPulseActive(false), 1800);
    },
    recordAction: (actionKey) => {
      const snap = activeSessionRef.current;
      if (!snap.checkedIn) return;
      if (actionKey && Object.prototype.hasOwnProperty.call(snap.actionsSummary, actionKey)) {
        snap.actionsSummary[actionKey] = true;
      }
      snap.actionsSummary.action_count = (snap.actionsSummary.action_count || 0) + 1;
      setActionCount(snap.actionsSummary.action_count);
    },
    autoCheckout: (reason = 'auto_close') => {
      if (!activeSessionRef.current.checkedIn) return;
      performCheckout(reason, false);
    },
    reloadSessions: () => {
      if (lead?.id) loadLeadSessions(lead.id);
    }
  }), [isExempt, performCheckout, lead?.id, loadLeadSessions]);

  const openSummary = () => {
    setShowSummaryModal(true);
    loadSummaryReport(summaryDateFrom, summaryDateTo);
  };

  return (
    <>
      <div
        style={{
          padding: '0.5rem 1.25rem',
          borderBottom: '1px solid var(--border-light, #e2e8f0)',
          backgroundColor: isExempt
            ? 'rgba(241, 245, 249, 0.7)'
            : isCheckedInState
              ? '#ecfdf5'
              : pulseActive
                ? '#fef2f2'
                : '#fffbeb',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.65rem',
          flexWrap: 'wrap',
          transition: 'background-color 0.2s ease'
        }}
      >
        {/* Left status & controls */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
          {isExempt ? (
            <>
              <span style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                fontSize: '0.74rem',
                fontWeight: 700,
                color: checkInDisabledByAccess ? '#475569' : '#0f766e',
                backgroundColor: checkInDisabledByAccess ? '#e2e8f0' : '#ccfbf1',
                border: checkInDisabledByAccess ? '1px solid #cbd5e1' : '1px solid #99f6e4',
                padding: '0.2rem 0.55rem',
                borderRadius: '9999px'
              }}>
                <ShieldCheck size={13} />
                {checkInDisabledByAccess
                  ? 'Lead Check-In OFF (Manage Access)'
                  : 'Admin / Super Admin (Check-In Exempt)'}
              </span>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                Lead Work Time: <strong style={{ color: 'var(--text-primary)' }}>{formatDurationHuman(totals.totalSeconds)}</strong> ({totals.sessionCount} sessions)
              </span>
            </>
          ) : isCheckedInState ? (
            <>
              <span style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                fontSize: '0.78rem',
                fontWeight: 700,
                color: '#065f46',
                backgroundColor: '#d1fae5',
                border: '1px solid #6ee7b7',
                padding: '0.25rem 0.65rem',
                borderRadius: '9999px',
                fontVariantNumeric: 'tabular-nums'
              }}>
                <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#10b981', display: 'inline-block' }} />
                Checked-In · {formatDurationClock(elapsedSeconds)}
              </span>

              {isIdleNow && (
                <span style={{
                  fontSize: '0.7rem',
                  fontWeight: 700,
                  color: '#b45309',
                  backgroundColor: '#fef3c7',
                  border: '1px solid #fde68a',
                  padding: '2px 7px',
                  borderRadius: '9999px'
                }}>
                  ⏸ Idle ({formatDurationClock(idleSeconds)})
                </span>
              )}

              {failOpenLocal && (
                <span style={{
                  fontSize: '0.7rem',
                  fontWeight: 600,
                  color: '#92400e',
                  backgroundColor: '#fef3c7',
                  padding: '2px 7px',
                  borderRadius: '9999px'
                }} title="DB table pending migration — working in safe local timer mode">
                  Local Timer
                </span>
              )}

              {actionCount > 0 && (
                <span style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.25rem',
                  fontSize: '0.72rem',
                  fontWeight: 600,
                  color: '#0369a1',
                  backgroundColor: '#e0f2fe',
                  padding: '2px 7px',
                  borderRadius: '9999px'
                }}>
                  <CheckCircle2 size={12} /> {actionCount} update{actionCount > 1 ? 's' : ''}
                </span>
              )}

              <button
                type="button"
                onClick={handleManualCheckOut}
                disabled={isCheckingOut}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                  padding: '0.3rem 0.7rem',
                  borderRadius: '6px',
                  border: 'none',
                  backgroundColor: '#dc2626',
                  color: '#ffffff',
                  fontSize: '0.76rem',
                  fontWeight: 700,
                  cursor: isCheckingOut ? 'wait' : 'pointer',
                  boxShadow: '0 1px 3px rgba(220,38,38,0.25)'
                }}
                title="Complete work and record Check-Out time"
              >
                <Square size={11} fill="#ffffff" />
                {isCheckingOut ? 'Checking Out...' : 'Check-Out'}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={handleCheckIn}
                disabled={isStarting}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                  padding: '0.32rem 0.8rem',
                  borderRadius: '6px',
                  border: 'none',
                  backgroundColor: '#059669',
                  color: '#ffffff',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  cursor: isStarting ? 'wait' : 'pointer',
                  boxShadow: pulseActive ? '0 0 0 4px rgba(239, 68, 68, 0.35)' : '0 1px 3px rgba(5,150,105,0.25)',
                  transform: pulseActive ? 'scale(1.03)' : 'scale(1)',
                  transition: 'all 0.15s ease'
                }}
              >
                <Play size={12} fill="#ffffff" />
                {isStarting ? 'Starting...' : 'Check-In to Work'}
              </button>

              <span style={{
                fontSize: '0.74rem',
                fontWeight: hintMessage ? 700 : 500,
                color: hintMessage ? '#b91c1c' : '#92400e',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.3rem'
              }}>
                {hintMessage ? (
                  <>
                    <AlertCircle size={13} /> {hintMessage}
                  </>
                ) : (
                  'Read-Only · Status / Remark अपडेट करने के लिए Check-In करें (Close पर Auto Check-Out)'
                )}
              </span>
            </>
          )}
        </div>

        {/* Right actions: Lead Work Logs + Team Time Summary */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
          {!isExempt && totals.sessionCount > 0 && (
            <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
              Total: {formatDurationHuman(totals.totalSeconds)}
            </span>
          )}
          {onOpenWorkLogsTab && (
            <button
              type="button"
              onClick={onOpenWorkLogsTab}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.28rem',
                padding: '0.25rem 0.55rem',
                borderRadius: '6px',
                border: '1px solid var(--border-light, #cbd5e1)',
                backgroundColor: 'var(--bg-surface, #ffffff)',
                color: 'var(--text-primary)',
                fontSize: '0.72rem',
                fontWeight: 600,
                cursor: 'pointer'
              }}
              title="View work sessions recorded on this lead"
            >
              <Clock size={12} />
              Logs ({totals.sessionCount})
            </button>
          )}
          {isAdminUser && (
            <button
              type="button"
              onClick={openSummary}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.3rem',
                padding: '0.25rem 0.6rem',
                borderRadius: '6px',
                border: '1px solid #0284c7',
                backgroundColor: '#e0f2fe',
                color: '#0369a1',
                fontSize: '0.72rem',
                fontWeight: 700,
                cursor: 'pointer'
              }}
              title="View employee-wise time spent across leads"
            >
              <BarChart3 size={13} />
              Team Time Summary
            </button>
          )}
        </div>
      </div>

      {/* Team Time Summary Modal (Admin / Super Admin) */}
      {showSummaryModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.6)',
            zIndex: 10020,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem'
          }}
          onClick={() => setShowSummaryModal(false)}
        >
          <div
            style={{
              width: 'min(900px, 95vw)',
              maxHeight: '88vh',
              backgroundColor: 'var(--bg-surface, #ffffff)',
              borderRadius: '14px',
              border: '1px solid var(--border-light, #e2e8f0)',
              boxShadow: '0 25px 50px -12px rgba(0,0,0,0.35)',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden'
            }}
            onClick={e => e.stopPropagation()}
          >
            <div style={{
              padding: '0.9rem 1.2rem',
              borderBottom: '1px solid var(--border-light, #e2e8f0)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.75rem',
              flexWrap: 'wrap'
            }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                  📊 Lead Work Time Summary (IST)
                </h3>
                <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                  Employee-wise Check-In / Check-Out duration across leads
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                <input
                  type="date"
                  value={summaryDateFrom}
                  onChange={e => setSummaryDateFrom(e.target.value)}
                  style={{ padding: '0.28rem 0.5rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontSize: '0.76rem' }}
                />
                <span style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>to</span>
                <input
                  type="date"
                  value={summaryDateTo}
                  onChange={e => setSummaryDateTo(e.target.value)}
                  style={{ padding: '0.28rem 0.5rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontSize: '0.76rem' }}
                />
                <button
                  type="button"
                  onClick={() => loadSummaryReport(summaryDateFrom, summaryDateTo)}
                  disabled={isLoadingSummary}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.25rem',
                    padding: '0.32rem 0.65rem',
                    borderRadius: '6px',
                    border: 'none',
                    backgroundColor: 'var(--accent-color, #0284c7)',
                    color: '#ffffff',
                    fontSize: '0.76rem',
                    fontWeight: 600,
                    cursor: 'pointer'
                  }}
                >
                  <RefreshCw size={12} />
                  {isLoadingSummary ? 'Loading...' : 'Refresh'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowSummaryModal(false)}
                  style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '0.25rem', color: 'var(--text-secondary)' }}
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            <div style={{ padding: '1rem 1.2rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {summaryError && (
                <div style={{ padding: '0.65rem 0.85rem', borderRadius: '8px', backgroundColor: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', fontSize: '0.8rem' }}>
                  ⚠️ {summaryError}
                </div>
              )}

              {summaryData.length === 0 && !isLoadingSummary ? (
                <div style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-secondary)', fontSize: '0.86rem' }}>
                  No lead work sessions recorded for {summaryDateFrom} to {summaryDateTo}.
                </div>
              ) : (
                <div style={{ overflowX: 'auto', border: '1px solid var(--border-light, #e2e8f0)', borderRadius: '8px' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem' }}>
                    <thead>
                      <tr style={{ backgroundColor: 'var(--bg-primary, #f8fafc)', borderBottom: '1px solid var(--border-light)' }}>
                        <th style={{ textAlign: 'left', padding: '0.55rem 0.7rem' }}>Employee</th>
                        <th style={{ textAlign: 'right', padding: '0.55rem 0.7rem' }}>Leads Worked</th>
                        <th style={{ textAlign: 'right', padding: '0.55rem 0.7rem' }}>Sessions</th>
                        <th style={{ textAlign: 'right', padding: '0.55rem 0.7rem' }}>Total Time</th>
                        <th style={{ textAlign: 'right', padding: '0.55rem 0.7rem' }}>Active Time</th>
                        <th style={{ textAlign: 'right', padding: '0.55rem 0.7rem' }}>Avg / Lead</th>
                        <th style={{ textAlign: 'right', padding: '0.55rem 0.7rem' }}>Updates</th>
                      </tr>
                    </thead>
                    <tbody>
                      {summaryData.map(row => (
                        <tr key={row.userName} style={{ borderBottom: '1px solid var(--border-light, #e2e8f0)' }}>
                          <td style={{ padding: '0.55rem 0.7rem', fontWeight: 700 }}>
                            {row.userName}
                            {row.activeNowCount > 0 && (
                              <span style={{ marginLeft: '0.4rem', fontSize: '0.68rem', color: '#059669' }}>🟢 Live</span>
                            )}
                          </td>
                          <td style={{ padding: '0.55rem 0.7rem', textAlign: 'right' }}>{row.uniqueLeadsCount}</td>
                          <td style={{ padding: '0.55rem 0.7rem', textAlign: 'right' }}>{row.sessionsCount}</td>
                          <td style={{ padding: '0.55rem 0.7rem', textAlign: 'right', fontWeight: 700 }}>{formatDurationHuman(row.totalSeconds)}</td>
                          <td style={{ padding: '0.55rem 0.7rem', textAlign: 'right', color: '#047857', fontWeight: 600 }}>{formatDurationHuman(row.activeSeconds)}</td>
                          <td style={{ padding: '0.55rem 0.7rem', textAlign: 'right' }}>{formatDurationHuman(row.avgSecondsPerLead)}</td>
                          <td style={{ padding: '0.55rem 0.7rem', textAlign: 'right' }}>{row.actionsCount}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {summarySessions.length > 0 && (
                <div>
                  <div style={{ fontSize: '0.78rem', fontWeight: 700, marginBottom: '0.4rem', color: 'var(--text-primary)' }}>
                    Recent Sessions ({summarySessions.length})
                  </div>
                  <div style={{ maxHeight: '220px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                    {summarySessions.slice(0, 30).map(s => (
                      <div key={s.id} style={{
                        padding: '0.45rem 0.7rem',
                        borderRadius: '6px',
                        backgroundColor: 'var(--bg-primary, #f8fafc)',
                        border: '1px solid var(--border-light, #e2e8f0)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: '0.5rem',
                        flexWrap: 'wrap',
                        fontSize: '0.74rem'
                      }}>
                        <span>
                          <strong>{s.user_name}</strong> → {s.lead_company || s.lead_name || s.lead_ref_id || s.lead_id}
                        </span>
                        <span>
                          <strong>{formatDurationHuman(s.total_seconds)}</strong> · {CHECKOUT_REASON_LABELS[s.checkout_reason] || s.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
});

export default LeadWorkSessionBar;
