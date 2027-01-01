'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Save,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Monitor,
  Tablet,
  Smartphone,
  Copy,
  RotateCcw,
  Eye,
  SlidersHorizontal,
  Plus,
  X,
  Sparkles,
  Undo2,
} from 'lucide-react';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import {
  ALL_PAGE_SIZE,
  DEVICE_KEYS,
  DEVICE_META,
  MAX_NUMERIC_PAGE_SIZE,
  PAGE_NAV_PROFILES,
  PAGE_SIZE_PRESETS,
  copyPcToOtherDevices,
  getRecommendedPageNavSettings,
  getViewportDevice,
  normalizePageNavSettings,
  pageSizeToNumber,
  parsePageSizes,
  readStoredPageNavRaw,
  validatePageNavSettings,
} from '@/utils/pageNavigationConfig';

const DEVICE_ICONS = {
  pc: Monitor,
  tablet: Tablet,
  mobile: Smartphone,
};

const SAMPLE_COUNTS = [120, 2500, 54716];

function ToggleCard({ id, checked, onChange, title, description, hint }) {
  return (
    <label
      htmlFor={id}
      className={`flex items-start justify-between gap-3 rounded-xl border border-solid p-3.5 cursor-pointer transition-colors ${
        checked
          ? 'border-accent/40 bg-accent/[0.06]'
          : 'border-line bg-surface hover:bg-raised'
      }`}
    >
      <div className="min-w-0">
        <div className="text-sm font-semibold text-ink">{title}</div>
        <p className="m-0 mt-0.5 text-xs text-muted leading-relaxed">{description}</p>
        {hint && <p className="m-0 mt-1 text-[11px] font-medium text-amber-600 dark:text-amber-400">{hint}</p>}
      </div>
      <span className="relative inline-flex shrink-0 mt-0.5">
        <input
          id={id}
          type="checkbox"
          checked={checked}
          onChange={e => onChange(e.target.checked)}
          className="peer sr-only"
        />
        <span className="w-10 h-6 rounded-full bg-line-strong transition-colors peer-checked:bg-accent peer-focus-visible:ring-2 peer-focus-visible:ring-accent peer-focus-visible:ring-offset-1" />
        <span className="pointer-events-none absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow-sm transition-transform peer-checked:translate-x-4" />
      </span>
    </label>
  );
}

