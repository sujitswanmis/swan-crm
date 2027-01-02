'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Maximize2,
  Minimize2,
  Monitor,
  Palette,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Smartphone,
  Tablet,
} from 'lucide-react';
import { MODULES_CONFIG } from '@/config/modulesConfig';
import { INTEGRATION_PAGE, INTEGRATION_PAGE_IDS } from '@/config/integrationsConfig';
import {
  THEME_COLOR_FIELDS,
  THEME_CONFIG_ID,
  THEME_PRESETS,
  THEME_PREVIEW_MSG_APPLY,
  THEME_PREVIEW_MSG_NAVIGATE,
  THEME_PREVIEW_MSG_READY,
  THEME_PREVIEW_MSG_ROUTE,
  THEME_PREVIEW_QUERY_PARAM,
  applyThemeToRoot,
  enforceThemeAccess,
  getAvailableThemePresets,
  getThemeContrastIssues,
  normalizeThemePreferences,
  resolveThemePalette,
} from '@/config/crmTheme';
import {
  checkIsAdminRole,
  checkIsMasterAdmin,
  getModulePermissions,
  getSubItemPermissions,
} from '@/utils/permissionUtils';
import { isFeatureEntitled } from '@/utils/saasEntitlements';

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

const VIEWPORT_MODES = [
  { id: 'desktop', label: 'Desktop', width: 1366, height: 820, Icon: Monitor },
  { id: 'tablet', label: 'Tablet', width: 768, height: 880, Icon: Tablet },
  { id: 'mobile', label: 'Mobile', width: 390, height: 760, Icon: Smartphone },
];

const QUICK_JUMP_ORDER = [
  'home',
  'dashboard',
  'leads',
  'party',
  'channel_ops',
  'attendance',
  'task_planner',
  'settings',
];

const PANEL_CLASS = 'crm-saas-card grid content-start gap-4 min-w-0 p-[clamp(1rem,2.5vw,1.5rem)]';
const DESCRIPTION_CLASS = 'm-0 text-muted text-[0.875rem] leading-normal';
const FIELD_CLASS = 'grid gap-[0.45rem] min-w-0 text-[0.85rem] font-semibold text-ink';
const BUTTON_CLASS =
  'crm-saas-btn-secondary inline-flex items-center justify-center gap-[0.45rem] min-h-[44px] px-3.5 py-2 text-[0.875rem] font-semibold cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed';
const TOOLBAR_BTN_CLASS =
  'crm-saas-btn-secondary inline-flex items-center justify-center gap-1.5 min-h-[34px] px-2.5 py-1 text-[0.78rem] font-semibold cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed';

function resolvePreviewTabId(moduleId) {
  if (moduleId === 'analytics') return 'dashboard';
  if (moduleId === 'new_swan_ai') return 'ai';
  if (moduleId === 'public_users' || moduleId === 'admin_message_config' || moduleId === 'offline_rule') {
    return 'config_master';
  }
  return moduleId;
}

function resolvePreviewDefaultSubTab(moduleId) {
  if (moduleId === 'public_users') return 'public_users';
  if (moduleId === 'admin_message_config') return 'messages';
  if (moduleId === 'offline_rule') return 'offline_rule';
  return null;
}

function isPreviewModulePermitted(mod, moduleAccess, userRole, isMasterAdmin) {
  const activeEntitlements = moduleAccess?._tenantEntitlements || null;
  const activeTenantId = moduleAccess?._tenantId || null;
  const entitlementKey = mod.id === 'analytics' ? 'dashboard' : mod.id === 'new_swan_ai' ? 'ai' : mod.id;

  if (activeEntitlements && !isFeatureEntitled(entitlementKey, activeEntitlements, activeTenantId)) {
    return false;
  }

  const isMaster = Boolean(isMasterAdmin || checkIsMasterAdmin(moduleAccess, userRole));
  if (
    mod.masterAdminOnly ||
    ['saas_master', 'config_master', 'workplace', 'admin_message_config', 'offline_rule', 'public_users'].includes(mod.id)
  ) {
    return isMaster;
  }

  if (mod.id === 'home') return true;
  if (checkIsAdminRole(userRole)) return true;
  if (['attendance', 'checklist', 'delegation', 'task_planner'].includes(mod.id)) {
    return moduleAccess?.[mod.id]?.view !== false;
  }
  if (mod.id === 'new_swan_ai') {
    return moduleAccess?.ai?.view === true || moduleAccess?.new_swan_ai?.view === true;
  }
  return getModulePermissions(moduleAccess, userRole, mod.id).view === true;
}

