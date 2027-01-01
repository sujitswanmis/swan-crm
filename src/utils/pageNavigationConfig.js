/**
 * Shared Page Navigation Rules configuration utility (PC / Tablet / Mobile).
 * Backwards-compatible with legacy flat `{ pageNumberingJump, defaultPageSize, availablePageSizes }`
 * stored in `global_role_permissions` (`id = 'crm_page_navigation_config'`) and `localStorage.crmPageNavSettings`.
 */

export const DEVICE_KEYS = ['pc', 'tablet', 'mobile'];
export const ALL_PAGE_SIZE = 100000;
export const MAX_NUMERIC_PAGE_SIZE = 50000;
export const PAGE_SIZE_PRESETS = [3, 5, 10, 15, 20, 25, 50, 100, 500, 1000];
export const DEFAULT_PAGE_SIZE_LIST = [3, 5, 10, 15, 20, 50, 100, 500, 1000];
export const DEFAULT_AVAILABLE_PAGE_SIZES = DEFAULT_PAGE_SIZE_LIST.join(', ');
export const PAGINATION_STYLES = ['window', 'ellipsis'];

export const DEVICE_META = {
  pc: {
    key: 'pc',
    label: 'PC / Desktop',
    shortLabel: 'PC',
    range: '≥ 1024px',
    minJump: 1,
    maxJump: 15,
    previewWidth: '100%',
    previewWidths: [
      { id: '1024', label: '1024px', value: '1024px' },
      { id: '1280', label: '1280px', value: '1280px' },
      { id: 'full', label: '100%', value: '100%' },
    ],
  },
  tablet: {
    key: 'tablet',
    label: 'Tablet',
    shortLabel: 'Tablet',
    range: '768–1023px',
    minJump: 1,
    maxJump: 7,
    previewWidth: '768px',
    previewWidths: [
      { id: '768', label: '768px', value: '768px' },
      { id: '834', label: '834px', value: '834px' },
    ],
  },
  mobile: {
    key: 'mobile',
    label: 'Mobile',
    shortLabel: 'Mobile',
    range: '< 768px',
    minJump: 1,
    maxJump: 3,
    previewWidth: '390px',
    previewWidths: [
      { id: '360', label: '360px', value: '360px' },
      { id: '390', label: '390px', value: '390px' },
      { id: '412', label: '412px', value: '412px' },
    ],
  },
};

export const RECOMMENDED_PAGE_NAV_DEVICES = {
  pc: {
    pageNumberingJump: 3,
    availablePageSizes: '3, 5, 10, 15, 20, 50, 100, 500, 1000',
    defaultPageSize: '15',
    allowAllOption: true,
    showPageJumpInput: true,
    showRecordRange: true,
    stickyBottom: true,
    showFirstLast: true,
    paginationStyle: 'window',
    mobileTwoRowLayout: true,
  },
  tablet: {
    pageNumberingJump: 2,
    availablePageSizes: '5, 10, 15, 20, 50, 100',
    defaultPageSize: '15',
    allowAllOption: true,
    showPageJumpInput: true,
    showRecordRange: true,
    stickyBottom: true,
    showFirstLast: true,
    paginationStyle: 'window',
    mobileTwoRowLayout: true,
  },
  mobile: {
    pageNumberingJump: 1,
    availablePageSizes: '5, 10, 15, 20, 50',
    defaultPageSize: '15',
    allowAllOption: false,
    showPageJumpInput: true,
    showRecordRange: true,
    stickyBottom: true,
    showFirstLast: false,
    paginationStyle: 'window',
    mobileTwoRowLayout: true,
  },
};

