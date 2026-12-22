'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ShieldCheck, Settings, RefreshCw, X, CheckCircle2, AlertCircle } from 'lucide-react';
import { PERMISSION_DESCRIPTORS, resolveModulePermissionConfig } from '@/config/modulePermissionsConfig';
import {
  checkModulePermissions,
  getNativeFieldTrackerPlugin,
  openNativeAppPermissionSettings,
  requestModulePermissions
} from '@/utils/devicePermissionsBridge';

const DISMISS_STORAGE_PREFIX = 'spc_perm_prompt_dismissed_';
const DISMISS_COOLDOWN_MS = 24 * 60 * 60 * 1000; // 24 hours cooldown for optional prompts

function wasRecentlyDismissed(key) {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.localStorage?.getItem(`${DISMISS_STORAGE_PREFIX}${key}`);
    if (!raw) return false;
    const ts = Number(raw);
    return Number.isFinite(ts) && Date.now() - ts < DISMISS_COOLDOWN_MS;
  } catch {
    return false;
  }
}

function markDismissed(key) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage?.setItem(`${DISMISS_STORAGE_PREFIX}${key}`, String(Date.now()));
  } catch {
    // Ignore storage errors
  }
}

/**
 * Universal On-Demand Permission Modal Prompt
 *
 * Modes:
 * 1) Automatic per-module guard: pass `activeModule` (mounted once in CRMContainer).
 * 2) Imperative / custom trigger: any future module can dispatch:
 *    window.dispatchEvent(new CustomEvent('spc_request_module_permissions', {
 *      detail: { moduleId: 'my_new_module', title: '...', subtitle: '...', permissions: ['camera'], mandatory: false, onComplete: (res) => {} }
 *    }))
 */
