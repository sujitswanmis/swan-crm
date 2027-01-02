/**
 * Universal Granular Permission & Access Control Utility
 * Enforces 4-Column (View, Add, Edit, Delete) and Sub-Tab Permissions across CRM.
 */

import { INTEGRATION_PAGE, INTEGRATION_PAGE_IDS, INTEGRATION_TABS } from '../config/integrationsConfig.js';
import { WHATSAPP_LOG_PAGE_ID, WHATSAPP_LOG_VIEW_IDS } from '../config/whatsappMessageLogsConfig.js';
import { detectClientPlatform, PLATFORM_LABELS } from './platformDetection.js';
import { THEME_CONFIG_ID } from '../config/crmTheme.js';
import { THEME_CONFIG_ADMIN_ROLES } from '../components/UserManagement/utils/rolePresets.js';

export const PLATFORM_ACCESS_OPTIONS = [
  { key: 'web', label: 'Web App', shortLabel: 'Web', emoji: '🌐', color: '#2563eb' },
  { key: 'windows', label: 'Windows / Desktop', shortLabel: 'Win', emoji: '💻', color: '#0f766e' },
  { key: 'android', label: 'Android APK', shortLabel: 'And', emoji: '🤖', color: '#16a34a' },
  { key: 'ios', label: 'iPhone / iOS IPA', shortLabel: 'iOS', emoji: '🍎', color: '#7c3aed' }
];

export function checkIsMasterAdmin(moduleAccess, userRole, userEmail = '') {
  const rLower = String(userRole || '').trim().toLowerCase();
  const emailLower = String(userEmail || moduleAccess?._userEmail || '').trim().toLowerCase();
  return (
    rLower === 'masteradmin' ||
    rLower === 'master_admin' ||
    moduleAccess?.is_master_admin === true ||
    emailLower === 'supujacreations@gmail.com'
  );
}

const VALID_PREVIEW_PLATFORMS = new Set(['all', 'web', 'windows', 'android', 'ios']);
const IMPERSONATE_PREVIEW_GLOBAL_KEY = '__CRM_IMPERSONATE_PREVIEW_PLATFORM__';

export function setImpersonatePreviewPlatform(platformKey = null) {
  if (typeof window === 'undefined') return;
  const norm = platformKey ? String(platformKey).trim().toLowerCase() : '';
  if (VALID_PREVIEW_PLATFORMS.has(norm)) {
    window[IMPERSONATE_PREVIEW_GLOBAL_KEY] = norm;
  } else {
    delete window[IMPERSONATE_PREVIEW_GLOBAL_KEY];
  }
}

export function getActiveClientPlatformKey(platformOverride = null) {
  if (platformOverride) {
    const raw = String(platformOverride).trim().toLowerCase();
    if (['all', 'web', 'windows', 'android', 'ios'].includes(raw)) return raw;
    if (raw.includes('android')) return 'android';
    if (raw.includes('ios') || raw.includes('iphone')) return 'ios';
    if (raw.includes('windows') || raw.includes('mac') || raw.includes('desktop')) return 'windows';
    return 'web';
  }
  if (typeof window === 'undefined') return 'all';
  const previewOverride = window[IMPERSONATE_PREVIEW_GLOBAL_KEY];
  if (previewOverride && VALID_PREVIEW_PLATFORMS.has(previewOverride)) {
    return previewOverride;
  }
  try {
    const detected = detectClientPlatform();
    if (detected?.platform === PLATFORM_LABELS.ANDROID_APP) return 'android';
    if (detected?.platform === PLATFORM_LABELS.IOS_APP) return 'ios';
    if (detected?.platform === PLATFORM_LABELS.WINDOWS_APP || detected?.platform === PLATFORM_LABELS.MACOS_APP) {
      return 'windows';
    }
    return 'web';
  } catch {
    return 'web';
  }
}

export function isUserPlatformAllowed(moduleAccess, userRole, platformKey = null, userEmail = '') {
  if (checkIsMasterAdmin(moduleAccess, userRole, userEmail)) return true;
  const key = getActiveClientPlatformKey(platformKey);
  if (key === 'all') return true;
  // Fail-safe: Live tracking field workers always require mobile platform access
  if ((key === 'android' || key === 'ios') && moduleAccess?.tracking_policy === 'LIVE_TRACKING') {
    return true;
  }
  const allowed = moduleAccess?.allowed_platforms;
  if (!allowed || typeof allowed !== 'object') return true;
  return allowed[key] !== false;
}

/**
 * Automatically protects mobile platform access for Live Tracking and Field Force users.
 * Ensures an admin cannot accidentally lock a field employee out of Android/iOS.
 */
