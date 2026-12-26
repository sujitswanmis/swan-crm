'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
  X,
  Shield,
  ShieldPlus,
  Loader2,
  Search,
  LockKeyhole,
  ChevronDown,
  ChevronRight,
  Sparkles,
  Users,
  CheckCircle2,
  Info,
  Save
} from 'lucide-react';
import { MODULES_CONFIG } from '@/config/modulesConfig';
import { ROLE_PRESETS } from '../utils/rolePresets';
import { INTEGRATION_PAGE_IDS } from '@/config/integrationsConfig';
import { officialAction, withOfficialAdminDefaults, getSubItemPermissions } from '@/utils/permissionUtils';
import { WHATSAPP_LOG_VIEW_IDS } from '@/config/whatsappMessageLogsConfig';
import {
  AllowedPlatformsBar,
  PlatformRowPills,
  resolveNormalizedPlatforms,
  togglePlatformKeyInMap,
  cleanPlatformsForSave
} from '../components/PlatformAccessPills';

const OPERATIONAL_POWERS = [
  { key: 'can_import_data', label: '📥 Import Leads Power', desc: 'Allows uploading and bulk importing CSV lead files into CRM' },
  { key: 'can_export_data', label: '📤 Export / Download Data Power', desc: 'Allows downloading CSV reports and exporting lead data' },
  { key: 'can_assign_leads', label: '👥 Lead Assignment Power', desc: 'Allows assigning and reallocating leads to team members' },
  { key: 'can_delete_leads', label: '🗑️ Delete Records & Leads Power', desc: 'Allows deleting leads from pipeline and report tables' },
  { key: 'can_claim_unassigned', label: '🎯 Claim Open Leads Power', desc: 'Allows taking ownership of unassigned leads from open pool' },
  { key: 'can_bulk_actions', label: '⚡ Bulk Operations Power', desc: 'Allows bulk status changes and multi-lead batch actions' },
  { key: 'can_view_all_companies', label: '🏢 Multi-Company Full Access', desc: 'Allows viewing leads and data across all company entities' },
  { key: 'can_self_reset_password', label: '🔑 Self Password Reset', desc: 'Allows self password reset via Email OTP on login screen' },
  { key: 'can_access_audit_logs', label: '📜 View Activity Audit Logs', desc: 'Allows viewing security audit logs and event history in Settings' },
  { key: 'can_manage_settings', label: '⚙️ Edit CRM Pipeline Config', desc: 'Allows modifying stages, sources, and system preferences' },
  { key: 'can_manage_column_data', label: '🛠️ Column Data Manager & Bulk Edit Power', desc: 'Allows bulk updating column values and find-and-replace across lead reports' },
  { key: 'allow_multi_punch', label: '🔄 Multiple Punch In/Out Power (Multi-Punch Duty)', desc: 'Allows employee to punch in and out multiple times a day (for field/split shifts). Default is strict 1-time punch.' },
  { key: 'can_decrease_recruiter_stage', label: '📉 Demote / Decrease Recruiter Stage Power', desc: 'Allows demoting, reverting, or decreasing candidate stages backwards (e.g. S08 to S07/S06). Normal recruiters can only advance forward.' },
  { key: 'require_lead_work_checkin', label: '⏱️ Lead Check-In / Check-Out Required (Default ON)', desc: 'Requires employee to Check-In inside Lead Update History before updating status, remarks, follow-ups or details. Turn OFF to allow direct updates without Check-In.', defaultOn: true }
];

const TABLE_COLUMNS = [
  { id: 'page', label: 'Module / Page / Sub-Page / Tab', width: 410, minWidth: 230 },
  { id: 'view', label: 'VIEW', width: 78, minWidth: 60 },
  { id: 'add', label: 'ADD', width: 78, minWidth: 60 },
  { id: 'edit', label: 'EDIT / SAVE', width: 105, minWidth: 85 },
  { id: 'delete', label: 'DELETE', width: 78, minWidth: 60 },
  { id: 'platforms', label: 'PLATFORMS (Web / Win / And / iOS)', width: 228, minWidth: 195 }
];
const COLUMN_WIDTHS_KEY = 'crm-role-template-modal-column-widths';
const COLUMN_COUNT = TABLE_COLUMNS.length;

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