export default function ModulePermissionPromptModal({ activeModule = null, trackingPolicy = 'PUNCH_ONLY' }) {
  const [promptConfig, setPromptConfig] = useState(null);
  const [statusResult, setStatusResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState('');
  const callbackRef = useRef(null);
  const checkSeqRef = useRef(0);

  const evaluateAndShow = useCallback(async (config, { ignoreCooldown = false, onComplete = null } = {}) => {
    if (!config || !Array.isArray(config.permissions) || config.permissions.length === 0) {
      setPromptConfig(null);
      if (typeof onComplete === 'function') onComplete({ allGranted: true, statuses: {} });
      return;
    }

    const isNative = Boolean(getNativeFieldTrackerPlugin());
    if (config.nativeAppOnly && !isNative) {
      setPromptConfig(null);
      if (typeof onComplete === 'function') onComplete({ allGranted: true, skippedNonNative: true });
      return;
    }

    // Avoid overlapping with GlobalMobileTelemetryTracker's mandatory LIVE_TRACKING modal on Field Force
    const permissionsToCheck = [...config.permissions];
    if (
      config.moduleId === 'field_force' &&
      trackingPolicy === 'LIVE_TRACKING' &&
      !permissionsToCheck.includes('background_location')
    ) {
      // background_location is already handled by GlobalMobileTelemetryTracker for LIVE_TRACKING
    }

    if (!config.mandatory && !ignoreCooldown && wasRecentlyDismissed(config.moduleId || permissionsToCheck.join('_'))) {
      if (typeof onComplete === 'function') onComplete({ allGranted: false, skippedCooldown: true });
      return;
    }

    const seq = ++checkSeqRef.current;
    try {
      const checkRes = await checkModulePermissions(permissionsToCheck);
      if (seq !== checkSeqRef.current) return;

      if (checkRes.allGranted) {
        setPromptConfig(null);
        setStatusResult(null);
        setFeedbackMsg('');
        if (typeof onComplete === 'function') onComplete(checkRes);
        return;
      }

      callbackRef.current = onComplete;
      setStatusResult(checkRes);
      setFeedbackMsg('');
      setPromptConfig({
        ...config,
        permissions: permissionsToCheck
      });
    } catch {
      // Non-blocking fail-safe
    }
  }, [trackingPolicy]);

  // Automatic check when user navigates to a configured module
  useEffect(() => {
    const cfg = resolveModulePermissionConfig(activeModule);
    if (!cfg) {
      setPromptConfig(null);
      return;
    }
    const timer = setTimeout(() => {
      void evaluateAndShow(cfg, { ignoreCooldown: false });
    }, 350);
    return () => clearTimeout(timer);
  }, [activeModule, evaluateAndShow]);

  // Imperative event listener so ANY future web module can request permissions via modal on demand
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleCustomRequest = (ev) => {
      const detail = ev?.detail;
      if (!detail || !Array.isArray(detail.permissions) || detail.permissions.length === 0) return;
      void evaluateAndShow(
        {
          moduleId: detail.moduleId || `custom_${detail.permissions.join('_')}`,
          title: detail.title || 'App Permission Zaroori Hai',
          subtitle: detail.subtitle || 'Is feature ko chalane ke liye neeche di gayi permissions allow karein.',
          permissions: detail.permissions,
          mandatory: Boolean(detail.mandatory),
          nativeAppOnly: Boolean(detail.nativeAppOnly)
        },
        {
          ignoreCooldown: detail.ignoreCooldown !== false,
          onComplete: typeof detail.onComplete === 'function' ? detail.onComplete : null
        }
      );
    };
    window.addEventListener('spc_request_module_permissions', handleCustomRequest);
    return () => window.removeEventListener('spc_request_module_permissions', handleCustomRequest);
  }, [evaluateAndShow]);

  // Re-verify automatically when user returns from Android App Settings
  useEffect(() => {
    if (!promptConfig) return;
    const onFocusResume = async () => {
      if (document.visibilityState === 'hidden') return;
      const checkRes = await checkModulePermissions(promptConfig.permissions);
      setStatusResult(checkRes);
      if (checkRes.allGranted) {
        const cb = callbackRef.current;
        callbackRef.current = null;
        setPromptConfig(null);
        setFeedbackMsg('');
        if (typeof cb === 'function') cb(checkRes);
      }
    };
    window.addEventListener('focus', onFocusResume);
    document.addEventListener('visibilitychange', onFocusResume);
    return () => {
      window.removeEventListener('focus', onFocusResume);
      document.removeEventListener('visibilitychange', onFocusResume);
    };
  }, [promptConfig]);

  if (!promptConfig || !statusResult) return null;

  const missingKeys = statusResult.missingKeys || [];
  const needsSettings = Boolean(statusResult.requiresAppSettings);
  const isNative = Boolean(getNativeFieldTrackerPlugin());

  const handleAllowNow = async () => {
    if (busy) return;
    setBusy(true);
    setFeedbackMsg('');
    try {
      const res = await requestModulePermissions(missingKeys);
      setStatusResult(res);
      if (res.allGranted) {
        const cb = callbackRef.current;
        callbackRef.current = null;
        setPromptConfig(null);
        if (typeof cb === 'function') cb(res);
        return;
      }
      if (res.requiresAppSettings) {
        setFeedbackMsg('Phone ne permission block kar rakhi hai — "Open App Settings" par tap karke Allow karein.');
      } else {
        setFeedbackMsg('Kuch permissions abhi pending hain. Dobara Allow par tap karein.');
      }
    } catch {
      setFeedbackMsg('Permission request complete nahi ho saki. Kripya App Settings se allow karein.');
    } finally {
      setBusy(false);
    }
  };

  const handleOpenSettings = async () => {
    const opened = await openNativeAppPermissionSettings();
    if (!opened) {
      setFeedbackMsg('Phone Settings ➔ Apps ➔ SPC Workspace ➔ Permissions me jakar Allow karein.');
    }
  };

  const handleVerify = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await checkModulePermissions(promptConfig.permissions);
      setStatusResult(res);
      if (res.allGranted) {
        const cb = callbackRef.current;
        callbackRef.current = null;
        setPromptConfig(null);
        setFeedbackMsg('');
        if (typeof cb === 'function') cb(res);
      } else {
        setFeedbackMsg('Abhi sabhi permissions allow nahi hui hain.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDismiss = () => {
    if (promptConfig.mandatory) return;
    markDismissed(promptConfig.moduleId || promptConfig.permissions.join('_'));
    const cb = callbackRef.current;
    callbackRef.current = null;
    setPromptConfig(null);
    setFeedbackMsg('');
    if (typeof cb === 'function') cb({ allGranted: false, dismissed: true, statuses: statusResult?.statuses || {} });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="crm-saas-modal-backdrop z-[999995] bg-slate-950/75 backdrop-blur-md font-sans"
    >
      <div className="crm-saas-modal relative max-h-[90vh] w-full max-w-[420px] overflow-y-auto rounded-[18px] p-5 sm:p-6 shadow-2xl">
        {!promptConfig.mandatory && (
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Close permission modal"
            className="absolute top-3 right-3 flex h-[30px] w-[30px] items-center justify-center rounded-full border-0 bg-raised text-muted transition-colors hover:bg-line hover:text-ink cursor-pointer"
          >
            <X size={16} />
          </button>
        )}

        <div className="mb-3 flex items-center gap-3 pr-7">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-solid border-blue-500/25 bg-blue-500/15 text-blue-500">
            <ShieldCheck size={24} />
          </div>
          <div className="min-w-0">
            <h3 className="m-0 text-[1.05rem] font-extrabold leading-snug text-ink">
              {promptConfig.title}
            </h3>
            <p className="m-0 mt-0.5 text-[0.78rem] leading-snug text-muted">
              {promptConfig.subtitle}
            </p>
          </div>
        </div>

        <div className="my-4 flex flex-col gap-2">
          {promptConfig.permissions.map((key) => {
            const desc = PERMISSION_DESCRIPTORS[key] || { key, label: key, icon: '🔐', shortDesc: 'Module feature activation ke liye' };
            const st = statusResult.statuses?.[key];
            const granted = st?.granted === true;
            return (
              <div
                key={key}
                className={`flex items-center justify-between gap-2.5 rounded-[10px] border border-solid px-3 py-2.5 transition-colors ${
                  granted
                    ? 'border-emerald-500/30 bg-emerald-500/10'
                    : 'border-line bg-raised'
                }`}
              >
                <div className="flex min-w-0 items-start gap-2.5">
                  <span className="shrink-0 text-[1.1rem] leading-tight">{desc.icon}</span>
                  <div className="min-w-0">
                    <div className="text-[0.84rem] font-bold text-ink">{desc.label}</div>
                    <div className="text-[0.73rem] leading-snug text-muted">{desc.shortDesc}</div>
                  </div>
                </div>
                {granted ? (
                  <CheckCircle2 size={18} className="shrink-0 text-emerald-500" />
                ) : (
                  <span
                    className={`shrink-0 rounded-full border border-solid px-2 py-0.5 text-[0.68rem] font-bold ${
                      st?.state === 'permanently_denied'
                        ? 'border-rose-500/30 bg-rose-500/15 text-rose-500'
                        : 'border-amber-500/30 bg-amber-500/15 text-amber-500'
                    }`}
                  >
                    {st?.state === 'permanently_denied' ? 'Blocked' : 'Needed'}
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {feedbackMsg && (
          <div className="mb-3.5 flex items-center gap-1.5 rounded-lg border border-solid border-amber-500/35 bg-amber-500/12 px-2.5 py-2 text-[0.76rem] font-semibold text-amber-600">
            <AlertCircle size={15} className="shrink-0" />
            <span>{feedbackMsg}</span>
          </div>
        )}

        <div className="flex flex-col gap-2">
          {!needsSettings ? (
            <button
              type="button"
              disabled={busy}
              onClick={handleAllowNow}
              className={`crm-saas-btn-primary border-0 flex w-full items-center justify-center gap-2 rounded-[10px] px-4 py-2.5 text-[0.9rem] font-bold ${
                busy ? 'cursor-wait opacity-65' : 'cursor-pointer'
              }`}
            >
              <ShieldCheck size={17} />
              {busy ? 'Requesting Permission...' : 'Allow Permission'}
            </button>
          ) : (
            <>
              {isNative && (
                <button
                  type="button"
                  onClick={handleOpenSettings}
                  className="crm-saas-btn-primary border-0 flex w-full items-center justify-center gap-2 rounded-[10px] px-4 py-2.5 text-[0.9rem] font-bold cursor-pointer"
                >
                  <Settings size={17} /> Open App Settings &amp; Allow
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={handleVerify}
                className="crm-saas-btn-secondary border border-solid flex w-full items-center justify-center gap-1.5 rounded-[10px] px-3.5 py-2.5 text-[0.84rem] font-bold cursor-pointer disabled:opacity-60"
              >
                <RefreshCw size={14} /> Check Again
              </button>
            </>
          )}

          {!promptConfig.mandatory && (
            <button
              type="button"
              onClick={handleDismiss}
              className="w-full rounded-[10px] border-0 bg-transparent px-3 py-2 text-[0.8rem] font-semibold text-muted transition-colors hover:bg-raised hover:text-ink cursor-pointer"
            >
              Abhi Nahi (Skip for now)
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
