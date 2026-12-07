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

const panelStyle = {
  display: 'grid',
  alignContent: 'start',
  gap: '1rem',
  minWidth: 0,
  padding: 'clamp(1rem, 2.5vw, 1.5rem)',
  border: '1px solid var(--border-light)',
  borderRadius: '14px',
  background: 'var(--bg-surface)',
};

const descriptionStyle = { margin: 0, color: 'var(--text-secondary)', fontSize: '.875rem', lineHeight: 1.5 };
const fieldStyle = { display: 'grid', gap: '.45rem', minWidth: 0, fontSize: '.85rem', fontWeight: 600 };
const buttonStyle = { display: 'inline-flex', alignItems: 'center', gap: '.45rem', minHeight: '44px', padding: '.55rem .9rem', fontWeight: 600 };
const toolbarBtnStyle = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '.35rem',
  minHeight: '34px',
  padding: '.3rem .6rem',
  borderRadius: '8px',
  border: '1px solid var(--border-light)',
  background: 'var(--bg-primary)',
  color: 'var(--text-primary)',
  fontSize: '.78rem',
  fontWeight: 600,
  cursor: 'pointer',
};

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
    <span aria-hidden="true" style={{ display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}>
      {colors.map((color, index) => (
        <span
          key={`${color}-${index}`}
          style={{
            width: `${size}px`,
            height: `${size}px`,
            borderRadius: '999px',
            background: color,
            border: '1.5px solid rgba(15, 23, 42, 0.22)',
            boxShadow: '0 0 0 1.5px #ffffff',
            marginLeft: index === 0 ? 0 : `-${overlap}px`,
            position: 'relative',
            zIndex: colors.length - index,
            flexShrink: 0,
          }}
        />
      ))}
    </span>
  );
}

