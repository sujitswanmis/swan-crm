import { MODULES_CONFIG } from '@/config/modulesConfig';
import {
  checkIsMasterAdmin,
  checkIsAdminRole,
  getModulePermissions,
  getSubItemPermissions,
  isUserPlatformAllowed,
  isPlatformEntryAllowed
} from '@/utils/permissionUtils';
import { isFeatureEntitled } from '@/utils/saasEntitlements';

const SAAS_MASTER_SUBTABS = [
  { id: 'pricing', label: 'Pricing Catalog' },
  { id: 'tenants', label: 'Workspaces 360°' },
  { id: 'modules', label: 'Modules & Quotas' },
  { id: 'telephony', label: 'Telephony & SMTP' },
  { id: 'billing', label: 'Master Invoices' },
  { id: 'requests', label: 'Pending Requests' },
  { id: 'trials', label: 'Trials & Expiry' },
  { id: 'analytics', label: 'Usage & Matrix' }
];

const DEFAULT_PINNED_SHORTCUT_IDS = new Set([
  'mod:leads',
  'mod:channel_ops',
  'mod:attendance',
  'mod:checklist',
  'mod:task_planner',
  'mod:delegation',
  'mod:callcenter',
  'mod:field_force',
  'mod:recruiter'
]);

const MASTER_DEFAULT_PINNED_SHORTCUT_IDS = new Set([
  'sub:saas_master:tenants',
  'sub:saas_master:requests',
  'sub:config_master:status',
  'mod:workplace',
  'sub:user_management_new:audit'
]);

const CATEGORY_COLORS = {
  'Master Admin': '#d97706',
  'General': '#2563eb',
  'Workforce': '#f97316',
  'Productivity': '#0284c7',
  'Sales': '#4f46e5',
  'Purchase': '#7c3aed',
  'Human Resource': '#db2777',
  'Operations & Admin': '#4f46e5',
  'User Management': '#475569',
  'AI Chatbot': '#9333ea',
  'Call Center': '#0891b2',
  'Workflow Builder': '#0ea5e9',
  'Communication Center': '#059669',
  'Settings': '#64748b',
  'System': '#475569'
};

function stripLeadingEmoji(str = '') {
  return String(str || '').replace(/^[\p{Emoji_Presentation}\p{Extended_Pictographic}\uFE0F\u200D\s]+/gu, '').trim() || String(str || '').trim();
}

export function isHomePlatformAllowed(tabId, moduleAccess = {}, userRole = '', userEmail = '') {
  if (checkIsMasterAdmin(moduleAccess, userRole, userEmail)) return true;
  if (!isUserPlatformAllowed(moduleAccess, userRole, null, userEmail)) return false;

  const baseId = tabId === 'dashboard' ? 'analytics'
    : tabId === 'ai' ? 'new_swan_ai'
    : tabId;
  const entry = moduleAccess?.[baseId];
  if (!entry || typeof entry !== 'object') return true;
  return isPlatformEntryAllowed(entry.platforms);
}

/**
 * Unified permission check mirroring CRMContainer.isTabPermitted without circular imports.
 */
