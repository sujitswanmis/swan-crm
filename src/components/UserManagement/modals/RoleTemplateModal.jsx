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
  Info
} from 'lucide-react';
import { MODULES_CONFIG } from '@/config/modulesConfig';
import { ROLE_PRESETS } from '../utils/rolePresets';
import { INTEGRATION_PAGE_IDS } from '@/config/integrationsConfig';
import { officialAction, withOfficialAdminDefaults, getSubItemPermissions } from '@/utils/permissionUtils';
import { WHATSAPP_LOG_VIEW_IDS } from '@/config/whatsappMessageLogsConfig';
import {
  AllowedPlatformsBar,
  PlatformRowPills,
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

  // Form Submit Handler
  const handleSubmit = async (e) => {
    e.preventDefault();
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

    if (activeModuleKeys.length === 0) {
      setError('Enable View access for at least one module.');
      return;
    }

    // Check that sub-items are selected for modules that have them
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

    // Prepare clean permissions object
    const finalPermissions = {};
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
        assignedUserIds: selectedUserIds
      });
    } catch (saveErr) {
      setError(saveErr.message || 'Could not save role.');
    }
  };

  return (
    <div
      role="presentation"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1100,
        background: 'rgba(15, 23, 42, 0.7)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem'
      }}
    >
      <form
        onSubmit={handleSubmit}
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-role-title"
        style={{
          width: 'min(1280px, 98vw)',
          height: '92vh',
          maxHeight: '92vh',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          borderRadius: '16px',
          background: 'var(--bg-surface)',
          color: 'var(--text-primary)',
          border: '1px solid var(--border-light)',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.35)'
        }}
      >
        {/* Modal Header */}
        <div
          style={{
            flexShrink: 0,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '1.25rem 1.75rem',
            borderBottom: '1px solid var(--border-light)',
            background: 'var(--bg-surface)'
          }}
        >
          <div>
            <h3
              id="add-role-title"
              style={{
                margin: 0,
                fontSize: '1.25rem',
                fontWeight: 700,
                color: 'var(--text-primary)',
                display: 'flex',
                alignItems: 'center',
                gap: '0.6rem'
              }}
            >
              <ShieldPlus size={22} style={{ color: 'var(--accent-color, #2563eb)' }} />
              {isEdit ? `Edit Role Template: ${initialRole.name}` : 'Add Role & Permission Matrix'}
            </h3>
            <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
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
            style={{
              border: 0,
              background: 'transparent',
              color: 'var(--text-secondary)',
              cursor: 'pointer',
              padding: '0.4rem',
              borderRadius: '6px'
            }}
          >
            <X size={22} />
          </button>
        </div>

        {/* Scrollable Content */}
        <div
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            padding: '1.5rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '1.5rem',
            background: 'var(--bg-default)'
          }}
        >
          {error && (
            <div
              role="alert"
              style={{
                padding: '0.75rem 1rem',
                borderRadius: '8px',
                background: '#fef2f2',
                border: '1px solid #fecaca',
                color: '#dc2626',
                fontSize: '0.85rem',
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem'
              }}
            >
              <Info size={16} />
              {error}
            </div>
          )}

          {/* Section 1: Role Identity & Preset Selector */}
          <div
            style={{
              flexShrink: 0,
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-light)',
              borderRadius: '12px',
              padding: '1.25rem'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.5rem' }}>
              <div style={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <Shield size={18} style={{ color: '#0284c7' }} /> Role Identity & Template Preset
              </div>
              {/* Preset Selector Dropdown */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Sparkles size={16} style={{ color: '#d97706' }} />
                <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)' }}>Load Preset:</span>
                <select
                  value={selectedPresetKey}
                  onChange={(e) => handleApplyPreset(e.target.value)}
                  style={{
                    padding: '0.4rem 0.75rem',
                    borderRadius: '6px',
                    border: '1px solid var(--border-light)',
                    background: 'var(--bg-primary)',
                    color: 'var(--text-primary)',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    outline: 'none',
                    cursor: 'pointer'
                  }}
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

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1rem', alignItems: 'start' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                  <span>Role Name</span>
                  <span style={{ color: '#dc2626' }}>*</span>
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={60}
                  value={name}
                  onChange={e => setName(e.target.value)}
                  placeholder="e.g. Sales Coordinator / HR Executive"
                  style={{
                    padding: '0.65rem 0.85rem',
                    borderRadius: '8px',
                    border: '1px solid var(--border-light)',
                    background: 'var(--bg-primary)',
                    color: 'var(--text-primary)',
                    fontSize: '0.9rem',
                    outline: 'none',
                    height: '42px',
                    boxSizing: 'border-box'
                  }}
                />
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                  <span>Description</span>
                </label>
                <input
                  type="text"
                  maxLength={240}
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                  placeholder="Briefly describe responsibilities and privilege scope"
                  style={{
                    padding: '0.65rem 0.85rem',
                    borderRadius: '8px',
                    border: '1px solid var(--border-light)',
                    background: 'var(--bg-primary)',
                    color: 'var(--text-primary)',
                    fontSize: '0.9rem',
                    outline: 'none',
                    height: '42px',
                    boxSizing: 'border-box'
                  }}
                />
              </div>
            </div>
          </div>

          {/* Section 2: Global Operational Powers (11 Powers Grid) */}
          <div
            style={{
              flexShrink: 0,
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-light)',
              borderRadius: '12px',
              overflow: 'hidden'
            }}
          >
            <div
              style={{
                padding: '0.75rem 1.25rem',
                background: 'var(--bg-primary)',
                borderBottom: '1px solid var(--border-light)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '0.5rem'
              }}
            >
              <div style={{ fontWeight: 700, fontSize: '0.92rem', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                ⚡ Additional System & Operational Powers
              </div>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 500 }}>
                Global action overrides & privileges
              </span>
            </div>

            <div
              style={{
                padding: '1rem',
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(270px, 1fr))',
                gap: '0.85rem'
              }}
            >
              {OPERATIONAL_POWERS.map(power => {
                const isActivePower = power.defaultOn
                  ? permissions[power.key] !== false
                  : permissions[power.key] === true;
                return (
                  <label
                    key={power.key}
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '0.7rem',
                      padding: '0.7rem 0.85rem',
                      borderRadius: '8px',
                      border: '1px solid',
                      borderColor: isActivePower ? 'var(--accent-color, #2563eb)' : 'var(--border-light)',
                      background: isActivePower ? 'var(--nav-active-bg, #eff6ff)' : 'var(--bg-primary)',
                      cursor: 'pointer',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={isActivePower}
                      onChange={() => handleTogglePower(power.key)}
                      style={{
                        width: '1.1rem',
                        height: '1.1rem',
                        accentColor: 'var(--accent-color, #2563eb)',
                        marginTop: '0.15rem',
                        flexShrink: 0,
                        cursor: 'pointer'
                      }}
                    />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                        {power.label}
                      </div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '0.15rem', lineHeight: '1.3' }}>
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
          <div
            style={{
              flexShrink: 0,
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-light)',
              borderRadius: '12px',
              overflow: 'hidden'
            }}
          >
            {/* Toolbar */}
            <div
              style={{
                padding: '0.85rem 1.25rem',
                borderBottom: '1px solid var(--border-light)',
                background: 'var(--bg-primary)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '0.75rem'
              }}
            >
              <div style={{ flex: 1, minWidth: '220px', position: 'relative' }}>
                <Search
                  size={16}
                  style={{
                    position: 'absolute',
                    left: '0.75rem',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--text-secondary)'
                  }}
                />
                <input
                  type="text"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="Search page, sub-page, tab, or department..."
                  style={{
                    width: '100%',
                    padding: '0.5rem 0.75rem 0.5rem 2.25rem',
                    borderRadius: '6px',
                    border: '1px solid var(--border-light)',
                    background: 'var(--bg-surface)',
                    color: 'var(--text-primary)',
                    fontSize: '0.85rem',
                    outline: 'none'
                  }}
                />
              </div>

              {/* Quick Batch Actions */}
              <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={handleGrantAllView}
                  style={{
                    padding: '0.35rem 0.65rem',
                    fontSize: '0.75rem',
                    background: 'var(--bg-surface)',
                    border: '1px solid #bfdbfe',
                    borderRadius: '5px',
                    cursor: 'pointer',
                    color: '#0284c7',
                    fontWeight: 600
                  }}
                >
                  + Grant All VIEW
                </button>
                <button
                  type="button"
                  onClick={handleGrantFullAccess}
                  style={{
                    padding: '0.35rem 0.65rem',
                    fontSize: '0.75rem',
                    background: 'var(--bg-surface)',
                    border: '1px solid #bbf7d0',
                    borderRadius: '5px',
                    cursor: 'pointer',
                    color: '#16a34a',
                    fontWeight: 600
                  }}
                >
                  + Grant Full Access
                </button>
                <button
                  type="button"
                  onClick={handleSetReadOnly}
                  style={{
                    padding: '0.35rem 0.65rem',
                    fontSize: '0.75rem',
                    background: 'var(--bg-surface)',
                    border: '1px solid #fef08a',
                    borderRadius: '5px',
                    cursor: 'pointer',
                    color: '#d97706',
                    fontWeight: 600
                  }}
                >
                  Set Read-Only
                </button>
                <button
                  type="button"
                  onClick={handleClearAll}
                  style={{
                    padding: '0.35rem 0.65rem',
                    fontSize: '0.75rem',
                    background: 'var(--bg-surface)',
                    border: '1px solid #fecaca',
                    borderRadius: '5px',
                    cursor: 'pointer',
                    color: '#dc2626',
                    fontWeight: 600
                  }}
                >
                  Clear All
                </button>
              </div>
            </div>

            {/* Interactive Resizable Table */}
            <div style={{ overflow: 'auto', height: '360px', maxHeight: '420px', minHeight: '300px' }}>
              <table
                style={{
                  borderCollapse: 'separate',
                  borderSpacing: 0,
                  tableLayout: 'fixed',
                  width: '100%',
                  minWidth: `${tableWidth}px`,
                  fontSize: '0.82rem'
                }}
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
                        style={{
                          position: 'sticky',
                          top: 0,
                          zIndex: 3,
                          padding: '0.7rem 0.8rem',
                          paddingRight: '1.2rem',
                          textAlign: column.id === 'page' ? 'left' : 'center',
                          background: 'var(--bg-primary)',
                          borderBottom: '1px solid var(--border-light)',
                          borderRight: '1px solid var(--border-light)',
                          whiteSpace: 'nowrap',
                          fontWeight: 700,
                          color:
                            column.id === 'view' ? '#0284c7' :
                            column.id === 'add' ? '#16a34a' :
                            column.id === 'edit' ? '#d97706' :
                            column.id === 'delete' ? '#dc2626' :
                            column.id === 'platforms' ? '#7c3aed' : 'var(--text-primary)'
                        }}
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
                          style={{
                            position: 'absolute',
                            top: 0,
                            right: 0,
                            height: '100%',
                            width: '12px',
                            cursor: 'col-resize',
                            userSelect: 'none',
                            touchAction: 'none',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center'
                          }}
                        >
                          <span
                            style={{
                              height: '65%',
                              width: '3px',
                              borderRadius: '3px',
                              background:
                                resizingColumn === column.id || hoveredColumn === column.id
                                  ? 'var(--accent-color, #2563eb)'
                                  : 'var(--border-light)'
                            }}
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
                            style={{
                              padding: '0.6rem 1rem',
                              fontWeight: 700,
                              background: 'var(--bg-primary)',
                              borderBottom: '1px solid var(--border-light)',
                              color: 'var(--text-primary)'
                            }}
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
                                style={{
                                  background: mPerms.view ? 'var(--nav-active-bg, #eff6ff)' : 'var(--bg-surface)',
                                  transition: 'background-color 0.15s ease'
                                }}
                              >
                                {/* Module Name / Expand Toggle */}
                                <td
                                  style={{
                                    padding: '0.6rem 0.8rem',
                                    borderBottom: '1px solid var(--border-light)',
                                    overflowWrap: 'anywhere'
                                  }}
                                >
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                    {hasSubs ? (
                                      <button
                                        type="button"
                                        onClick={() => toggleExpanded(module.id, children)}
                                        aria-label={`${expanded ? 'Collapse' : 'Expand'} ${module.label} tabs`}
                                        aria-expanded={expanded}
                                        style={{
                                          border: 0,
                                          background: 'transparent',
                                          color: 'var(--text-secondary)',
                                          cursor: 'pointer',
                                          display: 'flex',
                                          padding: '0.15rem'
                                        }}
                                      >
                                        {expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                                      </button>
                                    ) : (
                                      <span style={{ width: '18px', flexShrink: 0 }} />
                                    )}

                                    <div style={{ minWidth: 0, display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                                      <span
                                        onClick={() => hasSubs && toggleExpanded(module.id, children)}
                                        style={{ fontWeight: mPerms.view ? 700 : 500, color: 'var(--text-primary)', cursor: hasSubs ? 'pointer' : 'default' }}
                                      >
                                        {module.label}
                                      </span>
                                      {hasSubs && (
                                        <span
                                          onClick={() => toggleExpanded(module.id, children)}
                                          style={{
                                            fontSize: '0.7rem',
                                            padding: '0.1rem 0.45rem',
                                            borderRadius: '10px',
                                            background: activeSubCount > 0 ? '#dbeafe' : 'var(--border-light)',
                                            color: activeSubCount > 0 ? '#1d4ed8' : 'var(--text-secondary)',
                                            fontWeight: 600,
                                            cursor: 'pointer'
                                          }}
                                        >
                                          {activeSubCount > 0
                                            ? `${activeSubCount}/${children.length} Tabs`
                                            : (groups.length ? `${pageCount} Pages` : `${children.length} Tabs`)}
                                        </span>
                                      )}
                                      {locked && (
                                        <span style={{ fontSize: '0.72rem', color: '#dc2626', display: 'flex', alignItems: 'center', gap: '0.2rem' }}>
                                          <LockKeyhole size={11} /> {module.roleRestrictionLabel || 'Master Admin only'}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </td>

                                {/* VIEW Checkbox */}
                                <td style={{ textAlign: 'center', borderBottom: '1px solid var(--border-light)' }}>
                                  <input
                                    type="checkbox"
                                    ref={el => { if (el) el.indeterminate = isPartialSubs; }}
                                    checked={mPerms.view}
                                    disabled={locked}
                                    onChange={() => handleToggleModulePerm(module, 'view')}
                                    style={{ width: '1.1rem', height: '1.1rem', accentColor: '#0284c7', cursor: locked ? 'not-allowed' : 'pointer' }}
                                  />
                                </td>

                                {/* ADD Checkbox */}
                                <td style={{ textAlign: 'center', borderBottom: '1px solid var(--border-light)' }}>
                                  {module.viewOnly || locked ? (
                                    <span style={{ color: 'var(--text-secondary)', opacity: 0.5 }}>—</span>
                                  ) : (
                                    <input
                                      type="checkbox"
                                      checked={mPerms.add}
                                      disabled={locked}
                                      onChange={() => handleToggleModulePerm(module, 'add')}
                                      style={{ width: '1.1rem', height: '1.1rem', accentColor: '#16a34a', cursor: locked ? 'not-allowed' : 'pointer' }}
                                    />
                                  )}
                                </td>

                                {/* EDIT Checkbox */}
                                <td style={{ textAlign: 'center', borderBottom: '1px solid var(--border-light)' }}>
                                  {module.viewOnly || locked ? (
                                    <span style={{ color: 'var(--text-secondary)', opacity: 0.5 }}>—</span>
                                  ) : (
                                    <input
                                      type="checkbox"
                                      checked={mPerms.edit}
                                      disabled={locked}
                                      onChange={() => handleToggleModulePerm(module, 'edit')}
                                      style={{ width: '1.1rem', height: '1.1rem', accentColor: '#d97706', cursor: locked ? 'not-allowed' : 'pointer' }}
                                    />
                                  )}
                                </td>

                                {/* DELETE Checkbox */}
                                <td style={{ textAlign: 'center', borderBottom: '1px solid var(--border-light)' }}>
                                  {module.viewOnly || locked ? (
                                    <span style={{ color: 'var(--text-secondary)', opacity: 0.5 }}>—</span>
                                  ) : (
                                    <input
                                      type="checkbox"
                                      checked={mPerms.delete}
                                      disabled={locked}
                                      onChange={() => handleToggleModulePerm(module, 'delete')}
                                      style={{ width: '1.1rem', height: '1.1rem', accentColor: '#dc2626', cursor: locked ? 'not-allowed' : 'pointer' }}
                                    />
                                  )}
                                </td>

                                {/* PLATFORMS (Web / Win / And / iOS) */}
                                <td style={{ textAlign: 'center', padding: '0.4rem 0.5rem', borderBottom: '1px solid var(--border-light)' }}>
                                  <PlatformRowPills
                                    platforms={mAccess.platforms}
                                    disabled={locked || !mPerms.view}
                                    onToggle={(pKey) => handleToggleModulePlatform(module, pKey)}
                                  />
                                </td>
                              </tr>

                              {/* Special Override Row for Leads / Recruiter */}
                              {isSpecialManager && mPerms.view && (
                                <tr style={{ background: 'var(--bg-surface)' }}>
                                  <td colSpan={COLUMN_COUNT} style={{ padding: '0.4rem 1rem 0.4rem 2.5rem', borderBottom: '1px dashed var(--border-light)' }}>
                                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', color: '#0369a1', fontWeight: 600, fontSize: '0.8rem' }}>
                                      <input
                                        type="checkbox"
                                        checked={!!mAccess.is_manager}
                                        onChange={() => handleToggleManagerLevel(module.id)}
                                        style={{ accentColor: '#0369a1' }}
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
                                  <tr style={{ background: 'var(--bg-primary)' }}>
                                    <td colSpan={COLUMN_COUNT} style={{ padding: '0.4rem 1rem 0.4rem 2.5rem', borderBottom: '1px solid var(--border-light)' }}>
                                      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', fontSize: '0.73rem', flexWrap: 'wrap' }}>
                                        <span style={{ fontWeight: 600, color: 'var(--text-secondary)' }}>Quick Tab Toggles:</span>
                                        <button
                                          type="button"
                                          onClick={() => handleSelectAllSubItems(module, 'view', true)}
                                          style={{ padding: '0.15rem 0.45rem', borderRadius: '4px', border: '1px solid #bfdbfe', background: '#eff6ff', color: '#1d4ed8', cursor: 'pointer' }}
                                        >
                                          All View ON
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleSelectAllSubItems(module, 'view', false)}
                                          style={{ padding: '0.15rem 0.45rem', borderRadius: '4px', border: '1px solid #fecdd3', background: '#fff1f2', color: '#be123c', cursor: 'pointer' }}
                                        >
                                          All View OFF
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleSelectAllSubItems(module, 'edit', true)}
                                          style={{ padding: '0.15rem 0.45rem', borderRadius: '4px', border: '1px solid #fef08a', background: '#fefce8', color: '#a16207', cursor: 'pointer' }}
                                        >
                                          All Edit ON
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleSelectAllSubItems(module, 'delete', true)}
                                          style={{ padding: '0.15rem 0.45rem', borderRadius: '4px', border: '1px solid #fecaca', background: '#fef2f2', color: '#b91c1c', cursor: 'pointer' }}
                                        >
                                          All Delete ON
                                        </button>
                                        <span style={{ color: 'var(--border-light)' }}>|</span>
                                        <button
                                          type="button"
                                          onClick={() => handleBatchSubItemsPlatform(module, 'all')}
                                          style={{ padding: '0.15rem 0.45rem', borderRadius: '4px', border: '1px solid #ddd6fe', background: '#f5f3ff', color: '#6d28d9', cursor: 'pointer' }}
                                        >
                                          All Platforms
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleBatchSubItemsPlatform(module, 'desktop')}
                                          style={{ padding: '0.15rem 0.45rem', borderRadius: '4px', border: '1px solid #bfdbfe', background: '#eff6ff', color: '#1d4ed8', cursor: 'pointer' }}
                                        >
                                          Desktop Only (Web+Win)
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleBatchSubItemsPlatform(module, 'mobile')}
                                          style={{ padding: '0.15rem 0.45rem', borderRadius: '4px', border: '1px solid #bbf7d0', background: '#f0fdf4', color: '#15803d', cursor: 'pointer' }}
                                        >
                                          Mobile Only (And+iOS)
                                        </button>
                                      </div>
                                    </td>
                                  </tr>

                                  {children.map(sub => {
                                    if (isThemeConfig(module.id, sub.id)) {
                                      return (
                                        <tr key={sub.id} style={{ background: 'var(--bg-primary)' }}>
                                          <td style={{ padding: '0.45rem 0.8rem 0.45rem 2.8rem', borderBottom: '1px solid var(--border-light)' }}>
                                            ↳ {sub.label}
                                          </td>
                                          <td style={{ textAlign: 'center', borderBottom: '1px solid var(--border-light)' }}>
                                            <input type="checkbox" checked={false} disabled aria-label="Theme Config view access is admin only" />
                                          </td>
                                          <td colSpan={COLUMN_COUNT - 2} style={{ padding: '0.45rem 0.8rem', borderBottom: '1px solid var(--border-light)', color: 'var(--text-secondary)' }}>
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
                                        <tr style={{ background: 'var(--nav-hover-bg, rgba(37, 99, 235, 0.05))' }}>
                                          <td
                                            style={{
                                              padding: '0.65rem 0.8rem 0.65rem 2.8rem',
                                              fontWeight: 700,
                                              fontSize: '0.86rem',
                                              color: 'var(--text-primary)',
                                              borderBottom: '1px solid var(--border-light)',
                                              borderTop: '1px solid var(--border-light)'
                                            }}
                                          >
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                                              <span>{group.label}</span>
                                              <span
                                                style={{
                                                  fontSize: '0.72rem',
                                                  fontWeight: 600,
                                                  padding: '0.1rem 0.45rem',
                                                  borderRadius: '8px',
                                                  background: groupActiveCount > 0 ? '#dbeafe' : 'var(--bg-surface)',
                                                  border: '1px solid var(--border-light)',
                                                  color: groupActiveCount > 0 ? '#1d4ed8' : 'var(--text-secondary)'
                                                }}
                                              >
                                                {groupActiveCount > 0
                                                  ? `${groupActiveCount}/${group.subItems.length} Tabs`
                                                  : `${group.subItems.length} ${group.subItems.length === 1 ? 'Tab' : 'Tabs'}`}
                                              </span>
                                            </div>
                                          </td>
                                          <td style={{ textAlign: 'center', borderBottom: '1px solid var(--border-light)', borderTop: '1px solid var(--border-light)' }}>
                                            <input
                                              type="checkbox"
                                              ref={el => { if (el) el.indeterminate = groupSomeChecked; }}
                                              checked={groupAllChecked}
                                              disabled={locked}
                                              title={`Toggle all tabs in ${group.label}`}
                                              onChange={() => handleToggleGroupSubItems(module, group)}
                                              style={{ width: '1rem', height: '1rem', accentColor: '#0284c7', cursor: locked ? 'not-allowed' : 'pointer' }}
                                            />
                                          </td>
                                          <td
                                            colSpan={COLUMN_COUNT - 2}
                                            style={{
                                              borderBottom: '1px solid var(--border-light)',
                                              borderTop: '1px solid var(--border-light)'
                                            }}
                                          />
                                        </tr>
                                      )}
                                      <tr
                                        style={{
                                          background: subPerms.view ? 'var(--bg-surface)' : 'var(--bg-primary)'
                                        }}
                                      >
                                        <td
                                          style={{
                                            padding: group ? '0.45rem 0.8rem 0.45rem 4rem' : '0.45rem 0.8rem 0.45rem 2.8rem',
                                            borderBottom: '1px solid var(--border-light)',
                                            color: subPerms.view ? 'var(--text-primary)' : 'var(--text-secondary)'
                                          }}
                                        >
                                          ↳ {group ? sub.tabLabel : sub.label}
                                        </td>
                                        <td style={{ textAlign: 'center', borderBottom: '1px solid var(--border-light)' }}>
                                          <input
                                            type="checkbox"
                                            checked={subPerms.view}
                                            disabled={locked}
                                            onChange={() => handleToggleSubItemPerm(module, sub.id, 'view')}
                                            style={{ width: '1rem', height: '1rem', accentColor: '#0284c7', cursor: locked ? 'not-allowed' : 'pointer' }}
                                          />
                                        </td>
                                        <td style={{ textAlign: 'center', borderBottom: '1px solid var(--border-light)' }}>
                                          {isSubViewOnly || (action && action !== 'add') ? (
                                            <span style={{ color: 'var(--text-secondary)', opacity: 0.5 }}>—</span>
                                          ) : (
                                            <input
                                              type="checkbox"
                                              checked={subPerms.add}
                                              disabled={locked}
                                              onChange={() => handleToggleSubItemPerm(module, sub.id, 'add')}
                                              style={{ width: '1rem', height: '1rem', accentColor: '#16a34a', cursor: locked ? 'not-allowed' : 'pointer' }}
                                            />
                                          )}
                                        </td>
                                        <td style={{ textAlign: 'center', borderBottom: '1px solid var(--border-light)' }}>
                                          {isSubViewOnly || (action && action !== 'edit') ? (
                                            <span style={{ color: 'var(--text-secondary)', opacity: 0.5 }}>—</span>
                                          ) : (
                                            <input
                                              type="checkbox"
                                              checked={subPerms.edit}
                                              disabled={locked}
                                              onChange={() => handleToggleSubItemPerm(module, sub.id, 'edit')}
                                              style={{ width: '1rem', height: '1rem', accentColor: '#d97706', cursor: locked ? 'not-allowed' : 'pointer' }}
                                            />
                                          )}
                                        </td>
                                        <td style={{ textAlign: 'center', borderBottom: '1px solid var(--border-light)' }}>
                                          {isSubViewOnly || (action && action !== 'delete') ? (
                                            <span style={{ color: 'var(--text-secondary)', opacity: 0.5 }}>—</span>
                                          ) : (
                                            <input
                                              type="checkbox"
                                              checked={subPerms.delete}
                                              disabled={locked}
                                              onChange={() => handleToggleSubItemPerm(module, sub.id, 'delete')}
                                              style={{ width: '1rem', height: '1rem', accentColor: '#dc2626', cursor: locked ? 'not-allowed' : 'pointer' }}
                                            />
                                          )}
                                        </td>
                                        <td style={{ textAlign: 'center', padding: '0.35rem 0.5rem', borderBottom: '1px solid var(--border-light)' }}>
                                          <PlatformRowPills
                                            platforms={subRawPlatforms}
                                            parentPlatforms={mAccess.platforms}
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
          <div
            style={{
              flexShrink: 0,
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-light)',
              borderRadius: '12px',
              padding: '1.25rem'
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: '0.85rem',
                flexWrap: 'wrap',
                gap: '0.5rem'
              }}
            >
              <div>
                <div style={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <Users size={18} style={{ color: '#7c3aed' }} /> Assign Role to Staff Members (Optional / Role-wise)
                </div>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>
                  Select workplace team members to immediately apply this role and permissions upon creation
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--accent-color, #2563eb)' }}>
                  {selectedUserIds.length} member(s) selected
                </span>
                <button
                  type="button"
                  onClick={handleSelectAllStaff}
                  style={{
                    padding: '0.25rem 0.55rem',
                    fontSize: '0.72rem',
                    borderRadius: '4px',
                    border: '1px solid var(--border-light)',
                    background: 'var(--bg-primary)',
                    cursor: 'pointer'
                  }}
                >
                  Select All
                </button>
                <button
                  type="button"
                  onClick={handleDeselectAllStaff}
                  style={{
                    padding: '0.25rem 0.55rem',
                    fontSize: '0.72rem',
                    borderRadius: '4px',
                    border: '1px solid var(--border-light)',
                    background: 'var(--bg-primary)',
                    cursor: 'pointer'
                  }}
                >
                  Deselect All
                </button>
              </div>
            </div>

            {/* Staff Search input */}
            <div style={{ marginBottom: '0.85rem', position: 'relative' }}>
              <Search
                size={15}
                style={{
                  position: 'absolute',
                  left: '0.75rem',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--text-secondary)'
                }}
              />
              <input
                type="text"
                value={userSearch}
                onChange={e => setUserSearch(e.target.value)}
                placeholder="Search staff by name, email, department, or designation..."
                style={{
                  width: '100%',
                  padding: '0.45rem 0.75rem 0.45rem 2.2rem',
                  borderRadius: '6px',
                  border: '1px solid var(--border-light)',
                  background: 'var(--bg-primary)',
                  color: 'var(--text-primary)',
                  fontSize: '0.82rem',
                  outline: 'none'
                }}
              />
            </div>

            {/* Staff selection grid */}
            <div
              style={{
                maxHeight: '180px',
                overflowY: 'auto',
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
                gap: '0.5rem',
                padding: '0.25rem'
              }}
            >
              {eligibleStaff.length === 0 ? (
                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', padding: '0.5rem' }}>
                  No matching team members found.
                </div>
              ) : (
                eligibleStaff.map(u => {
                  const isChecked = selectedUserIds.includes(u.user_id);
                  return (
                    <label
                      key={u.user_id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.6rem',
                        padding: '0.5rem 0.75rem',
                        borderRadius: '6px',
                        border: '1px solid',
                        borderColor: isChecked ? '#7c3aed' : 'var(--border-light)',
                        background: isChecked ? '#f5f3ff' : 'var(--bg-primary)',
                        cursor: 'pointer',
                        transition: 'all 0.1s ease'
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => handleToggleUserSelection(u.user_id)}
                        style={{
                          width: '1rem',
                          height: '1rem',
                          accentColor: '#7c3aed',
                          cursor: 'pointer'
                        }}
                      />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {u.emp_name || 'Unnamed Employee'}
                        </div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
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
          style={{
            flexShrink: 0,
            display: 'flex',
            justifyContent: error ? 'space-between' : 'flex-end',
            alignItems: 'center',
            gap: '0.75rem',
            padding: '1rem 1.75rem',
            borderTop: '1px solid var(--border-light)',
            background: 'var(--bg-surface)'
          }}
        >
          {error && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', color: '#dc2626', fontSize: '0.82rem', fontWeight: 600, maxWidth: '65%' }}>
              <Info size={15} style={{ flexShrink: 0 }} />
              <span>{error}</span>
            </div>
          )}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
            style={{
              padding: '0.55rem 1.1rem',
              borderRadius: '8px',
              border: '1px solid var(--border-light)',
              background: 'transparent',
              color: 'var(--text-primary)',
              cursor: 'pointer',
              fontWeight: 600,
              fontSize: '0.85rem'
            }}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            style={{
              padding: '0.55rem 1.4rem',
              borderRadius: '8px',
              border: 0,
              background: 'var(--primary-color, #2563eb)',
              color: '#ffffff',
              fontWeight: 700,
              fontSize: '0.85rem',
              cursor: saving ? 'wait' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              boxShadow: '0 4px 12px rgba(37, 99, 235, 0.25)'
            }}
          >
            {saving ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                Saving Role...
              </>
            ) : selectedUserIds.length > 0 ? (
              <>
                <CheckCircle2 size={16} />
                Save & Assign to {selectedUserIds.length} Staff
              </>
            ) : (
              <>
                <ShieldPlus size={16} />
                Save Role Template
              </>
            )}
          </button>
          </div>
        </div>
      </form>
    </div>
  );
}