export default function RoleTemplateModal({ onClose, onSave, saving = false, users = [], initialRole = null }) {
  const isEdit = Boolean(initialRole?.id || initialRole?.name);
  const isEditingDraft = Boolean(
    initialRole?.isDraft ||
    initialRole?.presetData?.is_draft === true ||
    initialRole?.permissions?.is_draft === true
  );
  const [name, setName] = useState(initialRole?.name || '');
  const [description, setDescription] = useState(initialRole?.description || '');
  const [selectedPresetKey, setSelectedPresetKey] = useState('');
  const [permissions, setPermissions] = useState(() => {
    if (initialRole?.presetData) return withOfficialAdminDefaults(withoutThemeConfigPermission(structuredClone(initialRole.presetData)), initialRole.key || initialRole.name);
    if (initialRole?.permissions) return withOfficialAdminDefaults(withoutThemeConfigPermission(structuredClone(initialRole.permissions)), initialRole.key || initialRole.name);
    return {};
  });
  const [selectedUserIds, setSelectedUserIds] = useState(() => {
    if (!initialRole || !Array.isArray(users)) return [];
    const roleId = initialRole.id;
    const roleName = (initialRole.name || '').trim().toLowerCase();
    const roleKey = (initialRole.originalKey || initialRole.key || '').trim().toLowerCase();
    const cleanRoleName = roleName.replace(/[\s_-]+/g, '');

    const explicitMatches = roleId
      ? users.filter(u => u.module_access?.role_template_id === roleId)
      : [];

    if (explicitMatches.length > 0) {
      return explicitMatches.map(u => u.user_id);
    }

    return users
      .filter(u => {
        if (u.role === 'customer' || u.emp_status === 'Trash') return false;
        if (String(u.role || '').toLowerCase() === 'masteradmin' || String(u.emp_id || '').toUpperCase() === 'MASTERADMIN') return false;
        if (roleName && (u.module_access?.role_template_name || '').trim().toLowerCase() === roleName) return true;
        if (roleKey && (u.module_access?.role_preset_key || '').trim().toLowerCase() === roleKey) return true;
        if (roleName && (u.role || '').trim().toLowerCase() === roleName) return true;
        if (roleKey && (u.role || '').trim().toLowerCase() === roleKey) return true;
        const desig = (u.emp_designation || '').trim().toLowerCase().replace(/[\s_-]+/g, '');
        if (cleanRoleName && cleanRoleName.length >= 4 && desig.includes(cleanRoleName)) return true;
        return false;
      })
      .map(u => u.user_id);
  });
  const [search, setSearch] = useState('');
  const [userSearch, setUserSearch] = useState('');
  const [expandedModules, setExpandedModules] = useState(() => {
    const perms = initialRole?.presetData || initialRole?.permissions || {};
    const initialExpanded = {};
    Object.keys(perms).forEach(k => {
      if (perms[k]?.sub_items && Object.values(perms[k].sub_items).some(s => s?.view)) {
        initialExpanded[k] = true;
      }
    });
    return initialExpanded;
  });
  const [error, setError] = useState('');

  // Column Resizing State
  const [columnWidths, setColumnWidths] = useState(readColumnWidths);
  const [resizingColumn, setResizingColumn] = useState(null);
  const [hoveredColumn, setHoveredColumn] = useState(null);
  const resizingRef = useRef(null);
  const widthsRef = useRef(columnWidths);

  // Available Presets (exclude Master Admin since custom roles are for staff members)
  const availablePresets = useMemo(() => {
    return ROLE_PRESETS.filter(p => p.key !== 'master_admin');
  }, []);

  // Only role-assignable modules for staff templates
  const assignableModules = useMemo(() => {
    return MODULES_CONFIG.filter(m => m.roleAssignable !== false && m.masterAdminOnly !== true && m.category !== 'Master Admin');
  }, []);

  // Filter modules based on search
  const query = search.trim().toLowerCase();
  const visibleModules = useMemo(() => {
    if (!query) return assignableModules;
    return assignableModules.filter(module => {
      const matchLabel = (module.label || '').toLowerCase().includes(query);
      const matchCat = (module.category || '').toLowerCase().includes(query);
      const matchSubs = (module.subItems || []).some(s => (s.label || '').toLowerCase().includes(query) || (s.tabLabel || '').toLowerCase().includes(query));
      const matchGroups = (module.subItemGroups || []).some(g => (g.label || '').toLowerCase().includes(query));
      const matchTabs = (module.roleDisplayTabs || []).some(t => (t.label || '').toLowerCase().includes(query));
      return matchLabel || matchCat || matchSubs || matchGroups || matchTabs;
    });
  }, [assignableModules, query]);

  const categories = useMemo(() => {
    const defaultOrder = [
      'General',
      'AI Chatbot',
      'Call Center',
      'Sales',
      'Purchase',
      'Human Resource',
      'User Management',
      'Communication Center',
      'Workflow Builder',
      'System',
      'Settings'
    ];
    const presentCategories = [...new Set(visibleModules.map(m => m.category || 'General'))];
    return defaultOrder.filter(c => presentCategories.includes(c)).concat(
      presentCategories.filter(c => !defaultOrder.includes(c))
    );
  }, [visibleModules]);

  // Eligible Staff members for Role-wise assignment
  const eligibleStaff = useMemo(() => {
    const uq = userSearch.trim().toLowerCase();
    return (users || []).filter(u => {
      if (u.role === 'customer' || u.emp_status === 'Trash') return false;
      if (String(u.role || '').toLowerCase() === 'masteradmin' || String(u.emp_id || '').toUpperCase() === 'MASTERADMIN') return false;
      if (!uq) return true;
      const name = (u.emp_name || '').toLowerCase();
      const email = (u.email || '').toLowerCase();
      const empId = (u.emp_id || '').toLowerCase();
      const dept = (u.emp_department || '').toLowerCase();
      return name.includes(uq) || email.includes(uq) || empId.includes(uq) || dept.includes(uq);
    });
  }, [users, userSearch]);

  const tableWidth = TABLE_COLUMNS.reduce((sum, c) => sum + (columnWidths[c.id] || c.width), 0);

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

  // Pure permission resolution helpers (safe inside functional setPermissions updaters)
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

  const getModulePermsFrom = (permState, moduleId) => {
    const m = permState?.[moduleId];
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

  const getSubItemPermsFrom = (permState, moduleId, subId) => {
    if (isThemeConfig(moduleId, subId)) return { view: false, add: false, edit: false, delete: false };
    const parentPerms = getModulePermsFrom(permState, moduleId);
    if (!parentPerms.view) return { view: false, add: false, edit: false, delete: false };
    if (officialAction(moduleId, subId) || (moduleId === 'whatsapp_official' && WHATSAPP_LOG_VIEW_IDS.includes(subId))) {
      return getSubItemPermissions(permState, '', moduleId, subId);
    }
    if (moduleId === 'settings' && INTEGRATION_PAGE_IDS.includes(subId)) {
      return getSubItemPermissions(permState, '', moduleId, subId);
    }
    const m = permState?.[moduleId] || {};
    const subs = m.sub_items || {};
    if (subs && typeof subs === 'object' && subs[subId] !== undefined) {
      const sub = subs[subId];
      if (!sub || sub.view === false) return { view: false, add: false, edit: false, delete: false };
      if (sub === true) return { view: true, add: parentPerms.add, edit: parentPerms.edit, delete: parentPerms.delete };
      return {
        view: true,
        add: sub.add !== false && parentPerms.add,
        edit: sub.edit !== false && parentPerms.edit,
        delete: sub.delete === true
      };
    }
    if (Array.isArray(m.assigned_steps) && !m.is_manager) {
      if (!m.assigned_steps.includes(subId)) {
        return { view: false, add: false, edit: false, delete: false };
      }
    }
    return { view: false, add: false, edit: false, delete: false };
  };

  const getModulePerms = (moduleId) => getModulePermsFrom(permissions, moduleId);
  const getSubItemPerms = (moduleId, subId) => getSubItemPermsFrom(permissions, moduleId, subId);

  const materializeSubItems = (permState, mod) => {
    const subs = {};
    const rawSubs = (permState?.[mod.id] && typeof permState[mod.id] === 'object' && permState[mod.id].sub_items) || {};
    const parentActive = getModulePermsFrom(permState, mod.id).view;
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
        const resolved = getSubItemPermsFrom(permState, mod.id, s.id);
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

  // Permission Toggle Handlers
  const handleToggleModulePerm = (module, perm) => {
    if (module.roleAssignable === false || module.masterAdminOnly === true) return;
    const currentlyActive = getModulePermsFrom(permissions, module.id).view;
    if (perm === 'view' && !currentlyActive && module.subItems?.length) {
      setExpandedModules(e => ({ ...e, [module.id]: true }));
    }
    setPermissions(prev => {
      const current = (prev[module.id] && typeof prev[module.id] === 'object') ? prev[module.id] : {};
      const currentPerms = getModulePermsFrom(prev, module.id);
      const nextVal = !currentPerms[perm];

      if (perm === 'view') {
        if (!nextVal) {
          const nextState = { ...prev };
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
          return { ...prev, [module.id]: updated };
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
        return { ...prev, [module.id]: updated };
      }
    });
  };

  const handleToggleSubItemPerm = (module, subId, perm) => {
    if (isThemeConfig(module.id, subId)) return;
    if (module.roleAssignable === false || module.masterAdminOnly === true) return;
    setPermissions(prev => {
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
        const nextState = { ...prev };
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

      return { ...prev, [module.id]: updatedMod };
    });
  };

  const handleSelectAllSubItems = (module, perm, value) => {
    if (module.roleAssignable === false || module.masterAdminOnly === true) return;
    setPermissions(prev => {
      if (perm === 'view' && !value) {
        const nextState = { ...prev };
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

      return {
        ...prev,
        [module.id]: {
          ...currentRawParent,
          view: true,
          read: true,
          add: module.viewOnly ? false : anyAdd,
          write: module.viewOnly ? false : anyAdd,
          edit: module.viewOnly ? false : anyEdit,
          delete: module.viewOnly ? false : anyDelete,
          sub_items: newSubs
        }
      };
    });
  };

  const handleToggleGroupSubItems = (module, group) => {
    if (module.roleAssignable === false || module.masterAdminOnly === true) return;
    setPermissions(prev => {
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
        const nextState = { ...prev };
        delete nextState[module.id];
        if (module.id === 'registration') delete nextState.report;
        return nextState;
      }

      const anyAdd = (module.subItems || []).some(s => newSubs[s.id]?.view && newSubs[s.id]?.add);
      const anyEdit = (module.subItems || []).some(s => newSubs[s.id]?.view && newSubs[s.id]?.edit);
      const anyDelete = (module.subItems || []).some(s => newSubs[s.id]?.view && newSubs[s.id]?.delete);

      return {
        ...prev,
        [module.id]: {
          ...currentRawParent,
          view: true,
          read: true,
          add: module.viewOnly ? false : anyAdd,
          write: module.viewOnly ? false : anyAdd,
          edit: module.viewOnly ? false : anyEdit,
          delete: module.viewOnly ? false : anyDelete,
          sub_items: newSubs
        }
      };
    });
  };

  const handleToggleManagerLevel = (moduleId) => {
    setPermissions(prev => {
      const cur = prev[moduleId] || { view: true, read: true, write: true, add: true, edit: true };
      return {
        ...prev,
        [moduleId]: {
          ...cur,
          view: true,
          is_manager: !cur.is_manager
        }
      };
    });
  };

  // Layer 1: Allowed Login Platforms for Role Template
  const handleToggleAllowedPlatform = (platformKey) => {
    setPermissions(prev => {
      const nextMap = togglePlatformKeyInMap(prev.allowed_platforms, platformKey);
      const next = { ...prev };
      if (nextMap) next.allowed_platforms = nextMap;
      else delete next.allowed_platforms;
      return next;
    });
  };

  const handleAllowAllPlatforms = () => {
    setPermissions(prev => {
      const next = { ...prev };
      delete next.allowed_platforms;
      return next;
    });
  };

  // Layer 2: Module & Sub-Item Platform Toggles
  const handleToggleModulePlatform = (module, platformKey) => {
    if (module.roleAssignable === false) return;
    setPermissions(prev => {
      const current = prev[module.id] || {};
      const nextPlatforms = togglePlatformKeyInMap(current.platforms, platformKey);
      const updated = { ...current, view: current.view !== false };
      if (nextPlatforms) updated.platforms = nextPlatforms;
      else delete updated.platforms;
      return { ...prev, [module.id]: updated };
    });
  };

  const handleToggleSubItemPlatform = (moduleId, subId, platformKey) => {
    if (isThemeConfig(moduleId, subId)) return;
    setPermissions(prev => {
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
        ...prev,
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
    setPermissions(prev => {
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
        ...prev,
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
    setPermissions(prev => {
      const currentlyOn = powerDef?.defaultOn ? prev[key] !== false : prev[key] === true;
      return {
        ...prev,
        [key]: !currentlyOn
      };
    });
  };

  // Quick Presets Application
  const handleApplyPreset = (presetKey) => {
    const preset = availablePresets.find(p => p.key === presetKey);
    if (!preset) return;
    setSelectedPresetKey(presetKey);

    const presetData = withoutThemeConfigPermission(structuredClone(preset.presetData));
    delete presetData.is_master_admin;

    // Ensure all sub-items are auto-populated if module is view:true in preset
    MODULES_CONFIG.forEach(mod => {
      if (presetData[mod.id]?.view && mod.subItems?.length && !presetData[mod.id].sub_items) {
        const subs = {};
        getAssignableSubItems(mod).forEach(s => {
          if (!officialAction(mod.id, s.id)) subs[s.id] = { view: true, add: false, edit: false, delete: false };
        });
        presetData[mod.id].sub_items = subs;
      }
    });

    setPermissions(presetData);
    if (!name) setName(preset.name);
    if (!description) setDescription(preset.description);
  };

  // Quick Batch Actions
  const handleGrantAllView = () => {
    setPermissions(prev => {
      const updated = { ...prev };
      MODULES_CONFIG.forEach(m => {
        if (m.roleAssignable === false) return;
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
      return updated;
    });
  };

  const handleGrantFullAccess = () => {
    setPermissions(prev => {
      const updated = { ...prev };
      MODULES_CONFIG.forEach(m => {
        if (m.roleAssignable === false) return;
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
      // Also grant standard global powers
      OPERATIONAL_POWERS.forEach(p => {
        if (p.key !== 'can_manage_settings') updated[p.key] = true;
      });
      return updated;
    });
  };

  const handleSetReadOnly = () => {
    setPermissions(prev => {
      const updated = { ...prev };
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
      return updated;
    });
  };

  const handleClearAll = () => {
    if (window.confirm('Clear all selected permissions?')) {
      setPermissions({});
    }
  };

  // Staff Assignment Selection Handlers
  const handleToggleUserSelection = (userId) => {
    setSelectedUserIds(prev =>
      prev.includes(userId) ? prev.filter(id => id !== userId) : [...prev, userId]
    );
  };

  const handleSelectAllStaff = () => {
    setSelectedUserIds(eligibleStaff.map(u => u.user_id));
  };

  const handleDeselectAllStaff = () => {
    setSelectedUserIds([]);
  };

  // Form Submit Handler (supports both Publish and Save as Draft)
  const saveRole = async (saveAsDraft = false) => {
    setError('');

    const cleanName = name.trim().replace(/\s+/g, ' ');
    if (cleanName.length < 2 || cleanName.length > 60) {
      setError('Role name must be between 2 and 60 characters.');
      return;
    }

    // Check module selection
    const activeModuleKeys = Object.keys(permissions).filter(k => {
      const m = MODULES_CONFIG.find(def => def.id === k);
      return m && permissions[k]?.view === true;
    });

    if (!saveAsDraft && activeModuleKeys.length === 0) {
      setError('Enable View access for at least one module.');
      return;
    }

    // Check that sub-items are selected for modules that have them
    if (!saveAsDraft) {
      for (const modId of activeModuleKeys) {
        const def = MODULES_CONFIG.find(m => m.id === modId);
        if (def?.subItems?.length) {
          const subs = permissions[modId]?.sub_items || {};
          const hasAnySub = Object.entries(subs).some(([subId, sub]) => !isThemeConfig(modId, subId) && sub?.view === true);
          if (!hasAnySub) {
            setError(`Select at least one subpage or tab for ${def.label}.`);
            setExpandedModules(exp => ({ ...exp, [modId]: true }));
            return;
          }
        }
      }
    }

    // Prepare clean permissions object
    const finalPermissions = {};
    if (saveAsDraft) finalPermissions.is_draft = true;
    const cleanAllowed = cleanPlatformsForSave(permissions.allowed_platforms);
    if (cleanAllowed) finalPermissions.allowed_platforms = cleanAllowed;

    // 1. Global powers
    OPERATIONAL_POWERS.forEach(p => {
      if (p.defaultOn) {
        finalPermissions[p.key] = permissions[p.key] !== false;
      } else if (permissions[p.key] === true) {
        finalPermissions[p.key] = true;
      }
    });

    // 2. Module permissions
    activeModuleKeys.forEach(modId => {
      const raw = permissions[modId];
      const def = MODULES_CONFIG.find(m => m.id === modId);
      const cleanModPlatforms = cleanPlatformsForSave(raw.platforms);
      const modPerms = {
        view: true,
        read: true,
        add: raw.add ?? raw.write ?? true,
        write: raw.write ?? raw.add ?? true,
        edit: raw.edit ?? true,
        delete: raw.delete === true,
        ...(cleanModPlatforms ? { platforms: cleanModPlatforms } : {})
      };

      if (raw.is_manager) modPerms.is_manager = true;

      if (def?.subItems?.length) {
        const subItems = {};
        getAssignableSubItems(def).forEach(s => {
          const sRaw = raw.sub_items?.[s.id];
          const subViewOnly = isSubViewOnlyItem(def, s.id);
          if (officialAction(def.id, s.id)) {
            const { view, add, edit } = getSubItemPermsFrom(permissions, def.id, s.id);
            const platforms = cleanPlatformsForSave(sRaw?.platforms);
            subItems[s.id] = { view, add, edit, delete:false, ...(platforms ? { platforms } : {}) };
          } else if (sRaw?.view) {
            const cleanSubPlatforms = cleanPlatformsForSave(sRaw.platforms);
            subItems[s.id] = {
              view: true,
              add: subViewOnly ? false : (sRaw.add ?? true),
              edit: subViewOnly ? false : (sRaw.edit ?? true),
              delete: subViewOnly ? false : (sRaw.delete === true),
              ...(cleanSubPlatforms ? { platforms: cleanSubPlatforms } : {})
            };
          } else {
            subItems[s.id] = { view: false, add: false, edit: false, delete: false };
          }
        });
        modPerms.sub_items = subItems;
        if (modId === 'leads' || modId === 'recruiter') {
          modPerms.assigned_steps = Object.keys(subItems).filter(k => subItems[k].view === true);
        }
        if (modId === 'registration' && subItems.report?.view) {
          finalPermissions.report = {
            view: true,
            read: true,
            add: !!subItems.report.add,
            write: !!subItems.report.add,
            edit: !!subItems.report.edit,
            delete: !!subItems.report.delete
          };
        }
      }
      finalPermissions[modId] = modPerms;
    });

    try {
      await onSave({
        ...(initialRole?.id ? { id: initialRole.id } : {}),
        name: cleanName,
        description: description.trim(),
        permissions: finalPermissions,
        assignedUserIds: saveAsDraft ? [] : selectedUserIds,
        isDraft: saveAsDraft
      });
    } catch (saveErr) {
      setError(saveErr.message || 'Could not save role.');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    await saveRole(false);
  };

  return (
    <div
      role="presentation"
      className="crm-saas-modal-backdrop z-[1100]"
    >
      <form
        onSubmit={handleSubmit}
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-role-title"
        className="crm-saas-modal w-[min(1280px,98vw)] h-[92vh] max-h-[92vh] overflow-hidden flex flex-col"
      >
        {/* Modal Header */}
        <div className="shrink-0 flex justify-between items-center px-7 py-5 border-0 border-b border-solid border-line bg-surface">
          <div>
            <h3
              id="add-role-title"
              className="m-0 text-[1.2rem] font-bold text-ink flex items-center gap-2.5 tracking-[-0.01em]"
            >
              <ShieldPlus size={22} className="text-accent shrink-0" />
              {isEdit ? `Edit Role Template: ${initialRole.name}` : 'Add Role & Permission Matrix'}
              {isEditingDraft && (
                <span className="text-[0.7rem] font-bold px-2 py-0.5 rounded-full border border-solid border-amber-500/35 bg-amber-500/12 text-amber-700 dark:text-amber-300">
                  Draft
                </span>
              )}
            </h3>
            <p className="m-0 mt-1 text-[0.82rem] text-muted">
              {isEdit
                ? `Update role identity, global operational privileges, and granular module access for "${initialRole.name}"`
                : 'Configure role identity, global operational privileges, granular module access, and assign to staff members'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Close dialog"
            className="border-0 bg-transparent hover:bg-raised text-muted hover:text-ink cursor-pointer disabled:cursor-not-allowed p-1.5 rounded-lg flex items-center justify-center transition-colors"
          >
            <X size={22} />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 min-h-0 overflow-y-auto p-6 flex flex-col gap-6 bg-canvas">
          {error && (
            <div
              role="alert"
              className="px-4 py-3 rounded-xl bg-red-500/10 border border-solid border-red-500/25 text-red-600 text-[0.85rem] font-semibold flex items-center gap-2"
            >
              <Info size={16} className="shrink-0" />
              {error}
            </div>
          )}

          {/* Section 1: Role Identity & Preset Selector */}
          <div className="crm-saas-card shrink-0 p-5">
            <div className="flex justify-between items-center mb-4 flex-wrap gap-2">
              <div className="font-bold text-[0.95rem] text-ink flex items-center gap-1.5">
                <Shield size={18} className="text-sky-600 shrink-0" /> Role Identity & Template Preset
              </div>
              {/* Preset Selector Dropdown */}
              <div className="flex items-center gap-2 flex-wrap">
                <Sparkles size={16} className="text-amber-600 shrink-0" />
                <span className="text-[0.8rem] font-semibold text-muted">Load Preset:</span>
                <select
                  value={selectedPresetKey}
                  onChange={(e) => handleApplyPreset(e.target.value)}
                  className="crm-saas-input border border-solid border-line-strong px-3 py-1.5 text-[0.82rem] font-semibold cursor-pointer bg-raised"
                >
                  <option value="">— Select a Role Preset —</option>
                  {availablePresets.map(preset => (
                    <option key={preset.key} value={preset.key}>
                      {preset.name} ({preset.description})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-[repeat(auto-fit,minmax(280px,1fr))] gap-4 items-start">
              <div className="flex flex-col gap-1.5">
                <label className="inline-flex items-center gap-1 text-[0.85rem] font-semibold text-ink">
                  <span>Role Name</span>
                  <span className="text-red-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={60}
                  value={name}
                  onChange={e => setName(e.target.value)}
                  placeholder="e.g. Sales Coordinator / HR Executive"
                  className="crm-saas-input border border-solid border-line-strong px-3.5 py-2.5 text-[0.9rem] h-[42px] box-border bg-canvas/60"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="inline-flex items-center text-[0.85rem] font-semibold text-ink">
                  <span>Description</span>
                </label>
                <input
                  type="text"
                  maxLength={240}
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                  placeholder="Briefly describe responsibilities and privilege scope"
                  className="crm-saas-input border border-solid border-line-strong px-3.5 py-2.5 text-[0.9rem] h-[42px] box-border bg-canvas/60"
                />
              </div>
            </div>
          </div>

          {/* Section 2: Global Operational Powers (11 Powers Grid) */}
          <div className="crm-saas-card shrink-0 overflow-hidden">
            <div className="px-5 py-3 bg-raised border-0 border-b border-solid border-line flex justify-between items-center flex-wrap gap-2">
              <div className="font-bold text-[0.92rem] text-ink flex items-center gap-1.5">
                ⚡ Additional System & Operational Powers
              </div>
              <span className="text-xs text-muted font-medium">
                Global action overrides & privileges
              </span>
            </div>

            <div className="p-4 grid grid-cols-[repeat(auto-fit,minmax(270px,1fr))] gap-3.5">
              {OPERATIONAL_POWERS.map(power => {
                const isActivePower = power.defaultOn
                  ? permissions[power.key] !== false
                  : permissions[power.key] === true;
                return (
                  <label
                    key={power.key}
                    className={`flex items-start gap-2.5 px-3.5 py-3 rounded-xl border border-solid cursor-pointer transition-all ${
                      isActivePower
                        ? 'border-accent/60 bg-accent/10'
                        : 'border-line bg-canvas/60 hover:border-line-strong'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isActivePower}
                      onChange={() => handleTogglePower(power.key)}
                      className="border-0 w-[1.1rem] h-[1.1rem] accent-accent mt-0.5 shrink-0 cursor-pointer"
                    />
                    <div className="min-w-0">
                      <div className="text-[0.84rem] font-semibold text-ink">
                        {power.label}
                      </div>
                      <div className="text-[0.72rem] text-muted mt-0.5 leading-snug">
                        {power.desc}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Layer 1: Allowed Login Platforms (Web / Windows / Android / iOS) */}
          <AllowedPlatformsBar
            allowedPlatforms={permissions.allowed_platforms}
            onTogglePlatform={handleToggleAllowedPlatform}
            onAllowAll={handleAllowAllPlatforms}
          />

          {/* Section 3: Granular Module Access Matrix */}
          <div className="crm-saas-card shrink-0 overflow-hidden">
            {/* Toolbar */}
            <div className="px-5 py-3.5 border-0 border-b border-solid border-line bg-raised flex justify-between items-center flex-wrap gap-3">
              <div className="flex-1 min-w-[220px] relative">
                <Search
                  size={16}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none"
                />
                <input
                  type="text"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="Search page, sub-page, tab, or department..."
                  className="crm-saas-input border border-solid border-line-strong w-full py-2 pr-3 pl-9 text-[0.85rem] box-border"
                />
              </div>

              {/* Quick Batch Actions */}
              <div className="flex gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={handleGrantAllView}
                  className="px-2.5 py-1.5 text-xs bg-sky-500/10 hover:bg-sky-500/15 border border-solid border-sky-500/25 rounded-lg cursor-pointer text-sky-600 font-semibold transition-colors"
                >
                  + Grant All VIEW
                </button>
                <button
                  type="button"
                  onClick={handleGrantFullAccess}
                  className="px-2.5 py-1.5 text-xs bg-emerald-500/10 hover:bg-emerald-500/15 border border-solid border-emerald-500/25 rounded-lg cursor-pointer text-emerald-600 font-semibold transition-colors"
                >
                  + Grant Full Access
                </button>
                <button
                  type="button"
                  onClick={handleSetReadOnly}
                  className="px-2.5 py-1.5 text-xs bg-amber-500/10 hover:bg-amber-500/15 border border-solid border-amber-500/25 rounded-lg cursor-pointer text-amber-600 font-semibold transition-colors"
                >
                  Set Read-Only
                </button>
                <button
                  type="button"
                  onClick={handleClearAll}
                  className="px-2.5 py-1.5 text-xs bg-red-500/10 hover:bg-red-500/15 border border-solid border-red-500/25 rounded-lg cursor-pointer text-red-600 font-semibold transition-colors"
                >
                  Clear All
                </button>
              </div>
            </div>

            {/* Interactive Resizable Table */}
            <div className="overflow-auto h-[360px] max-h-[420px] min-h-[300px]">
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
                  {categories.map(category => {
                    const catModules = visibleModules.filter(m => (m.category || 'General') === category);
                    if (catModules.length === 0) return null;

                    return (
                      <React.Fragment key={category}>
                        <tr>
                          <td
                            colSpan={COLUMN_COUNT}
                            className="py-2.5 px-4 font-bold bg-raised border-0 border-b border-solid border-line text-ink text-[0.78rem] uppercase tracking-wider"
                          >
                            {category === 'General'
                              ? 'Core Features & Dashboards'
                              : ['AI Chatbot', 'Call Center', 'Communication Center', 'Workflow Builder', 'Settings'].includes(category)
                              ? category
                              : `${category} Department`}
                          </td>
                        </tr>

                        {catModules.map(module => {
                          const mPerms = getModulePerms(module.id);
                          const locked = module.roleAssignable === false || module.masterAdminOnly === true;
                          const children = module.subItems || [];
                          const groups = module.subItemGroups || [];
                          const pageCount = children.filter(child => !child.pageId).length + groups.length;
                          const hasSubs = children.length > 0;
                          const expanded = isExpanded(module.id, children);
                          const isSpecialManager = module.id === 'leads' || module.id === 'recruiter';
                          const mAccess = permissions[module.id] || {};
                          const assignableChildren = getAssignableSubItems(module);
                          const activeSubCount = assignableChildren.filter(s => getSubItemPerms(module.id, s.id).view).length;
                          const isPartialSubs = activeSubCount > 0 && activeSubCount < assignableChildren.length;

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
                                    checked={mPerms.view}
                                    disabled={locked}
                                    onChange={() => handleToggleModulePerm(module, 'view')}
                                    className={`border-0 w-[1.1rem] h-[1.1rem] accent-sky-600 ${locked ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                                  />
                                </td>

                                {/* ADD Checkbox */}
                                <td className="text-center border-0 border-b border-solid border-line">
                                  {module.viewOnly || locked ? (
                                    <span className="text-muted opacity-50">—</span>
                                  ) : (
                                    <input
                                      type="checkbox"
                                      checked={mPerms.add}
                                      disabled={locked}
                                      onChange={() => handleToggleModulePerm(module, 'add')}
                                      className={`border-0 w-[1.1rem] h-[1.1rem] accent-emerald-600 ${locked ? 'cursor-not-allowed' : 'cursor-pointer'}`}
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
                                      checked={mPerms.edit}
                                      disabled={locked}
                                      onChange={() => handleToggleModulePerm(module, 'edit')}
                                      className={`border-0 w-[1.1rem] h-[1.1rem] accent-amber-600 ${locked ? 'cursor-not-allowed' : 'cursor-pointer'}`}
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
                                      checked={mPerms.delete}
                                      disabled={locked}
                                      onChange={() => handleToggleModulePerm(module, 'delete')}
                                      className={`border-0 w-[1.1rem] h-[1.1rem] accent-red-600 ${locked ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                                    />
                                  )}
                                </td>

                                {/* PLATFORMS (Web / Win / And / iOS) */}
                                <td className="text-center py-1.5 px-2 border-0 border-b border-solid border-line">
                                  <PlatformRowPills
                                    platforms={mAccess.platforms}
                                    parentPlatforms={permissions.allowed_platforms}
                                    disabled={locked || !mPerms.view}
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
                                          onClick={() => handleSelectAllSubItems(module, 'view', true)}
                                          className="px-2 py-0.5 rounded-md border border-solid border-blue-500/25 bg-blue-500/10 hover:bg-blue-500/15 text-blue-600 font-semibold cursor-pointer transition-colors"
                                        >
                                          All View ON
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleSelectAllSubItems(module, 'view', false)}
                                          className="px-2 py-0.5 rounded-md border border-solid border-rose-500/25 bg-rose-500/10 hover:bg-rose-500/15 text-rose-600 font-semibold cursor-pointer transition-colors"
                                        >
                                          All View OFF
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleSelectAllSubItems(module, 'edit', true)}
                                          className="px-2 py-0.5 rounded-md border border-solid border-amber-500/25 bg-amber-500/10 hover:bg-amber-500/15 text-amber-600 font-semibold cursor-pointer transition-colors"
                                        >
                                          All Edit ON
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleSelectAllSubItems(module, 'delete', true)}
                                          className="px-2 py-0.5 rounded-md border border-solid border-red-500/25 bg-red-500/10 hover:bg-red-500/15 text-red-600 font-semibold cursor-pointer transition-colors"
                                        >
                                          All Delete ON
                                        </button>
                                        <span className="text-line-strong">|</span>
                                        <button
                                          type="button"
                                          onClick={() => handleBatchSubItemsPlatform(module, 'all')}
                                          className="px-2 py-0.5 rounded-md border border-solid border-violet-500/25 bg-violet-500/10 hover:bg-violet-500/15 text-violet-600 font-semibold cursor-pointer transition-colors"
                                        >
                                          All Platforms
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleBatchSubItemsPlatform(module, 'desktop')}
                                          className="px-2 py-0.5 rounded-md border border-solid border-blue-500/25 bg-blue-500/10 hover:bg-blue-500/15 text-blue-600 font-semibold cursor-pointer transition-colors"
                                        >
                                          Desktop Only (Web+Win)
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleBatchSubItemsPlatform(module, 'mobile')}
                                          className="px-2 py-0.5 rounded-md border border-solid border-emerald-500/25 bg-emerald-500/10 hover:bg-emerald-500/15 text-emerald-600 font-semibold cursor-pointer transition-colors"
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
                                              ref={el => { if (el) el.indeterminate = groupSomeChecked; }}
                                              checked={groupAllChecked}
                                              disabled={locked}
                                              title={`Toggle all tabs in ${group.label}`}
                                              onChange={() => handleToggleGroupSubItems(module, group)}
                                              className={`border-0 w-4 h-4 accent-sky-600 ${locked ? 'cursor-not-allowed' : 'cursor-pointer'}`}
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
                                          ↳ {group ? sub.tabLabel : sub.label}
                                        </td>
                                        <td className="text-center border-0 border-b border-solid border-line">
                                          <input
                                            type="checkbox"
                                            checked={subPerms.view}
                                            disabled={locked}
                                            onChange={() => handleToggleSubItemPerm(module, sub.id, 'view')}
                                            className={`border-0 w-4 h-4 accent-sky-600 ${locked ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                                          />
                                        </td>
                                        <td className="text-center border-0 border-b border-solid border-line">
                                          {isSubViewOnly || (action && action !== 'add') ? (
                                            <span className="text-muted opacity-50">—</span>
                                          ) : (
                                            <input
                                              type="checkbox"
                                              checked={subPerms.add}
                                              disabled={locked}
                                              onChange={() => handleToggleSubItemPerm(module, sub.id, 'add')}
                                              className={`border-0 w-4 h-4 accent-emerald-600 ${locked ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                                            />
                                          )}
                                        </td>
                                        <td className="text-center border-0 border-b border-solid border-line">
                                          {isSubViewOnly || (action && action !== 'edit') ? (
                                            <span className="text-muted opacity-50">—</span>
                                          ) : (
                                            <input
                                              type="checkbox"
                                              checked={subPerms.edit}
                                              disabled={locked}
                                              onChange={() => handleToggleSubItemPerm(module, sub.id, 'edit')}
                                              className={`border-0 w-4 h-4 accent-amber-600 ${locked ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                                            />
                                          )}
                                        </td>
                                        <td className="text-center border-0 border-b border-solid border-line">
                                          {isSubViewOnly || (action && action !== 'delete') ? (
                                            <span className="text-muted opacity-50">—</span>
                                          ) : (
                                            <input
                                              type="checkbox"
                                              checked={subPerms.delete}
                                              disabled={locked}
                                              onChange={() => handleToggleSubItemPerm(module, sub.id, 'delete')}
                                              className={`border-0 w-4 h-4 accent-red-600 ${locked ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                                            />
                                          )}
                                        </td>
                                        <td className="text-center py-1.5 px-2 border-0 border-b border-solid border-line">
                                          <PlatformRowPills
                                            platforms={subRawPlatforms}
                                            parentPlatforms={resolveNormalizedPlatforms(mAccess.platforms, permissions.allowed_platforms)}
                                            disabled={locked || !subPerms.view}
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
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Section 4: Role-Wise Staff Assignment (Optional / Immediate allocation) */}
          <div className="crm-saas-card shrink-0 p-5">
            <div className="flex justify-between items-center mb-3.5 flex-wrap gap-2">
              <div>
                <div className="font-bold text-[0.95rem] text-ink flex items-center gap-1.5">
                  <Users size={18} className="text-violet-600 shrink-0" /> Assign Role to Staff Members (Optional / Role-wise)
                </div>
                <div className="text-xs text-muted mt-0.5">
                  Select workplace team members to immediately apply this role and permissions upon creation
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[0.78rem] font-semibold text-accent tabular-nums">
                  {selectedUserIds.length} member(s) selected
                </span>
                <button
                  type="button"
                  onClick={handleSelectAllStaff}
                  className="px-2.5 py-1 text-[0.72rem] font-semibold rounded-md border border-solid border-line bg-raised hover:bg-canvas text-ink cursor-pointer transition-colors"
                >
                  Select All
                </button>
                <button
                  type="button"
                  onClick={handleDeselectAllStaff}
                  className="px-2.5 py-1 text-[0.72rem] font-semibold rounded-md border border-solid border-line bg-raised hover:bg-canvas text-ink cursor-pointer transition-colors"
                >
                  Deselect All
                </button>
              </div>
            </div>

            {/* Staff Search input */}
            <div className="mb-3.5 relative">
              <Search
                size={15}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none"
              />
              <input
                type="text"
                value={userSearch}
                onChange={e => setUserSearch(e.target.value)}
                placeholder="Search staff by name, email, department, or designation..."
                className="crm-saas-input border border-solid border-line-strong w-full py-2 pr-3 pl-9 text-[0.82rem] box-border bg-canvas/60"
              />
            </div>

            {/* Staff selection grid */}
            <div className="max-h-[180px] overflow-y-auto grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-2 p-1">
              {eligibleStaff.length === 0 ? (
                <div className="text-[0.8rem] text-muted p-2">
                  No matching team members found.
                </div>
              ) : (
                eligibleStaff.map(u => {
                  const isChecked = selectedUserIds.includes(u.user_id);
                  return (
                    <label
                      key={u.user_id}
                      className={`flex items-center gap-2.5 px-3 py-2 rounded-lg border border-solid cursor-pointer transition-all ${
                        isChecked
                          ? 'border-violet-500/60 bg-violet-500/10'
                          : 'border-line bg-canvas/60 hover:border-line-strong'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => handleToggleUserSelection(u.user_id)}
                        className="border-0 w-4 h-4 accent-violet-600 cursor-pointer shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-[0.82rem] font-semibold text-ink whitespace-nowrap overflow-hidden text-ellipsis">
                          {u.emp_name || 'Unnamed Employee'}
                        </div>
                        <div className="text-[0.72rem] text-muted whitespace-nowrap overflow-hidden text-ellipsis">
                          {u.email} {u.emp_department ? `• ${u.emp_department}` : ''}
                        </div>
                      </div>
                    </label>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div
          className={`shrink-0 flex items-center gap-3 px-7 py-4 border-0 border-t border-solid border-line bg-surface ${
            error ? 'justify-between' : 'justify-end'
          }`}
        >
          {error && (
            <div className="flex items-center gap-1.5 text-red-600 text-[0.82rem] font-semibold max-w-[65%]">
              <Info size={15} className="shrink-0" />
              <span>{error}</span>
            </div>
          )}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="crm-saas-btn-secondary border border-solid border-line-strong px-4.5 py-2 cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 text-[0.85rem]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => saveRole(true)}
              disabled={saving}
              className="px-4.5 py-2 rounded-xl border border-solid border-amber-500/40 bg-amber-500/12 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 font-bold text-[0.85rem] cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 flex items-center gap-1.5 transition-colors"
            >
              <Save size={15} />
              Save as Draft
            </button>
            <button
              type="submit"
              disabled={saving}
              className="crm-saas-btn-primary border-0 px-5.5 py-2 font-bold text-[0.85rem] cursor-pointer disabled:cursor-wait disabled:opacity-75 flex items-center gap-2 tabular-nums"
            >
              {saving ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  Saving Role...
                </>
              ) : selectedUserIds.length > 0 ? (
                <>
                  <CheckCircle2 size={16} />
                  {isEditingDraft ? `Publish & Assign to ${selectedUserIds.length} Staff` : `Save & Assign to ${selectedUserIds.length} Staff`}
                </>
              ) : (
                <>
                  <ShieldPlus size={16} />
                  {isEditingDraft ? 'Publish Role Template' : 'Save Role Template'}
                </>
              )}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
