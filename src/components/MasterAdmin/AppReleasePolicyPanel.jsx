'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Smartphone,
  Monitor,
  Laptop,
  Save,
  RefreshCw,
  ExternalLink,
  AlertTriangle,
  CheckCircle2,
  SlidersHorizontal,
  ShieldAlert,
} from 'lucide-react';
import { getAllAppReleasePolicies, updateAppReleasePolicy } from '@/app/actions/liveTracking';
import {
  PLATFORM_RELEASE_DEFAULTS,
  DEFAULT_ANDROID_RELEASE_POLICY,
} from '@/config/appReleaseConfig';

const PLATFORMS = [
  {
    id: 'android',
    label: 'Android APK',
    icon: Smartphone,
    codeLabel: 'Latest Version Code (Integer)',
    urlLabel: 'APK Download URL / Endpoint',
    versionLabel: 'Latest Version Label',
    defaultUrl: '/api/public/android-apk',
  },
  {
    id: 'windows',
    label: 'Windows Desktop',
    icon: Monitor,
    codeLabel: 'Latest Build Code (Integer)',
    urlLabel: 'Installer (.exe) Download URL',
    versionLabel: 'Latest Version Label',
    defaultUrl: '/api/public/desktop-installer',
  },
  {
    id: 'ios',
    label: 'Apple iOS',
    icon: Laptop,
    codeLabel: 'Latest Build Code (Integer)',
    urlLabel: 'iOS IPA / TestFlight / Store URL',
    versionLabel: 'Latest Version Label',
    defaultUrl: '/api/public/ios-ipa',
  },
];

function formatUpdatedAt(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return String(value);
  try {
    return (
      new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      }).format(d) + ' IST'
    );
  } catch {
    return d.toISOString();
  }
}

