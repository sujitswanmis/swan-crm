'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  X,
  Shield,
  Search,
  ChevronDown,
  ChevronRight,
  Save,
  Loader2,
  Sparkles,
  LockKeyhole,
  Info
} from 'lucide-react';
import { MODULES_CONFIG } from '@/config/modulesConfig';
import { ROLE_PRESETS } from '../utils/rolePresets';
import { groupModulesBySidebarOrder, getMatrixSectionLabel } from '../utils/matrixDisplayOrder';
import { INTEGRATION_PAGE_IDS } from '@/config/integrationsConfig';
import {
  officialAction,
  withOfficialAdminDefaults,
  getSubItemPermissions,
  enforcePolicyPlatformSafety,
  checkIsAdminRole,
  checkIsMasterAdmin
} from '@/utils/permissionUtils';
import { TAB_TO_ALLOWED_PROCESSES } from '@/utils/saasEntitlements';
import { WHATSAPP_LOG_VIEW_IDS } from '@/config/whatsappMessageLogsConfig';
import {
  AllowedPlatformsBar,
  PlatformRowPills,
  resolveNormalizedPlatforms,
  togglePlatformKeyInMap,
  cleanPlatformsForSave
} from '../components/PlatformAccessPills';
import { crmConfirm } from '@/components/common/GlobalAlertDialog';

const OPERATIONAL_POWERS = [
  { key: 'can_manage_integrations', label: '🔌 Manage Integrations & API Credentials', desc: 'Allows managing API keys, external connections and Meta lead sync within authorized tenant and branch scope' },
  { key: 'can_import_data', label: '📥 Import Data Power (Excel / CSV)', desc: 'Allows bulk uploading and importing Excel/CSV files across permitted CRM modules' },
  { key: 'can_export_data', label: '📤 Export / Download Data Power (Excel / CSV)', desc: 'Allows exporting and downloading Excel/CSV reports across permitted CRM modules' },
  { key: 'can_assign_leads', label: '👥 Lead Assignment Power', desc: 'Allows assigning and reallocating leads to team members' },
  { key: 'can_delete_leads', label: '🗑️ Delete Records & Leads Power', desc: 'Allows deleting leads from pipeline and report tables' },
  { key: 'can_claim_unassigned', label: '🎯 Claim Open Leads Power', desc: 'Allows taking ownership of unassigned leads from open pool' },
  { key: 'can_bulk_actions', label: '⚡ Bulk Operations Power', desc: 'Allows bulk status changes and multi-lead batch actions' },
  { key: 'can_view_all_companies', label: '🏢 Multi-Company Full Access', desc: 'Allows viewing leads and data across all company entities' },
  { key: 'can_self_reset_password', label: '🔑 Self Password Reset', desc: 'Allows self password reset via Email OTP on login screen' },
  { key: 'can_access_audit_logs', label: '📜 View Activity Audit Logs', desc: 'Allows viewing security audit logs and event history in Settings' },
  { key: 'can_manage_settings', label: '⚙️ Edit CRM Pipeline Config', desc: 'Allows modifying stages, sources, and system preferences' },
  { key: 'can_manage_column_data', label: '🛠️ Column Data Manager & Bulk Edit Power', desc: 'Allows bulk updating column values and find-and-replace across lead reports' },
  { key: 'can_view_all_drafts', label: '📋 View All Team Drafts (Common Pool Access)', desc: 'Allows viewing, searching, and completing adhoora/incomplete draft registrations created by any user in New Lead Registration' },
  { key: 'allow_multi_punch', label: '🔄 Multiple Punch In/Out Power (Multi-Punch Duty)', desc: 'Allows employee to punch in and out multiple times a day (for field/split shifts). Default is strict 1-time punch.' },
  { key: 'can_decrease_recruiter_stage', label: '📉 Demote / Decrease Recruiter Stage Power', desc: 'Allows demoting, reverting, or decreasing candidate stages backwards (e.g. S08 to S07/S06). Normal recruiters can only advance forward.' },
  { key: 'require_lead_work_checkin', label: '⏱️ Lead Check-In / Check-Out Required (Default ON)', desc: 'Requires employee to Check-In inside Lead Update History before updating status, remarks, follow-ups or details. Turn OFF to allow direct updates without Check-In.', defaultOn: true }
];

const TABLE_COLUMNS = [
  { id: 'page', label: 'Module / Page / Sub-Page / Tab', width: 410, minWidth: 230 },
  { id: 'view', label: 'VIEW', width: 78, minWidth: 60 },
  { id: 'add', label: 'ADD', width: 78, minWidth: 60 },
  { id: 'edit', label: 'EDIT / SAVE', width: 100, minWidth: 80 },
  { id: 'delete', label: 'DELETE', width: 78, minWidth: 60 },
  { id: 'platforms', label: 'PLATFORMS (Web / Win / And / iOS)', width: 228, minWidth: 195 }
];
const COLUMN_WIDTHS_KEY = 'crm-permission-matrix-modal-column-widths';
const COLUMN_COUNT = TABLE_COLUMNS.length;

const detachRoleLink = (state) => {
  const baseRole =
    state.custom_access_base_role ||
    state.role_template_name ||
    state.role_preset_name ||
    '';
  const next = { ...state };
  delete next.role_template_id;
  delete next.role_template_name;
  delete next.role_preset_key;
  delete next.role_preset_name;
  next.is_custom_access = true;
  next.custom_access_updated_at = new Date().toISOString();
  if (baseRole) next.custom_access_base_role = baseRole;
  return next;
};

const isThemeConfig = (moduleId, subId) => moduleId === 'settings' && subId === 'theme-config';

const getAssignableSubItems = (module) =>
  (module.subItems || []).filter(sub => !isThemeConfig(module.id, sub.id));

function withoutThemeConfigPermission(access) {
  const subItems = access.settings?.sub_items;
  if (!subItems || !Object.hasOwn(subItems, 'theme-config')) return access;
  const assignable = { ...subItems };
  delete assignable['theme-config'];
  return { ...access, settings: { ...access.settings, sub_items: assignable } };
}

function readColumnWidths() {
  try {
    if (typeof window === 'undefined') return {};
    const stored = JSON.parse(window.localStorage.getItem(COLUMN_WIDTHS_KEY) || '{}');
    return Object.fromEntries(
      TABLE_COLUMNS.filter(c => Number.isFinite(stored[c.id]))
        .map(c => [c.id, Math.max(c.minWidth, Math.min(stored[c.id], 700))])
    );
  } catch {
    return {};
  }
}

function saveColumnWidths(widths) {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(COLUMN_WIDTHS_KEY, JSON.stringify(widths));
    }
  } catch {
    // Graceful fallback
  }
}

// Pure permission resolution helpers (safe inside hooks and functional setAccessForm updaters)
const isSubViewOnlyItem = (mod, subId) => {
  const isLocked = mod?.roleAssignable === false || mod?.masterAdminOnly === true;
  return Boolean(
    isLocked ||
    mod?.viewOnly ||
    subId === 'lead_dashboard' ||
    subId === 'hourly_work' ||
    (mod?.id === 'registration' && ['submitted', 'deleted'].includes(subId)) ||
    (mod?.id === 'whatsapp_official' && WHATSAPP_LOG_VIEW_IDS.includes(subId))
  );
};

const getModulePermsFrom = (formState, moduleId) => {
  const m = formState?.[moduleId];
  if (moduleId === 'home') {
    if (m?.view === false) return { view: false, add: false, edit: false, delete: false };
    return { view: true, add: false, edit: false, delete: false };
  }
  if (!m) return { view: false, add: false, edit: false, delete: false };
  if (m === true) return { view: true, add: true, edit: true, delete: false };
  if (m.view === false) return { view: false, add: false, edit: false, delete: false };
  return {
    view: true,
    add: m.add ?? m.write ?? true,
    edit: m.edit ?? true,
    delete: m.delete === true
  };
};

const getSubItemPermsFrom = (formState, moduleId, subId) => {
  if (isThemeConfig(moduleId, subId)) return { view: false, add: false, edit: false, delete: false };
  const parentPerms = getModulePermsFrom(formState, moduleId);
  if (!parentPerms.view) return { view: false, add: false, edit: false, delete: false };
  if (officialAction(moduleId, subId) || (moduleId === 'whatsapp_official' && WHATSAPP_LOG_VIEW_IDS.includes(subId))) {
    return getSubItemPermissions(formState, '', moduleId, subId);
  }
  // Keep tab checkboxes aligned with the same fallback used by the integration server.
  if (moduleId === 'settings' && INTEGRATION_PAGE_IDS.includes(subId)) {
    return getSubItemPermissions(formState, '', moduleId, subId);
  }
  const m = formState?.[moduleId] || {};
  const subs = m.sub_items || {};

  // Explicit sub-item configuration in module_access
  if (subs && typeof subs === 'object' && subs[subId] !== undefined) {
    const sub = subs[subId];
    if (sub === false || sub.view === false) {
      return { view: false, add: false, edit: false, delete: false };
    }
    if (sub === true) {
      return { view: true, add: parentPerms.add, edit: parentPerms.edit, delete: parentPerms.delete };
    }
    return {
      view: true,
      add: sub.add !== false && parentPerms.add,
      edit: sub.edit !== false && parentPerms.edit,
      delete: sub.delete === true
    };
  }

  // Support assigned_steps (e.g. leads pipeline stages or recruiter steps)
  if (Array.isArray(m.assigned_steps) && !m.is_manager) {
    const isAssigned = m.assigned_steps.includes(subId);
    if (!isAssigned) {
      return { view: false, add: false, edit: false, delete: false };
    }
  }

  // Default: Inherit parent module's active permissions (matching TeamManagement pattern)
  return { ...parentPerms };
};

const materializeSubItems = (formState, mod) => {
  const subs = {};
  const rawSubs = (formState?.[mod.id] && typeof formState[mod.id] === 'object' && formState[mod.id].sub_items) || {};
  const parentActive = getModulePermsFrom(formState, mod.id).view;
  getAssignableSubItems(mod).forEach(s => {
    const existingPlat = typeof rawSubs[s.id] === 'object' ? rawSubs[s.id]?.platforms : undefined;
    if (!parentActive) {
      subs[s.id] = {
        view: false,
        add: false,
        edit: false,
        delete: false,
        ...(existingPlat ? { platforms: existingPlat } : {})
      };
    } else {
      const resolved = getSubItemPermsFrom(formState, mod.id, s.id);
      const subViewOnly = isSubViewOnlyItem(mod, s.id);
      subs[s.id] = {
        view: resolved.view,
        add: subViewOnly ? false : resolved.add,
        edit: subViewOnly ? false : resolved.edit,
        delete: subViewOnly ? false : resolved.delete,
        ...(existingPlat ? { platforms: existingPlat } : {})
      };
    }
  });
  return subs;
};