export function enforcePolicyPlatformSafety(moduleAccess, trackingPolicy = null) {
  if (!moduleAccess || typeof moduleAccess !== 'object') return moduleAccess;
  const policy = trackingPolicy || moduleAccess.tracking_policy || 'PUNCH_ONLY';
  if (policy === 'LIVE_TRACKING') {
    const updated = { ...moduleAccess };
    // 1. Layer 1 Global Platforms: ensure android & ios are not blocked
    if (updated.allowed_platforms && typeof updated.allowed_platforms === 'object') {
      const ap = { ...updated.allowed_platforms };
      if (ap.android === false) ap.android = true;
      if (ap.ios === false) ap.ios = true;
      if (ap.web !== false && ap.windows !== false && ap.android !== false && ap.ios !== false) {
        delete updated.allowed_platforms;
      } else {
        updated.allowed_platforms = ap;
      }
    }
    // 2. Attendance module: ensure android & ios platforms are not blocked
    if (updated.attendance && typeof updated.attendance === 'object') {
      const att = { ...updated.attendance };
      if (att.platforms && typeof att.platforms === 'object') {
        const attP = { ...att.platforms };
        if (attP.android === false) attP.android = true;
        if (attP.ios === false) attP.ios = true;
        att.platforms = attP;
      }
      updated.attendance = att;
    }
    // 3. Field Force module: ensure view, read & android/ios platforms are active
    const ff = updated.field_force && typeof updated.field_force === 'object' ? { ...updated.field_force } : { view: true, read: true };
    ff.view = true;
    ff.read = true;
    if (ff.platforms && typeof ff.platforms === 'object') {
      const ffP = { ...ff.platforms };
      if (ffP.android === false) ffP.android = true;
      if (ffP.ios === false) ffP.ios = true;
      ff.platforms = ffP;
    }
    updated.field_force = ff;
    return updated;
  }
  return moduleAccess;
}

export function isPlatformEntryAllowed(entryPlatforms, parentPlatforms = null, platformKey = null) {
  const key = getActiveClientPlatformKey(platformKey);
  if (key === 'all') return true;
  if (parentPlatforms && typeof parentPlatforms === 'object' && parentPlatforms[key] === false) {
    return false;
  }
  if (entryPlatforms && typeof entryPlatforms === 'object' && entryPlatforms[key] === false) {
    return false;
  }
  return true;
}

export function checkIsAdminRole(userRole) {
  const rLower = String(userRole || '').trim().toLowerCase();
  return rLower === 'admin' || rLower === 'superadmin' || rLower === 'masteradmin' || rLower === 'super_admin' || rLower === 'master_admin';
}

export function getCallContactsPermissions(moduleAccess, userRole, platformKey = null) {
  const admin = checkIsMasterAdmin(moduleAccess, userRole) || ['admin', 'tenant_admin'].includes(String(userRole || '').trim().toLowerCase());
  const entry = moduleAccess?.call_contacts;
  const allowed = isUserPlatformAllowed(moduleAccess, userRole, platformKey) &&
    isPlatformEntryAllowed(entry?.platforms, null, platformKey);
  const view = allowed && (admin || entry?.view === true);
  return {
    view,
    add: view && (admin || entry?.add === true),
    edit: view && (admin || entry?.edit === true),
    delete: view && (admin || entry?.delete === true),
    is_manager: view && admin,
  };
}

function limitLocationChanges(permissions, moduleAccess, userRole, moduleId) {
  if (moduleId === 'location_master' && Object.hasOwn(moduleAccess?._tenantEntitlements || {}, 'PLAN_CONTROL_GEO') &&
      !checkIsMasterAdmin(moduleAccess, userRole)) {
    return { ...permissions, edit: false, delete: false, is_manager: false };
  }
  return permissions;
}

export function getModulePermissions(moduleAccess, userRole, moduleId, platformKey = null) {
  const permissions = resolveModulePermissions(moduleAccess, userRole, moduleId, platformKey);
  return limitLocationChanges(permissions, moduleAccess, userRole, moduleId);
}

