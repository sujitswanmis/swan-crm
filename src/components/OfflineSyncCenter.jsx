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

export default function OfflineSyncCenter({ onSyncComplete, triggerClassName }) {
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

  const syncLabel = !isOnline
    ? `Offline mode${pendingCount > 0 ? `, ${pendingCount} items pending sync` : ''}`
    : isSyncing ? 'Syncing changes' : pendingCount > 0 ? `${pendingCount} items pending sync` : 'All changes synced';

  return (
    <>
      {/* 1. Header Live Sync Pill Button */}
      <button
        type="button"
        onClick={() => setShowModal(true)}
        className={`${triggerClassName ? `sync-center-btn ${triggerClassName}` : 'sync-center-btn'} flex items-center gap-[5px] px-2 py-1 rounded-2xl text-xs font-medium cursor-pointer transition-all duration-200 shrink-0 border border-solid tabular-nums ${
          !isOnline
            ? 'border-rose-500/45 bg-rose-500/15 text-rose-600 dark:text-rose-400 hover:bg-rose-500/20'
            : pendingCount > 0
            ? 'border-amber-500/45 bg-amber-500/15 text-amber-600 dark:text-amber-400 hover:bg-amber-500/20'
            : 'border-line bg-surface text-muted hover:bg-raised'
        }`}
        aria-label={triggerClassName ? `Sync center, ${syncLabel}` : undefined}
        data-sync-state={triggerClassName ? (!isOnline ? 'offline' : isSyncing ? 'syncing' : pendingCount ? 'pending' : 'synced') : undefined}
        title={triggerClassName ? syncLabel : !isOnline ? 'Offline Mode Active' : pendingCount > 0 ? `${pendingCount} items pending sync` : 'All changes synced'}
      >
        {!isOnline ? (
          <>
            <WifiOff className="w-3.5 h-3.5 text-rose-500 shrink-0" />
            <span className="desktop-only-text tabular-nums">Offline {pendingCount > 0 ? `(${pendingCount})` : ''}</span>
          </>
        ) : isSyncing ? (
          <>
            <RefreshCw className="w-3.5 h-3.5 animate-spin text-sky-500 shrink-0" />
            <span className="desktop-only-text">Syncing...</span>
          </>
        ) : pendingCount > 0 ? (
          <>
            <Clock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            <span className="desktop-only-text tabular-nums">{pendingCount} Pending</span>
          </>
        ) : (
          <>
            <Wifi className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="desktop-only-text text-ink">Synced</span>
          </>
        )}
      </button>

      {/* 2. Floating Toast Alert (Portaled to document.body to break out of header stacking context) */}
      {mounted && toastState && typeof document !== 'undefined' && createPortal(
        <div
          className={`fixed bottom-[calc(16px+env(safe-area-inset-bottom,0px))] left-3 right-3 mx-auto w-auto max-w-[420px] z-[2147483647] text-white px-4 py-3 rounded-xl shadow-2xl border border-solid flex items-center gap-3 text-[13px] font-medium backdrop-blur-md ${
            toastState.type === 'success'
              ? 'border-emerald-500/55 bg-gradient-to-br from-slate-900 to-emerald-950'
              : toastState.type === 'warning'
              ? 'border-amber-500/65 bg-gradient-to-br from-slate-900 to-amber-950'
              : toastState.type === 'error'
              ? 'border-rose-500/65 bg-gradient-to-br from-slate-900 to-rose-950'
              : 'border-slate-700 bg-slate-900'
          }`}
        >
          {toastState.type === 'success' ? (
            <CheckCircle2 className="w-[18px] h-[18px] text-emerald-400 shrink-0" />
          ) : toastState.type === 'warning' ? (
            <AlertTriangle className="w-[18px] h-[18px] text-amber-400 shrink-0" />
          ) : toastState.type === 'error' ? (
            <AlertCircle className="w-[18px] h-[18px] text-rose-400 shrink-0" />
          ) : (
            <Info className="w-[18px] h-[18px] text-sky-400 shrink-0" />
          )}
          <span className="flex-1 leading-snug">{toastState.message}</span>
          <button
            type="button"
            onClick={() => setToastState(null)}
            className="bg-transparent border-0 text-slate-400 hover:text-white cursor-pointer p-0.5 flex items-center rounded transition-colors"
            title="Dismiss"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>,
        document.body
      )}

      {/* 3. Offline Sync Center Modal (Portaled to document.body) */}
      {mounted && showModal && typeof document !== 'undefined' && createPortal(
        <div
          className="crm-saas-modal-backdrop z-[2147483646]"
          onClick={() => setShowModal(false)}
        >
          <div
            className="crm-saas-modal w-full max-w-[480px] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-solid border-line flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${!isOnline ? 'bg-rose-500' : 'bg-accent'}`}>
                  {!isOnline ? <WifiOff className="w-[18px] h-[18px] text-white" /> : <Wifi className="w-[18px] h-[18px] text-white" />}
                </div>
                <div>
                  <h3 className="m-0 text-[15px] font-bold text-ink">Offline Sync Center</h3>
                  <span className={`text-xs font-medium ${!isOnline ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                    {!isOnline ? 'Offline Mode (Device Storage Active)' : 'Online (Connected to Cloud)'}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="bg-transparent border-0 text-muted hover:text-ink hover:bg-raised rounded-lg cursor-pointer p-1 flex items-center justify-center transition-colors"
              >
                <X className="w-[18px] h-[18px]" />
              </button>
            </div>

            {/* Modal Content */}
            <div className="p-5 max-h-[360px] overflow-y-auto">
              
              {/* Daily Offline Quota */}
              <div
                className={`p-3.5 rounded-xl mb-4 border border-solid ${
                  offlineUsage.isExceeded
                    ? 'bg-rose-500/10 border-rose-500/40'
                    : 'bg-accent/10 border-accent/25'
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-1.5">
                    {offlineUsage.isExceeded ? (
                      <ShieldAlert className="w-4 h-4 text-rose-500 shrink-0" />
                    ) : (
                      <Zap className="w-4 h-4 text-accent shrink-0" />
                    )}
                    <span className={`text-xs font-bold tabular-nums ${offlineUsage.isExceeded ? 'text-rose-600 dark:text-rose-400' : 'text-ink'}`}>
                      Daily Offline Quota ({offlineUsage.dailyCapHours || 5}h Max)
                    </span>
                  </div>
                  <span className={`text-[11px] font-bold tabular-nums ${offlineUsage.isExceeded ? 'text-rose-600 dark:text-rose-400' : 'text-accent'}`}>
                    {offlineUsage.formattedUsed} / {offlineUsage.formattedMax || `${offlineUsage.dailyCapHours || 5}h 0m`}
                  </span>
                </div>

                {/* Progress Bar */}
                <div className="w-full h-1.5 bg-line rounded-full overflow-hidden mb-2">
                  <div
                    className={`h-full rounded-full transition-[width] duration-300 ease-out ${
                      offlineUsage.isExceeded ? 'bg-rose-500' : offlineUsage.percentUsed > 80 ? 'bg-amber-500' : 'bg-accent'
                    }`}
                    style={{ width: `${offlineUsage.percentUsed}%` }}
                  />
                </div>

                <div className="flex items-center justify-between text-[11px] text-muted tabular-nums">
                  <span>{offlineUsage.isExceeded ? '🛑 Quota exhausted' : `⏳ Remaining today: ${offlineUsage.formattedRemaining}`}</span>
                  <span>Resets daily at 00:00</span>
                </div>

                {offlineUsage.isExceeded && (
                  <div className="mt-2.5 px-2.5 py-2 bg-rose-500/15 border border-solid border-rose-500/30 rounded-md text-[11px] text-rose-700 dark:text-rose-300 leading-snug">
                    ⚠️ <strong>Internet Connection Required</strong>: Aapka {offlineUsage.dailyCapHours || 5} ghante ka offline work quota pura ho chuka hai. Naye records add/update karne ke liye kripya Internet connect karein.
                  </div>
                )}
              </div>

              {/* Pending Queue Section */}
              <div className="mb-5">
                <div className="flex items-center justify-between mb-2.5">
                  <span className="text-xs font-bold uppercase text-muted tracking-wide tabular-nums">
                    Pending Cloud Sync ({pendingItems.length})
                  </span>
                  {isOnline && pendingItems.length > 0 && (
                    <button
                      type="button"
                      onClick={triggerSync}
                      disabled={isSyncing}
                      className="crm-saas-btn-primary border-0 px-2.5 py-1 text-[11px] cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 inline-flex items-center gap-1"
                    >
                      <RefreshCw className={`w-[11px] h-[11px] ${isSyncing ? 'animate-spin' : ''}`} />
                      Sync Now
                    </button>
                  )}
                </div>

                {pendingItems.length === 0 ? (
                  <div className="p-4 bg-raised border border-solid border-line rounded-[10px] text-center text-muted text-[13px] flex items-center justify-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    No pending items. All changes saved to cloud!
                  </div>
                ) : (
                  <div className="flex flex-col gap-2">
                    {pendingItems.map((item) => (
                      <div
                        key={item.queueId}
                        className={`px-3.5 py-2.5 rounded-[10px] border border-solid flex items-center justify-between gap-2.5 ${
                          item.lastError
                            ? 'bg-rose-500/10 border-rose-500/30'
                            : 'bg-amber-500/10 border-amber-500/30'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 flex-1 min-w-0">
                          <Clock className={`w-4 h-4 shrink-0 ${item.lastError ? 'text-rose-500' : 'text-amber-500'}`} />
                          <div className="flex-1 min-w-0">
                            <div className="text-[13px] font-semibold text-ink">
                              {item.title || `${item.actionType.toUpperCase()} ${item.entityType}`}
                            </div>
                            <div className="text-[11px] text-muted tabular-nums">
                              Saved {new Date(item.timestamp).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true })} IST on device
                            </div>
                            {item.lastError && (
                              <div className="flex items-center justify-between gap-1.5 mt-1 bg-rose-500/15 px-2 py-1 rounded-md">
                                <div className="text-[11px] text-rose-700 dark:text-rose-300 break-words">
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
                                  className="bg-surface/80 hover:bg-surface border border-solid border-line-strong text-ink rounded px-1.5 py-0.5 text-[10px] inline-flex items-center gap-1 cursor-pointer shrink-0 transition-colors"
                                  title="Copy full error details to paste in chat"
                                >
                                  <Copy className="w-2.5 h-2.5" />
                                  Copy Error
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                            item.lastError
                              ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                              : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                          }`}>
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
                                className="bg-sky-500/15 hover:bg-sky-500/25 border border-solid border-sky-500/35 text-sky-600 dark:text-sky-400 rounded-md px-2 py-0.5 text-[10px] font-semibold cursor-pointer transition-colors"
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
                                  className="bg-amber-500/15 hover:bg-amber-500/25 border border-solid border-amber-500/35 text-amber-700 dark:text-amber-300 rounded-md px-2 py-0.5 text-[10px] font-bold cursor-pointer inline-flex items-center gap-0.5 transition-colors"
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
                  <span className="text-xs font-bold uppercase text-muted tracking-wide block mb-2.5">
                    Recently Synchronized
                  </span>
                  <div className="flex flex-col gap-1.5">
                    {syncedHistory.slice(0, 5).map((h) => (
                      <div
                        key={h.id}
                        className="px-3 py-2 bg-raised border border-solid border-line/60 rounded-lg flex items-center justify-between text-xs"
                      >
                        <span className="text-ink">{h.title}</span>
                        <span className="text-emerald-600 dark:text-emerald-400 text-[11px] flex items-center gap-1 tabular-nums">
                          <CheckCircle2 className="w-3 h-3 shrink-0" />
                          {new Date(h.syncedAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true })}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-5 py-3 bg-raised border-t border-solid border-line flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] text-muted">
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
                  className="bg-sky-500/15 hover:bg-sky-500/25 border border-solid border-sky-500/35 text-sky-600 dark:text-sky-400 rounded-md px-2 py-0.5 text-[11px] font-medium cursor-pointer inline-flex items-center gap-1 transition-colors"
                  title="Resync all leads from cloud without clearing browser site data"
                >
                  <RefreshCw className="w-[11px] h-[11px]" />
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
                    className="crm-saas-btn-secondary border border-solid px-2 py-0.5 text-[11px] cursor-pointer inline-flex items-center gap-1"
                    title="Copy full sync diagnostic report for developer support"
                  >
                    <Copy className="w-[11px] h-[11px]" />
                    Copy Log
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="crm-saas-btn-secondary border border-solid px-3.5 py-1.5 text-xs cursor-pointer"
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
