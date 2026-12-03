/**
 * International SaaS Delegation Taxonomy (18 Universal Categories across 6 Pillars
 * + Tenant Custom Category Auto-Sync), P1-P5 Priority Framework, and Sequential DTSK Helpers.
 *
 * Pure isomorphic module: safe to import from both Server Actions and Client Components.
 */

export const DELEGATION_CODE_PREFIX = 'DTSK';
export const DEFAULT_DELEGATION_PRIORITY = 'P4';
export const DEFAULT_DELEGATION_CATEGORY = 'Operations & Daily Execution';

export const DELEGATION_PRIORITY_ORDER = ['P1', 'P2', 'P3', 'P4', 'P5'];

export const DELEGATION_PRIORITY_CONFIG = {
  P1: {
    key: 'P1',
    label: 'P1 - Critical',
    shortLabel: 'P1 - Critical',
    icon: '🚨',
    color: '#dc2626',
    bg: '#fee2e2',
    border: '#fecaca',
    description: 'Severe crisis, plant stoppage, critical SLA blocker'
  },
  P2: {
    key: 'P2',
    label: 'P2 - Urgent',
    shortLabel: 'P2 - Urgent',
    icon: '🔴',
    color: '#ea580c',
    bg: '#ffedd5',
    border: '#fed7aa',
    description: 'High-stakes deadline, urgent client or vendor escalation'
  },
  P3: {
    key: 'P3',
    label: 'P3 - High',
    shortLabel: 'P3 - High',
    icon: '🟠',
    color: '#d97706',
    bg: '#fef3c7',
    border: '#fde68a',
    description: 'Important deliverable, management priority'
  },
  P4: {
    key: 'P4',
    label: 'P4 - Medium',
    shortLabel: 'P4 - Medium',
    icon: '🟡',
    color: '#2563eb',
    bg: '#dbeafe',
    border: '#bfdbfe',
    description: 'Standard routine work (Default)'
  },
  P5: {
    key: 'P5',
    label: 'P5 - Low',
    shortLabel: 'P5 - Low',
    icon: '🟢',
    color: '#16a34a',
    bg: '#dcfce7',
    border: '#bbf7d0',
    description: 'Minor task, backlog item, low urgency'
  }
};

const LEGACY_PRIORITY_TO_P_LEVEL = {
  P1: 'P1',
  CRITICAL: 'P1',
  P2: 'P2',
  URGENT: 'P2',
  P3: 'P3',
  HIGH: 'P3',
  P4: 'P4',
  MEDIUM: 'P4',
  P5: 'P5',
  LOW: 'P5'
};

const PRIORITY_FILTER_GROUPS = {
  P1: ['P1', 'CRITICAL'],
  P2: ['P2', 'URGENT'],
  P3: ['P3', 'HIGH'],
  P4: ['P4', 'MEDIUM'],
  P5: ['P5', 'LOW']
};

/**
 * Normalize any stored or requested priority (P1..P5 or legacy URGENT/HIGH/MEDIUM/LOW)
 * into canonical P1..P5 key.
 */
export function normalizeDelegationPriority(value) {
  const clean = String(value || '').trim().toUpperCase();
  return LEGACY_PRIORITY_TO_P_LEVEL[clean] || DEFAULT_DELEGATION_PRIORITY;
}

/**
 * Resolve visual metadata for a priority key (supports P1..P5 and legacy values).
 */
export function getDelegationPriorityMeta(value) {
  const key = normalizeDelegationPriority(value);
  return DELEGATION_PRIORITY_CONFIG[key] || DELEGATION_PRIORITY_CONFIG.P4;
}

/**
 * Expand a priority filter key into all equivalent DB values so legacy and P1-P5 rows both match.
 */
export function getDelegationPriorityFilterValues(value) {
  const key = normalizeDelegationPriority(value);
  return PRIORITY_FILTER_GROUPS[key] || [key];
}

/**
 * True for P1, P2, P3 (and legacy CRITICAL, URGENT, HIGH).
 */
export function isHighDelegationPriority(value) {
  const key = normalizeDelegationPriority(value);
  return key === 'P1' || key === 'P2' || key === 'P3';
}

/**
 * True for P1 and P2 (and legacy CRITICAL, URGENT).
 */
export function isUrgentOrCriticalPriority(value) {
  const key = normalizeDelegationPriority(value);
  return key === 'P1' || key === 'P2';
}

/**
 * Format 6-digit zero-padded sequential Delegation Task ID (e.g. DTSK-000001).
 */
export function formatDelegationTaskCode(num = 1) {
  const safeNum = Math.max(1, Number.parseInt(num, 10) || 1);
  return `${DELEGATION_CODE_PREFIX}-${String(safeNum).padStart(6, '0')}`;
}