function ThemePresetDropdown({
  value,
  onChange,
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
    () => THEME_PRESETS.find(item => item.id === value) || THEME_PRESETS[0],
    [value]
  );

  const filteredPresets = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return THEME_PRESETS;
    return THEME_PRESETS.filter(item =>
      item.name.toLowerCase().includes(query) ||
      (item.description || '').toLowerCase().includes(query) ||
      item.id.toLowerCase().includes(query) ||
      item.palette.accent.toLowerCase().includes(query)
    );
  }, [searchQuery]);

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
        const selectedIdx = THEME_PRESETS.findIndex(item => item.id === value);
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
    <div ref={containerRef} style={{ position: 'relative', minWidth: 0 }}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-labelledby={ariaLabelledBy}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={toggleOpen}
        style={{
          width: '100%',
          minHeight: compact ? '34px' : '46px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '.6rem',
          padding: compact ? '.3rem .6rem' : '.5rem .75rem',
          borderRadius: compact ? '8px' : '12px',
          border: '1px solid var(--border-light)',
          background: 'var(--bg-surface)',
          color: 'var(--text-primary)',
          fontSize: compact ? '.8rem' : '.875rem',
          textAlign: 'left',
          cursor: disabled ? 'default' : 'pointer',
          opacity: disabled ? 0.65 : 1,
        }}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: '.6rem', minWidth: 0, flex: 1 }}>
          <SwatchStack
            colors={[selectedPreset.palette.canvas, selectedPreset.palette.accent]}
            size={compact ? 16 : 20}
            overlap={compact ? 5 : 6}
          />
          <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            <strong style={{ fontWeight: 700 }}>{selectedPreset.name}</strong>
            {!compact && selectedPreset.description ? (
              <span style={{ color: 'var(--text-secondary)', fontWeight: 400 }}>
                {' '}— {selectedPreset.description}
              </span>
            ) : null}
          </span>
        </span>

        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '.45rem', flexShrink: 0 }}>
          {!compact && (
            <span
              style={{
                padding: '.15rem .45rem',
                borderRadius: '6px',
                border: '1px solid var(--border-light)',
                background: 'var(--bg-primary)',
                color: 'var(--text-secondary)',
                fontSize: '.72rem',
                fontFamily: 'monospace',
                fontWeight: 500,
              }}
            >
              {THEME_PRESETS.length} presets
            </span>
          )}
          <ChevronDown
            size={15}
            style={{
              color: 'var(--text-secondary)',
              transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)',
              transition: 'transform 150ms ease',
            }}
          />
        </span>
      </button>

      {isOpen && !disabled && (
        <div
          style={{
            position: 'absolute',
            top: 'calc(100% + 6px)',
            left: compact ? 'auto' : 0,
            right: 0,
            zIndex: 50,
            width: compact ? 'min(92vw, 360px)' : '100%',
            borderRadius: '12px',
            border: '1px solid var(--border-light)',
            background: 'var(--bg-surface)',
            boxShadow: '0 16px 40px rgba(15, 23, 42, 0.18)',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '.5rem',
              padding: '.6rem .75rem',
              borderBottom: '1px solid var(--border-light)',
              background: 'var(--bg-surface)',
            }}
          >
            <Search size={15} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(event) => {
                setSearchQuery(event.target.value);
                setHighlightedIndex(0);
              }}
              onKeyDown={handleListKeyDown}
              placeholder={`Search ${THEME_PRESETS.length} themes (e.g. Pearl Light, Ocean Blue, Cyberpunk)...`}
              aria-label="Search theme presets"
              style={{
                width: '100%',
                minWidth: 0,
                border: 0,
                outline: 'none',
                background: 'transparent',
                color: 'var(--text-primary)',
                fontSize: '.82rem',
                padding: '.15rem 0',
              }}
            />
          </div>

          <div
            role="listbox"
            aria-label="Theme presets"
            style={{ maxHeight: '320px', overflowY: 'auto' }}
          >
            {filteredPresets.length === 0 ? (
              <div style={{ padding: '1rem', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '.82rem' }}>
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
                    style={{
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '.75rem',
                      padding: '.65rem .8rem',
                      border: 0,
                      borderBottom: idx === filteredPresets.length - 1 ? 0 : '1px solid var(--border-light)',
                      background: isSelected
                        ? 'var(--bg-primary)'
                        : isHighlighted
                        ? 'var(--bg-hover, var(--bg-primary))'
                        : 'transparent',
                      color: 'var(--text-primary)',
                      textAlign: 'left',
                      cursor: 'pointer',
                    }}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '.75rem', minWidth: 0, flex: 1 }}>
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
                      <span style={{ display: 'grid', gap: '.1rem', minWidth: 0 }}>
                        <span style={{ fontSize: '.86rem', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {item.name}
                        </span>
                        {item.description ? (
                          <span style={{ fontSize: '.76rem', color: 'var(--text-secondary)', fontWeight: 400, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {item.description}
                          </span>
                        ) : null}
                      </span>
                    </span>

                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '.5rem', flexShrink: 0 }}>
                      <span style={{ fontFamily: 'monospace', fontSize: '.76rem', color: 'var(--text-secondary)', fontWeight: 500 }}>
                        {item.palette.accent}
                      </span>
                      <span style={{ width: '16px', display: 'inline-flex', justifyContent: 'center' }}>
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
      <section aria-labelledby="theme-preview-heading" style={panelStyle}>
        <div>
          <h2 id="theme-preview-heading" style={{ margin: '0 0 .25rem', fontSize: '1rem' }}>Live preview</h2>
          <p style={descriptionStyle}>Live preview is hidden inside preview mode to prevent nested frames.</p>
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

  const containerStyle = isExpanded
    ? {
        position: 'fixed',
        inset: '12px',
        zIndex: 9999,
        display: 'grid',
        gridTemplateRows: 'auto auto 1fr',
        gap: '.65rem',
        padding: '1rem',
        border: '1px solid var(--border-light)',
        borderRadius: '14px',
        background: 'var(--bg-surface)',
        boxShadow: '0 24px 64px rgba(0, 0, 0, 0.35)',
      }
    : panelStyle;

  return (
    <section aria-labelledby="theme-preview-heading" style={containerStyle}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '.6rem' }}>
        <div style={{ minWidth: 0 }}>
          <h2 id="theme-preview-heading" style={{ margin: '0 0 .15rem', fontSize: '1rem', display: 'flex', alignItems: 'center', gap: '.45rem' }}>
            Real CRM Live Preview
            <span style={{ fontSize: '.72rem', fontWeight: 600, padding: '.15rem .45rem', borderRadius: '999px', border: '1px solid var(--border-light)', background: 'var(--bg-primary)', color: 'var(--text-secondary)' }}>
              {catalog.length} pages
            </span>
          </h2>
          <p style={descriptionStyle}>
            Interactive live preview across all CRM pages. Changes stay in this preview until you save.
          </p>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '.35rem' }}>
          {isExpanded && canEdit && (
            <ThemePresetDropdown
              compact
              ariaLabel="Preview preset"
              value={draft.preset}
              onChange={onSelectPreset}
            />
          )}
          <div role="group" aria-label="Preview viewport size" style={{ display: 'inline-flex', gap: '.25rem' }}>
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
                  style={{
                    ...toolbarBtnStyle,
                    background: active ? 'var(--accent-color)' : 'var(--bg-primary)',
                    color: active ? '#ffffff' : 'var(--text-primary)',
                    borderColor: active ? 'var(--accent-color)' : 'var(--border-light)',
                  }}
                >
                  <Icon size={14} />
                  <span style={{ display: isExpanded ? 'inline' : 'none' }}>{label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            title="Reload preview page"
            aria-label="Reload preview page"
            onClick={() => navigatePreview(activeEntry, selectedSubTab, true)}
            style={toolbarBtnStyle}
          >
            <RefreshCw size={14} />
          </button>

          <button
            type="button"
            title={isExpanded ? 'Exit fullscreen preview' : 'Expand preview fullscreen'}
            aria-label={isExpanded ? 'Exit fullscreen preview' : 'Expand preview fullscreen'}
            onClick={() => setIsExpanded(prev => !prev)}
            style={toolbarBtnStyle}
          >
            {isExpanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            <span>{isExpanded ? 'Close' : 'Expand'}</span>
          </button>
        </div>
      </div>

      {/* Page Switcher & Quick-Jump Bar */}
      <div style={{ display: 'grid', gap: '.5rem' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '.4rem' }}>
          <button
            type="button"
            title="Previous CRM page"
            aria-label="Previous CRM page"
            onClick={() => stepPage(-1)}
            disabled={catalog.length <= 1}
            style={toolbarBtnStyle}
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
            style={{ flex: '1 1 11rem', minWidth: 0, minHeight: '34px', padding: '.25rem .5rem', borderRadius: '8px', fontSize: '.82rem', fontWeight: 600 }}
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
              style={{ flex: '1 1 10rem', minWidth: 0, minHeight: '34px', padding: '.25rem .5rem', borderRadius: '8px', fontSize: '.82rem' }}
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
            style={toolbarBtnStyle}
          >
            <ChevronRight size={15} />
          </button>
        </div>

        {quickJumpEntries.length > 1 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '.3rem' }}>
            {quickJumpEntries.map((entry) => {
              const isActive = entry.key === activeEntry.key;
              return (
                <button
                  key={entry.key}
                  type="button"
                  onClick={() => navigatePreview(entry)}
                  style={{
                    padding: '.22rem .55rem',
                    borderRadius: '999px',
                    border: `1px solid ${isActive ? 'var(--accent-color)' : 'var(--border-light)'}`,
                    background: isActive ? 'var(--accent-color)' : 'var(--bg-primary)',
                    color: isActive ? '#ffffff' : 'var(--text-secondary)',
                    fontSize: '.74rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {entry.label}
                </button>
              );
            })}
          </div>
        )}

        {hasPreviewColorNote && (
          <p style={{ margin: 0, fontSize: '.76rem', color: 'var(--text-secondary)' }}>
            Previewing custom colors live — enable <strong>Apply across CRM</strong> to save them across CRM.
          </p>
        )}
      </div>

      {/* Real CRM Iframe Stage */}
      <div
        ref={stageRef}
        style={{
          position: 'relative',
          display: 'grid',
          placeItems: fillDesktopExpanded ? 'stretch' : 'start center',
          width: '100%',
          minHeight: isExpanded ? 0 : '360px',
          height: isExpanded ? '100%' : scaledHeight,
          overflow: 'hidden',
          borderRadius: '10px',
          border: '1px solid var(--border-light)',
          background: 'var(--bg-primary)',
        }}
      >
        <div
          style={{
            position: 'relative',
            width: scaledWidth,
            height: scaledHeight,
            overflow: 'hidden',
            borderRadius: viewportMode === 'mobile' ? '18px' : '8px',
            border: viewportMode === 'desktop' && !isExpanded ? 'none' : '1px solid var(--border-light)',
            boxShadow: viewportMode !== 'desktop' ? '0 10px 30px rgba(0, 0, 0, 0.14)' : 'none',
            background: '#ffffff',
          }}
        >
          <iframe
            ref={iframeRef}
            title="Real CRM Live Theme Preview"
            src={iframeSrc}
            onLoad={() => {
              setIsLoading(false);
              pushThemeToIframe(previewPreferencesRef.current);
            }}
            style={{
              width: fillDesktopExpanded ? '100%' : `${vp.width}px`,
              height: fillDesktopExpanded ? '100%' : `${vp.height}px`,
              border: 0,
              display: 'block',
              transform: fillDesktopExpanded ? 'none' : `scale(${scale})`,
              transformOrigin: 'top left',
            }}
          />
        </div>

        {isLoading && (
          <div
            role="status"
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '.5rem',
              background: 'rgba(15, 23, 42, 0.16)',
              backdropFilter: 'blur(2px)',
              color: '#ffffff',
              fontSize: '.85rem',
              fontWeight: 600,
              pointerEvents: 'none',
            }}
          >
            <Loader2 size={18} style={{ animation: 'spin 1s linear infinite' }} />
            Loading live CRM page…
          </div>
        )}

        {liveRoutePath && (
          <div
            style={{
              position: 'absolute',
              right: '8px',
              bottom: '8px',
              padding: '.18rem .5rem',
              borderRadius: '6px',
              background: 'rgba(15, 23, 42, 0.72)',
              color: '#f8fafc',
              fontSize: '.7rem',
              fontFamily: 'monospace',
              pointerEvents: 'none',
            }}
          >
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
  const saved = normalizeThemePreferences(themePreferences);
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
      const result = await onSaveTheme(normalizeThemePreferences(draft));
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
    <section aria-labelledby="theme-config-heading" style={{ display: 'grid', gap: '1.25rem', alignContent: 'start', padding: 'clamp(.8rem, 2.5vw, 1.75rem)', minWidth: 0, background: 'var(--bg-primary)' }}>
      <header style={{ display: 'flex', alignItems: 'center', gap: '.75rem' }}>
        <span aria-hidden="true" style={{ display: 'grid', placeItems: 'center', flexShrink: 0, width: '2.75rem', height: '2.75rem', borderRadius: '12px', color: 'var(--accent-color)', background: 'var(--bg-surface)', border: '1px solid var(--border-light)' }}>
          <Palette size={20} />
        </span>
        <div>
          <h1 id="theme-config-heading" style={{ margin: '0 0 .2rem', fontSize: '1.4rem' }}>Theme Config</h1>
          <p style={descriptionStyle}>Choose how the CRM looks across your sessions.</p>
        </div>
      </header>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 24rem), 1fr))',
          gap: '1rem',
          alignItems: 'start',
        }}
      >
        <form onSubmit={save} style={panelStyle}>
          <div style={fieldStyle}>
            <span id="theme-preset-label">Theme preset</span>
            <ThemePresetDropdown
              ariaLabelledBy="theme-preset-label"
              value={draft.preset}
              disabled={!canEdit}
              onChange={selectPreset}
            />
          </div>

          <label style={{ display: 'flex', alignItems: 'start', gap: '.65rem', padding: '.8rem', border: '1px solid var(--border-light)', borderRadius: '8px', background: 'var(--bg-primary)' }}>
            <input type="checkbox" checked={draft.applyAcrossCrm} disabled={!canEdit} onChange={event => updateDraft({ ...draft, applyAcrossCrm: event.target.checked })} style={{ margin: '.2rem 0 0' }} />
            <span>
              <strong style={{ display: 'block', marginBottom: '.15rem', fontSize: '.875rem' }}>Apply across CRM</strong>
              <span style={descriptionStyle}>Use this palette for CRM pages, tables, forms and menus. Enable this option to use custom colors.</span>
            </span>
          </label>

          <fieldset disabled={!canEdit} style={{ display: 'grid', minWidth: 0, margin: 0, padding: 0, border: 0, gap: '.65rem' }}>
            <legend style={{ padding: 0, marginBottom: '.5rem', fontWeight: 700 }}>Custom colors</legend>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 9rem), 1fr))', gap: '.65rem' }}>
              {THEME_COLOR_FIELDS.map(({ key, label }) => {
                const invalid = invalidColors.some(field => field.key === key);
                return (
                  <div key={key} style={fieldStyle}>
                    <label htmlFor={`theme-color-${key}`}>{label}</label>
                    <div style={{ display: 'grid', gridTemplateColumns: '2.75rem minmax(0, 1fr)', gap: '.4rem' }}>
                      <input type="color" aria-label={`${label} color picker`} value={palette[key]} onChange={event => updateColor(key, event.target.value)} style={{ width: '100%', minHeight: '42px', padding: '.2rem', cursor: canEdit ? 'pointer' : 'default' }} />
                      <input id={`theme-color-${key}`} type="text" value={draft.colors[key] ?? palette[key]} onChange={event => updateColor(key, event.target.value)} aria-invalid={invalid || undefined} aria-describedby={invalid ? 'theme-color-error' : undefined} maxLength={7} spellCheck={false} style={{ minWidth: 0, minHeight: '42px', padding: '.45rem', fontFamily: 'monospace' }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </fieldset>

          {invalidColors.length > 0 && <p id="theme-color-error" role="status" style={descriptionStyle}>Enter a six-digit hex color such as #785321.</p>}

          {lowContrast.length > 0 && (
            <div id="theme-contrast-warning" role="status" style={{ display: 'flex', alignItems: 'start', gap: '.55rem', padding: '.75rem', borderRadius: '8px', border: '1px solid var(--border-light)', background: 'var(--bg-primary)', fontSize: '.85rem' }}>
              <AlertTriangle aria-hidden="true" size={16} style={{ flexShrink: 0 }} />
              <div>
                <strong>{needsContrastFix ? 'Fix contrast to save' : 'Low contrast in preview'}</strong>
                <p style={{ ...descriptionStyle, marginTop: '.2rem' }}>Text pairs need at least 4.5:1 contrast when applied across CRM.</p>
                <ul style={{ margin: '.35rem 0 0', paddingInlineStart: '1.1rem' }}>
                  {lowContrast.map(({ label, ratio }) => <li key={label}>{label} · {(Math.floor(ratio * 100) / 100).toFixed(2)}:1</li>)}
                </ul>
              </div>
            </div>
          )}

          {canEdit ? (
            <div
              style={{
                position: 'sticky',
                bottom: 0,
                zIndex: 5,
                display: 'grid',
                gap: '.45rem',
                background: 'var(--bg-surface)',
                paddingTop: '.75rem',
                paddingBottom: '.25rem',
                borderTop: '1px solid var(--border-light)',
              }}
            >
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '.5rem' }}>
                <button type="submit" disabled={!canSave} style={{ ...buttonStyle, background: appliedPalette.accent, color: appliedPalette.onAccent, opacity: canSave ? 1 : .55 }}><Save aria-hidden="true" size={16} /> {isSaving ? 'Saving…' : 'Save & Apply'}</button>
                <button type="button" onClick={() => updateDraft({ ...draft, colors: {} })} disabled={!hasOverrides || isSaving} style={buttonStyle}><RotateCcw aria-hidden="true" size={16} /> Reset to Preset</button>
                {hasChanges && <button type="button" onClick={() => { setEdit(null); setFeedback(''); }} disabled={isSaving} style={buttonStyle}>Discard Changes</button>}
              </div>
              <span role="status" style={{ ...descriptionStyle, minHeight: '1.3rem' }}>
                {feedback || (hasChanges && edit?.source !== savedKey ? 'The applied theme changed while you were editing. Save your draft to use it.' : hasChanges ? 'Unsaved changes — click Save & Apply to keep them.' : '')}
              </span>
            </div>
          ) : <p style={descriptionStyle}>You can preview the current theme. Editing requires Theme Config edit access.</p>}
        </form>

        <RealThemePreview
          draft={draft}
          previewPreferences={previewPreferences}
          hasPreviewColorNote={hasPreviewColorNote}
          canEdit={canEdit}
          onSelectPreset={selectPreset}
          moduleAccess={moduleAccess}
          userRole={userRole}
          isMasterAdmin={isMasterAdmin}
          isThemePreview={isThemePreview}
        />
      </div>
    </section>
  );
}