export function isHomeTabPermitted(
  tabId,
  moduleAccess = {},
  userRole = '',
  tenantEntitlements = null,
  tenantId = null,
  userEmail = ''
) {
  if (!tabId) return false;
  const activeEntitlements = tenantEntitlements || moduleAccess?._tenantEntitlements || null;
  const activeTenantId = tenantId || moduleAccess?._tenantId || null;

  if (activeEntitlements && !isFeatureEntitled(tabId, activeEntitlements, activeTenantId)) {
    return false;
  }

  const isMaster = checkIsMasterAdmin(moduleAccess, userRole, userEmail);
  if (
    tabId === 'saas_master' ||
    tabId === 'saas_studio' ||
    tabId === 'config_master' ||
    tabId === 'workplace' ||
    tabId === 'workflow' ||
    tabId === 'admin_message_config' ||
    tabId === 'offline_rule' ||
    tabId === 'public_users'
  ) {
    return isMaster;
  }

  if (!isHomePlatformAllowed(tabId, moduleAccess, userRole, userEmail)) {
    return false;
  }

  if (tabId === 'home') return true;
  if (tabId === 'call_contacts') {
    return getModulePermissions(moduleAccess, userRole, 'call_contacts').view;
  }

  const isAdmin = isMaster || checkIsAdminRole(userRole);
  if (isAdmin) return true;
  if (!moduleAccess) return false;

  if (tabId === 'dashboard' || tabId === 'analytics') return moduleAccess?.analytics?.view === true;
  if (tabId === 'ai' || tabId === 'new_swan_ai') return moduleAccess?.ai?.view === true || moduleAccess?.new_swan_ai?.view === true;
  if (tabId === 'attendance') return moduleAccess?.attendance?.view !== false;
  if (tabId === 'checklist') return moduleAccess?.checklist?.view !== false;
  if (tabId === 'delegation') return moduleAccess?.delegation?.view !== false;
  if (tabId === 'task_planner') return moduleAccess?.task_planner?.view !== false;
  if (tabId === 'report') {
    return moduleAccess?.report?.view === true || getSubItemPermissions(moduleAccess, userRole, 'registration', 'report').view === true;
  }
  if (tabId === 'leads') return moduleAccess?.leads?.view === true || moduleAccess?.registration?.view === true;
  if (tabId === 'user_management_new') return moduleAccess?.user_management_new?.view === true || moduleAccess?.team?.view === true;
  if (tabId === 'party') return moduleAccess?.party?.view === true || moduleAccess?.team?.view === true;
  if (tabId === 'channel_ops' || tabId === 'channel-operations') {
    return moduleAccess?.channel_ops?.view === true || moduleAccess?.party?.view === true || moduleAccess?.orders?.view === true;
  }
  if (tabId === 'location_master' || tabId === 'location_territory') {
    return moduleAccess?.location_master?.view === true || moduleAccess?.location_territory?.view === true;
  }
  return moduleAccess?.[tabId]?.view === true;
}

export function isHomeSubTabPermitted(
  moduleId,
  subTabId,
  moduleAccess = {},
  userRole = '',
  tenantEntitlements = null,
  tenantId = null,
  userEmail = ''
) {
  if (!isHomeTabPermitted(moduleId, moduleAccess, userRole, tenantEntitlements, tenantId, userEmail)) {
    return false;
  }
  const isMaster = checkIsMasterAdmin(moduleAccess, userRole, userEmail);
  if (isMaster) return true;

  if (moduleId === 'whatsapp_official' && (subTabId === 'catalog' || subTabId === 'allocations')) {
    return false;
  }

  const isAdmin = checkIsAdminRole(userRole);
  if (isAdmin) return true;

  const subPerm = getSubItemPermissions(moduleAccess, userRole, moduleId, subTabId);
  return subPerm?.view === true;
}

