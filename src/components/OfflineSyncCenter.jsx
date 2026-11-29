'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Wifi, WifiOff, RefreshCw, AlertTriangle, AlertCircle, Info, CheckCircle2, Clock, X, ShieldAlert, Zap, Copy, Check } from 'lucide-react';
import { 
  getPendingQueue, 
  getSyncHistory, 
  syncPendingQueue, 
  removeQueueItem, 
  getDailyOfflineUsage, 
  incrementDailyOfflineSeconds,
  saveOfflineRulesToLocal,
  getOfflineRules
} from '@/utils/offlineSync';
import { getOfflineRuleSettings } from '@/app/actions/offlineRules';
import { createClient } from '@/utils/supabase/client';

export default function OfflineSyncCenter({ onSyncComplete }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  const [isOnline, setIsOnline] = useState(true);
  const [pendingCount, setPendingCount] = useState(0);
  const [pendingItems, setPendingItems] = useState([]);
  const [syncedHistory, setSyncedHistory] = useState([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [toastState, setToastState] = useState(null); // { message, type, duration }
  const [offlineUsage, setOfflineUsage] = useState(() => getDailyOfflineUsage());
  const autoSyncDebounceRef = useRef(null);

  const setToastMessage = useCallback((msgOrObj, type = 'info', duration = 4000) => {
    if (!msgOrObj) {
      setToastState(null);
      return;
    }
    if (typeof msgOrObj === 'object' && msgOrObj.message) {
      setToastState({
        message: msgOrObj.message,
        type: msgOrObj.type || 'info',
        duration: msgOrObj.duration || 4000
      });
    } else {
      setToastState({
        message: String(msgOrObj),
        type,
        duration
      });
    }
  }, []);

  const onSyncCompleteRef = useRef(onSyncComplete);
  useEffect(() => {
    onSyncCompleteRef.current = onSyncComplete;
  }, [onSyncComplete]);

  const isSyncingRef = useRef(false);

  const loadQueueState = useCallback(async () => {
    try {
      const queue = await getPendingQueue();
      setPendingCount(prev => (prev === queue.length ? prev : queue.length));
      setPendingItems(queue);
      const history = await getSyncHistory();
      setSyncedHistory(history);
      const usage = getDailyOfflineUsage();
      setOfflineUsage(prev => (JSON.stringify(prev) === JSON.stringify(usage) ? prev : usage));
    } catch (e) {
      console.warn('Load queue state notice:', e);
    }
  }, []);

  const triggerSync = useCallback(async ({ silentErrorToast = false } = {}) => {
    if (isSyncingRef.current || (typeof navigator !== 'undefined' && !navigator.onLine)) return;
    isSyncingRef.current = true;
    setIsSyncing(true);
    try {
      const supabase = createClient();
      const result = await syncPendingQueue(supabase);
      if (result && result.count > 0) {
        setToastMessage(`🎉 ${result.count} offline update${result.count > 1 ? 's' : ''} synchronized successfully to Supabase!`, 'success', 5000);
        if (onSyncCompleteRef.current) onSyncCompleteRef.current();
      }
      if (result?.failed > 0 && !silentErrorToast) {
        setToastMessage(`${result.failed} offline update${result.failed > 1 ? 's' : ''} could not sync. Check the pending queue.`, 'error', 6000);
      }
      await loadQueueState();
    } catch (err) {
      console.warn('Sync error:', err);
    } finally {
      isSyncingRef.current = false;
      setIsSyncing(false);
    }
  }, [loadQueueState, setToastMessage]);

  const triggerSyncRef = useRef(triggerSync);
  useEffect(() => {
    triggerSyncRef.current = triggerSync;
  }, [triggerSync]);

  // Sync latest offline rules from Supabase and listen for custom events
  useEffect(() => {
    let isMounted = true;
    const refreshRemoteRules = () => {
      if (!navigator.onLine) return;
      getOfflineRuleSettings()
        .then((res) => {
          if (isMounted && res?.success && res?.settings) {
            saveOfflineRulesToLocal(res.settings);
            setOfflineUsage(getDailyOfflineUsage());
          }
        })
        .catch(() => {});
    };
    refreshRemoteRules();

    const handleRulesChanged = () => {
      if (isMounted) {
        setOfflineUsage(getDailyOfflineUsage());
      }
    };

    window.addEventListener('supuja_offline_rules_changed', handleRulesChanged);
    window.addEventListener('online', refreshRemoteRules);
    return () => {
      isMounted = false;
      window.removeEventListener('supuja_offline_rules_changed', handleRulesChanged);
      window.removeEventListener('online', refreshRemoteRules);
    };
  }, []);

  // Prepare the authenticated page and its loaded chunks for a later offline
  // refresh. The service worker stores documents under the current user ID.
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    let stopped = false;
    let lastPreparedPage = '';
    let clickTimer;
    const sessionPromise = createClient().auth.getSession().then(({ data }) => data?.session?.user?.id || '').catch(() => '');
    const prepareCurrentPage = async () => {
      if (stopped || !navigator.onLine || lastPreparedPage === window.location.href) return;
      try {
        const userId = await sessionPromise;
        if (!userId || stopped) return;
        const registration = await navigator.serviceWorker.ready;
        if (stopped || !registration.active) return;
        const assetUrls = Array.from(new Set([
          ...Array.from(document.querySelectorAll('script[src], link[rel="stylesheet"][href]'))
            .map((node) => node.src || node.href),
          ...performance.getEntriesByType('resource').map((entry) => entry.name)
        ].filter((assetUrl) => assetUrl?.startsWith(`${window.location.origin}/_next/static/`))));
        registration.active.postMessage({
          type: 'OFFLINE_SESSION_READY',
          userId,
          pageUrl: window.location.href,
          baseShellUrl: `${window.location.origin}/home`,
          assetUrls: assetUrls.slice(-120)
        });
        lastPreparedPage = window.location.href;
      } catch (error) {
        console.warn('Offline page preparation notice:', error);
      }
    };
    const afterNavigation = () => {
      clearTimeout(clickTimer);
      clickTimer = setTimeout(prepareCurrentPage, 350);
    };
    const afterReconnect = () => {
      lastPreparedPage = '';
      prepareCurrentPage();
    };
    const afterWorkerUpdate = () => {
      lastPreparedPage = '';
      prepareCurrentPage();
    };
    prepareCurrentPage();
    navigator.serviceWorker.addEventListener('controllerchange', afterWorkerUpdate);
    window.addEventListener('online', afterReconnect);
    window.addEventListener('popstate', afterNavigation);
    window.addEventListener('click', afterNavigation, true);
    const interval = setInterval(prepareCurrentPage, 30000);
    return () => {
      stopped = true;
      clearTimeout(clickTimer);
      clearInterval(interval);
      window.removeEventListener('online', afterReconnect);
      window.removeEventListener('popstate', afterNavigation);
      window.removeEventListener('click', afterNavigation, true);
      navigator.serviceWorker.removeEventListener('controllerchange', afterWorkerUpdate);
    };
  }, []);

  // Refresh usage, policy rules, and queue when modal is opened
  useEffect(() => {
    if (showModal) {
      setOfflineUsage(getDailyOfflineUsage());
      loadQueueState();
      if (typeof navigator !== 'undefined' && navigator.onLine) {
        getOfflineRuleSettings()
          .then((res) => {
            if (res?.success && res?.settings) {
              saveOfflineRulesToLocal(res.settings);
              setOfflineUsage(getDailyOfflineUsage());
            }
          })
          .catch(() => {});
      }
    }
  }, [showModal, loadQueueState]);

  // Track offline time every 5 seconds when offline
  useEffect(() => {
    const offlineTicker = setInterval(() => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        incrementDailyOfflineSeconds(5);
        setOfflineUsage(getDailyOfflineUsage());
      }
    }, 5000);
    return () => clearInterval(offlineTicker);
  }, []);

  // Listen for global custom sync toasts dispatched from any module
  useEffect(() => {
    const handleSyncToast = (e) => {
      if (e?.detail?.message) {
        setToastMessage(e.detail.message, e.detail.type || 'info', e.detail.duration || 4000);
      }
    };
    window.addEventListener('supuja_show_sync_toast', handleSyncToast);
    return () => {
      window.removeEventListener('supuja_show_sync_toast', handleSyncToast);
    };
  }, [setToastMessage]);

  useEffect(() => {
    setIsOnline(typeof navigator !== 'undefined' ? navigator.onLine : true);
    loadQueueState();

    const handleOnline = () => {
      setIsOnline(true);
      setOfflineUsage(getDailyOfflineUsage());
      if (getOfflineRules().autoSyncOnReconnect) {
        setToastMessage('🌐 Internet reconnected! Syncing offline changes...', 'info', 4000);
        if (triggerSyncRef.current) triggerSyncRef.current();
      }
    };

    const handleOffline = () => {
      setIsOnline(false);
      const usage = getDailyOfflineUsage();
      setOfflineUsage(usage);
      setToastMessage(`⚡ Offline mode active (${usage.dailyCapHours || 5}h max daily quota). All changes saved to disk.`, 'info', 4000);
    };

    const handleQueueChanged = () => {
      loadQueueState();
      // Auto-Sync Debounce: If online, automatically trigger background sync after 5s!
      if (typeof navigator !== 'undefined' && navigator.onLine && getOfflineRules().autoSyncOnReconnect) {
        clearTimeout(autoSyncDebounceRef.current);
        autoSyncDebounceRef.current = setTimeout(() => {
          if (triggerSyncRef.current) triggerSyncRef.current();
        }, 5000);
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('supuja_offline_queue_changed', handleQueueChanged);

    const interval = setInterval(() => {
      if (typeof navigator !== 'undefined' && navigator.onLine && getOfflineRules().autoSyncOnReconnect) {
        loadQueueState().then(() => {
          getPendingQueue().then(queue => {
            if (queue.length > 0 && triggerSyncRef.current) {
              triggerSyncRef.current({ silentErrorToast: true });
            }
          }).catch(() => {});
        }).catch(() => {});
      }
    }, 30000);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('supuja_offline_queue_changed', handleQueueChanged);
      clearInterval(interval);
      if (autoSyncDebounceRef.current) clearTimeout(autoSyncDebounceRef.current);
    };
  }, [loadQueueState, setToastMessage]);

  useEffect(() => {
    if (!toastState) return;
    const dur = toastState.duration || 4000;
    const t = setTimeout(() => setToastState(null), dur);
    return () => clearTimeout(t);
  }, [toastState]);

  return (
    <>
      {/* 1. Header Live Sync Pill Button */}
      <button
        type="button"
        onClick={() => setShowModal(true)}
        className="sync-center-btn"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '5px',
          padding: '4px 8px',
          borderRadius: '16px',
          fontSize: '12px',
          fontWeight: '500',
          cursor: 'pointer',
          transition: 'all 0.2s',
          flexShrink: 0,
          border: !isOnline 
            ? '1px solid #f87171' 
            : pendingCount > 0 
            ? '1px solid #fbbf24' 
            : '1px solid var(--border-light)',
          background: !isOnline 
            ? 'rgba(239, 68, 68, 0.15)' 
            : pendingCount > 0 
            ? 'rgba(245, 158, 11, 0.15)' 
            : 'var(--bg-surface)',
          color: !isOnline 
            ? '#f87171' 
            : pendingCount > 0 
            ? '#fbbf24' 
            : 'var(--text-secondary)'
        }}
        title={!isOnline ? 'Offline Mode Active' : pendingCount > 0 ? `${pendingCount} items pending sync` : 'All changes synced'}
      >
        {!isOnline ? (
          <>
            <WifiOff style={{ width: '14px', height: '14px', color: '#f87171', flexShrink: 0 }} />
            <span className="desktop-only-text">Offline {pendingCount > 0 ? `(${pendingCount})` : ''}</span>
          </>
        ) : isSyncing ? (
          <>
            <RefreshCw style={{ width: '14px', height: '14px', animation: 'spin 1s linear infinite', color: '#38bdf8', flexShrink: 0 }} />
            <span className="desktop-only-text">Syncing...</span>
          </>
        ) : pendingCount > 0 ? (
          <>
            <Clock style={{ width: '14px', height: '14px', color: '#fbbf24', flexShrink: 0 }} />
            <span className="desktop-only-text">{pendingCount} Pending</span>
          </>
        ) : (
          <>
            <Wifi style={{ width: '14px', height: '14px', color: '#16a34a', flexShrink: 0 }} />
            <span className="desktop-only-text" style={{ color: 'var(--text-primary)' }}>Synced</span>
          </>
        )}
      </button>

      {/* 2. Floating Toast Alert (Portaled to document.body to break out of header stacking context) */}
      {mounted && toastState && typeof document !== 'undefined' && createPortal(
        <div
          style={{
            position: 'fixed',
            bottom: 'calc(16px + env(safe-area-inset-bottom, 0px))',
            left: '12px',
            right: '12px',
            margin: '0 auto',
            width: 'auto',
            zIndex: 2147483647,
            backgroundColor: '#0f172a',
            color: '#ffffff',
            padding: '12px 16px',
            borderRadius: '12px',
            boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.5), 0 8px 10px -6px rgba(0, 0, 0, 0.5)',
            border: toastState.type === 'success'
              ? '1px solid rgba(34, 197, 94, 0.55)'
              : toastState.type === 'warning'
              ? '1px solid rgba(245, 158, 11, 0.65)'
              : toastState.type === 'error'
              ? '1px solid rgba(239, 68, 68, 0.65)'
              : '1px solid #334155',
            background: toastState.type === 'success'
              ? 'linear-gradient(135deg, #0f172a 0%, #064e3b 100%)'
              : toastState.type === 'warning'
              ? 'linear-gradient(135deg, #0f172a 0%, #78350f 100%)'
              : toastState.type === 'error'
              ? 'linear-gradient(135deg, #0f172a 0%, #7f1d1d 100%)'
              : '#0f172a',
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            fontSize: '13px',
            fontWeight: '500',
            maxWidth: '420px',
            animation: 'fadeIn 0.2s ease-out'
          }}
        >
          {toastState.type === 'success' ? (
            <CheckCircle2 style={{ width: '18px', height: '18px', color: '#4ade80', flexShrink: 0 }} />
          ) : toastState.type === 'warning' ? (
            <AlertTriangle style={{ width: '18px', height: '18px', color: '#fbbf24', flexShrink: 0 }} />
          ) : toastState.type === 'error' ? (
            <AlertCircle style={{ width: '18px', height: '18px', color: '#f87171', flexShrink: 0 }} />
          ) : (
            <Info style={{ width: '18px', height: '18px', color: '#38bdf8', flexShrink: 0 }} />
          )}
          <span style={{ flex: 1, lineHeight: 1.4 }}>{toastState.message}</span>
          <button
            onClick={() => setToastState(null)}
            style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: '2px', display: 'flex', alignItems: 'center' }}
            title="Dismiss"
          >
            <X style={{ width: '14px', height: '14px' }} />
          </button>
        </div>,
        document.body
      )}

      {/* 3. Offline Sync Center Modal (Portaled to document.body) */}
      {mounted && showModal && typeof document !== 'undefined' && createPortal(
        <div 
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 2147483646,
            backgroundColor: 'rgba(0, 0, 0, 0.65)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px'
          }}
          onClick={() => setShowModal(false)}
        >
          <div 
            style={{
              backgroundColor: '#1e293b',
              color: '#ffffff',
              borderRadius: '16px',
              border: '1px solid #334155',
              width: '100%',
              maxWidth: '480px',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)',
              overflow: 'hidden',
              animation: 'scaleUp 0.2s cubic-bezier(0.16, 1, 0.3, 1)'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div style={{ padding: '16px 20px', borderBottom: '1px solid #334155', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{ width: '32px', height: '32px', borderRadius: '8px', background: !isOnline ? '#ef4444' : '#2563eb', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  {!isOnline ? <WifiOff style={{ width: '18px', height: '18px', color: '#fff' }} /> : <Wifi style={{ width: '18px', height: '18px', color: '#fff' }} />}
                </div>
                <div>
                  <h3 style={{ fontSize: '15px', fontWeight: 'bold', margin: 0 }}>Offline Sync Center</h3>
                  <span style={{ fontSize: '12px', color: !isOnline ? '#f87171' : '#4ade80' }}>
                    {!isOnline ? 'Offline Mode (Device Storage Active)' : 'Online (Connected to Cloud)'}
                  </span>
                </div>
              </div>
              <button 
                onClick={() => setShowModal(false)} 
                style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: '4px' }}
              >
                <X style={{ width: '18px', height: '18px' }} />
              </button>
            </div>

            {/* Modal Content */}
            <div style={{ padding: '20px', maxHeight: '360px', overflowY: 'auto' }}>
              
              {/* Daily Offline Quota */}
              <div style={{
                padding: '14px',
                borderRadius: '12px',
                marginBottom: '16px',
                background: offlineUsage.isExceeded ? 'rgba(239, 68, 68, 0.15)' : 'rgba(37, 99, 235, 0.08)',
                border: offlineUsage.isExceeded ? '1px solid #ef4444' : '1px solid rgba(37, 99, 235, 0.25)'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    {offlineUsage.isExceeded ? (
                      <ShieldAlert style={{ width: '16px', height: '16px', color: '#ef4444' }} />
                    ) : (
                      <Zap style={{ width: '16px', height: '16px', color: '#38bdf8' }} />
                    )}
                    <span style={{ fontSize: '12px', fontWeight: 'bold', color: offlineUsage.isExceeded ? '#f87171' : '#e2e8f0' }}>
                      Daily Offline Quota ({offlineUsage.dailyCapHours || 5}h Max)
                    </span>
                  </div>
                  <span style={{ fontSize: '11px', fontWeight: '700', color: offlineUsage.isExceeded ? '#ef4444' : '#38bdf8' }}>
                    {offlineUsage.formattedUsed} / {offlineUsage.formattedMax || `${offlineUsage.dailyCapHours || 5}h 0m`}
                  </span>
                </div>

                {/* Progress Bar */}
                <div style={{ width: '100%', height: '6px', backgroundColor: 'rgba(255,255,255,0.1)', borderRadius: '3px', overflow: 'hidden', marginBottom: '8px' }}>
                  <div style={{
                    width: `${offlineUsage.percentUsed}%`,
                    height: '100%',
                    backgroundColor: offlineUsage.isExceeded ? '#ef4444' : offlineUsage.percentUsed > 80 ? '#f59e0b' : '#38bdf8',
                    transition: 'width 0.3s ease'
                  }} />
                </div>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '11px', color: '#94a3b8' }}>
                  <span>{offlineUsage.isExceeded ? '🛑 Quota exhausted' : `⏳ Remaining today: ${offlineUsage.formattedRemaining}`}</span>
                  <span>Resets daily at 00:00</span>
                </div>

                {offlineUsage.isExceeded && (
                  <div style={{ marginTop: '10px', padding: '8px 10px', background: 'rgba(239, 68, 68, 0.2)', borderRadius: '6px', fontSize: '11px', color: '#fca5a5', lineHeight: 1.4 }}>
                    ⚠️ <strong>Internet Connection Required</strong>: Aapka {offlineUsage.dailyCapHours || 5} ghante ka offline work quota pura ho chuka hai. Naye records add/update karne ke liye kripya Internet connect karein.
                  </div>
                )}
              </div>

              {/* Pending Queue Section */}
              <div style={{ marginBottom: '20px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
                  <span style={{ fontSize: '12px', fontWeight: 'bold', textTransform: 'uppercase', color: '#94a3b8', letterSpacing: '0.5px' }}>
                    Pending Cloud Sync ({pendingItems.length})
                  </span>
                  {isOnline && pendingItems.length > 0 && (
                    <button
                      onClick={triggerSync}
                      disabled={isSyncing}
                      style={{
                        background: '#2563eb',
                        color: '#fff',
                        border: 'none',
                        padding: '4px 10px',
                        borderRadius: '6px',
                        fontSize: '11px',
                        fontWeight: '600',
                        cursor: isSyncing ? 'not-allowed' : 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '4px'
                      }}
                    >
                      <RefreshCw style={{ width: '11px', height: '11px', animation: isSyncing ? 'spin 1s linear infinite' : 'none' }} />
                      Sync Now
                    </button>
                  )}
                </div>

                {pendingItems.length === 0 ? (
                  <div style={{ padding: '16px', background: 'rgba(255, 255, 255, 0.03)', borderRadius: '10px', textAlign: 'center', color: '#64748b', fontSize: '13px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}>
                    <CheckCircle2 style={{ width: '16px', height: '16px', color: '#4ade80' }} />
                    No pending items. All changes saved to cloud!
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {pendingItems.map((item) => (
                      <div
                        key={item.queueId}
                        style={{
                          padding: '10px 14px',
                          background: item.lastError ? 'rgba(239, 68, 68, 0.1)' : 'rgba(245, 158, 11, 0.08)',
                          border: item.lastError ? '1px solid rgba(239, 68, 68, 0.35)' : '1px solid rgba(245, 158, 11, 0.25)',
                          borderRadius: '10px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '10px'
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: 1, minWidth: 0 }}>
                          <Clock style={{ width: '16px', height: '16px', color: item.lastError ? '#ef4444' : '#fbbf24', flexShrink: 0 }} />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: '13px', fontWeight: '600', color: '#f1f5f9' }}>
                              {item.title || `${item.actionType.toUpperCase()} ${item.entityType}`}
                            </div>
                            <div style={{ fontSize: '11px', color: '#94a3b8' }}>
                              Saved {new Date(item.timestamp).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true })} IST on device
                            </div>
                            {item.lastError && (
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', marginTop: '4px', background: 'rgba(239, 68, 68, 0.15)', padding: '4px 8px', borderRadius: '6px' }}>
                                <div style={{ fontSize: '11px', color: '#fca5a5', wordBreak: 'break-word' }}>
                                  ⚠️ Error: {item.lastError}
                                </div>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const report = JSON.stringify({
                                      queueId: item.queueId,
                                      actionType: item.actionType,
                                      entityType: item.entityType,
                                      timestamp: item.timestamp,
                                      title: item.title,
                                      error: item.lastError,
                                      payload: item.payload
                                    }, null, 2);
                                    if (typeof navigator !== 'undefined' && navigator.clipboard) {
                                      navigator.clipboard.writeText(report);
                                      setToastMessage('📋 Error log copied! Paste it in chat.');
                                    }
                                  }}
                                  style={{
                                    background: 'rgba(255, 255, 255, 0.1)',
                                    border: '1px solid rgba(255, 255, 255, 0.2)',
                                    color: '#fff',
                                    borderRadius: '4px',
                                    padding: '2px 6px',
                                    fontSize: '10px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '3px',
                                    cursor: 'pointer',
                                    flexShrink: 0
                                  }}
                                  title="Copy full error details to paste in chat"
                                >
                                  <Copy style={{ width: '10px', height: '10px' }} />
                                  Copy Error
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                          <span style={{ fontSize: '10px', padding: '2px 8px', borderRadius: '12px', background: item.lastError ? 'rgba(239, 68, 68, 0.2)' : 'rgba(245, 158, 11, 0.2)', color: item.lastError ? '#f87171' : '#fbbf24', fontWeight: 'bold' }}>
                            {item.lastError ? 'FAILED' : 'PENDING'}
                          </span>
                          {item.lastError && (
                            <>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  triggerSync();
                                }}
                                style={{
                                  background: 'rgba(56, 189, 248, 0.2)',
                                  border: '1px solid rgba(56, 189, 248, 0.4)',
                                  color: '#38bdf8',
                                  borderRadius: '6px',
                                  padding: '3px 8px',
                                  fontSize: '10px',
                                  fontWeight: '600',
                                  cursor: 'pointer'
                                }}
                                title="Retry syncing this item"
                              >
                                Retry
                              </button>
                              {['lead', 'attendance', 'lead_note', 'checklist_response'].includes(item.entityType) && (
                                <button
                                  type="button"
                                  onClick={async (e) => {
                                    e.stopPropagation();
                                    try {
                                      const supabase = createClient();
                                      if (item.entityType === 'checklist_response') {
                                        const payload = item.payload || {};
                                        const tenantId = payload.tenant_id || payload.tenantId || '00000000-0000-0000-0000-000000000001';
                                        const rawEmail = payload.employee_email || '';
                                        const emailClean = rawEmail.replace(/^\[([^\]]+)\].*$/, '$1').trim().toLowerCase();

                                        // 1. Check if already exists in Supabase database
                                        let alreadyExists = false;
                                        if (payload.id) {
                                          const { data: existById } = await supabase
                                            .from('checklist_submissions')
                                            .select('id')
                                            .eq('id', payload.id)
                                            .eq('tenant_id', tenantId)
                                            .maybeSingle();
                                          if (existById) alreadyExists = true;
                                        }

                                        if (!alreadyExists && payload.template_id && payload.period_key && emailClean) {
                                          const { data: existByKey } = await supabase
                                            .from('checklist_submissions')
                                            .select('id')
                                            .eq('template_id', payload.template_id)
                                            .eq('employee_email', emailClean)
                                            .eq('period_key', payload.period_key)
                                            .eq('tenant_id', tenantId)
                                            .maybeSingle();
                                          if (existByKey) alreadyExists = true;
                                        }

                                        if (alreadyExists) {
                                          await removeQueueItem(item.queueId, { ...item, title: `Checklist: ${payload.template_title || payload.period_key}` });
                                          setToastMessage('⚡ Item was already safely saved in cloud database! Cleared from offline queue.', 'success', 5000);
                                          await loadQueueState();
                                          if (onSyncCompleteRef.current) onSyncCompleteRef.current();
                                          return;
                                        }

                                        // 2. Direct Supabase Upsert
                                        const responses = payload.responses || {};
                                        const items = Array.isArray(payload.items) ? payload.items : [];
                                        const completedCount = items.filter(it => {
                                          const val = responses[it.id];
                                          return val !== undefined && val !== null && val !== '' && val !== false;
                                        }).length;
                                        const isAllDone = items.length > 0 && completedCount >= items.length;
                                        const status = payload.status || (isAllDone ? 'COMPLETED' : 'PARTIAL');

                                        const subPayload = {
                                          id: payload.id || (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `sub_${Date.now()}`),
                                          tenant_id: tenantId,
                                          template_id: payload.template_id,
                                          template_title: payload.template_title || 'Checklist',
                                          frequency: (payload.frequency || 'DAILY').toUpperCase(),
                                          period_key: payload.period_key,
                                          employee_id: payload.employee_id || null,
                                          employee_name: payload.employee_name || 'Employee',
                                          employee_email: emailClean,
                                          department: payload.department || 'General',
                                          status,
                                          items_completed_count: payload.items_completed_count !== undefined ? payload.items_completed_count : completedCount,
                                          items_total_count: payload.items_total_count !== undefined ? payload.items_total_count : items.length,
                                          responses,
                                          submitted_at: payload.submitted_at || new Date().toISOString(),
                                          submission_notes: payload.submission_notes || '',
                                          verification_status: payload.verification_status || 'PENDING',
                                          updated_at: new Date().toISOString()
                                        };

                                        const { error: directErr } = await supabase
                                          .from('checklist_submissions')
                                          .upsert([subPayload], { onConflict: 'template_id,employee_email,period_key' });

                                        if (!directErr) {
                                          await removeQueueItem(item.queueId, { ...item, title: `Checklist: ${payload.template_title || payload.period_key}` });
                                          setToastMessage('⚡ Force Sync Successful! Data safely written to cloud.', 'success', 5000);
                                          await loadQueueState();
                                          if (onSyncCompleteRef.current) onSyncCompleteRef.current();
                                          return;
                                        }
                                      }

                                      const { forceSyncOfflineItem } = await import('@/app/actions/offlineForceSync');
                                      const res = await forceSyncOfflineItem(item);
                                      if (res && res.success) {
                                        await removeQueueItem(item.queueId, res.item || item);
                                        setToastMessage('⚡ Force Sync Successful! Data safely written to cloud.', 'success', 5000);
                                        await loadQueueState();
                                        if (onSyncCompleteRef.current) onSyncCompleteRef.current();
                                      } else {
                                        setToastMessage('Force sync issue: ' + (res?.error || 'Unknown error'), 'error', 6000);
                                      }
                                    } catch (err) {
                                      setToastMessage('Force sync error: ' + err.message, 'error', 6000);
                                    }
                                  }}
                                style={{
                                  background: 'rgba(234, 179, 8, 0.2)',
                                  border: '1px solid rgba(234, 179, 8, 0.4)',
                                  color: '#facc15',
                                  borderRadius: '6px',
                                  padding: '3px 8px',
                                  fontSize: '10px',
                                  fontWeight: '700',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '2px'
                                }}
                                title="Forcefully write this update to database with server privileges"
                              >
                                ⚡ Force Sync
                              </button>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Recently Synced Section */}
              {syncedHistory.length > 0 && (
                <div>
                  <span style={{ fontSize: '12px', fontWeight: 'bold', textTransform: 'uppercase', color: '#94a3b8', letterSpacing: '0.5px', display: 'block', marginBottom: '10px' }}>
                    Recently Synchronized
                  </span>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {syncedHistory.slice(0, 5).map((h) => (
                      <div
                        key={h.id}
                        style={{
                          padding: '8px 12px',
                          background: 'rgba(255, 255, 255, 0.02)',
                          borderRadius: '8px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          fontSize: '12px'
                        }}
                      >
                        <span style={{ color: '#cbd5e1' }}>{h.title}</span>
                        <span style={{ color: '#4ade80', fontSize: '11px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <CheckCircle2 style={{ width: '12px', height: '12px' }} />
                          {new Date(h.syncedAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true })}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div style={{ padding: '12px 20px', background: '#0f172a', borderTop: '1px solid #334155', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '11px', color: '#64748b' }}>
                  Storage: Browser IndexedDB (Zero Data Loss)
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (confirm("Resync all leads from cloud? This will update local cache with fresh data.")) {
                      window.dispatchEvent(new CustomEvent('crm_force_full_sync'));
                      setToastMessage('🔄 Resyncing all leads from cloud...');
                      setShowModal(false);
                    }
                  }}
                  style={{
                    background: 'rgba(56, 189, 248, 0.15)',
                    border: '1px solid rgba(56, 189, 248, 0.3)',
                    color: '#38bdf8',
                    borderRadius: '6px',
                    padding: '3px 8px',
                    fontSize: '11px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px'
                  }}
                  title="Resync all leads from cloud without clearing browser site data"
                >
                  <RefreshCw style={{ width: '11px', height: '11px' }} />
                  Resync Leads
                </button>
                {pendingItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const diag = {
                        timestamp: new Date().toISOString(),
                        isOnline: typeof navigator !== 'undefined' ? navigator.onLine : false,
                        pendingCount: pendingItems.length,
                        pendingItems: pendingItems,
                        history: syncedHistory.slice(0, 5)
                      };
                      if (typeof navigator !== 'undefined' && navigator.clipboard) {
                        navigator.clipboard.writeText(JSON.stringify(diag, null, 2));
                        setToastMessage('📋 Diagnostic report copied! Paste it in chat.');
                      }
                    }}
                    style={{
                      background: 'rgba(255, 255, 255, 0.08)',
                      border: '1px solid rgba(255, 255, 255, 0.15)',
                      color: '#94a3b8',
                      borderRadius: '6px',
                      padding: '3px 8px',
                      fontSize: '11px',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px'
                    }}
                    title="Copy full sync diagnostic report for developer support"
                  >
                    <Copy style={{ width: '11px', height: '11px' }} />
                    Copy Log
                  </button>
                )}
              </div>
              <button
                onClick={() => setShowModal(false)}
                style={{
                  background: 'rgba(255, 255, 255, 0.1)',
                  color: '#fff',
                  border: 'none',
                  padding: '6px 14px',
                  borderRadius: '6px',
                  fontSize: '12px',
                  cursor: 'pointer'
                }}
              >
                Close
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