export const PAGE_NAV_PROFILES = [
  {
    id: 'balanced',
    label: 'Balanced',
    description: 'Clean defaults for every screen',
    devices: {
      pc: { ...RECOMMENDED_PAGE_NAV_DEVICES.pc },
      tablet: { ...RECOMMENDED_PAGE_NAV_DEVICES.tablet },
      mobile: { ...RECOMMENDED_PAGE_NAV_DEVICES.mobile },
    },
  },
  {
    id: 'power',
    label: 'Power User',
    description: 'Wider jumps, First/Last & ellipsis',
    devices: {
      pc: {
        pageNumberingJump: 7,
        availablePageSizes: '10, 15, 25, 50, 100, 500, 1000',
        defaultPageSize: '50',
        allowAllOption: true,
        showPageJumpInput: true,
        showRecordRange: true,
        stickyBottom: true,
        showFirstLast: true,
        paginationStyle: 'ellipsis',
        mobileTwoRowLayout: true,
      },
      tablet: {
        pageNumberingJump: 3,
        availablePageSizes: '10, 15, 25, 50, 100',
        defaultPageSize: '25',
        allowAllOption: true,
        showPageJumpInput: true,
        showRecordRange: true,
        stickyBottom: true,
        showFirstLast: true,
        paginationStyle: 'ellipsis',
        mobileTwoRowLayout: true,
      },
      mobile: {
        pageNumberingJump: 2,
        availablePageSizes: '5, 10, 15, 20, 50, 100',
        defaultPageSize: '15',
        allowAllOption: false,
        showPageJumpInput: true,
        showRecordRange: true,
        stickyBottom: true,
        showFirstLast: true,
        paginationStyle: 'ellipsis',
        mobileTwoRowLayout: true,
      },
    },
  },
  {
    id: 'compact',
    label: 'Compact / Fast',
    description: 'Minimal buttons & lighter loads',
    devices: {
      pc: {
        pageNumberingJump: 3,
        availablePageSizes: '5, 10, 15, 20, 50',
        defaultPageSize: '10',
        allowAllOption: false,
        showPageJumpInput: true,
        showRecordRange: true,
        stickyBottom: true,
        showFirstLast: false,
        paginationStyle: 'window',
        mobileTwoRowLayout: true,
      },
      tablet: {
        pageNumberingJump: 2,
        availablePageSizes: '5, 10, 15, 20',
        defaultPageSize: '10',
        allowAllOption: false,
        showPageJumpInput: false,
        showRecordRange: true,
        stickyBottom: true,
        showFirstLast: false,
        paginationStyle: 'window',
        mobileTwoRowLayout: true,
      },
      mobile: {
        pageNumberingJump: 1,
        availablePageSizes: '5, 10, 15, 20',
        defaultPageSize: '10',
        allowAllOption: false,
        showPageJumpInput: false,
        showRecordRange: true,
        stickyBottom: true,
        showFirstLast: false,
        paginationStyle: 'window',
        mobileTwoRowLayout: true,
      },
    },
  },
];

export function getRecommendedPageNavSettings() {
  return normalizePageNavSettings({
    pageNumberingJump: RECOMMENDED_PAGE_NAV_DEVICES.pc.pageNumberingJump,
    availablePageSizes: RECOMMENDED_PAGE_NAV_DEVICES.pc.availablePageSizes,
    defaultPageSize: RECOMMENDED_PAGE_NAV_DEVICES.pc.defaultPageSize,
    devices: {
      pc: { ...RECOMMENDED_PAGE_NAV_DEVICES.pc },
      tablet: { ...RECOMMENDED_PAGE_NAV_DEVICES.tablet },
      mobile: { ...RECOMMENDED_PAGE_NAV_DEVICES.mobile },
    },
  });
}

export function getViewportDevice(width) {
  const w = typeof width === 'number'
    ? width
    : (typeof window !== 'undefined' ? window.innerWidth : 1280);
  if (w < 768) return 'mobile';
  if (w < 1024) return 'tablet';
  return 'pc';
}

export function clampJump(value, device = 'pc', fallback) {
  const meta = DEVICE_META[device] || DEVICE_META.pc;
  const defaultJump = fallback ?? RECOMMENDED_PAGE_NAV_DEVICES[meta.key].pageNumberingJump;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || Number.isNaN(parsed)) return defaultJump;
  return Math.min(meta.maxJump, Math.max(meta.minJump, parsed));
}