export const AVAILABLE_WIDGETS = [
  {
    id: 'master_command_center',
    title: 'Master Admin Command Center',
    description: 'Live SaaS workspaces telemetry, pending upgrade requests, seat usage & Master System launchpad',
    category: 'Master Admin',
    masterAdminOnly: true,
    icon: 'Crown',
    color: '#d97706',
    defaultEnabled: true,
    fullSpan: true
  },
  {
    id: 'saas_master_card',
    title: 'SaaS Master 360°',
    description: 'Direct jump to Pricing Catalog, Client Workspaces, Quotas, Telephony, Invoices & Trials',
    category: 'Master Admin',
    masterAdminOnly: true,
    icon: 'Crown',
    color: '#f59e0b',
    defaultEnabled: false
  },
  {
    id: 'config_master_card',
    title: 'Config Master & Platform Health',
    description: 'System Health & Logs, Platform OTPs, Navigation Rules, Offline Sync & Tenant APIs',
    category: 'Master Admin',
    masterAdminOnly: true,
    icon: 'ShieldCheck',
    color: '#6366f1',
    defaultEnabled: false
  },
  {
    id: 'attendance_card',
    title: 'Smart Attendance (Multi-Action)',
    description: 'Today’s punch in/out, Station, Missing Punch, Leave applications & HOD approvals',
    category: 'Workforce',
    requiredModule: 'attendance',
    icon: 'Clock',
    color: '#f97316',
    defaultEnabled: true
  },
  {
    id: 'delegation_tasks_card',
    title: 'Delegation Tasks (Multi-Action)',
    description: 'Instant Task assignment, Tasks To Me, Tasks By Me & Team Task Board',
    category: 'Productivity',
    requiredModule: 'delegation',
    icon: 'Users',
    color: '#0ea5e9',
    defaultEnabled: true
  },
  {
    id: 'order_pipeline_card',
    title: 'Order Pipeline & Stages (Multi-Action)',
    description: 'Instant Order punch, Order Desk Calling, and S01–S13 dispatch stages',
    category: 'Sales',
    requiredModule: 'channel_ops',
    icon: 'Truck',
    color: '#2563eb',
    defaultEnabled: true
  },
  {
    id: 'lead_data_card',
    title: 'Lead Pipeline & Stages (Multi-Action)',
    description: 'Instant Lead creation, Lead Dashboard, Hourly Work & 01–08 sales stages',
    category: 'Sales',
    requiredModule: 'leads',
    icon: 'Users',
    color: '#6366f1',
    defaultEnabled: true
  },
  {
    id: 'complaints_card',
    title: 'Complaint Desk & Stages (Multi-Action)',
    description: 'Instant Ticket logging, triage desk, and C01–C06 stage quick jump',
    category: 'Sales',
    requiredModule: 'channel_ops',
    icon: 'AlertTriangle',
    color: '#ef4444',
    defaultEnabled: true
  },
  {
    id: 'recruitment_card',
    title: 'Recruitment Hub & Stages (Multi-Action)',
    description: 'Candidate pipeline, interview tracking, S00–S12 stages & Joining Process',
    category: 'Human Resource',
    requiredModule: 'recruiter',
    icon: 'UserPlus',
    color: '#ec4899',
    defaultEnabled: true
  },
  {
    id: 'payroll_card',
    title: 'Payroll & Salary Management',
    description: 'Attendance-linked monthly payroll runs, CTC structures, staff loans, PDF payslips & bank NEFT export',
    category: 'Human Resource',
    requiredModule: 'payroll',
    icon: 'Building2',
    color: '#0f766e',
    defaultEnabled: false
  },
  {
    id: 'compliance_assets_card',
    title: 'Compliance Vault & Company Assets',
    description: 'Licenses, Rent/Insurance/AMC renewals with IST expiry alerts, Company Assets QR tags & Exit Clearance',
    category: 'Operations & Admin',
    requiredModule: 'compliance_assets',
    icon: 'ShieldCheck',
    color: '#4f46e5',
    defaultEnabled: false
  },
  {
    id: 'task_planner_card',
    title: 'Task Planner & Time-Blocks',
    description: 'Instant daily task scheduling + jump to Day Time-Block, Week Matrix & Kanban',
    category: 'Productivity',
    requiredModule: 'task_planner',
    icon: 'Calendar',
    color: '#6366f1',
    defaultEnabled: false
  },
  {
    id: 'checklist_card',
    title: 'Smart Checklist & SOPs',
    description: 'Jump directly to My Checklists, Checklist Dashboard, Templates & Compliance Audit',
    category: 'Workforce',
    requiredModule: 'checklist',
    icon: 'CheckSquare',
    color: '#16a34a',
    defaultEnabled: false
  },
  {
    id: 'party_master_card',
    title: 'Party Master & End Customers',
    description: 'Register End Customer popup + S00–S08 dealer onboarding, Hierarchy Tree & Reports',
    category: 'Sales',
    requiredModule: 'party',
    icon: 'Building2',
    color: '#0d9488',
    defaultEnabled: false
  },
  {
    id: 'field_force_card',
    title: 'Field Force & Live GPS',
    description: 'Field Executive App, Task Manager, Form Studio, Live GPS Radar & App Health',
    category: 'Workforce',
    requiredModule: 'field_force',
    icon: 'Navigation',
    color: '#ea580c',
    defaultEnabled: false
  },
  {
    id: 'analytics_hub_card',
    title: 'Analytics & Scorecards',
    description: 'Executive Overview, Team Scorecard, Lead Analytics, Order & Complaint Dashboards',
    category: 'Analytics',
    requiredModule: 'dashboard',
    icon: 'PieChart',
    color: '#2563eb',
    defaultEnabled: false
  },
  {
    id: 'call_ai_voice_card',
    title: 'Call Center & AI Voice',
    description: 'Telecalling Desk, Contact List, Call Admin Logs, AI Voice Agents & Campaigns',
    category: 'Call Center',
    requiredModules: ['callcenter', 'call_contacts', 'calladmin', 'aicallcenter'],
    icon: 'PhoneCall',
    color: '#0891b2',
    defaultEnabled: false
  },
  {
    id: 'user_governance_card',
    title: 'User Management & Security Audit',
    description: 'User Manage, Roles & Permissions, Org Hierarchy, Active Sessions & Audit Logs',
    category: 'User Management',
    requiredModules: ['user_management_new', 'team'],
    icon: 'ShieldCheck',
    color: '#475569',
    defaultEnabled: false
  },
  {
    id: 'ai_workflow_card',
    title: 'AI Studio & Workflow Builder',
    description: 'AI Assistant Chat, AI Models, RAG Knowledge Base & Live Workflow Builder',
    category: 'AI & Workflows',
    requiredModules: ['ai', 'aiadmin', 'aiknowledgebase', 'workplace'],
    icon: 'Bot',
    color: '#9333ea',
    defaultEnabled: false
  },
  {
    id: 'communication_center_card',
    title: 'Communication Center',
    description: 'WhatsApp Official Live Chat, Templates, Broadcast Campaigns & Email Config',
    category: 'Communication',
    requiredModules: ['whatsapp_official', 'whatsapp_unofficial', 'email_config', 'sms_config', 'rcs_config'],
    icon: 'MessageCircle',
    color: '#059669',
    defaultEnabled: false
  },
  {
    id: 'purchase_locations_card',
    title: 'MRP, Locations & Settings',
    description: 'MRP System, Central Location Master, Sales Targets, Company Settings & APIs',
    category: 'Operations & Settings',
    requiredModules: ['mrp', 'mrp_against', 'location_master', 'sales_target_locations', 'settings'],
    icon: 'Settings2',
    color: '#7c3aed',
    defaultEnabled: false
  }
];