function resolveModulePermissions(moduleAccess, userRole, moduleId, platformKey) {
  if (moduleId === 'call_contacts') return getCallContactsPermissions(moduleAccess, userRole, platformKey);
  const isMaster = checkIsMasterAdmin(moduleAccess, userRole);
  if (!isMaster && !planAllowsSubItem(moduleAccess?._tenantEntitlements, moduleId, null)) {
    return { view: false, add: false, edit: false, delete: false, is_manager: false };
  }
  if (moduleId === 'saas_master' || moduleId === 'saas_studio') {
    return { view:isMaster, add:isMaster, edit:isMaster, delete:isMaster, is_manager:isMaster };
  }
  if (moduleId === 'config_master') {
    return { view: isMaster, add: isMaster, edit: isMaster, delete: false, is_manager: isMaster };
  }

  if (!isMaster && !isUserPlatformAllowed(moduleAccess, userRole, platformKey)) {
    return { view: false, add: false, edit: false, delete: false, is_manager: false };
  }

  const m = moduleAccess?.[moduleId];
  const isMobileFieldSafe = (platformKey === 'android' || platformKey === 'ios') &&
    moduleAccess?.tracking_policy === 'LIVE_TRACKING' &&
    (moduleId === 'field_force' || moduleId === 'attendance');

  if (!isMaster && !isMobileFieldSafe && m && typeof m === 'object' && !isPlatformEntryAllowed(m.platforms, null, platformKey)) {
    return { view: false, add: false, edit: false, delete: false, is_manager: false };
  }

  const isAdmin = checkIsAdminRole(userRole);
  if (isAdmin) {
    return { view: true, add: true, edit: true, delete: true, is_manager: true };
  }

  if (!moduleAccess) {
    if (moduleId === 'home') {
      return { view: true, add: false, edit: false, delete: false, is_manager: false };
    }
    return { view: false, add: false, edit: false, delete: false, is_manager: false };
  }

  if (!m) {
    if (moduleId === 'home') {
      return { view: true, add: false, edit: false, delete: false, is_manager: false };
    }
    return { view: false, add: false, edit: false, delete: false, is_manager: false };
  }

  if (m === true) {
    return { view: true, add: true, edit: true, delete: false, is_manager: false };
  }

  if (typeof m === 'object') {
    if (moduleId === 'sales_target_locations' || moduleId === 'finance_gst' || moduleId === 'payroll' || moduleId === 'compliance_assets' || moduleId === 'vendor_management' || moduleId === 'visitor_gate_pass') {
      if (m.view !== true) {
        return { view: false, add: false, edit: false, delete: false, is_manager: false };
      }
      return {
        view: true,
        add: m.add === true,
        edit: m.edit === true,
        delete: m.delete === true,
        is_manager: m.is_manager === true
      };
    }
    if (m.view === false) {
      return { view: false, add: false, edit: false, delete: false, is_manager: false };
    }
    return {
      view: true,
      add: m.add !== false,
      edit: m.edit !== false,
      delete: m.delete === true,
      is_manager: m.is_manager === true
    };
  }

  return { view: false, add: false, edit: false, delete: false, is_manager: false };
}

export function getThemeConfigPermissions(moduleAccess, userRole, platformKey = null, userEmail = '') {
  const role = String(userRole ?? '').trim().toLowerCase();
  const isMaster = checkIsMasterAdmin(moduleAccess, userRole, userEmail);
  const allowed = isMaster || (THEME_CONFIG_ADMIN_ROLES.includes(role) &&
    getModulePermissions(moduleAccess, userRole, 'settings', platformKey).view === true);

  return { view: allowed, add: false, edit: allowed, delete: false };
}

// Sensitive WhatsApp tabs require explicit grants outside the admin presets.
const officialActions = { live_chat:'add', template_sync:'edit', campaign_costs:'view' };
export function officialAction(moduleId, id) {
  return moduleId === 'whatsapp_official' && Object.hasOwn(officialActions,id) ? officialActions[id] : null;
}

export function withOfficialAdminDefaults(access, role) {
  const parent = access?.whatsapp_official;
  if (!parent || parent.view === false || !['admin','masteradmin','master_admin'].includes(String(role || '').toLowerCase())) return access;
  const sub_items = { ...parent.sub_items };
  for (const [id, action] of Object.entries(officialActions)) {
    if (sub_items[id] === undefined) sub_items[id] = { view:true, add:action === 'add', edit:action === 'edit', delete:false };
  }
  return { ...access, whatsapp_official:{ ...(parent === true ? {view:true} : parent), sub_items } };
}

// A subscription can only narrow existing role permissions. Legacy workspaces
// have no control records and keep their pre-catalog behavior.
export function planAllowsSubItem(entitlements, moduleId, subItemId) {
  if (!entitlements || !Object.hasOwn(entitlements, 'PLAN_CONTROL_GEO')) return true;
  const sub = String(subItemId || '').trim().toLowerCase();
  const has = code => entitlements['PLAN_CONTROL_' + code] === true;
  if (moduleId === 'whatsapp_official') return entitlements.WHATSAPP_OFFICIAL === true;
  if (moduleId === 'aicallcenter') return entitlements.AI_VOICE_CALL_CENTER === true;
  if (['ai','new_swan_ai','aiadmin','aiknowledgebase'].includes(moduleId)) return entitlements.AI_SUITE === true;
  if (moduleId === 'attendance' && sub === 'geofencing') return has('GEO');
  if (moduleId === 'user_management_new') {
    if (sub === 'roles') return has('ROLES');
    if (sub === 'hierarchy') return has('HIERARCHY');
    if (sub === 'audit' || sub === 'sessions') return has('AUDIT');
  }
  if (moduleId === 'analytics' || moduleId === 'dashboard') {
    return has('FULL') || (has('BASIC') && (!sub || sub === 'overview'));
  }
  if (['leads','party','recruiter','payroll','channel_ops','channel-operations'].includes(moduleId)) {
    if (sub === 'dashboard' || sub === 'lead_dashboard') return has('DASHBOARDS');
    if (/^(?:0[1-8]|s\d{2}|c0[1-6])(?:$|\s|-)/.test(sub)) return has('STAGES');
  }
  return true;
}

