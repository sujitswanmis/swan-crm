export const THEME_CONFIG_ID = 'theme-config';
export const CYBER_HUD_THEME_ID = 'theme-futuristic-hud';
export const CYBER_HUD_BLACK_THEME_ID = 'theme-cyber-hud-black';
export const CYBER_HUD_MATRIX_THEME_ID = 'theme-cyber-hud-matrix';
export const CYBER_HUD_GALAXY_THEME_ID = 'theme-cyber-hud-galaxy';
export const CYBER_HUD_THEME_IDS = [
  CYBER_HUD_THEME_ID,
  CYBER_HUD_BLACK_THEME_ID,
  CYBER_HUD_MATRIX_THEME_ID,
  CYBER_HUD_GALAXY_THEME_ID,
];
export const THEME_PREFERENCES_KEY = 'crm-theme-preferences';
export const THEME_PREFS_COOKIE_KEY = 'crm-theme-prefs';
export const LEGACY_THEME_KEY = 'crm-theme';
export const THEME_PREVIEW_QUERY_PARAM = 'theme_preview';
export const THEME_PREVIEW_MSG_READY = 'CRM_THEME_PREVIEW_READY';
export const THEME_PREVIEW_MSG_APPLY = 'CRM_THEME_PREVIEW_APPLY';
export const THEME_PREVIEW_MSG_NAVIGATE = 'CRM_THEME_PREVIEW_NAVIGATE';
export const THEME_PREVIEW_MSG_ROUTE = 'CRM_THEME_PREVIEW_ROUTE';

export const THEME_COLOR_FIELDS = [
  { key: 'canvas', label: 'Page background', css: 'canvas' },
  { key: 'surface', label: 'Cards and menus', css: 'surface' },
  { key: 'navigation', label: 'Header and sidebar', css: 'navigation' },
  { key: 'raised', label: 'Fields and raised panels', css: 'raised' },
  { key: 'text', label: 'Primary text', css: 'text' },
  { key: 'muted', label: 'Secondary text', css: 'muted' },
  { key: 'border', label: 'Borders', css: 'border' },
  { key: 'accent', label: 'Primary actions', css: 'accent' },
  { key: 'onAccent', label: 'Primary action text', css: 'on-accent' },
  { key: 'tableHeader', label: 'Table header', css: 'table-header' },
  { key: 'tableAlt', label: 'Alternate table row', css: 'table-alt' },
];

const HEX_COLOR = /^#[a-f\d]{6}$/i;
const TEXT_BACKGROUNDS = [
  ['Page', 'canvas'], ['Cards', 'surface'], ['Navigation', 'navigation'],
  ['Fields', 'raised'], ['Table header', 'tableHeader'], ['Alternate rows', 'tableAlt'],
];

function colorChannels(color) {
  return [1, 3, 5].map(index => Number.parseInt(color.slice(index, index + 2), 16));
}