export const AVAILABLE_INSTANT_ACTIONS = [
  {
    id: 'action_lead',
    label: '+ Instant Lead',
    description: 'Open quick Lead Registration form popup',
    category: 'Sales',
    requiredModules: ['registration'],
    icon: 'UserPlus',
    bg: '#8b5cf615',
    border: '#8b5cf640',
    tint: '#7c3aed',
    defaultEnabled: true
  },
  {
    id: 'action_order',
    label: '+ Instant Order',
    description: 'Punch a new Order into the S01–S13 delivery pipeline',
    category: 'Sales',
    requiredModules: ['channel_ops', 'party', 'orders'],
    icon: 'Truck',
    bg: '#2563eb15',
    border: '#2563eb40',
    tint: '#1d4ed8',
    defaultEnabled: true
  },
  {
    id: 'action_complaint',
    label: '+ Instant Complaint',
    description: 'Log a service/warranty complaint ticket directly',
    category: 'Sales',
    requiredModules: ['channel_ops', 'party'],
    icon: 'AlertTriangle',
    bg: '#ef444415',
    border: '#ef444440',
    tint: '#dc2626',
    defaultEnabled: true
  },
  {
    id: 'action_end_customer',
    label: '+ End Customer',
    description: 'Register End Customer & warranty details directly',
    category: 'Sales',
    requiredModules: ['channel_ops', 'party'],
    icon: 'Building2',
    bg: '#0d948815',
    border: '#0d948840',
    tint: '#0f766e',
    defaultEnabled: false
  },
  {
    id: 'action_delegation',
    label: '+ Assign Task',
    description: 'Delegate an employee-to-employee task with deadline',
    category: 'Productivity',
    requiredModules: ['delegation'],
    icon: 'Users',
    bg: '#0284c715',
    border: '#0284c740',
    tint: '#0369a1',
    defaultEnabled: true
  },
  {
    id: 'action_task_planner',
    label: '+ Task Planner',
    title: 'Schedule New Daily Task',
    description: 'Schedule a personal or inward daily task time-block',
    category: 'Productivity',
    requiredModules: ['task_planner'],
    icon: 'Calendar',
    bg: '#6366f115',
    border: '#6366f140',
    tint: '#4f46e5',
    defaultEnabled: true
  },
  {
    id: 'action_leave',
    label: '+ Apply Leave',
    description: 'Submit leave request popup',
    category: 'Workforce',
    requiredModules: ['attendance'],
    icon: 'Calendar',
    bg: '#10b98115',
    border: '#10b98140',
    tint: '#047857',
    defaultEnabled: true
  },
  {
    id: 'action_missing_punch',
    label: '+ Missing Punch',
    description: 'Submit attendance regularization / missing punch request',
    category: 'Workforce',
    requiredModules: ['attendance'],
    icon: 'FileText',
    bg: '#f9731615',
    border: '#f9731640',
    tint: '#c2410c',
    defaultEnabled: true
  }
];