export function parsePageSizes(raw, fallback = DEFAULT_PAGE_SIZE_LIST) {
  const tokens = Array.isArray(raw)
    ? raw
    : (typeof raw === 'string' ? raw.split(',') : []);
  const parsed = [];
  for (const token of tokens) {
    const trimmed = String(token ?? '').trim();
    if (!trimmed || trimmed.toLowerCase() === 'all') continue;
    const n = Number.parseInt(trimmed, 10);
    if (Number.isInteger(n) && n > 0 && n <= MAX_NUMERIC_PAGE_SIZE) {
      parsed.push(n);
    }
  }
  const uniqueSorted = Array.from(new Set(parsed)).sort((a, b) => a - b);
  return uniqueSorted.length > 0 ? uniqueSorted : [...fallback];
}

export function formatPageSizes(sizes) {
  return parsePageSizes(sizes).join(', ');
}

export function normalizeDefaultPageSize(value, allowAllOption = true, fallback = '15') {
  const raw = String(value ?? '').trim();
  if (raw.toLowerCase() === 'all' || Number(raw) === ALL_PAGE_SIZE) {
    if (allowAllOption) return 'All';
    const fb = String(fallback ?? '15').trim();
    if (fb.toLowerCase() !== 'all') {
      const fbNum = Number.parseInt(fb, 10);
      if (Number.isInteger(fbNum) && fbNum > 0 && fbNum <= MAX_NUMERIC_PAGE_SIZE) {
        return String(fbNum);
      }
    }
    return '15';
  }
  const n = Number.parseInt(raw, 10);
  if (Number.isInteger(n) && n > 0 && n <= MAX_NUMERIC_PAGE_SIZE) {
    return String(n);
  }
  return normalizeDefaultPageSize(fallback, allowAllOption, '15');
}

function toBoolean(value, fallback) {
  return typeof value === 'boolean' ? value : fallback;
}

function toPaginationStyle(value, fallback = 'window') {
  return PAGINATION_STYLES.includes(value) ? value : fallback;
}

export function normalizeDeviceConfig(rawDevice, device, fallbackDevice) {
  const meta = DEVICE_META[device] || DEVICE_META.pc;
  const fb = fallbackDevice || RECOMMENDED_PAGE_NAV_DEVICES[meta.key];
  const src = rawDevice && typeof rawDevice === 'object' ? rawDevice : {};
  const allowAllOption = toBoolean(src.allowAllOption, fb.allowAllOption);
  const sizesArray = parsePageSizes(src.availablePageSizes ?? fb.availablePageSizes, parsePageSizes(fb.availablePageSizes));
  const defaultPageSize = normalizeDefaultPageSize(src.defaultPageSize ?? fb.defaultPageSize, allowAllOption, fb.defaultPageSize);
  return {
    pageNumberingJump: clampJump(src.pageNumberingJump ?? fb.pageNumberingJump, meta.key, fb.pageNumberingJump),
    availablePageSizes: sizesArray.join(', '),
    defaultPageSize,
    allowAllOption,
    showPageJumpInput: toBoolean(src.showPageJumpInput, fb.showPageJumpInput),
    showRecordRange: toBoolean(src.showRecordRange, fb.showRecordRange),
    stickyBottom: toBoolean(src.stickyBottom, fb.stickyBottom),
    showFirstLast: toBoolean(src.showFirstLast, fb.showFirstLast),
    paginationStyle: toPaginationStyle(src.paginationStyle, fb.paginationStyle),
    mobileTwoRowLayout: toBoolean(src.mobileTwoRowLayout, fb.mobileTwoRowLayout),
  };
}

