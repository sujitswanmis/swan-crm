'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Wifi, WifiOff, RefreshCw, AlertTriangle, AlertCircle, Info, CheckCircle2, Clock, X, ShieldAlert, Zap, Copy, Search, Database, HardDrive } from 'lucide-react';
import { 
  getPendingQueue, 
  getSyncHistory, 
  syncPendingQueue, 
  removeQueueItem, 
  getDailyOfflineUsage, 
  incrementDailyOfflineSeconds,
  saveOfflineRulesToLocal,
  getOfflineRules,
  getLocalCacheStats
} from '@/utils/offlineSync';
import {
  LOCAL_DB_REGISTRY,
  scanAllLocalDbModules,
  readOperationalModuleLocalCounts,
  computeSyncPercent,
  shouldResyncModule,
  isModuleVisibleForUser,
  formatModuleCountLabel
} from '@/utils/localDbRegistry';
import { resyncSingleOperationalModule } from '@/utils/moduleResyncRunner';
import { getOperationalSyncCloudCounts } from '@/app/actions/syncHealthCounts';
import { getOfflineRuleSettings } from '@/app/actions/offlineRules';
import { createClient } from '@/utils/supabase/client';
import { crmConfirm } from '@/components/common/GlobalAlertDialog';

function formatSyncTimestamp(iso) {
  if (!iso) return 'Never';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return 'Never';
  try {
    return new Date(ts).toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    }) + ' IST';
  } catch {
    return '—';
  }
}

function formatStorageSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return null;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function OfflineSyncCenter({
  onSyncComplete,
  triggerClassName,
  userId = '',
  userEmail = '',
  tenantId = '',
  userCompany = '',
  userRole = '',
  adminCompanyFilter = 'All',
  isAdmin = false,
  isMasterAdmin = false,
  moduleAccess = null,
  cloudSyncStatus = null,
  onCheckCloudSync = null,
  onSyncMissing = null
}) {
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
  const [localCacheStats, setLocalCacheStats] = useState(null);
  const [isCheckingLocal, setIsCheckingLocal] = useState(false);
  const [activeModalTab, setActiveModalTab] = useState('status'); // 'status' | 'modules' | 'queue'
  const [moduleSearch, setModuleSearch] = useState('');
  const [moduleFilter, setModuleFilter] = useState('all'); // 'all' | 'cloud' | 'cache' | 'pending'
  const [allModulesScan, setAllModulesScan] = useState(null);
  const [isScanningModules, setIsScanningModules] = useState(false);
  const [opsSyncData, setOpsSyncData] = useState(null);
  const [isCheckingOpsSync, setIsCheckingOpsSync] = useState(false);
  const [opsSyncError, setOpsSyncError] = useState(null);
  const [resyncingModules, setResyncingModules] = useState({});
  const [isGlobalResyncing, setIsGlobalResyncing] = useState(false);
  const autoSyncDebounceRef = useRef(null);
  const onCheckCloudSyncRef = useRef(onCheckCloudSync);
  useEffect(() => {
    onCheckCloudSyncRef.current = onCheckCloudSync;
  }, [onCheckCloudSync]);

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

  const loadQueueState = useCallback(async ({ includeCacheStats = true } = {}) => {
    try {
      const queue = await getPendingQueue();
      setPendingCount(prev => (prev === queue.length ? prev : queue.length));
      setPendingItems(queue);
      const history = await getSyncHistory();
      setSyncedHistory(history);
      const usage = getDailyOfflineUsage();
      setOfflineUsage(prev => (JSON.stringify(prev) === JSON.stringify(usage) ? prev : usage));
      if (includeCacheStats) {
        const cacheStats = await getLocalCacheStats(userId, userEmail);
        setLocalCacheStats(cacheStats);
      }
    } catch (e) {
      console.warn('Load queue state notice:', e);
    }
  }, [userId, userEmail]);

  const handleCheckSyncNow = useCallback(async () => {
    setIsCheckingLocal(true);
    try {
      const cacheStats = await getLocalCacheStats(userId, userEmail);
      setLocalCacheStats(cacheStats);
      if (typeof navigator !== 'undefined' && navigator.onLine && onCheckCloudSyncRef.current) {
        await onCheckCloudSyncRef.current();
      }
    } catch (e) {
      console.warn('Cloud sync check notice:', e);
    } finally {
      setIsCheckingLocal(false);
    }
  }, [userId, userEmail]);

  const localCacheStatsRef = useRef(localCacheStats);
  const cloudSyncStatusRef = useRef(cloudSyncStatus);
  const hasScannedModulesOnOpenRef = useRef(false);
  useEffect(() => { localCacheStatsRef.current = localCacheStats; }, [localCacheStats]);
  useEffect(() => { cloudSyncStatusRef.current = cloudSyncStatus; }, [cloudSyncStatus]);

  const canSeeEntry = useCallback((entry) => isModuleVisibleForUser(entry, {
    moduleAccess,
    isAdmin,
    isMasterAdmin,
    hasLeadsAccess: Boolean(cloudSyncStatusRef.current?.hasLeadsAccess)
  }), [moduleAccess, isAdmin, isMasterAdmin]);

  const runAllModulesScan = useCallback(async (cacheStatsOverride = null) => {
    setIsScanningModules(true);
    try {
      const stats = cacheStatsOverride || localCacheStatsRef.current;
      const status = cloudSyncStatusRef.current;
      const overrides = {};
      if (stats) {
        overrides.leads = {
          count: status?.localCount > 0 ? status.localCount : (stats.leadsCount || 0),
          lastSyncedAt: status?.lastSyncedAt || stats.meta?.syncedAt || null
        };
        overrides.delegations = {
          count: stats.delegationsCount || 0,
          lastSyncedAt: null
        };
        overrides.checklists = {
          count: stats.checklistsCount || 0,
          lastSyncedAt: null
        };
      }
      const scan = await scanAllLocalDbModules({ coreOverrides: overrides, filterFn: canSeeEntry });
      setAllModulesScan(scan);
    } catch (e) {
      console.warn('LocalDB registry scan notice:', e);
    } finally {
      setIsScanningModules(false);
    }
  }, [canSeeEntry]);

  const triggerSync = useCallback(async ({ silentErrorToast = false } = {}) => {
    if (isSyncingRef.current || (typeof navigator !== 'undefined' && !navigator.onLine)) return;
    isSyncingRef.current = true;
    setIsSyncing(true);
    try {
      const supabase = createClient();
      const result = await syncPendingQueue(supabase);
      if (result && result.count > 0) {
        setToastMessage(`🎉 ${result.count} offline update${result.count > 1 ? 's' : ''} synchronized successfully to Cloud!`, 'success', 5000);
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

  // Instant modal open: paint modal immediately, then run background checks sequentially to avoid IDB contention.
  const runOperationalSyncCheckRef = useRef(null);
  useEffect(() => {
    if (!showModal) {
      hasScannedModulesOnOpenRef.current = false;
      return;
    }
    setOfflineUsage(getDailyOfflineUsage());
    loadQueueState({ includeCacheStats: false });

    let cancelled = false;
    const deferred = setTimeout(async () => {
      if (typeof navigator !== 'undefined' && navigator.onLine) {
        if (onCheckCloudSyncRef.current) {
          Promise.resolve(onCheckCloudSyncRef.current()).catch(() => {});
        }
        getOfflineRuleSettings()
          .then((res) => {
            if (!cancelled && res?.success && res?.settings) {
              saveOfflineRulesToLocal(res.settings);
              setOfflineUsage(getDailyOfflineUsage());
            }
          })
          .catch(() => {});
      }
      try {
        const stats = await getLocalCacheStats(userId, userEmail);
        if (!cancelled) setLocalCacheStats(stats);
      } catch (_e) {}
      if (!cancelled && runOperationalSyncCheckRef.current) {
        await runOperationalSyncCheckRef.current();
      }
    }, 80);

    return () => {
      cancelled = true;
      clearTimeout(deferred);
    };
  }, [showModal, loadQueueState, userId, userEmail]);

  // Lazy-scan all permitted module DBs ONLY when the user opens All Modules or Queue tab.
  useEffect(() => {
    if (!showModal) return;
    if ((activeModalTab === 'modules' || activeModalTab === 'queue') && !hasScannedModulesOnOpenRef.current) {
      hasScannedModulesOnOpenRef.current = true;
      runAllModulesScan();
    }
  }, [showModal, activeModalTab, runAllModulesScan]);

  // Refresh local IndexedDB stats whenever a cloud lead sync finishes while modal is open
  const prevCloudSyncingRef = useRef(false);
  useEffect(() => {
    const currentlySyncing = Boolean(cloudSyncStatus?.isSyncing);
    if (showModal && prevCloudSyncingRef.current && !currentlySyncing) {
      getLocalCacheStats(userId, userEmail).then((stats) => {
        setLocalCacheStats(stats);
        if (activeModalTab === 'modules' || activeModalTab === 'queue') {
          runAllModulesScan(stats);
        }
      }).catch(() => {});
    }
    prevCloudSyncingRef.current = currentlySyncing;
  }, [showModal, activeModalTab, cloudSyncStatus?.isSyncing, userId, userEmail, runAllModulesScan]);

  const runOperationalSyncCheck = useCallback(async () => {
    setIsCheckingOpsSync(true);
    setOpsSyncError(null);
    try {
      const localPromise = readOperationalModuleLocalCounts({
        userEmail,
        tenantId,
        isMasterAdmin
      });
      const cloudPromise = (typeof navigator !== 'undefined' && navigator.onLine)
        ? getOperationalSyncCloudCounts({ tenantId: tenantId || null })
        : Promise.resolve(null);
      const [localCounts, cloudRes] = await Promise.all([localPromise, cloudPromise]);
      if (cloudRes && cloudRes.success === false) {
        setOpsSyncError(cloudRes.error || 'Could not check cloud counts');
      }
      setOpsSyncData((prev) => {
        const prevLocal = prev?.local || {};
        const mergedLocal = { ...prevLocal };
        if (localCounts && typeof localCounts === 'object') {
          for (const key of Object.keys(localCounts)) {
            const nextEntry = localCounts[key];
            const prevEntry = prevLocal[key];
            // Never wipe a previously valid local count with null when a transient read fails/times out.
            if (nextEntry && nextEntry.localCount === null && nextEntry.error && Number.isFinite(prevEntry?.localCount)) {
              mergedLocal[key] = prevEntry;
            } else {
              mergedLocal[key] = nextEntry;
            }
          }
        }
        return {
          checkedAt: cloudRes?.checkedAt || new Date().toISOString(),
          local: mergedLocal,
          cloud: cloudRes?.success ? cloudRes.modules : (prev?.cloud || null)
        };
      });
    } catch (e) {
      setOpsSyncError(e?.message || 'Cloud check failed');
    } finally {
      setIsCheckingOpsSync(false);
    }
  }, [userEmail, tenantId, isMasterAdmin]);
  useEffect(() => {
    runOperationalSyncCheckRef.current = runOperationalSyncCheck;
  }, [runOperationalSyncCheck]);

  const resyncContext = useCallback(() => ({
    userId,
    userEmail,
    tenantId,
    userCompany,
    userRole,
    adminCompanyFilter,
    moduleAccess,
    isAdmin,
    isMasterAdmin,
    onSyncLeads: onSyncMissing
  }), [userId, userEmail, tenantId, userCompany, userRole, adminCompanyFilter, moduleAccess, isAdmin, isMasterAdmin, onSyncMissing]);

  const handleResyncModule = useCallback(async (row) => {
    if (!row?.id) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setToastMessage('Internet connection required to resync from Cloud.', 'warning', 4000);
      return;
    }
    const currentlyRunning = Boolean(resyncingModules[row.id]) || (row.id === 'leads' && Boolean(cloudSyncStatusRef.current?.isSyncing) && cloudSyncStatusRef.current?.syncPhase !== 'notes');
    if (currentlyRunning) return;
    if (!shouldResyncModule({ ...row, isSyncing: false })) {
      setToastMessage(`✅ ${row.label} is already 100% synced with Cloud.`, 'info', 3500);
      return;
    }
    setResyncingModules((prev) => ({ ...prev, [row.id]: true }));
    try {
      const res = await resyncSingleOperationalModule(row.id, resyncContext());
      if (!res?.success) {
        setToastMessage(`Could not resync ${row.label}: ${res?.error || 'Unknown error'}`, 'error', 5500);
        return;
      }
      if (row.id === 'leads') {
        setToastMessage('🔄 Resyncing Leads from Cloud...', 'info', 4000);
      } else {
        await runOperationalSyncCheck();
        if (activeModalTab === 'modules' || activeModalTab === 'queue' || hasScannedModulesOnOpenRef.current) {
          await runAllModulesScan();
        }
        setToastMessage(`✅ ${row.label} resynced from Cloud!`, 'success', 4000);
      }
    } catch (err) {
      setToastMessage(`Could not resync ${row.label}: ${err?.message || 'Resync failed'}`, 'error', 5500);
    } finally {
      setResyncingModules((prev) => {
        if (!prev[row.id]) return prev;
        const next = { ...prev };
        delete next[row.id];
        return next;
      });
    }
  }, [resyncingModules, resyncContext, runOperationalSyncCheck, runAllModulesScan, activeModalTab, setToastMessage]);

  const handleGlobalResync = useCallback(async (outdatedRows) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setToastMessage('Internet connection required to resync from Cloud.', 'warning', 4000);
      return;
    }
    const targets = (Array.isArray(outdatedRows) ? outdatedRows : []).filter((row) => {
      const running = Boolean(resyncingModules[row.id]) || (row.id === 'leads' && Boolean(cloudSyncStatusRef.current?.isSyncing) && cloudSyncStatusRef.current?.syncPhase !== 'notes');
      return !running && shouldResyncModule({ ...row, isSyncing: false });
    });
    if (targets.length === 0) {
      setToastMessage('✅ All modules are already 100% synced with Cloud!', 'success', 3500);
      return;
    }
    const includesLeads = targets.some((t) => t.id === 'leads');
    if (targets.length > 1 || includesLeads) {
      const names = targets.map((t) => t.label).join(', ');
      if (typeof window !== 'undefined' && !(await crmConfirm(`Resync outdated modules from Cloud: ${names}?\nAlready synced modules will be skipped.`))) {
        return;
      }
    }

    setIsGlobalResyncing(true);
    let succeeded = 0;
    let failed = 0;
    const ctx = resyncContext();
    try {
      for (const row of targets) {
        if (row.id === 'leads') continue;
        setResyncingModules((prev) => ({ ...prev, [row.id]: true }));
        try {
          const res = await resyncSingleOperationalModule(row.id, ctx);
          if (res?.success) succeeded++;
          else failed++;
        } catch {
          failed++;
        } finally {
          setResyncingModules((prev) => {
            if (!prev[row.id]) return prev;
            const next = { ...prev };
            delete next[row.id];
            return next;
          });
        }
      }
      if (includesLeads) {
        const leadRes = await resyncSingleOperationalModule('leads', ctx);
        if (leadRes?.success) succeeded++;
        else failed++;
      }
      await runOperationalSyncCheck();
      if (activeModalTab === 'modules' || activeModalTab === 'queue' || hasScannedModulesOnOpenRef.current) {
        await runAllModulesScan();
      }
      if (failed > 0) {
        setToastMessage(`Resynced ${succeeded} module${succeeded === 1 ? '' : 's'}, ${failed} failed. Already synced modules were skipped.`, 'warning', 5500);
      } else {
        setToastMessage(`✅ Resynced ${succeeded} outdated module${succeeded === 1 ? '' : 's'} from Cloud (already synced modules skipped).`, 'success', 5000);
      }
    } finally {
      setIsGlobalResyncing(false);
    }
  }, [resyncingModules, resyncContext, runOperationalSyncCheck, runAllModulesScan, activeModalTab, setToastMessage]);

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

  const cloudIsSyncing = Boolean(cloudSyncStatus?.isSyncing);
  const cloudSyncPhase = cloudSyncStatus?.syncPhase || null;
  const isNotesOnlyPhase = cloudIsSyncing && cloudSyncPhase === 'notes';
  const cloudIsChecking = Boolean(cloudSyncStatus?.isChecking || isCheckingLocal);
  const cloudHasAccess = cloudSyncStatus ? Boolean(cloudSyncStatus.hasLeadsAccess) : false;
  const effectiveLocalCount = cloudSyncStatus && cloudSyncStatus.localCount > 0
    ? cloudSyncStatus.localCount
    : (localCacheStats?.leadsCount ?? cloudSyncStatus?.localCount ?? 0);
  const effectiveCloudCount = Number.isSafeInteger(cloudSyncStatus?.cloudCount)
    ? cloudSyncStatus.cloudCount
    : (Number.isSafeInteger(localCacheStats?.meta?.cloudCount) ? localCacheStats.meta.cloudCount : null);
  const effectiveMissingCount = effectiveCloudCount !== null ? Math.max(0, effectiveCloudCount - effectiveLocalCount) : 0;
  const effectiveExtraCount = effectiveCloudCount !== null ? Math.max(0, effectiveLocalCount - effectiveCloudCount) : 0;
  const effectivePercent = effectiveCloudCount === null
    ? null
    : (effectiveCloudCount === 0 && effectiveLocalCount === 0
      ? 100
      : effectiveCloudCount > 0 && effectiveLocalCount === 0
        ? 0
        : Math.min(100, Math.round((Math.min(effectiveLocalCount, effectiveCloudCount) / Math.max(effectiveLocalCount, effectiveCloudCount)) * 100)));
  const effectivePendingOfflineLeads = Math.max(
    cloudSyncStatus?.pendingOfflineLeads || 0,
    localCacheStats?.offlinePendingLeadsCount || 0
  );
  const effectiveLastSyncedAt = cloudSyncStatus?.lastSyncedAt || localCacheStats?.meta?.syncedAt || null;
  const storageSizeText = formatStorageSize(localCacheStats?.storageUsageBytes);
  const isCloudBehind = isOnline && cloudHasAccess && !cloudIsSyncing && effectiveMissingCount > 0;
  const isCloudDrifted = isOnline && cloudHasAccess && !cloudIsSyncing && (effectiveMissingCount > 0 || effectiveExtraCount > 0);
  const activeSyncing = isSyncing || cloudIsSyncing;

  const syncLabel = !isOnline
    ? `Offline mode${pendingCount > 0 ? `, ${pendingCount} items pending sync` : ''}`
    : activeSyncing
      ? 'Syncing changes'
      : pendingCount > 0
        ? `${pendingCount} items pending sync`
        : isCloudBehind
          ? `${effectiveMissingCount} new records in cloud (${effectivePercent}% synced)`
          : 'All changes synced';

  return (
    <>
      {/* 1. Header Live Sync Pill Button */}
      <button
        type="button"
        onClick={() => setShowModal(true)}
        className={`${triggerClassName ? `sync-center-btn ${triggerClassName}` : 'sync-center-btn'} flex items-center gap-[5px] px-2 py-1 rounded-2xl text-xs font-medium cursor-pointer transition-all duration-200 shrink-0 border border-solid tabular-nums ${
          !isOnline
            ? 'border-rose-500/45 bg-rose-500/15 text-rose-600 dark:text-rose-400 hover:bg-rose-500/20'
            : (pendingCount > 0 || isCloudBehind)
            ? 'border-amber-500/45 bg-amber-500/15 text-amber-600 dark:text-amber-400 hover:bg-amber-500/20'
            : 'border-line bg-surface text-muted hover:bg-raised'
        }`}
        aria-label={triggerClassName ? `Sync center, ${syncLabel}` : undefined}
        data-sync-state={triggerClassName ? (!isOnline ? 'offline' : activeSyncing ? 'syncing' : (pendingCount || isCloudBehind) ? 'pending' : 'synced') : undefined}
        title={syncLabel}
      >
        {!isOnline ? (
          <>
            <WifiOff className="w-3.5 h-3.5 text-rose-500 shrink-0" />
            <span className="desktop-only-text tabular-nums">Offline {pendingCount > 0 ? `(${pendingCount})` : ''}</span>
          </>
        ) : activeSyncing ? (
          <>
            <RefreshCw className="w-3.5 h-3.5 animate-spin text-sky-500 shrink-0" />
            <span className="desktop-only-text">Syncing...</span>
          </>
        ) : pendingCount > 0 ? (
          <>
            <Clock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            <span className="desktop-only-text tabular-nums">{pendingCount} Pending</span>
          </>
        ) : isCloudBehind ? (
          <>
            <Database className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            <span className="desktop-only-text tabular-nums">{effectiveMissingCount} New</span>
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
            className="crm-saas-modal w-full max-w-[540px] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-5 py-3.5 border-b border-solid border-line flex items-center justify-between">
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
                aria-label="Close Offline Sync Center"
              >
                <X className="w-[18px] h-[18px]" />
              </button>
            </div>

            {(() => {
              const cloudMap = opsSyncData?.cloud || {};
              const localMap = opsSyncData?.local || {};
              const extraPendingTotal = allModulesScan?.totalPendingItems || 0;
              const combinedPending = pendingItems.length + extraPendingTotal;

              // Build single authoritative list of independent Cloud-tracked module rows (ZERO merging, ZERO duplication).
              const cloudRows = [];
              if (cloudHasAccess || effectiveLocalCount > 0) {
                cloudRows.push({
                  id: 'leads',
                  label: 'Leads',
                  localCount: effectiveLocalCount,
                  cloudCount: effectiveCloudCount,
                  percent: effectivePercent,
                  isExactScope: true,
                  missing: effectiveMissingCount,
                  extra: effectiveExtraCount,
                  pendingLocal: effectivePendingOfflineLeads,
                  lastSyncedAt: effectiveLastSyncedAt,
                  isChecking: cloudIsChecking,
                  isSyncing: cloudIsSyncing && !isNotesOnlyPhase,
                  subText: isNotesOnlyPhase
                    ? 'Leads synced • Syncing notes...'
                    : `${effectiveLocalCount.toLocaleString('en-IN')} LocalDB / ${effectiveCloudCount !== null ? effectiveCloudCount.toLocaleString('en-IN') : '—'} Cloud`,
                  error: cloudSyncStatus?.error || null,
                  action: isOnline && isCloudDrifted ? 'sync_leads' : null
                });
              }

              const otherDefs = [
                { id: 'party', registryId: 'party_workspace', label: 'Party Master' },
                { id: 'delegations', registryId: 'delegations', label: 'Delegations' },
                { id: 'task_planner', registryId: 'task_planner', label: 'Task Planner' },
                { id: 'recruiter', registryId: 'recruiter', label: 'Recruiter' },
                { id: 'checklists', registryId: 'checklists', label: 'Checklists' }
              ];

              const visibleRegistryEntries = LOCAL_DB_REGISTRY.filter(canSeeEntry);
              const visibleRegistryIdSet = new Set(visibleRegistryEntries.map((m) => m.id));
              const scanById = new Map((allModulesScan?.modules || []).filter((m) => visibleRegistryIdSet.has(m.id)).map((m) => [m.id, m]));

              for (const def of otherDefs) {
                const registryEntry = LOCAL_DB_REGISTRY.find((m) => m.id === def.registryId);
                if (registryEntry && !canSeeEntry(registryEntry)) continue;
                const c = cloudMap[def.id] || null;
                if (opsSyncData?.cloud && c?.allowed === false) continue;
                const l = localMap[def.id] || null;
                const scanRow = scanById.get(def.registryId) || null;
                const localCount = Number.isFinite(l?.localCount) ? l.localCount : null;
                const cloudCount = Number.isSafeInteger(c?.cloudCount) ? c.cloudCount : null;
                const isExact = Boolean(c?.isExactScope);
                const pct = isExact && localCount !== null
                  ? computeSyncPercent(localCount, cloudCount, true)
                  : null;
                const missing = isExact && localCount !== null && cloudCount !== null ? Math.max(0, cloudCount - localCount) : 0;
                const extra = isExact && localCount !== null && cloudCount !== null ? Math.max(0, localCount - cloudCount) : 0;
                const otherCachedDiff = (def.id === 'task_planner' && scanRow && localCount !== null && scanRow.rawCount > localCount)
                  ? (scanRow.rawCount - localCount)
                  : 0;
                const subText = def.id === 'checklists'
                  ? `${localCount !== null ? `${localCount} local slot${localCount === 1 ? '' : 's'}` : 'Not cached'}${l?.distinctTemplates ? ` (${l.distinctTemplates} tmpl)` : ''} • ${cloudCount !== null ? `${cloudCount} active templates` : '—'}`
                  : def.id === 'recruiter' && !isExact
                    ? `${localCount !== null ? `${localCount} cached` : 'Not cached'} • ${cloudCount !== null ? `${cloudCount} tenant total` : '—'}`
                    : `${localCount !== null ? localCount.toLocaleString('en-IN') : '—'} LocalDB / ${cloudCount !== null ? cloudCount.toLocaleString('en-IN') : '—'} Cloud${otherCachedDiff > 0 ? ` (+${otherCachedDiff} other)` : ''}`;

                cloudRows.push({
                  id: def.id,
                  registryId: def.registryId,
                  label: def.label,
                  localCount,
                  cloudCount,
                  percent: pct,
                  isExactScope: isExact,
                  missing,
                  extra,
                  pendingLocal: l?.pendingCount || 0,
                  lastSyncedAt: l?.lastSyncedAt || scanRow?.lastSyncedAt || null,
                  isChecking: isCheckingOpsSync,
                  isSyncing: false,
                  subText,
                  error: c?.error || null,
                  action: null
                });
              }

              const verifiedRows = cloudRows.filter((r) => r.isExactScope && r.percent !== null);
              const syncedCount = verifiedRows.filter((r) => r.percent === 100 && r.missing === 0 && r.extra === 0).length;
              const attentionRows = cloudRows.filter((r) => (r.isExactScope && r.percent !== null && (r.percent < 100 || r.missing > 0 || r.extra > 0)) || Boolean(r.error));
              const totalAttention = attentionRows.length + (combinedPending > 0 ? 1 : 0);
              const anyChecking = cloudIsChecking || isCheckingOpsSync || isScanningModules;
              const isRowCurrentlyResyncing = (row) => Boolean(resyncingModules[row.id]) || (row.id === 'leads' && cloudIsSyncing && !isNotesOnlyPhase);
              const outdatedRows = cloudRows.filter((r) => shouldResyncModule({ ...r, isSyncing: isRowCurrentlyResyncing(r) }));
              const anyResyncRunning = isGlobalResyncing || Object.values(resyncingModules).some(Boolean) || (cloudIsSyncing && !isNotesOnlyPhase);

              // Build unified 20-module list (authoritative counts from cloudRows when available)
              const cloudRowByRegistryId = new Map(
                cloudRows.map((r) => [r.registryId || r.id, r])
              );
              const unifiedModules = (allModulesScan?.modules || [])
                .filter((mod) => visibleRegistryIdSet.has(mod.id))
                .map((mod) => {
                  const matched = cloudRowByRegistryId.get(mod.id);
                  return { ...mod, cloudRow: matched || null };
                });
              const searchNorm = moduleSearch.trim().toLowerCase();
              const filteredModules = unifiedModules.filter((mod) => {
                if (moduleFilter === 'cloud' && mod.tier !== 'cloud' && mod.tier !== 'slots') return false;
                if (moduleFilter === 'cache' && mod.tier !== 'cache') return false;
                if (moduleFilter === 'pending' && !(mod.pendingCount > 0 || mod.cloudRow?.missing > 0 || mod.cloudRow?.extra > 0)) return false;
                if (searchNorm) {
                  return mod.label.toLowerCase().includes(searchNorm)
                    || mod.category.toLowerCase().includes(searchNorm)
                    || mod.dbName.toLowerCase().includes(searchNorm);
                }
                return true;
              });

              const separatePendingModules = (allModulesScan?.modules || []).filter((m) => visibleRegistryIdSet.has(m.id) && m.pendingCount > 0);
              const totalModulesCount = visibleRegistryEntries.length;
              const cloudTierCount = visibleRegistryEntries.filter((m) => m.tier === 'cloud' || m.tier === 'slots').length;
              const cacheTierCount = Math.max(0, totalModulesCount - cloudTierCount);

              const renderCloudRow = (row) => {
                const isPerfect = row.isExactScope && row.percent === 100 && row.missing === 0 && row.extra === 0;
                const rowIsResyncing = isRowCurrentlyResyncing(row);
                const rowNeedsResync = shouldResyncModule({ ...row, isSyncing: rowIsResyncing });
                const badgeClass = row.error
                  ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                  : (rowIsResyncing || row.isSyncing || (row.isChecking && row.percent === null))
                    ? 'bg-sky-500/15 text-sky-600 dark:text-sky-400'
                    : isPerfect
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : row.percent !== null
                        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        : 'bg-line text-muted';
                const badgeText = row.error
                  ? 'Error'
                  : (rowIsResyncing || row.isSyncing)
                    ? `Syncing${row.percent !== null ? ` ${row.percent}%` : '...'}`
                    : (row.isChecking && row.percent === null)
                      ? 'Checking...'
                      : !isOnline
                        ? (row.localCount !== null ? `${row.localCount.toLocaleString('en-IN')} local` : 'Offline')
                        : isPerfect
                          ? '100% Synced'
                          : row.percent !== null
                            ? `${row.percent}%${row.missing > 0 ? ` (+${row.missing})` : row.extra > 0 ? ` (${row.extra} extra)` : ''}`
                            : row.id === 'checklists'
                              ? 'Slots'
                              : row.cloudCount !== null
                                ? (row.isExactScope ? 'Local N/A' : 'Scoped')
                                : 'Not Checked';
                const barClass = (rowIsResyncing || row.isSyncing || row.isChecking)
                  ? 'bg-sky-500'
                  : isPerfect
                    ? 'bg-emerald-500'
                    : row.percent !== null && row.percent >= 80
                      ? 'bg-amber-500'
                      : 'bg-rose-500';
                const resyncBtnLabel = rowIsResyncing
                  ? 'Resyncing...'
                  : row.missing > 0
                    ? `Sync +${row.missing}`
                    : row.extra > 0
                      ? 'Reconcile'
                      : 'Resync';

                return (
                  <div
                    key={row.id}
                    className={`px-3 py-2.5 rounded-xl border border-solid ${
                      isPerfect
                        ? 'border-emerald-500/25 bg-emerald-500/5'
                        : row.percent !== null && row.percent < 100
                          ? 'border-amber-500/35 bg-amber-500/5'
                          : 'border-line bg-raised/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className={`w-2 h-2 rounded-full shrink-0 ${
                          row.error ? 'bg-rose-500' : isPerfect ? 'bg-emerald-500' : row.percent !== null ? 'bg-amber-500' : 'bg-muted/50'
                        }`} />
                        <span className="text-[12px] font-bold text-ink truncate">{row.label}</span>
                        {row.pendingLocal > 0 && (
                          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 shrink-0 tabular-nums">
                            +{row.pendingLocal} local
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {isOnline && (rowNeedsResync || rowIsResyncing) && (
                          <button
                            type="button"
                            onClick={() => handleResyncModule(row)}
                            disabled={rowIsResyncing || isGlobalResyncing}
                            className="crm-saas-btn-primary border-0 rounded-md px-2 py-0.5 text-[10px] font-bold cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed inline-flex items-center gap-1"
                            title={`Resync ${row.label} from Cloud`}
                          >
                            <RefreshCw className={`w-2.5 h-2.5 ${rowIsResyncing ? 'animate-spin' : ''}`} />
                            {resyncBtnLabel}
                          </button>
                        )}
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full tabular-nums ${badgeClass}`}>
                          {badgeText}
                        </span>
                      </div>
                    </div>

                    {row.percent !== null && (
                      <div className="w-full h-1.5 bg-line rounded-full overflow-hidden mb-1.5">
                        <div
                          className={`h-full rounded-full transition-[width] duration-300 ease-out ${barClass}`}
                          style={{ width: `${Math.max(row.percent, (rowIsResyncing || row.isSyncing) ? 4 : 0)}%` }}
                        />
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2 text-[10px] text-muted tabular-nums">
                      <span className="truncate">{row.subText}</span>
                      {row.lastSyncedAt && (
                        <span className="shrink-0">{formatSyncTimestamp(row.lastSyncedAt)}</span>
                      )}
                    </div>
                  </div>
                );
              };

              return (
                <>
                  {/* Unified Summary Strip */}
                  <div className="px-5 py-2.5 bg-raised/60 border-b border-solid border-line flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-3 flex-wrap text-[11px] tabular-nums">
                      <div>
                        <span className="text-muted">Verified: </span>
                        <strong className={verifiedRows.length > 0 && syncedCount === verifiedRows.length ? 'text-emerald-600 dark:text-emerald-400' : 'text-ink'}>
                          {verifiedRows.length > 0 ? `${syncedCount}/${verifiedRows.length}` : '—'}
                        </strong>
                      </div>
                      <div>
                        <span className="text-muted">Attention: </span>
                        <strong className={totalAttention > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}>
                          {totalAttention}
                        </strong>
                      </div>
                      <div>
                        <span className="text-muted">Pending: </span>
                        <strong className={combinedPending > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-ink'}>
                          {combinedPending}
                        </strong>
                      </div>
                      {storageSizeText && (
                        <div>
                          <span className="text-muted">Cache: </span>
                          <strong className="text-ink">{storageSizeText}</strong>
                        </div>
                      )}
                    </div>
                    {isOnline && (
                      <button
                        type="button"
                        onClick={async () => {
                          // Run sequentially so browsers never stall under 20+ simultaneous IndexedDB opens.
                          await handleCheckSyncNow();
                          await runOperationalSyncCheck();
                          await runAllModulesScan();
                        }}
                        disabled={anyChecking}
                        className="bg-surface hover:bg-raised border border-solid border-line text-ink rounded-md px-2.5 py-1 text-[11px] font-semibold cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed inline-flex items-center gap-1 shrink-0 transition-colors"
                      >
                        <RefreshCw className={`w-3 h-3 ${anyChecking ? 'animate-spin' : ''}`} />
                        Check All
                      </button>
                    )}
                  </div>

                  {/* Clean 3-Tab Switcher */}
                  <div className="px-5 pt-2.5 border-b border-solid border-line flex items-center gap-1 bg-surface">
                    {[
                      { id: 'status', label: 'Sync Status', badge: attentionRows.length > 0 ? attentionRows.length : null, badgeTone: 'amber' },
                      { id: 'modules', label: `All Modules (${totalModulesCount})`, badge: null },
                      { id: 'queue', label: `Queue (${combinedPending})`, badge: combinedPending > 0 ? combinedPending : null, badgeTone: 'amber' }
                    ].map((tab) => {
                      const active = activeModalTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setActiveModalTab(tab.id)}
                          className={`px-3 py-2 text-xs font-bold border-0 border-b-2 border-solid cursor-pointer bg-transparent inline-flex items-center gap-1.5 transition-colors ${
                            active
                              ? 'border-accent text-accent'
                              : 'border-transparent text-muted hover:text-ink'
                          }`}
                        >
                          <span>{tab.label}</span>
                          {tab.badge !== null && (
                            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 tabular-nums">
                              {tab.badge}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {/* Modal Body */}
                  <div className="p-4 sm:p-5 max-h-[60vh] overflow-y-auto">
                    {activeModalTab === 'status' && (
                      <div className="flex flex-col gap-3">
                        {/* Slim Daily Offline Quota Bar */}
                        <div className={`px-3 py-2.5 rounded-xl border border-solid ${
                          offlineUsage.isExceeded
                            ? 'bg-rose-500/10 border-rose-500/40'
                            : 'bg-accent/5 border-accent/20'
                        }`}>
                          <div className="flex items-center justify-between text-[11px] mb-1.5 tabular-nums">
                            <span className={`font-bold inline-flex items-center gap-1.5 ${offlineUsage.isExceeded ? 'text-rose-600 dark:text-rose-400' : 'text-ink'}`}>
                              {offlineUsage.isExceeded ? <ShieldAlert className="w-3.5 h-3.5 text-rose-500" /> : <Zap className="w-3.5 h-3.5 text-accent" />}
                              Daily Offline Quota ({offlineUsage.dailyCapHours || 5}h Max)
                            </span>
                            <span className={`font-bold ${offlineUsage.isExceeded ? 'text-rose-600 dark:text-rose-400' : 'text-accent'}`}>
                              {offlineUsage.formattedUsed} / {offlineUsage.formattedMax || `${offlineUsage.dailyCapHours || 5}h 0m`}
                            </span>
                          </div>
                          <div className="w-full h-1.5 bg-line rounded-full overflow-hidden mb-1">
                            <div
                              className={`h-full rounded-full transition-[width] duration-300 ease-out ${
                                offlineUsage.isExceeded ? 'bg-rose-500' : offlineUsage.percentUsed > 80 ? 'bg-amber-500' : 'bg-accent'
                              }`}
                              style={{ width: `${offlineUsage.percentUsed}%` }}
                            />
                          </div>
                          <div className="flex items-center justify-between text-[10px] text-muted tabular-nums">
                            <span>{offlineUsage.isExceeded ? 'Quota exhausted' : `Remaining today: ${offlineUsage.formattedRemaining}`}</span>
                            <span>Resets daily at 00:00</span>
                          </div>
                          {offlineUsage.isExceeded && (
                            <div className="mt-2 px-2.5 py-1.5 bg-rose-500/15 border border-solid border-rose-500/30 rounded-md text-[11px] text-rose-700 dark:text-rose-300 leading-snug">
                              ⚠️ <strong>Internet Connection Required</strong>: Aapka {offlineUsage.dailyCapHours || 5} ghante ka offline work quota pura ho chuka hai.
                            </div>
                          )}
                        </div>

                        {/* Needs Attention Auto-Highlight */}
                        {attentionRows.length > 0 && (
                          <div className="px-3 py-2 rounded-xl border border-solid border-amber-500/35 bg-amber-500/10 text-[11px] text-amber-800 dark:text-amber-200 flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5">
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                              <strong>Needs Attention:</strong> {attentionRows.map((r) => `${r.label}${r.missing > 0 ? ` (+${r.missing})` : r.extra > 0 ? ` (${r.extra} extra)` : ''}`).join(', ')}
                            </span>
                          </div>
                        )}

                        {opsSyncError && isOnline && (
                          <div className="text-[11px] text-rose-600 dark:text-rose-400 bg-rose-500/10 border border-solid border-rose-500/25 rounded-lg px-3 py-1.5">
                            {opsSyncError}
                          </div>
                        )}

                        {/* Independent Cloud-Verified Module Rows (Zero Merging, Zero Duplication) */}
                        <div className="flex flex-col gap-2">
                          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wide text-muted px-0.5">
                            <span>Cloud Sync Status (1 Row Per Module)</span>
                            <span>{opsSyncData?.checkedAt ? `Checked ${formatSyncTimestamp(opsSyncData.checkedAt)}` : ''}</span>
                          </div>
                          {cloudRows.map(renderCloudRow)}
                        </div>

                        <button
                          type="button"
                          onClick={() => setActiveModalTab('modules')}
                          className="w-full py-2 px-3 rounded-lg border border-dashed border-line-strong bg-transparent hover:bg-raised text-[11px] font-semibold text-muted hover:text-ink cursor-pointer inline-flex items-center justify-center gap-1.5 transition-colors"
                        >
                          <HardDrive className="w-3.5 h-3.5" />
                          View all {totalModulesCount} independent module caches
                        </button>
                      </div>
                    )}

                    {activeModalTab === 'modules' && (
                      <div className="flex flex-col gap-2.5">
                        {/* Search + Filter Bar */}
                        <div className="flex items-center gap-2">
                          <div className="relative flex-1 min-w-0">
                            <Search className="w-3.5 h-3.5 text-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                              type="text"
                              value={moduleSearch}
                              onChange={(e) => setModuleSearch(e.target.value)}
                              placeholder="Search module..."
                              className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-solid border-line bg-raised/60 text-ink text-xs outline-none focus:border-accent"
                            />
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 flex-wrap">
                          {[
                            { id: 'all', label: `All (${totalModulesCount})` },
                            { id: 'cloud', label: `Cloud % (${cloudTierCount})` },
                            { id: 'cache', label: `Cache (${cacheTierCount})` },
                            { id: 'pending', label: 'Pending' }
                          ].map((chip) => (
                            <button
                              key={chip.id}
                              type="button"
                              onClick={() => setModuleFilter(chip.id)}
                              className={`px-2.5 py-1 rounded-full text-[10px] font-bold border border-solid cursor-pointer transition-colors ${
                                moduleFilter === chip.id
                                  ? 'bg-accent text-white border-accent'
                                  : 'bg-raised border-line text-muted hover:text-ink'
                              }`}
                            >
                              {chip.label}
                            </button>
                          ))}
                        </div>

                        {allModulesScan && !allModulesScan.supported && (
                          <div className="text-[10px] text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-solid border-amber-500/30 rounded-md px-2.5 py-1.5">
                            This browser does not support safe non-creating database listing (<code>indexedDB.databases()</code>).
                          </div>
                        )}

                        <div className="flex flex-col gap-1.5">
                          {isScanningModules && unifiedModules.length === 0 ? (
                            <div className="p-4 text-center text-xs text-muted bg-raised/40 border border-solid border-line rounded-lg flex items-center justify-center gap-2">
                              <RefreshCw className="w-3.5 h-3.5 animate-spin text-accent" />
                              Loading permitted module caches...
                            </div>
                          ) : filteredModules.length === 0 ? (
                            <div className="p-4 text-center text-xs text-muted bg-raised/40 border border-solid border-line rounded-lg">
                              No modules match this filter.
                            </div>
                          ) : (
                            filteredModules.map((mod) => {
                              const cr = mod.cloudRow;
                              const isCloudExact = Boolean(cr?.isExactScope && cr?.percent !== null);
                              const isCloudPerfect = isCloudExact && cr.percent === 100 && cr.missing === 0 && cr.extra === 0;
                              const dotClass = (mod.pendingCount > 0 || (isCloudExact && !isCloudPerfect))
                                ? 'bg-amber-500'
                                : (isCloudPerfect || mod.status === 'active')
                                  ? 'bg-emerald-500'
                                  : mod.status === 'error'
                                    ? 'bg-rose-500'
                                    : 'bg-muted/40';
                              const tierLabel = mod.tier === 'cloud' ? 'Cloud %' : mod.tier === 'slots' ? 'Slots' : 'Cache';
                              const tierClass = mod.tier === 'cloud'
                                ? 'bg-sky-500/12 text-sky-600 dark:text-sky-400'
                                : mod.tier === 'slots'
                                  ? 'bg-violet-500/12 text-violet-600 dark:text-violet-400'
                                  : 'bg-line/80 text-muted';
                              const primaryValue = isCloudExact
                                ? `${cr.percent}%`
                                : mod.status === 'not_cached'
                                  ? 'Not cached'
                                  : mod.status === 'unknown'
                                    ? 'Unavailable'
                                    : mod.status === 'error'
                                      ? 'Error'
                                      : formatModuleCountLabel(mod, mod.count);
                              const subLine = cr
                                ? cr.subText
                                : mod.lastSyncedAt
                                  ? `Synced: ${formatSyncTimestamp(mod.lastSyncedAt)}`
                                  : mod.note;

                              return (
                                <div
                                  key={mod.id}
                                  title={`DB: ${mod.dbName} • Category: ${mod.category}`}
                                  className="px-3 py-2 rounded-lg border border-solid border-line/70 bg-raised/40 flex items-center justify-between gap-2 text-[11px]"
                                >
                                  <div className="flex items-center gap-2 min-w-0 flex-1">
                                    <span className={`w-2 h-2 rounded-full shrink-0 ${dotClass}`} />
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center gap-1.5 min-w-0">
                                        <span className="font-semibold text-ink truncate">{mod.label}</span>
                                        <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded shrink-0 ${tierClass}`}>
                                          {tierLabel}
                                        </span>
                                      </div>
                                      <div className="text-[10px] text-muted truncate tabular-nums">
                                        {subLine}
                                      </div>
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0 tabular-nums">
                                    {mod.pendingCount > 0 && (
                                      <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300">
                                        {mod.pendingCount} pending
                                      </span>
                                    )}
                                    {isOnline && cr && (shouldResyncModule({ ...cr, isSyncing: isRowCurrentlyResyncing(cr) }) || isRowCurrentlyResyncing(cr)) && (
                                      <button
                                        type="button"
                                        onClick={() => handleResyncModule(cr)}
                                        disabled={isRowCurrentlyResyncing(cr) || isGlobalResyncing}
                                        className="bg-sky-500/15 hover:bg-sky-500/25 border border-solid border-sky-500/35 text-sky-600 dark:text-sky-400 rounded px-1.5 py-0.5 text-[9px] font-bold cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed inline-flex items-center gap-1"
                                        title={`Resync ${cr.label} from Cloud`}
                                      >
                                        <RefreshCw className={`w-2 h-2 ${isRowCurrentlyResyncing(cr) ? 'animate-spin' : ''}`} />
                                        {isRowCurrentlyResyncing(cr) ? '...' : 'Resync'}
                                      </button>
                                    )}
                                    <span className={`text-[10px] font-bold ${
                                      isCloudPerfect || (!cr && mod.status === 'active')
                                        ? 'text-emerald-700 dark:text-emerald-300'
                                        : (isCloudExact && !isCloudPerfect) || mod.pendingCount > 0
                                          ? 'text-amber-700 dark:text-amber-300'
                                          : 'text-muted'
                                    }`}>
                                      {primaryValue}
                                    </span>
                                  </div>
                                </div>
                              );
                            })
                          )}
                        </div>
                      </div>
                    )}

                    {activeModalTab === 'queue' && (
                      <div>
                        {/* Separate Local Draft / Pending Save Stores Notice */}
                        {separatePendingModules.length > 0 && (
                          <div className="mb-3 px-3 py-2.5 rounded-xl border border-solid border-amber-500/35 bg-amber-500/10 text-[11px]">
                            <div className="font-bold text-amber-800 dark:text-amber-200 mb-1">
                              Separate Module Drafts / Pending Saves ({extraPendingTotal})
                            </div>
                            <div className="flex flex-col gap-0.5 text-amber-700 dark:text-amber-300 tabular-nums">
                              {separatePendingModules.map((m) => (
                                <span key={m.id}>• {m.label}: {m.pendingCount} unsynced ({m.note})</span>
                              ))}
                            </div>
                          </div>
                        )}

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
                        onClick={() => handleGlobalResync(outdatedRows)}
                        disabled={!isOnline || anyResyncRunning || outdatedRows.length === 0}
                        className={`rounded-md px-2.5 py-0.5 text-[11px] font-semibold border border-solid inline-flex items-center gap-1 transition-colors ${
                          anyResyncRunning
                            ? 'bg-sky-500/15 border-sky-500/35 text-sky-600 dark:text-sky-400 cursor-not-allowed opacity-80'
                            : outdatedRows.length > 0 && isOnline
                              ? 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/40 text-amber-700 dark:text-amber-300 cursor-pointer'
                              : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300 cursor-not-allowed opacity-85'
                        }`}
                        title={
                          !isOnline
                            ? 'Connect to internet to resync from Cloud'
                            : outdatedRows.length > 0
                              ? `Resync only outdated modules: ${outdatedRows.map((r) => r.label).join(', ')} (already synced modules skipped)`
                              : 'All modules are already 100% synced with Cloud'
                        }
                      >
                        {outdatedRows.length === 0 && !anyResyncRunning ? (
                          <CheckCircle2 className="w-[11px] h-[11px]" />
                        ) : (
                          <RefreshCw className={`w-[11px] h-[11px] ${anyResyncRunning ? 'animate-spin' : ''}`} />
                        )}
                        {anyResyncRunning
                          ? 'Resyncing...'
                          : outdatedRows.length > 0
                            ? `Resync Outdated (${outdatedRows.length})`
                            : 'All Synced'}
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
                </>
              );
            })()}
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