export function getPermittedWidgets(
  moduleAccess = {},
  userRole = '',
  tenantEntitlements = null,
  tenantId = null,
  userEmail = ''
) {
  const isMaster = checkIsMasterAdmin(moduleAccess, userRole, userEmail);

  return AVAILABLE_WIDGETS.filter(widget => {
    if (widget.masterAdminOnly) return isMaster;
    if (Array.isArray(widget.requiredModules) && widget.requiredModules.length > 0) {
      return widget.requiredModules.some(m => isHomeTabPermitted(m, moduleAccess, userRole, tenantEntitlements, tenantId, userEmail));
    }
    if (!widget.requiredModule) return true;
    return isHomeTabPermitted(widget.requiredModule, moduleAccess, userRole, tenantEntitlements, tenantId, userEmail);
  });
}

export function getPermittedActionsCatalog(
  moduleAccess = {},
  userRole = '',
  tenantEntitlements = null,
  tenantId = null,
  userEmail = ''
) {
  return AVAILABLE_INSTANT_ACTIONS.filter(action => {
    if (!Array.isArray(action.requiredModules) || action.requiredModules.length === 0) return true;
    return action.requiredModules.some(m => isHomeTabPermitted(m, moduleAccess, userRole, tenantEntitlements, tenantId, userEmail));
  });
}

/**
 * Generates the complete searchable catalog of ALL permitted CRM modules, sub-tabs, and pipeline stages
 * so any user can pin ANY destination they have access to directly onto their Home Workspace.
 */