export function normalizePageNavSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const rawDevices = src.devices && typeof src.devices === 'object' ? src.devices : null;

  const legacySizesArray = parsePageSizes(
    src.availablePageSizes ?? DEFAULT_AVAILABLE_PAGE_SIZES,
    DEFAULT_PAGE_SIZE_LIST
  );
  const legacyDefault = normalizeDefaultPageSize(src.defaultPageSize ?? '15', true, '15');
  const legacyJump = clampJump(src.pageNumberingJump ?? 7, 'pc', 7);

  const pcFallback = {
    ...RECOMMENDED_PAGE_NAV_DEVICES.pc,
    pageNumberingJump: legacyJump,
    availablePageSizes: legacySizesArray.join(', '),
    defaultPageSize: legacyDefault,
  };

  const tabletSafeSizes = legacySizesArray.filter(n => n <= 500);
  const tabletFallback = {
    ...RECOMMENDED_PAGE_NAV_DEVICES.tablet,
    pageNumberingJump: Math.min(2, legacyJump),
    availablePageSizes: (tabletSafeSizes.length > 0 ? tabletSafeSizes : parsePageSizes(RECOMMENDED_PAGE_NAV_DEVICES.tablet.availablePageSizes)).join(', '),
    defaultPageSize: legacyDefault === 'All' || Number(legacyDefault) > 100 ? '15' : legacyDefault,
  };

  const mobileSafeSizes = legacySizesArray.filter(n => n <= 100);
  const mobileFallback = {
    ...RECOMMENDED_PAGE_NAV_DEVICES.mobile,
    pageNumberingJump: 1,
    availablePageSizes: (mobileSafeSizes.length > 0 ? mobileSafeSizes : parsePageSizes(RECOMMENDED_PAGE_NAV_DEVICES.mobile.availablePageSizes)).join(', '),
    defaultPageSize: legacyDefault === 'All' || Number(legacyDefault) > 100 ? '15' : legacyDefault,
    allowAllOption: false,
  };

  const pc = normalizeDeviceConfig(rawDevices?.pc, 'pc', pcFallback);
  const tablet = normalizeDeviceConfig(rawDevices?.tablet, 'tablet', tabletFallback);
  const mobile = normalizeDeviceConfig(rawDevices?.mobile, 'mobile', mobileFallback);

  return {
    // Mirror PC values at the top level for 100% backwards compatibility with legacy readers
    pageNumberingJump: pc.pageNumberingJump,
    availablePageSizes: pc.availablePageSizes,
    defaultPageSize: pc.defaultPageSize,
    devices: { pc, tablet, mobile },
  };
}

export function pageSizeToNumber(value, fallback = 15) {
  if (String(value ?? '').trim().toLowerCase() === 'all') return ALL_PAGE_SIZE;
  const n = Number(value);
  if (Number.isFinite(n) && n > 0) return Math.floor(n);
  return fallback;
}

export function resolvePageNavForDevice(rawSettings, device) {
  const activeDevice = DEVICE_KEYS.includes(device) ? device : getViewportDevice();
  const normalized = normalizePageNavSettings(rawSettings);
  const cfg = normalized.devices[activeDevice];
  const availablePageSizesArray = parsePageSizes(cfg.availablePageSizes);
  return {
    device: activeDevice,
    pageJump: cfg.pageNumberingJump,
    availablePageSizes: cfg.availablePageSizes,
    availablePageSizesArray,
    defaultPageSize: cfg.defaultPageSize,
    defaultPageSizeNumber: pageSizeToNumber(cfg.defaultPageSize, 15),
    allowAllOption: cfg.allowAllOption,
    showPageJumpInput: cfg.showPageJumpInput,
    showRecordRange: cfg.showRecordRange,
    stickyBottom: cfg.stickyBottom,
    showFirstLast: cfg.showFirstLast,
    paginationStyle: cfg.paginationStyle,
    mobileTwoRowLayout: cfg.mobileTwoRowLayout,
  };
}

