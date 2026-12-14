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
import { INTEGRATION_PAGE_IDS } from '@/config/integrationsConfig';
import { officialAction, withOfficialAdminDefaults, getSubItemPermissions, enforcePolicyPlatformSafety } from '@/utils/permissionUtils';
import { TAB_TO_ALLOWED_PROCESSES } from '@/utils/saasEntitlements';
import { WHATSAPP_LOG_VIEW_IDS } from '@/config/whatsappMessageLogsConfig';
import {
  AllowedPlatformsBar,
  PlatformRowPills,
  togglePlatformKeyInMap,
  cleanPlatformsForSave
} from '../components/PlatformAccessPills';

const OPERATIONAL_POWERS = [
  { key: 'can_manage_integrations', label: '🔌 Manage Integrations & API Credentials', desc: 'Allows managing API keys, external connections and Meta lead sync within authorized tenant and branch scope' },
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
      if (m.id === 'config_master') {
        return Boolean(isMasterAdmin);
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
      const matchSubs = (module.subItems || []).some(s => (s.label || '').toLowerCase().includes(query) || (s.tabLabel || '').toLowerCase().includes(query));
      const matchGroups = (module.subItemGroups || []).some(g => (g.label || '').toLowerCase().includes(query));
      return matchLabel || matchCat || matchSubs || matchGroups;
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

  const getModulePerms = (moduleId) => getModulePermsFrom(accessForm, moduleId);
  const getSubItemPerms = (moduleId, subId) => getSubItemPermsFrom(accessForm, moduleId, subId);

  // Toggle Handlers
  const handleToggleModulePerm = (module, perm) => {
    if (module.roleAssignable === false || module.masterAdminOnly === true) return;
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
          delete updated.role_template_id;
          delete updated.role_template_name;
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
        delete updated.role_template_id;
        delete updated.role_template_name;
        return { ...prev, [module.id]: updated };
      }
    });
  };

  const handleToggleSubItemPerm = (module, subId, perm) => {
    if (isThemeConfig(module.id, subId)) return;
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

      delete updatedMod.role_template_id;
      delete updatedMod.role_template_name;
      return { ...prev, [module.id]: updatedMod };
    });
  };

  const handleSelectAllSubItems = (module, perm, value) => {
    if (module.roleAssignable === false || module.masterAdminOnly === true) return;
    setAccessForm(prev => {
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
      delete updatedMod.role_template_id;
      delete updatedMod.role_template_name;
      return { ...prev, [module.id]: updatedMod };
    });
  };

  const handleToggleGroupSubItems = (module, group) => {
    if (module.roleAssignable === false || module.masterAdminOnly === true) return;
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
        const nextState = { ...prev };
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
      delete updatedMod.role_template_id;
      delete updatedMod.role_template_name;
      return { ...prev, [module.id]: updatedMod };
    });
  };

  const handleToggleManagerLevel = (moduleId) => {
    setAccessForm(prev => {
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

  const userTrackingPolicy = user?.tracking_policy || user?.module_access?.tracking_policy || accessForm?.tracking_policy || 'PUNCH_ONLY';
  const isLiveTrackingUser = userTrackingPolicy === 'LIVE_TRACKING';

  // Layer 1: Allowed Login Platforms (User Global)
  const handleToggleAllowedPlatform = (platformKey) => {
    if (isLiveTrackingUser && (platformKey === 'android' || platformKey === 'ios')) {
      setError('Live Tracking Policy active: Mobile platform access (Android/iOS) is required and cannot be disabled.');
      return;
    }
    setError('');
    setAccessForm(prev => {
      const nextMap = togglePlatformKeyInMap(prev.allowed_platforms, platformKey);
      const next = { ...prev };
      if (nextMap) next.allowed_platforms = nextMap;
      else delete next.allowed_platforms;
      return next;
    });
  };

  const handleAllowAllPlatforms = () => {
    setError('');
    setAccessForm(prev => {
      const next = { ...prev };
      delete next.allowed_platforms;
      return next;
    });
  };

  // Layer 2: Module & Sub-Item Row Platforms
  const handleToggleModulePlatform = (module, platformKey) => {
    if (module.roleAssignable === false || module.masterAdminOnly === true) return;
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
      return { ...prev, [module.id]: updated };
    });
  };

  const handleToggleSubItemPlatform = (moduleId, subId, platformKey) => {
    if (isThemeConfig(moduleId, subId)) return;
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
    setAccessForm(prev => {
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
    const customRole = customRoles.find(r => `custom:${r.id}` === presetKey);
    const selectedRole = preset || customRole;
    if (!selectedRole) return;

    if (window.confirm(`Apply "${selectedRole.name}" preset permissions to this user? This will update current selections.`)) {
      setAccessForm(prev => {
        const next = { ...prev };
        // Clean out module keys and global powers, keep profile metadata
        MODULES_CONFIG.forEach(mod => { delete next[mod.id]; });
        OPERATIONAL_POWERS.forEach(p => { delete next[p.key]; });
        delete next.can_import_export;
        delete next.role_template_id;
        delete next.role_template_name;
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
          ...(customRole ? { role_template_id: customRole.id, role_template_name: customRole.name } : {})
        };
      });
    }
  };

  // Quick Batch Actions
  const handleGrantAllView = () => {
    setAccessForm(prev => {
      const updated = { ...prev };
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
    setAccessForm(prev => {
      const updated = { ...prev };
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
    setAccessForm(prev => {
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
      updated.home = { view: true, read: true, add: false, write: false, edit: false, delete: false };
      return updated;
    });
  };

  const handleClearAll = () => {
    if (window.confirm('Clear all assigned permissions for this user?')) {
      setAccessForm(prev => {
        const next = { ...prev };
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

    const safeForm = enforcePolicyPlatformSafety(updatedForm, userTrackingPolicy);

    try {
      await onSave(user.user_id, safeForm);
    } catch (saveErr) {
      setError(saveErr.message || 'Could not save permissions.');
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
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="permission-matrix-title"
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
        {/* Header */}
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
              id="permission-matrix-title"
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
              <Shield size={22} style={{ color: '#7c3aed' }} />
              Manage Access: {user.emp_name || user.email}
            </h3>
            <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
              {user.email} • {user.emp_department || 'No Department'} ({user.emp_designation || user.role})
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

          {/* Section 1: Additional System & Operational Powers (11 Powers Grid) */}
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
                  ? accessForm[power.key] !== false
                  : accessForm[power.key] === true;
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
                      borderColor: isActivePower ? '#7c3aed' : 'var(--border-light)',
                      background: isActivePower ? '#f5f3ff' : 'var(--bg-primary)',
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
                        accentColor: '#7c3aed',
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

          {isLiveTrackingUser && (
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              padding: '0.45rem 0.8rem',
              borderRadius: '8px',
              background: '#f0fdf4',
              border: '1px solid #bbf7d0',
              fontSize: '0.78rem',
              color: '#166534',
              fontWeight: 600
            }}>
              <span>🚗 Live Tracking Policy Active:</span>
              <span style={{ fontWeight: 400, color: '#15803d' }}>
                Android & iOS mobile platform access is auto-protected and required for continuous field tracking.
              </span>
            </div>
          )}

          {/* Layer 1: Allowed Login Platforms (Web / Windows / Android / iOS) */}
          <AllowedPlatformsBar
            allowedPlatforms={accessForm.allowed_platforms}
            onTogglePlatform={handleToggleAllowedPlatform}
            onAllowAll={handleAllowAllPlatforms}
          />

          {/* Section 2: Granular Module Access Matrix */}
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
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', flex: 1, minWidth: '240px' }}>
                {/* Search Bar */}
                <div style={{ position: 'relative', flex: 1, minWidth: '200px' }}>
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
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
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

                {/* Preset Dropdown */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <Sparkles size={15} style={{ color: '#d97706' }} />
                  <select
                    defaultValue=""
                    onChange={(e) => {
                      if (e.target.value) {
                        handleApplyPreset(e.target.value);
                        e.target.value = '';
                      }
                    }}
                    style={{
                      padding: '0.4rem 0.65rem',
                      borderRadius: '6px',
                      border: '1px solid var(--border-light)',
                      background: 'var(--bg-surface)',
                      color: 'var(--text-primary)',
                      fontSize: '0.8rem',
                      fontWeight: 600,
                      cursor: 'pointer'
                    }}
                  >
                    <option value="">— Apply Role Preset —</option>
                    {availablePresets.map(preset => (
                      <option key={preset.key} value={preset.key}>
                        {preset.name}
                      </option>
                    ))}
                    {customRoles.map(role => (
                      <option key={role.id} value={`custom:${role.id}`}>
                        {role.name} (Custom)
                      </option>
                    ))}
                  </select>
                </div>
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
            <div style={{ overflow: 'auto', maxHeight: 'min(620px, 62vh)', minHeight: '340px' }}>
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
                          // Real functional sub-items only
                          const children = module.subItems || [];
                          const groups = module.subItemGroups || [];
                          const pageCount = children.filter(child => !child.pageId).length + groups.length;
                          const hasSubs = children.length > 0;
                          const expanded = isExpanded(module.id, children);
                          const isSpecialManager = module.id === 'leads' || module.id === 'recruiter';
                          const mAccess = accessForm[module.id] || {};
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
                                      {(() => {
                                        if (module.id === 'channel_ops') return null;
                                        const seatInfo = getRowSeatUsage(module.id);
                                        if (!seatInfo) return null;
                                        return (
                                          <span
                                            title={`${seatInfo.used} of ${seatInfo.licensed} module seats currently in use`}
                                            style={{
                                              fontSize: '0.67rem',
                                              fontWeight: 700,
                                              padding: '0.08rem 0.4rem',
                                              borderRadius: '9999px',
                                              background: seatInfo.isOver ? '#fee2e2' : seatInfo.isFull ? '#ffedd5' : seatInfo.isWarn ? '#fef3c7' : '#eff6ff',
                                              color: seatInfo.isOver ? '#b91c1c' : seatInfo.isFull ? '#c2410c' : seatInfo.isWarn ? '#b45309' : '#1d4ed8',
                                              border: `1px solid ${seatInfo.isOver ? '#fecaca' : seatInfo.isFull ? '#fed7aa' : seatInfo.isWarn ? '#fde68a' : '#bfdbfe'}`
                                            }}
                                          >
                                            {seatInfo.used}/{seatInfo.licensed}u{seatInfo.isOver ? ' OVER' : seatInfo.isFull ? ' FULL' : ''}
                                          </span>
                                        );
                                      })()}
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
                                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                                            <span>↳ {group ? sub.tabLabel : sub.label}</span>
                                            {(() => {
                                              if (module.id !== 'channel_ops') return null;
                                              const subSeat = getRowSeatUsage(module.id, sub.id);
                                              if (!subSeat) return null;
                                              return (
                                                <span
                                                  title={`${subSeat.used} of ${subSeat.licensed} seats used`}
                                                  style={{
                                                    fontSize: '0.64rem',
                                                    fontWeight: 700,
                                                    padding: '0.05rem 0.35rem',
                                                    borderRadius: '9999px',
                                                    background: subSeat.isOver ? '#fee2e2' : subSeat.isFull ? '#ffedd5' : subSeat.isWarn ? '#fef3c7' : '#eff6ff',
                                                    color: subSeat.isOver ? '#b91c1c' : subSeat.isFull ? '#c2410c' : subSeat.isWarn ? '#b45309' : '#1d4ed8'
                                                  }}
                                                >
                                                  {subSeat.used}/{subSeat.licensed}u{subSeat.isOver ? ' OVER' : subSeat.isFull ? ' FULL' : ''}
                                                </span>
                                              );
                                            })()}
                                          </div>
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
        </div>

        {/* Footer */}
        <div
          style={{
            flexShrink: 0,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '1rem 1.75rem',
            borderTop: '1px solid var(--border-light)',
            background: 'var(--bg-surface)'
          }}
        >
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            style={{
              padding: '0.55rem 1.25rem',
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
            type="button"
            disabled={saving}
            onClick={handleSave}
            style={{
              padding: '0.55rem 1.6rem',
              borderRadius: '8px',
              border: 'none',
              background: '#7c3aed',
              color: '#ffffff',
              cursor: saving ? 'wait' : 'pointer',
              fontWeight: 600,
              fontSize: '0.85rem',
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              boxShadow: '0 4px 12px rgba(124, 58, 237, 0.25)'
            }}
          >
            {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
            Save Permissions Matrix
          </button>
        </div>
      </div>
    </div>
  );
}
