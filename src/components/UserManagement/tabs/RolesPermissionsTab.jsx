'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { Shield, CheckCircle2, Search, Plus, Loader2, Edit3, Trash2, X, Users, Lock, Sparkles, KeyRound } from 'lucide-react';
import { ROLE_PRESETS } from '../utils/rolePresets';
import { isMasterAdmin as checkIsMasterAdmin } from '../utils/userManagementUtils';
import { MODULES_CONFIG } from '@/config/modulesConfig';

export default function RolesPermissionsTab({
  users = [],
  onManagePermissions = () => {},
  onAssignRoleToUser = () => {},
  onAddRole = () => {},
  onEditRole = () => {},
  onDeleteRole = () => {},
  customRoles = [],
  canManageRoles = false,
  rolesLoading = false,
  rolesError = '',
  assigningRoleUserId = null,
  isMasterAdmin = false,
  activeRoleKey = null,
  onSelectRoleKey = () => {},
  saveBanner = null,
  onDismissBanner = () => {}
}) {
  const visiblePresets = useMemo(() => {
    return isMasterAdmin 
      ? ROLE_PRESETS 
      : ROLE_PRESETS.filter(p => p.key !== 'master_admin');
  }, [isMasterAdmin]);

  const defaultPresetKey = isMasterAdmin ? 'master_admin' : 'admin';
  const [selectedPresetKey, setSelectedPresetKey] = useState(activeRoleKey || defaultPresetKey);
  const [roleSearchQuery, setRoleSearchQuery] = useState('');
  const [searchUserQuery, setSearchUserQuery] = useState('');
  const [activeRightTab, setActiveRightTab] = useState('capabilities');

  // Sync selected role when parent signals a new active role (e.g. newly created role)
  useEffect(() => {
    if (activeRoleKey) {
      setSelectedPresetKey(activeRoleKey);
    }
  }, [activeRoleKey]);

  useEffect(() => {
    if (!isMasterAdmin && selectedPresetKey === 'master_admin') {
      setSelectedPresetKey('admin');
    }
  }, [isMasterAdmin, selectedPresetKey]);

  const roleProfiles = useMemo(() => {
    const customRoleByName = new Map();
    customRoles.forEach(r => {
      if (r?.name) customRoleByName.set(r.name.trim().toLowerCase(), r);
    });

    // 1. Process visiblePresets: if a custom role matches its name, override it with custom data (except protected Admin/Master Admin)
    const processedPresets = visiblePresets.map(preset => {
      if (preset.key === 'admin' || preset.key === 'master_admin') {
        return {
          ...preset,
          originalKey: preset.key,
          custom: false,
          isOverride: false,
          isSystemProtected: true
        };
      }
      const match = customRoleByName.get(preset.name.trim().toLowerCase());
      if (match) {
        return {
          ...preset,
          originalKey: preset.key,
          key: `custom:${match.id}`,
          id: match.id,
          name: match.name,
          description: match.description || preset.description,
          presetData: match.permissions || preset.presetData || {},
          custom: true,
          isOverride: true,
          isDraft: Boolean(match.permissions?.is_draft === true),
          isSystemProtected: false
        };
      }
      return {
        ...preset,
        originalKey: preset.key,
        custom: false,
        isOverride: false,
        isSystemProtected: false
      };
    });

    // 2. Add remaining custom roles that don't match any default preset name
    const presetNames = new Set(visiblePresets.map(p => p.name.trim().toLowerCase()));
    const additionalCustom = customRoles
      .filter(r => r?.name && !presetNames.has(r.name.trim().toLowerCase()))
      .map(role => ({
        key: `custom:${role.id}`,
        id: role.id,
        name: role.name,
        description: role.description || 'Custom permission template',
        presetData: role.permissions || {},
        color: '#4f46e5',
        badgeBg: '#eef2ff',
        badgeBorder: '#c7d2fe',
        custom: true,
        isOverride: false,
        isDraft: Boolean(role.permissions?.is_draft === true)
      }));

    return [...processedPresets, ...additionalCustom];
  }, [visiblePresets, customRoles]);

  // Active Preset definition
  const currentPreset = useMemo(() => {
    return roleProfiles.find(p => p.key === selectedPresetKey) || roleProfiles[0] || visiblePresets[0] || ROLE_PRESETS[0];
  }, [roleProfiles, selectedPresetKey, visiblePresets]);

  // Compute users per role
  const roleStats = useMemo(() => {
    const stats = {};
    roleProfiles.forEach(p => {
      stats[p.key] = 0;
    });

    (users || []).forEach(u => {
      if (u.role === 'customer') return;

      // 1. Direct role template id match
      if (u.module_access?.role_template_id) {
        const customKey = `custom:${u.module_access.role_template_id}`;
        if (Object.hasOwn(stats, customKey)) {
          stats[customKey] += 1;
          return;
        }
      }

      if (checkIsMasterAdmin(u)) {
        if (isMasterAdmin && Object.hasOwn(stats, 'master_admin')) {
          stats.master_admin = (stats.master_admin || 0) + 1;
        }
        return;
      }

      // 2. Preset key match (check if overridden or original)
      if (u.module_access?.role_preset_key) {
        const matchedProfile = roleProfiles.find(p => p.originalKey === u.module_access.role_preset_key || p.key === u.module_access.role_preset_key);
        if (matchedProfile && Object.hasOwn(stats, matchedProfile.key)) {
          stats[matchedProfile.key] += 1;
          return;
        }
      }

      // 3. Role string match (telecaller, admin, etc.)
      const r = (u.role || '').toLowerCase().trim();
      const matchedByRole = roleProfiles.find(p => (p.originalKey || p.key || '').toLowerCase() === r || (p.name || '').toLowerCase() === r);
      if (matchedByRole && Object.hasOwn(stats, matchedByRole.key)) {
        stats[matchedByRole.key] += 1;
        return;
      }

      // Fallback
      const defaultProfile = roleProfiles.find(p => p.originalKey === 'sales_executive' || p.key === 'sales_executive');
      if (defaultProfile && Object.hasOwn(stats, defaultProfile.key)) {
        stats[defaultProfile.key] += 1;
      }
    });

    return stats;
  }, [roleProfiles, users, isMasterAdmin]);

  // Filter users matching search query for quick permission inspection
  const filteredUsers = useMemo(() => {
    let list = (users || []).filter(u => u.role !== 'customer');
    if (searchUserQuery.trim()) {
      const q = searchUserQuery.toLowerCase().trim();
      list = list.filter(u => {
        const name = (u.emp_name || '').toLowerCase();
        const email = (u.email || '').toLowerCase();
        const desig = (u.emp_designation || '').toLowerCase();
        return name.includes(q) || email.includes(q) || desig.includes(q);
      });
    }
    return list;
  }, [users, searchUserQuery]);

  const filteredRoleProfiles = useMemo(() => {
    const q = roleSearchQuery.trim().toLowerCase();
    if (!q) return roleProfiles;
    return roleProfiles.filter(p =>
      (p.name || '').toLowerCase().includes(q) ||
      (p.description || '').toLowerCase().includes(q)
    );
  }, [roleProfiles, roleSearchQuery]);

  // Separate modules vs global powers for clean capabilities display
  const { moduleEntries, powerEntries } = useMemo(() => {
    const data = currentPreset?.presetData || {};
    const modules = [];
    const powers = [];

    Object.entries(data).forEach(([key, val]) => {
      if (typeof val === 'object' && val?.view) {
        modules.push([key, val]);
      } else if (typeof val === 'boolean' && key !== 'is_master_admin' && key !== 'is_draft') {
        powers.push([key, val]);
      }
    });

    return { moduleEntries: modules, powerEntries: powers };
  }, [currentPreset]);

  const totalInternalStaff = useMemo(
    () => (users || []).filter(u => u.role !== 'customer').length,
    [users]
  );

  return (
    <div className="flex flex-col gap-2.5 w-full lg:h-[calc(100vh-145px)] min-h-[520px]">
      {/* Sleek Compact Header */}
      <div className="crm-saas-card px-3 py-2 md:px-3.5 flex justify-between items-center flex-wrap gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0 flex-wrap">
          <div className="w-8 h-8 rounded-lg bg-accent/12 text-accent ring-1 ring-accent/20 flex items-center justify-center shrink-0">
            <Shield size={16} />
          </div>
          <span className="text-[15px] md:text-[14px] font-bold text-ink">Role-Based Access Control (RBAC)</span>
          <span className="text-[12px] md:text-[11px] font-semibold text-ink bg-canvas px-2 py-0.5 rounded-full border border-solid border-line tabular-nums">
            {roleProfiles.length} Roles
          </span>
          <span className="text-[12px] md:text-[11px] font-semibold text-muted bg-canvas px-2 py-0.5 rounded-full border border-solid border-line tabular-nums inline-flex items-center gap-1">
            <Users size={11} />
            {totalInternalStaff} Staff Assigned
          </span>
        </div>

        {canManageRoles && (
          <button
            type="button"
            data-flat="true"
            onClick={onAddRole}
            className="crm-saas-btn-primary inline-flex items-center gap-1.5 h-8 px-3 border-0 text-[var(--crm-theme-on-accent,#ffffff)] text-[12px] cursor-pointer shrink-0"
          >
            <Plus size={14} /> <span>Add Custom Role</span>
          </button>
        )}
      </div>

      {rolesLoading && (
        <div className="flex gap-1.5 items-center text-xs text-muted shrink-0 px-1">
          <Loader2 size={13} className="animate-spin text-accent" />
          <span>Loading saved roles...</span>
        </div>
      )}
      {rolesError && (
        <div role="alert" className="px-3.5 py-2 rounded-xl bg-amber-500/12 border border-solid border-amber-500/30 text-amber-700 dark:text-amber-300 text-xs font-medium shrink-0">
          {rolesError}
        </div>
      )}

      {/* Save Success Banner */}
      {saveBanner && (
        <div className="px-3.5 py-2 rounded-xl bg-emerald-500/12 border border-solid border-emerald-500/25 text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-2.5 text-[12.5px] font-semibold shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 size={16} className="shrink-0" />
            <span>{saveBanner}</span>
          </div>
          <button
            type="button"
            data-flat="true"
            onClick={onDismissBanner}
            aria-label="Dismiss notice"
            className="inline-flex items-center gap-1 bg-transparent border-0 cursor-pointer text-emerald-700 dark:text-emerald-300 hover:opacity-75 text-xs font-bold px-1.5 py-0.5 rounded shrink-0"
          >
            <X size={14} />
            <span>Dismiss</span>
          </button>
        </div>
      )}

      {/* Responsive Master-Detail RBAC Studio */}
      <div className="grid grid-cols-1 lg:grid-cols-[310px_minmax(0,1fr)] gap-3 flex-1 min-h-0">
        {/* Left Column: Role Profiles List */}
        <div className="crm-saas-card flex flex-col min-h-0 max-h-[300px] md:max-h-[380px] lg:max-h-none overflow-hidden">
          <div className="px-3 py-2.5 border-b border-solid border-line bg-canvas/40 flex flex-col gap-2 shrink-0">
            <div className="flex justify-between items-center">
              <span className="text-[11px] font-bold text-muted uppercase tracking-wider tabular-nums">
                Role Templates ({filteredRoleProfiles.length})
              </span>
            </div>
            <div className="relative">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
              <input
                type="text"
                value={roleSearchQuery}
                onChange={e => setRoleSearchQuery(e.target.value)}
                placeholder="Search roles..."
                className="crm-saas-input w-full h-8 py-0 border border-solid border-line bg-surface pl-8 pr-7 text-[13px] md:text-[12px] text-ink outline-none focus:border-accent"
              />
              {roleSearchQuery && (
                <button
                  type="button"
                  data-flat="true"
                  onClick={() => setRoleSearchQuery('')}
                  aria-label="Clear role search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 bg-transparent border-0 p-0 text-muted hover:text-ink cursor-pointer flex items-center"
                >
                  <X size={12} />
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto p-2 flex flex-col gap-1.5">
            {filteredRoleProfiles.length === 0 ? (
              <div className="py-8 text-center text-xs text-muted">No roles match your search.</div>
            ) : filteredRoleProfiles.map(preset => {
              const isSelected = selectedPresetKey === preset.key;
              const count = roleStats[preset.key] || 0;

              return (
                <button
                  key={preset.key}
                  type="button"
                  data-flat="true"
                  onClick={() => {
                    setSelectedPresetKey(preset.key);
                    onSelectRoleKey(preset.key);
                    if (saveBanner) onDismissBanner();
                  }}
                  className={`w-full text-left px-3 py-2 rounded-xl border border-solid cursor-pointer transition-all relative ${
                    isSelected
                      ? 'border-accent bg-accent/8 shadow-xs'
                      : 'border-line/70 bg-transparent hover:border-line-strong hover:bg-canvas/70'
                  }`}
                >
                  {isSelected && (
                    <span className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-accent" />
                  )}
                  <div className="flex justify-between items-center gap-2 mb-0.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: preset.color }}
                      />
                      <span className="font-bold text-[12.5px] text-ink truncate">
                        {preset.name}
                      </span>
                      {preset.isSystemProtected || preset.key === 'admin' || preset.key === 'master_admin' ? (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded border border-solid border-line bg-canvas text-muted shrink-0">
                          <Lock size={9} />
                          Protected
                        </span>
                      ) : preset.isDraft ? (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded border border-solid border-amber-500/35 bg-amber-500/12 text-amber-700 dark:text-amber-300 shrink-0">
                          Draft
                        </span>
                      ) : preset.isOverride ? (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded border border-solid border-violet-500/25 bg-violet-500/12 text-violet-700 dark:text-violet-300 shrink-0">
                          <Sparkles size={9} />
                          Customized
                        </span>
                      ) : preset.custom ? (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded border border-solid border-accent/25 bg-accent/10 text-accent shrink-0">
                          Custom
                        </span>
                      ) : null}
                    </div>
                    <span
                      className="text-[11px] font-bold px-1.5 py-0.5 rounded-full shrink-0 tabular-nums bg-slate-400/10 border border-solid border-line"
                      style={{ color: preset.color || 'var(--accent-color)' }}
                    >
                      {count}
                    </span>
                  </div>
                  <p className="m-0 text-[12px] md:text-[11px] text-muted truncate">
                    {preset.description}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right Column: Selected Role Capabilities & Assigned Staff */}
        <div className="crm-saas-card flex flex-col min-h-0 overflow-hidden">
          {/* Role Hero Header */}
          <div className="px-3 py-2.5 md:px-4 md:py-3 border-b border-solid border-line bg-canvas/40 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: currentPreset.color }}
                />
                <h4 className="m-0 text-[15px] font-bold text-ink">
                  {currentPreset.name}
                </h4>
                <span
                  className={`text-[11px] font-bold px-2 py-0.5 rounded-full border border-solid ${
                    currentPreset.isDraft
                      ? 'bg-amber-500/12 border-amber-500/35 text-amber-700 dark:text-amber-300'
                      : 'bg-slate-400/10 border-line'
                  }`}
                  style={currentPreset.isDraft ? undefined : { color: currentPreset.color || 'var(--accent-color)' }}
                >
                  {currentPreset.isSystemProtected || currentPreset.key === 'admin' || currentPreset.key === 'master_admin'
                    ? 'Protected System Role'
                    : currentPreset.isDraft
                      ? 'Draft Role'
                      : currentPreset.isOverride
                        ? 'Customized Preset'
                        : currentPreset.custom
                          ? 'Custom Role'
                          : 'Default Preset'}
                </span>
              </div>
              <p className="m-0 mt-0.5 text-[12px] text-muted">
                {currentPreset.description}
              </p>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap shrink-0">
              {canManageRoles && !currentPreset.isSystemProtected && currentPreset.key !== 'master_admin' && currentPreset.key !== 'admin' && currentPreset.originalKey !== 'admin' && (
                <button
                  type="button"
                  data-flat="true"
                  onClick={() => onEditRole(currentPreset)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-solid border-accent/30 bg-accent/10 text-accent hover:bg-accent/15 text-[12px] font-semibold cursor-pointer transition"
                  title="Edit Role Name, Description &amp; Permissions"
                >
                  <Edit3 size={13} />
                  <span>Edit Role</span>
                </button>
              )}
              {canManageRoles && currentPreset.isOverride && (
                <button
                  type="button"
                  data-flat="true"
                  onClick={() => onDeleteRole(currentPreset)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-solid border-amber-500/30 bg-amber-500/12 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 text-[12px] font-semibold cursor-pointer transition"
                  title="Reset role overrides back to factory default"
                >
                  <Trash2 size={13} />
                  <span>Reset Default</span>
                </button>
              )}
              {canManageRoles && currentPreset.custom && !currentPreset.isOverride && (
                <button
                  type="button"
                  data-flat="true"
                  onClick={() => onDeleteRole(currentPreset)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-solid border-red-500/30 bg-red-500/12 text-red-700 dark:text-red-300 hover:bg-red-500/20 text-[12px] font-semibold cursor-pointer transition"
                  title="Delete Custom Role Template"
                >
                  <Trash2 size={13} />
                  <span>Delete</span>
                </button>
              )}
            </div>
          </div>

          {/* Sub-tab Segmented Bar */}
          <div className="px-3 md:px-4 pt-2.5 pb-1.5 shrink-0">
            <div className="crm-saas-pill-track flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar md:flex-wrap max-w-full min-w-0">
              <button
                type="button"
                data-flat="true"
                onClick={() => setActiveRightTab('capabilities')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border border-solid text-[12px] cursor-pointer transition shrink-0 whitespace-nowrap ${
                  activeRightTab === 'capabilities'
                    ? 'border-accent bg-accent text-[var(--crm-theme-on-accent,#ffffff)] font-semibold shadow-xs'
                    : 'border-transparent bg-transparent text-muted hover:text-ink font-medium'
                }`}
              >
                <KeyRound size={13} />
                <span>Role Capabilities</span>
              </button>
              <button
                type="button"
                data-flat="true"
                onClick={() => setActiveRightTab('staff')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border border-solid text-[12px] cursor-pointer transition shrink-0 whitespace-nowrap ${
                  activeRightTab === 'staff'
                    ? 'border-accent bg-accent text-[var(--crm-theme-on-accent,#ffffff)] font-semibold shadow-xs'
                    : 'border-transparent bg-transparent text-muted hover:text-ink font-medium'
                }`}
              >
                <Users size={13} />
                <span>Staff Members</span>
                <span className={`text-[10.5px] px-1.5 py-0.5 rounded-full font-bold tabular-nums ${
                  activeRightTab === 'staff'
                    ? 'bg-white/25 text-white'
                    : 'bg-surface text-ink border border-solid border-line'
                }`}>
                  {roleStats[currentPreset.key] || 0}
                </span>
              </button>
            </div>
          </div>

          {/* Tab 1: Capabilities Overview */}
          {activeRightTab === 'capabilities' && (
            <div className="flex-1 min-h-0 overflow-y-auto px-3 pb-3 md:px-4 md:pb-4 pt-1 flex flex-col gap-4">
              {/* Modules & Subpages Section */}
              <div>
                <div className="text-[12px] font-bold text-ink mb-2 flex items-center gap-2">
                  <span>Modules &amp; Pages Access</span>
                  <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-500/12 border border-solid border-emerald-500/25 px-2 py-0.5 rounded-full tabular-nums">
                    {moduleEntries.length} enabled
                  </span>
                </div>
                {moduleEntries.length === 0 ? (
                  <div className="text-xs text-muted italic p-3 rounded-xl border border-solid border-line bg-canvas/50">
                    No specific modules enabled for this role.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2">
                    {moduleEntries.map(([key, val]) => {
                      const modConfig = MODULES_CONFIG.find(m => m.id === key);
                      const modLabel = modConfig?.label || key.replace(/_/g, ' ');
                      const activeSubs = val.sub_items
                        ? Object.entries(val.sub_items)
                            .filter(([, s]) => s === true || s?.view === true)
                            .map(([subKey]) => {
                              const subDef = modConfig?.subItems?.find(s => s.id === subKey);
                              return subDef?.label ? subDef.label.replace(/^[^\w\s]+/, '').trim() : subKey.replace(/_/g, ' ');
                            })
                        : [];

                      return (
                        <div
                          key={key}
                          className="flex flex-col gap-1.5 rounded-xl border border-solid border-line bg-canvas/50 p-2.5 hover:border-accent/30 transition"
                        >
                          <div className="flex items-center gap-2">
                            <CheckCircle2 size={14} className="text-emerald-700 dark:text-emerald-300 shrink-0" />
                            <span className="font-semibold text-[12.5px] text-ink truncate">{modLabel}</span>
                          </div>
                          {activeSubs.length > 0 && (
                            <div className="pl-5.5 flex flex-wrap gap-1">
                              {activeSubs.slice(0, 3).map((subLabel, sIdx) => (
                                <span
                                  key={sIdx}
                                  className="rounded-md border border-solid border-line bg-surface px-1.5 py-0.5 text-[10.5px] font-medium text-muted leading-tight"
                                >
                                  {subLabel}
                                </span>
                              ))}
                              {activeSubs.length > 3 && (
                                <span className="rounded-md border border-solid border-accent/25 bg-accent/10 px-1.5 py-0.5 text-[10.5px] font-semibold text-accent leading-tight tabular-nums">
                                  +{activeSubs.length - 3} more
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Operational Powers Section */}
              <div>
                <div className="text-[12px] font-bold text-ink mb-2 flex items-center gap-2">
                  <span>Operational Privileges</span>
                  <span className="text-[11px] font-semibold text-muted bg-canvas border border-solid border-line px-2 py-0.5 rounded-full tabular-nums">
                    {powerEntries.filter(([, val]) => Boolean(val)).length} active
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-1.5">
                  {powerEntries.map(([key, val]) => (
                    <div
                      key={key}
                      className={`flex items-center gap-1.5 rounded-lg border border-solid px-2.5 py-1.5 text-[12px] md:text-[11.5px] font-medium ${
                        val
                          ? 'border-emerald-500/25 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                          : 'border-line bg-canvas/60 text-muted opacity-65'
                      }`}
                    >
                      <CheckCircle2 size={13} className={`shrink-0 ${val ? 'text-emerald-700 dark:text-emerald-300' : 'text-muted'}`} />
                      <span className="truncate capitalize">
                        {key.replace(/_/g, ' ')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Tab 2: Assigned Staff Members */}
          {activeRightTab === 'staff' && (
            <div className="flex-1 min-h-0 overflow-y-auto px-3 pb-3 md:px-4 md:pb-4 pt-1 flex flex-col gap-2.5">
              {/* Search Staff */}
              <div className="relative shrink-0">
                <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                <input
                  type="text"
                  value={searchUserQuery}
                  onChange={e => setSearchUserQuery(e.target.value)}
                  placeholder="Search staff members to customize permissions..."
                  className="crm-saas-input w-full h-8 py-0 border border-solid border-line bg-canvas pl-8 pr-7 text-[13px] md:text-[12px] text-ink outline-none focus:border-accent"
                />
                {searchUserQuery && (
                  <button
                    type="button"
                    data-flat="true"
                    onClick={() => setSearchUserQuery('')}
                    aria-label="Clear staff search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 bg-transparent border-0 p-0 text-muted hover:text-ink cursor-pointer flex items-center"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>

              {/* Staff List */}
              <div className="flex flex-col gap-1.5">
                {filteredUsers.length === 0 ? (
                  <div className="text-xs text-muted py-8 text-center rounded-xl border border-solid border-line bg-canvas/40">
                    No staff members match your search.
                  </div>
                ) : (
                  filteredUsers.map(u => {
                    const nameStr = u.emp_name || u.email || 'User';
                    const words = nameStr.replace(/[^a-zA-Z0-9\s]/g, '').trim().split(/\s+/).filter(Boolean);
                    const ini = (words.length >= 2 ? words[0][0] + words[1][0] : (words[0]?.slice(0, 2) || 'U')).toUpperCase();
                    return (
                      <div
                        key={u.user_id}
                        className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 md:gap-2.5 px-2.5 py-2 md:px-3 rounded-xl border border-solid border-line bg-canvas/50 hover:border-line-strong transition"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-7 h-7 rounded-lg bg-accent/12 text-accent text-[11px] font-bold flex items-center justify-center shrink-0">
                            {ini}
                          </div>
                          <div className="min-w-0">
                            <div className="font-semibold text-[13px] md:text-[12.5px] text-ink truncate">
                              {nameStr}
                            </div>
                            <div className="text-[12px] md:text-[11px] text-muted truncate">
                              {u.emp_designation || u.emp_department || 'Staff'}
                              {u.module_access?.role_template_name ? ` • Role: ${u.module_access.role_template_name}` : ''}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end w-full sm:w-auto">
                          {currentPreset.custom && canManageRoles && (
                            currentPreset.isDraft ? (
                              <span className="px-2 py-1 rounded-lg border border-solid border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[10.5px] font-semibold">
                                Publish to assign
                              </span>
                            ) : (
                              <button
                                type="button"
                                data-flat="true"
                                onClick={() => onAssignRoleToUser(u, currentPreset)}
                                disabled={assigningRoleUserId === u.user_id || u.role === 'customer' || checkIsMasterAdmin(u)}
                                className={`crm-saas-btn-primary px-2.5 py-1 border-0 text-[var(--crm-theme-on-accent,#ffffff)] text-[11px] transition ${
                                  (assigningRoleUserId === u.user_id || u.role === 'customer' || checkIsMasterAdmin(u))
                                    ? 'cursor-not-allowed opacity-45'
                                    : 'cursor-pointer'
                                }`}
                              >
                                {assigningRoleUserId === u.user_id ? 'Assigning...' : 'Assign Role'}
                              </button>
                            )
                          )}
                          <button
                            type="button"
                            data-flat="true"
                            onClick={() => onManagePermissions(u)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-solid border-violet-500/25 bg-violet-500/12 text-violet-700 dark:text-violet-300 hover:bg-violet-500/20 text-[11px] font-semibold cursor-pointer transition"
                          >
                            <Shield size={11} />
                            <span>Edit Matrix</span>
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