export function buildPageSizeOptions(availableSizesArray, { allowAllOption = true, currentPageSize } = {}) {
  const parsed = parsePageSizes(availableSizesArray);
  const set = new Set(parsed);
  if (Number.isFinite(currentPageSize) && currentPageSize > 0 && currentPageSize !== ALL_PAGE_SIZE) {
    set.add(Math.floor(currentPageSize));
  }
  const sorted = Array.from(set).sort((a, b) => a - b);
  if (allowAllOption) sorted.push(ALL_PAGE_SIZE);
  return sorted;
}

/**
 * Estimates minimum button width from the actual widest visible page number
 * (so pages 1–9 never reserve 5-digit width when totalPages = 10,944).
 */
export function estimatePageButtonWidth({ currentPage = 1, totalPages = 1, pageJump = 3, paginationStyle = 'window' } = {}) {
  const jump = Math.max(1, Math.floor(pageJump) || 3);
  const approxMaxVisible = Math.min(totalPages, Math.max(1, currentPage + jump));
  const maxDigits = paginationStyle === 'ellipsis'
    ? Math.max(String(approxMaxVisible).length, Math.min(String(totalPages).length, 4))
    : String(approxMaxVisible).length;
  return maxDigits <= 2 ? 34 : Math.max(34, Math.ceil(maxDigits * 8.5 + 12));
}

/**
 * Computes rendered page items (`{ type: 'page', page }` or `{ type: 'ellipsis', key }`)
 * honoring configured `pageJump`, available `capacity`, and `paginationStyle` (`window` | `ellipsis`).
 */
export function computePageItems({
  currentPage = 1,
  totalPages = 1,
  pageJump = 3,
  capacity = 7,
  paginationStyle = 'window',
} = {}) {
  const safeTotal = Math.max(1, Math.floor(totalPages) || 1);
  const safeCurrent = Math.min(safeTotal, Math.max(1, Math.floor(currentPage) || 1));
  const jump = Math.max(1, Math.floor(pageJump) || 3);
  const maxSlots = Math.max(1, Math.floor(capacity) || 1);
  const configuredCount = Math.min(safeTotal, 2 * jump + 1);

  const buildWindow = (slotCap) => {
    const count = Math.min(safeTotal, slotCap, configuredCount);
    const first = Math.max(1, Math.min(safeCurrent - Math.floor(count / 2), safeTotal - count + 1));
    const items = Array.from({ length: count }, (_, offset) => ({
      type: 'page',
      page: first + offset,
    }));
    return {
      items,
      visiblePageCount: count,
      configuredPageCount: configuredCount,
      autoFitted: count < configuredCount,
    };
  };

  if (paginationStyle !== 'ellipsis' || maxSlots < 5 || safeTotal <= Math.min(maxSlots, configuredCount)) {
    return buildWindow(maxSlots);
  }

  let start = Math.max(2, safeCurrent - jump);
  let end = Math.min(safeTotal - 1, safeCurrent + jump);

  if (safeCurrent <= jump + 2) {
    end = Math.min(safeTotal - 1, 2 * jump + 2);
  }
  if (safeCurrent >= safeTotal - jump - 1) {
    start = Math.max(2, safeTotal - 2 * jump - 1);
  }

  const assemble = (s, e) => {
    const out = [{ type: 'page', page: 1 }];
    if (s > 3) {
      out.push({ type: 'ellipsis', key: 'left' });
    } else if (s === 3) {
      out.push({ type: 'page', page: 2 });
    }
    for (let p = s; p <= e; p += 1) {
      out.push({ type: 'page', page: p });
    }
    if (e < safeTotal - 2) {
      out.push({ type: 'ellipsis', key: 'right' });
    } else if (e === safeTotal - 2) {
      out.push({ type: 'page', page: safeTotal - 1 });
    }
    if (safeTotal > 1) out.push({ type: 'page', page: safeTotal });
    return out;
  };

  let items = assemble(start, end);
  // Trim outer window edges symmetrically until all items fit cleanly within maxSlots
  while (items.length > maxSlots && (start < safeCurrent || end > safeCurrent)) {
    const leftDist = safeCurrent - start;
    const rightDist = end - safeCurrent;
    if (rightDist >= leftDist && end > safeCurrent) {
      end -= 1;
    } else if (start < safeCurrent) {
      start += 1;
    } else {
      break;
    }
    items = assemble(start, end);
  }

  // Safety guard: if anchors + ellipses still overflow tiny strip, fall back to clean centered window
  if (items.length > maxSlots) {
    return buildWindow(maxSlots);
  }

  const visiblePageCount = items.filter(it => it.type === 'page').length;
  return {
    items,
    visiblePageCount,
    configuredPageCount: configuredCount,
    autoFitted: visiblePageCount < configuredCount,
  };
}