export default function AppReleasePolicyPanel() {
  const [allPolicies, setAllPolicies] = useState({});
  const [activePlatform, setActivePlatform] = useState('android');
  const [form, setForm] = useState({
    latest_version_code: 1,
    latest_version_name: '',
    min_supported_version_code: 1,
    download_url: '',
    release_notes: '',
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState(null);

  const hydrateForm = useCallback((policiesMap, platformId) => {
    const existing =
      policiesMap?.[platformId] ||
      PLATFORM_RELEASE_DEFAULTS?.[platformId] ||
      DEFAULT_ANDROID_RELEASE_POLICY;
    setForm({
      latest_version_code: Number(existing?.latest_version_code) || 1,
      latest_version_name: existing?.latest_version_name || '',
      min_supported_version_code: Number(existing?.min_supported_version_code) || 1,
      download_url: existing?.download_url || '',
      release_notes: existing?.release_notes || '',
    });
  }, []);

  const loadPolicies = useCallback(async () => {
    setLoading(true);
    setNotice(null);
    try {
      const res = await getAllAppReleasePolicies();
      if (res?.success && res?.policies) {
        setAllPolicies(res.policies);
        hydrateForm(res.policies, activePlatform);
      } else {
        const fallbackMap = PLATFORM_RELEASE_DEFAULTS || { android: DEFAULT_ANDROID_RELEASE_POLICY };
        setAllPolicies(fallbackMap);
        hydrateForm(fallbackMap, activePlatform);
        if (res?.error) setNotice({ tone: 'error', text: res.error });
      }
    } catch (err) {
      setNotice({ tone: 'error', text: err?.message || 'Could not load app release policies.' });
    } finally {
      setLoading(false);
    }
  }, [activePlatform, hydrateForm]);

  useEffect(() => {
    loadPolicies();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handlePlatformChange = (platformId) => {
    setActivePlatform(platformId);
    hydrateForm(allPolicies, platformId);
    setNotice(null);
  };

  const currentMeta = PLATFORMS.find((p) => p.id === activePlatform) || PLATFORMS[0];
  const savedPolicy = allPolicies?.[activePlatform] || PLATFORM_RELEASE_DEFAULTS?.[activePlatform] || {};
  const raisingMinSupported =
    Number(form.min_supported_version_code) > Number(savedPolicy?.min_supported_version_code || 0);

  const handleSave = async (e) => {
    e.preventDefault();
    const latestCode = parseInt(form.latest_version_code, 10);
    const minCode = parseInt(form.min_supported_version_code, 10);
    const versionName = String(form.latest_version_name || '').trim();
    const downloadUrl = String(form.download_url || '').trim();

    if (!Number.isInteger(latestCode) || latestCode < 1) {
      setNotice({ tone: 'error', text: 'Latest version code must be a positive integer.' });
      return;
    }
    if (!Number.isInteger(minCode) || minCode < 1) {
      setNotice({ tone: 'error', text: 'Minimum supported version code must be a positive integer.' });
      return;
    }
    if (minCode > latestCode) {
      setNotice({
        tone: 'error',
        text: 'Minimum supported version code cannot be greater than Latest version code.',
      });
      return;
    }
    if (!versionName) {
      setNotice({ tone: 'error', text: 'Latest version label is required.' });
      return;
    }
    if (!downloadUrl) {
      setNotice({ tone: 'error', text: 'Download URL is required.' });
      return;
    }

    setSaving(true);
    setNotice(null);
    try {
      const res = await updateAppReleasePolicy({
        platform: activePlatform,
        latest_version_code: latestCode,
        latest_version_name: versionName,
        min_supported_version_code: minCode,
        download_url: downloadUrl,
        release_notes: String(form.release_notes || '').trim(),
      });
      if (res?.success && res?.policy) {
        setAllPolicies((prev) => ({ ...prev, [activePlatform]: res.policy }));
        hydrateForm({ ...allPolicies, [activePlatform]: res.policy }, activePlatform);
        setNotice({
          tone: 'success',
          text: `${currentMeta.label} policy saved (${res.policy.latest_version_name} • code ${res.policy.latest_version_code} • min ${res.policy.min_supported_version_code}).`,
        });
      } else {
        setNotice({ tone: 'error', text: res?.error || 'Could not update release policy.' });
      }
    } catch (err) {
      setNotice({ tone: 'error', text: err?.message || 'Failed to save policy.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="w-full min-w-0 flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="m-0 flex items-center gap-2 text-lg font-bold text-ink">
            <SlidersHorizontal size={20} className="text-accent shrink-0" />
            App Releases &amp; Force-Update Policy
          </h2>
          <p className="mt-1 mb-0 text-sm text-muted">
            Central Master Admin governance for Android APK, Windows Desktop EXE, and Apple iOS version prompts.
          </p>
        </div>
        <button
          type="button"
          onClick={loadPolicies}
          disabled={loading}
          className="crm-saas-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold cursor-pointer disabled:opacity-60"
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          Refresh
        </button>
      </div>

      {/* Platform Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {PLATFORMS.map((p) => {
          const Icon = p.icon;
          const pol = allPolicies?.[p.id] || PLATFORM_RELEASE_DEFAULTS?.[p.id] || {};
          const selected = activePlatform === p.id;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => handlePlatformChange(p.id)}
              className={`text-left rounded-2xl border border-solid p-4 cursor-pointer transition-all ${
                selected
                  ? 'border-accent bg-accent/[0.07] ring-1 ring-accent/30 shadow-sm'
                  : 'border-line bg-surface hover:bg-raised'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`w-9 h-9 rounded-xl inline-flex items-center justify-center shrink-0 ${
                      selected ? 'bg-accent text-white' : 'bg-raised text-ink'
                    }`}
                  >
                    <Icon size={18} />
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-ink truncate">{p.label}</div>
                    <div className="text-[11px] text-muted truncate">
                      {pol.latest_version_name || 'Not configured'}
                    </div>
                  </div>
                </div>
                <span className="rounded-full bg-raised border border-solid border-line px-2 py-0.5 text-[10px] font-bold text-ink tabular-nums shrink-0">
                  Code {pol.latest_version_code ?? '—'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="rounded-lg bg-amber-500/10 text-amber-700 dark:text-amber-300 px-2 py-0.5 font-semibold tabular-nums">
                  Min Force: {pol.min_supported_version_code ?? '—'}
                </span>
                <span className="text-muted truncate">
                  Updated: {formatUpdatedAt(pol.updated_at)}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Editor Card */}
      <form onSubmit={handleSave} className="crm-saas-card p-4 sm:p-6 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-0 border-b border-solid border-line pb-3">
          <div className="flex items-center gap-2">
            {React.createElement(currentMeta.icon, { size: 18, className: 'text-accent' })}
            <h3 className="m-0 text-base font-bold text-ink">
              Edit {currentMeta.label} Policy
            </h3>
          </div>
          {savedPolicy?.download_url && (
            <a
              href={savedPolicy.download_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline"
            >
              Open Download URL <ExternalLink size={12} />
            </a>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="grid gap-1.5 text-xs font-semibold text-ink">
            {currentMeta.codeLabel}
            <input
              type="number"
              min={1}
              value={form.latest_version_code}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  latest_version_code: e.target.value === '' ? '' : parseInt(e.target.value, 10) || 1,
                }))
              }
              className="crm-saas-input px-3 py-2 text-sm tabular-nums"
              required
            />
          </label>
          <label className="grid gap-1.5 text-xs font-semibold text-ink">
            {currentMeta.versionLabel}
            <input
              type="text"
              value={form.latest_version_name}
              onChange={(e) => setForm((prev) => ({ ...prev, latest_version_name: e.target.value }))}
              placeholder="e.g. v13.3 (2.5.1953)"
              className="crm-saas-input px-3 py-2 text-sm"
              required
            />
          </label>
          <label className="grid gap-1.5 text-xs font-semibold text-ink">
            Min Supported Version Code (Forces Upgrade)
            <input
              type="number"
              min={1}
              value={form.min_supported_version_code}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  min_supported_version_code:
                    e.target.value === '' ? '' : parseInt(e.target.value, 10) || 1,
                }))
              }
              className="crm-saas-input px-3 py-2 text-sm tabular-nums"
              required
            />
          </label>
          <label className="grid gap-1.5 text-xs font-semibold text-ink">
            {currentMeta.urlLabel}
            <input
              type="text"
              value={form.download_url}
              onChange={(e) => setForm((prev) => ({ ...prev, download_url: e.target.value }))}
              placeholder={currentMeta.defaultUrl}
              className="crm-saas-input px-3 py-2 text-sm font-mono"
              required
            />
          </label>
        </div>

        <label className="grid gap-1.5 text-xs font-semibold text-ink">
          Release Notes
          <textarea
            rows={3}
            value={form.release_notes}
            onChange={(e) => setForm((prev) => ({ ...prev, release_notes: e.target.value }))}
            placeholder={`Summarize what changed in this ${currentMeta.label} release...`}
            className="crm-saas-input px-3 py-2 text-sm resize-y"
          />
        </label>

        {raisingMinSupported && (
          <div className="flex items-start gap-2.5 rounded-xl border border-solid border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200">
            <ShieldAlert size={16} className="shrink-0 mt-0.5" />
            <div>
              <strong>Force-update warning:</strong> Raising Min Supported Version Code from{' '}
              <span className="tabular-nums font-bold">
                {savedPolicy?.min_supported_version_code ?? '—'}
              </span>{' '}
              to <span className="tabular-nums font-bold">{form.min_supported_version_code}</span>{' '}
              will prompt all older {currentMeta.label} installs to upgrade before continuing.
            </div>
          </div>
        )}

        {notice && (
          <div
            role="status"
            className={`flex items-center gap-2 rounded-xl border border-solid px-3.5 py-2.5 text-xs font-semibold ${
              notice.tone === 'success'
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300'
            }`}
          >
            {notice.tone === 'success' ? (
              <CheckCircle2 size={15} className="shrink-0" />
            ) : (
              <AlertTriangle size={15} className="shrink-0" />
            )}
            <span>{notice.text}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-0 border-t border-solid border-line">
          <div className="text-xs text-muted">
            Last saved by <strong className="text-ink">{savedPolicy?.updated_by || 'System'}</strong>{' '}
            · {formatUpdatedAt(savedPolicy?.updated_at)}
          </div>
          <button
            type="submit"
            disabled={saving || loading}
            className="crm-saas-btn-primary inline-flex items-center gap-2 border-0 px-4 py-2 text-sm font-bold cursor-pointer disabled:opacity-60"
          >
            <Save size={15} />
            {saving ? 'Saving Policy...' : `Save ${currentMeta.label} Policy`}
          </button>
        </div>
      </form>
    </div>
  );
}