export default function PermissionMatrixModal({
  isOpen,
  onClose,
  user,
  onSave,
  saving = false,
  customRoles = [],
  isMasterAdmin = false,
  moduleUsage = []
}) {
  const [accessForm, setAccessForm] = useState({});
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedModules, setExpandedModules] = useState({});
  const [error, setError] = useState('');
  const [mobilePowersOpen, setMobilePowersOpen] = useState(false);

  // Column Resizing State
  const [columnWidths, setColumnWidths] = useState(readColumnWidths);
  const [resizingColumn, setResizingColumn] = useState(null);
  const [hoveredColumn, setHoveredColumn] = useState(null);
  const resizingRef = useRef(null);
  const widthsRef = useRef(columnWidths);

  // Available Presets (exclude Master Admin for standard accounts)
  const availablePresets = useMemo(() => {
    return ROLE_PRESETS.filter(p => p.key !== 'master_admin');
  }, []);

  // Only role-assignable modules for staff accounts; Master Admin modules only visible if viewer is Master Admin
  const assignableModules = useMemo(() => {
    return MODULES_CONFIG.filter(m => {
      if (
        isMasterAdmin && (
          m.id === 'config_master' ||
          m.id === 'saas_master' ||
          m.id === 'public_users' ||
          m.id === 'offline_rule' ||
          m.id === 'admin_message_config'
        )
      ) {
        return true;
      }
      return m.roleAssignable !== false && m.masterAdminOnly !== true && m.category !== 'Master Admin';
    });
  }, [isMasterAdmin]);

  useEffect(() => {
    if (user && user.module_access) {
      const initialAccess = withOfficialAdminDefaults(withoutThemeConfigPermission({ ...user.module_access }), user.role);
      setAccessForm(initialAccess);
      const initialExpanded = {};
      assignableModules.forEach(mod => {
        if (!mod.subItems?.length) return;
        const modEntry = initialAccess[mod.id];
        if (!modEntry || modEntry === true || modEntry.view === false) return;
        const assignable = getAssignableSubItems(mod);
        const activeCount = assignable.filter(s => getSubItemPermsFrom(initialAccess, mod.id, s.id).view).length;
        if (activeCount > 0 && activeCount < assignable.length) {
          initialExpanded[mod.id] = true;
        }
      });
      setExpandedModules(initialExpanded);
    } else {
      setAccessForm({});
      setExpandedModules({});
    }
    setSearchQuery('');
    setError('');
  }, [user, isOpen, assignableModules]);

  // Filter modules based on search
  const query = searchQuery.trim().toLowerCase();
  const visibleModules = useMemo(() => {
    if (!query) return assignableModules;
    return assignableModules.filter(module => {
      const matchLabel = (module.label || '').toLowerCase().includes(query);
      const matchCat = (module.category || '').toLowerCase().includes(query);
      const matchSection = getMatrixSectionLabel(module).toLowerCase().includes(query);
      const matchSubs = (module.subItems || []).some(s => (s.label || '').toLowerCase().includes(query) || (s.tabLabel || '').toLowerCase().includes(query));
      const matchGroups = (module.subItemGroups || []).some(g => (g.label || '').toLowerCase().includes(query));
      return matchLabel || matchCat || matchSection || matchSubs || matchGroups;
    });
  }, [assignableModules, query]);

  const moduleUsageMap = useMemo(() => {
    const map = new Map();
    (moduleUsage || []).forEach(m => {
      if (m?.process_code) map.set(m.process_code, m);
    });
    return map;
  }, [moduleUsage]);

  const getRowSeatUsage = (moduleId, subId = null) => {
    if (!moduleUsageMap.size) return null;
    const key = subId && moduleId === 'channel_ops' ? subId : moduleId;
    const candidates = TAB_TO_ALLOWED_PROCESSES[key] || [];
    if (!candidates.length) return null;
    const preferred = candidates.includes('LEADS_WITH_CALLING') && moduleUsageMap.has('LEADS_WITH_CALLING')
      ? moduleUsageMap.get('LEADS_WITH_CALLING')
      : candidates.map(code => moduleUsageMap.get(code)).find(Boolean);
    if (!preferred || !preferred.licensed_seats) return null;
    const used = Number(preferred.used_seats ?? 0);
    const licensed = Number(preferred.licensed_seats || 0);
    return {
      used,
      licensed,
      isOver: licensed > 0 && used > licensed,
      isFull: licensed > 0 && used >= licensed,
      isWarn: licensed > 0 && used < licensed && (used / licensed) >= 0.8
    };
  };

  const moduleSections = useMemo(() => groupModulesBySidebarOrder(visibleModules), [visibleModules]);

  const tableWidth = TABLE_COLUMNS.reduce((sum, c) => sum + (columnWidths[c.id] || c.width), 0);

  if (!isOpen || !user) return null;

  // Expand / Collapse helper
  const isExpanded = (id, children = []) => {
    return expandedModules[id] ?? (query.length > 0 && children.some(c => (c.label || '').toLowerCase().includes(query)));
  };

  const toggleExpanded = (id, children = []) => {
    setExpandedModules(prev => {
      const autoExp = query.length > 0 && children.some(c => (c.label || '').toLowerCase().includes(query));
      return { ...prev, [id]: !(prev[id] ?? autoExp) };
    });
  };

  // Column Resizing Handlers
  const setColumnWidth = (column, width) => {
    const next = { ...widthsRef.current, [column.id]: Math.max(column.minWidth, Math.min(width, 700)) };
    widthsRef.current = next;
    setColumnWidths(next);
  };

  const startResize = (event, column) => {
    event.preventDefault();
    resizingRef.current = {
      id: column.id,
      startX: event.clientX,
      startWidth: widthsRef.current[column.id] || column.width
    };
    setResizingColumn(column.id);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const moveResize = (event, column) => {
    const active = resizingRef.current;
    if (!active || active.id !== column.id) return;
    setColumnWidth(column, active.startWidth + event.clientX - active.startX);
  };

  const stopResize = () => {
    if (!resizingRef.current) return;
    resizingRef.current = null;
    setResizingColumn(null);
    saveColumnWidths(widthsRef.current);
  };

  const resetColumnWidth = column => {
    const next = { ...widthsRef.current };
    delete next[column.id];
    widthsRef.current = next;
    setColumnWidths(next);
    saveColumnWidths(next);
  };

  const isTargetMasterAdmin = Boolean(user && checkIsMasterAdmin(user.module_access, user.role, user.email));
  const isTargetAdmin = Boolean(user && (isTargetMasterAdmin || checkIsAdminRole(user.role)));

  const getModulePerms = (moduleId) => getModulePermsFrom(accessForm, moduleId);
  const getSubItemPerms = (moduleId, subId) => getSubItemPermsFrom(accessForm, moduleId, subId);

  // Toggle Handlers
  const handleToggleModulePerm = (module, perm) => {
    if (isTargetAdmin || module.roleAssignable === false || module.masterAdminOnly === true) return;
    const currentlyActive = getModulePermsFrom(accessForm, module.id).view;
    if (perm === 'view' && !currentlyActive && module.subItems?.length) {
      setExpandedModules(e => ({ ...e, [module.id]: true }));
    }
    setAccessForm(prev => {
      const current = (prev[module.id] && typeof prev[module.id] === 'object') ? prev[module.id] : {};
      const currentPerms = getModulePermsFrom(prev, module.id);
      const nextVal = !currentPerms[perm];

      if (perm === 'view') {
        if (!nextVal) {
          const nextState = detachRoleLink(prev);
          delete nextState[module.id];
          if (module.id === 'registration') delete nextState.report;
          return nextState;
        } else {
          const allowWrite = !module.viewOnly;
          const updated = {
            ...(current.platforms ? { platforms: current.platforms } : {}),
            ...(current.is_manager ? { is_manager: true } : {}),
            view: true,
            read: true,
            write: allowWrite ? (current.write ?? true) : false,
            add: allowWrite ? (current.add ?? true) : false,
            edit: allowWrite ? (current.edit ?? true) : false,
            delete: allowWrite ? (current.delete ?? false) : false
          };
          if (module.subItems?.length) {
            const defaultSubs = {};
            getAssignableSubItems(module).forEach(s => {
              const prevPlat = current.sub_items?.[s.id]?.platforms;
              const subViewOnly = isSubViewOnlyItem(module, s.id);
              if (officialAction(module.id, s.id)) return;
              defaultSubs[s.id] = {
                view: true,
                add: !subViewOnly,
                edit: !subViewOnly,
                delete: false,
                ...(prevPlat ? { platforms: prevPlat } : {})
              };
            });
            updated.sub_items = defaultSubs;
          }
          return { ...detachRoleLink(prev), [module.id]: updated };
        }
      } else {
        const wasParentActive = currentPerms.view;
        let nextSubs = current.sub_items;
        if (module.subItems?.length) {
          const baseSubs = materializeSubItems(prev, module);
          nextSubs = { ...baseSubs };
          getAssignableSubItems(module).forEach(s => {
            if (isSubViewOnlyItem(module, s.id) || (nextVal && officialAction(module.id, s.id))) return;
            if (!wasParentActive && nextVal) {
              nextSubs[s.id] = { ...baseSubs[s.id], view: true, [perm]: true };
            } else if (wasParentActive && baseSubs[s.id]?.view) {
              nextSubs[s.id] = { ...baseSubs[s.id], [perm]: nextVal };
            }
          });
        }
        const updated = {
          ...current,
          [perm]: nextVal,
          view: true,
          read: true,
          ...(nextSubs ? { sub_items: nextSubs } : {})
        };
        if (perm === 'add') updated.write = nextVal;
        return { ...detachRoleLink(prev), [module.id]: updated };
      }
    });
  };

  const handleToggleSubItemPerm = (module, subId, perm) => {
    if (isTargetAdmin || isThemeConfig(module.id, subId)) return;
    if (module.roleAssignable === false || module.masterAdminOnly === true) return;
    setAccessForm(prev => {
      const parentPerms = getModulePermsFrom(prev, module.id);
      const wasParentActive = parentPerms.view;
      const currentRawParent = (prev[module.id] && typeof prev[module.id] === 'object') ? prev[module.id] : {};
      const baseSubs = materializeSubItems(prev, module);
      const curSub = baseSubs[subId] || { view: false, add: false, edit: false, delete: false };
      const nextVal = !curSub[perm];
      const subViewOnly = isSubViewOnlyItem(module, subId);

      const action = officialAction(module.id, subId);
      if (perm !== 'view' && (subViewOnly || (action && action !== perm))) return prev;

      let updatedSub;
      if (perm === 'view') {
        if (!nextVal) {
          updatedSub = {
            ...(curSub.platforms ? { platforms: curSub.platforms } : {}),
            view: false,
            add: false,
            edit: false,
            delete: false
          };
        } else {
          updatedSub = {
            ...(curSub.platforms ? { platforms: curSub.platforms } : {}),
            view: true,
            add: subViewOnly || action ? false : (wasParentActive ? parentPerms.add : true),
            edit: subViewOnly || action ? false : (wasParentActive ? parentPerms.edit : true),
            delete: false
          };
        }
      } else {
        updatedSub = {
          ...curSub,
          [perm]: nextVal,
          ...(nextVal ? { view: true } : {})
        };
      }

      const nextSubs = { ...baseSubs, [subId]: updatedSub };
      const activeSubCount = (module.subItems || []).filter(s => nextSubs[s.id]?.view === true).length;

      if (activeSubCount === 0) {
        const nextState = detachRoleLink(prev);
        delete nextState[module.id];
        if (module.id === 'registration') delete nextState.report;
        return nextState;
      }

      const anyAdd = (module.subItems || []).some(s => nextSubs[s.id]?.view && nextSubs[s.id]?.add);
      const anyEdit = (module.subItems || []).some(s => nextSubs[s.id]?.view && nextSubs[s.id]?.edit);
      const anyDelete = (module.subItems || []).some(s => nextSubs[s.id]?.view && nextSubs[s.id]?.delete);

      const updatedMod = {
        ...currentRawParent,
        view: true,
        read: true,
        sub_items: nextSubs
      };

      if (module.viewOnly) {
        updatedMod.add = false;
        updatedMod.write = false;
        updatedMod.edit = false;
        updatedMod.delete = false;
      } else if (!wasParentActive) {
        updatedMod.add = anyAdd || perm === 'view';
        updatedMod.write = anyAdd || perm === 'view';
        updatedMod.edit = anyEdit || perm === 'view';
        updatedMod.delete = anyDelete;
      } else if (perm !== 'view') {
        if (nextVal) {
          updatedMod[perm] = true;
          if (perm === 'add') updatedMod.write = true;
        } else {
          updatedMod.add = anyAdd;
          updatedMod.write = anyAdd;
          updatedMod.edit = anyEdit;
          updatedMod.delete = anyDelete;
        }
      }

      return { ...detachRoleLink(prev), [module.id]: updatedMod };
    });
  };

  const handleSelectAllSubItems = (module, perm, value) => {
    if (isTargetAdmin || module.roleAssignable === false || module.masterAdminOnly === true) return;
    setAccessForm(prev => {
      if (perm === 'view' && !value) {
        const nextState = detachRoleLink(prev);
        delete nextState[module.id];
        if (module.id === 'registration') delete nextState.report;
        return nextState;
      }

      const currentRawParent = (prev[module.id] && typeof prev[module.id] === 'object') ? prev[module.id] : {};
      const baseSubs = materializeSubItems(prev, module);
      const newSubs = { ...baseSubs };

      getAssignableSubItems(module).forEach(sub => {
        if (value && officialAction(module.id, sub.id)) return;
        const cur = baseSubs[sub.id] || {};
        const subViewOnly = isSubViewOnlyItem(module, sub.id);
        if (perm === 'view') {
          newSubs[sub.id] = {
            ...(cur.platforms ? { platforms: cur.platforms } : {}),
            view: true,
            add: subViewOnly ? false : true,
            edit: subViewOnly ? false : true,
            delete: false
          };
        } else {
          newSubs[sub.id] = {
            ...cur,
            view: value ? true : cur.view,
            [perm]: subViewOnly ? false : value
          };
        }
      });

      const anyAdd = (module.subItems || []).some(s => newSubs[s.id]?.view && newSubs[s.id]?.add);
      const anyEdit = (module.subItems || []).some(s => newSubs[s.id]?.view && newSubs[s.id]?.edit);
      const anyDelete = (module.subItems || []).some(s => newSubs[s.id]?.view && newSubs[s.id]?.delete);

      const updatedMod = {
        ...currentRawParent,
        view: true,
        read: true,
        add: module.viewOnly ? false : anyAdd,
        write: module.viewOnly ? false : anyAdd,
        edit: module.viewOnly ? false : anyEdit,
        delete: module.viewOnly ? false : anyDelete,
        sub_items: newSubs
      };
      return { ...detachRoleLink(prev), [module.id]: updatedMod };
    });
  };

  const handleToggleGroupSubItems = (module, group) => {
    if (isTargetAdmin || module.roleAssignable === false || module.masterAdminOnly === true) return;
    setAccessForm(prev => {
      const currentRawParent = (prev[module.id] && typeof prev[module.id] === 'object') ? prev[module.id] : {};
      const baseSubs = materializeSubItems(prev, module);
      const groupIds = (group.subItems || []).map(s => s.id).filter(id => !isThemeConfig(module.id, id));
      const allGroupOn = groupIds.length > 0 && groupIds.every(id => baseSubs[id]?.view === true);
      const newSubs = { ...baseSubs };

      groupIds.forEach(id => {
        if (!allGroupOn && officialAction(module.id, id)) return;
        const cur = newSubs[id] || {};
        const subViewOnly = isSubViewOnlyItem(module, id);
        if (allGroupOn) {
          newSubs[id] = {
            ...(cur.platforms ? { platforms: cur.platforms } : {}),
            view: false,
            add: false,
            edit: false,
            delete: false
          };
        } else {
          newSubs[id] = {
            ...(cur.platforms ? { platforms: cur.platforms } : {}),
            view: true,
            add: !subViewOnly,
            edit: !subViewOnly,
            delete: false
          };
        }
      });

      const activeSubCount = (module.subItems || []).filter(s => newSubs[s.id]?.view === true).length;
      if (activeSubCount === 0) {
        const nextState = detachRoleLink(prev);
        delete nextState[module.id];
        if (module.id === 'registration') delete nextState.report;
        return nextState;
      }

      const anyAdd = (module.subItems || []).some(s => newSubs[s.id]?.view && newSubs[s.id]?.add);
      const anyEdit = (module.subItems || []).some(s => newSubs[s.id]?.view && newSubs[s.id]?.edit);
      const anyDelete = (module.subItems || []).some(s => newSubs[s.id]?.view && newSubs[s.id]?.delete);

      const updatedMod = {
        ...currentRawParent,
        view: true,
        read: true,
        add: module.viewOnly ? false : anyAdd,
        write: module.viewOnly ? false : anyAdd,
        edit: module.viewOnly ? false : anyEdit,
        delete: module.viewOnly ? false : anyDelete,
        sub_items: newSubs
      };
      return { ...detachRoleLink(prev), [module.id]: updatedMod };
    });
  };

  const handleToggleManagerLevel = (moduleId) => {
    if (isTargetAdmin) return;
    setAccessForm(prev => {
      const cur = prev[moduleId] || { view: true, read: true, write: true, add: true, edit: true };
      return {
        ...detachRoleLink(prev),
        [moduleId]: {
          ...cur,
          view: true,
          is_manager: !cur.is_manager
        }
      };
    });
  };

  const userTrackingPolicy = user?.tracking_policy || user?.module_access?.tracking_policy || accessForm?.tracking_policy || 'PUNCH_ONLY';
  const isLiveTrackingUser = userTrackingPolicy === 'LIVE_TRACKING';

  // Layer 1: Allowed Login Platforms (User Global)
  const handleToggleAllowedPlatform = (platformKey) => {
    if (isTargetMasterAdmin) return;
    if (isLiveTrackingUser && (platformKey === 'android' || platformKey === 'ios')) {
      setError('Live Tracking Policy active: Mobile platform access (Android/iOS) is required and cannot be disabled.');
      return;
    }
    setError('');
    setAccessForm(prev => {
      const nextMap = togglePlatformKeyInMap(prev.allowed_platforms, platformKey);
      const next = isTargetAdmin ? { ...prev } : detachRoleLink(prev);
      if (nextMap) next.allowed_platforms = nextMap;
      else delete next.allowed_platforms;
      return next;
    });
  };

  const handleAllowAllPlatforms = () => {
    if (isTargetMasterAdmin) return;
    setError('');
    setAccessForm(prev => {
      const next = isTargetAdmin ? { ...prev } : detachRoleLink(prev);
      delete next.allowed_platforms;
      return next;
    });
  };

  // Layer 2: Module & Sub-Item Row Platforms
  const handleToggleModulePlatform = (module, platformKey) => {
    if (isTargetMasterAdmin || module.roleAssignable === false || module.masterAdminOnly === true) return;
    if (isLiveTrackingUser && (platformKey === 'android' || platformKey === 'ios') && (module.id === 'field_force' || module.id === 'attendance')) {
      setError(`Live Tracking Policy active: ${module.label} mobile access (${platformKey.toUpperCase()}) is required.`);
      return;
    }
    setError('');
    setAccessForm(prev => {
      const current = prev[module.id] || {};
      const nextPlatforms = togglePlatformKeyInMap(current.platforms, platformKey);
      const updated = {
        ...current,
        view: current.view !== false
      };
      if (nextPlatforms) updated.platforms = nextPlatforms;
      else delete updated.platforms;
      return { ...(isTargetAdmin ? prev : detachRoleLink(prev)), [module.id]: updated };
    });
  };

  const handleToggleSubItemPlatform = (moduleId, subId, platformKey) => {
    if (isTargetMasterAdmin || isThemeConfig(moduleId, subId)) return;
    setAccessForm(prev => {
      const parent = prev[moduleId] || { view: true, read: true, write: true, add: true, edit: true };
      const currentSubs = parent.sub_items || {};
      const currentSubPerms = getSubItemPerms(moduleId, subId);
      const existingRaw = typeof currentSubs[subId] === 'object' ? currentSubs[subId] : {};
      const nextPlatforms = togglePlatformKeyInMap(existingRaw.platforms, platformKey);
      const nextSub = {
        view: currentSubPerms.view !== false,
        add: currentSubPerms.add,
        edit: currentSubPerms.edit,
        delete: currentSubPerms.delete,
        ...existingRaw
      };
      if (nextPlatforms) nextSub.platforms = nextPlatforms;
      else delete nextSub.platforms;
      return {
        ...(isTargetAdmin ? prev : detachRoleLink(prev)),
        [moduleId]: {
          ...parent,
          view: true,
          read: true,
          sub_items: {
            ...currentSubs,
            [subId]: nextSub
          }
        }
      };
    });
  };

  const handleBatchSubItemsPlatform = (module, mode) => {
    if (isTargetMasterAdmin) return;
    setAccessForm(prev => {
      const parent = prev[module.id] || { view: true, read: true, write: true, add: true, edit: true };
      const currentSubs = parent.sub_items || {};
      const newSubs = { ...currentSubs };
      getAssignableSubItems(module).forEach(sub => {
        const curPerms = getSubItemPerms(module.id, sub.id);
        const existingRaw = typeof newSubs[sub.id] === 'object' ? newSubs[sub.id] : {
          view: curPerms.view,
          add: curPerms.add,
          edit: curPerms.edit,
          delete: curPerms.delete
        };
        const updatedSub = { ...existingRaw };
        if (mode === 'all') {
          delete updatedSub.platforms;
        } else if (mode === 'mobile') {
          updatedSub.platforms = { web: false, windows: false, android: true, ios: true };
        } else if (mode === 'desktop') {
          updatedSub.platforms = { web: true, windows: true, android: false, ios: false };
        }
        newSubs[sub.id] = updatedSub;
      });
      return {
        ...(isTargetAdmin ? prev : detachRoleLink(prev)),
        [module.id]: {
          ...parent,
          view: true,
          read: true,
          sub_items: newSubs
        }
      };
    });
  };

  // Global Powers Toggle
  const handleTogglePower = (key) => {
    const powerDef = OPERATIONAL_POWERS.find(p => p.key === key);
    setAccessForm(prev => {
      const currentlyOn = powerDef?.defaultOn ? prev[key] !== false : prev[key] === true;
      const base = isTargetAdmin ? prev : detachRoleLink(prev);
      return {
        ...base,
        [key]: !currentlyOn
      };
    });
  };

  // Quick Presets Application
  const handleApplyPreset = async (presetKey) => {
    if (isTargetAdmin) return;
    const preset = availablePresets.find(p => p.key === presetKey);
    const customRole = customRoles.find(r => `custom:${r.id}` === presetKey);
    const selectedRole = preset || customRole;
    if (!selectedRole) return;

    if (await crmConfirm(`Apply "${selectedRole.name}" preset permissions to this user? This will update current selections.`)) {
      setAccessForm(prev => {
        const next = { ...prev };
        // Clean out module keys and global powers, keep profile metadata
        MODULES_CONFIG.forEach(mod => { delete next[mod.id]; });
        OPERATIONAL_POWERS.forEach(p => { delete next[p.key]; });
        delete next.can_import_export;
        delete next.role_template_id;
        delete next.role_template_name;
        delete next.role_preset_key;
        delete next.role_preset_name;
        delete next.is_custom_access;
        delete next.custom_access_updated_at;
        delete next.custom_access_base_role;
        delete next.allowed_platforms;

        const roleData = withoutThemeConfigPermission(structuredClone(customRole ? customRole.permissions : preset.presetData));
        delete roleData.is_master_admin;

        // Ensure all sub-items are auto-populated if module is view:true in preset
        MODULES_CONFIG.forEach(mod => {
          if (roleData[mod.id]?.view && mod.subItems?.length && !roleData[mod.id].sub_items) {
            const subs = {};
            getAssignableSubItems(mod).forEach(s => {
              if (!officialAction(mod.id, s.id)) subs[s.id] = { view: true, add: false, edit: false, delete: false };
            });
            roleData[mod.id].sub_items = subs;
          }
        });

        return {
          ...next,
          ...roleData,
          ...(customRole
            ? { role_template_id: customRole.id, role_template_name: customRole.name }
            : { role_preset_key: preset.key, role_preset_name: preset.name })
        };
      });
    }
  };

  // Quick Batch Actions
  const handleGrantAllView = () => {
    if (isTargetAdmin) return;
    setAccessForm(prev => {
      const updated = detachRoleLink(prev);
      MODULES_CONFIG.forEach(m => {
        if (m.roleAssignable === false || m.masterAdminOnly === true) return;
        const cur = updated[m.id] || {};
        const subItems = {};
        getAssignableSubItems(m).forEach(s => {
          const prevPlat = cur.sub_items?.[s.id]?.platforms;
          if (officialAction(m.id, s.id)) {
            if (cur.sub_items?.[s.id]) subItems[s.id] = cur.sub_items[s.id];
            return;
          }
          subItems[s.id] = { view: true, add: false, edit: false, delete: false, ...(prevPlat ? { platforms: prevPlat } : {}) };
        });
        updated[m.id] = {
          ...cur,
          view: true,
          read: true,
          add: false,
          write: false,
          edit: false,
          delete: false,
          ...(m.subItems?.length ? { sub_items: subItems } : {})
        };
      });
      updated.home = { view: true, read: true, add: false, write: false, edit: false, delete: false };
      return updated;
    });
  };

  const handleGrantFullAccess = () => {
    if (isTargetAdmin) return;
    setAccessForm(prev => {
      const updated = detachRoleLink(prev);
      MODULES_CONFIG.forEach(m => {
        if (m.roleAssignable === false || m.masterAdminOnly === true) return;
        const cur = updated[m.id] || {};
        const subItems = {};
        getAssignableSubItems(m).forEach(s => {
          const prevPlat = cur.sub_items?.[s.id]?.platforms;
          if (officialAction(m.id, s.id)) {
            if (cur.sub_items?.[s.id]) subItems[s.id] = cur.sub_items[s.id];
            return;
          }
          subItems[s.id] = { view: true, add: true, edit: true, delete: false, ...(prevPlat ? { platforms: prevPlat } : {}) };
        });
        updated[m.id] = {
          ...(cur.platforms ? { platforms: cur.platforms } : {}),
          view: true,
          read: true,
          add: true,
          write: true,
          edit: true,
          delete: false,
          ...(m.subItems?.length ? { sub_items: subItems } : {})
        };
      });
      updated.home = { view: true, read: true, add: false, write: false, edit: false, delete: false };
      OPERATIONAL_POWERS.forEach(p => {
        if (p.key !== 'can_manage_settings') updated[p.key] = true;
      });
      return updated;
    });
  };

  const handleSetReadOnly = () => {
    if (isTargetAdmin) return;
    setAccessForm(prev => {
      const updated = detachRoleLink(prev);
      MODULES_CONFIG.forEach(m => {
        if (updated[m.id]) {
          const subs = updated[m.id].sub_items || {};
          const newSubs = {};
          Object.keys(subs).forEach(k => {
            newSubs[k] = { ...subs[k], add: false, edit: false, delete: false };
          });
          updated[m.id] = {
            ...updated[m.id],
            add: false,
            write: false,
            edit: false,
            delete: false,
            sub_items: newSubs
          };
        }
      });
      updated.home = { view: true, read: true, add: false, write: false, edit: false, delete: false };
      return updated;
    });
  };

  const handleClearAll = async () => {
    if (isTargetAdmin) return;
    if (await crmConfirm('Clear all assigned permissions for this user?')) {
      setAccessForm(prev => {
        const next = detachRoleLink(prev);
        MODULES_CONFIG.forEach(m => { delete next[m.id]; });
        OPERATIONAL_POWERS.forEach(p => { delete next[p.key]; });
        delete next.allowed_platforms;
        return next;
      });
    }
  };

  const handleSave = async () => {
    setError('');
    // Auto-sync assigned_steps & sanitize platform restriction maps
    const updatedForm = withoutThemeConfigPermission({ ...accessForm });
    if (updatedForm.home === undefined || updatedForm.home?.view !== false) {
      updatedForm.home = { view: true, read: true, ...(updatedForm.home || {}) };
    }
    const cleanAllowed = cleanPlatformsForSave(updatedForm.allowed_platforms);
    if (cleanAllowed) updatedForm.allowed_platforms = cleanAllowed;
    else delete updatedForm.allowed_platforms;

    MODULES_CONFIG.forEach(m => {
      const modEntry = updatedForm[m.id];
      if (modEntry && typeof modEntry === 'object') {
        const cleanModPlat = cleanPlatformsForSave(modEntry.platforms);
        if (cleanModPlat) modEntry.platforms = cleanModPlat;
        else delete modEntry.platforms;

        if (modEntry.sub_items && typeof modEntry.sub_items === 'object') {
          Object.keys(modEntry.sub_items).forEach(subId => {
            const subEntry = modEntry.sub_items[subId];
            if (subEntry && typeof subEntry === 'object') {
              const cleanSubPlat = cleanPlatformsForSave(subEntry.platforms);
              if (cleanSubPlat) subEntry.platforms = cleanSubPlat;
              else delete subEntry.platforms;
            }
          });
        }
      }
    });

    if (updatedForm.leads && updatedForm.leads.sub_items) {
      updatedForm.leads.assigned_steps = Object.keys(updatedForm.leads.sub_items).filter(k => updatedForm.leads.sub_items[k]?.view === true);
    }
    if (updatedForm.recruiter && updatedForm.recruiter.sub_items) {
      updatedForm.recruiter.assigned_steps = Object.keys(updatedForm.recruiter.sub_items).filter(k => updatedForm.recruiter.sub_items[k]?.view === true);
    }
    const repSub = updatedForm.registration?.sub_items?.report;
    if (repSub?.view) {
      updatedForm.report = {
        view: true,
        read: true,
        add: !!repSub.add,
        write: !!repSub.add,
        edit: !!repSub.edit,
        delete: !!repSub.delete
      };
    } else if (updatedForm.registration?.sub_items?.report?.view === false || !updatedForm.registration?.view) {
      delete updatedForm.report;
    }

    updatedForm.can_import_export = updatedForm.can_import_data === true && updatedForm.can_export_data === true;
    const safeForm = enforcePolicyPlatformSafety(updatedForm, userTrackingPolicy);

    try {
      await onSave(user.user_id, safeForm);
    } catch (saveErr) {
      setError(saveErr.message || 'Could not save permissions.');
    }
  };

  const activePowersCount = OPERATIONAL_POWERS.filter(power =>
    power.defaultOn ? accessForm[power.key] !== false : accessForm[power.key] === true
  ).length;

  return (
    <div
      role="presentation"
      className="crm-saas-modal-backdrop z-[1100] max-md:p-0!"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="permission-matrix-title"
        className="crm-saas-modal w-full max-md:w-full! max-md:max-w-full! max-md:h-dvh! max-md:max-h-dvh! max-md:rounded-none! max-md:border-0! md:rounded-2xl md:w-[min(1280px,98vw)] md:h-[92vh] md:max-h-[92vh] overflow-hidden flex flex-col"
      >
        {/* Header */}
        <div className="shrink-0 flex justify-between items-center px-3 py-2.5 md:px-7 md:py-5 border-0 border-b border-solid border-line bg-surface gap-2">
          <div className="min-w-0">
            <h3
              id="permission-matrix-title"
              className="m-0 text-[0.98rem] md:text-[1.2rem] font-bold text-ink flex items-center gap-2 md:gap-2.5 tracking-[-0.01em] truncate"
            >
              <Shield size={18} className="text-violet-600 shrink-0 md:w-[22px] md:h-[22px]" />
              <span className="truncate">Manage Access: {user.emp_name || user.email}</span>
            </h3>
            <p className="m-0 mt-0.5 md:mt-1 text-[0.72rem] md:text-[0.82rem] text-muted truncate">
              {user.email} • {user.emp_department || 'No Department'} ({user.emp_designation || user.role})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Close dialog"
            className="border-0 bg-transparent hover:bg-raised text-muted hover:text-ink cursor-pointer disabled:cursor-not-allowed p-1.5 rounded-lg flex items-center justify-center transition-colors shrink-0"
          >
            <X size={20} />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 min-h-0 overflow-y-auto p-1.5 md:p-6 flex flex-col gap-2 md:gap-6 bg-canvas">
          {error && (
            <div
              role="alert"
              className="px-3 py-2 md:px-4 md:py-3 rounded-xl bg-red-500/10 border border-solid border-red-500/25 text-red-600 text-[0.78rem] md:text-[0.85rem] font-semibold flex items-center gap-2"
            >
              <Info size={16} className="shrink-0" />
              {error}
            </div>
          )}

          {/* Section 1: Additional System & Operational Powers (collapsible on mobile!) */}
          <div className="crm-saas-card shrink-0 overflow-hidden max-md:rounded-xl">
            <button
              type="button"
              onClick={() => setMobilePowersOpen(prev => !prev)}
              aria-expanded={mobilePowersOpen}
              className="md:hidden w-full border-0 px-3 py-2.5 bg-raised flex justify-between items-center gap-2 text-left cursor-pointer"
            >
              <div className="font-bold text-[0.82rem] text-ink flex items-center gap-1.5 min-w-0">
                <span>⚡ Extra Powers</span>
                <span className="rounded-full bg-violet-500/12 text-violet-700 dark:text-violet-300 px-2 py-0.5 text-[0.65rem] font-bold tabular-nums">
                  {activePowersCount}/{OPERATIONAL_POWERS.length} ON
                </span>
              </div>
              <span className="inline-flex items-center gap-1 text-[0.72rem] font-semibold text-muted shrink-0">
                {mobilePowersOpen ? 'Hide' : 'Edit'}
                {mobilePowersOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
              </span>
            </button>

            <div className="hidden md:flex px-5 py-3 bg-raised border-0 border-b border-solid border-line justify-between items-center flex-wrap gap-2">
              <div className="font-bold text-[0.92rem] text-ink flex items-center gap-1.5">
                ⚡ Additional System & Operational Powers
              </div>
              <span className="text-xs text-muted font-medium">
                Global action overrides & privileges ({activePowersCount}/{OPERATIONAL_POWERS.length} ON)
              </span>
            </div>

            <div className={`${mobilePowersOpen ? 'grid' : 'hidden'} md:grid p-2.5 md:p-4 grid-cols-1 md:grid-cols-[repeat(auto-fit,minmax(270px,1fr))] gap-2 md:gap-3.5 max-md:border-0 max-md:border-t max-md:border-solid max-md:border-line`}>
              {OPERATIONAL_POWERS.map(power => {
                const isActivePower = power.defaultOn
                  ? accessForm[power.key] !== false
                  : accessForm[power.key] === true;
                return (
                  <label
                    key={power.key}
                    className={`flex items-start gap-2.5 px-3 py-2 md:px-3.5 md:py-3 rounded-xl border border-solid cursor-pointer transition-all ${
                      isActivePower
                        ? 'border-violet-500/60 bg-violet-500/10'
                        : 'border-line bg-canvas/60 hover:border-line-strong'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isActivePower}
                      onChange={() => handleTogglePower(power.key)}
                      className="border-0 w-4 h-4 md:w-[1.1rem] md:h-[1.1rem] accent-violet-600 mt-0.5 shrink-0 cursor-pointer"
                    />
                    <div className="min-w-0">
                      <div className="text-[0.78rem] md:text-[0.84rem] font-semibold text-ink leading-snug">
                        {power.label}
                      </div>
                      <div className="text-[0.68rem] md:text-[0.72rem] text-muted mt-0.5 leading-snug">
                        {power.desc}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          {isLiveTrackingUser && (
            <div className="flex items-center gap-1.5 px-3 py-1.5 md:px-3.5 md:py-2 rounded-xl bg-emerald-500/10 border border-solid border-emerald-500/25 text-[0.72rem] md:text-[0.78rem] text-emerald-600 font-semibold flex-wrap">
              <span>🚗 Live Tracking Policy:</span>
              <span className="font-normal text-emerald-600/90">
                Android &amp; iOS access auto-protected for tracking.
              </span>
            </div>
          )}

          {isTargetAdmin && (
            <div className="flex items-center gap-1.5 px-3 py-2 md:px-4 md:py-2.5 rounded-xl bg-amber-500/12 border border-solid border-amber-500/35 text-[0.72rem] md:text-[0.8rem] text-amber-700 dark:text-amber-300 font-semibold flex-wrap">
              <LockKeyhole size={14} className="shrink-0" />
              <span>
                {isTargetMasterAdmin ? 'Master Admin — Protected:' : 'Admin — Full Access Protected:'}
              </span>
              <span className="font-normal">
                {isTargetMasterAdmin
                  ? 'Checkboxes and platform restrictions are locked.'
                  : 'Checkboxes locked ON. Device pills can still be restricted.'}
              </span>
            </div>
          )}

          {/* Layer 1: Allowed Login Platforms (Web / Windows / Android / iOS) */}
          <div className={isTargetMasterAdmin ? 'pointer-events-none opacity-65' : undefined}>
            <AllowedPlatformsBar
              allowedPlatforms={accessForm.allowed_platforms}
              onTogglePlatform={handleToggleAllowedPlatform}
              onAllowAll={handleAllowAllPlatforms}
            />
          </div>

          {/* Section 2: Granular Module Access Matrix */}
          <div className="crm-saas-card shrink-0 overflow-hidden max-md:rounded-xl">
            {/* Toolbar */}
            <div className="p-2.5 md:px-5 md:py-3.5 border-0 border-b border-solid border-line bg-raised flex justify-between items-center flex-wrap gap-2 md:gap-3">
              <div className="flex items-center gap-2 md:gap-3 flex-wrap flex-1 min-w-0 w-full md:w-auto md:min-w-[240px]">
                {/* Search Bar */}
                <div className="relative flex-1 min-w-[160px]">
                  <Search
                    size={15}
                    className="absolute left-2.5 md:left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none"
                  />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    placeholder="Search module, tab, dept..."
                    className="crm-saas-input border border-solid border-line-strong w-full py-1.5 md:py-2 pr-2.5 pl-8 md:pl-9 text-[0.8rem] md:text-[0.85rem] box-border"
                  />
                </div>

                {/* Preset Dropdown */}
                <div className="flex items-center gap-1 md:gap-1.5 shrink-0 max-md:w-full">
                  <Sparkles size={14} className="text-amber-600 shrink-0" />
                  <select
                    defaultValue=""
                    disabled={isTargetAdmin}
                    onChange={(e) => {
                      if (e.target.value) {
                        handleApplyPreset(e.target.value);
                        e.target.value = '';
                      }
                    }}
                    className={`crm-saas-input border border-solid border-line-strong px-2 py-1.5 text-[0.76rem] md:text-[0.8rem] font-semibold max-md:flex-1 ${
                      isTargetAdmin ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'
                    }`}
                  >
                    <option value="">— Apply Role Preset —</option>
                    {availablePresets.map(preset => (
                      <option key={preset.key} value={preset.key}>
                        {preset.name}
                      </option>
                    ))}
                    {customRoles.filter(role => role?.permissions?.is_draft !== true).map(role => (
                      <option key={role.id} value={`custom:${role.id}`}>
                        {role.name} (Custom)
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Quick Batch Actions */}
              <div className="flex gap-1.5 flex-nowrap overflow-x-auto no-scrollbar md:flex-wrap max-md:w-full">
                <button
                  type="button"
                  disabled={isTargetAdmin}
                  onClick={handleGrantAllView}
                  className="whitespace-nowrap shrink-0 px-2.5 py-1 md:py-1.5 text-[0.72rem] md:text-xs bg-sky-500/10 hover:bg-sky-500/15 border border-solid border-sky-500/25 rounded-lg cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 text-sky-600 font-semibold transition-colors"
                >
                  <span className="md:hidden">+ All View</span>
                  <span className="hidden md:inline">+ Grant All VIEW</span>
                </button>
                <button
                  type="button"
                  disabled={isTargetAdmin}
                  onClick={handleGrantFullAccess}
                  className="whitespace-nowrap shrink-0 px-2.5 py-1 md:py-1.5 text-[0.72rem] md:text-xs bg-emerald-500/10 hover:bg-emerald-500/15 border border-solid border-emerald-500/25 rounded-lg cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 text-emerald-600 font-semibold transition-colors"
                >
                  <span className="md:hidden">+ Full</span>
                  <span className="hidden md:inline">+ Grant Full Access</span>
                </button>
                <button
                  type="button"
                  disabled={isTargetAdmin}
                  onClick={handleSetReadOnly}
                  className="whitespace-nowrap shrink-0 px-2.5 py-1 md:py-1.5 text-[0.72rem] md:text-xs bg-amber-500/10 hover:bg-amber-500/15 border border-solid border-amber-500/25 rounded-lg cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 text-amber-600 font-semibold transition-colors"
                >
                  <span className="md:hidden">Read-Only</span>
                  <span className="hidden md:inline">Set Read-Only</span>
                </button>
                <button
                  type="button"
                  disabled={isTargetAdmin}
                  onClick={handleClearAll}
                  className="whitespace-nowrap shrink-0 px-2.5 py-1 md:py-1.5 text-[0.72rem] md:text-xs bg-red-500/10 hover:bg-red-500/15 border border-solid border-red-500/25 rounded-lg cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 text-red-600 font-semibold transition-colors"
                >
                  Clear All
                </button>
              </div>
            </div>

            {/* Mobile Zero-Horizontal-Scroll Permission Cards (< 768px) */}
            <div className="md:hidden divide-y divide-line">
              {moduleSections.map(section => (
                <div key={`mob-${section.id}`}>
                  <div className="px-3 py-1.5 bg-raised border-0 border-b border-solid border-line text-[0.68rem] font-extrabold uppercase tracking-wider text-muted">
                    {section.label}
                  </div>
                  <div className="divide-y divide-line">
                    {section.modules.map(module => {
                      const mPerms = getModulePerms(module.id);
                      const locked = module.roleAssignable === false || module.masterAdminOnly === true;
                      const checkboxLocked = locked || isTargetAdmin;
                      const displayPerms = isTargetAdmin && !locked
                        ? { view: true, add: !module.viewOnly, edit: !module.viewOnly, delete: !module.viewOnly }
                        : mPerms;
                      const children = module.subItems || [];
                      const groups = module.subItemGroups || [];
                      const pageCount = children.filter(child => !child.pageId).length + groups.length;
                      const hasSubs = children.length > 0;
                      const expanded = isExpanded(module.id, children);
                      const isSpecialManager = module.id === 'leads' || module.id === 'recruiter';
                      const mAccess = accessForm[module.id] || {};
                      const assignableChildren = getAssignableSubItems(module);
                      const activeSubCount = isTargetAdmin
                        ? assignableChildren.length
                        : assignableChildren.filter(s => getSubItemPerms(module.id, s.id).view).length;
                      const seatInfo = module.id !== 'channel_ops' ? getRowSeatUsage(module.id) : null;

                      const permButtons = [
                        { key: 'view', label: 'VIEW', active: displayPerms.view, disabled: checkboxLocked, onCls: 'border-sky-500/60 bg-sky-500/15 text-sky-700 dark:text-sky-300' },
                        { key: 'add', label: 'ADD', active: displayPerms.add, disabled: checkboxLocked || module.viewOnly || locked, na: module.viewOnly || locked, onCls: 'border-emerald-500/60 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
                        { key: 'edit', label: 'EDIT', active: displayPerms.edit, disabled: checkboxLocked || module.viewOnly || locked, na: module.viewOnly || locked, onCls: 'border-amber-500/60 bg-amber-500/15 text-amber-700 dark:text-amber-300' },
                        { key: 'delete', label: 'DEL', active: displayPerms.delete, disabled: checkboxLocked || module.viewOnly || locked, na: module.viewOnly || locked, onCls: 'border-red-500/60 bg-red-500/15 text-red-700 dark:text-red-300' },
                      ];

                      return (
                        <div key={`mob-mod-${module.id}`} className={`px-3 py-2.5 ${displayPerms.view ? 'bg-accent/[0.04]' : 'bg-surface'}`}>
                          {/* Line 1: Chevron + Name + Badges */}
                          <div className="flex items-center gap-1.5 min-w-0">
                            {hasSubs ? (
                              <button
                                type="button"
                                onClick={() => toggleExpanded(module.id, children)}
                                aria-label={`${expanded ? 'Collapse' : 'Expand'} ${module.label} tabs`}
                                aria-expanded={expanded}
                                className="border-0 bg-raised text-ink w-6 h-6 rounded-md flex items-center justify-center shrink-0 cursor-pointer"
                              >
                                {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                              </button>
                            ) : null}
                            <div
                              onClick={() => hasSubs && toggleExpanded(module.id, children)}
                              className={`min-w-0 flex-1 flex items-center gap-1.5 flex-wrap ${hasSubs ? 'cursor-pointer' : ''}`}
                            >
                              <span className={`text-[0.82rem] text-ink leading-tight ${displayPerms.view ? 'font-bold' : 'font-semibold'}`}>
                                {module.label}
                              </span>
                              {seatInfo && (
                                <span
                                  className={`text-[0.6rem] font-bold px-1.5 py-0.5 rounded-full tabular-nums ${
                                    seatInfo.isOver
                                      ? 'bg-red-500/12 text-red-600'
                                      : seatInfo.isFull
                                      ? 'bg-orange-500/12 text-orange-600'
                                      : seatInfo.isWarn
                                      ? 'bg-amber-500/12 text-amber-600'
                                      : 'bg-blue-500/12 text-blue-600'
                                  }`}
                                >
                                  {seatInfo.used}/{seatInfo.licensed}u
                                </span>
                              )}
                              {hasSubs && (
                                <span className={`text-[0.62rem] font-bold px-1.5 py-0.5 rounded-full tabular-nums border border-solid ${
                                  activeSubCount > 0 ? 'bg-blue-500/10 text-blue-600 border-blue-500/20' : 'bg-raised text-muted border-line'
                                }`}>
                                  {activeSubCount > 0 ? `${activeSubCount}/${children.length}` : (groups.length ? `${pageCount}P` : `${children.length}T`)}
                                </span>
                              )}
                              {locked && (
                                <span className="text-[0.62rem] text-red-600 inline-flex items-center gap-0.5 font-semibold">
                                  <LockKeyhole size={10} /> Locked
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Line 2: 4 Equal Thumb-Friendly Toggle Buttons */}
                          <div className="grid grid-cols-4 gap-1.5 mt-2">
                            {permButtons.map(btn => (
                              btn.na ? (
                                <span
                                  key={btn.key}
                                  className="min-h-[30px] rounded-lg border border-dashed border-line bg-canvas/50 text-muted text-[0.65rem] font-semibold flex items-center justify-center opacity-60"
                                >
                                  —
                                </span>
                              ) : (
                                <button
                                  key={btn.key}
                                  type="button"
                                  disabled={btn.disabled}
                                  aria-pressed={btn.active}
                                  onClick={() => handleToggleModulePerm(module, btn.key)}
                                  className={`min-h-[30px] rounded-lg border border-solid text-[0.66rem] font-bold flex items-center justify-center gap-1 cursor-pointer disabled:cursor-not-allowed transition-colors ${
                                    btn.active ? btn.onCls : 'border-line bg-canvas text-muted'
                                  }`}
                                >
                                  {btn.active ? '✓ ' : ''}{btn.label}
                                </button>
                              )
                            ))}
                          </div>

                          {/* Line 3: Compact 4-Platform Pills when VIEW is ON */}
                          {(displayPerms.view || isTargetAdmin) && !locked && (
                            <div className="mt-1.5">
                              <PlatformRowPills
                                compact
                                platforms={mAccess.platforms}
                                parentPlatforms={accessForm.allowed_platforms}
                                disabled={locked || isTargetMasterAdmin || (!isTargetAdmin && !mPerms.view)}
                                onToggle={(pKey) => handleToggleModulePlatform(module, pKey)}
                              />
                            </div>
                          )}

                          {/* Manager Override */}
                          {isSpecialManager && mPerms.view && (
                            <label className="mt-2 flex items-center gap-2 rounded-lg bg-sky-500/8 border border-solid border-sky-500/20 px-2.5 py-1.5 cursor-pointer text-sky-700 dark:text-sky-300 font-semibold text-[0.72rem]">
                              <input
                                type="checkbox"
                                checked={!!mAccess.is_manager}
                                onChange={() => handleToggleManagerLevel(module.id)}
                                className="border-0 accent-sky-600 cursor-pointer shrink-0"
                              />
                              <span>Full Manager Override (all stages &amp; teams)</span>
                            </label>
                          )}

                          {/* Expandable Sub-Items */}
                          {hasSubs && expanded && (
                            <div className="mt-2.5 pl-2.5 border-0 border-l-2 border-solid border-accent/30 flex flex-col gap-1.5">
                              <div className="flex gap-1 overflow-x-auto no-scrollbar pb-0.5">
                                {[
                                  { label: 'View ON', disabled: isTargetAdmin, fn: () => handleSelectAllSubItems(module, 'view', true), cls: 'text-blue-600 bg-blue-500/10 border-blue-500/25' },
                                  { label: 'View OFF', disabled: isTargetAdmin, fn: () => handleSelectAllSubItems(module, 'view', false), cls: 'text-rose-600 bg-rose-500/10 border-rose-500/25' },
                                  { label: 'Edit ON', disabled: isTargetAdmin, fn: () => handleSelectAllSubItems(module, 'edit', true), cls: 'text-amber-600 bg-amber-500/10 border-amber-500/25' },
                                  { label: 'Del ON', disabled: isTargetAdmin, fn: () => handleSelectAllSubItems(module, 'delete', true), cls: 'text-red-600 bg-red-500/10 border-red-500/25' },
                                  { label: 'All Plat', disabled: isTargetMasterAdmin, fn: () => handleBatchSubItemsPlatform(module, 'all'), cls: 'text-violet-600 bg-violet-500/10 border-violet-500/25' },
                                  { label: 'Desktop', disabled: isTargetMasterAdmin, fn: () => handleBatchSubItemsPlatform(module, 'desktop'), cls: 'text-blue-600 bg-blue-500/10 border-blue-500/25' },
                                  { label: 'Mobile', disabled: isTargetMasterAdmin, fn: () => handleBatchSubItemsPlatform(module, 'mobile'), cls: 'text-emerald-600 bg-emerald-500/10 border-emerald-500/25' },
                                ].map(act => (
                                  <button
                                    key={act.label}
                                    type="button"
                                    disabled={act.disabled}
                                    onClick={act.fn}
                                    className={`whitespace-nowrap shrink-0 px-2 py-0.5 rounded-md border border-solid text-[0.65rem] font-bold cursor-pointer disabled:opacity-45 ${act.cls}`}
                                  >
                                    {act.label}
                                  </button>
                                ))}
                              </div>

                              {children.map(sub => {
                                if (isThemeConfig(module.id, sub.id)) {
                                  return (
                                    <div key={`mob-sub-${sub.id}`} className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-raised/70 text-[0.72rem] text-muted">
                                      <span>↳ {sub.label}</span>
                                      <span className="text-[0.64rem] font-semibold">Admin only</span>
                                    </div>
                                  );
                                }
                                const subPerms = getSubItemPerms(module.id, sub.id);
                                const subRawPlatforms = mAccess?.sub_items?.[sub.id]?.platforms || null;
                                const isSubViewOnly = isSubViewOnlyItem(module, sub.id);
                                const action = officialAction(module.id, sub.id);
                                const group = groups.find(item => item.id === sub.pageId);
                                const firstInGroup = group?.subItems[0]?.id === sub.id;
                                const groupActiveCount = firstInGroup
                                  ? group.subItems.filter(gs => getSubItemPerms(module.id, gs.id).view).length
                                  : 0;
                                const groupAllChecked = firstInGroup && group.subItems.length > 0 && groupActiveCount === group.subItems.length;
                                const subSeat = module.id === 'channel_ops' ? getRowSeatUsage(module.id, sub.id) : null;
                                const subDisplay = {
                                  view: isTargetAdmin && !locked ? true : subPerms.view,
                                  add: isTargetAdmin && !locked ? true : subPerms.add,
                                  edit: isTargetAdmin && !locked ? true : subPerms.edit,
                                  delete: isTargetAdmin && !locked ? true : subPerms.delete,
                                };
                                const subBtns = [
                                  { key: 'view', label: 'V', active: subDisplay.view, na: false, onCls: 'border-sky-500/60 bg-sky-500/15 text-sky-700 dark:text-sky-300' },
                                  { key: 'add', label: 'A', active: subDisplay.add, na: isSubViewOnly || (action && action !== 'add'), onCls: 'border-emerald-500/60 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
                                  { key: 'edit', label: 'E', active: subDisplay.edit, na: isSubViewOnly || (action && action !== 'edit'), onCls: 'border-amber-500/60 bg-amber-500/15 text-amber-700 dark:text-amber-300' },
                                  { key: 'delete', label: 'D', active: subDisplay.delete, na: isSubViewOnly || (action && action !== 'delete'), onCls: 'border-red-500/60 bg-red-500/15 text-red-700 dark:text-red-300' },
                                ];
                                return (
                                  <React.Fragment key={`mob-sub-${sub.id}`}>
                                    {firstInGroup && (
                                      <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-blue-500/8 border border-solid border-blue-500/20 text-[0.74rem] font-bold text-ink cursor-pointer">
                                        <span className="truncate">{group.label} ({groupActiveCount}/{group.subItems.length})</span>
                                        <input
                                          type="checkbox"
                                          checked={isTargetAdmin ? true : groupAllChecked}
                                          disabled={checkboxLocked}
                                          onChange={() => handleToggleGroupSubItems(module, group)}
                                          className="border-0 w-4 h-4 accent-sky-600 shrink-0"
                                        />
                                      </label>
                                    )}
                                    <div className={`rounded-lg border border-solid border-line p-2 ${subPerms.view ? 'bg-surface' : 'bg-canvas/50'}`}>
                                      <div className="flex items-center justify-between gap-2">
                                        <span className={`text-[0.74rem] leading-tight min-w-0 truncate ${subPerms.view ? 'font-semibold text-ink' : 'text-muted'}`}>
                                          {group ? sub.tabLabel : sub.label}
                                          {subSeat ? ` (${subSeat.used}/${subSeat.licensed}u)` : ''}
                                        </span>
                                        <div className="grid grid-cols-4 gap-1 shrink-0 w-[132px]">
                                          {subBtns.map(sb => sb.na ? (
                                            <span key={sb.key} className="h-6 rounded border border-dashed border-line text-muted text-[0.6rem] flex items-center justify-center opacity-50">—</span>
                                          ) : (
                                            <button
                                              key={sb.key}
                                              type="button"
                                              disabled={checkboxLocked}
                                              aria-pressed={sb.active}
                                              onClick={() => handleToggleSubItemPerm(module, sub.id, sb.key)}
                                              className={`h-6 rounded border border-solid text-[0.65rem] font-extrabold cursor-pointer disabled:cursor-not-allowed ${
                                                sb.active ? sb.onCls : 'border-line bg-canvas text-muted'
                                              }`}
                                            >
                                              {sb.label}
                                            </button>
                                          ))}
                                        </div>
                                      </div>
                                      {(subDisplay.view || isTargetAdmin) && (
                                        <div className="mt-1.5">
                                          <PlatformRowPills
                                            compact
                                            platforms={subRawPlatforms}
                                            parentPlatforms={resolveNormalizedPlatforms(mAccess.platforms, accessForm.allowed_platforms)}
                                            disabled={locked || isTargetMasterAdmin || (!isTargetAdmin && !subPerms.view)}
                                            onToggle={(pKey) => handleToggleSubItemPlatform(module.id, sub.id, pKey)}
                                          />
                                        </div>
                                      )}
                                    </div>
                                  </React.Fragment>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Interactive Resizable Table (unchanged on md+) */}
            <div className="hidden md:block overflow-auto max-h-[min(620px,62vh)] min-h-[340px]">
              <table
                className="border-separate border-spacing-0 table-fixed w-full text-[0.82rem]"
                style={{ minWidth: `${tableWidth}px` }}
              >
                <colgroup>
                  {TABLE_COLUMNS.map(column => (
                    <col key={column.id} style={{ width: columnWidths[column.id] || column.width }} />
                  ))}
                </colgroup>
                <thead>
                  <tr>
                    {TABLE_COLUMNS.map(column => (
                      <th
                        key={column.id}
                        scope="col"
                        className={`sticky top-0 z-[3] py-2.5 px-3 pr-5 bg-raised border-0 border-b border-r border-solid border-line whitespace-nowrap font-bold ${
                          column.id === 'page' ? 'text-left' : 'text-center'
                        } ${
                          column.id === 'view' ? 'text-sky-600' :
                          column.id === 'add' ? 'text-emerald-600' :
                          column.id === 'edit' ? 'text-amber-600' :
                          column.id === 'delete' ? 'text-red-600' :
                          column.id === 'platforms' ? 'text-violet-600' : 'text-ink'
                        }`}
                      >
                        {column.label}
                        <span
                          role="separator"
                          aria-label={`Resize ${column.label} column`}
                          aria-orientation="vertical"
                          aria-valuemin={column.minWidth}
                          aria-valuemax={700}
                          aria-valuenow={columnWidths[column.id] || column.width}
                          tabIndex={0}
                          onPointerDown={e => startResize(e, column)}
                          onPointerMove={e => moveResize(e, column)}
                          onPointerUp={stopResize}
                          onPointerCancel={stopResize}
                          onLostPointerCapture={stopResize}
                          onDoubleClick={() => resetColumnWidth(column)}
                          onPointerEnter={() => setHoveredColumn(column.id)}
                          onPointerLeave={() => setHoveredColumn(null)}
                          onKeyDown={e => {
                            if (e.key === 'Home') {
                              e.preventDefault();
                              resetColumnWidth(column);
                            } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                              e.preventDefault();
                              const delta = e.key === 'ArrowRight' ? 10 : -10;
                              setColumnWidth(column, (widthsRef.current[column.id] || column.width) + delta);
                              saveColumnWidths(widthsRef.current);
                            }
                          }}
                          className="absolute top-0 right-0 h-full w-3 cursor-col-resize select-none touch-none flex items-center justify-center"
                        >
                          <span
                            className={`h-[65%] w-[3px] rounded-sm transition-colors ${
                              resizingColumn === column.id || hoveredColumn === column.id
                                ? 'bg-accent'
                                : 'bg-line-strong'
                            }`}
                          />
                        </span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {moduleSections.map(section => (
                      <React.Fragment key={section.id}>
                        <tr>
                          <td
                            colSpan={COLUMN_COUNT}
                            className="py-2.5 px-4 font-bold bg-raised border-0 border-b border-solid border-line text-ink text-[0.78rem] uppercase tracking-wider"
                          >
                            {section.label}
                          </td>
                        </tr>

                        {section.modules.map(module => {
                          const mPerms = getModulePerms(module.id);
                          const locked = module.roleAssignable === false || module.masterAdminOnly === true;
                          const checkboxLocked = locked || isTargetAdmin;
                          const displayPerms = isTargetAdmin && !locked
                            ? { view: true, add: !module.viewOnly, edit: !module.viewOnly, delete: !module.viewOnly }
                            : mPerms;
                          // Real functional sub-items only
                          const children = module.subItems || [];
                          const groups = module.subItemGroups || [];
                          const pageCount = children.filter(child => !child.pageId).length + groups.length;
                          const hasSubs = children.length > 0;
                          const expanded = isExpanded(module.id, children);
                          const isSpecialManager = module.id === 'leads' || module.id === 'recruiter';
                          const mAccess = accessForm[module.id] || {};
                          const assignableChildren = getAssignableSubItems(module);
                          const activeSubCount = isTargetAdmin
                            ? assignableChildren.length
                            : assignableChildren.filter(s => getSubItemPerms(module.id, s.id).view).length;
                          const isPartialSubs = !isTargetAdmin && activeSubCount > 0 && activeSubCount < assignableChildren.length;

                          return (
                            <React.Fragment key={module.id}>
                              <tr
                                className={`transition-colors ${
                                  mPerms.view ? 'bg-accent/5' : 'bg-surface hover:bg-raised/60'
                                }`}
                              >
                                {/* Module Name / Expand Toggle */}
                                <td className="py-2.5 px-3 border-0 border-b border-solid border-line wrap-anywhere">
                                  <div className="flex items-center gap-2">
                                    {hasSubs ? (
                                      <button
                                        type="button"
                                        onClick={() => toggleExpanded(module.id, children)}
                                        aria-label={`${expanded ? 'Collapse' : 'Expand'} ${module.label} tabs`}
                                        aria-expanded={expanded}
                                        className="border-0 bg-transparent text-muted hover:text-ink cursor-pointer flex items-center p-0.5 rounded"
                                      >
                                        {expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                                      </button>
                                    ) : (
                                      <span className="w-[18px] shrink-0" />
                                    )}

                                    <div className="min-w-0 flex items-center gap-1.5 flex-wrap">
                                      <span
                                        onClick={() => hasSubs && toggleExpanded(module.id, children)}
                                        className={`text-ink ${mPerms.view ? 'font-bold' : 'font-medium'} ${hasSubs ? 'cursor-pointer' : 'cursor-default'}`}
                                      >
                                        {module.label}
                                      </span>
                                      {(() => {
                                        if (module.id === 'channel_ops') return null;
                                        const seatInfo = getRowSeatUsage(module.id);
                                        if (!seatInfo) return null;
                                        return (
                                          <span
                                            title={`${seatInfo.used} of ${seatInfo.licensed} module seats currently in use`}
                                            className={`text-[0.67rem] font-bold px-1.5 py-0.5 rounded-full border border-solid tabular-nums ${
                                              seatInfo.isOver
                                                ? 'bg-red-500/10 text-red-600 border-red-500/25'
                                                : seatInfo.isFull
                                                ? 'bg-orange-500/10 text-orange-600 border-orange-500/25'
                                                : seatInfo.isWarn
                                                ? 'bg-amber-500/10 text-amber-600 border-amber-500/25'
                                                : 'bg-blue-500/10 text-blue-600 border-blue-500/25'
                                            }`}
                                          >
                                            {seatInfo.used}/{seatInfo.licensed}u{seatInfo.isOver ? ' OVER' : seatInfo.isFull ? ' FULL' : ''}
                                          </span>
                                        );
                                      })()}
                                      {hasSubs && (
                                        <span
                                          onClick={() => toggleExpanded(module.id, children)}
                                          className={`text-[0.7rem] px-2 py-0.5 rounded-full font-semibold cursor-pointer tabular-nums border border-solid ${
                                            activeSubCount > 0
                                              ? 'bg-blue-500/10 text-blue-600 border-blue-500/20'
                                              : 'bg-raised text-muted border-line'
                                          }`}
                                        >
                                          {activeSubCount > 0
                                            ? `${activeSubCount}/${children.length} Tabs`
                                            : (groups.length ? `${pageCount} Pages` : `${children.length} Tabs`)}
                                        </span>
                                      )}
                                      {locked && (
                                        <span className="text-[0.72rem] text-red-600 flex items-center gap-1 font-medium">
                                          <LockKeyhole size={11} /> {module.roleRestrictionLabel || 'Master Admin only'}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </td>

                                {/* VIEW Checkbox */}
                                <td className="text-center border-0 border-b border-solid border-line">
                                  <input
                                    type="checkbox"
                                    ref={el => { if (el) el.indeterminate = isPartialSubs; }}
                                    checked={displayPerms.view}
                                    disabled={checkboxLocked}
                                    title={isTargetAdmin && !locked ? 'Admin always has full access' : undefined}
                                    onChange={() => handleToggleModulePerm(module, 'view')}
                                    className={`border-0 w-[1.1rem] h-[1.1rem] accent-sky-600 ${checkboxLocked ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                                  />
                                </td>

                                {/* ADD Checkbox */}
                                <td className="text-center border-0 border-b border-solid border-line">
                                  {module.viewOnly || locked ? (
                                    <span className="text-muted opacity-50">—</span>
                                  ) : (
                                    <input
                                      type="checkbox"
                                      checked={displayPerms.add}
                                      disabled={checkboxLocked}
                                      title={isTargetAdmin ? 'Admin always has full access' : undefined}
                                      onChange={() => handleToggleModulePerm(module, 'add')}
                                      className={`border-0 w-[1.1rem] h-[1.1rem] accent-emerald-600 ${checkboxLocked ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                                    />
                                  )}
                                </td>

                                {/* EDIT Checkbox */}
                                <td className="text-center border-0 border-b border-solid border-line">
                                  {module.viewOnly || locked ? (
                                    <span className="text-muted opacity-50">—</span>
                                  ) : (
                                    <input
                                      type="checkbox"
                                      checked={displayPerms.edit}
                                      disabled={checkboxLocked}
                                      title={isTargetAdmin ? 'Admin always has full access' : undefined}
                                      onChange={() => handleToggleModulePerm(module, 'edit')}
                                      className={`border-0 w-[1.1rem] h-[1.1rem] accent-amber-600 ${checkboxLocked ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                                    />
                                  )}
                                </td>

                                {/* DELETE Checkbox */}
                                <td className="text-center border-0 border-b border-solid border-line">
                                  {module.viewOnly || locked ? (
                                    <span className="text-muted opacity-50">—</span>
                                  ) : (
                                    <input
                                      type="checkbox"
                                      checked={displayPerms.delete}
                                      disabled={checkboxLocked}
                                      title={isTargetAdmin ? 'Admin always has full access' : undefined}
                                      onChange={() => handleToggleModulePerm(module, 'delete')}
                                      className={`border-0 w-[1.1rem] h-[1.1rem] accent-red-600 ${checkboxLocked ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                                    />
                                  )}
                                </td>

                                {/* PLATFORMS (Web / Win / And / iOS) */}
                                <td className="text-center py-1.5 px-2 border-0 border-b border-solid border-line">
                                  <PlatformRowPills
                                    platforms={mAccess.platforms}
                                    parentPlatforms={accessForm.allowed_platforms}
                                    disabled={locked || isTargetMasterAdmin || (!isTargetAdmin && !mPerms.view)}
                                    onToggle={(pKey) => handleToggleModulePlatform(module, pKey)}
                                  />
                                </td>
                              </tr>

                              {/* Special Override Row for Leads / Recruiter */}
                              {isSpecialManager && mPerms.view && (
                                <tr className="bg-surface">
                                  <td colSpan={COLUMN_COUNT} className="py-1.5 pr-4 pl-10 border-0 border-b border-dashed border-line">
                                    <label className="flex items-center gap-2 cursor-pointer text-sky-600 font-semibold text-[0.8rem]">
                                      <input
                                        type="checkbox"
                                        checked={!!mAccess.is_manager}
                                        onChange={() => handleToggleManagerLevel(module.id)}
                                        className="border-0 accent-sky-600 cursor-pointer"
                                      />
                                      Full Manager / Supervisor Override (Unrestricted access across all stages & pipeline teams)
                                    </label>
                                  </td>
                                </tr>
                              )}

                              {/* Sub-items / Sub-pages nested rows */}
                              {hasSubs && expanded && (
                                <>
                                  {/* Quick Sub-tab action row */}
                                  <tr className="bg-raised">
                                    <td colSpan={COLUMN_COUNT} className="py-1.5 pr-4 pl-10 border-0 border-b border-solid border-line">
                                      <div className="flex gap-1.5 items-center text-[0.73rem] flex-wrap">
                                        <span className="font-semibold text-muted">Quick Tab Toggles:</span>
                                        <button
                                          type="button"
                                          disabled={isTargetAdmin}
                                          onClick={() => handleSelectAllSubItems(module, 'view', true)}
                                          className="px-2 py-0.5 rounded-md border border-solid border-blue-500/25 bg-blue-500/10 hover:bg-blue-500/15 text-blue-600 font-semibold cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 transition-colors"
                                        >
                                          All View ON
                                        </button>
                                        <button
                                          type="button"
                                          disabled={isTargetAdmin}
                                          onClick={() => handleSelectAllSubItems(module, 'view', false)}
                                          className="px-2 py-0.5 rounded-md border border-solid border-rose-500/25 bg-rose-500/10 hover:bg-rose-500/15 text-rose-600 font-semibold cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 transition-colors"
                                        >
                                          All View OFF
                                        </button>
                                        <button
                                          type="button"
                                          disabled={isTargetAdmin}
                                          onClick={() => handleSelectAllSubItems(module, 'edit', true)}
                                          className="px-2 py-0.5 rounded-md border border-solid border-amber-500/25 bg-amber-500/10 hover:bg-amber-500/15 text-amber-600 font-semibold cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 transition-colors"
                                        >
                                          All Edit ON
                                        </button>
                                        <button
                                          type="button"
                                          disabled={isTargetAdmin}
                                          onClick={() => handleSelectAllSubItems(module, 'delete', true)}
                                          className="px-2 py-0.5 rounded-md border border-solid border-red-500/25 bg-red-500/10 hover:bg-red-500/15 text-red-600 font-semibold cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 transition-colors"
                                        >
                                          All Delete ON
                                        </button>
                                        <span className="text-line-strong">|</span>
                                        <button
                                          type="button"
                                          disabled={isTargetMasterAdmin}
                                          onClick={() => handleBatchSubItemsPlatform(module, 'all')}
                                          className="px-2 py-0.5 rounded-md border border-solid border-violet-500/25 bg-violet-500/10 hover:bg-violet-500/15 text-violet-600 font-semibold cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 transition-colors"
                                        >
                                          All Platforms
                                        </button>
                                        <button
                                          type="button"
                                          disabled={isTargetMasterAdmin}
                                          onClick={() => handleBatchSubItemsPlatform(module, 'desktop')}
                                          className="px-2 py-0.5 rounded-md border border-solid border-blue-500/25 bg-blue-500/10 hover:bg-blue-500/15 text-blue-600 font-semibold cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 transition-colors"
                                        >
                                          Desktop Only (Web+Win)
                                        </button>
                                        <button
                                          type="button"
                                          disabled={isTargetMasterAdmin}
                                          onClick={() => handleBatchSubItemsPlatform(module, 'mobile')}
                                          className="px-2 py-0.5 rounded-md border border-solid border-emerald-500/25 bg-emerald-500/10 hover:bg-emerald-500/15 text-emerald-600 font-semibold cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 transition-colors"
                                        >
                                          Mobile Only (And+iOS)
                                        </button>
                                      </div>
                                    </td>
                                  </tr>

                                  {children.map(sub => {
                                    if (isThemeConfig(module.id, sub.id)) {
                                      return (
                                        <tr key={sub.id} className="bg-raised/60">
                                          <td className="py-2 pr-3 pl-11 border-0 border-b border-solid border-line text-muted">
                                            ↳ {sub.label}
                                          </td>
                                          <td className="text-center border-0 border-b border-solid border-line">
                                            <input type="checkbox" checked={false} disabled aria-label="Theme Config view access is admin only" className="border-0 cursor-not-allowed" />
                                          </td>
                                          <td colSpan={COLUMN_COUNT - 2} className="py-2 px-3 border-0 border-b border-solid border-line text-muted text-xs">
                                            Admin only
                                          </td>
                                        </tr>
                                      );
                                    }
                                    const subPerms = getSubItemPerms(module.id, sub.id);
                                    const subRawPlatforms = mAccess?.sub_items?.[sub.id]?.platforms || null;
                                    const isSubViewOnly = isSubViewOnlyItem(module, sub.id);
                                    const action = officialAction(module.id, sub.id);
                                    const group = groups.find(item => item.id === sub.pageId);
                                    const firstInGroup = group?.subItems[0]?.id === sub.id;
                                    const groupActiveCount = firstInGroup
                                      ? group.subItems.filter(gs => getSubItemPerms(module.id, gs.id).view).length
                                      : 0;
                                    const groupAllChecked = firstInGroup && group.subItems.length > 0 && groupActiveCount === group.subItems.length;
                                    const groupSomeChecked = firstInGroup && groupActiveCount > 0 && groupActiveCount < group.subItems.length;

                                    return (
                                      <React.Fragment key={sub.id}>
                                      {firstInGroup && (
                                        <tr className="bg-blue-500/5">
                                          <td className="py-2.5 pr-3 pl-11 font-bold text-[0.86rem] text-ink border-0 border-y border-solid border-line">
                                            <div className="flex items-center gap-2 flex-wrap">
                                              <span>{group.label}</span>
                                              <span
                                                className={`text-[0.72rem] font-semibold px-2 py-0.5 rounded-full border border-solid tabular-nums ${
                                                  groupActiveCount > 0
                                                    ? 'bg-blue-500/10 border-blue-500/25 text-blue-600'
                                                    : 'bg-surface border-line text-muted'
                                                }`}
                                              >
                                                {groupActiveCount > 0
                                                  ? `${groupActiveCount}/${group.subItems.length} Tabs`
                                                  : `${group.subItems.length} ${group.subItems.length === 1 ? 'Tab' : 'Tabs'}`}
                                              </span>
                                            </div>
                                          </td>
                                          <td className="text-center border-0 border-y border-solid border-line">
                                            <input
                                              type="checkbox"
                                              ref={el => { if (el) el.indeterminate = !isTargetAdmin && groupSomeChecked; }}
                                              checked={isTargetAdmin ? true : groupAllChecked}
                                              disabled={checkboxLocked}
                                              title={isTargetAdmin ? 'Admin always has full access' : `Toggle all tabs in ${group.label}`}
                                              onChange={() => handleToggleGroupSubItems(module, group)}
                                              className={`border-0 w-4 h-4 accent-sky-600 ${checkboxLocked ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                                            />
                                          </td>
                                          <td
                                            colSpan={COLUMN_COUNT - 2}
                                            className="border-0 border-y border-solid border-line"
                                          />
                                        </tr>
                                      )}
                                      <tr
                                        className={subPerms.view ? 'bg-surface' : 'bg-canvas/50'}
                                      >
                                        <td
                                          className={`py-2 pr-3 border-0 border-b border-solid border-line ${
                                            group ? 'pl-16' : 'pl-11'
                                          } ${subPerms.view ? 'text-ink' : 'text-muted'}`}
                                        >
                                          <div className="flex items-center gap-1.5 flex-wrap">
                                            <span>↳ {group ? sub.tabLabel : sub.label}</span>
                                            {(() => {
                                              if (module.id !== 'channel_ops') return null;
                                              const subSeat = getRowSeatUsage(module.id, sub.id);
                                              if (!subSeat) return null;
                                              return (
                                                <span
                                                  title={`${subSeat.used} of ${subSeat.licensed} seats used`}
                                                  className={`text-[0.64rem] font-bold px-1.5 py-0.5 rounded-full tabular-nums ${
                                                    subSeat.isOver
                                                      ? 'bg-red-500/10 text-red-600'
                                                      : subSeat.isFull
                                                      ? 'bg-orange-500/10 text-orange-600'
                                                      : subSeat.isWarn
                                                      ? 'bg-amber-500/10 text-amber-600'
                                                      : 'bg-blue-500/10 text-blue-600'
                                                  }`}
                                                >
                                                  {subSeat.used}/{subSeat.licensed}u{subSeat.isOver ? ' OVER' : subSeat.isFull ? ' FULL' : ''}
                                                </span>
                                              );
                                            })()}
                                          </div>
                                        </td>
                                        <td className="text-center border-0 border-b border-solid border-line">
                                          <input
                                            type="checkbox"
                                            checked={isTargetAdmin && !locked ? true : subPerms.view}
                                            disabled={checkboxLocked}
                                            title={isTargetAdmin ? 'Admin always has full access' : undefined}
                                            onChange={() => handleToggleSubItemPerm(module, sub.id, 'view')}
                                            className={`border-0 w-4 h-4 accent-sky-600 ${checkboxLocked ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                                          />
                                        </td>
                                        <td className="text-center border-0 border-b border-solid border-line">
                                          {isSubViewOnly || (action && action !== 'add') ? (
                                            <span className="text-muted opacity-50">—</span>
                                          ) : (
                                            <input
                                              type="checkbox"
                                              checked={isTargetAdmin && !locked ? true : subPerms.add}
                                              disabled={checkboxLocked}
                                              title={isTargetAdmin ? 'Admin always has full access' : undefined}
                                              onChange={() => handleToggleSubItemPerm(module, sub.id, 'add')}
                                              className={`border-0 w-4 h-4 accent-emerald-600 ${checkboxLocked ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                                            />
                                          )}
                                        </td>
                                        <td className="text-center border-0 border-b border-solid border-line">
                                          {isSubViewOnly || (action && action !== 'edit') ? (
                                            <span className="text-muted opacity-50">—</span>
                                          ) : (
                                            <input
                                              type="checkbox"
                                              checked={isTargetAdmin && !locked ? true : subPerms.edit}
                                              disabled={checkboxLocked}
                                              title={isTargetAdmin ? 'Admin always has full access' : undefined}
                                              onChange={() => handleToggleSubItemPerm(module, sub.id, 'edit')}
                                              className={`border-0 w-4 h-4 accent-amber-600 ${checkboxLocked ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                                            />
                                          )}
                                        </td>
                                        <td className="text-center border-0 border-b border-solid border-line">
                                          {isSubViewOnly || (action && action !== 'delete') ? (
                                            <span className="text-muted opacity-50">—</span>
                                          ) : (
                                            <input
                                              type="checkbox"
                                              checked={isTargetAdmin && !locked ? true : subPerms.delete}
                                              disabled={checkboxLocked}
                                              title={isTargetAdmin ? 'Admin always has full access' : undefined}
                                              onChange={() => handleToggleSubItemPerm(module, sub.id, 'delete')}
                                              className={`border-0 w-4 h-4 accent-red-600 ${checkboxLocked ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                                            />
                                          )}
                                        </td>
                                        <td className="text-center py-1.5 px-2 border-0 border-b border-solid border-line">
                                          <PlatformRowPills
                                            platforms={subRawPlatforms}
                                            parentPlatforms={resolveNormalizedPlatforms(mAccess.platforms, accessForm.allowed_platforms)}
                                            disabled={locked || isTargetMasterAdmin || (!isTargetAdmin && !subPerms.view)}
                                            onToggle={(pKey) => handleToggleSubItemPlatform(module.id, sub.id, pKey)}
                                          />
                                        </td>
                                      </tr>
                                      </React.Fragment>
                                    );
                                  })}
                                </>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="shrink-0 flex justify-between items-center px-3.5 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] md:px-7 md:py-4 border-0 border-t border-solid border-line bg-surface gap-2.5 md:gap-3 flex-wrap">
          <div className="flex items-center gap-2 md:gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="crm-saas-btn-secondary border border-solid border-line-strong px-4 md:px-5 py-2 cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 text-[0.82rem] md:text-[0.85rem] shrink-0"
            >
              Cancel
            </button>
            {error && (
              <div
                role="alert"
                className="flex items-center gap-1.5 text-red-600 text-[0.76rem] md:text-[0.82rem] font-semibold min-w-0"
              >
                <Info size={14} className="shrink-0" />
                <span className="truncate">{error}</span>
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="border-0 rounded-xl bg-violet-600 hover:bg-violet-700 text-white px-4 md:px-6 py-2 font-semibold text-[0.82rem] md:text-[0.85rem] cursor-pointer disabled:cursor-wait disabled:opacity-75 flex items-center gap-1.5 md:gap-2 shadow-[0_4px_12px_rgba(124,58,237,0.25)] transition-colors shrink-0"
          >
            {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
            <span className="md:hidden">Save</span>
            <span className="hidden md:inline">Save Permissions Matrix</span>
          </button>
        </div>
      </div>
    </div>
  );
}