export function readStoredPageNavRaw() {
  if (typeof window === 'undefined') return null;
  try {
    const direct = localStorage.getItem('crmPageNavSettings');
    if (direct) return JSON.parse(direct);
    const crmConfig = JSON.parse(localStorage.getItem('crm_config') || '{}');
    if (crmConfig?.pageNavSettings && typeof crmConfig.pageNavSettings === 'object') {
      return crmConfig.pageNavSettings;
    }
  } catch { /* Safe fallback when storage is unavailable or malformed. */ }
  return null;
}

export function readStoredPageNavSettings() {
  const raw = readStoredPageNavRaw();
  return { hasStored: Boolean(raw), settings: normalizePageNavSettings(raw) };
}

export function validatePageNavSettings(settings) {
  const errors = { pc: [], tablet: [], mobile: [] };
  const devices = settings?.devices || {};
  for (const key of DEVICE_KEYS) {
    const meta = DEVICE_META[key];
    const cfg = devices[key] || {};
    const jumpRaw = cfg.pageNumberingJump;
    const jumpNum = Number.parseInt(jumpRaw, 10);
    if (jumpRaw === '' || !Number.isFinite(jumpNum) || jumpNum < meta.minJump || jumpNum > meta.maxJump) {
      errors[key].push(`Page jump must be between ${meta.minJump} and ${meta.maxJump}.`);
    }
    const rawTokens = String(cfg.availablePageSizes ?? '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);
    const numericTokens = rawTokens.filter(t => t.toLowerCase() !== 'all');
    const invalidTokens = numericTokens.filter(t => !/^\d+$/.test(t) || Number(t) < 1 || Number(t) > MAX_NUMERIC_PAGE_SIZE);
    if (invalidTokens.length > 0) {
      errors[key].push(`Invalid page size(s): ${invalidTokens.join(', ')} (use 1–${MAX_NUMERIC_PAGE_SIZE}).`);
    }
    if (numericTokens.length === 0 || parsePageSizes(cfg.availablePageSizes, []).length === 0) {
      errors[key].push('Enter at least one valid numeric page size.');
    }
    const defRaw = String(cfg.defaultPageSize ?? '').trim();
    if (!defRaw) {
      errors[key].push('Default records per page is required.');
    } else if (defRaw.toLowerCase() === 'all') {
      if (!cfg.allowAllOption) {
        errors[key].push('Enable "Allow All option" before setting default to All.');
      }
    } else if (!/^\d+$/.test(defRaw) || Number(defRaw) < 1 || Number(defRaw) > MAX_NUMERIC_PAGE_SIZE) {
      errors[key].push(`Default records must be All or a number between 1 and ${MAX_NUMERIC_PAGE_SIZE}.`);
    }
  }
  const valid = DEVICE_KEYS.every(k => errors[k].length === 0);
  return { valid, errors };
}

export function copyPcToOtherDevices(settings) {
  const normalized = normalizePageNavSettings(settings);
  const pc = normalized.devices.pc;
  return normalizePageNavSettings({
    ...normalized,
    devices: {
      pc: { ...pc },
      tablet: {
        ...pc,
        pageNumberingJump: clampJump(pc.pageNumberingJump, 'tablet'),
      },
      mobile: {
        ...pc,
        pageNumberingJump: clampJump(pc.pageNumberingJump, 'mobile'),
      },
    },
  });
}
