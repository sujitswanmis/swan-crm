'use client';

import { SettingsGrid } from './Integrations/IntegrationTable';
import React, { useState, useEffect, useMemo } from 'react';
import {
  Users, UserCheck, Settings2, Plus, Trash2, Save, RefreshCw, CheckCircle2,
  Clock, AlertCircle, Building2, Layers, CheckSquare, Sparkles, X, Edit3, ArrowRight, Lock,
  ShieldCheck, Briefcase, Calendar, ChevronRight
} from 'lucide-react';
import {
  getRecruiterPipelineConfig,
  saveRecruiterPipelineConfig,
  getRecruiterWorkloadLimits,
  saveRecruiterWorkloadLimits
} from '@/app/actions/recruiterConfig';
import { getTenantBranches } from '@/app/actions/tenantBranches';
import { getTeamMembers, getRecruitersList } from '@/app/actions/team';
import UniversalBranchSelect from '@/components/common/UniversalBranchSelect';
import SearchableEmployeeSelect from '@/components/common/SearchableEmployeeSelect';

const KNOWN_TENANTS = [
  { id: '00000000-0000-0000-0000-000000000001', code: 'TNT00002', name: 'New Swan Group' },
  { id: '0a37b8e8-1c28-4e19-8891-951fc3f8f8af', code: 'TNT00001', name: 'SuPuja Creations' },
  { id: '922d3e72-6588-457f-a562-4f1bdbf10d98', code: 'TNT00003', name: 'Testing New Swan Group' }
];

const AVAILABLE_ROLES = [
  { key: 'admin', label: 'Admin / Master Admin', color: '#dc2626' },
  { key: 'hr_manager', label: 'HR Manager / Head', color: '#7c3aed' },
  { key: 'recruiter', label: 'Recruiter', color: '#2563eb' },
  { key: 'hod', label: 'Department HOD', color: '#ea580c' },
  { key: 'interviewer', label: 'Technical Interviewer', color: '#0284c7' },
  { key: 'ed', label: 'Executive Director (ED)', color: '#b91c1c' }
];

const STAGE_COLOR_PRESETS = [
  { color: '#94a3b8', textColor: '#1e293b', label: 'Slate' },
  { color: '#a855f7', textColor: '#581c87', label: 'Purple' },
  { color: '#cbd5e1', textColor: '#334155', label: 'Gray' },
  { color: '#fef9c3', textColor: '#854d0e', label: 'Yellow' },
  { color: '#dbeafe', textColor: '#1e40af', label: 'Blue' },
  { color: '#ffedd5', textColor: '#c2410c', label: 'Orange' },
  { color: '#f5d0fe', textColor: '#86198f', label: 'Fuchsia' },
  { color: '#e0e7ff', textColor: '#3730a3', label: 'Indigo' },
  { color: '#e0f2fe', textColor: '#0369a1', label: 'Sky' },
  { color: '#dcfce7', textColor: '#166534', label: 'Green' }
];