function buildPreviewUrl(tab, subTab, reloadNonce = 0) {
  let basePath = `/${encodeURIComponent(tab)}`;
  const query = new URLSearchParams();

  switch (tab) {
    case 'home':
      basePath = '/home';
      break;
    case 'dashboard':
      if (!subTab || subTab === 'overview') basePath = '/dashboard';
      else if (subTab === 'scorecard') basePath = '/scorecard';
      else if (subTab === 'lead-data') basePath = '/lead-data';
      else basePath = `/dashboard/${encodeURIComponent(subTab)}`;
      break;
    case 'leads':
      basePath = '/leads';
      query.set('stage', !subTab || subTab === 'all_leads' ? 'all' : subTab);
      break;
    case 'party':
      basePath = `/party/${encodeURIComponent(subTab || 'dashboard')}`;
      break;
    case 'channel_ops':
      basePath = `/channel-operations/${encodeURIComponent(subTab || 'frequency_rules')}`;
      break;
    case 'settings':
      basePath = `/settings/${encodeURIComponent(subTab || 'business')}`;
      break;
    case 'saas_master':
      basePath = `/saas-master/${encodeURIComponent(subTab || 'pricing')}`;
      break;
    case 'config_master':
      basePath = `/config-master/${encodeURIComponent(subTab || 'messages')}`;
      break;
    case 'whatsapp_official':
      basePath = '/whatsapp_official';
      query.set('wa_tab', subTab || 'templates');
      break;
    case 'email_config':
      basePath = '/email-config';
      query.set('tab', subTab || 'smtp');
      break;
    case 'workplace':
      basePath = '/workflow';
      query.set('tab', subTab || 'active');
      break;
    case 'attendance':
    case 'field_force':
    case 'checklist':
    case 'delegation':
    case 'task_planner':
    case 'calladmin':
    case 'user_management_new':
      basePath = `/${tab}`;
      if (subTab) query.set('tab', subTab);
      break;
    default:
      basePath = `/${encodeURIComponent(tab)}`;
      break;
  }

  query.set(THEME_PREVIEW_QUERY_PARAM, '1');
  if (reloadNonce > 0) query.set('_pv', String(reloadNonce));
  return `${basePath}?${query.toString()}`;
}

function buildPreviewCatalog(moduleAccess, userRole, isMasterAdmin) {
  const isAdmin = Boolean(isMasterAdmin || checkIsMasterAdmin(moduleAccess, userRole) || checkIsAdminRole(userRole));
  const entries = [];
  const seenTabs = new Set();

  for (const mod of MODULES_CONFIG) {
    if (mod.id === 'report') continue;
    if (!isPreviewModulePermitted(mod, moduleAccess, userRole, isMasterAdmin)) continue;

    const tab = resolvePreviewTabId(mod.id);
    const fixedSubTab = resolvePreviewDefaultSubTab(mod.id);
    if (fixedSubTab && seenTabs.has(`${tab}:${fixedSubTab}`)) continue;
    if (!fixedSubTab && seenTabs.has(tab)) continue;
    seenTabs.add(fixedSubTab ? `${tab}:${fixedSubTab}` : tab);

    let subPages = [];
    if (Array.isArray(mod.subItems) && mod.subItems.length > 0 && !fixedSubTab) {
      const seenSubs = new Set();
      for (const sub of mod.subItems) {
        if (mod.id === 'settings' && sub.id === THEME_CONFIG_ID) continue;
        const normalizedSubId =
          mod.id === 'settings' && INTEGRATION_PAGE_IDS.includes(sub.id) ? INTEGRATION_PAGE.id : sub.id;
        const normalizedLabel =
          mod.id === 'settings' && INTEGRATION_PAGE_IDS.includes(sub.id) ? INTEGRATION_PAGE.label : sub.label;

        if (seenSubs.has(normalizedSubId)) continue;
        if (!isAdmin) {
          const perm = getSubItemPermissions(moduleAccess, userRole, mod.id, sub.id);
          if (!perm?.view) continue;
        }
        seenSubs.add(normalizedSubId);
        subPages.push({ id: normalizedSubId, label: normalizedLabel });
      }
    }

    if (mod.id === 'settings' && subPages.length === 0) continue;

    entries.push({
      key: fixedSubTab ? `${tab}:${fixedSubTab}` : tab,
      tab,
      fixedSubTab,
      moduleId: mod.id,
      label: mod.label,
      category: mod.category || 'General',
      subPages,
    });
  }

  return entries;
}

function SwatchStack({ colors, size = 18, overlap = 5 }) {
  return (
    <span aria-hidden="true" className="inline-flex items-center shrink-0">
      {colors.map((color, index) => (
        <span
          key={`${color}-${index}`}
          className="rounded-full border-[1.5px] border-solid border-slate-900/20 shadow-[0_0_0_1.5px_#ffffff] relative shrink-0"
          style={{
            width: `${size}px`,
            height: `${size}px`,
            background: color,
            marginLeft: index === 0 ? 0 : `-${overlap}px`,
            zIndex: colors.length - index,
          }}
        />
      ))}
    </span>
  );
}