export function getPermittedShortcutsCatalog(
  moduleAccess = {},
  userRole = '',
  tenantEntitlements = null,
  tenantId = null,
  userEmail = ''
) {
  const isMaster = checkIsMasterAdmin(moduleAccess, userRole, userEmail);
  const shortcuts = [];
  const seenIds = new Set();

  const pushShortcut = (item) => {
    if (!item?.id || seenIds.has(item.id)) return;
    seenIds.add(item.id);
    shortcuts.push(item);
  };

  for (const mod of MODULES_CONFIG) {
    if (!mod || mod.id === 'home' || mod.id === 'report') continue;

    const navTab = mod.id === 'analytics' ? 'dashboard'
      : mod.id === 'new_swan_ai' ? 'ai'
      : mod.id;

    if (!isHomeTabPermitted(navTab, moduleAccess, userRole, tenantEntitlements, tenantId, userEmail)) {
      continue;
    }

    const color = CATEGORY_COLORS[mod.category] || '#4f46e5';
    const cleanModLabel = stripLeadingEmoji(mod.label);

    // Friendly compact labels for top-level default pinned pages
    const compactLabelMap = {
      leads: 'Lead Data',
      channel_ops: 'Order Pipeline',
      attendance: 'Punch Station',
      checklist: 'Daily Checklist',
      task_planner: 'Task Planner',
      delegation: 'Delegation Desk',
      callcenter: 'Call Center Desk',
      field_force: 'Field Force',
      recruiter: 'Recruiter Hub'
    };

    const topId = `mod:${navTab}`;
    pushShortcut({
      id: topId,
      label: compactLabelMap[navTab] || cleanModLabel,
      moduleLabel: cleanModLabel,
      category: mod.category || 'General',
      tab: navTab,
      subTab: null,
      stage: null,
      color,
      isModuleRoot: true,
      defaultPinned: DEFAULT_PINNED_SHORTCUT_IDS.has(topId) || (isMaster && MASTER_DEFAULT_PINNED_SHORTCUT_IDS.has(topId))
    });

    // Sub-tabs / stages
    const rawSubItems = mod.id === 'saas_master'
      ? SAAS_MASTER_SUBTABS
      : (Array.isArray(mod.subItems) ? mod.subItems : []);

    for (const sub of rawSubItems) {
      if (!sub?.id) continue;
      if (!isHomeSubTabPermitted(mod.id, sub.id, moduleAccess, userRole, tenantEntitlements, tenantId, userEmail)) {
        continue;
      }

      const subCleanLabel = stripLeadingEmoji(sub.tabLabel || sub.label);
      let targetSubTab = sub.id;
      let targetStage = null;

      if (mod.id === 'leads') {
        targetSubTab = null;
        targetStage = sub.id;
      } else if (mod.id === 'recruiter') {
        targetSubTab = null;
        targetStage = sub.id;
      } else if (mod.id === 'channel_ops') {
        const lower = String(sub.id).toLowerCase();
        if (/^s\d{2}$/.test(lower)) {
          targetSubTab = 'order_pipeline';
          targetStage = lower.toUpperCase();
        } else if (lower === 'all_orders') {
          targetSubTab = 'order_pipeline';
          targetStage = 'ALL';
        } else if (/^c\d{2}$/.test(lower)) {
          targetSubTab = 'complaints';
          targetStage = lower.toUpperCase();
        }
      }

      const subShortcutId = `sub:${navTab}:${sub.id}`;
      pushShortcut({
        id: subShortcutId,
        label: subCleanLabel,
        moduleLabel: cleanModLabel,
        category: mod.category || 'General',
        tab: navTab,
        subTab: targetSubTab,
        stage: targetStage,
        color,
        isModuleRoot: false,
        defaultPinned: isMaster && MASTER_DEFAULT_PINNED_SHORTCUT_IDS.has(subShortcutId)
      });
    }
  }

  return shortcuts;
}

export function getDefaultEnabledWidgetIds(permittedWidgets = [], isMaster = false) {
  const defaults = permittedWidgets.filter(w => w.defaultEnabled).map(w => w.id);
  if (isMaster) {
    // Master Admin gets Command Center right at the top alongside core operational cards
    return defaults;
  }
  if (defaults.length < 2) {
    const extras = permittedWidgets
      .filter(w => !defaults.includes(w.id))
      .slice(0, Math.max(0, 4 - defaults.length))
      .map(w => w.id);
    return [...defaults, ...extras];
  }
  return defaults;
}

export function getHomePrefsStorageKey(userId = 'default') {
  return `spc_user_home_v2_${userId}`;
}