export default function PageNavigationConfig() {
  const [settings, setSettings] = useState(() => getRecommendedPageNavSettings());
  const [savedSnapshot, setSavedSnapshot] = useState(() => JSON.stringify(getRecommendedPageNavSettings()));
  const [activeDevice, setActiveDevice] = useState('pc');
  const [viewerDevice, setViewerDevice] = useState('pc');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState(null); // 'success' | 'warning' | 'error' | null
  const [statusMessage, setStatusMessage] = useState('');
  const [customSizeDraft, setCustomSizeDraft] = useState('');
  const [previewPage, setPreviewPage] = useState(5);
  const [previewPageSize, setPreviewPageSize] = useState(15);
  const [previewTotalRecords, setPreviewTotalRecords] = useState(54716);
  const [previewWidthId, setPreviewWidthId] = useState({ pc: 'full', tablet: '768', mobile: '390' });
  const [layoutReport, setLayoutReport] = useState(null);

  // Sync viewer's current device badge & load settings from localStorage + API
  useEffect(() => {
    let isMounted = true;

    if (typeof window !== 'undefined') {
      setViewerDevice(getViewportDevice());
      const rawCached = readStoredPageNavRaw();
      if (rawCached) {
        const normalized = normalizePageNavSettings(rawCached);
        setSettings(normalized);
        setSavedSnapshot(JSON.stringify(normalized));
      }
    }

    fetch('/api/settings/page-navigation')
      .then(res => res.json())
      .then(data => {
        if (isMounted && data?.settings) {
          const normalized = normalizePageNavSettings(data.settings);
          setSettings(normalized);
          setSavedSnapshot(JSON.stringify(normalized));
          try {
            localStorage.setItem('crmPageNavSettings', JSON.stringify(normalized));
          } catch { /* Safe when storage is unavailable. */ }
        }
      })
      .catch(err => {
        console.error('Failed to load page navigation settings from server:', err);
      })
      .finally(() => {
        if (isMounted) setIsLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  const currentCfg = settings.devices[activeDevice];
  const currentMeta = DEVICE_META[activeDevice];
  const savedParsed = useMemo(() => {
    try {
      return JSON.parse(savedSnapshot);
    } catch {
      return null;
    }
  }, [savedSnapshot]);

  // Keep interactive preview page size in sync with the edited device's default
  useEffect(() => {
    setPreviewPageSize(pageSizeToNumber(currentCfg.defaultPageSize, 15));
    setPreviewPage(5);
    setLayoutReport(null);
  }, [activeDevice, currentCfg.defaultPageSize]);

  const validation = useMemo(() => validatePageNavSettings(settings), [settings]);
  const currentErrors = validation.errors[activeDevice] || [];

  const dirtyDevices = useMemo(() => {
    if (!savedParsed?.devices) return [];
    return DEVICE_KEYS.filter(key => {
      try {
        return JSON.stringify(settings.devices[key]) !== JSON.stringify(savedParsed.devices[key]);
      } catch {
        return true;
      }
    });
  }, [settings, savedParsed]);

  const hasUnsavedChanges = dirtyDevices.length > 0 || !validation.valid;

  const parsedActiveSizes = useMemo(
    () => parsePageSizes(currentCfg.availablePageSizes, []),
    [currentCfg.availablePageSizes]
  );

  const customActiveSizes = useMemo(
    () => parsedActiveSizes.filter(n => !PAGE_SIZE_PRESETS.includes(n)),
    [parsedActiveSizes]
  );

  const previewMaxPages = useMemo(() => {
    const divisor = previewPageSize === ALL_PAGE_SIZE ? previewTotalRecords : Math.max(1, previewPageSize);
    return Math.max(1, Math.ceil(previewTotalRecords / divisor));
  }, [previewPageSize, previewTotalRecords]);

  const safePreviewPage = Math.min(previewPage, previewMaxPages);

  const activeFrameOption = useMemo(() => {
    const list = currentMeta.previewWidths;
    return list.find(w => w.id === previewWidthId[activeDevice]) || list[0];
  }, [currentMeta, previewWidthId, activeDevice]);

  const activeProfileId = useMemo(() => {
    try {
      const normalized = normalizePageNavSettings(settings);
      const match = PAGE_NAV_PROFILES.find(profile =>
        JSON.stringify(normalizePageNavSettings({ devices: profile.devices })) === JSON.stringify(normalized)
      );
      return match?.id || null;
    } catch {
      return null;
    }
  }, [settings]);

  const updateDeviceField = (deviceKey, field, value) => {
    setSettings(prev => {
      const nextDevice = {
        ...prev.devices[deviceKey],
        [field]: value,
      };
      const nextDevices = {
        ...prev.devices,
        [deviceKey]: nextDevice,
      };
      return {
        ...prev,
        ...(deviceKey === 'pc' && (field === 'pageNumberingJump' || field === 'availablePageSizes' || field === 'defaultPageSize')
          ? { [field]: value }
          : {}),
        devices: nextDevices,
      };
    });
    setSaveStatus(null);
  };

  const toggleSizePreset = (presetSize) => {
    const currentList = parsePageSizes(currentCfg.availablePageSizes, []);
    const exists = currentList.includes(presetSize);
    let nextList;
    if (exists) {
      if (currentList.length <= 1) return;
      nextList = currentList.filter(n => n !== presetSize);
    } else {
      nextList = [...currentList, presetSize].sort((a, b) => a - b);
    }
    updateDeviceField(activeDevice, 'availablePageSizes', nextList.join(', '));
  };

  const handleAddCustomSize = () => {
    const n = Number.parseInt(customSizeDraft.trim(), 10);
    if (!Number.isInteger(n) || n < 1 || n > MAX_NUMERIC_PAGE_SIZE) return;
    const currentList = parsePageSizes(currentCfg.availablePageSizes, []);
    if (!currentList.includes(n)) {
      const nextList = [...currentList, n].sort((a, b) => a - b);
      updateDeviceField(activeDevice, 'availablePageSizes', nextList.join(', '));
    }
    setCustomSizeDraft('');
  };

  const handleApplyProfile = (profile) => {
    setSettings(normalizePageNavSettings({ devices: profile.devices }));
    setSaveStatus(null);
  };

  const handleCopyPcToAll = () => {
    setSettings(prev => copyPcToOtherDevices(prev));
    setSaveStatus(null);
  };

  const handleResetRecommended = () => {
    setSettings(getRecommendedPageNavSettings());
    setSaveStatus(null);
  };

  const handleDiscardChanges = () => {
    if (!savedParsed) return;
    setSettings(normalizePageNavSettings(savedParsed));
    setSaveStatus(null);
    setStatusMessage('');
  };

  const handleLayoutReport = useCallback(report => {
    setLayoutReport(report);
  }, []);

  const handleSave = async () => {
    if (!validation.valid) {
      const firstInvalid = DEVICE_KEYS.find(k => validation.errors[k].length > 0);
      if (firstInvalid) setActiveDevice(firstInvalid);
      setSaveStatus('error');
      setStatusMessage('Please fix the highlighted validation errors before saving.');
      return;
    }

    setIsSaving(true);
    setSaveStatus(null);

    const finalSettings = normalizePageNavSettings(settings);
    setSettings(finalSettings);

    // 1. Save to LocalStorage immediately (triggers cross-tab `storage` event too)
    try {
      localStorage.setItem('crmPageNavSettings', JSON.stringify(finalSettings));

      const crmConfigRaw = localStorage.getItem('crm_config');
      const crmConfig = crmConfigRaw ? JSON.parse(crmConfigRaw) : {};
      crmConfig.pageNavSettings = finalSettings;
      localStorage.setItem('crm_config', JSON.stringify(crmConfig));
    } catch (e) {
      console.error('LocalStorage write error:', e);
    }

    // 2. Dispatch global event so open tables in this tab update live
    window.dispatchEvent(new Event('crm_page_nav_updated'));

    // 3. Persist to Database via API
    try {
      const res = await fetch('/api/settings/page-navigation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(finalSettings),
      });

      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || 'Server returned an error');
      }

      const persisted = data.settings ? normalizePageNavSettings(data.settings) : finalSettings;
      setSettings(persisted);
      setSavedSnapshot(JSON.stringify(persisted));
      try {
        localStorage.setItem('crmPageNavSettings', JSON.stringify(persisted));
      } catch { /* Safe when storage is unavailable. */ }

      setSaveStatus('success');
      setStatusMessage('Saved permanently & applied live to PC, Tablet & Mobile.');
    } catch (err) {
      console.error('Error saving settings to server:', err);
      setSaveStatus('warning');
      setStatusMessage('Saved locally in this browser. Server sync failed: ' + err.message);
    } finally {
      setIsSaving(false);
      setTimeout(() => {
        setSaveStatus(null);
      }, 6000);
    }
  };

  const previewOverride = useMemo(() => ({
    device: activeDevice,
    ...currentCfg,
    pageNumberingJump: Number.parseInt(currentCfg.pageNumberingJump, 10) || DEVICE_META[activeDevice].minJump,
  }), [activeDevice, currentCfg]);

  const jumpNumeric = Number.parseInt(currentCfg.pageNumberingJump, 10);
  const maxVisibleButtons = Number.isFinite(jumpNumeric) && jumpNumeric >= 1 ? 2 * jumpNumeric + 1 : 0;

  return (
    <div className="w-full min-w-0 flex flex-col gap-4">
      {/* Header + Quick Presets */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-lg font-bold m-0 text-ink">Page Navigation Rules</h2>
            <span className="inline-flex items-center gap-1 rounded-full bg-accent/10 text-accent px-2.5 py-0.5 text-[11px] font-bold">
              <SlidersHorizontal size={12} /> PC · Tablet · Mobile
            </span>
          </div>
          <p className="mt-1 mb-0 text-sm text-muted">
            Control numbering style, row limits, First/Last shortcuts, &ldquo;All&rdquo; access, and sticky bars per screen size.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <div className="inline-flex items-center rounded-xl border border-solid border-line bg-surface p-0.5 gap-0.5" role="group" aria-label="Quick presets">
            <span className="inline-flex items-center gap-1 px-2 text-[11px] font-semibold text-muted">
              <Sparkles size={12} /> Presets:
            </span>
            {PAGE_NAV_PROFILES.map(profile => {
              const isMatch = activeProfileId === profile.id;
              return (
                <button
                  key={profile.id}
                  type="button"
                  onClick={() => handleApplyProfile(profile)}
                  title={profile.description}
                  className={`px-2.5 py-1.5 rounded-lg border-0 text-xs font-semibold cursor-pointer transition-colors ${
                    isMatch
                      ? 'bg-accent text-white shadow-xs'
                      : 'bg-transparent text-ink hover:bg-raised'
                  }`}
                >
                  {profile.label}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={handleCopyPcToAll}
            className="crm-saas-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold cursor-pointer"
            title="Copy PC settings to Tablet and Mobile (jumps clamped safely)"
          >
            <Copy size={14} /> Copy PC → All
          </button>
          <button
            type="button"
            onClick={handleResetRecommended}
            className="crm-saas-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold cursor-pointer"
          >
            <RotateCcw size={14} /> Reset
          </button>
        </div>
      </div>

      {/* 3-Device Overview Cards (also acts as Device Switcher) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3" role="tablist" aria-label="Device pagination profiles">
        {DEVICE_KEYS.map(key => {
          const meta = DEVICE_META[key];
          const Icon = DEVICE_ICONS[key];
          const cfg = settings.devices[key];
          const isSelected = activeDevice === key;
          const isCurrentViewer = viewerDevice === key;
          const isDirty = dirtyDevices.includes(key);
          const errCount = validation.errors[key]?.length || 0;
          const sizeCount = parsePageSizes(cfg.availablePageSizes, []).length;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setActiveDevice(key)}
              className={`text-left rounded-2xl border border-solid p-3.5 cursor-pointer transition-all ${
                isSelected
                  ? 'border-accent bg-accent/[0.07] ring-1 ring-accent/30 shadow-sm'
                  : 'border-line bg-surface hover:bg-raised'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <div className="flex items-center gap-2 min-w-0">
                  <span className={`inline-flex items-center justify-center w-8 h-8 rounded-xl shrink-0 ${
                    isSelected ? 'bg-accent text-white' : 'bg-raised text-ink'
                  }`}>
                    <Icon size={16} />
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-ink truncate">{meta.label}</div>
                    <div className="text-[11px] text-muted">{meta.range}</div>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {isDirty && (
                    <span className="rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 px-2 py-0.5 text-[10px] font-bold">
                      Edited
                    </span>
                  )}
                  {isCurrentViewer && (
                    <span className="rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 px-2 py-0.5 text-[10px] font-bold">
                      This screen
                    </span>
                  )}
                  {errCount > 0 && (
                    <span className="rounded-full bg-red-500/15 text-red-600 dark:text-red-400 px-2 py-0.5 text-[10px] font-bold">
                      {errCount} err
                    </span>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                <span className="rounded-lg bg-surface border border-solid border-line px-2 py-0.5 font-semibold text-ink">
                  Jump: {cfg.pageNumberingJump === '' ? '—' : cfg.pageNumberingJump}
                </span>
                <span className="rounded-lg bg-surface border border-solid border-line px-2 py-0.5 font-semibold text-ink">
                  Default: {cfg.defaultPageSize || '—'}
                </span>
                <span className="rounded-lg bg-surface border border-solid border-line px-2 py-0.5 text-muted">
                  {sizeCount} sizes
                </span>
                <span className="rounded-lg bg-surface border border-solid border-line px-2 py-0.5 font-medium text-ink">
                  {cfg.paginationStyle === 'ellipsis' ? '1…5…N' : 'Window'}
                </span>
                <span className={`rounded-lg px-2 py-0.5 font-semibold ${
                  cfg.allowAllOption
                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'bg-raised text-muted'
                }`}>
                  All: {cfg.allowAllOption ? 'ON' : 'OFF'}
                </span>
                <span className={`rounded-lg px-2 py-0.5 font-semibold ${
                  cfg.showFirstLast
                    ? 'bg-accent/10 text-accent'
                    : 'bg-raised text-muted'
                }`}>
                  «»: {cfg.showFirstLast ? 'ON' : 'OFF'}
                </span>
                <span className={`rounded-lg px-2 py-0.5 font-semibold ${
                  cfg.stickyBottom
                    ? 'bg-accent/10 text-accent'
                    : 'bg-raised text-muted'
                }`}>
                  Sticky: {cfg.stickyBottom ? 'ON' : 'OFF'}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Active Device Editor */}
      <div className="crm-saas-card p-4 sm:p-6 flex flex-col gap-5">
        <div className="flex items-center justify-between gap-2 border-0 border-b border-solid border-line pb-3 flex-wrap">
          <div className="flex items-center gap-2">
            {React.createElement(DEVICE_ICONS[activeDevice], { size: 18, className: 'text-accent' })}
            <h3 className="m-0 text-base font-bold text-ink">{currentMeta.label} Settings</h3>
            <span className="text-xs text-muted">({currentMeta.range})</span>
          </div>
          {isLoading && (
            <span className="inline-flex items-center gap-1.5 text-xs text-muted">
              <Loader2 size={14} className="spin" /> Syncing server rules...
            </span>
          )}
        </div>

        {currentErrors.length > 0 && (
          <div className="rounded-xl border border-solid border-red-300 dark:border-red-800 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300 flex flex-col gap-1">
            {currentErrors.map((err, idx) => (
              <div key={idx} className="flex items-center gap-1.5 font-medium">
                <AlertCircle size={14} className="shrink-0" /> {err}
              </div>
            ))}
          </div>
        )}

        {/* Row 1: Page Jump + Default Records */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="grid gap-2 content-start">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <label htmlFor={`jump-${activeDevice}`} className="text-sm font-semibold text-ink">
                Page numbering jump ({currentMeta.minJump}–{currentMeta.maxJump})
              </label>
              <span className="text-xs font-semibold text-accent bg-accent/10 px-2 py-0.5 rounded-full">
                Up to {maxVisibleButtons || '—'} buttons
              </span>
            </div>
            <p className="m-0 text-xs text-muted">
              Shows up to <strong>{Number.isFinite(jumpNumeric) ? jumpNumeric : '—'}</strong> page numbers on each side of the current page (auto-fits available width).
            </p>
            <div className="flex items-center gap-3">
              <input
                type="range"
                min={currentMeta.minJump}
                max={currentMeta.maxJump}
                value={Number.isFinite(jumpNumeric) ? Math.min(currentMeta.maxJump, Math.max(currentMeta.minJump, jumpNumeric)) : currentMeta.minJump}
                onChange={e => updateDeviceField(activeDevice, 'pageNumberingJump', Number(e.target.value))}
                className="flex-1 accent-[var(--crm-theme-accent,#6366f1)] cursor-pointer"
                aria-label={`${currentMeta.label} page jump slider`}
              />
              <input
                id={`jump-${activeDevice}`}
                type="number"
                min={currentMeta.minJump}
                max={currentMeta.maxJump}
                value={currentCfg.pageNumberingJump}
                onChange={e => {
                  const val = e.target.value;
                  if (val === '') {
                    updateDeviceField(activeDevice, 'pageNumberingJump', '');
                  } else {
                    const parsed = Number.parseInt(val, 10);
                    updateDeviceField(activeDevice, 'pageNumberingJump', Number.isNaN(parsed) ? '' : parsed);
                  }
                }}
                className="crm-saas-input w-20 px-3 py-2 text-center font-semibold"
              />
            </div>
          </div>

          <div className="grid gap-2 content-start">
            <label htmlFor={`default-size-${activeDevice}`} className="text-sm font-semibold text-ink">
              Default records per page
            </label>
            <p className="m-0 text-xs text-muted">
              Initial rows shown on {currentMeta.label} when tables load.
            </p>
            <div className="flex items-center gap-2 flex-wrap">
              <select
                id={`default-size-${activeDevice}`}
                value={String(currentCfg.defaultPageSize)}
                onChange={e => updateDeviceField(activeDevice, 'defaultPageSize', e.target.value)}
                className="crm-saas-input min-w-[140px] px-3 py-2 font-semibold cursor-pointer"
              >
                {parsedActiveSizes.map(n => (
                  <option key={n} value={String(n)}>{n} rows</option>
                ))}
                {currentCfg.defaultPageSize &&
                  String(currentCfg.defaultPageSize).toLowerCase() !== 'all' &&
                  !parsedActiveSizes.includes(Number(currentCfg.defaultPageSize)) && (
                    <option value={String(currentCfg.defaultPageSize)}>
                      {currentCfg.defaultPageSize} rows (custom)
                    </option>
                  )}
                {currentCfg.allowAllOption && <option value="All">All records</option>}
              </select>
              <input
                type="text"
                aria-label={`${currentMeta.label} custom default page size`}
                value={currentCfg.defaultPageSize}
                onChange={e => updateDeviceField(activeDevice, 'defaultPageSize', e.target.value)}
                placeholder="15 or All"
                className="crm-saas-input w-28 px-3 py-2"
              />
            </div>
          </div>
        </div>

        {/* Row 2: Available Page Sizes + Custom Chip Manager */}
        <div className="grid gap-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <label htmlFor={`sizes-${activeDevice}`} className="text-sm font-semibold text-ink">
                Available page sizes
              </label>
              <span className="rounded-full bg-raised px-2 py-0.5 text-[11px] font-bold text-ink">
                {parsedActiveSizes.length} active
              </span>
            </div>
            <span className="text-xs text-muted">
              Toggle presets, remove custom chips, or add your own number.
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {PAGE_SIZE_PRESETS.map(size => {
              const active = parsedActiveSizes.includes(size);
              return (
                <button
                  key={size}
                  type="button"
                  onClick={() => toggleSizePreset(size)}
                  aria-pressed={active}
                  className={`px-3 py-1.5 rounded-xl border border-solid text-xs font-bold cursor-pointer transition-colors ${
                    active
                      ? 'border-accent bg-accent text-white shadow-xs'
                      : 'border-line bg-surface text-ink hover:bg-raised'
                  }`}
                >
                  {size}
                </button>
              );
            })}

            {customActiveSizes.map(size => (
              <button
                key={`custom-${size}`}
                type="button"
                onClick={() => toggleSizePreset(size)}
                title={`Remove custom size ${size}`}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-dashed border-accent bg-accent/10 text-accent text-xs font-bold cursor-pointer hover:bg-accent/20 transition-colors"
              >
                {size} <X size={12} />
              </button>
            ))}

            <div className="inline-flex items-center rounded-xl border border-solid border-line bg-surface overflow-hidden focus-within:border-accent">
              <input
                type="number"
                min={1}
                max={MAX_NUMERIC_PAGE_SIZE}
                value={customSizeDraft}
                onChange={e => setCustomSizeDraft(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddCustomSize();
                  }
                }}
                placeholder="Custom"
                aria-label="Add custom page size"
                className="w-20 border-0 bg-transparent px-2.5 py-1.5 text-xs font-semibold text-ink outline-none"
              />
              <button
                type="button"
                onClick={handleAddCustomSize}
                disabled={!customSizeDraft.trim()}
                className="inline-flex items-center gap-1 border-0 border-l border-solid border-line bg-raised px-2.5 py-1.5 text-xs font-bold text-ink hover:bg-accent hover:text-white cursor-pointer disabled:opacity-40 disabled:cursor-default transition-colors"
              >
                <Plus size={12} /> Add
              </button>
            </div>
          </div>

          <input
            id={`sizes-${activeDevice}`}
            type="text"
            value={currentCfg.availablePageSizes}
            onChange={e => updateDeviceField(activeDevice, 'availablePageSizes', e.target.value)}
            placeholder="5, 10, 15, 20, 50, 100"
            className="crm-saas-input w-full max-w-xl px-3 py-2 text-sm"
          />
        </div>

        {/* Row 3: Numbering Style Selector */}
        <div className="grid gap-2">
          <span className="text-sm font-semibold text-ink">Page numbering style</span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[
              {
                id: 'window',
                title: 'Sliding Window',
                sample: '‹  2  3  4  [5]  6  7  8  ›',
                desc: 'Classic continuous range around the current page.',
              },
              {
                id: 'ellipsis',
                title: 'Smart Ellipsis',
                sample: '‹  1  …  4  [5]  6  …  5472  ›',
                desc: 'Always pins First & Last page numbers for huge tables.',
              },
            ].map(opt => {
              const selected = (currentCfg.paginationStyle || 'window') === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => updateDeviceField(activeDevice, 'paginationStyle', opt.id)}
                  className={`text-left rounded-xl border border-solid p-3.5 cursor-pointer transition-colors ${
                    selected
                      ? 'border-accent bg-accent/[0.07] ring-1 ring-accent/25'
                      : 'border-line bg-surface hover:bg-raised'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-ink">{opt.title}</span>
                    <span className={`w-4 h-4 rounded-full border-2 border-solid ${
                      selected ? 'border-accent bg-accent shadow-[inset_0_0_0_2px_#fff]' : 'border-line-strong'
                    }`} />
                  </div>
                  <div className="mt-1.5 inline-block rounded-lg bg-raised px-2 py-0.5 font-mono text-[11px] font-semibold text-accent">
                    {opt.sample}
                  </div>
                  <p className="m-0 mt-1 text-xs text-muted">{opt.desc}</p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Row 4: Per-device Display & Behavior Toggles */}
        <div className="grid gap-2">
          <span className="text-sm font-semibold text-ink">Display &amp; behavior on {currentMeta.label}</span>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            <ToggleCard
              id={`allow-all-${activeDevice}`}
              checked={currentCfg.allowAllOption}
              onChange={val => {
                updateDeviceField(activeDevice, 'allowAllOption', val);
                if (!val && String(currentCfg.defaultPageSize).trim().toLowerCase() === 'all') {
                  updateDeviceField(activeDevice, 'defaultPageSize', String(parsedActiveSizes[0] || 15));
                }
              }}
              title='Allow "All" option'
              description="Adds an All records option to the rows dropdown."
              hint={activeDevice === 'mobile' && currentCfg.allowAllOption ? 'Large lists ("All") can slow mobile phones.' : null}
            />
            <ToggleCard
              id={`first-last-${activeDevice}`}
              checked={currentCfg.showFirstLast}
              onChange={val => updateDeviceField(activeDevice, 'showFirstLast', val)}
              title='First / Last ("« »") buttons'
              description="One-tap shortcuts to jump to page 1 or the last page."
            />
            <ToggleCard
              id={`show-jump-${activeDevice}`}
              checked={currentCfg.showPageJumpInput}
              onChange={val => updateDeviceField(activeDevice, 'showPageJumpInput', val)}
              title='Show "Page jump" button'
              description="Direct page-number jump input for long lists."
            />
            <ToggleCard
              id={`show-range-${activeDevice}`}
              checked={currentCfg.showRecordRange}
              onChange={val => updateDeviceField(activeDevice, 'showRecordRange', val)}
              title="Show record range counter"
              description='Displays "1–15 of 54,716" with progress bar.'
            />
            <ToggleCard
              id={`sticky-${activeDevice}`}
              checked={currentCfg.stickyBottom}
              onChange={val => updateDeviceField(activeDevice, 'stickyBottom', val)}
              title="Sticky bottom bar"
              description="Pins pagination to the bottom while scrolling."
            />
            <ToggleCard
              id={`two-row-${activeDevice}`}
              checked={currentCfg.mobileTwoRowLayout}
              onChange={val => updateDeviceField(activeDevice, 'mobileTwoRowLayout', val)}
              title="Clean 2-row narrow layout"
              description="Under 500px width, puts pills on a full second row so more page numbers fit."
            />
          </div>
        </div>
      </div>

      {/* Live Interactive Preview Studio */}
      <div className="crm-saas-card p-4 sm:p-5 flex flex-col gap-3">
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-2.5">
          <div className="flex items-center gap-2 flex-wrap">
            <Eye size={16} className="text-accent" />
            <span className="text-sm font-bold text-ink">
              Live Interactive Preview — {currentMeta.label}
            </span>
            {layoutReport && previewMaxPages > 1 && (
              <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                layoutReport.autoFitted
                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
              }`}>
                {layoutReport.autoFitted
                  ? `Auto-fit: ${layoutReport.visiblePageCount} / ${layoutReport.configuredPageCount} buttons`
                  : `${layoutReport.visiblePageCount} / ${layoutReport.configuredPageCount} buttons fit`}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Frame width chips */}
            <div className="inline-flex items-center rounded-xl border border-solid border-line bg-surface p-0.5 gap-0.5">
              {currentMeta.previewWidths.map(opt => {
                const selected = activeFrameOption.id === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPreviewWidthId(prev => ({ ...prev, [activeDevice]: opt.id }))}
                    className={`px-2 py-1 rounded-lg border-0 text-[11px] font-bold cursor-pointer transition-colors ${
                      selected ? 'bg-accent text-white' : 'bg-transparent text-muted hover:text-ink'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {/* Sample total records chips */}
            <div className="inline-flex items-center rounded-xl border border-solid border-line bg-surface p-0.5 gap-0.5">
              {SAMPLE_COUNTS.map(count => {
                const selected = previewTotalRecords === count;
                return (
                  <button
                    key={count}
                    type="button"
                    onClick={() => {
                      setPreviewTotalRecords(count);
                      setPreviewPage(p => Math.min(p, Math.max(1, Math.ceil(count / Math.max(1, previewPageSize === ALL_PAGE_SIZE ? count : previewPageSize)))));
                    }}
                    className={`px-2 py-1 rounded-lg border-0 text-[11px] font-bold cursor-pointer transition-colors ${
                      selected ? 'bg-raised text-ink ring-1 ring-line-strong' : 'bg-transparent text-muted hover:text-ink'
                    }`}
                  >
                    {count.toLocaleString('en-IN')} rows
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="w-full overflow-x-auto pb-1">
          <div
            className="mx-auto rounded-2xl border border-dashed border-line-strong bg-canvas/80 p-2.5 sm:p-3 transition-all"
            style={{ width: activeFrameOption.value, maxWidth: '100%' }}
          >
            <div className="text-[11px] text-muted mb-2 flex items-center justify-between gap-2 px-1">
              <span>Simulated {currentMeta.label} ({activeFrameOption.label})</span>
              <span className="tabular-nums">Page {safePreviewPage} / {previewMaxPages.toLocaleString('en-IN')}</span>
            </div>

            {/* Subtle mock table rows so the bar feels in context */}
            <div className="rounded-xl border border-solid border-line bg-surface/80 overflow-hidden mb-2">
              {[0, 1].map(i => (
                <div key={i} className={`flex items-center justify-between gap-3 px-3 py-2 ${i > 0 ? 'border-0 border-t border-solid border-line' : ''}`}>
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <span className="w-6 h-6 rounded-lg bg-accent/10 shrink-0" />
                    <span className="h-2.5 rounded-full bg-line w-32 max-w-[45%]" />
                    <span className="h-2 rounded-full bg-raised w-20 max-w-[25%] hidden sm:inline-block" />
                  </div>
                  <span className="h-5 rounded-full bg-raised w-14 shrink-0" />
                </div>
              ))}
            </div>

            <StandardTablePagination
              currentPage={safePreviewPage}
              totalRecords={previewTotalRecords}
              pageSize={previewPageSize}
              onPageChange={setPreviewPage}
              onPageSizeChange={setPreviewPageSize}
              configOverride={previewOverride}
              onLayoutReport={handleLayoutReport}
              style={{ position: 'relative', marginTop: 0 }}
            />
          </div>
        </div>
      </div>

      {/* Sticky Bottom Action Bar */}
      <div className="sticky bottom-2 z-30 flex items-center justify-between gap-3 flex-wrap rounded-2xl border border-solid border-line bg-surface/95 backdrop-blur-md px-4 py-3 shadow-[0_8px_30px_rgba(15,23,42,0.12)]">
        <div className="flex items-center gap-2.5 min-w-0 flex-wrap text-xs sm:text-sm">
          {saveStatus === 'success' ? (
            <span className="text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1.5 font-semibold">
              <CheckCircle2 size={17} /> {statusMessage}
            </span>
          ) : saveStatus === 'warning' ? (
            <span className="text-amber-600 dark:text-amber-400 inline-flex items-center gap-1.5 font-medium">
              <AlertCircle size={17} /> {statusMessage}
            </span>
          ) : saveStatus === 'error' ? (
            <span className="text-red-600 dark:text-red-400 inline-flex items-center gap-1.5 font-semibold">
              <AlertCircle size={17} /> {statusMessage}
            </span>
          ) : !validation.valid ? (
            <span className="text-red-600 dark:text-red-400 inline-flex items-center gap-1.5 font-semibold">
              <AlertCircle size={16} /> Fix errors in {DEVICE_KEYS.filter(k => validation.errors[k].length > 0).map(k => DEVICE_META[k].shortLabel).join(', ')}
            </span>
          ) : dirtyDevices.length > 0 ? (
            <span className="text-amber-700 dark:text-amber-300 inline-flex items-center gap-1.5 font-semibold">
              <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
              Unsaved changes: {dirtyDevices.map(k => DEVICE_META[k].shortLabel).join(', ')}
            </span>
          ) : (
            <span className="text-muted inline-flex items-center gap-1.5 font-medium">
              <CheckCircle2 size={16} className="text-emerald-500" /> All PC / Tablet / Mobile rules synced
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {dirtyDevices.length > 0 && (
            <button
              type="button"
              onClick={handleDiscardChanges}
              disabled={isSaving}
              className="crm-saas-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold cursor-pointer disabled:opacity-50"
            >
              <Undo2 size={15} /> Discard
            </button>
          )}
          <button
            type="button"
            onClick={handleSave}
            disabled={isSaving || !validation.valid}
            className="crm-saas-btn-primary border-0 inline-flex items-center gap-2 px-4 sm:px-5 py-2 text-xs sm:text-sm font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isSaving ? <Loader2 size={16} className="spin" /> : <Save size={16} />}
            {isSaving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </div>
    </div>
  );
}
