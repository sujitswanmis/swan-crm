'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Smartphone,
  Monitor,
  Loader2,
  RefreshCw,
  LogOut,
  ShieldCheck,
  AlertCircle,
  CheckCircle2,
  Clock,
  Globe
} from 'lucide-react';
import {
  getMyActiveSessions,
  forceLogoutSession,
  forceLogoutAllOtherSessions
} from '@/app/actions/audit';
import { getClientDeviceSignature } from '@/utils/deviceSessionId';

function formatIstDateTime(iso) {
  if (!iso) return 'Unknown';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return 'Unknown';
  try {
    return (
      new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
      }).format(dt) + ' IST'
    );
  } catch {
    return dt.toLocaleString();
  }
}

function formatRelativeTime(iso) {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 45) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

export default function ProfileDevicesModal({ isOpen, onClose }) {
  const [mounted, setMounted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [sessions, setSessions] = useState([]);
  const [maxDevices, setMaxDevices] = useState(3);
  const [maxMobileDevices, setMaxMobileDevices] = useState(1);
  const [busyId, setBusyId] = useState(null);
  const [busyAll, setBusyAll] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const loadSessions = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const currentDevice = getClientDeviceSignature();
      const res = await getMyActiveSessions(currentDevice);
      if (!res?.success) {
        setError(res?.error || 'Could not load active devices.');
        return;
      }
      setSessions(Array.isArray(res.sessions) ? res.sessions : []);
      if (Number.isFinite(res.maxDevices)) setMaxDevices(res.maxDevices);
      if (Number.isFinite(res.maxMobileDevices)) setMaxMobileDevices(res.maxMobileDevices);
    } catch (err) {
      setError(err?.message || 'Could not load active devices.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setNotice('');
    void loadSessions();
  }, [isOpen, loadSessions]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const handleLogoutDevice = async (session) => {
    if (!session?.id || busyId || busyAll) return;
    setBusyId(session.id);
    setError('');
    setNotice('');
    try {
      const res = await forceLogoutSession(session.id);
      if (!res?.success) {
        setError(res?.error || 'Failed to log out device.');
        return;
      }
      setSessions((prev) => prev.filter((item) => item.id !== session.id));
      setNotice(`Logged out ${session.summary?.runtime || 'device'}.`);
    } catch (err) {
      setError(err?.message || 'Failed to log out device.');
    } finally {
      setBusyId(null);
    }
  };

  const handleLogoutAllOthers = async () => {
    if (busyAll || busyId) return;
    setBusyAll(true);
    setError('');
    setNotice('');
    try {
      const currentDevice = getClientDeviceSignature();
      const res = await forceLogoutAllOtherSessions(currentDevice);
      if (!res?.success) {
        setError(res?.error || 'Failed to log out other devices.');
        return;
      }
      setNotice(
        res.closedCount > 0
          ? `Logged out ${res.closedCount} other device${res.closedCount === 1 ? '' : 's'}.`
          : 'No other active devices to log out.'
      );
      await loadSessions();
    } catch (err) {
      setError(err?.message || 'Failed to log out other devices.');
    } finally {
      setBusyAll(false);
    }
  };

  if (!isOpen || !mounted) return null;

  const otherDevicesCount = sessions.filter((s) => !s.isCurrentDevice).length;

  return createPortal(
    <div
      className="fixed inset-0 z-[10050] flex items-center justify-center bg-black/55 backdrop-blur-sm p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-devices-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="w-full max-w-xl bg-surface border border-solid border-line rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90dvh]">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-4 sm:px-5 py-4 bg-canvas border-0 border-b border-solid border-line">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <ShieldCheck size={18} className="text-accent shrink-0" />
              <h2
                id="profile-devices-modal-title"
                className="text-[1rem] font-bold text-ink m-0"
              >
                Logged-in Devices
              </h2>
              <span className="text-[0.72rem] font-bold px-2 py-0.5 rounded-full bg-accent/10 text-accent border border-solid border-accent/25">
                {sessions.length} / {maxDevices} Active
              </span>
            </div>
            <p className="text-[0.76rem] text-muted mt-1 mb-0">
              Max {maxDevices} devices allowed &bull; Max {maxMobileDevices} Mobile at a time (prevents Live GPS conflict)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close logged-in devices modal"
            className="w-8 h-8 rounded-lg flex items-center justify-center border border-solid border-line bg-surface text-muted hover:text-ink hover:bg-raised cursor-pointer shrink-0 transition-colors"
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3">
          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-solid border-red-500/30 bg-red-500/10 px-3 py-2.5 text-[0.8rem] text-red-600 dark:text-red-400">
              <AlertCircle size={16} className="shrink-0 mt-0.5" />
              <span className="flex-1">{error}</span>
            </div>
          )}

          {notice && (
            <div className="flex items-start gap-2 rounded-xl border border-solid border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5 text-[0.8rem] text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 size={16} className="shrink-0 mt-0.5" />
              <span className="flex-1">{notice}</span>
            </div>
          )}

          {loading ? (
            <div className="flex flex-col items-center justify-center py-10 text-muted gap-2">
              <Loader2 size={22} className="animate-spin text-accent" />
              <span className="text-[0.82rem]">Loading active devices...</span>
            </div>
          ) : sessions.length === 0 ? (
            <div className="text-center py-8 text-muted text-[0.84rem]">
              No active sessions found.
            </div>
          ) : (
            sessions.map((session) => {
              const isMobile = Boolean(session.summary?.isMobile);
              const runtime = session.summary?.runtime || (isMobile ? 'Mobile App' : 'Web Browser');
              const deviceTag = session.summary?.deviceIdTag;
              const relative = formatRelativeTime(session.last_active);
              const isRowBusy = busyId === session.id;

              return (
                <div
                  key={session.id}
                  className={`rounded-xl border border-solid p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                    session.isCurrentDevice
                      ? 'border-emerald-500/40 bg-emerald-500/[0.04]'
                      : 'border-line bg-canvas/60'
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border border-solid ${
                        session.isCurrentDevice
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
                          : isMobile
                            ? 'bg-blue-500/10 border-blue-500/25 text-blue-600 dark:text-blue-400'
                            : 'bg-surface border-line text-ink'
                      }`}
                    >
                      {isMobile ? <Smartphone size={18} /> : <Monitor size={18} />}
                    </div>

                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-[0.88rem] text-ink truncate">
                          {runtime}
                        </span>
                        {session.isCurrentDevice && (
                          <span className="text-[0.68rem] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-solid border-emerald-500/30">
                            This Device
                          </span>
                        )}
                        {isMobile && !session.isCurrentDevice && (
                          <span className="text-[0.68rem] font-semibold px-1.5 py-0.5 rounded-md bg-blue-500/10 text-blue-600 dark:text-blue-400">
                            Mobile
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.74rem] text-muted">
                        {deviceTag && (
                          <span className="font-mono font-semibold text-ink/80">
                            SID: {deviceTag}
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1">
                          <Globe size={12} className="shrink-0" />
                          {session.ip_address || 'Unknown IP'}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 text-[0.72rem] text-muted">
                        <Clock size={12} className="shrink-0" />
                        <span>
                          {formatIstDateTime(session.last_active)}
                          {relative ? ` • ${relative}` : ''}
                        </span>
                      </div>
                    </div>
                  </div>

                  {!session.isCurrentDevice && (
                    <button
                      type="button"
                      disabled={isRowBusy || busyAll}
                      onClick={() => handleLogoutDevice(session)}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-solid border-red-500/30 bg-red-500/10 hover:bg-red-500/20 text-red-600 dark:text-red-400 text-[0.78rem] font-bold cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed shrink-0 transition-colors"
                    >
                      {isRowBusy ? (
                        <Loader2 size={13} className="animate-spin" />
                      ) : (
                        <LogOut size={13} />
                      )}
                      Logout
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-3 bg-canvas border-0 border-t border-solid border-line">
          <button
            type="button"
            disabled={loading || busyAll}
            onClick={loadSessions}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-solid border-line bg-surface hover:bg-raised text-ink text-[0.78rem] font-semibold cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            Refresh
          </button>

          <div className="flex items-center gap-2 ml-auto">
            {otherDevicesCount > 0 && (
              <button
                type="button"
                disabled={busyAll || Boolean(busyId) || loading}
                onClick={handleLogoutAllOthers}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border-0 bg-red-600 hover:bg-red-700 text-white text-[0.78rem] font-bold cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
              >
                {busyAll ? <Loader2 size={13} className="animate-spin" /> : <LogOut size={13} />}
                Logout All Other Devices
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg border border-solid border-line bg-surface hover:bg-raised text-ink text-[0.78rem] font-semibold cursor-pointer transition-colors"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