export function loadUserHomePrefs(userId, permittedWidgets, permittedActions, permittedShortcuts, isMaster = false) {
  const permittedWidgetIds = new Set(permittedWidgets.map(w => w.id));
  const permittedActionIds = new Set(permittedActions.map(a => a.id));
  const permittedShortcutIds = new Set(permittedShortcuts.map(s => s.id));

  const defaultWidgets = getDefaultEnabledWidgetIds(permittedWidgets, isMaster);
  const defaultActions = permittedActions.filter(a => a.defaultEnabled).map(a => a.id);
  const defaultShortcuts = permittedShortcuts.filter(s => s.defaultPinned).map(s => s.id);

  if (typeof window === 'undefined') {
    return {
      enabledWidgetIds: defaultWidgets,
      enabledActionIds: defaultActions,
      pinnedShortcutIds: defaultShortcuts,
      customCards: []
    };
  }

  try {
    const rawV2 = localStorage.getItem(getHomePrefsStorageKey(userId));
    if (rawV2) {
      const parsed = JSON.parse(rawV2);
      if (parsed && typeof parsed === 'object') {
        const enabledWidgetIds = Array.isArray(parsed.enabledWidgetIds)
          ? parsed.enabledWidgetIds.filter(id => permittedWidgetIds.has(id))
          : defaultWidgets;
        const enabledActionIds = Array.isArray(parsed.enabledActionIds)
          ? parsed.enabledActionIds.filter(id => permittedActionIds.has(id))
          : defaultActions;
        const pinnedShortcutIds = Array.isArray(parsed.pinnedShortcutIds)
          ? parsed.pinnedShortcutIds.filter(id => permittedShortcutIds.has(id))
          : defaultShortcuts;
        const customCards = Array.isArray(parsed.customCards)
          ? parsed.customCards
              .filter(c => c && typeof c === 'object' && c.id && c.title)
              .map(c => ({
                id: String(c.id),
                title: String(c.title).trim(),
                description: String(c.description || '').trim(),
                color: c.color || '#4f46e5',
                actionIds: Array.isArray(c.actionIds) ? c.actionIds.filter(id => permittedActionIds.has(id)) : [],
                shortcutIds: Array.isArray(c.shortcutIds) ? c.shortcutIds.filter(id => permittedShortcutIds.has(id)) : []
              }))
          : [];
        return { enabledWidgetIds, enabledActionIds, pinnedShortcutIds, customCards };
      }
    }

    // Migrate legacy v1 widget list gracefully (and auto-include master_command_center for Master Admin on first v2 load)
    const legacy = localStorage.getItem(`spc_user_home_widgets_${userId}`);
    if (legacy) {
      const parsedLegacy = JSON.parse(legacy);
      if (Array.isArray(parsedLegacy) && parsedLegacy.length > 0) {
        const validLegacy = parsedLegacy.filter(id => permittedWidgetIds.has(id));
        const migratedWidgets = isMaster && permittedWidgetIds.has('master_command_center') && !validLegacy.includes('master_command_center')
          ? ['master_command_center', ...validLegacy]
          : validLegacy;
        if (migratedWidgets.length > 0) {
          return {
            enabledWidgetIds: migratedWidgets,
            enabledActionIds: defaultActions,
            pinnedShortcutIds: defaultShortcuts,
            customCards: []
          };
        }
      }
    }
  } catch (_e) {}

  return {
    enabledWidgetIds: defaultWidgets,
    enabledActionIds: defaultActions,
    pinnedShortcutIds: defaultShortcuts,
    customCards: []
  };
}

export function saveUserHomePrefs(userId, prefs) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(getHomePrefsStorageKey(userId), JSON.stringify(prefs));
    if (Array.isArray(prefs?.enabledWidgetIds)) {
      localStorage.setItem(`spc_user_home_widgets_${userId}`, JSON.stringify(prefs.enabledWidgetIds));
    }
  } catch (_e) {}
}