export function getSubItemPermissions(moduleAccess, userRole, moduleId, subItemId, platformKey = null) {
  const permissions = resolveSubItemPermissions(moduleAccess, userRole, moduleId, subItemId, platformKey);
  return limitLocationChanges(permissions, moduleAccess, userRole, moduleId);
}

function resolveSubItemPermissions(moduleAccess, userRole, moduleId, subItemId, platformKey) {
  if (!checkIsMasterAdmin(moduleAccess, userRole) && !planAllowsSubItem(moduleAccess?._tenantEntitlements, moduleId, subItemId)) {
    return { view: false, add: false, edit: false, delete: false, is_manager: false };
  }
  if (moduleId === 'settings' && subItemId === THEME_CONFIG_ID) {
    return getThemeConfigPermissions(moduleAccess, userRole, platformKey);
  }
  const isMaster = checkIsMasterAdmin(moduleAccess, userRole);
  if (moduleId === 'saas_master' || moduleId === 'saas_studio') {
    return { view:isMaster, add:isMaster, edit:isMaster, delete:isMaster, is_manager:isMaster };
  }
  if (moduleId === 'config_master') {
    const parent = getModulePermissions(moduleAccess, userRole, moduleId, platformKey);
    return { view: parent.view, add: parent.add, edit: parent.edit, delete: false };
  }

  const parentPerms = getModulePermissions(moduleAccess, userRole, moduleId, platformKey);
  if (!parentPerms.view) {
    return { view: false, add: false, edit: false, delete: false };
  }

  const m = moduleAccess?.[moduleId];
  const subRaw = (m && typeof m === 'object' && m.sub_items && typeof m.sub_items === 'object')
    ? m.sub_items[subItemId]
    : undefined;
  if (!isMaster && !isPlatformEntryAllowed(typeof subRaw === 'object' ? subRaw?.platforms : null, typeof m === 'object' ? m?.platforms : null, platformKey)) {
    return { view: false, add: false, edit: false, delete: false };
  }

  if (moduleId === 'settings' && subItemId === 'subscription_billing') {
    const billingAdmin = ['admin', 'tenant_admin', 'superadmin'].includes(String(userRole || '').trim().toLowerCase());
    const view = isMaster || (billingAdmin && (subRaw === undefined || subRaw === true || subRaw?.view === true));
    return { view, add: false, edit: false, delete: false };
  }
  if (officialAction(moduleId,subItemId)) {
    const admin = isMaster || String(userRole || '').trim().toLowerCase() === 'admin';
    const view = isMaster || (subRaw === undefined ? admin : subRaw?.view === true);
    const add = view && subItemId === 'live_chat' && (isMaster || (subRaw === undefined ? admin : subRaw?.add === true));
    const edit = view && subItemId === 'template_sync' && (isMaster || (subRaw === undefined ? admin : subRaw?.edit === true));
    return { view, read:view, add, write:add, edit, delete:false, download:view && subItemId === 'live_chat' };
  }
  const isAdmin = checkIsAdminRole(userRole);
  if (isAdmin) {
    return { view: true, add: true, edit: true, delete: true };
  }
  if (moduleId === 'sales_target_locations' || moduleId === 'finance_gst' || moduleId === 'payroll' || moduleId === 'compliance_assets' || moduleId === 'vendor_management' || moduleId === 'visitor_gate_pass') {
    if (subRaw === true) {
      return { view: true, add: parentPerms.add, edit: parentPerms.edit, delete: false };
    }
    if (typeof subRaw === 'object' && subRaw !== null && subRaw.view === true) {
      return {
        view: true,
        add: subRaw.add === true && parentPerms.add,
        edit: subRaw.edit === true && parentPerms.edit,
        delete: subRaw.delete === true && parentPerms.delete
      };
    }
    return { view: false, add: false, edit: false, delete: false };
  }
  // Registration history is opt-in even for module managers. Existing form/draft
  // access retains its legacy parent grant unless explicitly disabled.
  if (moduleId === 'registration') {
    if (subItemId === 'report') {
      if (subRaw !== undefined) {
        if (subRaw === false || subRaw?.view === false) return { view: false, add: false, edit: false, delete: false };
        if (subRaw === true) return { view: true, add: parentPerms.add, edit: parentPerms.edit, delete: false };
        if (typeof subRaw === 'object') {
          return {
            view: subRaw.view !== false,
            add: subRaw.add !== false && parentPerms.add,
            edit: subRaw.edit !== false && parentPerms.edit,
            delete: subRaw.delete === true
          };
        }
      }
      const legacyReport = moduleAccess?.report;
      if (legacyReport === true || legacyReport?.view === true) {
        return {
          view: true,
          add: legacyReport === true ? true : legacyReport.add !== false,
          edit: legacyReport === true ? true : legacyReport.edit !== false,
          delete: legacyReport?.delete === true
        };
      }
      return { view: false, add: false, edit: false, delete: false };
    }
    if (['submitted', 'deleted'].includes(subItemId)) {
      return { view: subRaw === true || subRaw?.view === true, add: false, edit: false, delete: false };
    }
    if (['form', 'drafts'].includes(subItemId)) {
      if (subRaw === false || subRaw?.view === false) return { view: false, add: false, edit: false, delete: false };
      return { ...parentPerms };
    }
    return { view: false, add: false, edit: false, delete: false };
  }
  // This existing page owns three registered views. Legacy explicit log grants
  // retain raw access; the two analytics views require separate explicit grants.
  if (moduleId === 'whatsapp_official' && subItemId === WHATSAPP_LOG_PAGE_ID) {
    return { view: WHATSAPP_LOG_VIEW_IDS.some(id => getSubItemPermissions(moduleAccess, userRole, moduleId, id).view), add: false, edit: false, delete: false };
  }
  if (moduleId === 'whatsapp_official' && WHATSAPP_LOG_VIEW_IDS.includes(subItemId)) {
    const configured = m?.sub_items?.[subItemId];
    const explicit = configured !== undefined ? configured : subItemId === 'sent_logs_raw' ? m?.sub_items?.sent_logs : undefined;
    return {
      view: explicit === true || (typeof explicit === 'object' && explicit?.view === true),
      add: false, edit: false, delete: false
    };
  }
  if (!m || typeof m !== 'object') {
    return { ...parentPerms };
  }

  // If user is a Manager for this module, full unrestricted sub-item access
  if (m.is_manager) {
    return { ...parentPerms };
  }

  const subItems = m.sub_items;
  // If sub_items object is explicitly configured with entries:
  if (subItems && typeof subItems === 'object' && Object.keys(subItems).length > 0) {
    if (subItems[subItemId] !== undefined) {
      const sub = subItems[subItemId];
      if (sub === false || (typeof sub === 'object' && sub.view === false)) {
        return { view: false, add: false, edit: false, delete: false };
      }
      if (sub === true) {
        return { view: true, add: parentPerms.add, edit: parentPerms.edit, delete: false };
      }
      if (typeof sub === 'object') {
        return {
          view: sub.view !== false,
          add: sub.add !== false && parentPerms.add,
          edit: sub.edit !== false && parentPerms.edit,
          delete: sub.delete === true
        };
      }
    } else {
      // Stage 08 (Transfer to Party) in leads: when granular sub_items is configured, only auto-grant to Admins/Managers or users granted Stage 07
      if (moduleId === 'leads' && (subItemId === '08 - Transfer to Party' || subItemId.includes('Transfer to Party') || subItemId.startsWith('08'))) {
        const s07Sub = subItems['07 - Final Stage'];
        const hasS07 = s07Sub === true || (typeof s07Sub === 'object' && s07Sub?.view !== false);
        const allowS08 = Boolean(isAdmin || parentPerms.is_manager === true || hasS07);
        return { view: allowS08 && parentPerms.view, add: allowS08 && parentPerms.add, edit: allowS08 && parentPerms.edit, delete: false };
      }
      // If this is my_leaves in attendance, inherit from my_attendance if not explicitly disabled
      if (moduleId === 'attendance' && subItemId === 'my_leaves') {
        const myAttView = subItems['my_attendance'] ? (subItems['my_attendance'].view !== false) : true;
        return { view: myAttView, add: parentPerms.add, edit: parentPerms.edit, delete: false };
      }
      // If this is live_tracking in attendance, STRICT DEFAULT-DENY for regular employees!
      // Only Master Admin, Admin, or attendance manager (is_manager) should have access.
      if (moduleId === 'attendance' && subItemId === 'live_tracking') {
        const isPrivileged = isAdmin || parentPerms.is_manager === true;
        return { view: isPrivileged, add: isPrivileged, edit: isPrivileged, delete: false };
      }
      // If this is field_force sub-items:
      // Form Studio, Live Radar & App Health Audit are STRICTLY supervisory / admin-only tools.
      if (moduleId === 'field_force') {
        if (subItemId === 'device_health') {
          const rLower = String(userRole || '').trim().toLowerCase();
          const hasLiveRadarGrant =
            subItems['live_radar'] === true ||
            (typeof subItems['live_radar'] === 'object' && subItems['live_radar']?.view === true);
          const isPrivileged =
            isAdmin ||
            parentPerms.is_manager === true ||
            ['hr', 'manager', 'hod'].includes(rLower) ||
            hasLiveRadarGrant;
          return { view: isPrivileged, add: isPrivileged, edit: isPrivileged, delete: false };
        }
        if (subItemId === 'form_studio' || subItemId === 'live_radar') {
          const isPrivileged = isAdmin || parentPerms.is_manager === true;
          return { view: isPrivileged, add: isPrivileged, edit: isPrivileged, delete: false };
        }
        return { view: parentPerms.view, add: parentPerms.add, edit: parentPerms.edit, delete: false };
      }
      // If this is dashboard or holidays in checklist, inherit from parent checklist view if not explicitly disabled
      if (moduleId === 'checklist' && (subItemId === 'dashboard' || subItemId === 'holidays')) {
        return { view: parentPerms.view, add: parentPerms.add, edit: parentPerms.edit, delete: false };
      }
      // If this is email_config tabs, inherit from parent email_config view if not explicitly disabled
      if (moduleId === 'email_config') {
        return { view: parentPerms.view, add: parentPerms.add, edit: parentPerms.edit, delete: false };
      }
      // Legacy Settings users inherit tab visibility, never credential-management power.
      if (moduleId === 'settings' && INTEGRATION_PAGE_IDS.includes(subItemId)) {
        return { view: parentPerms.view, add: false, edit: false, delete: false };
      }
      if (moduleId === 'analytics' && ['party-master-dashboard', 'order-desk-calling', 'order-pipeline', 'complaint-dashboard'].includes(subItemId)) {
        return { view: parentPerms.view, add: false, edit: false, delete: false };
      }
      if (moduleId === 'task_planner') {
        return { view: parentPerms.view, add: parentPerms.add, edit: parentPerms.edit, delete: false };
      }
      if (moduleId === 'settings' && subItemId === 'recruiter_workload') {
        const recCfg = subItems['recruiter_config'];
        if (recCfg !== undefined) {
          const isView = typeof recCfg === 'object' ? recCfg.view !== false : !!recCfg;
          const isAdd = typeof recCfg === 'object' ? recCfg.add !== false : !!recCfg;
          const isEdit = typeof recCfg === 'object' ? recCfg.edit !== false : !!recCfg;
          return { view: isView, add: isAdd && parentPerms.add, edit: isEdit && parentPerms.edit, delete: false };
        }
        return { view: parentPerms.view, add: parentPerms.add, edit: parentPerms.edit, delete: false };
      }
      // Field Executive App inner tabs inherit from parent mobile_dashboard permission when unset
      if (moduleId === 'field_force' && ['field_exec_home', 'field_exec_tasks', 'field_exec_checkin', 'field_exec_completed'].includes(subItemId)) {
        const execPerm = subItems['mobile_dashboard'];
        if (execPerm !== undefined) {
          const isView = typeof execPerm === 'object' ? execPerm.view !== false : !!execPerm;
          const isAdd = typeof execPerm === 'object' ? execPerm.add === true : !!execPerm;
          const isEdit = typeof execPerm === 'object' ? execPerm.edit === true : !!execPerm;
          return {
            view: isView,
            add: isView && (typeof execPerm === 'object' && 'add' in execPerm ? isAdd : parentPerms.add),
            edit: isView && (typeof execPerm === 'object' && 'edit' in execPerm ? isEdit : parentPerms.edit),
            delete: false
          };
        }
        return { view: parentPerms.view, add: parentPerms.add, edit: parentPerms.edit, delete: false };
      }
      // Live GPS & Playback sub-tabs inherit from parent live_radar permission when unset
      if (moduleId === 'field_force' && ['live_radar_tracking', 'live_radar_playback', 'live_radar_india', 'live_radar_vouchers', 'live_radar_compliance'].includes(subItemId)) {
        const radarPerm = subItems['live_radar'];
        if (radarPerm !== undefined) {
          const isView = typeof radarPerm === 'object' ? radarPerm.view !== false : !!radarPerm;
          const isAdd = typeof radarPerm === 'object' ? radarPerm.add === true : !!radarPerm;
          const isEdit = typeof radarPerm === 'object' ? radarPerm.edit === true : !!radarPerm;
          return {
            view: isView,
            add: isView && (typeof radarPerm === 'object' && 'add' in radarPerm ? isAdd : parentPerms.add),
            edit: isView && (typeof radarPerm === 'object' && 'edit' in radarPerm ? isEdit : parentPerms.edit),
            delete: false
          };
        }
        return { view: parentPerms.view, add: parentPerms.add, edit: parentPerms.edit, delete: false };
      }
      // If this is order_pipeline in settings, inherit from parent settings view if not explicitly disabled
      if (moduleId === 'settings' && subItemId === 'order_pipeline') {
        return { view: parentPerms.view, add: parentPerms.add, edit: parentPerms.edit, delete: false };
      }
      // If this is complaints_config in settings, inherit from parent settings view if not explicitly disabled
      if (moduleId === 'settings' && subItemId === 'complaints_config') {
        return { view: parentPerms.view, add: parentPerms.add, edit: parentPerms.edit, delete: false };
      }
      // If this is holidays in settings, inherit from parent settings view if not explicitly disabled
      if (moduleId === 'settings' && subItemId === 'holidays') {
        return { view: parentPerms.view, add: parentPerms.add, edit: parentPerms.edit, delete: false };
      }
      // If this is end_customers in channel_ops or party, inherit from parent permissions if not explicitly disabled
      if ((moduleId === 'channel_ops' || moduleId === 'party') && subItemId === 'end_customers') {
        return { view: parentPerms.view, add: parentPerms.add, edit: parentPerms.edit, delete: false };
      }
      // Granular End Customer sub-pages inherit from end_customers (if set) or parent permissions when unset
      if (moduleId === 'channel_ops' && ['end_customer_approvals', 'end_customer_party_links', 'end_customer_daily_tracker'].includes(subItemId)) {
        const basePerm = subItems['end_customers'];
        if (basePerm !== undefined) {
          const isView = typeof basePerm === 'object' ? basePerm.view !== false : !!basePerm;
          const isAdd = typeof basePerm === 'object' ? basePerm.add === true : !!basePerm;
          const isEdit = typeof basePerm === 'object' ? basePerm.edit === true : !!basePerm;
          return {
            view: isView,
            add: isView && (typeof basePerm === 'object' && 'add' in basePerm ? isAdd : parentPerms.add),
            edit: isView && (typeof basePerm === 'object' && 'edit' in basePerm ? isEdit : parentPerms.edit),
            delete: false
          };
        }
        return { view: parentPerms.view, add: parentPerms.add, edit: parentPerms.edit, delete: false };
      }
      // If this is complaint stages (c01..c06) in channel_ops, inherit from complaints if not explicitly disabled
      if (moduleId === 'channel_ops' && /^c\d{2}$/i.test(subItemId)) {
        const compPerm = subItems['complaints'];
        if (compPerm !== undefined) {
          const isView = typeof compPerm === 'object' ? compPerm.view !== false : !!compPerm;
          const isAdd = typeof compPerm === 'object' ? compPerm.add !== false : !!compPerm;
          const isEdit = typeof compPerm === 'object' ? compPerm.edit !== false : !!compPerm;
          return { view: isView, add: isAdd && parentPerms.add, edit: isEdit && parentPerms.edit, delete: false };
        }
        return { view: parentPerms.view, add: parentPerms.add, edit: parentPerms.edit, delete: false };
      }
      // If this is all_orders or individual stages (s01..s13) in channel_ops, inherit from parent order_pipeline if not explicitly disabled
      if (moduleId === 'channel_ops' && (subItemId === 'all_orders' || /^s\d{2}$/i.test(subItemId))) {
        const pipePerm = subItems['order_pipeline'];
        if (pipePerm !== undefined) {
          const isView = typeof pipePerm === 'object' ? pipePerm.view !== false : !!pipePerm;
          const isAdd = typeof pipePerm === 'object' ? pipePerm.add !== false : !!pipePerm;
          const isEdit = typeof pipePerm === 'object' ? pipePerm.edit !== false : !!pipePerm;
          return { view: isView, add: isAdd && parentPerms.add, edit: isEdit && parentPerms.edit, delete: false };
        }
        return { view: parentPerms.view, add: parentPerms.add, edit: parentPerms.edit, delete: false };
      }
      // Legacy WhatsApp Unofficial alias compatibility (templates <-> live_chat)
      if (moduleId === 'whatsapp_unofficial' && subItemId === 'templates' && subItems['live_chat'] !== undefined) {
        const legacy = subItems['live_chat'];
        const isAllowed = typeof legacy === 'object' ? legacy.view !== false : !!legacy;
        return { view: isAllowed, add: parentPerms.add, edit: parentPerms.edit, delete: false };
      }
      // If granular sub_items is defined for this module and subItemId is NOT in it -> Denied!
      return { view: false, add: false, edit: false, delete: false };
    }
  }

  // Fallback for legacy assigned_steps (e.g. leads / recruiter):
  if (Array.isArray(m.assigned_steps)) {
    const isAssigned = m.assigned_steps.includes(subItemId);
    if (!isAssigned) {
      if (moduleId === 'leads' && (subItemId === '08 - Transfer to Party' || subItemId.includes('Transfer to Party') || subItemId.startsWith('08'))) {
        const hasS07Step = m.assigned_steps.some(st => String(st || '').trim().startsWith('07') || String(st || '').toLowerCase().includes('final stage'));
        const allowS08 = Boolean(isAdmin || parentPerms.is_manager === true || hasS07Step);
        return { view: allowS08 && parentPerms.view, add: allowS08 && parentPerms.add, edit: allowS08 && parentPerms.edit, delete: false };
      }
      return { view: false, add: false, edit: false, delete: false };
    }
  }

  // Module-specific defensive security fallbacks when granular sub_items is not configured:
  const isHodOrManager = userRole === 'manager' || userRole === 'hod' || m.is_manager === true;

  if (moduleId === 'attendance') {
    const isBasicEmployeeTab = ['my_attendance', 'my_leaves', 'monthly_logs', 'regularization'].includes(subItemId);
    if (!isHodOrManager && !isBasicEmployeeTab) {
      return { view: false, add: false, edit: false, delete: false };
    }
    // live_tracking is privileged supervisory radar: restricted to Admin or explicit attendance manager
    if (subItemId === 'live_tracking' && !isAdmin && parentPerms.is_manager !== true) {
      return { view: false, add: false, edit: false, delete: false };
    }
  }


  if (moduleId === 'field_force') {
    if (subItemId === 'device_health' && !isAdmin && parentPerms.is_manager !== true && !isHodOrManager && String(userRole || '').trim().toLowerCase() !== 'hr') {
      return { view: false, add: false, edit: false, delete: false };
    }
    if (!isAdmin && parentPerms.is_manager !== true) {
      if (subItemId === 'form_studio' || subItemId === 'live_radar') {
        return { view: false, add: false, edit: false, delete: false };
      }
    }
  }

  if (moduleId === 'user_management_new' && !isHodOrManager) {
    const isPrivilegedTab = ['roles', 'audit', 'sessions'].includes(subItemId);
    if (isPrivilegedTab) {
      return { view: false, add: false, edit: false, delete: false };
    }
  }

  if (moduleId === 'email_config' && !isHodOrManager) {
    const isPrivilegedTab = ['smtp', 'test'].includes(subItemId);
    if (isPrivilegedTab) {
      return { view: false, add: false, edit: false, delete: false };
    }
  }

  if (moduleId === 'aiadmin' && !isHodOrManager) {
    const isPrivilegedTab = ['billing', 'models'].includes(subItemId);
    if (isPrivilegedTab) {
      return { view: false, add: false, edit: false, delete: false };
    }
  }

  if (moduleId === 'checklist' && !isHodOrManager) {
    const isPrivilegedTab = ['templates', 'compliance'].includes(subItemId);
    if (isPrivilegedTab) {
      return { view: false, add: false, edit: false, delete: false };
    }
  }

  if (moduleId === 'delegation' && !isHodOrManager) {
    if (subItemId === 'all') {
      return { view: false, add: false, edit: false, delete: false };
    }
  }

  if (moduleId === 'channel_ops' && !isHodOrManager) {
    if (subItemId === 'frequency_rules') {
      return { view: false, add: false, edit: false, delete: false };
    }
  }

  return { ...parentPerms };
}