function luminance(color) {
  const [red, green, blue] = colorChannels(color).map(channel => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return red * 0.2126 + green * 0.7152 + blue * 0.0722;
}

export function themeContrastRatio(first, second) {
  const a = luminance(first) + 0.05;
  const b = luminance(second) + 0.05;
  return Math.max(a, b) / Math.min(a, b);
}

export function getThemeContrastIssues(palette) {
  const pairs = [
    ...TEXT_BACKGROUNDS.map(([label, key]) => [`${label} text`, 'text', key]),
    ...TEXT_BACKGROUNDS.map(([label, key]) => [`${label} secondary text`, 'muted', key]),
    ['Primary action labels', 'onAccent', 'accent'],
  ];
  return pairs.map(([label, text, background]) => ({
    label,
    ratio: themeContrastRatio(palette[text], palette[background]),
  })).filter(({ ratio }) => ratio < 4.5);
}

function preset(id, name, icon, palette, description = '', options = {}) {
  return options.adminOnly ? { id, name, icon, palette, description, adminOnly: true } : { id, name, icon, palette, description };
}

const darkPalette = {
  canvas: '#070a12', surface: '#0e1526', text: '#f8fafc', muted: '#94a3b8',
  border: '#242a3a', accent: '#3b82f6', tableHeader: '#152038', tableAlt: '#121c32',
};

// Base values mirror the existing CSS presets. Navigation and table shades are
// explicit for the SPC palettes so they also work outside their legacy scopes.
export const THEME_PRESETS = [
  preset('default', 'Default', '🔵', {
    canvas: '#f8fafc', surface: '#ffffff', text: '#0f172a', muted: '#475569',
    border: '#e2e8f0', accent: '#4f46e5', tableHeader: '#f8fafc', tableAlt: '#ffffff',
  }, 'Clean slate & indigo (Default)'),
  preset('theme-spc-pearl', 'Pearl Light', '◈', {
    canvas: '#f6f5f2', surface: '#ffffff', navigation: '#fcfbf8', raised: '#f7f4ee',
    text: '#282521', muted: '#5f574c', border: '#e4dcd0', accent: '#785321',
    tableHeader: '#f7f4ee', tableAlt: '#fcfbf8',
  }, 'Warm sand & espresso'),
  preset('theme-spc-midnight', 'Midnight Dark', '◆', {
    canvas: '#111318', surface: '#1b1e26', navigation: '#171920', raised: '#242832',
    text: '#f4efe7', muted: '#bdb6ab', border: '#3a3d45', accent: '#dfbf81',
    tableHeader: '#242832', tableAlt: '#20232d',
  }, 'Deep charcoal & warm gold'),
  preset('theme-light', 'Light', '⚪', {
    canvas: '#f1f5f9', surface: '#ffffff', text: '#09090b', muted: '#475569',
    border: '#e2e8f0', accent: '#2563eb', tableHeader: '#e2e8f0', tableAlt: '#f8fafc',
  }, 'Crisp light gray & cobalt blue'),
  preset('theme-dark', 'Dark', '⚫', darkPalette, 'Deep midnight & electric blue'),
  preset('theme-m3-light', 'Material 3 Light', '🎨', {
    canvas: '#ebedf2', surface: '#ffffff', text: '#1a1c1e', muted: '#43474e',
    border: '#cbd5e1', accent: '#005faf', tableHeader: '#dde2ea', tableAlt: '#f4f6f9',
  }, 'Soft neutral & material blue'),
  preset('theme-m3-dark', 'Material 3 Dark', '🌌', darkPalette, 'Dark slate & material blue'),
  preset('theme-stylish-1', 'Ocean Blue', '🌊', {
    canvas: '#020617', surface: '#0f172a', text: '#f8fafc', muted: '#94a3b8',
    border: '#1e293b', accent: '#06b6d4', tableHeader: '#1e293b', tableAlt: '#0a1020',
  }, 'Deep navy & bright cyan'),
  preset('theme-stylish-2', 'Cyberpunk', '🚀', {
    canvas: '#09090b', surface: '#18181b', text: '#fafafa', muted: '#a1a1aa',
    border: '#27272a', accent: '#d946ef', tableHeader: '#27272a', tableAlt: '#111114',
  }, 'Pitch dark & neon magenta'),
  preset('theme-stylish-3', 'Emerald', '🌲', {
    canvas: '#022c22', surface: '#064e3b', text: '#ecfdf5', muted: '#a7f3d0',
    border: '#065f46', accent: '#10b981', tableHeader: '#115e59', tableAlt: '#033629',
  }, 'Deep forest green & emerald'),
  preset('theme-stylish-4', 'Royal Velvet', '👑', {
    canvas: '#2e1065', surface: '#4c1d95', text: '#f5f3ff', muted: '#ddd6fe',
    border: '#5b21b6', accent: '#f472b6', tableHeader: '#3b0764', tableAlt: '#3b1378',
  }, 'Rich royal purple & pink'),
  preset('theme-stylish-5', 'Rose Gold', '🌸', {
    canvas: '#fff1f2', surface: '#ffffff', text: '#4c0519', muted: '#881337',
    border: '#fecdd3', accent: '#e11d48', tableHeader: '#fda4af', tableAlt: '#fff5f6',
  }, 'Blush pink & rose crimson'),
  preset('theme-premium-1', 'Obsidian Gold', '👑', {
    canvas: '#121212', surface: '#1e1e1e', text: '#f5f5f5', muted: '#a3a3a3',
    border: '#333333', accent: '#d4af37', tableHeader: '#262626', tableAlt: '#161616',
  }, 'Jet black & metallic gold'),
  preset('theme-premium-2', 'Nordic Frost', '❄️', {
    canvas: '#f0f4f8', surface: '#ffffff', raised: '#e1e8ef', text: '#102a43', muted: '#364f64',
    border: '#d9e2ec', accent: '#1e3a8a', tableHeader: '#bcccdc', tableAlt: '#f0f4f8',
  }, 'Icy frost & deep navy'),
  preset('theme-premium-3', 'Crimson Executive', '🍷', {
    canvas: '#111827', surface: '#1f2937', text: '#f9fafb', muted: '#9ca3af',
    border: '#374151', accent: '#dc2626', tableHeader: '#450a0a', tableAlt: '#151d2c',
  }, 'Dark charcoal & executive red'),
  preset('theme-premium-4', 'Warm Amber', '🔥', {
    canvas: '#271c19', surface: '#382723', text: '#fffbeb', muted: '#d4d4d8',
    border: '#523b35', accent: '#f59e0b', tableHeader: '#1c120f', tableAlt: '#2a1e1b',
  }, 'Roasted espresso & warm amber'),
  preset('theme-premium-5', 'Monochrome Sleek', '🔳', {
    canvas: '#f5f5f5', surface: '#ffffff', text: '#000000', muted: '#555555',
    border: '#dddddd', accent: '#111111', tableHeader: '#e5e5e5', tableAlt: '#f5f5f5',
  }, 'Pure grayscale & stark black'),
  preset('theme-aurora', 'Midnight Aurora', '🌌', {
    canvas: '#0b0914', surface: '#120e25', text: '#f5f3ff', muted: '#a5b4fc',
    border: '#251c4a', accent: '#818cf8', tableHeader: '#0f0826', tableAlt: '#0c0919',
  }, 'Twilight violet & soft indigo'),
  preset('theme-forest', 'Forest Moss', '🍃', {
    canvas: '#080f0c', surface: '#0f1c16', text: '#f0fdf4', muted: '#a7f3d0',
    border: '#1c3328', accent: '#d4af37', tableHeader: '#07120e', tableAlt: '#0a130f',
  }, 'Dark pine & antique gold'),
  preset('theme-carbon', 'Carbon Gold', '🖤', {
    canvas: '#121315', surface: '#1a1c1e', text: '#f4f4f5', muted: '#a1a1aa',
    border: '#2d3135', accent: '#e2b13c', tableHeader: '#111315', tableAlt: '#141517',
  }, 'Graphite carbon & amber gold'),
  preset('theme-sunset', 'Sunset Crimson', '🌅', {
    canvas: '#18080f', surface: '#27101b', text: '#fff1f2', muted: '#fda4af',
    border: '#3d1a2c', accent: '#f97316', tableHeader: '#1c0510', tableAlt: '#1e0a14',
  }, 'Dark plum & sunset orange'),
  preset('theme-platina', 'Platina Clean', '🥈', {
    canvas: '#f1f5f9', surface: '#ffffff', text: '#0f172a', muted: '#475569',
    border: '#cbd5e1', accent: '#64748b', tableHeader: '#cbd5e1', tableAlt: '#f8fafc',
  }, 'Cool silver & slate gray'),
  preset(CYBER_HUD_THEME_ID, 'Cyber HUD Blue', '🔵', {
    canvas: '#050916', surface: '#0b1528', navigation: '#080f20', raised: '#12233b',
    text: '#f0f7ff', muted: '#9fb7d1', border: '#294668', accent: '#57e6fa',
    tableHeader: '#102038', tableAlt: '#0d192d',
  }, 'Midnight glass, electric cyan and violet instruments', { adminOnly: true }),
  preset(CYBER_HUD_BLACK_THEME_ID, 'Cyber HUD Black', '⚫', {
    canvas: '#000000', surface: '#0b0c0f', navigation: '#050608', raised: '#15181e',
    text: '#f8fafc', muted: '#a6b0bf', border: '#343b46', accent: '#e8eef7',
    tableHeader: '#111419', tableAlt: '#08090c',
  }, 'Pure AMOLED obsidian, graphite glass and ice-white silver HUD', { adminOnly: true }),
  preset(CYBER_HUD_MATRIX_THEME_ID, 'Cyber HUD Matrix', '🟢', {
    canvas: '#020b06', surface: '#06170e', navigation: '#031009', raised: '#0c2618',
    text: '#ecfdf3', muted: '#8fc5a6', border: '#1e4d33', accent: '#22ff88',
    tableHeader: '#092014', tableAlt: '#04140c',
  }, 'Hacker command center, deep emerald glass and neon green HUD', { adminOnly: true }),
  preset(CYBER_HUD_GALAXY_THEME_ID, 'Cyber HUD Galaxy', '🟣', {
    canvas: '#0c0518', surface: '#140a26', navigation: '#0f071d', raised: '#22133d',
    text: '#f8f2ff', muted: '#baa5d9', border: '#442b70', accent: '#e879f9',
    tableHeader: '#1b0f32', tableAlt: '#110821',
  }, 'Space station violet, cosmic plum glass and neon magenta HUD', { adminOnly: true }),
];

const presetsById = new Map(THEME_PRESETS.map(theme => [theme.id, theme]));
const ADMIN_THEME_ROLES = new Set([
  'admin',
  'tenant_admin',
  'superadmin',
  'super_admin',
  'masteradmin',
  'master_admin',
]);

export function isAdminOnlyTheme(themeId) {
  return presetsById.get(themeId)?.adminOnly === true;
}

export function canUseAdminOnlyThemes({ userRole = '', moduleAccess = null, userEmail = '', isMasterAdmin = false } = {}) {
  if (isMasterAdmin === true) return true;
  if (moduleAccess?.is_master_admin === true) return true;
  const roleLower = String(userRole || '').trim().toLowerCase();
  if (ADMIN_THEME_ROLES.has(roleLower)) return true;
  const emailLower = String(userEmail || moduleAccess?._userEmail || '').trim().toLowerCase();
  return emailLower === 'supujacreations@gmail.com';
}

export function getAvailableThemePresets(accessContext = {}) {
  if (canUseAdminOnlyThemes(accessContext)) return THEME_PRESETS;
  return THEME_PRESETS.filter(theme => !theme.adminOnly);
}

export function enforceThemeAccess(preferences, accessContext = {}, fallbackPreset = 'default') {
  const normalized = normalizeThemePreferences(preferences, fallbackPreset);
  if (!isAdminOnlyTheme(normalized.preset) || canUseAdminOnlyThemes(accessContext)) {
    return normalized;
  }
  return { ...normalized, preset: 'default' };
}

export function normalizeThemePreferences(preferences, fallbackPreset = 'default') {
  const requestedPreset = preferences?.preset ?? fallbackPreset;
  const colors = {};
  for (const { key } of THEME_COLOR_FIELDS) {
    const value = preferences?.colors?.[key];
    if (typeof value === 'string' && HEX_COLOR.test(value)) colors[key] = value.toLowerCase();
  }
  return {
    preset: presetsById.has(requestedPreset) ? requestedPreset : 'default',
    applyAcrossCrm: preferences?.applyAcrossCrm === true,
    colors,
  };
}

export function resolveThemePalette(preferences) {
  const { preset: id, colors } = normalizeThemePreferences(preferences);
  const base = presetsById.get(id).palette;
  const accent = colors.accent ?? base.accent;
  const onAccent = themeContrastRatio(accent, '#ffffff') >= themeContrastRatio(accent, '#000000')
    ? '#ffffff'
    : '#000000';
  const palette = { navigation: base.surface, raised: base.tableHeader, ...base, onAccent, ...colors };
  const accentInk = TEXT_BACKGROUNDS.every(([, key]) => themeContrastRatio(accent, palette[key]) >= 4.5)
    ? accent
    : palette.text;
  return { ...palette, accentInk };
}

export function parseThemePrefsCookie(rawValue) {
  if (typeof rawValue !== 'string' || !rawValue.trim()) return null;
  try {
    return JSON.parse(decodeURIComponent(rawValue));
  } catch {
    try {
      return JSON.parse(rawValue);
    } catch {
      return null;
    }
  }
}

function readBrowserThemePrefsCookie() {
  if (typeof document === 'undefined') return null;
  try {
    const prefix = `${THEME_PREFS_COOKIE_KEY}=`;
    const match = document.cookie
      .split('; ')
      .find(entry => entry.startsWith(prefix));
    return match ? parseThemePrefsCookie(match.slice(prefix.length)) : null;
  } catch {
    return null;
  }
}

export function readThemePreferences(storage, fallbackPreset, storageKey, fallbackPreferences = null) {
  try {
    const rawLocal = storageKey && storage ? storage.getItem(storageKey) : null;
    const savedLocal = rawLocal ? JSON.parse(rawLocal) : null;
    const cookiePrefs = readBrowserThemePrefsCookie();
    const saved = savedLocal || cookiePrefs || fallbackPreferences || null;
    const legacy = storage ? storage.getItem(LEGACY_THEME_KEY) : null;
    const preferences = normalizeThemePreferences(saved, fallbackPreferences?.preset || legacy || fallbackPreset);
    if (preferences.applyAcrossCrm && getThemeContrastIssues(resolveThemePalette(preferences)).length > 0) {
      return { ...preferences, colors: {} };
    }
    return preferences;
  } catch {
    try {
      const cookiePrefs = readBrowserThemePrefsCookie();
      const legacy = storage ? storage.getItem(LEGACY_THEME_KEY) : null;
      return normalizeThemePreferences(
        cookiePrefs || fallbackPreferences,
        fallbackPreferences?.preset || legacy || fallbackPreset
      );
    } catch {
      return normalizeThemePreferences(fallbackPreferences, fallbackPreset);
    }
  }
}

export function persistThemePreferences(preferences, storageKey) {
  const normalized = normalizeThemePreferences(preferences);
  const secureFlag = typeof window !== 'undefined' && window.location?.protocol === 'https:' ? '; Secure' : '';
  let cookiePersisted = false;

  try {
    document.cookie = `${LEGACY_THEME_KEY}=${normalized.preset}; path=/; max-age=31536000; SameSite=Lax${secureFlag}`;
    document.cookie = `${THEME_PREFS_COOKIE_KEY}=${encodeURIComponent(JSON.stringify(normalized))}; path=/; max-age=31536000; SameSite=Lax${secureFlag}`;
    cookiePersisted = true;
  } catch {
    // Browser storage can still keep the appearance preference.
  }

  try {
    if (storageKey) localStorage.setItem(storageKey, JSON.stringify(normalized));
    localStorage.setItem(LEGACY_THEME_KEY, normalized.preset);
    return !normalized.applyAcrossCrm || Boolean(storageKey) || cookiePersisted;
  } catch {
    return cookiePersisted;
  }
}

export function clearThemeCustomization(root) {
  root.removeAttribute('data-crm-custom-theme');
  for (const { css } of THEME_COLOR_FIELDS) root.style.removeProperty(`--crm-theme-${css}`);
  root.style.removeProperty('--crm-theme-surface-rgb');
  root.style.removeProperty('--crm-theme-accent-ink');
}

export function applyThemeToRoot(root, preferences) {
  const { preset: id, applyAcrossCrm } = preferences;
  const obsolete = Array.from(root.classList).filter(name => name.startsWith('theme-') && name !== id);
  if (obsolete.length) root.classList.remove(...obsolete);
  if (id !== 'default') root.classList.add(id);

  if (!applyAcrossCrm) {
    clearThemeCustomization(root);
    return;
  }

  const palette = resolveThemePalette(preferences);
  for (const { key, css } of THEME_COLOR_FIELDS) root.style.setProperty(`--crm-theme-${css}`, palette[key]);
  root.style.setProperty('--crm-theme-surface-rgb', colorChannels(palette.surface).join(', '));
  root.style.setProperty('--crm-theme-accent-ink', palette.accentInk);
  const scheme = themeContrastRatio(palette.surface, '#ffffff') > themeContrastRatio(palette.surface, '#000000') ? 'dark' : 'light';
  root.setAttribute('data-crm-custom-theme', scheme);
}