export const DELEGATION_CATEGORY_GROUPS = [
  {
    id: 'client_revenue',
    domain: 'Client & Revenue',
    icon: '🤝',
    categories: [
      'Client Follow-up & Account Mgmt',
      'Quotes, Proposals & Contracts',
      'Customer Support & Escalation'
    ]
  },
  {
    id: 'finance_commercial',
    domain: 'Finance & Commercial',
    icon: '💰',
    categories: [
      'Billing, Invoicing & Payments',
      'Accounts, Tax & Reconciliation',
      'Procurement & Vendor Mgmt'
    ]
  },
  {
    id: 'operations_quality',
    domain: 'Operations & Quality',
    icon: '⚙️',
    categories: [
      'Operations & Daily Execution',
      'Dispatch, Logistics & Inventory',
      'Quality, Audit & Inspection'
    ]
  },
  {
    id: 'tech_infra',
    domain: 'Tech & Infrastructure',
    icon: '🛠️',
    categories: [
      'IT, Software & Systems',
      'Maintenance & Facilities'
    ]
  },
  {
    id: 'people_governance',
    domain: 'People & Governance',
    icon: '👥',
    categories: [
      'HR, Hiring & Onboarding',
      'Training & Skill Development',
      'Legal, Licenses & Compliance'
    ]
  },
  {
    id: 'strategy_general',
    domain: 'Strategy & General',
    icon: '📊',
    categories: [
      'MIS, Reporting & Analytics',
      'Project & Process Improvement',
      'Documentation & Filing',
      'General & Ad-Hoc Task'
    ]
  }
];

export const ALL_DELEGATION_CATEGORIES = DELEGATION_CATEGORY_GROUPS.flatMap(g => g.categories);

const CATEGORY_META_INDEX = (() => {
  const map = new Map();
  for (const group of DELEGATION_CATEGORY_GROUPS) {
    for (const cat of group.categories) {
      map.set(cat.toLowerCase(), { category: cat, domain: group.domain, icon: group.icon, isLegacy: false, isCustom: false });
    }
  }
  return map;
})();

/**
 * Trim, collapse whitespace, and cap length for custom category names.
 */
export function normalizeCustomCategoryName(name = '') {
  return String(name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
}

/**
 * Deduplicate custom categories case-insensitively and exclude core 18 categories.
 */
export function mergeCustomCategories(customCategories = []) {
  const seen = new Set(ALL_DELEGATION_CATEGORIES.map(c => c.toLowerCase()));
  const result = [];
  for (const raw of Array.isArray(customCategories) ? customCategories : []) {
    const clean = normalizeCustomCategoryName(raw);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(clean);
  }
  return result;
}

/**
 * Return the 6 core domain groups plus the tenant's synced Custom Categories group (if non-empty).
 */
export function getMergedDelegationCategoryGroups(customCategories = []) {
  const cleanedCustom = mergeCustomCategories(customCategories);
  if (cleanedCustom.length === 0) return DELEGATION_CATEGORY_GROUPS;
  return [
    ...DELEGATION_CATEGORY_GROUPS,
    {
      id: 'custom_categories',
      domain: 'Custom Categories',
      icon: '✨',
      categories: cleanedCustom
    }
  ];
}

/**
 * True if candidate matches an existing core or custom category (case-insensitive).
 */
export function hasExactDelegationCategory(candidate = '', customCategories = []) {
  const clean = normalizeCustomCategoryName(candidate).toLowerCase();
  if (!clean) return false;
  if (CATEGORY_META_INDEX.has(clean)) return true;
  return mergeCustomCategories(customCategories).some(c => c.toLowerCase() === clean);
}

/**
 * Return domain + icon metadata for any category name (core, custom, or legacy).
 */
export function getDelegationCategoryMeta(categoryName, customCategories = []) {
  const raw = normalizeCustomCategoryName(categoryName);
  if (!raw) {
    return CATEGORY_META_INDEX.get(DEFAULT_DELEGATION_CATEGORY.toLowerCase());
  }
  const found = CATEGORY_META_INDEX.get(raw.toLowerCase());
  if (found) return found;
  const customMatch = mergeCustomCategories(customCategories).find(c => c.toLowerCase() === raw.toLowerCase());
  if (customMatch) {
    return { category: customMatch, domain: 'Custom Categories', icon: '✨', isLegacy: false, isCustom: true };
  }
  return { category: raw, domain: 'Legacy / Custom Category', icon: '🏷️', isLegacy: true, isCustom: false };
}

/**
 * Filter core + custom category groups by search term (matches either category name or domain name).
 */
export function filterDelegationCategoryGroups(query = '', customCategories = []) {
  const groups = getMergedDelegationCategoryGroups(customCategories);
  const q = String(query || '').trim().toLowerCase();
  if (!q) return groups;
  return groups
    .map(group => {
      const domainMatch = group.domain.toLowerCase().includes(q);
      const categories = domainMatch
        ? group.categories
        : group.categories.filter(cat => cat.toLowerCase().includes(q));
      return categories.length > 0 ? { ...group, categories } : null;
    })
    .filter(Boolean);
}