export function filterVisibleSubTabs(moduleAccess, userRole, moduleId, tabsList = []) {
  if (checkIsMasterAdmin(moduleAccess, userRole)) return tabsList;

  return tabsList.filter(tab => {
    if (moduleId === 'settings' && tab.id === INTEGRATION_PAGE.id && tab.subItems?.length) {
      return canViewIntegrations(moduleAccess, userRole);
    }
    const perms = getSubItemPermissions(moduleAccess, userRole, moduleId, tab.id);
    return perms.view === true;
  });
}

export function canViewIntegrations(moduleAccess, userRole) {
  return INTEGRATION_TABS.some(tab => getSubItemPermissions(moduleAccess, userRole, 'settings', tab.id).view);
}

/**
 * CRM-wide Export Data Additional Power guard.
 * Enforces Manage Access -> Additional Powers (`can_export_data`).
 * - Master Admin: always allowed.
 * - Explicit `can_export_data === true`: allowed.
 * - Explicit `can_export_data === false`: denied (even for Tenant Admin).
 * - Legacy combined `can_import_export === true`: allowed.
 * - Tenant Admin role without explicit false: allowed.
 * - All other users without explicit power: denied.
 */
export function canUserExportData(moduleAccess, userRole, userEmail = '') {
  if (checkIsMasterAdmin(moduleAccess, userRole, userEmail)) return true;
  if (moduleAccess?.can_export_data === true) return true;
  if (moduleAccess?.can_export_data === false) return false;
  if (moduleAccess?.can_import_export === true) return true;
  return checkIsAdminRole(userRole);
}

/**
 * CRM-wide Import Data Additional Power guard.
 * Enforces Manage Access -> Additional Powers (`can_import_data`).
 */
export function canUserImportData(moduleAccess, userRole, userEmail = '') {
  if (checkIsMasterAdmin(moduleAccess, userRole, userEmail)) return true;
  if (moduleAccess?.can_import_data === true) return true;
  if (moduleAccess?.can_import_data === false) return false;
  if (moduleAccess?.can_import_export === true) return true;
  return checkIsAdminRole(userRole);
}