function ThemePresetDropdown({
  value,
  onChange,
  presets = THEME_PRESETS,
  disabled = false,
  compact = false,
  ariaLabelledBy,
  ariaLabel,
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const containerRef = useRef(null);
  const searchInputRef = useRef(null);

  const selectedPreset = useMemo(
    () => presets.find(item => item.id === value) || presets[0],
    [presets, value]
  );

  const filteredPresets = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return presets;
    return presets.filter(item =>
      item.name.toLowerCase().includes(query) ||
      (item.description || '').toLowerCase().includes(query) ||
      item.id.toLowerCase().includes(query) ||
      item.palette.accent.toLowerCase().includes(query)
    );
  }, [presets, searchQuery]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const focusTimer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 0);
    const onPointerDown = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setIsOpen(false);
        setSearchQuery('');
      }
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setIsOpen(false);
        setSearchQuery('');
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown, { passive: true });
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen]);

  const toggleOpen = () => {
    if (disabled) return;
    setIsOpen(prev => {
      const next = !prev;
      if (next) {
        const selectedIdx = presets.findIndex(item => item.id === value);
        setHighlightedIndex(selectedIdx >= 0 ? selectedIdx : 0);
        setSearchQuery('');
      } else {
        setSearchQuery('');
      }
      return next;
    });
  };

  const handleSelect = (presetId) => {
    onChange(presetId);
    setIsOpen(false);
    setSearchQuery('');
  };

  const handleListKeyDown = (event) => {
    if (filteredPresets.length === 0) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setHighlightedIndex(prev => (prev + 1) % filteredPresets.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setHighlightedIndex(prev => (prev - 1 + filteredPresets.length) % filteredPresets.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const target = filteredPresets[highlightedIndex] || filteredPresets[0];
      if (target) handleSelect(target.id);
    }
  };

  return (
    <div ref={containerRef} className="relative min-w-0">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-labelledby={ariaLabelledBy}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={toggleOpen}
        className={`w-full flex items-center justify-between gap-2.5 border border-solid border-line bg-surface text-ink text-left transition-colors ${
          compact
            ? 'min-h-[34px] px-2.5 py-1 rounded-lg text-[0.8rem]'
            : 'min-h-[46px] px-3 py-2 rounded-xl text-[0.875rem]'
        } ${disabled ? 'cursor-default opacity-65' : 'cursor-pointer hover:bg-raised'}`}
      >
        <span className="flex items-center gap-2.5 min-w-0 flex-1">
          <SwatchStack
            colors={[selectedPreset.palette.canvas, selectedPreset.palette.accent]}
            size={compact ? 16 : 20}
            overlap={compact ? 5 : 6}
          />
          <span className="min-w-0 truncate">
            <strong className="font-bold">{selectedPreset.name}</strong>
            {!compact && selectedPreset.description ? (
              <span className="text-muted font-normal">
                {' '}— {selectedPreset.description}
              </span>
            ) : null}
          </span>
        </span>

        <span className="inline-flex items-center gap-2 shrink-0">
          {!compact && (
            <span className="px-2 py-0.5 rounded-md border border-solid border-line bg-canvas text-muted text-[0.72rem] font-mono font-medium tabular-nums">
              {presets.length} presets
            </span>
          )}
          <ChevronDown
            size={15}
            className={`text-muted transition-transform duration-150 ${isOpen ? 'rotate-180' : 'rotate-0'}`}
          />
        </span>
      </button>

      {isOpen && !disabled && (
        <div
          className={`absolute top-[calc(100%+6px)] right-0 z-50 rounded-xl border border-solid border-line bg-surface shadow-[0_16px_40px_rgba(15,23,42,0.18)] overflow-hidden ${
            compact ? 'left-auto w-[min(92vw,360px)]' : 'left-0 w-full'
          }`}
        >
          <div className="flex items-center gap-2 px-3 py-2.5 border-b border-solid border-line bg-surface">
            <Search size={15} className="text-muted shrink-0" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(event) => {
                setSearchQuery(event.target.value);
                setHighlightedIndex(0);
              }}
              onKeyDown={handleListKeyDown}
              placeholder={`Search ${presets.length} themes (e.g. Pearl Light, Ocean Blue, Cyberpunk)...`}
              aria-label="Search theme presets"
              className="w-full min-w-0 border-0 outline-none bg-transparent text-ink text-[0.82rem] py-0.5"
            />
          </div>

          <div
            role="listbox"
            aria-label="Theme presets"
            className="max-h-[320px] overflow-y-auto"
          >
            {filteredPresets.length === 0 ? (
              <div className="p-4 text-center text-muted text-[0.82rem]">
                No themes match your search.
              </div>
            ) : (
              filteredPresets.map((item, idx) => {
                const isSelected = item.id === selectedPreset.id;
                const isHighlighted = idx === highlightedIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    onClick={() => handleSelect(item.id)}
                    className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 border-0 text-ink text-left cursor-pointer transition-colors ${
                      idx === filteredPresets.length - 1 ? 'border-b-0' : 'border-b border-solid border-line'
                    } ${isSelected ? 'bg-canvas' : isHighlighted ? 'bg-raised' : 'bg-transparent'}`}
                  >
                    <span className="flex items-center gap-3 min-w-0 flex-1">
                      <SwatchStack
                        colors={[
                          item.palette.canvas,
                          item.palette.accent,
                          item.palette.surface,
                          item.palette.text,
                        ]}
                        size={18}
                        overlap={5}
                      />
                      <span className="grid gap-0.5 min-w-0">
                        <span className="text-[0.86rem] font-bold truncate">
                          {item.name}
                        </span>
                        {item.description ? (
                          <span className="text-[0.76rem] text-muted font-normal truncate">
                            {item.description}
                          </span>
                        ) : null}
                      </span>
                    </span>

                    <span className="inline-flex items-center gap-2 shrink-0">
                      <span className="font-mono text-[0.76rem] text-muted font-medium tabular-nums">
                        {item.palette.accent}
                      </span>
                      <span className="w-4 inline-flex justify-center">
                        {isSelected ? <Check size={15} style={{ color: item.palette.accent }} /> : null}
                      </span>
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function RealThemePreview({
  draft,
  previewPreferences,
  hasPreviewColorNote,
  canEdit,
  onSelectPreset,
  presets = THEME_PRESETS,
  moduleAccess,
  userRole,
  isMasterAdmin,
  isThemePreview,
}) {
  const isNestedPreview =
    isThemePreview || (typeof window !== 'undefined' && window.self !== window.top);

  const catalog = useMemo(
    () => buildPreviewCatalog(moduleAccess, userRole, isMasterAdmin),
    [moduleAccess, userRole, isMasterAdmin]
  );

  const groupedCatalog = useMemo(() => {
    const groups = new Map();
    for (const entry of catalog) {
      if (!groups.has(entry.category)) groups.set(entry.category, []);
      groups.get(entry.category).push(entry);
    }
    return Array.from(groups.entries());
  }, [catalog]);

  const quickJumpEntries = useMemo(() => {
    const byTab = new Map();
    for (const entry of catalog) {
      if (!entry.fixedSubTab && !byTab.has(entry.tab)) byTab.set(entry.tab, entry);
    }
    return QUICK_JUMP_ORDER.map(tab => byTab.get(tab)).filter(Boolean);
  }, [catalog]);

  const initialEntry = useMemo(
    () =>
      catalog.find(e => e.tab === 'home') ||
      catalog[0] || {
        key: 'home',
        tab: 'home',
        fixedSubTab: null,
        label: 'Home Workspace',
        subPages: [],
      },
    [catalog]
  );

  const [selectedKey, setSelectedKey] = useState(initialEntry.key);
  const [selectedSubTab, setSelectedSubTab] = useState(
    initialEntry.fixedSubTab || initialEntry.subPages?.[0]?.id || null
  );
  const [viewportMode, setViewportMode] = useState('desktop');
  const [isExpanded, setIsExpanded] = useState(false);
  const [isIframeReady, setIsIframeReady] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [liveRoutePath, setLiveRoutePath] = useState('');
  const [iframeSrc, setIframeSrc] = useState(() =>
    buildPreviewUrl(initialEntry.tab, initialEntry.fixedSubTab || initialEntry.subPages?.[0]?.id || null)
  );
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });

  const iframeRef = useRef(null);
  const stageRef = useRef(null);
  const previewPreferencesKey = JSON.stringify(previewPreferences);
  const previewPreferencesRef = useRef(previewPreferences);

  useEffect(() => {
    previewPreferencesRef.current = previewPreferences;
  }, [previewPreferences, previewPreferencesKey]);

  const activeEntry = useMemo(
    () => catalog.find(e => e.key === selectedKey) || catalog[0] || initialEntry,
    [catalog, selectedKey, initialEntry]
  );

  const activeIndex = useMemo(
    () => Math.max(0, catalog.findIndex(e => e.key === activeEntry.key)),
    [catalog, activeEntry.key]
  );

  const pushThemeToIframe = useCallback((prefs) => {
    const iframe = iframeRef.current;
    if (!iframe || typeof window === 'undefined') return;
    try {
      iframe.contentWindow?.postMessage(
        { type: THEME_PREVIEW_MSG_APPLY, preferences: prefs },
        window.location.origin
      );
    } catch {
      // Ignore cross-frame timing errors before frame load completes.
    }
    try {
      const docRoot = iframe.contentDocument?.documentElement;
      if (docRoot) applyThemeToRoot(docRoot, prefs);
    } catch {
      // Ignore until same-origin document is accessible.
    }
  }, []);

  useEffect(() => {
    pushThemeToIframe(previewPreferencesRef.current);
  }, [previewPreferencesKey, pushThemeToIframe]);

  useEffect(() => {
    if (isNestedPreview || typeof window === 'undefined') return undefined;
    const onMessage = (event) => {
      if (event.origin !== window.location.origin) return;
      if (iframeRef.current?.contentWindow && event.source !== iframeRef.current.contentWindow) return;

      const data = event.data;
      if (!data || typeof data !== 'object') return;

      if (data.type === THEME_PREVIEW_MSG_READY) {
        setIsIframeReady(true);
        setIsLoading(false);
        if (data.path) setLiveRoutePath(data.path);
        pushThemeToIframe(previewPreferencesRef.current);
      } else if (data.type === THEME_PREVIEW_MSG_ROUTE) {
        setIsIframeReady(true);
        setIsLoading(false);
        if (data.path) setLiveRoutePath(data.path);
        if (data.activeTab) {
          const matched =
            catalog.find(e => e.tab === data.activeTab && e.fixedSubTab && e.fixedSubTab === data.subTab) ||
            catalog.find(e => e.tab === data.activeTab && !e.fixedSubTab);
          if (matched) {
            setSelectedKey(matched.key);
            if (data.subTab && matched.subPages.some(s => s.id === data.subTab)) {
              setSelectedSubTab(data.subTab);
            } else if (!matched.fixedSubTab && matched.subPages.length > 0 && !data.subTab) {
              setSelectedSubTab(matched.subPages[0].id);
            } else if (matched.subPages.length === 0) {
              setSelectedSubTab(matched.fixedSubTab || null);
            }
          }
        }
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [isNestedPreview, catalog, pushThemeToIframe]);

  useEffect(() => {
    const node = stageRef.current;
    if (!node || typeof ResizeObserver === 'undefined') return undefined;
    const updateSize = () => {
      const rect = node.getBoundingClientRect();
      setStageSize({ width: Math.floor(rect.width), height: Math.floor(rect.height) });
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(node);
    return () => observer.disconnect();
  }, [isExpanded]);

  useEffect(() => {
    if (!isExpanded || typeof window === 'undefined') return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setIsExpanded(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isExpanded]);

  const navigatePreview = useCallback(
    (entry, subTabOverride = undefined, forceReload = false) => {
      if (!entry) return;
      const nextSub =
        subTabOverride !== undefined
          ? subTabOverride
          : entry.fixedSubTab || entry.subPages?.[0]?.id || null;

      setSelectedKey(entry.key);
      setSelectedSubTab(nextSub);

      if (!forceReload && isIframeReady && iframeRef.current?.contentWindow && typeof window !== 'undefined') {
        try {
          iframeRef.current.contentWindow.postMessage(
            { type: THEME_PREVIEW_MSG_NAVIGATE, tab: entry.tab, subTab: nextSub },
            window.location.origin
          );
          pushThemeToIframe(previewPreferencesRef.current);
          return;
        } catch {
          // Fall back to direct iframe URL navigation below.
        }
      }

      const nextNonce = forceReload ? reloadNonce + 1 : reloadNonce;
      if (forceReload) setReloadNonce(nextNonce);
      setIsIframeReady(false);
      setIsLoading(true);
      setIframeSrc(buildPreviewUrl(entry.tab, nextSub, nextNonce));
    },
    [isIframeReady, reloadNonce, pushThemeToIframe]
  );

  const stepPage = (delta) => {
    if (catalog.length === 0) return;
    const nextIdx = (activeIndex + delta + catalog.length) % catalog.length;
    navigatePreview(catalog[nextIdx]);
  };

  if (isNestedPreview) {
    return (
      <section aria-labelledby="theme-preview-heading" className={PANEL_CLASS}>
        <div>
          <h2 id="theme-preview-heading" className="m-0 mb-1 text-base font-bold text-ink">Live preview</h2>
          <p className={DESCRIPTION_CLASS}>Live preview is hidden inside preview mode to prevent nested frames.</p>
        </div>
      </section>
    );
  }

  const vp = VIEWPORT_MODES.find(v => v.id === viewportMode) || VIEWPORT_MODES[0];
  const fillDesktopExpanded = isExpanded && viewportMode === 'desktop' && stageSize.width >= 960;
  const widthScale = stageSize.width > 0 ? Math.min(1, stageSize.width / vp.width) : 0.65;
  const heightScale =
    isExpanded && stageSize.height > 0 ? Math.min(1, stageSize.height / vp.height) : 1;
  const scale = fillDesktopExpanded ? 1 : Math.min(widthScale, heightScale);
  const scaledWidth = fillDesktopExpanded ? '100%' : `${Math.round(vp.width * scale)}px`;
  const scaledHeight = fillDesktopExpanded
    ? '100%'
    : `${Math.max(320, Math.round(vp.height * scale))}px`;

  const containerClass = isExpanded
    ? 'crm-saas-card fixed inset-3 z-[9999] grid grid-rows-[auto_auto_1fr] gap-2.5 p-4 shadow-[0_24px_64px_rgba(0,0,0,0.35)]'
    : PANEL_CLASS;

  return (
    <section aria-labelledby="theme-preview-heading" className={containerClass}>
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="min-w-0">
          <h2 id="theme-preview-heading" className="m-0 mb-0.5 text-base font-bold text-ink flex items-center gap-2">
            Real CRM Live Preview
            <span className="text-[0.72rem] font-semibold px-2 py-0.5 rounded-full border border-solid border-line bg-canvas text-muted tabular-nums">
              {catalog.length} pages
            </span>
          </h2>
          <p className={DESCRIPTION_CLASS}>
            Interactive live preview across all CRM pages. Changes stay in this preview until you save.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {isExpanded && canEdit && (
            <ThemePresetDropdown
              compact
              ariaLabel="Preview preset"
              value={draft.preset}
              presets={presets}
              onChange={onSelectPreset}
            />
          )}
          <div role="group" aria-label="Preview viewport size" className="crm-saas-pill-track">
            {VIEWPORT_MODES.map(({ id, label, Icon }) => {
              const active = viewportMode === id;
              return (
                <button
                  key={id}
                  type="button"
                  title={`${label} view`}
                  aria-label={`${label} view`}
                  aria-pressed={active}
                  onClick={() => setViewportMode(id)}
                  className={`inline-flex items-center justify-center gap-1.5 min-h-[28px] px-2.5 py-1 rounded-lg text-[0.78rem] font-semibold cursor-pointer transition-colors ${
                    active
                      ? 'border border-solid border-accent bg-accent text-white hover:bg-accent-hover'
                      : 'border-0 bg-transparent text-muted hover:text-ink hover:bg-surface'
                  }`}
                >
                  <Icon size={14} />
                  <span className={isExpanded ? 'inline' : 'hidden'}>{label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            title="Reload preview page"
            aria-label="Reload preview page"
            onClick={() => navigatePreview(activeEntry, selectedSubTab, true)}
            className={TOOLBAR_BTN_CLASS}
          >
            <RefreshCw size={14} />
          </button>

          <button
            type="button"
            title={isExpanded ? 'Exit fullscreen preview' : 'Expand preview fullscreen'}
            aria-label={isExpanded ? 'Exit fullscreen preview' : 'Expand preview fullscreen'}
            onClick={() => setIsExpanded(prev => !prev)}
            className={TOOLBAR_BTN_CLASS}
          >
            {isExpanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            <span>{isExpanded ? 'Close' : 'Expand'}</span>
          </button>
        </div>
      </div>

      {/* Page Switcher & Quick-Jump Bar */}
      <div className="grid gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            title="Previous CRM page"
            aria-label="Previous CRM page"
            onClick={() => stepPage(-1)}
            disabled={catalog.length <= 1}
            className={TOOLBAR_BTN_CLASS}
          >
            <ChevronLeft size={15} />
          </button>

          <select
            aria-label="Select CRM page to preview"
            value={activeEntry.key}
            onChange={(event) => {
              const target = catalog.find(e => e.key === event.target.value);
              if (target) navigatePreview(target);
            }}
            className="crm-saas-input flex-[1_1_11rem] min-w-0 min-h-[34px] px-2 py-1 text-[0.82rem] font-semibold border border-solid border-line"
          >
            {groupedCatalog.map(([category, items]) => (
              <optgroup key={category} label={category}>
                {items.map(item => (
                  <option key={item.key} value={item.key}>{item.label}</option>
                ))}
              </optgroup>
            ))}
          </select>

          {activeEntry.subPages.length > 0 && (
            <select
              aria-label="Select sub-page to preview"
              value={selectedSubTab || activeEntry.subPages[0]?.id || ''}
              onChange={(event) => navigatePreview(activeEntry, event.target.value)}
              className="crm-saas-input flex-[1_1_10rem] min-w-0 min-h-[34px] px-2 py-1 text-[0.82rem] border border-solid border-line"
            >
              {activeEntry.subPages.map(sub => (
                <option key={sub.id} value={sub.id}>{sub.label}</option>
              ))}
            </select>
          )}

          <button
            type="button"
            title="Next CRM page"
            aria-label="Next CRM page"
            onClick={() => stepPage(1)}
            disabled={catalog.length <= 1}
            className={TOOLBAR_BTN_CLASS}
          >
            <ChevronRight size={15} />
          </button>
        </div>

        {quickJumpEntries.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {quickJumpEntries.map((entry) => {
              const isActive = entry.key === activeEntry.key;
              return (
                <button
                  key={entry.key}
                  type="button"
                  onClick={() => navigatePreview(entry)}
                  className={`px-2.5 py-1 rounded-full border border-solid text-[0.74rem] font-semibold cursor-pointer transition-colors ${
                    isActive
                      ? 'border-accent bg-accent text-white hover:bg-accent-hover'
                      : 'border-line bg-canvas text-muted hover:bg-raised hover:text-ink'
                  }`}
                >
                  {entry.label}
                </button>
              );
            })}
          </div>
        )}

        {hasPreviewColorNote && (
          <p className="m-0 text-[0.76rem] text-muted">
            Previewing custom colors live — enable <strong>Apply across CRM</strong> to save them across CRM.
          </p>
        )}
      </div>

      {/* Real CRM Iframe Stage */}
      <div
        ref={stageRef}
        className={`relative grid w-full overflow-hidden rounded-[10px] border border-solid border-line bg-canvas ${
          fillDesktopExpanded ? 'place-items-stretch' : 'justify-items-center content-start'
        } ${isExpanded ? 'min-h-0 h-full' : 'min-h-[360px]'}`}
        style={isExpanded ? undefined : { height: scaledHeight }}
      >
        <div
          className={`relative overflow-hidden bg-white ${
            viewportMode === 'mobile' ? 'rounded-[18px]' : 'rounded-lg'
          } ${
            viewportMode === 'desktop' && !isExpanded ? 'border-0' : 'border border-solid border-line'
          } ${viewportMode !== 'desktop' ? 'shadow-[0_10px_30px_rgba(0,0,0,0.14)]' : 'shadow-none'}`}
          style={{ width: scaledWidth, height: scaledHeight }}
        >
          <iframe
            ref={iframeRef}
            title="Real CRM Live Theme Preview"
            src={iframeSrc}
            onLoad={() => {
              setIsLoading(false);
              pushThemeToIframe(previewPreferencesRef.current);
            }}
            className="border-0 block origin-top-left"
            style={{
              width: fillDesktopExpanded ? '100%' : `${vp.width}px`,
              height: fillDesktopExpanded ? '100%' : `${vp.height}px`,
              transform: fillDesktopExpanded ? 'none' : `scale(${scale})`,
            }}
          />
        </div>

        {isLoading && (
          <div
            role="status"
            className="absolute inset-0 flex items-center justify-center gap-2 bg-slate-900/15 backdrop-blur-[2px] text-white text-[0.85rem] font-semibold pointer-events-none"
          >
            <Loader2 size={18} className="animate-spin" />
            Loading live CRM page…
          </div>
        )}

        {liveRoutePath && (
          <div className="absolute right-2 bottom-2 px-2 py-0.5 rounded-md bg-slate-900/75 text-slate-50 text-[0.7rem] font-mono pointer-events-none tabular-nums">
            {liveRoutePath.replace(/[?&]theme_preview=1(&|$)/, '$1').replace(/[?&]_pv=\d+(&|$)/, '$1').replace(/[?&]$/, '')}
          </div>
        )}
      </div>
    </section>
  );
}

export default function ThemeConfig({
  themePreferences,
  onSaveTheme,
  canEdit = false,
  moduleAccess = {},
  userRole = '',
  isMasterAdmin = false,
  isThemePreview = false,
}) {
  const themeAccessContext = useMemo(
    () => ({ userRole, moduleAccess, isMasterAdmin }),
    [userRole, moduleAccess, isMasterAdmin]
  );
  const availablePresets = useMemo(
    () => getAvailableThemePresets(themeAccessContext),
    [themeAccessContext]
  );
  const saved = enforceThemeAccess(themePreferences, themeAccessContext);
  const appliedPalette = resolveThemePalette(saved);
  const savedKey = JSON.stringify(saved);
  const [edit, setEdit] = useState(null);
  const [feedback, setFeedback] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const draft = edit?.preferences ?? saved;
  const palette = resolveThemePalette(draft);
  const invalidColors = THEME_COLOR_FIELDS.filter(({ key }) => key in draft.colors && !HEX_COLOR.test(draft.colors[key]));
  const hasChanges = invalidColors.length > 0 || JSON.stringify(normalizeThemePreferences(draft)) !== savedKey;
  const lowContrast = getThemeContrastIssues(palette);
  const needsContrastFix = draft.applyAcrossCrm && lowContrast.length > 0;
  const canSave = canEdit && hasChanges && invalidColors.length === 0 && !needsContrastFix && !isSaving;
  const hasOverrides = Object.keys(draft.colors).length > 0;

  const previewPreferences = (() => {
    const validColors = {};
    for (const { key } of THEME_COLOR_FIELDS) {
      const value = draft.colors?.[key];
      if (typeof value === 'string' && HEX_COLOR.test(value)) {
        validColors[key] = value.toLowerCase();
      }
    }
    const hasValidOverrides = Object.keys(validColors).length > 0;
    return normalizeThemePreferences({
      preset: draft.preset,
      applyAcrossCrm: draft.applyAcrossCrm || hasValidOverrides,
      colors: validColors,
    });
  })();

  const hasPreviewColorNote = !draft.applyAcrossCrm && Object.keys(previewPreferences.colors).length > 0;

  const updateDraft = (preferences) => {
    const validColors = Object.values(preferences.colors).every(color => HEX_COLOR.test(color));
    const matchesSaved = validColors && JSON.stringify(normalizeThemePreferences(preferences)) === savedKey;
    setEdit(matchesSaved ? null : { source: edit?.source ?? savedKey, preferences });
    setFeedback('');
  };

  const updateColor = (key, value) => {
    updateDraft({ ...draft, colors: { ...draft.colors, [key]: value } });
  };

  const selectPreset = (preset) => {
    const colors = preset === saved.preset ? saved.colors : {};
    updateDraft({ ...draft, preset, colors });
  };

  const save = async (event) => {
    event.preventDefault();
    if (!canSave || typeof onSaveTheme !== 'function') return;

    setIsSaving(true);
    try {
      const result = await onSaveTheme(enforceThemeAccess(draft, themeAccessContext));
      const serverOk = typeof result === 'object' ? result?.serverPersisted === true : false;
      const localOk = typeof result === 'object' ? result?.localPersisted === true : Boolean(result);
      setEdit(null);
      if (serverOk) {
        setFeedback('Theme saved and applied across all sessions.');
      } else if (localOk) {
        setFeedback('Theme saved and applied in this browser.');
      } else {
        setFeedback('Theme applied for this tab. Your browser could not save the preference for next time.');
      }
    } catch {
      setFeedback('Theme could not be applied. Your changes are still available in the preview.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <section aria-labelledby="theme-config-heading" className="grid min-w-0 gap-4 content-start">

      <header className="crm-saas-card p-3 md:p-4 flex items-center gap-3">
        <span aria-hidden="true" className="grid place-items-center shrink-0 w-10 h-10 md:w-11 md:h-11 rounded-xl text-accent bg-raised border border-solid border-line">
          <Palette size={20} />
        </span>
        <div>
          <h1 id="theme-config-heading" className="m-0 mb-0.5 text-lg md:text-[1.4rem] font-bold text-ink">Theme Config</h1>
          <p className={`${DESCRIPTION_CLASS} hidden md:block`}>Choose how the CRM looks across your sessions.</p>
        </div>
      </header>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,24rem),1fr))] gap-4 items-start">
        <form onSubmit={save} className={PANEL_CLASS}>
          <div className={FIELD_CLASS}>
            <span id="theme-preset-label">Theme preset</span>
            <ThemePresetDropdown
              ariaLabelledBy="theme-preset-label"
              value={draft.preset}
              presets={availablePresets}
              disabled={!canEdit}
              onChange={selectPreset}
            />
          </div>

          <label className="flex items-start gap-2.5 p-3 border border-solid border-line rounded-xl bg-canvas cursor-pointer">
            <input
              type="checkbox"
              checked={draft.applyAcrossCrm}
              disabled={!canEdit}
              onChange={event => updateDraft({ ...draft, applyAcrossCrm: event.target.checked })}
              className="mt-0.5 m-0 border border-solid border-line-strong cursor-pointer"
            />
            <span>
              <strong className="block mb-0.5 text-[0.875rem] text-ink">Apply across CRM</strong>
              <span className={DESCRIPTION_CLASS}>Use this palette for CRM pages, tables, forms and menus. Enable this option to use custom colors.</span>
            </span>
          </label>

          <fieldset disabled={!canEdit} className="grid min-w-0 m-0 p-0 border-0 gap-2.5">
            <legend className="p-0 mb-2 font-bold text-ink text-[0.9rem]">Custom colors</legend>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-2.5">
              {THEME_COLOR_FIELDS.map(({ key, label }) => {
                const invalid = invalidColors.some(field => field.key === key);
                return (
                  <div key={key} className={FIELD_CLASS}>
                    <label htmlFor={`theme-color-${key}`}>{label}</label>
                    <div className="grid grid-cols-[2.75rem_minmax(0,1fr)] gap-1.5">
                      <input
                        type="color"
                        aria-label={`${label} color picker`}
                        value={palette[key]}
                        onChange={event => updateColor(key, event.target.value)}
                        className={`crm-saas-input w-full min-h-[42px] p-1 border border-solid border-line ${canEdit ? 'cursor-pointer' : 'cursor-default'}`}
                      />
                      <input
                        id={`theme-color-${key}`}
                        type="text"
                        value={draft.colors[key] ?? palette[key]}
                        onChange={event => updateColor(key, event.target.value)}
                        aria-invalid={invalid || undefined}
                        aria-describedby={invalid ? 'theme-color-error' : undefined}
                        maxLength={7}
                        spellCheck={false}
                        className="crm-saas-input min-w-0 min-h-[42px] px-2 py-1.5 font-mono text-[0.85rem] border border-solid border-line tabular-nums"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </fieldset>

          {invalidColors.length > 0 && <p id="theme-color-error" role="status" className={DESCRIPTION_CLASS}>Enter a six-digit hex color such as #785321.</p>}

          {lowContrast.length > 0 && (
            <div id="theme-contrast-warning" role="status" className="flex items-start gap-2.5 p-3 rounded-xl border border-solid border-amber-500/30 bg-amber-500/10 text-[0.85rem] text-ink">
              <AlertTriangle aria-hidden="true" size={16} className="shrink-0 mt-0.5 text-[var(--spc-view-warning)]" />
              <div>
                <strong>{needsContrastFix ? 'Fix contrast to save' : 'Low contrast in preview'}</strong>
                <p className={`${DESCRIPTION_CLASS} mt-0.5`}>Text pairs need at least 4.5:1 contrast when applied across CRM.</p>
                <ul className="m-0 mt-1.5 pl-4 tabular-nums">
                  {lowContrast.map(({ label, ratio }) => <li key={label}>{label} · {(Math.floor(ratio * 100) / 100).toFixed(2)}:1</li>)}
                </ul>
              </div>
            </div>
          )}

          {canEdit ? (
            <div className="sticky bottom-0 z-[5] grid gap-1.5 bg-surface pt-3 pb-1 border-t border-solid border-line">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={!canSave}
                  className="crm-saas-btn-primary inline-flex items-center justify-center gap-[0.45rem] min-h-[44px] px-3.5 py-2 text-[0.875rem] font-semibold border-0 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed"
                  style={{ background: appliedPalette.accent, color: appliedPalette.onAccent }}
                >
                  <Save aria-hidden="true" size={16} /> {isSaving ? 'Saving…' : 'Save & Apply'}
                </button>
                <button type="button" onClick={() => updateDraft({ ...draft, colors: {} })} disabled={!hasOverrides || isSaving} className={BUTTON_CLASS}>
                  <RotateCcw aria-hidden="true" size={16} /> Reset to Preset
                </button>
                {hasChanges && (
                  <button type="button" onClick={() => { setEdit(null); setFeedback(''); }} disabled={isSaving} className={BUTTON_CLASS}>
                    Discard Changes
                  </button>
                )}
              </div>
              <span role="status" className={`${DESCRIPTION_CLASS} min-h-[1.3rem]`}>
                {feedback || (hasChanges && edit?.source !== savedKey ? 'The applied theme changed while you were editing. Save your draft to use it.' : hasChanges ? 'Unsaved changes — click Save & Apply to keep them.' : '')}
              </span>
            </div>
          ) : <p className={DESCRIPTION_CLASS}>You can preview the current theme. Editing requires Theme Config edit access.</p>}
        </form>

        <RealThemePreview
          draft={draft}
          previewPreferences={previewPreferences}
          hasPreviewColorNote={hasPreviewColorNote}
          canEdit={canEdit}
          onSelectPreset={selectPreset}
          presets={availablePresets}
          moduleAccess={moduleAccess}
          userRole={userRole}
          isMasterAdmin={isMasterAdmin}
          isThemePreview={isThemePreview}
        />
      </div>
    </section>
  );
}
