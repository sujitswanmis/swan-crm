export const SPC_MODULE_DEEPLINK_EVENT = 'spc_module_deeplink';
const STORAGE_PREFIX = 'spc_deeplink_';

/**
 * Builds a clean relative CRM notification URL with query parameters while preserving
 * any query parameters already present on basePath (e.g. '/channel_ops?tab=complaints').
 */
export function buildNotificationUrl(basePath = '/home', params = {}) {
  const cleanBase = String(basePath || '/home').trim() || '/home';
  const normalizedBase = cleanBase.startsWith('/') ? cleanBase : `/${cleanBase}`;
  const [pathnamePart, existingQuery = ''] = normalizedBase.split('?');
  const search = new URLSearchParams(existingQuery);

  if (params && typeof params === 'object') {
    for (const [k, rawVal] of Object.entries(params)) {
      if (rawVal === undefined || rawVal === null) continue;
      const val = String(rawVal).trim();
      if (!val) continue;
      search.set(k, val);
    }
  }

  const qs = search.toString();
  return qs ? `${pathnamePart}?${qs}` : pathnamePart;
}

/**
 * Extracts canonical S01..S08 stage code from any lead status label or prefix.
 * Defaults to 'S01' when unrecognized (e.g. 'NEW').
 */
export function mapLeadStatusToStageCode(rawStatus = '') {
  const value = String(rawStatus || '').trim();
  if (!value) return 'S01';

  const numbered = value.match(/^(?:stage\s*)?(?:S)?0?([1-8])(?:\s*[-;:>]|$)/i);
  if (numbered) {
    return `S0${numbered[1]}`;
  }
  const anywhere = value.match(/\bS0?([1-8])\b/i);
  if (anywhere) {
    return `S0${anywhere[1]}`;
  }
  if (/transfer\s*to\s*party/i.test(value)) return 'S08';
  if (/converted|order\s*received|closed|won|lost|dropped|junk/i.test(value)) return 'S07';
  if (/negotiat/i.test(value)) return 'S06';
  if (/follow[\s-]*up|callback|demo/i.test(value)) return 'S05';
  if (/quot|propos/i.test(value)) return 'S04';
  if (/visit|sample/i.test(value)) return 'S03';
  if (/call|connect/i.test(value)) return 'S02';
  return 'S01';
}

export function storePendingModuleFilter(moduleKey, payload = {}) {
  if (typeof window === 'undefined' || !moduleKey) return;
  const cleanKey = String(moduleKey).trim();
  const detail = {
    ...(payload || {}),
    module: cleanKey,
    createdAt: Date.now()
  };

  try {
    window.sessionStorage?.setItem(`${STORAGE_PREFIX}${cleanKey}`, JSON.stringify(detail));
  } catch {}

  try {
    window.dispatchEvent(new CustomEvent(SPC_MODULE_DEEPLINK_EVENT, { detail }));
  } catch {}
}

export function consumePendingModuleFilter(moduleKey, maxAgeMs = 45000) {
  if (typeof window === 'undefined' || !moduleKey) return null;
  const cleanKey = String(moduleKey).trim();
  const storageKey = `${STORAGE_PREFIX}${cleanKey}`;

  try {
    const raw = window.sessionStorage?.getItem(storageKey);
    if (!raw) return null;
    window.sessionStorage.removeItem(storageKey);
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const age = Date.now() - Number(parsed.createdAt || 0);
    if (age > maxAgeMs) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function subscribeModuleDeepLink(moduleKey, onPayload) {
  if (typeof window === 'undefined' || !moduleKey || typeof onPayload !== 'function') {
    return () => {};
  }
  const cleanKey = String(moduleKey).trim();
  const storageKey = `${STORAGE_PREFIX}${cleanKey}`;

  const initial = consumePendingModuleFilter(cleanKey);
  if (initial) {
    try {
      onPayload(initial);
    } catch {}
  }

  const handler = (event) => {
    const detail = event?.detail;
    if (!detail || detail.module !== cleanKey) return;
    try {
      window.sessionStorage?.removeItem(storageKey);
    } catch {}
    try {
      onPayload(detail);
    } catch {}
  };

  window.addEventListener(SPC_MODULE_DEEPLINK_EVENT, handler);
  return () => {
    window.removeEventListener(SPC_MODULE_DEEPLINK_EVENT, handler);
  };
}
