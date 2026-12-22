'use client';

import React, { useState, useEffect, useRef, useImperativeHandle, forwardRef, useCallback } from 'react';
import { Clock, Play, Square, ShieldCheck, BarChart3, X, RefreshCw, AlertCircle, CheckCircle2 } from 'lucide-react';

const SessionGrid = React.lazy(() => import('./LeadDashboard').then(module => ({
  default: module.LeadWorkspaceTable
})));

function SessionSummaryTable({ compact, rows, children, ...props }) {
  const plain = () => (
    <div className="overflow-x-auto rounded-lg border border-solid border-line">
      {children({ handle: () => null }, render => rows.map(render))}
    </div>
  );
  if (!compact) return plain();
  return (
    <React.Suspense fallback={<div role="status" className="p-2 text-sm text-muted">Loading summary…</div>}>
      <SessionGrid {...props} rows={rows}>{children}</SessionGrid>
    </React.Suspense>
  );
}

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
  { key: 'status_changed', label: 'Stage/Status', badgeClass: 'bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/30' },
  { key: 'remark_added', label: 'Remark', badgeClass: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30' },
  { key: 'field_updated', label: 'Details', badgeClass: 'bg-violet-500/10 text-violet-700 dark:text-violet-300 border-violet-500/30' },
  { key: 'followup_updated', label: 'Follow-Up', badgeClass: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30' },
  { key: 'field_visit_assigned', label: 'Field Visit', badgeClass: 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/30' },
  { key: 'profile_edited', label: 'Profile Edit', badgeClass: 'bg-pink-500/10 text-pink-700 dark:text-pink-300 border-pink-500/30' }
];

export function LeadWorkSessionsHistoryList({ sessions = [], totals = {} }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-solid border-line bg-raised px-3.5 py-2.5 text-[0.78rem] text-ink">
        <div className="flex flex-wrap items-center gap-3 tabular-nums">
          <span><strong>Sessions:</strong> {totals?.sessionCount ?? sessions.length}</span>
          <span><strong>Total Time:</strong> {formatDurationHuman(totals?.totalSeconds || 0)}</span>
          <span className="text-emerald-700 dark:text-emerald-300"><strong>Active Time:</strong> {formatDurationHuman(totals?.totalActiveSeconds || 0)}</span>
        </div>
        <span className="text-[0.7rem] text-muted">All times in IST (Asia/Kolkata)</span>
      </div>

      {sessions.length === 0 ? (
        <p className="m-0 my-1 text-[0.84rem] italic text-muted">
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
              className={`flex flex-col gap-1.5 rounded-lg border border-solid px-3.5 py-3 ${
                isActive ? 'border-emerald-500/40 bg-emerald-500/10' : 'border-line bg-raised'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[0.85rem] font-bold text-ink">
                    👤 {s.user_name || 'Employee'}
                  </span>
                  {s.user_role && (
                    <span className="rounded-full bg-surface px-1.5 py-px text-[0.68rem] font-semibold text-muted border border-solid border-line">
                      {s.user_role}
                    </span>
                  )}
                  <span className={`rounded-full px-2 py-0.5 text-[0.68rem] font-bold ${
                    isActive
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : s.status === 'checked_out'
                        ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                        : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  }`}>
                    {isActive ? '🟢 Active Now' : reasonLabel}
                  </span>
                </div>
                <div className="text-[0.78rem] font-bold text-ink tabular-nums">
                  ⏱️ {formatDurationHuman(s.total_seconds)}
                  <span className="ml-1.5 text-[0.72rem] font-medium text-emerald-700 dark:text-emerald-300">
                    (Active: {formatDurationHuman(s.active_seconds)})
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap gap-3.5 text-[0.74rem] text-muted tabular-nums">
                <span>🟢 In: {formatISTDateTime(s.check_in_at)}</span>
                <span>🔴 Out: {s.check_out_at ? formatISTDateTime(s.check_out_at) : 'Working...'}</span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {ACTION_BADGE_MAP.filter(b => Boolean(summary[b.key])).map(b => (
                  <span
                    key={b.key}
                    className={`rounded border border-solid px-1.5 py-px text-[0.68rem] font-semibold ${b.badgeClass}`}
                  >
                    ✓ {b.label}
                  </span>
                ))}
                {Number(summary.action_count || 0) === 0 && (
                  <span className="text-[0.7rem] italic text-muted">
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
    leadWorkspace = false,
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
        data-lead-session={leadWorkspace || undefined}
        className={`flex flex-wrap items-center justify-between gap-2.5 border-0 border-b border-solid border-line px-5 py-2 transition-colors duration-200 ${
          isExempt
            ? 'bg-raised'
            : isCheckedInState
              ? 'bg-emerald-500/10'
              : pulseActive
                ? 'bg-red-500/15'
                : 'bg-amber-500/10'
        }`}
      >
        {/* Left status & controls */}
        <div className="flex flex-wrap items-center gap-2.5">
          {isExempt ? (
            <>
              <span className={`inline-flex items-center gap-1.5 rounded-full border border-solid px-2 py-0.5 text-[0.74rem] font-bold ${
                checkInDisabledByAccess
                  ? 'border-line-strong bg-surface text-muted'
                  : 'border-teal-500/35 bg-teal-500/15 text-teal-700 dark:text-teal-300'
              }`}>
                <ShieldCheck size={13} />
                {checkInDisabledByAccess
                  ? 'Lead Check-In OFF (Manage Access)'
                  : 'Admin / Super Admin (Check-In Exempt)'}
              </span>
              <span className="text-[0.75rem] text-muted tabular-nums">
                Lead Work Time: <strong className="text-ink">{formatDurationHuman(totals.totalSeconds)}</strong> ({totals.sessionCount} sessions)
              </span>
            </>
          ) : isCheckedInState ? (
            <>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-solid border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[0.78rem] font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                <span className="inline-block h-2 w-2 rounded-full bg-emerald-500" />
                Checked-In · {formatDurationClock(elapsedSeconds)}
              </span>

              {isIdleNow && (
                <span className="rounded-full border border-solid border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[0.7rem] font-bold text-amber-700 dark:text-amber-300 tabular-nums">
                  ⏸ Idle ({formatDurationClock(idleSeconds)})
                </span>
              )}

              {failOpenLocal && (
                <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[0.7rem] font-semibold text-amber-700 dark:text-amber-300" title="DB table pending migration — working in safe local timer mode">
                  Local Timer
                </span>
              )}

              {actionCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/15 px-2 py-0.5 text-[0.72rem] font-semibold text-sky-700 dark:text-sky-300 tabular-nums">
                  <CheckCircle2 size={12} /> {actionCount} update{actionCount > 1 ? 's' : ''}
                </span>
              )}

              <button
                type="button"
                onClick={handleManualCheckOut}
                disabled={isCheckingOut}
                className={`inline-flex items-center gap-1.5 rounded-md border-0 bg-red-600 px-3 py-1 text-[0.76rem] font-bold text-white shadow-sm transition-colors hover:bg-red-700 ${isCheckingOut ? 'cursor-wait opacity-80' : 'cursor-pointer'}`}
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
                className={`inline-flex items-center gap-1.5 rounded-md border-0 bg-emerald-600 px-3 py-1.5 text-[0.78rem] font-bold text-white transition-all duration-150 hover:bg-emerald-700 ${isStarting ? 'cursor-wait opacity-80' : 'cursor-pointer'} ${
                  pulseActive ? 'scale-[1.03] shadow-[0_0_0_4px_rgba(239,68,68,0.35)]' : 'scale-100 shadow-sm'
                }`}
              >
                <Play size={12} fill="#ffffff" />
                {isStarting ? 'Starting...' : 'Check-In to Work'}
              </button>

              <span className={`inline-flex items-center gap-1 text-[0.74rem] ${
                hintMessage ? 'font-bold text-red-700 dark:text-red-300' : 'font-medium text-amber-800 dark:text-amber-300'
              }`}>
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
        <div className="flex items-center gap-1.5">
          {!isExempt && totals.sessionCount > 0 && (
            <span className="text-[0.72rem] font-semibold text-muted tabular-nums">
              Total: {formatDurationHuman(totals.totalSeconds)}
            </span>
          )}
          {onOpenWorkLogsTab && (
            <button
              type="button"
              onClick={onOpenWorkLogsTab}
              className="crm-saas-btn-secondary inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[0.72rem] font-semibold tabular-nums"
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
              className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-solid border-sky-500/50 bg-sky-500/15 px-2.5 py-1 text-[0.72rem] font-bold text-sky-700 dark:text-sky-300 transition-colors hover:bg-sky-500/25"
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
          data-lead-summary={leadWorkspace || undefined}
          className="crm-saas-modal-backdrop z-[10020]"
          onClick={() => setShowSummaryModal(false)}
        >
          <div
            className="crm-saas-modal flex max-h-[88vh] w-[min(900px,95vw)] flex-col overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-0 border-b border-solid border-line px-5 py-3.5">
              <div>
                <h3 className="m-0 text-base font-bold text-ink">
                  📊 Lead Work Time Summary (IST)
                </h3>
                <div className="text-[0.74rem] text-muted">
                  Employee-wise Check-In / Check-Out duration across leads
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="date"
                  value={summaryDateFrom}
                  onChange={e => setSummaryDateFrom(e.target.value)}
                  className="crm-saas-input rounded-md px-2 py-1 text-[0.76rem] tabular-nums"
                />
                <span className="text-[0.74rem] text-muted">to</span>
                <input
                  type="date"
                  value={summaryDateTo}
                  onChange={e => setSummaryDateTo(e.target.value)}
                  className="crm-saas-input rounded-md px-2 py-1 text-[0.76rem] tabular-nums"
                />
                <button
                  type="button"
                  onClick={() => loadSummaryReport(summaryDateFrom, summaryDateTo)}
                  disabled={isLoadingSummary}
                  className="crm-saas-btn-primary inline-flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1.5 text-[0.76rem] font-semibold"
                >
                  <RefreshCw size={12} />
                  {isLoadingSummary ? 'Loading...' : 'Refresh'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowSummaryModal(false)}
                  className="cursor-pointer border-0 bg-transparent p-1 text-muted hover:text-ink"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-4 overflow-y-auto px-5 py-4">
              {summaryError && (
                <div className="rounded-lg border border-solid border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-[0.8rem] text-red-700 dark:text-red-300">
                  ⚠️ {summaryError}
                </div>
              )}

              {summaryData.length === 0 && !isLoadingSummary ? (
                <div className="p-6 text-center text-[0.86rem] text-muted tabular-nums">
                  No lead work sessions recorded for {summaryDateFrom} to {summaryDateTo}.
                </div>
              ) : (
                <SessionSummaryTable compact={leadWorkspace} id="LeadWorkSessionSummary" widths={{ employee: 165, worked: 110, sessions: 90, total: 110, active: 110, average: 104, updates: 90 }}
                  rows={summaryData} query={[summaryDateFrom, summaryDateTo]}>
                  {(grid, mapRows) => <table data-column-resize-managed={leadWorkspace || undefined} style={leadWorkspace ? { minWidth: grid.minWidth } : undefined} className="w-full border-collapse text-[0.78rem]">
                    {grid.columns}
                    <thead>
                      <tr className="border-0 border-b border-solid border-line bg-raised text-muted">
                        <th className="px-3 py-2 text-left">Employee{grid.handle('employee')}</th>
                        <th className="px-3 py-2 text-right">Leads Worked{grid.handle('worked')}</th>
                        <th className="px-3 py-2 text-right">Sessions{grid.handle('sessions')}</th>
                        <th className="px-3 py-2 text-right">Total Time{grid.handle('total')}</th>
                        <th className="px-3 py-2 text-right">Active Time{grid.handle('active')}</th>
                        <th className="px-3 py-2 text-right">Avg / Lead{grid.handle('average')}</th>
                        <th className="px-3 py-2 text-right">Updates{grid.handle('updates')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {mapRows(row => (
                        <tr key={row.userName} className="border-0 border-b border-solid border-line text-ink hover:bg-raised">
                          <td className="px-3 py-2 font-bold">
                            {row.userName}
                            {row.activeNowCount > 0 && (
                              <span className="ml-1.5 text-[0.68rem] text-emerald-600 dark:text-emerald-400">🟢 Live</span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">{row.uniqueLeadsCount}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{row.sessionsCount}</td>
                          <td className="px-3 py-2 text-right font-bold tabular-nums">{formatDurationHuman(row.totalSeconds)}</td>
                          <td className="px-3 py-2 text-right font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums">{formatDurationHuman(row.activeSeconds)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{formatDurationHuman(row.avgSecondsPerLead)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{row.actionsCount}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>}
                </SessionSummaryTable>
              )}

              {summarySessions.length > 0 && (
                <div>
                  <div className="mb-1.5 text-[0.78rem] font-bold text-ink tabular-nums">
                    Recent Sessions ({summarySessions.length})
                  </div>
                  <div className="flex max-h-[220px] flex-col gap-1.5 overflow-y-auto">
                    {summarySessions.slice(0, 30).map(s => (
                      <div key={s.id} className="flex flex-wrap justify-between gap-2 rounded-md border border-solid border-line bg-raised px-3 py-2 text-[0.74rem] text-ink">
                        <span>
                          <strong>{s.user_name}</strong> → {s.lead_company || s.lead_name || s.lead_ref_id || s.lead_id}
                        </span>
                        <span className="tabular-nums text-muted">
                          <strong className="text-ink">{formatDurationHuman(s.total_seconds)}</strong> · {CHECKOUT_REASON_LABELS[s.checkout_reason] || s.status}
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