export default function RecruiterPipelineConfig({
  userCompany = 'New Swan Group',
  isMasterAdmin = false,
  userRole = '',
  initialTab = 'stages'
}) {
  const isMaster = isMasterAdmin === true || userRole === 'master_admin';
  const [activeTab, setActiveTab] = useState(initialTab || 'stages');

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  // 1. Dual Scope Selection: Company (Tenant) & Branch (Plant)
  const [selectedCompany, setSelectedCompany] = useState(() => {
    const raw = String(userCompany || '').trim().toLowerCase();
    if (raw.includes('supuja') || raw === 'tnt00001') return 'SuPuja Creations';
    if (raw.includes('testing') || raw === 'tnt00003') return 'Testing New Swan Group';
    return 'New Swan Group';
  });

  // Resolved Standard Tenant Metadata
  const currentTenantMeta = useMemo(() => {
    const nameLow = selectedCompany.toLowerCase();
    return KNOWN_TENANTS.find(t => nameLow.includes(t.name.toLowerCase()) || nameLow.includes(t.code.toLowerCase())) || KNOWN_TENANTS[0];
  }, [selectedCompany]);

  const selectedTenant = currentTenantMeta.code; // 'TNT00002'

  const [selectedBranch, setSelectedBranch] = useState('All Branches');
  const [availableBranches, setAvailableBranches] = useState([]);
  const [loadingBranches, setLoadingBranches] = useState(false);

  // Load registered branches for selected company dynamically (Universal Branch Standard)
  useEffect(() => {
    let isCancelled = false;
    async function loadBranches() {
      setLoadingBranches(true);
      try {
        const res = await getTenantBranches(selectedCompany);
        if (!isCancelled) {
          const list = Array.isArray(res) ? res : (res?.branches || []);
          setAvailableBranches(list);
        }
      } catch (err) {
        console.warn('Failed to load branches:', err);
      } finally {
        if (!isCancelled) setLoadingBranches(false);
      }
    }
    loadBranches();
    return () => { isCancelled = true; };
  }, [selectedCompany]);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [teamMembers, setTeamMembers] = useState([]);
  const [loadingMembers, setLoadingMembers] = useState(false);

  // New Status Option inputs state per stage: { 'S02': 'New Status Name' }
  const [newStatusInputs, setNewStatusInputs] = useState({});

  // Team Members for incharge assignment (resolving with internal tenant UUID)
  useEffect(() => {
    let isCancelled = false;
    async function loadTeam() {
      setLoadingMembers(true);
      try {
        const members = await getTeamMembers(currentTenantMeta.name, currentTenantMeta.id);
        if (!isCancelled) {
          if (Array.isArray(members)) {
            // Filter active employees and sort alphabetically by emp_name
            const activeMembers = members
              .filter(m => {
                const name = m.emp_name || m.name || m.email;
                const status = m.emp_status || m.module_access?.emp_status;
                return Boolean(name && status !== 'InActive' && status !== 'Trash' && status !== 'Terminated');
              })
              .sort((a, b) => {
                const nameA = String(a.emp_name || a.name || a.email || '').toLowerCase();
                const nameB = String(b.emp_name || b.name || b.email || '').toLowerCase();
                return nameA.localeCompare(nameB);
              });
            setTeamMembers(activeMembers);
          } else {
            setTeamMembers([]);
          }
        }
      } catch (err) {
        console.warn('Failed to load team members:', err);
        if (!isCancelled) setTeamMembers([]);
      } finally {
        if (!isCancelled) setLoadingMembers(false);
      }
    }
    loadTeam();
    return () => { isCancelled = true; };
  }, [currentTenantMeta]);

  // Master Config State
  const [config, setConfig] = useState({
    tat_mode: 'DUAL',
    planned_anchor: 'CANDIDATE_CREATION',
    enable_tat_alerts: true,
    stages: []
  });

  // Load Config
  const loadConfig = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await getRecruiterPipelineConfig(selectedTenant, selectedBranch);
      if (res?.success && res.config) {
        setConfig(res.config);
      } else {
        setErrorMsg(res?.error || 'Failed to load configuration.');
      }
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadConfig();
  }, [selectedTenant, selectedBranch]);

  // Recruiter Workload Limits State
  const [workloadLimits, setWorkloadLimits] = useState({});
  const [activePositionsCount, setActivePositionsCount] = useState({});
  const [savingRecruiterKey, setSavingRecruiterKey] = useState(null);
  const [recruiterList, setRecruiterList] = useState([]);

  const loadWorkloadData = async () => {
    try {
      // 1. Load authentic active recruiters only (filters out Resigned, Inactive, and Rejected employees)
      const list = await getRecruitersList(selectedCompany);
      if (Array.isArray(list)) {
        setRecruiterList(list);
      }

      // 2. Load workload limits & server-calculated live active counts (bypasses browser RLS)
      const res = await getRecruiterWorkloadLimits(selectedTenant);
      if (res?.success) {
        if (res.workload_limits) setWorkloadLimits(res.workload_limits);
        if (res.active_counts) setActivePositionsCount(res.active_counts);
      }
    } catch (e) {
      console.warn('Failed to load recruiter workload data:', e);
    }
  };

  useEffect(() => {
    loadWorkloadData();
  }, [selectedTenant, selectedCompany]);

  const getActivePositionsForMember = (m) => {
    const name = String(m.emp_name || m.name || '').trim();
    const email = String(m.email || '').trim();
    const id = String(m.emp_id || m.user_id || '').trim();
    const baseName = name.includes('-') ? name.split('-')[0].trim() : name;

    return (
      activePositionsCount[name] ||
      activePositionsCount[baseName] ||
      (email && activePositionsCount[email]) ||
      (id && activePositionsCount[id]) ||
      0
    );
  };

  const getRecruiterLimit = (m) => {
    const key = String(m.user_id || m.id || m.email);
    return workloadLimits[key] || {
      limit_mode: 'No Limit',
      fixed_limit: '',
      override: 'Admin/HOD Only'
    };
  };

  const handleUpdateLimitField = (m, field, value) => {
    const key = String(m.user_id || m.id || m.email);
    setWorkloadLimits(prev => ({
      ...prev,
      [key]: {
        ...(prev[key] || { limit_mode: 'No Limit', fixed_limit: '', override: 'Admin/HOD Only' }),
        [field]: value
      }
    }));
  };

  const handleSaveIndividualWorkload = async (m) => {
    const key = String(m.user_id || m.id || m.email);
    setSavingRecruiterKey(key);
    try {
      const limitObj = getRecruiterLimit(m);
      const res = await saveRecruiterWorkloadLimits(selectedTenant, key, limitObj);
      if (res?.success) {
        alert(`Workload limit saved for ${m.emp_name || m.name}!`);
      } else {
        alert(`Failed to save: ${res?.error}`);
      }
    } catch (err) {
      alert(`Error: ${err.message}`);
    } finally {
      setSavingRecruiterKey(null);
    }
  };

  // Save Config
  const handleSaveConfig = async () => {
    setSaving(true);
    setSaveSuccess(false);
    setErrorMsg('');

    try {
      const res = await saveRecruiterPipelineConfig(selectedTenant, selectedBranch, config);
      if (res?.success) {
        setSaveSuccess(true);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('crm_recruiter_config_updated', {
            detail: { tenant: selectedTenant, branch: selectedBranch, config }
          }));
        }
        setTimeout(() => setSaveSuccess(false), 3500);
      } else {
        setErrorMsg(res?.error || 'Failed to save configuration.');
      }
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setSaving(false);
    }
  };

  // Stage Property Update Handler
  const handleStageChange = (stageId, field, value) => {
    setConfig(prev => ({
      ...prev,
      stages: (prev.stages || []).map(st => {
        if (st.id === stageId) {
          return { ...st, [field]: value };
        }
        return st;
      })
    }));
  };

  // Toggle Stage Enabled/Disabled
  const handleToggleStage = (stageId) => {
    setConfig(prev => ({
      ...prev,
      stages: (prev.stages || []).map(st => {
        if (st.id === stageId) {
          return { ...st, is_enabled: st.is_enabled === false ? true : false };
        }
        return st;
      })
    }));
  };

  // Role Add/Remove
  const handleToggleRole = (stageId, roleKey) => {
    setConfig(prev => ({
      ...prev,
      stages: (prev.stages || []).map(st => {
        if (st.id === stageId) {
          const currentRoles = Array.isArray(st.authorized_roles) ? st.authorized_roles : [];
          const exists = currentRoles.includes(roleKey);
          const updated = exists 
            ? currentRoles.filter(r => r !== roleKey)
            : [...currentRoles, roleKey];
          return { ...st, authorized_roles: updated };
        }
        return st;
      })
    }));
  };

  // Assign Stage Incharge (Search & Selection Support)
  const handleAssignIncharge = (stageId, empId, empName = null) => {
    let resolvedName = empName;
    if (empId && !resolvedName) {
      const selectedEmp = teamMembers.find(m => String(m.user_id || m.id) === String(empId));
      resolvedName = selectedEmp ? (selectedEmp.emp_name || selectedEmp.name || selectedEmp.email) : null;
    }
    setConfig(prev => ({
      ...prev,
      stages: (prev.stages || []).map(st => {
        if (st.id === stageId) {
          return {
            ...st,
            assigned_emp_id: empId || null,
            assigned_emp_name: resolvedName || null
          };
        }
        return st;
      })
    }));
  };

  // Add Status Option
  const handleAddStatusOption = (stageId) => {
    const text = (newStatusInputs[stageId] || '').trim();
    if (!text) return;

    setConfig(prev => ({
      ...prev,
      stages: (prev.stages || []).map(st => {
        if (st.id === stageId) {
          const opts = Array.isArray(st.status_options) ? st.status_options : [];
          if (opts.includes(text)) {
            alert('This status option already exists.');
            return st;
          }
          return { ...st, status_options: [...opts, text] };
        }
        return st;
      })
    }));

    setNewStatusInputs(prev => ({ ...prev, [stageId]: '' }));
  };

  // Remove Status Option (also clears its transition rule)
  const handleRemoveStatusOption = (stageId, optToRemove) => {
    setConfig(prev => ({
      ...prev,
      stages: (prev.stages || []).map(st => {
        if (st.id === stageId) {
          const opts = Array.isArray(st.status_options) ? st.status_options : [];
          const nextTransitions = { ...(st.status_transitions || {}) };
          delete nextTransitions[optToRemove];
          return {
            ...st,
            status_options: opts.filter(o => o !== optToRemove),
            status_transitions: nextTransitions
          };
        }
        return st;
      })
    }));
  };

  // Set per-status transition target stage ('STAY' or 'S03'..'S12')
  const handleStatusTransitionChange = (stageId, statusLabel, targetStageId) => {
    setConfig(prev => ({
      ...prev,
      stages: (prev.stages || []).map(st => {
        if (st.id !== stageId) return st;
        const nextTransitions = { ...(st.status_transitions || {}) };
        if (!targetStageId || targetStageId === 'STAY') {
          delete nextTransitions[statusLabel];
        } else {
          nextTransitions[statusLabel] = targetStageId;
        }
        return { ...st, status_transitions: nextTransitions };
      })
    }));
  };

  const activeStagesCount = (config.stages || []).filter(s => s.is_enabled !== false).length;

  return (
    <div data-settings-page="" className="min-w-0 w-full p-0 box-border bg-transparent">
      {/* Top Header Card */}
      <div data-panel-toolbar="" className="crm-saas-card bg-view-surface p-3 md:px-5 md:py-4 mb-3.5 md:mb-4 flex flex-wrap items-center justify-between gap-3 md:gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[var(--spc-view-info-bg)] text-[var(--spc-view-info)] flex items-center justify-center shrink-0">
            <Users size={20} />
          </div>
          <div className="min-w-0">
            <h2 className="m-0 text-base md:text-xl font-bold text-view-text tracking-tight">
              Recruiter Stages &amp; TAT SLA Configuration Studio
            </h2>
            <p className="hidden md:block m-0 mt-0.5 text-[13px] text-view-muted">
              Configure all recruitment pipeline stages (S00–S12), Planned vs Actual TAT SLA models, incharge assignments, candidate status options, and recruiter workload limits.
            </p>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={loadConfig}
            disabled={loading}
            className="crm-saas-btn-secondary border border-solid px-4 py-2 text-[13px] cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 flex items-center gap-2"
          >
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
            Reload
          </button>

          <button
            type="button"
            className="crm-saas-btn-primary border-0 px-5 py-2 text-[13px] cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 flex items-center gap-2"
            onClick={handleSaveConfig}
            disabled={saving || loading}
          >
            {saving ? <RefreshCw size={15} className="animate-spin" /> : <Save size={15} />}
            {saving ? 'Saving...' : 'Save Pipeline Config'}
          </button>
        </div>
      </div>

      {/* Save Success Banner */}
      {saveSuccess && (
        <div className="px-4 py-3 rounded-xl bg-[var(--spc-view-success-bg)] border border-solid border-[var(--spc-view-success-border)] text-[var(--spc-view-success)] text-[13px] font-semibold mb-4 flex items-center gap-2">
          <CheckCircle2 size={17} className="shrink-0" />
          <span>Recruiter Pipeline Configuration saved successfully in IST!</span>
        </div>
      )}

      {/* Error Banner */}
      {errorMsg && (
        <div className="px-4 py-3 rounded-xl bg-[var(--spc-view-danger-bg)] border border-solid border-[var(--spc-view-danger-border)] text-[var(--spc-view-danger)] text-[13px] font-semibold mb-4 flex items-center gap-2">
          <AlertCircle size={17} className="shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Scope Selectors: Company & Branch */}
      <div className="crm-saas-card bg-view-surface p-3 md:p-5 mb-4 grid grid-cols-[repeat(auto-fit,minmax(min(100%,260px),1fr))] gap-3 md:gap-4">
        {/* Company / Tenant Scope (Standardized Tenant Code) */}
        <div className="min-w-0 w-full sm:w-auto sm:min-w-[220px]">
          <label className="text-xs font-bold text-view-muted block mb-1.5">
            🏢 Company / Tenant Scope
          </label>
          {isMaster ? (
            <select
              className="crm-saas-input border border-solid border-[var(--spc-view-info-border)] bg-[var(--spc-view-info-bg)] text-[var(--spc-view-info)] w-full px-3.5 py-2 text-[13px] font-bold cursor-pointer"
              value={selectedCompany}
              onChange={(e) => {
                setSelectedCompany(e.target.value);
                setSelectedBranch('All Branches');
              }}
              title="Select Company / Tenant"
            >
              {KNOWN_TENANTS.map(t => (
                <option key={t.code} value={t.name}>
                  {t.name} ({t.code})
                </option>
              ))}
            </select>
          ) : (
            <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl border border-solid border-view-border bg-canvas text-[13px] font-bold text-view-text">
              <Building2 size={15} className="text-accent shrink-0" />
              <span>{selectedCompany} ({currentTenantMeta.code})</span>
            </div>
          )}
        </div>

        {/* Branch Scope (Mandatory UniversalBranchSelect) */}
        <div className="min-w-0 w-full sm:w-auto sm:min-w-[260px] sm:max-w-[340px]">
          <label className="text-xs font-bold text-view-muted block mb-1.5">
            📍 Branch Scope
          </label>
          <UniversalBranchSelect
            mode="filter"
            value={selectedBranch}
            onChange={(val) => setSelectedBranch(val || 'All Branches')}
            branches={availableBranches}
            allValue="All Branches"
            allLabel="All Branches (Default Baseline)"
            title="BRANCH / PLANT SCOPE"
            triggerStyle={{
              minHeight: '38px',
              borderRadius: '8px'
            }}
          />
        </div>

        {/* TAT SLA Calculation Mode */}
        <div className="min-w-0 w-full sm:w-auto sm:min-w-[260px] flex-1">
          <label className="text-xs font-bold text-view-muted block mb-1.5">
            ⏱️ TAT SLA &amp; Planning Mode
          </label>
          <select
            className="crm-saas-input border border-solid w-full px-3 py-2 text-[13px] font-medium cursor-pointer"
            value={config.tat_mode || 'DUAL'}
            onChange={(e) => setConfig(prev => ({ ...prev, tat_mode: e.target.value }))}
          >
            <option value="DUAL">Dual Mode (Baseline Planned + Dynamic Cascading Actual to Planned)</option>
            <option value="DYNAMIC">Dynamic Cascading (Actual Done Date + Next Stage TAT = Next Planned)</option>
            <option value="FIXED">Fixed Baseline SLA (Planned Opening/Creation + Master Cumulative TAT)</option>
          </select>
        </div>

        {/* Stage Transition Mode (Auto Advance vs Manual) */}
        <div className="min-w-0 w-full sm:w-auto sm:min-w-[240px] flex-1">
          <label className="text-xs font-bold text-view-muted block mb-1.5">
            🚀 Stage Transition Mode
          </label>
          <select
            className="crm-saas-input border border-solid w-full px-3 py-2 text-[13px] font-medium cursor-pointer"
            value={config.stage_transition_mode || 'auto'}
            onChange={(e) => setConfig(prev => ({ ...prev, stage_transition_mode: e.target.value }))}
          >
            <option value="auto">⚡ Auto Advance (Move to target stage on status save)</option>
            <option value="manual">✋ Manual (Update status only — change stage manually)</option>
          </select>
        </div>
      </div>

      {/* Configuration Studio Subtabs */}
      <div className="w-full overflow-x-auto no-scrollbar pb-1 mb-4">
        <div className="crm-saas-pill-track inline-flex flex-nowrap whitespace-nowrap gap-1 p-1 md:flex-wrap">
          <button
            type="button"
            onClick={() => setActiveTab('stages')}
            className={`shrink-0 flex items-center gap-2 px-3 md:px-4 py-2 rounded-lg text-[13px] cursor-pointer transition-all border border-solid ${
              activeTab === 'stages'
                ? 'bg-view-surface border-view-border text-view-text font-semibold shadow-xs'
                : 'bg-transparent border-transparent text-view-muted font-medium hover:text-view-text hover:bg-view-surface/60'
            }`}
          >
            <Layers size={15} />
            <span>Pipeline Stages &amp; TAT SLA</span>
            <span
              className={`tabular-nums text-[11px] px-2 py-0.5 rounded-full font-bold ${
                activeTab === 'stages'
                  ? 'bg-accent text-white'
                  : 'bg-view-surface text-view-muted border border-solid border-view-border'
              }`}
            >
              {activeStagesCount} Stages (S00–S12)
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('workload')}
            className={`shrink-0 flex items-center gap-2 px-3 md:px-4 py-2 rounded-lg text-[13px] cursor-pointer transition-all border border-solid ${
              activeTab === 'workload'
                ? 'bg-view-surface border-view-border text-view-text font-semibold shadow-xs'
                : 'bg-transparent border-transparent text-view-muted font-medium hover:text-view-text hover:bg-view-surface/60'
            }`}
          >
            <Users size={15} />
            <span>Recruiter Workload Limits</span>
            <span
              className={`tabular-nums text-[11px] px-2 py-0.5 rounded-full font-bold ${
                activeTab === 'workload'
                  ? 'bg-accent text-white'
                  : 'bg-view-surface text-view-muted border border-solid border-view-border'
              }`}
            >
              {recruiterList.length} Recruiters
            </span>
          </button>
        </div>
      </div>

      {/* TAB 2: Recruiter Workload Limits */}
      {activeTab === 'workload' && (
        <div className="crm-saas-card bg-view-surface p-3 md:p-5 mb-5">
          <div className="mb-4">
            <h3 className="m-0 mb-1 text-base font-bold text-view-text">
              Recruiter Workload Limits
            </h3>
            <p className="m-0 text-[13px] text-view-muted">
              Set No Limit or Fixed Limit individually. Limit applies to all assigned positions; Admin/HOD override requires reason in S00.
            </p>
          </div>

          <SettingsGrid id="recruiter_workload" widths={{ name: 205, active: 138, mode: 165, fixed: 128, override: 130, status: 138, actions: 124 }}
            rows={recruiterList}>
            {(grid, mapRows) => (
            <div className="overflow-x-auto rounded-xl border border-solid border-view-border">
              <table
                data-column-resize-managed="true"
                style={{ minWidth: grid.minWidth }}
                className="w-full table-fixed border-collapse text-left text-[13px]"
              >
                <thead>
                  <tr className="bg-view-raised border-b border-solid border-view-border text-view-muted">
                    <th style={grid.column('name')} className="px-3.5 py-2.5 text-xs font-semibold uppercase tracking-wider">Recruiter{grid.handle('name')}</th>
                    <th style={grid.column('active')} className="px-3.5 py-2.5 text-xs font-semibold uppercase tracking-wider">Active Positions{grid.handle('active')}</th>
                    <th style={grid.column('mode')} className="px-3.5 py-2.5 text-xs font-semibold uppercase tracking-wider">Limit Mode{grid.handle('mode')}</th>
                    <th style={grid.column('fixed')} className="px-3.5 py-2.5 text-xs font-semibold uppercase tracking-wider">Fixed Limit{grid.handle('fixed')}</th>
                    <th style={grid.column('override')} className="px-3.5 py-2.5 text-xs font-semibold uppercase tracking-wider">Override{grid.handle('override')}</th>
                    <th style={grid.column('status')} className="px-3.5 py-2.5 text-xs font-semibold uppercase tracking-wider">Status{grid.handle('status')}</th>
                    <th style={grid.column('actions')} className="px-3.5 py-2.5 text-xs font-semibold uppercase tracking-wider text-center">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {recruiterList.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-8 text-center text-view-muted">
                        No active recruiters found in {selectedCompany}.
                      </td>
                    </tr>
                  ) : (
                    mapRows(m => {
                      const mKey = String(m.user_id || m.id || m.email);
                      const limitObj = getRecruiterLimit(m);
                      const activeCount = getActivePositionsForMember(m);
                      const isFixed = limitObj.limit_mode === 'Fixed Limit';
                      const fixedVal = parseInt(limitObj.fixed_limit, 10) || 0;
                      const isAtCapacity = isFixed && activeCount >= fixedVal && fixedVal > 0;
                      const isRowSaving = savingRecruiterKey === mKey;

                      return (
                        <tr key={mKey} className="border-b border-solid border-view-border last:border-b-0 hover:bg-view-raised/50 transition-colors">
                          <td className="px-3.5 py-3">
                            <div className="font-bold text-view-text">
                              {(() => {
                                const rawName = m.emp_name || m.name || m.email || '';
                                const code = m.emp_id || m.emp_code || '';
                                if (code && !rawName.includes(code)) {
                                  return `${rawName} - ${code}`;
                                }
                                return rawName;
                              })()}
                            </div>
                            {m.email && <div className="text-xs text-view-muted">{m.email}</div>}
                          </td>
                          <td className="px-3.5 py-3 font-bold text-view-text text-sm tabular-nums">
                            {activeCount}
                          </td>
                          <td className="px-3.5 py-3">
                            <select
                              className="crm-saas-input border border-solid px-2.5 py-1.5 text-[13px] font-semibold cursor-pointer w-full max-w-[145px]"
                              value={limitObj.limit_mode || 'No Limit'}
                              onChange={(e) => handleUpdateLimitField(m, 'limit_mode', e.target.value)}
                            >
                              <option value="No Limit">No Limit</option>
                              <option value="Fixed Limit">Fixed Limit</option>
                            </select>
                          </td>
                          <td className="px-3.5 py-3">
                            <input
                              className={`crm-saas-input border border-solid w-[100px] px-2.5 py-1.5 text-[13px] tabular-nums ${
                                isFixed ? 'opacity-100' : 'opacity-50 cursor-not-allowed bg-canvas'
                              }`}
                              type="number"
                              min="1"
                              placeholder={isFixed ? "e.g. 10" : ""}
                              disabled={!isFixed}
                              value={limitObj.fixed_limit || ''}
                              onChange={(e) => handleUpdateLimitField(m, 'fixed_limit', e.target.value)}
                            />
                          </td>
                          <td className="px-3.5 py-3">
                            <select
                              className="crm-saas-input border border-solid px-2.5 py-1.5 text-xs font-medium cursor-pointer w-full max-w-[125px]"
                              value={limitObj.override || 'Admin/HOD Only'}
                              onChange={(e) => handleUpdateLimitField(m, 'override', e.target.value)}
                            >
                              <option value="Admin/HOD Only">Admin/HOD Only</option>
                              <option value="Admin Only">Admin Only</option>
                              <option value="Strict (No Override)">Strict (No Override)</option>
                            </select>
                          </td>
                          <td className="px-3.5 py-3">
                            <span
                              className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold border border-solid ${
                                isAtCapacity
                                  ? 'bg-[var(--spc-view-danger-bg)] text-[var(--spc-view-danger)] border-[var(--spc-view-danger-border)]'
                                  : 'bg-[var(--spc-view-info-bg)] text-[var(--spc-view-info)] border-[var(--spc-view-info-border)]'
                              }`}
                            >
                              {isAtCapacity ? 'At Capacity' : 'Available'}
                            </span>
                          </td>
                          <td className="px-3.5 py-3 text-center">
                            <button
                              className="crm-saas-btn-primary border-0 px-4 py-1.5 text-xs font-semibold cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
                              type="button"
                              onClick={() => handleSaveIndividualWorkload(m)}
                              disabled={isRowSaving}
                            >
                              {isRowSaving ? 'Saving...' : 'Save'}
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            )}
          </SettingsGrid>
        </div>
      )}

      {/* TAB 1: Recruiter Pipeline Stages & TAT SLA */}
      {activeTab === 'stages' && (
        <>
          {/* SLA Mode Explainer Card */}
          <div className="bg-[var(--spc-view-info-bg)] border border-solid border-[var(--spc-view-info-border)] rounded-xl px-5 py-3.5 mb-5 flex items-start sm:items-center gap-3.5">
            <Clock size={19} className="text-[var(--spc-view-info)] shrink-0 mt-0.5 sm:mt-0" />
            <div className="text-[13px] text-view-muted leading-relaxed">
              <strong className="text-view-text">Planned &amp; Actual SLA Logic (IST): </strong>
              <strong className="text-view-text">Model 1: Planned ➔ TAT ➔ Planned</strong> builds the master baseline target date for each stage (S00 to S12).
              <br />
              <strong className="text-view-text">Model 2: Planned ➔ Actual ➔ TAT ➔ Planned</strong> captures the actual interview/test completion date and automatically cascades the next stage&apos;s target date: 
              <code className="bg-view-surface text-view-text px-2 py-0.5 rounded-md border border-solid border-view-border ml-1.5 text-xs font-mono">
                Next Stage Planned = Actual Date + Next Stage TAT
              </code>
            </div>
          </div>

      {/* Stage Cards Header & Summary */}
      <div data-panel-toolbar="" className="flex items-center justify-between mb-3.5">
        <h3 className="m-0 text-base font-bold text-view-text flex items-center gap-2 flex-wrap">
          <span>Recruiter Pipeline Stages (S00 to S12)</span>
          <span className="tabular-nums text-xs px-2.5 py-0.5 rounded-full bg-[var(--spc-view-info-bg)] text-[var(--spc-view-info)] border border-solid border-[var(--spc-view-info-border)] font-bold">
            {activeStagesCount} Active Stages
          </span>
        </h3>
      </div>

      {/* Stages Cards List */}
      <div className="flex flex-col gap-4">
        {(config.stages || []).map((stage) => {
          const isEnabled = stage.is_enabled !== false;
          const currentRoles = Array.isArray(stage.authorized_roles) ? stage.authorized_roles : [];
          const statusOpts = Array.isArray(stage.status_options) ? stage.status_options : [];

          return (
            <div
              key={stage.id}
              className={`crm-saas-card bg-view-surface p-3 md:p-5 transition-all ${
                isEnabled
                  ? 'border border-solid border-view-border'
                  : 'border border-dashed border-view-border opacity-65 shadow-none'
              }`}
            >
              {/* Card Top Row: ID, Enable Toggle, Name, Color */}
              <div data-panel-toolbar="" className="flex flex-wrap items-center justify-between gap-4 border-b border-solid border-view-border pb-4 mb-4">
                <div className="flex items-center gap-3 flex-wrap min-w-0">
                  {/* Stage Code Pill */}
                  <span
                    style={{
                      backgroundColor: stage.color || '#cbd5e1',
                      color: stage.textColor || '#334155'
                    }}
                    className="px-3 py-1 rounded-lg font-extrabold text-[13px] tabular-nums shrink-0"
                  >
                    {stage.id}
                  </span>

                  {/* Stage Name Input */}
                  <input
                    className="crm-saas-input border border-solid text-sm font-bold px-3 py-1.5 w-full sm:w-auto min-w-0 sm:min-w-[220px] md:min-w-[260px]"
                    type="text"
                    value={stage.name || ''}
                    onChange={(e) => handleStageChange(stage.id, 'name', e.target.value)}
                    placeholder="Stage Display Name"
                  />

                  {/* Short Code */}
                  <span className="text-xs text-view-muted font-mono bg-view-raised px-2 py-0.5 rounded border border-solid border-view-border">
                    {stage.short_code}
                  </span>
                </div>

                {/* Right controls: Color Presets & Enable Toggle */}
                <div className="flex items-center gap-4 shrink-0">
                  {/* Color Preset Palette */}
                  <div className="flex items-center gap-1.5" title="Change Stage Color">
                    {STAGE_COLOR_PRESETS.slice(0, 5).map(cp => (
                      <div
                        key={cp.color}
                        onClick={() => {
                          handleStageChange(stage.id, 'color', cp.color);
                          handleStageChange(stage.id, 'textColor', cp.textColor);
                        }}
                        style={{ backgroundColor: cp.color }}
                        className={`w-[18px] h-[18px] rounded-full cursor-pointer transition-transform hover:scale-110 ${
                          stage.color === cp.color
                            ? 'border-2 border-solid border-ink scale-110'
                            : 'border border-solid border-black/15'
                        }`}
                      />
                    ))}
                  </div>

                  {/* Enable / Disable Toggle */}
                  <label className="flex items-center gap-2 cursor-pointer text-[13px] font-semibold">
                    <input
                      type="checkbox"
                      checked={isEnabled}
                      onChange={() => handleToggleStage(stage.id)}
                      className="cursor-pointer w-4 h-4 accent-emerald-600"
                    />
                    <span className={isEnabled ? 'text-[var(--spc-view-success)]' : 'text-view-muted'}>
                      {isEnabled ? 'Active Stage' : 'Disabled'}
                    </span>
                  </label>
                </div>
              </div>

              {/* Grid: TAT Hours, Incharge, Roles */}
              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-4 mb-4">
                {/* TAT SLA Hours */}
                <div>
                  <label className="text-xs font-bold text-view-muted block mb-1.5">
                    ⏱️ Target TAT SLA (Hours)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      className="crm-saas-input border border-solid w-[92px] px-2.5 py-1.5 text-sm font-bold tabular-nums"
                      type="number"
                      min="1"
                      max="720"
                      value={stage.tat_hours ?? 24}
                      onChange={(e) => handleStageChange(stage.id, 'tat_hours', parseInt(e.target.value, 10) || 1)}
                    />
                    <span className="text-xs text-view-muted tabular-nums">
                      hours ({Math.round(((stage.tat_hours ?? 24) / 24) * 10) / 10} days)
                    </span>
                  </div>
                </div>

                {/* Stage Incharge (Search & Selection) */}
                <div className="relative">
                  <label className="text-xs font-bold text-view-muted block mb-1.5">
                    👤 Stage Incharge (Lead Person)
                  </label>
                  <SearchableEmployeeSelect
                    employees={teamMembers}
                    selectedEmail={stage.assigned_emp_id || stage.assigned_emp_name || ''}
                    onSelect={(emp) => {
                      if (!emp || emp.email === 'ALL') {
                        handleAssignIncharge(stage.id, null, null);
                      } else {
                        handleAssignIncharge(
                          stage.id,
                          emp.user_id || emp.id,
                          emp.emp_name || emp.name || emp.email
                        );
                      }
                    }}
                    placeholder="Search by name, role, email..."
                    allowAllStaff={true}
                    allStaffLabel="👥 Anyone with Role / Open (No Specific Incharge)"
                  />
                  {stage.assigned_emp_name && (
                    <span className="text-xs text-[var(--spc-view-success)] font-semibold mt-1 block">
                      ✓ Assigned: {stage.assigned_emp_name}
                    </span>
                  )}
                </div>

                {/* Default Note / Guidance */}
                <div>
                  <label className="text-xs font-bold text-view-muted block mb-1.5">
                    📝 Stage Description / Guidance
                  </label>
                  <input
                    className="crm-saas-input border border-solid w-full px-3 py-1.5 text-[13px]"
                    type="text"
                    value={stage.default_note || ''}
                    onChange={(e) => handleStageChange(stage.id, 'default_note', e.target.value)}
                    placeholder="Internal guidance note for recruiters..."
                  />
                </div>
              </div>

              {/* Authorized Roles Multi-Select */}
              <div className="mb-4">
                <label className="text-xs font-bold text-view-muted block mb-2">
                  🛡️ Authorized Roles (Who can advance candidate in this stage)
                </label>
                <div className="flex flex-wrap gap-2">
                  {AVAILABLE_ROLES.map(role => {
                    const isAssigned = currentRoles.includes(role.key);
                    return (
                      <button
                        key={role.key}
                        type="button"
                        onClick={() => handleToggleRole(stage.id, role.key)}
                        style={
                          isAssigned
                            ? {
                                borderColor: role.color,
                                backgroundColor: `${role.color}15`,
                                color: role.color
                              }
                            : undefined
                        }
                        className={`px-3 py-1 rounded-full border border-solid text-xs cursor-pointer flex items-center gap-1.5 transition-colors ${
                          isAssigned
                            ? 'font-bold'
                            : 'border-view-border bg-canvas text-view-muted font-medium hover:text-view-text hover:border-line-strong'
                        }`}
                      >
                        {isAssigned && <CheckSquare size={12} />}
                        {role.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Status Options Editor */}
              <div className="bg-canvas border border-solid border-view-border rounded-xl p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <label className="text-xs font-bold text-view-muted m-0">
                    🏷️ Candidate Status Options for {stage.id} (Configurable Dropdown Options)
                  </label>
                  {stage.id !== 'S00' && stage.id !== 'S01' && (
                    <span className="text-[11px] text-view-muted">
                      {(config.stage_transition_mode || 'auto') === 'auto'
                        ? '⚡ Auto Advance ON — select target stage per status'
                        : '✋ Manual Mode ON — rules saved for when Auto Advance is enabled'}
                    </span>
                  )}
                </div>

                {/* Status Pills with per-status transition target */}
                <div className="flex flex-wrap gap-2 mb-3">
                  {statusOpts.map(opt => {
                    const isCandidateStage = stage.id !== 'S00' && stage.id !== 'S01';
                    const transitionMap = (stage.status_transitions && typeof stage.status_transitions === 'object')
                      ? stage.status_transitions
                      : {};
                    const targetStageId = transitionMap[opt] || 'STAY';
                    const targetOptions = (config.stages || []).filter(s => s.id !== 'S00' && s.id !== 'S01' && s.id !== stage.id);

                    return (
                      <span
                        key={opt}
                        className="inline-flex flex-wrap items-center gap-1.5 px-2.5 py-1 rounded-lg bg-view-surface border border-solid border-view-border text-xs font-semibold text-view-text"
                      >
                        <span>{opt}</span>
                        {isCandidateStage && (
                          <select
                            aria-label={`Auto-advance target for ${stage.id} ${opt}`}
                            value={targetStageId}
                            onChange={(e) => handleStatusTransitionChange(stage.id, opt, e.target.value)}
                            title={`When "${opt}" is saved in ${stage.id}, stay or move candidate to target stage`}
                            className={`text-[11px] font-semibold px-1.5 py-0.5 rounded border border-solid cursor-pointer outline-none ${
                              targetStageId !== 'STAY'
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35'
                                : 'bg-canvas text-view-muted border-view-border'
                            } ${(config.stage_transition_mode || 'auto') === 'manual' ? 'opacity-60' : ''}`}
                          >
                            <option value="STAY">Stay</option>
                            {targetOptions.map(ts => (
                              <option key={ts.id} value={ts.id}>→ {ts.id}</option>
                            ))}
                          </select>
                        )}
                        <button
                          type="button"
                          onClick={() => handleRemoveStatusOption(stage.id, opt)}
                          title="Remove status"
                          className="bg-transparent border-0 p-0.5 rounded cursor-pointer text-[var(--spc-view-danger)] hover:bg-[var(--spc-view-danger-bg)] flex items-center justify-center transition-colors"
                        >
                          <X size={12} />
                        </button>
                      </span>
                    );
                  })}
                  {statusOpts.length === 0 && (
                    <span className="text-xs text-view-muted italic">
                      No status options configured. Add one below.
                    </span>
                  )}
                </div>

                {/* Add Status Option Input */}
                <div className="flex items-center gap-2 max-w-[420px]">
                  <input
                    className="crm-saas-input border border-solid flex-1 min-w-0 px-3 py-1.5 text-[13px]"
                    type="text"
                    value={newStatusInputs[stage.id] || ''}
                    onChange={(e) => setNewStatusInputs(prev => ({ ...prev, [stage.id]: e.target.value }))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddStatusOption(stage.id);
                      }
                    }}
                    placeholder={`e.g. Cleared, Rejected, Reschedule...`}
                  />
                  <button
                    className="crm-saas-btn-primary border-0 flex items-center gap-1 px-3.5 py-1.5 text-xs font-semibold cursor-pointer shrink-0"
                    type="button"
                    onClick={() => handleAddStatusOption(stage.id)}
                  >
                    <Plus size={14} /> Add Status
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Bottom Save Button */}
      <div className="mt-6 flex justify-end items-center gap-4">
        <button
          type="button"
          className="crm-saas-btn-primary w-full sm:w-auto justify-center border-0 flex items-center gap-2 px-7 py-2.5 text-sm font-semibold cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
          onClick={handleSaveConfig}
          disabled={saving || loading}
        >
          {saving ? <RefreshCw size={16} className="animate-spin" /> : <Save size={16} />}
          {saving ? 'Saving...' : 'Save Pipeline Configuration'}
        </button>
      </div>
        </>
      )}
    </div>
  );
}
